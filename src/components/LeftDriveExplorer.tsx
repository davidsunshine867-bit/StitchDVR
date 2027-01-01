import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpNarrowWide,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Usb,
  X,
} from "lucide-react";
import { get, keys } from "idb-keyval";
import { Album, VideoFile } from "../types";
import {
  ExplorerEntry,
  SystemDriveInfo,
  createNativeFileProxy,
  listDirectoryEntries,
} from "../platformFs";
import {
  applyMediaCorsForUrl,
  createBlobMediaUrlFallback,
  createPlayableMediaUrl,
  formatBytes,
  formatDuration,
  getFastVideoMetadata,
  isMedia,
  isPhoto,
  normalizeMediaPathForMatch,
  revokePlayableMediaUrl,
  safeCopyToClipboard,
  safeLocalStorage,
  thumbnailCache,
} from "../utils";
import { useContextMenu } from "../context/ContextMenuContext";
import { normalizeContextPathForDisplay } from "../contextMenuTypes";

export interface SelectedExplorerMedia {
  name: string;
  path: string;
  size: number;
  modifiedMs: number;
  mediaType: "photo" | "video";
  browserFileHandle?: FileSystemFileHandle;
}

interface LeftDriveExplorerProps {
  initialDrive: string | null;
  systemDrives: SystemDriveInfo[];
  isDesktopMode: boolean;
  authorizedDrives: string[];
  expiredDrives?: string[];
  isScanningDrives?: boolean;
  onRescanDrives?: () => void;
  onAuthorizeDrive?: (letter: string) => Promise<boolean> | void;
  albums: Album[];
  loadedVideos?: VideoFile[];
  onClose: () => void;
  onPlaySingleMedia: (media: SelectedExplorerMedia) => void;
  onAddPathToAlbum: (albumId: string, targetPath: string) => void;
}

interface BrowserExplorerEntry extends ExplorerEntry {
  browserHandle?: FileSystemHandle;
}

interface EntryMediaMeta {
  thumbUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  status: "idle" | "loading" | "ready" | "error";
}

type ExplorerViewMode = "list" | "thumbnails";
type ExplorerMediaFilter = "all" | "folders" | "videos" | "photos";
type ExplorerSortBy = "name" | "date" | "size" | "duration" | "type";
type ExplorerSortDir = "asc" | "desc";

const LS_VIEW_MODE = "stitch_dvr_explorer_view_mode";
const LS_SHOW_LIST_THUMBS = "stitch_dvr_explorer_show_list_thumbs";
const LS_LIST_THUMB_SIZE = "stitch_dvr_explorer_list_thumb_size";
const LS_GRID_THUMB_SIZE = "stitch_dvr_explorer_grid_thumb_size";
const LS_SHOW_DETAILS = "stitch_dvr_explorer_show_details";
const LS_SORT_BY = "stitch_dvr_explorer_sort_by";
const LS_SORT_DIR = "stitch_dvr_explorer_sort_dir";

const normalizeDriveRoot = (driveOrPath: string): string => {
  const cleaned = driveOrPath.trim().replace(/\//g, "\\");
  const m = cleaned.match(/^([A-Za-z]):?(.*)$/);
  if (m) {
    const letter = m[1].toUpperCase();
    const rest = (m[2] || "").replace(/^\\+/, "");
    return rest ? `${letter}:\\${rest}` : `${letter}:\\`;
  }
  return cleaned || "/";
};

const splitPathSegments = (fullPath: string): { root: string; segments: string[] } => {
  const norm = normalizeDriveRoot(fullPath);
  const winMatch = norm.match(/^([A-Za-z]:\\)(.*)$/);
  if (winMatch) {
    const root = winMatch[1];
    const parts = winMatch[2]
      .split("\\")
      .map((s) => s.trim())
      .filter(Boolean);
    return { root, segments: parts };
  }
  const unixParts = norm
    .split(/[\\/]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { root: "/", segments: unixParts };
};

const buildEntryCacheKey = (entry: ExplorerEntry): string =>
  `${entry.path}|${entry.size}|${entry.modifiedMs}`;

const formatBadgeDuration = (seconds?: number): string => {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return "";
  const totalSec = Math.floor(seconds);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
};

const formatDateShort = (ms?: number): string => {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return "";
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
};

const formatDateTimeFull = (ms?: number): string => {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return "Unknown";
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return "Unknown";
  }
};

const clampNum = (val: number, min: number, max: number, fallback: number): number => {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.round(val)));
};

export const LeftDriveExplorer: React.FC<LeftDriveExplorerProps> = ({
  initialDrive,
  systemDrives,
  isDesktopMode,
  authorizedDrives,
  isScanningDrives = false,
  onRescanDrives,
  onAuthorizeDrive,
  albums,
  loadedVideos = [],
  onClose,
  onPlaySingleMedia,
  onAddPathToAlbum,
}) => {
  const initialRoot = useMemo(() => {
    if (initialDrive) return normalizeDriveRoot(initialDrive);
    if (isDesktopMode && systemDrives.length > 0) {
      return normalizeDriveRoot(systemDrives[0].rootPath);
    }
    if (authorizedDrives.length > 0) {
      return normalizeDriveRoot(authorizedDrives[0]);
    }
    return "C:\\";
  }, [initialDrive, isDesktopMode, systemDrives, authorizedDrives]);

  const [currentPath, setCurrentPath] = useState<string>(initialRoot);
  const [navHistory, setNavHistory] = useState<string[]>([initialRoot]);
  const [navHistoryIdx, setNavHistoryIdx] = useState<number>(0);

  const [entries, setEntries] = useState<BrowserExplorerEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsBrowserAuthLetter, setNeedsBrowserAuthLetter] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  // View settings state (persisted)
  const [viewMode, setViewMode] = useState<ExplorerViewMode>(() => {
    const saved = safeLocalStorage.getItem(LS_VIEW_MODE);
    return saved === "thumbnails" ? "thumbnails" : "list";
  });
  const [showListThumbs, setShowListThumbs] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem(LS_SHOW_LIST_THUMBS);
    return saved !== "false";
  });
  const [listThumbSize, setListThumbSize] = useState<number>(() => {
    const saved = Number(safeLocalStorage.getItem(LS_LIST_THUMB_SIZE));
    return clampNum(saved, 24, 96, 40);
  });
  const [gridThumbSize, setGridThumbSize] = useState<number>(() => {
    const saved = Number(safeLocalStorage.getItem(LS_GRID_THUMB_SIZE));
    return clampNum(saved, 84, 340, 156);
  });
  const [showDetails, setShowDetails] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem(LS_SHOW_DETAILS);
    return saved !== "false";
  });
  const [sortBy, setSortBy] = useState<ExplorerSortBy>(() => {
    const saved = safeLocalStorage.getItem(LS_SORT_BY) as ExplorerSortBy | null;
    if (saved && ["name", "date", "size", "duration", "type"].includes(saved)) return saved;
    return "name";
  });
  const [sortDir, setSortDir] = useState<ExplorerSortDir>(() => {
    const saved = safeLocalStorage.getItem(LS_SORT_DIR);
    return saved === "desc" ? "desc" : "asc";
  });
  const [mediaFilter, setMediaFilter] = useState<ExplorerMediaFilter>("all");
  const [isViewSettingsOpen, setIsViewSettingsOpen] = useState(false);
  const [isAddCurrentFolderOpen, setIsAddCurrentFolderOpen] = useState(false);

  // Full screen & Split Inspector states
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [showInspector, setShowInspector] = useState(true);
  const [selectedEntryPath, setSelectedEntryPath] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Extracted media metadata (thumbnails, durations, dimensions)
  const [mediaMetaMap, setMediaMetaMap] = useState<Record<string, EntryMediaMeta>>({});
  const mediaMetaRef = useRef<Record<string, EntryMediaMeta>>({});
  mediaMetaRef.current = mediaMetaMap;
  const folderEpochRef = useRef<number>(0);
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const priorityKeyRef = useRef<string | null>(null);
  const [thumbGenTick, setThumbGenTick] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const addCurrentFolderRef = useRef<HTMLDivElement | null>(null);
  const { openContextMenu } = useContextMenu();

  const feedbackTimerRef = useRef<number | null>(null);

  // Persist view settings
  useEffect(() => {
    safeLocalStorage.setItem(LS_VIEW_MODE, viewMode);
  }, [viewMode]);
  useEffect(() => {
    safeLocalStorage.setItem(LS_SHOW_LIST_THUMBS, String(showListThumbs));
  }, [showListThumbs]);
  useEffect(() => {
    safeLocalStorage.setItem(LS_LIST_THUMB_SIZE, String(listThumbSize));
  }, [listThumbSize]);
  useEffect(() => {
    safeLocalStorage.setItem(LS_GRID_THUMB_SIZE, String(gridThumbSize));
  }, [gridThumbSize]);
  useEffect(() => {
    safeLocalStorage.setItem(LS_SHOW_DETAILS, String(showDetails));
  }, [showDetails]);
  useEffect(() => {
    safeLocalStorage.setItem(LS_SORT_BY, sortBy);
  }, [sortBy]);
  useEffect(() => {
    safeLocalStorage.setItem(LS_SORT_DIR, sortDir);
  }, [sortDir]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-thumb-zoom-target="true"]')) return;
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (viewMode === "thumbnails") {
        const step = e.deltaY < 0 ? 16 : -16;
        setGridThumbSize((prev) => Math.max(84, Math.min(340, prev + step)));
      } else {
        const step = e.deltaY < 0 ? 6 : -6;
        setListThumbSize((prev) => Math.max(24, Math.min(96, prev + step)));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewMode]);

  const navigateToPath = useCallback(
    (rawTarget: string, pushToHistory: boolean = true) => {
      const target = normalizeDriveRoot(rawTarget);
      setCurrentPath(target);
      setFilterQuery("");
      setSelectedEntryPath(null);
      setIsAddCurrentFolderOpen(false);
      if (pushToHistory) {
        setNavHistory((prev) => {
          const head = prev.slice(0, navHistoryIdx + 1);
          if (head[head.length - 1] === target) return prev;
          const next = [...head, target].slice(-40);
          setNavHistoryIdx(next.length - 1);
          return next;
        });
      }
    },
    [navHistoryIdx],
  );

  const canGoBackHistory = navHistoryIdx > 0;
  const canGoForwardHistory = navHistoryIdx < navHistory.length - 1;

  const handleGoBackHistory = useCallback(() => {
    if (!canGoBackHistory) return;
    const nextIdx = navHistoryIdx - 1;
    setNavHistoryIdx(nextIdx);
    setCurrentPath(navHistory[nextIdx]);
    setFilterQuery("");
    setSelectedEntryPath(null);
  }, [canGoBackHistory, navHistory, navHistoryIdx]);

  const handleGoForwardHistory = useCallback(() => {
    if (!canGoForwardHistory) return;
    const nextIdx = navHistoryIdx + 1;
    setNavHistoryIdx(nextIdx);
    setCurrentPath(navHistory[nextIdx]);
    setFilterQuery("");
    setSelectedEntryPath(null);
  }, [canGoForwardHistory, navHistory, navHistoryIdx]);

  useEffect(() => {
    if (initialDrive) {
      const target = normalizeDriveRoot(initialDrive);
      setCurrentPath(target);
      setNavHistory([target]);
      setNavHistoryIdx(0);
      setFilterQuery("");
      setSelectedEntryPath(null);
    }
  }, [initialDrive]);

  useEffect(() => {
    const onNavigateRequest = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const rawTarget = detail?.path || detail?.drive;
      if (typeof rawTarget === "string" && rawTarget.trim()) {
        navigateToPath(rawTarget.trim(), true);
      }
    };
    window.addEventListener("stitch-open-drive-explorer", onNavigateRequest);
    return () => window.removeEventListener("stitch-open-drive-explorer", onNavigateRequest);
  }, [navigateToPath]);

  const showTempNotice = useCallback((msg: string) => {
    setFeedbackNotice(msg);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackNotice(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Refresh if main player generates a thumbnail
  useEffect(() => {
    const onThumbGen = () => setThumbGenTick((t) => t + 1);
    window.addEventListener("thumb-generated", onThumbGen);
    return () => window.removeEventListener("thumb-generated", onThumbGen);
  }, []);

  // Dismiss Add Current Folder dropdown on click outside
  useEffect(() => {
    if (!isAddCurrentFolderOpen) return;
    const handleDismiss = (e: MouseEvent) => {
      if (
        addCurrentFolderRef.current &&
        !addCurrentFolderRef.current.contains(e.target as Node)
      ) {
        setIsAddCurrentFolderOpen(false);
      }
    };
    window.addEventListener("click", handleDismiss);
    return () => window.removeEventListener("click", handleDismiss);
  }, [isAddCurrentFolderOpen]);

  const loadPathContents = useCallback(
    async (targetPath: string) => {
      folderEpochRef.current += 1;
      setIsLoading(true);
      setErrorMsg(null);
      setNeedsBrowserAuthLetter(null);

      try {
        if (isDesktopMode) {
          const list = await listDirectoryEntries(targetPath);
          setEntries(list);
          return;
        }

        // Browser File System Access API fallback
        const { root, segments } = splitPathSegments(targetPath);
        const driveMatch = root.match(/^([A-Za-z]):/);
        if (!driveMatch) {
          setEntries([]);
          setErrorMsg("Select an authorized drive to browse its folders.");
          return;
        }

        const driveLetter = driveMatch[1].toUpperCase();
        const rootHandle = (await get(`drive_${driveLetter.toLowerCase()}`)) as
          | FileSystemDirectoryHandle
          | undefined;

        if (!rootHandle) {
          setEntries([]);
          setNeedsBrowserAuthLetter(driveLetter);
          setErrorMsg(`Drive ${driveLetter}: is not authorized in this browser yet.`);
          return;
        }

        try {
          if (typeof (rootHandle as any).queryPermission === "function") {
            const perm = await (rootHandle as any).queryPermission({ mode: "read" });
            if (perm !== "granted") {
              setEntries([]);
              setNeedsBrowserAuthLetter(driveLetter);
              setErrorMsg(`Permission expired for Drive ${driveLetter}:.`);
              return;
            }
          }
        } catch {
          // Ignore and try iteration
        }

        let dirHandle: FileSystemDirectoryHandle = rootHandle;
        for (const seg of segments) {
          dirHandle = await dirHandle.getDirectoryHandle(seg);
        }

        const items: BrowserExplorerEntry[] = [];
        for await (const handle of (dirHandle as any).values()) {
          if (handle.kind === "directory") {
            const childPath = targetPath.endsWith("\\")
              ? `${targetPath}${handle.name}`
              : `${targetPath}\\${handle.name}`;
            items.push({
              name: handle.name,
              path: childPath,
              isDir: true,
              size: 0,
              modifiedMs: 0,
              mediaType: "folder",
              browserHandle: handle,
            });
          } else if (handle.kind === "file" && isMedia(handle.name)) {
            const childPath = targetPath.endsWith("\\")
              ? `${targetPath}${handle.name}`
              : `${targetPath}\\${handle.name}`;
            let size = 0;
            let modifiedMs = 0;
            try {
              const f = await (handle as FileSystemFileHandle).getFile();
              size = f.size;
              modifiedMs = f.lastModified;
            } catch {
              // Ignore metadata error
            }
            items.push({
              name: handle.name,
              path: childPath,
              isDir: false,
              size,
              modifiedMs,
              mediaType: isPhoto(handle.name) ? "photo" : "video",
              browserHandle: handle,
            });
          }
        }

        setEntries(items);
      } catch (err: any) {
        const msg =
          typeof err === "string"
            ? err
            : err?.message || "Unable to read directory contents.";
        setErrorMsg(msg);
        setEntries([]);
      } finally {
        setIsLoading(false);
      }
    },
    [isDesktopMode],
  );

  useEffect(() => {
    void loadPathContents(currentPath);
  }, [currentPath, loadPathContents, authorizedDrives]);

  // Index already-loaded album videos for instant duration & thumbnail reuse
  const loadedVideoIndex = useMemo(() => {
    const byPath = new Map<string, VideoFile>();
    const byNameSize = new Map<string, VideoFile>();
    for (const v of loadedVideos) {
      const abs = (v.absolutePath || (v.file as any)?.__tauriPath || (v.file as any)?.absolutePath || "").trim();
      if (abs) {
        byPath.set(normalizeMediaPathForMatch(abs), v);
      }
      if (v.name && v.size) {
        byNameSize.set(`${v.name.toLowerCase()}|${v.size}`, v);
      }
    }
    return { byPath, byNameSize };
  }, [loadedVideos]);

  const getLoadedVideoMatch = useCallback(
    (entry: BrowserExplorerEntry): VideoFile | undefined => {
      if (entry.isDir) return undefined;
      const norm = normalizeMediaPathForMatch(entry.path);
      return (
        loadedVideoIndex.byPath.get(norm) ||
        loadedVideoIndex.byNameSize.get(`${entry.name.toLowerCase()}|${entry.size}`)
      );
    },
    [loadedVideoIndex],
  );

  const getEffectiveMeta = useCallback(
    (entry: BrowserExplorerEntry): EntryMediaMeta | undefined => {
      if (entry.isDir) return undefined;
      const key = buildEntryCacheKey(entry);
      const cached = mediaMetaMap[key];
      const matched = getLoadedVideoMatch(entry);
      const matchedThumb = matched ? thumbnailCache.get(matched.id) : undefined;
      const matchedDuration =
        matched && matched.mediaType !== "photo" && matched.duration > 0
          ? matched.duration
          : undefined;

      if (!cached && !matchedThumb && !matchedDuration) return undefined;
      return {
        thumbUrl: cached?.thumbUrl || matchedThumb,
        durationSec: cached?.durationSec ?? matchedDuration,
        width: cached?.width,
        height: cached?.height,
        status: cached?.status || (matchedThumb ? "ready" : "idle"),
      };
    },
    [mediaMetaMap, getLoadedVideoMatch, thumbGenTick],
  );

  // Extract a thumbnail & metadata for a single explorer entry cleanly
  const extractEntryMetadata = useCallback(
    async (entry: BrowserExplorerEntry, epoch: number): Promise<EntryMediaMeta> => {
      const matched = getLoadedVideoMatch(entry);
      const existingCachedThumb = matched ? thumbnailCache.get(matched.id) : undefined;
      const existingMatchedDur =
        matched && matched.mediaType !== "photo" && matched.duration > 0
          ? matched.duration
          : undefined;

      const isPhotoItem = entry.mediaType === "photo" || isPhoto(entry.name);
      const needThumb = viewMode === "thumbnails" || showListThumbs || entry.path === selectedEntryPath;

      if (existingCachedThumb && (isPhotoItem || existingMatchedDur !== undefined)) {
        return {
          thumbUrl: existingCachedThumb,
          durationSec: existingMatchedDur,
          status: "ready",
        };
      }

      let file: File | null = null;
      try {
        if (!isDesktopMode && entry.browserHandle) {
          file = await (entry.browserHandle as FileSystemFileHandle).getFile();
        } else if (isDesktopMode) {
          file = createNativeFileProxy({
            path: entry.path,
            relativePath: entry.name,
            name: entry.name,
            size: entry.size,
            modifiedMs: entry.modifiedMs,
          });
        } else if (matched?.file) {
          file = matched.file;
        }
      } catch {
        return { durationSec: existingMatchedDur, thumbUrl: existingCachedThumb, status: "error" };
      }

      if (!file || folderEpochRef.current !== epoch) {
        return { durationSec: existingMatchedDur, thumbUrl: existingCachedThumb, status: "error" };
      }

      if (isPhotoItem) {
        if (!needThumb && entry.path !== selectedEntryPath) {
          return { thumbUrl: existingCachedThumb, status: "idle" };
        }
        let mediaUrl = createPlayableMediaUrl(file);
        if (!mediaUrl) return { status: "error" };

        const decodePhoto = (srcUrl: string): Promise<EntryMediaMeta> =>
          new Promise((resolve) => {
            const img = new Image();
            applyMediaCorsForUrl(img, srcUrl);
            let done = false;
            const timer = window.setTimeout(() => {
              if (!done) {
                done = true;
                resolve({ status: "error" });
              }
            }, 9000);

            img.onload = () => {
              if (done) return;
              done = true;
              window.clearTimeout(timer);
              const nw = img.naturalWidth || 0;
              const nh = img.naturalHeight || 0;
              try {
                const maxW = 320;
                const scale = nw > maxW ? maxW / nw : 1;
                const cw = Math.max(1, Math.round(nw * scale));
                const ch = Math.max(1, Math.round(nh * scale));
                const canvas = document.createElement("canvas");
                canvas.width = cw;
                canvas.height = ch;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                  resolve({ width: nw, height: nh, status: "error" });
                  return;
                }
                ctx.drawImage(img, 0, 0, cw, ch);
                const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
                resolve({ thumbUrl: dataUrl, width: nw, height: nh, status: "ready" });
              } catch {
                resolve({ width: nw, height: nh, status: "error" });
              }
            };
            img.onerror = () => {
              if (done) return;
              done = true;
              window.clearTimeout(timer);
              resolve({ status: "error" });
            };
            img.src = srcUrl;
          });

        let result = await decodePhoto(mediaUrl);
        revokePlayableMediaUrl(mediaUrl);

        if (result.status === "error" && !result.thumbUrl && entry.size > 0 && entry.size <= 25 * 1024 * 1024) {
          const blobFallback = await createBlobMediaUrlFallback(file, 25 * 1024 * 1024);
          if (blobFallback && folderEpochRef.current === epoch) {
            result = await decodePhoto(blobFallback);
            revokePlayableMediaUrl(blobFallback);
          }
        }
        return result;
      }

      // Video file: first try ultra-fast header metadata for duration
      let fastDuration = existingMatchedDur;
      if (fastDuration === undefined) {
        try {
          const fastMeta = await getFastVideoMetadata(file);
          if (fastMeta.duration > 0 && Number.isFinite(fastMeta.duration)) {
            fastDuration = fastMeta.duration;
          }
        } catch {
          // Ignore header parse error
        }
      }

      if (folderEpochRef.current !== epoch) {
        return { durationSec: fastDuration, thumbUrl: existingCachedThumb, status: "idle" };
      }

      if (!needThumb && fastDuration !== undefined) {
        return { durationSec: fastDuration, thumbUrl: existingCachedThumb, status: "ready" };
      }

      const decodeVideoUrl = (srcUrl: string): Promise<EntryMediaMeta> =>
        new Promise((resolve) => {
          const video = document.createElement("video");
          video.muted = true;
          video.playsInline = true;
          video.preload = "metadata";
          applyMediaCorsForUrl(video, srcUrl);

          let done = false;
          let resolvedDuration = fastDuration;
          let vw = 0;
          let vh = 0;

          const finish = (meta: EntryMediaMeta) => {
            if (done) return;
            done = true;
            window.clearTimeout(timer);
            try {
              video.pause();
              video.removeAttribute("src");
              video.load();
            } catch {}
            resolve(meta);
          };

          const timer = window.setTimeout(() => {
            finish({
              durationSec: resolvedDuration,
              thumbUrl: existingCachedThumb,
              width: vw || undefined,
              height: vh || undefined,
              status: resolvedDuration !== undefined ? "ready" : "error",
            });
          }, 9500);

          const captureFrame = () => {
            vw = video.videoWidth || 0;
            vh = video.videoHeight || 0;
            if (vw === 0 || vh === 0) {
              finish({
                durationSec: resolvedDuration,
                thumbUrl: existingCachedThumb,
                status: resolvedDuration !== undefined ? "ready" : "error",
              });
              return;
            }
            try {
              const maxW = 320;
              const scale = vw > maxW ? maxW / vw : 1;
              const cw = Math.max(1, Math.round(vw * scale));
              const ch = Math.max(1, Math.round(vh * scale));
              const canvas = document.createElement("canvas");
              canvas.width = cw;
              canvas.height = ch;
              const ctx = canvas.getContext("2d");
              if (!ctx) {
                finish({ durationSec: resolvedDuration, width: vw, height: vh, status: "error" });
                return;
              }
              ctx.drawImage(video, 0, 0, cw, ch);
              const dataUrl = canvas.toDataURL("image/jpeg", 0.76);
              finish({
                thumbUrl: dataUrl,
                durationSec: resolvedDuration,
                width: vw,
                height: vh,
                status: "ready",
              });
            } catch {
              finish({
                durationSec: resolvedDuration,
                thumbUrl: existingCachedThumb,
                width: vw,
                height: vh,
                status: "error",
              });
            }
          };

          video.onloadedmetadata = () => {
            if (done) return;
            if (Number.isFinite(video.duration) && video.duration > 0) {
              resolvedDuration = video.duration;
            }
            vw = video.videoWidth || 0;
            vh = video.videoHeight || 0;

            if (!needThumb && existingCachedThumb) {
              finish({
                thumbUrl: existingCachedThumb,
                durationSec: resolvedDuration,
                width: vw || undefined,
                height: vh || undefined,
                status: "ready",
              });
              return;
            }

            if (needThumb) {
              const targetSeek =
                resolvedDuration && resolvedDuration > 0
                  ? Math.min(1.5, Math.max(0.1, resolvedDuration * 0.12))
                  : 0.25;
              try {
                video.currentTime = targetSeek;
              } catch {
                captureFrame();
              }
            } else {
              finish({
                durationSec: resolvedDuration,
                width: vw || undefined,
                height: vh || undefined,
                status: "ready",
              });
            }
          };

          video.onseeked = () => {
            if (!done) captureFrame();
          };

          video.onerror = () => {
            finish({
              durationSec: resolvedDuration,
              thumbUrl: existingCachedThumb,
              status: resolvedDuration !== undefined ? "ready" : "error",
            });
          };

          video.src = srcUrl;
        });

      const mediaUrl = createPlayableMediaUrl(file);
      if (!mediaUrl) {
        return {
          durationSec: fastDuration,
          thumbUrl: existingCachedThumb,
          status: fastDuration !== undefined ? "ready" : "error",
        };
      }

      const res = await decodeVideoUrl(mediaUrl);
      revokePlayableMediaUrl(mediaUrl);
      return res;
    },
    [getLoadedVideoMatch, isDesktopMode, viewMode, showListThumbs, selectedEntryPath],
  );

  // Prioritize background extraction for media items in current folder
  useEffect(() => {
    const mediaEntries = entries.filter((e) => !e.isDir);
    if (mediaEntries.length === 0) return;

    const epoch = folderEpochRef.current;
    let cancelled = false;

    const wantThumbNow = viewMode === "thumbnails" || showListThumbs;

    // Prioritize selected item first, then videos (to fill durations), then photos
    const ordered = [...mediaEntries].sort((a, b) => {
      const ka = buildEntryCacheKey(a);
      const kb = buildEntryCacheKey(b);
      if (ka === priorityKeyRef.current) return -1;
      if (kb === priorityKeyRef.current) return 1;
      if (a.path === selectedEntryPath) return -1;
      if (b.path === selectedEntryPath) return 1;
      return 0;
    });

    const queue = ordered.filter((entry) => {
      const key = buildEntryCacheKey(entry);
      if (inFlightKeysRef.current.has(key)) return false;
      const existing = mediaMetaRef.current[key];
      const isPhotoItem = entry.mediaType === "photo" || isPhoto(entry.name);
      if (existing) {
        if (existing.status === "error") return false;
        if (wantThumbNow && !existing.thumbUrl) return true;
        if (!isPhotoItem && existing.durationSec === undefined) return true;
        return false;
      }
      // If user doesn't want thumbnails at all, we still want video durations!
      return wantThumbNow || !isPhotoItem;
    }).slice(0, 400);

    if (queue.length === 0) return;

    let cursor = 0;
    const workerCount = 2;

    const runWorker = async () => {
      while (!cancelled && folderEpochRef.current === epoch) {
        const idx = cursor++;
        if (idx >= queue.length) break;
        const entry = queue[idx];
        const key = buildEntryCacheKey(entry);
        if (inFlightKeysRef.current.has(key)) continue;

        inFlightKeysRef.current.add(key);
        setMediaMetaMap((prev) => ({
          ...prev,
          [key]: { ...(prev[key] || {}), status: "loading" },
        }));

        try {
          const meta = await extractEntryMetadata(entry, epoch);
          if (!cancelled && folderEpochRef.current === epoch) {
            setMediaMetaMap((prev) => ({
              ...prev,
              [key]: {
                thumbUrl: meta.thumbUrl ?? prev[key]?.thumbUrl,
                durationSec: meta.durationSec ?? prev[key]?.durationSec,
                width: meta.width ?? prev[key]?.width,
                height: meta.height ?? prev[key]?.height,
                status: meta.status,
              },
            }));
          }
        } finally {
          inFlightKeysRef.current.delete(key);
        }

        // Yield briefly to keep UI scrolling silky smooth
        await new Promise((r) => setTimeout(r, 12));
      }
    };

    for (let i = 0; i < Math.min(workerCount, queue.length); i++) {
      void runWorker();
    }

    return () => {
      cancelled = true;
    };
  }, [entries, viewMode, showListThumbs, selectedEntryPath, extractEntryMetadata]);

  const browserDriveList = useMemo(() => {
    const letters = new Set<string>(["C", "D", "E"]);
    authorizedDrives.forEach((d) => letters.add(d.toUpperCase()));
    albums.forEach((a) =>
      (a.directories || []).forEach((dir) => {
        const m = dir.trim().match(/^([A-Za-z]):/);
        if (m) letters.add(m[1].toUpperCase());
      }),
    );
    return Array.from(letters).sort();
  }, [authorizedDrives, albums]);

  // Also load saved IDB drive_* keys in browser mode
  const [idbDriveLetters, setIdbDriveLetters] = useState<string[]>([]);
  useEffect(() => {
    if (isDesktopMode) return;
    keys()
      .then((ks) => {
        const list = ks
          .filter((k): k is string => typeof k === "string" && k.startsWith("drive_"))
          .map((k) => k.slice(6).toUpperCase());
        setIdbDriveLetters(list);
      })
      .catch(() => {});
  }, [isDesktopMode, authorizedDrives]);

  const effectiveBrowserDrives = useMemo(() => {
    const merged = new Set([...browserDriveList, ...idbDriveLetters]);
    return Array.from(merged).sort();
  }, [browserDriveList, idbDriveLetters]);

  const { root, segments } = useMemo(
    () => splitPathSegments(currentPath),
    [currentPath],
  );

  const canGoUp = segments.length > 0;
  const handleGoUp = useCallback(() => {
    if (!canGoUp) return;
    const parentSegments = segments.slice(0, -1);
    const parentPath =
      parentSegments.length === 0 ? root : `${root}${parentSegments.join("\\")}`;
    navigateToPath(parentPath, true);
  }, [canGoUp, segments, root, navigateToPath]);

  // Summary counts for current directory
  const dirCounts = useMemo(() => {
    let folders = 0;
    let videos = 0;
    let photos = 0;
    let totalBytes = 0;
    let totalDurationSec = 0;

    for (const e of entries) {
      if (e.isDir) {
        folders++;
      } else {
        totalBytes += e.size || 0;
        if (e.mediaType === "photo" || isPhoto(e.name)) {
          photos++;
        } else {
          videos++;
          const meta = getEffectiveMeta(e);
          if (meta?.durationSec) totalDurationSec += meta.durationSec;
        }
      }
    }
    return {
      all: entries.length,
      folders,
      videos,
      photos,
      totalBytes,
      totalDurationSec,
    };
  }, [entries, getEffectiveMeta]);

  const filteredAndSortedEntries = useMemo(() => {
    const tokens = filterQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const filtered = entries.filter((e) => {
      if (mediaFilter === "folders" && !e.isDir) return false;
      if (mediaFilter === "videos" && (e.isDir || e.mediaType === "photo" || isPhoto(e.name))) {
        return false;
      }
      if (mediaFilter === "photos" && (e.isDir || !(e.mediaType === "photo" || isPhoto(e.name)))) {
        return false;
      }
      if (tokens.length > 0) {
        const lower = e.name.toLowerCase();
        if (!tokens.every((t) => lower.includes(t))) return false;
      }
      return true;
    });

    const dirFactor = sortDir === "asc" ? 1 : -1;
    const sorted = [...filtered].sort((a, b) => {
      // Keep folders above files in standard explorer modes (except pure size/date/duration when desired? Actually keeping folders first is cleanest & predictable!)
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;

      if (sortBy === "size") {
        const diff = (a.size || 0) - (b.size || 0);
        if (diff !== 0) return diff * dirFactor;
      } else if (sortBy === "date") {
        const diff = (a.modifiedMs || 0) - (b.modifiedMs || 0);
        if (diff !== 0) return diff * dirFactor;
      } else if (sortBy === "duration") {
        const da = getEffectiveMeta(a)?.durationSec ?? -1;
        const db = getEffectiveMeta(b)?.durationSec ?? -1;
        if (da !== db) return (da - db) * dirFactor;
      } else if (sortBy === "type") {
        const ta = a.isDir ? "0" : a.mediaType === "photo" ? "1" : "2";
        const tb = b.isDir ? "0" : b.mediaType === "photo" ? "1" : "2";
        if (ta !== tb) return ta.localeCompare(tb) * dirFactor;
      }

      return (
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }) * dirFactor
      );
    });

    return sorted;
  }, [entries, filterQuery, mediaFilter, sortBy, sortDir, getEffectiveMeta]);

  const currentDriveLetter = useMemo(() => {
    const m = currentPath.match(/^([A-Za-z]):/);
    return m ? m[1].toUpperCase() : "";
  }, [currentPath]);

  const selectedEntry = useMemo(
    () =>
      selectedEntryPath
        ? filteredAndSortedEntries.find((e) => e.path === selectedEntryPath) ||
          entries.find((e) => e.path === selectedEntryPath) ||
          null
        : null,
    [selectedEntryPath, filteredAndSortedEntries, entries],
  );

  // Manage live Quick Preview URL in Full Screen Inspector
  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;

    if (!isFullScreen || !showInspector || !selectedEntry || selectedEntry.isDir) {
      setPreviewUrl(null);
      return;
    }

    priorityKeyRef.current = buildEntryCacheKey(selectedEntry);

    const buildPreview = async () => {
      try {
        let file: File | null = null;
        if (!isDesktopMode && selectedEntry.browserHandle) {
          file = await (selectedEntry.browserHandle as FileSystemFileHandle).getFile();
        } else if (isDesktopMode) {
          file = createNativeFileProxy({
            path: selectedEntry.path,
            relativePath: selectedEntry.name,
            name: selectedEntry.name,
            size: selectedEntry.size,
            modifiedMs: selectedEntry.modifiedMs,
          });
        } else {
          const matched = getLoadedVideoMatch(selectedEntry);
          if (matched?.file) file = matched.file;
        }
        if (cancelled || !file) return;
        const url = createPlayableMediaUrl(file);
        if (!cancelled) {
          activeUrl = url;
          setPreviewUrl(url);
        } else {
          revokePlayableMediaUrl(url);
        }
      } catch {
        if (!cancelled) setPreviewUrl(null);
      }
    };

    void buildPreview();

    return () => {
      cancelled = true;
      if (activeUrl) revokePlayableMediaUrl(activeUrl);
    };
  }, [isFullScreen, showInspector, selectedEntry, isDesktopMode, getLoadedVideoMatch]);

  const playMediaEntry = useCallback(
    (entry: BrowserExplorerEntry) => {
      if (entry.isDir) {
        navigateToPath(entry.path, true);
        return;
      }
      const mediaType: "photo" | "video" =
        entry.mediaType === "photo" || isPhoto(entry.name) ? "photo" : "video";

      onPlaySingleMedia({
        name: entry.name,
        path: entry.path,
        size: entry.size,
        modifiedMs: entry.modifiedMs,
        mediaType,
        browserFileHandle:
          !isDesktopMode && entry.browserHandle
            ? (entry.browserHandle as FileSystemFileHandle)
            : undefined,
      });
    },
    [isDesktopMode, navigateToPath, onPlaySingleMedia],
  );

  const handleEntryClick = (entry: BrowserExplorerEntry) => {
    if (entry.isDir) {
      navigateToPath(entry.path, true);
      return;
    }
    if (isFullScreen) {
      // In Full Screen, single-click selects for live Quick Preview & Inspector; double-click or Play button plays in Main Player
      setSelectedEntryPath(entry.path);
      return;
    }
    playMediaEntry(entry);
  };

  const handleEntryContextMenu = (
    e: React.MouseEvent,
    entry: BrowserExplorerEntry,
    flagOffsetSec?: number,
  ) => {
    const cleanPath = normalizeContextPathForDisplay(entry.path);
    if (entry.isDir) {
      openContextMenu(e, {
        type: "folder",
        path: cleanPath,
        name: entry.name,
        sourceView: "left-drive-explorer",
        browserFolderHandle:
          !isDesktopMode && entry.browserHandle
            ? (entry.browserHandle as FileSystemDirectoryHandle)
            : undefined,
        onOpenBrowse: () => navigateToPath(entry.path, true),
        onRefreshTarget: () => loadPathContents(currentPath),
        onAfterRename: (oldPath, newPath, newName) => {
          setEntries((prev) =>
            prev.map((item) =>
              item.path === oldPath
                ? { ...item, path: newPath, name: newName }
                : item,
            ),
          );
          if (selectedEntryPath === oldPath) {
            setSelectedEntryPath(newPath);
          }
        },
        onAfterDelete: (deletedPath) => {
          setEntries((prev) => prev.filter((item) => item.path !== deletedPath));
          if (selectedEntryPath === deletedPath) {
            setSelectedEntryPath(null);
          }
        },
      });
      return;
    }

    const loadedMatch = getLoadedVideoMatch(entry);
    const meta = getEffectiveMeta(entry);
    const isPic = entry.mediaType === "photo" || isPhoto(entry.name);
    const resolvedVideo: VideoFile | undefined =
      loadedMatch ||
      (isDesktopMode
        ? ({
            id: `explorer_${entry.path}`,
            name: entry.name,
            size: entry.size,
            startTime: entry.modifiedMs || Date.now(),
            duration: meta?.durationSec || 0,
            width: meta?.width,
            height: meta?.height,
            lastModified: entry.modifiedMs || Date.now(),
            absolutePath: cleanPath,
            file: createNativeFileProxy({
              path: cleanPath,
              relativePath: cleanPath,
              name: entry.name,
              size: entry.size,
              modifiedMs: entry.modifiedMs,
            }),
          } as VideoFile)
        : undefined);

    openContextMenu(e, {
      type: "file",
      path: cleanPath,
      name: entry.name,
      mediaType: isPic ? "photo" : "video",
      video: resolvedVideo,
      flagOffsetSec,
      browserFileHandle:
        !isDesktopMode && entry.browserHandle
          ? (entry.browserHandle as FileSystemFileHandle)
          : undefined,
      sourceView: "left-drive-explorer",
      onPlayPrimary: () => playMediaEntry(entry),
      onRefreshTarget: () => loadPathContents(currentPath),
      onAfterRename: (oldPath, newPath, newName) => {
        setEntries((prev) =>
          prev.map((item) =>
            item.path === oldPath
              ? { ...item, path: newPath, name: newName }
              : item,
          ),
        );
        if (selectedEntryPath === oldPath) {
          setSelectedEntryPath(newPath);
        }
      },
      onAfterDelete: (deletedPath) => {
        setEntries((prev) => prev.filter((item) => item.path !== deletedPath));
        if (selectedEntryPath === deletedPath) {
          setSelectedEntryPath(null);
        }
      },
    });
  };

  const isPathAlreadyInAlbum = useCallback(
    (album: Album, entryPath: string) => {
      const targetNorm = normalizeMediaPathForMatch(entryPath);
      return (album.directories || []).some(
        (d) => normalizeMediaPathForMatch(d) === targetNorm,
      );
    },
    [],
  );

  // Step selection sequentially (used by Inspector Next/Prev and Keyboard shortcuts)
  const stepSelection = useCallback(
    (delta: number) => {
      if (filteredAndSortedEntries.length === 0) return;
      const curIdx = selectedEntryPath
        ? filteredAndSortedEntries.findIndex((e) => e.path === selectedEntryPath)
        : -1;
      const nextIdx =
        curIdx < 0
          ? delta > 0
            ? 0
            : filteredAndSortedEntries.length - 1
          : Math.min(
              filteredAndSortedEntries.length - 1,
              Math.max(0, curIdx + delta),
            );
      const nextEntry = filteredAndSortedEntries[nextIdx];
      if (nextEntry) {
        setSelectedEntryPath(nextEntry.path);
        const el = scrollContainerRef.current?.querySelector(
          `[data-explorer-path="${CSS.escape(nextEntry.path)}"]`,
        ) as HTMLElement | null;
        el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    },
    [filteredAndSortedEntries, selectedEntryPath],
  );

  // Full screen keyboard shortcuts
  useEffect(() => {
    if (!isFullScreen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (isAddCurrentFolderOpen) {
          setIsAddCurrentFolderOpen(false);
          return;
        }
        if (isFullScreen) {
          setIsFullScreen(false);
          return;
        }
      }

      if (!isFullScreen || isTyping) return;

      if (e.key === "Backspace") {
        e.preventDefault();
        handleGoUp();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        stepSelection(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        stepSelection(-1);
      } else if (e.key === "ArrowRight" && viewMode === "thumbnails") {
        e.preventDefault();
        stepSelection(1);
      } else if (e.key === "ArrowLeft" && viewMode === "thumbnails") {
        e.preventDefault();
        stepSelection(-1);
      } else if (e.key === "Enter" && selectedEntry) {
        e.preventDefault();
        playMediaEntry(selectedEntry);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isFullScreen,
    isAddCurrentFolderOpen,
    handleGoUp,
    stepSelection,
    viewMode,
    selectedEntry,
    playMediaEntry,
  ]);

  const selectedMeta = selectedEntry ? getEffectiveMeta(selectedEntry) : undefined;
  const selectedIsPhoto = selectedEntry
    ? selectedEntry.mediaType === "photo" || isPhoto(selectedEntry.name)
    : false;

  const explorerBody = (
    <div
      className={
        isFullScreen
          ? "fixed inset-0 z-[185] bg-zinc-950/98 backdrop-blur-md flex flex-col select-none text-zinc-100"
          : "flex flex-col flex-1 min-h-0 bg-zinc-950 select-none relative"
      }
    >
      {/* Top Explorer Navigation Header */}
      <div
        className={`border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-2 shrink-0 ${
          isFullScreen ? "px-5 py-3" : "px-2.5 py-2"
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (isFullScreen) {
                setIsFullScreen(false);
              } else {
                onClose();
              }
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 cursor-pointer active:scale-95 transition-all shrink-0"
            title={
              isFullScreen
                ? "Exit Full Screen back to Left Panel"
                : "Return to Calendar & Timeline sidebar"
            }
          >
            {isFullScreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Exit Full Screen</span>
              </>
            ) : (
              <>
                <ArrowLeft className="w-3.5 h-3.5 text-blue-400" />
                <span>Back</span>
              </>
            )}
          </button>

          {isFullScreen && (
            <button
              type="button"
              onClick={() => {
                setIsFullScreen(false);
                onClose();
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-mono border border-zinc-800 cursor-pointer shrink-0"
              title="Close Drive Explorer and return to Calendar sidebar"
            >
              <X className="w-3.5 h-3.5 text-zinc-400" />
              <span>Close Explorer</span>
            </button>
          )}

          <div
            className={`font-mono font-bold text-zinc-200 uppercase tracking-wider truncate ml-1 ${
              isFullScreen ? "text-sm" : "text-[11px]"
            }`}
          >
            Drive Explorer
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Quick List / Thumbnail View Toggle */}
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`p-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-[10px] font-mono ${
                viewMode === "list"
                  ? "bg-blue-600 text-white font-bold shadow-xs"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="List View (with optional thumbnails beside file names)"
            >
              <List className="w-3.5 h-3.5" />
              {isFullScreen && <span className="px-0.5">List</span>}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("thumbnails")}
              className={`p-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-[10px] font-mono ${
                viewMode === "thumbnails"
                  ? "bg-blue-600 text-white font-bold shadow-xs"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="Thumbnail Grid View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              {isFullScreen && <span className="px-0.5">Thumbnails</span>}
            </button>
          </div>

          {/* View Settings Drawer Toggle */}
          <button
            type="button"
            onClick={() => setIsViewSettingsOpen((v) => !v)}
            className={`flex items-center gap-1 p-1.5 rounded-lg text-[10px] font-mono border cursor-pointer active:scale-95 transition-colors shrink-0 ${
              isViewSettingsOpen
                ? "bg-blue-600/25 border-blue-500 text-blue-300 font-bold"
                : "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white"
            }`}
            title="View Settings (Thumbnail sizes, list thumbnails, details)"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {isFullScreen && <span>View Settings</span>}
          </button>

          {/* Re-Scan */}
          <button
            type="button"
            onClick={() => {
              if (isDesktopMode && onRescanDrives) {
                onRescanDrives();
              }
              void loadPathContents(currentPath);
            }}
            disabled={isLoading || isScanningDrives}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[10px] font-mono border border-zinc-700 cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
            title={isDesktopMode ? "Re-scan Windows drives & refresh folder" : "Refresh folder"}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-emerald-400 ${isLoading || isScanningDrives ? "animate-spin" : ""}`}
            />
            {isFullScreen && <span>Re-Scan</span>}
          </button>

          {/* Toggle Preview Inspector in Full Screen */}
          {isFullScreen && (
            <button
              type="button"
              onClick={() => setShowInspector((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer shrink-0 ${
                showInspector
                  ? "bg-amber-500/20 border-amber-500/60 text-amber-300"
                  : "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300"
              }`}
              title={showInspector ? "Hide Quick Preview & Inspector pane" : "Show Quick Preview & Inspector pane"}
            >
              {showInspector ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
              <span>Inspector</span>
            </button>
          )}

          {/* Full Screen Button */}
          <button
            type="button"
            onClick={() => setIsFullScreen((v) => !v)}
            className={`flex items-center gap-1 p-1.5 rounded-lg text-[10px] font-mono border cursor-pointer active:scale-95 transition-all shrink-0 ${
              isFullScreen
                ? "bg-blue-600 border-blue-400 text-white font-bold shadow-md"
                : "bg-zinc-800 hover:bg-blue-600/80 border-zinc-700 hover:border-blue-400 text-zinc-200 hover:text-white"
            }`}
            title={isFullScreen ? "Exit Full Screen (Esc)" : "Open Drive Explorer in Full Screen"}
          >
            {isFullScreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible View Settings Drawer (also contains sliders for Thumbnail & List Thumbnail sizes) */}
      {isViewSettingsOpen && (
        <div
          className={`border-b border-zinc-800 bg-zinc-900/85 shrink-0 space-y-2.5 ${
            isFullScreen ? "px-5 py-3" : "px-3 py-2.5"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono font-bold text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Explorer View Settings
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer flex items-center gap-1 ${
                  viewMode === "list"
                    ? "bg-blue-600 border-blue-400 text-white font-bold"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                }`}
              >
                <List className="w-3 h-3" />
                <span>List View</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("thumbnails")}
                className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer flex items-center gap-1 ${
                  viewMode === "thumbnails"
                    ? "bg-blue-600 border-blue-400 text-white font-bold"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                }`}
              >
                <LayoutGrid className="w-3 h-3" />
                <span>Thumbnail View</span>
              </button>
            </div>
          </div>

          <div
            className={`grid gap-2.5 ${
              isFullScreen ? "grid-cols-1 md:grid-cols-3" : "grid-cols-1"
            }`}
          >
            {/* Thumbnail Grid Size Slider */}
            <div className="bg-zinc-950/90 border border-zinc-800 rounded-lg px-2.5 py-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-zinc-300 font-semibold">Thumbnail View Size</span>
                <span className="text-blue-400 font-bold">{gridThumbSize}px</span>
              </div>
              <input
                type="range"
                min={84}
                max={340}
                step={4}
                value={gridThumbSize}
                onChange={(e) => {
                  setGridThumbSize(Number(e.target.value));
                  if (viewMode !== "thumbnails") setViewMode("thumbnails");
                }}
                className="w-full accent-blue-500 cursor-pointer"
              />
            </div>

            {/* List View Thumbnails Toggle & Size Slider */}
            <div className="bg-zinc-950/90 border border-zinc-800 rounded-lg px-2.5 py-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono gap-2">
                <label className="flex items-center gap-1.5 text-zinc-300 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showListThumbs}
                    onChange={(e) => setShowListThumbs(e.target.checked)}
                    className="accent-blue-500 cursor-pointer rounded"
                  />
                  <span>List View Thumbnails</span>
                </label>
                <span className="text-emerald-400 font-bold">
                  {showListThumbs ? `${listThumbSize}px` : "Off"}
                </span>
              </div>
              <input
                type="range"
                min={24}
                max={96}
                step={2}
                value={listThumbSize}
                disabled={!showListThumbs}
                onChange={(e) => {
                  setListThumbSize(Number(e.target.value));
                  if (!showListThumbs) setShowListThumbs(true);
                }}
                className="w-full accent-emerald-500 cursor-pointer disabled:opacity-40"
              />
            </div>

            {/* File Details Toggle */}
            <div className="bg-zinc-950/90 border border-zinc-800 rounded-lg px-2.5 py-2 flex flex-col justify-center gap-1">
              <label className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-200 cursor-pointer">
                <span className="font-semibold">Show File Details (Duration, Size, Date)</span>
                <input
                  type="checkbox"
                  checked={showDetails}
                  onChange={(e) => setShowDetails(e.target.checked)}
                  className="accent-blue-500 cursor-pointer rounded"
                />
              </label>
              <span className="text-[10px] font-mono text-zinc-500">
                Displays video duration badges alongside file sizes &amp; dates
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Drive Switcher Row */}
      <div
        className={`border-b border-zinc-800/80 bg-zinc-950 flex flex-wrap items-center gap-1 shrink-0 ${
          isFullScreen ? "px-5 py-2.5" : "px-2.5 py-2"
        }`}
      >
        {isDesktopMode ? (
          systemDrives.length === 0 ? (
            <span className="text-[11px] font-mono text-zinc-500 px-1">
              Scanning drives...
            </span>
          ) : (
            systemDrives.map((drv) => {
              const isSelected = drv.letter.toUpperCase() === currentDriveLetter;
              return (
                <button
                  key={drv.letter}
                  type="button"
                  onClick={() => navigateToPath(drv.rootPath, true)}
                  onContextMenu={(e) =>
                    openContextMenu(e, {
                      type: "drive",
                      path: drv.rootPath,
                      name: drv.label
                        ? `${drv.letter}: (${drv.label})`
                        : `${drv.letter}:`,
                      label: drv.label,
                      driveInfo: drv,
                      sourceView: "left-drive-explorer-switcher",
                      onOpenBrowse: () => navigateToPath(drv.rootPath, true),
                      onRefreshTarget: onRescanDrives,
                    })
                  }
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer active:scale-95 ${
                    isSelected
                      ? "bg-blue-600 border-blue-400 text-white font-bold shadow-sm"
                      : drv.isRemovable
                        ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-300 hover:bg-emerald-900/50"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-white"
                  }`}
                  title={`${drv.rootPath}${drv.label ? ` (${drv.label})` : ""} • ${drv.driveType}`}
                >
                  {drv.isRemovable ? (
                    <Usb className="w-3 h-3 text-emerald-300 shrink-0" />
                  ) : (
                    <HardDrive className="w-3 h-3 shrink-0" />
                  )}
                  <span>{drv.letter}:</span>
                  {drv.label && (
                    <span
                      className={`text-[10px] opacity-80 truncate ${
                        isFullScreen ? "max-w-[140px]" : "max-w-[70px]"
                      }`}
                    >
                      {drv.label}
                    </span>
                  )}
                </button>
              );
            })
          )
        ) : (
          effectiveBrowserDrives.map((letter) => {
            const isSelected = letter === currentDriveLetter;
            const isAuth = authorizedDrives.some((d) => d.toUpperCase() === letter);
            return (
              <button
                key={letter}
                type="button"
                onClick={() => navigateToPath(letter, true)}
                onContextMenu={(e) =>
                  openContextMenu(e, {
                    type: "drive",
                    path: `${letter}:\\`,
                    name: `Drive ${letter}:`,
                    sourceView: "left-drive-explorer-switcher",
                    onOpenBrowse: () => navigateToPath(letter, true),
                  })
                }
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer active:scale-95 ${
                  isSelected
                    ? "bg-blue-600 border-blue-400 text-white font-bold"
                    : isAuth
                      ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-300 hover:bg-emerald-900/50"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800"
                }`}
              >
                <HardDrive className="w-3 h-3 shrink-0" />
                <span>{letter}:</span>
              </button>
            );
          })
        )}
      </div>

      {/* Path Breadcrumb, History Navigation, & Add Current Folder to Album */}
      <div
        className={`border-b border-zinc-800/70 bg-zinc-900/50 flex items-center gap-1.5 shrink-0 min-w-0 ${
          isFullScreen ? "px-5 py-2" : "px-2.5 py-1.5"
        }`}
      >
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleGoBackHistory}
            disabled={!canGoBackHistory}
            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer border border-zinc-700"
            title="Back to previous folder"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleGoForwardHistory}
            disabled={!canGoForwardHistory}
            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer border border-zinc-700"
            title="Forward folder"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleGoUp}
            disabled={!canGoUp}
            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer border border-zinc-700"
            title="Go to parent folder (Backspace)"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar text-[11px] font-mono text-zinc-300 flex-1 min-w-0 bg-zinc-950/60 border border-zinc-800/70 rounded-md px-1.5 py-0.5">
          <button
            type="button"
            onClick={() => navigateToPath(root, true)}
            className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-blue-400 font-bold cursor-pointer shrink-0"
          >
            {root}
          </button>
          {segments.map((seg, idx) => {
            const partial = `${root}${segments.slice(0, idx + 1).join("\\")}`;
            const isLast = idx === segments.length - 1;
            return (
              <React.Fragment key={partial}>
                <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (!isLast) navigateToPath(partial, true);
                  }}
                  className={`px-1 py-0.5 rounded truncate shrink-0 ${
                    isFullScreen ? "max-w-[240px]" : "max-w-[120px]"
                  } ${
                    isLast
                      ? "text-white font-semibold"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                  }`}
                  title={partial}
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {/* Add Current Folder to Album dropdown */}
        <div className="relative shrink-0" ref={addCurrentFolderRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsAddCurrentFolderOpen((v) => !v);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-semibold cursor-pointer"
            title={`Add current folder (${currentPath}) to an album`}
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0" />
            {isFullScreen && <span>Add Folder to Album</span>}
          </button>

          {isAddCurrentFolderOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-1 w-60 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-[195] text-xs font-mono"
            >
              <div className="px-3 py-1 border-b border-zinc-800 text-[10px] text-zinc-400 truncate">
                Add folder: {currentPath}
              </div>
              {albums.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-zinc-500">
                  No albums created yet.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto py-1">
                  {albums.map((alb) => {
                    const alreadyAdded = isPathAlreadyInAlbum(alb, currentPath);
                    return (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => {
                          onAddPathToAlbum(alb.id, currentPath);
                          showTempNotice(`Added folder to "${alb.name}"`);
                          setIsAddCurrentFolderOpen(false);
                        }}
                        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-blue-600/30 text-left cursor-pointer text-zinc-200"
                      >
                        <span className="truncate">{alb.name}</span>
                        {alreadyAdded && (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Filter Search, Type Tabs, Sort Controls, & Inline Size Slider (in Full Screen) */}
      <div
        className={`border-b border-zinc-800/60 bg-zinc-950 shrink-0 flex flex-wrap items-center gap-2 ${
          isFullScreen ? "px-5 py-2.5" : "px-2.5 py-1.5"
        }`}
      >
        {/* Filter box */}
        <div
          className={`relative flex items-center ${
            isFullScreen ? "w-64 md:w-80" : "flex-1 min-w-[120px]"
          }`}
        >
          <Search className="w-3 h-3 text-zinc-500 absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter folders & media..."
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-6 pr-6 py-1 text-xs font-mono text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-blue-500"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              className="absolute right-1.5 text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Type Filter Chips */}
        <div className="flex items-center gap-1 bg-zinc-900/90 border border-zinc-800 rounded-lg p-0.5 text-[10px] font-mono shrink-0">
          {(
            [
              { id: "all", label: "All", count: dirCounts.all },
              { id: "folders", label: "Folders", count: dirCounts.folders },
              { id: "videos", label: "Videos", count: dirCounts.videos },
              { id: "photos", label: "Photos", count: dirCounts.photos },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMediaFilter(t.id)}
              className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer flex items-center gap-1 ${
                mediaFilter === t.id
                  ? "bg-zinc-800 text-white font-bold"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span>{t.label}</span>
              {isFullScreen && (
                <span className="text-[9px] text-zinc-500">{t.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* Sort selector + Direction */}
        <div className="flex items-center gap-1 shrink-0">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ExplorerSortBy)}
            className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[10px] font-mono text-zinc-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            title="Sort items by"
          >
            <option value="name">Sort: Name</option>
            <option value="date">Sort: Date</option>
            <option value="size">Sort: Size</option>
            <option value="duration">Sort: Duration</option>
            <option value="type">Sort: Type</option>
          </select>
          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
            className="p-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
            title={sortDir === "asc" ? "Ascending (click for Descending)" : "Descending (click for Ascending)"}
          >
            {sortDir === "asc" ? (
              <ArrowUpNarrowWide className="w-3.5 h-3.5 text-blue-400" />
            ) : (
              <ArrowDownWideNarrow className="w-3.5 h-3.5 text-amber-400" />
            )}
          </button>
        </div>

        {/* Inline Live Size Slider in Full Screen */}
        {isFullScreen && (
          <div className="ml-auto flex items-center gap-2 bg-zinc-900/90 border border-zinc-800 rounded-lg px-3 py-1 text-[11px] font-mono">
            {viewMode === "thumbnails" ? (
              <>
                <span className="text-zinc-400">Thumb Size</span>
                <input
                  type="range"
                  min={84}
                  max={340}
                  step={4}
                  value={gridThumbSize}
                  onChange={(e) => setGridThumbSize(Number(e.target.value))}
                  className="w-28 accent-blue-500 cursor-pointer"
                />
                <span className="text-blue-400 font-bold w-10 text-right">
                  {gridThumbSize}px
                </span>
              </>
            ) : (
              <>
                <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showListThumbs}
                    onChange={(e) => setShowListThumbs(e.target.checked)}
                    className="accent-emerald-500 cursor-pointer"
                  />
                  <span>List Thumbs</span>
                </label>
                <input
                  type="range"
                  min={24}
                  max={96}
                  step={2}
                  value={listThumbSize}
                  disabled={!showListThumbs}
                  onChange={(e) => {
                    setListThumbSize(Number(e.target.value));
                    if (!showListThumbs) setShowListThumbs(true);
                  }}
                  className="w-24 accent-emerald-500 cursor-pointer disabled:opacity-40"
                />
                <span className="text-emerald-400 font-bold w-10 text-right">
                  {showListThumbs ? `${listThumbSize}px` : "Off"}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Subtle Toast Banner */}
      {feedbackNotice && (
        <div
          className={`mt-2 px-2.5 py-1.5 rounded-lg bg-emerald-950/90 border border-emerald-600/60 text-emerald-300 text-[11px] font-mono flex items-center gap-1.5 shrink-0 ${
            isFullScreen ? "mx-5" : "mx-2.5"
          }`}
        >
          <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
          <span className="truncate">{feedbackNotice}</span>
        </div>
      )}

      {/* Main Content Area (Entries + Optional Full Screen Quick Preview Inspector) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Entries Container */}
        <div
          ref={scrollContainerRef}
          className={`flex-1 overflow-y-auto min-h-0 ${
            isFullScreen ? "p-4 pr-3" : "p-2 pr-2.5"
          }`}
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs font-mono text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
              <span>Reading directory...</span>
            </div>
          ) : errorMsg ? (
            <div className="p-4 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-400 space-y-2.5 text-center max-w-md mx-auto mt-6">
              <p className="text-amber-300 break-words">{errorMsg}</p>
              {needsBrowserAuthLetter && onAuthorizeDrive && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await onAuthorizeDrive(needsBrowserAuthLetter);
                    if (ok) void loadPathContents(currentPath);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs cursor-pointer inline-flex items-center gap-1.5"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Authorize Drive {needsBrowserAuthLetter}:</span>
                </button>
              )}
            </div>
          ) : filteredAndSortedEntries.length === 0 ? (
            <div className="py-12 text-center text-xs font-mono text-zinc-500">
              {filterQuery || mediaFilter !== "all"
                ? "No matching folders or media items."
                : "No folders, photos, or videos in this folder."}
            </div>
          ) : viewMode === "thumbnails" ? (
            <div
              style={{
                gridTemplateColumns: `repeat(auto-fill, minmax(${gridThumbSize}px, 1fr))`,
              }}
              className="grid gap-2.5"
            >
              {filteredAndSortedEntries.map((entry) => {
                const isPhotoItem = entry.mediaType === "photo" || isPhoto(entry.name);
                const meta = getEffectiveMeta(entry);
                const durBadge = formatBadgeDuration(meta?.durationSec);
                const isSelected = selectedEntryPath === entry.path;
                const dateLabel = formatDateShort(entry.modifiedMs);

                return (
                  <div
                    key={entry.path}
                    data-explorer-path={entry.path}
                    onClick={() => handleEntryClick(entry)}
                    onDoubleClick={() => playMediaEntry(entry)}
                    onContextMenu={(e) => handleEntryContextMenu(e, entry)}
                    className={`group flex flex-col rounded-xl overflow-hidden border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-blue-950/50 border-blue-400 ring-1 ring-blue-400/60 shadow-lg"
                        : "bg-zinc-900/75 hover:bg-zinc-800/90 border-zinc-800 hover:border-zinc-600"
                    }`}
                    title={
                      entry.isDir
                        ? `Click to open folder • Right-click to add to album\n${entry.path}`
                        : isFullScreen
                          ? `Click to inspect • Double-click or click Play to play in Main Player\n${entry.path}`
                          : `Click to play immediately • Right-click to add to album\n${entry.path}`
                    }
                  >
                    {/* Thumbnail Visual */}
                    <div
                      data-thumb-zoom-target="true"
                      className="relative aspect-video w-full bg-zinc-950 flex items-center justify-center overflow-hidden border-b border-zinc-800/80"
                    >
                      {entry.isDir ? (
                        <div className="flex flex-col items-center justify-center gap-1 text-amber-400">
                          <Folder className="w-10 h-10 fill-amber-400/20 group-hover:scale-105 transition-transform" />
                          <span className="text-[9px] font-mono uppercase tracking-wider text-amber-300/80">
                            Folder
                          </span>
                        </div>
                      ) : meta?.thumbUrl ? (
                        <img
                          src={meta.thumbUrl}
                          alt={entry.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1">
                          {meta?.status === "loading" ? (
                            <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                          ) : isPhotoItem ? (
                            <ImageIcon className="w-8 h-8 text-emerald-400/80" />
                          ) : (
                            <Film className="w-8 h-8 text-blue-400/80" />
                          )}
                        </div>
                      )}

                      {/* Type Badge (top-left) */}
                      {!entry.isDir && (
                        <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 text-[9px] font-mono font-bold flex items-center gap-1 text-zinc-200">
                          {isPhotoItem ? (
                            <>
                              <ImageIcon className="w-2.5 h-2.5 text-emerald-400" />
                              <span>Photo</span>
                            </>
                          ) : (
                            <>
                              <Film className="w-2.5 h-2.5 text-blue-400" />
                              <span>Video</span>
                            </>
                          )}
                        </div>
                      )}

                      {/* Duration / Resolution Badge (bottom-right) */}
                      {!entry.isDir && showDetails && (
                        <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
                          {meta?.width && meta?.height && isFullScreen && (
                            <span className="px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono text-zinc-300">
                              {meta.width}×{meta.height}
                            </span>
                          )}
                          {!isPhotoItem && durBadge && (
                            <span className="px-1.5 py-0.5 rounded bg-black/85 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold flex items-center gap-1 shadow">
                              <Clock className="w-2.5 h-2.5" />
                              {durBadge}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Hover Play CTA Overlay */}
                      {!entry.isDir && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playMediaEntry(entry);
                          }}
                          className="absolute inset-0 m-auto w-9 h-9 rounded-full bg-blue-600/90 hover:bg-blue-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-xl cursor-pointer"
                          title="Play in Main Player"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </button>
                      )}
                    </div>

                    {/* Card Caption & Details */}
                    <div className="p-2 flex flex-col gap-0.5 min-w-0">
                      <div className="text-[11px] font-mono text-zinc-100 group-hover:text-white truncate font-medium">
                        {entry.name}
                      </div>
                      {showDetails && (
                        <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-zinc-400 min-w-0">
                          {entry.isDir ? (
                            <span className="text-zinc-500 truncate">Directory</span>
                          ) : (
                            <>
                              <span className="truncate">
                                {durBadge ? `${durBadge} • ` : ""}
                                {formatBytes(entry.size)}
                              </span>
                              {dateLabel && gridThumbSize >= 150 && (
                                <span className="text-zinc-500 truncate shrink-0">
                                  {dateLabel}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredAndSortedEntries.map((entry) => {
                const isPhotoItem = entry.mediaType === "photo" || isPhoto(entry.name);
                const meta = getEffectiveMeta(entry);
                const durBadge = formatBadgeDuration(meta?.durationSec);
                const isSelected = selectedEntryPath === entry.path;
                const listThumbW = listThumbSize;
                const listThumbH = Math.max(24, Math.round(listThumbSize * 0.72));
                const dateLabel = formatDateShort(entry.modifiedMs);

                return (
                  <div
                    key={entry.path}
                    data-explorer-path={entry.path}
                    onClick={() => handleEntryClick(entry)}
                    onDoubleClick={() => playMediaEntry(entry)}
                    onContextMenu={(e) => handleEntryContextMenu(e, entry)}
                    className={`group flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-blue-950/55 border-blue-400/90 text-white"
                        : "bg-zinc-900/60 hover:bg-zinc-800/90 border-zinc-800/60 hover:border-zinc-700"
                    }`}
                    title={
                      entry.isDir
                        ? `Click to open folder • Right-click to add to album\n${entry.path}`
                        : isFullScreen
                          ? `Click to inspect • Double-click to play in Main Player\n${entry.path}`
                          : `Click to play immediately • Right-click to add to album\n${entry.path}`
                    }
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {showListThumbs ? (
                        <div
                          data-thumb-zoom-target="true"
                          style={{
                            width: `${listThumbW}px`,
                            height: `${listThumbH}px`,
                          }}
                          className="shrink-0 rounded-md overflow-hidden bg-zinc-950 border border-zinc-800 flex items-center justify-center relative"
                        >
                          {entry.isDir ? (
                            <Folder className="w-1/2 h-1/2 text-amber-400 fill-amber-400/20" />
                          ) : meta?.thumbUrl ? (
                            <img
                              src={meta.thumbUrl}
                              alt={entry.name}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : meta?.status === "loading" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
                          ) : isPhotoItem ? (
                            <ImageIcon className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Film className="w-4 h-4 text-blue-400" />
                          )}
                          {!entry.isDir && meta?.thumbUrl && listThumbSize >= 44 && (
                            <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 p-0.5">
                              {isPhotoItem ? (
                                <ImageIcon className="w-2.5 h-2.5 text-emerald-400" />
                              ) : (
                                <Film className="w-2.5 h-2.5 text-blue-400" />
                              )}
                            </span>
                          )}
                        </div>
                      ) : entry.isDir ? (
                        <Folder className="w-4 h-4 text-amber-400 shrink-0 fill-amber-400/20" />
                      ) : isPhotoItem ? (
                        <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Film className="w-4 h-4 text-blue-400 shrink-0" />
                      )}

                      <div className="min-w-0 flex-1 flex flex-col">
                        <span className="text-xs font-mono text-zinc-200 group-hover:text-white truncate">
                          {entry.name}
                        </span>
                        {showDetails && !entry.isDir && (durBadge || (isFullScreen && dateLabel) || (meta?.width && meta?.height)) && (
                          <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 truncate">
                            {!isPhotoItem && durBadge && (
                              <span className="text-amber-300 font-semibold flex items-center gap-0.5 shrink-0">
                                <Clock className="w-2.5 h-2.5" />
                                {durBadge}
                              </span>
                            )}
                            {isPhotoItem && (
                              <span className="text-emerald-400 shrink-0">Photo</span>
                            )}
                            {meta?.width && meta?.height && (
                              <span className="text-zinc-500 shrink-0">
                                {meta.width}×{meta.height}
                              </span>
                            )}
                            {isFullScreen && dateLabel && (
                              <span className="text-zinc-500 truncate">{dateLabel}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!entry.isDir && showDetails && (
                        <>
                          {!isFullScreen && !durBadge && !isPhotoItem && meta?.status === "loading" && (
                            <span className="text-[10px] font-mono text-zinc-600">...</span>
                          )}
                          <span className="text-[10px] font-mono text-zinc-400">
                            {formatBytes(entry.size)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playMediaEntry(entry);
                            }}
                            className="p-1 rounded hover:bg-blue-600/30 text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            title="Play in Main Player"
                          >
                            <Play className="w-3 h-3 fill-current" />
                          </button>
                        </>
                      )}
                      {entry.isDir && (
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-300" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Full Screen Quick Preview & File Inspector Pane */}
        {isFullScreen && showInspector && (
          <div className="w-80 lg:w-96 xl:w-[420px] border-l border-zinc-800 bg-zinc-900/75 flex flex-col shrink-0 min-h-0">
            <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-300">
                Quick Preview &amp; Inspector
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepSelection(-1)}
                  disabled={filteredAndSortedEntries.length === 0}
                  className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 cursor-pointer disabled:opacity-40"
                  title="Previous item (ArrowUp)"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepSelection(1)}
                  disabled={filteredAndSortedEntries.length === 0}
                  className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 cursor-pointer disabled:opacity-40"
                  title="Next item (ArrowDown)"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!selectedEntry ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs font-mono text-zinc-500 gap-2">
                <Film className="w-8 h-8 text-zinc-700" />
                <p>Select any file to preview it here, inspect duration &amp; details, copy its path, or assign it to albums.</p>
                <p className="text-[11px] text-zinc-600">
                  Tip: Use Arrow keys to step through files, Enter to play in Main Player.
                </p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
                {/* Preview Surface */}
                <div
                  className="aspect-video w-full rounded-xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center relative"
                  onContextMenu={(e) =>
                    handleEntryContextMenu(e, selectedEntry, e.currentTarget.querySelector("video")?.currentTime)
                  }
                >
                  {selectedEntry.isDir ? (
                    <Folder className="w-16 h-16 text-amber-400 fill-amber-400/20" />
                  ) : selectedIsPhoto ? (
                    previewUrl || selectedMeta?.thumbUrl ? (
                      <img
                        src={previewUrl || selectedMeta?.thumbUrl}
                        alt={selectedEntry.name}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
                    )
                  ) : previewUrl ? (
                    <video
                      key={selectedEntry.path}
                      src={previewUrl}
                      controls
                      playsInline
                      className="w-full h-full object-contain"
                    />
                  ) : selectedMeta?.thumbUrl ? (
                    <img
                      src={selectedMeta.thumbUrl}
                      alt={selectedEntry.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
                  )}
                </div>

                {/* Title & Play CTA */}
                <div className="space-y-2">
                  <div className="text-sm font-mono font-bold text-white break-words">
                    {selectedEntry.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => playMediaEntry(selectedEntry)}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-mono font-bold cursor-pointer active:scale-95 shadow-md"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {selectedEntry.isDir ? "Open Folder" : "Play in Main Player"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await safeCopyToClipboard(selectedEntry.path);
                        showTempNotice(
                          ok ? "Copied full path to clipboard" : "Copy blocked",
                        );
                      }}
                      className="px-2.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-mono flex items-center gap-1 cursor-pointer"
                      title="Copy full file path"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Path</span>
                    </button>
                  </div>
                </div>

                {/* Metadata Grid */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2 text-xs font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500">Type</span>
                    <span className="text-zinc-200 capitalize">
                      {selectedEntry.isDir
                        ? "Folder"
                        : selectedIsPhoto
                          ? "Photo"
                          : "Video"}
                    </span>
                  </div>
                  {!selectedEntry.isDir && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">Duration</span>
                        <span className="text-amber-300 font-bold">
                          {selectedIsPhoto
                            ? "Still Image"
                            : selectedMeta?.durationSec !== undefined
                              ? `${formatBadgeDuration(selectedMeta.durationSec)} (${formatDuration(selectedMeta.durationSec)})`
                              : "Reading..."}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">File Size</span>
                        <span className="text-zinc-200">
                          {formatBytes(selectedEntry.size)}
                        </span>
                      </div>
                      {selectedMeta?.width && selectedMeta?.height && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-500">Resolution</span>
                          <span className="text-emerald-300">
                            {selectedMeta.width} × {selectedMeta.height}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">Modified</span>
                        <span className="text-zinc-300 text-right">
                          {formatDateTimeFull(selectedEntry.modifiedMs)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="pt-1.5 border-t border-zinc-800/80">
                    <div className="text-[10px] text-zinc-500 mb-0.5">Full Path</div>
                    <div className="text-[11px] text-zinc-300 break-all">
                      {selectedEntry.path}
                    </div>
                  </div>
                </div>

                {/* Quick Add to Album */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2">
                  <div className="text-xs font-mono font-bold text-amber-300 flex items-center gap-1.5">
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Add to Album</span>
                  </div>
                  {albums.length === 0 ? (
                    <div className="text-[11px] font-mono text-zinc-500">
                      No albums created yet.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-44 overflow-y-auto">
                      {albums.map((alb) => {
                        const added = isPathAlreadyInAlbum(alb, selectedEntry.path);
                        return (
                          <button
                            key={alb.id}
                            type="button"
                            onClick={() => {
                              onAddPathToAlbum(alb.id, selectedEntry.path);
                              showTempNotice(
                                `Added "${selectedEntry.name}" to ${alb.name}`,
                              );
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-blue-600/25 border border-zinc-800 flex items-center justify-between gap-2 text-xs font-mono text-zinc-200 cursor-pointer"
                          >
                            <span className="truncate">{alb.name}</span>
                            {added && (
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Stats & Shortcut Bar */}
      <div
        className={`border-t border-zinc-800 bg-zinc-950 text-[10px] font-mono text-zinc-400 flex flex-wrap items-center justify-between gap-2 shrink-0 ${
          isFullScreen ? "px-5 py-2" : "px-3 py-1.5"
        }`}
      >
        <div className="flex items-center gap-2 truncate">
          <span>{dirCounts.folders} folders</span>
          <span>•</span>
          <span className="text-blue-400">{dirCounts.videos} videos</span>
          {dirCounts.totalDurationSec > 0 && (
            <span className="text-amber-300 font-semibold">
              ({formatDuration(dirCounts.totalDurationSec)})
            </span>
          )}
          <span>•</span>
          <span className="text-emerald-400">{dirCounts.photos} photos</span>
          {dirCounts.totalBytes > 0 && (
            <>
              <span>•</span>
              <span>{formatBytes(dirCounts.totalBytes)}</span>
            </>
          )}
        </div>
        <div className="text-zinc-500 truncate">
          {isFullScreen
            ? "Click to preview • Double-click to play • Esc exits Full Screen • Right-click adds to Album"
            : "Click to play • Right-click to Add to Album"}
        </div>
      </div>

    </div>
  );

  if (isFullScreen && typeof document !== "undefined") {
    return (
      <>
        <div className="flex flex-col flex-1 min-h-0 items-center justify-center bg-zinc-950 p-4 text-center gap-3">
          <Maximize2 className="w-6 h-6 text-blue-400 animate-pulse" />
          <div className="text-xs font-mono text-zinc-300">
            Drive Explorer is open in Full Screen
          </div>
          <button
            type="button"
            onClick={() => setIsFullScreen(false)}
            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-mono text-zinc-200 cursor-pointer"
          >
            Return to Left Panel
          </button>
        </div>
        {createPortal(explorerBody, document.body)}
      </>
    );
  }

  return explorerBody;
};

export default LeftDriveExplorer;
