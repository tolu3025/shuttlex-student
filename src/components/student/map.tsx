import { useEffect, useRef, useState } from "react";
import { Layers, Minus, Navigation, Plus } from "lucide-react";

interface StudentMapboxMarker {
  setLngLat(lngLat: [number, number]): StudentMapboxMarker;
  addTo(map: StudentMapboxMap): StudentMapboxMarker;
  remove(): void;
}
interface StudentMapboxLayer {
  id: string;
  type: string;
}
interface StudentMapboxMap {
  setCenter(center: [number, number]): void;
  setZoom(zoom: number): void;
  getZoom(): number;
  setStyle(style: string): void;
  getStyle(): { layers?: StudentMapboxLayer[] } | undefined;
  setPaintProperty(layerId: string, name: string, value: unknown): void;
  flyTo(options: { center: [number, number]; zoom?: number }): void;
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
    attributionControl?: boolean;
  }) => StudentMapboxMap;
  Marker: new (options?: { element?: HTMLElement; anchor?: string }) => StudentMapboxMarker;
}

function getWindowMapbox(): StudentMapboxGL | undefined {
  return (window as unknown as { mapboxgl?: StudentMapboxGL }).mapboxgl;
}

let loading: Promise<StudentMapboxGL> | null = null;
function loadMapbox(): Promise<StudentMapboxGL> {
  if (loading) return loading;
  loading = new Promise<StudentMapboxGL>((resolve, reject) => {
    const token = import.meta.env["VITE_MAPBOX_ACCESS_TOKEN"];
    if (!token) {
      reject(new Error("Mapbox not configured"));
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

function applyUberDayTheme(map: StudentMapboxMap) {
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
}: {
  pickup: LatLng | null;
  pickupLabel?: string | undefined;
  destination: LatLng | null;
  destinationLabel?: string | undefined;
  riderLocation?: LatLng | null;
  encodedPolyline: string | null;
  onMapPick?: ((coords: LatLng) => void) | undefined;
}) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<StudentMapboxMap | null>(null);
  const pickupMarker = useRef<StudentMapboxMarker | null>(null);
  const destMarker = useRef<StudentMapboxMarker | null>(null);
  const riderMarker = useRef<StudentMapboxMarker | null>(null);
  const onMapPickRef = useRef(onMapPick);
  const [ready, setReady] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const mapStyleRef = useRef<"navigation" | "satellite">("navigation");
  const [mapStyle, setMapStyle] = useState<"navigation" | "satellite">("navigation");
  const [error, setError] = useState("");

  useEffect(() => {
    onMapPickRef.current = onMapPick;
  }, [onMapPick]);

  useEffect(() => {
    let cancelled = false;
    void loadMapbox()
      .then((mapboxgl) => {
        if (cancelled || !element.current) return;
        const instance = new mapboxgl.Map({
          container: element.current,
          style: "mapbox://styles/mapbox/navigation-day-v1",
          center: [4.6056, 7.7614],
          zoom: 15.5,
        });
        instance.on("load", () => {
          if (!cancelled) {
            applyUberDayTheme(instance);
            map.current = instance;
            setReady(true);
          }
        });
        instance.on("style.load", () => {
          if (!cancelled) {
            if (mapStyleRef.current === "navigation") {
              applyUberDayTheme(instance);
            }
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
      map.current?.remove();
      map.current = null;
    };
  }, []);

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

    if (!pickup || !destination) {
      clearRoute();
      return;
    }

    let cancelled = false;
    const drawCoordinates = (coordinates: number[][]) => {
      if (cancelled || !map.current) return;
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

    if (encodedPolyline) {
      void import("@googlemaps/polyline-codec").then((mod) => {
        const decodeFn = mod.decode ?? mod.default?.decode;
        if (!decodeFn) return;
        const coords = decodeFn(encodedPolyline).map(([lat, lng]) => [lng ?? 0, lat ?? 0]);
        drawCoordinates(coords);
      });
    } else {
      drawCoordinates([
        [pickup.longitude, pickup.latitude],
        [destination.longitude, destination.latitude],
      ]);
    }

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
        <p className="mt-1 text-xs text-slate-500">
          Select pickup and destination landmarks on the left to preview your trip.
        </p>
      </div>
    );
  }

  function toggleMapStyle() {
    if (!map.current) return;
    const next = mapStyle === "navigation" ? "satellite" : "navigation";
    mapStyleRef.current = next;
    setMapStyle(next);
    map.current.setStyle(
      next === "satellite"
        ? "mapbox://styles/mapbox/satellite-streets-v12"
        : "mapbox://styles/mapbox/navigation-day-v1",
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div ref={element} className="h-full w-full" aria-label="Campus ride map" />
      <button
        type="button"
        aria-label={mapStyle === "satellite" ? "Switch to streets view" : "Switch to satellite view"}
        className="absolute bottom-7 left-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-md hover:bg-slate-100"
        onClick={toggleMapStyle}
      >
        <Layers size={14} />
        {mapStyle === "satellite" ? "Streets" : "Satellite"}
      </button>
      <div className="absolute right-3 bottom-7 z-10 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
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
  );
}
