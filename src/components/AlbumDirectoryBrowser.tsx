import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { Album, VideoFile } from "../types";
import {
  formatBytes,
  formatDuration,
  formatWindowsPath,
  isPhoto,
  safeLocalStorage,
  thumbnailCache,
} from "../utils";
import { requestQueuedThumbnail } from "./ThumbnailGridView";
import { useContextMenu } from "../context/ContextMenuContext";
import { normalizeContextPathForDisplay } from "../contextMenuTypes";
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
} from "lucide-react";

export interface AlbumDirectoryBrowserProps {
  album: Album | null;
  videos: VideoFile[];
  activePlayingVideo?: VideoFile | null;
  onSelectMedia: (video: VideoFile) => void;
  onSwitchToPlayback?: () => void;
  variant?: "sidebar" | "player";
  includePhotos?: boolean;
  onTogglePhotos?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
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

type SortBy = "name" | "date" | "size" | "duration";

const LS_BROWSER_VIEW_MODE = "stitch_dvr_dir_browser_view_mode";
const LS_BROWSER_GRID_SIZE = "stitch_dvr_dir_browser_grid_size";
const LS_BROWSER_LIST_SIZE = "stitch_dvr_dir_browser_list_size";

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

function doesMediaBelongToRule(mediaPath: string, rulePath: string, isFileRule: boolean): boolean {
  const normMedia = normalizePathSlashes(mediaPath).toLowerCase();
  const normRule = normalizePathSlashes(rulePath).toLowerCase();
  if (!normRule) return false;
  if (isFileRule) {
    if (normMedia === normRule) return true;
    const ruleFile = normRule.split("/").pop() || "";
    const mediaFile = normMedia.split("/").pop() || "";
    return Boolean(ruleFile && normMedia.endsWith("/" + normRule) || normMedia === normRule || mediaFile === ruleFile && normMedia.includes(normRule));
  }
  if (normMedia === normRule || normMedia.startsWith(normRule + "/")) return true;
  // Also support relative paths stored without drive letter (e.g., E:\DOWNLOAD\clip.mp4 vs DOWNLOAD/clip.mp4)
  const ruleWithoutDrive = normRule.replace(/^[a-z]:\//, "");
  const mediaWithoutDrive = normMedia.replace(/^[a-z]:\//, "");
  if (
    ruleWithoutDrive &&
    (mediaWithoutDrive === ruleWithoutDrive || mediaWithoutDrive.startsWith(ruleWithoutDrive + "/"))
  ) {
    return true;
  }
  return false;
}

const MediaThumbnail: React.FC<{
  video: VideoFile;
  className?: string;
  compact?: boolean;
}> = React.memo(({ video, className = "", compact = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isPic = isPhoto(video.file as any) || isPhoto(video.name);
  const [thumbUrl, setThumbUrl] = useState<string>(() => thumbnailCache.get(video.id) || "");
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
      { rootMargin: "220px" }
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
}: AlbumDirectoryBrowserProps) {
  const isSidebar = variant === "sidebar";
  const { openContextMenu } = useContextMenu();

  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    const saved = safeLocalStorage.getItem(`${LS_BROWSER_VIEW_MODE}_${variant}`);
    if (saved === "grid" || saved === "list") return saved;
    return isSidebar ? "list" : "grid";
  });

  const [gridThumbSize, setGridThumbSize] = useState<number>(() => {
    const fallback = isSidebar ? 124 : 210;
    const saved = parseInt(safeLocalStorage.getItem(`${LS_BROWSER_GRID_SIZE}_${variant}`) || String(fallback), 10);
    return !isNaN(saved) && saved >= 96 && saved <= 380 ? saved : fallback;
  });

  const [listThumbSize, setListThumbSize] = useState<number>(() => {
    const fallback = isSidebar ? 44 : 64;
    const saved = parseInt(safeLocalStorage.getItem(`${LS_BROWSER_LIST_SIZE}_${variant}`) || String(fallback), 10);
    return !isNaN(saved) && saved >= 28 && saved <= 120 ? saved : fallback;
  });

  const [selectedDrive, setSelectedDrive] = useState<string>("ALL");
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(null);
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(true);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [internalSearch, setInternalSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<SortBy>("name");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const searchValue = externalSearchQuery !== undefined ? externalSearchQuery : internalSearch;
  const setSearchValue = useCallback(
    (q: string) => {
      if (onSearchQueryChange) onSearchQueryChange(q);
      else setInternalSearch(q);
    },
    [onSearchQueryChange]
  );

  useEffect(() => {
    safeLocalStorage.setItem(`${LS_BROWSER_VIEW_MODE}_${variant}`, viewMode);
  }, [viewMode, variant]);
  useEffect(() => {
    safeLocalStorage.setItem(`${LS_BROWSER_GRID_SIZE}_${variant}`, String(gridThumbSize));
  }, [gridThumbSize, variant]);
  useEffect(() => {
    safeLocalStorage.setItem(`${LS_BROWSER_LIST_SIZE}_${variant}`, String(listThumbSize));
  }, [listThumbSize, variant]);

  // Reset folder selection when switching to another album
  useEffect(() => {
    setSelectedDrive("ALL");
    setSelectedFolderKey(null);
  }, [album?.id]);

  // Non-passive mouse-wheel thumbnail resizing when hovering over any thumbnail
  const mediaContainerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = mediaContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-thumb-zoom-target="true"]')) return;
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (viewMode === "grid") {
        const delta = e.deltaY < 0 ? 16 : -16;
        setGridThumbSize((prev) => Math.max(96, Math.min(380, prev + delta)));
      } else {
        const delta = e.deltaY < 0 ? 6 : -6;
        setListThumbSize((prev) => Math.max(28, Math.min(120, prev + delta)));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewMode]);

  // Build hierarchical Drive -> Configured Source Roots -> Subfolder Tree from album rules + loaded media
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

    // Group each scanned VideoFile under its Drive & full normalized Folder Key
    for (const v of videos) {
      if (v.excluded) continue;
      const fullPath = getMediaFullNormalizedPath(v);
      let folderPath = getMediaFolderPath(v);
      let matchedRule = rules.find((r) => doesMediaBelongToRule(fullPath, r.cleanPath, r.isFileRule));

      let driveKey = extractDriveKey(fullPath);
      if (driveKey === "Sources" && matchedRule) {
        driveKey = matchedRule.driveKey;
      }
      if (!folderPath && matchedRule) {
        folderPath = matchedRule.isFileRule
          ? matchedRule.cleanPath.split("\\").slice(0, -1).join("\\") || matchedRule.cleanPath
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

    // Build nested folder tree grouped by Drive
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
          // Skip redundant leading drive letter segment under Drive X: if matched
          if (i === 0 && /^[A-Za-z]:$/.test(seg) && seg.toUpperCase() === driveKey.toUpperCase()) {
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
        // For file rules, ensure its parent folder
        const isFile = /\.[a-z0-9]{2,5}$/i.test(cleanRule);
        const folderPart = isFile
          ? cleanRule.split("\\").slice(0, -1).join("\\") || cleanRule
          : cleanRule;
        ensureFolderChain(folderPart, true);
      }

      for (const [fKey, list] of fItemsMap.entries()) {
        if (list.length === 0) continue;
        const sampleFull = getMediaFolderPath(list[0]);
        const itemDrive = extractDriveKey(sampleFull);
        if (itemDrive === driveKey || (itemDrive === "Sources" && driveKey === "Sources")) {
          ensureFolderChain(sampleFull, false);
        }
      }

      const computeCounts = (node: FolderTreeNode): number => {
        node.children.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        let total = node.isDriveRoot ? 0 : node.directCount;
        for (const ch of node.children) {
          total += computeCounts(ch);
        }
        node.recursiveCount = node.isDriveRoot ? Math.max(total, driveVideos.length) : total;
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

  const isFolderExpanded = useCallback(
    (key: string, defaultExpanded: boolean = true) => {
      if (expandedKeys[key] !== undefined) return expandedKeys[key];
      return defaultExpanded;
    },
    [expandedKeys]
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({
      ...prev,
      [key]: !(prev[key] !== undefined ? prev[key] : true),
    }));
  };

  // Resolve media items currently shown for selected Drive + Folder + Subfolder toggle + Search + Sort
  const visibleMedia = useMemo(() => {
    let base: VideoFile[];
    if (selectedFolderKey) {
      if (includeSubfolders) {
        const prefix = selectedFolderKey + "/";
        const combined: VideoFile[] = [];
        for (const [fKey, items] of folderItemsMap.entries()) {
          if (fKey === selectedFolderKey || fKey.startsWith(prefix)) {
            combined.push(...items);
          }
        }
        base = combined;
      } else {
        base = [...(folderItemsMap.get(selectedFolderKey) || [])];
      }
    } else if (selectedDrive !== "ALL") {
      base = [...(driveItemsMap.get(selectedDrive) || [])];
    } else {
      base = videos.filter((v) => !v.excluded);
    }

    const q = searchValue.trim().toLowerCase();
    if (q) {
      base = base.filter((v) => {
        const full = getMediaFullNormalizedPath(v).toLowerCase();
        return v.name.toLowerCase().includes(q) || full.includes(q);
      });
    }

    base.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "name") {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      } else if (sortBy === "date") {
        cmp = (a.startTime || 0) - (b.startTime || 0);
      } else if (sortBy === "size") {
        cmp = (a.size || 0) - (b.size || 0);
      } else if (sortBy === "duration") {
        cmp = (a.duration || 0) - (b.duration || 0);
      }
      return sortAsc ? cmp : -cmp;
    });

    return base;
  }, [
    videos,
    selectedDrive,
    selectedFolderKey,
    includeSubfolders,
    folderItemsMap,
    driveItemsMap,
    searchValue,
    sortBy,
    sortAsc,
  ]);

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
          className={`flex items-center gap-1.5 pr-2 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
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
              className="p-0.5 rounded hover:bg-zinc-700/70 text-zinc-400 shrink-0 cursor-pointer"
              aria-label={expanded ? "Collapse folder" : "Expand folder"}
            >
              {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}

          {node.isDriveRoot ? (
            <HardDrive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : expanded && hasChildren ? (
            <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Folder className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
          )}

          <span className="truncate flex-1">{node.name}</span>
          <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
            {node.isDriveRoot ? node.recursiveCount : includeSubfolders ? node.recursiveCount : node.directCount}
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
            <div className="text-xs font-semibold text-white truncate">
              {album.name}
            </div>
            <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1.5 truncate">
              <span>Unstitched Library</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{visibleMedia.length} items</span>
              {driveKeys.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{driveKeys.length} drives</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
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
              title={includePhotos ? "Photos included" : "Include photos in this album view"}
            >
              {includePhotos ? "Photos On" : "Photos Off"}
            </button>
          )}
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-md p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`p-1 rounded cursor-pointer transition-colors ${
                viewMode === "grid" ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-300"
              }`}
              title="Thumbnail grid view"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`p-1 rounded cursor-pointer transition-colors ${
                viewMode === "list" ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-300"
              }`}
              title="Compact list view"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Drive Selector Pills + Search + Size Control */}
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
          <div className="relative flex-1 min-w-[140px]">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Filter files or folders..."
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-blue-500 rounded-md pl-8 pr-7 py-1 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            {searchValue && (
              <button
                type="button"
                onClick={() => setSearchValue("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                title="Clear filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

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
                min={viewMode === "grid" ? 96 : 28}
                max={viewMode === "grid" ? 380 : 120}
                step={viewMode === "grid" ? 8 : 4}
                value={viewMode === "grid" ? gridThumbSize : listThumbSize}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (viewMode === "grid") setGridThumbSize(val);
                  else setListThumbSize(val);
                }}
                className="w-20 accent-blue-500 cursor-pointer"
                title="Drag slider or scroll wheel over any thumbnail to resize"
              />
            </div>
          )}

          <select
            value={`${sortBy}_${sortAsc ? "asc" : "desc"}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split("_");
              setSortBy(field as SortBy);
              setSortAsc(dir === "asc");
            }}
            className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px] font-mono text-zinc-200 focus:outline-none cursor-pointer shrink-0"
            title="Sort media files"
          >
            <option value="name_asc">Name (A-Z)</option>
            <option value="name_desc">Name (Z-A)</option>
            <option value="date_desc">Newest First</option>
            <option value="date_asc">Oldest First</option>
            <option value="duration_desc">Longest First</option>
            <option value="size_desc">Largest First</option>
          </select>
        </div>
      </div>

      {/* Main Split: Tree + Media Grid/List */}
      <div className={`flex-1 min-h-0 flex ${isSidebar ? "flex-col" : "flex-row"} overflow-hidden`}>
        {/* Organized Drive & Folder Hierarchy */}
        <div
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
            <span className="truncate" title={activeFolderLabel}>
              {activeFolderLabel}
            </span>
            <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
              {visibleMedia.length} {visibleMedia.length === 1 ? "file" : "files"}
            </span>
          </div>

          <div
            ref={mediaContainerRef}
            className="flex-1 overflow-y-auto p-2.5 min-h-0"
          >
            {visibleMedia.length === 0 ? (
              <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center text-zinc-500 text-xs font-mono p-4">
                <Folder className="w-7 h-7 text-zinc-700 mb-2" />
                <span>No media files match this folder or filter.</span>
              </div>
            ) : viewMode === "grid" ? (
              <div
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${gridThumbSize}px, 1fr))`,
                }}
                className="grid gap-2.5"
              >
                {visibleMedia.map((v) => {
                  const isPic = isPhoto(v.file as any) || isPhoto(v.name);
                  const isCurrent = activePlayingVideo?.id === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectMedia(v)}
                      onContextMenu={(e) =>
                        openContextMenu(e, {
                          type: "file",
                          path: normalizeContextPathForDisplay(
                            getMediaFullNormalizedPath(v),
                          ),
                          name: v.name,
                          mediaType: isPic ? "photo" : "video",
                          video: v,
                          albumId: album?.id,
                          sourceView: `album-browser-grid-${variant}`,
                          onPlayPrimary: () => onSelectMedia(v),
                        })
                      }
                      className={`group text-left flex flex-col rounded-lg overflow-hidden border transition-colors cursor-pointer bg-zinc-900/70 ${
                        isCurrent
                          ? "border-blue-500 ring-1 ring-blue-500/40"
                          : "border-zinc-800 hover:border-zinc-600"
                      }`}
                      title={`Click to play "${v.name}"\n${getMediaFullNormalizedPath(v)}\nRight-click for file actions · Scroll wheel to resize`}
                    >
                      <div className="relative aspect-video w-full overflow-hidden border-b border-zinc-800/70">
                        <MediaThumbnail video={v} className="w-full h-full" />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center pointer-events-none">
                          <span className="w-8 h-8 rounded-full bg-blue-600/90 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow">
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </span>
                        </div>
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-zinc-200 tabular-nums pointer-events-none">
                          {isPic ? "PHOTO" : formatDuration(v.duration || 0)}
                        </span>
                      </div>
                      <div className="px-2 py-1.5 min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-zinc-100 group-hover:text-white truncate">
                          {v.name}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 flex items-center justify-between gap-1 tabular-nums">
                          <span className="truncate">
                            {new Date(v.startTime).toLocaleDateString()}
                          </span>
                          <span className="shrink-0">{formatBytes(v.size || 0)}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1">
                {visibleMedia.map((v) => {
                  const isPic = isPhoto(v.file as any) || isPhoto(v.name);
                  const isCurrent = activePlayingVideo?.id === v.id;
                  const thumbW = listThumbSize;
                  const thumbH = Math.max(24, Math.round(listThumbSize * 0.65));
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectMedia(v)}
                      onContextMenu={(e) =>
                        openContextMenu(e, {
                          type: "file",
                          path: normalizeContextPathForDisplay(
                            getMediaFullNormalizedPath(v),
                          ),
                          name: v.name,
                          mediaType: isPic ? "photo" : "video",
                          video: v,
                          albumId: album?.id,
                          sourceView: `album-browser-list-${variant}`,
                          onPlayPrimary: () => onSelectMedia(v),
                        })
                      }
                      className={`group w-full text-left flex items-center gap-2.5 px-2 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                        isCurrent
                          ? "bg-blue-950/50 border-blue-500/80 text-white"
                          : "bg-zinc-900/50 hover:bg-zinc-800/80 border-zinc-800/70 hover:border-zinc-700"
                      }`}
                      title={`Click to play "${v.name}"\n${getMediaFullNormalizedPath(v)}\nRight-click for file actions · Scroll wheel to resize`}
                    >
                      <div
                        style={{ width: `${thumbW}px`, height: `${thumbH}px` }}
                        className="shrink-0 rounded overflow-hidden border border-zinc-800"
                      >
                        <MediaThumbnail video={v} className="w-full h-full" compact />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-zinc-100 group-hover:text-white truncate">
                          {v.name}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 flex items-center gap-1.5 truncate tabular-nums">
                          <span>{isPic ? "Photo" : formatDuration(v.duration || 0)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(v.size || 0)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{formatWindowsPath(getMediaFolderPath(v))}</span>
                        </div>
                      </div>
                      <Play className="w-3.5 h-3.5 text-zinc-500 group-hover:text-blue-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
