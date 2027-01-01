import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  CheckSquare,
  Circle,
  Download,
  Eye,
  EyeOff,
  HardDriveDownload,
  Link2,
  Loader2,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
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
  YOUTUBE_SETTINGS_EVENT,
} from "../../youtube/youtubeStore";
import {
  cacheYouTubeVideoLocally,
  checkCachedYouTubeVideos,
  deleteCachedYouTubeVideo,
  deleteCachedYouTubeVideos,
  fetchYouTubePlaylistOrChannel,
  formatYouTubeResolutionLabel,
  subscribeYouTubeCacheProgress,
} from "../../youtube/youtubeService";
import {
  addManualVideosToYouTubeAlbum,
  syncAllYouTubeSources,
  syncSingleYouTubeSource,
} from "../../youtube/youtubeSync";
import type {
  YouTubeCacheProgressEvent,
  YouTubeCacheStatusResult,
  YouTubeMaxResolution,
} from "../../youtube/types";
import { formatBytes, formatDuration, safeConfirm } from "../../utils";
import { showAppToast } from "../../toastUtils";
import { refuseWhileLocked } from "../../playerLock";

interface YouTubeAlbumManagerModalProps {
  album: YouTubeAlbum;
  onClose: () => void;
  onUpdateAlbum: (updated: YouTubeAlbum) => void;
  onPlayVideo: (item: YouTubeVideoItem) => void;
  onOpenSearch: () => void;
}

interface MarqueeState {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  additive: boolean;
  baseSelected: Set<string>;
}

const formatCacheResolution = (cache?: YouTubeCacheStatusResult | null): string => {
  if (!cache?.cached) return "";
  return (
    formatYouTubeResolutionLabel(cache.resolutionLabel) ||
    formatYouTubeResolutionLabel(cache.height) ||
    formatYouTubeResolutionLabel(cache.requestedMaxRes) ||
    ""
  );
};

const isInteractiveSelectionTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      "button, a, input, select, textarea, [data-no-row-select='true']",
    ),
  );
};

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
  const [cacheProgressById, setCacheProgressById] = useState<
    Record<string, YouTubeCacheProgressEvent>
  >({});
  const [targetCacheRes, setTargetCacheRes] = useState<YouTubeMaxResolution>(
    () => getYouTubeSettings().defaultCacheResolution,
  );

  // Explorer-style multi-selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const anchorIndexRef = useRef<number | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const rowRefsMap = useRef<Record<string, HTMLDivElement | null>>({});
  const [marqueeBox, setMarqueeBox] = useState<MarqueeState | null>(null);
  const marqueeRef = useRef<MarqueeState | null>(null);

  // Bulk operation state
  const [bulkCacheQueue, setBulkCacheQueue] = useState<{
    done: number;
    total: number;
    currentTitle: string;
  } | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  useEffect(() => {
    setAlbumName(album.name);
  }, [album.id, album.name]);

  useEffect(() => {
    const onProgress = () => setProgressTick((t) => t + 1);
    const onSettings = () => {
      setTargetCacheRes(getYouTubeSettings().defaultCacheResolution);
    };
    window.addEventListener(YOUTUBE_PROGRESS_EVENT, onProgress);
    window.addEventListener(YOUTUBE_SETTINGS_EVENT, onSettings);
    return () => {
      window.removeEventListener(YOUTUBE_PROGRESS_EVENT, onProgress);
      window.removeEventListener(YOUTUBE_SETTINGS_EVENT, onSettings);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;
    void subscribeYouTubeCacheProgress((evt) => {
      if (!mounted) return;
      setCacheProgressById((prev) => ({ ...prev, [evt.videoId]: evt }));
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn();
      }
    });
    return () => {
      mounted = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const ids = (album.videos || []).map((v) => v.videoId);
    if (ids.length === 0) {
      setCacheStatuses({});
      return;
    }
    let active = true;
    checkCachedYouTubeVideos(ids).then((map) => {
      if (active) setCacheStatuses(map);
    });
    return () => {
      active = false;
    };
  }, [album.id, album.videos]);

  // Prune selection if videos are removed from album
  useEffect(() => {
    const validIds = new Set((album.videos || []).map((v) => v.videoId));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [album.videos]);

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

  const selectedFilteredItems = useMemo(
    () => (album.videos || []).filter((v) => selectedIds.has(v.videoId)),
    [album.videos, selectedIds],
  );

  const selectedCachedItems = useMemo(
    () => selectedFilteredItems.filter((v) => Boolean(cacheStatuses[v.videoId]?.cached)),
    [selectedFilteredItems, cacheStatuses],
  );

  const selectedNeedingCacheItems = useMemo(
    () =>
      selectedFilteredItems.filter((v) => {
        const c = cacheStatuses[v.videoId];
        if (!c?.cached) return true;
        return c.requestedMaxRes !== undefined && c.requestedMaxRes !== targetCacheRes;
      }),
    [selectedFilteredItems, cacheStatuses, targetCacheRes],
  );

  const allFilteredSelected =
    filteredVideos.length > 0 && filteredVideos.every((v) => selectedIds.has(v.videoId));

  // Keyboard shortcuts: Ctrl+A selects all visible videos, Escape clears selection first
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !inField) {
        if (filteredVideos.length > 0) {
          e.preventDefault();
          setSelectedIds(new Set(filteredVideos.map((v) => v.videoId)));
        }
      } else if (e.key === "Escape" && !inField && selectedIds.size > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIds(new Set());
        anchorIndexRef.current = null;
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [filteredVideos, selectedIds.size]);

  // Marquee drag selection listeners
  useEffect(() => {
    if (!marqueeBox) return;

    const updateSelectionFromMarquee = (m: MarqueeState) => {
      const minX = Math.min(m.startX, m.curX);
      const maxX = Math.max(m.startX, m.curX);
      const minY = Math.min(m.startY, m.curY);
      const maxY = Math.max(m.startY, m.curY);

      if (Math.abs(maxX - minX) < 5 && Math.abs(maxY - minY) < 5) {
        return;
      }

      const next = m.additive ? new Set(m.baseSelected) : new Set<string>();
      for (const item of filteredVideos) {
        const el = rowRefsMap.current[item.videoId];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const intersects =
          rect.right >= minX &&
          rect.left <= maxX &&
          rect.bottom >= minY &&
          rect.top <= maxY;
        if (intersects) {
          next.add(item.videoId);
        }
      }
      setSelectedIds(next);
    };

    const handleMouseMove = (e: MouseEvent) => {
      const prev = marqueeRef.current;
      if (!prev) return;
      const updated: MarqueeState = {
        ...prev,
        curX: e.clientX,
        curY: e.clientY,
      };
      marqueeRef.current = updated;
      setMarqueeBox(updated);
      updateSelectionFromMarquee(updated);
    };

    const handleMouseUp = () => {
      marqueeRef.current = null;
      setMarqueeBox(null);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [Boolean(marqueeBox), filteredVideos]);

  const handleListMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (isInteractiveSelectionTarget(e.target)) return;
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const startState: MarqueeState = {
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      additive,
      baseSelected: new Set(selectedIds),
    };
    marqueeRef.current = startState;
    setMarqueeBox(startState);
  };

  const handleRowSelectClick = useCallback(
    (e: React.MouseEvent, item: YouTubeVideoItem, idx: number, fromCheckbox = false) => {
      if (!fromCheckbox && isInteractiveSelectionTarget(e.target)) return;

      const isCtrl = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;

      setSelectedIds((prev) => {
        if (isShift && anchorIndexRef.current !== null) {
          const start = Math.min(anchorIndexRef.current, idx);
          const end = Math.max(anchorIndexRef.current, idx);
          const next = isCtrl ? new Set(prev) : new Set<string>();
          for (let i = start; i <= end; i += 1) {
            const v = filteredVideos[i];
            if (v) next.add(v.videoId);
          }
          return next;
        }
        if (isCtrl || fromCheckbox) {
          const next = new Set(prev);
          if (next.has(item.videoId)) {
            next.delete(item.videoId);
          } else {
            next.add(item.videoId);
          }
          anchorIndexRef.current = idx;
          return next;
        }
        anchorIndexRef.current = idx;
        return new Set([item.videoId]);
      });
    },
    [filteredVideos],
  );

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
      anchorIndexRef.current = null;
    } else {
      setSelectedIds(new Set(filteredVideos.map((v) => v.videoId)));
      anchorIndexRef.current = filteredVideos.length > 0 ? 0 : null;
    }
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
    anchorIndexRef.current = null;
  };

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

  const handleBulkSetWatched = (watched: boolean) => {
    if (selectedFilteredItems.length === 0) return;
    for (const item of selectedFilteredItems) {
      updateYouTubeVideoProgress(
        item.videoId,
        watched ? item.durationSec : 0,
        item.durationSec,
        watched,
      );
    }
    showAppToast(
      `Marked ${selectedFilteredItems.length} video${selectedFilteredItems.length === 1 ? "" : "s"} as ${watched ? "Watched" : "Unwatched"}.`,
      "success",
    );
  };

  const handleCacheLocally = async (item: YouTubeVideoItem, forceRedownload = false) => {
    const desiredRes = getYouTubeSettings().defaultCacheResolution;
    setTargetCacheRes(desiredRes);
    setCachingIds((prev) => ({ ...prev, [item.videoId]: true }));
    setCacheProgressById((prev) => ({
      ...prev,
      [item.videoId]: {
        videoId: item.videoId,
        phase: "starting",
        percent: 0,
        resolutionLabel: formatYouTubeResolutionLabel(desiredRes),
      },
    }));
    try {
      const res = await cacheYouTubeVideoLocally(
        item.videoId,
        desiredRes,
        forceRedownload,
      );
      setCacheStatuses((prev) => ({ ...prev, [item.videoId]: res }));
      const resLabel = formatCacheResolution(res) || formatYouTubeResolutionLabel(desiredRes);
      showAppToast(
        `Cached "${item.title}" (${resLabel}, ${formatBytes(res.sizeBytes)}).`,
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
      setCacheProgressById((prev) => {
        const next = { ...prev };
        delete next[item.videoId];
        return next;
      });
    }
  };

  const handleDeleteCacheSingle = async (item: YouTubeVideoItem) => {
    if (refuseWhileLocked("any")) return;
    try {
      const deleted = await deleteCachedYouTubeVideo(item.videoId);
      setCacheStatuses((prev) => ({
        ...prev,
        [item.videoId]: {
          videoId: item.videoId,
          cached: false,
          localPath: null,
          sizeBytes: 0,
        },
      }));
      setCacheProgressById((prev) => {
        const next = { ...prev };
        delete next[item.videoId];
        return next;
      });
      if (deleted) {
        showAppToast(`Deleted cached file for "${item.title}".`, "success");
      } else {
        showAppToast("No cached file found to delete.", "info");
      }
    } catch (err: any) {
      showAppToast(String(err?.message || err || "Failed to delete cached file."), "error");
    }
  };

  const handleBulkCacheSelected = async () => {
    if (bulkCacheQueue) return;
    const desiredRes = getYouTubeSettings().defaultCacheResolution;
    setTargetCacheRes(desiredRes);
    const toDownload = selectedFilteredItems.filter((v) => {
      const c = cacheStatuses[v.videoId];
      if (!c?.cached) return true;
      return c.requestedMaxRes !== undefined && c.requestedMaxRes !== desiredRes;
    });
    if (toDownload.length === 0) {
      showAppToast(
        `All selected videos are already cached at ${formatYouTubeResolutionLabel(desiredRes)}.`,
        "info",
      );
      return;
    }

    let okCount = 0;
    let failCount = 0;
    for (let i = 0; i < toDownload.length; i += 1) {
      const item = toDownload[i];
      setBulkCacheQueue({
        done: i,
        total: toDownload.length,
        currentTitle: item.title,
      });
      setCachingIds((prev) => ({ ...prev, [item.videoId]: true }));
      setCacheProgressById((prev) => ({
        ...prev,
        [item.videoId]: {
          videoId: item.videoId,
          phase: "starting",
          percent: 0,
          resolutionLabel: formatYouTubeResolutionLabel(desiredRes),
        },
      }));
      try {
        const existing = cacheStatuses[item.videoId];
        const force = Boolean(
          existing?.cached &&
            existing.requestedMaxRes !== undefined &&
            existing.requestedMaxRes !== desiredRes,
        );
        const res = await cacheYouTubeVideoLocally(item.videoId, desiredRes, force);
        setCacheStatuses((prev) => ({ ...prev, [item.videoId]: res }));
        okCount += 1;
      } catch {
        failCount += 1;
      } finally {
        setCachingIds((prev) => {
          const next = { ...prev };
          delete next[item.videoId];
          return next;
        });
        setCacheProgressById((prev) => {
          const next = { ...prev };
          delete next[item.videoId];
          return next;
        });
      }
    }
    setBulkCacheQueue(null);
    if (failCount > 0) {
      showAppToast(
        `Cached ${okCount} video${okCount === 1 ? "" : "s"} (${failCount} failed).`,
        "error",
      );
    } else {
      showAppToast(
        `Cached ${okCount} selected video${okCount === 1 ? "" : "s"} at ${formatYouTubeResolutionLabel(desiredRes)}.`,
        "success",
      );
    }
  };

  const handleBulkDeleteCache = async () => {
    if (refuseWhileLocked("any")) return;
    const ids = selectedCachedItems.map((v) => v.videoId);
    if (ids.length === 0) return;
    if (
      !safeConfirm(
        `Delete ${ids.length} cached MP4 file${ids.length === 1 ? "" : "s"} from disk? Videos remain in the album for streaming.`,
      )
    ) {
      return;
    }
    setIsBulkDeleting(true);
    try {
      const deletedIds = await deleteCachedYouTubeVideos(ids);
      setCacheStatuses((prev) => {
        const next = { ...prev };
        for (const id of ids) {
          next[id] = {
            videoId: id,
            cached: false,
            localPath: null,
            sizeBytes: 0,
          };
        }
        return next;
      });
      setCacheProgressById((prev) => {
        const next = { ...prev };
        for (const id of ids) delete next[id];
        return next;
      });
      showAppToast(
        `Deleted ${deletedIds.length} cached MP4 file${deletedIds.length === 1 ? "" : "s"}.`,
        "success",
      );
    } catch (err: any) {
      showAppToast(String(err?.message || err || "Failed to delete cached files."), "error");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const marqueeRectStyle = useMemo(() => {
    if (!marqueeBox) return null;
    const dx = Math.abs(marqueeBox.curX - marqueeBox.startX);
    const dy = Math.abs(marqueeBox.curY - marqueeBox.startY);
    if (dx < 5 && dy < 5) return null;
    return {
      left: Math.min(marqueeBox.startX, marqueeBox.curX),
      top: Math.min(marqueeBox.startY, marqueeBox.curY),
      width: dx,
      height: dy,
    };
  }, [marqueeBox]);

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
                {album.videos.length} unique videos • {(album.linkedSources || []).length} linked playlist/channel sources • Cache target: {formatYouTubeResolutionLabel(targetCacheRes)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer select-none"
              title="When checked, stitch videos into one continuous timeline. Uncheck to browse and play videos separately in List or Folder view."
            >
              <input
                type="checkbox"
                checked={album.stitch !== undefined ? album.stitch : true}
                onChange={(e) => onUpdateAlbum({ ...album, stitch: e.target.checked })}
                className="rounded border-zinc-700 bg-zinc-950 w-3.5 h-3.5 cursor-pointer accent-amber-500"
              />
              <span>Stitch</span>
            </label>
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
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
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

              <label
                className="flex items-center gap-1.5 text-xs text-zinc-300 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5"
                title="Number of thumbnails shown along this album's Detailed View scrub bar (default: 12)"
              >
                <span className="text-[11px] font-mono text-zinc-400">Thumbnails:</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={
                    typeof album.scrubThumbCount === "number" && Number.isFinite(album.scrubThumbCount) && album.scrubThumbCount >= 1
                      ? Math.floor(album.scrubThumbCount)
                      : 12
                  }
                  onChange={(e) => {
                    const parsed = Math.floor(Number(e.target.value));
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      onUpdateAlbum({ ...album, scrubThumbCount: parsed });
                    }
                  }}
                  className="w-12 bg-transparent text-xs font-mono font-bold text-blue-400 text-right focus:outline-none"
                />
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

            <div className="flex items-center gap-2">
              {filteredVideos.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-medium text-zinc-300 flex items-center gap-1.5 cursor-pointer"
                  title="Select or deselect all shown videos (Ctrl+Click, Shift+Click, or drag a box to multi-select)"
                >
                  {allFilteredSelected ? (
                    <CheckSquare className="w-3.5 h-3.5 text-blue-400" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-zinc-500" />
                  )}
                  <span>{allFilteredSelected ? "Deselect All" : "Select All"}</span>
                </button>
              )}
              <span className="text-xs text-zinc-400 font-mono">
                Showing {filteredVideos.length} of {album.videos.length}
              </span>
            </div>
          </div>

          {/* Bulk Selection Toolbar */}
          {(selectedIds.size > 0 || bulkCacheQueue) && (
            <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-blue-950/95 border border-blue-700/60 rounded-xl px-3.5 py-2.5 shadow-lg backdrop-blur-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-bold text-blue-100 font-mono">
                  {bulkCacheQueue
                    ? `Caching ${Math.min(bulkCacheQueue.done + 1, bulkCacheQueue.total)} / ${bulkCacheQueue.total}…`
                    : `${selectedIds.size} selected`}
                </span>
                {bulkCacheQueue ? (
                  <span className="text-[11px] text-blue-300 truncate max-w-[260px]">
                    {bulkCacheQueue.currentTitle}
                  </span>
                ) : (
                  <span className="hidden md:inline text-[10px] text-blue-300/80 font-mono">
                    Click • Ctrl+Click • Shift+Click • Drag box
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleBulkCacheSelected()}
                  disabled={Boolean(bulkCacheQueue) || selectedNeedingCacheItems.length === 0}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  title={`Cache selected videos at ${formatYouTubeResolutionLabel(targetCacheRes)}`}
                >
                  {bulkCacheQueue ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Cache Selected ({selectedNeedingCacheItems.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleBulkDeleteCache()}
                  disabled={isBulkDeleting || selectedCachedItems.length === 0}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-red-950/80 border border-red-800/50 disabled:opacity-45 text-red-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  title="Delete cached MP4 files for selected videos"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Cache ({selectedCachedItems.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleBulkSetWatched(true)}
                  disabled={selectedFilteredItems.length === 0}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-45 text-zinc-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Mark Watched</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleBulkSetWatched(false)}
                  disabled={selectedFilteredItems.length === 0}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-45 text-zinc-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Mark Unwatched</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="px-2 py-1.5 rounded-lg bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-medium cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Video Items List */}
          {filteredVideos.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/30 text-center text-zinc-500 text-xs">
              No YouTube videos match your current filter. Link a playlist above or use YouTube Search to add videos.
            </div>
          ) : (
            <div
              ref={listContainerRef}
              onMouseDown={handleListMouseDown}
              className="space-y-2 pb-2"
            >
              {filteredVideos.map((item, idx) => {
                const status = getYouTubeItemWatchStatus(item, progressMap);
                const prog = progressMap[item.videoId];
                const cache = cacheStatuses[item.videoId];
                const isCaching = Boolean(cachingIds[item.videoId]);
                const liveCache = cacheProgressById[item.videoId];
                const isSelected = selectedIds.has(item.videoId);
                const cachedRes = formatCacheResolution(cache);
                const targetResLabel = formatYouTubeResolutionLabel(targetCacheRes);
                const needsResUpgrade = Boolean(
                  cache?.cached &&
                    cache.requestedMaxRes !== undefined &&
                    cache.requestedMaxRes !== targetCacheRes,
                );
                const pct =
                  prog && item.durationSec > 0
                    ? Math.min(100, Math.round((prog.positionSec / item.durationSec) * 100))
                    : status === "watched"
                      ? 100
                      : 0;
                const dlPct = Math.max(0, Math.min(100, Math.round(liveCache?.percent || 0)));

                return (
                  <div
                    key={item.videoId}
                    ref={(el) => {
                      rowRefsMap.current[item.videoId] = el;
                    }}
                    onClick={(e) => handleRowSelectClick(e, item, idx, false)}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl p-2.5 border transition-colors ${
                      isSelected
                        ? "bg-blue-950/40 border-blue-500/80 ring-1 ring-blue-500/30"
                        : "bg-zinc-950/80 border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {/* Multi-select checkbox */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRowSelectClick(e, item, idx, true);
                        }}
                        className="p-0.5 text-zinc-500 hover:text-blue-400 shrink-0 cursor-pointer"
                        title={isSelected ? "Deselect video" : "Select video"}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-blue-400" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>

                      <div
                        data-no-row-select="true"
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
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4
                            data-no-row-select="true"
                            onClick={() => onPlayVideo(item)}
                            className="text-xs font-bold text-zinc-100 truncate hover:text-white cursor-pointer"
                            title={item.title}
                          >
                            {item.title}
                          </h4>
                          {isYouTubeItemShort(item) && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[9px] font-mono">
                              SHORT
                            </span>
                          )}
                          {status === "watched" && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/40 text-emerald-300 text-[9px] font-mono">
                              WATCHED
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {item.channelName} • {item.videoId}
                        </p>

                        {/* Cached locally badge with resolution underneath */}
                        {cache?.cached && !isCaching && (
                          <div className="mt-1 inline-flex flex-col items-start px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 leading-tight">
                            <span className="text-[9.5px] font-mono font-semibold flex items-center gap-1">
                              <HardDriveDownload className="w-2.5 h-2.5" />
                              Cached locally
                            </span>
                            <span className="text-[8.5px] font-mono text-emerald-200/80">
                              {cachedRes ? `${cachedRes} • ` : ""}
                              {formatBytes(cache.sizeBytes)}
                              {needsResUpgrade ? ` (target: ${targetResLabel})` : ""}
                            </span>
                          </div>
                        )}

                        {/* Live cache download progress bar */}
                        {isCaching && (
                          <div className="mt-1.5 max-w-sm space-y-1">
                            <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                              <div
                                className="h-full bg-blue-500 transition-all duration-150"
                                style={{ width: `${dlPct}%` }}
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-blue-300">
                              <span className="font-bold">
                                {liveCache?.phase === "merging"
                                  ? "Merging MP4…"
                                  : liveCache?.phase === "starting"
                                    ? "Starting…"
                                    : `${dlPct}%`}
                              </span>
                              {liveCache?.speedText && <span>{liveCache.speedText}</span>}
                              {liveCache?.etaText && (
                                <span className="text-zinc-400">ETA {liveCache.etaText}</span>
                              )}
                            </div>
                          </div>
                        )}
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
                        onClick={() => void handleCacheLocally(item, needsResUpgrade)}
                        disabled={isCaching || (Boolean(cache?.cached) && !needsResUpgrade)}
                        className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                          cache?.cached && !needsResUpgrade
                            ? "bg-emerald-950/40 border-emerald-800/50 text-emerald-300 cursor-default"
                            : needsResUpgrade
                              ? "bg-amber-950/50 hover:bg-amber-900/60 border-amber-700/60 text-amber-300"
                              : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300 hover:text-white"
                        }`}
                        title={
                          isCaching
                            ? `Downloading at ${targetResLabel}…`
                            : needsResUpgrade
                              ? `Re-download cached file at ${targetResLabel} (currently ${cachedRes || "different resolution"})`
                              : cache?.cached
                                ? `Cached locally (${cachedRes ? `${cachedRes}, ` : ""}${formatBytes(cache.sizeBytes)})`
                                : `Cache Locally (${targetResLabel} MP4) for instant offline scrubbing`
                        }
                      >
                        {isCaching ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {cache?.cached && !isCaching && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCacheSingle(item)}
                          className="p-1.5 rounded-lg bg-zinc-900 hover:bg-red-950/70 border border-zinc-800 hover:border-red-700/50 text-zinc-400 hover:text-red-300 cursor-pointer transition-colors"
                          title="Delete cached MP4 file from disk (keeps video in album)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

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
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Marquee rubber-band drag selection overlay */}
      {marqueeRectStyle && (
        <div
          className="fixed z-[160] pointer-events-none border border-blue-400/90 bg-blue-500/20 rounded-sm"
          style={marqueeRectStyle}
        />
      )}
    </div>
  );
};

