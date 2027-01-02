import { useCallback, useEffect, useRef, useState } from "react";
import { ThumbnailPrioritization } from "./utils";

export interface SystemDriveInfo {
  letter: string;
  rootPath: string;
  label: string;
  driveType: string;
  isRemovable: boolean;
  isAccessible: boolean;
}

export interface ExplorerEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedMs: number;
  mediaType: "folder" | "photo" | "video" | string;
}

export interface NativeMediaEntry {
  path: string;
  relativePath: string;
  name: string;
  size: number;
  modifiedMs: number;
  entryType?: "steam_dash" | string;
  steamDashFolder?: string;
  steamDashDurationSec?: number;
  steamDashMinChunk?: number;
  steamDashMaxChunk?: number;
  steamDashChunkCount?: number;
  steamDashHasAudio?: boolean;
  steamDashAppId?: string;
  steamDashKind?: string;
  steamDashNominalSegSec?: number;
}

export const isTauriDesktop = (): boolean => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

export const isBrowserWeb = (): boolean => !isTauriDesktop();

const getTauriCore = async () => {
  return await import("@tauri-apps/api/core");
};

export const convertNativeFileSrc = (absPath: string): string => {
  try {
    const winAny = window as any;
    if (winAny.__TAURI__?.core?.convertFileSrc) {
      return winAny.__TAURI__.core.convertFileSrc(absPath);
    }
    if (winAny.__TAURI_INTERNALS__?.convertFileSrc) {
      return winAny.__TAURI_INTERNALS__.convertFileSrc(absPath);
    }
  } catch {
    // Fallback below
  }
  const normalized = absPath.replace(/\\/g, "/");
  const encoded = encodeURIComponent(normalized);
  const isWin = typeof navigator !== "undefined" && /win/i.test(navigator.userAgent || "");
  return isWin ? `http://asset.localhost/${encoded}` : `asset://localhost/${encoded}`;
};

export const listSystemDrives = async (): Promise<SystemDriveInfo[]> => {
  if (!isTauriDesktop()) return [];
  try {
    const { invoke } = await getTauriCore();
    const res = await invoke<SystemDriveInfo[]>("list_system_drives");
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.warn("list_system_drives failed:", err);
    return [];
  }
};

export const listDirectoryEntries = async (path: string): Promise<ExplorerEntry[]> => {
  if (!isTauriDesktop()) return [];
  const { invoke } = await getTauriCore();
  const res = await invoke<ExplorerEntry[]>("list_directory_entries", { path });
  return Array.isArray(res) ? res : [];
};

export const scanNativePaths = async (
  paths: string[],
  includePhotos: boolean,
  includeVideos: boolean,
  includeSubfolders: boolean,
): Promise<NativeMediaEntry[]> => {
  if (!isTauriDesktop() || paths.length === 0) return [];
  const { invoke } = await getTauriCore();
  const res = await invoke<NativeMediaEntry[]>("scan_native_paths", {
    paths,
    includePhotos,
    includeVideos,
    includeSubfolders,
  });
  return Array.isArray(res) ? res : [];
};

/** For each group of paths, the position of the first file that exists, or 0 if none does. */
export const firstExistingPaths = async (groups: string[][]): Promise<number[]> => {
  const { invoke } = await getTauriCore();
  return invoke<number[]>("first_existing_paths", { groups });
};

export interface AlbumFolderChanges {
  /** The first check of an album only learns what is there. */
  isFirst: boolean;
  added: NativeMediaEntry[];
  hasRemoved: boolean;
  /** Files that are still being copied; they come as added once they are complete. */
  busy: string[];
  missingRoots: number;
  folders: number;
  tookMs: number;
}

/** Which videos came and went in an album's folders since the previous call. */
export const checkAlbumFolders = async (
  albumId: string,
  paths: string[],
  includeSubfolders: boolean,
): Promise<AlbumFolderChanges> => {
  const { invoke } = await getTauriCore();
  return invoke<AlbumFolderChanges>("check_album_folders", { albumId, paths, includeSubfolders });
};

/** The poster picture saved beside each video, or null. */
export const findPosters = async (
  queries: { file: string; folders: string[] }[],
): Promise<(string | null)[]> => {
  if (!isTauriDesktop() || queries.length === 0) return queries.map(() => null);
  const { invoke } = await getTauriCore();
  return invoke<(string | null)[]>("find_posters", { queries });
};

export const readNativeFileSlice = async (
  path: string,
  start: number,
  end: number,
): Promise<ArrayBuffer> => {
  if (!isTauriDesktop()) return new ArrayBuffer(0);
  const { invoke } = await getTauriCore();
  const res = await invoke<ArrayBuffer>("read_native_file_slice", {
    path,
    start: Math.max(0, Math.floor(start)),
    end: Math.max(0, Math.floor(end)),
  });
  return res instanceof ArrayBuffer ? res : new ArrayBuffer(0);
};

const inferMimeFromName = (name: string): string => {
  const lower = name.toLowerCase();
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mkv")) return "video/x-matroska";
  if (lower.endsWith(".avi")) return "video/x-msvideo";
  if (lower.endsWith(".m4s")) return "video/mp4";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".heic")) return "image/heic";
  if (lower.endsWith(".avif")) return "image/avif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "";
};

export const createNativeFileProxy = (entry: NativeMediaEntry): File => {
  const mime = inferMimeFromName(entry.name);
  const file = new File([], entry.name, {
    lastModified: entry.modifiedMs || Date.now(),
    type: mime,
  });

  Object.defineProperty(file, "size", {
    value: entry.size,
    writable: false,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(file, "webkitRelativePath", {
    value: entry.relativePath || entry.name,
    writable: false,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(file, "slice", {
    value: (start?: number, end?: number) => {
      const s = Math.max(0, start ?? 0);
      const e = Math.min(entry.size, end ?? entry.size);
      const len = Math.max(0, e - s);
      return {
        size: len,
        type: mime,
        arrayBuffer: () => readNativeFileSlice(entry.path, s, e),
        slice: (subStart?: number, subEnd?: number) => {
          const ns = s + Math.max(0, subStart ?? 0);
          const ne = Math.min(e, s + (subEnd ?? len));
          return (file as any).slice(ns, ne);
        },
      };
    },
    configurable: true,
  });

  (file as any).__tauriPath = entry.path;
  (file as any).absolutePath = entry.path;
  (file as any).relativePath = entry.relativePath || entry.name;
  // Without a date, `lastModified` is the current time and differs each time the album is loaded
  (file as any).__modifiedMs = entry.modifiedMs || 0;

  if (entry.entryType === "steam_dash" && entry.steamDashFolder) {
    (file as any).__isSteamDash = true;
    (file as any).__steamDashFolderPath = entry.steamDashFolder;
    (file as any).__steamDashDurationSec = entry.steamDashDurationSec;
    (file as any).__steamDashMinChunk = entry.steamDashMinChunk;
    (file as any).__steamDashMaxChunk = entry.steamDashMaxChunk;
    (file as any).__steamDashChunkCount = entry.steamDashChunkCount;
    (file as any).__steamDashHasAudio = entry.steamDashHasAudio;
    (file as any).__steamDashAppId = entry.steamDashAppId;
    (file as any).__steamDashKind = entry.steamDashKind;
    (file as any).__steamDashNominalSegSec = entry.steamDashNominalSegSec;
  }

  return file;
};

export const useSystemDrives = () => {
  const [drives, setDrives] = useState<SystemDriveInfo[]>([]);
  const [isScanningDrives, setIsScanningDrives] = useState(false);
  const isTauri = isTauriDesktop();
  const lastSignatureRef = useRef<string>("");
  const silentPollInFlightRef = useRef(false);

  const rescanDrives = useCallback(async (silent: boolean = false) => {
    if (!isTauri) return [];
    // A sleeping or failing drive can take longer than the poll interval to answer; never stack polls.
    if (silent && silentPollInFlightRef.current) return [];
    if (silent) silentPollInFlightRef.current = true;
    if (!silent) setIsScanningDrives(true);
    try {
      const list = await listSystemDrives();
      const sig = list.map((d) => `${d.rootPath}|${d.label}|${d.driveType}|${d.isRemovable}`).join(";");
      if (sig !== lastSignatureRef.current) {
        lastSignatureRef.current = sig;
        setDrives(list);
      }
      return list;
    } finally {
      if (silent) silentPollInFlightRef.current = false;
      if (!silent) setIsScanningDrives(false);
    }
  }, [isTauri]);

  useEffect(() => {
    if (!isTauri) return;
    void rescanDrives(false);

    // Plug-and-play detection for newly inserted SD cards / USB drives
    // Suppressed during active playback / fullscreen priority so disk/IPC never competes with video streaming
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (ThumbnailPrioritization.isPlaying || ThumbnailPrioritization.isFullscreenPriorityActive) return;
      void rescanDrives(true);
    }, 3000);

    const handleFocus = () => {
      if (ThumbnailPrioritization.isPlaying || ThumbnailPrioritization.isFullscreenPriorityActive) return;
      void rescanDrives(true);
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", handleFocus);
    };
  }, [isTauri, rescanDrives]);

  return {
    isDesktopMode: isTauri,
    drives,
    isScanningDrives,
    rescanDrives,
  };
};

export interface DrivePropertiesInfo {
  rootPath: string;
  label: string;
  fileSystem: string;
  driveType: string;
  totalBytes: number;
  freeBytes: number;
  availableBytes: number;
  isRemovable: boolean;
  isAccessible: boolean;
}

export interface PathMediaSummary {
  path: string;
  videoCount: number;
  photoCount: number;
  mediaCount: number;
  folderCount: number;
  totalBytes: number;
}

export interface MediaFileDetailsInfo {
  path: string;
  name: string;
  extension: string;
  isPhoto: boolean;
  sizeBytes: number;
  modifiedMs: number;
  createdMs: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  bitrateKbps: number | null;
  durationSec: number | null;
  creationTimeTag: string | null;
  gpsCoordinates: string | null;
  cameraModel: string | null;
}

export interface RenameEntryResult {
  oldPath: string;
  newPath: string;
  newName: string;
  isDir: boolean;
}

export interface ExplorerOutcome {
  folder: string;
  /** The path is gone, so its nearest folder is shown. */
  missing: boolean;
  selected: boolean;
  inFront: boolean;
}

/** Use showInExplorer, which also tells the user what went wrong. */
export const openInExplorer = async (path: string, select: boolean): Promise<ExplorerOutcome> => {
  if (!isTauriDesktop()) {
    throw new Error("Open in Windows Explorer is only available in the StitchDVR desktop app.");
  }
  const { invoke } = await getTauriCore();
  return invoke<ExplorerOutcome>("open_in_explorer", { path, select });
};

/** Saves a config backup TXT into the OS Downloads folder and returns the full saved path. */
export const saveConfigToDownloads = async (filename: string, content: string): Promise<string> => {
  if (!isTauriDesktop()) {
    throw new Error("Direct save to Downloads is only available in the StitchDVR desktop app.");
  }
  const { invoke } = await getTauriCore();
  return invoke<string>("save_config_to_downloads", { filename, content });
};

export const getDriveProperties = async (path: string): Promise<DrivePropertiesInfo | null> => {
  if (!isTauriDesktop()) return null;
  const { invoke } = await getTauriCore();
  return await invoke<DrivePropertiesInfo>("get_drive_properties", { path });
};

export const scanPathMediaSummary = async (
  path: string,
  includeSubfolders: boolean = true,
): Promise<PathMediaSummary | null> => {
  if (!isTauriDesktop()) return null;
  const { invoke } = await getTauriCore();
  return await invoke<PathMediaSummary>("scan_path_media_summary", {
    path,
    includeSubfolders,
  });
};

export const getMediaFileDetails = async (path: string): Promise<MediaFileDetailsInfo | null> => {
  if (!isTauriDesktop()) return null;
  const { invoke } = await getTauriCore();
  return await invoke<MediaFileDetailsInfo>("get_media_file_details", { path });
};

export const renameFsEntry = async (
  path: string,
  newName: string,
): Promise<RenameEntryResult> => {
  if (!isTauriDesktop()) {
    throw new Error("Renaming files or folders on disk requires the StitchDVR desktop app.");
  }
  const { invoke } = await getTauriCore();
  return await invoke<RenameEntryResult>("rename_filesystem_entry", {
    path,
    newName,
  });
};

export const deleteFsEntry = async (
  path: string,
  moveToRecycleBin: boolean = true,
): Promise<void> => {
  if (!isTauriDesktop()) {
    throw new Error("Deleting files or folders from disk requires the StitchDVR desktop app.");
  }
  const { invoke } = await getTauriCore();
  await invoke("delete_filesystem_entry", {
    path,
    moveToRecycleBin,
  });
};

export const checkPathsExist = async (paths: string[]): Promise<boolean[]> => {
  if (!isTauriDesktop() || paths.length === 0) return paths.map(() => true);
  try {
    const { invoke } = await getTauriCore();
    const res = await invoke<boolean[]>("check_paths_exist", { paths });
    return Array.isArray(res) && res.length === paths.length ? res : paths.map(() => true);
  } catch {
    return paths.map(() => true);
  }
};

export interface SteamDashFolderInfo {
  folderPath: string;
  mpdPath: string;
  displayName: string;
  appId?: string | null;
  kind: string;
  hasAudio: boolean;
  videoChunkCount: number;
  audioChunkCount: number;
  minChunk: number;
  maxChunk: number;
  totalBytes: number;
  durationSec: number;
  nominalSegmentSec: number;
  startTimestampMs: number;
  modifiedMs: number;
}

export interface SteamDashRemuxResult {
  cachedPath: string;
  fromCache: boolean;
  startChunk: number;
  endChunk: number;
  hasAudio: boolean;
  durationSec: number;
  sizeBytes: number;
  strategy: string;
}

export interface SteamDashCacheStats {
  cacheDir: string;
  totalBytes: number;
  fileCount: number;
  limitGb: number;
}

export const inspectSteamDashFolder = async (folderPath: string): Promise<SteamDashFolderInfo | null> => {
  if (!isTauriDesktop() || !folderPath) return null;
  const { invoke } = await getTauriCore();
  return await invoke<SteamDashFolderInfo>("inspect_steam_dash_folder", { folderPath });
};

export const remuxSteamDashSegment = async (params: {
  folderPath: string;
  startChunk?: number;
  endChunk?: number;
  fullSession?: boolean;
}): Promise<SteamDashRemuxResult> => {
  if (!isTauriDesktop()) {
    throw new Error("Steam Game Recording remuxing requires the StitchDVR desktop app (bundled FFmpeg).");
  }
  const { invoke } = await getTauriCore();
  return await invoke<SteamDashRemuxResult>("remux_steam_dash_segment", {
    folderPath: params.folderPath,
    startChunk: params.startChunk ?? null,
    endChunk: params.endChunk ?? null,
    fullSession: params.fullSession ?? (params.startChunk === undefined && params.endChunk === undefined),
  });
};

export const probeFilmstripDuration = async (sourcePath: string): Promise<number> => {
  const { invoke } = await getTauriCore();
  return (await invoke<{ durationSec: number }>("filmstrip_probe", { sourcePath })).durationSec;
};

/** One filmstrip picture as a JPEG, decoded on the processor by the bundled FFmpeg. */
export const readFilmstripJpeg = async (
  sourcePath: string,
  timeSec: number,
  width: number,
  threads: number,
  keyframeOnly: boolean,
): Promise<Blob> => {
  const { invoke } = await getTauriCore();
  const bytes = await invoke<ArrayBuffer>("filmstrip_frame", { sourcePath, timeSec, width, threads, keyframeOnly });
  return new Blob([bytes], { type: "image/jpeg" });
};

export const readFilmstripFrame = async (
  ...args: Parameters<typeof readFilmstripJpeg>
): Promise<ImageBitmap> => await createImageBitmap(await readFilmstripJpeg(...args));

export const extractSteamDashThumbnail = async (
  folderPath: string,
  chunkIndex?: number,
  targetSec?: number,
): Promise<string> => {
  if (!isTauriDesktop() || !folderPath) return "";
  const { invoke } = await getTauriCore();
  return await invoke<string>("extract_steam_dash_thumbnail", {
    folderPath,
    chunkIndex: chunkIndex ?? null,
    targetSec: targetSec ?? null,
  });
};

export const getSteamDashCacheStats = async (): Promise<SteamDashCacheStats | null> => {
  if (!isTauriDesktop()) return null;
  const { invoke } = await getTauriCore();
  return await invoke<SteamDashCacheStats>("get_steam_dash_cache_stats");
};

export const clearSteamDashCache = async (): Promise<SteamDashCacheStats | null> => {
  if (!isTauriDesktop()) return null;
  const { invoke } = await getTauriCore();
  return await invoke<SteamDashCacheStats>("clear_steam_dash_cache");
};

export const setSteamDashCacheLimitGb = async (limitGb: number): Promise<SteamDashCacheStats | null> => {
  if (!isTauriDesktop()) return null;
  const { invoke } = await getTauriCore();
  return await invoke<SteamDashCacheStats>("set_steam_dash_cache_limit_gb", { limitGb });
};


