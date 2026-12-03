import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { routeTree } from "@/routeTree.gen";
import {
  CAMPUS_LANDMARKS,
  calculateFareKobo,
  createRideSchema,
  estimateDurationSeconds,
  haversineMeters,
} from "@/lib/student/model";
import { hashTripPin } from "@/lib/student/dispatch.server";
import { findCampusBikeRoute } from "@/lib/campus/campus-router";

describe("ShuttleX Student standalone app", () => {
  it("matches routes for / and /payment-success instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/").at(-1)?.routeId).not.toBe(rootRouteId);
    expect(router.matchRoutes("/payment-success").at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("calculates campus bike fares with a ₦200 minimum rounded to ₦50", () => {
    expect(calculateFareKobo(0)).toBe(20000);
    expect(calculateFareKobo(300)).toBe(25000);
    expect(calculateFareKobo(1500)).toBe(35000);
    expect(estimateDurationSeconds(1200)).toBeGreaterThanOrEqual(60);
  });

  it("computes Haversine distances accurately between campus landmarks", () => {
    const gate = CAMPUS_LANDMARKS[0]!;
    const senate = CAMPUS_LANDMARKS[1]!;
    const dist = haversineMeters(gate.latitude, gate.longitude, senate.latitude, senate.longitude);
    expect(dist).toBeGreaterThan(200);
    expect(dist).toBeLessThan(1500);
  });

  it("hashes trip PINs identically to the SQL verify_trip_pin routine", () => {
    const rideId = "11111111-2222-3333-4444-555555555555";
    const pin = "4829";
    const expected = createHash("sha256").update(`${rideId}:${pin}`, "utf8").digest("hex");
    expect(hashTripPin(rideId, pin)).toBe(expected);
  });

  it("validates ride order payloads strictly", () => {
    const valid = createRideSchema.safeParse({
      pickup: "UNIOSUN Main Gate",
      destination: "Senate Building",
      pickupLat: 7.7592,
      pickupLng: 4.6021,
      destinationLat: 7.7618,
      destinationLng: 4.6058,
      studentName: "Adebayo Tolu",
      studentPhone: "+2348012345678",
    });
    expect(valid.success).toBe(true);

    const invalid = createRideSchema.safeParse({
      pickup: "",
      destination: "Senate Building",
      pickupLat: 7.7592,
      pickupLng: 4.6021,
      destinationLat: 7.7618,
      destinationLng: 4.6058,
      studentName: "A",
      studentPhone: "080",
    });
    expect(invalid.success).toBe(false);
  });
});

  it("routes along the QGIS campus bike network and returns null outside campus", () => {
    const gate = CAMPUS_LANDMARKS[0]!;
    const senate = CAMPUS_LANDMARKS[1]!;
    const campusRoute = findCampusBikeRoute(
      gate.latitude,
      gate.longitude,
      senate.latitude,
      senate.longitude,
    );
    expect(campusRoute).not.toBeNull();
    expect(campusRoute!.coordinates.length).toBeGreaterThanOrEqual(4);
    expect(campusRoute!.encodedPolyline.length).toBeGreaterThan(5);

    const outsideRoute = findCampusBikeRoute(6.5244, 3.3792, 6.4541, 3.3947);
    expect(outsideRoute).toBeNull();
  });
