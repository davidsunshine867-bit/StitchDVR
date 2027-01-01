import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  MapPin,
  Film,
  Waves,
  Plane,
  Compass,
  FolderOpen,
  List as ListIcon,
  Play,
  Info,
  Home,
  ArrowLeft,
  ChevronDown,
  Sparkles,
} from "lucide-react";
import { Album } from "../types";
import { GpsCoordinates } from "../gpsUtils";
import { PlottedMediaPoint } from "./WorldMapView";
import { createPlayableMediaUrl, revokePlayableMediaUrl, thumbnailCache } from "../utils";
import { requestMapThumbUrl } from "./mapThumbnailHelper";
import {
  DetectedHomeBase,
  DiscoveryChapter,
  buildDiscoveryChapters,
  buildExploreStoryPoints,
  detectHomeBase,
  haversineKm,
} from "./mapDiscoveryUtils";

export type ScreensaverPace = "slow" | "medium" | "brisk" | "discovery";

export type ScreensaverPhase =
  | "idle"
  | "fly"
  | "chapter-intro"
  | "reveal"
  | "hold"
  | "fade";

export interface FocusMemoryMeta {
  isFlight?: boolean;
  originCoords?: GpsCoordinates | null;
  originLabel?: string | null;
  distanceKm?: number;
  zoomHint?: number;
  focusXFrac?: number;
  focusYFrac?: number;
}

export interface ExploreModeStatus {
  active: boolean;
  label: string;
  phrase: string;
  remainingSec: number;
  totalSec: number;
}

interface PaceTimings {
  flyMs: number;
  chapterIntroMs: number;
  revealMs: number;
  photoHoldMs: number;
  videoMaxHoldMs: number;
  fadeMs: number;
  gapMs: number;
}

const PACE_CONFIG: Record<ScreensaverPace, PaceTimings> = {
  slow: {
    flyMs: 3200,
    chapterIntroMs: 2600,
    revealMs: 1100,
    photoHoldMs: 7500,
    videoMaxHoldMs: 11000,
    fadeMs: 1200,
    gapMs: 900,
  },
  medium: {
    flyMs: 2400,
    chapterIntroMs: 2400,
    revealMs: 850,
    photoHoldMs: 5200,
    videoMaxHoldMs: 8200,
    fadeMs: 950,
    gapMs: 650,
  },
  brisk: {
    flyMs: 1700,
    chapterIntroMs: 2100,
    revealMs: 650,
    photoHoldMs: 3400,
    videoMaxHoldMs: 5800,
    fadeMs: 750,
    gapMs: 450,
  },
  discovery: {
    flyMs: 2800,
    chapterIntroMs: 2900,
    revealMs: 850,
    photoHoldMs: 4600,
    videoMaxHoldMs: 7800,
    fadeMs: 850,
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

function getShortPlace(label: string): string {
  const parts = (label || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts[0] || label || "This place";
}

interface SavedMainShowState {
  deck: PlottedMediaPoint[];
  cursor: number;
  cycle: number;
  chapters: DiscoveryChapter[];
  chapterIdx: number;
  chapterItemIdx: number;
  prevPoint: PlottedMediaPoint | null;
}

/** One memory the show has presented, with what is needed to go back to it and carry on from there. */
interface ShowStep extends Omit<SavedMainShowState, "prevPoint"> {
  point: PlottedMediaPoint;
  /** The Explore Memory story as it was when this memory came up, if it was part of one. */
  explore: ExploreState | null;
  savedMain: SavedMainShowState | null;
  counter: { index: number; total: number; cycle: number };
  zoomHint?: number;
  keepConnected: boolean;
  holdMs: number;
  /** How long it was on screen. */
  playedMs: number;
}

const MAX_SHOW_STEPS = 500;
/** What a memory is still shown for, at least, after going back into it. */
const MIN_REST_AFTER_REWIND_MS = 1500;

interface ActiveChapterCard {
  phrase: string;
  cityLabel: string;
  subLabel: string;
  styleIndex: number;
  isHomeBase: boolean;
  isExplore: boolean;
  distanceKm?: number;
  originLabel?: string | null;
  isFlight?: boolean;
}

interface ExploreState {
  active: boolean;
  seed: PlottedMediaPoint;
  items: PlottedMediaPoint[];
  itemIdx: number;
  targetDurationMs: number;
  elapsedMs: number;
  phrase: string;
  cityLabel: string;
}

interface MapScreensaverOverlayProps {
  active: boolean;
  paused: boolean;
  hoverPaused?: boolean;
  allowHoverPause?: boolean;
  showOverlayControls?: boolean;
  muted: boolean;
  pace: ScreensaverPace;
  points: PlottedMediaPoint[];
  navSeq: number;
  navDir: 1 | -1;
  /** With navDir -1: go back this many seconds of the show. 0 or absent goes back one memory. */
  navBackSec?: number;
  pulseScreenPosRef?: React.MutableRefObject<{ x: number; y: number } | null>;
  onFocusMemory: (
    point: PlottedMediaPoint,
    prevPoint: PlottedMediaPoint | null,
    flyDurationMs: number,
    meta?: FocusMemoryMeta,
  ) => void;
  onPhaseChange?: (phase: ScreensaverPhase, point: PlottedMediaPoint | null) => void;
  onCounterChange?: (index: number, total: number, cycle: number) => void;
  onMemoryShown?: (point: PlottedMediaPoint) => void;
  onHomeBaseDetected?: (home: DetectedHomeBase | null) => void;
  onExploreStateChange?: (status: ExploreModeStatus | null) => void;
  onControlHoverChange?: (hovering: boolean) => void;
  resolveMatchingAlbums?: (pt: PlottedMediaPoint) => Album[];
  onOpenInAlbum?: (album: Album, pt: PlottedMediaPoint) => void;
  onOpenInList?: (pt: PlottedMediaPoint) => void;
  onPlayFull?: (pt: PlottedMediaPoint) => void;
  onItemContextMenu?: (e: React.MouseEvent, pt: PlottedMediaPoint, offsetSec?: number) => void;
  onInfo?: (pt: PlottedMediaPoint) => void;
}

/**
 * Full-screen World View Memory Map Screensaver with Discovery Mode,
 * flight arcs, auto-pause on mouse move, interactive on-image actions,
 * and 30 to 90 second Explore Memory mini-stories.
 */
export const MapScreensaverOverlay: React.FC<MapScreensaverOverlayProps> = ({
  active,
  paused,
  hoverPaused = false,
  allowHoverPause = true,
  showOverlayControls = false,
  muted,
  pace,
  points,
  navSeq,
  navDir,
  navBackSec = 0,
  pulseScreenPosRef,
  onFocusMemory,
  onPhaseChange,
  onCounterChange,
  onMemoryShown,
  onHomeBaseDetected,
  onExploreStateChange,
  onControlHoverChange,
  resolveMatchingAlbums,
  onOpenInAlbum,
  onOpenInList,
  onPlayFull,
  onItemContextMenu,
  onInfo,
}) => {
  interface SlideSnapshot {
    key: string;
    point: PlottedMediaPoint;
    imgSrc: string;
    mediaUrl: string;
    isPhotoItem: boolean;
    videoFailed: boolean;
    kenBurnsDir: number;
  }

  const [currentPoint, setCurrentPoint] = useState<PlottedMediaPoint | null>(null);
  const [phase, setPhase] = useState<ScreensaverPhase>("idle");
  const [mediaUrl, setMediaUrl] = useState<string>("");
  const [fallbackThumbUrl, setFallbackThumbUrl] = useState<string>("");
  const [videoFailed, setVideoFailed] = useState(false);
  const [incomingReady, setIncomingReady] = useState(true);
  const [isSeamlessSwap, setIsSeamlessSwap] = useState(false);
  const [outgoingSlide, setOutgoingSlide] = useState<SlideSnapshot | null>(null);
  const [kenBurnsDir, setKenBurnsDir] = useState<number>(0);
  const [chapterCard, setChapterCard] = useState<ActiveChapterCard | null>(null);
  const [flightBanner, setFlightBanner] = useState<{
    originLabel: string;
    destLabel: string;
    distanceKm: number;
    isFlight: boolean;
  } | null>(null);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [controlsHovered, setControlsHovered] = useState(false);
  const [exploreStatus, setExploreStatus] = useState<ExploreModeStatus | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [mediaAspectState, setMediaAspectState] = useState<{ videoId: string; aspect: number } | null>(null);

  const effectivePaused =
    paused || albumMenuOpen || (allowHoverPause && (hoverPaused || controlsHovered));

  const deckRef = useRef<PlottedMediaPoint[]>([]);
  const cursorRef = useRef<number>(-1);
  const cycleRef = useRef<number>(1);

  const chaptersRef = useRef<DiscoveryChapter[]>([]);
  const chapterIdxRef = useRef<number>(-1);
  const chapterItemIdxRef = useRef<number>(0);
  const homeBaseRef = useRef<DetectedHomeBase | null>(null);

  const exploreRef = useRef<ExploreState | null>(null);
  const savedMainRef = useRef<SavedMainShowState | null>(null);

  const stepsRef = useRef<ShowStep[]>([]);
  const counterRef = useRef({ index: 0, total: 0, cycle: 1 });
  /** Runs the time a memory is on screen, from a given point in it. */
  const runHoldRef = useRef<(fromMs: number) => void>(() => {});
  /** Seconds into the snippet at which the next video should start. */
  const videoStartSecRef = useRef<number>(0);

  const prevPointRef = useRef<PlottedMediaPoint | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const prevBlobUrlRef = useRef<string | null>(null);
  const outgoingCleanupTimerRef = useRef<number | null>(null);
  const incomingFallbackTimerRef = useRef<number | null>(null);
  const slideKeySeqRef = useRef<number>(0);
  const currentPointRef = useRef<PlottedMediaPoint | null>(null);
  const mediaUrlRef = useRef<string>("");
  const fallbackThumbUrlRef = useRef<string>("");
  const videoFailedRef = useRef<boolean>(false);
  const kenBurnsDirRef = useRef<number>(0);
  const phaseRef = useRef<ScreensaverPhase>("idle");
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const phaseTimerRef = useRef<number | null>(null);
  const progressRafRef = useRef<number>(0);
  const holdElapsedRef = useRef<number>(0);
  const holdLastTickRef = useRef<number>(0);
  const holdDurationRef = useRef<number>(7000);
  const effectivePausedRef = useRef<boolean>(effectivePaused);
  const paceRef = useRef<ScreensaverPace>(pace);
  const pointsRef = useRef<PlottedMediaPoint[]>(points);
  const pointsSigRef = useRef<string>("");
  const lastNavSeqRef = useRef<number>(navSeq);
  const lastPaceRef = useRef<ScreensaverPace>(pace);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const albumDropdownRef = useRef<HTMLDivElement | null>(null);
  const overlayRootRef = useRef<HTMLDivElement | null>(null);
  const frameCardRef = useRef<HTMLDivElement | null>(null);
  const calloutGroupRef = useRef<SVGGElement | null>(null);
  const reticleGroupRef = useRef<SVGGElement | null>(null);
  const leaderGroupRef = useRef<SVGGElement | null>(null);
  const leaderWedgeRef = useRef<SVGPolygonElement | null>(null);
  const leaderTopBgRef = useRef<SVGLineElement | null>(null);
  const leaderTopFgRef = useRef<SVGLineElement | null>(null);
  const leaderBotBgRef = useRef<SVGLineElement | null>(null);
  const leaderBotFgRef = useRef<SVGLineElement | null>(null);
  const leaderTopDotRef = useRef<SVGCircleElement | null>(null);
  const leaderBotDotRef = useRef<SVGCircleElement | null>(null);

  effectivePausedRef.current = effectivePaused;
  paceRef.current = pace;
  pointsRef.current = points;
  currentPointRef.current = currentPoint;
  mediaUrlRef.current = mediaUrl;
  fallbackThumbUrlRef.current = fallbackThumbUrl;
  videoFailedRef.current = videoFailed;
  kenBurnsDirRef.current = kenBurnsDir;
  phaseRef.current = phase;

  const clearOutgoingSlide = useCallback(() => {
    if (outgoingCleanupTimerRef.current !== null) {
      window.clearTimeout(outgoingCleanupTimerRef.current);
      outgoingCleanupTimerRef.current = null;
    }
    if (prevBlobUrlRef.current) {
      revokePlayableMediaUrl(prevBlobUrlRef.current);
      prevBlobUrlRef.current = null;
    }
    setOutgoingSlide(null);
  }, []);

  const clearTimers = useCallback(() => {
    if (phaseTimerRef.current !== null) {
      window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = null;
    }
    if (incomingFallbackTimerRef.current !== null) {
      window.clearTimeout(incomingFallbackTimerRef.current);
      incomingFallbackTimerRef.current = null;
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
    clearOutgoingSlide();
    setMediaUrl("");
    setFallbackThumbUrl("");
    setVideoFailed(false);
    setIncomingReady(true);
    setIsSeamlessSwap(false);
    setAlbumMenuOpen(false);
  }, [clearOutgoingSlide]);

  const markIncomingReady = useCallback(() => {
    if (incomingFallbackTimerRef.current !== null) {
      window.clearTimeout(incomingFallbackTimerRef.current);
      incomingFallbackTimerRef.current = null;
    }
    setIncomingReady(true);
    if (outgoingCleanupTimerRef.current !== null) {
      window.clearTimeout(outgoingCleanupTimerRef.current);
    }
    outgoingCleanupTimerRef.current = window.setTimeout(() => {
      outgoingCleanupTimerRef.current = null;
      if (prevBlobUrlRef.current) {
        revokePlayableMediaUrl(prevBlobUrlRef.current);
        prevBlobUrlRef.current = null;
      }
      setOutgoingSlide(null);
    }, 760);
  }, []);

  const ensureDataPrepared = useCallback(() => {
    const list = pointsRef.current;
    const sig = `${list.length}:${list[0]?.video.id || ""}:${list[list.length - 1]?.video.id || ""}`;
    if (sig !== pointsSigRef.current || deckRef.current.length === 0) {
      deckRef.current = shuffleArray(list);
      cursorRef.current = -1;
      cycleRef.current = 1;

      const home = detectHomeBase(list);
      homeBaseRef.current = home;
      onHomeBaseDetected?.(home);

      chaptersRef.current = buildDiscoveryChapters(list, home);
      chapterIdxRef.current = -1;
      chapterItemIdxRef.current = 0;
      stepsRef.current = [];
      pointsSigRef.current = sig;
    }
  }, [onHomeBaseDetected]);

  // Pause-aware timer that preserves exact remaining duration when mouse moves
  const schedulePhase = useCallback((delayMs: number, fn: () => void) => {
    if (phaseTimerRef.current !== null) window.clearTimeout(phaseTimerRef.current);
    let remaining = Math.max(0, delayMs);
    let lastTs = performance.now();

    const step = () => {
      const now = performance.now();
      if (!effectivePausedRef.current) {
        remaining -= now - lastTs;
      }
      lastTs = now;
      if (remaining <= 0) {
        phaseTimerRef.current = null;
        fn();
        return;
      }
      const nextWait = effectivePausedRef.current ? 160 : Math.min(160, Math.max(24, remaining));
      phaseTimerRef.current = window.setTimeout(step, nextWait);
    };

    phaseTimerRef.current = window.setTimeout(step, effectivePausedRef.current ? 160 : Math.min(160, remaining));
  }, []);

  const startProgressLoop = useCallback(
    (durationMs: number, isExploreSlide: boolean, fromMs: number = 0) => {
      if (progressRafRef.current) cancelAnimationFrame(progressRafRef.current);
      holdElapsedRef.current = fromMs;
      holdLastTickRef.current = performance.now();
      holdDurationRef.current = Math.max(1000, durationMs);
      let exploreLastSec = -1;

      const tick = (now: number) => {
        const dt = Math.max(0, Math.min(250, now - holdLastTickRef.current));
        holdLastTickRef.current = now;
        if (!effectivePausedRef.current) {
          holdElapsedRef.current += dt;
          if (isExploreSlide && exploreRef.current) {
            exploreRef.current.elapsedMs += dt;
            const totalSec = Math.round(exploreRef.current.targetDurationMs / 1000);
            const remSec = Math.max(
              0,
              Math.ceil((exploreRef.current.targetDurationMs - exploreRef.current.elapsedMs) / 1000),
            );
            if (remSec !== exploreLastSec) {
              exploreLastSec = remSec;
              const status: ExploreModeStatus = {
                active: true,
                label: exploreRef.current.cityLabel,
                phrase: exploreRef.current.phrase,
                remainingSec: remSec,
                totalSec,
              };
              setExploreStatus(status);
              onExploreStateChange?.(status);
            }
          }
        }
        const pct = Math.min(100, (holdElapsedRef.current / holdDurationRef.current) * 100);
        if (pct < 100) {
          progressRafRef.current = requestAnimationFrame(tick);
        } else {
          progressRafRef.current = 0;
        }
      };
      progressRafRef.current = requestAnimationFrame(tick);
    },
    [onExploreStateChange],
  );

  const prepareMediaForPoint = useCallback((target: PlottedMediaPoint, resetFallback: boolean = false) => {
    const cachedThumb = thumbnailCache.get(target.video.id) || "";
    if (cachedThumb) {
      setFallbackThumbUrl(cachedThumb);
    } else {
      if (resetFallback) setFallbackThumbUrl("");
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
        return true;
      }
    }
    setMediaUrl("");
    return Boolean(cachedThumb);
  }, []);

  const playNextRef = useRef<(dir: 1 | -1, forceChapterIntro?: boolean) => void>(() => {});
  const exitExploreRef = useRef<() => void>(() => {});

  const presentSlideAndContinue = useCallback(
    (
      target: PlottedMediaPoint,
      prev: PlottedMediaPoint | null,
      timings: PaceTimings,
      opts: {
        flyMs: number;
        showChapterIntro?: ActiveChapterCard | null;
        focusMeta?: FocusMemoryMeta;
        isExplore?: boolean;
        seamless?: boolean;
        photoHoldOverrideMs?: number;
        videoMaxOverrideMs?: number;
        /** Going back: show this earlier memory at once, from this far into it. */
        rewind?: { step: ShowStep; fromMs: number };
        onAfterFade: () => void;
      },
    ) => {
      const photoHold = opts.photoHoldOverrideMs ?? timings.photoHoldMs;
      const vidMax = opts.videoMaxOverrideMs ?? timings.videoMaxHoldMs;
      const holdMs =
        opts.rewind?.step.holdMs ??
        (target.isPhotoItem
          ? photoHold
          : target.video.duration > 0
            ? Math.max(3000, Math.min(vidMax, target.video.duration * 1000))
            : vidMax);
      const keepConnectedAfterHold = opts.rewind?.step.keepConnected ?? Boolean(opts.seamless);

      let step: ShowStep;
      if (opts.rewind) {
        step = opts.rewind.step;
      } else {
        const last = stepsRef.current[stepsRef.current.length - 1];
        if (last) last.playedMs = Math.min(last.holdMs, holdElapsedRef.current);
        step = {
          point: target,
          deck: deckRef.current,
          cursor: cursorRef.current,
          cycle: cycleRef.current,
          chapters: chaptersRef.current,
          chapterIdx: chapterIdxRef.current,
          chapterItemIdx: chapterItemIdxRef.current,
          explore: exploreRef.current ? { ...exploreRef.current } : null,
          savedMain: savedMainRef.current,
          counter: counterRef.current,
          zoomHint: opts.focusMeta?.zoomHint,
          keepConnected: keepConnectedAfterHold,
          holdMs,
          playedMs: 0,
        };
        stepsRef.current.push(step);
        if (stepsRef.current.length > MAX_SHOW_STEPS) stepsRef.current.shift();
      }
      holdElapsedRef.current = 0;
      videoStartSecRef.current = (opts.rewind?.fromMs ?? 0) / 1000;

      runHoldRef.current = (fromMs: number) => {
        startProgressLoop(holdMs, Boolean(opts.isExplore), fromMs);
        schedulePhase(holdMs - fromMs, () => {
          // The loop above stands still in a hidden window, so set it: this memory was seen in full.
          holdElapsedRef.current = holdMs;
          if (keepConnectedAfterHold) {
            opts.onAfterFade();
            return;
          }
          setPhase("fade");
          onPhaseChange?.("fade", target);
          schedulePhase(timings.fadeMs, () => {
            releaseActiveMedia();
            schedulePhase(timings.gapMs, opts.onAfterFade);
          });
        });
      };

      const isOnScreen =
        Boolean(currentPointRef.current) &&
        (phaseRef.current === "hold" || phaseRef.current === "reveal");
      const canSeamless = Boolean(opts.seamless) && !opts.showChapterIntro && isOnScreen;
      if (opts.rewind && !isOnScreen) releaseActiveMedia();

      if (canSeamless && currentPointRef.current) {
        const outPt = currentPointRef.current;
        const outMedia = mediaUrlRef.current;
        const outThumb = fallbackThumbUrlRef.current;
        const outVidFailed = videoFailedRef.current;
        const outImgSrc = outPt.isPhotoItem ? outMedia || outThumb : outThumb;

        // Keep previous blob URL alive until crossfade finishes
        if (prevBlobUrlRef.current && prevBlobUrlRef.current !== blobUrlRef.current) {
          revokePlayableMediaUrl(prevBlobUrlRef.current);
        }
        prevBlobUrlRef.current = blobUrlRef.current;
        blobUrlRef.current = null;

        slideKeySeqRef.current += 1;
        setOutgoingSlide({
          key: `out-${slideKeySeqRef.current}-${outPt.video.id}`,
          point: outPt,
          imgSrc: outImgSrc,
          mediaUrl: outMedia,
          isPhotoItem: outPt.isPhotoItem,
          videoFailed: outVidFailed,
          kenBurnsDir: kenBurnsDirRef.current,
        });
      }

      if (canSeamless || opts.rewind) {
        setIsSeamlessSwap(true);
        setIncomingReady(false);
        setVideoFailed(false);
        setAlbumMenuOpen(false);
        setChapterCard(null);
        setFlightBanner(null);
        setCurrentPoint(target);
        setKenBurnsDir(Math.floor(Math.random() * 4));
        setPhase("hold");
        onPhaseChange?.("hold", target);
        onMemoryShown?.(target);

        const hadImmediateSource = prepareMediaForPoint(target, true);
        onFocusMemory(target, prev, opts.flyMs, opts.focusMeta);

        if (incomingFallbackTimerRef.current !== null) {
          window.clearTimeout(incomingFallbackTimerRef.current);
        }
        incomingFallbackTimerRef.current = window.setTimeout(() => {
          markIncomingReady();
        }, hadImmediateSource ? 1200 : 1800);

        runHoldRef.current(opts.rewind?.fromMs ?? 0);
        return;
      }

      // Non-seamless transition (chapter change with flight animation, initial reveal, or classic modes)
      releaseActiveMedia();
      setIsSeamlessSwap(false);
      setIncomingReady(true);
      setCurrentPoint(target);
      setKenBurnsDir(Math.floor(Math.random() * 4));
      setChapterCard(opts.showChapterIntro || null);
      if (opts.focusMeta?.isFlight && opts.focusMeta.originLabel) {
        setFlightBanner({
          originLabel: opts.focusMeta.originLabel,
          destLabel: getShortPlace(target.locationLabel),
          distanceKm: opts.focusMeta.distanceKm || 0,
          isFlight: true,
        });
      } else {
        setFlightBanner(null);
      }

      setPhase("fly");
      onPhaseChange?.("fly", target);
      onMemoryShown?.(target);
      prepareMediaForPoint(target, true);
      onFocusMemory(target, prev, opts.flyMs, opts.focusMeta);

      const startMediaReveal = () => {
        setChapterCard(null);
        setFlightBanner(null);
        setPhase("reveal");
        onPhaseChange?.("reveal", target);

        schedulePhase(timings.revealMs, () => {
          setPhase("hold");
          onPhaseChange?.("hold", target);
          runHoldRef.current(0);
        });
      };

      schedulePhase(opts.flyMs, () => {
        if (opts.showChapterIntro) {
          setFlightBanner(null);
          setPhase("chapter-intro");
          onPhaseChange?.("chapter-intro", target);
          schedulePhase(timings.chapterIntroMs, startMediaReveal);
        } else {
          startMediaReveal();
        }
      });
    },
    [
      markIncomingReady,
      onFocusMemory,
      onMemoryShown,
      onPhaseChange,
      prepareMediaForPoint,
      releaseActiveMedia,
      schedulePhase,
      startProgressLoop,
    ],
  );

  const reportCounter = useCallback(
    (index: number, total: number, cycle: number) => {
      counterRef.current = { index, total, cycle };
      onCounterChange?.(index, total, cycle);
    },
    [onCounterChange],
  );

  const continueExplore = useCallback(() => {
    const ex = exploreRef.current;
    if (ex && ex.elapsedMs >= ex.targetDurationMs - 400) exitExploreRef.current();
    else playNextRef.current(1);
  }, []);

  const playNext = useCallback(
    (dir: 1 | -1, forceChapterIntro: boolean = false) => {
      clearTimers();
      const list = pointsRef.current;
      if (!active || list.length === 0) {
        releaseActiveMedia();
        setCurrentPoint(null);
        setPhase("idle");
        setChapterCard(null);
        setFlightBanner(null);
        onPhaseChange?.("idle", null);
        return;
      }

      // 1) If currently inside an Explore Memory mini-story
      const ex = exploreRef.current;
      if (ex && ex.active) {
        if (ex.elapsedMs >= ex.targetDurationMs && dir === 1) {
          exitExploreRef.current();
          return;
        }
        let nextIdx = ex.itemIdx + dir;
        if (nextIdx >= ex.items.length) nextIdx = 0;
        if (nextIdx < 0) nextIdx = ex.items.length - 1;
        ex.itemIdx = nextIdx;
        const target = ex.items[nextIdx];
        const prev = prevPointRef.current;
        prevPointRef.current = target;

        const timings = PACE_CONFIG.discovery;
        const remainingMs = Math.max(4000, ex.targetDurationMs - ex.elapsedMs);
        const perSlideBudget = Math.max(
          3800,
          Math.min(7200, Math.round(ex.targetDurationMs / Math.max(3, Math.min(ex.items.length, 10)))),
        );
        const isFirstIntro = forceChapterIntro;
        const distKm = prev ? Math.round(haversineKm(prev.coords, target.coords)) : 0;
        const isFlight = isFirstIntro && distKm >= 280;

        reportCounter(nextIdx + 1, ex.items.length, 1);

        presentSlideAndContinue(target, prev, timings, {
          flyMs: isFirstIntro ? (isFlight ? 2600 : 1800) : 950,
          showChapterIntro: isFirstIntro
            ? {
                phrase: ex.phrase,
                cityLabel: ex.cityLabel,
                subLabel: `${ex.items.length} memories from this place`,
                styleIndex: 0,
                isHomeBase: false,
                isExplore: true,
              }
            : null,
          focusMeta: {
            isFlight,
            originCoords: prev?.coords || null,
            originLabel: prev ? getShortPlace(prev.locationLabel) : null,
            distanceKm: distKm,
            zoomHint: 9.4,
          },
          isExplore: true,
          seamless: true,
          photoHoldOverrideMs: Math.min(remainingMs, perSlideBudget),
          videoMaxOverrideMs: Math.min(remainingMs, Math.max(perSlideBudget, 6500)),
          onAfterFade: continueExplore,
        });
        return;
      }

      // 2) Standard main show: ensure shuffled decks & chapters are ready
      ensureDataPrepared();
      const currentPace = paceRef.current;
      const timings = PACE_CONFIG[currentPace];

      // 3) Discovery Mode (chapter-based storytelling across trips, years & home base)
      if (currentPace === "discovery" && chaptersRef.current.length > 0) {
        let chIdx = chapterIdxRef.current;
        let itemIdx = chapterItemIdxRef.current;
        let enteringChapter = false;

        if (chIdx < 0) {
          chIdx = 0;
          itemIdx = 0;
          enteringChapter = true;
        } else if (dir === 1) {
          itemIdx += 1;
          const curCh = chaptersRef.current[chIdx];
          if (!curCh || itemIdx >= curCh.items.length) {
            chIdx += 1;
            itemIdx = 0;
            enteringChapter = true;
          }
        } else {
          itemIdx -= 1;
          if (itemIdx < 0) {
            chIdx -= 1;
            if (chIdx < 0) chIdx = chaptersRef.current.length - 1;
            itemIdx = Math.max(0, chaptersRef.current[chIdx].items.length - 1);
            enteringChapter = true;
          }
        }

        if (chIdx >= chaptersRef.current.length) {
          chaptersRef.current = buildDiscoveryChapters(list, homeBaseRef.current);
          cycleRef.current += 1;
          chIdx = 0;
          itemIdx = 0;
          enteringChapter = true;
        }

        chapterIdxRef.current = chIdx;
        chapterItemIdxRef.current = itemIdx;

        const ch = chaptersRef.current[chIdx];
        const target = ch.items[itemIdx];
        const prev = prevPointRef.current;
        prevPointRef.current = target;

        const distFromPrev = prev ? Math.round(haversineKm(prev.coords, target.coords)) : ch.distanceFromPrevKm;
        const isFlight = enteringChapter && (ch.isFlight || distFromPrev >= 280);
        const originCoords = enteringChapter ? (prev?.coords || ch.originCoords) : prev?.coords || null;
        const originLabel = enteringChapter
          ? (prev ? getShortPlace(prev.locationLabel) : ch.originLabel)
          : null;

        reportCounter(chIdx + 1, chaptersRef.current.length, cycleRef.current);

        const subParts: string[] = [];
        if (ch.isHomeBase) subParts.push("Home Base");
        else if (isFlight && originLabel && distFromPrev > 0) {
          subParts.push(`Flight from ${originLabel} (${distFromPrev.toLocaleString()} km)`);
        }
        subParts.push(`${ch.items.length} memories from this visit`);

        const nextItemIsSameChapter = ch.items.length > 1 && itemIdx < ch.items.length - 1;
        presentSlideAndContinue(target, prev, timings, {
          flyMs: enteringChapter ? (isFlight ? timings.flyMs : 1900) : 950,
          showChapterIntro: enteringChapter
            ? {
                phrase: ch.phrase,
                cityLabel: ch.cityLabel,
                subLabel: subParts.join(" · "),
                styleIndex: ch.styleIndex,
                isHomeBase: ch.isHomeBase,
                isExplore: false,
                distanceKm: distFromPrev,
                originLabel,
                isFlight,
              }
            : null,
          focusMeta: {
            isFlight,
            originCoords,
            originLabel,
            distanceKm: distFromPrev,
            zoomHint: enteringChapter ? (ch.isHomeBase ? 7.8 : 6.6) : 9.0,
          },
          seamless: !enteringChapter || nextItemIsSameChapter,
          onAfterFade: () => playNextRef.current(1),
        });
        return;
      }

      // 4) Classic shuffled modes (Slow / Medium / Brisk)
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

      const distKm = prev ? Math.round(haversineKm(prev.coords, target.coords)) : 0;
      reportCounter(nextIdx + 1, deckRef.current.length, cycleRef.current);

      presentSlideAndContinue(target, prev, timings, {
        flyMs: timings.flyMs,
        focusMeta: {
          isFlight: false,
          originCoords: prev?.coords || null,
          originLabel: prev ? getShortPlace(prev.locationLabel) : null,
          distanceKm: distKm,
          zoomHint: target.geo.isOcean ? 4.8 : 7.4,
        },
        onAfterFade: () => playNextRef.current(1),
      });
    },
    [
      active,
      clearTimers,
      continueExplore,
      ensureDataPrepared,
      onPhaseChange,
      presentSlideAndContinue,
      releaseActiveMedia,
      reportCounter,
    ],
  );

  playNextRef.current = playNext;

  /**
   * Goes back through the memories that were shown: one memory (backSec 0), or a number of seconds
   * of the show, landing in the middle of a memory if that is where it falls. Only the time that
   * memories were on screen counts, not the flights between them. The first one starts over.
   */
  const goBack = (backSec: number) => {
    const steps = stepsRef.current;
    const current = steps[steps.length - 1];
    if (!active || !current) return;

    let index = steps.length - 1;
    let fromMs = 0;
    if (backSec > 0) {
      fromMs = Math.min(current.holdMs, holdElapsedRef.current) - backSec * 1000;
      while (fromMs < 0 && index > 0) {
        index -= 1;
        fromMs += steps[index].playedMs;
      }
    } else if (index > 0) {
      index -= 1;
    }

    const step = steps[index];
    fromMs = Math.max(0, Math.min(fromMs, step.holdMs - MIN_REST_AFTER_REWIND_MS));

    // Still within the memory on screen: only its clock and its video go back.
    if (step === current && phaseRef.current === "hold") {
      const backMs = Math.max(0, holdElapsedRef.current - fromMs);
      if (exploreRef.current) {
        exploreRef.current.elapsedMs = Math.max(0, exploreRef.current.elapsedMs - backMs);
      }
      videoStartSecRef.current = fromMs / 1000;
      const vid = videoElRef.current;
      if (vid && !step.point.isPhotoItem) {
        try {
          vid.currentTime = Math.max(0, vid.currentTime - backMs / 1000);
        } catch {
          // ignore seek error
        }
        if (!effectivePausedRef.current) void vid.play().catch(() => {});
      }
      runHoldRef.current(fromMs);
      return;
    }

    clearTimers();
    steps.length = index + 1;
    deckRef.current = step.deck;
    cursorRef.current = step.cursor;
    cycleRef.current = step.cycle;
    chaptersRef.current = step.chapters;
    chapterIdxRef.current = step.chapterIdx;
    chapterItemIdxRef.current = step.chapterItemIdx;
    savedMainRef.current = step.savedMain;
    exploreRef.current = step.explore
      ? { ...step.explore, elapsedMs: step.explore.elapsedMs + fromMs }
      : null;
    const ex = exploreRef.current;
    const status: ExploreModeStatus | null = ex
      ? {
          active: true,
          label: ex.cityLabel,
          phrase: ex.phrase,
          remainingSec: Math.max(0, Math.ceil((ex.targetDurationMs - ex.elapsedMs) / 1000)),
          totalSec: Math.round(ex.targetDurationMs / 1000),
        }
      : null;
    setExploreStatus(status);
    onExploreStateChange?.(status);
    reportCounter(step.counter.index, step.counter.total, step.counter.cycle);

    const prev = prevPointRef.current;
    prevPointRef.current = step.point;
    presentSlideAndContinue(step.point, prev, PACE_CONFIG[ex ? "discovery" : paceRef.current], {
      flyMs: 950,
      focusMeta: { isFlight: false, zoomHint: step.zoomHint },
      isExplore: Boolean(ex),
      seamless: true,
      rewind: { step, fromMs },
      onAfterFade: ex ? continueExplore : () => playNextRef.current(1),
    });
  };
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  const startExploreMemory = useCallback(
    (seed: PlottedMediaPoint) => {
      if (!active) return;
      // Save main show position only once so diving deeper still returns cleanly to the main show
      if (!savedMainRef.current) {
        savedMainRef.current = {
          deck: deckRef.current.slice(),
          cursor: cursorRef.current,
          cycle: cycleRef.current,
          chapters: chaptersRef.current.slice(),
          chapterIdx: chapterIdxRef.current,
          chapterItemIdx: chapterItemIdxRef.current,
          prevPoint: prevPointRef.current,
        };
      }
      const story = buildExploreStoryPoints(seed, pointsRef.current);
      const cityLabel = seed.geo.nearestCity || seed.locationLabel || "This place";
      const totalSec = Math.round(story.targetDurationMs / 1000);
      const seedIdx = Math.max(
        0,
        story.items.findIndex((p) => p.video.id === seed.video.id),
      );
      exploreRef.current = {
        active: true,
        seed,
        items: story.items,
        itemIdx: seedIdx - 1,
        targetDurationMs: story.targetDurationMs,
        elapsedMs: 0,
        phrase: story.phrase,
        cityLabel,
      };
      const status: ExploreModeStatus = {
        active: true,
        label: cityLabel,
        phrase: story.phrase,
        remainingSec: totalSec,
        totalSec,
      };
      setExploreStatus(status);
      onExploreStateChange?.(status);
      setAlbumMenuOpen(false);
      setControlsHovered(false);
      onControlHoverChange?.(false);
      playNextRef.current(1, true);
    },
    [active, onControlHoverChange, onExploreStateChange],
  );

  const exitExploreMemory = useCallback(() => {
    exploreRef.current = null;
    setExploreStatus(null);
    onExploreStateChange?.(null);
    const saved = savedMainRef.current;
    savedMainRef.current = null;
    if (saved) {
      deckRef.current = saved.deck;
      cursorRef.current = saved.cursor;
      cycleRef.current = saved.cycle;
      chaptersRef.current = saved.chapters;
      chapterIdxRef.current = saved.chapterIdx;
      chapterItemIdxRef.current = saved.chapterItemIdx;
      prevPointRef.current = saved.prevPoint;
    }
    setAlbumMenuOpen(false);
    setControlsHovered(false);
    onControlHoverChange?.(false);
    if (active) {
      playNextRef.current(1);
    }
  }, [active, onControlHoverChange, onExploreStateChange]);

  exitExploreRef.current = exitExploreMemory;

  // Start / stop screensaver cleanly
  useEffect(() => {
    if (!active) {
      clearTimers();
      releaseActiveMedia();
      exploreRef.current = null;
      savedMainRef.current = null;
      stepsRef.current = [];
      setExploreStatus(null);
      onExploreStateChange?.(null);
      setCurrentPoint(null);
      setChapterCard(null);
      setFlightBanner(null);
      setControlsHovered(false);
      onControlHoverChange?.(false);
      setPhase("idle");
      prevPointRef.current = null;
      onPhaseChange?.("idle", null);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }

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

    lastPaceRef.current = paceRef.current;
    playNextRef.current(1);

    return () => {
      clearTimers();
      releaseActiveMedia();
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [active, clearTimers, onControlHoverChange, onExploreStateChange, onPhaseChange, releaseActiveMedia]);

  // Switch cleanly when user changes pace / Discovery Mode mid-show
  useEffect(() => {
    if (!active) {
      lastPaceRef.current = pace;
      return;
    }
    if (pace === lastPaceRef.current) return;
    lastPaceRef.current = pace;
    if (exploreRef.current?.active) return;
    chapterIdxRef.current = -1;
    chapterItemIdxRef.current = 0;
    playNextRef.current(1);
  }, [active, pace]);

  // Manual prev/next button trigger
  useEffect(() => {
    if (!active) return;
    if (navSeq === lastNavSeqRef.current) return;
    lastNavSeqRef.current = navSeq;
    if (navDir === -1) goBackRef.current(navBackSec);
    else playNextRef.current(1);
  }, [active, navSeq, navDir, navBackSec]);

  // Sync mute & pause state directly to live <video> element
  useEffect(() => {
    const vid = videoElRef.current;
    if (!vid) return;
    vid.muted = muted;
    if (effectivePaused) {
      try {
        vid.pause();
      } catch {
        // ignore
      }
    } else if (phase === "reveal" || phase === "hold") {
      void vid.play().catch(() => {});
    }
  }, [effectivePaused, muted, phase]);

  // Close album dropdown when clicking outside
  useEffect(() => {
    if (!albumMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (albumDropdownRef.current && !albumDropdownRef.current.contains(e.target as Node)) {
        setAlbumMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [albumMenuOpen]);

  // Close album dropdown when controls hide
  useEffect(() => {
    if (!showOverlayControls && !controlsHovered) {
      setAlbumMenuOpen(false);
    }
  }, [showOverlayControls, controlsHovered]);

  // Measure map viewport container cleanly on resize for right-aligned vertical maximization
  useEffect(() => {
    if (!active) return;
    const el = overlayRootRef.current;
    if (!el) return;
    const syncSize = () => {
      const r = el.getBoundingClientRect();
      const w = Math.max(240, Math.round(r.width));
      const h = Math.max(200, Math.round(r.height));
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active, currentPoint?.video.id]);

  // 60fps SVG cartographic reticle & callout leader-line tracking with zero React re-renders
  useEffect(() => {
    if (!active) return;
    let rafId = 0;
    const tick = () => {
      const root = overlayRootRef.current;
      const card = frameCardRef.current;
      const callout = calloutGroupRef.current;
      const reticle = reticleGroupRef.current;
      const leaders = leaderGroupRef.current;
      const pulse = pulseScreenPosRef?.current || null;

      if (root && callout && reticle && leaders && pulse) {
        const rr = root.getBoundingClientRect();
        const px = pulse.x;
        const py = pulse.y;
        const inViewport = px >= -48 && px <= rr.width + 48 && py >= -48 && py <= rr.height + 48;

        if (!inViewport || phaseRef.current === "idle") {
          callout.style.opacity = "0";
        } else {
          callout.style.opacity = "1";
          reticle.setAttribute("transform", `translate(${px.toFixed(1)}, ${py.toFixed(1)})`);

          const ph = phaseRef.current;
          const cardVisible = ph === "reveal" || ph === "hold";
          if (card && cardVisible && rr.width >= 620) {
            const cr = card.getBoundingClientRect();
            const cardLeft = cr.left - rr.left;
            const cardTop = cr.top - rr.top;
            const cardBot = cr.bottom - rr.top;
            const cardH = Math.max(40, cr.height);
            const insetY = Math.min(20, Math.max(8, cardH * 0.08));
            const tx1 = cardLeft + 1;
            const ty1 = cardTop + insetY;
            const tx2 = cardLeft + 1;
            const ty2 = cardBot - insetY;

            if (px < cardLeft - 26 && cr.width > 40) {
              const dTop = Math.hypot(tx1 - px, ty1 - py) || 1;
              const dBot = Math.hypot(tx2 - px, ty2 - py) || 1;
              const ringOffset = 20;
              const sx1 = px + ((tx1 - px) / dTop) * ringOffset;
              const sy1 = py + ((ty1 - py) / dTop) * ringOffset;
              const sx2 = px + ((tx2 - px) / dBot) * ringOffset;
              const sy2 = py + ((ty2 - py) / dBot) * ringOffset;

              leaderWedgeRef.current?.setAttribute(
                "points",
                `${px.toFixed(1)},${py.toFixed(1)} ${tx1.toFixed(1)},${ty1.toFixed(1)} ${tx2.toFixed(1)},${ty2.toFixed(1)}`,
              );
              const setLine = (el: SVGLineElement | null, x1: number, y1: number, x2: number, y2: number) => {
                if (!el) return;
                el.setAttribute("x1", x1.toFixed(1));
                el.setAttribute("y1", y1.toFixed(1));
                el.setAttribute("x2", x2.toFixed(1));
                el.setAttribute("y2", y2.toFixed(1));
              };
              setLine(leaderTopBgRef.current, sx1, sy1, tx1, ty1);
              setLine(leaderTopFgRef.current, sx1, sy1, tx1, ty1);
              setLine(leaderBotBgRef.current, sx2, sy2, tx2, ty2);
              setLine(leaderBotFgRef.current, sx2, sy2, tx2, ty2);

              leaderTopDotRef.current?.setAttribute("cx", tx1.toFixed(1));
              leaderTopDotRef.current?.setAttribute("cy", ty1.toFixed(1));
              leaderBotDotRef.current?.setAttribute("cx", tx2.toFixed(1));
              leaderBotDotRef.current?.setAttribute("cy", ty2.toFixed(1));
              leaders.style.opacity = "1";
            } else {
              leaders.style.opacity = "0";
            }
          } else {
            leaders.style.opacity = "0";
          }
        }
      } else if (callout) {
        callout.style.opacity = "0";
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, pulseScreenPosRef]);

  if (!active || !currentPoint) return null;

  const isVisible = phase === "reveal" || phase === "hold";
  const isLeaving = phase === "fade";
  const showCardButtons = isVisible && (showOverlayControls || albumMenuOpen || controlsHovered);

  // Compute responsive split layout: map city open on left, image maximized vertically on right (10px buffer)
  const vw = viewportSize.w || 1280;
  const vh = viewportSize.h || 720;
  const verticalBufferPx = 10;
  const availH = Math.max(180, vh - verticalBufferPx * 2);
  const isWideSplit = vw >= 620;
  const rightGapPx = isWideSplit ? Math.max(22, Math.min(38, Math.round(vw * 0.022))) : 12;
  const leftMapReservePx = isWideSplit
    ? Math.max(210, Math.min(440, Math.round(vw * 0.27)))
    : 12;
  const availW = Math.max(220, vw - leftMapReservePx - rightGapPx);
  const activeAspect =
    mediaAspectState && mediaAspectState.videoId === currentPoint.video.id
      ? mediaAspectState.aspect
      : currentPoint.isPhotoItem
        ? 4 / 3
        : 16 / 9;

  let frameH = availH;
  let frameW = Math.round(frameH * activeAspect);
  if (frameW > availW) {
    frameW = availW;
    frameH = Math.max(160, Math.round(frameW / activeAspect));
  }
  const frameTopPx = Math.max(verticalBufferPx, Math.round((vh - frameH) / 2));
  const frameLeftPx = isWideSplit
    ? Math.max(leftMapReservePx, vw - rightGapPx - frameW)
    : Math.max(12, Math.round((vw - frameW) / 2));
  const isCalculatedOrigin = currentPoint.isCalculated;
  const accentHex = isCalculatedOrigin ? "#fbbf24" : "#34d399";
  const accentRgb = isCalculatedOrigin ? "251, 191, 36" : "52, 211, 153";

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
  const matchingAlbums = resolveMatchingAlbums ? resolveMatchingAlbums(currentPoint) : [];

  const renderChapterIntroCard = (card: ActiveChapterCard) => {
    const s = card.isExplore ? 0 : card.styleIndex % 4;
    if (s === 0) {
      // Cinema Serif
      return (
        <div className="px-8 py-6 rounded-3xl bg-zinc-950/65 border border-white/15 backdrop-blur-lg shadow-[0_24px_80px_rgba(0,0,0,0.75)] text-center max-w-[78vw]">
          <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.28em] text-amber-300/90 font-medium mb-2.5">
            {card.isExplore ? (
              <Compass className="w-3.5 h-3.5" />
            ) : card.isHomeBase ? (
              <Home className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {card.isExplore
                ? "Explore Memory"
                : card.isHomeBase
                  ? "Home Base"
                  : "Memory Discovery"}
            </span>
          </div>
          <div className="font-serif italic text-3xl sm:text-5xl text-white tracking-tight leading-tight drop-shadow-md">
            {card.phrase}
          </div>
          {card.subLabel && (
            <div className="mt-3 text-xs sm:text-sm font-mono text-zinc-300/90">
              {card.subLabel}
            </div>
          )}
        </div>
      );
    }
    if (s === 1) {
      // Tracked Caps Editorial
      return (
        <div className="px-9 py-7 rounded-2xl bg-black/70 border-y border-emerald-400/50 backdrop-blur-md shadow-2xl text-center max-w-[78vw]">
          <div className="text-xs font-mono uppercase tracking-[0.38em] text-emerald-300/90 mb-2">
            {card.isHomeBase ? "Around Home" : "Featured Chapter"}
          </div>
          <div className="text-2xl sm:text-4xl font-semibold uppercase tracking-[0.12em] text-white leading-snug">
            {card.phrase}
          </div>
          {card.subLabel && (
            <div className="mt-3 text-[11.5px] font-mono tracking-wider text-zinc-300/85">
              {card.subLabel}
            </div>
          )}
        </div>
      );
    }
    if (s === 2) {
      // Warm Glass Card
      return (
        <div className="px-8 py-6 rounded-3xl bg-gradient-to-br from-sky-950/75 via-zinc-950/72 to-emerald-950/75 border border-sky-300/25 backdrop-blur-xl shadow-2xl text-center max-w-[78vw]">
          <div className="inline-flex items-center gap-1.5 text-xs text-sky-200 font-medium mb-2">
            <MapPin className="w-3.5 h-3.5 text-sky-300" />
            <span>{card.cityLabel}</span>
          </div>
          <div className="text-3xl sm:text-5xl font-light tracking-tight text-white leading-tight">
            {card.phrase}
          </div>
          {card.subLabel && (
            <div className="mt-3 text-xs font-mono text-sky-100/75">{card.subLabel}</div>
          )}
        </div>
      );
    }
    // Minimal Stamp
    return (
      <div className="px-7 py-5 rounded-xl bg-zinc-950/72 border border-white/20 backdrop-blur-md shadow-2xl text-left max-w-[76vw]">
        <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.25em] text-amber-200/90">
          <span className="w-5 h-px bg-amber-300/70" />
          <span>{card.isHomeBase ? "Home Archive" : "Passport Entry"}</span>
        </div>
        <div className="mt-1.5 text-3xl sm:text-5xl font-bold tracking-tight text-white">
          {card.phrase}
        </div>
        {card.subLabel && (
          <div className="mt-2 text-xs font-mono text-zinc-300/85">{card.subLabel}</div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={overlayRootRef}
      className="absolute inset-0 z-30 pointer-events-none select-none overflow-hidden"
      style={{
        backgroundColor:
          isVisible || phase === "chapter-intro"
            ? phase === "chapter-intro"
              ? "rgba(2, 6, 14, 0.16)"
              : "rgba(2, 6, 14, 0.2)"
            : "rgba(2, 6, 14, 0)",
        transition: isLeaving
          ? "background-color 1100ms ease-in-out"
          : "background-color 850ms ease-out",
      }}
    >
      {/* Subtle scrim fading softly across the right showcase stage while keeping the left map bright & legible */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-700"
        style={{
          opacity: isVisible && isWideSplit ? 1 : 0,
          background:
            "linear-gradient(90deg, rgba(2,6,14,0) 0%, rgba(2,6,14,0.08) 28%, rgba(2,6,14,0.42) 55%, rgba(2,6,14,0.52) 100%)",
        }}
      />

      {/* Elegant Cartographic Locator Reticle & Callout Leader Lines */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="callout-line-grad" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor={`rgba(${accentRgb}, 0.85)`} />
            <stop offset="55%" stopColor="rgba(255, 255, 255, 0.48)" />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.62)" />
          </linearGradient>
          <linearGradient id="callout-wedge-grad" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor={`rgba(${accentRgb}, 0.12)`} />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.025)" />
          </linearGradient>
          <filter id="reticle-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor={accentHex} floodOpacity="0.65" />
          </filter>
        </defs>

        <g
          ref={calloutGroupRef}
          style={{
            opacity: 0,
            transition: "opacity 280ms ease-out",
          }}
        >
          {/* Radiating projection beam + precision corner callout lines */}
          <g
            ref={leaderGroupRef}
            style={{
              opacity: 0,
              transition: isLeaving ? "opacity 500ms ease-out" : "opacity 360ms ease-out",
            }}
          >
            <polygon ref={leaderWedgeRef} fill="url(#callout-wedge-grad)" />
            <line
              ref={leaderTopBgRef}
              stroke="rgba(0, 0, 0, 0.45)"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <line
              ref={leaderTopFgRef}
              stroke="url(#callout-line-grad)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            <line
              ref={leaderBotBgRef}
              stroke="rgba(0, 0, 0, 0.45)"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <line
              ref={leaderBotFgRef}
              stroke="url(#callout-line-grad)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            <circle
              ref={leaderTopDotRef}
              r="2.6"
              fill="#ffffff"
              stroke={accentHex}
              strokeWidth="1.2"
            />
            <circle
              ref={leaderBotDotRef}
              r="2.6"
              fill="#ffffff"
              stroke={accentHex}
              strokeWidth="1.2"
            />
          </g>

          {/* Precision Locator Reticle around the source city */}
          <g ref={reticleGroupRef} filter="url(#reticle-glow)">
            <circle
              cx="0"
              cy="0"
              r="20"
              fill="none"
              stroke="rgba(255, 255, 255, 0.36)"
              strokeWidth="1"
              strokeDasharray="6 5"
            />
            <circle
              cx="0"
              cy="0"
              r="11.5"
              fill={`rgba(${accentRgb}, 0.12)`}
              stroke={accentHex}
              strokeWidth="1.6"
            />
            <line x1="-25" y1="0" x2="-14.5" y2="0" stroke="rgba(255, 255, 255, 0.65)" strokeWidth="1.15" strokeLinecap="round" />
            <line x1="14.5" y1="0" x2="25" y2="0" stroke="rgba(255, 255, 255, 0.65)" strokeWidth="1.15" strokeLinecap="round" />
            <line x1="0" y1="-25" x2="0" y2="-14.5" stroke="rgba(255, 255, 255, 0.65)" strokeWidth="1.15" strokeLinecap="round" />
            <line x1="0" y1="14.5" x2="0" y2="25" stroke="rgba(255, 255, 255, 0.65)" strokeWidth="1.15" strokeLinecap="round" />
            <circle
              cx="0"
              cy="0"
              r="3.2"
              fill="#ffffff"
              stroke={accentHex}
              strokeWidth="1.4"
            />
          </g>
        </g>
      </svg>

      {/* Animated Flight Path Banner during long hops */}
      {phase === "fly" && flightBanner && (
        <div
          className="absolute bottom-14 -translate-x-1/2 px-5 py-2.5 rounded-full bg-zinc-950/78 border border-amber-300/35 backdrop-blur-md shadow-2xl flex items-center gap-2.5 animate-fade-in"
          style={{ left: isWideSplit ? `${Math.round(leftMapReservePx + availW * 0.5)}px` : "50%" }}
        >
          <Plane className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-sm sm:text-base font-medium tracking-wide text-amber-50 whitespace-nowrap">
            {flightBanner.originLabel} to {flightBanner.destLabel}
          </span>
          {flightBanner.distanceKm > 0 && (
            <span className="text-xs font-mono text-amber-200/85 border-l border-white/20 pl-2.5 whitespace-nowrap">
              {flightBanner.distanceKm.toLocaleString()} km
            </span>
          )}
        </div>
      )}

      {/* Subtle floating destination whisper while gliding between locations */}
      {phase === "fly" && !flightBanner && (
        <div
          className="absolute bottom-14 -translate-x-1/2 px-5 py-2.5 rounded-full bg-zinc-950/65 border border-white/15 backdrop-blur-md shadow-2xl flex items-center gap-2.5 animate-fade-in"
          style={{ left: isWideSplit ? `${Math.round(leftMapReservePx + availW * 0.5)}px` : "50%" }}
        >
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

      {/* Discovery Mode / Explore Memory Chapter Title Card (positioned over right stage so left city remains unobstructed) */}
      {phase === "chapter-intro" && chapterCard && (
        <div
          className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none"
          style={{
            paddingLeft: isWideSplit ? `${leftMapReservePx}px` : undefined,
            paddingRight: isWideSplit ? `${rightGapPx}px` : undefined,
          }}
        >
          {renderChapterIntroCard(chapterCard)}
        </div>
      )}

      {/* Right-Aligned Vertically Maximized Memory Showcase Card (10px top/bottom buffer, true aspect ratio) */}
      <div
        ref={frameCardRef}
        onContextMenu={(e) => {
          if (currentPoint) onItemContextMenu?.(e, currentPoint, videoElRef.current?.currentTime);
        }}
        className={`absolute z-30 rounded-2xl overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.88)] border border-white/20 bg-black/95 ${
          isVisible ? "pointer-events-auto" : "pointer-events-none"
        }`}
        style={{
          left: `${frameLeftPx}px`,
          top: `${frameTopPx}px`,
          width: `${frameW}px`,
          height: `${frameH}px`,
          transformOrigin: "left center",
          opacity: isVisible ? 1 : 0,
          transform: isVisible ? "scale(1)" : isLeaving ? "scale(0.88)" : "scale(0.32)",
          transition: isLeaving
            ? "opacity 1150ms cubic-bezier(0.4, 0, 0.2, 1), transform 1150ms cubic-bezier(0.4, 0, 0.2, 1)"
            : "opacity 950ms cubic-bezier(0.16, 1, 0.3, 1), transform 1050ms cubic-bezier(0.16, 1, 0.3, 1), width 380ms cubic-bezier(0.16, 1, 0.3, 1), height 380ms cubic-bezier(0.16, 1, 0.3, 1), left 380ms cubic-bezier(0.16, 1, 0.3, 1), top 380ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
        onMouseEnter={() => {
          setControlsHovered(true);
          onControlHoverChange?.(true);
        }}
        onMouseLeave={() => {
          setControlsHovered(false);
          onControlHoverChange?.(false);
        }}
      >
        <div className="relative w-full h-full flex items-center justify-center bg-black">
          {/* Outgoing slide kept visible underneath during seamless crossfade so there are no blank frames */}
          {outgoingSlide && (
            <div
              key={outgoingSlide.key}
              className="w-full h-full flex items-center justify-center pointer-events-none"
              aria-hidden="true"
            >
              {outgoingSlide.isPhotoItem || outgoingSlide.videoFailed || !outgoingSlide.mediaUrl ? (
                outgoingSlide.imgSrc ? (
                  <img
                    src={outgoingSlide.imgSrc}
                    alt=""
                    className="block w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-zinc-400">
                    <MapPin className="w-8 h-8 text-emerald-400/70" />
                    <div className="text-sm font-medium text-zinc-200">{outgoingSlide.point.locationLabel}</div>
                    <div className="text-xs font-mono opacity-75">{outgoingSlide.point.video.name}</div>
                  </div>
                )
              ) : (
                <video
                  src={outgoingSlide.mediaUrl}
                  muted
                  playsInline
                  autoPlay={false}
                  className="block w-full h-full object-cover bg-black"
                />
              )}
            </div>
          )}

          {/* Active incoming slide */}
          <div
            className={
              outgoingSlide
                ? "absolute inset-0 w-full h-full flex items-center justify-center bg-black"
                : "w-full h-full flex items-center justify-center"
            }
            style={{
              opacity: isSeamlessSwap && outgoingSlide ? (incomingReady ? 1 : 0) : 1,
              transition: isSeamlessSwap ? "opacity 650ms ease-in-out" : undefined,
            }}
          >
            {showImg ? (
              imgSrc ? (
                <img
                  key={`img-${currentPoint.video.id}`}
                  src={imgSrc}
                  alt={currentPoint.video.name}
                  onLoad={(e) => {
                    const nw = e.currentTarget.naturalWidth;
                    const nh = e.currentTarget.naturalHeight;
                    if (nw > 0 && nh > 0) {
                      setMediaAspectState({ videoId: currentPoint.video.id, aspect: nw / nh });
                    }
                    markIncomingReady();
                  }}
                  onError={markIncomingReady}
                  className="block w-full h-full object-cover"
                  style={{
                    transform: phase === "hold" ? kbEnd : kbStart,
                    transition: `transform ${Math.max(4000, holdDurationRef.current)}ms ease-in-out`,
                  }}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-zinc-400">
                  <MapPin className="w-8 h-8 text-emerald-400/70" />
                  <div className="text-sm font-medium text-zinc-200">{currentPoint.locationLabel}</div>
                  <div className="text-xs font-mono opacity-75">{currentPoint.video.name}</div>
                </div>
              )
            ) : (
              <video
                key={`vid-${currentPoint.video.id}`}
                ref={videoElRef}
                src={mediaUrl}
                poster={fallbackThumbUrl || undefined}
                autoPlay={!effectivePaused}
                muted={muted}
                playsInline
                loop={false}
                onLoadedData={markIncomingReady}
                onCanPlay={markIncomingReady}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setMediaAspectState({
                      videoId: currentPoint.video.id,
                      aspect: v.videoWidth / v.videoHeight,
                    });
                  }
                  const isLong = Number.isFinite(v.duration) && v.duration > 12;
                  const startSec = (isLong ? Math.min(v.duration * 0.15, 5) : 0) + videoStartSecRef.current;
                  if (startSec > 0 && startSec < v.duration) {
                    try {
                      v.currentTime = startSec;
                    } catch {
                      // ignore seek error
                    }
                  }
                  if (!effectivePausedRef.current) {
                    void v.play().catch(() => {});
                  }
                }}
                onError={() => {
                  setVideoFailed(true);
                  markIncomingReady();
                }}
                className="block w-full h-full object-cover bg-black"
              />
            )}
          </div>
        </div>

        {/* Elegant bottom caption gradient */}
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/88 via-black/48 to-transparent pointer-events-none" />

        {/* Caption (bottom left) and discovery buttons (bottom right), clear of the full screen control bar at the top.
            On narrow pictures wrap-reverse puts the buttons on their own line above the caption. */}
        <div className="absolute inset-x-0 bottom-0 pl-5 pr-3 pb-3 flex flex-wrap-reverse items-start justify-between gap-x-4 gap-y-2 pointer-events-none">
          <div className="min-w-0 flex-[1_1_220px]">
            <div className="flex items-center gap-2 text-white drop-shadow">
              {currentPoint.geo.isOcean ? (
                <Waves className="w-4 h-4 text-cyan-300 shrink-0" />
              ) : (
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className="text-base sm:text-lg font-semibold tracking-tight truncate">
                {currentPoint.locationLabel || "Memory Location"}
              </span>
              {!currentPoint.isPhotoItem && (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/60 border border-white/15 text-[10.5px] font-mono text-sky-200 shrink-0">
                  <Film className="w-3 h-3 text-sky-400" />
                  <span>Video</span>
                </div>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-200/85 font-mono">
              {dateText && <span>{dateText}</span>}
              {dateText && <span aria-hidden="true">·</span>}
              <span className="truncate max-w-full opacity-80">{currentPoint.video.name}</span>
            </div>
          </div>

          <div
            className={`ml-auto max-w-full flex flex-wrap items-center justify-end gap-2 transition-opacity duration-300 ${
              showCardButtons ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Explore status / Return to Show OR subtle paused indicator */}
            <div className="flex items-center gap-1.5">
              {exploreStatus?.active ? (
                <button
                  type="button"
                  onClick={exitExploreMemory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-semibold shadow-lg backdrop-blur-md cursor-pointer transition-colors"
                  title="Return to main Memory Show right where you left off"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Return to Show</span>
                </button>
              ) : (
                allowHoverPause &&
                hoverPaused &&
                !paused && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-950/75 border border-white/15 text-[11px] font-mono text-zinc-200 backdrop-blur-md">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span>Paused</span>
                  </div>
                )
              )}
            </div>

            {/* Main discovery action bar */}
            <div className="flex flex-wrap items-center justify-end gap-1.5 p-1 rounded-xl bg-zinc-950/78 border border-white/15 backdrop-blur-md shadow-2xl">
              <button
                type="button"
                onClick={() => startExploreMemory(currentPoint)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-sky-600 hover:from-emerald-500 hover:to-sky-500 text-white text-xs font-semibold shadow cursor-pointer transition-colors"
                title="Zoom into this city and watch a 30 to 90 second story of surrounding memories"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Explore Memory</span>
              </button>

              {onOpenInAlbum && matchingAlbums.length > 0 && (
                <div className="relative" ref={albumDropdownRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (matchingAlbums.length === 1) {
                        onOpenInAlbum(matchingAlbums[0], currentPoint);
                      } else {
                        setAlbumMenuOpen((o) => !o);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800/95 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
                    title={
                      matchingAlbums.length === 1
                        ? `Open in ${matchingAlbums[0].name}`
                        : "Choose an album to open this memory in"
                    }
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
                    <span>Album</span>
                    {matchingAlbums.length > 1 && <ChevronDown className="w-3 h-3 opacity-80" />}
                  </button>
                  {albumMenuOpen && matchingAlbums.length > 1 && (
                    <div
                      className="absolute right-0 bottom-full mb-1.5 min-w-[210px] overflow-y-auto rounded-xl bg-zinc-950/95 border border-zinc-700 shadow-2xl p-1 z-50"
                      style={{ maxHeight: `${Math.max(90, Math.min(220, frameH - 180))}px` }}
                    >
                      {matchingAlbums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => {
                            setAlbumMenuOpen(false);
                            onOpenInAlbum(alb, currentPoint);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-xs text-zinc-100 truncate cursor-pointer"
                        >
                          {alb.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {onOpenInList && (
                <button
                  type="button"
                  onClick={() => onOpenInList(currentPoint)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800/95 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
                  title="Open in Folders View"
                >
                  <ListIcon className="w-3.5 h-3.5 text-sky-300" />
                  <span className="hidden sm:inline">Folders</span>
                </button>
              )}

              {onPlayFull && (
                <button
                  type="button"
                  onClick={() => onPlayFull(currentPoint)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800/95 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
                  title={currentPoint.isPhotoItem ? "Open full photo viewer" : "Play full video"}
                >
                  <Play className="w-3.5 h-3.5 text-emerald-300" />
                  <span className="hidden sm:inline">Play</span>
                </button>
              )}

              {onInfo && (
                <button
                  type="button"
                  onClick={() => onInfo(currentPoint)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800/95 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
                  title="View detailed file & GPS info"
                >
                  <Info className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="hidden sm:inline">Info</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
