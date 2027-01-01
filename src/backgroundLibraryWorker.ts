import { Album, AlbumScanStats, VideoFile, isYouTubeAlbum } from "./types";
import {
  loadAlbumVideosInBuckets,
  saveAlbumMediaCacheNow,
} from "./albumMediaCache";
import {
  ensureAlbumGpsItemsLoaded,
  startBackgroundGpsScanner,
} from "./gpsIndexStore";
import { createTimeSlicer } from "./map/timeSlicer";
import {
  createNativeFileProxy,
  isTauriDesktop,
  scanNativePaths,
} from "./platformFs";
import {
  ThumbnailPrioritization,
  filmstripCache,
  generateFilmstrip,
  generateThumb,
  hasMapThumbWork,
  isBackgroundProcessingPaused,
  isPhoto,
  isQueuesPausedForUiOrPlayback,
  isUiBusy,
  safeLocalStorage,
  scanFiles,
  thumbnailCache,
} from "./utils";

export const BG_IDLE_SETTINGS_STORAGE_KEY = "stitch_dvr_bg_idle_settings_v1";
export const BG_IDLE_SETTINGS_EVENT = "stitch-bg-idle-settings-updated";
export const BG_IDLE_PROGRESS_EVENT = "stitch-bg-idle-progress-updated";

export interface BackgroundIdleSettings {
  /** Master toggle for background idle album loading, GPS parsing & thumb/filmstrip prep. */
  enabled: boolean;
  /** Re-scan cached albums when their last scan is older than autoRescanDays. */
  autoRescanEnabled: boolean;
  /** Stale cache threshold in days (default: 30 days). */
  autoRescanDays: number;
  /** Gently pre-generate thumbnails for cached albums while idle. */
  prepareThumbnails: boolean;
  /** Gently pre-generate video filmstrips for cached albums while idle. */
  prepareFilmstrips: boolean;
}

export const DEFAULT_BG_IDLE_SETTINGS: BackgroundIdleSettings = {
  enabled: true,
  autoRescanEnabled: true,
  autoRescanDays: 30,
  prepareThumbnails: true,
  prepareFilmstrips: false,
};

export interface BackgroundIdleStatus {
  running: boolean;
  phase: "idle" | "paused" | "checking_cache" | "loading_album" | "rescanning_album" | "gps_parsing" | "preparing_media";
  activeAlbumId: string | null;
  activeAlbumName: string | null;
  albumsCached: number;
  albumsTotal: number;
  albumsRescanned: number;
  thumbsPrepared: number;
  filmstripsPrepared: number;
  lastMessage: string;
  updatedAt: number;
}

const FAST_PHOTO_RE = /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif|avif|svg|tif|tiff)$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getBackgroundIdleSettings(): BackgroundIdleSettings {
  try {
    const raw = safeLocalStorage.getItem(BG_IDLE_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BackgroundIdleSettings>;
      const days =
        typeof parsed.autoRescanDays === "number" && Number.isFinite(parsed.autoRescanDays)
          ? Math.max(1, Math.min(365, Math.round(parsed.autoRescanDays)))
          : DEFAULT_BG_IDLE_SETTINGS.autoRescanDays;
      return {
        enabled:
          typeof parsed.enabled === "boolean"
            ? parsed.enabled
            : DEFAULT_BG_IDLE_SETTINGS.enabled,
        autoRescanEnabled:
          typeof parsed.autoRescanEnabled === "boolean"
            ? parsed.autoRescanEnabled
            : DEFAULT_BG_IDLE_SETTINGS.autoRescanEnabled,
        autoRescanDays: days,
        prepareThumbnails:
          typeof parsed.prepareThumbnails === "boolean"
            ? parsed.prepareThumbnails
            : DEFAULT_BG_IDLE_SETTINGS.prepareThumbnails,
        prepareFilmstrips:
          typeof parsed.prepareFilmstrips === "boolean"
            ? parsed.prepareFilmstrips
            : DEFAULT_BG_IDLE_SETTINGS.prepareFilmstrips,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_BG_IDLE_SETTINGS };
}

export function saveBackgroundIdleSettings(
  patch: Partial<BackgroundIdleSettings>,
): BackgroundIdleSettings {
  const cur = getBackgroundIdleSettings();
  const nextDays =
    typeof patch.autoRescanDays === "number" && Number.isFinite(patch.autoRescanDays)
      ? Math.max(1, Math.min(365, Math.round(patch.autoRescanDays)))
      : cur.autoRescanDays;
  const next: BackgroundIdleSettings = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    autoRescanEnabled:
      typeof patch.autoRescanEnabled === "boolean"
        ? patch.autoRescanEnabled
        : cur.autoRescanEnabled,
    autoRescanDays: nextDays,
    prepareThumbnails:
      typeof patch.prepareThumbnails === "boolean"
        ? patch.prepareThumbnails
        : cur.prepareThumbnails,
    prepareFilmstrips:
      typeof patch.prepareFilmstrips === "boolean"
        ? patch.prepareFilmstrips
        : cur.prepareFilmstrips,
  };
  try {
    safeLocalStorage.setItem(BG_IDLE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<BackgroundIdleSettings>(BG_IDLE_SETTINGS_EVENT, {
        detail: next,
      }),
    );
  }
  return next;
}

let currentStatus: BackgroundIdleStatus = {
  running: false,
  phase: "idle",
  activeAlbumId: null,
  activeAlbumName: null,
  albumsCached: 0,
  albumsTotal: 0,
  albumsRescanned: 0,
  thumbsPrepared: 0,
  filmstripsPrepared: 0,
  lastMessage: "Idle",
  updatedAt: Date.now(),
};

export function getBackgroundIdleStatus(): BackgroundIdleStatus {
  return currentStatus;
}

function emitStatus(patch: Partial<BackgroundIdleStatus>) {
  currentStatus = {
    ...currentStatus,
    ...patch,
    updatedAt: Date.now(),
  };
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<BackgroundIdleStatus>(BG_IDLE_PROGRESS_EVENT, {
        detail: currentStatus,
      }),
    );
  }
}

let workerActive = false;
let workerCancelToken = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function shouldYieldForPlayback(): boolean {
  if (isBackgroundProcessingPaused()) return true;
  if (isQueuesPausedForUiOrPlayback() || isUiBusy()) return true;
  if (ThumbnailPrioritization.isFullscreenPriorityActive) return true;
  if (ThumbnailPrioritization.isPlaying) return true;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    // Allow light work while tab is hidden, only pause during active playback
    return false;
  }
  return false;
}

async function waitUntilIdle(token: number): Promise<boolean> {
  while (workerCancelToken === token) {
    if (!getBackgroundIdleSettings().enabled) return false;
    if (!shouldYieldForPlayback()) return true;
    emitStatus({
      phase: "paused",
      lastMessage: ThumbnailPrioritization.isFullscreenPriorityActive
        ? "Paused during fullscreen playback"
        : isBackgroundProcessingPaused()
          ? "Paused by user"
          : "Waiting for playback to go idle",
    });
    await sleep(1800);
  }
  return false;
}

function computeScanStats(
  videos: VideoFile[],
  totalDirs: number,
  scanDurationMs: number,
): AlbumScanStats {
  let totalVideos = 0;
  let totalPhotos = 0;
  let totalBytes = 0;
  let totalDurationSec = 0;
  let earliestTs: number | undefined;
  let latestTs: number | undefined;
  for (let i = 0; i < videos.length; i++) {
    const v = videos[i];
    const name = v.file?.name || v.name || "";
    if (FAST_PHOTO_RE.test(name)) totalPhotos += 1;
    else totalVideos += 1;
    totalBytes += v.size || 0;
    totalDurationSec += v.duration || 0;
    if (v.startTime > 0) {
      if (earliestTs === undefined || v.startTime < earliestTs) earliestTs = v.startTime;
      if (latestTs === undefined || v.startTime > latestTs) latestTs = v.startTime;
    }
  }
  return {
    totalFiles: videos.length,
    totalVideos,
    totalPhotos,
    totalFolders: totalDirs,
    totalBytes,
    totalDurationSec: Math.round(totalDurationSec),
    earliestTimestamp: earliestTs,
    latestTimestamp: latestTs,
    scanDurationMs: Math.max(20, scanDurationMs),
    lastScannedTimestamp: Date.now(),
  };
}

function mergeVideosByPath(existing: VideoFile[], added: VideoFile[]): VideoFile[] {
  const byKey = new Map<string, VideoFile>();
  const keyOf = (v: VideoFile) => {
    const abs = v.absolutePath || (v.file as any)?.__tauriPath || "";
    if (abs) return abs.replace(/\\/g, "/").toLowerCase();
    return `${(v.relativePath || v.name || "").replace(/\\/g, "/").toLowerCase()}|${v.size || 0}|${v.lastModified || 0}`;
  };
  for (let i = 0; i < existing.length; i++) {
    byKey.set(keyOf(existing[i]), existing[i]);
  }
  for (let i = 0; i < added.length; i++) {
    const k = keyOf(added[i]);
    if (!byKey.has(k)) byKey.set(k, added[i]);
  }
  return Array.from(byKey.values()).sort((a, b) => (a.startTime || 0) - (b.startTime || 0));
}

export interface BackgroundLibraryWorkerHooks {
  getAlbums: () => Album[];
  getCachedVideos: (albumId: string) => VideoFile[] | undefined;
  onAlbumVideosLoaded: (albumId: string, videos: VideoFile[], stats?: AlbumScanStats) => void;
  getPictureDuration: () => number;
  getIsScanningActive: () => boolean;
}

export function stopBackgroundLibraryWorker(): void {
  workerCancelToken += 1;
  workerActive = false;
  emitStatus({
    running: false,
    phase: "idle",
    activeAlbumId: null,
    activeAlbumName: null,
    lastMessage: "Stopped",
  });
}

export function startBackgroundLibraryWorker(hooks: BackgroundLibraryWorkerHooks): void {
  if (workerActive) return;
  const settings = getBackgroundIdleSettings();
  if (!settings.enabled) return;

  workerActive = true;
  const token = ++workerCancelToken;
  const bgLoadedVideos = new Map<string, VideoFile[]>();
  const processedThisCycle = new Set<string>();
  const cacheSavedAt = new Map<string, number>();
  const warmedThumbIds = new Set<string>();
  const warmedStripIds = new Set<string>();
  let albumsRescanned = 0;
  let thumbsPrepared = 0;
  let filmstripsPrepared = 0;

  void (async () => {
    try {
      // Let initial render & album restore complete smoothly first
      await sleep(3500);

      while (workerCancelToken === token) {
        const cfg = getBackgroundIdleSettings();
        if (!cfg.enabled) break;

        if (hooks.getIsScanningActive()) {
          await sleep(2500);
          continue;
        }

        const ok = await waitUntilIdle(token);
        if (!ok || workerCancelToken !== token) break;

        const allAlbums = hooks.getAlbums().filter((a): a is Extract<Album, { kind?: 'local' }> => !isYouTubeAlbum(a));
        const eligibleAlbums = allAlbums.filter(
          (a) => !a.isMapCollection && (a.directories?.length || 0) > 0,
        );

        emitStatus({
          running: true,
          albumsTotal: eligibleAlbums.length,
        });

        // Step 1: Ensure every album is cached (Background Full Load if missing,
        // or re-scan ONLY if autoRescanEnabled && older than autoRescanDays).
        let cachedCount = 0;
        let didWorkThisPass = false;

        for (let i = 0; i < eligibleAlbums.length; i++) {
          if (workerCancelToken !== token) break;
          if (hooks.getIsScanningActive()) break;
          const idleOk = await waitUntilIdle(token);
          if (!idleOk) break;

          const alb = eligibleAlbums[i];
          await ensureAlbumGpsItemsLoaded(alb.id);

          const liveCfg = getBackgroundIdleSettings();
          if (!liveCfg.enabled) break;

          emitStatus({
            running: true,
            phase: "checking_cache",
            activeAlbumId: alb.id,
            activeAlbumName: alb.name,
            albumsTotal: eligibleAlbums.length,
            lastMessage: `Checking cache for "${alb.name}"`,
          });

          // The app lets go of albums that were not opened lately. Hand back the copy kept here,
          // because reading all albums again keeps the program busy for a minute or more.
          const existingRam = hooks.getCachedVideos(alb.id) ?? bgLoadedVideos.get(alb.id);
          // Read it once and use the copy in memory on later passes.
          let savedAt = existingRam?.length ? cacheSavedAt.get(alb.id) : undefined;
          let stored: VideoFile[] = [];
          if (savedAt === undefined) {
            const isAborted = () => workerCancelToken !== token;
            const slicer = createTimeSlicer(
              () => (isUiBusy() || ThumbnailPrioritization.isPlaying ? "wait" : { workMs: 6, restMs: 8 }),
              isAborted,
            );
            // The program goes through these files right away, so their File objects are made here
            const rec = await loadAlbumVideosInBuckets(alb.id, slicer, { isAborted, lazyFiles: false });
            if (rec?.videos.length) {
              stored = rec.videos;
              savedAt = rec.savedAt;
              cacheSavedAt.set(alb.id, savedAt);
            }
          }

          if (savedAt !== undefined) {
            cachedCount += 1;
            const rehydrated =
              existingRam && existingRam.length > 0
                ? existingRam
                : stored;
            if (rehydrated.length > 0) {
              bgLoadedVideos.set(alb.id, rehydrated);
              if (!hooks.getCachedVideos(alb.id)?.length) {
                hooks.onAlbumVideosLoaded(alb.id, rehydrated);
              }
            }

            // Check stale threshold (default 30 days)
            const lastScanMs = alb.scanStats?.lastScannedTimestamp || savedAt;
            const ageMs = lastScanMs > 0 ? Date.now() - lastScanMs : Infinity;
            const maxAgeMs = Math.max(1, liveCfg.autoRescanDays) * DAY_MS;
            const shouldRescanStale =
              liveCfg.autoRescanEnabled &&
              isTauriDesktop() &&
              ageMs > maxAgeMs &&
              !processedThisCycle.has(`rescan:${alb.id}`);

            if (!shouldRescanStale) {
              // Explicitly skip re-scanning fresh cached albums
              await sleep(60);
              continue;
            }

            processedThisCycle.add(`rescan:${alb.id}`);
            didWorkThisPass = true;
            emitStatus({
              running: true,
              phase: "rescanning_album",
              activeAlbumId: alb.id,
              activeAlbumName: alb.name,
              albumsCached: cachedCount,
              lastMessage: `Re-scanning stale album "${alb.name}" (>${liveCfg.autoRescanDays}d)`,
            });

            try {
              const startedAt = Date.now();
              const entries = await scanNativePaths(
                alb.directories,
                alb.includePhotos !== false,
                alb.includeVideos !== false,
                alb.includeSubfolders !== false,
              );
              if (workerCancelToken !== token) break;
              const existingKeys = new Set<string>();
              for (const ev of rehydrated) {
                const abs = (ev.absolutePath || (ev.file as any)?.__tauriPath || "")
                  .replace(/\\/g, "/")
                  .toLowerCase();
                if (abs) existingKeys.add(abs);
              }
              const newFiles = entries
                .filter((en) => !existingKeys.has(en.path.replace(/\\/g, "/").toLowerCase()))
                .map((en) => createNativeFileProxy(en));

              let merged = rehydrated;
              if (newFiles.length > 0) {
                const indexedAdded: VideoFile[] = [];
                const CHUNK = 120;
                for (let c = 0; c < newFiles.length; c += CHUNK) {
                  if (workerCancelToken !== token) break;
                  const canRun = await waitUntilIdle(token);
                  if (!canRun) break;
                  const chunk = newFiles.slice(c, c + CHUNK);
                  const scanned = await scanFiles(
                    chunk,
                    () => {},
                    alb.includePhotos !== false,
                    undefined,
                    hooks.getPictureDuration(),
                    alb.includeVideos !== false,
                    undefined,
                    false,
                  );
                  for (const item of scanned) indexedAdded.push(item);
                  await sleep(40);
                }
                merged = mergeVideosByPath(rehydrated, indexedAdded);
              }

              const stats = computeScanStats(
                merged,
                alb.directories.length,
                Date.now() - startedAt,
              );
              await saveAlbumMediaCacheNow(alb, merged, stats);
              bgLoadedVideos.set(alb.id, merged);
              hooks.onAlbumVideosLoaded(alb.id, merged, stats);
              albumsRescanned += 1;
              emitStatus({
                albumsRescanned,
                lastMessage: `Updated "${alb.name}" cache (${merged.length.toLocaleString()} items)`,
              });
            } catch {
              // Drive may be unplugged/unavailable — skip quietly
            }
            await sleep(200);
            continue;
          }

          // Not cached yet → Background Full Load (Tauri desktop only; browser requires user gesture for permissions)
          if (isTauriDesktop() && !processedThisCycle.has(`load:${alb.id}`)) {
            processedThisCycle.add(`load:${alb.id}`);
            didWorkThisPass = true;
            emitStatus({
              running: true,
              phase: "loading_album",
              activeAlbumId: alb.id,
              activeAlbumName: alb.name,
              albumsCached: cachedCount,
              lastMessage: `Background caching "${alb.name}" for faster open`,
            });
            try {
              const startedAt = Date.now();
              const entries = await scanNativePaths(
                alb.directories,
                alb.includePhotos !== false,
                alb.includeVideos !== false,
                alb.includeSubfolders !== false,
              );
              if (workerCancelToken !== token) break;
              if (entries.length > 0) {
                const proxies = entries.map((en) => createNativeFileProxy(en));
                const indexed: VideoFile[] = [];
                const CHUNK = 120;
                for (let c = 0; c < proxies.length; c += CHUNK) {
                  if (workerCancelToken !== token) break;
                  const canRun = await waitUntilIdle(token);
                  if (!canRun) break;
                  const chunk = proxies.slice(c, c + CHUNK);
                  const scanned = await scanFiles(
                    chunk,
                    () => {},
                    alb.includePhotos !== false,
                    undefined,
                    hooks.getPictureDuration(),
                    alb.includeVideos !== false,
                    undefined,
                    false,
                  );
                  for (const item of scanned) indexed.push(item);
                  await sleep(35);
                }
                if (indexed.length > 0) {
                  indexed.sort((a, b) => (a.startTime || 0) - (b.startTime || 0));
                  const stats = computeScanStats(
                    indexed,
                    alb.directories.length,
                    Date.now() - startedAt,
                  );
                  await saveAlbumMediaCacheNow(alb, indexed, stats);
                  bgLoadedVideos.set(alb.id, indexed);
                  hooks.onAlbumVideosLoaded(alb.id, indexed, stats);
                  cachedCount += 1;
                }
              }
            } catch {
              // Drive disconnected or unreadable — skip silently
            }
          }
          await sleep(120);
        }

        emitStatus({
          albumsCached: cachedCount,
          albumsTotal: eligibleAlbums.length,
        });

        // Step 2: Run Album & GPS parsing globally no matter which page is open
        if (workerCancelToken === token && getBackgroundIdleSettings().enabled) {
          emitStatus({
            phase: "gps_parsing",
            lastMessage: "Parsing GPS metadata across albums",
          });
          startBackgroundGpsScanner(
            () => hooks.getAlbums().filter((a) => !isYouTubeAlbum(a)),
            (alb) => {
              const ram = hooks.getCachedVideos(alb.id);
              if (ram && ram.length > 0) return ram;
              return bgLoadedVideos.get(alb.id) || [];
            },
          );
        }

        // Step 3: Gently pre-warm thumbnails / filmstrips when completely idle
        const prepCfg = getBackgroundIdleSettings();
        if (
          workerCancelToken === token &&
          prepCfg.enabled &&
          (prepCfg.prepareThumbnails || prepCfg.prepareFilmstrips) &&
          !hasMapThumbWork() &&
          !shouldYieldForPlayback()
        ) {
          let warmedThisPass = 0;
          const MAX_THUMBS_PER_PASS = 6;
          const MAX_STRIPS_PER_PASS = 2;
          let stripsThisPass = 0;

          for (const alb of eligibleAlbums) {
            if (workerCancelToken !== token || shouldYieldForPlayback() || hasMapThumbWork()) break;
            const list = hooks.getCachedVideos(alb.id) || bgLoadedVideos.get(alb.id) || [];
            if (list.length === 0) continue;

            // Sample evenly across the album so opening anywhere feels warm
            const step = Math.max(1, Math.floor(list.length / 48));
            for (let idx = 0; idx < list.length; idx += step) {
              if (workerCancelToken !== token || shouldYieldForPlayback() || hasMapThumbWork()) break;
              const v = list[idx];
              if (!v || !v.file) continue;

              if (
                prepCfg.prepareThumbnails &&
                warmedThisPass < MAX_THUMBS_PER_PASS &&
                !warmedThumbIds.has(v.id) &&
                !thumbnailCache.has(v.id)
              ) {
                warmedThumbIds.add(v.id);
                warmedThisPass += 1;
                emitStatus({
                  phase: "preparing_media",
                  activeAlbumId: alb.id,
                  activeAlbumName: alb.name,
                  lastMessage: `Preparing thumbnail (${alb.name})`,
                });
                try {
                  const dataUrl = await generateThumb(v.file, 1, undefined, "background");
                  if (dataUrl) {
                    thumbnailCache.set(v.id, dataUrl);
                    thumbsPrepared += 1;
                    emitStatus({ thumbsPrepared });
                  }
                } catch {
                  // ignore individual item decode failure
                }
                await sleep(220);
              }

              if (
                prepCfg.prepareFilmstrips &&
                stripsThisPass < MAX_STRIPS_PER_PASS &&
                !isPhoto(v.file) &&
                !warmedStripIds.has(v.id) &&
                !filmstripCache.has(v.id)
              ) {
                warmedStripIds.add(v.id);
                stripsThisPass += 1;
                emitStatus({
                  phase: "preparing_media",
                  activeAlbumId: alb.id,
                  activeAlbumName: alb.name,
                  lastMessage: `Preparing filmstrip (${alb.name})`,
                });
                try {
                  const strip = await generateFilmstrip(v.file, 6, 0, undefined, undefined, false);
                  if (strip) {
                    filmstripCache.set(v.id, strip);
                    filmstripsPrepared += 1;
                    emitStatus({ filmstripsPrepared });
                  }
                } catch {
                  // ignore
                }
                await sleep(350);
              }

              if (
                warmedThisPass >= MAX_THUMBS_PER_PASS &&
                (!prepCfg.prepareFilmstrips || stripsThisPass >= MAX_STRIPS_PER_PASS)
              ) {
                break;
              }
            }
            if (warmedThisPass >= MAX_THUMBS_PER_PASS) break;
          }
          if (warmedThisPass > 0 || stripsThisPass > 0) didWorkThisPass = true;
        }

        emitStatus({
          running: true,
          phase: "idle",
          activeAlbumId: null,
          activeAlbumName: null,
          lastMessage: didWorkThisPass
            ? "Cycle complete, standing by while idle"
            : `All ${cachedCount} cached album${cachedCount === 1 ? "" : "s"} ready`,
        });

        // Wait before next gentle background check
        await sleep(didWorkThisPass ? 8000 : 30000);
      }
    } finally {
      if (workerCancelToken === token) {
        workerActive = false;
        emitStatus({ running: false, phase: "idle" });
      }
    }
  })();
}
