import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Check,
  Clock,
  Compass,
  FolderCheck,
  Globe,
  MapPin,
  Minimize2,
  Maximize2,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";

export interface MapBuildProgressState {
  isOpen: boolean;
  isMinimized: boolean;
  stageIndex: number; // 0: Hydrate Albums, 1: Extract GPS, 2: Match Locations, 3: Cluster Pins, 4: Ready
  stageLabel: string;
  percent: number;
  processed: number;
  total: number;
  realFound: number;
  calcFound: number;
  albumsLoaded: number;
  albumsTotal: number;
  detailText?: string;
  errorText?: string | null;
  startedAt: number;
}

interface MapBuildingOverlayProps {
  state: MapBuildProgressState;
  versionLabel?: string;
  onToggleMinimize?: () => void;
  onRetry?: () => void;
}

const STAGES = [
  { label: "Hydrate Albums", icon: FolderCheck },
  { label: "Extract GPS", icon: MapPin },
  { label: "Match Locations", icon: Compass },
  { label: "Cluster Pins", icon: Globe },
];

// Stylized simplified continental outlines in 320x128 SVG space
const CONTINENT_PATHS = [
  // North America
  "M 28 24 L 62 18 L 86 26 L 94 42 L 78 52 L 66 56 L 62 66 L 52 62 L 42 46 L 26 38 Z",
  // South America
  "M 68 68 L 84 68 L 96 80 L 90 102 L 78 118 L 70 114 L 72 90 L 64 78 Z",
  // Europe
  "M 140 22 L 168 18 L 182 26 L 176 42 L 154 46 L 140 38 Z",
  // Africa
  "M 142 48 L 174 48 L 190 64 L 184 88 L 168 108 L 156 102 L 152 78 L 138 64 Z",
  // Asia
  "M 182 20 L 244 16 L 284 28 L 280 54 L 256 66 L 236 68 L 214 58 L 190 50 L 180 34 Z",
  // Australia
  "M 248 82 L 278 80 L 288 94 L 276 108 L 250 104 L 244 92 Z",
];

// Progressive pin landmarks across continents (reveal threshold in 0..100%)
const MAP_NODES: Array<{ x: number; y: number; threshold: number; calc?: boolean }> = [
  { x: 48, y: 34, threshold: 8 },
  { x: 74, y: 38, threshold: 15 },
  { x: 60, y: 48, threshold: 22, calc: true },
  { x: 80, y: 84, threshold: 28 },
  { x: 76, y: 98, threshold: 35, calc: true },
  { x: 152, y: 32, threshold: 42 },
  { x: 168, y: 36, threshold: 48 },
  { x: 160, y: 62, threshold: 55 },
  { x: 170, y: 86, threshold: 62, calc: true },
  { x: 204, y: 38, threshold: 68 },
  { x: 232, y: 44, threshold: 75 },
  { x: 256, y: 36, threshold: 82 },
  { x: 266, y: 50, threshold: 88, calc: true },
  { x: 264, y: 94, threshold: 94 },
];

export const MapBuildingOverlay: React.FC<MapBuildingOverlayProps> = ({
  state,
  versionLabel,
  onToggleMinimize,
  onRetry,
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!state.isOpen) {
      setElapsedMs(0);
      return;
    }
    const tick = () => setElapsedMs(Math.max(0, Date.now() - state.startedAt));
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [state.isOpen, state.startedAt]);

  const pct = Math.max(0, Math.min(100, Math.round(state.percent)));
  const elapsedSec = (elapsedMs / 1000).toFixed(1);
  const hasError = Boolean(state.errorText);
  const isDone = !hasError && (state.stageIndex >= 4 || pct >= 100);
  const clipWidth = (pct / 100) * 320;

  // Compact floating banner when user chooses to browse early
  if (state.isOpen && state.isMinimized) {
    return (
      <div className="absolute top-3 right-3 z-40 rounded-xl border border-emerald-500/40 bg-zinc-950/92 backdrop-blur-md shadow-2xl px-3 py-2 flex items-center gap-3 text-xs font-mono">
        <Globe className={`w-4 h-4 text-emerald-400 shrink-0 ${!isDone ? "animate-spin" : ""}`} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-zinc-200 font-semibold truncate">{state.stageLabel}</span>
            <span className="text-emerald-300 font-bold tabular-nums">{pct}%</span>
          </div>
          <div className="mt-1 h-1 w-40 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        {onToggleMinimize && (
          <button
            type="button"
            onClick={onToggleMinimize}
            className="p-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
            title="Expand map build progress"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <AnimatePresence>
      {state.isOpen && !state.isMinimized && (
        <motion.div
          key="map-build-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="absolute inset-0 z-40 flex items-center justify-center bg-zinc-950/82 backdrop-blur-md p-4 select-none"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.97, opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="w-full max-w-2xl rounded-2xl border border-emerald-500/35 bg-zinc-950/95 shadow-[0_24px_80px_rgba(0,0,0,0.85),0_0_42px_rgba(16,185,129,0.12)] overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                    hasError
                      ? "border-red-500/40 bg-red-500/10"
                      : "border-emerald-500/40 bg-emerald-500/10"
                  }`}
                >
                  {hasError ? (
                    <AlertTriangle className="w-5 h-5 text-red-400" />
                  ) : isDone ? (
                    <Check className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <Globe className="w-5 h-5 text-emerald-400 animate-spin" style={{ animationDuration: "5s" }} />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-sm font-bold tracking-wider uppercase ${
                        hasError ? "text-red-300" : "text-emerald-300"
                      }`}
                    >
                      {hasError ? "Map Build Interrupted" : isDone ? "World Map Ready" : "Building World Map"}
                    </span>
                    {versionLabel && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-400 border border-zinc-700/70">
                        {versionLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 font-mono truncate tabular-nums">
                    {state.albumsTotal > 0
                      ? `Albums synced: ${state.albumsLoaded.toLocaleString()} / ${state.albumsTotal.toLocaleString()}`
                      : "Preparing spatial GPS index"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="flex items-center gap-1.5 font-mono text-xs text-zinc-400">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="tabular-nums text-zinc-200">{elapsedSec}s</span>
                </div>
                {onToggleMinimize && !hasError && (
                  <button
                    type="button"
                    onClick={onToggleMinimize}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-mono cursor-pointer transition-colors"
                    title="Minimize overlay while map continues building in the background"
                  >
                    <Minimize2 className="w-3 h-3" />
                    <span>Minimize</span>
                  </button>
                )}
              </div>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* 4-Stage Pipeline */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {STAGES.map((st, idx) => {
                  const Icon = st.icon;
                  const completed = !hasError && (state.stageIndex > idx || isDone);
                  const current = !hasError && !isDone && state.stageIndex === idx;
                  return (
                    <div
                      key={st.label}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border font-mono text-[11px] transition-colors ${
                        completed
                          ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                          : current
                            ? "bg-cyan-950/40 border-cyan-500/50 text-cyan-200 shadow-[0_0_16px_rgba(6,182,212,0.18)]"
                            : "bg-zinc-900/50 border-zinc-800/70 text-zinc-500"
                      }`}
                    >
                      {completed ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${current ? "text-cyan-400 animate-pulse" : "text-zinc-600"}`} />
                      )}
                      <span className="truncate">{st.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Animated Map Progressive Reveal Canvas */}
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="text-zinc-200 truncate">{state.stageLabel}</span>
                  <span className="text-xl leading-none text-emerald-300 font-bold tabular-nums shrink-0">
                    {pct}%
                  </span>
                </div>

                {/* SVG World Map being constructed */}
                <div className="relative h-36 rounded-lg bg-[#050b14] border border-zinc-800/80 overflow-hidden">
                  <svg
                    viewBox="0 0 320 128"
                    preserveAspectRatio="none"
                    className="w-full h-full block"
                    aria-hidden="true"
                  >
                    <defs>
                      <clipPath id="map-build-reveal-clip">
                        <rect x="0" y="0" width={clipWidth} height="128" />
                      </clipPath>
                      <linearGradient id="map-build-land-grad" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.34" />
                        <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.24" />
                      </linearGradient>
                    </defs>

                    {/* Subtle graticule lines */}
                    {[25, 50, 75, 100].map((y) => (
                      <line
                        key={`lat-${y}`}
                        x1="0"
                        y1={y}
                        x2="320"
                        y2={y}
                        stroke="#1e293b"
                        strokeWidth="0.6"
                        strokeDasharray="2 3"
                      />
                    ))}
                    {[40, 80, 120, 160, 200, 240, 280].map((x) => (
                      <line
                        key={`lng-${x}`}
                        x1={x}
                        y1="0"
                        x2={x}
                        y2="128"
                        stroke="#1e293b"
                        strokeWidth="0.6"
                        strokeDasharray="2 3"
                      />
                    ))}

                    {/* Unbuilt blueprint landmasses */}
                    <g fill="#0f172a" stroke="#1e293b" strokeWidth="0.8">
                      {CONTINENT_PATHS.map((d, idx) => (
                        <path key={`bg-${idx}`} d={d} />
                      ))}
                    </g>

                    {/* Illuminated built landmass layer clipped to progress percentage */}
                    <g clipPath="url(#map-build-reveal-clip)">
                      <g fill="url(#map-build-land-grad)" stroke="#34d399" strokeWidth="0.9" strokeOpacity="0.65">
                        {CONTINENT_PATHS.map((d, idx) => (
                          <path key={`fg-${idx}`} d={d} />
                        ))}
                      </g>

                      {/* Connecting flight/route arcs as progress grows */}
                      <path
                        d="M 74 38 Q 112 18 152 32 T 232 44"
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="0.8"
                        strokeOpacity="0.55"
                        strokeDasharray="3 2"
                      />
                      <path
                        d="M 160 62 Q 210 56 264 94"
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="0.7"
                        strokeOpacity="0.45"
                        strokeDasharray="2 3"
                      />
                    </g>

                    {/* Progressive GPS pins illuminating across the globe */}
                    {MAP_NODES.map((node, idx) => {
                      const active = pct >= node.threshold;
                      if (!active) return null;
                      return (
                        <g key={`pin-${idx}`}>
                          <circle
                            cx={node.x}
                            cy={node.y}
                            r="4.2"
                            fill={node.calc ? "#f59e0b" : "#10b981"}
                            fillOpacity="0.22"
                          />
                          <circle
                            cx={node.x}
                            cy={node.y}
                            r="1.9"
                            fill={node.calc ? "#fbbf24" : "#34d399"}
                            stroke="#020617"
                            strokeWidth="0.6"
                          />
                        </g>
                      );
                    })}

                    {/* Progress wavefront line */}
                    {!isDone && !hasError && pct > 0 && pct < 100 && (
                      <line
                        x1={clipWidth}
                        y1="0"
                        x2={clipWidth}
                        y2="128"
                        stroke="#34d399"
                        strokeWidth="1.2"
                        strokeOpacity="0.75"
                      />
                    )}
                  </svg>

                  {/* Sweeping scanbeam */}
                  {!isDone && !hasError && (
                    <motion.div
                      animate={{ x: ["-100%", "300%"] }}
                      transition={{ duration: 1.9, repeat: Infinity, ease: "linear" }}
                      className="pointer-events-none absolute inset-y-0 w-1/4 bg-gradient-to-r from-transparent via-emerald-400/15 to-transparent"
                    />
                  )}
                </div>

                {/* Linear progress bar */}
                <div className="h-2 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                  <motion.div
                    initial={false}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.15, ease: "easeOut" }}
                    className={`h-full rounded-full ${
                      hasError
                        ? "bg-red-500"
                        : "bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400"
                    }`}
                  />
                </div>

                {/* Status & live verified counters */}
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
                  <span className="truncate">
                    {state.errorText ||
                      state.detailText ||
                      "Building spatial index in non-blocking background chunks"}
                  </span>
                  <span className="tabular-nums text-zinc-200 shrink-0">
                    {state.total > 0
                      ? `${state.processed.toLocaleString()} / ${state.total.toLocaleString()} items`
                      : ""}
                  </span>
                </div>

                {/* Plotted summary row */}
                <div className="pt-2 border-t border-zinc-800/70 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]">
                  <div className="flex items-center gap-4">
                    <span className="text-emerald-400 tabular-nums">
                      Real GPS: <strong className="text-emerald-300">{state.realFound.toLocaleString()}</strong>
                    </span>
                    <span className="text-amber-400 tabular-nums">
                      Calculated GPS: <strong className="text-amber-300">{state.calcFound.toLocaleString()}</strong>
                    </span>
                  </div>
                  {hasError && onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Build</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default MapBuildingOverlay;
