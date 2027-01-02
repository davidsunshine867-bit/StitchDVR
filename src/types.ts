export interface YouTubeChapter {
  title: string;
  startSec: number;
  endSec: number;
}

export type SponsorBlockCategory =
  | 'sponsor'
  | 'intro'
  | 'outro'
  | 'selfpromo'
  | 'interaction'
  | 'music_offtopic'
  | 'preview';

export interface SponsorBlockSegment {
  uuid: string;
  category: SponsorBlockCategory;
  startSec: number;
  endSec: number;
  actionType?: string;
}

export type GpsSource = 'manual' | 'exif' | 'ai_calculated' | 'inferred' | 'none';

export const GPS_SOURCE_PRECEDENCE: Record<GpsSource, number> = {
  manual: 4,
  exif: 3,
  ai_calculated: 2,
  inferred: 1,
  none: 0,
};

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
  altitude?: number | null;
  gpsSource?: GpsSource;
  gpsConfidence?: number;
  gpsReasoning?: string | null;
  gpsPlaceName?: string | null;
  locationName?: string | null;
  gpsExtractionVersion?: number;
  cameraModel?: string;
  exposureTime?: string;
  rotation?: number;
  needsTimeCalibration?: boolean;
  timeOffsetHours?: number;
  isYouTube?: boolean;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  youtubeChannel?: string;
  youtubeThumbnailUrl?: string;
  youtubeChapters?: YouTubeChapter[];
  youtubeCachedPath?: string;
  youtubeCachedResolution?: string;
  youtubeProxyUrl?: string;
  youtubePublishedAt?: string;
  type?: 'steam_dash' | 'standard' | string;
  steamDashFolderPath?: string;
  steamDashDurationSec?: number;
  steamDashMinChunk?: number;
  steamDashMaxChunk?: number;
  steamDashChunkCount?: number;
  steamDashHasAudio?: boolean;
  steamDashAppId?: string;
  steamDashKind?: 'bg' | 'clip' | 'session' | string;
  steamDashNominalSegSec?: number;
  steamDashCachedPath?: string;
}

export const isSteamDashVideo = (video?: VideoFile | null): boolean => {
  return Boolean(video && (video.type === 'steam_dash' || video.steamDashFolderPath || (video.file as any)?.__isSteamDash));
};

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
  totalBytes?: number;
  totalDurationSec?: number;
  earliestTimestamp?: number;
  latestTimestamp?: number;
  scanDurationMs?: number;
  lastScannedTimestamp?: number;
}

export interface YouTubeLinkedSource {
  id: string;
  url: string;
  label: string;
  type: 'playlist' | 'channel';
  lastSyncedAt?: string;
  syncMode: 'mirror' | 'append';
  autoSyncOnLaunch?: boolean;
}

export interface YouTubeVideoItem {
  videoId: string;
  url: string;
  title: string;
  channelName: string;
  durationSec: number;
  thumbnailUrl: string;
  addedAt: number;
  publishedAt?: string;
  sourceIds: string[]; // 'manual' and/or linkedSource.id values
  pinned?: boolean;
}

export type YouTubeWatchFilter = 'all' | 'unwatched' | 'in_progress' | 'watched';

export type MapAlbumFilterKind = 'area' | 'advanced' | 'both' | 'viewport' | 'all';

export interface MapAlbumFilterState {
  itemCount: number;
  filterKind?: MapAlbumFilterKind;
  hasAreaFilter?: boolean;
  areaKind?: 'polygon' | 'viewport' | 'none';
  hasAdvancedFilter?: boolean;
  advancedFilter?: Record<string, any> | null;
  polygonPts?: Array<{ lat: number; lng: number }>;
  isPolygonClosed?: boolean;
  bounds?: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  } | null;
  camera?: {
    lat: number;
    lng: number;
    zoom: number;
  } | null;
  filterToViewport?: boolean;
  selectedAlbumIds?: string[] | null;
  selectedCityNames?: string[] | null;
  sourceFilter?: 'all' | 'real' | 'calculated';
  mediaFilter?: 'all' | 'video' | 'photo';
  searchQuery?: string;
  cityQuery?: string;
  ageSearchConfig?: Record<string, any> | null;
  summaryLabels?: string[];
}

export interface LocalAlbum {
  kind?: 'local';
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
  scrubThumbCount?: number;
  scrubBarHeight?: number;
  isMapCollection?: boolean;
  mapFilter?: MapAlbumFilterState;
}

export interface YouTubeAlbum {
  kind: 'youtube';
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
  linkedSources: YouTubeLinkedSource[];
  videos: YouTubeVideoItem[];
  hideShorts?: boolean;
  watchFilter?: YouTubeWatchFilter;
  scrubThumbCount?: number;
  scrubBarHeight?: number;
}

export type Album = LocalAlbum | YouTubeAlbum;

export const isYouTubeAlbum = (album?: Album | null): album is YouTubeAlbum => {
  return Boolean(album && album.kind === 'youtube');
};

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
