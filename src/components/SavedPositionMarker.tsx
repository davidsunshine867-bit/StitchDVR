import React from "react";
import { Play } from "lucide-react";
import { formatDuration } from "../utils";

/** A line on a filmstrip where the video was left, with a button to carry on from there. */
export const SavedPositionMarker: React.FC<{
  seconds: number;
  duration: number;
  onResume: () => void;
  /** Called when the mouse reaches the button, to hide what the filmstrip shows on hover. */
  onEnter?: () => void;
}> = ({ seconds, duration, onResume, onEnter }) => {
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
        onPointerEnter={onEnter}
        onPointerDown={stop}
        onPointerMove={stop}
        onPointerUp={stop}
        onMouseDown={stop}
        onMouseMove={stop}
        onDoubleClick={stop}
        onClick={(e) => {
          e.stopPropagation();
          onResume();
        }}
        // The invisible border around the button catches near misses, which would jump elsewhere.
        className={`absolute top-1/2 -translate-y-1/2 ${
          pct > 50 ? "right-full mr-1 origin-right" : "left-full ml-1 origin-left"
        } pointer-events-auto flex items-center gap-1 h-5 px-2 rounded-md bg-fuchsia-700 hover:bg-fuchsia-500 border border-fuchsia-200/80 text-[11px] leading-none font-semibold text-white whitespace-nowrap tabular-nums shadow-md hover:shadow-[0_0_14px_rgba(232,121,249,0.9)] cursor-pointer transition-transform duration-150 hover:scale-125 active:bg-fuchsia-600 before:content-[''] before:absolute before:-inset-1.5`}
        title="Carry on from where you left off"
      >
        <Play className="w-3 h-3 fill-current shrink-0" />
        Resume {formatDuration(seconds)}
      </button>
    </div>
  );
};
