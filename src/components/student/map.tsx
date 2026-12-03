import { useEffect, useRef, useState } from "react";
import { Layers, LocateFixed, Minus, Navigation, Plus } from "lucide-react";
import campusBikeRoutes from "@/lib/campus/campus-bike-routes.json";
import { CAMPUS_LANDMARKS, type CampusLandmark } from "@/lib/student/model";

interface StudentMapLayer {
  id: string;
  type: string;
  source?: string;
  "source-layer"?: string;
}
interface StudentMapMarker {
  setLngLat(lngLat: [number, number]): StudentMapMarker;
  addTo(map: StudentMapInstance): StudentMapMarker;
  remove(): void;
}
interface StudentMapInstance {
  setCenter(center: [number, number]): void;
  setZoom(zoom: number): void;
  getZoom(): number;
  setStyle(style: string): void;
  getStyle(): { layers?: StudentMapLayer[] } | undefined;
  getLayer(id: string): unknown;
  setPaintProperty(layerId: string, name: string, value: unknown): void;
  flyTo(options: { center: [number, number]; zoom?: number; pitch?: number; bearing?: number }): void;
  easeTo(options: {
    center?: [number, number];
    zoom?: number;
    pitch?: number;
    bearing?: number;
    duration?: number;
  }): void;
  fitBounds(
    bounds: [[number, number], [number, number]],
    options?: { padding?: number; maxZoom?: number },
  ): void;
  getSource(id: string): { setData(data: unknown): void } | undefined;
  addSource(id: string, source: unknown): void;
  addLayer(layer: unknown): void;
  removeLayer(id: string): void;
  removeSource(id: string): void;
  on(event: string, cb: (e: { lngLat?: { lng: number; lat: number } }) => void): void;
  remove(): void;
}
interface StudentMapboxGL {
  accessToken: string;
  Map: new (options: {
    container: HTMLElement;
    style: string;
    center: [number, number];
    zoom: number;
    pitch?: number;
    bearing?: number;
    attributionControl?: boolean;
  }) => StudentMapInstance;
  Marker: new (options?: { element?: HTMLElement; anchor?: string }) => StudentMapMarker;
}

const MAPBOX_NAVIGATION_STYLE = "mapbox://styles/mapbox/navigation-day-v1";
const MAPBOX_SATELLITE_STYLE = "mapbox://styles/mapbox/satellite-streets-v12";

function getWindowMapbox(): StudentMapboxGL | undefined {
  return (window as unknown as { mapboxgl?: StudentMapboxGL }).mapboxgl;
}

let loading: Promise<StudentMapboxGL> | null = null;
function loadMapbox(): Promise<StudentMapboxGL> {
  if (loading) return loading;
  loading = new Promise<StudentMapboxGL>((resolve, reject) => {
    const token = import.meta.env["VITE_MAPBOX_ACCESS_TOKEN"];
    if (!token) {
      reject(new Error("Mapbox access token (VITE_MAPBOX_ACCESS_TOKEN) is not configured."));
      return;
    }
    const existing = getWindowMapbox();
    if (existing) {
      existing.accessToken = token;
      resolve(existing);
      return;
    }
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://api.mapbox.com/mapbox-gl-js/v3.9.4/mapbox-gl.css";
    document.head.appendChild(css);

    const script = document.createElement("script");
    script.src = "https://api.mapbox.com/mapbox-gl-js/v3.9.4/mapbox-gl.js";
    script.async = true;
    script.onload = () => {
      const loaded = getWindowMapbox();
      if (!loaded) {
        reject(new Error("Mapbox unavailable"));
        return;
      }
      loaded.accessToken = token;
      resolve(loaded);
    };
    script.onerror = () => reject(new Error("Mapbox unavailable"));
    document.head.appendChild(script);
  });
  return loading;
}

function addCampusNetworkLayer(map: StudentMapInstance) {
  try {
    if (!map.getSource("campus-bike-network")) {
      map.addSource("campus-bike-network", { type: "geojson", data: campusBikeRoutes });
    }
    if (!map.getLayer("campus-bike-network-line")) {
      map.addLayer({
        id: "campus-bike-network-line",
        type: "line",
        source: "campus-bike-network",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#12965d",
          "line-width": 2.5,
          "line-opacity": 0.45,
          "line-dasharray": [2, 2],
        },
      });
    }
  } catch {
    // Ignore if map style is not ready
  }
}

function add3DBuildingsLayer(map: StudentMapInstance) {
  try {
    if (map.getLayer("shuttlex-3d-buildings")) return;
    const layers = map.getStyle()?.layers ?? [];
    const buildingLayer = layers.find(
      (l) => l.source && (l["source-layer"] === "building" || l.id.toLowerCase().includes("building")),
    );
    if (!buildingLayer?.source) return;
    map.addLayer({
      id: "shuttlex-3d-buildings",
      source: buildingLayer.source,
      "source-layer": buildingLayer["source-layer"] || "building",
      type: "fill-extrusion",
      minzoom: 14.5,
      paint: {
        "fill-extrusion-color": "#cfd6d9",
        "fill-extrusion-height": ["coalesce", ["get", "height"], 12],
        "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
        "fill-extrusion-opacity": 0.72,
      },
    });
  } catch {
    // Ignore if active style has no vector building source
  }
}

function applyUberDayTheme(map: StudentMapInstance) {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    const id = layer.id.toLowerCase();
    try {
      if (layer.type === "background") {
        map.setPaintProperty(layer.id, "background-color", "#dde2e3");
      } else if (layer.type === "fill" && id.includes("water")) {
        map.setPaintProperty(layer.id, "fill-color", "#a6cbe3");
      } else if (
        layer.type === "fill" &&
        (id.includes("park") || id.includes("green") || id.includes("landuse"))
      ) {
        map.setPaintProperty(layer.id, "fill-color", "#b0ddba");
      } else if (
        layer.type === "line" &&
        !id.includes("case") &&
        (id.includes("motorway") || id.includes("trunk") || id.includes("primary"))
      ) {
        map.setPaintProperty(layer.id, "line-color", "#a6b5dd");
      } else if (
        layer.type === "line" &&
        !id.includes("case") &&
        (id.includes("street") ||
          id.includes("secondary") ||
          id.includes("tertiary") ||
          id.includes("minor") ||
          id.includes("service"))
      ) {
        map.setPaintProperty(layer.id, "line-color", "#f8fbfc");
      } else if (layer.type === "symbol" && (id.includes("road") || id.includes("label"))) {
        map.setPaintProperty(layer.id, "text-color", "#64686b");
        map.setPaintProperty(layer.id, "text-halo-color", "#ffffff");
        map.setPaintProperty(layer.id, "text-halo-width", 1.2);
      }
    } catch {
      // Ignore layers whose paint properties don't accept static overrides
    }
  }
}

function createUberPinWithPill(kind: "pickup" | "destination", text: string) {
  const wrap = document.createElement("div");
  wrap.style.display = "flex";
  wrap.style.alignItems = "center";
  wrap.style.gap = "8px";
  wrap.style.pointerEvents = "none";

  const marker = document.createElement("div");
  marker.style.display = "flex";
  marker.style.alignItems = "center";
  marker.style.justifyContent = "center";
  marker.style.width = "16px";
  marker.style.height = "16px";
  marker.style.background = "#0f172a";
  marker.style.borderRadius = kind === "pickup" ? "50%" : "2px";
  marker.style.boxShadow = "0 2px 6px rgba(0,0,0,0.35)";

  const inner = document.createElement("div");
  inner.style.width = "6px";
  inner.style.height = "6px";
  inner.style.background = "#ffffff";
  inner.style.borderRadius = kind === "pickup" ? "50%" : "1px";
  marker.appendChild(inner);

  const pill = document.createElement("div");
  pill.style.background = "#ffffff";
  pill.style.color = "#0f172a";
  pill.style.padding = "5px 10px";
  pill.style.borderRadius = "6px";
  pill.style.fontSize = "12px";
  pill.style.fontWeight = "600";
  pill.style.whiteSpace = "nowrap";
  pill.style.maxWidth = "175px";
  pill.style.overflow = "hidden";
  pill.style.textOverflow = "ellipsis";
  pill.style.boxShadow = "0 4px 14px rgba(15,23,42,0.18)";
  pill.textContent = text;

  wrap.appendChild(marker);
  wrap.appendChild(pill);
  return wrap;
}

function createRiderMarkerElement() {
  const wrap = document.createElement("div");
  wrap.style.display = "flex";
  wrap.style.flexDirection = "column";
  wrap.style.alignItems = "center";

  const pin = document.createElement("div");
  pin.style.display = "flex";
  pin.style.alignItems = "center";
  pin.style.justifyContent = "center";
  pin.style.width = "32px";
  pin.style.height = "32px";
  pin.style.borderRadius = "50%";
  pin.style.background = "#0f172a";
  pin.style.color = "#ffffff";
  pin.style.border = "2.5px solid #ffffff";
  pin.style.boxShadow = "0 4px 14px rgba(15, 23, 42, 0.45)";
  pin.innerHTML =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>';

  wrap.appendChild(pin);
  return wrap;
}

export interface LatLng {
  latitude: number;
  longitude: number;
}

export function StudentMap({
  pickup,
  pickupLabel,
  destination,
  destinationLabel,
  riderLocation,
  encodedPolyline,
  onMapPick,
  onRecenterGps,
  onSelectLandmark,
}: {
  pickup: LatLng | null;
  pickupLabel?: string | undefined;
  destination: LatLng | null;
  destinationLabel?: string | undefined;
  riderLocation?: LatLng | null;
  encodedPolyline: string | null;
  onMapPick?: ((coords: LatLng) => void) | undefined;
  onRecenterGps?: (() => void) | undefined;
  onSelectLandmark?: ((landmark: CampusLandmark) => void) | undefined;
}) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<StudentMapInstance | null>(null);
  const pickupMarker = useRef<StudentMapMarker | null>(null);
  const destMarker = useRef<StudentMapMarker | null>(null);
  const riderMarker = useRef<StudentMapMarker | null>(null);
  const landmarkMarkers = useRef<StudentMapMarker[]>([]);
  const onMapPickRef = useRef(onMapPick);
  const onSelectLandmarkRef = useRef(onSelectLandmark);
  const [ready, setReady] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const mapStyleRef = useRef<"navigation" | "satellite">("navigation");
  const [mapStyle, setMapStyle] = useState<"navigation" | "satellite">("navigation");
  const [is3D, setIs3D] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    onMapPickRef.current = onMapPick;
  }, [onMapPick]);

  useEffect(() => {
    onSelectLandmarkRef.current = onSelectLandmark;
  }, [onSelectLandmark]);

  useEffect(() => {
    let cancelled = false;
    void loadMapbox()
      .then((mapboxgl) => {
        if (cancelled || !element.current) return;
        const instance = new mapboxgl.Map({
          container: element.current,
          style: MAPBOX_NAVIGATION_STYLE,
          center: [4.6056, 7.7614],
          zoom: 15.5,
          pitch: 45,
          bearing: -12,
        });
        instance.on("load", () => {
          if (!cancelled) {
            applyUberDayTheme(instance);
            add3DBuildingsLayer(instance);
            addCampusNetworkLayer(instance);
            map.current = instance;
            setReady(true);
          }
        });
        instance.on("style.load", () => {
          if (!cancelled) {
            if (mapStyleRef.current === "navigation") {
              applyUberDayTheme(instance);
              add3DBuildingsLayer(instance);
            }
            addCampusNetworkLayer(instance);
            setStyleRevision((r) => r + 1);
          }
        });
        instance.on("click", (e) => {
          if (e.lngLat && onMapPickRef.current) {
            onMapPickRef.current({ latitude: e.lngLat.lat, longitude: e.lngLat.lng });
          }
        });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Map unavailable");
      });

    return () => {
      cancelled = true;
      pickupMarker.current?.remove();
      destMarker.current?.remove();
      riderMarker.current?.remove();
      for (const lm of landmarkMarkers.current) lm.remove();
      landmarkMarkers.current = [];
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Render clickable campus landmark pins so students can inspect spot photo/video references
  useEffect(() => {
    const mb = getWindowMapbox();
    if (!ready || !map.current || !mb) return;
    for (const lm of landmarkMarkers.current) lm.remove();
    landmarkMarkers.current = CAMPUS_LANDMARKS.map((landmark) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.title = `${landmark.name} — View photo & video`;
      btn.style.width = "14px";
      btn.style.height = "14px";
      btn.style.borderRadius = "50%";
      btn.style.background = landmark.imageUrl || landmark.videoUrl ? "#12965d" : "#64748b";
      btn.style.border = "2px solid #ffffff";
      btn.style.boxShadow = "0 2px 6px rgba(15,23,42,0.35)";
      btn.style.cursor = "pointer";
      btn.onclick = (ev) => {
        ev.stopPropagation();
        onSelectLandmarkRef.current?.(landmark);
      };
      return new mb.Marker({ element: btn })
        .setLngLat([landmark.longitude, landmark.latitude])
        .addTo(map.current!);
    });
  }, [ready]);

  useEffect(() => {
    const mb = getWindowMapbox();
    if (!ready || !map.current || !mb) return;

    pickupMarker.current?.remove();
    pickupMarker.current = null;
    if (pickup) {
      pickupMarker.current = new mb.Marker({
        element: createUberPinWithPill("pickup", `From ${pickupLabel || "Pickup"}`),
        anchor: "left",
      })
        .setLngLat([pickup.longitude, pickup.latitude])
        .addTo(map.current);
    }

    destMarker.current?.remove();
    destMarker.current = null;
    if (destination) {
      destMarker.current = new mb.Marker({
        element: createUberPinWithPill("destination", `To ${destinationLabel || "Destination"}`),
        anchor: "left",
      })
        .setLngLat([destination.longitude, destination.latitude])
        .addTo(map.current);
    }

    if (pickup && destination) {
      const minLng = Math.min(pickup.longitude, destination.longitude);
      const maxLng = Math.max(pickup.longitude, destination.longitude);
      const minLat = Math.min(pickup.latitude, destination.latitude);
      const maxLat = Math.max(pickup.latitude, destination.latitude);
      map.current.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        { padding: 70, maxZoom: pickupLabel === "My current location" ? 16.5 : 15.5 },
      );
    } else if (pickup) {
      map.current.flyTo({
        center: [pickup.longitude, pickup.latitude],
        zoom: pickupLabel === "My current location" ? 16.5 : 15.5,
      });
    }
  }, [
    ready,
    pickup?.latitude,
    pickup?.longitude,
    pickupLabel,
    destination?.latitude,
    destination?.longitude,
    destinationLabel,
  ]);

  useEffect(() => {
    const currentMap = map.current;
    if (!ready || !currentMap) return;

    const clearRoute = () => {
      try {
        currentMap.removeLayer("uber-route-line");
        currentMap.removeLayer("uber-route-casing");
        currentMap.removeSource("uber-route");
      } catch {
        // Layer not yet added
      }
    };

    if (!pickup || !destination || !encodedPolyline) {
      clearRoute();
      return;
    }

    let cancelled = false;
    const drawCoordinates = (coordinates: number[][]) => {
      if (cancelled || !map.current || coordinates.length < 2) return;
      const geojson = {
        type: "Feature",
        geometry: { type: "LineString", coordinates },
      };
      const existing = map.current.getSource("uber-route");
      if (existing) {
        existing.setData(geojson);
      } else {
        map.current.addSource("uber-route", { type: "geojson", data: geojson });
        map.current.addLayer({
          id: "uber-route-casing",
          type: "line",
          source: "uber-route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#ffffff",
            "line-width": 8,
            "line-opacity": 0.9,
          },
        });
        map.current.addLayer({
          id: "uber-route-line",
          type: "line",
          source: "uber-route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#000000",
            "line-width": 5,
            "line-opacity": 1,
          },
        });
      }
    };

    void import("@googlemaps/polyline-codec").then((mod) => {
      const decodeFn = mod.decode ?? mod.default?.decode;
      if (!decodeFn) return;
      const coords = decodeFn(encodedPolyline).map(([lat, lng]) => [lng ?? 0, lat ?? 0]);
      drawCoordinates(coords);
    });

    return () => {
      cancelled = true;
    };
  }, [
    ready,
    styleRevision,
    encodedPolyline,
    pickup?.latitude,
    pickup?.longitude,
    destination?.latitude,
    destination?.longitude,
  ]);

  useEffect(() => {
    const mb = getWindowMapbox();
    if (!ready || !map.current || !mb) return;

    if (!riderLocation) {
      riderMarker.current?.remove();
      riderMarker.current = null;
      return;
    }

    const lngLat: [number, number] = [riderLocation.longitude, riderLocation.latitude];
    if (!riderMarker.current) {
      riderMarker.current = new mb.Marker({ element: createRiderMarkerElement() })
        .setLngLat(lngLat)
        .addTo(map.current);
    } else {
      riderMarker.current.setLngLat(lngLat);
    }
  }, [ready, riderLocation?.latitude, riderLocation?.longitude]);

  if (error) {
    return (
      <div className="flex h-full min-h-[340px] flex-col items-center justify-center rounded-xl bg-slate-100 p-6 text-center">
        <Navigation className="text-slate-900" size={28} />
        <strong className="mt-2 text-sm text-slate-900">UNIOSUN Campus Map</strong>
        <p className="mt-1 text-xs text-slate-500">{error}</p>
      </div>
    );
  }

  function toggleMapStyle() {
    if (!map.current) return;
    const next = mapStyle === "navigation" ? "satellite" : "navigation";
    mapStyleRef.current = next;
    setMapStyle(next);
    map.current.setStyle(
      next === "satellite" ? MAPBOX_SATELLITE_STYLE : MAPBOX_NAVIGATION_STYLE,
    );
  }

  function toggle3DMode() {
    if (!map.current) return;
    const next = !is3D;
    setIs3D(next);
    map.current.easeTo({
      pitch: next ? 48 : 0,
      bearing: next ? -12 : 0,
      duration: 500,
    });
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div ref={element} className="h-full w-full" aria-label="Campus ride map" />
      <div className="absolute bottom-7 left-3 z-10 flex items-center gap-2">
        <button
          type="button"
          aria-label={mapStyle === "satellite" ? "Switch to streets view" : "Switch to satellite view"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-md hover:bg-slate-100"
          onClick={toggleMapStyle}
        >
          <Layers size={14} />
          {mapStyle === "satellite" ? "Streets" : "Satellite"}
        </button>
        <button
          type="button"
          aria-label={is3D ? "Switch to 2D view" : "Switch to 3D navigation view"}
          className={`inline-flex items-center rounded-lg border px-2.5 py-1.5 text-xs font-bold shadow-md ${
            is3D
              ? "border-slate-900 bg-slate-900 text-white"
              : "border-slate-200 bg-white text-slate-800 hover:bg-slate-100"
          }`}
          onClick={toggle3DMode}
        >
          {is3D ? "3D" : "2D"}
        </button>
      </div>
      <div className="absolute right-3 bottom-7 z-10 flex flex-col gap-2">
        {onRecenterGps && (
          <button
            type="button"
            aria-label="Center on my location"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 shadow-md hover:bg-slate-100"
            onClick={onRecenterGps}
          >
            <LocateFixed size={15} />
          </button>
        )}
        <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
          <button
            type="button"
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-200 text-slate-700 hover:bg-slate-100"
            onClick={() => {
              if (map.current) map.current.setZoom(map.current.getZoom() + 1);
            }}
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-100"
            onClick={() => {
              if (map.current) map.current.setZoom(map.current.getZoom() - 1);
            }}
          >
            <Minus size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
