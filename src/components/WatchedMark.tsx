import React from "react";
import { Check, RotateCcw } from "lucide-react";
import type { VideoFile } from "../types";
import type { ContextMenuExtraAction } from "../contextMenuTypes";
import { getWatchStatus, setWatchedByHand } from "../resumePlayback";
import { isPhoto } from "../utils";

/**
 * Marks a video that was watched to the end. With the mouse over the video it turns into a button
 * that plays it again from the beginning.
 */
export const WatchedMark: React.FC<{
  onRewatch: () => void;
  onEnter?: () => void;
  /** "strip" sits in the middle of a filmstrip; "small" goes on a thumbnail or beside a name. */
  size: "strip" | "small";
}> = ({ onRewatch, onEnter, size }) => {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const isStrip = size === "strip";
  return (
    <button
      type="button"
      data-watched-mark
      data-no-drag="true"
      onPointerEnter={onEnter}
      onPointerDown={stop}
      onMouseDown={stop}
      onMouseMove={stop}
      onDoubleClick={stop}
      onClick={(e) => {
        e.stopPropagation();
        onRewatch();
      }}
      title="Watched to the end. Click to watch it again from the beginning."
      className={`pointer-events-auto inline-flex items-center justify-center rounded-full border font-semibold leading-none whitespace-nowrap cursor-pointer shadow-lg transition-colors bg-zinc-950/85 border-emerald-400/60 text-emerald-200 hover:bg-blue-600 hover:border-blue-200 hover:text-white ${
        isStrip
          ? "gap-1.5 h-7 px-3.5 text-xs group-hover/strip:bg-blue-600 group-hover/strip:border-blue-200 group-hover/strip:text-white"
          : "gap-1 h-5 px-2 text-[10px] group-hover:bg-blue-600 group-hover:border-blue-200 group-hover:text-white"
      }`}
    >
      <span
        className={`inline-flex items-center gap-1 ${isStrip ? "group-hover/strip:hidden" : "group-hover:hidden"}`}
      >
        <Check className={isStrip ? "w-3.5 h-3.5" : "w-3 h-3"} strokeWidth={3} />
        Watched
      </span>
      <span
        className={`hidden items-center gap-1 ${isStrip ? "group-hover/strip:inline-flex" : "group-hover:inline-flex"}`}
      >
        <RotateCcw className={isStrip ? "w-3.5 h-3.5" : "w-3 h-3"} />
        Rewatch
      </span>
    </button>
  );
};

/** The right-click entry that marks these videos as watched, or as not watched. */
export function watchedMenuActions(videos: VideoFile[]): ContextMenuExtraAction[] {
  const playable = videos.filter((v) => !isPhoto(v.file as any) && !isPhoto(v.name));
  if (playable.length === 0) return [];
  const isAllWatched = playable.every((v) => getWatchStatus(v) === "watched");
  const count = playable.length > 1 ? ` (${playable.length})` : "";
  return [
    {
      id: "folder-mark-watched",
      label: isAllWatched ? `Mark as Not Watched${count}` : `Mark as Watched${count}`,
      icon: isAllWatched ? "square" : "check",
      accent: isAllWatched ? "default" : "emerald",
      dividerBefore: true,
      onClick: () => setWatchedByHand(playable, !isAllWatched),
    },
  ];
}
