import { eventWindow, useSurfaceWindow } from "../multiscreen/surfaceContext";
import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  Virtuoso,
  VirtuosoGrid,
  type ContextProp,
  type GridComponents,
  type GridListProps,
  type VirtuosoGridHandle,
  type VirtuosoHandle,
} from "react-virtuoso";
import { reportDiagnostic } from "../diagnostics";
import { repairPreview } from "../videoRepair";
import { Album, VideoFile } from "../types";
import {
  createPlayableMediaUrl,
  filmstripCache,
  formatBytes,
  formatDuration,
  formatWindowsPath,
  generateFilmstrip,
  generateThumb,
  getMouseIdleRemainingMs,
  invalidateThumbnailCount,
  isBackgroundProcessingPaused,
  isMouseMoving,
  isPhoto,
  isUiBusy,
  MOUSE_IDLE_EVENT,
  revokePlayableMediaUrl,
  safeLocalStorage,
  SCRUB_THUMB_WIDTH_EVENT,
  THUMB_IDLE_CONFIG_EVENT,
  thumbnailCache,
  ThumbnailPrioritization,
} from "../utils";
import {
  createResumeRecorder,
  openByHand,
  startOverByHand,
  useSavedPosition,
  useWatchStatus,
} from "../resumePlayback";
import { SavedPositionMarker } from "./SavedPositionMarker";
import { WatchedMark, watchedMenuActions } from "./WatchedMark";
import { CinemaView, type CinemaViewProps } from "../cinema/CinemaView";
import { requestQueuedThumbnail } from "./ThumbnailGridView";
import { useContextMenu } from "../context/ContextMenuContext";
import { normalizeContextPathForDisplay } from "../contextMenuTypes";
import { MediaFileDetailsInfo } from "../platformFs";
import {
  MEDIA_DETAILS_UPDATED_EVENT,
  getCachedMediaDetails,
  getEffectiveBitrateKbps,
  getEffectiveCameraModel,
  getEffectiveDateTakenMs,
  getEffectiveFps,
  getEffectiveLocationText,
  getEffectiveResolution,
  requestMediaFileDetails,
} from "../mediaDetailsCache";
import { FilmstripLoadingText } from "./FilmstripLoadingText";
import AspectLockedFilmstrip, {
  getNeededFilmstripFrameCount,
} from "./AspectLockedFilmstrip";
import BatchRifeExportModal from "./BatchRifeExportModal";
import { rifeExportQueue, useRifeExportQueue } from "../rifeExportQueue";
import {
  HardDrive,
  Folder,
  FolderOpen,
  FilterX,
  ChevronRight,
  ChevronDown,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  LayoutGrid,
  List,
  Search,
  X,
  SlidersHorizontal,
  Layers,
  CornerLeftUp,
  MapPin,
  Filter,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Clock,
  Calendar,
  Camera,
  Check,
  CheckSquare,
  Square,
  MinusSquare,
  Eye,
  Target,
  Gauge,
  ListChecks,
  RotateCcw,
} from "lucide-react";

export interface AlbumDirectoryBrowserProps {
  album: Album | null;
  videos: VideoFile[];
  activePlayingVideo?: VideoFile | null;
  onSelectMedia: (video: VideoFile, offsetSec?: number) => void;
  variant?: "sidebar" | "player";
  explorerMode?: boolean;
  includePhotos?: boolean;
  onTogglePhotos?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  isVisible?: boolean;
  isActive?: boolean;
  folderFilterContext?: string | null;
  onToggleExclude?: (video: VideoFile) => void;
  onBatchToggleExclude?: (videoIds: string[], exclude: boolean) => void;
  onUpdateVideo?: (video: VideoFile) => void;
  onBatchUpdateVideos?: (updatedVids: VideoFile[]) => void;
  /** Opens the Change Date Taken window for these files, in the window it was asked for in. */
  onChangeDateTaken?: (videos: VideoFile[], win: Window) => void;
  lastViewedVideoId?: string | null;
  lastPlayedVideoName?: string | null;
  listFocusSeq?: number;
  volume?: number;
  onVolumeChange?: (volume: number) => void;
  minScrubThumbnailSize?: number;
  onChangeMinScrubThumbnailSize?: (value: number) => void;
  authorizedDrives?: string[];
  /** Set where the Cinema view is offered. */
  cinema?: Pick<CinemaViewProps, "onPlay" | "photoSec" | "onFolderChanges" | "isAlbumLoading" | "onRescan" | "library" | "onExit">;
}

interface FolderTreeNode {
  key: string;
  name: string;
  fullDisplayPath: string;
  driveKey: string;
  isDriveRoot?: boolean;
  isConfiguredRoot?: boolean;
  directCount: number;
  recursiveCount: number;
  directIncludedCount: number;
  recursiveIncludedCount: number;
  children: FolderTreeNode[];
}

interface BrowserGridContext {
  gridThumbSize: number;
}

const BrowserGridListWrapper = React.forwardRef<
  HTMLDivElement,
  GridListProps & ContextProp<BrowserGridContext>
>(({ style, children, context, ...props }, ref) => (
  <div
    ref={ref}
    {...props}
    style={{
      ...style,
      display: "grid",
      gridTemplateColumns: `repeat(auto-fill, minmax(${context?.gridThumbSize || 210}px, 1fr))`,
      gap: "10px",
      padding: "10px",
    }}
  >
    {children}
  </div>
));
BrowserGridListWrapper.displayName = "BrowserGridListWrapper";

const BrowserGridItemWrapper = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<"div"> & { "data-index"?: number }
>(({ children, style, ...props }, ref) => (
  <div ref={ref} {...props} style={style} className="min-w-0">
    {children}
  </div>
));
BrowserGridItemWrapper.displayName = "BrowserGridItemWrapper";

const BROWSER_GRID_COMPONENTS: GridComponents<BrowserGridContext> = {
  List: BrowserGridListWrapper,
  Item: BrowserGridItemWrapper,
};

export type BrowserViewMode = "thumbnails" | "detailed" | "filmstrip" | "cinema";
export type SortBy =
  | "name"
  | "date"
  | "size"
  | "duration"
  | "location"
  | "resolution"
  | "fps";

interface BrowserFilterState {
  mediaType: "all" | "video" | "photo";
  gpsMode: "any" | "has" | "none";
  locationQuery: string;
  durationPreset: "any" | "short" | "medium" | "long" | "xlong" | "custom";
  durationMinSec: string;
  durationMaxSec: string;
  sizePreset: "any" | "tiny" | "medium" | "large" | "huge" | "custom";
  sizeMinMb: string;
  sizeMaxMb: string;
  dateFrom: string;
  dateTo: string;
}

const DEFAULT_FILTERS: BrowserFilterState = {
  mediaType: "all",
  gpsMode: "any",
  locationQuery: "",
  durationPreset: "any",
  durationMinSec: "",
  durationMaxSec: "",
  sizePreset: "any",
  sizeMinMb: "",
  sizeMaxMb: "",
  dateFrom: "",
  dateTo: "",
};

interface BrowserSessionSnapshot {
  selectedDrive: string;
  selectedFolderKey: string | null;
  includeSubfolders: boolean;
  expandedKeys: Record<string, boolean>;
  viewMode: BrowserViewMode;
  sortBy: SortBy;
  sortAsc: boolean;
  filters: BrowserFilterState;
  filtersExpanded: boolean;
  lastSelectedVideoId: string | null;
  treeScrollTop: number;
  mediaScrollTop: number;
}

// Persistent session cache per album+variant so folder, scroll offsets, filters, and clicked selection survive unmounts and hide/show transitions
const browserSessionStateMap = new Map<string, BrowserSessionSnapshot>();
const pendingBrowserFilmstripIds = new Set<string>();

const LS_BROWSER_VIEW_MODE = "stitch_dvr_dir_browser_view_mode";
const LS_BROWSER_GRID_SIZE = "stitch_dvr_dir_browser_grid_size";
const LS_BROWSER_LIST_SIZE = "stitch_dvr_dir_browser_list_size";
const LS_BROWSER_FILMSTRIP_HEIGHT = "stitch_dvr_dir_browser_filmstrip_height";

const NO_MEDIA: VideoFile[] = [];

function getSavedViewMode(variant: "sidebar" | "player"): BrowserViewMode {
  const saved = safeLocalStorage.getItem(`${LS_BROWSER_VIEW_MODE}_${variant}`);
  if (saved === "thumbnails" || saved === "detailed" || saved === "filmstrip" || saved === "cinema") {
    return saved;
  }
  if (saved === "grid") return "thumbnails";
  if (saved === "list") return "detailed";
  return variant === "sidebar" ? "detailed" : "thumbnails";
}

function stripRulePrefix(raw: string): { isFileRule: boolean; cleanPath: string } {
  const trimmed = (raw || "").trim();
  const isFileRule = /^file:/i.test(trimmed);
  const withoutPrefix = isFileRule ? trimmed.slice(5).trim() : trimmed;
  return {
    isFileRule,
    cleanPath: withoutPrefix.replace(/\//g, "\\").replace(/\\+$/, ""),
  };
}

function normalizePathSlashes(raw: string): string {
  return (raw || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

function extractDriveKey(winOrPosixPath: string): string {
  const trimmed = (winOrPosixPath || "").trim();
  const driveMatch = trimmed.match(/^([A-Za-z]):/);
  if (driveMatch) return `${driveMatch[1].toUpperCase()}:`;
  if (/^youtube[\\/]/i.test(trimmed)) return "YouTube";
  return "Sources";
}

function getMediaFullNormalizedPath(v: VideoFile): string {
  const raw = v.isYouTube
    ? v.relativePath ||
      (v.youtubeChannel ? `YouTube/${v.youtubeChannel}/${v.name}` : `YouTube/${v.name}`)
    : v.absolutePath ||
      (v.file as any)?.__tauriPath ||
      v.relativePath ||
      v.file?.webkitRelativePath ||
      (v.file as any)?.relativePath ||
      v.name ||
      "";
  return raw.replace(/\//g, "\\");
}

function getMediaFolderPath(v: VideoFile): string {
  const full = getMediaFullNormalizedPath(v);
  const idx = full.lastIndexOf("\\");
  if (idx > 0) return full.slice(0, idx);
  return "";
}

function doesMediaBelongToRule(
  mediaPath: string,
  rulePath: string,
  isFileRule: boolean,
): boolean {
  const normMedia = normalizePathSlashes(mediaPath).toLowerCase();
  const normRule = normalizePathSlashes(rulePath).toLowerCase();
  if (!normRule) return false;
  if (isFileRule) {
    if (normMedia === normRule) return true;
    const ruleFile = normRule.split("/").pop() || "";
    const mediaFile = normMedia.split("/").pop() || "";
    return Boolean(
      (ruleFile && normMedia.endsWith("/" + normRule)) ||
        normMedia === normRule ||
        (mediaFile === ruleFile && normMedia.includes(normRule)),
    );
  }
  if (normMedia === normRule || normMedia.startsWith(normRule + "/")) return true;
  const ruleWithoutDrive = normRule.replace(/^[a-z]:\//, "");
  const mediaWithoutDrive = normMedia.replace(/^[a-z]:\//, "");
  if (
    ruleWithoutDrive &&
    (mediaWithoutDrive === ruleWithoutDrive ||
      mediaWithoutDrive.startsWith(ruleWithoutDrive + "/"))
  ) {
    return true;
  }
  return false;
}

function formatDateTakenDisplay(ms: number): string {
  if (!ms || !isFinite(ms)) return "--";
  const d = new Date(ms);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function formatPlayerTime(seconds?: number): string {
  if (!seconds || !isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

const parseOffsetToHours = (input: string): number | null => {
  if (!input) return null;
  const s = input.trim();
  const m = s.match(/^([+-]?\d+(?:\.\d+)?)\s*(h|hr|hours?|m|min|minutes?|d|days?)?$/i);
  if (!m) return null;
  const val = parseFloat(m[1]);
  if (isNaN(val)) return null;
  const unit = (m[2] || "h").toLowerCase();
  if (unit.startsWith("m")) return val / 60;
  if (unit.startsWith("d")) return val * 24;
  return val;
};

const formatOffsetDisplay = (hours?: number): string => {
  if (hours === undefined || hours === null || isNaN(hours) || hours === 0) return "0h";
  const sign = hours > 0 ? "+" : "";
  const rounded = Math.round(hours * 100) / 100;
  return `${sign}${rounded}h`;
};

function useLazyMediaDetails(
  video: VideoFile,
  elementRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
): MediaFileDetailsInfo | null {
  const [details, setDetails] = useState<MediaFileDetailsInfo | null>(() =>
    getCachedMediaDetails(video),
  );
  const [inView, setInView] = useState(false);

  useEffect(() => {
    setDetails(getCachedMediaDetails(video));
  }, [video.id]);

  useEffect(() => {
    const sync = () => {
      const next = getCachedMediaDetails(video);
      if (next) setDetails(next);
    };
    const onUpdate = (e: Event) => {
      const d = (e as CustomEvent)?.detail;
      if (!d || d.videoId === video.id) sync();
    };
    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onUpdate);
  }, [video]);

  useEffect(() => {
    if (!enabled) return;
    const el = elementRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
        }
      },
      { rootMargin: "260px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [enabled, elementRef, video.id]);

  useEffect(() => {
    if (!enabled || !inView) return;
    const existing = getCachedMediaDetails(video);
    if (existing) {
      setDetails(existing);
      return;
    }
    let cancelled = false;
    requestMediaFileDetails(video, false)
      .then((res) => {
        if (!cancelled && res) setDetails(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, inView, video]);

  return details;
}

const MediaThumbnail: React.FC<{
  video: VideoFile;
  className?: string;
  compact?: boolean;
}> = React.memo(({ video, className = "", compact = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isPic = isPhoto(video.file as any) || isPhoto(video.name);
  const [thumbUrl, setThumbUrl] = useState<string>(
    () => (video.isYouTube && video.youtubeThumbnailUrl) || thumbnailCache.get(video.id) || "",
  );
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const sync = () => {
      if (video.isYouTube && video.youtubeThumbnailUrl) {
        if (thumbUrl !== video.youtubeThumbnailUrl) setThumbUrl(video.youtubeThumbnailUrl);
        return;
      }
      const cached = thumbnailCache.get(video.id);
      if (cached && cached !== thumbUrl) setThumbUrl(cached);
    };
    sync();
    const onThumb = (e: Event) => {
      const d = (e as CustomEvent)?.detail;
      if (!d || d.id === video.id || d.videoId === video.id) sync();
    };
    window.addEventListener("thumb-generated", onThumb);
    return () => window.removeEventListener("thumb-generated", onThumb);
  }, [video.id, video.isYouTube, video.youtubeThumbnailUrl, thumbUrl]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
        }
      },
      { rootMargin: "220px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (video.isYouTube) return;
    if (!isVisible || !video.file) return;
    const existing = thumbnailCache.get(video.id);
    if (existing) {
      if (existing !== thumbUrl) setThumbUrl(existing);
      return;
    }
    let cancelled = false;
    requestQueuedThumbnail(video.id, video.file)
      .then((url) => {
        if (!cancelled && url) setThumbUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isVisible, video.id, video.isYouTube, video.file, thumbUrl]);

  const iconClass = compact ? "w-4 h-4" : "w-7 h-7";
  return (
    <div
      ref={containerRef}
      data-thumb-zoom-target="true"
      className={`relative bg-zinc-950 flex items-center justify-center overflow-hidden ${className}`}
    >
      {thumbUrl && thumbUrl !== "error" ? (
        <img
          src={thumbUrl}
          alt={video.name}
          loading="lazy"
          draggable={false}
          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      ) : isPic ? (
        <ImageIcon className={`${iconClass} text-emerald-400/80`} />
      ) : (
        <Film className={`${iconClass} text-blue-400/80`} />
      )}
    </div>
  );
});
MediaThumbnail.displayName = "MediaThumbnail";

interface AlbumFilmstripBarProps {
  video: VideoFile;
  stripHeight: number;
  preferredTileWidth?: number;
  isSelected: boolean;
  isActivePreview?: boolean;
  previewCurrentTime?: number;
  previewDuration?: number;
  onSeekClick: (video: VideoFile, frac: number) => void;
  onResume: (video: VideoFile) => void;
  onRewatch: (video: VideoFile) => void;
}

const AlbumFilmstripBar: React.FC<AlbumFilmstripBarProps> = React.memo(
  ({
    video,
    stripHeight,
    preferredTileWidth,
    isSelected,
    isActivePreview = false,
    previewCurrentTime = 0,
    previewDuration = 0,
    onSeekClick,
    onResume,
    onRewatch,
  }) => {
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const containerRef = useRef<HTMLDivElement>(null);
    const [barWidth, setBarWidth] = useState<number>(640);
    const [stripUrl, setStripUrl] = useState<string>(() =>
      video.isYouTube && video.youtubeThumbnailUrl
        ? video.youtubeThumbnailUrl
        : isPic
          ? thumbnailCache.get(video.id) || ""
          : filmstripCache.get(video.id) || "",
    );
    const [hoverFrac, setHoverFrac] = useState<number | null>(null);
    const [isInView, setIsInView] = useState(false);
    const [playbackPausedTick, setPlaybackPausedTick] = useState(0);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const updateW = () => {
        if (el.clientWidth > 0) setBarWidth(el.clientWidth);
      };
      updateW();
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(updateW);
        ro.observe(el);
        return () => ro.disconnect();
      }
      window.addEventListener("resize", updateW);
      return () => window.removeEventListener("resize", updateW);
    }, []);

    useEffect(() => {
      const syncFromCache = () => {
        if (video.isYouTube && video.youtubeThumbnailUrl) {
          setStripUrl(video.youtubeThumbnailUrl);
          return;
        }
        const val = isPic
          ? thumbnailCache.get(video.id)
          : filmstripCache.get(video.id);
        if (val) setStripUrl(val);
      };
      syncFromCache();

      const onFilmstripGen = (e: Event) => {
        const detail = (e as CustomEvent)?.detail;
        if (!detail || detail.id === video.id) syncFromCache();
      };
      const onThumbGen = (e: Event) => {
        const detail = (e as CustomEvent)?.detail;
        if (!detail || detail.id === video.id || detail.videoId === video.id) {
          syncFromCache();
        }
      };
      const onPlaybackChange = (e: Event) => {
        const detail = (e as CustomEvent)?.detail;
        if (!detail?.isPlaying) setPlaybackPausedTick((n) => n + 1);
      };

      window.addEventListener("filmstrip-generated", onFilmstripGen as EventListener);
      window.addEventListener("thumb-generated", onThumbGen as EventListener);
      window.addEventListener("playback-state-change", onPlaybackChange as EventListener);
      return () => {
        window.removeEventListener(
          "filmstrip-generated",
          onFilmstripGen as EventListener,
        );
        window.removeEventListener("thumb-generated", onThumbGen as EventListener);
        window.removeEventListener(
          "playback-state-change",
          onPlaybackChange as EventListener,
        );
      };
    }, [video.id, video.isYouTube, video.youtubeThumbnailUrl, isPic]);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) setIsInView(true);
        },
        { rootMargin: "260px" },
      );
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    useEffect(() => {
      if (video.isYouTube) return;
      if (!isInView || !video.file) return;
      const existing = isPic
        ? thumbnailCache.get(video.id)
        : filmstripCache.get(video.id);
      if (existing) {
        if (existing !== stripUrl) setStripUrl(existing);
        return;
      }

      let cancelled = false;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;

      const scheduleRetry = (delayMs: number) => {
        if (cancelled || retryTimer !== null) return;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!cancelled) attemptLoad();
        }, delayMs);
      };

      const attemptLoad = () => {
        if (cancelled) return;
        if (isBackgroundProcessingPaused()) {
          scheduleRetry(400);
          return;
        }
        const isActivelyPlayingOther =
          ThumbnailPrioritization.isPlaying &&
          ThumbnailPrioritization.activeVideo?.id !== video.id;
        if (!isPic && isActivelyPlayingOther) return;
        if (!isPic && (isUiBusy() || isMouseMoving())) {
          scheduleRetry(Math.max(80, getMouseIdleRemainingMs() + 25));
          return;
        }
        if (pendingBrowserFilmstripIds.has(video.id)) return;
        pendingBrowserFilmstripIds.add(video.id);

        const run = async () => {
          try {
            if (isPic) {
              const url = await generateThumb(video.file, 1, undefined, "visible");
              if (url) {
                thumbnailCache.set(video.id, url);
                invalidateThumbnailCount();
                if (!cancelled) setStripUrl(url);
                window.dispatchEvent(
                  new CustomEvent("thumb-generated", {
                    detail: { id: video.id, videoId: video.id, url },
                  }),
                );
              }
            } else {
              const isCurrentActive =
                ThumbnailPrioritization.activeVideo?.id === video.id;
              const neededFrames = getNeededFilmstripFrameCount(
                barWidth,
                stripHeight,
                preferredTileWidth,
              );
              const url = await generateFilmstrip(
                video.file,
                neededFrames,
                video.startTime || 0,
                undefined,
                undefined,
                isCurrentActive,
              );
              if (url) {
                filmstripCache.set(video.id, url);
                invalidateThumbnailCount();
                if (!cancelled) setStripUrl(url);
                window.dispatchEvent(
                  new CustomEvent("filmstrip-generated", {
                    detail: { id: video.id },
                  }),
                );
              }
            }
          } catch {
            // Ignore transient decode failure
          } finally {
            pendingBrowserFilmstripIds.delete(video.id);
          }
        };
        void run();
      };

      attemptLoad();
      const handleIdleWake = () => {
        if (!cancelled) {
          if (retryTimer !== null) {
            clearTimeout(retryTimer);
            retryTimer = null;
          }
          attemptLoad();
        }
      };
      window.addEventListener(MOUSE_IDLE_EVENT, handleIdleWake);
      window.addEventListener(THUMB_IDLE_CONFIG_EVENT, handleIdleWake);
      return () => {
        cancelled = true;
        window.removeEventListener(MOUSE_IDLE_EVENT, handleIdleWake);
        window.removeEventListener(THUMB_IDLE_CONFIG_EVENT, handleIdleWake);
        if (retryTimer !== null) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
      };
    }, [
      isInView,
      video.id,
      video.file,
      video.startTime,
      isPic,
      stripUrl,
      playbackPausedTick,
      barWidth,
      stripHeight,
      preferredTileWidth,
    ]);

    const savedSec = useSavedPosition(video);
    const isWatched = useWatchStatus(video) === "watched";
    const totalDur = video.duration || 0;
    const playheadDur = previewDuration > 0 ? previewDuration : totalDur;
    const playheadPct =
      isActivePreview && playheadDur > 0
        ? Math.max(0, Math.min(100, (previewCurrentTime / playheadDur) * 100))
        : null;

    const computeFrac = (clientX: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    return (
      <div
        ref={containerRef}
        data-no-drag="true"
        style={{ height: `${stripHeight}px` }}
        onClick={(e) => {
          e.stopPropagation();
          onSeekClick(video, computeFrac(e.clientX));
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseMove={(e) => setHoverFrac(computeFrac(e.clientX))}
        onMouseLeave={() => setHoverFrac(null)}
        className={`relative w-full rounded-lg overflow-hidden border cursor-pointer select-none transition-colors group/strip ${
          isActivePreview
            ? "border-blue-500 ring-1 ring-blue-500/50 bg-zinc-900 shadow-[0_0_12px_rgba(59,130,246,0.25)]"
            : isSelected
              ? "border-amber-400/90 ring-1 ring-amber-400/40 bg-zinc-900"
              : "border-zinc-800 hover:border-blue-500/80 bg-zinc-900/90"
        }`}
        title={
          isPic
            ? `Click to view ${video.name}`
            : `Click anywhere on this filmstrip to load "${video.name}" at that exact moment`
        }
      >
        {stripUrl && stripUrl !== "error" ? (
          <AspectLockedFilmstrip
            src={stripUrl}
            isSingleFrame={isPic}
            preferredTileWidth={preferredTileWidth}
            alt={`${video.name} filmstrip`}
            className={`transition-opacity pointer-events-none ${
              isWatched
                ? "grayscale opacity-35 group-hover/strip:opacity-60"
                : "opacity-90 group-hover/strip:opacity-100"
            }`}
          />
        ) : stripUrl === "error" ? (
          <div className="w-full h-full flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-400 bg-zinc-900/90">
            <Play className="w-3.5 h-3.5 text-blue-400" />
            <span>Click anywhere to play</span>
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-500 bg-zinc-900 animate-pulse">
            <Film className="w-4 h-4 text-zinc-600" />
            <FilmstripLoadingText file={video.file} />
          </div>
        )}

        <SavedPositionMarker
          seconds={savedSec}
          duration={playheadDur}
          onEnter={() => setHoverFrac(null)}
          onResume={() => onResume(video)}
        />

        {isWatched && (
          <div className="absolute inset-0 z-[21] flex items-center justify-center pointer-events-none">
            <WatchedMark size="strip" onEnter={() => setHoverFrac(null)} onRewatch={() => onRewatch(video)} />
          </div>
        )}

        {/* Active playback position line */}
        {playheadPct !== null && (
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.95)] pointer-events-none z-20"
            style={{ left: `${playheadPct}%` }}
          >
            <div className="w-2 h-2 rounded-full bg-blue-400 -translate-x-[3px] -translate-y-0.5 shadow" />
          </div>
        )}

        {/* Hover scrub line & timestamp tooltip */}
        {hoverFrac !== null && !isPic && (
          <>
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.95)] pointer-events-none z-20"
              style={{ left: `${hoverFrac * 100}%` }}
            />
            <div
              className="absolute bottom-1.5 -translate-x-1/2 px-2 py-0.5 rounded bg-black/90 border border-amber-500/70 text-[10px] font-mono text-amber-200 pointer-events-none z-20 whitespace-nowrap shadow-md tabular-nums"
              style={{
                left: `${Math.max(8, Math.min(92, hoverFrac * 100))}%`,
              }}
            >
              {totalDur > 0
                ? `${formatDuration(hoverFrac * totalDur)} / ${formatDuration(totalDur)}`
                : `${Math.round(hoverFrac * 100)}%`}
            </div>
          </>
        )}
      </div>
    );
  },
);
AlbumFilmstripBar.displayName = "AlbumFilmstripBar";

interface ExplorerItemActionCtx {
  showCheckboxes: boolean;
  explorerMode: boolean;
  selectedCount: number;
  selectedVideosForContext: VideoFile[];
  onToggleIncludeCheckbox?: (v: VideoFile, e: React.MouseEvent) => void;
  onExplorerClick?: (e: React.MouseEvent, v: VideoFile) => void;
  onExplorerDoubleClick?: (v: VideoFile) => void;
  onPreviewVideo?: (v: VideoFile, frac?: number) => void;
  onBatchChangeDateTaken?: (vids: VideoFile[]) => void;
  onBatchOffset?: (vids: VideoFile[]) => void;
  onBatchRife?: (vids: VideoFile[]) => void;
  onBatchInclude?: (vids: VideoFile[], include: boolean) => void;
}

const ThumbnailGridCard: React.FC<{
  video: VideoFile;
  albumId?: string;
  variant: "sidebar" | "player";
  isSelected: boolean;
  isCurrentlyPlaying: boolean;
  isLastViewed?: boolean;
  onSelect: (v: VideoFile) => void;
  openContextMenu: ReturnType<typeof useContextMenu>["openContextMenu"];
  actionCtx: ExplorerItemActionCtx;
}> = React.memo(
  ({
    video,
    albumId,
    variant,
    isSelected,
    isCurrentlyPlaying,
    isLastViewed = false,
    onSelect,
    openContextMenu,
    actionCtx,
  }) => {
    const cardRef = useRef<HTMLDivElement | null>(null);
    const details = useLazyMediaDetails(video, cardRef, true);
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const dateTakenMs = getEffectiveDateTakenMs(video, details);
    const isIncluded = !video.excluded;
    const watchStatus = useWatchStatus(video);
    const handleRewatch = () => {
      startOverByHand(video);
      onSelect(video);
    };

    const handleCardClick = (e: React.MouseEvent) => {
      if (actionCtx.explorerMode && actionCtx.onExplorerClick) {
        actionCtx.onExplorerClick(e, video);
      } else if ((e.ctrlKey || e.metaKey || e.shiftKey) && actionCtx.onExplorerClick) {
        actionCtx.onExplorerClick(e, video);
      } else {
        onSelect(video);
      }
    };

    const handleContextMenu = (e: React.MouseEvent) => {
      const targetVids =
        actionCtx.selectedCount > 1 && isSelected
          ? actionCtx.selectedVideosForContext
          : [video];
      const extraActions: any[] = [];
      if (actionCtx.onBatchInclude) {
        if (targetVids.length > 1) {
          extraActions.push(
            {
              id: "folder-batch-include",
              label: `Include Selected (${targetVids.length})`,
              icon: "check",
              accent: "emerald",
              onClick: () => actionCtx.onBatchInclude?.(targetVids, true),
            },
            {
              id: "folder-batch-exclude",
              label: `Exclude Selected (${targetVids.length})`,
              icon: "square",
              accent: "red",
              onClick: () => actionCtx.onBatchInclude?.(targetVids, false),
            },
          );
        } else {
          extraActions.push({
            id: "folder-toggle-exclude",
            label: video.excluded ? "Include in Album" : "Exclude from Album",
            icon: video.excluded ? "check" : "square",
            accent: video.excluded ? "emerald" : "red",
            onClick: () => actionCtx.onBatchInclude?.([video], Boolean(video.excluded)),
          });
        }
      }
      if (actionCtx.onBatchChangeDateTaken) {
        extraActions.push({
          id: "folder-batch-date-taken",
          label:
            targetVids.length > 1
              ? `Change Date Taken (${targetVids.length} selected)…`
              : "Change Date Taken…",
          icon: "clock",
          accent: "blue",
          dividerBefore: true,
          onClick: () => actionCtx.onBatchChangeDateTaken?.(targetVids),
        });
      }
      if (actionCtx.onBatchOffset) {
        extraActions.push({
          id: "folder-batch-offset",
          label:
            targetVids.length > 1
              ? `Adjust Time Offset (${targetVids.length} selected)…`
              : "Adjust Time Offset…",
          icon: "clock",
          accent: "amber",
          onClick: () => actionCtx.onBatchOffset?.(targetVids),
        });
      }
      if (actionCtx.onBatchRife && targetVids.some((tv) => !isPhoto(tv.file as any))) {
        extraActions.push({
          id: "folder-batch-rife",
          label: `Export Selected (${targetVids.length}) with RIFE…`,
          icon: "rife",
          accent: "blue",
          onClick: () => actionCtx.onBatchRife?.(targetVids),
        });
      }

      extraActions.push(...watchedMenuActions(targetVids));

      openContextMenu(e, {
        type: "file",
        path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(video)),
        name: video.name,
        mediaType: isPic ? "photo" : "video",
        video,
        albumId,
        selectedCount: targetVids.length,
        selectedVideos: targetVids,
        sourceView: `album-browser-thumbnails-${variant}`,
        onPlayPrimary: () => onSelect(video),
        extraActions: extraActions.length > 0 ? extraActions : undefined,
      });
    };

    return (
      <div
        ref={cardRef}
        role="button"
        tabIndex={0}
        data-browser-video-id={video.id}
        data-explorer-item-id={video.id}
        onClick={handleCardClick}
        onDoubleClick={() => actionCtx.onExplorerDoubleClick?.(video)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onSelect(video);
          }
        }}
        onContextMenu={handleContextMenu}
        className={`group text-left flex flex-col h-full rounded-lg overflow-hidden border transition-colors cursor-pointer relative ${
          isSelected
            ? "border-blue-500 ring-2 ring-blue-500/60 bg-blue-950/35"
            : isLastViewed
              ? "border-sky-400/70 ring-1 ring-sky-400/40 bg-sky-950/20"
              : isCurrentlyPlaying
                ? "border-blue-500 ring-1 ring-blue-500/40 bg-zinc-900/90"
                : !isIncluded
                  ? "opacity-60 hover:opacity-95 border-zinc-800/80 bg-zinc-950/70"
                  : "border-zinc-800 hover:border-zinc-600 bg-zinc-900/70"
        }`}
        title={
          actionCtx.explorerMode
            ? `Click to select (Ctrl/Shift for multi-select) · Double-click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}`
            : `Click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}\nRight-click for file actions · Scroll wheel over thumbnail to resize`
        }
      >
        <div className="relative aspect-video w-full overflow-hidden border-b border-zinc-800/70 shrink-0">
          <MediaThumbnail
            video={video}
            className={`w-full h-full ${watchStatus === "watched" ? "grayscale opacity-45" : ""}`}
          />

          {actionCtx.showCheckboxes && (
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => actionCtx.onToggleIncludeCheckbox?.(video, e)}
              className="absolute top-1.5 left-1.5 z-20 p-1 rounded bg-black/75 hover:bg-black border border-white/15 cursor-pointer shadow"
              title={
                isIncluded
                  ? "Included in Album (Click to exclude; toggles all selected items if multi-selected)"
                  : "Excluded from Album (Click to include)"
              }
            >
              {isIncluded ? (
                <CheckSquare className="w-4 h-4 text-emerald-400" />
              ) : (
                <Square className="w-4 h-4 text-zinc-400" />
              )}
            </button>
          )}

          {!actionCtx.explorerMode && isSelected && (
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[9px] font-mono font-bold uppercase tracking-wide flex items-center gap-1 shadow pointer-events-none">
              <Check className="w-2.5 h-2.5" />
              <span>{isCurrentlyPlaying ? "Playing" : "Selected"}</span>
            </span>
          )}

          {!isIncluded && (
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-red-950/90 border border-red-700/70 text-red-200 text-[9px] font-mono font-bold uppercase pointer-events-none">
              Excluded
            </span>
          )}

          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center gap-1.5 pointer-events-none">
            {actionCtx.onPreviewVideo && (
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  actionCtx.onPreviewVideo?.(video, 0);
                }}
                className="pointer-events-auto w-7 h-7 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow cursor-pointer"
                title="Preview in side panel"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(video);
              }}
              className="pointer-events-auto w-8 h-8 rounded-full bg-blue-600/90 hover:bg-blue-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow cursor-pointer"
              title="Play in Player"
            >
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            </button>
          </div>

          {watchStatus === "watched" && (
            <span className="absolute bottom-1 left-1 z-10 flex">
              <WatchedMark size="small" onRewatch={handleRewatch} />
            </span>
          )}

          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-zinc-200 tabular-nums pointer-events-none">
            {isPic ? "PHOTO" : formatDuration(video.duration || 0)}
          </span>
        </div>
        <div className="px-2.5 py-2 min-w-0 flex-1 flex flex-col justify-between gap-1.5">
          <div className="flex items-start justify-between gap-1">
            <div className="text-xs font-medium text-zinc-100 group-hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
              {video.name}
            </div>
            {isLastViewed && (
              <span className="shrink-0 text-[9px] bg-blue-950 text-blue-300 border border-blue-500/50 px-1 py-0.2 rounded font-mono font-bold">
                LAST
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono text-zinc-400 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 tabular-nums pt-0.5 border-t border-zinc-800/50">
            <span>{formatDateTakenDisplay(dateTakenMs)}</span>
            <span className="text-zinc-300">{formatBytes(video.size || 0)}</span>
          </div>
        </div>
      </div>
    );
  },
);
ThumbnailGridCard.displayName = "ThumbnailGridCard";

const DetailedMediaRow: React.FC<{
  video: VideoFile;
  albumId?: string;
  variant: "sidebar" | "player";
  thumbWidth: number;
  isSelected: boolean;
  isCurrentlyPlaying: boolean;
  isLastViewed?: boolean;
  isSidebar: boolean;
  onSelect: (v: VideoFile) => void;
  openContextMenu: ReturnType<typeof useContextMenu>["openContextMenu"];
  actionCtx: ExplorerItemActionCtx;
}> = React.memo(
  ({
    video,
    albumId,
    variant,
    thumbWidth,
    isSelected,
    isCurrentlyPlaying,
    isLastViewed = false,
    isSidebar,
    onSelect,
    openContextMenu,
    actionCtx,
  }) => {
    const rowRef = useRef<HTMLDivElement | null>(null);
    const details = useLazyMediaDetails(video, rowRef, true);
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const dateTakenMs = getEffectiveDateTakenMs(video, details);
    const res = getEffectiveResolution(video, details);
    const fps = getEffectiveFps(video, details);
    const bitrate = getEffectiveBitrateKbps(video, details);
    const codec = details?.codec || (isPic ? details?.extension?.toUpperCase() || "IMG" : null);
    const gpsText = getEffectiveLocationText(video, details);
    const camera = getEffectiveCameraModel(video, details);
    const folderPath = formatWindowsPath(getMediaFolderPath(video));
    // Maintain natural 16:9 aspect ratio on preview thumbnails (never stretch!)
    const thumbH = Math.max(28, Math.round(thumbWidth * (9 / 16)));
    const isIncluded = !video.excluded;
    const watchStatus = useWatchStatus(video);
    const handleRewatch = () => {
      startOverByHand(video);
      onSelect(video);
    };

    const handleRowClick = (e: React.MouseEvent) => {
      if (actionCtx.explorerMode && actionCtx.onExplorerClick) {
        actionCtx.onExplorerClick(e, video);
      } else if ((e.ctrlKey || e.metaKey || e.shiftKey) && actionCtx.onExplorerClick) {
        actionCtx.onExplorerClick(e, video);
      } else {
        onSelect(video);
      }
    };

    const handleContext = (e: React.MouseEvent) => {
      const targetVids =
        actionCtx.selectedCount > 1 && isSelected
          ? actionCtx.selectedVideosForContext
          : [video];
      const extraActions: any[] = [];
      if (actionCtx.onBatchInclude) {
        if (targetVids.length > 1) {
          extraActions.push(
            {
              id: "folder-batch-include",
              label: `Include Selected (${targetVids.length})`,
              icon: "check",
              accent: "emerald",
              onClick: () => actionCtx.onBatchInclude?.(targetVids, true),
            },
            {
              id: "folder-batch-exclude",
              label: `Exclude Selected (${targetVids.length})`,
              icon: "square",
              accent: "red",
              onClick: () => actionCtx.onBatchInclude?.(targetVids, false),
            },
          );
        } else {
          extraActions.push({
            id: "folder-toggle-exclude",
            label: video.excluded ? "Include in Album" : "Exclude from Album",
            icon: video.excluded ? "check" : "square",
            accent: video.excluded ? "emerald" : "red",
            onClick: () => actionCtx.onBatchInclude?.([video], Boolean(video.excluded)),
          });
        }
      }
      if (actionCtx.onBatchChangeDateTaken) {
        extraActions.push({
          id: "folder-batch-date-taken",
          label:
            targetVids.length > 1
              ? `Change Date Taken (${targetVids.length} selected)…`
              : "Change Date Taken…",
          icon: "clock",
          accent: "blue",
          dividerBefore: true,
          onClick: () => actionCtx.onBatchChangeDateTaken?.(targetVids),
        });
      }
      if (actionCtx.onBatchOffset) {
        extraActions.push({
          id: "folder-batch-offset",
          label:
            targetVids.length > 1
              ? `Adjust Time Offset (${targetVids.length} selected)…`
              : "Adjust Time Offset…",
          icon: "clock",
          accent: "amber",
          onClick: () => actionCtx.onBatchOffset?.(targetVids),
        });
      }
      if (actionCtx.onBatchRife && targetVids.some((tv) => !isPhoto(tv.file as any))) {
        extraActions.push({
          id: "folder-batch-rife",
          label: `Export Selected (${targetVids.length}) with RIFE…`,
          icon: "rife",
          accent: "blue",
          onClick: () => actionCtx.onBatchRife?.(targetVids),
        });
      }

      extraActions.push(...watchedMenuActions(targetVids));

      openContextMenu(e, {
        type: "file",
        path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(video)),
        name: video.name,
        mediaType: isPic ? "photo" : "video",
        video,
        albumId,
        selectedCount: targetVids.length,
        selectedVideos: targetVids,
        sourceView: `album-browser-detailed-${variant}`,
        onPlayPrimary: () => onSelect(video),
        extraActions: extraActions.length > 0 ? extraActions : undefined,
      });
    };

    if (isSidebar) {
      return (
        <div
          ref={rowRef}
          role="button"
          tabIndex={0}
          data-browser-video-id={video.id}
          data-explorer-item-id={video.id}
          onClick={handleRowClick}
          onDoubleClick={() => actionCtx.onExplorerDoubleClick?.(video)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(video);
            }
          }}
          onContextMenu={handleContext}
          className={`group w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
            isSelected
              ? "bg-blue-950/50 border-blue-500 ring-1 ring-blue-500/50 text-white"
              : isCurrentlyPlaying
                ? "bg-blue-950/40 border-blue-500/80 text-white"
                : !isIncluded
                  ? "opacity-60 hover:opacity-95 bg-zinc-950/50 border-zinc-800/60"
                  : "bg-zinc-900/55 hover:bg-zinc-800/80 border-zinc-800/80 hover:border-zinc-700"
          }`}
          title={`Click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}`}
        >
          {actionCtx.showCheckboxes && (
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => actionCtx.onToggleIncludeCheckbox?.(video, e)}
              className="p-0.5 mt-1 shrink-0 cursor-pointer"
              title={isIncluded ? "Included (click to exclude)" : "Excluded (click to include)"}
            >
              {isIncluded ? (
                <CheckSquare className="w-4 h-4 text-emerald-400" />
              ) : (
                <Square className="w-4 h-4 text-zinc-500" />
              )}
            </button>
          )}
          <div
            style={{ width: `${thumbWidth}px`, height: `${thumbH}px` }}
            className="shrink-0 rounded overflow-hidden border border-zinc-800 mt-0.5"
          >
            <MediaThumbnail
              video={video}
              className={`w-full h-full ${watchStatus === "watched" ? "grayscale opacity-45" : ""}`}
              compact
            />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-medium text-zinc-100 group-hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
                {video.name}
              </div>
              {watchStatus === "watched" && <WatchedMark size="small" onRewatch={handleRewatch} />}
              {isSelected && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[9px] font-mono font-bold uppercase">
                  {isCurrentlyPlaying ? "Playing" : "Selected"}
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>{isPic ? "Photo" : formatDuration(video.duration || 0)}</span>
              <span>·</span>
              <span>{formatBytes(video.size || 0)}</span>
              {res && (
                <>
                  <span>·</span>
                  <span>
                    {res.width}×{res.height}
                  </span>
                </>
              )}
              {fps && (
                <>
                  <span>·</span>
                  <span>{fps.toFixed(fps % 1 === 0 ? 0 : 2)} fps</span>
                </>
              )}
              {codec && (
                <>
                  <span>·</span>
                  <span className="uppercase">{codec}</span>
                </>
              )}
            </div>
            <div className="text-[10px] font-mono text-zinc-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>{formatDateTakenDisplay(dateTakenMs)}</span>
              <span className={`inline-flex items-center gap-0.5 ${gpsText ? "text-emerald-400" : "text-zinc-500"}`}>
                <MapPin className="w-2.5 h-2.5 shrink-0" />
                <span>{gpsText || "N/A"}</span>
              </span>
              {camera && <span className="text-zinc-400">{camera}</span>}
            </div>
            {folderPath && (
              <div className="text-[10px] font-mono text-zinc-600 whitespace-normal break-words [overflow-wrap:anywhere] leading-tight">
                {folderPath}
              </div>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        ref={rowRef}
        role="button"
        tabIndex={0}
        data-browser-video-id={video.id}
        data-explorer-item-id={video.id}
        onClick={handleRowClick}
        onDoubleClick={() => actionCtx.onExplorerDoubleClick?.(video)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onSelect(video);
          }
        }}
        onContextMenu={handleContext}
        className={`group grid ${
          actionCtx.showCheckboxes
            ? "grid-cols-[36px_auto_minmax(220px,2.2fr)_145px_105px_72px_125px_85px_88px_160px_130px]"
            : "grid-cols-[auto_minmax(220px,2.2fr)_145px_105px_72px_125px_85px_88px_160px_130px]"
        } items-start gap-2.5 px-3 py-2 border-b border-zinc-800/70 text-left text-xs transition-colors cursor-pointer ${
          isSelected
            ? "bg-blue-950/60 border-l-4 border-l-blue-500 text-white"
            : isLastViewed
              ? "bg-sky-950/35 border-l-4 border-l-sky-400 text-white"
              : isCurrentlyPlaying
                ? "bg-blue-950/35 border-l-4 border-l-blue-500 text-white"
                : !isIncluded
                  ? "opacity-60 hover:opacity-95 bg-zinc-950/50 text-zinc-400 border-l-4 border-l-transparent"
                  : "hover:bg-zinc-900/90 text-zinc-200 border-l-4 border-l-transparent"
        }`}
        title={
          actionCtx.explorerMode
            ? `Click to select (Ctrl / Shift / Ctrl+Shift) · Double-click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}`
            : `Click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}\nRight-click for file actions`
        }
      >
        {actionCtx.showCheckboxes && (
          <div
            className="flex items-center justify-center pt-1"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => actionCtx.onToggleIncludeCheckbox?.(video, e)}
              className="p-0.5 rounded cursor-pointer transition-colors"
              title={
                isIncluded
                  ? "Included in Album (Click to exclude; toggles all selected items if multi-selected)"
                  : "Excluded from Album (Click to include)"
              }
            >
              {isIncluded ? (
                <CheckSquare className="w-4 h-4 text-emerald-400" />
              ) : (
                <Square className="w-4 h-4 text-zinc-600 hover:text-zinc-300" />
              )}
            </button>
          </div>
        )}

        <div
          style={{ width: `${thumbWidth}px`, height: `${thumbH}px` }}
          className="shrink-0 rounded overflow-hidden border border-zinc-800"
        >
          <MediaThumbnail
              video={video}
              className={`w-full h-full ${watchStatus === "watched" ? "grayscale opacity-45" : ""}`}
              compact
            />
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex items-start gap-1.5 flex-wrap">
            <span className="font-medium text-zinc-100 group-hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
              {video.name}
            </span>
            {isLastViewed && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-blue-950 border border-blue-500/60 text-blue-300 text-[9px] font-mono font-bold uppercase flex items-center gap-1">
                <Target className="w-2.5 h-2.5" />
                <span>LAST VIEWED</span>
              </span>
            )}
            {watchStatus === "watched" && <WatchedMark size="small" onRewatch={handleRewatch} />}
            {!isIncluded && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-red-950/75 border border-red-800/60 text-red-300 text-[9px] font-mono font-bold uppercase">
                Excluded
              </span>
            )}
            <div className="ml-auto opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity shrink-0">
              {actionCtx.onPreviewVideo && (
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    actionCtx.onPreviewVideo?.(video, 0);
                  }}
                  className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer"
                  title="Preview in side player"
                >
                  <Eye className="w-2.5 h-2.5" />
                </button>
              )}
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(video);
                }}
                className="p-1 rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                title="Play in Main Player"
              >
                <Play className="w-2.5 h-2.5 fill-current" />
              </button>
            </div>
          </div>
          {folderPath && (
            <div className="text-[10px] font-mono text-zinc-500 whitespace-normal break-words [overflow-wrap:anywhere] leading-tight">
              {folderPath}
            </div>
          )}
        </div>

        <div className="text-[11px] font-mono text-zinc-300 tabular-nums whitespace-normal break-words leading-snug">
          {formatDateTakenDisplay(dateTakenMs)}
        </div>

        <div className="text-[11px] font-mono text-zinc-300 tabular-nums">
          {res ? `${res.width} × ${res.height}` : "--"}
        </div>

        <div className="text-[11px] font-mono text-zinc-300 tabular-nums">
          {isPic ? "IMG" : fps ? `${fps.toFixed(fps % 1 === 0 ? 0 : 2)} fps` : "--"}
        </div>

        <div className="text-[11px] font-mono text-zinc-400 tabular-nums whitespace-normal break-words leading-snug">
          <div>{codec ? codec.toUpperCase() : "--"}</div>
          {bitrate ? (
            <div className="text-[10px] text-zinc-500">
              {bitrate.toLocaleString()} kb/s
            </div>
          ) : null}
        </div>

        <div className="text-[11px] font-mono text-zinc-300 tabular-nums">
          {isPic ? "PHOTO" : formatDuration(video.duration || 0)}
        </div>

        <div className="text-[11px] font-mono text-zinc-300 tabular-nums">
          {formatBytes(video.size || 0)}
        </div>

        <div className="text-[11px] font-mono tabular-nums whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
          {gpsText ? (
            <span className="inline-flex items-start gap-1 text-emerald-300">
              <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
              <span>{gpsText}</span>
            </span>
          ) : (
            <span className="text-zinc-500">N/A</span>
          )}
        </div>

        <div className="text-[11px] font-mono text-zinc-400 whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
          {camera || "--"}
        </div>
      </div>
    );
  },
);
DetailedMediaRow.displayName = "DetailedMediaRow";

const FilmstripMediaRow: React.FC<{
  video: VideoFile;
  albumId?: string;
  variant: "sidebar" | "player";
  stripHeight: number;
  preferredTileWidth?: number;
  isSelected: boolean;
  isCurrentlyPlaying: boolean;
  isLastViewed?: boolean;
  isActivePreview?: boolean;
  previewCurrentTime?: number;
  previewDuration?: number;
  onSelect: (v: VideoFile, offsetSec?: number) => void;
  openContextMenu: ReturnType<typeof useContextMenu>["openContextMenu"];
  actionCtx: ExplorerItemActionCtx;
}> = React.memo(
  ({
    video,
    albumId,
    variant,
    stripHeight,
    preferredTileWidth,
    isSelected,
    isCurrentlyPlaying,
    isLastViewed = false,
    isActivePreview = false,
    previewCurrentTime = 0,
    previewDuration = 0,
    onSelect,
    openContextMenu,
    actionCtx,
  }) => {
    const rowRef = useRef<HTMLDivElement | null>(null);
    const details = useLazyMediaDetails(video, rowRef, true);
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const dateTakenMs = getEffectiveDateTakenMs(video, details);
    const res = getEffectiveResolution(video, details);
    const fps = getEffectiveFps(video, details);
    const gpsText = getEffectiveLocationText(video, details);
    const folderPath = formatWindowsPath(getMediaFolderPath(video));
    const isIncluded = !video.excluded;
    const watchStatus = useWatchStatus(video);
    const handleRewatch = () => {
      startOverByHand(video);
      onSelect(video);
    };

    const handleCardClick = (e: React.MouseEvent) => {
      if (actionCtx.explorerMode && actionCtx.onExplorerClick) {
        actionCtx.onExplorerClick(e, video);
      } else if ((e.ctrlKey || e.metaKey || e.shiftKey) && actionCtx.onExplorerClick) {
        actionCtx.onExplorerClick(e, video);
      }
    };

    const handleContextMenu = (e: React.MouseEvent) => {
      const targetVids =
        actionCtx.selectedCount > 1 && isSelected
          ? actionCtx.selectedVideosForContext
          : [video];
      const extraActions: any[] = [];
      if (actionCtx.onBatchInclude) {
        if (targetVids.length > 1) {
          extraActions.push(
            {
              id: "folder-batch-include",
              label: `Include Selected (${targetVids.length})`,
              icon: "check",
              accent: "emerald",
              onClick: () => actionCtx.onBatchInclude?.(targetVids, true),
            },
            {
              id: "folder-batch-exclude",
              label: `Exclude Selected (${targetVids.length})`,
              icon: "square",
              accent: "red",
              onClick: () => actionCtx.onBatchInclude?.(targetVids, false),
            },
          );
        } else {
          extraActions.push({
            id: "folder-toggle-exclude",
            label: video.excluded ? "Include in Album" : "Exclude from Album",
            icon: video.excluded ? "check" : "square",
            accent: video.excluded ? "emerald" : "red",
            onClick: () => actionCtx.onBatchInclude?.([video], Boolean(video.excluded)),
          });
        }
      }
      if (actionCtx.onBatchChangeDateTaken) {
        extraActions.push({
          id: "folder-batch-date-taken",
          label:
            targetVids.length > 1
              ? `Change Date Taken (${targetVids.length} selected)…`
              : "Change Date Taken…",
          icon: "clock",
          accent: "blue",
          dividerBefore: true,
          onClick: () => actionCtx.onBatchChangeDateTaken?.(targetVids),
        });
      }
      if (actionCtx.onBatchOffset) {
        extraActions.push({
          id: "folder-batch-offset",
          label:
            targetVids.length > 1
              ? `Adjust Time Offset (${targetVids.length} selected)…`
              : "Adjust Time Offset…",
          icon: "clock",
          accent: "amber",
          onClick: () => actionCtx.onBatchOffset?.(targetVids),
        });
      }
      if (actionCtx.onBatchRife && targetVids.some((tv) => !isPhoto(tv.file as any))) {
        extraActions.push({
          id: "folder-batch-rife",
          label: `Export Selected (${targetVids.length}) with RIFE…`,
          icon: "rife",
          accent: "blue",
          onClick: () => actionCtx.onBatchRife?.(targetVids),
        });
      }

      extraActions.push(...watchedMenuActions(targetVids));

      openContextMenu(e, {
        type: "file",
        path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(video)),
        name: video.name,
        mediaType: isPic ? "photo" : "video",
        video,
        albumId,
        selectedCount: targetVids.length,
        selectedVideos: targetVids,
        sourceView: `album-browser-filmstrip-${variant}`,
        onPlayPrimary: () => onSelect(video, 0),
        extraActions: extraActions.length > 0 ? extraActions : undefined,
      });
    };

    return (
      <div
        ref={rowRef}
        data-browser-video-id={video.id}
        data-explorer-item-id={video.id}
        onClick={handleCardClick}
        onDoubleClick={() => actionCtx.onExplorerDoubleClick?.(video)}
        onContextMenu={handleContextMenu}
        className={`rounded-xl border p-2.5 space-y-2 transition-colors cursor-pointer ${
          isActivePreview
            ? "bg-blue-950/45 border-blue-500 ring-1 ring-blue-500/60"
            : isSelected
              ? "bg-blue-950/45 border-blue-500 ring-1 ring-blue-500/50"
              : isLastViewed
                ? "bg-sky-950/30 border-sky-400/70"
                : isCurrentlyPlaying
                  ? "bg-blue-950/30 border-blue-500/80"
                  : !isIncluded
                    ? "opacity-60 hover:opacity-95 bg-zinc-950/50 border-zinc-800/70"
                    : "bg-zinc-900/60 border-zinc-800/80 hover:border-zinc-700"
        }`}
      >
        {/* Header Metadata Strip */}
        <div className="flex items-start justify-between gap-2.5">
          {actionCtx.showCheckboxes && (
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => actionCtx.onToggleIncludeCheckbox?.(video, e)}
              className="p-0.5 mt-0.5 rounded cursor-pointer shrink-0"
              title={
                isIncluded
                  ? "Included in Album (Click to exclude; toggles all selected items if multi-selected)"
                  : "Excluded from Album (Click to include)"
              }
            >
              {isIncluded ? (
                <CheckSquare className="w-4 h-4 text-emerald-400" />
              ) : (
                <Square className="w-4 h-4 text-zinc-500 hover:text-zinc-300" />
              )}
            </button>
          )}

          <div
            onClick={(e) => {
              if (!actionCtx.explorerMode) {
                e.stopPropagation();
                onSelect(video, 0);
              }
            }}
            className="min-w-0 flex-1 cursor-pointer space-y-1"
            title={
              actionCtx.explorerMode
                ? `Click to select (Ctrl/Shift for multi-select) · Double-click to play "${video.name}"`
                : `Click to play "${video.name}" from start\n${getMediaFullNormalizedPath(video)}`
            }
          >
            <div className="flex items-start gap-2 flex-wrap">
              <span
                className={`text-xs font-semibold hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug ${
                  watchStatus === "watched" ? "text-zinc-500" : "text-zinc-100"
                }`}
              >
                {video.name}
              </span>
              {isLastViewed && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-blue-950 border border-blue-500/60 text-blue-300 text-[9px] font-mono font-bold uppercase flex items-center gap-1">
                  <Target className="w-2.5 h-2.5" />
                  <span>LAST VIEWED</span>
                </span>
              )}
              {!isIncluded && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-red-950/75 border border-red-800/60 text-red-300 text-[9px] font-mono font-bold uppercase">
                  Excluded
                </span>
              )}
              {!actionCtx.explorerMode && isSelected && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[9px] font-mono font-bold uppercase flex items-center gap-1">
                  <Check className="w-2.5 h-2.5" />
                  <span>{isCurrentlyPlaying ? "Playing / Selected" : "Selected"}</span>
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono text-zinc-400 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
              <span className="text-zinc-200">
                {isPic ? "PHOTO" : formatDuration(video.duration || 0)}
              </span>
              <span>{formatBytes(video.size || 0)}</span>
              <span>{formatDateTakenDisplay(dateTakenMs)}</span>
              {res && (
                <span>
                  {res.width}×{res.height}
                </span>
              )}
              {fps && <span>{fps.toFixed(fps % 1 === 0 ? 0 : 2)} fps</span>}
              <span className={`inline-flex items-center gap-0.5 ${gpsText ? "text-emerald-300" : "text-zinc-500"}`}>
                <MapPin className="w-2.5 h-2.5 shrink-0" />
                <span>{gpsText || "N/A"}</span>
              </span>
              {folderPath && (
                <span className="text-zinc-500 whitespace-normal break-words [overflow-wrap:anywhere]">
                  {folderPath}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {actionCtx.onPreviewVideo && (
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  actionCtx.onPreviewVideo?.(video, 0);
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
                title="Preview in side panel"
              >
                <Eye className="w-3 h-3" />
                {!variant || variant === "player" ? <span className="hidden sm:inline">Preview</span> : null}
              </button>
            )}
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(video, 0);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600/85 hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer transition-colors"
              title={
                watchStatus === "rerun"
                  ? "You have finished this one and are watching it again. Plays from where you left off."
                  : "Play, from where you left off if there is a saved position"
              }
            >
              {watchStatus === "rerun" ? (
                <RotateCcw className="w-3 h-3" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>{watchStatus === "rerun" ? "Rerun" : "Play"}</span>
            </button>
          </div>
        </div>

        {/* Interactive Click-to-Seek Filmstrip */}
        <AlbumFilmstripBar
          video={video}
          stripHeight={stripHeight}
          preferredTileWidth={preferredTileWidth}
          isSelected={isSelected}
          isActivePreview={isActivePreview}
          previewCurrentTime={previewCurrentTime}
          previewDuration={previewDuration}
          onResume={(vid) => onSelect(vid, 0)}
          onRewatch={handleRewatch}
          onSeekClick={(vid, frac) => {
            if (actionCtx.explorerMode && actionCtx.onPreviewVideo) {
              actionCtx.onPreviewVideo(vid, frac);
            } else {
              const total = vid.duration || 0;
              const offsetSec = !isPic && total > 0 ? frac * total : 0;
              onSelect(vid, offsetSec);
            }
          }}
        />
      </div>
    );
  },
);
FilmstripMediaRow.displayName = "FilmstripMediaRow";

// Read from the element itself: this view may be in its own window.
const fullscreenElementOf = (el: Element | null): Element | null =>
  (el?.getRootNode() as Document | undefined)?.fullscreenElement ?? null;

export default function AlbumDirectoryBrowser({
  album,
  videos,
  activePlayingVideo,
  onSelectMedia,
  variant = "player",
  explorerMode = false,
  includePhotos = false,
  onTogglePhotos,
  searchQuery: externalSearchQuery,
  onSearchQueryChange,
  isVisible = true,
  isActive,
  folderFilterContext,
  onToggleExclude,
  onBatchToggleExclude,
  onUpdateVideo,
  onBatchUpdateVideos,
  onChangeDateTaken,
  lastViewedVideoId,
  lastPlayedVideoName,
  listFocusSeq = 0,
  volume = 1,
  onVolumeChange,
  minScrubThumbnailSize = 30,
  onChangeMinScrubThumbnailSize,
  authorizedDrives,
  cinema,
}: AlbumDirectoryBrowserProps) {
  const surfaceWin = useSurfaceWindow();
  const effectiveVisible = isActive !== undefined ? isActive : isVisible;
  const showIncludeControls = explorerMode || Boolean(onToggleExclude || onBatchToggleExclude);
  const isSidebar = variant === "sidebar";
  const { openContextMenu } = useContextMenu();
  const sessionKey = `${album?.id || "__none__"}:${variant}`;
  const initialSnap = browserSessionStateMap.get(sessionKey);

  const [viewMode, setViewMode] = useState<BrowserViewMode>(
    () => initialSnap?.viewMode ?? getSavedViewMode(variant),
  );
  const isCinema = viewMode === "cinema" && cinema !== undefined;

  const [gridThumbSize, setGridThumbSize] = useState<number>(() => {
    const fallback = isSidebar ? 124 : 210;
    const saved = parseInt(
      safeLocalStorage.getItem(`${LS_BROWSER_GRID_SIZE}_${variant}`) ||
        String(fallback),
      10,
    );
    return !isNaN(saved) && saved >= 96 && saved <= 380 ? saved : fallback;
  });

  const [listThumbSize, setListThumbSize] = useState<number>(() => {
    const fallback = isSidebar ? 48 : 72;
    const saved = parseInt(
      safeLocalStorage.getItem(`${LS_BROWSER_LIST_SIZE}_${variant}`) ||
        String(fallback),
      10,
    );
    return !isNaN(saved) && saved >= 32 && saved <= 140 ? saved : fallback;
  });

  const [syncedScrubWidth, setSyncedScrubWidth] = useState<number>(minScrubThumbnailSize || 30);
  useEffect(() => {
    setSyncedScrubWidth(minScrubThumbnailSize || 30);
  }, [minScrubThumbnailSize]);

  useEffect(() => {
    const onScrubWidthChange = (e: Event) => {
      const next = Number((e as CustomEvent)?.detail);
      if (Number.isFinite(next) && next >= 5) {
        setSyncedScrubWidth(next);
      }
    };
    window.addEventListener(SCRUB_THUMB_WIDTH_EVENT, onScrubWidthChange as EventListener);
    return () => window.removeEventListener(SCRUB_THUMB_WIDTH_EVENT, onScrubWidthChange as EventListener);
  }, []);

  const [filmstripHeight, setFilmstripHeight] = useState<number>(() => {
    const fallback = isSidebar ? 52 : 76;
    const saved = parseInt(
      safeLocalStorage.getItem(`${LS_BROWSER_FILMSTRIP_HEIGHT}_${variant}`) ||
        String(fallback),
      10,
    );
    return !isNaN(saved) && saved >= 40 && saved <= 180 ? saved : fallback;
  });

  // When Gapless Scrub Bar thumbnail width changes interactively, scale Folder View filmstrip bars proportionally
  const mountedScrubSyncRef = useRef(false);
  const lastAppliedScrubWRef = useRef<number>(minScrubThumbnailSize || 30);
  useEffect(() => {
    if (!mountedScrubSyncRef.current) {
      mountedScrubSyncRef.current = true;
      lastAppliedScrubWRef.current = syncedScrubWidth;
      return;
    }
    if (lastAppliedScrubWRef.current === syncedScrubWidth) return;
    lastAppliedScrubWRef.current = syncedScrubWidth;
    if (syncedScrubWidth >= 48) {
      const derivedH = Math.max(40, Math.min(180, Math.round(syncedScrubWidth / (16 / 9))));
      setFilmstripHeight(derivedH);
    }
  }, [syncedScrubWidth]);

  const effectiveScrubTileWidth = syncedScrubWidth >= 48 ? syncedScrubWidth : undefined;

  const [selectedDrive, setSelectedDrive] = useState<string>(
    () => initialSnap?.selectedDrive ?? "ALL",
  );
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(
    () => initialSnap?.selectedFolderKey ?? null,
  );
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(
    () => initialSnap?.includeSubfolders ?? true,
  );
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>(
    () => initialSnap?.expandedKeys ?? {},
  );
  const [internalSearch, setInternalSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<SortBy>(() => initialSnap?.sortBy ?? "name");
  const [sortAsc, setSortAsc] = useState<boolean>(() => initialSnap?.sortAsc ?? true);
  const [filters, setFilters] = useState<BrowserFilterState>(
    () => initialSnap?.filters ?? DEFAULT_FILTERS,
  );
  const [filtersExpanded, setFiltersExpanded] = useState<boolean>(
    () => initialSnap?.filtersExpanded ?? false,
  );
  const [lastSelectedVideoId, setLastSelectedVideoId] = useState<string | null>(
    () => initialSnap?.lastSelectedVideoId ?? null,
  );

  // Trigger memo recomputation cleanly when background metadata probe completes
  const [detailsTick, setDetailsTick] = useState<number>(0);
  useEffect(() => {
    let rafId: number | null = null;
    const onDetailsUpdate = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        setDetailsTick((n) => n + 1);
      });
    };
    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetailsUpdate);
    return () => {
      window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetailsUpdate);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  const searchValue =
    externalSearchQuery !== undefined ? externalSearchQuery : internalSearch;
  const setSearchValue = useCallback(
    (q: string) => {
      if (onSearchQueryChange) onSearchQueryChange(q);
      else setInternalSearch(q);
    },
    [onSearchQueryChange],
  );

  const treeContainerRef = useRef<HTMLDivElement | null>(null);
  const mediaContainerRef = useRef<HTMLDivElement | null>(null);
  const [mediaScrollerEl, setMediaScrollerEl] = useState<HTMLDivElement | null>(null);
  const virtuosoListRef = useRef<VirtuosoHandle | null>(null);
  const virtuosoGridRef = useRef<VirtuosoGridHandle | null>(null);
  const attachMediaScrollerRef = useCallback((el: HTMLElement | Window | null) => {
    const div = el instanceof HTMLDivElement ? el : null;
    mediaContainerRef.current = div;
    setMediaScrollerEl((prev) => (prev === div ? prev : div));
  }, []);
  const savedScrollRef = useRef<{ tree: number; media: number }>({
    tree: initialSnap?.treeScrollTop ?? 0,
    media: initialSnap?.mediaScrollTop ?? 0,
  });

  // Persist current browser snapshot into browserSessionStateMap whenever state changes
  const persistSessionSnapshot = useCallback(
    (overrides?: Partial<BrowserSessionSnapshot>) => {
      if (!album?.id) return;
      const key = `${album.id}:${variant}`;
      const existing = browserSessionStateMap.get(key);
      browserSessionStateMap.set(key, {
        selectedDrive,
        selectedFolderKey,
        includeSubfolders,
        expandedKeys,
        viewMode,
        sortBy,
        sortAsc,
        filters,
        filtersExpanded,
        lastSelectedVideoId,
        treeScrollTop:
          treeContainerRef.current?.scrollTop ??
          savedScrollRef.current.tree ??
          existing?.treeScrollTop ??
          0,
        mediaScrollTop:
          mediaContainerRef.current?.scrollTop ??
          savedScrollRef.current.media ??
          existing?.mediaScrollTop ??
          0,
        ...overrides,
      });
    },
    [
      album?.id,
      variant,
      selectedDrive,
      selectedFolderKey,
      includeSubfolders,
      expandedKeys,
      viewMode,
      sortBy,
      sortAsc,
      filters,
      filtersExpanded,
      lastSelectedVideoId,
    ],
  );

  useEffect(() => {
    persistSessionSnapshot();
  }, [persistSessionSnapshot]);

  // Load saved snapshot when switching between albums cleanly without resetting previously visited albums
  const prevAlbumIdRef = useRef<string | null | undefined>(album?.id);
  useEffect(() => {
    if (prevAlbumIdRef.current === album?.id) return;
    prevAlbumIdRef.current = album?.id;
    const snap = album?.id
      ? browserSessionStateMap.get(`${album.id}:${variant}`)
      : undefined;
    setSelectedDrive(snap?.selectedDrive ?? "ALL");
    setSelectedFolderKey(snap?.selectedFolderKey ?? null);
    setIncludeSubfolders(snap?.includeSubfolders ?? true);
    setExpandedKeys(snap?.expandedKeys ?? {});
    if (snap?.viewMode) setViewMode(snap.viewMode);
    setSortBy(snap?.sortBy ?? "name");
    setSortAsc(snap?.sortAsc ?? true);
    setFilters(snap?.filters ?? DEFAULT_FILTERS);
    setFiltersExpanded(snap?.filtersExpanded ?? false);
    setLastSelectedVideoId(snap?.lastSelectedVideoId ?? null);
    savedScrollRef.current = {
      tree: snap?.treeScrollTop ?? 0,
      media: snap?.mediaScrollTop ?? 0,
    };
    requestAnimationFrame(() => {
      if (treeContainerRef.current) {
        treeContainerRef.current.scrollTop = savedScrollRef.current.tree;
      }
      if (mediaContainerRef.current) {
        mediaContainerRef.current.scrollTop = savedScrollRef.current.media;
      }
    });
  }, [album?.id, variant]);

  // Restore exact scrollTop when returning to visible state (e.g. clicking "Album Folders" after watching a video)
  const restoreScrollPositions = useCallback(() => {
    const snap = album?.id
      ? browserSessionStateMap.get(`${album.id}:${variant}`)
      : undefined;
    const targetTree = savedScrollRef.current.tree || snap?.treeScrollTop || 0;
    const targetMedia = savedScrollRef.current.media || snap?.mediaScrollTop || 0;

    const apply = () => {
      if (treeContainerRef.current && targetTree > 0) {
        treeContainerRef.current.scrollTop = targetTree;
      }
      if (mediaContainerRef.current && targetMedia > 0) {
        mediaContainerRef.current.scrollTop = targetMedia;
      }
    };

    requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(() => {
        apply();
      });
    });
  }, [album?.id, variant]);

  const wasVisibleRef = useRef<boolean>(effectiveVisible);
  useEffect(() => {
    if (effectiveVisible && !wasVisibleRef.current) {
      restoreScrollPositions();
    }
    wasVisibleRef.current = effectiveVisible;
  }, [effectiveVisible, restoreScrollPositions]);

  // Also restore scroll position on initial mount if remounted
  useEffect(() => {
    if (effectiveVisible) restoreScrollPositions();
  }, []);

  useEffect(() => {
    safeLocalStorage.setItem(`${LS_BROWSER_VIEW_MODE}_${variant}`, viewMode);
  }, [viewMode, variant]);
  useEffect(() => {
    safeLocalStorage.setItem(`${LS_BROWSER_GRID_SIZE}_${variant}`, String(gridThumbSize));
  }, [gridThumbSize, variant]);
  useEffect(() => {
    safeLocalStorage.setItem(`${LS_BROWSER_LIST_SIZE}_${variant}`, String(listThumbSize));
  }, [listThumbSize, variant]);
  useEffect(() => {
    safeLocalStorage.setItem(
      `${LS_BROWSER_FILMSTRIP_HEIGHT}_${variant}`,
      String(filmstripHeight),
    );
  }, [filmstripHeight, variant]);

  // Non-passive mouse-wheel thumbnail resizing (only for Thumbnails / Detailed cards — NEVER changes Filmstrip bar height)
  useEffect(() => {
    const el = mediaScrollerEl;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (viewMode === "filmstrip") return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-thumb-zoom-target="true"]')) return;
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (viewMode === "thumbnails") {
        const delta = e.deltaY < 0 ? 16 : -16;
        setGridThumbSize((prev) => Math.max(96, Math.min(380, prev + delta)));
      } else if (viewMode === "detailed") {
        const delta = e.deltaY < 0 ? 6 : -6;
        setListThumbSize((prev) => Math.max(32, Math.min(140, prev + delta)));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewMode, mediaScrollerEl]);

  // Build hierarchical Drive -> Configured Source Roots -> Subfolder Tree
  const { driveKeys, treeNodes, folderItemsMap, driveItemsMap } = useMemo(() => {
    const rules = (album?.directories || []).map((raw) => {
      const parsed = stripRulePrefix(raw);
      return {
        raw,
        ...parsed,
        driveKey: extractDriveKey(parsed.cleanPath),
      };
    });

    const dItemsMap = new Map<string, VideoFile[]>();
    const fItemsMap = new Map<string, VideoFile[]>();
    const dIncludedMap = new Map<string, number>();
    const fIncludedMap = new Map<string, number>();
    const driveSet = new Set<string>();
    const rootRulesByDrive = new Map<string, string[]>();

    for (const r of rules) {
      driveSet.add(r.driveKey);
      const list = rootRulesByDrive.get(r.driveKey) || [];
      if (!list.includes(r.cleanPath)) list.push(r.cleanPath);
      rootRulesByDrive.set(r.driveKey, list);
    }

    for (const v of videos) {
      if (!showIncludeControls && v.excluded) continue;
      const fullPath = getMediaFullNormalizedPath(v);
      let folderPath = getMediaFolderPath(v);
      const matchedRule = rules.find((r) =>
        doesMediaBelongToRule(fullPath, r.cleanPath, r.isFileRule),
      );

      let driveKey = extractDriveKey(fullPath);
      if (driveKey === "Sources" && matchedRule) {
        driveKey = matchedRule.driveKey;
      }
      if (!folderPath && matchedRule) {
        folderPath = matchedRule.isFileRule
          ? matchedRule.cleanPath.split("\\").slice(0, -1).join("\\") ||
            matchedRule.cleanPath
          : matchedRule.cleanPath;
      }
      if (!folderPath) {
        folderPath = driveKey === "Sources" ? "Unassigned" : `${driveKey}\\`;
      }

      driveSet.add(driveKey);
      const dList = dItemsMap.get(driveKey) || [];
      dList.push(v);
      dItemsMap.set(driveKey, dList);
      if (!v.excluded) {
        dIncludedMap.set(driveKey, (dIncludedMap.get(driveKey) || 0) + 1);
      }

      const folderKey = normalizePathSlashes(folderPath).toLowerCase();
      const fList = fItemsMap.get(folderKey) || [];
      fList.push(v);
      fItemsMap.set(folderKey, fList);
      if (!v.excluded) {
        fIncludedMap.set(folderKey, (fIncludedMap.get(folderKey) || 0) + 1);
      }
    }

    const sortedDrives = Array.from(driveSet).sort((a, b) => a.localeCompare(b));
    const roots: FolderTreeNode[] = sortedDrives.map((driveKey) => {
      const configuredRoots = rootRulesByDrive.get(driveKey) || [];
      const driveVideos = dItemsMap.get(driveKey) || [];
      const driveIncluded = dIncludedMap.get(driveKey) || 0;
      const nodeMap = new Map<string, FolderTreeNode>();

      const driveNode: FolderTreeNode = {
        key: `drive:${driveKey}`,
        name: driveKey === "Sources" ? "Sources" : `Drive ${driveKey}`,
        fullDisplayPath: driveKey === "Sources" ? "All Sources" : `${driveKey}\\`,
        driveKey,
        isDriveRoot: true,
        directCount: 0,
        recursiveCount: driveVideos.length,
        directIncludedCount: 0,
        recursiveIncludedCount: driveIncluded,
        children: [],
      };

      const ensureFolderChain = (rawFolderPath: string, isConfigured: boolean) => {
        const clean = rawFolderPath.replace(/\//g, "\\").replace(/\\+$/, "");
        if (!clean) return;
        const segments = clean.split("\\").filter(Boolean);
        let accDisplay = "";
        let parentNode = driveNode;

        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          if (
            i === 0 &&
            /^[A-Za-z]:$/.test(seg) &&
            seg.toUpperCase() === driveKey.toUpperCase()
          ) {
            accDisplay = seg;
            continue;
          }
          accDisplay = accDisplay ? `${accDisplay}\\${seg}` : seg;
          const nodeKey = normalizePathSlashes(accDisplay).toLowerCase();
          let node = nodeMap.get(nodeKey);
          if (!node) {
            node = {
              key: nodeKey,
              name: seg,
              fullDisplayPath: accDisplay,
              driveKey,
              isConfiguredRoot: isConfigured && i === segments.length - 1,
              directCount: (fItemsMap.get(nodeKey) || []).length,
              recursiveCount: 0,
              directIncludedCount: fIncludedMap.get(nodeKey) || 0,
              recursiveIncludedCount: 0,
              children: [],
            };
            nodeMap.set(nodeKey, node);
            parentNode.children.push(node);
          } else if (isConfigured && i === segments.length - 1) {
            node.isConfiguredRoot = true;
          }
          parentNode = node;
        }
      };

      for (const rPath of configuredRoots) {
        const cleanRule = rPath.replace(/\\+$/, "");
        const isFile = /\.[a-z0-9]{2,5}$/i.test(cleanRule);
        const folderPart = isFile
          ? cleanRule.split("\\").slice(0, -1).join("\\") || cleanRule
          : cleanRule;
        ensureFolderChain(folderPart, true);
      }

      for (const [, list] of fItemsMap.entries()) {
        if (list.length === 0) continue;
        const sampleFull = getMediaFolderPath(list[0]);
        const itemDrive = extractDriveKey(sampleFull);
        if (itemDrive === driveKey || (itemDrive === "Sources" && driveKey === "Sources")) {
          ensureFolderChain(sampleFull, false);
        }
      }

      const computeCounts = (node: FolderTreeNode): { total: number; included: number } => {
        node.children.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true }),
        );
        let total = node.isDriveRoot ? 0 : node.directCount;
        let included = node.isDriveRoot ? 0 : node.directIncludedCount;
        for (const ch of node.children) {
          const childRes = computeCounts(ch);
          total += childRes.total;
          included += childRes.included;
        }
        node.recursiveCount = node.isDriveRoot
          ? Math.max(total, driveVideos.length)
          : total;
        node.recursiveIncludedCount = node.isDriveRoot
          ? Math.max(included, driveIncluded)
          : included;
        return { total, included };
      };
      computeCounts(driveNode);

      return driveNode;
    });

    return {
      driveKeys: sortedDrives,
      treeNodes: roots,
      folderItemsMap: fItemsMap,
      driveItemsMap: dItemsMap,
    };
  }, [album, videos, showIncludeControls]);

  // Base scoped items for current drive/folder
  const scopedBaseMedia = useMemo(() => {
    if (selectedFolderKey) {
      if (includeSubfolders) {
        const prefix = selectedFolderKey + "/";
        const combined: VideoFile[] = [];
        for (const [fKey, items] of folderItemsMap.entries()) {
          if (fKey === selectedFolderKey || fKey.startsWith(prefix)) {
            combined.push(...items);
          }
        }
        return combined;
      }
      return [...(folderItemsMap.get(selectedFolderKey) || [])];
    }
    if (selectedDrive !== "ALL") {
      return [...(driveItemsMap.get(selectedDrive) || [])];
    }
    return showIncludeControls ? [...videos] : videos.filter((v) => !v.excluded);
  }, [
    videos,
    showIncludeControls,
    selectedDrive,
    selectedFolderKey,
    includeSubfolders,
    folderItemsMap,
    driveItemsMap,
  ]);

  // If user is sorting/filtering by metadata (location, resolution, fps), gently probe items in scope
  const needsMetadataProbeInScope =
    effectiveVisible &&
    (sortBy === "location" ||
      sortBy === "resolution" ||
      sortBy === "fps" ||
      filters.gpsMode !== "any" ||
      filters.locationQuery.trim().length > 0);

  useEffect(() => {
    if (!needsMetadataProbeInScope || scopedBaseMedia.length === 0) return;
    const cap = Math.min(scopedBaseMedia.length, 160);
    for (let i = 0; i < cap; i++) {
      const item = scopedBaseMedia[i];
      if (!getCachedMediaDetails(item)) {
        void requestMediaFileDetails(item, false);
      }
    }
  }, [needsMetadataProbeInScope, scopedBaseMedia]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.mediaType !== "all") count++;
    if (filters.gpsMode !== "any") count++;
    if (filters.locationQuery.trim()) count++;
    if (filters.durationPreset !== "any") count++;
    if (filters.sizePreset !== "any") count++;
    if (filters.dateFrom || filters.dateTo) count++;
    return count;
  }, [filters]);

  // Filtered + Sorted media list
  const visibleMedia = useMemo(() => {
    if (isCinema) return NO_MEDIA;
    let list = [...scopedBaseMedia];

    // Media type filter
    if (filters.mediaType === "video") {
      list = list.filter((v) => !(isPhoto(v.file as any) || isPhoto(v.name)));
    } else if (filters.mediaType === "photo") {
      list = list.filter((v) => isPhoto(v.file as any) || isPhoto(v.name));
    }

    // GPS / Location filters
    const locQ = filters.locationQuery.trim().toLowerCase();
    if (filters.gpsMode !== "any" || locQ) {
      list = list.filter((v) => {
        const det = getCachedMediaDetails(v);
        const gpsStr = getEffectiveLocationText(v, det);
        if (filters.gpsMode === "has" && !gpsStr) return false;
        if (filters.gpsMode === "none" && Boolean(gpsStr)) return false;
        if (locQ) {
          const folder = getMediaFullNormalizedPath(v).toLowerCase();
          const gpsLower = gpsStr.toLowerCase();
          if (!gpsLower.includes(locQ) && !folder.includes(locQ)) return false;
        }
        return true;
      });
    }

    // Duration filter
    if (filters.durationPreset !== "any") {
      let minSec: number | null = null;
      let maxSec: number | null = null;
      if (filters.durationPreset === "short") maxSec = 30;
      else if (filters.durationPreset === "medium") {
        minSec = 30;
        maxSec = 120;
      } else if (filters.durationPreset === "long") {
        minSec = 120;
        maxSec = 600;
      } else if (filters.durationPreset === "xlong") {
        minSec = 600;
      } else if (filters.durationPreset === "custom") {
        const parsedMin = parseFloat(filters.durationMinSec);
        const parsedMax = parseFloat(filters.durationMaxSec);
        if (!isNaN(parsedMin) && parsedMin >= 0) minSec = parsedMin;
        if (!isNaN(parsedMax) && parsedMax >= 0) maxSec = parsedMax;
      }
      list = list.filter((v) => {
        const dur = v.duration || 0;
        if (minSec !== null && dur < minSec) return false;
        if (maxSec !== null && dur > maxSec) return false;
        return true;
      });
    }

    // File Size filter
    if (filters.sizePreset !== "any") {
      const MB = 1024 * 1024;
      let minBytes: number | null = null;
      let maxBytes: number | null = null;
      if (filters.sizePreset === "tiny") maxBytes = 10 * MB;
      else if (filters.sizePreset === "medium") {
        minBytes = 10 * MB;
        maxBytes = 100 * MB;
      } else if (filters.sizePreset === "large") {
        minBytes = 100 * MB;
        maxBytes = 1024 * MB;
      } else if (filters.sizePreset === "huge") {
        minBytes = 1024 * MB;
      } else if (filters.sizePreset === "custom") {
        const parsedMin = parseFloat(filters.sizeMinMb);
        const parsedMax = parseFloat(filters.sizeMaxMb);
        if (!isNaN(parsedMin) && parsedMin >= 0) minBytes = parsedMin * MB;
        if (!isNaN(parsedMax) && parsedMax >= 0) maxBytes = parsedMax * MB;
      }
      list = list.filter((v) => {
        const sz = v.size || 0;
        if (minBytes !== null && sz < minBytes) return false;
        if (maxBytes !== null && sz > maxBytes) return false;
        return true;
      });
    }

    // Date Taken range filter
    if (filters.dateFrom || filters.dateTo) {
      const fromMs = filters.dateFrom
        ? new Date(`${filters.dateFrom}T00:00:00`).getTime()
        : null;
      const toMs = filters.dateTo
        ? new Date(`${filters.dateTo}T23:59:59.999`).getTime()
        : null;
      list = list.filter((v) => {
        const det = getCachedMediaDetails(v);
        const taken = getEffectiveDateTakenMs(v, det);
        if (fromMs !== null && isFinite(fromMs) && taken < fromMs) return false;
        if (toMs !== null && isFinite(toMs) && taken > toMs) return false;
        return true;
      });
    }

    // Unified Search query (name, folder/path, GPS, codec, camera, resolution, date)
    const q = searchValue.trim().toLowerCase();
    if (q) {
      list = list.filter((v) => {
        const det = getCachedMediaDetails(v);
        const full = getMediaFullNormalizedPath(v).toLowerCase();
        if (v.name.toLowerCase().includes(q) || full.includes(q)) return true;
        const loc = getEffectiveLocationText(v, det).toLowerCase();
        if (loc && loc.includes(q)) return true;
        const cam = getEffectiveCameraModel(v, det).toLowerCase();
        if (cam && cam.includes(q)) return true;
        const codec = (det?.codec || "").toLowerCase();
        if (codec && codec.includes(q)) return true;
        const res = getEffectiveResolution(v, det);
        if (res) {
          const resStr = `${res.width}x${res.height}`;
          if (resStr.includes(q)) return true;
          if (q === "4k" && res.width >= 3840) return true;
          if ((q === "1080p" || q === "fhd") && res.height === 1080) return true;
        }
        const dateStr = formatDateTakenDisplay(
          getEffectiveDateTakenMs(v, det),
        ).toLowerCase();
        if (dateStr.includes(q)) return true;
        return false;
      });
    }

    // Multi-field sort
    list.sort((a, b) => {
      const detA = getCachedMediaDetails(a);
      const detB = getCachedMediaDetails(b);
      let cmp = 0;

      if (sortBy === "name") {
        cmp = a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        });
      } else if (sortBy === "date") {
        cmp =
          getEffectiveDateTakenMs(a, detA) - getEffectiveDateTakenMs(b, detB);
      } else if (sortBy === "size") {
        cmp = (a.size || 0) - (b.size || 0);
      } else if (sortBy === "duration") {
        cmp = (a.duration || 0) - (b.duration || 0);
      } else if (sortBy === "location") {
        const locA = getEffectiveLocationText(a, detA);
        const locB = getEffectiveLocationText(b, detB);
        if (locA && !locB) cmp = -1;
        else if (!locA && locB) cmp = 1;
        else if (!locA && !locB) cmp = 0;
        else cmp = locA.localeCompare(locB, undefined, { numeric: true });
      } else if (sortBy === "resolution") {
        const resA = getEffectiveResolution(a, detA)?.pixels ?? -1;
        const resB = getEffectiveResolution(b, detB)?.pixels ?? -1;
        cmp = resA - resB;
      } else if (sortBy === "fps") {
        const fpsA = getEffectiveFps(a, detA) ?? -1;
        const fpsB = getEffectiveFps(b, detB) ?? -1;
        cmp = fpsA - fpsB;
      }

      if (cmp === 0) {
        cmp = a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        });
        return cmp;
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [isCinema, scopedBaseMedia, filters, searchValue, sortBy, sortAsc, detailsTick]);

  const handleSortHeaderClick = useCallback(
    (field: SortBy) => {
      if (sortBy === field) {
        setSortAsc((prev) => !prev);
      } else {
        setSortBy(field);
        setSortAsc(field === "name" || field === "location");
      }
    },
    [sortBy],
  );

  // Capture scroll offsets + highlight selected video before navigating to playback
  const handleSelectItem = useCallback(
    (v: VideoFile, offsetSec?: number) => {
      const treeScrollTop = treeContainerRef.current?.scrollTop ?? 0;
      const mediaScrollTop = mediaContainerRef.current?.scrollTop ?? 0;
      savedScrollRef.current = { tree: treeScrollTop, media: mediaScrollTop };
      setLastSelectedVideoId(v.id);
      persistSessionSnapshot({
        lastSelectedVideoId: v.id,
        treeScrollTop,
        mediaScrollTop,
      });
      onSelectMedia(v, offsetSec);
    },
    [onSelectMedia, persistSessionSnapshot],
  );

  const effectiveSelectedVideoId =
    lastSelectedVideoId || activePlayingVideo?.id || null;

  // ========== Windows Explorer Multi-Selection, Batch Tools & Preview Player ==========
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const anchorIdRef = useRef<string | null>(null);
  const preRangeSelectionRef = useRef<Set<string>>(new Set());
  const isDraggingBoxRef = useRef(false);
  const dragBoxRef = useRef<{
    startX: number;
    startY: number;
    initialSelected: Set<string>;
    isCtrl: boolean;
  } | null>(null);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  // Batch modals state
  const [batchOffsetVideos, setBatchOffsetVideos] = useState<VideoFile[] | null>(null);
  const [batchOffsetInput, setBatchOffsetInput] = useState<string>("+0h");
  const [batchRifeVideos, setBatchRifeVideos] = useState<VideoFile[] | null>(null);
  const exportQueueSnapshot = useRifeExportQueue();
  const [highlightedVideoId, setHighlightedVideoId] = useState<string | null>(null);

  // Right-side preview player pane (for Explorer / Folders mode)
  const [previewPaneWidth, setPreviewPaneWidth] = useState<number>(() => {
    const saved = parseInt(safeLocalStorage.getItem("stitch_dvr_list_preview_width") || "420", 10);
    return !isNaN(saved) && saved >= 260 ? saved : 420;
  });
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const pendingPreviewSeekRef = useRef<{ videoId: string; frac?: number; sec?: number } | null>(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [isPreviewFullscreen, setIsPreviewFullscreen] = useState(false);
  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : 1);
  useEffect(() => {
    if (volume > 0) lastNonZeroVolumeRef.current = volume;
  }, [volume]);

  const closePreviewPanel = useCallback(() => {
    if (previewVideoRef.current) {
      try { previewVideoRef.current.pause(); } catch {}
    }
    if (previewContainerRef.current && fullscreenElementOf(previewContainerRef.current) === previewContainerRef.current) {
      surfaceWin.document.exitFullscreen?.().catch?.(() => {});
    }
    pendingPreviewSeekRef.current = null;
    setIsPreviewPlaying(false);
    setPreviewCurrentTime(0);
    setPreviewDuration(0);
    setActivePreviewId(null);
  }, []);

  useEffect(() => {
    if (!effectiveVisible && explorerMode) {
      closePreviewPanel();
    }
  }, [effectiveVisible, explorerMode, closePreviewPanel]);

  useEffect(() => {
    const onFsChange = () => {
      const container = previewContainerRef.current;
      const fsEl = fullscreenElementOf(container);
      setIsPreviewFullscreen(Boolean(container && fsEl === container));
    };
    surfaceWin.document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      surfaceWin.document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [surfaceWin]);

  const activePreviewVideo = useMemo(
    () => (activePreviewId ? videos.find((v) => v.id === activePreviewId) || null : null),
    [videos, activePreviewId],
  );
  const activePreviewIndex = useMemo(
    () => (activePreviewVideo ? visibleMedia.findIndex((v) => v.id === activePreviewVideo.id) : -1),
    [visibleMedia, activePreviewVideo],
  );

  useEffect(() => {
    if (!activePreviewVideo) {
      setPreviewUrl(null);
      return;
    }
    try {
      const url = createPlayableMediaUrl(activePreviewVideo.file);
      if (!url) {
        setPreviewUrl(null);
        return;
      }
      setPreviewUrl(url);
      return () => {
        revokePlayableMediaUrl(url);
      };
    } catch {
      setPreviewUrl(null);
    }
  }, [activePreviewVideo?.id, activePreviewVideo?.file]);

  useEffect(() => {
    const el = previewVideoRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, volume));
    if (Math.abs(el.volume - clamped) > 0.005) el.volume = clamped;
    el.muted = clamped === 0;
  }, [volume, previewUrl, activePreviewId]);

  const handlePreviewVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      if (clamped > 0) lastNonZeroVolumeRef.current = clamped;
      if (previewVideoRef.current) {
        previewVideoRef.current.volume = clamped;
        previewVideoRef.current.muted = clamped === 0;
      }
      onVolumeChange?.(clamped);
    },
    [onVolumeChange],
  );

  const [resumeRecorder] = useState(createResumeRecorder);

  const handleOpenPreview = useCallback(
    (video: VideoFile, frac: number = 0) => {
      const resumeSec = frac > 0 ? 0 : openByHand(video);
      const clampedFrac = Math.max(0, Math.min(1, frac));
      ThumbnailPrioritization.tagPriorityRange(videos, video, 2);
      setLastSelectedVideoId(video.id);
      if (isPhoto(video.file as any) || isPhoto(video.name)) {
        pendingPreviewSeekRef.current = null;
        setPreviewCurrentTime(0);
        setPreviewDuration(0);
        setIsPreviewPlaying(false);
        setActivePreviewId(video.id);
        return;
      }
      if (activePreviewId === video.id && previewVideoRef.current) {
        const el = previewVideoRef.current;
        const dur = el.duration && isFinite(el.duration) ? el.duration : video.duration || 0;
        if (el.readyState >= 1 && dur > 0) {
          const targetSec = resumeSec || clampedFrac * dur;
          el.currentTime = targetSec;
          el.volume = volume;
          el.muted = volume === 0;
          setPreviewCurrentTime(targetSec);
          setPreviewDuration(dur);
          el.play().catch(() => {});
          return;
        }
      }
      const estSec = resumeSec || clampedFrac * (video.duration || 0);
      pendingPreviewSeekRef.current = {
        videoId: video.id,
        frac: resumeSec > 0 ? undefined : clampedFrac,
        sec: estSec,
      };
      setPreviewCurrentTime(estSec);
      setPreviewDuration(video.duration || 0);
      setActivePreviewId(video.id);
    },
    [activePreviewId, videos, volume],
  );

  const handlePreviewStep = useCallback(
    (dir: -1 | 1) => {
      if (visibleMedia.length === 0) return;
      const curIdx = activePreviewIndex >= 0 ? activePreviewIndex : 0;
      const nextIdx = curIdx + dir;
      if (nextIdx < 0 || nextIdx >= visibleMedia.length) return;
      handleOpenPreview(visibleMedia[nextIdx], 0);
    },
    [visibleMedia, activePreviewIndex, handleOpenPreview],
  );

  const handleExplorerItemClick = useCallback(
    (e: React.MouseEvent, item: VideoFile) => {
      if (isDraggingBoxRef.current) return;
      const itemId = item.id;
      const isCtrl = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;

      if (isShift && anchorIdRef.current) {
        const orderedIds = visibleMedia.map((v) => v.id);
        const anchorIdx = orderedIds.indexOf(anchorIdRef.current);
        const curIdx = orderedIds.indexOf(itemId);
        if (anchorIdx !== -1 && curIdx !== -1) {
          const lo = Math.min(anchorIdx, curIdx);
          const hi = Math.max(anchorIdx, curIdx);
          const nextSet = isCtrl
            ? new Set(preRangeSelectionRef.current)
            : new Set<string>();
          for (let i = lo; i <= hi; i++) {
            nextSet.add(orderedIds[i]);
          }
          setSelectedIds(nextSet);
          setLastSelectedVideoId(itemId);
          return;
        }
      }

      if (isCtrl) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(itemId)) {
            next.delete(itemId);
          } else {
            next.add(itemId);
          }
          preRangeSelectionRef.current = new Set(next);
          return next;
        });
        anchorIdRef.current = itemId;
        setLastSelectedVideoId(itemId);
        return;
      }

      const fresh = new Set([itemId]);
      preRangeSelectionRef.current = fresh;
      anchorIdRef.current = itemId;
      setSelectedIds(fresh);
      setLastSelectedVideoId(itemId);
    },
    [visibleMedia],
  );

  // Rubberband Marquee Drag-to-Select Handler across Thumbnails, Detailed, & Filmstrip sub-views
  const handleMediaPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!showIncludeControls && !explorerMode) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest("button") ||
        target.closest("input") ||
        target.closest("select") ||
        target.closest("[data-no-drag='true']")
      ) {
        return;
      }
      if (e.button !== 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const isCtrl = e.ctrlKey || e.metaKey;
      const initialSelected = isCtrl ? new Set(selectedIds) : new Set<string>();
      dragBoxRef.current = { startX, startY, initialSelected, isCtrl };
      isDraggingBoxRef.current = false;

      const onPointerMove = (ev: PointerEvent) => {
        if (!dragBoxRef.current) return;
        const dx = ev.clientX - dragBoxRef.current.startX;
        const dy = ev.clientY - dragBoxRef.current.startY;
        if (!isDraggingBoxRef.current && Math.hypot(dx, dy) > 6) {
          isDraggingBoxRef.current = true;
        }
        if (!isDraggingBoxRef.current) return;

        const currentX = ev.clientX;
        const currentY = ev.clientY;
        setDragBox({
          startX: dragBoxRef.current.startX,
          startY: dragBoxRef.current.startY,
          currentX,
          currentY,
        });

        const boxLeft = Math.min(dragBoxRef.current.startX, currentX);
        const boxTop = Math.min(dragBoxRef.current.startY, currentY);
        const boxRight = Math.max(dragBoxRef.current.startX, currentX);
        const boxBottom = Math.max(dragBoxRef.current.startY, currentY);

        const nextSelected = new Set(dragBoxRef.current.initialSelected);
        const cards = mediaContainerRef.current?.querySelectorAll("[data-explorer-item-id]");
        cards?.forEach((card) => {
          const rect = card.getBoundingClientRect();
          const intersects =
            rect.left < boxRight &&
            rect.right > boxLeft &&
            rect.top < boxBottom &&
            rect.bottom > boxTop;
          const id = card.getAttribute("data-explorer-item-id");
          if (id) {
            if (intersects) nextSelected.add(id);
            else if (!dragBoxRef.current?.isCtrl) nextSelected.delete(id);
          }
        });
        preRangeSelectionRef.current = new Set(nextSelected);
        setSelectedIds(nextSelected);
      };

      const onPointerUp = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        if (isDraggingBoxRef.current) {
          setTimeout(() => {
            isDraggingBoxRef.current = false;
          }, 50);
        }
        dragBoxRef.current = null;
        setDragBox(null);
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
    },
    [showIncludeControls, explorerMode, selectedIds],
  );

  // Ctrl+A to select all visible files; Escape to clear selection
  useEffect(() => {
    if (!effectiveVisible || (!explorerMode && !showIncludeControls)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = (e.target || document.activeElement) as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const allSet = new Set(visibleMedia.map((v) => v.id));
        preRangeSelectionRef.current = new Set(allSet);
        setSelectedIds(allSet);
      } else if (e.key === "Escape") {
        preRangeSelectionRef.current = new Set();
        setSelectedIds(new Set());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [effectiveVisible, explorerMode, showIncludeControls, visibleMedia]);

  const selectedVideosList = useMemo(() => {
    if (selectedIds.size === 0) return [];
    return visibleMedia.filter((v) => selectedIds.has(v.id));
  }, [visibleMedia, selectedIds]);

  const handleBatchInclude = useCallback(
    (targetVideos: VideoFile[], include: boolean) => {
      if (targetVideos.length === 0) return;
      const ids = targetVideos.map((v) => v.id);
      if (onBatchToggleExclude) {
        onBatchToggleExclude(ids, !include);
      } else if (onToggleExclude) {
        targetVideos.forEach((v) => {
          if (Boolean(v.excluded) === include) onToggleExclude(v);
        });
      }
    },
    [onBatchToggleExclude, onToggleExclude],
  );

  // Checking/unchecking a selected item's checkbox applies to ALL selected items when multi-selected
  const handleToggleIncludeCheckbox = useCallback(
    (video: VideoFile, e: React.MouseEvent) => {
      e.stopPropagation();
      const targetInclude = Boolean(video.excluded);
      if (selectedIds.has(video.id) && selectedIds.size > 1) {
        handleBatchInclude(selectedVideosList, targetInclude);
      } else {
        handleBatchInclude([video], targetInclude);
      }
    },
    [selectedIds, selectedVideosList, handleBatchInclude],
  );

  const visibleIncludedStats = useMemo(() => {
    let included = 0;
    for (let i = 0; i < visibleMedia.length; i++) {
      if (!visibleMedia[i].excluded) included++;
    }
    return {
      total: visibleMedia.length,
      included,
      allIncluded: visibleMedia.length > 0 && included === visibleMedia.length,
      someIncluded: included > 0 && included < visibleMedia.length,
    };
  }, [visibleMedia]);

  const handleToggleMasterCheckbox = useCallback(() => {
    if (visibleMedia.length === 0) return;
    handleBatchInclude(visibleMedia, !visibleIncludedStats.allIncluded);
  }, [visibleMedia, visibleIncludedStats.allIncluded, handleBatchInclude]);

  const applyBatchOffset = useCallback(
    (targetVideos: VideoFile[], offsetHours: number) => {
      const updatedList = targetVideos.map((v) => {
        const currentOffset = v.timeOffsetHours || 0;
        const diffHours = offsetHours - currentOffset;
        const diffMs = diffHours * 3600 * 1000;
        return {
          ...v,
          startTime: v.startTime + diffMs,
          timeOffsetHours: offsetHours,
        };
      });
      if (onBatchUpdateVideos) {
        onBatchUpdateVideos(updatedList);
      } else if (onUpdateVideo) {
        updatedList.forEach((v) => onUpdateVideo(v));
      }
    },
    [onBatchUpdateVideos, onUpdateVideo],
  );

  const expandAncestorKeys = useCallback((folderKey: string | null, driveKey?: string) => {
    setExpandedKeys((prev) => {
      const next = { ...prev };
      let changed = false;
      if (driveKey && driveKey !== "ALL" && next[`drive:${driveKey}`] !== true) {
        next[`drive:${driveKey}`] = true;
        changed = true;
      }
      if (folderKey) {
        const parts = folderKey.split("/").filter(Boolean);
        let acc = "";
        for (let i = 0; i < parts.length; i++) {
          acc = acc ? `${acc}/${parts[i]}` : parts[i];
          if (next[acc] !== true) {
            next[acc] = true;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const pendingScrollTargetIdRef = useRef<string | null>(null);

  // Sync deep-linked folderFilterContext (e.g. "View Item in Folders View") once per navigation
  const lastHandledDeepLinkRef = useRef<string>("");
  useEffect(() => {
    if (!folderFilterContext) return;
    const navKey = `${folderFilterContext}|${listFocusSeq}|${lastViewedVideoId || ""}`;
    if (lastHandledDeepLinkRef.current === navKey) return;
    lastHandledDeepLinkRef.current = navKey;

    const normTarget = normalizePathSlashes(folderFilterContext).toLowerCase();
    let matchedFolder: string | null = null;
    if (!normTarget) {
      setSelectedDrive("ALL");
      setSelectedFolderKey(null);
    } else {
      const driveKey = extractDriveKey(folderFilterContext);
      if (driveKey !== "Sources") setSelectedDrive(driveKey);
      if (folderItemsMap.has(normTarget)) {
        matchedFolder = normTarget;
      } else {
        for (const k of folderItemsMap.keys()) {
          if (k === normTarget || k.endsWith("/" + normTarget) || normTarget.endsWith("/" + k)) {
            matchedFolder = k;
            break;
          }
        }
      }
      setSelectedFolderKey(matchedFolder);
      expandAncestorKeys(matchedFolder, driveKey);
    }
    reportDiagnostic(
      "INFO",
      "UI",
      `[FOLDERS-EXPLORER] Deep-linked folder="${matchedFolder || "(all)"}" raw="${folderFilterContext}" seq=${listFocusSeq} totalItems=${videos.length}`,
    );
  }, [folderFilterContext, folderItemsMap, listFocusSeq, lastViewedVideoId, expandAncestorKeys, videos.length]);

  // "Go to Last Viewed Item" helper + deep-focus on listFocusSeq
  const targetMediaItem = useMemo(() => {
    if (!videos || videos.length === 0) return null;
    if (lastViewedVideoId) {
      const m = videos.find((v) => v.id === lastViewedVideoId);
      if (m) return m;
    }
    if (lastPlayedVideoName) {
      const m = videos.find((v) => v.name === lastPlayedVideoName);
      if (m) return m;
    }
    let best: VideoFile | null = null;
    for (let i = 0; i < videos.length; i++) {
      if (!best || (videos[i].startTime || 0) > (best.startTime || 0)) best = videos[i];
    }
    return best;
  }, [videos, lastViewedVideoId, lastPlayedVideoName]);

  const handleJumpToLastViewed = useCallback(() => {
    if (!targetMediaItem) return;
    const folderPath = getMediaFolderPath(targetMediaItem);
    const fKey = folderPath ? normalizePathSlashes(folderPath).toLowerCase() : null;
    const dKey = extractDriveKey(getMediaFullNormalizedPath(targetMediaItem));
    if (dKey !== "Sources") setSelectedDrive(dKey);
    if (fKey && folderItemsMap.has(fKey)) {
      setSelectedFolderKey(fKey);
      expandAncestorKeys(fKey, dKey);
    } else {
      setSelectedFolderKey(null);
      expandAncestorKeys(null, dKey);
    }

    setHighlightedVideoId(targetMediaItem.id);
    const fresh = new Set([targetMediaItem.id]);
    preRangeSelectionRef.current = fresh;
    anchorIdRef.current = targetMediaItem.id;
    setSelectedIds(fresh);
    setLastSelectedVideoId(targetMediaItem.id);
    pendingScrollTargetIdRef.current = targetMediaItem.id;
    reportDiagnostic(
      "INFO",
      "UI",
      `[FOLDERS-EXPLORER] Jump-to-item id="${targetMediaItem.id}" name="${targetMediaItem.name}" folder="${fKey || "(none)"}"`,
    );
  }, [targetMediaItem, folderItemsMap, expandAncestorKeys]);

  const prevFocusSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!effectiveVisible || !explorerMode) return;
    if (listFocusSeq !== prevFocusSeqRef.current) {
      prevFocusSeqRef.current = listFocusSeq;
      if (targetMediaItem) {
        handleJumpToLastViewed();
      }
    }
  }, [effectiveVisible, explorerMode, listFocusSeq, targetMediaItem, handleJumpToLastViewed]);

  // Execute pending scroll to highlighted/last-viewed item inside virtualized Virtuoso/VirtuosoGrid
  useEffect(() => {
    const targetId = pendingScrollTargetIdRef.current;
    if (!targetId || isCinema || visibleMedia.length === 0) return;
    const idx = visibleMedia.findIndex((v) => v.id === targetId);
    if (idx === -1) return;
    pendingScrollTargetIdRef.current = null;
    requestAnimationFrame(() => {
      if (viewMode === "thumbnails") {
        virtuosoGridRef.current?.scrollToIndex({
          index: idx,
          align: "center",
          behavior: "smooth",
        });
      } else {
        virtuosoListRef.current?.scrollToIndex({
          index: idx,
          align: "center",
          behavior: "smooth",
        });
      }
    });
  }, [visibleMedia, viewMode, isCinema]);

  const actionCtx = useMemo<ExplorerItemActionCtx>(
    () => ({
      showCheckboxes: showIncludeControls,
      explorerMode,
      selectedCount: selectedIds.size,
      selectedVideosForContext: selectedVideosList,
      onToggleIncludeCheckbox: handleToggleIncludeCheckbox,
      onExplorerClick: handleExplorerItemClick,
      onExplorerDoubleClick: (vid) => handleSelectItem(vid, 0),
      onPreviewVideo: explorerMode ? (vid, frac) => handleOpenPreview(vid, frac ?? 0) : undefined,
      onBatchChangeDateTaken: onChangeDateTaken
        ? (vids) => onChangeDateTaken(vids, surfaceWin)
        : undefined,
      onBatchOffset:
        onBatchUpdateVideos || onUpdateVideo
          ? (vids) => {
              setBatchOffsetVideos(vids);
              setBatchOffsetInput(formatOffsetDisplay(vids[0]?.timeOffsetHours));
            }
          : undefined,
      onBatchRife: explorerMode ? (vids) => setBatchRifeVideos(vids) : undefined,
      onBatchInclude: showIncludeControls ? handleBatchInclude : undefined,
    }),
    [
      showIncludeControls,
      explorerMode,
      selectedIds.size,
      selectedVideosList,
      handleToggleIncludeCheckbox,
      handleExplorerItemClick,
      handleOpenPreview,
      onBatchUpdateVideos,
      onChangeDateTaken,
      surfaceWin,
      onUpdateVideo,
      handleBatchInclude,
    ],
  );

  const isFolderExpanded = useCallback(
    (key: string, defaultExpanded: boolean = true) => {
      if (expandedKeys[key] !== undefined) return expandedKeys[key];
      return defaultExpanded;
    },
    [expandedKeys],
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({
      ...prev,
      [key]: !(prev[key] !== undefined ? prev[key] : true),
    }));
  };

  const activeFolderLabel = useMemo(() => {
    if (selectedFolderKey) return formatWindowsPath(selectedFolderKey);
    if (selectedDrive !== "ALL") return `Drive ${selectedDrive}\\`;
    return album ? `${album.name} (All Drives & Folders)` : "All Folders";
  }, [selectedFolderKey, selectedDrive, album]);

  const getVideosForTreeNode = useCallback(
    (node: FolderTreeNode): VideoFile[] => {
      if (node.isDriveRoot) {
        return driveItemsMap.get(node.driveKey) || [];
      }
      if (includeSubfolders) {
        const prefix = `${node.key}/`;
        const collected: VideoFile[] = [];
        for (const [fKey, list] of folderItemsMap.entries()) {
          if (fKey === node.key || fKey.startsWith(prefix)) {
            collected.push(...list);
          }
        }
        return collected;
      }
      return folderItemsMap.get(node.key) || [];
    },
    [driveItemsMap, folderItemsMap, includeSubfolders],
  );

  const renderTreeNode = (node: FolderTreeNode, depth: number = 0): React.ReactNode => {
    const hasChildren = node.children.length > 0;
    const expanded = isFolderExpanded(node.key, depth < 2 || !!node.isDriveRoot);
    const isSelected = node.isDriveRoot
      ? selectedDrive === node.driveKey && selectedFolderKey === null
      : selectedFolderKey === node.key;
    const totalInNode = node.isDriveRoot
      ? node.recursiveCount
      : includeSubfolders
        ? node.recursiveCount
        : node.directCount;
    const includedInNode = node.isDriveRoot
      ? node.recursiveIncludedCount
      : includeSubfolders
        ? node.recursiveIncludedCount
        : node.directIncludedCount;
    const allNodeIncluded = totalInNode > 0 && includedInNode === totalInNode;
    const someNodeIncluded = includedInNode > 0 && includedInNode < totalInNode;

    return (
      <div key={node.key} className="select-none">
        <div
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          className={`flex items-start gap-1.5 pr-2 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
            isSelected
              ? "bg-blue-600/20 text-blue-200 border border-blue-500/40 font-semibold"
              : "text-zinc-300 hover:bg-zinc-800/75 hover:text-white border border-transparent"
          }`}
          onClick={() => {
            if (node.isDriveRoot) {
              setSelectedDrive(node.driveKey);
              setSelectedFolderKey(null);
            } else {
              setSelectedDrive(node.driveKey);
              setSelectedFolderKey(node.key);
            }
          }}
          onContextMenu={(e) => {
            const scoped = getVideosForTreeNode(node);
            const nodeIds = scoped.map((v) => v.id);
            const folderExtraActions = showIncludeControls
              ? [
                  {
                    id: "tree-include-folder",
                    label: "Include Folder in Album",
                    icon: "check" as const,
                    accent: "emerald" as const,
                    onClick: () => handleBatchInclude(scoped, true),
                  },
                  {
                    id: "tree-exclude-folder",
                    label: "Exclude Folder from Album",
                    icon: "square" as const,
                    accent: "red" as const,
                    onClick: () => handleBatchInclude(scoped, false),
                  },
                  ...(onChangeDateTaken
                    ? [
                        {
                          id: "tree-batch-date-taken",
                          label: `Change Date Taken (${nodeIds.length} files)…`,
                          icon: "clock" as const,
                          accent: "blue" as const,
                          dividerBefore: true,
                          onClick: () => onChangeDateTaken(scoped, surfaceWin),
                        },
                      ]
                    : []),
                ]
              : undefined;

            if (node.isDriveRoot) {
              const drvPath =
                node.driveKey === "Sources"
                  ? node.fullDisplayPath
                  : `${node.driveKey}\\`;
              openContextMenu(e, {
                type: "drive",
                path: drvPath,
                name: node.name,
                videosInScope: scoped,
                albumId: album?.id,
                sourceView: `album-browser-tree-${variant}`,
                onOpenBrowse: () => {
                  setSelectedDrive(node.driveKey);
                  setSelectedFolderKey(null);
                },
                extraActions: folderExtraActions,
              });
            } else {
              openContextMenu(e, {
                type: "folder",
                path: normalizeContextPathForDisplay(node.fullDisplayPath),
                name: node.name,
                videosInScope: scoped,
                albumId: album?.id,
                includeSubfoldersDefault: includeSubfolders,
                sourceView: `album-browser-tree-${variant}`,
                onOpenBrowse: () => {
                  setSelectedDrive(node.driveKey);
                  setSelectedFolderKey(node.key);
                },
                extraActions: folderExtraActions,
              });
            }
          }}
          title={node.fullDisplayPath}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(node.key);
              }}
              className="p-0.5 rounded hover:bg-zinc-700/70 text-zinc-400 shrink-0 cursor-pointer mt-0.5"
              aria-label={expanded ? "Collapse folder" : "Expand folder"}
            >
              {expanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}

          {showIncludeControls && totalInNode > 0 && (
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => {
                e.stopPropagation();
                handleBatchInclude(getVideosForTreeNode(node), !allNodeIncluded);
              }}
              className="p-0.5 rounded cursor-pointer shrink-0"
              title={
                allNodeIncluded
                  ? `All ${totalInNode} included (click to exclude folder)`
                  : someNodeIncluded
                    ? `${includedInNode}/${totalInNode} included (click to include all)`
                    : `Excluded (click to include folder)`
              }
            >
              {allNodeIncluded ? (
                <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
              ) : someNodeIncluded ? (
                <MinusSquare className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Square className="w-3.5 h-3.5 text-zinc-600 hover:text-zinc-300" />
              )}
            </button>
          )}

          {node.isDriveRoot ? (
            <HardDrive className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
          ) : expanded && hasChildren ? (
            <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <Folder className="w-3.5 h-3.5 text-amber-400/90 shrink-0 mt-0.5" />
          )}

          <span className="flex-1 min-w-0 whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
            {node.name}
          </span>
          <span className="text-[10px] text-zinc-500 tabular-nums shrink-0 mt-0.5">
            {node.isDriveRoot
              ? node.recursiveCount
              : includeSubfolders
                ? node.recursiveCount
                : node.directCount}
          </span>
        </div>

        {hasChildren && expanded && (
          <div className="space-y-0.5 mt-0.5">
            {node.children.map((child) => renderTreeNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  if (!album && videos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center text-zinc-500 text-xs font-mono">
        <FolderOpen className="w-8 h-8 text-zinc-700 mb-2" />
        <span>Select an album or load media folders to browse files.</span>
      </div>
    );
  }

  const renderSortIcon = (field: SortBy) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="w-3 h-3 text-zinc-600 inline ml-1 shrink-0" />;
    }
    return sortAsc ? (
      <ArrowUp className="w-3 h-3 text-blue-400 inline ml-1 shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-400 inline ml-1 shrink-0" />
    );
  };

  return (
    <div
      data-album-dir-browser="true"
      className="flex flex-col h-full min-h-0 bg-zinc-950 text-zinc-100 select-none relative"
    >
      {/* Top Bar */}
      <div className="px-3 py-2.5 border-b border-zinc-800/80 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
              {album?.name || "Loaded Media Folders"}
            </div>
            <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1.5 flex-wrap">
              <span>{explorerMode ? "Folders Explorer" : "Unstitched Library"}</span>
              {!isCinema && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{visibleMedia.length} shown</span>
                </>
              )}
              {showIncludeControls && !isCinema && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400 tabular-nums">
                    {visibleIncludedStats.included}/{visibleIncludedStats.total} included
                  </span>
                </>
              )}
              {!isCinema && visibleMedia.length !== scopedBaseMedia.length && (
                <span className="text-zinc-500 tabular-nums">
                  (of {scopedBaseMedia.length})
                </span>
              )}
              {driveKeys.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{driveKeys.length} drives</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {explorerMode && targetMediaItem && (
            <button
              type="button"
              onClick={handleJumpToLastViewed}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 hover:text-white text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              title={`Jump to ${lastViewedVideoId ? "last viewed" : "most recent"} item: ${targetMediaItem.name}`}
            >
              <Target className="w-3 h-3 text-blue-400" />
              <span>Go to Last Viewed Item</span>
            </button>
          )}
          {explorerMode && exportQueueSnapshot.items.length > 0 && (
            <button
              type="button"
              onClick={() => rifeExportQueue.openQueue()}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ListChecks className="w-3 h-3 text-blue-400" />
              <span>Queue ({exportQueueSnapshot.items.length})</span>
            </button>
          )}
          {onTogglePhotos && (
            <button
              type="button"
              onClick={onTogglePhotos}
              className={`px-2 py-1 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                includePhotos
                  ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-300"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
              title={
                includePhotos
                  ? "Photos included"
                  : "Include photos in this album view"
              }
            >
              {includePhotos ? "Photos On" : "Photos Off"}
            </button>
          )}

          {/* View Mode Switcher: Thumbnails / Detailed / Filmstrip */}
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-md p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("thumbnails")}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                viewMode === "thumbnails"
                  ? "bg-zinc-800 text-white font-semibold"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
              title="Thumbnails view"
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              {!isSidebar && <span>Thumbnails</span>}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("detailed")}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                viewMode === "detailed"
                  ? "bg-zinc-800 text-white font-semibold"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
              title="Detailed view (resolution, FPS, codec, bitrate, duration, size, date taken, GPS)"
            >
              <List className="w-3.5 h-3.5 shrink-0" />
              {!isSidebar && <span>Detailed</span>}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("filmstrip")}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                viewMode === "filmstrip"
                  ? "bg-zinc-800 text-white font-semibold"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
              title="Filmstrip view (locked aspect ratio bars synced with Gapless scrub bar width)"
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
              {!isSidebar && <span>Filmstrip</span>}
            </button>
            {cinema && (
              <button
                type="button"
                onClick={() => setViewMode("cinema")}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                  viewMode === "cinema"
                    ? "bg-zinc-800 text-white font-semibold"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
                title="Album Cinema: the TV shows, movies and vacations of this album on a big screen"
              >
                <Clapperboard className="w-3.5 h-3.5 shrink-0" />
                <span>Album Cinema</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {isCinema && (
        <CinemaView isAlbumOnly album={album} videos={videos} isActive={effectiveVisible} {...cinema} />
      )}

      {/* Multi-Drive Selector Pills + Search + Sort + Filters */}
      <div className={`px-3 py-2 border-b border-zinc-800/70 bg-zinc-950 flex-col gap-2 shrink-0 ${
          isCinema ? "hidden" : "flex"
        }`}>
        {driveKeys.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setSelectedDrive("ALL");
                setSelectedFolderKey(null);
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-mono whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                selectedDrive === "ALL" && !selectedFolderKey
                  ? "bg-blue-600/20 border-blue-500/60 text-blue-200 font-semibold"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
              }`}
            >
              All Drives ({showIncludeControls ? videos.length : videos.filter((v) => !v.excluded).length})
            </button>
            {driveKeys.map((dk) => (
              <button
                key={dk}
                type="button"
                onClick={() => {
                  setSelectedDrive(dk);
                  setSelectedFolderKey(null);
                }}
                onContextMenu={(e) => {
                  if (dk === "Sources") return;
                  openContextMenu(e, {
                    type: "drive",
                    path: `${dk}\\`,
                    name: `Drive ${dk}`,
                    videosInScope: driveItemsMap.get(dk) || [],
                    albumId: album?.id,
                    sourceView: `album-browser-pill-${variant}`,
                    onOpenBrowse: () => {
                      setSelectedDrive(dk);
                      setSelectedFolderKey(null);
                    },
                  });
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  selectedDrive === dk && !selectedFolderKey
                    ? "bg-emerald-600/20 border-emerald-500/60 text-emerald-200 font-semibold"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                }`}
              >
                <HardDrive className="w-3 h-3 shrink-0" />
                <span>{dk}</span>
                <span className="text-[10px] opacity-70 tabular-nums">
                  ({(driveItemsMap.get(dk) || []).length})
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Search name, folder, GPS, camera, codec, resolution..."
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-blue-500 rounded-md pl-8 pr-7 py-1 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            {searchValue && (
              <button
                type="button"
                onClick={() => setSearchValue("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFiltersExpanded((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-mono border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              filtersExpanded || activeFilterCount > 0
                ? "bg-blue-950/50 border-blue-500/60 text-blue-200"
                : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white"
            }`}
            title="Filter by location/GPS, duration, file size, date taken, or media type"
          >
            <Filter className="w-3 h-3 shrink-0" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 rounded bg-blue-500 text-white text-[10px] font-bold tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIncludeSubfolders((prev) => !prev)}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              includeSubfolders
                ? "bg-zinc-800 border-zinc-700 text-zinc-100"
                : "bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300"
            }`}
            title="Include files inside subfolders when a folder is selected"
          >
            <Layers className="w-3 h-3" />
            <span>{includeSubfolders ? "Nested" : "Folder Only"}</span>
          </button>

          {!isSidebar && (
            <div className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 shrink-0">
              <SlidersHorizontal className="w-3 h-3 text-zinc-400 shrink-0" />
              <input
                type="range"
                min={
                  viewMode === "thumbnails"
                    ? 96
                    : viewMode === "detailed"
                      ? 32
                      : 40
                }
                max={
                  viewMode === "thumbnails"
                    ? 380
                    : viewMode === "detailed"
                      ? 140
                      : 180
                }
                step={viewMode === "thumbnails" ? 8 : 4}
                value={
                  viewMode === "thumbnails"
                    ? gridThumbSize
                    : viewMode === "detailed"
                      ? listThumbSize
                      : filmstripHeight
                }
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (viewMode === "thumbnails") setGridThumbSize(val);
                  else if (viewMode === "detailed") setListThumbSize(val);
                  else {
                    setFilmstripHeight(val);
                    const nextScrubW = Math.round(val * (16 / 9));
                    lastAppliedScrubWRef.current = nextScrubW;
                    setSyncedScrubWidth(nextScrubW);
                    onChangeMinScrubThumbnailSize?.(nextScrubW);
                  }
                }}
                className="w-20 accent-blue-500 cursor-pointer"
                title={
                  viewMode === "filmstrip"
                    ? "Adjust Filmstrip bar height / synced Gapless scrub width (mouse wheel disabled on filmstrips)"
                    : "Drag slider or scroll wheel over any thumbnail to resize"
                }
              />
            </div>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <select
              value={sortBy}
              onChange={(e) => {
                const nextSort = e.target.value as SortBy;
                setSortBy(nextSort);
                setSortAsc(nextSort === "name" || nextSort === "location");
              }}
              className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px] font-mono text-zinc-200 focus:outline-none cursor-pointer"
              title="Sort field"
            >
              <option value="name">Sort: Name</option>
              <option value="date">Sort: Date Taken</option>
              <option value="size">Sort: File Size</option>
              <option value="duration">Sort: Duration</option>
              <option value="location">Sort: Location / GPS</option>
              <option value="resolution">Sort: Resolution</option>
              <option value="fps">Sort: Frame Rate (FPS)</option>
            </select>
            <button
              type="button"
              onClick={() => setSortAsc((prev) => !prev)}
              className="px-2 py-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 rounded-md text-[11px] font-mono text-zinc-200 flex items-center gap-1 cursor-pointer"
              title={sortAsc ? "Ascending order (click to flip)" : "Descending order (click to flip)"}
            >
              {sortAsc ? (
                <>
                  <ArrowUp className="w-3 h-3 text-blue-400" />
                  <span>Asc</span>
                </>
              ) : (
                <>
                  <ArrowDown className="w-3 h-3 text-blue-400" />
                  <span>Desc</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Filter Panel */}
        {filtersExpanded && (
          <div className="p-2.5 rounded-lg bg-zinc-900/90 border border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[11px] font-mono">
            {/* Media Type + GPS Presence */}
            <div className="space-y-1.5">
              <div className="text-[10px] text-zinc-400 uppercase flex items-center gap-1">
                <Camera className="w-3 h-3 text-zinc-500" />
                <span>Media & GPS</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <select
                  value={filters.mediaType}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      mediaType: e.target.value as BrowserFilterState["mediaType"],
                    }))
                  }
                  className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-200 focus:outline-none cursor-pointer"
                >
                  <option value="all">All Types</option>
                  <option value="video">Videos Only</option>
                  <option value="photo">Photos Only</option>
                </select>
                <select
                  value={filters.gpsMode}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      gpsMode: e.target.value as BrowserFilterState["gpsMode"],
                    }))
                  }
                  className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-200 focus:outline-none cursor-pointer"
                >
                  <option value="any">GPS: Any</option>
                  <option value="has">GPS: Has Coordinates</option>
                  <option value="none">GPS: No Coordinates</option>
                </select>
              </div>
              <div className="relative">
                <MapPin className="w-3 h-3 text-emerald-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={filters.locationQuery}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, locationQuery: e.target.value }))
                  }
                  placeholder="Location / GPS filter (e.g. 37.7, -122)"
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded pl-7 pr-2 py-1 text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Duration Filter */}
            <div className="space-y-1.5">
              <div className="text-[10px] text-zinc-400 uppercase flex items-center gap-1">
                <Clock className="w-3 h-3 text-zinc-500" />
                <span>Duration</span>
              </div>
              <select
                value={filters.durationPreset}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    durationPreset: e.target
                      .value as BrowserFilterState["durationPreset"],
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-200 focus:outline-none cursor-pointer"
              >
                <option value="any">Any Duration</option>
                <option value="short">Under 30s</option>
                <option value="medium">30s to 2 min</option>
                <option value="long">2 min to 10 min</option>
                <option value="xlong">10 min+</option>
                <option value="custom">Custom Range (sec)</option>
              </select>
              {filters.durationPreset === "custom" && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    value={filters.durationMinSec}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        durationMinSec: e.target.value,
                      }))
                    }
                    placeholder="Min sec"
                    className="w-1/2 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    value={filters.durationMaxSec}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        durationMaxSec: e.target.value,
                      }))
                    }
                    placeholder="Max sec"
                    className="w-1/2 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Size + Date Taken Filters */}
            <div className="space-y-1.5">
              <div className="text-[10px] text-zinc-400 uppercase flex items-center justify-between gap-2">
                <span className="flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-zinc-500" />
                  <span>Size & Date Taken</span>
                </span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_FILTERS)}
                    className="text-[10px] text-amber-400 hover:text-amber-300 underline cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
              <select
                value={filters.sizePreset}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sizePreset: e.target.value as BrowserFilterState["sizePreset"],
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-200 focus:outline-none cursor-pointer"
              >
                <option value="any">Any File Size</option>
                <option value="tiny">Under 10 MB</option>
                <option value="medium">10 MB to 100 MB</option>
                <option value="large">100 MB to 1 GB</option>
                <option value="huge">1 GB+</option>
                <option value="custom">Custom Range (MB)</option>
              </select>
              {filters.sizePreset === "custom" && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    value={filters.sizeMinMb}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, sizeMinMb: e.target.value }))
                    }
                    placeholder="Min MB"
                    className="w-1/2 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    value={filters.sizeMaxMb}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, sizeMaxMb: e.target.value }))
                    }
                    placeholder="Max MB"
                    className="w-1/2 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={filters.dateFrom}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateFrom: e.target.value }))
                  }
                  className="w-1/2 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 focus:outline-none"
                  title="Date taken from"
                />
                <input
                  type="date"
                  value={filters.dateTo}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateTo: e.target.value }))
                  }
                  className="w-1/2 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 focus:outline-none"
                  title="Date taken to"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Split: Folder Tree + Media Content */}
      <div
        className={`flex-1 min-h-0 ${isCinema ? "hidden" : "flex"} ${
          isSidebar ? "flex-col" : "flex-row"
        } overflow-hidden`}
      >
        {/* Organized Drive & Folder Hierarchy */}
        <div
          ref={treeContainerRef}
          onScroll={(e) => {
            const top = (e.currentTarget as HTMLDivElement).scrollTop;
            savedScrollRef.current.tree = top;
            persistSessionSnapshot({ treeScrollTop: top });
          }}
          className={
            isSidebar
              ? "max-h-[38%] min-h-[110px] overflow-y-auto border-b border-zinc-800/80 p-2 bg-zinc-950/70 space-y-1 shrink-0"
              : "w-64 lg:w-72 border-r border-zinc-800/80 overflow-y-auto p-2.5 bg-zinc-950/80 space-y-1 shrink-0"
          }
        >
          <div className="flex items-center justify-between px-1.5 py-0.5 text-[10px] font-mono text-zinc-500">
            <span>Album Folder Structure</span>
            {selectedFolderKey && (
              <button
                type="button"
                onClick={() => setSelectedFolderKey(null)}
                className="flex items-center gap-0.5 text-blue-400 hover:text-blue-300 cursor-pointer"
                title="Show all folders in current drive"
              >
                <CornerLeftUp className="w-3 h-3" />
                <span>All</span>
              </button>
            )}
          </div>
          {treeNodes.map((rootNode) => renderTreeNode(rootNode, 0))}
        </div>

        {/* Folder Contents View + Optional Batch Toolbar + Preview Player */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-row bg-zinc-950 overflow-hidden">
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-zinc-950">
            {/* Folder Status + Master Include Checkbox */}
            <div className="px-3 py-1.5 border-b border-zinc-900 flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {showIncludeControls && visibleMedia.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleMasterCheckbox}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer shrink-0"
                    title={
                      visibleIncludedStats.allIncluded
                        ? "All shown files included (click to exclude all)"
                        : "Include all shown files"
                    }
                  >
                    {visibleIncludedStats.allIncluded ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                    ) : visibleIncludedStats.someIncluded ? (
                      <MinusSquare className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    <span className="text-[10px]">All</span>
                  </button>
                )}
                <span
                  className="whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
                  title={activeFolderLabel}
                >
                  {activeFolderLabel}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {explorerMode && visibleMedia.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allSet = new Set(visibleMedia.map((v) => v.id));
                      preRangeSelectionRef.current = new Set(allSet);
                      setSelectedIds(allSet);
                    }}
                    className="text-[10px] text-zinc-400 hover:text-white underline cursor-pointer"
                    title="Select all files in view (Ctrl+A)"
                  >
                    Select All
                  </button>
                )}
                <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
                  {visibleMedia.length}{" "}
                  {visibleMedia.length === 1 ? "file" : "files"}
                </span>
              </div>
            </div>

            {/* Explorer Multi-Selection Batch Action Bar */}
            {showIncludeControls && selectedIds.size > 0 && (
              <div className="px-3 py-2 border-b border-blue-700/50 bg-blue-950/75 flex items-center justify-between gap-2 text-xs text-blue-100 shrink-0 flex-wrap z-20">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white font-bold text-[11px] tabular-nums">
                    {selectedIds.size}
                  </span>
                  <span className="font-mono text-[11px]">selected</span>
                  <button
                    type="button"
                    onClick={() => {
                      preRangeSelectionRef.current = new Set();
                      setSelectedIds(new Set());
                    }}
                    className="text-[11px] text-blue-300 hover:text-white underline cursor-pointer ml-1"
                  >
                    Clear
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleBatchInclude(selectedVideosList, true)}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>Include</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchInclude(selectedVideosList, false)}
                    className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-red-950/80 hover:text-red-200 border border-zinc-700 text-zinc-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 text-red-400" />
                    <span>Exclude</span>
                  </button>
                  {(onBatchUpdateVideos || onUpdateVideo) && (
                    <>
                      <button
                        type="button"
                        onClick={() => onChangeDateTaken?.(selectedVideosList, surfaceWin)}
                        className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        title="Batch change Year, Date, or Time (with optional interval spacing)"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Change Date Taken…</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBatchOffsetVideos(selectedVideosList);
                          setBatchOffsetInput(formatOffsetDisplay(selectedVideosList[0]?.timeOffsetHours));
                        }}
                        className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Time Offset…</span>
                      </button>
                    </>
                  )}
                  {explorerMode && selectedVideosList.some((v) => !isPhoto(v.file as any)) && (
                    <button
                      type="button"
                      onClick={() => setBatchRifeVideos(selectedVideosList)}
                      className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      <span>Export with RIFE</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              onPointerDown={handleMediaPointerDown}
              className="flex-1 min-h-0 flex flex-col relative overflow-hidden"
            >
              {visibleMedia.length === 0 ? (
                <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center text-zinc-400 text-xs p-4 gap-2 overflow-y-auto">
                  {scopedBaseMedia.length > 0 ? (
                    <>
                      <FilterX className="w-8 h-8 text-amber-400" />
                      <span className="text-base font-semibold text-white">
                        Filter Returned Zero Results
                      </span>
                      <span className="max-w-md break-words">
                        {scopedBaseMedia.length.toLocaleString()}{" "}
                        {scopedBaseMedia.length === 1 ? "file is" : "files are"} hidden by{" "}
                        {[
                          searchValue.trim() && `the search "${searchValue.trim()}"`,
                          activeFilterCount > 0 &&
                            `${activeFilterCount} ${activeFilterCount === 1 ? "filter" : "filters"}`,
                        ]
                          .filter(Boolean)
                          .join(" and ")}
                        .
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setFilters(DEFAULT_FILTERS);
                          setSearchValue("");
                        }}
                        className="mt-1 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-sm font-semibold cursor-pointer"
                      >
                        Clear Filter
                      </button>
                    </>
                  ) : (
                    <>
                      <Folder className="w-7 h-7 text-zinc-600" />
                      <span>No media files in this folder.</span>
                    </>
                  )}
                </div>
              ) : viewMode === "thumbnails" ? (
                <VirtuosoGrid
                  ref={virtuosoGridRef}
                  scrollerRef={attachMediaScrollerRef}
                  style={{ height: "100%", width: "100%" }}
                  data={visibleMedia}
                  context={{ gridThumbSize }}
                  components={BROWSER_GRID_COMPONENTS}
                  overscan={350}
                  computeItemKey={(_index, item) => item.id}
                  onScroll={(e) => {
                    const top = (e.currentTarget as HTMLDivElement).scrollTop;
                    savedScrollRef.current.media = top;
                    persistSessionSnapshot({ mediaScrollTop: top });
                  }}
                  itemContent={(_index, v) => {
                    const isItemSelected = explorerMode
                      ? selectedIds.has(v.id)
                      : effectiveSelectedVideoId === v.id;
                    const isItemLastViewed =
                      highlightedVideoId === v.id ||
                      lastViewedVideoId === v.id ||
                      (Boolean(lastPlayedVideoName) && lastPlayedVideoName === v.name);
                    return (
                      <ThumbnailGridCard
                        video={v}
                        albumId={album?.id}
                        variant={variant}
                        isSelected={isItemSelected}
                        isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                        isLastViewed={isItemLastViewed}
                        onSelect={(vid) => handleSelectItem(vid, 0)}
                        openContextMenu={openContextMenu}
                        actionCtx={actionCtx}
                      />
                    );
                  }}
                />
              ) : viewMode === "detailed" ? (
                isSidebar ? (
                  <Virtuoso
                    ref={virtuosoListRef}
                    scrollerRef={attachMediaScrollerRef}
                    style={{ height: "100%", width: "100%" }}
                    className="p-2"
                    data={visibleMedia}
                    overscan={350}
                    computeItemKey={(_index, item) => item.id}
                    onScroll={(e) => {
                      const top = (e.currentTarget as HTMLDivElement).scrollTop;
                      savedScrollRef.current.media = top;
                      persistSessionSnapshot({ mediaScrollTop: top });
                    }}
                    itemContent={(_index, v) => {
                      const isItemSelected = explorerMode
                        ? selectedIds.has(v.id)
                        : effectiveSelectedVideoId === v.id;
                      const isItemLastViewed =
                        highlightedVideoId === v.id ||
                        lastViewedVideoId === v.id ||
                        (Boolean(lastPlayedVideoName) && lastPlayedVideoName === v.name);
                      return (
                        <div className="pb-1.5">
                          <DetailedMediaRow
                            video={v}
                            albumId={album?.id}
                            variant={variant}
                            thumbWidth={listThumbSize}
                            isSelected={isItemSelected}
                            isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                            isLastViewed={isItemLastViewed}
                            isSidebar={true}
                            onSelect={(vid) => handleSelectItem(vid, 0)}
                            openContextMenu={openContextMenu}
                            actionCtx={actionCtx}
                          />
                        </div>
                      );
                    }}
                  />
                ) : (
                  <div className="flex-1 min-h-0 m-2.5 overflow-x-auto overflow-y-hidden rounded-lg border border-zinc-800/80 bg-zinc-950 flex flex-col">
                    <div className="min-w-[1160px] flex-1 min-h-0 flex flex-col">
                      {/* Clickable Sortable Detailed Column Header */}
                      <div
                        className={`grid ${
                          showIncludeControls
                            ? "grid-cols-[36px_auto_minmax(220px,2.2fr)_145px_105px_72px_125px_85px_88px_160px_130px]"
                            : "grid-cols-[auto_minmax(220px,2.2fr)_145px_105px_72px_125px_85px_88px_160px_130px]"
                        } items-center gap-2.5 px-3 py-2 bg-zinc-900/95 border-b border-zinc-800 text-[10px] font-mono uppercase text-zinc-400 shrink-0 z-10 border-l-4 border-l-transparent`}
                      >
                        {showIncludeControls && (
                          <div className="flex items-center justify-center">
                            <button
                              type="button"
                              onClick={handleToggleMasterCheckbox}
                              className="cursor-pointer"
                              title="Toggle Include/Exclude for all visible files"
                            >
                              {visibleIncludedStats.allIncluded ? (
                                <CheckSquare className="w-4 h-4 text-emerald-400" />
                              ) : visibleIncludedStats.someIncluded ? (
                                <MinusSquare className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Square className="w-4 h-4 text-zinc-500" />
                              )}
                            </button>
                          </div>
                        )}
                        <div style={{ width: `${listThumbSize}px` }}>Preview</div>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("name")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>File Name &amp; Folder</span>
                          {renderSortIcon("name")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("date")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>Date Taken</span>
                          {renderSortIcon("date")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("resolution")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>Resolution</span>
                          {renderSortIcon("resolution")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("fps")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>FPS</span>
                          {renderSortIcon("fps")}
                        </button>
                        <div>Codec / Bitrate</div>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("duration")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>Duration</span>
                          {renderSortIcon("duration")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("size")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>Size</span>
                          {renderSortIcon("size")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSortHeaderClick("location")}
                          className="text-left hover:text-white cursor-pointer flex items-center"
                        >
                          <span>Location / GPS</span>
                          {renderSortIcon("location")}
                        </button>
                        <div>Camera</div>
                      </div>

                      <div className="flex-1 min-h-0">
                        <Virtuoso
                          ref={virtuosoListRef}
                          scrollerRef={attachMediaScrollerRef}
                          style={{ height: "100%", width: "100%" }}
                          data={visibleMedia}
                          overscan={350}
                          computeItemKey={(_index, item) => item.id}
                          onScroll={(e) => {
                            const top = (e.currentTarget as HTMLDivElement).scrollTop;
                            savedScrollRef.current.media = top;
                            persistSessionSnapshot({ mediaScrollTop: top });
                          }}
                          itemContent={(_index, v) => {
                            const isItemSelected = explorerMode
                              ? selectedIds.has(v.id)
                              : effectiveSelectedVideoId === v.id;
                            const isItemLastViewed =
                              highlightedVideoId === v.id ||
                              lastViewedVideoId === v.id ||
                              (Boolean(lastPlayedVideoName) && lastPlayedVideoName === v.name);
                            return (
                              <DetailedMediaRow
                                video={v}
                                albumId={album?.id}
                                variant={variant}
                                thumbWidth={listThumbSize}
                                isSelected={isItemSelected}
                                isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                                isLastViewed={isItemLastViewed}
                                isSidebar={false}
                                onSelect={(vid) => handleSelectItem(vid, 0)}
                                openContextMenu={openContextMenu}
                                actionCtx={actionCtx}
                              />
                            );
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )
              ) : (
                <Virtuoso
                  ref={virtuosoListRef}
                  scrollerRef={attachMediaScrollerRef}
                  style={{ height: "100%", width: "100%" }}
                  className="p-2.5"
                  data={visibleMedia}
                  overscan={400}
                  computeItemKey={(_index, item) => item.id}
                  onScroll={(e) => {
                    const top = (e.currentTarget as HTMLDivElement).scrollTop;
                    savedScrollRef.current.media = top;
                    persistSessionSnapshot({ mediaScrollTop: top });
                  }}
                  itemContent={(_index, v) => {
                    const isItemSelected = explorerMode
                      ? selectedIds.has(v.id)
                      : effectiveSelectedVideoId === v.id;
                    const isItemLastViewed =
                      highlightedVideoId === v.id ||
                      lastViewedVideoId === v.id ||
                      (Boolean(lastPlayedVideoName) && lastPlayedVideoName === v.name);
                    return (
                      <div className="pb-2.5">
                        <FilmstripMediaRow
                          video={v}
                          albumId={album?.id}
                          variant={variant}
                          stripHeight={filmstripHeight}
                          preferredTileWidth={effectiveScrubTileWidth}
                          isSelected={isItemSelected}
                          isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                          isLastViewed={isItemLastViewed}
                          isActivePreview={activePreviewId === v.id}
                          previewCurrentTime={previewCurrentTime}
                          previewDuration={previewDuration}
                          onSelect={(vid, offsetSec) => handleSelectItem(vid, offsetSec)}
                          openContextMenu={openContextMenu}
                          actionCtx={actionCtx}
                        />
                      </div>
                    );
                  }}
                />
              )}
            </div>
          </div>

          {/* Right-Side Preview Player Pane (Explorer / Folders Mode) */}
          {explorerMode && activePreviewId && activePreviewVideo && (
            <div
              style={{ width: previewPaneWidth }}
              className="h-full border-l border-zinc-800 bg-black flex flex-col shrink-0 relative"
            >
              <div
                className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-col-resize hover:bg-blue-500/35 z-30 flex items-center justify-center group/splitter transition-colors"
                title="Drag left or right to resize preview panel"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const startX = e.clientX;
                  const startW = previewPaneWidth;
                  let latestW = startW;
                  const onMove = (ev: PointerEvent) => {
                    latestW = Math.max(
                      260,
                      Math.min(eventWindow(ev).innerWidth - 260, startW - (ev.clientX - startX)),
                    );
                    setPreviewPaneWidth(latestW);
                  };
                  const onUp = () => {
                    safeLocalStorage.setItem("stitch_dvr_list_preview_width", String(latestW));
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                  };
                  window.addEventListener("pointermove", onMove);
                  window.addEventListener("pointerup", onUp);
                }}
              >
                <div className="w-0.5 h-12 rounded-full bg-zinc-700 group-hover/splitter:bg-blue-400" />
              </div>

              <div className="p-2.5 px-3 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-mono text-zinc-100 truncate font-semibold" title={activePreviewVideo.name}>
                    {activePreviewVideo.name}
                  </p>
                  <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                    {formatDateTakenDisplay(getEffectiveDateTakenMs(activePreviewVideo))}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closePreviewPanel}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
                  title="Close preview panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                ref={previewContainerRef}
                className="flex-1 bg-black flex flex-col overflow-hidden relative min-h-0"
              >
                <div
                  className="flex-1 bg-black flex items-center justify-center overflow-hidden relative min-h-0 cursor-pointer"
                  onContextMenu={(e) =>
                    openContextMenu(e, {
                      type: "file",
                      path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(activePreviewVideo)),
                      name: activePreviewVideo.name,
                      mediaType: isPhoto(activePreviewVideo.file as any) ? "photo" : "video",
                      video: activePreviewVideo,
                      albumId: album?.id,
                      flagOffsetSec: previewVideoRef.current?.currentTime,
                      sourceView: "album-browser-preview",
                    })
                  }
                  onClick={() => {
                    if (!isPhoto(activePreviewVideo.file as any) && previewVideoRef.current) {
                      if (previewVideoRef.current.paused) previewVideoRef.current.play().catch(() => {});
                      else previewVideoRef.current.pause();
                    }
                  }}
                >
                  {isPhoto(activePreviewVideo.file as any) ? (
                    <img
                      src={previewUrl || thumbnailCache.get(activePreviewVideo.id) || ""}
                      alt={activePreviewVideo.name}
                      className="max-w-full max-h-full object-contain select-none"
                      style={{
                        transform: activePreviewVideo.rotation ? `rotate(${activePreviewVideo.rotation}deg)` : undefined,
                      }}
                    />
                  ) : previewUrl ? (
                    <video
                      ref={previewVideoRef}
                      src={previewUrl}
                      onError={(e) => void repairPreview(e.currentTarget, activePreviewVideo.file as File)}
                      playsInline
                      className="max-w-full max-h-full object-contain"
                      style={{
                        transform: activePreviewVideo.rotation ? `rotate(${activePreviewVideo.rotation}deg)` : undefined,
                      }}
                      onLoadedMetadata={(e) => {
                        const el = e.currentTarget;
                        el.volume = volume;
                        el.muted = volume === 0;
                        const dur = el.duration && isFinite(el.duration) ? el.duration : activePreviewVideo.duration || 0;
                        setPreviewDuration(dur);
                        const pending = pendingPreviewSeekRef.current;
                        if (pending && pending.videoId === activePreviewVideo.id) {
                          const t = pending.frac !== undefined && dur > 0 ? pending.frac * dur : pending.sec ?? 0;
                          el.currentTime = Math.max(0, Math.min(dur || t, t));
                          setPreviewCurrentTime(el.currentTime);
                          pendingPreviewSeekRef.current = null;
                        }
                        el.play().catch(() => {});
                      }}
                      onTimeUpdate={(e) => {
                        const el = e.currentTarget;
                        setPreviewCurrentTime(el.currentTime);
                        if (!el.seeking) {
                          resumeRecorder.record(activePreviewVideo, el.currentTime, el.duration || activePreviewVideo.duration || 0);
                        }
                      }}
                      onDurationChange={(e) => {
                        const d = e.currentTarget.duration;
                        if (d && isFinite(d)) setPreviewDuration(d);
                      }}
                      onPlay={() => setIsPreviewPlaying(true)}
                      onPause={() => setIsPreviewPlaying(false)}
                      onEnded={() => setIsPreviewPlaying(false)}
                    />
                  ) : (
                    <div className="text-zinc-500 font-mono text-xs">Loading media...</div>
                  )}
                </div>

                <div className="bg-zinc-950/95 border-t border-zinc-800 px-3 py-2.5 flex flex-col gap-2 shrink-0 select-none">
                  {!isPhoto(activePreviewVideo.file as any) && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-zinc-400 w-10 text-right shrink-0">
                        {formatPlayerTime(previewCurrentTime)}
                      </span>
                      <div
                        className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden relative cursor-pointer"
                        onClick={(e) => {
                          const el = previewVideoRef.current;
                          if (!el) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                          const dur = el.duration && isFinite(el.duration) ? el.duration : previewDuration;
                          if (dur > 0) {
                            el.currentTime = frac * dur;
                            setPreviewCurrentTime(el.currentTime);
                          }
                        }}
                      >
                        <div
                          className="h-full bg-blue-500"
                          style={{
                            width: `${previewDuration > 0 ? Math.max(0, Math.min(100, (previewCurrentTime / previewDuration) * 100)) : 0}%`,
                          }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-zinc-400 w-10 shrink-0">
                        {formatPlayerTime(previewDuration || activePreviewVideo.duration)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handlePreviewStep(-1)}
                        disabled={activePreviewIndex <= 0}
                        className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-zinc-200 border border-zinc-800 cursor-pointer"
                      >
                        <SkipBack className="w-3.5 h-3.5" />
                      </button>
                      {!isPhoto(activePreviewVideo.file as any) && (
                        <button
                          type="button"
                          onClick={() => {
                            const el = previewVideoRef.current;
                            if (!el) return;
                            if (el.paused) el.play().catch(() => {});
                            else el.pause();
                          }}
                          className="p-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                        >
                          {isPreviewPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePreviewStep(1)}
                        disabled={activePreviewIndex < 0 || activePreviewIndex >= visibleMedia.length - 1}
                        className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-zinc-200 border border-zinc-800 cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800">
                      <button
                        type="button"
                        onClick={() => handlePreviewVolumeChange(volume === 0 ? lastNonZeroVolumeRef.current || 1 : 0)}
                        className="text-zinc-300 hover:text-white cursor-pointer"
                      >
                        {volume === 0 ? <VolumeX className="w-3.5 h-3.5 text-zinc-400" /> : <Volume2 className="w-3.5 h-3.5 text-blue-400" />}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={volume}
                        onChange={(e) => handlePreviewVolumeChange(parseFloat(e.target.value))}
                        className="w-16 accent-blue-500 cursor-pointer"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const container = previewContainerRef.current;
                        if (!container) return;
                        if (fullscreenElementOf(container) === container) {
                          surfaceWin.document.exitFullscreen?.().catch?.(() => {});
                        } else if (container.requestFullscreen) {
                          container.requestFullscreen().catch?.(() => {});
                        }
                      }}
                      className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 cursor-pointer"
                      title={isPreviewFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                    >
                      {isPreviewFullscreen ? <Minimize className="w-3.5 h-3.5 text-blue-400" /> : <Maximize className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-2.5 px-3 border-t border-zinc-800 bg-zinc-950 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const offsetSec = isPhoto(activePreviewVideo.file as any) ? 0 : previewCurrentTime;
                    closePreviewPanel();
                    handleSelectItem(activePreviewVideo, offsetSec);
                  }}
                  className="w-full py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Open in Main Player</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Marquee Rubberband Selection Box */}
      {dragBox && (
        <div
          className="fixed pointer-events-none z-[115] border border-blue-400 bg-blue-500/20 rounded-sm shadow-sm"
          style={{
            left: `${Math.min(dragBox.startX, dragBox.currentX)}px`,
            top: `${Math.min(dragBox.startY, dragBox.currentY)}px`,
            width: `${Math.abs(dragBox.currentX - dragBox.startX)}px`,
            height: `${Math.abs(dragBox.currentY - dragBox.startY)}px`,
          }}
        />
      )}

      {/* Batch Time Offset Modal */}
      {batchOffsetVideos && (
        <div
          className="fixed inset-0 z-[150] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setBatchOffsetVideos(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-sm w-full shadow-2xl flex flex-col gap-4 text-left"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                <h4 className="text-sm font-bold text-white">
                  Adjust Time Offset ({batchOffsetVideos.length} {batchOffsetVideos.length === 1 ? "file" : "files"})
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setBatchOffsetVideos(null)}
                className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={batchOffsetInput}
              onChange={(e) => setBatchOffsetInput(e.target.value)}
              placeholder="+10h, -8h, 0h"
              className="w-full bg-zinc-950 border border-zinc-700 focus:border-amber-500 rounded-lg px-3 py-2 text-white font-mono text-sm outline-none"
              autoFocus
            />
            <div className="flex flex-wrap gap-1.5">
              {["-24h", "-12h", "-8h", "-5h", "-1h", "0h", "+1h", "+5h", "+8h", "+10h", "+12h", "+24h"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setBatchOffsetInput(preset)}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-mono border border-zinc-700 cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setBatchOffsetVideos(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseOffsetToHours(batchOffsetInput);
                  if (parsed !== null) {
                    applyBatchOffset(batchOffsetVideos, parsed);
                    setBatchOffsetVideos(null);
                  }
                }}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs cursor-pointer"
              >
                Apply Offset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch RIFE Export Modal */}
      <BatchRifeExportModal
        isOpen={Boolean(batchRifeVideos)}
        videos={batchRifeVideos || []}
        onClose={() => setBatchRifeVideos(null)}
      />
    </div>
  );
}
