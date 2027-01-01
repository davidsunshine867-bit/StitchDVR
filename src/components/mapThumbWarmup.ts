import type { VideoFile } from "../types";
import {
  areBothEnginesFree,
  emitPerfSpan,
  isBackgroundProcessingPaused,
  isMapWorkBusy,
  isMouseMoving,
  isPhoto,
  isPreviewPlaybackActive,
  noteMapThumbWork,
  thumbnailCache,
  ThumbnailPrioritization,
} from "../utils";
import { isTauriDesktop } from "../platformFs";
import { canStoreThumbs, lookUpStoredThumbs } from "../thumbDiskStore";
import { getMediaQualitySettings } from "./mediaQualitySettings";
import {
  getMapThumbVariant,
  hasMapThumbFailed,
  isMapThumbQueueBusy,
  isMapThumbReady,
  isMapThumbRequested,
  loadStoredMapThumbs,
  makeMapThumbAhead,
} from "./mapThumbnailHelper";

/**
 * Makes map thumbnails ahead of time. The open group comes first, until it is complete. Then the
 * first page of every group in view, then the second page of each, and so on. Last comes the rest of
 * the map. Playback, the preview under the mouse and the thumbnails on screen go before all of this;
 * while the map is on screen, pictures for the player, Cinema and Albums come after it.
 */

export interface MapThumbView {
  /** Changes when other groups come into view. */
  signature: string;
  getGroups: () => VideoFile[][];
  /** Everything on the map, also out of view. Another list means other contents. */
  allPoints: ReadonlyArray<{ video: VideoFile }>;
}

/** As many as an expanded group shows at most. */
const PAGE_SIZE = 36;
/** Memory is shared with the other views; the rest waits on the disk. */
const MEMORY_SHARE = 1500;
const VIEW_CHECK_MS = 1000;
const LOAD_CHUNK = 64;

const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
const PHOTO_WORKERS = Math.max(2, Math.min(6, Math.floor(cores / 2)));
const PROCESSOR_VIDEO_WORKERS = cores >= 12 ? 4 : cores >= 8 ? 2 : 1;

type Worker = "photo" | "cpu" | "gpu";
const running: Record<Worker, number> = { photo: 0, cpu: 0, gpu: 0 };
const inProgress = new Set<string>();

let pumpTimer: number | null = null;
let isLookingUp = false;

const isMissing = (video: VideoFile): boolean =>
  Boolean(video.file) &&
  !inProgress.has(video.id) &&
  !isMapThumbRequested(video) &&
  !hasMapThumbFailed(video) &&
  !isMapThumbReady(video);

/** On the disk it must be made in any case; in memory only as long as it doesn't push out others. */
const isWorthMaking = (): boolean => canStoreThumbs() || thumbnailCache.size < MEMORY_SHARE;

// ---------------------------------------------------------------- the open group

interface OpenGroup {
  videos: VideoFile[];
  getWindow: () => { start: number; end: number };
  frontier: number;
  isLookedUp: boolean;
}
let openGroup: OpenGroup | null = null;

/** The group that is expanded now, and which of its items are on screen. */
export function setOpenGroup(
  videos: VideoFile[],
  getWindow: () => { start: number; end: number },
): () => void {
  const group: OpenGroup = { videos, getWindow, frontier: 0, isLookedUp: false };
  openGroup = group;
  void lookUpStoredThumbs(videos, getMapThumbVariant()).then(async () => {
    group.isLookedUp = true;
    wakeMapThumbWarmup();
    // Scrubbing through the group then doesn't even have to wait for the disk
    if (!isTauriDesktop() || videos.length > MEMORY_SHARE) return;
    for (let i = 0; i < videos.length && openGroup === group; i += LOAD_CHUNK) {
      await loadStoredMapThumbs(videos.slice(i, i + LOAD_CHUNK));
    }
  });
  return () => {
    if (openGroup === group) openGroup = null;
  };
}

function pickFromOpenGroup(group: OpenGroup): VideoFile | null {
  const { videos } = group;
  const { start, end } = group.getWindow();
  const size = end - start;
  for (let i = Math.max(0, start); i < Math.min(videos.length, end + size); i++) {
    if (isMissing(videos[i])) return videos[i];
  }
  for (let i = Math.min(videos.length, start) - 1; i >= Math.max(0, start - size); i--) {
    if (isMissing(videos[i])) return videos[i];
  }
  if (!isWorthMaking()) return null;
  while (group.frontier < videos.length && !isMissing(videos[group.frontier])) group.frontier++;
  return videos[group.frontier] ?? null;
}

// ---------------------------------------------------------------- all groups in view

let getView: (() => MapThumbView | null) | null = null;
let isInFront: () => boolean = () => false;
let view: {
  signature: string;
  groups: VideoFile[][];
  allPoints: MapThumbView["allPoints"];
  page: VideoFile[];
  pageNo: number;
  at: number;
} | null = null;
let isViewDone = false;
let lastViewCheckAt = -Infinity;
let madeForView = 0;
let viewStartedAt = 0;

/** Looks at the map now and then, so that it doesn't have to report every movement. */
function refreshView(): void {
  const now = performance.now();
  if (now - lastViewCheckAt < VIEW_CHECK_MS) return;
  lastViewCheckAt = now;
  const next = getView?.() ?? null;
  const signature = next ? `${next.signature}#${getMapThumbVariant()}` : "";
  if (signature === (view?.signature ?? "")) {
    if (view && next) view.allPoints = next.allPoints;
    return;
  }
  view = next && { signature, groups: next.getGroups(), allPoints: next.allPoints, page: [], pageNo: -1, at: 0 };
  isViewDone = view === null;
  madeForView = 0;
  viewStartedAt = now;
}

function pickFromView(): VideoFile | null {
  while (view && !isViewDone && isWorthMaking()) {
    while (view.at < view.page.length) {
      const video = view.page[view.at];
      if (isMissing(video)) return video;
      view.at++;
    }
    const pageNo = view.pageNo + 1;
    const from = pageNo * PAGE_SIZE;
    const page = view.groups.flatMap((videos) => videos.slice(from, from + PAGE_SIZE));
    if (page.length === 0) {
      isViewDone = true;
      if (madeForView > 0) {
        const seconds = Math.round((performance.now() - viewStartedAt) / 1000);
        emitPerfSpan("ENGINE", `Map thumbnails: ${madeForView} made for the area in view in ${seconds} s`);
      }
      return null;
    }
    Object.assign(view, { page, pageNo, at: 0 });
    if (isTauriDesktop()) {
      isLookingUp = true;
      void lookUpStoredThumbs(page, getMapThumbVariant()).finally(() => {
        isLookingUp = false;
        wakeMapThumbWarmup();
      });
      return null;
    }
  }
  return null;
}

const REST_CHUNK = 1000;
/** Jobs that had to stop are at most this far back. */
const REST_STEP_BACK = 100;
let rest: { points: MapThumbView["allPoints"]; variant: string; at: number; lookedUpTo: number } | null = null;

/** What is out of view, once everything in view is there. Only for the disk: memory is too small. */
function pickFromRest(): VideoFile | null {
  if (!view || !isViewDone || !isTauriDesktop() || !canStoreThumbs()) return null;
  const variant = getMapThumbVariant();
  const points = view.allPoints;
  if (rest?.points !== points || rest.variant !== variant) rest = { points, variant, at: 0, lookedUpTo: 0 };
  while (rest.at < points.length) {
    if (rest.at >= rest.lookedUpTo) {
      const chunk = points.slice(rest.lookedUpTo, rest.lookedUpTo + REST_CHUNK).map((p) => p.video);
      rest.lookedUpTo += REST_CHUNK;
      isLookingUp = true;
      void lookUpStoredThumbs(chunk, variant).finally(() => {
        isLookingUp = false;
        wakeMapThumbWarmup();
      });
      return null;
    }
    const { video } = points[rest.at];
    if (isMissing(video)) return video;
    rest.at++;
  }
  return null;
}

/**
 * Call with a function that tells what the map shows, or null when it shows no thumbnails, and one
 * that tells whether the main window shows the map.
 */
export function startMapViewWarmup(getCurrentView: () => MapThumbView | null, isMapInFront: () => boolean): () => void {
  getView = getCurrentView;
  isInFront = isMapInFront;
  lastViewCheckAt = -Infinity;
  wakeMapThumbWarmup();
  return () => {
    if (getView !== getCurrentView) return;
    getView = null;
    view = null;
    rest = null;
    isInFront = () => false;
    noteMapThumbWork(false);
    if (pumpTimer !== null) window.clearTimeout(pumpTimer);
    pumpTimer = null;
  };
}

// ---------------------------------------------------------------- the workers

const isBlocked = (): boolean =>
  ThumbnailPrioritization.isPlaying ||
  isPreviewPlaybackActive() ||
  isBackgroundProcessingPaused() ||
  isMapWorkBusy() ||
  isMapThumbQueueBusy();

function pickWorker(video: VideoFile): Worker | null {
  // The map stays smooth under the mouse
  const isCareful = isMouseMoving(400);
  if (isPhoto(video)) return running.photo < (isCareful ? 2 : PHOTO_WORKERS) ? "photo" : null;
  const gpuWorkers = Math.max(1, getMediaQualitySettings().mapConcurrentVideos || 2);
  if (running.gpu < (isCareful ? 1 : gpuWorkers)) return "gpu";
  if (areBothEnginesFree() && running.cpu < (isCareful ? 1 : PROCESSOR_VIDEO_WORKERS)) return "cpu";
  return null;
}

function schedulePump(delayMs: number): void {
  if (pumpTimer !== null) return;
  pumpTimer = window.setTimeout(() => {
    pumpTimer = null;
    pump();
  }, delayMs);
}

export function wakeMapThumbWarmup(): void {
  if (pumpTimer !== null) window.clearTimeout(pumpTimer);
  pumpTimer = null;
  schedulePump(0);
}

function pump(): void {
  if (!getView && !openGroup) return;
  if (isBlocked()) {
    if (isMapThumbQueueBusy()) noteMapThumbWork(isInFront());
    schedulePump(250);
    return;
  }
  refreshView();
  for (;;) {
    const group = openGroup;
    if (group && !group.isLookedUp) break;
    const fromGroup = group && pickFromOpenGroup(group);
    const fromView = fromGroup || isLookingUp ? null : pickFromView();
    const video = fromGroup || fromView || (isLookingUp ? null : pickFromRest());
    if (!video) break;
    const worker = pickWorker(video);
    if (!worker) break;

    running[worker]++;
    inProgress.add(video.id);
    const keepInMemory = Boolean(fromGroup) || (Boolean(fromView) && thumbnailCache.size < MEMORY_SHARE);
    void makeMapThumbAhead(video, worker === "cpu" ? "cpu" : "gpu", keepInMemory).then((result) => {
      running[worker]--;
      inProgress.delete(video.id);
      if (result === "done" && fromView) madeForView++;
      if (result === "retry" && view) view.at = 0;
      if (result === "retry" && rest) rest.at = Math.max(0, rest.at - REST_STEP_BACK);
      wakeMapThumbWarmup();
    });
  }
  const isAtWork =
    running.photo + running.cpu + running.gpu > 0 || isLookingUp || Boolean(openGroup && !openGroup.isLookedUp);
  noteMapThumbWork(isAtWork && isInFront());
  // Finished jobs wake it as well; this notices when the map moves
  schedulePump(VIEW_CHECK_MS);
}
