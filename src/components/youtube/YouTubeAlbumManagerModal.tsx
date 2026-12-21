import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Circle,
  Download,
  HardDriveDownload,
  Link2,
  Loader2,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
  Youtube,
} from "lucide-react";
import type {
  YouTubeAlbum,
  YouTubeLinkedSource,
  YouTubeVideoItem,
  YouTubeWatchFilter,
} from "../../types";
import {
  canonicalYouTubeThumbnailUrl,
  classifyYouTubeSourceUrl,
  filterYouTubeVideos,
  getAllYouTubeWatchProgress,
  getYouTubeItemWatchStatus,
  getYouTubeSettings,
  isYouTubeItemShort,
  updateYouTubeVideoProgress,
  YOUTUBE_PROGRESS_EVENT,
} from "../../youtube/youtubeStore";
import {
  cacheYouTubeVideoLocally,
  checkCachedYouTubeVideos,
  fetchYouTubePlaylistOrChannel,
} from "../../youtube/youtubeService";
import {
  addManualVideosToYouTubeAlbum,
  syncAllYouTubeSources,
  syncSingleYouTubeSource,
} from "../../youtube/youtubeSync";
import type { YouTubeCacheStatusResult } from "../../youtube/types";
import { formatBytes, formatDuration, safeConfirm } from "../../utils";
import { showAppToast } from "../../toastUtils";

interface YouTubeAlbumManagerModalProps {
  album: YouTubeAlbum;
  onClose: () => void;
  onUpdateAlbum: (updated: YouTubeAlbum) => void;
  onPlayVideo: (item: YouTubeVideoItem) => void;
  onOpenSearch: () => void;
}

export const YouTubeAlbumManagerModal: React.FC<YouTubeAlbumManagerModalProps> = ({
  album,
  onClose,
  onUpdateAlbum,
  onPlayVideo,
  onOpenSearch,
}) => {
  const [albumName, setAlbumName] = useState(album.name);
  const [linkInput, setLinkInput] = useState("");
  const [linkSyncMode, setLinkSyncMode] = useState<"mirror" | "append">("append");
  const [linkAutoSync, setLinkAutoSync] = useState(true);
  const [isLinking, setIsLinking] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [videoFilterText, setVideoFilterText] = useState("");
  const [progressTick, setProgressTick] = useState(0);
  const [cacheStatuses, setCacheStatuses] = useState<Record<string, YouTubeCacheStatusResult>>({});
  const [cachingIds, setCachingIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setAlbumName(album.name);
  }, [album.id, album.name]);

  useEffect(() => {
    const onProgress = () => setProgressTick((t) => t + 1);
    window.addEventListener(YOUTUBE_PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(YOUTUBE_PROGRESS_EVENT, onProgress);
  }, []);

  useEffect(() => {
    const ids = (album.videos || []).map((v) => v.videoId);
    if (ids.length === 0) return;
    let active = true;
    checkCachedYouTubeVideos(ids).then((map) => {
      if (active) setCacheStatuses(map);
    });
    return () => {
      active = false;
    };
  }, [album.id, album.videos]);

  const progressMap = useMemo(() => {
    void progressTick;
    return getAllYouTubeWatchProgress();
  }, [progressTick]);

  const filteredVideos = useMemo(() => {
    const byWatchAndShorts = filterYouTubeVideos(
      album.videos || [],
      Boolean(album.hideShorts),
      album.watchFilter || "all",
      progressMap,
    );
    const q = videoFilterText.trim().toLowerCase();
    if (!q) return byWatchAndShorts;
    return byWatchAndShorts.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.channelName.toLowerCase().includes(q) ||
        v.videoId.toLowerCase().includes(q),
    );
  }, [album.videos, album.hideShorts, album.watchFilter, progressMap, videoFilterText]);

  const handleSaveName = () => {
    const clean = albumName.trim();
    if (!clean || clean === album.name) return;
    onUpdateAlbum({ ...album, name: clean, lastModified: Date.now() });
    showAppToast(`Renamed album to "${clean}".`, "success");
  };

  const handleLinkOrAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkInput.trim();
    if (!trimmed) return;

    const classified = classifyYouTubeSourceUrl(trimmed);
    if (!classified) {
      showAppToast(
        "Enter a valid youtube.com or youtu.be video, playlist, or channel URL.",
        "error",
      );
      return;
    }

    setIsLinking(true);
    try {
      if (classified.type === "video") {
        const fetched = await fetchYouTubePlaylistOrChannel(classified.url);
        if (fetched.items.length === 0) {
          showAppToast("Could not resolve video details from URL.", "error");
        } else {
          const res = addManualVideosToYouTubeAlbum(album, fetched.items);
          onUpdateAlbum(res.album);
          setLinkInput("");
          showAppToast(
            res.addedCount > 0
              ? `Added "${fetched.items[0].title}" to "${album.name}".`
              : "Video was already in this album (marked pinned).",
            res.addedCount > 0 ? "success" : "info",
          );
        }
      } else {
        const existingSrc = (album.linkedSources || []).find(
          (s) => s.url.toLowerCase() === classified.url.toLowerCase(),
        );
        if (existingSrc) {
          const res = await syncSingleYouTubeSource(album, existingSrc.id);
          onUpdateAlbum(res.album);
          setLinkInput("");
          showAppToast(
            `Synced "${existingSrc.label}": +${res.stats.added} added, ${res.stats.removed} removed.`,
            "success",
          );
          return;
        }

        const newSource: YouTubeLinkedSource = {
          id: `ytsrc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          url: classified.url,
          label: classified.url,
          type: classified.type,
          syncMode: linkSyncMode,
          autoSyncOnLaunch: linkAutoSync,
        };
        const albumWithSource: YouTubeAlbum = {
          ...album,
          linkedSources: [...(album.linkedSources || []), newSource],
        };
        const res = await syncSingleYouTubeSource(albumWithSource, newSource.id);
        onUpdateAlbum(res.album);
        setLinkInput("");
        showAppToast(
          `Linked & synced "${res.album.linkedSources.find((s) => s.id === newSource.id)?.label || classified.type}" (+${res.stats.added} videos).`,
          "success",
        );
      }
    } catch (err: any) {
      showAppToast(String(err?.message || err || "Failed to link YouTube source."), "error");
    } finally {
      setIsLinking(false);
    }
  };

  const handleSyncSingle = async (sourceId: string) => {
    setSyncingSourceId(sourceId);
    try {
      const res = await syncSingleYouTubeSource(album, sourceId);
      onUpdateAlbum(res.album);
      showAppToast(
        `Sync complete: +${res.stats.added} added, ${res.stats.removed} removed (${res.stats.total} total).`,
        "success",
      );
    } catch (err: any) {
      showAppToast(String(err?.message || err || "Sync failed."), "error");
    } finally {
      setSyncingSourceId(null);
    }
  };

  const handleSyncAll = async () => {
    if ((album.linkedSources || []).length === 0) {
      showAppToast("No linked playlists or channels to sync.", "info");
      return;
    }
    setIsSyncingAll(true);
    try {
      const res = await syncAllYouTubeSources(album);
      onUpdateAlbum(res.album);
      if (res.errors.length > 0) {
        showAppToast(
          `Synced with ${res.errors.length} error(s). +${res.added} added.`,
          "error",
        );
      } else {
        showAppToast(
          `All sources synced: +${res.added} added, ${res.removed} removed.`,
          "success",
        );
      }
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleRemoveSource = (src: YouTubeLinkedSource) => {
    if (!safeConfirm(`Unlink "${src.label || src.url}"? Existing videos stay in the album unless removed manually.`)) {
      return;
    }
    onUpdateAlbum({
      ...album,
      linkedSources: (album.linkedSources || []).filter((s) => s.id !== src.id),
      videos: (album.videos || []).map((v) => ({
        ...v,
        sourceIds: (v.sourceIds || []).filter((id) => id !== src.id),
      })),
      lastModified: Date.now(),
    });
  };

  const handleTogglePin = (videoId: string) => {
    onUpdateAlbum({
      ...album,
      videos: (album.videos || []).map((v) =>
        v.videoId === videoId ? { ...v, pinned: !v.pinned } : v,
      ),
    });
  };

  const handleRemoveVideo = (videoId: string) => {
    onUpdateAlbum({
      ...album,
      videos: (album.videos || []).filter((v) => v.videoId !== videoId),
      lastModified: Date.now(),
    });
  };

  const handleToggleWatched = (item: YouTubeVideoItem) => {
    const status = getYouTubeItemWatchStatus(item, progressMap);
    const nextWatched = status !== "watched";
    updateYouTubeVideoProgress(
      item.videoId,
      nextWatched ? item.durationSec : 0,
      item.durationSec,
      nextWatched,
    );
  };

  const handleCacheLocally = async (item: YouTubeVideoItem) => {
    setCachingIds((prev) => ({ ...prev, [item.videoId]: true }));
    try {
      const settings = getYouTubeSettings();
      const res = await cacheYouTubeVideoLocally(
        item.videoId,
        settings.defaultMaxResolution,
      );
      setCacheStatuses((prev) => ({ ...prev, [item.videoId]: res }));
      showAppToast(
        `Cached "${item.title}" locally (${formatBytes(res.sizeBytes)}).`,
        "success",
      );
    } catch (err: any) {
      showAppToast(String(err?.message || err || "Failed to cache video."), "error");
    } finally {
      setCachingIds((prev) => {
        const next = { ...prev };
        delete next[item.videoId];
        return next;
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/85 flex items-center justify-center p-4 font-sans select-none"
      onClick={onClose}
    >
      <div
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 shrink-0">
              <Youtube className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1 max-w-md">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={albumName}
                  onChange={(e) => setAlbumName(e.target.value)}
                  onBlur={handleSaveName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveName();
                  }}
                  className="w-full bg-zinc-900 border border-zinc-800 focus:border-red-500 rounded-lg px-2.5 py-1 text-sm font-bold text-white focus:outline-none"
                />
              </div>
              <p className="text-[10px] text-zinc-400 font-mono mt-1">
                {album.videos.length} unique videos • {(album.linkedSources || []).length} linked playlist/channel sources
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSearch}
              className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-red-400" />
              <span>YouTube Search</span>
            </button>
            <button
              type="button"
              onClick={handleSyncAll}
              disabled={isSyncingAll || (album.linkedSources || []).length === 0}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? "animate-spin" : ""}`} />
              <span>{isSyncingAll ? "Syncing..." : "Sync All"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Link Playlist / Channel / Single Video Form */}
          <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-zinc-200 uppercase tracking-wider font-mono">
                <Link2 className="w-3.5 h-3.5 text-red-400" />
                <span>Linked Playlists, Channels & Quick-Add URL</span>
              </div>
              <span className="text-[10px] text-zinc-500 font-mono">
                Duplicate videos across playlists are automatically merged by Video ID
              </span>
            </div>

            <form onSubmit={handleLinkOrAddUrl} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="Paste playlist (?list=...), channel (/@handle/videos), or video URL..."
                className="flex-1 min-w-[260px] bg-zinc-900 border border-zinc-800 focus:border-red-500 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
              <select
                value={linkSyncMode}
                onChange={(e) => setLinkSyncMode(e.target.value as "mirror" | "append")}
                className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none cursor-pointer"
                title="Append only adds new items. Mirror matches the upstream playlist (except pinned or shared videos)."
              >
                <option value="append">Sync: Append</option>
                <option value="mirror">Sync: Mirror</option>
              </select>
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={linkAutoSync}
                  onChange={(e) => setLinkAutoSync(e.target.checked)}
                  className="accent-red-500 cursor-pointer"
                />
                <span>Auto-sync</span>
              </label>
              <button
                type="submit"
                disabled={isLinking || !linkInput.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {isLinking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Link / Add</span>
              </button>
            </form>

            {/* Linked Sources List */}
            {(album.linkedSources || []).length > 0 && (
              <div className="space-y-1.5 pt-1">
                {album.linkedSources.map((src) => (
                  <div
                    key={src.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900/90 border border-zinc-800 rounded-lg px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 text-[9px] font-mono uppercase font-bold">
                          {src.type}
                        </span>
                        <span className="font-semibold text-zinc-100 truncate" title={src.url}>
                          {src.label || src.url}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono truncate mt-0.5">
                        {src.url}
                        {src.lastSyncedAt
                          ? ` • Synced ${new Date(src.lastSyncedAt).toLocaleString()}`
                          : " • Never synced"}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={src.syncMode}
                        onChange={(e) => {
                          const mode = e.target.value as "mirror" | "append";
                          onUpdateAlbum({
                            ...album,
                            linkedSources: album.linkedSources.map((s) =>
                              s.id === src.id ? { ...s, syncMode: mode } : s,
                            ),
                          });
                        }}
                        className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        <option value="append">Append</option>
                        <option value="mirror">Mirror</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => handleSyncSingle(src.id)}
                        disabled={syncingSourceId === src.id}
                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${syncingSourceId === src.id ? "animate-spin" : ""}`}
                        />
                        <span>Sync</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveSource(src)}
                        className="p-1.5 rounded bg-zinc-800 hover:bg-red-950/60 text-zinc-400 hover:text-red-400 cursor-pointer"
                        title="Unlink playlist/channel"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Videos Collection Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={videoFilterText}
                  onChange={(e) => setVideoFilterText(e.target.value)}
                  placeholder="Filter videos in album..."
                  className="bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none w-56"
                />
              </div>

              <label className="flex items-center gap-1.5 text-xs text-zinc-300 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(album.hideShorts)}
                  onChange={(e) =>
                    onUpdateAlbum({ ...album, hideShorts: e.target.checked })
                  }
                  className="accent-red-500 cursor-pointer"
                />
                <span>Hide Shorts (≤ 60s)</span>
              </label>

              <select
                value={album.watchFilter || "all"}
                onChange={(e) =>
                  onUpdateAlbum({
                    ...album,
                    watchFilter: e.target.value as YouTubeWatchFilter,
                  })
                }
                className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 cursor-pointer focus:outline-none"
              >
                <option value="all">Watch Status: All</option>
                <option value="unwatched">Unwatched Only</option>
                <option value="in_progress">In Progress</option>
                <option value="watched">Watched Only</option>
              </select>
            </div>

            <span className="text-xs text-zinc-400 font-mono">
              Showing {filteredVideos.length} of {album.videos.length}
            </span>
          </div>

          {/* Video Items List */}
          {filteredVideos.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/30 text-center text-zinc-500 text-xs">
              No YouTube videos match your current filter. Link a playlist above or use YouTube Search to add videos.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredVideos.map((item) => {
                const status = getYouTubeItemWatchStatus(item, progressMap);
                const prog = progressMap[item.videoId];
                const cache = cacheStatuses[item.videoId];
                const isCaching = Boolean(cachingIds[item.videoId]);
                const pct =
                  prog && item.durationSec > 0
                    ? Math.min(100, Math.round((prog.positionSec / item.durationSec) * 100))
                    : status === "watched"
                      ? 100
                      : 0;

                return (
                  <div
                    key={item.videoId}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-950/80 border border-zinc-800 hover:border-zinc-700 rounded-xl p-2.5 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        onClick={() => onPlayVideo(item)}
                        className="relative w-28 h-16 rounded-lg overflow-hidden bg-black shrink-0 cursor-pointer group"
                      >
                        <img
                          src={item.thumbnailUrl || canonicalYouTubeThumbnailUrl(item.videoId)}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        {item.durationSec > 0 && (
                          <span className="absolute bottom-1 right-1 px-1 rounded bg-black/85 text-[9px] font-mono text-white">
                            {formatDuration(item.durationSec)}
                          </span>
                        )}
                        {pct > 0 && (
                          <div className="absolute bottom-0 inset-x-0 h-1 bg-zinc-800">
                            <div
                              className="h-full bg-red-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4
                            onClick={() => onPlayVideo(item)}
                            className="text-xs font-bold text-zinc-100 truncate hover:text-white cursor-pointer"
                            title={item.title}
                          >
                            {item.title}
                          </h4>
                          {isYouTubeItemShort(item) && (
                            <span className="px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 text-[9px] font-mono">
                              SHORT
                            </span>
                          )}
                          {cache?.cached && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[9px] font-mono flex items-center gap-1">
                              <HardDriveDownload className="w-2.5 h-2.5" />
                              Cached {formatBytes(cache.sizeBytes)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {item.channelName} • {item.videoId}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPlayVideo(item)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWatched(item)}
                        className={`p-1.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                          status === "watched"
                            ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-300"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                        title={
                          status === "watched"
                            ? "Marked Watched (click to mark unwatched)"
                            : "Mark as Watched"
                        }
                      >
                        {status === "watched" ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Circle className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCacheLocally(item)}
                        disabled={isCaching || Boolean(cache?.cached)}
                        className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                          cache?.cached
                            ? "bg-emerald-950/40 border-emerald-800/50 text-emerald-300 cursor-default"
                            : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300 hover:text-white"
                        }`}
                        title={
                          cache?.cached
                            ? `Cached locally (${formatBytes(cache.sizeBytes)})`
                            : "Cache Locally (MP4) for instant offline scrubbing"
                        }
                      >
                        {isCaching ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTogglePin(item.videoId)}
                        className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                          item.pinned
                            ? "bg-amber-950/50 border-amber-700/50 text-amber-300"
                            : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                        title={
                          item.pinned
                            ? "Pinned (kept even during mirror sync)"
                            : "Pin video so mirror sync won't remove it"
                        }
                      >
                        {item.pinned ? (
                          <Pin className="w-3.5 h-3.5" />
                        ) : (
                          <PinOff className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveVideo(item.videoId)}
                        className="p-1.5 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-800 text-zinc-400 hover:text-red-400 cursor-pointer"
                        title="Remove from Album"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
