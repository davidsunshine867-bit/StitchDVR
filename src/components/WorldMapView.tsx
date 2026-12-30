import React, { useMemo, useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import AspectLockedFilmstrip from "./AspectLockedFilmstrip";
import {
  MapPin,
  Copy,
  Check,
  ExternalLink,
  Play,
  Maximize2,
  Search,
  Waves,
  Video as VideoIcon,
  Image as ImageIcon,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Globe,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Film,
  Filter,
  List as ListIcon,
  LayoutGrid,
  FolderOpen,
  HelpCircle,
  Hourglass,
  Layers,
  Crosshair,
  BoxSelect,
  Hexagon,
  Building2,
  Sparkles,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Minimize2,
  Box,
  History,
  Square,
  Home,
  Cast,
  Info,
  Monitor,
  RefreshCw,
  Save,
  Link2,
  Link2Off,
  ArrowLeft,
} from "lucide-react";
import { getVideoAbsoluteOrRelativePath, getVideoFolderFromVideo } from "../contextMenuTypes";
import { Album, MapAlbumFilterState, VideoFile, isYouTubeAlbum } from "../types";
import UnifiedPlayer from "./UnifiedPlayer";
import {
  MAP_PLAYER_NAMESPACE,
  MAP_PLAYER_RESYNC_EVENT,
  clearNamespacedPlayerConfigs,
  forkAllPlayerConfigsToNamespace,
  loadMapPlayerSyncConfigEnabled,
  saveMapPlayerSyncConfigEnabled,
} from "../utils/playerConfigStore";
import {
  CalculatedGpsMatch,
  CalculatedGpsSettings,
  GpsCoordinates,
  ReverseGeocodeResult,
  computeCalculatedGpsLookupAsync,
  formatGpsForGoogleMaps,
  formatTimeDeltaShort,
  getGoogleMapsSearchUrl,
  getItemFolderPath,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  MEDIA_DETAILS_UPDATED_EVENT,
  getCachedMediaDetails,
  getEffectiveBitrateKbps,
  getEffectiveFps,
  getEffectiveGpsCoords,
  getEffectiveResolution,
  requestMediaFileDetails,
} from "../mediaDetailsCache";
import {
  ALBUM_GPS_PROGRESS_EVENT,
  AlbumGpsSeedInput,
  RERUN_GPS_INFERENCE_EVENT,
  ensureAlbumGpsItemsLoaded,
  getActiveGpsScanAlbumId,
  getAlbumGpsRecord,
  getAlbumGpsSummary,
  getAnyCachedGpsCoordsForVideo,
  getAnyCachedGpsRecordForVideo,
  getGpsFileKey,
  startBackgroundGpsScanner,
} from "../gpsIndexStore";
import {
  MANUAL_GPS_OVERRIDES_UPDATED_EVENT,
  getManualGpsOverride,
} from "../gpsManualStore";
import { loadAlbumMediaCache, rehydrateCachedVideos } from "../albumMediaCache";
import { Virtuoso, VirtuosoHandle, type StateSnapshot } from "react-virtuoso";
import type { GlobeOrbitSnapshot } from "./WorldGlobe3DCanvas";
import {
  CompiledAlbumMatcher,
  compileAlbumEntryMatcher,
  doesVideoMatchCompiledEntries,
  safeCopyToClipboard,
  isPhoto,
  thumbnailCache,
  filmstripCache,
  setFilmstripCacheEntry,
  generateFilmstrip,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  safeLocalStorage,
  formatDuration,
  formatInfoSize,
  isBackgroundProcessingPaused,
  isQueuesPausedForUiOrPlayback,
  isViewTransitionBusy,
  isUiBusy,
  setMapWorkBusy,
  isMapWorkBusy,
} from "../utils";
import {
  uploadMapDatasetToWorker,
  runMapClusterInWorker,
  WorkerMapPoint,
} from "../workers/mediaQueryClient";
import { isVideoMatchingSearch } from "../searchUtils";
import {
  AgeSearchConfig,
  evaluateAgeSearchForTimestamp,
  getAgeSearchConfig,
  getStoredAgeClockSubjects,
  saveAgeSearchConfig,
} from "../ageSearchUtils";
import SearchHelpModal from "./SearchHelpModal";
import { AgeSearchModal } from "./AgeSearchModal";
import { MapAdvancedFilterModal, MapFilterFacetSummary } from "./MapAdvancedFilterModal";
import { GraphicalFolderPickerModal } from "./GraphicalFolderPickerModal";
import {
  DEFAULT_MAP_ADVANCED_FILTER,
  FpsBucketFilter,
  MapAdvancedFilterState,
  ResolutionTierFilter,
  classifyFpsBucket,
  classifyResolutionTier,
  compileMapAdvancedFilter,
  countActiveMapAdvancedFilterRules,
  describeActiveMapAdvancedFilter,
  doesPointMatchCompiledAdvancedFilter,
  getFolderFromMediaPath,
  hasActiveMapAdvancedFilter,
  loadMapAdvancedFilter,
  normalizeFolderForFilter,
  saveMapAdvancedFilter,
} from "../mapAdvancedFilter";
import { CameraTypeCategory, getEffectiveCameraInfo } from "../cameraTypeUtils";
import { MapMediaPopupModal } from "./MapMediaPopupModal";
import { AdvancedInfoPanel, formatMediaResolution } from "./AdvancedInfoPanel";
import { MapLocationPickerPanel } from "./MapLocationPickerPanel";
import {
  FanoutMediaItem,
  MapFanoutState,
  MapGroupFanoutOverlay,
} from "./MapGroupFanoutOverlay";
import { startMapViewWarmup } from "./mapThumbWarmup";
import { MapPreviewOverlay } from "./MapPreviewSurfaces";
import { setGroupLoop, useGroupLoop, type MapGroup } from "./mapGroupPlayback";
import { getMapThumbScale } from "./mapThumbScale";
import { chooseGpsSearchZoom, parseGpsSearch } from "../map/gpsSearch";
import {
  OfflineCity,
  OfflineMapBundle,
  ensureOfflineCitiesLoaded,
  searchOfflineCities,
} from "../map/offlineMapData";
import { FilterSelectionItem, FilterSelectionModal } from "./FilterSelectionModal";
import { WindowsCastModal, CastDeviceInfo } from "./WindowsCastModal";
import {
  CAST_SESSION_EVENT,
  clearSharedCastSession,
  getSharedCastSession,
  setSharedCastSession,
} from "../castSessionState";
import { isTauriDesktop } from "../platformFs";
import { showAppToast } from "../toastUtils";
import OfflineVectorMapCanvas, {
  OfflineMapBounds,
  OfflineMapCameraSnapshot,
  OfflineMapCameraTarget,
  OfflineMapFitTarget,
  OfflineMapHoverPayload,
  OfflineMapInteractionMode,
  OfflineMapLayerOptions,
  OfflineMapPinCluster,
  OfflineMapTheme,
  VisibleMapThumbSnapshot,
} from "./OfflineVectorMapCanvas";
import {
  cancelHighPriorityBatch,
  getCachedMapThumbUrl,
  hashStringDeterministic,
  pickRandomIndex,
  prewarmMapClusterThumbnails,
  prioritizeMapThumbnails,
  requestMapThumbUrl,
} from "./mapThumbnailHelper";
import { VideoTriangle } from "./MapThumbMarks";
import MapThumbSizeSlider from "./MapThumbSizeSlider";
import {
  getMapExpandSettings,
  saveMapExpandSettings,
  useMapExpandSettings,
} from "./mapExpandSettings";
import { MapExpandSettingsPanel } from "./MapExpandSettingsPanel";
import {
  MAP_CYCLE_STYLE_META,
  useMapCycleThumbnailsSettings,
} from "./mapCycleThumbnailsSettings";
import { MapCycleThumbnailsSettingsPanel } from "./MapCycleThumbnailsSettingsPanel";
import { MapCycleThumbnailsOverlay } from "./MapCycleThumbnailsOverlay";
import {
  ExploreModeStatus,
  FocusMemoryMeta,
  MapScreensaverOverlay,
  ScreensaverPace,
  ScreensaverPhase,
} from "./MapScreensaverOverlay";
import { MemoryShowBackButtons } from "./SkipButtons";
import { type HotkeyActionId, announceHotkey, isTypingTarget, matchHotkey } from "../hotkeys";
import { DetectedHomeBase } from "./mapDiscoveryUtils";
import {
  MemoryShowHistoryEntry,
  MemoryShowHistoryPanel,
} from "./MemoryShowHistoryPanel";
import { useContextMenu } from "../context/ContextMenuContext";
import type { PanelPopupHandle } from "../multiscreen/panelPopup";
import { createSlot, moveSlot } from "../multiscreen/panelSlot";
import { createMapCameraLink } from "../multiscreen/mapCameraLink";
import {
  eventWindow,
  lastInputWindow,
  surfacePortalTarget,
  SurfaceWindowContext,
} from "../multiscreen/surfaceContext";
import { PanelWindowBar, usePanelFullscreen } from "./multiscreen/UndockableView";
import {
  FS_MOUSE_SETTINGS_EVENT,
  FullscreenMouseBufferSettings,
  FullscreenMouseBufferTracker,
  getFullscreenMouseBufferSettings,
} from "../fullscreenMouseSettings";
import { MapBuildingOverlay, MapBuildProgressState } from "./MapBuildingOverlay";
import { useAppVersion } from "../config/version";
import { MapInfoCard, OpenInAlbumButton } from "./MapFloating";
import { MapMediaPool, getMapBuildSignature, isSameMapFile, type MapPoolEntry } from "../map/mapMediaPool";
import { MapSpotlightThumb, getSpotlightThumbSize } from "./MapSpotlightThumb";
import { needsCopyCheck, swapInExistingCopies } from "../map/existingCopies";

const WorldGlobe3DCanvas = React.lazy(() => import("./WorldGlobe3DCanvas"));

export interface PlottedMediaPoint {
  video: VideoFile;
  coords: GpsCoordinates;
  isCalculated: boolean;
  isPhotoItem: boolean;
  geo: ReverseGeocodeResult;
  locationLabel: string;
  folderPath: string;
  timestampMs: number;
  albumIds: string[];
  /** The same recording at other paths. */
  copies?: VideoFile[];
  calcMatch?: CalculatedGpsMatch;
}

interface MapStitchRequest {
  points: PlottedMediaPoint[];
  focusPoint?: PlottedMediaPoint | null;
  offsetSec?: number;
  title?: string;
  sourceListKey?: string;
  /** Plays all items of one map thumbnail, from the first, in the ticked players. */
  isGroup?: boolean;
}

interface MarkerClusterGroup {
  key: string;
  coords: GpsCoordinates;
  items: PlottedMediaPoint[];
  totalCount?: number;
  hasReal: boolean;
  hasCalculated: boolean;
}

/** The item that "Open in Map" went to, with the others at exactly the same place. */
interface MapSpotlight {
  key: string;
  cluster: MarkerClusterGroup;
}

interface MapViewSessionSnapshot {
  camera: OfflineMapCameraSnapshot | null;
  sourceFilter: "all" | "real" | "calculated";
  mediaFilter: "all" | "video" | "photo";
  searchQuery: string;
  cityQuery: string;
  filterToViewport: boolean;
  selectedAlbumIds: string[] | null;
  albumsDrawerOpen: boolean;
  sidebarOpen: boolean;
  selectedClusterKey: string | null;
  clusterItemIndex: number;
  lastConsumedFocusReqId: number;
  lastConsumedMapFilterReqId: number;
  listDisplayLimit: number;
  selectedCityNames: string[] | null;
  interactionMode: OfflineMapInteractionMode;
  polygonPts: GpsCoordinates[];
  isPolygonClosed: boolean;
  globeOrbit: GlobeOrbitSnapshot | null;
  listScroll: { mode: "list" | "thumbnail"; state: StateSnapshot } | null;
}

const DEFAULT_MAP_LIST_LIMIT = 300;

const savedMapSession: MapViewSessionSnapshot = {
  camera: null,
  sourceFilter: "all",
  mediaFilter: "all",
  searchQuery: "",
  cityQuery: "",
  filterToViewport: false,
  selectedAlbumIds: null,
  albumsDrawerOpen: false,
  sidebarOpen: true,
  selectedClusterKey: null,
  clusterItemIndex: 0,
  lastConsumedFocusReqId: 0,
  lastConsumedMapFilterReqId: 0,
  listDisplayLimit: DEFAULT_MAP_LIST_LIMIT,
  selectedCityNames: null,
  interactionMode: "pan",
  polygonPts: [],
  isPolygonClosed: false,
  globeOrbit: null,
  listScroll: null,
};

interface BuiltMapDataset {
  poolCount: number;
  allPoints: PlottedMediaPoint[];
  realCount: number;
  calcCount: number;
  missingCount: number;
  cityFilterItems: FilterSelectionItem[];
  pointIndexById: Map<string, number>;
  datasetVersion: number;
  /** How many files were already read for GPS. A file in several albums counts once. */
  gpsScan: {
    total: number;
    checked: number;
  };
}

const EMPTY_BUILT_MAP_DATASET: BuiltMapDataset = {
  poolCount: 0,
  allPoints: [],
  realCount: 0,
  calcCount: 0,
  missingCount: 0,
  cityFilterItems: [],
  pointIndexById: new Map(),
  datasetVersion: 0,
  gpsScan: {
    total: 0,
    checked: 0,
  },
};

const isCheckedForGps = ({ video, albumIds }: MapPoolEntry): boolean =>
  albumIds.some((id) => getAlbumGpsRecord(id, video)) || getAnyCachedGpsRecordForVideo(video) !== null;

export const MAP_ALBUM_FILES_ADDED_EVENT = "stitch-dvr-map-album-files-added";

interface MapSessionDataCache {
  builtData: BuiltMapDataset | null;
  hydratedCache: Record<string, VideoFile[]>;
  lastBuildSig: string;
  lastHandledRescanRev: number;
  rescanRev: number;
  dirtyAlbumIds: Set<string>;
  datasetVersion: number;
  hasBuiltOnce: boolean;
  bgScannerStarted: boolean;
  lastManualBuildSeq: number;
  lastClusterSig: string;
  lastClusters: MarkerClusterGroup[];
  lastCanvasClusters: OfflineMapPinCluster[];
}

const mapSessionDataCache: MapSessionDataCache = {
  builtData: null,
  hydratedCache: {},
  lastBuildSig: "",
  lastHandledRescanRev: 0,
  rescanRev: 0,
  dirtyAlbumIds: new Set<string>(),
  datasetVersion: 0,
  hasBuiltOnce: false,
  bgScannerStarted: false,
  lastManualBuildSeq: 0,
  lastClusterSig: "",
  lastClusters: [],
  lastCanvasClusters: [],
};

/**
 * Notify the persistent in-memory map cache that an album re-scan found new files.
 * This is the only non-album-list-change trigger allowed to reload map data during a session.
 */
export function notifyMapAlbumFilesAdded(albumId?: string): void {
  mapSessionDataCache.rescanRev += 1;
  if (albumId) {
    mapSessionDataCache.dirtyAlbumIds.add(albumId);
    delete mapSessionDataCache.hydratedCache[albumId];
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(MAP_ALBUM_FILES_ADDED_EVENT, { detail: { albumId } }),
    );
  }
}

export interface PrewarmMapSessionOptions {
  deadlineMs?: number;
  shouldCancel?: () => boolean;
  maxThumbnails?: number;
  onStatus?: (label: string, progress01: number) => void;
}

export interface PrewarmMapSessionResult {
  completed: boolean;
  timedOut: boolean;
  cancelled: boolean;
  pointCount: number;
  thumbsWarmed: number;
}

let activePrewarmPromise: Promise<PrewarmMapSessionResult> | null = null;

/**
 * Cooperatively pre-warm the session map index and 6–25 representative World View thumbnails
 * into `mapSessionDataCache`. Safe to run silently in the background with a strict deadline.
 */
export function prewarmMapSessionCache(
  albums: Album[],
  albumVideosCache: Record<string, VideoFile[]> | undefined,
  calculatedGpsSettings: CalculatedGpsSettings,
  options?: PrewarmMapSessionOptions,
): Promise<PrewarmMapSessionResult> {
  if (activePrewarmPromise) return activePrewarmPromise;

  const localAlbums = albums.filter((a) => !isYouTubeAlbum(a));
  const buildSig = getMapBuildSignature(localAlbums.map((a) => a.id), 0, calculatedGpsSettings);
  const hasRescanNewFiles =
    mapSessionDataCache.rescanRev !== mapSessionDataCache.lastHandledRescanRev;
  const maxThumbs = Math.min(options?.maxThumbnails ?? 25, 25);
  const deadlineMs = options?.deadlineMs ?? Date.now() + 10000;
  const shouldCancel = () => Boolean(options?.shouldCancel?.());
  const isTimedOut = () => Date.now() >= deadlineMs;

  const pickWorldViewSampleVideos = (points: PlottedMediaPoint[]): VideoFile[] => {
    if (points.length === 0) return [];
    // Group into coarse geographic buckets so the 6–25 prepared thumbnails span different regions
    const buckets = new Map<string, { count: number; sample: VideoFile; hasReal: boolean; hasThumb: boolean }>();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const latB = Math.round(p.coords.lat / 10);
      const lngB = Math.round(p.coords.lng / 10);
      const k = `${latB},${lngB}`;
      const existing = buckets.get(k);
      const hasThumb = Boolean(getCachedMapThumbUrl(p.video));
      if (!existing) {
        buckets.set(k, { count: 1, sample: p.video, hasReal: !p.isCalculated, hasThumb });
      } else {
        existing.count += 1;
        if (!existing.hasThumb && hasThumb) {
          existing.sample = p.video;
          existing.hasThumb = true;
        } else if (!existing.hasReal && !p.isCalculated) {
          existing.sample = p.video;
          existing.hasReal = true;
        }
      }
    }
    const sorted = Array.from(buckets.values()).sort((a, b) => {
      if (a.hasThumb !== b.hasThumb) return a.hasThumb ? -1 : 1;
      if (a.hasReal !== b.hasReal) return a.hasReal ? -1 : 1;
      return b.count - a.count;
    });
    return sorted.slice(0, maxThumbs).map((b) => b.sample);
  };

  const run = async (): Promise<PrewarmMapSessionResult> => {
    try {
      // Fast path: map data is already cached in memory (ignore stale empty builds when albums exist)
      const cachedHasEmptyPoolTrap =
        localAlbums.length > 0 &&
        mapSessionDataCache.builtData !== null &&
        mapSessionDataCache.builtData.poolCount === 0 &&
        (mapSessionDataCache.builtData.gpsScan.total > 0 ||
          mapSessionDataCache.builtData.gpsScan.checked > 0);
      if (
        mapSessionDataCache.hasBuiltOnce &&
        mapSessionDataCache.builtData !== null &&
        !cachedHasEmptyPoolTrap &&
        mapSessionDataCache.lastBuildSig === buildSig &&
        !hasRescanNewFiles
      ) {
        const samples = pickWorldViewSampleVideos(mapSessionDataCache.builtData.allPoints);
        options?.onStatus?.("Preparing map preview thumbnails...", 0.78);
        const thumbsWarmed = await prewarmMapClusterThumbnails(samples, maxThumbs, deadlineMs, shouldCancel);
        options?.onStatus?.("Map ready", 1);
        return {
          completed: true,
          timedOut: isTimedOut(),
          cancelled: shouldCancel(),
          pointCount: mapSessionDataCache.builtData.allPoints.length,
          thumbsWarmed,
        };
      }

      if (localAlbums.length === 0) {
        options?.onStatus?.("Map ready", 1);
        return { completed: true, timedOut: false, cancelled: false, pointCount: 0, thumbsWarmed: 0 };
      }

      const yieldLow = (ms: number = 10) => new Promise<void>((r) => window.setTimeout(r, ms));

      // Stage 0: Hydrate albums from RAM/IndexedDB + load persisted GPS index
      const pool = new MapMediaPool();

      for (let aIdx = 0; aIdx < localAlbums.length; aIdx++) {
        if (shouldCancel()) {
          return { completed: false, timedOut: false, cancelled: true, pointCount: 0, thumbsWarmed: 0 };
        }
        if (isTimedOut()) {
          return { completed: false, timedOut: true, cancelled: false, pointCount: 0, thumbsWarmed: 0 };
        }
        const alb = localAlbums[aIdx];
        options?.onStatus?.(`Warming map data (${aIdx + 1}/${localAlbums.length})...`, 0.08 + (aIdx / Math.max(1, localAlbums.length)) * 0.3);
        await ensureAlbumGpsItemsLoaded(alb.id).catch(() => undefined);

        let list = albumVideosCache?.[alb.id];
        if (!list || list.length === 0) {
          if (mapSessionDataCache.hydratedCache[alb.id]) {
            list = mapSessionDataCache.hydratedCache[alb.id];
          } else {
            const cachedRec = await loadAlbumMediaCache(alb.id).catch(() => null);
            if (cachedRec && Array.isArray(cachedRec.entries) && cachedRec.entries.length > 0) {
              list = rehydrateCachedVideos(cachedRec.entries);
              mapSessionDataCache.hydratedCache[alb.id] = list;
            }
          }
        }
        if (list && list.length > 0) {
          let tSlice = performance.now();
          for (let i = 0; i < list.length; i++) {
            pool.add(list[i], alb.id);
            if ((i & 2047) === 2047 && performance.now() - tSlice >= 10) {
              await yieldLow(10);
              if (shouldCancel() || isTimedOut()) {
                return { completed: false, timedOut: isTimedOut(), cancelled: shouldCancel(), pointCount: 0, thumbsWarmed: 0 };
              }
              tSlice = performance.now();
            }
          }
        }
        await yieldLow(12);
      }

      const poolEntries = pool.entries;
      const poolCount = poolEntries.length;
      const poolVideos = poolEntries.map((e) => e.video);

      // Stage 1: Extract real GPS coordinates
      options?.onStatus?.("Indexing map coordinates...", 0.45);
      const realPoints: PlottedMediaPoint[] = [];
      const realMap = new Map<string, GpsCoordinates>();
      let tSlice = performance.now();
      let gpsCheckedCount = 0;
      for (let i = 0; i < poolEntries.length; i++) {
        const item = poolEntries[i];
        const v = item.video;
        const det = getCachedMediaDetails(v);
        let coords = getEffectiveGpsCoords(v, det);
        let storedLoc: string | undefined;
        if (!coords) {
          for (let a = 0; a < item.albumIds.length; a++) {
            const rec = getAlbumGpsRecord(item.albumIds[a], v);
            if (rec && rec.s === "real" && typeof rec.lat === "number" && typeof rec.lng === "number") {
              coords = { lat: rec.lat, lng: rec.lng };
              storedLoc = rec.loc;
              break;
            }
          }
        }
        if (!coords) {
          const shared = getAnyCachedGpsCoordsForVideo(v);
          if (shared) {
            coords = shared.coords;
            storedLoc = shared.loc;
          }
        }
        if (coords || isCheckedForGps(item)) gpsCheckedCount += 1;
        if (coords) {
          realMap.set(v.id, coords);
          const geo = reverseGeocodeCoords(coords);
          const locationLabel =
            (geo.isOcean ? geo.label : v.locationName?.trim() || storedLoc || geo.label) ||
            formatGpsForGoogleMaps(coords) ||
            "";
          realPoints.push({
            video: v,
            coords,
            isCalculated: false,
            isPhotoItem: isPhoto(v.file || v.name),
            geo,
            locationLabel,
            folderPath: getItemFolderPath(v),
            timestampMs: v.startTime > 0 ? v.startTime : v.lastModified || 0,
            albumIds: item.albumIds,
            copies: item.copies,
          });
        }
        if ((i & 2047) === 2047 && performance.now() - tSlice >= 10) {
          await yieldLow(10);
          if (shouldCancel() || isTimedOut()) {
            return { completed: false, timedOut: isTimedOut(), cancelled: shouldCancel(), pointCount: 0, thumbsWarmed: 0 };
          }
          tSlice = performance.now();
        }
      }

      // Stage 2: Optional calculated GPS (cooperative, respects deadline)
      const calcPoints: PlottedMediaPoint[] = [];
      if (calculatedGpsSettings.enabled && realPoints.length > 0 && poolCount > 0 && !isTimedOut()) {
        options?.onStatus?.("Matching map clusters...", 0.62);
        const calcLookup = await computeCalculatedGpsLookupAsync(
          poolVideos,
          calculatedGpsSettings,
          (it) => realMap.get(it.id) || null,
          {
            chunkSize: 2500,
            isCancelled: () => shouldCancel() || isTimedOut(),
          },
        );
        if (shouldCancel() || isTimedOut()) {
          return { completed: false, timedOut: isTimedOut(), cancelled: shouldCancel(), pointCount: 0, thumbsWarmed: 0 };
        }
        for (let i = 0; i < poolEntries.length; i++) {
          const item = poolEntries[i];
          const v = item.video;
          if (realMap.has(v.id)) continue;
          const match = calcLookup.get(v.id);
          if (!match) continue;
          calcPoints.push({
            video: v,
            coords: match.coords,
            isCalculated: true,
            isPhotoItem: isPhoto(v.file || v.name),
            geo: match.geo,
            locationLabel: match.locationLabel,
            folderPath: getItemFolderPath(v),
            timestampMs: v.startTime > 0 ? v.startTime : v.lastModified || 0,
            albumIds: item.albumIds,
            copies: item.copies,
            calcMatch: match,
          });
          if ((i & 4095) === 4095) {
            await yieldLow(8);
            if (shouldCancel() || isTimedOut()) {
              return { completed: false, timedOut: isTimedOut(), cancelled: shouldCancel(), pointCount: 0, thumbsWarmed: 0 };
            }
          }
        }
        calcLookup.clear();
      }

      const combined = [...realPoints, ...calcPoints].sort((a, b) => a.timestampMs - b.timestampMs);
      const counts = new Map<string, { label: string; count: number; isOcean: boolean }>();
      const pointIndexById = new Map<string, number>();
      const compact: WorkerMapPoint[] = new Array(combined.length);

      for (let i = 0; i < combined.length; i++) {
        const pt = combined[i];
        pointIndexById.set(pt.video.id, i);
        const key = getNormalizedCityKey(pt);
        const cur = counts.get(key);
        if (cur) cur.count += 1;
        else counts.set(key, { label: key, count: 1, isOcean: Boolean(pt.geo.isOcean) });
        compact[i] = {
          idx: i,
          lat: pt.coords.lat,
          lng: pt.coords.lng,
          isCalc: pt.isCalculated,
          isOcean: Boolean(pt.geo.isOcean),
          label: pt.video.name || "Location",
          subLabel: pt.locationLabel || "",
        };
      }

      const cityFilterItems: FilterSelectionItem[] = Array.from(counts.values())
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        .map((entry) => ({
          id: entry.label,
          label: entry.label,
          subLabel: entry.isOcean ? "Ocean / Water" : undefined,
          countText: entry.count.toLocaleString(),
          countTone: "emerald" as const,
        }));

      const nextDatasetVersion = mapSessionDataCache.datasetVersion + 1;
      uploadMapDatasetToWorker(nextDatasetVersion, compact);

      // Counts files, not album entries
      const libTotal = localAlbums.reduce(
        (sum, alb) => sum + Math.max(alb.scanStats?.totalFiles ?? 0, getAlbumGpsSummary(alb.id).total),
        0,
      );

      const realCountFinal = combined.reduce((acc, p) => (p.isCalculated ? acc : acc + 1), 0);
      const built: BuiltMapDataset = {
        poolCount,
        allPoints: combined,
        realCount: realCountFinal,
        calcCount: combined.length - realCountFinal,
        missingCount: Math.max(0, poolCount - combined.length),
        cityFilterItems,
        pointIndexById,
        datasetVersion: nextDatasetVersion,
        gpsScan: {
          total: poolCount || libTotal,
          checked: gpsCheckedCount,
        },
      };

      // Commit to persistent session cache ONLY if not aborted AND we didn't hydrate an empty pool for a non-empty library
      if (shouldCancel()) {
        return { completed: false, timedOut: false, cancelled: true, pointCount: 0, thumbsWarmed: 0 };
      }
      if (poolCount === 0 && localAlbums.length > 0 && libTotal > 0) {
        return { completed: false, timedOut: isTimedOut(), cancelled: false, pointCount: 0, thumbsWarmed: 0 };
      }
      mapSessionDataCache.hasBuiltOnce = true;
      mapSessionDataCache.datasetVersion = nextDatasetVersion;
      mapSessionDataCache.builtData = built;
      mapSessionDataCache.lastBuildSig = buildSig;
      mapSessionDataCache.lastHandledRescanRev = mapSessionDataCache.rescanRev;
      mapSessionDataCache.lastClusterSig = "";
      mapSessionDataCache.lastClusters = [];
      mapSessionDataCache.lastCanvasClusters = [];

      // Stage 3: Pre-warm 6–25 representative World View thumbnails within remaining budget
      options?.onStatus?.("Preparing map thumbnails...", 0.82);
      const samples = pickWorldViewSampleVideos(combined);
      const thumbsWarmed = await prewarmMapClusterThumbnails(samples, maxThumbs, deadlineMs, shouldCancel);
      options?.onStatus?.("Map ready", 1);

      return {
        completed: true,
        timedOut: isTimedOut(),
        cancelled: shouldCancel(),
        pointCount: combined.length,
        thumbsWarmed,
      };
    } catch {
      return { completed: false, timedOut: false, cancelled: false, pointCount: 0, thumbsWarmed: 0 };
    } finally {
      activePrewarmPromise = null;
    }
  };

  activePrewarmPromise = run();
  return activePrewarmPromise;
}

interface MapListFooterContext {
  shownCount: number;
  totalCount: number;
  limit: number;
  onAddLimit: (delta: number) => void;
  onShowAll: () => void;
  onResetLimit: () => void;
}

const MapListFooter: React.FC<{ context?: MapListFooterContext }> = ({ context }) => {
  if (!context) return null;
  const { shownCount, totalCount, limit, onAddLimit, onShowAll, onResetLimit } = context;
  const remaining = Math.max(0, totalCount - shownCount);
  const canReset = limit > DEFAULT_MAP_LIST_LIMIT && totalCount > DEFAULT_MAP_LIST_LIMIT;

  if (remaining === 0 && !canReset) return null;

  return (
    <div className="px-2 py-3 pb-5 space-y-2 border-t border-zinc-800/80 bg-zinc-900/60 mt-1">
      {remaining > 0 ? (
        <>
          <div className="text-[10.5px] font-mono text-zinc-400 text-center">
            Showing <span className="text-zinc-100 font-semibold">{shownCount.toLocaleString()}</span> of{" "}
            <span className="text-zinc-100 font-semibold">{totalCount.toLocaleString()}</span> items
            <span className="text-zinc-500"> · {remaining.toLocaleString()} more</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {remaining > 1000 && (
              <button
                type="button"
                onClick={() => onAddLimit(1000)}
                className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[10.5px] font-medium cursor-pointer transition-colors"
                title="Reveal 1,000 more items in the list"
              >
                Reveal 1,000+
              </button>
            )}
            {remaining > 5000 && (
              <button
                type="button"
                onClick={() => onAddLimit(5000)}
                className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[10.5px] font-medium cursor-pointer transition-colors"
                title="Reveal 5,000 more items in the list"
              >
                5,000+
              </button>
            )}
            {remaining > 20000 && (
              <button
                type="button"
                onClick={() => onAddLimit(20000)}
                className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[10.5px] font-medium cursor-pointer transition-colors"
                title="Reveal 20,000 more items in the list"
              >
                20,000+
              </button>
            )}
            <button
              type="button"
              onClick={onShowAll}
              className="px-2.5 py-1 rounded-md bg-emerald-600/85 hover:bg-emerald-500 text-white text-[10.5px] font-semibold cursor-pointer transition-colors"
              title={`Reveal all ${totalCount.toLocaleString()} items`}
            >
              Reveal All ({totalCount.toLocaleString()})
            </button>
          </div>
        </>
      ) : (
        <div className="text-[10px] font-mono text-zinc-500 text-center">
          Showing all {totalCount.toLocaleString()} items
        </div>
      )}
      {canReset && (
        <div className="text-center">
          <button
            type="button"
            onClick={onResetLimit}
            className="text-[10px] text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer"
          >
            Back to {DEFAULT_MAP_LIST_LIMIT} items
          </button>
        </div>
      )}
    </div>
  );
};

const MAP_LIST_VIRTUOSO_COMPONENTS = { Footer: MapListFooter };

const MapSidebarThumb: React.FC<{
  video: VideoFile;
  isPhotoItem: boolean;
}> = React.memo(({ video, isPhotoItem }) => {
  const [url, setUrl] = useState<string | null>(() => getCachedMapThumbUrl(video));

  useEffect(() => {
    const cached = getCachedMapThumbUrl(video);
    if (cached) {
      setUrl(cached);
      return;
    }
    setUrl(null);
    if (!video.file) return;
    let alive = true;
    void requestMapThumbUrl(video, { allowWhileBackgroundPaused: true }).then((res) => {
      if (alive && res) setUrl(res);
    });
    return () => {
      alive = false;
    };
  }, [video]);

  if (url) {
    return (
      <img
        src={url}
        alt={video.name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
      />
    );
  }
  return isPhotoItem ? (
    <ImageIcon className="w-5 h-5 text-emerald-400/70" />
  ) : (
    <VideoIcon className="w-5 h-5 text-blue-400/70" />
  );
});

export interface FocusedMapFilterRequest {
  filter: MapAlbumFilterState;
  albumId?: string;
  albumName?: string;
  reqId: number;
}

export interface MapPlayerHostProps {
  volume: number;
  onVolumeChange: (volume: number) => void;
  thumbnailScale?: number;
  setThumbnailScale?: (scale: number) => void;
  currentFootageScale?: number;
  setCurrentFootageScale?: (scale: number) => void;
  footageScrubScale?: number;
  setFootageScrubScale?: (scale: number) => void;
  albumScrubScale?: number;
  setAlbumScrubScale?: (scale: number) => void;
  hoverThumbnailScale?: number;
  hoverThumbnailOffset?: number;
  thumbnailLimit?: number;
  setThumbnailLimit?: (limit: number) => void;
  transitionDelay?: number;
  autoplayDelay?: number;
  preloadBuffer?: string;
  minScrubThumbnailSize?: number;
  footageScrubRows?: number;
  wheelScrubDelay?: number;
  slowScrub1h?: number;
  slowScrub4h?: number;
  slowScrub12h?: number;
  pictureDuration?: number;
  forceContinuousPlay?: boolean;
  setForceContinuousPlay?: (val: boolean) => void;
  onUpdateVideo?: (video: VideoFile) => void;
  onToggleExclude?: (video: VideoFile) => void;
  onRelinkVideo?: (videoId: string, newFile: File) => void;
  onOpenFlags?: () => void;
  includePhotos?: boolean;
  onTogglePhotos?: () => void;
  includeVideos?: boolean;
  onToggleVideos?: () => void;
  isSystemModalOpen?: boolean;
  isMobileView?: boolean;
}

interface MapPlayerSessionState {
  sessionKey: number;
  title: string;
  videos: VideoFile[];
  gpsSeeds: AlbumGpsSeedInput[];
  mapFilter: MapAlbumFilterState;
  savedAlbum: Album | null;
  sourceListKey: string;
  /** All items of one map thumbnail, which have their own Play Loop setting. */
  isGroup?: boolean;
  mirrorToMain?: boolean;
  timeRangeStart: number;
  timeRangeEnd: number;
  jumpToTime: {
    timestamp: number;
    videoId?: string;
    videoName?: string;
    offsetSec?: number;
    reqId: number;
    autoPlay: boolean;
    fromSearch: boolean;
  } | null;
}

const fastCompareMapVideos = (a: VideoFile, b: VideoFile): number => {
  if (a.startTime !== b.startTime) return a.startTime - b.startTime;
  const pathA = a.absolutePath || a.relativePath || a.name;
  const pathB = b.absolutePath || b.relativePath || b.name;
  if (pathA !== pathB) return pathA < pathB ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
};

const getMapVideoDedupeKey = (v: VideoFile): string =>
  v.absolutePath
    ? `abs_${v.absolutePath.toLowerCase()}`
    : v.relativePath
      ? `rel_${v.relativePath.toLowerCase()}_${v.size}_${v.lastModified}`
      : `id_${v.id}`;

const prepareMapStitchVideosWithAlias = (
  items: VideoFile[],
): { videos: VideoFile[]; aliasById: Map<string, VideoFile> } => {
  const aliasById = new Map<string, VideoFile>();
  if (!items || items.length === 0) return { videos: [], aliasById };
  const sorted = [...items].sort(fastCompareMapVideos);
  const seenKeys = new Map<string, VideoFile>();
  const seenSigs = new Map<string, VideoFile>();
  const seenIds = new Set<string>();
  const out: VideoFile[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i];
    if (!v) continue;
    const dedupeKey = getMapVideoDedupeKey(v);
    const existingByKey = seenKeys.get(dedupeKey);
    if (existingByKey) {
      if (v.id) aliasById.set(v.id, existingByKey);
      continue;
    }

    const normName = (v.name || v.file?.name || "").trim().toLowerCase();
    const sz = Number.isFinite(v.size) ? v.size : v.file?.size || 0;
    const lm = Number.isFinite(v.lastModified) ? v.lastModified : v.file?.lastModified || 0;
    const sigKey =
      sz > 0 && lm > 0 && normName
        ? `${normName}|${sz}|${lm}|${Math.round((v.startTime || 0) / 1000)}`
        : "";
    const existingBySig = sigKey ? seenSigs.get(sigKey) : undefined;
    if (existingBySig) {
      if (v.id) aliasById.set(v.id, existingBySig);
      continue;
    }

    let item = v;
    const baseId = v.id || `${v.name || "media"}-${sz}-${lm}`;
    if (seenIds.has(baseId)) {
      let dupIdx = 2;
      let uniqueId = `${baseId}__mapdup${dupIdx}`;
      while (seenIds.has(uniqueId)) {
        dupIdx += 1;
        uniqueId = `${baseId}__mapdup${dupIdx}`;
      }
      seenIds.add(uniqueId);
      item = { ...v, id: uniqueId };
    } else {
      seenIds.add(baseId);
      if (!v.id) {
        item = { ...v, id: baseId };
      }
    }

    seenKeys.set(dedupeKey, item);
    if (sigKey) seenSigs.set(sigKey, item);
    if (v.id) aliasById.set(v.id, item);
    aliasById.set(item.id, item);
    out.push(item);
  }
  return { videos: out, aliasById };
};

interface WorldMapViewProps {
  videos: VideoFile[];
  albums?: Album[];
  albumVideosCache?: Record<string, VideoFile[]>;
  calculatedGpsSettings: CalculatedGpsSettings;
  focusedVideoId?: string | null;
  /** The same item, for when the map knows it by another copy. */
  focusedVideo?: VideoFile | null;
  focusedCoords?: GpsCoordinates | null;
  focusedZoom?: number | null;
  focusRequestId?: number;
  pickGpsRequest?: {
    seq: number;
    video?: VideoFile | null;
    videoId?: string | null;
    coords?: GpsCoordinates | null;
  } | null;
  focusedMapFilter?: FocusedMapFilterRequest | null;
  onOpenInPlayer: (video: VideoFile) => void;
  onOpenInAlbum?: (album: Album, video: VideoFile, startOffsetSec?: number) => void;
  onOpenFilteredAsAlbum?: (
    videos: VideoFile[],
    mapFilter: MapAlbumFilterState,
    gpsSeeds?: AlbumGpsSeedInput[],
  ) => void;
  onSaveMapStitchAlbum?: (
    albumName: string,
    videos: VideoFile[],
    mapFilter: MapAlbumFilterState,
    gpsSeeds?: AlbumGpsSeedInput[],
  ) => Album | null;
  onOpenCalculatedGpsSettings?: () => void;
  activeAlbumName?: string | null;
  isMapViewActive?: boolean;
  mapPlayerHostProps?: MapPlayerHostProps;
  authorizedDrives?: string[];
  onAuthorizeDrive?: (letter: string) => void;
  onUndockMap?: () => void;
  onUndockMapPlayer?: () => void;
  /** The map's own window, while it is undocked. */
  mapPopup?: PanelPopupHandle | null;
  /** The map player's own window, while it is undocked. */
  mapPlayerPopup?: PanelPopupHandle | null;
  /** The main player is on screen, in its own window or next to an undocked map. */
  isMainPlayerVisible?: boolean;
  onOpenMainPlayerWindow?: () => void;
  onPlayGroupInMain?: (group: MapGroup) => void;
  onRedockMap?: () => void;
  onRedockMapPlayer?: () => void;
  /** Something started playing, and the map player is in the main window behind another tab. */
  onShowMapPlayer?: () => void;
}

const THEME_STORAGE_KEY = "stitch_dvr_offline_map_theme";
const LAYERS_STORAGE_KEY = "stitch_dvr_offline_map_layers";
const MAP_SHOW_FILMSTRIP_KEY = "stitch_dvr_map_show_filmstrip";
const MAP_LIST_VIEW_MODE_KEY = "stitch_dvr_map_list_view_mode";
const MAP_SIDEBAR_WIDTH_KEY = "stitch_dvr_map_sidebar_width_v1";
const MAP_PIN_MODE_KEY = "stitch_dvr_map_pin_mode_v1";
const MAP_ANIMATE_THUMBS_KEY = "stitch_dvr_map_animate_thumbs_v1";
const MAP_ROTATE_THUMBS_KEY = "stitch_dvr_map_rotate_thumbs_v1";
const MAP_3D_GLOBE_KEY = "stitch_dvr_map_3d_globe_v1";
const MAP_SCREENSAVER_PACE_KEY = "stitch_dvr_map_screensaver_pace_v1";

interface ExpandingIndicatorState {
  groupKey: string;
  triggerKey: string;
  x: number;
  y: number;
  width: number;
  height: number;
  thumbRect?: { x: number; y: number; w: number; h: number };
  hasReal: boolean;
  itemCount: number;
  durationMs: number;
}

const EXPAND_RING_RADIUS = 8;
const EXPAND_RING_CIRC = 2 * Math.PI * EXPAND_RING_RADIUS;

const ExpandingProgressBadge: React.FC<{ indicator: ExpandingIndicatorState }> = React.memo(
  ({ indicator }) => {
    const circleRef = useRef<SVGCircleElement | null>(null);

    useEffect(() => {
      const el = circleRef.current;
      if (!el || typeof el.animate !== "function") return;
      const anim = el.animate(
        [
          { strokeDashoffset: EXPAND_RING_CIRC },
          { strokeDashoffset: 0 },
        ],
        {
          duration: Math.max(80, indicator.durationMs),
          easing: "linear",
          fill: "forwards",
        },
      );
      return () => {
        try {
          anim.cancel();
        } catch {
          // ignore
        }
      };
    }, [indicator.triggerKey]);

    const badgeW = 118;
    const badgeH = 30;
    const anchorX = indicator.thumbRect
      ? indicator.thumbRect.x + indicator.thumbRect.w * 0.5
      : indicator.x;
    const anchorTop = indicator.thumbRect ? indicator.thumbRect.y : indicator.y - 24;
    const anchorBottom = indicator.thumbRect
      ? indicator.thumbRect.y + indicator.thumbRect.h
      : indicator.y + 24;
    const left = Math.min(Math.max(8, indicator.width - badgeW - 8), Math.max(8, anchorX - badgeW * 0.5));
    const top =
      anchorTop > badgeH + 14
        ? anchorTop - badgeH - 8
        : Math.min(indicator.height - badgeH - 8, anchorBottom + 8);
    const strokeColor = indicator.hasReal ? "#34d399" : "#fbbf24";
    const borderClass = indicator.hasReal
      ? "border-emerald-400/65 shadow-[0_6px_20px_rgba(16,185,129,0.28)]"
      : "border-amber-400/65 shadow-[0_6px_20px_rgba(245,158,11,0.28)]";

    return (
      <div
        className={`absolute z-[26] pointer-events-none flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-950/94 border backdrop-blur-md ${borderClass}`}
        style={{ left, top }}
      >
        <span className="text-[11px] font-semibold tracking-wide text-zinc-100 whitespace-nowrap">
          Expanding:
        </span>
        <svg
          width="22"
          height="22"
          viewBox="0 0 22 22"
          className="shrink-0 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="11"
            cy="11"
            r={EXPAND_RING_RADIUS}
            fill="none"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth="2.6"
          />
          <circle
            ref={circleRef}
            cx="11"
            cy="11"
            r={EXPAND_RING_RADIUS}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray={EXPAND_RING_CIRC}
            strokeDashoffset={EXPAND_RING_CIRC}
          />
        </svg>
      </div>
    );
  },
);

function isPointInPolygon(pt: GpsCoordinates, poly: GpsCoordinates[]): boolean {
  if (poly.length < 3) return true;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].lng;
    const yi = poly[i].lat;
    const xj = poly[j].lng;
    const yj = poly[j].lat;
    const intersect =
      yi > pt.lat !== yj > pt.lat &&
      pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function getNormalizedCityKey(pt: PlottedMediaPoint): string {
  const raw = (pt.geo.nearestCity || pt.locationLabel || "").trim();
  if (!raw) return "Unknown Location";
  return raw;
}

function loadSavedTheme(): OfflineMapTheme {
  const raw = safeLocalStorage.getItem(THEME_STORAGE_KEY);
  if (raw === "dark" || raw === "atlas" || raw === "blueprint" || raw === "real") return raw;
  return "dark";
}

function loadSavedLayers(): OfflineMapLayerOptions {
  try {
    const raw = safeLocalStorage.getItem(LAYERS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<OfflineMapLayerOptions>;
      return {
        showRoads: p.showRoads !== false,
        showUrban: p.showUrban !== false,
        showLabels: p.showLabels !== false,
        showGrid: p.showGrid !== false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { showRoads: true, showUrban: true, showLabels: true, showGrid: true };
}

function haversineKmFast(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isPointInBounds(coords: GpsCoordinates, bounds: OfflineMapBounds): boolean {
  if (coords.lat < bounds.minLat || coords.lat > bounds.maxLat) return false;
  if (bounds.maxLng - bounds.minLng >= 360) return true;
  if (bounds.minLng >= -180 && bounds.maxLng <= 180) {
    return coords.lng >= bounds.minLng && coords.lng <= bounds.maxLng;
  }
  // Handle antimeridian wrap
  const shifted =
    coords.lng < bounds.minLng
      ? coords.lng + 360
      : coords.lng > bounds.maxLng
        ? coords.lng - 360
        : coords.lng;
  return shifted >= bounds.minLng && shifted <= bounds.maxLng;
}

// ============================================================================
// Lazy Filmstrip Strip Component for Map Area Media List
// Clicking the filmstrip opens the local pop-up viewer and plays the video!
// ============================================================================
const pendingMapFilmstrips = new Set<string>();

interface MapItemFilmstripProps {
  video: VideoFile;
  isPhotoItem: boolean;
  onPlayOffset: (offsetSec: number) => void;
}

const MapItemFilmstrip: React.FC<MapItemFilmstripProps> = ({
  video,
  isPhotoItem,
  onPlayOffset,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [stripUrl, setStripUrl] = useState<string>(() => {
    if (isPhotoItem) return thumbnailCache.get(video.id) || "";
    return filmstripCache.get(video.id) || "";
  });
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
        }
      },
      { rootMargin: "200px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const cached = isPhotoItem ? thumbnailCache.get(video.id) : filmstripCache.get(video.id);
    if (cached) {
      setStripUrl(cached);
      return;
    }
    if (!inView || !video.file) return;

    if (isPhotoItem) {
      const url = createPlayableMediaUrl(video.file);
      if (url) {
        if (url.startsWith("blob:")) blobUrlRef.current = url;
        setStripUrl(url);
      }
      return () => {
        if (blobUrlRef.current) {
          revokePlayableMediaUrl(blobUrlRef.current);
          blobUrlRef.current = null;
        }
      };
    }

    if (isBackgroundProcessingPaused() || isQueuesPausedForUiOrPlayback() || pendingMapFilmstrips.has(video.id)) return;
    let active = true;
    pendingMapFilmstrips.add(video.id);
    void generateFilmstrip(video.file, 8, video.startTime || 0, undefined, undefined, false)
      .then((url) => {
        if (url) {
          setFilmstripCacheEntry(video.id, url);
          if (active) setStripUrl(url);
        }
      })
      .catch(() => {})
      .finally(() => {
        pendingMapFilmstrips.delete(video.id);
      });
    return () => {
      active = false;
    };
  }, [inView, video.id, video.file, video.startTime, isPhotoItem]);

  return (
    <div
      ref={ref}
      onClick={(e) => {
        e.stopPropagation();
        if (isPhotoItem || !video.duration) {
          onPlayOffset(0);
          return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        const frac = Math.max(0, Math.min(0.99, (e.clientX - rect.left) / Math.max(1, rect.width)));
        onPlayOffset(video.duration * frac);
      }}
      onMouseMove={(e) => {
        if (isPhotoItem) return;
        const rect = e.currentTarget.getBoundingClientRect();
        setHoverFrac(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))));
      }}
      onMouseLeave={() => setHoverFrac(null)}
      title={
        isPhotoItem
          ? "Click to open photo in popup viewer"
          : "Click filmstrip to play video in popup viewer at this timestamp"
      }
      className="relative mt-1.5 h-10 w-full rounded-md overflow-hidden bg-zinc-900 border border-zinc-800/90 hover:border-blue-500/60 cursor-pointer group/strip"
    >
      {stripUrl ? (
        <AspectLockedFilmstrip
          src={stripUrl}
          isSingleFrame={isPhotoItem}
          alt={video.name}
          className="opacity-90 group-hover/strip:opacity-100 transition-opacity"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center gap-1 text-[9.5px] text-zinc-500 font-mono">
          <Film className="w-3 h-3 opacity-60" />
          <span>{isPhotoItem ? "Preview..." : "Filmstrip..."}</span>
        </div>
      )}
      {!isPhotoItem && hoverFrac !== null && (
        <>
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-blue-400 pointer-events-none"
            style={{ left: `${hoverFrac * 100}%` }}
          />
          {video.duration > 0 && (
            <span className="absolute bottom-0.5 right-1 bg-black/85 text-blue-200 text-[9px] font-mono px-1 rounded pointer-events-none">
              {formatDuration(video.duration * hoverFrac)}
            </span>
          )}
        </>
      )}
      <div className="absolute inset-0 bg-black/0 group-hover/strip:bg-black/20 flex items-center justify-center transition-colors pointer-events-none">
        <Play className="w-3.5 h-3.5 text-white opacity-0 group-hover/strip:opacity-90 drop-shadow" />
      </div>
    </div>
  );
};

// ============================================================================
// Main WorldMapView
// ============================================================================
const REMOTE_BUTTON =
  "inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer transition-colors";

const MapPlayerWaiting: React.FC = () => (
  <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 bg-black text-center p-6">
    <Play className="w-7 h-7 text-teal-400" />
    <div className="text-sm font-semibold text-white">Map Player</div>
    <p className="text-xs text-zinc-400 max-w-sm">
      Click a thumbnail or pin on the map and choose Play. It plays here.
    </p>
  </div>
);

const WorldMapView: React.FC<WorldMapViewProps> = ({
  videos,
  albums = [],
  albumVideosCache,
  calculatedGpsSettings,
  focusedVideoId,
  focusedVideo,
  focusedCoords,
  focusedZoom,
  focusRequestId = 0,
  pickGpsRequest = null,
  focusedMapFilter = null,
  onOpenInPlayer,
  onOpenInAlbum,
  onOpenFilteredAsAlbum,
  onSaveMapStitchAlbum,
  onOpenCalculatedGpsSettings,
  activeAlbumName,
  isMapViewActive = true,
  mapPlayerHostProps,
  authorizedDrives = [],
  onAuthorizeDrive,
  onUndockMap,
  onUndockMapPlayer,
  mapPopup = null,
  mapPlayerPopup = null,
  onRedockMap,
  onRedockMapPlayer,
  onShowMapPlayer,
  isMainPlayerVisible = false,
  onOpenMainPlayerWindow,
  onPlayGroupInMain,
}) => {
  const isMapUndocked = Boolean(mapPopup);
  const isMapPlayerUndocked = Boolean(mapPlayerPopup);
  const mapPopupRef = useRef(mapPopup);
  mapPopupRef.current = mapPopup;
  const mapWindowFullscreen = usePanelFullscreen(mapPopup);
  const playerWindowFullscreen = usePanelFullscreen(mapPlayerPopup);
  const [isMapWindowFullscreen, setMapWindowFullscreen] = mapWindowFullscreen;
  const setMapWindowFullscreenRef = useRef(setMapWindowFullscreen);
  setMapWindowFullscreenRef.current = setMapWindowFullscreen;
  const [detailsTick, setDetailsTick] = useState(0);
  const [gpsTick, setGpsTick] = useState(0);
  const [citiesVersion, setCitiesVersion] = useState(0);
  const [locationPickerSession, setLocationPickerSession] = useState<{
    targets: VideoFile[];
    clusterTargets: VideoFile[];
    applyToCluster: boolean;
    coords: GpsCoordinates;
    altInput: string;
  } | null>(null);
  const lastHandledPickSeqRef = useRef<number>(0);

  // Embedded Map Player state + Config Sync state
  const [mapPlayerSession, setMapPlayerSession] = useState<MapPlayerSessionState | null>(null);
  const [mapPlayerSyncConfig, setMapPlayerSyncConfig] = useState<boolean>(() =>
    loadMapPlayerSyncConfigEnabled(),
  );
  const [mapPlayerSyncEpoch, setMapPlayerSyncEpoch] = useState(0);
  const [isSaveStitchModalOpen, setIsSaveStitchModalOpen] = useState(false);
  const [saveStitchWindow, setSaveStitchWindow] = useState<Window>(window);
  const [saveStitchAlbumName, setSaveStitchAlbumName] = useState("");
  const [saveStitchError, setSaveStitchError] = useState<string | null>(null);
  const saveStitchInputRef = useRef<HTMLInputElement | null>(null);

  // Filters (initialized from saved session so leaving & returning restores exact Map state)
  const [sourceFilter, setSourceFilter] = useState<"all" | "real" | "calculated">(
    () => savedMapSession.sourceFilter,
  );
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "photo">(
    () => savedMapSession.mediaFilter,
  );
  const [searchQuery, setSearchQuery] = useState(() => savedMapSession.searchQuery);
  const [cityQuery, setCityQuery] = useState(() => savedMapSession.cityQuery);
  const [filterToViewport, setFilterToViewport] = useState(
    () => savedMapSession.filterToViewport,
  );
  const [currentBounds, setCurrentBounds] = useState<OfflineMapBounds | null>(null);

  // Album Filter (null = ALL albums shown by default)
  const [selectedAlbumIds, setSelectedAlbumIds] = useState<Set<string> | null>(() =>
    savedMapSession.selectedAlbumIds ? new Set(savedMapSession.selectedAlbumIds) : null,
  );
  const [albumsDrawerOpen, setAlbumsDrawerOpen] = useState(
    () => savedMapSession.albumsDrawerOpen,
  );

  // Search Help & Age Search
  const [showSearchHelp, setShowSearchHelp] = useState(false);
  const [showAgeSearch, setShowAgeSearch] = useState(false);
  const [ageSearchConfig, setAgeSearchConfig] = useState<AgeSearchConfig>(() =>
    getAgeSearchConfig(),
  );
  const ageSubjects = useMemo(() => {
    void showAgeSearch;
    return getStoredAgeClockSubjects();
  }, [showAgeSearch]);

  // Advanced Map Filter & Graphical Map Folder Picker
  const [advancedFilter, setAdvancedFilter] = useState<MapAdvancedFilterState>(() =>
    loadMapAdvancedFilter(),
  );
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [mapFolderPickerState, setMapFolderPickerState] = useState<{
    isOpen: boolean;
    initialViewMode: "graphical" | "text";
    initialSelectedPaths: string[];
    initialFocusPath: string | null;
    sourceAlbum: Album;
  } | null>(null);

  const updateAdvancedFilter = useCallback((next: MapAdvancedFilterState) => {
    setAdvancedFilter(next);
    saveMapAdvancedFilter(next);
  }, []);

  const compiledAdvFilter = useMemo(
    () => compileMapAdvancedFilter(advancedFilter),
    [advancedFilter],
  );
  const activeAdvRuleCount = useMemo(
    () => countActiveMapAdvancedFilterRules(advancedFilter),
    [advancedFilter],
  );
  const activeAdvSummaryChips = useMemo(
    () => describeActiveMapAdvancedFilter(advancedFilter),
    [advancedFilter],
  );
  const isAdvFilterActive = activeAdvRuleCount > 0;

  // Left Panel Resize (Update 4)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const raw = parseInt(safeLocalStorage.getItem(MAP_SIDEBAR_WIDTH_KEY) || "", 10);
    if (Number.isFinite(raw)) return Math.max(280, Math.min(920, raw));
    return 340;
  });
  const sidebarResizeRef = useRef<{ startX: number; initW: number } | null>(null);

  // City Filter (Update 7)
  const [selectedCityNames, setSelectedCityNames] = useState<Set<string> | null>(() =>
    savedMapSession.selectedCityNames ? new Set(savedMapSession.selectedCityNames) : null,
  );
  const [citiesModalOpen, setCitiesModalOpen] = useState(false);

  // Map Navigation: Box Zoom & Editable Polygon Filter (Update 3)
  const [interactionMode, setInteractionMode] = useState<OfflineMapInteractionMode>(
    () => savedMapSession.interactionMode,
  );
  const [polygonPts, setPolygonPts] = useState<GpsCoordinates[]>(() => savedMapSession.polygonPts);
  const [isPolygonClosed, setIsPolygonClosed] = useState(() => savedMapSession.isPolygonClosed);

  // Left List View Options: Filmstrip & List/Thumbnail toggle
  const [showFilmstrip, setShowFilmstrip] = useState<boolean>(() => {
    return safeLocalStorage.getItem(MAP_SHOW_FILMSTRIP_KEY) === "true";
  });
  const [listViewMode, setListViewMode] = useState<"list" | "thumbnail">(() => {
    return safeLocalStorage.getItem(MAP_LIST_VIEW_MODE_KEY) === "thumbnail"
      ? "thumbnail"
      : "list";
  });
  const [listDisplayLimit, setListDisplayLimit] = useState<number>(
    () => savedMapSession.listDisplayLimit || DEFAULT_MAP_LIST_LIMIT,
  );
  const [rescanTick, setRescanTick] = useState(0);

  // Map appearance & UI state
  const [mapTheme, setMapTheme] = useState<OfflineMapTheme>(loadSavedTheme);
  const [layerOptions, setLayerOptions] = useState<OfflineMapLayerOptions>(loadSavedLayers);
  const [sidebarOpen, setSidebarOpen] = useState(() => savedMapSession.sidebarOpen);
  const [spotlight, setSpotlight] = useState<MapSpotlight | null>(null);
  const [selectedClusterKey, setSelectedClusterKey] = useState<string | null>(
    () => savedMapSession.selectedClusterKey,
  );
  const [clusterItemIndex, setClusterItemIndex] = useState(
    () => savedMapSession.clusterItemIndex,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<OfflineMapCameraTarget | null>(null);
  const [fitTarget, setFitTarget] = useState<OfflineMapFitTarget | null>(null);
  const [cityCount, setCityCount] = useState(0);
  const [popupTarget, setPopupTarget] = useState<{
    point: PlottedMediaPoint;
    offsetSec: number;
  } | null>(null);
  const [showCastModal, setShowCastModal] = useState(false);
  const [activeCastDevice, setActiveCastDevice] = useState<CastDeviceInfo | null>(
    () => getSharedCastSession().activeDevice as CastDeviceInfo | null,
  );

  useEffect(() => {
    const syncCastSession = () => {
      setActiveCastDevice(getSharedCastSession().activeDevice as CastDeviceInfo | null);
    };
    window.addEventListener(CAST_SESSION_EVENT, syncCastSession);
    return () => window.removeEventListener(CAST_SESSION_EVENT, syncCastSession);
  }, []);

  const handleOpenCastModal = useCallback(() => {
    if (isTauriDesktop()) {
      setShowCastModal(true);
    } else {
      showAppToast({
        message: "Direct Chromecast and full app casting are available in the StitchDVR Windows desktop app.",
        variant: "info",
        durationMs: 3800,
      });
    }
  }, []);

  // v1.1.4: Pin Display Mode (Pins vs Thumbnails), Animate Shuffling, 3D Globe, Hover Preview, Full Screen & Screensaver
  const [pinDisplayMode, setPinDisplayMode] = useState<"pins" | "thumbnails">(() => {
    return safeLocalStorage.getItem(MAP_PIN_MODE_KEY) === "thumbnails" ? "thumbnails" : "pins";
  });
  const [animateThumbnails, setAnimateThumbnails] = useState<boolean>(() => {
    return safeLocalStorage.getItem(MAP_ANIMATE_THUMBS_KEY) === "true";
  });
  const [rotateThumbnails, setRotateThumbnails] = useState<boolean>(() => {
    return safeLocalStorage.getItem(MAP_ROTATE_THUMBS_KEY) === "true";
  });
  const expandSettings = useMapExpandSettings();
  const cycleSettings = useMapCycleThumbnailsSettings();
  const effectiveRotateThumbnails =
    rotateThumbnails || (animateThumbnails && cycleSettings.rotateUnderlyingThumbs);
  const expandOnHover = expandSettings.groupExpandEnabled;
  const [expandPopoverOpen, setExpandPopoverOpen] = useState(false);
  const [animatePopoverOpen, setAnimatePopoverOpen] = useState(false);
  const rotateThumbnailsRef = useRef(effectiveRotateThumbnails);
  rotateThumbnailsRef.current = effectiveRotateThumbnails;
  const rotateTickRef = useRef(0);
  const shownClusterVideoIdRef = useRef<Map<string, string>>(new Map());
  const visibleThumbsGetterRef = useRef<(() => VisibleMapThumbSnapshot | null) | null>(null);
  const [is3DGlobe, setIs3DGlobe] = useState<boolean>(() => {
    return safeLocalStorage.getItem(MAP_3D_GLOBE_KEY) === "true";
  });
  const [thumbTick, setThumbTick] = useState(0);
  const [hoverInfo, setHoverInfo] = useState<OfflineMapHoverPayload | null>(null);
  const [hoverPickIdx, setHoverPickIdx] = useState(0);
  const [hoverThumbUrl, setHoverThumbUrl] = useState<string | null>(null);
  const [fanoutState, setFanoutState] = useState<MapFanoutState | null>(null);
  const [expandingIndicator, setExpandingIndicator] = useState<ExpandingIndicatorState | null>(null);
  const activeFanoutKeyRef = useRef<string | null>(null);
  activeFanoutKeyRef.current = fanoutState?.clusterKey ?? null;
  const suppressedFanoutKeyRef = useRef<string | null>(null);
  const animateTourIdxRef = useRef(0);
  const [advancedInfoTarget, setAdvancedInfoTarget] = useState<{
    point: PlottedMediaPoint;
    thumbUrl: string | null;
  } | null>(null);
  const [selectedDetailsTick, setSelectedDetailsTick] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [screensaverActive, setScreensaverActive] = useState(false);
  const [screensaverPaused, setScreensaverPaused] = useState(false);
  const [screensaverMuted, setScreensaverMuted] = useState(true);
  const [screensaverPace, setScreensaverPace] = useState<ScreensaverPace>(() => {
    const migratedKey = "stitch_dvr_map_discovery_default_v116";
    if (!safeLocalStorage.getItem(migratedKey)) {
      safeLocalStorage.setItem(migratedKey, "1");
      safeLocalStorage.setItem(MAP_SCREENSAVER_PACE_KEY, "discovery");
      return "discovery";
    }
    const raw = safeLocalStorage.getItem(MAP_SCREENSAVER_PACE_KEY);
    if (raw === "slow" || raw === "medium" || raw === "brisk" || raw === "discovery") return raw;
    return "discovery";
  });
  const [screensaverNav, setScreensaverNav] = useState<{ seq: number; dir: 1 | -1; backSec: number }>({
    seq: 0,
    dir: 1,
    backSec: 0,
  });
  const showNextMemory = () => setScreensaverNav((n) => ({ seq: n.seq + 1, dir: 1, backSec: 0 }));
  /** Memory Show: back one memory, or back by a number of seconds. */
  const showGoBack = (backSec: number) => setScreensaverNav((n) => ({ seq: n.seq + 1, dir: -1, backSec }));
  const [screensaverCounter, setScreensaverCounter] = useState<{ index: number; total: number; cycle: number }>({
    index: 0,
    total: 0,
    cycle: 1,
  });
  const [screensaverArc, setScreensaverArc] = useState<{
    from: GpsCoordinates | null;
    to: GpsCoordinates | null;
    isFlight?: boolean;
    durationMs?: number;
  }>({ from: null, to: null, isFlight: false, durationMs: 2600 });
  const [screensaverPulseCoords, setScreensaverPulseCoords] = useState<GpsCoordinates | null>(null);
  const pulseScreenPosRef = useRef<{ x: number; y: number } | null>(null);
  const [fsHudVisible, setFsHudVisible] = useState(true);
  const [screensaverHoverPaused, setScreensaverHoverPaused] = useState(false);
  const [screensaverControlHover, setScreensaverControlHover] = useState(false);
  const [detectedHomeBase, setDetectedHomeBase] = useState<DetectedHomeBase | null>(null);
  const [exploreStatus, setExploreStatus] = useState<ExploreModeStatus | null>(null);
  const [screensaverHistory, setScreensaverHistory] = useState<MemoryShowHistoryEntry[]>([]);
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [useViewportForShow, setUseViewportForShow] = useState(false);
  const historyUidRef = useRef(0);
  const mapRootRef = useRef<HTMLDivElement | null>(null);
  const mapViewportRef = useRef<HTMLDivElement | null>(null);
  const fsHudTimerRef = useRef<number | null>(null);
  const hoverPauseTimerRef = useRef<number | null>(null);
  const screensaverControlHoverRef = useRef(false);
  screensaverControlHoverRef.current = screensaverControlHover;
  const fsHudVisibleRef = useRef(true);
  fsHudVisibleRef.current = fsHudVisible;
  const fsMouseSettingsRef = useRef<FullscreenMouseBufferSettings>(
    getFullscreenMouseBufferSettings(),
  );
  const fsMouseTrackerRef = useRef<FullscreenMouseBufferTracker>(
    new FullscreenMouseBufferTracker(),
  );
  const { openModalForTarget, openContextMenu, isContextMenuBusy } = useContextMenu();
  const handleOpenInAlbumRef = useRef<(album: Album, video: VideoFile, offsetSec?: number) => void>(() => {});

  useEffect(() => {
    const syncFsMouse = () => {
      fsMouseSettingsRef.current = getFullscreenMouseBufferSettings();
    };
    window.addEventListener(FS_MOUSE_SETTINGS_EVENT, syncFsMouse);
    return () => window.removeEventListener(FS_MOUSE_SETTINGS_EVENT, syncFsMouse);
  }, []);

  // Keep savedMapSession synchronized continuously for instant tab restore
  useEffect(() => {
    savedMapSession.sourceFilter = sourceFilter;
    savedMapSession.mediaFilter = mediaFilter;
    savedMapSession.searchQuery = searchQuery;
    savedMapSession.cityQuery = cityQuery;
    savedMapSession.filterToViewport = filterToViewport;
    savedMapSession.selectedAlbumIds = selectedAlbumIds ? Array.from(selectedAlbumIds) : null;
    savedMapSession.albumsDrawerOpen = albumsDrawerOpen;
    savedMapSession.sidebarOpen = sidebarOpen;
    savedMapSession.selectedClusterKey = selectedClusterKey;
    savedMapSession.clusterItemIndex = clusterItemIndex;
    savedMapSession.listDisplayLimit = listDisplayLimit;
    savedMapSession.selectedCityNames = selectedCityNames ? Array.from(selectedCityNames) : null;
    savedMapSession.interactionMode = interactionMode;
    savedMapSession.polygonPts = polygonPts;
    savedMapSession.isPolygonClosed = isPolygonClosed;
  }, [
    sourceFilter,
    mediaFilter,
    searchQuery,
    cityQuery,
    filterToViewport,
    selectedAlbumIds,
    albumsDrawerOpen,
    sidebarOpen,
    selectedClusterKey,
    clusterItemIndex,
    listDisplayLimit,
    selectedCityNames,
    interactionMode,
    polygonPts,
    isPolygonClosed,
  ]);

  // All albums media hydrated from RAM cache + permanent IndexedDB album cache (persisted across view switches)
  const hydratedCacheRef = useRef<Record<string, VideoFile[]>>(mapSessionDataCache.hydratedCache);
  const cameraSeqRef = useRef(0);
  const fitSeqRef = useRef(0);
  const albumsRef = useRef(albums);
  albumsRef.current = albums;
  const cacheRef = useRef(albumVideosCache);
  cacheRef.current = albumVideosCache;
  const videosRef = useRef(videos);
  videosRef.current = videos;
  const calcSettingsRef = useRef(calculatedGpsSettings);
  calcSettingsRef.current = calculatedGpsSettings;
  const { displayVersion: appDisplayVersion } = useAppVersion();

  const localAlbums = useMemo(
    () => albums.filter((a) => !isYouTubeAlbum(a)),
    [albums],
  );

  // Persist view prefs
  useEffect(() => {
    safeLocalStorage.setItem(THEME_STORAGE_KEY, mapTheme);
  }, [mapTheme]);
  useEffect(() => {
    safeLocalStorage.setItem(LAYERS_STORAGE_KEY, JSON.stringify(layerOptions));
  }, [layerOptions]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_SHOW_FILMSTRIP_KEY, String(showFilmstrip));
  }, [showFilmstrip]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_LIST_VIEW_MODE_KEY, listViewMode);
  }, [listViewMode]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_SIDEBAR_WIDTH_KEY, String(Math.round(sidebarWidth)));
  }, [sidebarWidth]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_PIN_MODE_KEY, pinDisplayMode);
  }, [pinDisplayMode]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_ANIMATE_THUMBS_KEY, String(animateThumbnails));
  }, [animateThumbnails]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_ROTATE_THUMBS_KEY, String(rotateThumbnails));
  }, [rotateThumbnails]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_3D_GLOBE_KEY, String(is3DGlobe));
  }, [is3DGlobe]);
  useEffect(() => {
    safeLocalStorage.setItem(MAP_SCREENSAVER_PACE_KEY, screensaverPace);
  }, [screensaverPace]);

  // Rotate button: slowly rotates all visible map thumbnails (not expanded view) every 1500ms
  useEffect(() => {
    if (!effectiveRotateThumbnails || pinDisplayMode !== "thumbnails") return;
    const id = window.setInterval(() => {
      rotateTickRef.current = (rotateTickRef.current + 1) % 100000;
      setThumbTick((t) => (t + 1) % 100000);
    }, 1500);
    return () => window.clearInterval(id);
  }, [effectiveRotateThumbnails, pinDisplayMode]);

  // Exits Full Screen ONLY; Memory Show continues playing smoothly in non-fullscreen view
  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
    if (mapPopupRef.current) {
      void setMapWindowFullscreenRef.current(false);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  // The map's own window can also leave full screen by itself.
  const wasMapWindowFullscreenRef = useRef(false);
  useEffect(() => {
    if (wasMapWindowFullscreenRef.current && !isMapWindowFullscreen) setIsFullscreen(false);
    wasMapWindowFullscreenRef.current = isMapWindowFullscreen;
  }, [isMapWindowFullscreen]);
  useEffect(() => setIsFullscreen(false), [mapPopup]);

  // Sync browser Fullscreen exit (e.g. Esc key) cleanly with state
  useEffect(() => {
    const onFsChange = () => {
      if (!mapPopupRef.current && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (eventWindow(e) !== (mapPopupRef.current?.win ?? window)) return;
      if (e.key === "Escape") {
        if (historyExpanded) {
          setHistoryExpanded(false);
          return;
        }
        if (historyPanelOpen) {
          setHistoryPanelOpen(false);
          return;
        }
        if (isFullscreen) {
          // Exit Full Screen while KEEPING Memory Show running!
          exitFullscreen();
        }
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen, historyExpanded, historyPanelOpen]);

  const enterFullscreen = useCallback((startScreensaver: boolean, filteredOnly: boolean = false) => {
    setIsFullscreen(true);
    setFsHudVisible(true);
    if (startScreensaver) {
      setUseViewportForShow(filteredOnly);
      setScreensaverPaused(false);
      setScreensaverActive(true);
      setSelectedClusterKey(null);
      setHoverInfo(null);
    }
    if (mapPopupRef.current) {
      void setMapWindowFullscreenRef.current(true);
      return;
    }
    const el = mapRootRef.current;
    if (el && el.requestFullscreen && !document.fullscreenElement) {
      void el.requestFullscreen().catch(() => {
        // Fallback CSS fixed full-viewport mode still works inside iframes / Tauri WebView
      });
    }
  }, []);

  const stopScreensaver = useCallback(() => {
    setScreensaverActive(false);
    setScreensaverPaused(false);
    setScreensaverHoverPaused(false);
    setScreensaverControlHover(false);
    setExploreStatus(null);
    setScreensaverArc({ from: null, to: null, isFlight: false, durationMs: 2600 });
    setScreensaverPulseCoords(null);
    pulseScreenPosRef.current = null;
    setHistoryPanelOpen(false);
    setHistoryExpanded(false);
    if (hoverPauseTimerRef.current !== null) {
      window.clearTimeout(hoverPauseTimerRef.current);
      hoverPauseTimerRef.current = null;
    }
  }, []);

  const scheduleFsHudHide = useCallback(() => {
    const hideDelayMs = Math.max(250, fsMouseSettingsRef.current.hideDurationMs);
    if (fsHudTimerRef.current !== null) window.clearTimeout(fsHudTimerRef.current);
    fsHudTimerRef.current = window.setTimeout(() => {
      if (!screensaverControlHoverRef.current) {
        setFsHudVisible(false);
        fsMouseTrackerRef.current.reset();
      }
    }, hideDelayMs);
    if (hoverPauseTimerRef.current !== null) window.clearTimeout(hoverPauseTimerRef.current);
    hoverPauseTimerRef.current = window.setTimeout(() => {
      if (!screensaverControlHoverRef.current) {
        setScreensaverHoverPaused(false);
      }
    }, hideDelayMs);
  }, []);

  const bumpFsHud = useCallback(
    (e?: React.MouseEvent<HTMLDivElement>) => {
      // Auto-pause on mouse move and buffered HUD hiding apply strictly in full screen mode
      if (!isFullscreen) {
        return;
      }
      if (e && typeof e.clientX === "number" && typeof e.clientY === "number") {
        const action = fsMouseTrackerRef.current.onPointerMove(
          e.clientX,
          e.clientY,
          fsHudVisibleRef.current,
          fsMouseSettingsRef.current,
        );
        if (action === "ignore") {
          return;
        }
      }
      setFsHudVisible(true);
      setScreensaverHoverPaused(true);
      scheduleFsHudHide();
    },
    [isFullscreen, scheduleFsHudHide],
  );

  useEffect(() => {
    fsMouseTrackerRef.current.reset();
    if (!isFullscreen) {
      setFsHudVisible(true);
      setScreensaverHoverPaused(false);
      if (fsHudTimerRef.current !== null) {
        window.clearTimeout(fsHudTimerRef.current);
        fsHudTimerRef.current = null;
      }
      if (hoverPauseTimerRef.current !== null) {
        window.clearTimeout(hoverPauseTimerRef.current);
        hoverPauseTimerRef.current = null;
      }
      return;
    }
    setFsHudVisible(true);
    scheduleFsHudHide();
    return () => {
      if (fsHudTimerRef.current !== null) window.clearTimeout(fsHudTimerRef.current);
      if (hoverPauseTimerRef.current !== null) window.clearTimeout(hoverPauseTimerRef.current);
    };
  }, [isFullscreen, scheduleFsHudHide]);

  useEffect(() => {
    if (!screensaverActive || !isFullscreen || screensaverControlHover) return;
    const hideDelayMs = Math.max(250, fsMouseSettingsRef.current.hideDurationMs);
    if (hoverPauseTimerRef.current !== null) window.clearTimeout(hoverPauseTimerRef.current);
    hoverPauseTimerRef.current = window.setTimeout(() => {
      if (!screensaverControlHoverRef.current) {
        setScreensaverHoverPaused(false);
      }
    }, hideDelayMs);
    return () => {
      if (hoverPauseTimerRef.current !== null) window.clearTimeout(hoverPauseTimerRef.current);
    };
  }, [screensaverActive, isFullscreen, screensaverControlHover]);

  const handleStartSidebarResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      sidebarResizeRef.current = { startX: e.clientX, initW: sidebarWidth };
      const onMove = (ev: PointerEvent) => {
        const st = sidebarResizeRef.current;
        if (!st) return;
        const maxW = Math.min(920, Math.round(eventWindow(ev).innerWidth * 0.68));
        setSidebarWidth(Math.max(280, Math.min(maxW, st.initW + (ev.clientX - st.startX))));
      };
      const onUp = () => {
        sidebarResizeRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [sidebarWidth],
  );

  // Listen to GPS & details updates (throttled >= 2000ms so background scans never stall UI)
  useEffect(() => {
    let lastDetailsAt = 0;
    let lastGpsAt = 0;
    let detailsTimer: number | null = null;
    let gpsTimer: number | null = null;

    const triggerDetails = () => {
      detailsTimer = null;
      if (isViewTransitionBusy() || isMapWorkBusy()) {
        detailsTimer = window.setTimeout(triggerDetails, 600);
        return;
      }
      lastDetailsAt = Date.now();
      setDetailsTick((t) => t + 1);
    };

    const triggerGps = () => {
      gpsTimer = null;
      if (isViewTransitionBusy() || isMapWorkBusy()) {
        gpsTimer = window.setTimeout(triggerGps, 600);
        return;
      }
      lastGpsAt = Date.now();
      setGpsTick((t) => t + 1);
    };

    const onDetails = () => {
      const wait = Math.max(0, 2000 - (Date.now() - lastDetailsAt));
      if (detailsTimer !== null) return;
      detailsTimer = window.setTimeout(triggerDetails, wait);
    };
    const onGps = () => {
      const wait = Math.max(0, 2000 - (Date.now() - lastGpsAt));
      if (gpsTimer !== null) return;
      gpsTimer = window.setTimeout(triggerGps, wait);
    };

    const onRescanFilesAdded = () => {
      setRescanTick((t) => t + 1);
    };

    const onManualOverridesOrRerun = () => {
      mapSessionDataCache.rescanRev += 1;
      setManualBuildSeq((s) => s + 1);
    };

    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
    window.addEventListener(ALBUM_GPS_PROGRESS_EVENT, onGps);
    window.addEventListener(MAP_ALBUM_FILES_ADDED_EVENT, onRescanFilesAdded);
    window.addEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, onManualOverridesOrRerun);
    window.addEventListener(RERUN_GPS_INFERENCE_EVENT, onManualOverridesOrRerun);
    return () => {
      if (detailsTimer !== null) window.clearTimeout(detailsTimer);
      if (gpsTimer !== null) window.clearTimeout(gpsTimer);
      window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
      window.removeEventListener(ALBUM_GPS_PROGRESS_EVENT, onGps);
      window.removeEventListener(MAP_ALBUM_FILES_ADDED_EVENT, onRescanFilesAdded);
      window.removeEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, onManualOverridesOrRerun);
      window.removeEventListener(RERUN_GPS_INFERENCE_EVENT, onManualOverridesOrRerun);
    };
  }, []);

  // Ensure offline city database is loaded
  useEffect(() => {
    let active = true;
    ensureOfflineCitiesLoaded().then((list) => {
      if (active && list.length > 0) {
        setCityCount(list.length);
        setCitiesVersion((v) => v + 1);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleBundleStatus = useCallback((bundle: OfflineMapBundle) => {
    if (bundle.cities.length > 0) {
      setCityCount((prev) => {
        if (prev !== bundle.cities.length) {
          setCitiesVersion((v) => v + 1);
          return bundle.cities.length;
        }
        return prev;
      });
    }
  }, []);

  // Precompile album directory matchers once per localAlbums list (O(depth) lookups instead of O(N*M))
  const albumMatchers = useMemo(() => {
    const map = new Map<string, CompiledAlbumMatcher>();
    for (let i = 0; i < localAlbums.length; i++) {
      const alb = localAlbums[i];
      map.set(alb.id, compileAlbumEntryMatcher(alb.directories || []));
    }
    return map;
  }, [localAlbums]);

  // Cache matching albums per PlottedMediaPoint so card/row renders are O(1)
  const matchingAlbumsCache = useMemo(
    () => new WeakMap<PlottedMediaPoint, Album[]>(),
    [localAlbums],
  );

  // Helper: map any video to all matching albums
  const resolveMatchingAlbums = useCallback(
    (pt: PlottedMediaPoint): Album[] => {
      if (localAlbums.length === 0) return [];
      const cached = matchingAlbumsCache.get(pt);
      if (cached) return cached;
      const byId = new Set<string>(pt.albumIds);
      for (const alb of localAlbums) {
        if (byId.has(alb.id)) continue;
        const matcher = albumMatchers.get(alb.id);
        if (matcher && doesVideoMatchCompiledEntries(pt.video, matcher)) {
          byId.add(alb.id);
        }
      }
      const res = localAlbums.filter((a) => byId.has(a.id));
      matchingAlbumsCache.set(pt, res);
      return res;
    },
    [localAlbums, albumMatchers, matchingAlbumsCache],
  );

  const [builtData, setBuiltData] = useState<BuiltMapDataset>(
    () => mapSessionDataCache.builtData || EMPTY_BUILT_MAP_DATASET,
  );

  const [manualBuildSeq, setManualBuildSeq] = useState(
    () => mapSessionDataCache.lastManualBuildSeq,
  );
  const [mapBuildProgress, setMapBuildProgress] = useState<MapBuildProgressState>({
    isOpen: false,
    isMinimized: false,
    stageIndex: 0,
    stageLabel: "Preparing map...",
    percent: 0,
    processed: 0,
    total: 0,
    realFound: 0,
    calcFound: 0,
    albumsLoaded: 0,
    albumsTotal: 0,
    startedAt: Date.now(),
  });
  const [isMapBuilding, setIsMapBuilding] = useState<boolean>(() => {
    const hasSources = albums.some((a) => !isYouTubeAlbum(a)) || videos.length > 0;
    if (!hasSources) return false;
    const initSig = getMapBuildSignature(
      albums.filter((a) => !isYouTubeAlbum(a)).map((a) => a.id),
      videos.length,
      calculatedGpsSettings,
    );
    const cacheValid =
      mapSessionDataCache.hasBuiltOnce &&
      mapSessionDataCache.builtData !== null &&
      mapSessionDataCache.lastBuildSig === initSig &&
      mapSessionDataCache.rescanRev === mapSessionDataCache.lastHandledRescanRev;
    return !cacheValid;
  });
  const buildRunIdRef = useRef(0);
  const mapDatasetVersionRef = useRef(mapSessionDataCache.datasetVersion);
  const hasBuiltOnceRef = useRef(mapSessionDataCache.hasBuiltOnce);
  const bgScannerStartedRef = useRef(mapSessionDataCache.bgScannerStarted);

  // Cooperative asynchronous chunked Map Data Builder (cached across view switches for the full session).
  // ONLY rebuilds on: initial build, album added, album removed, album re-scan finding new files, or manual Retry.
  useEffect(() => {
    const activeVideos = videosRef.current;
    const buildSig = getMapBuildSignature(
      localAlbums.map((a) => a.id),
      activeVideos.length,
      calculatedGpsSettings,
    );
    const hasRescanNewFiles =
      mapSessionDataCache.rescanRev !== mapSessionDataCache.lastHandledRescanRev;
    const isManualRetry = manualBuildSeq !== mapSessionDataCache.lastManualBuildSeq;

    const cacheEmptyTrap =
      localAlbums.length > 0 &&
      mapSessionDataCache.builtData !== null &&
      mapSessionDataCache.builtData.poolCount === 0 &&
      (mapSessionDataCache.builtData.gpsScan.total > 0 ||
        mapSessionDataCache.builtData.gpsScan.checked > 0 ||
        activeVideos.length > 0);

    // Fast path: keep cached map data in memory until program quit unless an approved trigger occurred
    if (
      mapSessionDataCache.hasBuiltOnce &&
      mapSessionDataCache.builtData !== null &&
      !cacheEmptyTrap &&
      buildSig === mapSessionDataCache.lastBuildSig &&
      !hasRescanNewFiles &&
      !isManualRetry
    ) {
      hasBuiltOnceRef.current = true;
      setBuiltData((prev) =>
        prev === mapSessionDataCache.builtData ? prev : mapSessionDataCache.builtData!,
      );
      setIsMapBuilding(false);
      return;
    }

    const runId = buildRunIdRef.current + 1;
    buildRunIdRef.current = runId;
    let cancelled = false;
    const isAborted = () => cancelled || runId !== buildRunIdRef.current;

    // Evict hydrated cache entries for removed albums or albums with newly rescanned files
    const currentAlbumIdSet = new Set(localAlbums.map((a) => a.id));
    for (const cachedAlbId of Object.keys(mapSessionDataCache.hydratedCache)) {
      if (!currentAlbumIdSet.has(cachedAlbId)) {
        delete mapSessionDataCache.hydratedCache[cachedAlbId];
      }
    }
    if (mapSessionDataCache.dirtyAlbumIds.size > 0) {
      mapSessionDataCache.dirtyAlbumIds.forEach((dirtyId) => {
        delete mapSessionDataCache.hydratedCache[dirtyId];
      });
      mapSessionDataCache.dirtyAlbumIds.clear();
    }

    mapSessionDataCache.lastBuildSig = buildSig;
    mapSessionDataCache.lastHandledRescanRev = mapSessionDataCache.rescanRev;
    mapSessionDataCache.lastManualBuildSeq = manualBuildSeq;

    const estTotalItems =
      localAlbums.reduce(
        (sum, alb) =>
          sum + Math.max(alb.scanStats?.totalFiles ?? 0, cacheRef.current?.[alb.id]?.length ?? 0),
        0,
      ) + (localAlbums.length === 0 ? activeVideos.length : 0);
    const shouldShowOverlay = localAlbums.length > 0 || estTotalItems >= 300;
    const calcSettings = calcSettingsRef.current;

    const buildStartedAt = Date.now();
    setIsMapBuilding(true);
    setMapWorkBusy(true, 30000);

    if (shouldShowOverlay) {
      setMapBuildProgress({
        isOpen: true,
        isMinimized: false,
        stageIndex: 0,
        stageLabel: hasRescanNewFiles
          ? "Adding newly scanned files to map..."
          : "Hydrating album GPS indexes...",
        percent: 2,
        processed: 0,
        total: estTotalItems,
        realFound: 0,
        calcFound: 0,
        albumsLoaded: 0,
        albumsTotal: localAlbums.length,
        detailText: "Loading media & GPS records in non-blocking background chunks",
        errorText: null,
        startedAt: buildStartedAt,
      });
    }

    const yieldFrame = (ms: number = 0) => new Promise<void>((r) => setTimeout(r, ms));
    let overlayCloseTimer: number | null = null;

    void (async () => {
      try {
        // Yield first so Map View shell & animated Map Building screen paint on frame 1
        await yieldFrame(16);
        if (isAborted()) return;

        // Wait briefly for any active view transition before heavy IDB reads
        const transWaitStart = Date.now();
        while (!isAborted() && isViewTransitionBusy() && Date.now() - transWaitStart < 350) {
          await yieldFrame(40);
        }
        if (isAborted()) return;

        // Stage 0 (0 -> 28%): Hydrate Albums from RAM/IndexedDB & Deduplicate Pool
        const pool = new MapMediaPool();

        if (localAlbums.length > 0) {
          for (let aIdx = 0; aIdx < localAlbums.length; aIdx++) {
            if (isAborted()) return;
            const alb = localAlbums[aIdx];

            await ensureAlbumGpsItemsLoaded(alb.id);
            if (isAborted()) return;

            let list = cacheRef.current?.[alb.id];
            if (!list || list.length === 0) {
              list = hydratedCacheRef.current[alb.id];
            }
            if (!list || list.length === 0) {
              const rec = await loadAlbumMediaCache(alb.id);
              if (isAborted()) return;
              if (rec && rec.entries.length > 0) {
                list = rehydrateCachedVideos(rec.entries);
                hydratedCacheRef.current[alb.id] = list;
              }
            }

            if (list && list.length > 0) {
              let sliceStart = performance.now();
              for (let i = 0; i < list.length; i++) {
                pool.add(list[i], alb.id);
                if ((i & 2047) === 2047 && performance.now() - sliceStart >= 10) {
                  if (shouldShowOverlay) {
                    const subFrac = (aIdx + (i + 1) / list.length) / Math.max(1, localAlbums.length);
                    setMapBuildProgress((prev) => ({
                      ...prev,
                      stageIndex: 0,
                      stageLabel: `Hydrating album: ${alb.name}`,
                      percent: Math.min(25, Math.round(2 + subFrac * 23)),
                      albumsLoaded: aIdx,
                      albumsTotal: localAlbums.length,
                      processed: pool.entries.length,
                    }));
                  }
                  await yieldFrame(0);
                  if (isAborted()) return;
                  sliceStart = performance.now();
                }
              }
            }

            if (shouldShowOverlay) {
              const frac = (aIdx + 1) / localAlbums.length;
              setMapBuildProgress((prev) => ({
                ...prev,
                stageIndex: 0,
                stageLabel: `Hydrated ${aIdx + 1} of ${localAlbums.length} album${localAlbums.length === 1 ? "" : "s"}`,
                percent: Math.min(26, Math.round(2 + frac * 24)),
                albumsLoaded: aIdx + 1,
                albumsTotal: localAlbums.length,
                processed: pool.entries.length,
              }));
            }
            await yieldFrame(0);
          }

          // Also include active loaded `videos` matched via O(depth) compiled album matchers
          if (activeVideos.length > 0) {
            let sliceStart = performance.now();
            for (let i = 0; i < activeVideos.length; i++) {
              const v = activeVideos[i];
              const matchingIds: string[] = [];
              for (let aIdx = 0; aIdx < localAlbums.length; aIdx++) {
                const alb = localAlbums[aIdx];
                const matcher = albumMatchers.get(alb.id);
                if (matcher && doesVideoMatchCompiledEntries(v, matcher)) {
                  matchingIds.push(alb.id);
                }
              }
              if (matchingIds.length > 0) {
                for (let k = 0; k < matchingIds.length; k++) pool.add(v, matchingIds[k]);
              } else {
                pool.add(v);
              }
              if ((i & 2047) === 2047 && performance.now() - sliceStart >= 10) {
                await yieldFrame(0);
                if (isAborted()) return;
                sliceStart = performance.now();
              }
            }
          }
        } else {
          let sliceStart = performance.now();
          for (let i = 0; i < activeVideos.length; i++) {
            pool.add(activeVideos[i]);
            if ((i & 4095) === 4095 && performance.now() - sliceStart >= 10) {
              await yieldFrame(0);
              if (isAborted()) return;
              sliceStart = performance.now();
            }
          }
        }

        if (isAborted()) return;

        // Kick off background GPS scanner once albums are hydrated
        if (!bgScannerStartedRef.current && localAlbums.length > 0) {
          bgScannerStartedRef.current = true;
          mapSessionDataCache.bgScannerStarted = true;
          startBackgroundGpsScanner(
            () => albumsRef.current,
            (alb) => {
              const ram = cacheRef.current?.[alb.id];
              if (ram && ram.length > 0) return ram;
              return hydratedCacheRef.current[alb.id] || [];
            },
          );
        }

        const poolEntries = pool.entries;
        const poolCount = poolEntries.length;
        const poolVideos = poolEntries.map((entry) => entry.video);

        // Stage 1 (28 -> 56%): Extract Real GPS & Geocode
        const realPoints: PlottedMediaPoint[] = [];
        const realMap = new Map<string, GpsCoordinates>();
        let tSlice = performance.now();
        let lastUiReport = 0;

        if (shouldShowOverlay) {
          setMapBuildProgress((prev) => ({
            ...prev,
            stageIndex: 1,
            stageLabel: "Extracting Real GPS & geocoding cities...",
            percent: 28,
            processed: 0,
            total: poolCount,
            realFound: 0,
            detailText: `Scanning ${poolCount.toLocaleString()} deduplicated media items`,
          }));
        }

        let gpsCheckedCount = 0;
      for (let i = 0; i < poolCount; i++) {
          const item = poolEntries[i];
          const v = item.video;
          const det = getCachedMediaDetails(v);
          let coords = getEffectiveGpsCoords(v, det);
          let storedLoc: string | undefined;

          if (!coords) {
            for (const albumId of item.albumIds) {
              const rec = getAlbumGpsRecord(albumId, v);
              if (rec && rec.s === "real" && typeof rec.lat === "number" && typeof rec.lng === "number") {
                coords = { lat: rec.lat, lng: rec.lng };
                storedLoc = rec.loc;
                break;
              }
            }
          }

          if (!coords) {
            const shared = getAnyCachedGpsCoordsForVideo(v);
            if (shared) {
              coords = shared.coords;
              storedLoc = shared.loc;
            }
          }

          if (coords || isCheckedForGps(item)) gpsCheckedCount += 1;
          if (coords) {
            realMap.set(v.id, coords);
            const manualOv = getManualGpsOverride(v);
            const geo = reverseGeocodeCoords(coords);
            const locationLabel =
              (manualOv?.locationName?.trim() ||
                (geo.isOcean ? geo.label : v.locationName?.trim() || storedLoc || geo.label) ||
                formatGpsForGoogleMaps(coords) ||
                "");
            realPoints.push({
              video: v,
              coords,
              isCalculated: false,
              isPhotoItem: isPhoto(v.file || v.name),
              geo,
              locationLabel,
              folderPath: getItemFolderPath(v),
              timestampMs: v.startTime > 0 ? v.startTime : v.lastModified || 0,
              albumIds: item.albumIds,
              copies: item.copies,
            });
          }

          if ((i & 2047) === 2047 && performance.now() - tSlice >= 10) {
            const nowMs = performance.now();
            if (shouldShowOverlay && nowMs - lastUiReport >= 60) {
              lastUiReport = nowMs;
              const pct = poolCount > 0 ? 28 + Math.round(((i + 1) / poolCount) * 28) : 56;
              setMapBuildProgress((prev) => ({
                ...prev,
                stageIndex: 1,
                stageLabel: "Extracting Real GPS & geocoding cities...",
                percent: Math.min(56, pct),
                processed: i + 1,
                total: poolCount,
                realFound: realPoints.length,
              }));
            }
            await yieldFrame(0);
            if (isAborted()) return;
            tSlice = performance.now();
          }
        }

        if (isAborted()) return;

        // Stage 2 (56 -> 84%): Cooperative Calculated GPS Matching & Chronological Sort
        const calcPoints: PlottedMediaPoint[] = [];
        if (calcSettings.enabled && realPoints.length > 0 && poolCount > 0) {
          if (shouldShowOverlay) {
            setMapBuildProgress((prev) => ({
              ...prev,
              stageIndex: 2,
              stageLabel: "Matching Calculated GPS locations...",
              percent: 56,
              processed: 0,
              total: poolCount,
              realFound: realPoints.length,
              calcFound: 0,
              detailText: "Inferring folder & timestamp proximity without locking the UI",
            }));
          }

          const calcLookup = await computeCalculatedGpsLookupAsync(
            poolVideos,
            calcSettings,
            (it) => realMap.get(it.id) || null,
            {
              chunkSize: 3000,
              isCancelled: isAborted,
              onProgress: (processed, total, matched) => {
                if (!shouldShowOverlay || isAborted()) return;
                const pct = total > 0 ? 56 + Math.round((processed / total) * 20) : 76;
                setMapBuildProgress((prev) => ({
                  ...prev,
                  stageIndex: 2,
                  stageLabel: "Matching Calculated GPS locations...",
                  percent: Math.min(76, pct),
                  processed,
                  total,
                  realFound: realPoints.length,
                  calcFound: matched,
                }));
              },
            },
          );
          if (isAborted()) return;

          tSlice = performance.now();
          for (let i = 0; i < poolCount; i++) {
            const item = poolEntries[i];
            const v = item.video;
            if (realMap.has(v.id)) continue;
            const match = calcLookup.get(v.id);
            if (!match) continue;
            calcPoints.push({
              video: v,
              coords: match.coords,
              isCalculated: true,
              isPhotoItem: isPhoto(v.file || v.name),
              geo: match.geo,
              locationLabel: match.locationLabel,
              folderPath: getItemFolderPath(v),
              timestampMs: v.startTime > 0 ? v.startTime : v.lastModified || 0,
              albumIds: item.albumIds,
              copies: item.copies,
              calcMatch: match,
            });
            if ((i & 4095) === 4095 && performance.now() - tSlice >= 10) {
              if (shouldShowOverlay) {
                const pct = 76 + Math.round(((i + 1) / poolCount) * 5);
                setMapBuildProgress((prev) => ({
                  ...prev,
                  stageIndex: 2,
                  stageLabel: "Assembling calculated map markers...",
                  percent: Math.min(81, pct),
                  calcFound: calcPoints.length,
                }));
              }
              await yieldFrame(0);
              if (isAborted()) return;
              tSlice = performance.now();
            }
          }
          calcLookup.clear();
        }

        // Release intermediate structures cleanly before allocating combined array & worker payload
        poolVideos.length = 0;
        poolEntries.length = 0;
        realMap.clear();

        if (isAborted()) return;

        if (shouldShowOverlay) {
          setMapBuildProgress((prev) => ({
            ...prev,
            stageIndex: 2,
            stageLabel: "Sorting chronological timeline...",
            percent: 82,
            realFound: realPoints.length,
            calcFound: calcPoints.length,
          }));
        }
        await yieldFrame(0);
        if (isAborted()) return;

        const combined = [...realPoints, ...calcPoints].sort(
          (a, b) => a.timestampMs - b.timestampMs,
        );
        realPoints.length = 0;
        calcPoints.length = 0;

        await yieldFrame(0);
        if (isAborted()) return;

        // Stage 3 (84 -> 100%): Build City Index, Point Index & Upload Worker Dataset
        if (shouldShowOverlay) {
          setMapBuildProgress((prev) => ({
            ...prev,
            stageIndex: 3,
            stageLabel: "Indexing cities & spatial map pins...",
            percent: 85,
            processed: 0,
            total: combined.length,
            detailText: "Preparing multi-zoom Web Worker clusters",
          }));
        }

        const counts = new Map<string, { label: string; count: number; isOcean: boolean }>();
        const pointIndexById = new Map<string, number>();
        const compact: WorkerMapPoint[] = new Array(combined.length);

        tSlice = performance.now();
        for (let i = 0; i < combined.length; i++) {
          const pt = combined[i];
          pointIndexById.set(pt.video.id, i);

          const key = getNormalizedCityKey(pt);
          const cur = counts.get(key);
          if (cur) cur.count += 1;
          else counts.set(key, { label: key, count: 1, isOcean: Boolean(pt.geo.isOcean) });

          compact[i] = {
            idx: i,
            lat: pt.coords.lat,
            lng: pt.coords.lng,
            isCalc: pt.isCalculated,
            isOcean: Boolean(pt.geo.isOcean),
            label: pt.video.name || "Location",
            subLabel: pt.locationLabel || "",
          };

          if ((i & 4095) === 4095 && performance.now() - tSlice >= 10) {
            if (shouldShowOverlay) {
              const pct = combined.length > 0 ? 85 + Math.round(((i + 1) / combined.length) * 11) : 96;
              setMapBuildProgress((prev) => ({
                ...prev,
                stageIndex: 3,
                stageLabel: "Indexing cities & spatial map pins...",
                percent: Math.min(96, pct),
                processed: i + 1,
                total: combined.length,
              }));
            }
            await yieldFrame(0);
            if (isAborted()) return;
            tSlice = performance.now();
          }
        }

        if (isAborted()) return;

        const cityFilterItems: FilterSelectionItem[] = Array.from(counts.values())
          .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
          .map((entry) => ({
            id: entry.label,
            label: entry.label,
            subLabel: entry.isOcean ? "Ocean / Water" : undefined,
            countText: entry.count.toLocaleString(),
            countTone: "emerald" as const,
          }));
        counts.clear();

        // Upload compact dataset to Web Worker BEFORE updating builtData state
        const nextDatasetVersion = mapDatasetVersionRef.current + 1;
        mapDatasetVersionRef.current = nextDatasetVersion;
        uploadMapDatasetToWorker(nextDatasetVersion, compact);
        compact.length = 0;

        // Compute library-wide GPS summary
        // Counts files, not album entries
        const libTotal = localAlbums.reduce(
          (sum, alb) => sum + Math.max(alb.scanStats?.totalFiles ?? 0, getAlbumGpsSummary(alb.id).total),
          0,
        );

        const realCountFinal = combined.reduce((acc, p) => (p.isCalculated ? acc : acc + 1), 0);
        const calcCountFinal = combined.length - realCountFinal;

        if (isAborted()) return;

        const nextBuiltData: BuiltMapDataset = {
          poolCount,
          allPoints: combined,
          realCount: realCountFinal,
          calcCount: calcCountFinal,
          missingCount: Math.max(0, poolCount - combined.length),
          cityFilterItems,
          pointIndexById,
          datasetVersion: nextDatasetVersion,
          gpsScan: {
            total: poolCount || libTotal,
            checked: gpsCheckedCount,
          },
        };

        hasBuiltOnceRef.current = true;
        mapSessionDataCache.hasBuiltOnce = true;
        mapSessionDataCache.datasetVersion = nextDatasetVersion;
        mapSessionDataCache.builtData = nextBuiltData;
        mapSessionDataCache.lastClusterSig = "";
        mapSessionDataCache.lastClusters = [];
        mapSessionDataCache.lastCanvasClusters = [];
        setBuiltData(nextBuiltData);
        setIsMapBuilding(false);

        if (shouldShowOverlay) {
          setMapBuildProgress((prev) => ({
            ...prev,
            stageIndex: 4,
            stageLabel: "World Map Ready",
            percent: 100,
            processed: combined.length,
            total: combined.length,
            realFound: realCountFinal,
            calcFound: calcCountFinal,
            albumsLoaded: localAlbums.length,
            albumsTotal: localAlbums.length,
            detailText: `Plotted ${combined.length.toLocaleString()} geotagged location${combined.length === 1 ? "" : "s"}`,
          }));
          overlayCloseTimer = window.setTimeout(() => {
            setMapBuildProgress((prev) => (prev.stageIndex >= 4 ? { ...prev, isOpen: false } : prev));
          }, 260);
        }
      } catch (err) {
        if (isAborted()) return;
        const message =
          err instanceof Error ? err.message : "Unexpected error while building map index.";
        // Allow retry after a failed build
        mapSessionDataCache.lastBuildSig = "";
        setIsMapBuilding(false);
        setMapWorkBusy(false);
        setMapBuildProgress((prev) => ({
          ...prev,
          isOpen: true,
          isMinimized: false,
          errorText: message,
        }));
      }
    })();

    return () => {
      cancelled = true;
      if (overlayCloseTimer !== null) window.clearTimeout(overlayCloseTimer);
      setMapWorkBusy(false);
    };
  }, [
    localAlbums,
    albumMatchers,
    rescanTick,
    manualBuildSeq,
  ]);

  const {
    poolCount: activePoolCount,
    allPoints,
    realCount: allRealCount,
    calcCount: allCalcCount,
    missingCount,
    cityFilterItems: allCityFilterItems,
    pointIndexById,
    datasetVersion: uploadedDatasetVersion,
    gpsScan,
  } = builtData;

  // Album-scoped subset computed instantaneously in memory (no rebuild when toggling album checkboxes)
  const albumScopedPoints = useMemo(() => {
    if (selectedAlbumIds === null || localAlbums.length === 0) return allPoints;
    if (selectedAlbumIds.size === 0) return [];
    return allPoints.filter((pt) => {
      for (let k = 0; k < pt.albumIds.length; k++) {
        if (selectedAlbumIds.has(pt.albumIds[k])) return true;
      }
      return false;
    });
  }, [allPoints, selectedAlbumIds, localAlbums.length]);

  const realCount = useMemo(() => {
    if (selectedAlbumIds === null || localAlbums.length === 0) return allRealCount;
    let c = 0;
    for (let i = 0; i < albumScopedPoints.length; i++) {
      if (!albumScopedPoints[i].isCalculated) c += 1;
    }
    return c;
  }, [selectedAlbumIds, localAlbums.length, allRealCount, albumScopedPoints]);

  const calcCount = useMemo(() => {
    if (selectedAlbumIds === null || localAlbums.length === 0) return allCalcCount;
    return albumScopedPoints.length - realCount;
  }, [selectedAlbumIds, localAlbums.length, allCalcCount, albumScopedPoints.length, realCount]);

  const cityFilterItems = useMemo<FilterSelectionItem[]>(() => {
    if (selectedAlbumIds === null || localAlbums.length === 0) return allCityFilterItems;
    const counts = new Map<string, { label: string; count: number; isOcean: boolean }>();
    for (let i = 0; i < albumScopedPoints.length; i++) {
      const pt = albumScopedPoints[i];
      const key = getNormalizedCityKey(pt);
      const cur = counts.get(key);
      if (cur) cur.count += 1;
      else counts.set(key, { label: key, count: 1, isOcean: Boolean(pt.geo.isOcean) });
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((entry) => ({
        id: entry.label,
        label: entry.label,
        subLabel: entry.isOcean ? "Ocean / Water" : undefined,
        countText: entry.count.toLocaleString(),
        countTone: "emerald" as const,
      }));
  }, [selectedAlbumIds, localAlbums.length, allCityFilterItems, albumScopedPoints]);

  const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

  const albumFilterItems = useMemo<FilterSelectionItem[]>(() => {
    return localAlbums.map((alb) => {
      const sum = getAlbumGpsSummary(alb.id);
      const tot = Math.max(alb.scanStats?.totalFiles ?? 0, sum.total, sum.checked);
      const chk = Math.min(sum.checked, tot);
      const pct = tot > 0 ? Math.min(100, (chk / tot) * 100) : 0;
      const done = tot > 0 && chk >= tot;
      const scanning = getActiveGpsScanAlbumId() === alb.id;
      return {
        id: alb.id,
        label: alb.name,
        countText: `${chk.toLocaleString()}/${tot.toLocaleString()}`,
        countTone: done ? "emerald" : scanning ? "cyan" : "zinc",
        progressPct: tot > 0 ? pct : undefined,
        progressTone: done ? "emerald" : scanning ? "cyan" : "amber",
      };
    });
  }, [localAlbums, gpsTick]);

  // Powerful Windows Explorer + folder + file + Age + City + Polygon search filtering
  const filteredPoints = useMemo(() => {
    const q = searchQuery.trim();
    const qLow = q.toLowerCase();
    const usePolygon = isPolygonClosed && polygonPts.length >= 3;
    return albumScopedPoints.filter((pt) => {
      if (sourceFilter === "real" && pt.isCalculated) return false;
      if (sourceFilter === "calculated" && !pt.isCalculated) return false;
      if (mediaFilter === "video" && pt.isPhotoItem) return false;
      if (mediaFilter === "photo" && !pt.isPhotoItem) return false;

      if (selectedCityNames !== null) {
        if (!selectedCityNames.has(getNormalizedCityKey(pt))) return false;
      }

      if (usePolygon && !isPointInPolygon(pt.coords, polygonPts)) {
        return false;
      }

      if (isAgeSearchActive && ageSubjects.length > 0) {
        const ageRes = evaluateAgeSearchForTimestamp(
          pt.timestampMs || pt.video.startTime,
          ageSubjects,
          ageSearchConfig,
          pt.video.duration || 0,
        );
        if (!ageRes.isMatch) return false;
      }

      if (compiledAdvFilter.active && !doesPointMatchCompiledAdvancedFilter(pt, compiledAdvFilter)) {
        return false;
      }

      if (q) {
        const searchRes = isVideoMatchingSearch(pt.video, q, {
          includeFolders: true,
          includeFiles: true,
        });
        if (!searchRes.matches) {
          // Also allow simple location/city text match when no Explorer operator prefix is used
          const hasOperator = /[:*?"()|]|(\bAND\b|\bOR\b|\bNOT\b)/i.test(q);
          if (hasOperator) return false;
          const locHay =
            `${pt.locationLabel} ${pt.folderPath} ${pt.geo.oceanName || ""} ${pt.geo.nearestCity || ""}`.toLowerCase();
          if (!locHay.includes(qLow)) return false;
        }
      }
      return true;
    });
  }, [
    albumScopedPoints,
    sourceFilter,
    mediaFilter,
    searchQuery,
    selectedCityNames,
    isPolygonClosed,
    polygonPts,
    isAgeSearchActive,
    ageSearchConfig,
    ageSubjects,
    compiledAdvFilter,
    detailsTick,
  ]);

  // Seed folder list & live filter facets (computed lazily when modal/picker is open)
  const mapFolderSeedPaths = useMemo(() => {
    if (!mapFolderPickerState?.isOpen) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = 0; i < albumScopedPoints.length; i++) {
      const pt = albumScopedPoints[i];
      const raw =
        pt.video.absolutePath ||
        (pt.video.file as any)?.__tauriPath ||
        (pt.video.file as any)?.absolutePath ||
        pt.folderPath ||
        pt.video.relativePath ||
        "";
      const folder =
        raw && /\\\s*[^\\]+\.[a-z0-9]{2,5}$/i.test(raw.replace(/\//g, "\\"))
          ? getFolderFromMediaPath(raw)
          : normalizeFolderForFilter(pt.folderPath || getFolderFromMediaPath(raw));
      if (!folder) continue;
      const key = folder.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(folder);
        if (out.length >= 600) break;
      }
    }
    return out;
  }, [mapFolderPickerState?.isOpen, albumScopedPoints]);

  const mapFilterFacets = useMemo<MapFilterFacetSummary>(() => {
    const emptyRes: Record<ResolutionTierFilter, number> = {
      "8k": 0,
      "4k": 0,
      "1440p": 0,
      "1080p": 0,
      "720p": 0,
      sd: 0,
      unknown: 0,
    };
    const emptyFps: Record<FpsBucketFilter, number> = {
      "24": 0,
      "30": 0,
      "60": 0,
      "120plus": 0,
      other: 0,
      unknown: 0,
    };
    if (!showAdvancedFilter) {
      return {
        years: [],
        cameraTypes: [],
        cameraModels: [],
        resolutionCounts: emptyRes,
        fpsCounts: emptyFps,
      };
    }
    void detailsTick;
    const yearMap = new Map<number, number>();
    const typeMap = new Map<CameraTypeCategory, number>();
    const modelMap = new Map<string, { model: string; type: CameraTypeCategory; count: number }>();

    for (let i = 0; i < albumScopedPoints.length; i++) {
      const pt = albumScopedPoints[i];
      const ts = pt.timestampMs || pt.video.startTime || pt.video.lastModified || 0;
      if (ts > 0 && Number.isFinite(ts)) {
        const y = new Date(ts).getFullYear();
        if (y >= 1970 && y <= 2100) yearMap.set(y, (yearMap.get(y) || 0) + 1);
      }
      const det = getCachedMediaDetails(pt.video);
      const res = getEffectiveResolution(pt.video, det);
      if (!res) emptyRes.unknown++;
      else emptyRes[classifyResolutionTier(res.width, res.height)]++;

      const fps = pt.isPhotoItem ? null : getEffectiveFps(pt.video, det);
      if (!fps || !Number.isFinite(fps) || fps <= 0) emptyFps.unknown++;
      else emptyFps[classifyFpsBucket(fps)]++;

      const cam = getEffectiveCameraInfo(pt.video, det);
      typeMap.set(cam.type, (typeMap.get(cam.type) || 0) + 1);
      if (cam.model) {
        const k = cam.model.toLowerCase();
        const prev = modelMap.get(k);
        if (prev) prev.count++;
        else modelMap.set(k, { model: cam.model, type: cam.type, count: 1 });
      }
    }

    return {
      years: Array.from(yearMap.entries())
        .map(([year, count]) => ({ year, count }))
        .sort((a, b) => b.year - a.year),
      cameraTypes: Array.from(typeMap.entries())
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count),
      cameraModels: Array.from(modelMap.values()).sort((a, b) => b.count - a.count),
      resolutionCounts: emptyRes,
      fpsCounts: emptyFps,
    };
  }, [showAdvancedFilter, albumScopedPoints, detailsTick]);

  const openMapFolderPicker = useCallback(
    (viewMode: "graphical" | "text", focusFolder?: string | null, preselectFolders?: string[]) => {
      const selected = preselectFolders
        ? preselectFolders.map(normalizeFolderForFilter).filter(Boolean)
        : [...advancedFilter.folders];
      const sourceAlbum: Album = {
        id: "__map_folder_filter__",
        name: "Map Folder Filter",
        directories: selected,
        includeSubfolders: true,
        createdAt: Date.now(),
        kind: "local",
      };
      setMapFolderPickerState({
        isOpen: true,
        initialViewMode: viewMode,
        initialSelectedPaths: selected,
        initialFocusPath: focusFolder ? normalizeFolderForFilter(focusFolder) : null,
        sourceAlbum,
      });
    },
    [advancedFilter.folders],
  );

  // Points shown in the left list (optionally restricted to current visible map viewport!)
  const listPoints = useMemo(() => {
    if (!filterToViewport || !currentBounds) return filteredPoints;
    return filteredPoints.filter((pt) => isPointInBounds(pt.coords, currentBounds));
  }, [filteredPoints, filterToViewport, currentBounds]);

  // Dedicated offline city search results (with nearby media count!)
  const gpsMatch = useMemo(() => parseGpsSearch(cityQuery), [cityQuery]);
  const cityMatches = useMemo<Array<{ city: OfflineCity; nearbyCount: number }>>(() => {
    void citiesVersion;
    const q = cityQuery.trim();
    if (q.length < 2 || gpsMatch) return [];
    const found = searchOfflineCities(q, 8);
    return found.map((city) => {
      let nearbyCount = 0;
      for (let i = 0; i < filteredPoints.length; i++) {
        const pt = filteredPoints[i];
        if (Math.abs(pt.coords.lat - city.lat) <= 0.7 && Math.abs(pt.coords.lng - city.lng) <= 1.0) {
          if (haversineKmFast(city.lat, city.lng, pt.coords.lat, pt.coords.lng) <= 65) {
            nearbyCount++;
          }
        }
      }
      return { city, nearbyCount };
    });
  }, [cityQuery, gpsMatch, citiesVersion, filteredPoints]);

  // Coordinate dataset indexing now runs cooperatively inside Stage 3 above

  // Debounce bounds slightly during panning when zoomed in (>= 5.2) so clustering doesn't thrash
  const [clusterQueryBounds, setClusterQueryBounds] = useState<OfflineMapBounds | null>(null);
  const mapZoomRaw = currentBounds?.zoom ?? savedMapSession.camera?.zoom ?? 2.2;
  const clusterZoomBucket = Math.round(mapZoomRaw * 2) / 2;

  useEffect(() => {
    if (!currentBounds) return;
    if (!clusterQueryBounds) {
      setClusterQueryBounds(currentBounds);
      return;
    }
    if (clusterZoomBucket < 5.2 && Math.abs(clusterQueryBounds.zoom - currentBounds.zoom) < 0.45) {
      return;
    }
    const timer = window.setTimeout(() => {
      setClusterQueryBounds(currentBounds);
    }, 85);
    return () => window.clearTimeout(timer);
  }, [currentBounds, clusterZoomBucket, clusterQueryBounds]);

  // Zoom-adaptive spatial clustering + viewport culling offloaded to Web Worker
  const [clusters, setClusters] = useState<MarkerClusterGroup[]>(
    () => (mapSessionDataCache.lastClusters.length > 0 ? mapSessionDataCache.lastClusters : []),
  );
  const [canvasClusters, setCanvasClusters] = useState<OfflineMapPinCluster[]>(
    () =>
      mapSessionDataCache.lastCanvasClusters.length > 0
        ? mapSessionDataCache.lastCanvasClusters
        : [],
  );

  const clusterFilterSig = useMemo(() => {
    const albSig = selectedAlbumIds ? Array.from(selectedAlbumIds).sort().join(",") : "ALL";
    const citySig = selectedCityNames ? Array.from(selectedCityNames).sort().join(",") : "ALL";
    const polySig = isPolygonClosed ? `${polygonPts.length}` : "0";
    const ageSig = isAgeSearchActive ? `${ageSearchConfig.ranges.length}` : "0";
    return `${sourceFilter}|${mediaFilter}|${searchQuery}|${albSig}|${citySig}|${polySig}|${ageSig}|${filteredPoints.length}`;
  }, [
    sourceFilter,
    mediaFilter,
    searchQuery,
    selectedAlbumIds,
    selectedCityNames,
    isPolygonClosed,
    polygonPts.length,
    isAgeSearchActive,
    ageSearchConfig.ranges.length,
    filteredPoints.length,
  ]);

  useEffect(() => {
    if (uploadedDatasetVersion === 0) return;
    if (allPoints.length === 0 || filteredPoints.length === 0) {
      mapSessionDataCache.lastClusterSig = "";
      mapSessionDataCache.lastClusters = [];
      mapSessionDataCache.lastCanvasClusters = [];
      setClusters([]);
      setCanvasClusters([]);
      setMapWorkBusy(false);
      return;
    }

    const boundsSig =
      clusterQueryBounds && clusterZoomBucket >= 5.2
        ? `${clusterQueryBounds.minLat.toFixed(2)},${clusterQueryBounds.maxLat.toFixed(2)},${clusterQueryBounds.minLng.toFixed(2)},${clusterQueryBounds.maxLng.toFixed(2)}`
        : "WORLD";
    const fullClusterSig = `${uploadedDatasetVersion}:${clusterZoomBucket}:${boundsSig}:${clusterFilterSig}`;
    if (
      fullClusterSig === mapSessionDataCache.lastClusterSig &&
      mapSessionDataCache.lastCanvasClusters.length > 0
    ) {
      setClusters(mapSessionDataCache.lastClusters);
      setCanvasClusters(mapSessionDataCache.lastCanvasClusters);
      setMapWorkBusy(false);
      return;
    }

    let cancelled = false;
    let filteredIndices: Int32Array | null = null;
    if (filteredPoints.length !== allPoints.length) {
      filteredIndices = new Int32Array(filteredPoints.length);
      let writeIdx = 0;
      for (let i = 0; i < filteredPoints.length; i++) {
        const idx = pointIndexById.get(filteredPoints[i].video.id);
        if (idx !== undefined) {
          filteredIndices[writeIdx++] = idx;
        }
      }
      if (writeIdx < filteredIndices.length) {
        filteredIndices = filteredIndices.subarray(0, writeIdx);
      }
    }

    setMapWorkBusy(true, 15000);
    const boundsArg = clusterQueryBounds
      ? {
          minLat: clusterQueryBounds.minLat,
          maxLat: clusterQueryBounds.maxLat,
          minLng: clusterQueryBounds.minLng,
          maxLng: clusterQueryBounds.maxLng,
        }
      : null;

    void runMapClusterInWorker(
      uploadedDatasetVersion,
      clusterZoomBucket,
      boundsArg,
      filteredIndices,
    )
      .then((res) => {
        if (cancelled) return;
        if (!res.stale && res.clusters) {
          const nextClusters: MarkerClusterGroup[] = new Array(res.clusters.length);
          const nextCanvas: OfflineMapPinCluster[] = new Array(res.clusters.length);
          for (let i = 0; i < res.clusters.length; i++) {
            const c = res.clusters[i];
            const items: PlottedMediaPoint[] = [];
            for (let j = 0; j < c.memberIndices.length; j++) {
              const pt = allPoints[c.memberIndices[j]];
              if (pt) items.push(pt);
            }
            const coords = { lat: c.lat, lng: c.lng };
            nextClusters[i] = {
              key: c.key,
              coords,
              items,
              totalCount: c.itemCount,
              hasReal: c.hasReal,
              hasCalculated: c.hasCalculated,
            };
            nextCanvas[i] = {
              key: c.key,
              coords,
              itemCount: c.itemCount,
              hasReal: c.hasReal,
              hasCalculated: c.hasCalculated,
              isOcean: c.isOcean,
              primaryLabel: c.primaryLabel,
              primarySubLabel: c.primarySubLabel || formatGpsForGoogleMaps(coords) || "",
            };
          }
          mapSessionDataCache.lastClusterSig = fullClusterSig;
          mapSessionDataCache.lastClusters = nextClusters;
          mapSessionDataCache.lastCanvasClusters = nextCanvas;
          setClusters(nextClusters);
          setCanvasClusters(nextCanvas);
          return;
        }

        if (res.stale && typeof Worker === "undefined") {
          // Non-worker fallback with exact spatial grouping
          const groups: Record<string, MarkerClusterGroup> = {};
          for (let i = 0; i < filteredPoints.length; i++) {
            const pt = filteredPoints[i];
            const key = `${pt.coords.lat.toFixed(5)},${pt.coords.lng.toFixed(5)}`;
            if (!groups[key]) {
              groups[key] = {
                key,
                coords: pt.coords,
                items: [],
                hasReal: false,
                hasCalculated: false,
              };
            }
            groups[key].items.push(pt);
            if (pt.isCalculated) groups[key].hasCalculated = true;
            else groups[key].hasReal = true;
          }
          const vals = Object.values(groups);
          setClusters(vals);
          setCanvasClusters(
            vals.map((c) => {
              const first = c.items[0];
              return {
                key: c.key,
                coords: c.coords,
                itemCount: c.items.length,
                hasReal: c.hasReal,
                hasCalculated: c.hasCalculated,
                isOcean: Boolean(first?.geo.isOcean),
                primaryLabel: first?.video.name || "Location",
                primarySubLabel:
                  first?.locationLabel || formatGpsForGoogleMaps(c.coords) || "",
              };
            }),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setMapWorkBusy(false);
      });

    return () => {
      cancelled = true;
      setMapWorkBusy(false);
    };
  }, [
    uploadedDatasetVersion,
    allPoints,
    filteredPoints,
    pointIndexById,
    clusterZoomBucket,
    clusterQueryBounds,
    clusterFilterSig,
  ]);

  const clusterMap = useMemo(() => {
    const m = new Map<string, MarkerClusterGroup>();
    for (let i = 0; i < clusters.length; i++) m.set(clusters[i].key, clusters[i]);
    return m;
  }, [clusters]);
  // An item picked in the list can be inside a bigger group, which shows no card. Only a card that is
  // really open may stop groups from expanding.
  // Selecting anything else, or closing the card, ends the spotlight.
  const activeSpotlight = spotlight && spotlight.key === selectedClusterKey ? spotlight : null;
  const isPinCardOpen =
    activeSpotlight !== null || (selectedClusterKey !== null && clusterMap.has(selectedClusterKey));

  const thumbTickTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (thumbTickTimerRef.current !== null) {
        window.clearTimeout(thumbTickTimerRef.current);
        thumbTickTimerRef.current = null;
      }
    };
  }, []);

  // Resolve a thumbnail URL for a map pin/cluster (used by both 2D and 3D Thumbnail pin modes).
  // Also records the exact video displayed on each cluster so hovering opens with that exact picture first!
  /** Clusters are asked on every drawn frame, so each group is looked through only once. */
  const hasClusterVideo = useMemo(() => {
    const known = new Map<string, boolean>();
    return (key: string): boolean => {
      let has = known.get(key);
      if (has === undefined) {
        has = clusterMap.get(key)?.items.some((item) => !item.isPhotoItem) ?? false;
        known.set(key, has);
      }
      return has;
    };
  }, [clusterMap]);

  const getClusterThumbUrl = useCallback(
    (cluster: OfflineMapPinCluster, _shuffleIdx: number): string | null => {
      const grp = clusterMap.get(cluster.key);
      if (!grp || grp.items.length === 0) return null;
      const baseSeed = hashStringDeterministic(cluster.key);
      const rot = rotateThumbnailsRef.current ? rotateTickRef.current : 0;
      const chosenIdx = (baseSeed + rot) % grp.items.length;
      const item = grp.items[chosenIdx];
      const cached = getCachedMapThumbUrl(item.video);
      if (cached) {
        shownClusterVideoIdRef.current.set(cluster.key, item.video.id);
        return cached;
      }
      // Kick off lazy generation in the background (capped concurrency = 2)
      void requestMapThumbUrl(item.video, { allowWhileBackgroundPaused: true }).then((url) => {
        if (!url) return;
        if (thumbTickTimerRef.current === null) {
          thumbTickTimerRef.current = window.setTimeout(() => {
            thumbTickTimerRef.current = null;
            setThumbTick((t) => (t + 1) % 100000);
          }, 140);
        }
      });
      // Fallback to any already-cached thumbnail in this cluster so it looks rich instantly
      for (let i = 0; i < Math.min(grp.items.length, 16); i++) {
        const altItem = grp.items[i];
        const alt = getCachedMapThumbUrl(altItem.video);
        if (alt) {
          shownClusterVideoIdRef.current.set(cluster.key, altItem.video.id);
          return alt;
        }
      }
      return null;
    },
    [clusterMap],
  );

  // Build list of candidate memories for the currently hovered pin or multi-spot cluster
  const hoveredItems = useMemo<PlottedMediaPoint[]>(() => {
    if (!hoverInfo || hoverInfo.members.length === 0) return [];
    const out: PlottedMediaPoint[] = [];
    for (let i = 0; i < hoverInfo.members.length && out.length < 40; i++) {
      const grp = clusterMap.get(hoverInfo.members[i].key);
      if (!grp) continue;
      for (let j = 0; j < grp.items.length && out.length < 40; j++) {
        out.push(grp.items[j]);
      }
    }
    return out;
  }, [hoverInfo, clusterMap]);

  const hoverKeySig = hoverInfo ? hoverInfo.members.map((m) => m.key).join("|") : "";
  useEffect(() => {
    if (!hoverKeySig || hoveredItems.length === 0) {
      setHoverThumbUrl(null);
      return;
    }
    setHoverPickIdx(pickRandomIndex(hoveredItems.length));
  }, [hoverKeySig, hoveredItems.length]);

  // Gently shuffle hovered preview through random memories from that pin while hovering
  useEffect(() => {
    if (!hoverInfo || hoveredItems.length <= 1) return;
    const id = window.setInterval(() => {
      setHoverPickIdx((prev) => pickRandomIndex(hoveredItems.length, prev));
    }, 2600);
    return () => window.clearInterval(id);
  }, [hoverInfo, hoveredItems.length]);

  const activeHoverPoint =
    hoveredItems.length > 0 ? hoveredItems[hoverPickIdx % hoveredItems.length] : null;

  useEffect(() => {
    if (!activeHoverPoint) {
      setHoverThumbUrl(null);
      return;
    }
    const cached = getCachedMapThumbUrl(activeHoverPoint.video);
    if (cached) {
      setHoverThumbUrl(cached);
      return;
    }
    let alive = true;
    setHoverThumbUrl(null);
    void requestMapThumbUrl(activeHoverPoint.video, { allowWhileBackgroundPaused: true }).then(
      (url) => {
        if (alive && url) setHoverThumbUrl(url);
      },
    );
    return () => {
      alive = false;
    };
  }, [activeHoverPoint?.video.id]);

  // Collect fan-out media items for a set of clusters, placing the currently shown thumbnail FIRST (top-left!)
  const buildFanoutItemsForMembers = useCallback(
    (members: OfflineMapPinCluster[]): FanoutMediaItem[] => {
      const collected: FanoutMediaItem[] = [];
      const seenIds = new Set<string>();
      for (let i = 0; i < members.length; i++) {
        const grp = clusterMap.get(members[i].key);
        if (!grp) continue;
        for (let j = 0; j < grp.items.length; j++) {
          const p = grp.items[j];
          if (seenIds.has(p.video.id)) continue;
          seenIds.add(p.video.id);
          collected.push({
            video: p.video,
            coords: p.coords,
            isCalculated: p.isCalculated,
            isPhotoItem: p.isPhotoItem,
            geo: p.geo,
            locationLabel: p.locationLabel,
            timestampMs: p.timestampMs,
            albumIds: p.albumIds,
          });
        }
      }
      if (collected.length > 1 && members.length > 0) {
        const leadId = shownClusterVideoIdRef.current.get(members[0].key);
        if (leadId) {
          const leadIdx = collected.findIndex((c) => c.video.id === leadId);
          if (leadIdx > 0) {
            const [lead] = collected.splice(leadIdx, 1);
            collected.unshift(lead);
          }
        }
      }
      return collected;
    },
    [clusterMap],
  );

  // All thumbnails in view are made ahead of time, so that opening a group or its next page is instant
  const clusterMapRef = useRef(clusterMap);
  clusterMapRef.current = clusterMap;
  const isWarmupOn = pinDisplayMode === "thumbnails" && !screensaverActive;
  useEffect(() => {
    if (!isWarmupOn) return;
    return startMapViewWarmup(() => {
      const entries = visibleThumbsGetterRef.current?.()?.items;
      if (!entries || entries.length === 0) return null;
      return {
        signature: entries.map((e) => `${e.members.map((m) => m.key).join("|")}:${e.itemCount}`).join(";"),
        getGroups: () =>
          entries.map((e) =>
            e.members.flatMap((m) => clusterMapRef.current.get(m.key)?.items.map((p) => p.video) ?? []),
          ),
      };
    });
  }, [isWarmupOn]);

  // Open expanded view for the visible thumbnail at tour index `idx`
  const openAnimateTourGroup = useCallback(
    (idx: number) => {
      const snap = visibleThumbsGetterRef.current?.();
      if (!snap || snap.items.length === 0) return false;
      const safeIdx = ((idx % snap.items.length) + snap.items.length) % snap.items.length;
      animateTourIdxRef.current = safeIdx;
      const entry = snap.items[safeIdx];
      const collected = buildFanoutItemsForMembers(entry.members);
      if (collected.length === 0) return false;
      const hasReal = collected.some((c) => !c.isCalculated);
      const groupKey = entry.members.map((m) => m.key).sort().join("|");
      prioritizeMapThumbnails(
        collected.slice(0, 48).map((c) => c.video),
        `group:${groupKey}`,
        48,
      );
      const allRects = snap.items.map((it) => it.thumbRect);
      setFanoutState({
        clusterKey: groupKey,
        groupLabel: entry.primaryLabel || "Thumbnail Group",
        originX: entry.x,
        originY: entry.y,
        originRect: entry.thumbRect,
        obstacles: allRects,
        width: snap.width,
        height: snap.height,
        totalCount: entry.itemCount || collected.length,
        hasReal,
        items: collected,
        sourceMode: "animate",
      });
      return true;
    },
    [buildFanoutItemsForMembers],
  );

  const hoverInfoRef = useRef(hoverInfo);
  hoverInfoRef.current = hoverInfo;
  const hoverGroupKey =
    hoverInfo && hoverInfo.members.length > 0
      ? hoverInfo.members.map((m) => m.key).sort().join("|")
      : "";

  // Hover-to-expand with configurable "Expanding:" progress ring (default 750ms):
  // Keyed on hoverGroupKey so slight mouse movements inside the same thumbnail never reset the ring.
  // While the ring fills, thumbnails for that group are prioritized & preloaded in the background
  // so they are ready when the expanded view opens. Moving away cancels both the expansion
  // and any unstarted preload jobs for that group.
  useEffect(() => {
    const curHover = hoverInfoRef.current;
    if (!hoverGroupKey || !curHover) {
      suppressedFanoutKeyRef.current = null;
      setExpandingIndicator(null);
      return;
    }
    if (
      !expandSettings.groupExpandEnabled ||
      expandSettings.groupExpandMode !== "hover" ||
      screensaverActive ||
      isPinCardOpen ||
      pinDisplayMode !== "thumbnails" ||
      curHover.members.length === 0
    ) {
      setExpandingIndicator(null);
      return;
    }

    const groupKey = hoverGroupKey;
    // Respect manual X dismissal while pointer remains on that exact thumbnail
    if (suppressedFanoutKeyRef.current) {
      if (suppressedFanoutKeyRef.current === groupKey) {
        setExpandingIndicator(null);
        return;
      }
      suppressedFanoutKeyRef.current = null;
    }
    // Already showing this exact group — leave it up untouched
    if (fanoutState?.clusterKey === groupKey) {
      setExpandingIndicator(null);
      return;
    }

    const collected = buildFanoutItemsForMembers(curHover.members);
    if (collected.length === 0) {
      setExpandingIndicator(null);
      return;
    }
    const hasReal = collected.some((c) => !c.isCalculated);
    const batchTag = `group:${groupKey}`;
    const delayMs = expandSettings.groupExpandDelayMs;
    // Immediately prioritize thumbnail generation in the background while the ring fills
    prioritizeMapThumbnails(
      collected.slice(0, 48).map((c) => c.video),
      batchTag,
      48,
    );

    setExpandingIndicator({
      groupKey,
      triggerKey: `${groupKey}:${Date.now()}`,
      x: curHover.x,
      y: curHover.y,
      width: curHover.width,
      height: curHover.height,
      thumbRect: curHover.thumbRect,
      hasReal,
      itemCount: curHover.itemCount || collected.length,
      durationMs: delayMs,
    });

    let opened = false;
    const timer = window.setTimeout(() => {
      const latestHover = hoverInfoRef.current ?? curHover;
      opened = true;
      setExpandingIndicator(null);
      setFanoutState({
        clusterKey: groupKey,
        groupLabel: latestHover.primaryLabel || "Thumbnail Group",
        originX: latestHover.x,
        originY: latestHover.y,
        originRect: latestHover.thumbRect,
        obstacles: latestHover.allThumbRects,
        width: latestHover.width,
        height: latestHover.height,
        totalCount: latestHover.itemCount || collected.length,
        hasReal,
        items: collected,
        sourceMode: animateThumbnails ? "animate" : "hover",
      });
      // Sync animate tour index if user hovered a pin during Animate
      if (animateThumbnails) {
        const snap = visibleThumbsGetterRef.current?.();
        if (snap) {
          const foundIdx = snap.items.findIndex(
            (it) => it.members.map((m) => m.key).sort().join("|") === groupKey,
          );
          if (foundIdx >= 0) animateTourIdxRef.current = foundIdx;
        }
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      setExpandingIndicator((cur) => (cur?.groupKey === groupKey ? null : cur));
      // If pointer left before ring completed and this group isn't currently displayed, cancel its queued preloads
      if (!opened && activeFanoutKeyRef.current !== groupKey) {
        cancelHighPriorityBatch(batchTag);
      }
    };
  }, [
    hoverGroupKey,
    expandSettings.groupExpandEnabled,
    expandSettings.groupExpandMode,
    expandSettings.groupExpandDelayMs,
    buildFanoutItemsForMembers,
    pinDisplayMode,
    isPinCardOpen,
    screensaverActive,
    fanoutState?.clusterKey,
    animateThumbnails,
  ]);

  // Dismiss fan-out immediately when switching out of thumbnails mode or entering screensaver / selecting a pin
  useEffect(() => {
    if (pinDisplayMode !== "thumbnails" || screensaverActive || isPinCardOpen) {
      suppressedFanoutKeyRef.current = null;
      setExpandingIndicator(null);
      setFanoutState(null);
    }
  }, [pinDisplayMode, screensaverActive, isPinCardOpen]);

  const handleMapMoveOrZoomOut = useCallback(() => {
    suppressedFanoutKeyRef.current = null;
    setExpandingIndicator(null);
    setFanoutState(null);
  }, []);

  const handleDismissFanout = useCallback(() => {
    suppressedFanoutKeyRef.current = fanoutState?.clusterKey ?? null;
    setExpandingIndicator(null);
    setFanoutState(null);
  }, [fanoutState?.clusterKey]);

  const handleToggleAnimateTour = useCallback(() => {
    setAnimateThumbnails((prev) => {
      const next = !prev;
      if (next) {
        if (pinDisplayMode !== "thumbnails") setPinDisplayMode("thumbnails");
        animateTourIdxRef.current = 0;
        suppressedFanoutKeyRef.current = null;
        setFanoutState(null);
      } else {
      }
      return next;
    });
  }, [pinDisplayMode]);

  const handleToggleRotateThumbs = useCallback(() => {
    setRotateThumbnails((prev) => {
      const next = !prev;
      if (next && pinDisplayMode !== "thumbnails") setPinDisplayMode("thumbnails");
      return next;
    });
  }, [pinDisplayMode]);

  const handleToggleExpandOnHover = useCallback(() => {
    const next = !expandSettings.groupExpandEnabled;
    saveMapExpandSettings({ groupExpandEnabled: next });
    if (!next) {
      setExpandingIndicator(null);
      setFanoutState((cur) => (cur?.sourceMode === "hover" ? null : cur));
    }
  }, [expandSettings.groupExpandEnabled]);

  const handleSelectMapCluster = useCallback(
    (key: string) => {
      // When Click-to-Expand is enabled in Thumbnails mode, clicking a map thumbnail expands its group
      if (
        pinDisplayMode === "thumbnails" &&
        expandSettings.groupExpandEnabled &&
        expandSettings.groupExpandMode === "click" &&
        !screensaverActive
      ) {
        const snap = visibleThumbsGetterRef.current?.();
        const hitEntry = snap?.items.find((it) =>
          it.members.some((m) => m.key === key),
        );
        if (hitEntry && snap) {
          const groupKey = hitEntry.members.map((m) => m.key).sort().join("|");
          if (fanoutState?.clusterKey === groupKey) {
            setFanoutState(null);
            return;
          }
          const collected = buildFanoutItemsForMembers(hitEntry.members);
          if (collected.length > 0) {
            const hasReal = collected.some((c) => !c.isCalculated);
            prioritizeMapThumbnails(
              collected.slice(0, 48).map((c) => c.video),
              `group:${groupKey}`,
              48,
            );
            setSelectedClusterKey(null);
            setExpandingIndicator(null);
            setFanoutState({
              clusterKey: groupKey,
              groupLabel: hitEntry.primaryLabel || "Thumbnail Group",
              originX: hitEntry.x,
              originY: hitEntry.y,
              originRect: hitEntry.thumbRect,
              obstacles: snap.items.map((it) => it.thumbRect),
              width: snap.width,
              height: snap.height,
              totalCount: hitEntry.itemCount || collected.length,
              hasReal,
              items: collected,
              sourceMode: "hover",
            });
            return;
          }
        }
      }
      setSelectedClusterKey(key);
      setClusterItemIndex(0);
    },
    [
      pinDisplayMode,
      expandSettings.groupExpandEnabled,
      expandSettings.groupExpandMode,
      screensaverActive,
      fanoutState?.clusterKey,
      buildFanoutItemsForMembers,
    ],
  );

  // Probe media details (resolution, codec, size) for active hovered or selected point
  const activePreviewPointId = activeHoverPoint?.video.id || null;
  useEffect(() => {
    if (!activePreviewPointId || !activeHoverPoint) return;
    const cached = getCachedMediaDetails(activeHoverPoint.video);
    if (!cached || (!cached.width && !cached.height)) {
      void requestMediaFileDetails(activeHoverPoint.video, true)
        .then(() => setSelectedDetailsTick((n) => n + 1))
        .catch(() => undefined);
    }
  }, [activePreviewPointId]);

  const selectedCluster = useMemo<MarkerClusterGroup | null>(() => {
    if (!selectedClusterKey) return null;
    if (activeSpotlight) return activeSpotlight.cluster;
    const fromClusterMap = clusterMap.get(selectedClusterKey);
    if (fromClusterMap) return fromClusterMap;
    // Fallback for exact "lat,lng" selection (from list click / Show on Map) when map zoom uses spatial g:* keys
    if (!selectedClusterKey.startsWith("g:") && selectedClusterKey.includes(",")) {
      const items: PlottedMediaPoint[] = [];
      let hasReal = false;
      let hasCalculated = false;
      for (let i = 0; i < filteredPoints.length && items.length < 500; i++) {
        const pt = filteredPoints[i];
        if (`${pt.coords.lat.toFixed(5)},${pt.coords.lng.toFixed(5)}` === selectedClusterKey) {
          items.push(pt);
          if (pt.isCalculated) hasCalculated = true;
          else hasReal = true;
        }
      }
      if (items.length > 0) {
        return {
          key: selectedClusterKey,
          coords: items[0].coords,
          items,
          totalCount: items.length,
          hasReal,
          hasCalculated,
        };
      }
    }
    return null;
  }, [clusterMap, selectedClusterKey, filteredPoints, activeSpotlight]);

  const selectedPoint = useMemo(() => {
    if (!selectedCluster || selectedCluster.items.length === 0) return null;
    const idx = Math.max(0, Math.min(clusterItemIndex, selectedCluster.items.length - 1));
    return selectedCluster.items[idx];
  }, [selectedCluster, clusterItemIndex]);

  const flyTo = useCallback((coords: GpsCoordinates, zoom?: number) => {
    cameraSeqRef.current += 1;
    setCameraTarget({ coords, zoom, seq: cameraSeqRef.current });
  }, []);

  const filteredPointsRef = useRef(filteredPoints);
  filteredPointsRef.current = filteredPoints;
  const fitAllPoints = useCallback(() => {
    if (clusters.length === 0) return;
    fitSeqRef.current += 1;
    // Zoomed in, the clusters only cover the area in view.
    const all = filteredPointsRef.current;
    setFitTarget({
      points: (all.length > 0 ? all : clusters).map((c) => c.coords),
      seq: fitSeqRef.current,
    });
  }, [clusters]);

  // Auto-zoom to city match when user presses Enter or types an unambiguous city (e.g. "Vancouver BC", "Paris")
  const handleJumpToCity = useCallback(
    (city: OfflineCity) => {
      setSelectedClusterKey(null);
      const targetZoom = city.pop >= 2_000_000 ? 9.5 : city.pop >= 300_000 ? 10.5 : 11.2;
      flyTo({ lat: city.lat, lng: city.lng }, targetZoom);
      setFilterToViewport(true);
    },
    [flyTo],
  );

  const handleJumpToGps = useCallback(
    (coords: GpsCoordinates) => {
      const rect = mapViewportRef.current?.getBoundingClientRect();
      const thumbW = 70 * Math.max(1, getMapThumbScale());
      setSelectedClusterKey(null);
      // The globe cannot come close enough to show a single place.
      setIs3DGlobe(false);
      flyTo(
        coords,
        chooseGpsSearchZoom(
          coords,
          filteredPointsRef.current,
          { width: rect?.width || 1000, height: rect?.height || 700 },
          { width: thumbW, height: thumbW * 0.66 },
        ),
      );
      setFilterToViewport(true);
    },
    [flyTo],
  );

  // Auto-zoom smoothly ONLY when the user edits cityQuery during this mount
  const prevCityQueryRef = useRef<string>(cityQuery);
  useEffect(() => {
    if (cityQuery === prevCityQueryRef.current) return;
    // Longer than for a city: the last digits of a position may still be on their way.
    if (gpsMatch) {
      const timer = setTimeout(() => {
        prevCityQueryRef.current = cityQuery;
        handleJumpToGps(gpsMatch);
      }, 1000);
      return () => clearTimeout(timer);
    }
    prevCityQueryRef.current = cityQuery;
    const q = cityQuery.trim();
    if (q.length < 3 || cityMatches.length !== 1) return;
    const timer = setTimeout(() => {
      handleJumpToCity(cityMatches[0].city);
    }, 550);
    return () => clearTimeout(timer);
  }, [cityQuery, cityMatches, gpsMatch, handleJumpToCity, handleJumpToGps]);

  // Restore saved Map View filter boundary when user clicks "(N) From Map View Filter, Click to Open"
  const lastHandledMapFilterReqRef = useRef<number>(savedMapSession.lastConsumedMapFilterReqId);
  useEffect(() => {
    if (!focusedMapFilter || !focusedMapFilter.reqId) return;
    if (focusedMapFilter.reqId === lastHandledMapFilterReqRef.current) return;
    lastHandledMapFilterReqRef.current = focusedMapFilter.reqId;
    savedMapSession.lastConsumedMapFilterReqId = focusedMapFilter.reqId;
    const f = focusedMapFilter.filter;
    autoFittedOnceRef.current = true;
    setSelectedClusterKey(null);
    setInteractionMode("pan");
    if (f.sourceFilter) setSourceFilter(f.sourceFilter);
    if (f.mediaFilter) setMediaFilter(f.mediaFilter);
    if (typeof f.searchQuery === "string") setSearchQuery(f.searchQuery);
    if (typeof f.cityQuery === "string") setCityQuery(f.cityQuery);
    setSelectedAlbumIds(
      f.selectedAlbumIds === null || f.selectedAlbumIds === undefined
        ? null
        : new Set(f.selectedAlbumIds),
    );
    setSelectedCityNames(
      f.selectedCityNames === null || f.selectedCityNames === undefined
        ? null
        : new Set(f.selectedCityNames),
    );
    setFilterToViewport(Boolean(f.filterToViewport));

    // Restore exact Advanced Map Filter rules (or reset cleanly if none were active when saved)
    if (f.hasAdvancedFilter && f.advancedFilter && typeof f.advancedFilter === "object") {
      try {
        const clonedAdv = JSON.parse(JSON.stringify(f.advancedFilter)) as MapAdvancedFilterState;
        updateAdvancedFilter({
          ...DEFAULT_MAP_ADVANCED_FILTER,
          ...clonedAdv,
          folders: Array.isArray(clonedAdv.folders) ? [...clonedAdv.folders] : [],
          resolutionTiers: Array.isArray(clonedAdv.resolutionTiers) ? [...clonedAdv.resolutionTiers] : [],
          fpsBuckets: Array.isArray(clonedAdv.fpsBuckets) ? [...clonedAdv.fpsBuckets] : [],
          cameraTypes: Array.isArray(clonedAdv.cameraTypes) ? [...clonedAdv.cameraTypes] : [],
          cameraModels: Array.isArray(clonedAdv.cameraModels) ? [...clonedAdv.cameraModels] : [],
          dayparts: Array.isArray(clonedAdv.dayparts) ? [...clonedAdv.dayparts] : [],
          dateRanges: Array.isArray(clonedAdv.dateRanges) ? [...clonedAdv.dateRanges] : [],
          selectedYears: Array.isArray(clonedAdv.selectedYears) ? [...clonedAdv.selectedYears] : [],
          selectedMonths: Array.isArray(clonedAdv.selectedMonths) ? [...clonedAdv.selectedMonths] : [],
        });
      } catch {
        updateAdvancedFilter({ ...DEFAULT_MAP_ADVANCED_FILTER });
      }
    } else if (f.filterKind !== undefined || f.hasAdvancedFilter === false || f.advancedFilter === null) {
      updateAdvancedFilter({ ...DEFAULT_MAP_ADVANCED_FILTER });
    }

    // Restore exact Age Clock filter state if captured
    if (f.ageSearchConfig && typeof f.ageSearchConfig === "object") {
      try {
        setAgeSearchConfig(JSON.parse(JSON.stringify(f.ageSearchConfig)) as AgeSearchConfig);
      } catch {
        // Ignore malformed snapshot
      }
    }

    // Restore polygon ONLY if the album actually had a polygon/area filter (never draw a fake box for advanced-only filters)
    const isExplicitViewportOnly =
      f.areaKind === "viewport" || (!f.hasAreaFilter && Boolean(f.filterToViewport));
    const hasRealPolygon =
      !isExplicitViewportOnly &&
      Boolean(f.isPolygonClosed) &&
      Array.isArray(f.polygonPts) &&
      f.polygonPts.length >= 3 &&
      (f.areaKind === "polygon" || f.areaKind === undefined);

    if (hasRealPolygon && f.polygonPts) {
      const shapePts = f.polygonPts.map((p) => ({ lat: p.lat, lng: p.lng }));
      setPolygonPts(shapePts);
      setIsPolygonClosed(true);
      if (f.camera && Number.isFinite(f.camera.lat) && Number.isFinite(f.camera.lng) && Number.isFinite(f.camera.zoom)) {
        flyTo({ lat: f.camera.lat, lng: f.camera.lng }, f.camera.zoom);
      } else {
        fitSeqRef.current += 1;
        setFitTarget({ points: shapePts, seq: fitSeqRef.current });
      }
    } else {
      setPolygonPts([]);
      setIsPolygonClosed(false);
      if (f.camera && Number.isFinite(f.camera.lat) && Number.isFinite(f.camera.lng) && Number.isFinite(f.camera.zoom)) {
        flyTo({ lat: f.camera.lat, lng: f.camera.lng }, f.camera.zoom);
      } else if (f.bounds) {
        const boundPts: GpsCoordinates[] = [
          { lat: f.bounds.maxLat, lng: f.bounds.minLng },
          { lat: f.bounds.maxLat, lng: f.bounds.maxLng },
          { lat: f.bounds.minLat, lng: f.bounds.maxLng },
          { lat: f.bounds.minLat, lng: f.bounds.minLng },
        ];
        fitSeqRef.current += 1;
        setFitTarget({ points: boundPts, seq: fitSeqRef.current });
      }
    }
  }, [focusedMapFilter, flyTo, updateAdvancedFilter]);

  const findMapPoint = useCallback(
    (
      videoId: string | null | undefined,
      video: VideoFile | null | undefined,
      coords: GpsCoordinates | null | undefined,
    ): PlottedMediaPoint | null => {
      const idx = videoId ? pointIndexById.get(videoId) : undefined;
      if (idx !== undefined && allPoints[idx]) return allPoints[idx];
      // The map shows every recording once, so it can know this one by another copy.
      const known = allPoints.find(
        (p) =>
          p.copies?.some((c) => c.id === videoId || (video && isSameMapFile(c, video))) ||
          (video && isSameMapFile(p.video, video)),
      );
      if (known) return known;
      if (!video || !coords) return null;
      const geo = reverseGeocodeCoords(coords);
      return {
        video,
        coords,
        isCalculated: !getEffectiveGpsCoords(video, getCachedMediaDetails(video)),
        isPhotoItem: isPhoto(video.file || video.name),
        geo,
        locationLabel: video.locationName?.trim() || geo.label || formatGpsForGoogleMaps(coords) || "",
        folderPath: getItemFolderPath(video),
        timestampMs: video.startTime > 0 ? video.startTime : video.lastModified || 0,
        albumIds: [],
      };
    },
    [allPoints, pointIndexById],
  );

  const clearAllMapFilters = useCallback(() => {
    setSourceFilter("all");
    setMediaFilter("all");
    setSearchQuery("");
    setSelectedAlbumIds(null);
    setSelectedCityNames(null);
    setPolygonPts([]);
    setIsPolygonClosed(false);
    updateAdvancedFilter({ ...DEFAULT_MAP_ADVANCED_FILTER });
    if (ageSearchConfig.enabled) {
      const next = { ...ageSearchConfig, enabled: false };
      setAgeSearchConfig(next);
      saveAgeSearchConfig(next);
    }
  }, [ageSearchConfig, updateAdvancedFilter]);

  /** "Open in Map": goes to the item and shows it large and highlighted, with its card. */
  const showInSpotlight = useCallback(
    (point: PlottedMediaPoint) => {
      autoFittedOnceRef.current = true;
      let shown = filteredPointsRef.current;
      if (allPoints.includes(point) && !shown.includes(point)) {
        clearAllMapFilters();
        shown = allPoints;
        showAppToast({
          variant: "info",
          title: "Map Filter Cleared",
          message: `The filter was hiding "${point.video.name}".`,
        });
      }
      const { lat, lng } = point.coords;
      const items = shown.filter(
        (p) => Math.abs(p.coords.lat - lat) < 0.000005 && Math.abs(p.coords.lng - lng) < 0.000005,
      );
      if (!items.includes(point)) items.unshift(point);

      const key = `spotlight:${point.video.id}`;
      setSpotlight({
        key,
        cluster: {
          key,
          coords: point.coords,
          items,
          totalCount: items.length,
          hasReal: items.some((p) => !p.isCalculated),
          hasCalculated: items.some((p) => p.isCalculated),
        },
      });
      setSelectedClusterKey(key);
      setClusterItemIndex(items.indexOf(point));
      setInteractionMode("pan");
      // The globe cannot come close enough to show a single place.
      setIs3DGlobe(false);

      const rect = mapViewportRef.current?.getBoundingClientRect();
      const thumbW = 70 * Math.max(1, getMapThumbScale());
      const zoom = chooseGpsSearchZoom(
        point.coords,
        shown,
        { width: rect?.width || 1000, height: rect?.height || 700 },
        { width: thumbW, height: thumbW * 0.66 },
      );
      cameraSeqRef.current += 1;
      setCameraTarget({
        coords: point.coords,
        zoom: Math.max(12.5, zoom),
        seq: cameraSeqRef.current,
        // Leaves room for the picture above the pin and the card beside it.
        focusXFrac: 0.38,
        focusYFrac: 0.68,
      });
    },
    [allPoints, clearAllMapFilters],
  );

  // Auto-select & fly to item when opened from Player, Context Menu, Media Info, or Map menu
  const lastHandledFocusRef = useRef<number>(savedMapSession.lastConsumedFocusReqId);
  const autoFittedOnceRef = useRef(savedMapSession.camera !== null);
  useEffect(() => {
    if (!focusRequestId || focusRequestId === lastHandledFocusRef.current) return;
    // Wait until initial async map build finishes before attempting focusedVideoId resolution without coords
    if (focusedVideoId && !focusedCoords && (isMapBuilding || !hasBuiltOnceRef.current)) {
      return;
    }

    // "Open in Map" names no zoom. The first build has to finish, or the item would be shown alone.
    const isSpotlightRequest = !focusedZoom && !pickGpsRequest;
    if (isSpotlightRequest && isMapBuilding && allPoints.length === 0) return;

    lastHandledFocusRef.current = focusRequestId;
    savedMapSession.lastConsumedFocusReqId = focusRequestId;

    if (isSpotlightRequest && (focusedVideoId || focusedVideo)) {
      const point = findMapPoint(focusedVideoId, focusedVideo, focusedCoords);
      if (point) {
        showInSpotlight(point);
        return;
      }
      if (!focusedCoords) {
        showAppToast({
          variant: "error",
          title: "Location Unavailable",
          message: `No Real or Calculated GPS location found for "${focusedVideo?.name || "this item"}".`,
        });
        return;
      }
    }

    const zoom = focusedZoom && Number.isFinite(focusedZoom) ? focusedZoom : 11.5;

    if (focusedVideoId) {
      const foundIdx = pointIndexById.get(focusedVideoId);
      const found =
        foundIdx !== undefined ? allPoints[foundIdx] : allPoints.find((p) => p.video.id === focusedVideoId);
      if (found) {
        autoFittedOnceRef.current = true;
        setSourceFilter("all");
        setMediaFilter("all");
        setSearchQuery("");
        setFilterToViewport(false);
        setSelectedAlbumIds((prev) => (prev !== null ? null : prev));
        setSelectedCityNames((prev) => (prev !== null ? null : prev));
        const key = `${found.coords.lat.toFixed(5)},${found.coords.lng.toFixed(5)}`;
        setSelectedClusterKey(key);
        const clusterItems = allPoints.filter(
          (p) => `${p.coords.lat.toFixed(5)},${p.coords.lng.toFixed(5)}` === key,
        );
        const idx = clusterItems.findIndex((p) => p.video.id === focusedVideoId);
        setClusterItemIndex(idx >= 0 ? idx : 0);
        flyTo(found.coords, zoom);
        return;
      }
    }
    if (focusedCoords) {
      autoFittedOnceRef.current = true;
      setSourceFilter("all");
      setMediaFilter("all");
      setSearchQuery("");
      setFilterToViewport(false);
      setSelectedAlbumIds((prev) => (prev !== null ? null : prev));
      const key = `${focusedCoords.lat.toFixed(5)},${focusedCoords.lng.toFixed(5)}`;
      setSelectedClusterKey(key);
      setClusterItemIndex(0);
      flyTo(focusedCoords, zoom);
    }
  }, [
    focusRequestId,
    focusedVideoId,
    focusedVideo,
    focusedCoords,
    focusedZoom,
    pickGpsRequest,
    allPoints,
    pointIndexById,
    isMapBuilding,
    flyTo,
    findMapPoint,
    showInSpotlight,
  ]);

  // Leaves the map where it is, so that the user can choose a spot in the area they are looking at.
  const startLocationPicker = useCallback(
    (
      targets: VideoFile[],
      initialCoords?: GpsCoordinates | null,
      clusterTargets: VideoFile[] = [],
    ) => {
      if (!targets || targets.length === 0) return;
      const primary = targets[0];
      const manualOv = getManualGpsOverride(primary);
      const det = getCachedMediaDetails(primary);
      const matchedPt =
        pointIndexById.get(primary.id) !== undefined
          ? allPoints[pointIndexById.get(primary.id)!]
          : null;
      const fallbackCenter = currentBounds
        ? {
            lat: (currentBounds.minLat + currentBounds.maxLat) / 2,
            lng: (currentBounds.minLng + currentBounds.maxLng) / 2,
          }
        : savedMapSession.camera
          ? { lat: savedMapSession.camera.lat, lng: savedMapSession.camera.lng }
          : { lat: 35.6762, lng: 139.6503 };
      const startCoords: GpsCoordinates =
        (manualOv ? { lat: manualOv.lat, lng: manualOv.lng } : null) ||
        initialCoords ||
        getEffectiveGpsCoords(primary, det) ||
        matchedPt?.coords ||
        fallbackCenter;
      const altVal = manualOv?.alt ?? primary.altitude ?? null;
      setSelectedClusterKey(null);
      setMapPlayerSession(null);
      setLocationPickerSession({
        targets,
        clusterTargets,
        applyToCluster: clusterTargets.length > 1 && targets.length > 1,
        coords: startCoords,
        altInput:
          altVal !== null && altVal !== undefined && Number.isFinite(altVal)
            ? String(Math.round(altVal * 10) / 10)
            : "",
      });
    },
    [allPoints, pointIndexById, currentBounds],
  );

  // Trigger Map-Integrated Location Picker automatically when opened via Inspector or Context Menu
  useEffect(() => {
    if (!pickGpsRequest || !pickGpsRequest.seq || pickGpsRequest.seq === lastHandledPickSeqRef.current) {
      return;
    }
    lastHandledPickSeqRef.current = pickGpsRequest.seq;
    const vidId = pickGpsRequest.videoId || pickGpsRequest.video?.id || null;
    let targetVideo = pickGpsRequest.video || null;
    if (!targetVideo && vidId) {
      const idx = pointIndexById.get(vidId);
      targetVideo =
        (idx !== undefined ? allPoints[idx]?.video : null) ||
        videosRef.current.find((v) => v.id === vidId) ||
        null;
    }
    if (targetVideo) {
      startLocationPicker([targetVideo], pickGpsRequest.coords || null);
    }
  }, [pickGpsRequest, allPoints, pointIndexById, startLocationPicker]);

  // Auto-fit once points appear if no saved camera or specific focus request is active
  useEffect(() => {
    if (
      !autoFittedOnceRef.current &&
      clusters.length > 0 &&
      (!focusRequestId || focusRequestId === lastHandledFocusRef.current)
    ) {
      autoFittedOnceRef.current = true;
      fitAllPoints();
    }
  }, [clusters.length, focusRequestId, fitAllPoints]);

  const handleCopyCoords = useCallback((coords: GpsCoordinates, idKey: string) => {
    const str = formatGpsForGoogleMaps(coords);
    if (!str) return;
    navigator.clipboard?.writeText(str).catch(() => {});
    setCopiedId(idKey);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === idKey ? null : cur));
    }, 1800);
  }, []);

  const visibleListPoints = useMemo(() => {
    if (!Number.isFinite(listDisplayLimit) || listPoints.length <= listDisplayLimit) {
      return listPoints;
    }
    return listPoints.slice(0, listDisplayLimit);
  }, [listPoints, listDisplayLimit]);

  const listFooterContext = useMemo<MapListFooterContext>(
    () => ({
      shownCount: visibleListPoints.length,
      totalCount: listPoints.length,
      limit: listDisplayLimit,
      onAddLimit: (delta: number) =>
        setListDisplayLimit((prev) =>
          Number.isFinite(prev) ? prev + delta : Infinity,
        ),
      onShowAll: () => setListDisplayLimit(Infinity),
      onResetLimit: () => setListDisplayLimit(DEFAULT_MAP_LIST_LIMIT),
    }),
    [visibleListPoints.length, listPoints.length, listDisplayLimit],
  );

  const listVirtuosoRef = useRef<VirtuosoHandle | null>(null);
  // List scroll position: restored once when the map reopens, saved whenever scrolling settles
  const restoreListScrollRef = useRef(savedMapSession.listScroll);
  useEffect(() => {
    // The list is mounted a render later than this view, and must see the position before it goes.
    if (listVirtuosoRef.current) restoreListScrollRef.current = null;
  });
  const restoredListState =
    restoreListScrollRef.current?.mode === listViewMode ? restoreListScrollRef.current.state : undefined;
  const handleListScrolling = useCallback(
    (scrolling: boolean) => {
      if (scrolling) return;
      listVirtuosoRef.current?.getState((state) => {
        savedMapSession.listScroll = { mode: listViewMode, state };
      });
    },
    [listViewMode],
  );
  const thumbCols = sidebarWidth >= 600 ? 3 : 2;
  const thumbRowCount = useMemo(
    () => Math.ceil(visibleListPoints.length / thumbCols),
    [visibleListPoints.length, thumbCols],
  );

  const handleSelectPoint = useCallback(
    (pt: PlottedMediaPoint) => {
      const key = `${pt.coords.lat.toFixed(5)},${pt.coords.lng.toFixed(5)}`;
      const cluster = clusters.find((c) => c.key === key);
      setSelectedClusterKey(key);
      if (cluster) {
        const idx = cluster.items.findIndex((item) => item.video.id === pt.video.id);
        setClusterItemIndex(idx >= 0 ? idx : 0);
      } else {
        setClusterItemIndex(0);
      }
      const listIdx = listPoints.findIndex((item) => item.video.id === pt.video.id);
      if (listIdx >= 0) {
        if (Number.isFinite(listDisplayLimit) && listIdx >= listDisplayLimit) {
          setListDisplayLimit(listIdx + 100);
          window.setTimeout(() => {
            const targetIdx = listViewMode === "thumbnail" ? Math.floor(listIdx / thumbCols) : listIdx;
            listVirtuosoRef.current?.scrollToIndex({ index: targetIdx, align: "center", behavior: "smooth" });
          }, 60);
        } else {
          const targetIdx = listViewMode === "thumbnail" ? Math.floor(listIdx / thumbCols) : listIdx;
          listVirtuosoRef.current?.scrollToIndex({ index: targetIdx, align: "center", behavior: "smooth" });
        }
      }
      flyTo(pt.coords, 11.5);
    },
    [clusters, listPoints, listDisplayLimit, listViewMode, thumbCols, flyTo],
  );

  const handleOpenPopup = useCallback((pt: PlottedMediaPoint, offsetSec: number = 0) => {
    setPopupTarget({ point: pt, offsetSec });
  }, []);

  const buildMapFilterSnapshotForPoints = useCallback(
    (points: PlottedMediaPoint[]): MapAlbumFilterState => {
      const hasRealPolygon = Boolean(isPolygonClosed && polygonPts.length >= 3);
      const hasViewportArea = Boolean(!hasRealPolygon && filterToViewport && currentBounds);
      const hasAreaFilter = hasRealPolygon || hasViewportArea;
      const areaKind: MapAlbumFilterState["areaKind"] = hasRealPolygon
        ? "polygon"
        : hasViewportArea
          ? "viewport"
          : "none";

      const hasAdvanced = hasActiveMapAdvancedFilter(advancedFilter);
      const clonedAdvancedFilter = hasAdvanced
        ? (JSON.parse(JSON.stringify(advancedFilter)) as Record<string, any>)
        : null;

      let filterKind: MapAlbumFilterState["filterKind"] = "all";
      if (hasRealPolygon && hasAdvanced) filterKind = "both";
      else if (hasRealPolygon) filterKind = "area";
      else if (hasViewportArea && hasAdvanced) filterKind = "both";
      else if (hasAdvanced) filterKind = "advanced";
      else if (hasViewportArea) filterKind = "viewport";

      let savedPolygon: Array<{ lat: number; lng: number }> | undefined;
      let savedBounds: MapAlbumFilterState["bounds"] = null;

      if (hasRealPolygon) {
        savedPolygon = polygonPts.map((p) => ({ lat: p.lat, lng: p.lng }));
        let minLat = Infinity;
        let maxLat = -Infinity;
        let minLng = Infinity;
        let maxLng = -Infinity;
        for (let i = 0; i < polygonPts.length; i++) {
          const p = polygonPts[i];
          if (p.lat < minLat) minLat = p.lat;
          if (p.lat > maxLat) maxLat = p.lat;
          if (p.lng < minLng) minLng = p.lng;
          if (p.lng > maxLng) maxLng = p.lng;
        }
        if (Number.isFinite(minLat)) {
          savedBounds = { minLat, maxLat, minLng, maxLng };
        }
      } else if (currentBounds) {
        savedBounds = {
          minLat: currentBounds.minLat,
          maxLat: currentBounds.maxLat,
          minLng: currentBounds.minLng,
          maxLng: currentBounds.maxLng,
        };
      } else if (points.length > 0) {
        let minLat = Infinity;
        let maxLat = -Infinity;
        let minLng = Infinity;
        let maxLng = -Infinity;
        for (let i = 0; i < points.length; i++) {
          const c = points[i].coords;
          if (c.lat < minLat) minLat = c.lat;
          if (c.lat > maxLat) maxLat = c.lat;
          if (c.lng < minLng) minLng = c.lng;
          if (c.lng > maxLng) maxLng = c.lng;
        }
        const latPad = Math.max(0.01, (maxLat - minLat) * 0.08);
        const lngPad = Math.max(0.01, (maxLng - minLng) * 0.08);
        savedBounds = {
          minLat: Math.max(-85, minLat - latPad),
          maxLat: Math.min(85, maxLat + latPad),
          minLng: Math.max(-180, minLng - lngPad),
          maxLng: Math.min(180, maxLng + lngPad),
        };
      }

      const summaryLabels: string[] = [];
      if (hasRealPolygon) summaryLabels.push("Area Polygon");
      else if (hasViewportArea) summaryLabels.push("Viewport Area");
      if (hasAdvanced) {
        for (const chip of activeAdvSummaryChips) {
          summaryLabels.push(chip);
        }
      }
      if (selectedCityNames && selectedCityNames.size > 0) {
        summaryLabels.push(`${selectedCityNames.size} City`);
      }
      if (sourceFilter !== "all") summaryLabels.push(`GPS: ${sourceFilter}`);
      if (mediaFilter !== "all") summaryLabels.push(`Media: ${mediaFilter}`);
      if (searchQuery.trim()) summaryLabels.push(`Search: "${searchQuery.trim()}"`);

      const savedAgeConfig = ageSearchConfig?.enabled
        ? (JSON.parse(JSON.stringify(ageSearchConfig)) as Record<string, any>)
        : null;

      return {
        itemCount: points.length,
        filterKind,
        hasAreaFilter,
        areaKind,
        hasAdvancedFilter: hasAdvanced,
        advancedFilter: clonedAdvancedFilter,
        polygonPts: hasRealPolygon ? savedPolygon : undefined,
        isPolygonClosed: hasRealPolygon,
        bounds: savedBounds,
        camera: savedMapSession.camera ? { ...savedMapSession.camera } : null,
        filterToViewport,
        selectedAlbumIds: selectedAlbumIds ? Array.from(selectedAlbumIds) : null,
        selectedCityNames: selectedCityNames ? Array.from(selectedCityNames) : null,
        sourceFilter,
        mediaFilter,
        searchQuery,
        cityQuery,
        ageSearchConfig: savedAgeConfig,
        summaryLabels,
      };
    },
    [
      isPolygonClosed,
      polygonPts,
      filterToViewport,
      currentBounds,
      selectedAlbumIds,
      selectedCityNames,
      sourceFilter,
      mediaFilter,
      searchQuery,
      cityQuery,
      advancedFilter,
      activeAdvSummaryChips,
      ageSearchConfig,
    ],
  );

  const startMapPlayerStitch = useCallback(
    (opts: MapStitchRequest) => {
      const { points, focusPoint, offsetSec = 0, title, sourceListKey = "", isGroup = false } = opts;
      if (!mapPlayerHostProps || !points || points.length === 0) {
        if (focusPoint) {
          handleOpenPopup(focusPoint, offsetSec);
        }
        return;
      }

      const { autoPlayMainPlayer, autoPlayMapPlayer } = getMapExpandSettings();
      const isMainOnly =
        isGroup && autoPlayMainPlayer && !autoPlayMapPlayer && Boolean(onPlayGroupInMain);
      if (mapPopup && !mapPlayerPopup && !isMainOnly) onShowMapPlayer?.();

      // If Map Player is already open with the exact same source list (e.g. filtered sidebar list), jump directly!
      if (
        sourceListKey &&
        mapPlayerSession &&
        mapPlayerSession.sourceListKey === sourceListKey &&
        mapPlayerSession.videos.length > 0 &&
        focusPoint
      ) {
        const matched =
          mapPlayerSession.videos.find((v) => v.id === focusPoint.video.id) ||
          mapPlayerSession.videos.find(
            (v) =>
              v.name === focusPoint.video.name &&
              Math.abs((v.startTime || 0) - (focusPoint.video.startTime || 0)) <= 1000,
          ) ||
          focusPoint.video;
        setMapPlayerSession((prev) =>
          prev
            ? {
                ...prev,
                jumpToTime: {
                  timestamp: matched.startTime + offsetSec * 1000,
                  videoId: matched.id,
                  videoName: matched.name,
                  offsetSec,
                  reqId: Date.now() + Math.random(),
                  autoPlay: true,
                  fromSearch: false,
                },
              }
            : prev,
        );
        return;
      }

      const rawVideos = points.map((p) => p.video);
      const { videos: preparedVideos, aliasById } = prepareMapStitchVideosWithAlias(rawVideos);
      if (preparedVideos.length === 0) return;

      let minStart = Infinity;
      let maxEnd = -Infinity;
      for (let i = 0; i < preparedVideos.length; i++) {
        const v = preparedVideos[i];
        if (v.startTime < minStart) minStart = v.startTime;
        const endMs = v.startTime + Math.max(2, v.duration || 2) * 1000;
        if (endMs > maxEnd) maxEnd = endMs;
      }
      if (!Number.isFinite(minStart)) minStart = Date.now();
      if (!Number.isFinite(maxEnd) || maxEnd <= minStart) maxEnd = minStart + 60000;

      const rawFocus = isGroup ? preparedVideos[0] : focusPoint?.video || rawVideos[0];
      const targetVideo =
        (rawFocus?.id ? aliasById.get(rawFocus.id) : undefined) || preparedVideos[0];

      const gpsSeeds: AlbumGpsSeedInput[] = points.map((p) => ({
        video: p.video,
        coords: p.coords,
        isCalculated: p.isCalculated,
        locationName: p.locationLabel || null,
      }));
      const mapFilter = buildMapFilterSnapshotForPoints(points);

      const resolvedTitle =
        title ||
        focusPoint?.locationLabel ||
        (preparedVideos.length === 1
          ? preparedVideos[0].name
          : `Map Stitch (${preparedVideos.length.toLocaleString()} items)`);

      setPopupTarget(null);
      setFanoutState(null);
      setExpandingIndicator(null);
      setHoverInfo(null);

      const group: MapGroup = {
        title: resolvedTitle,
        videos: preparedVideos,
        timeRangeStart: minStart,
        timeRangeEnd: maxEnd,
        jumpToTime: {
          timestamp: targetVideo.startTime + offsetSec * 1000,
          videoId: targetVideo.id,
          videoName: targetVideo.name,
          offsetSec,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        },
      };
      if (isMainOnly) {
        onPlayGroupInMain?.(group);
        return;
      }
      setMapPlayerSession({
        ...group,
        sessionKey: Date.now() + Math.random(),
        gpsSeeds,
        mapFilter,
        savedAlbum: null,
        sourceListKey,
        isGroup,
        mirrorToMain: isGroup && autoPlayMainPlayer,
      });
    },
    [
      mapPlayerHostProps,
      mapPlayerSession,
      handleOpenPopup,
      buildMapFilterSnapshotForPoints,
      mapPopup,
      mapPlayerPopup,
      onShowMapPlayer,
      onPlayGroupInMain,
    ],
  );

  const launchMapPlayerStitch = useCallback(
    async (opts: MapStitchRequest) => {
      if (!needsCopyCheck(opts.points)) return startMapPlayerStitch(opts);
      const points = await swapInExistingCopies(opts.points);
      const focusIdx = opts.focusPoint
        ? opts.points.findIndex((p) => p.video.id === opts.focusPoint!.video.id)
        : -1;
      startMapPlayerStitch({
        ...opts,
        points,
        focusPoint: focusIdx >= 0 ? points[focusIdx] : opts.focusPoint,
      });
    },
    [startMapPlayerStitch],
  );

  const groupLoop = useGroupLoop();
  const playMapGroup = useCallback(
    (clusterKeys: string[]) => {
      const points = clusterKeys.flatMap((key) => clusterMap.get(key)?.items ?? []);
      if (points.length === 0) return;
      const count = `${points.length.toLocaleString()} ${points.length === 1 ? "item" : "items"}`;
      const place = points[0].locationLabel;
      launchMapPlayerStitch({ points, title: place ? `${place} (${count})` : count, isGroup: true });
    },
    [clusterMap, launchMapPlayerStitch],
  );
  const handlePlayThumbnail = useCallback(
    (members: OfflineMapPinCluster[]) => playMapGroup(members.map((m) => m.key)),
    [playMapGroup],
  );

  const handleOpenPointContextMenu = useCallback(
    (
      e: React.MouseEvent,
      pt: PlottedMediaPoint,
      opts: { offsetSec?: number; isInList?: boolean } = {},
    ) => {
      const { offsetSec, isInList = false } = opts;
      const matching = resolveMatchingAlbums(pt);
      const path = getVideoAbsoluteOrRelativePath(pt.video);
      const folder = getVideoFolderFromVideo(pt.video);
      const copy = (text: string, label: string) =>
        void safeCopyToClipboard(text).then((ok) =>
          showAppToast({
            variant: ok ? "success" : "error",
            title: ok ? "Copied to Clipboard" : "Clipboard Error",
            message: ok ? `${label}: ${text}` : "Unable to copy to the clipboard.",
          }),
        );
      const points = isInList ? listPoints : [pt];
      openContextMenu(e, {
        type: "file",
        path,
        name: pt.video.name,
        mediaType: pt.isPhotoItem ? "photo" : "video",
        video: pt.video,
        albumIds: matching.map((a) => a.id),
        flagOffsetSec: offsetSec,
        // From the list, "Open in Map" still goes to the item
        isOnMap: !isInList,
        sourceView: "WorldMapView",
        onPlayPrimary: () =>
          launchMapPlayerStitch({
            points,
            focusPoint: pt,
            offsetSec: offsetSec ?? 0,
            title: isInList ? `Map Player (${points.length.toLocaleString()} items)` : pt.video.name,
          }),
        extraActions: [
          ...matching.map((alb) => ({
            id: `map-open-album-${alb.id}`,
            label: `Open in Album: ${alb.name}`,
            icon: "folder" as const,
            accent: "emerald" as const,
            onClick: () => handleOpenInAlbumRef.current(alb, pt.video, offsetSec ?? 0),
          })),
          ...(folder
            ? [
                {
                  id: "map-copy-folder",
                  label: "Copy Folder Path",
                  icon: "copy" as const,
                  onClick: () => copy(folder, "Folder path"),
                },
              ]
            : []),
          {
            id: "map-copy-name",
            label: "Copy File Name",
            icon: "copy" as const,
            onClick: () => copy(pt.video.name, "File name"),
          },
        ],
      });
    },
    [openContextMenu, resolveMatchingAlbums, launchMapPlayerStitch, listPoints],
  );

  // Only a pin or thumbnail that stands for one file has a menu; a group has no single file to act on.
  const handleClusterContextMenu = useCallback(
    (e: React.MouseEvent, members: OfflineMapPinCluster[]) => {
      const items = members.flatMap((m) => clusterMap.get(m.key)?.items ?? []);
      if (items.length === 1) handleOpenPointContextMenu(e, items[0]);
    },
    [clusterMap, handleOpenPointContextMenu],
  );
  const handleFanoutItemContextMenu = (e: React.MouseEvent, item: FanoutMediaItem, offsetSec?: number) =>
    handleOpenPointContextMenu(e, { ...item, folderPath: getItemFolderPath(item.video) }, { offsetSec });

  const handleAutoDetachMapPlayerConfig = useCallback(() => {
    saveMapPlayerSyncConfigEnabled(false);
    setMapPlayerSyncConfig(false);
  }, []);

  const handleToggleMapPlayerSyncConfig = useCallback(() => {
    setMapPlayerSyncConfig((prev) => {
      if (prev) {
        forkAllPlayerConfigsToNamespace(MAP_PLAYER_NAMESPACE);
        saveMapPlayerSyncConfigEnabled(false);
        return false;
      } else {
        clearNamespacedPlayerConfigs(MAP_PLAYER_NAMESPACE);
        saveMapPlayerSyncConfigEnabled(true);
        setMapPlayerSyncEpoch((e) => e + 1);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(MAP_PLAYER_RESYNC_EVENT));
        }
        return true;
      }
    });
  }, []);

  const handleOpenSaveStitchModal = useCallback(() => {
    if (!mapPlayerSession) return;
    const existingNames = new Set(albums.map((a) => a.name.trim().toLowerCase()));
    let idx = 1;
    let suggested = `Map View Album #${idx}`;
    while (existingNames.has(suggested.toLowerCase())) {
      idx += 1;
      suggested = `Map View Album #${idx}`;
    }
    setSaveStitchAlbumName(suggested);
    setSaveStitchError(null);
    setSaveStitchWindow(lastInputWindow());
    setIsSaveStitchModalOpen(true);
    window.setTimeout(() => {
      saveStitchInputRef.current?.focus();
      saveStitchInputRef.current?.select();
    }, 30);
  }, [mapPlayerSession, albums]);

  const handleConfirmSaveStitchAlbum = useCallback(() => {
    if (!mapPlayerSession || !onSaveMapStitchAlbum) return;
    const trimmed = saveStitchAlbumName.trim();
    if (!trimmed) {
      setSaveStitchError("Please enter an album name.");
      return;
    }
    const created = onSaveMapStitchAlbum(
      trimmed,
      mapPlayerSession.videos,
      mapPlayerSession.mapFilter,
      mapPlayerSession.gpsSeeds,
    );
    if (created) {
      setMapPlayerSession((prev) =>
        prev
          ? {
              ...prev,
              savedAlbum: created,
              title: created.name,
            }
          : prev,
      );
      setIsSaveStitchModalOpen(false);
      setSaveStitchError(null);
    }
  }, [mapPlayerSession, onSaveMapStitchAlbum, saveStitchAlbumName]);

  const handleOpenInAlbumAction = useCallback(
    (album: Album, video: VideoFile, startOffsetSec: number = 0) => {
      if (onOpenInAlbum) {
        onOpenInAlbum(album, video, startOffsetSec);
      } else {
        onOpenInPlayer(video);
      }
    },
    [onOpenInAlbum, onOpenInPlayer],
  );
  handleOpenInAlbumRef.current = handleOpenInAlbumAction;

  const toggleAlbumSelection = useCallback(
    (albumId: string) => {
      setSelectedAlbumIds((prev) => {
        if (prev === null) {
          // Switching from "All" to toggling off this one album
          const next = new Set(localAlbums.map((a) => a.id));
          next.delete(albumId);
          return next;
        }
        const next = new Set(prev);
        if (next.has(albumId)) next.delete(albumId);
        else next.add(albumId);
        // If all albums are checked again, return to null ("All")
        if (next.size === localAlbums.length) return null;
        return next;
      });
    },
    [localAlbums],
  );

  const toggleLayer = useCallback((key: keyof OfflineMapLayerOptions) => {
    setLayerOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const selectedAlbumCount =
    selectedAlbumIds === null ? localAlbums.length : selectedAlbumIds.size;

  const isGpsScanDone =
    gpsScan.total > 0 && gpsScan.checked >= gpsScan.total;

  const handleScreensaverFocus = useCallback(
    (
      pt: PlottedMediaPoint,
      prevPt: PlottedMediaPoint | null,
      flyDurationMs: number,
      meta?: FocusMemoryMeta,
    ) => {
      setScreensaverArc({
        from: meta?.originCoords ?? (prevPt ? prevPt.coords : null),
        to: pt.coords,
        isFlight: Boolean(meta?.isFlight),
        durationMs: flyDurationMs,
      });
      setScreensaverPulseCoords(pt.coords);
      cameraSeqRef.current += 1;
      setCameraTarget({
        coords: pt.coords,
        zoom: meta?.zoomHint ?? (pt.geo.isOcean ? 4.8 : 7.4),
        seq: cameraSeqRef.current,
        durationMs: flyDurationMs,
        focusXFrac: meta?.focusXFrac ?? 0.155,
        focusYFrac: meta?.focusYFrac ?? 0.5,
      });
    },
    [],
  );

  const handleScreensaverPhase = useCallback((phase: ScreensaverPhase, pt: PlottedMediaPoint | null) => {
    if (phase === "idle" || !pt) {
      setScreensaverPulseCoords(null);
      pulseScreenPosRef.current = null;
    }
  }, []);

  const handleScreensaverCounter = useCallback((index: number, total: number, cycle: number) => {
    setScreensaverCounter({ index, total, cycle });
  }, []);

  // The map and the map player are each drawn into a slot that can be put in another place or
  // window. The player's slot holds the <video>, so it never leaves this window: its own window
  // only shows a copy of the picture (see MediaMirrorCanvas).
  const [mapSlot] = useState(() => createSlot("font-group-ui font-group-hover-highlight"));
  const [playerSlot] = useState(() => createSlot());
  const [isPlaced, setIsPlaced] = useState(false);
  const hadMapPopupRef = useRef(false);
  const [mapCanvasEpoch, setMapCanvasEpoch] = useState(0);
  const mapHomeRef = useRef<HTMLDivElement | null>(null);
  const playerOverMapRef = useRef<HTMLDivElement | null>(null);
  const playerInMainRef = useRef<HTMLDivElement | null>(null);
  const playerParkedRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const placeMap = () => moveSlot(mapSlot, mapPopup ? mapPopup.host : mapHomeRef.current!);
    const placePlayer = () =>
      moveSlot(
        playerSlot,
        (mapPopup
          ? playerInMainRef.current
          : mapPlayerPopup
            ? playerParkedRef.current
            : playerOverMapRef.current) ?? playerParkedRef.current!,
      );
    // While docked the player sits on top of the map: take it out before the map leaves this
    // window, and put it back only once the map has returned.
    if (mapPopup) {
      placePlayer();
      placeMap();
    } else {
      placeMap();
      placePlayer();
      // Closing a window can leave a canvas unable to draw; a new one takes over.
      const isLost =
        hadMapPopupRef.current &&
        Array.from(mapSlot.querySelectorAll("canvas")).some(
          (c: HTMLCanvasElement) =>
            (c.getContext("2d") ?? c.getContext("webgl2") ?? c.getContext("webgl"))?.isContextLost?.(),
        );
      if (isLost) setMapCanvasEpoch((n) => n + 1);
    }
    hadMapPopupRef.current = Boolean(mapPopup);
    setIsPlaced(true);
  }, [mapPopup, mapPlayerPopup, mapSlot, playerSlot, isPlaced]);
  useLayoutEffect(
    () => () => {
      playerSlot.remove();
      mapSlot.remove();
    },
    [mapSlot, playerSlot],
  );

  // The player draws below the strip of its window, not over it.
  const playerSurface = useMemo<PanelPopupHandle | null>(() => {
    if (!mapPlayerPopup) return null;
    return { ...mapPlayerPopup, host: createSlot() };
  }, [mapPlayerPopup]);
  const hasMapPlayerSession = Boolean(mapPlayerSession);
  useLayoutEffect(() => {
    if (!playerSurface || !mapPlayerPopup || !hasMapPlayerSession) return;
    mapPlayerPopup.host.appendChild(playerSurface.host);
    return () => playerSurface.host.remove();
  }, [playerSurface, mapPlayerPopup, hasMapPlayerSession]);

  const isMapPlayerVisible = isMapPlayerUndocked || (isMapUndocked && isMapViewActive);
  const visiblePlayers = useMemo(
    () => ({ main: isMainPlayerVisible, map: isMapPlayerVisible }),
    [isMainPlayerVisible, isMapPlayerVisible],
  );

  // Both windows undocked: the main window shows a second, linked view of the map.
  const cameraLink = useMemo(
    () => (isMapUndocked && isMapPlayerUndocked ? createMapCameraLink() : null),
    [isMapUndocked, isMapPlayerUndocked],
  );

  // The info card is drawn outside the map, so it has to go when the map is out of sight.
  // Hot keys of the Memory Show. A player or viewer that covers the map has its own.
  const runShowHotkeyRef = useRef<(id: HotkeyActionId, seconds: number) => void>(() => {});
  runShowHotkeyRef.current = (id, seconds) => {
    if (id === "playPause") setScreensaverPaused((p) => !p);
    else if (id === "back1" || id === "back2" || id === "back3") showGoBack(seconds);
    else if (id === "previous") showGoBack(0);
    else if (id === "forward1" || id === "next") showNextMemory();
    else if (id === "mute") setScreensaverMuted((m) => !m);
    else if (id === "fullscreen") {
      if (isFullscreen) exitFullscreen();
      else enterFullscreen(false);
    }
  };
  const isMapShown = Boolean(mapPopup) || (isMapViewActive && (!mapPlayerSession || Boolean(mapPlayerPopup)));
  const isShowUsingKeys = screensaverActive && isMapShown && !popupTarget;
  useEffect(() => {
    if (!isShowUsingKeys) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (eventWindow(e) !== (mapPopup?.win ?? window) || isTypingTarget(e)) return;
      const hotkey = matchHotkey(e, "show");
      if (!hotkey) return;
      e.preventDefault();
      if (hotkey.isBlocked) return;
      runShowHotkeyRef.current(hotkey.action.id, hotkey.seconds);
      announceHotkey({ id: hotkey.action.id, scope: "show", win: eventWindow(e) });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isShowUsingKeys, mapPopup]);

  const mapView = (
    <div
      ref={mapRootRef}
      data-map-fullscreen={isFullscreen ? "" : undefined}
      onMouseMove={isFullscreen ? bumpFsHud : undefined}
      className={
        isFullscreen
          ? `fixed inset-0 z-[220] flex flex-col w-screen h-screen bg-zinc-950 overflow-hidden ${
              !fsHudVisible && !historyPanelOpen && !screensaverControlHover
                ? "cursor-none [&_*]:cursor-none"
                : ""
            }`
          : "flex flex-col flex-1 h-full min-h-0 w-full bg-zinc-950 overflow-hidden"
      }
    >
      {/* Top Toolbar (hidden cleanly in Full Screen mode for an immersive gallery view) */}
      {!isFullscreen && (
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-zinc-900 border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer transition-colors"
            title={sidebarOpen ? "Hide location list" : "Show location list"}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>
          <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-white tracking-wide truncate">
              Offline World Map{" "}
              <span className="text-zinc-400 font-normal">
                ·{" "}
                {selectedAlbumIds === null
                  ? `All Albums (${localAlbums.length})`
                  : `${selectedAlbumCount} of ${localAlbums.length} Album${localAlbums.length === 1 ? "" : "s"}`}
                {activeAlbumName && localAlbums.length === 0 ? `: ${activeAlbumName}` : ""}
              </span>
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-zinc-400">
              <span className="text-emerald-400">{realCount.toLocaleString()} Real GPS</span>
              <span aria-hidden="true">·</span>
              <span className={calculatedGpsSettings.enabled ? "text-amber-400" : "text-zinc-500"}>
                {calculatedGpsSettings.enabled
                  ? `${calcCount.toLocaleString()} Calculated`
                  : "Calculated Off"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-zinc-500">{missingCount.toLocaleString()} Unlocated</span>
              <span aria-hidden="true">·</span>
              <span
                className="font-semibold text-emerald-400"
                title="Files with a location, real or calculated. A file in several albums counts once."
              >
                Total GPS: {(realCount + calcCount).toLocaleString()}
              </span>
              {gpsScan.total > 0 && !isGpsScanDone && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className="text-cyan-300 cursor-help"
                    title={`Reading GPS from your files in the background: ${gpsScan.checked.toLocaleString()} of ${gpsScan.total.toLocaleString()} files done.`}
                  >
                    GPS scan {Math.min(99, Math.floor((gpsScan.checked / gpsScan.total) * 100))}%
                  </span>
                </>
              )}
              {cityCount > 0 && (
                <>
                  <span aria-hidden="true" className="hidden xl:inline">·</span>
                  <span className="text-zinc-500 hidden xl:inline">
                    {cityCount.toLocaleString()} cities
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Filters & Map Style Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { id: "all", label: "All" },
                { id: "real", label: "Real" },
                { id: "calculated", label: "Calculated" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceFilter(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  sourceFilter === opt.id
                    ? opt.id === "calculated"
                      ? "bg-amber-600/30 text-amber-200"
                      : opt.id === "real"
                        ? "bg-emerald-600/30 text-emerald-200"
                        : "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { id: "all", label: "All Media" },
                { id: "video", label: "Videos" },
                { id: "photo", label: "Photos" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMediaFilter(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  mediaFilter === opt.id
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { id: "dark", label: "Dark" },
                { id: "atlas", label: "Atlas" },
                { id: "blueprint", label: "Blueprint" },
                { id: "real", label: "Real World" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapTheme(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  mapTheme === opt.id
                    ? opt.id === "real"
                      ? "bg-emerald-600/35 text-emerald-100"
                      : "bg-blue-600/30 text-blue-200"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setIs3DGlobe((v) => !v);
              setHoverInfo(null);
            }}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors border ${
              is3DGlobe
                ? "bg-indigo-600/35 border-indigo-400/75 text-indigo-100"
                : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800"
            }`}
            title="Toggle realistic 3D Earth globe view"
          >
            <Box className="w-3.5 h-3.5 text-indigo-300" />
            <span>3D</span>
          </button>

          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setPinDisplayMode("pins")}
              className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                pinDisplayMode === "pins" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="Show map locations as classic pins"
            >
              Pins
            </button>
            <button
              type="button"
              onClick={() => setPinDisplayMode("thumbnails")}
              className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                pinDisplayMode === "thumbnails"
                  ? "bg-emerald-600/30 text-emerald-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="Show map locations as framed memory thumbnails"
            >
              Thumbs
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleRotateThumbs}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors border ${
              rotateThumbnails
                ? "bg-emerald-500/25 border-emerald-400/70 text-emerald-100"
                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
            }`}
            title="Rotate map thumbnails through their pictures every 1.5s (hover opens with the shown picture first)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rotateThumbnails ? "text-emerald-300 animate-spin" : "text-zinc-400"}`} style={rotateThumbnails ? { animationDuration: "6s" } : undefined} />
            <span className="hidden xl:inline">Rotate</span>
          </button>

          <div className="relative flex items-center">
            <button
              type="button"
              onClick={handleToggleAnimateTour}
              className={`flex items-center gap-1 px-2 py-1 rounded-l-lg text-[11px] font-medium cursor-pointer transition-colors border ${
                animateThumbnails
                  ? "bg-amber-500/25 border-amber-400/70 text-amber-100"
                  : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
              title={`Cycle Thumbnails (${MAP_CYCLE_STYLE_META[cycleSettings.style].label} · ${cycleSettings.holdSec}s hold — zoom into any city or country for a mini memory show)`}
            >
              <Sparkles className={`w-3.5 h-3.5 ${animateThumbnails ? "text-amber-300 animate-pulse" : "text-zinc-400"}`} />
              <span className="hidden xl:inline">Cycle Thumbnails</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandPopoverOpen(false);
                setAnimatePopoverOpen((v) => !v);
              }}
              className={`px-1.5 py-1 rounded-r-lg border-y border-r cursor-pointer transition-colors ${
                animatePopoverOpen
                  ? "bg-amber-500/35 border-amber-400/80 text-white"
                  : animateThumbnails
                    ? "bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/30"
                    : "bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
              title="Cycle Thumbnails settings (Presentation styles, order, video snippets, gentle enlargement)"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            {animatePopoverOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setAnimatePopoverOpen(false)}
                />
                <div
                  className="fixed left-1/2 -translate-x-1/2 top-[96px] z-50 w-[min(1040px,calc(100vw-24px))] max-h-[calc(100vh-112px)] overflow-y-auto rounded-2xl bg-zinc-950/97 border border-zinc-700/90 shadow-[0_24px_60px_rgba(0,0,0,0.9)] backdrop-blur-md p-4 space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span className="text-xs font-semibold text-zinc-100">
                        Cycle Thumbnails Settings
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAnimatePopoverOpen(false)}
                      className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <MapCycleThumbnailsSettingsPanel compact />
                </div>
              </>
            )}
          </div>

          <div className="relative flex items-center">
            <button
              type="button"
              onClick={handleToggleExpandOnHover}
              className={`flex items-center gap-1 px-2 py-1 rounded-l-lg text-[11px] font-medium cursor-pointer transition-colors border ${
                expandOnHover
                  ? "bg-cyan-500/25 border-cyan-400/70 text-cyan-100"
                  : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
              title={
                expandOnHover
                  ? expandSettings.groupExpandMode === "click"
                    ? "Click-to-expand thumbnails enabled (click to disable)"
                    : `Hover-to-expand thumbnails enabled (hold ${expandSettings.groupExpandDelayMs}ms; click to disable)`
                  : "Thumbnail expansion disabled (click to enable)"
              }
            >
              <Maximize2 className={`w-3.5 h-3.5 ${expandOnHover ? "text-cyan-300" : "text-zinc-400"}`} />
              <span className="hidden xl:inline">Expand</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAnimatePopoverOpen(false);
                setExpandPopoverOpen((v) => !v);
              }}
              className={`px-1.5 py-1 rounded-r-lg border-y border-r cursor-pointer transition-colors ${
                expandPopoverOpen
                  ? "bg-cyan-500/35 border-cyan-400/80 text-white"
                  : expandOnHover
                    ? "bg-cyan-500/15 border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30"
                    : "bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
              title="Expansion & big preview settings (cover rules, delays, click mode, high-res)"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            {expandPopoverOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setExpandPopoverOpen(false)}
                />
                <div
                  className="fixed left-1/2 -translate-x-1/2 top-[96px] z-50 w-[min(960px,calc(100vw-24px))] max-h-[calc(100vh-112px)] overflow-y-auto rounded-2xl bg-zinc-950/97 border border-zinc-700/90 shadow-[0_24px_60px_rgba(0,0,0,0.9)] backdrop-blur-md p-4 space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
                    <div className="flex items-center gap-2">
                      <Maximize2 className="w-4 h-4 text-cyan-400" />
                      <span className="text-xs font-semibold text-zinc-100">
                        Expand &amp; Preview Settings
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandPopoverOpen(false)}
                      className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <MapExpandSettingsPanel compact />
                </div>
              </>
            )}
          </div>

          <div className="hidden lg:flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { key: "showRoads", label: "Roads" },
                { key: "showUrban", label: "Cities" },
                { key: "showLabels", label: "Labels" },
                { key: "showGrid", label: "Grid" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => toggleLayer(opt.key)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  layerOptions[opt.key]
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
                title={`Toggle ${opt.label.toLowerCase()} layer`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setInteractionMode((m) => (m === "box-zoom" ? "pan" : "box-zoom"))
            }
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors border ${
              interactionMode === "box-zoom"
                ? "bg-sky-600/35 border-sky-400/75 text-sky-100"
                : "bg-zinc-800 hover:bg-zinc-700 border-transparent text-zinc-200"
            }`}
            title="Drag a box on the map to zoom to that area (or hold Shift + Drag)"
          >
            <BoxSelect className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Box Zoom</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (interactionMode === "polygon") {
                if (polygonPts.length >= 3) {
                  setIsPolygonClosed(true);
                  fitSeqRef.current += 1;
                  setFitTarget({ points: polygonPts, seq: fitSeqRef.current });
                }
                setInteractionMode("pan");
              } else {
                setPolygonPts([]);
                setIsPolygonClosed(false);
                setInteractionMode("polygon");
              }
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors border ${
              interactionMode === "polygon" || (isPolygonClosed && polygonPts.length >= 3)
                ? "bg-emerald-600/30 border-emerald-400/75 text-emerald-100"
                : "bg-zinc-800 hover:bg-zinc-700 border-transparent text-zinc-200"
            }`}
            title="Draw an editable polygon boundary to filter media inside it"
          >
            <Hexagon className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">
              {interactionMode === "polygon"
                ? "Drawing..."
                : isPolygonClosed && polygonPts.length >= 3
                  ? `Polygon (${polygonPts.length})`
                  : "Polygon"}
            </span>
          </button>

          <button
            type="button"
            onClick={fitAllPoints}
            disabled={clusters.length === 0}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
            title="Fit all visible pins in view"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Fit All</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (locationPickerSession) {
                setLocationPickerSession(null);
                return;
              }
              const target =
                selectedPoint?.video ||
                visibleListPoints[0]?.video ||
                filteredPoints[0]?.video ||
                videosRef.current[0] ||
                null;
              if (target) {
                startLocationPicker(
                  [target],
                  selectedPoint?.coords || visibleListPoints[0]?.coords || null,
                  selectedCluster?.items.map((it) => it.video) || [],
                );
              } else {
                showAppToast({
                  variant: "info",
                  title: "Pick / Move GPS Pin",
                  message: "Select or right-click any media item first to adjust its GPS pin.",
                });
              }
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors border ${
              locationPickerSession
                ? "bg-sky-600/35 border-sky-400/80 text-sky-100"
                : "bg-zinc-800 hover:bg-zinc-700 border-transparent text-zinc-200"
            }`}
            title="Pick / Move GPS Pin directly on this Map view"
          >
            <Crosshair className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Pick Pin</span>
          </button>

          {onOpenCalculatedGpsSettings && (
            <button
              type="button"
              onClick={onOpenCalculatedGpsSettings}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
              title={`Calculated GPS: ${calculatedGpsSettings.enabled ? `ON (${calculatedGpsSettings.maxHours}h, ${calculatedGpsSettings.maxFolderSteps} step${calculatedGpsSettings.maxFolderSteps === 1 ? "" : "s"})` : "OFF"}`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">GPS Rules</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => enterFullscreen(false)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
            title="Expand map to Full Screen"
          >
            <Maximize2 className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden md:inline">Full Screen</span>
          </button>

          {onUndockMap && (
            <button
              type="button"
              onClick={isMapUndocked ? onRedockMap : onUndockMap}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                isMapUndocked
                  ? "bg-emerald-600/25 border-emerald-500/60 text-emerald-200 hover:bg-emerald-600/35"
                  : "bg-zinc-800 hover:bg-zinc-700 border-transparent text-zinc-200"
              }`}
              title={
                isMapUndocked
                  ? "Move the map back into the main window"
                  : "Move the map to its own window, on any screen. The main window becomes the map player."
              }
            >
              <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden md:inline">{isMapUndocked ? "Redock" : "Undock"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenCastModal}
            className={`relative flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
              activeCastDevice
                ? "bg-blue-600/85 border-blue-400 text-white shadow-[0_0_12px_rgba(59,130,246,0.45)]"
                : "bg-zinc-800 hover:bg-zinc-700 border-transparent text-zinc-200"
            }`}
            title={
              activeCastDevice
                ? `Casting to ${activeCastDevice.name} (Click to control)`
                : "Cast entire app, Map, or Discovery Mode to Chromecast, DLNA, Roku, or Kodi"
            }
          >
            <Cast className={`w-3.5 h-3.5 ${activeCastDevice ? "text-white" : "text-blue-400"}`} />
            <span className="hidden md:inline">{activeCastDevice ? "Casting" : "Cast"}</span>
            {activeCastDevice && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>

          {screensaverActive ? (
            <div className="flex items-center gap-1 bg-zinc-950 border border-emerald-500/40 rounded-lg p-0.5">
              <MemoryShowBackButtons onGoBack={showGoBack} />
              <button
                type="button"
                onClick={() => setScreensaverPaused((p) => !p)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                title={screensaverPaused ? "Resume Memory Show" : "Pause Memory Show"}
              >
                {screensaverPaused ? (
                  <Play className="w-3.5 h-3.5" />
                ) : (
                  <Pause className="w-3.5 h-3.5" />
                )}
                <span>{screensaverPaused ? "Resume" : "Pause"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHistoryPanelOpen((o) => !o);
                  setHistoryExpanded(false);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  historyPanelOpen
                    ? "bg-sky-600/35 text-sky-100"
                    : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                }`}
                title="View Memory Show history"
              >
                <History className="w-3.5 h-3.5 text-sky-300" />
                <span className="hidden sm:inline">History</span>
                {screensaverHistory.length > 0 && (
                  <span className="text-[9.5px] font-mono opacity-80">
                    ({screensaverHistory.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={showNextMemory}
                className="p-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                title="Next memory"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <select
                value={screensaverPace}
                onChange={(e) => {
                  setScreensaverPace(e.target.value as ScreensaverPace);
                  e.target.blur(); // so that the hot keys work again
                }}
                className="bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-md px-1.5 py-1 text-[10.5px] cursor-pointer outline-none"
                title="Memory Show mode and pace"
              >
                <option value="slow">Slow</option>
                <option value="medium">Medium</option>
                <option value="brisk">Brisk</option>
                <option value="discovery">Discovery Mode</option>
              </select>
              <button
                type="button"
                onClick={stopScreensaver}
                className="p-1 rounded-md bg-zinc-800 hover:bg-red-600/80 text-zinc-200 hover:text-white cursor-pointer"
                title="Stop Memory Show"
              >
                <Square className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => enterFullscreen(true, false)}
              disabled={filteredPoints.length === 0}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-sky-600 hover:from-emerald-500 hover:to-sky-500 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer transition-colors shadow"
              title="Launch Full Screen World View Memory Map Screensaver"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Memory Show</span>
            </button>
          )}
        </div>
      </div>
      )}

      {/* Main Split Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Sidebar: City Jump + Album Filter Checkboxes + Explorer/Age Search + Filmstrip/Thumb List */}
        {!isFullscreen && sidebarOpen && (
          <div
            className="relative shrink-0 h-full min-h-0 overflow-hidden bg-zinc-900/95 border-r border-zinc-800 flex flex-col"
            style={{ width: sidebarWidth }}
          >
            {/* Right-edge draggable resize handle (Update 4) */}
            <div
              onPointerDown={handleStartSidebarResize}
              className="absolute top-0 -right-1 w-2 h-full cursor-col-resize z-20 hover:bg-sky-500/40 active:bg-sky-400/60 transition-colors"
              title="Drag to resize left panel (widen with Filmstrip OFF for compact 1-line rows)"
            />
            <div className="p-2.5 border-b border-zinc-800 space-y-2 shrink-0">
              {/* 1. Dedicated City Search with Auto-Zoom */}
              <div className="relative">
                <MapPin className="w-3.5 h-3.5 text-blue-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && gpsMatch) {
                      e.preventDefault();
                      prevCityQueryRef.current = cityQuery;
                      handleJumpToGps(gpsMatch);
                    } else if (e.key === "Enter" && cityMatches.length > 0) {
                      e.preventDefault();
                      handleJumpToCity(cityMatches[0].city);
                    }
                  }}
                  placeholder="City or GPS (Paris, or 35.6251, 139.7753)..."
                  title="Type a city, or GPS coordinates in any common style: 35.625167° N, 139.775361° E, or 35°37'30.6&quot;N 139°46'31.3&quot;E, or a Google Maps link"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500/70"
                />
                {cityQuery && (
                  <button
                    type="button"
                    onClick={() => setCityQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    title="Clear city search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {gpsMatch && (
                <button
                  type="button"
                  onClick={() => {
                    prevCityQueryRef.current = cityQuery;
                    handleJumpToGps(gpsMatch);
                  }}
                  className="w-full text-left px-2.5 py-1.5 bg-zinc-950 border border-red-500/40 rounded-lg hover:bg-red-950/30 transition-colors cursor-pointer flex items-center gap-1.5 text-[11.5px] text-zinc-100"
                  title="Go to this position"
                >
                  <Crosshair className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  <span className="font-mono tabular-nums truncate">
                    {gpsMatch.lat.toFixed(6)}, {gpsMatch.lng.toFixed(6)}
                  </span>
                </button>
              )}

              {/* Instant City Search Results Dropdown */}
              {cityMatches.length > 0 && (
                <div className="bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden max-h-44 overflow-y-auto divide-y divide-zinc-800/70">
                  {cityMatches.map(({ city, nearbyCount }, idx) => (
                    <button
                      key={`${city.name}-${city.lng}-${city.lat}-${idx}`}
                      type="button"
                      onClick={() => handleJumpToCity(city)}
                      className="w-full text-left px-2.5 py-1.5 hover:bg-blue-950/40 transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Crosshair className="w-3 h-3 text-blue-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-medium text-zinc-100 truncate">
                            {city.name}
                          </div>
                          <div className="text-[9.5px] text-zinc-500 truncate">
                            {city.state && city.state !== city.name
                              ? `${city.state}, ${city.country}`
                              : city.country}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[9.5px] font-mono shrink-0 tabular-nums px-1.5 py-0.5 rounded ${
                          nearbyCount > 0
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "text-zinc-500"
                        }`}
                      >
                        {nearbyCount > 0 ? `${nearbyCount} pin${nearbyCount === 1 ? "" : "s"}` : `${city.lat.toFixed(1)},${city.lng.toFixed(1)}`}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* 2. Powerful Media / Folder Search + File Search Guide + Age Search */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter media/folders (e.g. pizza, ext:mp4)..."
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-6 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/60"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      title="Clear filter"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowAgeSearch(true)}
                  className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0 ${
                    isAgeSearchActive
                      ? "bg-amber-600/30 border-amber-500/60 text-amber-200"
                      : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                  }`}
                  title="Age Search filter"
                >
                  <Hourglass className="w-3 h-3" />
                  <span>Age</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdvancedFilter(true)}
                  className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0 ${
                    isAdvFilterActive
                      ? "bg-emerald-600/30 border-emerald-500/70 text-emerald-200"
                      : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                  }`}
                  title="Advanced Map Filter (Folders, Date Ranges, Years, Months, Dawn/Dusk, Resolution, FPS, Bitrate, Camera Type)"
                >
                  <Filter className="w-3 h-3" />
                  <span>Filter{isAdvFilterActive ? ` (${activeAdvRuleCount})` : ""}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSearchHelp(true)}
                  className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer transition-colors shrink-0"
                  title="File Search Guide & Windows Explorer Operators"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              </div>

              {isAgeSearchActive && (
                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-amber-950/40 border border-amber-500/30 text-[10px] text-amber-200">
                  <span className="truncate">
                    Age Filter ON ({ageSearchConfig.ranges.length} range
                    {ageSearchConfig.ranges.length === 1 ? "" : "s"})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...ageSearchConfig, enabled: false };
                      setAgeSearchConfig(next);
                      saveAgeSearchConfig(next);
                    }}
                    className="text-amber-300 hover:text-white cursor-pointer shrink-0"
                    title="Clear Age filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {hasActiveMapAdvancedFilter(advancedFilter) && (
                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-emerald-950/45 border border-emerald-500/35 text-[10px] text-emerald-200">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedFilter(true)}
                    className="truncate text-left hover:underline cursor-pointer flex-1 min-w-0"
                    title="Click to edit Advanced Map Filter"
                  >
                    Adv: {activeAdvSummaryChips.join(" · ")}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateAdvancedFilter({ ...DEFAULT_MAP_ADVANCED_FILTER })}
                    className="text-emerald-300 hover:text-white cursor-pointer shrink-0"
                    title="Clear Advanced Map Filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* 3. Resizable Pop-Up Filter Buttons: Albums & Cities (Update 7) */}
              <div className="grid grid-cols-2 gap-1.5">
                {localAlbums.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAlbumsDrawerOpen(true)}
                    className="px-2 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950/80 hover:bg-zinc-900 hover:border-emerald-500/50 flex items-center justify-between gap-1 text-[11px] text-zinc-200 cursor-pointer transition-colors min-w-0"
                    title={`Open resizable Albums filter (${gpsScan.checked.toLocaleString()}/${gpsScan.total.toLocaleString()} GPS checked)`}
                  >
                    <span className="flex items-center gap-1.5 font-medium truncate">
                      <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">
                        Albums{" "}
                        {selectedAlbumIds === null
                          ? `(${localAlbums.length})`
                          : `(${selectedAlbumCount}/${localAlbums.length})`}
                      </span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCitiesModalOpen(true)}
                  className={`px-2 py-1.5 rounded-lg border bg-zinc-950/80 hover:bg-zinc-900 hover:border-sky-500/50 flex items-center justify-between gap-1 text-[11px] text-zinc-200 cursor-pointer transition-colors min-w-0 ${
                    selectedCityNames !== null
                      ? "border-sky-500/60 bg-sky-950/30 text-sky-100"
                      : "border-zinc-800"
                  } ${localAlbums.length === 0 ? "col-span-2" : ""}`}
                  title="Open resizable Cities filter with counts and drag-box multi-select"
                >
                  <span className="flex items-center gap-1.5 font-medium truncate">
                    <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">
                      Cities{" "}
                      {selectedCityNames === null
                        ? `(${cityFilterItems.length})`
                        : `(${selectedCityNames.size}/${cityFilterItems.length})`}
                    </span>
                  </span>
                </button>
              </div>

              {/* Split Actions Row: Open in Map Player (Left) | Open in Memory Show (Right) for Filtered Media */}
              {listPoints.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5">
                  {(mapPlayerHostProps || onOpenFilteredAsAlbum) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (mapPlayerHostProps) {
                          launchMapPlayerStitch({
                            points: listPoints,
                            focusPoint: listPoints[0],
                            offsetSec: 0,
                            title: `Map Player (${listPoints.length.toLocaleString()} filtered)`,
                            sourceListKey: `filtered_${listPoints.length}_${listPoints[0]?.video.id || ""}_${listPoints[listPoints.length - 1]?.video.id || ""}`,
                          });
                          return;
                        }
                        if (!onOpenFilteredAsAlbum) return;
                        const snapshot = buildMapFilterSnapshotForPoints(listPoints);
                        onOpenFilteredAsAlbum(
                          listPoints.map((p) => p.video),
                          snapshot,
                          listPoints.map((p) => ({
                            video: p.video,
                            coords: p.coords,
                            isCalculated: p.isCalculated,
                            locationName: p.locationLabel || null,
                          })),
                        );
                      }}
                      className="px-2 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-[10.5px] font-semibold flex items-center justify-center gap-1 shadow-sm cursor-pointer transition-colors min-w-0"
                      title="Open all filtered items as a temporary stitched session inside the embedded Map Player (you can save it as a permanent album with Save Stitch as Album)"
                    >
                      <Play className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Open in Map Player ({listPoints.length.toLocaleString()})
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => enterFullscreen(true, true)}
                    className={`${
                      onOpenFilteredAsAlbum ? "" : "col-span-2"
                    } px-2 py-1.5 rounded-lg bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-[10.5px] font-semibold flex items-center justify-center gap-1 shadow-sm cursor-pointer transition-colors min-w-0`}
                    title={`Launch Memory Show playing only these ${listPoints.length.toLocaleString()} filtered memories`}
                  >
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Open in Memory Show</span>
                  </button>
                </div>
              )}

              {/* 4. Area Toggle + Filmstrip + List/Thumbnail Toggles */}
              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setFilterToViewport((v) => !v)}
                    className={`px-2 py-1 rounded-md border text-[10px] font-medium cursor-pointer transition-colors ${
                      filterToViewport
                        ? "bg-blue-600/30 border-blue-500/60 text-blue-200"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                    title="Show only media located inside the visible map area"
                  >
                    This Area
                  </button>
                  <label
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-medium cursor-pointer transition-colors ${
                      showFilmstrip
                        ? "bg-emerald-600/25 border-emerald-500/50 text-emerald-200"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                    title="Toggle filmstrip previews (click filmstrip to play in popup viewer)"
                  >
                    <input
                      type="checkbox"
                      checked={showFilmstrip}
                      onChange={(e) => setShowFilmstrip(e.target.checked)}
                      className="sr-only"
                    />
                    <Film className="w-3 h-3" />
                    <span>Filmstrip</span>
                  </label>
                </div>

                <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-md p-0.5">
                  <button
                    type="button"
                    onClick={() => setListViewMode("list")}
                    className={`p-1 rounded cursor-pointer ${
                      listViewMode === "list"
                        ? "bg-zinc-800 text-white"
                        : "text-zinc-500 hover:text-zinc-200"
                    }`}
                    title="List view"
                  >
                    <ListIcon className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setListViewMode("thumbnail")}
                    className={`p-1 rounded cursor-pointer ${
                      listViewMode === "thumbnail"
                        ? "bg-zinc-800 text-white"
                        : "text-zinc-500 hover:text-zinc-200"
                    }`}
                    title="Thumbnail view"
                  >
                    <LayoutGrid className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                <span>
                  {visibleListPoints.length.toLocaleString()}
                  {visibleListPoints.length < listPoints.length ||
                  (filterToViewport && listPoints.length !== filteredPoints.length)
                    ? ` of ${listPoints.length.toLocaleString()}`
                    : ""}{" "}
                  shown · {clusters.length.toLocaleString()} pin{clusters.length === 1 ? "" : "s"}
                </span>
                <span className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    Real
                  </span>
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    Calc
                  </span>
                </span>
              </div>
            </div>

            {/* Area Media List (Virtualized for 330k+ libraries) */}
            <div className="flex-1 min-h-0 w-full relative overflow-hidden">
              {listPoints.length === 0 ? (
                <div className="text-center py-8 px-4 text-xs text-zinc-500 space-y-2">
                  <Compass className="w-7 h-7 mx-auto text-zinc-600" />
                  <p className="font-medium text-zinc-400">No plotted media match.</p>
                  <p className="text-[11px] leading-relaxed">
                    {filterToViewport
                      ? "No geotagged media found in the current map area. Zoom out or turn off 'This Area'."
                      : isMapBuilding
                        ? "Building World Map pins in non-blocking background chunks..."
                        : activePoolCount === 0
                          ? "Select at least one album above or open an album so GPS data can load."
                          : !calculatedGpsSettings.enabled && realCount === 0
                            ? "No embedded GPS metadata found yet. Background GPS scanning is checking your albums."
                            : "Adjust your album filter, search query, or Age filter above."}
                  </p>
                </div>
              ) : listViewMode === "thumbnail" ? (
                <Virtuoso
                  key="map-virtuoso-thumb"
                  ref={listVirtuosoRef}
                  restoreStateFrom={restoredListState}
                  isScrolling={handleListScrolling}
                  style={{ height: "100%", width: "100%" }}
                  totalCount={thumbRowCount}
                  overscan={240}
                  context={listFooterContext}
                  components={MAP_LIST_VIRTUOSO_COMPONENTS}
                  itemContent={(rowIdx) => {
                    const start = rowIdx * thumbCols;
                    const rowSlice = visibleListPoints.slice(start, start + thumbCols);
                    return (
                      <div
                        className={`grid gap-1.5 px-2 py-0.75 ${
                          thumbCols === 3 ? "grid-cols-3" : "grid-cols-2"
                        }`}
                      >
                        {rowSlice.map((pt) => {
                          const isSelected = selectedPoint?.video.id === pt.video.id;
                          const matchingAlbums = resolveMatchingAlbums(pt);
                          return (
                            <div
                              key={pt.video.id}
                              onClick={() => handleSelectPoint(pt)}
                              onContextMenu={(e) => handleOpenPointContextMenu(e, pt, { isInList: true })}
                              className={`min-w-0 rounded-lg border overflow-hidden cursor-pointer transition-colors flex flex-col ${
                                isSelected
                                  ? pt.isCalculated
                                    ? "bg-amber-950/40 border-amber-500/70"
                                    : "bg-emerald-950/40 border-emerald-500/70"
                                  : "bg-zinc-950/80 border-zinc-800/90 hover:border-zinc-700"
                              }`}
                            >
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  launchMapPlayerStitch({
                                    points: listPoints,
                                    focusPoint: pt,
                                    offsetSec: 0,
                                    title: `Map Player (${listPoints.length.toLocaleString()} items)`,
                                    sourceListKey: `filtered_${listPoints.length}_${listPoints[0]?.video.id || ""}_${listPoints[listPoints.length - 1]?.video.id || ""}`,
                                  });
                                }}
                                className="relative h-20 bg-zinc-900 flex items-center justify-center overflow-hidden group/th"
                                title="Play stitched timeline starting at this item in Map Player"
                              >
                                <MapSidebarThumb video={pt.video} isPhotoItem={pt.isPhotoItem} />
                                {!pt.isPhotoItem && <VideoTriangle className="group-hover/th:opacity-0" />}
                                <span
                                  className={`absolute top-1 right-1 text-[8.5px] font-mono px-1 rounded bg-black/80 ${
                                    pt.isCalculated ? "text-amber-300" : "text-emerald-300"
                                  }`}
                                >
                                  {pt.isCalculated ? "Calc" : "Real"}
                                </span>
                                <div className="absolute inset-0 bg-black/0 group-hover/th:bg-black/35 flex items-center justify-center transition-colors">
                                  <Play className="w-5 h-5 text-white opacity-0 group-hover/th:opacity-100" />
                                </div>
                              </div>
                              <div className="p-1.5 space-y-1 flex-1 flex flex-col justify-between">
                                <div className="text-[10.5px] font-semibold text-zinc-100 truncate" title={pt.video.name}>
                                  {pt.video.name}
                                </div>
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      launchMapPlayerStitch({
                                        points: listPoints,
                                        focusPoint: pt,
                                        offsetSec: 0,
                                        title: `Map Player (${listPoints.length.toLocaleString()} items)`,
                                        sourceListKey: `filtered_${listPoints.length}_${listPoints[0]?.video.id || ""}_${listPoints[listPoints.length - 1]?.video.id || ""}`,
                                      });
                                    }}
                                    className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[9.5px] font-semibold cursor-pointer"
                                  >
                                    <Play className="w-2.5 h-2.5" />
                                    <span>Play</span>
                                  </button>
                                  <OpenInAlbumButton
                                    matchingAlbums={matchingAlbums}
                                    onPickAlbum={(alb) => handleOpenInAlbumAction(alb, pt.video, 0)}
                                    compact
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }}
                />
              ) : (
                <Virtuoso
                  key="map-virtuoso-list"
                  ref={listVirtuosoRef}
                  restoreStateFrom={restoredListState}
                  isScrolling={handleListScrolling}
                  style={{ height: "100%", width: "100%" }}
                  data={visibleListPoints}
                  overscan={260}
                  context={listFooterContext}
                  components={MAP_LIST_VIRTUOSO_COMPONENTS}
                  computeItemKey={(_, pt) => pt.video.id}
                  itemContent={(_, pt) => {
                    const isSelected = selectedPoint?.video.id === pt.video.id;
                    const coordText = formatGpsForGoogleMaps(pt.coords) || "";
                    const matchingAlbums = resolveMatchingAlbums(pt);
                    const useCompactSingleLine = !showFilmstrip && sidebarWidth >= 520;

                    if (useCompactSingleLine) {
                      return (
                        <div className="px-2 py-0.75">
                          <div
                            onClick={() => handleSelectPoint(pt)}
                            onContextMenu={(e) => handleOpenPointContextMenu(e, pt, { isInList: true })}
                            className={`w-full px-2 py-1 rounded-lg border transition-colors cursor-pointer flex items-center gap-2 text-[11px] min-w-0 ${
                              isSelected
                                ? pt.isCalculated
                                  ? "bg-amber-950/40 border-amber-500/60"
                                  : "bg-emerald-950/40 border-emerald-500/60"
                                : "bg-zinc-950/70 border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-900"
                            }`}
                          >
                            {pt.isPhotoItem ? (
                              <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <VideoIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            )}
                            <span
                              className="font-semibold text-zinc-100 truncate min-w-0 flex-[1.2]"
                              title={pt.video.name}
                            >
                              {pt.video.name}
                            </span>
                            <span className="text-zinc-400 truncate flex-1 min-w-0 flex items-center gap-1">
                              {pt.geo.isOcean ? (
                                <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
                              ) : (
                                <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                              )}
                              <span className="truncate">{pt.locationLabel || coordText}</span>
                            </span>
                            <span
                              className={`text-[9.5px] font-mono font-semibold shrink-0 ${
                                pt.isCalculated ? "text-amber-400" : "text-emerald-400"
                              }`}
                            >
                              {pt.isCalculated ? "Calc" : "Real"}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                launchMapPlayerStitch({
                                  points: listPoints,
                                  focusPoint: pt,
                                  offsetSec: 0,
                                  title: `Map Player (${listPoints.length.toLocaleString()} items)`,
                                  sourceListKey: `filtered_${listPoints.length}_${listPoints[0]?.video.id || ""}_${listPoints[listPoints.length - 1]?.video.id || ""}`,
                                });
                              }}
                              className="inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[9.5px] font-semibold cursor-pointer shrink-0"
                              title="Play in Map Player"
                            >
                              <Play className="w-2.5 h-2.5" />
                              <span>Play</span>
                            </button>
                            <OpenInAlbumButton
                              matchingAlbums={matchingAlbums}
                              onPickAlbum={(alb) => handleOpenInAlbumAction(alb, pt.video, 0)}
                              compact
                            />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="px-2 py-0.75">
                        <div
                          onClick={() => handleSelectPoint(pt)}
                          onContextMenu={(e) => handleOpenPointContextMenu(e, pt, { isInList: true })}
                          className={`w-full text-left p-2 rounded-xl border transition-colors cursor-pointer ${
                            isSelected
                              ? pt.isCalculated
                                ? "bg-amber-950/40 border-amber-500/60"
                                : "bg-emerald-950/40 border-emerald-500/60"
                              : "bg-zinc-950/70 border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-900"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {pt.isPhotoItem ? (
                                <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <VideoIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                              )}
                              <span className="text-xs font-semibold text-zinc-100 truncate">
                                {pt.video.name}
                              </span>
                            </div>
                            <span
                              className={`text-[9.5px] font-mono font-semibold shrink-0 ${
                                pt.isCalculated ? "text-amber-400" : "text-emerald-400"
                              }`}
                            >
                              {pt.isCalculated ? "Calc" : "Real"}
                            </span>
                          </div>

                          <div className="mt-1 flex items-center gap-1 text-[10.5px] text-zinc-300 min-w-0">
                            {pt.geo.isOcean ? (
                              <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
                            ) : (
                              <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                            )}
                            <span className="truncate">{pt.locationLabel || coordText}</span>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-2 text-[9.5px] font-mono text-zinc-500">
                            <span className="truncate tabular-nums">{coordText}</span>
                            {pt.isCalculated && pt.calcMatch && (
                              <span className="text-amber-400/90 shrink-0">
                                {pt.calcMatch.folderSteps} step{pt.calcMatch.folderSteps === 1 ? "" : "s"} ·{" "}
                                {formatTimeDeltaShort(pt.calcMatch.timeDiffMs)}
                              </span>
                            )}
                          </div>

                          {showFilmstrip && (
                            <MapItemFilmstrip
                              video={pt.video}
                              isPhotoItem={pt.isPhotoItem}
                              onPlayOffset={(offsetSec) =>
                                launchMapPlayerStitch({
                                  points: listPoints,
                                  focusPoint: pt,
                                  offsetSec,
                                  title: `Map Player (${listPoints.length.toLocaleString()} items)`,
                                  sourceListKey: `filtered_${listPoints.length}_${listPoints[0]?.video.id || ""}_${listPoints[listPoints.length - 1]?.video.id || ""}`,
                                })
                              }
                            />
                          )}

                          <div className="mt-1.5 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                launchMapPlayerStitch({
                                  points: listPoints,
                                  focusPoint: pt,
                                  offsetSec: 0,
                                  title: `Map Player (${listPoints.length.toLocaleString()} items)`,
                                  sourceListKey: `filtered_${listPoints.length}_${listPoints[0]?.video.id || ""}_${listPoints[listPoints.length - 1]?.video.id || ""}`,
                                });
                              }}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-semibold cursor-pointer"
                              title="Play in Map Player"
                            >
                              <Play className="w-2.5 h-2.5" />
                              <span>Play</span>
                            </button>
                            <OpenInAlbumButton
                              matchingAlbums={matchingAlbums}
                              onPickAlbum={(alb) => handleOpenInAlbumAction(alb, pt.video, 0)}
                              compact
                            />
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
              )}
            </div>
          </div>
        )}

        {/* Map Viewport: 2D Offline/Real-World Vector Map OR Lazy-Loaded 3D Earth Globe */}
        <div ref={mapViewportRef} className="flex-1 min-w-0 h-full min-h-0 relative">
          <MapBuildingOverlay
            state={mapBuildProgress}
            versionLabel={appDisplayVersion}
            onToggleMinimize={() =>
              setMapBuildProgress((prev) => ({ ...prev, isMinimized: !prev.isMinimized }))
            }
            onRetry={() => setManualBuildSeq((s) => s + 1)}
          />
          {is3DGlobe ? (
            <React.Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center bg-[#020612] text-zinc-300 text-sm font-mono">
                  Loading 3D Earth Globe...
                </div>
              }
            >
              <WorldGlobe3DCanvas
                key={mapCanvasEpoch}
                theme={mapTheme}
                clusters={canvasClusters}
                selectedClusterKey={selectedClusterKey}
                onSelectCluster={handleSelectMapCluster}
            onContextMenuCluster={handleClusterContextMenu}
            onPlayGroup={handlePlayThumbnail}
            hasClusterVideo={hasClusterVideo}
                cameraTarget={cameraTarget}
                initialOrbit={savedMapSession.globeOrbit}
                onOrbitSave={(orbit) => {
                  savedMapSession.globeOrbit = orbit;
                }}
                pinDisplayMode={pinDisplayMode}
                animateThumbnails={effectiveRotateThumbnails}
                thumbTick={thumbTick}
                getClusterThumbUrl={getClusterThumbUrl}
                visibleThumbsGetterRef={visibleThumbsGetterRef}
                onHoverClusterChange={(payload) => {
                  if (!payload) {
                    setHoverInfo(null);
                    return;
                  }
                  setHoverInfo({
                    members: [payload.cluster],
                    itemCount: payload.cluster.itemCount,
                    primaryLabel: payload.cluster.primaryLabel,
                    primarySubLabel: payload.cluster.primarySubLabel,
                    x: payload.x,
                    y: payload.y,
                    width: payload.width,
                    height: payload.height,
                    thumbRect: payload.thumbRect,
                    allThumbRects: payload.allThumbRects,
                  });
                }}
                arcFrom={screensaverArc.from}
                arcTo={screensaverArc.to}
                arcIsFlight={Boolean(screensaverArc.isFlight)}
                arcFlightDurationMs={screensaverArc.durationMs || 2600}
                activePulseCoords={screensaverPulseCoords ?? (screensaverActive ? null : gpsMatch)}
                onActivePulseScreenPos={(pos) => {
                  pulseScreenPosRef.current = pos;
                }}
                slowAutoRotate={isFullscreen && !screensaverActive}
                onMapMoveOrZoomOut={handleMapMoveOrZoomOut}
                renderSelectedPopup={({ x, y }) => {
                  if (!selectedCluster || !selectedPoint || !isMapShown) return null;
                  const thumbUrl = getCachedMapThumbUrl(selectedPoint.video) || thumbnailCache.get(selectedPoint.video.id) || null;
                  const matchingAlbums = resolveMatchingAlbums(selectedPoint);
                  const det = getCachedMediaDetails(selectedPoint.video);
                  void selectedDetailsTick;
                  const res = formatMediaResolution(det?.width, det?.height);
                  const sz = selectedPoint.video.size || (selectedPoint.video.file as any)?.size || det?.sizeBytes || 0;
                  return (
                    <MapInfoCard
                      x={x}
                      y={y}
                      width={316}
                      onContextMenu={(e) => handleOpenPointContextMenu(e, selectedPoint)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {selectedPoint.video.name}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className={selectedPoint.isCalculated ? "text-amber-400" : "text-emerald-400"}>
                              {selectedPoint.isCalculated ? "Calc GPS" : "Real GPS"}
                            </span>
                            {selectedPoint.timestampMs > 0 && (
                              <>
                                <span>·</span>
                                <span>{new Date(selectedPoint.timestampMs).toLocaleDateString()}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedClusterKey(null)}
                          className="p-0.5 rounded text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {thumbUrl && (
                        <div
                          onClick={() =>
                            launchMapPlayerStitch({
                              points: selectedCluster.items,
                              focusPoint: selectedPoint,
                              offsetSec: 0,
                              title:
                                selectedPoint.locationLabel ||
                                `${selectedCluster.items.length} items here`,
                            })
                          }
                          className="relative w-full h-24 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 cursor-pointer"
                          title="Play all items at this pin stitched together starting at the selected item"
                        >
                          <img src={thumbUrl} alt={selectedPoint.video.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          {!selectedPoint.isPhotoItem && selectedPoint.video.duration > 0 && (
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-sky-200">
                              {formatDuration(selectedPoint.video.duration)}
                            </span>
                          )}
                          {res && (
                            <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-cyan-200 flex items-center gap-1">
                              <Monitor className="w-2.5 h-2.5" />
                              {res.short}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="rounded-lg bg-zinc-900/70 border border-zinc-800/80 px-2 py-1.5 space-y-0.5 text-[10.5px]">
                        <div className="text-zinc-200 truncate">{selectedPoint.locationLabel}</div>
                        <div className="flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-zinc-400">
                          {sz > 0 && <span>{formatInfoSize(sz)}</span>}
                          {selectedPoint.timestampMs > 0 && (
                            <span>
                              {new Date(selectedPoint.timestampMs).toLocaleTimeString([], {
                                hour: "numeric",
                                minute: "2-digit",
                              })}
                            </span>
                          )}
                          {matchingAlbums.length > 0 && (
                            <span className="truncate max-w-[150px] text-zinc-300">
                              {matchingAlbums.map((a) => a.name).join(", ")}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            launchMapPlayerStitch({
                              points: selectedCluster.items,
                              focusPoint: selectedPoint,
                              offsetSec: 0,
                              title:
                                selectedPoint.locationLabel ||
                                `${selectedCluster.items.length} items here`,
                            })
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
                          title="Stitch all items in this thumbnail and play from the selected item in Map Player"
                        >
                          <Play className="w-3 h-3" />
                          <span>Play</span>
                        </button>
                        <OpenInAlbumButton
                          matchingAlbums={matchingAlbums}
                          onPickAlbum={(alb) => handleOpenInAlbumAction(alb, selectedPoint.video, 0)}
                        />
                        <button
                          type="button"
                          onClick={() => setAdvancedInfoTarget({ point: selectedPoint, thumbUrl })}
                          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer"
                          title="Open Advanced Info Panel"
                        >
                          <Info className="w-3 h-3 text-cyan-400" />
                          <span>Info</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            startLocationPicker(
                              [selectedPoint.video],
                              selectedPoint.coords,
                              selectedCluster.items.map((it) => it.video),
                            )
                          }
                          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-sky-950/80 hover:bg-sky-900 border border-sky-600/60 text-sky-200 text-[11px] font-medium cursor-pointer"
                          title="Move or override GPS pin location on the Map"
                        >
                          <Crosshair className="w-3 h-3" />
                        </button>
                      </div>
                    </MapInfoCard>
                  );
                }}
              />
            </React.Suspense>
          ) : (
          <OfflineVectorMapCanvas
            key={mapCanvasEpoch}
            theme={mapTheme}
            layerOptions={layerOptions}
            clusters={canvasClusters}
            selectedClusterKey={selectedClusterKey}
            selectedCoords={activeSpotlight?.cluster.coords ?? null}
            onSelectCluster={handleSelectMapCluster}
            onContextMenuCluster={handleClusterContextMenu}
            onPlayGroup={handlePlayThumbnail}
            hasClusterVideo={hasClusterVideo}
            cameraTarget={cameraTarget}
            fitTarget={fitTarget}
            initialCamera={savedMapSession.camera}
            onCameraChange={(cam) => {
              savedMapSession.camera = cam;
            }}
            onBundleStatusChange={handleBundleStatus}
            onBoundsChange={setCurrentBounds}
            interactionMode={interactionMode}
            onInteractionModeChange={setInteractionMode}
            polygon={polygonPts}
            onPolygonChange={setPolygonPts}
            isPolygonClosed={isPolygonClosed}
            onPolygonClosedChange={setIsPolygonClosed}
            pinDisplayMode={pinDisplayMode}
            animateThumbnails={effectiveRotateThumbnails}
            thumbTick={thumbTick}
            getClusterThumbUrl={getClusterThumbUrl}
            visibleThumbsGetterRef={visibleThumbsGetterRef}
            searchMarker={gpsMatch}
            onHoverClusterChange={setHoverInfo}
            hideBuiltinTooltip
            arcFrom={screensaverArc.from}
            arcTo={screensaverArc.to}
            arcIsFlight={Boolean(screensaverArc.isFlight)}
            arcFlightDurationMs={screensaverArc.durationMs || 2600}
            activePulseCoords={screensaverPulseCoords}
            onActivePulseScreenPos={(pos) => {
              pulseScreenPosRef.current = pos;
            }}
            onMapMoveOrZoomOut={handleMapMoveOrZoomOut}
            locationPicker={
              locationPickerSession
                ? {
                    active: true,
                    coords: locationPickerSession.coords,
                    label:
                      locationPickerSession.applyToCluster &&
                      locationPickerSession.clusterTargets.length > 1
                        ? `${locationPickerSession.clusterTargets.length} items`
                        : locationPickerSession.targets[0]?.name,
                  }
                : null
            }
            cameraLink={cameraLink}
            onPickLocation={(coords) => {
              setLocationPickerSession((prev) => (prev ? { ...prev, coords } : prev));
            }}
            renderSelectedPopup={({ x, y, width: mapWidth, height: mapHeight }) => {
              if (!selectedCluster || !selectedPoint || !isMapShown) return null;
              const thumbUrl = getCachedMapThumbUrl(selectedPoint.video) || thumbnailCache.get(selectedPoint.video.id) || null;
              const gmUrl = getGoogleMapsSearchUrl(selectedPoint.coords);
              const matchingAlbums = resolveMatchingAlbums(selectedPoint);
              const selDet = getCachedMediaDetails(selectedPoint.video);
              void selectedDetailsTick;
              const selRes = formatMediaResolution(selDet?.width, selDet?.height);
              const selSize = selectedPoint.video.size || (selectedPoint.video.file as any)?.size || selDet?.sizeBytes || 0;

              const playFromHere = () =>
                launchMapPlayerStitch({
                  points: selectedCluster.items,
                  focusPoint: selectedPoint,
                  offsetSec: 0,
                  title: selectedPoint.locationLabel || `${selectedCluster.items.length} items here`,
                });
              const spotlightSize = activeSpotlight ? getSpotlightThumbSize(mapWidth, mapHeight) : null;

              return (
                <>
                {activeSpotlight && (
                  <MapSpotlightThumb
                    video={selectedPoint.video}
                    isPhotoItem={selectedPoint.isPhotoItem}
                    x={x}
                    y={y}
                    mapWidth={mapWidth}
                    mapHeight={mapHeight}
                    onPlay={playFromHere}
                  />
                )}
                <MapInfoCard
                  x={x}
                  y={y}
                  width={324}
                  beside={spotlightSize}
                  onContextMenu={(e) => handleOpenPointContextMenu(e, selectedPoint)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white break-words leading-snug">
                        {selectedPoint.video.name}
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 mt-0.5 flex items-center gap-1.5">
                        <span
                          className={
                            selectedPoint.isCalculated ? "text-amber-400" : "text-emerald-400"
                          }
                        >
                          {selectedPoint.isCalculated ? "Calculated GPS" : "Real GPS"}
                        </span>
                        {selectedPoint.timestampMs > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {new Date(selectedPoint.timestampMs).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedClusterKey(null)}
                      className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
                      title="Close"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {selectedCluster.items.length > 1 && (
                    <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px]">
                      <span className="text-zinc-300 font-medium tabular-nums">
                        Item {clusterItemIndex + 1} of {selectedCluster.items.length} here
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setClusterItemIndex(
                              (i) =>
                                (i - 1 + selectedCluster.items.length) %
                                selectedCluster.items.length,
                            )
                          }
                          className="p-0.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                          title="Previous item"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setClusterItemIndex((i) => (i + 1) % selectedCluster.items.length)
                          }
                          className="p-0.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                          title="Next item"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {thumbUrl && !activeSpotlight && (
                    <div
                      onClick={playFromHere}
                      className="w-full h-24 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 cursor-pointer relative group/popth"
                      title="Play stitched cluster starting from this item in Map Player"
                    >
                      <img
                        src={thumbUrl}
                        alt={selectedPoint.video.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      {!selectedPoint.isPhotoItem && <VideoTriangle className="group-hover/popth:opacity-0" />}
                      <div className="absolute inset-0 bg-black/0 group-hover/popth:bg-black/30 flex items-center justify-center transition-colors">
                        <Play className="w-6 h-6 text-white opacity-0 group-hover/popth:opacity-100" />
                      </div>
                      {!selectedPoint.isPhotoItem && selectedPoint.video.duration > 0 && (
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-sky-200">
                          {formatDuration(selectedPoint.video.duration)}
                        </span>
                      )}
                      {selRes && (
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-cyan-200 flex items-center gap-1">
                          <Monitor className="w-2.5 h-2.5" />
                          {selRes.short}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="space-y-1 text-[11px] bg-zinc-900/70 border border-zinc-800/80 rounded-lg p-2">
                    {selectedPoint.geo.isOcean ? (
                      <div className="flex items-start gap-1.5 text-cyan-300 font-medium">
                        <Waves className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-400" />
                        <span className="leading-snug">{selectedPoint.locationLabel}</span>
                      </div>
                    ) : (
                      selectedPoint.locationLabel && (
                        <div className="flex items-start gap-1.5 text-zinc-200 font-medium">
                          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
                          <span className="leading-snug">{selectedPoint.locationLabel}</span>
                        </div>
                      )
                    )}
                    <div className="font-mono text-[10.5px] text-zinc-400 tabular-nums">
                      {formatGpsForGoogleMaps(selectedPoint.coords)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 border-t border-zinc-800/80 font-mono text-[10px] text-zinc-400">
                      {selSize > 0 && <span>{formatInfoSize(selSize)}</span>}
                      {selectedPoint.timestampMs > 0 && (
                        <span>
                          {new Date(selectedPoint.timestampMs).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                      {selRes && <span className="text-cyan-300">{selRes.dims}</span>}
                      {matchingAlbums.length > 0 && (
                        <span className="text-zinc-300 truncate max-w-[190px]">
                          {matchingAlbums.map((a) => a.name).join(", ")}
                        </span>
                      )}
                    </div>
                    {selectedPoint.isCalculated && selectedPoint.calcMatch && (
                      <div className="pt-1 border-t border-zinc-800 text-[10px] text-amber-300 leading-snug">
                        From <strong>{selectedPoint.calcMatch.sourceVideoName}</strong> (
                        {selectedPoint.calcMatch.folderSteps} folder step
                        {selectedPoint.calcMatch.folderSteps === 1 ? "" : "s"},{" "}
                        {formatTimeDeltaShort(selectedPoint.calcMatch.timeDiffMs)} apart)
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={playFromHere}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
                      title="Stitch all items in this thumbnail and play from the selected item in Map Player"
                    >
                      <Play className="w-3 h-3" />
                      <span>Play</span>
                    </button>
                    <OpenInAlbumButton
                      matchingAlbums={matchingAlbums}
                      onPickAlbum={(alb) =>
                        handleOpenInAlbumAction(alb, selectedPoint.video, 0)
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setAdvancedInfoTarget({ point: selectedPoint, thumbUrl })}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer"
                      title="Open Advanced Info Panel"
                    >
                      <Info className="w-3 h-3 text-cyan-400" />
                      <span>Info</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCoords(selectedPoint.coords, selectedPoint.video.id)
                      }
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer"
                      title="Copy coordinates"
                    >
                      {copiedId === selectedPoint.video.id ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        startLocationPicker(
                          [selectedPoint.video],
                          selectedPoint.coords,
                          selectedCluster.items.map((it) => it.video),
                        )
                      }
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-sky-950/80 hover:bg-sky-900 border border-sky-600/60 text-sky-200 text-[11px] font-medium cursor-pointer"
                      title="Pick / Move GPS Pin"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Move Pin</span>
                    </button>
                    {gmUrl && (
                      <a
                        href={gmUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                        title="Open coordinates in external web map (no API usage)"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </MapInfoCard>
                </>
              );
            }}
          />
          )}

          {/* Map-Integrated Location Picker Floating Dock (inside existing Map View, no separate modal) */}
          {locationPickerSession && !mapPlayerSession && (
            <MapLocationPickerPanel
              targets={locationPickerSession.targets}
              clusterTargets={locationPickerSession.clusterTargets}
              applyToCluster={locationPickerSession.applyToCluster}
              onApplyToClusterChange={(val) =>
                setLocationPickerSession((prev) =>
                  prev ? { ...prev, applyToCluster: val } : prev,
                )
              }
              coords={locationPickerSession.coords}
              altInput={locationPickerSession.altInput}
              onCoordsChange={(nextCoords) =>
                setLocationPickerSession((prev) =>
                  prev ? { ...prev, coords: nextCoords } : prev,
                )
              }
              onAltInputChange={(altInput) =>
                setLocationPickerSession((prev) => (prev ? { ...prev, altInput } : prev))
              }
              onFlyToCoords={(coords, zoom) => flyTo(coords, zoom ?? 12)}
              onSaved={() => {
                mapSessionDataCache.rescanRev += 1;
                setManualBuildSeq((s) => s + 1);
              }}
              onClose={() => setLocationPickerSession(null)}
            />
          )}

          {/* Thumbnail size slider (2D map & 3D globe, only while thumbnails are shown) */}
          {pinDisplayMode === "thumbnails" && (
            <MapThumbSizeSlider
              visible={!isFullscreen || fsHudVisible}
              onInteract={() => {
                if (!isFullscreen) return;
                setFsHudVisible(true);
                scheduleFsHudHide();
              }}
            />
          )}

          {/* Cycle Thumbnails Mini Memory Show Overlay */}
          {animateThumbnails &&
            !screensaverActive &&
            !isPinCardOpen &&
            !fanoutState &&
            pinDisplayMode === "thumbnails" && (
              <MapCycleThumbnailsOverlay
                onItemContextMenu={handleFanoutItemContextMenu}
                visibleThumbsGetterRef={visibleThumbsGetterRef}
                buildItemsForMembers={buildFanoutItemsForMembers}
                onPlayItem={(item, groupItems, title) => {
                  const folderPts: PlottedMediaPoint[] = groupItems.map((fi) => ({
                    ...fi,
                    folderPath: getItemFolderPath(fi.video),
                  }));
                  const focusPt =
                    folderPts.find((p) => p.video.id === item.video.id) || {
                      ...item,
                      folderPath: getItemFolderPath(item.video),
                    };
                  launchMapPlayerStitch({
                    points: folderPts,
                    focusPoint: focusPt,
                    offsetSec: 0,
                    title: title || `${folderPts.length} items`,
                  });
                }}
                onExpandGroup={(entry) => {
                  const snap = visibleThumbsGetterRef.current?.();
                  const hasReal = entry.items.some((c) => !c.isCalculated);
                  setFanoutState({
                    clusterKey: entry.clusterKey,
                    groupLabel: entry.groupLabel || "Thumbnail Group",
                    originX: entry.x,
                    originY: entry.y,
                    originRect: {
                      x: entry.x - entry.thumbW * 0.5,
                      y: entry.y - entry.thumbH * 0.5,
                      w: entry.thumbW,
                      h: entry.thumbH,
                    },
                    obstacles: snap?.items.map((it) => it.thumbRect) || [],
                    width: snap?.width || 1200,
                    height: snap?.height || 700,
                    totalCount: entry.items.length,
                    hasReal,
                    items: entry.items,
                    sourceMode: "hover",
                  });
                }}
                onOpenInfo={(item, thumbUrl) => {
                  const pt: PlottedMediaPoint = {
                    ...item,
                    folderPath: getItemFolderPath(item.video),
                  };
                  setAdvancedInfoTarget({ point: pt, thumbUrl });
                }}
                onOpenSettings={() => {
                  setExpandPopoverOpen(false);
                  setAnimatePopoverOpen(true);
                }}
                onStop={() => {
                  setAnimateThumbnails(false);
                }}
              />
            )}

          {/* Thumbnail Group Fan-Out Overlay (lines + clickable full-map images) */}
          {!screensaverActive && fanoutState && !isPinCardOpen && (
            <MapGroupFanoutOverlay
              fanout={fanoutState}
              onItemContextMenu={handleFanoutItemContextMenu}
              isMenuOpen={isContextMenuBusy}
              onDismiss={handleDismissFanout}
              visiblePlayers={visiblePlayers}
              onOpenPlayer={(player) =>
                player === "main" ? onOpenMainPlayerWindow?.() : onUndockMapPlayer?.()
              }
              onPlay={(item) => {
                const folderPts: PlottedMediaPoint[] = fanoutState.items.map((fi) => ({
                  ...fi,
                  folderPath: getItemFolderPath(fi.video),
                }));
                const focusPt =
                  folderPts.find((p) => p.video.id === item.video.id) || {
                    ...item,
                    folderPath: getItemFolderPath(item.video),
                  };
                launchMapPlayerStitch({
                  points: folderPts,
                  focusPoint: focusPt,
                  offsetSec: 0,
                  title: fanoutState.primaryLabel || `${folderPts.length} items`,
                });
              }}
              onPlayAll={() => playMapGroup(fanoutState.clusterKey.split("|"))}
              onOpenInAlbum={(alb, item) => {
                handleOpenInAlbumAction(alb, item.video, 0);
              }}
              onOpenInfo={(item, thumbUrl) => {
                const pt: PlottedMediaPoint = {
                  ...item,
                  folderPath: getItemFolderPath(item.video),
                };
                setAdvancedInfoTarget({ point: pt, thumbUrl });
              }}
              onFilterMapWithFolder={(_item, folderPath) => {
                handleDismissFanout();
                openMapFolderPicker("graphical", folderPath, [folderPath]);
              }}
              resolveMatchingAlbums={(item) => {
                const pt: PlottedMediaPoint = {
                  ...item,
                  folderPath: getItemFolderPath(item.video),
                };
                return resolveMatchingAlbums(pt);
              }}
            />
          )}

          {/* 750ms Hover "Expanding: (Circle)" progress indicator */}
          {!screensaverActive && expandingIndicator && !isPinCardOpen && (
            <ExpandingProgressBadge indicator={expandingIndicator} />
          )}

          {/* The Map Player covers the map while both share the main window */}
          <div
            ref={playerOverMapRef}
            className={
              mapPlayerSession && !mapPopup && !mapPlayerPopup
                ? "absolute inset-0 z-30 flex flex-col"
                : "hidden"
            }
          />

          {/* Upgraded Mouse-Over Thumbnail Preview Card (hidden while fan-out covers the map) */}
          {!screensaverActive && hoverInfo && !isPinCardOpen && !fanoutState && (() => {
            const hDet = activeHoverPoint ? getCachedMediaDetails(activeHoverPoint.video) : null;
            void selectedDetailsTick;
            const hRes = formatMediaResolution(hDet?.width, hDet?.height);
            const hSize = activeHoverPoint
              ? activeHoverPoint.video.size || (activeHoverPoint.video.file as any)?.size || hDet?.sizeBytes || 0
              : 0;
            return (
              <div
                className="absolute z-20 pointer-events-none rounded-xl overflow-hidden bg-zinc-950/94 border border-zinc-700/90 shadow-2xl backdrop-blur-md w-[248px]"
                style={{
                  left: Math.min(Math.max(8, hoverInfo.width - 260), Math.max(8, hoverInfo.x + 16)),
                  top:
                    hoverInfo.y > 210
                      ? Math.max(8, hoverInfo.y - 196)
                      : Math.min(hoverInfo.height - 196, hoverInfo.y + 18),
                }}
              >
                <div className="relative h-[126px] w-full bg-zinc-900 overflow-hidden">
                  {hoverThumbUrl ? (
                    <img
                      src={hoverThumbUrl}
                      alt={activeHoverPoint?.video.name || hoverInfo.primaryLabel}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-opacity duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 gap-1">
                      <MapPin className="w-5 h-5 text-emerald-500/70" />
                      <span className="text-[10px] font-mono">Loading preview...</span>
                    </div>
                  )}
                  {hoverInfo.itemCount > 1 && (
                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 border border-white/15 text-[9.5px] font-mono text-white">
                      {hoverInfo.itemCount.toLocaleString()} items
                    </span>
                  )}
                  {activeHoverPoint && !activeHoverPoint.isPhotoItem && (
                    <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 border border-white/15 text-[9.5px] font-mono text-sky-200 flex items-center gap-1">
                      <Film className="w-2.5 h-2.5 text-sky-400" />
                      <span>{activeHoverPoint.video.duration > 0 ? formatDuration(activeHoverPoint.video.duration) : "Video"}</span>
                    </span>
                  )}
                  {hRes && (
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 border border-white/15 text-[9.5px] font-mono text-cyan-200 flex items-center gap-1">
                      <Monitor className="w-2.5 h-2.5" />
                      {hRes.short}
                    </span>
                  )}
                </div>
                <div className="px-2.5 py-1.5 space-y-0.5">
                  <div className="text-[11px] font-semibold text-white truncate">
                    {activeHoverPoint?.locationLabel || hoverInfo.primaryLabel}
                  </div>
                  <div className="text-[10px] font-mono text-zinc-400 truncate">
                    {activeHoverPoint?.timestampMs
                      ? `${new Date(activeHoverPoint.timestampMs).toLocaleDateString()} · ${activeHoverPoint.video.name}`
                      : hoverInfo.primarySubLabel}
                  </div>
                  {hSize > 0 && (
                    <div className="text-[9.5px] font-mono text-zinc-500">
                      {formatInfoSize(hSize)}
                      {pinDisplayMode === "thumbnails" && expandOnHover
                        ? expandSettings.groupExpandMode === "click"
                          ? " · Click to expand"
                          : ` · Hold ${(expandSettings.groupExpandDelayMs / 1000).toFixed(2)}s to expand`
                        : ""}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* World View Memory Map Screensaver Overlay (runs in both Full Screen and normal views!) */}
          <MapScreensaverOverlay
            onItemContextMenu={(e, pt, offsetSec) => handleOpenPointContextMenu(e, pt, { offsetSec })}
            active={screensaverActive}
            paused={screensaverPaused}
            hoverPaused={isFullscreen && screensaverHoverPaused && !historyPanelOpen}
            allowHoverPause={isFullscreen}
            showOverlayControls={
              isFullscreen
                ? fsHudVisible || screensaverHoverPaused || screensaverControlHover
                : false
            }
            muted={screensaverMuted}
            pace={screensaverPace}
            points={useViewportForShow ? listPoints : filteredPoints}
            navSeq={screensaverNav.seq}
            navDir={screensaverNav.dir}
            navBackSec={screensaverNav.backSec}
            pulseScreenPosRef={pulseScreenPosRef}
            onFocusMemory={handleScreensaverFocus}
            onPhaseChange={handleScreensaverPhase}
            onCounterChange={handleScreensaverCounter}
            onHomeBaseDetected={setDetectedHomeBase}
            onExploreStateChange={setExploreStatus}
            onControlHoverChange={setScreensaverControlHover}
            resolveMatchingAlbums={resolveMatchingAlbums}
            onOpenInList={(pt) => {
              setHistoryExpanded(false);
              setHistoryPanelOpen(false);
              setScreensaverPaused(true);
              exitFullscreen();
              setSidebarOpen(true);
              handleSelectPoint(pt);
            }}
            onOpenInAlbum={(alb, pt) => {
              setHistoryExpanded(false);
              setHistoryPanelOpen(false);
              setScreensaverPaused(true);
              exitFullscreen();
              handleOpenInAlbumAction(alb, pt.video, 0);
            }}
            onPlayFull={(pt) => {
              setScreensaverPaused(true);
              handleOpenPopup(pt, 0);
            }}
            onInfo={(pt) => {
              setScreensaverPaused(true);
              if (isFullscreen) exitFullscreen();
              openModalForTarget({
                kind: "mediaInfo",
                target: {
                  type: "file",
                  path: getVideoAbsoluteOrRelativePath(pt.video),
                  name: pt.video.name,
                  mediaType: pt.isPhotoItem ? "photo" : "video",
                  video: pt.video,
                },
              });
            }}
            onMemoryShown={(pt) => {
              historyUidRef.current += 1;
              const entry: MemoryShowHistoryEntry = {
                uid: historyUidRef.current,
                point: pt,
                playedAtMs: Date.now(),
              };
              setScreensaverHistory((prev) => {
                if (prev[0]?.point.video.id === pt.video.id) return prev;
                const next = [entry, ...prev];
                return next.length > 500 ? next.slice(0, 500) : next;
              });
            }}
          />

          {/* Memory Show History Panel (compact Current + Last 5 OR Expanded full searchable list) */}
          {historyPanelOpen && (
            <MemoryShowHistoryPanel
              onItemContextMenu={handleOpenPointContextMenu}
              entries={screensaverHistory}
              expanded={historyExpanded}
              onToggleExpand={setHistoryExpanded}
              onClose={() => {
                setHistoryExpanded(false);
                setHistoryPanelOpen(false);
              }}
              resolveMatchingAlbums={resolveMatchingAlbums}
              onOpenInList={(pt) => {
                setHistoryExpanded(false);
                setHistoryPanelOpen(false);
                setScreensaverPaused(true);
                exitFullscreen();
                setSidebarOpen(true);
                handleSelectPoint(pt);
              }}
              onOpenInAlbum={(alb, pt) => {
                setHistoryExpanded(false);
                setHistoryPanelOpen(false);
                setScreensaverPaused(true);
                exitFullscreen();
                handleOpenInAlbumAction(alb, pt.video, 0);
              }}
              onPlay={(pt) => {
                setScreensaverPaused(true);
                handleOpenPopup(pt, 0);
              }}
              onInfo={(pt) => {
                setScreensaverPaused(true);
                if (isFullscreen) exitFullscreen();
                openModalForTarget({
                  kind: "mediaInfo",
                  target: {
                    type: "file",
                    path: getVideoAbsoluteOrRelativePath(pt.video),
                    name: pt.video.name,
                    mediaType: pt.isPhotoItem ? "photo" : "video",
                    video: pt.video,
                  },
                });
              }}
              anchorClassName={isFullscreen ? "top-16 right-4" : "top-24 right-4"}
            />
          )}

          {/* Auto-hiding Minimal Floating Corner Controls in Full Screen Mode */}
          {isFullscreen && (
            <div
              className={`absolute top-4 left-4 right-4 z-40 flex flex-wrap items-center justify-between gap-2 transition-opacity duration-500 ${
                fsHudVisible || historyPanelOpen
                  ? "opacity-100 pointer-events-auto"
                  : "opacity-0 pointer-events-none"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-950/80 border border-white/15 backdrop-blur-md shadow-2xl">
                <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-white tracking-wide">
                  World View Memory Map
                </span>
                {screensaverActive && screensaverCounter.total > 0 && (
                  <span className="text-[10.5px] font-mono text-zinc-300 border-l border-white/15 pl-2 tabular-nums">
                    {screensaverCounter.index.toLocaleString()} / {screensaverCounter.total.toLocaleString()}
                    {screensaverCounter.cycle > 1 ? ` · Cycle ${screensaverCounter.cycle}` : ""}
                  </span>
                )}
                {screensaverActive && screensaverPace === "discovery" && detectedHomeBase && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-emerald-300 border-l border-white/15 pl-2">
                    <Home className="w-3 h-3 shrink-0" />
                    <span>Home Base: {detectedHomeBase.cityLabel.split(",")[0]}</span>
                  </span>
                )}
                {screensaverActive && exploreStatus?.active && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-amber-200 border-l border-white/15 pl-2 tabular-nums">
                    <Compass className="w-3 h-3 text-amber-300 shrink-0" />
                    <span>
                      Exploring {exploreStatus.label.split(",")[0]}
                    </span>
                  </span>
                )}
                {screensaverActive && screensaverHoverPaused && !screensaverPaused && !exploreStatus?.active && (
                  <span className="text-[10.5px] font-mono text-amber-300 border-l border-white/15 pl-2">
                    Paused on hover
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 rounded-xl bg-zinc-950/80 border border-white/15 backdrop-blur-md shadow-2xl text-[11px]">
                {screensaverActive && <MemoryShowBackButtons onGoBack={showGoBack} />}
                <button
                  type="button"
                  onClick={() => {
                    if (!screensaverActive) {
                      setScreensaverPaused(false);
                      setScreensaverActive(true);
                    } else {
                      setScreensaverPaused((p) => !p);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  title={screensaverActive ? (screensaverPaused ? "Resume Memory Show" : "Pause Memory Show") : "Start Memory Show"}
                >
                  {screensaverActive && !screensaverPaused ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{screensaverActive ? (screensaverPaused ? "Resume" : "Pause") : "Play Show"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setHistoryPanelOpen((o) => !o);
                    setHistoryExpanded(false);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                    historyPanelOpen
                      ? "bg-sky-600 text-white"
                      : "bg-zinc-800 hover:bg-zinc-700 text-zinc-100"
                  }`}
                  title="Show current and last 5 played memories (expandable)"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>History</span>
                  {screensaverHistory.length > 0 && (
                    <span className="text-[10px] font-mono opacity-80">
                      {screensaverHistory.length}
                    </span>
                  )}
                </button>

                {screensaverActive && (
                  <>
                    <button
                      type="button"
                      onClick={showNextMemory}
                      className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
                      title="Next memory"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setScreensaverMuted((m) => !m)}
                      className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
                      title={screensaverMuted ? "Unmute video snippets" : "Mute video snippets"}
                    >
                      {screensaverMuted ? (
                        <VolumeX className="w-3.5 h-3.5 text-zinc-400" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-sky-300" />
                      )}
                    </button>
                    <select
                      value={screensaverPace}
                      onChange={(e) => {
                  setScreensaverPace(e.target.value as ScreensaverPace);
                  e.target.blur(); // so that the hot keys work again
                }}
                      className="bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg px-2 py-1 text-[10.5px] cursor-pointer outline-none"
                      title="Memory Show mode and pace"
                    >
                      <option value="slow">Slow</option>
                      <option value="medium">Medium</option>
                      <option value="brisk">Brisk</option>
                      <option value="discovery">Discovery Mode</option>
                    </select>
                  </>
                )}

                <select
                  value={mapTheme}
                  onChange={(e) => {
                    setMapTheme(e.target.value as OfflineMapTheme);
                    e.target.blur();
                  }}
                  className="bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg px-2 py-1 text-[10.5px] cursor-pointer outline-none"
                  title="Map style"
                >
                  <option value="real">Real World</option>
                  <option value="dark">Dark</option>
                  <option value="atlas">Atlas</option>
                  <option value="blueprint">Blueprint</option>
                </select>

                <button
                  type="button"
                  onClick={() => setIs3DGlobe((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                    is3DGlobe ? "bg-indigo-600 text-white" : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                  }`}
                  title="Toggle 3D Earth Globe"
                >
                  <Box className="w-3 h-3" />
                  <span>3D</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPinDisplayMode((m) => (m === "pins" ? "thumbnails" : "pins"))}
                  className={`px-2 py-1 rounded-lg cursor-pointer ${
                    pinDisplayMode === "thumbnails" ? "bg-emerald-700/80 text-white" : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                  }`}
                  title="Switch between Pins and Thumbnails"
                >
                  {pinDisplayMode === "thumbnails" ? "Thumbs" : "Pins"}
                </button>

                <button
                  type="button"
                  onClick={handleToggleRotateThumbs}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    rotateThumbnails ? "bg-emerald-600/80 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                  }`}
                  title="Rotate map thumbnails every 1.5s"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleAnimateTour}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    animateThumbnails ? "bg-amber-600/80 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                  }`}
                  title="Cycle Thumbnails (mini memory show on the map)"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleExpandOnHover}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    expandOnHover ? "bg-cyan-600/80 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                  }`}
                  title={
                    expandOnHover
                      ? "Disable thumbnail expansion"
                      : expandSettings.groupExpandMode === "click"
                        ? "Enable click-to-expand thumbnails"
                        : `Enable hover-to-expand thumbnails (hold ${expandSettings.groupExpandDelayMs}ms)`
                  }
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleOpenCastModal}
                  className={`relative inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                    activeCastDevice
                      ? "bg-blue-600/85 border-blue-400 text-white shadow-[0_0_12px_rgba(59,130,246,0.45)]"
                      : "bg-zinc-800 hover:bg-zinc-700 border-transparent text-zinc-100"
                  }`}
                  title={
                    activeCastDevice
                      ? `Casting to ${activeCastDevice.name} (Click to control)`
                      : "Cast entire app, Map, or Discovery Mode to Chromecast or TV"
                  }
                >
                  <Cast className={`w-3.5 h-3.5 ${activeCastDevice ? "text-white" : "text-blue-400"}`} />
                  <span>{activeCastDevice ? "Casting" : "Cast"}</span>
                  {activeCastDevice && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={exitFullscreen}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
                  title="Exit Full Screen (keeps Memory Show playing)"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Exit FS</span>
                </button>

                {screensaverActive && (
                  <button
                    type="button"
                    onClick={() => {
                      stopScreensaver();
                      exitFullscreen();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-red-600/85 text-zinc-100 cursor-pointer"
                    title="Stop Memory Show and exit Full Screen"
                  >
                    <Square className="w-3 h-3" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Local Popup Media Viewer Modal */}
      {popupTarget && (
        <MapMediaPopupModal
          video={popupTarget.point.video}
          isPhotoItem={popupTarget.point.isPhotoItem}
          coords={popupTarget.point.coords}
          locationLabel={popupTarget.point.locationLabel}
          isOcean={popupTarget.point.geo.isOcean}
          isCalculated={popupTarget.point.isCalculated}
          timestampMs={popupTarget.point.timestampMs}
          startOffsetSec={popupTarget.offsetSec}
          matchingAlbums={resolveMatchingAlbums(popupTarget.point)}
          onClose={() => setPopupTarget(null)}
          onItemContextMenu={(e, offsetSec) =>
            handleOpenPointContextMenu(e, popupTarget.point, { offsetSec })
          }
          onOpenInAlbum={handleOpenInAlbumAction}
        />
      )}

      {/* Reused File Search Guide & Windows Explorer Operators Modal */}
      <SearchHelpModal
        isOpen={showSearchHelp}
        onClose={() => setShowSearchHelp(false)}
        onSelectQuery={(q) => setSearchQuery(q)}
      />

      {/* Reused Age Search Modal */}
      <AgeSearchModal
        isOpen={showAgeSearch}
        onClose={() => setShowAgeSearch(false)}
        onApply={(cfg) => {
          setAgeSearchConfig(cfg);
          saveAgeSearchConfig(cfg);
          setShowAgeSearch(false);
        }}
        onClear={() => {
          const next = { ...ageSearchConfig, enabled: false };
          setAgeSearchConfig(next);
          saveAgeSearchConfig(next);
          setShowAgeSearch(false);
        }}
      />

      {/* Advanced Map Filter Modal */}
      <MapAdvancedFilterModal
        isOpen={showAdvancedFilter}
        onClose={() => setShowAdvancedFilter(false)}
        filter={advancedFilter}
        onChangeFilter={updateAdvancedFilter}
        totalCount={albumScopedPoints.length}
        matchedCount={filteredPoints.length}
        facets={mapFilterFacets}
        onOpenFolderPicker={(viewMode) => {
          setShowAdvancedFilter(false);
          openMapFolderPicker(viewMode);
        }}
      />

      {/* Graphical Folder Selector reused for Map Folder Filter */}
      {mapFolderPickerState?.isOpen && (
        <GraphicalFolderPickerModal
          album={mapFolderPickerState.sourceAlbum}
          isOpen={mapFolderPickerState.isOpen}
          mode="mapFilter"
          initialViewMode={mapFolderPickerState.initialViewMode}
          initialSelectedPaths={mapFolderPickerState.initialSelectedPaths}
          initialFocusPath={mapFolderPickerState.initialFocusPath}
          seedPaths={mapFolderSeedPaths}
          authorizedDrives={authorizedDrives}
          onAuthorizeDrive={onAuthorizeDrive}
          saveButtonLabel="Save & Apply Map Folder Filter"
          onClose={() => setMapFolderPickerState(null)}
          onSave={() => {}}
          onSaveMapFolders={(dirs) => {
            updateAdvancedFilter({
              ...advancedFilter,
              folders: dirs,
              folderMode: "include",
            });
            showAppToast({
              variant: "success",
              title: "Map Folder Filter Applied",
              message:
                dirs.length > 0
                  ? `Filtering Map pins to ${dirs.length} folder${dirs.length === 1 ? "" : "s"}.`
                  : "Cleared Map folder filter.",
            });
          }}
        />
      )}

      {/* Resizable Albums Filter Pop-up Modal (Update 7) */}
      <FilterSelectionModal
        isOpen={albumsDrawerOpen}
        onClose={() => setAlbumsDrawerOpen(false)}
        title="Filter by Albums"
        subtitle={`GPS checked: ${gpsScan.checked.toLocaleString()}/${gpsScan.total.toLocaleString()} · Drag a box across rows to multi-select`}
        storageKey="stitch_dvr_map_albums_modal_size_v1"
        items={albumFilterItems}
        selectedIds={selectedAlbumIds}
        onChangeSelected={setSelectedAlbumIds}
        accent="emerald"
        searchPlaceholder="Filter albums..."
        emptyText="No matching albums."
      />

      {/* Resizable Cities Filter Pop-up Modal (Update 7) */}
      <FilterSelectionModal
        isOpen={citiesModalOpen}
        onClose={() => setCitiesModalOpen(false)}
        title="Filter by Cities"
        subtitle={`${cityFilterItems.length.toLocaleString()} locations · Drag a box across rows to multi-select`}
        storageKey="stitch_dvr_map_cities_modal_size_v1"
        items={cityFilterItems}
        selectedIds={selectedCityNames}
        onChangeSelected={setSelectedCityNames}
        accent="sky"
        searchPlaceholder="Filter cities..."
        emptyText="No cities match."
      />

      {isTauriDesktop() && (
        <WindowsCastModal
          isOpen={showCastModal}
          onClose={() => setShowCastModal(false)}
          mediaPath={
            ((popupTarget?.point.video.file as unknown as { nativePath?: string; path?: string })?.nativePath) ||
            ((popupTarget?.point.video.file as unknown as { path?: string })?.path) ||
            null
          }
          mediaTitle={popupTarget?.point.video.name || "StitchDVR World Map"}
          isPhoto={Boolean(popupTarget?.point.isPhotoItem)}
          currentTimeSec={popupTarget?.offsetSec || 0}
          isFullscreen={isFullscreen}
          onToggleFullscreen={() => (isFullscreen ? exitFullscreen() : enterFullscreen(false))}
          activeDevice={activeCastDevice}
          onActiveDeviceChange={(dev, streamUrl, mode) => {
            setActiveCastDevice(dev);
            if (dev) {
              setSharedCastSession({
                activeDevice: dev,
                mode: mode || getSharedCastSession().mode || "mirror",
                streamUrl: streamUrl || getSharedCastSession().streamUrl,
              });
            } else {
              clearSharedCastSession();
            }
          }}
          defaultMode="mirror"
          allowMirrorOnly={true}
        />
      )}
      {advancedInfoTarget && (
        <AdvancedInfoPanel
          video={advancedInfoTarget.point.video}
          mode="modal"
          thumbUrl={advancedInfoTarget.thumbUrl}
          realGpsOverride={!advancedInfoTarget.point.isCalculated ? advancedInfoTarget.point.coords : null}
          locationLabelOverride={advancedInfoTarget.point.locationLabel}
          calculatedGpsOverride={advancedInfoTarget.point.isCalculated ? advancedInfoTarget.point.calcMatch || null : null}
          calcGpsSettings={calculatedGpsSettings}
          matchingAlbums={resolveMatchingAlbums(advancedInfoTarget.point)}
          onUpdateVideo={mapPlayerHostProps.onUpdateVideo}
          onClose={() => setAdvancedInfoTarget(null)}
          onPlayMedia={() => {
            const pt = advancedInfoTarget.point;
            setAdvancedInfoTarget(null);
            handleOpenPopup(pt, 0);
          }}
          onOpenInAlbum={(alb) => {
            const pt = advancedInfoTarget.point;
            setAdvancedInfoTarget(null);
            handleOpenInAlbumAction(alb, pt.video, 0);
          }}
          onOpenOnMap={() => {
            const pt = advancedInfoTarget.point;
            setAdvancedInfoTarget(null);
            showInSpotlight(pt);
          }}
        />
      )}
    </div>
  );

  const playSelected = () => {
    if (!selectedCluster || !selectedPoint) return;
    launchMapPlayerStitch({
      points: selectedCluster.items,
      focusPoint: selectedPoint,
      title: selectedPoint.locationLabel || `${selectedCluster.items.length} items here`,
    });
  };

  return (
    <div className="relative flex flex-col flex-1 h-full min-h-0 w-full bg-zinc-950 overflow-hidden">
      {/* Where the map lives while it is docked */}
      <div ref={mapHomeRef} className={mapPopup ? "hidden" : "flex flex-col flex-1 min-h-0"} />

      {/* With the map in its own window, this window is the map player, or the remote for both */}
      <div className={mapPopup ? "flex flex-col flex-1 min-h-0" : "hidden"}>
        {mapPopup && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-zinc-900 border-b border-zinc-800 text-[11px]">
            <span className="text-zinc-300">
              {mapPlayerPopup
                ? "Remote for the map and map player"
                : "The map is in its own window. What you play there plays here."}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={fitAllPoints}
                className={REMOTE_BUTTON}
                title="Show every pin on the map"
              >
                <Globe className="w-3.5 h-3.5 text-emerald-400" />
                Fit All
              </button>
              <button
                type="button"
                onClick={() => void setMapWindowFullscreen(!isMapWindowFullscreen)}
                className={REMOTE_BUTTON}
              >
                <Maximize2 className="w-3.5 h-3.5 text-sky-300" />
                {isMapWindowFullscreen ? "Exit Map Full Screen" : "Map Full Screen"}
              </button>
              <button type="button" onClick={onUndockMap} className={REMOTE_BUTTON}>
                <Monitor className="w-3.5 h-3.5 text-sky-300" />
                Show Map
              </button>
              <button type="button" onClick={onRedockMap} className={REMOTE_BUTTON}>
                <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
                Redock Map
              </button>
              {mapPlayerPopup && (
                <button type="button" onClick={onRedockMapPlayer} className={REMOTE_BUTTON}>
                  <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
                  Redock Player
                </button>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-1 min-h-0">
          {mapPopup && mapPlayerPopup && isMapViewActive && (
            <div className="relative w-[30%] min-w-[240px] shrink-0 border-r border-zinc-800 overflow-hidden">
              <OfflineVectorMapCanvas
                theme={mapTheme}
                layerOptions={layerOptions}
                clusters={canvasClusters}
                selectedClusterKey={selectedClusterKey}
                onSelectCluster={(key) => {
                  setSelectedClusterKey(key);
                  setClusterItemIndex(0);
                }}
                initialCamera={savedMapSession.camera}
                cameraLink={cameraLink}
                cameraLinkId="remote"
                searchMarker={gpsMatch}
                onMapMoveOrZoomOut={is3DGlobe ? undefined : handleMapMoveOrZoomOut}
                pinDisplayMode={pinDisplayMode}
                animateThumbnails={effectiveRotateThumbnails}
                thumbTick={thumbTick}
                getClusterThumbUrl={getClusterThumbUrl}
              />
              {selectedPoint && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 max-w-[92%] px-3 py-1.5 rounded-xl bg-zinc-950/95 border border-zinc-700 shadow-2xl">
                  <span className="text-xs text-white truncate">
                    {selectedPoint.locationLabel || selectedPoint.video.name}
                    {selectedCluster && selectedCluster.items.length > 1
                      ? ` (${selectedCluster.items.length.toLocaleString()} items)`
                      : ""}
                  </span>
                  <button
                    type="button"
                    onClick={playSelected}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    Play
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedClusterKey(null)}
                    className="p-0.5 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                    title="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="relative flex flex-col flex-1 min-w-0 min-h-0">
            <div
              ref={playerInMainRef}
              className={mapPlayerSession ? "flex flex-col flex-1 min-h-0" : "hidden"}
            />
            {!mapPlayerSession && mapPopup && <MapPlayerWaiting />}
            {mapPopup && isMapViewActive && <MapPreviewOverlay player="map" />}
          </div>
        </div>
      </div>

      {/* The undocked player's video keeps running here; display:none would pause its frames */}
      <div
        ref={playerParkedRef}
        className="absolute inset-0 -z-10 opacity-0 pointer-events-none flex flex-col"
      />

      {mapPopup &&
        createPortal(
          <PanelWindowBar
            popup={mapPopup}
            onRedock={() => onRedockMap?.()}
            fullscreen={mapWindowFullscreen}
            handleKeys={!isFullscreen}
          />,
          mapPopup.host,
        )}
      {mapPlayerPopup &&
        createPortal(
          <>
            <PanelWindowBar
              popup={mapPlayerPopup}
              title={mapPlayerSession ? `Map Player: ${mapPlayerSession.title}` : undefined}
              onRedock={() => onRedockMapPlayer?.()}
              fullscreen={playerWindowFullscreen}
              // The player has its own full screen keys and buttons.
              handleKeys={!mapPlayerSession}
            >
              {mapPlayerSession && onSaveMapStitchAlbum && !mapPlayerSession.savedAlbum && (
                <button type="button" onClick={handleOpenSaveStitchModal} className={REMOTE_BUTTON}>
                  <Save className="w-3 h-3 text-emerald-400" />
                  Save Stitch as Album
                </button>
              )}
            </PanelWindowBar>
            {!mapPlayerSession && <MapPlayerWaiting />}
            <SurfaceWindowContext.Provider value={mapPlayerPopup.win}>
              <MapPreviewOverlay player="map" />
            </SurfaceWindowContext.Provider>
          </>,
          mapPlayerPopup.host,
        )}

      {isPlaced &&
        createPortal(
          <SurfaceWindowContext.Provider value={mapPopup?.win ?? null}>
            {mapView}
          </SurfaceWindowContext.Provider>,
          mapSlot,
        )}
      {isPlaced &&
        mapPlayerSession &&
        mapPlayerHostProps &&
        createPortal(
          <div className="flex-1 min-h-0 flex flex-col bg-black border-t border-zinc-800/80">
              <div className="shrink-0 bg-zinc-900/95 border-b border-zinc-800 px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMapPlayerSession(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer shrink-0 transition-colors"
                    title={mapPopup ? "Close this and wait for the next pick on the map" : "Return to Map View"}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{mapPopup ? "Close" : "Back to Map"}</span>
                  </button>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[10px] font-mono font-semibold uppercase tracking-wide shrink-0">
                      Map Player
                    </span>
                    <span
                      className="text-xs font-semibold text-white truncate max-w-[260px]"
                      title={mapPlayerSession.title}
                    >
                      {mapPlayerSession.title}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 shrink-0 tabular-nums">
                      ({mapPlayerSession.videos.length.toLocaleString()} item
                      {mapPlayerSession.videos.length === 1 ? "" : "s"} stitched)
                    </span>
                    {mapPlayerSession.savedAlbum ? (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono shrink-0">
                        Saved Album
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-mono shrink-0">
                        Temporary Unsaved Stitch
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleMapPlayerSyncConfig}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                      mapPlayerSyncConfig
                        ? "bg-emerald-600/25 border-emerald-500/60 text-emerald-200 hover:bg-emerald-600/35"
                        : "bg-amber-600/20 border-amber-500/50 text-amber-200 hover:bg-amber-600/30"
                    }`}
                    title={
                      mapPlayerSyncConfig
                        ? "Synced with Main Player Config (editing any setting in Map Player automatically turns Sync OFF; click to detach manually)"
                        : "Custom Map Player Config (Sync OFF — click to re-sync all HUD/Clock/Age Clock/Scrub settings from Main Player)"
                    }
                  >
                    {mapPlayerSyncConfig ? (
                      <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Link2Off className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>Sync Config: {mapPlayerSyncConfig ? "ON" : "OFF"}</span>
                  </button>

                  {onSaveMapStitchAlbum && (
                    <button
                      type="button"
                      onClick={handleOpenSaveStitchModal}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer shadow-sm transition-colors"
                      title="Save this stitched map collection as a named album in your Albums list"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Stitch as Album</span>
                    </button>
                  )}

                  {onUndockMapPlayer && (
                    <button
                      type="button"
                      onClick={isMapPlayerUndocked ? onRedockMapPlayer : onUndockMapPlayer}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                        isMapPlayerUndocked
                          ? "bg-teal-600/25 border-teal-500/60 text-teal-200 hover:bg-teal-600/35"
                          : "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200"
                      }`}
                      title="Undock Map Player onto another screen so Map and Map Player can live on separate monitors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-teal-300" />
                      <span>{isMapPlayerUndocked ? "Redock Player" : "Undock Player"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setMapPlayerSession(null)}
                    className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                    title="Close Map Player"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                key={mapPlayerSession.sessionKey}
                className="flex-1 min-h-0 relative flex flex-col"
              >
                <UnifiedPlayer
                  isActive={isMapViewActive || isMapPlayerUndocked}
                  isVisibleInMainWindow={isMapViewActive && (isMapUndocked || !isMapPlayerUndocked)}
                  undockedPopup={playerSurface}
                  onToggleUndock={isMapPlayerUndocked ? onRedockMapPlayer : onUndockMapPlayer}
                  configNamespace={MAP_PLAYER_NAMESPACE}
                  syncConfigWithMain={mapPlayerSyncConfig}
                  configSyncEpoch={mapPlayerSyncEpoch}
                  onAutoDetachConfigSync={handleAutoDetachMapPlayerConfig}
                  videos={mapPlayerSession.videos}
                  allVideos={mapPlayerSession.videos}
                  timeRangeStart={mapPlayerSession.timeRangeStart}
                  timeRangeEnd={mapPlayerSession.timeRangeEnd}
                  onChangeTimeRange={(start, end) =>
                    setMapPlayerSession((prev) =>
                      prev ? { ...prev, timeRangeStart: start, timeRangeEnd: end } : prev,
                    )
                  }
                  jumpToTime={mapPlayerSession.jumpToTime}
                  activeAlbum={
                    mapPlayerSession.savedAlbum || {
                      kind: "local",
                      id: "__temp_map_player__",
                      name: mapPlayerSession.title,
                      directories: [],
                      includeSubfolders: false,
                      includePhotos: true,
                      includeVideos: true,
                      stitch: true,
                      isMapCollection: true,
                      mapFilter: mapPlayerSession.mapFilter,
                    }
                  }
                  volume={mapPlayerHostProps.volume}
                  onVolumeChange={mapPlayerHostProps.onVolumeChange}
                  thumbnailScale={mapPlayerHostProps.thumbnailScale}
                  setThumbnailScale={mapPlayerHostProps.setThumbnailScale}
                  currentFootageScale={mapPlayerHostProps.currentFootageScale}
                  setCurrentFootageScale={mapPlayerHostProps.setCurrentFootageScale}
                  footageScrubScale={mapPlayerHostProps.footageScrubScale}
                  setFootageScrubScale={mapPlayerHostProps.setFootageScrubScale}
                  albumScrubScale={mapPlayerHostProps.albumScrubScale}
                  setAlbumScrubScale={mapPlayerHostProps.setAlbumScrubScale}
                  hoverThumbnailScale={mapPlayerHostProps.hoverThumbnailScale}
                  hoverThumbnailOffset={mapPlayerHostProps.hoverThumbnailOffset}
                  thumbnailLimit={mapPlayerHostProps.thumbnailLimit}
                  setThumbnailLimit={mapPlayerHostProps.setThumbnailLimit}
                  transitionDelay={mapPlayerHostProps.transitionDelay}
                  autoplayDelay={mapPlayerHostProps.autoplayDelay}
                  preloadBuffer={mapPlayerHostProps.preloadBuffer}
                  minScrubThumbnailSize={mapPlayerHostProps.minScrubThumbnailSize}
                  footageScrubRows={mapPlayerHostProps.footageScrubRows}
                  wheelScrubDelay={mapPlayerHostProps.wheelScrubDelay}
                  slowScrub1h={mapPlayerHostProps.slowScrub1h}
                  slowScrub4h={mapPlayerHostProps.slowScrub4h}
                  slowScrub12h={mapPlayerHostProps.slowScrub12h}
                  pictureDuration={mapPlayerHostProps.pictureDuration}
                  forceContinuousPlay={mapPlayerSession.isGroup ? groupLoop : mapPlayerHostProps.forceContinuousPlay}
                  setForceContinuousPlay={mapPlayerSession.isGroup ? setGroupLoop : mapPlayerHostProps.setForceContinuousPlay}
                  groupTitle={mapPlayerSession.isGroup ? mapPlayerSession.title : null}
                  mirrorToMain={mapPlayerSession.mirrorToMain}
                  onUpdateVideo={mapPlayerHostProps.onUpdateVideo}
                  onToggleExclude={mapPlayerHostProps.onToggleExclude}
                  onRelinkVideo={mapPlayerHostProps.onRelinkVideo}
                  onOpenFlags={mapPlayerHostProps.onOpenFlags}
                  includePhotos={mapPlayerHostProps.includePhotos}
                  onTogglePhotos={mapPlayerHostProps.onTogglePhotos}
                  includeVideos={mapPlayerHostProps.includeVideos}
                  onToggleVideos={mapPlayerHostProps.onToggleVideos}
                  isSystemModalOpen={mapPlayerHostProps.isSystemModalOpen || isSaveStitchModalOpen}
                  isMobileView={mapPlayerHostProps.isMobileView}
                  onOpenOnMap={(videoId, coords) => {
                    // With the map in its own window both can be seen at once, so keep playing.
                    if (!mapPopup && !mapPlayerPopup) setMapPlayerSession(null);
                    const pt = findMapPoint(videoId, null, coords);
                    if (pt) showInSpotlight(pt);
                    else if (coords) flyTo(coords, 12);
                  }}
                />
              </div>
            </div>,
          playerSlot,
        )}
      {isSaveStitchModalOpen &&
        mapPlayerSession &&
        createPortal(
          <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setIsSaveStitchModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-zinc-950 border border-zinc-700 shadow-2xl overflow-hidden text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/70">
              <div className="flex items-center gap-2">
                <Save className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Save Stitch as Album</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSaveStitchModalOpen(false)}
                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleConfirmSaveStitchAlbum();
              }}
              className="p-4 space-y-3"
            >
              <p className="text-xs text-zinc-400">
                Save these{" "}
                <span className="text-zinc-200 font-semibold">
                  {mapPlayerSession.videos.length.toLocaleString()} stitched items
                </span>{" "}
                with their GPS coordinates as a permanent album.
              </p>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-zinc-300">
                  Album Name
                </label>
                <input
                  ref={saveStitchInputRef}
                  type="text"
                  value={saveStitchAlbumName}
                  onChange={(e) => {
                    setSaveStitchAlbumName(e.target.value);
                    if (saveStitchError) setSaveStitchError(null);
                  }}
                  placeholder="Enter album name..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 focus:border-emerald-500 focus:outline-none text-xs text-white"
                />
                {saveStitchError && (
                  <p className="text-[11px] text-rose-400">{saveStitchError}</p>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setIsSaveStitchModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Create Album</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
          surfacePortalTarget(saveStitchWindow),
        )}
    </div>
  );
};

export default WorldMapView;
