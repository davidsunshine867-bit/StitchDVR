import { get, set } from "idb-keyval";
import {
  COUNTRY_BOUNDS,
  GpsCoordinates,
  GpsMediaItemLike,
  normalizeGpsInput,
  reverseGeocodeCoords,
} from "./gpsUtils";
import { ensureOfflineCitiesLoaded, searchOfflineCities, OfflineCity } from "./map/offlineMapData";
import { safeLocalStorage } from "./utils";
import { recordGpsHistoryBatch } from "./gpsHistorianStore";

export const MANUAL_GPS_OVERRIDES_UPDATED_EVENT = "stitch-manual-gps-overrides-updated";

const MANUAL_OVERRIDES_STORAGE_KEY = "stitch_manual_gps_overrides_v1";
const MANUAL_OVERRIDES_IDB_KEY = "stitch_manual_gps_overrides_idb_v1";
const GEOCODE_SEARCH_CACHE_STORAGE_KEY = "stitch_geocode_search_cache_v1";
const MAX_CACHED_SEARCH_QUERIES = 120;

export interface ManualGpsOverrideRecord {
  key: string;
  idKey?: string | null;
  videoId?: string;
  filePath?: string;
  lat: number;
  lng: number;
  alt?: number | null;
  locationName?: string | null;
  gpsSource: "manual";
  gpsConfidence: 1.0;
  updatedAt: number;
  exifVerifiedAt?: number;
  previousCoords?: { lat: number; lng: number; alt?: number | null } | null;
  previousWasCalculated?: boolean;
  previousLocationName?: string | null;
  previousSource?: "manual" | "exif" | "ai_calculated" | "inferred" | "none";
  previousConfidence?: number;
  previousReasoning?: string | null;
  previousPlaceName?: string | null;
}

export interface CachedCityRegionMatch {
  id: string;
  name: string;
  subLabel: string;
  lat: number;
  lng: number;
  zoom: number;
  kind: "city" | "region";
}

interface GeocodeCacheEntry {
  q: string;
  ts: number;
  results: CachedCityRegionMatch[];
}

const manualByKey = new Map<string, ManualGpsOverrideRecord>();
const manualByIdentity = new Map<string, ManualGpsOverrideRecord>();
const geocodeSearchCache = new Map<string, GeocodeCacheEntry>();

let hydratedSync = false;
let idbHydratePromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function buildFilePathKey(item: GpsMediaItemLike): string {
  const raw =
    item.absolutePath ||
    (item.file as any)?.__tauriPath ||
    (item.file as any)?.absolutePath ||
    item.relativePath ||
    (item.file as any)?.webkitRelativePath ||
    "";
  if (raw) {
    return raw.replace(/\\/g, "/").trim().toLowerCase();
  }
  const sz = Number((item as any).size ?? item.file?.size ?? 0) || 0;
  const lm = Number(item.lastModified ?? item.file?.lastModified ?? 0) || 0;
  const nm = (item.name || item.file?.name || "").trim().toLowerCase();
  return `${nm}_${sz}_${lm}`;
}

function buildIdentityKey(item: GpsMediaItemLike): string | null {
  const normName = (item.name || item.file?.name || "").trim().toLowerCase();
  const sz = Number((item as any).size ?? item.file?.size ?? 0) || 0;
  const lm = Number(item.lastModified ?? item.file?.lastModified ?? 0) || 0;
  if (normName && sz > 0 && lm > 0) {
    return `id:${normName}|${sz}|${lm}`;
  }
  return null;
}

function indexRecord(rec: ManualGpsOverrideRecord): void {
  if (!rec || !rec.key || !Number.isFinite(rec.lat) || !Number.isFinite(rec.lng)) return;
  manualByKey.set(rec.key, rec);
  if (rec.idKey) {
    manualByIdentity.set(rec.idKey, rec);
  }
}

function hydrateSyncIfNeeded(): void {
  if (hydratedSync) return;
  hydratedSync = true;
  try {
    const raw = safeLocalStorage.getItem(MANUAL_OVERRIDES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, ManualGpsOverrideRecord>;
      if (parsed && typeof parsed === "object") {
        for (const rec of Object.values(parsed)) {
          indexRecord(rec);
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }
  try {
    const rawGeo = safeLocalStorage.getItem(GEOCODE_SEARCH_CACHE_STORAGE_KEY);
    if (rawGeo) {
      const parsedGeo = JSON.parse(rawGeo) as Record<string, GeocodeCacheEntry>;
      if (parsedGeo && typeof parsedGeo === "object") {
        for (const [k, entry] of Object.entries(parsedGeo)) {
          if (entry && Array.isArray(entry.results)) {
            geocodeSearchCache.set(k, entry);
          }
        }
      }
    }
  } catch {
    // ignore
  }
}

if (typeof window !== "undefined") {
  hydrateSyncIfNeeded();
}

export async function hydrateManualGpsOverrides(): Promise<void> {
  hydrateSyncIfNeeded();
  if (idbHydratePromise) return idbHydratePromise;
  idbHydratePromise = (async () => {
    try {
      const raw = (await get(MANUAL_OVERRIDES_IDB_KEY)) as
        | Record<string, ManualGpsOverrideRecord>
        | undefined;
      if (raw && typeof raw === "object") {
        let added = false;
        for (const rec of Object.values(raw)) {
          if (rec && rec.key && !manualByKey.has(rec.key)) {
            indexRecord(rec);
            added = true;
          }
        }
        if (added && typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(MANUAL_GPS_OVERRIDES_UPDATED_EVENT));
        }
      }
    } catch {
      // ignore idb errors
    }
  })();
  return idbHydratePromise;
}

function flushManualOverridesNow(): void {
  const obj: Record<string, ManualGpsOverrideRecord> = {};
  for (const [k, v] of manualByKey.entries()) {
    obj[k] = v;
  }
  try {
    safeLocalStorage.setItem(MANUAL_OVERRIDES_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors; IndexedDB holds full copy
  }
  void set(MANUAL_OVERRIDES_IDB_KEY, obj).catch(() => {});
}

function scheduleManualOverridesPersist(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushManualOverridesNow();
  }, 60);
}

export function getManualGpsOverride(
  item: GpsMediaItemLike | null | undefined,
): ManualGpsOverrideRecord | null {
  if (!item) return null;
  hydrateSyncIfNeeded();
  const key = buildFilePathKey(item);
  const direct = manualByKey.get(key);
  if (direct) return direct;
  const idKey = buildIdentityKey(item);
  if (idKey) {
    const byId = manualByIdentity.get(idKey);
    if (byId) return byId;
  }
  return null;
}

export function getAllManualGpsOverrides(): ManualGpsOverrideRecord[] {
  hydrateSyncIfNeeded();
  return Array.from(manualByKey.values());
}

export interface SaveManualGpsInput {
  item: GpsMediaItemLike;
  previousCoords?: { lat: number; lng: number; alt?: number | null } | null;
  previousWasCalculated?: boolean;
  previousLocationName?: string | null;
}

export async function saveManualGpsOverride(
  targets: Array<GpsMediaItemLike | SaveManualGpsInput>,
  coords: { lat: number; lng: number; alt?: number | null },
  locationName?: string | null,
): Promise<ManualGpsOverrideRecord[]> {
  hydrateSyncIfNeeded();
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
    throw new Error("Invalid latitude or longitude");
  }
  const lat = Math.max(-90, Math.min(90, coords.lat));
  const lng = Math.max(-180, Math.min(180, coords.lng));
  const alt =
    coords.alt !== null && coords.alt !== undefined && Number.isFinite(coords.alt)
      ? coords.alt
      : null;

  const resolvedLabel =
    (locationName && locationName.trim()) ||
    reverseGeocodeCoords({ lat, lng }).label ||
    null;

  const now = Date.now();
  const saved: ManualGpsOverrideRecord[] = [];

  for (const rawTarget of targets) {
    const isWrapped = (rawTarget as SaveManualGpsInput).item !== undefined;
    const item = isWrapped ? (rawTarget as SaveManualGpsInput).item : (rawTarget as GpsMediaItemLike);
    if (!item) continue;

    const key = buildFilePathKey(item);
    const idKey = buildIdentityKey(item);
    const existing = getManualGpsOverride(item);

    const prevCoords = existing?.previousCoords !== undefined
      ? existing.previousCoords
      : isWrapped
        ? (rawTarget as SaveManualGpsInput).previousCoords ?? null
        : (() => {
            const c = normalizeGpsInput(item.gps);
            return c ? { lat: c.lat, lng: c.lng, alt: (item as any).altitude ?? null } : null;
          })();

    const prevWasCalc = existing?.previousWasCalculated !== undefined
      ? existing.previousWasCalculated
      : isWrapped
        ? Boolean((rawTarget as SaveManualGpsInput).previousWasCalculated)
        : (item as any).gpsSource === "inferred" || (item as any).gpsSource === "ai_calculated";

    const prevSource = existing?.previousSource ?? (item as any).gpsSource ?? (prevWasCalc ? "inferred" : prevCoords ? "exif" : "none");
    const prevConfidence = existing?.previousConfidence ?? (item as any).gpsConfidence;
    const prevReasoning = existing?.previousReasoning ?? (item as any).gpsReasoning ?? null;
    const prevPlaceName = existing?.previousPlaceName ?? (item as any).gpsPlaceName ?? null;

    const prevLoc = existing?.previousLocationName !== undefined
      ? existing.previousLocationName
      : isWrapped
        ? (rawTarget as SaveManualGpsInput).previousLocationName ?? null
        : item.locationName ?? null;

    const absPath =
      item.absolutePath ||
      (item.file as any)?.__tauriPath ||
      (item.file as any)?.absolutePath ||
      "";

    const rec: ManualGpsOverrideRecord = {
      key,
      idKey,
      videoId: item.id,
      filePath: absPath || undefined,
      lat,
      lng,
      alt,
      locationName: resolvedLabel,
      gpsSource: "manual",
      gpsConfidence: 1.0,
      updatedAt: now,
      previousCoords: prevCoords,
      previousWasCalculated: prevWasCalc,
      previousLocationName: prevLoc,
      previousSource: prevSource,
      previousConfidence: prevConfidence,
      previousReasoning: prevReasoning,
      previousPlaceName: prevPlaceName,
    };

    indexRecord(rec);
    saved.push(rec);

    // Mutate item metadata cleanly in-place so UI views immediately see consistent state
    try {
      (item as any).gps = { lat, lng };
      (item as any).altitude = alt;
      (item as any).gpsSource = "manual";
      (item as any).gpsConfidence = 1.0;
      (item as any).locationName = resolvedLabel;
    } catch {
      // ignore frozen objects
    }
  }

  flushManualOverridesNow();
  recordGpsHistoryBatch(
    saved.map((s) => ({
      videoId: s.videoId,
      fileName: (s.filePath || "").split(/[/\\]/).pop() || s.key.split("/").pop() || "Media",
      folderPath: (s.filePath || "").replace(/\\/g, "/").split("/").slice(0, -1).join("/"),
      action: "manual_placed",
      previousSource: s.previousSource || "none",
      newSource: "manual",
      lat: s.lat,
      lon: s.lng,
      placeName: s.locationName || null,
      confidence: 1.0,
      details: "User placed or edited GPS pin manually",
      timestamp: now,
    })),
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, {
        detail: {
          action: "save",
          coords: { lat, lng, alt },
          locationName: resolvedLabel,
          videoIds: saved.map((s) => s.videoId).filter(Boolean),
        },
      }),
    );
  }
  return saved;
}

export async function markManualOverrideExifVerified(
  items: GpsMediaItemLike[],
  coords: { lat: number; lng: number; alt?: number | null },
): Promise<void> {
  hydrateSyncIfNeeded();
  const now = Date.now();
  let changed = false;
  for (const item of items) {
    const existing = getManualGpsOverride(item);
    if (existing) {
      existing.exifVerifiedAt = now;
      existing.lat = coords.lat;
      existing.lng = coords.lng;
      if (coords.alt !== undefined) existing.alt = coords.alt;
      indexRecord(existing);
      changed = true;
    }
  }
  if (changed) {
    scheduleManualOverridesPersist();
  }
}

export async function revertManualGpsOverride(
  items: GpsMediaItemLike[],
): Promise<void> {
  hydrateSyncIfNeeded();
  let removedAny = false;
  const revertedIds: string[] = [];

  for (const item of items) {
    const key = buildFilePathKey(item);
    const idKey = buildIdentityKey(item);
    const existing = manualByKey.get(key) || (idKey ? manualByIdentity.get(idKey) : undefined);
    if (existing) {
      manualByKey.delete(existing.key);
      manualByKey.delete(key);
      if (existing.idKey) manualByIdentity.delete(existing.idKey);
      if (idKey) manualByIdentity.delete(idKey);
      removedAny = true;

      try {
        if (existing.previousCoords && existing.previousSource === "ai_calculated") {
          (item as any).gps = {
            lat: existing.previousCoords.lat,
            lng: existing.previousCoords.lng,
          };
          (item as any).altitude = existing.previousCoords.alt ?? null;
          (item as any).gpsSource = "ai_calculated";
          (item as any).gpsConfidence = existing.previousConfidence;
          (item as any).gpsReasoning = existing.previousReasoning ?? null;
          (item as any).gpsPlaceName = existing.previousPlaceName ?? existing.previousLocationName ?? null;
          (item as any).locationName = existing.previousLocationName ?? null;
        } else if (existing.previousCoords && !existing.previousWasCalculated) {
          (item as any).gps = {
            lat: existing.previousCoords.lat,
            lng: existing.previousCoords.lng,
          };
          (item as any).altitude = existing.previousCoords.alt ?? null;
          (item as any).gpsSource = "exif";
          (item as any).gpsConfidence = 1.0;
          (item as any).locationName = existing.previousLocationName ?? null;
        } else {
          (item as any).gps = null;
          (item as any).altitude = null;
          (item as any).gpsSource = "none";
          (item as any).gpsConfidence = undefined;
          (item as any).gpsReasoning = null;
          (item as any).gpsPlaceName = null;
          (item as any).locationName = null;
        }
      } catch {
        // ignore frozen objects
      }
      revertedIds.push(item.id);
    }
  }

  if (removedAny) {
    flushManualOverridesNow();
    recordGpsHistoryBatch(
      items
        .filter((it) => revertedIds.includes(it.id))
        .map((it) => ({
          video: it as any,
          action: "manual_reverted",
          previousSource: "manual",
          newSource: (it as any).gpsSource || "none",
          details: "Reverted manual GPS override",
        })),
    );
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, {
          detail: { action: "revert", videoIds: revertedIds },
        }),
      );
    }
  }
}

function flushGeocodeSearchCache(): void {
  try {
    const obj: Record<string, GeocodeCacheEntry> = {};
    for (const [k, v] of geocodeSearchCache.entries()) {
      obj[k] = v;
    }
    safeLocalStorage.setItem(GEOCODE_SEARCH_CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors
  }
}

function matchOfflineCity(c: OfflineCity): CachedCityRegionMatch {
  const subParts = [c.state && c.state !== c.name ? c.state : "", c.country].filter(Boolean);
  return {
    id: `city:${c.name}:${c.lat.toFixed(4)}:${c.lng.toFixed(4)}`,
    name: c.name,
    subLabel: subParts.join(", "),
    lat: c.lat,
    lng: c.lng,
    zoom: c.pop && c.pop >= 1_000_000 ? 10 : 11,
    kind: "city",
  };
}

/**
 * Cached offline/local City / Province / Region search for the Map-Integrated Location Picker.
 * Ensures zero external API quota usage and instant repeat lookups.
 */
export async function searchCityRegionCached(
  rawQuery: string,
  limit: number = 14,
): Promise<CachedCityRegionMatch[]> {
  hydrateSyncIfNeeded();
  const q = rawQuery.trim();
  if (!q) return [];
  const cacheKey = `${q.toLowerCase()}::${limit}`;
  const cached = geocodeSearchCache.get(cacheKey);
  if (cached) {
    // LRU touch
    geocodeSearchCache.delete(cacheKey);
    geocodeSearchCache.set(cacheKey, cached);
    return cached.results;
  }

  await ensureOfflineCitiesLoaded();

  const matches: CachedCityRegionMatch[] = [];
  const seen = new Set<string>();
  const qLower = q.toLowerCase();

  // 1. Check Countries / Regions (COUNTRY_BOUNDS)
  for (const bound of COUNTRY_BOUNDS) {
    if (bound.country.toLowerCase().includes(qLower)) {
      const centerLat = (bound.minLat + bound.maxLat) / 2;
      const centerLng = (bound.minLng + bound.maxLng) / 2;
      const span = Math.max(bound.maxLat - bound.minLat, bound.maxLng - bound.minLng);
      const zoom = span > 40 ? 4.2 : span > 15 ? 5.5 : 6.8;
      const key = `region:${bound.country.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        matches.push({
          id: key,
          name: bound.country,
          subLabel: "Country / Region",
          lat: centerLat,
          lng: centerLng,
          zoom,
          kind: "region",
        });
      }
    }
    if (matches.length >= 4) break;
  }

  // 2. Check Offline Cities / Provinces / States
  const cityHits = searchOfflineCities(q, limit * 2);
  for (const c of cityHits) {
    const entry = matchOfflineCity(c);
    const dedupeKey = `${entry.name.toLowerCase()}|${entry.subLabel.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    matches.push(entry);
    if (matches.length >= limit) break;
  }

  // Sort exact prefix matches first
  matches.sort((a, b) => {
    const aExact = a.name.toLowerCase() === qLower ? 0 : a.name.toLowerCase().startsWith(qLower) ? 1 : 2;
    const bExact = b.name.toLowerCase() === qLower ? 0 : b.name.toLowerCase().startsWith(qLower) ? 1 : 2;
    if (aExact !== bExact) return aExact - bExact;
    return 0;
  });

  const finalResults = matches.slice(0, limit);
  geocodeSearchCache.set(cacheKey, { q, ts: Date.now(), results: finalResults });
  if (geocodeSearchCache.size > MAX_CACHED_SEARCH_QUERIES) {
    const oldest = geocodeSearchCache.keys().next().value;
    if (oldest) geocodeSearchCache.delete(oldest);
  }
  flushGeocodeSearchCache();
  return finalResults;
}

export function clearGeocodeSearchCache(): void {
  geocodeSearchCache.clear();
  try {
    safeLocalStorage.removeItem(GEOCODE_SEARCH_CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function coordsToIsoAltitudeString(alt?: number | null): string {
  if (alt === null || alt === undefined || !Number.isFinite(alt)) return "";
  return `${Math.round(alt * 10) / 10} m`;
}

export function coordsDistanceKm(a: GpsCoordinates, b: GpsCoordinates): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
