import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { formatDuration } from "../utils";
import { usePlayerAudioSync } from "../utils/playerAudioSync";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { usePlayerLocked } from "../playerLock";
import { MediaMirrorCanvas } from "./MediaMirrorCanvas";
import {
  getMapPreviewVideo,
  placeMapPreviewVideo,
  stopMapPreview,
  unblockMapPreviewAudio,
  useMapPreview,
  type PreviewPlayer,
  type PreviewPlayers,
} from "./mapPreviewPlayback";
import { useIsWindowFullscreen } from "../fullscreenState";
import { saveMapExpandSettings, useMapExpandSettings } from "./mapExpandSettings";

/** Play, seek and sound for a mirrored picture, which has no controls of its own. */
const MirrorControls: React.FC = () => {
  const audio = usePlayerAudioSync();
  const { audioBlocked } = useMapPreview();
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => refresh((n) => n + 1), 200);
    return () => window.clearInterval(id);
  }, []);
  const video = getMapPreviewVideo();
  if (!video) return null;
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const isMuted = audio.muted || audioBlocked;
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 bg-black/80 text-[11px] font-mono text-zinc-100">
      <button
        type="button"
        onClick={() => (video.paused ? void video.play().catch(() => undefined) : video.pause())}
        className="p-1 hover:text-sky-300 cursor-pointer"
        title={video.paused ? "Play" : "Pause"}
      >
        {video.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
      </button>
      <span className="tabular-nums">{formatDuration(video.currentTime)}</span>
      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.05}
        value={video.currentTime}
        onChange={(e) => {
          video.currentTime = Number(e.target.value);
        }}
        className="flex-1 min-w-0 accent-sky-400 cursor-pointer"
        title="Seek"
      />
      <span className="tabular-nums">{formatDuration(duration)}</span>
      <button
        type="button"
        onClick={() => (audioBlocked ? unblockMapPreviewAudio() : audio.toggleMute())}
        className="p-1 hover:text-sky-300 cursor-pointer"
        title={isMuted ? "Unmute" : "Mute"}
      >
        {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>
    </div>
  );
};

/** The playing clip inside the large preview on the map. */
export const MapPreviewVideo: React.FC = () => {
  const isMainWindow = useSurfaceWindow() === window;
  const { hasFrame, stillUrl } = useMapPreview();
  const holderRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (isMainWindow && holderRef.current) return placeMapPreviewVideo(holderRef.current);
  }, [isMainWindow]);
  return (
    <div className="absolute inset-0 flex flex-col bg-black">
      <div className="relative flex-1 min-h-0">
        {isMainWindow ? (
          <div ref={holderRef} className="absolute inset-0" />
        ) : (
          <MediaMirrorCanvas
            getSource={getMapPreviewVideo}
            useProcessedFrames={false}
            className="absolute inset-0 w-full h-full object-contain"
          />
        )}
        {!hasFrame && stillUrl && (
          <img
            src={stillUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-contain bg-black pointer-events-none"
          />
        )}
      </div>
      {!isMainWindow && <MirrorControls />}
    </div>
  );
};

/** Covers a player while a card from the map is shown in it. */
export const MapPreviewOverlay: React.FC<{ player: PreviewPlayer }> = ({ player }) => {
  const isFullscreen = useIsWindowFullscreen(useSurfaceWindow());
  const { video, isPhoto, stillUrl, players, hasFrame, failed } = useMapPreview();
  const isLocked = usePlayerLocked(player);
  if (!video || !players[player] || isLocked) return null;
  const isClip = !isPhoto && !failed;
  return (
    <div
      data-map-preview={player}
      className="group absolute inset-0 z-[150] bg-black overflow-hidden select-none text-zinc-100"
    >
      {isClip && (
        <MediaMirrorCanvas
          getSource={getMapPreviewVideo}
          useProcessedFrames={false}
          className="absolute inset-0 w-full h-full object-contain"
        />
      )}
      {!(isClip && hasFrame) &&
        (stillUrl ? (
          <img
            src={stillUrl}
            alt={video.name}
            className="absolute inset-0 w-full h-full object-contain bg-black"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-xs text-zinc-500">
            {failed ? "" : "Loading preview…"}
          </div>
        ))}
      {failed && !isFullscreen && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/85 border border-amber-500/50 text-xs text-amber-200">
          <AlertTriangle className="w-3.5 h-3.5" />
          This video can't be previewed.
        </div>
      )}
      <div className="absolute top-0 inset-x-0 flex items-center justify-between gap-3 px-3 py-2 bg-black/75 opacity-0 group-hover:opacity-100 transition-opacity">
        <span className="text-xs truncate">
          <span className="text-sky-300 font-semibold">Map preview</span> {video.name}
        </span>
        <button
          type="button"
          onClick={() => stopMapPreview()}
          className="p-1 rounded hover:bg-zinc-800 cursor-pointer shrink-0"
          title="Stop the preview and go back to this player"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {isClip && (
        <div className="absolute bottom-0 inset-x-0 opacity-0 group-hover:opacity-100 transition-opacity">
          <MirrorControls />
        </div>
      )}
    </div>
  );
};

/** "Auto-Play: This Preview | Main Player | Map Player", in any combination. */
export const AutoPlayChoices: React.FC<{
  /** Which players are on screen now. Left out in Settings, where it does not matter. */
  visible?: PreviewPlayers;
  onOpenPlayer?: (player: PreviewPlayer) => void;
}> = ({ visible, onOpenPlayer }) => {
  const s = useMapExpandSettings();
  const choices = [
    { key: "autoPlayPreviewVideos", label: "This Preview", player: null },
    { key: "autoPlayMainPlayer", label: "Main Player", player: "main" },
    { key: "autoPlayMapPlayer", label: "Map Player", player: "map" },
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-200">
      <span className="font-semibold text-zinc-300">Auto-Play:</span>
      {choices.map(({ key, label, player }, i) => (
        <React.Fragment key={key}>
          {i > 0 && <span className="text-zinc-600">|</span>}
          <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap hover:text-white">
            <input
              type="checkbox"
              checked={s[key]}
              onChange={(e) => saveMapExpandSettings({ [key]: e.target.checked })}
              className="accent-emerald-500 w-3.5 h-3.5 cursor-pointer"
            />
            {label}
          </label>
          {player && s[key] && visible && !visible[player] && onOpenPlayer && (
            <button
              type="button"
              onClick={() => onOpenPlayer(player)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-200 hover:bg-amber-500/30 cursor-pointer whitespace-nowrap"
              title={`The ${label} is not on screen. Open it in its own window to watch there.`}
            >
              <ExternalLink className="w-3 h-3" />
              Open window
            </button>
          )}
        </React.Fragment>
      ))}
    </div>
  );
};
