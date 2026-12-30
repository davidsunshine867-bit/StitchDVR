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

/** One key per recording: the same name, size and time in two folders is one recording. */
const getRecordingKey = (v: VideoFile): string => {
  const name = (v.name || v.file?.name || "").trim().toLowerCase();
  const size = Number.isFinite(v.size) ? v.size : v.file?.size || 0;
  const modified = Number.isFinite(v.lastModified) ? v.lastModified : v.file?.lastModified || 0;
  if (size > 0 && modified > 0 && name) {
    return `${name}|${size}|${modified}|${Math.round((v.startTime || 0) / 1000)}`;
  }
  return v.id ? `id:${v.id}` : getPathKey(v);
};

/** Collects the media of all albums, with one entry for each file. */
export class MapMediaPool {
  readonly entries: MapPoolEntry[] = [];
  private byPath = new Map<string, MapPoolEntry>();
  private byRecording = new Map<string, MapPoolEntry>();

  add(video: VideoFile, albumId?: string): void {
    const path = getPathKey(video);
    const recording = getRecordingKey(video);
    const samePath = this.byPath.get(path);
    const entry = samePath || this.byRecording.get(recording);
    if (!entry) {
      const created: MapPoolEntry = { video, albumIds: albumId ? [albumId] : [] };
      this.entries.push(created);
      this.byPath.set(path, created);
      this.byRecording.set(recording, created);
      return;
    }
    if (albumId && !entry.albumIds.includes(albumId)) entry.albumIds.push(albumId);
    if (!entry.video.gps && video.gps) entry.video.gps = video.gps;
    if (!entry.video.locationName && video.locationName) entry.video.locationName = video.locationName;
    if (!samePath) {
      this.byPath.set(path, entry);
      (entry.copies ??= []).push(video);
    }
    if (!this.byRecording.has(recording)) this.byRecording.set(recording, entry);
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
