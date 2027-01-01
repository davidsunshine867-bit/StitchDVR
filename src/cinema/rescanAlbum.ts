import { loadAlbumVideosInBuckets, saveAlbumMediaCacheNow } from "../albumMediaCache";
import { createTimeSlicer } from "../map/timeSlicer";
import { checkPathsExist, createNativeFileProxy, isTauriDesktop, scanNativePaths, type NativeMediaEntry } from "../platformFs";
import type { Album, AlbumScanStats, VideoFile } from "../types";
import { scanFiles } from "../utils";
import { videoPath } from "./cinemaLibrary";

const INDEX_AT_ONCE = 200;
const keyOf = (path: string) => path.replace(/\\/g, "/").toLowerCase();

export interface AlbumRescan {
  videos: VideoFile[];
  stats: AlbumScanStats;
  added: number;
  removed: number;
}

/**
 * Brings the saved list of an album up to date that is not open. `only.added`: just these files are
 * new, so the folders need not be read. Null when nothing changed.
 */
export async function rescanClosedAlbum(
  album: Album,
  inMemory: VideoFile[] | undefined,
  pictureDuration: number,
  only: { added?: NativeMediaEntry[]; busyPaths?: string[] } = {},
): Promise<AlbumRescan | null> {
  const folders = album.directories ?? [];
  if (!isTauriDesktop() || folders.length === 0) return null;
  const startedAt = Date.now();
  let known = inMemory;
  if (!known?.length) {
    const slicer = createTimeSlicer(() => ({ workMs: 6, restMs: 6 }), () => false);
    known = (await loadAlbumVideosInBuckets(album.id, slicer))?.videos;
  }
  // Never read so far: a few files would look like the whole album.
  if (!known?.length && only.added) return null;
  known ??= [];

  const withPhotos = album.includePhotos !== false;
  const withVideos = album.includeVideos !== false;
  const entries =
    only.added ?? (await scanNativePaths(folders, withPhotos, withVideos, album.includeSubfolders !== false));
  const knownKeys = new Set(known.map((video) => keyOf(videoPath(video))));
  const busyKeys = new Set((only.busyPaths ?? []).map(keyOf));
  const fresh = entries.filter((entry) => !knownKeys.has(keyOf(entry.path)) && !busyKeys.has(keyOf(entry.path)));

  let kept = known;
  if (!only.added) {
    const onDisk = new Set(entries.map((entry) => keyOf(entry.path)));
    const unseen = known.filter((video) => !onDisk.has(keyOf(videoPath(video))));
    const roots = folders.filter((dir) => !/^file:/i.test(dir));
    // With a drive unplugged, its files are not gone.
    if (unseen.length > 0 && (await checkPathsExist(roots)).every(Boolean)) {
      const exist = await checkPathsExist(unseen.map(videoPath));
      const gone = new Set(unseen.filter((_, i) => !exist[i]));
      if (gone.size > 0) kept = known.filter((video) => !gone.has(video));
    }
  }

  const added: VideoFile[] = [];
  for (let i = 0; i < fresh.length; i += INDEX_AT_ONCE) {
    const files = fresh.slice(i, i + INDEX_AT_ONCE).map((entry) => createNativeFileProxy(entry));
    added.push(...(await scanFiles(files, () => {}, withPhotos, undefined, pictureDuration, withVideos, undefined, false)));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const removed = known.length - kept.length;
  if (added.length === 0 && removed === 0) return null;

  const videos = [...kept, ...added].sort((a, b) => a.startTime - b.startTime);
  const stats: AlbumScanStats = {
    ...album.scanStats,
    totalFiles: videos.length,
    scanDurationMs: Math.max(50, Date.now() - startedAt),
    lastScannedTimestamp: Date.now(),
  };
  return { videos, stats, added: added.length, removed };
}

export const saveRescan = (album: Album, { videos, stats }: AlbumRescan) => saveAlbumMediaCacheNow(album, videos, stats);
