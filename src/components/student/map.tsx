import { useEffect, useRef, useState } from "react";
import { Navigation } from "lucide-react";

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

export interface LatLng {
  latitude: number;
  longitude: number;
}

export function StudentMap({
  focusPoint,
  onMapPick,
}: {
  focusPoint?: LatLng | null;
  onMapPick?: ((coords: LatLng) => void) | undefined;
}) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<StudentMapboxMap | null>(null);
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
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !map.current || !focusPoint) return;
    map.current.flyTo({ center: [focusPoint.longitude, focusPoint.latitude], zoom: 15 });
  }, [ready, focusPoint?.latitude, focusPoint?.longitude]);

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
