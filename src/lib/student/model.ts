import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import rawLandmarks from "@/lib/campus/campus-landmarks.json";

export type Row<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{9,14}$/, "Enter a valid phone number.");

export function normalizePhone(countryCode: string, raw: string) {
  const digits = raw.replace(/\D/g, "");
  const codeDigits = countryCode.replace(/\D/g, "");
  if (!digits) return "";
  if (raw.trim().startsWith("+")) return `+${digits}`;
  if (digits.startsWith(codeDigits) && digits.length > codeDigits.length + 6) return `+${digits}`;
  return `${countryCode}${digits.replace(/^0+/, "")}`;
}

export function money(kobo: number, currency = "NGN") {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(kobo / 100);
}

export function label(value: string) {
  return value.toLowerCase().replaceAll("_", " ");
}

export function pageHead(title: string, description: string) {
  return {
    meta: [
      { title: `${title} · ShuttleX Student` },
      { name: "description", content: description },
    ],
  };
}

export interface CampusLandmark {
  id: string;
  name: string;
  subtitle: string;
  category?: string;
  imageUrl?: string;
  videoUrl?: string;
  latitude: number;
  longitude: number;
}

interface RawLandmarkFeature {
  properties?: {
    id?: string;
    name?: string;
    subtitle?: string;
    category?: string;
    imageUrl?: string;
    videoUrl?: string;
  };
  geometry?: {
    type?: string;
    coordinates?: number[];
  };
}

/**
 * Loads curated UNIOSUN campus landmarks from QGIS-compatible GeoJSON (`campus-landmarks.json`),
 * supporting custom photo (`imageUrl`) and video (`videoUrl`) references per spot.
 */
export const CAMPUS_LANDMARKS: CampusLandmark[] = (
  (rawLandmarks as { features?: RawLandmarkFeature[] }).features ?? []
)
  .map((f, idx) => {
    const coords = f.geometry?.coordinates;
    const p = f.properties;
    if (
      !coords ||
      typeof coords[0] !== "number" ||
      typeof coords[1] !== "number" ||
      !p?.name
    ) {
      return null;
    }
    return {
      id: p.id || `landmark-${idx}`,
      name: p.name,
      subtitle: p.subtitle || "",
      category: p.category || "landmark",
      imageUrl: p.imageUrl || "",
      videoUrl: p.videoUrl || "",
      latitude: coords[1],
      longitude: coords[0],
    };
  })
  .filter((item): item is NonNullable<typeof item> => item !== null);

export const STUDENT_ACTIVE_STATUSES = [
  "REQUESTED",
  "OFFERED",
  "ACCEPTED",
  "ARRIVING_AT_PICKUP",
  "ARRIVED_AT_PICKUP",
  "IN_PROGRESS",
  "COMPLETED_PENDING_PAYMENT",
] as const;

export const createRideSchema = z.object({
  pickup: z.string().trim().min(2, "Select a pickup point").max(200),
  destination: z.string().trim().min(2, "Select a destination").max(200),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  destinationLat: z.number().min(-90).max(90),
  destinationLng: z.number().min(-180).max(180),
  studentName: z.string().trim().min(2, "Enter your name").max(100),
  studentPhone: phoneSchema,
  paymentMethod: z.enum(["wallet", "cash"]).default("wallet"),
});

export const routeEstimateSchema = z.object({
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  destinationLat: z.number().min(-90).max(90),
  destinationLng: z.number().min(-180).max(180),
});

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.asin(Math.sqrt(Math.min(1, a))));
}

export function calculateFareKobo(distanceMeters: number): number {
  const baseKobo = 20000;
  const perKmKobo = 10000;
  const km = Math.max(0, distanceMeters) / 1000;
  const raw = baseKobo + km * perKmKobo;
  const rounded = Math.round(raw / 5000) * 5000;
  return Math.max(20000, rounded);
}

export function estimateDurationSeconds(distanceMeters: number): number {
  return Math.max(60, Math.round(distanceMeters / 6.1));
}
