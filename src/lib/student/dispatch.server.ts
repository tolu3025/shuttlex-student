import { createHash, createSign, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findCampusBikeRoute } from "@/lib/campus/campus-router";
import { estimateDurationSeconds, haversineMeters, money, type Row } from "./model";

const OFFER_TTL_MS = 45_000;

export function generateTripPin(): string {
  return String(randomInt(1000, 10000));
}

export function hashTripPin(rideId: string, pin: string): string {
  return createHash("sha256").update(`${rideId}:${pin}`, "utf8").digest("hex");
}

export async function computeRouteMetrics(
  pickupLat: number,
  pickupLng: number,
  destinationLat: number,
  destinationLng: number,
): Promise<{
  distanceMeters: number;
  durationSeconds: number;
  encodedPolyline: string | null;
}> {
  const campusRoute = findCampusBikeRoute(pickupLat, pickupLng, destinationLat, destinationLng);
  if (campusRoute) {
    return {
      distanceMeters: campusRoute.distanceMeters,
      durationSeconds: campusRoute.durationSeconds,
      encodedPolyline: campusRoute.encodedPolyline,
    };
  }

  const key = process.env["GOOGLE_MAPS_API_KEY"];
  const auth = process.env["LOVABLE_API_KEY"];

  if (key && auth) {
    try {
      const response = await fetch(
        "https://connector-gateway.lovable.dev/google_maps/routes/directions/v2:computeRoutes",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${auth}`,
            "X-Connection-Api-Key": key,
            "Content-Type": "application/json",
            "X-Goog-FieldMask":
              "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: pickupLat, longitude: pickupLng } } },
            destination: {
              location: { latLng: { latitude: destinationLat, longitude: destinationLng } },
            },
            travelMode: "DRIVE",
          }),
        },
      );
      if (response.ok) {
        const json = (await response.json()) as {
          routes?: Array<{
            distanceMeters?: number;
            duration?: string;
            polyline?: { encodedPolyline?: string };
          }>;
        };
        const route = json.routes?.[0];
        if (route?.distanceMeters && route.duration) {
          const seconds = Math.round(Number.parseFloat(route.duration.replace("s", "")));
          if (Number.isFinite(seconds) && seconds > 0) {
            return {
              distanceMeters: Math.round(route.distanceMeters),
              durationSeconds: seconds,
              encodedPolyline: route.polyline?.encodedPolyline ?? null,
            };
          }
        }
      }
    } catch {
      // Fall back to Geoapify / Mapbox / OSRM when Google Routes is unavailable.
    }
  }

  const geoapifyKey =
    process.env["GEOAPIFY_API_KEY"] || process.env["VITE_GEOAPIFY_API_KEY"];
  if (geoapifyKey) {
    try {
      const geoUrl = `https://api.geoapify.com/v1/routing?waypoints=${pickupLat},${pickupLng}|${destinationLat},${destinationLng}&mode=motorcycle&apiKey=${encodeURIComponent(geoapifyKey)}`;
      const geoRes = await fetch(geoUrl);
      if (geoRes.ok) {
        const geoJson = (await geoRes.json()) as {
          features?: Array<{
            properties?: { distance?: number; time?: number };
            geometry?: {
              type?: string;
              coordinates?: Array<[number, number]> | Array<Array<[number, number]>>;
            };
          }>;
        };
        const feat = geoJson.features?.[0];
        const props = feat?.properties;
        const geom = feat?.geometry;
        if (feat && props && geom?.coordinates) {
          const rawCoords =
            geom.type === "MultiLineString"
              ? (geom.coordinates as Array<Array<[number, number]>>).flat()
              : (geom.coordinates as Array<[number, number]>);
          if (rawCoords.length >= 2) {
            const { encode } = await import("@googlemaps/polyline-codec");
            const latLngs: Array<[number, number]> = rawCoords.map(([lng, lat]) => [lat, lng]);
            return {
              distanceMeters: Math.round(
                props.distance ?? haversineMeters(pickupLat, pickupLng, destinationLat, destinationLng),
              ),
              durationSeconds: Math.max(60, Math.round(props.time ?? 60)),
              encodedPolyline: encode(latLngs),
            };
          }
        }
      }
    } catch {
      // Fall back to Mapbox / OSRM when Geoapify is unavailable.
    }
  }

  const mapboxToken =
    process.env["MAPBOX_ACCESS_TOKEN"] || process.env["VITE_MAPBOX_ACCESS_TOKEN"];
  if (mapboxToken) {
    try {
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${pickupLng},${pickupLat};${destinationLng},${destinationLat}?geometries=polyline&overview=full&access_token=${encodeURIComponent(mapboxToken)}`;
      const response = await fetch(url);
      if (response.ok) {
        const json = (await response.json()) as {
          routes?: Array<{
            distance?: number;
            duration?: number;
            geometry?: string;
          }>;
        };
        const route = json.routes?.[0];
        if (route?.geometry && typeof route.distance === "number" && typeof route.duration === "number") {
          return {
            distanceMeters: Math.round(route.distance),
            durationSeconds: Math.max(60, Math.round(route.duration)),
            encodedPolyline: route.geometry,
          };
        }
      }
    } catch {
      // Fall back to OSRM / Haversine when Mapbox Directions is unavailable.
    }
  }

  // Free OpenStreetMap-based OSRM fallback so road-following routes work without paid keys.
  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${pickupLng},${pickupLat};${destinationLng},${destinationLat}?overview=full&geometries=polyline`;
    const osrmRes = await fetch(osrmUrl);
    if (osrmRes.ok) {
      const osrmJson = (await osrmRes.json()) as {
        code?: string;
        routes?: Array<{ distance?: number; duration?: number; geometry?: string }>;
      };
      const osrmRoute = osrmJson.routes?.[0];
      if (
        osrmJson.code === "Ok" &&
        osrmRoute?.geometry &&
        typeof osrmRoute.distance === "number" &&
        typeof osrmRoute.duration === "number"
      ) {
        return {
          distanceMeters: Math.round(osrmRoute.distance),
          durationSeconds: Math.max(60, Math.round(osrmRoute.duration)),
          encodedPolyline: osrmRoute.geometry,
        };
      }
    }
  } catch {
    // Fall back to Haversine estimate when OSRM is unavailable.
  }

  const distanceMeters = haversineMeters(pickupLat, pickupLng, destinationLat, destinationLng);
  return {
    distanceMeters,
    durationSeconds: estimateDurationSeconds(distanceMeters),
    encodedPolyline: null,
  };
}

const serviceAccountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().min(1),
});

function readServiceAccount() {
  try {
    const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"];
    if (raw) return serviceAccountSchema.parse(JSON.parse(raw));
    const filePath = process.env["FIREBASE_SERVICE_ACCOUNT_PATH"];
    if (filePath) return serviceAccountSchema.parse(JSON.parse(readFileSync(filePath, "utf8")));
  } catch {
    return null;
  }
  return null;
}

async function getFirebaseAccessToken(sa: z.infer<typeof serviceAccountSchema>) {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  const signature = signer.sign(sa.private_key.replaceAll("\\n", "\n"), "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { access_token?: string };
  return json.access_token ?? null;
}

async function sendRidePushPings(riderIds: string[], ride: Row<"rides">) {
  if (riderIds.length === 0) return;
  const sa = readServiceAccount();
  const key = process.env["FIREBASE_MESSAGING_API_KEY"];
  const lovable = process.env["LOVABLE_API_KEY"];
  if (!sa && !(key && lovable)) return;

  const { data: subs } = await supabaseAdmin
    .from("push_subscriptions")
    .select("rider_id,device_id,token")
    .in("rider_id", riderIds)
    .eq("active", true);
  if (!subs || subs.length === 0) return;

  const accessToken = sa ? await getFirebaseAccessToken(sa) : null;
  if (sa && !accessToken) return;

  const endpoint = sa
    ? `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`
    : "https://connector-gateway.lovable.dev/firebase_messaging/v1/projects/_/messages:send";

  const headers: Record<string, string> = sa
    ? { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }
    : {
        Authorization: `Bearer ${lovable}`,
        "X-Connection-Api-Key": key ?? "",
        "Content-Type": "application/json",
      };

  await Promise.allSettled(
    subs.map(async (sub) => {
      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          message: {
            token: sub.token,
            notification: {
              title: "New ShuttleX ride request",
              body: `${ride.pickup} → ${ride.destination} · ${money(ride.fare_kobo)}`,
            },
            data: { path: "/", kind: "ride_offer", rideId: ride.id },
            webpush: {
              headers: { Urgency: "high" },
              notification: {
                icon: "/icons/icon-192.png",
                tag: `ride-offer-${ride.id}`,
                requireInteraction: true,
              },
            },
          },
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (JSON.stringify(body).includes("UNREGISTERED")) {
          await supabaseAdmin
            .from("push_subscriptions")
            .update({ active: false })
            .eq("rider_id", sub.rider_id)
            .eq("device_id", sub.device_id);
        }
      }
    }),
  );
}

export interface WalletTransaction {
  id: string;
  type: "deposit" | "ride_payment" | "ride_refund";
  amount_kobo: number;
  label: string;
  created_at: string;
}

export async function getStudentWallet(userId: string): Promise<{
  walletKobo: number;
  transactions: WalletTransaction[];
  appMetadata: Record<string, unknown>;
}> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !data.user) {
    throw new Error("Unable to load student wallet.");
  }
  const meta = (data.user.app_metadata ?? {}) as Record<string, unknown>;
  const rawBalance = meta["wallet_kobo"];
  const walletKobo =
    typeof rawBalance === "number" && Number.isFinite(rawBalance) && rawBalance >= 0
      ? Math.round(rawBalance)
      : 0;
  const rawTxns = meta["wallet_txns"];
  const transactions = Array.isArray(rawTxns) ? (rawTxns as WalletTransaction[]) : [];
  return { walletKobo, transactions, appMetadata: meta };
}

export async function updateStudentWallet(
  userId: string,
  newBalanceKobo: number,
  tx: WalletTransaction,
  existingMeta: Record<string, unknown>,
  existingTxns: WalletTransaction[],
): Promise<{ walletKobo: number; transactions: WalletTransaction[] }> {
  const safeBalance = Math.max(0, Math.round(newBalanceKobo));
  const nextTxns = [tx, ...existingTxns].slice(0, 30);
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...existingMeta,
      wallet_kobo: safeBalance,
      wallet_txns: nextTxns,
    },
  });
  if (error) {
    throw new Error("Unable to update student wallet.");
  }
  return { walletKobo: safeBalance, transactions: nextTxns };
}

/**
 * Returns all approved, online, GPS+push-ready riders who are NOT currently on an active trip.
 */
export async function getEligibleOnlineRiders(excludeStudentId: string) {
  const nowIso = new Date().toISOString();
  const heartbeatCutoff = new Date(Date.now() - 45_000).toISOString();

  const { data: sessions, error: sessError } = await supabaseAdmin
    .from("rider_sessions")
    .select("rider_id,latitude,longitude,last_heartbeat,expires_at")
    .eq("online", true)
    .eq("gps_ok", true)
    .eq("push_ok", true)
    .gt("last_heartbeat", heartbeatCutoff)
    .gt("expires_at", nowIso);

  if (sessError || !sessions || sessions.length === 0) {
    return [];
  }

  const candidateIds = Array.from(
    new Set(sessions.map((s) => s.rider_id).filter((id) => id !== excludeStudentId)),
  );
  if (candidateIds.length === 0) return [];

  const [{ data: approvedProfiles }, { data: busyRides }] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("id")
      .in("id", candidateIds)
      .eq("status", "approved"),
    supabaseAdmin
      .from("rides")
      .select("rider_id")
      .in("rider_id", candidateIds)
      .in("status", ["ACCEPTED", "ARRIVING_AT_PICKUP", "ARRIVED_AT_PICKUP", "IN_PROGRESS"]),
  ]);

  const approvedSet = new Set((approvedProfiles ?? []).map((p) => p.id));
  const busySet = new Set((busyRides ?? []).map((r) => r.rider_id).filter(Boolean));

  return sessions.filter((s) => approvedSet.has(s.rider_id) && !busySet.has(s.rider_id));
}

/**
 * Finds all eligible online riders (matching `rider_is_available` SQL rules),
 * creates/refreshes `ride_offers` rows so the riders app receives the realtime ping,
 * updates the ride to `OFFERED`, and dispatches FCM push pings.
 */
export async function dispatchOffersForRide(
  ride: Row<"rides">,
  excludeStudentId: string,
): Promise<number> {
  const available = await getEligibleOnlineRiders(excludeStudentId);

  const eligibleSessions = available
    .map((s) => ({
      riderId: s.rider_id,
      pickupDistanceMeters:
        s.latitude !== null && s.longitude !== null
          ? haversineMeters(s.latitude, s.longitude, ride.pickup_lat, ride.pickup_lng)
          : null,
    }))
    .sort(
      (a, b) =>
        (a.pickupDistanceMeters ?? Number.MAX_SAFE_INTEGER) -
        (b.pickupDistanceMeters ?? Number.MAX_SAFE_INTEGER),
    );

  if (eligibleSessions.length === 0) return 0;

  const expiresAt = new Date(Date.now() + OFFER_TTL_MS).toISOString();
  const rows = eligibleSessions.map((s) => ({
    ride_id: ride.id,
    rider_id: s.riderId,
    expires_at: expiresAt,
    response: "pending" as const,
    pickup: ride.pickup,
    destination: ride.destination,
    fare_kobo: ride.fare_kobo,
    pickup_distance_meters: s.pickupDistanceMeters,
    distance_meters: ride.distance_meters,
    duration_seconds: ride.duration_seconds,
    student_name: ride.student_name,
  }));

  const { error: offerError } = await supabaseAdmin
    .from("ride_offers")
    .upsert(rows, { onConflict: "ride_id,rider_id" });

  if (offerError) {
    throw new Error(`Unable to ping riders: ${offerError.message}`);
  }

  if (ride.status === "REQUESTED") {
    await supabaseAdmin
      .from("rides")
      .update({ status: "OFFERED" })
      .eq("id", ride.id)
      .eq("status", "REQUESTED");
  }

  void sendRidePushPings(
    eligibleSessions.map((s) => s.riderId),
    ride,
  );

  return eligibleSessions.length;
}

function getFlwSecretKey(): string {
  return (
    process.env["FLW_SECRET_KEY"]?.trim() ||
    process.env["FLUTTERWAVE_SECRET_KEY"]?.trim() ||
    ""
  );
}

export function hasFlutterwaveConfig(): boolean {
  return Boolean(getFlwSecretKey());
}

export async function initiateFlutterwavePayment(params: {
  txRef: string;
  amountNaira: number;
  redirectUrl: string;
  email: string;
  phone?: string;
  name?: string;
}): Promise<{ link: string; txRef: string }> {
  const secretKey = getFlwSecretKey();
  if (!secretKey) {
    throw new Error("Flutterwave secret key (FLW_SECRET_KEY / FLUTTERWAVE_SECRET_KEY) is not configured.");
  }

  const response = await fetch("https://api.flutterwave.com/v3/payments", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      tx_ref: params.txRef,
      amount: params.amountNaira,
      currency: "NGN",
      redirect_url: params.redirectUrl,
      customer: {
        email: params.email,
        phonenumber: params.phone || "08000000000",
        name: params.name || "ShuttleX Student",
      },
      customizations: {
        title: "ShuttleX Student Wallet",
        description: "Fund your ShuttleX campus ride wallet",
      },
    }),
  });

  const payload = (await response.json().catch(() => null)) as {
    status?: string;
    message?: string;
    data?: { link?: string };
  } | null;

  if (!response.ok || payload?.status !== "success" || !payload.data?.link) {
    throw new Error(payload?.message || "Unable to start Flutterwave checkout.");
  }

  return { link: payload.data.link, txRef: params.txRef };
}

export async function verifyFlutterwaveTransaction(transactionId: string): Promise<{
  amountNaira: number;
  txRef: string;
}> {
  const secretKey = getFlwSecretKey();
  if (!secretKey) {
    throw new Error("Flutterwave secret key (FLW_SECRET_KEY / FLUTTERWAVE_SECRET_KEY) is not configured.");
  }

  const response = await fetch(
    `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`,
    {
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
    },
  );

  const payload = (await response.json().catch(() => null)) as {
    status?: string;
    message?: string;
    data?: {
      status?: string;
      currency?: string;
      amount?: number;
      tx_ref?: string;
    };
  } | null;

  const tx = payload?.data;
  if (
    !response.ok ||
    payload?.status !== "success" ||
    !tx ||
    tx.status !== "successful" ||
    tx.currency !== "NGN" ||
    typeof tx.amount !== "number" ||
    tx.amount <= 0 ||
    typeof tx.tx_ref !== "string"
  ) {
    throw new Error(payload?.message || "Flutterwave payment verification failed.");
  }

  return {
    amountNaira: tx.amount,
    txRef: tx.tx_ref,
  };
}
