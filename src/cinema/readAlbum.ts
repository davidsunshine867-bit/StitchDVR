import { useSyncExternalStore } from "react";
import type { VideoFile } from "../types";
import { extractRealMediaGps, reverseGeocodeCoords } from "../gpsUtils";
import {
  ensureAlbumGpsItemsLoaded,
  getAnyCachedGpsRecordForVideo,
  resolveRealGpsForVideoSync,
  setAlbumGpsItemRecord,
} from "../gpsIndexStore";
import { ensureOfflineCitiesLoaded } from "../map/offlineMapData";
import { checkPathsExist } from "../platformFs";
import { ThumbnailPrioritization } from "../utils";
import { videoPath } from "./cinemaLibrary";

/** Reads where every file of an album was made, for "Load Entire Album to Cinema". */

export interface AlbumReading {
  key: string;
  total: number;
  done: number;
  /** Files with a position. */
  located: number;
  startedAt: number;
  isFinished: boolean;
  /** The user went on to Cinema; the rest is read while nothing plays. */
  isInBackground: boolean;
  /** How many could not be asked, because their drive is not there. */
  missing: number;
}

const AT_ONCE = 24;
const REPORT_EVERY_MS = 120;

let reading: AlbumReading | null = null;
let run = 0;
const listeners = new Set<() => void>();
const publish = (next: AlbumReading | null) => {
  reading = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useAlbumReading = () => useSyncExternalStore(subscribe, () => reading);

export const isAlbumRead = () => reading?.isFinished === true;

export const readInBackground = () => reading && publish({ ...reading, isInBackground: true });

export function stopReading(): void {
  run++;
  publish(null);
}

const rest = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Files whose place was read before, by this or by the map, cost next to nothing. */
export async function readAlbum(key: string, albumId: string, files: VideoFile[], albumTotal: number, isInBackground: boolean): Promise<void> {
  const mine = ++run;
  // Shows and movies have no place, and are known by their names.
  let done = albumTotal - files.length;
  let located = 0;
  let missing = 0;
  const base = { key, total: albumTotal, startedAt: Date.now(), isFinished: false, isInBackground };
  publish({ ...base, done, located, missing });
  let reportedAt = Date.now();
  const report = () => {
    if (mine !== run || Date.now() - reportedAt < REPORT_EVERY_MS) return;
    reportedAt = Date.now();
    publish({ ...reading!, done, located, missing });
  };

  await Promise.all([ensureOfflineCitiesLoaded(), ensureAlbumGpsItemsLoaded(albumId)]);
  if (mine !== run) return;
  const unread: VideoFile[] = [];
  for (let i = 0; i < files.length; i++) {
    if (i % 2000 === 1999) {
      await rest(0);
      if (mine !== run) return;
    }
    const isLocated = resolveRealGpsForVideoSync(files[i]) !== null;
    if (isLocated || getAnyCachedGpsRecordForVideo(files[i])) {
      done++;
      if (isLocated) located++;
      report();
    } else unread.push(files[i]);
  }

  const total = files.length;
  const readOne = async (file: VideoFile) => {
    const path = file.absolutePath || (file.file as any)?.__tauriPath || "";
    const found = await extractRealMediaGps(file.file as any, path).catch(() => null);
    if (mine !== run) return;
    const gps = found?.gps ?? null;
    setAlbumGpsItemRecord(albumId, file, gps, gps ? found?.locationName || reverseGeocodeCoords(gps).label : null, total, false);
    if (gps) located++;
  };
  for (let i = 0; i < unread.length; i += AT_ONCE) {
    while (reading?.isInBackground && ThumbnailPrioritization.isPlaying) {
      await rest(1500);
      if (mine !== run) return;
    }
    const batch = unread.slice(i, i + AT_ONCE);
    const exist = await checkPathsExist(batch.map(videoPath));
    const next = batch.filter((_, k) => exist[k]);
    missing += batch.length - next.length;
    done += batch.length - next.length;
    // A few at a time: more only makes a hard drive jump back and forth.
    const workers = reading?.isInBackground ? 2 : 6;
    await Promise.all(
      Array.from({ length: workers }, async () => {
        for (let file = next.shift(); file && mine === run; file = next.shift()) {
          await readOne(file);
          done++;
          report();
        }
      }),
    );
    if (mine !== run) return;
    if (reading?.isInBackground) await rest(50);
  }
  if (mine === run) publish({ ...reading!, done, located, missing, isFinished: true });
}
