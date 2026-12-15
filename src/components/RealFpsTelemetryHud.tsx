import React, { useEffect, useRef, useState } from "react";
import { Gauge, X } from "lucide-react";

export interface RealFpsTelemetryHudProps {
  enabled: boolean;
  videoElement: HTMLVideoElement | null;
  isPlaying: boolean;
  isPhoto: boolean;
  hasActiveMedia: boolean;
  liquidFlowActiveHz: number | null;
  topOffsetPx?: number;
  leftOffsetPx?: number;
}

const ROLLING_WINDOW_MS = 750;

export const RealFpsTelemetryHud: React.FC<RealFpsTelemetryHudProps> = ({
  enabled,
  videoElement,
  isPlaying,
  isPhoto,
  hasActiveMedia,
  liquidFlowActiveHz,
  topOffsetPx = 16,
  leftOffsetPx = 16,
}) => {
  const [videoFpsText, setVideoFpsText] = useState<string>("--");
  const [renderFpsText, setRenderFpsText] = useState<string>("--");

  const videoSampleTimesRef = useRef<number[]>([]);
  const lastVideoFrameTimeRef = useRef<number>(0);

  // Measure actual compositor/display presentation rate via requestAnimationFrame
  useEffect(() => {
    if (!enabled) {
      setRenderFpsText("--");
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

      if (now - lastEmit >= 200 && rafTimes.length >= 2) {
        const spanMs = rafTimes[rafTimes.length - 1] - rafTimes[0];
        if (spanMs > 40) {
          const fps = Math.round(((rafTimes.length - 1) * 1000) / spanMs);
          setRenderFpsText(String(Math.max(1, fps)));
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
      return;
    }

    if (!hasActiveMedia || isPhoto || !videoElement) {
      setVideoFpsText(isPhoto ? "--" : isPlaying ? "--" : "Paused");
      return;
    }

    if (!isPlaying) {
      setVideoFpsText("Paused");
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
              const fps = Math.round(((times.length - 1) * 1000) / spanMs);
              setVideoFpsText(String(Math.max(1, fps)));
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
          setVideoFpsText("Paused");
          return;
        }
        const sinceLast = performance.now() - lastVideoFrameTimeRef.current;
        if (lastVideoFrameTimeRef.current === 0 || sinceLast > 750) {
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
          setVideoFpsText(String(Math.round(dFrames / dtSec)));
        } else {
          setVideoFpsText("--");
        }
      } else {
        setVideoFpsText("--");
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
    };
  }, [enabled, videoElement, isPlaying, isPhoto, hasActiveMedia]);

  if (!enabled) return null;

  return (
    <div
      data-font-group="player_overlays"
      className="absolute z-[125] pointer-events-none select-none flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-black/75 border border-zinc-800/90 backdrop-blur-sm text-xs font-mono tabular-nums text-zinc-200 shadow-lg"
      style={{
        top: `${topOffsetPx}px`,
        left: `${leftOffsetPx}px`,
      }}
    >
      <span className="text-zinc-400">
        VIDEO:{" "}
        <strong
          className={
            videoFpsText === "Paused"
              ? "text-amber-300 font-semibold"
              : videoFpsText === "--"
                ? "text-zinc-400 font-semibold"
                : "text-emerald-300 font-semibold"
          }
        >
          {videoFpsText === "Paused" || videoFpsText === "--"
            ? videoFpsText
            : `${videoFpsText} FPS`}
        </strong>
      </span>
      <span aria-hidden="true" className="text-zinc-600">
        |
      </span>
      <span className="text-zinc-400">
        RENDER:{" "}
        <strong className="text-sky-300 font-semibold">
          {renderFpsText === "--" ? "--" : `${renderFpsText} FPS`}
        </strong>
      </span>
      {liquidFlowActiveHz !== null && (
        <>
          <span aria-hidden="true" className="text-zinc-600">
            |
          </span>
          <span className="text-blue-300 font-semibold flex items-center gap-1">
            <Gauge className="w-3.5 h-3.5 text-blue-400" />
            <span>LiquidFlow {liquidFlowActiveHz}Hz</span>
          </span>
        </>
      )}
    </div>
  );
};

export interface LiquidFlowProgressBarProps {
  visible: boolean;
  stage: string;
  percent: number;
  targetFps: number;
  onCancelFallback: () => void;
}

export const LiquidFlowProgressBar: React.FC<LiquidFlowProgressBarProps> = ({
  visible,
  stage,
  percent,
  targetFps,
  onCancelFallback,
}) => {
  if (!visible) return null;
  const clampedPct = Math.max(0, Math.min(100, Math.round(percent)));

  return (
    <div
      data-font-group="player_overlays"
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-16 left-1/2 -translate-x-1/2 z-[165] w-[min(92vw,420px)] bg-zinc-950/92 backdrop-blur-md border border-zinc-800 rounded-xl p-3.5 shadow-2xl select-none"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Gauge className="w-4 h-4 text-blue-400 shrink-0" />
          <span className="font-semibold text-zinc-100 truncate">
            LiquidFlow @ {targetFps}Hz
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-blue-300 tabular-nums font-semibold">
            {clampedPct}%
          </span>
          <button
            type="button"
            onClick={onCancelFallback}
            title="Play native clip without waiting"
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

      <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-zinc-400">
        <span className="truncate">{stage || "Synthesizing intermediate frames..."}</span>
        <button
          type="button"
          onClick={onCancelFallback}
          className="text-zinc-300 hover:text-white underline underline-offset-2 shrink-0 cursor-pointer"
        >
          Use Native
        </button>
      </div>
    </div>
  );
};
