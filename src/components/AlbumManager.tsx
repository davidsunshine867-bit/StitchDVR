import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import { GraphicalFolderPickerModal } from './GraphicalFolderPickerModal';
import { DriveAuthBar } from './DriveAuthBar';
import { 
  Plus, Trash2, Edit3, Save, Download, Upload, Play, Library, FolderClosed, 
  FolderOpen, FileText, Check, X, AlertCircle, Info, HelpCircle, ChevronRight, 
  FolderHeart, ListFilter, Sparkles, FolderPlus, HardDrive, RefreshCw, FolderCog, Loader2,
  ArrowUp, ArrowDown, Flag as FlagIcon,
  LayoutGrid, List, Grid, Search, Sliders, GripVertical, ChevronDown, Image as ImageIcon,
  Dices, ArrowUpDown, Eye, Film, Youtube, Link2, Pause, Database, MapPin, Activity
} from 'lucide-react';
import { VideoFile, Album, AlbumScanStats, Flag, AlbumGroup, isYouTubeAlbum, YouTubeAlbum, YouTubeVideoItem, YouTubeWatchFilter } from '../types';
import { isPhoto, isSteamDashFragmentName, createPlayableMediaUrl, doesMediaMatchAlbumEntry, compileAlbumEntryMatcher, doesVideoMatchCompiledEntries, formatBytes, formatDuration, safeLocalStorage, safePrompt, safeConfirm, safeAlert, getMobileFiles, saveMobileFiles, getMediaRotations, setMediaRotation, ThumbnailPrioritization, generateConfigExportFilename, exportMediaDatabaseLines, importMediaDatabaseEntry, generateThumb, isThumbDecoderBusy } from '../utils';
import { ensurePictureModesPersisted } from '../videoAdjustments';
import { exportConfigTxtWithToast } from '../configExport';
import { useAppVersion } from '../config/version';
import { SystemDriveInfo, isTauriDesktop, scanPathMediaSummary, scanNativePaths, createNativeFileProxy } from '../platformFs';
import { deleteAlbumMediaCache } from '../albumMediaCache';
import {
  ALBUM_GPS_PROGRESS_EVENT,
  deleteAlbumGpsData,
  getActiveGpsScanAlbumId,
  getAlbumGpsSummary,
  startBackgroundGpsScanner,
  syncAlbumGpsTotal,
} from '../gpsIndexStore';
import {
  DEFAULT_ALBUM_SCRUB_MAX_STOPS,
  ALBUM_SCRUB_MAX_STOPS_EVENT,
  ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY,
  MAX_ALBUM_STRIP_THUMBS,
  AlbumScrubSample,
  appendAlbumPersistedThumb,
  applyAutoAdjustAlbumStops,
  deleteAlbumThumbRecord,
  downsampleChronologicalItems,
  flushAllPendingAlbumThumbWrites,
  getAlbumScrubAutoAdjust,
  getAlbumScrubMaxStops,
  getCachedAlbumThumbRecord,
  isAlbumThumbsComplete,
  loadAllAlbumThumbRecords,
  markAlbumThumbsComplete,
  setAlbumPersistedCover,
  setAlbumScrubSamples,
} from '../albumThumbStore';
import { loadAlbumMediaCache, rehydrateCachedVideos } from '../albumMediaCache';
import { useContextMenu } from '../context/ContextMenuContext';
import { normalizeContextPathForDisplay } from '../contextMenuTypes';
import { buildVideoFilesForYouTubeAlbum, classifyYouTubeSourceUrl, convertYouTubeItemToVideoFile } from '../youtube/youtubeStore';
import { fetchYouTubePlaylistOrChannel } from '../youtube/youtubeService';
import { addManualVideosToYouTubeAlbum, syncAllYouTubeSources, syncSingleYouTubeSource } from '../youtube/youtubeSync';
import { showAppToast } from '../toastUtils';
import { YouTubeSearchModal } from './youtube/YouTubeSearchModal';
import { YouTubeAlbumManagerModal } from './youtube/YouTubeAlbumManagerModal';
import { useLlmConnection } from '../aiGpsService';
import { AI_GPS_UPDATED_EVENT, getAiGpsCount } from '../aiGpsStore';
import { AiGpsReviewModal } from './AiGpsReviewModal';
import { AiGpsDashboardModal } from './AiGpsDashboardModal';
import { registerEngineVideos } from '../aiGpsEngine';

interface CachedAlbumCoreEntry {
  albumVids: VideoFile[];
  sortedVids: VideoFile[];
  anchorSamples: VideoFile[];
  durationTotal: number;
  sizeTotal: number;
  photoCount: number;
  videoCount: number;
  earliest: number | null;
  latest: number | null;
}

const albumCoreArrayCache = new WeakMap<VideoFile[], Map<string, CachedAlbumCoreEntry>>();
const SCRUB_ANCHOR_LIMIT = 300;

const ScrollingAlbumTitle: React.FC<{ text: string }> = ({ text }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLHeadingElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const el = textRef.current;
      if (!container || !el) return;
      const diff = Math.ceil(el.scrollWidth - container.clientWidth);
      setOverflowPx(diff > 3 ? diff : 0);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    if (containerRef.current) ro.observe(containerRef.current);
    if (textRef.current) ro.observe(textRef.current);
    return () => ro.disconnect();
  }, [text]);

  const durationSec = overflowPx > 0 ? Math.max(5.5, Math.min(18, overflowPx / 26 + 3.2)) : 0;

  return (
    <div
      ref={containerRef}
      className="min-w-0 max-w-full overflow-hidden flex-1"
      title={text}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <h4
        ref={textRef}
        className="text-sm sm:text-base font-bold text-white tracking-tight whitespace-nowrap inline-block will-change-transform"
        style={
          overflowPx > 0
            ? ({
                '--marquee-offset': `-${overflowPx + 8}px`,
                animation: `flagMarqueeBackAndForth ${durationSec.toFixed(2)}s ease-in-out infinite alternate`,
                animationPlayState: hovered ? 'paused' : 'running',
              } as React.CSSProperties)
            : undefined
        }
      >
        {text}
      </h4>
    </div>
  );
};

interface AlbumManagerProps {
  albums: Album[];
  setAlbums: (albums: Album[]) => void;
  videos: VideoFile[];
  flags?: Flag[];
  setFlags?: React.Dispatch<React.SetStateAction<Flag[]>>;
  albumVideosCache?: Record<string, VideoFile[]>;
  onPlayAlbum: (album: Album, startVideo?: VideoFile) => void;
  onOpenAlbumAtSample?: (album: Album, sample: AlbumScrubSample, offsetFraction?: number) => void;
  onOpenAlbum: (album: Album) => void;
  authorizedDrives?: string[];
  expiredDrives?: string[];
  onAuthorizeDrive?: (letter: string) => void | Promise<any>;
  isDesktopMode?: boolean;
  systemDrives?: SystemDriveInfo[];
  isScanningDrives?: boolean;
  onRescanDrives?: () => void;
  onSplitAlbumSubfolders: (albumId: string, name: string, directoriesText: string) => void;
  highlightDriveAuth?: boolean;
  onClearHighlightDriveAuth?: () => void;
  isMobileView?: boolean;
  showFlagManager?: boolean;
  onGoToFlag?: (flag: Flag) => void;
  isActive?: boolean;
  activeAlbumId?: string | null;
  onPlayYouTubeNow?: (video: VideoFile) => void;
  onOpenMapFilterForAlbum?: (album: Album) => void;
}

interface SwipeableMobileAlbumProps {
  album: Album;
  stats: { count: number; size: number } | undefined;
  onDelete: () => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>, albumId: string) => void;
  onPlayAlbum: () => void;
  onOpenAlbum: () => void;
}

const SwipeableMobileAlbum: React.FC<SwipeableMobileAlbumProps> = ({ album, stats, onDelete, onFileChange, onPlayAlbum, onOpenAlbum }) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [translateX, setTranslateX] = useState(0);
  const touchStartRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const fetchThumb = async () => {
      try {
        const files = await getMobileFiles(album.id);
        if (files && files.length > 0 && active) {
          // get a random file for thumbnail, or just the first image
          const pic = files.find(f => f.type.startsWith('image/')) || files[0];
          if (pic) {
            setThumbUrl(URL.createObjectURL(pic));
          }
        }
      } catch (e) { }
    };
    fetchThumb();
    return () => { active = false; if (thumbUrl) URL.revokeObjectURL(thumbUrl); };
  }, [album.id]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartRef.current = e.touches[0].clientX;
    isDraggingRef.current = true;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDraggingRef.current || touchStartRef.current === null) return;
    const diff = e.touches[0].clientX - touchStartRef.current;
    if (diff < 0) { // Only swipe left
      setTranslateX(Math.max(-80, diff));
    } else {
      setTranslateX(0);
    }
  };

  const handleTouchEnd = () => {
    isDraggingRef.current = false;
    if (translateX < -40) {
      setTranslateX(-80); // Snap open
    } else {
      setTranslateX(0); // Snap closed
    }
    touchStartRef.current = null;
  };

  return (
    <div className="relative w-full rounded-2xl overflow-hidden bg-red-600 border border-zinc-800">
      {/* Delete Background Button */}
      <div className="absolute inset-y-0 right-0 w-20 flex items-center justify-center">
        <button
          onClick={onDelete}
          className="w-full h-full flex flex-col items-center justify-center text-white"
        >
          <Trash2 className="w-5 h-5 mb-1" />
          <span className="text-[10px] font-bold uppercase">Delete</span>
        </button>
      </div>
      
      {/* Foreground Card */}
      <div 
        className="bg-zinc-900 w-full h-full flex p-3 items-center gap-4 transition-transform ease-out duration-200"
        style={{ transform: `translateX(${translateX}px)` }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="w-16 h-16 rounded-xl bg-zinc-800 border border-zinc-700 flex-shrink-0 overflow-hidden relative">
          {thumbUrl ? (
            <img src={thumbUrl} alt="thumbnail" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-zinc-600">
              <FolderClosed className="w-6 h-6" />
            </div>
          )}
        </div>
        
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-white truncate">{album.name}</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {stats ? `${stats.count} items • ${formatBytes(stats.size)}` : "Empty album"}
          </p>
          {stats && stats.count > 0 ? (
            <div className="flex items-center gap-2 mt-2">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayAlbum();
                }}
                className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold border border-emerald-500 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Play className="w-3 h-3 fill-current" />
                Play
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenAlbum();
                }}
                className="flex-1 py-1.5 rounded-lg bg-blue-600 text-white text-[10px] font-bold border border-blue-500 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Library className="w-3 h-3" />
                Player
              </button>
            </div>
          ) : (
            <button
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="mt-2 px-3 py-1.5 rounded-lg bg-emerald-950/40 text-emerald-300 text-[10px] font-bold border border-emerald-800/40 flex items-center gap-1.5 active:scale-95 w-max"
            >
              <Plus className="w-3 h-3" />
              Add Media
            </button>
          )}
          <input 
            type="file"
            multiple
            accept="video/*,image/*"
            ref={fileInputRef}
            className="hidden"
            onChange={(e) => onFileChange(e, album.id)}
          />
        </div>
      </div>
    </div>
  );
};

export default function AlbumManager({ 
  albums, 
  setAlbums, 
  videos, 
  albumVideosCache = {},
  onPlayAlbum,
  onOpenAlbumAtSample,
  onOpenAlbum,
  authorizedDrives = [],
  expiredDrives = [],
  onAuthorizeDrive,
  isDesktopMode = isTauriDesktop(),
  systemDrives = [],
  isScanningDrives = false,
  onRescanDrives,
  onSplitAlbumSubfolders,
  highlightDriveAuth = false,
  onClearHighlightDriveAuth,
  isMobileView = false,
  flags = [],
  setFlags,
  showFlagManager = false,
  onGoToFlag,
  isActive: isViewActive = true,
  activeAlbumId = null,
  onPlayYouTubeNow,
  onOpenMapFilterForAlbum,
}: AlbumManagerProps) {
  const surfaceWin = useSurfaceWindow();
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const { openContextMenu } = useContextMenu();
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumKind, setNewAlbumKind] = useState<'local' | 'youtube'>('local');
  const [albumCategoryTab, setAlbumCategoryTab] = useState<'all' | 'local' | 'youtube'>('all');
  const [showYouTubeSearch, setShowYouTubeSearch] = useState(false);
  const { isConnected: isLlmConnected } = useLlmConnection();
  const [aiSavedCount, setAiSavedCount] = useState<number>(() => getAiGpsCount());
  const [aiReviewOpen, setAiReviewOpen] = useState(false);
  const [aiReviewAutoRun, setAiReviewAutoRun] = useState(false);
  const [aiDashboardOpen, setAiDashboardOpen] = useState(false);

  useEffect(() => {
    const sync = () => setAiSavedCount(getAiGpsCount());
    sync();
    window.addEventListener(AI_GPS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AI_GPS_UPDATED_EVENT, sync);
  }, []);

  const aiGpsScopeVideos = useMemo(() => {
    const seen = new Set<string>();
    const out: VideoFile[] = [];
    const push = (v: VideoFile) => {
      if (!v || seen.has(v.id)) return;
      seen.add(v.id);
      out.push(v);
    };
    for (const v of videos) push(v);
    for (const list of Object.values(albumVideosCache)) {
      if (!Array.isArray(list)) continue;
      for (const v of list) push(v);
    }
    return out;
  }, [videos, albumVideosCache]);

  useEffect(() => {
    if (aiGpsScopeVideos.length > 0) {
      registerEngineVideos(aiGpsScopeVideos);
    }
  }, [aiGpsScopeVideos]);
  const [syncingAlbumIds, setSyncingAlbumIds] = useState<Record<string, boolean>>({});
  const [editingAlbumId, setEditingAlbumId] = useState<string | null>(null);
  const [editingInitialFocusPath, setEditingInitialFocusPath] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDirectoriesText, setEditDirectoriesText] = useState('');
  const [managingAlbumDirsId, setManagingAlbumDirsId] = useState<string | null>(null);
  const [managerDirsText, setManagerDirsText] = useState('');

  const [modalSize, setModalSize] = useState<{w?: number, h?: number}>(() => ({
    w: parseInt(safeLocalStorage.getItem('stitch_dvr_album_mgr_width') || '', 10) || undefined,
    h: parseInt(safeLocalStorage.getItem('stitch_dvr_album_mgr_height') || '', 10) || undefined
  }));
  const [isManualModalResize, setIsManualModalResize] = useState(() => 
    safeLocalStorage.getItem('stitch_dvr_album_mgr_manual') === 'true'
  );
  
  const [importData, setImportData] = useState<{
    parsedAlbums: Album[];
    hasSettings: boolean;
    parsedFlags?: Flag[];
    parsedSettings?: Record<string, string>;
    parsedRotations?: Record<string, number>;
    parsedMediaDbEntries?: string[];
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; startTime: number } | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // View selection mode (Detailed, List, Thumbnail) - v22.4d3
  const [albumViewMode, setAlbumViewMode] = useState<'detailed' | 'list' | 'thumbnail'>(() => {
    return (safeLocalStorage.getItem('stitch_album_view_mode') as any) || 'detailed';
  });

  useEffect(() => {
    safeLocalStorage.setItem('stitch_album_view_mode', albumViewMode);
  }, [albumViewMode]);

  // Persist & restore Album View scroll position per view mode so returning never jumps to top
  const scrollTopByModeRef = useRef<Record<string, number>>({});
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRestoreCancelRef = useRef<(() => void) | null>(null);
  const activeViewModeRef = useRef(albumViewMode);
  activeViewModeRef.current = albumViewMode;

  const getSavedScrollTop = useCallback((mode: string): number => {
    if (typeof scrollTopByModeRef.current[mode] === 'number') {
      return scrollTopByModeRef.current[mode];
    }
    const raw = safeLocalStorage.getItem(`stitch_album_view_scroll_top:${mode}`);
    const parsed = raw ? parseFloat(raw) : 0;
    const val = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    scrollTopByModeRef.current[mode] = val;
    return val;
  }, []);

  const persistScrollTop = useCallback((mode: string, top: number) => {
    const safeTop = Math.max(0, Math.round(top));
    scrollTopByModeRef.current[mode] = safeTop;
    safeLocalStorage.setItem(`stitch_album_view_scroll_top:${mode}`, String(safeTop));
  }, []);

  const handleAlbumScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    // A hidden view always reports the top
    if (!el || el.clientHeight === 0) return;
    const mode = activeViewModeRef.current;
    const top = Math.max(0, Math.round(el.scrollTop));
    scrollTopByModeRef.current[mode] = top;
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = setTimeout(() => {
      safeLocalStorage.setItem(`stitch_album_view_scroll_top:${mode}`, String(scrollTopByModeRef.current[mode] || 0));
      scrollSaveTimerRef.current = null;
    }, 120);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current) {
        clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = null;
      }
      if (scrollRestoreCancelRef.current) {
        scrollRestoreCancelRef.current();
        scrollRestoreCancelRef.current = null;
      }
      const el = scrollContainerRef.current;
      if (el && el.clientHeight > 0) {
        persistScrollTop(activeViewModeRef.current, el.scrollTop);
      }
    };
  }, [persistScrollTop]);

  // Real-time multi-word search with 1000ms debounce
  const [albumSearchInput, setAlbumSearchInput] = useState('');
  const [albumSearchQuery, setAlbumSearchQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setAlbumSearchQuery(albumSearchInput);
    }, 1000);
    return () => clearTimeout(timer);
  }, [albumSearchInput]);

  // List View specific options
  const [listShowFilmstrip, setListShowFilmstrip] = useState<boolean>(() => {
    return safeLocalStorage.getItem('stitch_list_show_filmstrip') === 'true';
  });
  useEffect(() => {
    safeLocalStorage.setItem('stitch_list_show_filmstrip', String(listShowFilmstrip));
  }, [listShowFilmstrip]);

  const [listFilmstripHeight, setListFilmstripHeight] = useState<number>(() => {
    return parseInt(safeLocalStorage.getItem('stitch_list_filmstrip_height') || '56', 10) || 56;
  });
  useEffect(() => {
    safeLocalStorage.setItem('stitch_list_filmstrip_height', String(listFilmstripHeight));
  }, [listFilmstripHeight]);

  const [listSortKey, setListSortKey] = useState<'name' | 'created' | 'modified' | 'earliest' | 'latest' | 'size' | 'photos' | 'videos'>('name');
  const [listSortDir, setListSortDir] = useState<'asc' | 'desc'>('asc');

  // Thumbnail View specific options
  const [thumbCardSize, setThumbCardSize] = useState<number>(() => {
    return parseInt(safeLocalStorage.getItem('stitch_thumb_card_size') || '210', 10) || 210;
  });
  useEffect(() => {
    safeLocalStorage.setItem('stitch_thumb_card_size', String(thumbCardSize));
  }, [thumbCardSize]);

  const [thumbCardPadding, setThumbCardPadding] = useState<number>(() => {
    return parseInt(safeLocalStorage.getItem('stitch_thumb_card_padding') || '14', 10) || 14;
  });
  useEffect(() => {
    safeLocalStorage.setItem('stitch_thumb_card_padding', String(thumbCardPadding));
  }, [thumbCardPadding]);

  const [thumbAutoSort, setThumbAutoSort] = useState<boolean>(() => {
    return safeLocalStorage.getItem('stitch_thumb_auto_sort') !== 'false';
  });
  useEffect(() => {
    safeLocalStorage.setItem('stitch_thumb_auto_sort', String(thumbAutoSort));
  }, [thumbAutoSort]);

  const [thumbSortKey, setThumbSortKey] = useState<'name' | 'created' | 'modified' | 'earliest' | 'latest' | 'size' | 'photos' | 'videos'>('name');
  const [thumbSortDir, setThumbSortDir] = useState<'asc' | 'desc'>('asc');

  // Custom Groups in Thumbnail View
  const [albumGroups, setAlbumGroups] = useState<AlbumGroup[]>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_album_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [{ id: 'group_default', name: 'Main Collection', order: 0 }];
  });

  const saveAlbumGroups = (groups: AlbumGroup[]) => {
    setAlbumGroups(groups);
    safeLocalStorage.setItem('stitch_album_groups', JSON.stringify(groups));
  };

  // Group drag and drop insertion indicator & state
  const [draggedGroupId, setDraggedGroupId] = useState<string | null>(null);
  const [draggedAlbumId, setDraggedAlbumId] = useState<string | null>(null);
  const [groupDropIndicator, setGroupDropIndicator] = useState<{ targetIndex: number; position: 'before' | 'after' } | null>(null);

  // 20 Candidate Random Thumbnail Generator state
  const [candidatePickerState, setCandidatePickerState] = useState<{
    album: Album;
    candidates: string[];
    loading: boolean;
  } | null>(null);

  // Cached generated album cover thumbnails (permanently persisted in IndexedDB)
  const [albumCoverCache, setAlbumCoverCache] = useState<Record<string, string>>({});
  // Memoized photo cover object URLs so render does not allocate new blob URLs repeatedly
  const photoCoverUrlCacheRef = useRef<Map<File, string>>(new Map());
  useEffect(() => {
    const cacheMap = photoCoverUrlCacheRef.current;
    return () => {
      cacheMap.forEach((url) => {
        try {
          if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        } catch (e) {}
      });
      cacheMap.clear();
    };
  }, []);
  // Persistent background filmstrip sprinkled thumbnails (albumId -> array of dataURL/URL thumbs)
  const [filmstripCache, setFilmstripCache] = useState<Record<string, string[]>>({});
  // Persistent per-video thumbnails (albumId -> { videoId: thumbUrl }) for timeline scrubber rendering
  const [albumVideoThumbCache, setAlbumVideoThumbCache] = useState<Record<string, Record<string, string>>>({});
  // Persistent downsampled chronological scrub index (default 300 stops per album, configurable in Settings) so all albums scrub fast even at 1M+ files
  const [albumScrubMaxStops, setAlbumScrubMaxStopsState] = useState<number>(() => getAlbumScrubMaxStops());
  const [albumScrubIndexCache, setAlbumScrubIndexCache] = useState<
    Record<string, { samples: AlbumScrubSample[]; totalCount: number }>
  >({});
  const albumScrubIndexCacheRef = useRef(albumScrubIndexCache);
  albumScrubIndexCacheRef.current = albumScrubIndexCache;
  const syncedScrubSigRef = useRef<Map<string, string>>(new Map());
  const hoverThumbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverThumbFailedRef = useRef<Set<string>>(new Set());
  const scrubSlotFailCountRef = useRef<Map<string, number>>(new Map());
  const [scrubSlotFailTick, setScrubSlotFailTick] = useState(0);
  const [thumbsHydrated, setThumbsHydrated] = useState(false);

  const DEFAULT_SCRUB_STRIP_CELL_COUNT = 12;
  const DEFAULT_SCRUB_BAR_HEIGHT = 140;
  const MIN_SCRUB_BAR_HEIGHT = 72;
  const MAX_SCRUB_BAR_HEIGHT = 480;
  const MAX_SCRUB_SLOT_RETRIES = 2;

  const getAlbumThumbCount = useCallback((album: Pick<Album, 'scrubThumbCount'> | undefined): number => {
    const raw = album?.scrubThumbCount;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) {
      return Math.floor(raw);
    }
    return DEFAULT_SCRUB_STRIP_CELL_COUNT;
  }, []);

  const getAlbumScrubBarHeight = useCallback((album: Pick<Album, 'scrubBarHeight'> | undefined): number => {
    const raw = album?.scrubBarHeight;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= MIN_SCRUB_BAR_HEIGHT) {
      return Math.min(MAX_SCRUB_BAR_HEIGHT, Math.round(raw));
    }
    return DEFAULT_SCRUB_BAR_HEIGHT;
  }, []);

  const getMissingVisibleScrubStops = useCallback(
    (
      albumId: string,
      samples: readonly AlbumScrubSample[] | undefined,
      videoThumbsMap: Record<string, string> | undefined,
      thumbCount: number = DEFAULT_SCRUB_STRIP_CELL_COUNT,
    ): AlbumScrubSample[] => {
      if (!samples || samples.length === 0) return [];
      const maxStops = getAlbumScrubMaxStops();
      if (maxStops === 0) return [];
      const capped = downsampleChronologicalItems<AlbumScrubSample>(samples, maxStops);
      const visible = downsampleChronologicalItems<AlbumScrubSample>(
        capped,
        Math.max(1, Math.floor(thumbCount)),
      );
      const missing: AlbumScrubSample[] = [];
      for (const s of visible) {
        if (s.youtubeVideoId) continue;
        if (videoThumbsMap?.[s.id] || s.thumbUrl) continue;
        const failKey = `${albumId}:${s.id}`;
        if ((scrubSlotFailCountRef.current.get(failKey) || 0) >= MAX_SCRUB_SLOT_RETRIES) continue;
        missing.push(s);
      }
      return missing;
    },
    [],
  );

  useEffect(() => {
    const syncMaxStops = () => {
      const next = getAlbumScrubMaxStops();
      setAlbumScrubMaxStopsState(next);
      setAlbumScrubIndexCache((prev) => {
        let changed = false;
        const entries = Object.entries(prev) as [
          string,
          { samples: AlbumScrubSample[]; totalCount: number }
        ][];
        const nextMap: Record<string, { samples: AlbumScrubSample[]; totalCount: number }> = { ...prev };
        for (const [id, entry] of entries) {
          if (next === 0 && entry.samples.length > 0) {
            nextMap[id] = { samples: [], totalCount: entry.totalCount };
            changed = true;
          } else if (next > 0 && entry.samples.length > next) {
            nextMap[id] = {
              samples: downsampleChronologicalItems<AlbumScrubSample>(entry.samples, next),
              totalCount: entry.totalCount,
            };
            changed = true;
          }
        }
        return changed ? nextMap : prev;
      });
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY) syncMaxStops();
    };
    window.addEventListener(ALBUM_SCRUB_MAX_STOPS_EVENT, syncMaxStops);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ALBUM_SCRUB_MAX_STOPS_EVENT, syncMaxStops);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Low-priority idle background album scanner & thumbnail populator state
  const [idleScanPaused, setIdleScanPaused] = useState<boolean>(() => {
    return safeLocalStorage.getItem('stitch_album_idle_scan_paused') === 'true';
  });
  const [idleScanStatus, setIdleScanStatus] = useState<{
    state: 'idle' | 'working' | 'paused_interaction' | 'paused_user' | 'done';
    tier?: 'loaded' | 'hover' | 'visible' | 'offscreen';
    albumId?: string;
    albumName?: string;
    action?: 'scan' | 'thumbs';
  }>({ state: 'idle' });
  const [hoveredAlbumIdUi, setHoveredAlbumIdUi] = useState<string | null>(null);
  const visibleAlbumIdsRef = useRef<Set<string>>(new Set());
  const hoveredAlbumIdRef = useRef<string | null>(null);
  const focusedFilmstripAlbumIdRef = useRef<string | null>(null);
  const hoverDwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeAlbumIdPropRef = useRef<string | null>(activeAlbumId);
  activeAlbumIdPropRef.current = activeAlbumId;
  const albumVideosCachePropRef = useRef(albumVideosCache);
  albumVideosCachePropRef.current = albumVideosCache;
  // Temporary RAM-only background cache of loaded VideoFile[] lists for idle thumbnailing (freed when done or if RAM < 1GB free)
  const bgLoadedAlbumVideosRef = useRef<Record<string, VideoFile[]>>({});
  const bgLoadedOrderRef = useRef<string[]>([]);
  const interactionPauseUntilRef = useRef<number>(0);
  const albumScanCooldownRef = useRef<Map<string, number>>(new Map());
  const albumThumbCooldownRef = useRef<Map<string, number>>(new Map());
  const albumScannedDirSigRef = useRef<Map<string, string>>(new Map());
  const currentSliceRef = useRef<{
    albumId: string;
    tier: 'loaded' | 'hover' | 'visible' | 'offscreen';
    startedAt: number;
    budgetMs: number;
  } | null>(null);

  useEffect(() => {
    safeLocalStorage.setItem('stitch_album_idle_scan_paused', idleScanPaused ? 'true' : 'false');
  }, [idleScanPaused]);

  const albumsIdSignature = useMemo(() => albums.map((a) => a.id).join('|'), [albums]);

  // Hydrate persisted album thumbnails from IndexedDB immediately on mount / album list changes
  useEffect(() => {
    if (isMobileView || albums.length === 0) {
      setThumbsHydrated(true);
      return;
    }
    let cancelled = false;
    const ids = albums.map((a) => a.id);
    loadAllAlbumThumbRecords(ids)
      .then((records) => {
        if (cancelled) return;
        const nextCovers: Record<string, string> = {};
        const nextStrips: Record<string, string[]> = {};
        const nextVideoThumbs: Record<string, Record<string, string>> = {};
        const nextScrubIndexes: Record<string, { samples: AlbumScrubSample[]; totalCount: number }> = {};
        for (const [id, rec] of Object.entries(records)) {
          if (rec.coverThumb) nextCovers[id] = rec.coverThumb;
          if (rec.stripThumbs.length > 0) nextStrips[id] = rec.stripThumbs;
          if (Object.keys(rec.videoThumbs).length > 0) nextVideoThumbs[id] = rec.videoThumbs;
          if (rec.scrubSamples && rec.scrubSamples.length > 0) {
            nextScrubIndexes[id] = {
              samples: rec.scrubSamples,
              totalCount: rec.scrubTotalCount || rec.scrubSamples.length,
            };
          }
        }
        if (Object.keys(nextCovers).length > 0) {
          setAlbumCoverCache((prev) => ({ ...nextCovers, ...prev }));
        }
        if (Object.keys(nextStrips).length > 0) {
          setFilmstripCache((prev) => {
            const merged = { ...prev };
            for (const [id, arr] of Object.entries(nextStrips)) {
              if (!merged[id] || arr.length > merged[id].length) merged[id] = arr;
            }
            return merged;
          });
        }
        if (Object.keys(nextVideoThumbs).length > 0) {
          setAlbumVideoThumbCache((prev) => {
            const merged = { ...prev };
            for (const [id, map] of Object.entries(nextVideoThumbs)) {
              merged[id] = { ...map, ...(merged[id] || {}) };
            }
            return merged;
          });
        }
        if (Object.keys(nextScrubIndexes).length > 0) {
          setAlbumScrubIndexCache((prev) => {
            const merged = { ...prev };
            for (const [id, idx] of Object.entries(nextScrubIndexes)) {
              if (!merged[id] || idx.samples.length > merged[id].samples.length) {
                merged[id] = idx;
              }
            }
            return merged;
          });
        }
      })
      .finally(() => {
        if (!cancelled) setThumbsHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isMobileView, albumsIdSignature]);

  // Flush any debounced IndexedDB thumbnail writes when hiding tab or unmounting
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushAllPendingAlbumThumbWrites();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void flushAllPendingAlbumThumbWrites();
    };
  }, []);

  // Editing inline group title state
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupNameText, setEditingGroupNameText] = useState('');

  // Hold-to-repeat reordering state & refs (v22.4d3 - progressive acceleration with mouse button persistence)
  const [holdState, setHoldState] = useState<{
    albumId: string;
    direction: 'up' | 'down';
    progress: number;
    stepCount: number;
  } | null>(null);
  const [recentlyPassedId, setRecentlyPassedId] = useState<string | null>(null);
  const recentlyPassedTimeoutRef = useRef<any>(null);

  const albumCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const isHoldingRef = useRef<boolean>(false);
  const holdAnimFrameRef = useRef<any>(null);
  const activeHoldInfoRef = useRef<{
    albumId: string;
    direction: 'up' | 'down';
    lastStepTime: number;
    stepCount: number;
  } | null>(null);

  const albumsRef = useRef(albums);
  albumsRef.current = albums;

  const stopHold = () => {
    isHoldingRef.current = false;
    activeHoldInfoRef.current = null;
    if (holdAnimFrameRef.current) {
      cancelAnimationFrame(holdAnimFrameRef.current);
      holdAnimFrameRef.current = null;
    }
    setHoldState(null);
  };

  useEffect(() => {
    const handleGlobalRelease = (e: MouseEvent | PointerEvent) => {
      if (e.buttons === 0 || e.button === 0) {
        stopHold();
      }
    };
    const handleGlobalBlur = () => {
      stopHold();
    };

    window.addEventListener('pointerup', handleGlobalRelease, true);
    window.addEventListener('mouseup', handleGlobalRelease, true);
    window.addEventListener('pointercancel', handleGlobalRelease, true);
    window.addEventListener('blur', handleGlobalBlur);

    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease, true);
      window.removeEventListener('mouseup', handleGlobalRelease, true);
      window.removeEventListener('pointercancel', handleGlobalRelease, true);
      window.removeEventListener('blur', handleGlobalBlur);
      stopHold();
    };
  }, []);

  const centerActiveCard = (albumId: string) => {
    const container = scrollContainerRef.current;
    const targetEl = albumCardRefs.current[albumId];
    if (container && targetEl) {
      const containerHeight = container.clientHeight;
      const targetHeight = targetEl.offsetHeight || 220;
      const targetTop = targetEl.offsetTop;
      const desiredScrollTop = Math.max(0, targetTop - (containerHeight / 2) + (targetHeight / 2));
      container.scrollTo({
        top: desiredScrollTop,
        behavior: 'smooth'
      });
    } else if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }
  };

  const moveAlbumStep = (albumId: string, direction: 'up' | 'down'): boolean => {
    const currentList = albumsRef.current;
    const idx = currentList.findIndex((a) => a.id === albumId);
    if (idx === -1) return false;

    if (direction === 'up') {
      if (idx > 0) {
        const passedItem = currentList[idx - 1];
        const next = [...currentList];
        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
        setAlbums(next);

        if (recentlyPassedTimeoutRef.current) clearTimeout(recentlyPassedTimeoutRef.current);
        setRecentlyPassedId(passedItem.id);
        recentlyPassedTimeoutRef.current = setTimeout(() => {
          setRecentlyPassedId(null);
        }, 450);

        centerActiveCard(albumId);
        setTimeout(() => {
          centerActiveCard(albumId);
        }, 15);
        return true;
      }
      return false;
    } else {
      if (idx < currentList.length - 1) {
        const passedItem = currentList[idx + 1];
        const next = [...currentList];
        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
        setAlbums(next);

        if (recentlyPassedTimeoutRef.current) clearTimeout(recentlyPassedTimeoutRef.current);
        setRecentlyPassedId(passedItem.id);
        recentlyPassedTimeoutRef.current = setTimeout(() => {
          setRecentlyPassedId(null);
        }, 450);

        centerActiveCard(albumId);
        setTimeout(() => {
          centerActiveCard(albumId);
        }, 15);
        return true;
      }
      return false;
    }
  };

  const startHold = (e: React.PointerEvent | React.MouseEvent, albumId: string, direction: 'up' | 'down') => {
    if ('button' in e && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    stopHold();

    const currentList = albumsRef.current;
    const idx = currentList.findIndex((a) => a.id === albumId);
    if (idx === -1) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === currentList.length - 1) return;

    // Perform immediate 1-step move on click
    const moved = moveAlbumStep(albumId, direction);
    if (!moved) return;

    isHoldingRef.current = true;
    const startTime = performance.now();
    activeHoldInfoRef.current = {
      albumId,
      direction,
      lastStepTime: startTime,
      stepCount: 1,
    };

    setHoldState({ albumId, direction, progress: 0, stepCount: 1 });

    const getStepDuration = (totalHoldTime: number): number => {
      if (totalHoldTime >= 3000) return 300; // >= 3000ms: 300ms per step
      if (totalHoldTime >= 1600) return 500; // >= 1600ms: 500ms per step
      return 750;                            // < 1600ms: 750ms per step
    };

    const loop = (now: number) => {
      if (!isHoldingRef.current || !activeHoldInfoRef.current) return;

      const { albumId: targetId, direction: targetDir, lastStepTime, stepCount } = activeHoldInfoRef.current;
      const totalHoldTime = now - startTime;
      const stepDuration = getStepDuration(totalHoldTime);

      const elapsedSinceLastStep = now - lastStepTime;
      const progress = Math.min(1, elapsedSinceLastStep / stepDuration);

      if (elapsedSinceLastStep >= stepDuration) {
        // Step time reached! Execute the next move
        const didMove = moveAlbumStep(targetId, targetDir);
        if (didMove) {
          activeHoldInfoRef.current.lastStepTime = now;
          activeHoldInfoRef.current.stepCount = stepCount + 1;
          setHoldState({
            albumId: targetId,
            direction: targetDir,
            progress: 0,
            stepCount: stepCount + 1,
          });
          holdAnimFrameRef.current = requestAnimationFrame(loop);
        } else {
          // Reached boundary, stop repeating further
          setHoldState({
            albumId: targetId,
            direction: targetDir,
            progress: 1,
            stepCount,
          });
        }
      } else {
        setHoldState({
          albumId: targetId,
          direction: targetDir,
          progress,
          stepCount,
        });
        holdAnimFrameRef.current = requestAnimationFrame(loop);
      }
    };

    holdAnimFrameRef.current = requestAnimationFrame(loop);
  };

  // Auto-resize logic based on content length/lines
  useEffect(() => {
    if (!isManualModalResize && managingAlbumDirsId && modalRef.current && textareaRef.current) {
        // Find longest line
        const lines = managerDirsText.split('\n');
        const maxLen = Math.max(...lines.map(l => l.length), 40);
        const lineCount = Math.max(lines.length, 5);

        // Approximate widths & heights
        const targetW = Math.min(surfaceWin.innerWidth * 0.95, Math.max(860, maxLen * 9 + 100));
        const targetH = Math.min(surfaceWin.innerHeight * 0.95, Math.max(680, lineCount * 22 + 400));
        
        setModalSize({ w: targetW, h: targetH });
    }
  }, [managerDirsText, isManualModalResize, managingAlbumDirsId]);

  useEffect(() => {
    if (modalSize.w) safeLocalStorage.setItem('stitch_dvr_album_mgr_width', modalSize.w.toString());
    else safeLocalStorage.removeItem('stitch_dvr_album_mgr_width');
    
    if (modalSize.h) safeLocalStorage.setItem('stitch_dvr_album_mgr_height', modalSize.h.toString());
    else safeLocalStorage.removeItem('stitch_dvr_album_mgr_height');
    
    safeLocalStorage.setItem('stitch_dvr_album_mgr_manual', isManualModalResize.toString());
  }, [modalSize, isManualModalResize]);

  useEffect(() => {
    if (managingAlbumDirsId) {
      const alb = albums.find(a => a.id === managingAlbumDirsId);
      if (alb) {
        setManagerDirsText(alb.directories.join('\n'));
      }
    } else {
      setManagerDirsText('');
    }
  }, [managingAlbumDirsId, albums]);
  
  // Scrubber hover state tracker
  const [hoveredAlbumId, setHoveredAlbumId] = useState<string | null>(null);
  const [scrubPercent, setScrubPercent] = useState<number>(0);
  const [hoverPosition, setHoverPosition] = useState<{ x: number; y: number } | null>(null);
  const [hoverValueRef, setHoverValueRef] = useState<VideoFile | null>(null);
  const [hoverSampleMeta, setHoverSampleMeta] = useState<{
    albumId: string;
    sample: AlbumScrubSample;
    index: number;
    total: number;
    intraFraction: number;
    liveFile?: File | null;
  } | null>(null);

  // Per-album scrub bar top-edge vertical resize state (transient while dragging, persisted on pointerup)
  const [resizingScrubBar, setResizingScrubBar] = useState<{ albumId: string; height: number } | null>(null);
  const scrubResizeRef = useRef<{
    albumId: string;
    startY: number;
    startHeight: number;
    currentHeight: number;
  } | null>(null);
  const suppressScrubClickRef = useRef<number>(0);

  const handleStartScrubResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, album: Album) => {
      e.preventDefault();
      e.stopPropagation();
      const barEl = e.currentTarget.parentElement;
      const measuredHeight = barEl ? Math.round(barEl.getBoundingClientRect().height) : getAlbumScrubBarHeight(album);
      const startHeight = Math.min(MAX_SCRUB_BAR_HEIGHT, Math.max(MIN_SCRUB_BAR_HEIGHT, measuredHeight || DEFAULT_SCRUB_BAR_HEIGHT));
      scrubResizeRef.current = {
        albumId: album.id,
        startY: e.clientY,
        startHeight,
        currentHeight: startHeight,
      };
      setResizingScrubBar({ albumId: album.id, height: startHeight });

      const onMove = (ev: PointerEvent) => {
        const st = scrubResizeRef.current;
        if (!st) return;
        // Gripping the top edge: dragging UP increases height, dragging DOWN decreases height
        const deltaY = st.startY - ev.clientY;
        const nextHeight = Math.min(
          MAX_SCRUB_BAR_HEIGHT,
          Math.max(MIN_SCRUB_BAR_HEIGHT, Math.round(st.startHeight + deltaY)),
        );
        if (nextHeight !== st.currentHeight) {
          st.currentHeight = nextHeight;
          setResizingScrubBar({ albumId: st.albumId, height: nextHeight });
        }
      };

      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        const st = scrubResizeRef.current;
        scrubResizeRef.current = null;
        setResizingScrubBar(null);
        suppressScrubClickRef.current = Date.now();
        if (st && st.currentHeight !== st.startHeight) {
          const finalHeight = st.currentHeight;
          setAlbums(
            albumsRef.current.map((a) =>
              a.id === st.albumId ? { ...a, scrubBarHeight: finalHeight } : a,
            ),
          );
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    },
    [getAlbumScrubBarHeight, setAlbums],
  );

  const handleResetScrubHeight = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, albumId: string) => {
      e.preventDefault();
      e.stopPropagation();
      suppressScrubClickRef.current = Date.now();
      setAlbums(
        albumsRef.current.map((a) =>
          a.id === albumId ? { ...a, scrubBarHeight: undefined } : a,
        ),
      );
    },
    [setAlbums],
  );

  const importFileRef = useRef<HTMLInputElement>(null);
  const mobileFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [mobileStats, setMobileStats] = useState<Record<string, {count: number, size: number}>>({});

  useEffect(() => {
    if (isMobileView) {
      const loadMobileStats = async () => {
        const stats: Record<string, {count: number, size: number}> = {};
        for (const album of albums) {
          try {
            const files = await getMobileFiles(album.id);
            if (files && files.length > 0) {
              const size = files.reduce((acc, f) => acc + f.size, 0);
              stats[album.id] = { count: files.length, size };
            }
          } catch (e) {
            console.error(e);
          }
        }
        setMobileStats(stats);
      };
      loadMobileStats();
    }
  }, [isMobileView, albums]);

  const handleMobileFileChange = async (e: React.ChangeEvent<HTMLInputElement>, albumId: string) => {
    if (!e.target.files) return;
    const newFiles = Array.from(e.target.files) as File[];
    if (newFiles.length === 0) return;
    
    try {
      const existing = await getMobileFiles(albumId);
      
      setUploadProgress({ current: 0, total: newFiles.length, startTime: Date.now() });
      
      const combined = [...existing];
      const startTime = Date.now();
      
      // Process files in small chunks to update progress UI smoothly
      const chunkSize = Math.max(1, Math.ceil(newFiles.length / 100));
      for (let i = 0; i < newFiles.length; i++) {
         combined.push(newFiles[i]);
         if (i % chunkSize === 0 || i === newFiles.length - 1) {
             setUploadProgress({ current: i + 1, total: newFiles.length, startTime });
             await new Promise(r => setTimeout(r, 1)); // yield to event loop
         }
      }
      
      setUploadProgress({ current: newFiles.length, total: newFiles.length, startTime });
      await new Promise(r => setTimeout(r, 50)); // let UI render 100%

      await saveMobileFiles(albumId, combined);
      
      const size = combined.reduce((acc, f) => acc + f.size, 0);
      setMobileStats(prev => ({
        ...prev,
        [albumId]: { count: combined.length, size }
      }));
      setUploadProgress(null);
      safeAlert(`Added ${newFiles.length} files to album.`);
    } catch (error: any) {
      setUploadProgress(null);
      safeAlert(`Error saving files: ${error.message}`);
    }
  };

  // Helper matching function (memoized, avoids rescanning unrelated albums against active album's videos array)
  const getAlbumVideos = useCallback((album: Album): VideoFile[] => {
    if (isYouTubeAlbum(album)) {
      return buildVideoFilesForYouTubeAlbum(album);
    }
    if (isMobileView || (album.directories.length === 0 && !album.isMapCollection)) {
      return [];
    }

    const cachedList = albumVideosCache[album.id];
    const hasCachedForAlbum = Boolean(cachedList && cachedList.length > 0);
    // Only fall back to scanning App's active `videos` array if this IS the active album (or no active album is loaded)
    if (!hasCachedForAlbum && activeAlbumId && activeAlbumId !== album.id) {
      return [];
    }
    const sourceVideos = hasCachedForAlbum ? cachedList! : videos;
    if (sourceVideos.length === 0) {
      return [];
    }

    const albumIncludePhotos = album.includePhotos !== undefined ? album.includePhotos : false;
    const albumIncludeVideos = album.includeVideos !== undefined ? album.includeVideos : true;
    const entries = album.directories.map((d) => d.trim()).filter(Boolean);
    if (entries.length === 0) {
      if (album.isMapCollection && (hasCachedForAlbum || activeAlbumId === album.id)) {
        if (albumIncludePhotos && albumIncludeVideos) return sourceVideos;
        return sourceVideos.filter((v) => (isPhoto(v.file) ? albumIncludePhotos : albumIncludeVideos));
      }
      return [];
    }

    if (hasCachedForAlbum) {
      // Cached list already belongs strictly to this album; only filter media type if needed
      if (albumIncludePhotos && albumIncludeVideos) return sourceVideos;
      return sourceVideos.filter((v) => {
        const isPic = isPhoto(v.file);
        return isPic ? albumIncludePhotos : albumIncludeVideos;
      });
    }

    const matcher = compileAlbumEntryMatcher(entries);
    return sourceVideos.filter((v) => {
      const isPic = isPhoto(v.file);
      if (isPic && !albumIncludePhotos) return false;
      if (!isPic && !albumIncludeVideos) return false;
      return doesVideoMatchCompiledEntries(v, matcher);
    });
  }, [isMobileView, albumVideosCache, videos, activeAlbumId]);

  // Real-time multi-word search (matches ANY word)
  const searchTerms = useMemo(() => {
    return albumSearchQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
  }, [albumSearchQuery]);

  const isAlbumMatchSearch = useCallback((album: Album) => {
    if (searchTerms.length === 0) return true;
    const name = (album.name || '').toLowerCase();
    if (isYouTubeAlbum(album)) {
      const ytText = [
        ...(album.linkedSources || []).map((s) => `${s.label} ${s.url}`),
        ...(album.videos || []).slice(0, 60).map((v) => `${v.title} ${v.channelName}`),
      ]
        .join(' ')
        .toLowerCase();
      return searchTerms.some((term) => name.includes(term) || ytText.includes(term));
    }
    const dirs = (album.directories || []).join(' ').toLowerCase();
    return searchTerms.some(term => name.includes(term) || dirs.includes(term));
  }, [searchTerms]);

  const filteredAlbums = useMemo(() => {
    return albums.filter((album) => {
      if (albumCategoryTab === 'local' && isYouTubeAlbum(album)) return false;
      if (albumCategoryTab === 'youtube' && !isYouTubeAlbum(album)) return false;
      return isAlbumMatchSearch(album);
    });
  }, [albums, albumCategoryTab, isAlbumMatchSearch]);

  const videoFileToScrubSample = useCallback((
    v: VideoFile,
    existingThumbs?: Record<string, string>
  ): AlbumScrubSample => {
    const isPic = !v.isYouTube && isPhoto(v.file as unknown as File);
    const absPath =
      v.absolutePath ||
      (v.file && typeof (v.file as unknown as { path?: string }).path === 'string'
        ? (v.file as unknown as { path?: string }).path
        : undefined);
    return {
      id: v.id,
      name: v.name,
      startTime: Number.isFinite(v.startTime) ? v.startTime : 0,
      duration: Number.isFinite(v.duration) ? v.duration : isPic ? 3 : 0,
      size: Number.isFinite(v.size) ? v.size : 0,
      isPhoto: isPic,
      relativePath: v.relativePath,
      absolutePath: absPath,
      thumbUrl: v.isYouTube ? v.youtubeThumbnailUrl : existingThumbs?.[v.id],
      youtubeVideoId: v.youtubeVideoId,
      youtubeChannel: v.youtubeChannel,
    };
  }, []);

  // Stage 1: Heavy album media metrics cached in WeakMap per VideoFile[] reference so thumbnail/scrub updates NEVER re-scan 330k items
  const albumCoreMetricsById = useMemo(() => {
    const coreMap: Record<string, CachedAlbumCoreEntry> = {};
    const anchorTarget = Math.max(SCRUB_ANCHOR_LIMIT, albumScrubMaxStops || 0);

    for (const album of albums) {
      if (isYouTubeAlbum(album)) {
        const ytVids = buildVideoFilesForYouTubeAlbum(album);
        const sortedVids = [...ytVids].sort((a, b) => a.startTime - b.startTime);
        let durationTotal = 0;
        let sizeTotal = 0;
        for (let i = 0; i < sortedVids.length; i++) {
          durationTotal += sortedVids[i].duration || 0;
          sizeTotal += sortedVids[i].size || 0;
        }
        coreMap[album.id] = {
          albumVids: ytVids,
          sortedVids,
          anchorSamples: downsampleChronologicalItems(sortedVids, anchorTarget),
          durationTotal,
          sizeTotal,
          photoCount: 0,
          videoCount: sortedVids.length,
          earliest: sortedVids.length > 0 ? sortedVids[0].startTime : null,
          latest: sortedVids.length > 0 ? sortedVids[sortedVids.length - 1].startTime : null,
        };
        continue;
      }

      if (isMobileView || (album.directories.length === 0 && !album.isMapCollection)) {
        coreMap[album.id] = {
          albumVids: [],
          sortedVids: [],
          anchorSamples: [],
          durationTotal: 0,
          sizeTotal: 0,
          photoCount: 0,
          videoCount: 0,
          earliest: null,
          latest: null,
        };
        continue;
      }

      const cachedList = albumVideosCache[album.id];
      const hasCached = Boolean(cachedList && cachedList.length > 0);
      if (!hasCached && activeAlbumId && activeAlbumId !== album.id) {
        coreMap[album.id] = {
          albumVids: [],
          sortedVids: [],
          anchorSamples: [],
          durationTotal: album.scanStats?.totalDurationSec || 0,
          sizeTotal: album.scanStats?.totalBytes || 0,
          photoCount: album.scanStats?.totalPhotos || 0,
          videoCount: album.scanStats?.totalVideos || 0,
          earliest: album.scanStats?.earliestTimestamp ?? null,
          latest: album.scanStats?.latestTimestamp ?? null,
        };
        continue;
      }

      const sourceArray = hasCached ? cachedList! : videos;
      if (sourceArray.length === 0) {
        coreMap[album.id] = {
          albumVids: [],
          sortedVids: [],
          anchorSamples: [],
          durationTotal: album.scanStats?.totalDurationSec || 0,
          sizeTotal: album.scanStats?.totalBytes || 0,
          photoCount: album.scanStats?.totalPhotos || 0,
          videoCount: album.scanStats?.totalVideos || 0,
          earliest: album.scanStats?.earliestTimestamp ?? null,
          latest: album.scanStats?.latestTimestamp ?? null,
        };
        continue;
      }

      const albumIncludePhotos = album.includePhotos !== undefined ? album.includePhotos : false;
      const albumIncludeVideos = album.includeVideos !== undefined ? album.includeVideos : true;
      const entriesKey = hasCached ? 'cached' : album.directories.map((d) => d.trim()).filter(Boolean).join('|');
      const cacheKey = `${album.id}::${albumIncludePhotos ? 1 : 0}${albumIncludeVideos ? 1 : 0}::${anchorTarget}::${entriesKey}`;

      let arrayBucket = albumCoreArrayCache.get(sourceArray);
      if (!arrayBucket) {
        arrayBucket = new Map();
        albumCoreArrayCache.set(sourceArray, arrayBucket);
      }
      const hit = arrayBucket.get(cacheKey);
      if (hit) {
        coreMap[album.id] = hit;
        continue;
      }

      let albumVids: VideoFile[];
      if (hasCached) {
        if (albumIncludePhotos && albumIncludeVideos) {
          albumVids = sourceArray;
        } else {
          albumVids = sourceArray.filter((v) => {
            const isPic = isPhoto(v.file);
            return isPic ? albumIncludePhotos : albumIncludeVideos;
          });
        }
      } else {
        const entries = album.directories.map((d) => d.trim()).filter(Boolean);
        if (entries.length === 0) {
          if (album.isMapCollection && activeAlbumId === album.id) {
            if (albumIncludePhotos && albumIncludeVideos) {
              albumVids = sourceArray;
            } else {
              albumVids = sourceArray.filter((v) => {
                const isPic = isPhoto(v.file);
                return isPic ? albumIncludePhotos : albumIncludeVideos;
              });
            }
          } else {
            albumVids = [];
          }
        } else {
          const matcher = compileAlbumEntryMatcher(entries);
          albumVids = sourceArray.filter((v) => {
            const isPic = isPhoto(v.file);
            if (isPic && !albumIncludePhotos) return false;
            if (!isPic && !albumIncludeVideos) return false;
            return doesVideoMatchCompiledEntries(v, matcher);
          });
        }
      }

      if (albumVids.length === 0) {
        const emptyCore: CachedAlbumCoreEntry = {
          albumVids: [],
          sortedVids: [],
          anchorSamples: [],
          durationTotal: 0,
          sizeTotal: 0,
          photoCount: 0,
          videoCount: 0,
          earliest: null,
          latest: null,
        };
        arrayBucket.set(cacheKey, emptyCore);
        coreMap[album.id] = emptyCore;
        continue;
      }

      let isSorted = true;
      let prevStart = -Infinity;
      let durationTotal = 0;
      let sizeTotal = 0;
      let photoCount = 0;
      for (let i = 0; i < albumVids.length; i++) {
        const v = albumVids[i];
        if (v.startTime < prevStart) isSorted = false;
        prevStart = v.startTime;
        durationTotal += v.duration || 0;
        sizeTotal += v.size || 0;
        if (isPhoto(v.file as unknown as File)) photoCount++;
      }

      const sortedVids = isSorted ? albumVids : [...albumVids].sort((a, b) => a.startTime - b.startTime);
      const computedCore: CachedAlbumCoreEntry = {
        albumVids,
        sortedVids,
        anchorSamples: downsampleChronologicalItems(sortedVids, anchorTarget),
        durationTotal,
        sizeTotal,
        photoCount,
        videoCount: sortedVids.length - photoCount,
        earliest: sortedVids[0].startTime,
        latest: sortedVids[sortedVids.length - 1].startTime,
      };
      arrayBucket.set(cacheKey, computedCore);
      coreMap[album.id] = computedCore;
    }

    return coreMap;
  }, [albums, isMobileView, albumVideosCache, videos, activeAlbumId, albumScrubMaxStops]);

  // Stage 2: Lightweight overlay combining cached core metrics with scrub samples & thumb overlays (O(<=300) per album)
  const albumMetricsById = useMemo(() => {
    const map: Record<string, {
      albumVids: VideoFile[];
      sortedVids: VideoFile[];
      scrubEntries: AlbumScrubSample[];
      sampledStripStops: AlbumScrubSample[];
      scrubTotalCount: number;
      scrubSource: 'live' | 'index' | 'none';
      durationTotal: number;
      sizeTotal: number;
      photoCount: number;
      videoCount: number;
      earliest: number | null;
      latest: number | null;
    }> = {};

    for (const album of albums) {
      const core = albumCoreMetricsById[album.id];
      const indexed = albumScrubIndexCache[album.id];
      const videoThumbsMap = albumVideoThumbCache[album.id];
      const albumThumbCount = getAlbumThumbCount(album);

      if (!core || core.sortedVids.length === 0) {
        const rawIndexedSamples: AlbumScrubSample[] = indexed?.samples || [];
        const scrubEntries: AlbumScrubSample[] =
          albumScrubMaxStops === 0
            ? []
            : downsampleChronologicalItems<AlbumScrubSample>(rawIndexedSamples, albumScrubMaxStops);
        const sampledStripStops = downsampleChronologicalItems<AlbumScrubSample>(scrubEntries, albumThumbCount);
        const scrubTotalCount = indexed?.totalCount || scrubEntries.length;
        const earliest = core?.earliest ?? (scrubEntries.length > 0 ? scrubEntries[0].startTime : null);
        const latest = core?.latest ?? (scrubEntries.length > 0 ? scrubEntries[scrubEntries.length - 1].startTime : null);
        map[album.id] = {
          albumVids: core?.albumVids || [],
          sortedVids: core?.sortedVids || [],
          scrubEntries,
          sampledStripStops,
          scrubTotalCount,
          scrubSource: scrubEntries.length > 0 ? 'index' : 'none',
          durationTotal: core?.durationTotal || 0,
          sizeTotal: core?.sizeTotal || 0,
          photoCount: core?.photoCount || 0,
          videoCount: core?.videoCount || 0,
          earliest,
          latest,
        };
        continue;
      }

      const downsampled = albumScrubMaxStops === 0
        ? []
        : downsampleChronologicalItems(core.anchorSamples, albumScrubMaxStops);
      const scrubEntries = downsampled.map((v) => videoFileToScrubSample(v, videoThumbsMap));
      const sampledStripStops = downsampleChronologicalItems<AlbumScrubSample>(scrubEntries, albumThumbCount);
      map[album.id] = {
        albumVids: core.albumVids,
        sortedVids: core.sortedVids,
        scrubEntries,
        sampledStripStops,
        scrubTotalCount: core.sortedVids.length,
        scrubSource: 'live',
        durationTotal: core.durationTotal,
        sizeTotal: core.sizeTotal,
        photoCount: core.photoCount,
        videoCount: core.videoCount,
        earliest: core.earliest,
        latest: core.latest,
      };
    }

    return map;
  }, [albums, albumCoreMetricsById, albumScrubIndexCache, albumVideoThumbCache, videoFileToScrubSample, albumScrubMaxStops, getAlbumThumbCount]);

  const thumbReadiness = useMemo(() => {
    void scrubSlotFailTick;
    let totalMissingCells = 0;
    const thumbReadyCount = albums.filter((a) => {
      if (isYouTubeAlbum(a)) {
        const ytCount = (a.videos || []).filter((v) => Boolean(v.thumbnailUrl)).length;
        if (ytCount === 0) return true;
        return (filmstripCache[a.id]?.length || 0) > 0 || Boolean(a.videos?.[0]?.thumbnailUrl);
      }
      if ((!a.directories || a.directories.length === 0) && !a.isMapCollection) return true;
      if (a.scanStats && a.scanStats.totalFiles === 0) return true;
      if ((filmstripCache[a.id]?.length || 0) === 0) return false;
      const idxSamples = albumMetricsById[a.id]?.scrubEntries || albumScrubIndexCache[a.id]?.samples;
      if (albumScrubMaxStops > 0 && (!idxSamples || idxSamples.length === 0)) {
        return false;
      }
      const missingCells = getMissingVisibleScrubStops(
        a.id,
        idxSamples,
        albumVideoThumbCache[a.id],
        getAlbumThumbCount(a),
      );
      if (missingCells.length > 0) {
        totalMissingCells += missingCells.length;
        return false;
      }
      return true;
    }).length;
    return { thumbReadyCount, totalMissingCells };
  }, [
    albums,
    albumMetricsById,
    albumScrubIndexCache,
    albumScrubMaxStops,
    albumVideoThumbCache,
    filmstripCache,
    getMissingVisibleScrubStops,
    getAlbumThumbCount,
    scrubSlotFailTick,
  ]);

  // Persist downsampled chronological scrub index whenever live/cached/YouTube album media is available
  useEffect(() => {
    if (isMobileView || !thumbsHydrated) return;
    const updates: Record<string, { samples: AlbumScrubSample[]; totalCount: number }> = {};
    const curIndexCache = albumScrubIndexCacheRef.current;
    for (const album of albums) {
      const m = albumMetricsById[album.id];
      if (!m || m.scrubSource !== 'live') continue;
      if (m.scrubEntries.length === 0 && albumScrubMaxStops > 0) continue;
      const first = m.scrubEntries[0];
      const last = m.scrubEntries[m.scrubEntries.length - 1];
      const sig = `${albumScrubMaxStops}:${m.scrubTotalCount}:${first?.id || ''}:${last?.id || ''}:${first?.startTime || 0}:${last?.startTime || 0}`;
      const existingIdx = curIndexCache[album.id];
      if (
        syncedScrubSigRef.current.get(album.id) === sig &&
        existingIdx &&
        existingIdx.samples.length === m.scrubEntries.length &&
        existingIdx.totalCount === m.scrubTotalCount
      ) {
        continue;
      }
      syncedScrubSigRef.current.set(album.id, sig);
      const saved = setAlbumScrubSamples(album.id, m.scrubEntries, m.scrubTotalCount);
      updates[album.id] = {
        samples: saved.scrubSamples || [],
        totalCount: saved.scrubTotalCount || m.scrubTotalCount,
      };
    }
    if (Object.keys(updates).length > 0) {
      setAlbumScrubIndexCache((prev) => ({ ...prev, ...updates }));
    }
  }, [isMobileView, thumbsHydrated, albums, albumMetricsById, albumScrubMaxStops]);

  // Silent Auto-Adjust Album Stops: measure Album view load duration (mount/open -> hydrated & painted)
  // Target: ~750ms (600-900ms equilibrium, max 300 stops), adjusts silently without toast/alerts once per Album view load.
  const viewLoadStartMsRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const hasAutoAdjustedThisLoadRef = useRef<boolean>(false);
  const prevIsActiveForLoadRef = useRef<boolean>(isViewActive);

  useEffect(() => {
    const activeNow = isViewActive;
    if (activeNow && !prevIsActiveForLoadRef.current) {
      viewLoadStartMsRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
      // It was ready in the background: the time it takes to show says nothing about the number of stops
      hasAutoAdjustedThisLoadRef.current = true;
    } else if (!activeNow && prevIsActiveForLoadRef.current) {
      // Flush scroll position immediately when leaving Album View
      if (scrollSaveTimerRef.current) {
        clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = null;
      }
      // The view is hidden by now, so its own scroll position is gone
      const lastTop = scrollTopByModeRef.current[activeViewModeRef.current];
      if (lastTop !== undefined) persistScrollTop(activeViewModeRef.current, lastTop);
    }
    prevIsActiveForLoadRef.current = activeNow;
  }, [isViewActive, persistScrollTop]);

  // Restore saved scroll location whenever Album View mounts, becomes active again, or switches view mode
  useEffect(() => {
    if (!isViewActive) return;
    if (scrollRestoreCancelRef.current) {
      scrollRestoreCancelRef.current();
      scrollRestoreCancelRef.current = null;
    }
    const targetTop = getSavedScrollTop(albumViewMode);
    if (targetTop <= 0) return;

    const el = scrollContainerRef.current;
    if (!el) return;

    let cancelled = false;
    let rafId = 0;
    let attempts = 0;
    const maxAttempts = 40; // ~650ms-1.2s retry window while cached thumbs/cards settle height

    const abortOnUserInput = () => {
      cancelled = true;
      cleanupListeners();
    };

    const cleanupListeners = () => {
      el.removeEventListener('wheel', abortOnUserInput);
      el.removeEventListener('touchstart', abortOnUserInput);
      el.removeEventListener('pointerdown', abortOnUserInput);
    };

    el.addEventListener('wheel', abortOnUserInput, { passive: true, once: true });
    el.addEventListener('touchstart', abortOnUserInput, { passive: true, once: true });
    el.addEventListener('pointerdown', abortOnUserInput, { passive: true, once: true });

    const tryRestore = () => {
      if (cancelled) return;
      const container = scrollContainerRef.current;
      if (!container) return;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      if (maxScroll >= targetTop - 2) {
        container.scrollTop = targetTop;
        cleanupListeners();
        return;
      }
      if (maxScroll > 0) {
        container.scrollTop = maxScroll;
      }
      attempts += 1;
      if (attempts < maxAttempts) {
        rafId = requestAnimationFrame(tryRestore);
      } else {
        cleanupListeners();
      }
    };

    rafId = requestAnimationFrame(() => {
      if (!cancelled) rafId = requestAnimationFrame(tryRestore);
    });

    const cancelAll = () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      cleanupListeners();
    };
    scrollRestoreCancelRef.current = cancelAll;

    return cancelAll;
  }, [isViewActive, albumViewMode, getSavedScrollTop]);

  useEffect(() => {
    if (isMobileView || !isViewActive || !thumbsHydrated || hasAutoAdjustedThisLoadRef.current) {
      return;
    }
    if (!getAlbumScrubAutoAdjust()) {
      hasAutoAdjustedThisLoadRef.current = true;
      return;
    }

    let raf1 = 0;
    let raf2 = 0;
    let cancelled = false;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled || hasAutoAdjustedThisLoadRef.current) return;
        hasAutoAdjustedThisLoadRef.current = true;
        const loadTimeMs = Math.max(1, performance.now() - viewLoadStartMsRef.current);

        let maxAlbumItems = 0;
        let allNonEmptyAlbumsCounted = albums.length > 0;
        for (const album of albums) {
          const m = albumMetricsById[album.id];
          const liveOrIndexedTotal = m ? Math.max(m.scrubTotalCount, m.sortedVids.length) : 0;
          const scannedTotal = album.scanStats?.totalFiles ?? 0;
          const ytTotal = isYouTubeAlbum(album) ? (album.videos?.length ?? 0) : 0;
          const knownCount = Math.max(liveOrIndexedTotal, scannedTotal, ytTotal);
          if (knownCount > maxAlbumItems) maxAlbumItems = knownCount;
          const hasSources = isYouTubeAlbum(album)
            ? (album.videos?.length ?? 0) > 0 || (album.linkedSources?.length ?? 0) > 0
            : (album.directories?.length ?? 0) > 0;
          if (hasSources && knownCount === 0 && !album.scanStats?.lastScannedTimestamp) {
            allNonEmptyAlbumsCounted = false;
          }
        }
        if (albums.length === 0 || (maxAlbumItems === 0 && allNonEmptyAlbumsCounted)) {
          return;
        }
        const maxUsefulStops = allNonEmptyAlbumsCounted && maxAlbumItems > 0 ? maxAlbumItems : null;

        applyAutoAdjustAlbumStops(loadTimeMs, { maxUsefulStops });
      });
    });

    return () => {
      cancelled = true;
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [isMobileView, isViewActive, thumbsHydrated, albums, albumMetricsById]);

  // Real-time background GPS progress ticker (only re-render when Album Manager view is visible)
  const [gpsProgressTick, setGpsProgressTick] = useState(0);
  useEffect(() => {
    if (!isViewActive) return;
    const onGpsUpdate = () => setGpsProgressTick((t) => t + 1);
    window.addEventListener(ALBUM_GPS_PROGRESS_EVENT, onGpsUpdate);
    return () => window.removeEventListener(ALBUM_GPS_PROGRESS_EVENT, onGpsUpdate);
  }, [isViewActive]);

  // Library-wide totals (Albums, Videos, Photos) displayed beside "STITCH DVR ALBUM LIBRARY"
  const libraryTotals = useMemo(() => {
    let videosSum = 0;
    let photosSum = 0;
    for (const a of albums) {
      const m = albumMetricsById[a.id];
      if (isYouTubeAlbum(a)) {
        videosSum += a.videos?.length ?? a.scanStats?.totalVideos ?? m?.videoCount ?? 0;
      } else {
        const vCount =
          typeof a.scanStats?.totalVideos === 'number'
            ? a.scanStats.totalVideos
            : m?.videoCount ?? 0;
        const pCount =
          typeof a.scanStats?.totalPhotos === 'number'
            ? a.scanStats.totalPhotos
            : m?.photoCount ?? 0;
        videosSum += vCount;
        photosSum += pCount;
      }
    }
    return {
      albums: albums.length,
      videos: videosSum,
      photos: photosSum,
    };
  }, [albums, albumMetricsById]);

  // Kick off gentle background GPS processing across all local albums while in Album View
  useEffect(() => {
    // Hidden, it would hand the scan an outdated list of albums
    if (isMobileView || !isViewActive || !thumbsHydrated) return;
    for (const a of albums) {
      if (isYouTubeAlbum(a)) continue;
      const totalKnown =
        a.scanStats?.totalFiles ??
        albumMetricsById[a.id]?.sortedVids.length ??
        albumMetricsById[a.id]?.scrubTotalCount ??
        0;
      if (totalKnown > 0) {
        syncAlbumGpsTotal(a.id, totalKnown);
      }
    }
    const timer = setTimeout(() => {
      startBackgroundGpsScanner(
        () => albumsRef.current,
        (alb) => {
          const cached = albumVideosCachePropRef.current?.[alb.id];
          if (cached && cached.length > 0) return cached;
          const bg = bgLoadedAlbumVideosRef.current[alb.id];
          if (bg && bg.length > 0) return bg;
          return [];
        },
        {
          prioritizedAlbumIds: activeAlbumIdPropRef.current ? [activeAlbumIdPropRef.current] : [],
        },
      );
    }, 1200);
    return () => clearTimeout(timer);
  }, [isMobileView, isViewActive, thumbsHydrated, albums, albumMetricsById]);

  // Album metrics lookup helper
  const getAlbumMetrics = useCallback((album: Album) => {
    return albumMetricsById[album.id] || {
      albumVids: [],
      sortedVids: [],
      scrubEntries: [] as AlbumScrubSample[],
      sampledStripStops: [] as AlbumScrubSample[],
      scrubTotalCount: 0,
      scrubSource: 'none' as const,
      durationTotal: 0,
      sizeTotal: 0,
      photoCount: 0,
      videoCount: 0,
      earliest: null,
      latest: null,
    };
  }, [albumMetricsById]);

  // Sorting helper for List and Thumbnail views (O(1) metric lookup per comparison)
  const getSortedAlbumList = useCallback((list: Album[], sortKey: string, sortDir: 'asc' | 'desc') => {
    return [...list].sort((a, b) => {
      let diff = 0;
      const dataA = getAlbumMetrics(a);
      const dataB = getAlbumMetrics(b);
      switch (sortKey) {
        case 'name':
          diff = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
          break;
        case 'created':
          diff = (a.createdAt || 0) - (b.createdAt || 0);
          break;
        case 'modified':
          diff = (a.lastModified || 0) - (b.lastModified || 0);
          break;
        case 'earliest':
          diff = (dataA.earliest || 0) - (dataB.earliest || 0);
          break;
        case 'latest':
          diff = (dataA.latest || 0) - (dataB.latest || 0);
          break;
        case 'size':
          diff = dataA.sizeTotal - dataB.sizeTotal;
          break;
        case 'photos':
          diff = dataA.photoCount - dataB.photoCount;
          break;
        case 'videos':
          diff = dataA.videoCount - dataB.videoCount;
          break;
        default:
          diff = 0;
      }
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [getAlbumMetrics]);

  // Album single cover thumbnail (uses persisted cover -> localStorage -> YT -> IDB strip fallback)
  const getAlbumCoverUrl = useCallback((album: Album, sortedVids: VideoFile[]) => {
    if (album.customThumbnail) return album.customThumbnail;
    const stored = safeLocalStorage.getItem(`stitch_album_thumb_${album.id}`);
    if (stored) return stored;
    if (albumCoverCache[album.id]) return albumCoverCache[album.id];
    const stripFirst = filmstripCache[album.id]?.[0];
    if (stripFirst) return stripFirst;
    if (isYouTubeAlbum(album)) {
      const ytThumb = sortedVids[0]?.youtubeThumbnailUrl || album.videos?.[0]?.thumbnailUrl;
      if (ytThumb) return ytThumb;
    }

    const firstPhoto = sortedVids.find(v => isPhoto(v.file as unknown as File));
    if (firstPhoto?.file) {
      const f = firstPhoto.file as unknown as File;
      const existing = photoCoverUrlCacheRef.current.get(f);
      if (existing) return existing;
      try {
        const url = createPlayableMediaUrl(f);
        if (url) {
          photoCoverUrlCacheRef.current.set(f, url);
          return url;
        }
      } catch (e) {}
    }
    return null;
  }, [albumCoverCache, filmstripCache]);

  // 20 Candidate Random Thumbnail Generator
  const handleOpen20CandidatePicker = async (album: Album) => {
    setCandidatePickerState({ album, candidates: [], loading: true });
    await fetch20CandidatesForAlbum(album);
  };

  const fetch20CandidatesForAlbum = async (album: Album) => {
    const vids = getAlbumVideos(album);
    if (vids.length === 0) {
      setCandidatePickerState(prev => prev ? { ...prev, candidates: [], loading: false } : null);
      safeAlert("No media files found in this album to sample thumbnails.");
      return;
    }

    const candidateUrls: string[] = [];
    const maxAttempts = 35;
    for (let i = 0; i < maxAttempts && candidateUrls.length < 20; i++) {
      const randomVid = vids[Math.floor(Math.random() * vids.length)];
      if (!randomVid?.file) continue;
      try {
        if (isPhoto(randomVid.file as unknown as File)) {
          const url = createPlayableMediaUrl(randomVid.file as unknown as File);
          if (url) candidateUrls.push(url);
        } else {
          const dur = randomVid.duration || 3;
          const seek = dur > 1 ? Math.random() * Math.max(0.5, dur - 0.5) : 0.5;
          const thumb = await generateThumb(randomVid.file as unknown as File, 2, seek);
          if (thumb) {
            candidateUrls.push(thumb);
          }
        }
      } catch (e) {}
    }

    setCandidatePickerState(prev => prev ? { ...prev, candidates: candidateUrls, loading: false } : null);
  };

  const handleSelectCoverCandidate = (albumId: string, thumbData: string) => {
    setAlbums(albumsRef.current.map(a => a.id === albumId ? { ...a, customThumbnail: thumbData } : a));
    safeLocalStorage.setItem(`stitch_album_thumb_${albumId}`, thumbData);
    setAlbumPersistedCover(albumId, thumbData);
    setAlbumCoverCache(prev => ({ ...prev, [albumId]: thumbData }));
    setCandidatePickerState(null);
  };

  // Hover focus handlers: ONLY triggered by the filmstrip/scrubber portion of an album.
  // Dwelling on a new filmstrip for 5 seconds promotes it to active focus while keeping the last album cached in RAM.
  const handleAlbumHoverStart = useCallback((albumId: string) => {
    hoveredAlbumIdRef.current = albumId;
    if (hoverDwellTimerRef.current) {
      clearTimeout(hoverDwellTimerRef.current);
      hoverDwellTimerRef.current = null;
    }
    if (focusedFilmstripAlbumIdRef.current === albumId) {
      setHoveredAlbumIdUi(albumId);
      return;
    }
    hoverDwellTimerRef.current = setTimeout(() => {
      hoverDwellTimerRef.current = null;
      if (hoveredAlbumIdRef.current === albumId) {
        focusedFilmstripAlbumIdRef.current = albumId;
        setHoveredAlbumIdUi(albumId);
      }
    }, 5000);
  }, []);

  const handleAlbumHoverEnd = useCallback((albumId: string) => {
    if (hoveredAlbumIdRef.current === albumId) {
      hoveredAlbumIdRef.current = null;
    }
    if (hoverDwellTimerRef.current) {
      clearTimeout(hoverDwellTimerRef.current);
      hoverDwellTimerRef.current = null;
    }
    setHoveredAlbumIdUi((prev) => (prev === albumId ? null : prev));
  }, []);

  useEffect(() => {
    return () => {
      if (hoverDwellTimerRef.current) {
        clearTimeout(hoverDwellTimerRef.current);
        hoverDwellTimerRef.current = null;
      }
    };
  }, []);

  // Track user interactions (clicks, keys, wheel, input, drag) — explicitly NOT mousemove!
  useEffect(() => {
    if (!isViewActive || isMobileView) return;
    const markInteracting = () => {
      interactionPauseUntilRef.current = performance.now() + 1200;
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'click',
      'keydown',
      'input',
      'change',
      'wheel',
      'dragstart',
      'touchstart',
      'contextmenu',
    ];
    for (const ev of events) {
      window.addEventListener(ev, markInteracting, { capture: true, passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, markInteracting, { capture: true });
      }
    };
  }, [isViewActive, isMobileView]);

  // Observe which album cards/rows are currently visible inside the scroll container
  useEffect(() => {
    if (!isViewActive || isMobileView) return;
    const rootEl = scrollContainerRef.current;
    if (!rootEl || typeof IntersectionObserver === 'undefined') return;

    const visibleSet = visibleAlbumIdsRef.current;
    visibleSet.clear();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const albumId = (entry.target as HTMLElement).dataset.albumId;
          if (!albumId) continue;
          if (entry.isIntersecting && entry.intersectionRatio > 0) {
            visibleSet.add(albumId);
          } else {
            visibleSet.delete(albumId);
          }
        }
      },
      { root: rootEl, rootMargin: '80px 0px', threshold: 0.01 }
    );

    const els = Object.values(albumCardRefs.current) as Array<HTMLElement | null>;
    for (const el of els) {
      if (el) observer.observe(el);
    }

    return () => {
      observer.disconnect();
    };
  }, [isViewActive, isMobileView, albumViewMode, filteredAlbums]);

  // Keep latest callbacks/data in refs so the idle scheduler runs cleanly without restarting timers on every render
  const getAlbumVideosRef = useRef(getAlbumVideos);
  getAlbumVideosRef.current = getAlbumVideos;
  const videosRef = useRef(videos);
  videosRef.current = videos;
  const albumVideosCacheRef = useRef(albumVideosCache);
  albumVideosCacheRef.current = albumVideosCache;
  const filteredAlbumsRef = useRef(filteredAlbums);
  filteredAlbumsRef.current = filteredAlbums;
  const setAlbumsRef = useRef(setAlbums);
  setAlbumsRef.current = setAlbums;

  const isAnyAlbumModalBusy =
    Boolean(managingAlbumDirsId) ||
    Boolean(editingAlbumId) ||
    Boolean(candidatePickerState) ||
    showYouTubeSearch ||
    Boolean(importData) ||
    Boolean(uploadProgress) ||
    Object.values(syncingAlbumIds).some(Boolean);
  const isAnyAlbumModalBusyRef = useRef(isAnyAlbumModalBusy);
  isAnyAlbumModalBusyRef.current = isAnyAlbumModalBusy;
  const idleScanPausedRef = useRef(idleScanPaused);
  idleScanPausedRef.current = idleScanPaused;

  // Low-priority time-sliced idle Album Scanner & Random Persistent Thumbnail Populator
  // - Hover focus first (5s slice)
  // - Visible in-view albums next, randomized order (5s slice each)
  // - Out-of-view albums once visible are done, randomized order (10s slice each)
  // - Always scans photo counts even when includePhotos is unchecked
  // - Allowed during mousemove; pauses immediately on real interactions / modals / player busy
  useEffect(() => {
    if (!isViewActive || isMobileView || !thumbsHydrated) return;

    const VISIBLE_SLICE_MS = 5000;
    const OFFSCREEN_SLICE_MS = 10000;
    const SCAN_STALE_MS = 6 * 60 * 60 * 1000;
    const EMPTY_COOLDOWN_MS = 45000;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleCallbackId: number | null = null;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (idleCallbackId !== null && typeof (window as any).cancelIdleCallback === 'function') {
        (window as any).cancelIdleCallback(idleCallbackId);
        idleCallbackId = null;
      }
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(() => {
        if (cancelled) return;
        if (typeof (window as any).requestIdleCallback === 'function') {
          idleCallbackId = (window as any).requestIdleCallback(
            () => {
              idleCallbackId = null;
              void tick();
            },
            { timeout: 600 }
          );
        } else {
          void tick();
        }
      }, delayMs);
    };

    const getDirSignature = (album: Album): string => {
      if (isYouTubeAlbum(album)) {
        return `yt:${album.videos?.length || 0}`;
      }
      if (!isYouTubeAlbum(album) && album.isMapCollection) {
        return `map|${album.mapFilter?.itemCount ?? album.scanStats?.totalFiles ?? 0}|${album.includeSubfolders !== false ? '1' : '0'}|${album.directories.join('||')}`;
      }
      return `${album.includeSubfolders !== false ? '1' : '0'}|${album.directories.join('||')}`;
    };

    const getAllAlbumMediaUnfiltered = (album: Album): VideoFile[] => {
      if (isYouTubeAlbum(album)) {
        return buildVideoFilesForYouTubeAlbum(album);
      }
      if (!album.directories || album.directories.length === 0) return [];
      const sourceVideos = albumVideosCacheRef.current[album.id] || videosRef.current;
      if (sourceVideos.length === 0) return [];
      const entries = album.directories.map((d) => d.trim()).filter(Boolean);
      if (entries.length === 0) return [];
      return sourceVideos.filter((v) => entries.some((entry) => doesMediaMatchAlbumEntry(v, entry)));
    };

    const ONE_GB_BYTES = 1024 * 1024 * 1024;
    const hasSafeRamHeadroom = (): boolean => {
      const mem = (performance as any)?.memory;
      if (mem && typeof mem.jsHeapSizeLimit === 'number' && typeof mem.usedJSHeapSize === 'number') {
        return mem.jsHeapSizeLimit - mem.usedJSHeapSize >= ONE_GB_BYTES;
      }
      return true;
    };

    const trimBgAlbumRamCacheIfNeeded = (preserveId?: string) => {
      while (bgLoadedOrderRef.current.length > 0 && !hasSafeRamHeadroom()) {
        const oldest = bgLoadedOrderRef.current.pop();
        if (oldest && oldest !== preserveId && oldest !== activeAlbumIdPropRef.current && oldest !== focusedFilmstripAlbumIdRef.current) {
          delete bgLoadedAlbumVideosRef.current[oldest];
        } else if (oldest) {
          bgLoadedOrderRef.current.unshift(oldest);
          break;
        }
      }
    };

    const clearBgAlbumRamCache = () => {
      bgLoadedAlbumVideosRef.current = {};
      bgLoadedOrderRef.current = [];
    };

    const getAvailableVideosForAlbum = (album: Album): VideoFile[] => {
      if (isYouTubeAlbum(album)) {
        return buildVideoFilesForYouTubeAlbum(album);
      }
      const inAppCache = albumVideosCacheRef.current[album.id];
      if (inAppCache && inAppCache.length > 0) return inAppCache;
      const inBgCache = bgLoadedAlbumVideosRef.current[album.id];
      if (inBgCache && inBgCache.length > 0) return inBgCache;
      // Only use active `videos` pool when it matches this album's directories
      return getAlbumVideosRef.current(album);
    };

    const preloadLocalAlbumIntoRam = async (album: Album): Promise<VideoFile[]> => {
      if (isYouTubeAlbum(album) || album.directories.length === 0) return [];
      const existingBg = bgLoadedAlbumVideosRef.current[album.id];
      if (existingBg && existingBg.length > 0) return existingBg;
      const existingApp = albumVideosCacheRef.current[album.id];
      if (existingApp && existingApp.length > 0) return existingApp;

      if (!isTauriDesktop()) {
        return getAllAlbumMediaUnfiltered(album);
      }

      trimBgAlbumRamCacheIfNeeded(album.id);
      if (!hasSafeRamHeadroom()) {
        // Not enough free RAM headroom (<1GB) — defer loading another album right now
        albumScanCooldownRef.current.set(album.id, performance.now() + 10000);
        return [];
      }

      const startMs = performance.now();
      const cleanedDirs = album.directories.map((d) => d.trim().replace(/^file:/i, '')).filter(Boolean);
      if (cleanedDirs.length === 0) return [];

      try {
        // Always scan BOTH photos and videos so scanStats has complete counts even if Photos is unchecked
        const nativeEntries = await scanNativePaths(
          cleanedDirs,
          true,
          true,
          album.includeSubfolders !== false
        );
        if (cancelled) return [];

        const includePhotos = album.includePhotos !== undefined ? album.includePhotos : false;
        const includeVideos = album.includeVideos !== undefined ? album.includeVideos : true;
        let totalVideos = 0;
        let totalPhotos = 0;
        let totalBytes = 0;
        let earliestTs: number | undefined;
        let latestTs: number | undefined;
        const folderSet = new Set<string>();
        const builtVideos: VideoFile[] = [];

        for (let i = 0; i < nativeEntries.length; i++) {
          const entry = nativeEntries[i];
          if (isSteamDashFragmentName(entry.name)) continue;
          const isSteamDash = entry.entryType === 'steam_dash' || Boolean(entry.steamDashFolder);
          const f = createNativeFileProxy(entry);
          const isPic = !isSteamDash && isPhoto(f);
          if (isPic) totalPhotos++;
          else totalVideos++;
          totalBytes += entry.size || 0;
          const ts = entry.modifiedMs || 0;
          if (ts > 0) {
            if (earliestTs === undefined || ts < earliestTs) earliestTs = ts;
            if (latestTs === undefined || ts > latestTs) latestTs = ts;
          }
          const normPath = (entry.path || entry.relativePath || '').replace(/\\/g, '/');
          const slash = normPath.lastIndexOf('/');
          if (slash > 0) folderSet.add(normPath.slice(0, slash));

          if ((isPic && includePhotos) || (!isPic && includeVideos) || (!includePhotos && !includeVideos)) {
            const steamDur = isSteamDash && entry.steamDashDurationSec && entry.steamDashDurationSec > 0
              ? entry.steamDashDurationSec
              : 10;
            builtVideos.push({
              id: `bg_${album.id}_${i}_${entry.size}_${ts}`,
              file: f,
              name: entry.name,
              size: entry.size || 0,
              startTime: ts || Date.now(),
              lastModified: ts || Date.now(),
              duration: isPic ? 3 : steamDur,
              relativePath: entry.relativePath || entry.path,
              ...(isSteamDash
                ? {
                    type: 'steam_dash' as const,
                    refined: steamDur > 0,
                    steamDashFolderPath: entry.steamDashFolder || entry.path,
                    steamDashDurationSec: entry.steamDashDurationSec,
                    steamDashMinChunk: entry.steamDashMinChunk,
                    steamDashMaxChunk: entry.steamDashMaxChunk,
                    steamDashChunkCount: entry.steamDashChunkCount,
                    steamDashHasAudio: entry.steamDashHasAudio,
                    steamDashAppId: entry.steamDashAppId,
                    steamDashKind: entry.steamDashKind,
                    steamDashNominalSegSec: entry.steamDashNominalSegSec,
                  }
                : {}),
            });
          }
        }

        // Persist complete scan statistics (survives unload, close, open, and updates!)
        const stats: AlbumScanStats = {
          totalFiles: totalVideos + totalPhotos,
          totalVideos,
          totalPhotos,
          totalFolders: folderSet.size || cleanedDirs.length,
          totalBytes,
          earliestTimestamp: earliestTs,
          latestTimestamp: latestTs,
          scanDurationMs: Math.max(1, Math.round(performance.now() - startMs)),
          lastScannedTimestamp: Date.now(),
        };
        albumScannedDirSigRef.current.set(album.id, getDirSignature(album));
        setAlbumsRef.current(
          albumsRef.current.map((a) => (a.id === album.id ? { ...a, scanStats: stats } : a))
        );

        if (builtVideos.length > 0) {
          builtVideos.sort((a, b) => a.startTime - b.startTime);
          bgLoadedAlbumVideosRef.current[album.id] = builtVideos;
          bgLoadedOrderRef.current = [album.id, ...bgLoadedOrderRef.current.filter((id) => id !== album.id)];

          // Persist downsampled chronological scrub index (default 300, configurable in Settings) so Album View scrubs instantaneously even for 1M+ files
          const existingRec = getCachedAlbumThumbRecord(album.id);
          const maxStopsLimit = getAlbumScrubMaxStops();
          const downsampled = downsampleChronologicalItems(builtVideos, maxStopsLimit).map((v) =>
            videoFileToScrubSample(v, existingRec?.videoThumbs)
          );
          const savedRec = setAlbumScrubSamples(album.id, downsampled, builtVideos.length);
          setAlbumScrubIndexCache((prev) => ({
            ...prev,
            [album.id]: {
              samples: savedRec.scrubSamples || [],
              totalCount: savedRec.scrubTotalCount || builtVideos.length,
            },
          }));
        } else {
          // Confirmed empty folder — mark complete so we don't keep re-scanning endlessly
          markAlbumThumbsComplete(album.id, getDirSignature(album), 0);
        }
        return builtVideos;
      } catch {
        // Offline / disconnected drive — cool down cleanly
        albumScanCooldownRef.current.set(album.id, performance.now() + EMPTY_COOLDOWN_MS);
        albumThumbCooldownRef.current.set(album.id, performance.now() + EMPTY_COOLDOWN_MS);
        return [];
      }
    };

    const albumNeedsScan = (album: Album, nowMs: number): boolean => {
      const cd = albumScanCooldownRef.current.get(album.id) || 0;
      if (nowMs < cd) return false;
      const sig = getDirSignature(album);
      const prevSig = albumScannedDirSigRef.current.get(album.id);
      if (isYouTubeAlbum(album)) {
        return (
          prevSig !== sig ||
          !album.scanStats ||
          album.scanStats.totalFiles === undefined ||
          album.scanStats.totalVideos !== (album.videos?.length || 0)
        );
      }
      if (!album.directories || album.directories.length === 0) return false;
      if (prevSig && prevSig !== sig) return true;
      const stats = album.scanStats;
      if (
        !stats ||
        stats.totalPhotos === undefined ||
        stats.totalVideos === undefined ||
        stats.totalBytes === undefined ||
        !stats.lastScannedTimestamp
      ) {
        return true;
      }
      return Date.now() - stats.lastScannedTimestamp > SCAN_STALE_MS;
    };

    const albumNeedsThumbs = (album: Album, nowMs: number): boolean => {
      const cd = albumThumbCooldownRef.current.get(album.id) || 0;
      if (nowMs < cd) return false;
      const sig = getDirSignature(album);
      const rec = getCachedAlbumThumbRecord(album.id);
      const targetMaxStops = getAlbumScrubMaxStops();
      const hasScrubIndex =
        targetMaxStops === 0 ||
        Boolean(
          rec?.scrubSamples &&
            rec.scrubSamples.length > 0 &&
            (rec.scrubSamples.length >= targetMaxStops ||
              (rec.scrubTotalCount !== undefined && rec.scrubTotalCount <= rec.scrubSamples.length))
        );
      const isKnownEmpty = Boolean(album.scanStats && album.scanStats.totalFiles === 0);
      const missingVisibleStops = isYouTubeAlbum(album)
        ? []
        : getMissingVisibleScrubStops(album.id, rec?.scrubSamples, rec?.videoThumbs, getAlbumThumbCount(album));
      const hasMissingVisibleThumbs = missingVisibleStops.length > 0;
      // Fast persistent completion check (survives close/open/updates!), but NEVER treat an album
      // as done if any of its visible scrubber cells are empty or if the user raised the scrub stop cap.
      if (
        isAlbumThumbsComplete(album.id, sig) &&
        (hasScrubIndex || isKnownEmpty) &&
        !hasMissingVisibleThumbs
      ) {
        return false;
      }

      const stripCount = rec?.stripThumbs.length || 0;
      const hasCover = Boolean(
        album.customThumbnail ||
          safeLocalStorage.getItem(`stitch_album_thumb_${album.id}`) ||
          rec?.coverThumb
      );

      if (isYouTubeAlbum(album)) {
        const ytThumbCount = (album.videos || []).filter((v) => Boolean(v.thumbnailUrl)).length;
        if (ytThumbCount === 0) return false;
        const target = Math.min(MAX_ALBUM_STRIP_THUMBS, ytThumbCount);
        if (hasCover && stripCount >= target) {
          markAlbumThumbsComplete(album.id, sig, target);
          return false;
        }
        return true;
      }

      if ((!album.directories || album.directories.length === 0) && !album.isMapCollection) return false;

      // If we haven't loaded this album's files into RAM yet, we MUST return true so the
      // scheduler preloads it (via scanNativePaths for folders, or IndexedDB cache for map albums)
      // and generates its persistent thumbnails!
      const vids = getAvailableVideosForAlbum(album);
      if (vids.length === 0) {
        // Known empty from a completed scan? Skip it.
        if (album.scanStats && album.scanStats.totalFiles === 0) {
          markAlbumThumbsComplete(album.id, sig, 0);
          return false;
        }
        return true;
      }

      const target = Math.min(MAX_ALBUM_STRIP_THUMBS, vids.length);
      if (hasCover && stripCount >= target && hasScrubIndex && !hasMissingVisibleThumbs) {
        markAlbumThumbsComplete(album.id, sig, target);
        return false;
      }
      return true;
    };

    const pickRandomItem = <T,>(arr: T[]): T | null => {
      if (arr.length === 0) return null;
      return arr[Math.floor(Math.random() * arr.length)];
    };

    const shouldPauseNow = (): { paused: boolean; reason?: 'paused_user' | 'paused_interaction' } => {
      if (idleScanPausedRef.current) return { paused: true, reason: 'paused_user' };
      if (isAnyAlbumModalBusyRef.current) return { paused: true, reason: 'paused_interaction' };
      if (ThumbnailPrioritization.isPlaying) return { paused: true, reason: 'paused_interaction' };
      if (performance.now() < interactionPauseUntilRef.current) return { paused: true, reason: 'paused_interaction' };
      return { paused: false };
    };

    const runScanForAlbum = async (album: Album): Promise<boolean> => {
      const startMs = performance.now();
      const sig = getDirSignature(album);

      if (isYouTubeAlbum(album)) {
        const ytVids = album.videos || [];
        const count = ytVids.length;
        const totalDurationSec = ytVids.reduce((acc, v) => acc + (v.durationSec || 0), 0);
        const stats: AlbumScanStats = {
          totalFiles: count,
          totalVideos: count,
          totalPhotos: 0,
          totalFolders: (album.linkedSources || []).length,
          totalBytes: 0,
          totalDurationSec: Math.round(totalDurationSec),
          scanDurationMs: Math.max(1, Math.round(performance.now() - startMs)),
          lastScannedTimestamp: Date.now(),
        };
        albumScannedDirSigRef.current.set(album.id, sig);
        setAlbumsRef.current(
          albumsRef.current.map((a) => (a.id === album.id ? { ...a, scanStats: stats } : a))
        );
        return true;
      }

      // Desktop Tauri: preload full file entries directly into RAM via scanNativePaths (counts photos, videos, bytes, dates, AND prepares thumbnails!)
      if (isTauriDesktop() && album.directories.length > 0) {
        const loaded = await preloadLocalAlbumIntoRam(album);
        if (loaded.length > 0) return true;
        // Fallback summary check if RAM preload couldn't run
        let totalVideos = 0;
        let totalPhotos = 0;
        let totalFolders = 0;
        let totalBytes = 0;
        let anySucceeded = false;

        for (const rawDir of album.directories) {
          if (cancelled || shouldPauseNow().paused) return false;
          const clean = rawDir.trim().replace(/^file:/i, '');
          if (!clean) continue;
          try {
            const summary = await scanPathMediaSummary(clean, album.includeSubfolders !== false);
            if (summary) {
              anySucceeded = true;
              totalVideos += summary.videoCount || 0;
              totalPhotos += summary.photoCount || 0;
              totalFolders += summary.folderCount || 0;
              totalBytes += summary.totalBytes || 0;
            }
          } catch {
            // Skip disconnected/offline drive paths cleanly
          }
          await new Promise((r) => setTimeout(r, 30));
        }

        if (anySucceeded) {
          const stats: AlbumScanStats = {
            totalFiles: totalVideos + totalPhotos,
            totalVideos,
            totalPhotos,
            totalFolders,
            totalBytes,
            scanDurationMs: Math.max(1, Math.round(performance.now() - startMs)),
            lastScannedTimestamp: Date.now(),
          };
          albumScannedDirSigRef.current.set(album.id, sig);
          setAlbumsRef.current(
            albumsRef.current.map((a) => (a.id === album.id ? { ...a, scanStats: stats } : a))
          );
          if (totalVideos + totalPhotos === 0) {
            markAlbumThumbsComplete(album.id, sig, 0);
          }
          return true;
        }
      }

      // Web / non-Tauri fallback: count from loaded media database IGNORING includePhotos filter!
      const allMatched = getAllAlbumMediaUnfiltered(album);
      if (allMatched.length > 0) {
        let totalPhotos = 0;
        let totalBytes = 0;
        let totalDurationSec = 0;
        let earliestTs: number | undefined;
        let latestTs: number | undefined;
        const folderSet = new Set<string>();
        for (const v of allMatched) {
          if (isPhoto(v.file as unknown as File)) totalPhotos++;
          totalBytes += v.size || 0;
          totalDurationSec += v.duration || 0;
          if (v.startTime > 0) {
            if (earliestTs === undefined || v.startTime < earliestTs) earliestTs = v.startTime;
            if (latestTs === undefined || v.startTime > latestTs) latestTs = v.startTime;
          }
          const rel = (v.relativePath || v.name || '').replace(/\\/g, '/');
          const slash = rel.lastIndexOf('/');
          if (slash > 0) folderSet.add(rel.slice(0, slash));
        }
        const totalVideos = allMatched.length - totalPhotos;
        const stats: AlbumScanStats = {
          totalFiles: allMatched.length,
          totalVideos,
          totalPhotos,
          totalFolders: folderSet.size,
          totalBytes,
          totalDurationSec: Math.round(totalDurationSec),
          earliestTimestamp: earliestTs,
          latestTimestamp: latestTs,
          scanDurationMs: Math.max(1, Math.round(performance.now() - startMs)),
          lastScannedTimestamp: Date.now(),
        };
        albumScannedDirSigRef.current.set(album.id, sig);
        setAlbumsRef.current(
          albumsRef.current.map((a) => (a.id === album.id ? { ...a, scanStats: stats } : a))
        );
        return true;
      }

      albumScanCooldownRef.current.set(album.id, performance.now() + EMPTY_COOLDOWN_MS);
      return false;
    };

    const runOneRandomThumbForAlbum = async (album: Album): Promise<boolean> => {
      const rec = getCachedAlbumThumbRecord(album.id);
      const sampledSet = new Set(rec?.sampledKeys || []);

      if (isYouTubeAlbum(album)) {
        const ytItems = (album.videos || []).filter((v) => Boolean(v.thumbnailUrl));
        if (ytItems.length === 0) {
          albumThumbCooldownRef.current.set(album.id, performance.now() + EMPTY_COOLDOWN_MS);
          return false;
        }
        const unsampled = ytItems.filter((v) => !sampledSet.has(`yt:${v.videoId}`));
        const target = pickRandomItem(unsampled.length > 0 ? unsampled : ytItems);
        if (!target || !target.thumbnailUrl) return false;
        const updated = appendAlbumPersistedThumb(album.id, target.thumbnailUrl, {
          sampleKey: `yt:${target.videoId}`,
          videoId: `yt_${target.videoId}`,
        });
        setFilmstripCache((prev) => ({ ...prev, [album.id]: updated.stripThumbs }));
        setAlbumVideoThumbCache((prev) => ({ ...prev, [album.id]: updated.videoThumbs }));
        if (updated.coverThumb) {
          setAlbumCoverCache((prev) => (prev[album.id] ? prev : { ...prev, [album.id]: updated.coverThumb! }));
        }
        const ytTarget = Math.min(MAX_ALBUM_STRIP_THUMBS, ytItems.length);
        if (updated.coverThumb && updated.stripThumbs.length >= ytTarget) {
          markAlbumThumbsComplete(album.id, getDirSignature(album), ytTarget);
        }
        return true;
      }

      let vids: VideoFile[] = getAvailableVideosForAlbum(album);
      if (vids.length === 0 && !isYouTubeAlbum(album) && album.isMapCollection) {
        const cachedMapRec = await loadAlbumMediaCache(album.id);
        if (cachedMapRec && cachedMapRec.entries.length > 0) {
          const rehydrated = rehydrateCachedVideos(cachedMapRec.entries).sort((a, b) => a.startTime - b.startTime);
          if (rehydrated.length > 0) {
            bgLoadedAlbumVideosRef.current[album.id] = rehydrated;
            bgLoadedOrderRef.current = [album.id, ...bgLoadedOrderRef.current.filter((id) => id !== album.id)];
            vids = rehydrated;
            const maxStopsLimit = getAlbumScrubMaxStops();
            if (maxStopsLimit > 0 && (!rec?.scrubSamples || rec.scrubSamples.length === 0)) {
              const downsampled = downsampleChronologicalItems(rehydrated, maxStopsLimit).map((v) =>
                videoFileToScrubSample(v, rec?.videoThumbs)
              );
              const savedRec = setAlbumScrubSamples(album.id, downsampled, rehydrated.length);
              setAlbumScrubIndexCache((prev) => ({
                ...prev,
                [album.id]: {
                  samples: savedRec.scrubSamples || [],
                  totalCount: savedRec.scrubTotalCount || rehydrated.length,
                },
              }));
            }
          }
        }
      } else if (vids.length === 0 && isTauriDesktop() && album.directories.length > 0) {
        vids = await preloadLocalAlbumIntoRam(album);
      }
      if (vids.length === 0) {
        albumThumbCooldownRef.current.set(album.id, performance.now() + EMPTY_COOLDOWN_MS);
        return false;
      }

      const getSampleKey = (v: VideoFile) => `${v.id || v.relativePath || v.name}_${v.size || 0}`;
      // Priority 1: Fill the exact visible chronological scrubber cells (photos AND videos) FIRST
      // so no album card shows blank dark gaps while claiming to be ready.
      const missingVisible = getMissingVisibleScrubStops(
        album.id,
        rec?.scrubSamples,
        rec?.videoThumbs,
        getAlbumThumbCount(album),
      );
      let target: VideoFile | null = null;
      let targetingVisibleSlot = false;

      if (missingVisible.length > 0) {
        const vidsById = new Map<string, VideoFile>();
        for (const v of vids) vidsById.set(v.id, v);
        for (const ms of missingVisible) {
          const matched = vidsById.get(ms.id);
          if (matched && matched.file) {
            target = matched;
            targetingVisibleSlot = true;
            break;
          } else {
            // Sample ID is no longer present in RAM file list — mark failed after retries so it never stalls
            const fk = `${album.id}:${ms.id}`;
            const nextFails = (scrubSlotFailCountRef.current.get(fk) || 0) + 1;
            scrubSlotFailCountRef.current.set(fk, nextFails);
            if (nextFails >= MAX_SCRUB_SLOT_RETRIES) {
              setScrubSlotFailTick((t) => t + 1);
            }
          }
        }
      }

      // Priority 2: Fill thumbnails for the remaining downsampled chronological scrub index stops
      if (!target) {
        let scrubPool: VideoFile[] = [];
        if (rec?.scrubSamples && rec.scrubSamples.length > 0) {
          const scrubIdSet = new Set(rec.scrubSamples.map((s) => s.id));
          scrubPool = vids.filter(
            (v) => scrubIdSet.has(v.id) && !rec.videoThumbs[v.id] && !sampledSet.has(getSampleKey(v))
          );
        }
        const unsampled = scrubPool.length > 0 ? scrubPool : vids.filter((v) => !sampledSet.has(getSampleKey(v)));
        const pool = unsampled.length > 0 ? unsampled : vids;
        target = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
      }

      if (!target || !target.file) {
        albumThumbCooldownRef.current.set(album.id, performance.now() + 5000);
        return false;
      }

      try {
        const f = target.file as unknown as File;
        let thumb: string | null = null;
        // Prioritize album thumbnails ahead of background player work while in Album view
        const thumbTier =
          activeAlbumIdPropRef.current === album.id ||
          hoveredAlbumIdRef.current === album.id ||
          visibleAlbumIdsRef.current.has(album.id)
            ? 'visible'
            : 'background';
        if (isPhoto(f)) {
          thumb = await generateThumb(f, 2, undefined, thumbTier);
        } else {
          const dur = target.duration || 3;
          const seekTime = dur > 2 ? dur * 0.08 + Math.random() * (dur * 0.84) : Math.max(0.1, dur * 0.5);
          thumb = await generateThumb(f, 2, seekTime, thumbTier);
        }
        if (cancelled) return false;
        if (thumb && thumb.startsWith('data:')) {
          scrubSlotFailCountRef.current.delete(`${album.id}:${target.id}`);
          const updated = appendAlbumPersistedThumb(album.id, thumb, {
            sampleKey: getSampleKey(target),
            videoId: target.id,
          });
          setFilmstripCache((prev) => ({ ...prev, [album.id]: updated.stripThumbs }));
          setAlbumVideoThumbCache((prev) => ({ ...prev, [album.id]: updated.videoThumbs }));
          if (updated.scrubSamples && updated.scrubSamples.length > 0) {
            setAlbumScrubIndexCache((prev) => ({
              ...prev,
              [album.id]: {
                samples: updated.scrubSamples!,
                totalCount: updated.scrubTotalCount || updated.scrubSamples!.length,
              },
            }));
          }
          if (updated.coverThumb) {
            setAlbumCoverCache((prev) => (prev[album.id] ? prev : { ...prev, [album.id]: updated.coverThumb! }));
          }
          const localTarget = Math.min(MAX_ALBUM_STRIP_THUMBS, vids.length);
          const hasScrubIndex = Boolean(updated.scrubSamples && updated.scrubSamples.length > 0);
          const stillMissingVisible = getMissingVisibleScrubStops(
            album.id,
            updated.scrubSamples,
            updated.videoThumbs,
            getAlbumThumbCount(album),
          );
          if (
            updated.coverThumb &&
            updated.stripThumbs.length >= localTarget &&
            hasScrubIndex &&
            stillMissingVisible.length === 0
          ) {
            markAlbumThumbsComplete(album.id, getDirSignature(album), localTarget);
          }
          return true;
        }
      } catch {
        // Ignore single-file decode failure
      }
      if (targetingVisibleSlot) {
        const fk = `${album.id}:${target.id}`;
        const nextFails = (scrubSlotFailCountRef.current.get(fk) || 0) + 1;
        scrubSlotFailCountRef.current.set(fk, nextFails);
        if (nextFails >= MAX_SCRUB_SLOT_RETRIES) {
          setScrubSlotFailTick((t) => t + 1);
        }
      }
      // Cooldown briefly so repeated failures don't thrash
      albumThumbCooldownRef.current.set(album.id, performance.now() + 2500);
      return false;
    };

    const tick = async () => {
      if (cancelled) return;

      const gate = shouldPauseNow();
      if (gate.paused) {
        // Release player background thumbnailing if the user manually paused album sync
        if (gate.reason === 'paused_user') {
          ThumbnailPrioritization.albumViewThumbPriorityActive = false;
        }
        setIdleScanStatus((prev) =>
          prev.state === gate.reason ? prev : { state: gate.reason || 'paused_interaction' }
        );
        scheduleNext(gate.reason === 'paused_user' ? 1000 : 350);
        return;
      }

      const nowMs = performance.now();
      const allAlbums = albumsRef.current;
      const visibleIds = visibleAlbumIdsRef.current;
      const hoveredId = focusedFilmstripAlbumIdRef.current;
      const loadedId = activeAlbumIdPropRef.current || ThumbnailPrioritization.activeLoadedAlbumId;

      const hasWork = (a: Album) => albumNeedsScan(a, nowMs) || albumNeedsThumbs(a, nowMs);
      const anyAlbumNeedsThumbs = allAlbums.some((a) => albumNeedsThumbs(a, nowMs));

      // Keep player background thumbnailing deferred while album thumbnails/filmstrips still need work!
      ThumbnailPrioritization.albumViewThumbPriorityActive = anyAlbumNeedsThumbs;

      // Priority order when user is on Album view:
      // 1) Currently loaded album (finish its persistent thumbnails & filmstrip first)
      // 2) Hovered album (album user is mousing over)
      // 3) Visible in-view albums (randomized 5s slices)
      // 4) Non-visible off-screen albums (randomized 10s slices)
      // 5) Once ALL albums are complete, albumViewThumbPriorityActive drops to false and player background thumbnailing resumes!
      let targetAlbum: Album | undefined;
      let targetTier: 'loaded' | 'hover' | 'visible' | 'offscreen' = 'visible';

      if (loadedId) {
        const loadedAlb = allAlbums.find((a) => a.id === loadedId && hasWork(a));
        if (loadedAlb) {
          targetAlbum = loadedAlb;
          targetTier = 'loaded';
        }
      }

      if (!targetAlbum && hoveredId) {
        const hoveredAlb = allAlbums.find((a) => a.id === hoveredId && hasWork(a));
        if (hoveredAlb) {
          targetAlbum = hoveredAlb;
          targetTier = 'hover';
        }
      }

      // Continue active time slice if still valid and not preempted by higher tier
      if (!targetAlbum && currentSliceRef.current) {
        const slice = currentSliceRef.current;
        const elapsed = nowMs - slice.startedAt;
        if (elapsed < slice.budgetMs) {
          const sliceAlbum = allAlbums.find((a) => a.id === slice.albumId && hasWork(a));
          const isStillVisible = sliceAlbum ? visibleIds.has(sliceAlbum.id) : false;
          const anyVisibleNeedsWork =
            slice.tier === 'offscreen' && allAlbums.some((a) => visibleIds.has(a.id) && hasWork(a));
          if (sliceAlbum && !anyVisibleNeedsWork && (slice.tier !== 'visible' || isStillVisible)) {
            targetAlbum = sliceAlbum;
            targetTier = slice.tier;
          }
        }
      }

      // Pick next album randomly: visible first (5s), then off-screen (10s)
      if (!targetAlbum) {
        const visibleCandidates = allAlbums.filter((a) => visibleIds.has(a.id) && hasWork(a));
        if (visibleCandidates.length > 0) {
          targetAlbum = pickRandomItem(visibleCandidates) || undefined;
          targetTier = 'visible';
        } else {
          const offscreenFiltered = filteredAlbumsRef.current.filter((a) => !visibleIds.has(a.id) && hasWork(a));
          const offscreenCandidates =
            offscreenFiltered.length > 0
              ? offscreenFiltered
              : allAlbums.filter((a) => !visibleIds.has(a.id) && hasWork(a));
          if (offscreenCandidates.length > 0) {
            targetAlbum = pickRandomItem(offscreenCandidates) || undefined;
            targetTier = 'offscreen';
          }
        }
        if (targetAlbum) {
          currentSliceRef.current = {
            albumId: targetAlbum.id,
            tier: targetTier,
            startedAt: nowMs,
            budgetMs: targetTier === 'offscreen' ? OFFSCREEN_SLICE_MS : VISIBLE_SLICE_MS,
          };
        } else {
          currentSliceRef.current = null;
        }
      } else if (!currentSliceRef.current || currentSliceRef.current.albumId !== targetAlbum.id) {
        currentSliceRef.current = {
          albumId: targetAlbum.id,
          tier: targetTier,
          startedAt: nowMs,
          budgetMs: targetTier === 'offscreen' ? OFFSCREEN_SLICE_MS : VISIBLE_SLICE_MS,
        };
      }

      if (!targetAlbum) {
        // All albums genuinely complete! Free temporary background RAM file lists (thumbnails remain permanently in IndexedDB)
        // and let player background thumbnailing resume automatically.
        clearBgAlbumRamCache();
        ThumbnailPrioritization.albumViewThumbPriorityActive = false;
        setIdleScanStatus((prev) => (prev.state === 'done' ? prev : { state: 'done' }));
        scheduleNext(2000);
        return;
      }

      // Avoid piling up excessive decoder work if something else is already decoding
      if (isThumbDecoderBusy() && targetTier === 'offscreen') {
        scheduleNext(280);
        return;
      }

      // Prioritize thumbnails first for loaded/focused albums so filmstrips finish quickly
      const needsScan = albumNeedsScan(targetAlbum, nowMs);
      const needsThumbs = albumNeedsThumbs(targetAlbum, nowMs);
      const doThumbFirst = needsThumbs && (targetTier === 'loaded' || targetTier === 'hover' || !needsScan);

      setIdleScanStatus({
        state: 'working',
        tier: targetTier,
        albumId: targetAlbum.id,
        albumName: targetAlbum.name,
        action: doThumbFirst ? 'thumbs' : 'scan',
      });

      if (doThumbFirst) {
        await runOneRandomThumbForAlbum(targetAlbum);
      } else if (needsScan) {
        await runScanForAlbum(targetAlbum);
      }

      // Yield cleanly so UI remains instantaneously responsive
      scheduleNext(targetTier === 'loaded' || targetTier === 'hover' ? 120 : targetTier === 'visible' ? 200 : 300);
    };

    // Immediately assert priority on entering Album view until first tick checks persistent completion
    if (!idleScanPausedRef.current) {
      ThumbnailPrioritization.albumViewThumbPriorityActive = true;
    }
    scheduleNext(250);

    return () => {
      cancelled = true;
      clearBgAlbumRamCache();
      ThumbnailPrioritization.albumViewThumbPriorityActive = false;
      if (timerId) clearTimeout(timerId);
      if (idleCallbackId !== null && typeof (window as any).cancelIdleCallback === 'function') {
        (window as any).cancelIdleCallback(idleCallbackId);
      }
    };
  }, [isViewActive, isMobileView, thumbsHydrated]);

  // Sorted album memos for List & Thumbnail views
  const sortedListAlbums = useMemo(() => {
    return getSortedAlbumList(filteredAlbums, listSortKey, listSortDir);
  }, [filteredAlbums, listSortKey, listSortDir, getSortedAlbumList]);

  const sortedThumbAlbums = useMemo(() => {
    if (thumbAutoSort) {
      return getSortedAlbumList(filteredAlbums, thumbSortKey, thumbSortDir);
    }
    return filteredAlbums;
  }, [filteredAlbums, thumbAutoSort, thumbSortKey, thumbSortDir, getSortedAlbumList]);

  // Group Management
  const handleAddGroup = () => {
    const name = safePrompt("Enter group title (e.g. Favourites, Vacations, Video Projects, Car DVR):");
    if (!name || !name.trim()) return;
    const newGroup: AlbumGroup = {
      id: `group_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: name.trim(),
      order: albumGroups.length,
    };
    saveAlbumGroups([...albumGroups, newGroup]);
  };

  const handleRenameGroup = (groupId: string, newName: string) => {
    if (!newName.trim()) return;
    saveAlbumGroups(albumGroups.map(g => g.id === groupId ? { ...g, name: newName.trim() } : g));
    setEditingGroupId(null);
  };

  const handleDeleteGroup = (groupId: string) => {
    if (groupId === 'group_default' && albumGroups.length === 1) {
      safeAlert("Cannot delete the only group.");
      return;
    }
    const group = albumGroups.find(g => g.id === groupId);
    if (!safeConfirm(`Delete group "${group?.name || 'Group'}"? Albums in this group will be moved to the default group.`)) {
      return;
    }
    setAlbums(albums.map(a => a.groupId === groupId ? { ...a, groupId: 'group_default' } : a));
    const remaining = albumGroups.filter(g => g.id !== groupId).map((g, idx) => ({ ...g, order: idx }));
    saveAlbumGroups(remaining.length > 0 ? remaining : [{ id: 'group_default', name: 'Main Collection', order: 0 }]);
  };

  const handleToggleGroupCollapse = (groupId: string) => {
    saveAlbumGroups(albumGroups.map(g => g.id === groupId ? { ...g, collapsed: !g.collapsed } : g));
  };

  // Accelerated auto-scroll while dragging (2x base, 4x after 1000ms, 7x after 2000ms)
  const dragScrollRef = useRef<{
    direction: 'up' | 'down' | null;
    zoneStartTime: number;
    frameId: any;
  }>({ direction: null, zoneStartTime: 0, frameId: null });

  const handleContainerDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    const container = scrollContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const zoneHeight = 90; // Taller auto-scroll zone (90px)

    let newDir: 'up' | 'down' | null = null;
    if (y < zoneHeight && y >= 0) {
      newDir = 'up';
    } else if (y > rect.height - zoneHeight && y <= rect.height) {
      newDir = 'down';
    }

    const state = dragScrollRef.current;
    if (newDir !== state.direction) {
      state.direction = newDir;
      state.zoneStartTime = Date.now();
      if (newDir && !state.frameId) {
        const step = () => {
          if (!dragScrollRef.current.direction || !scrollContainerRef.current) {
            dragScrollRef.current.frameId = null;
            return;
          }
          const elapsed = Date.now() - dragScrollRef.current.zoneStartTime;
          let speed = 8;
          if (elapsed > 2000) {
            speed = 28; // 7x speed
          } else if (elapsed > 1000) {
            speed = 16 + Math.round(((elapsed - 1000) / 1000) * 12); // 4x -> 7x
          } else {
            speed = 8 + Math.round((elapsed / 1000) * 8); // 2x -> 4x
          }

          if (dragScrollRef.current.direction === 'up') {
            scrollContainerRef.current.scrollTop -= speed;
          } else {
            scrollContainerRef.current.scrollTop += speed;
          }
          dragScrollRef.current.frameId = requestAnimationFrame(step);
        };
        state.frameId = requestAnimationFrame(step);
      }
    }
  };

  const handleEndDrag = () => {
    dragScrollRef.current.direction = null;
    if (dragScrollRef.current.frameId) {
      cancelAnimationFrame(dragScrollRef.current.frameId);
      dragScrollRef.current.frameId = null;
    }
    setGroupDropIndicator(null);
    setDraggedGroupId(null);
    setDraggedAlbumId(null);
  };

  const handleGroupDragStart = (e: React.DragEvent, groupId: string) => {
    e.dataTransfer.setData('text/stitch-group-id', groupId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedGroupId(groupId);
  };

  const handleGroupHeaderDragOver = (e: React.DragEvent, groupIdx: number) => {
    e.preventDefault();
    if (!draggedGroupId) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const position = relY < rect.height / 2 ? 'before' : 'after';
    setGroupDropIndicator({ targetIndex: groupIdx, position });
  };

  const handleGroupHeaderDrop = (e: React.DragEvent, groupIdx: number) => {
    e.preventDefault();
    if (!draggedGroupId) return;
    const sourceIdx = albumGroups.findIndex(g => g.id === draggedGroupId);
    if (sourceIdx < 0) return;

    let targetIdx = groupIdx;
    if (groupDropIndicator?.position === 'after') {
      targetIdx += 1;
    }
    if (sourceIdx < targetIdx) {
      targetIdx -= 1;
    }

    const updated = [...albumGroups];
    const [moved] = updated.splice(sourceIdx, 1);
    updated.splice(targetIdx, 0, moved);
    const reordered = updated.map((g, idx) => ({ ...g, order: idx }));
    saveAlbumGroups(reordered);
    handleEndDrag();
  };

  const handleCardDragStart = (e: React.DragEvent, albumId: string) => {
    e.dataTransfer.setData('text/stitch-album-id', albumId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedAlbumId(albumId);
  };

  const handleCardDropOnGroup = (e: React.DragEvent, targetGroupId: string, targetAlbumId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const albumId = e.dataTransfer.getData('text/stitch-album-id') || draggedAlbumId;
    if (!albumId) return;

    // Turn Autosort OFF when manually dragging/dropping cards!
    setThumbAutoSort(false);
    safeLocalStorage.setItem('stitch_thumb_auto_sort', 'false');

    const albumObj = albums.find(a => a.id === albumId);
    if (!albumObj) return;
    const listWithout = albums.filter(a => a.id !== albumId);
    const updated = { ...albumObj, groupId: targetGroupId };

    if (targetAlbumId && targetAlbumId !== albumId) {
      const insertAt = listWithout.findIndex(a => a.id === targetAlbumId);
      if (insertAt >= 0) {
        listWithout.splice(insertAt, 0, updated);
        setAlbums(listWithout);
        handleEndDrag();
        return;
      }
    }
    setAlbums([...listWithout, updated]);
    handleEndDrag();
  };

  // Create customized album (Local or YouTube)
  const handleCreateAlbum = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbumName.trim()) return;

    const now = Date.now();
    const newAlbum: Album =
      newAlbumKind === 'youtube'
        ? {
            id: `album_${now}_${Math.random().toString(36).substring(2, 9)}`,
            name: newAlbumName.trim(),
            kind: 'youtube',
            directories: [],
            includeSubfolders: false,
            linkedSources: [],
            videos: [],
            stitch: true,
            hideShorts: false,
            watchFilter: 'all',
            createdAt: now,
            lastModified: now,
          }
        : {
            id: `album_${now}_${Math.random().toString(36).substring(2, 9)}`,
            name: newAlbumName.trim(),
            kind: 'local',
            directories: [],
            includeSubfolders: true,
            createdAt: now,
            lastModified: now,
          };

    const updated = [newAlbum, ...albums];
    setAlbums(updated);
    setNewAlbumName('');
    if (newAlbumKind === 'youtube') {
      setManagingAlbumDirsId(newAlbum.id);
    }
  };

  const handleSyncYouTubeAlbum = async (album: YouTubeAlbum) => {
    if ((album.linkedSources || []).length === 0) {
      setManagingAlbumDirsId(album.id);
      return;
    }
    setSyncingAlbumIds((prev) => ({ ...prev, [album.id]: true }));
    try {
      const res = await syncAllYouTubeSources(album);
      setAlbums(albums.map((a) => (a.id === album.id ? res.album : a)));
      if (res.errors.length > 0) {
        showAppToast(`Synced "${album.name}" with ${res.errors.length} error(s). +${res.added} added.`, 'error');
      } else {
        showAppToast(`Synced "${album.name}": +${res.added} added, ${res.removed} removed.`, 'success');
      }
    } finally {
      setSyncingAlbumIds((prev) => {
        const next = { ...prev };
        delete next[album.id];
        return next;
      });
    }
  };

  const handleDropYouTubeUrlOnAlbum = async (e: React.DragEvent, album: YouTubeAlbum) => {
    const raw =
      e.dataTransfer.getData('text/uri-list') ||
      e.dataTransfer.getData('text/plain') ||
      '';
    const classified = classifyYouTubeSourceUrl(raw.split(/\r?\n/)[0] || '');
    if (!classified) return;
    e.preventDefault();
    e.stopPropagation();

    try {
      if (classified.type === 'video') {
        const fetched = await fetchYouTubePlaylistOrChannel(classified.url);
        if (fetched.items.length > 0) {
          const merged = addManualVideosToYouTubeAlbum(album, fetched.items);
          setAlbums(albums.map((a) => (a.id === album.id ? merged.album : a)));
          showAppToast(`Added "${fetched.items[0].title}" to "${album.name}".`, 'success');
        }
      } else {
        const newSrc = {
          id: `ytsrc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          url: classified.url,
          label: classified.url,
          type: classified.type,
          syncMode: 'append' as const,
          autoSyncOnLaunch: true,
        };
        const nextAlbum: YouTubeAlbum = {
          ...album,
          linkedSources: [...(album.linkedSources || []), newSrc],
        };
        const res = await syncSingleYouTubeSource(nextAlbum, newSrc.id);
        setAlbums(albums.map((a) => (a.id === album.id ? res.album : a)));
        showAppToast(`Linked & synced playlist to "${album.name}" (+${res.stats.added} videos).`, 'success');
      }
    } catch (err: any) {
      showAppToast(String(err?.message || err || 'Could not add dropped YouTube URL.'), 'error');
    }
  };

  const handlePlayYouTubeItemDirect = (item: YouTubeVideoItem, parentAlbum?: YouTubeAlbum) => {
    const vf = convertYouTubeItemToVideoFile(item, Date.now());
    if (parentAlbum) {
      onPlayAlbum(parentAlbum, vf);
    } else if (onPlayYouTubeNow) {
      onPlayYouTubeNow(vf);
    }
  };

  // Start editing album folders
  const startEditing = (album: Album) => {
    setEditingInitialFocusPath(null);
    setEditingAlbumId(album.id);
    setEditName(album.name);
    setEditDirectoriesText(album.directories.join('\n'));
  };

  // Save changes
  const saveAlbumChanges = () => {
    if (!editingAlbumId) return;
    
    const rawList: string[] = editDirectoriesText
      .split('\n')
      .map((line: string) => {
        let trimmed = line.trim();
        if (/^[a-zA-Z]$/.test(trimmed)) {
          trimmed = trimmed.toUpperCase() + ":\\";
        } else if (/^[a-zA-Z]:$/.test(trimmed)) {
          trimmed = trimmed.toUpperCase() + "\\";
        }
        return trimmed;
      })
      .filter((line: string) => line.length > 0);
      
    const directoryList: string[] = Array.from(new Set(rawList)).sort((a, b) => b.localeCompare(a));
    
    const seen = new Set();
    const duplicates: string[] = [];
    for (const dir of rawList) {
      if (seen.has(dir)) {
        if (!duplicates.includes(dir)) {
          duplicates.push(dir);
        }
      } else {
        seen.add(dir);
      }
    }

    if (duplicates.length > 0) {
      safeAlert("Duplicate folders were automatically removed:\n\n" + duplicates.map(d => "• " + d).join("\n"));
    }
      
    const updated = albums.map(a => {
      if (a.id === editingAlbumId) {
        return {
          ...a,
          name: editName.trim() || a.name,
          directories: directoryList
        };
      }
      return a;
    });
    
    setAlbums(updated);
    setEditingAlbumId(null);
  };

  // Delete individual album (and purge its permanently stored IndexedDB thumbnails)
  const handleDeleteAlbum = (id: string, name: string) => {
    if (safeConfirm(`Are you sure you want to delete the Album "${name}"?`)) {
      setAlbums(albums.filter(a => a.id !== id));
      void deleteAlbumThumbRecord(id);
      void deleteAlbumMediaCache(id);
      void deleteAlbumGpsData(id);
      safeLocalStorage.removeItem(`stitch_album_thumb_${id}`);
      setAlbumCoverCache((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setFilmstripCache((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setAlbumVideoThumbCache((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (editingAlbumId === id) {
        setEditingAlbumId(null);
      }
    }
  };

  // Move album up or down
  const handleMoveAlbum = (index: number, direction: 'up' | 'down') => {
    const newAlbums = [...albums];
    if (direction === 'up' && index > 0) {
      [newAlbums[index - 1], newAlbums[index]] = [newAlbums[index], newAlbums[index - 1]];
    } else if (direction === 'down' && index < newAlbums.length - 1) {
      [newAlbums[index + 1], newAlbums[index]] = [newAlbums[index], newAlbums[index + 1]];
    }
    setAlbums(newAlbums);
  };

  // Export Album Manager Config to TXT
  const handleExportConfig = () => {
    ensurePictureModesPersisted();

    let text = `==================================================\n`;
    text += `   STITCHDVR CONFIG FILE (${appDisplayVersion})\n`;
    text += `   Version: StitchDVR ${appDisplayVersion}\n`;
    text += `   Saved At: ${new Date().toLocaleString()}\n`;
    text += `==================================================\n\n`;

    // Export Settings
    text += `[Settings]\n`;
    
    // Automatically export all Video Studio, Stitch DVR, player, UI, and engine settings (exclude raw flags string to avoid collisions with [Flags] and exclude large cover thumbnail blobs)
    const settingsKeys = safeLocalStorage.getKeys().filter(key => 
      ((key.startsWith('stitch_dvr_') && key !== 'stitch_dvr_flags') ||
        key.startsWith('stitch_player_') ||
        key.startsWith('stitch_list_') ||
        key.startsWith('stitch_thumb_') ||
        key.startsWith('engine_task_') ||
        key === 'stitch_album_view_mode' ||
        key === 'stitch_album_groups' ||
        key === 'pictureDuration') &&
      !key.startsWith('stitch_album_thumb_')
    );
    
    settingsKeys.sort().forEach(key => {
      const val = safeLocalStorage.getItem(key);
      if (val !== null) {
        text += `${key}=${val}\n`;
      }
    });
    text += `\n`;

    // Export Flags
    const allFlags: Flag[] = flags && flags.length > 0 ? flags : (() => {
      try {
        const saved = safeLocalStorage.getItem('stitch_dvr_flags');
        return saved ? JSON.parse(saved) : [];
      } catch { return []; }
    })();

    if (allFlags.length > 0) {
      text += `[Flags]\n`;
      allFlags.forEach(f => {
        text += `Flag=${JSON.stringify(f)}\n`;
      });
      text += `\n`;
    }

    // Export Media Rotations
    const mediaRotations = getMediaRotations();
    if (Object.keys(mediaRotations).length > 0) {
      text += `[MediaRotations]\n`;
      Object.entries(mediaRotations).forEach(([fileKey, rot]) => {
        if (rot) {
          text += `${fileKey}=${rot}\n`;
        }
      });
      text += `\n`;
    }

    // Export Media Database (V22.4d3 Hyper Fast Album Loading & Checksum Cache)
    const mediaLines = exportMediaDatabaseLines();
    if (mediaLines.length > 0) {
      text += `[MediaDatabase]\n`;
      mediaLines.forEach(line => {
        text += `${line}\n`;
      });
      text += `\n`;
    }
    
    albums.forEach(album => {
      text += `[Album: ${album.name}]\n`;
      if (isYouTubeAlbum(album)) {
        text += `Kind=youtube\n`;
        text += `YouTubeJson=${JSON.stringify({
          linkedSources: album.linkedSources || [],
          videos: album.videos || [],
          stitch: album.stitch !== undefined ? album.stitch : true,
          hideShorts: Boolean(album.hideShorts),
          watchFilter: album.watchFilter || 'all',
        })}\n\n`;
        return;
      }
      if (album.stitch !== undefined) {
        text += `Stitch=${album.stitch}\n`;
      }
      if (album.includePhotos !== undefined) {
        text += `IncludePhotos=${album.includePhotos}\n`;
      }
      if (album.includeVideos !== undefined) {
        text += `IncludeVideos=${album.includeVideos}\n`;
      }
      if (album.scanStats) {
        if (album.scanStats.totalFiles !== undefined) text += `ScanStats_TotalFiles=${album.scanStats.totalFiles}\n`;
        if (album.scanStats.totalVideos !== undefined) text += `ScanStats_TotalVideos=${album.scanStats.totalVideos}\n`;
        if (album.scanStats.totalPhotos !== undefined) text += `ScanStats_TotalPhotos=${album.scanStats.totalPhotos}\n`;
        if (album.scanStats.totalFolders !== undefined) text += `ScanStats_TotalFolders=${album.scanStats.totalFolders}\n`;
        if (album.scanStats.totalBytes !== undefined) text += `ScanStats_TotalBytes=${album.scanStats.totalBytes}\n`;
        if (album.scanStats.totalDurationSec !== undefined) text += `ScanStats_TotalDurationSec=${album.scanStats.totalDurationSec}\n`;
        if (album.scanStats.earliestTimestamp !== undefined) text += `ScanStats_EarliestTimestamp=${album.scanStats.earliestTimestamp}\n`;
        if (album.scanStats.latestTimestamp !== undefined) text += `ScanStats_LatestTimestamp=${album.scanStats.latestTimestamp}\n`;
        if (album.scanStats.scanDurationMs !== undefined) text += `ScanStats_ScanDurationMs=${album.scanStats.scanDurationMs}\n`;
        if (album.scanStats.lastScannedTimestamp !== undefined) text += `ScanStats_LastScanned=${album.scanStats.lastScannedTimestamp}\n`;
      }
      album.directories.forEach(dir => {
        text += `${dir}\n`;
      });
      text += `\n`;
    });
    
    const filename = generateConfigExportFilename(albums, appDisplayVersion);
    void exportConfigTxtWithToast(filename, text);
  };

  // Import Album Manager Config from TXT
  const handleImportConfig = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;
      
      const lines = text.split('\n');
      const parsedAlbums: Album[] = [];
      const parsedFlags: Flag[] = [];
      const parsedSettings: Record<string, string> = {};
      const parsedRotations: Record<string, number> = {};
      const parsedMediaDbEntries: string[] = [];
      let currentSection: 'album' | 'settings' | 'rotations' | 'flags' | 'mediadatabase' | null = null;
      let currentAlbum: {
        name: string;
        kind?: 'local' | 'youtube';
        youtubeJson?: string;
        directories: string[];
        stitch?: boolean;
        includePhotos?: boolean;
        includeVideos?: boolean;
        scanStats?: AlbumScanStats;
      } | null = null;
      let hasSettings = false;

      const pushCurrentAlbum = () => {
        if (currentAlbum) {
          if (currentAlbum.kind === 'youtube' && currentAlbum.youtubeJson) {
            try {
              const yt = JSON.parse(currentAlbum.youtubeJson);
              parsedAlbums.push({
                id: `album_${Date.now()}_parsed_${Math.random().toString(36).substring(2, 9)}`,
                name: currentAlbum.name,
                kind: 'youtube',
                directories: [],
                includeSubfolders: false,
                linkedSources: Array.isArray(yt.linkedSources) ? yt.linkedSources : [],
                videos: Array.isArray(yt.videos) ? yt.videos : [],
                stitch: yt.stitch !== undefined ? Boolean(yt.stitch) : true,
                hideShorts: Boolean(yt.hideShorts),
                watchFilter: yt.watchFilter || 'all',
              });
              currentAlbum = null;
              return;
            } catch {}
          }
          parsedAlbums.push({
            id: `album_${Date.now()}_parsed_${Math.random().toString(36).substring(2, 9)}`,
            name: currentAlbum.name,
            directories: Array.from(new Set(currentAlbum.directories)).sort((a, b) => b.localeCompare(a)),
            includeSubfolders: true,
            stitch: currentAlbum.stitch !== undefined ? currentAlbum.stitch : true,
            includePhotos: currentAlbum.includePhotos ?? true,
            includeVideos: currentAlbum.includeVideos ?? true,
            scanStats: currentAlbum.scanStats,
          });
          currentAlbum = null;
        }
      };
      
      lines.forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('==')) return;
        
        // Detect Settings section
        if (trimmed.match(/^\[Settings\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'settings';
          hasSettings = true;
          return;
        }

        // Detect Flags section
        if (trimmed.match(/^\[Flags\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'flags';
          return;
        }

        // Detect MediaRotations section
        if (trimmed.match(/^\[MediaRotations\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'rotations';
          hasSettings = true;
          return;
        }

        // Detect MediaDatabase section (V22.4d3)
        if (trimmed.match(/^\[MediaDatabase\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'mediadatabase';
          hasSettings = true;
          return;
        }

        // Detect section header: matches [Album: My Trip] or [My Trip]
        const albumMatch = trimmed.match(/^\[(?:Album:\s*)?([^\]]+)\]$/i);
        if (albumMatch) {
          pushCurrentAlbum();
          currentSection = 'album';
          currentAlbum = {
            name: albumMatch[1].trim(),
            directories: []
          };
        } else if (currentSection === 'album' && currentAlbum) {
          if (trimmed.toLowerCase().startsWith('kind=')) {
            const val = trimmed.split('=')[1]?.trim().toLowerCase();
            currentAlbum.kind = val === 'youtube' ? 'youtube' : 'local';
          } else if (trimmed.toLowerCase().startsWith('youtubejson=')) {
            currentAlbum.youtubeJson = trimmed.substring(12).trim();
          } else if (trimmed.toLowerCase().startsWith('stitch=')) {
            const val = trimmed.split('=')[1]?.trim();
            currentAlbum.stitch = val?.toLowerCase() !== 'false';
          } else if (trimmed.toLowerCase().startsWith('includephotos=')) {
            const val = trimmed.split('=')[1]?.trim();
            currentAlbum.includePhotos = val?.toLowerCase() === 'true';
          } else if (trimmed.toLowerCase().startsWith('includevideos=')) {
            const val = trimmed.split('=')[1]?.trim();
            currentAlbum.includeVideos = val?.toLowerCase() === 'true';
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalfiles=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalFiles: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalvideos=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalVideos: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalphotos=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalPhotos: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalfolders=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalFolders: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalbytes=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalBytes: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totaldurationsec=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalDurationSec: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_earliesttimestamp=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), earliestTimestamp: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_latesttimestamp=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), latestTimestamp: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_scandurationms=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), scanDurationMs: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_lastscanned=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), lastScannedTimestamp: val };
            }
          } else {
            let dirPath = trimmed;
            if (/^[a-zA-Z]$/.test(dirPath)) {
              dirPath = dirPath.toUpperCase() + ":\\";
            } else if (/^[a-zA-Z]:$/.test(dirPath)) {
              dirPath = dirPath.toUpperCase() + "\\";
            }
            currentAlbum.directories.push(dirPath);
          }
        } else if (currentSection === 'flags') {
          try {
            let flagJson = trimmed;
            if (trimmed.toLowerCase().startsWith('flag=')) {
              flagJson = trimmed.substring(5).trim();
            }
            const parsedFlag = JSON.parse(flagJson) as Flag;
            if (parsedFlag && parsedFlag.name && typeof parsedFlag.start === 'number') {
              parsedFlags.push(parsedFlag);
            }
          } catch (err) {
            console.warn("Could not parse flag line:", trimmed, err);
          }
        } else if (currentSection === 'settings') {
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            const k = trimmed.substring(0, eqIdx).trim();
            const v = trimmed.substring(eqIdx + 1).trim();
            if (k) {
              parsedSettings[k] = v;
              hasSettings = true;
            }
          }
        } else if (currentSection === 'rotations') {
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            const fileKey = trimmed.substring(0, eqIdx).trim();
            const rotVal = parseInt(trimmed.substring(eqIdx + 1).trim(), 10) || 0;
            if (fileKey) {
              parsedRotations[fileKey] = rotVal;
              hasSettings = true;
            }
          }
        } else if (currentSection === 'mediadatabase') {
          if (trimmed.startsWith('MediaEntry=')) {
            const entryJson = trimmed.substring(11).trim();
            if (entryJson) {
              parsedMediaDbEntries.push(entryJson);
              hasSettings = true;
            }
          }
        }
      });
      
      // push final album if exists
      pushCurrentAlbum();
      
      if (parsedAlbums.length > 0 || hasSettings || parsedFlags.length > 0) {
        setImportData({
          parsedAlbums,
          hasSettings,
          parsedFlags,
          parsedSettings,
          parsedRotations,
          parsedMediaDbEntries,
        });
      } else {
        console.warn("Could not find any album configurations, flags, or settings in the selected TXT file.");
      }
    };
    reader.readAsText(file);
    // Reset file input
    if (importFileRef.current) importFileRef.current.value = '';
  };

  // Scrub timeline calculations over the downsampled chronological scrub index
  const handleScrubMove = (
    e: React.MouseEvent<HTMLDivElement>,
    albumId: string,
    scrubEntries: AlbumScrubSample[],
    totalCount: number,
    liveVideos: VideoFile[] = []
  ) => {
    if (scrubEntries.length === 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percent = Math.min(Math.max(0, x / rect.width), 1);

    setHoveredAlbumId(albumId);
    setScrubPercent(percent);

    const scaledPos = percent * scrubEntries.length;
    const index = Math.min(Math.floor(scaledPos), scrubEntries.length - 1);
    const intraFraction = Math.min(0.995, Math.max(0, scaledPos - index));
    const sample = scrubEntries[index];
    const effectiveTotal = Math.max(scrubEntries.length, totalCount);

    let matchedLive: VideoFile | null = null;
    if (liveVideos.length > 0 && sample) {
      // Fast approximate lookup first (O(1)), falling back to id check only if needed
      const approxIdx = Math.min(
        liveVideos.length - 1,
        Math.round((index / Math.max(1, scrubEntries.length - 1)) * (liveVideos.length - 1))
      );
      if (liveVideos[approxIdx]?.id === sample.id) {
        matchedLive = liveVideos[approxIdx];
      } else {
        matchedLive = liveVideos.find((v) => v.id === sample.id) || null;
      }
    } else if (bgLoadedAlbumVideosRef.current[albumId]?.length && sample) {
      const bgVids = bgLoadedAlbumVideosRef.current[albumId];
      const approxIdx = Math.min(
        bgVids.length - 1,
        Math.round((index / Math.max(1, scrubEntries.length - 1)) * (bgVids.length - 1))
      );
      if (bgVids[approxIdx]?.id === sample.id) {
        matchedLive = bgVids[approxIdx];
      }
    }

    setHoverValueRef((prev) => (prev?.id === matchedLive?.id ? prev : matchedLive));
    setHoverSampleMeta((prev) =>
      prev &&
      prev.albumId === albumId &&
      prev.index === index &&
      prev.total === effectiveTotal &&
      (sample.isPhoto || Math.abs(prev.intraFraction - intraFraction) < 0.01)
        ? prev
        : {
            albumId,
            sample,
            index,
            total: effectiveTotal,
            intraFraction,
            liveFile: matchedLive ? (matchedLive.file as unknown as File) : null,
          }
    );

    if (matchedLive) {
      ThumbnailPrioritization.tagPriorityId(matchedLive.id);
    }

    // Lazily decode the exact hovered frame if this clip is available locally and lacks a cached thumbnail
    if (hoverThumbTimerRef.current) {
      clearTimeout(hoverThumbTimerRef.current);
      hoverThumbTimerRef.current = null;
    }
    const existingThumb =
      albumVideoThumbCache[albumId]?.[sample.id] || sample.thumbUrl;
    const isYt = Boolean(sample.youtubeVideoId);
    const failKey = `${albumId}:${sample.id}`;
    if (
      !existingThumb &&
      !isYt &&
      matchedLive?.file &&
      !hoverThumbFailedRef.current.has(failKey) &&
      !isThumbDecoderBusy()
    ) {
      const targetVid = matchedLive;
      const targetSampleId = sample.id;
      hoverThumbTimerRef.current = setTimeout(() => {
        hoverThumbTimerRef.current = null;
        if (isThumbDecoderBusy()) return;
        const f = targetVid.file as unknown as File;
        const dur = targetVid.duration || 3;
        const seekTime = isPhoto(f)
          ? undefined
          : dur > 2
          ? Math.min(dur * 0.25, 4)
          : Math.max(0.1, dur * 0.5);
        generateThumb(f, 2, seekTime, 'visible')
          .then((thumb) => {
            if (thumb && thumb.startsWith('data:')) {
              const updated = appendAlbumPersistedThumb(albumId, thumb, {
                sampleKey: `${targetVid.id || targetVid.relativePath || targetVid.name}_${targetVid.size || 0}`,
                videoId: targetSampleId,
              });
              setFilmstripCache((prev) => ({ ...prev, [albumId]: updated.stripThumbs }));
              setAlbumVideoThumbCache((prev) => ({ ...prev, [albumId]: updated.videoThumbs }));
              if (updated.scrubSamples && updated.scrubSamples.length > 0) {
                setAlbumScrubIndexCache((prev) => ({
                  ...prev,
                  [albumId]: {
                    samples: updated.scrubSamples!,
                    totalCount: updated.scrubTotalCount || updated.scrubSamples!.length,
                  },
                }));
              }
            } else {
              hoverThumbFailedRef.current.add(failKey);
            }
          })
          .catch(() => {
            hoverThumbFailedRef.current.add(failKey);
          });
      }, 180);
    }

    // Position tooltip nicely above the enlarged track bar (~185px tall tooltip)
    setHoverPosition({
      x: e.clientX,
      y: Math.max(12, rect.top - 182),
    });
  };

  const handleScrubLeave = () => {
    if (hoverThumbTimerRef.current) {
      clearTimeout(hoverThumbTimerRef.current);
      hoverThumbTimerRef.current = null;
    }
    setHoveredAlbumId(null);
    setHoverValueRef(null);
    setHoverSampleMeta(null);
    setHoverPosition(null);
  };

  return (
    <div id="album-manager-view" className="flex flex-col h-full overflow-hidden select-none text-zinc-100 bg-zinc-950">
      
      {/* Upper Control Bar */}
      <div data-font-group="modal_headers" className={`flex flex-col gap-4 bg-zinc-900/60 border-b border-zinc-800/80 rounded-t-2xl font-group-hover-highlight ${isMobileView ? "p-3" : "p-5"}`}>
        {!isMobileView && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-blue-500/10 rounded-lg border border-blue-500/20 shrink-0">
                <Library className="w-5 h-5 text-blue-400" />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <div>
                  <h3 className="text-base font-bold text-white uppercase tracking-wider font-mono">Stitch DVR Album Library</h3>
                  <p className="text-zinc-400 text-xs mt-0.5 select-text">Manage folders, configure playback timelines, and stream vacation logs.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono">
                  <div
                    className="flex items-baseline gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950/90 border border-zinc-800/90"
                    title="Total albums in your library"
                  >
                    <span className="text-sm font-bold text-white tabular-nums">
                      {libraryTotals.albums.toLocaleString()}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                      {libraryTotals.albums === 1 ? 'Album' : 'Albums'}
                    </span>
                  </div>
                  <div
                    className="flex items-baseline gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950/90 border border-blue-500/30"
                    title="Total videos indexed across all albums"
                  >
                    <span className="text-sm font-bold text-blue-300 tabular-nums">
                      {libraryTotals.videos.toLocaleString()}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-blue-400/80">
                      {libraryTotals.videos === 1 ? 'Video' : 'Videos'}
                    </span>
                  </div>
                  <div
                    className="flex items-baseline gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950/90 border border-amber-500/30"
                    title="Total photos indexed across all albums"
                  >
                    <span className="text-sm font-bold text-amber-300 tabular-nums">
                      {libraryTotals.photos.toLocaleString()}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-amber-400/80">
                      {libraryTotals.photos === 1 ? 'Photo' : 'Photos'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="flex flex-wrap items-center gap-2 font-medium">
              <button
                onClick={handleExportConfig}
                className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs transition-colors cursor-pointer active:scale-95"
                title="Save current Album directories layout to TXT"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Export Config (TXT)</span>
              </button>

              <input 
                type="file" 
                ref={importFileRef}
                onChange={handleImportConfig}
                accept=".txt"
                className="hidden" 
              />
              <button
                onClick={() => importFileRef.current?.click()}
                className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs transition-colors cursor-pointer active:scale-95"
                title="Load directory mapping lists from a TXT file"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Import Config (TXT)</span>
              </button>

              {isLlmConnected && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setAiReviewAutoRun(true);
                      setAiReviewOpen(true);
                    }}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-500/40 text-xs transition-colors cursor-pointer active:scale-95"
                    title="Analyze folder hierarchy in one batch prompt to infer missing GPS coordinates"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Calculate GPS with AI</span>
                  </button>
                  {aiSavedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAiReviewAutoRun(false);
                        setAiReviewOpen(true);
                      }}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-cyan-200 border border-cyan-500/30 text-xs transition-colors cursor-pointer active:scale-95"
                      title="Review or delete saved AI-calculated folder GPS entries"
                    >
                      <span>Review Calculated GPS</span>
                      <span className="text-[10px] font-mono text-cyan-300 tabular-nums">
                        {aiSavedCount}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (aiGpsScopeVideos.length > 0) {
                        registerEngineVideos(aiGpsScopeVideos);
                      }
                      setAiDashboardOpen(true);
                    }}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-cyan-200 border border-cyan-500/30 text-xs transition-colors cursor-pointer active:scale-95"
                    title="Open AI GPS Dashboard, Pin Manager (ExifTool batch save), and GPS Historian"
                  >
                    <Activity className="w-3.5 h-3.5 text-cyan-300" />
                    <span>AI Dashboard</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Creation Input Bar, View Selector, Search & Hard Drive Pre-authorization */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            {!isMobileView ? (
              <div className="flex flex-wrap items-center gap-3 flex-grow min-w-0">
                {/* Creation Form with Local / YouTube Album Switcher */}
                <form onSubmit={handleCreateAlbum} className="flex items-center gap-1.5 max-w-md w-full shrink-0">
                  <div className="flex items-center bg-zinc-950 p-0.5 rounded-lg border border-zinc-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => setNewAlbumKind('local')}
                      className={`px-2 py-1 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                        newAlbumKind === 'local'
                          ? 'bg-blue-600 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                      title="Create a Local Filesystem Album"
                    >
                      Local
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewAlbumKind('youtube')}
                      className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                        newAlbumKind === 'youtube'
                          ? 'bg-red-600 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                      title="Create a YouTube Album"
                    >
                      <Youtube className="w-3 h-3" />
                      <span>YouTube</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder={
                      newAlbumKind === 'youtube'
                        ? 'New YouTube Album name...'
                        : 'Create album... (e.g. Hawaii Summer 2026)'
                    }
                    value={newAlbumName}
                    onChange={(e) => setNewAlbumName(e.target.value)}
                    className="flex-grow bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500 min-w-0"
                  />
                  <button
                    type="submit"
                    className={`font-medium text-xs px-3 py-1.5 rounded-lg transition-colors border flex items-center gap-1 cursor-pointer active:scale-95 whitespace-nowrap shrink-0 text-white ${
                      newAlbumKind === 'youtube'
                        ? 'bg-red-600 hover:bg-red-500 border-red-500'
                        : 'bg-blue-600 hover:bg-blue-500 border-blue-500'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ New Album</span>
                  </button>
                </form>

                {/* Category Filter Tabs: All | Local Albums | YouTube Albums */}
                <div className="flex items-center bg-zinc-950 p-1 rounded-xl border border-zinc-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAlbumCategoryTab('all')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      albumCategoryTab === 'all'
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    All ({albums.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlbumCategoryTab('local')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      albumCategoryTab === 'local'
                        ? 'bg-blue-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Local Albums ({albums.filter((a) => !isYouTubeAlbum(a)).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlbumCategoryTab('youtube')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      albumCategoryTab === 'youtube'
                        ? 'bg-red-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Youtube className="w-3 h-3" />
                    <span>YouTube Albums ({albums.filter(isYouTubeAlbum).length})</span>
                  </button>
                </div>

                {/* YouTube Search Trigger */}
                <button
                  type="button"
                  onClick={() => setShowYouTubeSearch(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-950/50 hover:bg-red-600 text-red-200 hover:text-white border border-red-700/50 text-xs font-bold transition-colors cursor-pointer shrink-0"
                  title="Search YouTube or paste a YouTube URL to Play Now or add to Albums"
                >
                  <Youtube className="w-3.5 h-3.5" />
                  <span>YouTube Search</span>
                </button>

                {/* Dividing Line */}
                <div className="h-6 w-px bg-zinc-800 shrink-0 mx-0.5" />

                {/* View Selection: Detailed | List | Thumbnail */}
                <div className="flex items-center bg-zinc-950 p-1 rounded-xl border border-zinc-800 shrink-0 shadow-inner">
                  <button
                    type="button"
                    onClick={() => setAlbumViewMode('detailed')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      albumViewMode === 'detailed'
                        ? 'bg-blue-600 text-white shadow-sm font-semibold'
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                    }`}
                    title="Detailed View (Timeline scrubbers & full action cards)"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Detailed</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlbumViewMode('list')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      albumViewMode === 'list'
                        ? 'bg-blue-600 text-white shadow-sm font-semibold'
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                    }`}
                    title="List View (Windows Explorer-style detail lines with optional filmstrips)"
                  >
                    <List className="w-3.5 h-3.5" />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlbumViewMode('thumbnail')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      albumViewMode === 'thumbnail'
                        ? 'bg-blue-600 text-white shadow-sm font-semibold'
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                    }`}
                    title="Thumbnail View (Card boxes with groups, custom sorting and size sliders)"
                  >
                    <Grid className="w-3.5 h-3.5" />
                    <span>Thumbnail</span>
                  </button>
                </div>

                {/* Dividing Line */}
                <div className="h-6 w-px bg-zinc-800 shrink-0 mx-0.5" />

                {/* Real-Time Multi-Word Search with Clear Button */}
                <div className="relative flex items-center min-w-[190px] max-w-xs flex-grow">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search albums... (any words)"
                    value={albumSearchInput}
                    onChange={(e) => setAlbumSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setAlbumSearchQuery(albumSearchInput);
                      }
                    }}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500 transition-colors"
                  />
                  {albumSearchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setAlbumSearchInput('');
                        setAlbumSearchQuery('');
                      }}
                      className="absolute right-2 text-zinc-500 hover:text-zinc-300 transition-colors p-0.5 cursor-pointer"
                      title="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Subtle Low-Priority Idle Indexer Status Chip with Pause/Resume */}
                {albums.length > 0 && (() => {
                  const { thumbReadyCount, totalMissingCells } = thumbReadiness;
                  const isWorking = idleScanStatus.state === 'working';
                  const isUserPaused = idleScanStatus.state === 'paused_user' || idleScanPaused;
                  const isInteractionPaused = idleScanStatus.state === 'paused_interaction';
                  const allActuallyReady = thumbReadyCount >= albums.length && totalMissingCells === 0;
                  const tierLabel =
                    idleScanStatus.tier === 'loaded'
                      ? 'Loaded'
                      : idleScanStatus.tier === 'hover'
                      ? 'Focus'
                      : idleScanStatus.tier === 'visible'
                      ? 'Visible'
                      : 'Off-screen';
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setIdleScanPaused((p) => {
                          if (p) {
                            // Resume fresh without stale cooldowns or failure latches
                            albumScanCooldownRef.current.clear();
                            albumThumbCooldownRef.current.clear();
                            scrubSlotFailCountRef.current.clear();
                            setScrubSlotFailTick((t) => t + 1);
                          }
                          return !p;
                        });
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono shrink-0 transition-colors cursor-pointer max-w-[290px] ${
                        isUserPaused
                          ? 'bg-zinc-950/70 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                          : isWorking
                          ? 'bg-emerald-950/40 border-emerald-700/40 text-emerald-300 hover:bg-emerald-950/60'
                          : isInteractionPaused
                          ? 'bg-amber-950/30 border-amber-800/40 text-amber-300/90 hover:bg-amber-950/50'
                          : allActuallyReady
                          ? 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          : 'bg-amber-950/30 border-amber-700/40 text-amber-200 hover:bg-amber-950/50'
                      }`}
                      title={
                        isUserPaused
                          ? 'Background album indexing & thumbnail caching is paused. Click to resume and re-check any missing thumbnails.'
                          : `Album thumbnail priority: missing visible scrubber slots first (Loaded → Focus → Visible → Off-screen), then remaining scrub stops. ${thumbReadyCount}/${albums.length} albums complete${totalMissingCells > 0 ? `, ${totalMissingCells} empty cell${totalMissingCells === 1 ? '' : 's'} remaining` : ''}. Click to pause.`
                      }
                    >
                      {isUserPaused ? (
                        <Pause className="w-3 h-3 shrink-0" />
                      ) : isWorking ? (
                        <Database className="w-3 h-3 shrink-0 animate-pulse" />
                      ) : (
                        <Database className="w-3 h-3 shrink-0 opacity-75" />
                      )}
                      <span className="truncate">
                        {isUserPaused
                          ? `Idle Sync Off (${thumbReadyCount}/${albums.length})`
                          : isWorking && idleScanStatus.albumName
                          ? `${tierLabel}: ${idleScanStatus.albumName}`
                          : isInteractionPaused
                          ? `Paused (${thumbReadyCount}/${albums.length})`
                          : idleScanStatus.state === 'done' && allActuallyReady
                          ? `All Ready (${thumbReadyCount}/${albums.length})`
                          : totalMissingCells > 0
                          ? `Filling Thumbs (${thumbReadyCount}/${albums.length} · ${totalMissingCells} empty)`
                          : `Thumbs ${thumbReadyCount}/${albums.length}`}
                      </span>
                    </button>
                  );
                })()}
              </div>
            ) : (
              <button
                onClick={() => {
                  const name = safePrompt("Enter new album name:");
                  if (name && name.trim()) {
                    const newAlbum: Album = {
                      id: `album_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
                      name: name.trim(),
                      directories: [],
                      includeSubfolders: true
                    };
                    setAlbums([...albums, newAlbum]);
                  }
                }}
                className="bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm w-full py-2.5 rounded-xl transition-colors border border-blue-500 flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <Plus className="w-5 h-5" />
                <span>Add New Album</span>
              </button>
            )}

            {/* Hard Drive Access section positioned directly to the right */}
            {!isMobileView && (
              <div className="relative shrink-0">
                {highlightDriveAuth && !isDesktopMode && (
                  <div 
                    className="absolute -top-11 left-1/2 -translate-x-1/2 bg-blue-600 text-white text-[11px] font-bold px-3 py-1 rounded-lg shadow-[0_0_15px_rgba(59,130,246,0.5)] flex items-center gap-1.5 animate-bounce z-10 whitespace-nowrap border border-blue-400 select-none"
                    onClick={() => onClearHighlightDriveAuth?.()}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-100 animate-pulse" />
                    <span>Hint: Authorize Drives Here</span>
                    <div className="absolute left-1/2 -translate-x-1/2 -bottom-1 w-2.5 h-2.5 bg-blue-600 border-r border-b border-blue-400 rotate-45" />
                  </div>
                )}
                <DriveAuthBar
                  authorizedDrives={authorizedDrives}
                  expiredDrives={expiredDrives}
                  albums={albums}
                  isDesktopMode={isDesktopMode}
                  systemDrives={systemDrives}
                  isScanningDrives={isScanningDrives}
                  onRescanDrives={onRescanDrives}
                  highlight={!isDesktopMode && highlightDriveAuth}
                  onAuthorizeDrive={(letter) => onAuthorizeDrive ? onAuthorizeDrive(letter) : undefined}
                  onOpenDriveExplorer={(drv) =>
                    window.dispatchEvent(
                      new CustomEvent('stitch-open-drive-explorer', { detail: { drive: drv } })
                    )
                  }
                  onInteract={() => onClearHighlightDriveAuth?.()}
                  className="self-start lg:self-auto"
                />
              </div>
            )}
          </div>

          {/* Secondary View Controls Bar for List and Thumbnail Views */}
          {!isMobileView && albumViewMode === 'list' && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-zinc-800/60 text-xs">
              <div className="flex items-center gap-4 flex-wrap">
                {/* Toggle Filmstrip */}
                <label className="flex items-center gap-2 cursor-pointer select-none bg-zinc-950 px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 transition-colors">
                  <input
                    type="checkbox"
                    checked={listShowFilmstrip}
                    onChange={(e) => setListShowFilmstrip(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 text-blue-600 focus:ring-0 focus:ring-offset-0 cursor-pointer"
                  />
                  <span className="text-zinc-300 font-medium">Show Filmstrip Column</span>
                </label>

                {/* Filmstrip Height Slider (if ON) */}
                {listShowFilmstrip && (
                  <div className="flex items-center gap-2.5 bg-zinc-950 px-3 py-1 rounded-lg border border-zinc-800">
                    <span className="text-zinc-400 font-mono text-[11px]">Filmstrip Height:</span>
                    <input
                      type="range"
                      min={32}
                      max={320}
                      step={8}
                      value={listFilmstripHeight}
                      onChange={(e) => setListFilmstripHeight(parseInt(e.target.value, 10))}
                      className="w-28 accent-blue-500 cursor-pointer"
                    />
                    <span className="text-blue-400 font-mono text-[11px] min-w-[42px]">{listFilmstripHeight}px</span>
                  </div>
                )}
              </div>

              {/* Sort Controls */}
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className="text-zinc-400">Sort:</span>
                <select
                  value={listSortKey}
                  onChange={(e) => setListSortKey(e.target.value as any)}
                  className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-300 focus:outline-none focus:border-blue-500 cursor-pointer text-xs"
                >
                  <option value="name">Name</option>
                  <option value="created">Date Created</option>
                  <option value="modified">Last Modified</option>
                  <option value="earliest">Earliest Media</option>
                  <option value="latest">Latest Media</option>
                  <option value="size">Size</option>
                  <option value="photos">Photos Count</option>
                  <option value="videos">Videos Count</option>
                </select>
                <button
                  type="button"
                  onClick={() => setListSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                  className="bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-zinc-300 font-bold transition-colors cursor-pointer"
                  title={`Sort ${listSortDir === 'asc' ? 'Ascending' : 'Descending'}`}
                >
                  {listSortDir === 'asc' ? '▲ ASC' : '▼ DESC'}
                </button>
              </div>
            </div>
          )}

          {!isMobileView && albumViewMode === 'thumbnail' && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-zinc-800/60 text-xs">
              <div className="flex items-center gap-3.5 flex-wrap">
                {/* Thumbnail Size Slider */}
                <div className="flex items-center gap-2 bg-zinc-950 px-3 py-1 rounded-lg border border-zinc-800">
                  <span className="text-zinc-400 font-mono text-[11px]">Box Size:</span>
                  <input
                    type="range"
                    min={140}
                    max={360}
                    step={10}
                    value={thumbCardSize}
                    onChange={(e) => setThumbCardSize(parseInt(e.target.value, 10))}
                    className="w-24 accent-blue-500 cursor-pointer"
                  />
                  <span className="text-blue-400 font-mono text-[11px] min-w-[42px]">{thumbCardSize}px</span>
                </div>

                {/* Spacing Slider */}
                <div className="flex items-center gap-2 bg-zinc-950 px-3 py-1 rounded-lg border border-zinc-800">
                  <span className="text-zinc-400 font-mono text-[11px]">Padding:</span>
                  <input
                    type="range"
                    min={6}
                    max={32}
                    step={2}
                    value={thumbCardPadding}
                    onChange={(e) => setThumbCardPadding(parseInt(e.target.value, 10))}
                    className="w-20 accent-blue-500 cursor-pointer"
                  />
                  <span className="text-blue-400 font-mono text-[11px] min-w-[32px]">{thumbCardPadding}px</span>
                </div>

                {/* Add Group Button */}
                <button
                  type="button"
                  onClick={handleAddGroup}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 hover:border-zinc-700 transition-colors font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-blue-400" />
                  <span>Add Group</span>
                </button>
              </div>

              {/* Autosort & Sorting Controls */}
              <div className="flex items-center gap-3 font-mono text-[11px]">
                {/* Autosort Switch */}
                <button
                  type="button"
                  onClick={() => setThumbAutoSort(v => !v)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                    thumbAutoSort 
                      ? 'bg-blue-950/40 border-blue-800/60 text-blue-300' 
                      : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-400'
                  }`}
                  title={thumbAutoSort ? 'Autosort is ON. Dragging cards disables Autosort.' : 'Autosort is OFF (Manual Order). Click to enable Autosort.'}
                >
                  <RefreshCw className={`w-3 h-3 ${thumbAutoSort ? 'text-blue-400' : 'text-zinc-600'}`} />
                  <span>Autosort: {thumbAutoSort ? 'ON' : 'OFF'}</span>
                </button>

                {thumbAutoSort && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={thumbSortKey}
                      onChange={(e) => setThumbSortKey(e.target.value as any)}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-300 focus:outline-none focus:border-blue-500 cursor-pointer text-xs"
                    >
                      <option value="name">Name</option>
                      <option value="created">Created</option>
                      <option value="modified">Modified</option>
                      <option value="earliest">Earliest</option>
                      <option value="latest">Latest</option>
                      <option value="size">Size</option>
                      <option value="photos">Photos</option>
                      <option value="videos">Videos</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setThumbSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                      className="bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-300 font-bold transition-colors cursor-pointer"
                    >
                      {thumbSortDir === 'asc' ? '▲' : '▼'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div 
        ref={scrollContainerRef} 
        onScroll={handleAlbumScroll}
        onDragOver={handleContainerDragOver}
        onDragLeave={handleEndDrag}
        onDrop={handleEndDrag}
        className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0 bg-transparent overscroll-contain"
      >
        
        {albums.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl bg-zinc-900/20 border border-zinc-900 text-zinc-500 max-w-md mx-auto mt-8">
            <FolderHeart className="w-12 h-12 text-zinc-700 mb-3" />
            <span className="text-sm font-semibold text-zinc-400 block">No Albums Configured</span>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs">
              Type an album name above, or import an existing TXT file containing folders to build your custom loops.
            </p>
          </div>
        ) : filteredAlbums.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl bg-zinc-900/20 border border-zinc-900 text-zinc-500 max-w-md mx-auto mt-8">
            <Search className="w-10 h-10 text-zinc-650 mb-3" />
            <span className="text-sm font-semibold text-zinc-300 block">No Albums Matching Search</span>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs">
              No albums match any of your search keywords.
            </p>
            <button
              type="button"
              onClick={() => {
                setAlbumSearchInput('');
                setAlbumSearchQuery('');
              }}
              className="mt-4 px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
            >
              Clear Search
            </button>
          </div>
        ) : isMobileView ? (
          <div className="grid grid-cols-1 gap-3">
            {filteredAlbums.map((album) => (
              <SwipeableMobileAlbum
                key={album.id}
                album={album}
                stats={mobileStats[album.id]}
                onDelete={() => {
                  if (safeConfirm(`Delete album "${album.name}"?`)) {
                    setAlbums(albums.filter((a) => a.id !== album.id));
                    void deleteAlbumThumbRecord(album.id);
                    void deleteAlbumMediaCache(album.id);
                    void deleteAlbumGpsData(album.id);
                    safeLocalStorage.removeItem(`stitch_album_thumb_${album.id}`);
                  }
                }}
                onFileChange={handleMobileFileChange}
                onPlayAlbum={() => onPlayAlbum(album)}
                onOpenAlbum={() => onOpenAlbum(album)}
              />
            ))}
          </div>
        ) : albumViewMode === 'list' ? (
          /* Windows Explorer Style Detail List View */
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl overflow-x-auto shadow-sm select-none">
            <table className="w-full text-left border-collapse text-xs font-sans">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-950/80 text-[11px] font-mono text-zinc-400 select-none">
                  <th className="py-2.5 px-3 font-semibold w-24">Actions</th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'name') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('name'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Name</span>
                      {listSortKey === 'name' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'created') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('created'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-28 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Date Created</span>
                      {listSortKey === 'created' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'modified') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('modified'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-28 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Last Modified</span>
                      {listSortKey === 'modified' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'earliest') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('earliest'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-32 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Earliest Media</span>
                      {listSortKey === 'earliest' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'latest') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('latest'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-32 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Latest Media</span>
                      {listSortKey === 'latest' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'size') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('size'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-24 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Size</span>
                      {listSortKey === 'size' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'photos') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('photos'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-20 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Photos</span>
                      {listSortKey === 'photos' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  <th 
                    onClick={() => {
                      if (listSortKey === 'videos') setListSortDir(d => d === 'asc' ? 'desc' : 'asc');
                      else { setListSortKey('videos'); setListSortDir('asc'); }
                    }}
                    className="py-2.5 px-3 font-semibold cursor-pointer hover:text-white transition-colors w-20 whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Videos</span>
                      {listSortKey === 'videos' && (
                        <span className="text-blue-400 font-bold">{listSortDir === 'asc' ? '▲' : '▼'}</span>
                      )}
                    </div>
                  </th>
                  {listShowFilmstrip && (
                    <th className="py-2.5 px-3 font-semibold min-w-[220px]">Filmstrip</th>
                  )}
                  <th className="py-2.5 px-3 font-semibold w-24 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-805">
                {sortedListAlbums.map((album, idx) => {
                  const metrics = getAlbumMetrics(album);
                  return (
                    <tr 
                      key={album.id}
                      data-album-id={album.id}
                      ref={(el) => { albumCardRefs.current[album.id] = el as unknown as HTMLDivElement | null; }}
                      className={`hover:bg-blue-600/10 transition-colors group cursor-pointer ${
                        idx % 2 === 0 ? 'bg-zinc-900/30' : 'bg-zinc-950/30'
                      } ${hoveredAlbumIdUi === album.id && idleScanStatus.state === 'working' && idleScanStatus.albumId === album.id ? 'ring-1 ring-inset ring-emerald-500/35' : ''}`}
                      onDoubleClick={() => onOpenAlbum(album)}
                    >
                      {/* Action buttons */}
                      <td className="py-2 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPlayAlbum(album)}
                            className="p-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-400 border border-emerald-500/30 transition-colors cursor-pointer active:scale-95"
                            title="Play Album: goes on where you left off"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenAlbum(album)}
                            className="p-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/40 text-blue-400 border border-blue-500/30 transition-colors cursor-pointer active:scale-95"
                            title={isYouTubeAlbum(album) ? "Open Album" : "Open in Folders"}
                          >
                            <Library className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      {/* Name */}
                      <td className="py-2 px-3 font-medium text-white max-w-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          {isYouTubeAlbum(album) ? (
                            <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                          ) : (
                            <FolderClosed className="w-4 h-4 text-blue-400 shrink-0" />
                          )}
                          <span className="truncate font-semibold text-zinc-100" title={album.name}>
                            {album.name}
                          </span>
                          {isYouTubeAlbum(album) && (
                            <span className="px-1.5 py-0.2 rounded bg-red-500/15 border border-red-500/30 text-red-400 text-[9px] font-mono font-bold shrink-0">
                              YT
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Date Created */}
                      <td className="py-2 px-3 text-zinc-400 font-mono text-[11px] whitespace-nowrap">
                        {album.createdAt ? new Date(album.createdAt).toLocaleDateString() : 'N/A'}
                      </td>

                      {/* Last Modified */}
                      <td className="py-2 px-3 text-zinc-400 font-mono text-[11px] whitespace-nowrap">
                        {album.lastModified ? new Date(album.lastModified).toLocaleDateString() : 'N/A'}
                      </td>

                      {/* Earliest Media */}
                      <td className="py-2 px-3 text-zinc-400 font-mono text-[11px] whitespace-nowrap">
                        {metrics.earliest ? new Date(metrics.earliest).toLocaleDateString() : 'N/A'}
                      </td>

                      {/* Latest Media */}
                      <td className="py-2 px-3 text-zinc-400 font-mono text-[11px] whitespace-nowrap">
                        {metrics.latest ? new Date(metrics.latest).toLocaleDateString() : 'N/A'}
                      </td>

                      {/* Size (falls back to persisted scanStats when unloaded) */}
                      <td className="py-2 px-3 text-zinc-300 font-mono text-[11px] whitespace-nowrap">
                        {formatBytes(metrics.sizeTotal > 0 ? metrics.sizeTotal : (album.scanStats?.totalBytes || 0))}
                      </td>

                      {/* Photos Count (shows indexed photo count even when includePhotos is unchecked or unloaded) */}
                      <td className="py-2 px-3 text-zinc-300 font-mono text-[11px] whitespace-nowrap">
                        {metrics.photoCount > 0 ? (
                          metrics.photoCount
                        ) : album.scanStats && (album.scanStats.totalPhotos || 0) > 0 ? (
                          <span className="text-zinc-500" title="Photos found on disk (persisted)">
                            {album.scanStats.totalPhotos!.toLocaleString()}
                          </span>
                        ) : (
                          0
                        )}
                      </td>

                      {/* Videos Count (falls back to persisted scanStats when unloaded) */}
                      <td className="py-2 px-3 text-zinc-300 font-mono text-[11px] whitespace-nowrap">
                        {metrics.videoCount > 0 ? metrics.videoCount : (album.scanStats?.totalVideos || 0).toLocaleString()}
                      </td>

                      {/* Filmstrip Column (if enabled) */}
                      {listShowFilmstrip && (
                        <td className="py-1 px-3">
                          <div 
                            onMouseEnter={() => handleAlbumHoverStart(album.id)}
                            onMouseLeave={() => handleAlbumHoverEnd(album.id)}
                            className="flex items-stretch divide-x divide-zinc-900 bg-zinc-950 rounded-lg overflow-hidden border border-zinc-800/80 w-full min-w-[200px]"
                            style={{ height: `${listFilmstripHeight}px` }}
                          >
                            {(() => {
                              const thumbs = filmstripCache[album.id] || [];
                              if (thumbs.length === 0) {
                                const sampleVids = metrics.sortedVids.slice(0, 15);
                                if (sampleVids.length === 0) {
                                  return (
                                    <div className="w-full h-full flex items-center justify-center text-zinc-650 text-[10px] italic font-mono">
                                      No preview media
                                    </div>
                                  );
                                }
                                return sampleVids.map((v, i) => (
                                  <div key={i} className="flex-1 min-w-[18px] h-full relative overflow-hidden bg-zinc-950">
                                    {isPhoto(v.file as unknown as File) ? (
                                      <div className="w-full h-full flex items-center justify-center bg-amber-950/20">
                                        <ImageIcon className="w-2.5 h-2.5 text-amber-400/70" />
                                      </div>
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center bg-blue-950/20">
                                        <Play className="w-2.5 h-2.5 text-blue-400 opacity-60 fill-current" />
                                      </div>
                                    )}
                                  </div>
                                ));
                              }
                              return thumbs.slice(0, 16).map((src, i) => (
                                <div key={i} className="flex-1 min-w-[18px] h-full relative overflow-hidden bg-zinc-950">
                                  <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                                </div>
                              ));
                            })()}
                          </div>
                        </td>
                      )}

                      {/* Manage buttons */}
                      <td className="py-2 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setManagingAlbumDirsId(album.id)}
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer"
                            title="Source Folder Manager"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAlbum(album.id, album.name)}
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-red-900/40 text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                            title="Delete Album"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : albumViewMode === 'thumbnail' ? (
          /* Thumbnail View With Groups and Dynamic Sizing */
          <div className="space-y-6">
            {albumGroups
              .slice()
              .sort((a, b) => (a.order || 0) - (b.order || 0))
              .map((group, groupIdx) => {
                const groupAlbums = sortedThumbAlbums.filter(
                  (a) => (a.groupId || 'group_default') === group.id
                );
                const isEditingThisGroup = editingGroupId === group.id;

                return (
                  <div key={group.id} className="space-y-3">
                    {/* Visual Insertion Line Indicator (before) */}
                    {groupDropIndicator?.targetIndex === groupIdx && groupDropIndicator.position === 'before' && (
                      <div className="h-1.5 bg-blue-500 rounded-full my-2 shadow-[0_0_12px_rgba(59,130,246,0.9)] animate-pulse" />
                    )}

                    {/* Group Header Bar */}
                    <div 
                      draggable={true}
                      onDragStart={(e) => handleGroupDragStart(e, group.id)}
                      onDragOver={(e) => handleGroupHeaderDragOver(e, groupIdx)}
                      onDrop={(e) => handleGroupHeaderDrop(e, groupIdx)}
                      className="flex items-center justify-between bg-zinc-900/90 border border-zinc-800/90 rounded-xl px-3.5 py-2 select-none group/gh hover:border-zinc-700 transition-colors cursor-grab active:cursor-grabbing shadow-sm"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <GripVertical className="w-4 h-4 text-zinc-600 group-hover/gh:text-zinc-400 shrink-0" />
                        <button
                          type="button"
                          onClick={() => handleToggleGroupCollapse(group.id)}
                          className="p-1 rounded text-zinc-400 hover:text-white transition-colors cursor-pointer"
                          title={group.collapsed ? "Expand Group" : "Collapse Group"}
                        >
                          {group.collapsed ? (
                            <ChevronRight className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>

                        {isEditingThisGroup ? (
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={editingGroupNameText}
                              onChange={(e) => setEditingGroupNameText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleRenameGroup(group.id, editingGroupNameText);
                                if (e.key === 'Escape') setEditingGroupId(null);
                              }}
                              className="bg-zinc-950 border border-blue-500 rounded px-2 py-0.5 text-xs font-bold text-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleRenameGroup(group.id, editingGroupNameText)}
                              className="p-1 rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGroupId(null)}
                              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 
                              className="text-xs sm:text-sm font-bold text-white uppercase tracking-wider font-mono truncate cursor-pointer hover:text-blue-300"
                              onDoubleClick={() => {
                                setEditingGroupId(group.id);
                                setEditingGroupNameText(group.name);
                              }}
                              title="Double click to rename group"
                            >
                              {group.name}
                            </h3>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroupId(group.id);
                                setEditingGroupNameText(group.name);
                              }}
                              className="opacity-0 group-hover/gh:opacity-100 p-1 text-zinc-500 hover:text-zinc-200 transition-opacity cursor-pointer"
                              title="Rename Group"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                          </div>
                        )}

                        <span className="text-[10px] bg-zinc-800 text-zinc-400 font-mono px-2 py-0.5 rounded-full font-bold">
                          {groupAlbums.length}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {albumGroups.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteGroup(group.id)}
                            className="opacity-0 group-hover/gh:opacity-100 p-1 text-zinc-500 hover:text-red-400 transition-all cursor-pointer"
                            title="Delete Group"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Visual Insertion Line Indicator (after) */}
                    {groupDropIndicator?.targetIndex === groupIdx && groupDropIndicator.position === 'after' && (
                      <div className="h-1.5 bg-blue-500 rounded-full my-2 shadow-[0_0_12px_rgba(59,130,246,0.9)] animate-pulse" />
                    )}

                    {/* Group Albums Grid */}
                    {!group.collapsed && (
                      <div
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => handleCardDropOnGroup(e, group.id)}
                        className="transition-all"
                      >
                        {groupAlbums.length === 0 ? (
                          <div className="py-2.5 px-4 rounded-xl border border-dashed border-zinc-800/80 bg-zinc-950/20 text-zinc-500 text-xs font-mono flex items-center justify-between">
                            <span>Empty group • Drag thumbnail cards here</span>
                          </div>
                        ) : (
                          <div 
                            style={{
                              display: 'grid',
                              gridTemplateColumns: `repeat(auto-fill, minmax(${thumbCardSize}px, 1fr))`,
                              gap: `${thumbCardPadding}px`,
                            }}
                          >
                            {groupAlbums.map((album) => {
                              const metrics = getAlbumMetrics(album);
                              const coverUrl = getAlbumCoverUrl(album, metrics.sortedVids);
                              const thumbHeight = Math.round(thumbCardSize * 0.62);

                              return (
                                <div
                                  key={album.id}
                                  data-album-id={album.id}
                                  ref={(el) => { albumCardRefs.current[album.id] = el; }}
                                  draggable={true}
                                  onDragStart={(e) => handleCardDragStart(e, album.id)}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={(e) => handleCardDropOnGroup(e, group.id, album.id)}
                                  style={{
                                    contentVisibility: 'auto',
                                    containIntrinsicSize: `220px ${thumbHeight + 90}px`,
                                    contain: 'layout style paint',
                                  }}
                                  className={`bg-zinc-900 border hover:border-zinc-700 rounded-xl overflow-hidden shadow-sm flex flex-col group/card transition-colors relative select-none ${
                                    idleScanStatus.state === 'working' && idleScanStatus.albumId === album.id
                                      ? 'border-emerald-500/45'
                                      : 'border-zinc-850'
                                  }`}
                                >
                                  {/* Large Thumbnail Box */}
                                  <div 
                                    onMouseEnter={() => handleAlbumHoverStart(album.id)}
                                    onMouseLeave={() => handleAlbumHoverEnd(album.id)}
                                    className="w-full relative overflow-hidden bg-black flex items-center justify-center cursor-pointer group/thumb"
                                    style={{ height: `${thumbHeight}px` }}
                                    onClick={() => onOpenAlbum(album)}
                                  >
                                    {coverUrl ? (
                                      <img 
                                        src={coverUrl} 
                                        alt={album.name}
                                        loading="lazy"
                                        decoding="async"
                                        className="w-full h-full object-cover" 
                                      />
                                    ) : (
                                      <div className="flex flex-col items-center justify-center text-zinc-650 p-2">
                                        <FolderClosed className="w-8 h-8 mb-1" />
                                        <span className="text-[10px] font-mono">No Cover</span>
                                      </div>
                                    )}

                                    {/* Center Quick Play Overlay Button */}
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onPlayAlbum(album);
                                        }}
                                        className="p-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl shadow-emerald-950/80 active:scale-95 transition-transform"
                                        title="Play Album: goes on where you left off"
                                      >
                                        <Play className="w-4 h-4 fill-current" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenAlbum(album);
                                        }}
                                        className="p-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white shadow-xl shadow-blue-950/80 active:scale-95 transition-transform"
                                        title={isYouTubeAlbum(album) ? "Open Album" : "Open in Folders"}
                                      >
                                        <Library className="w-4 h-4" />
                                      </button>
                                    </div>

                                    {/* 20 Candidate Generator Trigger in Top Right */}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpen20CandidatePicker(album);
                                      }}
                                      className="absolute top-2 right-2 bg-zinc-950/80 hover:bg-blue-600 border border-zinc-700/80 hover:border-blue-400 text-zinc-300 hover:text-white px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold opacity-0 group-hover/card:opacity-100 transition-all flex items-center gap-1 cursor-pointer shadow-md"
                                      title="Roll 20 Random Thumbnails"
                                    >
                                      <Dices className="w-3 h-3" />
                                      <span>20</span>
                                    </button>
                                  </div>

                                  {/* Card Body Info */}
                                  <div className="p-2.5 flex flex-col justify-between flex-grow gap-1.5 font-sans">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <h4 className="text-xs font-bold text-white truncate" title={album.name}>
                                        {album.name}
                                      </h4>
                                      {isYouTubeAlbum(album) && (
                                        <span className="px-1.5 py-0.2 rounded bg-red-500/15 border border-red-500/30 text-red-400 text-[9px] font-mono font-bold shrink-0 flex items-center gap-0.5">
                                          <Youtube className="w-2.5 h-2.5" />
                                          YT
                                        </span>
                                      )}
                                    </div>

                                    <div className="text-[10px] text-zinc-400 font-mono flex items-center justify-between">
                                      <span>Videos: <b className="text-zinc-200">{(metrics.videoCount > 0 ? metrics.videoCount : (album.scanStats?.totalVideos || 0)).toLocaleString()}</b></span>
                                      {isYouTubeAlbum(album) ? (
                                        <span>Sources: <b className="text-zinc-200">{(album.linkedSources || []).length}</b></span>
                                      ) : metrics.photoCount > 0 ? (
                                        <span>Photos: <b className="text-zinc-200">{metrics.photoCount}</b></span>
                                      ) : album.scanStats && (album.scanStats.totalPhotos || 0) > 0 ? (
                                        <span title="Photos found on disk (persisted)">
                                          Photos: <b className="text-zinc-400">{album.scanStats.totalPhotos!.toLocaleString()}</b>
                                        </span>
                                      ) : (
                                        <span>Photos: <b className="text-zinc-200">0</b></span>
                                      )}
                                    </div>

                                    <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/60 text-[10px] font-mono">
                                      <span className="text-zinc-400">
                                        Size: <b className="text-zinc-200">{formatBytes(metrics.sizeTotal > 0 ? metrics.sizeTotal : (album.scanStats?.totalBytes || 0))}</b>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setManagingAlbumDirsId(album.id)}
                                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer text-[10px] font-sans font-medium flex items-center gap-1"
                                        title="Edit Source Folders"
                                      >
                                        <Edit3 className="w-2.5 h-2.5" />
                                        <span>Edit</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        ) : (
          <div data-font-group="album_grid_cards" className="grid grid-cols-1 gap-4 font-group-hover-highlight">
            {filteredAlbums.map((album, index) => {
              const isEditing = editingAlbumId === album.id;
              const { albumVids, sortedVids, scrubEntries, sampledStripStops, scrubTotalCount, durationTotal, sizeTotal } = getAlbumMetrics(album);

              const earliestY = scrubEntries.length > 0
                ? new Date(scrubEntries[0].startTime).getFullYear()
                : album.scanStats?.earliestTimestamp
                ? new Date(album.scanStats.earliestTimestamp).getFullYear()
                : null;
              const latestY = scrubEntries.length > 0
                ? new Date(scrubEntries[scrubEntries.length - 1].startTime).getFullYear()
                : album.scanStats?.latestTimestamp
                ? new Date(album.scanStats.latestTimestamp).getFullYear()
                : null;
              
              if (isMobileView) {
                return (
                  <SwipeableMobileAlbum
                    key={album.id}
                    album={album}
                    stats={mobileStats[album.id]}
                    onDelete={() => {
                      if (safeConfirm(`Delete album "${album.name}"?`)) {
                        setAlbums(albums.filter((a) => a.id !== album.id));
                        void deleteAlbumThumbRecord(album.id);
                        void deleteAlbumMediaCache(album.id);
                        void deleteAlbumGpsData(album.id);
                        safeLocalStorage.removeItem(`stitch_album_thumb_${album.id}`);
                      }
                    }}
                    onFileChange={handleMobileFileChange}
                    onPlayAlbum={() => onPlayAlbum(album)}
                    onOpenAlbum={() => onOpenAlbum(album)}
                  />
                );
              }

              const isActive = holdState?.albumId === album.id;
              const isPassedUnder = recentlyPassedId === album.id;

              return (
                <div
                  style={{
                    zIndex: isActive ? 50 : 1,
                    position: 'relative',
                    contentVisibility: isActive ? 'visible' : 'auto',
                    containIntrinsicSize: 'auto 210px',
                    contain: isActive ? undefined : 'layout style paint',
                  }}
                  key={album.id}
                  data-album-id={album.id}
                  ref={(el) => { albumCardRefs.current[album.id] = el; }}
                  onDragOver={(e) => {
                    if (isYouTubeAlbum(album)) {
                      e.preventDefault();
                    }
                  }}
                  onDrop={(e) => {
                    if (isYouTubeAlbum(album)) {
                      handleDropYouTubeUrlOnAlbum(e, album);
                    }
                  }}
                  className={`bg-zinc-900 border rounded-2xl p-3.5 sm:p-4 transition-colors grid grid-cols-1 lg:grid-cols-[720px_1fr] xl:grid-cols-[790px_1fr] 2xl:grid-cols-[840px_1fr] gap-4 ${
                    isEditing 
                      ? 'border-blue-500 bg-zinc-900/90 shadow-lg' 
                      : isActive
                        ? 'border-blue-500/90 bg-zinc-900 ring-2 ring-blue-500/50 shadow-xl shadow-blue-950/70 scale-[1.015]'
                        : isPassedUnder
                          ? 'border-zinc-700 opacity-90'
                          : isYouTubeAlbum(album)
                            ? 'border-red-900/40 hover:border-red-700/60 shadow-sm'
                            : 'border-zinc-850 hover:border-zinc-800 shadow-sm'
                  }`}
                >
                  {/* Left Column: Folder & Title Info, Divider, Stats, Actions */}
                  <div className="flex flex-col justify-between gap-2.5 border-b lg:border-b-0 lg:border-r border-zinc-800/80 pb-3 lg:pb-0 lg:pr-5 shrink-0 min-w-0">
                    <div className="space-y-2.5">
                      {/* Title & Icon Header */}
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          isYouTubeAlbum(album)
                            ? 'bg-red-500/15 border-red-500/30'
                            : 'bg-blue-500/10 border-blue-500/20'
                        }`}>
                          {isYouTubeAlbum(album) ? (
                            <Youtube className="w-4 h-4 text-red-400" />
                          ) : (
                            <FolderClosed className="w-4 h-4 text-blue-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-grow-1 flex-1">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 text-sm font-semibold text-white focus:outline-none focus:border-blue-500"
                            />
                          ) : (
                            <div className="flex items-center justify-between gap-2 flex-nowrap w-full min-w-0">
                              <div className="flex items-center gap-2 flex-nowrap min-w-0 flex-1 overflow-hidden">
                                <ScrollingAlbumTitle text={album.name} />
                                {isYouTubeAlbum(album) ? (
                                  <span className="text-[10px] bg-red-500/15 border border-red-500/30 text-red-300 px-1.5 py-0.5 rounded font-mono font-bold shrink-0">
                                    YOUTUBE
                                  </span>
                                ) : earliestY && (
                                  <span className="text-[10px] bg-zinc-800 border border-zinc-700 text-zinc-400 px-1.5 py-0.5 rounded font-mono font-medium shrink-0 whitespace-nowrap">
                                    {earliestY === latestY ? earliestY : `${earliestY} - ${latestY}`}
                                  </span>
                                )}
                              </div>
                              
                              {/* Filter Checkboxes (Local: Stitch/Photos/Videos | YouTube: Hide Shorts & Watch Filter) */}
                              {!isMobileView && (
                                isYouTubeAlbum(album) ? (
                                  <div className="flex items-center gap-2.5 bg-zinc-950/40 px-2.5 py-0.5 rounded-lg border border-zinc-800/40 shrink-0">
                                    <label
                                      className="flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer hover:text-white select-none"
                                      title="When checked, stitch YouTube videos together into a continuous timeline. Uncheck to browse and watch videos separately using the List or Folder view."
                                    >
                                      <input
                                        type="checkbox"
                                        checked={album.stitch !== undefined ? album.stitch : true}
                                        onChange={(e) => {
                                          const newVal = e.target.checked;
                                          setAlbums(albums.map((a) => (a.id === album.id && isYouTubeAlbum(a) ? { ...a, stitch: newVal } : a)));
                                        }}
                                        className="rounded border-zinc-700 text-amber-500 focus:ring-amber-500 bg-zinc-950 w-3 h-3 cursor-pointer accent-amber-500"
                                      />
                                      <span>Stitch</span>
                                    </label>
                                    <span className="h-3 w-px bg-zinc-800" aria-hidden="true" />
                                    <label className="flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer hover:text-white select-none">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(album.hideShorts)}
                                        onChange={(e) => {
                                          const newVal = e.target.checked;
                                          setAlbums(albums.map((a) => (a.id === album.id && isYouTubeAlbum(a) ? { ...a, hideShorts: newVal } : a)));
                                        }}
                                        className="rounded border-zinc-700 bg-zinc-950 w-3 h-3 cursor-pointer accent-red-500"
                                      />
                                      <span>Hide Shorts</span>
                                    </label>
                                    <select
                                      value={album.watchFilter || 'all'}
                                      onChange={(e) => {
                                        const wf = e.target.value as YouTubeWatchFilter;
                                        setAlbums(albums.map((a) => (a.id === album.id && isYouTubeAlbum(a) ? { ...a, watchFilter: wf } : a)));
                                      }}
                                      className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] text-zinc-300 cursor-pointer focus:outline-none"
                                    >
                                      <option value="all">All</option>
                                      <option value="unwatched">Unwatched</option>
                                      <option value="in_progress">In Progress</option>
                                      <option value="watched">Watched</option>
                                    </select>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2.5 bg-zinc-950/40 px-2.5 py-0.5 rounded-lg border border-zinc-800/40 shrink-0 whitespace-nowrap">
                                    <label
                                      className="flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer hover:text-white select-none"
                                      title="When enabled, stitch videos into a chronological continuous timeline. Uncheck to organize & play files directly by Drive and Folder."
                                    >
                                      <input
                                        type="checkbox"
                                        checked={album.stitch !== undefined ? album.stitch : true}
                                        onChange={(e) => {
                                          const newVal = e.target.checked;
                                          const updated = albums.map(a => a.id === album.id ? { ...a, stitch: newVal } : a);
                                          setAlbums(updated);
                                        }}
                                        className="rounded border-zinc-700 text-amber-500 focus:ring-amber-500 bg-zinc-950 w-3 h-3 cursor-pointer accent-amber-500"
                                      />
                                      <span>Stitch</span>
                                    </label>
                                    <span className="h-3 w-px bg-zinc-800" aria-hidden="true" />
                                    <label className="flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer hover:text-zinc-200 select-none">
                                      <input 
                                        type="checkbox" 
                                        checked={album.includePhotos !== undefined ? album.includePhotos : false} 
                                        onChange={(e) => {
                                          const newVal = e.target.checked;
                                          const updated = albums.map(a => a.id === album.id ? { ...a, includePhotos: newVal } : a);
                                          setAlbums(updated);
                                        }} 
                                        className="rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-950 w-3 h-3 cursor-pointer accent-blue-500" 
                                      />
                                      <span>Photos</span>
                                    </label>
                                    <label className="flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer hover:text-zinc-200 select-none">
                                      <input 
                                        type="checkbox" 
                                        checked={album.includeVideos !== undefined ? album.includeVideos : true} 
                                        onChange={(e) => {
                                          const newVal = e.target.checked;
                                          const updated = albums.map(a => a.id === album.id ? { ...a, includeVideos: newVal } : a);
                                          setAlbums(updated);
                                        }} 
                                        className="rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-950 w-3 h-3 cursor-pointer accent-blue-500" 
                                      />
                                      <span>Videos</span>
                                    </label>
                                  </div>
                                )
                              )}
                            </div>
                          )}
                          
                          {/* Scope Rules / YouTube Playlists Bar */}
                          {isMobileView ? (
                            <div className="text-[11px] text-zinc-400 mt-2 flex flex-col gap-1.5 w-full">
                              <button
                                onClick={() => mobileFileInputRefs.current[album.id]?.click()}
                                className="px-3 py-1.5 rounded-lg bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-300 text-xs font-bold border border-emerald-800/40 flex items-center gap-2 transition-colors active:scale-95 self-start cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add Media Files</span>
                              </button>
                              <input 
                                type="file"
                                multiple
                                accept="video/*,image/*"
                                className="hidden"
                                ref={(el) => mobileFileInputRefs.current[album.id] = el}
                                onChange={(e) => handleMobileFileChange(e, album.id)}
                              />
                            </div>
                          ) : isYouTubeAlbum(album) ? (
                            <div className="text-[11px] text-zinc-400 mt-1.5 flex flex-col gap-1 select-text w-full max-w-full">
                              <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                                <span className="font-semibold text-zinc-500 uppercase tracking-widest font-mono text-[9px]">YouTube Sources:</span>
                                <button
                                  type="button"
                                  onClick={() => setManagingAlbumDirsId(album.id)}
                                  className="px-2 py-0.5 rounded bg-red-950/50 hover:bg-red-900/60 text-red-200 hover:text-white text-[9px] font-bold border border-red-800/40 transition-colors uppercase tracking-wider cursor-pointer active:scale-95 flex items-center gap-1.5"
                                >
                                  <Link2 className="w-2.5 h-2.5" />
                                  <span>Playlists &amp; Videos ({album.videos.length})</span>
                                </button>
                                {(album.linkedSources || []).length > 0 && (
                                  <button
                                    type="button"
                                    disabled={Boolean(syncingAlbumIds[album.id])}
                                    onClick={() => handleSyncYouTubeAlbum(album)}
                                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[9px] font-bold border border-zinc-700 transition-colors uppercase tracking-wider cursor-pointer flex items-center gap-1"
                                  >
                                    <RefreshCw className={`w-2.5 h-2.5 ${syncingAlbumIds[album.id] ? 'animate-spin' : ''}`} />
                                    <span>{syncingAlbumIds[album.id] ? 'Syncing...' : 'Sync All'}</span>
                                  </button>
                                )}
                              </div>
                              {(album.linkedSources || []).length === 0 ? (
                                <span className="text-zinc-500 italic block mt-0.5 leading-tight">
                                  Click &quot;Playlists &amp; Videos&quot; or drop any YouTube URL here to link playlists, channels, or videos.
                                </span>
                              ) : (
                                <div className="font-mono text-zinc-300 bg-zinc-950/75 p-2 rounded-xl border border-zinc-850 mt-1 max-h-[85px] overflow-y-auto w-full space-y-1">
                                  {album.linkedSources.map((src) => (
                                    <div key={src.id} className="flex items-center justify-between text-[10px] gap-2">
                                      <span className="truncate">{src.label || src.url}</span>
                                      <span className="px-1 rounded bg-zinc-900 text-zinc-400 uppercase text-[8px] shrink-0">
                                        {src.syncMode}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-zinc-400 mt-2 flex flex-col gap-1 select-text w-full max-w-full">
                              {album.directories.length === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingInitialFocusPath(null);
                                    setEditingAlbumId(album.id);
                                  }}
                                  className="text-left text-zinc-500 hover:text-blue-300 italic block px-2.5 py-1.5 rounded-xl bg-zinc-950/50 hover:bg-zinc-950/80 border border-zinc-850 hover:border-blue-500/40 transition-colors cursor-pointer leading-tight"
                                >
                                  No folders linked, click to open Graphical Folder Selector
                                </button>
                              ) : (
                                <div className="font-mono text-zinc-350 bg-zinc-950/75 rounded-xl border border-zinc-850 hover:border-blue-500/50 transition-colors w-full overflow-hidden">
                                  <AlbumDirectoryRow
                                    dir={album.directories[0]}
                                    idx={0}
                                    extraCount={album.directories.length > 1 ? album.directories.length - 1 : 0}
                                    albumId={album.id}
                                    sortedVids={sortedVids}
                                    onOpenAlbum={() => onOpenAlbum(album)}
                                    onClick={() => {
                                      setEditingInitialFocusPath(album.directories[0]);
                                      setEditingAlbumId(album.id);
                                    }}
                                  />
                                </div>
                              )}
                              {!isYouTubeAlbum(album) && album.isMapCollection && (() => {
                                const mf = album.mapFilter;
                                const filterKind = mf?.filterKind;
                                const filterKindLabel =
                                  filterKind === 'both'
                                    ? 'From Map Area + Advanced Filter'
                                    : filterKind === 'area'
                                      ? 'From Map Area Filter'
                                      : filterKind === 'advanced'
                                        ? 'From Map Advanced Filter'
                                        : filterKind === 'viewport'
                                          ? 'From Map Viewport Filter'
                                          : 'From Map View Filter';
                                const summaryText = mf?.summaryLabels && mf.summaryLabels.length > 0
                                  ? ` (${mf.summaryLabels.join(' • ')})`
                                  : '';
                                return (
                                  <button
                                    type="button"
                                    onClick={() => onOpenMapFilterForAlbum?.(album)}
                                    className="text-left text-emerald-300 hover:text-emerald-200 px-2.5 py-1.5 rounded-xl bg-emerald-950/40 hover:bg-emerald-950/70 border border-emerald-700/50 hover:border-emerald-400/70 transition-colors cursor-pointer leading-tight flex items-center gap-1.5"
                                    title={`Open World Map restored to the exact saved setup${summaryText}. Manual folders added above are kept separate and never alter this Map View filter.`}
                                  >
                                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    <span className="truncate font-medium">
                                      {(mf?.itemCount ?? album.scanStats?.totalFiles ?? sortedVids.length).toLocaleString()} {filterKindLabel}, Click to Open
                                    </span>
                                  </button>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Segregation separator to delineate folder/title from buttons & stats */}
                    <div className="border-t border-zinc-800/80 my-1 pt-2">
                      {/* Album Stats single-line readout */}
                      <div className="flex items-center text-left text-[10.5px] font-mono mb-2 animate-fade-in min-w-0">
                        {isMobileView ? (
                          <div className="text-zinc-400 flex items-center gap-x-2 whitespace-nowrap truncate">
                            <span className="text-blue-400 font-bold">{mobileStats[album.id]?.count || 0} items</span>
                            <span className="text-zinc-600">•</span>
                            <span>{formatBytes(mobileStats[album.id]?.size || 0)}</span>
                          </div>
                        ) : (
                          (() => {
                            void gpsProgressTick;
                            const displayDuration = durationTotal > 0 ? durationTotal : (album.scanStats?.totalDurationSec || 0);
                            const displaySize = sizeTotal > 0 ? sizeTotal : (album.scanStats?.totalBytes || 0);
                            const totalVideosCount = album.scanStats?.totalVideos ?? sortedVids.filter((v) => !v.isYouTube ? !isPhoto(v.file as unknown as File) : true).length;
                            const totalPhotosCount = album.scanStats?.totalPhotos ?? sortedVids.filter((v) => !v.isYouTube && isPhoto(v.file as unknown as File)).length;
                            const gpsSum = !isYouTubeAlbum(album) ? getAlbumGpsSummary(album.id) : null;
                            const gpsTotal = gpsSum
                              ? Math.max(album.scanStats?.totalFiles ?? 0, totalVideosCount + totalPhotosCount, gpsSum.total, gpsSum.checked)
                              : 0;
                            const gpsChecked = gpsSum ? Math.min(gpsSum.checked, gpsTotal) : 0;
                            const isGpsDone = gpsTotal > 0 && gpsChecked >= gpsTotal;
                            const isGpsScanningThis = !isYouTubeAlbum(album) && getActiveGpsScanAlbumId() === album.id;
                            const isIdleCaching = idleScanStatus.state === 'working' && idleScanStatus.albumId === album.id;

                            return (
                              <div className="flex items-center gap-x-2 whitespace-nowrap overflow-x-auto no-scrollbar min-w-0 w-full leading-tight">
                                <span className="text-zinc-300 font-medium shrink-0">
                                  {displayDuration > 0 ? formatDuration(displayDuration) : 'N/A'}
                                </span>
                                <span className="text-zinc-600 shrink-0">•</span>
                                <span className="text-zinc-300 font-medium shrink-0">
                                  {formatBytes(displaySize)}
                                </span>
                                <span className="text-zinc-600 shrink-0">•</span>
                                <span className="text-blue-400 font-medium shrink-0">
                                  {totalVideosCount.toLocaleString()} {totalVideosCount === 1 ? 'video' : 'videos'}
                                </span>
                                <span className="text-zinc-600 shrink-0">•</span>
                                <span
                                  className="text-amber-400 font-medium shrink-0"
                                  title="Total photos discovered in album folders (scanned even when Photos is unchecked)"
                                >
                                  {totalPhotosCount.toLocaleString()} {totalPhotosCount === 1 ? 'photo' : 'photos'}
                                </span>
                                {gpsSum && gpsTotal > 0 && (
                                  <>
                                    <span className="text-zinc-600 shrink-0">•</span>
                                    <span
                                      className={`cursor-help font-medium shrink-0 ${
                                        isGpsDone
                                          ? 'text-emerald-400'
                                          : isGpsScanningThis
                                          ? 'text-cyan-300 animate-pulse'
                                          : gpsChecked > 0
                                          ? 'text-amber-300/90'
                                          : 'text-zinc-400'
                                      }`}
                                      title={`GPS metadata check progress: ${gpsChecked.toLocaleString()} of ${gpsTotal.toLocaleString()} items checked\n• Real GPS found: ${gpsSum.realCount.toLocaleString()}${(gpsSum.calcCount ?? 0) > 0 ? `\n• Calculated GPS (reused): ${(gpsSum.calcCount ?? 0).toLocaleString()}` : ''}\n• N/A (no GPS): ${gpsSum.naCount.toLocaleString()}\n• Remaining: ${Math.max(0, gpsTotal - gpsChecked).toLocaleString()}${isGpsScanningThis ? '\n• Currently scanning in background...' : ''}`}
                                    >
                                      GPS: {gpsChecked.toLocaleString()}/{gpsTotal.toLocaleString()}
                                    </span>
                                  </>
                                )}
                                {isIdleCaching && (
                                  <>
                                    <span className="text-zinc-600 shrink-0">•</span>
                                    <span className="text-emerald-400 animate-pulse shrink-0">caching</span>
                                  </>
                                )}
                              </div>
                            );
                          })()
                        )}
                      </div>

                      {/* Action Buttons toolbar with ample clearance */}
                      <div className="flex items-center justify-start gap-2 flex-nowrap w-full">
                        {isEditing ? (
                          <>
                            <button
                              onClick={saveAlbumChanges}
                              className="bg-blue-600 hover:bg-blue-500 text-white p-2 rounded-lg transition-colors border border-blue-500 flex items-center justify-center cursor-pointer active:scale-95 shadow-md shadow-blue-900/20"
                              title="Save Directories List"
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setEditingAlbumId(null)}
                              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-400 p-2 rounded-lg transition-colors border border-zinc-750 flex items-center justify-center cursor-pointer active:scale-95"
                              title="Cancel Edit"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => onOpenAlbum(album)}
                              className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition-all border shrink-0 bg-blue-600 hover:bg-blue-500 text-white border-blue-500 hover:shadow-[0_0_12px_rgba(59,130,246,0.2)] active:scale-95 cursor-pointer"
                              title={isYouTubeAlbum(album) ? "Open Album" : "Load this album and show it in Folders"}
                            >
                              <Library className="w-3 h-3" />
                              <span>{isMobileView || isYouTubeAlbum(album) ? "Open Album" : "Open in Folders"}</span>
                            </button>
                            <button
                              onClick={() => onPlayAlbum(album)}
                              disabled={isMobileView ? !(mobileStats[album.id]?.count > 0) : sortedVids.length === 0}
                              className={`flex items-center justify-center gap-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                                (isMobileView ? !(mobileStats[album.id]?.count > 0) : sortedVids.length === 0)
                                  ? 'bg-zinc-800/40 text-zinc-650 border-zinc-850/30 cursor-not-allowed'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500 hover:shadow-[0_0_12px_rgba(16,185,129,0.2)] active:scale-95'
                              }`}
                              title="Goes on where you left off in this album"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Play Album</span>
                            </button>
                            {!isMobileView && (
                              <button
                                onClick={() => startEditing(album)}
                                className="bg-zinc-800 hover:bg-zinc-750 text-zinc-300 hover:text-white p-2 rounded-lg border border-zinc-700 hover:border-zinc-650 transition-all cursor-pointer active:scale-95 shrink-0"
                                title="Edit Album Directories Map"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            
                            {/* Reorder UP Arrow Button with Clockwise 750ms Radial Hold Animation */}
                            <button
                              type="button"
                              onPointerDown={(e) => startHold(e, album.id, 'up')}
                              disabled={index === 0}
                              className={`relative p-2 rounded-lg border transition-all shrink-0 select-none touch-none ${
                                index === 0 
                                  ? 'bg-zinc-800/40 text-zinc-600 border-zinc-800/30 cursor-not-allowed'
                                  : holdState?.albumId === album.id && holdState?.direction === 'up'
                                    ? 'bg-blue-900/60 text-white border-blue-400 shadow-[0_0_12px_rgba(59,130,246,0.5)] cursor-pointer'
                                    : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 hover:text-white border-zinc-700 hover:border-zinc-650 cursor-pointer active:scale-95'
                              }`}
                              title="Move Album Up (Click for 1 step, hold to move smoothly with auto-acceleration)"
                            >
                              <ArrowUp className="w-3.5 h-3.5 relative z-10" />
                              {holdState && holdState.albumId === album.id && holdState.direction === 'up' && (
                                <svg 
                                  className="absolute inset-0 w-full h-full pointer-events-none -rotate-90 z-20" 
                                  viewBox="0 0 36 36"
                                >
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r="13"
                                    fill="none"
                                    stroke="rgba(59, 130, 246, 0.25)"
                                    strokeWidth="2.5"
                                  />
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r="13"
                                    fill="none"
                                    stroke="#38bdf8"
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                    strokeDasharray={81.68}
                                    strokeDashoffset={81.68 * (1 - Math.min(1, Math.max(0, holdState.progress)))}
                                    style={{ filter: 'drop-shadow(0 0 3px rgba(56, 189, 248, 0.85))' }}
                                  />
                                </svg>
                              )}
                            </button>

                            {/* Reorder DOWN Arrow Button with Clockwise 750ms Radial Hold Animation */}
                            <button
                              type="button"
                              onPointerDown={(e) => startHold(e, album.id, 'down')}
                              disabled={index === albums.length - 1}
                              className={`relative p-2 rounded-lg border transition-all shrink-0 select-none touch-none ${
                                index === albums.length - 1 
                                  ? 'bg-zinc-800/40 text-zinc-600 border-zinc-800/30 cursor-not-allowed'
                                  : holdState?.albumId === album.id && holdState?.direction === 'down'
                                    ? 'bg-blue-900/60 text-white border-blue-400 shadow-[0_0_12px_rgba(59,130,246,0.5)] cursor-pointer'
                                    : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 hover:text-white border-zinc-700 hover:border-zinc-650 cursor-pointer active:scale-95'
                              }`}
                              title="Move Album Down (Click for 1 step, hold to move smoothly with auto-acceleration)"
                            >
                              <ArrowDown className="w-3.5 h-3.5 relative z-10" />
                              {holdState && holdState.albumId === album.id && holdState.direction === 'down' && (
                                <svg 
                                  className="absolute inset-0 w-full h-full pointer-events-none -rotate-90 z-20" 
                                  viewBox="0 0 36 36"
                                >
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r="13"
                                    fill="none"
                                    stroke="rgba(59, 130, 246, 0.25)"
                                    strokeWidth="2.5"
                                  />
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r="13"
                                    fill="none"
                                    stroke="#38bdf8"
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                    strokeDasharray={81.68}
                                    strokeDashoffset={81.68 * (1 - Math.min(1, Math.max(0, holdState.progress)))}
                                    style={{ filter: 'drop-shadow(0 0 3px rgba(56, 189, 248, 0.85))' }}
                                  />
                                </svg>
                              )}
                            </button>

                            <button
                              onClick={() => handleDeleteAlbum(album.id, album.name)}
                              className="bg-red-950/20 hover:bg-red-950/80 text-red-400 hover:text-red-300 p-2 rounded-lg border border-red-900/20 hover:border-red-900/50 transition-all cursor-pointer active:scale-95 shrink-0"
                              title="Remove Album"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Chronological Media Timeline Scrubber with Visual Thumbnails Filmstrip inline */}
                  <div className="flex flex-col justify-between h-full space-y-3 lg:pl-3 select-none">
                    <div className="flex justify-between items-center bg-zinc-950/45 p-2 rounded-xl border border-zinc-850/60 flex-wrap gap-2">
                       <div className="flex flex-col">
                        <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider font-mono">
                          Chronological Media Timeline Scrubber
                        </span>
                        <span className="text-[9px] text-zinc-500 font-medium">
                          Hover to scrub timeline • Click target frame to play immediately
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        <span className="text-[9px] font-mono text-zinc-550 mr-2">Photos</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                        <span className="text-[9px] font-mono text-zinc-550">Videos</span>
                      </div>
                    </div>

                    {(() => {
                      const albumThumbCount = getAlbumThumbCount(album);
                      const isResizingThisBar = resizingScrubBar?.albumId === album.id;
                      const hasCustomHeight = typeof album.scrubBarHeight === 'number' && Number.isFinite(album.scrubBarHeight);
                      const effectiveBarHeight = isResizingThisBar
                        ? resizingScrubBar.height
                        : getAlbumScrubBarHeight(album);
                      const barHeightStyle: React.CSSProperties =
                        isResizingThisBar || hasCustomHeight
                          ? { height: `${effectiveBarHeight}px`, minHeight: `${effectiveBarHeight}px` }
                          : { minHeight: `${DEFAULT_SCRUB_BAR_HEIGHT}px` };
                      const cellMinWidthClass = albumThumbCount > 24 ? 'min-w-0' : 'min-w-[32px]';
                      const resizeGripElement = (
                        <div
                          onPointerDown={(e) => handleStartScrubResize(e, album)}
                          onDoubleClick={(e) => handleResetScrubHeight(e, album.id)}
                          onClick={(e) => e.stopPropagation()}
                          title={`Drag top edge up/down to resize this album's scrub bar (${effectiveBarHeight}px) • Double-click to reset to ${DEFAULT_SCRUB_BAR_HEIGHT}px`}
                          className={`group/grip absolute top-0 inset-x-0 h-2.5 z-40 cursor-ns-resize flex items-center justify-center transition-colors ${
                            isResizingThisBar ? 'bg-blue-500/25' : 'hover:bg-blue-500/15'
                          }`}
                        >
                          <div
                            className={`h-0.5 rounded-full transition-all pointer-events-none ${
                              isResizingThisBar
                                ? 'w-16 bg-blue-400'
                                : 'w-10 bg-zinc-500/40 group-hover/grip:w-14 group-hover/grip:bg-blue-400/90'
                            }`}
                          />
                        </div>
                      );

                      if (scrubEntries.length === 0) {
                        const persistedStrip = filmstripCache[album.id] || [];
                        if (persistedStrip.length > 0) {
                          return (
                            <div
                              onMouseEnter={() => handleAlbumHoverStart(album.id)}
                              onMouseLeave={() => handleAlbumHoverEnd(album.id)}
                              onClick={() => {
                                if (Date.now() - suppressScrubClickRef.current < 250) return;
                                onOpenAlbum(album);
                              }}
                              style={barHeightStyle}
                              className={`relative ${isResizingThisBar || hasCustomHeight ? 'shrink-0' : 'flex-grow'} bg-zinc-950 border border-zinc-800 rounded-xl flex items-stretch overflow-hidden group select-none cursor-pointer hover:border-zinc-750 transition-colors shadow-inner`}
                              title="Saved album preview thumbnails, click to open album and build scrub index"
                            >
                              {resizeGripElement}
                              <div className="absolute inset-0 flex items-stretch divide-x divide-zinc-900/60 pointer-events-none">
                                {persistedStrip.slice(0, albumThumbCount).map((src, i) => (
                                  <div key={i} className={`flex-grow flex-1 ${cellMinWidthClass} relative overflow-hidden bg-zinc-950/30`}>
                                    <img
                                      src={src}
                                      alt=""
                                      loading="lazy"
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity duration-150"
                                    />
                                    <div className="absolute top-0 inset-x-0 h-1 bg-blue-500/40" />
                                  </div>
                                ))}
                              </div>
                              <div className="absolute bottom-2 right-2 bg-black/75 border border-zinc-700/60 text-zinc-200 text-[9px] font-mono px-2 py-0.5 rounded pointer-events-none">
                                {albumScrubMaxStops === 0
                                  ? `${persistedStrip.length} saved preview${persistedStrip.length === 1 ? '' : 's'} • scrub stops set to 0`
                                  : `${persistedStrip.length} saved preview${persistedStrip.length === 1 ? '' : 's'} • indexing scrub bar...`}
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div
                            onMouseEnter={() => handleAlbumHoverStart(album.id)}
                            onMouseLeave={() => handleAlbumHoverEnd(album.id)}
                            style={barHeightStyle}
                            className={`relative ${isResizingThisBar || hasCustomHeight ? 'shrink-0' : 'flex-grow'} bg-zinc-950/35 rounded-xl border border-dashed border-zinc-850 flex flex-col items-center justify-center text-center p-6 text-zinc-500 text-xs overflow-hidden`}
                          >
                            {resizeGripElement}
                            <HardDrive className={`w-7 h-7 text-zinc-750 mb-2 ${idleScanStatus.state === 'working' && idleScanStatus.albumId === album.id ? 'animate-pulse text-emerald-400' : ''}`} />
                            <span className="font-semibold text-zinc-400">
                              {album.directories.length === 0
                                ? 'Timeline Is Empty'
                                : albumScrubMaxStops === 0
                                ? `Album Scrub Stops Set to 0 (Default: ${DEFAULT_ALBUM_SCRUB_MAX_STOPS})`
                                : idleScanStatus.state === 'working' && idleScanStatus.albumId === album.id
                                ? 'Loading & Caching Album Scrub Index...'
                                : 'Queued For Filmstrip Preview'}
                            </span>
                            <p className="text-[10px] text-zinc-650 mt-1 max-w-[280px]">
                              {album.directories.length === 0
                                ? "Provide filter paths on this Album under 'Source Folder Manager' to map media."
                                : albumScrubMaxStops === 0
                                ? `Increase Album Scrub Chronological Stops in Settings (default: ${DEFAULT_ALBUM_SCRUB_MAX_STOPS}) to show scrub stops on album cards.`
                                : album.scanStats && (album.scanStats.totalFiles || 0) > 0
                                ? `${album.scanStats.totalFiles!.toLocaleString()} files indexed, waiting for idle slot to build scrub bar & thumbnails.`
                                : "Hover this area for 5s or remain idle to scan and cache permanent scrub bar previews."}
                            </p>
                          </div>
                        );
                      }

                      return (
                      <div 
                        style={barHeightStyle}
                        className={`relative ${isResizingThisBar || hasCustomHeight ? 'shrink-0' : 'flex-grow'} bg-zinc-950 border ${isResizingThisBar ? 'border-blue-500/70' : 'border-zinc-800 hover:border-zinc-750'} rounded-xl flex items-stretch overflow-hidden group select-none cursor-pointer transition-colors shadow-inner`}
                        onMouseEnter={() => handleAlbumHoverStart(album.id)}
                        onMouseMove={(e) => handleScrubMove(e, album.id, scrubEntries, scrubTotalCount, sortedVids)}
                        onMouseLeave={() => {
                          handleAlbumHoverEnd(album.id);
                          handleScrubLeave();
                        }}
                        onContextMenu={(e) => {
                          if (scrubEntries.length === 0) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pct = Math.min(Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)), 1);
                          const scaledPos = pct * scrubEntries.length;
                          const idx = Math.min(Math.floor(scaledPos), scrubEntries.length - 1);
                          const intraFraction = Math.min(0.995, Math.max(0, scaledPos - idx));
                          const targetSample = scrubEntries[idx];
                          if (!targetSample) return;
                          const bgVids = bgLoadedAlbumVideosRef.current[album.id] || [];
                          const pool = sortedVids.length > 0 ? sortedVids : bgVids;
                          const matchedVid: VideoFile =
                            pool.find((v) => v.id === targetSample.id) ||
                            ({
                              id: targetSample.id,
                              name: targetSample.name,
                              startTime: targetSample.startTime,
                              duration: targetSample.duration || 0,
                              size: targetSample.size || 0,
                              lastModified: targetSample.startTime || Date.now(),
                              relativePath: targetSample.relativePath,
                              absolutePath: targetSample.absolutePath,
                              youtubeVideoId: targetSample.youtubeVideoId,
                              youtubeChannel: targetSample.youtubeChannel,
                              isYouTube: Boolean(targetSample.youtubeVideoId),
                              file: new File([], targetSample.name),
                            } as VideoFile);
                          const rawPath =
                            matchedVid.absolutePath ||
                            (matchedVid.file as any)?.__tauriPath ||
                            (matchedVid.file as any)?.absolutePath ||
                            matchedVid.relativePath ||
                            matchedVid.name;
                          openContextMenu(e, {
                            type: 'file',
                            path: rawPath,
                            name: matchedVid.name,
                            mediaType: targetSample.isPhoto ? 'photo' : 'video',
                            video: matchedVid,
                            videosInScope: pool,
                            albumId: album.id,
                            sourceView: 'album-scrub',
                            onPlayPrimary: () => {
                              if (onOpenAlbumAtSample) {
                                onOpenAlbumAtSample(album, targetSample, intraFraction);
                              } else {
                                onPlayAlbum(album, matchedVid);
                              }
                            },
                          });
                        }}
                        onClick={(e) => {
                          if (Date.now() - suppressScrubClickRef.current < 250) return;
                          if (scrubEntries.length === 0) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pct = Math.min(Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)), 1);
                          const scaledPos = pct * scrubEntries.length;
                          const idx = Math.min(Math.floor(scaledPos), scrubEntries.length - 1);
                          const intraFraction = Math.min(0.995, Math.max(0, scaledPos - idx));
                          const targetSample = scrubEntries[idx];
                          if (!targetSample) return;

                          if (hoverValueRef && sortedVids.length > 0) {
                            ThumbnailPrioritization.tagPriorityRange(sortedVids, hoverValueRef, 3);
                          }
                          if (onOpenAlbumAtSample) {
                            onOpenAlbumAtSample(album, targetSample, intraFraction);
                          } else {
                            const matchedVid =
                              hoverValueRef || sortedVids.find((v) => v.id === targetSample.id);
                            onPlayAlbum(album, matchedVid);
                          }
                        }}
                      >
                        {resizeGripElement}
                        {isResizingThisBar && (
                          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-50 bg-black/85 border border-blue-500/60 text-blue-200 text-[9px] font-mono px-2 py-0.5 rounded pointer-events-none">
                            Height: {effectiveBarHeight}px
                          </div>
                        )}
                        {/* Filmstrip representation of timeline cells — precomputed stops, lazy decoded images, no inline blob URL leaks */}
                        <div className="absolute inset-0 flex items-stretch divide-x divide-zinc-900/60 pointer-events-none">
                          {(() => {
                            const sampledStops = sampledStripStops;
                            const videoThumbsMap = albumVideoThumbCache[album.id] || {};
                            const isCardWorking = idleScanStatus.state === 'working' && idleScanStatus.albumId === album.id;
                            return sampledStops.map((s, cellIdx) => {
                              const isYt = Boolean(s.youtubeVideoId);
                              const isPic = !isYt && s.isPhoto;
                              const ytThumb = isYt
                                ? s.thumbUrl || `https://i.ytimg.com/vi/${s.youtubeVideoId}/hqdefault.jpg`
                                : undefined;
                              const persistedThumb = videoThumbsMap[s.id] || s.thumbUrl;
                              const slotFailed =
                                (scrubSlotFailCountRef.current.get(`${album.id}:${s.id}`) || 0) >=
                                MAX_SCRUB_SLOT_RETRIES;
                              return (
                                <div 
                                  key={`${s.id}_${cellIdx}`} 
                                  className={`flex-grow flex-1 ${cellMinWidthClass} relative overflow-hidden group/cell bg-zinc-950/20`}
                                >
                                  {ytThumb ? (
                                    <div className="absolute inset-0">
                                      <img
                                        src={ytThumb}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover opacity-85 group-hover/cell:opacity-100 transition-opacity duration-150"
                                      />
                                      <span className="absolute bottom-1 right-1 bg-black/80 text-white text-[7.5px] font-mono px-1 rounded">
                                        {formatDuration(s.duration)}
                                      </span>
                                    </div>
                                  ) : persistedThumb ? (
                                    <div className="absolute inset-0">
                                      <img
                                        src={persistedThumb}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                        className="w-full h-full object-cover opacity-80 group-hover/cell:opacity-100 transition-opacity duration-150"
                                      />
                                      {!isPic && (
                                        <span className="absolute bottom-1 right-1 bg-black/75 text-white text-[7.5px] font-mono px-1 rounded">
                                          {formatDuration(s.duration)}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className={`absolute inset-0 flex flex-col items-center justify-center p-2 text-center ${isPic ? 'bg-amber-950/25' : 'bg-blue-950/25'}`}>
                                      <div className={`w-6 h-6 rounded-lg border flex items-center justify-center ${isPic ? 'bg-amber-500/10 border-amber-500/20' : 'bg-blue-500/10 border-blue-500/20'}`}>
                                        {isPic ? (
                                          <ImageIcon className={`w-3 h-3 text-amber-400/75 ${slotFailed ? 'opacity-40' : isCardWorking ? 'animate-pulse' : ''}`} />
                                        ) : (
                                          <Play className={`w-2.5 h-2.5 text-blue-400 fill-current ${slotFailed ? 'opacity-40' : isCardWorking ? 'opacity-80 animate-pulse' : 'opacity-70'}`} />
                                        )}
                                      </div>
                                      <span className="text-[7.5px] text-zinc-500 font-mono mt-1 w-full truncate px-1">
                                        {slotFailed ? 'No thumb' : isPic ? 'Photo' : formatDuration(s.duration)}
                                      </span>
                                    </div>
                                  )}
                                  
                                  {/* Micro marker on top of each cell */}
                                  <div className={`absolute top-0 inset-x-0 h-1 ${isYt ? 'bg-red-500/60' : isPic ? 'bg-amber-500/35' : 'bg-blue-500/35'}`} />
                                </div>
                              );
                            });
                          })()}
                        </div>

                        {/* Visual Flags on Album View Scrub Bar (fast lookup over downsampled chronological stops) */}
                        {(() => {
                          if (!flags || flags.length === 0 || scrubEntries.length === 0) return null;
                          const sampleCount = scrubEntries.length;
                          const albumMinTime = scrubEntries[0].startTime;
                          const lastSample = scrubEntries[sampleCount - 1];
                          const albumMaxTime = lastSample.startTime + Math.max(1000, (lastSample.duration || 1) * 1000);
                          const sampleIdSet = new Set(scrubEntries.map((s) => s.id));

                          const albumFlags = flags.filter((f) => {
                            if (f.albumId && f.albumId === album.id) return true;
                            if (f.albumName && f.albumName.toLowerCase() === album.name.toLowerCase()) return true;
                            if (f.videoId && sampleIdSet.has(f.videoId)) return true;
                            const fEnd = f.end || f.start;
                            return f.start <= albumMaxTime && fEnd >= albumMinTime;
                          });
                          if (albumFlags.length === 0) return null;

                          const findSampleIndexForTs = (ts: number, preferredVideoId?: string): number => {
                            if (preferredVideoId) {
                              const byId = scrubEntries.findIndex((s) => s.id === preferredVideoId);
                              if (byId >= 0) return byId;
                            }
                            let lo = 0;
                            let hi = sampleCount - 1;
                            while (lo < hi) {
                              const mid = (lo + hi) >> 1;
                              if (scrubEntries[mid].startTime < ts) lo = mid + 1;
                              else hi = mid;
                            }
                            let best = lo;
                            if (lo > 0) {
                              const prev = scrubEntries[lo - 1];
                              const prevEnd = prev.startTime + Math.max(1000, (prev.duration || 1) * 1000);
                              if (ts <= prevEnd || Math.abs(prev.startTime - ts) < Math.abs(scrubEntries[lo].startTime - ts)) {
                                best = lo - 1;
                              }
                            }
                            return best;
                          };

                          return albumFlags.map((flag) => {
                            const sampleIdx = findSampleIndexForTs(flag.start, flag.videoId);
                            const targetSample = scrubEntries[sampleIdx];
                            if (!targetSample) return null;

                            const vDur = Math.max(1, (targetSample.duration || 1) * 1000);
                            const offsetStart = Math.max(0, Math.min(1, (flag.start - targetSample.startTime) / vDur));
                            const startPct = Math.max(0, Math.min(100, ((sampleIdx + offsetStart) / sampleCount) * 100));

                            const isRange = flag.type === 'range' && flag.end !== undefined && flag.end > flag.start;
                            let widthPct = 0.8;
                            if (isRange) {
                              const endSampleIdx = findSampleIndexForTs(flag.end!);
                              const endSample = scrubEntries[endSampleIdx];
                              const endVDur = Math.max(1, (endSample.duration || 1) * 1000);
                              const offsetEnd = Math.max(0, Math.min(1, (flag.end! - endSample.startTime) / endVDur));
                              const endPct = Math.max(startPct, Math.min(100, ((endSampleIdx + offsetEnd) / sampleCount) * 100));
                              widthPct = Math.max(0.8, endPct - startPct);
                            }

                            return (
                              <React.Fragment key={`album-scrub-flag-${flag.id}`}>
                                {isRange && (
                                  <div
                                    className="absolute top-0 bottom-0 bg-emerald-500/35 border-x border-emerald-400 pointer-events-auto z-20 hover:bg-emerald-500/60 transition-colors"
                                    style={{ left: `${startPct}%`, width: `${widthPct}%` }}
                                    title={`Flag Range: ${flag.name}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (onGoToFlag) {
                                        onGoToFlag(flag);
                                      } else if (onOpenAlbumAtSample) {
                                        onOpenAlbumAtSample(album, targetSample, 0);
                                      } else {
                                        onPlayAlbum(album, sortedVids.find((v) => v.id === targetSample.id));
                                      }
                                    }}
                                  />
                                )}
                                <div
                                  className="absolute top-0 bottom-0 w-0.5 bg-cyan-400/80 pointer-events-none z-15"
                                  style={{ left: `${startPct}%` }}
                                />
                                <div
                                  className="absolute top-1.5 z-30 pointer-events-auto cursor-pointer group/flag flex flex-col items-center -translate-x-1/2"
                                  style={{ left: `${startPct}%` }}
                                  title={`Flag: ${flag.name} (${flag.type})`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (onGoToFlag) {
                                      onGoToFlag(flag);
                                    } else if (onOpenAlbumAtSample) {
                                      onOpenAlbumAtSample(album, targetSample, 0);
                                    } else {
                                      onPlayAlbum(album, sortedVids.find((v) => v.id === targetSample.id));
                                    }
                                  }}
                                >
                                  <div
                                    className={`p-1 rounded-full border shadow-md transition-transform group-hover/flag:scale-125 ${
                                      isRange
                                        ? "bg-emerald-500 border-white text-black"
                                        : "bg-cyan-400 border-white text-black"
                                    }`}
                                  >
                                    <FlagIcon className="w-2.5 h-2.5 fill-current" />
                                  </div>
                                  <div className="hidden group-hover/flag:flex absolute top-6 bg-zinc-950/95 border border-zinc-700 text-white text-[9px] font-mono px-1.5 py-0.5 rounded shadow-xl whitespace-nowrap z-40 pointer-events-none">
                                    {flag.name}
                                  </div>
                                </div>
                              </React.Fragment>
                            );
                          });
                        })()}

                        {/* Interactive sliding cursor tracker */}
                        {hoveredAlbumId === album.id && (
                          <div 
                            className="absolute top-0 bottom-0 w-0.5 bg-blue-400 z-10 pointer-events-none shadow-[0_0_12px_rgba(96,165,250,0.9)]"
                            style={{ left: `${scrubPercent * 100}%` }}
                          />
                        )}

                        {/* Centered density status label */}
                        <div className="absolute bottom-1.5 right-2 bg-black/75 px-2 py-0.5 rounded border border-zinc-800 text-[8px] font-mono text-zinc-500 group-hover:text-zinc-300 transition-colors select-none pointer-events-none">
                          {scrubTotalCount > scrubEntries.length
                            ? `${scrubEntries.length} scrub stops (${scrubTotalCount.toLocaleString()} files)`
                            : `Timeline Scale: ${scrubTotalCount.toLocaleString()} file${scrubTotalCount === 1 ? '' : 's'}`}
                        </div>
                      </div>
                      );
                    })()}
                  </div>

                  {/* Directories Editing Block Panel */}
                  {isEditing && (
                    <div className="col-span-1 lg:col-span-2 bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-3">
                      <div className="flex items-center justify-between pb-1 flex-wrap gap-2">
                        <div className="flex flex-col">
                          <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400 font-mono">
                            Folder Target Rules (Add multiple, one directory absolute path per line)
                          </label>
                          <span className="text-[10px] text-zinc-500 font-mono mt-0.5">Case-insensitive filter matching</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSplitAlbumSubfolders(album.id, editName, editDirectoriesText)}
                          className="flex items-center gap-1.5 py-1 px-3 rounded-lg bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-400 border border-emerald-500/20 hover:border-emerald-500/40 text-[11px] transition-colors cursor-pointer active:scale-95 font-medium shadow-sm h-7"
                          title="Generate independent subdirectory Albums from scanned files matching this folder target"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Split Subfolders to Albums</span>
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={editDirectoriesText}
                        onChange={(e) => setEditDirectoriesText(e.target.value)}
                        placeholder="(Enter folder here, i.e.: E:\DavidSunshine867\Videos)"
                        className="w-full bg-zinc-900/80 border border-zinc-750 rounded-lg p-3 text-xs text-zinc-200 font-mono placeholder-zinc-650 focus:outline-none focus:border-blue-500 focus:bg-zinc-900 leading-normal"
                      />
                      <div className="text-[11px] text-zinc-550 leading-snug">
                        💡 <b>Tip:</b> You can write full absolute PC paths (e.g., <code>D:\Media\Trip</code>), relative folder paths, or even single keywords. Stitch DVR scans recursively and assigns files to this Album whenever their paths contain any of the listed lines.
                      </div>
                    </div>
                  )}

                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* Floating Scrubber Preview Hover Card */}
      {hoverPosition && hoverSampleMeta && (() => {
        const { albumId, sample, index, total, intraFraction, liveFile } = hoverSampleMeta;
        const isYt = Boolean(sample.youtubeVideoId);
        const isVideoWithDur = !sample.isPhoto && (sample.duration || 0) > 0;
        const targetOffsetSec = isVideoWithDur ? Math.max(0, (sample.duration || 0) * intraFraction) : 0;
        const exactThumb =
          (isYt
            ? sample.thumbUrl || `https://i.ytimg.com/vi/${sample.youtubeVideoId}/hqdefault.jpg`
            : undefined) ||
          albumVideoThumbCache[albumId]?.[sample.id] ||
          sample.thumbUrl;
        const livePhotoUrl =
          !exactThumb && sample.isPhoto && liveFile
            ? createPlayableMediaUrl(liveFile) || undefined
            : undefined;
        const previewSrc = exactThumb || livePhotoUrl;

        return (
          <div 
            className="fixed z-[120] pointer-events-none bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden shadow-2xl flex flex-col w-[184px] select-none text-[11px] animate-fade-in"
            style={{ 
              left: `${Math.min(surfaceWin.innerWidth - 196, Math.max(12, hoverPosition.x - 92))}px`, 
              top: `${hoverPosition.y}px` 
            }}
          >
            {/* Main Visual Frame */}
            <div className="w-full h-24 bg-black flex items-center justify-center relative overflow-hidden shrink-0 border-b border-zinc-900">
              {previewSrc ? (
                <>
                  <img
                    src={previewSrc}
                    alt="preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {!sample.isPhoto && (
                    <span className="text-[9px] text-white bg-black/80 px-1.5 py-0.5 rounded font-mono absolute bottom-1 right-1.5">
                      {formatDuration(sample.duration)}
                    </span>
                  )}
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-blue-950/40 to-zinc-950">
                  {sample.isPhoto ? (
                    <ImageIcon className="w-5 h-5 text-amber-400/80" />
                  ) : (
                    <Play className="w-5 h-5 text-blue-400 fill-current opacity-80" />
                  )}
                  <span className="text-[9px] text-zinc-400 font-mono">
                    {sample.isPhoto ? 'Photo' : formatDuration(sample.duration)}
                  </span>
                </div>
              )}
              <span className="text-[8px] text-zinc-200 bg-black/75 border border-zinc-700/60 px-1.5 py-0.5 rounded font-mono absolute top-1 left-1">
                {isYt ? 'YT' : sample.isPhoto ? 'PHOTO' : 'VIDEO'}
              </span>
              <span className="text-[8px] text-zinc-300 bg-black/75 px-1.5 py-0.5 rounded font-mono absolute top-1 right-1">
                #{index + 1} / {total.toLocaleString()}
              </span>
            </div>
            {/* Metadata */}
            <div className="p-2.5 space-y-1">
              <span className="text-zinc-200 font-bold block truncate" title={sample.name}>
                {sample.name}
              </span>
              <span className="text-zinc-400 block font-mono text-[9px] truncate">
                {isYt
                  ? sample.youtubeChannel || 'YouTube'
                  : new Date(sample.startTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
              <div className="flex items-center justify-between text-zinc-500 font-mono text-[9px]">
                <span>
                  {isYt
                    ? formatDuration(sample.duration)
                    : new Date(sample.startTime).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </span>
                <span className="text-blue-400/90">
                  {isVideoWithDur
                    ? `${Math.round(intraFraction * 100)}% • ${formatDuration(targetOffsetSec)}`
                    : 'Click to jump'}
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Source Folder Manager / YouTube Album Manager Modal */}
      {managingAlbumDirsId && (
        (() => {
          const managingAlbum = albums.find(a => a.id === managingAlbumDirsId);
          if (!managingAlbum) return null;
          if (isYouTubeAlbum(managingAlbum)) {
            return (
              <YouTubeAlbumManagerModal
                album={managingAlbum}
                onClose={() => setManagingAlbumDirsId(null)}
                onUpdateAlbum={(updatedYt) =>
                  setAlbums(albums.map((a) => (a.id === updatedYt.id ? updatedYt : a)))
                }
                onPlayVideo={(item) => handlePlayYouTubeItemDirect(item, managingAlbum)}
                onOpenSearch={() => setShowYouTubeSearch(true)}
              />
            );
          }
          return (
            <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/85 animate-fade-in">
              <div 
                ref={modalRef}
                className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
                style={{
                  width: modalSize.w ? `${modalSize.w}px` : '860px',
                  height: modalSize.h ? `${modalSize.h}px` : 'auto',
                  minWidth: '860px',
                  maxWidth: '96vw',
                  resize: 'both'
                }}
                onMouseUp={() => {
                  if (modalRef.current) {
                    const rect = modalRef.current.getBoundingClientRect();
                    // Detect if size actually changed manually by a significant amount (resizing causes mouseup)
                    if (modalSize.w !== Math.round(rect.width) || modalSize.h !== Math.round(rect.height)) {
                        setModalSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
                        setIsManualModalResize(true);
                    }
                  }
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-950">
                  <div className="flex items-center gap-2">
                    <FolderClosed className="w-5 h-5 text-blue-400" />
                    <div>
                      <h3 className="text-white text-sm sm:text-base font-bold font-mono uppercase tracking-wide">
                        Source Folder Manager
                      </h3>
                      <p className="text-[10px] text-zinc-400 font-mono">Album: {managingAlbum.name}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        const targetId = managingAlbumDirsId;
                        setManagingAlbumDirsId(null);
                        setEditingInitialFocusPath(null);
                        setEditingAlbumId(targetId);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/30 text-blue-300 text-xs font-mono font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      title="Switch to Graphical Multi-Level Folder Selector"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Graphical Selector</span>
                    </button>
                    <button 
                      onClick={() => setManagingAlbumDirsId(null)}
                      className="text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 p-1.5 rounded-full transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-4 flex flex-col">
                  <div className="bg-blue-600/10 border border-blue-500/20 rounded-xl p-3.5 space-y-1 shrink-0">
                    <h4 className="text-xs font-bold text-blue-400 uppercase tracking-wider font-mono">Linked Folder &amp; Media File Destinations</h4>
                    <p className="text-[11px] text-zinc-300 leading-normal">
                      All videos and photos inside any listed folder path, as well as any individual photo or video file paths, will be actively scanned and matched chronologically. Enter absolute paths (e.g. <code>D:/CameraRoll/2026</code> or <code>D:/CameraRoll/clip.mp4</code>), one per line below.
                    </p>
                  </div>

                  <div className="space-y-2 flex-1 flex flex-col min-h-0">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-semibold text-zinc-500 tracking-wider font-mono block xl:inline-block">Edit Directory List (One per line)</span>
                      {isManualModalResize && (
                        <button 
                          onClick={() => setIsManualModalResize(false)} 
                          className="text-[9px] font-mono text-blue-400 hover:text-blue-300 underline"
                        >
                          Enable Auto-Resize
                        </button>
                      )}
                    </div>
                    <textarea
                      ref={textareaRef}
                      value={managerDirsText}
                      onChange={(e) => setManagerDirsText(e.target.value)}
                      className="w-full flex-1 min-h-[100px] bg-zinc-950 border border-zinc-805 rounded-xl p-3 text-xs font-mono text-zinc-200 focus:outline-none focus:border-blue-500 placeholder-zinc-700 resize-none"
                      placeholder="(Enter folder here, i.e.: E:\DavidSunshine867\Videos)"
                      wrap="off"
                    />
                  </div>

                  {/* Dynamic preview list */}
                  <div className="space-y-1.5 shrink-0">
                    <span className="text-[10px] uppercase font-semibold text-zinc-500 tracking-wider font-mono block">Path List Preview ({managerDirsText.split('\n').map(l => l.trim()).filter(Boolean).length} Active Targets)</span>
                    <div className="border border-zinc-850 rounded-xl bg-zinc-950/60 max-h-36 overflow-y-auto p-2 space-y-1 font-mono text-[11px]">
                      {managerDirsText.split('\n').map(l => l.trim()).filter(Boolean).length === 0 ? (
                        <span className="text-zinc-650 italic p-1 block">No paths specified. Tap in the text box above to write paths.</span>
                      ) : (
                        managerDirsText.split('\n').map(l => l.trim()).filter(Boolean).map((dir, idx) => (
                          <div key={idx} className="flex items-center justify-between bg-zinc-900/40 hover:bg-zinc-900/80 py-1 px-2.5 rounded-lg border border-zinc-850/40">
                            <span className="truncate flex-1 text-zinc-350">{dir}</span>
                            <button
                              onClick={() => {
                                const lines = managerDirsText.split('\n');
                                lines.splice(idx, 1);
                                setManagerDirsText(lines.join('\n'));
                              }}
                              className="text-red-400 hover:text-red-300 hover:bg-red-950/30 p-1 rounded transition-colors ml-2"
                              title="Exclude this path"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-4 bg-zinc-950 border-t border-zinc-805 flex justify-end gap-2.5">
                  <button
                    onClick={() => setManagingAlbumDirsId(null)}
                    className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-300 text-xs font-bold font-mono uppercase tracking-wide transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      const rawDirs: string[] = managerDirsText.split('\n').map((l: string) => l.trim()).filter(Boolean);
                      const cleanedDirs: string[] = Array.from(new Set(rawDirs)).sort((a, b) => b.localeCompare(a));
                      
                      const seen = new Set();
                      const duplicates: string[] = [];
                      for (const dir of rawDirs) {
                        if (seen.has(dir)) {
                          if (!duplicates.includes(dir)) {
                            duplicates.push(dir);
                          }
                        } else {
                          seen.add(dir);
                        }
                      }
                  
                      if (duplicates.length > 0) {
                        safeAlert("Duplicate folders were automatically removed:\n\n" + duplicates.map(d => "• " + d).join("\n"));
                      }

                      const updated = albums.map(a => {
                        if (a.id === managingAlbumDirsId) {
                          return {
                            ...a,
                            directories: cleanedDirs
                          };
                        }
                        return a;
                      });
                      setAlbums(updated);
                      setManagingAlbumDirsId(null);
                    }}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold font-mono uppercase tracking-wide transition-all shadow-md shadow-blue-900/20 hover:shadow-blue-500/25 cursor-pointer"
                  >
                    Save Folders Config
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      )}

      {/* Graphical Folder Selection System Modal (Local) / YouTube Album Modal */}
      {editingAlbumId && (
        (() => {
          const editingAlbum = albums.find(a => a.id === editingAlbumId);
          if (!editingAlbum) return null;
          if (isYouTubeAlbum(editingAlbum)) {
            return (
              <YouTubeAlbumManagerModal
                album={editingAlbum}
                onClose={() => setEditingAlbumId(null)}
                onUpdateAlbum={(updatedYt) =>
                  setAlbums(albums.map((a) => (a.id === updatedYt.id ? updatedYt : a)))
                }
                onPlayVideo={(item) => handlePlayYouTubeItemDirect(item, editingAlbum)}
                onOpenSearch={() => setShowYouTubeSearch(true)}
              />
            );
          }
          return (
            <GraphicalFolderPickerModal
              album={editingAlbum}
              isOpen={true}
              initialFocusPath={editingInitialFocusPath}
              onClose={() => {
                setEditingInitialFocusPath(null);
                setEditingAlbumId(null);
              }}
              onSave={(albumId, newName, newDirectories, extra) => {
                const updated = albums.map(a => {
                  if (a.id === albumId) {
                    return {
                      ...a,
                      name: newName,
                      directories: newDirectories,
                      ...(extra && typeof extra.scrubThumbCount === 'number'
                        ? { scrubThumbCount: extra.scrubThumbCount }
                        : {}),
                    };
                  }
                  return a;
                });
                setAlbums(updated);
                setEditingInitialFocusPath(null);
                setEditingAlbumId(null);
              }}
              authorizedDrives={authorizedDrives}
              onAuthorizeDrive={onAuthorizeDrive}
              onOpenSourceFolderManager={() => {
                const targetId = editingAlbumId;
                setEditingInitialFocusPath(null);
                setEditingAlbumId(null);
                setManagingAlbumDirsId(targetId);
              }}
            />
          );
        })()
      )}



      {/* Import Config Modal */}
      {importData && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-[9999] overflow-y-auto">
          <div className="bg-[#121215] border border-zinc-800 rounded-xl p-6 w-full max-w-lg shadow-2xl flex flex-col gap-5">
            <div>
              <h3 className="text-xl font-bold font-sans tracking-tight text-white flex items-center gap-2">
                <Library className="w-5 h-5 text-blue-400" />
                Import Configuration
              </h3>
              <p className="text-sm text-zinc-400 mt-2 font-mono leading-relaxed">
                Successfully parsed <strong className="text-zinc-200">{importData.parsedAlbums.length} albums</strong>
                {importData.parsedFlags && importData.parsedFlags.length > 0 ? `, ${importData.parsedFlags.length} flags` : ''} 
                {importData.hasSettings ? ' and settings' : ''} from the text file.
              </p>
            </div>
            
            <div className="bg-zinc-900/50 border border-zinc-800/80 p-4 rounded-lg flex flex-col gap-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500 font-sans">Choose an action</h4>
              
              <button 
                onClick={() => {
                  const applyExtraConfig = () => {
                    const settingsMap = importData.parsedSettings;
                    if (settingsMap) {
                      Object.keys(settingsMap).forEach((k) => {
                        safeLocalStorage.setItem(k, settingsMap[k]);
                      });
                    }
                    const rotationsMap = importData.parsedRotations;
                    if (rotationsMap) {
                      Object.keys(rotationsMap).forEach((fileKey) => {
                        setMediaRotation(fileKey, rotationsMap[fileKey]);
                      });
                    }
                    if (importData.parsedMediaDbEntries) {
                      importData.parsedMediaDbEntries.forEach((entryJson) => {
                        importMediaDatabaseEntry(entryJson);
                      });
                    }
                    ensurePictureModesPersisted();
                  };

                  setAlbums([...albums, ...importData.parsedAlbums]);
                  if (importData.parsedFlags && importData.parsedFlags.length > 0 && setFlags) {
                    setFlags((prevFlags) => {
                      const existingIds = new Set(prevFlags.map(f => f.id));
                      const newUnique = importData.parsedFlags!.filter(
                        f => !existingIds.has(f.id) && !prevFlags.some(pf => pf.name.toLowerCase() === f.name.toLowerCase() && Math.abs(pf.start - f.start) < 1000)
                      );
                      const merged = [...prevFlags, ...newUnique];
                      safeLocalStorage.setItem('stitch_dvr_flags', JSON.stringify(merged));
                      return merged;
                    });
                  }
                  applyExtraConfig();
                  const hasSet = importData.hasSettings;
                  setImportData(null);
                  if (hasSet) setTimeout(() => window.location.reload(), 100);
                }}
                className="w-full text-left bg-blue-600/10 hover:bg-blue-600/20 border border-blue-500/20 hover:border-blue-500/40 p-3 rounded-lg transition-all flex items-center gap-3 group"
              >
                <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center shrink-0">
                  <RefreshCw className="w-4 h-4 text-blue-400 group-hover:scale-110 transition-transform" />
                </div>
                <div>
                  <div className="text-sm font-bold text-blue-100 font-sans tracking-wide">Merge Libraries & Flags</div>
                  <div className="text-xs text-blue-400/80 mt-0.5">Keep existing albums and flags, adding new ones and applying imported settings</div>
                </div>
              </button>

              <button 
                onClick={() => {
                  const applyExtraConfig = () => {
                    const settingsMap = importData.parsedSettings;
                    if (settingsMap) {
                      Object.keys(settingsMap).forEach((k) => {
                        safeLocalStorage.setItem(k, settingsMap[k]);
                      });
                    }
                    const rotationsMap = importData.parsedRotations;
                    if (rotationsMap) {
                      Object.keys(rotationsMap).forEach((fileKey) => {
                        setMediaRotation(fileKey, rotationsMap[fileKey]);
                      });
                    }
                    if (importData.parsedMediaDbEntries) {
                      importData.parsedMediaDbEntries.forEach((entryJson) => {
                        importMediaDatabaseEntry(entryJson);
                      });
                    }
                    ensurePictureModesPersisted();
                  };

                  setAlbums(importData.parsedAlbums);
                  if (importData.parsedFlags && setFlags) {
                    setFlags(importData.parsedFlags);
                    safeLocalStorage.setItem('stitch_dvr_flags', JSON.stringify(importData.parsedFlags));
                  }
                  applyExtraConfig();
                  const hasSet = importData.hasSettings;
                  setImportData(null);
                  if (hasSet) setTimeout(() => window.location.reload(), 100);
                }}
                className="w-full text-left bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 hover:border-red-500/40 p-3 rounded-lg transition-all flex items-center gap-3 group cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-red-500/20 flex items-center justify-center shrink-0">
                  <FolderCog className="w-4 h-4 text-red-400 group-hover:scale-110 transition-transform" />
                </div>
                <div>
                  <div className="text-sm font-bold text-red-100 font-sans tracking-wide">Overwrite Current Library & Flags</div>
                  <div className="text-xs text-red-400/80 mt-0.5">Warning: Current albums and flags will be replaced</div>
                </div>
              </button>
            </div>
            
            <div className="flex justify-end pt-2 border-t border-zinc-800">
               <button 
                  onClick={() => setImportData(null)}
                  className="px-5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-sm font-semibold transition-colors cursor-pointer"
               >
                  Cancel
               </button>
            </div>
          </div>
        </div>
      )}

      {/* 20 Candidate Random Thumbnail Picker Modal */}
      {candidatePickerState && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/85 animate-fade-in font-sans select-none"
          onClick={() => setCandidatePickerState(null)}
        >
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  <Dices className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Album Thumbnail Selection: {candidatePickerState.album.name}
                  </h3>
                  <p className="text-xs text-zinc-400 font-normal">
                    Click any thumbnail below to set it as the cover image, or roll 20 new random samples.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCandidatePickerState(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Action Bar */}
            <div className="px-5 py-3 bg-zinc-950/60 border-b border-zinc-850 flex items-center justify-between text-xs">
              <span className="text-zinc-400 font-mono">
                {candidatePickerState.loading 
                  ? "Sampling media across timeline..." 
                  : `${candidatePickerState.candidates.length} Candidate Thumbnails Available`}
              </span>
              <button
                type="button"
                disabled={candidatePickerState.loading}
                onClick={() => fetch20CandidatesForAlbum(candidatePickerState.album)}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold transition-all flex items-center gap-1.5 cursor-pointer shadow-md shadow-blue-950"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${candidatePickerState.loading ? 'animate-spin' : ''}`} />
                <span>🔄 Regenerate 20 New Thumbnails</span>
              </button>
            </div>

            {/* Candidates Grid */}
            <div className="p-5 overflow-y-auto flex-1 min-h-[300px]">
              {candidatePickerState.loading ? (
                <div className="flex flex-col items-center justify-center h-64 text-zinc-400 gap-3">
                  <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
                  <span className="text-xs font-mono">Sampling 20 random points across footage...</span>
                </div>
              ) : candidatePickerState.candidates.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64 text-zinc-500 text-xs">
                  <span>No thumbnail candidates generated. Click Regenerate to retry.</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
                  {candidatePickerState.candidates.map((thumbUrl, idx) => (
                    <div
                      key={idx}
                      onClick={() => handleSelectCoverCandidate(candidatePickerState.album.id, thumbUrl)}
                      className="group relative rounded-xl overflow-hidden border border-zinc-800 hover:border-blue-500 bg-zinc-950 aspect-video cursor-pointer transition-all hover:scale-105 hover:shadow-xl hover:shadow-blue-950/40"
                    >
                      <img src={thumbUrl} alt={`Candidate ${idx + 1}`} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-blue-600/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="px-2.5 py-1 rounded-md bg-blue-600 text-white text-[11px] font-bold shadow-lg">
                          Set Cover
                        </span>
                      </div>
                      <span className="absolute bottom-1 right-1.5 text-[9px] font-mono text-zinc-300 bg-black/60 px-1 rounded">
                        #{idx + 1}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-zinc-800 bg-zinc-950 flex justify-end">
              <button
                type="button"
                onClick={() => setCandidatePickerState(null)}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {uploadProgress && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 w-full max-w-sm flex flex-col gap-4 shadow-2xl ds-processing-modal">
            <div className="flex items-center gap-3">
              <Loader2 className="w-6 h-6 text-blue-500 animate-spin" />
              <h3 className="text-white font-bold text-lg">Processing Media</h3>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-mono text-zinc-400">
                <span>{uploadProgress.current} of {uploadProgress.total}</span>
                <span>{Math.round((uploadProgress.current / uploadProgress.total) * 100)}%</span>
              </div>
              <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden relative">
                <div 
                  className="absolute left-0 top-0 h-full bg-blue-500 rounded-full transition-all duration-150"
                  style={{ width: `${Math.round((uploadProgress.current / uploadProgress.total) * 100)}%` }}
                />
              </div>
              <div className="text-xs text-zinc-500 text-center mt-2">
                {(() => {
                   const elapsed = (Date.now() - uploadProgress.startTime) / 1000;
                   if (uploadProgress.current === 0 || elapsed < 1) return "Calculating time remaining...";
                   const rate = uploadProgress.current / elapsed;
                   const remaining = Math.max(0, (uploadProgress.total - uploadProgress.current) / rate);
                   return `${Math.ceil(remaining)}s remaining`;
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
      <YouTubeSearchModal
        isOpen={showYouTubeSearch}
        onClose={() => setShowYouTubeSearch(false)}
        albums={albums}
        setAlbums={setAlbums}
        activeYouTubeAlbumId={managingAlbumDirsId}
        onPlayNow={(item) => {
          setShowYouTubeSearch(false);
          handlePlayYouTubeItemDirect(item);
        }}
      />
      <AiGpsReviewModal
        isOpen={aiReviewOpen && isLlmConnected}
        onClose={() => {
          setAiReviewOpen(false);
          setAiReviewAutoRun(false);
        }}
        videos={aiGpsScopeVideos}
        autoRunOnOpen={aiReviewAutoRun}
        onApplied={() => {
          setAiSavedCount(getAiGpsCount());
        }}
      />
      <AiGpsDashboardModal
        isOpen={aiDashboardOpen && isLlmConnected}
        onClose={() => setAiDashboardOpen(false)}
        videos={aiGpsScopeVideos}
      />
    </div>
  );
}

const AlbumDirectoryRow: React.FC<{
  dir: string;
  idx: number;
  extraCount?: number;
  albumId: string;
  sortedVids: VideoFile[];
  onOpenAlbum: () => void;
  onClick?: () => void;
}> = ({ dir, idx, extraCount = 0, albumId, sortedVids, onOpenAlbum, onClick }) => {
  const { openContextMenu } = useContextMenu();
  const cleanDir = dir.replace(/^file:/i, '').trim();
  const isFileRule = /^file:/i.test(dir.trim());
  const isDrive = !isFileRule && /^[a-zA-Z]:[/\\]?$/.test(cleanDir);
  const displayPath = normalizeContextPathForDisplay(cleanDir);
  const shortName =
    displayPath.split(/[/\\]/).filter(Boolean).pop() || displayPath;

  return (
    <div
      onClick={onClick}
      onContextMenu={(e) => {
        const matched = sortedVids.filter((v) =>
          doesMediaMatchAlbumEntry(v, dir),
        );
        openContextMenu(e, {
          type: isFileRule ? 'file' : isDrive ? 'drive' : 'folder',
          path: displayPath,
          name: isDrive ? `Drive ${shortName}` : shortName,
          albumId,
          videosInScope: matched,
          sourceView: 'album-manager-dir',
          onOpenBrowse: onOpenAlbum,
        });
      }}
      title={`${dir}${extraCount > 0 ? ` (+${extraCount} more)` : ''}\nClick to open Graphical Folder Selector · Right-click for options`}
      className={`flex items-center justify-between hover:bg-zinc-900/80 py-1.5 px-2.5 gap-2.5 transition-colors ${
        onClick ? 'cursor-pointer' : 'cursor-context-menu'
      }`}
    >
      <span className="truncate flex-1 tracking-tight text-[10.5px] text-zinc-300">
        {dir}
      </span>
      <span className="text-[9px] text-zinc-500 font-mono font-medium select-none shrink-0 whitespace-nowrap">
        {extraCount > 0 ? `#${idx + 1} · +${extraCount} more` : `#${idx + 1}`}
      </span>
    </div>
  );
};
