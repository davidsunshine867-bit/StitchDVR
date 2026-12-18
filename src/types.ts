export interface VideoFile {
  id: string;
  file: File;
  name: string;
  originalName?: string;
  size: number;
  lastModified: number;
  startTime: number;
  duration: number; // in seconds
  fps?: number; // Framerate (e.g. 24, 25, 29.97, 30, 50, 59.94, 60, 120, etc.)
  refined?: boolean;
  absolutePath?: string;
  relativePath?: string;
  excluded?: boolean;
  gpsRefined?: boolean;
  gps?: { lat: number; lng: number } | string | null;
  locationName?: string | null;
  gpsExtractionVersion?: number;
  cameraModel?: string;
  exposureTime?: string;
  rotation?: number;
  needsTimeCalibration?: boolean;
  timeOffsetHours?: number;
}

export interface ScanProgress {
  loaded: number;
  total: number;
  processedSize: number;
  totalSize: number;
  currentFile: string;
}

export type ViewMode = 'day' | 'week' | 'month' | 'year' | 'hour' | 'source' | 'session';

export interface AlbumScanStats {
  totalFiles?: number;
  totalVideos?: number;
  totalPhotos?: number;
  totalFolders?: number;
  scanDurationMs?: number;
  lastScannedTimestamp?: number;
}

export interface Album {
  id: string;
  name: string;
  directories: string[];
  includeSubfolders: boolean;
  includePhotos?: boolean;
  includeVideos?: boolean;
  stitch?: boolean;
  scanStats?: AlbumScanStats;
  createdAt?: number;
  lastModified?: number;
  customThumbnail?: string;
  groupId?: string;
  order?: number;
}

export interface PlayerUiStateSnapshot {
  scrubBarMode?: "detailed" | "basic" | "compact" | "minimal";
  compactScrubSource?: "gapless" | "current" | "timeline";
  wheelActionOverride?: "scrub" | "zoom";
  advancedZoom?: {
    zoomX: number;
    zoomY: number;
    panX: number;
    panY: number;
    aspectLocked: boolean;
    crop: {
      top: number;
      right: number;
      bottom: number;
      left: number;
    };
    ratioPreset: string;
  };
  zoomSlider?: number;
  continuousZoomState?: {
    startContig: number;
    endContig: number;
    spanContig: number;
    centerContig: number;
  } | null;
  zoomPlaybackMode?: "loop" | "continuous";
  isFullViewport?: boolean;
}

export interface AlbumGroup {
  id: string;
  name: string;
  order: number;
  collapsed?: boolean;
}

export interface DateStats {
  size: number;
  duration: number;
  count: number;
}

export interface Flag {
  id: string;
  name?: string;
  label?: string;
  start: number;
  end?: number;
  time?: number;
  type?: 'point' | 'range' | string;
  color?: string;
  notes?: string;
  videoId?: string;
  albumId?: string;
  albumName?: string;
}
