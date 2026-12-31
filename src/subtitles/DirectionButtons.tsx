import React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { SubtitleOverlayScrollDirection } from "./types";

/** Upwards / Downwards choice shared by the Overlay and Chat Log settings. */
export const DirectionButtons: React.FC<{
  value: SubtitleOverlayScrollDirection;
  onChange: (next: SubtitleOverlayScrollDirection) => void;
}> = ({ value, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between px-0.5 text-[11px]">
      <span className="text-zinc-300">Direction</span>
      <span className="text-[10px] font-mono text-cyan-300">
        {value === "scroll-up" ? "New lines at the bottom" : "New lines on top"}
      </span>
    </div>
    <div className="grid grid-cols-2 gap-1">
      {(
        [
          {
            id: "scroll-up",
            label: "Upwards",
            Icon: ArrowUp,
            title: "New lines appear at the bottom and push older lines up.",
          },
          {
            id: "scroll-down",
            label: "Downwards",
            Icon: ArrowDown,
            title: "New lines appear on top and push older lines down.",
          },
        ] as const
      ).map(({ id, label, Icon, title }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          title={title}
          onClick={() => onChange(id)}
          className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
            value === id
              ? "bg-cyan-950/50 border-cyan-500/70 text-cyan-200"
              : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Icon className="w-3 h-3" />
          {label}
        </button>
      ))}
    </div>
  </div>
);
