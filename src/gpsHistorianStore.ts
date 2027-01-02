import { get, set } from "idb-keyval";
import { type GpsSource, type VideoFile } from "./types";
import { getItemFolderPath } from "./gpsUtils";
import { safeLocalStorage } from "./utils";

export const GPS_HISTORIAN_UPDATED_EVENT = "stitch-gps-historian-updated";
const GPS_HISTORIAN_STORAGE_KEY = "stitch_gps_historian_v1";
const GPS_HISTORIAN_IDB_KEY = "stitch_gps_historian_idb_v1";
const MAX_HISTORY_ENTRIES = 5000;

export type GpsHistoryAction =
  | "exif_detected"
  | "calculated_inferred"
  | "ai_pass1_anchor"
  | "ai_pass2_refined"
  | "manual_placed"
  | "manual_reverted"
  | "saved_to_exif"
  | "ai_deleted";

export interface GpsHistoryEntry {
  id: string;
  timestamp: number;
  videoId?: string;
  fileKey: string;
  fileName: string;
  folderPath: string;
  action: GpsHistoryAction;
  previousSource?: GpsSource | null;
  newSource?: GpsSource | null;
  lat?: number | null;
  lon?: number | null;
  placeName?: string | null;
  confidence?: number | null;
  reasoning?: string | null;
  model?: string | null;
  details?: string | null;
}

const historyEntries: GpsHistoryEntry[] = [];
let hydratedSync = false;
let idbHydratePromise: Promise<void> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function buildFileKeyForHistory(item?: Partial<VideoFile> | null, fallbackName?: string, fallbackFolder?: string): string {
  if (item) {
    const raw =
      item.absolutePath ||
      (item.file as any)?.__tauriPath ||
      (item.file as any)?.absolutePath ||
      item.relativePath ||
      (item.file as any)?.webkitRelativePath ||
      "";
    if (raw) return raw.replace(/\\/g, "/").trim().toLowerCase();
    const nm = (item.name || item.file?.name || "").trim().toLowerCase();
    const sz = Number(item.size ?? item.file?.size ?? 0) || 0;
    const lm = Number(item.lastModified ?? item.file?.lastModified ?? 0) || 0;
    if (nm) return `${nm}_${sz}_${lm}`;
  }
  const f = (fallbackFolder || "").replace(/\\/g, "/").trim().toLowerCase();
  const n = (fallbackName || "unknown").trim().toLowerCase();
  return f ? `${f}/${n}` : n;
}

function hydrateSyncIfNeeded(): void {
  if (hydratedSync) return;
  hydratedSync = true;
  try {
    const raw = safeLocalStorage.getItem(GPS_HISTORIAN_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && item.id && item.action && Number.isFinite(item.timestamp)) {
          historyEntries.push(item as GpsHistoryEntry);
        }
      }
      historyEntries.sort((a, b) => b.timestamp - a.timestamp);
      if (historyEntries.length > MAX_HISTORY_ENTRIES) {
        historyEntries.length = MAX_HISTORY_ENTRIES;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
}

if (typeof window !== "undefined") {
  hydrateSyncIfNeeded();
}

export async function hydrateGpsHistorian(): Promise<void> {
  hydrateSyncIfNeeded();
  if (idbHydratePromise) return idbHydratePromise;
  idbHydratePromise = (async () => {
    try {
      const stored = (await get(GPS_HISTORIAN_IDB_KEY)) as GpsHistoryEntry[] | undefined;
      if (!Array.isArray(stored) || stored.length === 0) return;
      const existingIds = new Set(historyEntries.map((e) => e.id));
      let added = false;
      for (const item of stored) {
        if (item && item.id && !existingIds.has(item.id) && Number.isFinite(item.timestamp)) {
          historyEntries.push(item);
          existingIds.add(item.id);
          added = true;
        }
      }
      if (added) {
        historyEntries.sort((a, b) => b.timestamp - a.timestamp);
        if (historyEntries.length > MAX_HISTORY_ENTRIES) {
          historyEntries.length = MAX_HISTORY_ENTRIES;
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(GPS_HISTORIAN_UPDATED_EVENT));
        }
      }
    } catch {
      // ignore idb errors
    }
  })();
  return idbHydratePromise;
}

function flushNow(): void {
  const snapshot = historyEntries.slice(0, MAX_HISTORY_ENTRIES);
  try {
    // Save compact recent window in localStorage so quota isn't exceeded
    safeLocalStorage.setItem(GPS_HISTORIAN_STORAGE_KEY, JSON.stringify(snapshot.slice(0, 800)));
  } catch {
    // IDB holds full copy
  }
  void set(GPS_HISTORIAN_IDB_KEY, snapshot).catch(() => {});
}

function scheduleFlush(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushNow();
  }, 150);
}

let seqCounter = 0;

export interface RecordGpsHistoryInput {
  video?: Partial<VideoFile> | null;
  videoId?: string;
  fileKey?: string;
  fileName?: string;
  folderPath?: string;
  action: GpsHistoryAction;
  previousSource?: GpsSource | null;
  newSource?: GpsSource | null;
  lat?: number | null;
  lon?: number | null;
  placeName?: string | null;
  confidence?: number | null;
  reasoning?: string | null;
  model?: string | null;
  details?: string | null;
  timestamp?: number;
}

export function recordGpsHistoryBatch(inputs: RecordGpsHistoryInput[]): void {
  if (!inputs.length) return;
  hydrateSyncIfNeeded();
  const now = Date.now();
  for (const input of inputs) {
    const fileName = input.fileName || input.video?.name || input.video?.file?.name || "(Folder)";
    const folderPath =
      input.folderPath ||
      (input.video ? getItemFolderPath(input.video as VideoFile) : "") ||
      "";
    const fileKey = input.fileKey || buildFileKeyForHistory(input.video, fileName, folderPath);
    const entry: GpsHistoryEntry = {
      id: `gh_${now}_${++seqCounter}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: input.timestamp ?? now,
      videoId: input.videoId || input.video?.id,
      fileKey,
      fileName,
      folderPath,
      action: input.action,
      previousSource: input.previousSource ?? null,
      newSource: input.newSource ?? null,
      lat: Number.isFinite(input.lat as number) ? Number(input.lat) : null,
      lon: Number.isFinite(input.lon as number) ? Number(input.lon) : null,
      placeName: input.placeName ?? null,
      confidence: Number.isFinite(input.confidence as number) ? Number(input.confidence) : null,
      reasoning: input.reasoning ?? null,
      model: input.model ?? null,
      details: input.details ?? null,
    };
    historyEntries.unshift(entry);
  }
  if (historyEntries.length > MAX_HISTORY_ENTRIES) {
    historyEntries.length = MAX_HISTORY_ENTRIES;
  }
  scheduleFlush();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(GPS_HISTORIAN_UPDATED_EVENT));
  }
}

export function recordGpsHistoryEvent(input: RecordGpsHistoryInput): void {
  recordGpsHistoryBatch([input]);
}

export function getAllGpsHistory(limit?: number): GpsHistoryEntry[] {
  hydrateSyncIfNeeded();
  return limit && limit > 0 ? historyEntries.slice(0, limit) : [...historyEntries];
}

export function getGpsHistoryForVideo(video: Partial<VideoFile> | null | undefined): GpsHistoryEntry[] {
  if (!video) return [];
  hydrateSyncIfNeeded();
  const key = buildFileKeyForHistory(video);
  const vid = video.id;
  return historyEntries.filter((e) => (vid && e.videoId === vid) || (key && e.fileKey === key));
}

export function getGpsHistoryCount(): number {
  hydrateSyncIfNeeded();
  return historyEntries.length;
}

export function getGpsHistoryActionLabel(action: GpsHistoryAction): string {
  switch (action) {
    case "exif_detected":
      return "EXIF Detected";
    case "calculated_inferred":
      return "Calculated (Inferred)";
    case "ai_pass1_anchor":
      return "AI Calc (Pass 1 Anchor)";
    case "ai_pass2_refined":
      return "AI Calc (Pass 2 Detective)";
    case "manual_placed":
      return "Manual Pin Placed";
    case "manual_reverted":
      return "Manual Pin Reverted";
    case "saved_to_exif":
      return "Saved to Real GPS (EXIF)";
    case "ai_deleted":
      return "AI Pin Deleted";
    default:
      return action;
  }
}

export function clearGpsHistory(): number {
  hydrateSyncIfNeeded();
  const count = historyEntries.length;
  historyEntries.length = 0;
  flushNow();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(GPS_HISTORIAN_UPDATED_EVENT, { detail: { action: "clear" } }));
  }
  return count;
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  // Prefix potential formula chars for spreadsheet safety
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportGpsHistoryCsv(): string {
  hydrateSyncIfNeeded();
  const headers = [
    "Timestamp",
    "FileName",
    "FolderPath",
    "Action",
    "PreviousSource",
    "NewSource",
    "Latitude",
    "Longitude",
    "PlaceName",
    "Confidence",
    "Model",
    "Reasoning",
    "Details",
  ];
  const rows = historyEntries.map((e) =>
    [
      new Date(e.timestamp).toISOString(),
      e.fileName,
      e.folderPath,
      getGpsHistoryActionLabel(e.action),
      e.previousSource || "",
      e.newSource || "",
      e.lat ?? "",
      e.lon ?? "",
      e.placeName || "",
      e.confidence != null ? Math.round(e.confidence * 100) + "%" : "",
      e.model || "",
      e.reasoning || "",
      e.details || "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return [headers.join(","), ...rows].join("\n");
}

export function exportGpsHistoryJson(): string {
  hydrateSyncIfNeeded();
  return JSON.stringify(historyEntries, null, 2);
}
