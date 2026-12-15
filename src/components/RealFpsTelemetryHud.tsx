import React, { useEffect, useMemo, useRef, useState } from "react";
import { Activity, ChevronDown, ChevronUp, Gauge, X } from "lucide-react";
import {
  ProgressEtaTracker,
  createProgressEtaTracker,
  formatEstimatedCompletionText,
  updateProgressEtaEstimate,
} from "../rifeExportQueue";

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
  liquidFlowMethod?: "fast" | "rife";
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
  topOffsetPx?: number;
  leftOffsetPx?: number;
}

interface FpsSample {
  videoFps: number | null;
  flowFps: number | null;
  displayFps: number | null;
}

const ROLLING_WINDOW_MS = 750;
const GRAPH_HISTORY_LEN = 64;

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
  topOffsetPx = 16,
  leftOffsetPx = 16,
}) => {
  const [videoFpsText, setVideoFpsText] = useState<string>("--");
  const [videoFpsNum, setVideoFpsNum] = useState<number | null>(null);
  const [displayHzText, setDisplayHzText] = useState<string>("--");
  const [displayHzNum, setDisplayHzNum] = useState<number | null>(null);
  const [showGraph, setShowGraph] = useState<boolean>(true);
  const [history, setHistory] = useState<FpsSample[]>([]);

  const videoSampleTimesRef = useRef<number[]>([]);
  const lastVideoFrameTimeRef = useRef<number>(0);
  const latestVideoFpsRef = useRef<number | null>(null);
  const latestDisplayHzRef = useRef<number | null>(null);
  const latestFastFlowStatsRef = useRef<FastFlowTelemetryInfo | null>(fastFlowStats);
  latestFastFlowStatsRef.current = fastFlowStats;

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
  const chartW = 290;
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

  return (
    <div
      data-font-group="player_overlays"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute z-[125] select-none rounded-xl bg-black/82 border border-zinc-800/95 backdrop-blur-md text-xs font-mono tabular-nums text-zinc-200 shadow-2xl overflow-hidden"
      style={{
        top: `${topOffsetPx}px`,
        left: `${leftOffsetPx}px`,
        minWidth: showGraph ? "314px" : undefined,
      }}
    >
      {/* Top Primary Readout Row */}
      <div className="flex items-center justify-between gap-2.5 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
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
              <Gauge className="w-3.5 h-3.5 shrink-0" />
              <span>
                FLOW (Fast):{" "}
                {fastFlowStats?.outputFps
                  ? `${fastFlowStats.outputFps}/${targetRefHz} Hz`
                  : `${targetRefHz} Hz`}
              </span>
            </span>
          ) : isRifeSynthesizedActive ? (
            <span
              className={`font-semibold flex items-center gap-1 ${
                laggingTarget ? "text-amber-300" : "text-emerald-300"
              }`}
              title="RIFE Vulkan synthesized clip is loaded and playing"
            >
              <Gauge className="w-3.5 h-3.5 shrink-0" />
              <span>
                RIFE:{" "}
                {isPlaying && videoFpsNum !== null
                  ? `${videoFpsNum}/${liquidFlowAppliedHz} Hz`
                  : `${liquidFlowAppliedHz} Hz Ready`}
              </span>
            </span>
          ) : liquidFlowJob ? (
            <span
              className="text-blue-300 font-semibold flex items-center gap-1"
              title={liquidFlowJob.message || "Rendering RIFE Vulkan intermediate frames"}
            >
              <Gauge className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
              <span>
                SYNTH (RIFE): {Math.round(liquidFlowJob.percent)}%
                {liquidFlowJob.genFps && liquidFlowJob.genFps > 0
                  ? ` (${liquidFlowJob.genFps.toFixed(0)} fps)`
                  : ""}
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
                  ? "FALLBACK: Native"
                  : liquidFlowTargetHz
                    ? `SOURCE: Native (${liquidFlowMethod === "fast" ? "Fast Standby" : `RIFE Target ${liquidFlowTargetHz}Hz`})`
                    : "SOURCE: Native"}
              </span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowGraph((v) => !v)}
          className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
          title={showGraph ? "Hide FPS Graph" : "Show FPS Graph"}
        >
          {showGraph ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Live Rolling FPS Graph */}
      {showGraph && (
        <div className="px-3 pb-2 pt-1 border-t border-zinc-800/80 bg-zinc-950/75 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <div className="flex items-center gap-2.5">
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
          <Gauge className="w-4 h-4 text-blue-400 shrink-0" />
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
