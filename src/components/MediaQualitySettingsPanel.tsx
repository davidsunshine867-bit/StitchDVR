import React, { useMemo, useState } from "react";
import {
  Cpu,
  Gauge,
  Image as ImageIcon,
  Maximize,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  applyPreviewQualityPreset,
  applyThumbQualityPreset,
  detectHardwareProfile,
  MediaQualityPresetTier,
  PREVIEW_QUALITY_PRESETS,
  resetMediaQualityToAuto,
  saveMediaQualitySettings,
  THUMB_QUALITY_PRESETS,
  useMediaQualitySettings,
} from "./mediaQualitySettings";
import {
  clearHighResMapPreviewCache,
  clearMapImageElementCache,
  clearMapThumbFailedIds,
} from "./mapThumbnailHelper";
import { clearAllBackgroundMediaQueuesAndCaches } from "../utils";

interface MediaQualitySettingsPanelProps {
  compact?: boolean;
  className?: string;
}

const PRESET_ORDER: MediaQualityPresetTier[] = ["low", "medium", "high", "ultra"];

function formatTierShort(tier: string): string {
  if (tier === "low") return "Low";
  if (tier === "medium") return "Balanced";
  if (tier === "high") return "High";
  if (tier === "ultra") return "Ultra";
  return "Custom";
}

export const MediaQualitySettingsPanel: React.FC<MediaQualitySettingsPanelProps> = ({
  compact = false,
  className = "",
}) => {
  const s = useMediaQualitySettings();
  const [hwRefreshTick, setHwRefreshTick] = useState(0);
  const [showSliders, setShowSliders] = useState(!compact);
  const [cacheFlushedNotice, setCacheFlushedNotice] = useState(false);

  const hw = useMemo(() => detectHardwareProfile(hwRefreshTick > 0), [hwRefreshTick]);

  const handleAutoDetect = () => {
    setHwRefreshTick((n) => n + 1);
    resetMediaQualityToAuto();
    clearHighResMapPreviewCache();
  };

  const handleRegenerateCached = () => {
    clearHighResMapPreviewCache();
    clearMapImageElementCache();
    clearMapThumbFailedIds();
    clearAllBackgroundMediaQueuesAndCaches({ clearCaches: true });
    setCacheFlushedNotice(true);
    window.setTimeout(() => setCacheFlushedNotice(false), 2200);
  };

  const thumbH = Math.max(54, Math.round((s.thumbMapWidth * 9) / 16));

  return (
    <div className={`space-y-2.5 ${compact ? "text-[11px]" : "text-xs"} ${className}`}>
      {/* Detected Hardware & Auto-Adjust Header */}
      <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-zinc-100">
              <span>Hardware Auto-Tune:</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-mono text-[10px]">
                {hw.cpuThreads} Threads · {hw.gpuName}
              </span>
              {hw.deviceMemoryGb ? (
                <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300 font-mono text-[10px]">
                  {hw.deviceMemoryGb >= 8 ? "8+ GB RAM" : `${hw.deviceMemoryGb} GB RAM`}
                </span>
              ) : null}
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-mono text-[10px]">
                Recommended: {formatTierShort(hw.recommendedTier)}
              </span>
            </div>
            <p className="text-[10.5px] text-zinc-400 mt-0.5 leading-snug truncate" title={hw.reason}>
              {hw.reason}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {compact && (
            <button
              type="button"
              onClick={() => setShowSliders((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-medium cursor-pointer transition-colors ${
                showSliders
                  ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-100"
                  : "bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-300"
              }`}
              title="Toggle fine resolution and JPEG quality sliders"
            >
              <Sliders className="w-3 h-3" />
              <span>{showSliders ? "Hide Fine Tune" : "Fine Tune"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAutoDetect}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10.5px] font-semibold cursor-pointer transition-colors ${
              s.autoAdjust
                ? "bg-emerald-600/25 border-emerald-400/60 text-emerald-100 hover:bg-emerald-600/35"
                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200"
            }`}
            title="Auto-detect CPU/GPU capabilities and apply snappy recommended presets"
          >
            <Gauge className="w-3.5 h-3.5 text-emerald-400" />
            <span>{s.autoAdjust ? "Auto-Adjusted (Re-Scan)" : "Auto-Adjust for This PC"}</span>
          </button>
          {!compact && (
            <button
              type="button"
              onClick={handleRegenerateCached}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10.5px] font-medium text-zinc-200 cursor-pointer transition-colors"
              title="Clear cached thumbnails & previews so they re-render immediately at the new quality"
            >
              {cacheFlushedNotice ? (
                <>
                  <RefreshCw className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-300">Cache Cleared!</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3 h-3 text-amber-400" />
                  <span>Regenerate Cached</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* 2-Column Layout: Thumbnail Image Quality | Preview Image Quality */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
        {/* Thumbnail Image Quality Card */}
        <div className="bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
              <ImageIcon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Thumbnail Image Quality</span>
            </div>
            <span className="text-[10.5px] font-mono text-cyan-300 font-semibold">
              {s.thumbMapWidth}×{thumbH} · {Math.round(s.thumbJpegQuality * 100)}%
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1 bg-zinc-900/90 border border-zinc-800 rounded-lg p-1">
            {PRESET_ORDER.map((tier) => {
              const spec = THUMB_QUALITY_PRESETS[tier];
              const isActive = s.thumbTier === tier;
              const isRec = hw.recommendedTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => applyThumbQualityPreset(tier)}
                  title={spec.shortDesc}
                  className={`relative px-2 py-1.5 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors border ${
                    isActive
                      ? "bg-cyan-500/25 border-cyan-400/60 text-cyan-100"
                      : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/70"
                  }`}
                >
                  <span>{formatTierShort(tier)}</span>
                  {isRec && (
                    <span className="ml-1 text-[8.5px] font-mono uppercase text-emerald-400">
                      ★
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-[10px] text-zinc-500 leading-snug">
            {s.thumbTier !== "custom"
              ? THUMB_QUALITY_PRESETS[s.thumbTier].shortDesc
              : `Custom: ${s.thumbMapWidth}×${thumbH} map thumbs · ${s.thumbStageScale.toFixed(2)}× grid scale · ${Math.round(s.thumbJpegQuality * 100)}% JPEG`}
          </p>

          {showSliders && (
            <div className="space-y-2 pt-2 border-t border-zinc-800/80">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-zinc-400">Map Thumb Width</span>
                    <span className="text-cyan-300">{s.thumbMapWidth} px</span>
                  </div>
                  <input
                    type="range"
                    min={112}
                    max={512}
                    step={16}
                    value={s.thumbMapWidth}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        thumbTier: "custom",
                        thumbMapWidth: Number(e.target.value),
                      })
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-zinc-400">JPEG Quality</span>
                    <span className="text-cyan-300">{Math.round(s.thumbJpegQuality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={96}
                    step={2}
                    value={Math.round(s.thumbJpegQuality * 100)}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        thumbTier: "custom",
                        thumbJpegQuality: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-zinc-400">Album / Strip Scale</span>
                    <span className="text-cyan-300">{s.thumbStageScale.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={2.0}
                    step={0.05}
                    value={s.thumbStageScale}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        thumbTier: "custom",
                        thumbStageScale: Number(e.target.value),
                      })
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-zinc-400">Burst Decoders</span>
                    <span className="text-cyan-300">{s.mapConcurrentHigh}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={s.mapConcurrentHigh}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        thumbTier: "custom",
                        mapConcurrentHigh: Number(e.target.value),
                      })
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Preview Image Quality Card */}
        <div className="bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
              <Maximize className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Preview Image Quality</span>
            </div>
            <span className="text-[10.5px] font-mono text-amber-300 font-semibold">
              {s.previewMaxDim}px · {s.previewNativePhotos ? "Native Photo" : `${Math.round(s.previewJpegQuality * 100)}%`}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1 bg-zinc-900/90 border border-zinc-800 rounded-lg p-1">
            {PRESET_ORDER.map((tier) => {
              const spec = PREVIEW_QUALITY_PRESETS[tier];
              const isActive = s.previewTier === tier;
              const isRec = hw.recommendedTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => applyPreviewQualityPreset(tier)}
                  title={spec.shortDesc}
                  className={`relative px-2 py-1.5 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors border ${
                    isActive
                      ? "bg-amber-500/25 border-amber-400/60 text-amber-100"
                      : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/70"
                  }`}
                >
                  <span>{formatTierShort(tier)}</span>
                  {isRec && (
                    <span className="ml-1 text-[8.5px] font-mono uppercase text-emerald-400">
                      ★
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-[10px] text-zinc-500 leading-snug">
            {s.previewTier !== "custom"
              ? PREVIEW_QUALITY_PRESETS[s.previewTier].shortDesc
              : `Custom: ${s.previewMaxDim}px max · ${Math.round(s.previewJpegQuality * 100)}% JPEG · ${s.previewNativePhotos ? "Native full photos" : "Downscale oversized photos"}`}
          </p>

          {showSliders && (
            <div className="space-y-2 pt-2 border-t border-zinc-800/80">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-zinc-400">Max Preview Size</span>
                    <span className="text-amber-300">{s.previewMaxDim} px</span>
                  </div>
                  <input
                    type="range"
                    min={640}
                    max={3840}
                    step={160}
                    value={s.previewMaxDim}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        previewTier: "custom",
                        previewMaxDim: Number(e.target.value),
                      })
                    }
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-zinc-400">JPEG Quality</span>
                    <span className="text-amber-300">{Math.round(s.previewJpegQuality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={55}
                    max={98}
                    step={1}
                    value={Math.round(s.previewJpegQuality * 100)}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        previewTier: "custom",
                        previewJpegQuality: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <label className="inline-flex items-center gap-2 cursor-pointer text-[10.5px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={s.previewNativePhotos}
                    onChange={(e) =>
                      saveMediaQualitySettings({
                        autoAdjust: false,
                        previewTier: "custom",
                        previewNativePhotos: e.target.checked,
                      })
                    }
                    className="accent-amber-500 w-3.5 h-3.5 cursor-pointer"
                  />
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>Use Native Full-Res Photos (Off = downscale to {s.previewMaxDim}px for speed)</span>
                </label>

                <span className="text-[10px] font-mono text-zinc-500">
                  Cache: {s.previewCacheCount} items
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
