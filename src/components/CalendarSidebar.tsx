import { Calendar, HardDrive, Database, Clock, ChevronRight, Search, X, ChevronLeft, Folder, FileText, List, History as HistoryIcon, Layers, HelpCircle, Info, Activity, FolderTree, Sun, Moon, Sunrise, Sunset, Sparkles, SlidersHorizontal, Filter, Star, Plus, Hourglass, Square, Sliders, PanelLeftClose } from 'lucide-react';
import { Album, VideoFile } from '../types';
import { formatBytes, formatDuration, formatInfoDuration, formatWindowsPath, formatFolderDisplay, getStartOfDay, getEndOfDay, getStartOfWeek, getEndOfWeek, getStartOfMonth, getEndOfMonth, getStartOfYear, getEndOfYear, getGlobalFocusTime, safeLocalStorage, DaypartFilter, isHourMatchingDaypart, isVideoMatchingDaypart, getDaypartMeta } from '../utils';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import { SearchScope, isVideoMatchingSearch, getWatchHistory, addSearchHistoryItem, getSearchEngineConfig, SearchEngineConfig, WatchHistoryItem } from '../searchUtils';
import SearchResultsList from './SearchResultsList';
import HistoryPanel from './HistoryPanel';
import SearchHelpModal from './SearchHelpModal';
import { DriveAuthBar } from './DriveAuthBar';
import { LeftDriveExplorer, SelectedExplorerMedia } from './LeftDriveExplorer';
import { SystemDriveInfo } from '../platformFs';
import AgeSearchModal from './AgeSearchModal';
import AiVisionSettingsModal from './AiVisionSettingsModal';
import {
  AiVisionConfig,
  AiVisionMatchResult,
  AiVisionProgress,
  getAiVisionConfig,
  getAiProviderDisplayName,
  runAiVisionSearch,
} from '../aiVisionUtils';
import {
  AgeSearchConfig,
  getAgeSearchConfig,
  saveAgeSearchConfig,
  getStoredAgeClockSubjects,
  evaluateAgeSearchForTimestamp,
  formatAgeRangeCriteriaStr,
} from '../ageSearchUtils';
import { AgeClockSubject } from './AgeClockHudOverlay';
import { SessionsPhotosIcon } from './SessionsPhotosIcon';
import AlbumDirectoryBrowser from './AlbumDirectoryBrowser';
import { useContextMenu } from '../context/ContextMenuContext';
import { normalizeContextPathForDisplay } from '../contextMenuTypes';

type Grouping = 'day' | 'week' | 'month' | 'year' | 'hour' | 'source' | 'session';
type SidebarTab = 'days' | 'folders' | 'search' | 'history';

interface CalendarSidebarProps {
  videos: VideoFile[];
  onSelectRange: (start: number, end: number, viewModeTarget?: 'player' | 'list' | 'thumbnails') => void;
  activeViewMode?: 'player' | 'list' | 'thumbnails' | 'albums' | 'settings' | 'sessions' | 'map';
  authorizedDrives?: string[];
  expiredDrives?: string[];
  onAuthorizeDrive?: (letter: string) => void | Promise<any>;
  isDesktopMode?: boolean;
  systemDrives?: SystemDriveInfo[];
  isScanningDrives?: boolean;
  onRescanDrives?: () => void;
  albums?: Album[];
  onPlaySingleMedia?: (media: SelectedExplorerMedia) => void;
  onAddPathToAlbum?: (albumId: string, targetPath: string) => void;
  linkedFolders?: { key: string; name: string }[];
  onAuthorizeFolder?: (nickname: string, handle: FileSystemDirectoryHandle) => void;
  onAddFolderToAlbums?: (handle: FileSystemDirectoryHandle) => void;
  onRemoveFolder?: (key: string) => void;
  activeAlbumName?: string;
  onOpenScanDetails?: () => void;
  onHidePanel?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  searchScope?: SearchScope;
  onSearchScopeChange?: (scope: SearchScope) => void;
  isTimelineFiltered?: boolean;
  onToggleTimelineFiltered?: (filtered: boolean) => void;
  onJumpToVideo?: (
    timestamp: number,
    video?: VideoFile,
    options?: { autoPlay?: boolean; fromSearch?: boolean; offsetSec?: number }
  ) => void;
  timeRange?: { start: number; end: number } | null;
  activePlayingVideo?: VideoFile | null;
  onOpenDiagnostics?: () => void;
  diagnosticCounts?: { errors: number; warns: number; logs: number };
  daypartFilter?: DaypartFilter;
  onDaypartFilterChange?: (dp: DaypartFilter) => void;
  activeAlbumId?: string | null;
  activeAlbum?: Album | null;
  isNonStitchedMode?: boolean;
  onSelectNonStitchedMedia?: (video: VideoFile, offsetSec?: number) => void;
  includePhotos?: boolean;
  onTogglePhotos?: () => void;
  onPlayHistoryItem?: (item: WatchHistoryItem) => void | Promise<void>;
  onOpenHistoryInAlbum?: (item: WatchHistoryItem) => void | Promise<void>;
}

export default function CalendarSidebar({ 
  videos, 
  onSelectRange,
  activeViewMode = 'player',
  authorizedDrives = [],
  expiredDrives = [],
  onAuthorizeDrive,
  isDesktopMode = false,
  systemDrives = [],
  isScanningDrives = false,
  onRescanDrives,
  albums = [],
  onPlaySingleMedia,
  onAddPathToAlbum,
  linkedFolders = [],
  onAuthorizeFolder,
  onAddFolderToAlbums,
  onRemoveFolder,
  activeAlbumName,
  onOpenScanDetails,
  onHidePanel,
  searchQuery = "",
  onSearchQueryChange,
  searchScope,
  onSearchScopeChange,
  isTimelineFiltered = false,
  onToggleTimelineFiltered,
  onJumpToVideo,
  timeRange,
  activePlayingVideo,
  onOpenDiagnostics,
  diagnosticCounts = { errors: 0, warns: 0, logs: 0 },
  daypartFilter: controlledDaypartFilter,
  onDaypartFilterChange,
  activeAlbumId,
  activeAlbum = null,
  isNonStitchedMode = false,
  onSelectNonStitchedMedia,
  includePhotos = false,
  onTogglePhotos,
  onPlayHistoryItem,
  onOpenHistoryInAlbum,
}: CalendarSidebarProps) {
  const { openContextMenu } = useContextMenu();
  const [explorerDrive, setExplorerDrive] = useState<string | null>(null);
  useEffect(() => {
    const handleOpenExplorer = (e: any) => {
      const drv = e?.detail?.path || e?.detail?.drive;
      if (typeof drv === 'string' && drv.trim()) {
        setExplorerDrive(drv.trim());
      } else if (isDesktopMode && systemDrives.length > 0) {
        setExplorerDrive(systemDrives[0].rootPath);
      } else if (authorizedDrives.length > 0) {
        setExplorerDrive(authorizedDrives[0]);
      } else {
        setExplorerDrive('C:\\');
      }
    };
    window.addEventListener('stitch-open-drive-explorer' as any, handleOpenExplorer);
    return () => window.removeEventListener('stitch-open-drive-explorer' as any, handleOpenExplorer);
  }, [isDesktopMode, systemDrives, authorizedDrives]);

  const [grouping, setGrouping] = useState<Grouping>('day');
  const [filters, setFilters] = useState<{ label: string; start: number; end: number }[]>([]);
  const [internalDaypartFilter, setInternalDaypartFilter] = useState<DaypartFilter>('all');
  const daypartFilter: DaypartFilter = controlledDaypartFilter !== undefined ? controlledDaypartFilter : internalDaypartFilter;
  const setDaypartFilter = useCallback((next: DaypartFilter) => {
    setInternalDaypartFilter(next);
    if (onDaypartFilterChange) {
      onDaypartFilterChange(next);
    }
  }, [onDaypartFilterChange]);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const [activeFilterOrigin, setActiveFilterOrigin] = useState<Grouping | null>(null);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail && e.detail.origin !== undefined) {
        setActiveFilterOrigin(e.detail.origin);
      }
    };
    window.addEventListener('stitch-filter-origin-changed' as any, handler);
    return () => window.removeEventListener('stitch-filter-origin-changed' as any, handler);
  }, []);

  const albumSpan = useMemo(() => {
    const len = videos ? videos.length : 0;
    if (len === 0) return null;
    if (len > 2000 && videos[0].startTime <= videos[len - 1].startTime) {
      const last = videos[len - 1];
      return {
        start: videos[0].startTime,
        end: last.startTime + (last.duration ? last.duration * 1000 : 2000),
      };
    }
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < len; i++) {
      const v = videos[i];
      if (v.startTime < min) min = v.startTime;
      const end = v.startTime + (v.duration ? v.duration * 1000 : 2000);
      if (end > max) max = end;
    }
    return { start: min, end: max };
  }, [videos]);

  const isEntireTimelineView = useMemo(() => {
    if (!timeRange || !albumSpan) return true;
    return timeRange.start <= albumSpan.start && timeRange.end >= albumSpan.end;
  }, [timeRange, albumSpan]);
  // Favorite sessions tracking in CalendarSidebar
  const [favoriteSessions, setFavoriteSessions] = useState<any[]>(() => {
    try {
      const s = safeLocalStorage.getItem("stitch_dvr_favorite_sessions");
      return s ? JSON.parse(s) : [];
    } catch {
      return [];
    }
  });

  const [activeFavModal, setActiveFavModal] = useState<any | null>(null);
  const [favModalTitle, setFavModalTitle] = useState("");
  const [favModalCategory, setFavModalCategory] = useState("Car DVR");
  const [favModalNotes, setFavModalNotes] = useState("");
  const [categories, setCategories] = useState<string[]>(() => {
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_session_categories");
      return saved ? JSON.parse(saved) : [
        'Vacation', 'Car DVR', 'Baby', 'Road Trip', 'Commute', 'Family', 'Events', 'Scenic Drive', 'Security', 'Work', 'Accident / Incident', 'Daily Drive'
      ];
    } catch {
      return ['Vacation', 'Car DVR', 'Baby', 'Road Trip', 'Commute', 'Family', 'Events', 'Scenic Drive', 'Security', 'Work', 'Accident / Incident', 'Daily Drive'];
    }
  });
  const [customCatInput, setCustomCatInput] = useState("");
  const [showAddCustomCat, setShowAddCustomCat] = useState(false);

  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>(() => {
    return (safeLocalStorage.getItem('stitch_dvr_time_format') as '12h' | '24h') || '12h';
  });

  useEffect(() => {
    const handler = (e: any) => {
      setTimeFormat(e.detail || (safeLocalStorage.getItem('stitch_dvr_time_format') as '12h' | '24h') || '12h');
    };
    window.addEventListener('stitch-time-format-changed', handler);
    return () => window.removeEventListener('stitch-time-format-changed', handler);
  }, []);

  useEffect(() => {
    const handleFavUpdate = (e: any) => {
      if (e.detail) setFavoriteSessions(e.detail);
    };
    window.addEventListener("stitch-favorites-updated", handleFavUpdate);
    return () => window.removeEventListener("stitch-favorites-updated", handleFavUpdate);
  }, []);

  const favoritedSessionKeys = useMemo(() => {
    const set = new Set<string>();
    favoriteSessions.forEach((f) => {
      set.add(f.sessionKey);
      set.add(`${f.startMs}-${f.endMs}`);
    });
    return set;
  }, [favoriteSessions]);

  const handleToggleSessionFavorite = (group: any) => {
    const existing = favoriteSessions.find(
      (f) => f.sessionKey === group.key || (f.startMs === group.startMs && f.endMs === group.endMs)
    );
    const lastCategory = safeLocalStorage.getItem("stitch_dvr_last_session_category") || "Car DVR";
    setActiveFavModal(group);
    setFavModalTitle(existing ? existing.title : group.title || `Session (${new Date(group.startMs).toLocaleDateString()})`);
    setFavModalCategory(existing ? existing.category : lastCategory);
    setFavModalNotes(existing?.notes || "");
  };

  const handleSaveSidebarFavorite = () => {
    if (!activeFavModal) return;
    const cat = favModalCategory.trim() || "General";
    safeLocalStorage.setItem("stitch_dvr_last_session_category", cat);

    const existingIndex = favoriteSessions.findIndex(
      (f) => f.sessionKey === activeFavModal.key || (f.startMs === activeFavModal.startMs && f.endMs === activeFavModal.endMs)
    );

    let next: any[];
    if (existingIndex >= 0) {
      next = [...favoriteSessions];
      next[existingIndex] = {
        ...next[existingIndex],
        title: favModalTitle.trim() || activeFavModal.title,
        category: cat,
        notes: favModalNotes.trim(),
      };
    } else {
      const newFav = {
        id: `fav-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        sessionKey: activeFavModal.key,
        title: favModalTitle.trim() || activeFavModal.title,
        category: cat,
        notes: favModalNotes.trim(),
        startMs: activeFavModal.startMs,
        endMs: activeFavModal.endMs,
        duration: activeFavModal.duration,
        size: activeFavModal.size,
        clipCount: activeFavModal.count,
        createdAt: Date.now(),
      };
      next = [newFav, ...favoriteSessions];
    }
    setFavoriteSessions(next);
    safeLocalStorage.setItem("stitch_dvr_favorite_sessions", JSON.stringify(next));
    window.dispatchEvent(new CustomEvent("stitch-favorites-updated", { detail: next }));
    setActiveFavModal(null);
  };

  // Internal search scope if not controlled externally
  const [internalScope, setInternalScope] = useState<SearchScope>(() => {
    const incFolders = safeLocalStorage.getItem("stitch_dvr_search_inc_folders");
    const incFiles = safeLocalStorage.getItem("stitch_dvr_search_inc_files");
    return {
      includeFolders: incFolders === null ? true : incFolders === "true",
      includeFiles: incFiles === null ? true : incFiles === "true",
    };
  });

  const activeScope = searchScope || internalScope;

  const handleToggleScopeFolder = () => {
    const newScope = { ...activeScope, includeFolders: !activeScope.includeFolders };
    // Prevent both being false
    if (!newScope.includeFolders && !newScope.includeFiles) {
      newScope.includeFiles = true;
    }
    setInternalScope(newScope);
    safeLocalStorage.setItem("stitch_dvr_search_inc_folders", String(newScope.includeFolders));
    safeLocalStorage.setItem("stitch_dvr_search_inc_files", String(newScope.includeFiles));
    if (onSearchScopeChange) onSearchScopeChange(newScope);
  };

  const handleToggleScopeFile = () => {
    const newScope = { ...activeScope, includeFiles: !activeScope.includeFiles };
    // Prevent both being false
    if (!newScope.includeFolders && !newScope.includeFiles) {
      newScope.includeFolders = true;
    }
    setInternalScope(newScope);
    safeLocalStorage.setItem("stitch_dvr_search_inc_folders", String(newScope.includeFolders));
    safeLocalStorage.setItem("stitch_dvr_search_inc_files", String(newScope.includeFiles));
    if (onSearchScopeChange) onSearchScopeChange(newScope);
  };

  // Sidebar Tab: days | folders | search | history
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(() =>
    isNonStitchedMode ? "folders" : "days"
  );
  useEffect(() => {
    if (isNonStitchedMode) {
      setSidebarTab((prev) => (prev === "days" ? "folders" : prev));
    } else {
      setSidebarTab((prev) => (prev === "folders" ? "days" : prev));
    }
  }, [isNonStitchedMode]);
  const [watchHistoryCount, setWatchHistoryCount] = useState<number>(() => getWatchHistory().length);
  const [isSearchHelpOpen, setIsSearchHelpOpen] = useState(false);
  const [isAgeSearchOpen, setIsAgeSearchOpen] = useState(false);
  const [ageSearchConfig, setAgeSearchConfig] = useState<AgeSearchConfig>(() => getAgeSearchConfig());
  const [ageClockSubjects, setAgeClockSubjects] = useState<AgeClockSubject[]>(() => getStoredAgeClockSubjects());

  // 1:1 Mouse-Anchored Scroll Grip State for Calendar/Days List
  const daysVirtuosoRef = useRef<VirtuosoHandle>(null);
  const daysScrollerNodeRef = useRef<HTMLElement | null>(null);
  const daysTrackRef = useRef<HTMLDivElement | null>(null);
  const isDraggingDaysRef = useRef(false);
  const daysDragStartRef = useRef({ mouseY: 0, startThumbTop: 0, maxThumbTop: 1 });
  const daysHasDraggedRef = useRef(false);

  const [daysScrollRatio, setDaysScrollRatio] = useState(0);
  const [isDraggingDaysGrip, setIsDraggingDaysGrip] = useState(false);
  const [daysDragRatio, setDaysDragRatio] = useState<number | null>(null);
  const [daysTrackHeight, setDaysTrackHeight] = useState(400);

  useEffect(() => {
    if (!daysTrackRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          setDaysTrackHeight(entry.contentRect.height);
        }
      }
    });
    observer.observe(daysTrackRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const scroller = daysScrollerNodeRef.current;
    if (!scroller) return;

    const handleScroll = () => {
      if (isDraggingDaysRef.current) return;
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      const maxScroll = scrollHeight - clientHeight;
      if (maxScroll > 0) {
        setDaysScrollRatio(Math.max(0, Math.min(1, scrollTop / maxScroll)));
      } else {
        setDaysScrollRatio(0);
      }
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleAgeSearchChange = (e: any) => {
      if (e.detail) {
        setAgeSearchConfig(e.detail);
      } else {
        setAgeSearchConfig(getAgeSearchConfig());
      }
      setAgeClockSubjects(getStoredAgeClockSubjects());
    };
    const handleSubjectsChange = () => {
      setAgeClockSubjects(getStoredAgeClockSubjects());
    };
    window.addEventListener("stitch-age-search-config-changed" as any, handleAgeSearchChange);
    window.addEventListener("stitch-age-clock-members-changed" as any, handleSubjectsChange);
    return () => {
      window.removeEventListener("stitch-age-search-config-changed" as any, handleAgeSearchChange);
      window.removeEventListener("stitch-age-clock-members-changed" as any, handleSubjectsChange);
    };
  }, []);
  const [searchInput, setSearchInput] = useState<string>(searchQuery || "");
  const [currentMatchIndex, setCurrentMatchIndex] = useState<number>(0);

  useEffect(() => {
    setSearchInput(searchQuery || "");
  }, [searchQuery]);

  useEffect(() => {
    const updateCount = () => {
      setWatchHistoryCount(getWatchHistory().length);
    };
    window.addEventListener("stitch-watch-history-updated", updateCount);
    return () => window.removeEventListener("stitch-watch-history-updated", updateCount);
  }, []);

  // Search engine configuration (pre-roll offset, size filter, duration filter, etc.)
  const [searchConfig, setSearchConfig] = useState<SearchEngineConfig>(() =>
    getSearchEngineConfig()
  );

  useEffect(() => {
    const handleConfigUpdate = () => {
      setSearchConfig(getSearchEngineConfig());
    };
    window.addEventListener("stitch-search-config-updated", handleConfigUpdate);
    return () => {
      window.removeEventListener("stitch-search-config-updated", handleConfigUpdate);
    };
  }, []);

  // AI Visual Search hook state (OFF by default)
  const [aiConfig, setAiConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState<boolean>(false);
  const [isAiScanning, setIsAiScanning] = useState<boolean>(false);
  const [aiProgress, setAiProgress] = useState<AiVisionProgress | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResultsMap, setAiResultsMap] = useState<Record<string, AiVisionMatchResult>>({});
  const [aiActiveQuery, setAiActiveQuery] = useState<string>("");
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onAiConfigChanged = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as AiVisionConfig | undefined;
      const next = detail || getAiVisionConfig();
      setAiConfig(next);
      if (next.provider === "off") {
        aiAbortRef.current?.abort();
        setIsAiScanning(false);
      }
    };
    window.addEventListener("stitch-ai-vision-config-changed", onAiConfigChanged);
    return () => {
      window.removeEventListener("stitch-ai-vision-config-changed", onAiConfigChanged);
      aiAbortRef.current?.abort();
    };
  }, []);

  const hasAiResults = useMemo(
    () => isAiScanning || Object.keys(aiResultsMap).length > 0 || Boolean(aiActiveQuery),
    [isAiScanning, aiResultsMap, aiActiveQuery]
  );

  const handleClearAiSearch = useCallback(() => {
    aiAbortRef.current?.abort();
    setIsAiScanning(false);
    setAiProgress(null);
    setAiError(null);
    setAiResultsMap({});
    setAiActiveQuery("");
  }, []);

  const matchingVideos = useMemo(() => {
    const hasTextQuery = !!(searchQuery && searchQuery.trim());
    const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

    if (hasAiResults) {
      return videos
        .filter((v) => !v.excluded && aiResultsMap[v.id]?.match)
        .sort((a, b) => (aiResultsMap[b.id]?.confidence || 0) - (aiResultsMap[a.id]?.confidence || 0));
    }

    if (!hasTextQuery && !isAgeSearchActive) return [];

    return videos
      .filter((v) => {
        if (v.excluded) return false;
        let matchesText = true;
        if (hasTextQuery) {
          matchesText = isVideoMatchingSearch(v, searchQuery, activeScope, searchConfig).matches;
        }
        let matchesAge = true;
        if (isAgeSearchActive) {
          matchesAge = evaluateAgeSearchForTimestamp(v.startTime, ageClockSubjects, ageSearchConfig, v.duration || 0).isMatch;
        }
        return matchesText && matchesAge;
      })
      .sort((a, b) => a.startTime - b.startTime);
  }, [videos, searchQuery, activeScope, searchConfig, ageSearchConfig, ageClockSubjects, hasAiResults, aiResultsMap]);

  // Keep currentMatchIndex in sync with activePlayingVideo
  useEffect(() => {
    if (!activePlayingVideo || matchingVideos.length === 0) return;
    const idx = matchingVideos.findIndex((v) => v.id === activePlayingVideo.id);
    if (idx !== -1) {
      setCurrentMatchIndex(idx);
    }
  }, [activePlayingVideo, matchingVideos]);

  // Record search history upon debounced query
  useEffect(() => {
    if (!searchQuery || !searchQuery.trim()) return;
    const timer = setTimeout(() => {
      addSearchHistoryItem(searchQuery.trim(), matchingVideos.length, activeScope);
    }, 2000);
    return () => clearTimeout(timer);
  }, [searchQuery, matchingVideos.length, activeScope]);

  const handleClearSearch = () => {
    setSearchInput("");
    handleClearAiSearch();
    if (onSearchQueryChange) {
      onSearchQueryChange("");
    }
    if (sidebarTab === "search") {
      setSidebarTab("days");
    }
  };

  const handleNextMatch = () => {
    if (matchingVideos.length === 0) return;
    const nextIdx = (currentMatchIndex + 1) % matchingVideos.length;
    setCurrentMatchIndex(nextIdx);
    if (onJumpToVideo) {
      const v = matchingVideos[nextIdx];
      const match = searchQuery && searchQuery.trim() ? isVideoMatchingSearch(v, searchQuery, activeScope, searchConfig) : { matches: true, actionTime: null };
      const vDur = v.duration || 0;
      const isCutClip = vDur > 0 && match.actionTime && (match.actionTime.actionSeconds >= vDur || match.actionTime.jumpSeconds >= vDur);
      const jumpOffsetSec = (match.actionTime && !isCutClip) ? match.actionTime.jumpSeconds : 0;
      const jumpTime = v.startTime + jumpOffsetSec * 1000;
      onJumpToVideo(jumpTime, v, { autoPlay: searchConfig.autoPlayOnJump, fromSearch: true, offsetSec: jumpOffsetSec });
    }
  };

  const handlePrevMatch = () => {
    if (matchingVideos.length === 0) return;
    const prevIdx = (currentMatchIndex - 1 + matchingVideos.length) % matchingVideos.length;
    setCurrentMatchIndex(prevIdx);
    if (onJumpToVideo) {
      const v = matchingVideos[prevIdx];
      const match = searchQuery && searchQuery.trim() ? isVideoMatchingSearch(v, searchQuery, activeScope, searchConfig) : { matches: true, actionTime: null };
      const vDur = v.duration || 0;
      const isCutClip = vDur > 0 && match.actionTime && (match.actionTime.actionSeconds >= vDur || match.actionTime.jumpSeconds >= vDur);
      const jumpOffsetSec = (match.actionTime && !isCutClip) ? match.actionTime.jumpSeconds : 0;
      const jumpTime = v.startTime + jumpOffsetSec * 1000;
      onJumpToVideo(jumpTime, v, { autoPlay: searchConfig.autoPlayOnJump, fromSearch: true, offsetSec: jumpOffsetSec });
    }
  };
  
  const getDefaultSidebarWidth = useCallback(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1920;
    if (w >= 2560) return 380; // 2K/4K monitor (unshrunk >= 100%)
    if (w < 900) return Math.max(240, Math.round(w * 0.36)); // Narrow split/mobile viewport
    return 368; // Default desktop/laptop width so all sidebar text renders at 100% with no shrinking or truncation
  }, []);

  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_sidebar_width');
    const migrated = safeLocalStorage.getItem('stitch_dvr_sidebar_width_v2_migrated') === '1';
    const defW = getDefaultSidebarWidth();
    if (!migrated) {
      safeLocalStorage.setItem('stitch_dvr_sidebar_width_v2_migrated', '1');
      if (!saved || saved === '280' || saved === '320') {
        if (saved) safeLocalStorage.setItem('stitch_dvr_sidebar_width', String(defW));
        return defW;
      }
    }
    if (saved) {
      const parsed = parseInt(saved, 10);
      if (!isNaN(parsed) && parsed >= 200) return parsed;
    }
    return defW;
  });
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);
  const [isFullWindowActive, setIsFullWindowActive] = useState(false);

  // Adaptive font scaling factor based on left panel width:
  // Baseline is 368px (1.0 = standard 100% font size, zero text shrinking).
  // When user reduces width below 368px, text shrinks smoothly down to the 8px CSS floor.
  // When expanded above 368px, text scales gracefully up to 1.15x.
  const adaptiveScale = useMemo(() => {
    const baseWidth = 368;
    if (sidebarWidth >= baseWidth) {
      return Math.min(1.15, 1.0 + (sidebarWidth - baseWidth) * 0.0008);
    }
    const ratio = sidebarWidth / baseWidth;
    // Adaptive scaling down to narrow widths, strictly governed by minimum font size 8 (8px) floor in CSS
    return Math.max(0.55, Math.round(ratio * 1000) / 1000);
  }, [sidebarWidth]);

  useEffect(() => {
    const handleFullWindow = (e: any) => {
      if (e.detail && typeof e.detail.isFullWindow === "boolean") {
        setIsFullWindowActive(e.detail.isFullWindow);
      }
    };
    window.addEventListener("stitch-fullwindow-change" as any, handleFullWindow);
    return () => window.removeEventListener("stitch-fullwindow-change" as any, handleFullWindow);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return;
      const minW = 200; // Allow graceful narrow adjustment down to 200px
      const maxW = Math.max(480, window.innerWidth * 0.45);
      const newWidth = Math.min(Math.max(minW, e.clientX), maxW);
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      if (isResizingRef.current) {
        isResizingRef.current = false;
        setIsResizing(false);
        document.body.style.cursor = '';
        safeLocalStorage.setItem('stitch_dvr_sidebar_width', String(sidebarWidth));
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [sidebarWidth]);
  
  const activeFilter = filters.length > 0 ? filters[filters.length - 1] : null;

  const dateFilteredVideos = useMemo(() => {
    return activeFilter 
      ? videos.filter(v => v.startTime >= activeFilter.start && v.startTime <= activeFilter.end)
      : videos;
  }, [videos, activeFilter]);

  // Hourly density distribution (0h to 23h) across the active date-filtered dataset
  const hourlyDensity = useMemo(() => {
    const counts = new Array(24).fill(0);
    const sizes = new Array(24).fill(0);
    const durations = new Array(24).fill(0);
    const reusableDate = new Date(0);
    for (let i = 0; i < dateFilteredVideos.length; i++) {
      const v = dateFilteredVideos[i];
      reusableDate.setTime(v.startTime);
      const h = reusableDate.getHours();
      counts[h] += 1;
      sizes[h] += v.size;
      durations[h] += v.duration || 0;
    }
    const maxCount = Math.max(1, ...counts);
    return { counts, sizes, durations, maxCount };
  }, [dateFilteredVideos]);

  // Apply diurnal Daypart filter if active
  const filteredVideos = useMemo(() => {
    if (daypartFilter === 'all') return dateFilteredVideos;
    return dateFilteredVideos.filter(v => isVideoMatchingDaypart(v, daypartFilter));
  }, [dateFilteredVideos, daypartFilter]);

  const handleRunSidebarAiScan = useCallback(async () => {
    if (aiConfig.provider === "off") {
      setIsAiSettingsOpen(true);
      return;
    }
    const q = (searchInput || searchQuery || "").trim();
    if (!q) {
      setAiError("Type what to look for in the File Search box first (e.g. \"sunset\" or \"track light head\").");
      setSidebarTab("search");
      return;
    }

    const candidates = videos.filter((v) => {
      if (v.excluded) return false;
      if (timeRange && !isEntireTimelineView) {
        if (v.startTime < timeRange.start || v.startTime > timeRange.end) return false;
      }
      if (daypartFilter !== "all" && !isVideoMatchingDaypart(v, daypartFilter)) {
        return false;
      }
      if (ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0) {
        const ageEval = evaluateAgeSearchForTimestamp(v.startTime, ageClockSubjects, ageSearchConfig, v.duration || 0);
        if (!ageEval.isMatch) return false;
      }
      return true;
    });

    if (candidates.length === 0) {
      setAiError("No visible media clips match the active date/daypart filter.");
      setSidebarTab("search");
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setSidebarTab("search");
    setAiActiveQuery(q);
    setAiResultsMap({});
    setAiError(null);
    setIsAiScanning(true);
    setAiProgress({
      scanned: 0,
      total: candidates.length,
      matchesFound: 0,
      currentItemName: candidates[0]?.name || "",
      statusText: "Starting AI visual scan...",
    });

    try {
      const summary = await runAiVisionSearch({
        query: q,
        videos: candidates,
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
      if ((err as Error)?.name !== "AbortError") {
        setAiError(err instanceof Error ? err.message : "AI visual scan failed.");
      }
    } finally {
      setIsAiScanning(false);
    }
  }, [
    aiConfig,
    searchInput,
    searchQuery,
    videos,
    timeRange,
    isEntireTimelineView,
    daypartFilter,
    ageSearchConfig,
    ageClockSubjects,
  ]);

  // Aggregate stats globally (or filtered) — memoized so hover/scroll/playback ticks never rescan 100k+ items
  const stats = useMemo(() => {
    let size = 0;
    let duration = 0;
    for (let i = 0; i < filteredVideos.length; i++) {
      const v = filteredVideos[i];
      size += v.size;
      duration += v.duration || 0;
    }
    return { size, duration, count: filteredVideos.length };
  }, [filteredVideos]);

  const getSourceFolderKey = (v: VideoFile): string => {
    if (v.absolutePath) {
      const parts = v.absolutePath.replace(/\//g, "\\").split("\\");
      parts.pop();
      return parts.join("\\") || "Root Folder";
    }
    if (v.file?.webkitRelativePath) {
      const parts = v.file.webkitRelativePath.replace(/\//g, "\\").split("\\");
      parts.pop();
      return parts.join("\\") || "Root Folder";
    }
    if (v.relativePath) {
      const parts = v.relativePath.replace(/\//g, "\\").split("\\");
      parts.pop();
      return parts.join("\\") || "Root Folder";
    }
    return "Root Folder";
  };

  const getGroupKey = (startTime: number, grp: Grouping, v?: VideoFile) => {
    const d = new Date(startTime);
    if (grp === 'day') {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (grp === 'week') {
      const start = getStartOfWeek(startTime);
      const end = getEndOfWeek(startTime);
      return `${new Date(start).toLocaleDateString()} - ${new Date(end).toLocaleDateString()}`;
    }
    if (grp === 'month') {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    if (grp === 'year') {
      return `${d.getFullYear()}`;
    }
    if (grp === 'hour') {
      const h = d.getHours();
      return `hour-${String(h).padStart(2, '0')}`;
    }
    if (grp === 'source' && v) {
      return getSourceFolderKey(v);
    }
    return '';
  };

  const getGroupRange = (startTime: number, grp: Grouping) => {
    if (grp === 'day') return { start: getStartOfDay(startTime), end: getEndOfDay(startTime) };
    if (grp === 'week') return { start: getStartOfWeek(startTime), end: getEndOfWeek(startTime) };
    if (grp === 'month') return { start: getStartOfMonth(startTime), end: getEndOfMonth(startTime) };
    if (grp === 'year') return { start: getStartOfYear(startTime), end: getEndOfYear(startTime) };
    return { start: getStartOfDay(startTime), end: getEndOfDay(startTime) };
  };

  const formatGroupName = (key: string, grp: Grouping, startMs: number, customTitle?: string) => {
    if (customTitle) return customTitle;
    if (grp === 'day') return new Date(startMs).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    if (grp === 'week') {
      const s = new Date(getStartOfWeek(startMs));
      const e = new Date(getEndOfWeek(startMs));
      if (s.getFullYear() !== e.getFullYear()) {
        return `${s.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} to ${e.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      }
      if (s.getMonth() !== e.getMonth()) {
        return `${s.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} to ${e.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      }
      return `${s.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} to ${e.getDate()}, ${e.getFullYear()}`;
    }
    if (grp === 'month') return new Date(startMs).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if (grp === 'year') return key;
    if (grp === 'hour') {
      const h = parseInt(key.replace('hour-', ''), 10);
      const nextH = (h + 1) % 24;
      const h12 = h % 12 || 12;
      const ampm = h >= 12 ? 'PM' : 'AM';
      const nextH12 = nextH % 12 || 12;
      const nextAmpm = nextH >= 12 ? 'PM' : 'AM';
      return timeFormat === '24h'
        ? `${String(h).padStart(2, '0')}:00 - ${String(nextH).padStart(2, '0')}:00`
        : `${h12}:00 ${ampm} - ${nextH12}:00 ${nextAmpm}`;
    }
    if (grp === 'source') {
      return formatFolderDisplay(key, 36);
    }
    return key;
  };

  // Group by currently selected grouping (memoized with fast single-pass bucket caching for 100k+ items)
  const sortedGroups = useMemo(() => {
    const total = filteredVideos.length;
    if (total === 0) return [];

    if (grouping === 'session') {
      // Check if already sorted ascending to avoid cloning/sorting 100k+ items unnecessarily
      let isSorted = true;
      for (let i = 1; i < total; i++) {
        if (filteredVideos[i].startTime < filteredVideos[i - 1].startTime) {
          isSorted = false;
          break;
        }
      }
      const chronological = isSorted
        ? filteredVideos
        : [...filteredVideos].sort((a, b) => a.startTime - b.startTime);

      const sessionList: Array<{
        key: string;
        title: string;
        fullPath?: string;
        startMs: number;
        endMs: number;
        size: number;
        duration: number;
        count: number;
        videos: VideoFile[];
      }> = [];

      const GAP_MS = 20 * 60 * 1000;
      let curStartMs = chronological[0].startTime;
      let curEndMs = curStartMs + (chronological[0].duration ? chronological[0].duration * 1000 : 2000);
      let curSize = chronological[0].size;
      let curDuration = chronological[0].duration || 0;
      let curCount = 1;

      const pushSession = (startMs: number, endMsRaw: number, size: number, duration: number, count: number) => {
        const endMs = Math.max(startMs + 1000, endMsRaw);
        const num = sessionList.length + 1;
        const sDate = new Date(startMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        const sTime = new Date(startMs).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });
        const eTime = new Date(endMs).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });
        sessionList.push({
          key: `session-${num}`,
          title: `Session #${num}: ${sDate} (${sTime} - ${eTime})`,
          startMs,
          endMs,
          size,
          duration,
          count,
          videos: [],
        });
      };

      for (let i = 1; i < total; i++) {
        const v = chronological[i];
        const vEnd = v.startTime + (v.duration ? v.duration * 1000 : 2000);
        if (v.startTime - curEndMs <= GAP_MS) {
          if (vEnd > curEndMs) curEndMs = vEnd;
          curSize += v.size;
          curDuration += v.duration || 0;
          curCount += 1;
        } else {
          pushSession(curStartMs, curEndMs, curSize, curDuration, curCount);
          curStartMs = v.startTime;
          curEndMs = vEnd;
          curSize = v.size;
          curDuration = v.duration || 0;
          curCount = 1;
        }
      }
      pushSession(curStartMs, curEndMs, curSize, curDuration, curCount);
      return sessionList.reverse(); // Newest session first
    }

    if (grouping === 'source') {
      const sourceMap = new Map<string, {
        key: string;
        title: string;
        fullPath: string;
        startMs: number;
        endMs: number;
        size: number;
        duration: number;
        count: number;
        videos: VideoFile[];
      }>();

      for (let i = 0; i < total; i++) {
        const v = filteredVideos[i];
        const fKey = getSourceFolderKey(v);
        const vEnd = v.startTime + (v.duration ? v.duration * 1000 : 2000);
        let grp = sourceMap.get(fKey);
        if (!grp) {
          grp = {
            key: fKey,
            title: formatFolderDisplay(fKey, 38),
            fullPath: formatWindowsPath(fKey),
            startMs: v.startTime,
            endMs: vEnd,
            size: 0,
            duration: 0,
            count: 0,
            videos: [],
          };
          sourceMap.set(fKey, grp);
        }
        grp.size += v.size;
        grp.duration += v.duration || 0;
        grp.count += 1;
        if (v.startTime < grp.startMs) grp.startMs = v.startTime;
        if (vEnd > grp.endMs) grp.endMs = vEnd;
        grp.videos.push(v);
      }

      return Array.from(sourceMap.values()).sort((a, b) => b.size - a.size); // Largest source first
    }

    if (grouping === 'hour') {
      const hourBuckets: Array<{
        key: string;
        title: string;
        startMs: number;
        endMs: number;
        size: number;
        duration: number;
        count: number;
        videos: VideoFile[];
        hourNum: number;
      } | null> = new Array(24).fill(null);

      const reusableDate = new Date(0);
      for (let i = 0; i < total; i++) {
        const v = filteredVideos[i];
        reusableDate.setTime(v.startTime);
        const h = reusableDate.getHours();
        const vEnd = v.startTime + (v.duration ? v.duration * 1000 : 2000);
        let grp = hourBuckets[h];
        if (!grp) {
          const nextH = (h + 1) % 24;
          const ampm = h >= 12 ? 'PM' : 'AM';
          const h12 = h % 12 || 12;
          const nextH12 = nextH % 12 || 12;
          const nextAmpm = nextH >= 12 ? 'PM' : 'AM';
          const titleStr = timeFormat === '24h'
            ? `${String(h).padStart(2, '0')}:00 - ${String(nextH).padStart(2, '0')}:00`
            : `${h12}:00 ${ampm} - ${nextH12}:00 ${nextAmpm}`;
          grp = {
            key: `hour-${String(h).padStart(2, '0')}`,
            title: titleStr,
            startMs: v.startTime,
            endMs: vEnd,
            size: 0,
            duration: 0,
            count: 0,
            videos: [],
            hourNum: h,
          };
          hourBuckets[h] = grp;
        }
        grp.size += v.size;
        grp.duration += v.duration || 0;
        grp.count += 1;
        if (v.startTime < grp.startMs) grp.startMs = v.startTime;
        if (vEnd > grp.endMs) grp.endMs = vEnd;
      }

      return hourBuckets.filter((g): g is NonNullable<typeof g> => g !== null);
    }

    // Default Calendar groupings: 'day' | 'week' | 'month' | 'year'
    // Cache last bucket range so sorted consecutive items skip Date allocations entirely
    const groupedMap = new Map<string, any>();
    let lastBucket: any = null;
    for (let i = 0; i < total; i++) {
      const v = filteredVideos[i];
      const ts = v.startTime;
      let bucket = lastBucket;
      if (!bucket || ts < bucket.startMs || ts > bucket.endMs) {
        const key = getGroupKey(ts, grouping, v);
        bucket = groupedMap.get(key);
        if (!bucket) {
          const range = getGroupRange(ts, grouping);
          bucket = { key, startMs: range.start, endMs: range.end, size: 0, duration: 0, count: 0, videos: [] };
          groupedMap.set(key, bucket);
        }
        lastBucket = bucket;
      }
      bucket.size += v.size;
      bucket.duration += v.duration || 0;
      bucket.count += 1;
    }

    return Array.from(groupedMap.values()).sort((a: any, b: any) => b.startMs - a.startMs); // newest first
  }, [filteredVideos, grouping, timeFormat]);

  // Computed Days Thumb Height & 1:1 Mouse-Anchored Position
  const daysComputedThumbHeight = useMemo(() => {
    if (sortedGroups.length === 0) return 40;
    const visibleRatio = Math.min(1, Math.max(0.08, 5 / sortedGroups.length));
    return Math.max(32, Math.min(daysTrackHeight * 0.85, Math.round(daysTrackHeight * visibleRatio)));
  }, [sortedGroups.length, daysTrackHeight]);

  const maxDaysThumbTop = Math.max(1, daysTrackHeight - daysComputedThumbHeight);
  const effectiveDaysRatio = isDraggingDaysGrip && daysDragRatio !== null ? daysDragRatio : daysScrollRatio;
  const daysThumbTop = Math.max(0, Math.min(maxDaysThumbTop, effectiveDaysRatio * maxDaysThumbTop));

  const handleDaysThumbMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!daysTrackRef.current) return;

    const trackRect = daysTrackRef.current.getBoundingClientRect();
    const currentTrackH = trackRect.height;
    const thumbH = daysComputedThumbHeight;
    const maxTTop = Math.max(1, currentTrackH - thumbH);
    const startRatio = daysDragRatio !== null ? daysDragRatio : daysScrollRatio;
    const currentTTop = Math.max(0, Math.min(maxTTop, startRatio * maxTTop));

    isDraggingDaysRef.current = true;
    daysHasDraggedRef.current = false;
    daysDragStartRef.current = {
      mouseY: e.clientY,
      startThumbTop: currentTTop,
      maxThumbTop: maxTTop,
    };

    setIsDraggingDaysGrip(true);
    setDaysDragRatio(startRatio);
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    const onMouseMove = (moveEvent: MouseEvent) => {
      moveEvent.preventDefault();
      if (!isDraggingDaysRef.current) return;
      daysHasDraggedRef.current = true;

      const deltaY = moveEvent.clientY - daysDragStartRef.current.mouseY;
      const newThumbTop = Math.max(
        0,
        Math.min(daysDragStartRef.current.maxThumbTop, daysDragStartRef.current.startThumbTop + deltaY)
      );
      const newRatio = newThumbTop / daysDragStartRef.current.maxThumbTop;

      setDaysDragRatio(newRatio);
      setDaysScrollRatio(newRatio);

      // 1:1 Synchronized scroll update
      if (daysVirtuosoRef.current && sortedGroups.length > 0) {
        const maxIdx = Math.max(0, sortedGroups.length - 1);
        const targetIndex = Math.min(maxIdx, Math.round(newRatio * maxIdx));
        daysVirtuosoRef.current.scrollToIndex({
          index: targetIndex,
          align: newRatio >= 0.99 ? "end" : "start",
          behavior: "auto",
        });
      } else if (daysScrollerNodeRef.current) {
        const scroller = daysScrollerNodeRef.current;
        const maxScroll = scroller.scrollHeight - scroller.clientHeight;
        if (maxScroll > 0) {
          scroller.scrollTop = newRatio * maxScroll;
        }
      }
    };

    const onMouseUp = () => {
      isDraggingDaysRef.current = false;
      setIsDraggingDaysGrip(false);
      setDaysDragRatio(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);

      setTimeout(() => {
        daysHasDraggedRef.current = false;
      }, 60);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleDaysTrackClick = (e: React.MouseEvent) => {
    if (daysHasDraggedRef.current || isDraggingDaysRef.current) return;
    if (!daysTrackRef.current) return;
    const trackRect = daysTrackRef.current.getBoundingClientRect();
    const currentTrackH = trackRect.height;
    const thumbH = daysComputedThumbHeight;
    const maxTTop = Math.max(1, currentTrackH - thumbH);
    const clickY = e.clientY - trackRect.top - (thumbH / 2);
    const newThumbTop = Math.max(0, Math.min(maxTTop, clickY));
    const newRatio = newThumbTop / maxTTop;

    setDaysScrollRatio(newRatio);
    if (daysVirtuosoRef.current && sortedGroups.length > 0) {
      const maxIdx = Math.max(0, sortedGroups.length - 1);
      const targetIndex = Math.min(maxIdx, Math.round(newRatio * maxIdx));
      daysVirtuosoRef.current.scrollToIndex({
        index: targetIndex,
        align: newRatio >= 0.99 ? "end" : "start",
        behavior: "auto",
      });
    } else if (daysScrollerNodeRef.current) {
      const scroller = daysScrollerNodeRef.current;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll > 0) {
        scroller.scrollTop = newRatio * maxScroll;
      }
    }
  };

  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null);
  const activeGroupKeyRef = useRef<string | null>(null);
  activeGroupKeyRef.current = activeGroupKey;

  useEffect(() => {
    const handleFocusTimeChange = (e: CustomEvent<{ timestamp: number }>) => {
      const ts = e.detail.timestamp;
      const matchingGroup = sortedGroups.find(g => ts >= g.startMs && ts <= g.endMs);
      const nextKey = matchingGroup ? matchingGroup.key : null;
      if (nextKey !== activeGroupKeyRef.current) {
        activeGroupKeyRef.current = nextKey;
        setActiveGroupKey(nextKey);
      }
    };
    
    // Update initially
    const initialTs = getGlobalFocusTime();
    const matchingGroup = sortedGroups.find(g => initialTs >= g.startMs && initialTs <= g.endMs);
    const nextInitKey = matchingGroup ? matchingGroup.key : null;
    if (nextInitKey !== activeGroupKeyRef.current) {
      activeGroupKeyRef.current = nextInitKey;
      setActiveGroupKey(nextInitKey);
    }

    window.addEventListener('timeline-focus-time-change' as any, handleFocusTimeChange);
    return () => {
      window.removeEventListener('timeline-focus-time-change' as any, handleFocusTimeChange);
    };
  }, [sortedGroups]);

  const handleDrillDown = (group: any, targetGrouping: Grouping) => {
    const label = formatGroupName(group.key, grouping, group.startMs);
    setFilters([...filters, { label, start: group.startMs, end: group.endMs }]);
    setGrouping(targetGrouping);
  };

  const popFilter = (index: number) => {
    setFilters(filters.slice(0, index + 1));
  };

  return (
    <div 
      style={{
        width: `${sidebarWidth}px`,
        ['--sidebar-adaptive-scale' as any]: String(adaptiveScale),
      }}
      className="stitch-adaptive-sidebar bg-zinc-950 border-r border-zinc-800 flex flex-col h-screen overflow-visible relative shrink-0 select-none"
    >
      
      {/* Resizer Handle — positioned strictly to the right of the left panel border so it never overlaps internal scrollbars */}
      {!isFullWindowActive && (
        <div
          onMouseDown={(e) => {
            e.preventDefault();
            isResizingRef.current = true;
            setIsResizing(true);
            document.body.style.cursor = 'col-resize';
          }}
          onDoubleClick={() => {
            const defaultWidth = getDefaultSidebarWidth();
            setSidebarWidth(defaultWidth);
            safeLocalStorage.setItem('stitch_dvr_sidebar_width', String(defaultWidth));
          }}
          style={{ left: 'calc(100% + 1px)' }}
          className="absolute top-0 w-2.5 h-full cursor-col-resize hover:bg-blue-500/20 transition-all z-40 active:bg-blue-600/35 group select-none flex items-center justify-center"
          title={`Drag to resize sidebar width (${sidebarWidth}px • ${Math.round(adaptiveScale * 100)}% font scale, min font 8) • Double-click to reset`}
        >
          <div className="w-[2px] h-full bg-transparent group-hover:bg-blue-400/90 group-active:bg-blue-400 transition-colors" />
          <div className="absolute top-1/2 -translate-y-1/2 w-1 h-10 rounded-full bg-zinc-700/75 group-hover:bg-blue-400 group-active:bg-blue-300 shadow-sm transition-colors pointer-events-none" />
          
          {/* Subtle live indicator badge during dragging */}
          {isResizing && (
            <div className="absolute top-1/2 -translate-y-1/2 left-4 pointer-events-none bg-blue-600 text-white text-[11px] font-mono px-2 py-1 rounded shadow-xl whitespace-nowrap z-50 border border-blue-400/80">
              {sidebarWidth}px • {Math.round(adaptiveScale * 100)}% (min font 8)
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden">
      
      {/* Header */}
      <div data-font-group="app_title" className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0 bg-zinc-950 font-group-hover-highlight min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2 truncate">
            Stitch DVR Player
          </h1>
        </div>
        {onHidePanel && (
          <button
            type="button"
            onClick={onHidePanel}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer shrink-0 active:scale-95"
            title="Hide Left Panel"
            aria-label="Hide Left Panel"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Album Row with Storage, Footage, and Items stats on the same row */}
      <div className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex flex-col gap-1.5 shrink-0 min-w-0">
        <div className="flex items-center justify-between min-w-0">
          <div data-font-group="sidebar_album_title" className="flex items-center gap-1.5 text-base font-bold text-zinc-100 truncate font-group-hover-highlight min-w-0">
            <Database className="w-4 h-4 text-blue-400 shrink-0" />
            <span
              className={`truncate ${onOpenScanDetails ? "cursor-pointer" : ""}`}
              onClick={onOpenScanDetails}
            >
              Album: {activeAlbumName || "Car DVR"}
            </span>
          </div>
        </div>

        {/* 3 stats on same row: Total Storage (left), Total Footage (center), Items (right) */}
        <div data-font-group="sidebar_album_stats" className="font-group-hover-highlight flex flex-col gap-1 pt-1 border-t border-zinc-800/60 min-w-0">
          {/* Each stat stays whole; the row wraps when the sidebar is too narrow for all three */}
          <div className="flex flex-wrap items-center justify-between text-xs font-mono gap-x-3 gap-y-0.5 min-w-0">
            <div className="whitespace-nowrap" title={`Total Storage: ${formatBytes(stats.size)}`}>
              <span className="text-zinc-500">Storage: </span>
              <span className="text-zinc-200 font-semibold">{formatBytes(stats.size).replace(' ', '')}</span>
            </div>
            <div className="whitespace-nowrap" title={`Total Footage: ${formatDuration(stats.duration)}`}>
              <span className="text-zinc-500">Footage: </span>
              <span className="text-zinc-200 font-semibold">
                {stats.duration >= 100 * 3600 ? `${Math.floor(stats.duration / 3600).toLocaleString()}h` : formatInfoDuration(stats.duration)}
              </span>
            </div>
            <div className="whitespace-nowrap" title={`Total Items: ${stats.count.toLocaleString()}`}>
              <span className="text-zinc-500">Items: </span>
              <span className="text-zinc-200 font-semibold">{stats.count.toLocaleString()}</span>
            </div>
          </div>

          <button 
            onClick={() => {
              if (!albumSpan) return;
              const targetStart = getStartOfDay(albumSpan.start);
              const targetEnd = getEndOfDay(albumSpan.end);

              // Requirement 4: Resets/cancels ALL searches, 24 Hours/Sources/Sessions filters, and displays ENTIRE album
              setFilters([]);
              setGrouping('day');
              setDaypartFilter('all');
              setSearchInput("");
              setActiveFilterOrigin(null);
              window.dispatchEvent(new CustomEvent('stitch-filter-origin-changed', { detail: { origin: null } }));
              if (onSearchQueryChange) onSearchQueryChange("");
              if (onToggleTimelineFiltered) onToggleTimelineFiltered(false);
              setExplorerDrive(null);

              const targetView = activeViewMode === 'thumbnails' ? 'thumbnails' : 'player';
              onSelectRange(targetStart, targetEnd, targetView);
            }}
            className="w-full bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold py-1 px-1.5 rounded-lg transition-colors border border-zinc-700 hover:border-zinc-650 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-sm mt-0.5 overflow-hidden min-w-0"
            title={activeViewMode === 'thumbnails' ? 'Reset all filters and show all loaded thumbnails' : 'Reset all filters and view the entire album timeline'}
          >
            <Clock className="w-3 h-3 text-blue-400 shrink-0" />
            <span className="truncate">
              {activeViewMode === 'thumbnails' ? 'View All Loaded Media' : 'View Entire Album Timeline'}
            </span>
          </button>
        </div>
      </div>

      {/* Quick Drive Access Bar (Click any drive to browse in Left Panel) */}
      {!explorerDrive && (
        <div className="px-2.5 py-1.5 border-b border-zinc-800/80 bg-zinc-950/90 shrink-0">
          <DriveAuthBar
            authorizedDrives={authorizedDrives}
            expiredDrives={expiredDrives}
            albums={albums}
            isDesktopMode={isDesktopMode}
            systemDrives={systemDrives}
            isScanningDrives={isScanningDrives}
            onRescanDrives={onRescanDrives}
            onAuthorizeDrive={(letter) => onAuthorizeDrive ? onAuthorizeDrive(letter) : undefined}
            onOpenDriveExplorer={(drv) => setExplorerDrive(drv)}
            className="px-2 py-1 border-zinc-800/80 bg-zinc-900/50"
          />
        </div>
      )}

      {/* Explorer Mode vs Calendar / Days Mode */}
      {explorerDrive ? (
        <LeftDriveExplorer
          initialDrive={explorerDrive}
          systemDrives={systemDrives}
          isDesktopMode={isDesktopMode}
          authorizedDrives={authorizedDrives}
          expiredDrives={expiredDrives}
          isScanningDrives={isScanningDrives}
          onRescanDrives={onRescanDrives}
          onAuthorizeDrive={(letter) => onAuthorizeDrive ? onAuthorizeDrive(letter) : undefined}
          albums={albums}
          loadedVideos={videos}
          onClose={() => setExplorerDrive(null)}
          onPlaySingleMedia={(media) => onPlaySingleMedia?.(media)}
          onAddPathToAlbum={(albumId, targetPath) => onAddPathToAlbum?.(albumId, targetPath)}
        />
      ) : (
      <div className="flex-grow flex flex-col p-3 overflow-hidden min-h-0 min-w-0">
        
        {/* Breadcrumb Filters */}
        {filters.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 mb-3 text-xs font-mono text-zinc-400 shrink-0 min-w-0">
             <button 
               onClick={() => { setFilters([]); setGrouping('year'); }}
               className="hover:text-white transition-colors p-1 truncate"
             >
               All Time
             </button>
             {filters.map((f, i) => (
               <div key={i} className="flex items-center gap-1 min-w-0">
                 <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" />
                 <button 
                   onClick={() => popFilter(i)}
                   className={`${i === filters.length - 1 ? 'text-white font-medium' : 'hover:text-white transition-colors'} p-1 truncate`}
                 >
                   {f.label}
                 </button>
               </div>
             ))}
          </div>
        )}
        
        {/* Search & Filter Controls */}
        <div data-font-group="sidebar_search" className="mb-2.5 bg-zinc-900 border border-zinc-800 rounded-xl p-2 flex flex-col gap-1.5 shrink-0 shadow-sm font-group-hover-highlight min-w-0">
          <div className="flex items-center gap-1.5 w-full min-w-0">
            <div className="relative flex-1 flex items-center min-w-0">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 pointer-events-none shrink-0" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (onSearchQueryChange) {
                    onSearchQueryChange(e.target.value);
                  }
                  if (e.target.value.trim() && sidebarTab === "days") {
                    setSidebarTab("search");
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (onSearchQueryChange) {
                      onSearchQueryChange(searchInput);
                    }
                    if (searchInput.trim()) {
                      setSidebarTab("search");
                      addSearchHistoryItem(searchInput.trim(), matchingVideos.length, activeScope);
                      if (matchingVideos.length > 0 && onJumpToVideo) {
                        setCurrentMatchIndex(0);
                        const v = matchingVideos[0];
                        const match = isVideoMatchingSearch(v, searchInput, activeScope, searchConfig);
                        const jumpOffsetSec = match.actionTime ? match.actionTime.jumpSeconds : 0;
                        const jumpTime = v.startTime + jumpOffsetSec * 1000;
                        onJumpToVideo(jumpTime, v, { autoPlay: searchConfig.autoPlayOnJump, fromSearch: true, offsetSec: jumpOffsetSec });
                      }
                    }
                  }
                }}
                placeholder="File Search"
                className="w-full bg-zinc-950 border border-zinc-800 text-zinc-100 text-xs rounded-lg pl-7 pr-[52px] py-1.5 focus:outline-none focus:border-blue-500 transition-colors placeholder:text-zinc-500 font-mono min-w-0"
              />

              {/* Age Button INSIDE the File Search text box */}
              <button
                type="button"
                onClick={() => setIsAgeSearchOpen(true)}
                className={`absolute right-1 top-1 bottom-1 flex items-center gap-1 px-1.5 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer select-none border active:scale-95 shrink-0 ${
                  ageSearchConfig.enabled
                    ? "bg-amber-500/25 text-amber-300 border-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.4)]"
                    : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 border-zinc-750"
                }`}
                title={
                  ageSearchConfig.enabled
                    ? "Age Search Active (Click to modify parameters)"
                    : "Age Search (Filter videos by subject ages and milestones)"
                }
              >
                <Hourglass className={`w-3 h-3 shrink-0 ${ageSearchConfig.enabled ? "text-amber-400 animate-pulse" : "text-amber-400"}`} />
                <span>Age</span>
                {ageSearchConfig.enabled && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0 shadow-[0_0_6px_#f59e0b]" />
                )}
              </button>
            </div>

            {(searchInput || searchQuery) && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="shrink-0 bg-red-600 hover:bg-red-500 active:bg-red-700 text-white text-xs font-semibold px-2 py-1.5 rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-sm border border-red-500/80 select-none"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Clear</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsSearchHelpOpen(true)}
              className="shrink-0 w-7 h-7 rounded-lg bg-zinc-800 hover:bg-blue-600/90 border border-zinc-700 hover:border-blue-400 text-zinc-300 hover:text-white flex items-center justify-center text-xs font-bold transition-all cursor-pointer shadow-sm group select-none"
              title="Search Syntax Guide & Operators Help"
              aria-label="Search Syntax Guide"
            >
              <HelpCircle className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" />
            </button>
          </div>

          {/* Active Age Search Filter Chip Indicator */}
          {ageSearchConfig.enabled && (
            <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-amber-950/60 border border-amber-500/50 text-amber-300 text-xs font-mono shadow-xs min-w-0">
              <div
                onClick={() => setIsAgeSearchOpen(true)}
                className="flex items-center gap-1.5 min-w-0 cursor-pointer hover:underline flex-1"
              >
                <Hourglass className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="font-bold truncate">
                  Age Search Active: {ageSearchConfig.ranges.map((r) => formatAgeRangeCriteriaStr(r)).join(", ")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const disabled = { ...ageSearchConfig, enabled: false };
                  setAgeSearchConfig(disabled);
                  saveAgeSearchConfig(disabled);
                }}
                className="p-0.5 rounded text-amber-400 hover:text-white hover:bg-amber-900/60 transition-colors shrink-0 cursor-pointer"
                title="Disable Age Search Filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="grid grid-cols-3 gap-1 w-full min-w-0">
            <button
              type="button"
              onClick={handleToggleScopeFolder}
              className={`flex items-center justify-center gap-1 text-xs font-mono py-1 px-1 rounded-md transition-all cursor-pointer select-none border min-w-0 overflow-hidden ${
                activeScope.includeFolders
                  ? "bg-blue-600/25 border-blue-500/80 text-blue-300 font-semibold shadow-sm"
                  : "bg-zinc-950/80 border-zinc-800/80 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700"
              }`}
              title={activeScope.includeFolders ? "Folders included in search" : "Click to include folder names"}
            >
              <Folder className="w-3 h-3 shrink-0" />
              <span className="truncate">Folders</span>
              {activeScope.includeFolders && <span className="text-blue-400 text-xs font-bold shrink-0">✓</span>}
            </button>

            <button
              type="button"
              onClick={handleToggleScopeFile}
              className={`flex items-center justify-center gap-1 text-xs font-mono py-1 px-1 rounded-md transition-all cursor-pointer select-none border min-w-0 overflow-hidden ${
                activeScope.includeFiles
                  ? "bg-blue-600/25 border-blue-500/80 text-blue-300 font-semibold shadow-sm"
                  : "bg-zinc-950/80 border-zinc-800/80 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700"
              }`}
              title={activeScope.includeFiles ? "Files included in search" : "Click to include file names"}
            >
              <FileText className="w-3 h-3 shrink-0" />
              <span className="truncate">Files</span>
              {activeScope.includeFiles && <span className="text-blue-400 text-xs font-bold shrink-0">✓</span>}
            </button>

            <button
              type="button"
              onClick={() => onToggleTimelineFiltered && onToggleTimelineFiltered(!isTimelineFiltered)}
              className={`flex items-center justify-center gap-1 text-xs font-mono py-1 px-1 rounded-md transition-all cursor-pointer select-none border min-w-0 overflow-hidden ${
                isTimelineFiltered
                  ? "bg-amber-500 text-black font-bold border-amber-300 ring-2 ring-blue-400 shadow-[0_0_14px_rgba(59,130,246,0.9)] animate-pulse"
                  : "bg-zinc-950/80 border-zinc-800/80 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700"
              }`}
              title={isTimelineFiltered ? "Timeline Filtered active (Click to toggle)" : "Click to filter timeline by search"}
            >
              {isTimelineFiltered ? (
                <Filter className="w-3 h-3 shrink-0 text-black fill-black" />
              ) : (
                <Layers className="w-3 h-3 shrink-0" />
              )}
              <span className="truncate">Filtered</span>
              {isTimelineFiltered && <span className="text-black text-xs font-bold shrink-0">✓</span>}
            </button>
          </div>

          {/* Optional AI Visual Search Hook Bar (Off by Default) */}
          <div className="flex items-center gap-1 w-full min-w-0">
            {aiConfig.provider === "off" ? (
              <button
                type="button"
                onClick={() => setIsAiSettingsOpen(true)}
                className="flex-1 min-w-0 flex items-center justify-between gap-1.5 px-2 py-1 rounded-md bg-zinc-950/80 border border-zinc-800/90 hover:border-zinc-700 text-[11px] font-mono text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                title="AI Visual Search is Off by default. Click to configure LM Studio, Ollama, or your own Gemini API key."
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Sparkles className="w-3 h-3 text-zinc-500 shrink-0" />
                  <span className="truncate">AI Visual Search: Off</span>
                </span>
                <span className="text-[10px] text-blue-400 shrink-0">Connect</span>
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
                      handleRunSidebarAiScan();
                    }
                  }}
                  className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-mono font-semibold border transition-all cursor-pointer ${
                    isAiScanning
                      ? "bg-red-600/90 hover:bg-red-500 border-red-400/70 text-white"
                      : "bg-emerald-600/25 hover:bg-emerald-600/40 border-emerald-500/60 text-emerald-300"
                  }`}
                  title={
                    isAiScanning
                      ? "Stop active AI visual scan"
                      : `Scan visible media thumbnails using ${getAiProviderDisplayName(aiConfig.provider)}`
                  }
                >
                  {isAiScanning ? (
                    <>
                      <Square className="w-3 h-3 fill-current shrink-0" />
                      <span className="truncate">
                        Stop AI {aiProgress ? `(${aiProgress.scanned}/${aiProgress.total})` : ""}
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        AI Scan ({getAiProviderDisplayName(aiConfig.provider)})
                      </span>
                    </>
                  )}
                </button>
                {hasAiResults && !isAiScanning && (
                  <button
                    type="button"
                    onClick={handleClearAiSearch}
                    className="px-1.5 py-1 rounded-md bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-white text-[10px] font-mono cursor-pointer shrink-0"
                    title="Clear AI results"
                  >
                    Clear AI
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsAiSettingsOpen(true)}
                  className="p-1.5 rounded-md bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                  title="AI Visual Search Settings"
                >
                  <Sliders className="w-3 h-3" />
                </button>
              </>
            )}
          </div>

          {/* Found Count & Match Navigator */}
          {((searchQuery && searchQuery.trim() !== "") || (ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0) || hasAiResults) && (
            <div className="flex items-center justify-between text-xs font-mono bg-zinc-950 px-2 py-1 rounded-lg border border-zinc-800/80 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-mono font-semibold text-emerald-400 bg-emerald-950/80 border border-emerald-800/70 px-1.5 py-0.5 rounded-md whitespace-nowrap shadow-sm shrink-0">
                  Found: {matchingVideos.length}
                </span>
                {matchingVideos.length > 0 && (
                  <span className="text-xs text-zinc-400 truncate">
                    Match <strong className="text-white">{currentMatchIndex + 1}</strong> of <strong className="text-white">{matchingVideos.length}</strong>
                  </span>
                )}
              </div>
              {matchingVideos.length > 0 && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrevMatch}
                    className="p-1 hover:bg-zinc-800 text-zinc-300 rounded transition-colors cursor-pointer active:scale-95"
                    title="Jump to previous match"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextMatch}
                    className="p-1 hover:bg-zinc-800 text-zinc-300 rounded transition-colors cursor-pointer active:scale-95"
                    title="Jump to next match"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab(sidebarTab === "search" ? "days" : "search")}
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono border transition-all cursor-pointer ${
                      sidebarTab === "search"
                        ? "bg-blue-950/60 border-blue-500/70 text-blue-300 font-bold"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                    title={sidebarTab === "search" ? "Return to Days calendar view" : "Expand search results list"}
                  >
                    <List className="w-2.5 h-2.5" />
                    <span>{sidebarTab === "search" ? "Hide" : "List"}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sidebar Primary Navigation Tabs */}
        <div data-font-group="sidebar_nav_tabs" className="adaptive-btn-row flex items-center gap-1 bg-zinc-900/90 border border-zinc-800 rounded-lg p-1 mb-2.5 shrink-0 font-group-hover-highlight min-w-0 max-w-full">
          {isNonStitchedMode ? (
            <button
              type="button"
              onClick={() => setSidebarTab("folders")}
              className={`flex-1 min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-md text-xs font-mono font-medium transition-all cursor-pointer active:scale-95 overflow-hidden ${
                sidebarTab === "folders"
                  ? "bg-zinc-800 text-white font-bold shadow-sm"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">Folders</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarTab("days")}
              className={`flex-1 min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-md text-xs font-mono font-medium transition-all cursor-pointer active:scale-95 overflow-hidden ${
                sidebarTab === "days"
                  ? "bg-zinc-800 text-white font-bold shadow-sm"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="truncate">Days</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSidebarTab("search")}
            className={`flex-1 min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-md text-xs font-mono font-medium transition-all cursor-pointer active:scale-95 overflow-hidden ${
              sidebarTab === "search"
                ? "bg-zinc-800 text-white font-bold shadow-sm"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Search className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">Search</span>
            {matchingVideos.length > 0 && (
              <span className={`text-[9px] px-1 py-0.2 rounded-full font-mono shrink-0 ${
                sidebarTab === "search"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "bg-zinc-800 text-zinc-400"
              }`}>
                {matchingVideos.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab("history")}
            className={`flex-1 min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-md text-xs font-mono font-medium transition-all cursor-pointer active:scale-95 overflow-hidden ${
              sidebarTab === "history"
                ? "bg-zinc-800 text-white font-bold shadow-sm"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <HistoryIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">History</span>
            {watchHistoryCount > 0 && (
              <span className={`text-[9px] px-1 py-0.2 rounded-full font-mono shrink-0 ${
                sidebarTab === "history"
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  : "bg-zinc-800 text-zinc-400"
              }`}>
                {watchHistoryCount}
              </span>
            )}
          </button>
        </div>

        {/* Tab Content 1: Search Results View */}
        {sidebarTab === "search" && (
          <div className="flex-1 w-full relative min-h-0 overflow-hidden">
            <SearchResultsList
              videos={videos}
              searchQuery={searchQuery}
              searchScope={activeScope}
              activePlayingVideo={activePlayingVideo}
              onJumpToVideo={(ts, vid, opts) => {
                if (onJumpToVideo) onJumpToVideo(ts, vid, opts ?? { autoPlay: searchConfig.autoPlayOnJump, fromSearch: true });
              }}
              onSelectVideoRange={(v) => {
                // If video is already within the active timeline range, keep the user's current timeline intact!
                const isAlreadyInTimeline = timeRange && v.startTime >= timeRange.start && v.startTime <= timeRange.end;
                if (!isAlreadyInTimeline) {
                  const start = getStartOfDay(v.startTime);
                  const end = getEndOfDay(v.startTime + Math.max(v.duration * 1000, 1000));
                  onSelectRange(start, end, "player");
                }
              }}
              currentMatchIndex={currentMatchIndex}
              onMatchIndexChange={setCurrentMatchIndex}
              aiResultsMap={aiResultsMap}
              aiActiveQuery={aiActiveQuery}
              isAiScanning={isAiScanning}
              aiProgress={aiProgress}
              aiError={aiError}
              onStopAiScan={() => {
                aiAbortRef.current?.abort();
                setIsAiScanning(false);
              }}
              onClearAiSearch={handleClearAiSearch}
              onOpenAiSettings={() => setIsAiSettingsOpen(true)}
            />
          </div>
        )}

        {/* Tab Content 2: History Panel View */}
        {sidebarTab === "history" && (
          <div className="flex-1 w-full relative min-h-0 overflow-hidden">
            <HistoryPanel
              albums={albums}
              activeAlbumId={activeAlbumId}
              loadedVideos={videos}
              onPlayHistoryItem={onPlayHistoryItem}
              onOpenInAlbum={onOpenHistoryInAlbum}
              onJumpToTimestamp={(ts) => {
                if (onJumpToVideo) onJumpToVideo(ts, undefined, { autoPlay: true, fromSearch: false });
                const isAlreadyInTimeline = timeRange && ts >= timeRange.start && ts <= timeRange.end;
                if (!isAlreadyInTimeline) {
                  const start = getStartOfDay(ts);
                  const end = getEndOfDay(ts);
                  onSelectRange(start, end, "player");
                }
              }}
              onApplySearchQuery={(q, scope) => {
                if (scope) {
                  setInternalScope(scope);
                  if (onSearchScopeChange) onSearchScopeChange(scope);
                }
                setSearchInput(q);
                if (onSearchQueryChange) onSearchQueryChange(q);
                setSidebarTab("search");
              }}
            />
          </div>
        )}

        {/* Tab Content: Organized Album Folder Explorer (Non-Stitched Mode) */}
        {sidebarTab === "folders" && (
          <div className="flex-1 w-full relative min-h-0 overflow-hidden rounded-lg border border-zinc-800/70">
            <AlbumDirectoryBrowser
              album={activeAlbum}
              videos={videos}
              activePlayingVideo={activePlayingVideo}
              onSelectMedia={(selectedVid, offsetSec = 0) => {
                if (onSelectNonStitchedMedia) {
                  onSelectNonStitchedMedia(selectedVid, offsetSec);
                } else if (onJumpToVideo) {
                  const safeOffset =
                    offsetSec && offsetSec > 0
                      ? Math.min(Math.max(0, (selectedVid.duration || 0) - 0.1), offsetSec)
                      : 0;
                  onJumpToVideo(selectedVid.startTime + safeOffset * 1000, selectedVid, {
                    autoPlay: true,
                    fromSearch: false,
                    offsetSec: safeOffset,
                  });
                }
              }}
              variant="sidebar"
              includePhotos={includePhotos}
              onTogglePhotos={onTogglePhotos}
              searchQuery={searchQuery}
              onSearchQueryChange={onSearchQueryChange}
            />
          </div>
        )}

        {/* Tab Content 3: Days / Grouping Calendar View */}
        {sidebarTab === "days" && (
          <>
            {/* Multi-Dimensional Grouping Selectors */}
            <div data-font-group="sidebar_nav_tabs" className="mb-2 shrink-0 flex flex-col gap-1 bg-zinc-900/90 border border-zinc-800 rounded-lg p-1 font-group-hover-highlight min-w-0 max-w-full">
              {/* Row 1: Calendar Standard Spans */}
              <div className="adaptive-4col-row flex items-center gap-1 min-w-0 w-full">
                {([
                  { id: "day", label: "Days" },
                  { id: "week", label: "Weeks" },
                  { id: "month", label: "Months" },
                  { id: "year", label: "Years" },
                ] as const).map((item) => {
                  const isSelected = grouping === item.id;
                  const isSubFiltering = isSelected && (daypartFilter !== 'all' || filters.length > 0 || (searchQuery && searchQuery.trim() !== ''));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === "year") {
                          setFilters([]);
                        } else if (item.id === "month") {
                          setFilters(filters.slice(0, Math.min(filters.length, 1)));
                        } else if (item.id === "week") {
                          setFilters(filters.slice(0, Math.min(filters.length, 2)));
                        } else if (item.id === "day") {
                          setFilters(filters.slice(0, Math.min(filters.length, 3)));
                        }
                        setGrouping(item.id);
                      }}
                      className={`flex-1 min-w-0 flex items-center justify-center gap-0.5 text-xs font-semibold py-1 px-0.5 rounded-md transition-all cursor-pointer active:scale-95 text-center border overflow-hidden ${
                        isSubFiltering
                          ? "bg-amber-500 text-black shadow-[0_0_15px_rgba(59,130,246,0.95)] ring-2 ring-blue-400 border-amber-300 font-bold animate-pulse"
                          : isSelected
                          ? "bg-blue-600 text-white shadow-sm font-bold border-blue-500"
                          : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                      }`}
                    >
                      {isSubFiltering && <Filter className="w-2.5 h-2.5 shrink-0 text-black fill-black" />}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Row 2: Advanced Analytics & Discovery Dimensions */}
              <div data-font-group="sidebar_filters" className="adaptive-btn-row flex items-center gap-1 border-t border-zinc-800/80 pt-1 font-group-hover-highlight min-w-0 w-full">
                {([
                  { id: "hour", label: "24 Hours", icon: Clock },
                  { id: "source", label: "Sources", icon: FolderTree },
                  { id: "session", label: "Sessions", icon: SessionsPhotosIcon },
                ] as const).map((item) => {
                  const Icon = item.icon;
                  const isSelected = grouping === item.id;
                  
                  // Check if this dimension is actively driving the timeline filter in the background or foreground
                  const isDimensionFiltering =
                    item.id === 'hour'
                      ? daypartFilter !== 'all'
                      : (activeFilterOrigin === item.id && !isEntireTimelineView);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setGrouping(item.id)}
                      className={`flex-1 min-w-0 flex items-center justify-center gap-1 text-xs font-semibold py-1 px-1 rounded-md transition-all cursor-pointer active:scale-95 text-center border overflow-hidden ${
                        isSelected
                          ? isDimensionFiltering
                            ? "bg-amber-500 text-black shadow-[0_0_16px_rgba(59,130,246,0.95)] font-bold border-amber-300 ring-2 ring-blue-400 animate-pulse"
                            : "bg-amber-500 text-black font-bold border-amber-400 ring-1 ring-amber-400/50 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
                          : isDimensionFiltering
                          ? "bg-blue-950/70 border-blue-500 text-blue-300 font-bold ring-2 ring-blue-400 shadow-[0_0_14px_rgba(59,130,246,0.85)] animate-pulse"
                          : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                      }`}
                      title={
                        isDimensionFiltering
                          ? `${item.label} filter actively filtering timeline`
                          : `Group by ${item.label}`
                      }
                    >
                      {isDimensionFiltering ? (
                        <Filter
                          className={`w-3 h-3 shrink-0 ${
                            isSelected ? "text-black fill-black" : "text-blue-400 fill-blue-400"
                          }`}
                        />
                      ) : (
                        <Icon className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 24-Hour Activity Density Heatmap */}
            <div data-font-group="sidebar_activity_bar" className={`mb-2 shrink-0 bg-zinc-950 border rounded-lg p-2 transition-all font-group-hover-highlight min-w-0 max-w-full overflow-hidden ${
              daypartFilter !== 'all'
                ? 'border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.35)] ring-1 ring-blue-400/60'
                : 'border-zinc-850'
            }`}>
              <div className="flex items-center justify-between text-xs font-mono text-zinc-400 mb-1.5 min-w-0 gap-1">
                <span className="flex items-center gap-1 text-zinc-300 font-semibold shrink-0">
                  <Sun className="w-3 h-3 text-amber-400 shrink-0" />
                  <span className="truncate">24h Activity</span>
                  {daypartFilter !== 'all' && (
                    <span className="flex items-center gap-1 text-xs font-bold text-black bg-amber-400 px-1 py-0.2 rounded shadow-[0_0_10px_rgba(59,130,246,0.8)] animate-pulse ring-1 ring-blue-400 shrink-0">
                      <Filter className="w-2.5 h-2.5 fill-black shrink-0" />
                      Filtered
                    </span>
                  )}
                </span>
                <span className="text-zinc-300 font-semibold truncate text-right min-w-0">
                  {(() => {
                    if (hoveredHour !== null) {
                      const nextH = (hoveredHour + 1) % 24;
                      const h12 = hoveredHour % 12 || 12;
                      const ampm = hoveredHour >= 12 ? 'PM' : 'AM';
                      const nextH12 = nextH % 12 || 12;
                      const nextAmpm = nextH >= 12 ? 'PM' : 'AM';
                      return `${h12}:00 ${ampm} - ${nextH12}:00 ${nextAmpm} (${hourlyDensity.counts[hoveredHour]} • ${formatBytes(hourlyDensity.sizes[hoveredHour])})`;
                    }
                    if (daypartFilter === 'dawn') return '5:00 AM - 8:59 AM';
                    if (daypartFilter === 'day') return '9:00 AM - 4:59 PM';
                    if (daypartFilter === 'dusk') return '5:00 PM - 8:59 PM';
                    if (daypartFilter === 'night') return '9:00 PM - 4:59 AM';
                    return '12:00 AM - 11:59 PM';
                  })()}
                </span>
              </div>

              {/* 24 Hour Slots */}
              <div className="flex items-end gap-0.5 h-7 w-full bg-zinc-900/60 p-1 rounded border border-zinc-800/60 min-w-0">
                {Array.from({ length: 24 }).map((_, h) => {
                  const cnt = hourlyDensity.counts[h];
                  const pct = Math.max(12, Math.round((cnt / hourlyDensity.maxCount) * 100));
                  const isHovered = hoveredHour === h;
                  const matchesActiveDaypart = isHourMatchingDaypart(h, daypartFilter);
                  return (
                    <div
                      key={h}
                      onMouseEnter={() => setHoveredHour(h)}
                      onMouseLeave={() => setHoveredHour(null)}
                      onClick={() => {
                        setGrouping('hour');
                      }}
                      className={`flex-1 rounded-sm transition-all cursor-pointer ${
                        !matchesActiveDaypart
                          ? "bg-zinc-800/30 opacity-25 hover:opacity-60"
                          : cnt > 0
                          ? isHovered
                            ? "bg-amber-400 scale-y-110 shadow-sm shadow-amber-400/50"
                            : daypartFilter !== 'all'
                            ? "bg-amber-400/90 hover:bg-amber-300"
                            : cnt > hourlyDensity.maxCount * 0.5
                            ? "bg-blue-500 hover:bg-blue-400"
                            : "bg-blue-700/80 hover:bg-blue-600"
                          : "bg-zinc-800/40 hover:bg-zinc-700/50"
                      }`}
                      style={{ height: cnt > 0 ? `${pct}%` : '15%' }}
                      title={`Hour ${String(h).padStart(2, '0')}:00 - ${cnt} clips, ${formatBytes(hourlyDensity.sizes[h])}`}
                    />
                  );
                })}
              </div>

              {/* Daypart Filter Chips: 2 rows at all times (icon top row, text under bottom row) */}
              <div className="flex items-center gap-1 mt-1.5 pt-1.5 border-t border-zinc-900 min-w-0 w-full">
                {[
                  { id: 'all', icon: '🌐', label: 'All' },
                  { id: 'dawn', icon: '🌅', label: 'Dawn' },
                  { id: 'day', icon: '☀️', label: 'Day' },
                  { id: 'dusk', icon: '🌆', label: 'Dusk' },
                  { id: 'night', icon: '🌙', label: 'Night' },
                ].map((dp) => {
                  const isSelected = daypartFilter === dp.id;
                  const isFiltering = isSelected && dp.id !== 'all';
                  return (
                    <button
                      key={dp.id}
                      type="button"
                      onClick={() => setDaypartFilter(dp.id as any)}
                      className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded text-xs font-mono font-medium transition-all cursor-pointer text-center border min-w-0 overflow-hidden ${
                        isFiltering
                          ? "bg-amber-500 border-amber-300 text-black font-bold shadow-[0_0_14px_rgba(59,130,246,0.95)] ring-2 ring-blue-400 animate-pulse"
                          : isSelected
                          ? "bg-blue-950/80 border-blue-600 text-blue-300 font-bold shadow-sm"
                          : "bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300"
                      }`}
                      title={isFiltering ? `${dp.label} filter active` : `Filter by ${dp.label}`}
                    >
                      <span className="text-sm leading-none shrink-0 flex items-center justify-center mb-0.5">
                        {isFiltering ? (
                          <Filter className="w-3 h-3 shrink-0 text-black fill-black" />
                        ) : (
                          <span>{dp.icon}</span>
                        )}
                      </span>
                      <span className="leading-tight truncate w-full text-center">{dp.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div data-font-group="sidebar_list_header" className="flex items-center justify-between text-xs font-semibold text-zinc-400 px-1 mb-1.5 shrink-0 font-group-hover-highlight gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                {grouping === "source" ? (
                  <FolderTree className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : grouping === "session" ? (
                  <SessionsPhotosIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : grouping === "hour" ? (
                  <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                )}
                <span className="truncate">
                  Available{" "}
                  {grouping === "day"
                    ? "Days"
                    : grouping === "week"
                    ? "Weeks"
                    : grouping === "month"
                    ? "Months"
                    : grouping === "year"
                    ? "Years"
                    : grouping === "hour"
                    ? "Hourly Buckets"
                    : grouping === "source"
                    ? "Source Folders"
                    : "Continuous Sessions"}
                </span>
                {daypartFilter !== 'all' && (
                  <span className="text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.2 rounded truncate shrink-0">
                    {getDaypartMeta(daypartFilter).label}
                  </span>
                )}
                {activeViewMode === 'thumbnails' && (
                  <span className="text-[10px] font-mono bg-blue-500/20 text-blue-300 border border-blue-500/40 px-1.5 py-0.2 rounded truncate shrink-0">
                    Grid Filter
                  </span>
                )}
              </div>
              <span className="text-xs font-mono text-zinc-500 shrink-0">
                {sortedGroups.length} {sortedGroups.length === 1 ? "Item" : "Items"}
              </span>
            </div>
            
            <div data-font-group="sidebar_items" className="flex-1 w-full relative min-h-0 font-group-hover-highlight group/daysscroller">
              <Virtuoso
                ref={daysVirtuosoRef}
                scrollerRef={(ref) => {
                  if (ref instanceof HTMLElement) {
                    daysScrollerNodeRef.current = ref;
                  }
                }}
                style={{ width: '100%', height: '100%', scrollbarWidth: 'none' }}
                className="no-scrollbar pr-3"
                defaultItemHeight={85}
                overscan={200}
                data={sortedGroups}
                rangeChanged={(range) => {
                  if (isDraggingDaysRef.current) return;
                  const total = sortedGroups.length;
                  if (total <= 1) {
                    setDaysScrollRatio(0);
                    return;
                  }
                  const visibleCount = Math.max(1, range.endIndex - range.startIndex);
                  const maxStartIndex = Math.max(1, total - visibleCount);
                  const ratio = Math.max(0, Math.min(1, range.startIndex / maxStartIndex));
                  setDaysScrollRatio(ratio);
                }}
                itemContent={(index, group) => {
                  const isHighlighted = group.key === activeGroupKey;
                  const groupTitle = group.title || formatGroupName(group.key, grouping, group.startMs);
                  return (
                    <div className={`pb-2 ${grouping === 'day' ? 'pr-2' : ''} min-w-0 max-w-full`}>
                      <div
                        onClick={() => {
                          setActiveFilterOrigin(grouping);
                          window.dispatchEvent(new CustomEvent('stitch-filter-origin-changed', { detail: { origin: grouping } }));
                          onSelectRange(
                            group.startMs,
                            group.endMs,
                            activeViewMode === 'thumbnails' ? 'thumbnails' : 'player'
                          );
                        }}
                        onDoubleClick={() => {
                          if (grouping === 'year') handleDrillDown(group, 'month');
                          else if (grouping === 'month') handleDrillDown(group, 'week');
                          else if (grouping === 'week') handleDrillDown(group, 'day');
                          else if (grouping === 'source') handleDrillDown(group, 'day');
                        }}
                        onContextMenu={(e) => {
                          if (grouping !== 'source') return;
                          const folderPath = normalizeContextPathForDisplay(
                            group.fullPath || group.key,
                          );
                          openContextMenu(e, {
                            type: 'folder',
                            path: folderPath,
                            name: groupTitle,
                            videosInScope: group.videos,
                            albumId: activeAlbumId || undefined,
                            sourceView: 'calendar-sidebar-source',
                            onOpenBrowse: () => {
                              setActiveFilterOrigin(grouping);
                              onSelectRange(group.startMs, group.endMs, 'list');
                            },
                          });
                        }}
                        className={`w-full text-left rounded-xl p-2.5 transition-all group border cursor-pointer select-none overflow-hidden min-w-0 max-w-full box-border ${
                          isHighlighted 
                            ? 'bg-zinc-900/90 border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.18)] ring-1 ring-blue-500/20 bg-blue-950/20' 
                            : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-850/80'
                        }`}
                        title={group.fullPath || (activeViewMode === 'thumbnails' ? "Click box to filter thumbnails (Double click to drill down)" : "Click box to focus timeline (Double click to drill down)")}
                      >
                        <div className="flex flex-col gap-1.5 w-full min-w-0 max-w-full">
                          {/* Row 1: Title (Date / Group) and Actions / Clip count */}
                          <div className="flex items-center justify-between gap-1.5 min-w-0 w-full">
                            <div
                              className={`flex items-center gap-1.5 min-w-0 flex-1 truncate ${
                                isHighlighted ? 'text-blue-400 font-bold text-sm' : 'font-semibold text-zinc-200 group-hover:text-blue-400 text-sm'
                              }`}
                            >
                              {isHighlighted && (
                                <span className="relative flex h-2 w-2 shrink-0">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
                                </span>
                              )}
                              <span className="truncate">{groupTitle}</span>
                            </div>

                            {/* Drill-down action buttons + Clip count (justified right) */}
                            <div className="flex items-center gap-1 shrink-0 justify-end">
                              {grouping !== 'day' && grouping !== 'session' && (
                                <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                                  {grouping === 'year' && (
                                    <>
                                      <button 
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'month'); }}
                                        className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                      >
                                        Months
                                      </button>
                                      <button 
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'week'); }}
                                        className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                      >
                                        Weeks
                                      </button>
                                    </>
                                  )}
                                  {grouping === 'month' && (
                                    <>
                                      <button 
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'week'); }}
                                        className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                      >
                                        Weeks
                                      </button>
                                      <button 
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'day'); }}
                                        className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                      >
                                        Days
                                      </button>
                                    </>
                                  )}
                                  {grouping === 'week' && (
                                    <button 
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'day'); }}
                                      className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                    >
                                      Days
                                    </button>
                                  )}
                                  {grouping === 'source' && (
                                    <button 
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'day'); }}
                                      className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                    >
                                      Days
                                    </button>
                                  )}
                                  {grouping === 'hour' && (
                                    <button 
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); handleDrillDown(group, 'day'); }}
                                      className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700 transition-colors cursor-pointer active:scale-95"
                                    >
                                      Days
                                    </button>
                                  )}
                                </div>
                              )}

                              {grouping === 'session' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleSessionFavorite(group);
                                  }}
                                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono border transition-all cursor-pointer active:scale-95 ${
                                    favoritedSessionKeys.has(group.key)
                                      ? 'bg-amber-500/25 border-amber-500 text-amber-300 font-bold shadow-sm'
                                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-amber-300 border-zinc-700'
                                  }`}
                                  title={favoritedSessionKeys.has(group.key) ? 'Edit Favourite Title/Category' : 'Add Session to Favourites'}
                                >
                                  <Star className={`w-3 h-3 ${favoritedSessionKeys.has(group.key) ? 'fill-amber-400 text-amber-400' : 'text-zinc-400'}`} />
                                  <span>{favoritedSessionKeys.has(group.key) ? 'Fav' : 'Favourite'}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                className={`text-xs font-mono px-2 py-0.5 rounded-md border shrink-0 transition-colors cursor-pointer active:scale-95 whitespace-nowrap ${
                                  isHighlighted 
                                ? 'border-blue-500/30 text-blue-300 bg-blue-950/40 hover:bg-zinc-800 hover:text-white' 
                                : 'text-zinc-500 bg-zinc-950 border-zinc-800 hover:bg-zinc-800 hover:text-white'
                                }`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectRange(group.startMs, group.endMs, 'list');
                                }}
                                title="List View"
                              >
                                {group.count} Clips
                              </button>
                            </div>
                          </div>

                          {/* Row 2: Stats (Storage Size and Footage Duration) */}
                          <div className="flex items-center justify-between gap-2 min-w-0 w-full text-xs font-mono pt-1 border-t border-zinc-800/50">
                            <div className={`flex items-center gap-1.5 min-w-0 truncate transition-colors ${isHighlighted ? 'text-zinc-200 font-medium' : 'text-zinc-400'}`}>
                              <HardDrive className={`w-3.5 h-3.5 transition-colors shrink-0 ${isHighlighted ? 'text-blue-400' : 'text-zinc-400'}`} />
                              <span className="truncate">{formatBytes(group.size)}</span>
                            </div>
                            <div className={`flex items-center gap-1.5 shrink-0 transition-colors ${isHighlighted ? 'text-zinc-200 font-medium' : 'text-zinc-400'}`}>
                              <Clock className={`w-3.5 h-3.5 transition-colors shrink-0 ${isHighlighted ? 'text-blue-400' : 'text-zinc-400'}`} />
                              <span className="whitespace-nowrap">{formatDuration(group.duration)}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />

              {/* Precision Scrollbar Track & Grip for Days list (Layer aligned with Days list items) */}
              {sortedGroups.length > 2 && !isFullWindowActive && (
                <div
                  ref={daysTrackRef}
                  onClick={handleDaysTrackClick}
                  className={`absolute top-0 bottom-0 right-0 w-2.5 hover:w-3.5 z-0 transition-all cursor-pointer select-none rounded-r-md flex flex-col items-center ${
                    isDraggingDaysGrip
                      ? "bg-zinc-900/80 w-3.5 border-l border-zinc-800"
                      : "bg-zinc-950/20 hover:bg-zinc-900/60 hover:border-l hover:border-zinc-800"
                  }`}
                  title="Drag scroll grip"
                >
                  <div
                    onMouseDown={handleDaysThumbMouseDown}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      top: `${daysThumbTop}px`,
                      height: `${daysComputedThumbHeight}px`,
                    }}
                    className={`absolute left-0.5 right-0.5 rounded-full transition-colors cursor-grab active:cursor-grabbing flex items-center justify-center ${
                      isDraggingDaysGrip
                        ? "bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.7)] ring-1 ring-blue-300"
                        : "bg-zinc-600 hover:bg-zinc-400 group-hover/daysscroller:bg-zinc-500"
                    }`}
                  >
                    {daysComputedThumbHeight >= 36 && (
                      <div className="flex flex-col gap-0.5 items-center pointer-events-none opacity-60">
                        <div className="w-1.5 h-[1.5px] bg-white rounded-full" />
                        <div className="w-1.5 h-[1.5px] bg-white rounded-full" />
                        <div className="w-1.5 h-[1.5px] bg-white rounded-full" />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      )}

      {/* Search Syntax & Windows Explorer Guide Modal */}
      <SearchHelpModal
        isOpen={isSearchHelpOpen}
        onClose={() => setIsSearchHelpOpen(false)}
        onSelectQuery={(q) => {
          setSearchInput(q);
          if (onSearchQueryChange) {
            onSearchQueryChange(q);
          }
          setSidebarTab("search");
          addSearchHistoryItem(q, matchingVideos.length, activeScope);
        }}
      />

      {/* Age Search Parameters Modal */}
      <AgeSearchModal
        isOpen={isAgeSearchOpen}
        onClose={() => setIsAgeSearchOpen(false)}
        onApply={(applied) => {
          setAgeSearchConfig(applied);
          setSidebarTab("search");
        }}
        onClear={() => {
          const disabled = { ...ageSearchConfig, enabled: false };
          setAgeSearchConfig(disabled);
        }}
      />

      {/* Quick Favourite Session Modal */}
      {activeFavModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-750 rounded-2xl p-5 max-w-md w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                <h3 className="text-sm font-bold text-white">Favourite This Session</h3>
              </div>
              <button
                onClick={() => setActiveFavModal(null)}
                className="text-zinc-500 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                Session Title
              </label>
              <input
                type="text"
                value={favModalTitle}
                onChange={(e) => setFavModalTitle(e.target.value)}
                placeholder="e.g., Vacation Drive / Baby First Trip"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                  Category
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddCustomCat(!showAddCustomCat)}
                  className="text-xs text-blue-400 hover:text-blue-300 font-mono flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{showAddCustomCat ? "Cancel" : "Add Custom"}</span>
                </button>
              </div>

              {/* Custom Category Input */}
              {showAddCustomCat && (
                <div className="flex items-center gap-2 p-2 bg-zinc-950 rounded-lg border border-blue-500/50">
                  <input
                    type="text"
                    value={customCatInput}
                    onChange={(e) => setCustomCatInput(e.target.value)}
                    placeholder="Enter custom category name..."
                    className="flex-1 bg-zinc-900 border border-zinc-750 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-blue-400 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = customCatInput.trim();
                      if (trimmed) {
                        const updated = [trimmed, ...categories.filter((c) => c.toLowerCase() !== trimmed.toLowerCase())].slice(0, 20);
                        setCategories(updated);
                        safeLocalStorage.setItem("stitch_dvr_session_categories", JSON.stringify(updated));
                        setFavModalCategory(trimmed);
                        setCustomCatInput("");
                        setShowAddCustomCat(false);
                      }
                    }}
                    className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-mono font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              )}

              {/* Dropdown Selector */}
              <select
                value={favModalCategory}
                onChange={(e) => {
                  const val = e.target.value;
                  setFavModalCategory(val);
                  const updated = [val, ...categories.filter((c) => c !== val)].slice(0, 20);
                  setCategories(updated);
                  safeLocalStorage.setItem("stitch_dvr_session_categories", JSON.stringify(updated));
                }}
                className="w-full bg-zinc-950 border border-zinc-750 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-500 font-mono"
              >
                {[...categories].sort((a, b) => a.localeCompare(b)).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {/* Quick Select Buttons (up to 20, MRU order) */}
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto no-scrollbar p-1.5 bg-zinc-950 rounded-lg border border-zinc-800">
                {categories.slice(0, 20).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setFavModalCategory(cat);
                      const updated = [cat, ...categories.filter((c) => c !== cat)].slice(0, 20);
                      setCategories(updated);
                      safeLocalStorage.setItem("stitch_dvr_session_categories", JSON.stringify(updated));
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-mono transition-all cursor-pointer border ${
                      favModalCategory === cat
                        ? 'bg-amber-500 border-amber-400 text-black font-bold shadow-sm'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                Notes (Optional)
              </label>
              <textarea
                value={favModalNotes}
                onChange={(e) => setFavModalNotes(e.target.value)}
                placeholder="Add notes or tags..."
                rows={2}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 font-mono resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setActiveFavModal(null)}
                className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSidebarFavorite}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs font-mono cursor-pointer shadow-md active:scale-95"
              >
                Save Favourite
              </button>
            </div>
          </div>
        </div>
      )}
      <AiVisionSettingsModal
        isOpen={isAiSettingsOpen}
        onClose={() => setIsAiSettingsOpen(false)}
        onConfigUpdated={(next) => setAiConfig(next)}
      />
      </div>
    </div>
  );
}
