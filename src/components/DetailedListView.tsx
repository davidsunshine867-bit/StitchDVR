import React, { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue } from 'react';
import { repairPreview } from "../videoRepair";
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import { FilmstripLoadingText } from './FilmstripLoadingText';
import AspectLockedFilmstrip from './AspectLockedFilmstrip';
import { VideoFile, Album } from '../types';
import {
  formatInfoSize,
  formatInfoDuration,
  thumbnailCache,
  setGlobalFocusTime,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  ThumbnailPrioritization,
  isPhoto,
  safeLocalStorage,
  filmstripCache,
  setThumbnailCacheEntry,
  setFilmstripCacheEntry,
  generateFilmstrip,
  generateThumb,
  safeCopyToClipboard,
  invalidateThumbnailCount,
  isUiBusy,
  isQueuesPausedForUiOrPlayback,
  isMouseMoving,
  getMouseIdleRemainingMs,
  MOUSE_IDLE_EVENT,
  THUMB_IDLE_CONFIG_EVENT,
  isBackgroundProcessingPaused,
} from '../utils';
import { getEffectiveLocationText } from '../mediaDetailsCache';
import {
  Search,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  FileVideo,
  Clock,
  ArrowDownAZ,
  ArrowUpZA,
  ArrowUpDown,
  Copy,
  Folder,
  FolderOpen,
  ArrowUp,
  X,
  Eye,
  MapPin,
  Image as ImageIcon,
  Check,
  CheckSquare,
  Square,
  MinusSquare,
  Target,
  Sliders,
  ChevronRight,
  HardDrive,
  Film,
  Gauge,
  ListChecks,
} from 'lucide-react';
import BatchRifeExportModal from './BatchRifeExportModal';
import { rifeExportQueue, useRifeExportQueue } from '../rifeExportQueue';
import { useContextMenu } from '../context/ContextMenuContext';
import { normalizeContextPathForDisplay } from '../contextMenuTypes';

export type SortField = 'name' | 'date' | 'offset';
export type SortDir = 'asc' | 'desc';

function formatPlayerTime(seconds?: number): string {
  if (!seconds || !isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

const pendingListFilmstripIds = new Set<string>();

interface FileFilmstripBarProps {
  video: VideoFile;
  isActivePreview: boolean;
  previewCurrentTime: number;
  previewDuration: number;
  onSeekClick: (video: VideoFile, frac: number) => void;
}

const FileFilmstripBar: React.FC<FileFilmstripBarProps> = ({
  video,
  isActivePreview,
  previewCurrentTime,
  previewDuration,
  onSeekClick,
}) => {
  const isPic = isPhoto(video.file as any);
  const containerRef = useRef<HTMLDivElement>(null);
  const [stripUrl, setStripUrl] = useState<string>(() => {
    if (isPic) return thumbnailCache.get(video.id) || '';
    return filmstripCache.get(video.id) || '';
  });
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [isInView, setIsInView] = useState(false);

  const [playbackPausedTick, setPlaybackPausedTick] = useState(0);

  // Sync from caches when video changes or background generation completes
  useEffect(() => {
    const syncFromCache = () => {
      const val = isPic ? thumbnailCache.get(video.id) : filmstripCache.get(video.id);
      if (val) setStripUrl(val);
    };
    syncFromCache();

    const onFilmstripGen = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.id === video.id) {
        syncFromCache();
      }
    };
    const onThumbGen = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.id === video.id || detail.videoId === video.id) {
        syncFromCache();
      }
    };
    const onPlaybackChange = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.isPlaying) {
        setPlaybackPausedTick((n) => n + 1);
      }
    };

    window.addEventListener('filmstrip-generated', onFilmstripGen as EventListener);
    window.addEventListener('thumb-generated', onThumbGen as EventListener);
    window.addEventListener('playback-state-change', onPlaybackChange as EventListener);
    return () => {
      window.removeEventListener('filmstrip-generated', onFilmstripGen as EventListener);
      window.removeEventListener('thumb-generated', onThumbGen as EventListener);
      window.removeEventListener('playback-state-change', onPlaybackChange as EventListener);
    };
  }, [video.id, isPic]);

  // Observe visibility so filmstrips generate lazily on scroll without freezing large albums
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsInView(true);
        }
      },
      { rootMargin: '250px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isInView || !video.file) return;
    const existing = isPic ? thumbnailCache.get(video.id) : filmstripCache.get(video.id);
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
      if (isBackgroundProcessingPaused() || isQueuesPausedForUiOrPlayback()) {
        scheduleRetry(400);
        return;
      }

      // Keep UI and active playback as Priority 1; defer non-active list filmstrips while moving mouse (< 500ms idle) or playing
      const isActivelyPlayingOther =
        ThumbnailPrioritization.isPlaying &&
        ThumbnailPrioritization.activeVideo?.id !== video.id;
      if (!isPic && isActivelyPlayingOther) {
        return;
      }
      if (!isPic && (isUiBusy() || isMouseMoving())) {
        scheduleRetry(Math.max(80, getMouseIdleRemainingMs() + 25));
        return;
      }

      if (pendingListFilmstripIds.has(video.id)) return;
      pendingListFilmstripIds.add(video.id);

      const run = async () => {
        try {
          if (isPic) {
            const url = await generateThumb(video.file, 1, undefined, 'visible');
            if (url) {
              setThumbnailCacheEntry(video.id, url);
              invalidateThumbnailCount();
              if (!cancelled) setStripUrl(url);
              window.dispatchEvent(new CustomEvent('thumb-generated', { detail: { id: video.id, videoId: video.id, url } }));
            }
          } else {
            const isCurrentActive = ThumbnailPrioritization.activeVideo?.id === video.id;
            const url = await generateFilmstrip(video.file, 6, video.startTime || 0, undefined, undefined, isCurrentActive);
            if (url) {
              setFilmstripCacheEntry(video.id, url);
              invalidateThumbnailCount();
              if (!cancelled) setStripUrl(url);
              window.dispatchEvent(new CustomEvent('filmstrip-generated', { detail: { id: video.id } }));
            }
          }
        } catch {
          // Ignore transient decode failure
        } finally {
          pendingListFilmstripIds.delete(video.id);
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
  }, [isInView, video.id, video.file, video.startTime, isPic, stripUrl, playbackPausedTick]);

  const totalDur = isActivePreview && previewDuration > 0 ? previewDuration : video.duration || 0;
  const playheadPct =
    isActivePreview && totalDur > 0 ? Math.max(0, Math.min(100, (previewCurrentTime / totalDur) * 100)) : null;

  const computeFrac = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  return (
    <div className="pl-11 pr-3 pb-2 pt-0.5" data-no-drag="true">
      <div
        ref={containerRef}
        data-no-drag="true"
        onClick={(e) => {
          e.stopPropagation();
          const frac = computeFrac(e.clientX);
          onSeekClick(video, frac);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseMove={(e) => setHoverFrac(computeFrac(e.clientX))}
        onMouseLeave={() => setHoverFrac(null)}
        className={`relative w-full h-12 rounded-lg overflow-hidden border cursor-pointer select-none transition-all group/strip ${
          isActivePreview
            ? 'border-blue-500 ring-1 ring-blue-500/40 bg-zinc-900 shadow-[0_0_12px_rgba(59,130,246,0.25)]'
            : 'border-zinc-800 hover:border-blue-500/70 bg-zinc-900/80'
        }`}
        title={isPic ? `Click to view ${video.name} in side panel` : `Click anywhere on filmstrip to play ${video.name} at that timestamp`}
      >
        {stripUrl && stripUrl !== 'error' ? (
          <AspectLockedFilmstrip
            src={stripUrl}
            isSingleFrame={isPic}
            alt={`${video.name} filmstrip`}
            className="opacity-85 group-hover/strip:opacity-100 transition-opacity"
          />
        ) : stripUrl === 'error' ? (
          <div className="w-full h-full flex items-center justify-center gap-2 text-[10px] font-mono text-zinc-400 bg-zinc-900/90">
            <Play className="w-3 h-3 text-blue-400" />
            <span>Click anywhere to play in side panel</span>
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center gap-2 text-[10px] font-mono text-zinc-500 bg-gradient-to-r from-zinc-900 via-zinc-850 to-zinc-900 animate-pulse">
            <Film className="w-3.5 h-3.5 text-zinc-600" />
            {isPic ? <span>Loading photo...</span> : <FilmstripLoadingText file={video.file} />}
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

        {/* Hover scrub line & timestamp pill */}
        {hoverFrac !== null && !isPic && (
          <>
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-400/95 shadow-[0_0_6px_rgba(251,191,36,0.9)] pointer-events-none z-30"
              style={{ left: `${hoverFrac * 100}%` }}
            />
            <div
              className="absolute bottom-1 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/90 border border-amber-500/60 text-[10px] font-mono text-amber-200 pointer-events-none z-30 whitespace-nowrap shadow-md"
              style={{
                left: `${Math.max(8, Math.min(92, hoverFrac * 100))}%`,
              }}
            >
              {totalDur > 0
                ? `${formatPlayerTime(hoverFrac * totalDur)} / ${formatPlayerTime(totalDur)}`
                : `${Math.round(hoverFrac * 100)}%`}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface DetailedListViewProps {
  videos: VideoFile[];
  onPlayVideo: (video: VideoFile, time?: number) => void;
  folderFilterContext?: string | null;
  onToggleExclude?: (video: VideoFile) => void;
  onBatchToggleExclude?: (videoIds: string[], exclude: boolean) => void;
  onUpdateVideo?: (video: VideoFile) => void;
  onBatchUpdateVideos?: (updatedVids: VideoFile[]) => void;
  lastViewedVideoId?: string | null;
  lastPlayedVideoName?: string | null;
  pictureDuration?: number;
  onChangePictureDuration?: (duration: number) => void;
  thumbnailScale?: number;
  isActive?: boolean;
  volume?: number;
  onVolumeChange?: (volume: number) => void;
  listFocusSeq?: number;
  authorizedDrives?: string[];
  activeAlbum?: Album | null;
}

/**
 * Windows Explorer style date formatting with 4-digit year expanded:
 * Format: "17-Jun-2026 3:48 PM"
 */
export function formatWindowsExplorerDate(timestamp?: number): string {
  if (!timestamp || isNaN(timestamp) || timestamp <= 0) return '--';
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return '--';
  const day = d.getDate();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthStr = months[d.getMonth()];
  const year = d.getFullYear();
  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${day}-${monthStr}-${year} ${hours}:${minutes} ${ampm}`;
}

export const parseOffsetToHours = (input: string): number | null => {
  if (!input) return null;
  const s = input.trim();
  const m = s.match(/^([+-]?\d+(?:\.\d+)?)\s*(h|hr|hours?|m|min|minutes?|d|days?)?$/i);
  if (!m) return null;
  const val = parseFloat(m[1]);
  if (isNaN(val)) return null;
  const unit = (m[2] || 'h').toLowerCase();
  if (unit.startsWith('m')) return val / 60;
  if (unit.startsWith('d')) return val * 24;
  return val;
};

export const formatOffsetDisplay = (hours?: number): string => {
  if (hours === undefined || hours === null || isNaN(hours) || hours === 0) return '0h';
  const sign = hours > 0 ? '+' : '';
  const rounded = Math.round(hours * 100) / 100;
  return `${sign}${rounded}h`;
};

const LIST_NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export default function DetailedListView({
  videos,
  onPlayVideo,
  folderFilterContext,
  onToggleExclude,
  onBatchToggleExclude,
  onUpdateVideo,
  onBatchUpdateVideos,
  lastViewedVideoId,
  lastPlayedVideoName,
  pictureDuration,
  thumbnailScale,
  isActive = false,
  volume = 1,
  onVolumeChange,
  listFocusSeq = 0,
  authorizedDrives,
  activeAlbum,
}: DetailedListViewProps) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [currentFolder, setCurrentFolder] = useState<string>(folderFilterContext || '');
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const [previewPaneWidth, setPreviewPaneWidth] = useState<number>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_list_preview_width');
      return saved ? Math.max(260, parseInt(saved, 10)) : 440;
    } catch {
      return 440;
    }
  });

  // Filmstrip toggle per file row
  const [showFilmstrip, setShowFilmstrip] = useState<boolean>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_list_show_filmstrip');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      safeLocalStorage.setItem('stitch_dvr_list_show_filmstrip', String(showFilmstrip));
    } catch {}
  }, [showFilmstrip]);

  // Column widths for Windows Explorer table layout (Checkbox, Name, Date Modified, Time Offset)
  const [nameColWidth, setNameColWidth] = useState<number>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_exp_name_width');
      return saved ? Math.max(160, parseInt(saved, 10)) : 400;
    } catch {
      return 400;
    }
  });

  const [dateColWidth, setDateColWidth] = useState<number>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_exp_date_width');
      return saved ? Math.max(140, parseInt(saved, 10)) : 200;
    } catch {
      return 200;
    }
  });

  const [offsetColWidth, setOffsetColWidth] = useState<number>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_exp_offset_width');
      return saved ? Math.max(85, parseInt(saved, 10)) : 120;
    } catch {
      return 120;
    }
  });

  // Multi-Selection State (Windows Explorer style)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  // Rubberband marquee drag-to-select box
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const dragBoxRef = useRef<{
    startX: number;
    startY: number;
    initialSelected: Set<string>;
    isCtrl: boolean;
  } | null>(null);
  const isDraggingBox = useRef(false);

  // Time Offset Editing Modal
  const [editingOffsetVideo, setEditingOffsetVideo] = useState<VideoFile | null>(null);
  const [offsetInputText, setOffsetInputText] = useState<string>('');
  const [isBatchOffsetModalOpen, setIsBatchOffsetModalOpen] = useState(false);
  const [batchOffsetInputText, setBatchOffsetInputText] = useState<string>('+0h');
  const [batchRifeVideos, setBatchRifeVideos] = useState<VideoFile[] | null>(null);
  const exportQueueSnapshot = useRifeExportQueue();
  const { openContextMenu } = useContextMenu();
  const [copiedNotification, setCopiedNotification] = useState<string | null>(null);

  // Preview state (Right-side video player panel)
  const [activePreview, setActivePreview] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const pendingSeekRef = useRef<{ videoId: string; frac?: number; sec?: number; autoPlay?: boolean } | null>(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [isPreviewFullscreen, setIsPreviewFullscreen] = useState(false);
  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : 1);
  const listRef = useRef<HTMLDivElement>(null);
  const [highlightedVideoId, setHighlightedVideoId] = useState<string | null>(null);

  useEffect(() => {
    if (volume > 0) {
      lastNonZeroVolumeRef.current = volume;
    }
  }, [volume]);

  useEffect(() => {
    const onFsChange = () => {
      const container = previewContainerRef.current;
      const fsEl = document.fullscreenElement || (document as any).webkitFullscreenElement;
      setIsPreviewFullscreen(Boolean(container && fsEl === container));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    if (folderFilterContext !== undefined) {
      setCurrentFolder(folderFilterContext || '');
    }
  }, [folderFilterContext]);

  const closePreviewPanel = useCallback(() => {
    if (previewVideoRef.current) {
      try {
        previewVideoRef.current.pause();
      } catch (e) {}
    }
    if (previewContainerRef.current && document.fullscreenElement === previewContainerRef.current) {
      document.exitFullscreen().catch(() => {});
    }
    pendingSeekRef.current = null;
    setIsPreviewPlaying(false);
    setPreviewCurrentTime(0);
    setPreviewDuration(0);
    setActivePreview(null);
  }, []);

  useEffect(() => {
    if (!isActive) {
      closePreviewPanel();
    }
  }, [isActive, closePreviewPanel]);

  const resetListView = useCallback(() => {
    closePreviewPanel();
  }, [closePreviewPanel]);

  const handlePlayVideo = useCallback(
    (v: VideoFile, time?: number) => {
      resetListView();
      onPlayVideo(v, time);
    },
    [resetListView, onPlayVideo]
  );

  // Identify drive letter
  const rootDriveLetter = useMemo(() => {
    for (const v of videos) {
      const abs = v.absolutePath || (v.file as any)?.absolutePath;
      if (abs) {
        const m = abs.match(/^([a-zA-Z]):/);
        if (m) return `${m[1].toUpperCase()}:`;
      }
    }
    if (authorizedDrives && authorizedDrives.length > 0) {
      return `${authorizedDrives[0].toUpperCase()}:`;
    }
    return 'E:';
  }, [videos, authorizedDrives]);

  // Identify common root base directory in one streaming pass (zero huge intermediate string array)
  const commonBaseDir = useMemo(() => {
    let common: string | null = null;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      const abs = (v.absolutePath || (v.file as any)?.absolutePath || '').replace(/\//g, '\\');
      let dir = '';
      if (abs && abs.includes('\\')) {
        const lastIdx = abs.lastIndexOf('\\');
        dir = abs.substring(0, lastIdx);
      } else {
        const rel = (v.relativePath || v.file?.webkitRelativePath || '').replace(/\//g, '\\');
        if (rel && rel.includes('\\')) {
          const lastIdx = rel.lastIndexOf('\\');
          dir = `${rootDriveLetter}\\${rel.substring(0, lastIdx)}`;
        } else {
          dir = `${rootDriveLetter}\\`;
        }
      }

      if (common === null) {
        common = dir;
      } else {
        while (!dir.toLowerCase().startsWith(common.toLowerCase()) && common.length > 3) {
          const lastSlash = common.lastIndexOf('\\');
          if (lastSlash <= 2) {
            common = common.substring(0, 3);
            break;
          }
          common = common.substring(0, lastSlash);
        }
      }
    }

    if (!common) return `${rootDriveLetter}\\`;
    return common.endsWith('\\') && common.length > 3 ? common.slice(0, -1) : common;
  }, [videos, rootDriveLetter]);

  // Subfolder relative to common base directory
  const getVideoSubfolder = useCallback(
    (v: VideoFile): string => {
      const abs = (v.absolutePath || (v.file as any)?.absolutePath || '').replace(/\//g, '\\');

      let fullDir = '';
      if (abs && abs.includes('\\')) {
        const parts = abs.split('\\');
        parts.pop();
        fullDir = parts.join('\\');
      } else {
        const rel = (v.relativePath || v.file?.webkitRelativePath || '').replace(/\//g, '\\');
        if (rel && rel.includes('\\')) {
          const parts = rel.split('\\');
          parts.pop();
          fullDir = `${rootDriveLetter}\\${parts.join('\\')}`;
        } else {
          fullDir = commonBaseDir;
        }
      }

      if (fullDir.toLowerCase().startsWith(commonBaseDir.toLowerCase())) {
        const remainder = fullDir.substring(commonBaseDir.length).replace(/^[\\\/]+/, '');
        return remainder.replace(/\\/g, '/');
      }

      const rel = (v.relativePath || v.file?.webkitRelativePath || '').replace(/\\/g, '/');
      if (rel.includes('/')) {
        return rel.split('/').slice(0, -1).join('/');
      }
      return '';
    },
    [commonBaseDir, rootDriveLetter]
  );

  const currentFullDirectoryPath = useMemo(() => {
    if (!currentFolder) {
      return commonBaseDir;
    }
    const cleanSub = currentFolder.replace(/\//g, '\\');
    if (commonBaseDir.endsWith('\\')) {
      return `${commonBaseDir}${cleanSub}`;
    }
    return `${commonBaseDir}\\${cleanSub}`;
  }, [commonBaseDir, currentFolder]);

  // Breadcrumbs for folder navigation
  const pathBreadcrumbs = useMemo(() => {
    const full = currentFullDirectoryPath;
    const parts = full.split('\\').filter(Boolean);
    const baseParts = commonBaseDir.split('\\').filter(Boolean);

    return parts.map((part, index) => {
      let relFolder = '';
      if (index >= baseParts.length) {
        relFolder = parts.slice(baseParts.length, index + 1).join('/');
      }
      return {
        label: part,
        relFolder,
        fullPathUpToHere: parts.slice(0, index + 1).join('\\'),
        isLast: index === parts.length - 1,
      };
    });
  }, [currentFullDirectoryPath, commonBaseDir]);

  const handleNavigateUp = () => {
    if (!currentFolder) return;
    const parts = currentFolder.split('/');
    parts.pop();
    setCurrentFolder(parts.join('/'));
    setSelectedIds(new Set());
  };

  // Full file and directory path strings
  const getVideoFullDirPath = useCallback(
    (video: VideoFile): string => {
      const abs = (video.absolutePath || (video.file as any)?.absolutePath || '').replace(/\//g, '\\');
      if (abs && abs.includes('\\')) {
        const parts = abs.split('\\');
        parts.pop();
        const dir = parts.join('\\');
        return dir.endsWith('\\') ? dir : `${dir}\\`;
      }
      const rel = (video.relativePath || video.file?.webkitRelativePath || '').replace(/\//g, '\\');
      if (rel && rel.includes('\\')) {
        const parts = rel.split('\\');
        parts.pop();
        const dir = `${rootDriveLetter}\\${parts.join('\\')}`;
        return dir.endsWith('\\') ? dir : `${dir}\\`;
      }
      return commonBaseDir.endsWith('\\') ? commonBaseDir : `${commonBaseDir}\\`;
    },
    [commonBaseDir, rootDriveLetter]
  );

  const getVideoFullPath = useCallback(
    (video: VideoFile): string => {
      const abs = (video.absolutePath || (video.file as any)?.absolutePath || '').replace(/\//g, '\\');
      if (abs) return abs;
      const dir = getVideoFullDirPath(video);
      return `${dir}${video.name}`;
    },
    [getVideoFullDirPath]
  );

  // Helper to get all videos inside a folder and its subfolders
  const getVideosInFolder = useCallback(
    (folderPath: string): VideoFile[] => {
      return videos.filter((v) => {
        const sub = getVideoSubfolder(v);
        return sub === folderPath || sub.startsWith(folderPath + '/');
      });
    },
    [videos, getVideoSubfolder]
  );

  // Helper to get the most recent date modified timestamp among files in a folder
  const getFolderLatestModified = useCallback((folderVideos: VideoFile[]): number => {
    if (folderVideos.length === 0) return 0;
    let maxTime = 0;
    for (const v of folderVideos) {
      if (v.startTime && v.startTime > maxTime) maxTime = v.startTime;
    }
    return maxTime;
  }, []);

  // Compute folder metadata structure (name, relative path, files inside, latest date)
  interface FolderEntry {
    path: string;
    name: string;
    videos: VideoFile[];
    latestModified: number;
    includedCount: number;
    totalCount: number;
  }

  // Windows Explorer hierarchy & search engine (single O(N) pass, skipped while tab inactive)
  const { folderEntries, fileEntries, isSearching, includedFileCount } = useMemo(() => {
    if (!isActive) {
      return {
        folderEntries: [] as FolderEntry[],
        fileEntries: [] as VideoFile[],
        isSearching: false,
        includedFileCount: 0,
      };
    }

    const qTrim = deferredSearch.trim();
    const isSearchActive = !!qTrim;

    if (isSearchActive) {
      const lowerSearch = qTrim.toLowerCase();

      // 1. Collect all distinct subfolders across entire collection in one pass
      const folderMap = new Map<string, VideoFile[]>();
      const matchingFiles: VideoFile[] = [];
      let includedFiles = 0;

      for (let i = 0; i < videos.length; i++) {
        const v = videos[i];
        const sub = getVideoSubfolder(v);
        if (sub) {
          const segments = sub.split('/');
          let cur = '';
          for (let s = 0; s < segments.length; s++) {
            cur = cur ? `${cur}/${segments[s]}` : segments[s];
            let arr = folderMap.get(cur);
            if (!arr) {
              arr = [];
              folderMap.set(cur, arr);
            }
            arr.push(v);
          }
        }

        const fullDir = (
          v.absolutePath ||
          (v.file as any)?.absolutePath ||
          v.relativePath ||
          v.file?.webkitRelativePath ||
          ''
        ).toLowerCase();
        const subLow = sub.toLowerCase();
        if (
          v.name.toLowerCase().includes(lowerSearch) ||
          subLow.includes(lowerSearch) ||
          fullDir.includes(lowerSearch)
        ) {
          matchingFiles.push(v);
          if (!v.excluded) includedFiles++;
        }
      }

      // Filter folders matching search query
      const matchingFolders: FolderEntry[] = [];
      folderMap.forEach((vids, fPath) => {
        const folderName = fPath.split('/').pop() || fPath;
        if (folderName.toLowerCase().includes(lowerSearch) || fPath.toLowerCase().includes(lowerSearch)) {
          let included = 0;
          let maxT = 0;
          for (let j = 0; j < vids.length; j++) {
            if (!vids[j].excluded) included++;
            if (vids[j].startTime > maxT) maxT = vids[j].startTime;
          }
          matchingFolders.push({
            path: fPath,
            name: folderName,
            videos: vids,
            latestModified: maxT,
            includedCount: included,
            totalCount: vids.length,
          });
        }
      });

      // Sort matching folders
      matchingFolders.sort((a, b) => {
        if (sortField === 'name') {
          return sortDir === 'asc'
            ? LIST_NAME_COLLATOR.compare(a.name, b.name)
            : LIST_NAME_COLLATOR.compare(b.name, a.name);
        } else if (sortField === 'offset') {
          const avgA = a.videos.length ? a.videos.reduce((acc, v) => acc + (v.timeOffsetHours || 0), 0) / a.videos.length : 0;
          const avgB = b.videos.length ? b.videos.reduce((acc, v) => acc + (v.timeOffsetHours || 0), 0) / b.videos.length : 0;
          return sortDir === 'asc' ? avgA - avgB : avgB - avgA;
        } else {
          return sortDir === 'asc'
            ? a.latestModified - b.latestModified
            : b.latestModified - a.latestModified;
        }
      });

      // Sort matching files
      matchingFiles.sort((a, b) => {
        if (sortField === 'name') {
          return sortDir === 'asc'
            ? LIST_NAME_COLLATOR.compare(a.name, b.name)
            : LIST_NAME_COLLATOR.compare(b.name, a.name);
        } else if (sortField === 'offset') {
          return sortDir === 'asc'
            ? (a.timeOffsetHours || 0) - (b.timeOffsetHours || 0)
            : (b.timeOffsetHours || 0) - (a.timeOffsetHours || 0);
        } else {
          return sortDir === 'asc' ? a.startTime - b.startTime : b.startTime - a.startTime;
        }
      });

      return {
        folderEntries: matchingFolders,
        fileEntries: matchingFiles,
        isSearching: true,
        includedFileCount: includedFiles,
      };
    }

    // NORMAL DIRECTORY NAVIGATION (Single O(N) pass: group direct child folders + files without O(F*N))
    const childFolderBuckets = new Map<string, VideoFile[]>();
    const childFiles: VideoFile[] = [];
    let includedFiles = 0;
    const prefix = currentFolder ? `${currentFolder}/` : '';

    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      const sub = getVideoSubfolder(v);
      if (currentFolder === '') {
        if (sub === '') {
          childFiles.push(v);
          if (!v.excluded) includedFiles++;
        } else {
          const slashIdx = sub.indexOf('/');
          const topLevel = slashIdx === -1 ? sub : sub.substring(0, slashIdx);
          if (topLevel) {
            let bucket = childFolderBuckets.get(topLevel);
            if (!bucket) {
              bucket = [];
              childFolderBuckets.set(topLevel, bucket);
            }
            bucket.push(v);
          }
        }
      } else {
        if (sub === currentFolder) {
          childFiles.push(v);
          if (!v.excluded) includedFiles++;
        } else if (sub.startsWith(prefix)) {
          const slashIdx = sub.indexOf('/', prefix.length);
          const nextSeg = slashIdx === -1 ? sub.substring(prefix.length) : sub.substring(prefix.length, slashIdx);
          if (nextSeg) {
            const fullChildPath = `${prefix}${nextSeg}`;
            let bucket = childFolderBuckets.get(fullChildPath);
            if (!bucket) {
              bucket = [];
              childFolderBuckets.set(fullChildPath, bucket);
            }
            bucket.push(v);
          }
        }
      }
    }

    const foldersList: FolderEntry[] = [];
    childFolderBuckets.forEach((vids, fPath) => {
      const folderName = fPath.split('/').pop() || fPath;
      let included = 0;
      let maxT = 0;
      for (let j = 0; j < vids.length; j++) {
        if (!vids[j].excluded) included++;
        if (vids[j].startTime > maxT) maxT = vids[j].startTime;
      }
      foldersList.push({
        path: fPath,
        name: folderName,
        videos: vids,
        latestModified: maxT,
        includedCount: included,
        totalCount: vids.length,
      });
    });

    // Sort folders
    foldersList.sort((a, b) => {
      if (sortField === 'name') {
        return sortDir === 'asc'
          ? LIST_NAME_COLLATOR.compare(a.name, b.name)
          : LIST_NAME_COLLATOR.compare(b.name, a.name);
      } else if (sortField === 'offset') {
        const avgA = a.videos.length ? a.videos.reduce((acc, v) => acc + (v.timeOffsetHours || 0), 0) / a.videos.length : 0;
        const avgB = b.videos.length ? b.videos.reduce((acc, v) => acc + (v.timeOffsetHours || 0), 0) / b.videos.length : 0;
        return sortDir === 'asc' ? avgA - avgB : avgB - avgA;
      } else {
        return sortDir === 'asc'
          ? a.latestModified - b.latestModified
          : b.latestModified - a.latestModified;
      }
    });

    // Sort files
    childFiles.sort((a, b) => {
      if (sortField === 'name') {
        return sortDir === 'asc'
          ? LIST_NAME_COLLATOR.compare(a.name, b.name)
          : LIST_NAME_COLLATOR.compare(b.name, a.name);
      } else if (sortField === 'offset') {
        return sortDir === 'asc'
          ? (a.timeOffsetHours || 0) - (b.timeOffsetHours || 0)
          : (b.timeOffsetHours || 0) - (a.timeOffsetHours || 0);
      } else {
        return sortDir === 'asc' ? a.startTime - b.startTime : b.startTime - a.startTime;
      }
    });

    return {
      folderEntries: foldersList,
      fileEntries: childFiles,
      isSearching: false,
      includedFileCount: includedFiles,
    };
  }, [isActive, videos, currentFolder, deferredSearch, sortField, sortDir, getVideoSubfolder]);

  type ExplorerListRow =
    | { kind: 'folder'; key: string; folder: FolderEntry }
    | { kind: 'file'; key: string; video: VideoFile };

  const explorerRows = useMemo<ExplorerListRow[]>(() => {
    if (!isActive) return [];
    const out: ExplorerListRow[] = new Array(folderEntries.length + fileEntries.length);
    for (let i = 0; i < folderEntries.length; i++) {
      const f = folderEntries[i];
      out[i] = { kind: 'folder', key: `folder:${f.path}`, folder: f };
    }
    const offset = folderEntries.length;
    for (let i = 0; i < fileEntries.length; i++) {
      const v = fileEntries[i];
      out[offset + i] = { kind: 'file', key: v.id, video: v };
    }
    return out;
  }, [isActive, folderEntries, fileEntries]);

  // Master Checkbox State + allCurrentViewVideoIds in current view
  const { allCurrentViewVideoIds, isMasterAllIncluded, isMasterSomeIncluded } = useMemo(() => {
    if (!isActive) {
      return {
        allCurrentViewVideoIds: [] as string[],
        isMasterAllIncluded: false,
        isMasterSomeIncluded: false,
      };
    }
    const seen = new Set<string>();
    let includedCount = 0;
    for (let i = 0; i < fileEntries.length; i++) {
      const v = fileEntries[i];
      if (!seen.has(v.id)) {
        seen.add(v.id);
        if (!v.excluded) includedCount++;
      }
    }
    for (let f = 0; f < folderEntries.length; f++) {
      const fv = folderEntries[f].videos;
      for (let i = 0; i < fv.length; i++) {
        const v = fv[i];
        if (!seen.has(v.id)) {
          seen.add(v.id);
          if (!v.excluded) includedCount++;
        }
      }
    }
    const total = seen.size;
    return {
      allCurrentViewVideoIds: Array.from(seen),
      isMasterAllIncluded: total > 0 && includedCount === total,
      isMasterSomeIncluded: includedCount > 0 && includedCount < total,
    };
  }, [isActive, fileEntries, folderEntries]);

  // Master Checkbox click handler
  const handleToggleMasterCheckbox = () => {
    if (allCurrentViewVideoIds.length === 0) return;
    const shouldExclude = isMasterAllIncluded;
    if (onBatchToggleExclude) {
      onBatchToggleExclude(allCurrentViewVideoIds, shouldExclude);
    } else if (onToggleExclude) {
      const idSet = new Set(allCurrentViewVideoIds);
      videos.forEach((v) => {
        if (idSet.has(v.id) && v.excluded !== shouldExclude) {
          onToggleExclude(v);
        }
      });
    }
  };

  // Toggle Album inclusion for all files in a folder
  const handleToggleFolderAlbum = (folder: FolderEntry, e: React.MouseEvent) => {
    e.stopPropagation();
    if (folder.videos.length === 0) return;
    const shouldExclude = folder.includedCount === folder.totalCount;
    const ids = folder.videos.map((v) => v.id);
    if (onBatchToggleExclude) {
      onBatchToggleExclude(ids, shouldExclude);
    } else if (onToggleExclude) {
      folder.videos.forEach((v) => {
        if (v.excluded !== shouldExclude) onToggleExclude(v);
      });
    }
  };

  // Toggle Album inclusion for an individual video file
  const handleToggleFileAlbum = (video: VideoFile, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onToggleExclude) {
      onToggleExclude(video);
    } else if (onBatchToggleExclude) {
      onBatchToggleExclude([video.id], !video.excluded);
    }
  };

  // Sort handlers
  const handleSortToggle = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'date' || field === 'offset' ? 'desc' : 'asc');
    }
  };

  // Target item for "Go to Last Viewed Item" (O(N) linear max scan instead of O(N log N) sort):
  const targetMediaItem = useMemo(() => {
    if (!videos || videos.length === 0) return null;
    if (lastViewedVideoId) {
      const match = videos.find((v) => v.id === lastViewedVideoId);
      if (match) return match;
    }
    if (lastPlayedVideoName) {
      const match = videos.find((v) => v.name === lastPlayedVideoName);
      if (match) return match;
    }
    let bestVideo: VideoFile | null = null;
    let bestAny: VideoFile | null = null;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (!bestAny || (v.startTime || 0) > (bestAny.startTime || 0)) {
        bestAny = v;
      }
      if (!isPhoto(v.file as any)) {
        if (!bestVideo || (v.startTime || 0) > (bestVideo.startTime || 0)) {
          bestVideo = v;
        }
      }
    }
    return bestVideo || bestAny;
  }, [videos, lastViewedVideoId, lastPlayedVideoName]);

  const pendingJumpVideoIdRef = useRef<string | null>(null);

  // Scroll Virtuoso to jumped item once explorerRows updates after folder change
  useEffect(() => {
    const jumpId = pendingJumpVideoIdRef.current;
    if (!isActive || !jumpId || explorerRows.length === 0) return;
    const rowIndex = explorerRows.findIndex((r) => r.kind === 'file' && r.video.id === jumpId);
    if (rowIndex !== -1) {
      pendingJumpVideoIdRef.current = null;
      setTimeout(() => {
        virtuosoRef.current?.scrollToIndex({
          index: rowIndex,
          align: 'center',
          behavior: 'smooth',
        });
      }, 60);
    }
  }, [isActive, explorerRows]);

  // Handler to jump to the last viewed or most recent media item
  const handleJumpToLastViewedMedia = useCallback(() => {
    if (!targetMediaItem) return;

    // 1. Navigate to item's subfolder
    const targetFolder = getVideoSubfolder(targetMediaItem);
    setCurrentFolder(targetFolder);

    // 2. Clear search filter if active and target item isn't in search results
    if (search.trim()) {
      const lower = search.toLowerCase();
      if (!targetMediaItem.name.toLowerCase().includes(lower)) {
        setSearch('');
      }
    }

    // 3. Highlight, select, and schedule virtualized scroll
    setHighlightedVideoId(targetMediaItem.id);
    setSelectedIds(new Set([targetMediaItem.id]));
    setLastSelectedId(targetMediaItem.id);
    pendingJumpVideoIdRef.current = targetMediaItem.id;

    const immediateIdx = explorerRows.findIndex(
      (r) => r.kind === 'file' && r.video.id === targetMediaItem.id,
    );
    if (immediateIdx !== -1 && targetFolder === currentFolder) {
      pendingJumpVideoIdRef.current = null;
      setTimeout(() => {
        virtuosoRef.current?.scrollToIndex({
          index: immediateIdx,
          align: 'center',
          behavior: 'smooth',
        });
      }, 60);
    }
  }, [targetMediaItem, getVideoSubfolder, search, explorerRows, currentFolder]);

  // Auto-jump to last viewed item on initial mount or when listFocusSeq changes
  const prevFocusSeqRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!isActive || !targetMediaItem) return;

    if (prevFocusSeqRef.current !== listFocusSeq) {
      prevFocusSeqRef.current = listFocusSeq;
      handleJumpToLastViewedMedia();
    }
  }, [isActive, listFocusSeq, targetMediaItem, handleJumpToLastViewedMedia]);

  // Selection Logic (Windows Explorer Style)
  const handleRowClick = (e: React.MouseEvent, itemId: string) => {
    if (isDraggingBox.current) return;
    if (e.ctrlKey || e.metaKey) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(itemId)) {
          next.delete(itemId);
        } else {
          next.add(itemId);
        }
        return next;
      });
      setLastSelectedId(itemId);
    } else if (e.shiftKey && lastSelectedId) {
      const allItemIds = [
        ...folderEntries.map((f) => `folder:${f.path}`),
        ...fileEntries.map((v) => v.id),
      ];
      const lastIdx = allItemIds.indexOf(lastSelectedId);
      const curIdx = allItemIds.indexOf(itemId);
      if (lastIdx !== -1 && curIdx !== -1) {
        const start = Math.min(lastIdx, curIdx);
        const end = Math.max(lastIdx, curIdx);
        const rangeIds = new Set(selectedIds);
        for (let i = start; i <= end; i++) {
          rangeIds.add(allItemIds[i]);
        }
        setSelectedIds(rangeIds);
      }
    } else {
      setSelectedIds(new Set([itemId]));
      setLastSelectedId(itemId);
    }
  };

  // Drag-to-select Marquee Handler (Windows Explorer Rubberband box selection)
  const handleContainerPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('[data-no-drag]') ||
      target.closest('.cursor-col-resize')
    ) {
      return;
    }

    if (e.button !== 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const isCtrl = e.ctrlKey || e.metaKey;
    const initialSelected = isCtrl ? new Set(selectedIds) : new Set<string>();

    dragBoxRef.current = { startX, startY, initialSelected, isCtrl };
    isDraggingBox.current = false;

    const onPointerMove = (ev: PointerEvent) => {
      if (!dragBoxRef.current) return;
      const dx = ev.clientX - dragBoxRef.current.startX;
      const dy = ev.clientY - dragBoxRef.current.startY;

      if (!isDraggingBox.current && Math.hypot(dx, dy) > 5) {
        isDraggingBox.current = true;
      }

      if (isDraggingBox.current) {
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

        const newlySelected = new Set(dragBoxRef.current.initialSelected);
        const rows = listRef.current?.querySelectorAll('[data-explorer-item-id]');
        if (rows) {
          rows.forEach((row) => {
            const rect = row.getBoundingClientRect();
            const intersects =
              rect.left < boxRight &&
              rect.right > boxLeft &&
              rect.top < boxBottom &&
              rect.bottom > boxTop;
            const itemId = row.getAttribute('data-explorer-item-id');
            if (itemId) {
              if (intersects) {
                newlySelected.add(itemId);
              } else if (!dragBoxRef.current?.isCtrl) {
                newlySelected.delete(itemId);
              }
            }
          });
        }
        setSelectedIds(newlySelected);
      }
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (isDraggingBox.current) {
        setTimeout(() => {
          isDraggingBox.current = false;
        }, 50);
      }
      dragBoxRef.current = null;
      setDragBox(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Keyboard shortcut Ctrl+A / Cmd+A
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isActive) return;
      const target = (e.target || document.activeElement) as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        target?.isContentEditable ||
        target?.closest?.("input, textarea, [contenteditable='true'], [role='textbox']")
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const allItemIds = [
          ...folderEntries.map((f) => `folder:${f.path}`),
          ...fileEntries.map((v) => v.id),
        ];
        setSelectedIds(new Set(allItemIds));
      } else if (e.key === 'Escape') {
        setSelectedIds(new Set());
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, folderEntries, fileEntries]);

  // Batch actions on selected items
  const getSelectedVideosList = useCallback(() => {
    const vids: VideoFile[] = [];
    selectedIds.forEach((id) => {
      if (id.startsWith('folder:')) {
        const folderPath = id.substring(7);
        const folderVids = getVideosInFolder(folderPath);
        vids.push(...folderVids);
      } else {
        const found = videos.find((v) => v.id === id);
        if (found) vids.push(found);
      }
    });
    // Deduplicate
    const map = new Map<string, VideoFile>();
    vids.forEach((v) => map.set(v.id, v));
    return Array.from(map.values());
  }, [selectedIds, getVideosInFolder, videos]);

  const handleBatchIncludeSelected = (include: boolean) => {
    const targetVideos = getSelectedVideosList();
    if (targetVideos.length === 0) return;
    const ids = targetVideos.map((v) => v.id);
    if (onBatchToggleExclude) {
      onBatchToggleExclude(ids, !include);
    } else if (onToggleExclude) {
      targetVideos.forEach((v) => {
        if (v.excluded === include) onToggleExclude(v);
      });
    }
  };

  const handleColumnResize = (e: React.PointerEvent, col: 'name' | 'date' | 'offset') => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startWidth =
      col === 'name' ? nameColWidth : col === 'date' ? dateColWidth : offsetColWidth;

    const onPointerMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      if (col === 'name') {
        const newW = Math.max(160, Math.min(900, startWidth + delta));
        setNameColWidth(newW);
        safeLocalStorage.setItem('stitch_dvr_exp_name_width', String(newW));
      } else if (col === 'date') {
        const newW = Math.max(140, Math.min(450, startWidth + delta));
        setDateColWidth(newW);
        safeLocalStorage.setItem('stitch_dvr_exp_date_width', String(newW));
      } else {
        const newW = Math.max(85, Math.min(260, startWidth + delta));
        setOffsetColWidth(newW);
        safeLocalStorage.setItem('stitch_dvr_exp_offset_width', String(newW));
      }
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const copyWithFeedback = (text: string, label: string) => {
    void safeCopyToClipboard(text);
    setCopiedNotification(label);
    setTimeout(() => setCopiedNotification(null), 1800);
  };

  const applyOffset = (targetVideos: VideoFile[], offsetHours: number) => {
    const updatedList = targetVideos.map((v) => {
      const currentOffset = v.timeOffsetHours || 0;
      const diffHours = offsetHours - currentOffset;
      const diffMs = diffHours * 3600 * 1000;
      const newStartTime = v.startTime + diffMs;
      return {
        ...v,
        startTime: newStartTime,
        timeOffsetHours: offsetHours,
      };
    });

    if (onBatchUpdateVideos) {
      onBatchUpdateVideos(updatedList);
    } else if (onUpdateVideo) {
      updatedList.forEach((v) => onUpdateVideo(v));
    }
  };

  // Preview video state
  const activePreviewVideo = useMemo(() => {
    return videos.find((v) => v.id === activePreview) || null;
  }, [videos, activePreview]);

  const activePreviewIndex = useMemo(() => {
    if (!activePreviewVideo) return -1;
    return fileEntries.findIndex((v) => v.id === activePreviewVideo.id);
  }, [fileEntries, activePreviewVideo]);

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

  // Two-way Volume Sync -> apply external/global volume changes straight to the right-side preview player
  useEffect(() => {
    const el = previewVideoRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, volume));
    if (Math.abs(el.volume - clamped) > 0.005) {
      el.volume = clamped;
    }
    el.muted = clamped === 0;
  }, [volume, previewUrl, activePreview, isActive]);

  const handlePreviewVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      if (clamped > 0) {
        lastNonZeroVolumeRef.current = clamped;
      }
      if (previewVideoRef.current) {
        previewVideoRef.current.volume = clamped;
        previewVideoRef.current.muted = clamped === 0;
      }
      onVolumeChange?.(clamped);
    },
    [onVolumeChange]
  );

  const handleFilmstripClick = useCallback(
    (video: VideoFile, frac: number) => {
      const clampedFrac = Math.max(0, Math.min(1, frac));
      ThumbnailPrioritization.tagPriorityRange(videos, video, 2);

      if (isPhoto(video.file as any)) {
        pendingSeekRef.current = null;
        setPreviewCurrentTime(0);
        setPreviewDuration(0);
        setIsPreviewPlaying(false);
        setActivePreview(video.id);
        return;
      }

      if (activePreview === video.id && previewVideoRef.current) {
        const el = previewVideoRef.current;
        const dur = el.duration && isFinite(el.duration) ? el.duration : video.duration || 0;
        if (el.readyState >= 1 && dur > 0) {
          const targetTime = clampedFrac * dur;
          el.currentTime = targetTime;
          el.volume = volume;
          el.muted = volume === 0;
          setPreviewCurrentTime(targetTime);
          setPreviewDuration(dur);
          el.play().catch(() => {});
          return;
        }
      }

      const estimatedSec = clampedFrac * (video.duration || 0);
      pendingSeekRef.current = {
        videoId: video.id,
        frac: clampedFrac,
        sec: estimatedSec,
        autoPlay: true,
      };
      setPreviewCurrentTime(estimatedSec);
      setPreviewDuration(video.duration || 0);
      setActivePreview(video.id);
    },
    [activePreview, videos, volume]
  );

  const handleTogglePreviewPlay = useCallback(() => {
    const el = previewVideoRef.current;
    if (!el) return;
    if (el.paused) {
      el.volume = volume;
      el.muted = volume === 0;
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [volume]);

  const handlePreviewStep = useCallback(
    (dir: -1 | 1) => {
      if (fileEntries.length === 0) return;
      const curIdx = activePreviewIndex >= 0 ? activePreviewIndex : 0;
      const nextIdx = curIdx + dir;
      if (nextIdx < 0 || nextIdx >= fileEntries.length) return;
      const target = fileEntries[nextIdx];
      ThumbnailPrioritization.tagPriorityRange(videos, target, 2);
      if (isPhoto(target.file as any)) {
        pendingSeekRef.current = null;
        setIsPreviewPlaying(false);
        setPreviewCurrentTime(0);
        setPreviewDuration(0);
      } else {
        pendingSeekRef.current = { videoId: target.id, frac: 0, sec: 0, autoPlay: true };
        setPreviewCurrentTime(0);
        setPreviewDuration(target.duration || 0);
      }
      setActivePreview(target.id);
    },
    [fileEntries, activePreviewIndex, videos]
  );

  const handleTogglePreviewFullscreen = useCallback(() => {
    const container = previewContainerRef.current;
    if (!container) return;
    if (document.fullscreenElement === container) {
      document.exitFullscreen?.()?.catch?.(() => {});
    } else if (document.fullscreenEnabled && container.requestFullscreen) {
      container.requestFullscreen().catch(() => {});
    }
  }, []);

  return (
    <div className="flex h-full w-full bg-zinc-950 overflow-hidden font-sans select-none text-zinc-200">
      <div className="flex flex-col h-full flex-grow min-w-[240px]">
        {/* Windows Explorer Navigation & Address Bar */}
        <div className="p-2.5 px-3 border-b border-zinc-800 bg-zinc-900/60 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 shrink-0">
          {/* Navigation Controls: Up Folder, Path Breadcrumbs */}
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            {/* Up to Parent Directory button */}
            <button
              onClick={handleNavigateUp}
              disabled={!currentFolder || isSearching}
              className="p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white transition-colors cursor-pointer shrink-0"
              title={currentFolder ? 'Up to parent folder' : 'At root directory'}
            >
              <ArrowUp className="w-4 h-4" />
            </button>

            {/* Address / Breadcrumbs Bar */}
            <div className="flex-1 min-w-0 flex items-center min-h-[38px] border border-zinc-800 bg-zinc-950/90 rounded-xl px-3 py-1 shadow-inner gap-2 overflow-hidden">
              <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto whitespace-nowrap scrollbar-thin">
                {pathBreadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={`${crumb.fullPathUpToHere}-${idx}`}>
                    {idx > 0 && <span className="text-zinc-600 font-bold select-none shrink-0">\</span>}
                    <button
                      onClick={() => {
                        setCurrentFolder(crumb.relFolder);
                        if (search.trim()) setSearch('');
                        setSelectedIds(new Set());
                      }}
                      className={`hover:text-white px-2 py-0.5 rounded transition-colors shrink-0 cursor-pointer text-xs font-mono ${
                        crumb.isLast && !isSearching
                          ? 'text-blue-400 bg-blue-500/15 font-bold border border-blue-500/30'
                          : 'text-zinc-300 hover:bg-zinc-800/80'
                      }`}
                      title={`Navigate to: ${crumb.fullPathUpToHere}`}
                    >
                      {crumb.label}
                    </button>
                  </React.Fragment>
                ))}
                {isSearching && (
                  <>
                    <span className="text-zinc-600 font-bold select-none shrink-0">\</span>
                    <span className="px-2 py-0.5 rounded bg-blue-950/60 border border-blue-600/40 text-blue-300 text-xs font-mono font-semibold">
                      Search: &quot;{search}&quot;
                    </span>
                  </>
                )}
              </div>

              {/* Copy directory path button */}
              <button
                onClick={() => {
                  void safeCopyToClipboard(currentFullDirectoryPath);
                  setCopiedPath(true);
                  setTimeout(() => setCopiedPath(false), 1500);
                }}
                className="p-1 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white shrink-0 transition-colors flex items-center gap-1 text-[11px] font-mono cursor-pointer"
                title={`Copy directory path: ${currentFullDirectoryPath}`}
              >
                {copiedPath ? (
                  <>
                    <Check className="w-3 h-3 text-green-400" />
                    <span className="text-[10px] text-green-400 font-semibold">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span className="text-[10px] text-zinc-400 hidden xl:inline">Copy Path</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Search by Folder Name or File Name */}
          <div className="flex items-center gap-2 w-64 md:w-72 shrink-0">
            <div className="relative w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="text"
                placeholder="Search folder or file name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-9 pr-8 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500 transition-colors font-mono"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-0.5 rounded transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Top Toolbar Options: Filmstrip Toggle & "Go to Last Viewed Item" Button */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Filmstrip option selection box */}
            <label
              className={`px-3 py-1.5 rounded-xl border font-mono text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shrink-0 select-none ${
                showFilmstrip
                  ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600/30 shadow-sm'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700'
              }`}
              title="Turn interactive filmstrip thumbnails on or off for each file"
            >
              <input
                type="checkbox"
                checked={showFilmstrip}
                onChange={(e) => setShowFilmstrip(e.target.checked)}
                className="w-3.5 h-3.5 accent-emerald-500 rounded cursor-pointer"
              />
              <Film className={`w-3.5 h-3.5 ${showFilmstrip ? 'text-emerald-400' : 'text-zinc-500'}`} />
              <span>Filmstrip</span>
            </label>

            {/* Go to Last Viewed Item button */}
            <button
              onClick={handleJumpToLastViewedMedia}
              disabled={!targetMediaItem}
              className="px-3 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/40 text-blue-300 hover:text-white font-mono text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm shrink-0 active:scale-95 disabled:opacity-50"
              title={
                targetMediaItem
                  ? `Jump to ${lastViewedVideoId ? 'last viewed' : 'most recent'} ${isPhoto(targetMediaItem.file as any) ? 'photo' : 'video'}: "${targetMediaItem.name}"`
                  : 'No media items available'
              }
            >
              <Target className="w-3.5 h-3.5 text-blue-400" />
              <span>Go to Last Viewed Item</span>
              {targetMediaItem && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded border font-semibold ${
                    isPhoto(targetMediaItem.file as any)
                      ? 'bg-emerald-900/80 text-emerald-200 border-emerald-700/50'
                      : 'bg-blue-900/80 text-blue-200 border-blue-700/50'
                  }`}
                >
                  {lastViewedVideoId
                    ? isPhoto(targetMediaItem.file as any)
                      ? 'Photo'
                      : 'Video'
                    : 'Most Recent'}
                </span>
              )}
            </button>

            {exportQueueSnapshot.items.length > 0 && (
              <button
                type="button"
                onClick={() => rifeExportQueue.openQueue()}
                className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white font-mono text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
                title="Open LiquidFlow Export Queue"
              >
                <ListChecks className="w-3.5 h-3.5 text-blue-400" />
                <span>
                  Export Queue ({exportQueueSnapshot.activeCount + exportQueueSnapshot.queuedCount > 0
                    ? `${exportQueueSnapshot.activeCount + exportQueueSnapshot.queuedCount} active`
                    : exportQueueSnapshot.items.length})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Multi-Selection Floating Action Bar (Windows Explorer Style) */}
        {selectedIds.size > 0 && (
          <div className="bg-blue-950/80 border-b border-blue-700/50 px-4 py-2 flex items-center justify-between gap-3 text-xs text-blue-200 z-20 animate-in fade-in duration-100 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="font-bold text-white bg-blue-600 px-2 py-0.5 rounded-full text-[11px]">
                {selectedIds.size}
              </span>
              <span>item(s) selected</span>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="text-[11px] text-blue-300 hover:text-white underline ml-1 cursor-pointer"
              >
                Clear selection
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Batch Export with RIFE */}
              {(() => {
                const selectedVideos = getSelectedVideosList();
                const exportableVideoCount = selectedVideos.filter(
                  (v) => !isPhoto(v.file as any),
                ).length;
                return (
                  <button
                    type="button"
                    disabled={exportableVideoCount === 0}
                    onClick={() => setBatchRifeVideos(selectedVideos)}
                    className="px-3 py-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold rounded-lg text-xs transition-colors cursor-pointer shadow-sm flex items-center gap-1.5 whitespace-nowrap"
                    title={
                      exportableVideoCount > 0
                        ? `Configure and queue ${exportableVideoCount} selected video(s) for RIFE export`
                        : 'Select at least one video file to export with RIFE'
                    }
                  >
                    <Gauge className="w-3.5 h-3.5" />
                    <span>
                      Export with RIFE ({exportableVideoCount})
                    </span>
                  </button>
                );
              })()}

              {/* Batch Include in Album */}
              <button
                onClick={() => handleBatchIncludeSelected(true)}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg text-xs transition-colors cursor-pointer shadow-sm flex items-center gap-1.5"
                title="Include all selected items in Album"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Include in Album</span>
              </button>

              {/* Batch Exclude from Album */}
              <button
                onClick={() => handleBatchIncludeSelected(false)}
                className="px-3 py-1 bg-zinc-800 hover:bg-red-950/70 hover:text-red-300 border border-zinc-700 rounded-lg text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                title="Exclude all selected items from Album"
              >
                <Square className="w-3.5 h-3.5 text-red-400" />
                <span>Exclude from Album</span>
              </button>

              {/* Batch Offset Adjustment */}
              <button
                onClick={() => setIsBatchOffsetModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1 bg-amber-500 hover:bg-amber-400 text-black font-semibold rounded-lg text-xs transition-colors cursor-pointer shadow-sm"
                title="Shift timestamp offset for all selected files"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Adjust Time Offset...</span>
              </button>
            </div>
          </div>
        )}

        {/* Windows Explorer Table Header: Checkbox, Name, Date Modified */}
        <div
          ref={listRef}
          onPointerDown={handleContainerPointerDown}
          className="flex-grow min-h-0 bg-zinc-950 flex flex-col relative select-none"
        >
          {/* Explorer Column Headers (Pinned outside virtualized scroll container) */}
          <div
            className="shrink-0 bg-zinc-950/95 backdrop-blur z-10 w-full border-b border-zinc-800 flex items-center text-xs font-semibold text-zinc-400 select-none"
            style={{ minHeight: '34px' }}
          >
            {/* Checkbox Header (Album Inclusion Master Checkbox) */}
            <div
              className="w-11 shrink-0 flex items-center justify-center border-r border-zinc-850 h-full py-1.5"
              title="Toggle Album inclusion for all items in current view"
            >
              <button
                onClick={handleToggleMasterCheckbox}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer transition-colors"
              >
                {isMasterAllIncluded ? (
                  <CheckSquare className="w-4 h-4 text-emerald-400" />
                ) : isMasterSomeIncluded ? (
                  <MinusSquare className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Square className="w-4 h-4 text-zinc-600 hover:text-zinc-400" />
                )}
              </button>
            </div>

            {/* Name Column Header (Sortable & Resizable) */}
            <div
              style={{ width: `${nameColWidth}px` }}
              className="relative flex items-center justify-between px-3 py-1.5 border-r border-zinc-850 h-full shrink-0 group/col"
            >
              <div
                onClick={() => handleSortToggle('name')}
                className="flex items-center gap-1.5 cursor-pointer hover:text-white transition-colors flex-1 min-w-0"
                title="Click to sort by Name"
              >
                <span className="truncate">Name</span>
                {sortField === 'name' ? (
                  sortDir === 'asc' ? (
                    <ArrowDownAZ className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  ) : (
                    <ArrowUpZA className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  )
                ) : (
                  <ArrowUpDown className="w-3 h-3 text-zinc-600 opacity-0 group-hover/col:opacity-100 transition-opacity shrink-0" />
                )}
              </div>
              <div
                onPointerDown={(e) => handleColumnResize(e, 'name')}
                className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-blue-500/60 transition-colors z-20"
                title="Drag to resize Name column"
              />
            </div>

            {/* Date Modified Column Header (Sortable & Resizable) */}
            <div
              style={{ width: `${dateColWidth}px` }}
              className="relative flex items-center justify-between px-3 py-1.5 border-r border-zinc-850 h-full shrink-0 group/col"
            >
              <div
                onClick={() => handleSortToggle('date')}
                className="flex items-center gap-1.5 cursor-pointer hover:text-white transition-colors flex-1 min-w-0"
                title="Click to sort by Date Modified"
              >
                <span className="truncate">Date modified</span>
                {sortField === 'date' ? (
                  sortDir === 'asc' ? (
                    <ArrowDownAZ className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  ) : (
                    <ArrowUpZA className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  )
                ) : (
                  <ArrowUpDown className="w-3 h-3 text-zinc-600 opacity-0 group-hover/col:opacity-100 transition-opacity shrink-0" />
                )}
              </div>
              <div
                onPointerDown={(e) => handleColumnResize(e, 'date')}
                className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-blue-500/60 transition-colors z-20"
                title="Drag to resize Date Modified column"
              />
            </div>

            {/* Time Offset Column Header (Sortable & Resizable) */}
            <div
              style={{ width: `${offsetColWidth}px` }}
              className="relative flex items-center justify-between px-3 py-1.5 border-r border-zinc-850 h-full shrink-0 group/col"
            >
              <div
                onClick={() => handleSortToggle('offset')}
                className="flex items-center gap-1.5 cursor-pointer hover:text-white transition-colors flex-1 min-w-0"
                title="Click to sort by Time Offset"
              >
                <span className="truncate">Time Offset</span>
                {sortField === 'offset' ? (
                  sortDir === 'asc' ? (
                    <ArrowDownAZ className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  ) : (
                    <ArrowUpZA className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  )
                ) : (
                  <ArrowUpDown className="w-3 h-3 text-zinc-600 opacity-0 group-hover/col:opacity-100 transition-opacity shrink-0" />
                )}
              </div>
              <div
                onPointerDown={(e) => handleColumnResize(e, 'offset')}
                className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-blue-500/60 transition-colors z-20"
                title="Drag to resize Time Offset column"
              />
            </div>

            {/* Details Column Header */}
            <div className="flex-1 min-w-[140px] px-3 py-1.5 text-[11px] text-zinc-400 font-semibold truncate">
              {isSearching ? `Search Results (${folderEntries.length} folders, ${fileEntries.length} files)` : 'Details'}
            </div>
          </div>

          {/* Virtualized Folders & Files List */}
          <div className="flex-1 min-h-0">
            {!isActive ? (
              <div className="w-full h-full" />
            ) : explorerRows.length === 0 ? (
              <div className="p-12 text-zinc-500 text-sm font-mono flex flex-col items-center justify-center gap-2">
                <FolderOpen className="w-8 h-8 text-zinc-700" />
                <span>
                  {isSearching
                    ? `No folders or files matching "${search}"`
                    : 'This folder is empty.'}
                </span>
                {isSearching && (
                  <button
                    onClick={() => setSearch('')}
                    className="text-xs text-blue-400 hover:underline mt-1 cursor-pointer"
                  >
                    Clear search filter
                  </button>
                )}
              </div>
            ) : (
              <Virtuoso
                ref={virtuosoRef}
                style={{ height: '100%', width: '100%' }}
                data={explorerRows}
                overscan={350}
                computeItemKey={(_index, row) => row.key}
                itemContent={(_index, row) => {
                  if (row.kind === 'folder') {
                    const folder = row.folder;
                    const rowId = row.key;
                    const isSelected = selectedIds.has(rowId);
                    const isAllIncluded = folder.totalCount > 0 && folder.includedCount === folder.totalCount;
                    const isSomeIncluded = folder.includedCount > 0 && folder.includedCount < folder.totalCount;

                    const distinctOffsets = Array.from(
                      new Set<number>(folder.videos.map((fv) => Math.round((fv.timeOffsetHours || 0) * 100) / 100))
                    );
                    const folderOffsetLabel =
                      distinctOffsets.length === 0
                        ? '0h'
                        : distinctOffsets.length === 1
                        ? formatOffsetDisplay(distinctOffsets[0])
                        : 'Mixed';
                    const folderHasOffset = distinctOffsets.some((o) => o !== 0);

                    return (
                      <div
                        data-explorer-item-id={rowId}
                        onClick={(e) => handleRowClick(e, rowId)}
                        onDoubleClick={() => {
                          setCurrentFolder(folder.path);
                          if (search.trim()) setSearch('');
                          setSelectedIds(new Set());
                        }}
                        onContextMenu={(e) => {
                          if (!selectedIds.has(rowId)) {
                            setSelectedIds(new Set([rowId]));
                          }
                          const isAbs = /^[a-zA-Z]:[/\\]/.test(folder.path);
                          const fullFolderPath = isAbs
                            ? normalizeContextPathForDisplay(folder.path)
                            : normalizeContextPathForDisplay(
                                `${commonBaseDir.replace(/[\\/]+$/, '')}\\${folder.path.replace(/^[/\\]+/, '')}`
                              );
                          const folderVideoIds = folder.videos.map((v) => v.id);
                          const nonPhotoVids = folder.videos.filter(
                            (v) => !isPhoto(v.file as any)
                          );
                          openContextMenu(e, {
                            type: 'folder',
                            path: fullFolderPath,
                            name: folder.name,
                            videosInScope: folder.videos,
                            albumId: activeAlbum?.id,
                            sourceView: 'detailed-list-view',
                            onOpenBrowse: () => setCurrentFolder(folder.path),
                            extraActions: [
                              {
                                id: 'list-include-folder',
                                label: 'Include Folder in Album',
                                icon: 'check',
                                accent: 'emerald',
                                onClick: () => onBatchToggleExclude?.(folderVideoIds, false),
                              },
                              {
                                id: 'list-exclude-folder',
                                label: 'Exclude Folder from Album',
                                icon: 'square',
                                accent: 'red',
                                onClick: () => onBatchToggleExclude?.(folderVideoIds, true),
                              },
                              {
                                id: 'list-batch-rife-folder',
                                label: 'Export Folder Videos with RIFE…',
                                icon: 'rife',
                                accent: 'blue',
                                disabled: nonPhotoVids.length === 0,
                                dividerBefore: true,
                                onClick: () => setBatchRifeVideos(nonPhotoVids),
                              },
                            ],
                          });
                        }}
                        className={`flex items-center text-xs border-b border-zinc-900 transition-colors group cursor-pointer h-8.5 select-none ${
                          isSelected
                            ? 'bg-blue-950/60 border-blue-600/60 text-white'
                            : 'hover:bg-zinc-900/70 text-zinc-300'
                        }`}
                      >
                        {/* Album Inclusion Checkbox */}
                        <div
                          className="w-11 shrink-0 flex items-center justify-center h-full"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={(e) => handleToggleFolderAlbum(folder, e)}
                            className="p-1 rounded cursor-pointer transition-colors"
                            title={
                              isAllIncluded
                                ? `All ${folder.totalCount} files included in Album (Click to exclude)`
                                : isSomeIncluded
                                ? `${folder.includedCount}/${folder.totalCount} files included in Album (Click to include all)`
                                : `Folder excluded from Album (Click to include all ${folder.totalCount} files)`
                            }
                          >
                            {isAllIncluded ? (
                              <CheckSquare className="w-4 h-4 text-emerald-400" />
                            ) : isSomeIncluded ? (
                              <MinusSquare className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 hover:text-zinc-400" />
                            )}
                          </button>
                        </div>

                        {/* Folder Name */}
                        <div
                          style={{ width: `${nameColWidth}px` }}
                          className="flex items-center gap-2 px-3 h-full shrink-0 min-w-0"
                        >
                          <Folder className="w-4 h-4 text-amber-400 fill-amber-400/25 shrink-0" />
                          <span
                            className={`truncate font-medium text-xs ${
                              isSelected ? 'text-white font-semibold' : 'text-zinc-200 group-hover:text-blue-300'
                            }`}
                            title={folder.name}
                          >
                            {folder.name}
                          </span>

                          {/* Album Inclusion Indicator Badge */}
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-medium shrink-0 ml-auto border ${
                              isAllIncluded
                                ? 'bg-emerald-950/50 text-emerald-300 border-emerald-700/40'
                                : isSomeIncluded
                                ? 'bg-amber-950/50 text-amber-300 border-amber-700/40'
                                : 'bg-zinc-900 text-zinc-500 border-zinc-800'
                            }`}
                            title={`${folder.includedCount} of ${folder.totalCount} files included in Album`}
                          >
                            {folder.includedCount}/{folder.totalCount} in Album
                          </span>
                        </div>

                        {/* Date Modified */}
                        <div
                          style={{ width: `${dateColWidth}px` }}
                          className="px-3 text-zinc-400 font-mono text-xs truncate shrink-0 h-full flex items-center"
                          title={folder.latestModified ? formatWindowsExplorerDate(folder.latestModified) : '--'}
                        >
                          {formatWindowsExplorerDate(folder.latestModified)}
                        </div>

                        {/* Time Offset Summary for Folder */}
                        <div
                          style={{ width: `${offsetColWidth}px` }}
                          className="px-3 font-mono text-xs truncate shrink-0 h-full flex items-center"
                        >
                          <span
                            className={
                              folderHasOffset
                                ? 'px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/40 text-amber-300 text-[11px]'
                                : 'text-zinc-500 text-[11px]'
                            }
                          >
                            {folderOffsetLabel}
                          </span>
                        </div>

                        {/* Details (folder item count & path in search mode) */}
                        <div className="flex-1 min-w-[140px] px-3 text-[11px] font-mono text-zinc-500 truncate h-full flex items-center gap-2">
                          <span>{folder.totalCount} item{folder.totalCount === 1 ? '' : 's'}</span>
                          {isSearching && (
                            <span className="text-zinc-600 truncate">• \{folder.path.replace(/\//g, '\\')}</span>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const video = row.video;
                  const isSelected = selectedIds.has(video.id);
                  const isIncluded = !video.excluded;
                  const isLastViewed =
                    (highlightedVideoId && highlightedVideoId === video.id) ||
                    (lastViewedVideoId && lastViewedVideoId === video.id) ||
                    (lastPlayedVideoName && lastPlayedVideoName === video.name);

                  const isPic = isPhoto(video.file as any);
                  const subfolder = getVideoSubfolder(video);
                  const hasNonZeroOffset = Boolean(video.timeOffsetHours && Math.abs(video.timeOffsetHours) > 0.0001);
                  const isActivePreviewRow = activePreview === video.id;
                  const loc = getEffectiveLocationText(video);

                  return (
                    <div
                      id={`list-item-${video.id}`}
                      data-explorer-item-id={video.id}
                      data-list-item-id={video.id}
                      onClick={(e) => handleRowClick(e, video.id)}
                      onDoubleClick={() => {
                        ThumbnailPrioritization.tagPriorityRange(videos, video, 3);
                        handlePlayVideo(video, video.startTime);
                      }}
                      onContextMenu={(e) => {
                        const hasMulti = selectedIds.has(video.id) && selectedIds.size > 1;
                        if (!selectedIds.has(video.id)) {
                          setSelectedIds(new Set([video.id]));
                        }
                        const fullPath = normalizeContextPathForDisplay(
                          getVideoFullPath(video)
                        );
                        openContextMenu(e, {
                          type: 'file',
                          path: fullPath,
                          name: video.name,
                          mediaType: isPic ? 'photo' : 'video',
                          video,
                          albumId: activeAlbum?.id,
                          selectedCount: hasMulti ? selectedIds.size : 1,
                          selectedVideos: hasMulti ? getSelectedVideosList() : [video],
                          sourceView: 'detailed-list-view',
                          onPlayPrimary: () => {
                            ThumbnailPrioritization.tagPriorityRange(videos, video, 3);
                            handlePlayVideo(video, video.startTime);
                          },
                          extraActions: [
                            {
                              id: 'list-toggle-exclude-file',
                              label: video.excluded
                                ? 'Include in Album'
                                : 'Exclude from Album',
                              icon: video.excluded ? 'check' : 'square',
                              accent: video.excluded ? 'emerald' : 'red',
                              onClick: () => onToggleExclude?.(video),
                            },
                            {
                              id: 'list-adjust-offset',
                              label: 'Adjust Time Offset…',
                              icon: 'clock',
                              accent: 'amber',
                              onClick: () => {
                                setEditingOffsetVideo(video);
                                setOffsetInputText(
                                  formatOffsetDisplay(video.timeOffsetHours)
                                );
                              },
                            },
                            ...(hasMulti && !isPic
                              ? [
                                  {
                                    id: 'list-batch-rife-selected',
                                    label: `Export Selected (${selectedIds.size}) with RIFE…`,
                                    icon: 'rife' as const,
                                    accent: 'blue' as const,
                                    dividerBefore: true,
                                    onClick: () =>
                                      setBatchRifeVideos(getSelectedVideosList()),
                                  },
                                ]
                              : []),
                          ],
                        });
                      }}
                      className={`flex flex-col text-xs border-b border-zinc-900 transition-colors group cursor-pointer select-none ${
                        isActivePreviewRow
                          ? 'bg-blue-950/55 border-blue-500/70 text-white'
                          : isSelected
                          ? 'bg-blue-950/60 border-blue-600/70 text-white shadow-sm'
                          : isLastViewed
                          ? 'bg-blue-950/30 border-blue-500/50'
                          : !isIncluded
                          ? 'opacity-65 hover:opacity-100 bg-zinc-950/40 hover:bg-zinc-900/60 text-zinc-400'
                          : 'hover:bg-zinc-900/70 text-zinc-300'
                      }`}
                    >
                      {/* Primary Explorer Row */}
                      <div className="flex items-center h-8.5 w-full">
                        {/* Album Inclusion Checkbox */}
                        <div
                          className="w-11 shrink-0 flex items-center justify-center h-full"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={(e) => handleToggleFileAlbum(video, e)}
                            className="p-1 rounded cursor-pointer transition-colors"
                            title={
                              isIncluded
                                ? 'Included in Album (Click to exclude)'
                                : 'Excluded from Album (Click to include)'
                            }
                          >
                            {isIncluded ? (
                              <CheckSquare className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 hover:text-zinc-400" />
                            )}
                          </button>
                        </div>

                        {/* Name (File Name with video/photo icon) */}
                        <div
                          style={{ width: `${nameColWidth}px` }}
                          className="flex items-center gap-2 px-3 h-full shrink-0 min-w-0 pr-2"
                        >
                          {isPic ? (
                            <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
                          )}

                          <span
                            className={`truncate font-mono text-xs ${
                              isSelected || isActivePreviewRow
                                ? 'text-white font-semibold'
                                : isLastViewed
                                ? isPic
                                  ? 'text-emerald-300 font-bold'
                                  : 'text-blue-300 font-bold'
                                : !isIncluded
                                ? 'text-zinc-400'
                                : 'text-zinc-200 group-hover:text-blue-300'
                            }`}
                            title={video.name}
                          >
                            {video.name}
                          </span>

                          {/* LAST VIEWED Badge */}
                          {isLastViewed && (
                            <span
                              className={`text-[9px] border px-1.5 py-0.2 rounded font-mono font-bold shrink-0 flex items-center gap-1 shadow-sm ${
                                isPic
                                  ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/60'
                                  : 'bg-blue-950/90 text-blue-300 border-blue-500/60'
                              }`}
                            >
                              <Target className="w-2.5 h-2.5" />
                              <span>LAST VIEWED</span>
                            </span>
                          )}

                          {/* Excluded Badge */}
                          {!isIncluded && (
                            <span className="text-[9px] bg-red-950/70 text-red-300 border border-red-800/60 px-1 py-0.2 rounded uppercase font-bold shrink-0 font-mono">
                              Excluded
                            </span>
                          )}

                          {/* Quick Preview & Quick Play buttons on row hover */}
                          <div className="ml-auto opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity shrink-0">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleFilmstripClick(video, 0);
                              }}
                              className="p-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer shadow-sm"
                              title={isPic ? 'Preview photo in side panel' : 'Preview video in side panel'}
                            >
                              <Eye className="w-2.5 h-2.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                ThumbnailPrioritization.tagPriorityRange(videos, video, 3);
                                handlePlayVideo(video, video.startTime);
                              }}
                              className="p-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer shadow-sm"
                              title={isPic ? 'View photo in Player' : 'Play video in Timeline Player'}
                            >
                              <Play className="w-2.5 h-2.5 fill-current" />
                            </button>
                          </div>
                        </div>

                        {/* Date Modified (Formatted as "17-Jun-2026 3:48 PM") */}
                        <div
                          style={{ width: `${dateColWidth}px` }}
                          className="px-3 text-zinc-400 font-mono text-xs truncate shrink-0 h-full flex items-center"
                          title={formatWindowsExplorerDate(video.startTime)}
                        >
                          {formatWindowsExplorerDate(video.startTime)}
                        </div>

                        {/* Time Offset Column */}
                        <div
                          style={{ width: `${offsetColWidth}px` }}
                          className="px-3 font-mono text-xs shrink-0 h-full flex items-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOffsetVideo(video);
                              setOffsetInputText(formatOffsetDisplay(video.timeOffsetHours));
                            }}
                            className={`px-1.5 py-0.5 rounded font-mono text-[11px] flex items-center gap-1 transition-colors cursor-pointer border ${
                              hasNonZeroOffset
                                ? 'bg-amber-950/70 text-amber-300 border-amber-600/50 hover:bg-amber-900/70 font-semibold'
                                : 'bg-zinc-900/60 text-zinc-400 border-zinc-800 hover:border-zinc-700 hover:text-zinc-200'
                            }`}
                            title="Click to adjust Time Offset for this video"
                          >
                            <Clock className={`w-2.5 h-2.5 ${hasNonZeroOffset ? 'text-amber-400' : 'text-zinc-500'}`} />
                            <span>{formatOffsetDisplay(video.timeOffsetHours)}</span>
                          </button>
                        </div>

                        {/* Details Column (Type, Duration, File Size & Path in search mode) */}
                        <div className="flex-1 min-w-[140px] px-3 text-[11px] font-mono text-zinc-400 truncate h-full flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] border shrink-0 ${
                              isPic
                                ? 'bg-emerald-950/40 text-emerald-300 border-emerald-800/50'
                                : 'bg-zinc-900 text-zinc-300 border-zinc-800'
                            }`}
                          >
                            {isPic ? 'Photo' : 'Video'}
                          </span>
                          {!isPic && video.duration ? (
                            <span className="text-zinc-300 shrink-0">{formatInfoDuration(video.duration)}</span>
                          ) : null}
                          {video.size ? (
                            <span className="text-zinc-500 shrink-0">{formatInfoSize(video.size)}</span>
                          ) : null}
                          <span
                            className={`inline-flex items-center gap-0.5 text-[10px] shrink-0 max-w-[180px] truncate ${
                              loc ? 'text-emerald-400' : 'text-zinc-600'
                            }`}
                            title={loc || 'GPS: N/A'}
                          >
                            <MapPin className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{loc || 'N/A'}</span>
                          </span>
                          {isSearching && subfolder ? (
                            <span className="text-zinc-500 truncate">• \{subfolder.replace(/\//g, '\\')}</span>
                          ) : null}
                        </div>
                      </div>

                      {/* Interactive Filmstrip Row (when Filmstrip toggle is enabled) */}
                      {showFilmstrip && (
                        <FileFilmstripBar
                          video={video}
                          isActivePreview={isActivePreviewRow}
                          previewCurrentTime={previewCurrentTime}
                          previewDuration={previewDuration}
                          onSeekClick={handleFilmstripClick}
                        />
                      )}
                    </div>
                  );
                }}
              />
            )}
          </div>
        </div>

        {/* Windows Explorer Status Footer Bar */}
        <div className="p-2 px-4 border-t border-zinc-850 bg-zinc-950 flex items-center justify-between gap-3 text-xs font-mono text-zinc-400 shrink-0 select-none flex-wrap">
          <div className="flex items-center gap-3">
            <span>
              <strong className="text-zinc-200">{folderEntries.length}</strong> folders,{' '}
              <strong className="text-zinc-200">{fileEntries.length}</strong> items
            </span>
            <span className="text-zinc-600">•</span>
            <span>
              Album included:{' '}
              <strong className="text-emerald-400">{includedFileCount}</strong>{' '}
              of <strong className="text-zinc-300">{fileEntries.length}</strong> files
            </span>
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2 bg-blue-950/40 border border-blue-800/60 px-2 py-0.5 rounded text-blue-300">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400"></span>
              <span>
                <strong>{selectedIds.size}</strong> selected
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Right Side Video Player Preview Pane (Freely Resizable & Full Controls) */}
      {activePreview && activePreviewVideo && (
        <div
          style={{ width: previewPaneWidth }}
          className="h-full border-l border-zinc-800 bg-black flex flex-col shrink-0 relative"
        >
          {/* Left-edge Resize Splitter Handle */}
          <div
            className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-col-resize hover:bg-blue-500/35 z-30 flex items-center justify-center group/splitter transition-colors"
            title="Drag left or right to resize playback panel"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              const startX = e.clientX;
              const startWidth = previewPaneWidth;
              let latestWidth = startWidth;

              const onMove = (ev: PointerEvent) => {
                latestWidth = Math.max(
                  260,
                  Math.min(window.innerWidth - 260, startWidth - (ev.clientX - startX))
                );
                setPreviewPaneWidth(latestWidth);
              };

              const onUp = () => {
                safeLocalStorage.setItem('stitch_dvr_list_preview_width', String(latestWidth));
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
              };

              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
            }}
          >
            <div className="w-0.5 h-12 rounded-full bg-zinc-700 group-hover/splitter:bg-blue-400 transition-colors" />
          </div>

          {/* Header Bar with Title & X Close Button */}
          <div className="p-2.5 px-3 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-2 z-10 shrink-0">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-mono text-zinc-100 truncate font-semibold" title={activePreviewVideo.name}>
                {activePreviewVideo.name}
              </p>
              <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 mt-0.5">
                <span>{formatWindowsExplorerDate(activePreviewVideo.startTime)}</span>
                {activePreviewVideo.timeOffsetHours ? (
                  <span className="px-1 rounded bg-amber-950/70 text-amber-300 border border-amber-700/40">
                    {formatOffsetDisplay(activePreviewVideo.timeOffsetHours)}
                  </span>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={closePreviewPanel}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 border border-transparent hover:border-zinc-700 cursor-pointer transition-colors shrink-0"
              title="Close video playback panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Fullscreenable Media Viewport + Controls */}
          <div
            ref={previewContainerRef}
            className="flex-1 bg-black flex flex-col overflow-hidden relative min-h-0"
          >
            {/* Video or Image Display Area */}
            <div
              className="flex-1 bg-black flex items-center justify-center overflow-hidden relative min-h-0 cursor-pointer"
              onContextMenu={(e) =>
                openContextMenu(e, {
                  type: "file",
                  path: normalizeContextPathForDisplay(getVideoFullPath(activePreviewVideo)),
                  name: activePreviewVideo.name,
                  mediaType: isPhoto(activePreviewVideo.file as any) ? "photo" : "video",
                  video: activePreviewVideo,
                  albumId: activeAlbum?.id,
                  flagOffsetSec: previewVideoRef.current?.currentTime,
                  sourceView: "detailed-list-preview",
                })
              }
              onClick={() => {
                if (!isPhoto(activePreviewVideo.file as any)) {
                  handleTogglePreviewPlay();
                }
              }}
              onDoubleClick={handleTogglePreviewFullscreen}
            >
              {isPhoto(activePreviewVideo.file as any) ? (
                <img
                  src={previewUrl || thumbnailCache.get(activePreviewVideo.id) || ''}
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

                    const pending = pendingSeekRef.current;
                    if (pending && pending.videoId === activePreviewVideo.id) {
                      const targetSec =
                        pending.frac !== undefined && dur > 0
                          ? pending.frac * dur
                          : pending.sec ?? 0;
                      el.currentTime = Math.max(0, Math.min(dur || targetSec, targetSec));
                      setPreviewCurrentTime(el.currentTime);
                      pendingSeekRef.current = null;
                      if (pending.autoPlay !== false) {
                        el.play().catch(() => {});
                      }
                    } else {
                      setPreviewCurrentTime(el.currentTime || 0);
                      el.play().catch(() => {});
                    }
                  }}
                  onTimeUpdate={(e) => {
                    setPreviewCurrentTime(e.currentTarget.currentTime);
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

            {/* Custom Video Player Control Dock */}
            <div className="bg-zinc-950/95 border-t border-zinc-800 px-3 py-2.5 flex flex-col gap-2 shrink-0 select-none z-20">
              {/* Interactive Scrub Timeline (for videos) */}
              {!isPhoto(activePreviewVideo.file as any) && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-zinc-400 w-10 text-right shrink-0">
                    {formatPlayerTime(previewCurrentTime)}
                  </span>
                  <div
                    className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden relative cursor-pointer group/seek"
                    onClick={(e) => {
                      const el = previewVideoRef.current;
                      if (!el) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      const dur = el.duration && isFinite(el.duration) ? el.duration : previewDuration;
                      if (dur > 0) {
                        el.currentTime = frac * dur;
                        setPreviewCurrentTime(el.currentTime);
                      }
                    }}
                  >
                    <div
                      className="h-full bg-blue-500 group-hover/seek:bg-blue-400 transition-colors"
                      style={{
                        width: `${
                          previewDuration > 0
                            ? Math.max(0, Math.min(100, (previewCurrentTime / previewDuration) * 100))
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-zinc-400 w-10 shrink-0">
                    {formatPlayerTime(previewDuration || activePreviewVideo.duration)}
                  </span>
                </div>
              )}

              {/* Playback Controls Row: Prev, Play/Pause, Next, Volume (2-way synced), Fullscreen */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handlePreviewStep(-1)}
                    disabled={activePreviewIndex <= 0}
                    className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 disabled:hover:bg-zinc-900 text-zinc-200 border border-zinc-800 cursor-pointer transition-colors"
                    title="Previous file"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>

                  {!isPhoto(activePreviewVideo.file as any) && (
                    <button
                      type="button"
                      onClick={handleTogglePreviewPlay}
                      className="p-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white cursor-pointer transition-colors shadow-sm flex items-center gap-1"
                      title={isPreviewPlaying ? 'Pause' : 'Play'}
                    >
                      {isPreviewPlaying ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handlePreviewStep(1)}
                    disabled={activePreviewIndex < 0 || activePreviewIndex >= fileEntries.length - 1}
                    className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 disabled:hover:bg-zinc-900 text-zinc-200 border border-zinc-800 cursor-pointer transition-colors"
                    title="Next file"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Volume Control (Synced Both Ways with Player View) */}
                <div
                  className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800"
                  title={`Volume: ${Math.round(volume * 100)}% (Synced with Player View)`}
                  onWheel={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const delta = e.deltaY > 0 ? -0.05 : 0.05;
                    handlePreviewVolumeChange(volume + delta);
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (volume === 0) {
                        handlePreviewVolumeChange(lastNonZeroVolumeRef.current || 1);
                      } else {
                        handlePreviewVolumeChange(0);
                      }
                    }}
                    className="text-zinc-300 hover:text-white cursor-pointer"
                    title={volume === 0 ? 'Unmute' : 'Mute'}
                  >
                    {volume === 0 ? (
                      <VolumeX className="w-3.5 h-3.5 text-zinc-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                    )}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={volume}
                    onChange={(e) => handlePreviewVolumeChange(parseFloat(e.target.value))}
                    className="w-20 accent-blue-500 bg-zinc-800 rounded appearance-none h-1.5 outline-none cursor-pointer"
                  />
                  <span className="text-[10px] font-mono text-zinc-400 w-7 text-right">
                    {Math.round(volume * 100)}%
                  </span>
                </div>

                {/* Full Screen Toggle Button */}
                <button
                  type="button"
                  onClick={handleTogglePreviewFullscreen}
                  className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 cursor-pointer transition-colors"
                  title={isPreviewFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                >
                  {isPreviewFullscreen ? (
                    <Minimize className="w-3.5 h-3.5 text-blue-400" />
                  ) : (
                    <Maximize className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Footer action to launch in main Timeline Player */}
          <div className="p-2.5 px-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between shrink-0">
            <button
              onClick={() => {
                const targetTs =
                  activePreviewVideo.startTime +
                  (isPhoto(activePreviewVideo.file as any) ? 0 : previewCurrentTime * 1000);
                handlePlayVideo(activePreviewVideo, targetTs);
              }}
              className="w-full py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Open in Timeline Player</span>
            </button>
          </div>
        </div>
      )}

      {/* Single Video Time Offset Modal */}
      {editingOffsetVideo && (
        <div
          className="fixed inset-0 z-[130] bg-black/80 flex items-center justify-center p-4 animate-in fade-in duration-100"
          onClick={() => setEditingOffsetVideo(null)}
        >
          <div
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-sm w-full shadow-2xl flex flex-col gap-4 font-sans text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <h4 className="text-sm font-bold text-white truncate">Adjust Time Offset</h4>
              </div>
              <button
                onClick={() => setEditingOffsetVideo(null)}
                className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-300 font-mono truncate" title={editingOffsetVideo.name}>
              {editingOffsetVideo.name}
            </p>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-zinc-400 font-medium">Offset hours (e.g. +10h, -8h, 0h):</label>
              <input
                type="text"
                value={offsetInputText}
                onChange={(e) => setOffsetInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const parsed = parseOffsetToHours(offsetInputText);
                    if (parsed !== null) {
                      applyOffset([editingOffsetVideo], parsed);
                      setEditingOffsetVideo(null);
                    }
                  }
                }}
                placeholder="+10h, -8h, 0h"
                className="w-full bg-zinc-950 border border-zinc-700 focus:border-amber-500 rounded-lg px-3 py-2 text-white font-mono text-sm outline-none"
                autoFocus
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['-24h', '-12h', '-8h', '-5h', '-1h', '0h', '+1h', '+5h', '+8h', '+10h', '+12h', '+24h'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOffsetInputText(preset)}
                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-mono border border-zinc-700 cursor-pointer"
                  >
                    {preset}
                  </button>
                )
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setEditingOffsetVideo(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseOffsetToHours(offsetInputText);
                  if (parsed !== null) {
                    applyOffset([editingOffsetVideo], parsed);
                    setEditingOffsetVideo(null);
                  }
                }}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs cursor-pointer shadow-md"
              >
                Apply Offset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Offset Modal */}
      {isBatchOffsetModalOpen && (
        <div className="fixed inset-0 z-[130] bg-black/80 flex items-center justify-center p-4 animate-in fade-in duration-100">
          <div
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-sm w-full shadow-2xl flex flex-col gap-4 font-sans text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                <h4 className="text-sm font-bold text-white">Batch Time Offset</h4>
              </div>
              <button onClick={() => setIsBatchOffsetModalOpen(false)} className="text-zinc-400 hover:text-white p-1 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-300">
              Set the time offset to synchronize all selected videos simultaneously:
            </p>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-zinc-400 font-medium">Offset hours or amount:</label>
              <input
                type="text"
                value={batchOffsetInputText}
                onChange={(e) => setBatchOffsetInputText(e.target.value)}
                placeholder="+10h, -8h, -32000"
                className="w-full bg-zinc-950 border border-zinc-700 focus:border-amber-500 rounded-lg px-3 py-2 text-white font-mono text-sm outline-none"
                autoFocus
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['-24h', '-12h', '-8h', '-5h', '-1h', '0h', '+1h', '+5h', '+8h', '+10h', '+12h', '+24h'].map(
                (preset) => (
                  <button
                    key={preset}
                    onClick={() => setBatchOffsetInputText(preset)}
                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-mono border border-zinc-700 cursor-pointer"
                  >
                    {preset}
                  </button>
                )
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsBatchOffsetModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseOffsetToHours(batchOffsetInputText);
                  if (parsed !== null) {
                    const targets = getSelectedVideosList();
                    applyOffset(targets, parsed);
                    setIsBatchOffsetModalOpen(false);
                  }
                }}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs cursor-pointer shadow-md"
              >
                Apply Offset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch RIFE Export Modal (Multi-Select / Context Menu) */}
      <BatchRifeExportModal
        isOpen={Boolean(batchRifeVideos)}
        videos={batchRifeVideos || []}
        onClose={() => setBatchRifeVideos(null)}
      />

      {/* Marquee Drag Selection Box (Windows Explorer rubberband) */}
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

      {/* Copy Notification Toast */}
      {copiedNotification && (
        <div className="fixed bottom-6 right-6 z-[140] bg-zinc-900 border border-zinc-700 text-white px-3.5 py-2 rounded-xl shadow-2xl flex items-center gap-2 text-xs font-sans animate-in fade-in slide-in-from-bottom-2 duration-150">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>Copied {copiedNotification} to clipboard!</span>
        </div>
      )}
    </div>
  );
}
