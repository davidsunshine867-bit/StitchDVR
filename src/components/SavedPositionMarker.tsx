import React from "react";
import { Play } from "lucide-react";
import { formatDuration } from "../utils";

/** A line on a filmstrip where the video was left, with a button to carry on from there. */
export const SavedPositionMarker: React.FC<{
  seconds: number;
  duration: number;
  onResume: () => void;
}> = ({ seconds, duration, onResume }) => {
  if (!(seconds > 0) || !(duration > 0)) return null;
  const pct = Math.min(100, (seconds / duration) * 100);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div
      data-saved-position
      className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-fuchsia-400 shadow-[0_0_6px_rgba(232,121,249,0.95)] pointer-events-none z-[19]"
      style={{ left: `${pct}%` }}
    >
      <button
        type="button"
        onPointerDown={stop}
        onMouseDown={stop}
        onMouseMove={stop}
        onDoubleClick={stop}
        onClick={(e) => {
          e.stopPropagation();
          onResume();
        }}
        className={`absolute top-1/2 -translate-y-1/2 ${
          pct > 50 ? "right-full mr-0.5" : "left-full ml-0.5"
        } pointer-events-auto flex items-center gap-1 h-4 px-1.5 rounded bg-fuchsia-700/95 hover:bg-fuchsia-500 border border-fuchsia-300/70 text-[10px] leading-none font-semibold text-white whitespace-nowrap tabular-nums shadow-md cursor-pointer`}
        title="Carry on from where you left off"
      >
        <Play className="w-2.5 h-2.5 fill-current shrink-0" />
        Resume {formatDuration(seconds)}
      </button>
    </div>
  );
};
