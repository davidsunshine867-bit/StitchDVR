import type { GpsCoordinates, ReverseGeocodeResult } from "../gpsUtils";
import type { PlottedMediaPoint } from "./mapTypes";

/** Classic Bermuda Triangle vertices: Miami, Bermuda, San Juan. */
export const BERMUDA_TRIANGLE_VERTICES: readonly [GpsCoordinates, GpsCoordinates, GpsCoordinates] = [
  { lat: 25.7617, lng: -80.1918 }, // Miami, FL
  { lat: 32.3078, lng: -64.7505 }, // Bermuda
  { lat: 18.4655, lng: -66.1057 }, // San Juan, PR
];

export const BERMUDA_TRIANGLE_BOUNDS_POINTS: GpsCoordinates[] = [
  { lat: 33.4, lng: -81.4 },
  { lat: 33.4, lng: -63.4 },
  { lat: 17.5, lng: -63.4 },
  { lat: 17.5, lng: -81.4 },
];

export const BERMUDA_TRIANGLE_GEO: ReverseGeocodeResult = {
  label: "Bermuda Triangle (Unassigned GPS)",
  city: "Bermuda Triangle",
  country: "Unassigned GPS",
  oceanName: "Bermuda Triangle",
  nearestCity: "Bermuda Triangle",
  isOcean: true,
};

/** Deterministic FNV-1a hash returning unsigned 32-bit integer. */
function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic PRNG (Mulberry32) seeded from a 32-bit hash. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Number of folder slots placed randomly around the Bermuda Triangle perimeter before filling the interior. */
const PERIMETER_SLOTS = 36;

export function getFolderDisplayName(folderPath: string): string {
  const clean = folderPath.replace(/\\/g, "/").replace(/\/+$/, "").trim();
  if (!clean || clean === "__root__") return "Root Folder";
  const parts = clean.split("/").filter(Boolean);
  return parts[parts.length - 1] || clean;
}

/**
 * Computes a deterministic coordinate for a folder in the Bermuda Triangle:
 * - First fills the triangle perimeter randomly along all three edges.
 * - Once the perimeter is populated, fills the area inside uniformly using barycentric coordinates.
 */
function computeBermudaTriangleSlotCoords(
  slotIndex: number,
  totalFolders: number,
  folderKey: string,
): GpsCoordinates {
  const [A, B, C] = BERMUDA_TRIANGLE_VERTICES;
  const rand = mulberry32(hashString(folderKey));

  const perimeterCount = Math.min(totalFolders, PERIMETER_SLOTS);
  if (slotIndex < perimeterCount) {
    // Spread evenly across the 3 edges (Miami→Bermuda, Bermuda→San Juan, San Juan→Miami)
    const edge = slotIndex % 3;
    const edgeIdx = Math.floor(slotIndex / 3);
    const slotsOnEdge = Math.max(1, Math.ceil((perimeterCount - edge) / 3));
    // Random jitter along the edge within its slice so the perimeter looks organically random
    const baseT = (edgeIdx + 0.5) / slotsOnEdge;
    const sliceWidth = 1 / slotsOnEdge;
    const t = Math.max(0.02, Math.min(0.98, baseT + (rand() - 0.5) * sliceWidth * 0.72));

    const start = edge === 0 ? A : edge === 1 ? B : C;
    const end = edge === 0 ? B : edge === 1 ? C : A;

    // Slight perpendicular jitter so points trace the triangle edge organically
    const dLat = end.lat - start.lat;
    const dLng = end.lng - start.lng;
    const len = Math.hypot(dLat, dLng) || 1;
    const jitter = (rand() - 0.5) * 0.65;
    return {
      lat: start.lat + dLat * t + (-dLng / len) * jitter,
      lng: start.lng + dLng * t + (dLat / len) * jitter,
    };
  }

  // Interior fill: uniform barycentric sampling pulled slightly inward so it stays clear of the perimeter
  const r1 = Math.sqrt(rand());
  const r2 = rand();
  let u = 1 - r1;
  let v = r1 * (1 - r2);
  let w = r1 * r2;

  // Shrink toward centroid by 12% so interior thumbnails sit cleanly inside the triangle perimeter
  const margin = 0.12;
  u = margin / 3 + u * (1 - margin);
  v = margin / 3 + v * (1 - margin);
  w = margin / 3 + w * (1 - margin);

  return {
    lat: u * A.lat + v * B.lat + w * C.lat,
    lng: u * A.lng + v * B.lng + w * C.lng,
  };
}

/**
 * Groups unassigned media points by folder and assigns each folder a stable coordinate
 * around the perimeter of the Bermuda Triangle (and then inside once the perimeter fills).
 */
export function placeUnassignedInBermudaTriangle(points: PlottedMediaPoint[]): PlottedMediaPoint[] {
  if (points.length === 0) return [];

  const folderOrder: string[] = [];
  const folderSeen = new Set<string>();
  for (let i = 0; i < points.length; i++) {
    const key = (points[i].folderPath || "").replace(/\\/g, "/").replace(/\/+$/, "").trim().toLowerCase() || "__root__";
    if (!folderSeen.has(key)) {
      folderSeen.add(key);
      folderOrder.push(key);
    }
  }
  folderOrder.sort();

  const coordsByFolder = new Map<string, { coords: GpsCoordinates; display: string }>();
  const totalFolders = folderOrder.length;
  for (let i = 0; i < totalFolders; i++) {
    const key = folderOrder[i];
    coordsByFolder.set(key, {
      coords: computeBermudaTriangleSlotCoords(i, totalFolders, key),
      display: getFolderDisplayName(key),
    });
  }

  const out: PlottedMediaPoint[] = new Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const key = (pt.folderPath || "").replace(/\\/g, "/").replace(/\/+$/, "").trim().toLowerCase() || "__root__";
    const slot = coordsByFolder.get(key)!;
    out[i] = {
      ...pt,
      coords: slot.coords,
      isCalculated: false,
      isUnassigned: true,
      geo: BERMUDA_TRIANGLE_GEO,
      locationLabel: `${slot.display} · Bermuda Triangle`,
    };
  }
  return out;
}
