import { useState, useRef, useEffect, useMemo, useCallback, DragEvent, Profiler } from "react";
import { createPortal } from "react-dom";
import UnifiedPlayer from "./components/UnifiedPlayer";
import CalendarSidebar from "./components/CalendarSidebar";
import AlbumDirectoryBrowser from "./components/AlbumDirectoryBrowser";
import { DateTakenWindow, type DateTakenChange } from "./components/DateTakenWindow";
import ThumbnailGridView from "./components/ThumbnailGridView";
import WorldMapView, { notifyMapAlbumFilesAdded, prewarmMapSessionCache } from "./components/WorldMapView";
import {
  BootStageItem,
  SafeModePromptModal,
  StartupSplashOverlay,
} from "./components/StartupSplashOverlay";
import {
  clearCrashStateAndResumeNormal,
  clearSafeModeKeyLatch,
  closeSafeModeCheckWindow,
  exportSafeModeConfigTxt,
  inspectAndRecordBootStart,
  isSafeModeKeyHeldSync,
  markBootHealthy,
  startBootLockupWatchdog,
  wasSafeModeKeyTriggered,
} from "./bootSafety";
import {
  flushUserStateBackupSave,
  hydrateUserStateFromNativeBackup,
  scheduleUserStateBackupSave,
} from "./services/userStateBackup";
import { clearAllRebuildable } from "./services/storageCacheManager";
import { RemixStudioView } from "./components/RemixStudioView";
import AlbumManager from "./components/AlbumManager";
import { ReadyView } from "./readyViews/ReadyView";
import { useReadyViews } from "./readyViews/useReadyViews";
import { preloadOfflineMap } from "./map/offlineMapData";
import { DriveAuthBar } from "./components/DriveAuthBar";
import SettingsManager from "./components/SettingsManager";
import SessionManager from "./components/SessionManager";
import FlagManager from "./components/FlagManager";
import { SessionsPhotosIcon } from "./components/SessionsPhotosIcon";
import { SelectedExplorerMedia } from "./components/LeftDriveExplorer";
import {
  isTauriDesktop,
  useSystemDrives,
  scanNativePaths,
  createNativeFileProxy,
  type AlbumFolderChanges,
  type NativeMediaEntry,
} from "./platformFs";
import { VideoFile, Album, AlbumScanStats, PlayerUiStateSnapshot, isYouTubeAlbum, YouTubeAlbum } from "./types";
import {
  buildVideoFilesForYouTubeAlbum,
  canonicalYouTubeThumbnailUrl,
  canonicalYouTubeVideoUrl,
  classifyYouTubeSourceUrl,
  convertYouTubeItemToVideoFile,
  extractYouTubeVideoId,
  getAllYouTubeWatchProgress,
  getYouTubeSettings,
} from "./youtube/youtubeStore";
import {
  checkCachedYouTubeVideos,
  ensureYouTubeReady,
  fetchYouTubePlaylistOrChannel,
  prefetchYouTubeStream,
} from "./youtube/youtubeService";
import {
  addManualVideosToYouTubeAlbum,
  syncAllYouTubeSources,
} from "./youtube/youtubeSync";
import {
  extractRealMediaGps,
  CURRENT_GPS_SCHEMA_VERSION,
  CALCULATED_GPS_SETTINGS_EVENT,
  CalculatedGpsSettings,
  GpsCoordinates,
  OPEN_MAP_EVENT,
  OPEN_SETTINGS_SECTION_EVENT,
  getCalculatedGpsSettings,
  setActiveAlbumVideosForCalculatedGps,
} from "./gpsUtils";
import {
  AlbumGpsSeedInput,
  getGpsFileKey,
  resolveRealGpsForVideoSync,
  resolveVideoGpsForMapAsync,
  seedAlbumGpsRecordsBulk,
} from "./gpsIndexStore";
import { hydrateManualGpsOverrides } from "./gpsManualStore";
import {
  PLAYER_AUDIO_SYNC_EVENT,
  PlayerAudioState,
  getPlayerAudioState,
  setPlayerAudioVolume,
  syncPlayerAudioFromExternal,
} from "./utils/playerAudioSync";
import { SavedFlag, getSavedFlags, verifyFlagInCurrentAlbum, findFlagVideo, buildStitchedPlaylistForFlags, resolveFlagParentAlbum } from "./flagsUtils";
import { isVideoMatchingSearch, getSearchEngineConfig, SearchScope, WatchHistoryItem, resolveHistoryItemAlbum } from "./searchUtils";
import {
  AlbumLastWatchedState,
  LastStateSnapshot,
  SavedCinemaGroup,
  SavedCinemaPlay,
  SavedWindowLayout,
  getAlbumLastWatchedState,
  getLastStateConfig,
  getLastStateSnapshot,
  saveAlbumLastWatchedState,
  saveLastStateSnapshot,
  isAnyLastStateOptionEnabled,
} from "./lastStateUtils";
import {
  AgeSearchConfig,
  getAgeSearchConfig,
  evaluateAgeSearchForTimestamp,
  getStoredAgeClockSubjects,
} from "./ageSearchUtils";
import { AgeClockSubject } from "./components/AgeClockHudOverlay";
import {
  safeLocalStorage,
  getGlobalTimeFormat,
  formatBytes,
  formatDuration,
  formatWindowsPath,
  formatFolderDisplay,
  getStartOfDay,
  getEndOfDay,
  getStartOfWeek,
  getEndOfWeek,
  getStartOfMonth,
  getEndOfMonth,
  getStartOfYear,
  getEndOfYear,
  getVideoDuration,
  globalDirHandle,
  thumbnailCache,
  thumbnailStageMap,
  filmstripCache,
  getThumbnailLimit,
  getTotalGeneratedThumbnailCount,
  generateThumb,
  generateFilmstrip,
  scanDirHandle,
  scanFiles,
  computeScanProgress,
  getGlobalFocusTime,
  setGlobalFocusTime,
  safePrompt,
  safeConfirm,
  safeAlert,
  setMediaRotation,
  loadMetadataCache,
  getCachedMetadata,
  updateCachedMetadata,
  saveMetadataCache,
  ThumbnailPrioritization,
  isPhoto,
  thumbnailFailCountMap,
  filmstripFailCountMap,
  extractDateFromName,
  DaypartFilter,
  isVideoMatchingDaypart,
  isUiBusy,
  markUiActivity,
  beginViewTransitionBusy,
  isMouseMoving,
  getMouseIdleRemainingMs,
  getThumbIdleConfig,
  MOUSE_IDLE_EVENT,
  isActiveVideoFilmstripHeldOff,
  isCurrentVideoFilmstripPlayingPriorityReady,
  wasLastFilmstripPreempted,
  isPlaybackSettling,
  shouldSuppressSecondaryDecodersDuringPlayback,
  invalidateThumbnailCount,
  BACKGROUND_PROCESSING_PAUSE_EVENT,
  isBackgroundProcessingPaused,
  isBackgroundProcessingPausedByUser,
  setBackgroundProcessingPaused,
  resetBackgroundProcessingPaused,
  doesMediaMatchAlbumEntry,
  normalizeMediaPathForMatch,
  compileAlbumEntryMatcher,
  doesVideoMatchCompiledEntries,
  collectMatchedAlbumEntriesForVideo,
  clearAllBackgroundMediaQueuesAndCaches,
  hasMapThumbWork,
  getMobileFiles,
  setThumbnailCacheEntry,
  SCRUB_THUMB_WIDTH_EVENT,
} from "./utils";
import { loadAllAlbumThumbRecords, type AlbumScrubSample } from "./albumThumbStore";

const getMediaDurationMs = (v?: VideoFile | null, photoDurationSec: number = 1): number => {
  if (!v) return 1000;
  if (isPhoto(v.file)) {
    return (v.duration && v.duration > 0 ? v.duration : photoDurationSec) * 1000;
  }
  if (v.duration && v.duration > 0) return v.duration * 1000;
  return 2000;
};

const sampleMediaForScanModal = (arr: VideoFile[], maxSamples: number = 600): VideoFile[] => {
  const len = arr.length;
  if (len <= maxSamples) return arr.slice();
  const out = new Array<VideoFile>(maxSamples);
  const stride = (len - 1) / (maxSamples - 1);
  for (let i = 0; i < maxSamples; i++) {
    out[i] = arr[Math.min(len - 1, Math.round(i * stride))];
  }
  return out;
};

const fastCompareVideos = (a: VideoFile, b: VideoFile): number => {
  if (a.startTime !== b.startTime) return a.startTime - b.startTime;
  const pathA = a.absolutePath || a.relativePath || a.name;
  const pathB = b.absolutePath || b.relativePath || b.name;
  if (pathA !== pathB) return pathA < pathB ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
};

const getVideoDedupeKey = (v: VideoFile): string =>
  v.absolutePath
    ? `abs_${v.absolutePath.toLowerCase()}`
    : v.relativePath
      ? `rel_${v.relativePath.toLowerCase()}_${v.size}_${v.lastModified}`
      : `id_${v.id}`;

// Deduplicate overlapping files (e.g. across albums/backups) and guarantee strictly unique IDs
// so UnifiedPlayer's stitched timeline, ping-pong pre-buffer, and scrub bar advance cleanly across clips.
const prepareMapAlbumVideos = (items: VideoFile[]): VideoFile[] => {
  if (!items || items.length === 0) return [];
  const sorted = [...items].sort(fastCompareVideos);
  const seenKeys = new Set<string>();
  const seenSigs = new Set<string>();
  const seenIds = new Set<string>();
  const out: VideoFile[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i];
    if (!v) continue;
    const dedupeKey = getVideoDedupeKey(v);
    if (seenKeys.has(dedupeKey)) continue;

    const normName = (v.name || v.file?.name || "").trim().toLowerCase();
    const sz = Number.isFinite(v.size) ? v.size : v.file?.size || 0;
    const lm = Number.isFinite(v.lastModified) ? v.lastModified : v.file?.lastModified || 0;
    const sigKey =
      sz > 0 && lm > 0 && normName
        ? `${normName}|${sz}|${lm}|${Math.round((v.startTime || 0) / 1000)}`
        : "";
    if (sigKey && seenSigs.has(sigKey)) continue;

    seenKeys.add(dedupeKey);
    if (sigKey) seenSigs.add(sigKey);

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
    out.push(item);
  }
  return out;
};

const FAST_PHOTO_EXT_RE = /\.(jpg|jpeg|png|heic|gif)$/i;

const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, 0));
import {
  Loader2,
  Clapperboard,
  Popcorn,
  LayoutGrid,
  Library,
  Play,
  Pause,
  RefreshCw,
  FolderCog,
  Square,
  CheckSquare,
  X,
  Hourglass,
  Settings,
  Check,
  AlertTriangle,
  FolderOpen,
  Info,
  Menu,
  Activity,
  Clock,
  Sun,
  Moon,
  Lock,
  Unlock,
  Maximize2,
  Minimize2,
  Flag,
  HardDrive,
  ListChecks,
  Bookmark,
  MapPin,
  Youtube,
  Database,
  ChevronRight,
  ChevronDown,
  Wand2,
  ExternalLink,
  Monitor,
  ArrowDownLeft,
} from "lucide-react";
import {
  isWheelFontZoomEnabled,
  setWheelFontZoomEnabled,
  getColorTheme,
  setColorTheme,
} from "./appearanceUtils";
import {
  toggleFullscreenNative,
  enterFullscreenNative,
  exitFullscreenNative,
  isFullscreenActive,
  isStitchPlayerLocked,
} from "./tauriWindowUtils";
import { motion, AnimatePresence } from "motion/react";
import { get, set, keys, del } from "idb-keyval";
import {
  CachedAlbumMediaRecord,
  loadAlbumMediaCache,
  rehydrateCachedVideo,
  rehydrateCachedVideos,
  saveAlbumMediaCacheNow,
  scheduleAlbumMediaCacheSave,
  serializeVideoToCacheEntry,
} from "./albumMediaCache";
import {
  BG_IDLE_SETTINGS_EVENT,
  getBackgroundIdleSettings,
  startBackgroundLibraryWorker,
  stopBackgroundLibraryWorker,
} from "./backgroundLibraryWorker";
import DiagnosticsModal from "./components/DiagnosticsModal";
import ScanGeekMetricsModal, { ScanTelemetrySample } from "./components/ScanGeekMetricsModal";
import TimelineBuildingOverlay, { TimelineBuildProgressState } from "./components/TimelineBuildingOverlay";
import UpdatePromptModal from "./components/UpdatePromptModal";
import { LiquidFlowAdvisorToast } from "./components/LiquidFlowAdvisorToast";
import LiquidFlowExportQueueModal from "./components/LiquidFlowExportQueueModal";
import {
  formatEtaDuration,
  rifeExportQueue,
  useRifeExportQueue,
} from "./rifeExportQueue";
import {
  reportDiagnostic,
  getDiagnostics,
  registerAppPerformanceInspector,
  onReactProfileRender,
  recordSubsystemActivity,
} from "./diagnostics";
import {
  getCurrentDisplayVersion,
  resolveRuntimeAppVersion,
  useAppVersion,
} from "./config/version";
import {
  ALWAYS_CHECK_INTERVAL_MS,
  AvailableUpdateInfo,
  OPEN_UPDATE_MODAL_EVENT,
  UPDATER_PREFS_EVENT,
  UpdateCheckResult,
  WEEK_MS,
  checkForAppUpdate,
  clearSnooze,
  closePendingUpdateHandle,
  getLastUpdateCheckAt,
  getUpdaterPrefs,
  isSnoozed,
  isTauriRuntime,
} from "./services/updaterService";
import { ContextMenuProvider } from "./context/ContextMenuContext";
import { BookmarkManager } from "./components/BookmarkManager";
import { useReportFullscreen } from "./fullscreenState";
import { GlobalToast } from "./components/GlobalToast";
import { BrokenFileCard } from "./components/BrokenFileCard";
import RifeExportModal from "./components/RifeExportModal";
import { showAppToast } from "./toastUtils";
import {
  ContextMenuHandlers,
  ContextMenuTarget,
  getVideoAbsoluteOrRelativePath,
  normalizeContextPathForDisplay,
  normalizeContextPathKey,
} from "./contextMenuTypes";
import {
  BookmarkItem,
  findBookmarkByPath,
  getBookmarks,
  removeBookmark,
} from "./bookmarksUtils";
import {
  DOCKABLE_PANELS,
  DOCKABLE_PANEL_MAP,
  DockablePanelId,
  MonitorInfo,
  MonitorSnapPreset,
  MultiScreenPreferences,
  PanelWindowGeometry,
  WindowLayoutPreset,
} from "./multiscreen/multiScreenTypes";
import {
  deleteLayoutPreset,
  duplicateLayoutPreset,
  getAllDockablePanelIds,
  listAvailableMonitors,
  loadLastSessionLayoutSnapshot,
  loadMultiScreenPrefs,
  loadSavedLayouts,
  nativeFocusDetachedPanel,
  nativeGetCaptionsWindow,
  nativeGetDetachedPanelWindows,
  nativeGetMainWindowGeometry,
  nativeMovePanelToMonitor,
  nativeRedockAllPanels,
  nativeSetDetachedPanelGeometry,
  nativeSetMainWindowGeometry,
  nativeRestoreCaptionsWindow,
  overwriteLayoutPreset,
  renameLayoutPreset,
  saveLastSessionLayoutSnapshot,
  saveLayoutsList,
  saveMultiScreenPrefs,
  saveNewLayoutPreset,
  toSavedPanelEntry,
  isOnSomeMonitor,
  setDefaultLayoutPreset,
} from "./multiscreen/multiScreenStore";
import { eventWindow, SurfaceWindowContext } from "./multiscreen/surfaceContext";
import { MapPreviewOverlay } from "./components/MapPreviewSurfaces";
import { MapGroupBanner, MapGroupMirrorOverlay } from "./components/MapGroupSurfaces";
import { dismissGroupMirror, setGroupLoop, useGroupLoop, type MapGroup } from "./components/mapGroupPlayback";
import { ResumeNotice } from "./components/ResumeNotice";
import { LockNotice } from "./components/LockNotice";
import {
  refuseWhileLocked,
  showLockNotice,
  unlessLocked,
  useFrozenWhile,
  usePlayerLocked,
} from "./playerLock";
import { carryOnByHand, getWatchProgress, openByHand, setResumeNotice, setWatchedByHand, startOverByHand } from "./resumePlayback";
import { saveResumeFile, setStateSaver, waitForDrivesAfterBoot } from "./startup";
import { rescanClosedAlbum, saveRescan } from "./cinema/rescanAlbum";
import { CinemaView } from "./cinema/CinemaView";
import { CinemaPlayerBar } from "./cinema/CinemaPlayerBar";
import {
  isCinemaBig,
  isFromMainCinema,
  setFromMainCinema,
  LEAVE_FULLSCREEN_EVENT,
  loadCinemaPrefs,
  restoreCinemaBig,
  type CinemaPlayItem,
  type CinemaPlayRequest,
} from "./cinema/cinemaSession";
import { openPanelPopup, type PanelPopupHandle } from "./multiscreen/panelPopup";
import { setPanelWindowFullscreen } from "./multiscreen/panelWindowControls";
import { LayoutManagerModal } from "./components/multiscreen/LayoutManagerModal";
import { UndockableView } from "./components/multiscreen/UndockableView";
import { HotkeyHints } from "./components/HotkeyHints";
import { ScreensMenu } from "./components/multiscreen/ScreensMenu";

interface UndockPanelOptions {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  maximized?: boolean;
  fullscreen?: boolean;
  alwaysOnTop?: boolean;
  monitorIndex?: number | null;
  preset?: MonitorSnapPreset;
  skipMainSwitch?: boolean;
  /** Says nothing when the window can't be opened. */
  isQuiet?: boolean;
}

/** Start screen row for the update check: "Snoozed" right away while the user has update checks snoozed. */
/** Enough to go on with a show after a restart, without saving a thousand episodes every second. */
const MAX_SAVED_CINEMA_ITEMS = 60;
/** All files of the vacation that plays, written once when it starts because there can be thousands. */
const CINEMA_TRIP_KEY = "stitch_dvr_cinema_trip";

const getInitialUpdateStage = (): BootStageItem =>
  isTauriRuntime() && isSnoozed()
    ? { id: "updates", label: "Check for updates", status: "skipped", detail: "Snoozed" }
    : { id: "updates", label: "Check for updates", status: "pending" };

export default function App() {
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const rifeQueueSnapshot = useRifeExportQueue();
  const [startupLastState] = useState(() => {
    const cfg = getLastStateConfig();
    const snap = getLastStateSnapshot();
    const anyEnabled = isAnyLastStateOptionEnabled(cfg);
    return {
      cfg,
      snap: anyEnabled ? snap : null,
      anyEnabled,
    };
  });
  const standaloneMediaPath = useMemo(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("standaloneMedia");
    return raw && raw.trim() ? raw.trim() : null;
  }, []);
  const [safeModeKeyTriggered, setSafeModeKeyTriggered] = useState(() => wasSafeModeKeyTriggered());
  const [bootInspection] = useState(() => inspectAndRecordBootStart());
  const [bootMode, setBootMode] = useState<"prompt" | "normal" | "safe" | "no-map">(() =>
    wasSafeModeKeyTriggered()
      ? "safe"
      : bootInspection.shouldPromptSafeMode
        ? "prompt"
        : "normal",
  );
  const [bootMapDisabled, setBootMapDisabled] = useState(() => wasSafeModeKeyTriggered());
  const [splashVisible, setSplashVisible] = useState(() =>
    wasSafeModeKeyTriggered()
      ? !standaloneMediaPath
      : !bootInspection.shouldPromptSafeMode && !standaloneMediaPath,
  );
  const [splashFadingOut, setSplashFadingOut] = useState(false);
  const [bootProgressPct, setBootProgressPct] = useState(() => (wasSafeModeKeyTriggered() ? 100 : 6));
  const [bootStages, setBootStages] = useState<BootStageItem[]>(() =>
    wasSafeModeKeyTriggered()
      ? [
          { id: "album", label: "Loading Album", status: "skipped", detail: "Not resumed" },
          { id: "config", label: "Player Configuration", status: "skipped", detail: "Not resumed" },
          { id: "map", label: "Map", status: "skipped", detail: "Not resumed" },
          { id: "updates", label: "Check for updates", status: "skipped", detail: "Safe Mode" },
        ]
      : [
          { id: "album", label: "Loading Album", status: "pending" },
          { id: "config", label: "Player Configuration", status: "pending" },
          { id: "map", label: "Map", status: "pending" },
          getInitialUpdateStage(),
        ],
  );
  const [bootRunSeq, setBootRunSeq] = useState(0);
  const bootBgCancelRef = useRef(false);
  const bootStartedRef = useRef(false);
  const dismissSplashRef = useRef<(() => void) | null>(null);
  const splashSkippedManuallyRef = useRef(false);
  const isSafeModeActive = bootMode === "safe";

  const isRestoringLastStateRef = useRef<boolean>(
    !wasSafeModeKeyTriggered() &&
      !bootInspection.shouldPromptSafeMode &&
      !standaloneMediaPath &&
      Boolean(startupLastState.cfg.reloadLastAlbum && startupLastState.snap?.albumId)
  );
  const isOpeningAlbumRef = useRef<boolean>(false);
  const openingAlbumTokenRef = useRef<number>(0);
  const [liveLiquidFlowStatus, setLiveLiquidFlowStatus] = useState<{
    job: { percent: number; stage: string; targetFps: number; message?: string } | null;
    dismissed: boolean;
  }>({ job: null, dismissed: false });

  useEffect(() => {
    const onLiveStatus = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail) {
        setLiveLiquidFlowStatus({
          job: detail.job || null,
          dismissed: Boolean(detail.dismissed),
        });
      }
    };
    window.addEventListener("stitch-liquidflow-live-status", onLiveStatus);
    return () =>
      window.removeEventListener("stitch-liquidflow-live-status", onLiveStatus);
  }, []);

  const isMobileDevice = useMemo(() => {
    if (typeof window === "undefined") return false;
    return (
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      ("maxTouchPoints" in navigator && navigator.maxTouchPoints > 1 && window.innerWidth < 1024)
    );
  }, []);

  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdateInfo | null>(null);
  const availableUpdateRef = useRef<AvailableUpdateInfo | null>(null);
  useEffect(() => {
    availableUpdateRef.current = availableUpdate;
  }, [availableUpdate]);

  useEffect(() => {
    const syncStoredVersion = (versionLabel: string) => {
      const storedVersion = safeLocalStorage.getItem("stitch_dvr_version");
      if (storedVersion !== versionLabel) {
        console.log(`[SYSTEM] Upgrading from ${storedVersion || "older version"} to ${versionLabel}. Preserving user configurations.`);
        thumbnailCache.clear();
        filmstripCache.clear();
        safeLocalStorage.setItem("stitch_dvr_version", versionLabel);
      }
    };

    let cancelled = false;
    void resolveRuntimeAppVersion().then((info) => {
      if (!cancelled) {
        syncStoredVersion(info.displayVersion);
      }
    });
    if (isTauriDesktop()) {
      void ensureYouTubeReady();
    }

    const handleOpenUpdateModal = (e: Event) => {
      const detail = (e as CustomEvent<AvailableUpdateInfo>)?.detail;
      if (detail) {
        setAvailableUpdate(detail);
      }
    };
    window.addEventListener(OPEN_UPDATE_MODAL_EVENT, handleOpenUpdateModal);

    let checkInFlight = false;
    const runBackgroundUpdateCheck = (ignoreSnooze: boolean) => {
      if (cancelled || !isTauriRuntime() || checkInFlight || availableUpdateRef.current) {
        return;
      }
      checkInFlight = true;
      checkForAppUpdate({ ignoreSnooze })
        .then((result) => {
          if (cancelled) {
            if (result.status === "update-available") {
              void closePendingUpdateHandle(result.update.handle);
            }
            return;
          }
          if (result.status === "update-available") {
            if (availableUpdateRef.current) {
              void closePendingUpdateHandle(result.update.handle);
            } else {
              setAvailableUpdate(result.update);
            }
          }
        })
        .catch(() => {
          // Non-blocking background check fails quietly offline or outside desktop bundle
        })
        .finally(() => {
          checkInFlight = false;
        });
    };

    // When launching directly without splash (e.g. Safe Mode prompt or standalone media file), run a gentle background check.
    // Otherwise, the startup loading screen runs "Check for updates" as its final visible stage.
    let bootTimer: ReturnType<typeof setTimeout> | null = null;
    if (
      isTauriRuntime() &&
      !wasSafeModeKeyTriggered() &&
      (bootInspection.shouldPromptSafeMode || Boolean(standaloneMediaPath))
    ) {
      const initialPrefs = getUpdaterPrefs();
      if (initialPrefs.alwaysCheck || !isSnoozed()) {
        bootTimer = setTimeout(() => {
          runBackgroundUpdateCheck(initialPrefs.alwaysCheck);
        }, 1500);
      }
    }

    // 24/7 periodic background update scheduler:
    // - Always Check enabled: calls home once every 4 hours.
    // - Otherwise: checks every 15 minutes whether an active snooze expired or the configured N-week interval elapsed.
    let alwaysCheckTimer: ReturnType<typeof setInterval> | null = null;
    let snoozeHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const scheduleBackgroundChecks = (triggerImmediateIfDue = false) => {
      if (alwaysCheckTimer) {
        clearInterval(alwaysCheckTimer);
        alwaysCheckTimer = null;
      }
      if (snoozeHeartbeatTimer) {
        clearInterval(snoozeHeartbeatTimer);
        snoozeHeartbeatTimer = null;
      }
      if (!isTauriRuntime()) return;

      const prefs = getUpdaterPrefs();
      if (prefs.alwaysCheck) {
        if (
          triggerImmediateIfDue &&
          Date.now() - getLastUpdateCheckAt() >= ALWAYS_CHECK_INTERVAL_MS
        ) {
          runBackgroundUpdateCheck(true);
        }
        alwaysCheckTimer = setInterval(() => {
          if (getUpdaterPrefs().alwaysCheck) {
            runBackgroundUpdateCheck(true);
          }
        }, ALWAYS_CHECK_INTERVAL_MS);
      } else {
        const HEARTBEAT_MS = 15 * 60 * 1000;
        snoozeHeartbeatTimer = setInterval(() => {
          const latest = getUpdaterPrefs();
          if (latest.alwaysCheck) return;
          if (latest.snoozedUntil !== null) {
            if (Date.now() >= latest.snoozedUntil) {
              clearSnooze();
              runBackgroundUpdateCheck(false);
            }
          } else {
            const lastCheck = getLastUpdateCheckAt();
            if (lastCheck > 0 && Date.now() - lastCheck >= latest.snoozeWeeks * WEEK_MS) {
              runBackgroundUpdateCheck(false);
            }
          }
        }, HEARTBEAT_MS);
      }
    };

    scheduleBackgroundChecks(false);
    const handlePrefsChange = () => {
      scheduleBackgroundChecks(true);
    };
    window.addEventListener(UPDATER_PREFS_EVENT, handlePrefsChange);

    return () => {
      cancelled = true;
      if (bootTimer) clearTimeout(bootTimer);
      if (alwaysCheckTimer) clearInterval(alwaysCheckTimer);
      if (snoozeHeartbeatTimer) clearInterval(snoozeHeartbeatTimer);
      window.removeEventListener(OPEN_UPDATE_MODAL_EVENT, handleOpenUpdateModal);
      window.removeEventListener(UPDATER_PREFS_EVENT, handlePrefsChange);
    };
  }, []);

  const [videos, setVideos] = useState<VideoFile[]>([]);
  const [activePlayingVideo, setActivePlayingVideo] = useState<VideoFile | null>(null);
  const activePlayingVideoRef = useRef<VideoFile | null>(null);
  useEffect(() => {
    activePlayingVideoRef.current = activePlayingVideo;
  }, [activePlayingVideo]);
  const [timeRange, setTimeRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [sourceFoldersHeight, setSourceFoldersHeight] = useState(64);
  const [sourceFoldersContextMenu, setSourceFoldersContextMenu] = useState<{ x: number, y: number, dir: string } | null>(null);

  useEffect(() => {
    const handleGlobalPointerDown = (e: PointerEvent) => {
      if (sourceFoldersContextMenu) {
        const target = e.target as HTMLElement;
        if (!target.closest('.source-folders-context-menu')) {
          setSourceFoldersContextMenu(null);
        }
      }
    };
    window.addEventListener("pointerdown", handleGlobalPointerDown);
    return () => window.removeEventListener("pointerdown", handleGlobalPointerDown);
  }, [sourceFoldersContextMenu]);

  // Immediately reflect duration refinements from video element metadata
  useEffect(() => {
    const handleDurationRefined = (e: CustomEvent) => {
      const { id, duration } = e.detail || {};
      if (!id || typeof duration !== "number" || duration <= 0) return;
      setVideos((prev) => {
        let changed = false;
        const next = prev.map((v) => {
          if (v.id === id && (!v.refined || Math.abs(v.duration - duration) > 0.5)) {
            changed = true;
            return { ...v, duration, refined: true };
          }
          return v;
        });
        if (changed) {
          videosRef.current = next;
          if (activeAlbumIdRef.current) {
            albumVideosCacheRef.current[activeAlbumIdRef.current] = [...next];
          }
          return next;
        }
        return prev;
      });
    };
    window.addEventListener("duration-refined", handleDurationRefined as EventListener);
    return () => window.removeEventListener("duration-refined", handleDurationRefined as EventListener);
  }, []);

  const videosRef = useRef<VideoFile[]>([]);
  const [folderFilterContext, setFolderFilterContext] = useState<string | null>(
    null,
  );
  
  const [isMobileView, setIsMobileView] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_is_mobile");
    if (saved !== null) return saved === "true";
    return window.innerWidth < 768;
  });
  const [isSessionsOpen, setIsSessionsOpen] = useState<boolean>(() =>
    Boolean(startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.isSessionsOpen)
  );
  const [isFlagsOpen, setIsFlagsOpen] = useState<boolean>(() =>
    Boolean(startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.isFlagsOpen)
  );
  const [isBookmarksOpen, setIsBookmarksOpen] = useState<boolean>(() =>
    Boolean(startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.isBookmarksOpen)
  );
  const [contextRifeVideo, setContextRifeVideo] = useState<VideoFile | null>(null);
  const playbackQueueRef = useRef<VideoFile[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // V22.4e: Persistent right panel pin state (dock side-by-side and resize center windows)
  const [isRightPanelPinned, setIsRightPanelPinned] = useState<boolean>(() => {
    return safeLocalStorage.getItem("stitch_dvr_panel_pinned") === "true";
  });

  const handleToggleRightPanelPinned = useCallback(() => {
    setIsRightPanelPinned((prev) => {
      const next = !prev;
      safeLocalStorage.setItem("stitch_dvr_panel_pinned", next.toString());
      return next;
    });
  }, []);

  const [isLeftPanelHidden, setIsLeftPanelHidden] = useState<boolean>(() => {
    return safeLocalStorage.getItem("stitch_dvr_left_panel_hidden") === "true";
  });

  const handleToggleLeftPanelHidden = useCallback((next?: boolean) => {
    setIsLeftPanelHidden((prev) => {
      const resolved = typeof next === "boolean" ? next : !prev;
      safeLocalStorage.setItem("stitch_dvr_left_panel_hidden", resolved ? "true" : "false");
      return resolved;
    });
  }, []);

  const [isWheelZoomActive, setIsWheelZoomActive] = useState<boolean>(() => isWheelFontZoomEnabled());
  const [currentTheme, setCurrentTheme] = useState<string>(() => getColorTheme());
  const [isAppFullscreen, setIsAppFullscreen] = useState<boolean>(false);
  useReportFullscreen(window, isAppFullscreen);
  const [isPlayerFullWindow, setIsPlayerFullWindow] = useState<boolean>(false);

  useEffect(() => {
    const handleFullWindowSync = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail && typeof detail.isFullWindow === "boolean") {
        setIsPlayerFullWindow(detail.isFullWindow);
      }
    };
    window.addEventListener("stitch-fullwindow-change", handleFullWindowSync);
    return () => window.removeEventListener("stitch-fullwindow-change", handleFullWindowSync);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    if (isStitchPlayerLocked()) {
      showLockNotice();
      return;
    }
    const nextState = await toggleFullscreenNative();
    setIsAppFullscreen(nextState);
  }, []);

  useEffect(() => {
    const handleKey = async (e: KeyboardEvent) => {
      // Undocked windows go in and out of full screen on their own.
      if (eventWindow(e) !== window) return;
      if (isStitchPlayerLocked()) {
        // Locked player owns all keyboard input (only 'U' or PIN digits inside keypad allowed).
        return;
      }

      // V22.4e: Ignore all hotkeys while typing into any text input or editable element across the entire app!
      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isTextInput =
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable ||
        Boolean(target?.closest?.('input, textarea, [contenteditable="true"]'));
      if (isTextInput) {
        return;
      }

      // F11: Toggle Fullscreen (strictly check F11 key/code to never intercept 'z')
      if (e.key === "F11" || e.code === "F11") {
        e.preventDefault();
        const nextState = await toggleFullscreenNative();
        setIsAppFullscreen(nextState);
        return;
      }

      // Escape: Exit Fullscreen if active
      if (e.key === "Escape" || e.code === "Escape") {
        const active = await isFullscreenActive();
        if (active) {
          e.preventDefault();
          await exitFullscreenNative();
          setIsAppFullscreen(false);
        }
      }
    };

    const handleFullscreenSync = async (e?: Event) => {
      const detail = (e as CustomEvent | undefined)?.detail;
      if (detail && typeof detail.isFullscreen === "boolean") {
        setIsAppFullscreen(detail.isFullscreen);
      }
      const active = await isFullscreenActive();
      setIsAppFullscreen(active);
    };

    let resizeSyncTimer: ReturnType<typeof setTimeout> | null = null;
    const handleResizeSync = () => {
      if (resizeSyncTimer) clearTimeout(resizeSyncTimer);
      resizeSyncTimer = setTimeout(() => {
        void handleFullscreenSync();
      }, 120);
    };

    window.addEventListener("keydown", handleKey);
    document.addEventListener("fullscreenchange", handleFullscreenSync);
    document.addEventListener("webkitfullscreenchange", handleFullscreenSync);
    window.addEventListener("stitch-fullscreen-change", handleFullscreenSync);
    window.addEventListener("resize", handleResizeSync);
    window.addEventListener("focus", handleResizeSync);

    // Initial query on mount
    isFullscreenActive().then(setIsAppFullscreen).catch(() => {});

    return () => {
      if (resizeSyncTimer) clearTimeout(resizeSyncTimer);
      window.removeEventListener("keydown", handleKey);
      document.removeEventListener("fullscreenchange", handleFullscreenSync);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenSync);
      window.removeEventListener("stitch-fullscreen-change", handleFullscreenSync);
      window.removeEventListener("resize", handleResizeSync);
      window.removeEventListener("focus", handleResizeSync);
    };
  }, []);

  useEffect(() => {
    const handleWheelZoomChange = (e: any) => {
      setIsWheelZoomActive(isWheelFontZoomEnabled());
    };
    const handleThemeChange = (e: any) => {
      setCurrentTheme(getColorTheme());
    };
    window.addEventListener("stitch-wheel-zoom-lock-changed", handleWheelZoomChange);
    window.addEventListener("stitch-theme-changed", handleThemeChange);
    window.addEventListener("stitch-appearance-changed", handleWheelZoomChange);
    return () => {
      window.removeEventListener("stitch-wheel-zoom-lock-changed", handleWheelZoomChange);
      window.removeEventListener("stitch-theme-changed", handleThemeChange);
      window.removeEventListener("stitch-appearance-changed", handleWheelZoomChange);
    };
  }, []);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_is_mobile", isMobileView.toString());
  }, [isMobileView]);

  type AppViewMode = "player" | "list" | "thumbnails" | "albums" | "settings" | "sessions" | "map" | "remix" | "cinema";
  const [viewMode, setViewModeRaw] = useState<AppViewMode>(() => {
    if (wasSafeModeKeyTriggered() || bootInspection.shouldPromptSafeMode) {
      return "albums";
    }
    if (startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.viewMode) {
      const savedMode = startupLastState.snap.viewMode;
      // Only launch straight into player view if reloadLastAlbum is active with a saved album
      if (savedMode === "player" && (!startupLastState.cfg.reloadLastAlbum || !startupLastState.snap.albumId)) {
        return "albums";
      }
      return savedMode;
    }
    return "albums";
  });
  const setViewMode = useCallback((next: AppViewMode | ((prev: AppViewMode) => AppViewMode)) => {
    beginViewTransitionBusy(550);
    markUiActivity(450);
    setViewModeRaw(next);
  }, []);
  const viewModeRef = useRef(viewMode);
  // Screens that are in their own window. Each window shows the one real screen, not a copy.
  const [popups, setPopups] = useState<Partial<Record<DockablePanelId, PanelPopupHandle>>>({});

  // Change Date Taken stays open on top of every screen, for the files it was opened for.
  const [dateTakenRequest, setDateTakenRequest] = useState<{
    id: number;
    videos: VideoFile[];
    win: Window;
  } | null>(null);
  const isWritingDatesRef = useRef(false);
  const openDateTakenWindow = useCallback((files: VideoFile[], win: Window) => {
    if (refuseWhileLocked("any")) return;
    if (isWritingDatesRef.current) {
      showAppToast({
        variant: "info",
        title: "Still writing dates",
        message: "Wait until the open Change Date Taken window is done.",
      });
      return;
    }
    setDateTakenRequest({ id: Date.now(), videos: files, win });
  }, []);
  const applyDatesTaken = useCallback((changes: DateTakenChange[]) => {
    const startTimes = new Map(changes.map((c) => [c.video.id, c.timestampMs]));
    changes.forEach(({ video, timestampMs }) => {
      updateCachedMetadata(video.id, {
        name: video.name,
        size: video.size,
        startTime: timestampMs,
        userCalibrated: true,
      });
    });
    // Only the date: the files may have been changed in other ways since the window was opened.
    setVideos((prev) => {
      const next = prev.map((v) => {
        const startTime = startTimes.get(v.id);
        return startTime === undefined ? v : { ...v, startTime };
      });
      videosRef.current = next;
      return next;
    });
  }, []);
  const popupsRef = useRef(popups);
  const updatePopups = useCallback((panelId: DockablePanelId, popup: PanelPopupHandle | null) => {
    const next = { ...popupsRef.current };
    if (popup) next[panelId] = popup;
    else delete next[panelId];
    popupsRef.current = next;
    setPopups(next);
  }, []);
  const undockedPanels = useMemo(() => Object.keys(popups) as DockablePanelId[], [popups]);
  const playerPopup = popups.player ?? null;
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  const [timelineBuildState, setTimelineBuildState] = useState<TimelineBuildProgressState>({
    isOpen: false,
    albumName: "",
    stageLabel: "",
    stageIndex: 0,
    percent: 0,
    processed: 0,
    total: 0,
    startedAt: 0,
  });

  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [calculatedGpsSettings, setCalculatedGpsSettings] = useState<CalculatedGpsSettings>(() =>
    getCalculatedGpsSettings(),
  );
  const [mapFocusState, setMapFocusState] = useState<{
    videoId: string | null;
    coords: GpsCoordinates | null;
    zoom: number | null;
    reqId: number;
    pickGps?: boolean;
    pickVideo?: VideoFile | null;
  }>({ videoId: null, coords: null, zoom: null, reqId: 0, pickGps: false, pickVideo: null });
  const [focusedMapFilter, setFocusedMapFilter] = useState<{
    filter: NonNullable<Extract<Album, { kind?: "local" }>["mapFilter"]>;
    albumId?: string;
    albumName?: string;
    reqId: number;
  } | null>(null);

  const lastOpenedMediaFromMapAtRef = useRef<number>(0);
  // True from opening the map until the player is shown: Map then reopens exactly as it was left
  const keepMapViewRef = useRef(false);
  useEffect(() => {
    if (viewMode === "map") keepMapViewRef.current = true;
    else if (viewMode === "player") keepMapViewRef.current = false;
  }, [viewMode]);

  const handleOpenLocationOnMap = useCallback(
    (
      videoId?: string | null,
      coords?: GpsCoordinates | null,
      zoom?: number | null,
      pickOptions?: { pickGps?: boolean; video?: VideoFile | null },
    ) => {
      recordSubsystemActivity("UI", `Switched view -> map (focus=${videoId || "coords"})`);
      lastOpenedMediaFromMapAtRef.current = 0;
      setMapFocusState({
        videoId: videoId || null,
        coords: coords || null,
        zoom: zoom ?? null,
        reqId: Date.now() + Math.random(),
        pickGps: Boolean(pickOptions?.pickGps),
        pickVideo:
          pickOptions?.video || (videoId && videosRef.current.find((v) => v.id === videoId)) || null,
      });
      setViewMode("map");
      if (isMobileView) setIsMobileMenuOpen(false);
    },
    [isMobileView],
  );

  const handleTopNavMapClick = useCallback(async () => {
    if (viewMode === "map") {
      if (isMobileView) setIsMobileMenuOpen(false);
      return;
    }
    if (popupsRef.current.map) {
      // This tab is the map player or the remote then; leave the map window where it is.
      setViewMode("map");
      if (isMobileView) setIsMobileMenuOpen(false);
      return;
    }
    const openedAgo = Date.now() - lastOpenedMediaFromMapAtRef.current;
    const within20SecOfOpeningFromMap =
      lastOpenedMediaFromMapAtRef.current > 0 && openedAgo <= 20_000;

    if (within20SecOfOpeningFromMap) {
      lastOpenedMediaFromMapAtRef.current = 0;
      recordSubsystemActivity(
        "UI",
        `Switched view -> map (restoring previous map view within ${Math.round(openedAgo / 1000)}s)`,
      );
      setViewMode("map");
      if (isMobileView) setIsMobileMenuOpen(false);
      return;
    }

    // Only jump to the playing item when coming from the player, not back from Settings etc.
    const currentMedia = keepMapViewRef.current ? null : activePlayingVideoRef.current;
    if (currentMedia) {
      const fastReal = resolveRealGpsForVideoSync(currentMedia);
      if (fastReal) {
        handleOpenLocationOnMap(currentMedia.id, fastReal, 10.5);
        return;
      }
      // Transition to Map immediately without blocking the main thread;
      // WorldMapView will asynchronously build the map and focus this item once ready.
      handleOpenLocationOnMap(currentMedia.id, null, 10.5);
      return;
    }

    recordSubsystemActivity(
      "UI",
      `Switched view -> map (restoring previous map view, from ${viewMode})`,
    );
    setViewMode("map");
    if (isMobileView) setIsMobileMenuOpen(false);
  }, [handleOpenLocationOnMap, isMobileView, viewMode]);

  useEffect(() => {
    void hydrateManualGpsOverrides();
    const onQuota = () => setGmpQuotaExceeded(true);
    const onCalcSettings = (e: Event) => {
      const detail = (e as CustomEvent<CalculatedGpsSettings>).detail;
      setCalculatedGpsSettings(detail || getCalculatedGpsSettings());
    };
    const onOpenMap = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          videoId?: string | null;
          coords?: GpsCoordinates | null;
          pickGps?: boolean;
          video?: VideoFile | null;
        }>
      ).detail;
      handleOpenLocationOnMap(detail?.videoId || null, detail?.coords || null, undefined, {
        pickGps: Boolean(detail?.pickGps),
        video: detail?.video || null,
      });
    };
    const onOpenSettingsSection = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string; sectionId?: string }>).detail;
      try {
        if (detail?.tab) sessionStorage.setItem("stitch_dvr_settings_active_tab", detail.tab);
        if (detail?.sectionId) sessionStorage.setItem("stitch_dvr_settings_focus_section", detail.sectionId);
      } catch {}
      setViewMode("settings");
      if (isMobileView) setIsMobileMenuOpen(false);
    };
    window.addEventListener("gmp-quota-exceeded", onQuota);
    window.addEventListener(CALCULATED_GPS_SETTINGS_EVENT, onCalcSettings);
    window.addEventListener(OPEN_MAP_EVENT, onOpenMap);
    window.addEventListener(OPEN_SETTINGS_SECTION_EVENT, onOpenSettingsSection);
    return () => {
      window.removeEventListener("gmp-quota-exceeded", onQuota);
      window.removeEventListener(CALCULATED_GPS_SETTINGS_EVENT, onCalcSettings);
      window.removeEventListener(OPEN_MAP_EVENT, onOpenMap);
      window.removeEventListener(OPEN_SETTINGS_SECTION_EVENT, onOpenSettingsSection);
    };
  }, [handleOpenLocationOnMap, isMobileView]);

  useEffect(() => {
    if (viewMode === "player") {
      setFolderFilterContext(null);
    }
  }, [viewMode]);

  useEffect(() => {
    setActiveAlbumVideosForCalculatedGps(videos);
  }, [videos]);
  const [jumpToTime, setJumpToTime] = useState<{
    timestamp: number;
    videoId?: string;
    videoName?: string;
    offsetSec?: number;
    reqId: number;
    autoPlay?: boolean;
    fromSearch?: boolean;
  } | number | null>(null);

  // All items of a map thumbnail, playing in the main player in place of the album.
  const [mainGroup, setMainGroup] = useState<MapGroup | null>(null);
  const groupLoop = useGroupLoop();
  const mainGroupAlbum = useMemo<Album | null>(
    () =>
      mainGroup && {
        kind: "local",
        id: "__temp_map_group__",
        name: mainGroup.title,
        directories: [],
        includeSubfolders: false,
        includePhotos: true,
        includeVideos: true,
        stitch: true,
        isMapCollection: true,
      },
    [mainGroup?.title],
  );

  const [globalVolume, setGlobalVolume] = useState<number>(() => {
    if (
      startupLastState.cfg.restoreFullWorkspaceState &&
      typeof startupLastState.snap?.volume === "number" &&
      !isNaN(startupLastState.snap.volume)
    ) {
      const clamped = Math.max(0, Math.min(1, startupLastState.snap.volume));
      syncPlayerAudioFromExternal(clamped);
      return clamped;
    }
    return getPlayerAudioState().effectiveVolume;
  });

  useEffect(() => {
    const onAudioSync = (e: Event) => {
      const custom = e as CustomEvent<PlayerAudioState>;
      const eff = custom?.detail?.effectiveVolume;
      if (typeof eff === "number" && Number.isFinite(eff)) {
        setGlobalVolume((prev) => (Math.abs(prev - eff) > 0.0005 ? eff : prev));
      }
    };
    window.addEventListener(PLAYER_AUDIO_SYNC_EVENT, onAudioSync);
    return () => window.removeEventListener(PLAYER_AUDIO_SYNC_EVENT, onAudioSync);
  }, []);

  const handleGlobalVolumeChange = useCallback((newVol: number) => {
    const next = setPlayerAudioVolume(newVol);
    setGlobalVolume(next.effectiveVolume);
  }, []);

  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [diagnosticCounts, setDiagnosticCounts] = useState({ errors: 0, warns: 0 });

  useEffect(() => {
    const handleOpenDiag = () => setIsDiagnosticsOpen(true);
    window.addEventListener("open-diagnostics", handleOpenDiag);
    return () => window.removeEventListener("open-diagnostics", handleOpenDiag);
  }, []);

  useEffect(() => {
    const updateStats = () => {
      const logs = getDiagnostics();
      const nextErrors = logs.filter((l) => l.level === "ERROR").length;
      const nextWarns = logs.filter((l) => l.level === "WARN").length;
      setDiagnosticCounts((prev) =>
        prev.errors === nextErrors && prev.warns === nextWarns
          ? prev
          : { errors: nextErrors, warns: nextWarns }
      );
    };
    updateStats();
    window.addEventListener("stitch-diagnostic-event", updateStats);
    return () => window.removeEventListener("stitch-diagnostic-event", updateStats);
  }, []);

  const handleJumpToVideo = useCallback((
    timestamp: number,
    video?: VideoFile | string,
    options?: { autoPlay?: boolean; fromSearch?: boolean; offsetSec?: number }
  ) => {
    if (refuseWhileLocked()) return;
    const videoId = typeof video === "string" ? video : video?.id;
    const vName = typeof video === "object" && video !== null ? video.name : undefined;
    reportDiagnostic("INFO", "SEARCH", `User selected search item: "${vName || videoId || 'timestamp'}" at ${new Date(timestamp).toLocaleTimeString()}`, {
      timestamp,
      videoId,
      videoName: vName,
      offsetSec: options?.offsetSec,
    });
    setGlobalFocusTime(timestamp);

    // Identify target video and align lastViewedVideoId and activePlayingVideo immediately
    const allVids = videosRef.current;
    let targetVid: VideoFile | undefined;
    if (typeof video === "object" && video !== null) {
      targetVid = video;
    } else if (videoId) {
      targetVid = allVids.find((v) => v.id === videoId);
    } else {
      targetVid = allVids.find(
        (v) => timestamp >= v.startTime && timestamp < v.startTime + Math.max((v.duration || 0) * 1000, 1000)
      ) || allVids.find((v) => Math.abs(v.startTime - timestamp) < 15000);
    }

    if (targetVid) {
      setActivePlayingVideo(targetVid);
      setLastViewedVideoId(targetVid.id);
      setLastPlayedVideoName(targetVid.name);
      setFolderFilterContext(null);
    }

    // Ensure the target media is within timeline bounds
    setTimeRange((prevRange) => {
      if (!prevRange || timestamp < prevRange.start || timestamp > prevRange.end) {
        return {
          start: getStartOfDay(timestamp),
          end: getEndOfDay(timestamp),
        };
      }
      return prevRange;
    });
    const cfg = getSearchEngineConfig();
    const shouldAutoPlay = options?.autoPlay !== undefined
      ? options.autoPlay
      : (options?.fromSearch ? cfg.autoPlayOnJump : true);

    setJumpToTime({
      timestamp,
      videoId: targetVid?.id || videoId,
      videoName: vName,
      offsetSec: options?.offsetSec,
      autoPlay: shouldAutoPlay,
      fromSearch: options?.fromSearch ?? true,
      reqId: Date.now() + Math.random(),
    });
    setViewMode("player");
  }, []);
  const [lastViewedVideoId, setLastViewedVideoId] = useState<string | null>(
    null,
  );
  const [lastPlayedVideoName, setLastPlayedVideoName] = useState<string | null>(
    null,
  );
  const [listFocusSeq, setListFocusSeq] = useState<number>(0);
  const [includePhotos, setIncludePhotos] = useState<boolean>(() => {
    return safeLocalStorage.getItem("stitch_dvr_include_photos") === "true";
  });
  const [includeVideos, setIncludeVideos] = useState<boolean>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_include_videos");
    return saved !== "false";
  });
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchScope, setSearchScope] = useState<SearchScope>(() => {
    const incFolders = safeLocalStorage.getItem("stitch_dvr_search_inc_folders");
    const incFiles = safeLocalStorage.getItem("stitch_dvr_search_inc_files");
    return {
      includeFolders: incFolders === null ? true : incFolders === "true",
      includeFiles: incFiles === null ? true : incFiles === "true",
    };
  });
  const [isTimelineFiltered, setIsTimelineFiltered] = useState<boolean>(() =>
    Boolean(startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.isTimelineFiltered)
  );
  const [daypartFilter, setDaypartFilter] = useState<DaypartFilter>(() => {
    if (startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.daypartFilter) {
      return startupLastState.snap.daypartFilter;
    }
    return "all";
  });
  const [ageSearchConfig, setAgeSearchConfig] = useState<AgeSearchConfig>(() => getAgeSearchConfig());
  const [ageClockSubjects, setAgeClockSubjects] = useState<AgeClockSubject[]>(() => getStoredAgeClockSubjects());

  useEffect(() => {
    const handleAgeSearchUpdate = (e: any) => {
      if (e.detail) setAgeSearchConfig(e.detail);
      else setAgeSearchConfig(getAgeSearchConfig());
      setAgeClockSubjects(getStoredAgeClockSubjects());
    };
    window.addEventListener("stitch-age-search-config-changed" as any, handleAgeSearchUpdate);
    return () => {
      window.removeEventListener("stitch-age-search-config-changed" as any, handleAgeSearchUpdate);
    };
  }, []);

  const [albums, setAlbums] = useState<Album[]>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_albums");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((a: any) => ({
            ...a,
            directories: Array.isArray(a.directories)
              ? a.directories
              : Array.isArray(a.folders)
                ? a.folders
                : [],
          }));
        }
        return parsed;
      } catch (err) {
        console.error("Failed to parse saved albums", err);
      }
    }
    // Default single example album
    return [
      {
        id: "album_default_1",
        name: "Example Album",
        directories: [],
        includeSubfolders: true,
      },
    ];
  });

  // Save to localStorage + native disk backup whenever albums list changes
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_albums", JSON.stringify(albums));
    scheduleUserStateBackupSave();
  }, [albums]);

  // Hydrate albums & settings from native backup if WebView2 ever launched with an empty/fresh profile,
  // and keep the atomic disk backup synced across edits and shutdown.
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    void hydrateUserStateFromNativeBackup().then((result) => {
      if (cancelled) return;
      if (result.restoredAlbums && result.restoredAlbums.length > 0) {
        console.log(
          `[UserStateBackup] Restored ${result.restoredAlbums.length} album(s) and ${result.restoredKeyCount} setting key(s) from persistent backup.`,
        );
        setAlbums(result.restoredAlbums);
      }
    });

    const handleFlush = () => {
      void flushUserStateBackupSave();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        void flushUserStateBackupSave();
      }
    };
    window.addEventListener("beforeunload", handleFlush);
    window.addEventListener("pagehide", handleFlush);
    document.addEventListener("visibilitychange", handleVisibility);
    const syncTimer = window.setInterval(handleFlush, 15000);

    return () => {
      cancelled = true;
      window.removeEventListener("beforeunload", handleFlush);
      window.removeEventListener("pagehide", handleFlush);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(syncTimer);
    };
  }, []);

  const albumsLiveRef = useRef<Album[]>(albums);
  albumsLiveRef.current = albums;

  // Global Idle Background Process (Update 1): pre-caches albums, parses GPS,
  // prepares thumbs/filmstrips & re-scans stale caches (>30d default) across ALL views.
  useEffect(() => {
    const startIfEnabled = () => {
      if (getBackgroundIdleSettings().enabled) {
        startBackgroundLibraryWorker({
          getAlbums: () => albumsLiveRef.current,
          getCachedVideos: (albumId) => albumVideosCacheRef.current[albumId],
          onAlbumVideosLoaded: (albumId, loadedVids, stats) => {
            albumVideosCacheRef.current[albumId] = loadedVids;
            if (stats) {
              setAlbums((prev) =>
                prev.map((a) => (a.id === albumId ? { ...a, scanStats: stats } : a)),
              );
            }
          },
          getPictureDuration: () => {
            const raw = parseFloat(safeLocalStorage.getItem("stitch_dvr_picture_duration") || "");
            return Number.isFinite(raw) && raw > 0 ? raw : 5;
          },
          getIsScanningActive: () => Boolean(isScanningDirsRef.current),
        });
      } else {
        stopBackgroundLibraryWorker();
      }
    };
    startIfEnabled();
    window.addEventListener(BG_IDLE_SETTINGS_EVENT, startIfEnabled);
    return () => {
      window.removeEventListener(BG_IDLE_SETTINGS_EVENT, startIfEnabled);
      stopBackgroundLibraryWorker();
    };
  }, []);

  // Clipboard Watcher for YouTube URLs
  const [clipboardYouTubeToast, setClipboardYouTubeToast] = useState<{
    url: string;
    videoId: string;
  } | null>(null);
  const dismissedClipboardVideoIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const checkClipboard = async () => {
      if (!getYouTubeSettings().clipboardWatcherEnabled) return;
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return;
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text || text.length > 500) return;
        const vidId = extractYouTubeVideoId(text);
        if (!vidId) return;
        if (dismissedClipboardVideoIdsRef.current.has(vidId)) return;
        setClipboardYouTubeToast({
          url: canonicalYouTubeVideoUrl(vidId),
          videoId: vidId,
        });
      } catch {
        // Ignore clipboard permission denials silently
      }
    };
    window.addEventListener("focus", checkClipboard);
    return () => window.removeEventListener("focus", checkClipboard);
  }, []);

  const [pictureDuration, setPictureDuration] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("pictureDuration");
    if (saved) {
      const parsed = parseFloat(saved);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    return 1;
  });

  const [thumbnailScale, setThumbnailScale] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_thumbnail_scale");
    return saved ? parseFloat(saved) : 1.0;
  });

  const [currentFootageScale, setCurrentFootageScale] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_current_footage_scale");
    if (saved) return parseFloat(saved);
    const legacy = safeLocalStorage.getItem("stitch_dvr_thumbnail_scale");
    return legacy ? parseFloat(legacy) : 1.0;
  });

  const [footageScrubScale, setFootageScrubScale] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_footage_scrub_scale");
    if (saved) return parseFloat(saved);
    const legacy = safeLocalStorage.getItem("stitch_dvr_thumbnail_scale");
    return legacy ? parseFloat(legacy) : 1.0;
  });

  const [albumScrubScale, setAlbumScrubScale] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_album_scrub_scale");
    if (saved) return parseFloat(saved);
    const legacy = safeLocalStorage.getItem("stitch_dvr_thumbnail_scale");
    return legacy ? parseFloat(legacy) : 1.0;
  });

  const [hoverThumbnailScale, setHoverThumbnailScale] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_hover_thumbnail_scale");
    return saved ? parseFloat(saved) : 1.0;
  });

  const [hoverThumbnailOffset, setHoverThumbnailOffset] = useState<number>(
    () => {
      const saved = safeLocalStorage.getItem(
        "stitch_dvr_hover_thumbnail_offset",
      );
      return saved ? parseInt(saved, 10) : 15;
    },
  );

  const [thumbnailLimit, setThumbnailLimit] = useState<number>(() => getThumbnailLimit());

  const thumbnailLimitRef = useRef(thumbnailLimit);
  useEffect(() => {
    thumbnailLimitRef.current = thumbnailLimit;
    safeLocalStorage.setItem("stitch_dvr_thumbnail_limit", thumbnailLimit.toString());
  }, [thumbnailLimit]);

  useEffect(() => {
    const handleLimitChange = (e: CustomEvent) => {
      const newLimit = typeof e.detail === "number" ? e.detail : getThumbnailLimit();
      setThumbnailLimit(newLimit);
      thumbnailLimitRef.current = newLimit;
    };
    window.addEventListener("thumbnail_limit_change", handleLimitChange as EventListener);
    return () => window.removeEventListener("thumbnail_limit_change", handleLimitChange as EventListener);
  }, []);

  const enforceThumbnailBankLimit = (newId?: string) => {
    const currentLimit = getThumbnailLimit();
    const totalCount = getTotalGeneratedThumbnailCount();
    // STRICT REQUIREMENT: Only activate pruning if total count exceeds the Thumbnail Generation Threshold!
    if (totalCount <= currentLimit) return;

    const excess = totalCount - currentLimit;
    if (excess <= 0) return;

    const activeIds = new Set<string>([
      ...(ThumbnailPrioritization.visibleVideos?.flatMap((v: any) => [
        v.id,
        v.originalId,
        ...(v.clusterVideos?.map((cv: any) => cv.id) || [])
      ]) || []),
      ThumbnailPrioritization.hoveredVideo?.id,
      ThumbnailPrioritization.activeVideo?.id,
      ...Array.from(ThumbnailPrioritization.userPriorityIds),
      ...(ThumbnailPrioritization.lastInteractedId ? [ThumbnailPrioritization.lastInteractedId] : [])
    ].filter(Boolean) as string[]);

    const nonVisibleCached: { id: string; url: string }[] = [];
    for (const [id, url] of thumbnailCache.entries()) {
      if (id !== newId && !activeIds.has(id)) {
        nonVisibleCached.push({ id, url });
      }
    }

    if (nonVisibleCached.length > 0) {
      let pruned = 0;
      for (let i = nonVisibleCached.length - 1; i >= 0 && pruned < excess; i--) {
        const item = nonVisibleCached[i];
        thumbnailCache.delete(item.id);
        thumbnailStageMap.delete(item.id);
        if (item.url && item.url.startsWith("blob:")) {
          URL.revokeObjectURL(item.url);
        }
        pruned++;
      }
      invalidateThumbnailCount();
      const updatedCount = getTotalGeneratedThumbnailCount(true);
      window.dispatchEvent(new CustomEvent("thumbnail_count_change", { detail: updatedCount }));
      window.dispatchEvent(new CustomEvent("thumb-generated", { detail: { id: null } }));
    }
  };

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_hover_thumbnail_scale",
      hoverThumbnailScale.toString(),
    );
  }, [hoverThumbnailScale]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_hover_thumbnail_offset",
      hoverThumbnailOffset.toString(),
    );
  }, [hoverThumbnailOffset]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_thumbnail_scale",
      thumbnailScale.toString(),
    );
  }, [thumbnailScale]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_current_footage_scale",
      currentFootageScale.toString(),
    );
  }, [currentFootageScale]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_footage_scrub_scale",
      footageScrubScale.toString(),
    );
  }, [footageScrubScale]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_album_scrub_scale",
      albumScrubScale.toString(),
    );
  }, [albumScrubScale]);

  const [preferredCodec, setPreferredCodec] = useState<string>(() => {
    return safeLocalStorage.getItem("stitch_dvr_preferred_codec") || "auto";
  });

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_preferred_codec", preferredCodec);
  }, [preferredCodec]);

  const [audioDeviceId, setAudioDeviceId] = useState<string>(() => {
    return safeLocalStorage.getItem("stitch_dvr_audio_device_id") || "default";
  });

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_audio_device_id", audioDeviceId);
  }, [audioDeviceId]);

  const [hwAcceleration, setHwAcceleration] = useState<boolean>(() => {
    return safeLocalStorage.getItem("stitch_dvr_hw_acceleration") !== "false";
  });

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_hw_acceleration",
      hwAcceleration.toString(),
    );
  }, [hwAcceleration]);

  useEffect(() => {
    const syncPerfHw = (e: Event) => {
      const mode = (e as CustomEvent<{ hardwareAccelerationMode?: string }>)?.detail?.hardwareAccelerationMode;
      if (mode === "software") setHwAcceleration(false);
      else if (mode === "auto" || mode === "hardware") setHwAcceleration(true);
    };
    window.addEventListener("stitch-performance-settings-changed", syncPerfHw);
    return () => window.removeEventListener("stitch-performance-settings-changed", syncPerfHw);
  }, []);

  const [autoplayDelay, setAutoplayDelay] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_autoplay_delay");
    return saved ? parseInt(saved, 10) : 0;
  });

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_autoplay_delay",
      autoplayDelay.toString(),
    );
  }, [autoplayDelay]);

  const [transitionDelay, setTransitionDelay] = useState<number>(() => {
    const saved = safeLocalStorage.getItem("stitch_dvr_transition_delay");
    return saved ? parseInt(saved, 10) : 59;
  });

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_transition_delay",
      transitionDelay.toString(),
    );
  }, [transitionDelay]);

  const [preloadBuffer, setPreloadBuffer] = useState<string>(() => {
    return safeLocalStorage.getItem("stitch_dvr_preload_buffer") || "auto";
  });

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_preload_buffer", preloadBuffer);
  }, [preloadBuffer]);

  const [wheelScrubDelay, setWheelScrubDelay] = useState<number>(() => {
    return parseInt(
      safeLocalStorage.getItem("stitch_dvr_wheel_scrub_delay") || "750",
      10,
    );
  });
  useEffect(
    () =>
      safeLocalStorage.setItem(
        "stitch_dvr_wheel_scrub_delay",
        wheelScrubDelay.toString(),
      ),
    [wheelScrubDelay],
  );

  const [minScrubThumbnailSize, setMinScrubThumbnailSize] = useState<number>(
    () => {
      return parseInt(
        safeLocalStorage.getItem("stitch_dvr_min_scrub_thumbnail_size") || "30",
        10,
      );
    },
  );
  const minScrubMountedRef = useRef(false);
  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_min_scrub_thumbnail_size",
      minScrubThumbnailSize.toString(),
    );
    if (minScrubMountedRef.current) {
      window.dispatchEvent(
        new CustomEvent<number>(SCRUB_THUMB_WIDTH_EVENT, {
          detail: minScrubThumbnailSize,
        }),
      );
    } else {
      minScrubMountedRef.current = true;
    }
  }, [minScrubThumbnailSize]);

  const [footageScrubRows, setFootageScrubRows] = useState<number>(() => {
    return parseInt(
      safeLocalStorage.getItem("stitch_dvr_footage_scrub_rows") || "1",
      10,
    );
  });
  useEffect(
    () =>
      safeLocalStorage.setItem(
        "stitch_dvr_footage_scrub_rows",
        footageScrubRows.toString(),
      ),
    [footageScrubRows],
  );

  const [slowScrub1h, setSlowScrub1h] = useState<number>(() => {
    return parseInt(
      safeLocalStorage.getItem("stitch_dvr_slow_scrub_1h") || "10",
      10,
    );
  });
  useEffect(
    () =>
      safeLocalStorage.setItem(
        "stitch_dvr_slow_scrub_1h",
        slowScrub1h.toString(),
      ),
    [slowScrub1h],
  );

  const [slowScrub4h, setSlowScrub4h] = useState<number>(() => {
    return parseInt(
      safeLocalStorage.getItem("stitch_dvr_slow_scrub_4h") || "50",
      10,
    );
  });
  useEffect(
    () =>
      safeLocalStorage.setItem(
        "stitch_dvr_slow_scrub_4h",
        slowScrub4h.toString(),
      ),
    [slowScrub4h],
  );

  const [slowScrub12h, setSlowScrub12h] = useState<number>(() => {
    return parseInt(
      safeLocalStorage.getItem("stitch_dvr_slow_scrub_12h") || "220",
      10,
    );
  });
  useEffect(
    () =>
      safeLocalStorage.setItem(
        "stitch_dvr_slow_scrub_12h",
        slowScrub12h.toString(),
      ),
    [slowScrub12h],
  );

  const [backgroundProgress, setBackgroundProgress] = useState({
    loaded: 0,
    total: 0,
    isRunning: false,
    message: "",
    subMessage: "",
  });
  const [isBackgroundPaused, setIsBackgroundPaused] = useState<boolean>(() =>
    isBackgroundProcessingPausedByUser(),
  );

  useEffect(() => {
    const syncPause = () => setIsBackgroundPaused(isBackgroundProcessingPausedByUser());
    window.addEventListener(BACKGROUND_PROCESSING_PAUSE_EVENT, syncPause);
    return () => window.removeEventListener(BACKGROUND_PROCESSING_PAUSE_EVENT, syncPause);
  }, []);

  const handleToggleBackgroundPause = useCallback(() => {
    const nextPaused = !isBackgroundProcessingPausedByUser();
    setIsBackgroundPaused(nextPaused);
    setBackgroundProcessingPaused(nextPaused);
  }, []);

  const refinerRef = useRef<{ isCancelled: boolean; isRunning: boolean; runId: number }>({
    isCancelled: false,
    isRunning: false,
    runId: 0,
  });
  const timeRangeRef = useRef<{ start: number; end: number } | null>(null);
  const snoozeTimeoutUntilRef = useRef<number>(0);
  const customTimeoutsRef = useRef<{ [task: string]: number }>({});
  const albumVideosCacheRef = useRef<Record<string, VideoFile[]>>({});
  const albumLruOrderRef = useRef<string[]>([]);

  const cacheAlbumLru = useCallback((albumId: string, vids: VideoFile[]) => {
    if (!albumId || !vids || vids.length === 0) return;
    albumVideosCacheRef.current[albumId] = vids;
    albumLruOrderRef.current = [albumId, ...albumLruOrderRef.current.filter((id) => id !== albumId)];
    // Keep at least 3 albums in background cache. Evict oldest if more than 3
    while (albumLruOrderRef.current.length > 3) {
      const evictedId = albumLruOrderRef.current.pop();
      if (evictedId && evictedId !== activeAlbumIdRef.current) {
        delete albumVideosCacheRef.current[evictedId];
      }
    }
  }, []);

  useEffect(() => {
    timeRangeRef.current = timeRange;
  }, [timeRange]);
  const targetTimeRef = useRef<number>(Date.now());

  const [activeAlbum, setActiveAlbum] = useState<Album | null>(null);
  // Opening something else ends a group from the map.
  useEffect(() => {
    setMainGroup(null);
    dismissGroupMirror();
  }, [jumpToTime, activeAlbum?.id]);
  const activeAlbumRef = useRef<Album | null>(null);
  const activeAlbumIdRef = useRef<string | null>(null);
  const activeAlbumNameRef = useRef<string>("None");
  const currentAlbumScanIdRef = useRef<number>(0);
  const albumRescanTokenRef = useRef<number>(0);
  const [albumRescanBanner, setAlbumRescanBanner] = useState<{
    phase: "scanning" | "updated";
    albumId: string;
    albumName: string;
    addedCount: number;
    addedPhotos: number;
    addedVideos: number;
    removedCount: number;
    futureAdded: number;
    pastAdded: number;
    checkedFiles: number;
    dismissed: boolean;
  } | null>(null);
  useEffect(() => {
    activeAlbumRef.current = activeAlbum;
    activeAlbumIdRef.current = activeAlbum?.id || null;
    activeAlbumNameRef.current = activeAlbum?.name || "None";
    ThumbnailPrioritization.activeLoadedAlbumId = activeAlbum?.id || null;
  }, [activeAlbum]);

  // Keep activeAlbum synchronized when Stitch / Photos / Videos toggles change in AlbumManager
  const isMainPlayerLocked = usePlayerLocked("main");
  const isMapPlayerLocked = usePlayerLocked("map");
  useEffect(() => {
    if (!activeAlbum || isMainPlayerLocked) return;
    const updated = albums.find((a) => a.id === activeAlbum.id);
    if (!updated) return;
    if (
      updated.stitch !== activeAlbum.stitch ||
      updated.includePhotos !== activeAlbum.includePhotos ||
      updated.includeVideos !== activeAlbum.includeVideos ||
      updated.name !== activeAlbum.name
    ) {
      setActiveAlbum(updated);
      if (updated.includePhotos !== undefined) {
        setIncludePhotos(updated.includePhotos);
      }
      if (updated.includeVideos !== undefined) {
        setIncludeVideos(updated.includeVideos);
      }
    }
  }, [albums, activeAlbum, isMainPlayerLocked]);

  const isNonStitchedMode = Boolean(
    activeAlbum &&
      activeAlbum.includeVideos !== false &&
      activeAlbum.stitch === false
  );

  const [unloadingAlbumInfo, setUnloadingAlbumInfo] = useState<{
    currentAlbumName: string;
    nextAlbumName: string;
  } | null>(null);

  // Hard Drive state tracking for descriptive pre-authorization
  const {
    isDesktopMode,
    drives: systemDrives,
    isScanningDrives: isRescanningSystemDrives,
    rescanDrives: handleRescanSystemDrives,
  } = useSystemDrives();
  const [authorizedDrives, setAuthorizedDrives] = useState<string[]>([]);
  const [expiredDrives, setExpiredDrives] = useState<string[]>([]);
  const [linkedFolders, setLinkedFolders] = useState<
    { key: string; name: string }[]
  >([]);
  const effectiveAuthorizedDrives = useMemo(() => {
    if (isDesktopMode) {
      return systemDrives
        .filter((d) => d.isAccessible)
        .map((d) => d.letter.toUpperCase());
    }
    return authorizedDrives;
  }, [isDesktopMode, systemDrives, authorizedDrives]);

  const effectiveExpiredDrives = useMemo(() => {
    if (isDesktopMode) return [];
    return expiredDrives;
  }, [isDesktopMode, expiredDrives]);
  const [driveAuthError, setDriveAuthError] = useState<{
    code: string;
    album: Album | null;
    albumName: string;
    missingDrives: string[];
    problemDirs: string[];
    message: string;
  } | null>(null);
  const openAlbumWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const queryHandlePermissionSafe = async (
    handle: any,
    timeoutMs = 400,
  ): Promise<"granted" | "prompt" | "denied"> => {
    if (!handle || typeof handle.queryPermission !== "function") {
      return "prompt";
    }
    try {
      const result = await Promise.race([
        handle.queryPermission({ mode: "read" }),
        new Promise<"prompt">((resolve) =>
          setTimeout(() => resolve("prompt"), timeoutMs),
        ),
      ]);
      if (result === "granted" || result === "denied" || result === "prompt") {
        return result;
      }
      return "prompt";
    } catch {
      return "prompt";
    }
  };

  const loadAuthorizations = async () => {
    if (isTauriDesktop()) return;
    try {
      const ks = await keys();
      const drivesFound: string[] = [];
      const expiredDrivesFound: string[] = [];
      const foldersFound: { key: string; name: string }[] = [];
      for (const key of ks) {
        if (typeof key === "string") {
          if (key.startsWith("drive_")) {
            const letter = key.substring(6).toUpperCase();
            try {
              const handle = await get(key);
              const perm = await queryHandlePermissionSafe(handle, 400);
              if (perm === "granted") {
                drivesFound.push(letter);
              } else {
                expiredDrivesFound.push(letter);
              }
            } catch {
              expiredDrivesFound.push(letter);
            }
          } else if (key.startsWith("session_")) {
            try {
              const handle = await get(key);
              const perm = await queryHandlePermissionSafe(handle, 400);
              if (perm === "granted") {
                foldersFound.push({ key, name: key.substring(8) });
              }
            } catch {
              // Handle inaccessible or expired
            }
          }
        }
      }
      setAuthorizedDrives(drivesFound);
      setExpiredDrives(expiredDrivesFound);
      setLinkedFolders(foldersFound);
    } catch (e) {
      console.warn("Error loading authorized drives/folders:", e);
    }
  };

  useEffect(() => {
    loadAuthorizations();
    loadMetadataCache();

    const handleVisibilityOrFocus = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        loadAuthorizations();
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, []);

  const handleAuthorizeDrive = async (
    driveLetter: string,
    albumToRetry?: Album | null,
  ): Promise<boolean> => {
    if (!("showDirectoryPicker" in window)) {
      console.warn(
        "Directory Picker API is not supported in this browser. Please use Chrome, Edge, or Opera.",
      );
      return false;
    }
    const upperLetter = driveLetter.toUpperCase();
    const dbKey = `drive_${driveLetter.toLowerCase()}`;
    let granted = false;

    try {
      // If an expired handle already exists in IndexedDB for this drive, try 1-click requestPermission first
      const existingHandle = (await get(dbKey)) as any;
      if (existingHandle && typeof existingHandle.requestPermission === "function") {
        const currentPerm = await queryHandlePermissionSafe(existingHandle, 300);
        if (currentPerm !== "granted") {
          try {
            const req = await existingHandle.requestPermission({ mode: "read" });
            if (req === "granted") {
              granted = true;
            }
          } catch {
            // Fall through to showDirectoryPicker
          }
        }
      }

      if (!granted) {
        const rootHandle = await (window as any).showDirectoryPicker({
          mode: "read",
        });
        await set(dbKey, rootHandle);
        granted = true;
      }

      await loadAuthorizations();
      console.warn(
        `Access authorized: Saved permission for Drive ${upperLetter}: successfully!`,
      );

      // If Drive Auth Error Modal is open, update remaining missing drives or auto-retry album open
      if (driveAuthError) {
        const remaining = driveAuthError.missingDrives.filter(
          (d) => d.toUpperCase() !== upperLetter,
        );
        if (remaining.length === 0) {
          const targetAlbum = albumToRetry || driveAuthError.album;
          setDriveAuthError(null);
          setHighlightDriveAuth(false);
          if (targetAlbum) {
            handleOpenAlbum(targetAlbum);
          }
          return true;
        } else {
          setDriveAuthError((prev) =>
            prev ? { ...prev, missingDrives: remaining } : null,
          );
          return true;
        }
      }

      if (albumToRetry) {
        handleOpenAlbum(albumToRetry);
      } else if (activeAlbum && viewMode !== "albums") {
        handleOpenAlbum(activeAlbum);
      }
      return true;
    } catch (err: any) {
      if (err.name !== "AbortError") {
        console.warn(`Permission request failed: ${err.message}`);
      }
      return false;
    }
  };

  const handleAuthorizeFolder = async (
    nickname: string,
    handle: FileSystemDirectoryHandle,
  ) => {
    try {
      const dbKey = `session_${nickname.toLowerCase()}`;
      await set(dbKey, handle);
      await loadAuthorizations();
      console.warn(`Linked custom folder path as "${nickname}" successfully!`);
      if (activeAlbum) {
        handleOpenAlbum(activeAlbum);
      }
    } catch (err: any) {
      console.warn(`Linking aborted or failed: ${err.message}`);
    }
  };

  const handleRemoveFolder = async (key: string) => {
    try {
      await del(key);
      await loadAuthorizations();
    } catch (err: any) {
      console.warn("Failed removing folder reference:", err);
    }
  };

  const [isVisualDragging, setIsVisualDragging] = useState(false);

  const handleAddFolderToAlbums = async (handle: FileSystemDirectoryHandle) => {
    if (refuseWhileLocked("any")) return;
    try {
      const name = handle.name;
      const dbKey = `session_${name.toLowerCase()}`;
      await set(dbKey, handle);
      await loadAuthorizations();

      if (activeAlbum) {
        if (!activeAlbum.directories.includes(name)) {
          const updatedDirs = [...activeAlbum.directories, name];
          const updated = albums.map((a) => {
            if (a.id === activeAlbum.id) {
              return { ...a, directories: updatedDirs };
            }
            return a;
          });
          setAlbums(updated);
          const newActiveAlbum = { ...activeAlbum, directories: updatedDirs };
          setActiveAlbum(newActiveAlbum);
          activeAlbumIdRef.current = newActiveAlbum.id;
          console.warn(
            `Added folder "${name}" to active album "${activeAlbum.name}" successfully!`,
          );

          setIsScanning(true);
          const newFiles = await scanDirHandle(handle, undefined, includePhotos, includeVideos, undefined, undefined, () => cancelScanRef.current);
          const newVideoData = await scanFiles(
            newFiles, () => {},
            includePhotos,
            name,
            pictureDuration,
            includeVideos,
          );
          appendScannedVideos(newVideoData);
          startBackgroundRefiner(newVideoData);

          refreshAlbumTimeRange({ ...activeAlbum, directories: updatedDirs });
        } else {
          console.warn(
            `Folder "${name}" is already linked to active album "${activeAlbum.name}".`,
          );
        }
      } else {
        const newAlbum: Album = {
          id: `album_${Date.now()}_btn_${Math.random().toString(36).substring(2, 9)}`,
          name: name,
          directories: [name],
          includeSubfolders: true,
        };
        setAlbums((prev) => [newAlbum, ...prev]);
        console.warn(
          `Created new Album "${name}" and added it to the album library list!`,
        );

        setIsScanning(true);
        const newFiles = await scanDirHandle(handle, undefined, includePhotos, includeVideos, undefined, undefined, () => cancelScanRef.current);
        const newVideoData = await scanFiles(
          newFiles, () => {},
          includePhotos,
          name,
          pictureDuration,
          includeVideos,
        );
        appendScannedVideos(newVideoData);
        startBackgroundRefiner(newVideoData);
      }
    } catch (err: any) {
      console.warn(`Failed to add folder: ${err.message}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (viewMode === "player" || viewMode === "settings" || viewMode === "remix") {
      e.dataTransfer.dropEffect = "none";
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (viewMode === "player" || viewMode === "settings" || viewMode === "remix") {
      e.dataTransfer.dropEffect = "none";
      return;
    }
    setIsVisualDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (viewMode === "player" || viewMode === "settings" || viewMode === "remix") return;
    if (e.clientX === 0 && e.clientY === 0) {
      setIsVisualDragging(false);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (viewMode === "player" || viewMode === "settings" || viewMode === "remix") return;
    setIsVisualDragging(false);

    const items = e.dataTransfer.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === "file") {
        try {
          if (typeof item.getAsFileSystemHandle === "function") {
            const handle = await item.getAsFileSystemHandle();
            if (handle && handle.kind === "directory") {
              await handleAddFolderToAlbums(
                handle as FileSystemDirectoryHandle,
              );
            }
          }
        } catch (err: any) {
          console.warn("Dropped item processing failed:", err);
        }
      }
    }
  };

  // Find directory handle from IndexedDB sessions
  const findDirectoryHandle = async (dirName: string) => {
    try {
      const ks = await keys();
      const folderName =
        dirName.replace(/\\/g, "/").split("/").pop()?.toLowerCase().trim() ||
        dirName.toLowerCase().trim();

      for (const key of ks) {
        if (typeof key === "string" && key.startsWith("session_")) {
          const handle = await get(key);
          if (handle && handle.name) {
            const hName = handle.name.toLowerCase().trim();
            if (
              hName === folderName ||
              dirName.toLowerCase().includes(hName) ||
              folderName.includes(hName)
            ) {
              return handle;
            }
          }
        }
      }
    } catch (e) {
      console.warn("Failed checking directory handles in IndexedDB:", e);
    }
    return null;
  };

  // Helper to check if a folder/file entry is matching any of the loaded videos
  const checkForScannedFolder = (dir: string) => {
    if (!dir || !dir.trim()) return false;
    return videos.some((v) => doesMediaMatchAlbumEntry(v, dir));
  };

  const logTerminal = (msg: string) => {
    const timeStr = new Date().toLocaleTimeString();
    const formattedMsg = `[Album: ${activeAlbumNameRef.current}] [${timeStr}] ${msg}`;
    window.dispatchEvent(new CustomEvent("terminal-log", { detail: formattedMsg }));
  };

  const [timeCalibrationQueue, setTimeCalibrationQueue] = useState<VideoFile[]>([]);
  const [calibrationCustomDate, setCalibrationCustomDate] = useState<string>("");
  const [calibrationCustomTime, setCalibrationCustomTime] = useState<string>("");

  const checkTimeCalibrationNeeded = (list: VideoFile[]) => {
    const needing = list.filter((v) => v.needsTimeCalibration);
    if (needing.length > 0) {
      setTimeCalibrationQueue((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const toAdd = needing.filter((v) => !existingIds.has(v.id));
        return [...prev, ...toAdd];
      });
    }
  };

  // Incremental O(1) dedupe index for fast 100k+ streaming scans (prevents O(N^2) Map rebuilds!)
  const scanDedupeKeySetRef = useRef<Set<string> | null>(null);
  const scanDedupeBaseLenRef = useRef<number>(-1);

  const appendScannedVideos = (newVids: VideoFile[], deferUiCommit: boolean = false) => {
    // Fast incremental path during deferred streaming scans: O(newVids.length) instead of O(N)!
    if (deferUiCommit && newVids.length > 0) {
      let keySet = scanDedupeKeySetRef.current;
      const curList = videosRef.current;
      if (!keySet || scanDedupeBaseLenRef.current !== curList.length) {
        keySet = new Set<string>();
        for (let i = 0; i < curList.length; i++) {
          keySet.add(getVideoDedupeKey(curList[i]));
        }
        scanDedupeKeySetRef.current = keySet;
      }
      for (let i = 0; i < newVids.length; i++) {
        const v = newVids[i];
        const key = getVideoDedupeKey(v);
        if (!keySet.has(key)) {
          keySet.add(key);
          curList.push(v);
        }
      }
      scanDedupeBaseLenRef.current = curList.length;
      return curList;
    }

    // Full finalize / commit path: dedupe once, fast-sort (no localeCompare), commit once
    scanDedupeKeySetRef.current = null;
    scanDedupeBaseLenRef.current = -1;

    const curList = videosRef.current;
    let combined: VideoFile[];
    if (newVids.length === 0) {
      // Deduplicate only if needed while keeping existing list compact
      const seen = new Set<string>();
      combined = [];
      for (let i = 0; i < curList.length; i++) {
        const v = curList[i];
        const key = getVideoDedupeKey(v);
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(v);
        }
      }
    } else {
      const seen = new Set<string>();
      combined = [];
      for (let i = 0; i < curList.length; i++) {
        const v = curList[i];
        const key = getVideoDedupeKey(v);
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(v);
        }
      }
      for (let i = 0; i < newVids.length; i++) {
        const v = newVids[i];
        const key = getVideoDedupeKey(v);
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(v);
        }
      }
    }

    // Only sort if not already sorted
    let isSorted = true;
    for (let i = 1; i < combined.length; i++) {
      if (fastCompareVideos(combined[i - 1], combined[i]) > 0) {
        isSorted = false;
        break;
      }
    }
    if (!isSorted) {
      combined.sort(fastCompareVideos);
    }

    checkTimeCalibrationNeeded(combined);

    videosRef.current = combined;
    setVideos(combined);
    return combined;
  };

  // Resolves a specific absolute path like "D:\Videos\Cameras\2026-01-02 - Sample Trip"
  // using root directory handles stored in IndexedDB under drive_e, drive_c, etc.
  const resolveAbsoluteFolderHandle = async (
    absolutePath: string,
    options?: { promptIfNeeded?: boolean; timeoutMs?: number },
  ): Promise<FileSystemDirectoryHandle | null> => {
    const promptIfNeeded = options?.promptIfNeeded ?? true;
    const timeoutMs = options?.timeoutMs ?? 4000;

    const normPath = absolutePath.trim();
    const driveMatch = normPath.match(/^([A-Za-z]):/);
    if (!driveMatch) {
      return null;
    }

    const driveLetter = driveMatch[1].toUpperCase();
    const dbKey = `drive_${driveLetter.toLowerCase()}`;

    const rootHandle = (await get(dbKey)) as FileSystemDirectoryHandle | null;
    if (!rootHandle) {
      const err: any = new Error(
        `Access permission to Drive ${driveLetter}: root is not yet authorized in this browser session.`,
      );
      err.isAuthError = true;
      throw err;
    }

    // Verify/request read permission safely
    const currentPerm = await queryHandlePermissionSafe(
      rootHandle,
      Math.min(timeoutMs, 1500),
    );
    if (currentPerm !== "granted") {
      if (!promptIfNeeded) {
        const err: any = new Error(
          `Drive ${driveLetter}: permission expired or not granted in this browser session. Please re-authorize Drive ${driveLetter}:.`,
        );
        err.isAuthError = true;
        throw err;
      }
      if (
        (await (rootHandle as any).requestPermission({ mode: "read" })) !==
        "granted"
      ) {
        const err: any = new Error(
          `Access permission to Drive ${driveLetter}: root was denied.`,
        );
        err.isAuthError = true;
        throw err;
      }
    }

    // Traverse subdirectories with generous timeout protection in case OS/USB drive is waking up or slow
    let relativePath = normPath.slice(2);
    relativePath = relativePath.replace(/\\/g, "/");
    const parts = relativePath
      .split("/")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    let currentHandle = rootHandle;
    for (let idx = 0; idx < parts.length; idx++) {
      const part = parts[idx];
      try {
        currentHandle = await Promise.race([
          currentHandle.getDirectoryHandle(part, {
            create: false,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => {
              const tErr: any = new Error(
                `Timed out accessing "${part}" on Drive ${driveLetter}:.`,
              );
              tErr.name = "TimeoutError";
              tErr.isTimeout = true;
              reject(tErr);
            }, timeoutMs),
          ),
        ]);
      } catch (err: any) {
        // If user picked a parent subfolder as their drive root handle whose name matches parts[0], advance cleanly
        if (
          idx === 0 &&
          err?.name === "NotFoundError" &&
          rootHandle.name &&
          rootHandle.name.toLowerCase() === part.toLowerCase()
        ) {
          continue;
        }
        const wrapped: any = new Error(
          `Subfolder "${part}" was not found or is inaccessible inside "${currentHandle.name}". Check drive connection and permissions.`,
        );
        wrapped.name = err?.name || "Error";
        wrapped.isAuthError =
          err?.name === "NotAllowedError" || err?.name === "SecurityError";
        wrapped.isNotFound = err?.name === "NotFoundError";
        wrapped.isTimeout = Boolean(err?.isTimeout || err?.name === "TimeoutError");
        throw wrapped;
      }
    }

    return currentHandle;
  };

  // Helper to trigger drive root authorization prompting and/or inner subfolder scanning
  const scanDriveFolder = async (dirName: string): Promise<boolean> => {
    const driveMatch = dirName.trim().match(/^([A-Za-z]):/);
    if (!driveMatch) return false;

    const driveLetter = driveMatch[1].toUpperCase();
    const dbKey = `drive_${driveLetter.toLowerCase()}`;
    let rootHandle = await get(dbKey);

    if (!rootHandle) {
      console.warn(
        `Access Denied, please authorize Drive Access for: ${dirName}`,
      );
      return false;
    }

    try {
      setIsScanning(true);
      const subfolderHandle = await resolveAbsoluteFolderHandle(dirName);
      if (!subfolderHandle) {
        throw new Error(`Failed to resolve handle for: ${dirName}`);
      }

      const newFiles = await scanDirHandle(subfolderHandle, undefined, includePhotos, includeVideos, undefined, undefined, () => cancelScanRef.current);
      const newVideoData = await scanFiles(
        newFiles, () => {},
        includePhotos,
        dirName,
        pictureDuration,
        includeVideos,
      );
      appendScannedVideos(newVideoData);
      startBackgroundRefiner(newVideoData);
      return true;
    } catch (err: any) {
      console.warn(`Scanning failed: ${err.message}`);
      return false;
    } finally {
      setIsScanning(false);
    }
  };

  const handleScanOrLinkFolder = async (dirName: string) => {
    if (refuseWhileLocked("any")) return;
    const driveMatch = dirName.trim().match(/^([A-Za-z]):/);
    if (driveMatch) {
      const success = await scanDriveFolder(dirName);
      if (success && activeAlbum) {
        refreshAlbumTimeRange(activeAlbum);
      }
      return;
    }

    const storedHandle = await findDirectoryHandle(dirName);
    if (storedHandle) {
      try {
        if (
          (await storedHandle.queryPermission({ mode: "read" })) !== "granted"
        ) {
          if (
            (await storedHandle.requestPermission({ mode: "read" })) !==
            "granted"
          ) {
            console.warn(
              `Permission for folder "${storedHandle.name}" was denied by browser.`,
            );
            return;
          }
        }
        setIsScanning(true);
        const newFiles = await scanDirHandle(storedHandle, undefined, includePhotos, includeVideos, undefined, undefined, () => cancelScanRef.current);
        const newVideoData = await scanFiles(
          newFiles, () => {},
          includePhotos,
          dirName,
          pictureDuration,
          includeVideos,
        );
        appendScannedVideos(newVideoData);
        startBackgroundRefiner(newVideoData);

        if (activeAlbum) {
          refreshAlbumTimeRange(activeAlbum);
        }
      } catch (err: any) {
        console.warn(`Failed scanning folder automatically: ${err.message}`);
      } finally {
        setIsScanning(false);
      }
    } else {
      try {
        if (!("showDirectoryPicker" in window)) {
          console.warn(
            "Directory Picker API is not supported in this browser. Please use Chrome, Edge, or Opera.",
          );
          return;
        }
        console.warn(
          `No linked directory container found for rule "${dirName}". Please select and authorize its folder from your local hard drive.`,
        );
        const dirHandle = await (window as any).showDirectoryPicker({
          mode: "read",
        });
        const folderName =
          dirName.replace(/\\/g, "/").split("/").pop() || dirName;

        await set(`session_${folderName.toLowerCase()}`, dirHandle);
        await set(`abspath_${folderName.toLowerCase()}`, dirName);

        setIsScanning(true);
        const newFiles = await scanDirHandle(dirHandle, undefined, includePhotos, includeVideos, undefined, undefined, () => cancelScanRef.current);
        const newVideoData = await scanFiles(
          newFiles, () => {},
          includePhotos,
          dirName,
          pictureDuration,
          includeVideos,
        );
        appendScannedVideos(newVideoData);
        startBackgroundRefiner(newVideoData);

        if (activeAlbum) {
          refreshAlbumTimeRange(activeAlbum);
        }
      } catch (err: any) {
        if (err.name !== "AbortError") {
          console.warn(`Failed linking folder: ${err.message}`);
        }
      } finally {
        setIsScanning(false);
      }
    }
  };

  const refreshAlbumTimeRange = (album: Album) => {
    setTimeout(() => {
      const albumVids = videosRef.current.filter((v) => {
        const relPath = (v.file.webkitRelativePath || "")
          .replace(/\\/g, "/")
          .toLowerCase();
        const absPath = (v.absolutePath || "")
          .replace(/\\/g, "/")
          .toLowerCase();
        const name = v.name.toLowerCase();

        return album.directories.some((dir) => {
          const normDir = dir.replace(/\\/g, "/").toLowerCase().trim();
          if (!normDir) return false;
          return (
            relPath.includes(normDir) ||
            absPath.includes(normDir) ||
            name.includes(normDir)
          );
        });
      });

      if (albumVids.length > 0) {
        const sorted = [...albumVids].sort((a, b) => a.startTime - b.startTime);
        const start = sorted[0].startTime;
        const end =
          sorted[sorted.length - 1].startTime +
          getMediaDurationMs(sorted[sorted.length - 1]);
        setTimeRange({ start, end });
        setJumpToTime(start);
      } else {
        setTimeRange(null);
      }
    }, 100);
  };

  useEffect(() => {
    safeLocalStorage.setItem("pictureDuration", pictureDuration.toString());

    const updatePhotosInList = (list: VideoFile[]): VideoFile[] => {
      let changed = false;
      const updated = list.map((v) => {
        const isPic = isPhoto(v.file);
        if (isPic) {
          if (v.duration !== pictureDuration) changed = true;
          const path = (v.file as any).relativePath || v.file.webkitRelativePath || "";
          const nameDate = extractDateFromName(v.name, path);
          const newStart = nameDate
            ? v.startTime
            : v.lastModified - pictureDuration * 1000;
          return {
            ...v,
            duration: pictureDuration,
            startTime: newStart,
          };
        }
        return v;
      });
      return changed ? updated.sort((a, b) => a.startTime - b.startTime) : list;
    };

    // Live-update preexisting photos in the timeline instantly
    setVideos((prev) => {
      const next = updatePhotosInList(prev);
      videosRef.current = next;
      return next;
    });

    // Update album cache
    if (albumVideosCacheRef.current) {
      Object.keys(albumVideosCacheRef.current).forEach((albumId) => {
        const cachedList = albumVideosCacheRef.current[albumId];
        if (cachedList && cachedList.length > 0) {
          albumVideosCacheRef.current[albumId] = updatePhotosInList(cachedList);
        }
      });
    }

    // Recalculate timeline range if videos exist
    if (videosRef.current.length > 0) {
      const sorted = [...videosRef.current].sort((a, b) => a.startTime - b.startTime);
      const minTime = sorted[0].startTime;
      const maxTime =
        sorted[sorted.length - 1].startTime +
        getMediaDurationMs(sorted[sorted.length - 1], pictureDuration);
      setTimeRange({ start: minTime, end: maxTime });
    }
  }, [pictureDuration]);

  useEffect(() => {
    if (timeRange && !activePlayingVideoRef.current && !isFastBackgroundScanRef.current) {
      setGlobalFocusTime(
        timeRange.start + (timeRange.end - timeRange.start) / 2,
      );
    }
  }, [timeRange]);

  useEffect(() => {
    const watcher = setInterval(async () => {
      // Check if background directory scanner is disabled or paused from the Engine Status page
      if (
        isBackgroundProcessingPaused() ||
        safeLocalStorage.getItem("engine_task_dir_scanner_enabled") ===
          "false" ||
        safeLocalStorage.getItem("engine_task_dir_scanner_paused") === "true"
      ) {
        return;
      }
      // Halt background directory scanning in fullscreen, during playback, or while user is interacting/moving mouse
      if (typeof document !== "undefined" && document.fullscreenElement) return;
      if (ThumbnailPrioritization.isFullscreenPriorityActive || ThumbnailPrioritization.isPlaying || isUiBusy() || isMouseMoving()) return;
      if (!globalDirHandle || refinerRef.current.isRunning) return;
      try {
        const newFiles = await scanDirHandle(globalDirHandle, undefined, includePhotos, includeVideos, undefined, undefined, () => cancelScanRef.current);
        if (newFiles.length !== videosRef.current.length) {
          const newVideoData = await scanFiles(
            newFiles, () => {},
            includePhotos,
            undefined,
            pictureDuration,
            includeVideos,
          );
          setVideos(newVideoData);
          startBackgroundRefiner(newVideoData);
        }
      } catch (e) {}
    }, 60000);
    return () => clearInterval(watcher);
  }, [includePhotos, includeVideos, pictureDuration]);

  const startBackgroundRefiner = async (initialVideos: VideoFile[]) => {
    refinerRef.current.runId += 1;
    const currentRunId = refinerRef.current.runId;
    refinerRef.current.isCancelled = false;
    refinerRef.current.isRunning = true;

    let lastStateUpdateTime = 0;
    let lastStatsScanTime = 0;
    let lastVideoStateUpdateTime = 0;
    let hasDeferredVideoStateFlush = false;
    let lastPruneCheckTime = 0;
    let cachedVideosRef: VideoFile[] | null = null;
    let cachedIdToIndex = new Map<string, number>();
    let backBurnerCursor = 0;
    let cachedTotalTasks = 0;
    let cachedCompletedTasks = 0;
    let lastThumbCountBroadcast = 0;

    if (videosRef.current.length === 0 && initialVideos.length > 0) {
      videosRef.current = initialVideos;
    }

    const startTime = Date.now();

    type TaskType =
      | "duration"
      | "thumb_stage1"
      | "thumb_stage2"
      | "thumb_stage3"
      | "filmstrip"
      | "gps";

    interface RefinerTask {
      v: VideoFile;
      type: TaskType;
      dist: number;
      priority: number;
      index: number;
    }

    const getIdMap = (list: VideoFile[]) => {
      if (cachedVideosRef !== list) {
        cachedVideosRef = list;
        cachedIdToIndex = new Map<string, number>();
        for (let i = 0; i < list.length; i++) {
          cachedIdToIndex.set(list[i].id, i);
        }
        backBurnerCursor = backBurnerCursor % Math.max(1, list.length);
      }
      return cachedIdToIndex;
    };

    const findIndexByTime = (list: VideoFile[], v: any) => {
      let l = 0;
      let h = list.length - 1;
      while (l <= h) {
        const m = Math.floor((l + h) / 2);
        if (list[m].startTime < v.startTime) l = m + 1;
        else if (list[m].startTime > v.startTime) h = m - 1;
        else {
          if (list[m].id === v.id) return m;
          let i = m - 1;
          while (i >= 0 && list[i].startTime === v.startTime) {
            if (list[i].id === v.id) return i;
            i--;
          }
          i = m + 1;
          while (i < list.length && list[i].startTime === v.startTime) {
            if (list[i].id === v.id) return i;
            i++;
          }
          return -1;
        }
      }
      return -1;
    };

    const emitThumbCountThrottled = () => {
      const now = Date.now();
      if (now - lastThumbCountBroadcast >= 600) {
        lastThumbCountBroadcast = now;
        window.dispatchEvent(
          new CustomEvent("thumbnail_count_change", { detail: getTotalGeneratedThumbnailCount() }),
        );
      }
    };

    while (true) {
      if (refinerRef.current.isCancelled || refinerRef.current.runId !== currentRunId) break;

      if (
        isBackgroundProcessingPaused() ||
        safeLocalStorage.getItem("engine_task_refiner_enabled") === "false" ||
        safeLocalStorage.getItem("engine_task_refiner_paused") === "true"
      ) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      // Priority 1: Pause background work during scrubbing, active UI interaction, while inspecting Settings/Diagnostics/Terminal,
      // or while the user is in Album view and persistent album thumbnails/filmstrips are still finishing.
      if (
        isUiBusy() ||
        ThumbnailPrioritization.isScrubbing ||
        hasMapThumbWork() ||
        viewModeRef.current === "settings" ||
        (viewModeRef.current === "albums" && ThumbnailPrioritization.albumViewThumbPriorityActive)
      ) {
        await new Promise((r) => setTimeout(r, viewModeRef.current === "settings" ? 450 : 350));
        continue;
      }

      const rawPlaybackPriority = safeLocalStorage.getItem("stitch_dvr_playback_priority");
      const playbackPriority = (rawPlaybackPriority && rawPlaybackPriority !== "default" ? rawPlaybackPriority : "high") as "off" | "default" | "med" | "high" | "ultra";
      const isPlayerPlaying = ThumbnailPrioritization.isPlaying;

      const isFilmstripEn =
        safeLocalStorage.getItem("stitch_dvr_filmstrip_en") !== "false" &&
        safeLocalStorage.getItem("engine_task_filmstrip_enabled") !== "false" &&
        safeLocalStorage.getItem("engine_task_filmstrip_paused") !== "true";

      const idleCfg = getThumbIdleConfig();
      const mouseMoving = idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs);
      const activeVid = ThumbnailPrioritization.activeVideo;
      const activeFilmstripVisible = ThumbnailPrioritization.activeFilmstripVisible !== false;
      const activeHoldOff = isActiveVideoFilmstripHeldOff();
      const userMovingOrHovering = mouseMoving;
      const activeFsVal = activeVid ? filmstripCache.get(activeVid.id) : undefined;
      const hasValidActiveFs = Boolean(activeFsVal && activeFsVal !== "error" && activeFsVal.length > 20);
      const activeNeedsFilmstrip = !!(
        isFilmstripEn &&
        activeFilmstripVisible &&
        !activeHoldOff &&
        activeVid &&
        !isPhoto(activeVid.file) &&
        !hasValidActiveFs &&
        (filmstripFailCountMap.get(activeVid.id) || 0) < 2
      );
      const activeFilmstripReadyWhilePlaying =
        activeNeedsFilmstrip && isCurrentVideoFilmstripPlayingPriorityReady();

      // Priority 1 & 2 during playback (including Fullscreen / Ultra):
      // Defer background durations, thumbnails, GPS, and neighbor filmstrips while playing.
      // Still allow the SINGLE active visible video's filmstrip smoothly once it has been up for >= 3 seconds.
      if (isPlayerPlaying) {
        if (shouldSuppressSecondaryDecodersDuringPlayback()) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        if (!activeFilmstripReadyWhilePlaying) {
          await new Promise((r) => setTimeout(r, activeNeedsFilmstrip ? 250 : 380));
          continue;
        }
        if (isPlaybackSettling()) {
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }
      }

      // Flush deferred duration/gps state updates once playback & UI/mouse are settled (>= 500ms idle)
      if (
        !isPlayerPlaying &&
        !userMovingOrHovering &&
        !isUiBusy() &&
        viewModeRef.current !== "settings" &&
        !(viewModeRef.current === "albums" && ThumbnailPrioritization.albumViewThumbPriorityActive) &&
        hasDeferredVideoStateFlush
      ) {
        const curLen = videosRef.current.length;
        const minFlushGapMs = curLen > 5000 ? 20000 : 2500;
        if (Date.now() - lastVideoStateUpdateTime >= minFlushGapMs) {
          hasDeferredVideoStateFlush = false;
          setVideos(curLen > 5000 ? videosRef.current.slice() : videosRef.current);
          lastVideoStateUpdateTime = Date.now();
        }
      }

      const currentVideos = videosRef.current;
      if (currentVideos.length === 0) {
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }

      const isScanningFilterOnly = isScanningDirsRef.current;
      const isS1En = safeLocalStorage.getItem("stitch_dvr_thumb_s1_en") !== "false";
      const isS2En = safeLocalStorage.getItem("stitch_dvr_thumb_s2_en") !== "false";
      const isS3En = safeLocalStorage.getItem("stitch_dvr_thumb_s3_en") !== "false";
      const isPreGenEn = safeLocalStorage.getItem("stitch_dvr_pre_gen_en") !== "false";
      const isGpsEn = safeLocalStorage.getItem("stitch_dvr_gps_en") !== "false";
      const priorityStr = safeLocalStorage.getItem("stitch_dvr_thumb_priority") || "med";

      const isTimelineCreationPending = isScanningDirsRef.current;
      const idToIndex = getIdMap(currentVideos);
      const currentFocus = getGlobalFocusTime();
      const activeRange = timeRangeRef.current;

      // Binary search focus index in O(log N)
      let low = 0;
      let high = currentVideos.length - 1;
      let mid = 0;
      while (low <= high) {
        mid = Math.floor((low + high) / 2);
        if (currentVideos[mid].startTime < currentFocus) low = mid + 1;
        else if (currentVideos[mid].startTime > currentFocus) high = mid - 1;
        else break;
      }
      const focusIndex = mid;

      if (showInitialConstructionRef.current && !initialConstructionDoneRef.current) {
        setInitialConstructionDone(true);
        setInitialConstructionStats((prev) => ({
          ...prev,
          completed: prev.total,
          timeRemaining: "0s",
        }));
        setTimeout(() => {
          setShowInitialConstruction(false);
          setInitialConstructionDone(false);
        }, 1500);
      }

      let activeVidIndex = -1;
      if (activeVid) {
        activeVidIndex = idToIndex.get(activeVid.id) ?? findIndexByTime(currentVideos, activeVid);
      }

      let batchToProcess: RefinerTask[] = [];
      let minPrio = 9999;
      let minTaskType: TaskType | "" = "";

      if (isPlayerPlaying && activeNeedsFilmstrip && activeVid) {
        // Dedicated Priority 2 single task: Active playing video's visible filmstrip only
        const idx = activeVidIndex !== -1 ? activeVidIndex : focusIndex;
        batchToProcess = [{
          v: activeVid,
          type: "filmstrip",
          dist: 0,
          priority: -300,
          index: idx,
        }];
        minPrio = -300;
        minTaskType = "filmstrip";
      } else {
        // Paused / idle: Strictly prioritize ONLY currently visible, hovered, and active items.
        // Hidden/offscreen items stay out of priorityIndices and drop to low-priority background.
        const priorityIndices = new Set<number>();
        const visibleIndices = new Set<number>();

        let hoveredIndex = -1;
        if (ThumbnailPrioritization.hoveredVideo) {
          hoveredIndex = idToIndex.get(ThumbnailPrioritization.hoveredVideo.id) ?? findIndexByTime(currentVideos, ThumbnailPrioritization.hoveredVideo);
        }
        if (activeVidIndex !== -1 && activeFilmstripVisible) {
          visibleIndices.add(activeVidIndex);
          priorityIndices.add(activeVidIndex);
        }
        if (hoveredIndex !== -1) {
          visibleIndices.add(hoveredIndex);
          priorityIndices.add(hoveredIndex);
        }
        for (const v of ThumbnailPrioritization.visibleVideos) {
          const origId = v.originalId || v.id;
          const idx = idToIndex.get(v.id) ?? (origId ? idToIndex.get(origId) : undefined) ?? findIndexByTime(currentVideos, v);
          if (idx !== undefined && idx !== -1) {
            visibleIndices.add(idx);
            priorityIndices.add(idx);
          }
        }
        if (ThumbnailPrioritization.forceRenderAllActive) {
          for (const prioId of ThumbnailPrioritization.userPriorityIds) {
            const idx = idToIndex.get(prioId);
            if (idx !== undefined && idx !== -1) {
              visibleIndices.add(idx);
              priorityIndices.add(idx);
            }
          }
        }

        const isForceRenderAll = ThumbnailPrioritization.forceRenderAllActive;
        const priorityTasks: RefinerTask[] = [];
        const deferActiveForMouseMove =
          idleCfg.mouseIdleHaltEnabled &&
          idleCfg.pauseVisibleDuringMouseMove &&
          mouseMoving;

        // Kick off active video's filmstrip asynchronously in its dedicated filmstripQueue
        // so it never blocks visible scrub-bar thumbnail batches in batchToProcess.
        if (
          activeNeedsFilmstrip &&
          activeVid &&
          activeVid.file &&
          !isPhoto(activeVid.file) &&
          !deferActiveForMouseMove
        ) {
          void generateFilmstrip(
            activeVid.file,
            8,
            activeVid.startTime,
            undefined,
            undefined,
            true
          ).then((u) => {
            if (u && u.length > 20) {
              filmstripFailCountMap.delete(activeVid.id);
              filmstripCache.set(activeVid.id, u);
              invalidateThumbnailCount();
              window.dispatchEvent(new CustomEvent("filmstrip-generated", { detail: { id: activeVid.id } }));
              emitThumbCountThrottled();
            } else if (!wasLastFilmstripPreempted(activeVid.file) && !isBackgroundProcessingPaused()) {
              const fails = (filmstripFailCountMap.get(activeVid.id) || 0) + 1;
              filmstripFailCountMap.set(activeVid.id, fails);
              if (fails >= 2) {
                filmstripCache.set(activeVid.id, "error");
              }
            }
          }).catch(() => {});
        }

        for (const i of priorityIndices) {
          const v = currentVideos[i];
          if (!v) continue;
          const cachedThumb = thumbnailCache.get(v.id);
          const hasValidThumb = !!(cachedThumb && cachedThumb !== "error" && cachedThumb.length > 20);
          const thumbStage = hasValidThumb ? (thumbnailStageMap.get(v.id) || 1) : 0;
          const isAct = activeVidIndex !== -1 && i === activeVidIndex;
          const isExactHovered = ThumbnailPrioritization.hoveredVideo?.id === v.id;
          const isVisible = visibleIndices.has(i) || isExactHovered;
          const dist = Math.abs(i - focusIndex);

          const deferVisibleForMouseMove =
            idleCfg.mouseIdleHaltEnabled &&
            idleCfg.pauseVisibleDuringMouseMove &&
            mouseMoving;
          const allowVisibleThumbStage1 =
            isPreGenEn &&
            isS1En &&
            thumbStage < 1 &&
            (isVisible || isForceRenderAll) &&
            !deferVisibleForMouseMove &&
            (idleCfg.prioritizeVisibleOnIdle || !userMovingOrHovering);

          // Visible thumbnails take priority once mouse stops moving (or immediately if deferral is off)
          if (allowVisibleThumbStage1) {
            priorityTasks.push({
              v,
              type: "thumb_stage1",
              dist: isExactHovered ? -1 : dist,
              priority: isExactHovered ? -600 : -200 + dist,
              index: i,
            });
          } else if (!userMovingOrHovering && !activeHoldOff) {
            if (!v.refined && !isScanningFilterOnly) {
              priorityTasks.push({ v, type: "duration", dist, priority: isAct ? -400 : -350 + dist, index: i });
            } else if (isAct && activeNeedsFilmstrip && !isPhoto(v.file)) {
              priorityTasks.push({ v, type: "filmstrip", dist: 0, priority: -150, index: i });
            } else if (isPreGenEn && isForceRenderAll && thumbStage < 2 && isS2En) {
              priorityTasks.push({ v, type: "thumb_stage2", dist, priority: -80 + dist, index: i });
            }
          }
        }

        const workerCountStr = safeLocalStorage.getItem("stitch_dvr_worker_count");
        const configuredWorkers = workerCountStr ? Math.max(1, parseInt(workerCountStr, 10) || 2) : 2;
        const safeVideoWorkers = Math.min(2, configuredWorkers);

        if (priorityTasks.length > 0) {
          priorityTasks.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.dist - b.dist));
          const topType = priorityTasks[0].type;
          const limit =
            topType === "filmstrip"
              ? 1
              : topType === "duration"
                ? Math.min(6, configuredWorkers)
                : topType === "thumb_stage1" && priorityTasks[0].priority < 0
                  ? Math.max(safeVideoWorkers, idleCfg.visibleThumbConcurrency)
                  : safeVideoWorkers;
          batchToProcess = priorityTasks.filter((t) => t.type === topType).slice(0, limit);
          minPrio = batchToProcess[0].priority;
          minTaskType = batchToProcess[0].type;
        } else if (!isScanningFilterOnly && !isForceRenderAll && !userMovingOrHovering && !activeHoldOff) {
          // Priority 3+ Back Burner: bounded rolling scan over chunk of currentVideos
          // Phase order: 1) Duration -> 2) Stage 1 Thumbs -> 3) GPS -> 4) Background Filmstrips -> 5) Stage 2 Thumbs -> 6) Stage 3 Thumbs
          const durBatch: RefinerTask[] = [];
          const s1Batch: RefinerTask[] = [];
          const gpsBatch: RefinerTask[] = [];
          const filmBatch: RefinerTask[] = [];
          const s2Batch: RefinerTask[] = [];
          const s3Batch: RefinerTask[] = [];

          const len = currentVideos.length;
          const scanChunk = Math.min(len, 400);
          for (let step = 0; step < scanChunk; step++) {
            const idx = (backBurnerCursor + step) % len;
            const v = currentVideos[idx];
            if (!v) continue;

            if (!v.refined) {
              if (durBatch.length < 8) {
                durBatch.push({ v, type: "duration", dist: Math.abs(idx - focusIndex), priority: 100, index: idx });
              }
              continue;
            }

            const cachedThumb = thumbnailCache.get(v.id);
            const hasValidThumb = !!(cachedThumb && cachedThumb !== "error" && cachedThumb.length > 20);
            const thumbFailedPermanent = cachedThumb === "error";
            const thumbStage = hasValidThumb ? (thumbnailStageMap.get(v.id) || 1) : 0;

            if (isPreGenEn && isS1En && thumbStage < 1 && !thumbFailedPermanent) {
              if (s1Batch.length < safeVideoWorkers) {
                s1Batch.push({ v, type: "thumb_stage1", dist: Math.abs(idx - focusIndex), priority: 200, index: idx });
              }
            }
            if (isPreGenEn && isGpsEn && !v.gpsRefined) {
              if (gpsBatch.length < 150) {
                gpsBatch.push({ v, type: "gps", dist: Math.abs(idx - focusIndex), priority: 300, index: idx });
              }
            }
            const cachedFs = filmstripCache.get(v.id);
            const hasFsOrFailed = Boolean(cachedFs && (cachedFs === "error" || cachedFs.length > 20));
            if (isPreGenEn && isFilmstripEn && !hasFsOrFailed) {
              if (filmBatch.length < 1) {
                filmBatch.push({ v, type: "filmstrip", dist: Math.abs(idx - focusIndex), priority: 400, index: idx });
              }
            }
            if (isPreGenEn && isS2En && thumbStage >= 1 && thumbStage < 2) {
              if (s2Batch.length < 1) {
                s2Batch.push({ v, type: "thumb_stage2", dist: Math.abs(idx - focusIndex), priority: 500, index: idx });
              }
            }
            if (isPreGenEn && isS3En && thumbStage >= 2 && thumbStage < 3) {
              if (s3Batch.length < 1) {
                s3Batch.push({ v, type: "thumb_stage3", dist: Math.abs(idx - focusIndex), priority: 600, index: idx });
              }
            }

            if (durBatch.length >= 8 && gpsBatch.length >= 150) break;
          }

          if (durBatch.length > 0) batchToProcess = durBatch;
          else if (s1Batch.length > 0) batchToProcess = s1Batch;
          else if (gpsBatch.length > 0) batchToProcess = gpsBatch;
          else if (filmBatch.length > 0) batchToProcess = filmBatch;
          else if (s2Batch.length > 0) batchToProcess = s2Batch;
          else if (s3Batch.length > 0) batchToProcess = s3Batch;

          if (batchToProcess.length > 0) {
            minPrio = batchToProcess[0].priority;
            minTaskType = batchToProcess[0].type;
            backBurnerCursor = (batchToProcess[batchToProcess.length - 1].index + 1) % len;
          } else {
            backBurnerCursor = (backBurnerCursor + scanChunk) % len;
            // For small/medium libraries, do a quick full sweep; for 5k+ libraries rely on rolling cursor to stay snappy
            if (len > scanChunk && len <= 5000) {
              let foundIdx = -1;
              for (let i = 0; i < len; i++) {
                const v = currentVideos[i];
                if (!v.refined) { foundIdx = i; break; }
                const cachedThumb = thumbnailCache.get(v.id);
                const hasValidThumb = !!(cachedThumb && cachedThumb !== "error" && cachedThumb.length > 20);
                const thumbFailedPermanent = cachedThumb === "error";
                const thumbStage = hasValidThumb ? (thumbnailStageMap.get(v.id) || 1) : 0;
                const cachedFs = filmstripCache.get(v.id);
                const hasFsOrFailed = Boolean(cachedFs && (cachedFs === "error" || cachedFs.length > 20));
                if (isPreGenEn && ((isS1En && thumbStage < 1 && !thumbFailedPermanent) || (isGpsEn && !v.gpsRefined) || (isFilmstripEn && !hasFsOrFailed) || (isS2En && !thumbFailedPermanent && thumbStage < 2) || (isS3En && !thumbFailedPermanent && thumbStage < 3))) {
                  foundIdx = i;
                  break;
                }
              }
              if (foundIdx !== -1) {
                backBurnerCursor = foundIdx;
                await new Promise((r) => setTimeout(r, 15));
                continue;
              }
            } else if (len > scanChunk) {
              // Yield cleanly while advancing the rolling cursor across huge 100k+ libraries
              await new Promise((r) => setTimeout(r, 35));
              continue;
            }
          }
        }
      }

      const nowMs = Date.now();
      if (!userMovingOrHovering && nowMs - lastPruneCheckTime > 5000) {
        lastPruneCheckTime = nowMs;
        enforceThumbnailBankLimit();
      }

      if (batchToProcess.length === 0) {
        // If halted temporarily due to mouse movement or active hold-off, wake immediately upon idle
        if (userMovingOrHovering || activeHoldOff || isScanningFilterOnly) {
          const waitMs = userMovingOrHovering
            ? Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15)
            : 180;
          await new Promise<void>((resolve) => {
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              window.removeEventListener(MOUSE_IDLE_EVENT, done);
              resolve();
            };
            const timer = setTimeout(done, waitMs);
            window.addEventListener(MOUSE_IDLE_EVENT, done, { once: true });
          });
          continue;
        }
        if (hasPendingConstructionNoticeRef.current) {
          setTimelineConstructionCompleteNotice(true);
          hasPendingConstructionNoticeRef.current = false;
          isFastBackgroundScanRef.current = false;
        }
        setBackgroundProgress((prev) =>
          prev.isRunning ? { ...prev, isRunning: false, message: "Complete" } : prev
        );
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }

      // Update summary progress at most once per 1000ms; avoid repeating full 114k+ scans when using incremental counters
      if (nowMs - lastStateUpdateTime > 1000) {
        const shouldFullStatsScan =
          cachedTotalTasks === 0 ||
          (currentVideos.length <= 5000 && nowMs - lastStatsScanTime > 5000);
        if (!userMovingOrHovering && shouldFullStatsScan) {
          lastStatsScanTime = nowMs;
          const stageWeight = 1 + (isS1En ? 1 : 0) + (isS2En ? 1 : 0) + (isS3En ? 1 : 0) + 2;
          if (currentVideos.length > 10000) {
            // Fast non-blocking estimate for 100k+ libraries using a bounded sample
            const sampleSize = 1000;
            const stride = currentVideos.length / sampleSize;
            let sampleCompleted = 0;
            for (let s = 0; s < sampleSize; s++) {
              const v = currentVideos[Math.min(currentVideos.length - 1, Math.floor(s * stride))];
              if (!v) continue;
              if (v.refined) sampleCompleted++;
              if (v.gpsRefined) sampleCompleted++;
              const cf = filmstripCache.get(v.id);
              if (cf && cf !== "error" && cf.length > 20) sampleCompleted++;
              const ct = thumbnailCache.get(v.id);
              const st = ct && ct !== "error" && ct.length > 20 ? (thumbnailStageMap.get(v.id) || 1) : 0;
              if (isS1En && st >= 1) sampleCompleted++;
              if (isS2En && st >= 2) sampleCompleted++;
              if (isS3En && st >= 3) sampleCompleted++;
            }
            cachedTotalTasks = currentVideos.length * stageWeight;
            cachedCompletedTasks = Math.round((sampleCompleted / sampleSize) * currentVideos.length);
          } else {
            let tPossible = 0;
            let tCompleted = 0;
            for (let i = 0; i < currentVideos.length; i++) {
              const v = currentVideos[i];
              tPossible += stageWeight;
              if (v.refined) tCompleted++;
              if (v.gpsRefined) tCompleted++;
              const cf = filmstripCache.get(v.id);
              if (cf && cf !== "error" && cf.length > 20) tCompleted++;
              const ct = thumbnailCache.get(v.id);
              const st = ct && ct !== "error" && ct.length > 20 ? (thumbnailStageMap.get(v.id) || 1) : 0;
              if (isS1En && st >= 1) tCompleted++;
              if (isS2En && st >= 2) tCompleted++;
              if (isS3En && st >= 3) tCompleted++;
            }
            cachedTotalTasks = tPossible;
            cachedCompletedTasks = tCompleted;
          }
        }

        const elapsed = nowMs - startTime;
        const msPerTask = elapsed / Math.max(1, cachedCompletedTasks);
        const remaining = Math.max(0, cachedTotalTasks - cachedCompletedTasks);
        const pct = ((cachedCompletedTasks / Math.max(1, cachedTotalTasks)) * 100).toFixed(1);

        let trStr = "Calc...";
        if (cachedCompletedTasks > 5) {
          const trSecs = Math.round((remaining * msPerTask) / 1000);
          if (trSecs < 60) trStr = `${trSecs}s`;
          else if (trSecs < 3600) trStr = `${Math.floor(trSecs / 60)}m ${trSecs % 60}s`;
          else trStr = `${Math.floor(trSecs / 3600)}h ${Math.floor((trSecs % 3600) / 60)}m`;
        }

        let timeLabel = "All Media";
        if (activeRange) {
          const sDate = new Date(activeRange.start);
          const eDate = new Date(activeRange.end);
          if (sDate.getFullYear() === eDate.getFullYear()) {
            timeLabel = sDate.getMonth() === eDate.getMonth()
              ? sDate.toLocaleDateString(undefined, { month: "short", year: "numeric" })
              : sDate.getFullYear().toString();
          } else {
            timeLabel = `${sDate.getFullYear()}-${eDate.getFullYear()}`;
          }
        }

        let stepName = "Engine Task Active";
        let subMessage = "";
        if (minTaskType === "duration") {
          stepName = `Step 1: Timeline Analysis for ${timeLabel}`;
          subMessage = "Currently working on: Timeline analysis";
        } else if (minTaskType.startsWith("thumb_")) {
          stepName = minPrio < 0 ? `Step 2P: Priority Thumbnail Generation` : `Step 2: Thumbnail Creation for ${timeLabel}`;
          subMessage = "Currently working on: Thumbnail generation";
        } else if (minTaskType === "filmstrip") {
          if (minPrio <= -200 || (activeVid && batchToProcess[0]?.v.id === activeVid.id)) {
            stepName = `Step 3P: Priority Filmstrip Generation (Active Media)`;
            subMessage = "Currently working on: Active media filmstrip";
          } else {
            stepName = `Step 3: Background Filmstrip Creation (Low Priority)`;
            subMessage = "Currently working on: Background album filmstrips";
          }
        } else if (minTaskType === "gps") {
          stepName = `Step 4: Metadata Extraction for ${timeLabel}`;
          subMessage = "Currently working on: GPS & Metadata extraction";
        }

        setBackgroundProgress({
          loaded: cachedCompletedTasks,
          total: cachedTotalTasks,
          isRunning: true,
          message: `${stepName} - ${pct}% complete - Time Remaining: ${trStr}`,
          subMessage,
        });
        lastStateUpdateTime = nowMs;
      }

      let stateUpdated = false;
      let newVideos: VideoFile[] | null = null;
      let shouldFlushMetadataCache = false;
      const isLiveDebug = safeLocalStorage.getItem("stitch_dvr_live_debug_engine") === "true";

      const withUserConfirmTimeout = async <T,>(
        taskFn: (onActiveStart: () => void, reportError: (detail: string) => void) => Promise<T>,
        baseMs: number,
        message: string,
        video: VideoFile
      ): Promise<T> => {
        let isSettled = false;
        let isActivelyWorking = false;
        let diagnosticMsg = "";
        let timeoutHandle: any = null;

        return new Promise<T>((resolve, reject) => {
          const scheduleTimer = () => {
            const ms = customTimeoutsRef.current[message] || baseMs;
            if (timeoutHandle) clearTimeout(timeoutHandle);
            timeoutHandle = setTimeout(async () => {
              if (isSettled) return;
              if (refinerRef.current.isCancelled || refinerRef.current.runId !== currentRunId) return;

              const cfgNow = getThumbIdleConfig();
              if (!cfgNow.showThumbnailTimeoutPrompts || Date.now() < snoozeTimeoutUntilRef.current) {
                scheduleTimer();
                return;
              }

              const promptId = Math.random().toString();
              const decision = await new Promise<'continue' | 'cancel'>((res) => {
                setTimeoutPrompts(prev => [...prev, {
                  id: promptId,
                  video,
                  taskName: message,
                  baseMs,
                  errorDetail: diagnosticMsg || (isActivelyWorking
                    ? `Active decoding/processing has exceeded ${Math.round(ms / 1000)}s without completing. (High-bitrate file, seek latency, or decoding bottleneck)`
                    : "Waiting in processing queue"),
                  onContinue: () => {
                    setTimeoutPrompts(p => p.filter(x => x.id !== promptId));
                    res('continue');
                  },
                  onCancel: () => {
                    setTimeoutPrompts(p => p.filter(x => x.id !== promptId));
                    res('cancel');
                  }
                }]);
              });

              if (decision === 'cancel') {
                reject(new Error("Timeout: " + message));
              } else {
                scheduleTimer();
              }
            }, ms);
          };

          const onActiveStart = () => {
            if (isActivelyWorking || isSettled) return;
            isActivelyWorking = true;
            scheduleTimer();
          };

          const reportError = (detail: string) => {
            diagnosticMsg = detail;
          };

          taskFn(onActiveStart, reportError)
            .then(v => {
              isSettled = true;
              if (timeoutHandle) clearTimeout(timeoutHandle);
              resolve(v);
            })
            .catch(e => {
              isSettled = true;
              if (timeoutHandle) clearTimeout(timeoutHandle);
              reject(e);
            });
        });
      };

      const workerPromises = batchToProcess.map(async (task) => {
        if (refinerRef.current.isCancelled || refinerRef.current.runId !== currentRunId) return null;
        if (isBackgroundProcessingPaused()) return null;

        const isHovered = ThumbnailPrioritization.hoveredVideo?.id === task.v.id;
        if (
          ThumbnailPrioritization.isScrubbing &&
          !isHovered &&
          Math.abs(getGlobalFocusTime() - currentFocus) > 30000
        ) {
          return null;
        }

        if (isLiveDebug) {
          const typeName =
            task.type === "duration"
              ? "Duration/Length"
              : task.type === "thumb_stage1"
                ? "Stage 1 Thumbnail"
                : task.type === "thumb_stage2"
                  ? "Stage 2 Thumbnail"
                  : task.type === "thumb_stage3"
                    ? "Stage 3 Thumbnail"
                    : task.type === "filmstrip"
                      ? "Filmstrip"
                      : "GPS/Metadata";
          window.dispatchEvent(
            new CustomEvent("terminal-log", {
              detail: `[DEBUG] Engine Processing: ${typeName} for media file: ${task.v.name} (${task.v.id})`,
            }),
          );
        }

        if (task.type === "duration") {
          try {
            const actualDuration = await withUserConfirmTimeout(
              (onActive) => {
                onActive();
                return getVideoDuration(task.v.file);
              },
              15000,
              "getting duration",
              task.v
            ).catch((e) => {
              if (e.message.includes("Timeout")) throw e;
              return 0;
            });
            const isPic = task.v.file.name.match(/\.(jpg|jpeg|png|heic|gif)$/i);
            const isRefined = actualDuration > 0 || !!isPic;
            const duration =
              actualDuration > 0
                ? actualDuration
                : isPic
                  ? pictureDuration
                  : task.v.duration;
            const startTime =
              (task.v.startTime && task.v.startTime > 0)
                ? task.v.startTime
                : (actualDuration > 0
                    ? task.v.lastModified - actualDuration * 1000
                    : task.v.startTime);

            const cachedMeta = getCachedMetadata(task.v.id);
            const fps = task.v.fps || cachedMeta?.fps;

            const updatedVid = {
              ...task.v,
              duration,
              startTime,
              fps,
              refined: isRefined,
            };

            if (isRefined) {
              shouldFlushMetadataCache = true;
              updateCachedMetadata(task.v.id, {
                duration,
                startTime,
                fps,
                refined: true,
              }, true);
            }
            return { index: task.index, updatedVid };
          } catch (e: any) {
            if (e.message && e.message.includes("Timeout")) {
              return { index: task.index, corrupt: true, error: e.message, v: task.v };
            }
            const isPic = task.v.file.name.match(/\.(jpg|jpeg|png|heic|gif)$/i);
            const updatedVid = {
              ...task.v,
              duration: isPic ? pictureDuration : task.v.duration,
              refined: !!isPic,
            };
            if (isPic) {
              shouldFlushMetadataCache = true;
              updateCachedMetadata(task.v.id, {
                duration: updatedVid.duration,
                startTime: updatedVid.startTime,
                refined: true,
              }, true);
            }
            return { index: task.index, updatedVid };
          }
        } else if (
          task.type === "thumb_stage1" ||
          task.type === "thumb_stage2" ||
          task.type === "thumb_stage3"
        ) {
          try {
            const stage = task.type === "thumb_stage1" ? 1 : task.type === "thumb_stage2" ? 2 : 3;
            const thumbTier = task.priority < 0 ? 'visible' : 'background';
            const thumbTimeoutMs = Math.max(5000, idleCfg.thumbnailTimeoutMs || 20000);
            const url = await withUserConfirmTimeout(
              (onActive) =>
                generateThumb(task.v.file, stage, undefined, thumbTier, onActive),
              thumbTimeoutMs,
              "generating thumbnail",
              task.v
            ).catch((e) => {
              if (e.message.includes("Timeout")) throw e;
              return "";
            });
            if (url) {
              thumbnailFailCountMap.delete(task.v.id);
              thumbnailCache.set(task.v.id, url);
              thumbnailStageMap.set(task.v.id, stage);
              invalidateThumbnailCount();
            } else if (!isBackgroundProcessingPaused() && !ThumbnailPrioritization.isPlaying) {
              const failCount = (thumbnailFailCountMap.get(task.v.id) || 0) + 1;
              thumbnailFailCountMap.set(task.v.id, failCount);
              if (failCount >= 3) {
                thumbnailCache.set(task.v.id, "error");
                thumbnailStageMap.set(task.v.id, 3);
              } else {
                thumbnailStageMap.set(task.v.id, 0);
              }
            }
            window.dispatchEvent(
              new CustomEvent("thumb-generated", { detail: { id: task.v.id } }),
            );
            emitThumbCountThrottled();
          } catch (e: any) {
            if (e.message && e.message.includes("Timeout")) {
              return { index: task.index, corrupt: true, error: e.message, v: task.v };
            }
          }
          return { type: "noop" };
        } else if (task.type === "filmstrip") {
          try {
            const isAct = ThumbnailPrioritization.activeVideo?.id === task.v.id;
            const framesToGen = isAct ? 8 : 5;
            const isHighPrio = isAct && ThumbnailPrioritization.activeFilmstripVisible !== false;

            const url = await withUserConfirmTimeout(
              (onActive, reportErr) => generateFilmstrip(
                task.v.file,
                framesToGen,
                task.v.startTime,
                onActive,
                reportErr,
                isHighPrio
              ),
              20000,
              "generating filmstrip",
              task.v
            ).catch((e) => {
              if (e.message.includes("Timeout")) throw e;
              return "";
            });
            if (url && url.length > 20) {
              filmstripFailCountMap.delete(task.v.id);
              filmstripCache.set(task.v.id, url);
              invalidateThumbnailCount();
            } else if (!wasLastFilmstripPreempted(task.v.file) && !isBackgroundProcessingPaused()) {
              const fails = (filmstripFailCountMap.get(task.v.id) || 0) + 1;
              filmstripFailCountMap.set(task.v.id, fails);
              if (fails >= 2) {
                filmstripCache.set(task.v.id, "error");
              }
            }
            window.dispatchEvent(
              new CustomEvent("filmstrip-generated", {
                detail: { id: task.v.id },
              }),
            );
            emitThumbCountThrottled();
          } catch (e: any) {
            if (e.message && e.message.includes("Timeout")) {
              return { index: task.index, corrupt: true, error: e.message, v: task.v };
            }
          }
          return { type: "noop" };
        } else if (task.type === "gps") {
          const extracted = await extractRealMediaGps(
            task.v.file,
            task.v.absolutePath,
          );

          const updatedVid: VideoFile = {
            ...task.v,
            gpsRefined: true,
            gpsExtractionVersion: CURRENT_GPS_SCHEMA_VERSION,
            gps: extracted.gps,
            locationName: extracted.locationName,
            cameraModel: extracted.cameraModel || task.v.cameraModel,
            exposureTime: extracted.exposureTime || task.v.exposureTime,
          };

          shouldFlushMetadataCache = true;
          updateCachedMetadata(
            task.v.id,
            {
              gpsRefined: true,
              gpsExtractionVersion: CURRENT_GPS_SCHEMA_VERSION,
              gps: extracted.gps,
              locationName: extracted.locationName,
              cameraModel: extracted.cameraModel || undefined,
              exposureTime: extracted.exposureTime || undefined,
            },
            true,
          );
          return { index: task.index, updatedVid };
        }
        return { type: "noop" };
      });

      const results = await Promise.all(workerPromises);

      if (shouldFlushMetadataCache) {
        saveMetadataCache();
      }

      if (refinerRef.current.isCancelled || refinerRef.current.runId !== currentRunId) break;

      let hasScrubbed = false;
      const corruptIds = new Set<string>();

      // Files may have been added to or removed from the album during the work above. The results go
      // into the list as it is now, or those changes would be undone.
      const latestVideos = videosRef.current;
      const latestIndexes =
        latestVideos === currentVideos ? null : new Map(latestVideos.map((v, i) => [v.id, i] as const));
      const isLargeRefinerLibrary = latestVideos.length > 5000;
      for (const res of results) {
        if (res === null) {
          hasScrubbed = true;
          continue;
        }
        if ((res as any).corrupt) {
          const cr = res as any;
          corruptIds.add(cr.v.id);
          setCorruptFiles(prev => {
            if (prev.some(c => c.id === cr.v.id)) return prev;
            return [...prev, { id: cr.v.id, name: cr.v.name, directoryPath: cr.v.absolutePath || cr.v.relativePath || "", album: "Unknown", fileSize: cr.v.size, timeThrown: Date.now(), error: cr.error || "Unknown Error", video: cr.v }];
          });
          stateUpdated = true;
        } else if ((res as any).updatedVid && !corruptIds.has((res as any).updatedVid.id)) {
          const ur = res as any;
          const index = latestIndexes ? latestIndexes.get(ur.updatedVid.id) : ur.index;
          if (index === undefined) continue;
          if (isLargeRefinerLibrary) {
            // Mutate in place on 5k+ libraries so we never clone 114k+ arrays or rebuild Maps/memos every batch!
            latestVideos[index] = ur.updatedVid;
          } else {
            if (!newVideos) newVideos = [...latestVideos];
            newVideos[index] = ur.updatedVid;
          }
          stateUpdated = true;
          cachedCompletedTasks++;
        }
      }

      if (corruptIds.size > 0) {
        if (!newVideos) newVideos = [...latestVideos];
        newVideos = newVideos.filter(v => !corruptIds.has(v.id));
      }

      if (stateUpdated) {
        if (newVideos) {
          videosRef.current = newVideos;
          if (activeAlbumIdRef.current) {
            albumVideosCacheRef.current[activeAlbumIdRef.current] = newVideos;
            scheduleAlbumMediaCacheSave(activeAlbumRef.current, newVideos);
          }
        }
        const nowFlush = Date.now();
        const flushIntervalMs = isLargeRefinerLibrary ? 20000 : 2500;
        if (
          ThumbnailPrioritization.isPlaying ||
          isUiBusy() ||
          isMouseMoving() ||
          viewModeRef.current === "settings" ||
          (viewModeRef.current === "albums" && ThumbnailPrioritization.albumViewThumbPriorityActive)
        ) {
          hasDeferredVideoStateFlush = true;
        } else if (nowFlush - lastVideoStateUpdateTime > flushIntervalMs) {
          hasDeferredVideoStateFlush = false;
          const payload = newVideos || latestVideos.slice();
          videosRef.current = payload;
          if (activeAlbumIdRef.current) {
            albumVideosCacheRef.current[activeAlbumIdRef.current] = payload;
            scheduleAlbumMediaCacheSave(activeAlbumRef.current, payload);
          }
          setVideos(payload);
          lastVideoStateUpdateTime = nowFlush;
        } else {
          hasDeferredVideoStateFlush = true;
        }
      }

      if (hasScrubbed) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }

      // Cooperative idle pacing for Priority 3+ back burner so UI & active media stay snappy
      let delay = minPrio < 0
        ? 16
        : minTaskType === "thumb_stage2" || minTaskType === "thumb_stage3"
          ? 140
          : (priorityStr === "low" ? 130 : priorityStr === "high" ? 35 : 70);

      if (ThumbnailPrioritization.isPlaying) {
        delay = Math.max(delay, 250);
      }

      await new Promise((r) => setTimeout(r, delay));
    }

    refinerRef.current.isRunning = false;
    setBackgroundProgress({
      loaded: 1,
      total: 1,
      isRunning: false,
      message: "Complete",
    });
  };

  const handleFolderComplete = (
    importedVideos: VideoFile[],
    includedPhotos: boolean = false,
    splitSubfolders: boolean = false,
    includedVideos: boolean = true,
  ) => {
    setIncludePhotos(includedPhotos);
    setIncludeVideos(includedVideos);
    setVideos(importedVideos);
    videosRef.current = importedVideos;
    checkTimeCalibrationNeeded(importedVideos);

    if (importedVideos.length > 0) {
      const latest = importedVideos[importedVideos.length - 1];
      setTimeRange({
        start: getStartOfDay(latest.startTime),
        end: getEndOfDay(latest.startTime),
      });
    }

    // Automated Directory Slicing to Albums if checked
    if (splitSubfolders && importedVideos.length > 0) {
      const subdirs = new Set<string>();
      importedVideos.forEach((v) => {
        const path = v.file.webkitRelativePath || "";
        if (!path) return;
        const parts = path.split("/");
        if (parts.length > 2) {
          subdirs.add(parts[1]);
        }
      });

      if (subdirs.size > 0) {
        const generated: Album[] = Array.from(subdirs).map((dir) => ({
          id: `album_auto_${Date.now()}_split_${Math.random().toString(36).substring(2, 9)}`,
          name: dir.replace(/[-_]/g, " ").trim(),
          directories: [dir],
          includeSubfolders: true,
        }));

        setAlbums((prev) => {
          const combined = [...prev];
          generated.forEach((g) => {
            if (
              !combined.some(
                (c) => c.name.toLowerCase() === g.name.toLowerCase(),
              )
            ) {
              combined.push(g);
            }
          });
          return combined;
        });
      }
    }

    startBackgroundRefiner(importedVideos);
  };

  const beginOpeningAlbum = () => {
    openingAlbumTokenRef.current += 1;
    isOpeningAlbumRef.current = true;
    return openingAlbumTokenRef.current;
  };

  const endOpeningAlbum = (token: number, delayMs: number = 500) => {
    if (delayMs <= 0) {
      if (openingAlbumTokenRef.current === token) {
        isOpeningAlbumRef.current = false;
      }
      return;
    }
    window.setTimeout(() => {
      if (openingAlbumTokenRef.current === token) {
        isOpeningAlbumRef.current = false;
      }
    }, delayMs);
  };

  const saveActiveAlbumStateNow = (
    overrideAlbumId?: string | null,
    overrideAlbumName?: string | null,
    force: boolean = false,
  ) => {
    if (!force && (isRestoringLastStateRef.current || isOpeningAlbumRef.current)) return;
    const targetAlbumId = overrideAlbumId ?? activeAlbumIdRef.current ?? activeAlbumRef.current?.id ?? null;
    if (!targetAlbumId) return;

    const playerSnap = lastPlayerStateRef.current;
    const curVid = activePlayingVideoRef.current;
    const rawTs =
      playerSnap.currentTimestamp > 0
        ? playerSnap.currentTimestamp
        : getGlobalFocusTime() || curVid?.startTime || 0;
    const activeVideoId = playerSnap.activeVideoId || curVid?.id || null;
    const activeVideoName = playerSnap.activeVideoName || curVid?.name || null;

    if (!activeVideoId && !activeVideoName && !(rawTs > 0)) return;

    const rawOffset =
      typeof playerSnap.offsetSec === "number" && Number.isFinite(playerSnap.offsetSec)
        ? Math.max(0, playerSnap.offsetSec)
        : curVid && rawTs > curVid.startTime
          ? Math.max(0, (rawTs - curVid.startTime) / 1000)
          : 0;

    const stateToSave: AlbumLastWatchedState = {
      albumId: targetAlbumId,
      albumName: overrideAlbumName ?? activeAlbumRef.current?.name ?? activeAlbumNameRef.current ?? null,
      timestampMs: rawTs > 0 ? rawTs : 0,
      activeVideoId,
      activeVideoName,
      offsetSec: rawOffset,
      savedAt: Date.now(),
      cinema: getSavedCinemaPlay(activeVideoId),
    };
    saveAlbumLastWatchedState(stateToSave);
  };

  const resolveAlbumResumeTarget = (
    albumId: string,
    pool: VideoFile[],
  ): { targetVid: VideoFile; resolvedTs: number; offsetSec: number } | null => {
    if (!albumId || pool.length === 0) return null;
    const saved = getAlbumLastWatchedState(albumId);
    if (!saved) return null;
    if (!saved.activeVideoId && !saved.activeVideoName && !(saved.timestampMs > 0)) return null;

    const targetVid =
      (saved.activeVideoId ? pool.find((v) => v.id === saved.activeVideoId) : undefined) ||
      (saved.activeVideoName ? pool.find((v) => v.name === saved.activeVideoName) : undefined) ||
      (saved.timestampMs > 0
        ? pool.find(
            (v) =>
              saved.timestampMs >= v.startTime &&
              saved.timestampMs <
                v.startTime + Math.max(getMediaDurationMs(v, pictureDuration), 1000),
          )
        : undefined);

    if (!targetVid) return null;

    const isPic = isPhoto(targetVid.file);
    const durSec = Math.max(0, getMediaDurationMs(targetVid, pictureDuration) / 1000);
    const rawOffset =
      typeof saved.offsetSec === "number" && Number.isFinite(saved.offsetSec)
        ? Math.max(0, saved.offsetSec)
        : saved.timestampMs > 0
          ? Math.max(0, (saved.timestampMs - targetVid.startTime) / 1000)
          : 0;
    // A length that was not read yet is a guess, often too short.
    const maxOffset = !targetVid.refined ? rawOffset : durSec > 0.1 ? durSec - 0.05 : durSec;
    const offsetSec = isPic ? 0 : Math.min(rawOffset, Math.max(0, maxOffset));
    const resolvedTs = targetVid.startTime + offsetSec * 1000;
    return { targetVid, resolvedTs, offsetSec };
  };

  const applyAlbumResumeTarget = (
    albumId: string,
    pool: VideoFile[],
    shouldAutoPlay: boolean,
    targetAlbum?: Album | null,
  ): boolean => {
    const resume = resolveAlbumResumeTarget(albumId, pool);
    if (!resume) return false;
    ensureLengthHolds(resume.targetVid, resume.offsetSec);
    carryOnByHand(resume.targetVid, resume.offsetSec);
    setActivePlayingVideo(resume.targetVid);
    setLastViewedVideoId(resume.targetVid.id);
    setLastPlayedVideoName(resume.targetVid.name);
    setGlobalFocusTime(resume.resolvedTs);
    setJumpToTime({
      timestamp: resume.resolvedTs,
      videoId: resume.targetVid.id,
      videoName: resume.targetVid.name,
      offsetSec: resume.offsetSec,
      reqId: Date.now() + Math.random(),
      autoPlay: shouldAutoPlay,
      fromSearch: false,
    });
    return true;
  };

  // Cleanly unload currently active album and media state
  const handleUnloadCurrentAlbum = async (nextAlbumName?: string) => {
    if (refuseWhileLocked()) return;
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);
    if (!activeAlbumIdRef.current && videosRef.current.length === 0) return;
    const prevAlbumId = activeAlbumIdRef.current || activeAlbumRef.current?.id || null;
    const prevName = activeAlbum?.name || activeAlbumNameRef.current || "Current Album";

    // Persist outgoing album's exact last video and scrub position before clearing any state
    if (prevAlbumId) {
      saveActiveAlbumStateNow(prevAlbumId, prevName, true);
    }
    lastPlayerStateRef.current = {
      ...lastPlayerStateRef.current,
      currentTimestamp: 0,
      activeVideoId: null,
      activeVideoName: null,
      offsetSec: 0,
      isPlaying: false,
    };

    setUnloadingAlbumInfo({
      currentAlbumName: prevName,
      nextAlbumName: nextAlbumName || "",
    });
    logTerminal(`[UNLOAD] Unloading album "${prevName}"...`);

    // 1. Instantly signal cancellation to any in-flight scan or background Album Rescan
    cancelScanRef.current = true;
    albumRescanTokenRef.current += 1;
    setAlbumRescanBanner(null);
    setIsScanningDirs(false);
    setIsScanningDirsMinimized(false);

    // 2. Halt background refiner and wait for workers to exit
    refinerRef.current.isCancelled = true;
    refinerRef.current.runId += 1;
    const refinerWaitStart = Date.now();
    while (refinerRef.current.isRunning && Date.now() - refinerWaitStart < 400) {
      await new Promise((r) => setTimeout(r, 25));
    }

    // 3. Clear active video player, background decode queues, and cached thumbnails/filmstrips
    setActivePlayingVideo(null);
    clearAllBackgroundMediaQueuesAndCaches({ clearCaches: true });
    setBackgroundProgress({
      loaded: 0,
      total: 0,
      isRunning: false,
      message: "",
      subMessage: "",
    });

    // The other albums' lists stay in memory. The idle worker would only read them all again, which
    // made the whole program slow after playing a file from the Folders view.
    if (!nextAlbumName) {
      setCorruptFiles([]);
      setEditedVideos([]);
    }

    // 4. Detach video sources from DOM to release OS file locks
    if (typeof document !== "undefined") {
      document.querySelectorAll("video").forEach((v) => {
        try {
          v.pause();
          v.removeAttribute("src");
          v.load();
        } catch (e) {}
      });
    }

    // 5. Reset all active album & video state and scanning telemetry
    setVideos([]);
    videosRef.current = [];
    setTimeRange(null);
    timeRangeRef.current = null;
    setDaypartFilter("all");
    setFolderFilterContext(null);
    setJumpToTime(null);
    setActiveAlbum(null);
    activeAlbumIdRef.current = null;
    setScanTimeSeriesData([]);
    setScannedBytesCount(0);
    setScannedFilesCount(0);
    setScannedVideosCount(0);
    setScannedPhotosCount(0);
    setScannedFoldersCount(0);
    setTotalFoldersCount(0);
    setScanProgressPercent(0);
    setScanStartTime(null);
    setCurrentScanDir("");
    setCurrentFileScanned("");
    setScanCompletionEstimate("");

    // 6. Give the browser a moment to flush garbage collection & DOM changes
    await new Promise((r) => setTimeout(r, 250));

    setUnloadingAlbumInfo(null);
    logTerminal(`[UNLOAD] Album "${prevName}" unloaded cleanly.`);
  };

  // Silent background Album Rescan: checks folders after an instant cached load,
  // seamlessly splices any new future/past media into the live gapless timeline
  // without interrupting playback, and reports "Album Updated" in the top title bar.
  const runBackgroundAlbumRescan = async (
    targetAlbum: Album,
    rescanIncludePhotos: boolean,
    rescanIncludeVideos: boolean,
    // From the Cinema folder check: only add these files, or leave out the ones still being copied.
    only: { added?: NativeMediaEntry[]; busyPaths?: string[] } = {},
  ): Promise<void> => {
    if (!targetAlbum || isYouTubeAlbum(targetAlbum)) return;
    const dirs = Array.from(new Set(targetAlbum.directories || [])).sort((a, b) => b.localeCompare(a));
    if (dirs.length === 0) return;

    albumRescanTokenRef.current += 1;
    const myToken = albumRescanTokenRef.current;
    const isStale = () =>
      myToken !== albumRescanTokenRef.current || activeAlbumIdRef.current !== targetAlbum.id;

    setAlbumRescanBanner({
      phase: "scanning",
      albumId: targetAlbum.id,
      albumName: targetAlbum.name,
      addedCount: 0,
      addedPhotos: 0,
      addedVideos: 0,
      removedCount: 0,
      futureAdded: 0,
      pastAdded: 0,
      checkedFiles: 0,
      dismissed: false,
    });

    const scanStartedAt = Date.now();
    const native = isTauriDesktop();
    const getNormalizedFileKey = (absOrRel: string, size?: number, mod?: number) => {
      const norm = (absOrRel || "").replace(/\\/g, "/").toLowerCase();
      return norm ? norm : `f_${size || 0}_${mod || 0}`;
    };

    const existingList = videosRef.current;
    const existingAbsKeys = new Set<string>();
    const existingRelKeys = new Set<string>();
    for (let i = 0; i < existingList.length; i++) {
      const v = existingList[i];
      const abs = v.absolutePath || (v.file as any)?.__tauriPath || (v.file as any)?.absolutePath || "";
      if (abs) existingAbsKeys.add(getNormalizedFileKey(abs));
      const rel = v.relativePath || v.file?.webkitRelativePath || v.name || "";
      if (rel) existingRelKeys.add(`${getNormalizedFileKey(rel)}_${v.size || 0}_${v.lastModified || 0}`);
    }

    const diskAbsKeys = new Set<string>();
    const diskRelKeys = new Set<string>();
    const newFiles: File[] = [];
    let totalCheckedFiles = 0;
    let totalCheckedVideos = 0;
    let totalCheckedPhotos = 0;
    let totalCheckedBytes = 0;
    let scanHadErrors = false;
    let verifiedFolders = 0;

    try {
      if (native) {
        const busyKeys = new Set((only.busyPaths ?? []).map((path) => getNormalizedFileKey(path)));
        const nativeEntries =
          only.added ??
          (await scanNativePaths(
            dirs,
            rescanIncludePhotos,
            rescanIncludeVideos,
            targetAlbum.includeSubfolders !== false,
          ));
        if (isStale()) return;
        // Without a look at every folder nothing may be taken out of the album.
        verifiedFolders = only.added ? 0 : dirs.length;
        for (let i = 0; i < nativeEntries.length; i++) {
          const entry = nativeEntries[i];
          totalCheckedFiles += 1;
          totalCheckedBytes += entry.size || 0;
          if (FAST_PHOTO_EXT_RE.test(entry.name)) totalCheckedPhotos += 1;
          else totalCheckedVideos += 1;

          const absKey = getNormalizedFileKey(entry.path);
          diskAbsKeys.add(absKey);
          const relKey = `${getNormalizedFileKey(entry.relativePath || entry.name)}_${entry.size || 0}_${entry.modifiedMs || 0}`;
          diskRelKeys.add(relKey);

          if (!existingAbsKeys.has(absKey) && !existingRelKeys.has(relKey) && !busyKeys.has(absKey)) {
            newFiles.push(createNativeFileProxy(entry));
          }
          if ((i + 1) % 2000 === 0) {
            setAlbumRescanBanner((prev) =>
              prev && prev.albumId === targetAlbum.id && prev.phase === "scanning"
                ? { ...prev, checkedFiles: totalCheckedFiles }
                : prev
            );
            await yieldToEventLoop();
            if (isStale()) return;
          }
        }
      } else {
        for (let d = 0; d < dirs.length; d++) {
          if (isStale()) return;
          const dir = dirs[d];
          let handle: any = null;
          const driveMatch = dir.trim().match(/^([A-Za-z]):/);
          try {
            if (driveMatch) {
              handle = await resolveAbsoluteFolderHandle(dir, {
                promptIfNeeded: false,
                timeoutMs: 4500,
              });
            } else {
              handle = await findDirectoryHandle(dir);
              if (handle) {
                const perm = await queryHandlePermissionSafe(handle, 800);
                if (perm !== "granted") handle = null;
              }
            }
          } catch {
            handle = null;
          }
          if (!handle) {
            scanHadErrors = true;
            continue;
          }
          let dirErr = false;
          const foundFiles = await scanDirHandle(
            handle,
            (stats) => {
              totalCheckedFiles += stats.count;
              totalCheckedVideos += stats.videos;
              totalCheckedPhotos += stats.photos;
              totalCheckedBytes += stats.bytes || 0;
            },
            rescanIncludePhotos,
            rescanIncludeVideos,
            () => {},
            dir,
            () => isStale(),
            async (batch) => {
              if (isStale()) return;
              for (let bi = 0; bi < batch.length; bi++) {
                const f = batch[bi];
                const rel = f.webkitRelativePath || f.name;
                const abs = (f as any).absolutePath || (f as any).__tauriPath || "";
                const absKey = abs ? getNormalizedFileKey(abs) : "";
                const relKey = `${getNormalizedFileKey(rel)}_${f.size || 0}_${f.lastModified || 0}`;
                if (absKey) diskAbsKeys.add(absKey);
                diskRelKeys.add(relKey);
                if (!(absKey && existingAbsKeys.has(absKey)) && !existingRelKeys.has(relKey)) {
                  newFiles.push(f);
                }
              }
            },
            undefined,
            () => {
              dirErr = true;
              scanHadErrors = true;
            }
          );
          if (!dirErr && foundFiles) verifiedFolders += 1;
          setAlbumRescanBanner((prev) =>
            prev && prev.albumId === targetAlbum.id && prev.phase === "scanning"
              ? { ...prev, checkedFiles: totalCheckedFiles }
              : prev
          );
          await yieldToEventLoop();
        }
      }
    } catch (err) {
      scanHadErrors = true;
      logTerminal(`[ALBUM RESCAN] Background check encountered an error for "${targetAlbum.name}": ${String(err)}`);
    }

    if (isStale()) return;

    // Index newly discovered files in small non-blocking chunks so live playback never stutters
    const newlyIndexed: VideoFile[] = [];
    const CHUNK = 200;
    for (let i = 0; i < newFiles.length; i += CHUNK) {
      if (isStale()) return;
      const chunk = newFiles.slice(i, i + CHUNK);
      const indexed = await scanFiles(
        chunk,
        () => {},
        rescanIncludePhotos,
        undefined,
        pictureDuration,
        rescanIncludeVideos,
        undefined,
        false,
      );
      if (isStale()) return;
      for (let j = 0; j < indexed.length; j++) {
        newlyIndexed.push(indexed[j]);
      }
      await yieldToEventLoop();
    }

    if (isStale()) return;

    // Determine if any cached items were deleted on disk (ONLY when all folders scanned cleanly with zero errors!)
    const canPruneRemoved = !scanHadErrors && verifiedFolders === dirs.length;
    const curPlaying = activePlayingVideoRef.current;
    const curList = videosRef.current;
    const compiledMatcher = compileAlbumEntryMatcher(dirs);

    let removedCount = 0;
    const keptExisting: VideoFile[] = [];
    if (canPruneRemoved) {
      for (let i = 0; i < curList.length; i++) {
        const v = curList[i];
        if (curPlaying && v.id === curPlaying.id) {
          keptExisting.push(v);
          continue;
        }
        const abs = v.absolutePath || (v.file as any)?.__tauriPath || (v.file as any)?.absolutePath || "";
        const rel = v.relativePath || v.file?.webkitRelativePath || v.name || "";
        const absKey = abs ? getNormalizedFileKey(abs) : "";
        const relKey = `${getNormalizedFileKey(rel)}_${v.size || 0}_${v.lastModified || 0}`;
        const matchesConfiguredDirs = doesVideoMatchCompiledEntries(v, compiledMatcher);
        const stillOnDisk =
          (absKey && diskAbsKeys.has(absKey)) || diskRelKeys.has(relKey);
        if (matchesConfiguredDirs && stillOnDisk) {
          keptExisting.push(v);
        } else {
          removedCount += 1;
        }
      }
    } else {
      for (let i = 0; i < curList.length; i++) {
        keptExisting.push(curList[i]);
      }
    }

    let addedPhotos = 0;
    let addedVideos = 0;
    let futureAdded = 0;
    let pastAdded = 0;
    let addedMin = Infinity;
    let addedMax = -Infinity;

    const playheadMs = curPlaying
      ? curPlaying.startTime
      : getGlobalFocusTime() || 0;

    if (newlyIndexed.length > 0 || removedCount > 0) {
      const seen = new Set<string>();
      const merged: VideoFile[] = [];
      for (let i = 0; i < keptExisting.length; i++) {
        const v = keptExisting[i];
        const k = getVideoDedupeKey(v);
        if (!seen.has(k)) {
          seen.add(k);
          merged.push(v);
        }
      }
      for (let i = 0; i < newlyIndexed.length; i++) {
        const v = newlyIndexed[i];
        const k = getVideoDedupeKey(v);
        if (!seen.has(k)) {
          seen.add(k);
          merged.push(v);
          if (FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || "")) addedPhotos += 1;
          else addedVideos += 1;
          if (playheadMs > 0 && v.startTime > playheadMs) futureAdded += 1;
          else if (playheadMs > 0) pastAdded += 1;
          if (v.startTime > 0 && v.startTime < addedMin) addedMin = v.startTime;
          const endMs = v.startTime + getMediaDurationMs(v);
          if (endMs > addedMax) addedMax = endMs;
        }
      }

      merged.sort(fastCompareVideos);

      // Seamless gapless splice: update videos list and gently expand timeRange WITHOUT
      // touching jumpToTime, activePlayingVideo, or playback state!
      videosRef.current = merged;
      albumVideosCacheRef.current[targetAlbum.id] = merged;
      cacheAlbumLru(targetAlbum.id, merged);
      setVideos(merged);

      if (isFinite(addedMin) && isFinite(addedMax)) {
        setTimeRange((prev) => {
          const next = prev
            ? { start: Math.min(prev.start, addedMin), end: Math.max(prev.end, addedMax) }
            : { start: addedMin, end: addedMax };
          timeRangeRef.current = next;
          return next;
        });
      }

      let totalDurationSec = 0;
      let earliestTs: number | undefined;
      let latestTs: number | undefined;
      for (let i = 0; i < merged.length; i++) {
        const mv = merged[i];
        totalDurationSec += mv.duration || 0;
        if (mv.startTime > 0) {
          if (earliestTs === undefined || mv.startTime < earliestTs) earliestTs = mv.startTime;
          if (latestTs === undefined || mv.startTime > latestTs) latestTs = mv.startTime;
        }
      }
      const before = only.added ? targetAlbum.scanStats : undefined;
      const updatedStats: AlbumScanStats = {
        totalFiles: only.added ? merged.length : totalCheckedFiles || merged.length,
        totalVideos: (before?.totalVideos ?? 0) + totalCheckedVideos,
        totalPhotos: (before?.totalPhotos ?? 0) + totalCheckedPhotos,
        totalFolders: before?.totalFolders ?? (verifiedFolders || dirs.length),
        totalBytes: (before?.totalBytes ?? 0) + totalCheckedBytes,
        totalDurationSec: Math.round(totalDurationSec),
        earliestTimestamp: earliestTs,
        latestTimestamp: latestTs,
        scanDurationMs: Math.max(50, Date.now() - scanStartedAt),
        lastScannedTimestamp: Date.now(),
      };
      setAlbums((prev) =>
        prev.map((a) => (a.id === targetAlbum.id ? { ...a, scanStats: updatedStats } : a))
      );
      void saveAlbumMediaCacheNow(targetAlbum, merged, updatedStats);

      const totalAddedNow = addedPhotos + addedVideos;
      if (totalAddedNow > 0) {
        notifyMapAlbumFilesAdded(targetAlbum.id);
      }
      logTerminal(
        `[ALBUM RESCAN] "${targetAlbum.name}" updated seamlessly (+${totalAddedNow}: ${futureAdded} ahead, ${pastAdded} earlier, -${removedCount} removed).`
      );

      // Softly refine newly added clips if the background refiner isn't already running
      if (totalAddedNow > 0 && !refinerRef.current.isRunning) {
        refinerRef.current.isCancelled = false;
        window.setTimeout(() => {
          if (!isStale()) {
            startBackgroundRefiner(videosRef.current);
          }
        }, 450);
      }

      setAlbumRescanBanner({
        phase: "updated",
        albumId: targetAlbum.id,
        albumName: targetAlbum.name,
        addedCount: totalAddedNow,
        addedPhotos,
        addedVideos,
        removedCount,
        futureAdded,
        pastAdded,
        checkedFiles: totalCheckedFiles,
        dismissed: false,
      });
    } else {
      const updatedStats: AlbumScanStats = {
        ...(targetAlbum.scanStats || {}),
        totalFiles: canPruneRemoved ? totalCheckedFiles : targetAlbum.scanStats?.totalFiles,
        lastScannedTimestamp: Date.now(),
        scanDurationMs: Math.max(50, Date.now() - scanStartedAt),
      };
      setAlbums((prev) =>
        prev.map((a) => (a.id === targetAlbum.id ? { ...a, scanStats: updatedStats } : a))
      );
      logTerminal(`[ALBUM RESCAN] "${targetAlbum.name}" is up to date (${totalCheckedFiles} files checked).`);
      setAlbumRescanBanner((prev) => ({
        phase: "updated",
        albumId: targetAlbum.id,
        albumName: targetAlbum.name,
        addedCount: 0,
        addedPhotos: 0,
        addedVideos: 0,
        removedCount: 0,
        futureAdded: 0,
        pastAdded: 0,
        checkedFiles: totalCheckedFiles,
        dismissed: prev?.albumId === targetAlbum.id ? prev.dismissed : false,
      }));
    }
  };

  // What the Cinema view noticed in the album's folders. One at a time, because a rescan calls off
  // the one before it.
  const rescanQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastFullRescanRef = useRef(new Map<string, number>());
  /** An album that Cinema shows but that is not open: brings its saved list up to date. */
  const rescanOtherAlbum = async (
    album: Album,
    only?: { added?: NativeMediaEntry[]; busyPaths?: string[] },
  ): Promise<number> => {
    const result = await rescanClosedAlbum(album, albumVideosCacheRef.current[album.id], pictureDuration, only);
    // Opened in the meantime: then it is scanned the usual way.
    if (!result || activeAlbumIdRef.current === album.id) return 0;
    await saveRescan(album, result);
    albumVideosCacheRef.current[album.id] = result.videos;
    cacheAlbumLru(album.id, result.videos);
    setAlbums((prev) => prev.map((a) => (a.id === album.id ? { ...a, scanStats: result.stats } : a)));
    notifyMapAlbumFilesAdded(album.id);
    return result.added;
  };
  const handleCinemaRescan = (list: Album[]): Promise<number> => {
    const run = rescanQueueRef.current.then(async () => {
      let added = 0;
      for (const album of list) {
        lastFullRescanRef.current.set(album.id, Date.now());
        if (activeAlbumIdRef.current === album.id) {
          const before = videosRef.current.length;
          await runBackgroundAlbumRescan(album, includePhotos, includeVideos);
          if (activeAlbumIdRef.current === album.id) added += Math.max(0, videosRef.current.length - before);
        } else {
          added += await rescanOtherAlbum(album).catch((err) => {
            console.warn(`Re-scan of "${album.name}" failed:`, err);
            return 0;
          });
        }
      }
      return added;
    });
    rescanQueueRef.current = run.then(
      () => {},
      () => {},
    );
    return run;
  };
  const handleCinemaFolderChanges = (album: Album, changes: AlbumFolderChanges): Promise<void> => {
    const run = rescanQueueRef.current.then(async () => {
      const isOpen = activeAlbumIdRef.current === album.id;
      const added = changes.added.length > 0 ? changes.added : null;
      const lastAt = lastFullRescanRef.current.get(album.id) ?? 0;
      // The first check only learned what is there now; the album may be from before that.
      const isDue = changes.isFirst && Date.now() - lastAt > 60000;
      const canScan = changes.missingRoots === 0;
      if (canScan && (changes.hasRemoved || isDue)) {
        lastFullRescanRef.current.set(album.id, Date.now());
        if (isOpen) await runBackgroundAlbumRescan(album, includePhotos, includeVideos, { busyPaths: changes.busy });
        else await rescanOtherAlbum(album, { busyPaths: changes.busy });
      } else if (added && !isOpen) {
        await rescanOtherAlbum(album, { added });
      } else if (added) {
        await runBackgroundAlbumRescan(album, false, true, { added });
      }
    });
    rescanQueueRef.current = run.catch((err) => console.warn("Cinema rescan failed:", err));
    return rescanQueueRef.current;
  };

  // Direct Playback / Open of an Album's timeline (stays paused on Open Album unless options.autoPlay is true)
  interface OpenAlbumOptions {
    autoPlay?: boolean;
    deferJump?: boolean;
    /** Unless given: Folders for an unstitched album that doesn't start playing, otherwise the player. */
    view?: "player" | "list" | "keep";
  }

  const showFolders = () => {
    if (popupsRef.current.list) void handleFocusPanel("list");
    else setViewMode("list");
  };

  const showOpenedAlbum = (album: Album, options?: OpenAlbumOptions) => {
    const isUnstitched = album.stitch === false && album.includeVideos !== false && !isYouTubeAlbum(album);
    const view = options?.view ?? (isUnstitched && !options?.autoPlay && !isMobileView ? "list" : "player");
    if (view === "list") showFolders();
    else if (view === "player") setViewMode("player");
  };

  /** The scan window must not stay in front of something that plays by itself, or of a restored screen. */
  const closeScanWhenDoneRef = useRef(false);

  const handleOpenAlbum = async (album: Album, preservePos?: number | null, options?: OpenAlbumOptions): Promise<boolean> => {
    if (refuseWhileLocked()) return false;
    closeScanWhenDoneRef.current = Boolean(options?.autoPlay || options?.view === "keep");
    const wasInAlbumsTab = viewMode === "albums";
    const requestedAutoPlay = Boolean(options?.autoPlay);
    if (!requestedAutoPlay && !options?.deferJump) {
      setStartPaused(true);
    }
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);
    // Clear any prior 500ms drive-access watchdog or error popup
    if (openAlbumWatchdogRef.current) {
      clearTimeout(openAlbumWatchdogRef.current);
      openAlbumWatchdogRef.current = null;
    }
    setDriveAuthError(null);
    setProblemFolders([]);

    // Reset scanning telemetry and progress points right away
    setScanTimeSeriesData([]);
    setScannedBytesCount(0);
    setScannedFilesCount(0);
    setScannedVideosCount(0);
    setScannedPhotosCount(0);
    setScannedFoldersCount(0);
    setTotalFoldersCount(0);
    setScanProgressPercent(0);
    setScanStartTime(null);
    setCurrentScanDir("");
    setCurrentFileScanned("");
    setScanCompletionEstimate("");

    if (!isYouTubeAlbum(album) && album.isMapCollection) {
      const isSameAlbum = activeAlbumIdRef.current === album.id && videosRef.current.length > 0;
      if (!isSameAlbum && (activeAlbumIdRef.current || videosRef.current.length > 0)) {
        await handleUnloadCurrentAlbum(album.name);
        cancelScanRef.current = false;
      }
      refinerRef.current.isCancelled = true;
      let colVideos = albumVideosCacheRef.current[album.id] || [];
      if (colVideos.length === 0) {
        const rec = await loadAlbumMediaCache(album.id);
        if (rec && rec.entries.length > 0) {
          colVideos = rehydrateCachedVideos(rec.entries);
          albumVideosCacheRef.current[album.id] = colVideos;
        }
      }
      // If user also added folders to this Map View album, scan and append them without dropping map items
      const extraDirs = (album.directories || []).filter((d) => Boolean(d && d.trim()));
      if (extraDirs.length > 0 && isTauriDesktop()) {
        try {
          const nativeEntries = await scanNativePaths(
            extraDirs,
            album.includePhotos !== false,
            album.includeVideos !== false,
            album.includeSubfolders !== false,
          );
          const existingKeys = new Set<string>();
          for (const ev of colVideos) {
            const abs = (ev.absolutePath || (ev.file as any)?.__tauriPath || "").replace(/\\/g, "/").toLowerCase();
            if (abs) existingKeys.add(abs);
            existingKeys.add(`${(ev.relativePath || ev.name || "").replace(/\\/g, "/").toLowerCase()}|${ev.size || 0}|${ev.lastModified || 0}`);
          }
          const toIndex: File[] = [];
          for (const en of nativeEntries) {
            const absKey = en.path.replace(/\\/g, "/").toLowerCase();
            const relKey = `${(en.relativePath || en.name || "").replace(/\\/g, "/").toLowerCase()}|${en.size || 0}|${en.modifiedMs || 0}`;
            if (!existingKeys.has(absKey) && !existingKeys.has(relKey)) {
              toIndex.push(createNativeFileProxy(en));
            }
          }
          if (toIndex.length > 0) {
            const added = await scanFiles(
              toIndex,
              () => {},
              album.includePhotos !== false,
              undefined,
              pictureDuration,
              album.includeVideos !== false,
              undefined,
              false,
            );
            if (added.length > 0) {
              colVideos = [...colVideos, ...added];
              const mergedStats: AlbumScanStats = {
                ...album.scanStats,
                totalFiles: colVideos.length,
                totalFolders: extraDirs.length,
                lastScannedTimestamp: Date.now(),
              };
              albumVideosCacheRef.current[album.id] = colVideos;
              setAlbums((prev) =>
                prev.map((a) => (a.id === album.id ? { ...a, scanStats: mergedStats } : a)),
              );
              void saveAlbumMediaCacheNow(album, colVideos, mergedStats);
            }
          }
        } catch (err) {
          logTerminal(`[MAP ALBUM] Could not scan appended folders for "${album.name}": ${String(err)}`);
        }
      }
      const rawColVideos = colVideos;
      colVideos = prepareMapAlbumVideos(rawColVideos);
      let didRepair = colVideos.length !== rawColVideos.length;
      if (!didRepair) {
        for (let i = 0; i < colVideos.length; i++) {
          if (colVideos[i].id !== rawColVideos[i]?.id) {
            didRepair = true;
            break;
          }
        }
      }
      const effectiveAlbum = album.stitch === false ? { ...album, stitch: true } : album;
      if (didRepair || effectiveAlbum !== album) {
        albumVideosCacheRef.current[effectiveAlbum.id] = colVideos;
        if (didRepair) {
          void saveAlbumMediaCacheNow(effectiveAlbum, colVideos, effectiveAlbum.scanStats);
        }
      }
      const openToken = beginOpeningAlbum();
      setActiveAlbum(effectiveAlbum);
      activeAlbumIdRef.current = effectiveAlbum.id;
      setIncludePhotos(effectiveAlbum.includePhotos !== false);
      setIncludeVideos(effectiveAlbum.includeVideos !== false);
      setFolderFilterContext(null);
      setVideos(colVideos);
      videosRef.current = colVideos;
      cacheAlbumLru(effectiveAlbum.id, colVideos);
      if (colVideos.length > 0) {
        let minT = Infinity;
        let maxT = -Infinity;
        for (const cv of colVideos) {
          if (cv.startTime < minT) minT = cv.startTime;
          const endMs = cv.startTime + getMediaDurationMs(cv);
          if (endMs > maxT) maxT = endMs;
        }
        const tr = { start: minT, end: maxT };
        setTimeRange(tr);
        timeRangeRef.current = tr;
        if (!options?.deferJump) {
          if (preservePos !== undefined && preservePos !== null) {
            setJumpToTime({
              timestamp: preservePos,
              reqId: Date.now() + Math.random(),
              autoPlay: Boolean(options?.autoPlay),
              fromSearch: false,
            });
          } else if (!applyAlbumResumeTarget(album.id, colVideos, Boolean(options?.autoPlay), album)) {
            setJumpToTime({
              timestamp: minT,
              reqId: Date.now() + Math.random(),
              autoPlay: Boolean(options?.autoPlay),
              fromSearch: false,
            });
          }
        }
      } else {
        setTimeRange(null);
      }
      setForceContinuousPlay(false);
      setStartPaused(!Boolean(options?.autoPlay));
      setViewMode("player");
      endOpeningAlbum(openToken, 500);
      return true;
    }

    if (isYouTubeAlbum(album)) {
      let ytAlbum: YouTubeAlbum = album;
      const isSameAlbum = activeAlbumIdRef.current === ytAlbum.id && videosRef.current.length > 0;
      if (!isSameAlbum && (activeAlbumIdRef.current || videosRef.current.length > 0)) {
        await handleUnloadCurrentAlbum(ytAlbum.name);
        cancelScanRef.current = false;
      }

      refinerRef.current.isCancelled = true;
      setIncludePhotos(false);
      setIncludeVideos(true);
      setFolderFilterContext(null);

      // If album has linked sources and no cached videos yet, sync immediately
      if ((ytAlbum.videos?.length || 0) === 0 && (ytAlbum.linkedSources?.length || 0) > 0) {
        try {
          const synced = await syncAllYouTubeSources(ytAlbum);
          ytAlbum = synced.album;
          setAlbums((prev) => prev.map((a) => (a.id === ytAlbum.id ? ytAlbum : a)));
          if (synced.errors.length > 0) {
            showAppToast(`YouTube sync warning: ${synced.errors[0]}`, "warning");
          }
        } catch (err: any) {
          showAppToast(err?.message || "Failed to sync YouTube playlist.", "error");
        }
      }

      const cachedStatuses = await checkCachedYouTubeVideos(
        (ytAlbum.videos || []).map((v) => v.videoId),
      );
      const cachedPathMap: Record<string, string> = {};
      for (const [vidId, st] of Object.entries(cachedStatuses)) {
        if (st.cached && st.localPath) cachedPathMap[vidId] = st.localPath;
      }

      const openToken = beginOpeningAlbum();
      const ytVideos = buildVideoFilesForYouTubeAlbum(ytAlbum, cachedPathMap);
      albumVideosCacheRef.current[ytAlbum.id] = ytVideos;
      setVideos(ytVideos);
      videosRef.current = ytVideos;
      setLiveScannedMedia(ytVideos);
      setActiveAlbum(ytAlbum);
      activeAlbumIdRef.current = ytAlbum.id;
      setViewMode("player");

      if (ytVideos.length > 0) {
        const sorted = [...ytVideos].sort((a, b) => a.startTime - b.startTime);
        const minTime = sorted[0].startTime;
        const maxTime =
          sorted[sorted.length - 1].startTime +
          getMediaDurationMs(sorted[sorted.length - 1], pictureDuration);
        const nextRange = { start: minTime, end: maxTime };
        setTimeRange(nextRange);
        timeRangeRef.current = nextRange;

        const shouldAutoPlay = Boolean(options?.autoPlay);
        if (!options?.deferJump) {
          if (preservePos !== undefined && preservePos !== null) {
            setJumpToTime({
              timestamp: preservePos,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          } else if (!applyAlbumResumeTarget(ytAlbum.id, sorted, shouldAutoPlay, ytAlbum)) {
            const progMap = getAllYouTubeWatchProgress();
            const firstResume =
              sorted.find((v) => {
                const p = v.youtubeVideoId ? progMap[v.youtubeVideoId] : null;
                return p && !p.watched && p.positionSec >= 5;
              }) ||
              sorted.find((v) => {
                const p = v.youtubeVideoId ? progMap[v.youtubeVideoId] : null;
                return !p || !p.watched;
              }) ||
              sorted[0];
            setJumpToTime({
              timestamp: firstResume.startTime,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          }
        }
        setForceContinuousPlay(false);
        setStartPaused(!shouldAutoPlay);
        endOpeningAlbum(openToken, 500);

        if (getYouTubeSettings().autoPrefetchNext) {
          for (const v of sorted.slice(0, 2)) {
            if (v.youtubeVideoId && !v.youtubeCachedPath) {
              void prefetchYouTubeStream(v.youtubeVideoId);
            }
          }
        }
      } else {
        setTimeRange(null);
        timeRangeRef.current = null;
        endOpeningAlbum(openToken, 0);
      }

      // Background auto-sync for linked sources marked autoSyncOnLaunch
      const autoSources = (ytAlbum.linkedSources || []).filter((s) => s.autoSyncOnLaunch);
      if (autoSources.length > 0) {
        void syncAllYouTubeSources(ytAlbum).then(async (synced) => {
          if (synced.added > 0 || synced.removed > 0) {
            const freshAlbum = synced.album;
            setAlbums((prev) => prev.map((a) => (a.id === freshAlbum.id ? freshAlbum : a)));
            if (activeAlbumIdRef.current === freshAlbum.id) {
              const cMap = await checkCachedYouTubeVideos(
                (freshAlbum.videos || []).map((v) => v.videoId),
              );
              const pathMap: Record<string, string> = {};
              for (const [vidId, st] of Object.entries(cMap)) {
                if (st.cached && st.localPath) pathMap[vidId] = st.localPath;
              }
              const rebuilt = buildVideoFilesForYouTubeAlbum(freshAlbum, pathMap);
              albumVideosCacheRef.current[freshAlbum.id] = rebuilt;
              setVideos(rebuilt);
              videosRef.current = rebuilt;
              setActiveAlbum(freshAlbum);
              if (rebuilt.length > 0) {
                const sortedRebuilt = [...rebuilt].sort((a, b) => a.startTime - b.startTime);
                const rStart = sortedRebuilt[0].startTime;
                const rEnd =
                  sortedRebuilt[sortedRebuilt.length - 1].startTime +
                  getMediaDurationMs(sortedRebuilt[sortedRebuilt.length - 1], pictureDuration);
                setTimeRange({ start: rStart, end: rEnd });
                timeRangeRef.current = { start: rStart, end: rEnd };
              }
              showAppToast(
                `Auto-synced "${freshAlbum.name}": +${synced.added} added, -${synced.removed} removed`,
                "info",
              );
            }
          }
        }).catch(() => {});
      }

      return true;
    }

    const rawDirs = album.directories || [];
    const cleanedDirs = Array.from(new Set(rawDirs)).sort((a, b) => b.localeCompare(a));
    const cleanAlbum = { ...album, directories: cleanedDirs };

    const albumDriveLetters = Array.from(
      new Set(
        cleanedDirs
          .map((d) => d.trim().match(/^([A-Za-z]):/)?.[1]?.toUpperCase())
          .filter(Boolean) as string[],
      ),
    ).sort();

    // Reset scan cancellation token for the new album
    cancelScanRef.current = false;
    currentAlbumScanIdRef.current += 1;
    const thisScanId = currentAlbumScanIdRef.current;

    let driveAccessConfirmed = false;
    let authFailureReported = false;

    const triggerDriveAuthPopup = (
      code: string,
      missingDrives: string[],
      problemDirs: string[],
      message: string,
    ) => {
      if (authFailureReported) return;
      authFailureReported = true;
      if (openAlbumWatchdogRef.current) {
        clearTimeout(openAlbumWatchdogRef.current);
        openAlbumWatchdogRef.current = null;
      }
      isScanningDirsRef.current = false;
      setIsScanningDirs(false);
      setIsScanningDirsMinimized(false);
      setIsGeekMetricsOpen(false);
      loadAuthorizations();
      setHighlightDriveAuth(true);
      setDriveAuthError({
        code,
        album: cleanAlbum,
        albumName: cleanAlbum.name,
        missingDrives,
        problemDirs,
        message,
      });
      if (albumVideosCacheRef.current[album.id]) {
        delete albumVideosCacheRef.current[album.id];
      }
      logTerminal(`[ERROR] [${code}] ${message}`);
    };

    const armDriveAccessWatchdog = () => {
      if (openAlbumWatchdogRef.current) {
        clearTimeout(openAlbumWatchdogRef.current);
      }
      openAlbumWatchdogRef.current = setTimeout(() => {
        if (
          !driveAccessConfirmed &&
          !authFailureReported &&
          thisScanId === currentAlbumScanIdRef.current
        ) {
          currentAlbumScanIdRef.current += 1;
          cancelScanRef.current = true;
          const drivesText =
            albumDriveLetters.length > 0
              ? ` (${albumDriveLetters.map((d) => `${d}:`).join(", ")})`
              : "";
          triggerDriveAuthPopup(
            "ERR_NO_DRIVE_ACCESS_500MS",
            albumDriveLetters,
            cleanedDirs,
            albumDriveLetters.length > 0
              ? `Scanning could not start within 500ms because the browser no longer has active access to drive data${drivesText}. Please re-authorize the listed drive(s) to open "${cleanAlbum.name}".`
              : `Scanning could not start within 500ms because the browser has no active access to the album's drive/folder data. Please re-authorize the appropriate drive(s) or linked folders to open "${cleanAlbum.name}".`,
          );
        }
      }, 500);
    };

    // Check for duplicates
    const seen = new Set();
    const duplicates: string[] = [];
    for (const dir of rawDirs) {
      if (seen.has(dir)) {
        if (!duplicates.includes(dir)) {
          duplicates.push(dir);
        }
      } else {
        seen.add(dir);
      }
    }

    if (duplicates.length > 0) {
      safeAlert("Duplicate folders were automatically removed:\n\n" + duplicates.map(d => "• " + d).join("\n"));
    }

    if (isMobileView) {
      armDriveAccessWatchdog();
      const mobileFiles = await getMobileFiles(album.id);
      driveAccessConfirmed = true;
      if (openAlbumWatchdogRef.current) {
        clearTimeout(openAlbumWatchdogRef.current);
        openAlbumWatchdogRef.current = null;
      }
      if (mobileFiles.length > 0) {
        const albumIncludePhotos = album.includePhotos !== undefined ? album.includePhotos : false;
        const albumIncludeVideos = album.includeVideos !== undefined ? album.includeVideos : true;
        setIncludePhotos(albumIncludePhotos);
        setIncludeVideos(albumIncludeVideos);

        const newVideoData = await scanFiles(
          mobileFiles,
          () => {},
          albumIncludePhotos,
          album.name,
          pictureDuration,
          albumIncludeVideos
        );
        const existingMap = new Map<string, VideoFile>();
        videosRef.current.forEach((v) => existingMap.set(v.id, v));
        newVideoData.forEach((v) => {
          (v as any).albumId = album.id;
          existingMap.set(v.id, v);
        });
        const merged = Array.from(existingMap.values());
        setVideos(merged);
        videosRef.current = merged;

        const wasMobileSameAlbum = activeAlbumIdRef.current === album.id;
        if (!wasMobileSameAlbum && activeAlbumIdRef.current) {
          saveActiveAlbumStateNow(activeAlbumIdRef.current, activeAlbumRef.current?.name || null, true);
          lastPlayerStateRef.current = {
            ...lastPlayerStateRef.current,
            currentTimestamp: 0,
            activeVideoId: null,
            activeVideoName: null,
            offsetSec: 0,
            isPlaying: false,
          };
        }
        const openToken = beginOpeningAlbum();
        setActiveAlbum(album);
        activeAlbumIdRef.current = album.id;
        showOpenedAlbum(album, options);

        if (newVideoData.length > 0) {
          const sorted = [...newVideoData].sort((a, b) => a.startTime - b.startTime);
          const minTime = sorted[0].startTime;
          const maxTime = sorted[sorted.length - 1].startTime + getMediaDurationMs(sorted[sorted.length - 1]);
          setFolderFilterContext(null);
          setTimeRange({ start: minTime, end: maxTime });
          const focusPos =
            preservePos !== undefined && preservePos !== null
              ? preservePos
              : wasMobileSameAlbum
                ? (activePlayingVideo?.startTime ?? getGlobalFocusTime())
                : null;
          const shouldAutoPlay = Boolean(options?.autoPlay);
          if (!options?.deferJump) {
            if (preservePos !== undefined && preservePos !== null) {
              setJumpToTime({
                timestamp: preservePos,
                reqId: Date.now() + Math.random(),
                autoPlay: shouldAutoPlay,
                fromSearch: false,
              });
            } else if (!wasMobileSameAlbum && applyAlbumResumeTarget(cleanAlbum.id, sorted, shouldAutoPlay, cleanAlbum)) {
              // Restored saved video and scrub position for this album
            } else if (focusPos !== null && focusPos !== undefined && wasMobileSameAlbum) {
              setJumpToTime({
                timestamp: focusPos,
                reqId: Date.now() + Math.random(),
                autoPlay: shouldAutoPlay,
                fromSearch: false,
              });
            } else {
              setJumpToTime({
                timestamp: minTime,
                reqId: Date.now() + Math.random(),
                autoPlay: shouldAutoPlay,
                fromSearch: false,
              });
            }
          }
          setForceContinuousPlay(false);
          setStartPaused(!shouldAutoPlay);
        } else {
          setStartPaused(!Boolean(options?.autoPlay));
        }
        endOpeningAlbum(openToken, 500);
        return true;
      } else {
        triggerDriveAuthPopup(
          "ERR_NO_MOBILE_MEDIA",
          [],
          cleanedDirs,
          `No accessible media files were found for mobile album "${cleanAlbum.name}".`,
        );
        return false;
      }
    }

    if (cleanedDirs.length === 0) {
      triggerDriveAuthPopup(
        "ERR_ALBUM_NO_FOLDERS",
        [],
        [],
        `Album "${cleanAlbum.name}" has no folders configured. Edit the album to link folders or media paths.`,
      );
      return false;
    }

    const nativeDesktop = isTauriDesktop();

    if (nativeDesktop) {
      // Windows Tauri Desktop EXE: native direct filesystem access without browser Drive Authorization prompts
      driveAccessConfirmed = true;
      if (openAlbumWatchdogRef.current) {
        clearTimeout(openAlbumWatchdogRef.current);
        openAlbumWatchdogRef.current = null;
      }
    } else {
      // Arm the 500ms watchdog ONLY around direct browser handle verification
      armDriveAccessWatchdog();

      const precheckProblems: string[] = [];
      const missingDrivesSet = new Set<string>();

      const drivePermissionCache = new Map<string, boolean>();
      for (const driveLetter of albumDriveLetters) {
        if (thisScanId !== currentAlbumScanIdRef.current) return false;
        const rootHandle = (await get(`drive_${driveLetter.toLowerCase()}`)) as any;
        if (!rootHandle) {
          drivePermissionCache.set(driveLetter, false);
          missingDrivesSet.add(driveLetter);
        } else {
          const perm = await queryHandlePermissionSafe(rootHandle, 450);
          const isGranted = perm === "granted";
          drivePermissionCache.set(driveLetter, isGranted);
          if (!isGranted) {
            missingDrivesSet.add(driveLetter);
          }
        }
      }

      for (const dir of cleanedDirs) {
        if (thisScanId !== currentAlbumScanIdRef.current) return false;
        const driveMatch = dir.trim().match(/^([A-Za-z]):/);
        if (driveMatch) {
          const driveLetter = driveMatch[1].toUpperCase();
          if (!drivePermissionCache.get(driveLetter)) {
            precheckProblems.push(dir);
          }
        } else {
          const handle = await findDirectoryHandle(dir);
          if (!handle) {
            precheckProblems.push(dir);
          } else {
            const perm = await queryHandlePermissionSafe(handle, 450);
            if (perm !== "granted") {
              precheckProblems.push(dir);
            }
          }
        }
      }

      if (thisScanId !== currentAlbumScanIdRef.current) return false;

      if (precheckProblems.length > 0) {
        const missingDrivesArr = Array.from(missingDrivesSet).sort();
        triggerDriveAuthPopup(
          "ERR_DRIVE_AUTH_REQUIRED",
          missingDrivesArr,
          precheckProblems,
          missingDrivesArr.length > 0
            ? `Cannot open "${cleanAlbum.name}" because the browser does not currently have read permission for Drive ${missingDrivesArr.map((d) => `${d}:`).join(", ")} (this often happens after closing and reopening the browser). Re-authorize the drive(s) below.`
            : `Cannot open "${cleanAlbum.name}" because the browser no longer has permission to access the album's folder(s). Re-authorize the appropriate drive(s) or linked folders below.`,
        );
        return false;
      }

      // All required drive/session permissions are confirmed active in this browser session!
      driveAccessConfirmed = true;
      if (openAlbumWatchdogRef.current) {
        clearTimeout(openAlbumWatchdogRef.current);
        openAlbumWatchdogRef.current = null;
      }
    }

    const isSameAlbum = activeAlbumIdRef.current === cleanAlbum.id && videosRef.current.length > 0;
    const currentActiveVid = activePlayingVideo;
    const focusPos = preservePos !== undefined ? preservePos : (activePlayingVideo?.startTime ?? getGlobalFocusTime());

    // If an album is currently loaded and we are switching to another album,
    // cleanly unload the current album first with user feedback!
    if (!isSameAlbum && (activeAlbumIdRef.current || videosRef.current.length > 0)) {
      await handleUnloadCurrentAlbum(cleanAlbum.name);
      cancelScanRef.current = false;
    }

    if (thisScanId !== currentAlbumScanIdRef.current) return false;

    refinerRef.current.isCancelled = true;
    
    if (cleanedDirs.length !== (album.directories || []).length || JSON.stringify(cleanedDirs) !== JSON.stringify(album.directories)) {
      setAlbums(prev => prev.map(a => a.id === album.id ? cleanAlbum : a));
    }
    
    if (!requestedAutoPlay) setStartPaused(true);

    const openToken = beginOpeningAlbum();
    setActiveAlbum(cleanAlbum);
    activeAlbumIdRef.current = cleanAlbum.id;
    showOpenedAlbum(cleanAlbum, options);

    const albumIncludePhotos =
      cleanAlbum.includePhotos !== undefined ? cleanAlbum.includePhotos : false;
    const albumIncludeVideos =
      cleanAlbum.includeVideos !== undefined ? cleanAlbum.includeVideos : true;

    setIncludePhotos(albumIncludePhotos);
    setIncludeVideos(albumIncludeVideos);

    // Clear previous videos ONLY IF switching to a completely different album
    if (!isSameAlbum) {
      scanDedupeKeySetRef.current = null;
      scanDedupeBaseLenRef.current = -1;
      setVideos([]);
      videosRef.current = [];
      setTimeRange(null);
    }
    
    // Check RAM cache first, then permanent IndexedDB album cache (for instant reload after restart!)
    let cached: VideoFile[] =
      albumVideosCacheRef.current[album.id] && albumVideosCacheRef.current[album.id].length > 0
        ? albumVideosCacheRef.current[album.id]
        : [];
    let persistedRecord: CachedAlbumMediaRecord | null = null;
    if (cached.length === 0 && nativeDesktop) {
      persistedRecord = await loadAlbumMediaCache(album.id);
      if (thisScanId !== currentAlbumScanIdRef.current) return false;
      if (persistedRecord && persistedRecord.entries.length > 0) {
        const rehydrated = rehydrateCachedVideos(persistedRecord.entries);
        if (rehydrated.length > 0) {
          cached = rehydrated;
          albumVideosCacheRef.current[album.id] = rehydrated;
          cacheAlbumLru(album.id, rehydrated);
          logTerminal(
            `[CACHE] Instant load: restored ${rehydrated.length.toLocaleString()} cached media item(s) for "${cleanAlbum.name}" from permanent cache.`
          );
        }
      }
    }

    const hasCache = cached.length > 0;
    setLiveScannedMedia(hasCache ? sampleMediaForScanModal(cached, 600) : []);

    const hasPhotosInCache = cached.some((v) => FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || ""));
    const hasVideosInCache = cached.some((v) => !FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || ""));
    const cachedCoveredPhotos = persistedRecord ? persistedRecord.includePhotos : hasPhotosInCache;
    const cachedCoveredVideos = persistedRecord ? persistedRecord.includeVideos : hasVideosInCache;

    const missingPhotosScan = albumIncludePhotos && !hasPhotosInCache && !cachedCoveredPhotos;
    const missingVideosScan = albumIncludeVideos && !hasVideosInCache && !cachedCoveredVideos;

    if (hasCache) {
      logTerminal(`[SCAN] Loading ${cached.length} cached media files for album: "${album.name}"`);
      const compiledInstantMatcher = compileAlbumEntryMatcher(cleanedDirs);
      const albumVids: VideoFile[] = [];
      let minTime = Infinity;
      let maxTime = -Infinity;
      for (let i = 0; i < cached.length; i++) {
        const v = cached[i];
        const isPic = FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || "");
        if (isPic && !albumIncludePhotos) continue;
        if (!isPic && !albumIncludeVideos) continue;
        if (!doesVideoMatchCompiledEntries(v, compiledInstantMatcher)) continue;
        albumVids.push(v);
        if (v.startTime < minTime) minTime = v.startTime;
        const endMs = v.startTime + getMediaDurationMs(v);
        if (endMs > maxTime) maxTime = endMs;
      }

      if (albumVids.length > 0 && !missingPhotosScan && !missingVideosScan) {
        // Check sorted once (cache is already saved sorted)
        let isSorted = true;
        for (let i = 1; i < albumVids.length; i++) {
          if (fastCompareVideos(albumVids[i - 1], albumVids[i]) > 0) {
            isSorted = false;
            break;
          }
        }
        if (!isSorted) albumVids.sort(fastCompareVideos);

        videosRef.current = albumVids;
        setVideos(albumVids);
        cacheAlbumLru(album.id, albumVids);

        setFolderFilterContext(null);
        const newTimeRange = { start: minTime, end: maxTime };
        setTimeRange(newTimeRange);
        timeRangeRef.current = newTimeRange;

        const shouldAutoPlay = Boolean(options?.autoPlay);
        if (!options?.deferJump) {
          if (preservePos !== undefined && preservePos !== null) {
            setJumpToTime({
              timestamp: preservePos,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          } else if (isSameAlbum && focusPos !== null && focusPos !== undefined) {
            setJumpToTime({
              timestamp: focusPos,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
            if (currentActiveVid) setActivePlayingVideo(currentActiveVid);
          } else if (!applyAlbumResumeTarget(cleanAlbum.id, albumVids, shouldAutoPlay, cleanAlbum)) {
            setJumpToTime({
              timestamp: minTime,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          }
        }
        setForceContinuousPlay(false);
        setStartPaused(!shouldAutoPlay);
        endOpeningAlbum(openToken, 500);

        // Ensure loading modal stays closed for instant cached loads!
        isScanningDirsRef.current = false;
        setIsScanningDirs(false);
        setIsScanningDirsMinimized(false);
        if (autoCloseLoading || closeScanWhenDoneRef.current) setIsGeekMetricsOpen(false);

        window.setTimeout(() => {
          if (thisScanId === currentAlbumScanIdRef.current) {
            refinerRef.current.isCancelled = false;
            startBackgroundRefiner(videosRef.current);
          }
        }, 300);

        // Launch non-blocking background "Album Rescan" to detect newly added/removed files
        // and splice them seamlessly without interrupting playback!
        window.setTimeout(() => {
          if (thisScanId === currentAlbumScanIdRef.current && activeAlbumIdRef.current === cleanAlbum.id) {
            lastFullRescanRef.current.set(cleanAlbum.id, Date.now());
            rescanQueueRef.current = runBackgroundAlbumRescan(cleanAlbum, albumIncludePhotos, albumIncludeVideos);
          }
        }, 180);
        return true;
      }

      appendScannedVideos(cached);
      if (albumVids.length > 0) {
        albumVids.sort(fastCompareVideos);
        const newTimeRange = { start: minTime, end: maxTime };
        setFolderFilterContext(null);
        setTimeRange(newTimeRange);
        timeRangeRef.current = newTimeRange;
        const shouldAutoPlay = Boolean(options?.autoPlay);
        if (!options?.deferJump) {
          if (preservePos !== undefined && preservePos !== null) {
            setJumpToTime({
              timestamp: preservePos,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          } else if (!applyAlbumResumeTarget(cleanAlbum.id, albumVids, shouldAutoPlay, cleanAlbum)) {
            setJumpToTime({
              timestamp: minTime,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          }
        }
        setForceContinuousPlay(false);
        setStartPaused(!shouldAutoPlay);
        endOpeningAlbum(openToken, 500);
      } else {
        setFolderFilterContext(null);
        if (!isSameAlbum) setTimeRange(null);
      }

      const shouldPresentAlbumLoading =
        missingPhotosScan || missingVideosScan || !isSameAlbum || wasInAlbumsTab;
      if (shouldPresentAlbumLoading) {
        albumLoadOpenedAtRef.current = Date.now();
        setTotalFoldersCount(cleanedDirs.length);
        setScannedFilesCount(cached.length);
        setScannedVideosCount(cached.filter((v) => !FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || "")).length);
        setScannedPhotosCount(cached.filter((v) => FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || "")).length);
        setScannedBytesCount(cached.reduce((acc, v) => acc + (v.file?.size || 0), 0));
        setIsScanningDirs(true);
        setIsGeekMetricsOpen(true);
        setIsScanningDirsMinimized(false);
        if (missingPhotosScan || missingVideosScan) {
          const newlySelectedType = missingVideosScan && missingPhotosScan ? 'Videos & Photos' : missingVideosScan ? 'Videos' : 'Photos';
          logTerminal(`[SCAN] Newly selected media type detected (${newlySelectedType}). Initiating scan for remaining media...`);
          setScanningStatusText(`Scanning folder for newly selected media (${newlySelectedType})...`);
        } else {
          setScanningStatusText(`Loading album "${cleanAlbum.name}"...`);
        }
      }
      // Fall through to full scan when newly selected media type isn't cached yet
    } else {
      // Open unified album loading screen
      albumLoadOpenedAtRef.current = Date.now();
      setHasClosedInitialConstruction(false);
      setIsScanningDirs(true);
      setIsGeekMetricsOpen(true);
      setScanStartTime(Date.now());
      setTotalFoldersCount(album.directories.length);
      cancelScanRef.current = false;
      setIsScanningDirsMinimized(false);
      setScannedFoldersCount(0);
      setScannedFilesCount(0);
      setScannedVideosCount(0);
      setScannedPhotosCount(0);
      setCurrentFileScanned("");
      setScanProgressPercent(0);
      setCurrentScanDir("");
      setProblemFolders([]);
      setScanningStatusText("Looking up folder handles...");
    }

    let newFilesFoundCount = 0;
    const problems: string[] = [];
    const existingPaths = new Set(cached.map(v => (v.absolutePath || v.file.webkitRelativePath || v.file.name).toLowerCase()));
    isFastBackgroundScanRef.current = false;
    hasPendingConstructionNoticeRef.current = false;
    const scanStartTimestamp = Date.now();
    setScanStartTime(scanStartTimestamp);
    setScanCompletionEstimate(album.scanStats?.totalFiles ? "Completion: Calculating..." : "Completion: Estimating...");
    setScanTimeSeriesData([]);
    setScannedBytesCount(0);

    let totalFilesAcc = 0;
    let totalVideosAcc = 0;
    let totalPhotosAcc = 0;
    let totalBytesAcc = 0;
    let completedFoldersAcc = 0;
    let lastTelemetrySampleTime = 0;
    let lastScanUiFlushTime = 0;
    let lastMinimizedVideoCommitTime = 0;
    let lastLiveTimelineUiTime = 0;

    const pushTelemetrySample = (elapsedSec: number, files: number, bytes: number, fRate: number, bRate: number) => {
      setScanTimeSeriesData((prev) => {
        const next = [
          ...prev,
          {
            timeSec: elapsedSec,
            files,
            bytes,
            filesRate: fRate,
            bytesRate: bRate,
          },
        ];
        if (next.length <= 240) return next;
        // Downsample older points cleanly while keeping latest point intact
        const compressed: ScanTelemetrySample[] = [];
        for (let idx = 0; idx < next.length - 1; idx += 2) {
          compressed.push(next[idx]);
        }
        compressed.push(next[next.length - 1]);
        return compressed;
      });
    };

    const handleStreamBatch = async (batchFiles: File[]) => {
      if (cancelScanRef.current || thisScanId !== currentAlbumScanIdRef.current) return;
      const trulyNew = batchFiles.filter(f => !existingPaths.has((f.webkitRelativePath || f.name).toLowerCase()));
      trulyNew.forEach(f => existingPaths.add((f.webkitRelativePath || f.name).toLowerCase()));

      if (trulyNew.length === 0) return;

      // Always extract fast header-slice metadata accurately (~1ms/file concurrently)
      const indexed = await scanFiles(
        trulyNew,
        (progress) => {
          const now = Date.now();
          if (now - lastTelemetrySampleTime >= 110) {
            lastTelemetrySampleTime = now;
            if (progress.currentFile) {
              setCurrentFileScanned(progress.currentFile);
            }
            const elapsed = Math.max(0.1, (now - scanStartTimestamp) / 1000);
            const fRate = Math.round((totalFilesAcc / elapsed) * 10) / 10;
            const bRate = Math.round(totalBytesAcc / elapsed);
            pushTelemetrySample(elapsed, totalFilesAcc, totalBytesAcc, fRate, bRate);
          }
        },
        albumIncludePhotos,
        undefined,
        pictureDuration,
        albumIncludeVideos,
        undefined,
        false
      );

      if (thisScanId !== currentAlbumScanIdRef.current) return;

      if (indexed.length > 0) {
        // Defer full React array sorts/commits until either periodic background tick (2.4s) or scan completion
        const now = Date.now();
        const isLargeAlbum = videosRef.current.length >= 6000;
        const shouldCommitLive =
          !isLargeAlbum &&
          isFastBackgroundScanRef.current &&
          !ThumbnailPrioritization.isPlaying &&
          !isUiBusy() &&
          now - lastMinimizedVideoCommitTime >= 2400;
        appendScannedVideos(indexed, !shouldCommitLive);
        const liveUiIntervalMs = isFastBackgroundScanRef.current ? 1500 : (isLargeAlbum ? 650 : 350);
        if (!ThumbnailPrioritization.isPlaying && (now - lastLiveTimelineUiTime >= liveUiIntervalMs || lastLiveTimelineUiTime === 0)) {
          lastLiveTimelineUiTime = now;
          setLiveScannedMedia(sampleMediaForScanModal(videosRef.current, 600));
        }
        if (shouldCommitLive && videosRef.current.length > 0) {
          lastMinimizedVideoCommitTime = now;
          const sorted = videosRef.current;
          const minTime = sorted[0].startTime;
          const maxTime = sorted[sorted.length - 1].startTime + getMediaDurationMs(sorted[sorted.length - 1]);
          setTimeRange(prev => prev ? { start: Math.min(prev.start, minTime), end: Math.max(prev.end, maxTime) } : { start: minTime, end: maxTime });
        }
      }
    };

    // Automatically scan configured folders & individual media paths
    logTerminal(`[SCAN] Initializing scan for album: "${album.name}"`);
    logTerminal(
      `[SCAN] Found ${album.directories.length} target paths to scan.`,
    );

    let scannedSourceCount = cleanedDirs.length;
    const handlesList: { dir: string; handle: any }[] = [];
    const scanAccessErrors: { dir: string; err: any }[] = [];

    const updateProgress = (currFile?: string) => {
      const prog = computeScanProgress(
        totalFilesAcc,
        completedFoldersAcc,
        Math.max(1, scannedSourceCount),
        scanStartTimestamp,
        album.scanStats
      );
      setScanProgressPercent(prog.percent);
      setScanCompletionEstimate(prog.completionText);
      if (currFile) setCurrentFileScanned(currFile);
    };

    if (nativeDesktop) {
      logTerminal(`[SCAN] Using native desktop scanner across ${cleanedDirs.length} target path(s)...`);
      setScanningStatusText(`Scanning ${cleanedDirs.length} native path(s)...`);
      try {
        const nativeEntries = await scanNativePaths(
          cleanedDirs,
          albumIncludePhotos,
          albumIncludeVideos,
          cleanAlbum.includeSubfolders !== false,
        );
        if (thisScanId !== currentAlbumScanIdRef.current) return false;

        const nativeFiles = nativeEntries.map(createNativeFileProxy);
        newFilesFoundCount += nativeFiles.length;

        const BATCH_SIZE = 400;
        let lastNativeUiFlush = 0;
        let lastYieldAt = Date.now();
        for (let b = 0; b < nativeFiles.length; b += BATCH_SIZE) {
          if (cancelScanRef.current || thisScanId !== currentAlbumScanIdRef.current) break;
          const batch = nativeFiles.slice(b, b + BATCH_SIZE);
          for (let fi = 0; fi < batch.length; fi++) {
            const f = batch[fi];
            totalFilesAcc += 1;
            if (isPhoto(f)) totalPhotosAcc += 1;
            else totalVideosAcc += 1;
            totalBytesAcc += f.size || 0;
          }

          const nowFlush = Date.now();
          if (nowFlush - lastNativeUiFlush >= 100 || b + BATCH_SIZE >= nativeFiles.length) {
            lastNativeUiFlush = nowFlush;
            setScannedFilesCount(totalFilesAcc);
            setScannedVideosCount(totalVideosAcc);
            setScannedPhotosCount(totalPhotosAcc);
            setScannedBytesCount(totalBytesAcc);
            updateProgress(batch[batch.length - 1]?.name);

            const elapsed = Math.max(0.1, (nowFlush - scanStartTimestamp) / 1000);
            pushTelemetrySample(
              elapsed,
              totalFilesAcc,
              totalBytesAcc,
              Math.round((totalFilesAcc / elapsed) * 10) / 10,
              Math.round(totalBytesAcc / elapsed),
            );
          }

          await handleStreamBatch(batch);

          // Always yield periodically so Auto Close, Cancel, and graph hover remain 100% instant
          if (Date.now() - lastYieldAt >= 12) {
            await yieldToEventLoop();
            lastYieldAt = Date.now();
          }
        }
        completedFoldersAcc = cleanedDirs.length;
        setScannedFoldersCount(completedFoldersAcc);
        updateProgress();
      } catch (nativeErr: any) {
        logTerminal(`[ERROR] Native desktop scan failed: ${nativeErr?.message || String(nativeErr)}`);
        problems.push(...cleanedDirs);
      }
    } else {
      const handleLookupAuthMissingDrives = new Set<string>();
      let hasNonDriveAuthFailure = false;

      // Resolve folder handles once (generous 5000ms timeout so multi-folder / external drives never time out prematurely)
      for (let i = 0; i < album.directories.length; i++) {
        if (cancelScanRef.current || thisScanId !== currentAlbumScanIdRef.current) break;
        const dir = album.directories[i];
        setCurrentScanDir(dir);

        const driveMatch = dir.trim().match(/^([A-Za-z]):/);
        let handle = null;

        if (driveMatch) {
          const driveLetter = driveMatch[1].toUpperCase();
          try {
            handle = await resolveAbsoluteFolderHandle(dir, {
              promptIfNeeded: false,
              timeoutMs: 5000,
            });
            if (!handle) {
              problems.push(dir);
              continue;
            }
          } catch (err: any) {
            if (err?.isAuthError) {
              handleLookupAuthMissingDrives.add(driveLetter);
            }
            problems.push(dir);
            continue;
          }
        } else {
          handle = await findDirectoryHandle(dir);
          if (!handle) {
            hasNonDriveAuthFailure = true;
            problems.push(dir);
            continue;
          }
          const perm = await queryHandlePermissionSafe(handle, 1000);
          if (perm !== "granted") {
            hasNonDriveAuthFailure = true;
            problems.push(dir);
            continue;
          }
        }

        if (handle) {
          handlesList.push({ dir, handle });
        }
      }

      if (handlesList.length === 0 && !hasCache) {
        if (handleLookupAuthMissingDrives.size > 0 || hasNonDriveAuthFailure) {
          const missingArr = Array.from(handleLookupAuthMissingDrives).sort();
          triggerDriveAuthPopup(
            "ERR_DRIVE_AUTH_REQUIRED",
            missingArr,
            problems.length > 0 ? problems : cleanedDirs,
            missingArr.length > 0
              ? `Unable to access drive data for "${cleanAlbum.name}". Please re-authorize Drive ${missingArr.map((d) => `${d}:`).join(", ")}.`
              : `Unable to access any folder handles for "${cleanAlbum.name}". Please re-authorize the appropriate drive(s) or re-link the folders.`,
          );
        } else {
          // Drive itself is authorized; folders were simply missing/moved on disk
          isScanningDirsRef.current = false;
          setIsScanningDirs(false);
          setIsScanningDirsMinimized(false);
          setProblemFolders(problems.length > 0 ? problems : cleanedDirs);
          setViewMode("albums");
        }
        endOpeningAlbum(openToken, 0);
        return false;
      }

      if (hasCache && cached.length > 0) {
        driveAccessConfirmed = true;
        if (openAlbumWatchdogRef.current) {
          clearTimeout(openAlbumWatchdogRef.current);
          openAlbumWatchdogRef.current = null;
        }
      }

      scannedSourceCount = handlesList.length || album.directories.length;

      // Single-Pass Fast Streaming Scan across ALL directories
      logTerminal(`[SCAN] Starting high-speed streaming scan across ${handlesList.length} folders...`);

      for (let i = 0; i < handlesList.length; i++) {
        if (cancelScanRef.current || thisScanId !== currentAlbumScanIdRef.current) break;
        const { dir, handle } = handlesList[i];
        setCurrentScanDir(dir);
        setScanningStatusText(`Scanning folder ${i + 1}/${handlesList.length}: "${dir}"...`);
        let thisDirHadError = false;
        const found = await scanDirHandle(
          handle,
          (stats) => {
            driveAccessConfirmed = true;
            if (openAlbumWatchdogRef.current) {
              clearTimeout(openAlbumWatchdogRef.current);
              openAlbumWatchdogRef.current = null;
            }
            totalFilesAcc += stats.count;
            totalVideosAcc += stats.videos;
            totalPhotosAcc += stats.photos;
            totalBytesAcc += stats.bytes || 0;

            const now = Date.now();
            if (now - lastScanUiFlushTime >= 90 || lastScanUiFlushTime === 0) {
              lastScanUiFlushTime = now;
              setScannedFilesCount(totalFilesAcc);
              setScannedVideosCount(totalVideosAcc);
              setScannedPhotosCount(totalPhotosAcc);
              setScannedBytesCount(totalBytesAcc);
              updateProgress(stats.currentFileName);

              const elapsed = Math.max(0.1, (now - scanStartTimestamp) / 1000);
              const fRate = Math.round((totalFilesAcc / elapsed) * 10) / 10;
              const bRate = Math.round(totalBytesAcc / elapsed);
              pushTelemetrySample(elapsed, totalFilesAcc, totalBytesAcc, fRate, bRate);
            }
          },
          albumIncludePhotos,
          albumIncludeVideos,
          (subDirName) => {
            driveAccessConfirmed = true;
            if (openAlbumWatchdogRef.current) {
              clearTimeout(openAlbumWatchdogRef.current);
              openAlbumWatchdogRef.current = null;
            }
            setCurrentScanDir(subDirName);
            setScanningStatusText(`Scanning "${subDirName}"...`);
          },
          dir,
          () => cancelScanRef.current,
          handleStreamBatch,
          undefined, // Fast single-pass scan
          (err) => {
            thisDirHadError = true;
            scanAccessErrors.push({ dir, err });
          }
        );
        if (!thisDirHadError) {
          driveAccessConfirmed = true;
          if (openAlbumWatchdogRef.current) {
            clearTimeout(openAlbumWatchdogRef.current);
            openAlbumWatchdogRef.current = null;
          }
        }
        newFilesFoundCount += found.length;
        completedFoldersAcc++;
        setScannedFoldersCount(completedFoldersAcc);
        updateProgress();
        await yieldToEventLoop();
      }
    }

    if (thisScanId !== currentAlbumScanIdRef.current) return false;

    if (!nativeDesktop && scanAccessErrors.length > 0 && newFilesFoundCount === 0 && !hasCache) {
      const authFailureEntries = scanAccessErrors.filter(
        ({ err }) =>
          !err ||
          err.name === "NotAllowedError" ||
          err.name === "SecurityError",
      );
      if (authFailureEntries.length > 0) {
        const errorDrives = Array.from(
          new Set(
            authFailureEntries
              .map(({ dir }) => dir.trim().match(/^([A-Za-z]):/)?.[1]?.toUpperCase())
              .filter(Boolean) as string[],
          ),
        ).sort();
        triggerDriveAuthPopup(
          "ERR_DRIVE_READ_FAILED",
          errorDrives.length > 0 ? errorDrives : albumDriveLetters,
          authFailureEntries.map((e) => e.dir),
          errorDrives.length > 0
            ? `Read access to Drive ${errorDrives.map((d) => `${d}:`).join(", ")} failed while scanning "${cleanAlbum.name}". Please re-authorize the drive(s) and try again.`
            : `Failed reading the folder(s) for "${cleanAlbum.name}". Please re-authorize the appropriate drive(s) and try again.`,
        );
      } else {
        isScanningDirsRef.current = false;
        setIsScanningDirs(false);
        setIsScanningDirsMinimized(false);
        setIsGeekMetricsOpen(false);
        setProblemFolders(scanAccessErrors.map((e) => e.dir));
        setViewMode("albums");
      }
      return false;
    }

    if (!nativeDesktop && problems.length > 0 && !hasCache) {
      setProblemFolders(problems);
      setHighlightDriveAuth(true);
    }

    if (!cancelScanRef.current && thisScanId === currentAlbumScanIdRef.current) {
      const scanDurationMs = Math.max(50, Date.now() - scanStartTimestamp);
      let totalDurationSec = 0;
      let earliestTs: number | undefined;
      let latestTs: number | undefined;
      for (let i = 0; i < videosRef.current.length; i++) {
        const mv = videosRef.current[i];
        totalDurationSec += mv.duration || 0;
        if (mv.startTime > 0) {
          if (earliestTs === undefined || mv.startTime < earliestTs) earliestTs = mv.startTime;
          if (latestTs === undefined || mv.startTime > latestTs) latestTs = mv.startTime;
        }
      }
      const updatedScanStats: AlbumScanStats = {
        totalFiles: totalFilesAcc,
        totalVideos: totalVideosAcc,
        totalPhotos: totalPhotosAcc,
        totalFolders: scannedSourceCount,
        totalBytes: totalBytesAcc,
        totalDurationSec: Math.round(totalDurationSec),
        earliestTimestamp: earliestTs,
        latestTimestamp: latestTs,
        scanDurationMs,
        lastScannedTimestamp: Date.now(),
      };

      // Persist scan statistics to Album in memory and state
      setAlbums((prev) =>
        prev.map((a) => (a.id === album.id ? { ...a, scanStats: updatedScanStats } : a))
      );
      album.scanStats = updatedScanStats;

      setScannedFilesCount(totalFilesAcc);
      setScannedVideosCount(totalVideosAcc);
      setScannedPhotosCount(totalPhotosAcc);
      setScannedBytesCount(totalBytesAcc);
      setScanProgressPercent(100);
      setScanCompletionEstimate("Completion: 0s");
      setScanningStatusText("Scan complete! Loading timeline...");
      logTerminal(`[SCAN] All folders scanned & indexed (${totalFilesAcc} files in ${(scanDurationMs / 1000).toFixed(2)}s).`);
    }

    if (thisScanId !== currentAlbumScanIdRef.current) return false;

    // Yield to browser before finalizing so 100% COMPLETE paints immediately and clicks respond
    await yieldToEventLoop();

    const rawCurList = videosRef.current;
    const totalToBuild = rawCurList.length;
    const showBuildOverlay = totalToBuild >= 1500;
    const buildStartedAt = Date.now();

    if (showBuildOverlay) {
      // Transition cleanly from scan modal to animated timeline builder
      setIsScanningDirs(false);
      setIsScanningDirsMinimized(false);
      if (autoCloseLoading || closeScanWhenDoneRef.current) {
        setIsGeekMetricsOpen(false);
      }
      setTimelineBuildState({
        isOpen: true,
        albumName: cleanAlbum.name,
        stageLabel: "Deduplicating media entries...",
        stageIndex: 0,
        percent: 8,
        processed: 0,
        total: totalToBuild,
        detailText: "Preparing non-blocking timeline index",
        startedAt: buildStartedAt,
      });
      await yieldToEventLoop();
    }

    // 1. Cooperative chunked deduplication (never locks main thread even for 114k+ items)
    let finalized: VideoFile[] = [];
    if (totalToBuild > 0) {
      const seen = new Set<string>();
      const CHUNK = 6000;
      let lastYield = Date.now();
      for (let i = 0; i < totalToBuild; i++) {
        const v = rawCurList[i];
        const key = getVideoDedupeKey(v);
        if (!seen.has(key)) {
          seen.add(key);
          finalized.push(v);
        }
        if ((i + 1) % CHUNK === 0 && Date.now() - lastYield >= 12) {
          if (showBuildOverlay) {
            setTimelineBuildState((prev) => ({
              ...prev,
              stageIndex: 0,
              percent: 8 + Math.round(((i + 1) / totalToBuild) * 26),
              processed: i + 1,
            }));
          }
          await yieldToEventLoop();
          lastYield = Date.now();
        }
      }

      if (thisScanId !== currentAlbumScanIdRef.current) {
        setTimelineBuildState((prev) => ({ ...prev, isOpen: false }));
        return false;
      }

      // 2. Chronological sort (fast numeric comparator, no localeCompare)
      if (showBuildOverlay) {
        setTimelineBuildState((prev) => ({
          ...prev,
          stageIndex: 1,
          stageLabel: "Sorting media chronologically...",
          percent: 40,
          processed: finalized.length,
          total: finalized.length,
          detailText: `Ordering ${finalized.length.toLocaleString()} unique items across timeline`,
        }));
        await yieldToEventLoop();
      }

      let isSorted = true;
      for (let i = 1; i < finalized.length; i++) {
        if (fastCompareVideos(finalized[i - 1], finalized[i]) > 0) {
          isSorted = false;
          break;
        }
      }
      if (!isSorted) {
        finalized.sort(fastCompareVideos);
      }

      scanDedupeKeySetRef.current = null;
      scanDedupeBaseLenRef.current = -1;
      checkTimeCalibrationNeeded(finalized);
      videosRef.current = finalized;
      setLiveScannedMedia(sampleMediaForScanModal(finalized, 600));
    } else {
      setLiveScannedMedia([]);
    }

    if (thisScanId !== currentAlbumScanIdRef.current) {
      setTimelineBuildState((prev) => ({ ...prev, isOpen: false }));
      return false;
    }

    // Defer metadata cache persistence well off the critical finalize path so player opens smoothly
    window.setTimeout(() => {
      try {
        saveMetadataCache(false);
      } catch {}
    }, 2500);

    // 3. Match album folders & compute span using compiled O(1) hash matcher in yielding chunks!
    if (showBuildOverlay) {
      setTimelineBuildState((prev) => ({
        ...prev,
        stageIndex: 2,
        stageLabel: `Matching across ${album.directories.length} folder${album.directories.length === 1 ? "" : "s"}...`,
        percent: 62,
        processed: 0,
        total: finalized.length,
        detailText: "Using O(1) path hash index instead of linear directory scans",
      }));
      await yieldToEventLoop();
    }

    const compiledAlbumMatcher = compileAlbumEntryMatcher(album.directories || []);
    let minTime = Infinity;
    let maxTime = -Infinity;
    let matchedCount = 0;
    let lastMatchYield = Date.now();
    const MATCH_CHUNK = 8000;
    for (let i = 0; i < finalized.length; i++) {
      const v = finalized[i];
      const isPic = FAST_PHOTO_EXT_RE.test(v.file.name);
      if (!(isPic && !albumIncludePhotos) && !(!isPic && !albumIncludeVideos)) {
        if (doesVideoMatchCompiledEntries(v, compiledAlbumMatcher)) {
          matchedCount += 1;
          if (v.startTime < minTime) minTime = v.startTime;
          const endMs = v.startTime + getMediaDurationMs(v);
          if (endMs > maxTime) maxTime = endMs;
        }
      }
      if ((i + 1) % MATCH_CHUNK === 0 && Date.now() - lastMatchYield >= 12) {
        if (showBuildOverlay) {
          setTimelineBuildState((prev) => ({
            ...prev,
            percent: 62 + Math.round(((i + 1) / Math.max(1, finalized.length)) * 24),
            processed: i + 1,
          }));
        }
        await yieldToEventLoop();
        lastMatchYield = Date.now();
      }
    }

    const spanLabel =
      matchedCount > 0 && isFinite(minTime) && isFinite(maxTime)
        ? `${new Date(minTime).toLocaleDateString()} → ${new Date(maxTime).toLocaleDateString()} (${matchedCount.toLocaleString()} items)`
        : undefined;

    if (showBuildOverlay) {
      setTimelineBuildState((prev) => ({
        ...prev,
        stageIndex: 3,
        stageLabel: "Constructing timeline scrub bars...",
        percent: 90,
        processed: finalized.length,
        total: finalized.length,
        dateSpanLabel: spanLabel,
        detailText: "Binning media into responsive timeline buckets",
      }));
      await yieldToEventLoop();
    }

    // Commit sorted finalized videos array once (all downstream memos now use O(1)/O(log N) fast paths)
    setVideos(finalized);

    const userEnteredPlayerEarly = isFastBackgroundScanRef.current;

    if (matchedCount > 0 && isFinite(minTime) && isFinite(maxTime)) {
      let targetStart = minTime;
      let targetEnd = maxTime;

      setFolderFilterContext(null);
      setTimeRange({ start: targetStart, end: targetEnd });
      if (!userEnteredPlayerEarly && !options?.deferJump) {
        const shouldAutoPlay = Boolean(options?.autoPlay);
        if (preservePos !== undefined && preservePos !== null) {
          setJumpToTime({
            timestamp: preservePos,
            reqId: Date.now() + Math.random(),
            autoPlay: shouldAutoPlay,
            fromSearch: false,
          });
        } else if (!applyAlbumResumeTarget(cleanAlbum.id, finalized, shouldAutoPlay, cleanAlbum)) {
          setJumpToTime({
            timestamp: minTime,
            reqId: Date.now() + Math.random(),
            autoPlay: shouldAutoPlay,
            fromSearch: false,
          });
        }
        setForceContinuousPlay(false);
        setStartPaused(!shouldAutoPlay);
      }
    } else if (!userEnteredPlayerEarly) {
      setTimeRange(null); // No videos currently loaded, player will show idle
    }

    // Save to LRU RAM cache AND persist forever in IndexedDB (unless the album is deleted!)
    cacheAlbumLru(album.id, finalized);
    if (!cancelScanRef.current && finalized.length > 0) {
      void saveAlbumMediaCacheNow(
        { ...cleanAlbum, includePhotos: albumIncludePhotos, includeVideos: albumIncludeVideos },
        finalized,
        album.scanStats,
      );
    }

    // NOW open up the player view once all folders are scanned, indexed, and timelines built
    isScanningDirsRef.current = false;
    setIsScanningDirs(false);
    setIsScanningDirsMinimized(false);

    if (showBuildOverlay) {
      setTimelineBuildState((prev) => ({
        ...prev,
        stageIndex: 4,
        stageLabel: "Timeline ready!",
        percent: 100,
        dateSpanLabel: spanLabel,
        detailText: "Opening player...",
      }));
      await new Promise((r) => window.setTimeout(r, 420));
      setTimelineBuildState((prev) => ({ ...prev, isOpen: false }));
    }

    // Automatically start generating thumbnails across the newly built timeline without stalling player mount
    if (finalized.length > 0) {
      refinerRef.current.isCancelled = false;
      window.setTimeout(() => {
        if (thisScanId === currentAlbumScanIdRef.current) {
          startBackgroundRefiner(videosRef.current);
        }
      }, 650);
    }
    endOpeningAlbum(openToken, 500);
    return true;
  };

  // Flag-grade jump from any Album Timeline Scrubber (loaded, cached, or unloaded / 100k-1M+ files)
  // straight into that album's gapless scrub bar at the selected clip/moment.
  const handlePlayAlbumAtSample = useCallback(async (album: Album, sample: AlbumScrubSample, offsetFraction: number = 0) => {
    if (refuseWhileLocked()) return;
    const safeFraction = Number.isFinite(offsetFraction) ? Math.min(0.995, Math.max(0, offsetFraction)) : 0;
    const isTargetPhoto = Boolean(sample.isPhoto || (sample.name && isPhoto(sample.name)));
    // Ensure allAlbumVideos (which reads activeAlbum.includePhotos / includeVideos) never strips out the target file!
    const effectiveAlbum: Album =
      isTargetPhoto && album.includePhotos === false
        ? { ...album, includePhotos: true }
        : !isTargetPhoto && album.includeVideos === false
        ? { ...album, includeVideos: true }
        : album;

    const getTargetJumpTiming = (vid: VideoFile) => {
      const isVid = !isPhoto(vid.file || vid.name) && !isTargetPhoto;
      const targetDurSec = isVid ? getMediaDurationMs(vid, pictureDuration) / 1000 : 0;
      const offsetSec =
        isVid && targetDurSec > 0
          ? Math.min(Math.max(0, targetDurSec - 0.1), targetDurSec * safeFraction)
          : 0;
      return { offsetSec, targetTs: vid.startTime + offsetSec * 1000 };
    };
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);
    // Clear any isolated flag playback state and hiding filters so the exact target file is always visible
    setActiveFlagPlayback(null);
    setRealtimeFlagState(null);
    previousViewStateRef.current = null;
    setForceContinuousPlay(false);
    setIsTimelineFiltered(false);
    setDaypartFilter("all");

    const findExactTargetVideo = (pool: VideoFile[]): VideoFile | undefined => {
      if (pool.length === 0) return undefined;
      // 1. Exact ID match
      const byId = pool.find((v) => v.id === sample.id);
      if (byId) return byId;
      // 2. Exact absolute path match
      if (sample.absolutePath) {
        const targetAbs = sample.absolutePath.toLowerCase();
        const byAbs = pool.find((v) => {
          const vAbs = (v.absolutePath || (v.file as any)?.absolutePath || "").toLowerCase();
          return Boolean(vAbs && vAbs === targetAbs);
        });
        if (byAbs) return byAbs;
      }
      // 3. Exact relative path match
      if (sample.relativePath) {
        const targetRel = sample.relativePath.replace(/\\/g, "/").toLowerCase();
        const byRel = pool.find((v) => {
          const vRel = (v.relativePath || v.file?.webkitRelativePath || "").replace(/\\/g, "/").toLowerCase();
          return Boolean(vRel && vRel === targetRel);
        });
        if (byRel) return byRel;
      }
      // 4. Same filename + file size + closest startTime
      const targetNameLower = (sample.name || "").toLowerCase();
      if (targetNameLower) {
        const byNameSize = pool.filter(
          (v) =>
            (v.name || "").toLowerCase() === targetNameLower &&
            (!sample.size || !v.size || v.size === sample.size)
        );
        if (byNameSize.length > 0) {
          return byNameSize.reduce((best, cur) =>
            Math.abs(cur.startTime - sample.startTime) < Math.abs(best.startTime - sample.startTime) ? cur : best
          );
        }
      }
      return undefined;
    };

    const findBestTargetVideo = (pool: VideoFile[]): VideoFile | undefined => {
      if (pool.length === 0) return undefined;
      const exact = findExactTargetVideo(pool);
      if (exact) return exact;
      // 5. Same filename (closest startTime)
      const targetNameLower = (sample.name || "").toLowerCase();
      const byName = targetNameLower
        ? pool.filter((v) => (v.name || "").toLowerCase() === targetNameLower)
        : [];
      if (byName.length > 0) {
        return byName.reduce((best, cur) =>
          Math.abs(cur.startTime - sample.startTime) < Math.abs(best.startTime - sample.startTime) ? cur : best
        );
      }
      // 6. Timestamp containment / nearest chronological neighbor
      const containing = pool.find((v) => {
        const durMs = getMediaDurationMs(v, pictureDuration);
        return sample.startTime >= v.startTime && sample.startTime <= v.startTime + Math.max(durMs, 1000);
      });
      if (containing) return containing;
      return pool.reduce((best, cur) =>
        Math.abs(cur.startTime - sample.startTime) < Math.abs(best.startTime - sample.startTime) ? cur : best
      );
    };

    const buildAlbumPool = (sourceList: VideoFile[]) => {
      if (isYouTubeAlbum(effectiveAlbum)) {
        return [...sourceList].sort((a, b) => a.startTime - b.startTime);
      }
      const albumIncludePhotos = effectiveAlbum.includePhotos !== undefined ? effectiveAlbum.includePhotos : false;
      const albumIncludeVideos = effectiveAlbum.includeVideos !== undefined ? effectiveAlbum.includeVideos : true;
      const matching = sourceList
        .filter((v) => {
          if ((v as any)?.flagId) return false;
          const isPic = isPhoto(v.file || v.name);
          if (isPic && !albumIncludePhotos && !isTargetPhoto) return false;
          if (!isPic && !albumIncludeVideos && isTargetPhoto) return false;
          return isMobileView
            ? (v as any).albumId === effectiveAlbum.id
            : effectiveAlbum.directories.some((dir) => doesMediaMatchAlbumEntry(v, dir));
        })
        .sort((a, b) => a.startTime - b.startTime);
      return matching.length > 0
        ? matching
        : sourceList.filter((v) => !(v as any)?.flagId).sort((a, b) => a.startTime - b.startTime);
    };

    // Fast path: already open or cached in RAM — ONLY use if the EXACT target file is present!
    const isCurrentlyStitched = Boolean((videosRef.current[0] as any)?.flagId);
    const cachedForTarget = albumVideosCacheRef.current[album.id];
    const hasOpenTargetAlbum =
      !isCurrentlyStitched &&
      activeAlbumIdRef.current === album.id &&
      videosRef.current.length > 0;
    const candidateSources: Array<{ list: VideoFile[]; isCurrent: boolean }> = [];
    if (hasOpenTargetAlbum) candidateSources.push({ list: videosRef.current, isCurrent: true });
    if (cachedForTarget && cachedForTarget.length > 0) candidateSources.push({ list: cachedForTarget, isCurrent: false });

    for (const src of candidateSources) {
      const pool = buildAlbumPool(src.list);
      const exactTarget = findExactTargetVideo(pool);
      if (exactTarget) {
        const albumIncludePhotos = effectiveAlbum.includePhotos !== undefined ? effectiveAlbum.includePhotos : false;
        const albumIncludeVideos = effectiveAlbum.includeVideos !== undefined ? effectiveAlbum.includeVideos : true;
        setIncludePhotos(isTargetPhoto ? true : albumIncludePhotos);
        setIncludeVideos(!isTargetPhoto ? true : albumIncludeVideos);
        setActiveAlbum(effectiveAlbum);
        activeAlbumIdRef.current = effectiveAlbum.id;
        if (!src.isCurrent) {
          setVideos(src.list);
          videosRef.current = src.list;
        }

        const minTime = pool[0]?.startTime ?? exactTarget.startTime;
        const lastV = pool[pool.length - 1];
        const maxTime = lastV ? lastV.startTime + getMediaDurationMs(lastV, pictureDuration) : exactTarget.startTime + 60000;
        const baseRange = src.isCurrent && timeRangeRef.current ? timeRangeRef.current : { start: minTime, end: maxTime };
        const nextRange =
          exactTarget.startTime < baseRange.start || exactTarget.startTime > baseRange.end
            ? { start: Math.min(baseRange.start, minTime, exactTarget.startTime), end: Math.max(baseRange.end, maxTime, exactTarget.startTime + 60000) }
            : baseRange;

        setFolderFilterContext(null);
        setTimeRange(nextRange);
        timeRangeRef.current = nextRange;
        setActivePlayingVideo(exactTarget);
        setLastViewedVideoId(exactTarget.id);
        setLastPlayedVideoName(exactTarget.name);
        setStartPaused(false);
        const { offsetSec, targetTs } = getTargetJumpTiming(exactTarget);
        setGlobalFocusTime(targetTs);
        setJumpToTime({
          timestamp: targetTs,
          videoId: exactTarget.id,
          videoName: exactTarget.name,
          offsetSec,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
        setViewMode("player");
        return;
      }
    }

    // Full album load (with effectiveAlbum ensuring photos/videos aren't skipped during scan)
    setViewMode("player");
    const opened = await handleOpenAlbum(effectiveAlbum, sample.startTime, { autoPlay: true, deferJump: true });
    if (!opened) return;

    const albumIncludePhotos = effectiveAlbum.includePhotos !== undefined ? effectiveAlbum.includePhotos : false;
    const albumIncludeVideos = effectiveAlbum.includeVideos !== undefined ? effectiveAlbum.includeVideos : true;
    setIncludePhotos(isTargetPhoto ? true : albumIncludePhotos);
    setIncludeVideos(!isTargetPhoto ? true : albumIncludeVideos);
    setActiveAlbum(effectiveAlbum);

    const pool = buildAlbumPool(videosRef.current);
    const targetVid = findBestTargetVideo(pool) || pool[0];

    if (pool.length > 0) {
      const minTime = Math.min(pool[0].startTime, targetVid?.startTime ?? sample.startTime);
      const lastV = pool[pool.length - 1];
      const maxTime = Math.max(
        lastV.startTime + getMediaDurationMs(lastV, pictureDuration),
        (targetVid?.startTime ?? sample.startTime) + 60000
      );
      const nextRange = { start: minTime, end: maxTime };
      setFolderFilterContext(null);
      setTimeRange(nextRange);
      timeRangeRef.current = nextRange;
    }

    setStartPaused(false);
    if (targetVid) {
      const { offsetSec, targetTs } = getTargetJumpTiming(targetVid);
      setActivePlayingVideo(targetVid);
      setLastViewedVideoId(targetVid.id);
      setLastPlayedVideoName(targetVid.name);
      setGlobalFocusTime(targetTs);
      setJumpToTime({
        timestamp: targetTs,
        videoId: targetVid.id,
        videoName: targetVid.name,
        offsetSec,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
    } else {
      setGlobalFocusTime(sample.startTime);
      setJumpToTime({
        timestamp: sample.startTime,
        videoName: sample.name,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
    }
    setViewMode("player");
  }, [isMobileView, pictureDuration, handleOpenAlbum]);

  const handlePlayAlbum = async (album: Album, startVideo?: VideoFile) => {
    if (refuseWhileLocked()) return;
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);
    if (startVideo) {
      await handlePlayAlbumAtSample(album, {
        id: startVideo.id,
        name: startVideo.name,
        startTime: startVideo.startTime,
        duration: startVideo.duration || 0,
        size: startVideo.size || 0,
        isPhoto: !startVideo.isYouTube && isPhoto(startVideo.file as unknown as File),
        relativePath: startVideo.relativePath || startVideo.file?.webkitRelativePath,
        absolutePath: startVideo.absolutePath || (startVideo.file as any)?.absolutePath,
        youtubeVideoId: startVideo.youtubeVideoId,
        youtubeChannel: startVideo.youtubeChannel,
      });
      return;
    }
    if (isYouTubeAlbum(album)) {
      const opened = await handleOpenAlbum(album, null, { autoPlay: true });
      if (!opened) return;
      setForceContinuousPlay(true);
      setStartFullscreen(true);
      setStartPaused(false);
      setViewMode("player");
      return;
    }
    if (activeAlbumIdRef.current !== album.id || videosRef.current.length === 0) {
      const opened = await handleOpenAlbum(album, undefined, { autoPlay: true, deferJump: true });
      if (!opened) return;
    } else {
      saveActiveAlbumStateNow();
    }
    setActiveAlbum(album);
    activeAlbumIdRef.current = album.id;
    const albumIncludePhotos =
      album.includePhotos !== undefined ? album.includePhotos : false;
    const albumIncludeVideos =
      album.includeVideos !== undefined ? album.includeVideos : true;
    setIncludePhotos(albumIncludePhotos);
    setIncludeVideos(albumIncludeVideos);
    
    let albumVids: VideoFile[] = [];

    if (isMobileView) {
      const mobileFiles = await getMobileFiles(album.id);
      if (mobileFiles.length > 0) {
        const newVideoData = await scanFiles(
          mobileFiles,
          () => {},
          albumIncludePhotos,
          album.name,
          pictureDuration,
          albumIncludeVideos
        );
        // append or replace videos
        const existingMap = new Map<string, VideoFile>();
        videosRef.current.forEach((v) => existingMap.set(v.id, v));
        newVideoData.forEach((v) => {
          (v as any).albumId = album.id;
          existingMap.set(v.id, v);
        });
        const merged = Array.from(existingMap.values());
        setVideos(merged);
        videosRef.current = merged;
        albumVids = newVideoData;
      }
    } else {
      // Retrieve files linked to this album's folder and single-file entries
      albumVids = videosRef.current.filter((v) => {
        const isPic = v.file.name.match(/\.(jpg|jpeg|png|heic|gif)$/i);
        if (isPic && !albumIncludePhotos) return false;
        if (!isPic && !albumIncludeVideos) return false;

        return album.directories.some((dir) => doesMediaMatchAlbumEntry(v, dir));
      });
    }

    if (albumVids.length === 0) {
      console.warn(
        "No scanned files match this Album's directories rules yet. Link the correct folder!",
      );
      return;
    }

    const sorted = [...albumVids].sort((a, b) => a.startTime - b.startTime);
    const minTime = sorted[0].startTime;
    const maxTime =
      sorted[sorted.length - 1].startTime +
      getMediaDurationMs(sorted[sorted.length - 1]);

    let targetStart = minTime;
    let targetEnd = maxTime;

    setFolderFilterContext(null);
    const newTimeRange = { start: targetStart, end: targetEnd };
    setTimeRange(newTimeRange);
    timeRangeRef.current = newTimeRange;
    setStartPaused(false);

    if (resumeCinemaPlay(album.id, sorted)) {
      setForceContinuousPlay(false);
    } else {
      setCinemaPlay(null);
      if (!applyAlbumResumeTarget(album.id, sorted, true, album)) {
        setJumpToTime({
          timestamp: minTime,
          videoId: sorted[0].id,
          videoName: sorted[0].name,
          offsetSec: 0,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
      }
      setForceContinuousPlay(true);
      setStartFullscreen(true);
      setViewMode("player");
    }

    refinerRef.current.isCancelled = true;
    startBackgroundRefiner(videosRef.current);
  };

  const handleOpenAlbumInFolders = async (album: Album) => {
    if (refuseWhileLocked()) return;
    if (isMobileView || isYouTubeAlbum(album)) {
      await handleOpenAlbum(album);
      return;
    }
    const open = activeAlbumRef.current;
    const contents = (a: Album) => JSON.stringify([[...(a.directories || [])].sort(), a.includePhotos, a.includeVideos, a.stitch]);
    const isOpen = open?.id === album.id && videosRef.current.length > 0 && contents(open) === contents(album);
    // Nothing to load, so the player can carry on.
    if (isOpen) showFolders();
    else await handleOpenAlbum(album, undefined, { view: "list" });
  };

  // Add a folder OR individual photo/video path cleanly into a target album
  const handleAddPathToAlbum = useCallback((albumId: string, targetPath: string) => {
    const cleanPath = formatWindowsPath(targetPath.trim());
    if (!cleanPath) return;
    const normTarget = normalizeMediaPathForMatch(cleanPath);

    setAlbums((prev) =>
      prev.map((alb) => {
        if (alb.id !== albumId) return alb;
        const already = (alb.directories || []).some(
          (d) => normalizeMediaPathForMatch(d) === normTarget,
        );
        if (already) return alb;
        const nextDirs = [...(alb.directories || []), cleanPath];
        return { ...alb, directories: nextDirs };
      }),
    );

    if (activeAlbumIdRef.current === albumId) {
      setActiveAlbum((prev) => {
        if (!prev || prev.id !== albumId) return prev;
        const already = (prev.directories || []).some(
          (d) => normalizeMediaPathForMatch(d) === normTarget,
        );
        if (already) return prev;
        return { ...prev, directories: [...prev.directories, cleanPath] };
      });
    }
  }, []);

  // Immediately play a single YouTube video inside the native StitchDVR player
  const handlePlayYouTubeNow = useCallback(async (ytVideo: VideoFile) => {
    if (refuseWhileLocked()) return;
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);
    try {
      if (activeAlbumIdRef.current || videosRef.current.length > 0) {
        await handleUnloadCurrentAlbum();
      }
      const vidId = ytVideo.youtubeVideoId;
      let playableYt = ytVideo;
      if (vidId) {
        const cachedMap = await checkCachedYouTubeVideos([vidId]);
        const cachedInfo = cachedMap[vidId];
        if (cachedInfo?.cached && cachedInfo.localPath) {
          const anyF = playableYt.file as any;
          anyF.__tauriPath = cachedInfo.localPath;
          anyF.absolutePath = cachedInfo.localPath;
          playableYt = {
            ...playableYt,
            absolutePath: cachedInfo.localPath,
            youtubeCachedPath: cachedInfo.localPath,
            youtubeCachedResolution: cachedInfo.resolutionLabel || undefined,
          };
        }
      }

      const durMs = getMediaDurationMs(playableYt, pictureDuration);
      setIncludePhotos(false);
      setIncludeVideos(true);
      setActiveAlbum(null);
      activeAlbumIdRef.current = null;
      setFolderFilterContext(null);
      setVideos([playableYt]);
      videosRef.current = [playableYt];
      setLiveScannedMedia([playableYt]);
      const nextRange = { start: playableYt.startTime, end: playableYt.startTime + durMs };
      setTimeRange(nextRange);
      timeRangeRef.current = nextRange;
      setForceContinuousPlay(false);
      setStartPaused(false);
      setJumpToTime({
        timestamp: playableYt.startTime,
        videoId: playableYt.id,
        videoName: playableYt.name,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
      setViewMode("player");
    } catch (err: any) {
      showAppToast(err?.message || "Failed to launch YouTube video.", "error");
    }
  }, [pictureDuration]);

  // Immediately play a single clicked photo or video from the left Drive Explorer
  const handlePlaySingleMedia = useCallback(async (media: SelectedExplorerMedia) => {
    if (refuseWhileLocked()) return;
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);

    try {
      if (activeAlbumIdRef.current || videosRef.current.length > 0) {
        await handleUnloadCurrentAlbum();
      }

      let fileObj: File;
      if (isTauriDesktop()) {
        fileObj = createNativeFileProxy({
          path: media.path,
          relativePath: media.path,
          name: media.name,
          size: media.size,
          modifiedMs: media.modifiedMs,
        });
      } else if (media.browserFileHandle) {
        fileObj = await media.browserFileHandle.getFile();
        (fileObj as any).absolutePath = media.path;
      } else {
        const cleanPath = normalizeContextPathForDisplay(media.path);
        const lastSlash = Math.max(cleanPath.lastIndexOf("/"), cleanPath.lastIndexOf("\\"));
        const parentDir = lastSlash > 0 ? cleanPath.slice(0, lastSlash) : "";
        const fileName = lastSlash >= 0 ? cleanPath.slice(lastSlash + 1) : media.name;
        if (!parentDir || !fileName) {
          showAppToast({
            variant: "warning",
            title: "File Unavailable",
            message: `Authorize the folder containing "${media.name}" to play it in browser mode.`,
          });
          return;
        }
        const dirHandle = await resolveAbsoluteFolderHandle(parentDir, { promptIfNeeded: true });
        if (!dirHandle) return;
        const fHandle = await dirHandle.getFileHandle(fileName);
        fileObj = await fHandle.getFile();
        (fileObj as any).absolutePath = cleanPath;
      }

      if (media.mediaType === "photo") {
        setIncludePhotos(true);
      } else {
        setIncludeVideos(true);
      }

      const scanned = await scanFiles(
        [fileObj],
        () => {},
        true,
        "Quick Play",
        pictureDuration,
        true,
        undefined,
        false,
      );

      if (scanned.length === 0) return;

      const item = scanned[0];
      const durMs = getMediaDurationMs(item, pictureDuration);
      setActiveAlbum(null);
      activeAlbumIdRef.current = null;
      setFolderFilterContext(null);
      setVideos(scanned);
      videosRef.current = scanned;
      setLiveScannedMedia(scanned);
      const nextRange = { start: item.startTime, end: item.startTime + durMs };
      setTimeRange(nextRange);
      timeRangeRef.current = nextRange;
      setForceContinuousPlay(false);
      setStartPaused(false);
      setJumpToTime({
        timestamp: item.startTime,
        videoId: item.id,
        videoName: item.name,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
      setViewMode("player");
    } catch (err: any) {
      logTerminal(`[ERROR] Single media playback failed: ${err?.message || String(err)}`);
      showAppToast({
        variant: "error",
        title: "Playback Error",
        message: err?.message || `Unable to play "${media.name}".`,
      });
    }
  }, [pictureDuration]);

  // Play a Watch History entry: jumps directly if already loaded, or loads ONLY that single clip if album is unloaded
  const handlePlayHistoryItem = useCallback(async (item: WatchHistoryItem) => {
    if (refuseWhileLocked()) return;
    resetBackgroundProcessingPaused();
    setIsBackgroundPaused(false);

    const isMatchingLoadedVideo = (v: VideoFile) =>
      !(v as any).flagId &&
      (v.id === item.videoId ||
        (item.absolutePath &&
          v.absolutePath &&
          v.absolutePath.toLowerCase() === item.absolutePath.toLowerCase()) ||
        (v.name === item.videoName &&
          (!item.fileSize || v.size === item.fileSize) &&
          (!item.videoStartTimeMs || Math.abs(v.startTime - item.videoStartTimeMs) < 5000)));

    // 1. Fast path: already present in the active player list
    const alreadyLoaded = videosRef.current.find(isMatchingLoadedVideo);
    if (alreadyLoaded) {
      const durMs = getMediaDurationMs(alreadyLoaded, pictureDuration);
      const targetTs =
        item.timestamp >= alreadyLoaded.startTime &&
        item.timestamp <= alreadyLoaded.startTime + durMs
          ? item.timestamp
          : alreadyLoaded.startTime;
      const offsetSec = Math.max(0, (targetTs - alreadyLoaded.startTime) / 1000);
      const curRange = timeRangeRef.current;
      if (!curRange || targetTs < curRange.start || targetTs > curRange.end) {
        setTimeRange({
          start: getStartOfDay(alreadyLoaded.startTime),
          end: getEndOfDay(alreadyLoaded.startTime + durMs),
        });
        timeRangeRef.current = {
          start: getStartOfDay(alreadyLoaded.startTime),
          end: getEndOfDay(alreadyLoaded.startTime + durMs),
        };
      }
      setFolderFilterContext(null);
      setActivePlayingVideo(alreadyLoaded);
      setLastViewedVideoId(alreadyLoaded.id);
      setLastPlayedVideoName(alreadyLoaded.name);
      setGlobalFocusTime(targetTs);
      setStartPaused(false);
      setJumpToTime({
        timestamp: targetTs,
        videoId: alreadyLoaded.id,
        videoName: alreadyLoaded.name,
        offsetSec,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
      setViewMode("player");
      return;
    }

    const playSingleLoadedVideo = (loadedVid: VideoFile) => {
      refinerRef.current.isCancelled = true;
      refinerRef.current.runId += 1;
      setActiveFlagPlayback(null);
      setRealtimeFlagState(null);
      previousViewStateRef.current = null;

      if (loadedVid.rotation === undefined && item.rotation !== undefined) {
        loadedVid.rotation = item.rotation;
      }
      if (isPhoto(loadedVid.file)) {
        setIncludePhotos(true);
      } else {
        setIncludeVideos(true);
      }

      const durMs = getMediaDurationMs(loadedVid, pictureDuration);
      let offsetSec = 0;
      if (typeof item.videoStartTimeMs === "number") {
        offsetSec = Math.max(0, (item.timestamp - item.videoStartTimeMs) / 1000);
      } else if (
        item.timestamp >= loadedVid.startTime &&
        item.timestamp <= loadedVid.startTime + durMs
      ) {
        offsetSec = Math.max(0, (item.timestamp - loadedVid.startTime) / 1000);
      }
      const maxOffsetSec = Math.max(0, durMs / 1000 - 0.1);
      if (offsetSec > maxOffsetSec) {
        offsetSec = 0;
      }
      const targetTs = loadedVid.startTime + offsetSec * 1000;

      setActiveAlbum(null);
      activeAlbumIdRef.current = null;
      setFolderFilterContext(null);
      setVideos([loadedVid]);
      videosRef.current = [loadedVid];
      setLiveScannedMedia([loadedVid]);
      const nextRange = {
        start: loadedVid.startTime,
        end: loadedVid.startTime + durMs,
      };
      setTimeRange(nextRange);
      timeRangeRef.current = nextRange;
      setActivePlayingVideo(loadedVid);
      setLastViewedVideoId(loadedVid.id);
      setLastPlayedVideoName(loadedVid.name);
      setGlobalFocusTime(targetTs);
      setForceContinuousPlay(false);
      setStartPaused(false);
      setJumpToTime({
        timestamp: targetTs,
        videoId: loadedVid.id,
        videoName: loadedVid.name,
        offsetSec,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
      setViewMode("player");
    };

    try {
      const matchedAlbum = resolveHistoryItemAlbum(item, albums);

      // 2. Check cached albums in memory first without scanning disk
      const cachedPools: VideoFile[][] = [];
      if (matchedAlbum && albumVideosCacheRef.current[matchedAlbum.id]) {
        cachedPools.push(albumVideosCacheRef.current[matchedAlbum.id]);
      }
      Object.values(albumVideosCacheRef.current).forEach((list) => {
        if (Array.isArray(list) && list.length > 0 && !cachedPools.includes(list)) {
          cachedPools.push(list);
        }
      });
      for (const pool of cachedPools) {
        const found = pool.find(isMatchingLoadedVideo);
        if (found) {
          playSingleLoadedVideo(found);
          return;
        }
      }

      // 3. Direct single-file lookup on disk / FileSystemHandle (without loading the full album)
      let targetFileObj: File | null = null;

      if (isTauriDesktop()) {
        // 3a. Exact file path check via Tauri native IPC
        if (item.absolutePath) {
          try {
            const directEntries = await scanNativePaths([item.absolutePath], true, true, false);
            if (directEntries.length > 0) {
              targetFileObj = createNativeFileProxy(directEntries[0]);
            }
          } catch {}
        }

        // 3b. Narrowed folder lookup if exact path missing or moved
        if (!targetFileObj) {
          const targetLower = item.videoName.toLowerCase();
          const candidateDirs: string[] = [];
          const cleanFolder = (item.folderPath || "").replace(/\//g, "\\").trim();
          if (/^[A-Za-z]:/.test(cleanFolder) || cleanFolder.startsWith("/")) {
            candidateDirs.push(cleanFolder);
          }
          if (matchedAlbum) {
            for (const dir of matchedAlbum.directories || []) {
              const normDir = dir.trim();
              if (!normDir) continue;
              if (cleanFolder && !/^[A-Za-z]:/.test(cleanFolder)) {
                const folderParts = cleanFolder.split(/[\\/]+/).filter(Boolean);
                const dirBase = normDir.split(/[\\/]+/).filter(Boolean).pop()?.toLowerCase();
                const relSuffix =
                  dirBase && folderParts[0]?.toLowerCase() === dirBase
                    ? folderParts.slice(1).join("\\")
                    : folderParts.join("\\");
                if (relSuffix) {
                  candidateDirs.push(`${normDir.replace(/[\\/]+$/, "")}\\${relSuffix}`);
                }
              }
              candidateDirs.push(normDir);
            }
          }

          for (const dir of Array.from(new Set(candidateDirs))) {
            try {
              const entries = await scanNativePaths([dir], true, true, false);
              const hit =
                entries.find(
                  (e) =>
                    e.name.toLowerCase() === targetLower &&
                    (!item.fileSize || e.size === item.fileSize)
                ) || entries.find((e) => e.name.toLowerCase() === targetLower);
              if (hit) {
                targetFileObj = createNativeFileProxy(hit);
                break;
              }
            } catch {}
          }

          if (!targetFileObj && matchedAlbum && (matchedAlbum.directories || []).length > 0) {
            try {
              const entries = await scanNativePaths(matchedAlbum.directories, true, true, true);
              const hit =
                entries.find(
                  (e) =>
                    e.name.toLowerCase() === targetLower &&
                    (!item.fileSize || e.size === item.fileSize)
                ) || entries.find((e) => e.name.toLowerCase() === targetLower);
              if (hit) {
                targetFileObj = createNativeFileProxy(hit);
              }
            } catch {}
          }
        }
      } else {
        // Browser Web build: resolve single File from Mobile IndexedDB or FileSystemDirectoryHandle
        if (isMobileView && matchedAlbum) {
          try {
            const mobileFiles = await getMobileFiles(matchedAlbum.id);
            const targetLower = item.videoName.toLowerCase();
            targetFileObj =
              mobileFiles.find(
                (f) =>
                  f.name.toLowerCase() === targetLower &&
                  (!item.fileSize || f.size === item.fileSize)
              ) ||
              mobileFiles.find((f) => f.name.toLowerCase() === targetLower) ||
              null;
          } catch {}
        }

        if (!targetFileObj) {
          const findFileInHandle = async (
            rootHandle: FileSystemDirectoryHandle,
            fileName: string,
            relHintParts: string[] = []
          ): Promise<File | null> => {
            const targetLower = fileName.toLowerCase();
            // Direct check in root
            try {
              const fh = await rootHandle.getFileHandle(fileName, { create: false });
              const f = await fh.getFile();
              if (!item.fileSize || f.size === item.fileSize) return f;
            } catch {}

            // Follow relative hint segments if present
            if (relHintParts.length > 0) {
              let cur: FileSystemDirectoryHandle | null = rootHandle;
              for (const seg of relHintParts) {
                if (!cur || !seg) continue;
                try {
                  cur = await cur.getDirectoryHandle(seg, { create: false });
                } catch {
                  cur = null;
                  break;
                }
              }
              if (cur) {
                try {
                  const fh = await cur.getFileHandle(fileName, { create: false });
                  return await fh.getFile();
                } catch {}
              }
            }

            // Shallow BFS looking ONLY for the single filename without indexing media
            const queue: { h: FileSystemDirectoryHandle; depth: number }[] = [{ h: rootHandle, depth: 0 }];
            while (queue.length > 0) {
              const { h, depth } = queue.shift()!;
              try {
                for await (const [, entry] of (h as any).entries()) {
                  if (entry.kind === "file" && entry.name.toLowerCase() === targetLower) {
                    const f = await entry.getFile();
                    if (!item.fileSize || f.size === item.fileSize) return f;
                  } else if (entry.kind === "directory" && depth < 4) {
                    queue.push({ h: entry, depth: depth + 1 });
                  }
                }
              } catch {}
            }
            return null;
          };

          const relSegments = (item.relativePath || item.folderPath || "")
            .replace(/\\/g, "/")
            .split("/")
            .filter(Boolean);
          const relDirParts =
            relSegments.length > 0 &&
            relSegments[relSegments.length - 1].toLowerCase() === item.videoName.toLowerCase()
              ? relSegments.slice(0, -1)
              : relSegments;

          const dirCandidates: string[] = [];
          if (item.absolutePath) {
            const parentAbs = item.absolutePath.replace(/[\\/][^\\/]+$/, "");
            if (parentAbs) dirCandidates.push(parentAbs);
          }
          if (item.folderPath) {
            dirCandidates.push(item.folderPath);
          }
          if (matchedAlbum) {
            dirCandidates.push(...(matchedAlbum.directories || []));
          }

          for (const dir of Array.from(new Set(dirCandidates))) {
            let handle: FileSystemDirectoryHandle | null = null;
            if (/^[A-Za-z]:/.test(dir.trim())) {
              try {
                handle = await resolveAbsoluteFolderHandle(dir, {
                  promptIfNeeded: true,
                  timeoutMs: 4000,
                });
              } catch {}
            } else {
              handle = await findDirectoryHandle(dir);
            }
            if (!handle) continue;
            const perm = await queryHandlePermissionSafe(handle, 1000);
            if (perm !== "granted") {
              try {
                if ((await (handle as any).requestPermission({ mode: "read" })) !== "granted") {
                  continue;
                }
              } catch {
                continue;
              }
            }
            const found = await findFileInHandle(handle, item.videoName, relDirParts);
            if (found) {
              if (item.absolutePath) {
                (found as any).absolutePath = item.absolutePath;
              }
              targetFileObj = found;
              break;
            }
          }
        }
      }

      if (!targetFileObj) {
        safeAlert(
          matchedAlbum
            ? `Could not access "${item.videoName}" directly. Try clicking "Open in Album" or re-authorizing its drive.`
            : `Could not locate "${item.videoName}" on disk or authorized drives.`
        );
        return;
      }

      const scanned = await scanFiles(
        [targetFileObj],
        () => {},
        true,
        item.albumName || matchedAlbum?.name || "History",
        pictureDuration,
        true,
        undefined,
        false
      );
      if (scanned.length === 0) {
        safeAlert(`Could not load "${item.videoName}".`);
        return;
      }
      playSingleLoadedVideo(scanned[0]);
    } catch (err: any) {
      logTerminal(`[ERROR] History playback failed: ${err?.message || String(err)}`);
    }
  }, [albums, isMobileView, pictureDuration]);

  // "Open in Album" from History: mirrors Flag's "Open in Album" resolution & deferred jump,
  // opening the exact parent album and jumping right to the recorded video timestamp to keep playing freely.
  const handleOpenHistoryInAlbum = useCallback(async (item: WatchHistoryItem) => {
    if (refuseWhileLocked()) return;
    const targetAlbum = resolveHistoryItemAlbum(item, albums);
    if (!targetAlbum) {
      safeAlert(
        `No saved album matched "${item.videoName}". Add its folder to an album in the Albums tab first.`
      );
      return;
    }

    // Clear isolated flag state before jumping into full album context (no 3s/range limit)
    setActiveFlagPlayback(null);
    setRealtimeFlagState(null);
    previousViewStateRef.current = null;
    setForceContinuousPlay(false);

    const findBestVideoInPool = (pool: VideoFile[]): VideoFile | undefined => {
      if (pool.length === 0) return undefined;
      // 1. Exact ID match
      const byId = pool.find((v) => v.id === item.videoId);
      if (byId) return byId;
      // 2. Exact absolute path match
      if (item.absolutePath) {
        const targetAbs = item.absolutePath.toLowerCase();
        const byAbs = pool.find((v) => {
          const vAbs = (v.absolutePath || (v.file as any)?.absolutePath || "").toLowerCase();
          return Boolean(vAbs && vAbs === targetAbs);
        });
        if (byAbs) return byAbs;
      }
      // 3. Exact relative path match
      if (item.relativePath) {
        const targetRel = item.relativePath.replace(/\\/g, "/").toLowerCase();
        const byRel = pool.find((v) => {
          const vRel = (v.relativePath || v.file?.webkitRelativePath || "").replace(/\\/g, "/").toLowerCase();
          return Boolean(vRel && vRel === targetRel);
        });
        if (byRel) return byRel;
      }
      // 4. Same filename + file size + timestamp containment (or close startTime)
      const byNameAndMeta = pool.find((v) => {
        if (v.name !== item.videoName) return false;
        if (item.fileSize && v.size && v.size !== item.fileSize) return false;
        const durMs = getMediaDurationMs(v, pictureDuration);
        const containsTs = item.timestamp >= v.startTime - 2000 && item.timestamp <= v.startTime + durMs + 2000;
        const closeStart = typeof item.videoStartTimeMs === "number" && Math.abs(v.startTime - item.videoStartTimeMs) < 5000;
        return containsTs || closeStart;
      });
      if (byNameAndMeta) return byNameAndMeta;
      // 5. Timestamp containment across any file in the pool
      const byTs = pool.find((v) => {
        const durMs = getMediaDurationMs(v, pictureDuration);
        return item.timestamp >= v.startTime && item.timestamp < v.startTime + Math.max(durMs, 1000);
      });
      if (byTs && byTs.name === item.videoName) return byTs;
      // 6. Same filename + matching file size
      if (item.fileSize) {
        const byNameSize = pool.find((v) => v.name === item.videoName && v.size === item.fileSize);
        if (byNameSize) return byNameSize;
      }
      // 7. Same filename (closest startTime if multiple share name)
      const sameName = pool.filter((v) => v.name === item.videoName);
      if (sameName.length > 0) {
        const refTs = typeof item.videoStartTimeMs === "number" ? item.videoStartTimeMs : item.timestamp;
        return sameName.sort((a, b) => Math.abs(a.startTime - refTs) - Math.abs(b.startTime - refTs))[0];
      }
      // 8. Final timestamp containment fallback
      return byTs || pool.find((v) => Math.abs(v.startTime - item.timestamp) < 15000);
    };

    const computeJumpTarget = (targetVid: VideoFile) => {
      const durMs = getMediaDurationMs(targetVid, pictureDuration);
      const maxOffsetSec = Math.max(0, Math.max(targetVid.duration || 0, durMs / 1000) - 0.05);
      let offsetSec = 0;
      if (item.timestamp >= targetVid.startTime && item.timestamp <= targetVid.startTime + durMs) {
        offsetSec = Math.max(0, Math.min(maxOffsetSec, (item.timestamp - targetVid.startTime) / 1000));
      } else if (typeof item.videoStartTimeMs === "number") {
        const rawOffset = (item.timestamp - item.videoStartTimeMs) / 1000;
        offsetSec = rawOffset >= 0 && rawOffset <= maxOffsetSec ? rawOffset : 0;
      }
      const targetTs = targetVid.startTime + offsetSec * 1000;
      return { targetTs, offsetSec };
    };

    const buildAlbumPool = (sourceList: VideoFile[]) => {
      const albumIncludePhotos = targetAlbum.includePhotos !== undefined ? targetAlbum.includePhotos : false;
      const albumIncludeVideos = targetAlbum.includeVideos !== undefined ? targetAlbum.includeVideos : true;
      const matchingVids = sourceList
        .filter((v) => {
          if ((v as any)?.flagId) return false;
          const isPic = isPhoto(v.file);
          if (isPic && !albumIncludePhotos && !item.isPhoto) return false;
          if (!isPic && !albumIncludeVideos && item.isPhoto) return false;
          return isMobileView
            ? (v as any).albumId === targetAlbum.id
            : targetAlbum.directories.some((dir) => doesMediaMatchAlbumEntry(v, dir));
        })
        .sort((a, b) => a.startTime - b.startTime);
      return matchingVids.length > 0
        ? matchingVids
        : sourceList.filter((v) => !(v as any)?.flagId).sort((a, b) => a.startTime - b.startTime);
    };

    // Fast path: mirror Flag's cache/open-album fast restore when the exact target video is already available
    const isCurrentlyStitched = Boolean((videosRef.current[0] as any)?.flagId);
    const cachedForTarget = albumVideosCacheRef.current[targetAlbum.id];
    const hasOpenTargetAlbum =
      !isCurrentlyStitched &&
      activeAlbum?.id === targetAlbum.id &&
      videosRef.current.length > 0;
    const canFastRestoreFromCache =
      !hasOpenTargetAlbum &&
      Boolean(cachedForTarget && cachedForTarget.length > 0) &&
      (targetAlbum.includePhotos === true || item.isPhoto
        ? cachedForTarget!.some((v) => isPhoto(v.file))
        : true);

    if (hasOpenTargetAlbum || canFastRestoreFromCache) {
      const sourceList = hasOpenTargetAlbum ? videosRef.current : cachedForTarget!;
      const pool = buildAlbumPool(sourceList);
      const targetVid = findBestVideoInPool(pool);

      if (targetVid) {
        const albumIncludePhotos = targetAlbum.includePhotos !== undefined ? targetAlbum.includePhotos : false;
        const albumIncludeVideos = targetAlbum.includeVideos !== undefined ? targetAlbum.includeVideos : true;
        setIncludePhotos(item.isPhoto ? true : albumIncludePhotos);
        setIncludeVideos(!item.isPhoto ? true : albumIncludeVideos);
        setActiveAlbum(targetAlbum);
        activeAlbumIdRef.current = targetAlbum.id;
        if (!hasOpenTargetAlbum) {
          setVideos(sourceList);
          videosRef.current = sourceList;
        }

        const { targetTs, offsetSec } = computeJumpTarget(targetVid);
        const minTime = pool[0]?.startTime ?? targetTs;
        const lastV = pool[pool.length - 1];
        const maxTime = lastV ? lastV.startTime + getMediaDurationMs(lastV, pictureDuration) : targetTs + 60000;
        const baseRange = hasOpenTargetAlbum && timeRangeRef.current ? timeRangeRef.current : { start: minTime, end: maxTime };
        const nextRange =
          targetTs < baseRange.start || targetTs > baseRange.end
            ? { start: Math.min(baseRange.start, minTime, targetTs), end: Math.max(baseRange.end, maxTime, targetTs + 60000) }
            : baseRange;

        setFolderFilterContext(null);
        setTimeRange(nextRange);
        timeRangeRef.current = nextRange;
        setActivePlayingVideo(targetVid);
        setLastViewedVideoId(targetVid.id);
        setLastPlayedVideoName(targetVid.name);
        setStartPaused(false);
        setGlobalFocusTime(targetTs);
        setJumpToTime({
          timestamp: targetTs,
          videoId: targetVid.id,
          videoName: targetVid.name,
          offsetSec,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
        setViewMode("player");
        return;
      }
    }

    // Full album load: wait until album scanning & timeline construction complete 100% before jumping!
    setViewMode("player");
    const opened = await handleOpenAlbum(targetAlbum, item.timestamp, { autoPlay: true, deferJump: true });
    if (opened) {
      const albumIncludePhotos = targetAlbum.includePhotos !== undefined ? targetAlbum.includePhotos : false;
      const albumIncludeVideos = targetAlbum.includeVideos !== undefined ? targetAlbum.includeVideos : true;
      if (item.isPhoto && !albumIncludePhotos) {
        setIncludePhotos(true);
      } else if (!item.isPhoto && !albumIncludeVideos) {
        setIncludeVideos(true);
      }

      const pool = buildAlbumPool(videosRef.current);
      const targetVid = findBestVideoInPool(pool) || pool[0];

      if (pool.length > 0) {
        const minTime = Math.min(pool[0].startTime, item.timestamp);
        const lastV = pool[pool.length - 1];
        const maxTime = Math.max(
          lastV.startTime + getMediaDurationMs(lastV, pictureDuration),
          item.timestamp + 60000
        );
        const nextRange = { start: minTime, end: maxTime };
        setFolderFilterContext(null);
        setTimeRange(nextRange);
        timeRangeRef.current = nextRange;
      }

      setStartPaused(false);
      if (targetVid) {
        const { targetTs, offsetSec } = computeJumpTarget(targetVid);
        setActivePlayingVideo(targetVid);
        setLastViewedVideoId(targetVid.id);
        setLastPlayedVideoName(targetVid.name);
        setGlobalFocusTime(targetTs);
        setJumpToTime({
          timestamp: targetTs,
          videoId: targetVid.id,
          videoName: targetVid.name,
          offsetSec,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
      } else {
        setGlobalFocusTime(item.timestamp);
        setJumpToTime({
          timestamp: item.timestamp,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
      }
      setViewMode("player");
    }
  }, [albums, activeAlbum, isMobileView, pictureDuration, handleOpenAlbum]);

  const handleEnsureAlbumLoadedForRemix = useCallback(async (album: Album): Promise<VideoFile[]> => {
    if (activeAlbumIdRef.current === album.id && videosRef.current.length > 0) {
      return videosRef.current;
    }
    const ramCached = albumVideosCacheRef.current[album.id];
    if (ramCached && ramCached.length > 0) {
      return ramCached;
    }
    if (isTauriDesktop()) {
      try {
        const persisted = await loadAlbumMediaCache(album.id);
        if (persisted && persisted.entries.length > 0) {
          const rehydrated = rehydrateCachedVideos(persisted.entries);
          if (rehydrated.length > 0) {
            albumVideosCacheRef.current[album.id] = rehydrated;
            cacheAlbumLru(album.id, rehydrated);
            return rehydrated;
          }
        }
      } catch {}

      if (!isYouTubeAlbum(album) && album.directories && album.directories.length > 0) {
        try {
          const nativeEntries = await scanNativePaths(
            album.directories,
            true,
            true,
            album.includeSubfolders !== false,
          );
          const rawFiles = nativeEntries.map(createNativeFileProxy);
          const indexed = await scanFiles(
            rawFiles,
            () => {},
            true,
            album.name,
            pictureDuration,
            true,
            undefined,
            false,
          );
          if (indexed.length > 0) {
            indexed.sort(fastCompareVideos);
            albumVideosCacheRef.current[album.id] = indexed;
            cacheAlbumLru(album.id, indexed);
            return indexed;
          }
        } catch {}
      }
    } else if (!isYouTubeAlbum(album)) {
      try {
        const mobileFiles = await getMobileFiles(album.id);
        if (mobileFiles.length > 0) {
          const scanned = await scanFiles(
            mobileFiles,
            () => {},
            true,
            album.name,
            pictureDuration,
            true,
            undefined,
            false,
          );
          if (scanned.length > 0) {
            scanned.sort(fastCompareVideos);
            albumVideosCacheRef.current[album.id] = scanned;
            return scanned;
          }
        }
      } catch {}
    }
    return [];
  }, [pictureDuration]);

  // Automatically create separate albums for each subdirectory in memory
  const performAlbumsSplit = (
    albumId: string,
    albumName: string,
    directoryList: string[],
    scannedVideoData: VideoFile[],
  ) => {
    // Merge existing videos and newly scanned videos to ensure we have everything
    const existingMap = new Map<string, VideoFile>();
    videos.forEach((v) => {
      existingMap.set(`${v.name}_${v.size}`, v);
    });
    scannedVideoData.forEach((v) => {
      existingMap.set(`${v.name}_${v.size}`, v);
    });
    const allUniqueVideos = Array.from(existingMap.values());

    const subdirsMap = new Map<
      string,
      { albumName: string; directoryRule: string }
    >();

    directoryList.forEach((dir) => {
      const normDir = dir.replace(/\\/g, "/").toLowerCase().trim();
      if (!normDir) return;

      allUniqueVideos.forEach((v) => {
        const absPath = (v.absolutePath || "").replace(/\\/g, "/");
        const relPath = (
          v.relativePath ||
          v.file.webkitRelativePath ||
          ""
        ).replace(/\\/g, "/");

        let matchedPath = "";
        const lowerAbs = absPath.toLowerCase();
        const lowerRel = relPath.toLowerCase();

        if (lowerAbs && lowerAbs.includes(normDir)) {
          matchedPath = absPath;
        } else if (lowerRel && lowerRel.includes(normDir)) {
          matchedPath = relPath;
        } else {
          // Check for cross-alignment: e.g. dir absolute like C:/Videos/Camera1, but relPath is Camera1/sub/file.mp4
          const dirParts = normDir.split("/").filter(Boolean);
          if (dirParts.length > 0) {
            const lastDirPart = dirParts[dirParts.length - 1];
            if (lowerRel.startsWith(lastDirPart + "/")) {
              const suffix = relPath.substring(lastDirPart.length); // includes leading slash
              matchedPath = dir.replace(/\\/g, "/") + suffix;
            } else {
              // Check if lastDirPart is exactly the first segment of relPath
              const relParts = relPath.split("/").filter(Boolean);
              if (
                relParts.length > 0 &&
                lastDirPart === relParts[0].toLowerCase()
              ) {
                matchedPath =
                  dir.replace(/\\/g, "/") + "/" + relParts.slice(1).join("/");
              }
            }
          }
        }

        if (matchedPath) {
          const lowerPath = matchedPath.toLowerCase();
          const index = lowerPath.indexOf(normDir);

          if (index !== -1) {
            const rem = matchedPath.substring(index + normDir.length);
            const parts = rem.split("/").filter(Boolean);

            if (parts.length >= 2) {
              const subfolderName = parts[0];
              const separator = dir.includes("\\") ? "\\" : "/";
              const normalizedDir =
                dir.endsWith("/") || dir.endsWith("\\")
                  ? dir.slice(0, -1)
                  : dir;
              const newDirRule = `${normalizedDir}${separator}${subfolderName}`;

              const key = newDirRule.toLowerCase().trim();

              if (!subdirsMap.has(key)) {
                const prettySubfolder = subfolderName
                  .replace(/[-_]/g, " ")
                  .trim();
                const cleanAlbumName = `${albumName} - ${prettySubfolder}`;
                subdirsMap.set(key, {
                  albumName: cleanAlbumName,
                  directoryRule: newDirRule,
                });
              }
            }
          }
        }
      });
    });

    const newAlbumsList = Array.from(subdirsMap.values());
    if (newAlbumsList.length === 0) {
      console.warn(
        "No separate child directories (subfolders) under this album's configured directories were found in the scanned files.",
      );
      return;
    }

    const listMessage = newAlbumsList
      .map(
        (x, i) =>
          `${i + 1}. Album: "${x.albumName}"\n   Folder: ${x.directoryRule}`,
      )
      .join("\n\n");

    const confirmCreate = safeConfirm(
      `Stitch DVR Album Splitter:\n\nThe following separate subfolders were found! Would you like to create separate Albums for each?\n\n${listMessage}`,
    );

    if (confirmCreate) {
      const currentDirs = new Set(
        albums.flatMap((a) => a.directories.map((d) => d.toLowerCase().trim())),
      );

      const albumsToAdd: Album[] = [];
      newAlbumsList.forEach((item) => {
        const targetDirRule = item.directoryRule.toLowerCase().trim();
        if (!currentDirs.has(targetDirRule)) {
          albumsToAdd.push({
            id: `album_split_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            name: item.albumName,
            directories: [item.directoryRule],
            includeSubfolders: true,
          });
        }
      });

      if (albumsToAdd.length === 0) {
        console.warn(
          "All detected subfolders are already mapped to separate Albums in your list.",
        );
        return;
      }

      setAlbums((prev) => [...prev, ...albumsToAdd]);
    }
  };

  const handleSplitAlbumSubfoldersInApp = async (
    albumId: string,
    currentEditName: string,
    directoriesText: string,
  ) => {
    // 1. Immediately save the config
    const directoryList = directoriesText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const updated = albums.map((a) => {
      if (a.id === albumId) {
        return {
          ...a,
          name: currentEditName.trim() || a.name,
          directories: directoryList,
        };
      }
      return a;
    });
    setAlbums(updated);

    // 2. Begin scanning directories
    setHasClosedInitialConstruction(false);
    setIsScanningDirs(true);
    setScanStartTime(Date.now());
    setScanTimeSeriesData([]);
    setScannedBytesCount(0);
    setTotalFoldersCount(directoryList.length);
    cancelScanRef.current = false;
    setIsScanningDirsMinimized(false);
    setScannedFoldersCount(0);
    setScannedFilesCount(0);
    setScannedVideosCount(0);
    setScannedPhotosCount(0);
    setCurrentFileScanned("");
    setScanProgressPercent(0);
    setCurrentScanDir("");
    setProblemFolders([]);
    setScanningStatusText("Looking up folder handles...");

    const newFilesFound: File[] = [];
    const problems: string[] = [];

    try {
      logTerminal(
        `[SPLIT] Initializing split-scan for ${directoryList.length} subfolders.`,
      );
      for (let i = 0; i < directoryList.length; i++) {
        if (cancelScanRef.current) break;
        const dir = directoryList[i];
        setCurrentScanDir(dir);
        setScanProgressPercent(Math.round((i / directoryList.length) * 100));
        logTerminal(`[SPLIT] Probing subfolder: ${dir}...`);

        let handle: FileSystemDirectoryHandle | null = null;
        const driveMatch = dir.trim().match(/^([A-Za-z]):/);
        if (driveMatch) {
          try {
            handle = await resolveAbsoluteFolderHandle(dir);
            if (!handle) {
              logTerminal(
                `[ERROR] Split-scan failed to resolve absolute handle for: ${dir}`,
              );
              problems.push(dir);
              continue;
            }
          } catch (err: any) {
            logTerminal(
              `[ERROR] Split-scan error resolving ${dir}: ${err.message}`,
            );
            problems.push(dir);
            continue;
          }
        } else {
          handle = await findDirectoryHandle(dir);
          if (!handle) {
            logTerminal(
              `[ERROR] Split-scan folder handle not found for: ${dir}`,
            );
            problems.push(dir);
            continue;
          }
        }

        if (handle) {
          // Check permission
          try {
            if (
              (await (handle as any).queryPermission({ mode: "read" })) !==
              "granted"
            ) {
              if (
                (await (handle as any).requestPermission({ mode: "read" })) !==
                "granted"
              ) {
                logTerminal(`[ERROR] User denied read permission for: ${dir}`);
                problems.push(dir);
                continue;
              }
            }
          } catch (e: any) {
            logTerminal(
              `[ERROR] Permission check failed for ${dir}: ${e.message}`,
            );
            problems.push(dir);
            continue;
          }

          setScanningStatusText(`Scanning layout under "${dir}"...`);
          const found = await scanDirHandle(handle, (stats) => {
              setScannedFilesCount((prev) => prev + stats.count);
              setScannedVideosCount((prev) => prev + stats.videos);
              setScannedPhotosCount((prev) => prev + stats.photos);
              setCurrentFileScanned(stats.currentFileName);
            }, includePhotos, includeVideos, (subDirName) => {
              setCurrentScanDir(subDirName);
              setScanningStatusText(`Scanning layout under "${subDirName}"...`);
            }, dir, () => cancelScanRef.current);
          logTerminal(
            `[SPLIT] Found ${found.length} compatible media files in ${dir}`,
          );
          newFilesFound.push(...found);
          setScannedFoldersCount((prev) => prev + 1);
        }
      }

      setScanProgressPercent(100);

      if (problems.length > 0) {
        setProblemFolders(problems);
        setHighlightDriveAuth(true);
      }

      if (newFilesFound.length > 0) {
        logTerminal(
          `[SPLIT] Proceeding to index ${newFilesFound.length} total media files...`,
        );
        setScanningStatusText(
          `Resolving file objects (${newFilesFound.length} files total)...`,
        );
        const scannedVideoData = await scanFiles(
          newFilesFound,
          (progress) => {
            setScanningStatusText(
              `Indexing media tracks: ${progress.loaded} of ${progress.total}...`,
            );
          },
          includePhotos,
          undefined,
          pictureDuration,
          includeVideos,
        );

        let photoCount = 0;
        let videoCount = 0;
        scannedVideoData.forEach((v) => {
          if (v.file.name.match(/\.(jpg|jpeg|png|heic|gif)$/i)) photoCount++;
          else videoCount++;
        });
        logTerminal(
          `[SPLIT] Indexing complete: ${videoCount} videos, ${photoCount} photos processed.`,
        );

        appendScannedVideos(scannedVideoData);
        performAlbumsSplit(
          albumId,
          currentEditName,
          directoryList,
          scannedVideoData,
        );
      }

      setIsScanningDirs(false);
    } catch (error: any) {
      console.error("Directory scanning for split failed:", error);
      setIsScanningDirs(false);
    }
  };

  const handleAutoCreateAlbumsFromSubfolders = () => {
    if (videos.length === 0) {
      console.warn(
        "Please link/select your local photo or video folder first to scan subfolders!",
      );
      return;
    }

    const subdirs = new Set<string>();
    videos.forEach((v) => {
      const path = v.relativePath || v.file.webkitRelativePath || "";
      if (!path) return;
      const parts = path.split("/");
      if (parts.length > 2) {
        subdirs.add(parts[1]);
      }
    });

    if (subdirs.size === 0) {
      console.warn(
        "No separate child directories under the scanned root folder were found. Check your file path layouts.",
      );
      return;
    }

    const currentNames = new Set(albums.map((a) => a.name.toLowerCase()));
    const newAlbumsToAdd: Album[] = [];

    subdirs.forEach((dir) => {
      const prettyName = dir.replace(/[-_]/g, " ").trim();
      if (!currentNames.has(prettyName.toLowerCase())) {
        newAlbumsToAdd.push({
          id: `album_auto_${Date.now()}_btn_${Math.random().toString(36).substring(2, 9)}`,
          name: prettyName,
          directories: [dir],
          includeSubfolders: true,
        });
      }
    });

    if (newAlbumsToAdd.length === 0) {
      console.warn(
        "All detected child directories are already mapped to your existing Albums list!",
      );
      return;
    }

    if (
      safeConfirm(
        `Detected ${newAlbumsToAdd.length} unique subdirectories: \n${newAlbumsToAdd.map((x) => `• ${x.name}`).join("\n")}\n\nWould you like to automatically create separate Albums for each?`,
      )
    ) {
      setAlbums([...albums, ...newAlbumsToAdd]);
    }
  };

  // Removed residue function
  const handleFolderCompleteDummy = (
    importedVideos: VideoFile[],
    includedPhotos: boolean = false,
  ) => {
    setIncludePhotos(includedPhotos);
    setVideos(importedVideos);
    videosRef.current = importedVideos;
    if (importedVideos.length > 0) {
      const latest = importedVideos[importedVideos.length - 1];
      setTimeRange({
        start: getStartOfDay(latest.startTime),
        end: getEndOfDay(latest.startTime),
      });
    }
    startBackgroundRefiner(importedVideos);
  };

  const handleRetargetFolder = () => {
    if (refuseWhileLocked()) return;
    refinerRef.current.isCancelled = true;
    setVideos([]);
    videosRef.current = [];
    setHasClosedInitialConstruction(false);
    setTimeRange(null);
    setScanTimeSeriesData([]);
    setScannedBytesCount(0);
    setScannedFilesCount(0);
    setScannedVideosCount(0);
    setScannedPhotosCount(0);
    setScannedFoldersCount(0);
    setTotalFoldersCount(0);
    setScanProgressPercent(0);
    setScanStartTime(null);
  };

  const handleClearCacheInApp = () => {
    if (refuseWhileLocked("any")) return;
    clearAllBackgroundMediaQueuesAndCaches({ clearCaches: true });
    albumVideosCacheRef.current = {};
    albumLruOrderRef.current = [];

    void clearAllRebuildable()
      .catch((err) => console.warn("The caches could not be cleared:", err))
      .finally(() => window.location.reload());
  };

  const handleResetAllSettings = () => {
    if (refuseWhileLocked("any")) return;
    safeLocalStorage.removeItem("stitch_dvr_thumbnail_scale");
    safeLocalStorage.removeItem("stitch_dvr_preferred_codec");
    safeLocalStorage.removeItem("stitch_dvr_audio_device_id");
    safeLocalStorage.removeItem("stitch_dvr_hw_acceleration");
    safeLocalStorage.removeItem("stitch_dvr_performance_settings");
    safeLocalStorage.removeItem("stitch_dvr_autoplay_delay");
    safeLocalStorage.removeItem("stitch_dvr_preload_buffer");
    safeLocalStorage.removeItem("pictureDuration");
    safeLocalStorage.removeItem("stitch_dvr_albums");
    safeLocalStorage.removeItem("stitch_dvr_include_photos");
    safeLocalStorage.removeItem("stitch_dvr_include_videos");
    safeLocalStorage.removeItem("stitch_dvr_authorized_drives");
    safeLocalStorage.clear();
    void flushUserStateBackupSave({ allowEmptyAlbumsOverwrite: true, force: true });
  };

  const [isScanning, setIsScanning] = useState(false);
  const [isScanningDirs, setIsScanningDirs] = useState(false);
  const isScanningDirsRef = useRef(false);
  const albumLoadOpenedAtRef = useRef<number>(0);
  const [isScanningDirsMinimized, setIsScanningDirsMinimized] = useState(false);
  const [isGeekMetricsOpen, setIsGeekMetricsOpen] = useState(false);

  useEffect(() => {
    isScanningDirsRef.current = isScanningDirs;
    if (isScanningDirs && !isScanningDirsMinimized) {
      setSuppressScanAutoClose(false);
      if (albumLoadOpenedAtRef.current === 0) {
        albumLoadOpenedAtRef.current = Date.now();
      }
      setIsGeekMetricsOpen(true);
    }
  }, [isScanningDirs, isScanningDirsMinimized]);
  const [scannedFoldersCount, setScannedFoldersCount] = useState(0);
  const [totalFoldersCount, setTotalFoldersCount] = useState(0);
  const [scannedBytesCount, setScannedBytesCount] = useState(0);
  const [scanStartTime, setScanStartTime] = useState<number | null>(null);
  const [scanTimeSeriesData, setScanTimeSeriesData] = useState<ScanTelemetrySample[]>([]);
  const [liveScannedMedia, setLiveScannedMedia] = useState<VideoFile[]>([]);

  useEffect(() => {
    if (isGeekMetricsOpen) {
      if (albumLoadOpenedAtRef.current === 0) {
        albumLoadOpenedAtRef.current = Date.now();
      }
    } else {
      albumLoadOpenedAtRef.current = 0;
    }
  }, [isGeekMetricsOpen]);
  const [currentScanDir, setCurrentScanDir] = useState("");
  const [problemFolders, setProblemFolders] = useState<string[]>([]);
  const [timeoutPrompts, setTimeoutPrompts] = useState<{
    id: string;
    video: VideoFile;
    taskName: string;
    baseMs: number;
    errorDetail?: string;
    onContinue: () => void;
    onCancel: () => void;
  }[]>([]);
  const [timeoutCountdown, setTimeoutCountdown] = useState(20);

  const cancelScanRef = useRef(false);
  const [showConstructionWarningModal, setShowConstructionWarningModal] = useState(false);
  const [timelineConstructionCompleteNotice, setTimelineConstructionCompleteNotice] = useState(false);
  const isFastBackgroundScanRef = useRef(false);
  const hasPendingConstructionNoticeRef = useRef(false);

  const handleConfirmBackgroundConstruction = () => {
    if (refuseWhileLocked()) return;
    setShowConstructionWarningModal(false);
    setIsScanningDirsMinimized(true);
    setIsGeekMetricsOpen(false);
    isFastBackgroundScanRef.current = true;
    hasPendingConstructionNoticeRef.current = true;

    // Sort & commit whatever has been scanned so far and switch to player view immediately
    if (videosRef.current.length > 0) {
      const sorted = appendScannedVideos([]);
      const minTime = sorted[0].startTime;
      const maxTime = sorted[sorted.length - 1].startTime + getMediaDurationMs(sorted[sorted.length - 1]);
      setTimeRange({ start: minTime, end: maxTime });
      setJumpToTime(minTime);
      setStartPaused(true);
      setViewMode("player");

      refinerRef.current.isCancelled = false;
      startBackgroundRefiner(sorted);
    }
  };

  const handleAttemptMinimizeScan = () => {
    if (scanProgressPercent < 100) {
      setShowConstructionWarningModal(true);
    } else {
      setIsScanningDirs(false);
      setIsScanningDirsMinimized(false);
      setIsGeekMetricsOpen(false);
    }
  };

  const handleCancelAlbumScan = () => {
    if (refuseWhileLocked()) return;
    if (openAlbumWatchdogRef.current) {
      clearTimeout(openAlbumWatchdogRef.current);
      openAlbumWatchdogRef.current = null;
    }
    currentAlbumScanIdRef.current += 1;
    cancelScanRef.current = true;
    setIsScanningDirs(false);
    setIsScanningDirsMinimized(false);
    setIsGeekMetricsOpen(false);
    setLiveScannedMedia([]);
    setShowConstructionWarningModal(false);
    handleUnloadCurrentAlbum();
    setViewMode("albums");
  };

  useEffect(() => {
    if (timeoutPrompts.length > 0) {
      setTimeoutCountdown(20);
      const interval = setInterval(() => {
        setTimeoutCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      const timer = setTimeout(() => {
        timeoutPrompts.forEach((p) => p.onContinue());
      }, 20000);
      return () => {
        clearTimeout(timer);
        clearInterval(interval);
      };
    }
  }, [timeoutPrompts]);

  const hasBlockingAppModal =
    timeoutPrompts.length > 0 ||
    Boolean(driveAuthError) ||
    (problemFolders.length > 0 && !isScanningDirs && !driveAuthError) ||
    timeCalibrationQueue.length > 0 ||
    showConstructionWarningModal;

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("stitch-modal-cursor-visible", hasBlockingAppModal);
    return () => {
      document.documentElement.classList.remove("stitch-modal-cursor-visible");
    };
  }, [hasBlockingAppModal]);

  const [corruptFiles, setCorruptFiles] = useState<{id: string; name: string; directoryPath: string; album: string; fileSize: number; timeThrown: number; error: string; video?: VideoFile}[]>([]);
  const [editedVideos, setEditedVideos] = useState<VideoFile[]>([]);
  
  const handleCorruptFile = (info: any) => {
    setCorruptFiles(prev => {
      if (prev.some(p => p.id === info.id)) return prev;
      return [...prev, info];
    });
  };
  const [scannedFilesCount, setScannedFilesCount] = useState(0);
  const [scannedVideosCount, setScannedVideosCount] = useState(0);
  const [scannedPhotosCount, setScannedPhotosCount] = useState(0);
  const [currentFileScanned, setCurrentFileScanned] = useState("");
  const [scanProgressPercent, setScanProgressPercent] = useState(0);
  const [scanCompletionEstimate, setScanCompletionEstimate] = useState("");
  const [scanningStatusText, setScanningStatusText] = useState("");

  const [suppressScanAutoClose, setSuppressScanAutoClose] = useState(false);

  const [autoCloseLoading, setAutoCloseLoading] = useState(() => {
    return safeLocalStorage.getItem("stitch_dvr_auto_close_loading") === "true";
  });

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_auto_close_loading", String(autoCloseLoading));
  }, [autoCloseLoading]);

  useEffect(() => {
    if (!isGeekMetricsOpen || scanProgressPercent < 100 || !(autoCloseLoading || closeScanWhenDoneRef.current) || isScanningDirsMinimized || suppressScanAutoClose) {
      return;
    }
    const openedAt = albumLoadOpenedAtRef.current || Date.now();
    const elapsed = Date.now() - openedAt;
    const remaining = Math.max(0, 1000 - elapsed);
    const timer = setTimeout(() => {
      setIsGeekMetricsOpen(false);
      setIsScanningDirs(false);
      setIsScanningDirsMinimized(false);
    }, remaining);
    return () => clearTimeout(timer);
  }, [isGeekMetricsOpen, scanProgressPercent, autoCloseLoading, isScanningDirsMinimized, suppressScanAutoClose]);

  const handleOpenScanDetails = useCallback(() => {
    if (!activeAlbum) return;
    setSuppressScanAutoClose(true);
    if (!isScanningDirs && scanProgressPercent === 0 && activeAlbum.scanStats) {
      const s = activeAlbum.scanStats;
      if (s.totalFolders !== undefined) {
        setScannedFoldersCount(s.totalFolders);
        setTotalFoldersCount(s.totalFolders);
      }
      if (s.totalFiles !== undefined) setScannedFilesCount(s.totalFiles);
      if (s.totalVideos !== undefined) setScannedVideosCount(s.totalVideos);
      if (s.totalPhotos !== undefined) setScannedPhotosCount(s.totalPhotos);
      if (scannedBytesCount === 0 && videosRef.current.length > 0) {
        const totalBytes = videosRef.current.reduce((acc, v) => acc + (v.size || 0), 0);
        setScannedBytesCount(totalBytes);
      }
      setScanProgressPercent(100);
      setScanCompletionEstimate("Completion: 0s");
      setScanningStatusText("Scan complete");
    }
    setIsGeekMetricsOpen(true);
  }, [activeAlbum, isScanningDirs, scanProgressPercent, scannedBytesCount]);

  const [showInitialConstruction, setShowInitialConstruction] = useState(false);
  const showInitialConstructionRef = useRef(false);
  const [initialConstructionDone, setInitialConstructionDone] = useState(false);
  const initialConstructionDoneRef = useRef(false);
  const [hasClosedInitialConstruction, setHasClosedInitialConstruction] =
    useState(false);
  const hasClosedInitialConstructionRef = useRef(false);
  const [initialConstructionStats, setInitialConstructionStats] = useState({
    completed: 0,
    total: 0,
    currentFile: "",
    startTime: 0,
    timeRemaining: "",
  });

  useEffect(() => {
    showInitialConstructionRef.current = showInitialConstruction;
  }, [showInitialConstruction]);
  useEffect(() => {
    initialConstructionDoneRef.current = initialConstructionDone;
  }, [initialConstructionDone]);
  useEffect(() => {
    hasClosedInitialConstructionRef.current = hasClosedInitialConstruction;
  }, [hasClosedInitialConstruction]);

  const formatETA = (startTime: number, percent: number) => {
    if (percent <= 0) return "Calculating...";
    const elapsed = Date.now() - startTime;
    const totalEst = elapsed / (percent / 100);
    const remaining = totalEst - elapsed;
    if (remaining < 0) return "Almost done...";
    const remSecs = Math.round(remaining / 1000);
    const m = Math.floor(remSecs / 60);
    const s = remSecs % 60;
    return `${m}m ${s}s`;
  };

  const handleManualRescan = async (
    photosVal: boolean = includePhotos,
    videosVal: boolean = includeVideos,
  ) => {
    if (!globalDirHandle) return;
    setHasClosedInitialConstruction(false);
    setIsScanning(true);
    setScanStartTime(Date.now());
    setScanTimeSeriesData([]);
    setScannedBytesCount(0);
    setScannedFilesCount(0);
    setScannedVideosCount(0);
    setScannedPhotosCount(0);
    if (typeof photosVal !== "boolean") photosVal = includePhotos;
    if (typeof videosVal !== "boolean") videosVal = includeVideos;
    refinerRef.current.isCancelled = true;
    while (refinerRef.current.isRunning)
      await new Promise((r) => setTimeout(r, 100)); // wait for stop

    logTerminal(`[RESCAN] Starting manual rescan of global directory...`);
    const newFiles = await scanDirHandle(globalDirHandle, undefined, photosVal, videosVal, undefined, undefined, () => cancelScanRef.current);
    logTerminal(`[RESCAN] Found ${newFiles.length} compatible media files.`);
    const newVideoData = await scanFiles(
      newFiles, () => {},
      photosVal,
      undefined,
      pictureDuration,
      videosVal,
    );

    let photoCount = 0;
    let videoCount = 0;
    newVideoData.forEach((v) => {
      if (v.file.name.match(/\.(jpg|jpeg|png|heic|gif)$/i)) photoCount++;
      else videoCount++;
    });
    logTerminal(
      `[RESCAN] Indexing complete: ${videoCount} videos, ${photoCount} photos processed.`,
    );

    handleFolderComplete(newVideoData, photosVal, false, videosVal);
    setIsScanning(false);
  };

  const togglePhotos = () => {
    if (refuseWhileLocked()) return;
    const currentPos = activePlayingVideo?.startTime ?? getGlobalFocusTime();
    setIncludePhotos((prev) => {
      const newVal = !prev;
      safeLocalStorage.setItem(
        "stitch_dvr_include_photos",
        newVal ? "true" : "false",
      );
      if (activeAlbum) {
        const updatedAlbum = {
          ...activeAlbum,
          includePhotos: newVal,
          includeVideos:
            activeAlbum.includeVideos !== undefined
              ? activeAlbum.includeVideos
              : includeVideos,
        };
        setActiveAlbum(updatedAlbum);
        setAlbums((prevAlbums) =>
          prevAlbums.map((a) => (a.id === activeAlbum.id ? updatedAlbum : a)),
        );
        setTimeout(() => {
          handleOpenAlbum(updatedAlbum, currentPos);
        }, 50);
      } else {
        if (currentPos !== null && currentPos !== undefined) {
          setJumpToTime(currentPos);
        }
      }
      return newVal;
    });
  };

  const toggleVideos = () => {
    if (refuseWhileLocked()) return;
    const currentPos = activePlayingVideo?.startTime ?? getGlobalFocusTime();
    setIncludeVideos((prev) => {
      const newVal = !prev;
      safeLocalStorage.setItem(
        "stitch_dvr_include_videos",
        newVal ? "true" : "false",
      );
      if (activeAlbum) {
        const updatedAlbum = {
          ...activeAlbum,
          includePhotos:
            activeAlbum.includePhotos !== undefined
              ? activeAlbum.includePhotos
              : includePhotos,
          includeVideos: newVal,
        };
        setActiveAlbum(updatedAlbum);
        setAlbums((prevAlbums) =>
          prevAlbums.map((a) => (a.id === activeAlbum.id ? updatedAlbum : a)),
        );
        setTimeout(() => {
          handleOpenAlbum(updatedAlbum, currentPos);
        }, 50);
      } else {
        if (currentPos !== null && currentPos !== undefined) {
          setJumpToTime(currentPos);
        }
      }
      return newVal;
    });
  };

  const handleEnsureAllMediaIncluded = () => {
    if (refuseWhileLocked()) return;
    const currentPos = activePlayingVideo?.startTime ?? getGlobalFocusTime();
    setIncludePhotos(true);
    setIncludeVideos(true);
    safeLocalStorage.setItem("stitch_dvr_include_photos", "true");
    safeLocalStorage.setItem("stitch_dvr_include_videos", "true");
    if (activeAlbum) {
      setTimeout(() => {
        handleOpenAlbum(activeAlbum, currentPos);
      }, 50);
    } else if (currentPos !== null && currentPos !== undefined) {
      setJumpToTime(currentPos);
    }
  };

  const [forceContinuousPlay, setForceContinuousPlay] = useState(false);
  const [startFullscreen, setStartFullscreen] = useState(false);
  const [startPaused, setStartPaused] = useState(false);
  const [highlightDriveAuth, setHighlightDriveAuth] = useState(false);

  // Last State live player snapshot & startup restoration
  const lastPlayerStateRef = useRef<{
    currentTimestamp: number;
    activeVideoId: string | null;
    activeVideoName: string | null;
    offsetSec: number;
    isPlaying: boolean;
    playerUi: PlayerUiStateSnapshot;
  }>({
    currentTimestamp: startupLastState.snap?.timestampMs ?? 0,
    activeVideoId: startupLastState.snap?.activeVideoId ?? null,
    activeVideoName: startupLastState.snap?.activeVideoName ?? null,
    offsetSec: startupLastState.snap?.offsetSec ?? 0,
    isPlaying: false,
    playerUi: startupLastState.snap?.playerUi ?? {},
  });

  const handlePlayerStateSnapshotChange = useCallback(
    (snap: {
      currentTimestamp: number;
      activeVideoId: string | null;
      activeVideoName: string | null;
      offsetSec: number;
      isPlaying: boolean;
      playerUi: PlayerUiStateSnapshot;
    }) => {
      lastPlayerStateRef.current = snap;
    },
    []
  );

  // Where every window is. Until the last layout is back, that one stays the saved one.
  const windowLayoutRef = useRef<SavedWindowLayout | null>(startupLastState.snap?.windowLayout ?? null);
  const isLayoutRestoredRef = useRef(false);

  const persistCurrentLastStateNow = useCallback((isClosing = false) => {
    if (standaloneMediaPath || isRestoringLastStateRef.current || isOpeningAlbumRef.current) return;
    // Always save per-album last watched state for the active album regardless of startup config
    saveActiveAlbumStateNow();
    const cfg = getLastStateConfig();
    if (!isAnyLastStateOptionEnabled(cfg)) return;
    const playerSnap = lastPlayerStateRef.current;
    const curVid = activePlayingVideo;
    const snapshot: LastStateSnapshot = {
      version: 1,
      savedAt: Date.now(),
      viewMode,
      isFlagsOpen,
      isSessionsOpen,
      isBookmarksOpen,
      albumId: activeAlbum?.id || null,
      albumName: activeAlbum?.name || null,
      timeRange: timeRange ? { ...timeRange } : null,
      timestampMs:
        playerSnap.currentTimestamp > 0
          ? playerSnap.currentTimestamp
          : getGlobalFocusTime() || curVid?.startTime || null,
      activeVideoId: playerSnap.activeVideoId || curVid?.id || null,
      activeVideoName: playerSnap.activeVideoName || curVid?.name || null,
      offsetSec: playerSnap.offsetSec || 0,
      wasPlaying: playerSnap.isPlaying,
      volume: globalVolume,
      daypartFilter,
      isTimelineFiltered,
      folderFilterContext,
      playerUi: playerSnap.playerUi || {},
      isAppFullscreen,
      isPlayerFullWindow,
      isCinemaBig: isCinemaBig(),
      cinema: getSavedCinemaPlay(playerSnap.activeVideoId || curVid?.id || null),
      cinemaGroup: getSavedCinemaGroup(),
      windowLayout: windowLayoutRef.current,
    };
    saveLastStateSnapshot(snapshot);
    saveResumeFile(snapshot, isClosing);
  }, [
    viewMode,
    isFlagsOpen,
    isSessionsOpen,
    isBookmarksOpen,
    activeAlbum,
    timeRange,
    activePlayingVideo,
    globalVolume,
    daypartFilter,
    isTimelineFiltered,
    folderFilterContext,
    isAppFullscreen,
    isPlayerFullWindow,
  ]);

  useEffect(() => {
    persistCurrentLastStateNow();
  }, [persistCurrentLastStateNow]);

  useEffect(() => {
    const id = window.setInterval(() => persistCurrentLastStateNow(), 1500);
    const onBeforeUnload = () => persistCurrentLastStateNow(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") persistCurrentLastStateNow(true);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [persistCurrentLastStateNow]);

  const didAttemptStartupRestoreRef = useRef(false);
  // Boot orchestration: 3s max visible loading screen, up to 10s silent low-priority background warm,
  // lock-up watchdog, and healthy-boot marking.
  useEffect(() => {
    const stopWatchdog = startBootLockupWatchdog();
    const handleCleanUnload = () => {
      bootBgCancelRef.current = true;
      markBootHealthy();
    };
    window.addEventListener("beforeunload", handleCleanUnload);
    window.addEventListener("pagehide", handleCleanUnload);
    return () => {
      stopWatchdog();
      window.removeEventListener("beforeunload", handleCleanUnload);
      window.removeEventListener("pagehide", handleCleanUnload);
    };
  }, []);

  useEffect(() => {
    if (bootMode === "prompt") {
      return;
    }
    if (bootMode === "safe") {
      if (safeModeKeyTriggered && !standaloneMediaPath) {
        markBootHealthy();
        const dismiss = () => {
          setSplashFadingOut(true);
          window.setTimeout(() => {
            setSplashVisible(false);
            setSplashFadingOut(false);
          }, 320);
        };
        dismissSplashRef.current = dismiss;
        const timer = window.setTimeout(dismiss, 2000);
        return () => {
          dismissSplashRef.current = null;
          window.clearTimeout(timer);
        };
      }
      return;
    }
    if (standaloneMediaPath) {
      setSplashVisible(false);
      markBootHealthy();
      return;
    }
    // First thing before loading anything: check if the S key is being held to load Safe Mode fresh.
    if (isSafeModeKeyHeldSync()) {
      setSafeModeKeyTriggered(true);
      setBootMapDisabled(true);
      setViewMode("albums");
      setBootStages([
        { id: "album", label: "Loading Album", status: "skipped", detail: "Not resumed" },
        { id: "config", label: "Player Configuration", status: "skipped", detail: "Not resumed" },
        { id: "map", label: "Map", status: "skipped", detail: "Not resumed" },
        { id: "updates", label: "Check for updates", status: "skipped", detail: "Safe Mode" },
      ]);
      setBootProgressPct(100);
      setSplashVisible(true);
      setSplashFadingOut(false);
      isRestoringLastStateRef.current = false;
      didAttemptStartupRestoreRef.current = true;
      setBootMode("safe");
      markBootHealthy();
      return;
    }
    closeSafeModeCheckWindow();
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;
    bootBgCancelRef.current = false;

    const SPLASH_MAX_MS = 3000;
    const BG_MAX_MS = 10000;
    const startedAt = Date.now();
    const bgDeadlineMs = startedAt + BG_MAX_MS;
    const skipMap = bootMode === "no-map" || bootMapDisabled;

    let splashDismissed = false;
    let updateStagePromise: Promise<void> | null = null;

    const updateStage = (
      id: BootStageItem["id"],
      status: BootStageItem["status"],
      detail?: string,
    ) => {
      setBootStages((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status, detail } : s)),
      );
    };

    const dismissSplash = (fromTimeout: boolean) => {
      if (splashDismissed) return;
      splashDismissed = true;
      setBootProgressPct(100);
      if (fromTimeout) {
        setBootStages((prev) =>
          prev.map((s) =>
            s.status === "loading" || s.status === "pending"
              ? { ...s, status: "background", detail: "Background" }
              : s,
          ),
        );
      }
      setSplashFadingOut(true);
      window.setTimeout(() => {
        setSplashVisible(false);
        setSplashFadingOut(false);
      }, 360);
    };

    dismissSplashRef.current = () => dismissSplash(false);

    // Final splash stage: Check for updates at the end of the loading screen.
    // Holds the splash screen open and places the Update window to the right if an update is found.
    const runFinalUpdateCheckStage = () => {
      if (updateStagePromise) return updateStagePromise;
      updateStagePromise = (async () => {
        if (splashDismissed || splashSkippedManuallyRef.current) return;

        // Snoozed checks already read "Snoozed" from the first frame; keep it that way.
        if (!isSnoozed()) updateStage("updates", "loading", "Checking...");
        setBootProgressPct(90);

        const initialPrefs = getUpdaterPrefs();
        if (!isTauriRuntime()) {
          updateStage("updates", "done", "Up to date");
          setBootProgressPct(100);
          await new Promise<void>((r) => window.setTimeout(r, 280));
          if (!splashDismissed && !splashSkippedManuallyRef.current) {
            dismissSplash(false);
          }
          return;
        }

        const result = await Promise.race<UpdateCheckResult>([
          checkForAppUpdate({ ignoreSnooze: initialPrefs.alwaysCheck }),
          new Promise<UpdateCheckResult>((resolve) =>
            window.setTimeout(
              () =>
                resolve({
                  status: "error",
                  currentVersion: appDisplayVersion,
                  error: "Timed out",
                }),
              6000,
            ),
          ),
        ]);

        if (result.status === "update-available") {
          if (splashDismissed || splashSkippedManuallyRef.current) {
            setAvailableUpdate(result.update);
            return;
          }
          updateStage("updates", "done", `${result.update.newVersion} ready`);
          setBootProgressPct(100);
          // Keep splash screen visible while presenting the Update / Skip window to its right
          setAvailableUpdate(result.update);
          return;
        }

        if (result.status === "snoozed") {
          updateStage("updates", "skipped", "Snoozed");
        } else if (result.status === "up-to-date") {
          updateStage("updates", "done", "Up to date");
        } else if (result.status === "unsupported") {
          updateStage("updates", "skipped", "Skipped");
        } else {
          updateStage("updates", "skipped", "Offline");
        }

        setBootProgressPct(100);
        await new Promise<void>((r) => window.setTimeout(r, 320));
        if (!splashDismissed && !splashSkippedManuallyRef.current) {
          dismissSplash(false);
        }
      })();
      return updateStagePromise;
    };

    // Hard 3-second maximum for cache warm stages before transitioning to final update check stage
    const splashTimer = window.setTimeout(() => {
      if (splashDismissed || splashSkippedManuallyRef.current) return;
      setBootStages((prev) =>
        prev.map((s) =>
          s.id !== "updates" && (s.status === "loading" || s.status === "pending")
            ? { ...s, status: "background", detail: "Background" }
            : s,
        ),
      );
      void runFinalUpdateCheckStage();
    }, SPLASH_MAX_MS);

    // Hard 10-second maximum for silent low-priority background warming
    const bgSafetyTimer = window.setTimeout(() => {
      if (!bootBgCancelRef.current) {
        bootBgCancelRef.current = true;
        console.warn("[StitchDVR Boot] Background cache warm reached 10s limit and was stopped cleanly.");
      }
    }, BG_MAX_MS);

    // Mark boot healthy shortly after startup settles without locking up
    const healthyTimer = window.setTimeout(() => {
      markBootHealthy();
    }, 4500);

    const runWarmup = async () => {
      try {
        // Stage 1: Load already-cached album records & persisted thumbnails (NEVER generate new ones)
        updateStage("album", "loading", "Loading cache...");
        setBootProgressPct(15);
        const albumIds = albums.map((a) => a.id);
        let hydratedThumbs = 0;
        if (albumIds.length > 0) {
          const recs = await Promise.race([
            loadAllAlbumThumbRecords(albumIds),
            new Promise<Record<string, never>>((resolve) =>
              window.setTimeout(() => resolve({}), Math.max(400, bgDeadlineMs - Date.now())),
            ),
          ]);
          for (const rec of Object.values(recs) as Array<{ videoThumbs?: Record<string, string> }>) {
            const thumbs = rec?.videoThumbs;
            if (!thumbs) continue;
            for (const [vidId, dataUrl] of Object.entries(thumbs)) {
              if (bootBgCancelRef.current) break;
              if (dataUrl && !thumbnailCache.has(vidId)) {
                setThumbnailCacheEntry(vidId, dataUrl);
                hydratedThumbs++;
              }
            }
          }
        }
        updateStage(
          "album",
          "done",
          albumIds.length === 0
            ? "Ready"
            : hydratedThumbs > 0
              ? `${hydratedThumbs.toLocaleString()} cached`
              : `${albumIds.length} album${albumIds.length === 1 ? "" : "s"}`,
        );
        setBootProgressPct(38);

        // Stage 2: Player Configuration & resume snapshot check
        updateStage("config", "loading", "Restoring...");
        await new Promise<void>((r) => window.setTimeout(r, 40));
        const resumeLabel =
          startupLastState.cfg.restoreFullWorkspaceState && startupLastState.snap?.viewMode
            ? `Resume ${startupLastState.snap.viewMode}`
            : "Ready";
        updateStage("config", "done", resumeLabel);
        setBootProgressPct(56);

        // Stage 3: Map cache pre-warm & 6–25 World View preview thumbnails
        if (skipMap) {
          updateStage("map", "skipped", "Disabled");
          setBootProgressPct(85);
          window.clearTimeout(splashTimer);
          await runFinalUpdateCheckStage();
          return;
        }

        updateStage("map", "loading", "Warming index...");
        setBootProgressPct(64);
        const mapResult = await prewarmMapSessionCache(
          albums,
          albumVideosCacheRef.current,
          calculatedGpsSettings,
          {
            deadlineMs: bgDeadlineMs,
            maxThumbnails: 25,
            shouldCancel: () => bootBgCancelRef.current,
            onStatus: (label, frac) => {
              if (!splashDismissed) {
                updateStage("map", "loading", label.length > 22 ? "Warming..." : label);
                setBootProgressPct(56 + Math.round(frac * 28));
              }
            },
          },
        );

        if (mapResult.timedOut) {
          console.warn("[StitchDVR Boot] Map pre-warm hit 10s background budget and stopped cleanly.");
          updateStage("map", "done", "Timed out");
        } else if (mapResult.cancelled) {
          updateStage("map", "skipped", "Stopped");
        } else {
          updateStage(
            "map",
            "done",
            mapResult.thumbsWarmed > 0
              ? `${mapResult.thumbsWarmed} thumbs`
              : mapResult.pointCount > 0
                ? `${mapResult.pointCount.toLocaleString()} pins`
                : "Ready",
          );
        }

        window.clearTimeout(splashTimer);
        await runFinalUpdateCheckStage();
      } catch (err) {
        console.warn("[StitchDVR Boot] Startup warm encountered an error:", err);
        window.clearTimeout(splashTimer);
        await runFinalUpdateCheckStage();
      } finally {
        window.clearTimeout(bgSafetyTimer);
      }
    };

    void runWarmup();

    return () => {
      dismissSplashRef.current = null;
      window.clearTimeout(splashTimer);
      window.clearTimeout(bgSafetyTimer);
      window.clearTimeout(healthyTimer);
    };
  }, [bootMode, bootRunSeq, bootMapDisabled, standaloneMediaPath, safeModeKeyTriggered]);

  useEffect(() => {
    if (bootMode === "prompt" || bootMode === "safe") return;
    if (didAttemptStartupRestoreRef.current) return;
    didAttemptStartupRestoreRef.current = true;

    if (standaloneMediaPath) {
      isRestoringLastStateRef.current = false;
      const baseName =
        standaloneMediaPath.split(/[/\\]/).filter(Boolean).pop() || standaloneMediaPath;
      void handlePlaySingleMedia({
        path: standaloneMediaPath,
        name: baseName,
        mediaType: isPhoto(baseName) ? "photo" : "video",
        size: 0,
        modifiedMs: Date.now(),
      });
      return;
    }

    const { cfg, snap } = startupLastState;
    if (!isAnyLastStateOptionEnabled(cfg) || !snap) {
      isRestoringLastStateRef.current = false;
      return;
    }

    if (!cfg.reloadLastAlbum || !snap.albumId) {
      if (cfg.restoreFullWorkspaceState && snap.viewMode) {
        const nextMode = bootMode === "no-map" && snap.viewMode === "map" ? "albums" : snap.viewMode;
        if (nextMode !== "player" || snap.cinemaGroup) {
          setViewMode(nextMode);
        }
      }
      const group = snap.cinemaGroup;
      if (group) window.setTimeout(() => restoreCinemaGroup(group, cfg.autoResumePlaying), 300);
      if (cfg.restoreFullWorkspaceState && (snap.isCinemaBig || group?.wasWindowFullscreen)) restoreCinemaBig();
      isRestoringLastStateRef.current = false;
      return;
    }

    const targetAlbum = albums.find((a) => a.id === snap.albumId);
    if (!targetAlbum) {
      isRestoringLastStateRef.current = false;
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      try {
        await waitForDrivesAfterBoot(targetAlbum.directories || []);
        if (cancelled) return;
        const opened = await handleOpenAlbum(targetAlbum, null, {
          autoPlay: false,
          deferJump: true,
          view: "keep",
        });
        if (cancelled || !opened) {
          isRestoringLastStateRef.current = false;
          return;
        }

        const loadedPool = [...videosRef.current].sort((a, b) => a.startTime - b.startTime);
        if (loadedPool.length > 0) {
          const wantsLocationRestore = Boolean(cfg.autoResumePlaying || cfg.jumpToLastLocation);
          const minT = loadedPool[0].startTime;
          const lastItem = loadedPool[loadedPool.length - 1];
          const maxT = lastItem.startTime + getMediaDurationMs(lastItem, pictureDuration);

          if (wantsLocationRestore && (snap.timestampMs !== null || snap.activeVideoId || snap.activeVideoName)) {
            const targetTs = snap.timestampMs ?? minT;
            const targetVid =
              (snap.activeVideoId ? loadedPool.find((v) => v.id === snap.activeVideoId) : undefined) ||
              (snap.activeVideoName ? loadedPool.find((v) => v.name === snap.activeVideoName) : undefined) ||
              loadedPool.find(
                (v) =>
                  targetTs >= v.startTime &&
                  targetTs < v.startTime + Math.max((v.duration || 0) * 1000, 1000)
              ) ||
              loadedPool[0];

            if (
              cfg.restoreFullWorkspaceState &&
              snap.timeRange &&
              snap.timeRange.end > snap.timeRange.start
            ) {
              setTimeRange({
                start: Math.min(snap.timeRange.start, targetVid.startTime),
                end: Math.max(
                  snap.timeRange.end,
                  targetVid.startTime + getMediaDurationMs(targetVid, pictureDuration)
                ),
              });
            } else {
              setTimeRange({ start: Math.min(minT, targetTs), end: Math.max(maxT, targetTs) });
            }

            const cinemaItems = restoreCinemaItems(snap.cinema, loadedPool);
            const isCinemaRestored = cinemaItems[0]?.video.id === targetVid.id;
            const shouldAutoPlay = Boolean(
              cfg.autoResumePlaying && snap.wasPlaying && !snap.cinemaGroup && !(isCinemaRestored && snap.cinema?.hasEnded),
            );
            const offsetSec =
              typeof snap.offsetSec === "number" && !isNaN(snap.offsetSec)
                ? Math.max(0, snap.offsetSec)
                : Math.max(0, (targetTs - targetVid.startTime) / 1000);
            const resolvedTs = targetVid.startTime + offsetSec * 1000;
            ensureLengthHolds(targetVid, offsetSec);
            carryOnByHand(targetVid, offsetSec);
            if (isCinemaRestored) {
              cinemaPlaysNextRef.current = loadCinemaPrefs().playNextEpisode;
              setTimeRange((prev) => rangeForItems(cinemaItems, resolvedTs, prev));
              setCinemaPlay({
                items: cinemaItems,
                hasEnded: Boolean(snap.cinema?.hasEnded),
                wasWindowFullscreen: Boolean(snap.cinema?.wasWindowFullscreen),
              });
            }

            setStartPaused(!shouldAutoPlay);
            setActivePlayingVideo(targetVid);
            setLastViewedVideoId(targetVid.id);
            setLastPlayedVideoName(targetVid.name);
            setGlobalFocusTime(resolvedTs);
            setJumpToTime({
              timestamp: resolvedTs,
              videoId: targetVid.id,
              videoName: targetVid.name,
              offsetSec,
              reqId: Date.now() + Math.random(),
              autoPlay: shouldAutoPlay,
              fromSearch: false,
            });
          } else {
            // Album reloaded without restoring previous location -> start paused at start
            setStartPaused(true);
            setTimeRange({ start: minT, end: maxT });
            setActivePlayingVideo(loadedPool[0]);
            setLastViewedVideoId(loadedPool[0].id);
            setLastPlayedVideoName(loadedPool[0].name);
            setGlobalFocusTime(minT);
            setJumpToTime({
              timestamp: minT,
              videoId: loadedPool[0].id,
              videoName: loadedPool[0].name,
              offsetSec: 0,
              reqId: Date.now() + Math.random(),
              autoPlay: false,
              fromSearch: false,
            });
          }
        }

        if (cfg.restoreFullWorkspaceState) {
          const desiredMode = snap.viewMode || "player";
          setViewMode(bootMode === "no-map" && desiredMode === "map" ? "albums" : desiredMode);
          setIsFlagsOpen(Boolean(snap.isFlagsOpen));
          setIsSessionsOpen(Boolean(snap.isSessionsOpen));
          setIsBookmarksOpen(Boolean(snap.isBookmarksOpen));
          if (snap.folderFilterContext !== undefined) {
            setFolderFilterContext(snap.folderFilterContext);
          }
          if (snap.isCinemaBig || snap.cinema?.wasWindowFullscreen || snap.cinemaGroup?.wasWindowFullscreen) restoreCinemaBig();
          if (snap.isAppFullscreen && desiredMode === "player" && snap.isPlayerFullWindow) {
            setStartFullscreen(true);
          } else if (snap.isAppFullscreen) {
            void enterFullscreenNative().then(setIsAppFullscreen);
          }
        } else {
          setViewMode("player");
        }
        // After the album, which would end the group.
        const group = snap.cinemaGroup;
        if (group) window.setTimeout(() => restoreCinemaGroup(group, cfg.autoResumePlaying), 300);
      } finally {
        window.setTimeout(() => {
          isRestoringLastStateRef.current = false;
        }, 500);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bootMode]);

  /** The length from the last time it played is better than a guess from the size. */
  const knownLengthSec = (v: VideoFile) => (!v.refined && getWatchProgress(v).duration) || v.duration || 0;

  // While a length is still a guess, it is often shorter than where the video was left. The player
  // would take that place for another video.
  const ensureLengthHolds = (v: VideoFile, seconds: number) => {
    if (seconds <= 0 || v.refined || isPhoto(v.file as any)) return;
    const duration = Math.max(knownLengthSec(v), seconds + 60);
    const next = videosRef.current.map((item) => (item.id === v.id && !item.refined ? { ...item, duration } : item));
    videosRef.current = next;
    setVideos(next);
  };

  // A video opened by hand without a chosen position carries on where it was left.
  const resumeOffsetFor = (v: VideoFile): number => {
    const seconds = openByHand(v);
    ensureLengthHolds(v, seconds);
    setResumeNotice(seconds > 0 ? { video: v, seconds } : null);
    return seconds;
  };

  // Playback stops at the end of the range, so the range has to hold the whole opened video.
  const rangeHolding = (
    v: VideoFile,
    targetTime: number,
    range: { start: number; end: number } | null,
  ) => {
    if (!range || v.startTime < range.start || targetTime > range.end) {
      return { start: getStartOfDay(v.startTime), end: getEndOfDay(targetTime) };
    }
    const videoEnd = v.startTime + Math.max(getMediaDurationMs(v, pictureDuration), knownLengthSec(v) * 1000);
    return videoEnd > range.end ? { start: range.start, end: videoEnd } : range;
  };

  // Something started from the Cinema view: what follows it, and whether it is over.
  const [cinemaPlay, setCinemaPlay] = useState<{
    items: CinemaPlayItem[];
    hasEnded: boolean;
    wasWindowFullscreen: boolean;
    /** All of a vacation, which has the player's timeline to itself. */
    isTrip?: boolean;
    surprise?: () => void;
  } | null>(null);
  const cinemaPlayRef = useRef(cinemaPlay);
  cinemaPlayRef.current = cinemaPlay;
  const cinemaPlaysNextRef = useRef(true);
  // Files of albums that are not open play as a group, which leaves the album's own place alone.
  const [cinemaGroupVideo, setCinemaGroupVideo] = useState<VideoFile | null>(null);
  const cinemaGroupStateRef = useRef({ activeVideoId: null as string | null, offsetSec: 0, isPlaying: false });
  const mainGroupRef = useRef(mainGroup);
  mainGroupRef.current = mainGroup;
  const cinemaCurrent = mainGroup ? (mainGroup.isCinema ? cinemaGroupVideo : null) : activePlayingVideo;
  const cinemaIndex = cinemaPlay
    ? cinemaPlay.items.findIndex((item) => item.video.id === cinemaCurrent?.id)
    : -1;

  useEffect(() => {
    if (!cinemaPlay || cinemaIndex >= 0) return;
    // Something else was opened. The player can report the previous video for a moment.
    const timer = setTimeout(() => setCinemaPlay(null), 1500);
    return () => clearTimeout(timer);
  }, [cinemaPlay, cinemaIndex]);
  useEffect(() => {
    if (!cinemaPlay?.hasEnded) return;
    const onPlayback = (e: Event) => {
      if ((e as CustomEvent).detail?.isPlaying) setCinemaPlay((prev) => prev && { ...prev, hasEnded: false });
    };
    window.addEventListener("playback-state-change", onPlayback);
    return () => window.removeEventListener("playback-state-change", onPlayback);
  }, [cinemaPlay?.hasEnded]);

  // Videos count as watched by their position; a photo does once it was on screen for a moment.
  useEffect(() => {
    if (!cinemaCurrent || cinemaIndex < 0 || !isPhoto(cinemaCurrent.file as any)) return;
    if (getWatchProgress(cinemaCurrent).status === "watched") return;
    const timer = setTimeout(
      () => setWatchedByHand([cinemaCurrent], true),
      Math.min(1500, pictureDuration * 500),
    );
    return () => clearTimeout(timer);
  }, [cinemaCurrent?.id, cinemaIndex, pictureDuration]);

  const getSavedCinemaPlay = (activeVideoId: string | null): SavedCinemaPlay | null => {
    const current = cinemaPlayRef.current;
    const index = current ? current.items.findIndex((item) => item.video.id === activeVideoId) : -1;
    if (!current || index < 0) return null;
    return {
      items: current.items.slice(index, index + MAX_SAVED_CINEMA_ITEMS).map(({ video, title, detail }) => ({
        id: video.id,
        name: video.name,
        title,
        detail,
      })),
      hasEnded: current.hasEnded,
      wasWindowFullscreen: current.wasWindowFullscreen,
    };
  };

  const getSavedCinemaGroup = (): SavedCinemaGroup | null => {
    const current = cinemaPlayRef.current;
    if (!current || !mainGroupRef.current?.isCinema) return null;
    const { activeVideoId, offsetSec, isPlaying } = cinemaGroupStateRef.current;
    const index = Math.max(0, current.items.findIndex((item) => item.video.id === activeVideoId));
    return {
      items: current.items.slice(index, index + MAX_SAVED_CINEMA_ITEMS).flatMap(({ video, title, detail }) => {
        const file = serializeVideoToCacheEntry(video);
        return file ? [{ file, title, detail }] : [];
      }),
      tripItemId: current.isTrip ? current.items[index].video.id : null,
      offsetSec: current.items[index].video.id === activeVideoId ? offsetSec : 0,
      wasPlaying: isPlaying,
      hasEnded: current.hasEnded,
      wasWindowFullscreen: current.wasWindowFullscreen,
    };
  };

  const playCinemaGroup = (
    items: CinemaPlayItem[],
    {
      offsetSec,
      autoPlay,
      hasEnded,
      wasWindowFullscreen,
      tripStart,
      surprise,
    }: {
      offsetSec: number;
      autoPlay: boolean;
      hasEnded: boolean;
      wasWindowFullscreen: boolean;
      tripStart?: number;
      surprise?: () => void;
    },
  ) => {
    const v = items[tripStart ?? 0].video;
    const timestamp = v.startTime + offsetSec * 1000;
    const range = rangeForItems(items, timestamp, null);
    cinemaGroupStateRef.current = { activeVideoId: v.id, offsetSec, isPlaying: autoPlay };
    setCinemaGroupVideo(v);
    setCinemaPlay({ items, hasEnded, wasWindowFullscreen, isTrip: tripStart !== undefined, surprise });
    setMainGroup({
      isCinema: true,
      title: items[0].title,
      videos: [...new Map(items.map(({ video }) => [video.id, video])).values()],
      timeRangeStart: range.start,
      timeRangeEnd: range.end,
      jumpToTime: {
        timestamp,
        videoId: v.id,
        videoName: v.name,
        offsetSec,
        reqId: Date.now() + Math.random(),
        autoPlay,
        fromSearch: false,
      },
    });
  };

  /** After a restart: what Cinema played from an album that was not open. */
  const restoreCinemaGroup = (saved: SavedCinemaGroup, mayPlay: boolean) => {
    const read = (list: SavedCinemaGroup["items"]) =>
      list.flatMap(({ file, title, detail }) => {
        const video = rehydrateCachedVideo(file);
        return video ? [{ video, title, detail }] : [];
      });
    let items = read(saved.items);
    let tripStart: number | undefined;
    if (saved.tripItemId) {
      tripStart = 0;
      try {
        const all = read(JSON.parse(safeLocalStorage.getItem(CINEMA_TRIP_KEY) || "[]"));
        const at = all.findIndex(({ video }) => video.id === saved.tripItemId);
        if (at >= 0) {
          items = all;
          tripStart = at;
        }
      } catch {
        // The ones around the last place are in the saved state.
      }
    }
    if (items.length === 0) return;
    const first = items[tripStart ?? 0].video;
    cinemaPlaysNextRef.current = tripStart !== undefined || loadCinemaPrefs().playNextEpisode;
    ensureLengthHolds(first, saved.offsetSec);
    carryOnByHand(first, saved.offsetSec);
    playCinemaGroup(items, { ...saved, tripStart, autoPlay: mayPlay && saved.wasPlaying && !saved.hasEnded });
  };

  const restoreCinemaItems = (saved: SavedCinemaPlay | null | undefined, pool: VideoFile[]): CinemaPlayItem[] => {
    if (!saved?.items?.length) return [];
    const byId = new Map(pool.map((v) => [v.id, v]));
    const byName = new Map(pool.map((v) => [v.name, v]));
    return saved.items.flatMap(({ id, name, title, detail }) => {
      const video = byId.get(id) ?? byName.get(name);
      return video ? [{ video, title, detail }] : [];
    });
  };

  const rangeForItems = (
    items: CinemaPlayItem[],
    targetTime: number,
    range: { start: number; end: number } | null,
  ) => {
    let { start, end } = rangeHolding(items[0].video, targetTime, range);
    for (const { video } of items) {
      start = Math.min(start, video.startTime);
      // A length that was not read yet is a guess, often far too short.
      const lengthMs =
        video.refined || isPhoto(video.file as any) ? getMediaDurationMs(video, pictureDuration) : 4 * 3600 * 1000;
      end = Math.max(end, video.startTime + lengthMs);
    }
    return { start, end };
  };

  const playInCinema = (
    items: CinemaPlayItem[],
    fromStart: boolean,
    wasWindowFullscreen: boolean,
    { tripStart, surprise }: Pick<CinemaPlayRequest, "tripStart" | "surprise"> = {},
  ) => {
    if (items.length === 0) return;
    const v = items[tripStart ?? 0].video;
    if (fromStart) startOverByHand(v);
    const offsetSec = resumeOffsetFor(v);
    const openIds = new Set(videosRef.current.map((video) => video.id));
    // In the album's own timeline, the other files of the album would be between those of a vacation.
    if (tripStart !== undefined || items.some(({ video }) => !openIds.has(video.id))) {
      setResumeNotice(null);
      if (tripStart !== undefined && cinemaPlayRef.current?.items !== items) {
        const all = items.flatMap(({ video, title, detail }) => {
          const file = serializeVideoToCacheEntry(video);
          return file ? [{ file, title, detail }] : [];
        });
        safeLocalStorage.setItem(CINEMA_TRIP_KEY, JSON.stringify(all));
      }
      playCinemaGroup(items, { offsetSec, autoPlay: true, hasEnded: false, wasWindowFullscreen, tripStart, surprise });
      if (!popupsRef.current.player) setViewMode("player");
      return;
    }
    const targetTime = v.startTime + offsetSec * 1000;
    setIsTimelineFiltered(false);
    setTimeRange((prevRange) => rangeForItems(items, targetTime, prevRange));
    setCinemaPlay({ items, hasEnded: false, wasWindowFullscreen, surprise });
    setGlobalFocusTime(targetTime);
    setActivePlayingVideo(v);
    setLastViewedVideoId(v.id);
    setLastPlayedVideoName(v.name);
    setFolderFilterContext(null);
    setStartPaused(false);
    setJumpToTime({
      timestamp: targetTime,
      videoId: v.id,
      videoName: v.name,
      offsetSec,
      autoPlay: true,
      fromSearch: false,
      reqId: Date.now() + Math.random(),
    });
    if (!popupsRef.current.player) setViewMode("player");
  };

  const cinemaAlbums = useMemo(() => albums.filter((a) => !isYouTubeAlbum(a)), [albums]);

  const handleCinemaPlay = ({ items, fromStart, tripStart, surprise }: CinemaPlayRequest) => {
    if (refuseWhileLocked()) return;
    const prefs = loadCinemaPrefs();
    cinemaPlaysNextRef.current = tripStart !== undefined || prefs.playNextEpisode;
    playInCinema(items, Boolean(fromStart), isAppFullscreen, { tripStart, surprise });
    if (prefs.playFullScreen && !popupsRef.current.player) setStartFullscreen(true);
  };

  const playCinemaFrom = (index: number, fromStart: boolean) => {
    if (!cinemaPlay) return;
    const { items, isTrip, surprise, wasWindowFullscreen } = cinemaPlay;
    if (isTrip) playInCinema(items, fromStart, wasWindowFullscreen, { tripStart: index, surprise });
    else playInCinema(items.slice(index), fromStart, wasWindowFullscreen, { surprise });
  };

  const handleCinemaNext = () => {
    if (!cinemaPlay || refuseWhileLocked()) return;
    playCinemaFrom(cinemaIndex + 1, false);
  };

  const handleCinemaReplay = () => {
    if (!cinemaPlay || refuseWhileLocked()) return;
    // A vacation that is over starts again with its first file.
    playCinemaFrom(cinemaPlay.isTrip && cinemaPlay.hasEnded ? 0 : cinemaIndex, true);
  };

  const handleBackToCinema = () => {
    if (!playerPopup) {
      window.dispatchEvent(
        new CustomEvent(LEAVE_FULLSCREEN_EVENT, {
          detail: { keepWindowFullscreen: cinemaPlay?.wasWindowFullscreen },
        }),
      );
    }
    if (isFromMainCinema()) setViewMode("cinema");
    else showFolders();
  };

  /** Goes on with what Cinema played last in this album. False: it was not used there. */
  const resumeCinemaPlay = (albumId: string, pool: VideoFile[]): boolean => {
    const saved = getAlbumLastWatchedState(albumId)?.cinema;
    const items = restoreCinemaItems(saved, pool);
    if (items.length === 0) return false;
    // The last one is over: go on with the next one, or let the user pick something else.
    if (saved?.hasEnded || getWatchProgress(items[0].video).status === "watched") items.shift();
    if (items.length === 0) showFolders();
    else handleCinemaPlay({ items });
    return true;
  };

  // Without a next episode, the album's next file would be something unrelated.
  const shouldStopAfterCinema = useCallback((finished: VideoFile) => {
    const current = cinemaPlayRef.current;
    if (!current?.items.some((item) => item.video.id === finished.id)) return false;
    setCinemaPlay({ ...current, hasEnded: true });
    return true;
  }, []);

  const renderCinemaBar = cinemaPlay && cinemaIndex >= 0 ? (isHidden: boolean) => (
    <CinemaPlayerBar
      isHidden={isHidden}
      item={cinemaPlay.items[cinemaIndex]}
      next={cinemaPlay.items[cinemaIndex + 1] ?? null}
      hasEnded={cinemaPlay.hasEnded}
      onBack={handleBackToCinema}
      onNext={handleCinemaNext}
      onReplay={handleCinemaReplay}
      backTo={isFromMainCinema() ? "Cinema" : "Album Cinema"}
      isTrip={Boolean(cinemaPlay.isTrip)}
      onSurprise={cinemaPlay.surprise}
      isPlayerFullWindow={isPlayerFullWindow && !playerPopup}
    />
  ) : null;
  const hasCinemaBar = Boolean(renderCinemaBar);
  // Over the whole player once it is finished. Before that the player draws the bar itself.
  const cinemaEndScreen = cinemaPlay?.hasEnded && renderCinemaBar?.(false);

  const handlePlayGroupInMain = (group: MapGroup) => {
    if (refuseWhileLocked()) return;
    setResumeNotice(null);
    setMainGroup(group);
    if (!playerPopup) setViewMode("player");
  };

  const handleBackToAlbum = () => {
    if (refuseWhileLocked()) return;
    setMainGroup(null);
    // The album's own place was not touched while the group played.
    const left = lastPlayerStateRef.current;
    if (!left.activeVideoId) return;
    setJumpToTime({
      timestamp: left.currentTimestamp,
      videoId: left.activeVideoId,
      videoName: left.activeVideoName ?? undefined,
      offsetSec: left.offsetSec,
      autoPlay: false,
      fromSearch: false,
      reqId: Date.now() + Math.random(),
    });
  };

  const handleStartOver = (v: VideoFile) => {
    if (refuseWhileLocked()) return;
    startOverByHand(v);
    setGlobalFocusTime(v.startTime);
    setJumpToTime({
      timestamp: v.startTime,
      videoId: v.id,
      videoName: v.name,
      offsetSec: 0,
      autoPlay: true,
      fromSearch: false,
      reqId: Date.now() + Math.random(),
    });
  };

  const handleSelectNonStitchedMedia = useCallback(
    (v: VideoFile, clickedOffsetSec?: number) => {
      if (refuseWhileLocked()) return;
      const offsetSec = clickedOffsetSec || resumeOffsetFor(v);
      setViewMode("player");
      setFolderFilterContext(null);
      const safeOffset =
        v.refined && v.duration > 0 ? Math.min(Math.max(0, v.duration - 0.1), offsetSec) : offsetSec;
      const targetTs = v.startTime + safeOffset * 1000;
      setTimeRange((prevRange) => {
        const vEnd = v.startTime + getMediaDurationMs(v, pictureDuration);
        if (!prevRange || v.startTime < prevRange.start || vEnd > prevRange.end) {
          return {
            start: Math.min(prevRange?.start ?? v.startTime, getStartOfDay(v.startTime)),
            end: Math.max(prevRange?.end ?? vEnd, getEndOfDay(vEnd)),
          };
        }
        return prevRange;
      });
      setActivePlayingVideo(v);
      setLastViewedVideoId(v.id);
      setLastPlayedVideoName(v.name);
      setStartPaused(false);
      setGlobalFocusTime(targetTs);
      setJumpToTime({
        timestamp: targetTs,
        videoId: v.id,
        videoName: v.name,
        offsetSec: safeOffset,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
    },
    [pictureDuration]
  );

  useEffect(() => {
    if (highlightDriveAuth) {
      const timer = setTimeout(() => {
        setHighlightDriveAuth(false);
      }, 120000); // Clear after 2 minutes
      return () => clearTimeout(timer);
    }
  }, [highlightDriveAuth]);

  const handleToggleExclude = (video: VideoFile) => {
    if (refuseWhileLocked()) return;
    setVideos((prev) => {
      const nextExcluded = !video.excluded;
      const newVids = prev.map((v) =>
        v.id === video.id ? { ...v, excluded: nextExcluded } : v,
      );
      videosRef.current = newVids;
      updateCachedMetadata(video.id, { excluded: nextExcluded });
      return newVids;
    });
  };

  const handleRelinkVideo = (videoId: string, newFile: File) => {
    if (refuseWhileLocked()) return;
    setVideos((prev) =>
      prev.map((v) => {
        if (v.id === videoId) {
          return {
            ...v,
            file: newFile,
            name: newFile.name,
            size: newFile.size,
            lastModified: newFile.lastModified || v.lastModified,
            excluded: false,
          };
        }
        return v;
      }),
    );
    videosRef.current = videosRef.current.map((v) => {
      if (v.id === videoId) {
        return {
          ...v,
          file: newFile,
          name: newFile.name,
          size: newFile.size,
          lastModified: newFile.lastModified || v.lastModified,
          excluded: false,
        };
      }
      return v;
    });
  };

  // Track active playing flag or flag group, plus prior view state for clean Cancel restoration
  const previousViewStateRef = useRef<{
    videos: VideoFile[];
    activePlayingVideo: VideoFile | null;
    activeAlbum: Album | null;
    timeRange: { start: number; end: number } | null;
    viewMode: "player" | "list" | "thumbnails" | "albums" | "settings" | "sessions" | "map" | "cinema";
    forceContinuousPlay: boolean;
    resumeTimestampMs: number;
  } | null>(null);

  const [activeFlagPlayback, setActiveFlagPlayback] = useState<{
    flags: SavedFlag[];
    currentIndex: number;
    activeFlag: SavedFlag;
    totalFlags: number;
  } | null>(null);

  const [realtimeFlagState, setRealtimeFlagState] = useState<{
    activeFlagId: string;
    flagElapsedSec: number;
    flagProgress: number;
    currentIndex: number;
    totalFlags: number;
    loopElapsedSec: number;
    loopTotalSec: number;
    loopProgress: number;
  } | null>(null);

  // Pre-compiled O(1) matcher for active album directories (avoids 114k x 116 regex storms!)
  const activeAlbumMatcher = useMemo(() => {
    const dirs = activeAlbum?.directories;
    if (!dirs || dirs.length === 0) return null;
    return compileAlbumEntryMatcher(dirs);
  }, [activeAlbum?.directories]);

  // Precomputed Set of normalized folder/file entries that have at least one loaded media item
  // Replaces calling videos.some(doesMediaMatchAlbumEntry) inline for every chip on every App render!
  const scannedDirNormSet = useMemo(() => {
    const matched = new Set<string>();
    if (!activeAlbumMatcher || videos.length === 0) return matched;
    for (let i = 0; i < videos.length; i++) {
      collectMatchedAlbumEntriesForVideo(videos[i], activeAlbumMatcher, matched);
      if (matched.size >= activeAlbumMatcher.exactSet.size) break;
    }
    return matched;
  }, [videos, activeAlbumMatcher]);

  // All videos in active album scope (O(N * pathDepth) via compiled hash matcher, zero redundant copies!)
  const allAlbumVideos = useMemo(() => {
    // When isolated Flag Playback is active, preserve all stitched flag segments (photos & videos) intact
    if (activeFlagPlayback) {
      return videos;
    }

    const currentIncludePhotos = activeAlbum
      ? activeAlbum.includePhotos !== undefined
        ? activeAlbum.includePhotos
        : false
      : includePhotos;
    const currentIncludeVideos = activeAlbum
      ? activeAlbum.includeVideos !== undefined
        ? activeAlbum.includeVideos
        : true
      : includeVideos;

    const checkDir = Boolean(activeAlbum && !isMobileView && activeAlbumMatcher && activeAlbumMatcher.entries.length > 0);
    const checkMobile = Boolean(activeAlbum && isMobileView);
    const targetAlbumId = activeAlbum?.id;

    // Fast single pass: skip allocating a new array if every item matches
    let out: VideoFile[] | null = null;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      const isPic = FAST_PHOTO_EXT_RE.test(v.file?.name || v.name || "");
      let keep = isPic ? currentIncludePhotos : currentIncludeVideos;
      if (keep && checkMobile) {
        keep = (v as any).albumId === targetAlbumId;
      } else if (keep && checkDir && activeAlbumMatcher) {
        keep = doesVideoMatchCompiledEntries(v, activeAlbumMatcher);
      }
      if (!keep) {
        if (out === null) {
          out = videos.slice(0, i);
        }
      } else if (out !== null) {
        out.push(v);
      }
    }

    return out === null ? videos : out;
  }, [videos, activeAlbum, activeAlbumMatcher, includePhotos, includeVideos, isMobileView, activeFlagPlayback]);

  // All loaded media (videos + any scanned photos) in active album scope for Thumbnail Grid browsing
  const allAlbumMediaForThumbnails = useMemo(() => {
    if (!activeAlbum) return videos;
    const currentIncludePhotos = activeAlbum.includePhotos !== undefined ? activeAlbum.includePhotos : false;
    const currentIncludeVideos = activeAlbum.includeVideos !== undefined ? activeAlbum.includeVideos : true;
    // Reuse allAlbumVideos directly when both photos & videos are included (saves full 114k pass!)
    if (!activeFlagPlayback && currentIncludePhotos && currentIncludeVideos) {
      return allAlbumVideos;
    }
    const targetAlbumId = activeAlbum.id;
    let out: VideoFile[] | null = null;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      let keep = true;
      if (isMobileView) {
        keep = (v as any).albumId === targetAlbumId;
      } else if (activeAlbum.isMapCollection) {
        keep = true;
      } else if (activeAlbumMatcher && activeAlbumMatcher.entries.length > 0) {
        keep = doesVideoMatchCompiledEntries(v, activeAlbumMatcher);
      } else {
        keep = false;
      }
      if (!keep) {
        if (out === null) out = videos.slice(0, i);
      } else if (out !== null) {
        out.push(v);
      }
    }
    return out === null ? videos : out;
  }, [videos, activeAlbum, activeAlbumMatcher, isMobileView, activeFlagPlayback, allAlbumVideos]);

  const isEntireAlbumRange = useMemo(() => {
    if (!timeRange || allAlbumMediaForThumbnails.length === 0) return true;
    const arr = allAlbumMediaForThumbnails;
    // Fast O(1) bounds check when sorted ascending by startTime (typical for 100k+ albums)
    const first = arr[0];
    const last = arr[arr.length - 1];
    if (arr.length > 2000 && first.startTime <= last.startTime) {
      const end = last.startTime + (last.duration ? last.duration * 1000 : 2000);
      return timeRange.start <= first.startTime && timeRange.end >= end;
    }
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v.excluded) continue;
      if (v.startTime < min) min = v.startTime;
      const end = v.startTime + (v.duration ? v.duration * 1000 : 2000);
      if (end > max) max = end;
    }
    if (!isFinite(min) || !isFinite(max)) return true;
    return timeRange.start <= min && timeRange.end >= max;
  }, [timeRange, allAlbumMediaForThumbnails]);

  // Player view videos (Footage Scrub): excludes videos where v.excluded === true without copying when none excluded
  const unfilteredActiveVideos = useMemo(() => {
    let out: VideoFile[] | null = null;
    for (let i = 0; i < allAlbumVideos.length; i++) {
      const v = allAlbumVideos[i];
      if (v.excluded) {
        if (out === null) out = allAlbumVideos.slice(0, i);
      } else if (out !== null) {
        out.push(v);
      }
    }
    return out === null ? allAlbumVideos : out;
  }, [allAlbumVideos]);

  const perfInspectorSnapshotRef = useRef({
    version: appDisplayVersion,
    viewMode,
    activeAlbumName: activeAlbum?.name || null,
    totalVideos: unfilteredActiveVideos.length,
    allAlbumVideosCount: allAlbumVideos.length,
    corruptFilesCount: corruptFiles.length,
    editedVideosCount: editedVideos.length,
    isScanningDirs,
    backgroundRunning: backgroundProgress.isRunning,
    backgroundMessage: backgroundProgress.message,
    timeRange,
    activeVideoId: activePlayingVideo?.id || null,
    searchQuery,
    isTimelineFiltered,
    isAppFullscreen,
  });
  perfInspectorSnapshotRef.current = {
    version: appDisplayVersion,
    viewMode,
    activeAlbumName: activeAlbum?.name || null,
    totalVideos: unfilteredActiveVideos.length,
    allAlbumVideosCount: allAlbumVideos.length,
    corruptFilesCount: corruptFiles.length,
    editedVideosCount: editedVideos.length,
    isScanningDirs,
    backgroundRunning: backgroundProgress.isRunning,
    backgroundMessage: backgroundProgress.message,
    timeRange,
    activeVideoId: activePlayingVideo?.id || null,
    searchQuery,
    isTimelineFiltered,
    isAppFullscreen,
  };

  useEffect(() => {
    registerAppPerformanceInspector(() => {
      const snap = perfInspectorSnapshotRef.current;
      const cacheEntries = Object.values(albumVideosCacheRef.current || {}) as VideoFile[][];
      let cacheTotalItems = 0;
      for (let i = 0; i < cacheEntries.length; i++) {
        cacheTotalItems += cacheEntries[i]?.length || 0;
      }
      return {
        version: snap.version,
        viewMode: snap.viewMode,
        activeAlbum: snap.activeAlbumName,
        totalVideos: snap.totalVideos,
        allAlbumVideosCount: snap.allAlbumVideosCount,
        albumVideosCacheCount: cacheEntries.length,
        albumVideosCacheTotalItems: cacheTotalItems,
        corruptFilesCount: snap.corruptFilesCount,
        editedVideosCount: snap.editedVideosCount,
        isScanningDirs: snap.isScanningDirs,
        backgroundRunning: snap.backgroundRunning,
        backgroundMessage: snap.backgroundMessage,
        timeRange: snap.timeRange,
        currentTimestamp: getGlobalFocusTime(),
        activeVideoId: snap.activeVideoId,
        searchQuery: snap.searchQuery,
        isTimelineFiltered: snap.isTimelineFiltered,
        isAppFullscreen: snap.isAppFullscreen,
        isFullscreenPriorityActive: ThumbnailPrioritization.isFullscreenPriorityActive,
        scrubBarMode: safeLocalStorage.getItem("stitch_dvr_scrub_bar_mode"),
      };
    });
    return () => registerAppPerformanceInspector(null);
  }, []);

  // Settings that no handler here can refuse must not change what a locked player plays.
  const timelineAgeSearch = useFrozenWhile(isMainPlayerLocked, ageSearchConfig);
  const activeVideos = useMemo(() => {
    const ageSearchConfig = timelineAgeSearch;
    let list = unfilteredActiveVideos;

    if (activeFlagPlayback) {
      return list;
    }

    if (daypartFilter !== "all") {
      list = list.filter((v) => isVideoMatchingDaypart(v, daypartFilter));
    }

    if (isTimelineFiltered) {
      const hasTextQuery = !!(searchQuery && searchQuery.trim());
      const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

      if (hasTextQuery || isAgeSearchActive) {
        list = list.filter((v) => {
          let matchesText = true;
          if (hasTextQuery) {
            matchesText = isVideoMatchingSearch(v, searchQuery).matches;
          }
          let matchesAge = true;
          if (isAgeSearchActive) {
            matchesAge = evaluateAgeSearchForTimestamp(v.startTime, ageClockSubjects, ageSearchConfig, v.duration || 0).isMatch;
          }
          return matchesText && matchesAge;
        });
      }
    }

    return list;
  }, [unfilteredActiveVideos, daypartFilter, searchQuery, isTimelineFiltered, timelineAgeSearch, ageClockSubjects, activeFlagPlayback]);

  // When timeline filtering is active, automatically synchronize timeRange and active media to new search/age criteria
  useEffect(() => {
    if (!isTimelineFiltered || activeFlagPlayback || isMainPlayerLocked) return;

    const hasTextQuery = !!(searchQuery && searchQuery.trim());
    const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

    if (hasTextQuery || isAgeSearchActive) {
      if (activeVideos.length > 0) {
        const sorted = [...activeVideos].sort((a, b) => a.startTime - b.startTime);
        const minTime = sorted[0].startTime;
        const maxTime =
          sorted[sorted.length - 1].startTime +
          Math.max((sorted[sorted.length - 1].duration || 2) * 1000, 1000);
        const newTimeRange = {
          start: getStartOfDay(minTime),
          end: getEndOfDay(maxTime),
        };
        setTimeRange(newTimeRange);
        timeRangeRef.current = newTimeRange;

        // If the currently playing video is not among activeVideos, automatically jump to the first matching video
        const isCurrentInActive =
          activePlayingVideo && activeVideos.some((v) => v.id === activePlayingVideo.id);
        if (!isCurrentInActive && sorted.length > 0) {
          const firstVid = sorted[0];
          setActivePlayingVideo(firstVid);
          setLastViewedVideoId(firstVid.id);
          setLastPlayedVideoName(firstVid.name);
          setJumpToTime({
            timestamp: firstVid.startTime,
            videoId: firstVid.id,
            videoName: firstVid.name,
            reqId: Date.now() + Math.random(),
            autoPlay: true,
            fromSearch: true,
          });
        }
      }
    }
  }, [isTimelineFiltered, activeVideos, searchQuery, ageSearchConfig, ageClockSubjects, isMainPlayerLocked]);

  const handleSearchQueryChange = useCallback(
    (newQuery: string) => {
      // The search changes what the player plays only while it filters the timeline.
      if (isTimelineFiltered && refuseWhileLocked()) return;
      setSearchQuery(newQuery);
    },
    [isTimelineFiltered],
  );

  const handleActiveVideoChange = useCallback((vid: VideoFile | null) => {
    setActivePlayingVideo(vid);
    if (vid) {
      setLastViewedVideoId(vid.id);
      setLastPlayedVideoName(vid.name);
    }
  }, []);

  const handleDaypartFilterChange = useCallback(
    (nextDaypart: DaypartFilter) => {
      if (refuseWhileLocked()) return;
      setDaypartFilter(nextDaypart);

      if (nextDaypart !== "all") {
        let nextActive = unfilteredActiveVideos.filter((v) =>
          isVideoMatchingDaypart(v, nextDaypart),
        );
        if (isTimelineFiltered) {
          const hasTextQuery = !!(searchQuery && searchQuery.trim());
          const isAgeSearchActive =
            ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;
          if (hasTextQuery || isAgeSearchActive) {
            nextActive = nextActive.filter((v) => {
              const matchesText = hasTextQuery
                ? isVideoMatchingSearch(v, searchQuery).matches
                : true;
              const matchesAge = isAgeSearchActive
                ? evaluateAgeSearchForTimestamp(
                    v.startTime,
                    ageClockSubjects,
                    ageSearchConfig,
                    v.duration || 0,
                  ).isMatch
                : true;
              return matchesText && matchesAge;
            });
          }
        }

        const currentMatches =
          activePlayingVideo &&
          nextActive.some((v) => v.id === activePlayingVideo.id);
        if (!currentMatches && nextActive.length > 0) {
          const activeRange = timeRangeRef.current || timeRange;
          const inRange = (
            activeRange && !isTimelineFiltered
              ? nextActive.filter((v) => {
                  const vEnd =
                    v.startTime + (v.duration ? v.duration * 1000 : 2000);
                  return (
                    v.startTime <= activeRange.end && vEnd >= activeRange.start
                  );
                })
              : nextActive
          ).sort((a, b) => a.startTime - b.startTime);

          const targetVid = inRange[0];
          if (targetVid) {
            setActivePlayingVideo(targetVid);
            setLastViewedVideoId(targetVid.id);
            setLastPlayedVideoName(targetVid.name);
            setGlobalFocusTime(targetVid.startTime);
            setJumpToTime({
              timestamp: targetVid.startTime,
              videoId: targetVid.id,
              videoName: targetVid.name,
              reqId: Date.now() + Math.random(),
              fromSearch: false,
            });
          }
        }
      }
    },
    [
      unfilteredActiveVideos,
      isTimelineFiltered,
      searchQuery,
      ageSearchConfig,
      ageClockSubjects,
      activePlayingVideo,
      timeRange,
    ],
  );

  const handleToggleTimelineFiltered = useCallback(
    (filtered: boolean) => {
      if (refuseWhileLocked()) return;
      setIsTimelineFiltered(filtered);
      if (!filtered) {
        // Stay on currently active media but restore the rest of the timeline
        if (activePlayingVideo) {
          setJumpToTime(activePlayingVideo.startTime);
        }
      } else {
        const hasTextQuery = !!(searchQuery && searchQuery.trim());
        const isAgeSearchActive = ageSearchConfig.enabled && ageSearchConfig.ranges.length > 0;

        if (hasTextQuery || isAgeSearchActive) {
          const matching = unfilteredActiveVideos.filter((v) => {
            if (daypartFilter !== "all" && !isVideoMatchingDaypart(v, daypartFilter)) {
              return false;
            }
            let matchesText = true;
            if (hasTextQuery) {
              matchesText = isVideoMatchingSearch(v, searchQuery).matches;
            }
            let matchesAge = true;
            if (isAgeSearchActive) {
              matchesAge = evaluateAgeSearchForTimestamp(v.startTime, ageClockSubjects, ageSearchConfig, v.duration || 0).isMatch;
            }
            return matchesText && matchesAge;
          });
          if (matching.length > 0) {
            const sorted = [...matching].sort((a, b) => a.startTime - b.startTime);
            const minTime = sorted[0].startTime;
            const maxTime =
              sorted[sorted.length - 1].startTime +
              (sorted[sorted.length - 1].duration || 2) * 1000;
            const newTimeRange = {
              start: getStartOfDay(minTime),
              end: getEndOfDay(maxTime),
            };
            setTimeRange(newTimeRange);
            timeRangeRef.current = newTimeRange;
          }
        }
      }
    },
    [activePlayingVideo, daypartFilter, searchQuery, unfilteredActiveVideos, ageSearchConfig, ageClockSubjects],
  );

  // Filter videos for summary panel and player timeline
  const currentViewVideos = useMemo(() => {
    if (isTimelineFiltered) {
      return activeVideos;
    }
    return timeRange
      ? activeVideos.filter((v) => {
          const videoEnd = v.startTime + v.duration * 1000;
          return v.startTime <= timeRange.end && videoEnd >= timeRange.start;
        })
      : activeVideos;
  }, [timeRange, activeVideos, isTimelineFiltered]);

  const viewStats = useMemo(() => {
    return currentViewVideos.reduce(
      (acc, v) => {
        acc.size += v.size;
        acc.duration += v.duration;
        return acc;
      },
      { size: 0, duration: 0 },
    );
  }, [currentViewVideos]);

  const handleSaveCombinedVideo = () => {
    if (currentViewVideos.length === 0) {
      console.log("No videos in current view to combine.");
      return;
    }

    // Check if absolute paths are available
    let basePath = "";
    if (
      !currentViewVideos[0].absolutePath &&
      currentViewVideos[0].file.webkitRelativePath
    ) {
      const input = safePrompt(
        "Enter absolute path of folder collection to proceed. (e.g. C:\\Videos\\My Trip)",
      );
      if (!input) return;
      basePath = input.replace(/\\$/, "") + "\\";
    }

    const firstDate = new Date(currentViewVideos[0].startTime)
      .toISOString()
      .split("T")[0];

    let batContent = `@echo off\nSETLOCAL EnableDelayedExpansion\n`;
    batContent += `echo Creating file list...\n`;
    currentViewVideos.forEach((v, index) => {
      let path = "";
      if (v.absolutePath) {
        path = v.absolutePath;
      } else {
        const relPath = (
          v.file.webkitRelativePath || v.file.name
        ).replace(/\//g, "\\");
        path = `${basePath}${relPath}`;
      }
      // Escape special characters for Windows Batch echo commands without parenthesis environment
      const escapedPath = path
        .replace(/%/g, "%%")
        .replace(/\^/g, "^^")
        .replace(/&/g, "^&")
        .replace(/</g, "^<")
        .replace(/>/g, "^>")
        .replace(/\|/g, "^|");

      const redirectOp = index === 0 ? ">" : ">>";
      batContent += `echo file '${escapedPath}' ${redirectOp} "%~dp0files_list.txt"\n`;
    });
    batContent += `\necho Combining videos using FFmpeg...\n`;
    batContent += `ffmpeg -y -f concat -safe 0 -i "%~dp0files_list.txt" -c copy "%~dp0CombinedVideo-${firstDate}.mp4"\n`;
    batContent += `echo Done!\npause\n`;

    const blob = new Blob([batContent], {
      type: "application/bat",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CreateVideo-${firstDate}.bat`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Silent non-destructive hydrator so cross-album flags can load files directly into cache
  // without tearing down the player UI or opening full-screen album loading modals.
  const hydrateAlbumsForFlags = useCallback(async (flagsToHydrate: SavedFlag[]) => {
    const missingDrives = new Set<string>();
    const nativeDesktop = isTauriDesktop();

    const poolForCheck: VideoFile[] = [
      ...videosRef.current.filter((v) => !(v as any).flagId),
      ...(previousViewStateRef.current?.videos || []),
    ];
    const initialCheck = buildStitchedPlaylistForFlags(
      flagsToHydrate,
      albumVideosCacheRef.current,
      poolForCheck,
      pictureDuration
    );
    if (initialCheck.missingFlags.length === 0) {
      return { missingDrives: [] as string[] };
    }

    const albumsToHydrate = new Map<string, Album>();
    const looseDirsToHydrate = new Map<string, string[]>();

    for (const mf of initialCheck.missingFlags) {
      const parentAlbum = resolveFlagParentAlbum(mf, albums);
      if (parentAlbum) {
        albumsToHydrate.set(parentAlbum.id, parentAlbum);
      } else {
        const dirs = Array.from(
          new Set([
            ...(mf.directoryPaths || []),
            ...(mf.directoryNames || []),
            ...((mf.mediaFiles || [])
              .map((m) => m.directoryPath || m.folderPath)
              .filter(Boolean) as string[]),
          ])
        );
        if (dirs.length > 0) {
          looseDirsToHydrate.set(`__flag_dirs_${mf.id}`, dirs);
        }
      }
    }

    const hydrateDirsList = async (cacheKey: string, dirs: string[], albumName?: string, mobileAlbumId?: string) => {
      if (albumVideosCacheRef.current[cacheKey]?.length > 0) {
        // Also ensure photos are present if needed; if cached videos exist without photos, re-scan
        const hasAllFlagMedia = initialCheck.missingFlags
          .filter((f) => f.albumId === cacheKey || (albumName && f.albumName === albumName))
          .every((f) =>
            (f.mediaFiles || []).every((mf) =>
              albumVideosCacheRef.current[cacheKey].some(
                (v) => v.id === mf.id || v.name.toLowerCase() === mf.name.toLowerCase()
              )
            )
          );
        if (hasAllFlagMedia) return;
      }

      if (isMobileView && mobileAlbumId) {
        try {
          const mobileFiles = await getMobileFiles(mobileAlbumId);
          if (mobileFiles.length > 0) {
            const scanned = await scanFiles(mobileFiles, () => {}, true, albumName || "Album", pictureDuration, true, undefined, false);
            scanned.forEach((v) => { (v as any).albumId = mobileAlbumId; });
            albumVideosCacheRef.current[cacheKey] = scanned;
          }
        } catch (err) {
          console.warn("Mobile flag album hydration failed:", err);
        }
        return;
      }

      const collectedFiles: File[] = [];
      if (nativeDesktop) {
        try {
          const entries = await scanNativePaths(dirs, true, true, true);
          collectedFiles.push(...entries.map(createNativeFileProxy));
        } catch (err) {
          console.warn("Native desktop flag hydration failed:", err);
        }
      } else {
        for (const dir of dirs) {
          const driveMatch = dir.trim().match(/^([A-Za-z]):/);
          let handle: any = null;
          if (driveMatch) {
            const dl = driveMatch[1].toUpperCase();
            try {
              handle = await resolveAbsoluteFolderHandle(dir, { promptIfNeeded: false, timeoutMs: 4000 });
            } catch {
              missingDrives.add(dl);
              continue;
            }
            if (!handle) {
              missingDrives.add(dl);
              continue;
            }
          } else {
            handle = await findDirectoryHandle(dir);
            if (handle) {
              const perm = await queryHandlePermissionSafe(handle, 800);
              if (perm !== "granted") handle = null;
            }
          }
          if (handle) {
            try {
              const files = await scanDirHandle(handle, () => {}, true, true, () => {}, dir);
              collectedFiles.push(...files);
            } catch (err) {
              console.warn(`Flag hydration directory scan error for "${dir}":`, err);
            }
          }
        }
      }

      if (collectedFiles.length > 0) {
        const scanned = await scanFiles(
          collectedFiles,
          () => {},
          true,
          albumName,
          pictureDuration,
          true,
          undefined,
          false
        );
        if (scanned.length > 0) {
          const existing = albumVideosCacheRef.current[cacheKey] || [];
          const mergedMap = new Map<string, VideoFile>();
          existing.forEach((v) => mergedMap.set(v.id, v));
          scanned.forEach((v) => mergedMap.set(v.id, v));
          const merged = Array.from(mergedMap.values()).sort((a, b) => a.startTime - b.startTime);
          albumVideosCacheRef.current[cacheKey] = merged;
        }
      }
    };

    for (const album of albumsToHydrate.values()) {
      await hydrateDirsList(album.id, album.directories || [], album.name, album.id);
    }
    for (const [cacheKey, dirs] of looseDirsToHydrate.entries()) {
      await hydrateDirsList(cacheKey, dirs);
    }

    return { missingDrives: Array.from(missingDrives).sort() };
  }, [albums, isMobileView, pictureDuration]);

  const handleCancelFlagPlayback = useCallback(() => {
    if (refuseWhileLocked()) return;
    setActiveFlagPlayback(null);
    setRealtimeFlagState(null);

    if (previousViewStateRef.current) {
      const prev = previousViewStateRef.current;
      previousViewStateRef.current = null;

      setVideos(prev.videos);
      videosRef.current = prev.videos;
      setTimeRange(prev.timeRange);
      timeRangeRef.current = prev.timeRange;
      setActivePlayingVideo(prev.activePlayingVideo);
      setActiveAlbum(prev.activeAlbum);
      activeAlbumIdRef.current = prev.activeAlbum?.id || null;
      setViewMode(prev.viewMode);
      setForceContinuousPlay(false);
      setStartPaused(true);

      const targetVid = prev.activePlayingVideo || prev.videos[0] || null;
      const resumeTs = prev.resumeTimestampMs || targetVid?.startTime || 0;
      if (targetVid) {
        const clampedTs = Math.max(
          targetVid.startTime,
          Math.min(targetVid.startTime + (targetVid.duration || 0) * 1000, resumeTs)
        );
        const offsetSec = Math.max(0, (clampedTs - targetVid.startTime) / 1000);
        setJumpToTime({
          timestamp: clampedTs,
          videoId: targetVid.id,
          videoName: targetVid.name,
          offsetSec,
          reqId: Date.now() + Math.random(),
          autoPlay: false,
          fromSearch: false,
        });
        setGlobalFocusTime(clampedTs);
      }
    } else {
      setForceContinuousPlay(false);
      setStartPaused(true);
      if (albumLruOrderRef.current.length > 0) {
        const lastAlbumId = albumLruOrderRef.current[0];
        const cachedVids = albumVideosCacheRef.current[lastAlbumId];
        const albumObj = albums.find((a) => a.id === lastAlbumId);
        if (cachedVids && cachedVids.length > 0 && albumObj) {
          setActiveAlbum(albumObj);
          activeAlbumIdRef.current = albumObj.id;
          setVideos(cachedVids);
          videosRef.current = cachedVids;
          const minTime = cachedVids[0].startTime;
          const maxTime =
            cachedVids[cachedVids.length - 1].startTime +
            (cachedVids[cachedVids.length - 1].duration || 0) * 1000;
          setTimeRange({ start: minTime, end: maxTime });
          timeRangeRef.current = { start: minTime, end: maxTime };
          setActivePlayingVideo(cachedVids[0]);
          setJumpToTime({
            timestamp: minTime,
            videoId: cachedVids[0].id,
            offsetSec: 0,
            reqId: Date.now() + Math.random(),
            autoPlay: false,
            fromSearch: false,
          });
          setGlobalFocusTime(minTime);
          return;
        }
      }
      setViewMode("albums");
    }
  }, [albums]);

  const handleScrubFlag = useCallback((flag: SavedFlag, targetOffsetSec: number) => {
    if (refuseWhileLocked()) return;
    // 1. Check if flag's segments are loaded in stitched flag playback
    const flagSegments = videosRef.current.filter((v) => (v as any).flagId === flag.id);
    if (flagSegments.length > 0) {
      let accumulatedSec = 0;
      let targetSegment = flagSegments[0];
      let offsetWithinSegment = 0;

      for (const seg of flagSegments) {
        const segDur = seg.duration || 0;
        if (accumulatedSec + segDur >= targetOffsetSec || seg === flagSegments[flagSegments.length - 1]) {
          targetSegment = seg;
          offsetWithinSegment = Math.max(0, targetOffsetSec - accumulatedSec);
          break;
        }
        accumulatedSec += segDur;
      }

      const targetTimestamp = targetSegment.startTime + offsetWithinSegment * 1000;
      setActivePlayingVideo(targetSegment);
      setLastViewedVideoId(targetSegment.id);
      setGlobalFocusTime(targetTimestamp);
      setJumpToTime({
        timestamp: targetTimestamp,
        videoId: targetSegment.id,
        videoName: targetSegment.name,
        offsetSec: offsetWithinSegment,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
      return;
    }

    // 2. Direct playback within an open album
    const targetTimestamp = flag.startMs + targetOffsetSec * 1000;
    const allVids = videosRef.current;
    const targetVid =
      allVids.find(
        (v) =>
          targetTimestamp >= v.startTime &&
          targetTimestamp < v.startTime + Math.max((v.duration || 0) * 1000, 1000)
      ) ||
      allVids.find((v) => Math.abs(v.startTime - targetTimestamp) < 15000) ||
      allVids[0];

    if (targetVid) {
      const offsetSec = Math.max(0, (targetTimestamp - targetVid.startTime) / 1000);
      setActivePlayingVideo(targetVid);
      setLastViewedVideoId(targetVid.id);
      setGlobalFocusTime(targetTimestamp);
      setJumpToTime({
        timestamp: targetTimestamp,
        videoId: targetVid.id,
        videoName: targetVid.name,
        offsetSec,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
    }
  }, []);

  const activeFlagProgress = useMemo(() => {
    if (realtimeFlagState) return realtimeFlagState.flagProgress;
    if (!activeFlagPlayback?.activeFlag) return 0;
    const f = activeFlagPlayback.activeFlag;
    const curTime = activePlayingVideo ? activePlayingVideo.startTime : getGlobalFocusTime();
    const elapsed = Math.max(0, Math.min(f.duration, (curTime - f.startMs) / 1000));
    return f.duration > 0 ? elapsed / f.duration : 0;
  }, [realtimeFlagState, activeFlagPlayback, activePlayingVideo]);

  const activeFlagElapsedSec = useMemo(() => {
    if (realtimeFlagState) return realtimeFlagState.flagElapsedSec;
    if (!activeFlagPlayback?.activeFlag) return 0;
    const f = activeFlagPlayback.activeFlag;
    const curTime = activePlayingVideo ? activePlayingVideo.startTime : getGlobalFocusTime();
    return Math.max(0, Math.min(f.duration, (curTime - f.startMs) / 1000));
  }, [realtimeFlagState, activeFlagPlayback, activePlayingVideo]);

  const handleOpenAlbumById = useCallback(async (albumId: string, focusTimeMs?: number) => {
    const targetAlbum = albums.find((a) => a.id === albumId);
    if (targetAlbum) {
      if (isFlagsOpen && !isRightPanelPinned) {
        setIsFlagsOpen(false);
      }
      await handleOpenAlbum(targetAlbum, focusTimeMs);
    }
  }, [albums, handleOpenAlbum, isFlagsOpen, isRightPanelPinned]);

  // Unified stitched flag playback starter (used for BOTH Play single flag and Stitch & Play multiple flags)
  const startFlagPlayback = useCallback(async (rawFlags: SavedFlag[], loop = false) => {
    if (refuseWhileLocked()) return false;
    if (!rawFlags || rawFlags.length === 0) return false;

    const sortedFlags = [...rawFlags].sort((a, b) => a.startMs - b.startMs);

    // Save prior view/album state ONLY once on entry so switching flags inside Flag Playback
    // still preserves the user's true original workspace for Cancel!
    const snapshotSavedHere = !previousViewStateRef.current;
    if (snapshotSavedHere) {
      previousViewStateRef.current = {
        videos: [...videosRef.current],
        activePlayingVideo,
        activeAlbum,
        timeRange: timeRangeRef.current ? { ...timeRangeRef.current } : null,
        viewMode,
        forceContinuousPlay,
        resumeTimestampMs: getGlobalFocusTime(),
      };
    }

    // Cache current active album before entering flag-isolated mode
    if (activeAlbum && videosRef.current.length > 0 && !(videosRef.current[0] as any)?.flagId) {
      cacheAlbumLru(activeAlbum.id, videosRef.current);
    }

    // Hydrate any unopened albums / folders referenced by selected flags silently into cache
    const { missingDrives } = await hydrateAlbumsForFlags(sortedFlags);

    // Build pool including previous real album files (critical if already in flag-isolated mode)
    const originalPoolVideos = [
      ...videosRef.current.filter((v) => !(v as any).flagId),
      ...(previousViewStateRef.current?.videos || []).filter((v) => !(v as any).flagId),
    ];

    const { stitchedVideos, includedFlags, timeRange: scaledRange } = buildStitchedPlaylistForFlags(
      sortedFlags,
      albumVideosCacheRef.current,
      originalPoolVideos,
      pictureDuration
    );

    if (stitchedVideos.length === 0) {
      if (snapshotSavedHere) {
        previousViewStateRef.current = null;
      }
      if (missingDrives.length > 0) {
        setHighlightDriveAuth(true);
        safeAlert(
          `Unable to load flag media because Drive ${missingDrives.map((d) => `${d}:`).join(", ")} is not authorized in this browser session. Re-authorize the drive in Albums and try again.`
        );
      } else {
        safeAlert(
          "Could not locate the media file(s) for the selected flag(s). Try opening the parent album first to re-index its folders."
        );
      }
      return false;
    }

    // Enter Flag Playback mode cleanly
    setActiveAlbum(null);
    activeAlbumIdRef.current = null;
    setRealtimeFlagState(null);
    setActiveFlagPlayback({
      flags: includedFlags,
      currentIndex: 0,
      activeFlag: includedFlags[0],
      totalFlags: includedFlags.length,
    });

    setVideos(stitchedVideos);
    videosRef.current = stitchedVideos;
    setTimeRange(scaledRange);
    timeRangeRef.current = scaledRange;

    const firstVid = stitchedVideos[0];
    setForceContinuousPlay(loop);
    setActivePlayingVideo(firstVid);
    setStartPaused(false);
    setJumpToTime({
      timestamp: firstVid.startTime,
      videoId: firstVid.id,
      videoName: firstVid.name,
      offsetSec: 0,
      reqId: Date.now() + Math.random(),
      autoPlay: true,
      fromSearch: false,
    });
    setGlobalFocusTime(firstVid.startTime);

    setViewMode("player");
    if (!isRightPanelPinned) {
      setIsFlagsOpen(false);
    }
    return true;
  }, [
    albums,
    pictureDuration,
    hydrateAlbumsForFlags,
    cacheAlbumLru,
    activePlayingVideo,
    activeAlbum,
    viewMode,
    forceContinuousPlay,
    isRightPanelPinned,
  ]);

  // "Play Flag": ALWAYS isolates and loads strictly this flag's 3s point or custom range
  const handlePlaySingleFlag = useCallback(async (flag: SavedFlag, loop = false) => {
    await startFlagPlayback([flag], loop);
  }, [startFlagPlayback]);

  // "Stitch & Play": Isolates and plays all selected flags chronologically
  const handlePlayStitchedFlags = useCallback(async (selectedFlags: SavedFlag[], loop = true) => {
    await startFlagPlayback(selectedFlags, loop);
  }, [startFlagPlayback]);

  // "Open in Album": Exits flag-isolated mode and opens the full parent album jumped to the flag in-place
  const handleOpenFlagInAlbum = useCallback(async (flag: SavedFlag) => {
    if (refuseWhileLocked()) return;
    const prevSnapshot = previousViewStateRef.current;
    const targetAlbum = resolveFlagParentAlbum(flag, albums);

    // Clear isolated flag state before jumping into full album context
    setActiveFlagPlayback(null);
    setRealtimeFlagState(null);
    setForceContinuousPlay(false);
    previousViewStateRef.current = null;

    if (!targetAlbum) {
      // Fallback for loose files without an album: restore prior real media list if it has the file
      const candidateList = [
        ...videosRef.current.filter((v) => !(v as any).flagId),
        ...(prevSnapshot?.videos || []).filter((v) => !(v as any).flagId),
      ];
      if (candidateList.length > 0) {
        setVideos(candidateList);
        videosRef.current = candidateList;
        const targetVid =
          candidateList.find(
            (v) => flag.startMs >= v.startTime && flag.startMs < v.startTime + Math.max((v.duration || 0) * 1000, 1000)
          ) ||
          candidateList.find((v) => Math.abs(v.startTime - flag.startMs) < 15000) ||
          candidateList[0];

        const minTime = candidateList[0].startTime;
        const last = candidateList[candidateList.length - 1];
        const maxTime = last.startTime + getMediaDurationMs(last, pictureDuration);
        const restoredRange = prevSnapshot?.timeRange || { start: minTime, end: maxTime };
        const finalRange =
          flag.startMs < restoredRange.start || flag.startMs > restoredRange.end
            ? { start: Math.min(restoredRange.start, getStartOfDay(flag.startMs)), end: Math.max(restoredRange.end, getEndOfDay(flag.startMs)) }
            : restoredRange;
        setTimeRange(finalRange);
        timeRangeRef.current = finalRange;

        if (targetVid) {
          setActivePlayingVideo(targetVid);
          setLastViewedVideoId(targetVid.id);
          setLastPlayedVideoName(targetVid.name);
          setStartPaused(false);
          setJumpToTime({
            timestamp: flag.startMs,
            videoId: targetVid.id,
            videoName: targetVid.name,
            offsetSec: Math.max(0, (flag.startMs - targetVid.startTime) / 1000),
            reqId: Date.now() + Math.random(),
            autoPlay: true,
            fromSearch: false,
          });
          setGlobalFocusTime(flag.startMs);
        }
        setViewMode("player");
        if (!isRightPanelPinned) setIsFlagsOpen(false);
      } else {
        safeAlert("This flag does not have a linked album. Open the folder containing its media first.");
      }
      return;
    }

    // Fast path: if the target album is already open (or already cached with required media types),
    // restore/jump directly into the album without flashing the full-screen loading modal!
    const isCurrentlyStitched = Boolean((videosRef.current[0] as any)?.flagId);
    const cachedForTarget = albumVideosCacheRef.current[targetAlbum.id];
    const hasOpenTargetAlbum =
      !isCurrentlyStitched &&
      activeAlbum?.id === targetAlbum.id &&
      videosRef.current.length > 0;
    const canFastRestoreFromCache =
      !hasOpenTargetAlbum &&
      Boolean(cachedForTarget && cachedForTarget.length > 0) &&
      (targetAlbum.includePhotos === true ? cachedForTarget!.some((v) => isPhoto(v.file)) : true);

    if (hasOpenTargetAlbum || canFastRestoreFromCache) {
      const sourceList = hasOpenTargetAlbum ? videosRef.current : cachedForTarget!;
      const albumIncludePhotos = targetAlbum.includePhotos !== undefined ? targetAlbum.includePhotos : false;
      const albumIncludeVideos = targetAlbum.includeVideos !== undefined ? targetAlbum.includeVideos : true;
      setIncludePhotos(albumIncludePhotos);
      setIncludeVideos(albumIncludeVideos);
      setActiveAlbum(targetAlbum);
      activeAlbumIdRef.current = targetAlbum.id;
      if (!hasOpenTargetAlbum) {
        setVideos(sourceList);
        videosRef.current = sourceList;
      }

      const matchingVids = sourceList
        .filter((v) => {
          const isPic = isPhoto(v.file);
          if (isPic && !albumIncludePhotos && !flag.mediaFiles?.some((m) => m.isPhoto)) return false;
          if (!isPic && !albumIncludeVideos) return false;
          return isMobileView
            ? (v as any).albumId === targetAlbum.id
            : targetAlbum.directories.some((dir) => doesMediaMatchAlbumEntry(v, dir));
        })
        .sort((a, b) => a.startTime - b.startTime);

      const pool = matchingVids.length > 0 ? matchingVids : [...sourceList].sort((a, b) => a.startTime - b.startTime);
      const exact = findFlagVideo(flag, pool);
      const flagMs = exact?.timestampMs ?? flag.startMs;
      const targetVid =
        exact?.video ||
        pool.find(
          (v) => flag.startMs >= v.startTime && flag.startMs < v.startTime + Math.max((v.duration || 0) * 1000, 1000)
        ) ||
        pool.find((v) => Math.abs(v.startTime - flag.startMs) < 15000) ||
        pool[0];

      // Ensure photos included in the flag remain visible if album excluded photos by default
      if (flag.mediaFiles?.some((m) => m.isPhoto) && !albumIncludePhotos) {
        setIncludePhotos(true);
      }

      const minTime = pool[0]?.startTime ?? flagMs;
      const lastV = pool[pool.length - 1];
      const maxTime = lastV ? lastV.startTime + getMediaDurationMs(lastV, pictureDuration) : flagMs + 60000;
      const baseRange = hasOpenTargetAlbum && timeRangeRef.current ? timeRangeRef.current : { start: minTime, end: maxTime };
      const nextRange =
        flagMs < baseRange.start || flagMs > baseRange.end
          ? { start: Math.min(baseRange.start, minTime), end: Math.max(baseRange.end, maxTime) }
          : baseRange;

      setFolderFilterContext(null);
      setTimeRange(nextRange);
      timeRangeRef.current = nextRange;

      if (targetVid) {
        setActivePlayingVideo(targetVid);
        setLastViewedVideoId(targetVid.id);
        setLastPlayedVideoName(targetVid.name);
        setStartPaused(false);
        setJumpToTime({
          timestamp: flagMs,
          videoId: targetVid.id,
          videoName: targetVid.name,
          offsetSec: Math.max(0, (flagMs - targetVid.startTime) / 1000),
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
        setGlobalFocusTime(flagMs);
      }

      setViewMode("player");
      if (!isRightPanelPinned) {
        setIsFlagsOpen(false);
      }
      return;
    }

    // Full album load: wait until album scanning & timeline construction complete 100% before jumping!
    if (!isRightPanelPinned) {
      setIsFlagsOpen(false);
    }
    setViewMode("player");
    const opened = await handleOpenAlbum(targetAlbum, flag.startMs, { autoPlay: true, deferJump: true });
    if (opened) {
      const hasPhotoFlag = Boolean(flag.mediaFiles?.some((m) => m.isPhoto));
      const albumIncludePhotos = targetAlbum.includePhotos !== undefined ? targetAlbum.includePhotos : false;
      const albumIncludeVideos = targetAlbum.includeVideos !== undefined ? targetAlbum.includeVideos : true;
      if (hasPhotoFlag && !albumIncludePhotos) {
        setIncludePhotos(true);
      }

      const allScanned = videosRef.current;
      const matchingVids = allScanned
        .filter((v) => {
          const isPic = isPhoto(v.file);
          if (isPic && !albumIncludePhotos && !hasPhotoFlag) return false;
          if (!isPic && !albumIncludeVideos) return false;
          return isMobileView
            ? (v as any).albumId === targetAlbum.id
            : targetAlbum.directories.some((dir) => doesMediaMatchAlbumEntry(v, dir));
        })
        .sort((a, b) => a.startTime - b.startTime);

      const pool = matchingVids.length > 0 ? matchingVids : [...allScanned].sort((a, b) => a.startTime - b.startTime);
      const exact = findFlagVideo(flag, pool);
      const flagMs = exact?.timestampMs ?? flag.startMs;
      const targetVid =
        exact?.video ||
        (flag.mediaFiles && flag.mediaFiles.length > 0
          ? pool.find((v) =>
              flag.mediaFiles!.some(
                (mf) =>
                  mf.name === v.name &&
                  flag.startMs >= v.startTime - 2000 &&
                  flag.startMs <= v.startTime + Math.max((v.duration || 0) * 1000, 2000) + 2000
              )
            )
          : undefined) ||
        pool.find(
          (v) => flag.startMs >= v.startTime && flag.startMs < v.startTime + Math.max((v.duration || 0) * 1000, 1000)
        ) ||
        pool.find((v) => Math.abs(v.startTime - flag.startMs) < 15000) ||
        pool[0];

      if (pool.length > 0) {
        const minTime = Math.min(pool[0].startTime, flagMs);
        const lastV = pool[pool.length - 1];
        const maxTime = Math.max(
          lastV.startTime + getMediaDurationMs(lastV, pictureDuration),
          flagMs + 60000
        );
        const nextRange = { start: minTime, end: maxTime };
        setFolderFilterContext(null);
        setTimeRange(nextRange);
        timeRangeRef.current = nextRange;
      }

      if (targetVid) {
        const offsetSec = Math.max(
          0,
          Math.min(
            Math.max(0, (targetVid.duration || 0) - 0.05),
            (flagMs - targetVid.startTime) / 1000
          )
        );
        setActivePlayingVideo(targetVid);
        setLastViewedVideoId(targetVid.id);
        setLastPlayedVideoName(targetVid.name);
        setStartPaused(false);
        setJumpToTime({
          timestamp: flagMs,
          videoId: targetVid.id,
          videoName: targetVid.name,
          offsetSec,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
        setGlobalFocusTime(flagMs);
      } else {
        setStartPaused(false);
        setJumpToTime({
          timestamp: flagMs,
          reqId: Date.now() + Math.random(),
          autoPlay: true,
          fromSearch: false,
        });
        setGlobalFocusTime(flagMs);
      }
    }
  }, [
    albums,
    activeAlbum,
    isMobileView,
    pictureDuration,
    isRightPanelPinned,
    handleOpenAlbum,
  ]);

  // Suppress native browser / WebView2 context menu in Tauri desktop builds outside text inputs
  useEffect(() => {
    if (!isTauriDesktop()) return;
    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        el?.isContentEditable ||
        Boolean(el?.closest?.('input, textarea, [contenteditable="true"]'))
      ) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onGlobalContextMenu);
    return () => window.removeEventListener("contextmenu", onGlobalContextMenu);
  }, []);

  const jumpToVideoImmediately = useCallback(
    (vid: VideoFile) => {
      if (isTimelineFiltered) {
        setIsTimelineFiltered(false);
      }
      if (vid.excluded) {
        handleToggleExclude(vid);
      }
      const durMs = getMediaDurationMs(vid, pictureDuration);
      const targetTs = vid.startTime;
      setTimeRange((prevRange) => {
        if (!prevRange || targetTs < prevRange.start || targetTs + durMs > prevRange.end) {
          const nextRange = {
            start: Math.min(prevRange?.start ?? getStartOfDay(targetTs), getStartOfDay(targetTs)),
            end: Math.max(prevRange?.end ?? getEndOfDay(targetTs + durMs), getEndOfDay(targetTs + durMs)),
          };
          timeRangeRef.current = nextRange;
          return nextRange;
        }
        return prevRange;
      });
      setFolderFilterContext(null);
      setActivePlayingVideo(vid);
      setLastViewedVideoId(vid.id);
      setLastPlayedVideoName(vid.name);
      setGlobalFocusTime(targetTs);
      setStartPaused(false);
      setJumpToTime({
        timestamp: targetTs,
        videoId: vid.id,
        videoName: vid.name,
        offsetSec: 0,
        reqId: Date.now() + Math.random(),
        autoPlay: true,
        fromSearch: false,
      });
      setViewMode("player");
    },
    [isTimelineFiltered, pictureDuration],
  );

  const resolveVideosForContextTarget = useCallback((target: ContextMenuTarget): VideoFile[] => {
    if (target.selectedVideos && target.selectedVideos.length > 0) {
      return target.selectedVideos;
    }
    if (target.videosInScope && target.videosInScope.length > 0) {
      return target.videosInScope;
    }
    if (target.video) {
      return [target.video];
    }
    const targetKey = normalizeContextPathKey(target.path);
    if (!targetKey) return [];

    const poolMap = new Map<string, VideoFile>();
    for (const v of videosRef.current) {
      poolMap.set(v.id, v);
    }
    for (const cachedList of Object.values(albumVideosCacheRef.current || {})) {
      if (Array.isArray(cachedList)) {
        for (const v of cachedList) {
          if (!poolMap.has(v.id)) poolMap.set(v.id, v);
        }
      }
    }

    const prefix = targetKey.endsWith("/") ? targetKey : `${targetKey}/`;
    const matched: VideoFile[] = [];
    for (const v of poolMap.values()) {
      const vp = normalizeContextPathKey(getVideoAbsoluteOrRelativePath(v));
      if (!vp) continue;
      if (target.type === "file") {
        if (vp === targetKey) matched.push(v);
      } else if (vp === targetKey || vp.startsWith(prefix)) {
        matched.push(v);
      }
    }
    return matched;
  }, []);

  const ensureVideosInPlayerScope = useCallback(
    (items: VideoFile[]) => {
      if (!items || items.length === 0) return;
      const existingById = new Map<string, VideoFile>();
      for (const v of videosRef.current) {
        existingById.set(v.id, v);
      }
      const nextList = [...videosRef.current];
      let changed = false;
      let minStart = Infinity;
      let maxEnd = -Infinity;

      for (const item of items) {
        const durMs = getMediaDurationMs(item, pictureDuration);
        minStart = Math.min(minStart, item.startTime);
        maxEnd = Math.max(maxEnd, item.startTime + durMs);
        const existing = existingById.get(item.id);
        if (!existing) {
          const cleanItem = item.excluded ? { ...item, excluded: false } : item;
          nextList.push(cleanItem);
          existingById.set(cleanItem.id, cleanItem);
          changed = true;
        } else if (existing.excluded) {
          const idx = nextList.findIndex((x) => x.id === existing.id);
          if (idx >= 0) {
            nextList[idx] = { ...existing, excluded: false };
            changed = true;
          }
        }
      }

      if (changed) {
        nextList.sort((a, b) => a.startTime - b.startTime);
        setVideos(nextList);
        videosRef.current = nextList;
        setLiveScannedMedia(nextList);
      }

      if (Number.isFinite(minStart) && Number.isFinite(maxEnd)) {
        setTimeRange((prev) => {
          if (!prev) {
            const r = { start: getStartOfDay(minStart), end: getEndOfDay(maxEnd) };
            timeRangeRef.current = r;
            return r;
          }
          if (minStart < prev.start || maxEnd > prev.end) {
            const r = {
              start: Math.min(prev.start, getStartOfDay(minStart)),
              end: Math.max(prev.end, getEndOfDay(maxEnd)),
            };
            timeRangeRef.current = r;
            return r;
          }
          return prev;
        });
      }
    },
    [pictureDuration],
  );

  const loadFilesForTargetAsync = useCallback(
    async (target: ContextMenuTarget): Promise<VideoFile[]> => {
      const existing = resolveVideosForContextTarget(target);
      if (target.type === "file" && existing.length > 0) {
        return existing;
      }

      if (target.type === "file") {
        let fileObj: File | null = null;
        if (isTauriDesktop()) {
          fileObj = createNativeFileProxy({
            path: target.path,
            relativePath: target.path,
            name: target.name,
            size: 0,
            modifiedMs: Date.now(),
          });
        } else if (target.browserFileHandle) {
          fileObj = await target.browserFileHandle.getFile();
          (fileObj as any).absolutePath = target.path;
        } else {
          const cleanPath = normalizeContextPathForDisplay(target.path);
          const lastSlash = Math.max(cleanPath.lastIndexOf("/"), cleanPath.lastIndexOf("\\"));
          const parentDir = lastSlash > 0 ? cleanPath.slice(0, lastSlash) : "";
          const fileName = lastSlash >= 0 ? cleanPath.slice(lastSlash + 1) : target.name;
          if (parentDir && fileName) {
            const dirHandle = await resolveAbsoluteFolderHandle(parentDir, { promptIfNeeded: true });
            if (dirHandle) {
              const fh = await dirHandle.getFileHandle(fileName);
              fileObj = await fh.getFile();
              (fileObj as any).absolutePath = cleanPath;
            }
          }
        }
        if (!fileObj) return existing;
        const scanned = await scanFiles(
          [fileObj],
          () => {},
          true,
          "Queue",
          pictureDuration,
          true,
          undefined,
          false,
        );
        return scanned;
      }

      // Drive or Folder
      if (isTauriDesktop()) {
        const nativeEntries = await scanNativePaths([target.path], true, true, true);
        if (nativeEntries.length === 0) return existing;
        const files = nativeEntries.map(createNativeFileProxy);
        return await scanFiles(files, () => {}, true, target.name || "Folder", pictureDuration, true, undefined, false);
      }

      const dirHandle =
        target.browserFolderHandle ||
        (await resolveAbsoluteFolderHandle(target.path, { promptIfNeeded: true }).catch(() => null));
      if (dirHandle) {
        const foundFiles = await scanDirHandle(dirHandle, undefined, true, true, undefined, target.path);
        if (foundFiles.length > 0) {
          return await scanFiles(
            foundFiles,
            () => {},
            true,
            target.name || "Folder",
            pictureDuration,
            true,
            undefined,
            false,
          );
        }
      }
      return existing;
    },
    [pictureDuration, resolveVideosForContextTarget],
  );

  const handleConsumeQueuedNext = useCallback((finishedVid: VideoFile): VideoFile | null => {
    const q = playbackQueueRef.current;
    if (!q || q.length === 0) {
      const items = cinemaPlaysNextRef.current ? cinemaPlayRef.current?.items ?? [] : [];
      const next = items[items.findIndex((item) => item.video.id === finishedVid.id) + 1]?.video;
      if (!next || !items.some((item) => item.video.id === finishedVid.id)) return null;
      return videosRef.current.find((v) => v.id === next.id) || next;
    }
    while (q.length > 0) {
      const next = q.shift()!;
      if (next && next.id !== finishedVid.id) {
        return videosRef.current.find((v) => v.id === next.id) || next;
      }
    }
    return null;
  }, []);

  const peekQueuedNext = useCallback((current: VideoFile): VideoFile | "none" | null => {
    const queued = playbackQueueRef.current?.find((v) => v && v.id !== current.id);
    const items = cinemaPlayRef.current?.items ?? [];
    const index = items.findIndex((item) => item.video.id === current.id);
    const next = queued ?? (cinemaPlaysNextRef.current && index >= 0 ? items[index + 1]?.video : undefined);
    if (next) return videosRef.current.find((v) => v.id === next.id) || next;
    return index >= 0 ? "none" : null;
  }, []);

  const openVideoInAlbum = (album: Album, video: VideoFile, startOffsetSec = 0) => {
    if (refuseWhileLocked()) return;
    lastOpenedMediaFromMapAtRef.current = Date.now();
    const isPhotoItem = !video.isYouTube && isPhoto(video.file || video.name);
    const dur = video.duration || 0;
    const offsetFraction = !isPhotoItem && dur > 0 ? Math.min(0.995, Math.max(0, startOffsetSec / dur)) : 0;
    void handlePlayAlbumAtSample(
      album,
      {
        id: video.id,
        name: video.name,
        startTime: video.startTime,
        duration: dur,
        size: video.size || 0,
        isPhoto: isPhotoItem,
        relativePath: video.relativePath || video.file?.webkitRelativePath,
        absolutePath: video.absolutePath || (video.file as any)?.absolutePath,
        youtubeVideoId: video.youtubeVideoId,
        youtubeChannel: video.youtubeChannel,
      },
      offsetFraction,
    );
  };
  const openVideoInAlbumRef = useRef(openVideoInAlbum);
  openVideoInAlbumRef.current = openVideoInAlbum;

  const contextMenuHandlersRef = useRef<ContextMenuHandlers | null>(null);
  const contextMenuHandlers = useMemo<ContextMenuHandlers>(
    () => ({
      onOpenDriveOrFolder: (target) => {
        const cleanPath = normalizeContextPathForDisplay(target.path) || target.path;
        if (!isMobileView) {
          window.dispatchEvent(
            new CustomEvent("stitch-open-drive-explorer", {
              detail: { path: cleanPath, drive: cleanPath },
            }),
          );
          if (!isRightPanelPinned) {
            setIsBookmarksOpen(false);
          }
        } else if (target.albumId) {
          void handleOpenAlbumById(target.albumId);
        } else {
          showAppToast({
            variant: "info",
            title: "Drive Explorer",
            message: "Switch to Desktop View to browse folders in the left Drive Explorer.",
          });
        }
      },
      onPlayFolderAll: async (target) => {
        if (refuseWhileLocked()) return;
        try {
          resetBackgroundProcessingPaused();
          setIsBackgroundPaused(false);
          const mediaItems = await loadFilesForTargetAsync(target);
          if (!mediaItems || mediaItems.length === 0) {
            showAppToast({
              variant: "warning",
              title: "No Media Found",
              message: `No playable videos or photos found inside "${target.name}".`,
            });
            return;
          }
          const sorted = [...mediaItems].sort((a, b) => a.startTime - b.startTime);
          const first = sorted[0];
          const last = sorted[sorted.length - 1];
          const nextRange = {
            start: first.startTime,
            end: last.startTime + getMediaDurationMs(last, pictureDuration),
          };
          setIncludePhotos(true);
          setIncludeVideos(true);
          setActiveAlbum(null);
          activeAlbumIdRef.current = null;
          setFolderFilterContext(null);
          setVideos(sorted);
          videosRef.current = sorted;
          setLiveScannedMedia(sorted);
          playbackQueueRef.current = [];
          setTimeRange(nextRange);
          timeRangeRef.current = nextRange;
          setActivePlayingVideo(first);
          setLastViewedVideoId(first.id);
          setLastPlayedVideoName(first.name);
          setGlobalFocusTime(first.startTime);
          setForceContinuousPlay(true);
          setStartPaused(false);
          setJumpToTime({
            timestamp: first.startTime,
            videoId: first.id,
            videoName: first.name,
            reqId: Date.now() + Math.random(),
            autoPlay: true,
            fromSearch: false,
          });
          setViewMode("player");
          refinerRef.current.isCancelled = true;
          startBackgroundRefiner(sorted);
          showAppToast({
            variant: "success",
            title: "Playing Folder",
            message: `Queued ${sorted.length} media file${sorted.length === 1 ? "" : "s"} from "${target.name}".`,
          });
        } catch (err: any) {
          showAppToast({
            variant: "error",
            title: "Folder Playback Failed",
            message: err?.message || `Unable to play "${target.name}".`,
          });
        }
      },
      onPlayFile: async (target) => {
        if (refuseWhileLocked()) return;
        const key = normalizeContextPathKey(target.path);
        const alreadyLoaded =
          (target.video && videosRef.current.find((v) => v.id === target.video!.id)) ||
          videosRef.current.find(
            (v) => normalizeContextPathKey(getVideoAbsoluteOrRelativePath(v)) === key,
          );
        if (alreadyLoaded) {
          jumpToVideoImmediately(alreadyLoaded);
          return;
        }
        await handlePlaySingleMedia({
          path: target.path,
          name: target.name,
          mediaType: target.mediaType || (isPhoto(target.name) ? "photo" : "video"),
          size: target.video?.size || 0,
          modifiedMs: target.video?.lastModified || Date.now(),
          browserFileHandle: target.browserFileHandle,
        });
      },
      onPlayUndocked: isMobileView
        ? undefined
        : async (target) => {
            if (refuseWhileLocked()) return;
            const viewBefore = viewModeRef.current;
            // First, because the window may only be opened during the click.
            const opening = handleUndockPanel("player", { skipMainSwitch: true });
            if (!popupsRef.current.player) return;
            if (target.onPlayPrimary) target.onPlayPrimary();
            else await contextMenuHandlersRef.current?.onPlayFile(target);
            // It plays in its own window, so this one stays where it was.
            setViewMode(viewBefore);
            await opening;
          },
      onPlayNext: (target) => {
        if (refuseWhileLocked()) return;
        void (async () => {
          try {
            const resolved = await loadFilesForTargetAsync(target);
            if (!resolved || resolved.length === 0) {
              showAppToast({
                variant: "warning",
                title: "Play Next",
                message: `Could not resolve playable media for "${target.name}".`,
              });
              return;
            }
            const hadVideos = videosRef.current.length > 0;
            ensureVideosInPlayerScope(resolved);
            if (!hadVideos) {
              playbackQueueRef.current.push(...resolved.slice(1));
              jumpToVideoImmediately(resolved[0]);
            } else {
              const filteredIds = new Set(resolved.map((v) => v.id));
              playbackQueueRef.current = [
                ...resolved,
                ...playbackQueueRef.current.filter((q) => !filteredIds.has(q.id)),
              ];
            }
            showAppToast({
              variant: "success",
              title: "Playing Next",
              message:
                resolved.length === 1
                  ? `"${resolved[0].name}" will play next.`
                  : `${resolved.length} items inserted at front of playback queue.`,
            });
          } catch (err: any) {
            showAppToast({
              variant: "error",
              title: "Play Next Failed",
              message: err?.message || `Unable to queue "${target.name}".`,
            });
          }
        })();
      },
      onAddToQueue: (target) => {
        if (refuseWhileLocked()) return;
        void (async () => {
          try {
            const resolved = await loadFilesForTargetAsync(target);
            if (!resolved || resolved.length === 0) {
              showAppToast({
                variant: "warning",
                title: "Add to Queue",
                message: `Could not resolve playable media for "${target.name}".`,
              });
              return;
            }
            const hadVideos = videosRef.current.length > 0;
            ensureVideosInPlayerScope(resolved);
            if (!hadVideos) {
              playbackQueueRef.current.push(...resolved.slice(1));
              jumpToVideoImmediately(resolved[0]);
            } else {
              const existingQueuedIds = new Set(playbackQueueRef.current.map((q) => q.id));
              for (const item of resolved) {
                if (!existingQueuedIds.has(item.id)) {
                  playbackQueueRef.current.push(item);
                  existingQueuedIds.add(item.id);
                }
              }
            }
            showAppToast({
              variant: "success",
              title: "Added to Queue",
              message:
                resolved.length === 1
                  ? `"${resolved[0].name}" added to playback queue.`
                  : `${resolved.length} items added to playback queue.`,
            });
          } catch (err: any) {
            showAppToast({
              variant: "error",
              title: "Queue Failed",
              message: err?.message || `Unable to add "${target.name}" to queue.`,
            });
          }
        })();
      },
      onOpenRifeExport: (video) => {
        setContextRifeVideo(video);
      },
      onRescanDriveOrFolder: async (target) => {
        if (refuseWhileLocked()) return;
        try {
          if (target.type === "drive") {
            await handleRescanSystemDrives(false);
          }
          if (activeAlbum) {
            const targetKey = normalizeContextPathKey(target.path);
            const overlapsActiveAlbum = (activeAlbum.directories || []).some((dir) => {
              const dirKey = normalizeContextPathKey(dir);
              return (
                dirKey === targetKey ||
                dirKey.startsWith(targetKey.endsWith("/") ? targetKey : `${targetKey}/`) ||
                targetKey.startsWith(dirKey.endsWith("/") ? dirKey : `${dirKey}/`)
              );
            });
            if (overlapsActiveAlbum) {
              delete albumVideosCacheRef.current[activeAlbum.id];
              void handleOpenAlbum(activeAlbum, getGlobalFocusTime() || null);
            }
          }
          showAppToast({
            variant: "success",
            title: "Scan / Refresh",
            message: `Refreshed "${target.name}".`,
          });
        } catch (err: any) {
          showAppToast({
            variant: "error",
            title: "Refresh Failed",
            message: err?.message || `Unable to refresh "${target.name}".`,
          });
        }
      },
      onAddTargetToAlbum: async (target, destination) => {
        const cleanPath = normalizeContextPathForDisplay(target.path) || target.path;
        if (!cleanPath) return;

        if (destination.mode === "new") {
          const newAlbum: Album = {
            id: `album_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            name: destination.name.trim() || target.name || "New Album",
            directories: [cleanPath],
            includeSubfolders: destination.includeSubfolders,
            includePhotos: true,
            includeVideos: true,
          };
          setAlbums((prev) => [...prev, newAlbum]);
          showAppToast({
            variant: "success",
            title: "Album Created",
            message: `Added "${target.name}" to new album "${newAlbum.name}".`,
          });
          return;
        }

        handleAddPathToAlbum(destination.albumId, cleanPath);
        delete albumVideosCacheRef.current[destination.albumId];
        const destAlbum = albums.find((a) => a.id === destination.albumId);
        showAppToast({
          variant: "success",
          title: "Added to Album",
          message: `Added "${target.name}" to "${destAlbum?.name || "Album"}".`,
        });
      },
      onRenameSuccess: (target, oldPath, newPath, newName) => {
        const oldKey = normalizeContextPathKey(oldPath);
        const oldPrefix = oldKey.endsWith("/") ? oldKey : `${oldKey}/`;
        const sep = newPath.includes("\\") ? "\\" : "/";

        const rewriteVideo = (v: VideoFile): VideoFile => {
          const vRaw = getVideoAbsoluteOrRelativePath(v);
          const vKey = normalizeContextPathKey(vRaw);
          if (!vKey) return v;
          if (vKey === oldKey) {
            const updatedFile = v.file;
            try {
              (updatedFile as any).__tauriPath = newPath;
              (updatedFile as any).absolutePath = newPath;
            } catch {
              // ignore readonly File props
            }
            return {
              ...v,
              name: target.type === "file" ? newName : v.name,
              absolutePath: newPath,
              file: updatedFile,
            };
          }
          if (vKey.startsWith(oldPrefix)) {
            const relSuffix = vRaw.slice(oldPath.length).replace(/^[\\/]+/, "");
            const nextAbs = `${newPath.replace(/[\\/]+$/, "")}${sep}${relSuffix}`;
            try {
              (v.file as any).__tauriPath = nextAbs;
              (v.file as any).absolutePath = nextAbs;
            } catch {
              // ignore
            }
            return {
              ...v,
              absolutePath: nextAbs,
            };
          }
          return v;
        };

        setVideos((prev) => {
          const next = prev.map(rewriteVideo);
          videosRef.current = next;
          return next;
        });
        setLiveScannedMedia((prev) => prev.map(rewriteVideo));
        setActivePlayingVideo((prev) => (prev ? rewriteVideo(prev) : prev));
        Object.keys(albumVideosCacheRef.current).forEach((aid) => {
          albumVideosCacheRef.current[aid] = albumVideosCacheRef.current[aid].map(rewriteVideo);
        });

        setAlbums((prev) =>
          prev.map((alb) => ({
            ...alb,
            directories: (alb.directories || []).map((dir) => {
              const dk = normalizeContextPathKey(dir);
              if (dk === oldKey) return newPath;
              if (dk.startsWith(oldPrefix)) {
                const relSuffix = dir.slice(oldPath.length).replace(/^[\\/]+/, "");
                return `${newPath.replace(/[\\/]+$/, "")}${sep}${relSuffix}`;
              }
              return dir;
            }),
          })),
        );
      },
      onDeleteSuccess: (target, deletedPath) => {
        const delKey = normalizeContextPathKey(deletedPath);
        const delPrefix = delKey.endsWith("/") ? delKey : `${delKey}/`;
        const matchesDeleted = (rawPath: string) => {
          const k = normalizeContextPathKey(rawPath);
          if (!k) return false;
          if (target.type === "file") return k === delKey;
          return k === delKey || k.startsWith(delPrefix);
        };

        setVideos((prev) => {
          const next = prev.filter((v) => !matchesDeleted(getVideoAbsoluteOrRelativePath(v)));
          videosRef.current = next;
          return next;
        });
        setLiveScannedMedia((prev) =>
          prev.filter((v) => !matchesDeleted(getVideoAbsoluteOrRelativePath(v))),
        );
        playbackQueueRef.current = playbackQueueRef.current.filter(
          (v) => !matchesDeleted(getVideoAbsoluteOrRelativePath(v)),
        );
        Object.keys(albumVideosCacheRef.current).forEach((aid) => {
          albumVideosCacheRef.current[aid] = albumVideosCacheRef.current[aid].filter(
            (v) => !matchesDeleted(getVideoAbsoluteOrRelativePath(v)),
          );
        });

        const existingBm = findBookmarkByPath(deletedPath, target.type);
        if (existingBm) {
          removeBookmark(existingBm.id);
        }
      },
      onOpenOnMap: async (target) => {
        const key = normalizeContextPathKey(target.path);
        let resolvedVideo: VideoFile | null =
          (target.video && videosRef.current.find((v) => v.id === target.video!.id)) ||
          videosRef.current.find(
            (v) => normalizeContextPathKey(getVideoAbsoluteOrRelativePath(v)) === key,
          ) ||
          target.video ||
          null;

        if (!resolvedVideo) {
          for (const cachedList of Object.values(albumVideosCacheRef.current) as unknown as VideoFile[][]) {
            const match = cachedList.find(
              (v) => normalizeContextPathKey(getVideoAbsoluteOrRelativePath(v)) === key,
            );
            if (match) {
              resolvedVideo = match;
              break;
            }
          }
        }

        if (!resolvedVideo) {
          try {
            const loaded = await loadFilesForTargetAsync(target);
            if (loaded && loaded.length > 0) {
              resolvedVideo = loaded[0];
            }
          } catch {
            // ignore
          }
        }

        if (!resolvedVideo) {
          showAppToast({
            variant: "error",
            title: "Location Unavailable",
            message: `Could not inspect GPS location for "${target.name}".`,
          });
          return;
        }

        const primaryScope =
          target.videosInScope ||
          (target.albumId ? albumVideosCacheRef.current[target.albumId] : null) ||
          videosRef.current ||
          [];
        const scopeAlbumId = target.albumId || activeAlbumRef.current?.id || null;

        let gpsMatch = await resolveVideoGpsForMapAsync(
          resolvedVideo,
          primaryScope,
          calculatedGpsSettings,
          scopeAlbumId,
        );

        if (!gpsMatch && calculatedGpsSettings.enabled) {
          const candidatePool: VideoFile[] = [];
          const seenIds = new Set<string>();
          const pushChunked = async (arr?: VideoFile[] | null) => {
            if (!arr) return;
            for (let i = 0; i < arr.length; i++) {
              const item = arr[i];
              if (!seenIds.has(item.id)) {
                seenIds.add(item.id);
                candidatePool.push(item);
              }
              if (i > 0 && i % 15000 === 0) {
                await new Promise((r) => setTimeout(r, 0));
              }
            }
          };
          await pushChunked(target.videosInScope);
          if (target.albumId) {
            await pushChunked(albumVideosCacheRef.current[target.albumId]);
          }
          await pushChunked(videosRef.current);
          for (const cachedList of Object.values(albumVideosCacheRef.current) as unknown as VideoFile[][]) {
            await pushChunked(cachedList);
          }
          gpsMatch = await resolveVideoGpsForMapAsync(
            resolvedVideo,
            candidatePool,
            calculatedGpsSettings,
            scopeAlbumId,
          );
        }

        if (gpsMatch) {
          handleOpenLocationOnMap(resolvedVideo.id, gpsMatch.coords, null, { video: resolvedVideo });
        } else {
          showAppToast({
            variant: "error",
            title: "Location Unavailable",
            message: `No Real or Calculated GPS location found for "${target.name}".`,
          });
        }
      },
      onOpenInAlbum: async (target, album) => {
        if (refuseWhileLocked()) return;
        const video =
          target.video && !target.video.id.startsWith("explorer_")
            ? target.video
            : resolveVideosForContextTarget({ ...target, video: undefined })[0] ??
              target.video ??
              (await loadFilesForTargetAsync(target))[0];
        if (!video) {
          showAppToast({ variant: "error", title: "Open in Album", message: `Could not open "${target.name}".` });
          return;
        }
        openVideoInAlbumRef.current(album, video, target.flagOffsetSec ?? 0);
      },
      resolveVideosForTarget: resolveVideosForContextTarget,
      loadVideosForTarget: loadFilesForTargetAsync,
    }),
    [
      albums,
      activeAlbum,
      isMobileView,
      isRightPanelPinned,
      pictureDuration,
      calculatedGpsSettings,
      handleOpenAlbumById,
      handleOpenAlbum,
      handleAddPathToAlbum,
      handlePlaySingleMedia,
      handleRescanSystemDrives,
      jumpToVideoImmediately,
      loadFilesForTargetAsync,
      ensureVideosInPlayerScope,
      resolveVideosForContextTarget,
      handleOpenLocationOnMap,
    ],
  );

  contextMenuHandlersRef.current = contextMenuHandlers;

  const handleOpenDriveOrFolderBookmark = useCallback(
    (bookmark: BookmarkItem) => {
      const cleanPath = normalizeContextPathForDisplay(bookmark.path) || bookmark.path;
      if (!isMobileView) {
        window.dispatchEvent(
          new CustomEvent("stitch-open-drive-explorer", {
            detail: { path: cleanPath, drive: cleanPath },
          }),
        );
        if (!isRightPanelPinned) {
          setIsBookmarksOpen(false);
        }
      } else if (bookmark.albumId) {
        void handleOpenAlbumById(bookmark.albumId);
        setIsBookmarksOpen(false);
      } else {
        showAppToast({
          variant: "info",
          title: "Open Folder",
          message: `Switch to Desktop View to browse "${bookmark.label || bookmark.name}".`,
        });
      }
    },
    [isMobileView, isRightPanelPinned, handleOpenAlbumById],
  );

  const handlePlayFileBookmark = useCallback(
    (bookmark: BookmarkItem) => {
      const key = normalizeContextPathKey(bookmark.path);
      const alreadyLoaded = videosRef.current.find(
        (v) => normalizeContextPathKey(getVideoAbsoluteOrRelativePath(v)) === key,
      );
      if (alreadyLoaded) {
        jumpToVideoImmediately(alreadyLoaded);
      } else {
        void handlePlaySingleMedia({
          path: bookmark.path,
          name: bookmark.name,
          mediaType: bookmark.mediaKind === "photo" ? "photo" : "video",
          size: 0,
          modifiedMs: bookmark.updatedAt || Date.now(),
        });
      }
      if (!isRightPanelPinned) {
        setIsBookmarksOpen(false);
      }
    },
    [jumpToVideoImmediately, handlePlaySingleMedia, isRightPanelPinned],
  );

  // ===== Multi-Screen / Undockable Panels & Layout Manager (v1.1.36) =====
  const [msPrefs, setMsPrefs] = useState<MultiScreenPreferences>(() => loadMultiScreenPrefs());
  const [msLayouts, setMsLayouts] = useState<WindowLayoutPreset[]>(() => loadSavedLayouts());
  const [msMonitors, setMsMonitors] = useState<MonitorInfo[]>([]);
  const [panelGeometries, setPanelGeometries] = useState<Record<string, PanelWindowGeometry>>({});
  // Each window's last size and place while it was neither full screen nor maximized.
  const ordinaryGeometriesRef = useRef<Partial<Record<string, PanelWindowGeometry>>>({});
  const rememberOrdinaryGeometry = useCallback((list: PanelWindowGeometry[]) => {
    for (const geo of list) {
      if (!geo.fullscreen && !geo.maximized) ordinaryGeometriesRef.current[geo.panelId] = geo;
    }
  }, []);
  const [isLayoutManagerOpen, setIsLayoutManagerOpen] = useState(false);
  const [isScreensMenuOpen, setIsScreensMenuOpen] = useState(false);
  const screensButtonRef = useRef<HTMLButtonElement | null>(null);
  const msRestoredStartupRef = useRef(false);

  const handleRefreshMonitors = useCallback(async () => {
    const list = await listAvailableMonitors();
    setMsMonitors(list);
    return list;
  }, []);

  useEffect(() => {
    void handleRefreshMonitors();
  }, [handleRefreshMonitors]);

  const handleUpdateMsPrefs = useCallback((next: MultiScreenPreferences) => {
    setMsPrefs(next);
    saveMultiScreenPrefs(next);
  }, []);

  const refuseWhileDockLocked = (panelId: DockablePanelId) =>
    (panelId === "player" && refuseWhileLocked("main")) ||
    (panelId === "map-player" && refuseWhileLocked("map"));

  // Opens the window synchronously, because browsers only allow that during the click.
  const handleUndockPanel = useCallback(
    async (panelId: DockablePanelId, opts?: UndockPanelOptions): Promise<boolean> => {
      setIsScreensMenuOpen(false);
      // A locked player stays where it is; bringing its window to the front is fine.
      if (!popupsRef.current[panelId] && refuseWhileDockLocked(panelId)) return false;
      const meta = DOCKABLE_PANEL_MAP[panelId];
      let popup = popupsRef.current[panelId] ?? null;
      const isNew = !popup;
      const othersOpen = Object.keys(popupsRef.current).length;
      if (!popup) {
        popup = openPanelPopup({
          panelId,
          title: `StitchDVR ${meta.shortLabel}`,
          width: opts?.width ?? meta.defaultWidth,
          height: opts?.height ?? meta.defaultHeight,
          onClosed: () => updatePopups(panelId, null),
        });
        if (!popup) {
          if (!opts?.isQuiet) showAppToast(`Could not open the ${meta.shortLabel} window.`, "error");
          return false;
        }
        updatePopups(panelId, popup);
      }
      if (!opts?.skipMainSwitch) {
        if (panelId === "player") setViewMode("player");
        // The Map tab stays: it becomes the map player, or the remote when both are undocked.
        else if (panelId !== "map" && viewModeRef.current === panelId) setViewMode("player");
      }

      if (!isTauriDesktop()) {
        popup.win.focus();
        return true;
      }

      // The shell creates the window a moment after window.open() returns.
      const deadline = Date.now() + 8000;
      while (!(await nativeGetDetachedPanelWindows()).some((g) => g.panelId === panelId)) {
        if (popupsRef.current[panelId] !== popup) return false;
        if (Date.now() > deadline) {
          popup.close();
          showAppToast(`Could not open the ${meta.shortLabel} window.`, "error");
          return false;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 60));
      }

      const place =
        opts?.x !== undefined && opts?.y !== undefined
          ? { x: opts.x, y: opts.y, width: opts.width, height: opts.height }
          : null;
      const monitorsNow = place ? await listAvailableMonitors() : [];
      if (place && (monitorsNow.length === 0 || isOnSomeMonitor(monitorsNow, place))) {
        await nativeSetDetachedPanelGeometry(panelId, {
          ...place,
          maximized: opts?.maximized,
        });
      } else if (isNew || typeof opts?.monitorIndex === "number") {
        const monitors = await listAvailableMonitors();
        if (monitors.length > 0) setMsMonitors(monitors);
        const mainIndex = (await nativeGetMainWindowGeometry())?.monitorIndex ?? 0;
        const otherIndex = monitors.findIndex((_, i) => i !== mainIndex);
        const wanted = msPrefs.openOnDisplay;
        const preferred =
          wanted === "other"
            ? otherIndex
            : wanted === "main"
              ? mainIndex
              : wanted < monitors.length
                ? wanted
                : -1; // that display is not connected now
        const target = opts?.monitorIndex ?? (preferred >= 0 ? preferred : mainIndex);
        const preset = opts?.preset ?? (opts?.maximized ? "fill" : "center");
        const geo = await nativeMovePanelToMonitor(panelId, target, preset);
        if (geo && preset === "center" && othersOpen > 0) {
          // Do not hide the windows that are already open there.
          const shift = 36 * (othersOpen % 6);
          await nativeSetDetachedPanelGeometry(panelId, { x: geo.x + shift, y: geo.y + shift });
        }
      }
      if (isNew) {
        await nativeSetDetachedPanelGeometry(panelId, {
          alwaysOnTop: opts?.alwaysOnTop ?? msPrefs.defaultAlwaysOnTop,
        });
      }
      await nativeFocusDetachedPanel(panelId);
      if (opts?.fullscreen) {
        rememberOrdinaryGeometry(await nativeGetDetachedPanelWindows());
        await setPanelWindowFullscreen(popup, true);
      }
      const geo = (await nativeGetDetachedPanelWindows()).find((g) => g.panelId === panelId);
      if (geo) {
        rememberOrdinaryGeometry([geo]);
        setPanelGeometries((prev) => ({ ...prev, [panelId]: geo }));
      }
      return true;
    },
    [msPrefs.openOnDisplay, msPrefs.defaultAlwaysOnTop, updatePopups, rememberOrdinaryGeometry],
  );

  // Follow windows as they are dragged around, so that the saved arrangement is the real one.
  const lastUndockedCountRef = useRef(0);
  const captionsMissedRef = useRef(0);
  const readWindowLayout = useCallback(async () => {
    const [list, main, captions] = await Promise.all([
      nativeGetDetachedPanelWindows(),
      nativeGetMainWindowGeometry(),
      nativeGetCaptionsWindow(),
    ]);
    // A minimized window reports a place far outside every screen.
    const isPlaced = (geo: PanelWindowGeometry | null): geo is PanelWindowGeometry => Boolean(geo && geo.x > -30000);
    const placed = list.filter(isPlaced);
    rememberOrdinaryGeometry(isPlaced(main) ? [...placed, main] : placed);
    setPanelGeometries((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const geo of placed) {
        if (JSON.stringify(prev[geo.panelId]) === JSON.stringify(geo)) continue;
        next[geo.panelId] = geo;
        changed = true;
      }
      return changed ? next : prev;
    });
    if (!isLayoutRestoredRef.current) return;
    const before = windowLayoutRef.current;
    const panels: WindowLayoutPreset["panels"] = {};
    for (const id of Object.keys(popupsRef.current) as DockablePanelId[]) {
      const geo = placed.find((g) => g.panelId === id);
      panels[id] = geo
        ? toSavedPanelEntry(geo, ordinaryGeometriesRef.current[id])
        : before?.panels[id] ?? { undocked: true, monitorIndex: null };
    }
    let mainWindow = before?.mainWindow ?? null;
    // Missing only once can also mean that the program is ending.
    captionsMissedRef.current = captions ? 0 : captionsMissedRef.current + 1;
    if (isPlaced(main)) {
      const { undocked: _, alwaysOnTop: __, ...place } = toSavedPanelEntry(main, ordinaryGeometriesRef.current.main);
      mainWindow = place;
    }
    windowLayoutRef.current = {
      mainWindow,
      panels,
      captions: !captions
        ? captionsMissedRef.current > 1
          ? null
          : before?.captions ?? null
        : isPlaced(captions)
          ? {
              x: captions.x,
              y: captions.y,
              width: captions.width,
              height: captions.height,
              alwaysOnTop: Boolean(captions.alwaysOnTop),
            }
          : before?.captions ?? null,
    };
  }, [rememberOrdinaryGeometry]);
  useEffect(() => {
    if (!isTauriDesktop() || standaloneMediaPath) return;
    let timer = 0;
    let isStopped = false;
    const follow = async () => {
      await readWindowLayout();
      if (!isStopped) timer = window.setTimeout(follow, 2000);
    };
    // Quitting closes the windows one by one; do not record that as the arrangement.
    const hasFewer = undockedPanels.length < lastUndockedCountRef.current;
    lastUndockedCountRef.current = undockedPanels.length;
    timer = window.setTimeout(follow, hasFewer ? 3000 : 400);
    return () => {
      isStopped = true;
      window.clearTimeout(timer);
    };
  }, [undockedPanels, readWindowLayout, standaloneMediaPath]);

  // Before the computer is switched off from Cinema.
  const persistStateRef = useRef(persistCurrentLastStateNow);
  persistStateRef.current = persistCurrentLastStateNow;
  useEffect(() => {
    setStateSaver(async () => {
      await readWindowLayout();
      persistStateRef.current(true);
    });
    return () => setStateSaver(null);
  }, [readWindowLayout]);

  const handleRedockPanel = useCallback(async (panelId: DockablePanelId, focusInMain = false) => {
    if (refuseWhileDockLocked(panelId)) return;
    popupsRef.current[panelId]?.close();
    if (focusInMain) {
      if (panelId === "sessions") {
        setIsSessionsOpen(true);
        setIsFlagsOpen(false);
        setIsBookmarksOpen(false);
      } else if (panelId === "flags") {
        setIsFlagsOpen(true);
        setIsSessionsOpen(false);
        setIsBookmarksOpen(false);
      } else if (panelId === "bookmarks") {
        setIsBookmarksOpen(true);
        setIsSessionsOpen(false);
        setIsFlagsOpen(false);
      } else if (panelId === "map-player") {
        setViewMode("map");
      } else if (panelId === "favorites") {
        setIsSessionsOpen(true);
      } else {
        setViewMode(panelId as AppViewMode);
      }
    }
  }, []);

  const handleFocusPanel = useCallback(
    (panelId: DockablePanelId) => handleUndockPanel(panelId, { skipMainSwitch: true }),
    [handleUndockPanel],
  );

  // The side drawers have no tab of their own: while undocked, their button shows the window.
  useEffect(() => {
    if (isSessionsOpen && popups.sessions) {
      setIsSessionsOpen(false);
      void handleFocusPanel("sessions");
    }
    if (isFlagsOpen && popups.flags) {
      setIsFlagsOpen(false);
      void handleFocusPanel("flags");
    }
    if (isBookmarksOpen && popups.bookmarks) {
      setIsBookmarksOpen(false);
      void handleFocusPanel("bookmarks");
    }
  }, [isSessionsOpen, isFlagsOpen, isBookmarksOpen, popups, handleFocusPanel]);

  const handleMovePanelToMonitor = useCallback(
    async (panelId: DockablePanelId, monitorIndex: number, preset: MonitorSnapPreset) => {
      if (!undockedPanels.includes(panelId)) {
        await handleUndockPanel(panelId, { monitorIndex, preset });
        return;
      }
      if (isTauriDesktop()) {
        const geo = await nativeMovePanelToMonitor(panelId, monitorIndex, preset);
        if (geo) {
          setPanelGeometries((prev) => ({ ...prev, [panelId]: geo }));
        }
      } else {
        setPanelGeometries((prev) => ({
          ...prev,
          [panelId]: {
            ...(prev[panelId] || {
              panelId,
              x: 40,
              y: 60,
              width: 900,
              height: 600,
            }),
            monitorIndex,
            maximized: preset === "fill",
          },
        }));
      }
    },
    [undockedPanels, handleUndockPanel],
  );

  const handleTogglePanelAlwaysOnTop = useCallback(
    async (panelId: DockablePanelId) => {
      const current = Boolean(panelGeometries[panelId]?.alwaysOnTop);
      const next = !current;
      setPanelGeometries((prev) => ({
        ...prev,
        [panelId]: {
          ...(prev[panelId] || {
            panelId,
            x: 60,
            y: 60,
            width: DOCKABLE_PANEL_MAP[panelId].defaultWidth,
            height: DOCKABLE_PANEL_MAP[panelId].defaultHeight,
          }),
          alwaysOnTop: next,
        },
      }));
      if (isTauriDesktop()) {
        await nativeSetDetachedPanelGeometry(panelId, { alwaysOnTop: next });
      }
    },
    [panelGeometries],
  );

  const handleUndockAllPanels = useCallback(async () => {
    if (refuseWhileLocked("any")) return;
    setIsScreensMenuOpen(false);
    const allIds = getAllDockablePanelIds();
    const monitorsList = msMonitors.length > 0 ? msMonitors : await listAvailableMonitors();
    for (let i = 0; i < allIds.length; i++) {
      const id = allIds[i];
      if (!undockedPanels.includes(id)) {
        const targetMon = monitorsList.length > 1 ? i % monitorsList.length : 0;
        const opened = await handleUndockPanel(id, {
          monitorIndex: targetMon,
          skipMainSwitch: true,
        });
        if (!opened) {
          // The system only lets a click open windows for a few seconds.
          showAppToast("Not every window opened. Click Undock All again for the rest.", "info");
          return;
        }
      }
    }
    showAppToast(`Undocked all ${allIds.length} panels`, "success");
  }, [msMonitors, undockedPanels, handleUndockPanel]);

  const handleRedockAllPanels = useCallback(async () => {
    if (refuseWhileLocked("any")) return;
    setIsScreensMenuOpen(false);
    (Object.values(popupsRef.current) as PanelPopupHandle[]).forEach((popup) => popup.close());
    await nativeRedockAllPanels();
    showAppToast("Redocked all panels into Main Window", "info");
  }, []);

  const captureCurrentPanelsRecord = useCallback(async (): Promise<{
    panels: WindowLayoutPreset["panels"];
    mainWindow?: WindowLayoutPreset["mainWindow"];
  }> => {
    const panels: WindowLayoutPreset["panels"] = {};
    const liveGeos = isTauriDesktop() ? await nativeGetDetachedPanelWindows() : [];
    const liveMap = new Map<string, PanelWindowGeometry>();
    for (const g of liveGeos) {
      liveMap.set(g.panelId, g);
    }
    for (const id of undockedPanels) {
      panels[id] = toSavedPanelEntry(
        liveMap.get(id) || panelGeometries[id],
        ordinaryGeometriesRef.current[id],
      );
    }
    let mainWindow: WindowLayoutPreset["mainWindow"] | undefined;
    if (isTauriDesktop()) {
      const mainGeo = await nativeGetMainWindowGeometry();
      if (mainGeo) {
        mainWindow = {
          x: mainGeo.x,
          y: mainGeo.y,
          width: mainGeo.width,
          height: mainGeo.height,
          maximized: mainGeo.maximized,
        };
      }
    }
    return { panels, mainWindow };
  }, [undockedPanels, panelGeometries]);

  const handleApplyLayoutObject = useCallback(
    async (
      name: string,
      mainViewMode: string,
      panels: WindowLayoutPreset["panels"],
      mainWindow?: WindowLayoutPreset["mainWindow"],
    ) => {
      if (refuseWhileLocked("any")) return;
      (Object.values(popupsRef.current) as PanelPopupHandle[]).forEach((popup) => popup.close());
      await nativeRedockAllPanels();
      // Window names can be reused only once the old windows are gone.
      for (let i = 0; i < 40 && (await nativeGetDetachedPanelWindows()).length > 0; i++) {
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      const targetIds = (Object.entries(panels) as Array<[DockablePanelId, any]>)
        .filter(([, cfg]) => cfg && cfg.undocked)
        .map(([id]) => id);
      if (mainWindow && isTauriDesktop()) {
        await nativeSetMainWindowGeometry(mainWindow);
      }
      if (mainViewMode) {
        setViewMode(mainViewMode as AppViewMode);
      }
      for (const id of targetIds) {
        const cfg = panels[id];
        if (!cfg) continue;
        await handleUndockPanel(id, {
          x: cfg.x,
          y: cfg.y,
          width: cfg.width,
          height: cfg.height,
          maximized: cfg.maximized,
          fullscreen: cfg.fullscreen,
          alwaysOnTop: cfg.alwaysOnTop,
          monitorIndex: cfg.monitorIndex ?? undefined,
          skipMainSwitch: true,
        });
      }
      showAppToast(`Applied layout "${name}"`, "success");
    },
    [handleUndockPanel],
  );

  const handleSaveNewLayout = useCallback(
    async (name: string, notes?: string) => {
      const { panels, mainWindow } = await captureCurrentPanelsRecord();
      const next = saveNewLayoutPreset(name, viewModeRef.current, panels, mainWindow, notes);
      setMsLayouts(next);
      showAppToast(`Saved layout "${name}"`, "success");
    },
    [captureCurrentPanelsRecord],
  );

  const handleOverwriteLayout = useCallback(
    async (layoutId: string) => {
      const { panels, mainWindow } = await captureCurrentPanelsRecord();
      const next = overwriteLayoutPreset(layoutId, viewModeRef.current, panels, mainWindow);
      setMsLayouts(next);
      const target = next.find((l) => l.id === layoutId);
      showAppToast(`Updated layout "${target?.name || "Layout"}"`, "success");
    },
    [captureCurrentPanelsRecord],
  );

  const handleRenameLayout = useCallback((layoutId: string, name: string) => {
    const next = renameLayoutPreset(layoutId, name);
    setMsLayouts(next);
  }, []);

  const handleDuplicateLayout = useCallback((layoutId: string) => {
    const next = duplicateLayoutPreset(layoutId);
    setMsLayouts(next);
    showAppToast("Layout duplicated", "info");
  }, []);

  const handleDeleteLayout = useCallback((layoutId: string) => {
    const next = deleteLayoutPreset(layoutId);
    setMsLayouts(next);
    showAppToast("Layout deleted", "info");
  }, []);

  const handleSetDefaultLayout = useCallback((layoutId: string | null) => {
    const next = setDefaultLayoutPreset(layoutId);
    setMsLayouts(next);
    showAppToast(layoutId ? "Startup default layout updated" : "Cleared default startup layout", "info");
  }, []);

  const handleApplyLayout = useCallback(
    (layout: WindowLayoutPreset) => {
      void handleApplyLayoutObject(layout.name, layout.mainViewMode, layout.panels, layout.mainWindow);
    },
    [handleApplyLayoutObject],
  );

  // Presets count displays from the one the main window is on.
  const handleApplyTemplate = useCallback(
    async (name: string, mainViewMode: string, panels: WindowLayoutPreset["panels"]) => {
      const mainIndex = (await nativeGetMainWindowGeometry())?.monitorIndex ?? 0;
      const placed = Object.fromEntries(
        Object.entries(panels).map(([id, cfg]) => {
          const n = cfg?.monitorIndex ?? 0;
          return [id, { ...cfg, monitorIndex: n === 0 ? mainIndex : n <= mainIndex ? n - 1 : n }];
        }),
      ) as WindowLayoutPreset["panels"];
      void handleApplyLayoutObject(name, mainViewMode, placed);
    },
    [handleApplyLayoutObject],
  );

  // Persist last session layout automatically
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const panels: WindowLayoutPreset["panels"] = {};
      for (const id of undockedPanels) {
        panels[id] = toSavedPanelEntry(panelGeometries[id], ordinaryGeometriesRef.current[id]);
      }
      saveLastSessionLayoutSnapshot({
        mainViewMode: viewMode,
        panels,
      });
      // Quitting closes the windows one by one; do not record that as the arrangement.
    }, undockedPanels.length === 0 ? 3000 : 350);
    return () => window.clearTimeout(timer);
  }, [undockedPanels, panelGeometries, viewMode]);

  /** Puts every window back where it was when the program ended. */
  const restoreWindowLayout = async ({ mainWindow, panels, captions }: SavedWindowLayout) => {
    if (mainWindow && isTauriDesktop()) {
      const { x, y, width, height, maximized, fullscreen } = mainWindow;
      const isThere =
        x !== undefined && y !== undefined && isOnSomeMonitor(await listAvailableMonitors(), { x, y, width, height });
      if (isThere) await nativeSetMainWindowGeometry({ x, y, width, height, maximized: Boolean(maximized) });
      if (fullscreen) setIsAppFullscreen(await enterFullscreenNative());
    }
    const open = async (id: DockablePanelId) => {
      const cfg = panels[id]!;
      return handleUndockPanel(id, {
        x: cfg.x,
        y: cfg.y,
        width: cfg.width,
        height: cfg.height,
        maximized: cfg.maximized,
        fullscreen: cfg.fullscreen,
        alwaysOnTop: cfg.alwaysOnTop,
        monitorIndex: cfg.monitorIndex ?? undefined,
        skipMainSwitch: true,
        isQuiet: true,
      });
    };
    const ids = (Object.keys(panels) as DockablePanelId[]).filter(
      (id) => panels[id]?.undocked && DOCKABLE_PANEL_MAP[id] && !(bootMode === "no-map" && id.startsWith("map")),
    );
    const refused: DockablePanelId[] = [];
    for (const id of ids) {
      if (!popupsRef.current[id] && !(await open(id))) refused.push(id);
    }
    if (captions) await nativeRestoreCaptionsWindow(captions);
    // Opening the others took the keyboard away from this one.
    if (ids.length > 0 || captions) await nativeSetMainWindowGeometry({});
    if (refused.length === 0) return;
    // Some systems only open windows after a click.
    showAppToast("Click anywhere to bring back your other windows.", "info");
    await new Promise<void>((resolve) => {
      window.addEventListener(
        "pointerdown",
        () => {
          void Promise.all(refused.map(open)).then(() => resolve());
        },
        { once: true, capture: true },
      );
    });
  };
  const restoreWindowLayoutRef = useRef(restoreWindowLayout);
  restoreWindowLayoutRef.current = restoreWindowLayout;

  // Restore the default layout, or everything as it was, once after the start
  useEffect(() => {
    if (msRestoredStartupRef.current || bootMode === "prompt") return;
    msRestoredStartupRef.current = true;
    if (bootMode === "safe" || standaloneMediaPath) {
      isLayoutRestoredRef.current = true;
      return;
    }
    window.setTimeout(async () => {
      try {
        const def = msPrefs.autoRestoreDefaultLayout ? msLayouts.find((l) => l.isDefault) : undefined;
        if (def) {
          await handleApplyLayoutObject(def.name, def.mainViewMode, def.panels, def.mainWindow);
          return;
        }
        const { cfg, snap } = startupLastState;
        if (cfg.restoreFullWorkspaceState && snap?.windowLayout?.panels) {
          await restoreWindowLayoutRef.current(snap.windowLayout);
          return;
        }
        const last = loadLastSessionLayoutSnapshot();
        const wantsLast = msPrefs.autoRestoreLastLayout || cfg.restoreFullWorkspaceState;
        if (wantsLast && last && Object.values(last.panels).some((p) => p?.undocked)) {
          await restoreWindowLayoutRef.current({ mainWindow: null, panels: last.panels, captions: null });
        }
      } catch (err) {
        console.warn("Could not restore the windows:", err);
      } finally {
        isLayoutRestoredRef.current = true;
      }
    }, 300);
  }, [bootMode, standaloneMediaPath]);

  // Shared by the pinned panel, the floating drawer and the undocked windows.
  const renderSessionManager = (onClose: () => void, favoritesOnly = false) => (
      <SessionManager
        videos={unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videos}
        onSelectRange={(start, end, targetView = "player") => {
          if (refuseWhileLocked()) return;
          const newTimeRange = { start, end };
          setTimeRange(newTimeRange);
          timeRangeRef.current = newTimeRange;
          if (targetView === "list") {
            const allVids = unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videosRef.current;
            const targetVideo = allVids.find((v) => v.startTime >= start && v.startTime <= end) || allVids[0];
            if (targetVideo) {
              const fullPath = (
                targetVideo.absolutePath ||
                (targetVideo.file as any)?.__tauriPath ||
                targetVideo.relativePath ||
                targetVideo.file?.webkitRelativePath ||
                (targetVideo.file as any)?.relativePath ||
                ""
              ).replace(/\\/g, "/");
              const parentDir = fullPath.includes("/") ? fullPath.split("/").slice(0, -1).join("/") : "";
              setFolderFilterContext(parentDir);
              setLastViewedVideoId(targetVideo.id);
              setActivePlayingVideo(targetVideo);
              setGlobalFocusTime(targetVideo.startTime);
            }
          }
          setViewMode(targetView);
          refinerRef.current.isCancelled = true;
          startBackgroundRefiner(videosRef.current);
          if (!isRightPanelPinned) setIsSessionsOpen(false);
        }}
        onClose={onClose}
        timeFormat={getGlobalTimeFormat()}
        isPinned={isRightPanelPinned}
        initialFavoritesOnly={favoritesOnly}
        onTogglePin={handleToggleRightPanelPinned}
      />
  );
  const renderFlagManager = (onClose: () => void) => (
      <FlagManager
        isOpen
        onClose={onClose}
        videos={unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videos}
        activeAlbum={activeAlbum}
        allAlbums={albums}
        albumVideosCache={albumVideosCacheRef.current}
        onPlaySingleFlag={handlePlaySingleFlag}
        onPlayStitchedFlags={handlePlayStitchedFlags}
        onOpenAlbum={handleOpenAlbumById}
        onOpenFlagInAlbum={handleOpenFlagInAlbum}
        onCancelFlagPlayback={handleCancelFlagPlayback}
        isFlagPlaybackActive={Boolean(activeFlagPlayback)}
        isPlayerLoopEnabled={forceContinuousPlay}
        onTogglePlayerLoop={unlessLocked(setForceContinuousPlay)}
        onScrubFlag={handleScrubFlag}
        timeFormat={getGlobalTimeFormat()}
        isPinned={isRightPanelPinned}
        onTogglePin={handleToggleRightPanelPinned}
        activePlayingFlagId={realtimeFlagState?.activeFlagId || activeFlagPlayback?.activeFlag.id || null}
        flagPlaybackProgress={realtimeFlagState?.flagProgress ?? activeFlagProgress}
        flagPlaybackElapsedSec={realtimeFlagState?.flagElapsedSec ?? activeFlagElapsedSec}
      />
  );
  const renderBookmarkManager = (onClose: () => void) => (
      <BookmarkManager
        isOpen
        onClose={onClose}
        videos={unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videos}
        allAlbums={albums}
        authorizedDrives={effectiveAuthorizedDrives}
        isPinned={isRightPanelPinned}
        onTogglePin={handleToggleRightPanelPinned}
        onOpenDriveOrFolderBookmark={handleOpenDriveOrFolderBookmark}
        onPlayFileBookmark={handlePlayFileBookmark}
      />
  );

  const cinemaLibrary = {
    albums: cinemaAlbums,
    albumVideos: albumVideosCacheRef.current,
    calc: calculatedGpsSettings,
    canUseMap: bootMode !== "no-map" && bootMode !== "safe",
  };
  // Albums, Cinema and the Map get ready while nothing else happens, so that they open at once.
  const openAlbumVideos = activeAlbum ? allAlbumVideos : videos;
  const readyContentKey = useMemo(
    () =>
      `${activeAlbum?.id ?? ""}|${openAlbumVideos.length}|${albums
        .map((a) => `${a.id}:${a.name}:${a.scanStats?.totalFiles ?? 0}`)
        .join("|")}`,
    [activeAlbum?.id, openAlbumVideos.length, albums],
  );
  const readyViews = useReadyViews({
    isOn:
      (bootMode === "normal" || bootMode === "no-map") &&
      !splashVisible &&
      !standaloneMediaPath &&
      !isMobileView &&
      !isScanningDirs &&
      !hasBlockingAppModal,
    viewMode,
    contentKey: readyContentKey,
    canPrepareCinema: viewMode !== "list" && !popups.list,
    prepareMap:
      bootMode === "no-map" || bootMapDisabled
        ? null
        : async (shouldStop) => {
            preloadOfflineMap();
            const { pointCount } = await prewarmMapSessionCache(
              albums,
              albumVideosCacheRef.current,
              calculatedGpsSettings,
              {
                videos: openAlbumVideos,
                deadlineMs: Infinity,
                maxThumbnails: 25,
                shouldCancel: shouldStop,
                onStatus: () => {},
              },
            );
            return pointCount > 0;
          },
  });
  const mainGroupProps: Partial<React.ComponentProps<typeof UnifiedPlayer>> | null = mainGroup && {
    videos: mainGroup.videos,
    allVideos: mainGroup.videos,
    timeRangeStart: mainGroup.timeRangeStart,
    timeRangeEnd: mainGroup.timeRangeEnd,
    onChangeTimeRange: (start, end) =>
      setMainGroup((prev) => prev && { ...prev, timeRangeStart: start, timeRangeEnd: end }),
    jumpToTime: mainGroup.jumpToTime,
    activeAlbum: mainGroupAlbum,
    groupTitle: mainGroup.title,
    forceContinuousPlay: groupLoop,
    setForceContinuousPlay: setGroupLoop,
    isNonStitchedMode: false,
    startPaused: false,
    daypartFilter: "all",
    searchQuery: "",
    activeFlagPlayback: null,
    // These would move the album's own place.
    onActiveVideoChange: undefined,
    onPlayerStateSnapshotChange: undefined,
    onSetAlbumThumbnail: undefined,
    onDrillDown: undefined,
    onSaveCombinedVideo: undefined,
    ...(mainGroup.isCinema && {
      onActiveVideoChange: (video: VideoFile | null) => video && setCinemaGroupVideo(video),
      onPlayerStateSnapshotChange: (state) => {
        cinemaGroupStateRef.current = state;
      },
      forceContinuousPlay,
      setForceContinuousPlay,
    }),
  };
  // Cinema has its own bar, with the way back.
  const mainGroupSurface = mainGroup?.isCinema && hasCinemaBar ? null : mainGroup ? (
    <MapGroupBanner
      title={mainGroup.title}
      from={mainGroup.isCinema ? "From Cinema" : undefined}
      backLabel="Back to album" onBack={handleBackToAlbum} />
  ) : (
    <MapGroupMirrorOverlay />
  );

  return (
    <ContextMenuProvider albums={albums} handlers={contextMenuHandlers}>
    <LockNotice />
    <div
      className="flex flex-col h-screen bg-zinc-950 overflow-hidden font-sans text-zinc-50 relative"
    >
      {isSafeModeActive && (
        <div className="bg-amber-950/90 border-b border-amber-500/40 text-amber-100 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 z-50">
          <div className="font-medium">
            {safeModeKeyTriggered
              ? "Safe Mode active (started fresh via S key) — previous session, album, map, and player were not resumed."
              : "Safe Mode active — auto-loading and map startup are disabled so you can recover safely."}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await exportSafeModeConfigTxt(albums, appDisplayVersion);
                } catch {
                  showAppToast("Failed to export config", "error");
                }
              }}
              className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 text-[11px] font-semibold cursor-pointer transition-colors"
            >
              Export Config
            </button>
            <button
              type="button"
              onClick={() => setViewMode("albums")}
              className="px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer transition-colors"
            >
              Manage Albums
            </button>
            <button
              type="button"
              onClick={() => {
                clearSafeModeKeyLatch();
                setSafeModeKeyTriggered(false);
                clearCrashStateAndResumeNormal();
                setBootMapDisabled(false);
                bootStartedRef.current = false;
                didAttemptStartupRestoreRef.current = false;
                setBootStages([
                  { id: "album", label: "Loading Album", status: "pending" },
                  { id: "config", label: "Player Configuration", status: "pending" },
                  { id: "map", label: "Map", status: "pending" },
                  getInitialUpdateStage(),
                ]);
                setBootProgressPct(6);
                setSplashVisible(true);
                setSplashFadingOut(false);
                setBootMode("normal");
                setBootRunSeq((n) => n + 1);
              }}
              className="px-2.5 py-1 rounded-md bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
            >
              Exit Safe Mode
            </button>
          </div>
        </div>
      )}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">

      {!isMobileView && (
        isLeftPanelHidden ? (
          <button
            type="button"
            onClick={() => handleToggleLeftPanelHidden(false)}
            className="w-5 shrink-0 h-full bg-zinc-950 border-r border-zinc-800/90 hover:bg-zinc-900 hover:border-zinc-700 transition-colors flex flex-col items-center pt-2.5 cursor-pointer group select-none"
            title="Show Left Panel"
            aria-label="Show Left Panel"
          >
            <ChevronRight className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-100 transition-colors shrink-0" />
          </button>
        ) : (
        <div className="font-group-ui font-group-hover-highlight h-full flex flex-col shrink-0 min-w-0">
          <Profiler id="CalendarSidebar" onRender={onReactProfileRender}>
            <CalendarSidebar
            videos={unfilteredActiveVideos}
            activeViewMode={viewMode}
            activeAlbumName={activeAlbum?.name}
            onOpenScanDetails={activeAlbum ? handleOpenScanDetails : undefined}
            onHidePanel={() => handleToggleLeftPanelHidden(true)}
            searchQuery={searchQuery}
            onSearchQueryChange={handleSearchQueryChange}
            searchScope={searchScope}
            onSearchScopeChange={setSearchScope}
            isTimelineFiltered={isTimelineFiltered}
            onToggleTimelineFiltered={handleToggleTimelineFiltered}
            onJumpToVideo={handleJumpToVideo}
            timeRange={timeRange}
            activePlayingVideo={activePlayingVideo}
            onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
            diagnosticCounts={diagnosticCounts}
            daypartFilter={daypartFilter}
            onDaypartFilterChange={handleDaypartFilterChange}
            onSelectRange={(start, end, viewModeTarget = "player") => {
              if (refuseWhileLocked()) return;
              const newTimeRange = { start, end };
              setTimeRange(newTimeRange);
              timeRangeRef.current = newTimeRange;

              const candidatePool =
                activeVideos.length > 0 || daypartFilter !== "all" || isTimelineFiltered
                  ? activeVideos
                  : (unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videosRef.current);

              const inRangeSorted = candidatePool
                .filter((v) => {
                  const vEnd = v.startTime + (v.duration ? v.duration * 1000 : 2000);
                  return v.startTime <= end && vEnd >= start;
                })
                .sort((a, b) => a.startTime - b.startTime);

              if (viewModeTarget === "list") {
                const fallbackPool = inRangeSorted.length > 0
                  ? inRangeSorted
                  : (unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videosRef.current);
                const targetVideo = fallbackPool.find((v) => v.startTime >= start && v.startTime <= end) || fallbackPool[0];
                if (targetVideo) {
                  const fullPath = (
                    targetVideo.absolutePath ||
                    (targetVideo.file as any)?.__tauriPath ||
                    targetVideo.relativePath ||
                    targetVideo.file?.webkitRelativePath ||
                    (targetVideo.file as any)?.relativePath ||
                    ""
                  ).replace(/\\/g, "/");
                  const parentDir = fullPath.includes("/") ? fullPath.split("/").slice(0, -1).join("/") : "";
                  setFolderFilterContext(parentDir);
                  setLastViewedVideoId(targetVideo.id);
                  setActivePlayingVideo(targetVideo);
                  setGlobalFocusTime(targetVideo.startTime);
                }
              } else if (viewModeTarget !== "thumbnails" && inRangeSorted.length > 0) {
                const isCurrentInBin = activePlayingVideo && inRangeSorted.some((v) => v.id === activePlayingVideo.id);
                if (!isCurrentInBin) {
                  const firstVid = inRangeSorted[0];
                  setActivePlayingVideo(firstVid);
                  setLastViewedVideoId(firstVid.id);
                  setLastPlayedVideoName(firstVid.name);
                  setGlobalFocusTime(firstVid.startTime);
                  setJumpToTime({
                    timestamp: firstVid.startTime,
                    videoId: firstVid.id,
                    videoName: firstVid.name,
                    reqId: Date.now() + Math.random(),
                    fromSearch: false,
                  });
                }
              }
              setViewMode(viewModeTarget);
              
              refinerRef.current.isCancelled = true;
              startBackgroundRefiner(videosRef.current);
            }}
            authorizedDrives={effectiveAuthorizedDrives}
            expiredDrives={effectiveExpiredDrives}
            onAuthorizeDrive={handleAuthorizeDrive}
            isDesktopMode={isDesktopMode}
            systemDrives={systemDrives}
            isScanningDrives={isRescanningSystemDrives}
            onRescanDrives={() => handleRescanSystemDrives(false)}
            albums={albums}
            activeAlbumId={activeAlbum?.id || null}
            activeAlbum={activeAlbum}
            isNonStitchedMode={isNonStitchedMode}
            onSelectNonStitchedMedia={handleSelectNonStitchedMedia}
            includePhotos={includePhotos}
            onTogglePhotos={togglePhotos}
            onPlaySingleMedia={handlePlaySingleMedia}
            onPlayHistoryItem={handlePlayHistoryItem}
            onOpenHistoryInAlbum={handleOpenHistoryInAlbum}
            onAddPathToAlbum={handleAddPathToAlbum}
            linkedFolders={linkedFolders}
            onAuthorizeFolder={handleAuthorizeFolder}
            onAddFolderToAlbums={handleAddFolderToAlbums}
            onRemoveFolder={handleRemoveFolder}
          />
          </Profiler>
        </div>
        )
      )}

      <main className="flex-grow min-w-0 p-3 flex flex-col h-screen overflow-hidden bg-black">
        {!isMobileView && isLeftPanelHidden && (
          <div
            data-font-group="sidebar_album_title"
            className="mb-1.5 flex items-center gap-2 min-w-0 shrink-0 font-group-hover-highlight"
          >
            <Database className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span
              onClick={activeAlbum ? handleOpenScanDetails : undefined}
              className={`text-sm font-bold text-zinc-100 truncate ${
                activeAlbum ? "cursor-pointer hover:text-white" : ""
              }`}
              title={activeAlbum ? `Album: ${activeAlbum.name}, Click for scan details` : "No album loaded"}
            >
              Album: {activeAlbum?.name || "None Loaded"}
            </span>
          </div>
        )}
        <header className="mb-2 flex items-center justify-between gap-3 shrink-0 flex-wrap relative z-10 font-group-header font-group-hover-highlight">
          <div className="flex items-center flex-wrap gap-2 min-w-0 flex-1 relative z-20">
            {/* View Selectors: Albums, Player, List, Settings */}
            <div data-font-group="top_nav" className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-1 shrink-0 font-group-hover-highlight">
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> albums (from ${viewMode})`);
                  setViewMode("albums");
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === "albums"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Library className="w-3.5 h-3.5" />
                <span>Albums</span>
              </button>
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> cinema (from ${viewMode})`);
                  setViewMode("cinema");
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === "cinema"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Your TV shows, movies and vacations on a big screen, from the open album or from all albums"
              >
                <Popcorn className="w-3.5 h-3.5 text-green-400" />
                <span>Cinema</span>
              </button>
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> player (from ${viewMode})`);
                  setViewMode("player");
                  setFolderFilterContext(null);
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === "player"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Clapperboard className="w-3.5 h-3.5" />
                <span>Player</span>
              </button>
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> remix (from ${viewMode})`);
                  setViewMode("remix");
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === "remix"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Create beat-synced chronological highlight remixes with DJ music mixing & RIFE export"
              >
                <Wand2 className="w-3.5 h-3.5 text-fuchsia-400" />
                <span>Remix</span>
              </button>
              <button
                onClick={() => {
                  void handleTopNavMapClick();
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === "map"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Plot all album photos and videos on the interactive World Map"
              >
                <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                <span>Map</span>
              </button>
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> thumbnails (from ${viewMode})`);
                  setViewMode("thumbnails");
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === "thumbnails"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Browse all loaded videos and photos in a resizable thumbnail grid"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Thumbnails</span>
              </button>
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> folders (from ${viewMode})`);
                  setViewMode("list");
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === "list"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/60"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Browse organized folders, filmstrips, Explorer selection, and batch metadata tools"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                <span>Folders</span>
              </button>
              <button
                onClick={() => {
                  if (isSessionsOpen) {
                    setIsSessionsOpen(false);
                  } else {
                    setIsSessionsOpen(true);
                    setIsFlagsOpen(false);
                    setIsBookmarksOpen(false);
                  }
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  isSessionsOpen
                    ? "bg-amber-500 text-black font-bold shadow-[0_0_12px_rgba(245,158,11,0.4)] border border-amber-400"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Open Session Manager (Favourite trips, category filters & session history)"
              >
                <SessionsPhotosIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Sessions</span>
              </button>
              <button
                onClick={() => {
                  if (isFlagsOpen) {
                    setIsFlagsOpen(false);
                  } else {
                    setIsFlagsOpen(true);
                    setIsSessionsOpen(false);
                    setIsBookmarksOpen(false);
                  }
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  isFlagsOpen
                    ? "bg-emerald-500 text-black font-bold shadow-[0_0_12px_rgba(16,185,129,0.4)] border border-emerald-400"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Open Flag Manager (Point flags, ranges & cross-album playback stitching)"
              >
                <Flag className="w-3.5 h-3.5 shrink-0 fill-current" />
                <span>Flags</span>
              </button>
              <button
                onClick={() => {
                  if (isBookmarksOpen) {
                    setIsBookmarksOpen(false);
                  } else {
                    setIsBookmarksOpen(true);
                    setIsSessionsOpen(false);
                    setIsFlagsOpen(false);
                  }
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  isBookmarksOpen
                    ? "bg-cyan-500 text-black font-bold shadow-[0_0_12px_rgba(6,182,212,0.4)] border border-cyan-400"
                    : "text-zinc-400 hover:text-white"
                }`}
                title="Open Bookmarks (Saved drives, folders, videos & photos)"
              >
                <Bookmark className="w-3.5 h-3.5 shrink-0 fill-current" />
                <span>Bookmarks</span>
              </button>
              <button
                onClick={() => {
                  recordSubsystemActivity("UI", `Switched view -> settings (from ${viewMode})`);
                  setViewMode("settings");
                  if (isMobileView) setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === "settings"
                    ? "bg-zinc-850 text-white shadow-sm font-bold border border-zinc-700/40"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
            </div>

            {/* Mobile View Toggle Button (Only displayed on mobile devices so mobile users can switch back & forth) */}
            {isMobileDevice && (
              <button
                onClick={() => setIsMobileView(!isMobileView)}
                className="flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 shrink-0"
                title="Toggle Mobile/Desktop Layout"
              >
                {isMobileView ? "Desktop View" : "Mobile View"}
              </button>
            )}

            {/* Fullscreen Toggle Button (Tauri v2 Native Window + Browser Fallback) */}
            <button
              type="button"
              onClick={handleToggleFullscreen}
              data-font-group="top_nav"
              className={`flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-all cursor-pointer border select-none shrink-0 active:scale-95 font-group-hover-highlight ${
                isAppFullscreen
                  ? "bg-blue-600/90 border-blue-500 text-white font-bold shadow-[0_0_12px_rgba(59,130,246,0.5)]"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800 hover:border-zinc-700"
              }`}
              title={
                isAppFullscreen
                  ? "Exit Fullscreen Mode (Press F11 or Esc)"
                  : "Enter Fullscreen Mode (Press F11)"
              }
            >
              {isAppFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-blue-200 shrink-0" />
                  <span>Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span>Fullscreen</span>
                </>
              )}
            </button>

            {/* Multi-Screen / Undock & Layout Manager Dropdown */}
            <div className="shrink-0">
              <button
                ref={screensButtonRef}
                type="button"
                onClick={() => {
                  if (!isScreensMenuOpen) void handleRefreshMonitors();
                  setIsScreensMenuOpen((prev) => !prev);
                }}
                data-font-group="top_nav"
                className={`flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-all cursor-pointer border select-none shrink-0 font-group-hover-highlight ${
                  undockedPanels.length > 0 || isScreensMenuOpen
                    ? "bg-sky-600/25 border-sky-500/60 text-sky-200"
                    : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800 hover:border-zinc-700"
                }`}
                title="Undock Player, Map, Map Player, or any menu onto multiple screens & manage saved layouts"
              >
                <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Screens</span>
                {undockedPanels.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-sky-500/30 border border-sky-400/50 text-[10px] font-bold text-sky-100 tabular-nums">
                    {undockedPanels.length}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
              </button>

              <ScreensMenu
                isOpen={isScreensMenuOpen}
                anchorRef={screensButtonRef}
                onClose={() => setIsScreensMenuOpen(false)}
                viewMode={viewMode}
                monitors={msMonitors}
                undockedPanels={undockedPanels}
                prefs={msPrefs}
                onUpdatePrefs={handleUpdateMsPrefs}
                layoutCount={msLayouts.length}
                onUndock={(id) => void handleUndockPanel(id)}
                onRedock={(id) => void handleRedockPanel(id)}
                onFocus={(id) => void handleFocusPanel(id)}
                onUndockAll={() => void handleUndockAllPanels()}
                onRedockAll={() => void handleRedockAllPanels()}
                onOpenLayoutManager={() => {
                  setIsScreensMenuOpen(false);
                  setIsLayoutManagerOpen(true);
                }}
              />
            </div>

            {/* Source Folders, Rescan & Unload album Controls on Top Row (when activeAlbum and not albums view) */}
            {activeAlbum && viewMode !== "albums" && !isMobileView && (
              <div data-font-group="source_folders" className="flex items-center flex-wrap gap-2 min-w-0 font-group-hover-highlight">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={async () => {
                      if (!activeAlbum || refuseWhileLocked()) return;
                      if (isYouTubeAlbum(activeAlbum)) {
                        try {
                          showAppToast(`Syncing YouTube sources for "${activeAlbum.name}"…`, "info");
                          const res = await syncAllYouTubeSources(activeAlbum);
                          setAlbums((prev) => prev.map((a) => (a.id === res.album.id ? res.album : a)));
                          setActiveAlbum(res.album);
                          const cMap = await checkCachedYouTubeVideos(
                            (res.album.videos || []).map((v) => v.videoId),
                          );
                          const pMap: Record<string, string> = {};
                          for (const [id, st] of Object.entries(cMap)) {
                            if (st.cached && st.localPath) pMap[id] = st.localPath;
                          }
                          const rebuilt = buildVideoFilesForYouTubeAlbum(res.album, pMap);
                          albumVideosCacheRef.current[res.album.id] = rebuilt;
                          setVideos(rebuilt);
                          videosRef.current = rebuilt;
                          if (rebuilt.length > 0) {
                            const s = [...rebuilt].sort((a, b) => a.startTime - b.startTime);
                            const nr = {
                              start: s[0].startTime,
                              end: s[s.length - 1].startTime + getMediaDurationMs(s[s.length - 1], pictureDuration),
                            };
                            setTimeRange(nr);
                            timeRangeRef.current = nr;
                          }
                          showAppToast(
                            res.errors.length > 0
                              ? `Synced with warnings: +${res.added} added`
                              : `Synced "${res.album.name}": +${res.added} added, -${res.removed} removed`,
                            res.errors.length > 0 ? "warning" : "success",
                          );
                        } catch (err: any) {
                          showAppToast(err?.message || "YouTube sync failed.", "error");
                        }
                        return;
                      }
                      if (albumVideosCacheRef.current[activeAlbum.id]) {
                        delete albumVideosCacheRef.current[activeAlbum.id];
                      }
                      setVideos([]);
                      videosRef.current = [];
                      handleOpenAlbum(activeAlbum);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 hover:text-white text-zinc-300 rounded-md transition-all cursor-pointer group text-xs font-mono shadow-sm active:scale-95"
                    title={
                      isYouTubeAlbum(activeAlbum)
                        ? "Sync all linked YouTube playlists & channels"
                        : "Force a complete rescan of this album's folders"
                    }
                  >
                    <RefreshCw
                      className={`w-3 h-3 group-hover:rotate-180 transition-transform duration-500 ${
                        isYouTubeAlbum(activeAlbum) ? "text-red-400" : "text-blue-400"
                      }`}
                    />
                    <span>{isYouTubeAlbum(activeAlbum) ? "Sync YouTube" : "Re-Scan Sources"}</span>
                  </button>
                  <button
                    onClick={() => handleUnloadCurrentAlbum()}
                    className="flex items-center gap-1 px-2.5 py-1 bg-zinc-900 border border-zinc-800 hover:bg-red-950/40 hover:border-red-900/60 hover:text-red-300 text-zinc-400 rounded-md transition-all cursor-pointer group text-xs font-mono shadow-sm active:scale-95"
                    title="Unload this album and reset player timeline to idle state"
                  >
                    <X className="w-3 h-3 group-hover:scale-110 transition-transform text-red-400" />
                    <span>Unload Album</span>
                  </button>
                </div>

                {isYouTubeAlbum(activeAlbum) && (
                  <div className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md font-mono bg-red-950/35 text-red-200 border border-red-800/60">
                    <Youtube className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    <span className="font-semibold">{activeAlbum.name}</span>
                    <span className="text-red-300/70 text-[10px]">
                      · {activeAlbum.videos?.length || 0} videos
                      {(activeAlbum.linkedSources?.length || 0) > 0
                        ? ` · ${activeAlbum.linkedSources.length} source${activeAlbum.linkedSources.length === 1 ? "" : "s"}`
                        : ""}
                    </span>
                  </div>
                )}

                {/* Active Folders Chips */}
                {!isYouTubeAlbum(activeAlbum) && activeAlbum.directories.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5">
                    {activeAlbum.directories.map((dir, idx) => {
                      const normDirKey = normalizeMediaPathForMatch(dir);
                      const isScanned = Boolean(normDirKey && scannedDirNormSet.has(normDirKey));
                      const winDir = formatWindowsPath(dir);
                      const isActiveDir = activePlayingVideo && doesMediaMatchAlbumEntry(activePlayingVideo, dir);
                      return (
                        <div
                          key={idx}
                          onClick={() => {
                            if (refuseWhileLocked()) return;
                            let start = Infinity;
                            let end = -Infinity;
                            for (let i = 0; i < videos.length; i++) {
                              const v = videos[i];
                              if (doesMediaMatchAlbumEntry(v, dir)) {
                                if (v.startTime < start) start = v.startTime;
                                const vEnd = v.startTime + getMediaDurationMs(v);
                                if (vEnd > end) end = vEnd;
                              }
                            }
                            if (isFinite(start) && isFinite(end)) {
                              setTimeRange({ start, end });
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setSourceFoldersContextMenu({ x: e.clientX, y: e.clientY, dir });
                          }}
                          className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md font-mono select-none cursor-pointer transition-all border shadow-sm max-w-[340px] 2xl:max-w-[440px] shrink-0 group/folder active:scale-95 ${
                            isActiveDir
                              ? "bg-blue-950/60 text-blue-300 border-blue-600/70 shadow-[0_0_12px_rgba(59,130,246,0.35)] font-semibold"
                              : isScanned
                              ? "bg-emerald-950/25 text-emerald-300 border-emerald-800/50 hover:bg-emerald-900/30 hover:border-emerald-700/60"
                              : "bg-zinc-900/90 text-zinc-400 border-zinc-800 hover:bg-zinc-800 hover:text-zinc-200 hover:border-zinc-700"
                          }`}
                          title={
                            isScanned
                              ? `Folder '${winDir}' is scanned & active. Click to focus timeline, Right-click for options.`
                              : `Folder '${winDir}' is active. Click to focus timeline, Right-click for options.`
                          }
                        >
                          <FolderOpen className="w-3.5 h-3.5 shrink-0 opacity-70 group-hover/folder:opacity-100 transition-opacity" />
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActiveDir ? "bg-blue-400 shadow-[0_0_8px_rgba(59,130,246,0.8)]" : isScanned ? "bg-emerald-400" : "bg-zinc-600"}`}
                          />
                          <span className="truncate font-mono text-xs tracking-tight whitespace-nowrap">
                            {formatFolderDisplay(dir, 38)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Progress and status messages to the right of Mobile Mode */}
            <div data-font-group="status_banner" className="flex items-center gap-2 font-group-hover-highlight flex-wrap">
              {timelineConstructionCompleteNotice && (
                <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 bg-emerald-950/70 border border-emerald-500/50 px-3 py-1 rounded-lg shrink-0 shadow-lg shadow-emerald-950/50 animate-in fade-in duration-200">
                  <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />
                  <span className="font-semibold">Scanning and Timeline Construction Complete</span>
                  <button
                    onClick={() => setTimelineConstructionCompleteNotice(false)}
                    className="ml-1.5 px-2 py-0.5 rounded bg-emerald-800/60 hover:bg-emerald-700 text-white text-[10px] font-bold transition-colors cursor-pointer border border-emerald-500/40"
                    title="Dismiss message"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              {isScanningDirs && isScanningDirsMinimized && (
                <div className="flex items-center gap-2 text-xs font-mono text-blue-400 bg-blue-950/40 border border-blue-900/60 px-2.5 py-0.5 rounded-lg shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Scanning Dirs ({scanProgressPercent}%) • {scanCompletionEstimate || "Estimating..."}</span>
                  <button
                    onClick={() => {
                      setIsScanningDirsMinimized(false);
                      setIsGeekMetricsOpen(true);
                    }}
                    className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-600/60 text-emerald-300 hover:text-white text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Open Album Loading Details"
                  >
                    <Activity className="w-3 h-3 text-emerald-400 animate-pulse" />
                    <span>Details</span>
                  </button>
                  <button
                    onClick={() => {
                      setIsScanningDirsMinimized(false);
                      setIsGeekMetricsOpen(true);
                    }}
                    className="p-0.5 hover:text-white transition-colors cursor-pointer ml-0.5"
                    title="Expand Album Loading Window"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={handleCancelAlbumScan}
                    className="px-1.5 py-0.5 rounded bg-red-950/70 border border-red-700/60 text-red-300 hover:text-white hover:bg-red-900/80 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer ml-1 active:scale-95"
                    title="Cancel Album Load & Keep Player Idle"
                  >
                    <X className="w-3 h-3 text-red-400" />
                    <span>Cancel</span>
                  </button>
                </div>
              )}
              {(backgroundProgress.isRunning || (isBackgroundPaused && videos.length > 0 && backgroundProgress.message && backgroundProgress.message !== "Complete")) && (
                <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 bg-zinc-900 border border-zinc-800 px-2.5 py-0.5 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleBackgroundPause}
                    className={`p-1 -ml-1 rounded transition-colors cursor-pointer flex items-center justify-center shrink-0 active:scale-95 ${
                      isBackgroundPaused
                        ? "text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/60"
                        : "text-amber-400 hover:text-amber-300 hover:bg-zinc-800"
                    }`}
                    title={isBackgroundPaused ? "Resume all background processing" : "Pause all background processing"}
                    aria-label={isBackgroundPaused ? "Resume background processing" : "Pause background processing"}
                  >
                    {isBackgroundPaused ? (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    )}
                  </button>
                  {isBackgroundPaused ? (
                    <>
                      <span className="text-amber-400 font-semibold">Paused</span>
                      <span className="text-zinc-600">|</span>
                      <span className="text-zinc-400">{backgroundProgress.message}</span>
                    </>
                  ) : (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin text-blue-500" />
                      <span>{backgroundProgress.message}</span>
                      {backgroundProgress.subMessage && (
                        <span className="text-zinc-500 text-[10px]">({backgroundProgress.subMessage})</span>
                      )}
                    </>
                  )}
                </div>
              )}
              {isScanning && !isScanningDirs && (
                <div className="flex items-center gap-2 text-xs font-mono text-amber-500 bg-zinc-900 border border-zinc-850 px-2.5 py-0.5 rounded-full animate-pulse shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                  <span>Scanning Folder...</span>
                </div>
              )}
              {albumRescanBanner && !albumRescanBanner.dismissed && albumRescanBanner.albumId === activeAlbum?.id && (
                <div
                  className={`flex items-center gap-1.5 text-xs font-mono px-2.5 py-0.5 rounded-lg border shrink-0 transition-colors ${
                    albumRescanBanner.phase === "scanning"
                      ? "bg-sky-950/50 border-sky-700/50 text-sky-300"
                      : "bg-emerald-950/50 border-emerald-700/50 text-emerald-300"
                  }`}
                  title={
                    albumRescanBanner.phase === "scanning"
                      ? `Checking folders for new or updated photos & videos in "${albumRescanBanner.albumName}"...`
                      : albumRescanBanner.addedCount > 0 || albumRescanBanner.removedCount > 0
                        ? `"${albumRescanBanner.albumName}" rescanned: +${albumRescanBanner.addedCount} added` +
                          (albumRescanBanner.futureAdded > 0 || albumRescanBanner.pastAdded > 0
                            ? ` (${albumRescanBanner.futureAdded} ahead, ${albumRescanBanner.pastAdded} earlier)`
                            : "") +
                          (albumRescanBanner.removedCount > 0 ? `, -${albumRescanBanner.removedCount} removed` : "")
                        : `"${albumRescanBanner.albumName}" rescanned (${albumRescanBanner.checkedFiles.toLocaleString()} files checked, up to date)`
                  }
                >
                  {albumRescanBanner.phase === "scanning" ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin text-sky-400 shrink-0" />
                      <span>Album Rescan</span>
                      {albumRescanBanner.checkedFiles > 0 && (
                        <span className="text-[10px] text-sky-400/80 tabular-nums">
                          ({albumRescanBanner.checkedFiles.toLocaleString()})
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>Album Updated</span>
                      {albumRescanBanner.addedCount > 0 && (
                        <span className="text-[10px] text-emerald-200/90 tabular-nums">
                          (+{albumRescanBanner.addedCount})
                        </span>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setAlbumRescanBanner((prev) => (prev ? { ...prev, dismissed: true } : null))
                    }
                    className="ml-0.5 p-0.5 rounded hover:bg-white/10 text-current opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
                    title="Dismiss notification"
                    aria-label="Dismiss Album Updated notification"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
              {liveLiquidFlowStatus.job && liveLiquidFlowStatus.dismissed && (
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent("stitch-reopen-liquidflow-progress"))
                  }
                  className="flex items-center gap-2 text-xs font-mono px-2.5 py-1 rounded-lg border bg-blue-950/80 hover:bg-blue-900/80 border-blue-500/70 text-blue-100 transition-colors cursor-pointer shrink-0 tabular-nums shadow-[0_0_12px_rgba(37,99,235,0.35)]"
                  title="LiquidFlow RIFE synthesis active, click to open progress window"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
                  <span>
                    LiquidFlow: {Math.round(liveLiquidFlowStatus.job.percent)}% ({liveLiquidFlowStatus.job.stage})
                  </span>
                  <span className="text-[10px] text-blue-300 underline underline-offset-2">
                    Open
                  </span>
                </button>
              )}
              {rifeQueueSnapshot.items.length > 0 && (() => {
                const pendingCount = rifeQueueSnapshot.activeCount + rifeQueueSnapshot.queuedCount;
                const runningItem = rifeQueueSnapshot.items.find((i) => i.status === "running");
                return (
                  <button
                    type="button"
                    onClick={() => rifeExportQueue.openQueue()}
                    className={`flex items-center gap-2 text-xs font-mono px-2.5 py-1 rounded-lg border transition-colors cursor-pointer shrink-0 tabular-nums ${
                      pendingCount > 0
                        ? "bg-blue-950/60 hover:bg-blue-900/60 border-blue-600/50 text-blue-200"
                        : "bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200"
                    }`}
                    title="Open LiquidFlow RIFE Export Queue"
                  >
                    {runningItem ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
                    ) : (
                      <ListChecks className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span>
                      {runningItem
                        ? `RIFE Queue: ${runningItem.percent}% (${formatEtaDuration(rifeQueueSnapshot.allJobsEtaSeconds)})${pendingCount > 1 ? ` · ${pendingCount} left` : ""}`
                        : `RIFE Queue (${rifeQueueSnapshot.completedCount}/${rifeQueueSnapshot.items.length})`}
                    </span>
                  </button>
                );
              })()}
            </div>
          </div>

          {isMobileView && (
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className={`p-1.5 rounded-lg transition-colors border ${
                isMobileMenuOpen
                  ? "bg-zinc-700 text-white border-zinc-600"
                  : "bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-zinc-300"
              }`}
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
        </header>

        {/* Active Undocked Windows Strip */}
        {undockedPanels.length > 0 && msPrefs.showUndockedStrip && (
          <div className="mx-2 mb-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/90 border border-zinc-800/90 flex items-center justify-between gap-2 flex-wrap shrink-0 z-30">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 mr-1">
                Undocked:
              </span>
              {undockedPanels.map((pid) => {
                const meta = DOCKABLE_PANEL_MAP[pid];
                return (
                  <div
                    key={pid}
                    className="inline-flex items-center rounded-md bg-zinc-800/90 border border-zinc-700/80 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => void handleFocusPanel(pid)}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] text-zinc-100 hover:bg-zinc-700 cursor-pointer"
                      title={`Focus ${meta.label}`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: meta.accentHex }}
                      />
                      <span>{meta.shortLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRedockPanel(pid)}
                      className="px-1 py-0.5 text-zinc-400 hover:text-white hover:bg-zinc-700 cursor-pointer border-l border-zinc-700/80"
                      title={`Redock ${meta.label}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsLayoutManagerOpen(true)}
                className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-mono text-sky-300 cursor-pointer"
              >
                Layouts
              </button>
              <button
                type="button"
                onClick={() => void handleRedockAllPanels()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/40 text-[10px] font-mono text-amber-200 cursor-pointer"
              >
                <ArrowDownLeft className="w-3 h-3" />
                Redock All
              </button>
            </div>
          </div>
        )}

        {/* Video Player Segment and right panel */}
        <div className={`flex-grow overflow-hidden min-h-0 relative flex flex-col gap-4 mb-2 mx-2 ${(isPlayerFullWindow || (isAppFullscreen && viewMode === "player")) ? "z-[65]" : "z-20"}`}>
          <div className={`flex-grow overflow-hidden min-h-0 bg-zinc-900 relative flex flex-col ${(isAppFullscreen || isPlayerFullWindow) && viewMode === "player" ? "rounded-none border-0" : "border border-zinc-800 rounded-2xl"}`}>
            {(viewMode === "albums" || popups.albums || readyViews.versions.albums > 0) && (
              <ReadyView
                isInUse={viewMode === "albums" || Boolean(popups.albums)}
                isShown={viewMode === "albums"}
                isPreparing={readyViews.preparing === "albums"}
                version={readyViews.versions.albums}
                className="flex flex-col flex-1 h-full min-h-0 font-group-ui font-group-hover-highlight"
              >
                <UndockableView
                  popup={popups.albums ?? null}
                  onShow={() => void handleFocusPanel("albums")}
                  onRedock={() => void handleRedockPanel("albums", true)}
                >
                <Profiler id="AlbumManager" onRender={onReactProfileRender}>
                  <AlbumManager
                    isActive={viewMode === "albums" || Boolean(popups.albums)}
                    activeAlbumId={activeAlbum?.id || null}
                    albums={albums}
                    setAlbums={setAlbums}
                    videos={videos}
                    albumVideosCache={albumVideosCacheRef.current}
                    onPlayAlbum={handlePlayAlbum}
                    onOpenAlbum={handleOpenAlbumInFolders}
                    onOpenAlbumAtSample={handlePlayAlbumAtSample}
                    authorizedDrives={effectiveAuthorizedDrives}
                    expiredDrives={effectiveExpiredDrives}
                    isDesktopMode={isDesktopMode}
                    systemDrives={systemDrives}
                    isScanningDrives={isRescanningSystemDrives}
                    onRescanDrives={() => handleRescanSystemDrives(false)}
                    onAuthorizeDrive={(letter) => {
                      setHighlightDriveAuth(false);
                      return handleAuthorizeDrive(letter);
                    }}
                    onSplitAlbumSubfolders={handleSplitAlbumSubfoldersInApp}
                    highlightDriveAuth={highlightDriveAuth}
                    onClearHighlightDriveAuth={() => setHighlightDriveAuth(false)}
                    isMobileView={isMobileView}
                    onPlayYouTubeNow={handlePlayYouTubeNow}
                    onOpenMapFilterForAlbum={(targetAlb) => {
                      if (isYouTubeAlbum(targetAlb) || !targetAlb.isMapCollection) return;
                      lastOpenedMediaFromMapAtRef.current = 0;
                      const savedFilter = targetAlb.mapFilter || {
                        itemCount: targetAlb.scanStats?.totalFiles ?? 0,
                      };
                      setFocusedMapFilter({
                        filter: savedFilter,
                        albumId: targetAlb.id,
                        albumName: targetAlb.name,
                        reqId: Date.now() + Math.random(),
                      });
                      setViewMode("map");
                    }}
                  />
                </Profiler>
                </UndockableView>
              </ReadyView>
            )}
            {(viewMode === "player" || videos.length > 0 || playerPopup || isMainPlayerLocked) && (
              <div
                className={`flex flex-col flex-1 h-full min-h-0 font-group-video font-group-hover-highlight ${
                  viewMode === "player"
                    ? "relative"
                    : playerPopup || isMainPlayerLocked
                      ? // Keep producing frames for the undocked window or a locked player; display:none would pause them.
                        "absolute inset-0 -z-10 opacity-0 pointer-events-none"
                      : "relative hidden"
                }`}
                onDragOver={(e) => {
                  if (e.dataTransfer?.types?.includes("text/uri-list") || e.dataTransfer?.types?.includes("text/plain")) {
                    const txt = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
                    if (!txt || /youtu\.?be/i.test(txt)) {
                      e.preventDefault();
                    }
                  }
                }}
                onDrop={(e) => {
                  const rawText =
                    e.dataTransfer?.getData("text/uri-list") ||
                    e.dataTransfer?.getData("text/plain") ||
                    "";
                  const parsed = classifyYouTubeSourceUrl(rawText.trim());
                  if (!parsed) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (parsed.videoId) {
                    const vidFile = convertYouTubeItemToVideoFile(
                      {
                        videoId: parsed.videoId,
                        url: canonicalYouTubeVideoUrl(parsed.videoId),
                        title: `YouTube Video (${parsed.videoId})`,
                        channelName: "YouTube",
                        durationSec: 60,
                        thumbnailUrl: canonicalYouTubeThumbnailUrl(parsed.videoId),
                        addedAt: Date.now(),
                        sourceIds: ["manual"],
                      },
                      Date.now(),
                    );
                    void handlePlayYouTubeNow(vidFile);
                    showAppToast("Loading dropped YouTube video…", "info");
                  } else if (parsed.type === "playlist" || parsed.type === "channel") {
                    showAppToast("Fetching dropped YouTube playlist…", "info");
                    void fetchYouTubePlaylistOrChannel(parsed.url)
                      .then((res) => {
                        if (res.items.length > 0) {
                          const first = convertYouTubeItemToVideoFile(res.items[0], Date.now());
                          void handlePlayYouTubeNow(first);
                        } else {
                          showAppToast("No videos found in dropped playlist.", "warning");
                        }
                      })
                      .catch((err: any) => {
                        showAppToast(err?.message || "Failed to load dropped playlist.", "error");
                      });
                  }
                }}
              >
                {viewMode === "player" && <MapPreviewOverlay player="main" />}
                {viewMode === "player" && !playerPopup && mainGroupSurface}
                {viewMode === "player" && !playerPopup && (
                  <ResumeNotice
                    onStartOver={handleStartOver}
                    isPlayerFullWindow={isPlayerFullWindow}
                    isLower={hasCinemaBar}
                  />
                )}
                {viewMode === "player" && !playerPopup && cinemaEndScreen}
                {playerPopup &&
                  createPortal(
                    <SurfaceWindowContext.Provider value={playerPopup.win}>
                      <MapPreviewOverlay player="main" />
                      {mainGroupSurface}
                      <ResumeNotice onStartOver={handleStartOver} isLower={hasCinemaBar} />
                      {cinemaEndScreen}
                    </SurfaceWindowContext.Provider>,
                    playerPopup.host,
                  )}
                <Profiler id="UnifiedPlayer" onRender={onReactProfileRender}>
                  <UnifiedPlayer
                    isActive={viewMode === "player" || Boolean(playerPopup) || isMainPlayerLocked}
                    isVisibleInMainWindow={viewMode === "player"}
                    undockedPopup={playerPopup}
                    onToggleUndock={() =>
                      playerPopup
                        ? void handleRedockPanel("player", true)
                        : void handleUndockPanel("player")
                    }
                    isSystemModalOpen={hasBlockingAppModal}
                    initialPlayerUiState={startupLastState.cfg.restoreFullWorkspaceState ? startupLastState.snap?.playerUi ?? null : null}
                    onPlayerStateSnapshotChange={handlePlayerStateSnapshotChange}
                    isNonStitchedMode={isNonStitchedMode}
                volume={globalVolume}
                onVolumeChange={handleGlobalVolumeChange}
                videos={currentViewVideos}
                allVideos={activeVideos}
                daypartFilter={daypartFilter}
                onClearDaypartFilter={() => handleDaypartFilterChange("all")}
                searchQuery={searchQuery}
                onSearchQueryChange={handleSearchQueryChange}
                onActiveVideoChange={handleActiveVideoChange}
                activeFlagPlayback={activeFlagPlayback}
                flagPlaybackProgress={activeFlagProgress}
                flagPlaybackElapsedSec={activeFlagElapsedSec}
                onCancelFlagPlayback={handleCancelFlagPlayback}
                onFlagPlaybackProgressChange={setRealtimeFlagState}
                thumbnailScale={thumbnailScale}
                setThumbnailScale={setThumbnailScale}
                currentFootageScale={currentFootageScale}
                setCurrentFootageScale={setCurrentFootageScale}
                footageScrubScale={footageScrubScale}
                setFootageScrubScale={setFootageScrubScale}
                albumScrubScale={albumScrubScale}
                setAlbumScrubScale={setAlbumScrubScale}
                hoverThumbnailScale={hoverThumbnailScale}
                hoverThumbnailOffset={hoverThumbnailOffset}
                thumbnailLimit={thumbnailLimit}
                setThumbnailLimit={setThumbnailLimit}
                autoplayDelay={autoplayDelay}
                preloadBuffer={preloadBuffer}
                transitionDelay={transitionDelay}
                timeRangeStart={timeRange ? timeRange.start : 0}
                timeRangeEnd={timeRange ? timeRange.end : 0}
                jumpToTime={jumpToTime}
                onToggleExclude={handleToggleExclude}
                onRelinkVideo={handleRelinkVideo}
                forceContinuousPlay={forceContinuousPlay}
                setForceContinuousPlay={setForceContinuousPlay}
                startFullscreen={startFullscreen}
                onFullscreenHandled={() => setStartFullscreen(false)}
                isMobileView={isMobileView}
                pictureDuration={pictureDuration}
                startPaused={startPaused}
                activeAlbum={activeAlbum}
                onSetAlbumThumbnail={(albumId, thumbDataUrl) => {
                  setAlbums((prev) =>
                    prev.map((a) => (a.id === albumId ? { ...a, customThumbnail: thumbDataUrl } : a))
                  );
                  safeLocalStorage.setItem(`stitch_album_thumb_${albumId}`, thumbDataUrl);
                }}
                onOpenFlags={() => {
                  setIsFlagsOpen(true);
                  setIsSessionsOpen(false);
                  setIsBookmarksOpen(false);
                }}
                onConsumeQueuedNext={handleConsumeQueuedNext}
                peekQueuedNext={peekQueuedNext}
                shouldStopAfter={shouldStopAfterCinema}
                renderCinemaBar={cinemaPlay?.hasEnded ? null : renderCinemaBar}
                onDrillDown={(v) => {
                  setTimeRange({
                    start: getStartOfDay(v.startTime),
                    end: getEndOfDay(v.startTime),
                  });
                  setFolderFilterContext(null);
                  setViewMode("player");
                }}
                onGoToFolderView={(v) => {
                  const fullPath = (
                    v.absolutePath ||
                    (v.file as any)?.__tauriPath ||
                    v.relativePath ||
                    v.file?.webkitRelativePath ||
                    (v.file as any)?.relativePath ||
                    ""
                  ).replace(/\\/g, "/");
                  const parentDir = fullPath.includes("/")
                    ? fullPath.split("/").slice(0, -1).join("/")
                    : "";
                  reportDiagnostic(
                    "INFO",
                    "UI",
                    `[GO-TO-FOLDER] Opening Folders View for "${v.name}" (folder="${parentDir || "(root)"}")`,
                    { videoId: v.id, parentDir, totalAlbumItems: allAlbumVideos.length },
                  );
                  setFolderFilterContext(parentDir);
                  setLastViewedVideoId(v.id);
                  setActivePlayingVideo(v);
                  setListFocusSeq((prev) => prev + 1);
                  setViewMode("list");
                }}
                onUpdateVideo={(updatedVid) => {
                  if (updatedVid.rotation !== undefined) {
                    setMediaRotation(updatedVid.name, updatedVid.rotation);
                    if (updatedVid.relativePath) {
                      setMediaRotation(updatedVid.relativePath, updatedVid.rotation);
                    }
                  }
                  setEditedVideos((prev) => {
                    const existing = prev.findIndex((v) => v.id === updatedVid.id);
                    if (existing >= 0) {
                      const updated = [...prev];
                      updated[existing] = updatedVid;
                      return updated;
                    }
                    return [...prev, updatedVid];
                  });
                  setVideos((prev) => {
                    const newVids = prev.map((v) => v.id === updatedVid.id ? updatedVid : v);
                    videosRef.current = newVids;
                    updateCachedMetadata(updatedVid.id, {
                      duration: updatedVid.duration,
                      startTime: updatedVid.startTime,
                      name: updatedVid.name,
                      size: updatedVid.size,
                      rotation: updatedVid.rotation,
                    });
                    return newVids;
                  });
                }}
                onChangeTimeRange={(start, end) => {
                  if (refuseWhileLocked()) return;
                  const newTimeRange = { start, end };
                  setTimeRange(newTimeRange);
                  timeRangeRef.current = newTimeRange;
                  setFolderFilterContext(null);
                  setViewMode("player");
                  
                  // Immediately cancel and start fresh, which bumps runId 
                  // and instantly aborts any hung background tasks.
                  refinerRef.current.isCancelled = true;
                  startBackgroundRefiner(videosRef.current);
                }}
                minScrubThumbnailSize={minScrubThumbnailSize}
                footageScrubRows={footageScrubRows}
                wheelScrubDelay={wheelScrubDelay}
                slowScrub1h={slowScrub1h}
                slowScrub4h={slowScrub4h}
                slowScrub12h={slowScrub12h}
                includePhotos={includePhotos}
                onTogglePhotos={togglePhotos}
                    includeVideos={includeVideos}
                    onToggleVideos={toggleVideos}
                    onSaveCombinedVideo={handleSaveCombinedVideo}
                    onOpenOnMap={handleOpenLocationOnMap}
                    {...mainGroupProps}
                  />
                </Profiler>
              </div>
            )}
            {(viewMode === "remix" || popups.remix) && (
              <div className={viewMode === "remix" ? "flex flex-col flex-1 h-full min-h-0 overflow-hidden font-group-ui font-group-hover-highlight" : "hidden"}>
                <UndockableView
                  popup={popups.remix ?? null}
                  onShow={() => void handleFocusPanel("remix")}
                  onRedock={() => void handleRedockPanel("remix", true)}
                >
                <Profiler id="RemixStudioView" onRender={onReactProfileRender}>
                  <RemixStudioView
                    albums={albums}
                    activeAlbum={activeAlbum}
                    activeAlbumVideos={allAlbumVideos}
                    albumVideosCache={albumVideosCacheRef.current}
                    onEnsureAlbumLoaded={handleEnsureAlbumLoadedForRemix}
                    onBackToPlayer={() => setViewMode("player")}
                  />
                </Profiler>
                </UndockableView>
              </div>
            )}
            {(viewMode === "map" || popups.map || popups["map-player"] || isMapPlayerLocked) && (
              <div
                className={`flex flex-col flex-1 h-full min-h-0 overflow-hidden font-group-ui font-group-hover-highlight ${
                  viewMode === "map"
                    ? ""
                    : // Keeps the undocked windows running; display:none would pause them.
                      "absolute inset-0 -z-10 opacity-0 pointer-events-none"
                }`}
              >
                <Profiler id="WorldMapView" onRender={onReactProfileRender}>
                  <WorldMapView
                    videos={activeAlbum ? allAlbumVideos : videos}
                    albums={albums}
                    albumVideosCache={albumVideosCacheRef.current}
                    calculatedGpsSettings={calculatedGpsSettings}
                    focusedVideoId={mapFocusState.videoId}
                    focusedVideo={mapFocusState.pickVideo}
                    focusedCoords={mapFocusState.coords}
                    focusedZoom={mapFocusState.zoom}
                    focusRequestId={mapFocusState.reqId}
                    pickGpsRequest={
                      mapFocusState.pickGps
                        ? {
                            seq: mapFocusState.reqId,
                            video: mapFocusState.pickVideo || null,
                            videoId: mapFocusState.videoId,
                            coords: mapFocusState.coords,
                          }
                        : null
                    }
                    focusedMapFilter={focusedMapFilter}
                    activeAlbumName={activeAlbum?.name || null}
                    isMapViewActive={viewMode === "map"}
                    authorizedDrives={effectiveAuthorizedDrives}
                    onAuthorizeDrive={handleAuthorizeDrive}
                    onUndockMap={() => void handleUndockPanel("map")}
                    onUndockMapPlayer={() => void handleUndockPanel("map-player")}
                    onRedockMap={() => void handleRedockPanel("map", true)}
                    onRedockMapPlayer={() => void handleRedockPanel("map-player", true)}
                    onShowMapPlayer={() => setViewMode("map")}
                    isMainPlayerVisible={Boolean(playerPopup) || viewMode === "player"}
                    onOpenMainPlayerWindow={() => void handleFocusPanel("player")}
                    onPlayGroupInMain={handlePlayGroupInMain}
                    mapPopup={popups.map ?? null}
                    mapPlayerPopup={popups["map-player"] ?? null}
                    mapPlayerHostProps={{
                      volume: globalVolume,
                      onVolumeChange: handleGlobalVolumeChange,
                      thumbnailScale,
                      setThumbnailScale,
                      currentFootageScale,
                      setCurrentFootageScale,
                      footageScrubScale,
                      setFootageScrubScale,
                      albumScrubScale,
                      setAlbumScrubScale,
                      hoverThumbnailScale,
                      hoverThumbnailOffset,
                      thumbnailLimit,
                      setThumbnailLimit,
                      transitionDelay,
                      autoplayDelay,
                      preloadBuffer,
                      minScrubThumbnailSize,
                      footageScrubRows,
                      wheelScrubDelay,
                      slowScrub1h,
                      slowScrub4h,
                      slowScrub12h,
                      pictureDuration,
                      forceContinuousPlay,
                      setForceContinuousPlay,
                      onUpdateVideo: (updatedVid) => {
                        if (updatedVid.rotation !== undefined) {
                          setMediaRotation(updatedVid.name, updatedVid.rotation);
                          if (updatedVid.relativePath) {
                            setMediaRotation(updatedVid.relativePath, updatedVid.rotation);
                          }
                        }
                        setEditedVideos((prev) => {
                          const existing = prev.findIndex((v) => v.id === updatedVid.id);
                          if (existing >= 0) {
                            const updated = [...prev];
                            updated[existing] = updatedVid;
                            return updated;
                          }
                          return [...prev, updatedVid];
                        });
                        setVideos((prev) => {
                          const newVids = prev.map((v) =>
                            v.id === updatedVid.id ? updatedVid : v,
                          );
                          videosRef.current = newVids;
                          updateCachedMetadata(updatedVid.id, {
                            duration: updatedVid.duration,
                            startTime: updatedVid.startTime,
                            name: updatedVid.name,
                            size: updatedVid.size,
                            rotation: updatedVid.rotation,
                          });
                          return newVids;
                        });
                      },
                      onToggleExclude: handleToggleExclude,
                      onRelinkVideo: handleRelinkVideo,
                      onOpenFlags: () => {
                        setIsFlagsOpen(true);
                        setIsSessionsOpen(false);
                        setIsBookmarksOpen(false);
                      },
                      includePhotos,
                      onTogglePhotos: togglePhotos,
                      includeVideos,
                      onToggleVideos: toggleVideos,
                      isSystemModalOpen: hasBlockingAppModal,
                      isMobileView,
                    }}
                    onOpenInAlbum={openVideoInAlbum}
                    onOpenInPlayer={(v) => {
                      if (refuseWhileLocked()) return;
                      lastOpenedMediaFromMapAtRef.current = Date.now();
                      const targetTime = v.startTime;
                      if (isTimelineFiltered) {
                        setIsTimelineFiltered(false);
                      }
                      setTimeRange((prevRange) => {
                        if (!prevRange || targetTime < prevRange.start || targetTime > prevRange.end) {
                          return {
                            start: getStartOfDay(targetTime),
                            end: getEndOfDay(targetTime),
                          };
                        }
                        return prevRange;
                      });
                      setGlobalFocusTime(targetTime);
                      setActivePlayingVideo(v);
                      setLastViewedVideoId(v.id);
                      setFolderFilterContext(null);
                      setJumpToTime({
                        timestamp: targetTime,
                        videoId: v.id,
                        autoPlay: true,
                        fromSearch: false,
                        reqId: Date.now() + Math.random(),
                      });
                      setViewMode("player");
                    }}
                    onSaveMapStitchAlbum={(requestedName, stitchedVids, mapFilter, gpsSeeds) => {
                      if (!stitchedVids || stitchedVids.length === 0) return null;
                      const trimmed = requestedName.trim();
                      if (!trimmed) return null;
                      const sorted = prepareMapAlbumVideos(stitchedVids);
                      if (sorted.length === 0) return null;
                      let totalVideos = 0;
                      let totalPhotos = 0;
                      let totalBytes = 0;
                      let totalDurationSec = 0;
                      let earliestTimestamp: number | undefined;
                      let latestTimestamp: number | undefined;
                      for (const v of sorted) {
                        if (isPhoto(v.file || v.name)) totalPhotos += 1;
                        else totalVideos += 1;
                        totalBytes += v.size || 0;
                        totalDurationSec += v.duration || 0;
                        if (v.startTime > 0) {
                          if (earliestTimestamp === undefined || v.startTime < earliestTimestamp) {
                            earliestTimestamp = v.startTime;
                          }
                          if (latestTimestamp === undefined || v.startTime > latestTimestamp) {
                            latestTimestamp = v.startTime;
                          }
                        }
                      }
                      const stats: AlbumScanStats = {
                        totalFiles: sorted.length,
                        totalVideos,
                        totalPhotos,
                        totalFolders: 0,
                        totalBytes,
                        totalDurationSec: Math.round(totalDurationSec),
                        earliestTimestamp,
                        latestTimestamp,
                        scanDurationMs: 0,
                        lastScannedTimestamp: Date.now(),
                      };
                      const newAlbum: Album = {
                        kind: "local",
                        id: `album_map_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                        name: trimmed,
                        directories: [],
                        includeSubfolders: false,
                        includePhotos: totalPhotos > 0,
                        includeVideos: totalVideos > 0 || totalPhotos === 0,
                        stitch: true,
                        isMapCollection: true,
                        mapFilter: {
                          ...mapFilter,
                          itemCount: sorted.length,
                        },
                        scanStats: stats,
                        createdAt: Date.now(),
                        lastModified: Date.now(),
                      };
                      albumVideosCacheRef.current[newAlbum.id] = sorted;
                      cacheAlbumLru(newAlbum.id, sorted);
                      const seedByKey = new Map<string, AlbumGpsSeedInput>();
                      if (gpsSeeds && gpsSeeds.length > 0) {
                        for (let sIdx = 0; sIdx < gpsSeeds.length; sIdx++) {
                          const s = gpsSeeds[sIdx];
                          if (!s.video) continue;
                          seedByKey.set(getGpsFileKey(s.video), s);
                          if (s.video.id) seedByKey.set(s.video.id, s);
                        }
                      }
                      const bulkSeeds: AlbumGpsSeedInput[] = sorted.map((v) => {
                        const matched = seedByKey.get(getGpsFileKey(v)) || seedByKey.get(v.id);
                        if (matched && matched.coords) {
                          return {
                            video: v,
                            coords: matched.coords,
                            isCalculated: Boolean(matched.isCalculated),
                            locationName: matched.locationName || v.locationName || null,
                          };
                        }
                        const knownReal = resolveRealGpsForVideoSync(v);
                        return {
                          video: v,
                          coords: knownReal,
                          isCalculated: false,
                          locationName: v.locationName || null,
                        };
                      });
                      seedAlbumGpsRecordsBulk(newAlbum.id, bulkSeeds, sorted.length);
                      setAlbums((prev) => [newAlbum, ...prev]);
                      void saveAlbumMediaCacheNow(newAlbum, sorted, stats);
                      showAppToast(
                        `Saved album "${trimmed}" with ${sorted.length.toLocaleString()} item${sorted.length === 1 ? "" : "s"}.`,
                        "info",
                      );
                      return newAlbum;
                    }}
                    onOpenFilteredAsAlbum={(filteredVids, mapFilter, gpsSeeds) => {
                      if (!filteredVids || filteredVids.length === 0 || refuseWhileLocked()) return;
                      lastOpenedMediaFromMapAtRef.current = Date.now();
                      // Generate next available "Map View Album #N" name (user can rename anytime)
                      const existingNames = new Set(
                        albumsLiveRef.current.map((a) => a.name.trim().toLowerCase()),
                      );
                      let idx = 1;
                      let albumName = `Map View Album #${idx}`;
                      while (existingNames.has(albumName.toLowerCase())) {
                        idx += 1;
                        albumName = `Map View Album #${idx}`;
                      }
                      const sorted = prepareMapAlbumVideos(filteredVids);
                      if (sorted.length === 0) return;
                      let totalVideos = 0;
                      let totalPhotos = 0;
                      let totalBytes = 0;
                      let totalDurationSec = 0;
                      let earliestTimestamp: number | undefined;
                      let latestTimestamp: number | undefined;
                      for (const v of sorted) {
                        if (isPhoto(v.file || v.name)) totalPhotos += 1;
                        else totalVideos += 1;
                        totalBytes += v.size || 0;
                        totalDurationSec += v.duration || 0;
                        if (v.startTime > 0) {
                          if (earliestTimestamp === undefined || v.startTime < earliestTimestamp) {
                            earliestTimestamp = v.startTime;
                          }
                          if (latestTimestamp === undefined || v.startTime > latestTimestamp) {
                            latestTimestamp = v.startTime;
                          }
                        }
                      }
                      const stats: AlbumScanStats = {
                        totalFiles: sorted.length,
                        totalVideos,
                        totalPhotos,
                        totalFolders: 0,
                        totalBytes,
                        totalDurationSec: Math.round(totalDurationSec),
                        earliestTimestamp,
                        latestTimestamp,
                        scanDurationMs: 0,
                        lastScannedTimestamp: Date.now(),
                      };
                      const newAlbum: Album = {
                        kind: "local",
                        id: `album_map_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                        name: albumName,
                        directories: [],
                        includeSubfolders: false,
                        includePhotos: totalPhotos > 0,
                        includeVideos: totalVideos > 0 || totalPhotos === 0,
                        stitch: true,
                        isMapCollection: true,
                        mapFilter: {
                          ...mapFilter,
                          itemCount: sorted.length,
                        },
                        scanStats: stats,
                        createdAt: Date.now(),
                        lastModified: Date.now(),
                      };
                      albumVideosCacheRef.current[newAlbum.id] = sorted;
                      cacheAlbumLru(newAlbum.id, sorted);
                      // Immediately seed known real/calculated GPS records so the new Map album displays GPS: N/N right away
                      const seedByKey = new Map<string, AlbumGpsSeedInput>();
                      if (gpsSeeds && gpsSeeds.length > 0) {
                        for (let sIdx = 0; sIdx < gpsSeeds.length; sIdx++) {
                          const s = gpsSeeds[sIdx];
                          if (!s.video) continue;
                          seedByKey.set(getGpsFileKey(s.video), s);
                          if (s.video.id) seedByKey.set(s.video.id, s);
                        }
                      }
                      const bulkSeeds: AlbumGpsSeedInput[] = sorted.map((v) => {
                        const matched = seedByKey.get(getGpsFileKey(v)) || seedByKey.get(v.id);
                        if (matched && matched.coords) {
                          return {
                            video: v,
                            coords: matched.coords,
                            isCalculated: Boolean(matched.isCalculated),
                            locationName: matched.locationName || v.locationName || null,
                          };
                        }
                        const knownReal = resolveRealGpsForVideoSync(v);
                        return {
                          video: v,
                          coords: knownReal,
                          isCalculated: false,
                          locationName: v.locationName || null,
                        };
                      });
                      seedAlbumGpsRecordsBulk(newAlbum.id, bulkSeeds, sorted.length);
                      setAlbums((prev) => [newAlbum, ...prev]);
                      void saveAlbumMediaCacheNow(newAlbum, sorted, stats);
                      showAppToast(
                        `Created "${albumName}" with ${sorted.length.toLocaleString()} filtered item${sorted.length === 1 ? "" : "s"}. You can rename it anytime.`,
                        "info",
                      );
                      void handleOpenAlbum(newAlbum, null, { autoPlay: false });
                    }}
                    onOpenCalculatedGpsSettings={() => {
                      try {
                        sessionStorage.setItem("stitch_dvr_settings_active_tab", "engine_options");
                      } catch {}
                      setViewMode("settings");
                    }}
                  />
                </Profiler>
              </div>
            )}
            {(viewMode === "settings" || popups.settings) && (
              <div className={viewMode === "settings" ? "flex flex-col flex-1 h-full min-h-0 overflow-hidden font-group-ui font-group-hover-highlight" : "hidden"}>
                <UndockableView
                  popup={popups.settings ?? null}
                  onShow={() => void handleFocusPanel("settings")}
                  onRedock={() => void handleRedockPanel("settings", true)}
                >
                <Profiler id="SettingsManager" onRender={onReactProfileRender}>
                  <SettingsManager
                albums={albums}
                setAlbums={setAlbums}
                isMobileView={isMobileView}
                setIsMobileView={setIsMobileView}
                activeAlbumName={activeAlbum?.name || "None"}
                activePlayingVideo={activePlayingVideo}
                autoCloseLoading={autoCloseLoading}
                setAutoCloseLoading={setAutoCloseLoading}
                onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
                diagnosticCounts={diagnosticCounts}
                thumbnailScale={thumbnailScale}
                setThumbnailScale={setThumbnailScale}
                currentFootageScale={currentFootageScale}
                setCurrentFootageScale={setCurrentFootageScale}
                footageScrubScale={footageScrubScale}
                setFootageScrubScale={setFootageScrubScale}
                albumScrubScale={albumScrubScale}
                setAlbumScrubScale={setAlbumScrubScale}
                hoverThumbnailScale={hoverThumbnailScale}
                setHoverThumbnailScale={setHoverThumbnailScale}
                hoverThumbnailOffset={hoverThumbnailOffset}
                setHoverThumbnailOffset={setHoverThumbnailOffset}
                thumbnailLimit={thumbnailLimit}
                setThumbnailLimit={setThumbnailLimit}
                minScrubThumbnailSize={minScrubThumbnailSize}
                setMinScrubThumbnailSize={setMinScrubThumbnailSize}
                footageScrubRows={footageScrubRows}
                setFootageScrubRows={setFootageScrubRows}
                wheelScrubDelay={wheelScrubDelay}
                setWheelScrubDelay={setWheelScrubDelay}
                slowScrub1h={slowScrub1h}
                setSlowScrub1h={setSlowScrub1h}
                slowScrub4h={slowScrub4h}
                setSlowScrub4h={setSlowScrub4h}
                slowScrub12h={slowScrub12h}
                setSlowScrub12h={setSlowScrub12h}
                preferredCodec={preferredCodec}
                setPreferredCodec={setPreferredCodec}
                audioDeviceId={audioDeviceId}
                setAudioDeviceId={setAudioDeviceId}
                hwAcceleration={hwAcceleration}
                setHwAcceleration={setHwAcceleration}
                autoplayDelay={autoplayDelay}
                setAutoplayDelay={setAutoplayDelay}
                transitionDelay={transitionDelay}
                setTransitionDelay={setTransitionDelay}
                preloadBuffer={preloadBuffer}
                setPreloadBuffer={setPreloadBuffer}
                pictureDuration={pictureDuration}
                setPictureDuration={setPictureDuration}
                includePhotos={includePhotos}
                setIncludePhotos={unlessLocked(setIncludePhotos)}
                includeVideos={includeVideos}
                setIncludeVideos={unlessLocked(setIncludeVideos)}
                corruptFiles={corruptFiles}
                editedVideos={editedVideos}
                onClearEditedVideos={() => setEditedVideos([])}
                onPlayCorruptFiles={(corruptVideos) => {
                  if (refuseWhileLocked()) return;
                  if (corruptVideos && corruptVideos.length > 0) {
                    const sorted = [...corruptVideos].sort((a, b) => a.startTime - b.startTime);
                    setVideos(sorted);
                    videosRef.current = sorted;
                    setTimeRange(null);
                    setViewMode("player");
                    setActiveAlbum(null);
                  }
                }}
                onResetEngine={() => {
                  refinerRef.current.isCancelled = true;
                  setTimeout(() => {
                    refinerRef.current.runId += 1;
                    startBackgroundRefiner(videosRef.current);
                  }, 100);
                }}
                authorizedDrives={effectiveAuthorizedDrives}
                albumsCount={albums.length}
                videosCount={videos.length}
                onClearCache={handleClearCacheInApp}
                onResetAllSettings={handleResetAllSettings}
              />
                </Profiler>
                </UndockableView>
              </div>
            )}
            {(viewMode === "cinema" || readyViews.versions.cinema > 0) && (
              <ReadyView
                isInUse={viewMode === "cinema"}
                isShown={viewMode === "cinema"}
                isPreparing={readyViews.preparing === "cinema"}
                version={readyViews.versions.cinema}
                className="flex flex-col flex-1 h-full min-h-0"
              >
                <CinemaView
                  album={activeAlbum || null}
                  videos={openAlbumVideos}
                  isActive={viewMode === "cinema"}
                  isPreparing={readyViews.preparing === "cinema"}
                  onPrepared={readyViews.onCinemaPrepared}
                  onPlay={(request) => {
                    setFromMainCinema(true);
                    handleCinemaPlay(request);
                  }}
                  photoSec={pictureDuration}
                  onFolderChanges={handleCinemaFolderChanges}
                  isAlbumLoading={isScanningDirs}
                  onRescan={handleCinemaRescan}
                  library={cinemaLibrary}
                  onExit={() => setViewMode("albums")}
                />
              </ReadyView>
            )}
            {(viewMode === "list" || popups.list) && (
              <div className={viewMode === "list" ? "flex flex-col flex-1 h-full min-h-0 font-group-ui font-group-hover-highlight" : "hidden"}>
                <UndockableView
                  popup={popups.list ?? null}
                  onShow={() => void handleFocusPanel("list")}
                  onRedock={() => void handleRedockPanel("list", true)}
                >
                <Profiler id="AlbumDirectoryBrowser" onRender={onReactProfileRender}>
                  <AlbumDirectoryBrowser
                    explorerMode
                    variant="player"
                    isActive={viewMode === "list" || Boolean(popups.list)}
                    isVisible={viewMode === "list" || Boolean(popups.list)}
                    album={activeAlbum || null}
                    authorizedDrives={effectiveAuthorizedDrives}
                    listFocusSeq={listFocusSeq}
                    volume={globalVolume}
                    onVolumeChange={handleGlobalVolumeChange}
                    videos={activeAlbum ? allAlbumVideos : videos}
                    activePlayingVideo={activePlayingVideo || null}
                    folderFilterContext={folderFilterContext}
                    lastViewedVideoId={lastViewedVideoId}
                    lastPlayedVideoName={lastPlayedVideoName}
                    includePhotos={includePhotos}
                    onTogglePhotos={unlessLocked(() => setIncludePhotos((prev) => !prev))}
                    minScrubThumbnailSize={minScrubThumbnailSize}
                    onChangeMinScrubThumbnailSize={setMinScrubThumbnailSize}
                    onToggleExclude={handleToggleExclude}
                    onBatchToggleExclude={(videoIds, exclude) => {
                      if (refuseWhileLocked()) return;
                      const idSet = new Set(videoIds);
                      setVideos((prev) => {
                        const newVids = prev.map((v) => idSet.has(v.id) ? { ...v, excluded: exclude } : v);
                        videosRef.current = newVids;
                        videoIds.forEach((id) => updateCachedMetadata(id, { excluded: exclude }));
                        return newVids;
                      });
                    }}
                    onUpdateVideo={(updatedVid) => {
                      if (updatedVid.rotation !== undefined) {
                        setMediaRotation(updatedVid.name, updatedVid.rotation);
                        if (updatedVid.relativePath) {
                          setMediaRotation(updatedVid.relativePath, updatedVid.rotation);
                        }
                      }
                      setVideos((prev) => {
                        const newVids = prev.map((v) => v.id === updatedVid.id ? updatedVid : v);
                        videosRef.current = newVids;
                        updateCachedMetadata(updatedVid.id, {
                          duration: updatedVid.duration,
                          startTime: updatedVid.startTime,
                          name: updatedVid.name,
                          size: updatedVid.size,
                          rotation: updatedVid.rotation,
                          timeOffsetHours: updatedVid.timeOffsetHours,
                          userCalibrated: true,
                        });
                        return newVids;
                      });
                    }}
                    onChangeDateTaken={openDateTakenWindow}
                    onBatchUpdateVideos={(updatedVids) => {
                      const map = new Map(updatedVids.map((v) => [v.id, v]));
                      setVideos((prev) => {
                        const newVids = prev.map((v) => map.get(v.id) || v);
                        videosRef.current = newVids;
                        updatedVids.forEach((v) => {
                          updateCachedMetadata(v.id, {
                            duration: v.duration,
                            startTime: v.startTime,
                            name: v.name,
                            size: v.size,
                            rotation: v.rotation,
                            timeOffsetHours: v.timeOffsetHours,
                            userCalibrated: true,
                          });
                        });
                        return newVids;
                      });
                    }}
                    cinema={{
                      onPlay: (request) => {
                        setFromMainCinema(false);
                        handleCinemaPlay(request);
                      },
                      photoSec: pictureDuration,
                      onFolderChanges: handleCinemaFolderChanges,
                      isAlbumLoading: isScanningDirs,
                      onRescan: handleCinemaRescan,
                      library: cinemaLibrary,
                      onExit: () => {
                        if (popupsRef.current.list) void handleRedockPanel("list");
                        else setViewMode("albums");
                      },
                    }}
                    onSelectMedia={(v, clickedOffsetSec = 0) => {
                      if (refuseWhileLocked()) return;
                      setCinemaPlay(null);
                      const offsetSec = clickedOffsetSec || resumeOffsetFor(v);
                      const targetTime = v.startTime + offsetSec * 1000;
                      if (isTimelineFiltered) {
                        setIsTimelineFiltered(false);
                      }
                      setTimeRange((prevRange) => rangeHolding(v, targetTime, prevRange));
                      setGlobalFocusTime(targetTime);
                      setActivePlayingVideo(v);
                      setLastViewedVideoId(v.id);
                      setFolderFilterContext(null);
                      setJumpToTime({
                        timestamp: targetTime,
                        videoId: v.id,
                        offsetSec,
                        autoPlay: true,
                        fromSearch: false,
                        reqId: Date.now() + Math.random(),
                      });
                      setViewMode("player");
                    }}
                  />
                </Profiler>
                </UndockableView>
              </div>
            )}
            {(viewMode === "thumbnails" || popups.thumbnails) && (
              <div className={viewMode === "thumbnails" ? "flex flex-col flex-1 h-full min-h-0 overflow-hidden font-group-ui font-group-hover-highlight" : "hidden"}>
                <UndockableView
                  popup={popups.thumbnails ?? null}
                  onShow={() => void handleFocusPanel("thumbnails")}
                  onRedock={() => void handleRedockPanel("thumbnails", true)}
                >
                <Profiler id="ThumbnailGridView" onRender={onReactProfileRender}>
                  <ThumbnailGridView
                isActive={viewMode === "thumbnails" || Boolean(popups.thumbnails)}
                videos={allAlbumMediaForThumbnails}
                timeRange={timeRange}
                isEntireTimelineView={isEntireAlbumRange}
                onClearTimeRange={() => {
                  if (allAlbumMediaForThumbnails.length === 0 || refuseWhileLocked()) return;
                  let minTime = Infinity;
                  let maxTime = -Infinity;
                  for (let i = 0; i < allAlbumMediaForThumbnails.length; i++) {
                    const item = allAlbumMediaForThumbnails[i];
                    if (item.startTime < minTime) minTime = item.startTime;
                    const itemEnd = item.startTime + (item.duration || 2) * 1000;
                    if (itemEnd > maxTime) maxTime = itemEnd;
                  }
                  if (!Number.isFinite(minTime) || !Number.isFinite(maxTime)) return;
                  const fullRange = {
                    start: getStartOfDay(minTime),
                    end: getEndOfDay(maxTime),
                  };
                  setTimeRange(fullRange);
                  timeRangeRef.current = fullRange;
                }}
                daypartFilter={daypartFilter}
                onDaypartFilterChange={handleDaypartFilterChange}
                searchQuery={searchQuery}
                onSearchQueryChange={handleSearchQueryChange}
                searchScope={searchScope}
                onSearchScopeChange={(nextScope) => {
                  setSearchScope(nextScope);
                  safeLocalStorage.setItem("stitch_dvr_search_inc_folders", String(nextScope.includeFolders));
                  safeLocalStorage.setItem("stitch_dvr_search_inc_files", String(nextScope.includeFiles));
                }}
                activePlayingVideo={activePlayingVideo}
                includePhotos={includePhotos}
                onTogglePhotos={togglePhotos}
                activeAlbumName={activeAlbum?.name}
                onToggleExclude={handleToggleExclude}
                onRevealInList={(v) => {
                  const fullPath = (
                    v.absolutePath ||
                    (v.file as any)?.__tauriPath ||
                    v.relativePath ||
                    v.file?.webkitRelativePath ||
                    (v.file as any)?.relativePath ||
                    ""
                  ).replace(/\\/g, "/");
                  const parentDir = fullPath.includes("/") ? fullPath.split("/").slice(0, -1).join("/") : "";
                  setFolderFilterContext(parentDir);
                  setLastViewedVideoId(v.id);
                  setActivePlayingVideo(v);
                  setListFocusSeq((prev) => prev + 1);
                  setViewMode("list");
                }}
                onPlayVideo={(v, clickedOffsetSec) => {
                  if (refuseWhileLocked()) return;
                  const offsetSec = clickedOffsetSec || resumeOffsetFor(v);
                  const targetTime = v.startTime + offsetSec * 1000;
                  if (isTimelineFiltered) {
                    setIsTimelineFiltered(false);
                  }
                  if (v.excluded) {
                    handleToggleExclude(v);
                  }
                  setTimeRange((prevRange) => rangeHolding(v, targetTime, prevRange));
                  setGlobalFocusTime(targetTime);
                  setActivePlayingVideo(v);
                  setLastViewedVideoId(v.id);
                  setLastPlayedVideoName(v.name);
                  setFolderFilterContext(null);
                  setJumpToTime({
                    timestamp: targetTime,
                    videoId: v.id,
                    videoName: v.name,
                    offsetSec,
                    autoPlay: true,
                    fromSearch: false,
                    reqId: Date.now() + Math.random(),
                  });
                  setViewMode("player");
                }}
              />
                </Profiler>
                </UndockableView>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* V22.4e: Pinned Permanent Panel (Docked side-by-side with main, forcing automatic resizing of center window) */}
      {!isMobileView && isRightPanelPinned && (isSessionsOpen || isFlagsOpen || isBookmarksOpen) && (
        <div className="h-full shrink-0 w-[420px] md:w-[480px] lg:w-[540px] xl:w-[600px] border-l border-zinc-800 bg-zinc-950 flex flex-col shadow-2xl relative z-20 animate-in slide-in-from-right duration-150">
          {isSessionsOpen && renderSessionManager(() => setIsSessionsOpen(false))}
          {isFlagsOpen && renderFlagManager(() => setIsFlagsOpen(false))}
          {isBookmarksOpen && renderBookmarkManager(() => setIsBookmarksOpen(false))}
        </div>
      )}

      {/* Timeline Construction Warning Modal (v22.4d) */}
      {showConstructionWarningModal && (
        <div className="stitch-force-cursor fixed inset-0 z-[220] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-150">
          <div className="bg-zinc-900 border border-amber-500/40 p-5 rounded-2xl max-w-sm w-full shadow-2xl flex flex-col gap-3.5 relative animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <span>Timeline Under Construction</span>
                  <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded-full font-mono font-bold">
                    {appDisplayVersion}
                  </span>
                </h3>
                <p className="text-xs text-zinc-300 leading-normal font-normal">
                  Timeline scanning is incomplete. Playback may be erratic until finished.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-zinc-800">
              <button
                type="button"
                onClick={handleCancelAlbumScan}
                className="px-3 py-1.5 bg-red-950/50 hover:bg-red-900/60 text-red-300 border border-red-800/60 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 active:scale-95"
                title="Cancel loading album and reset player"
              >
                <X className="w-3.5 h-3.5 text-red-400" />
                <span>Cancel Load</span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowConstructionWarningModal(false)}
                  className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  Keep Scanning
                </button>
                <button
                  type="button"
                  onClick={handleConfirmBackgroundConstruction}
                  className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs rounded-lg transition-all shadow-lg shadow-amber-500/20 cursor-pointer flex items-center gap-1 active:scale-95"
                >
                  <span>Proceed to Player</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unloading Album Modal Overlay */}
      <AnimatePresence>
        {unloadingAlbumInfo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.92, y: 15, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: -10, opacity: 0 }}
              transition={{ type: "spring", duration: 0.35, bounce: 0 }}
              className="w-full max-w-md bg-zinc-900/95 border border-zinc-700/80 rounded-2xl p-6 shadow-2xl flex flex-col items-center text-center gap-4"
            >
              <div className="relative">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.15)]">
                  <RefreshCw className="w-7 h-7 animate-spin text-amber-400" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-white tracking-tight">
                  Unloading Album
                </h3>
                <p className="text-sm text-zinc-300 font-medium">
                  Closing <span className="text-amber-300 font-semibold">"{unloadingAlbumInfo.currentAlbumName}"</span>
                </p>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed pt-1">
                  {unloadingAlbumInfo.nextAlbumName ? (
                    <>
                      Releasing active media resources, halting background indexing engines, and preparing to load <span className="text-blue-400 font-medium">"{unloadingAlbumInfo.nextAlbumName}"</span>...
                    </>
                  ) : (
                    <>
                      Releasing active media resources, halting background workers, and resetting player timeline to idle state...
                    </>
                  )}
                </p>
              </div>

              <div className="w-full bg-zinc-800/80 rounded-full h-1.5 overflow-hidden mt-1">
                <div className="bg-amber-400 h-full w-full animate-pulse rounded-full" />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Initial Construction Overlay */}
      <AnimatePresence>
        {showInitialConstruction && !hasClosedInitialConstruction && (
          <motion.div
            drag
            dragMomentum={false}
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="fixed bottom-6 right-6 z-50 p-6 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.8)] flex flex-col gap-5 w-[420px] cursor-grab active:cursor-grabbing"
          >
            {initialConstructionDone ? (
              <div className="flex flex-col items-center justify-center py-6 gap-4">
                <div className="w-12 h-12 bg-emerald-500/20 rounded-full flex items-center justify-center">
                  <Check className="w-6 h-6 text-emerald-400" />
                </div>
                <h3 className="text-xl font-medium text-emerald-400">
                  Construction Complete!
                </h3>
                <p className="text-sm text-zinc-400">Timelines are ready.</p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-4 pointer-events-none">
                  <h3 className="text-lg font-medium text-white flex items-center gap-3">
                    <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
                    Initial Construction
                  </h3>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setHasClosedInitialConstruction(true);
                    }}
                    className="p-1.5 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors pointer-events-auto"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-zinc-400 pointer-events-none">
                  Building timelines and scrub bars. Capturing durations and
                  building album views.
                </p>

                <div className="space-y-2 pointer-events-none">
                  <div className="flex justify-between text-xs text-zinc-400 mb-1">
                    <span>
                      Scrub bar generation: {initialConstructionStats.completed}{" "}
                      of {initialConstructionStats.total}
                    </span>
                    <span>
                      {initialConstructionStats.total > 0
                        ? Math.round(
                            (initialConstructionStats.completed /
                              initialConstructionStats.total) *
                              100,
                          )
                        : 0}
                      %
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-500 transition-all duration-300"
                      style={{
                        width: `${initialConstructionStats.total > 0 ? Math.round((initialConstructionStats.completed / initialConstructionStats.total) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="bg-black/40 rounded-lg p-3 text-xs font-mono text-zinc-300 space-y-1.5 border border-zinc-800/50 pointer-events-none">
                  <p
                    className="truncate"
                    title={initialConstructionStats.currentFile}
                  >
                    <span className="text-zinc-500">Current:</span>{" "}
                    <span className="text-indigo-400">
                      {initialConstructionStats.currentFile || "Scanning..."}
                    </span>
                  </p>
                  <p>
                    <span className="text-zinc-500">Status:</span>{" "}
                    <span className="text-emerald-400">
                      Extracting Durations & Metadata
                    </span>
                  </p>
                  {initialConstructionStats.timeRemaining && (
                    <p>
                      <span className="text-zinc-500">Time Left:</span>{" "}
                      <span className="text-amber-400">
                        {initialConstructionStats.timeRemaining}
                      </span>
                    </p>
                  )}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drive Re-Authorization Required Modal */}
      {driveAuthError && (
        <div className="stitch-force-cursor fixed inset-0 z-[110] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-zinc-900 border border-red-700/80 p-6 rounded-2xl max-w-2xl w-full shadow-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-950/80 border border-red-700/60 flex items-center justify-center text-red-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-red-400 flex items-center gap-2 flex-wrap">
                    <span>Drive Re-Authorization Required</span>
                    <span className="text-[10px] font-mono bg-red-950/90 border border-red-700/60 text-red-300 px-2 py-0.5 rounded">
                      {driveAuthError.code}
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Album: <span className="text-zinc-200 font-semibold">{driveAuthError.albumName}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDriveAuthError(null)}
                className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-zinc-200 leading-relaxed">
              {driveAuthError.message}
            </p>

            {driveAuthError.missingDrives.length > 0 && (
              <div className="bg-zinc-950/80 border border-amber-500/40 rounded-xl p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-amber-300 flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-amber-400" />
                  <span>
                    Quick Re-Authorize Required Drive{driveAuthError.missingDrives.length > 1 ? "s" : ""}:
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {driveAuthError.missingDrives.map((letter) => (
                    <button
                      key={letter}
                      type="button"
                      onClick={() => handleAuthorizeDrive(letter, driveAuthError.album)}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-zinc-950 font-bold text-xs shadow-lg shadow-amber-950/50 transition-all cursor-pointer active:scale-95"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      <span>Re-Authorize Drive {letter}:</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Full Drive Authorization Bar matching Albums Page */}
            <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-zinc-200">
                  Authorize Drives &amp; Session Permissions
                </span>
                <span className="text-[11px] text-zinc-400">
                  Browser permissions reset after closing the browser. Re-authorize any drive below:
                </span>
              </div>
              <DriveAuthBar
                authorizedDrives={authorizedDrives}
                expiredDrives={expiredDrives}
                albums={albums}
                requiredDrives={driveAuthError.missingDrives}
                highlight={true}
                onAuthorizeDrive={(letter) =>
                  handleAuthorizeDrive(letter, driveAuthError.album)
                }
              />
              {driveAuthError.album && driveAuthError.album.directories.length > 0 && (
                <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] text-zinc-400">
                    Need to link a specific folder directly instead of a drive letter?
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const targetAlbum = driveAuthError.album;
                      if (!targetAlbum || targetAlbum.directories.length === 0) return;
                      await handleScanOrLinkFolder(targetAlbum.directories[0]);
                      setDriveAuthError(null);
                      handleOpenAlbum(targetAlbum);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white border border-zinc-700 text-xs font-semibold cursor-pointer active:scale-95 inline-flex items-center gap-1.5"
                  >
                    <HardDrive className="w-3.5 h-3.5 text-blue-400" />
                    <span>Link Folder Manually</span>
                  </button>
                </div>
              )}
            </div>

            {driveAuthError.problemDirs.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Inaccessible Folders ({driveAuthError.problemDirs.length})
                </div>
                <div className="max-h-36 overflow-y-auto bg-black/50 p-3 rounded-lg border border-red-900/50">
                  <ul className="text-xs font-mono text-red-300 space-y-1">
                    {driveAuthError.problemDirs.map((pf, idx) => (
                      <li key={idx} className="break-all">
                        • {pf}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              {driveAuthError.album && (
                <button
                  type="button"
                  onClick={() => {
                    const targetAlbum = driveAuthError.album;
                    setDriveAuthError(null);
                    if (targetAlbum) {
                      handleOpenAlbum(targetAlbum);
                    }
                  }}
                  className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer active:scale-95"
                >
                  Retry Open Album
                </button>
              )}
              <button
                type="button"
                onClick={() => setDriveAuthError(null)}
                className="bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Problem Folders Error Modal */}
      {problemFolders.length > 0 && !isScanningDirs && !driveAuthError && (
        <div className="stitch-force-cursor fixed inset-0 z-[105] flex items-center justify-center bg-black/80 p-4">
          <div className="bg-zinc-900 border border-red-900 p-6 rounded-xl max-w-lg w-full shadow-2xl flex flex-col gap-4">
            <h3 className="text-xl font-medium text-red-500 flex items-center gap-3">
              <X className="w-6 h-6" />
              Access Denied
            </h3>
            <p className="text-sm text-zinc-300">
              Access was denied to the following folders. Please check the paths
              for typos or ensure the drive letter root is authorized.
            </p>
            <div className="max-h-60 overflow-y-auto bg-black/50 p-3 rounded-lg border border-red-900/50">
              <ul className="text-sm font-mono text-red-400 space-y-1">
                {problemFolders.map((pf, idx) => (
                  <li key={idx} className="break-all">
                    • {pf}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setProblemFolders([])}
                className="bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg text-sm transition-colors cursor-pointer"
              >
                Acknowledge
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Timeout Prompts Modal */}
      {timeoutPrompts.length > 0 && (
        <div className="stitch-force-cursor fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
          <div className="bg-zinc-900 border border-amber-900 p-6 rounded-xl max-w-2xl w-full shadow-2xl flex flex-col gap-4 max-h-[90vh]">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-medium text-amber-500 flex items-center gap-3">
                <AlertTriangle className="w-6 h-6" />
                The following files are taking too long to process
              </h3>
              <span className="text-sm font-mono text-amber-500/70 bg-amber-500/10 px-2 py-1 rounded">
                Auto-waiting in {timeoutCountdown}s...
              </span>
            </div>
            
            <div className="flex gap-4 flex-wrap bg-zinc-950 p-4 rounded-lg border border-zinc-800">
              <div className="flex items-center gap-2">
                <span className="text-sm text-zinc-400">Snooze alerts for:</span>
                <button
                  onClick={() => {
                    snoozeTimeoutUntilRef.current = Date.now() + 5 * 60 * 1000;
                    timeoutPrompts.forEach(p => p.onContinue());
                  }}
                  className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-3 py-1.5 rounded-lg text-sm"
                >
                  5 Minutes
                </button>
              </div>
              
              <div className="flex items-center gap-2">
                <span className="text-sm text-zinc-400">Global Actions:</span>
                <button
                  onClick={() => timeoutPrompts.forEach(p => p.onContinue())}
                  className="bg-amber-900/40 hover:bg-amber-900/60 text-amber-400 px-3 py-1.5 rounded-lg text-sm border border-amber-900/40"
                >
                  Wait For All
                </button>
                <button
                  onClick={() => timeoutPrompts.forEach(p => p.onCancel())}
                  className="bg-red-900/40 hover:bg-red-900/60 text-red-400 px-3 py-1.5 rounded-lg text-sm border border-red-900/40"
                >
                  Cancel For All
                </button>
              </div>
            </div>

            <div className="overflow-y-auto space-y-3 pr-2">
              {timeoutPrompts.map((prompt) => (
                <div key={prompt.id} className="bg-zinc-950/50 border border-zinc-800 p-4 rounded-lg flex flex-col gap-3">
                  <div className="flex justify-between items-start gap-4">
                    <div>
                      <p className="text-sm font-medium text-zinc-200 break-all">{prompt.video.name}</p>
                      <p className="text-xs text-zinc-400 mt-1 font-mono">
                        {(prompt.video.size / 1024 / 1024).toFixed(2)} MB • {prompt.video.duration}s
                      </p>
                      <p className="text-xs text-zinc-500 mt-1 break-all">
                        Folder: {prompt.video.absolutePath || prompt.video.file.webkitRelativePath || "Unknown"}
                      </p>
                      <p className="text-xs text-amber-400/80 mt-2 font-mono">
                        Task: {prompt.taskName} (Timeout: {customTimeoutsRef.current[prompt.taskName] || prompt.baseMs}ms)
                      </p>
                      {prompt.errorDetail && (
                        <div className="mt-2.5 p-2.5 bg-red-950/40 border border-red-800/60 rounded-lg text-xs font-mono text-red-200 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <div className="flex flex-col gap-0.5">
                            <span className="font-semibold text-red-300">Diagnostic / Status:</span>
                            <span className="text-[11px] leading-relaxed text-red-200/90 break-all">{prompt.errorDetail}</span>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 shrink-0">
                      <button
                        onClick={prompt.onContinue}
                        className="bg-zinc-800 hover:bg-zinc-700 text-white px-3 py-1.5 rounded-lg text-xs font-medium w-full text-center"
                      >
                        Wait Longer
                      </button>
                      <button
                        onClick={prompt.onCancel}
                        className="bg-red-900/40 hover:bg-red-900/60 text-red-400 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-900/40 w-full text-center"
                      >
                        Exclude File
                      </button>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2 mt-2 pt-2 border-t border-zinc-800/50">
                    <span className="text-xs text-zinc-500">Update timeout for this task (ms):</span>
                    <input 
                      type="number"
                      className="bg-zinc-900 border border-zinc-700 text-white text-xs rounded px-2 py-1 w-24"
                      placeholder={(customTimeoutsRef.current[prompt.taskName] || prompt.baseMs).toString()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const val = parseInt(e.currentTarget.value);
                          if (!isNaN(val) && val > 0) {
                            customTimeoutsRef.current[prompt.taskName] = val;
                            prompt.onContinue();
                          }
                        }
                      }}
                    />
                    <span className="text-[10px] text-zinc-500">(Press Enter to save and wait)</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Video Playback Time Calibration Modal (v22.4d) */}
      {timeCalibrationQueue.length > 0 && (() => {
        const currentCalibVideo = timeCalibrationQueue[0];
        const defaultDatetime = (() => {
          const baseDate = currentCalibVideo.startTime > 0 ? new Date(currentCalibVideo.startTime) : new Date();
          const pad = (n: number) => String(n).padStart(2, "0");
          const y = baseDate.getFullYear();
          const m = pad(baseDate.getMonth() + 1);
          const d = pad(baseDate.getDate());
          const hh = pad(baseDate.getHours());
          const mm = pad(baseDate.getMinutes());
          const ss = pad(baseDate.getSeconds());
          return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
        })();

        const handleExcludeCurrent = () => {
          setVideos((prev) => {
            const next = prev.filter((v) => v.id !== currentCalibVideo.id);
            videosRef.current = next;
            return next;
          });
          logTerminal(`[CALIBRATION] Excluded "${currentCalibVideo.name}" from library.`);
          setTimeCalibrationQueue((prev) => prev.slice(1));
          setCalibrationCustomDate("");
          setCalibrationCustomTime("");
        };

        const handleExcludeAll = () => {
          const excludeIds = new Set(timeCalibrationQueue.map((v) => v.id));
          setVideos((prev) => {
            const next = prev.filter((v) => !excludeIds.has(v.id));
            videosRef.current = next;
            return next;
          });
          logTerminal(`[CALIBRATION] Excluded ${excludeIds.size} uncalibrated files from library.`);
          setTimeCalibrationQueue([]);
          setCalibrationCustomDate("");
          setCalibrationCustomTime("");
        };

        const handleSaveCalibration = (chosenDatetimeStr: string) => {
          const chosenMs = new Date(chosenDatetimeStr).getTime();
          if (isNaN(chosenMs) || chosenMs <= 0) {
            safeAlert("Please select or enter a valid date and time.");
            return;
          }
          const updatedVid: VideoFile = {
            ...currentCalibVideo,
            startTime: chosenMs,
            needsTimeCalibration: false,
            refined: true,
          };
          updateCachedMetadata(updatedVid.id, {
            startTime: chosenMs,
            duration: updatedVid.duration,
            name: updatedVid.name,
            size: updatedVid.size,
            refined: true,
            userCalibrated: true,
          });
          setVideos((prev) => {
            const next = prev.map((v) => (v.id === updatedVid.id ? updatedVid : v)).sort((a, b) => a.startTime - b.startTime);
            videosRef.current = next;
            return next;
          });
          logTerminal(`[CALIBRATION] Calibrated start time for "${updatedVid.name}" to ${new Date(chosenMs).toLocaleString()}`);
          setTimeCalibrationQueue((prev) => prev.slice(1));
          setCalibrationCustomDate("");
          setCalibrationCustomTime("");
        };

        return (
          <div className="stitch-force-cursor fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 animate-fadeIn">
            <div className="bg-zinc-900 border border-amber-600/50 p-6 rounded-2xl max-w-xl w-full shadow-2xl flex flex-col gap-4 text-left font-sans">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white flex items-center gap-2">
                      Video Playback Time Calibration
                      <span className="text-xs bg-amber-500/20 text-amber-300 font-mono px-2 py-0.5 rounded border border-amber-500/30">
                        {appDisplayVersion}
                      </span>
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      No creation metadata or valid last-modified timestamp found in file headers.
                    </p>
                  </div>
                </div>
                {timeCalibrationQueue.length > 1 && (
                  <span className="text-xs font-mono bg-zinc-800 text-zinc-300 px-2 py-1 rounded-md">
                    1 of {timeCalibrationQueue.length}
                  </span>
                )}
              </div>

              <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 flex flex-col gap-2">
                <div className="text-xs font-mono text-amber-300/90 break-all font-semibold">
                  {currentCalibVideo.name}
                </div>
                <div className="text-[11px] font-mono text-zinc-400 truncate" title={currentCalibVideo.absolutePath || currentCalibVideo.relativePath}>
                  Path: {currentCalibVideo.absolutePath || currentCalibVideo.relativePath || "Root"}
                </div>
                <div className="text-[11px] font-mono text-zinc-500 flex items-center gap-3 mt-1">
                  <span>Size: {formatBytes(currentCalibVideo.size)}</span>
                  <span>Duration: {currentCalibVideo.duration > 0 ? `${currentCalibVideo.duration.toFixed(1)}s` : "Unknown"}</span>
                </div>
              </div>

              <div className="text-xs text-zinc-300 leading-relaxed">
                Stitch DVR needs an accurate start date and time to index this video on your timeline (critical for dawn/dusk filters, gapless sequencing, and multi-camera playback). What would you like to do?
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const inputVal = (form.elements.namedItem("calibDatetime") as HTMLInputElement)?.value;
                  if (inputVal) {
                    handleSaveCalibration(inputVal);
                  }
                }}
                className="space-y-4"
              >
                <div className="flex flex-col gap-1.5 bg-zinc-950/80 p-3.5 rounded-xl border border-zinc-800">
                  <label htmlFor="calibDatetime" className="text-xs font-medium text-zinc-300 flex items-center justify-between">
                    <span>Enter Date & Start Time:</span>
                    <span className="text-[10px] text-zinc-500 font-mono">YYYY-MM-DD HH:MM:SS</span>
                  </label>
                  <input
                    id="calibDatetime"
                    name="calibDatetime"
                    type="datetime-local"
                    step="1"
                    defaultValue={defaultDatetime}
                    className="w-full bg-zinc-900 border border-zinc-700 focus:border-amber-500 rounded-lg px-3 py-2 text-white font-mono text-sm outline-none transition-colors"
                    required
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExcludeCurrent}
                      className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors border border-zinc-700"
                    >
                      Exclude from Library
                    </button>
                    {timeCalibrationQueue.length > 1 && (
                      <button
                        type="button"
                        onClick={handleExcludeAll}
                        className="px-3 py-2 bg-red-950/40 hover:bg-red-900/60 text-red-300 hover:text-white rounded-xl text-xs font-medium cursor-pointer transition-colors border border-red-900/40"
                      >
                        Exclude All ({timeCalibrationQueue.length})
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-black font-semibold rounded-xl text-xs cursor-pointer shadow-lg shadow-amber-500/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
                  >
                    Save & Calibrate
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
      {sourceFoldersContextMenu && (
        <div 
          data-font-group="toast_notifications"
          className="source-folders-context-menu fixed z-[150] w-64 bg-zinc-950/95 border border-zinc-800 rounded-xl shadow-2xl p-1.5 animate-fade-in font-sans text-xs select-none text-zinc-300 font-group-hover-highlight"
          style={{
            left: `${Math.min(window.innerWidth - 260, Math.max(10, sourceFoldersContextMenu.x))}px`,
            top: `${Math.min(window.innerHeight - 80, Math.max(10, sourceFoldersContextMenu.y))}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2.5 py-1.5 border-b border-zinc-900 mb-1">
            <span
              className="block text-[10px] uppercase font-bold text-zinc-550 tracking-wider font-mono truncate"
              title={sourceFoldersContextMenu.dir}
            >
              {sourceFoldersContextMenu.dir}
            </span>
          </div>
          <button
            onClick={() => {
              setFolderFilterContext(sourceFoldersContextMenu.dir);
              setListFocusSeq((prev) => prev + 1);
              setViewMode("list");
              setSourceFoldersContextMenu(null);
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left text-blue-400 hover:text-blue-300"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span>View Folder in Folders View</span>
          </button>
          <button
            onClick={() => {
              const baseName = sourceFoldersContextMenu.dir.split(/[/\\]/).filter(Boolean).pop() || sourceFoldersContextMenu.dir;
              let nameToUse = baseName;
              let attempt = 1;
              while (albums.some(a => a.name.toLowerCase() === nameToUse.toLowerCase())) {
                attempt++;
                nameToUse = `${baseName} (${attempt})`;
              }

              let confirmMsg = `Create Album named "${nameToUse}"?`;
              if (nameToUse !== baseName) {
                confirmMsg = `Name already exists, create new album with name: "${nameToUse}"?`;
              }
              
              if (!safeConfirm(confirmMsg)) {
                setSourceFoldersContextMenu(null);
                return;
              }

              const newAlbum = {
                id: `album_${Date.now()}_btn_${Math.random().toString(36).substring(2, 9)}`,
                name: nameToUse,
                directories: [sourceFoldersContextMenu.dir],
                includeSubfolders: true,
              };
              setAlbums((prev) => [newAlbum, ...prev]);
              handleOpenAlbum(newAlbum);
              setSourceFoldersContextMenu(null);
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left text-indigo-400 hover:text-indigo-300"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Create Album & Load Folder</span>
          </button>
        </div>
      )}

      {(!isRightPanelPinned || isMobileView) && isSessionsOpen && (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[480px] md:w-[540px] lg:w-[600px] shadow-2xl bg-zinc-950 border-l border-zinc-800 animate-fade-in flex flex-col">
          {renderSessionManager(() => setIsSessionsOpen(false))}
        </div>
      )}

      {/* Flag Manager Drawer (Floating Unpinned Mode) */}
      {(!isRightPanelPinned || isMobileView) && isFlagsOpen && (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[500px] md:w-[580px] lg:w-[650px] shadow-2xl bg-zinc-950 border-l border-zinc-800 animate-fade-in flex flex-col">
          {renderFlagManager(() => setIsFlagsOpen(false))}
        </div>
      )}

      {/* Bookmarks Manager Drawer (Floating Unpinned Mode) */}
      {(!isRightPanelPinned || isMobileView) && isBookmarksOpen && (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[480px] md:w-[540px] lg:w-[600px] shadow-2xl bg-zinc-950 border-l border-zinc-800 animate-fade-in flex flex-col">
          {renderBookmarkManager(() => setIsBookmarksOpen(false))}
        </div>
      )}

      {isDiagnosticsOpen && (
        <DiagnosticsModal
          isOpen={isDiagnosticsOpen}
          onClose={() => setIsDiagnosticsOpen(false)}
          appContext={{
            version: appDisplayVersion,
            viewMode,
            activeAlbum: activeAlbum?.name,
            totalVideos: unfilteredActiveVideos.length,
            allAlbumVideosCount: allAlbumVideos.length,
            albumVideosCacheCount: Object.keys(albumVideosCacheRef.current || {}).length,
            albumVideosCacheTotalItems: (Object.values(albumVideosCacheRef.current || {}) as VideoFile[][]).reduce(
              (sum, list) => sum + (list?.length || 0),
              0
            ),
            corruptFilesCount: corruptFiles.length,
            editedVideosCount: editedVideos.length,
            isScanningDirs,
            backgroundRunning: backgroundProgress.isRunning,
            backgroundMessage: backgroundProgress.message,
            timeRange,
            currentTimestamp: getGlobalFocusTime(),
            activeVideoId: activePlayingVideo?.id,
            searchQuery,
            isTimelineFiltered,
          }}
        />
      )}

      {/* Unified Album Loading & Scanning Screen */}
      <ScanGeekMetricsModal
        isOpen={isGeekMetricsOpen}
        onClose={() => {
          setIsGeekMetricsOpen(false);
          setIsScanningDirs(false);
          setIsScanningDirsMinimized(false);
          setSuppressScanAutoClose(false);
        }}
        onMinimizeScan={handleAttemptMinimizeScan}
        onCancelScan={scanProgressPercent < 100 ? handleCancelAlbumScan : undefined}
        autoCloseLoading={autoCloseLoading}
        onToggleAutoClose={setAutoCloseLoading}
        scannedFolders={scannedFoldersCount}
        totalFolders={totalFoldersCount}
        scannedFiles={scannedFilesCount}
        scannedVideos={scannedVideosCount}
        scannedPhotos={scannedPhotosCount}
        scannedBytes={scannedBytesCount}
        scanStartTime={scanStartTime}
        currentScanDir={currentScanDir}
        currentFile={currentFileScanned}
        progressPercent={scanProgressPercent}
        estimateText={scanCompletionEstimate}
        timeSeriesData={scanTimeSeriesData}
        albumName={activeAlbum?.name}
        scannedMedia={isScanningDirs || liveScannedMedia.length > 0 ? liveScannedMedia : videos}
      />

      <TimelineBuildingOverlay
        state={timelineBuildState}
        versionLabel={appDisplayVersion}
      />

      {!splashVisible && (
        <UpdatePromptModal
          update={availableUpdate}
          onClose={() => setAvailableUpdate(null)}
        />
      )}

      <RifeExportModal
        isOpen={Boolean(contextRifeVideo)}
        onClose={() => setContextRifeVideo(null)}
        initialVideo={contextRifeVideo}
        availableVideos={unfilteredActiveVideos.length > 0 ? unfilteredActiveVideos : videos}
      />

      <LiquidFlowAdvisorToast />
      <LiquidFlowExportQueueModal />
      {clipboardYouTubeToast && (
        <div className="fixed bottom-16 right-4 z-[95] max-w-sm bg-zinc-950/95 border border-red-700/70 rounded-xl shadow-2xl p-3 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
          <div className="flex items-start gap-2.5">
            <img
              src={canonicalYouTubeThumbnailUrl(clipboardYouTubeToast.videoId)}
              alt="YouTube thumbnail"
              className="w-16 h-10 object-cover rounded border border-zinc-800 shrink-0"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-red-300">
                <Youtube className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <span>YouTube link detected</span>
              </div>
              <p className="text-[11px] font-mono text-zinc-400 truncate mt-0.5">
                {clipboardYouTubeToast.url}
              </p>
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const vid = convertYouTubeItemToVideoFile(
                      {
                        videoId: clipboardYouTubeToast.videoId,
                        url: clipboardYouTubeToast.url,
                        title: `YouTube (${clipboardYouTubeToast.videoId})`,
                        channelName: "YouTube",
                        durationSec: 60,
                        thumbnailUrl: canonicalYouTubeThumbnailUrl(clipboardYouTubeToast.videoId),
                        addedAt: Date.now(),
                        sourceIds: ["manual"],
                      },
                      Date.now(),
                    );
                    dismissedClipboardVideoIdsRef.current.add(clipboardYouTubeToast.videoId);
                    setClipboardYouTubeToast(null);
                    void handlePlayYouTubeNow(vid);
                  }}
                  className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-bold cursor-pointer"
                >
                  Play
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetYt =
                      (activeAlbum && isYouTubeAlbum(activeAlbum) ? activeAlbum : null) ||
                      albums.find((a): a is YouTubeAlbum => isYouTubeAlbum(a));
                    const newItem = {
                      videoId: clipboardYouTubeToast.videoId,
                      url: clipboardYouTubeToast.url,
                      title: `YouTube (${clipboardYouTubeToast.videoId})`,
                      channelName: "YouTube",
                      durationSec: 60,
                      thumbnailUrl: canonicalYouTubeThumbnailUrl(clipboardYouTubeToast.videoId),
                      addedAt: Date.now(),
                      sourceIds: ["manual"],
                    };
                    if (targetYt) {
                      const res = addManualVideosToYouTubeAlbum(targetYt, [newItem]);
                      setAlbums((prev) => prev.map((a) => (a.id === res.album.id ? res.album : a)));
                      if (activeAlbum?.id === res.album.id) {
                        setActiveAlbum(res.album);
                      }
                      showAppToast(`Added to YouTube album "${targetYt.name}"`, "success");
                    } else {
                      const created: YouTubeAlbum = {
                        id: `album_yt_${Date.now()}`,
                        kind: "youtube",
                        name: "Saved YouTube Videos",
                        directories: [],
                        includeSubfolders: false,
                        includePhotos: false,
                        includeVideos: true,
                        linkedSources: [],
                        videos: [newItem],
                        hideShorts: false,
                        watchFilter: "all",
                        lastModified: Date.now(),
                      };
                      setAlbums((prev) => [...prev, created]);
                      showAppToast(`Created YouTube album "${created.name}"`, "success");
                    }
                    dismissedClipboardVideoIdsRef.current.add(clipboardYouTubeToast.videoId);
                    setClipboardYouTubeToast(null);
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-semibold border border-zinc-700 cursor-pointer"
                >
                  Add to Album
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissedClipboardVideoIdsRef.current.add(clipboardYouTubeToast.videoId);
                    setClipboardYouTubeToast(null);
                  }}
                  className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-400 text-[10px] cursor-pointer ml-auto"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <GlobalToast />
      <BrokenFileCard />
      <StartupSplashOverlay
        visible={splashVisible}
        fadingOut={splashFadingOut}
        stages={bootStages}
        progressPercent={bootProgressPct}
        versionLabel={appDisplayVersion}
        isSafeMode={safeModeKeyTriggered && bootMode === "safe"}
        rightSlot={
          availableUpdate ? (
            <UpdatePromptModal
              update={availableUpdate}
              inlineBesideSplash
              onClose={() => {
                setAvailableUpdate(null);
                if (dismissSplashRef.current) {
                  dismissSplashRef.current();
                } else {
                  setSplashFadingOut(true);
                  window.setTimeout(() => {
                    setSplashVisible(false);
                    setSplashFadingOut(false);
                  }, 320);
                }
              }}
            />
          ) : undefined
        }
        onSkip={() => {
          splashSkippedManuallyRef.current = true;
          if (dismissSplashRef.current) {
            dismissSplashRef.current();
          } else {
            setSplashFadingOut(true);
            window.setTimeout(() => {
              setSplashVisible(false);
              setSplashFadingOut(false);
            }, 220);
          }
        }}
      />
      <SafeModePromptModal
        visible={bootMode === "prompt"}
        crashCount={bootInspection.crashCount}
        lastReason={bootInspection.lastReason}
        onChooseSafeMode={() => {
          markBootHealthy();
          setBootMapDisabled(true);
          setSplashVisible(false);
          setViewMode("albums");
          setBootMode("safe");
        }}
        onChooseNoMap={() => {
          clearCrashStateAndResumeNormal();
          setBootMapDisabled(true);
          bootStartedRef.current = false;
          didAttemptStartupRestoreRef.current = false;
          setBootStages([
            { id: "album", label: "Loading Album", status: "pending" },
            { id: "config", label: "Player Configuration", status: "pending" },
            { id: "map", label: "Map", status: "skipped", detail: "Disabled" },
            getInitialUpdateStage(),
          ]);
          setBootProgressPct(6);
          setSplashVisible(true);
          setSplashFadingOut(false);
          setBootMode("no-map");
          setBootRunSeq((n) => n + 1);
        }}
        onChooseNormal={() => {
          clearCrashStateAndResumeNormal();
          setBootMapDisabled(false);
          bootStartedRef.current = false;
          didAttemptStartupRestoreRef.current = false;
          setBootStages([
            { id: "album", label: "Loading Album", status: "pending" },
            { id: "config", label: "Player Configuration", status: "pending" },
            { id: "map", label: "Map", status: "pending" },
            getInitialUpdateStage(),
          ]);
          setBootProgressPct(6);
          setSplashVisible(true);
          setSplashFadingOut(false);
          setBootMode("normal");
          setBootRunSeq((n) => n + 1);
        }}
      />
      <LayoutManagerModal
        isOpen={isLayoutManagerOpen}
        onClose={() => setIsLayoutManagerOpen(false)}
        isTauri={isTauriDesktop()}
        monitors={msMonitors}
        onRefreshMonitors={() => void handleRefreshMonitors()}
        undockedPanels={undockedPanels}
        panelGeometries={panelGeometries}
        mainViewMode={viewMode}
        prefs={msPrefs}
        onUpdatePrefs={handleUpdateMsPrefs}
        layouts={msLayouts}
        onSaveNewLayout={(name, notes) => void handleSaveNewLayout(name, notes)}
        onOverwriteLayout={(id) => void handleOverwriteLayout(id)}
        onRenameLayout={handleRenameLayout}
        onDuplicateLayout={handleDuplicateLayout}
        onDeleteLayout={handleDeleteLayout}
        onSetDefaultLayout={handleSetDefaultLayout}
        onApplyLayout={handleApplyLayout}
        onApplyTemplate={handleApplyTemplate}
        onLayoutsImported={(next) => {
          setMsLayouts(next);
          saveLayoutsList(next);
        }}
        onUndockPanel={(id, opts) => void handleUndockPanel(id, opts)}
        onRedockPanel={(id) => void handleRedockPanel(id)}
        onFocusPanel={(id) => void handleFocusPanel(id)}
        onMovePanelToMonitor={(id, monIdx, preset) => void handleMovePanelToMonitor(id, monIdx, preset)}
        onTogglePanelAlwaysOnTop={(id) => void handleTogglePanelAlwaysOnTop(id)}
        onUndockAll={() => void handleUndockAllPanels()}
        onRedockAll={() => void handleRedockAllPanels()}
      />

      {dateTakenRequest && (
        <DateTakenWindow
          key={dateTakenRequest.id}
          videos={dateTakenRequest.videos}
          win={
            Object.values(popups).some((p) => p?.win === dateTakenRequest.win)
              ? dateTakenRequest.win
              : window
          }
          isWritingRef={isWritingDatesRef}
          onClose={() => setDateTakenRequest(null)}
          onApply={applyDatesTaken}
        />
      )}

      <HotkeyHints
        popup={popups.hotkeys ?? null}
        onPopOut={() => void handleUndockPanel("hotkeys", { skipMainSwitch: true })}
        onRedock={() => void handleRedockPanel("hotkeys", false)}
        onFocusPopup={() => void handleFocusPanel("hotkeys")}
      />

      {(["sessions", "favorites", "flags", "bookmarks"] as const).map((id) => {
        const popup = popups[id];
        if (!popup) return null;
        const redock = () => void handleRedockPanel(id, true);
        return (
          <UndockableView
            key={id}
            popup={popup}
            notice={false}
            onShow={() => void handleFocusPanel(id)}
            onRedock={redock}
          >
            {id === "flags"
              ? renderFlagManager(redock)
              : id === "bookmarks"
                ? renderBookmarkManager(redock)
                : renderSessionManager(redock, id === "favorites")}
          </UndockableView>
        );
      })}
      </div>
    </div>
    </ContextMenuProvider>
  );
}
