import { VideoFile, Album } from './types';
import {
  safeLocalStorage,
  isPhoto,
  formatDuration,
  getStartOfDay,
  getEndOfDay,
  getStartOfWeek,
  getEndOfWeek,
  getStartOfMonth,
  getEndOfMonth,
  getStartOfYear,
  getEndOfYear,
} from './utils';
import { getCleanFolderPath } from './searchUtils';

export interface FlagMediaFile {
  id: string;
  name: string;
  folderPath: string;
  directoryPath?: string;
  filePath?: string;
  absolutePath?: string;
  relativePath?: string;
  startTime: number; // timeline startTime in ms
  duration: number; // full file duration in seconds
  isPhoto: boolean;
  photoDurationSec?: number;
  startOffsetSec: number; // offset within file where flag starts (seconds)
  endOffsetSec: number; // offset within file where flag ends (seconds)
  size?: number;
  fileType?: string;
  webkitRelativePath?: string;
}

export interface SavedFlag {
  id: string;
  title: string;
  category: string;
  notes?: string;
  startMs: number;
  endMs: number;
  duration: number; // Duration in seconds
  isPoint: boolean; // true = 3-second point flag, false = custom range flag
  createdAt: number;
  albumId?: string | null;
  albumName?: string | null;
  mediaFiles: FlagMediaFile[];
  fileNames?: string[];
  directoryNames?: string[];
  directoryPaths?: string[];
  futureMediaFiles?: FlagMediaFile[]; // Media files up to 5 minutes in future for extensions
  futureFileNames?: string[];
  maxExtendableMs?: number; // Upper limit timestamp for extending this flag
  color?: string; // Optional custom UI highlight color
}

export const MAX_FLAG_FUTURE_EXTENSION_MS = 5 * 60 * 1000; // 5 minutes (300,000 ms)

export const DEFAULT_FLAG_CATEGORIES = [
  'Important',
  'Highlight',
  'Incident / Event',
  'Milestone',
  'Favorite',
  'Car DVR / Road',
  'Baby / Family',
  'Scenic',
  'Security',
  'Review Needed',
  'Funny / Memorable',
  'Action / Motion',
];

const STORAGE_KEY_FLAGS = 'stitch_dvr_saved_flags';
const STORAGE_KEY_CATEGORIES = 'stitch_dvr_flag_categories';
const STORAGE_KEY_MRU_CATEGORIES = 'stitch_dvr_mru_flag_categories';

/**
 * Retrieves all saved flags from localStorage.
 */
export function getSavedFlags(): SavedFlag[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY_FLAGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    console.error('Failed to load saved flags from localStorage', err);
  }
  return [];
}

/**
 * Persists flags list to localStorage and broadcasts update event.
 */
export function saveFlags(flags: SavedFlag[]): void {
  try {
    safeLocalStorage.setItem(STORAGE_KEY_FLAGS, JSON.stringify(flags));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('stitch-flags-updated', { detail: flags }));
    }
  } catch (err) {
    console.error('Failed to save flags to localStorage', err);
  }
}

/**
 * Adds a new flag to the saved collection.
 */
export function addSavedFlag(flag: SavedFlag): SavedFlag[] {
  const current = getSavedFlags();
  const updated = [flag, ...current];
  saveFlags(updated);
  return updated;
}

/**
 * Updates an existing flag in the saved collection.
 */
export function updateSavedFlag(updatedFlag: SavedFlag): SavedFlag[] {
  const current = getSavedFlags();
  const next = current.map((f) => (f.id === updatedFlag.id ? updatedFlag : f));
  saveFlags(next);
  return next;
}

/**
 * Deletes a flag by its unique ID.
 */
export function deleteSavedFlag(id: string): SavedFlag[] {
  const current = getSavedFlags();
  const next = current.filter((f) => f.id !== id);
  saveFlags(next);
  return next;
}

/**
 * Retrieves categories for flags.
 */
export function getFlagCategories(): string[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY_CATEGORIES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return Array.from(new Set([...DEFAULT_FLAG_CATEGORIES, ...parsed]));
      }
    }
  } catch {}
  return DEFAULT_FLAG_CATEGORIES;
}

/**
 * Saves custom categories list.
 */
export function saveFlagCategories(cats: string[]): void {
  try {
    const unique = Array.from(new Set(cats));
    safeLocalStorage.setItem(STORAGE_KEY_CATEGORIES, JSON.stringify(unique));
  } catch {}
}

/**
 * Adds a custom category.
 */
export function addCustomFlagCategory(newCat: string): string[] {
  const trimmed = newCat.trim();
  if (!trimmed) return getFlagCategories();
  const current = getFlagCategories();
  if (!current.includes(trimmed)) {
    const next = [...current, trimmed];
    saveFlagCategories(next);
    return next;
  }
  return current;
}

/**
 * Inspects the current active videos and extracts all media files
 * that are being played or overlap with the specified [startMs, endMs] time range.
 */
export function getMediaFilesForRange(
  videos: VideoFile[],
  startMs: number,
  endMs: number,
  defaultPhotoDurationSec: number = 3,
  preferredActiveVideoId?: string | null
): FlagMediaFile[] {
  if (!videos || videos.length === 0) return [];

  const rangeStart = Math.min(startMs, endMs);
  const rangeEnd = Math.max(startMs, endMs);
  const rawMatched: Array<{ item: FlagMediaFile; rawEndMs: number }> = [];

  for (const v of videos) {
    const isPic = isPhoto(v.file);
    const durSec = isPic
      ? (v.duration && v.duration > 0 ? v.duration : defaultPhotoDurationSec)
      : (v.duration && v.duration > 0 ? v.duration : 1);
    const fileStart = v.startTime;
    const fileEnd = fileStart + durSec * 1000;

    // Check interval overlap: [fileStart, fileEnd] intersects [rangeStart, rangeEnd]
    const overlaps = Math.max(rangeStart, fileStart) < Math.min(rangeEnd, fileEnd);

    // Also include if the range is a single point right inside [fileStart, fileEnd]
    const containsPoint = rangeStart >= fileStart && rangeStart <= fileEnd;

    if (overlaps || containsPoint) {
      const startOffset = Math.max(0, (rangeStart - fileStart) / 1000);
      const endOffset = Math.min(durSec, (rangeEnd - fileStart) / 1000);
      const cleanFolder = getCleanFolderPath(v) || (v.file as any)?.webkitRelativePath || '';
      const relPath = v.relativePath || (v.file as any)?.webkitRelativePath || '';
      const dirPath = relPath ? relPath.substring(0, relPath.lastIndexOf('/')) : cleanFolder;
      const fullPath = v.absolutePath || relPath || v.name;

      rawMatched.push({
        rawEndMs: fileEnd,
        item: {
          id: v.id,
          name: v.name,
          folderPath: cleanFolder,
          directoryPath: dirPath,
          filePath: fullPath,
          absolutePath: v.absolutePath || '',
          relativePath: relPath,
          startTime: fileStart,
          duration: durSec,
          isPhoto: isPic,
          photoDurationSec: isPic ? durSec : undefined,
          startOffsetSec: Math.min(startOffset, durSec),
          endOffsetSec: Math.max(startOffset, endOffset),
          size: v.size,
          fileType: v.file?.type || (isPic ? 'image' : 'video'),
          webkitRelativePath: relPath,
        },
      });
    }
  }

  if (rawMatched.length <= 1) {
    return rawMatched.map((m) => m.item);
  }

  // If the currently active playing clip alone covers the full target range, use only it
  // so coincident duplicate files (e.g. edited + original copy with identical timestamps) don't double a 3s flag.
  if (preferredActiveVideoId) {
    const preferredEntry = rawMatched.find((m) => m.item.id === preferredActiveVideoId);
    if (preferredEntry) {
      const coversFullRange =
        preferredEntry.item.startTime <= rangeStart + 150 &&
        preferredEntry.rawEndMs >= rangeEnd - 150;
      if (coversFullRange) {
        return [preferredEntry.item];
      }
    }
  }

  // Sort chronologically; break coincident/near-coincident ties in favor of the preferred active clip
  rawMatched.sort((a, b) => {
    const aEffectiveStart = Math.max(rangeStart, a.item.startTime);
    const bEffectiveStart = Math.max(rangeStart, b.item.startTime);
    if (Math.abs(aEffectiveStart - bEffectiveStart) <= 150 && preferredActiveVideoId) {
      if (a.item.id === preferredActiveVideoId) return -1;
      if (b.item.id === preferredActiveVideoId) return 1;
    }
    if (a.item.startTime !== b.item.startTime) {
      return a.item.startTime - b.item.startTime;
    }
    if (preferredActiveVideoId) {
      if (a.item.id === preferredActiveVideoId) return -1;
      if (b.item.id === preferredActiveVideoId) return 1;
    }
    return a.item.name.localeCompare(b.item.name);
  });

  // Deduplicate redundant coincident files whose clipped window is already covered by a previously selected segment
  const matched: FlagMediaFile[] = [];
  let coveredEndMs: number | null = null;
  for (const { item } of rawMatched) {
    const clippedEndMs = Math.min(
      rangeEnd,
      item.startTime + (item.endOffsetSec > item.startOffsetSec ? item.endOffsetSec : item.duration) * 1000
    );
    if (coveredEndMs === null || clippedEndMs > coveredEndMs + 150) {
      matched.push(item);
      coveredEndMs = coveredEndMs === null ? clippedEndMs : Math.max(coveredEndMs, clippedEndMs);
    }
  }

  return matched;
}

/**
 * Verifies whether a flag's media files and times match the currently loaded album and videos.
 * Allows direct playback if all required media files are active in currentVideos even across album IDs.
 */
export function verifyFlagInCurrentAlbum(
  flag: SavedFlag,
  currentAlbum: Album | null,
  currentVideos: VideoFile[]
): { valid: boolean; reason?: 'album_mismatch' | 'no_album' | 'missing_files' | 'time_mismatch' } {
  if (!flag.mediaFiles || flag.mediaFiles.length === 0) {
    return { valid: true };
  }

  if (!currentVideos || currentVideos.length === 0) {
    return { valid: false, reason: 'missing_files' };
  }

  // 1. Check if all required media files are present in the currently loaded videos list
  const allFoundInCurrent = flag.mediaFiles.every((mf) =>
    currentVideos.some((v) =>
      v.id === mf.id ||
      v.name.toLowerCase() === mf.name.toLowerCase() ||
      (mf.relativePath && v.relativePath && v.relativePath.toLowerCase() === mf.relativePath.toLowerCase()) ||
      (mf.folderPath && v.relativePath && v.relativePath.toLowerCase().includes(mf.name.toLowerCase()))
    )
  );

  if (allFoundInCurrent) {
    return { valid: true };
  }

  // 2. If not all found in current videos, report reason
  if (flag.albumId) {
    if (!currentAlbum) {
      return { valid: false, reason: 'no_album' };
    }
    if (currentAlbum.id !== flag.albumId) {
      return { valid: false, reason: 'album_mismatch' };
    }
  }

  return { valid: false, reason: 'missing_files' };
}

/**
 * Calculates the appropriate Day / Week / Month / Year / Custom timeline range for flag playback.
 * - Single day -> DAY View (full 24h)
 * - Within 7 days -> WEEK View
 * - Within calendar month -> MONTH View
 * - Within calendar year (e.g. Feb 2025 to Dec 2025) -> YEAR View
 * - Spanning multiple years (e.g. Feb 2024 to July 2026) -> Custom View (month-aligned start to end)
 */
export function calculateFlagPlaybackTimeRange(flags: SavedFlag[]): { start: number; end: number } {
  if (!flags || flags.length === 0) {
    const now = Date.now();
    return { start: getStartOfDay(now), end: getEndOfDay(now) };
  }

  const minStartMs = Math.min(...flags.map((f) => f.startMs));
  const maxEndMs = Math.max(...flags.map((f) => f.endMs || (f.startMs + (f.duration || 3) * 1000)));
  const startDate = new Date(minStartMs);
  const endDate = new Date(maxEndMs);

  let range: { start: number; end: number };

  // 1. Single Day: Same year, month, and day
  if (
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth() &&
    startDate.getDate() === endDate.getDate()
  ) {
    range = {
      start: getStartOfDay(minStartMs),
      end: getEndOfDay(minStartMs),
    };
  } else {
    // 2. Week View: Span is 7 days or less
    const spanMs = maxEndMs - minStartMs;
    if (spanMs <= 7 * 86400000) {
      range = {
        start: getStartOfWeek(minStartMs),
        end: getEndOfWeek(maxEndMs),
      };
    } else if (
      // 3. Month View: Same calendar year and month
      startDate.getFullYear() === endDate.getFullYear() &&
      startDate.getMonth() === endDate.getMonth()
    ) {
      range = {
        start: getStartOfMonth(minStartMs),
        end: getEndOfMonth(minStartMs),
      };
    } else if (startDate.getFullYear() === endDate.getFullYear()) {
      // 4. Year View: Same calendar year
      range = {
        start: getStartOfYear(minStartMs),
        end: getEndOfYear(minStartMs),
      };
    } else {
      // 5. Custom View: Spans across multiple calendar years
      range = {
        start: getStartOfMonth(minStartMs),
        end: getEndOfMonth(maxEndMs),
      };
    }
  }

  return {
    start: Math.min(range.start, minStartMs),
    end: Math.max(range.end, maxEndMs + 1000),
  };
}

/**
 * Resolves the parent Album for a SavedFlag via albumId, albumName, or directory match.
 */
export function resolveFlagParentAlbum(flag: SavedFlag, albums: Album[]): Album | null {
  if (!albums || albums.length === 0 || !flag) return null;

  if (flag.albumId) {
    const byId = albums.find((a) => a.id === flag.albumId);
    if (byId) return byId;
  }

  if (flag.albumName) {
    const targetName = flag.albumName.trim().toLowerCase();
    const byName = albums.find((a) => a.name.trim().toLowerCase() === targetName);
    if (byName) return byName;
  }

  const normalizeDir = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const flagDirs = new Set<string>();
  (flag.directoryPaths || []).forEach((d) => { if (d) flagDirs.add(normalizeDir(d)); });
  (flag.directoryNames || []).forEach((d) => { if (d) flagDirs.add(normalizeDir(d)); });
  (flag.mediaFiles || []).forEach((mf) => {
    if (mf.directoryPath) flagDirs.add(normalizeDir(mf.directoryPath));
    if (mf.folderPath) flagDirs.add(normalizeDir(mf.folderPath));
    if (mf.absolutePath) flagDirs.add(normalizeDir(mf.absolutePath));
    if (mf.relativePath) flagDirs.add(normalizeDir(mf.relativePath));
  });

  if (flagDirs.size > 0) {
    for (const album of albums) {
      const matched = (album.directories || []).some((dir) => {
        const cleanAlbumDir = normalizeDir(dir);
        if (!cleanAlbumDir) return false;
        for (const fd of flagDirs) {
          if (fd === cleanAlbumDir || fd.startsWith(cleanAlbumDir + '/') || fd.endsWith('/' + cleanAlbumDir)) {
            return true;
          }
        }
        return false;
      });
      if (matched) return album;
    }
  }

  return null;
}

/**
 * Finds the file a flag was made on, and the time of the flag on this list's timeline.
 * By time alone, a file recorded at the same moment by another camera could be opened instead,
 * and a file flagged in a folder view can have another start time than in its album.
 */
export function findFlagVideo(
  flag: SavedFlag,
  pool: VideoFile[],
): { video: VideoFile; timestampMs: number } | null {
  const media = flag.mediaFiles?.[0];
  if (!media) return null;
  const norm = (p?: string) => (p || '').replace(/\\/g, '/').toLowerCase();
  const path = norm(media.absolutePath);
  const name = media.name.toLowerCase();
  const video =
    (path && pool.find((v) => norm(v.absolutePath) === path)) ||
    pool.find((v) => v.id === media.id) ||
    (media.size ? pool.find((v) => v.size === media.size && v.name.toLowerCase() === name) : undefined);
  if (!video) return null;
  const endMs = video.startTime + Math.max((video.duration || 0) * 1000, 1000);
  const isOnTimeline = flag.startMs >= video.startTime && flag.startMs < endMs;
  return {
    video,
    timestampMs: isOnTimeline ? flag.startMs : video.startTime + (media.startOffsetSec || 0) * 1000,
  };
}

/**
 * Builds a seamless stitched playlist from one or multiple selected flags (even across albums).
 * Each flag segment is mapped chronologically into consecutive virtual VideoFile items so
 * Footage Scrub and playback transition smoothly from segment to segment.
 * Preserves real timestamps for calendar Day/Year/Custom timeline alignment.
 */
export function buildStitchedPlaylistForFlags(
  flags: SavedFlag[],
  albumVideosCache: Record<string, VideoFile[]>,
  currentVideos: VideoFile[],
  defaultPhotoDurationSec: number = 3
): {
  stitchedVideos: VideoFile[];
  includedFlags: SavedFlag[];
  missingFlags: SavedFlag[];
  totalDurationSec: number;
  timeRange: { start: number; end: number };
} {
  if (!flags || flags.length === 0) {
    return {
      stitchedVideos: [],
      includedFlags: [],
      missingFlags: [],
      totalDurationSec: 0,
      timeRange: { start: 0, end: 0 },
    };
  }

  // Deduplicate by flag ID and sort chronologically
  const uniqueFlagsMap = new Map<string, SavedFlag>();
  for (const f of flags) {
    if (f && !uniqueFlagsMap.has(f.id)) {
      uniqueFlagsMap.set(f.id, f);
    }
  }
  const sortedFlags = Array.from(uniqueFlagsMap.values()).sort((a, b) => a.startMs - b.startMs);

  // Pool of all known real videos (never let a 0-byte stitched placeholder shadow a playable File)
  const filePool = new Map<string, VideoFile>();
  const allPoolVideos: VideoFile[] = [];
  const setIfBetter = (key: string, candidate: VideoFile) => {
    if (!key) return;
    const existing = filePool.get(key);
    const candPlayable = Boolean(candidate.file && candidate.file.size > 0);
    const existingPlayable = Boolean(existing?.file && existing.file.size > 0);
    if (!existing || (candPlayable && !existingPlayable)) {
      filePool.set(key, candidate);
    }
  };
  const addVideoToPool = (v: VideoFile) => {
    if (!v) return;
    // Skip zero-byte synthetic placeholders so they never pollute lookups
    const isSyntheticEmpty = !v.file || v.file.size === 0;
    if (!isSyntheticEmpty) {
      allPoolVideos.push(v);
    }
    setIfBetter(v.id, v);
    if ((v as any).sourceFileId) {
      setIfBetter((v as any).sourceFileId, v);
    }
    if (v.name) setIfBetter(v.name.toLowerCase(), v);
    if (v.originalName) setIfBetter(v.originalName.toLowerCase(), v);
    if (v.relativePath) setIfBetter(v.relativePath.replace(/\\/g, '/').toLowerCase(), v);
    if (v.absolutePath) setIfBetter(v.absolutePath.replace(/\\/g, '/').toLowerCase(), v);
  };

  Object.values(albumVideosCache || {}).forEach((list) => {
    (list || []).forEach(addVideoToPool);
  });
  (currentVideos || []).forEach(addVideoToPool);

  const findPlayableMatch = (mf: FlagMediaFile): VideoFile | undefined => {
    const normalizePath = (p?: string) => (p || '').replace(/\\/g, '/').toLowerCase();
    const candidates = [
      filePool.get(mf.id),
      mf.absolutePath ? filePool.get(normalizePath(mf.absolutePath)) : undefined,
      mf.relativePath ? filePool.get(normalizePath(mf.relativePath)) : undefined,
      mf.filePath ? filePool.get(normalizePath(mf.filePath)) : undefined,
      mf.webkitRelativePath ? filePool.get(normalizePath(mf.webkitRelativePath)) : undefined,
      mf.name ? filePool.get(mf.name.toLowerCase()) : undefined,
    ].filter((c): c is VideoFile => Boolean(c && c.file && c.file.size > 0));

    if (candidates.length > 0) {
      // If multiple matches exist, prefer exact id or closest timestamp
      if (candidates.length === 1) return candidates[0];
      const exactId = candidates.find((c) => c.id === mf.id);
      if (exactId) return exactId;
      return candidates.sort((a, b) => Math.abs(a.startTime - mf.startTime) - Math.abs(b.startTime - mf.startTime))[0];
    }

    // Fallback search across allPoolVideos by filename + close startTime
    if (mf.name) {
      const lowerName = mf.name.toLowerCase();
      const byName = allPoolVideos.filter((v) => v.name.toLowerCase() === lowerName || v.originalName?.toLowerCase() === lowerName);
      if (byName.length > 0) {
        return byName.sort((a, b) => Math.abs(a.startTime - mf.startTime) - Math.abs(b.startTime - mf.startTime))[0];
      }
    }

    return undefined;
  };

  const stitchedVideos: VideoFile[] = [];
  const includedFlags: SavedFlag[] = [];
  const missingFlags: SavedFlag[] = [];
  let totalDurationSec = 0;
  let globalCursorMs = 0;

  for (const flag of sortedFlags) {
    let mediaFilesList = flag.mediaFiles && flag.mediaFiles.length > 0 ? flag.mediaFiles : undefined;

    // Fallback: If mediaFiles is empty, synthesize from filePool matching by name or time
    if (!mediaFilesList) {
      let matchedVid: VideoFile | undefined;
      if (flag.fileNames && flag.fileNames.length > 0) {
        matchedVid = filePool.get(flag.fileNames[0].toLowerCase());
      }
      if (!matchedVid) {
        for (const v of allPoolVideos) {
          if (v.startTime <= flag.startMs && v.startTime + (v.duration || 1) * 1000 >= flag.startMs) {
            matchedVid = v;
            break;
          }
        }
      }
      if (matchedVid && matchedVid.file && matchedVid.file.size > 0) {
        const flagOffsetSec = Math.max(0, (flag.startMs - matchedVid.startTime) / 1000);
        const flagDur = flag.duration > 0 ? flag.duration : 3;
        mediaFilesList = [
          {
            id: matchedVid.id,
            name: matchedVid.name,
            folderPath: matchedVid.relativePath || matchedVid.absolutePath || '',
            startTime: matchedVid.startTime,
            duration: matchedVid.duration,
            isPhoto: isPhoto(matchedVid.file),
            startOffsetSec: flagOffsetSec,
            endOffsetSec: Math.min(matchedVid.duration || flagOffsetSec + flagDur, flagOffsetSec + flagDur),
            size: matchedVid.size,
          },
        ];
      } else {
        missingFlags.push(flag);
        continue;
      }
    }

    const flagProducedSegments: VideoFile[] = [];
    // Ensure consecutive flags never overlap chronologically in sortedVideos if they share or touch timestamps
    const flagBaseStartMs = Math.max(flag.startMs, globalCursorMs);
    let flagOffsetAccumulatorMs = 0;
    let coveredRealEndMs: number | null = null;

    for (const mf of mediaFilesList) {
      const sourceVideo = findPlayableMatch(mf);
      if (!sourceVideo || !sourceVideo.file || sourceVideo.file.size === 0) {
        continue;
      }

      const isPic = mf.isPhoto || isPhoto(sourceVideo.file);

      const segmentDurationSec = Math.max(
        0.1,
        mf.endOffsetSec > mf.startOffsetSec
          ? mf.endOffsetSec - mf.startOffsetSec
          : flag.duration > 0
          ? flag.duration
          : isPic
          ? defaultPhotoDurationSec
          : 3
      );

      const effectiveStartOffsetSec = isPic ? 0 : Math.max(0, mf.startOffsetSec || 0);
      const effectiveEndOffsetSec = isPic
        ? segmentDurationSec
        : mf.endOffsetSec > effectiveStartOffsetSec
        ? mf.endOffsetSec
        : effectiveStartOffsetSec + segmentDurationSec;

      // Skip redundant coincident files that only repeat an already-covered real-time interval of this flag
      const mfRealEndMs = mf.startTime + effectiveEndOffsetSec * 1000;
      if (coveredRealEndMs !== null && mfRealEndMs <= coveredRealEndMs + 150) {
        continue;
      }
      coveredRealEndMs = coveredRealEndMs === null ? mfRealEndMs : Math.max(coveredRealEndMs, mfRealEndMs);

      const segmentStartTime = flagBaseStartMs + flagOffsetAccumulatorMs;

      const segmentVideo: VideoFile = {
        id: `stitched_${flag.id}_${mf.id}_${stitchedVideos.length + flagProducedSegments.length}`,
        file: sourceVideo.file,
        name: sourceVideo.name || mf.name,
        originalName: sourceVideo.originalName || mf.name,
        size: sourceVideo.size || mf.size || 0,
        lastModified: sourceVideo.lastModified || mf.startTime,
        startTime: segmentStartTime,
        duration: segmentDurationSec,
        fps: sourceVideo.fps || 30,
        absolutePath: sourceVideo.absolutePath || mf.absolutePath || mf.folderPath,
        relativePath: sourceVideo.relativePath || mf.relativePath || mf.folderPath,
        rotation: sourceVideo.rotation || 0,
        cameraModel: sourceVideo.cameraModel,
        exposureTime: sourceVideo.exposureTime,
      };

      (segmentVideo as any).flagId = flag.id;
      (segmentVideo as any).flagTitle = flag.title;
      (segmentVideo as any).flagCategory = flag.category;
      (segmentVideo as any).flagNotes = flag.notes;
      (segmentVideo as any).flagDuration = flag.duration;
      (segmentVideo as any).flagStartMs = flag.startMs;
      (segmentVideo as any).flagEndMs = flag.endMs;
      (segmentVideo as any).flagStartOffsetSec = effectiveStartOffsetSec;
      (segmentVideo as any).flagEndOffsetSec = effectiveEndOffsetSec;
      (segmentVideo as any).sourceFileId = sourceVideo.id || mf.id;
      (segmentVideo as any).sourceAlbumId = flag.albumId;
      (segmentVideo as any).sourceAlbumName = flag.albumName;
      (segmentVideo as any).directoryNames = flag.directoryNames;
      (segmentVideo as any).directoryPaths = flag.directoryPaths;
      (segmentVideo as any).fileNames = flag.fileNames;

      flagProducedSegments.push(segmentVideo);
      totalDurationSec += segmentDurationSec;
      flagOffsetAccumulatorMs += Math.round(segmentDurationSec * 1000);
    }

    // Keep segment index metadata accurate after any coincident duplicate removal
    for (let sIdx = 0; sIdx < flagProducedSegments.length; sIdx++) {
      (flagProducedSegments[sIdx] as any).flagTotalSegments = flagProducedSegments.length;
      (flagProducedSegments[sIdx] as any).flagSegmentIndex = sIdx;
    }

    if (flagProducedSegments.length > 0) {
      stitchedVideos.push(...flagProducedSegments);
      includedFlags.push(flag);
      globalCursorMs = Math.max(globalCursorMs, flagBaseStartMs + flagOffsetAccumulatorMs);
    } else {
      missingFlags.push(flag);
    }
  }

  const timeRange = calculateFlagPlaybackTimeRange(includedFlags.length > 0 ? includedFlags : sortedFlags);

  return {
    stitchedVideos,
    includedFlags,
    missingFlags,
    totalDurationSec,
    timeRange: {
      start: timeRange.start,
      end: Math.max(timeRange.end, globalCursorMs + 1000),
    },
  };
}
