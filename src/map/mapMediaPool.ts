import { getGpsFileKey } from "../gpsIndexStore";
import type { CalculatedGpsSettings } from "../gpsUtils";
import type { VideoFile } from "../types";

export interface MapPoolEntry {
  video: VideoFile;
  albumIds: string[];
  /** The same recording at other paths, kept in case the first one is gone. */
  copies?: VideoFile[];
}

/** One key per file on disk, however its path is written. */
const getPathKey = (v: VideoFile): string => {
  const key = getGpsFileKey(v);
  const path = key.replace(/^\/\/\?\/unc\//, "//").replace(/^\/\/\?\//, "");
  return path.charAt(0) + path.slice(1).replace(/\/{2,}/g, "/");
};

/** Whether both are the same file on disk. */
export const isSameMapFile = (a: VideoFile, b: VideoFile): boolean =>
  a.id === b.id || getPathKey(a) === getPathKey(b);

/** The same name and exact size: almost surely one recording, if the dates fit too. */
const getRecordingKey = (v: VideoFile): string => {
  const name = (v.name || v.file?.name || "").trim().toLowerCase();
  const size = Number.isFinite(v.size) ? v.size : v.file?.size || 0;
  if (size > 0 && name) return `${name}|${size}`;
  return v.id ? `id:${v.id}` : getPathKey(v);
};

const getModified = (v: VideoFile): number =>
  Number.isFinite(v.lastModified) ? v.lastModified : v.file?.lastModified || 0;

const DAY_MS = 24 * 60 * 60 * 1000;
const areClose = (a: number, b: number): boolean => a > 0 && b > 0 && Math.abs(a - b) <= DAY_MS;

/**
 * Copying can shift a file's date by seconds, or by hours between time zones, and the time of the
 * recording is not always read from every copy. So one of the two dates has to be close, not equal.
 */
const isSameRecording = (a: VideoFile, b: VideoFile): boolean =>
  areClose(a.startTime, b.startTime) || areClose(getModified(a), getModified(b));

/** Collects the media of all albums, with one entry for each file. */
export class MapMediaPool {
  readonly entries: MapPoolEntry[] = [];
  private byPath = new Map<string, MapPoolEntry>();
  private byRecording = new Map<string, MapPoolEntry[]>();

  add(video: VideoFile, albumId?: string): void {
    const path = getPathKey(video);
    const recording = getRecordingKey(video);
    const samePath = this.byPath.get(path);
    const entry = samePath || this.byRecording.get(recording)?.find((e) => isSameRecording(e.video, video));
    if (!entry) {
      const created: MapPoolEntry = { video, albumIds: albumId ? [albumId] : [] };
      this.entries.push(created);
      this.byPath.set(path, created);
      this.rememberRecording(recording, created);
      return;
    }
    if (albumId && !entry.albumIds.includes(albumId)) entry.albumIds.push(albumId);
    if (!entry.video.gps && video.gps) entry.video.gps = video.gps;
    if (!entry.video.locationName && video.locationName) entry.video.locationName = video.locationName;
    if (!samePath) {
      this.byPath.set(path, entry);
      (entry.copies ??= []).push(video);
    }
    this.rememberRecording(recording, entry);
  }

  private rememberRecording(key: string, entry: MapPoolEntry): void {
    const known = this.byRecording.get(key);
    if (!known) this.byRecording.set(key, [entry]);
    else if (!known.includes(entry)) known.push(entry);
  }
}

/** Changes whenever the map has to be built again. */
export const getMapBuildSignature = (
  albumIds: string[],
  looseVideoCount: number,
  calc: CalculatedGpsSettings,
): string => {
  const loose = albumIds.length === 0 ? `NOALB:${looseVideoCount}` : "";
  const calcSig = `${calc.enabled ? 1 : 0}:${calc.normalSymmetricMinutes ?? 60}:${calc.postArrivalBackHours ?? 2}:${calc.postArrivalForwardHours ?? 8}:${calc.preDepartureBackHours ?? 8}:${calc.preDepartureForwardHours ?? 2}:${calc.maxSpeedKmh ?? 900}:${calc.interpolateOnlyWhenClose ? 1 : 0}:${calc.closeMaxDistanceKm ?? 15}:${calc.maxFolderSteps}`;
  return `${[...albumIds].sort().join("|")}::${loose}::CALC:${calcSig}`;
};
