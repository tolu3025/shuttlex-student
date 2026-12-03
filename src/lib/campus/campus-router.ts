import { encode } from "@googlemaps/polyline-codec";
import rawGeoJson from "./campus-bike-routes.json";

export interface GeoJsonFeature {
  type: string;
  properties?: Record<string, unknown>;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
}

export interface GeoJsonFeatureCollection {
  type: string;
  features?: GeoJsonFeature[];
}

interface GraphNode {
  key: string;
  lat: number;
  lng: number;
  edges: Array<{ to: string; weight: number }>;
}

const MAX_SNAP_METERS = 400;
const BIKE_SPEED_MPS = 6.1; // ~22 km/h campus bike speed

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function nodeKey(lat: number, lng: number): string {
  return `${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function buildGraph(collection: GeoJsonFeatureCollection): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();

  const ensureNode = (lat: number, lng: number): GraphNode => {
    const key = nodeKey(lat, lng);
    let node = nodes.get(key);
    if (!node) {
      node = { key, lat, lng, edges: [] };
      nodes.set(key, node);
    }
    return node;
  };

  const addLine = (coords: unknown) => {
    if (!Array.isArray(coords) || coords.length < 2) return;
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      if (!Array.isArray(a) || !Array.isArray(b)) continue;
      const [lng1, lat1] = a as [number, number];
      const [lng2, lat2] = b as [number, number];
      if (
        typeof lat1 !== "number" ||
        typeof lng1 !== "number" ||
        typeof lat2 !== "number" ||
        typeof lng2 !== "number"
      ) {
        continue;
      }
      const n1 = ensureNode(lat1, lng1);
      const n2 = ensureNode(lat2, lng2);
      const dist = haversineMeters(lat1, lng1, lat2, lng2);
      if (dist > 0) {
        n1.edges.push({ to: n2.key, weight: dist });
        n2.edges.push({ to: n1.key, weight: dist });
      }
    }
  };

  for (const feature of collection.features ?? []) {
    const geom = feature.geometry;
    if (!geom) continue;
    if (geom.type === "LineString") {
      addLine(geom.coordinates);
    } else if (geom.type === "MultiLineString" && Array.isArray(geom.coordinates)) {
      for (const line of geom.coordinates) addLine(line);
    }
  }

  return nodes;
}

const cachedGraph = buildGraph(rawGeoJson as GeoJsonFeatureCollection);

function findNearestNode(
  graph: Map<string, GraphNode>,
  lat: number,
  lng: number,
): { node: GraphNode; distance: number } | null {
  let best: GraphNode | null = null;
  let bestDist = Infinity;
  for (const node of graph.values()) {
    const d = haversineMeters(lat, lng, node.lat, node.lng);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  if (!best || bestDist > MAX_SNAP_METERS) return null;
  return { node: best, distance: bestDist };
}

/**
 * Computes the shortest path along the custom QGIS-exported campus bike network
 * (`campus-bike-routes.json`). Returns `null` if either endpoint is outside the
 * mapped campus network (> 400 m from any bike track) or no path exists.
 */
export function findCampusBikeRoute(
  pickupLat: number,
  pickupLng: number,
  destinationLat: number,
  destinationLng: number,
  customCollection?: GeoJsonFeatureCollection,
): {
  distanceMeters: number;
  durationSeconds: number;
  coordinates: Array<[number, number]>;
  encodedPolyline: string;
} | null {
  const graph = customCollection ? buildGraph(customCollection) : cachedGraph;
  if (graph.size < 2) return null;

  const start = findNearestNode(graph, pickupLat, pickupLng);
  const end = findNearestNode(graph, destinationLat, destinationLng);
  if (!start || !end) return null;

  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const unvisited = new Set<string>(graph.keys());

  for (const key of graph.keys()) dist.set(key, Infinity);
  dist.set(start.node.key, 0);

  while (unvisited.size > 0) {
    let currentKey: string | null = null;
    let lowest = Infinity;
    for (const key of unvisited) {
      const d = dist.get(key) ?? Infinity;
      if (d < lowest) {
        lowest = d;
        currentKey = key;
      }
    }
    if (!currentKey || lowest === Infinity || currentKey === end.node.key) break;
    unvisited.delete(currentKey);

    const currentNode = graph.get(currentKey);
    if (!currentNode) continue;
    for (const edge of currentNode.edges) {
      if (!unvisited.has(edge.to)) continue;
      const alt = lowest + edge.weight;
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, currentKey);
      }
    }
  }

  const graphDistance = dist.get(end.node.key) ?? Infinity;
  if (!Number.isFinite(graphDistance)) return null;

  const pathKeys: string[] = [];
  let step: string | undefined = end.node.key;
  while (step) {
    pathKeys.unshift(step);
    if (step === start.node.key) break;
    step = prev.get(step);
  }
  if (pathKeys[0] !== start.node.key) return null;

  const coordinates: Array<[number, number]> = [[pickupLng, pickupLat]];
  for (const key of pathKeys) {
    const n = graph.get(key);
    if (n) coordinates.push([n.lng, n.lat]);
  }
  coordinates.push([destinationLng, destinationLat]);

  const totalMeters = Math.round(start.distance + graphDistance + end.distance);
  const latLngs: Array<[number, number]> = coordinates.map(([lng, lat]) => [lat, lng]);

  return {
    distanceMeters: totalMeters,
    durationSeconds: Math.max(60, Math.round(totalMeters / BIKE_SPEED_MPS)),
    coordinates,
    encodedPolyline: encode(latLngs),
  };
}
