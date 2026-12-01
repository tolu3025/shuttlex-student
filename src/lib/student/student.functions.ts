import { randomUUID } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  STUDENT_ACTIVE_STATUSES,
  calculateFareKobo,
  createRideSchema,
  money,
  routeEstimateSchema,
} from "./model";

export const estimateStudentRoute = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => routeEstimateSchema.parse(v))
  .handler(async ({ data }) => {
    const { computeRouteMetrics } = await import("./dispatch.server");
    const metrics = await computeRouteMetrics(
      data.pickupLat,
      data.pickupLng,
      data.destinationLat,
      data.destinationLng,
    );
    return {
      ...metrics,
      fareKobo: calculateFareKobo(metrics.distanceMeters),
    };
  });

export const depositStudentWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) =>
    z
      .object({
        amountNaira: z.number().min(100, "Minimum deposit is ₦100").max(50000, "Maximum deposit is ₦50,000"),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const { getStudentWallet, updateStudentWallet } = await import("./dispatch.server");
    const uid = context.userId;
    const depositKobo = Math.round(data.amountNaira * 100);
    const wallet = await getStudentWallet(uid);
    return updateStudentWallet(
      uid,
      wallet.walletKobo + depositKobo,
      {
        id: randomUUID(),
        type: "deposit",
        amount_kobo: depositKobo,
        label: "Wallet deposit",
        created_at: new Date().toISOString(),
      },
      wallet.appMetadata,
      wallet.transactions,
    );
  });

export const getStudentState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getEligibleOnlineRiders, getStudentWallet, hasFlutterwaveConfig } =
      await import("./dispatch.server");
    const uid = context.userId;

    const [
      { data: activeRide, error: activeError },
      { data: history, error: historyError },
      wallet,
      eligibleRiders,
    ] = await Promise.all([
      context.supabase
        .from("rides")
        .select("*")
        .eq("student_id", uid)
        .in("status", [...STUDENT_ACTIVE_STATUSES])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      context.supabase
        .from("rides")
        .select("*")
        .eq("student_id", uid)
        .not("status", "in", `(${STUDENT_ACTIVE_STATUSES.join(",")})`)
        .order("created_at", { ascending: false })
        .limit(15),
      getStudentWallet(uid),
      getEligibleOnlineRiders(uid),
    ]);

    if (activeError || historyError) {
      throw new Error("Unable to load your rides right now.");
    }

    let rider: {
      full_name: string;
      vehicle_type: string | null;
      vehicle_details: string | null;
      latitude: number | null;
      longitude: number | null;
    } | null = null;

    if (activeRide?.rider_id) {
      const [{ data: profile }, { data: session }] = await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("full_name,vehicle_type,vehicle_details")
          .eq("id", activeRide.rider_id)
          .maybeSingle(),
        supabaseAdmin
          .from("rider_sessions")
          .select("latitude,longitude")
          .eq("rider_id", activeRide.rider_id)
          .eq("online", true)
          .order("last_heartbeat", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (profile) {
        rider = {
          full_name: profile.full_name,
          vehicle_type: profile.vehicle_type,
          vehicle_details: profile.vehicle_details,
          latitude: session?.latitude ?? null,
          longitude: session?.longitude ?? null,
        };
      }
    }

    let pendingOffersCount = 0;
    if (activeRide && ["REQUESTED", "OFFERED"].includes(activeRide.status)) {
      const { count } = await supabaseAdmin
        .from("ride_offers")
        .select("id", { count: "exact", head: true })
        .eq("ride_id", activeRide.id)
        .eq("response", "pending")
        .gt("expires_at", new Date().toISOString());
      pendingOffersCount = count ?? 0;
    }

    return {
      userId: uid,
      walletKobo: wallet.walletKobo,
      walletTransactions: wallet.transactions,
      flutterwaveConfigured: hasFlutterwaveConfig(),
      activeRide: activeRide ?? null,
      rider,
      pendingOffersCount,
      onlineRidersCount: eligibleRiders.length,
      history: history ?? [],
    };
  });

export const requestStudentRide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => createRideSchema.parse(v))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      computeRouteMetrics,
      dispatchOffersForRide,
      generateTripPin,
      getStudentWallet,
      hashTripPin,
      updateStudentWallet,
    } = await import("./dispatch.server");

    const uid = context.userId;

    const { data: existing } = await supabaseAdmin
      .from("rides")
      .select("id")
      .eq("student_id", uid)
      .in("status", [...STUDENT_ACTIVE_STATUSES])
      .limit(1)
      .maybeSingle();

    if (existing) {
      throw new Error("You already have an active ride in progress.");
    }

    const metrics = await computeRouteMetrics(
      data.pickupLat,
      data.pickupLng,
      data.destinationLat,
      data.destinationLng,
    );
    const fareKobo = calculateFareKobo(metrics.distanceMeters);
    const isWallet = data.paymentMethod === "wallet";

    let updatedWallet:
      | { walletKobo: number; transactions: import("./dispatch.server").WalletTransaction[] }
      | undefined;
    let walletMeta: Record<string, unknown> = {};

    if (isWallet) {
      const wallet = await getStudentWallet(uid);
      walletMeta = wallet.appMetadata;
      if (wallet.walletKobo < fareKobo) {
        throw new Error(
          `Insufficient wallet balance (${money(wallet.walletKobo)}). Deposit at least ${money(fareKobo - wallet.walletKobo)} before ordering.`,
        );
      }

      // Deduct from student wallet before creating ride & pinging riders.
      updatedWallet = await updateStudentWallet(
        uid,
        wallet.walletKobo - fareKobo,
        {
          id: randomUUID(),
          type: "ride_payment",
          amount_kobo: fareKobo,
          label: `Ride: ${data.pickup} → ${data.destination}`,
          created_at: new Date().toISOString(),
        },
        wallet.appMetadata,
        wallet.transactions,
      );
    }

    const { data: ride, error: rideError } = await supabaseAdmin
      .from("rides")
      .insert({
        student_id: uid,
        student_name: data.studentName,
        student_phone: data.studentPhone,
        pickup: data.pickup,
        destination: data.destination,
        pickup_lat: data.pickupLat,
        pickup_lng: data.pickupLng,
        destination_lat: data.destinationLat,
        destination_lng: data.destinationLng,
        fare_kobo: fareKobo,
        currency: "NGN",
        distance_meters: metrics.distanceMeters,
        duration_seconds: metrics.durationSeconds,
        status: "REQUESTED",
        payment_status: isWallet ? "PAID" : "AWAITING_PAYMENT",
      })
      .select("*")
      .single();

    if (rideError || !ride) {
      if (isWallet && updatedWallet) {
        await updateStudentWallet(
          uid,
          updatedWallet.walletKobo + fareKobo,
          {
            id: randomUUID(),
            type: "ride_refund",
            amount_kobo: fareKobo,
            label: "Refund: ride request failed",
            created_at: new Date().toISOString(),
          },
          walletMeta,
          updatedWallet.transactions,
        );
      }
      throw new Error(rideError?.message ?? "Unable to create ride request.");
    }

    if (isWallet) {
      const { error: paymentError } = await supabaseAdmin.from("payments").insert({
        ride_id: ride.id,
        provider_reference: `wallet_${ride.id}`,
        amount_kobo: fareKobo,
        currency: "NGN",
        status: "PAID",
        confirmed_at: new Date().toISOString(),
      });

      if (paymentError) {
        await supabaseAdmin.from("rides").delete().eq("id", ride.id);
        if (updatedWallet) {
          await updateStudentWallet(
            uid,
            updatedWallet.walletKobo + fareKobo,
            {
              id: randomUUID(),
              type: "ride_refund",
              amount_kobo: fareKobo,
              label: "Refund: payment record failed",
              created_at: new Date().toISOString(),
            },
            walletMeta,
            updatedWallet.transactions,
          );
        }
        throw new Error("Unable to record ride payment. Please retry.");
      }
    }

    const pin = generateTripPin();
    const { error: pinError } = await supabaseAdmin.from("trip_pins").insert({
      ride_id: ride.id,
      pin_hash: hashTripPin(ride.id, pin),
      expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      attempts: 0,
    });

    if (pinError) {
      if (isWallet) await supabaseAdmin.from("payments").delete().eq("ride_id", ride.id);
      await supabaseAdmin.from("rides").delete().eq("id", ride.id);
      if (isWallet && updatedWallet) {
        await updateStudentWallet(
          uid,
          updatedWallet.walletKobo + fareKobo,
          {
            id: randomUUID(),
            type: "ride_refund",
            amount_kobo: fareKobo,
            label: "Refund: PIN setup failed",
            created_at: new Date().toISOString(),
          },
          walletMeta,
          updatedWallet.transactions,
        );
      }
      throw new Error("Unable to initialize ride PIN. Please retry.");
    }

    const offeredCount = await dispatchOffersForRide(ride, uid);

    return {
      rideId: ride.id,
      pin,
      offeredCount,
      fareKobo,
      walletKobo: updatedWallet?.walletKobo,
    };
  });

export const repingStudentRide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ rideId: z.uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { dispatchOffersForRide } = await import("./dispatch.server");

    const { data: ride, error } = await supabaseAdmin
      .from("rides")
      .select("*")
      .eq("id", data.rideId)
      .eq("student_id", context.userId)
      .maybeSingle();

    if (error || !ride) throw new Error("Ride not found.");
    if (!["REQUESTED", "OFFERED"].includes(ride.status)) {
      throw new Error("Ride has already been assigned or closed.");
    }

    const offeredCount = await dispatchOffersForRide(ride, context.userId);
    return { offeredCount };
  });

export const cancelStudentRide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ rideId: z.uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getStudentWallet, updateStudentWallet } = await import("./dispatch.server");

    const { data: ride, error } = await supabaseAdmin
      .from("rides")
      .select("id,status,fare_kobo,payment_status,pickup,destination")
      .eq("id", data.rideId)
      .eq("student_id", context.userId)
      .maybeSingle();

    if (error || !ride) throw new Error("Ride not found.");
    if (!["REQUESTED", "OFFERED", "ACCEPTED", "ARRIVING_AT_PICKUP"].includes(ride.status)) {
      throw new Error("Cannot cancel a ride after pickup.");
    }

    const { error: updateError } = await supabaseAdmin
      .from("rides")
      .update({
        status: "CANCELLED",
        payment_status: ride.payment_status === "PAID" ? "REFUNDED" : ride.payment_status,
      })
      .eq("id", ride.id)
      .eq("student_id", context.userId);

    if (updateError) throw new Error("Unable to cancel ride.");

    await supabaseAdmin
      .from("ride_offers")
      .update({ response: "unavailable" })
      .eq("ride_id", ride.id)
      .eq("response", "pending");

    if (ride.payment_status === "PAID" && ride.fare_kobo > 0) {
      const wallet = await getStudentWallet(context.userId);
      await updateStudentWallet(
        context.userId,
        wallet.walletKobo + ride.fare_kobo,
        {
          id: randomUUID(),
          type: "ride_refund",
          amount_kobo: ride.fare_kobo,
          label: `Refund: ${ride.pickup} → ${ride.destination}`,
          created_at: new Date().toISOString(),
        },
        wallet.appMetadata,
        wallet.transactions,
      );
    }

    return { cancelled: true };
  });

export const payPendingRide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ rideId: z.uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getStudentWallet, updateStudentWallet } = await import("./dispatch.server");

    const uid = context.userId;
    const { data: ride, error } = await supabaseAdmin
      .from("rides")
      .select("id,rider_id,status,fare_kobo,currency,payment_status,pickup,destination")
      .eq("id", data.rideId)
      .eq("student_id", uid)
      .maybeSingle();

    if (error || !ride) throw new Error("Ride not found.");
    if (["CANCELLED", "EXPIRED"].includes(ride.status)) {
      throw new Error("Cancelled or expired rides do not require payment.");
    }

    let nextWalletKobo: number | undefined;
    if (ride.payment_status !== "PAID") {
      const wallet = await getStudentWallet(uid);
      if (wallet.walletKobo < ride.fare_kobo) {
        throw new Error(
          `Insufficient wallet balance (${money(wallet.walletKobo)}). Deposit at least ${money(ride.fare_kobo - wallet.walletKobo)} to pay for this ride.`,
        );
      }

      const updatedWallet = await updateStudentWallet(
        uid,
        wallet.walletKobo - ride.fare_kobo,
        {
          id: randomUUID(),
          type: "ride_payment",
          amount_kobo: ride.fare_kobo,
          label: `Settled ride: ${ride.pickup} → ${ride.destination}`,
          created_at: new Date().toISOString(),
        },
        wallet.appMetadata,
        wallet.transactions,
      );
      nextWalletKobo = updatedWallet.walletKobo;

      const { error: paymentError } = await supabaseAdmin.from("payments").upsert(
        {
          ride_id: ride.id,
          provider_reference: `wallet_${ride.id}`,
          amount_kobo: ride.fare_kobo,
          currency: ride.currency,
          status: "PAID",
          confirmed_at: new Date().toISOString(),
        },
        { onConflict: "provider_reference" },
      );

      if (paymentError) {
        await updateStudentWallet(
          uid,
          updatedWallet.walletKobo + ride.fare_kobo,
          {
            id: randomUUID(),
            type: "ride_refund",
            amount_kobo: ride.fare_kobo,
            label: "Refund: pending payment record failed",
            created_at: new Date().toISOString(),
          },
          wallet.appMetadata,
          updatedWallet.transactions,
        );
        throw new Error("Unable to record ride payment. Please retry.");
      }

      await supabaseAdmin
        .from("rides")
        .update({ payment_status: "PAID" })
        .eq("id", ride.id)
        .eq("student_id", uid);
    }

    if (ride.rider_id) {
      await supabaseAdmin.from("earnings_ledger").upsert(
        {
          rider_id: ride.rider_id,
          ride_id: ride.id,
          amount_kobo: ride.fare_kobo,
          settled: true,
        },
        { onConflict: "ride_id" },
      );
    }

    const nextStatus =
      ride.status === "COMPLETED_PENDING_PAYMENT" ? "COMPLETED" : ride.status;
    if (nextStatus !== ride.status) {
      await supabaseAdmin.from("rides").update({ status: nextStatus }).eq("id", ride.id);
    }

    return {
      paid: true,
      status: nextStatus,
      walletKobo: nextWalletKobo,
    };
  });

export const initiateFlutterwaveDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) =>
    z
      .object({
        amountNaira: z.number().min(100, "Minimum deposit is ₦100").max(50000),
        redirectUrl: z.string().url(),
      })
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { initiateFlutterwavePayment } = await import("./dispatch.server");
    const uid = context.userId;
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(uid);
    const user = userRes.user;
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const txRef = `shuttlex_dep_${uid}_${Date.now()}`;

    return initiateFlutterwavePayment({
      txRef,
      amountNaira: data.amountNaira,
      redirectUrl: data.redirectUrl,
      email: user?.email || `${uid}@student.shuttlex.local`,
      phone:
        user?.phone || (typeof meta["phone"] === "string" ? meta["phone"] : "08000000000"),
      name: typeof meta["full_name"] === "string" ? meta["full_name"] : "ShuttleX Student",
    });
  });

export const verifyFlutterwaveDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) =>
    z.object({ transactionId: z.string().min(1), txRef: z.string().min(1) }).parse(v),
  )
  .handler(async ({ data, context }) => {
    const { getStudentWallet, updateStudentWallet, verifyFlutterwaveTransaction } =
      await import("./dispatch.server");
    const uid = context.userId;

    if (!data.txRef.startsWith(`shuttlex_dep_${uid}_`)) {
      throw new Error("Invalid payment reference for this account.");
    }

    const wallet = await getStudentWallet(uid);
    const txId = `flw_${data.transactionId}`;
    if (wallet.transactions.some((t) => t.id === txId)) {
      return {
        walletKobo: wallet.walletKobo,
        transactions: wallet.transactions,
        alreadyCredited: true,
      };
    }

    const verified = await verifyFlutterwaveTransaction(data.transactionId);
    if (verified.txRef !== data.txRef) {
      throw new Error("Payment reference mismatch.");
    }

    const creditKobo = Math.round(verified.amountNaira * 100);
    const updated = await updateStudentWallet(
      uid,
      wallet.walletKobo + creditKobo,
      {
        id: txId,
        type: "deposit",
        amount_kobo: creditKobo,
        label: `Flutterwave deposit (${verified.txRef})`,
        created_at: new Date().toISOString(),
      },
      wallet.appMetadata,
      wallet.transactions,
    );

    return {
      ...updated,
      alreadyCredited: false,
    };
  });

export const confirmCashPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ rideId: z.uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uid = context.userId;

    const { data: ride, error } = await supabaseAdmin
      .from("rides")
      .select("id,rider_id,status,fare_kobo,currency,payment_status")
      .eq("id", data.rideId)
      .eq("student_id", uid)
      .maybeSingle();

    if (error || !ride) throw new Error("Ride not found.");
    if (["CANCELLED", "EXPIRED"].includes(ride.status)) {
      throw new Error("Cannot confirm payment for a cancelled or expired ride.");
    }

    if (ride.payment_status !== "PAID") {
      const { error: paymentError } = await supabaseAdmin.from("payments").upsert(
        {
          ride_id: ride.id,
          provider_reference: `cash_${ride.id}`,
          amount_kobo: ride.fare_kobo,
          currency: ride.currency,
          status: "PAID",
          confirmed_at: new Date().toISOString(),
        },
        { onConflict: "provider_reference" },
      );

      if (paymentError) {
        throw new Error("Unable to record cash payment confirmation.");
      }

      await supabaseAdmin
        .from("rides")
        .update({ payment_status: "PAID" })
        .eq("id", ride.id)
        .eq("student_id", uid);
    }

    if (ride.rider_id && ride.status === "COMPLETED_PENDING_PAYMENT") {
      await supabaseAdmin.from("earnings_ledger").upsert(
        {
          rider_id: ride.rider_id,
          ride_id: ride.id,
          amount_kobo: ride.fare_kobo,
          settled: true,
        },
        { onConflict: "ride_id" },
      );

      await supabaseAdmin.from("rides").update({ status: "COMPLETED" }).eq("id", ride.id);
      return { confirmed: true, status: "COMPLETED" };
    }

    return { confirmed: true, status: ride.status };
  });

export const searchStudentPlaces = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ query: z.string().trim().min(2).max(120) }).parse(v))
  .handler(async ({ data }) => {
    const key = process.env["GEOAPIFY_API_KEY"] || process.env["VITE_GEOAPIFY_API_KEY"];
    if (!key) return { results: [] as Array<{ label: string; latitude: number; longitude: number }> };

    const url = `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(data.query)}&filter=countrycode:ng&bias=proximity:4.6056,7.7614&limit=5&apiKey=${encodeURIComponent(key)}`;
    const res = await fetch(url);
    if (!res.ok) {
      return { results: [] as Array<{ label: string; latitude: number; longitude: number }> };
    }
    const json = (await res.json()) as {
      features?: Array<{
        properties?: { formatted?: string; name?: string; lat?: number; lon?: number };
      }>;
    };
    const results = (json.features ?? [])
      .map((f) => {
        const p = f.properties;
        if (!p || typeof p.lat !== "number" || typeof p.lon !== "number") return null;
        return {
          label: p.name || p.formatted || "Selected place",
          subtitle: p.formatted || "",
          latitude: p.lat,
          longitude: p.lon,
        };
      })
      .filter((x): x is { label: string; subtitle: string; latitude: number; longitude: number } => Boolean(x));

    return { results };
  });
