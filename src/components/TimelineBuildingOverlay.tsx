import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Check, Layers, Sparkles, Clock, FolderCheck, ArrowUpDown, LayoutGrid } from "lucide-react";

export interface TimelineBuildProgressState {
  isOpen: boolean;
  albumName: string;
  stageLabel: string;
  stageIndex: number; // 0: Deduplicate, 1: Sort Chronologically, 2: Match Folders, 3: Build Scrub Bar, 4: Ready
  percent: number;
  processed: number;
  total: number;
  dateSpanLabel?: string;
  detailText?: string;
  startedAt: number;
}

interface TimelineBuildingOverlayProps {
  state: TimelineBuildProgressState;
  versionLabel?: string;
}

const STAGES = [
  { label: "Deduplicate", icon: Layers },
  { label: "Sort", icon: ArrowUpDown },
  { label: "Match Folders", icon: FolderCheck },
  { label: "Build Timeline", icon: LayoutGrid },
];

const BAR_SLOTS = 28;

export const TimelineBuildingOverlay: React.FC<TimelineBuildingOverlayProps> = ({
  state,
  versionLabel,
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
  const activeBars = Math.round((pct / 100) * BAR_SLOTS);
  const elapsedSec = (elapsedMs / 1000).toFixed(1);
  const isDone = state.stageIndex >= 4 || pct >= 100;

  return (
    <AnimatePresence>
      {state.isOpen && (
        <motion.div
          key="timeline-build-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 select-none"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.97, opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="w-full max-w-2xl rounded-2xl border border-emerald-500/35 bg-zinc-950/95 shadow-[0_24px_80px_rgba(0,0,0,0.85),0_0_40px_rgba(16,185,129,0.12)] overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl border border-emerald-500/40 bg-emerald-500/10 flex items-center justify-center shrink-0">
                  {isDone ? (
                    <Check className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <Sparkles className="w-5 h-5 text-emerald-400 animate-pulse" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold tracking-wider text-emerald-300 uppercase">
                      {isDone ? "Timeline Ready" : "Building Timeline"}
                    </span>
                    {versionLabel && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-400 border border-zinc-700/70">
                        {versionLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 font-mono truncate">
                    Target: &ldquo;{state.albumName || "Album"}&rdquo;
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 font-mono text-xs text-zinc-400 shrink-0">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span className="tabular-nums text-zinc-200">{elapsedSec}s</span>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 space-y-5">
              {/* Stage Stepper */}
              <div className="grid grid-cols-4 gap-2">
                {STAGES.map((st, idx) => {
                  const Icon = st.icon;
                  const completed = state.stageIndex > idx || isDone;
                  const current = !isDone && state.stageIndex === idx;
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

              {/* Animated Timeline Track Visualization */}
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-zinc-300 truncate">{state.stageLabel}</span>
                  <span className="text-emerald-300 font-bold tabular-nums">{pct}%</span>
                </div>

                {/* Assembling filmstrip / timeline cells */}
                <div className="relative h-12 rounded-lg bg-zinc-950/90 border border-zinc-800/80 p-1.5 flex items-end gap-[3px] overflow-hidden">
                  {Array.from({ length: BAR_SLOTS }).map((_, i) => {
                    const filled = i < activeBars;
                    const leading = !isDone && i === activeBars;
                    const heightPct = 38 + ((i * 37 + 19) % 58);
                    return (
                      <motion.div
                        key={i}
                        initial={false}
                        animate={{
                          opacity: filled ? 1 : leading ? 0.85 : 0.18,
                          scaleY: filled ? 1 : leading ? 0.8 : 0.45,
                        }}
                        transition={{ duration: 0.18 }}
                        style={{ height: `${heightPct}%` }}
                        className={`flex-1 rounded-[3px] origin-bottom ${
                          filled
                            ? i % 3 === 0
                              ? "bg-gradient-to-t from-emerald-600 to-emerald-400"
                              : "bg-gradient-to-t from-cyan-600 to-cyan-300"
                            : leading
                              ? "bg-emerald-300 animate-pulse"
                              : "bg-zinc-700"
                        }`}
                      />
                    );
                  })}

                  {/* Sweeping scanline shimmer */}
                  {!isDone && (
                    <motion.div
                      animate={{ x: ["-100%", "300%"] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }}
                      className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-emerald-400/20 to-transparent"
                    />
                  )}
                </div>

                {/* Linear progress bar */}
                <div className="h-1.5 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                  <motion.div
                    initial={false}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.15, ease: "easeOut" }}
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 font-mono text-[11px] text-zinc-400">
                  <span className="truncate">
                    {state.detailText || "Running in non-blocking background chunks so the UI stays responsive"}
                  </span>
                  <span className="tabular-nums text-zinc-300 shrink-0">
                    {state.total > 0
                      ? `${state.processed.toLocaleString()} / ${state.total.toLocaleString()} items`
                      : ""}
                  </span>
                </div>

                {state.dateSpanLabel && (
                  <div className="pt-1 border-t border-zinc-800/60 flex items-center justify-between font-mono text-[11px]">
                    <span className="text-zinc-500">Timeline Span</span>
                    <span className="text-cyan-300">{state.dateSpanLabel}</span>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default TimelineBuildingOverlay;
