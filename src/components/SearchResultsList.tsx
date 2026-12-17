import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  Film,
  Image as ImageIcon,
  Folder,
  Play,
  ArrowUpDown,
  Calendar,
  Sparkles,
  ChevronRight,
  Zap,
  Clock,
  Filter,
  HelpCircle,
  Hourglass,
  Baby,
  User,
  Square,
  Sliders,
  AlertCircle,
  Loader2,
  X,
} from "lucide-react";
import { AiVisionMatchResult, AiVisionProgress } from "../aiVisionUtils";
import { Virtuoso, VirtuosoHandle } from "react-virtuoso";
import { VideoFile } from "../types";
import {
  formatBytes,
  formatDuration,
  thumbnailCache,
  isPhoto,
} from "../utils";
import {
  SearchScope,
  isVideoMatchingSearch,
  getCleanFolderPath,
  getHighlightTokens,
  searchThumbnailQueue,
  getSearchEngineConfig,
  SearchEngineConfig,
  DetectedActionTime,
} from "../searchUtils";
import SearchHelpModal from "./SearchHelpModal";
import {
  AgeSearchConfig,
  getAgeSearchConfig,
  getStoredAgeClockSubjects,
  evaluateAgeSearchForTimestamp,
  SubjectAgeMatch,
  formatAgeRangeCriteriaStr,
} from "../ageSearchUtils";
import { AgeClockSubject } from "./AgeClockHudOverlay";
import { useContextMenu } from "../context/ContextMenuContext";
import { getVideoAbsoluteOrRelativePath } from "../contextMenuTypes";

interface SearchResultsListProps {
  videos: VideoFile[];
  searchQuery: string;
  searchScope: SearchScope;
  activePlayingVideo?: VideoFile | null;
  onJumpToVideo: (
    timestamp: number,
    video?: VideoFile,
    options?: { autoPlay?: boolean; fromSearch?: boolean; offsetSec?: number }
  ) => void;
  onSelectVideoRange?: (video: VideoFile) => void;
  currentMatchIndex?: number;
  onMatchIndexChange?: (index: number) => void;
  aiResultsMap?: Record<string, AiVisionMatchResult>;
  aiActiveQuery?: string;
  isAiScanning?: boolean;
  aiProgress?: AiVisionProgress | null;
  aiError?: string | null;
  onStopAiScan?: () => void;
  onClearAiSearch?: () => void;
  onOpenAiSettings?: () => void;
}

type SortOption =
  | "time_asc"
  | "time_desc"
  | "name_asc"
  | "name_desc"
  | "size_desc"
  | "duration_desc";

/**
 * Safely highlights matching tokens in text without regex crash risks.
 */
function HighlightTokens({
  text,
  tokens,
}: {
  text: string;
  tokens: string[];
}) {
  if (!text) return null;
  if (!tokens || tokens.length === 0) return <span>{text}</span>;

  try {
    const escaped = tokens
      .filter((t) => t.trim().length > 0)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

    if (escaped.length === 0) return <span>{text}</span>;

    const regex = new RegExp(`(${escaped.join("|")})`, "gi");
    const parts = text.split(regex);

    return (
      <span>
        {parts.map((part, i) =>
          regex.test(part) ? (
            <mark
              key={i}
              className="bg-yellow-500/30 text-yellow-200 font-semibold px-0.5 rounded"
            >
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </span>
    );
  } catch {
    return <span>{text}</span>;
  }
}

/**
 * Crash-safe MiniThumbnail with single-task queue fallback.
 */
function SafeMiniThumbnail({ video }: { video: VideoFile }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => {
    return thumbnailCache.get(video.id) || null;
  });
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    const cached = thumbnailCache.get(video.id);
    if (cached) {
      setThumbUrl(cached);
      return;
    }

    searchThumbnailQueue
      .requestThumbnail(video)
      .then((url) => {
        if (isMountedRef.current && url) {
          thumbnailCache.set(video.id, url);
          setThumbUrl(url);
        }
      })
      .catch(() => {});

    return () => {
      isMountedRef.current = false;
    };
  }, [video.id, video]);

  const isImg = isPhoto(video.file as any);

  if (thumbUrl) {
    return (
      <div className="relative w-14 h-10 rounded-md overflow-hidden bg-zinc-900 shrink-0 border border-zinc-800">
        <img
          src={thumbUrl}
          alt={video.name}
          className="w-full h-full object-cover"
          loading="lazy"
        />
        <div className="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-black/80 rounded text-[9px] font-mono text-zinc-300">
          {isImg ? "IMG" : formatDuration(video.duration)}
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-14 h-10 rounded-md bg-zinc-900 border border-zinc-800/80 flex items-center justify-center shrink-0 text-zinc-600">
      {isImg ? <ImageIcon className="w-4 h-4" /> : <Film className="w-4 h-4" />}
      <div className="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-black/80 rounded text-[9px] font-mono text-zinc-400">
        {isImg ? "IMG" : formatDuration(video.duration)}
      </div>
    </div>
  );
}

export default function SearchResultsList({
  videos,
  searchQuery,
  searchScope,
  activePlayingVideo,
  onJumpToVideo,
  onSelectVideoRange,
  currentMatchIndex = 0,
  onMatchIndexChange,
  aiResultsMap,
  aiActiveQuery = "",
  isAiScanning = false,
  aiProgress = null,
  aiError = null,
  onStopAiScan,
  onClearAiSearch,
  onOpenAiSettings,
}: SearchResultsListProps) {
  const [sortBy, setSortBy] = useState<SortOption>("time_asc");
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isFullWindowActive, setIsFullWindowActive] = useState(false);
  const { openContextMenu } = useContextMenu();

  const aiResultValues = useMemo(
    () => (aiResultsMap ? Object.values(aiResultsMap) : []),
    [aiResultsMap]
  );
  const hasAiMode = isAiScanning || aiResultValues.length > 0 || Boolean(aiActiveQuery);

  // Load and subscribe to Search Engine & Car DVR Configuration
  const [searchConfig, setSearchConfig] = useState<SearchEngineConfig>(() =>
    getSearchEngineConfig()
  );

  // Load and subscribe to Age Search Configuration & Subjects
  const [ageSearchConfig, setAgeSearchConfig] = useState<AgeSearchConfig>(() =>
    getAgeSearchConfig()
  );
  const [ageClockSubjects, setAgeClockSubjects] = useState<AgeClockSubject[]>(() =>
    getStoredAgeClockSubjects()
  );

  // 1:1 Mouse-Anchored Scroll Grip State
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const scrollerNodeRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ mouseY: 0, startThumbTop: 0, maxThumbTop: 1 });
  const hasDraggedRef = useRef(false);

  const [scrollRatio, setScrollRatio] = useState(0);
  const [isDraggingGrip, setIsDraggingGrip] = useState(false);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [trackHeight, setTrackHeight] = useState(400);

  useEffect(() => {
    if (!trackRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          setTrackHeight(entry.contentRect.height);
        }
      }
    });
    observer.observe(trackRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const scroller = scrollerNodeRef.current;
    if (!scroller) return;

    const handleScroll = () => {
      if (isDraggingRef.current) return;
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      const maxScroll = scrollHeight - clientHeight;
      if (maxScroll > 0) {
        setScrollRatio(Math.max(0, Math.min(1, scrollTop / maxScroll)));
      } else {
        setScrollRatio(0);
      }
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleConfigUpdate = () => {
      setSearchConfig(getSearchEngineConfig());
    };
    const handleAgeSearchUpdate = (e: any) => {
      if (e.detail) setAgeSearchConfig(e.detail);
      else setAgeSearchConfig(getAgeSearchConfig());
      setAgeClockSubjects(getStoredAgeClockSubjects());
    };
    window.addEventListener("stitch-search-config-updated", handleConfigUpdate);
    window.addEventListener("stitch-age-search-config-changed" as any, handleAgeSearchUpdate);
    const handleFullWindow = (e: any) => {
      if (e.detail && typeof e.detail.isFullWindow === "boolean") {
        setIsFullWindowActive(e.detail.isFullWindow);
      }
    };
    window.addEventListener("stitch-fullwindow-change" as any, handleFullWindow);
    return () => {
      window.removeEventListener("stitch-search-config-updated", handleConfigUpdate);
      window.removeEventListener("stitch-age-search-config-changed" as any, handleAgeSearchUpdate);
      window.removeEventListener("stitch-fullwindow-change" as any, handleFullWindow);
    };
  }, []);

  // Highlight tokens parsed from multi-word or comma separated query
  const highlightTokens = useMemo(() => {
    return getHighlightTokens(searchQuery, searchConfig.caseSensitive);
  }, [searchQuery, searchConfig.caseSensitive]);

  // Filter matching items (supports AI visual search, text query, Windows operators, and/or Age Search parameters)
  const matchingItems = useMemo(() => {
    const hasTextQuery = !!(searchQuery && searchQuery.trim());
    const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

    if (!hasAiMode && !hasTextQuery && !isAgeSearchActive) {
      return [];
    }

    const matches: Array<{
      video: VideoFile;
      matchType: "file" | "folder" | "both" | "ai";
      folderPath?: string;
      actionTime?: {
        actionSeconds: number;
        jumpSeconds: number;
        formatted: string;
        jumpFormatted: string;
        preRollSec: number;
      };
      subjectAges?: SubjectAgeMatch[];
      aiResult?: AiVisionMatchResult;
    }> = [];

    if (hasAiMode && aiResultsMap) {
      for (const v of videos) {
        if (v.excluded) continue;
        const aiRes = aiResultsMap[v.id];
        if (!aiRes || !aiRes.match) continue;
        const folder = getCleanFolderPath(v);
        matches.push({
          video: v,
          matchType: "ai",
          folderPath: folder || undefined,
          aiResult: aiRes,
        });
      }
      return matches.sort(
        (a, b) => (b.aiResult?.confidence || 0) - (a.aiResult?.confidence || 0)
      );
    }

    for (const v of videos) {
      if (v.excluded) continue;

      // 1. Age Search evaluation (if active)
      let subjectAges: SubjectAgeMatch[] | undefined;
      if (isAgeSearchActive) {
        const ageEval = evaluateAgeSearchForTimestamp(
          v.startTime,
          ageClockSubjects,
          ageSearchConfig,
          v.duration || 0
        );
        if (!ageEval.isMatch) {
          continue;
        }
        subjectAges = ageEval.subjectAges;
      } else if (
        ageClockSubjects.length > 0 &&
        (!ageSearchConfig.includedSubjectIds ||
          !ageSearchConfig.includedSubjectIds.includes("__none__"))
      ) {
        // When regular searching without age restrictions, calculate subject ages if subjects are enabled
        const ageEval = evaluateAgeSearchForTimestamp(
          v.startTime,
          ageClockSubjects,
          { ...ageSearchConfig, enabled: false },
          v.duration || 0
        );
        subjectAges = ageEval.subjectAges;
      }

      // 2. Text Search / Windows Query / Size & Duration evaluation
      const folder = getCleanFolderPath(v);
      if (hasTextQuery) {
        const textResult = isVideoMatchingSearch(v, searchQuery, searchScope, searchConfig);
        if (!textResult.matches) {
          continue;
        }

        matches.push({
          video: v,
          matchType: textResult.matchType || "file",
          folderPath: folder || undefined,
          actionTime: textResult.actionTime || undefined,
          subjectAges,
        });
      } else {
        // Pure Age search (no text query) - apply size/duration filters if enabled
        if (searchConfig.sizeFilterEnabled) {
          const minBytes = searchConfig.minSizeBytes ?? 0;
          const maxBytes = searchConfig.maxSizeBytes ?? Infinity;
          const sz = v.size || 0;
          if (sz < minBytes || sz > maxBytes) continue;
        }
        if (searchConfig.durationFilterEnabled) {
          const minDur = searchConfig.minDurationSec ?? 0;
          const maxDur = searchConfig.maxDurationSec ?? Infinity;
          const dur = v.duration || 0;
          if (dur < minDur || dur > maxDur) continue;
        }

        matches.push({
          video: v,
          matchType: "file",
          folderPath: folder || undefined,
          subjectAges,
        });
      }
    }

    return matches;
  }, [
    videos,
    searchQuery,
    searchScope,
    searchConfig,
    ageSearchConfig,
    ageClockSubjects,
    hasAiMode,
    aiResultsMap,
  ]);

  // Sort matching items
  const sortedItems = useMemo(() => {
    const list = [...matchingItems];
    if (hasAiMode) {
      switch (sortBy) {
        case "time_asc":
          return list.sort((a, b) => (b.aiResult?.confidence || 0) - (a.aiResult?.confidence || 0));
        case "time_desc":
          return list.sort((a, b) => b.video.startTime - a.video.startTime);
        case "name_asc":
          return list.sort((a, b) => a.video.name.localeCompare(b.video.name));
        case "name_desc":
          return list.sort((a, b) => b.video.name.localeCompare(a.video.name));
        case "size_desc":
          return list.sort((a, b) => b.video.size - a.video.size);
        case "duration_desc":
          return list.sort((a, b) => b.video.duration - a.video.duration);
        default:
          return list;
      }
    }
    switch (sortBy) {
      case "time_asc":
        return list.sort((a, b) => a.video.startTime - b.video.startTime);
      case "time_desc":
        return list.sort((a, b) => b.video.startTime - a.video.startTime);
      case "name_asc":
        return list.sort((a, b) => a.video.name.localeCompare(b.video.name));
      case "name_desc":
        return list.sort((a, b) => b.video.name.localeCompare(a.video.name));
      case "size_desc":
        return list.sort((a, b) => b.video.size - a.video.size);
      case "duration_desc":
        return list.sort((a, b) => b.video.duration - a.video.duration);
      default:
        return list;
    }
  }, [matchingItems, sortBy, hasAiMode]);

  // Computed Thumb Height & 1:1 Mouse-Anchored Position
  const computedThumbHeight = useMemo(() => {
    if (sortedItems.length === 0) return 40;
    const visibleRatio = Math.min(1, Math.max(0.08, 5 / sortedItems.length));
    return Math.max(32, Math.min(trackHeight * 0.85, Math.round(trackHeight * visibleRatio)));
  }, [sortedItems.length, trackHeight]);

  const maxThumbTop = Math.max(1, trackHeight - computedThumbHeight);
  const effectiveRatio = isDraggingGrip && dragRatio !== null ? dragRatio : scrollRatio;
  const thumbTop = Math.max(0, Math.min(maxThumbTop, effectiveRatio * maxThumbTop));

  const handleThumbMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!trackRef.current) return;

    const trackRect = trackRef.current.getBoundingClientRect();
    const currentTrackH = trackRect.height;
    const thumbH = computedThumbHeight;
    const maxTTop = Math.max(1, currentTrackH - thumbH);
    const startRatio = dragRatio !== null ? dragRatio : scrollRatio;
    const currentTTop = Math.max(0, Math.min(maxTTop, startRatio * maxTTop));

    isDraggingRef.current = true;
    hasDraggedRef.current = false;
    dragStartRef.current = {
      mouseY: e.clientY,
      startThumbTop: currentTTop,
      maxThumbTop: maxTTop,
    };

    setIsDraggingGrip(true);
    setDragRatio(startRatio);
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    const onMouseMove = (moveEvent: MouseEvent) => {
      moveEvent.preventDefault();
      if (!isDraggingRef.current) return;
      hasDraggedRef.current = true;

      const deltaY = moveEvent.clientY - dragStartRef.current.mouseY;
      const newThumbTop = Math.max(
        0,
        Math.min(dragStartRef.current.maxThumbTop, dragStartRef.current.startThumbTop + deltaY)
      );
      const newRatio = newThumbTop / dragStartRef.current.maxThumbTop;

      setDragRatio(newRatio);
      setScrollRatio(newRatio);

      // 1:1 Synchronized scroll update
      if (virtuosoRef.current && sortedItems.length > 0) {
        const maxIdx = Math.max(0, sortedItems.length - 1);
        const targetIndex = Math.min(maxIdx, Math.round(newRatio * maxIdx));
        virtuosoRef.current.scrollToIndex({
          index: targetIndex,
          align: newRatio >= 0.99 ? "end" : "start",
          behavior: "auto",
        });
      } else if (scrollerNodeRef.current) {
        const scroller = scrollerNodeRef.current;
        const maxScroll = scroller.scrollHeight - scroller.clientHeight;
        if (maxScroll > 0) {
          scroller.scrollTop = newRatio * maxScroll;
        }
      }
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
      setIsDraggingGrip(false);
      setDragRatio(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);

      setTimeout(() => {
        hasDraggedRef.current = false;
      }, 60);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleTrackClick = (e: React.MouseEvent) => {
    if (hasDraggedRef.current || isDraggingRef.current) return;
    if (!trackRef.current) return;
    const trackRect = trackRef.current.getBoundingClientRect();
    const currentTrackH = trackRect.height;
    const thumbH = computedThumbHeight;
    const maxTTop = Math.max(1, currentTrackH - thumbH);
    const clickY = e.clientY - trackRect.top - (thumbH / 2);
    const newThumbTop = Math.max(0, Math.min(maxTTop, clickY));
    const newRatio = newThumbTop / maxTTop;

    setScrollRatio(newRatio);
    if (virtuosoRef.current && sortedItems.length > 0) {
      const maxIdx = Math.max(0, sortedItems.length - 1);
      const targetIndex = Math.min(maxIdx, Math.round(newRatio * maxIdx));
      virtuosoRef.current.scrollToIndex({
        index: targetIndex,
        align: newRatio >= 0.99 ? "end" : "start",
        behavior: "auto",
      });
    } else if (scrollerNodeRef.current) {
      const scroller = scrollerNodeRef.current;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll > 0) {
        scroller.scrollTop = newRatio * maxScroll;
      }
    }
  };

  // Breakdown statistics
  const fileMatchesCount = useMemo(() => {
    return matchingItems.filter(
      (i) => i.matchType === "file" || i.matchType === "both"
    ).length;
  }, [matchingItems]);

  const folderMatchesCount = useMemo(() => {
    return matchingItems.filter(
      (i) => i.matchType === "folder" || i.matchType === "both"
    ).length;
  }, [matchingItems]);

  const hasTextQuery = !!(searchQuery && searchQuery.trim());
  const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

  if (!hasAiMode && !hasTextQuery && !isAgeSearchActive) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center text-zinc-500 font-mono text-xs h-full">
        <Sparkles className="w-8 h-8 text-zinc-600 mb-2 opacity-60" />
        <p className="text-zinc-400 font-medium">Type in the search box above or use Age Search</p>
        <p className="text-zinc-600 text-[11px] mt-1 max-w-[220px] leading-relaxed">
          Search by words, phrases, comma lists, or filter footage by subject age milestones.
        </p>
      </div>
    );
  }

  const aiBanner = hasAiMode ? (
    <div className="mb-2 p-2 rounded-xl bg-emerald-950/35 border border-emerald-500/40 flex flex-col gap-1.5 shrink-0">
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-mono text-emerald-300">
          {isAiScanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
          <span className="truncate font-semibold">
            {isAiScanning && aiProgress
              ? `AI Scanning ${aiProgress.scanned}/${aiProgress.total}`
              : `AI Search: "${aiActiveQuery}"`}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isAiScanning && onStopAiScan && (
            <button
              type="button"
              onClick={onStopAiScan}
              className="px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-mono flex items-center gap-1 cursor-pointer"
              title="Stop AI scan"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>Stop</span>
            </button>
          )}
          {onOpenAiSettings && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="p-1 rounded bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
              title="AI Visual Search Settings"
            >
              <Sliders className="w-3 h-3" />
            </button>
          )}
          {!isAiScanning && onClearAiSearch && (
            <button
              type="button"
              onClick={onClearAiSearch}
              className="p-1 rounded bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
              title="Clear AI search results"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {isAiScanning && aiProgress && (
        <div className="space-y-1">
          <div className="w-full h-1.5 rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-200"
              style={{
                width: `${aiProgress.total > 0 ? Math.min(100, Math.round((aiProgress.scanned / aiProgress.total) * 100)) : 0}%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
            <span className="truncate">{aiProgress.currentItemName || aiProgress.statusText}</span>
            <span className="text-emerald-300 shrink-0 ml-2">{aiProgress.matchesFound} found</span>
          </div>
        </div>
      )}

      {aiError && (
        <div className="flex items-start gap-1.5 text-[10px] font-mono text-red-300 bg-red-950/60 border border-red-800/70 rounded-lg px-2 py-1">
          <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
          <span className="leading-snug">{aiError}</span>
        </div>
      )}
    </div>
  ) : null;

  if (sortedItems.length === 0) {
    return (
      <div className="flex flex-col h-full overflow-hidden">
        {aiBanner}
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-zinc-500 font-mono text-xs">
          <div className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-2">
            {isAiScanning ? (
              <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
            ) : (
              <Film className="w-5 h-5 text-zinc-600" />
            )}
          </div>
          <p className="text-zinc-300 font-medium text-sm">
            {isAiScanning ? "Scanning media visually..." : "No matches found"}
          </p>
          <p className="text-zinc-500 text-[11px] mt-1.5 leading-relaxed">
            {isAiScanning ? (
              <>Analyzing thumbnails against &ldquo;<span className="text-emerald-300">{aiActiveQuery}</span>&rdquo;...</>
            ) : hasAiMode ? (
              <>No items matched AI prompt &ldquo;<span className="text-zinc-300">{aiActiveQuery}</span>&rdquo;.</>
            ) : hasTextQuery && isAgeSearchActive ? (
              <>No media matched &ldquo;<span className="text-zinc-300">{searchQuery}</span>&rdquo; within the specified age criteria.</>
            ) : hasTextQuery ? (
              <>No media matched &ldquo;<span className="text-zinc-300">{searchQuery}</span>&rdquo; with current scope and filters.</>
            ) : (
              <>No media matched the active Age search parameters.</>
            )}
          </p>
          {!hasAiMode && (
            <div className="mt-4 flex flex-col gap-1.5 text-[10px] text-zinc-400 bg-zinc-900/60 p-2.5 rounded-lg border border-zinc-800 text-left w-full">
              <span>
                • Active Scope: Folders (
                <span className={searchScope.includeFolders ? "text-emerald-400" : "text-zinc-500"}>
                  {searchScope.includeFolders ? "ON" : "OFF"}
                </span>
                ), Files (
                <span className={searchScope.includeFiles ? "text-emerald-400" : "text-zinc-500"}>
                  {searchScope.includeFiles ? "ON" : "OFF"}
                </span>
                )
              </span>
              {searchConfig.sizeFilterEnabled && (
                <span className="text-blue-400 flex items-center gap-1">
                  <Filter className="w-3 h-3 shrink-0" />
                  Size filter active: {searchConfig.minSizeValue}{searchConfig.minSizeUnit} &ndash; {searchConfig.maxSizeValue}{searchConfig.maxSizeUnit}
                </span>
              )}
              {searchConfig.durationFilterEnabled && (
                <span className="text-emerald-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 shrink-0" />
                  Duration filter active: {searchConfig.minDurationValue}s &ndash; {searchConfig.maxDurationValue}s
                </span>
              )}
              {!searchScope.includeFolders && (
                <span className="text-blue-400">
                  Enable &ldquo;Folders&rdquo; to include directory names in search.
                </span>
              )}
              {!searchScope.includeFiles && (
                <span className="text-blue-400">
                  Enable &ldquo;Files&rdquo; to include filenames in search.
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {aiBanner}
      {/* Search Header Controls */}
      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-zinc-800/80 shrink-0">
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-white font-mono">
              {matchingItems.length}
            </span>
            <span className="text-[11px] text-zinc-400">
              {matchingItems.length === 1 ? "match" : "matches"}
            </span>
            {searchConfig.sizeFilterEnabled && (
              <span className="text-[9px] font-mono font-semibold bg-blue-950/80 border border-blue-800/70 text-blue-300 px-1.5 py-0.2 rounded" title={`Size restricted: ${searchConfig.minSizeValue}${searchConfig.minSizeUnit} - ${searchConfig.maxSizeValue}${searchConfig.maxSizeUnit}`}>
                Size Filter
              </span>
            )}
            {searchConfig.durationFilterEnabled && (
              <span className="text-[9px] font-mono font-semibold bg-emerald-950/80 border border-emerald-800/70 text-emerald-300 px-1.5 py-0.2 rounded" title={`Duration restricted: ${searchConfig.minDurationValue}s - ${searchConfig.maxDurationValue}s`}>
                Duration Filter
              </span>
            )}
            {ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0 && (
              <span className="text-[9px] font-mono font-bold bg-amber-950/80 border border-amber-800/70 text-amber-300 px-1.5 py-0.2 rounded flex items-center gap-1" title={`Age Search active: ${ageSearchConfig.ranges.map((r) => formatAgeRangeCriteriaStr(r)).join(", ")}`}>
                <Hourglass className="w-2.5 h-2.5 text-amber-400" />
                <span>Age Search Active: {ageSearchConfig.ranges.map((r) => formatAgeRangeCriteriaStr(r)).join(", ")}</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 font-mono">
            {searchScope.includeFiles && (
              <span>{fileMatchesCount} files</span>
            )}
            {searchScope.includeFiles && searchScope.includeFolders && (
              <span>•</span>
            )}
            {searchScope.includeFolders && (
              <span>{folderMatchesCount} folders</span>
            )}
          </div>
        </div>

        {/* Sort Selector & Syntax Guide */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsHelpOpen(true)}
            className="p-1 rounded bg-zinc-900 border border-zinc-800 hover:border-blue-500/70 text-zinc-400 hover:text-blue-300 transition-all cursor-pointer flex items-center gap-1 text-[11px] font-mono"
            title="Open Search Operators & Syntax Guide"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[10px]">Guide</span>
          </button>
          <div className="flex items-center gap-1">
            <ArrowUpDown className="w-3 h-3 text-zinc-500" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 rounded px-1.5 py-1 focus:outline-none focus:border-blue-500 cursor-pointer font-mono"
            >
              <option value="time_asc">{hasAiMode ? "Best Match" : "Oldest First"}</option>
              <option value="time_desc">Newest First</option>
              <option value="name_asc">Name A-Z</option>
              <option value="name_desc">Name Z-A</option>
              <option value="size_desc">Size (Large)</option>
              <option value="duration_desc">Duration (Long)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Virtualized Matching Items List with 1:1 Mouse-Anchored Scroll Grip */}
      <div className="flex-1 w-full relative min-h-0 overflow-hidden group/scroller">
        <Virtuoso
          ref={virtuosoRef}
          scrollerRef={(ref) => {
            if (ref instanceof HTMLElement) {
              scrollerNodeRef.current = ref;
            }
          }}
          style={{ height: "100%", width: "100%", scrollbarWidth: "none" }}
          className="no-scrollbar pr-3"
          defaultItemHeight={105}
          overscan={200}
          data={sortedItems}
          rangeChanged={(range) => {
            if (isDraggingRef.current) return;
            const total = sortedItems.length;
            if (total <= 1) {
              setScrollRatio(0);
              return;
            }
            const visibleCount = Math.max(1, range.endIndex - range.startIndex);
            const maxStartIndex = Math.max(1, total - visibleCount);
            const ratio = Math.max(0, Math.min(1, range.startIndex / maxStartIndex));
            setScrollRatio(ratio);
          }}
          itemContent={(idx, item) => {
            if (!item) return null;
            const v = item.video;
            const isCurrentlyPlaying = activePlayingVideo?.id === v.id;
            const isSelectedMatch = currentMatchIndex === idx;

            // Target playback timestamp: if an action time is detected in filename, folder, or query,
            // jump to (actionTime - preRollSec)
            // Fail safe: If the video is shorter than the jump time (e.g. cut clip), ignore and start from 0s!
            const vDur = v.duration || 0;
            const isCutClip = vDur > 0 && item.actionTime && (item.actionTime.actionSeconds >= vDur || item.actionTime.jumpSeconds >= vDur);
            const jumpOffsetSec = (item.actionTime && !isCutClip) ? item.actionTime.jumpSeconds : 0;
            const targetTimestamp = v.startTime + jumpOffsetSec * 1000;

            return (
              <div className="pb-2">
                <div
                  onClick={() => {
                    if (onMatchIndexChange) {
                      onMatchIndexChange(idx);
                    }
                    onJumpToVideo(targetTimestamp, v, {
                      autoPlay: searchConfig.autoPlayOnJump,
                      fromSearch: true,
                      offsetSec: jumpOffsetSec,
                    });
                    if (onSelectVideoRange) {
                      onSelectVideoRange(v);
                    }
                  }}
                  onContextMenu={(e) => {
                    openContextMenu(e, {
                      type: "file",
                      path: getVideoAbsoluteOrRelativePath(v),
                      name: v.name,
                      mediaType: isPhoto(v.file as any) ? "photo" : "video",
                      video: v,
                      sourceView: "search-results",
                      onPlayPrimary: () => {
                        if (onMatchIndexChange) {
                          onMatchIndexChange(idx);
                        }
                        onJumpToVideo(targetTimestamp, v, {
                          autoPlay: searchConfig.autoPlayOnJump,
                          fromSearch: true,
                          offsetSec: jumpOffsetSec,
                        });
                        if (onSelectVideoRange) {
                          onSelectVideoRange(v);
                        }
                      },
                    });
                  }}
                  title={
                    item.actionTime
                      ? `Jump to action at ${item.actionTime.formatted} (-${item.actionTime.preRollSec}s pre-roll offset: ${item.actionTime.jumpFormatted})`
                      : v.name
                  }
                  className={`group relative flex items-start gap-2.5 p-2 rounded-xl border transition-all cursor-pointer select-none text-left overflow-hidden min-w-0 max-w-full ${
                    isCurrentlyPlaying
                      ? "bg-blue-950/40 border-blue-500 shadow-[0_0_12px_rgba(59,130,246,0.25)] ring-1 ring-blue-500/40"
                      : isSelectedMatch
                      ? "bg-zinc-900 border-zinc-700 hover:border-zinc-600"
                      : "bg-zinc-950/80 border-zinc-850 hover:bg-zinc-900/90 hover:border-zinc-750"
                  }`}
                >
                  {/* Thumbnail */}
                  <SafeMiniThumbnail video={v} />

                  {/* Video Metadata */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    {/* Filename with match highlight */}
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-medium truncate ${
                          isCurrentlyPlaying
                            ? "text-blue-300 font-bold"
                            : "text-zinc-200 group-hover:text-white"
                        }`}
                        title={v.name}
                      >
                        <HighlightTokens
                          text={v.name}
                          tokens={highlightTokens}
                        />
                      </span>
                      {isCurrentlyPlaying && (
                        <span className="flex items-center gap-1 text-[9px] font-mono font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800/80 px-1.5 py-0.5 rounded-full shrink-0 animate-pulse">
                          <Play className="w-2.5 h-2.5 fill-current" />
                          PLAYING
                        </span>
                      )}
                    </div>

                    {/* Folder Path with highlight */}
                    {item.folderPath && (
                      <div
                        className="flex items-center gap-1 text-[10px] text-zinc-500 font-mono truncate mt-0.5"
                        title={item.folderPath}
                      >
                        <Folder className="w-2.5 h-2.5 text-zinc-600 shrink-0" />
                        <span className="truncate">
                          <HighlightTokens
                            text={item.folderPath}
                            tokens={highlightTokens}
                          />
                        </span>
                      </div>
                    )}

                    {/* Car DVR Action Incident Timestamp Badge */}
                    {item.actionTime && searchConfig.showActionBadge && (
                      <div className="flex items-center gap-1.5 mt-1.5 px-2 py-1 rounded-lg bg-amber-950/70 border border-amber-700/60 text-[10px] font-mono text-amber-300">
                        <span className="font-bold flex items-center gap-1 text-amber-200 shrink-0">
                          <Zap className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                          Incident: {item.actionTime.formatted}
                        </span>
                        <span className="text-amber-700 font-bold">•</span>
                        <span className="text-amber-300/90 truncate font-medium">
                          Jump: {item.actionTime.jumpFormatted} (-{item.actionTime.preRollSec}s pre-roll)
                        </span>
                      </div>
                    )}

                    {/* Match Type Badge & AI Reason */}
                    {item.aiResult?.match && (
                      <div
                        className="mt-1 px-1.5 py-1 rounded-md bg-emerald-950/60 border border-emerald-700/60 text-[10px] font-mono text-emerald-200 flex items-start gap-1.5"
                        title={`${item.aiResult.confidence}% match: ${item.aiResult.reason}`}
                      >
                        <Sparkles className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                        <div className="min-w-0 leading-snug">
                          <span className="font-bold text-emerald-300 mr-1">
                            {item.aiResult.confidence}%
                          </span>
                          <span className="text-zinc-200 break-words">
                            {item.aiResult.reason}
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="flex items-center gap-1 mt-1">
                      {item.matchType === "folder" && (
                        <span className="text-[9px] font-mono text-amber-300 bg-amber-950/60 border border-amber-800/60 px-1 py-0.2 rounded">
                          Folder match
                        </span>
                      )}
                      {item.matchType === "both" && (
                        <span className="text-[9px] font-mono text-purple-300 bg-purple-950/60 border border-purple-800/60 px-1 py-0.2 rounded">
                          File &amp; Folder match
                        </span>
                      )}
                    </div>

                    {/* Age Clock Subject Ages Pills (Color-coded by subject) */}
                    {item.subjectAges && item.subjectAges.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-1.5 pt-1 border-t border-zinc-850">
                        <span className="text-[10px] font-mono text-zinc-500 flex items-center gap-1 shrink-0">
                          <Hourglass className="w-2.5 h-2.5 text-amber-400" />
                          <span>Age:</span>
                        </span>
                        {item.subjectAges.map((sa, saIdx) => (
                          <span
                            key={saIdx}
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md border flex items-center gap-1 ${
                              sa.isInRange
                                ? "bg-amber-950/60 border-amber-500/70 text-amber-300 shadow-sm ring-1 ring-amber-500/30"
                                : "bg-zinc-900/90 border-zinc-800 text-zinc-300"
                            }`}
                            style={{
                              borderColor: sa.color ? `${sa.color}80` : undefined,
                              color: sa.color || "#10B981",
                            }}
                            title={`${sa.subject.name}: ${sa.ageFormatted} at video recording date`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0 shadow-xs"
                              style={{ backgroundColor: sa.color || "#10B981" }}
                            />
                            <span className="truncate">
                              {sa.ageFormatted.toLowerCase().startsWith(sa.subject.name.toLowerCase())
                                ? sa.ageFormatted
                                : `${sa.subject.name}: ${sa.ageFormatted}`}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Date / Time, Duration & File Size */}
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono mt-1.5 pt-1 border-t border-zinc-850">
                      <span className="flex items-center gap-1 text-zinc-400">
                        <Calendar className="w-2.5 h-2.5 text-zinc-500" />
                        {new Date(v.startTime).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}{" "}
                        {new Date(v.startTime).toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <div className="flex items-center gap-1.5 text-zinc-400">
                        {v.duration !== undefined && v.duration > 0 && (
                          <span className="text-zinc-300 font-bold bg-zinc-900 px-1 py-0.2 rounded border border-zinc-800">
                            {formatDuration(v.duration)}
                          </span>
                        )}
                        <span className="text-zinc-500">
                          {formatBytes(v.size)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Jump Chevron */}
                  <div className="self-center opacity-0 group-hover:opacity-100 transition-opacity text-zinc-400 group-hover:text-blue-400">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              </div>
            );
          }}
        />

        {/* Precision Scrollbar Track & Grip */}
        {sortedItems.length > 2 && !isFullWindowActive && (
          <div
            ref={trackRef}
            onClick={handleTrackClick}
            className={`absolute top-0 bottom-0 right-0 w-2.5 hover:w-3.5 z-30 transition-all cursor-pointer select-none rounded-r-md flex flex-col items-center ${
              isDraggingGrip
                ? "bg-zinc-900/80 w-3.5 border-l border-zinc-800"
                : "bg-zinc-950/20 hover:bg-zinc-900/60 hover:border-l hover:border-zinc-800"
            }`}
            title="Drag scroll grip"
          >
            <div
              onMouseDown={handleThumbMouseDown}
              onClick={(e) => e.stopPropagation()}
              style={{
                top: `${thumbTop}px`,
                height: `${computedThumbHeight}px`,
              }}
              className={`absolute left-0.5 right-0.5 rounded-full transition-colors cursor-grab active:cursor-grabbing flex items-center justify-center ${
                isDraggingGrip
                  ? "bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.7)] ring-1 ring-blue-300"
                  : "bg-zinc-600 hover:bg-zinc-400 group-hover/scroller:bg-zinc-500"
              }`}
            >
              {computedThumbHeight >= 36 && (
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

      <SearchHelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />
    </div>
  );
}
