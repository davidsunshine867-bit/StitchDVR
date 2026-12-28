import React from "react";
import { RotateCcw, Sparkles, Maximize2, Eye, MousePointerClick, Timer } from "lucide-react";
import {
  DEFAULT_MAP_EXPAND_SETTINGS,
  MapExpandSettings,
  MapExpandTriggerMode,
  resetMapExpandSettings,
  saveMapExpandSettings,
  useMapExpandSettings,
} from "./mapExpandSettings";

interface MapExpandSettingsPanelProps {
  compact?: boolean;
  className?: string;
}

const ModeSegment: React.FC<{
  value: MapExpandTriggerMode;
  onChange: (next: MapExpandTriggerMode) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div
    className={`inline-flex items-center rounded-lg bg-zinc-950 border border-zinc-800 p-0.5 text-[11px] font-medium ${
      disabled ? "opacity-45 pointer-events-none" : ""
    }`}
  >
    <button
      type="button"
      onClick={() => onChange("hover")}
      className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
        value === "hover"
          ? "bg-cyan-500/25 text-cyan-100 border border-cyan-400/40"
          : "text-zinc-400 hover:text-zinc-200 border border-transparent"
      }`}
    >
      Mouse-Over
    </button>
    <button
      type="button"
      onClick={() => onChange("click")}
      className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
        value === "click"
          ? "bg-emerald-500/25 text-emerald-100 border border-emerald-400/40"
          : "text-zinc-400 hover:text-zinc-200 border border-transparent"
      }`}
    >
      Click
    </button>
  </div>
);

export const MapExpandSettingsPanel: React.FC<MapExpandSettingsPanelProps> = ({
  compact = false,
  className = "",
}) => {
  const s: MapExpandSettings = useMapExpandSettings();

  const update = (patch: Partial<MapExpandSettings>) => {
    saveMapExpandSettings(patch);
  };

  return (
    <div className={`space-y-3 ${compact ? "text-[11px]" : "text-xs"} ${className}`}>
      {/* Master enable toggle */}
      <label className="flex items-center justify-between gap-3 bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-2.5 cursor-pointer hover:border-zinc-700 transition-colors">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
            <Maximize2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Enable Thumbnail Expansion</span>
          </div>
          <p className="text-[10.5px] text-zinc-500 mt-0.5">
            Expand a map thumbnail group across open map space without blocking other thumbnails.
          </p>
        </div>
        <input
          type="checkbox"
          checked={s.groupExpandEnabled}
          onChange={(e) => update({ groupExpandEnabled: e.target.checked })}
          className="accent-cyan-500 w-4 h-4 shrink-0 cursor-pointer"
        />
      </label>

      {/* Group expansion mode + delay */}
      <div
        className={`bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-2.5 space-y-2.5 transition-opacity ${
          s.groupExpandEnabled ? "" : "opacity-50"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <MousePointerClick className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Map Thumbnail → Group</span>
          </div>
          <ModeSegment
            value={s.groupExpandMode}
            onChange={(m) => update({ groupExpandMode: m })}
            disabled={!s.groupExpandEnabled}
          />
        </div>

        {s.groupExpandMode === "hover" && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-zinc-400 flex items-center gap-1">
                <Timer className="w-3 h-3 text-cyan-400" />
                Expand Circle Delay
              </span>
              <span className="text-cyan-300 font-semibold">{s.groupExpandDelayMs} ms</span>
            </div>
            <input
              type="range"
              min={150}
              max={2500}
              step={50}
              disabled={!s.groupExpandEnabled}
              value={s.groupExpandDelayMs}
              onChange={(e) => update({ groupExpandDelayMs: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex justify-between text-[9.5px] font-mono text-zinc-600">
              <span>150 ms</span>
              <span>Default: {DEFAULT_MAP_EXPAND_SETTINGS.groupExpandDelayMs} ms</span>
              <span>2500 ms</span>
            </div>
          </div>
        )}
      </div>

      {/* Expanded thumbnail -> Big Preview mode + delay + hide delay */}
      <div
        className={`bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-2.5 space-y-2.5 transition-opacity ${
          s.groupExpandEnabled ? "" : "opacity-50"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <Eye className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Expanded Card → Big Preview</span>
          </div>
          <ModeSegment
            value={s.previewExpandMode}
            onChange={(m) => update({ previewExpandMode: m })}
            disabled={!s.groupExpandEnabled}
          />
        </div>

        {s.previewExpandMode === "hover" && (
          <>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-mono">
                <span className="text-zinc-400 flex items-center gap-1">
                  <Timer className="w-3 h-3 text-sky-400" />
                  Preview Circle Delay
                </span>
                <span className="text-sky-300 font-semibold">{s.previewExpandDelayMs} ms</span>
              </div>
              <input
                type="range"
                min={100}
                max={2500}
                step={50}
                disabled={!s.groupExpandEnabled}
                value={s.previewExpandDelayMs}
                onChange={(e) => update({ previewExpandDelayMs: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] font-mono text-zinc-600">
                <span>100 ms</span>
                <span>Default: {DEFAULT_MAP_EXPAND_SETTINGS.previewExpandDelayMs} ms</span>
                <span>2500 ms</span>
              </div>
            </div>

            <div className="space-y-1 pt-1 border-t border-zinc-800/70">
              <div className="flex items-center justify-between text-[10.5px] font-mono">
                <span className="text-zinc-400">Mouse-Away Hide Delay</span>
                <span className="text-amber-300 font-semibold">{s.previewHideDelayMs} ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={1500}
                step={25}
                disabled={!s.groupExpandEnabled}
                value={s.previewHideDelayMs}
                onChange={(e) => update({ previewHideDelayMs: Number(e.target.value) })}
                className="w-full accent-amber-400 cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] font-mono text-zinc-600">
                <span>0 ms</span>
                <span>Default: {DEFAULT_MAP_EXPAND_SETTINGS.previewHideDelayMs} ms</span>
                <span>1500 ms</span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* High-resolution preview toggle */}
      <label className="flex items-center justify-between gap-3 bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-2.5 cursor-pointer hover:border-zinc-700 transition-colors">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>High-Resolution Big Preview</span>
          </div>
          <p className="text-[10.5px] text-zinc-500 mt-0.5">
            Loads full-resolution photos and crisp HD video frames (up to 1280px wide) instead of small thumbnails.
          </p>
        </div>
        <input
          type="checkbox"
          checked={s.highResPreview}
          onChange={(e) => update({ highResPreview: e.target.checked })}
          className="accent-amber-500 w-4 h-4 shrink-0 cursor-pointer"
        />
      </label>

      <div className="flex justify-end pt-0.5">
        <button
          type="button"
          onClick={() => resetMapExpandSettings()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-[10.5px] font-medium text-zinc-300 hover:text-white cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset Defaults</span>
        </button>
      </div>
    </div>
  );
};
