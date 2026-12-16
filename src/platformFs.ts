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

  return file;
};

export const useSystemDrives = () => {
  const [drives, setDrives] = useState<SystemDriveInfo[]>([]);
  const [isScanningDrives, setIsScanningDrives] = useState(false);
  const isTauri = isTauriDesktop();
  const lastSignatureRef = useRef<string>("");

  const rescanDrives = useCallback(async (silent: boolean = false) => {
    if (!isTauri) return [];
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
