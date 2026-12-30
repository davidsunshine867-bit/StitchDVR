import React from "react";
import { Loader2 } from "lucide-react";
import { getRepairablePath, useRepairProgress } from "../videoRepair";

/** Says why there is no picture yet while a playable copy of a damaged video is made. */
export const VideoRepairBadge: React.FC<{ file?: File | null; className?: string }> = ({ file, className = "" }) => {
  const percent = useRepairProgress(getRepairablePath(file));
  if (percent === null) return null;
  return (
    <div
      className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-amber-500/35 text-amber-100 text-xs font-mono shadow-lg pointer-events-none whitespace-nowrap ${className}`}
    >
      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
      <span>Repairing damaged video{percent > 0 ? ` ${percent}%` : ""}...</span>
    </div>
  );
};
