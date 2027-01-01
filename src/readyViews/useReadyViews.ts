import { useCallback, useEffect, useRef, useState } from "react";
import {
  ThumbnailPrioritization,
  hasMapThumbWork,
  isBackgroundProcessingPaused,
  isMouseMoving,
  isPlaybackSettling,
  isUiBusy,
  isViewTransitionBusy,
} from "../utils";

/**
 * Gets Albums, then Cinema, then the Map ready while nothing else happens, as if they had been
 * opened before. Playback always goes first: preparing stops as soon as something plays, and goes
 * on later. Thumbnails for a map that is on screen go first as well.
 */

type KeptView = "albums" | "cinema";
const ORDER: readonly KeptView[] = ["albums", "cinema"];

const TICK_MS = 500;
/** Nothing happened for this long. */
const IDLE_FOR_MS = 2000;
/** Time for the saved thumbnails and their pictures. */
const ALBUMS_TAKE_MS = 3000;
const PICTURES_TAKE_MS = 4000;
const GIVE_UP_AFTER_MS = 10 * 60_000;
/** A screen in the background is brought up to date at most this often. */
const REFRESH_EVERY_MS = 2 * 60_000;
/** Without this much room in the page's memory, screens load when they are opened, as before. */
const MIN_FREE_BYTES = 800 * 1024 * 1024;

const isPlaybackBusy = (): boolean =>
  ThumbnailPrioritization.isPlaying ||
  ThumbnailPrioritization.isScrubbing ||
  ThumbnailPrioritization.isFullscreenPriorityActive ||
  isPlaybackSettling() ||
  isBackgroundProcessingPaused();

const isIdle = (): boolean =>
  !isPlaybackBusy() && !hasMapThumbWork() && !isUiBusy() && !isViewTransitionBusy() && !isMouseMoving(1500);

const hasRoom = (): boolean => {
  const memory = (performance as any).memory;
  return !memory?.jsHeapSizeLimit || memory.jsHeapSizeLimit - memory.usedJSHeapSize > MIN_FREE_BYTES;
};

export interface ReadyViewsOptions {
  /** The program has started and is not busy reading folders. */
  isOn: boolean;
  viewMode: string;
  /** Changes with the albums and the files that the screens show. */
  contentKey: string;
  /** False while Album Cinema is open: both use the same lists. */
  canPrepareCinema: boolean;
  /** Null when the program was started without the map. Resolves to true when the map is ready. */
  prepareMap: ((shouldStop: () => boolean) => Promise<boolean>) | null;
}

export function useReadyViews(options: ReadyViewsOptions) {
  const { isOn, viewMode } = options;
  /** 0 until the screen is there; goes up when it has to be brought up to date. */
  const [versions, setVersions] = useState<Record<KeptView, number>>({ albums: 0, cinema: 0 });
  const [preparing, setPreparing] = useState<KeptView | null>(null);
  const latestRef = useRef(options);
  latestRef.current = options;
  const jobRef = useRef({
    idleSince: 0,
    step: null as KeptView | null,
    stepSince: 0,
    cinemaReadyAt: 0,
    done: {} as Partial<Record<KeptView, { key: string; at: number }>>,
    isMapDone: false,
    isMapBusy: false,
    mapTriedAt: 0,
  });

  // A screen that was opened stays ready afterwards.
  useEffect(() => {
    if (isOn && (viewMode === "albums" || viewMode === "cinema")) {
      setVersions((prev) => (prev[viewMode] ? prev : { ...prev, [viewMode]: 1 }));
    }
  }, [isOn, viewMode]);

  useEffect(() => {
    const job = jobRef.current;
    if (!isOn) return;
    let isStopped = false;

    const finish = (id: KeptView) => {
      job.done[id] = { key: latestRef.current.contentKey, at: Date.now() };
    };

    const tick = () => {
      const { viewMode: shown, contentKey, canPrepareCinema, prepareMap } = latestRef.current;
      const now = Date.now();
      if (!isIdle()) job.idleSince = 0;
      else job.idleSince ||= now;
      if (shown === "albums" || shown === "cinema") finish(shown);

      if (job.step) {
        const isDone =
          job.step === "albums"
            ? now - job.stepSince > ALBUMS_TAKE_MS
            : (job.cinemaReadyAt > 0 && now - job.cinemaReadyAt > PICTURES_TAKE_MS) ||
              now - job.stepSince > GIVE_UP_AFTER_MS;
        const mustStop = isPlaybackBusy() || shown === job.step || (job.step === "cinema" && !canPrepareCinema);
        if (!isDone && !mustStop) return;
        if (isDone) finish(job.step);
        job.step = null;
        setPreparing(null);
        return;
      }

      if (job.isMapBusy || !job.idleSince || now - job.idleSince < IDLE_FOR_MS || !hasRoom()) return;
      const next = ORDER.find((id) => {
        if (id === shown || (id === "cinema" && !canPrepareCinema)) return false;
        const done = job.done[id];
        return !done || (done.key !== contentKey && now - done.at > REFRESH_EVERY_MS);
      });
      if (next) {
        job.step = next;
        job.stepSince = now;
        job.cinemaReadyAt = 0;
        setVersions((prev) => ({ ...prev, [next]: prev[next] + 1 }));
        setPreparing(next);
        return;
      }
      if (!prepareMap || job.isMapDone || shown === "map" || now - job.mapTriedAt < REFRESH_EVERY_MS) return;
      job.isMapBusy = true;
      let wasInterrupted = false;
      void prepareMap(() => {
        wasInterrupted = isStopped || isPlaybackBusy();
        return wasInterrupted;
      })
        .then((isReady) => {
          job.isMapDone = isReady && !wasInterrupted;
        })
        .catch((err) => console.warn("[Ready views] The map could not be prepared:", err))
        .finally(() => {
          job.isMapBusy = false;
          // Interrupted by playback: go on at the next quiet moment.
          job.mapTriedAt = wasInterrupted ? 0 : Date.now();
        });
    };

    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      isStopped = true;
      window.clearInterval(timer);
      job.idleSince = 0;
      job.step = null;
      setPreparing(null);
    };
  }, [isOn]);

  const onCinemaPrepared = useCallback(() => {
    jobRef.current.cinemaReadyAt ||= Date.now();
  }, []);

  return { versions, preparing, onCinemaPrepared };
}
