import React, { useEffect, useState } from "react";
import { Pause, Play, X } from "lucide-react";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { usePlayerLocked } from "../playerLock";
import { MediaMirrorCanvas } from "./MediaMirrorCanvas";
import { dismissGroupMirror, useGroupMirror, useIsGroupPlaying } from "./mapGroupPlayback";

const SHOWN_AFTER_MOVE_MS = 3500;

/** True while the mouse moves in this window, and shortly after. */
function useMouseActive(): boolean {
  const win = useSurfaceWindow();
  const [isActive, setIsActive] = useState(true);
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setIsActive(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIsActive(false), SHOWN_AFTER_MOVE_MS);
    };
    wake();
    win.addEventListener("mousemove", wake);
    return () => {
      window.clearTimeout(timer);
      win.removeEventListener("mousemove", wake);
    };
  }, [win]);
  return isActive;
}

/** Says that the main player shows items from the map, with the way back to its album. */
export const MapGroupBanner: React.FC<{
  title: string;
  /** Where it was started. */
  from?: string;
  backLabel: string;
  onBack: () => void;
  children?: React.ReactNode;
}> = ({ title, from = "From the map", backLabel, onBack, children }) => {
  const isShown = useMouseActive();
  return (
    <div
      data-map-group-banner
      className={`absolute top-14 left-1/2 -translate-x-1/2 z-[141] flex items-center gap-2.5 pl-3.5 pr-1.5 py-1.5 rounded-full bg-black/85 border border-emerald-500/60 shadow-xl text-xs text-zinc-100 whitespace-nowrap transition-opacity ${
        isShown ? "opacity-100" : "opacity-0 pointer-events-none"
      }`}
    >
      <span className="truncate max-w-[340px]">
        <span className="text-emerald-300 font-semibold">{from}:</span> {title}
      </span>
      {children}
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-700 hover:bg-zinc-600 font-semibold cursor-pointer"
      >
        <X className="w-3 h-3" />
        {backLabel}
      </button>
    </div>
  );
};

/** Covers the main player with the map player's picture while a group plays in both. */
export const MapGroupMirrorOverlay: React.FC = () => {
  const mirror = useGroupMirror();
  const isPlaying = useIsGroupPlaying("map");
  const isLocked = usePlayerLocked("main");
  if (!mirror || isLocked) return null;
  return (
    <div data-map-group-mirror className="absolute inset-0 z-[142] bg-black overflow-hidden select-none">
      <MediaMirrorCanvas
        getSource={mirror.getSource}
        useProcessedFrames={false}
        className="absolute inset-0 w-full h-full object-contain"
      />
      <MapGroupBanner title={mirror.title} backLabel="Close here" onBack={dismissGroupMirror}>
        <button
          type="button"
          onClick={mirror.togglePlay}
          className="p-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 cursor-pointer"
          title={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
      </MapGroupBanner>
    </div>
  );
};
