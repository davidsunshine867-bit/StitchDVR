import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Cpu,
  Gauge,
  History,
  Move,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  DecoderEngine,
  DecoderRuntimeState,
  DecoderStatsBucket,
  SystemResourceSnapshot,
  computeSideBySideWinner,
  decoderSwitchEngine,
  getDropsPerMinute,
  getStutterRating,
} from "../decoderSwitchEngine";
import { OverlayBounds } from "./DateTimeHudOverlay";
import { safeLocalStorage } from "../utils";

export const RESOURCE_MONITOR_POSITION_STORAGE_KEY = "stitch_dvr_resource_monitor_window_pos";
export const RESOURCE_MONITOR_SIZE_STORAGE_KEY = "stitch_dvr_resource_monitor_size";

const DEFAULT_POS = { xPercent: 26, yPercent: 26 };
const DEFAULT_SIZE = { width: 520, height: 540 };
const MIN_SIZE = { width: 280, height: 200 };

const RESIZE_EDGES = [
  { x: 0, y: -1, className: "inset-x-3 top-0 h-1.5 cursor-ns-resize" },
  { x: 0, y: 1, className: "inset-x-3 bottom-0 h-1.5 cursor-ns-resize" },
  { x: -1, y: 0, className: "inset-y-3 left-0 w-1.5 cursor-ew-resize" },
  { x: 1, y: 0, className: "inset-y-3 right-0 w-1.5 cursor-ew-resize" },
  { x: -1, y: -1, className: "left-0 top-0 w-3 h-3 cursor-nwse-resize" },
  { x: 1, y: -1, className: "right-0 top-0 w-3 h-3 cursor-nesw-resize" },
  { x: -1, y: 1, className: "left-0 bottom-0 w-3 h-3 cursor-nesw-resize" },
] as const;
const MAX_GRAPH_POINTS = 60;

export interface ResourceMonitorHudProps {
  isOpen: boolean;
  /** Its player is on screen in this window. */
  isShown: boolean;
  onClose: () => void;
  decoderState: DecoderRuntimeState;
  onManualOverride: (engine: DecoderEngine) => void;
  onResumeAuto: () => void;
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
}

function fmtVal(v: number | null | undefined, suffix = "", decimals = 0): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "--";
  const rounded = decimals > 0 ? v.toFixed(decimals) : String(Math.round(v));
  return `${rounded}${suffix}`;
}

function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0s";
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

function fmtGb(mb: number | null): string {
  if (typeof mb !== "number" || !Number.isFinite(mb) || mb <= 0) return "--";
  return `${(mb / 1024).toFixed(1)} GB`;
}

function ratingBadgeClass(tone: "emerald" | "amber" | "orange" | "red" | "zinc"): string {
  switch (tone) {
    case "emerald":
      return "bg-emerald-950/70 text-emerald-300 border-emerald-500/40";
    case "amber":
      return "bg-amber-950/70 text-amber-300 border-amber-500/40";
    case "orange":
      return "bg-orange-950/70 text-orange-300 border-orange-500/40";
    case "red":
      return "bg-red-950/70 text-red-300 border-red-500/40";
    default:
      return "bg-zinc-900 text-zinc-400 border-zinc-700";
  }
}

const ScoreSparkline: React.FC<{ data: number[]; color: string }> = ({ data, color }) => {
  if (data.length < 2) {
    return (
      <div className="h-7 rounded bg-zinc-900/70 border border-zinc-800/70 flex items-center justify-center text-[10px] text-zinc-600 font-mono">
        awaiting samples
      </div>
    );
  }
  const w = 160;
  const h = 28;
  const pts = data
    .map((val, i) => {
      const x = (i / Math.max(1, data.length - 1)) * w;
      const y = h - 3 - Math.max(0, Math.min(1, val / 100)) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <div className="h-7 rounded bg-zinc-900/80 border border-zinc-800/80 overflow-hidden">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full h-full block">
        <line x1={0} x2={w} y1={h * 0.5} y2={h * 0.5} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={pts}
        />
      </svg>
    </div>
  );
};

interface CompareCardProps {
  bucket: DecoderStatsBucket;
  isActive: boolean;
  isWinner: boolean;
  isTie: boolean;
  otherBucket: DecoderStatsBucket;
  onReset: () => void;
  onForce: () => void;
}

const DecoderCompareCard: React.FC<CompareCardProps> = ({
  bucket,
  isActive,
  isWinner,
  isTie,
  otherBucket,
  onReset,
  onForce,
}) => {
  const isGpu = bucket.engine === "gpu";
  const rating = getStutterRating(bucket.stutterScore, bucket.sampleCount);
  const dropsPerMin = getDropsPerMinute(bucket);
  const accentText = isGpu ? "text-emerald-300" : "text-sky-300";
  const sparkColor = isGpu ? "#34d399" : "#38bdf8";

  const betterProc =
    bucket.avgProcMs !== null &&
    otherBucket.avgProcMs !== null &&
    bucket.avgProcMs + 8 < otherBucket.avgProcMs;
  const betterDrops =
    bucket.sampleCount >= 3 &&
    otherBucket.sampleCount >= 3 &&
    dropsPerMin < getDropsPerMinute(otherBucket);
  const betterFps =
    bucket.avgFps !== null &&
    otherBucket.avgFps !== null &&
    bucket.avgFps > otherBucket.avgFps + 0.5;

  return (
    <div
      className={`rounded-lg border p-2.5 flex flex-col gap-2 transition-colors ${
        isActive
          ? isGpu
            ? "bg-emerald-950/20 border-emerald-500/60"
            : "bg-sky-950/20 border-sky-500/60"
          : "bg-zinc-950/75 border-zinc-800/90"
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {isGpu ? (
            <Gauge className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          )}
          <span className={`text-[11px] font-bold tracking-wide ${accentText}`}>
            {isGpu ? "GPU (HW)" : "CPU (SW)"}
          </span>
          {isActive && (
            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/10 text-white border border-white/20">
              LIVE
            </span>
          )}
          {isWinner && !isTie && (
            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
              SMOOTHER
            </span>
          )}
          {isTie && bucket.sampleCount >= 3 && (
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
              TIE
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isActive && (
            <button
              type="button"
              onClick={onForce}
              className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer transition-colors"
              title={`Switch to ${isGpu ? "GPU" : "CPU"} decoding now`}
            >
              Use
            </button>
          )}
          <button
            type="button"
            onClick={onReset}
            className="p-0.5 rounded hover:bg-zinc-800 text-zinc-500 hover:text-zinc-200 cursor-pointer transition-colors"
            title={`Reset recorded ${isGpu ? "GPU" : "CPU"} stats`}
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Stutter Score Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-zinc-400">Stutter Score</span>
          <div className="flex items-center gap-1.5">
            <span className={`text-[9px] px-1.5 py-0.2 rounded border font-mono ${ratingBadgeClass(rating.tone)}`}>
              {rating.label}
            </span>
            <strong className="text-zinc-100 tabular-nums font-mono">
              {bucket.sampleCount > 0 ? bucket.stutterScore : "--"}
              <span className="text-zinc-500 font-normal">/100</span>
            </strong>
          </div>
        </div>
        <div className="h-1.5 w-full rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              bucket.stutterScore < 15
                ? "bg-emerald-500"
                : bucket.stutterScore < 35
                  ? "bg-amber-400"
                  : bucket.stutterScore < 60
                    ? "bg-orange-500"
                    : "bg-red-500"
            }`}
            style={{ width: `${bucket.sampleCount > 0 ? Math.max(3, bucket.stutterScore) : 0}%` }}
          />
        </div>
        <ScoreSparkline data={bucket.scoreHistory} color={sparkColor} />
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] font-mono tabular-nums pt-0.5">
        <div className="text-zinc-500">Observed</div>
        <div className="text-right text-zinc-200">
          {fmtDuration(bucket.durationSec)} ({bucket.sampleCount})
        </div>

        <div className="text-zinc-500">Avg / Min FPS</div>
        <div className={`text-right ${betterFps ? "text-emerald-300 font-semibold" : "text-zinc-200"}`}>
          {fmtVal(bucket.avgFps, "", 1)} / {fmtVal(bucket.minFps, "", 0)}
        </div>

        <div className="text-zinc-500">procAvg / Peak</div>
        <div className={`text-right ${betterProc ? "text-emerald-300 font-semibold" : (bucket.avgProcMs ?? 0) >= 250 ? "text-amber-300" : "text-zinc-200"}`}>
          {fmtVal(bucket.avgProcMs, "ms")} / {fmtVal(bucket.peakProcMs, "ms")}
        </div>

        <div className="text-zinc-500">Drops (/min)</div>
        <div className={`text-right ${betterDrops ? "text-emerald-300 font-semibold" : dropsPerMin >= 15 ? "text-red-300" : "text-zinc-200"}`}>
          {bucket.totalDroppedFrames} ({bucket.sampleCount > 0 ? dropsPerMin : "--"}/m)
        </div>

        <div className="text-zinc-500">Bursts / Stalls</div>
        <div className="text-right text-zinc-200">
          {bucket.dropBurstEvents} / {bucket.stallEvents}
        </div>

        <div className="text-zinc-500">Slow / rAF</div>
        <div className="text-right text-zinc-200">
          {bucket.slowdownEvents} / {bucket.rafStallEvents}
        </div>

        <div className="text-zinc-500">Avg GPU / CPU</div>
        <div className="text-right text-zinc-300">
          {fmtVal(bucket.avgGpuUtilPct, "%")} / {fmtVal(bucket.avgCpuUtilPct, "%")}
        </div>
      </div>

      {bucket.lastClipName && (
        <div className="text-[9.5px] text-zinc-500 truncate pt-0.5 border-t border-zinc-800/70" title={bucket.lastClipName}>
          Last: {bucket.lastClipName}
        </div>
      )}
    </div>
  );
};

const ResourceMonitorPanel: React.FC<ResourceMonitorHudProps> = ({
  isOpen,
  onClose,
  decoderState,
  onManualOverride,
  onResumeAuto,
  onBoundsChange,
  isShown,
}) => {
  const [copied, setCopied] = useState(false);
  const [showEventLog, setShowEventLog] = useState(true);

  const [position, setPosition] = useState<{ xPercent: number; yPercent: number }>(() => {
    const saved = safeLocalStorage.getItem(RESOURCE_MONITOR_POSITION_STORAGE_KEY);
    try {
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p.xPercent === "number" && typeof p.yPercent === "number") return p;
      }
    } catch {}
    return DEFAULT_POS;
  });

  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    const saved = safeLocalStorage.getItem(RESOURCE_MONITOR_SIZE_STORAGE_KEY);
    try {
      if (saved) {
        const s = JSON.parse(saved);
        if (typeof s.width === "number" && typeof s.height === "number") {
          return {
            width: Math.max(MIN_SIZE.width, s.width),
            height: Math.max(MIN_SIZE.height, s.height),
          };
        }
      }
    } catch {}
    return DEFAULT_SIZE;
  });

  const [hudDims, setHudDims] = useState<{ w: number; h: number }>({
    w: size.width,
    h: size.height,
  });

  // The panel lies over the whole window, so that the video area does not limit its size. The anchor
  // stays in the player, which is where the bounds are reported for.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const surfaceWin = useSurfaceWindow();
  const [fullscreenEl, setFullscreenEl] = useState<Element | null>(null);
  useEffect(() => {
    const doc = surfaceWin.document;
    const sync = () => setFullscreenEl(doc.fullscreenElement);
    sync();
    doc.addEventListener("fullscreenchange", sync);
    return () => doc.removeEventListener("fullscreenchange", sync);
  }, [surfaceWin]);
  const layerHost =
    fullscreenEl && anchor && fullscreenEl.contains(anchor) && !fullscreenEl.contains(surfacePortalTarget(surfaceWin))
      ? fullscreenEl
      : surfacePortalTarget(surfaceWin);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const isResizingRef = useRef(false);

  useEffect(() => {
    decoderSwitchEngine.setMonitorOpen(isOpen);
    return () => {
      if (isOpen) decoderSwitchEngine.setMonitorOpen(false);
    };
  }, [isOpen]);

  useEffect(() => {
    safeLocalStorage.setItem(RESOURCE_MONITOR_POSITION_STORAGE_KEY, JSON.stringify(position));
  }, [position]);

  useEffect(() => {
    safeLocalStorage.setItem(RESOURCE_MONITOR_SIZE_STORAGE_KEY, JSON.stringify(size));
  }, [size]);

  const reportBounds = useCallback(() => {
    const player = anchor?.parentElement;
    if (!isOpen || !isShown || !containerRef.current || !player) {
      onBoundsChange?.(null);
      return;
    }
    const parentRect = player.getBoundingClientRect();
    const elemRect = containerRef.current.getBoundingClientRect();
    const leftPx = elemRect.left - parentRect.left;
    const topPx = elemRect.top - parentRect.top;
    if (elemRect.width > 0 && elemRect.height > 0) {
      setHudDims((prev) =>
        Math.abs(prev.w - elemRect.width) < 2 && Math.abs(prev.h - elemRect.height) < 2
          ? prev
          : { w: elemRect.width, h: elemRect.height },
      );
    }
    const isBesidePlayer =
      elemRect.right <= parentRect.left ||
      elemRect.left >= parentRect.right ||
      elemRect.bottom <= parentRect.top ||
      elemRect.top >= parentRect.bottom;
    if (isBesidePlayer) {
      onBoundsChange?.(null);
      return;
    }
    onBoundsChange?.({
      isOpen: true,
      top: Math.max(0, topPx),
      bottom: Math.max(0, topPx + elemRect.height),
      left: Math.max(0, leftPx),
      right: Math.max(0, parentRect.width - (leftPx + elemRect.width)),
      isRightSide: leftPx + elemRect.width / 2 > parentRect.width / 2,
    });
  }, [isOpen, isShown, anchor, onBoundsChange]);

  useEffect(() => {
    if (!isOpen || !isShown) {
      onBoundsChange?.(null);
      return;
    }
    reportBounds();
    const el = containerRef.current;
    const ro = el ? new ResizeObserver(reportBounds) : null;
    if (el && ro) ro.observe(el);
    if (anchor?.parentElement && ro) ro.observe(anchor.parentElement);
    window.addEventListener("resize", reportBounds);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", reportBounds);
    };
  }, [isOpen, isShown, anchor, layerHost, reportBounds, position, size, onBoundsChange]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".no-drag-rm, button, input, select, label")) return;
    e.preventDefault();
    e.stopPropagation();

    const el = containerRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    isDraggingRef.current = true;
    const parentRect = parent.getBoundingClientRect();
    const elemRect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = elemRect.left - parentRect.left;
    const startTop = elemRect.top - parentRect.top;
    const maxLeft = Math.max(8, parentRect.width - elemRect.width - 8);
    const maxTop = Math.max(8, parentRect.height - elemRect.height - 8);

    const onMove = (ev: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const cl = Math.max(8, Math.min(maxLeft, startLeft + (ev.clientX - startX)));
      const ct = Math.max(8, Math.min(maxTop, startTop + (ev.clientY - startY)));
      setPosition({
        xPercent: parentRect.width > 0 ? (cl / parentRect.width) * 100 : DEFAULT_POS.xPercent,
        yPercent: parentRect.height > 0 ? (ct / parentRect.height) * 100 : DEFAULT_POS.yPercent,
      });
    };

    const onUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      reportBounds();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // The panel fills whatever space it is in; only that space limits its size.
  const handleResizeStart = (e: React.MouseEvent, edgeX: -1 | 0 | 1, edgeY: -1 | 0 | 1) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = containerRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    isResizingRef.current = true;
    const win = el.ownerDocument.defaultView || window;
    const parentRect = parent.getBoundingClientRect();
    const elemRect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = elemRect.left - parentRect.left;
    const startTop = elemRect.top - parentRect.top;
    const maxW = parentRect.width - 16;
    const maxH = parentRect.height - 16;
    const clampW = (w: number, max: number) => Math.round(Math.max(MIN_SIZE.width, Math.min(max, w)));
    const clampH = (h: number, max: number) => Math.round(Math.max(MIN_SIZE.height, Math.min(max, h)));

    const onMove = (ev: MouseEvent) => {
      if (!isResizingRef.current) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const width =
        edgeX === 0
          ? elemRect.width
          : edgeX > 0
            ? clampW(elemRect.width + dx, maxW)
            : clampW(elemRect.width - dx, startLeft + elemRect.width - 8);
      const height =
        edgeY === 0
          ? elemRect.height
          : edgeY > 0
            ? clampH(elemRect.height + dy, maxH)
            : clampH(elemRect.height - dy, startTop + elemRect.height - 8);
      setSize({ width: Math.round(width), height: Math.round(height) });
      setHudDims({ w: width, h: height });
      // The left and top edges move the panel, and it is also pushed back when it grows past the far edge.
      const left = edgeX < 0 ? startLeft + elemRect.width - width : startLeft;
      const top = edgeY < 0 ? startTop + elemRect.height - height : startTop;
      setPosition({
        xPercent: (Math.max(8, Math.min(left, parentRect.width - width - 8)) / parentRect.width) * 100,
        yPercent: (Math.max(8, Math.min(top, parentRect.height - height - 8)) / parentRect.height) * 100,
      });
    };

    const onUp = () => {
      isResizingRef.current = false;
      win.removeEventListener("mousemove", onMove);
      win.removeEventListener("mouseup", onUp);
      reportBounds();
    };

    win.addEventListener("mousemove", onMove);
    win.addEventListener("mouseup", onUp);
  };

  const comparison = useMemo(
    () => computeSideBySideWinner(decoderState.stats.gpu, decoderState.stats.cpu),
    [decoderState.stats.gpu, decoderState.stats.cpu],
  );

  const handleCopyReport = () => {
    const text = decoderSwitchEngine.buildComparisonReport();
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }).catch(() => {});
    }
  };

  if (!isOpen || !isShown) return null;

  const history = decoderState.resourceHistory;
  const latest: SystemResourceSnapshot | null = decoderState.latestResource;
  const chartW = Math.max(240, hudDims.w - 36);
  // The graph takes most of the height the panel gains.
  const chartH = Math.round(88 + Math.max(0, hudDims.h - DEFAULT_SIZE.height) * 0.7);

  const buildPctLine = (getter: (s: SystemResourceSnapshot) => number | null): string => {
    if (history.length < 2) return "";
    const pts: string[] = [];
    for (let i = 0; i < history.length; i++) {
      const val = getter(history[i]);
      if (val === null || !Number.isFinite(val)) continue;
      const x = (i / Math.max(1, MAX_GRAPH_POINTS - 1)) * chartW;
      const y = chartH - 5 - (Math.max(0, Math.min(100, val)) / 100) * (chartH - 10);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  const buildProcLine = (): string => {
    if (history.length < 2) return "";
    const pts: string[] = [];
    for (let i = 0; i < history.length; i++) {
      const val = history[i].procAvgMs;
      if (val === null || !Number.isFinite(val)) continue;
      const x = (i / Math.max(1, MAX_GRAPH_POINTS - 1)) * chartW;
      // Scale 0..600ms across chart height so spikes like 583ms jump off the page
      const y = chartH - 5 - Math.max(0, Math.min(1, val / 600)) * (chartH - 10);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  const gpuLine = buildPctLine((s) => s.gpuUsagePct);
  const cpuLine = buildPctLine((s) => s.cpuUsagePct);
  const procLine = buildProcLine();
  const isMovedOrResized =
    Math.abs(position.xPercent - DEFAULT_POS.xPercent) > 0.5 ||
    Math.abs(position.yPercent - DEFAULT_POS.yPercent) > 0.5 ||
    Math.abs(size.width - DEFAULT_SIZE.width) > 6 ||
    Math.abs(size.height - DEFAULT_SIZE.height) > 6;

  const sourceLabel =
    latest?.source === "tauri-native"
      ? "Native Win32 + NVML"
      : latest?.source === "server-api"
        ? "Host OS Probe"
        : "Browser Telemetry";

  const ab = decoderState.abTest;
  const abPct = ab.active
    ? Math.min(
        100,
        Math.round(
          (((ab.phase === "phase2" ? ab.phaseDurationSec : 0) + ab.elapsedSec) /
            (ab.phaseDurationSec * 2)) *
            100,
        ),
      )
    : 0;

  const panel = (
    <div
      ref={containerRef}
      data-resource-monitor="true"
      data-font-group="player_overlays"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={handleMouseDown}
      className="resource-monitor-hud absolute pointer-events-auto select-none rounded-xl bg-zinc-950/92 border border-zinc-700/90 backdrop-blur-md text-zinc-100 shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col max-w-[calc(100%-16px)] max-h-[calc(100%-16px)]"
      style={{
        left: `max(8px, min(${position.xPercent}%, calc(100% - ${Math.ceil(hudDims.w) + 8}px)))`,
        top: `max(8px, min(${position.yPercent}%, calc(100% - ${Math.ceil(hudDims.h) + 8}px)))`,
        width: `${size.width}px`,
        height: `${size.height}px`,
      }}
    >
      {/* Header / Drag Handle */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800/90 bg-zinc-900/75 cursor-move shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Move className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-bold tracking-tight text-white truncate">
            Resource Monitor
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-400 border border-zinc-700/80 whitespace-nowrap">
            {sourceLabel}
          </span>
        </div>

        <div className="flex items-center gap-1 no-drag-rm shrink-0">
          <button
            type="button"
            onClick={handleCopyReport}
            className="px-2 py-1 rounded bg-zinc-800/90 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-mono text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
            title="Copy GPU vs CPU stutter comparison report to clipboard"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          {isMovedOrResized && (
            <button
              type="button"
              onClick={() => {
                setPosition(DEFAULT_POS);
                setSize(DEFAULT_SIZE);
              }}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-500 hover:text-zinc-200 cursor-pointer transition-colors"
              title="Reset Resource Monitor position & size"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer transition-colors"
            title="Close Resource Monitor"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-3 no-drag-rm">
        {/* Live Mode & Quick Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-zinc-900/90 p-1 rounded-lg border border-zinc-800">
            <button
              type="button"
              onClick={onResumeAuto}
              className={`px-2 py-1 rounded text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                decoderState.settings.mode === "auto" && !decoderState.isManualOverride
                  ? "bg-purple-600/80 text-white shadow-[0_0_8px_rgba(147,51,234,0.45)]"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Automatically pick the least-stutter decoder between GPU and CPU"
            >
              <Sparkles className="w-3 h-3" />
              AUTO
            </button>
            <button
              type="button"
              onClick={() => onManualOverride("cpu")}
              className={`px-2 py-1 rounded text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                decoderState.activeEngine === "cpu"
                  ? "bg-sky-600/85 text-white shadow-[0_0_8px_rgba(2,132,199,0.5)]"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Force CPU (Software) decoding override"
            >
              <Cpu className="w-3 h-3" />
              CPU
            </button>
            <button
              type="button"
              onClick={() => onManualOverride("gpu")}
              className={`px-2 py-1 rounded text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                decoderState.activeEngine === "gpu"
                  ? "bg-emerald-600/85 text-white shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Force GPU (Hardware) decoding override"
            >
              <Gauge className="w-3 h-3" />
              GPU
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {ab.active ? (
              <button
                type="button"
                onClick={() => decoderSwitchEngine.cancelAbTest()}
                className="px-2 py-1 rounded-lg bg-amber-600/80 hover:bg-amber-500 text-white text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Square className="w-2.5 h-2.5" />
                Stop A/B ({abPct}%)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => decoderSwitchEngine.startAbTest(15)}
                className="px-2 py-1 rounded-lg bg-indigo-600/75 hover:bg-indigo-500 border border-indigo-400/50 text-white text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer"
                title="Tests current decoder for 15s, switches to the other for 15s, and selects the smoother one"
              >
                <Play className="w-2.5 h-2.5" />
                15s A/B Test
              </button>
            )}
            <button
              type="button"
              onClick={() => decoderSwitchEngine.resetStats("both")}
              className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-mono flex items-center gap-1 cursor-pointer"
              title="Reset recorded stats for both GPU and CPU"
            >
              <Trash2 className="w-3 h-3" />
              Reset Both
            </button>
          </div>
        </div>

        {/* Active A/B Progress Banner */}
        {ab.active && (
          <div className="rounded-lg bg-indigo-950/50 border border-indigo-500/50 px-2.5 py-2 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-indigo-200 font-semibold">
                {ab.phase === "phase1" ? "Phase 1/2" : "Phase 2/2"}: {ab.summary}
              </span>
              <span className="text-indigo-300 tabular-nums">{abPct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-900 overflow-hidden">
              <div
                className="h-full bg-indigo-400 transition-all duration-300"
                style={{ width: `${abPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Restart Notice for Full WebView2 Process-Level Switch */}
        {decoderState.requiresRestartForFullDecode && (
          <div className="rounded-lg bg-amber-950/40 border border-amber-500/40 px-2.5 py-1.5 flex items-start gap-2 text-[10px] text-amber-200 leading-snug">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Live offload to <strong>{decoderState.activeEngine.toUpperCase()}</strong> is active (WebGL2 bypass &amp; decode guard). Restart StitchDVR desktop (.exe) to apply WebView2 process-level{" "}
              <strong>{decoderState.restartTargetMode === "cpu" ? "software" : "D3D11 hardware"}</strong> decoder flags.
            </span>
          </div>
        )}

        {/* Live GPU / CPU Utilization Chart */}
        <div className="rounded-lg bg-zinc-900/65 border border-zinc-800/90 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                GPU: {fmtVal(latest?.gpuUsagePct, "%")}
              </span>
              <span className="flex items-center gap-1.5 text-sky-300 font-semibold">
                <span className="w-2 h-2 rounded-full bg-sky-400 inline-block" />
                CPU: {fmtVal(latest?.cpuUsagePct, "%")}
              </span>
              <span className="flex items-center gap-1.5 text-amber-300">
                <span className="w-2 h-0.5 bg-amber-400 inline-block" />
                proc: {fmtVal(latest?.procAvgMs, "ms")}
              </span>
            </div>
            <span className="text-[10px] text-zinc-400">
              {latest && latest.gpuMemUsedMb !== null && latest.gpuMemTotalMb !== null
                ? `VRAM ${fmtGb(latest.gpuMemUsedMb)} / ${fmtGb(latest.gpuMemTotalMb)}`
                : latest && latest.ramUsedMb !== null && latest.ramTotalMb !== null
                  ? `RAM ${fmtGb(latest.ramUsedMb)} / ${fmtGb(latest.ramTotalMb)}`
                  : "60s window"}
            </span>
          </div>

          <div className="w-full h-[88px] rounded bg-zinc-950/90 border border-zinc-800/80 overflow-hidden relative">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} preserveAspectRatio="none" className="w-full h-full block">
              <line x1={0} x2={chartW} y1={chartH * 0.25} y2={chartH * 0.25} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
              <line x1={0} x2={chartW} y1={chartH * 0.5} y2={chartH * 0.5} stroke="rgba(255,255,255,0.08)" strokeWidth={1} />
              <line x1={0} x2={chartW} y1={chartH * 0.75} y2={chartH * 0.75} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
              {gpuLine && (
                <polyline
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={gpuLine}
                />
              )}
              {cpuLine && (
                <polyline
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={cpuLine}
                />
              )}
              {procLine && (
                <polyline
                  fill="none"
                  stroke="rgba(251,191,36,0.8)"
                  strokeWidth={1.5}
                  strokeDasharray="4 2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={procLine}
                />
              )}
            </svg>
            {!gpuLine && !cpuLine && !procLine && (
              <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-zinc-500 px-3 text-center">
                Collecting live telemetry samples...
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-mono text-zinc-500">
            <span className="truncate">
              {latest?.gpuName ? latest.gpuName : latest?.note || "0 to 100% usage · dashed amber = procAvg (0 to 600ms)"}
            </span>
            <span className="shrink-0 text-zinc-400">
              Stutter Now: <strong className={decoderState.currentStutterScore >= decoderState.settings.stutterScoreThreshold ? "text-red-300" : "text-emerald-300"}>{decoderState.currentStutterScore}</strong>
              {decoderState.consecutiveStutterSec > 0
                ? ` (${decoderState.consecutiveStutterSec.toFixed(1)}s/${decoderState.settings.minSampleSec}s)`
                : ""}
            </span>
          </div>
        </div>

        {/* Side-by-Side Comparison Banner */}
        <div className="rounded-lg bg-zinc-900/75 border border-zinc-800 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="font-semibold text-zinc-100 truncate">
              GPU vs CPU Side-by-Side Comparison
            </span>
          </div>
          <span className="text-[10px] font-mono text-emerald-300 shrink-0 text-right">
            {comparison.summary}
          </span>
        </div>

        {/* Preserved Side-by-Side Buckets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <DecoderCompareCard
            bucket={decoderState.stats.gpu}
            otherBucket={decoderState.stats.cpu}
            isActive={decoderState.activeEngine === "gpu"}
            isWinner={comparison.winner === "gpu"}
            isTie={comparison.winner === "tie"}
            onReset={() => decoderSwitchEngine.resetStats("gpu")}
            onForce={() => onManualOverride("gpu")}
          />
          <DecoderCompareCard
            bucket={decoderState.stats.cpu}
            otherBucket={decoderState.stats.gpu}
            isActive={decoderState.activeEngine === "cpu"}
            isWinner={comparison.winner === "cpu"}
            isTie={comparison.winner === "tie"}
            onReset={() => decoderSwitchEngine.resetStats("cpu")}
            onForce={() => onManualOverride("cpu")}
          />
        </div>

        {/* FPS Guard Insight (Catches 24fps vs captureStream 30fps mismatch) */}
        {decoderState.fpsMismatchNote && (
          <div className="rounded-lg bg-sky-950/35 border border-sky-500/35 px-2.5 py-1.5 text-[10px] text-sky-200 font-mono leading-snug">
            FPS Guard: {decoderState.fpsMismatchNote}
          </div>
        )}

        {/* Auto-Switch Event History */}
        <div className="rounded-lg bg-zinc-900/50 border border-zinc-800/80 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowEventLog((v) => !v)}
            className="w-full px-2.5 py-1.5 flex items-center justify-between text-[10.5px] text-zinc-300 hover:bg-zinc-800/50 cursor-pointer"
          >
            <span className="flex items-center gap-1.5 font-semibold">
              <History className="w-3.5 h-3.5 text-zinc-400" />
              Switch Event Log ({decoderState.events.length})
            </span>
            <span className="text-[10px] font-mono text-zinc-500">
              {showEventLog ? "Hide" : "Show"}
            </span>
          </button>
          {showEventLog && (
            <div className="border-t border-zinc-800/80 max-h-28 overflow-y-auto px-2.5 py-1.5 space-y-1 text-[10px] font-mono">
              {decoderState.events.length === 0 ? (
                <div className="text-zinc-500 py-1">
                  No decoder switches yet. Auto-Switch will log every transition here with reason metrics.
                </div>
              ) : (
                [...decoderState.events]
                  .reverse()
                  .map((ev) => (
                    <div key={ev.id} className="text-zinc-300 leading-snug border-b border-zinc-800/40 pb-1 last:border-b-0">
                      <span className="text-zinc-500">
                        [{new Date(ev.timestamp).toLocaleTimeString()}]
                      </span>{" "}
                      <span className={ev.to === "cpu" ? "text-sky-300 font-semibold" : "text-emerald-300 font-semibold"}>
                        {ev.from.toUpperCase()}→{ev.to.toUpperCase()}
                      </span>{" "}
                      <span className="text-zinc-500">({ev.trigger})</span>: {ev.reason}
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>

      {RESIZE_EDGES.map(({ x, y, className }) => (
        <div
          key={`${x},${y}`}
          data-resize-edge={`${x},${y}`}
          onMouseDown={(e) => handleResizeStart(e, x, y)}
          className={`no-drag-rm absolute z-20 ${className}`}
        />
      ))}
      {/* Resize Handle */}
      <div
        role="separator"
        aria-label="Resize Resource Monitor"
        title="Drag corner to resize Resource Monitor"
        onMouseDown={(e) => handleResizeStart(e, 1, 1)}
        className="no-drag-rm absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-zinc-500 hover:text-zinc-200 z-20"
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none">
          <path d="M11 5L5 11M11 9L9 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
  return (
    <>
      <span ref={setAnchor} className="hidden" />
      {createPortal(
        <div className="fixed inset-0 z-[145] pointer-events-none">{panel}</div>,
        layerHost,
      )}
    </>
  );
};

interface PanelBoundaryState {
  error: Error | null;
}

/** Keeps a Resource Monitor error inside the panel instead of replacing the whole app. */
class ResourceMonitorBoundary extends React.Component<
  ResourceMonitorHudProps & { children: React.ReactNode },
  PanelBoundaryState
> {
  public state: PanelBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): PanelBoundaryState {
    return { error };
  }

  // Closing the panel clears the error, so reopening it tries again.
  public static getDerivedStateFromProps(
    props: ResourceMonitorHudProps,
    state: PanelBoundaryState,
  ): PanelBoundaryState | null {
    return state.error && !props.isOpen ? { error: null } : null;
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Resource Monitor error:", error, errorInfo);
    // @ts-ignore
    this.props.onBoundsChange?.(null);
  }

  public render() {
    // @ts-ignore
    const { children, onClose } = this.props;
    if (!this.state.error) return children;
    return (
      <div
        role="alert"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="absolute z-[145] w-80 rounded-xl bg-zinc-950/92 border border-red-900/70 p-3 text-xs text-zinc-200 shadow-2xl"
        style={{ left: `${DEFAULT_POS.xPercent}%`, top: `${DEFAULT_POS.yPercent}%` }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-red-200">Resource Monitor stopped</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            title="Close Resource Monitor"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="mt-1.5 text-zinc-400">Playback is not affected. Close this and open it again to retry.</p>
        <p className="mt-1.5 font-mono text-[10px] text-red-300 break-words select-text">
          {this.state.error.message}
        </p>
      </div>
    );
  }
}

export const ResourceMonitorHud: React.FC<ResourceMonitorHudProps> = (props) => (
  <ResourceMonitorBoundary {...props}>
    <ResourceMonitorPanel {...props} />
  </ResourceMonitorBoundary>
);
