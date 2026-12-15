import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Move,
  RotateCcw,
  SplitSquareHorizontal,
  SplitSquareVertical,
  X,
} from "lucide-react";
import {
  ProgressEtaTracker,
  createProgressEtaTracker,
  formatEstimatedCompletionText,
  updateProgressEtaEstimate,
} from "../rifeExportQueue";
import {
  LiquidFlowMethod,
  TARGET_FPS_PRESETS,
  TargetFrameRatePreset,
} from "../performanceSettings";
import { SplitScreenState } from "../videoAdjustments";
import { OverlayBounds } from "./DateTimeHudOverlay";
import { safeLocalStorage } from "../utils";
import { isTauriEnvironment } from "../tauriWindowUtils";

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
  /** Whether LiquidFlow synthesis is enabled globally */
  liquidFlowEnabled?: boolean;
  /** Active LiquidFlow method selected by user */
  liquidFlowMethod?: LiquidFlowMethod;
  /** Selected FPS preset in performance settings */
  targetFrameRatePreset?: TargetFrameRatePreset;
  /** Custom FPS value if custom preset is active */
  customTargetFps?: number;
  /** Detected monitor refresh rate Hz */
  detectedRefreshRateHz?: number | null;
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
  /** Split screen state for Before/After comparison */
  splitScreen?: SplitScreenState;
  /** Callbacks to control LiquidFlow & Before/After split from HUD */
  onToggleLiquidFlow?: (enabled: boolean) => void;
  onSelectLiquidFlowMethod?: (method: LiquidFlowMethod) => void;
  onSelectTargetFpsPreset?: (preset: TargetFrameRatePreset) => void;
  onUpdateSplitScreen?: (patch: Partial<SplitScreenState>) => void;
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
const DEFAULT_FPS_HUD_POSITION = { xPercent: 1.5, yPercent: 9 };

export const RealFpsTelemetryHud: React.FC<RealFpsTelemetryHudProps> = ({
  enabled,
  videoElement,
  isPlaying,
  isPhoto,
  hasActiveMedia,
  liquidFlowEnabled = false,
  liquidFlowMethod = "fast",
  targetFrameRatePreset = "match-monitor",
  customTargetFps = 120,
  detectedRefreshRateHz = null,
  fastFlowStats = null,
  liquidFlowAppliedHz,
  liquidFlowTargetHz,
  liquidFlowJob,
  liquidFlowFallbackReason,
  splitScreen,
  onToggleLiquidFlow,
  onSelectLiquidFlowMethod,
  onSelectTargetFpsPreset,
  onUpdateSplitScreen,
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

  const [hudDims, setHudDims] = useState<{ w: number; h: number }>({ w: 348, h: 240 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  const videoSampleTimesRef = useRef<number[]>([]);
  const lastVideoFrameTimeRef = useRef<number>(0);
  const latestVideoFpsRef = useRef<number | null>(null);
  const latestDisplayHzRef = useRef<number | null>(null);
  const latestFastFlowStatsRef = useRef<FastFlowTelemetryInfo | null>(fastFlowStats);
  latestFastFlowStatsRef.current = fastFlowStats;

  useEffect(() => {
    safeLocalStorage.setItem(FPS_HUD_POSITION_STORAGE_KEY, JSON.stringify(position));
  }, [position]);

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
  }, [enabled, reportBounds, position, showGraph, splitScreen?.enabled, splitScreen?.compareTarget, liquidFlowEnabled, liquidFlowMethod, onBoundsChange]);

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

  // Compute SVG chart geometry
  const chartW = 310;
  const chartH = 52;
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
      const y = chartH - Math.max(0, Math.min(1, val / maxY)) * (chartH - 6) - 3;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  };

  const videoLine = buildPolyline((s) => s.videoFps);
  const flowLine = buildPolyline((s) => s.flowFps);
  const displayLine = buildPolyline((s) => s.displayFps);
  const targetY =
    chartH - Math.max(0, Math.min(1, targetRefHz / maxY)) * (chartH - 6) - 3;

  const isLiquidFlowSplitActive = Boolean(
    splitScreen?.enabled && splitScreen.compareTarget === "liquidflow",
  );

  const toggleLiquidFlowSplit = (orientation: "vertical" | "horizontal") => {
    if (!onUpdateSplitScreen) return;
    if (
      splitScreen?.enabled &&
      splitScreen.compareTarget === "liquidflow" &&
      splitScreen.orientation === orientation
    ) {
      onUpdateSplitScreen({ enabled: false });
    } else {
      onUpdateSplitScreen({
        enabled: true,
        orientation,
        compareTarget: "liquidflow",
      });
    }
  };

  const isDesktop = isTauriEnvironment();
  const fpsPresets = TARGET_FPS_PRESETS.filter((p) => p.value !== "custom");
  const isCustomFpsActive = targetFrameRatePreset === "custom";
  const isMovedFromDefault =
    Math.abs(position.xPercent - DEFAULT_FPS_HUD_POSITION.xPercent) > 0.4 ||
    Math.abs(position.yPercent - DEFAULT_FPS_HUD_POSITION.yPercent) > 0.4;

  return (
    <div
      ref={containerRef}
      data-fps-hud="true"
      data-font-group="player_overlays"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={handleMouseDown}
      className="fps-telemetry-hud absolute z-[140] select-none cursor-move rounded-xl bg-black/84 border border-zinc-800/95 backdrop-blur-md text-xs font-mono tabular-nums text-zinc-200 shadow-2xl overflow-hidden max-w-[calc(100%-16px)]"
      style={{
        left: `max(8px, min(${position.xPercent}%, calc(100% - ${Math.ceil(hudDims.w) + 8}px)))`,
        top: `max(8px, min(${position.yPercent}%, calc(100% - ${Math.ceil(hudDims.h) + 8}px)))`,
        width: showGraph ? "348px" : undefined,
      }}
    >
      {/* Top Primary Readout Row (Drag handle across bar) */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <Move
            className="w-3 h-3 text-zinc-500 shrink-0"
            aria-hidden="true"
          />
          <span
            className="text-zinc-400"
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
            className="text-zinc-400"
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
              className={`font-semibold flex items-center gap-1 ${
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
              className={`font-semibold flex items-center gap-1 ${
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
              className="text-blue-300 font-semibold flex items-center gap-1"
              title={liquidFlowJob.message || "Rendering RIFE Vulkan intermediate frames"}
            >
              <LiquidFlowIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>
                RIFE: {Math.round(liquidFlowJob.percent)}%
              </span>
            </span>
          ) : (
            <span
              className="text-zinc-400 font-medium flex items-center gap-1"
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
          {isMovedFromDefault && (
            <button
              type="button"
              onClick={() => setPosition(DEFAULT_FPS_HUD_POSITION)}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              title="Reset FPS HUD position"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGraph((v) => !v)}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
            title={showGraph ? "Collapse Graph & Controls" : "Expand Graph & LiquidFlow Controls"}
          >
            {showGraph ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Live Rolling FPS Graph + Split-Screen & LiquidFlow Quick Controls */}
      {showGraph && (
        <div className="px-3 pb-2.5 pt-1.5 border-t border-zinc-800/80 bg-zinc-950/75 space-y-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-zinc-400">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-0.5 bg-emerald-400 inline-block" />
                  Video FPS
                </span>
                {flowLine && (
                  <span className="flex items-center gap-1 text-indigo-300">
                    <span className="w-2 h-0.5 bg-indigo-400 inline-block" />
                    Flow FPS
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <span className="w-2 h-0.5 bg-sky-400/60 inline-block" />
                  Display Hz
                </span>
                {liquidFlowTargetHz && (
                  <span className="flex items-center gap-1 text-blue-300">
                    <span className="w-2 border-t border-dashed border-blue-400 inline-block" />
                    Target {liquidFlowTargetHz}
                  </span>
                )}
              </div>
              <span className="text-zinc-500">15s</span>
            </div>

            <svg
              width={chartW}
              height={chartH}
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-[52px] rounded bg-zinc-900/70 border border-zinc-800/80 block"
            >
              {/* Mid & Target Reference Lines */}
              <line
                x1={0}
                x2={chartW}
                y1={chartH / 2}
                y2={chartH / 2}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth={1}
              />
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
                  stroke={hittingTarget && isRifeSynthesizedActive ? "#34d399" : laggingTarget && isRifeSynthesizedActive ? "#fbbf24" : "#10b981"}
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

            <div className="flex items-center justify-between text-[10px] text-zinc-400">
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
              <span className="text-zinc-500">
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

          {/* Interactive Bottom Controls: Before/After Split Screen + LiquidFlow + Target FPS */}
          <div className="no-drag-fps pt-2 border-t border-zinc-800/80 space-y-2 font-sans cursor-default">
            {/* Before / After Split Screen Row */}
            {onUpdateSplitScreen && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    Before / After Split
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateSplitScreen({ enabled: false })}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                        !isLiquidFlowSplitActive
                          ? "bg-zinc-800 text-zinc-100 border-zinc-600"
                          : "bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800"
                      }`}
                      title="Disable LiquidFlow Before/After split screen"
                    >
                      Off
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleLiquidFlowSplit("vertical")}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                        isLiquidFlowSplitActive && splitScreen?.orientation !== "horizontal"
                          ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                          : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
                      }`}
                      title="Split vertically (Left: Native | Right: LiquidFlow)"
                    >
                      <SplitSquareHorizontal className="w-3 h-3 shrink-0" />
                      <span>Split L|R</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleLiquidFlowSplit("horizontal")}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                        isLiquidFlowSplitActive && splitScreen?.orientation === "horizontal"
                          ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                          : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
                      }`}
                      title="Split horizontally (Top: Native | Bottom: LiquidFlow)"
                    >
                      <SplitSquareVertical className="w-3 h-3 shrink-0" />
                      <span>Split T/B</span>
                    </button>
                  </div>
                </div>

                {isLiquidFlowSplitActive && splitScreen && (
                  <div className="flex items-center gap-2 px-0.5">
                    <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap">
                      Divider
                    </span>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      step={1}
                      value={Math.round(splitScreen.pos * 100)}
                      onChange={(e) =>
                        onUpdateSplitScreen({ pos: Number(e.target.value) / 100 })
                      }
                      className="flex-1 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                      title="Adjust Before/After split position"
                    />
                    <span className="text-[10px] font-mono text-blue-300 tabular-nums w-8 text-right">
                      {Math.round(splitScreen.pos * 100)}%
                    </span>
                  </div>
                )}

                {isLiquidFlowSplitActive && !liquidFlowEnabled && (
                  <div className="text-[10px] text-amber-300/90 leading-snug">
                    Enable LiquidFlow below to compare synthesized frames against Native.
                  </div>
                )}
              </div>
            )}

            {/* LiquidFlow Enable/Disable + Method Selector */}
            {(onToggleLiquidFlow || onSelectLiquidFlowMethod) && (
              <div className="flex items-center justify-between gap-2">
                {onToggleLiquidFlow && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={liquidFlowEnabled}
                    onClick={() => onToggleLiquidFlow(!liquidFlowEnabled)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      liquidFlowEnabled
                        ? "bg-blue-600/85 border-blue-400 text-white shadow-sm"
                        : "bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-300"
                    }`}
                    title={liquidFlowEnabled ? "Disable LiquidFlow" : "Enable LiquidFlow"}
                  >
                    <LiquidFlowIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{liquidFlowEnabled ? "LiquidFlow ON" : "LiquidFlow OFF"}</span>
                  </button>
                )}

                {onSelectLiquidFlowMethod && (
                  <div className="flex items-center rounded-md bg-zinc-900 border border-zinc-800 p-0.5 gap-0.5">
                    <button
                      type="button"
                      onClick={() => onSelectLiquidFlowMethod("fast")}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        liquidFlowMethod === "fast"
                          ? "bg-blue-600 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                      title="Fast Optical Flow (instant GPU frame synthesis)"
                    >
                      Optical Flow
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectLiquidFlowMethod("rife")}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        liquidFlowMethod === "rife"
                          ? "bg-emerald-600 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                      title="RIFE Vulkan (higher-quality cached synthesis)"
                    >
                      RIFE
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Target FPS Presets (Match / Native / 60 / 90 / 120 / 144 / 240) */}
            {onSelectTargetFpsPreset && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                  <span>Target FPS</span>
                  <span className="tabular-nums text-zinc-500">
                    {detectedRefreshRateHz ? `Monitor ${detectedRefreshRateHz}Hz` : "Up to 240Hz"}
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {fpsPresets.map((opt) => {
                    const active = targetFrameRatePreset === opt.value;
                    const shortLabel =
                      opt.value === "match-monitor"
                        ? "Match"
                        : opt.value === "source"
                          ? "Native"
                          : opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onSelectTargetFpsPreset(opt.value)}
                        title={
                          opt.value === "match-monitor" && detectedRefreshRateHz
                            ? `Match Monitor (${detectedRefreshRateHz}Hz)`
                            : opt.label
                        }
                        className={`py-1 px-0.5 rounded border text-[10px] font-mono tabular-nums text-center transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? "bg-blue-600/35 border-blue-400 text-white font-semibold"
                            : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white"
                        }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>
                {isCustomFpsActive && (
                  <div className="text-[10px] font-mono text-blue-300 tabular-nums">
                    Custom target active: {customTargetFps} Hz
                  </div>
                )}
              </div>
            )}

            {!isDesktop && (
              <div className="text-[10px] text-amber-300/85 leading-snug">
                Desktop app required for Vulkan GPU frame synthesis.
              </div>
            )}
          </div>
        </div>
      )}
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
  onCancelFallback,
}) => {
  const etaTrackerRef = useRef<ProgressEtaTracker | null>(null);
  const lastTargetRef = useRef<number>(targetFps);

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

  return (
    <div
      data-font-group="player_overlays"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute bottom-16 left-1/2 -translate-x-1/2 z-[165] w-[min(94vw,460px)] bg-zinc-950/92 backdrop-blur-md border border-zinc-800 rounded-xl p-3.5 shadow-2xl select-none"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <LiquidFlowIcon className="w-4 h-4 text-blue-400 shrink-0" />
          <span className="font-semibold text-zinc-100 truncate">
            LiquidFlow @ {targetFps}Hz
            {sourceFps && sourceFps > 0 ? ` (${sourceFps.toFixed(1)} → ${targetFps} FPS)` : ""}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-blue-300 tabular-nums font-semibold">
            {clampedPct}%
          </span>
          <button
            type="button"
            onClick={onCancelFallback}
            title="Cancel background RIFE job and play native clip"
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden mt-2">
        <div
          className="h-full bg-blue-500 transition-[width] duration-200 ease-out rounded-full"
          style={{ width: `${Math.max(4, clampedPct)}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-zinc-300 font-mono tabular-nums">
        <span className="truncate" title={message || stageTitle}>
          {stageTitle} · Estimated Completion: {formatEstimatedCompletionText(etaSec)}
        </span>
        <button
          type="button"
          onClick={onCancelFallback}
          className="text-zinc-300 hover:text-white underline underline-offset-2 shrink-0 cursor-pointer font-sans"
        >
          Stop &amp; Use Native
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 mt-1 text-[10px] font-mono tabular-nums text-zinc-500">
        <span className="truncate" title={message}>
          {message || stageTitle}
        </span>
        {(framesDone !== undefined && framesDone > 0) || (genFps !== undefined && genFps > 0) ? (
          <span className="shrink-0">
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
