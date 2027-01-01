import { useCallback, useEffect, useRef, useState } from "react";
import { getAlbumMediaSavedTimes } from "../albumMediaCache";
import { collectAllMedia, forgetAlbumList, requestMapData, type AllMedia, type MapDataSources } from "../map/mapDataset";
import type { VideoFile } from "../types";

/** The files of every album, for "Load Entire Album to Cinema". The map's lists are used, and its places. */

export interface AllMediaSources extends MapDataSources {
  openAlbumId: string;
  /** The open album is still being read. */
  isAlbumLoading: boolean;
  /** False when the program was started without the map. */
  canUseMap: boolean;
}

export interface AllMediaProgress {
  albumName: string;
  albumsDone: number;
  albumsTotal: number;
  files: number;
}

/** Albums that the program read in the background are noticed this often. */
const LOOK_EVERY_MS = 60_000;

let found: AllMedia | null = null;
const NO_VIDEOS: VideoFile[] = [];

export function useAllMedia(isOn: boolean, sources: AllMediaSources) {
  const [media, setMedia] = useState<AllMedia | null>(found);
  const [progress, setProgress] = useState<AllMediaProgress | null>(null);
  const latestRef = useRef(sources);
  latestRef.current = sources;
  const jobRef = useRef({ isStopped: true, isBusy: false, isDirty: true, timer: 0, dueAt: 0, tookMs: 0, count: -1, savedTimes: new Map<string, number | null>() });
  const albumIds = sources.albums.map((album) => album.id).join("|");

  const schedule = useCallback(() => {
    const job = jobRef.current;
    if (job.isStopped || job.isBusy || !job.isDirty) return;
    const { videos } = latestRef.current;
    // Lengths are read all the time and hardly matter here; files that come or go do.
    const waitMs = !found ? 0 : videos.length !== job.count ? 1000 : Math.max(5000, job.tookMs * 20);
    const dueAt = Date.now() + waitMs;
    if (job.timer && job.dueAt <= dueAt) return;
    window.clearTimeout(job.timer);
    job.dueAt = dueAt;
    job.timer = window.setTimeout(async () => {
      job.timer = 0;
      job.isBusy = true;
      job.isDirty = false;
      const source = latestRef.current;
      const started = performance.now();
      let reportedAt = 0;
      const next = await collectAllMedia(
        source,
        source.isAlbumLoading ? null : source.openAlbumId,
        (now) => {
          if (found || performance.now() - reportedAt < 100) return;
          reportedAt = performance.now();
          setProgress(now);
        },
        () => job.isStopped,
      ).catch((err) => {
        console.warn("Cinema could not read all albums:", err);
        return null;
      });
      if (next && !job.isStopped) {
        job.tookMs = performance.now() - started;
        job.count = source.videos.length;
        found = next;
        // The same data and the same background work as the Map view.
        if (source.canUseMap) requestMapData(source);
        setMedia(next);
        setProgress(null);
      } else {
        job.isDirty = true;
        // Something went wrong: not again and again without a pause.
        if (!job.isStopped) await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      job.isBusy = false;
      schedule();
    }, waitMs);
  }, []);

  useEffect(() => {
    if (!isOn) return;
    const job = jobRef.current;
    job.isStopped = false;
    job.isDirty = true;
    schedule();
    const look = async () => {
      const { albums, openAlbumId } = latestRef.current;
      const ids = albums.map((album) => album.id);
      const times = await getAlbumMediaSavedTimes(ids).catch(() => null);
      if (!times || job.isStopped) return;
      ids.forEach((id, i) => {
        if (id !== openAlbumId && job.savedTimes.has(id) && job.savedTimes.get(id) !== times[i]) {
          forgetAlbumList(id);
          job.isDirty = true;
        }
        job.savedTimes.set(id, times[i]);
      });
      schedule();
    };
    void look();
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    return () => {
      job.isStopped = true;
      window.clearTimeout(job.timer);
      job.timer = 0;
      window.clearInterval(timer);
    };
  }, [isOn, schedule]);

  /** Another album was scanned again. */
  const refresh = useCallback(() => {
    jobRef.current.isDirty = true;
    jobRef.current.count = -1;
    schedule();
  }, [schedule]);
  useEffect(() => {
    jobRef.current.isDirty = true;
    schedule();
  }, [albumIds, sources.videos, sources.isAlbumLoading, schedule]);

  return { media: isOn ? media : null, videos: media?.videos ?? NO_VIDEOS, progress, refresh };
}
