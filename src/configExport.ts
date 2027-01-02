import { isTauriDesktop, saveConfigToDownloads } from "./platformFs";
import { showInExplorer } from "./showInExplorer";
import { showAppToast } from "./toastUtils";
import { Album, AlbumScanStats, MapAlbumFilterState, isYouTubeAlbum } from "./types";

function triggerBrowserDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports a StitchDVR config TXT to the user's Downloads folder and shows a toast
 * notification with an "Open Folder" button that reveals and selects the file in Explorer.
 */
export async function exportConfigTxtWithToast(filename: string, content: string): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const savedPath = await saveConfigToDownloads(filename, content);
      const savedName = savedPath.split(/[\\/]/).pop() || filename;
      showAppToast({
        title: "Config Exported",
        message: `Saved to Downloads: ${savedName}`,
        variant: "success",
        durationMs: 8500,
        actionLabel: "Open Folder",
        onAction: () => {
          void showInExplorer(savedPath, true);
        },
      });
      return;
    } catch {
      // Fall back to standard browser download below if native write fails
    }
  }

  triggerBrowserDownload(filename, content);
  showAppToast({
    title: "Config Exported",
    message: `Exported ${filename} to Downloads.`,
    variant: "success",
    durationMs: 6500,
  });
}

export interface ParsedAlbumConfigDraft {
  id?: string;
  name: string;
  kind?: "local" | "youtube";
  youtubeJson?: string;
  directories: string[];
  includeSubfolders?: boolean;
  stitch?: boolean;
  includePhotos?: boolean;
  includeVideos?: boolean;
  groupId?: string;
  order?: number;
  createdAt?: number;
  lastModified?: number;
  scrubThumbCount?: number;
  scrubBarHeight?: number;
  isMapCollection?: boolean;
  mapFilter?: MapAlbumFilterState;
  scanStats?: AlbumScanStats;
}

export function createParsedAlbumConfigDraft(name: string): ParsedAlbumConfigDraft {
  return {
    name,
    directories: [],
  };
}

export function serializeAlbumConfigSection(album: Album): string {
  let text = `[Album: ${album.name}]\n`;
  if (album.id) text += `AlbumId=${album.id}\n`;
  if (album.groupId) text += `GroupId=${album.groupId}\n`;
  if (album.order !== undefined) text += `Order=${album.order}\n`;
  if (album.createdAt !== undefined) text += `CreatedAt=${album.createdAt}\n`;
  if (album.lastModified !== undefined) text += `LastModified=${album.lastModified}\n`;
  if (album.scrubThumbCount !== undefined) text += `ScrubThumbCount=${album.scrubThumbCount}\n`;
  if (album.scrubBarHeight !== undefined) text += `ScrubBarHeight=${album.scrubBarHeight}\n`;

  if (isYouTubeAlbum(album)) {
    text += `Kind=youtube\n`;
    text += `YouTubeJson=${JSON.stringify({
      linkedSources: album.linkedSources || [],
      videos: album.videos || [],
      stitch: album.stitch !== undefined ? album.stitch : true,
      hideShorts: Boolean(album.hideShorts),
      watchFilter: album.watchFilter || "all",
    })}\n\n`;
    return text;
  }

  text += `IncludeSubfolders=${album.includeSubfolders}\n`;
  if (album.stitch !== undefined) {
    text += `Stitch=${album.stitch}\n`;
  }
  if (album.includePhotos !== undefined) {
    text += `IncludePhotos=${album.includePhotos}\n`;
  }
  if (album.includeVideos !== undefined) {
    text += `IncludeVideos=${album.includeVideos}\n`;
  }
  if (album.isMapCollection) {
    text += `IsMapCollection=true\n`;
  }
  if (album.mapFilter) {
    text += `MapFilterJson=${JSON.stringify(album.mapFilter)}\n`;
  }
  if (album.scanStats) {
    if (album.scanStats.totalFiles !== undefined) text += `ScanStats_TotalFiles=${album.scanStats.totalFiles}\n`;
    if (album.scanStats.totalVideos !== undefined) text += `ScanStats_TotalVideos=${album.scanStats.totalVideos}\n`;
    if (album.scanStats.totalPhotos !== undefined) text += `ScanStats_TotalPhotos=${album.scanStats.totalPhotos}\n`;
    if (album.scanStats.totalFolders !== undefined) text += `ScanStats_TotalFolders=${album.scanStats.totalFolders}\n`;
    if (album.scanStats.totalBytes !== undefined) text += `ScanStats_TotalBytes=${album.scanStats.totalBytes}\n`;
    if (album.scanStats.totalDurationSec !== undefined) text += `ScanStats_TotalDurationSec=${album.scanStats.totalDurationSec}\n`;
    if (album.scanStats.earliestTimestamp !== undefined) text += `ScanStats_EarliestTimestamp=${album.scanStats.earliestTimestamp}\n`;
    if (album.scanStats.latestTimestamp !== undefined) text += `ScanStats_LatestTimestamp=${album.scanStats.latestTimestamp}\n`;
    if (album.scanStats.scanDurationMs !== undefined) text += `ScanStats_ScanDurationMs=${album.scanStats.scanDurationMs}\n`;
    if (album.scanStats.lastScannedTimestamp !== undefined) text += `ScanStats_LastScanned=${album.scanStats.lastScannedTimestamp}\n`;
  }
  album.directories.forEach((dir) => {
    text += `${dir}\n`;
  });
  text += `\n`;
  return text;
}

export function parseAlbumConfigLine(trimmed: string, draft: ParsedAlbumConfigDraft): void {
  const eqIdx = trimmed.indexOf("=");
  if (eqIdx > 0) {
    const key = trimmed.substring(0, eqIdx).trim().toLowerCase();
    const val = trimmed.substring(eqIdx + 1).trim();

    if (key === "albumid") {
      if (val) draft.id = val;
      return;
    }
    if (key === "groupid") {
      if (val) draft.groupId = val;
      return;
    }
    if (key === "order") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.order = n;
      return;
    }
    if (key === "createdat") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.createdAt = n;
      return;
    }
    if (key === "lastmodified") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.lastModified = n;
      return;
    }
    if (key === "scrubthumbcount") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scrubThumbCount = n;
      return;
    }
    if (key === "scrubbarheight") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scrubBarHeight = n;
      return;
    }
    if (key === "kind") {
      draft.kind = val.toLowerCase() === "youtube" ? "youtube" : "local";
      return;
    }
    if (key === "youtubejson") {
      draft.youtubeJson = val;
      return;
    }
    if (key === "includesubfolders") {
      draft.includeSubfolders = val.toLowerCase() !== "false";
      return;
    }
    if (key === "stitch") {
      draft.stitch = val.toLowerCase() !== "false";
      return;
    }
    if (key === "includephotos") {
      draft.includePhotos = val.toLowerCase() === "true";
      return;
    }
    if (key === "includevideos") {
      draft.includeVideos = val.toLowerCase() === "true";
      return;
    }
    if (key === "ismapcollection") {
      draft.isMapCollection = val.toLowerCase() === "true";
      return;
    }
    if (key === "mapfilterjson") {
      try {
        const parsed = JSON.parse(val) as MapAlbumFilterState;
        if (parsed && typeof parsed === "object") {
          draft.mapFilter = parsed;
          draft.isMapCollection = true;
        }
      } catch {
        // ignore malformed mapFilter JSON
      }
      return;
    }
    if (key === "scanstats_totalfiles") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), totalFiles: n };
      return;
    }
    if (key === "scanstats_totalvideos") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), totalVideos: n };
      return;
    }
    if (key === "scanstats_totalphotos") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), totalPhotos: n };
      return;
    }
    if (key === "scanstats_totalfolders") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), totalFolders: n };
      return;
    }
    if (key === "scanstats_totalbytes") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), totalBytes: n };
      return;
    }
    if (key === "scanstats_totaldurationsec") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), totalDurationSec: n };
      return;
    }
    if (key === "scanstats_earliesttimestamp") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), earliestTimestamp: n };
      return;
    }
    if (key === "scanstats_latesttimestamp") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), latestTimestamp: n };
      return;
    }
    if (key === "scanstats_scandurationms") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), scanDurationMs: n };
      return;
    }
    if (key === "scanstats_lastscanned") {
      const n = parseInt(val, 10);
      if (!isNaN(n)) draft.scanStats = { ...(draft.scanStats || {}), lastScannedTimestamp: n };
      return;
    }
  }

  let dirPath = trimmed;
  if (/^[a-zA-Z]$/.test(dirPath)) {
    dirPath = dirPath.toUpperCase() + ":\\";
  } else if (/^[a-zA-Z]:$/.test(dirPath)) {
    dirPath = dirPath.toUpperCase() + "\\";
  }
  draft.directories.push(dirPath);
}

export function finalizeParsedAlbumConfigDraft(draft: ParsedAlbumConfigDraft): Album {
  const id =
    draft.id ||
    `album_${Date.now()}_parsed_${Math.random().toString(36).substring(2, 9)}`;

  if (draft.kind === "youtube" && draft.youtubeJson) {
    try {
      const yt = JSON.parse(draft.youtubeJson);
      return {
        id,
        name: draft.name,
        kind: "youtube",
        directories: [],
        includeSubfolders: false,
        linkedSources: Array.isArray(yt.linkedSources) ? yt.linkedSources : [],
        videos: Array.isArray(yt.videos) ? yt.videos : [],
        stitch: yt.stitch !== undefined ? Boolean(yt.stitch) : true,
        hideShorts: Boolean(yt.hideShorts),
        watchFilter: yt.watchFilter || "all",
        ...(draft.groupId ? { groupId: draft.groupId } : {}),
        ...(draft.order !== undefined ? { order: draft.order } : {}),
        ...(draft.createdAt !== undefined ? { createdAt: draft.createdAt } : {}),
        ...(draft.lastModified !== undefined ? { lastModified: draft.lastModified } : {}),
        ...(draft.scrubThumbCount !== undefined ? { scrubThumbCount: draft.scrubThumbCount } : {}),
        ...(draft.scrubBarHeight !== undefined ? { scrubBarHeight: draft.scrubBarHeight } : {}),
      };
    } catch {
      // fall through to local album if youtubeJson fails to parse
    }
  }

  const isMapCol = Boolean(draft.isMapCollection || draft.mapFilter);
  return {
    id,
    name: draft.name,
    directories: Array.from(new Set(draft.directories)).sort((a, b) => b.localeCompare(a)),
    includeSubfolders:
      draft.includeSubfolders !== undefined ? draft.includeSubfolders : !isMapCol,
    stitch: draft.stitch !== undefined ? draft.stitch : true,
    includePhotos: draft.includePhotos ?? true,
    includeVideos: draft.includeVideos ?? true,
    ...(draft.groupId ? { groupId: draft.groupId } : {}),
    ...(draft.order !== undefined ? { order: draft.order } : {}),
    ...(draft.createdAt !== undefined ? { createdAt: draft.createdAt } : {}),
    ...(draft.lastModified !== undefined ? { lastModified: draft.lastModified } : {}),
    ...(draft.scrubThumbCount !== undefined ? { scrubThumbCount: draft.scrubThumbCount } : {}),
    ...(draft.scrubBarHeight !== undefined ? { scrubBarHeight: draft.scrubBarHeight } : {}),
    ...(isMapCol ? { isMapCollection: true } : {}),
    ...(draft.mapFilter ? { mapFilter: draft.mapFilter } : {}),
    ...(draft.scanStats ? { scanStats: draft.scanStats } : {}),
  };
}

export function deduplicateMergedAlbums(existing: Album[], incoming: Album[]): Album[] {
  const usedIds = new Set(existing.map((a) => a.id));
  const resolvedIncoming = incoming.map((alb) => {
    if (!usedIds.has(alb.id)) {
      usedIds.add(alb.id);
      return alb;
    }
    const freshId = `album_${Date.now()}_merged_${Math.random().toString(36).substring(2, 9)}`;
    usedIds.add(freshId);
    return { ...alb, id: freshId };
  });
  return [...existing, ...resolvedIncoming];
}
