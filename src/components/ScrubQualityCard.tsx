import { RotateCcw, ScanSearch } from "lucide-react";
import React from "react";
import { DEFAULT_SCRUB_QUALITY, getScrubTiming, saveScrubQuality, useScrubQuality } from "../scrubQuality";

const describe = (quality: number): string => {
  if (quality === 0) return "Fastest: each new clip shows its small thumbnail at once, and turns sharp when it is ready.";
  if (quality >= 100) return "Sharpest: only sharp pictures. The last one stays on screen until the next one is ready.";
  const seconds = (getScrubTiming(quality).standInDelayMs / 1000).toFixed(2).replace(/0$/, "");
  return `The last sharp picture stays up to ${seconds} s while the next one gets ready. Only then a small thumbnail fills in.`;
};

export const ScrubQualityCard: React.FC = () => {
  const quality = useScrubQuality();
  return (
    <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <ScanSearch className="w-4 h-4 text-blue-400" />
            <span>Scrub Picture Quality</span>
          </h3>
          <p className="text-xs text-zinc-500 mt-1">
            What the player shows while you drag a scrub bar from clip to clip. Changes work at once.
          </p>
        </div>
        <button
          type="button"
          onClick={() => saveScrubQuality(DEFAULT_SCRUB_QUALITY)}
          className="self-start text-xs font-mono text-zinc-400 hover:text-zinc-200 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 px-3 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>
      <div className="flex items-center gap-3 text-xs text-zinc-400">
        <span className="whitespace-nowrap">Faster</span>
        <input
          type="range"
          aria-label="Scrub Picture Quality"
          min={0}
          max={100}
          step={5}
          value={quality}
          onChange={(e) => saveScrubQuality(Number(e.target.value))}
          className="flex-1 min-w-0 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
        />
        <span className="whitespace-nowrap">Sharper</span>
        <span className="text-blue-400 font-mono font-bold whitespace-nowrap">{quality}%</span>
      </div>
      <p className="text-xs text-zinc-400">{describe(quality)}</p>
    </div>
  );
};
