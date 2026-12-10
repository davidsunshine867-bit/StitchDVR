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
  defaultPhotoDurationSec: number = 3
): FlagMediaFile[] {
  if (!videos || videos.length === 0) return [];

  const rangeStart = Math.min(startMs, endMs);
  const rangeEnd = Math.max(startMs, endMs);
  const matched: FlagMediaFile[] = [];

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

      matched.push({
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
      });
    }
  }

  // Sort by timeline start time ascending
  return matched.sort((a, b) => a.startTime - b.startTime);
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

  // 1. Single Day: Same year, month, and day
  if (
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth() &&
    startDate.getDate() === endDate.getDate()
  ) {
    return {
      start: getStartOfDay(minStartMs),
      end: getEndOfDay(minStartMs),
    };
  }

  // 2. Week View: Span is 7 days or less
  const spanMs = maxEndMs - minStartMs;
  if (spanMs <= 7 * 86400000) {
    return {
      start: getStartOfWeek(minStartMs),
      end: getEndOfWeek(maxEndMs),
    };
  }

  // 3. Month View: Same calendar year and month
  if (
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth()
  ) {
    return {
      start: getStartOfMonth(minStartMs),
      end: getEndOfMonth(minStartMs),
    };
  }

  // 4. Year View: Same calendar year (e.g., Feb 2025 to Dec 2025)
  if (startDate.getFullYear() === endDate.getFullYear()) {
    return {
      start: getStartOfYear(minStartMs),
      end: getEndOfYear(minStartMs),
    };
  }

  // 5. Custom View: Spans across multiple calendar years (e.g., Feb 2024 to July 2026)
  return {
    start: getStartOfMonth(minStartMs),
    end: getEndOfMonth(maxEndMs),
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
  totalDurationSec: number;
  timeRange: { start: number; end: number };
} {
  if (!flags || flags.length === 0) {
    return { stitchedVideos: [], totalDurationSec: 0, timeRange: { start: 0, end: 0 } };
  }

  // Sort flags chronologically
  const sortedFlags = [...flags].sort((a, b) => a.startMs - b.startMs);

  // Pool of all known videos to find playable File references
  const filePool = new Map<string, VideoFile>();
  const addVideoToPool = (v: VideoFile) => {
    if (!v) return;
    filePool.set(v.id, v);
    filePool.set(v.name.toLowerCase(), v);
    if (v.originalName) filePool.set(v.originalName.toLowerCase(), v);
    if (v.relativePath) filePool.set(v.relativePath.toLowerCase(), v);
    if (v.absolutePath) filePool.set(v.absolutePath.toLowerCase(), v);
  };

  (currentVideos || []).forEach(addVideoToPool);

  Object.values(albumVideosCache || {}).forEach((list) => {
    (list || []).forEach(addVideoToPool);
  });

  const stitchedVideos: VideoFile[] = [];
  let totalDurationSec = 0;

  for (const flag of sortedFlags) {
    let mediaFilesList = flag.mediaFiles;
    // Fallback: If mediaFiles is empty, synthesize from filePool matching by name or time
    if (!mediaFilesList || mediaFilesList.length === 0) {
      let matchedVid: VideoFile | undefined;
      if (flag.fileNames && flag.fileNames.length > 0) {
        matchedVid = filePool.get(flag.fileNames[0].toLowerCase());
      }
      if (!matchedVid) {
        for (const v of filePool.values()) {
          if (v.startTime <= flag.startMs && v.startTime + v.duration * 1000 >= flag.startMs) {
            matchedVid = v;
            break;
          }
        }
      }
      if (matchedVid) {
        const flagOffsetSec = Math.max(0, (flag.startMs - matchedVid.startTime) / 1000);
        mediaFilesList = [
          {
            id: matchedVid.id,
            name: matchedVid.name,
            folderPath: matchedVid.relativePath || matchedVid.absolutePath || '',
            startTime: matchedVid.startTime,
            duration: matchedVid.duration,
            isPhoto: isPhoto(matchedVid.file),
            startOffsetSec: flagOffsetSec,
            endOffsetSec: flagOffsetSec + (flag.duration > 0 ? flag.duration : 3),
            size: matchedVid.size,
          },
        ];
      } else {
        continue;
      }
    }

    let flagOffsetAccumulatorMs = 0;
    for (const mf of mediaFilesList) {
      // Find matching source video with playable file handle
      const sourceVideo =
        filePool.get(mf.id) ||
        filePool.get(mf.name.toLowerCase()) ||
        (mf.relativePath ? filePool.get(mf.relativePath.toLowerCase()) : null) ||
        (mf.filePath ? filePool.get(mf.filePath.toLowerCase()) : null) ||
        (mf.absolutePath ? filePool.get(mf.absolutePath.toLowerCase()) : null);

      const isPic = mf.isPhoto || (sourceVideo ? isPhoto(sourceVideo.file) : false);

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

      const effectiveStartOffsetSec = Math.max(0, mf.startOffsetSec || 0);
      const effectiveEndOffsetSec = mf.endOffsetSec > effectiveStartOffsetSec
        ? mf.endOffsetSec
        : effectiveStartOffsetSec + segmentDurationSec;

      const segmentStartTime = flag.startMs + flagOffsetAccumulatorMs;

      const segmentVideo: VideoFile = {
        id: `stitched_${flag.id}_${mf.id}_${stitchedVideos.length}`,
        file: sourceVideo?.file || (new File([], mf.name) as File),
        name: mf.name,
        originalName: sourceVideo?.originalName || mf.name,
        size: mf.size || sourceVideo?.size || 0,
        lastModified: sourceVideo?.lastModified || mf.startTime,
        startTime: segmentStartTime,
        duration: segmentDurationSec,
        fps: sourceVideo?.fps || 30,
        absolutePath: sourceVideo?.absolutePath || mf.absolutePath || mf.folderPath,
        relativePath: sourceVideo?.relativePath || mf.relativePath || mf.folderPath,
        rotation: sourceVideo?.rotation || 0,
        cameraModel: sourceVideo?.cameraModel,
        exposureTime: sourceVideo?.exposureTime,
      };

      (segmentVideo as any).flagId = flag.id;
      (segmentVideo as any).flagTitle = flag.title;
      (segmentVideo as any).flagCategory = flag.category;
      (segmentVideo as any).flagNotes = flag.notes;
      (segmentVideo as any).flagDuration = flag.duration;
      (segmentVideo as any).flagStartMs = flag.startMs;
      (segmentVideo as any).flagEndMs = flag.endMs;
      (segmentVideo as any).flagTotalSegments = mediaFilesList.length;
      (segmentVideo as any).flagSegmentIndex = mediaFilesList.indexOf(mf);
      (segmentVideo as any).flagStartOffsetSec = effectiveStartOffsetSec;
      (segmentVideo as any).flagEndOffsetSec = effectiveEndOffsetSec;
      (segmentVideo as any).sourceFileId = mf.id;
      (segmentVideo as any).sourceAlbumId = flag.albumId;
      (segmentVideo as any).sourceAlbumName = flag.albumName;
      (segmentVideo as any).directoryNames = flag.directoryNames;
      (segmentVideo as any).directoryPaths = flag.directoryPaths;
      (segmentVideo as any).fileNames = flag.fileNames;

      stitchedVideos.push(segmentVideo);
      totalDurationSec += segmentDurationSec;
      flagOffsetAccumulatorMs += segmentDurationSec * 1000;
    }
  }

  const timeRange = calculateFlagPlaybackTimeRange(sortedFlags);

  return {
    stitchedVideos,
    totalDurationSec,
    timeRange,
  };
}
