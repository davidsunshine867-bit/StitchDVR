import { invoke } from "@tauri-apps/api/core";
import { delMany, keys } from "idb-keyval";
import { Album, isYouTubeAlbum } from "../types";
import { getRollingDiagConfig, clearRollingTempFolder } from "../diagRollingLog";
import { isTauriDesktop } from "../platformFs";
import { forgetStoredThumbs } from "../thumbDiskStore";
import { filmstripCache, thumbnailCache } from "../utils";
import type { AlbumDiskUse, DriveUse, StorageAuditResult } from "../workers/storageAuditWorker";
import { classifyDbKey, CLEARABLE_DB_BUCKETS, driveOf } from "./storageKeys";

export type StorageSafetyTag = "safe" | "download" | "kept";

/** Which part of the screen a bucket belongs to. "db" is a part of webview_db, so never add it to a total. */
export type StorageGroup = "program" | "data" | "cache" | "temp" | "exports" | "db" | "browser";

interface BucketInfo {
  label: string;
  description: string;
  group: StorageGroup;
  safety: StorageSafetyTag;
}

export interface StorageBucket extends BucketInfo {
  id: string;
  bytes: number;
  count: number;
  countUnit: string;
  path?: string;
  /** Set when its folder can be chosen: the folder it has without a choice. */
  defaultPath?: string;
  limitGb?: number;
}

/** In the order of the chart: neighboring colors were checked for color blindness on the dark background. */
export const STORAGE_GROUPS: Array<{ id: StorageGroup; label: string; color: string }> = [
  { id: "cache", label: "Caches", color: "#338ced" },
  { id: "temp", label: "Temp files", color: "#e76624" },
  { id: "data", label: "Your data and settings", color: "#00a888" },
  { id: "program", label: "Program", color: "#d28e05" },
  { id: "exports", label: "Finished exports", color: "#e24d8b" },
  { id: "browser", label: "Browser storage", color: "#338ced" },
];

const DISK_BUCKETS: Record<string, BucketInfo> = {
  app_install: {
    label: "StitchDVR program files",
    description: "The program itself with FFmpeg, RIFE and ExifTool.",
    group: "program",
    safety: "kept",
  },
  youtube_bin: {
    label: "Downloaded helper programs",
    description: "yt-dlp and other helpers that were downloaded for YouTube.",
    group: "program",
    safety: "kept",
  },
  webview_profile: {
    label: "Built-in browser files",
    description: "What the Windows browser engine that draws the program keeps for itself.",
    group: "program",
    safety: "kept",
  },
  app_other: {
    label: "Other program files",
    description: "Small leftovers in the program's own folder.",
    group: "program",
    safety: "kept",
  },
  user_data: {
    label: "Albums, flags, settings and resume positions",
    description: "Your album list, flags, settings and where you stopped watching, with a backup copy.",
    group: "data",
    safety: "kept",
  },
  webview_db: {
    label: "App database",
    description:
      "GPS coordinates, album file lists, album covers, remixes and places you set by hand. See what is inside it below.",
    group: "data",
    safety: "kept",
  },
  media_thumbs: {
    label: "Thumbnails, filmstrips and scrub bar pictures",
    description: "Finished pictures for the map, the player, Cinema and Albums. The ones not looked at for the longest time go first at the limit.",
    group: "cache",
    safety: "safe",
  },
  steam_dash: {
    label: "Steam recordings and repaired videos",
    description: "Playable copies of Steam recordings and of damaged videos. The originals are untouched.",
    group: "cache",
    safety: "safe",
  },
  youtube_cache: {
    label: "YouTube offline videos",
    description: "Videos you saved for offline use. After clearing, they have to be downloaded again.",
    group: "cache",
    safety: "download",
  },
  webview_cache: {
    label: "Built-in browser cache",
    description: "Compiled code and graphics of the browser engine. Windows keeps its size in check.",
    group: "cache",
    safety: "kept",
  },
  session_caches: {
    label: "Session caches",
    description: "Browser cache of each time the program was opened. Clearing removes old ones, not the current one.",
    group: "cache",
    safety: "safe",
  },
  rife_temp: {
    label: "RIFE temp files",
    description: "Frames taken out of a video while RIFE works on it. A running export is left alone.",
    group: "temp",
    safety: "safe",
  },
  subtitle_cache: {
    label: "Extracted subtitles",
    description: "Subtitles taken out of your videos. Emptied when the program closes.",
    group: "temp",
    safety: "safe",
  },
  audio_cache: {
    label: "Extracted sound tracks",
    description: "Second sound tracks taken out of your videos. Emptied when the program closes.",
    group: "temp",
    safety: "safe",
  },
  updater_temp: {
    label: "Downloaded installers",
    description: "StitchDVR update installers left in the Windows temp folder.",
    group: "temp",
    safety: "safe",
  },
  temp_work: {
    label: "Other work files",
    description:
      "Left by speech recognition, remixes, casting and downloads. Files from the last 10 minutes and sound of remixes stay until the program closes.",
    group: "temp",
    safety: "safe",
  },
  diag_temp: {
    label: "Diagnostic logs",
    description: "Log files for finding problems.",
    group: "temp",
    safety: "safe",
  },
  rife_videos: {
    label: "Finished RIFE videos",
    description: "Videos you made with RIFE. Delete them one by one in the RIFE panel.",
    group: "exports",
    safety: "kept",
  },
};

const DB_BUCKETS: Record<string, BucketInfo> = {
  idb_gps_cache: {
    label: "Map and GPS coordinates",
    description: "Where each photo and video was taken, with place names. Read from your files again after clearing.",
    group: "db",
    safety: "safe",
  },
  idb_album_media: {
    label: "Album file lists",
    description: "Names, dates and lengths of the files in each album. After clearing, albums are scanned again.",
    group: "db",
    safety: "safe",
  },
  idb_album_thumbs: {
    label: "Album covers and strips",
    description: "Small pictures on the album cards.",
    group: "db",
    safety: "safe",
  },
  idb_metadata: {
    label: "Video details",
    description: "Codec, resolution and length of videos that were read before.",
    group: "db",
    safety: "safe",
  },
  idb_diag_logs: {
    label: "Diagnostic logs in the browser",
    description: "Only used without the desktop program.",
    group: "db",
    safety: "safe",
  },
  idb_manual_gps: {
    label: "Places you set by hand",
    description: "Locations you gave to photos and videos yourself.",
    group: "db",
    safety: "kept",
  },
  idb_remix: {
    label: "Remix Studio projects and sound",
    description: "Your remixes and the music in them.",
    group: "db",
    safety: "kept",
  },
  idb_handles: {
    label: "Folder permissions",
    description: "Which drives and folders you allowed the program to open.",
    group: "db",
    safety: "kept",
  },
  idb_other: {
    label: "Everything else",
    description: "Records that fit none of the above.",
    group: "db",
    safety: "kept",
  },
};

export interface KeySizeEntry {
  key: string;
  store: "localStorage" | "IndexedDB";
  category: string;
  bytes: number;
}

export interface DriveSpace {
  root: string;
  freeBytes: number | null;
  totalBytes: number | null;
}

export interface ProgramMemory {
  name: string;
  processes: number;
  bytes: number;
}

export interface MemorySnapshot {
  programs: ProgramMemory[];
  ramUsedBytes: number | null;
  ramTotalBytes: number | null;
  heapUsedBytes: number | null;
  heapLimitBytes: number | null;
  thumbnails: number;
  thumbnailBytes: number;
  filmstrips: number;
  filmstripBytes: number;
}

export interface StorageAuditSnapshot {
  scannedAt: number;
  isDesktop: boolean;
  /** Add these up for the size of the program. */
  buckets: StorageBucket[];
  /** What is in the app database, estimated. */
  database: StorageBucket[];
  topKeys: KeySizeEntry[];
  localStorageGroups: Array<{ label: string; bytes: number; count: number }>;
  totalBytes: number;
  drives: DriveSpace[];
  albumUse: Record<string, AlbumDiskUse>;
  albumDrives: Record<string, DriveUse>;
  /** What could not be measured. */
  problems: string[];
}

const SETTING_GROUPS: Array<[RegExp, string]> = [
  [/map|gps|globe|geocode/, "Map and GPS settings"],
  [/album/, "Albums"],
  [/flag|bookmark/, "Flags and bookmarks"],
  [/youtube|yt_/, "YouTube"],
  [/diag|log|crash|boot/, "Diagnostics"],
  [/rife|liquid|perf|gpu|codec|engine/, "Engine and performance"],
  [/search|age_/, "Search and filters"],
  [/sidebar|theme|ui|hud|font|layout|width|scale/, "Look and layout"],
];

const classifySetting = (key: string): string => {
  const lower = key.toLowerCase();
  return SETTING_GROUPS.find(([pattern]) => pattern.test(lower))?.[1] ?? "Other settings";
};

/** Reads the whole database in a worker of its own, which is gone again afterwards. */
function auditDatabase(): Promise<StorageAuditResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/storageAuditWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<{ result?: StorageAuditResult; error?: string }>) => {
      worker.terminate();
      if (ev.data.result) resolve(ev.data.result);
      else reject(new Error(ev.data.error));
    };
    worker.onerror = (ev) => {
      worker.terminate();
      reject(new Error(ev.message || "The measuring worker stopped"));
    };
    worker.postMessage(null);
  });
}

const sizeOfPictures = (cache: Map<string, string>): { count: number; bytes: number } => {
  let count = 0;
  let bytes = 0;
  for (const url of cache.values()) {
    if (!url || url === "error") continue;
    count += 1;
    if (url.startsWith("data:")) bytes += url.length;
  }
  return { count, bytes };
};

export async function readMemory(): Promise<MemorySnapshot> {
  const heap = (performance as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  const thumbs = sizeOfPictures(thumbnailCache);
  const strips = sizeOfPictures(filmstripCache);
  const [programs, system] = isTauriDesktop()
    ? await Promise.all([
        invoke<ProgramMemory[]>("get_program_memory").catch(() => []),
        invoke<{ ramUsedMb?: number | null; ramTotalMb?: number | null }>("get_system_resource_usage").catch(() => null),
      ])
    : [[], null];
  const MB = 1024 * 1024;
  return {
    programs,
    ramUsedBytes: system?.ramUsedMb ? system.ramUsedMb * MB : null,
    ramTotalBytes: system?.ramTotalMb ? system.ramTotalMb * MB : null,
    heapUsedBytes: heap?.usedJSHeapSize ?? null,
    heapLimitBytes: heap?.jsHeapSizeLimit ?? null,
    thumbnails: thumbs.count,
    thumbnailBytes: thumbs.bytes,
    filmstrips: strips.count,
    filmstripBytes: strips.bytes,
  };
}

interface DiskBucketDto {
  id: string;
  path: string;
  bytes: number;
  fileCount: number;
  defaultPath: string | null;
  limitGb: number | null;
}

const albumFolders = (album: Album): string[] =>
  (album.directories || [])
    .map((d: unknown) => (typeof d === "string" ? d : (d as { path?: string } | null)?.path || ""))
    .filter(Boolean);

export async function runFullStorageAudit(albums: Album[] = []): Promise<StorageAuditSnapshot> {
  const isDesktop = isTauriDesktop();
  const problems: string[] = [];
  const topKeys: KeySizeEntry[] = [];
  const buckets: StorageBucket[] = [];

  const settingGroups = new Map<string, { bytes: number; count: number }>();
  let settingsBytes = 0;
  for (let i = 0; i < window.localStorage.length; i++) {
    const key = window.localStorage.key(i);
    if (!key) continue;
    const bytes = (key.length + (window.localStorage.getItem(key)?.length ?? 0)) * 2;
    const category = classifySetting(key);
    const group = settingGroups.get(category) ?? { bytes: 0, count: 0 };
    settingGroups.set(category, { bytes: group.bytes + bytes, count: group.count + 1 });
    settingsBytes += bytes;
    topKeys.push({ key, store: "localStorage", category, bytes });
  }

  const [stored, disk] = await Promise.all([
    auditDatabase().catch((err) => {
      problems.push(`The app database could not be measured: ${String(err)}`);
      return { entries: [], albums: {}, drives: {} } as StorageAuditResult;
    }),
    isDesktop
      ? invoke<{ buckets: DiskBucketDto[] }>("get_app_storage_overview", {
          diagDir: getRollingDiagConfig().tempDir || null,
        }).catch((err) => {
          problems.push(`The program folders could not be measured: ${String(err)}`);
          return null;
        })
      : null,
  ]);

  const byDbBucket = new Map<string, { bytes: number; count: number }>();
  for (const { key, bytes } of stored.entries) {
    const id = classifyDbKey(key);
    const sum = byDbBucket.get(id) ?? { bytes: 0, count: 0 };
    byDbBucket.set(id, { bytes: sum.bytes + bytes, count: sum.count + 1 });
    topKeys.push({ key, store: "IndexedDB", category: DB_BUCKETS[id].label, bytes });
  }
  const database = Object.entries(DB_BUCKETS)
    .map(([id, info]) => ({ id, ...info, ...(byDbBucket.get(id) ?? { bytes: 0, count: 0 }), countUnit: "records" }))
    .filter((b) => b.count > 0 || b.id === "idb_gps_cache");

  for (const b of disk?.buckets ?? []) {
    const info = DISK_BUCKETS[b.id];
    if (!info) continue;
    buckets.push({
      id: b.id,
      ...info,
      bytes: b.bytes,
      count: b.fileCount,
      countUnit: "files",
      path: b.path,
      defaultPath: b.defaultPath ?? undefined,
      limitGb: b.limitGb ?? undefined,
    });
  }
  if (!isDesktop) {
    // On the desktop these are inside the measured folders
    const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
    buckets.push(
      {
        id: "browser_db",
        label: "App database",
        description: "See what is inside it below.",
        group: "browser",
        safety: "kept",
        bytes: estimate?.usage ?? database.reduce((sum, b) => sum + b.bytes, 0),
        count: stored.entries.length,
        countUnit: "records",
      },
      {
        id: "browser_settings",
        label: "Settings",
        description: "Album list, flags and settings.",
        group: "browser",
        safety: "kept",
        bytes: settingsBytes,
        count: [...settingGroups.values()].reduce((sum, g) => sum + g.count, 0),
        countUnit: "settings",
      },
    );
  }

  const roots = new Set<string>();
  for (const b of buckets) roots.add(driveOf(b.path));
  for (const drive of Object.keys(stored.drives)) roots.add(drive);
  for (const album of albums) for (const folder of albumFolders(album)) roots.add(driveOf(folder));
  roots.delete("");
  const drives = isDesktop
    ? await invoke<DriveSpace[]>("get_drives_space", { roots: [...roots].map((r) => `${r}\\`) }).catch(() => [])
    : [];

  topKeys.sort((a, b) => b.bytes - a.bytes);
  return {
    scannedAt: Date.now(),
    isDesktop,
    buckets: buckets.sort((a, b) => b.bytes - a.bytes),
    database: database.sort((a, b) => b.bytes - a.bytes),
    topKeys: topKeys.slice(0, 40),
    localStorageGroups: [...settingGroups].map(([label, g]) => ({ label, ...g })).sort((a, b) => b.bytes - a.bytes),
    totalBytes: buckets.reduce((sum, b) => sum + b.bytes, 0),
    drives: drives
      .map((d) => ({ ...d, root: d.root.replace(/\\$/, "") }))
      .sort((a, b) => a.root.localeCompare(b.root)),
    albumUse: stored.albums,
    albumDrives: stored.drives,
    problems,
  };
}

// ---- Clearing ----

async function clearDatabase(isWanted: (bucketId: string) => boolean): Promise<number> {
  const wanted = (await keys()).filter((key) => {
    const id = classifyDbKey(String(key));
    return CLEARABLE_DB_BUCKETS.has(id) && isWanted(id);
  });
  await delMany(wanted);
  return wanted.length;
}

export const canClear = (bucket: StorageBucket): boolean => bucket.safety !== "kept";

export async function clearStorageBucket(bucket: StorageBucket): Promise<{ deletedCount: number; freedBytes: number }> {
  if (!canClear(bucket)) throw new Error("This is kept");
  if (bucket.id === "idb_diag_logs") {
    await clearRollingTempFolder();
    return { deletedCount: bucket.count, freedBytes: bucket.bytes };
  }
  if (bucket.group === "db") {
    return { deletedCount: await clearDatabase((id) => id === bucket.id), freedBytes: bucket.bytes };
  }
  const result = await invoke<{ deletedFiles: number; freedBytes: number }>("clear_app_disk_bucket", {
    bucket: bucket.id,
    diagDir: getRollingDiagConfig().tempDir || null,
  });
  if (bucket.id === "media_thumbs") forgetStoredThumbs();
  return { deletedCount: result.deletedFiles, freedBytes: result.freedBytes };
}

/**
 * Clears every cache that is made again by itself. Albums, flags, settings, remixes, places set by
 * hand, finished exports and saved YouTube videos stay. The window has to be loaded again afterwards.
 */
export async function clearAllRebuildable(): Promise<void> {
  const work: Promise<unknown>[] = [clearDatabase(() => true)];
  if ("caches" in window) {
    work.push(window.caches.keys().then((names) => Promise.all(names.map((name) => window.caches.delete(name)))));
  }
  if (isTauriDesktop()) {
    for (const [id, info] of Object.entries(DISK_BUCKETS)) {
      if (info.safety !== "safe") continue;
      work.push(
        invoke("clear_app_disk_bucket", { bucket: id, diagDir: getRollingDiagConfig().tempDir || null }),
      );
    }
  }
  for (const done of await Promise.allSettled(work)) {
    if (done.status === "rejected") console.warn("A cache could not be cleared:", done.reason);
  }
}

// ---- Choosing folders ----

export interface MoveResult {
  path: string;
  movedFiles: number;
  leftFiles: number;
}

/** Null goes back to the default folder. What is in the cache is moved along. */
export async function setCachePlace(bucketId: string, folder: string | null): Promise<MoveResult> {
  const result = await invoke<MoveResult>("set_cache_place", { bucket: bucketId, folder });
  if (bucketId === "media_thumbs") forgetStoredThumbs();
  return result;
}

export const setThumbsLimitGb = (limitGb: number): Promise<void> => invoke("set_thumbs_limit_gb", { limitGb });

// ---- Linked albums ----

export interface LinkedAlbumStorageRow {
  id: string;
  name: string;
  kind: "local" | "youtube" | "map_collection";
  files: number;
  videos: number;
  photos: number;
  bytes: number;
  durationSec: number;
  lastScannedTimestamp?: number;
  folders: string[];
  drives: string[];
  sharePct: number;
  isMeasured: boolean;
}

export interface LinkedAlbumsSummary {
  rows: LinkedAlbumStorageRow[];
  files: number;
  videos: number;
  photos: number;
  bytes: number;
  durationSec: number;
  unmeasured: number;
}

/** From the numbers of the last scan, or from the stored file list when there are none. */
export function buildLinkedAlbumsSummary(
  albums: Album[] | undefined,
  use: Record<string, AlbumDiskUse> = {},
): LinkedAlbumsSummary {
  const rows = (albums ?? []).map((album): LinkedAlbumStorageRow => {
    const isYouTube = isYouTubeAlbum(album);
    const scan = album.scanStats;
    const stored = use[album.id];
    const isScanned = Boolean(scan && ((scan.totalBytes ?? 0) > 0 || (scan.totalFiles ?? 0) > 0));
    const online = (album as { youtubeVideos?: unknown[] }).youtubeVideos?.length ?? 0;
    const folders = albumFolders(album);
    const drives = new Set([...Object.keys(stored?.byDrive ?? {}), ...folders.map(driveOf)]);
    drives.delete("");
    return {
      id: album.id,
      name: album.name || "Untitled Album",
      kind: isYouTube ? "youtube" : album.isMapCollection ? "map_collection" : "local",
      files: (isScanned ? scan?.totalFiles : stored?.files) ?? online,
      videos: (isScanned ? scan?.totalVideos : stored?.videos) ?? online,
      photos: (isScanned ? scan?.totalPhotos : stored?.photos) ?? 0,
      // A scan that only counted the files has no size
      bytes: (isScanned && scan?.totalBytes) || stored?.bytes || 0,
      durationSec: (isScanned && scan?.totalDurationSec) || stored?.durationSec || 0,
      lastScannedTimestamp: scan?.lastScannedTimestamp,
      folders,
      drives: [...drives].sort(),
      sharePct: 0,
      isMeasured: isScanned || Boolean(stored),
    };
  });
  const sum = (pick: (row: LinkedAlbumStorageRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const bytes = sum((r) => r.bytes);
  return {
    rows: rows.map((r) => ({ ...r, sharePct: bytes > 0 ? (r.bytes / bytes) * 100 : 0 })),
    files: sum((r) => r.files),
    videos: sum((r) => r.videos),
    photos: sum((r) => r.photos),
    bytes,
    durationSec: sum((r) => r.durationSec),
    unmeasured: rows.filter((r) => !r.isMeasured && r.kind !== "youtube").length,
  };
}

export function formatStorageAuditReport(
  audit: StorageAuditSnapshot,
  albums: LinkedAlbumsSummary,
  memory: MemorySnapshot | null,
  size: (bytes: number) => string,
): string {
  const lines = [
    "StitchDVR storage report",
    new Date(audit.scannedAt).toLocaleString(),
    "",
    `Program total: ${size(audit.totalBytes)}`,
  ];
  const list = (title: string, buckets: StorageBucket[]) => {
    if (buckets.length === 0) return;
    lines.push("", title);
    for (const b of buckets) {
      lines.push(`  ${size(b.bytes).padStart(10)}  ${b.label} (${b.count.toLocaleString()} ${b.countUnit})`);
      if (b.path) lines.push(`              ${b.path}`);
    }
  };
  for (const group of STORAGE_GROUPS) list(group.label, audit.buckets.filter((b) => b.group === group.id));
  list("Inside the app database (estimated)", audit.database);
  if (memory) {
    lines.push("", "Memory");
    for (const p of memory.programs) lines.push(`  ${size(p.bytes).padStart(10)}  ${p.name} (${p.processes})`);
    lines.push(`  ${memory.thumbnails} thumbnails and ${memory.filmstrips} filmstrips in memory`);
  }
  if (audit.drives.length > 0) lines.push("", "Drives");
  for (const d of audit.drives) {
    if (d.totalBytes) lines.push(`  ${d.root}  ${size(d.freeBytes ?? 0)} free of ${size(d.totalBytes)}`);
  }
  lines.push(
    "",
    "Linked albums (your own files, never changed or deleted)",
    `  ${size(albums.bytes)}, ${albums.videos.toLocaleString()} videos, ${albums.photos.toLocaleString()} photos`,
  );
  for (const row of [...albums.rows].sort((a, b) => b.bytes - a.bytes)) {
    lines.push(`  ${size(row.bytes).padStart(10)}  ${row.name} (${row.videos} videos, ${row.photos} photos)`);
  }
  lines.push(...audit.problems.map((p) => `Note: ${p}`));
  return lines.join("\n");
}
