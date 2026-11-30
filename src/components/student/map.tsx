import { useEffect, useRef, useState } from "react";
import { Navigation } from "lucide-react";

interface StudentMapboxMarker {
  setLngLat(lngLat: [number, number]): StudentMapboxMarker;
  addTo(map: StudentMapboxMap): StudentMapboxMarker;
  remove(): void;
}
interface StudentMapboxMap {
  setCenter(center: [number, number]): void;
  setZoom(zoom: number): void;
  flyTo(options: { center: [number, number]; zoom?: number }): void;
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
  Marker: new (options?: { element?: HTMLElement; color?: string }) => StudentMapboxMarker;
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

function createRiderMarkerElement() {
  const wrap = document.createElement("div");
  wrap.style.display = "flex";
  wrap.style.flexDirection = "column";
  wrap.style.alignItems = "center";

  // Uber-style circular location pin with directional navigation icon
  const pin = document.createElement("div");
  pin.style.display = "flex";
  pin.style.alignItems = "center";
  pin.style.justifyContent = "center";
  pin.style.width = "34px";
  pin.style.height = "34px";
  pin.style.borderRadius = "50%";
  pin.style.background = "#0f172a";
  pin.style.color = "#ffffff";
  pin.style.border = "2.5px solid #ffffff";
  pin.style.boxShadow = "0 4px 14px rgba(15, 23, 42, 0.45)";
  pin.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>';

  const stem = document.createElement("div");
  stem.style.width = "3px";
  stem.style.height = "7px";
  stem.style.background = "#0f172a";
  stem.style.borderRadius = "0 0 2px 2px";
  stem.style.marginTop = "-1px";

  wrap.appendChild(pin);
  wrap.appendChild(stem);
  return wrap;
}

function createTargetMarkerElement(label: string) {
  if (label === "P") {
    // Student location dot (Uber/Google Maps style dot with soft halo)
    const halo = document.createElement("div");
    halo.style.display = "flex";
    halo.style.alignItems = "center";
    halo.style.justifyContent = "center";
    halo.style.width = "28px";
    halo.style.height = "28px";
    halo.style.borderRadius = "50%";
    halo.style.background = "rgba(18, 150, 93, 0.22)";

    const dot = document.createElement("div");
    dot.style.width = "14px";
    dot.style.height = "14px";
    dot.style.borderRadius = "50%";
    dot.style.background = "#12965d";
    dot.style.border = "2.5px solid #ffffff";
    dot.style.boxShadow = "0 2px 8px rgba(0, 0, 0, 0.3)";

    halo.appendChild(dot);
    return halo;
  }

  const el = document.createElement("div");
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.width = "26px";
  el.style.height = "26px";
  el.style.borderRadius = "50%";
  el.style.background = "#0f172a";
  el.style.color = "#ffffff";
  el.style.fontSize = "11px";
  el.style.fontWeight = "800";
  el.style.border = "2.5px solid #ffffff";
  el.style.boxShadow = "0 3px 10px rgba(0,0,0,0.35)";
  el.textContent = label;
  return el;
}

export interface LatLng {
  latitude: number;
  longitude: number;
}

export function StudentMap({
  focusPoint,
  riderLocation,
  targetLocation,
  targetLabel,
  onMapPick,
}: {
  focusPoint?: LatLng | null;
  riderLocation?: LatLng | null;
  targetLocation?: LatLng | null;
  targetLabel?: string;
  onMapPick?: ((coords: LatLng) => void) | undefined;
}) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<StudentMapboxMap | null>(null);
  const riderMarker = useRef<StudentMapboxMarker | null>(null);
  const targetMarker = useRef<StudentMapboxMarker | null>(null);
  const onMapPickRef = useRef(onMapPick);
  const [ready, setReady] = useState(false);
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
          style: "mapbox://styles/mapbox/streets-v12",
          center: [4.6056, 7.7614],
          zoom: 14.5,
        });
        instance.on("load", () => {
          if (!cancelled) {
            map.current = instance;
            setReady(true);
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
      riderMarker.current?.remove();
      targetMarker.current?.remove();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !map.current || !focusPoint) return;
    map.current.flyTo({ center: [focusPoint.longitude, focusPoint.latitude], zoom: 15 });
  }, [ready, focusPoint?.latitude, focusPoint?.longitude]);

  // Live rider marker (shown only after a rider accepts the ride)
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
      map.current.flyTo({ center: lngLat, zoom: 15.5 });
    } else {
      riderMarker.current.setLngLat(lngLat);
    }
  }, [ready, riderLocation?.latitude, riderLocation?.longitude]);

  // Active ride target marker (pickup before trip start, destination during trip)
  useEffect(() => {
    const mb = getWindowMapbox();
    if (!ready || !map.current || !mb) return;

    targetMarker.current?.remove();
    targetMarker.current = null;
    if (targetLocation) {
      targetMarker.current = new mb.Marker({
        element: createTargetMarkerElement(targetLabel || "P"),
      })
        .setLngLat([targetLocation.longitude, targetLocation.latitude])
        .addTo(map.current);
    }
  }, [ready, targetLocation?.latitude, targetLocation?.longitude, targetLabel]);

  if (error) {
    return (
      <div className="map-location-prompt">
        <Navigation className="text-primary" size={28} />
        <strong>UNIOSUN Campus Map</strong>
        <p>Select pickup and destination landmarks below to order your ride.</p>
      </div>
    );
  }

  return <div ref={element} className="rider-map" aria-label="Campus ride map" />;
}
