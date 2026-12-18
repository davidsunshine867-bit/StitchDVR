import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { Album, VideoFile } from "../types";
import {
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
  safeLocalStorage,
  THUMB_IDLE_CONFIG_EVENT,
  thumbnailCache,
  ThumbnailPrioritization,
} from "../utils";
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
import {
  HardDrive,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Play,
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
} from "lucide-react";

export interface AlbumDirectoryBrowserProps {
  album: Album | null;
  videos: VideoFile[];
  activePlayingVideo?: VideoFile | null;
  onSelectMedia: (video: VideoFile, offsetSec?: number) => void;
  onSwitchToPlayback?: () => void;
  variant?: "sidebar" | "player";
  includePhotos?: boolean;
  onTogglePhotos?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  isVisible?: boolean;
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
  children: FolderTreeNode[];
}

export type BrowserViewMode = "thumbnails" | "detailed" | "filmstrip";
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

function getSavedViewMode(variant: "sidebar" | "player"): BrowserViewMode {
  const saved = safeLocalStorage.getItem(`${LS_BROWSER_VIEW_MODE}_${variant}`);
  if (saved === "thumbnails" || saved === "detailed" || saved === "filmstrip") {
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
  return "Sources";
}

function getMediaFullNormalizedPath(v: VideoFile): string {
  const raw =
    v.absolutePath ||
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
    () => thumbnailCache.get(video.id) || "",
  );
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const sync = () => {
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
  }, [video.id, thumbUrl]);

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
  }, [isVisible, video.id, video.file, thumbUrl]);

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
  isSelected: boolean;
  onSeekClick: (video: VideoFile, frac: number) => void;
}

const AlbumFilmstripBar: React.FC<AlbumFilmstripBarProps> = React.memo(
  ({ video, stripHeight, isSelected, onSeekClick }) => {
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const containerRef = useRef<HTMLDivElement>(null);
    const [stripUrl, setStripUrl] = useState<string>(() =>
      isPic
        ? thumbnailCache.get(video.id) || ""
        : filmstripCache.get(video.id) || "",
    );
    const [hoverFrac, setHoverFrac] = useState<number | null>(null);
    const [isInView, setIsInView] = useState(false);
    const [playbackPausedTick, setPlaybackPausedTick] = useState(0);

    useEffect(() => {
      const syncFromCache = () => {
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
    }, [video.id, isPic]);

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
              const url = await generateFilmstrip(
                video.file,
                8,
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
    ]);

    const totalDur = video.duration || 0;
    const computeFrac = (clientX: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    return (
      <div
        ref={containerRef}
        data-thumb-zoom-target="true"
        style={{ height: `${stripHeight}px` }}
        onClick={(e) => {
          e.stopPropagation();
          onSeekClick(video, computeFrac(e.clientX));
        }}
        onMouseMove={(e) => setHoverFrac(computeFrac(e.clientX))}
        onMouseLeave={() => setHoverFrac(null)}
        className={`relative w-full rounded-lg overflow-hidden border cursor-pointer select-none transition-colors group/strip ${
          isSelected
            ? "border-amber-400/90 ring-1 ring-amber-400/40 bg-zinc-900"
            : "border-zinc-800 hover:border-blue-500/80 bg-zinc-900/90"
        }`}
        title={
          isPic
            ? `Click to view ${video.name}`
            : `Click anywhere on this filmstrip to load & play "${video.name}" at that exact moment`
        }
      >
        {stripUrl && stripUrl !== "error" ? (
          <img
            src={stripUrl}
            alt={`${video.name} filmstrip`}
            draggable={false}
            className={`w-full h-full pointer-events-none select-none ${
              isPic
                ? "object-cover opacity-90 group-hover/strip:opacity-100"
                : "object-fill opacity-90 group-hover/strip:opacity-100"
            } transition-opacity`}
          />
        ) : stripUrl === "error" ? (
          <div className="w-full h-full flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-400 bg-zinc-900/90">
            <Play className="w-3.5 h-3.5 text-blue-400" />
            <span>Click anywhere to play</span>
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-500 bg-zinc-900 animate-pulse">
            <Film className="w-4 h-4 text-zinc-600" />
            <span>Loading filmstrip frames...</span>
          </div>
        )}

        {/* Frame tick dividers */}
        {!isPic && (
          <div className="absolute inset-0 pointer-events-none grid grid-cols-8">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className={idx > 0 ? "border-l border-black/25" : ""}
              />
            ))}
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

const ThumbnailGridCard: React.FC<{
  video: VideoFile;
  albumId?: string;
  variant: "sidebar" | "player";
  isSelected: boolean;
  isCurrentlyPlaying: boolean;
  onSelect: (v: VideoFile) => void;
  openContextMenu: ReturnType<typeof useContextMenu>["openContextMenu"];
}> = React.memo(
  ({
    video,
    albumId,
    variant,
    isSelected,
    isCurrentlyPlaying,
    onSelect,
    openContextMenu,
  }) => {
    const cardRef = useRef<HTMLButtonElement | null>(null);
    const details = useLazyMediaDetails(video, cardRef, true);
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const dateTakenMs = getEffectiveDateTakenMs(video, details);
    const res = getEffectiveResolution(video, details);
    const gpsText = getEffectiveLocationText(video, details);

    return (
      <button
        ref={cardRef}
        type="button"
        data-browser-video-id={video.id}
        onClick={() => onSelect(video)}
        onContextMenu={(e) =>
          openContextMenu(e, {
            type: "file",
            path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(video)),
            name: video.name,
            mediaType: isPic ? "photo" : "video",
            video,
            albumId,
            sourceView: `album-browser-thumbnails-${variant}`,
            onPlayPrimary: () => onSelect(video),
          })
        }
        className={`group text-left flex flex-col h-full rounded-lg overflow-hidden border transition-colors cursor-pointer ${
          isSelected
            ? "border-amber-400 ring-2 ring-amber-400/50 bg-amber-950/20"
            : isCurrentlyPlaying
              ? "border-blue-500 ring-1 ring-blue-500/40 bg-zinc-900/90"
              : "border-zinc-800 hover:border-zinc-600 bg-zinc-900/70"
        }`}
        title={`Click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}\nRight-click for file actions · Scroll wheel over thumbnail to resize`}
      >
        <div className="relative aspect-video w-full overflow-hidden border-b border-zinc-800/70 shrink-0">
          <MediaThumbnail video={video} className="w-full h-full" />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center pointer-events-none">
            <span className="w-8 h-8 rounded-full bg-blue-600/90 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow">
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            </span>
          </div>
          {isSelected && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[9px] font-mono font-bold uppercase tracking-wide flex items-center gap-1 shadow pointer-events-none">
              <Check className="w-2.5 h-2.5" />
              <span>{isCurrentlyPlaying ? "Playing / Selected" : "Selected"}</span>
            </span>
          )}
          {gpsText && (
            <span
              className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 border border-emerald-500/50 text-[9px] font-mono text-emerald-300 flex items-center gap-0.5 pointer-events-none"
              title={`GPS: ${gpsText}`}
            >
              <MapPin className="w-2.5 h-2.5 shrink-0" />
              <span>GPS</span>
            </span>
          )}
          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-zinc-200 tabular-nums pointer-events-none">
            {isPic ? "PHOTO" : formatDuration(video.duration || 0)}
          </span>
        </div>

        <div className="px-2.5 py-2 min-w-0 flex-1 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-zinc-100 group-hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
            {video.name}
          </div>
          <div className="text-[10px] font-mono text-zinc-400 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 tabular-nums pt-0.5 border-t border-zinc-800/50">
            <span>{formatDateTakenDisplay(dateTakenMs)}</span>
            <span className="text-zinc-300">{formatBytes(video.size || 0)}</span>
          </div>
          {(res || gpsText) && (
            <div className="text-[10px] font-mono text-zinc-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              {res && (
                <span>
                  {res.width}×{res.height}
                </span>
              )}
              {gpsText && (
                <span className="text-emerald-400/90 whitespace-normal break-words [overflow-wrap:anywhere]">
                  {gpsText}
                </span>
              )}
            </div>
          )}
        </div>
      </button>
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
  isSidebar: boolean;
  onSelect: (v: VideoFile) => void;
  openContextMenu: ReturnType<typeof useContextMenu>["openContextMenu"];
}> = React.memo(
  ({
    video,
    albumId,
    variant,
    thumbWidth,
    isSelected,
    isCurrentlyPlaying,
    isSidebar,
    onSelect,
    openContextMenu,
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
    const thumbH = Math.max(30, Math.round(thumbWidth * 0.62));

    const handleContext = (e: React.MouseEvent) =>
      openContextMenu(e, {
        type: "file",
        path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(video)),
        name: video.name,
        mediaType: isPic ? "photo" : "video",
        video,
        albumId,
        sourceView: `album-browser-detailed-${variant}`,
        onPlayPrimary: () => onSelect(video),
      });

    if (isSidebar) {
      return (
        <div
          ref={rowRef}
          role="button"
          tabIndex={0}
          data-browser-video-id={video.id}
          onClick={() => onSelect(video)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(video);
            }
          }}
          onContextMenu={handleContext}
          className={`group w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
            isSelected
              ? "bg-amber-950/30 border-amber-400 ring-1 ring-amber-400/50 text-white"
              : isCurrentlyPlaying
                ? "bg-blue-950/40 border-blue-500/80 text-white"
                : "bg-zinc-900/55 hover:bg-zinc-800/80 border-zinc-800/80 hover:border-zinc-700"
          }`}
          title={`Click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}`}
        >
          <div
            style={{ width: `${thumbWidth}px`, height: `${thumbH}px` }}
            className="shrink-0 rounded overflow-hidden border border-zinc-800 mt-0.5"
          >
            <MediaThumbnail video={video} className="w-full h-full" compact />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-medium text-zinc-100 group-hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
                {video.name}
              </div>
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
              {gpsText && (
                <span className="text-emerald-400 inline-flex items-center gap-0.5">
                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                  <span>{gpsText}</span>
                </span>
              )}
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
        onClick={() => onSelect(video)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(video);
          }
        }}
        onContextMenu={handleContext}
        className={`group grid grid-cols-[auto_minmax(220px,2.2fr)_145px_105px_72px_125px_85px_88px_160px_130px] items-start gap-2.5 px-3 py-2 border-b border-zinc-800/70 text-left text-xs transition-colors cursor-pointer ${
          isSelected
            ? "bg-amber-950/30 border-l-4 border-l-amber-400 text-white"
            : isCurrentlyPlaying
              ? "bg-blue-950/35 border-l-4 border-l-blue-500 text-white"
              : "hover:bg-zinc-900/90 text-zinc-200 border-l-4 border-l-transparent"
        }`}
        title={`Click to play "${video.name}"\n${getMediaFullNormalizedPath(video)}\nRight-click for file actions`}
      >
        <div
          style={{ width: `${thumbWidth}px`, height: `${thumbH}px` }}
          className="shrink-0 rounded overflow-hidden border border-zinc-800"
        >
          <MediaThumbnail video={video} className="w-full h-full" compact />
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex items-start gap-1.5 flex-wrap">
            <span className="font-medium text-zinc-100 group-hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
              {video.name}
            </span>
            {isSelected && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[9px] font-mono font-bold uppercase">
                {isCurrentlyPlaying ? "Playing" : "Selected"}
              </span>
            )}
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
            <span className="text-zinc-600">--</span>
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
  isSelected: boolean;
  isCurrentlyPlaying: boolean;
  onSelect: (v: VideoFile, offsetSec?: number) => void;
  openContextMenu: ReturnType<typeof useContextMenu>["openContextMenu"];
}> = React.memo(
  ({
    video,
    albumId,
    variant,
    stripHeight,
    isSelected,
    isCurrentlyPlaying,
    onSelect,
    openContextMenu,
  }) => {
    const rowRef = useRef<HTMLDivElement | null>(null);
    const details = useLazyMediaDetails(video, rowRef, true);
    const isPic = isPhoto(video.file as any) || isPhoto(video.name);
    const dateTakenMs = getEffectiveDateTakenMs(video, details);
    const res = getEffectiveResolution(video, details);
    const fps = getEffectiveFps(video, details);
    const gpsText = getEffectiveLocationText(video, details);
    const folderPath = formatWindowsPath(getMediaFolderPath(video));

    return (
      <div
        ref={rowRef}
        data-browser-video-id={video.id}
        onContextMenu={(e) =>
          openContextMenu(e, {
            type: "file",
            path: normalizeContextPathForDisplay(getMediaFullNormalizedPath(video)),
            name: video.name,
            mediaType: isPic ? "photo" : "video",
            video,
            albumId,
            sourceView: `album-browser-filmstrip-${variant}`,
            onPlayPrimary: () => onSelect(video, 0),
          })
        }
        className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
          isSelected
            ? "bg-amber-950/25 border-amber-400 ring-1 ring-amber-400/50"
            : isCurrentlyPlaying
              ? "bg-blue-950/30 border-blue-500/80"
              : "bg-zinc-900/60 border-zinc-800/80 hover:border-zinc-700"
        }`}
      >
        {/* Header Metadata Strip (never cuts off long filenames) */}
        <div className="flex items-start justify-between gap-3">
          <div
            onClick={() => onSelect(video, 0)}
            className="min-w-0 flex-1 cursor-pointer space-y-1"
            title={`Click to play "${video.name}" from start\n${getMediaFullNormalizedPath(video)}`}
          >
            <div className="flex items-start gap-2 flex-wrap">
              <span className="text-xs font-semibold text-zinc-100 hover:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
                {video.name}
              </span>
              {isSelected && (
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
              {gpsText && (
                <span className="text-emerald-300 inline-flex items-center gap-0.5">
                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                  <span>{gpsText}</span>
                </span>
              )}
              {folderPath && (
                <span className="text-zinc-500 whitespace-normal break-words [overflow-wrap:anywhere]">
                  {folderPath}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelect(video, 0)}
            className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600/85 hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer transition-colors"
            title="Play from start"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>Play</span>
          </button>
        </div>

        {/* Interactive Click-to-Seek Filmstrip */}
        <AlbumFilmstripBar
          video={video}
          stripHeight={stripHeight}
          isSelected={isSelected}
          onSeekClick={(vid, frac) => {
            const total = vid.duration || 0;
            const offsetSec = !isPic && total > 0 ? frac * total : 0;
            onSelect(vid, offsetSec);
          }}
        />
      </div>
    );
  },
);
FilmstripMediaRow.displayName = "FilmstripMediaRow";

export default function AlbumDirectoryBrowser({
  album,
  videos,
  activePlayingVideo,
  onSelectMedia,
  onSwitchToPlayback,
  variant = "player",
  includePhotos = false,
  onTogglePhotos,
  searchQuery: externalSearchQuery,
  onSearchQueryChange,
  isVisible = true,
}: AlbumDirectoryBrowserProps) {
  const isSidebar = variant === "sidebar";
  const { openContextMenu } = useContextMenu();
  const sessionKey = `${album?.id || "__none__"}:${variant}`;
  const initialSnap = browserSessionStateMap.get(sessionKey);

  const [viewMode, setViewMode] = useState<BrowserViewMode>(
    () => initialSnap?.viewMode ?? getSavedViewMode(variant),
  );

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

  const [filmstripHeight, setFilmstripHeight] = useState<number>(() => {
    const fallback = isSidebar ? 52 : 76;
    const saved = parseInt(
      safeLocalStorage.getItem(`${LS_BROWSER_FILMSTRIP_HEIGHT}_${variant}`) ||
        String(fallback),
      10,
    );
    return !isNaN(saved) && saved >= 44 && saved <= 160 ? saved : fallback;
  });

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

  const wasVisibleRef = useRef<boolean>(isVisible);
  useEffect(() => {
    if (isVisible && !wasVisibleRef.current) {
      restoreScrollPositions();
    }
    wasVisibleRef.current = isVisible;
  }, [isVisible, restoreScrollPositions]);

  // Also restore scroll position on initial mount if remounted
  useEffect(() => {
    if (isVisible) restoreScrollPositions();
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

  // Non-passive mouse-wheel thumbnail / strip resizing
  useEffect(() => {
    const el = mediaContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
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
      } else {
        const delta = e.deltaY < 0 ? 8 : -8;
        setFilmstripHeight((prev) => Math.max(44, Math.min(160, prev + delta)));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewMode]);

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
    const driveSet = new Set<string>();
    const rootRulesByDrive = new Map<string, string[]>();

    for (const r of rules) {
      driveSet.add(r.driveKey);
      const list = rootRulesByDrive.get(r.driveKey) || [];
      if (!list.includes(r.cleanPath)) list.push(r.cleanPath);
      rootRulesByDrive.set(r.driveKey, list);
    }

    for (const v of videos) {
      if (v.excluded) continue;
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

      const folderKey = normalizePathSlashes(folderPath).toLowerCase();
      const fList = fItemsMap.get(folderKey) || [];
      fList.push(v);
      fItemsMap.set(folderKey, fList);
    }

    const sortedDrives = Array.from(driveSet).sort((a, b) => a.localeCompare(b));
    const roots: FolderTreeNode[] = sortedDrives.map((driveKey) => {
      const configuredRoots = rootRulesByDrive.get(driveKey) || [];
      const driveVideos = dItemsMap.get(driveKey) || [];
      const nodeMap = new Map<string, FolderTreeNode>();

      const driveNode: FolderTreeNode = {
        key: `drive:${driveKey}`,
        name: driveKey === "Sources" ? "Sources" : `Drive ${driveKey}`,
        fullDisplayPath: driveKey === "Sources" ? "All Sources" : `${driveKey}\\`,
        driveKey,
        isDriveRoot: true,
        directCount: 0,
        recursiveCount: driveVideos.length,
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

      const computeCounts = (node: FolderTreeNode): number => {
        node.children.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true }),
        );
        let total = node.isDriveRoot ? 0 : node.directCount;
        for (const ch of node.children) {
          total += computeCounts(ch);
        }
        node.recursiveCount = node.isDriveRoot
          ? Math.max(total, driveVideos.length)
          : total;
        return total;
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
  }, [album, videos]);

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
    return videos.filter((v) => !v.excluded);
  }, [
    videos,
    selectedDrive,
    selectedFolderKey,
    includeSubfolders,
    folderItemsMap,
    driveItemsMap,
  ]);

  // If user is sorting/filtering by metadata (location, resolution, fps), gently probe items in scope
  const needsMetadataProbeInScope =
    isVisible &&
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
  }, [scopedBaseMedia, filters, searchValue, sortBy, sortAsc, detailsTick]);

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
    const expanded = isFolderExpanded(node.key, depth < 2);
    const isSelected = node.isDriveRoot
      ? !selectedFolderKey && selectedDrive === node.driveKey
      : selectedFolderKey === node.key;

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

  if (!album) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center text-zinc-500 text-xs font-mono">
        <FolderOpen className="w-8 h-8 text-zinc-700 mb-2" />
        <span>Select an album to browse its folders and media files.</span>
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
      className="flex flex-col h-full min-h-0 bg-zinc-950 text-zinc-100 select-none"
    >
      {/* Top Bar */}
      <div className="px-3 py-2.5 border-b border-zinc-800/80 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
              {album.name}
            </div>
            <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1.5 flex-wrap">
              <span>Unstitched Library</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{visibleMedia.length} shown</span>
              {visibleMedia.length !== scopedBaseMedia.length && (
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
          {!isSidebar && onSwitchToPlayback && activePlayingVideo && (
            <button
              type="button"
              onClick={onSwitchToPlayback}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              title="Return to active media playback"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Now Playing</span>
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
              title="Filmstrip view (click any part of a filmstrip to load video at that spot)"
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
              {!isSidebar && <span>Filmstrip</span>}
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Drive Selector Pills + Search + Sort + Filters */}
      <div className="px-3 py-2 border-b border-zinc-800/70 bg-zinc-950 flex flex-col gap-2 shrink-0">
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
              All Drives ({videos.filter((v) => !v.excluded).length})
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
                      : 44
                }
                max={
                  viewMode === "thumbnails"
                    ? 380
                    : viewMode === "detailed"
                      ? 140
                      : 160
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
                  else setFilmstripHeight(val);
                }}
                className="w-20 accent-blue-500 cursor-pointer"
                title="Drag slider or scroll wheel over any thumbnail/filmstrip to resize"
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
                <option value="medium">30s – 2 min</option>
                <option value="long">2 min – 10 min</option>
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
                <option value="medium">10 MB – 100 MB</option>
                <option value="large">100 MB – 1 GB</option>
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
        className={`flex-1 min-h-0 flex ${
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

        {/* Folder Contents View */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-zinc-950">
          <div className="px-3 py-1.5 border-b border-zinc-900 flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 shrink-0">
            <span
              className="whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
              title={activeFolderLabel}
            >
              {activeFolderLabel}
            </span>
            <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
              {visibleMedia.length}{" "}
              {visibleMedia.length === 1 ? "file" : "files"}
            </span>
          </div>

          <div
            ref={mediaContainerRef}
            onScroll={(e) => {
              const top = (e.currentTarget as HTMLDivElement).scrollTop;
              savedScrollRef.current.media = top;
              persistSessionSnapshot({ mediaScrollTop: top });
            }}
            className="flex-1 overflow-y-auto p-2.5 min-h-0"
          >
            {visibleMedia.length === 0 ? (
              <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center text-zinc-500 text-xs font-mono p-4 gap-2">
                <Folder className="w-7 h-7 text-zinc-700" />
                <span>No media files match this folder or filter.</span>
                {(activeFilterCount > 0 || searchValue.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilters(DEFAULT_FILTERS);
                      setSearchValue("");
                    }}
                    className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white text-[11px] cursor-pointer"
                  >
                    Clear Search & Filters
                  </button>
                )}
              </div>
            ) : viewMode === "thumbnails" ? (
              <div
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${gridThumbSize}px, 1fr))`,
                }}
                className="grid gap-2.5 items-stretch"
              >
                {visibleMedia.map((v) => (
                  <ThumbnailGridCard
                    key={v.id}
                    video={v}
                    albumId={album?.id}
                    variant={variant}
                    isSelected={effectiveSelectedVideoId === v.id}
                    isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                    onSelect={(vid) => handleSelectItem(vid, 0)}
                    openContextMenu={openContextMenu}
                  />
                ))}
              </div>
            ) : viewMode === "detailed" ? (
              isSidebar ? (
                <div className="space-y-1.5">
                  {visibleMedia.map((v) => (
                    <DetailedMediaRow
                      key={v.id}
                      video={v}
                      albumId={album?.id}
                      variant={variant}
                      thumbWidth={listThumbSize}
                      isSelected={effectiveSelectedVideoId === v.id}
                      isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                      isSidebar={true}
                      onSelect={(vid) => handleSelectItem(vid, 0)}
                      openContextMenu={openContextMenu}
                    />
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-zinc-800/80 bg-zinc-950">
                  <div className="min-w-[1160px]">
                    {/* Clickable Sortable Detailed Column Header */}
                    <div className="grid grid-cols-[auto_minmax(220px,2.2fr)_145px_105px_72px_125px_85px_88px_160px_130px] items-center gap-2.5 px-3 py-2 bg-zinc-900/95 border-b border-zinc-800 text-[10px] font-mono uppercase text-zinc-400 sticky top-0 z-10 border-l-4 border-l-transparent">
                      <div style={{ width: `${listThumbSize}px` }}>Preview</div>
                      <button
                        type="button"
                        onClick={() => handleSortHeaderClick("name")}
                        className="text-left hover:text-white cursor-pointer flex items-center"
                      >
                        <span>File Name & Folder</span>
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

                    {visibleMedia.map((v) => (
                      <DetailedMediaRow
                        key={v.id}
                        video={v}
                        albumId={album?.id}
                        variant={variant}
                        thumbWidth={listThumbSize}
                        isSelected={effectiveSelectedVideoId === v.id}
                        isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                        isSidebar={false}
                        onSelect={(vid) => handleSelectItem(vid, 0)}
                        openContextMenu={openContextMenu}
                      />
                    ))}
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-2.5">
                {visibleMedia.map((v) => (
                  <FilmstripMediaRow
                    key={v.id}
                    video={v}
                    albumId={album?.id}
                    variant={variant}
                    stripHeight={filmstripHeight}
                    isSelected={effectiveSelectedVideoId === v.id}
                    isCurrentlyPlaying={activePlayingVideo?.id === v.id}
                    onSelect={(vid, offsetSec) => handleSelectItem(vid, offsetSec)}
                    openContextMenu={openContextMenu}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
