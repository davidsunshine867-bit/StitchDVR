import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { repairPreview } from "../videoRepair";
import { Virtuoso, VirtuosoGrid, GridComponents, GridListProps, ContextProp } from 'react-virtuoso';
import { VideoFile } from '../types';
import {
  formatBytes,
  formatDuration,
  formatWindowsPath,
  formatFolderDisplay,
  thumbnailCache,
  filmstripCache,
  filmstripMetaByUrl,
  setThumbnailCacheEntry,
  setFilmstripCacheEntry,
  generateThumb,
  generateFilmstrip,
  isPhoto,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  safeLocalStorage,
  DaypartFilter,
  isVideoMatchingDaypart,
  getDaypartMeta,
  getGlobalTimeFormat,
  ThumbnailPrioritization,
  isUiBusy,
  isQueuesPausedForUiOrPlayback,
  isMouseMoving,
  getMouseIdleRemainingMs,
  getThumbIdleConfig,
  MOUSE_IDLE_EVENT,
  THUMB_IDLE_CONFIG_EVENT,
  isBackgroundProcessingPaused,
  invalidateThumbnailCount,
} from '../utils';
import {
  uploadThumbDatasetToWorker,
  runThumbQueryInWorker,
  WorkerThumbItem,
} from '../workers/mediaQueryClient';
import {
  SearchScope,
  isVideoMatchingSearch,
  getCleanFolderPath,
  getHighlightTokens,
} from '../searchUtils';
import {
  Search,
  X,
  Play,
  Image as ImageIcon,
  Film,
  Folder,
  FolderOpen,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
  Eye,
  EyeOff,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  List,
  Calendar,
  Grid,
  RotateCcw,
  Sparkles,
  Square,
  Sliders,
} from 'lucide-react';
import {
  AiVisionConfig,
  AiVisionMatchResult,
  AiVisionProgress,
  getAiVisionConfig,
  getAiProviderDisplayName,
  runAiVisionSearch,
} from '../aiVisionUtils';
import AiVisionSettingsModal from './AiVisionSettingsModal';
import { useContextMenu } from '../context/ContextMenuContext';
import {
  getVideoAbsoluteOrRelativePath,
  normalizeContextPathForDisplay,
} from '../contextMenuTypes';

export type ThumbSortField = 'date' | 'name' | 'size' | 'duration' | 'folder' | 'type';
export type ThumbSortDir = 'asc' | 'desc';
export type ThumbGroupBy = 'none' | 'folder' | 'date' | 'daypart';
export type ThumbMediaType = 'all' | 'videos' | 'photos';
export type ThumbAspect = '16/9' | '4/3' | '1/1';

interface ThumbnailGridViewProps {
  isActive: boolean;
  videos: VideoFile[];
  timeRange: { start: number; end: number } | null;
  isEntireTimelineView: boolean;
  onClearTimeRange: () => void;
  daypartFilter: DaypartFilter;
  onDaypartFilterChange: (dp: DaypartFilter) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchScope: SearchScope;
  onSearchScopeChange: (scope: SearchScope) => void;
  activePlayingVideo: VideoFile | null;
  includePhotos: boolean;
  onTogglePhotos?: () => void;
  onPlayVideo: (video: VideoFile, offsetSec?: number) => void;
  onRevealInList: (video: VideoFile) => void;
  onToggleExclude: (video: VideoFile) => void;
  activeAlbumName?: string;
}

// Concurrency-limited shared queue for thumbnail decoding so large grids stay responsive
const MAX_CONCURRENT_THUMB_JOBS = 2;
let activeThumbJobs = 0;
let thumbRetryTimer: ReturnType<typeof setTimeout> | null = null;
const thumbQueue: Array<{
  id: string;
  file: File;
  priority: number;
  resolve: (url: string) => void;
}> = [];

function scheduleThumbQueueRetry(delayMs: number = 300) {
  if (thumbRetryTimer !== null || thumbQueue.length === 0) return;
  thumbRetryTimer = setTimeout(() => {
    thumbRetryTimer = null;
    pumpThumbQueue();
  }, delayMs);
}

function pumpThumbQueue() {
  if (typeof window !== 'undefined' && (isBackgroundProcessingPaused() || isQueuesPausedForUiOrPlayback())) {
    scheduleThumbQueueRetry(350);
    return;
  }
  if (typeof window !== 'undefined' && isUiBusy()) {
    scheduleThumbQueueRetry(220);
    return;
  }

  const idleCfg = getThumbIdleConfig();
  const mouseMoving = idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs);
  if (mouseMoving && idleCfg.pauseVisibleDuringMouseMove) {
    scheduleThumbQueueRetry(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
    return;
  }

  const maxWorkers = mouseMoving
    ? 1
    : Math.max(1, Math.min(4, idleCfg.visibleThumbConcurrency || MAX_CONCURRENT_THUMB_JOBS));
  while (activeThumbJobs < maxWorkers && thumbQueue.length > 0) {
    // When video playback is active, allow photos cleanly but keep video thumbnail decoding paused
    let bestIdx = -1;
    for (let i = 0; i < thumbQueue.length; i++) {
      const candidate = thumbQueue[i];
      if (ThumbnailPrioritization.isPlaying && !isPhoto(candidate.file)) {
        continue;
      }
      if (bestIdx === -1 || candidate.priority > thumbQueue[bestIdx].priority) {
        bestIdx = i;
      }
    }
    if (bestIdx === -1) {
      scheduleThumbQueueRetry(450);
      return;
    }

    const job = thumbQueue.splice(bestIdx, 1)[0];
    if (!job) break;

    const cached = thumbnailCache.get(job.id);
    if (cached && cached !== 'error') {
      job.resolve(cached);
      continue;
    }

    activeThumbJobs++;
    generateThumb(job.file, 1, undefined, 'visible')
      .then((url) => {
        if (url) {
          setThumbnailCacheEntry(job.id, url);
          invalidateThumbnailCount();
          window.dispatchEvent(new CustomEvent('thumb-generated', { detail: { id: job.id, videoId: job.id, url } }));
          job.resolve(url);
        } else {
          setThumbnailCacheEntry(job.id, 'error');
          job.resolve('error');
        }
      })
      .catch(() => {
        setThumbnailCacheEntry(job.id, 'error');
        job.resolve('error');
      })
      .finally(() => {
        activeThumbJobs = Math.max(0, activeThumbJobs - 1);
        pumpThumbQueue();
      });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('playback-state-change', ((e: CustomEvent) => {
    if (!e.detail?.isPlaying && thumbQueue.length > 0) {
      pumpThumbQueue();
    }
  }) as EventListener);
  window.addEventListener(MOUSE_IDLE_EVENT, () => {
    if (thumbQueue.length > 0) pumpThumbQueue();
  });
  window.addEventListener(THUMB_IDLE_CONFIG_EVENT, () => {
    if (thumbQueue.length > 0) pumpThumbQueue();
  });
}

let priorityCounter = 1;
export function requestQueuedThumbnail(id: string, file: File): Promise<string> {
  const existing = thumbnailCache.get(id);
  if (existing && existing !== 'error') {
    return Promise.resolve(existing);
  }
  const existingJob = thumbQueue.find((q) => q.id === id);
  if (existingJob) {
    existingJob.priority = ++priorityCounter;
    return new Promise((res) => {
      const prevResolve = existingJob.resolve;
      existingJob.resolve = (url) => {
        prevResolve(url);
        res(url);
      };
    });
  }
  return new Promise((resolve) => {
    thumbQueue.push({
      id,
      file,
      priority: ++priorityCounter,
      resolve,
    });
    pumpThumbQueue();
  });
}

const THUMB_NUMERIC_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});
const folderDisplayPathCache = new WeakMap<VideoFile, string>();

function getFolderDisplayPath(v: VideoFile): string {
  const cached = folderDisplayPathCache.get(v);
  if (cached !== undefined) return cached;
  let result = 'Root Folder';
  const clean = getCleanFolderPath(v);
  if (clean) {
    result = clean;
  } else if (v.relativePath) {
    const parts = v.relativePath.replace(/\\/g, '/').split('/');
    if (parts.length > 1) result = parts.slice(0, -1).join('/');
  }
  folderDisplayPathCache.set(v, result);
  return result;
}

function formatCardTimestamp(ts: number, timeFormat: '12h' | '24h'): string {
  const d = new Date(ts);
  const datePart = d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: timeFormat === '12h',
  });
  return `${datePart} · ${timePart}`;
}

function HighlightedText({
  text,
  tokens,
  className = '',
}: {
  text: string;
  tokens: string[];
  className?: string;
}) {
  if (!tokens || tokens.length === 0 || !text) {
    return <span className={className}>{text}</span>;
  }
  const escaped = tokens
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) {
    return <span className={className}>{text}</span>;
  }
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return (
    <span className={className}>
      {parts.map((part, idx) => {
        const isMatch = tokens.some((t) => part.toLowerCase() === t.toLowerCase());
        return isMatch ? (
          <mark
            key={idx}
            className="bg-amber-400/25 text-amber-200 rounded-sm px-0.5 font-semibold"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </span>
  );
}

interface ThumbGridContext {
  tileWidth: number;
}

const GridListWrapper = React.forwardRef<
  HTMLDivElement,
  GridListProps & ContextProp<ThumbGridContext>
>(({ style, children, context, ...props }, ref) => (
  <div
    ref={ref}
    {...props}
    style={{
      ...style,
      display: 'grid',
      gridTemplateColumns: `repeat(auto-fill, minmax(${context?.tileWidth || 220}px, 1fr))`,
      gap: '12px',
      padding: '12px 16px 24px 16px',
    }}
  >
    {children}
  </div>
));
GridListWrapper.displayName = 'ThumbGridListWrapper';

const GridItemWrapper = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & { 'data-index'?: number }
>(({ children, style, ...props }, ref) => (
  <div ref={ref} {...props} style={style} className="min-w-0">
    {children}
  </div>
));
GridItemWrapper.displayName = 'ThumbGridItemWrapper';

const VIRTUOSO_GRID_COMPONENTS: GridComponents<ThumbGridContext> = {
  List: GridListWrapper,
  Item: GridItemWrapper,
};

interface ThumbnailCardProps {
  video: VideoFile;
  tileWidth: number;
  aspect: ThumbAspect;
  isActivePlaying: boolean;
  highlightTokens: string[];
  timeFormat: '12h' | '24h';
  aiResult?: AiVisionMatchResult;
  onPreview: (video: VideoFile) => void;
  onPlay: (video: VideoFile, offsetSec?: number) => void;
  onToggleExclude: (video: VideoFile) => void;
  onFilterFolder: (folderPath: string) => void;
}

const ThumbnailCard: React.FC<ThumbnailCardProps> = React.memo(
  ({
    video,
    tileWidth,
    aspect,
    isActivePlaying,
    highlightTokens,
    timeFormat,
    aiResult,
    onPreview,
    onPlay,
    onToggleExclude,
    onFilterFolder,
  }) => {
    const cardRef = useRef<HTMLDivElement>(null);
    const isPic = isPhoto(video.file as any);
    const [thumbUrl, setThumbUrl] = useState<string>(() => thumbnailCache.get(video.id) || '');
    const [filmstripUrl, setFilmstripUrl] = useState<string>(() =>
      !isPic ? filmstripCache.get(video.id) || '' : ''
    );
    const [isInView, setIsInView] = useState(false);
    const [hoverFrac, setHoverFrac] = useState<number | null>(null);
    const hoverTimerRef = useRef<number | null>(null);

    const folderPath = useMemo(() => getFolderDisplayPath(video), [video]);
    const folderShort = useMemo(() => formatFolderDisplay(folderPath, 34), [folderPath]);
    const isCompact = tileWidth < 175;
    const daypart = useMemo(() => {
      const h = new Date(video.startTime).getHours();
      if (h >= 5 && h <= 8) return getDaypartMeta('dawn');
      if (h >= 9 && h <= 16) return getDaypartMeta('day');
      if (h >= 17 && h <= 20) return getDaypartMeta('dusk');
      return getDaypartMeta('night');
    }, [video.startTime]);

    // Sync cached thumbnails / filmstrips when available
    useEffect(() => {
      const sync = () => {
        const cached = thumbnailCache.get(video.id);
        if (cached && cached !== thumbUrl) {
          setThumbUrl(cached);
        }
        if (!isPic) {
          const strip = filmstripCache.get(video.id);
          if (strip && strip !== filmstripUrl) {
            setFilmstripUrl(strip);
          }
        }
      };
      sync();
      const onThumbUpdate = (e: Event) => {
        const detail = (e as CustomEvent)?.detail;
        if (!detail || detail.id === video.id || detail.videoId === video.id) sync();
      };
      const onFilmstripUpdate = (e: Event) => {
        const detail = (e as CustomEvent)?.detail;
        if (!detail || detail.id === video.id) sync();
      };
      window.addEventListener('thumb-generated', onThumbUpdate);
      window.addEventListener('filmstrip-generated', onFilmstripUpdate);
      return () => {
        window.removeEventListener('thumb-generated', onThumbUpdate);
        window.removeEventListener('filmstrip-generated', onFilmstripUpdate);
      };
    }, [video.id, isPic, thumbUrl, filmstripUrl]);

    // Lazy visibility observer
    useEffect(() => {
      const el = cardRef.current;
      if (!el) return;
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setIsInView(true);
          }
        },
        { rootMargin: '320px' }
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    // Request queued thumbnail when visible
    useEffect(() => {
      if (!isInView || !video.file) return;
      const existing = thumbnailCache.get(video.id);
      if (existing) {
        if (existing !== thumbUrl) setThumbUrl(existing);
        return;
      }
      let cancelled = false;
      requestQueuedThumbnail(video.id, video.file)
        .then((url) => {
          if (!cancelled && url) {
            setThumbUrl(url);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [isInView, video.id, video.file, thumbUrl]);

    useEffect(() => {
      return () => {
        if (hoverTimerRef.current !== null) {
          window.clearTimeout(hoverTimerRef.current);
        }
      };
    }, []);

    const handleMouseEnter = () => {
      if (isPic || !video.file) return;
      const existingStrip = filmstripCache.get(video.id);
      if (existingStrip && existingStrip !== 'error') {
        setFilmstripUrl(existingStrip);
        return;
      }
      if (ThumbnailPrioritization.isPlaying && !isActivePlaying) {
        return;
      }
      const triggerHoverStrip = () => {
        const idleCfg = getThumbIdleConfig();
        if (!video.file || isBackgroundProcessingPaused() || isQueuesPausedForUiOrPlayback() || (ThumbnailPrioritization.isPlaying && !isActivePlaying)) return;
        if (!isActivePlaying && (isUiBusy() || (idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs)))) {
          hoverTimerRef.current = window.setTimeout(
            triggerHoverStrip,
            Math.max(80, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 25),
          );
          return;
        }
        generateFilmstrip(video.file, 6, video.startTime || 0, undefined, undefined, isActivePlaying)
          .then((url) => {
            if (url) {
              setFilmstripCacheEntry(video.id, url);
              invalidateThumbnailCount();
              setFilmstripUrl(url);
              window.dispatchEvent(new CustomEvent('filmstrip-generated', { detail: { id: video.id } }));
            }
          })
          .catch(() => {});
      };
      const initialIdleDelay = Math.max(120, getThumbIdleConfig().mouseIdleDelayMs);
      hoverTimerRef.current = window.setTimeout(triggerHoverStrip, initialIdleDelay);
    };

    const handleMouseLeave = () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      setHoverFrac(null);
    };

    const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (isPic) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const frac = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
      setHoverFrac(frac);
    };

    const aspectClass =
      aspect === '16/9'
        ? 'aspect-video'
        : aspect === '4/3'
        ? 'aspect-[4/3]'
        : 'aspect-square';

    const showHoverFilmstrip =
      !isPic && hoverFrac !== null && filmstripUrl && filmstripUrl !== 'error';
    const filmstripFrameCount =
      (filmstripUrl ? filmstripMetaByUrl.get(filmstripUrl)?.frames : undefined) || 6;
    const frameIndex =
      hoverFrac !== null
        ? Math.min(filmstripFrameCount - 1, Math.max(0, Math.floor(hoverFrac * filmstripFrameCount)))
        : 0;
    const hoverTimeSec =
      hoverFrac !== null && video.duration > 0 ? Math.floor(hoverFrac * video.duration) : null;

    const { openContextMenu } = useContextMenu();

    const rotationStyle: React.CSSProperties | undefined =
      video.rotation && video.rotation !== 0
        ? { transform: `rotate(${video.rotation}deg)` }
        : undefined;

    return (
      <div
        ref={cardRef}
        onClick={() => onPreview(video)}
        onDoubleClick={() => onPlay(video)}
        onContextMenu={(e) => {
          openContextMenu(e, {
            type: 'file',
            path: getVideoAbsoluteOrRelativePath(video),
            name: video.name,
            mediaType: isPic ? 'photo' : 'video',
            video,
            sourceView: 'thumbnail-grid',
            onPlayPrimary: () => onPlay(video, hoverTimeSec ?? undefined),
          });
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`group relative rounded-xl overflow-hidden bg-zinc-950 border transition-all cursor-pointer select-none flex flex-col ${
          isActivePlaying
            ? 'border-blue-500 ring-2 ring-blue-500/40 shadow-[0_0_20px_rgba(59,130,246,0.22)]'
            : aiResult?.match
            ? 'border-emerald-500/80 ring-1 ring-emerald-500/35 shadow-[0_0_18px_rgba(16,185,129,0.18)]'
            : video.excluded
            ? 'border-zinc-800/70 opacity-60 hover:opacity-95 hover:border-zinc-600'
            : 'border-zinc-800/90 hover:border-zinc-600 hover:shadow-[0_8px_24px_rgba(0,0,0,0.6)]'
        }`}
        title={`${video.name}\nFolder: ${formatWindowsPath(folderPath)}\nClick to preview · Double-click to open in Player`}
      >
        {/* Media Thumbnail Frame */}
        <div
          data-thumb-zoom-target="true"
          onMouseMove={handleMouseMove}
          className={`relative w-full ${aspectClass} bg-zinc-900 overflow-hidden shrink-0`}
        >
          {showHoverFilmstrip ? (
            <div
              className="w-full h-full bg-no-repeat transition-[background-position] duration-75"
              style={{
                backgroundImage: `url("${filmstripUrl}")`,
                backgroundSize: `${filmstripFrameCount * 100}% 100%`,
                backgroundPosition: `${filmstripFrameCount > 1 ? (frameIndex / (filmstripFrameCount - 1)) * 100 : 0}% 0%`,
              }}
            />
          ) : thumbUrl && thumbUrl !== 'error' ? (
            <img
              src={thumbUrl}
              alt={video.name}
              loading="lazy"
              draggable={false}
              style={rotationStyle}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : thumbUrl === 'error' ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-zinc-900 via-zinc-950 to-zinc-900 text-zinc-500">
              {isPic ? (
                <ImageIcon className="w-7 h-7 text-zinc-600" />
              ) : (
                <Film className="w-7 h-7 text-zinc-600" />
              )}
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                {video.name.split('.').pop() || 'Media'}
              </span>
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-900 via-zinc-850 to-zinc-900 animate-pulse">
              {isPic ? (
                <ImageIcon className="w-6 h-6 text-zinc-700" />
              ) : (
                <Film className="w-6 h-6 text-zinc-700" />
              )}
            </div>
          )}

          {/* Top Scrim: Type & Daypart indicator + Quick Actions */}
          <div className="absolute inset-x-0 top-0 h-11 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none" />
          <div className="absolute top-1.5 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
            <span className="text-[11px] font-mono text-zinc-200 drop-shadow flex items-center gap-1 truncate">
              <span title={`${daypart.label} (${daypart.rangeText})`}>{daypart.icon}</span>
              {!isCompact && (
                <span className="tabular-nums text-zinc-200/90">
                  {isPic ? 'PHOTO' : formatDuration(video.duration || 0)}
                </span>
              )}
            </span>

            {/* Hover Action Buttons */}
            <div
              className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onPlay(video, hoverTimeSec ?? undefined)}
                className="w-6 h-6 rounded-md bg-blue-600/90 hover:bg-blue-500 text-white flex items-center justify-center shadow cursor-pointer transition-colors"
                title={hoverTimeSec !== null ? `Play from ${formatDuration(hoverTimeSec)}` : 'Open in Main Player'}
              >
                <Play className="w-3 h-3 fill-current ml-0.5" />
              </button>
              <button
                type="button"
                onClick={() => onPreview(video)}
                className="w-6 h-6 rounded-md bg-black/75 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center border border-white/15 cursor-pointer transition-colors"
                title="Quick Preview"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onToggleExclude(video)}
                className={`w-6 h-6 rounded-md flex items-center justify-center border cursor-pointer transition-colors ${
                  video.excluded
                    ? 'bg-amber-500/90 text-black border-amber-300'
                    : 'bg-black/75 hover:bg-zinc-800 text-zinc-300 border-white/15'
                }`}
                title={video.excluded ? 'Include in timeline' : 'Exclude from timeline'}
              >
                {video.excluded ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              </button>
            </div>
          </div>

          {/* Hover Scrub Line & Time Readout on Video */}
          {!isPic && hoverFrac !== null && (
            <>
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-amber-400/90 shadow-[0_0_6px_rgba(251,191,36,0.9)] pointer-events-none z-20"
                style={{ left: `${hoverFrac * 100}%` }}
              />
              {hoverTimeSec !== null && (
                <div
                  className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/85 text-amber-300 text-[10px] font-mono tabular-nums pointer-events-none z-20 border border-amber-400/30"
                >
                  {formatDuration(hoverTimeSec)}
                </div>
              )}
            </>
          )}

          {/* Bottom Scrim for compact aspect clarity */}
          <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/70 to-transparent pointer-events-none" />
        </div>

        {/* Clean Unboxed Card Metadata Footer */}
        <div className="px-2.5 py-2 flex flex-col gap-1 min-w-0 bg-zinc-950/95">
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <span
              className={`text-xs font-semibold truncate min-w-0 ${
                video.excluded
                  ? 'text-zinc-500 line-through'
                  : isActivePlaying
                  ? 'text-blue-300'
                  : 'text-zinc-100 group-hover:text-white'
              }`}
            >
              <HighlightedText text={video.name} tokens={highlightTokens} />
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 tabular-nums min-w-0">
            <span className="truncate">{formatCardTimestamp(video.startTime, timeFormat)}</span>
            {!isCompact && (
              <span className="shrink-0 text-zinc-400">{formatBytes(video.size || 0)}</span>
            )}
          </div>

          {!isCompact && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFilterFolder(folderPath);
              }}
              className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-blue-300 transition-colors text-left truncate min-w-0 cursor-pointer"
              title={`Filter thumbnails to folder: ${formatWindowsPath(folderPath)}`}
            >
              <Folder className="w-3 h-3 shrink-0 opacity-75" />
              <HighlightedText text={folderShort} tokens={highlightTokens} className="truncate" />
            </button>
          )}

          {aiResult?.match && (
            <div
              className="flex items-center gap-1 text-[10px] font-mono text-emerald-300/95 pt-0.5 border-t border-zinc-900 truncate min-w-0"
              title={`${aiResult.confidence}% · ${aiResult.reason}`}
            >
              <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="font-semibold tabular-nums shrink-0">{aiResult.confidence}%</span>
              <span className="text-zinc-400">·</span>
              <span className="truncate text-zinc-300">{aiResult.reason}</span>
            </div>
          )}
        </div>
      </div>
    );
  }
);
ThumbnailCard.displayName = 'ThumbnailCard';

export default function ThumbnailGridView({
  isActive,
  videos,
  timeRange,
  isEntireTimelineView,
  onClearTimeRange,
  daypartFilter,
  onDaypartFilterChange,
  searchQuery,
  onSearchQueryChange,
  searchScope,
  onSearchScopeChange,
  activePlayingVideo,
  includePhotos,
  onTogglePhotos,
  onPlayVideo,
  onRevealInList,
  onToggleExclude,
  activeAlbumName,
}: ThumbnailGridViewProps) {
  const { openContextMenu } = useContextMenu();
  const [tileWidth, setTileWidth] = useState<number>(() => {
    const saved = parseInt(safeLocalStorage.getItem('stitch_dvr_thumb_tile_width') || '220', 10);
    return !isNaN(saved) && saved >= 130 && saved <= 440 ? saved : 220;
  });
  const [sortField, setSortField] = useState<ThumbSortField>(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_thumb_sort_field') as ThumbSortField;
    return saved || 'date';
  });
  const [sortDir, setSortDir] = useState<ThumbSortDir>(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_thumb_sort_dir') as ThumbSortDir;
    return saved || 'desc';
  });
  const [groupBy, setGroupBy] = useState<ThumbGroupBy>(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_thumb_group') as ThumbGroupBy;
    return saved || 'none';
  });
  const [mediaType, setMediaType] = useState<ThumbMediaType>('all');
  const [aspect, setAspect] = useState<ThumbAspect>(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_thumb_aspect') as ThumbAspect;
    return saved || '16/9';
  });
  const [showExcluded, setShowExcluded] = useState<boolean>(false);
  const gridContentContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(1200);

  useEffect(() => {
    const el = gridContentContainerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-thumb-zoom-target="true"]')) return;
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const step = e.deltaY < 0 ? 16 : -16;
      setTileWidth((prev) => Math.max(130, Math.min(420, prev + step)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro?.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, []);
  const [respectTimeRange, setRespectTimeRange] = useState<boolean>(true);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [previewVideo, setPreviewVideo] = useState<VideoFile | null>(null);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string>('');
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string>('');
  const [previewZoom, setPreviewZoom] = useState<boolean>(false);
  const previewVideoElRef = useRef<HTMLVideoElement | null>(null);

  // AI Visual Search state (OFF by default until user connects LM Studio or Gemini)
  const [aiConfig, setAiConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState<boolean>(false);
  const [aiSearchMode, setAiSearchMode] = useState<boolean>(false);
  const [isAiScanning, setIsAiScanning] = useState<boolean>(false);
  const [aiProgress, setAiProgress] = useState<AiVisionProgress | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResultsMap, setAiResultsMap] = useState<Record<string, AiVisionMatchResult>>({});
  const [aiActiveQuery, setAiActiveQuery] = useState<string>('');
  const [aiShowMatchesOnly, setAiShowMatchesOnly] = useState<boolean>(true);
  const aiAbortRef = useRef<AbortController | null>(null);

  const timeFormat = getGlobalTimeFormat();

  useEffect(() => {
    const onAiCfg = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as AiVisionConfig | undefined;
      const next = detail || getAiVisionConfig();
      setAiConfig(next);
      if (next.provider === 'off') {
        setAiSearchMode(false);
        aiAbortRef.current?.abort();
        setIsAiScanning(false);
      }
    };
    window.addEventListener('stitch-ai-vision-config-changed', onAiCfg);
    return () => window.removeEventListener('stitch-ai-vision-config-changed', onAiCfg);
  }, []);

  useEffect(() => {
    if (timeRange && !isEntireTimelineView) {
      setRespectTimeRange(true);
    }
  }, [timeRange?.start, timeRange?.end, isEntireTimelineView]);

  useEffect(() => {
    safeLocalStorage.setItem('stitch_dvr_thumb_tile_width', String(tileWidth));
  }, [tileWidth]);
  useEffect(() => {
    safeLocalStorage.setItem('stitch_dvr_thumb_sort_field', sortField);
  }, [sortField]);
  useEffect(() => {
    safeLocalStorage.setItem('stitch_dvr_thumb_sort_dir', sortDir);
  }, [sortDir]);
  useEffect(() => {
    safeLocalStorage.setItem('stitch_dvr_thumb_group', groupBy);
  }, [groupBy]);
  useEffect(() => {
    safeLocalStorage.setItem('stitch_dvr_thumb_aspect', aspect);
  }, [aspect]);

  const highlightTokens = useMemo(
    () => (aiSearchMode ? [] : getHighlightTokens(searchQuery, false)),
    [searchQuery, aiSearchMode]
  );

  // Upload large datasets to Web Worker so filtering & sorting never block main thread
  const thumbDatasetVersionRef = useRef(0);
  const [workerDatasetVersion, setWorkerDatasetVersion] = useState(0);
  const [workerFilteredResult, setWorkerFilteredResult] = useState<{
    version: number;
    items: VideoFile[];
    bytes: number;
    duration: number;
  } | null>(null);
  const useWorkerQuery = videos.length >= 5000;

  useEffect(() => {
    if (!isActive || !useWorkerQuery) return;
    const nextVer = ++thumbDatasetVersionRef.current;
    let cancelled = false;
    // Build lightweight worker rows in idle slice so initial paint happens first
    const timer = setTimeout(() => {
      if (cancelled) return;
      const items: WorkerThumbItem[] = new Array(videos.length);
      for (let i = 0; i < videos.length; i++) {
        const v = videos[i];
        const folder = getFolderDisplayPath(v);
        items[i] = {
          idx: i,
          name: v.name || '',
          folder,
          folderLower: folder.toLowerCase(),
          nameLower: (v.file?.name || v.name || '').toLowerCase(),
          startTime: v.startTime || 0,
          size: v.size || 0,
          duration: v.duration || 0,
          isPic: isPhoto(v.file as any),
          excluded: Boolean(v.excluded),
          hour: new Date(v.startTime || 0).getHours(),
        };
      }
      if (uploadThumbDatasetToWorker('thumbs-main', nextVer, items)) {
        setWorkerDatasetVersion(nextVer);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isActive, useWorkerQuery, videos]);

  // Distinct folder list for quick jump dropdown (deferred when view inactive)
  const availableFolders = useMemo(() => {
    if (!isActive) return [];
    const counts = new Map<string, number>();
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (!showExcluded && v.excluded) continue;
      const fp = getFolderDisplayPath(v);
      counts.set(fp, (counts.get(fp) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([path, count]) => ({ path, count, display: formatFolderDisplay(path, 48) }))
      .sort((a, b) => THUMB_NUMERIC_COLLATOR.compare(a.display, b.display));
  }, [isActive, videos, showExcluded]);

  // Base counts for type toggle
  const mediaCounts = useMemo(() => {
    if (!isActive) return { vidCount: 0, photoCount: 0, excludedCount: 0, total: 0 };
    let vidCount = 0;
    let photoCount = 0;
    let excludedCount = 0;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (v.excluded) {
        excludedCount++;
        if (!showExcluded) continue;
      }
      if (isPhoto(v.file as any)) photoCount++;
      else vidCount++;
    }
    return { vidCount, photoCount, excludedCount, total: vidCount + photoCount };
  }, [isActive, videos, showExcluded]);

  // Pre-filter candidate pool (respects type, timeRange, daypart, folder, excluded)
  const scopeCandidateVideos = useMemo(() => {
    if (!isActive) return [];
    const useRange = respectTimeRange && !isEntireTimelineView && timeRange !== null;
    return videos.filter((v) => {
      if (!showExcluded && v.excluded) return false;

      const isPic = isPhoto(v.file as any);
      if (mediaType === 'videos' && isPic) return false;
      if (mediaType === 'photos' && !isPic) return false;

      if (useRange && timeRange) {
        const vEnd = v.startTime + (v.duration ? v.duration * 1000 : 2000);
        if (v.startTime > timeRange.end || vEnd < timeRange.start) return false;
      }

      if (daypartFilter !== 'all' && !isVideoMatchingDaypart(v, daypartFilter)) {
        return false;
      }

      if (selectedFolder && getFolderDisplayPath(v) !== selectedFolder) {
        return false;
      }

      return true;
    });
  }, [
    isActive,
    videos,
    showExcluded,
    mediaType,
    respectTimeRange,
    isEntireTimelineView,
    timeRange,
    daypartFilter,
    selectedFolder,
  ]);

  const hasAiResults = Object.keys(aiResultsMap).length > 0 || aiActiveQuery !== '';

  // Run large-library filter+sort on Web Worker when dataset is uploaded
  useEffect(() => {
    if (!isActive || !useWorkerQuery || workerDatasetVersion === 0) return;
    let cancelled = false;
    const useRange = respectTimeRange && !isEntireTimelineView && timeRange !== null;
    const hasSearch = !!(searchQuery && searchQuery.trim());
    const hasAdvancedOps =
      hasSearch && /[:*?"()|]|(\bAND\b|\bOR\b|\bNOT\b)/i.test(searchQuery);

    let allowedMask: Uint8Array | null = null;
    if (aiActiveQuery) {
      allowedMask = new Uint8Array(videos.length);
      for (let i = 0; i < videos.length; i++) {
        allowedMask[i] = !aiShowMatchesOnly || aiResultsMap[videos[i].id]?.match === true ? 1 : 0;
      }
    } else if (!aiSearchMode && hasAdvancedOps) {
      allowedMask = new Uint8Array(videos.length);
      for (let i = 0; i < videos.length; i++) {
        allowedMask[i] = isVideoMatchingSearch(videos[i], searchQuery, searchScope).matches ? 1 : 0;
      }
    }

    let aiConfidenceByIdx: Float32Array | null = null;
    if (aiActiveQuery && aiShowMatchesOnly) {
      aiConfidenceByIdx = new Float32Array(videos.length);
      for (let i = 0; i < videos.length; i++) {
        aiConfidenceByIdx[i] = aiResultsMap[videos[i].id]?.confidence ?? 0;
      }
    }

    void runThumbQueryInWorker({
      datasetKey: 'thumbs-main',
      datasetVersion: workerDatasetVersion,
      showExcluded,
      mediaType,
      timeRange: useRange && timeRange ? { start: timeRange.start, end: timeRange.end } : null,
      daypart: daypartFilter,
      selectedFolder,
      searchQuery: aiSearchMode ? '' : searchQuery,
      includeFiles: searchScope.includeFiles,
      includeFolders: searchScope.includeFolders,
      sortField,
      sortDir,
      allowedMask,
      aiConfidenceByIdx,
    }).then((res) => {
      if (cancelled || res.stale || !res.indices) return;
      const idxArr = res.indices;
      const mapped: VideoFile[] = new Array(idxArr.length);
      for (let i = 0; i < idxArr.length; i++) {
        mapped[i] = videos[idxArr[i]];
      }
      setWorkerFilteredResult({
        version: workerDatasetVersion,
        items: mapped,
        bytes: res.bytes || 0,
        duration: res.duration || 0,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    isActive,
    useWorkerQuery,
    workerDatasetVersion,
    videos,
    showExcluded,
    mediaType,
    respectTimeRange,
    isEntireTimelineView,
    timeRange,
    daypartFilter,
    selectedFolder,
    searchQuery,
    searchScope,
    sortField,
    sortDir,
    aiActiveQuery,
    aiShowMatchesOnly,
    aiResultsMap,
    aiSearchMode,
  ]);

  // Filtered & sorted list (sync fast path for <5k items or initial render before worker completes)
  const syncFilteredVideos = useMemo(() => {
    if (!isActive) return [];
    if (useWorkerQuery && workerFilteredResult && workerFilteredResult.version === workerDatasetVersion) {
      return workerFilteredResult.items;
    }
    const hasSearch = !!(searchQuery && searchQuery.trim());

    const list = scopeCandidateVideos.filter((v) => {
      if (aiActiveQuery) {
        if (aiShowMatchesOnly) {
          return aiResultsMap[v.id]?.match === true;
        }
        return true;
      }

      if (!aiSearchMode && hasSearch) {
        const res = isVideoMatchingSearch(v, searchQuery, searchScope);
        if (!res.matches) return false;
      }

      return true;
    });

    const dirMult = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (aiActiveQuery && aiShowMatchesOnly) {
        const confA = aiResultsMap[a.id]?.confidence ?? 0;
        const confB = aiResultsMap[b.id]?.confidence ?? 0;
        if (confB !== confA) return confB - confA;
      }

      let cmp = 0;
      if (sortField === 'date') {
        cmp = a.startTime - b.startTime;
      } else if (sortField === 'name') {
        cmp = THUMB_NUMERIC_COLLATOR.compare(a.name, b.name);
      } else if (sortField === 'size') {
        cmp = (a.size || 0) - (b.size || 0);
      } else if (sortField === 'duration') {
        cmp = (a.duration || 0) - (b.duration || 0);
      } else if (sortField === 'folder') {
        cmp = THUMB_NUMERIC_COLLATOR.compare(getFolderDisplayPath(a), getFolderDisplayPath(b));
      } else if (sortField === 'type') {
        const aType = isPhoto(a.file as any) ? 'photo' : 'video';
        const bType = isPhoto(b.file as any) ? 'photo' : 'video';
        cmp = aType < bType ? -1 : aType > bType ? 1 : 0;
      }
      if (cmp === 0) cmp = a.startTime - b.startTime;
      return cmp * dirMult;
    });

    return list;
  }, [
    isActive,
    useWorkerQuery,
    workerFilteredResult,
    workerDatasetVersion,
    scopeCandidateVideos,
    aiActiveQuery,
    aiShowMatchesOnly,
    aiResultsMap,
    aiSearchMode,
    searchQuery,
    searchScope,
    sortField,
    sortDir,
  ]);

  const filteredVideos = syncFilteredVideos;

  const aiMatchCount = useMemo(
    () => (Object.values(aiResultsMap) as AiVisionMatchResult[]).filter((r) => r.match).length,
    [aiResultsMap]
  );

  const handleClearAiSearch = useCallback(() => {
    aiAbortRef.current?.abort();
    setIsAiScanning(false);
    setAiProgress(null);
    setAiError(null);
    setAiResultsMap({});
    setAiActiveQuery('');
  }, []);

  const handleRunAiScan = useCallback(async () => {
    if (aiConfig.provider === 'off') {
      setIsAiSettingsOpen(true);
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setAiError('Type what you are looking for first (e.g. "Find a picture of a track light head").');
      return;
    }
    if (scopeCandidateVideos.length === 0) {
      setAiError('No media items in the current view to scan.');
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiSearchMode(true);
    setAiActiveQuery(q);
    setAiShowMatchesOnly(true);
    setAiResultsMap({});
    setAiError(null);
    setIsAiScanning(true);
    setAiProgress({
      scanned: 0,
      total: scopeCandidateVideos.length,
      matchesFound: 0,
      currentItemName: scopeCandidateVideos[0]?.name || '',
      statusText: 'Starting AI visual scan...',
    });

    try {
      const summary = await runAiVisionSearch({
        query: q,
        videos: scopeCandidateVideos,
        config: aiConfig,
        signal: controller.signal,
        onProgress: (p) => setAiProgress(p),
        onResultsBatch: (batchRes) => {
          setAiResultsMap((prev) => {
            const next = { ...prev };
            for (const r of batchRes) next[r.videoId] = r;
            return next;
          });
        },
      });

      if (summary.error) {
        setAiError(summary.error);
      }
    } catch (err: unknown) {
      if ((err as Error)?.name !== 'AbortError') {
        setAiError(err instanceof Error ? err.message : 'AI visual scan failed.');
      }
    } finally {
      setIsAiScanning(false);
    }
  }, [aiConfig, searchQuery, scopeCandidateVideos]);

  const summaryStats = useMemo(() => {
    if (useWorkerQuery && workerFilteredResult && workerFilteredResult.version === workerDatasetVersion) {
      return { bytes: workerFilteredResult.bytes, duration: workerFilteredResult.duration };
    }
    let bytes = 0;
    let duration = 0;
    for (let i = 0; i < filteredVideos.length; i++) {
      const v = filteredVideos[i];
      bytes += v.size || 0;
      duration += v.duration || 0;
    }
    return { bytes, duration };
  }, [filteredVideos, useWorkerQuery, workerFilteredResult, workerDatasetVersion]);

  // Grouped sections when groupBy !== 'none'
  const groupedSections = useMemo(() => {
    if (!isActive || groupBy === 'none') return [];
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        subtitle?: string;
        items: VideoFile[];
        size: number;
        duration: number;
        sortOrder: number;
      }
    >();

    for (const v of filteredVideos) {
      let key = '';
      let title = '';
      let subtitle: string | undefined;
      let sortOrder = v.startTime;

      if (groupBy === 'folder') {
        key = getFolderDisplayPath(v);
        title = formatFolderDisplay(key, 64);
        subtitle = formatWindowsPath(key);
      } else if (groupBy === 'date') {
        const d = new Date(v.startTime);
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
        title = d.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
      } else if (groupBy === 'daypart') {
        const h = new Date(v.startTime).getHours();
        const dp: DaypartFilter =
          h >= 5 && h <= 8
            ? 'dawn'
            : h >= 9 && h <= 16
            ? 'day'
            : h >= 17 && h <= 20
            ? 'dusk'
            : 'night';
        const meta = getDaypartMeta(dp);
        key = dp;
        title = `${meta.icon} ${meta.label} (${meta.rangeText})`;
        sortOrder = dp === 'dawn' ? 1 : dp === 'day' ? 2 : dp === 'dusk' ? 3 : 4;
      }

      if (!map.has(key)) {
        map.set(key, {
          key,
          title,
          subtitle,
          items: [],
          size: 0,
          duration: 0,
          sortOrder,
        });
      }
      const grp = map.get(key)!;
      grp.items.push(v);
      grp.size += v.size || 0;
      grp.duration += v.duration || 0;
    }

    const sections = Array.from(map.values());
    if (groupBy === 'daypart') {
      sections.sort((a, b) => a.sortOrder - b.sortOrder);
    } else if (groupBy === 'folder') {
      sections.sort((a, b) => THUMB_NUMERIC_COLLATOR.compare(a.title, b.title));
    } else {
      sections.sort((a, b) => (sortDir === 'asc' ? a.sortOrder - b.sortOrder : b.sortOrder - a.sortOrder));
    }
    return sections;
  }, [isActive, filteredVideos, groupBy, sortDir]);

  type GroupedVirtualRow =
    | {
        kind: 'header';
        key: string;
        sec: {
          key: string;
          title: string;
          subtitle?: string;
          items: VideoFile[];
          size: number;
          duration: number;
        };
      }
    | { kind: 'gridRow'; key: string; items: VideoFile[] };

  const groupedColumnCount = useMemo(() => {
    const usable = Math.max(240, containerWidth - 32);
    return Math.max(1, Math.floor((usable + 12) / (tileWidth + 12)));
  }, [containerWidth, tileWidth]);

  const groupedVirtualRows = useMemo<GroupedVirtualRow[]>(() => {
    if (!isActive || groupBy === 'none' || groupedSections.length === 0) return [];
    const rows: GroupedVirtualRow[] = [];
    for (let s = 0; s < groupedSections.length; s++) {
      const sec = groupedSections[s];
      rows.push({ kind: 'header', key: `hdr:${sec.key}`, sec });
      if (!collapsedGroups[sec.key]) {
        for (let i = 0; i < sec.items.length; i += groupedColumnCount) {
          rows.push({
            kind: 'gridRow',
            key: `row:${sec.key}:${i}`,
            items: sec.items.slice(i, i + groupedColumnCount),
          });
        }
      }
    }
    return rows;
  }, [isActive, groupBy, groupedSections, collapsedGroups, groupedColumnCount]);

  // Quick Preview Modal media object URL management
  useEffect(() => {
    setPreviewZoom(false);
    if (!previewVideo || !previewVideo.file) {
      setPreviewPhotoUrl('');
      setPreviewVideoUrl('');
      return;
    }
    if (isPhoto(previewVideo.file as any)) {
      const url = createPlayableMediaUrl(previewVideo.file) || '';
      setPreviewPhotoUrl(url);
      setPreviewVideoUrl('');
      return () => revokePlayableMediaUrl(url);
    } else {
      const url = createPlayableMediaUrl(previewVideo.file) || '';
      setPreviewVideoUrl(url);
      setPreviewPhotoUrl('');
      return () => revokePlayableMediaUrl(url);
    }
  }, [previewVideo]);

  const previewIndex = useMemo(() => {
    if (!previewVideo) return -1;
    return filteredVideos.findIndex((v) => v.id === previewVideo.id);
  }, [previewVideo, filteredVideos]);

  // Keyboard navigation in preview modal
  useEffect(() => {
    if (!isActive || !previewVideo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPreviewVideo(null);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (filteredVideos.length > 0 && previewIndex >= 0) {
          setPreviewVideo(filteredVideos[(previewIndex + 1) % filteredVideos.length]);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (filteredVideos.length > 0 && previewIndex >= 0) {
          setPreviewVideo(
            filteredVideos[(previewIndex - 1 + filteredVideos.length) % filteredVideos.length]
          );
        }
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        const offset = previewVideoElRef.current?.currentTime || 0;
        onPlayVideo(previewVideo, offset > 0.25 ? offset : undefined);
        setPreviewVideo(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, previewVideo, previewIndex, filteredVideos, onPlayVideo]);

  const gridContext = useMemo<ThumbGridContext>(() => ({ tileWidth }), [tileWidth]);

  const renderGridItem = useCallback(
    (_index: number, item: VideoFile) => (
      <ThumbnailCard
        video={item}
        tileWidth={tileWidth}
        aspect={aspect}
        isActivePlaying={activePlayingVideo?.id === item.id}
        highlightTokens={highlightTokens}
        timeFormat={timeFormat}
        aiResult={aiResultsMap[item.id]}
        onPreview={setPreviewVideo}
        onPlay={onPlayVideo}
        onToggleExclude={onToggleExclude}
        onFilterFolder={(fp) => setSelectedFolder((prev) => (prev === fp ? null : fp))}
      />
    ),
    [tileWidth, aspect, activePlayingVideo?.id, highlightTokens, timeFormat, aiResultsMap, onPlayVideo, onToggleExclude]
  );

  const hasActiveFilters =
    !!(searchQuery && searchQuery.trim()) ||
    daypartFilter !== 'all' ||
    mediaType !== 'all' ||
    selectedFolder !== null ||
    hasAiResults ||
    (respectTimeRange && !isEntireTimelineView && timeRange !== null);

  const handleResetAllFilters = () => {
    onSearchQueryChange('');
    onDaypartFilterChange('all');
    setMediaType('all');
    setSelectedFolder(null);
    handleClearAiSearch();
    if (!isEntireTimelineView) {
      onClearTimeRange();
    }
  };

  const sizePreset =
    tileWidth <= 165 ? 'S' : tileWidth <= 240 ? 'M' : tileWidth <= 325 ? 'L' : 'XL';

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-zinc-950 text-zinc-100 select-none">
      {/* Top Toolbar */}
      <div className="shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-4 py-2.5 flex flex-col gap-2">
        {/* Row 1: Search, Type, Sort, Group, Size */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Search Field + File/Folder Scope + AI Vision Hook */}
          <div className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-2xl">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && aiSearchMode && aiConfig.provider !== 'off') {
                    e.preventDefault();
                    handleRunAiScan();
                  }
                }}
                placeholder={
                  aiSearchMode && aiConfig.provider !== 'off'
                    ? 'AI Visual Search: e.g. "Find a picture of a track light head"...'
                    : 'Search filenames, folders, or partial words...'
                }
                className={`w-full bg-zinc-950 border rounded-lg pl-8 pr-8 py-1.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none transition-colors ${
                  aiSearchMode && aiConfig.provider !== 'off'
                    ? 'border-emerald-500/70 focus:border-emerald-400'
                    : 'border-zinc-800 focus:border-blue-500'
                }`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchQueryChange('');
                    handleClearAiSearch();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const next = { ...searchScope, includeFiles: !searchScope.includeFiles };
                if (!next.includeFiles && !next.includeFolders) next.includeFolders = true;
                onSearchScopeChange(next);
              }}
              className={`px-2 py-1.5 rounded-lg text-xs font-mono border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 ${
                searchScope.includeFiles
                  ? 'bg-blue-600/20 border-blue-500/70 text-blue-300 font-semibold'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
              }`}
              title="Match partial words in filenames"
            >
              <span>Files</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = { ...searchScope, includeFolders: !searchScope.includeFolders };
                if (!next.includeFolders && !next.includeFiles) next.includeFiles = true;
                onSearchScopeChange(next);
              }}
              className={`px-2 py-1.5 rounded-lg text-xs font-mono border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 ${
                searchScope.includeFolders
                  ? 'bg-blue-600/20 border-blue-500/70 text-blue-300 font-semibold'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
              }`}
              title="Match partial words in folder paths"
            >
              <span>Folders</span>
            </button>

            {/* AI Visual Search Controls (Off by default) */}
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 shrink-0">
              {aiConfig.provider === 'off' ? (
                <button
                  type="button"
                  onClick={() => setIsAiSettingsOpen(true)}
                  className="px-2 py-1 rounded-md text-xs font-mono text-zinc-400 hover:text-white cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
                  title="AI Visual Search is Off by default. Click to connect LM Studio, Ollama, or your own Gemini API key."
                >
                  <Sparkles className="w-3.5 h-3.5 text-zinc-500" />
                  <span>AI: Off</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (isAiScanning) {
                        aiAbortRef.current?.abort();
                        setIsAiScanning(false);
                      } else {
                        handleRunAiScan();
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1 ${
                      isAiScanning
                        ? 'bg-red-600 hover:bg-red-500 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                    title={
                      isAiScanning
                        ? 'Stop AI visual scan'
                        : `Scan thumbnails visually using ${getAiProviderDisplayName(aiConfig.provider)}`
                    }
                  >
                    {isAiScanning ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop AI</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI Scan</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiSearchMode((m) => !m)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors whitespace-nowrap ${
                      aiSearchMode
                        ? 'text-emerald-300 bg-emerald-950/60'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                    title="Toggle AI natural-language prompt mode (bypasses strict filename filtering)"
                  >
                    {aiSearchMode ? 'Prompt' : 'Text'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAiSettingsOpen(true)}
                    className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer transition-colors"
                    title="AI Vision Connection Settings (LM Studio / Ollama / Gemini BYOK)"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Media Type Filter */}
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 shrink-0">
            {([
              { id: 'all', label: 'All' },
              { id: 'videos', label: `Videos (${mediaCounts.vidCount})` },
              { id: 'photos', label: `Photos (${mediaCounts.photoCount})` },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMediaType(t.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  mediaType === t.id
                    ? 'bg-zinc-800 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Sort Field + Direction */}
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 shrink-0">
            <span className="text-[11px] font-mono text-zinc-500 whitespace-nowrap">Sort:</span>
            <select
              value={sortField}
              onChange={(e) => setSortField(e.target.value as ThumbSortField)}
              className="bg-transparent text-xs font-mono text-zinc-100 focus:outline-none cursor-pointer pr-1"
            >
              <option value="date" className="bg-zinc-900">Date</option>
              <option value="name" className="bg-zinc-900">Name</option>
              <option value="size" className="bg-zinc-900">File Size</option>
              <option value="duration" className="bg-zinc-900">Duration</option>
              <option value="folder" className="bg-zinc-900">Folder</option>
              <option value="type" className="bg-zinc-900">Type</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title={sortDir === 'asc' ? 'Ascending (click for Descending)' : 'Descending (click for Ascending)'}
            >
              {sortDir === 'asc' ? (
                <ArrowUp className="w-3.5 h-3.5 text-blue-400" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5 text-blue-400" />
              )}
            </button>
          </div>

          {/* Grouping Selector */}
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 shrink-0">
            <span className="text-[11px] font-mono text-zinc-500 whitespace-nowrap">Group:</span>
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as ThumbGroupBy)}
              className="bg-transparent text-xs font-mono text-zinc-100 focus:outline-none cursor-pointer"
            >
              <option value="none" className="bg-zinc-900">Flat Grid</option>
              <option value="folder" className="bg-zinc-900">Folder</option>
              <option value="date" className="bg-zinc-900">Date</option>
              <option value="daypart" className="bg-zinc-900">Time of Day</option>
            </select>
          </div>

          {/* Resize Slider & Size Presets */}
          <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <input
              type="range"
              min={130}
              max={420}
              step={10}
              value={tileWidth}
              onChange={(e) => setTileWidth(parseInt(e.target.value, 10))}
              className="w-24 accent-blue-500 cursor-pointer"
              title={`Thumbnail width: ${tileWidth}px`}
            />
            <div className="flex items-center gap-0.5">
              {([
                { label: 'S', w: 150 },
                { label: 'M', w: 220 },
                { label: 'L', w: 300 },
                { label: 'XL', w: 390 },
              ] as const).map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setTileWidth(preset.w)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                    sizePreset === preset.label
                      ? 'bg-blue-600 text-white font-bold'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="h-3.5 w-px bg-zinc-800" />
            <select
              value={aspect}
              onChange={(e) => setAspect(e.target.value as ThumbAspect)}
              className="bg-transparent text-[11px] font-mono text-zinc-300 focus:outline-none cursor-pointer"
              title="Thumbnail aspect ratio"
            >
              <option value="16/9" className="bg-zinc-900">16:9</option>
              <option value="4/3" className="bg-zinc-900">4:3</option>
              <option value="1/1" className="bg-zinc-900">1:1</option>
            </select>
          </div>
        </div>

        {/* Row 2: Daypart Sync + Folder Quick Jump + Date Scope + Stats */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* Daypart Filter Sync (Dawn / Day / Dusk / Night) */}
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 shrink-0">
              {([
                { id: 'all', icon: '🌐', label: 'All' },
                { id: 'dawn', icon: '🌅', label: 'Dawn' },
                { id: 'day', icon: '☀️', label: 'Day' },
                { id: 'dusk', icon: '🌆', label: 'Dusk' },
                { id: 'night', icon: '🌙', label: 'Night' },
              ] as const).map((dp) => {
                const active = daypartFilter === dp.id;
                const isFiltering = active && dp.id !== 'all';
                return (
                  <button
                    key={dp.id}
                    type="button"
                    onClick={() => onDaypartFilterChange(dp.id)}
                    className={`px-2 py-0.5 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 ${
                      isFiltering
                        ? 'bg-amber-500 text-black font-bold'
                        : active
                        ? 'bg-zinc-800 text-white font-semibold'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                    title={getDaypartMeta(dp.id).rangeText}
                  >
                    <span>{dp.icon}</span>
                    <span>{dp.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Folder Quick Filter Dropdown */}
            {availableFolders.length > 1 && (
              <div className="flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-0.5 min-w-0 max-w-xs">
                <FolderOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <select
                  value={selectedFolder || ''}
                  onChange={(e) => setSelectedFolder(e.target.value || null)}
                  className="bg-transparent text-xs font-mono text-zinc-200 focus:outline-none cursor-pointer truncate max-w-[220px]"
                  title="Filter thumbnails by folder"
                >
                  <option value="" className="bg-zinc-900">
                    All Folders ({availableFolders.length})
                  </option>
                  {availableFolders.map((f) => (
                    <option key={f.path} value={f.path} className="bg-zinc-900">
                      {f.display} ({f.count})
                    </option>
                  ))}
                </select>
                {selectedFolder && (
                  <button
                    type="button"
                    onClick={() => setSelectedFolder(null)}
                    className="text-zinc-400 hover:text-white cursor-pointer shrink-0"
                    title="Clear folder filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Time Range Bin Scope Toggle */}
            {!isEntireTimelineView && timeRange && (
              <div className="flex items-center gap-1 bg-blue-950/50 border border-blue-700/60 rounded-lg px-2 py-0.5 text-blue-200 shrink-0">
                <Calendar className="w-3 h-3 text-blue-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => setRespectTimeRange((prev) => !prev)}
                  className="hover:text-white cursor-pointer whitespace-nowrap"
                  title={
                    respectTimeRange
                      ? 'Filtered to selected sidebar date/time bin. Click to ignore date filter.'
                      : 'Ignoring sidebar date filter. Click to apply selected date bin.'
                  }
                >
                  {respectTimeRange
                    ? `Bin: ${new Date(timeRange.start).toLocaleDateString()}`
                    : 'All Dates (Bin Paused)'}
                </button>
                <button
                  type="button"
                  onClick={onClearTimeRange}
                  className="text-blue-300 hover:text-white cursor-pointer ml-0.5"
                  title="Show entire album date range"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Show Excluded Toggle */}
            {mediaCounts.excludedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowExcluded((prev) => !prev)}
                className={`px-2 py-0.5 rounded-lg border text-xs font-mono cursor-pointer transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
                  showExcluded
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {showExcluded ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span>Excluded ({mediaCounts.excludedCount})</span>
              </button>
            )}

            {/* Enable Photos prompt if photos aren't currently scanned */}
            {!includePhotos && mediaCounts.photoCount === 0 && onTogglePhotos && (
              <button
                type="button"
                onClick={onTogglePhotos}
                className="px-2 py-0.5 rounded-lg border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-mono cursor-pointer transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
                title="Enable photo scanning so pictures also appear in Thumbnails"
              >
                <ImageIcon className="w-3 h-3 text-emerald-400" />
                <span>Include Photos</span>
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="px-2 py-0.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-mono cursor-pointer transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>

          {/* Unboxed Tabular Stats Summary */}
          <div className="flex items-center gap-2 text-zinc-400 tabular-nums shrink-0">
            <span className="text-zinc-200 font-semibold">
              {filteredVideos.length} {filteredVideos.length === 1 ? 'item' : 'items'}
            </span>
            {filteredVideos.length !== mediaCounts.total && (
              <span className="text-zinc-500">of {mediaCounts.total}</span>
            )}
            <span className="text-zinc-600">·</span>
            <span>{formatBytes(summaryStats.bytes)}</span>
            <span className="text-zinc-600">·</span>
            <span>{formatDuration(summaryStats.duration)}</span>
          </div>
        </div>

        {/* AI Visual Scan Live Status & Controls */}
        {(isAiScanning || hasAiResults || aiError) && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Sparkles
                className={`w-3.5 h-3.5 shrink-0 ${
                  aiError
                    ? 'text-red-400'
                    : isAiScanning
                    ? 'text-emerald-400 animate-pulse'
                    : 'text-emerald-400'
                }`}
              />
              {aiError ? (
                <span className="text-red-300 truncate">{aiError}</span>
              ) : isAiScanning && aiProgress ? (
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="text-zinc-200 truncate">
                    {aiProgress.statusText}
                  </span>
                  <div className="w-28 h-1.5 rounded-full bg-zinc-800 overflow-hidden shrink-0">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-150"
                      style={{
                        width: `${Math.round(
                          (aiProgress.scanned / Math.max(1, aiProgress.total)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                  <span className="text-emerald-300 tabular-nums shrink-0">
                    {aiProgress.scanned}/{aiProgress.total} · {aiMatchCount} found
                  </span>
                </div>
              ) : (
                <span className="text-zinc-200 truncate">
                  AI Visual Search ({getAiProviderDisplayName(aiConfig.provider)}):{' '}
                  <strong className="text-emerald-300 tabular-nums">{aiMatchCount}</strong>{' '}
                  {aiMatchCount === 1 ? 'match' : 'matches'} for &ldquo;{aiActiveQuery}&rdquo;
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {hasAiResults && (
                <button
                  type="button"
                  onClick={() => setAiShowMatchesOnly((m) => !m)}
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-mono cursor-pointer transition-colors ${
                    aiShowMatchesOnly
                      ? 'bg-emerald-600/25 border-emerald-500/70 text-emerald-200 font-semibold'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {aiShowMatchesOnly ? `Matches Only (${aiMatchCount})` : 'Showing All Items'}
                </button>
              )}
              <button
                type="button"
                onClick={handleClearAiSearch}
                className="px-2 py-0.5 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[11px] cursor-pointer"
              >
                Clear AI
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      <div ref={gridContentContainerRef} className="flex-1 min-h-0 relative overflow-hidden">
        {videos.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 gap-3 text-zinc-500">
            <Grid className="w-10 h-10 text-zinc-700" />
            <div className="text-sm font-semibold text-zinc-300">
              No media loaded{activeAlbumName ? ` in "${activeAlbumName}"` : ''}
            </div>
            <p className="text-xs max-w-md text-zinc-500">
              Open an album or load folders to browse videos and photos in the thumbnail grid.
            </p>
          </div>
        ) : filteredVideos.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 gap-3 text-zinc-500">
            <Search className="w-9 h-9 text-zinc-700" />
            <div className="text-sm font-semibold text-zinc-300">
              No matching videos or photos found
            </div>
            <p className="text-xs max-w-md text-zinc-500">
              Try adjusting your search keywords, Dawn/Day/Dusk/Night filter, media type, or date range.
            </p>
            <div className="flex items-center gap-2 mt-1">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Show All Loaded Media
                </button>
              )}
              {mediaType === 'photos' && !includePhotos && onTogglePhotos && (
                <button
                  type="button"
                  onClick={onTogglePhotos}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Scan & Include Photos
                </button>
              )}
            </div>
          </div>
        ) : !isActive ? (
          <div className="w-full h-full" />
        ) : groupBy === 'none' ? (
          <VirtuosoGrid
            style={{ height: '100%', width: '100%' }}
            data={filteredVideos}
            context={gridContext}
            components={VIRTUOSO_GRID_COMPONENTS}
            overscan={350}
            computeItemKey={(_index, item) => item.id}
            itemContent={renderGridItem}
          />
        ) : (
          <Virtuoso
            style={{ height: '100%', width: '100%' }}
            data={groupedVirtualRows}
            overscan={420}
            computeItemKey={(_index, row) => row.key}
            itemContent={(_index, row) => {
              if (row.kind === 'header') {
                const sec = row.sec;
                const isCollapsed = !!collapsedGroups[sec.key];
                return (
                  <div className="px-4 pt-3 pb-2">
                    <div
                      onContextMenu={(e) => {
                        if (groupBy !== 'folder') return;
                        const folderPath = normalizeContextPathForDisplay(sec.subtitle || sec.key);
                        openContextMenu(e, {
                          type: 'folder',
                          path: folderPath,
                          name: sec.title,
                          videosInScope: sec.items,
                          sourceView: 'thumbnail-grid-group',
                          onOpenBrowse: () =>
                            setSelectedFolder((prev) => (prev === sec.key ? null : sec.key)),
                        });
                      }}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-zinc-900/95 border border-zinc-800 shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedGroups((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))
                        }
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                        title={sec.subtitle || sec.title}
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-zinc-100 group-hover:text-white truncate">
                          {sec.title}
                        </span>
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {sec.items.length} {sec.items.length === 1 ? 'item' : 'items'} ·{' '}
                          {formatBytes(sec.size)} · {formatDuration(sec.duration)}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {groupBy === 'folder' && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedFolder((prev) => (prev === sec.key ? null : sec.key))
                            }
                            className={`px-2 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition-colors whitespace-nowrap ${
                              selectedFolder === sec.key
                                ? 'bg-blue-600 border-blue-500 text-white'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:text-white'
                            }`}
                          >
                            {selectedFolder === sec.key ? 'Showing Folder' : 'Isolate Folder'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPlayVideo(sec.items[0])}
                          className="px-2 py-1 rounded-md bg-blue-600/90 hover:bg-blue-500 text-white text-[11px] font-mono cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Play First</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }
              return (
                <div
                  className="px-4 pb-3"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${groupedColumnCount}, minmax(0, 1fr))`,
                    gap: '12px',
                  }}
                >
                  {row.items.map((item) => (
                    <ThumbnailCard
                      key={item.id}
                      video={item}
                      tileWidth={tileWidth}
                      aspect={aspect}
                      isActivePlaying={activePlayingVideo?.id === item.id}
                      highlightTokens={highlightTokens}
                      timeFormat={timeFormat}
                      aiResult={aiResultsMap[item.id]}
                      onPreview={setPreviewVideo}
                      onPlay={onPlayVideo}
                      onToggleExclude={onToggleExclude}
                      onFilterFolder={(fp) =>
                        setSelectedFolder((prev) => (prev === fp ? null : fp))
                      }
                    />
                  ))}
                </div>
              );
            }}
          />
        )}
      </div>

      {/* Built-In Quick Preview Modal */}
      {previewVideo && (
        <div
          onClick={() => setPreviewVideo(null)}
          className="fixed inset-0 z-[120] bg-black/88 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-950 border border-zinc-800 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-800 bg-zinc-900/70">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate">{previewVideo.name}</div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400 tabular-nums mt-0.5">
                  <span>{formatCardTimestamp(previewVideo.startTime, timeFormat)}</span>
                  <span>·</span>
                  <span>{formatBytes(previewVideo.size || 0)}</span>
                  {!isPhoto(previewVideo.file as any) && (
                    <>
                      <span>·</span>
                      <span>{formatDuration(previewVideo.duration || 0)}</span>
                    </>
                  )}
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFolder(getFolderDisplayPath(previewVideo));
                      setPreviewVideo(null);
                    }}
                    className="text-blue-400 hover:text-blue-300 hover:underline truncate max-w-md cursor-pointer"
                    title="Filter thumbnails to this folder"
                  >
                    {formatWindowsPath(getFolderDisplayPath(previewVideo))}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {filteredVideos.length > 1 && previewIndex >= 0 && (
                  <div className="flex items-center gap-1 mr-2 text-xs font-mono text-zinc-400 tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewVideo(
                          filteredVideos[
                            (previewIndex - 1 + filteredVideos.length) % filteredVideos.length
                          ]
                        )
                      }
                      className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                      title="Previous (Left Arrow)"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-1.5">
                      {previewIndex + 1} / {filteredVideos.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewVideo(filteredVideos[(previewIndex + 1) % filteredVideos.length])
                      }
                      className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                      title="Next (Right Arrow)"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setPreviewVideo(null)}
                  className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Preview Viewport */}
            <div className="flex-1 min-h-[280px] bg-black flex items-center justify-center relative overflow-hidden">
              {isPhoto(previewVideo.file as any) ? (
                previewPhotoUrl ? (
                  <img
                    src={previewPhotoUrl}
                    alt={previewVideo.name}
                    onClick={() => setPreviewZoom((z) => !z)}
                    style={
                      previewVideo.rotation
                        ? { transform: `rotate(${previewVideo.rotation}deg)` }
                        : undefined
                    }
                    className={`max-h-[68vh] w-auto transition-transform duration-200 ${
                      previewZoom
                        ? 'scale-150 cursor-zoom-out object-contain'
                        : 'object-contain cursor-zoom-in'
                    }`}
                  />
                ) : (
                  <div className="text-xs font-mono text-zinc-500">Loading photo...</div>
                )
              ) : previewVideoUrl ? (
                <video
                  ref={previewVideoElRef}
                  key={previewVideo.id}
                  src={previewVideoUrl}
                  onError={(e) => void repairPreview(e.currentTarget, previewVideo.file as File)}
                  controls
                  autoPlay
                  playsInline
                  style={
                    previewVideo.rotation
                      ? { transform: `rotate(${previewVideo.rotation}deg)` }
                      : undefined
                  }
                  className="max-h-[68vh] w-full bg-black focus:outline-none"
                />
              ) : (
                <div className="text-xs font-mono text-zinc-500">Loading video...</div>
              )}
            </div>

            {aiResultsMap[previewVideo.id]?.match && (
              <div className="px-4 py-2 border-t border-zinc-800 bg-emerald-950/30 flex items-center gap-2 text-xs font-mono text-emerald-200">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="font-semibold tabular-nums">
                  {aiResultsMap[previewVideo.id].confidence}% AI match:
                </span>
                <span className="text-zinc-200">{aiResultsMap[previewVideo.id].reason}</span>
              </div>
            )}

            {/* Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-zinc-800 bg-zinc-900/70">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleExclude(previewVideo)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer transition-colors flex items-center gap-1.5 ${
                    previewVideo.excluded
                      ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:text-white'
                  }`}
                >
                  {previewVideo.excluded ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                  <span>{previewVideo.excluded ? 'Include in Timeline' : 'Exclude'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRevealInList(previewVideo);
                    setPreviewVideo(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-mono cursor-pointer transition-colors flex items-center gap-1.5"
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Locate in List</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const offset = previewVideoElRef.current?.currentTime || 0;
                  onPlayVideo(previewVideo, offset > 0.25 ? offset : undefined);
                  setPreviewVideo(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors flex items-center gap-1.5 shadow-sm"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Open in Main Player</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <AiVisionSettingsModal
        isOpen={isAiSettingsOpen}
        onClose={() => setIsAiSettingsOpen(false)}
        onConfigUpdated={(next) => {
          setAiConfig(next);
          if (next.provider !== 'off') {
            setAiSearchMode(true);
          }
        }}
      />
    </div>
  );
}
