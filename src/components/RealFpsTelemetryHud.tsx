import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Move,
  RotateCcw,
  X,
} from "lucide-react";
import {
  ProgressEtaTracker,
  createProgressEtaTracker,
  formatEstimatedCompletionText,
  updateProgressEtaEstimate,
} from "../rifeExportQueue";
import { LiquidFlowMethod } from "../performanceSettings";
import { OverlayBounds } from "./DateTimeHudOverlay";
import { safeLocalStorage } from "../utils";

export const LiquidFlowIcon: React.FC<{ className?: string }> = ({
  className = "w-4 h-4",
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Leading & trailing keyframe rails */}
    <path
      d="M4 6.5V17.5M20 6.5V17.5"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeOpacity="0.65"
    />
    {/* Optical-flow motion ribbons connecting keyframes */}
    <path
      d="M4 15.5C7.6 15.5 8.4 8.5 12 8.5C15.6 8.5 16.4 15.5 20 15.5"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeOpacity="0.55"
    />
    <path
      d="M4 8.5C7.6 8.5 8.4 15.5 12 15.5C15.6 15.5 16.4 8.5 20 8.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    {/* Synthesized intermediate frame slice */}
    <rect
      x="9.5"
      y="4"
      width="5"
      height="16"
      rx="1.6"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.8"
    />
  </svg>
);

export interface LiquidFlowProgressInfo {
  videoId: string;
  targetFps: number;
  sourceFps?: number;
  durationSec?: number;
  percent: number;
  framesDone?: number;
  framesTotal?: number;
  genFps?: number;
  stage: string;
  message: string;
}

export interface FastFlowTelemetryInfo {
  active: boolean;
  outputFps: number | null;
  sourceFps: number | null;
  error?: string | null;
}

export interface RealFpsTelemetryHudProps {
  enabled: boolean;
  videoElement: HTMLVideoElement | null;
  isPlaying: boolean;
  isPhoto: boolean;
  hasActiveMedia: boolean;
  /** Active LiquidFlow method selected by user */
  liquidFlowMethod?: LiquidFlowMethod;
  /** Live Fast Optical Flow runtime stats when WebGL optical flow is running */
  fastFlowStats?: FastFlowTelemetryInfo | null;
  /** Non-null ONLY when a synthesized RIFE LiquidFlow clip is actively loaded on the <video> element */
  liquidFlowAppliedHz: number | null;
  /** Target FPS configured in LiquidFlow settings (even if not yet synthesized) */
  liquidFlowTargetHz: number | null;
  /** Active synthesis job state if currently processing */
  liquidFlowJob?: LiquidFlowProgressInfo | null;
  /** Error/fallback note if LiquidFlow fell back to native */
  liquidFlowFallbackReason?: string | null;
  /** Bounds callback so player toolbars automatically move out of the way */
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
}

interface FpsSample {
  videoFps: number | null;
  flowFps: number | null;
  displayFps: number | null;
}

const ROLLING_WINDOW_MS = 750;
const GRAPH_HISTORY_LEN = 64;
export const FPS_HUD_POSITION_STORAGE_KEY = "stitch_dvr_fps_hud_position";
export const FPS_HUD_SIZE_STORAGE_KEY = "stitch_dvr_fps_hud_size";
export const PROGRESS_HUD_POSITION_STORAGE_KEY = "stitch_dvr_progress_hud_position";

const DEFAULT_FPS_HUD_POSITION = { xPercent: 1.5, yPercent: 9 };
const DEFAULT_FPS_HUD_SIZE = { width: 348, height: 186 };

export const RealFpsTelemetryHud: React.FC<RealFpsTelemetryHudProps> = ({
  enabled,
  videoElement,
  isPlaying,
  isPhoto,
  hasActiveMedia,
  liquidFlowMethod = "fast",
  fastFlowStats = null,
  liquidFlowAppliedHz,
  liquidFlowTargetHz,
  liquidFlowJob,
  liquidFlowFallbackReason,
  onBoundsChange,
}) => {
  const [videoFpsText, setVideoFpsText] = useState<string>("--");
  const [videoFpsNum, setVideoFpsNum] = useState<number | null>(null);
  const [displayHzText, setDisplayHzText] = useState<string>("--");
  const [displayHzNum, setDisplayHzNum] = useState<number | null>(null);
  const [showGraph, setShowGraph] = useState<boolean>(true);
  const [history, setHistory] = useState<FpsSample[]>([]);

  const [position, setPosition] = useState<{ xPercent: number; yPercent: number }>(() => {
    const saved = safeLocalStorage.getItem(FPS_HUD_POSITION_STORAGE_KEY);
    try {
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed.xPercent === "number" &&
          Number.isFinite(parsed.xPercent) &&
          typeof parsed.yPercent === "number" &&
          Number.isFinite(parsed.yPercent)
        ) {
          return parsed;
        }
      }
    } catch {}
    return DEFAULT_FPS_HUD_POSITION;
  });

  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    const saved = safeLocalStorage.getItem(FPS_HUD_SIZE_STORAGE_KEY);
    try {
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed.width === "number" &&
          Number.isFinite(parsed.width) &&
          typeof parsed.height === "number" &&
          Number.isFinite(parsed.height)
        ) {
          return {
            width: Math.max(264, Math.min(780, parsed.width)),
            height: Math.max(150, Math.min(540, parsed.height)),
          };
        }
      }
    } catch {}
    return DEFAULT_FPS_HUD_SIZE;
  });

  const [hudDims, setHudDims] = useState<{ w: number; h: number }>({
    w: size.width,
    h: showGraph ? size.height : 42,
  });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const isResizingRef = useRef(false);

  const videoSampleTimesRef = useRef<number[]>([]);
  const lastVideoFrameTimeRef = useRef<number>(0);
  const latestVideoFpsRef = useRef<number | null>(null);
  const latestDisplayHzRef = useRef<number | null>(null);
  const latestFastFlowStatsRef = useRef<FastFlowTelemetryInfo | null>(fastFlowStats);
  latestFastFlowStatsRef.current = fastFlowStats;

  useEffect(() => {
    safeLocalStorage.setItem(FPS_HUD_POSITION_STORAGE_KEY, JSON.stringify(position));
  }, [position]);

  useEffect(() => {
    safeLocalStorage.setItem(FPS_HUD_SIZE_STORAGE_KEY, JSON.stringify(size));
  }, [size]);

  const reportBounds = useCallback(() => {
    if (!enabled || !containerRef.current) {
      onBoundsChange?.(null);
      return;
    }
    const parentEl = containerRef.current.parentElement || document.body;
    const parentRect = parentEl.getBoundingClientRect();
    const elemRect = containerRef.current.getBoundingClientRect();
    const leftPx = elemRect.left - parentRect.left;
    const topPx = elemRect.top - parentRect.top;
    const elemWidth = elemRect.width;
    const elemHeight = elemRect.height;
    const isRightSide = leftPx + elemWidth / 2 > parentRect.width / 2;

    if (elemWidth > 0 && elemHeight > 0) {
      setHudDims((prev) =>
        Math.abs(prev.w - elemWidth) < 2 && Math.abs(prev.h - elemHeight) < 2
          ? prev
          : { w: elemWidth, h: elemHeight },
      );
    }

    onBoundsChange?.({
      isOpen: true,
      top: Math.max(0, topPx),
      bottom: Math.max(0, topPx + elemHeight),
      left: Math.max(0, leftPx),
      right: Math.max(0, parentRect.width - (leftPx + elemWidth)),
      isRightSide,
    });
  }, [enabled, onBoundsChange]);

  useEffect(() => {
    if (!enabled) {
      onBoundsChange?.(null);
      return;
    }
    reportBounds();
    const el = containerRef.current;
    const ro = el ? new ResizeObserver(reportBounds) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener("resize", reportBounds);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", reportBounds);
    };
  }, [enabled, reportBounds, position, size, showGraph, onBoundsChange]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".no-drag-fps, button, input, select, label")) return;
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
    const startLeftPx = elemRect.left - parentRect.left;
    const startTopPx = elemRect.top - parentRect.top;

    const maxLeftPx = Math.max(8, parentRect.width - elemRect.width - 8);
    const maxTopPx = Math.max(8, parentRect.height - elemRect.height - 8);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const clampedLeft = Math.max(8, Math.min(maxLeftPx, startLeftPx + dx));
      const clampedTop = Math.max(8, Math.min(maxTopPx, startTopPx + dy));

      const newXPercent =
        parentRect.width > 0 ? (clampedLeft / parentRect.width) * 100 : DEFAULT_FPS_HUD_POSITION.xPercent;
      const newYPercent =
        parentRect.height > 0 ? (clampedTop / parentRect.height) * 100 : DEFAULT_FPS_HUD_POSITION.yPercent;
      setPosition({ xPercent: newXPercent, yPercent: newYPercent });
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      reportBounds();
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = containerRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    isResizingRef.current = true;
    const parentRect = parent.getBoundingClientRect();
    const elemRect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = elemRect.width;
    const startH = elemRect.height;

    const availW = Math.max(264, parentRect.right - elemRect.left - 8);
    const availH = Math.max(150, parentRect.bottom - elemRect.top - 8);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const nextW = Math.round(
        Math.max(264, Math.min(Math.min(780, availW), startW + (moveEvent.clientX - startX))),
      );
      const nextH = showGraph
        ? Math.round(
            Math.max(150, Math.min(Math.min(540, availH), startH + (moveEvent.clientY - startY))),
          )
        : size.height;
      setSize({ width: nextW, height: nextH });
    };

    const onMouseUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      reportBounds();
    };

    document.body.style.cursor = "nwse-resize";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  // Measure actual compositor/display refresh rate via requestAnimationFrame
  useEffect(() => {
    if (!enabled) {
      setDisplayHzText("--");
      setDisplayHzNum(null);
      latestDisplayHzRef.current = null;
      return;
    }

    let rafId = 0;
    const rafTimes: number[] = [];
    let lastEmit = performance.now();

    const tick = (now: number) => {
      rafTimes.push(now);
      const cutoff = now - ROLLING_WINDOW_MS;
      while (rafTimes.length > 0 && rafTimes[0] < cutoff) {
        rafTimes.shift();
      }

      if (now - lastEmit >= 220 && rafTimes.length >= 2) {
        const spanMs = rafTimes[rafTimes.length - 1] - rafTimes[0];
        if (spanMs > 40) {
          const fps = Math.max(1, Math.round(((rafTimes.length - 1) * 1000) / spanMs));
          latestDisplayHzRef.current = fps;
          setDisplayHzNum(fps);
          setDisplayHzText(String(fps));
        }
        lastEmit = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [enabled]);

  // Measure actual decoded VIDEO FPS via requestVideoFrameCallback with getVideoPlaybackQuality fallback
  useEffect(() => {
    videoSampleTimesRef.current = [];
    lastVideoFrameTimeRef.current = 0;

    if (!enabled) {
      setVideoFpsText("--");
      setVideoFpsNum(null);
      latestVideoFpsRef.current = null;
      return;
    }

    if (!hasActiveMedia || isPhoto || !videoElement) {
      const text = isPhoto ? "--" : isPlaying ? "--" : "Paused";
      setVideoFpsText(text);
      setVideoFpsNum(null);
      latestVideoFpsRef.current = null;
      return;
    }

    if (!isPlaying) {
      setVideoFpsText("Paused");
      setVideoFpsNum(null);
      latestVideoFpsRef.current = null;
      return;
    }

    let cancelled = false;
    const anyVideo = videoElement as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, metadata: any) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    if (typeof anyVideo.requestVideoFrameCallback === "function") {
      let rvfcId = 0;
      let lastUpdateUi = 0;

      const onFrame = (now: number) => {
        if (cancelled) return;
        const times = videoSampleTimesRef.current;
        times.push(now);
        lastVideoFrameTimeRef.current = now;
        const cutoff = now - ROLLING_WINDOW_MS;
        while (times.length > 0 && times[0] < cutoff) {
          times.shift();
        }

        if (now - lastUpdateUi >= 180) {
          if (times.length >= 2) {
            const spanMs = times[times.length - 1] - times[0];
            if (spanMs > 40) {
              const fps = Math.max(1, Math.round(((times.length - 1) * 1000) / spanMs));
              latestVideoFpsRef.current = fps;
              setVideoFpsNum(fps);
              setVideoFpsText(String(fps));
            }
          }
          lastUpdateUi = now;
        }

        rvfcId = anyVideo.requestVideoFrameCallback!(onFrame);
      };

      rvfcId = anyVideo.requestVideoFrameCallback(onFrame);

      const stallTimer = window.setInterval(() => {
        if (cancelled) return;
        if (videoElement.paused || videoElement.ended) {
          latestVideoFpsRef.current = null;
          setVideoFpsNum(null);
          setVideoFpsText("Paused");
          return;
        }
        const sinceLast = performance.now() - lastVideoFrameTimeRef.current;
        if (lastVideoFrameTimeRef.current === 0 || sinceLast > 1200) {
          latestVideoFpsRef.current = null;
          setVideoFpsNum(null);
          setVideoFpsText("--");
        }
      }, 250);

      return () => {
        cancelled = true;
        window.clearInterval(stallTimer);
        if (typeof anyVideo.cancelVideoFrameCallback === "function") {
          try {
            anyVideo.cancelVideoFrameCallback(rvfcId);
          } catch {}
        }
      };
    }

    // Fallback: video.getVideoPlaybackQuality() (totalVideoFrames) over elapsed playback time
    const qualityHistory: Array<{ t: number; frames: number }> = [];
    const pollInterval = window.setInterval(() => {
      if (cancelled) return;
      if (videoElement.paused || videoElement.ended) {
        latestVideoFpsRef.current = null;
        setVideoFpsNum(null);
        setVideoFpsText("Paused");
        return;
      }

      const quality =
        typeof videoElement.getVideoPlaybackQuality === "function"
          ? videoElement.getVideoPlaybackQuality()
          : null;
      const totalFrames =
        quality?.totalVideoFrames ??
        (videoElement as any).webkitDecodedFrameCount ??
        0;

      const now = performance.now();
      qualityHistory.push({ t: now, frames: Number(totalFrames) || 0 });
      const cutoff = now - ROLLING_WINDOW_MS;
      while (qualityHistory.length > 2 && qualityHistory[0].t < cutoff) {
        qualityHistory.shift();
      }

      if (qualityHistory.length >= 2) {
        const first = qualityHistory[0];
        const last = qualityHistory[qualityHistory.length - 1];
        const dtSec = (last.t - first.t) / 1000;
        const dFrames = last.frames - first.frames;
        if (dtSec > 0.1 && dFrames > 0) {
          const fps = Math.round(dFrames / dtSec);
          latestVideoFpsRef.current = fps;
          setVideoFpsNum(fps);
          setVideoFpsText(String(fps));
        } else {
          latestVideoFpsRef.current = null;
          setVideoFpsNum(null);
          setVideoFpsText("--");
        }
      } else {
        latestVideoFpsRef.current = null;
        setVideoFpsNum(null);
        setVideoFpsText("--");
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
    };
  }, [enabled, videoElement, isPlaying, isPhoto, hasActiveMedia]);

  // Sample rolling graph points at ~4 Hz
  useEffect(() => {
    if (!enabled) {
      setHistory([]);
      return;
    }

    const timer = window.setInterval(() => {
      const ff = latestFastFlowStatsRef.current;
      const sample: FpsSample = {
        videoFps: isPlaying && !isPhoto && hasActiveMedia ? latestVideoFpsRef.current : null,
        flowFps:
          isPlaying && !isPhoto && hasActiveMedia && ff?.active && ff.outputFps
            ? ff.outputFps
            : null,
        displayFps: latestDisplayHzRef.current,
      };
      setHistory((prev) => {
        const next = [...prev, sample];
        if (next.length > GRAPH_HISTORY_LEN) {
          return next.slice(next.length - GRAPH_HISTORY_LEN);
        }
        return next;
      });
    }, 250);

    return () => window.clearInterval(timer);
  }, [enabled, isPlaying, isPhoto, hasActiveMedia]);

  const isFastFlowActive = Boolean(
    isPlaying &&
      !isPhoto &&
      hasActiveMedia &&
      liquidFlowMethod === "fast" &&
      fastFlowStats?.active,
  );
  const isRifeSynthesizedActive = liquidFlowAppliedHz !== null;

  const stats = useMemo(() => {
    const valid = history
      .map((s) => (isFastFlowActive && s.flowFps ? s.flowFps : s.videoFps))
      .filter((v): v is number => typeof v === "number" && v > 0);
    if (valid.length === 0) {
      return { min: null as number | null, avg: null as number | null, max: null as number | null };
    }
    let min = valid[0];
    let max = valid[0];
    let sum = 0;
    for (const v of valid) {
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    return {
      min,
      avg: Math.round(sum / valid.length),
      max,
    };
  }, [history, isFastFlowActive]);

  if (!enabled) return null;

  const targetRefHz = liquidFlowAppliedHz || liquidFlowTargetHz || displayHzNum || 60;
  const activeOutFps = isFastFlowActive
    ? fastFlowStats?.outputFps ?? null
    : isRifeSynthesizedActive
      ? videoFpsNum
      : null;

  const hittingTarget =
    (isFastFlowActive || isRifeSynthesizedActive) &&
    activeOutFps !== null &&
    activeOutFps >= Math.floor(targetRefHz * 0.88);
  const laggingTarget =
    (isFastFlowActive || isRifeSynthesizedActive) &&
    isPlaying &&
    activeOutFps !== null &&
    activeOutFps < Math.floor(targetRefHz * 0.88);

  // Adaptive SVG geometry sized to match container width & height
  const chartW = Math.max(200, Math.round(size.width - 24));
  const chartH = showGraph ? Math.max(54, Math.round(size.height - 102)) : 54;
  const maxY = Math.max(
    60,
    targetRefHz * 1.12,
    (stats.max ?? 0) * 1.12,
    (displayHzNum ?? 0) * 1.08,
  );

  const buildPolyline = (getter: (s: FpsSample) => number | null): string => {
    const count = history.length;
    if (count < 2) return "";
    const pts: string[] = [];
    for (let i = 0; i < count; i++) {
      const val = getter(history[i]);
      if (val === null) continue;
      const x = (i / (GRAPH_HISTORY_LEN - 1)) * chartW;
      const y = chartH - Math.max(0, Math.min(1, val / maxY)) * (chartH - 8) - 4;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  const videoLine = buildPolyline((s) => s.videoFps);
  const flowLine = buildPolyline((s) => s.flowFps);
  const displayLine = buildPolyline((s) => s.displayFps);
  const targetY =
    chartH - Math.max(0, Math.min(1, targetRefHz / maxY)) * (chartH - 8) - 4;

  const isMovedOrResized =
    Math.abs(position.xPercent - DEFAULT_FPS_HUD_POSITION.xPercent) > 0.4 ||
    Math.abs(position.yPercent - DEFAULT_FPS_HUD_POSITION.yPercent) > 0.4 ||
    Math.abs(size.width - DEFAULT_FPS_HUD_SIZE.width) > 4 ||
    Math.abs(size.height - DEFAULT_FPS_HUD_SIZE.height) > 4;

  const isWideLayout = size.width >= 430;

  return (
    <div
      ref={containerRef}
      data-fps-hud="true"
      data-font-group="player_overlays"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={handleMouseDown}
      className="fps-telemetry-hud absolute z-[140] select-none cursor-move rounded-xl bg-black/84 border border-zinc-800/95 backdrop-blur-md text-xs font-mono tabular-nums text-zinc-200 shadow-2xl overflow-hidden flex flex-col max-w-[calc(100%-16px)] max-h-[calc(100%-16px)]"
      style={{
        left: `max(8px, min(${position.xPercent}%, calc(100% - ${Math.ceil(hudDims.w) + 8}px)))`,
        top: `max(8px, min(${position.yPercent}%, calc(100% - ${Math.ceil(hudDims.h) + 8}px)))`,
        width: `${size.width}px`,
        height: showGraph ? `${size.height}px` : "auto",
      }}
    >
      {/* Top Primary Readout Row (Drag handle) */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0">
        <div
          className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 ${
            isWideLayout ? "text-xs" : "text-[11px]"
          }`}
        >
          <Move
            className="w-3 h-3 text-zinc-500 shrink-0"
            aria-hidden="true"
          />
          <span
            className="text-zinc-400 whitespace-nowrap"
            title="Actual decoded video frames delivered to screen per second"
          >
            VIDEO:{" "}
            <strong
              className={
                videoFpsText === "Paused"
                  ? "text-amber-300 font-semibold"
                  : videoFpsText === "--"
                    ? "text-zinc-400 font-semibold"
                    : laggingTarget
                      ? "text-amber-300 font-semibold"
                      : "text-emerald-300 font-semibold"
              }
            >
              {videoFpsText === "Paused" || videoFpsText === "--"
                ? videoFpsText
                : `${videoFpsText} FPS`}
            </strong>
          </span>

          <span aria-hidden="true" className="text-zinc-700">
            |
          </span>

          <span
            className="text-zinc-400 whitespace-nowrap"
            title="Monitor / Windows UI compositor refresh rate (runs at panel Hz even when video is paused)"
          >
            DISPLAY:{" "}
            <strong className="text-sky-300 font-semibold">
              {displayHzText === "--" ? "--" : `${displayHzText} Hz`}
            </strong>
          </span>

          <span aria-hidden="true" className="text-zinc-700">
            |
          </span>

          {/* Honest LiquidFlow / Generated Readout */}
          {isFastFlowActive ? (
            <span
              className={`font-semibold flex items-center gap-1 whitespace-nowrap ${
                laggingTarget ? "text-amber-300" : "text-blue-300"
              }`}
              title="Fast Optical Flow is synthesizing intermediate GPU frames in real time"
            >
              <LiquidFlowIcon className="w-3.5 h-3.5 shrink-0" />
              <span>
                FLOW:{" "}
                {fastFlowStats?.outputFps
                  ? `${fastFlowStats.outputFps}/${targetRefHz}`
                  : `${targetRefHz}Hz`}
              </span>
            </span>
          ) : isRifeSynthesizedActive ? (
            <span
              className={`font-semibold flex items-center gap-1 whitespace-nowrap ${
                laggingTarget ? "text-amber-300" : "text-emerald-300"
              }`}
              title="RIFE Vulkan synthesized clip is loaded and playing"
            >
              <LiquidFlowIcon className="w-3.5 h-3.5 shrink-0" />
              <span>
                RIFE:{" "}
                {isPlaying && videoFpsNum !== null
                  ? `${videoFpsNum}/${liquidFlowAppliedHz}`
                  : `${liquidFlowAppliedHz}Hz`}
              </span>
            </span>
          ) : liquidFlowJob ? (
            <span
              className="text-blue-300 font-semibold flex items-center gap-1 whitespace-nowrap"
              title={liquidFlowJob.message || "Rendering RIFE Vulkan intermediate frames"}
            >
              <LiquidFlowIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>RIFE: {Math.round(liquidFlowJob.percent)}%</span>
            </span>
          ) : (
            <span
              className="text-zinc-400 font-medium flex items-center gap-1 whitespace-nowrap"
              title={
                liquidFlowFallbackReason ||
                "Playing original un-interpolated source frames"
              }
            >
              <Activity className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span>
                {liquidFlowFallbackReason
                  ? "FALLBACK"
                  : liquidFlowTargetHz
                    ? `${liquidFlowMethod === "fast" ? "Flow" : "RIFE"} Standby`
                    : "Native"}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 no-drag-fps">
          {isMovedOrResized && (
            <button
              type="button"
              onClick={() => {
                setPosition(DEFAULT_FPS_HUD_POSITION);
                setSize(DEFAULT_FPS_HUD_SIZE);
              }}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              title="Reset FPS HUD position and size"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGraph((v) => !v)}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
            title={showGraph ? "Hide FPS Graph" : "Show FPS Graph"}
          >
            {showGraph ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Adaptive Live Rolling FPS Graph */}
      {showGraph && (
        <div className="flex-1 min-h-0 flex flex-col justify-between px-3 pb-2.5 pt-1.5 border-t border-zinc-800/80 bg-zinc-950/75 gap-1.5">
          <div className="flex items-center justify-between text-[10px] text-zinc-400 shrink-0 gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="flex items-center gap-1 whitespace-nowrap">
                <span className="w-2 h-0.5 bg-emerald-400 inline-block" />
                Video FPS
              </span>
              {flowLine && (
                <span className="flex items-center gap-1 text-indigo-300 whitespace-nowrap">
                  <span className="w-2 h-0.5 bg-indigo-400 inline-block" />
                  Flow FPS
                </span>
              )}
              <span className="flex items-center gap-1 whitespace-nowrap">
                <span className="w-2 h-0.5 bg-sky-400/60 inline-block" />
                Display Hz
              </span>
              {liquidFlowTargetHz && (
                <span className="flex items-center gap-1 text-blue-300 whitespace-nowrap">
                  <span className="w-2 border-t border-dashed border-blue-400 inline-block" />
                  Target {liquidFlowTargetHz}
                </span>
              )}
            </div>
            <span className="text-zinc-500 shrink-0">15s</span>
          </div>

          <div className="flex-1 min-h-[48px] w-full rounded bg-zinc-900/70 border border-zinc-800/80 overflow-hidden relative">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              preserveAspectRatio="none"
              className="w-full h-full block"
            >
              {/* Grid lines adapt vertically when resized taller */}
              <line
                x1={0}
                x2={chartW}
                y1={chartH * 0.5}
                y2={chartH * 0.5}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth={1}
              />
              {chartH >= 96 && (
                <>
                  <line
                    x1={0}
                    x2={chartW}
                    y1={chartH * 0.25}
                    y2={chartH * 0.25}
                    stroke="rgba(255,255,255,0.04)"
                    strokeWidth={1}
                  />
                  <line
                    x1={0}
                    x2={chartW}
                    y1={chartH * 0.75}
                    y2={chartH * 0.75}
                    stroke="rgba(255,255,255,0.04)"
                    strokeWidth={1}
                  />
                </>
              )}
              {liquidFlowTargetHz && (
                <line
                  x1={0}
                  x2={chartW}
                  y1={targetY}
                  y2={targetY}
                  stroke="rgba(96,165,250,0.55)"
                  strokeDasharray="4 3"
                  strokeWidth={1}
                />
              )}
              {displayLine && (
                <polyline
                  fill="none"
                  stroke="rgba(56,189,248,0.45)"
                  strokeWidth={1.25}
                  points={displayLine}
                />
              )}
              {videoLine && (
                <polyline
                  fill="none"
                  stroke={
                    hittingTarget && isRifeSynthesizedActive
                      ? "#34d399"
                      : laggingTarget && isRifeSynthesizedActive
                        ? "#fbbf24"
                        : "#10b981"
                  }
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={videoLine}
                />
              )}
              {flowLine && (
                <polyline
                  fill="none"
                  stroke={laggingTarget ? "#fbbf24" : "#818cf8"}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={flowLine}
                />
              )}
            </svg>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-zinc-400 pr-4 shrink-0">
            <div className="flex items-center gap-3">
              <span>
                Min:{" "}
                <strong className="text-zinc-200">
                  {stats.min !== null ? `${stats.min}` : "--"}
                </strong>
              </span>
              <span>
                Avg:{" "}
                <strong className="text-zinc-200">
                  {stats.avg !== null ? `${stats.avg}` : "--"}
                </strong>
              </span>
              <span>
                Peak:{" "}
                <strong className="text-zinc-200">
                  {stats.max !== null ? `${stats.max}` : "--"}
                </strong>
              </span>
            </div>
            <span className="text-zinc-500 whitespace-nowrap">
              {isFastFlowActive
                ? hittingTarget
                  ? "Fast Flow Locked"
                  : "Fast Flow Active"
                : isRifeSynthesizedActive
                  ? hittingTarget
                    ? "Target Locked"
                    : isPlaying
                      ? "Below Target"
                      : "RIFE Ready"
                  : "UI Draw ≠ Video FPS"}
            </span>
          </div>
        </div>
      )}

      {/* Corner Resize Grip (Width & Height) */}
      <div
        role="separator"
        aria-label="Resize FPS Telemetry HUD"
        title="Drag corner to resize FPS Telemetry HUD"
        onMouseDown={handleResizeStart}
        className="no-drag-fps absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-zinc-500 hover:text-zinc-200 transition-colors z-20"
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none">
          <path d="M11 5L5 11M11 9L9 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
};

export interface LiquidFlowProgressBarProps {
  visible: boolean;
  stage: string;
  message: string;
  percent: number;
  targetFps: number;
  sourceFps?: number;
  framesDone?: number;
  framesTotal?: number;
  genFps?: number;
  onDismiss: () => void;
  onCancelFallback: () => void;
}

export const LiquidFlowProgressBar: React.FC<LiquidFlowProgressBarProps> = ({
  visible,
  stage,
  message,
  percent,
  targetFps,
  sourceFps,
  framesDone,
  framesTotal,
  genFps,
  onDismiss,
  onCancelFallback,
}) => {
  const etaTrackerRef = useRef<ProgressEtaTracker | null>(null);
  const lastTargetRef = useRef<number>(targetFps);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  const [position, setPosition] = useState<{ xPercent: number; yPercent: number } | null>(() => {
    const saved = safeLocalStorage.getItem(PROGRESS_HUD_POSITION_STORAGE_KEY);
    try {
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed.xPercent === "number" &&
          Number.isFinite(parsed.xPercent) &&
          typeof parsed.yPercent === "number" &&
          Number.isFinite(parsed.yPercent)
        ) {
          return parsed;
        }
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    if (position) {
      safeLocalStorage.setItem(PROGRESS_HUD_POSITION_STORAGE_KEY, JSON.stringify(position));
    } else {
      safeLocalStorage.removeItem(PROGRESS_HUD_POSITION_STORAGE_KEY);
    }
  }, [position]);

  if (!visible) {
    etaTrackerRef.current = null;
    return null;
  }

  const clampedPct = Math.max(0, Math.min(100, Math.round(percent)));
  if (
    !etaTrackerRef.current ||
    lastTargetRef.current !== targetFps ||
    clampedPct < etaTrackerRef.current.lastPercent - 15
  ) {
    etaTrackerRef.current = createProgressEtaTracker(Date.now(), clampedPct);
    lastTargetRef.current = targetFps;
  }

  const etaSec = updateProgressEtaEstimate(etaTrackerRef.current, {
    percent: clampedPct,
    stage,
    framesDone,
    framesTotal,
    genFps,
  });

  const stageTitle =
    stage === "extract"
      ? "Extracting Source Frames"
      : stage === "interpolate"
        ? "RIFE Vulkan Frame Synthesis"
        : stage === "encode"
          ? "Encoding High-FPS MP4"
          : "Preparing LiquidFlow";

  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".no-drag-progress, button, input, select")) return;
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
    const startLeftPx = elemRect.left - parentRect.left;
    const startTopPx = elemRect.top - parentRect.top;

    const maxLeftPx = Math.max(8, parentRect.width - elemRect.width - 8);
    const maxTopPx = Math.max(8, parentRect.height - elemRect.height - 8);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const clampedLeft = Math.max(8, Math.min(maxLeftPx, startLeftPx + dx));
      const clampedTop = Math.max(8, Math.min(maxTopPx, startTopPx + dy));

      const xPercent = parentRect.width > 0 ? (clampedLeft / parentRect.width) * 100 : 20;
      const yPercent = parentRect.height > 0 ? (clampedTop / parentRect.height) * 100 : 72;
      setPosition({ xPercent, yPercent });
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  return (
    <div
      ref={containerRef}
      data-liquidflow-progress="true"
      data-font-group="player_overlays"
      onMouseDown={handleMouseDown}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      style={
        position
          ? {
              left: `max(8px, min(${position.xPercent}%, calc(100% - min(94vw, 660px) - 8px)))`,
              top: `max(8px, min(${position.yPercent}%, calc(100% - 140px)))`,
            }
          : undefined
      }
      className={`liquidflow-progress-hud absolute z-[165] w-[min(94vw,660px)] bg-zinc-950/94 backdrop-blur-md border border-zinc-700/90 rounded-xl p-4 shadow-[0_20px_50px_rgba(0,0,0,0.85)] select-none cursor-move ${
        position ? "" : "bottom-16 left-1/2 -translate-x-1/2"
      }`}
    >
      <div className="flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Move className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
          <LiquidFlowIcon className="w-4 h-4 text-blue-400 shrink-0" />
          <span className="font-semibold text-zinc-100">
            LiquidFlow @ {targetFps}Hz
            {sourceFps && sourceFps > 0 ? ` (${sourceFps.toFixed(1)} → ${targetFps} FPS)` : ""}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 no-drag-progress">
          <span className="font-mono text-blue-300 tabular-nums font-semibold">
            {clampedPct}%
          </span>
          {position && (
            <button
              type="button"
              onClick={() => setPosition(null)}
              title="Reset processing window position"
              className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            title="Minimize processing window to the top bar (keeps RIFE processing)"
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden mt-2.5">
        <div
          className="h-full bg-blue-500 transition-[width] duration-200 ease-out rounded-full"
          style={{ width: `${Math.max(4, clampedPct)}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-2 text-[11px] text-zinc-200 font-mono tabular-nums">
        <span className="whitespace-normal break-words">
          {stageTitle} · Estimated Completion: {formatEstimatedCompletionText(etaSec)}
        </span>
        <button
          type="button"
          onClick={onCancelFallback}
          className="no-drag-progress text-zinc-300 hover:text-white underline underline-offset-2 shrink-0 cursor-pointer font-sans"
        >
          Stop &amp; Use Native
        </button>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 mt-1.5 text-[10.5px] font-mono tabular-nums text-zinc-400">
        <span className="whitespace-normal break-words leading-relaxed flex-1 min-w-[200px]">
          {message || stageTitle}
        </span>
        {(framesDone !== undefined && framesDone > 0) || (genFps !== undefined && genFps > 0) ? (
          <span className="shrink-0 text-zinc-300 font-semibold">
            {framesDone && framesDone > 0
              ? `${framesDone.toLocaleString()}${framesTotal && framesTotal > 0 ? ` / ${framesTotal.toLocaleString()} frames` : " frames"}`
              : ""}
            {genFps && genFps > 0 ? ` · ${genFps.toFixed(1)} fps` : ""}
          </span>
        ) : null}
      </div>
    </div>
  );
};
