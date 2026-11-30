import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  STUDENT_ACTIVE_STATUSES,
  calculateFareKobo,
  createRideSchema,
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

export const getStudentState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uid = context.userId;

    const [{ data: activeRide, error: activeError }, { data: history, error: historyError }] =
      await Promise.all([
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

    const heartbeatCutoff = new Date(Date.now() - 45_000).toISOString();
    const { count: onlineRidersCount } = await supabaseAdmin
      .from("rider_sessions")
      .select("id", { count: "exact", head: true })
      .eq("online", true)
      .eq("gps_ok", true)
      .eq("push_ok", true)
      .gt("last_heartbeat", heartbeatCutoff)
      .gt("expires_at", new Date().toISOString())
      .neq("rider_id", uid);

    return {
      userId: uid,
      activeRide: activeRide ?? null,
      rider,
      pendingOffersCount,
      onlineRidersCount: onlineRidersCount ?? 0,
      history: history ?? [],
    };
  });

export const requestStudentRide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => createRideSchema.parse(v))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { computeRouteMetrics, dispatchOffersForRide, generateTripPin, hashTripPin } =
      await import("./dispatch.server");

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
      })
      .select("*")
      .single();

    if (rideError || !ride) {
      throw new Error(rideError?.message ?? "Unable to create ride request.");
    }

    const pin = generateTripPin();
    const { error: pinError } = await supabaseAdmin.from("trip_pins").insert({
      ride_id: ride.id,
      pin_hash: hashTripPin(ride.id, pin),
      expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      attempts: 0,
    });

    if (pinError) {
      await supabaseAdmin.from("rides").delete().eq("id", ride.id);
      throw new Error("Unable to initialize ride PIN. Please retry.");
    }

    const offeredCount = await dispatchOffersForRide(ride, uid);

    return {
      rideId: ride.id,
      pin,
      offeredCount,
      fareKobo,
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

    const { data: ride, error } = await supabaseAdmin
      .from("rides")
      .select("id,status")
      .eq("id", data.rideId)
      .eq("student_id", context.userId)
      .maybeSingle();

    if (error || !ride) throw new Error("Ride not found.");
    if (!["REQUESTED", "OFFERED", "ACCEPTED", "ARRIVING_AT_PICKUP"].includes(ride.status)) {
      throw new Error("Cannot cancel a ride after pickup.");
    }

    const { error: updateError } = await supabaseAdmin
      .from("rides")
      .update({ status: "CANCELLED" })
      .eq("id", ride.id)
      .eq("student_id", context.userId);

    if (updateError) throw new Error("Unable to cancel ride.");

    await supabaseAdmin
      .from("ride_offers")
      .update({ response: "unavailable" })
      .eq("ride_id", ride.id)
      .eq("response", "pending");

    return { cancelled: true };
  });
