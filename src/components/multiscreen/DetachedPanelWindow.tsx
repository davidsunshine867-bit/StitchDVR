import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  Bookmark,
  Clapperboard,
  Clock,
  ExternalLink,
  Flag,
  LayoutGrid,
  Library,
  List,
  MapPin,
  Monitor,
  Pause,
  Pin,
  PinOff,
  Play,
  PlaySquare,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  Star,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import { isTauriDesktop } from "../../platformFs";
import {
  createMultiScreenChannel,
  listAvailableMonitors,
  nativeCloseDetachedPanel,
  nativeMovePanelToMonitor,
  nativeSetDetachedPanelGeometry,
  postMultiScreenMessage,
} from "../../multiscreen/multiScreenStore";
import {
  DOCKABLE_PANEL_MAP,
  DockablePanelId,
  MonitorInfo,
  MonitorSnapPreset,
  MultiScreenAction,
  MultiScreenMessage,
  MultiScreenSyncSnapshot,
  SyncedMediaSummary,
} from "../../multiscreen/multiScreenTypes";
import { formatBytes, formatDuration } from "../../utils";

function resolvePlayableUrl(path?: string): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("asset:") || path.startsWith("blob:")) {
    return path;
  }
  if (isTauriDesktop()) {
    const clean = path.replace(/\\/g, "/");
    return `https://asset.localhost/${encodeURIComponent(clean)}`;
  }
  return null;
}

const DetachedMediaPlayerBody: React.FC<{
  media: SyncedMediaSummary | null;
  items: SyncedMediaSummary[];
  title: string;
  isMapPlayer?: boolean;
  volume: number;
  muted: boolean;
  onAction: (action: MultiScreenAction) => void;
}> = ({ media, items, title, isMapPlayer = false, volume, muted, onAction }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [localPlaying, setLocalPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const rawPath = media?.absolutePath;
    if (!rawPath) {
      setSrcUrl(null);
      return;
    }
    if (!isTauriDesktop()) {
      setSrcUrl(resolvePlayableUrl(rawPath));
      return;
    }
    void import("@tauri-apps/api/core")
      .then(({ convertFileSrc }) => {
        if (!cancelled) setSrcUrl(convertFileSrc(rawPath));
      })
      .catch(() => {
        if (!cancelled) setSrcUrl(resolvePlayableUrl(rawPath));
      });
    return () => {
      cancelled = true;
    };
  }, [media?.absolutePath]);

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.volume = Math.max(0, Math.min(1, volume));
    videoRef.current.muted = muted;
  }, [volume, muted, srcUrl]);

  const activeIndex = media ? items.findIndex((i) => i.id === media.id) : -1;

  const jumpOffset = (delta: number) => {
    if (items.length === 0) return;
    const nextIdx = activeIndex >= 0
      ? (activeIndex + delta + items.length) % items.length
      : 0;
    const next = items[nextIdx];
    if (!next) return;
    onAction(
      isMapPlayer
        ? { type: "PLAY_MAP_ITEM", videoId: next.id, offsetSec: 0 }
        : { type: "PLAY_VIDEO", videoId: next.id, offsetSec: 0 },
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-black">
      <div className="flex-1 min-h-0 relative flex items-center justify-center bg-black overflow-hidden">
        {media && srcUrl ? (
          media.isPhoto ? (
            <img
              src={srcUrl}
              alt={media.name}
              className="max-w-full max-h-full object-contain select-none"
            />
          ) : (
            <video
              ref={videoRef}
              key={srcUrl}
              src={srcUrl}
              controls={false}
              autoPlay
              playsInline
              onPlay={() => setLocalPlaying(true)}
              onPause={() => setLocalPlaying(false)}
              onTimeUpdate={(e) => setCurrentTime((e.target as HTMLVideoElement).currentTime || 0)}
              onLoadedMetadata={(e) => setDuration((e.target as HTMLVideoElement).duration || media.duration || 0)}
              onEnded={() => jumpOffset(1)}
              className="max-w-full max-h-full object-contain"
            />
          )
        ) : (
          <div className="text-center px-6 max-w-md space-y-2">
            <div className="text-sm font-semibold text-zinc-200">{title}</div>
            <div className="text-xs text-zinc-400">
              {media
                ? `Synced: ${media.name}`
                : isMapPlayer
                  ? "Select any pin or click Play in Map View to stream stitched items here."
                  : "Load an album or click a clip in the Main window to start playback here."}
            </div>
            <button
              type="button"
              onClick={() => onAction({ type: "FOCUS_MAIN" })}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs text-zinc-200 cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Focus Main Window</span>
            </button>
          </div>
        )}

        {media && (
          <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none">
            <div className="bg-black/70 backdrop-blur-sm border border-zinc-700/70 rounded-lg px-2.5 py-1.5 max-w-[70%]">
              <div className="text-xs font-semibold text-white truncate">{media.name}</div>
              <div className="text-[10px] font-mono text-zinc-300 flex items-center gap-2 flex-wrap">
                {media.startTime > 0 && <span>{new Date(media.startTime).toLocaleString()}</span>}
                {media.locationName && <span className="text-emerald-300">{media.locationName}</span>}
                {activeIndex >= 0 && (
                  <span className="text-sky-300">
                    {activeIndex + 1} / {items.length}
                  </span>
                )}
              </div>
            </div>
            {media.gps && (
              <button
                type="button"
                onClick={() =>
                  onAction({ type: "OPEN_IN_MAP", videoId: media.id, lat: media.gps!.lat, lng: media.gps!.lng })
                }
                className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-500/50 text-emerald-200 text-[11px] font-medium cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Show on Map</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Transport Bar */}
      <div className="shrink-0 bg-zinc-950 border-t border-zinc-800 px-3 py-2 flex flex-col gap-1.5">
        {media && !media.isPhoto && (
          <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
            <span className="w-10 text-right tabular-nums">{formatDuration(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(1, duration || media.duration || 1)}
              step={0.1}
              value={Math.min(currentTime, Math.max(1, duration || media.duration || 1))}
              onChange={(e) => {
                const t = Number(e.target.value);
                setCurrentTime(t);
                if (videoRef.current) videoRef.current.currentTime = t;
              }}
              className="flex-1 accent-sky-500 cursor-pointer h-1.5"
            />
            <span className="w-10 tabular-nums">{formatDuration(duration || media.duration || 0)}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => jumpOffset(-1)}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
              title="Previous"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                if (v.paused) void v.play();
                else v.pause();
              }}
              className="p-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              title="Play / Pause"
            >
              {localPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => jumpOffset(1)}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
              title="Next"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onAction({ type: "SET_VOLUME", volume, muted: !muted })}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
              title={muted ? "Unmute (synced)" : "Mute (synced)"}
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-amber-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) =>
                onAction({ type: "SET_VOLUME", volume: Number(e.target.value), muted: false })
              }
              className="w-20 accent-sky-500 cursor-pointer h-1"
              title="Volume synced across Player, Map & detached windows"
            />
          </div>
        </div>
      </div>

      {/* Stitch strip for Map Player */}
      {items.length > 1 && (
        <div className="shrink-0 h-16 bg-zinc-950/95 border-t border-zinc-800/80 px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto">
          {items.slice(0, 80).map((it, idx) => {
            const active = media?.id === it.id;
            return (
              <button
                key={`${it.id}-${idx}`}
                type="button"
                onClick={() =>
                  onAction(
                    isMapPlayer
                      ? { type: "PLAY_MAP_ITEM", videoId: it.id, offsetSec: 0 }
                      : { type: "PLAY_VIDEO", videoId: it.id, offsetSec: 0 },
                  )
                }
                className={`shrink-0 px-2 py-1 rounded-md border text-[10px] font-mono cursor-pointer transition-colors max-w-[140px] ${
                  active
                    ? "bg-sky-600/30 border-sky-400 text-white"
                    : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
                }`}
                title={it.name}
              >
                <div className="truncate font-semibold">{it.name}</div>
                <div className="text-[9px] text-zinc-400">{it.isPhoto ? "Photo" : formatDuration(it.duration)}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const DetachedPanelContent: React.FC<{
  panelId: DockablePanelId;
  snapshot: MultiScreenSyncSnapshot | null;
  onAction: (action: MultiScreenAction) => void;
}> = ({ panelId, snapshot, onAction }) => {
  const [search, setSearch] = useState("");
  const meta = DOCKABLE_PANEL_MAP[panelId];

  const q = search.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    const list = snapshot?.itemsSample || [];
    if (!q) return list;
    return list.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.locationName || "").toLowerCase().includes(q) ||
        (it.cameraModel || "").toLowerCase().includes(q),
    );
  }, [snapshot?.itemsSample, q]);

  const filteredPins = useMemo(() => {
    const pins = snapshot?.mapPins || [];
    if (!q) return pins;
    return pins.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.locationLabel || "").toLowerCase().includes(q),
    );
  }, [snapshot?.mapPins, q]);

  const filteredAlbums = useMemo(() => {
    const list = snapshot?.albums || [];
    if (!q) return list;
    return list.filter((a) => a.name.toLowerCase().includes(q));
  }, [snapshot?.albums, q]);

  if (!snapshot) {
    return (
      <div className="flex-1 flex items-center justify-center bg-zinc-950 text-zinc-400 text-xs">
        Connecting to main StitchDVR window…
      </div>
    );
  }

  if (panelId === "player") {
    return (
      <DetachedMediaPlayerBody
        media={snapshot.currentVideo}
        items={snapshot.itemsSample}
        title="Main Player (Synced)"
        volume={snapshot.volume}
        muted={snapshot.muted}
        onAction={onAction}
      />
    );
  }

  if (panelId === "map-player") {
    const mpMedia =
      snapshot.mapPlayerItems[snapshot.mapPlayerActiveIndex] ||
      snapshot.mapPlayerItems[0] ||
      snapshot.currentVideo;
    return (
      <DetachedMediaPlayerBody
        media={mpMedia}
        items={snapshot.mapPlayerItems.length > 0 ? snapshot.mapPlayerItems : snapshot.itemsSample}
        title={snapshot.mapPlayerTitle || "Map Player"}
        isMapPlayer
        volume={snapshot.volume}
        muted={snapshot.muted}
        onAction={onAction}
      />
    );
  }

  if (panelId === "map") {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-zinc-950">
        <div className="shrink-0 p-2.5 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${snapshot.mapPins.length} GPS pins or locations…`}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500/60"
            />
          </div>
          <button
            type="button"
            onClick={() => onAction({ type: "UNDOCK_PANEL", panelId: "map-player" })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-600/25 hover:bg-teal-600/40 border border-teal-500/50 text-teal-200 text-xs font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Undock Map Player</span>
          </button>
          <button
            type="button"
            onClick={() => onAction({ type: "REDOCK_PANEL", panelId: "map", focusInMain: true })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5 text-emerald-400" />
            <span>Open Interactive Map in Main</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3">
          {filteredPins.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-zinc-500 text-center px-4">
              No GPS pins synced yet for this filter. Open Map or load an album with GPS metadata in the Main window.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {filteredPins.slice(0, 240).map((pin) => (
                <div
                  key={pin.id}
                  className="rounded-xl bg-zinc-900/70 border border-zinc-800 hover:border-emerald-500/50 p-2.5 flex flex-col gap-1.5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{pin.name}</div>
                      <div className="text-[10.5px] text-emerald-300 truncate">
                        {pin.locationLabel || `${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)}`}
                      </div>
                    </div>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 shrink-0">
                      {pin.isCalculated ? "CALC" : "GPS"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-zinc-500">
                    <span>{pin.startTime > 0 ? new Date(pin.startTime).toLocaleDateString() : ""}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onAction({ type: "PLAY_VIDEO", videoId: pin.id, offsetSec: 0 })}
                        className="px-2 py-0.5 rounded bg-sky-600/80 hover:bg-sky-500 text-white cursor-pointer"
                      >
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onAction({ type: "OPEN_IN_MAP", videoId: pin.id, lat: pin.lat, lng: pin.lng })
                        }
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                      >
                        Focus
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (panelId === "albums") {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-zinc-950">
        <div className="shrink-0 p-2.5 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter albums…"
            className="flex-1 bg-transparent text-xs text-white placeholder-zinc-500 focus:outline-none"
          />
          <span className="text-[10px] font-mono text-zinc-400">{filteredAlbums.length} albums</span>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 content-start">
          {filteredAlbums.map((alb) => {
            const active = snapshot.activeAlbumId === alb.id;
            return (
              <button
                key={alb.id}
                type="button"
                onClick={() => onAction({ type: "SELECT_ALBUM", albumId: alb.id })}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  active
                    ? "bg-indigo-950/35 border-indigo-500/70"
                    : "bg-zinc-900/65 hover:bg-zinc-900 border-zinc-800 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">{alb.name}</span>
                  {alb.isMapCollection && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 shrink-0">
                      MAP
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] font-mono text-zinc-400 mt-1 flex items-center gap-2 flex-wrap">
                  <span>{alb.itemCount.toLocaleString()} items</span>
                  <span>•</span>
                  <span>{formatBytes(alb.totalBytes)}</span>
                  {alb.totalDurationSec > 0 && (
                    <>
                      <span>•</span>
                      <span>{formatDuration(alb.totalDurationSec)}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (panelId === "list" || panelId === "thumbnails") {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-zinc-950">
        <div className="shrink-0 p-2.5 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${snapshot.activeAlbumName || "media"}…`}
            className="flex-1 bg-transparent text-xs text-white placeholder-zinc-500 focus:outline-none"
          />
          <span className="text-[10px] font-mono text-zinc-400">
            {filteredItems.length.toLocaleString()} / {snapshot.totalActiveItems.toLocaleString()}
          </span>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
          {panelId === "thumbnails" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {filteredItems.slice(0, 200).map((it) => {
                const active = snapshot.currentVideo?.id === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => onAction({ type: "PLAY_VIDEO", videoId: it.id, offsetSec: 0 })}
                    className={`text-left rounded-xl border p-2.5 cursor-pointer transition-colors ${
                      active
                        ? "bg-violet-950/40 border-violet-400/70"
                        : "bg-zinc-900/70 hover:bg-zinc-900 border-zinc-800"
                    }`}
                  >
                    <div className="h-16 rounded-lg bg-zinc-950 border border-zinc-800/80 flex items-center justify-center mb-1.5 text-[10px] font-mono text-zinc-500">
                      {it.isPhoto ? "PHOTO" : formatDuration(it.duration)}
                    </div>
                    <div className="text-[11px] font-semibold text-white truncate">{it.name}</div>
                    <div className="text-[9.5px] text-zinc-400 truncate">
                      {it.locationName || (it.startTime > 0 ? new Date(it.startTime).toLocaleDateString() : "")}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="sticky top-0 bg-zinc-900 text-zinc-400 font-mono text-[10px] uppercase">
                <tr>
                  <th className="py-1.5 px-2">Name</th>
                  <th className="py-1.5 px-2">Date</th>
                  <th className="py-1.5 px-2">Duration</th>
                  <th className="py-1.5 px-2">Location</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.slice(0, 300).map((it) => {
                  const active = snapshot.currentVideo?.id === it.id;
                  return (
                    <tr
                      key={it.id}
                      onClick={() => onAction({ type: "PLAY_VIDEO", videoId: it.id, offsetSec: 0 })}
                      className={`border-b border-zinc-800/60 cursor-pointer transition-colors ${
                        active ? "bg-blue-950/45 text-white" : "hover:bg-zinc-900 text-zinc-200"
                      }`}
                    >
                      <td className="py-1.5 px-2 font-medium max-w-[240px] truncate">{it.name}</td>
                      <td className="py-1.5 px-2 font-mono text-zinc-400 whitespace-nowrap">
                        {it.startTime > 0 ? new Date(it.startTime).toLocaleString() : "—"}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-zinc-400 whitespace-nowrap">
                        {it.isPhoto ? "Photo" : formatDuration(it.duration)}
                      </td>
                      <td className="py-1.5 px-2 text-emerald-300 truncate max-w-[160px]">
                        {it.locationName || (it.gps ? `${it.gps.lat.toFixed(2)}, ${it.gps.lng.toFixed(2)}` : "—")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  if (panelId === "sessions" || panelId === "favorites") {
    const list = (snapshot.sessions || []).filter((s) =>
      panelId === "favorites" ? s.isFavorite : true,
    );
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 bg-zinc-950">
        {list.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500 text-center px-6">
            {panelId === "favorites"
              ? "No favorite sessions yet. Star any session in the Sessions panel to pin it here."
              : "Load an album in the Main window to view synced sessions here."}
          </div>
        ) : (
          list.map((s) => (
            <div
              key={s.id}
              className="rounded-xl bg-zinc-900/70 border border-zinc-800 hover:border-amber-500/50 p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{s.label}</div>
                <div className="text-[10.5px] font-mono text-zinc-400">
                  {new Date(s.startTime).toLocaleDateString()} • {s.itemCount} items
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onAction({ type: "TOGGLE_FAVORITE_SESSION", sessionId: s.id })}
                  className={`p-1.5 rounded-lg border cursor-pointer ${
                    s.isFavorite
                      ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-amber-300"
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${s.isFavorite ? "fill-current" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAction({ type: "JUMP_TO_SESSION", startTime: s.startTime, endTime: s.endTime })
                  }
                  className="px-2.5 py-1 rounded-lg bg-amber-600/80 hover:bg-amber-500 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Open
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  if (panelId === "flags") {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 bg-zinc-950">
        {snapshot.flags.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500">
            No flags or bookmarks saved yet.
          </div>
        ) : (
          snapshot.flags.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() =>
                onAction({
                  type: "JUMP_TO_FLAG",
                  flagId: f.id,
                  timestamp: f.timestamp,
                  videoId: f.videoId,
                })
              }
              className="w-full text-left rounded-xl bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 hover:border-emerald-500/50 p-3 flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{f.label}</div>
                <div className="text-[10.5px] font-mono text-zinc-400 truncate">
                  {f.videoName || new Date(f.timestamp).toLocaleString()}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono shrink-0">
                Jump
              </span>
            </button>
          ))
        )}
      </div>
    );
  }

  if (panelId === "bookmarks") {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 bg-zinc-950">
        {snapshot.bookmarks.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500">
            No bookmarks saved yet.
          </div>
        ) : (
          snapshot.bookmarks.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onAction({ type: "OPEN_BOOKMARK", bookmarkId: b.id })}
              className="w-full text-left rounded-xl bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 hover:border-cyan-500/50 p-3 flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{b.name}</div>
                <div className="text-[10px] font-mono text-zinc-400 truncate">{b.path}</div>
              </div>
              <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-mono uppercase shrink-0">
                {b.kind}
              </span>
            </button>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-zinc-950">
      <div
        className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${meta.accentClass}`}
      >
        {panelId === "remix" ? <Wand2 className="w-6 h-6" /> : <Settings className="w-6 h-6" />}
      </div>
      <div className="text-sm font-bold text-white">{meta.label}</div>
      <p className="text-xs text-zinc-400 max-w-sm">
        Synced with <strong className="text-zinc-200">{snapshot.activeAlbumName || "StitchDVR"}</strong>. Open directly in the main workspace or manage all screens in the Layout Manager.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onAction({ type: "REDOCK_PANEL", panelId, focusInMain: true })}
          className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
        >
          Open in Main Window
        </button>
        <button
          type="button"
          onClick={() => onAction({ type: "OPEN_LAYOUT_MANAGER" })}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
        >
          Layout Manager
        </button>
      </div>
    </div>
  );
};

// ===== Standalone Tauri OS Window Host (mounted by main.tsx for ?detachedPanel=...) =====

const getPanelHeaderIcon = (id: DockablePanelId) => {
  switch (id) {
    case "player":
      return Clapperboard;
    case "map":
      return MapPin;
    case "map-player":
      return PlaySquare;
    case "list":
      return List;
    case "albums":
      return Library;
    case "thumbnails":
      return LayoutGrid;
    case "sessions":
      return Clock;
    case "favorites":
      return Star;
    case "flags":
      return Flag;
    case "bookmarks":
      return Bookmark;
    case "remix":
      return Wand2;
    case "settings":
      return Settings;
  }
};

export const DetachedPanelStandaloneWindow: React.FC<{ panelId: DockablePanelId }> = ({
  panelId,
}) => {
  const meta = DOCKABLE_PANEL_MAP[panelId];
  const Icon = getPanelHeaderIcon(panelId);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [snapshot, setSnapshot] = useState<MultiScreenSyncSnapshot | null>(null);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);

  const sendAction = useCallback((action: MultiScreenAction) => {
    postMultiScreenMessage(channelRef.current, { kind: "ACTION", action });
  }, []);

  useEffect(() => {
    document.title = `${meta.label} — StitchDVR`;
    void listAvailableMonitors().then(setMonitors);

    const ch = createMultiScreenChannel();
    channelRef.current = ch;
    if (ch) {
      ch.onmessage = (ev: MessageEvent<MultiScreenMessage>) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.kind === "SYNC_STATE") {
          setSnapshot(msg.payload);
        }
      };
      postMultiScreenMessage(ch, { kind: "REQUEST_SYNC", fromPanelId: panelId });
    }

    const handleBeforeUnload = () => {
      postMultiScreenMessage(ch, { kind: "ACTION", action: { type: "PANEL_CLOSED", panelId } });
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      ch?.close();
      channelRef.current = null;
    };
  }, [panelId, meta.label]);

  const handleToggleAot = async () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    await nativeSetDetachedPanelGeometry(panelId, { alwaysOnTop: next });
  };

  const handleSnap = async (monitorIdx: number, preset: MonitorSnapPreset) => {
    await nativeMovePanelToMonitor(panelId, monitorIdx, preset);
  };

  const handleRedock = async () => {
    sendAction({ type: "REDOCK_PANEL", panelId, focusInMain: true });
    await nativeCloseDetachedPanel(panelId);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-black text-white overflow-hidden">
      {/* Slim Native Window Dock Header */}
      <div className="h-9 shrink-0 px-2.5 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: meta.accentHex }}
          />
          <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: meta.accentHex }} />
          <span className="text-xs font-bold text-white truncate">{meta.label}</span>
          <span
            className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
              snapshot
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : "bg-amber-500/15 border-amber-500/40 text-amber-300"
            }`}
          >
            {snapshot ? "Synced" : "Connecting"}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {monitors.length > 0 && (
            <div className="hidden sm:flex items-center gap-0.5 mr-1">
              {monitors.map((m) => (
                <button
                  key={m.index}
                  type="button"
                  onClick={() => void handleSnap(m.index, "fill")}
                  className="px-1.5 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-mono text-zinc-300 cursor-pointer"
                  title={`Maximize on Display ${m.index + 1}`}
                >
                  D{m.index + 1}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleToggleAot()}
            className={`p-1 rounded border cursor-pointer transition-colors ${
              alwaysOnTop
                ? "bg-amber-500/25 border-amber-500/50 text-amber-300"
                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
            }`}
            title={alwaysOnTop ? "Pinned Always on Top" : "Pin Always on Top"}
          >
            {alwaysOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => void handleRedock()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-sky-600 text-zinc-200 hover:text-white text-[10.5px] font-semibold cursor-pointer transition-colors"
            title="Redock into Main StitchDVR window"
          >
            <ArrowDownLeft className="w-3 h-3" />
            <span>Redock</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRedock()}
            className="p-1 rounded text-zinc-400 hover:text-red-300 hover:bg-red-950/60 cursor-pointer"
            title="Close detached window"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <DetachedPanelContent panelId={panelId} snapshot={snapshot} onAction={sendAction} />
    </div>
  );
};
