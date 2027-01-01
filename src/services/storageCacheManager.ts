import { invoke } from "@tauri-apps/api/core";
import { del, get, keys } from "idb-keyval";
import { Album, isYouTubeAlbum } from "../types";
import { ALBUM_MEDIA_CACHE_PREFIX } from "../albumMediaCache";
import { ALBUM_THUMB_STORE_PREFIX } from "../albumThumbStore";
import { isTauriDesktop } from "../platformFs";

export type StorageSafetyTag = "safe" | "rebuild" | "config" | "external";

export interface StorageBucket {
  id: string;
  label: string;
  description: string;
  category: "disk" | "temp" | "idb" | "localstorage" | "cache_api" | "install";
  bytes: number;
  count: number;
  countUnit: string;
  color: string;
  safety: StorageSafetyTag;
  path?: string;
  clearable: boolean;
  configurableLocation?: boolean;
  diskFreeBytes?: number | null;
  diskTotalBytes?: number | null;
  notes?: string;
}

export interface KeySizeEntry {
  key: string;
  store: "localStorage" | "IndexedDB";
  category: string;
  bytes: number;
  preview?: string;
}

export interface DesktopDiskBucketDto {
  id: string;
  label: string;
  path: string;
  bytes: number;
  fileCount: number;
  clearable: boolean;
  isSubdirOfAppCache: boolean;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  notes?: string | null;
}

export interface DesktopStorageOverviewDto {
  buckets: DesktopDiskBucketDto[];
  totalInternalBytes: number;
  appCacheFreeBytes: number | null;
  appCacheTotalBytes: number | null;
  rifeFreeBytes: number | null;
  rifeTotalBytes: number | null;
  tempRootPath: string;
}

export interface LinkedAlbumStorageRow {
  id: string;
  name: string;
  kind: "local" | "youtube" | "map_collection" | "unknown";
  totalFiles: number;
  totalVideos: number;
  totalPhotos: number;
  totalFolders: number;
  totalBytes: number;
  totalDurationSec: number;
  lastScannedTimestamp?: number;
  directories: string[];
  sharePct: number;
  hasStats: boolean;
}

export interface LinkedAlbumsSummary {
  rows: LinkedAlbumStorageRow[];
  totalAlbums: number;
  localAlbums: number;
  youtubeAlbums: number;
  totalFiles: number;
  totalVideos: number;
  totalPhotos: number;
  totalBytes: number;
  totalDurationSec: number;
  missingStatsCount: number;
}

export interface JsMemorySnapshot {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

export interface StorageAuditSnapshot {
  scannedAt: number;
  isDesktop: boolean;
  buckets: StorageBucket[];
  topKeys: KeySizeEntry[];
  localStorageGroups: Array<{ label: string; bytes: number; count: number }>;
  totalProgramBytes: number;
  totalDiskInternalBytes: number;
  totalBrowserBytes: number;
  totalIdbBytes: number;
  totalLocalStorageBytes: number;
  totalCacheApiBytes: number;
  quotaUsedBytes: number | null;
  quotaLimitBytes: number | null;
  appCacheFreeBytes: number | null;
  appCacheTotalBytes: number | null;
  rifeFreeBytes: number | null;
  rifeTotalBytes: number | null;
  jsMemory: JsMemorySnapshot | null;
  tempRootPath?: string;
}

const GPS_IDB_PREFIX = "stitch_album_gps_items_v1:";
const METADATA_IDB_KEY = "stitch_dvr_metadata_cache";

function estimateJsonBytes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (typeof Blob !== "undefined" && value instanceof Blob) return value.size;
  if (typeof value === "string") return value.length * 2;
  if (typeof value === "number" || typeof value === "boolean") return 8;
  try {
    return JSON.stringify(value).length * 2;
  } catch {
    return 0;
  }
}

function classifyLocalStorageKey(key: string): string {
  const k = key.toLowerCase();
  if (k.includes("map") || k.includes("gps") || k.includes("globe")) return "Map & GPS Settings";
  if (k.includes("album")) return "Album Configuration";
  if (k.includes("flag") || k.includes("bookmark")) return "Flags & Bookmarks";
  if (k.includes("youtube") || k.includes("yt_")) return "YouTube Preferences";
  if (k.includes("diag") || k.includes("log") || k.includes("crash") || k.includes("boot")) return "Diagnostics & Safety";
  if (k.includes("rife") || k.includes("liquid") || k.includes("perf") || k.includes("gpu") || k.includes("codec")) return "Engine & Performance";
  if (k.includes("search") || k.includes("age_")) return "Search & Filters";
  if (k.includes("sidebar") || k.includes("theme") || k.includes("ui") || k.includes("hud") || k.includes("font") || k.includes("layout") || k.includes("width") || k.includes("scale")) {
    return "UI & Layout Preferences";
  }
  return "Other App Settings";
}

function classifyIdbKey(key: string): {
  bucketId: string;
  categoryLabel: string;
} {
  if (key.startsWith(GPS_IDB_PREFIX) || key.toLowerCase().includes("gps")) {
    return { bucketId: "idb_gps_cache", categoryLabel: "Map & GPS Coordinates" };
  }
  if (key.startsWith(ALBUM_MEDIA_CACHE_PREFIX)) {
    return { bucketId: "idb_album_media", categoryLabel: "Album Media Index" };
  }
  if (key.startsWith(ALBUM_THUMB_STORE_PREFIX)) {
    return { bucketId: "idb_album_thumbs", categoryLabel: "Album & Map Thumbnails" };
  }
  if (key === METADATA_IDB_KEY || key.includes("metadata")) {
    return { bucketId: "idb_metadata", categoryLabel: "Video Metadata Cache" };
  }
  if (key.toLowerCase().includes("diag") || key.toLowerCase().includes("rolling")) {
    return { bucketId: "idb_diag_logs", categoryLabel: "Diagnostics Rolling Logs" };
  }
  if (key.toLowerCase().includes("remix")) {
    return { bucketId: "idb_remix", categoryLabel: "Remix Studio Projects" };
  }
  if (key.startsWith("drive_") || key.toLowerCase().includes("handle")) {
    return { bucketId: "idb_handles", categoryLabel: "Folder & Drive Handles" };
  }
  return { bucketId: "idb_other", categoryLabel: "Other IndexedDB" };
}

export function getJsMemorySnapshot(): JsMemorySnapshot | null {
  try {
    const perf = performance as Performance & {
      memory?: {
        usedJSHeapSize: number;
        totalJSHeapSize: number;
        jsHeapSizeLimit: number;
      };
    };
    if (perf && perf.memory && Number.isFinite(perf.memory.usedJSHeapSize)) {
      return {
        usedJSHeapSize: perf.memory.usedJSHeapSize,
        totalJSHeapSize: perf.memory.totalJSHeapSize,
        jsHeapSizeLimit: perf.memory.jsHeapSizeLimit,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildLinkedAlbumsSummary(albums: Album[] | undefined): LinkedAlbumsSummary {
  const list = Array.isArray(albums) ? albums : [];
  let totalBytes = 0;
  let totalFiles = 0;
  let totalVideos = 0;
  let totalPhotos = 0;
  let totalDurationSec = 0;
  let localAlbums = 0;
  let youtubeAlbums = 0;
  let missingStatsCount = 0;

  const rawRows: Omit<LinkedAlbumStorageRow, "sharePct">[] = list.map((alb) => {
    const isYt = isYouTubeAlbum(alb);
    if (isYt) youtubeAlbums += 1;
    else localAlbums += 1;

    const st = alb.scanStats;
    const ytCount = isYt && Array.isArray((alb as any).youtubeVideos) ? (alb as any).youtubeVideos.length : 0;
    const tFiles = st?.totalFiles ?? ytCount;
    const tVideos = st?.totalVideos ?? (isYt ? ytCount : 0);
    const tPhotos = st?.totalPhotos ?? 0;
    const tBytes = st?.totalBytes ?? 0;
    const tDur = st?.totalDurationSec ?? 0;
    const dirs = Array.isArray(alb.directories)
      ? alb.directories
          .map((d: unknown) =>
            typeof d === "string"
              ? d
              : d && typeof d === "object" && "path" in d && typeof (d as { path?: unknown }).path === "string"
                ? (d as { path: string }).path
                : ""
          )
          .filter(Boolean)
      : [];
    const hasStats = Boolean(st && ((st.totalBytes ?? 0) > 0 || (st.totalFiles ?? 0) > 0));
    if (!hasStats && !isYt) missingStatsCount += 1;

    totalBytes += tBytes;
    totalFiles += tFiles;
    totalVideos += tVideos;
    totalPhotos += tPhotos;
    totalDurationSec += tDur;

    return {
      id: alb.id,
      name: alb.name || "Untitled Album",
      kind: isYt ? "youtube" : alb.isMapCollection ? "map_collection" : "local",
      totalFiles: tFiles,
      totalVideos: tVideos,
      totalPhotos: tPhotos,
      totalFolders: st?.totalFolders ?? dirs.length,
      totalBytes: tBytes,
      totalDurationSec: tDur,
      lastScannedTimestamp: st?.lastScannedTimestamp,
      directories: dirs,
      hasStats,
    };
  });

  const denom = Math.max(1, totalBytes);
  const rows: LinkedAlbumStorageRow[] = rawRows
    .map((r) => ({ ...r, sharePct: (r.totalBytes / denom) * 100 }))
    .sort((a, b) => b.totalBytes - a.totalBytes || b.totalFiles - a.totalFiles);

  return {
    rows,
    totalAlbums: list.length,
    localAlbums,
    youtubeAlbums,
    totalFiles,
    totalVideos,
    totalPhotos,
    totalBytes,
    totalDurationSec,
    missingStatsCount,
  };
}

export async function runFullStorageAudit(): Promise<StorageAuditSnapshot> {
  const isDesktop = isTauriDesktop();
  const buckets: StorageBucket[] = [];
  const topKeys: KeySizeEntry[] = [];

  // 1. LocalStorage exact UTF-16 byte scan
  const lsGroupMap = new Map<string, { bytes: number; count: number }>();
  let totalLocalStorageBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      const val = window.localStorage.getItem(k) || "";
      const bytes = (k.length + val.length) * 2;
      totalLocalStorageBytes += bytes;
      const grp = classifyLocalStorageKey(k);
      const prev = lsGroupMap.get(grp) || { bytes: 0, count: 0 };
      lsGroupMap.set(grp, { bytes: prev.bytes + bytes, count: prev.count + 1 });
      topKeys.push({
        key: k,
        store: "localStorage",
        category: grp,
        bytes,
        preview: val.length > 90 ? `${val.slice(0, 90)}…` : val,
      });
    }
  } catch {
    // ignore private browsing errors
  }

  const localStorageGroups = Array.from(lsGroupMap.entries())
    .map(([label, v]) => ({ label, bytes: v.bytes, count: v.count }))
    .sort((a, b) => b.bytes - a.bytes);

  buckets.push({
    id: "local_storage",
    label: "LocalStorage Config & UI",
    description: "Settings, album paths, flags, map preferences, and layout state.",
    category: "localstorage",
    bytes: totalLocalStorageBytes,
    count: topKeys.filter((k) => k.store === "localStorage").length,
    countUnit: "keys",
    color: "#6366f1",
    safety: "config",
    clearable: false,
    notes: "Kept on normal cache clears so your albums, flags, and preferences stay intact.",
  });

  // 2. IndexedDB exact category scan
  const idbStats: Record<
    string,
    { bytes: number; count: number }
  > = {
    idb_gps_cache: { bytes: 0, count: 0 },
    idb_album_media: { bytes: 0, count: 0 },
    idb_album_thumbs: { bytes: 0, count: 0 },
    idb_metadata: { bytes: 0, count: 0 },
    idb_diag_logs: { bytes: 0, count: 0 },
    idb_remix: { bytes: 0, count: 0 },
    idb_handles: { bytes: 0, count: 0 },
    idb_other: { bytes: 0, count: 0 },
  };
  let totalIdbBytes = 0;

  try {
    const allKeys = await keys();
    // Bounded inspect to stay snappy even with very large stores
    for (let i = 0; i < allKeys.length; i++) {
      const rawKey = allKeys[i];
      const keyStr = String(rawKey);
      const { bucketId, categoryLabel } = classifyIdbKey(keyStr);
      let entryBytes = keyStr.length * 2;
      try {
        // Skip deeply cloning huge FileSystemDirectoryHandles
        if (bucketId === "idb_handles") {
          entryBytes += 512;
        } else {
          const val = await get(rawKey);
          entryBytes += estimateJsonBytes(val);
        }
      } catch {
        // ignore unreadable handle
      }
      idbStats[bucketId].bytes += entryBytes;
      idbStats[bucketId].count += 1;
      totalIdbBytes += entryBytes;
      topKeys.push({
        key: keyStr,
        store: "IndexedDB",
        category: categoryLabel,
        bytes: entryBytes,
      });
    }
  } catch {
    // IndexedDB unavailable
  }

  const idbMeta: Array<{
    id: string;
    label: string;
    desc: string;
    color: string;
    safety: StorageSafetyTag;
    clearable: boolean;
    notes?: string;
  }> = [
    {
      id: "idb_gps_cache",
      label: "Map & GPS Coordinates Cache",
      desc: "Persisted GPS latitude/longitude coordinates and reverse-geocoded place names for fast instant World Map loading.",
      color: "#10b981",
      safety: "rebuild",
      clearable: true,
      notes: "Safe to clear — rebuilt automatically when you open or rescan albums on the Map.",
    },
    {
      id: "idb_album_media",
      label: "Album Media Index Cache",
      desc: "Cached file lists, timestamps, durations, and scan metadata so large albums open instantaneously.",
      color: "#3b82f6",
      safety: "rebuild",
      clearable: true,
      notes: "Clearing forces albums to rescan their linked folders next time they open.",
    },
    {
      id: "idb_album_thumbs",
      label: "Album & Map Thumbnail Cache",
      desc: "Persisted cover thumbnails and map preview image data URLs.",
      color: "#06b6d4",
      safety: "safe",
      clearable: true,
      notes: "Safe to clear — regenerated seamlessly in the background.",
    },
    {
      id: "idb_metadata",
      label: "Video Metadata & Probe Cache",
      desc: "Cached codec, resolution, bitrate, and duration probe details.",
      color: "#8b5cf6",
      safety: "safe",
      clearable: true,
    },
    {
      id: "idb_diag_logs",
      label: "Diagnostics Rolling Log (IDB)",
      desc: "In-browser fallback rolling diagnostic logs for crash debugging.",
      color: "#f59e0b",
      safety: "safe",
      clearable: true,
    },
    {
      id: "idb_remix",
      label: "Remix Studio Projects & Audio",
      desc: "Saved Remix timelines and imported temporary audio blobs.",
      color: "#ec4899",
      safety: "config",
      clearable: false,
      notes: "Kept safe so your Remix Studio work isn't lost.",
    },
    {
      id: "idb_handles",
      label: "Saved Folder & Drive Handles",
      desc: "Browser filesystem permission handles for linked drives/folders.",
      color: "#64748b",
      safety: "config",
      clearable: false,
      notes: "Managed via Logical Drive Authorities above.",
    },
    {
      id: "idb_other",
      label: "Other IndexedDB Entries",
      desc: "Miscellaneous persisted application state records.",
      color: "#94a3b8",
      safety: "safe",
      clearable: false,
    },
  ];

  for (const m of idbMeta) {
    const st = idbStats[m.id];
    if (m.id === "idb_other" && st.count === 0) continue;
    buckets.push({
      id: m.id,
      label: m.label,
      description: m.desc,
      category: "idb",
      bytes: st.bytes,
      count: st.count,
      countUnit: "entries",
      color: m.color,
      safety: m.safety,
      clearable: m.clearable,
      notes: m.notes,
    });
  }

  // 3. Cache API (if any)
  let totalCacheApiBytes = 0;
  let cacheApiCount = 0;
  if (typeof window !== "undefined" && "caches" in window) {
    try {
      const names = await window.caches.keys();
      for (const name of names) {
        const c = await window.caches.open(name);
        const reqs = await c.keys();
        cacheApiCount += reqs.length;
        for (let i = 0; i < Math.min(reqs.length, 250); i++) {
          const resp = await c.match(reqs[i]);
          if (resp) {
            const cl = Number(resp.headers.get("content-length") || 0);
            if (cl > 0) totalCacheApiBytes += cl;
            else {
              const b = await resp.clone().blob();
              totalCacheApiBytes += b.size;
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }
  if (totalCacheApiBytes > 0 || cacheApiCount > 0) {
    buckets.push({
      id: "cache_api",
      label: "Browser HTTP / Tile Cache",
      description: "Runtime Cache Storage responses stored by the browser/WebView.",
      category: "cache_api",
      bytes: totalCacheApiBytes,
      count: cacheApiCount,
      countUnit: "entries",
      color: "#14b8a6",
      safety: "safe",
      clearable: true,
    });
  }

  // 4. Browser Storage Quota Estimate
  let quotaUsedBytes: number | null = null;
  let quotaLimitBytes: number | null = null;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      quotaUsedBytes = est.usage ?? null;
      quotaLimitBytes = est.quota ?? null;
    }
  } catch {
    // ignore
  }

  // 5. Desktop Disk Overview via Tauri
  let totalDiskInternalBytes = 0;
  let appCacheFreeBytes: number | null = null;
  let appCacheTotalBytes: number | null = null;
  let rifeFreeBytes: number | null = null;
  let rifeTotalBytes: number | null = null;
  let tempRootPath: string | undefined;

  if (isDesktop) {
    try {
      const overview = await invoke<DesktopStorageOverviewDto>("get_app_storage_overview");
      totalDiskInternalBytes = overview.totalInternalBytes || 0;
      appCacheFreeBytes = overview.appCacheFreeBytes;
      appCacheTotalBytes = overview.appCacheTotalBytes;
      rifeFreeBytes = overview.rifeFreeBytes;
      rifeTotalBytes = overview.rifeTotalBytes;
      tempRootPath = overview.tempRootPath;

      const colorById: Record<string, string> = {
        app_install: "#64748b",
        app_data: "#475569",
        app_cache: "#0ea5e9",
        rife_temp: "#f97316",
        rife_videos: "#fb923c",
        steam_remux: "#38bdf8",
        media_thumbs: "#06b6d4",
        youtube_cache: "#ef4444",
        youtube_bin: "#f43f5e",
        subtitle_cache: "#a855f7",
        updater_temp: "#eab308",
        diag_temp: "#f59e0b",
      };

      for (const db of overview.buckets) {
        const isConfigOrInstall = db.id === "app_install" || db.id === "app_data" || db.id === "youtube_bin";
        const isTemp =
          db.id === "rife_temp" ||
          db.id === "updater_temp" ||
          db.id === "diag_temp" ||
          db.id === "subtitle_cache";
        buckets.push({
          id: db.id,
          label: db.label,
          description: db.notes || "",
          category: isConfigOrInstall ? "install" : isTemp ? "temp" : "disk",
          bytes: db.bytes,
          count: db.fileCount,
          countUnit: "files",
          color: colorById[db.id] || "#94a3b8",
          safety: db.clearable ? "safe" : "config",
          path: db.path,
          clearable: db.clearable,
          configurableLocation: db.id === "rife_temp" || db.id === "diag_temp",
          diskFreeBytes: db.diskFreeBytes,
          diskTotalBytes: db.diskTotalBytes,
          notes: db.notes || undefined,
        });
      }
    } catch (err) {
      console.warn("Desktop storage overview unavailable:", err);
    }
  }

  topKeys.sort((a, b) => b.bytes - a.bytes);
  const totalBrowserBytes = totalIdbBytes + totalLocalStorageBytes + totalCacheApiBytes;
  const totalProgramBytes = totalDiskInternalBytes + totalBrowserBytes;

  return {
    scannedAt: Date.now(),
    isDesktop,
    buckets,
    topKeys: topKeys.slice(0, 24),
    localStorageGroups,
    totalProgramBytes,
    totalDiskInternalBytes,
    totalBrowserBytes,
    totalIdbBytes,
    totalLocalStorageBytes,
    totalCacheApiBytes,
    quotaUsedBytes,
    quotaLimitBytes,
    appCacheFreeBytes,
    appCacheTotalBytes,
    rifeFreeBytes,
    rifeTotalBytes,
    jsMemory: getJsMemorySnapshot(),
    tempRootPath,
  };
}

export async function clearStorageBucket(bucketId: string): Promise<{ deletedCount: number; freedBytes: number }> {
  // Desktop disk buckets via Tauri
  if (
    isTauriDesktop() &&
    [
      "rife_temp",
      "steam_remux",
      "media_thumbs",
      "youtube_cache",
      "subtitle_cache",
      "updater_temp",
      "diag_temp",
    ].includes(bucketId)
  ) {
    const res = await invoke<{ deletedFiles: number; freedBytes: number }>("clear_app_disk_bucket", {
      bucket: bucketId,
    });
    return { deletedCount: res.deletedFiles, freedBytes: res.freedBytes };
  }

  // Cache API
  if (bucketId === "cache_api" && typeof window !== "undefined" && "caches" in window) {
    const names = await window.caches.keys();
    let count = 0;
    for (const n of names) {
      await window.caches.delete(n);
      count += 1;
    }
    return { deletedCount: count, freedBytes: 0 };
  }

  // IndexedDB category buckets
  const allKeys = await keys();
  let deletedCount = 0;
  let freedBytes = 0;
  for (const rawKey of allKeys) {
    const keyStr = String(rawKey);
    const { bucketId: kBucket } = classifyIdbKey(keyStr);
    if (kBucket !== bucketId) continue;
    try {
      const val = await get(rawKey);
      freedBytes += estimateJsonBytes(val) + keyStr.length * 2;
    } catch {
      // ignore
    }
    await del(rawKey);
    deletedCount += 1;
  }
  return { deletedCount, freedBytes };
}

export function formatStorageAuditReport(
  audit: StorageAuditSnapshot,
  linkedAlbums: LinkedAlbumsSummary,
  formatBytesFn: (b: number) => string,
): string {
  const lines: string[] = [];
  lines.push("=========================================================");
  lines.push("  StitchDVR — Memory, Storage & Cache Audit Report");
  lines.push("=========================================================");
  lines.push(`Generated      : ${new Date(audit.scannedAt).toLocaleString()}`);
  lines.push(`Runtime Mode   : ${audit.isDesktop ? "Desktop (Tauri + WebView2)" : "Web Browser"}`);
  lines.push(`Program Total  : ${formatBytesFn(audit.totalProgramBytes)}`);
  lines.push(`  Disk Internal: ${formatBytesFn(audit.totalDiskInternalBytes)}`);
  lines.push(`  Browser Store: ${formatBytesFn(audit.totalBrowserBytes)} (IDB ${formatBytesFn(audit.totalIdbBytes)} + LS ${formatBytesFn(audit.totalLocalStorageBytes)} + CacheAPI ${formatBytesFn(audit.totalCacheApiBytes)})`);
  if (audit.quotaLimitBytes) {
    lines.push(`  Browser Quota: ${formatBytesFn(audit.quotaUsedBytes ?? 0)} / ${formatBytesFn(audit.quotaLimitBytes)}`);
  }
  if (audit.jsMemory) {
    lines.push(`  JS Heap RAM  : ${formatBytesFn(audit.jsMemory.usedJSHeapSize)} used / ${formatBytesFn(audit.jsMemory.totalJSHeapSize)} alloc / ${formatBytesFn(audit.jsMemory.jsHeapSizeLimit)} limit`);
  }
  lines.push("");
  lines.push("--- INTERNAL STORAGE & CACHE BUCKETS ---");
  for (const b of [...audit.buckets].sort((a, b2) => b2.bytes - a.bytes)) {
    lines.push(`• ${b.label.padEnd(34)} ${formatBytesFn(b.bytes).padStart(11)}  (${b.count} ${b.countUnit}) [${b.safety}]`);
    if (b.path) lines.push(`    Path: ${b.path}`);
  }
  lines.push("");
  lines.push("--- TOP STORAGE KEYS (LOCALSTORAGE + INDEXEDDB) ---");
  for (const k of audit.topKeys.slice(0, 15)) {
    lines.push(`• [${k.store}] ${k.key} — ${formatBytesFn(k.bytes)} (${k.category})`);
  }
  lines.push("");
  lines.push("--- EXTERNAL LINKED ALBUMS (READ-ONLY, NEVER PURGED) ---");
  lines.push(`Total Albums   : ${linkedAlbums.totalAlbums} (${linkedAlbums.localAlbums} local, ${linkedAlbums.youtubeAlbums} YouTube)`);
  lines.push(`Total Size     : ${formatBytesFn(linkedAlbums.totalBytes)}`);
  lines.push(`Total Files    : ${linkedAlbums.totalFiles.toLocaleString()} (${linkedAlbums.totalVideos.toLocaleString()} videos, ${linkedAlbums.totalPhotos.toLocaleString()} photos)`);
  for (const r of linkedAlbums.rows) {
    lines.push(`• ${r.name} [${r.kind}] — ${formatBytesFn(r.totalBytes)} (${r.sharePct.toFixed(1)}%) | ${r.totalVideos} vids, ${r.totalPhotos} photos`);
  }
  return lines.join("\n");
}
