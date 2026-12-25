import React, { useEffect, useRef, useState, useCallback } from "react";
import { MapPin, Film, Waves } from "lucide-react";
import { PlottedMediaPoint } from "./WorldMapView";
import { createPlayableMediaUrl, revokePlayableMediaUrl, thumbnailCache } from "../utils";
import { requestMapThumbUrl } from "./mapThumbnailHelper";

export type ScreensaverPace = "slow" | "medium" | "brisk";

export type ScreensaverPhase = "idle" | "fly" | "reveal" | "hold" | "fade";

interface PaceTimings {
  flyMs: number;
  revealMs: number;
  photoHoldMs: number;
  videoMaxHoldMs: number;
  fadeMs: number;
  gapMs: number;
}

const PACE_CONFIG: Record<ScreensaverPace, PaceTimings> = {
  slow: {
    flyMs: 3200,
    revealMs: 1100,
    photoHoldMs: 7500,
    videoMaxHoldMs: 11000,
    fadeMs: 1200,
    gapMs: 900,
  },
  medium: {
    flyMs: 2400,
    revealMs: 850,
    photoHoldMs: 5200,
    videoMaxHoldMs: 8200,
    fadeMs: 950,
    gapMs: 650,
  },
  brisk: {
    flyMs: 1700,
    revealMs: 650,
    photoHoldMs: 3400,
    videoMaxHoldMs: 5800,
    fadeMs: 750,
    gapMs: 450,
  },
};

function shuffleArray<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

interface MapScreensaverOverlayProps {
  active: boolean;
  paused: boolean;
  muted: boolean;
  pace: ScreensaverPace;
  points: PlottedMediaPoint[];
  navSeq: number;
  navDir: 1 | -1;
  onFocusMemory: (
    point: PlottedMediaPoint,
    prevPoint: PlottedMediaPoint | null,
    flyDurationMs: number,
  ) => void;
  onPhaseChange?: (phase: ScreensaverPhase, point: PlottedMediaPoint | null) => void;
  onCounterChange?: (index: number, total: number, cycle: number) => void;
  onMemoryShown?: (point: PlottedMediaPoint) => void;
}

/**
 * Full-screen World View Memory Map Screensaver.
 * Designed to run smoothly for hours across thousands of memories:
 * - Shuffles every memory once per cycle before reshuffling.
 * - Flies the map to each memory, then smoothly scales the photo/video snippet up to ~80% of the screen.
 * - Immediately pauses video and revokes temporary object URLs on fade-out so RAM stays flat indefinitely.
 */
export const MapScreensaverOverlay: React.FC<MapScreensaverOverlayProps> = ({
  active,
  paused,
  muted,
  pace,
  points,
  navSeq,
  navDir,
  onFocusMemory,
  onPhaseChange,
  onCounterChange,
  onMemoryShown,
}) => {
  const [currentPoint, setCurrentPoint] = useState<PlottedMediaPoint | null>(null);
  const [phase, setPhase] = useState<ScreensaverPhase>("idle");
  const [mediaUrl, setMediaUrl] = useState<string>("");
  const [fallbackThumbUrl, setFallbackThumbUrl] = useState<string>("");
  const [videoFailed, setVideoFailed] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [kenBurnsDir, setKenBurnsDir] = useState<number>(0);

  const deckRef = useRef<PlottedMediaPoint[]>([]);
  const cursorRef = useRef<number>(-1);
  const cycleRef = useRef<number>(1);
  const prevPointRef = useRef<PlottedMediaPoint | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const phaseTimerRef = useRef<number | null>(null);
  const progressRafRef = useRef<number>(0);
  const holdStartRef = useRef<number>(0);
  const holdDurationRef = useRef<number>(7000);
  const pausedRef = useRef<boolean>(paused);
  const paceRef = useRef<ScreensaverPace>(pace);
  const pointsRef = useRef<PlottedMediaPoint[]>(points);
  const pointsSigRef = useRef<string>("");
  const lastNavSeqRef = useRef<number>(navSeq);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  pausedRef.current = paused;
  paceRef.current = pace;
  pointsRef.current = points;

  const clearTimers = useCallback(() => {
    if (phaseTimerRef.current !== null) {
      window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = null;
    }
    if (progressRafRef.current) {
      cancelAnimationFrame(progressRafRef.current);
      progressRafRef.current = 0;
    }
  }, []);

  const releaseActiveMedia = useCallback(() => {
    const vid = videoElRef.current;
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
      } catch {
        // ignore cleanup error
      }
    }
    if (blobUrlRef.current) {
      revokePlayableMediaUrl(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setMediaUrl("");
    setFallbackThumbUrl("");
    setVideoFailed(false);
    setProgressPct(0);
  }, []);

  const ensureDeck = useCallback(() => {
    const list = pointsRef.current;
    const sig = `${list.length}:${list[0]?.video.id || ""}:${list[list.length - 1]?.video.id || ""}`;
    if (deckRef.current.length === 0 || sig !== pointsSigRef.current) {
      deckRef.current = shuffleArray(list);
      cursorRef.current = -1;
      cycleRef.current = 1;
      pointsSigRef.current = sig;
    }
  }, []);

  const startProgressLoop = useCallback((durationMs: number) => {
    if (progressRafRef.current) cancelAnimationFrame(progressRafRef.current);
    holdStartRef.current = performance.now();
    holdDurationRef.current = Math.max(1000, durationMs);
    const tick = (now: number) => {
      if (pausedRef.current) {
        holdStartRef.current += 16;
        progressRafRef.current = requestAnimationFrame(tick);
        return;
      }
      const pct = Math.min(100, ((now - holdStartRef.current) / holdDurationRef.current) * 100);
      setProgressPct(pct);
      if (pct < 100) {
        progressRafRef.current = requestAnimationFrame(tick);
      } else {
        progressRafRef.current = 0;
      }
    };
    progressRafRef.current = requestAnimationFrame(tick);
  }, []);

  const playStepRef = useRef<(dir: 1 | -1) => void>(() => {});

  const schedulePhase = useCallback(
    (delayMs: number, fn: () => void) => {
      if (phaseTimerRef.current !== null) window.clearTimeout(phaseTimerRef.current);
      const wait = () => {
        if (pausedRef.current) {
          phaseTimerRef.current = window.setTimeout(wait, 250);
          return;
        }
        fn();
      };
      phaseTimerRef.current = window.setTimeout(wait, delayMs);
    },
    [],
  );

  const playStep = useCallback(
    (dir: 1 | -1) => {
      clearTimers();
      releaseActiveMedia();
      const list = pointsRef.current;
      if (!active || list.length === 0) {
        setCurrentPoint(null);
        setPhase("idle");
        onPhaseChange?.("idle", null);
        return;
      }
      ensureDeck();
      const deck = deckRef.current;
      if (deck.length === 0) return;

      let nextIdx = cursorRef.current + dir;
      if (nextIdx >= deck.length) {
        deckRef.current = shuffleArray(list);
        cycleRef.current += 1;
        nextIdx = 0;
      } else if (nextIdx < 0) {
        nextIdx = deck.length - 1;
      }
      cursorRef.current = nextIdx;
      const target = deckRef.current[nextIdx];
      const prev = prevPointRef.current;
      prevPointRef.current = target;

      const timings = PACE_CONFIG[paceRef.current];
      setCurrentPoint(target);
      setKenBurnsDir(Math.floor(Math.random() * 4));
      setPhase("fly");
      onPhaseChange?.("fly", target);
      onCounterChange?.(nextIdx + 1, deckRef.current.length, cycleRef.current);
      onMemoryShown?.(target);

      // Prepare media URL smoothly during the map fly animation
      const cachedThumb = thumbnailCache.get(target.video.id) || "";
      if (cachedThumb) setFallbackThumbUrl(cachedThumb);
      else {
        void requestMapThumbUrl(target.video, { allowWhileBackgroundPaused: true }).then((u) => {
          if (u && prevPointRef.current?.video.id === target.video.id) {
            setFallbackThumbUrl(u);
          }
        });
      }

      if (target.video.file) {
        const playable = createPlayableMediaUrl(target.video.file);
        if (playable) {
          if (playable.startsWith("blob:")) blobUrlRef.current = playable;
          setMediaUrl(playable);
        }
      }

      onFocusMemory(target, prev, timings.flyMs);

      schedulePhase(timings.flyMs, () => {
        setPhase("reveal");
        onPhaseChange?.("reveal", target);
        const holdMs = target.isPhotoItem
          ? timings.photoHoldMs
          : target.video.duration > 0
            ? Math.max(3200, Math.min(timings.videoMaxHoldMs, target.video.duration * 1000))
            : timings.videoMaxHoldMs;

        schedulePhase(timings.revealMs, () => {
          setPhase("hold");
          onPhaseChange?.("hold", target);
          startProgressLoop(holdMs);

          schedulePhase(holdMs, () => {
            setPhase("fade");
            onPhaseChange?.("fade", target);
            schedulePhase(timings.fadeMs, () => {
              releaseActiveMedia();
              schedulePhase(timings.gapMs, () => {
                playStepRef.current(1);
              });
            });
          });
        });
      });
    },
    [
      active,
      clearTimers,
      releaseActiveMedia,
      ensureDeck,
      onFocusMemory,
      onPhaseChange,
      onCounterChange,
      onMemoryShown,
      schedulePhase,
      startProgressLoop,
    ],
  );

  playStepRef.current = playStep;

  // Start / stop screensaver cleanly
  useEffect(() => {
    if (!active) {
      clearTimers();
      releaseActiveMedia();
      setCurrentPoint(null);
      setPhase("idle");
      prevPointRef.current = null;
      onPhaseChange?.("idle", null);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }

    // Request wake lock gently while screensaver runs
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: string) => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock && !wakeLockRef.current) {
      void nav.wakeLock
        .request("screen")
        .then((wl) => {
          wakeLockRef.current = wl;
        })
        .catch(() => {});
    }

    playStepRef.current(1);

    return () => {
      clearTimers();
      releaseActiveMedia();
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [active, clearTimers, releaseActiveMedia, onPhaseChange]);

  // Manual prev/next button trigger
  useEffect(() => {
    if (!active) return;
    if (navSeq === lastNavSeqRef.current) return;
    lastNavSeqRef.current = navSeq;
    playStepRef.current(navDir);
  }, [active, navSeq, navDir]);

  // Sync mute & pause state directly to live <video> element
  useEffect(() => {
    const vid = videoElRef.current;
    if (!vid) return;
    vid.muted = muted;
    if (paused) {
      try {
        vid.pause();
      } catch {
        // ignore
      }
    } else if (phase === "reveal" || phase === "hold") {
      void vid.play().catch(() => {});
    }
  }, [paused, muted, phase]);

  if (!active || !currentPoint) return null;

  const isVisible = phase === "reveal" || phase === "hold";
  const isLeaving = phase === "fade";
  const kbStart =
    kenBurnsDir === 0
      ? "scale(1.0) translate(0%, 0%)"
      : kenBurnsDir === 1
        ? "scale(1.04) translate(-1.2%, 0.8%)"
        : kenBurnsDir === 2
          ? "scale(1.03) translate(1.0%, -0.8%)"
          : "scale(1.0) translate(-0.8%, -0.5%)";
  const kbEnd =
    kenBurnsDir === 0
      ? "scale(1.07) translate(1.2%, -0.8%)"
      : kenBurnsDir === 1
        ? "scale(1.0) translate(0.8%, -0.4%)"
        : kenBurnsDir === 2
          ? "scale(1.08) translate(-1.0%, 0.8%)"
          : "scale(1.07) translate(1.0%, 0.7%)";

  const showImg = currentPoint.isPhotoItem || videoFailed || !mediaUrl;
  const imgSrc = currentPoint.isPhotoItem ? mediaUrl || fallbackThumbUrl : fallbackThumbUrl;
  const dateText =
    currentPoint.timestampMs > 0
      ? new Date(currentPoint.timestampMs).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : "";

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none select-none overflow-hidden"
      style={{
        backgroundColor: isVisible ? "rgba(2, 6, 14, 0.36)" : "rgba(2, 6, 14, 0)",
        transition: isLeaving ? "background-color 1100ms ease-in-out" : "background-color 900ms ease-out",
      }}
    >
      {/* Subtle floating destination whisper while gliding between locations */}
      {phase === "fly" && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 px-5 py-2.5 rounded-full bg-zinc-950/65 border border-white/15 backdrop-blur-md shadow-2xl flex items-center gap-2.5 animate-fade-in">
          {currentPoint.geo.isOcean ? (
            <Waves className="w-4 h-4 text-cyan-300 shrink-0" />
          ) : (
            <MapPin className="w-4 h-4 text-emerald-300 shrink-0" />
          )}
          <span className="text-sm sm:text-base font-medium tracking-wide text-white/95 whitespace-nowrap">
            {currentPoint.locationLabel || "Exploring your memories"}
          </span>
          {dateText && (
            <span className="text-xs font-mono text-zinc-300/85 border-l border-white/15 pl-2.5 whitespace-nowrap">
              {dateText}
            </span>
          )}
        </div>
      )}

      {/* Main ~80% Screen Memory Showcase Card */}
      <div
        className="relative rounded-2xl overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.85)] border border-white/15 bg-black/90"
        style={{
          maxWidth: "82vw",
          maxHeight: "78vh",
          minWidth: "min(44vw, 340px)",
          minHeight: "min(34vh, 220px)",
          opacity: isVisible ? 1 : 0,
          transform: isVisible ? "scale(1)" : isLeaving ? "scale(0.86)" : "scale(0.28)",
          transition: isLeaving
            ? "opacity 1150ms cubic-bezier(0.4, 0, 0.2, 1), transform 1150ms cubic-bezier(0.4, 0, 0.2, 1)"
            : "opacity 950ms cubic-bezier(0.16, 1, 0.3, 1), transform 1050ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        {showImg ? (
          imgSrc ? (
            <img
              src={imgSrc}
              alt={currentPoint.video.name}
              className="block w-auto h-auto max-w-[82vw] max-h-[78vh] object-contain"
              style={{
                transform: phase === "hold" ? kbEnd : kbStart,
                transition: `transform ${Math.max(4000, holdDurationRef.current)}ms ease-in-out`,
              }}
            />
          ) : (
            <div className="w-[56vw] h-[44vh] flex flex-col items-center justify-center gap-3 text-zinc-400">
              <MapPin className="w-8 h-8 text-emerald-400/70" />
              <div className="text-sm font-medium text-zinc-200">{currentPoint.locationLabel}</div>
              <div className="text-xs font-mono opacity-75">{currentPoint.video.name}</div>
            </div>
          )
        ) : (
          <video
            ref={videoElRef}
            src={mediaUrl}
            poster={fallbackThumbUrl || undefined}
            autoPlay={!paused}
            muted={muted}
            playsInline
            loop={false}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (Number.isFinite(v.duration) && v.duration > 12) {
                try {
                  v.currentTime = Math.min(v.duration * 0.15, 5);
                } catch {
                  // ignore seek error
                }
              }
              if (!pausedRef.current) {
                void v.play().catch(() => {});
              }
            }}
            onError={() => setVideoFailed(true)}
            className="block w-auto h-auto max-w-[82vw] max-h-[78vh] object-contain bg-black"
          />
        )}

        {/* Elegant bottom caption gradient */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/88 via-black/48 to-transparent px-5 pt-12 pb-3.5">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-white drop-shadow">
                {currentPoint.geo.isOcean ? (
                  <Waves className="w-4 h-4 text-cyan-300 shrink-0" />
                ) : (
                  <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span className="text-base sm:text-lg font-semibold tracking-tight truncate">
                  {currentPoint.locationLabel || "Memory Location"}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-200/85 font-mono">
                {dateText && <span>{dateText}</span>}
                {dateText && <span aria-hidden="true">·</span>}
                <span className="truncate max-w-[46vw] opacity-80">{currentPoint.video.name}</span>
              </div>
            </div>
            {!currentPoint.isPhotoItem && (
              <div className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/60 border border-white/15 text-[10.5px] font-mono text-sky-200">
                <Film className="w-3 h-3 text-sky-400" />
                <span>Video</span>
              </div>
            )}
          </div>
          {/* Delicate progress bar */}
          <div className="mt-2.5 h-[2px] w-full bg-white/15 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-400 via-sky-400 to-amber-300 transition-[width] duration-150 ease-linear"
              style={{ width: `${phase === "hold" ? progressPct : phase === "fade" ? 100 : 0}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
