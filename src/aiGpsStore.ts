import { get, set } from "idb-keyval";
import { GPS_SOURCE_PRECEDENCE, type GpsSource, type VideoFile } from "./types";
import { getManualGpsOverride } from "./gpsManualStore";
import { getItemFolderPath, normalizeGpsInput } from "./gpsUtils";
import { safeLocalStorage } from "./utils";

export const AI_GPS_UPDATED_EVENT = "stitch-ai-gps-updated";

const AI_GPS_STORAGE_KEY = "stitch_ai_calculated_gps_v1";
const AI_GPS_IDB_KEY = "stitch_ai_calculated_gps_idb_v1";

export interface AiCalculatedGpsFolderRecord {
  folderPath: string;
  normalizedPath: string;
  placeName: string;
  lat: number;
  lon: number;
  confidence: number; // 0.0 - 1.0
  reasoning: string; // short 1-sentence explanation
  gpsSource: "ai_calculated";
  model?: string;
  albumId?: string;
  updatedAt: number;
}

export interface AiCalculatedGpsItemRecord {
  key: string;
  idKey?: string | null;
  videoId?: string;
  folderPath: string;
  placeName: string;
  lat: number;
  lon: number;
  confidence: number;
  reasoning: string;
  gpsSource: "ai_calculated";
  model?: string;
  albumId?: string;
  updatedAt: number;
}

interface AiGpsPersistedPayload {
  version: 1;
  folders: Record<string, AiCalculatedGpsFolderRecord>;
  items: Record<string, AiCalculatedGpsItemRecord>;
}

const folderRecords = new Map<string, AiCalculatedGpsFolderRecord>();
const itemRecordsByKey = new Map<string, AiCalculatedGpsItemRecord>();
const itemRecordsByIdentity = new Map<string, AiCalculatedGpsItemRecord>();

let hydratedSync = false;
let idbHydratePromise: Promise<void> | null = null;

export function normalizeFolderKey(rawPath: string): string {
  return (rawPath || "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/\/+$/, "")
    .trim()
    .toLowerCase();
}

function buildItemFileKey(item: Partial<VideoFile> | null | undefined): string {
  if (!item) return "";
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
  const sz = Number(item.size ?? item.file?.size ?? 0) || 0;
  const lm = Number(item.lastModified ?? item.file?.lastModified ?? 0) || 0;
  const nm = (item.name || item.file?.name || "").trim().toLowerCase();
  return `${nm}_${sz}_${lm}`;
}

function buildItemIdentityKey(item: Partial<VideoFile> | null | undefined): string | null {
  if (!item) return null;
  const nm = (item.name || item.file?.name || "").trim().toLowerCase();
  const sz = Number(item.size ?? item.file?.size ?? 0) || 0;
  const lm = Number(item.lastModified ?? item.file?.lastModified ?? 0) || 0;
  if (nm && sz > 0 && lm > 0) {
    return `id:${nm}|${sz}|${lm}`;
  }
  return null;
}

export function getGpsSourceRank(source?: GpsSource | null): number {
  if (!source) return 0;
  return GPS_SOURCE_PRECEDENCE[source] ?? 0;
}

export function canOverwriteGpsSource(
  existingSource: GpsSource | undefined | null,
  nextSource: GpsSource,
  forceOverwrite: boolean = false,
): boolean {
  if (forceOverwrite) {
    // Manual pins are only ever overwritten if explicitly forced
    return true;
  }
  return getGpsSourceRank(nextSource) >= getGpsSourceRank(existingSource);
}

export function getEffectiveGpsSourceForVideo(video: Partial<VideoFile> | null | undefined): GpsSource {
  if (!video) return "none";
  if (getManualGpsOverride(video as any) || video.gpsSource === "manual") return "manual";
  if (video.gpsSource === "exif") return "exif";
  if (video.gpsSource === "ai_calculated") return "ai_calculated";
  if (normalizeGpsInput(video.gps)) return "exif";
  if (getAiGpsForVideo(video)) return "ai_calculated";
  if (video.gpsSource === "inferred") return "inferred";
  return "none";
}

function hydrateSyncIfNeeded(): void {
  if (hydratedSync) return;
  hydratedSync = true;
  try {
    const raw = safeLocalStorage.getItem(AI_GPS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<AiGpsPersistedPayload>;
    if (parsed?.folders && typeof parsed.folders === "object") {
      for (const rec of Object.values(parsed.folders)) {
        if (rec && rec.normalizedPath && Number.isFinite(rec.lat) && Number.isFinite(rec.lon)) {
          folderRecords.set(rec.normalizedPath, rec);
        }
      }
    }
    if (parsed?.items && typeof parsed.items === "object") {
      for (const rec of Object.values(parsed.items)) {
        if (rec && rec.key && Number.isFinite(rec.lat) && Number.isFinite(rec.lon)) {
          itemRecordsByKey.set(rec.key, rec);
          if (rec.idKey) itemRecordsByIdentity.set(rec.idKey, rec);
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }
}

if (typeof window !== "undefined") {
  hydrateSyncIfNeeded();
}

export async function hydrateAiGpsStore(): Promise<void> {
  hydrateSyncIfNeeded();
  if (idbHydratePromise) return idbHydratePromise;
  idbHydratePromise = (async () => {
    try {
      const stored = (await get(AI_GPS_IDB_KEY)) as AiGpsPersistedPayload | undefined;
      if (!stored || typeof stored !== "object") return;
      let changed = false;
      if (stored.folders && typeof stored.folders === "object") {
        for (const rec of Object.values(stored.folders)) {
          if (
            rec &&
            rec.normalizedPath &&
            Number.isFinite(rec.lat) &&
            Number.isFinite(rec.lon) &&
            !folderRecords.has(rec.normalizedPath)
          ) {
            folderRecords.set(rec.normalizedPath, rec);
            changed = true;
          }
        }
      }
      if (stored.items && typeof stored.items === "object") {
        for (const rec of Object.values(stored.items)) {
          if (
            rec &&
            rec.key &&
            Number.isFinite(rec.lat) &&
            Number.isFinite(rec.lon) &&
            !itemRecordsByKey.has(rec.key)
          ) {
            itemRecordsByKey.set(rec.key, rec);
            if (rec.idKey) itemRecordsByIdentity.set(rec.idKey, rec);
            changed = true;
          }
        }
      }
      if (changed && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(AI_GPS_UPDATED_EVENT, { detail: { action: "hydrate" } }));
      }
    } catch {
      // ignore idb errors
    }
  })();
  return idbHydratePromise;
}

function flushAiGpsStoreNow(): void {
  const payload: AiGpsPersistedPayload = {
    version: 1,
    folders: Object.fromEntries(folderRecords.entries()),
    items: Object.fromEntries(itemRecordsByKey.entries()),
  };
  try {
    safeLocalStorage.setItem(AI_GPS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // quota fallback: IndexedDB holds full record set
  }
  void set(AI_GPS_IDB_KEY, payload).catch(() => {});
}

function emitAiGpsUpdated(detail?: Record<string, unknown>): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AI_GPS_UPDATED_EVENT, { detail }));
  }
}

export function getAiGpsForFolder(folderPath: string): AiCalculatedGpsFolderRecord | null {
  hydrateSyncIfNeeded();
  const key = normalizeFolderKey(folderPath);
  if (!key) return null;
  return folderRecords.get(key) || null;
}

export function getAllAiGpsFolderRecords(): AiCalculatedGpsFolderRecord[] {
  hydrateSyncIfNeeded();
  return Array.from(folderRecords.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getAiGpsCount(): number {
  hydrateSyncIfNeeded();
  return folderRecords.size;
}

export function getAiGpsForVideo(
  video: Partial<VideoFile> | null | undefined,
): AiCalculatedGpsItemRecord | AiCalculatedGpsFolderRecord | null {
  if (!video) return null;
  hydrateSyncIfNeeded();
  const key = buildItemFileKey(video);
  if (key) {
    const direct = itemRecordsByKey.get(key);
    if (direct) return direct;
  }
  const idKey = buildItemIdentityKey(video);
  if (idKey) {
    const byId = itemRecordsByIdentity.get(idKey);
    if (byId) return byId;
  }
  const folderPath = getItemFolderPath(video as any);
  if (folderPath) {
    const folderRec = folderRecords.get(normalizeFolderKey(folderPath));
    if (folderRec) return folderRec;
  }
  return null;
}

export interface SaveAiGpsSuggestionInput {
  folderPath: string;
  placeName: string;
  lat: number;
  lon: number;
  confidence: number;
  reasoning: string;
  model?: string;
  albumId?: string;
}

export interface ApplyAiGpsResult {
  appliedFolders: number;
  appliedItems: number;
  skippedHigherPriority: number;
}

export function applyAiCalculatedGpsBatch(
  suggestions: SaveAiGpsSuggestionInput[],
  videos: VideoFile[] = [],
  options?: {
    albumId?: string;
    overwriteHigherPriority?: boolean;
  },
): ApplyAiGpsResult {
  hydrateSyncIfNeeded();
  const now = Date.now();
  const forceOverwrite = Boolean(options?.overwriteHigherPriority);
  let appliedFolders = 0;
  let appliedItems = 0;
  let skippedHigherPriority = 0;

  const suggestionByFolderKey = new Map<string, AiCalculatedGpsFolderRecord>();

  for (const s of suggestions) {
    if (!s || !s.folderPath || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    const normalizedPath = normalizeFolderKey(s.folderPath);
    if (!normalizedPath) continue;
    const lat = Math.max(-90, Math.min(90, s.lat));
    const lon = Math.max(-180, Math.min(180, s.lon));
    const confidence = Number.isFinite(s.confidence)
      ? Math.max(0, Math.min(1, Math.round(s.confidence * 100) / 100))
      : 0.7;

    const folderRec: AiCalculatedGpsFolderRecord = {
      folderPath: s.folderPath,
      normalizedPath,
      placeName: (s.placeName || `${lat.toFixed(4)}, ${lon.toFixed(4)}`).trim(),
      lat,
      lon,
      confidence,
      reasoning: (s.reasoning || "Inferred from folder hierarchy and trip context.").trim(),
      gpsSource: "ai_calculated",
      model: s.model,
      albumId: s.albumId || options?.albumId,
      updatedAt: now,
    };

    folderRecords.set(normalizedPath, folderRec);
    suggestionByFolderKey.set(normalizedPath, folderRec);
    appliedFolders++;
  }

  for (const v of videos) {
    if (!v) continue;
    const folderKey = normalizeFolderKey(getItemFolderPath(v));
    const folderRec = suggestionByFolderKey.get(folderKey);
    if (!folderRec) continue;

    const hasManual = Boolean(getManualGpsOverride(v)) || v.gpsSource === "manual";
    const hasExif =
      v.gpsSource === "exif" ||
      (!v.gpsSource && Boolean(normalizeGpsInput(v.gps)));

    const currentSource: GpsSource = hasManual
      ? "manual"
      : hasExif
        ? "exif"
        : v.gpsSource === "ai_calculated"
          ? "ai_calculated"
          : v.gpsSource === "inferred"
            ? "inferred"
            : "none";

    if (!canOverwriteGpsSource(currentSource, "ai_calculated", forceOverwrite)) {
      skippedHigherPriority++;
      continue;
    }

    const key = buildItemFileKey(v);
    const idKey = buildItemIdentityKey(v);
    const itemRec: AiCalculatedGpsItemRecord = {
      key,
      idKey,
      videoId: v.id,
      folderPath: folderRec.folderPath,
      placeName: folderRec.placeName,
      lat: folderRec.lat,
      lon: folderRec.lon,
      confidence: folderRec.confidence,
      reasoning: folderRec.reasoning,
      gpsSource: "ai_calculated",
      model: folderRec.model,
      albumId: folderRec.albumId,
      updatedAt: now,
    };
    if (key) itemRecordsByKey.set(key, itemRec);
    if (idKey) itemRecordsByIdentity.set(idKey, itemRec);

    try {
      v.gpsSource = "ai_calculated";
      v.gpsConfidence = folderRec.confidence;
      v.gpsReasoning = folderRec.reasoning;
      v.gpsPlaceName = folderRec.placeName;
      if (!v.locationName) v.locationName = folderRec.placeName;
    } catch {
      // ignore frozen objects
    }
    appliedItems++;
  }

  if (appliedFolders > 0 || appliedItems > 0) {
    flushAiGpsStoreNow();
    emitAiGpsUpdated({
      action: "apply",
      appliedFolders,
      appliedItems,
      skippedHigherPriority,
    });
  }

  return { appliedFolders, appliedItems, skippedHigherPriority };
}

export function deleteAiGpsForFolders(folderPaths: string[]): number {
  hydrateSyncIfNeeded();
  const keys = new Set(folderPaths.map(normalizeFolderKey).filter(Boolean));
  if (keys.size === 0) return 0;

  let removed = 0;
  for (const key of keys) {
    if (folderRecords.delete(key)) removed++;
  }
  for (const [k, rec] of itemRecordsByKey.entries()) {
    if (keys.has(normalizeFolderKey(rec.folderPath))) {
      itemRecordsByKey.delete(k);
      if (rec.idKey) itemRecordsByIdentity.delete(rec.idKey);
    }
  }
  if (removed > 0) {
    flushAiGpsStoreNow();
    emitAiGpsUpdated({ action: "delete", removed });
  }
  return removed;
}

export function clearAllAiCalculatedGps(): number {
  hydrateSyncIfNeeded();
  const count = folderRecords.size;
  folderRecords.clear();
  itemRecordsByKey.clear();
  itemRecordsByIdentity.clear();
  flushAiGpsStoreNow();
  emitAiGpsUpdated({ action: "clear", removed: count });
  return count;
}
