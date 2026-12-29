import React from "react";
import {
  Compass,
  Film,
  Layers,
  Maximize2,
  MousePointer,
  Play,
  RefreshCw,
  RotateCcw,
  Route,
  Shuffle,
  Sparkles,
  Timer,
  Type,
  Waves,
} from "lucide-react";
import {
  DEFAULT_MAP_CYCLE_THUMBS_SETTINGS,
  MAP_CYCLE_STYLE_META,
  MapCycleOrder,
  MapCycleStyle,
  MapCycleThumbnailsSettings,
  resetMapCycleThumbnailsSettings,
  saveMapCycleThumbnailsSettings,
  useMapCycleThumbnailsSettings,
} from "./mapCycleThumbnailsSettings";

interface MapCycleThumbnailsSettingsPanelProps {
  compact?: boolean;
  className?: string;
}

const STYLE_ICON: Record<MapCycleStyle, React.ReactNode> = {
  spotlight: <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
  pulse_tour: <Route className="w-3.5 h-3.5 text-sky-400 shrink-0" />,
  duo_showcase: <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
  memory_burst: <Film className="w-3.5 h-3.5 text-violet-400 shrink-0" />,
  ambient_ripple: <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0" />,
};

const STYLE_ACTIVE_RING: Record<MapCycleStyle, string> = {
  spotlight: "bg-amber-500/15 border-amber-400/75 ring-1 ring-amber-400/30",
  pulse_tour: "bg-sky-500/15 border-sky-400/75 ring-1 ring-sky-400/30",
  duo_showcase: "bg-emerald-500/15 border-emerald-400/75 ring-1 ring-emerald-400/30",
  memory_burst: "bg-violet-500/15 border-violet-400/75 ring-1 ring-violet-400/30",
  ambient_ripple: "bg-cyan-500/15 border-cyan-400/75 ring-1 ring-cyan-400/30",
};

const ORDER_OPTIONS: Array<{ id: MapCycleOrder; label: string }> = [
  { id: "nearest", label: "Nearest Path" },
  { id: "shuffle", label: "Shuffle" },
  { id: "chronological", label: "Chronological" },
  { id: "videos_first", label: "Videos First" },
  { id: "photos_first", label: "Photos First" },
];

export const MapCycleThumbnailsSettingsPanel: React.FC<
  MapCycleThumbnailsSettingsPanelProps
> = ({ compact = false, className = "" }) => {
  const s: MapCycleThumbnailsSettings = useMapCycleThumbnailsSettings();
  const update = (patch: Partial<MapCycleThumbnailsSettings>) => {
    saveMapCycleThumbnailsSettings(patch);
  };

  const styles = Object.keys(MAP_CYCLE_STYLE_META) as MapCycleStyle[];

  return (
    <div className={`space-y-3 ${compact ? "text-[11px]" : "text-xs"} ${className}`}>
      {/* Style Cards Grid */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-amber-400" />
            Presentation Style
          </span>
          <span className="text-[10px] text-zinc-500">
            Zoom into any city or country — Cycle Thumbnails acts like a mini memory show right on the map.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {styles.map((styleId) => {
            const meta = MAP_CYCLE_STYLE_META[styleId];
            const active = s.style === styleId;
            return (
              <button
                key={styleId}
                type="button"
                onClick={() => update({ style: styleId })}
                className={`text-left rounded-xl px-2.5 py-2 border transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                  active
                    ? STYLE_ACTIVE_RING[styleId]
                    : "bg-zinc-950/80 border-zinc-800 hover:border-zinc-700 opacity-85 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-100 min-w-0">
                    {STYLE_ICON[styleId]}
                    <span className="truncate">{meta.label}</span>
                  </div>
                </div>
                <p className="text-[10px] text-zinc-400 leading-snug">
                  {meta.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-stretch">
        {/* Column 1: Order & Timing */}
        <div className="bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2.5 space-y-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
            <Timer className="w-3.5 h-3.5 text-amber-400" />
            <span>Pacing &amp; Order</span>
          </div>

          <div className="space-y-1">
            <span className="text-[10.5px] text-zinc-400 flex items-center gap-1">
              <Shuffle className="w-3 h-3 text-zinc-500" />
              Selection Order
            </span>
            <div className="flex flex-wrap gap-1">
              {ORDER_OPTIONS.map((opt) => {
                const active = s.order === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update({ order: opt.id })}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium border cursor-pointer transition-colors ${
                      active
                        ? "bg-amber-500/25 border-amber-400/70 text-amber-100"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1 pt-1 border-t border-zinc-800/70">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-zinc-400">Photo Hold Time</span>
              <span className="text-amber-300 font-semibold">{s.holdSec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={1.5}
              max={15}
              step={0.5}
              value={s.holdSec}
              onChange={(e) => update({ holdSec: Number(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-zinc-400">Video Snippet Length</span>
              <span className="text-sky-300 font-semibold">
                {s.videoSnippetSec.toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={12}
              step={0.5}
              disabled={!s.playVideoSnippets}
              value={s.videoSnippetSec}
              onChange={(e) => update({ videoSnippetSec: Number(e.target.value) })}
              className="w-full accent-sky-400 cursor-pointer disabled:opacity-40"
            />
          </div>
        </div>

        {/* Column 2: Gentle Enlargement & Style Counts */}
        <div className="bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2.5 space-y-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
            <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Size &amp; Framing</span>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-zinc-400">Enlargement Scale</span>
              <span className="text-emerald-300 font-semibold">
                {s.enlargeScale.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={1.2}
              max={2.6}
              step={0.05}
              value={s.enlargeScale}
              onChange={(e) => update({ enlargeScale: Number(e.target.value) })}
              className="w-full accent-emerald-400 cursor-pointer"
            />
            <div className="flex justify-between text-[9.5px] font-mono text-zinc-600">
              <span>Subtle 1.2×</span>
              <span>Default 1.75×</span>
              <span>2.6×</span>
            </div>
          </div>

          <div className="space-y-1 pt-1 border-t border-zinc-800/70">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-zinc-400">Max Card Width</span>
              <span className="text-emerald-300 font-semibold">
                {s.maxCardWidthPx} px
              </span>
            </div>
            <input
              type="range"
              min={150}
              max={340}
              step={5}
              value={s.maxCardWidthPx}
              onChange={(e) => update({ maxCardWidthPx: Number(e.target.value) })}
              className="w-full accent-emerald-400 cursor-pointer"
            />
          </div>

          {s.style === "duo_showcase" && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
              <span className="text-[10.5px] text-zinc-400">Cards Shown Together</span>
              <div className="inline-flex items-center gap-1">
                {([2, 3] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => update({ duoCount: cnt })}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono border cursor-pointer ${
                      s.duoCount === cnt
                        ? "bg-emerald-500/25 border-emerald-400/70 text-emerald-100"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {s.style === "memory_burst" && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
              <span className="text-[10.5px] text-zinc-400">Strip Items per Pin</span>
              <div className="inline-flex items-center gap-1">
                {([3, 4, 5] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => update({ burstCount: cnt })}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono border cursor-pointer ${
                      s.burstCount === cnt
                        ? "bg-violet-500/25 border-violet-400/70 text-violet-100"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Column 3: Playback & Visual Toggles */}
        <div className="bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2.5 flex flex-col justify-between gap-2">
          <div className="space-y-2">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-zinc-200">
                <Play className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Play Mini Video Snippets</span>
              </span>
              <input
                type="checkbox"
                checked={s.playVideoSnippets}
                onChange={(e) => update({ playVideoSnippets: e.target.checked })}
                className="accent-sky-500 w-3.5 h-3.5 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-zinc-200">
                <Type className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Show Location &amp; Date</span>
              </span>
              <input
                type="checkbox"
                checked={s.showCaptions}
                onChange={(e) => update({ showCaptions: e.target.checked })}
                className="accent-amber-500 w-3.5 h-3.5 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-zinc-200">
                <Route className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Show Path / Tether Lines</span>
              </span>
              <input
                type="checkbox"
                checked={s.showConnectorArcs}
                onChange={(e) => update({ showConnectorArcs: e.target.checked })}
                className="accent-emerald-500 w-3.5 h-3.5 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-zinc-200">
                <MousePointer className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>Pause on Hover</span>
              </span>
              <input
                type="checkbox"
                checked={s.pauseOnHover}
                onChange={(e) => update({ pauseOnHover: e.target.checked })}
                className="accent-violet-500 w-3.5 h-3.5 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-zinc-200">
                <RefreshCw className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Rotate Map Pin Photos</span>
              </span>
              <input
                type="checkbox"
                checked={s.rotateUnderlyingThumbs}
                onChange={(e) => update({ rotateUnderlyingThumbs: e.target.checked })}
                className="accent-cyan-500 w-3.5 h-3.5 cursor-pointer"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono text-zinc-500">
              {MAP_CYCLE_STYLE_META[DEFAULT_MAP_CYCLE_THUMBS_SETTINGS.style].shortLabel} ·{" "}
              {DEFAULT_MAP_CYCLE_THUMBS_SETTINGS.holdSec}s
            </span>
            <button
              type="button"
              onClick={() => resetMapCycleThumbnailsSettings()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-[10.5px] font-medium text-zinc-300 hover:text-white cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Defaults</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
