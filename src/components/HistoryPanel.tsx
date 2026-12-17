import React, { useState, useEffect } from "react";
import {
  Clock,
  Search,
  Trash2,
  Play,
  Folder,
  ChevronRight,
  Calendar,
  X,
  History,
  RotateCcw,
  ExternalLink,
  Loader2,
} from "lucide-react";
import {
  getWatchHistory,
  clearWatchHistory,
  removeWatchHistoryPoint,
  WatchHistoryItem,
  getSearchHistory,
  clearSearchHistory,
  removeSearchHistoryItem,
  SearchHistoryItem,
  SearchScope,
  MAX_WATCH_HISTORY,
  resolveHistoryItemAlbum,
} from "../searchUtils";
import { Album, VideoFile } from "../types";
import { thumbnailCache, formatDuration } from "../utils";
import { useContextMenu } from "../context/ContextMenuContext";
import {
  getVideoAbsoluteOrRelativePath,
  normalizeContextPathForDisplay,
} from "../contextMenuTypes";

interface HistoryPanelProps {
  onJumpToTimestamp?: (timestamp: number) => void;
  onPlayHistoryItem?: (item: WatchHistoryItem) => void | Promise<void>;
  onOpenInAlbum?: (item: WatchHistoryItem) => void | Promise<void>;
  albums?: Album[];
  activeAlbumId?: string | null;
  loadedVideos?: VideoFile[];
  onApplySearchQuery: (query: string, scope?: SearchScope) => void;
}

export default function HistoryPanel({
  onJumpToTimestamp,
  onPlayHistoryItem,
  onOpenInAlbum,
  albums = [],
  activeAlbumId,
  loadedVideos = [],
  onApplySearchQuery,
}: HistoryPanelProps) {
  const [activeTab, setActiveTab] = useState<"watch" | "search">("watch");
  const [watchItems, setWatchItems] = useState<WatchHistoryItem[]>(() => getWatchHistory());
  const [searchItems, setSearchItems] = useState<SearchHistoryItem[]>(() => getSearchHistory());
  const [loadingItemId, setLoadingItemId] = useState<string | null>(null);
  const [loadingActionType, setLoadingActionType] = useState<"single" | "album" | null>(null);
  const { openContextMenu } = useContextMenu();

  // Listen for history updates
  useEffect(() => {
    const refreshWatch = () => setWatchItems(getWatchHistory());
    const refreshSearch = () => setSearchItems(getSearchHistory());

    window.addEventListener("stitch-watch-history-updated", refreshWatch);
    window.addEventListener("stitch-search-history-updated", refreshSearch);

    return () => {
      window.removeEventListener("stitch-watch-history-updated", refreshWatch);
      window.removeEventListener("stitch-search-history-updated", refreshSearch);
    };
  }, []);

  const handleClearWatch = () => {
    clearWatchHistory();
    setWatchItems([]);
  };

  const handleClearSearch = () => {
    clearSearchHistory();
    setSearchItems([]);
  };

  const handleClickWatchItem = async (item: WatchHistoryItem) => {
    if (loadingItemId) return;
    if (onPlayHistoryItem) {
      setLoadingItemId(item.id);
      setLoadingActionType("single");
      try {
        await onPlayHistoryItem(item);
      } finally {
        setLoadingItemId(null);
        setLoadingActionType(null);
      }
      return;
    }
    onJumpToTimestamp?.(item.timestamp);
  };

  const handleClickOpenInAlbum = async (item: WatchHistoryItem) => {
    if (loadingItemId || !onOpenInAlbum) return;
    setLoadingItemId(item.id);
    setLoadingActionType("album");
    try {
      await onOpenInAlbum(item);
    } finally {
      setLoadingItemId(null);
      setLoadingActionType(null);
    }
  };

  const formatRelativeTime = (timestamp: number) => {
    const elapsed = Date.now() - timestamp;
    const sec = Math.floor(elapsed / 1000);
    if (sec < 60) return "Just now";
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Sub tabs: Watch History vs Search History */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1">
          <button
            type="button"
            onClick={() => setActiveTab("watch")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-medium transition-colors cursor-pointer ${
              activeTab === "watch"
                ? "bg-zinc-800 text-white shadow-sm font-bold"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-blue-400" />
            <span>Watched ({watchItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("search")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-medium transition-colors cursor-pointer ${
              activeTab === "search"
                ? "bg-zinc-800 text-white shadow-sm font-bold"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Search className="w-3.5 h-3.5 text-emerald-400" />
            <span>Searches ({searchItems.length})</span>
          </button>
        </div>

        {/* Clear Button */}
        {activeTab === "watch" && watchItems.length > 0 && (
          <button
            type="button"
            onClick={handleClearWatch}
            className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-red-400 p-1 rounded hover:bg-zinc-900 transition-colors cursor-pointer"
            title="Clear all watch history points"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}

        {activeTab === "search" && searchItems.length > 0 && (
          <button
            type="button"
            onClick={handleClearSearch}
            className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-red-400 p-1 rounded hover:bg-zinc-900 transition-colors cursor-pointer"
            title="Clear search history"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Tab 1: Watch Navigation History */}
      {activeTab === "watch" && (
        <div className="flex-1 overflow-y-auto pr-1 space-y-2 min-h-0">
          <div className="text-[10px] text-zinc-500 font-mono px-1 flex items-center justify-between">
            <span>Click to load &amp; play video (max {MAX_WATCH_HISTORY})</span>
          </div>

          {watchItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-zinc-500 font-mono text-xs">
              <History className="w-7 h-7 text-zinc-600 mb-2 opacity-60" />
              <p className="text-zinc-400 font-medium">No watch history yet</p>
              <p className="text-zinc-600 text-[11px] mt-1 max-w-[200px] leading-relaxed">
                As you scrub and watch clips for more than 2 seconds, visited spots will appear here so you can jump right back!
              </p>
            </div>
          ) : (
            watchItems.map((item) => {
              const thumbUrl = thumbnailCache.get(item.videoId) || item.thumbnailUrl;
              const matchedAlbum = resolveHistoryItemAlbum(item, albums);
              const isItemInLoadedVideos = loadedVideos.some(
                (v) =>
                  !(v as any).flagId &&
                  (v.id === item.videoId ||
                    (item.absolutePath &&
                      v.absolutePath &&
                      v.absolutePath.toLowerCase() === item.absolutePath.toLowerCase()) ||
                    (v.name === item.videoName &&
                      (!item.fileSize || v.size === item.fileSize)))
              );
              const isFullAlbumActive =
                Boolean(matchedAlbum && activeAlbumId === matchedAlbum.id) &&
                isItemInLoadedVideos;
              const isLoadingThis = loadingItemId === item.id;
              const canOpenInAlbum = Boolean(onOpenInAlbum && (matchedAlbum || item.albumId || item.albumName));

              const matchedVideo = loadedVideos.find(
                (v) =>
                  !(v as any).flagId &&
                  (v.id === item.videoId ||
                    (item.absolutePath &&
                      v.absolutePath &&
                      v.absolutePath.toLowerCase() === item.absolutePath.toLowerCase()) ||
                    (v.name === item.videoName &&
                      (!item.fileSize || v.size === item.fileSize)))
              );
              const fallbackPath =
                item.absolutePath ||
                (matchedVideo ? getVideoAbsoluteOrRelativePath(matchedVideo) : "") ||
                (item.folderPath
                  ? `${item.folderPath.replace(/[\\/]+$/, "")}\\${item.videoName}`
                  : item.videoName);

              return (
                <div
                  key={item.id}
                  onClick={() => void handleClickWatchItem(item)}
                  onContextMenu={(e) => {
                    openContextMenu(e, {
                      type: "file",
                      path: normalizeContextPathForDisplay(fallbackPath),
                      name: item.videoName,
                      mediaType: item.isPhoto ? "photo" : "video",
                      video: matchedVideo,
                      albumId: matchedAlbum?.id || item.albumId,
                      sourceView: "history-panel",
                      onPlayPrimary: () => void handleClickWatchItem(item),
                    });
                  }}
                  className={`group relative flex flex-col gap-1.5 p-2 rounded-xl border transition-all cursor-pointer text-left select-none overflow-hidden min-w-0 max-w-full ${
                    isLoadingThis
                      ? "bg-blue-950/30 border-blue-500/60"
                      : "bg-zinc-950/80 border-zinc-850 hover:bg-zinc-900/90 hover:border-zinc-700"
                  }`}
                  title={
                    isItemInLoadedVideos
                      ? `Jump to "${item.videoName}"`
                      : `Load and play "${item.videoName}"${matchedAlbum ? ` (Album "${matchedAlbum.name}" is currently unloaded)` : ""}`
                  }
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {/* Thumbnail / Icon */}
                    <div className="relative w-12 h-9 rounded bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                      {isLoadingThis && loadingActionType === "single" ? (
                        <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                      ) : thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-zinc-600 group-hover:text-blue-400 transition-colors" />
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-medium text-zinc-200 group-hover:text-white truncate" title={item.videoName}>
                          {item.videoName}
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500 shrink-0">
                          {formatRelativeTime(item.visitedAt)}
                        </span>
                      </div>

                      {item.folderPath && (
                        <div className="flex items-center gap-1 text-[10px] text-zinc-500 font-mono truncate mt-0.5">
                          <Folder className="w-2.5 h-2.5 text-zinc-600 shrink-0" />
                          <span className="truncate">{item.folderPath}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono mt-1">
                        <span className="flex items-center gap-1 text-zinc-400">
                          <Calendar className="w-2.5 h-2.5 text-zinc-500" />
                          {item.dateFormatted}
                        </span>
                        {item.durationSec > 0 && (
                          <span className="text-zinc-500">
                            {formatDuration(item.durationSec)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Remove & Chevron Actions */}
                    <div className="flex items-center gap-0.5 self-start pt-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setWatchItems(removeWatchHistoryPoint(item.id));
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-zinc-500 hover:text-red-400 rounded transition-all cursor-pointer"
                        title="Remove from history"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-blue-400 transition-colors" />
                    </div>
                  </div>

                  {/* Album status + "Open in Album" action row */}
                  {(canOpenInAlbum || !isItemInLoadedVideos) && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/60">
                      <span
                        className={`text-[9px] font-mono truncate ${
                          isFullAlbumActive
                            ? "text-emerald-400"
                            : isItemInLoadedVideos
                            ? "text-cyan-400"
                            : "text-zinc-500"
                        }`}
                        title={
                          matchedAlbum
                            ? `Album: ${matchedAlbum.name}`
                            : item.albumName
                            ? `Album: ${item.albumName}`
                            : undefined
                        }
                      >
                        {isFullAlbumActive
                          ? `In Album: ${matchedAlbum?.name}`
                          : isItemInLoadedVideos
                          ? "Clip loaded"
                          : matchedAlbum
                          ? `Album: ${matchedAlbum.name} (Unloaded)`
                          : item.albumName
                          ? `Album: ${item.albumName} (Unloaded)`
                          : "Unloaded • Click to load clip"}
                      </span>

                      {canOpenInAlbum && (
                        <button
                          type="button"
                          disabled={Boolean(loadingItemId)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleClickOpenInAlbum(item);
                          }}
                          className="px-2 py-0.5 rounded-md bg-blue-950/70 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-700/70 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors shrink-0 disabled:opacity-60"
                          title={
                            matchedAlbum
                              ? `Load full album "${matchedAlbum.name}" and play back from this point`
                              : "Load the full album and play back from this point"
                          }
                        >
                          {isLoadingThis && loadingActionType === "album" ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                          ) : (
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          )}
                          <span>Open in Album</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Search History */}
      {activeTab === "search" && (
        <div className="flex-1 overflow-y-auto pr-1 space-y-2 min-h-0">
          <div className="text-[10px] text-zinc-500 font-mono px-1">
            <span>Recent searches with scopes &amp; match counts</span>
          </div>

          {searchItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-zinc-500 font-mono text-xs">
              <Search className="w-7 h-7 text-zinc-600 mb-2 opacity-60" />
              <p className="text-zinc-400 font-medium">No search history yet</p>
              <p className="text-zinc-600 text-[11px] mt-1 max-w-[200px] leading-relaxed">
                Queries you search for will be saved here for quick 1-click re-searching.
              </p>
            </div>
          ) : (
            searchItems.map((item) => (
              <div
                key={item.id}
                onClick={() => onApplySearchQuery(item.query, item.scope)}
                className="group flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-850 hover:bg-zinc-900/90 hover:border-zinc-700 transition-all cursor-pointer text-left select-none overflow-hidden min-w-0 max-w-full"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 group-hover:text-blue-400 shrink-0">
                    <RotateCcw className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-medium text-zinc-200 group-hover:text-white truncate">
                        &ldquo;{item.query}&rdquo;
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-1.5 py-0.2 rounded">
                        {item.matchCount} {item.matchCount === 1 ? "match" : "matches"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-[9px] font-mono text-zinc-500 mt-0.5">
                      <span>Scope:</span>
                      {item.scope.includeFolders && (
                        <span className="bg-zinc-800 text-zinc-300 px-1 rounded">Folders</span>
                      )}
                      {item.scope.includeFiles && (
                        <span className="bg-zinc-800 text-zinc-300 px-1 rounded">Files</span>
                      )}
                      <span>• {formatRelativeTime(item.timestamp)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSearchItems(removeSearchHistoryItem(item.id));
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 text-zinc-500 hover:text-red-400 rounded transition-all cursor-pointer"
                    title="Remove from search history"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-blue-400 transition-colors" />
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
