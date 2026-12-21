import React, { useState } from "react";
import {
  Check,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
  Youtube,
} from "lucide-react";
import {
  Album,
  YouTubeAlbum,
  YouTubeVideoItem,
  isYouTubeAlbum,
} from "../../types";
import {
  canonicalYouTubeThumbnailUrl,
  canonicalYouTubeVideoUrl,
  classifyYouTubeSourceUrl,
} from "../../youtube/youtubeStore";
import {
  fetchYouTubePlaylistOrChannel,
  searchYouTubeVideos,
} from "../../youtube/youtubeService";
import { addManualVideosToYouTubeAlbum } from "../../youtube/youtubeSync";
import type { YouTubeSearchResult } from "../../youtube/types";
import { formatDuration } from "../../utils";
import { showAppToast } from "../../toastUtils";

interface YouTubeSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  albums: Album[];
  setAlbums: (albums: Album[]) => void;
  activeYouTubeAlbumId?: string | null;
  onPlayNow: (item: YouTubeVideoItem) => void;
}

export const YouTubeSearchModal: React.FC<YouTubeSearchModalProps> = ({
  isOpen,
  onClose,
  albums,
  setAlbums,
  activeYouTubeAlbumId,
  onPlayNow,
}) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pickerVideoId, setPickerVideoId] = useState<string | null>(null);
  const [recentlyAddedKeys, setRecentlyAddedKeys] = useState<Record<string, boolean>>({});

  if (!isOpen) return null;

  const youtubeAlbums = albums.filter(isYouTubeAlbum);
  const activeAlbum =
    youtubeAlbums.find((a) => a.id === activeYouTubeAlbumId) || youtubeAlbums[0] || null;

  const resultToVideoItem = (r: YouTubeSearchResult): YouTubeVideoItem => ({
    videoId: r.videoId,
    url: r.url || canonicalYouTubeVideoUrl(r.videoId),
    title: r.title || r.videoId,
    channelName: r.channelName || "YouTube",
    durationSec: r.durationSec || 0,
    thumbnailUrl: r.thumbnailUrl || canonicalYouTubeThumbnailUrl(r.videoId),
    addedAt: Date.now(),
    publishedAt: r.publishedAt,
    sourceIds: ["manual"],
    pinned: true,
  });

  const handleSearchSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setIsSearching(true);
    setErrorMsg(null);

    try {
      const classified = classifyYouTubeSourceUrl(trimmed);
      if (classified) {
        const fetched = await fetchYouTubePlaylistOrChannel(classified.url);
        setResults(
          fetched.items.map((it) => ({
            videoId: it.videoId,
            url: it.url,
            title: it.title,
            channelName: it.channelName,
            durationSec: it.durationSec,
            thumbnailUrl: it.thumbnailUrl,
            publishedAt: it.publishedAt,
          })),
        );
      } else {
        const found = await searchYouTubeVideos(trimmed, 15);
        setResults(found);
      }
    } catch (err: any) {
      setErrorMsg(String(err?.message || err || "YouTube search failed."));
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddToAlbum = (albumId: string, res: YouTubeSearchResult) => {
    const target = youtubeAlbums.find((a) => a.id === albumId);
    if (!target) return;

    const item = resultToVideoItem(res);
    const merged = addManualVideosToYouTubeAlbum(target, [item]);
    setAlbums(albums.map((a) => (a.id === albumId ? merged.album : a)));
    setPickerVideoId(null);

    const key = `${albumId}:${res.videoId}`;
    setRecentlyAddedKeys((prev) => ({ ...prev, [key]: true }));
    setTimeout(() => {
      setRecentlyAddedKeys((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }, 2000);

    if (merged.addedCount > 0) {
      showAppToast(`Added "${res.title}" to "${target.name}".`, "success");
    } else {
      showAppToast(`Already in "${target.name}" (marked pinned).`, "info");
    }
  };

  const handleQuickCreateYouTubeAlbumWithVideo = (res: YouTubeSearchResult) => {
    const item = resultToVideoItem(res);
    const newAlbum: YouTubeAlbum = {
      id: `album_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      name: res.channelName ? `YouTube - ${res.channelName}` : "YouTube Collection",
      kind: "youtube",
      directories: [],
      includeSubfolders: false,
      linkedSources: [],
      videos: [item],
      hideShorts: false,
      watchFilter: "all",
      createdAt: Date.now(),
      lastModified: Date.now(),
    };
    setAlbums([newAlbum, ...albums]);
    setPickerVideoId(null);
    showAppToast(`Created YouTube Album "${newAlbum.name}" with "${res.title}".`, "success");
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 flex items-center justify-center p-4 font-sans select-none"
      onClick={onClose}
    >
      <div
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-5xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 shrink-0">
              <Youtube className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider font-mono">
                YouTube Search & Quick-Add
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">
                Search YouTube or paste any YouTube video, playlist, or channel URL to play natively via yt-dlp.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input Bar */}
        <form
          onSubmit={handleSearchSubmit}
          className="px-5 py-3.5 bg-zinc-950/60 border-b border-zinc-800 flex items-center gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search YouTube keywords or paste URL (youtube.com/watch?v=... | playlist?list=...)"
              autoFocus
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-red-500 rounded-xl pl-9 pr-8 py-2 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={isSearching || !query.trim()}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            {isSearching ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Searching...</span>
              </>
            ) : (
              <>
                <Search className="w-3.5 h-3.5" />
                <span>Search</span>
              </>
            )}
          </button>
        </form>

        {/* Results Area */}
        <div className="flex-1 overflow-y-auto p-5 min-h-[320px]">
          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-red-950/40 border border-red-800/50 text-red-300 text-xs">
              {errorMsg}
            </div>
          )}

          {isSearching ? (
            <div className="flex flex-col items-center justify-center h-64 gap-3 text-zinc-400">
              <Loader2 className="w-7 h-7 text-red-400 animate-spin" />
              <span className="text-xs font-mono">Querying YouTube via yt-dlp...</span>
            </div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center text-zinc-500 gap-2">
              <Sparkles className="w-8 h-8 text-zinc-700" />
              <span className="text-xs font-semibold text-zinc-400">
                Search for videos or paste a YouTube URL above
              </span>
              <span className="text-[11px] max-w-md text-zinc-500">
                Stream directly in StitchDVR with full WebGL2 shaders, FSR upscaling, LiquidFlow, frame stepping, KinetiField audio DSP, and captions.
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {results.map((res) => {
                const alreadyInActive =
                  activeAlbum?.videos.some((v) => v.videoId === res.videoId) ?? false;
                const justAdded =
                  activeAlbum && recentlyAddedKeys[`${activeAlbum.id}:${res.videoId}`];

                return (
                  <div
                    key={res.videoId}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/uri-list", res.url);
                      e.dataTransfer.setData("text/plain", res.url);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    className="bg-zinc-950 border border-zinc-800 hover:border-zinc-700 rounded-xl overflow-hidden flex flex-col justify-between transition-all group"
                  >
                    <div>
                      <div className="relative aspect-video bg-black overflow-hidden">
                        <img
                          src={res.thumbnailUrl || canonicalYouTubeThumbnailUrl(res.videoId)}
                          alt={res.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        {res.durationSec > 0 && (
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/85 text-zinc-100 text-[10px] font-mono font-bold">
                            {formatDuration(res.durationSec)}
                          </span>
                        )}
                      </div>
                      <div className="p-3 space-y-1">
                        <h4
                          className="text-xs font-bold text-zinc-100 line-clamp-2 leading-snug"
                          title={res.title}
                        >
                          {res.title}
                        </h4>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {res.channelName || "YouTube"}
                        </p>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="px-3 pb-3 pt-1 flex flex-col gap-1.5 relative">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPlayNow(resultToVideoItem(res))}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Play Now</span>
                        </button>

                        {activeAlbum ? (
                          <button
                            type="button"
                            onClick={() => handleAddToAlbum(activeAlbum.id, res)}
                            className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors border ${
                              justAdded || alreadyInActive
                                ? "bg-blue-950/60 border-blue-700/60 text-blue-300"
                                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200"
                            }`}
                            title={`Add to "${activeAlbum.name}"`}
                          >
                            {justAdded || alreadyInActive ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Plus className="w-3 h-3" />
                            )}
                            <span className="truncate max-w-[95px]">
                              {justAdded
                                ? "Added"
                                : alreadyInActive
                                  ? "In Album"
                                  : `+ ${activeAlbum.name}`}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleQuickCreateYouTubeAlbumWithVideo(res)}
                            className="py-1.5 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>New YT Album</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setPickerVideoId((cur) => (cur === res.videoId ? null : res.videoId))
                          }
                          className="py-1.5 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-bold cursor-pointer"
                          title="Add to any YouTube Album…"
                        >
                          …
                        </button>
                      </div>

                      {pickerVideoId === res.videoId && (
                        <div className="bg-zinc-900 border border-zinc-700 rounded-lg p-1.5 space-y-1 shadow-xl z-20">
                          <div className="text-[10px] font-mono uppercase text-zinc-400 px-1.5 py-0.5">
                            Add to YouTube Album
                          </div>
                          {youtubeAlbums.map((alb) => {
                            const hasIt = alb.videos.some((v) => v.videoId === res.videoId);
                            return (
                              <button
                                key={alb.id}
                                type="button"
                                onClick={() => handleAddToAlbum(alb.id, res)}
                                className="w-full text-left px-2 py-1 rounded hover:bg-zinc-800 text-[11px] text-zinc-200 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <span className="truncate">{alb.name}</span>
                                {hasIt && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => handleQuickCreateYouTubeAlbumWithVideo(res)}
                            className="w-full text-left px-2 py-1 rounded hover:bg-red-950/50 text-[11px] text-red-300 font-semibold flex items-center gap-1 cursor-pointer border-t border-zinc-800 mt-1 pt-1.5"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Create New YouTube Album…</span>
                          </button>
                        </div>
                      )}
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
