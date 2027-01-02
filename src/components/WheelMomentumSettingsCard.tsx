import React, { useState } from "react";
import { Globe, ZoomIn, Film, RotateCcw, Gauge, Wind, VolumeX } from "lucide-react";
import {
  DEFAULT_WHEEL_PHYSICS_CONFIG,
  WheelAxisPhysics,
  WheelPhysicsAxis,
  computeWheelAccelMultiplier,
  resetAllWheelPhysics,
  resetWheelPhysicsProfile,
  saveWheelPhysicsProfile,
  useWheelPhysicsConfig,
} from "../wheelPhysicsSettings";

const AXIS_META: Record<
  WheelPhysicsAxis,
  {
    label: string;
    shortLabel: string;
    description: string;
    icon: React.ReactNode;
    accentText: string;
    accentBg: string;
    accentBorder: string;
    accentSlider: string;
  }
> = {
  map: {
    label: "Map & 3D Globe Zoom",
    shortLabel: "Map",
    description:
      "Applies to 2D Map and 3D Globe mouse-wheel zooming. Slow clicks keep single-step precision; fast spins accelerate exponentially and flicks glide smoothly.",
    icon: <Globe className="w-4 h-4" />,
    accentText: "text-emerald-300",
    accentBg: "bg-emerald-500/15",
    accentBorder: "border-emerald-500/50",
    accentSlider: "accent-emerald-500",
  },
  zoom: {
    label: "Player Video & Photo Zoom",
    shortLabel: "Zoom",
    description:
      "Applies to viewport wheel zoom and the Zoom slider wheel. Wheel zoom stops at 1.0x and resets to center; use the Advanced Zoom menu to zoom smaller than 1.0x.",
    icon: <ZoomIn className="w-4 h-4" />,
    accentText: "text-blue-300",
    accentBg: "bg-blue-500/15",
    accentBorder: "border-blue-500/50",
    accentSlider: "accent-blue-500",
  },
  scrub: {
    label: "Timeline & Frame Scrub",
    shortLabel: "Scrub",
    description:
      "Applies to mouse-wheel scrubbing across video frames and timeline time. Gentle notches step cleanly; rapid spins accelerate and heavy flicks coast to a stop.",
    icon: <Film className="w-4 h-4" />,
    accentText: "text-amber-300",
    accentBg: "bg-amber-500/15",
    accentBorder: "border-amber-500/50",
    accentSlider: "accent-amber-500",
  },
};

function glideFeelLabel(friction: number): string {
  if (friction >= 0.955) return "Very Heavy Flywheel";
  if (friction >= 0.93) return "Heavy Audio Wheel";
  if (friction >= 0.895) return "Balanced Glide";
  if (friction >= 0.85) return "Snappy Coast";
  return "Tight Stop";
}

function estimateCoastMs(friction: number, strength: number): number {
  const frames = Math.log(0.015 / Math.max(0.25, strength)) / Math.log(friction);
  return Math.max(0, Math.round((frames / 60) * 1000));
}

export const WheelMomentumSettingsCard: React.FC = () => {
  const config = useWheelPhysicsConfig();
  const [selectedAxis, setSelectedAxis] = useState<WheelPhysicsAxis>("map");

  const profile: WheelAxisPhysics = config[selectedAxis];
  const defaults: WheelAxisPhysics = DEFAULT_WHEEL_PHYSICS_CONFIG[selectedAxis];
  const meta = AXIS_META[selectedAxis];

  const update = (patch: Partial<WheelAxisPhysics>) => {
    saveWheelPhysicsProfile(selectedAxis, patch);
  };

  const sampleRates = [
    { label: "Slow (1.5/s)", rate: 1.5 },
    { label: "Medium (4/s)", rate: 4.0 },
    { label: "Fast (8/s)", rate: 8.0 },
    { label: "Flick (14/s)", rate: 14.0 },
  ];

  const estGlideMs = profile.enabled && profile.momentumEnabled
    ? estimateCoastMs(profile.friction, profile.momentumStrength)
    : 0;

  return (
    <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5 font-group-hover-highlight">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Gauge className="w-4 h-4 text-emerald-400" />
            <span>Wheel Momentum &amp; Acceleration</span>
          </h3>
          <p className="text-xs text-zinc-400 mt-1 max-w-2xl">
            Tune mouse-wheel feel independently for Map, Player Zoom, and Scrub. Slow clicks keep
            the normal rate, faster spins ramp up exponentially, and quick flicks carry heavy-wheel
            coasting momentum.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-950/70 border border-zinc-800 text-[10px] font-mono text-zinc-400">
            <VolumeX className="w-3 h-3 text-zinc-500" />
            <span>Volume wheel excluded</span>
          </span>
          <button
            type="button"
            onClick={() => resetAllWheelPhysics()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-pointer transition-colors"
            title="Reset Map, Zoom, and Scrub wheel physics to defaults"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset All</span>
          </button>
        </div>
      </div>

      {/* Axis Selector Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {(["map", "zoom", "scrub"] as WheelPhysicsAxis[]).map((axis) => {
          const item = AXIS_META[axis];
          const p = config[axis];
          const active = selectedAxis === axis;
          return (
            <button
              key={axis}
              type="button"
              onClick={() => setSelectedAxis(axis)}
              className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                active
                  ? `${item.accentBg} ${item.accentBorder} ${item.accentText} shadow-sm`
                  : "bg-zinc-950/50 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
              }`}
            >
              <span className="flex items-center gap-2 text-xs font-mono font-semibold">
                {item.icon}
                <span>{item.shortLabel}</span>
              </span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                  p.enabled
                    ? active
                      ? "bg-black/30 text-white"
                      : "bg-zinc-800 text-emerald-400"
                    : "bg-zinc-900 text-zinc-500"
                }`}
              >
                {p.enabled ? "ON" : "OFF"}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Axis Panel */}
      <div className="bg-zinc-950/60 border border-zinc-800/90 rounded-xl p-4 space-y-5">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h4 className={`text-xs font-bold font-mono uppercase tracking-wider flex items-center gap-2 ${meta.accentText}`}>
              {meta.icon}
              <span>{meta.label}</span>
            </h4>
            <p className="text-[11px] text-zinc-400 mt-1 max-w-xl">{meta.description}</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-mono text-zinc-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={profile.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
                className={`w-3.5 h-3.5 rounded ${meta.accentSlider} cursor-pointer`}
              />
              <span>Enabled</span>
            </label>
            <button
              type="button"
              onClick={() => resetWheelPhysicsProfile(selectedAxis)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-300 cursor-pointer transition-colors"
              title={`Reset ${meta.shortLabel} settings to defaults`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Controls Grid */}
        <div
          className={`grid grid-cols-1 md:grid-cols-2 gap-4 transition-opacity ${
            profile.enabled ? "opacity-100" : "opacity-45 pointer-events-none"
          }`}
        >
          {/* Left: Exponential Acceleration */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-semibold text-zinc-200 flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-zinc-400" />
                <span>Exponential Acceleration</span>
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={profile.accelEnabled}
                  onChange={(e) => update({ accelEnabled: e.target.checked })}
                  className={`w-3.5 h-3.5 rounded ${meta.accentSlider} cursor-pointer`}
                />
                <span>{profile.accelEnabled ? "Active" : "Off"}</span>
              </label>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-zinc-400">Base Step Rate (Slow Clicks)</span>
                <span className="text-zinc-100">{profile.baseMultiplier.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={3.0}
                step={0.05}
                value={profile.baseMultiplier}
                onChange={(e) => update({ baseMultiplier: parseFloat(e.target.value) })}
                className={`w-full ${meta.accentSlider} cursor-pointer`}
              />
              <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                <span>0.25x (finer)</span>
                <span>Default {defaults.baseMultiplier.toFixed(2)}x</span>
                <span>3.0x (faster)</span>
              </div>
            </div>

            <div
              className={`space-y-3 transition-opacity ${
                profile.accelEnabled ? "opacity-100" : "opacity-45 pointer-events-none"
              }`}
            >
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-zinc-400">Acceleration Curve</span>
                  <span className="text-zinc-100">{profile.accelStrength.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={3.0}
                  step={0.05}
                  value={profile.accelStrength}
                  onChange={(e) => update({ accelStrength: parseFloat(e.target.value) })}
                  className={`w-full ${meta.accentSlider} cursor-pointer`}
                />
                <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                  <span>Gentle</span>
                  <span>Default {defaults.accelStrength.toFixed(2)}</span>
                  <span>Aggressive</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-zinc-400">Max Burst Multiplier</span>
                  <span className="text-zinc-100">{profile.maxAccelMultiplier.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={20.0}
                  step={0.5}
                  value={profile.maxAccelMultiplier}
                  onChange={(e) => update({ maxAccelMultiplier: parseFloat(e.target.value) })}
                  className={`w-full ${meta.accentSlider} cursor-pointer`}
                />
                <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                  <span>1.5x</span>
                  <span>Default {defaults.maxAccelMultiplier.toFixed(1)}x</span>
                  <span>20x</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Heavy-Wheel Momentum / Coasting */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-semibold text-zinc-200 flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-zinc-400" />
                <span>Heavy-Wheel Momentum</span>
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={profile.momentumEnabled}
                  onChange={(e) => update({ momentumEnabled: e.target.checked })}
                  className={`w-3.5 h-3.5 rounded ${meta.accentSlider} cursor-pointer`}
                />
                <span>{profile.momentumEnabled ? "Active" : "Off"}</span>
              </label>
            </div>

            <div
              className={`space-y-3 transition-opacity ${
                profile.momentumEnabled ? "opacity-100" : "opacity-45 pointer-events-none"
              }`}
            >
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-zinc-400">Momentum Throw Strength</span>
                  <span className="text-zinc-100">{profile.momentumStrength.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={2.4}
                  step={0.05}
                  value={profile.momentumStrength}
                  onChange={(e) => update({ momentumStrength: parseFloat(e.target.value) })}
                  className={`w-full ${meta.accentSlider} cursor-pointer`}
                />
                <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                  <span>Subtle</span>
                  <span>Default {defaults.momentumStrength.toFixed(2)}x</span>
                  <span>Strong</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-zinc-400">Wheel Weight / Glide</span>
                  <span className="text-zinc-100">
                    {glideFeelLabel(profile.friction)} ({Math.round(profile.friction * 100)}%)
                  </span>
                </div>
                <input
                  type="range"
                  min={0.82}
                  max={0.97}
                  step={0.005}
                  value={profile.friction}
                  onChange={(e) => update({ friction: parseFloat(e.target.value) })}
                  className={`w-full ${meta.accentSlider} cursor-pointer`}
                />
                <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                  <span>Quick stop</span>
                  <span>~{estGlideMs} ms coast</span>
                  <span>Long spin</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-zinc-400">Flick Trigger Speed</span>
                  <span className="text-zinc-100">{profile.flickMinRate.toFixed(1)} clicks/s</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={10.0}
                  step={0.1}
                  value={profile.flickMinRate}
                  onChange={(e) => update({ flickMinRate: parseFloat(e.target.value) })}
                  className={`w-full ${meta.accentSlider} cursor-pointer`}
                />
                <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                  <span>Easy coast</span>
                  <span>Default {defaults.flickMinRate.toFixed(1)}/s</span>
                  <span>Fast flicks only</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Response Curve Preview */}
        <div className="bg-zinc-900/40 border border-zinc-800/70 rounded-xl px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
            <span>Calculated Step Multiplier by Wheel Speed</span>
            <span className={meta.accentText}>
              {profile.enabled
                ? profile.accelEnabled
                  ? `Exponential up to ${profile.maxAccelMultiplier.toFixed(1)}x`
                  : `Constant ${profile.baseMultiplier.toFixed(2)}x`
                : "Original linear behavior"}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {sampleRates.map((s) => {
              const mult = computeWheelAccelMultiplier(s.rate, profile);
              const pct = Math.max(6, Math.min(100, (mult / Math.max(2, profile.maxAccelMultiplier)) * 100));
              return (
                <div key={s.label} className="space-y-1">
                  <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        selectedAxis === "map"
                          ? "bg-emerald-500"
                          : selectedAxis === "zoom"
                            ? "bg-blue-500"
                            : "bg-amber-500"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[9px] font-mono">
                    <span className="text-zinc-500 truncate">{s.label}</span>
                    <span className="text-zinc-200 font-semibold">{mult.toFixed(1)}x</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
