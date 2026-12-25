import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Cpu,
  Gauge,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  DecoderRuntimeState,
  DecoderSensitivity,
  DecoderSwitchMode,
  SENSITIVITY_PRESETS,
  computeSideBySideWinner,
  decoderSwitchEngine,
  getStutterRating,
} from "../decoderSwitchEngine";
import { savePerformanceSettings } from "../performanceSettings";

export const DecoderSwitchSettingsCard: React.FC = () => {
  const [state, setState] = useState<DecoderRuntimeState>(() =>
    decoderSwitchEngine.getState(),
  );

  useEffect(() => {
    return decoderSwitchEngine.subscribe(setState);
  }, []);

  const settings = state.settings;
  const cmp = computeSideBySideWinner(state.stats.gpu, state.stats.cpu);

  const handleSelectMode = (mode: DecoderSwitchMode) => {
    decoderSwitchEngine.updateSettings({ mode });
    // Keep legacy hardwareAccelerationMode synced when user explicitly forces GPU or CPU
    if (mode === "cpu") {
      savePerformanceSettings({ hardwareAccelerationMode: "software" });
    } else if (mode === "gpu") {
      savePerformanceSettings({ hardwareAccelerationMode: "hardware" });
    } else {
      savePerformanceSettings({ hardwareAccelerationMode: "auto" });
    }
  };

  const handleOpenMonitor = () => {
    window.dispatchEvent(new CustomEvent("stitch-open-resource-monitor"));
  };

  const gpuRating = getStutterRating(
    state.stats.gpu.stutterScore,
    state.stats.gpu.sampleCount,
  );
  const cpuRating = getStutterRating(
    state.stats.cpu.stutterScore,
    state.stats.cpu.sampleCount,
  );

  return (
    <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-400" />
              <span>GPU vs CPU Decoder Auto-Switch</span>
            </h3>
            <span
              className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                state.activeEngine === "gpu"
                  ? "bg-emerald-950/60 border-emerald-500/40 text-emerald-300"
                  : "bg-sky-950/60 border-sky-500/40 text-sky-300"
              }`}
            >
              Active: {state.activeEngine.toUpperCase()}
              {state.isManualOverride ? " (Manual)" : " (Auto)"}
            </span>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed max-w-3xl">
            Monitors live decode latency (<code className="text-zinc-300">procAvg</code>), dropped frames, and GPU/CPU contention (for example when running an LLM on your RTX GPU). Automatically switches to whichever engine has the least stutter and records separate side-by-side stats for both.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenMonitor}
          className="px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Open Resource Monitor</span>
        </button>
      </div>

      {/* Mode Selector */}
      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-300 block">
          Preferred Decoding Engine
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              {
                id: "auto" as DecoderSwitchMode,
                title: "Auto (Smart Switch)",
                desc: "Detects lag or heavy GPU load and picks whichever engine stutters least.",
                icon: Sparkles,
                activeCls: "bg-purple-950/35 border-purple-500/70 text-white",
                iconCls: "text-purple-400",
              },
              {
                id: "gpu" as DecoderSwitchMode,
                title: "Force GPU (Hardware)",
                desc: "Prioritizes hardware video decode and WebGL2 shaders on your GPU.",
                icon: Gauge,
                activeCls: "bg-emerald-950/35 border-emerald-500/70 text-white",
                iconCls: "text-emerald-400",
              },
              {
                id: "cpu" as DecoderSwitchMode,
                title: "Force CPU (Software)",
                desc: "Bypasses WebGL2 shaders and requests software decode to free up the GPU.",
                icon: Cpu,
                activeCls: "bg-sky-950/35 border-sky-500/70 text-white",
                iconCls: "text-sky-400",
              },
            ]
          ).map((opt) => {
            const Icon = opt.icon;
            const active = settings.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectMode(opt.id)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? opt.activeCls
                    : "bg-zinc-950/80 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${opt.iconCls}`} />
                  <span>{opt.title}</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                  {opt.desc}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Player Top Bar & Guard Toggles */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
          <input
            type="checkbox"
            checked={settings.showTopBarButtons}
            onChange={(e) =>
              decoderSwitchEngine.updateSettings({
                showTopBarButtons: e.target.checked,
              })
            }
            className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500 shrink-0"
          />
          <div>
            <span className="text-xs font-semibold text-zinc-100 block">
              Show CPU / GPU Switch Buttons on Player Top Bar
            </span>
            <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
              Displays live-lit CPU and GPU buttons (plus Auto) at the top of the player window so you can see which engine is active and click to override anytime.
            </span>
          </div>
        </label>

        <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
          <input
            type="checkbox"
            checked={settings.pauseBgDecodersOnStutter}
            onChange={(e) =>
              decoderSwitchEngine.updateSettings({
                pauseBgDecodersOnStutter: e.target.checked,
              })
            }
            className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-sky-500 focus:ring-sky-500 shrink-0"
          />
          <div>
            <span className="text-xs font-semibold text-zinc-100 block">
              Pause Background Thumbnail Decoders During Stutter
            </span>
            <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
              Immediately throttles secondary filmstrip and thumbnail decoding when CPU mode or active playback stutter is detected.
            </span>
          </div>
        </label>
      </div>

      {/* Auto-Switch Sensitivity & Thresholds */}
      <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200">
            Auto-Switch Sensitivity &amp; Cooldown
          </span>
          <span className="text-[11px] font-mono text-zinc-500">
            Prevents rapid ping-ponging between GPU and CPU
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(["conservative", "balanced", "aggressive"] as DecoderSensitivity[]).map(
            (key) => {
              const p = SENSITIVITY_PRESETS[key];
              const active = settings.sensitivity === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    decoderSwitchEngine.updateSettings({ sensitivity: key })
                  }
                  className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-blue-950/40 border-blue-500/70 text-blue-100"
                      : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  <div className="text-xs font-semibold">{p.label}</div>
                  <div className="text-[10.5px] text-zinc-400 mt-0.5 leading-snug">
                    {p.desc}
                  </div>
                </button>
              );
            },
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-[11px] font-mono">
          <label className="space-y-1">
            <span className="text-zinc-400 block">Stutter Threshold</span>
            <input
              type="number"
              min={10}
              max={90}
              value={settings.stutterScoreThreshold}
              onChange={(e) =>
                decoderSwitchEngine.updateSettings({
                  stutterScoreThreshold: Number(e.target.value),
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400 block">procAvg Trigger (ms)</span>
            <input
              type="number"
              min={80}
              max={600}
              step={10}
              value={settings.procLatencyThresholdMs}
              onChange={(e) =>
                decoderSwitchEngine.updateSettings({
                  procLatencyThresholdMs: Number(e.target.value),
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400 block">Sample Window (s)</span>
            <input
              type="number"
              min={2}
              max={30}
              value={settings.minSampleSec}
              onChange={(e) =>
                decoderSwitchEngine.updateSettings({
                  minSampleSec: Number(e.target.value),
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400 block">Switch Cooldown (s)</span>
            <input
              type="number"
              min={6}
              max={120}
              value={settings.cooldownSec}
              onChange={(e) =>
                decoderSwitchEngine.updateSettings({
                  cooldownSec: Number(e.target.value),
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-xs tabular-nums"
            />
          </label>
        </div>
      </div>

      {/* Live Snapshot Summary of Preserved GPU vs CPU Stats */}
      <div className="p-3.5 rounded-xl bg-zinc-950/75 border border-zinc-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums">
          <span className="flex items-center gap-1.5 text-zinc-300">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            GPU:{" "}
            <strong className="text-emerald-300">
              {state.stats.gpu.sampleCount > 0
                ? `${state.stats.gpu.stutterScore} (${gpuRating.label})`
                : "Untested"}
            </strong>
          </span>
          <span className="flex items-center gap-1.5 text-zinc-300">
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            CPU:{" "}
            <strong className="text-sky-300">
              {state.stats.cpu.sampleCount > 0
                ? `${state.stats.cpu.stutterScore} (${cpuRating.label})`
                : "Untested"}
            </strong>
          </span>
          <span className="text-zinc-400">{cmp.summary}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => decoderSwitchEngine.resetStats("both")}
            className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-300 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>Reset Stats</span>
          </button>
          <button
            type="button"
            onClick={() =>
              decoderSwitchEngine.updateSettings({
                mode: "auto",
                sensitivity: "balanced",
                showTopBarButtons: true,
                pauseBgDecodersOnStutter: true,
              })
            }
            className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-300 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Defaults</span>
          </button>
        </div>
      </div>
    </div>
  );
};
