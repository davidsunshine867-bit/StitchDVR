import {
  ADVANCED_INFO_MIN_HEIGHT,
  ADVANCED_INFO_MIN_WIDTH,
  AdvancedInfoPanel,
  parseAdvancedInfoSize,
  type AdvancedInfoResizeAxis,
  type AdvancedInfoSize,
} from "./AdvancedInfoPanel";
import {
  Play,
  Pause,
  ZoomIn,
  ZoomOut,
  Calendar,
  Maximize,
  Minimize,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Subtitles,
  RotateCw,
  AlertTriangle,
  Image as ImageIcon,
  Copy,
  FolderOpen,
  HardDrive,
  Rewind,
  FastForward,
  StepBack,
  StepForward,
  Info,
  X,
  ChevronLeft,
  ChevronRight,
  Cast,
  Airplay,
  Tv,
  Wifi,
  Pin,
  PinOff,
  Mouse,
  Repeat,
  ArrowRight,
  Edit2,
  Search,
  Sparkles,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Clock,
  Hourglass,
  Timer,
  Layers,
  FileQuestion,
  FolderSearch,
  List,
  Flag,
  Lock,
  LockOpen,
  TrendingUp,
  SlidersHorizontal,
  Activity,
  ArrowLeftRight,
  SplitSquareHorizontal,
  SplitSquareVertical,
  MapPin,
  Waves,
  Check,
  ExternalLink,
  AudioWaveform,
  Youtube,
  Download,
  Trash2,
  ChevronDown,
  BarChart3,
  Cpu,
  Gauge,
} from "lucide-react";
import {
  VideoFile,
  Album,
  PlayerUiStateSnapshot,
  YouTubeChapter,
  SponsorBlockSegment,
  isSteamDashVideo,
} from "../types";
import { FilmstripLoadingText } from "./FilmstripLoadingText";
import { getFilmstripSettings, useFilmstripSettings } from "../filmstripSettings";
import AspectLockedFilmstrip, {
  getNeededFilmstripFrameCount,
} from "./AspectLockedFilmstrip";
import React, {
  useState,
  useRef,
  useReducer,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { MediaMirrorCanvas } from "./MediaMirrorCanvas";
import { useIsPreviewOver } from "./mapPreviewPlayback";
import { setGroupMirror, setGroupPlaying, useGroupMirror } from "./mapGroupPlayback";
import { SavedPositionMarker } from "./SavedPositionMarker";
import {
  refuseWhileLocked,
  setMainWindowGuard,
  setPlayerLocked,
  showLockNotice,
  useFrozenWhile,
  usePlayerLocked,
} from "../playerLock";
import { LEAVE_FULLSCREEN_EVENT } from "../cinema/cinemaSession";
import { getLastStateConfig } from "../lastStateUtils";
import { createResumeRecorder, getSavedPosition, registerResumeSampler } from "../resumePlayback";
import type { PanelPopupHandle } from "../multiscreen/panelPopup";
import { eventWindow, SurfaceWindowContext, surfacePortalTarget } from "../multiscreen/surfaceContext";
import {
  isPanelWindowFullscreen,
  setPanelWindowFullscreen,
  togglePanelWindowMaximized,
} from "../multiscreen/panelWindowControls";
import { getFrameWithinSecond } from "../clockUtils";
import NewFlagModal from "./NewFlagModal";
import {
  MEDIA_DETAILS_UPDATED_EVENT,
  getCachedMediaDetails,
  getEffectiveGpsCoords,
  getEffectiveLocationText,
  requestMediaFileDetails,
} from "../mediaDetailsCache";
import {
  CALCULATED_GPS_SETTINGS_EVENT,
  CalculatedGpsDiagnosis,
  CalculatedGpsSettings,
  GpsCoordinates,
  computeCalculatedGpsForItem,
  diagnoseCalculatedGpsForItem,
  formatGpsForGoogleMaps,
  formatTimeDeltaShort,
  getActiveAlbumVideosForCalculatedGps,
  getCalculatedGpsSettings,
  getGoogleMapsSearchUrl,
  requestOpenCalculatedGpsSettings,
  requestOpenLocationOnMap,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  ALBUM_GPS_PROGRESS_EVENT,
  RERUN_GPS_INFERENCE_EVENT,
  getAnyCachedGpsCoordsForVideo,
  resolveVideoGpsForMapAsync,
} from "../gpsIndexStore";
import { MANUAL_GPS_OVERRIDES_UPDATED_EVENT } from "../gpsManualStore";
import {
  formatDuration,
  formatInfoDuration,
  formatInfoSize,
  formatScrubbedFullDateTime,
  formatWindowsPath,
  formatFolderDisplay,
  safeLocalStorage,
  safeSessionStorage,
  thumbnailCache,
  filmstripCache,
  getThumbnailLimit,
  getTotalGeneratedThumbnailCount,
  globalFocusTime,
  setGlobalFocusTime,
  generateFilmstrip,
  processFilmstripQueue,
  getPlayableFile,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  isPhoto,
  getStartOfYear,
  getEndOfYear,
  getStartOfMonth,
  getEndOfMonth,
  getStartOfWeek,
  getEndOfWeek,
  getStartOfDay,
  getEndOfDay,
  safePrompt,
  safeAlert,
  safeCopyToClipboard,
  ThumbnailPrioritization,
  generateThumb,
  generateMultipleThumbsForFile,
  ZoomThumbTarget,
  thumbnailStageMap,
  thumbnailFailCountMap,
  detectFpsFromVideoElement,
  getFastVideoMetadata,
  updateCachedMetadata,
  getPhotoPreloadOffset,
  recordPhotoLoadDuration,
  DaypartFilter,
  getDaypartMeta,
  markUiActivity,
  notifyPlaybackTransition,
  notifyActiveVideoInteraction,
  isActiveVideoFilmstripHeldOff,
  getActiveVideoFilmstripHoldRemainingMs,
  syncActiveVideoDwell,
  resetActiveVideoDwell,
  cancelFootageScrubUntilPause,
  resetFootageScrubCancelOnPause,
  reportPlaybackDecodePressure,
  setPlaybackBuffering,
  isPlaybackBufferingActive,
  isPlaybackPressureActive,
  shouldHoldVisibleThumbsDuringPlayback,
  areThumbsRuledOutWhilePlaying,
  getForcedThumbRoom,
  hasVisibleThumbWork,
  setNearFilmstripsMissing,
  getFilmstripsBeforeThumbs,
  areBothEnginesFree,
  pumpVideoThumbQueue,
  syncQueuedVisibleThumbTiers,
  invalidateThumbnailCount,
  isUiBusy,
  isMouseMoving,
  getMouseIdleRemainingMs,
  getThumbIdleConfig,
  MOUSE_IDLE_EVENT,
  THUMB_IDLE_CONFIG_EVENT,
  BACKGROUND_PROCESSING_PAUSE_EVENT,
  isBackgroundProcessingPaused,
  applyMediaCorsForUrl,
  filmstripFailCountMap,
  wasLastFilmstripPreempted,
  getRuntimeResourceSnapshot,
} from "../utils";
import {
  FS_MOUSE_SETTINGS_EVENT,
  FullscreenMouseBufferSettings,
  FullscreenMouseBufferTracker,
  getFullscreenMouseBufferSettings,
} from "../fullscreenMouseSettings";
import {
  resolveYouTubeStream,
  getCachedResolvedStream,
  prefetchYouTubeStream,
  fetchYouTubeSubtitlesAsTracks,
  cacheYouTubeVideoLocally,
  checkCachedYouTubeVideos,
  deleteCachedYouTubeVideo,
  formatYouTubeResolutionLabel,
  subscribeYouTubeCacheProgress,
  refreshYouTubeBackendDiagnosticsSnapshot,
} from "../youtube/youtubeService";
import type { YouTubeCacheProgressEvent } from "../youtube/types";
import {
  getYouTubeSettings,
  getYouTubeVideoProgress,
  updateYouTubeVideoProgress,
} from "../youtube/youtubeStore";
import {
  fetchSponsorBlockSegments,
  SPONSORBLOCK_CATEGORY_META,
} from "../youtube/sponsorBlock";
import { ThumbnailGeneratorModal } from "./ThumbnailGeneratorModal";
import { DateTimeHudOverlay, OverlayBounds } from "./DateTimeHudOverlay";
import { getLocationParts, type LocationParts } from "../locationText";
import { AgeClockHudOverlay, DEFAULT_SUBJECTS } from "./AgeClockHudOverlay";
import { StopwatchHudOverlay } from "./StopwatchHudOverlay";
import { GrowthChartHudOverlay } from "./GrowthChartHudOverlay";
import { LockPinModal } from "./LockPinModal";
import {
  reportDiagnostic,
  reportAdvancedDiagnostic,
  isAdvancedDiagEnabled,
  registerPlayerPlaybackDiagnosticsProvider,
  PlayerPlaybackDiagnosticsSnapshot,
} from "../diagnostics";
import {
  toggleFullscreenNative,
  enterFullscreenNative,
  exitFullscreenNative,
  isFullscreenActive,
  isDomFullscreenSupported,
  isTauriEnvironment,
  syncPinLockKioskGuard,
} from "../tauriWindowUtils";
import {
  PlayheadConfig,
  getPlayheadConfig,
  DEFAULT_PLAYHEAD_CONFIG,
  ScrubHudConfig,
  getScrubHudConfig,
  saveScrubHudConfig,
} from "../appearanceUtils";
import {
  addWatchHistoryPoint,
  getCleanFolderPath,
  getSearchEngineConfig,
  isVideoMatchingSearch,
  SearchScope,
} from "../searchUtils";
import {
  VideoShaderSettings,
  SplitScreenState,
  PictureModePreset,
  StoredPictureModesState,
  NEUTRAL_SHADER_SETTINGS,
  createFactoryBuiltInPresets,
  getFactorySettingsForKey,
  areSettingsNeutral,
  buildCssFilterFallback,
  loadPictureModesState,
  savePictureModesState,
  loadSplitScreenState,
  saveSplitScreenState,
} from "../videoAdjustments";
import { WebGLVideoCanvas, type WebGLPresenterStats } from "./WebGLVideoCanvas";
import { MAX_SCRUB_LAG_MS, ScrubPreview } from "../scrubPreview";
import { PictureModePopover, AdvancedVideoStudio } from "./PictureModeControls";
import {
  AdvancedZoomModal,
  AdvancedZoomGeometry,
  DEFAULT_ADVANCED_ZOOM,
  computeMediaClipPath,
  hasActiveCropEdges,
  isAdvancedZoomModified,
  clamp2,
  round2,
} from "./AdvancedZoomModal";
import {
  VideoStreamProbeResult,
  probeVideoStreamInfo,
  getStreamHealthSnapshot,
  buildFallbackMimeCandidate,
} from "../videoStreamCheck";
import {
  VideoPerformanceSettings,
  EnvironmentPerformanceCapabilities,
  PERFORMANCE_SETTINGS_EVENT,
  PERFORMANCE_CAPABILITIES_EVENT,
  detectRuntimeEnvironment,
  getPerformanceSettings,
  savePerformanceSettings,
  getEffectiveTargetFps,
  getStoredDetectedRefreshRateHz,
  getCachedPerformanceCapabilities,
  invokeInterpolateClipFps,
  invokeCancelLiquidFlowJob,
  listenTauriEvent,
  updateLiquidFlowDiagnosticState,
  syncPlaybackPowerPriorityToTauri,
  getCachedPlaybackPowerPriorityStatus,
  refreshOsPowerThrottlingProbe,
  InterpolationProgressEvent,
} from "../performanceSettings";
import { convertNativeFileSrc, isTauriDesktop, remuxSteamDashSegment } from "../platformFs";
import { showInExplorer } from "../showInExplorer";
import { canRepair, cancelLongRepair, forgetFailedRepair, getRepairablePath, isRepairing, repairVideo } from "../videoRepair";
import { VideoRepairBadge } from "./VideoRepairBadge";
import { resumeMapThumbnails } from "./mapThumbnailHelper";
import { useIsWindowFullscreen, useReportFullscreen } from "../fullscreenState";
import { forgetBrokenFile, moveBrokenFiles, reportBrokenFileCard } from "../brokenFiles";
import { showAppToast } from "../toastUtils";
import {
  type MediaFileProblem,
  checkMediaFile,
  checkPhotoFile,
  clearVideoUnplayable,
  getMediaFileProblem,
  isVideoUnplayable,
  markVideoUnplayable,
} from "../mediaFileCheck";
import { WindowsCastModal, CastDeviceInfo } from "./WindowsCastModal";
import {
  CAST_SESSION_EVENT,
  clearSharedCastSession,
  getSharedCastSession,
  setSharedCastSession,
} from "../castSessionState";
import {
  RealFpsTelemetryHud,
  LiquidFlowProgressBar,
  LiquidFlowProgressInfo,
  FastFlowTelemetryInfo,
  LiquidFlowIcon,
  FPS_HUD_POSITION_STORAGE_KEY,
} from "./RealFpsTelemetryHud";
import { ResourceMonitorHud } from "./ResourceMonitorHud";
import { PlayerMinimapOverlay } from "./PlayerMinimapOverlay";
import { LocationPinIcon } from "./LocationPinIcon";
import { useAllAlbums } from "../context/AlbumsContext";
import { useContextMenu } from "../context/ContextMenuContext";
import { getVideoAbsoluteOrRelativePath } from "../contextMenuTypes";
import { getAlbumsForFlag } from "../flagAlbums";
import {
  DecoderEngine,
  DecoderRuntimeState,
  decoderSwitchEngine,
} from "../decoderSwitchEngine";
import { LiquidFlowMenuPanel } from "./LiquidFlowMenuPanel";
import RifeExportModal from "./RifeExportModal";
import { rifeExportQueue, useRifeExportQueue } from "../rifeExportQueue";
import { SubtitleOverlay } from "../subtitles/SubtitleOverlay";
import { SubtitlePopover } from "../subtitles/SubtitlePopover";
import { SubtitleStylePanel } from "../subtitles/SubtitleStylePanel";
import { AUDIO_EQ_WINDOW, SUBTITLE_STYLE_WINDOW, ToolWindow, useToolWindow } from "../multiscreen/ToolWindow";
import { DetachedCaptionsWindow } from "../subtitles/DetachedCaptionsWindow";
import {
  DEFAULT_SUBTITLE_STYLE,
  broadcastCaptionsFullTrack,
  broadcastCaptionsSync,
  discoverLocalSubtitlesForMedia,
  extractEmbeddedAudioTrack,
  extractSingleEmbeddedSubtitle,
  generateLocalWhisperTrack,
  getActiveCuesForTime,
  getChatLogCuesForTime,
  getChatLogEntriesForTime,
  getNearbyCuesWindow,
  getOverrideKey,
  buildSampleEntries,
  hideExpiredChatEntries,
  loadSubtitleSettings,
  probeEmbeddedSubtitlesForMedia,
  probeMediaTracks,
  readNativeAudioTracks,
  GLOBAL_POSITION_OVERRIDE_KEY,
  SUBTITLE_SETTINGS_EVENT,
  saveSubtitleSettings,
  setCaptionPriorityBoost,
  subscribeCaptionsSync,
} from "../subtitles/cueStore";
import { WaveformPopupWindow } from "../audio/WaveformPopupWindow";
import { KinetiFieldSettingsPanel } from "../audio/KinetiFieldSettingsPanel";
import {
  kinetiFieldEngine,
  loadAudioDspSettings,
  saveAudioDspSettings,
} from "../audio/kinetiFieldEngine";
import type { AudioDspSettings } from "../audio/types";
import {
  buildUnifiedTimelineCues,
  getMediaStem,
  guessSubtitleLanguage,
  isSupportedSubtitleFileName,
  parseSubtitleFile,
} from "../subtitles/parsers";
import { decodeSubtitleBytes, detectChineseScript } from "../subtitles/textDecoding";
import type {
  AudioTrackInfo,
  EmbeddedSubtitleMeta,
  SubtitleDisplayMode,
  SubtitleHoldMode,
  SubtitlePositionOverride,
  SubtitleStyleConfig,
  SubtitleTrack,
  SubtitleWorkstationSettings,
} from "../subtitles/types";
import { togglePlayerAudioMute } from "../utils/playerAudioSync";
import {
  MAIN_PLAYER_CONFIG_UPDATED_EVENT,
  MAP_PLAYER_RESYNC_EVENT,
  PlayerConfigScopeProvider,
  usePlayerConfigStorage,
} from "../utils/playerConfigStore";

interface UnifiedPlayerProps {
  videos: VideoFile[];
  allVideos?: VideoFile[];
  timeRangeStart: number;
  timeRangeEnd: number;
  jumpToTime?: {
    timestamp: number;
    videoId?: string;
    videoName?: string;
    offsetSec?: number;
    reqId: number | string;
    autoPlay?: boolean;
    fromSearch?: boolean;
  } | number | null;
  onDrillDown?: (video: VideoFile) => void;
  onGoToFolderView?: (video: VideoFile) => void;
  onChangeTimeRange?: (start: number, end: number) => void;
  onActiveVideoChange?: (video: VideoFile | null) => void;
  onToggleExclude?: (video: VideoFile) => void;
  onRelinkVideo?: (videoId: string, newFile: File) => void;
  forceContinuousPlay?: boolean;
  setForceContinuousPlay?: (val: boolean) => void;
  /** Set while all items of a map thumbnail play here. */
  groupTitle?: string | null;
  /** The main player shows this player's picture. */
  mirrorToMain?: boolean;
  startFullscreen?: boolean;
  startPaused?: boolean;
  onFullscreenHandled?: () => void;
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
  onUpdateVideo?: (video: VideoFile) => void;
  isActive?: boolean;
  isMobileView?: boolean;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  includePhotos?: boolean;
  onTogglePhotos?: () => void;
  includeVideos?: boolean;
  onToggleVideos?: () => void;
  onSaveCombinedVideo?: () => void;
  volume?: number;
  onVolumeChange?: (volume: number) => void;
  pictureDuration?: number;
  activeAlbum?: Album | null;
  onSetAlbumThumbnail?: (albumId: string, thumbDataUrl: string) => void;
  onOpenFlags?: () => void;
  onConsumeQueuedNext?: (finishedVideo: VideoFile) => VideoFile | null;
  /** The video onConsumeQueuedNext would give, to load it ahead. "none": it stops after this one. */
  peekQueuedNext?: (currentVideo: VideoFile) => VideoFile | "none" | null;
  /** With nothing queued: stop after this video instead of going on with the album. */
  shouldStopAfter?: (finishedVideo: VideoFile) => boolean;
  /** Drawn on the picture among the player's own buttons, and hidden together with them. */
  renderCinemaBar?: ((isHidden: boolean) => React.ReactNode) | null;
  activeFlagPlayback?: {
    flags: any[];
    currentIndex: number;
    activeFlag: any;
    totalFlags: number;
  } | null;
  flagPlaybackProgress?: number;
  flagPlaybackElapsedSec?: number;
  onCancelFlagPlayback?: () => void;
  onFlagPlaybackProgressChange?: (info: {
    activeFlagId: string;
    flagElapsedSec: number;
    flagProgress: number;
    currentIndex: number;
    totalFlags: number;
    loopElapsedSec: number;
    loopTotalSec: number;
    loopProgress: number;
  }) => void;
  daypartFilter?: DaypartFilter;
  onClearDaypartFilter?: () => void;
  isSystemModalOpen?: boolean;
  initialPlayerUiState?: PlayerUiStateSnapshot | null;
  onPlayerStateSnapshotChange?: (snap: {
    currentTimestamp: number;
    activeVideoId: string | null;
    activeVideoName: string | null;
    offsetSec: number;
    isPlaying: boolean;
    playerUi: PlayerUiStateSnapshot;
  }) => void;
  isNonStitchedMode?: boolean;
  onOpenOnMap?: (videoId: string, coords?: GpsCoordinates | null, zoom?: number | null) => void;
  configNamespace?: string;
  syncConfigWithMain?: boolean;
  configSyncEpoch?: number;
  onAutoDetachConfigSync?: () => void;
  /** Window the player is undocked into. While set, this window acts as its remote control. */
  undockedPopup?: PanelPopupHandle | null;
  /** Undocks the player, or brings it back. The button is hidden when this is missing. */
  onToggleUndock?: () => void;
  /** False while another view covers the player in the main window. */
  isVisibleInMainWindow?: boolean;
}

type SurfaceId = "main" | "popup";

/** Everything that may differ between the main window and the undocked player window. */
interface PlayerSurface {
  id: SurfaceId;
  win: Window;
  hudEpoch: number;
  isFullscreen: boolean;
  isFullWindow: boolean;
  isFullViewport: boolean;
  shouldAutoHideControls: boolean;
  shouldHideCursor: boolean;
  viewportSize: { w: number; h: number };
  viewportEl: HTMLDivElement | null;
  bounds: SurfaceBounds;
  setBounds: Record<keyof SurfaceBounds, (b: OverlayBounds | null) => void>;
}

interface SurfaceBounds {
  clock: OverlayBounds | null;
  ageClock: OverlayBounds | null;
  stopwatch: OverlayBounds | null;
  growthChart: OverlayBounds | null;
  fpsHud: OverlayBounds | null;
  caption: OverlayBounds | null;
  resourceMonitor: OverlayBounds | null;
}

const UNREADABLE_VIDEO_ADVICE =
  "Try it in another program. If it plays there, install the HEVC or Dolby Vision video extensions from the Microsoft Store, or convert the video. If it doesn't, copy it again from the camera or a backup.";

/**
 * While undocked, every update draws the controls in two windows. Clocks and scrub bars are updated
 * this often, and the scrub panel nobody is using at PASSIVE_PANEL_INTERVAL_MS, which leaves the
 * time for handing video frames to the undocked window.
 */
const UNDOCKED_STATE_INTERVAL_MS = 66;
const GAPLESS_FILL_DELAY_MS = 3000;
const PASSIVE_PANEL_INTERVAL_MS = 250;

const EMPTY_SURFACE_BOUNDS: SurfaceBounds = {
  clock: null,
  ageClock: null,
  stopwatch: null,
  growthChart: null,
  fpsHud: null,
  caption: null,
  resourceMonitor: null,
};

const HUD_CONFIG_KEY_PATTERN =
  /^stitch_dvr_(hud_|age_?clock_|stopwatch_|growth_chart|player_minimap_rect)/;

/** "Open in Album" in the player's own right-click menu; with more than one album, they are listed. */
const PlayerOpenInAlbum: React.FC<{ video: VideoFile; openAlbumId?: string; onDone: () => void }> = ({
  video,
  openAlbumId,
  onDone,
}) => {
  const allAlbums = useAllAlbums();
  const { openInAlbum } = useContextMenu();
  const [isListOpen, setIsListOpen] = useState(false);
  const own = useMemo(
    () => getAlbumsForFlag(video, allAlbums, allAlbums.find((a) => a.id === openAlbumId) ?? null),
    [video, allAlbums, openAlbumId],
  );
  if (own.length === 0) return null;
  const open = (album: Album) => {
    onDone();
    void openInAlbum(
      { type: "file", path: getVideoAbsoluteOrRelativePath(video), name: video.name, video, sourceView: "player" },
      album,
    );
  };
  const row =
    "w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-emerald-950/40 hover:text-emerald-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]";
  return (
    <>
      <button
        type="button"
        className={row}
        title={own.map((album) => album.name).join(", ")}
        onClick={() => (own.length === 1 ? open(own[0]) : setIsListOpen((prev) => !prev))}
      >
        <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span className="text-emerald-300 truncate">
          {own.length === 1 ? `Open in Album: ${own[0].name}` : `Open in Album (${own.length})`}
        </span>
      </button>
      {isListOpen &&
        own.length > 1 &&
        own.map((album) => (
          <button key={album.id} type="button" className={`${row} pl-8`} title={album.name} onClick={() => open(album)}>
            <span className="truncate">{album.name}</span>
          </button>
        ))}
    </>
  );
};

function EditableText({
  value,
  displayValue,
  onSave,
  type = "text",
  className = "",
  style = {},
}: {
  value: string;
  displayValue?: string;
  onSave: (val: string) => void;
  type?: string;
  className?: string;
  style?: any;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [currentVal, setCurrentVal] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setCurrentVal(value);
  }, [value]);

  if (isEditing) {
    return (
      <input
        ref={inputRef}
        type={type}
        value={currentVal}
        onChange={(e) => setCurrentVal(e.target.value)}
        onBlur={() => {
          setIsEditing(false);
          if (currentVal !== value) onSave(currentVal);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setIsEditing(false);
            if (currentVal !== value) onSave(currentVal);
          } else if (e.key === "Escape") {
            setIsEditing(false);
            setCurrentVal(value);
          }
        }}
        className={`bg-zinc-800 text-white border border-blue-500/50 rounded px-1 w-full focus:outline-none focus:ring-1 focus:ring-blue-500 ${className}`}
        style={{ ...style }}
        autoFocus
      />
    );
  }

  return (
    <span
      className={`group/edit cursor-pointer hover:bg-zinc-800/50 rounded px-0.5 -ml-0.5 transition-colors relative flex items-center ${className}`}
      style={style}
      onClick={() => setIsEditing(true)}
      title="Click to edit"
    >
      {displayValue ?? value}
      <Edit2 className="w-2.5 h-2.5 text-zinc-500 opacity-0 group-hover/edit:opacity-100 ml-1.5 shrink-0 transition-opacity" />
    </span>
  );
}

/**
 * Formats a timespan duration into a user-friendly human-readable range string:
 * e.g., "1 Year", "8 Months, 15 Days", "3 Weeks, 3 Days", "6 Days, 15 Hours",
 * "1 Day, 2 Hours", "13 Hours, 15 Minutes", "58 Minutes, 38 Seconds",
 * "15 Seconds", "1 Second", "15 Frames", etc.
 */
function formatRangeSpan(spanMs: number, fps: number = 30): string {
  if (spanMs <= 0) return "0 Seconds";
  const validFps = fps && fps > 0 ? fps : 30;
  const frameMs = 1000 / validFps;

  // Below ~980ms, express in frames
  if (spanMs < 980) {
    const frames = Math.max(1, Math.round(spanMs / frameMs));
    return `${frames} ${frames === 1 ? "Frame" : "Frames"}`;
  }

  const totalSec = Math.round(spanMs / 1000);
  if (totalSec < 60) {
    return `${totalSec} ${totalSec === 1 ? "Second" : "Seconds"}`;
  }

  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 60) {
    if (remSec === 0) {
      return `${totalMin} ${totalMin === 1 ? "Minute" : "Minutes"}`;
    }
    return `${totalMin} ${totalMin === 1 ? "Minute" : "Minutes"}, ${remSec} ${remSec === 1 ? "Second" : "Seconds"}`;
  }

  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) {
    if (remMin === 0) {
      return `${totalHours} ${totalHours === 1 ? "Hour" : "Hours"}`;
    }
    return `${totalHours} ${totalHours === 1 ? "Hour" : "Hours"}, ${remMin} ${remMin === 1 ? "Minute" : "Minutes"}`;
  }

  const totalDays = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (totalDays < 7) {
    if (remHours === 0) {
      return `${totalDays} ${totalDays === 1 ? "Day" : "Days"}`;
    }
    return `${totalDays} ${totalDays === 1 ? "Day" : "Days"}, ${remHours} ${remHours === 1 ? "Hour" : "Hours"}`;
  }

  if (totalDays < 30) {
    const weeks = Math.floor(totalDays / 7);
    const remDays = totalDays % 7;
    if (remDays === 0) {
      return `${weeks} ${weeks === 1 ? "Week" : "Weeks"}`;
    }
    return `${weeks} ${weeks === 1 ? "Week" : "Weeks"}, ${remDays} ${remDays === 1 ? "Day" : "Days"}`;
  }

  if (totalDays < 365) {
    const months = Math.floor(totalDays / 30);
    const remDays = totalDays % 30;
    if (remDays === 0) {
      return `${months} ${months === 1 ? "Month" : "Months"}`;
    }
    return `${months} ${months === 1 ? "Month" : "Months"}, ${remDays} ${remDays === 1 ? "Day" : "Days"}`;
  }

  const years = Math.floor(totalDays / 365);
  const remDays = totalDays % 365;
  const remMonths = Math.floor(remDays / 30);
  if (remMonths === 0) {
    return `${years} ${years === 1 ? "Year" : "Years"}`;
  }
  return `${years} ${years === 1 ? "Year" : "Years"}, ${remMonths} ${remMonths === 1 ? "Month" : "Months"}`;
}

export { getFrameWithinSecond } from "../clockUtils";

export default function UnifiedPlayer(props: UnifiedPlayerProps) {
  const {
    configNamespace,
    syncConfigWithMain = true,
    configSyncEpoch = 0,
    onAutoDetachConfigSync,
  } = props;
  const scopeValue = useMemo(
    () => ({
      namespace: configNamespace,
      syncWithMain: syncConfigWithMain,
      configEpoch: configSyncEpoch,
      onAutoDetachSync: onAutoDetachConfigSync,
    }),
    [configNamespace, syncConfigWithMain, configSyncEpoch, onAutoDetachConfigSync],
  );
  // These are shared with the other player and with Settings, so a locked player keeps its own.
  const isLocked = usePlayerLocked(configNamespace ? "map" : "main");
  const frozen = useFrozenWhile(isLocked, {
    volume: props.volume,
    forceContinuousPlay: props.forceContinuousPlay,
    pictureDuration: props.pictureDuration,
    transitionDelay: props.transitionDelay,
    autoplayDelay: props.autoplayDelay,
    preloadBuffer: props.preloadBuffer,
  });
  return (
    <PlayerConfigScopeProvider value={scopeValue}>
      <UnifiedPlayerCore {...props} {...frozen} />
    </PlayerConfigScopeProvider>
  );
}

function UnifiedPlayerCore({
  videos,
  allVideos,
  timeRangeStart,
  timeRangeEnd,
  jumpToTime,
  onDrillDown,
  onGoToFolderView,
  onChangeTimeRange,
  onActiveVideoChange,
  onToggleExclude,
  onRelinkVideo,
  forceContinuousPlay,
  setForceContinuousPlay,
  groupTitle = null,
  mirrorToMain = false,
  startFullscreen,
  startPaused,
  onFullscreenHandled,
  thumbnailScale = 1.0,
  setThumbnailScale,
  currentFootageScale = 1.0,
  setCurrentFootageScale,
  footageScrubScale = 1.0,
  setFootageScrubScale,
  albumScrubScale = 1.0,
  setAlbumScrubScale,
  hoverThumbnailScale = 1.0,
  hoverThumbnailOffset = 15,
  thumbnailLimit = 500,
  setThumbnailLimit,
  transitionDelay = 59,
  autoplayDelay = 0,
  preloadBuffer = "balanced",
  minScrubThumbnailSize = 30,
  footageScrubRows = 1,
  wheelScrubDelay = 200,
  slowScrub1h = 10,
  slowScrub4h = 50,
  slowScrub12h = 220,
  onUpdateVideo,
  isActive = true,
  isMobileView = false,
  searchQuery = "",
  onSearchQueryChange,
  includePhotos,
  onTogglePhotos,
  includeVideos,
  onToggleVideos,
  onSaveCombinedVideo,
  volume: externalVolume,
  onVolumeChange,
  pictureDuration = 3,
  activeAlbum,
  onSetAlbumThumbnail,
  onOpenFlags,
  onConsumeQueuedNext,
  peekQueuedNext,
  shouldStopAfter,
  renderCinemaBar,
  activeFlagPlayback,
  flagPlaybackProgress,
  flagPlaybackElapsedSec,
  onCancelFlagPlayback,
  onFlagPlaybackProgressChange,
  daypartFilter = "all",
  onClearDaypartFilter,
  isSystemModalOpen = false,
  initialPlayerUiState,
  onPlayerStateSnapshotChange,
  isNonStitchedMode = false,
  onOpenOnMap,
  undockedPopup = null,
  onToggleUndock,
  isVisibleInMainWindow = true,
}: UnifiedPlayerProps) {
  const isUndocked = Boolean(undockedPopup);
  const undockedPopupRef = useRef(undockedPopup);
  const lastUndockedStateUpdateMsRef = useRef(0);
  undockedPopupRef.current = undockedPopup;
  // The window the user last touched. Menus open there, and pointer math uses its geometry.
  const [interactionSurface, setInteractionSurface] = useState<SurfaceId>("main");
  const interactionSurfaceRef = useRef<SurfaceId>("main");
  const [popupViewportEl, setPopupViewportEl] = useState<HTMLDivElement | null>(null);
  const popupViewportElRef = useRef<HTMLDivElement | null>(null);
  popupViewportElRef.current = popupViewportEl;
  const cfgStorage = usePlayerConfigStorage();
  const cfgStorageRef = useRef(cfgStorage);
  cfgStorageRef.current = cfgStorage;
  const didMountPersistRef = useRef(false);
  const isReloadingSyncedConfigRef = useRef(false);
  const [hudResyncKey, setHudResyncKey] = useState(0);

  const activeAlbumRef = useRef<Album | null>(activeAlbum || null);
  activeAlbumRef.current = activeAlbum || null;
  const [searchInput, setSearchInput] = useState(searchQuery);
  const [isNewFlagModalOpen, setIsNewFlagModalOpen] = useState(false);
  /** The spot a flag was asked for with a right-click; empty for the current position. */
  const [flagStartAt, setFlagStartAt] = useState<{ timestampMs: number; videoId: string } | null>(null);
  const rightClickSpotRef = useRef<{ timestampMs: number; videoId: string } | null>(null);

  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);

  const handleExecuteSearch = () => {
    if (onSearchQueryChange) {
      onSearchQueryChange(searchInput.trim());
    }
  };

  const handleClearSearch = () => {
    setSearchInput("");
    if (onSearchQueryChange) {
      onSearchQueryChange("");
    }
  };



  const [activeVideoId, setActiveVideoId] = useState<string | null>(() => {
    if (videos && videos.length > 0) return videos[0].id;
    return null;
  });

  const getEffectiveDurationSec = useCallback((v: VideoFile | undefined | null) => {
    if (!v) return 1;
    if ((v as any).flagId !== undefined && v.duration && v.duration > 0) {
      return v.duration;
    }
    const isPic = isPhoto(v.file as any) || isPhoto(v.name);
    if (isPic) return (pictureDuration && pictureDuration > 0) ? pictureDuration : 3;
    if (v.duration && v.duration > 0) return v.duration;
    return 2;
  }, [pictureDuration]);

  const sortedVideos = useMemo(() => {
    const len = videos.length;
    if (len === 0) return videos;

    // Fast single-pass sorted check (App.tsx already sorts ascending by startTime)
    let alreadySorted = true;
    for (let i = 1; i < len; i++) {
      const a = videos[i - 1];
      const b = videos[i];
      if (a.startTime > b.startTime) {
        alreadySorted = false;
        break;
      }
      if (a.startTime === b.startTime) {
        const pathA = a.absolutePath || a.relativePath || a.name;
        const pathB = b.absolutePath || b.relativePath || b.name;
        if (pathA > pathB || (pathA === pathB && a.id > b.id)) {
          alreadySorted = false;
          break;
        }
      }
    }

    const base = alreadySorted
      ? videos
      : [...videos].sort((a, b) => {
          if (a.startTime !== b.startTime) return a.startTime - b.startTime;
          const pathA = a.absolutePath || a.relativePath || a.name;
          const pathB = b.absolutePath || b.relativePath || b.name;
          if (pathA !== pathB) return pathA < pathB ? -1 : 1;
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });

    // Only allocate a copied array/objects when at least one duration actually differs
    let out: VideoFile[] | null = null;
    for (let i = 0; i < base.length; i++) {
      const v = base[i];
      const effDuration = getEffectiveDurationSec(v);
      if (effDuration !== v.duration) {
        if (out === null) out = base.slice(0, i);
        out.push({ ...v, duration: effDuration });
      } else if (out !== null) {
        out.push(v);
      }
    }
    return out === null ? base : out;
  }, [videos, getEffectiveDurationSec]);

  const sortedVideosById = useMemo(() => {
    const map = new Map<string, VideoFile>();
    for (let i = 0; i < sortedVideos.length; i++) {
      map.set(sortedVideos[i].id, sortedVideos[i]);
    }
    return map;
  }, [sortedVideos]);

  // O(log N) lookup for a video's exact index in sortedVideos, preferring object reference
  // and disambiguating overlapping timestamps before falling back to ID match.
  const findExactSortedIndex = (list: VideoFile[], item: VideoFile | null | undefined): number => {
    if (!list || list.length === 0 || !item) return -1;
    let low = 0;
    let high = list.length - 1;
    const targetStart = item.startTime;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      if (list[mid].startTime < targetStart) low = mid + 1;
      else high = mid - 1;
    }
    let firstIdIdx = -1;
    for (let i = Math.max(0, low); i < list.length && list[i].startTime === targetStart; i++) {
      if (list[i] === item) return i;
      if (firstIdIdx === -1 && list[i].id === item.id) firstIdIdx = i;
    }
    if (firstIdIdx !== -1) return firstIdIdx;
    const refIdx = list.indexOf(item);
    if (refIdx !== -1) return refIdx;
    return list.findIndex((v) => v.id === item.id);
  };

  // Resolve the next distinct playable item after `curItem` (skipping consecutive duplicate-ID entries
  // unless advancing between distinct trimmed flag segments of the same underlying source file).
  const findNextPlayableInSorted = (
    list: VideoFile[],
    curItem: VideoFile | null | undefined,
  ): VideoFile | undefined => {
    if (!list || list.length === 0 || !curItem) return undefined;
    const curIdx = findExactSortedIndex(list, curItem);
    const curIsFlag = (curItem as any)?.flagId !== undefined || (curItem as any)?.flagStartOffsetSec !== undefined;
    if (curIdx !== -1) {
      for (let i = curIdx + 1; i < list.length; i++) {
        const cand = list[i];
        const candIsFlag = (cand as any)?.flagId !== undefined || (cand as any)?.flagStartOffsetSec !== undefined;
        if (isVideoUnplayable(cand.id)) continue;
        if (cand.id !== curItem.id || (curIsFlag && candIsFlag && cand !== curItem)) {
          return cand;
        }
      }
      return undefined;
    }
    return list.find((v) => v.startTime > curItem.startTime && v.id !== curItem.id && !isVideoUnplayable(v.id));
  };

  const allVideosIndex = useMemo(() => {
    const list = allVideos && allVideos.length > 0 ? allVideos : sortedVideos;
    const byId = new Map<string, VideoFile>();
    let alreadySorted = true;
    for (let i = 0; i < list.length; i++) {
      byId.set(list[i].id, list[i]);
      if (i > 0 && list[i].startTime < list[i - 1].startTime) {
        alreadySorted = false;
      }
    }
    const sorted = alreadySorted
      ? list
      : [...list].sort((a, b) => a.startTime - b.startTime);
    return { byId, sorted };
  }, [allVideos, sortedVideos]);

  const albumBounds = useMemo(() => {
    const sorted = allVideosIndex.sorted;
    if (!sorted || sorted.length === 0) return { start: 0, end: 0 };
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    return {
      start: getStartOfDay(first.startTime),
      end: getEndOfDay(last.startTime + getEffectiveDurationSec(last) * 1000),
    };
  }, [allVideosIndex, getEffectiveDurationSec]);

  const durationMs = timeRangeEnd - timeRangeStart;
  const [currentTimestamp, setCurrentTimestamp] = useState<number>(() => {
    if (videos && videos.length > 0) {
      let earliest = videos[0];
      for (let i = 1; i < videos.length; i++) {
        const v = videos[i];
        if (
          v.startTime < earliest.startTime ||
          (v.startTime === earliest.startTime && v.name.localeCompare(earliest.name) < 0)
        ) {
          earliest = v;
        }
      }
      return earliest.startTime;
    }
    return timeRangeStart;
  });

  // Find which video is currently active based on currentTimestamp and activeVideoId
  const activeVideoIndexInSorted = useMemo(() => {
    if (sortedVideos.length === 0) return -1;

    if (activeVideoId) {
      const candidate = sortedVideosById.get(activeVideoId);
      if (candidate) {
        const effDuration = getEffectiveDurationSec(candidate);
        const end = candidate.startTime + effDuration * 1000;
        const toleranceMs = Math.min(180, effDuration * 1000 * 0.25);
        if (currentTimestamp >= candidate.startTime - toleranceMs && currentTimestamp <= end + toleranceMs) {
          const explicitIdx = sortedVideos.indexOf(candidate);
          if (explicitIdx !== -1) return explicitIdx;
        }
      }
    }

    let low = 0;
    let high = sortedVideos.length - 1;
    let bsIter = 0;

    while (low <= high && bsIter++ < 100) {
      const mid = Math.floor((low + high) / 2);
      const v = sortedVideos[mid];
      const effDuration = getEffectiveDurationSec(v);
      const end = v.startTime + Math.max(0.05, effDuration) * 1000;

      if (currentTimestamp >= v.startTime && currentTimestamp < end) {
        return mid;
      } else if (currentTimestamp < v.startTime) {
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }

    if (high < 0) return 0;
    if (low >= sortedVideos.length) return sortedVideos.length - 1;

    const vHigh = sortedVideos[high];
    const highDur = getEffectiveDurationSec(vHigh);
    const highEnd = vHigh.startTime + highDur * 1000;
    const tolerance = Math.min(80, highDur * 1000 * 0.15);
    if (Math.abs(currentTimestamp - highEnd) <= tolerance) {
      return high;
    }

    if (low < sortedVideos.length) {
      return low;
    }

    return high;
  }, [sortedVideos, sortedVideosById, currentTimestamp, activeVideoId, getEffectiveDurationSec]);

  const activeVideo = useMemo(() => {
    // 1. If activeVideoId is explicitly specified, check O(1) maps first
    if (activeVideoId) {
      const foundInSorted = sortedVideosById.get(activeVideoId);
      if (foundInSorted) {
        const effDuration = getEffectiveDurationSec(foundInSorted);
        const end = foundInSorted.startTime + effDuration * 1000;
        const tolerance = Math.min(180, effDuration * 1000 * 0.25);
        if (currentTimestamp >= foundInSorted.startTime - tolerance && currentTimestamp <= end + tolerance) {
          return foundInSorted;
        }
      }
      const foundInFull = allVideosIndex.byId.get(activeVideoId);
      if (foundInFull) {
        const effDuration = getEffectiveDurationSec(foundInFull);
        const end = foundInFull.startTime + effDuration * 1000;
        const tolerance = Math.min(180, effDuration * 1000 * 0.25);
        if (currentTimestamp >= foundInFull.startTime - tolerance && currentTimestamp <= end + tolerance) {
          return foundInFull;
        }
      }
    }

    // 2. Check sortedVideos via binary search
    if (activeVideoIndexInSorted !== -1 && sortedVideos[activeVideoIndexInSorted]) {
      const cand = sortedVideos[activeVideoIndexInSorted];
      const effDuration = getEffectiveDurationSec(cand);
      const end = cand.startTime + effDuration * 1000;
      const tolerance = Math.min(80, effDuration * 1000 * 0.15);
      if (currentTimestamp >= cand.startTime && currentTimestamp <= end + tolerance) {
        return cand;
      }
    }

    // 3. Binary search full sorted index instead of O(N) scan
    const fullSorted = allVideosIndex.sorted;
    if (fullSorted.length > 0) {
      let low = 0;
      let high = fullSorted.length - 1;
      let iter = 0;
      while (low <= high && iter++ < 64) {
        const mid = Math.floor((low + high) / 2);
        const v = fullSorted[mid];
        const effDuration = getEffectiveDurationSec(v);
        const end = v.startTime + Math.max(0.05, effDuration) * 1000;
        if (currentTimestamp >= v.startTime && currentTimestamp <= end) {
          return v;
        }
        if (currentTimestamp < v.startTime) {
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }
      const candHigh = high >= 0 ? fullSorted[high] : fullSorted[0];
      const candLow = low < fullSorted.length ? fullSorted[low] : fullSorted[fullSorted.length - 1];
      const dist = (v: VideoFile) => {
        const effDuration = getEffectiveDurationSec(v);
        const vEnd = v.startTime + effDuration * 1000;
        if (currentTimestamp < v.startTime) return v.startTime - currentTimestamp;
        if (currentTimestamp > vEnd) return currentTimestamp - vEnd;
        return 0;
      };
      return dist(candHigh) <= dist(candLow) ? candHigh : candLow;
    }

    if (activeVideoIndexInSorted === -1) return undefined;
    return sortedVideos[activeVideoIndexInSorted];
  }, [sortedVideos, sortedVideosById, activeVideoIndexInSorted, allVideosIndex, currentTimestamp, activeVideoId, getEffectiveDurationSec]);

  const videosRef = useRef(videos);
  videosRef.current = videos;
  const sortedVideosRef = useRef(sortedVideos);
  sortedVideosRef.current = sortedVideos;
  const activeVideoRef = useRef(activeVideo);
  activeVideoRef.current = activeVideo;

  useEffect(() => {
    if (activeVideo && activeVideo.id !== activeVideoId) {
      setActiveVideoId(activeVideo.id);
    }
  }, [activeVideo?.id]);

  const [activeFps, setActiveFps] = useState<number>(() => {
    return (activeVideo?.fps && activeVideo.fps > 0) ? activeVideo.fps : 30;
  });
  const activeFpsRef = useRef<number>(30);
  useEffect(() => {
    activeFpsRef.current = activeFps;
  }, [activeFps]);

  useEffect(() => {
    if (activeVideo?.fps && activeVideo.fps > 0 && Math.abs(activeVideo.fps - activeFps) > 0.05) {
      setActiveFps(activeVideo.fps);
    }
  }, [activeVideo?.id, activeVideo?.fps]);

  const frameDurationMs = 1000 / (activeFps || 30);
  const isEditingSpeedInputRef = useRef<boolean>(false);
  const [scrubSpeedMode, setScrubSpeedMode] = useState<"frame" | "time">(() => {
    const savedMode = cfgStorage.getItem("stitch_dvr_wheel_scrub_mode");
    return savedMode === "frame" || savedMode === "time" ? savedMode : "time";
  });
  const [scrubFrameCount, setScrubFrameCount] = useState<number>(() => {
    const savedFrames = parseInt(cfgStorage.getItem("stitch_dvr_wheel_scrub_frames") || "", 10);
    return Number.isFinite(savedFrames) && savedFrames >= 1 ? savedFrames : 1;
  });
  const [scrubSpeedMs, setScrubSpeedMs] = useState<number>(() => {
    const savedMode = cfgStorage.getItem("stitch_dvr_wheel_scrub_mode");
    const initFps = (activeVideo?.fps && activeVideo.fps > 0) ? activeVideo.fps : 30;
    if (savedMode === "frame") {
      const savedFrames = parseInt(cfgStorage.getItem("stitch_dvr_wheel_scrub_frames") || "", 10);
      const count = Number.isFinite(savedFrames) && savedFrames >= 1 ? savedFrames : 1;
      return count * (1000 / initFps);
    }
    const savedMs = parseFloat(cfgStorage.getItem("stitch_dvr_wheel_scrub_ms") || "");
    if (Number.isFinite(savedMs) && savedMs > 0) {
      return savedMs;
    }
    return 1000;
  });
  const [speedInputText, setSpeedInputText] = useState<string>(() => {
    const savedMode = cfgStorage.getItem("stitch_dvr_wheel_scrub_mode");
    if (savedMode === "frame") {
      const savedFrames = parseInt(cfgStorage.getItem("stitch_dvr_wheel_scrub_frames") || "", 10);
      const count = Number.isFinite(savedFrames) && savedFrames >= 1 ? savedFrames : 1;
      return `${count}f`;
    }
    const savedMs = parseFloat(cfgStorage.getItem("stitch_dvr_wheel_scrub_ms") || "");
    if (Number.isFinite(savedMs) && savedMs > 0) {
      if (savedMs >= 60000 && savedMs % 60000 === 0) return `${savedMs / 60000}m`;
      if (savedMs >= 1000 && savedMs % 1000 === 0) return `${savedMs / 1000}s`;
      if (savedMs >= 1000) return `${(savedMs / 1000).toFixed(2)}s`;
    }
    return "1s";
  });

  useEffect(() => {
    if (scrubSpeedMode === "frame") {
      const newMs = scrubFrameCount * (1000 / (activeFps || 30));
      setScrubSpeedMs(newMs);
      if (!isEditingSpeedInputRef.current) {
        setSpeedInputText(`${scrubFrameCount}f`);
      }
    } else if (!isEditingSpeedInputRef.current) {
      if (scrubSpeedMs >= 60000 && scrubSpeedMs % 60000 === 0) {
        setSpeedInputText(`${scrubSpeedMs / 60000}m`);
      } else if (scrubSpeedMs >= 1000 && scrubSpeedMs % 1000 === 0) {
        setSpeedInputText(`${scrubSpeedMs / 1000}s`);
      } else if (scrubSpeedMs < 1000) {
        const count = Math.max(1, Math.round(scrubSpeedMs / (1000 / (activeFps || 30))));
        setSpeedInputText(`${count}f`);
      } else {
        setSpeedInputText(`${(scrubSpeedMs / 1000).toFixed(2)}s`);
      }
    }
  }, [activeFps, scrubSpeedMode, scrubFrameCount, scrubSpeedMs]);

  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem("stitch_dvr_wheel_scrub_mode", scrubSpeedMode);
    cfgStorage.setItem("stitch_dvr_wheel_scrub_frames", String(scrubFrameCount));
    if (Number.isFinite(scrubSpeedMs) && scrubSpeedMs > 0) {
      cfgStorage.setItem("stitch_dvr_wheel_scrub_ms", String(scrubSpeedMs));
    }
  }, [scrubSpeedMode, scrubFrameCount, scrubSpeedMs, cfgStorage]);

  const parseCustomSpeed = (text: string): { ms: number; mode: "frame" | "time"; frames?: number } | null => {
    const cleaned = text.trim().toLowerCase();
    if (!cleaned) return null;

    const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*([fsmd])?$/);
    if (!match) return null;

    const num = parseFloat(match[1]);
    const unit = match[2];

    if (isNaN(num) || num <= 0) return null;

    if (unit === "f") {
      const frames = Math.max(1, Math.round(num));
      return { ms: frames * frameDurationMs, mode: "frame", frames };
    } else if (unit === "m") {
      return { ms: num * 60 * 1000, mode: "time" };
    } else {
      return { ms: num * 1000, mode: "time" };
    }
  };

  const formatSpeedMs = (ms: number, mode = scrubSpeedMode, frames = scrubFrameCount): string => {
    if (mode === "frame") {
      const count = frames > 0 ? frames : Math.max(1, Math.round(ms / frameDurationMs));
      return `${count}f`;
    }
    if (ms >= 60000 && ms % 60000 === 0) {
      return `${ms / 60000}m`;
    }
    if (ms >= 1000 && ms % 1000 === 0) {
      return `${ms / 1000}s`;
    }
    if (ms < 1000) {
      const count = Math.max(1, Math.round(ms / frameDurationMs));
      return `${count}f`;
    }
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const getSliderValueFromMs = (ms: number): number => {
    if (scrubSpeedMode === "time" || ms >= 1000) {
      const sec = ms / 1000;
      const val = Math.round((sec - 1) * 10 + 300);
      return Math.max(301, Math.min(890, val));
    } else {
      const frames = Math.max(1, Math.round(ms / frameDurationMs));
      const val = Math.round((frames / 30) * 300);
      return Math.max(1, Math.min(300, val));
    }
  };

  // Calculate continuous timeline map with lightweight entries & O(1) id lookup
  // (avoids spreading all 25+ VideoFile fields 100k+ times!)
  const continuousMap = useMemo(() => {
    let accumulated = 0;
    const len = sortedVideos.length;
    const blocks = new Array<VideoFile & { contigStart: number; contigEnd: number; originalVideo?: VideoFile }>(len);
    const blockById = new Map<string, VideoFile & { contigStart: number; contigEnd: number; originalVideo?: VideoFile }>();
    for (let i = 0; i < len; i++) {
      const v = sortedVideos[i];
      const start = accumulated;
      const durationMsLocal = v.duration * 1000;
      accumulated += durationMsLocal;
      const block = {
        id: v.id,
        file: v.file,
        name: v.name,
        size: v.size,
        lastModified: v.lastModified,
        startTime: v.startTime,
        duration: v.duration,
        fps: v.fps,
        excluded: v.excluded,
        rotation: v.rotation,
        contigStart: start,
        contigEnd: accumulated,
        originalVideo: v,
      } as VideoFile & { contigStart: number; contigEnd: number; originalVideo?: VideoFile };
      blocks[i] = block;
      if (v.id) blockById.set(v.id, block);
    }
    return { blocks, blockById, totalContig: accumulated };
  }, [sortedVideos]);

  const findContigBlockBinarySearch = useCallback(
    (targetContig: number) => {
      const blocks = continuousMap.blocks;
      const len = blocks.length;
      if (len === 0) return null;
      if (targetContig <= 0) return blocks[0];
      if (targetContig >= continuousMap.totalContig) return blocks[len - 1];
      let low = 0;
      let high = len - 1;
      let iter = 0;
      while (low <= high && iter++ < 64) {
        const mid = (low + high) >>> 1;
        const b = blocks[mid];
        if (targetContig >= b.contigStart && (targetContig < b.contigEnd || mid === len - 1)) {
          return b;
        }
        if (targetContig < b.contigStart) {
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }
      if (high < 0) return blocks[0];
      if (low >= len) return blocks[len - 1];
      return blocks[Math.max(0, Math.min(len - 1, high))];
    },
    [continuousMap],
  );

  const getCurrentContigTimeMs = useCallback(() => {
    if (continuousMap.totalContig === 0) return 0;
    if (activeVideo) {
      const block = continuousMap.blockById.get(activeVideo.id);
      if (block) {
        let timeInside = currentTimestamp - block.startTime;
        timeInside = Math.max(0, Math.min(timeInside, block.duration * 1000));
        return block.contigStart + timeInside;
      }
    }
    return 0;
  }, [continuousMap, activeVideo, currentTimestamp]);

  const getGlobalTimeFromContig = useCallback((targetContig: number) => {
    const block = findContigBlockBinarySearch(targetContig);
    if (!block) return null;
    const timeInside = targetContig - block.contigStart;
    return block.startTime + timeInside;
  }, [findContigBlockBinarySearch]);

  const [videoLoadRequest, requestVideoLoad] = useReducer((n: number) => n + 1, 0);
  const lastManualScrubTimeRef = useRef<number | null>(null);
  const lastManualScrubSetTimeRef = useRef<number>(0);
  const pendingManualSeekRef = useRef<boolean>(false);
  const isWheelScrubbingActiveRef = useRef<boolean>(false);
  const wheelScrubTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const pendingJumpRef = useRef<{
    timestamp: number;
    videoId?: string;
    videoName?: string;
    offsetSec?: number;
    reqId: string | number;
    requestedAt: number;
    autoPlay?: boolean;
    fromSearch?: boolean;
  } | null>(null);

  const pendingVideoSeekRef = useRef<{
    videoId: string;
    targetTime: number;
    reqId: string | number;
    autoPlay: boolean;
    applied: boolean;
  } | null>(null);

  const seekVerificationTimerRef = useRef<any>(null);
  const searchPlaybackRef = useRef<{ active: boolean; videoId: string } | null>(null);

  // Watch History Tracking (> 2 seconds of actual playback)
  const watchPlaybackMsRef = useRef<number>(0);
  const watchRecordedRef = useRef<boolean>(false);
  const currentWatchCandidateRef = useRef<{
    video: VideoFile;
    timestamp: number;
    fromSearch?: boolean;
  } | null>(null);

  const setLastManualScrubTime = useCallback((time: number | null) => {
    lastManualScrubTimeRef.current = time;
    lastManualScrubSetTimeRef.current = time !== null ? performance.now() : 0;
    if (time !== null) {
      searchPlaybackRef.current = null;
      pendingManualSeekRef.current = true;
      pendingVideoSeekRef.current = null;
      pendingJumpRef.current = null;
      if (seekVerificationTimerRef.current) {
        clearTimeout(seekVerificationTimerRef.current);
        seekVerificationTimerRef.current = null;
      }
      watchPlaybackMsRef.current = 0;
      watchRecordedRef.current = false;
      if (currentWatchCandidateRef.current) {
        currentWatchCandidateRef.current.timestamp = time;
      }
    }
  }, []);

  // Settings changed elsewhere reach a locked player once it is unlocked.
  const isLockedByUser = usePlayerLocked(cfgStorage.isMapPlayer ? "map" : "main");
  const [liveEngineOptionsSeq, setEngineOptionsSeq] = useState(0);
  const engineOptionsSeq = useFrozenWhile(isLockedByUser, liveEngineOptionsSeq);
  useEffect(() => {
    const handleUpdate = () => setEngineOptionsSeq((prev) => prev + 1);
    window.addEventListener("engine-options-changed", handleUpdate);
    return () =>
      window.removeEventListener("engine-options-changed", handleUpdate);
  }, []);

  const coreTimelineConstruction = useMemo(() => {
    return cfgStorage.getItem("stitch_dvr_core_timeline") !== "false";
  }, [engineOptionsSeq, cfgStorage]);

  const corePlaybackSyncing = useMemo(() => {
    return cfgStorage.getItem("stitch_dvr_core_sync") !== "false";
  }, [engineOptionsSeq, cfgStorage]);

  const hoverPreviewEn = useMemo(() => {
    return cfgStorage.getItem("stitch_dvr_hover_preview_en") !== "false";
  }, [engineOptionsSeq, cfgStorage]);

  const [livePerfSettings, setPerfSettings] = useState<VideoPerformanceSettings>(() =>
    getPerformanceSettings(),
  );
  const perfSettings = useFrozenWhile(isLockedByUser, livePerfSettings);
  const perfSettingsRef = useRef<VideoPerformanceSettings>(perfSettings);
  perfSettingsRef.current = perfSettings;
  const [fsAutoWakeActive, setFsAutoWakeActive] = useState<boolean>(false);
  const [decoderState, setDecoderState] = useState<DecoderRuntimeState>(() =>
    decoderSwitchEngine.getState(),
  );
  const decoderStateRef = useRef<DecoderRuntimeState>(decoderState);
  decoderStateRef.current = decoderState;
  const [isResourceMonitorOpen, setIsResourceMonitorOpen] = useState<boolean>(false);
  const [resourceMonitorBounds, setResourceMonitorBounds] = useState<OverlayBounds | null>(null);
  const [isLocationTextOpen, setIsLocationTextOpen] = useState(
    () => cfgStorage.getItem("stitch_dvr_hud_loc_open") === "true",
  );
  const [isLocationMenuOpen, setIsLocationMenuOpen] = useState(false);
  const toggleLocationText = (isOpen: boolean) => {
    setIsLocationTextOpen(isOpen);
    setIsLocationMenuOpen(false);
    cfgStorage.setItem("stitch_dvr_hud_loc_open", String(isOpen));
  };
  const [isMinimapOpen, setIsMinimapOpen] = useState<boolean>(() => {
    try {
      return cfgStorage.getItem("stitch_dvr_player_minimap_open") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    try {
      cfgStorage.setItem("stitch_dvr_player_minimap_open", String(isMinimapOpen));
    } catch {
      // ignore
    }
  }, [isMinimapOpen, cfgStorage]);

  useEffect(() => {
    const unsub = decoderSwitchEngine.subscribe(setDecoderState);
    const onOpenMonitor = () => setIsResourceMonitorOpen(true);
    window.addEventListener("stitch-open-resource-monitor", onOpenMonitor);
    return () => {
      unsub();
      window.removeEventListener("stitch-open-resource-monitor", onOpenMonitor);
    };
  }, []);

  const handleManualDecoderOverride = useCallback((engine: DecoderEngine) => {
    decoderSwitchEngine.manualOverride(engine);
    savePerformanceSettings({
      hardwareAccelerationMode: engine === "cpu" ? "software" : "hardware",
    });
    reportDiagnostic(
      "INFO",
      "PERF",
      `[DECODER-OVERRIDE] User forced ${engine.toUpperCase()} decoding from player controls.`,
    );
    showAppToast(
      `Decoder locked to ${engine.toUpperCase()} (${engine === "cpu" ? "Software / GPU offload" : "Hardware"})`,
      "info",
    );
  }, []);

  const handleResumeAutoDecoder = useCallback(() => {
    decoderSwitchEngine.resumeAutoMode();
    savePerformanceSettings({ hardwareAccelerationMode: "auto" });
    reportDiagnostic(
      "INFO",
      "PERF",
      `[DECODER-AUTO] Returned to Auto (Smart Switch) decoding mode.`,
    );
    showAppToast("Decoder set to Auto (Smart Switch)", "info");
  }, []);

  const desktopOverridesAllowed = useMemo(
    () => detectRuntimeEnvironment().desktopOverridesAllowed,
    [],
  );
  const effectiveHwAccel =
    decoderState.activeEngine === "cpu"
      ? false
      : desktopOverridesAllowed
        ? perfSettings.hardwareAccelerationMode !== "software"
        : true;

  const [detectedRefreshRateHz, setDetectedRefreshRateHz] = useState<number | null>(() => {
    const cached = getCachedPerformanceCapabilities()?.displayRefreshRateHz;
    return cached ?? getStoredDetectedRefreshRateHz();
  });

  useEffect(() => {
    const onPerfChanged = (e: Event) => {
      const detail = (e as CustomEvent<VideoPerformanceSettings>)?.detail;
      setPerfSettings(detail || getPerformanceSettings());
    };
    const onCapsChanged = (e: Event) => {
      const detail = (e as CustomEvent<EnvironmentPerformanceCapabilities>)?.detail;
      const hz = detail?.displayRefreshRateHz ?? getStoredDetectedRefreshRateHz();
      if (hz) setDetectedRefreshRateHz(hz);
    };
    window.addEventListener(PERFORMANCE_SETTINGS_EVENT, onPerfChanged);
    window.addEventListener(PERFORMANCE_CAPABILITIES_EVENT, onCapsChanged);
    return () => {
      window.removeEventListener(PERFORMANCE_SETTINGS_EVENT, onPerfChanged);
      window.removeEventListener(PERFORMANCE_CAPABILITIES_EVENT, onCapsChanged);
    };
  }, []);

  const [liquidFlowJob, setLiquidFlowJob] = useState<LiquidFlowProgressInfo | null>(null);
  const liquidFlowJobRef = useRef<LiquidFlowProgressInfo | null>(null);
  liquidFlowJobRef.current = liquidFlowJob;
  const [isLiquidFlowProgressDismissed, setIsLiquidFlowProgressDismissed] =
    useState<boolean>(false);
  const lastProgressJobKeyRef = useRef<string | null>(null);
  const [fastFlowStats, setFastFlowStats] = useState<FastFlowTelemetryInfo | null>(null);
  const [isLiquidFlowMenuOpen, setIsLiquidFlowMenuOpen] = useState<boolean>(false);
  const liquidFlowMenuRef = useRef<HTMLDivElement | null>(null);
  const [isRifeExportModalOpen, setIsRifeExportModalOpen] = useState<boolean>(false);
  const rifeQueueSnapshot = useRifeExportQueue();
  const [liquidFlowFallbackReason, setLiquidFlowFallbackReason] = useState<string | null>(null);
  const [liquidFlowApplied, setLiquidFlowApplied] = useState<{
    videoId: string;
    targetFps: number;
    gpuIndex: number;
    cachedPath: string;
  } | null>(null);
  const [completedRifeByVideoId, setCompletedRifeByVideoId] = useState<
    Record<string, { targetFps: number; cachedPath: string; sourceFps?: number }>
  >({});
  const [rifeOriginalBypassedIds, setRifeOriginalBypassedIds] = useState<
    Record<string, boolean>
  >({});
  const liquidFlowAppliedRef = useRef<{
    videoId: string;
    targetFps: number;
    gpuIndex: number;
    cachedPath: string;
  } | null>(null);
  const liquidFlowCancelledKeysRef = useRef<Set<string>>(new Set());
  const liquidFlowCompletedPathsRef = useRef<Map<string, string>>(new Map());
  const rifeBeforeVideoRef = useRef<HTMLVideoElement | null>(null);
  const rifeBeforeBlobUrlRef = useRef<string | null>(null);
  const [rifeBeforeReadyTick, setRifeBeforeReadyTick] = useState(0);
  const playbackRateRef = useRef<number>(1);
  const volumeRef = useRef<number>(1);

  useEffect(() => {
    const onCacheCleared = () => {
      liquidFlowCompletedPathsRef.current.clear();
      liquidFlowCancelledKeysRef.current.clear();
      liquidFlowAppliedRef.current = null;
      lastProgressJobKeyRef.current = null;
      setLiquidFlowApplied(null);
      setCompletedRifeByVideoId({});
      setRifeOriginalBypassedIds({});
      setIsLiquidFlowProgressDismissed(false);
    };
    window.addEventListener("stitch-liquidflow-cache-cleared", onCacheCleared);
    return () =>
      window.removeEventListener("stitch-liquidflow-cache-cleared", onCacheCleared);
  }, []);

  useEffect(() => {
    const onReopen = () => setIsLiquidFlowProgressDismissed(false);
    window.addEventListener("stitch-reopen-liquidflow-progress", onReopen);
    return () =>
      window.removeEventListener("stitch-reopen-liquidflow-progress", onReopen);
  }, []);

  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef<boolean>(false);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const autoplayDelayRef = useRef<number>(Math.max(0, autoplayDelay || 0));
  autoplayDelayRef.current = Math.max(0, autoplayDelay || 0);
  const preloadBufferRef = useRef<string>(preloadBuffer || "balanced");
  preloadBufferRef.current = preloadBuffer || "balanced";

  const gapHoldRef = useRef<{
    fromVideoId: string;
    nextVideo: VideoFile;
    endsAt: number;
  } | null>(null);

  const clearGapHold = useCallback(() => {
    gapHoldRef.current = null;
  }, []);

  useEffect(() => {
    if (!isPlaying) {
      gapHoldRef.current = null;
    }
  }, [isPlaying]);

  const [playbackIndicator, setPlaybackIndicator] = useState<"play" | "pause" | null>(null);
  const playbackIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const prevIsPlayingRef = useRef(isPlaying);
  const [isRepeatingActiveVideo, setIsRepeatingActiveVideo] = useState(false);
  const wasPlayingRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isActive) {
      wasPlayingRef.current = isPlaying;
      setIsPlaying(false);
      if (videoRef1.current) {
        try {
          videoRef1.current.pause();
        } catch (e) {}
      }
      if (videoRef2.current) {
        try {
          videoRef2.current.pause();
        } catch (e) {}
      }
      if (swapTimeoutRef.current) {
        clearTimeout(swapTimeoutRef.current);
        swapTimeoutRef.current = null;
      }
    } else {
      // Resuming or returning to Player view
      if (activeVideo && !isPhoto(activeVideo.file as any)) {
        const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
        if (activeEl && activeEl.dataset.videoId === activeVideo.id && activeEl.readyState >= 1) {
          const baseOffset = (activeVideo as any).flagStartOffsetSec || 0;
          const expectedOffsetSec = baseOffset + Math.max(0, (currentTimestamp - activeVideo.startTime) / 1000);
          if (Math.abs(activeEl.currentTime - expectedOffsetSec) > 0.25) {
            activeEl.currentTime = expectedOffsetSec;
          }
        }
      }
      if (wasPlayingRef.current && !pendingJumpRef.current && !startPaused) {
        setIsPlaying(true);
        wasPlayingRef.current = false;
        const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
        if (activeEl && activeEl.dataset.videoId === activeVideo?.id) {
          activeEl.play().catch(() => {});
        }
      } else {
        wasPlayingRef.current = false;
      }
    }
  }, [isActive]);

  const [playbackRate, setPlaybackRate] = useState(1);
  const [internalVolume, setInternalVolume] = useState(() => {
    return externalVolume !== undefined ? externalVolume : 1;
  });
  const volume = externalVolume !== undefined ? externalVolume : internalVolume;

  const setVolume = useCallback(
    (action: number | ((prev: number) => number)) => {
      const nextVol =
        typeof action === "function" ? action(volume) : action;
      const clamped = Math.max(0, Math.min(1, nextVol));
      setInternalVolume(clamped);
      if (onVolumeChange) {
        onVolumeChange(clamped);
      }
    },
    [volume, onVolumeChange],
  );
  const [rotation, setRotation] = useState(0);
  const [codecWarning, setCodecWarning] = useState<boolean>(false);
  const [streamProbeInfo, setStreamProbeInfo] = useState<VideoStreamProbeResult | null>(null);
  const activeStreamProbeRef = useRef<{ videoId: string; probe: VideoStreamProbeResult | null } | null>(null);
  const [streamHealthWarning, setStreamHealthWarning] = useState<{
    videoId: string;
    title: string;
    details: string;
    probe: VideoStreamProbeResult | null;
  } | null>(null);
  const [webglSurfaceBypassed, setWebglSurfaceBypassed] = useState<boolean>(false);
  const [passthroughBackoffVideoId, setPassthroughBackoffVideoId] = useState<string | null>(null);
  /** The clip that waits for its repaired copy. */
  const repairWaitingIdRef = useRef<string | null>(null);
  const streamRetryAttemptRef = useRef<{ videoId: string; attempt: number }>({ videoId: "", attempt: 0 });
  const hasVerifiedVideoFramesRef = useRef<boolean>(false);
  const zeroFrameCheckStartRef = useRef<{ videoId: string; mediaTime: number; wallTime: number }>({
    videoId: "",
    mediaTime: -1,
    wallTime: 0,
  });
  const streamVerifyTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Real-time WebGL Picture Mode & Video Adjustments State
  const initialPictureState = useMemo(() => loadPictureModesState(), []);
  const [picturePresets, setPicturePresets] = useState<PictureModePreset[]>(
    initialPictureState.presets,
  );
  const [activePictureModeId, setActivePictureModeId] = useState<string>(
    initialPictureState.activeModeId,
  );
  const [splitScreen, setSplitScreen] = useState<SplitScreenState>(() =>
    loadSplitScreenState(),
  );
  const [isPicturePopoverOpen, setIsPicturePopoverOpen] = useState(false);
  const [isAdvancedStudioOpen, setIsAdvancedStudioOpen] = useState(false);
  const [isOriginalBypass, setIsOriginalBypass] = useState(false);
  const [webglAvailable, setWebglAvailable] = useState(true);

  // Closed Captions & Subtitle Workstation (CC)
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleWorkstationSettings>(() =>
    loadSubtitleSettings(),
  );
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
  const [embeddedSubtitleMetas, setEmbeddedSubtitleMetas] = useState<EmbeddedSubtitleMeta[]>([]);
  const [loadingSubtitleStreamIdx, setLoadingSubtitleStreamIdx] = useState<number | null>(null);
  const [activeSubtitleTrackId, setActiveSubtitleTrackId] = useState<string | null>(null);
  const [isSubtitlePopoverOpen, setIsSubtitlePopoverOpen] = useState(false);
  const subtitleStyleWindow = useToolWindow(SUBTITLE_STYLE_WINDOW, !cfgStorage.isMapPlayer);
  const [isDetachedCaptionsOpen, setIsDetachedCaptionsOpen] = useState(
    () =>
      !cfgStorage.isMapPlayer &&
      getLastStateConfig().restoreFullWorkspaceState &&
      safeLocalStorage.getItem("stitch_dvr_captions_window_open") === "1",
  );
  useEffect(() => {
    if (cfgStorage.isMapPlayer) return;
    safeLocalStorage.setItem("stitch_dvr_captions_window_open", isDetachedCaptionsOpen ? "1" : "0");
  }, [isDetachedCaptionsOpen]);
  const [subtitleMediaTimeSec, setSubtitleMediaTimeSec] = useState(0);
  const [isWhisperRunning, setIsWhisperRunning] = useState(false);
  const [whisperMessage, setWhisperMessage] = useState<string | null>(null);
  const [audioTracks, setAudioTracks] = useState<AudioTrackInfo[]>([]);
  const [activeAudioTrackId, setActiveAudioTrackId] = useState<string | null>(null);
  const [isAudioExtracting, setIsAudioExtracting] = useState(false);
  const [audioStatusMessage, setAudioStatusMessage] = useState<string | null>(null);
  const [extractedAudioUrl, setExtractedAudioUrl] = useState<string | null>(null);
  const [isMediaTracksLoading, setIsMediaTracksLoading] = useState(false);
  const lastSubtitleScanKeyRef = useRef<string>("");
  const lastTrackVideoIdRef = useRef<string>("");
  const companionAudioRef = useRef<HTMLAudioElement | null>(null);
  const useCompanionAudioRef = useRef<boolean>(false);
  useCompanionAudioRef.current = Boolean(extractedAudioUrl);

  const resolveActiveMediaPath = useCallback((video: VideoFile | null | undefined): string => {
    if (!video) return "";
    return String(
      video.absolutePath ||
        (video as any).path ||
        (video.file as any)?.__tauriPath ||
        (video.file as any)?.absolutePath ||
        (video.file as any)?.nativePath ||
        (video.file as any)?.path ||
        "",
    ).trim();
  }, []);

  const lastEmittedSubtitleSettingsRef = useRef<SubtitleWorkstationSettings | null>(null);

  const subtitleSettingsRef = useRef(subtitleSettings);

  const updateSubtitleSettings = useCallback(
    (updater: (prev: SubtitleWorkstationSettings) => SubtitleWorkstationSettings) => {
      const next = updater(subtitleSettingsRef.current);
      subtitleSettingsRef.current = next;
      lastEmittedSubtitleSettingsRef.current = next;
      setSubtitleSettings(next);
      saveSubtitleSettings(next);
    },
    [],
  );

  useEffect(() => {
    const onSettingsChanged = (event: Event) => {
      const custom = event as CustomEvent<SubtitleWorkstationSettings>;
      const detail = custom?.detail;
      if (!detail || detail === lastEmittedSubtitleSettingsRef.current) return;
      if (isLockedByUser) {
        missed = detail;
        return;
      }
      subtitleSettingsRef.current = detail;
      setSubtitleSettings(detail);
    };
    let missed: SubtitleWorkstationSettings | null = null;
    window.addEventListener(SUBTITLE_SETTINGS_EVENT, onSettingsChanged);
    return () => {
      window.removeEventListener(SUBTITLE_SETTINGS_EVENT, onSettingsChanged);
      if (missed) {
        subtitleSettingsRef.current = missed;
        setSubtitleSettings(missed);
      }
    };
  }, [isLockedByUser]);

  // KinetiField™ Spatial Audio Engine (10-Band EQ, 3D Stage, 8D HRTF, Boosts & Live Waveform)
  const [audioDspSettings, setAudioDspSettings] = useState<AudioDspSettings>(() =>
    loadAudioDspSettings(),
  );
  const audioEqWindow = useToolWindow(AUDIO_EQ_WINDOW, !cfgStorage.isMapPlayer);
  const isAudioStudioOpen = audioEqWindow.state !== null;
  const shouldAttachAudioDspRef = useRef(false);
  shouldAttachAudioDspRef.current =
    audioDspSettings.eqEnabled || audioDspSettings.waveformVisible || isAudioStudioOpen;
  const audioDspSaveTimerRef = useRef<number | null>(null);
  const pendingAudioDspSaveRef = useRef<AudioDspSettings | null>(null);
  const audioDelayMsRef = useRef(subtitleSettings.audioDelayMs || 0);
  audioDelayMsRef.current = subtitleSettings.audioDelayMs || 0;
  const lastCompanionSeekAtRef = useRef(0);
  const companionVideoStallRef = useRef<{ startMs: number; lastTime: number }>({
    startMs: 0,
    lastTime: -1,
  });

  const updateAudioDspSettings = useCallback(
    (updater: AudioDspSettings | ((prev: AudioDspSettings) => AudioDspSettings)) => {
      setAudioDspSettings((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        // Apply DSP changes immediately for responsive audio, debounce synchronous localStorage writes
        kinetiFieldEngine.applySettings(next);
        pendingAudioDspSaveRef.current = next;
        if (audioDspSaveTimerRef.current !== null) {
          window.clearTimeout(audioDspSaveTimerRef.current);
        }
        audioDspSaveTimerRef.current = window.setTimeout(() => {
          audioDspSaveTimerRef.current = null;
          if (pendingAudioDspSaveRef.current) {
            saveAudioDspSettings(pendingAudioDspSaveRef.current);
            pendingAudioDspSaveRef.current = null;
          }
        }, 180);
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (audioDspSaveTimerRef.current !== null) {
        window.clearTimeout(audioDspSaveTimerRef.current);
        audioDspSaveTimerRef.current = null;
      }
      if (pendingAudioDspSaveRef.current) {
        saveAudioDspSettings(pendingAudioDspSaveRef.current);
        pendingAudioDspSaveRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    kinetiFieldEngine.applySettings(audioDspSettings);
  }, [audioDspSettings]);

  // Reset per-file embedded audio/subtitle tracks when active clip changes
  useEffect(() => {
    const vidId = activeVideo?.id || "";
    if (vidId && lastTrackVideoIdRef.current !== vidId) {
      lastTrackVideoIdRef.current = vidId;
      setExtractedAudioUrl(null);
      setActiveAudioTrackId(null);
      setAudioStatusMessage(null);
      setAudioTracks([]);
      setEmbeddedSubtitleMetas([]);
      setSubtitleTracks((prev) => prev.filter((t) => t.source === "imported"));
      setActiveSubtitleTrackId((prevId) => (prevId && prevId.startsWith("imported:") ? prevId : null));
    }
  }, [activeVideo?.id]);

  const handleImportSubtitleFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const imported: SubtitleTrack[] = [];
      for (const file of list) {
        if (!isSupportedSubtitleFileName(file.name)) continue;
        try {
          const text = decodeSubtitleBytes(await file.arrayBuffer());
          const { format, cues } = parseSubtitleFile(file.name, text);
          if (cues.length === 0) continue;
          const lang = guessSubtitleLanguage(file.name, cues);
          imported.push({
            id: `imported:${file.name}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
            label: file.name,
            language: lang.label,
            format,
            source: "imported",
            mediaStem: activeVideo?.name ? getMediaStem(activeVideo.name) : undefined,
            cues,
          });
        } catch {
          // ignore unreadable subtitle files
        }
      }
      if (imported.length > 0) {
        setSubtitleTracks((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          return [...prev, ...imported.filter((t) => !existingIds.has(t.id))];
        });
        setActiveSubtitleTrackId(imported[0].id);
        updateSubtitleSettings((prev) => ({ ...prev, enabled: true }));
      }
    },
    [activeVideo?.name, updateSubtitleSettings],
  );

  const isCaptionBtnHoveredRef = useRef(false);
  const subtitleScanInFlightKeyRef = useRef<string | null>(null);

  const scanLocalSubtitlesForActiveVideo = useCallback(
    async (force = false, highPriority = false) => {
      if (!activeVideo || isPhoto(activeVideo.file as any) || activeVideo.isYouTube) return;
      const mediaPath = resolveActiveMediaPath(activeVideo);
      const scanKey = `${activeVideo.id}::${mediaPath}`;
      if (!force && lastSubtitleScanKeyRef.current === scanKey) {
        if (highPriority) {
          void setCaptionPriorityBoost(true);
        }
        return;
      }
      if (!force && subtitleScanInFlightKeyRef.current === scanKey) {
        if (highPriority) {
          void setCaptionPriorityBoost(true);
        }
        return;
      }
      lastSubtitleScanKeyRef.current = scanKey;
      subtitleScanInFlightKeyRef.current = scanKey;

      if (highPriority) {
        void setCaptionPriorityBoost(true);
      }

      // Always check native HTMLMediaElement.audioTracks as well
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      const nativeAudio = readNativeAudioTracks(activeEl);
      if (nativeAudio.length > 0) {
        setAudioTracks(nativeAudio);
      }

      if (!mediaPath) {
        subtitleScanInFlightKeyRef.current = null;
        return;
      }

      setIsMediaTracksLoading(true);
      try {
        // Step 1: Fast sidecar discovery + lightweight header probe run first so tracks appear immediately
        const sidecarsPromise = discoverLocalSubtitlesForMedia(mediaPath).then((sidecars) => {
          if (sidecars.length > 0) {
            setSubtitleTracks((prev) => {
              const keep = prev.filter((t) => t.source !== "sidecar");
              const seen = new Set(keep.map((t) => t.id));
              return [...keep, ...sidecars.filter((t) => !seen.has(t.id))];
            });
            setActiveSubtitleTrackId((prevId) => {
              if (prevId) return prevId;
              const pref = subtitleSettings.preferredLanguage.toLowerCase();
              const match =
                sidecars.find((t) => t.language.toLowerCase().includes(pref)) ||
                sidecars.find((t) => t.isDefault);
              return (match || sidecars[0]).id;
            });
          }
          return sidecars;
        });

        const probePromise = probeMediaTracks(mediaPath).then((probeRes) => {
          if (probeRes.audioTracks.length > 0) {
            setAudioTracks(probeRes.audioTracks);
          } else if (nativeAudio.length > 0) {
            setAudioTracks(nativeAudio);
          }
          setEmbeddedSubtitleMetas(probeRes.subtitleMetas);
          return probeRes;
        });

        // Step 2: Single-pass cached extraction runs right alongside (already boosted to HIGH priority when hovered)
        const embeddedPromise = probeEmbeddedSubtitlesForMedia(mediaPath);

        const [sidecars, probeRes, embedded] = await Promise.all([
          sidecarsPromise,
          probePromise,
          embeddedPromise,
        ]);

        // Enrich extracted subtitle tracks with default/forced/title metadata
        const metaByIdx = new Map(probeRes.subtitleMetas.map((m) => [m.streamIndex, m]));
        const enrichedEmbedded = embedded.map((t) => {
          const meta = t.streamIndex !== undefined ? metaByIdx.get(t.streamIndex) : undefined;
          if (!meta) return t;
          return {
            ...t,
            label: meta.title || t.label,
            language: meta.language || t.language,
            isDefault: meta.isDefault,
          };
        });

        const discovered = [...sidecars, ...enrichedEmbedded];
        if (discovered.length > 0) {
          setSubtitleTracks((prev) => {
            const importedKeep = prev.filter((t) => t.source === "imported" || t.source === "whisper");
            const seen = new Set(importedKeep.map((t) => t.id));
            return [...importedKeep, ...discovered.filter((t) => !seen.has(t.id))];
          });
          setActiveSubtitleTrackId((prevId) => {
            if (prevId) return prevId;
            const pref = subtitleSettings.preferredLanguage.toLowerCase();
            const match =
              discovered.find((t) => t.language.toLowerCase().includes(pref)) ||
              discovered.find((t) => t.isDefault);
            return (match || discovered[0]).id;
          });
        }
      } finally {
        if (subtitleScanInFlightKeyRef.current === scanKey) {
          subtitleScanInFlightKeyRef.current = null;
        }
        setIsMediaTracksLoading(false);
      }
    },
    [activeVideo, resolveActiveMediaPath, subtitleSettings.preferredLanguage],
  );

  // Release HIGH_PRIORITY_CLASS caption boost cleanly once hover/popover/loading all finish
  useEffect(() => {
    const stillActive =
      isCaptionBtnHoveredRef.current ||
      isSubtitlePopoverOpen ||
      isMediaTracksLoading ||
      loadingSubtitleStreamIdx !== null;
    if (!stillActive) {
      void setCaptionPriorityBoost(false);
    } else if (isSubtitlePopoverOpen || loadingSubtitleStreamIdx !== null) {
      void setCaptionPriorityBoost(true);
    }
  }, [isSubtitlePopoverOpen, isMediaTracksLoading, loadingSubtitleStreamIdx]);

  const handleLoadEmbeddedSubtitle = useCallback(
    async (meta: EmbeddedSubtitleMeta) => {
      if (meta.isBitmap) return;
      const mediaPath = resolveActiveMediaPath(activeVideo);
      if (!mediaPath) return;
      setLoadingSubtitleStreamIdx(meta.streamIndex);
      try {
        const track = await extractSingleEmbeddedSubtitle(mediaPath, meta);
        if (track) {
          setSubtitleTracks((prev) => {
            const exists = prev.some((t) => t.id === track.id);
            return exists ? prev : [...prev, track];
          });
          setActiveSubtitleTrackId(track.id);
          updateSubtitleSettings((prev) => ({ ...prev, enabled: true }));
        }
      } finally {
        setLoadingSubtitleStreamIdx(null);
      }
    },
    [activeVideo, resolveActiveMediaPath, updateSubtitleSettings],
  );

  const handleSelectAudioTrack = useCallback(
    async (track: AudioTrackInfo | null) => {
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      setAudioStatusMessage(null);

      if (!track) {
        setActiveAudioTrackId(null);
        setExtractedAudioUrl(null);
        if (activeEl) {
          const nativeList = (activeEl as any).audioTracks;
          if (nativeList && typeof nativeList.length === "number") {
            for (let i = 0; i < nativeList.length; i++) {
              nativeList[i].enabled = i === 0;
            }
          }
          activeEl.muted = volume === 0;
          activeEl.volume = volume;
        }
        return;
      }

      // First try native HTMLMediaElement.audioTracks switching (zero latency when supported by WebView2/browser)
      const nativeList = activeEl ? (activeEl as any).audioTracks : null;
      if (
        nativeList &&
        typeof nativeList.length === "number" &&
        nativeList.length > track.audioOrdinal
      ) {
        for (let i = 0; i < nativeList.length; i++) {
          nativeList[i].enabled = i === track.audioOrdinal;
        }
        setActiveAudioTrackId(track.id);
        setExtractedAudioUrl(null);
        if (activeEl) {
          activeEl.muted = volume === 0;
          activeEl.volume = volume;
        }
        return;
      }

      // Otherwise use desktop Tauri FFmpeg audio track extraction -> synced companion <audio>
      if (track.source === "embedded" && track.streamIndex !== undefined) {
        const mediaPath = resolveActiveMediaPath(activeVideo);
        if (!mediaPath) {
          setAudioStatusMessage("No local file path available for this clip.");
          return;
        }
        setIsAudioExtracting(true);
        setAudioStatusMessage("Extracting embedded audio track via FFmpeg (cached for future plays)…");
        try {
          const res = await extractEmbeddedAudioTrack(mediaPath, track.streamIndex);
          if (!res.ok || !res.path) {
            setAudioStatusMessage(res.error || "Unable to extract audio track.");
            return;
          }
          const srcUrl = convertNativeFileSrc(res.path);
          setActiveAudioTrackId(track.id);
          setExtractedAudioUrl(srcUrl);
          setAudioStatusMessage(
            res.cached
              ? `Playing cached embedded track: ${track.title}`
              : `Switched to embedded track: ${track.title}`,
          );
          if (activeEl) {
            activeEl.muted = true;
          }
        } finally {
          setIsAudioExtracting(false);
        }
      }
    },
    [activeVideo, resolveActiveMediaPath, volume],
  );

  useEffect(() => {
    if (!subtitleSettings.autoDiscoverLocal || !isActive || !activeVideo) return;
    const timer = window.setTimeout(() => {
      void scanLocalSubtitlesForActiveVideo(false);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activeVideo?.id, isActive, subtitleSettings.autoDiscoverLocal, scanLocalSubtitlesForActiveVideo]);

  // Keep adaptive/extracted companion <audio> smoothly synced with the active <video> element.
  // Uses gentle playbackRate nudging for small drift and a stall grace window instead of
  // aggressive 120ms hard-seeking, which caused choppy stuttering on YouTube adaptive streams.
  useEffect(() => {
    const audioEl = companionAudioRef.current;
    if (!extractedAudioUrl || !audioEl) return;

    // Keep voice pitch natural during minor drift-correction rate nudges
    try {
      audioEl.preservesPitch = true;
      (audioEl as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
    } catch {
      // ignore if unsupported
    }

    const seekAudioSafely = (targetTime: number, nowMs: number, force = false) => {
      if (!Number.isFinite(targetTime) || targetTime < 0) return;
      if (!force && nowMs - lastCompanionSeekAtRef.current < 650) return;
      if (audioEl.readyState < 1 || audioEl.seeking) return;
      lastCompanionSeekAtRef.current = nowMs;
      try {
        audioEl.currentTime = targetTime;
      } catch {
        // ignore seek errors before metadata is ready
      }
    };

    const syncCompanionAudio = (fromSeeked = false) => {
      const videoEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      if (!videoEl) return;
      const nowMs = performance.now();
      videoEl.muted = true;
      const curVol = volumeRef.current;
      audioEl.volume = curVol;
      audioEl.muted = curVol === 0;

      const baseRate = Number.isFinite(videoEl.playbackRate) && videoEl.playbackRate > 0 ? videoEl.playbackRate : 1;

      if (videoEl.paused || videoEl.ended || !isPlaying || !isActive) {
        companionVideoStallRef.current.startMs = 0;
        if (!audioEl.paused) audioEl.pause();
        if (Math.abs(audioEl.playbackRate - baseRate) > 0.005) {
          audioEl.playbackRate = baseRate;
        }
        return;
      }

      const targetTime = Math.max(0, videoEl.currentTime - (audioDelayMsRef.current || 0) / 1000);

      // While video is actively seeking, hold audio steady and do a single clean snap on seeked
      if (videoEl.seeking) {
        if (!audioEl.paused) audioEl.pause();
        return;
      }

      // Grace window for transient readyState<=2 blips (e.g. 4K VP9 frame hitches):
      // do not chop/pause audio immediately; only pause if video truly stops advancing for >= 700ms.
      const vTime = videoEl.currentTime;
      if (videoEl.readyState < 3) {
        const st = companionVideoStallRef.current;
        if (st.startMs === 0 || Math.abs(vTime - st.lastTime) > 0.02) {
          st.startMs = nowMs;
          st.lastTime = vTime;
        } else if (nowMs - st.startMs >= 700) {
          if (!audioEl.paused) audioEl.pause();
          return;
        }
      } else {
        companionVideoStallRef.current.startMs = 0;
        companionVideoStallRef.current.lastTime = vTime;
      }

      const drift = Number.isFinite(targetTime) ? audioEl.currentTime - targetTime : 0;
      const absDrift = Math.abs(drift);

      if (fromSeeked && absDrift > 0.2) {
        seekAudioSafely(targetTime, nowMs, true);
        if (Math.abs(audioEl.playbackRate - baseRate) > 0.005) {
          audioEl.playbackRate = baseRate;
        }
      } else if (absDrift > 0.7) {
        // Large real desync: single rate-limited hard seek
        seekAudioSafely(targetTime, nowMs, false);
        if (Math.abs(audioEl.playbackRate - baseRate) > 0.005) {
          audioEl.playbackRate = baseRate;
        }
      } else if (absDrift > 0.12) {
        // Smooth drift convergence with zero audible clicks or cuts
        const nudge = absDrift > 0.3 ? 0.045 : 0.02;
        const desiredRate = Math.max(0.25, Math.min(4, baseRate * (drift > 0 ? 1 - nudge : 1 + nudge)));
        if (Math.abs(audioEl.playbackRate - desiredRate) > 0.005) {
          audioEl.playbackRate = desiredRate;
        }
      } else if (Math.abs(audioEl.playbackRate - baseRate) > 0.005) {
        audioEl.playbackRate = baseRate;
      }

      if (audioEl.paused && !audioEl.seeking) {
        void audioEl.play().catch(() => {});
      }
    };

    const onVideoSeeked = () => syncCompanionAudio(true);
    const onVideoPlayOrRate = () => syncCompanionAudio(false);
    const onVideoPause = () => {
      if (!audioEl.paused) audioEl.pause();
    };

    const v1 = videoRef1.current;
    const v2 = videoRef2.current;
    for (const v of [v1, v2]) {
      if (!v) continue;
      v.addEventListener("seeked", onVideoSeeked);
      v.addEventListener("playing", onVideoPlayOrRate);
      v.addEventListener("ratechange", onVideoPlayOrRate);
      v.addEventListener("pause", onVideoPause);
    }

    syncCompanionAudio(false);
    const timer = window.setInterval(() => syncCompanionAudio(false), isPlaying ? 250 : 400);
    return () => {
      window.clearInterval(timer);
      for (const v of [v1, v2]) {
        if (!v) continue;
        v.removeEventListener("seeked", onVideoSeeked);
        v.removeEventListener("playing", onVideoPlayOrRate);
        v.removeEventListener("ratechange", onVideoPlayOrRate);
        v.removeEventListener("pause", onVideoPause);
      }
    };
  }, [extractedAudioUrl, isPlaying, isActive, activeVideo?.id]);

  // Allow dragging and dropping local subtitle files directly onto the player
  useEffect(() => {
    if (!isActive) return;
    const onDragOver = (e: DragEvent) => {
      if (isPlayerLockedRef.current) return;
      const items = e.dataTransfer?.items;
      if (!items) return;
      if (Array.from(items).some((it) => it.kind === "file")) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (isPlayerLockedRef.current) return;
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const hasSub = Array.from(files).some((f) => isSupportedSubtitleFileName(f.name));
      if (!hasSub) return;
      e.preventDefault();
      e.stopPropagation();
      void handleImportSubtitleFiles(files);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [isActive, handleImportSubtitleFiles]);

  // Close CC popover on outside click
  useEffect(() => {
    if (!isSubtitlePopoverOpen) return;
    const onClickOutside = () => setIsSubtitlePopoverOpen(false);
    window.addEventListener("click", onClickOutside);
    return () => window.removeEventListener("click", onClickOutside);
  }, [isSubtitlePopoverOpen]);

  // Sync mediaTimeSec for subtitle lookup at ~12Hz (off the 144Hz rAF hot path), honoring Subtitle Sync Delay
  useEffect(() => {
    if (!isActive || (!subtitleSettings.enabled && !isDetachedCaptionsOpen)) return;
    if (!activeSubtitleTrackId) return;
    const delaySec = (subtitleSettings.subtitleDelayMs || 0) / 1000;
    const syncTime = () => {
      const el = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      if (el && Number.isFinite(el.currentTime)) {
        setSubtitleMediaTimeSec(Math.max(0, el.currentTime - delaySec));
      }
    };
    syncTime();
    const timer = window.setInterval(syncTime, isPlaying ? 85 : 220);
    return () => window.clearInterval(timer);
  }, [
    isActive,
    isPlaying,
    subtitleSettings.enabled,
    subtitleSettings.subtitleDelayMs,
    isDetachedCaptionsOpen,
    activeSubtitleTrackId,
  ]);

  const activeSubtitleTrack = useMemo(
    () => subtitleTracks.find((t) => t.id === activeSubtitleTrackId) || null,
    [subtitleTracks, activeSubtitleTrackId],
  );
  const subtitleScript = useMemo(
    () =>
      activeSubtitleTrack
        ? detectChineseScript(activeSubtitleTrack.cues.slice(0, 400).map((c) => c.text).join("\n"))
        : null,
    [activeSubtitleTrack],
  );
  const unifiedSubtitleCues = useMemo(() => {
    if (!activeSubtitleTrack) return [];
    const flagStart = (activeVideo as any)?.flagStartOffsetSec ?? 0;
    const flagEnd = (activeVideo as any)?.flagEndOffsetSec;
    return buildUnifiedTimelineCues(activeSubtitleTrack.cues, {
      flagStartOffsetSec: flagStart,
      flagEndOffsetSec: flagEnd,
    });
  }, [activeSubtitleTrack, activeVideo]);
  const activeOverlayCues = useMemo(
    () =>
      subtitleSettings.enabled && activeSubtitleTrack
        ? getActiveCuesForTime(
            unifiedSubtitleCues,
            subtitleMediaTimeSec,
            subtitleSettings.holdMode,
            subtitleSettings.subtitleDurationScaleBias,
          )
        : [],
    [
      subtitleSettings.enabled,
      subtitleSettings.holdMode,
      subtitleSettings.subtitleDurationScaleBias,
      activeSubtitleTrack,
      unifiedSubtitleCues,
      subtitleMediaTimeSec,
    ],
  );
  const detachedLineCount =
    subtitleSettings.activeStyle.chatHistoryLines + 1 + subtitleSettings.activeStyle.chatFutureLines;
  const chatLogCues = useMemo(
    () =>
      subtitleSettings.enabled && activeSubtitleTrack
        ? getChatLogCuesForTime(
            unifiedSubtitleCues,
            subtitleMediaTimeSec,
            detachedLineCount,
          )
        : [],
    [
      subtitleSettings.enabled,
      activeSubtitleTrack,
      unifiedSubtitleCues,
      subtitleMediaTimeSec,
      detachedLineCount,
    ],
  );
  const subtitleEntries = useMemo(() => {
    if (!subtitleSettings.enabled || !activeSubtitleTrack) return [];
    const entries = getChatLogEntriesForTime(
      unifiedSubtitleCues,
      subtitleMediaTimeSec,
      subtitleSettings.activeStyle.chatHistoryLines ?? 2,
      subtitleSettings.activeStyle.chatFutureLines ?? 1,
    );
    return subtitleSettings.activeStyle.chatAutoHide
      ? hideExpiredChatEntries(
          entries,
          unifiedSubtitleCues,
          subtitleMediaTimeSec,
          subtitleSettings.holdMode,
          subtitleSettings.subtitleDurationScaleBias,
        )
      : entries;
  }, [
    subtitleSettings.enabled,
    activeSubtitleTrack,
    unifiedSubtitleCues,
    subtitleMediaTimeSec,
    subtitleSettings.holdMode,
    subtitleSettings.subtitleDurationScaleBias,
    subtitleSettings.activeStyle.chatHistoryLines,
    subtitleSettings.activeStyle.chatFutureLines,
    subtitleSettings.activeStyle.chatAutoHide,
  ]);

  // Sample text on the video for a moment after each style change, for when no caption is showing
  const [isSubtitleSampleOn, setIsSubtitleSampleOn] = useState(false);
  const subtitleSampleTimerRef = useRef(0);
  const showSubtitleSample = useCallback(() => {
    window.clearTimeout(subtitleSampleTimerRef.current);
    setIsSubtitleSampleOn(true);
    subtitleSampleTimerRef.current = window.setTimeout(() => setIsSubtitleSampleOn(false), 5000);
  }, []);
  useEffect(() => () => window.clearTimeout(subtitleSampleTimerRef.current), []);
  const styledWithRef = useRef<unknown[] | null>(null);
  useEffect(() => {
    const { activeStyle, chatScrollDirection, positionOverrides } = subtitleSettings;
    const now = [activeStyle, chatScrollDirection, positionOverrides];
    const before = styledWithRef.current;
    styledWithRef.current = now;
    if (before && isActive && now.some((v, i) => v !== before[i])) showSubtitleSample();
  }, [subtitleSettings, isActive, showSubtitleSample]);
  const isSubtitleSampleShown =
    isSubtitleSampleOn && subtitleEntries.length === 0 && subtitleSettings.displayMode !== "detached";
  const shownSubtitleEntries = useMemo(
    () =>
      isSubtitleSampleShown
        ? buildSampleEntries(
            subtitleSettings.activeStyle.chatHistoryLines ?? 2,
            subtitleSettings.activeStyle.chatFutureLines ?? 1,
          )
        : subtitleEntries,
    [
      isSubtitleSampleShown,
      subtitleEntries,
      subtitleSettings.activeStyle.chatHistoryLines,
      subtitleSettings.activeStyle.chatFutureLines,
    ],
  );
  const hasSubtitlesOnVideo =
    subtitleSettings.displayMode !== "detached" && shownSubtitleEntries.length > 0;
  const subtitleOverrideKey = useMemo(
    () => getOverrideKey(activeAlbumRef.current?.name, activeSubtitleTrackId),
    [activeSubtitleTrackId, activeVideo?.id],
  );
  const activeSubtitleOverride: SubtitlePositionOverride | null =
    subtitleSettings.positionOverrides[GLOBAL_POSITION_OVERRIDE_KEY] ||
    subtitleSettings.positionOverrides[subtitleOverrideKey] ||
    null;
  const saveSubtitleOverride = useCallback(
    (next: SubtitlePositionOverride) => {
      updateSubtitleSettings((prev) => ({
        ...prev,
        positionOverrides: {
          ...prev.positionOverrides,
          [GLOBAL_POSITION_OVERRIDE_KEY]: next,
          [subtitleOverrideKey]: next,
        },
      }));
    },
    [subtitleOverrideKey, updateSubtitleSettings],
  );
  const activeSubtitleOverrideRef = useRef(activeSubtitleOverride);
  activeSubtitleOverrideRef.current = activeSubtitleOverride;
  const setSubtitleScale = useCallback(
    (scale: number) => {
      const place = activeSubtitleOverrideRef.current ?? { xPct: 50, yPct: 88, scale, auto: true };
      if (activeSubtitleOverrideRef.current?.scale === scale) return;
      saveSubtitleOverride({ ...place, scale });
    },
    [saveSubtitleOverride],
  );
  const setSubtitleWidth = useCallback(
    (widthPct: number) => {
      const place = activeSubtitleOverrideRef.current;
      if (place) saveSubtitleOverride({ ...place, widthPct });
    },
    [saveSubtitleOverride],
  );
  const activeCueIdSet = useMemo(
    () => new Set(activeOverlayCues.map((c) => c.id)),
    [activeOverlayCues],
  );

  // Refs for on-demand full-track pushes to a newly opened detached OS captions window
  const fullTrackSnapshotRef = useRef<{
    trackId: string | null;
    mediaName: string;
    trackLabel: string | null;
    trackLanguage: string | null;
    cues: typeof unifiedSubtitleCues;
  }>({
    trackId: null,
    mediaName: "StitchDVR",
    trackLabel: null,
    trackLanguage: null,
    cues: [],
  });
  fullTrackSnapshotRef.current = {
    trackId: activeSubtitleTrack?.id || null,
    mediaName: activeVideo?.name || "StitchDVR",
    trackLabel: activeSubtitleTrack?.label || null,
    trackLanguage: activeSubtitleTrack?.language || null,
    cues: unifiedSubtitleCues,
  };

  // Answer detached OS window full-track sync requests ONCE when it opens
  useEffect(() => {
    return subscribeCaptionsSync(
      () => {},
      undefined,
      () => {
        const snap = fullTrackSnapshotRef.current;
        broadcastCaptionsFullTrack({
          type: "captions-full-track",
          trackId: snap.trackId,
          mediaName: snap.mediaName,
          trackLabel: snap.trackLabel,
          trackLanguage: snap.trackLanguage,
          cues: snap.cues,
        });
      },
    );
  }, []);

  // Push full track once whenever the active track changes while detached captions are active
  useEffect(() => {
    if (!isDetachedCaptionsOpen && subtitleSettings.displayMode !== "detached") return;
    broadcastCaptionsFullTrack({
      type: "captions-full-track",
      trackId: activeSubtitleTrack?.id || null,
      mediaName: activeVideo?.name || "StitchDVR",
      trackLabel: activeSubtitleTrack?.label || null,
      trackLanguage: activeSubtitleTrack?.language || null,
      cues: unifiedSubtitleCues,
    });
  }, [
    isDetachedCaptionsOpen,
    subtitleSettings.displayMode,
    activeSubtitleTrack?.id,
    activeSubtitleTrack?.label,
    activeSubtitleTrack?.language,
    activeVideo?.name,
    unifiedSubtitleCues,
  ]);

  // Lightweight live caption sync tick (only sends active cues + small nearby window, never the full track)
  useEffect(() => {
    if (!isDetachedCaptionsOpen && subtitleSettings.displayMode !== "detached") return;
    broadcastCaptionsSync({
      type: "captions-sync",
      updatedAt: Date.now(),
      mediaName: activeVideo?.name || "StitchDVR",
      mediaId: activeVideo?.id || null,
      trackId: activeSubtitleTrack?.id || null,
      trackLabel: activeSubtitleTrack?.label || null,
      trackLanguage: activeSubtitleTrack?.language || null,
      isPlaying,
      mediaTimeSec: subtitleMediaTimeSec,
      holdMode: subtitleSettings.holdMode,
      activeCues: activeOverlayCues,
      recentCues: getNearbyCuesWindow(unifiedSubtitleCues, subtitleMediaTimeSec, 18, 18),
      allCuesCount: unifiedSubtitleCues.length,
      style: subtitleSettings.activeStyle,
      showTimestamps: subtitleSettings.activeStyle.chatShowTimestamps,
      showSpeakers: subtitleSettings.activeStyle.chatShowSpeakers,
    });
  }, [
    isDetachedCaptionsOpen,
    subtitleSettings.displayMode,
    subtitleSettings.holdMode,
    subtitleSettings.activeStyle,
    activeVideo?.name,
    activeVideo?.id,
    activeSubtitleTrack?.id,
    activeSubtitleTrack?.label,
    activeSubtitleTrack?.language,
    isPlaying,
    subtitleMediaTimeSec,
    activeOverlayCues,
    unifiedSubtitleCues,
  ]);

  const handleRunOfflineWhisper = useCallback(async () => {
    const mediaPath = resolveActiveMediaPath(activeVideo);
    setIsWhisperRunning(true);
    setWhisperMessage(null);
    const res = await generateLocalWhisperTrack(mediaPath, subtitleSettings.preferredLanguage);
    setIsWhisperRunning(false);
    if (res.ok && res.track) {
      setSubtitleTracks((prev) => [...prev, res.track!]);
      setActiveSubtitleTrackId(res.track.id);
      updateSubtitleSettings((prev) => ({ ...prev, enabled: true }));
      setWhisperMessage(`Generated ${res.track.cues.length} local cues offline.`);
    } else {
      setWhisperMessage(res.error || "Local Whisper unavailable.");
    }
  }, [activeVideo, subtitleSettings.preferredLanguage, updateSubtitleSettings]);

  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const [mediaMountTick, setMediaMountTick] = useState(0);

  const assignPhotoImgRef = useCallback((el: HTMLImageElement | null) => {
    const wasNull = !photoImgRef.current;
    photoImgRef.current = el;
    if (el && wasNull) setMediaMountTick((t) => t + 1);
  }, []);

  const assignVideoRef1 = useCallback((el: HTMLVideoElement | null) => {
    const wasNull = !videoRef1.current;
    videoRef1.current = el;
    if (el && shouldAttachAudioDspRef.current) {
      kinetiFieldEngine.attachMediaElement(el);
    }
    if (el && wasNull) setMediaMountTick((t) => t + 1);
  }, []);

  const assignVideoRef2 = useCallback((el: HTMLVideoElement | null) => {
    const wasNull = !videoRef2.current;
    videoRef2.current = el;
    if (el && shouldAttachAudioDspRef.current) {
      kinetiFieldEngine.attachMediaElement(el);
    }
    if (el && wasNull) setMediaMountTick((t) => t + 1);
  }, []);

  const activePicturePreset = useMemo(() => {
    return (
      picturePresets.find((p) => p.id === activePictureModeId) ||
      picturePresets[0] ||
      createFactoryBuiltInPresets()[0]
    );
  }, [picturePresets, activePictureModeId]);

  const activeShaderSettings = activePicturePreset.settings;
  const isPictureAdjustmentActive = !areSettingsNeutral(activeShaderSettings);

  const persistPictureModes = useCallback(
    (nextPresets: PictureModePreset[], nextActiveId: string) => {
      savePictureModesState(nextPresets, nextActiveId);
    },
    [],
  );

  const handleSelectPicturePreset = useCallback(
    (id: string) => {
      setActivePictureModeId(id);
      setIsOriginalBypass(false);
      persistPictureModes(picturePresets, id);
    },
    [picturePresets, persistPictureModes],
  );

  const handleUpdateSplitScreen = useCallback(
    (patch: Partial<SplitScreenState>) => {
      setSplitScreen((prev) => {
        const nextTarget =
          patch.compareTarget !== undefined
            ? patch.compareTarget
            : prev.compareTarget || "color";
        const nextEnabled =
          patch.enabled !== undefined ? Boolean(patch.enabled) : prev.enabled;
        const next: SplitScreenState = {
          enabled: nextEnabled,
          orientation:
            patch.orientation !== undefined ? patch.orientation : prev.orientation,
          pos:
            patch.pos !== undefined
              ? Math.max(0.05, Math.min(0.95, patch.pos))
              : prev.pos,
          compareTarget: nextTarget,
          splitSwapped:
            patch.splitSwapped !== undefined
              ? Boolean(patch.splitSwapped)
              : patch.compareTarget === "color" && prev.compareTarget !== "color"
                ? false
                : Boolean(prev.splitSwapped),
        };
        saveSplitScreenState(next);
        if (nextEnabled && nextTarget === "liquidflow" && currentVideoIdRef.current) {
          const vidId = currentVideoIdRef.current;
          setRifeOriginalBypassedIds((prevBypass) => {
            if (!prevBypass[vidId]) return prevBypass;
            const copy = { ...prevBypass };
            delete copy[vidId];
            return copy;
          });
        }
        return next;
      });
    },
    [],
  );

  const handleUpdateShaderSettings = useCallback(
    (patch: Partial<VideoShaderSettings>) => {
      setPicturePresets((prev) => {
        const next = prev.map((p) =>
          p.id === activePicturePreset.id
            ? { ...p, settings: { ...p.settings, ...patch } }
            : p,
        );
        persistPictureModes(next, activePicturePreset.id);
        return next;
      });
    },
    [activePicturePreset.id, persistPictureModes],
  );

  const handleAddCustomMode = useCallback(() => {
    const existingCustomCount = picturePresets.filter((p) => !p.isBuiltIn).length;
    const newId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newPreset: PictureModePreset = {
      id: newId,
      name: `Custom ${existingCustomCount + 1}`,
      isBuiltIn: false,
      description: "User-defined custom picture profile",
      settings: { ...NEUTRAL_SHADER_SETTINGS },
    };
    const nextPresets = [...picturePresets, newPreset];
    setPicturePresets(nextPresets);
    setActivePictureModeId(newId);
    setIsOriginalBypass(false);
    persistPictureModes(nextPresets, newId);
    setIsAdvancedStudioOpen(true);
  }, [picturePresets, persistPictureModes]);

  const handleSaveAsCustom = useCallback(
    (sourcePreset: PictureModePreset) => {
      const existingCustomCount = picturePresets.filter((p) => !p.isBuiltIn).length;
      const newId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const clonedSettings = { ...sourcePreset.settings };
      const newPreset: PictureModePreset = {
        id: newId,
        name: sourcePreset.isBuiltIn
          ? `${sourcePreset.name} Custom`
          : `${sourcePreset.name} Copy`,
        isBuiltIn: false,
        description: `Saved from ${sourcePreset.name}`,
        settings: clonedSettings,
      };
      // If duplicating a tweaked built-in mode (except 'custom'), restore the built-in slot cleanly or keep nextPresets clean
      let nextPresets = [...picturePresets, newPreset];
      if (sourcePreset.isBuiltIn && sourcePreset.factoryKey && sourcePreset.factoryKey !== "custom") {
        nextPresets = nextPresets.map((p) =>
          p.id === sourcePreset.id
            ? { ...p, settings: getFactorySettingsForKey(sourcePreset.factoryKey) }
            : p,
        );
      }
      setPicturePresets(nextPresets);
      setActivePictureModeId(newId);
      persistPictureModes(nextPresets, newId);
      void existingCustomCount;
    },
    [picturePresets, persistPictureModes],
  );

  const handleRenamePicturePreset = useCallback(
    (id: string, name: string) => {
      setPicturePresets((prev) => {
        const next = prev.map((p) => (p.id === id ? { ...p, name } : p));
        persistPictureModes(next, activePicturePreset.id);
        return next;
      });
    },
    [activePicturePreset.id, persistPictureModes],
  );

  const handleDeletePicturePreset = useCallback(
    (id: string) => {
      setPicturePresets((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((p) => p.id !== id);
        const nextActiveId =
          activePicturePreset.id === id
            ? (next.find((p) => p.factoryKey === "default") || next[0]).id
            : activePicturePreset.id;
        setActivePictureModeId(nextActiveId);
        persistPictureModes(next, nextActiveId);
        return next;
      });
    },
    [activePicturePreset.id, persistPictureModes],
  );

  const handleResetActivePreset = useCallback(() => {
    setIsOriginalBypass(false);
    setPicturePresets((prev) => {
      const next = prev.map((p) => {
        if (p.id !== activePicturePreset.id) return p;
        return {
          ...p,
          settings: p.isBuiltIn
            ? getFactorySettingsForKey(p.factoryKey)
            : { ...NEUTRAL_SHADER_SETTINGS },
        };
      });
      persistPictureModes(next, activePicturePreset.id);
      return next;
    });
  }, [activePicturePreset.id, persistPictureModes]);

  const handleRestoreAllBuiltIns = useCallback(() => {
    setIsOriginalBypass(false);
    const factory = createFactoryBuiltInPresets();
    setPicturePresets((prev) => {
      const customOnes = prev.filter((p) => !p.isBuiltIn);
      const next = [...factory, ...customOnes];
      const stillExists = next.some((p) => p.id === activePictureModeId);
      const nextActiveId = stillExists ? activePictureModeId : factory[0].id;
      setActivePictureModeId(nextActiveId);
      persistPictureModes(next, nextActiveId);
      return next;
    });
  }, [activePictureModeId, persistPictureModes]);

  const handleImportStudioPresets = useCallback(
    (importedState: StoredPictureModesState) => {
      setIsOriginalBypass(false);
      setPicturePresets(importedState.presets);
      setActivePictureModeId(importedState.activeModeId);
      persistPictureModes(importedState.presets, importedState.activeModeId);
    },
    [persistPictureModes],
  );
  const [missingFileError, setMissingFileError] = useState<{
    video: VideoFile;
    message?: string;
    advice?: string;
  } | null>(null);
  const fileRelinkInputRef = useRef<HTMLInputElement>(null);

  // Native YouTube Stream / Chapters / SponsorBlock State
  const [ytStreamResolving, setYtStreamResolving] = useState(false);
  const [ytStreamError, setYtStreamError] = useState<string | null>(null);
  const ytStreamResolvingRef = useRef(false);
  const ytStreamErrorRef = useRef<string | null>(null);
  const setYtResolvingSynced = useCallback((val: boolean) => {
    ytStreamResolvingRef.current = val;
    setYtStreamResolving(val);
  }, []);
  const setYtErrorSynced = useCallback((val: string | null) => {
    ytStreamErrorRef.current = val;
    setYtStreamError(val);
  }, []);
  const [ytChapters, setYtChapters] = useState<YouTubeChapter[]>([]);
  const [ytSponsorSegments, setYtSponsorSegments] = useState<SponsorBlockSegment[]>([]);
  const [ytIsCachingLocal, setYtIsCachingLocal] = useState(false);
  const [ytCacheProgressById, setYtCacheProgressById] = useState<
    Record<string, YouTubeCacheProgressEvent>
  >({});
  const [ytCachedResById, setYtCachedResById] = useState<Record<string, string>>({});
  const [ytCachedPathOverrideById, setYtCachedPathOverrideById] = useState<
    Record<string, string | null>
  >({});
  const [ytChapterMenuOpen, setYtChapterMenuOpen] = useState(false);
  const [ytRetryNonce, setYtRetryNonce] = useState(0);
  const ytLastVideoIdRef = useRef<string | null>(null);
  const ytSkippedSegUuidsRef = useRef<Set<string>>(new Set());
  const ytResumeRestoredIdsRef = useRef<Set<string>>(new Set());
  const ytLastSavedPosRef = useRef<{ videoId: string; sec: number }>({ videoId: "", sec: -1 });

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;
    void subscribeYouTubeCacheProgress((evt) => {
      if (!mounted) return;
      setYtCacheProgressById((prev) => ({ ...prev, [evt.videoId]: evt }));
      if (evt.phase === "done" && evt.resolutionLabel) {
        const resLbl = formatYouTubeResolutionLabel(evt.resolutionLabel);
        if (resLbl) {
          setYtCachedResById((prev) => ({ ...prev, [evt.videoId]: resLbl }));
        }
      }
    }).then((fn) => {
      if (mounted) unlisten = fn;
      else fn();
    });
    return () => {
      mounted = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const vidId = activeVideo?.isYouTube ? activeVideo.youtubeVideoId : undefined;
    if (!vidId) return;
    if (activeVideo?.youtubeCachedResolution || ytCachedResById[vidId]) return;
    if (!activeVideo?.youtubeCachedPath) return;
    let cancelled = false;
    void checkCachedYouTubeVideos([vidId]).then((map) => {
      if (cancelled) return;
      const info = map[vidId];
      if (!info?.cached) return;
      const lbl =
        formatYouTubeResolutionLabel(info.resolutionLabel) ||
        formatYouTubeResolutionLabel(info.height) ||
        formatYouTubeResolutionLabel(info.requestedMaxRes);
      if (lbl) {
        setYtCachedResById((prev) => ({ ...prev, [vidId]: lbl }));
        if (activeVideo) {
          activeVideo.youtubeCachedResolution = lbl;
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeVideo?.isYouTube, activeVideo?.youtubeVideoId, activeVideo?.youtubeCachedPath, activeVideo?.youtubeCachedResolution, ytCachedResById]);

  const [steamDashRemuxing, setSteamDashRemuxing] = useState(false);

  /** Leaves a broken file out of playback, and moves on if the player stands still on it. */
  const excludeBrokenFile = (video: VideoFile) => {
    onToggleExclude?.(video);
    if (activeVideoRef.current?.id !== video.id) return;
    setMissingFileError(null);
    const nextVid = sortedVideosRef.current.find(
      (v) => v.startTime > video.startTime && v.id !== video.id && !v.excluded && !isVideoUnplayable(v.id),
    );
    if (nextVid) {
      setCurrentTimestamp(nextVid.startTime);
    }
  };

  const relinkVideoRef = useRef<VideoFile | null>(null);
  const handleLocateFileClick = (video: VideoFile) => {
    relinkVideoRef.current = video;
    fileRelinkInputRef.current?.click();
  };

  const handleFileRelinked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    const video = relinkVideoRef.current;
    if (selectedFile && video) {
      const vidId = video.id;
      forgetBrokenFile(video);
      if (onRelinkVideo) {
        onRelinkVideo(vidId, selectedFile);
      } else {
        video.file = selectedFile;
        video.name = selectedFile.name;
        video.size = selectedFile.size;
      }
      clearVideoUnplayable(vidId);
      preloadFailedIdsRef.current.delete(vidId);
      if (activeVideo?.id !== vidId) {
        e.target.value = "";
        return;
      }
      setMissingFileError(null);
      setCodecWarning(false);
      try {
        const newUrl = createPlayableMediaUrl(selectedFile) || "";
        if (!newUrl) return;
        if (activeVideoIndex === 1 && videoRef1.current) {
          if (objectUrl1Ref.current) revokePlayableMediaUrl(objectUrl1Ref.current);
          objectUrl1Ref.current = newUrl;
          delete videoRef1.current.dataset.corsFallback;
          applyMediaCorsForUrl(videoRef1.current, newUrl);
          videoRef1.current.src = newUrl;
          videoRef1.current.load();
        } else if (videoRef2.current) {
          if (objectUrl2Ref.current) revokePlayableMediaUrl(objectUrl2Ref.current);
          objectUrl2Ref.current = newUrl;
          delete videoRef2.current.dataset.corsFallback;
          applyMediaCorsForUrl(videoRef2.current, newUrl);
          videoRef2.current.src = newUrl;
          videoRef2.current.load();
        }
      } catch (err) {}
    }
    if (e.target) e.target.value = "";
  };

  /** Play failed because this clip is damaged, and it goes on by itself once it is reloaded or repaired. */
  const isBeingRecovered = (el: HTMLVideoElement): boolean => {
    const id = el.dataset.videoId;
    return (
      Boolean(id) &&
      canRepair(activeVideoRef.current?.file as File) &&
      (repairWaitingIdRef.current === id ||
        el.error !== null ||
        (streamRetryAttemptRef.current.videoId === id && streamRetryAttemptRef.current.attempt > 0))
    );
  };

  /** Plays the clip on screen from another address, from the moment where it stopped. */
  const reloadClipFrom = (videoEl: HTMLVideoElement, vid: VideoFile, url: string, wasPlaying: boolean) => {
    const waitingSeek = pendingVideoSeekRef.current?.videoId === vid.id ? pendingVideoSeekRef.current.targetTime : null;
    const time = waitingSeek ?? (isFinite(videoEl.currentTime) ? videoEl.currentTime : 0);
    if (videoEl === videoRef2.current) {
      if (objectUrl2Ref.current) revokePlayableMediaUrl(objectUrl2Ref.current);
      objectUrl2Ref.current = url;
    } else {
      if (objectUrl1Ref.current) revokePlayableMediaUrl(objectUrl1Ref.current);
      objectUrl1Ref.current = url;
    }
    if (time > 0.05) {
      pendingVideoSeekRef.current = {
        videoId: vid.id,
        targetTime: time,
        reqId: Date.now() + Math.random(),
        autoPlay: wasPlaying,
        applied: false,
      };
      lastJumpTimeRef.current = performance.now();
    }
    videoEl.dataset.videoId = vid.id;
    delete videoEl.dataset.corsFallback;
    applyMediaCorsForUrl(videoEl, url);
    videoEl.src = url;
    videoEl.load();
  };

  /** The player can't decode this file, but FFmpeg may: it makes a playable copy, and that goes on here. */
  const startVideoRepair = (vid: VideoFile, reason: string) => {
    const path = getRepairablePath(vid.file);
    if (isRepairing(path) && repairWaitingIdRef.current === vid.id) return;
    repairWaitingIdRef.current = vid.id;
    reportDiagnostic("WARN", "STREAM", `[VIDEO-REPAIR] "${vid.name}": ${reason}. Making a playable copy.`);
    void repairVideo(vid.file as File, reason).then((url) => {
      if (repairWaitingIdRef.current === vid.id) repairWaitingIdRef.current = null;
      if (activeVideoRef.current?.id !== vid.id) return;
      const el = [videoRef1.current, videoRef2.current].find((v) => v?.dataset.videoId === vid.id);
      if (!el) return;
      if (!url) {
        if (!canRepair(vid.file) && !forceContinuousPlay) setIsPlaying(false);
        attemptStreamMimeFallbackOrFail(el, vid, reason);
        return;
      }
      hasVerifiedVideoFramesRef.current = false;
      zeroFrameCheckStartRef.current = { videoId: vid.id, mediaTime: -1, wallTime: 0 };
      setCodecWarning(false);
      setStreamHealthWarning(null);
      const shouldPlay = isPlayingRef.current;
      reloadClipFrom(el, vid, url, shouldPlay);
      if (shouldPlay) {
        el.addEventListener(
          "canplay",
          () => {
            if (isPlayingRef.current && activeVideoRef.current?.id === vid.id) el.play().catch(() => {});
          },
          { once: true },
        );
      }
    });
  };

  // A long repair is only worth its time while its clip is on screen
  useEffect(() => {
    const path = getRepairablePath(activeVideo?.file);
    if (path) return () => cancelLongRepair(path);
  }, [activeVideo?.id]);

  const attemptStreamMimeFallbackOrFail = useCallback(
    (videoEl: HTMLVideoElement | null, vid: VideoFile, reason: string): boolean => {
      if (!vid || !vid.file) return false;
      if (repairWaitingIdRef.current === vid.id) return true;
      if (streamRetryAttemptRef.current.videoId !== vid.id) {
        streamRetryAttemptRef.current = { videoId: vid.id, attempt: 0 };
      }

      const nextAttempt = streamRetryAttemptRef.current.attempt + 1;
      // A piece of sound that can't be decoded fails again in the same place, so go straight to the repair
      const isDamagedSound = /audio packet|audio decod/i.test(reason) && canRepair(vid.file);
      const candidate = isDamagedSound ? null : buildFallbackMimeCandidate(vid.file, nextAttempt);
      if (candidate && videoEl) {
        streamRetryAttemptRef.current = { videoId: vid.id, attempt: nextAttempt };
        hasVerifiedVideoFramesRef.current = false;
        zeroFrameCheckStartRef.current = { videoId: vid.id, mediaTime: -1, wallTime: 0 };

        reportDiagnostic(
          "WARN",
          "STREAM",
          `[STREAM-RECOVERY] "${vid.name}": ${reason}. Retrying with ${candidate.label} (attempt #${nextAttempt}).`,
        );

        try {
          const retryUrl = createPlayableMediaUrl(candidate.file) || "";
          reloadClipFrom(videoEl, vid, retryUrl, !videoEl.paused || isPlaying);
          return true;
        } catch {}
      }

      if (videoEl && canRepair(vid.file)) {
        startVideoRepair(vid, reason);
        return true;
      }

      const probe =
        activeStreamProbeRef.current?.videoId === vid.id
          ? activeStreamProbeRef.current.probe
          : null;

      let title = "Video Stream Cannot Be Decoded";
      if (probe?.isDolbyVision) {
        title = "Dolby Vision / HEVC Video Stream Not Rendering";
      } else if (probe?.isHevc) {
        title = "Unsupported Video Format (H.265 / HEVC)";
      }

      const details = probe
        ? `${probe.summary}. ${reason}.`
        : reason;

      reportDiagnostic(
        "ERROR",
        "STREAM",
        `[STREAM-FAILED] "${vid.name}": ${details}`,
      );
      setCodecWarning(true);
      setStreamHealthWarning({
        videoId: vid.id,
        title,
        details,
        probe,
      });
      setMissingFileError(null);
      return false;
    },
    [isPlaying],
  );

  const checkStreamHealthForElement = useCallback(
    (videoEl: HTMLVideoElement | null, vid: VideoFile | null | undefined, _phase: string) => {
      if (!videoEl || !vid || isPhoto(vid.file as unknown as File)) return;
      if (videoEl.dataset.videoId !== vid.id) return;
      if (hasVerifiedVideoFramesRef.current) return;

      const snap = getStreamHealthSnapshot(videoEl);
      if (snap.errorCode !== null) {
        attemptStreamMimeFallbackOrFail(
          videoEl,
          vid,
          `Media error code ${snap.errorCode}${snap.errorMessage ? ` (${snap.errorMessage})` : ""}`,
        );
        return;
      }

      if (snap.hasVideoDimensions) {
        if (snap.totalVideoFrames === null) {
          hasVerifiedVideoFramesRef.current = true;
          setCodecWarning(false);
          setStreamHealthWarning(null);
          return;
        }
        if (snap.totalVideoFrames > 0) {
          hasVerifiedVideoFramesRef.current = true;
          setCodecWarning(false);
          setStreamHealthWarning(null);
          return;
        }
        // videoWidth > 0 yet totalVideoFrames === 0
        if (!snap.paused && !snap.seeking && snap.readyState >= 2) {
          if (
            zeroFrameCheckStartRef.current.videoId !== vid.id ||
            zeroFrameCheckStartRef.current.mediaTime < 0
          ) {
            zeroFrameCheckStartRef.current = {
              videoId: vid.id,
              mediaTime: snap.currentTime,
              wallTime: performance.now(),
            };
          } else {
            const mediaAdv = snap.currentTime - zeroFrameCheckStartRef.current.mediaTime;
            const wallAdv = performance.now() - zeroFrameCheckStartRef.current.wallTime;
            if (mediaAdv >= 1.2 || wallAdv >= 2000) {
              attemptStreamMimeFallbackOrFail(
                videoEl,
                vid,
                `Playback reached ${snap.currentTime.toFixed(1)}s (${snap.videoWidth}×${snap.videoHeight}) with 0 decoded video frames`,
              );
            }
          }
        }
        return;
      }

      // No video dimensions (videoWidth === 0 || videoHeight === 0)
      if (snap.readyState >= 2) {
        if (
          zeroFrameCheckStartRef.current.videoId !== vid.id ||
          zeroFrameCheckStartRef.current.wallTime === 0
        ) {
          zeroFrameCheckStartRef.current = {
            videoId: vid.id,
            mediaTime: snap.currentTime,
            wallTime: performance.now(),
          };
        } else {
          const wallAdv = performance.now() - zeroFrameCheckStartRef.current.wallTime;
          if (wallAdv >= 1300 || (!snap.paused && snap.currentTime >= 0.8)) {
            attemptStreamMimeFallbackOrFail(
              videoEl,
              vid,
              `Container/audio loaded (readyState=${snap.readyState}, videoTracks=${snap.videoTrackCount ?? "?"}, audioTracks=${snap.audioTrackCount ?? "?"}) with videoWidth=0 (no decodable video stream)`,
            );
          }
        }
      }
    },
    [attemptStreamMimeFallbackOrFail],
  );

  const scheduleDelayedStreamCheck = useCallback(
    (index: 1 | 2, vidId: string) => {
      if (streamVerifyTimerRef.current) {
        clearTimeout(streamVerifyTimerRef.current);
      }
      streamVerifyTimerRef.current = setTimeout(() => {
        streamVerifyTimerRef.current = null;
        const el = index === 1 ? videoRef1.current : videoRef2.current;
        const vid = activeVideoRef.current;
        if (el && vid && vid.id === vidId) {
          checkStreamHealthForElement(el, vid, "delayed-timer");
        }
      }, 1350);
    },
    [checkStreamHealthForElement],
  );

  // Clips that failed while being loaded ahead of time; loading them again would only fail again
  const preloadFailedIdsRef = useRef(new Set<string>());

  const playerWin = undockedPopup?.win ?? window;
  // Full screen shows the picture only: no errors, until it is left
  const areErrorsHidden = useIsWindowFullscreen(playerWin);
  const lastPlayerWinRef = useRef(playerWin);
  useEffect(() => {
    moveBrokenFiles(lastPlayerWinRef.current, playerWin);
    lastPlayerWinRef.current = playerWin;
  }, [playerWin]);

  /** Leaves a broken file out of playback and shows its warning card, without touching what is on screen. */
  const reportBrokenFile = (video: VideoFile, problem: MediaFileProblem) => {
    markVideoUnplayable(video.id);
    const line = `[FILE-UNPLAYABLE] "${video.name}": ${problem.cause}`;
    reportDiagnostic("ERROR", "STREAM", line);
    reportAdvancedDiagnostic("ERROR", "STREAM", line);
    reportBrokenFileCard({
      video,
      ...problem,
      isPhoto: isPhoto(video.file as unknown as File),
      win: playerWin,
      onExclude: onToggleExclude && (() => excludeBrokenFile(video)),
    });
  };

  // What is on screen can't be played. The warning card says so; nothing is drawn over the picture.
  useEffect(() => {
    if (!missingFileError?.video?.id) return;
    const { video, message, advice } = missingFileError;
    reportBrokenFileCard({
      video,
      cause: message || "The file can't be opened.",
      advice: advice || "If it was renamed or moved, use Locate File. If its drive is not connected, connect it.",
      win: playerWin,
      isOnScreen: true,
      onLocate: isSteamDashVideo(video) ? undefined : () => handleLocateFileClick(video),
      onExclude: onToggleExclude && (() => excludeBrokenFile(video)),
    });
  }, [missingFileError]);

  useEffect(() => {
    if (!codecWarning || missingFileError || !activeVideo || streamHealthWarning?.videoId !== activeVideo.id) return;
    const video = activeVideo;
    reportBrokenFileCard({
      video,
      cause: `${streamHealthWarning.title}. ${streamHealthWarning.details}`,
      advice: UNREADABLE_VIDEO_ADVICE,
      win: playerWin,
      isOnScreen: true,
      onRetry: () => {
        if (activeVideoRef.current?.id !== video.id) return;
        setCodecWarning(false);
        setStreamHealthWarning(null);
        streamRetryAttemptRef.current = { videoId: video.id, attempt: 0 };
        forgetFailedRepair(getRepairablePath(video.file));
        hasVerifiedVideoFramesRef.current = false;
        const el = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
        attemptStreamMimeFallbackOrFail(el, video, "Manual stream reload");
      },
      onExclude: onToggleExclude && (() => excludeBrokenFile(video)),
    });
    return () => {
      // The picture came after all
      if (hasVerifiedVideoFramesRef.current && activeVideoRef.current?.id === video.id) forgetBrokenFile(video);
    };
  }, [codecWarning, streamHealthWarning, missingFileError]);

  const handlePhotoError = (photo: VideoFile) => {
    if (!photo.file || photo.isYouTube) return;
    void checkPhotoFile(photo.file).then((problem) => {
      if (problem) reportBrokenFile(photo, problem);
    });
  };

  /** The player that loads the next clip failed. The clip on screen is fine and must not get the blame. */
  const handleStandbyVideoError = (el: HTMLVideoElement, videoId: string) => {
    ThumbnailPrioritization.prebufferInFlight = false;
    if (preloadFailedIdsRef.current.has(videoId)) return;
    preloadFailedIdsRef.current.add(videoId);
    const video = sortedVideosRef.current.find((v) => v.id === videoId);
    const reason = `code ${el.error?.code ?? "?"} ${el.error?.message || ""}`;
    reportAdvancedDiagnostic(
      "WARN",
      "BUFFER",
      `[PREBUFFER-FAILED] "${video?.name ?? videoId}": ${reason}`,
    );
    if (!video?.file || video.isYouTube || isSteamDashVideo(video)) return;
    void checkMediaFile(video.file).then((result) => {
      if (result.state === "ok") {
        // Damaged, but it may be playable after a repair, which is best done before its turn comes
        void repairVideo(video.file as File, reason).then((url) => {
          if (!url) return;
          preloadFailedIdsRef.current.delete(videoId);
          preloadNextVideoIfReadyRef.current();
        });
        return;
      }
      reportBrokenFile(video, getMediaFileProblem(result));
      preloadNextVideoIfReadyRef.current();
    });
  };

  const handleVideoError = (index: 1 | 2) => {
    const failedEl = index === 1 ? videoRef1.current : videoRef2.current;
    const failedId = failedEl?.dataset.videoId;
    if (failedEl && failedId && failedId !== activeVideoRef.current?.id) {
      if (failedEl.crossOrigin && !failedEl.dataset.corsFallback && failedEl.error?.code !== MediaError.MEDIA_ERR_DECODE) {
        failedEl.dataset.corsFallback = "1";
        failedEl.removeAttribute("crossorigin");
        failedEl.load();
      } else {
        handleStandbyVideoError(failedEl, failedId);
      }
      return;
    }

    if (!activeVideo || !activeVideo.file) {
      setMissingFileError({
        video: activeVideo || ({} as any),
        message: "Video file record is missing or inaccessible in memory.",
      });
      return;
    }

    const el = index === 1 ? videoRef1.current : videoRef2.current;
    if (el && el.crossOrigin && !el.dataset.corsFallback && el.error?.code !== MediaError.MEDIA_ERR_DECODE) {
      el.dataset.corsFallback = "1";
      el.removeAttribute("crossorigin");
      try {
        el.load();
        return;
      } catch {}
    }

    if (activeVideo.isYouTube && activeVideo.youtubeVideoId) {
      const vidId = activeVideo.youtubeVideoId;
      const errCode = el?.error?.code ?? null;
      const errMsg = el?.error?.message || "";
      const rawSrc = el?.currentSrc || el?.src || "";
      const detailLog = `[YT-VIDEO-ERROR] videoRef${index} ytId=${vidId} code=${errCode ?? "?"} msg="${errMsg || "none"}" net=${el?.networkState ?? "?"} ready=${el?.readyState ?? "?"} corsFallback=${Boolean(el?.dataset.corsFallback)} refreshedOnce=${Boolean(el?.dataset.ytRefreshedOnce)} src=${rawSrc || "empty"}`;
      reportDiagnostic("ERROR", "STREAM", detailLog);
      reportAdvancedDiagnostic("ERROR", "STREAM", detailLog);
      void refreshYouTubeBackendDiagnosticsSnapshot();

      const retryCount = Number(el?.dataset.ytRetryCount || "0");
      if (el && retryCount < 2) {
        el.dataset.ytRetryCount = String(retryCount + 1);
        el.dataset.ytRefreshedOnce = "1";
        delete (activeVideo.file as any).__youtubeProxyUrl;
        delete (activeVideo.file as any).__youtubeAudioProxyUrl;
        setYtErrorSynced(null);
        setYtResolvingSynced(true);
        const delayMs = retryCount === 0 ? 120 : 450;
        window.setTimeout(() => {
          if (currentVideoIdRef.current !== activeVideo.id) return;
          void resolveYouTubeStream(vidId, { forceRefresh: true })
            .then((fresh) => {
              if (!fresh || currentVideoIdRef.current !== activeVideo.id) return;
              (activeVideo.file as any).__youtubeProxyUrl = fresh.proxyUrl;
              (activeVideo.file as any).__youtubeAudioProxyUrl = fresh.audioProxyUrl || null;
              setExtractedAudioUrl(fresh.audioProxyUrl || null);
              delete el.dataset.corsFallback;
              applyMediaCorsForUrl(el, fresh.proxyUrl);
              el.src = fresh.proxyUrl;
              el.muted = Boolean(fresh.audioProxyUrl) || volumeRef.current === 0;
              el.load();
              if (isPlayingRef.current) {
                el.addEventListener(
                  "canplay",
                  () => {
                    if (isPlayingRef.current && currentVideoIdRef.current === activeVideo.id) {
                      el.play().catch(() => {});
                    }
                  },
                  { once: true },
                );
              }
              setYtResolvingSynced(false);
            })
            .catch((err: any) => {
              if (currentVideoIdRef.current !== activeVideo.id) return;
              setYtResolvingSynced(false);
              setYtErrorSynced(
                err?.message ||
                  "YouTube stream expired or failed to decode. Click Retry Stream to reconnect.",
              );
            });
        }, delayMs);
        return;
      }
      delete (activeVideo.file as any).__youtubeProxyUrl;
      delete (activeVideo.file as any).__youtubeAudioProxyUrl;
      setYtResolvingSynced(false);
      setYtErrorSynced(
        errMsg
          ? `YouTube playback error (code ${errCode ?? "?"}): ${errMsg}`
          : `Unable to play YouTube stream (media error code ${errCode ?? "?"}). Click Retry Stream or check Diagnostics.`,
      );
      return;
    }

    if (isSteamDashVideo(activeVideo)) {
      const errCode = el?.error?.code ?? null;
      const errMsg = el?.error?.message || "";
      setSteamDashRemuxing(false);
      setMissingFileError({
        video: activeVideo,
        message: errMsg
          ? `Steam Recording failed to play (${errMsg}). The recording folder may have been moved, or older rolling chunks were rotated by Steam.`
          : `Steam Recording could not be decoded or remuxed${errCode ? ` (media error code ${errCode})` : ""}. Check that the recording folder still exists and that FFmpeg is available.`,
      });
      setCodecWarning(false);
      setStreamHealthWarning(null);
      return;
    }

    const errCode = el?.error?.code ?? "unknown";
    const errMsg = el?.error?.message ? ` (${el.error.message})` : "";
    void checkMediaFile(activeVideo.file).then((result) => {
      const isStillActive = activeVideoRef.current?.id === activeVideo.id;
      if (result.state === "ok") {
        // The file itself is fine, so this is a codec or container problem
        if (isStillActive) {
          attemptStreamMimeFallbackOrFail(el, activeVideo, `Video element decode error code ${errCode}${errMsg}`);
        } else if (!canRepair(activeVideo.file)) {
          // Playback already moved on to the next clip
          reportBrokenFile(activeVideo, {
            cause: `The file is complete, but its video could not be read${errMsg}.`,
            advice: UNREADABLE_VIDEO_ADVICE,
          });
        }
        return;
      }
      const problem = getMediaFileProblem(result);
      reportBrokenFile(activeVideo, problem);
      if (!isStillActive) return;
      setMissingFileError({ video: activeVideo, message: problem.cause, advice: problem.advice });
      setCodecWarning(false);
      setStreamHealthWarning(null);
    });
  };

  // Google Chromecast & Apple AirPlay states
  const [castStatus, setCastStatus] = useState<
    "idle" | "connecting" | "connected" | "error"
  >("idle");
  const [currentCastDevice, setCurrentCastDevice] = useState<string>("");
  const [showCastDashboard, setShowCastDashboard] = useState<boolean>(false);
  const [castServiceType, setCastServiceType] = useState<
    "Chromecast" | "AirPlay" | null
  >(null);
  const [castErrorMsg, setCastErrorMsg] = useState<string>("");
  const [castDeviceAvailable, setCastDeviceAvailable] = useState<boolean | null>(null);
  const [airplayAvailable, setAirplayAvailable] = useState<boolean>(false);
  const [supportsRemoteCast, setSupportsRemoteCast] = useState<boolean>(false);
  const [supportsNativeAirPlay, setSupportsNativeAirPlay] = useState<boolean>(false);
  const [showWindowsCastModal, setShowWindowsCastModal] = useState<boolean>(false);
  const [activeWinCastDevice, setActiveWinCastDevice] = useState<CastDeviceInfo | null>(
    () => getSharedCastSession().activeDevice as CastDeviceInfo | null,
  );

  useEffect(() => {
    const syncCastSession = () => {
      setActiveWinCastDevice(getSharedCastSession().activeDevice as CastDeviceInfo | null);
    };
    window.addEventListener(CAST_SESSION_EVENT, syncCastSession);
    return () => window.removeEventListener(CAST_SESSION_EVENT, syncCastSession);
  }, []);

  const [isInfoPanelOpen, setIsInfoPanelOpen] = useState(() => {
    const saved = safeSessionStorage.getItem("isInfoPanelOpen");
    return saved === "true";
  });

  const handleToggleInfoPanel = (open: boolean) => {
    setIsInfoPanelOpen(open);
    if (open) {
      setInfoViewMode("basic");
    }
    safeSessionStorage.setItem("isInfoPanelOpen", String(open));
  };

  const [isBasicInfoPinned, setIsBasicInfoPinned] = useState(() => {
    return cfgStorage.getItem("stitch_dvr_basic_info_pinned") === "true";
  });
  const [basicInfoPos, setBasicInfoPos] = useState(() => {
    const saved = cfgStorage.getItem("stitch_dvr_basic_info_pos");
    return (() => {
      try {
        return saved ? JSON.parse(saved) : { x: 16, y: 16 };
      } catch (e) {
        return { x: 16, y: 16 };
      }
    })();
  });
  const [basicInfoSize, setBasicInfoSize] = useState(() => {
    const saved = cfgStorage.getItem("stitch_dvr_basic_info_size");
    return (() => {
      try {
        return saved ? JSON.parse(saved) : { w: 290, h: null };
      } catch (e) {
        return { w: 290, h: null };
      }
    })();
  });

  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_basic_info_pinned",
      String(isBasicInfoPinned),
    );
  }, [isBasicInfoPinned, cfgStorage]);
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_basic_info_pos",
      JSON.stringify(basicInfoPos),
    );
  }, [basicInfoPos, cfgStorage]);
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_basic_info_size",
      JSON.stringify(basicInfoSize),
    );
  }, [basicInfoSize, cfgStorage]);

  // Detailed Info settings
  const [isDetailedInfoPinned, setIsDetailedInfoPinned] = useState(() => {
    return (
      cfgStorage.getItem("stitch_dvr_detailed_info_pinned") === "true"
    );
  });
  const [detailedInfoPos, setDetailedInfoPos] = useState(() => {
    const saved = cfgStorage.getItem("stitch_dvr_detailed_info_pos");
    return (() => {
      try {
        const parsed = saved ? JSON.parse(saved) : null;
        if (parsed && typeof parsed.x === "number" && typeof parsed.y === "number" && parsed.x !== 320) {
          return parsed;
        }
        return { x: 16, y: 16 };
      } catch (e) {
        return { x: 16, y: 16 };
      }
    })();
  });
  const [detailedInfoSize, setDetailedInfoSize] = useState<AdvancedInfoSize>(() =>
    parseAdvancedInfoSize(cfgStorage.getItem("stitch_dvr_detailed_info_size")),
  );

  // Clock / Date & Time HUD overlay state
  const [isClockOverlayOpen, setIsClockOverlayOpen] = useState(() => {
    return cfgStorage.getItem("stitch_dvr_clock_overlay_open") === "true";
  });
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_clock_overlay_open",
      String(isClockOverlayOpen),
    );
  }, [isClockOverlayOpen, cfgStorage]);

  // Age Clock HUD overlay state
  const [isAgeClockOverlayOpen, setIsAgeClockOverlayOpen] = useState(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_overlay_open") === "true";
  });
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_age_clock_overlay_open",
      String(isAgeClockOverlayOpen),
    );
  }, [isAgeClockOverlayOpen, cfgStorage]);

  // Stopwatch / Lab Timer HUD overlay state
  const [isStopwatchOverlayOpen, setIsStopwatchOverlayOpen] = useState(() => {
    return cfgStorage.getItem("stitch_dvr_stopwatch_overlay_open") === "true";
  });
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_stopwatch_overlay_open",
      String(isStopwatchOverlayOpen),
    );
  }, [isStopwatchOverlayOpen, cfgStorage]);

  // Growth Chart HUD overlay state
  const [isGrowthChartOverlayOpen, setIsGrowthChartOverlayOpen] = useState(() => {
    return cfgStorage.getItem("stitch_dvr_growth_chart_overlay_open") === "true";
  });
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_growth_chart_overlay_open",
      String(isGrowthChartOverlayOpen),
    );
  }, [isGrowthChartOverlayOpen, cfgStorage]);

  // Synchronize with external toggles (e.g. from Age Clock Style menu)
  useEffect(() => {
    const handleGrowthToggle = (e: any) => {
      const srcNs = e?.detail?.sourceNamespace;
      const myNs = cfgStorageRef.current.namespace || "main";
      if (srcNs && srcNs !== myNs) {
        if (!(cfgStorageRef.current.isMapPlayer && cfgStorageRef.current.syncWithMain && srcNs === "main")) {
          return;
        }
      }
      if (e?.detail?.open !== undefined) {
        setIsGrowthChartOverlayOpen(Boolean(e.detail.open));
      }
    };
    window.addEventListener("stitch-growth-overlay-toggled", handleGrowthToggle);
    return () => window.removeEventListener("stitch-growth-overlay-toggled", handleGrowthToggle);
  }, []);

  const triggerPlayerActivityRef = useRef<() => void>(() => {});

  // Keep player transport & scrub bars visible during overlay activity (growth charts, clocks, etc.)
  useEffect(() => {
    const handleActivity = () => {
      triggerPlayerActivityRef.current();
    };
    window.addEventListener("stitch-player-activity", handleActivity);
    return () => window.removeEventListener("stitch-player-activity", handleActivity);
  }, []);

  // Dynamic bounds tracking for HUD Clock, Age Clock, Stopwatch, Growth Chart, and FPS Telemetry
  const [clockBounds, setClockBounds] = useState<OverlayBounds | null>(null);
  const [ageClockBounds, setAgeClockBounds] = useState<OverlayBounds | null>(null);
  const [stopwatchBounds, setStopwatchBounds] = useState<OverlayBounds | null>(null);
  const [growthChartBounds, setGrowthChartBounds] = useState<OverlayBounds | null>(null);
  const [fpsHudBounds, setFpsHudBounds] = useState<OverlayBounds | null>(null);
  const [captionBounds, setCaptionBoundsState] = useState<OverlayBounds | null>(null);
  // Reported after every redraw of the captions, so the same bounds must not cause another redraw
  const setCaptionBounds = useCallback(
    (b: OverlayBounds | null) =>
      setCaptionBoundsState((prev) => (JSON.stringify(prev) === JSON.stringify(b) ? prev : b)),
    [],
  );
  const [isClockMenuOpen, setIsClockMenuOpen] = useState(false);
  const [isAgeClockMenuOpen, setIsAgeClockMenuOpen] = useState(false);
  const [isStopwatchMenuOpen, setIsStopwatchMenuOpen] = useState(false);
  const [isGrowthChartMenuOpen, setIsGrowthChartMenuOpen] = useState(false);

  // Read active member for Growth Tracking
  const [activeGrowthSubject, setActiveGrowthSubject] = useState<any>(() => {
    try {
      const savedMembers = cfgStorage.getItem("stitch_dvr_age_clock_members");
      const activeId = cfgStorage.getItem("stitch_dvr_age_clock_active_subject");
      if (savedMembers) {
        const list = JSON.parse(savedMembers);
        if (Array.isArray(list) && list.length > 0) {
          const found = list.find((s: any) => s.id === activeId);
          return found || list[0];
        }
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    const syncMember = (e?: any) => {
      const srcNs = e?.detail?.sourceNamespace;
      const myNs = cfgStorageRef.current.namespace || "main";
      if (srcNs && srcNs !== myNs) {
        if (!(cfgStorageRef.current.isMapPlayer && cfgStorageRef.current.syncWithMain && srcNs === "main")) {
          return;
        }
      }
      try {
        const savedMembers = cfgStorageRef.current.getItem("stitch_dvr_age_clock_members");
        const activeId = cfgStorageRef.current.getItem("stitch_dvr_age_clock_active_subject");
        if (savedMembers) {
          const list = JSON.parse(savedMembers);
          if (Array.isArray(list) && list.length > 0) {
            const found = list.find((s: any) => s.id === activeId);
            setActiveGrowthSubject(found || list[0]);
          }
        }
      } catch {}
    };
    window.addEventListener("stitch-dvr-age-clock-updated", syncMember);
    window.addEventListener("storage", syncMember);
    return () => {
      window.removeEventListener("stitch-dvr-age-clock-updated", syncMember);
      window.removeEventListener("storage", syncMember);
    };
  }, []);

  const lastPlaybackStateUpdateTsRef = useRef<number>(0);
  const lastPlaybackFocusDispatchMsRef = useRef<number>(0);

  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_detailed_info_pinned",
      String(isDetailedInfoPinned),
    );
  }, [isDetailedInfoPinned, cfgStorage]);
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_detailed_info_pos",
      JSON.stringify(detailedInfoPos),
    );
  }, [detailedInfoPos, cfgStorage]);
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_detailed_info_size",
      JSON.stringify(detailedInfoSize),
    );
  }, [detailedInfoSize, cfgStorage]);

  const [isDraggingInfo, setIsDraggingInfo] = useState(false);
  const infoPanelRef = useRef<HTMLDivElement>(null);
  const [infoPanelRect, setInfoPanelRect] = useState<{ w: number; h: number } | null>(null);
  const infoDragRef = useRef<{
    startX: number;
    startY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  const [isResizingInfo, setIsResizingInfo] = useState(false);
  const infoResizeRef = useRef<{
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    axis?: AdvancedInfoResizeAxis;
  } | null>(null);

  const [wheelActionOverride, setWheelActionOverride] = useState<
    "scrub" | "zoom"
  >(() => initialPlayerUiState?.wheelActionOverride ?? "scrub");
  const isNonStitchedModeRef = useRef(isNonStitchedMode);
  isNonStitchedModeRef.current = isNonStitchedMode;
  const [isRenderingAll, setIsRenderingAll] = useState(false);

  const handleRenderAllThumbnails = useCallback(() => {
    if (isRenderingAll) {
      ThumbnailPrioritization.forceRenderAllActive = false;
      setIsRenderingAll(false);
      return;
    }
    setIsRenderingAll(true);
    const targetVideos = ThumbnailPrioritization.visibleVideos || [];

    for (const v of targetVideos) {
      if (v?.id && (thumbnailCache.get(v.id) === "error" || !thumbnailCache.has(v.id))) {
        thumbnailCache.delete(v.id);
        thumbnailStageMap.delete(v.id);
      }
    }
    ThumbnailPrioritization.forceRenderAllVisible(targetVideos);
  }, [isRenderingAll]);

  useEffect(() => {
    const handleStart = () => setIsRenderingAll(true);
    const handleComplete = () => setIsRenderingAll(false);

    window.addEventListener("force-render-start", handleStart);
    window.addEventListener("force-render-complete", handleComplete);

    return () => {
      window.removeEventListener("force-render-start", handleStart);
      window.removeEventListener("force-render-complete", handleComplete);
    };
  }, []);

  useEffect(() => {
    if (!isRenderingAll || !isActive) return;
    const checkCompletion = () => {
      if (!ThumbnailPrioritization.forceRenderAllActive) {
        setIsRenderingAll(false);
        return;
      }
      const visible = ThumbnailPrioritization.visibleVideos || [];
      let ungenerated = 0;
      for (const v of visible) {
        if (v?.id && !thumbnailCache.has(v.id)) {
          ungenerated++;
        }
      }
      if (ungenerated === 0 && visible.length > 0) {
        ThumbnailPrioritization.forceRenderAllActive = false;
        setIsRenderingAll(false);
      }
    };

    window.addEventListener("thumb-generated", checkCompletion);
    const interval = setInterval(checkCompletion, 500);
    return () => {
      window.removeEventListener("thumb-generated", checkCompletion);
      clearInterval(interval);
    };
  }, [isRenderingAll, isActive]);
  const [isWheelScrolling, setIsWheelScrolling] = useState(false);
  const wheelScrollAnimTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [wheelScrubOverlay, setWheelScrubOverlay] = useState<{ accumulatedMs: number, visible: boolean }>({ accumulatedMs: 0, visible: false });
  const wheelScrubAccumulatorRef = useRef<{ ms: number, lastEventTime: number }>({ ms: 0, lastEventTime: 0 });
  const wheelScrubOverlayTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [wheelZoomOverlay, setWheelZoomOverlay] = useState<{ dir: number, zoomLevel: number, visible: boolean }>({ dir: 0, zoomLevel: 1, visible: false });
  const wheelZoomOverlayTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [isAdvancedZoomOpen, setIsAdvancedZoomOpen] = useState(false);
  const [advancedZoom, setAdvancedZoom] = useState<AdvancedZoomGeometry>(
    () => initialPlayerUiState?.advancedZoom ?? DEFAULT_ADVANCED_ZOOM,
  );
  const videoZoom = advancedZoom.aspectLocked
    ? advancedZoom.zoomX
    : Math.max(advancedZoom.zoomX, advancedZoom.zoomY);
  const videoPan = useMemo(
    () => ({ x: advancedZoom.panX, y: advancedZoom.panY }),
    [advancedZoom.panX, advancedZoom.panY],
  );
  const hasAnyZoomModification = isAdvancedZoomModified(advancedZoom);
  const hasAnyCrop = hasActiveCropEdges(advancedZoom.crop);
  const [isPanningVideo, setIsPanningVideo] = useState(false);
  const videoPanRef = useRef<{
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const [isDraggingLowerPanel, setIsDraggingLowerPanel] = useState(false);
  const lowerPanelDragRef = useRef<{
    startY: number;
    startScale: number;
    startCurrentScale: number;
    startFootageScale: number;
    startAlbumScale: number;
  } | null>(null);

  const [activeGripResize, setActiveGripResize] = useState<"current" | "footage" | "album" | null>(null);
  const gripResizeRef = useRef<{
    bar: "current" | "footage" | "album";
    startY: number;
    startScale: number;
  } | null>(null);

  const handleStartGripResize = (e: React.MouseEvent, bar: "current" | "footage" | "album") => {
    e.preventDefault();
    e.stopPropagation();
    setActiveGripResize(bar);
    const startScale =
      bar === "current"
        ? currentFootageScale
        : bar === "footage"
          ? footageScrubScale
          : albumScrubScale;
    gripResizeRef.current = {
      bar,
      startY: e.clientY,
      startScale,
    };
  };

  const getInteractionViewport = () =>
    interactionSurfaceRef.current === "popup" && popupViewportElRef.current
      ? popupViewportElRef.current
      : videoViewportRef.current;
  const getInteractionWindow = (): Window =>
    interactionSurfaceRef.current === "popup" && undockedPopupRef.current
      ? undockedPopupRef.current.win
      : window;
  // Pan is stored in main-window pixels; the undocked window may show the picture larger.
  const popupPanRatioRef = useRef(1);
  const getInteractionPanRatio = () =>
    interactionSurfaceRef.current === "popup" ? popupPanRatioRef.current : 1;

  const zoomPivotRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const hoverPosRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const hasActivelyPannedRef = useRef<boolean>(false);

  const handleZoomChange = useCallback(
    (newZoomRaw: number | ((prev: number) => number)) => {
      setAdvancedZoom((prev) => {
        const prevUniform = prev.aspectLocked
          ? prev.zoomX
          : Math.max(prev.zoomX, prev.zoomY);
        const nextZoom =
          typeof newZoomRaw === "function" ? newZoomRaw(prevUniform) : newZoomRaw;
        const clampedZoom = clamp2(nextZoom, 0.1, 10);
        if (clampedZoom === prevUniform) return prev;

        let nextZoomX = clampedZoom;
        let nextZoomY = clampedZoom;
        if (!prev.aspectLocked) {
          const ratio = prevUniform > 0.01 ? clampedZoom / prevUniform : 1;
          nextZoomX = clamp2(prev.zoomX * ratio, 0.1, 10);
          nextZoomY = clamp2(prev.zoomY * ratio, 0.1, 10);
        }

        if (
          clampedZoom === 1 &&
          prev.aspectLocked &&
          !hasActiveCropEdges(prev.crop)
        ) {
          return {
            ...prev,
            zoomX: 1,
            zoomY: 1,
            panX: 0,
            panY: 0,
            activeAspectLabel: null,
          };
        }

        let vx = zoomPivotRef.current.vx;
        let vy = zoomPivotRef.current.vy;

        const viewport = getInteractionViewport();
        if (hoverPosRef.current && viewport) {
          const rect = viewport.getBoundingClientRect();
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          const ratio = getInteractionPanRatio();
          vx = ((hoverPosRef.current.clientX - centerX) / ratio - prev.panX) / prevUniform;
          vy = ((hoverPosRef.current.clientY - centerY) / ratio - prev.panY) / prevUniform;
          zoomPivotRef.current = { vx, vy };
        }

        return {
          ...prev,
          zoomX: nextZoomX,
          zoomY: nextZoomY,
          panX: round2(prev.panX + vx * (prevUniform - clampedZoom)),
          panY: round2(prev.panY + vy * (prevUniform - clampedZoom)),
          activeAspectLabel: null,
        };
      });
    },
    [],
  );

  useEffect(() => {
    if (prevIsPlayingRef.current !== isPlaying) {
      setPlaybackIndicator(isPlaying ? "play" : "pause");
      if (playbackIndicatorTimeoutRef.current) {
        clearTimeout(playbackIndicatorTimeoutRef.current);
      }
      playbackIndicatorTimeoutRef.current = setTimeout(() => {
        setPlaybackIndicator(null);
      }, 600);
      prevIsPlayingRef.current = isPlaying;
    }
  }, [isPlaying]);

  useEffect(() => {
    if (
      !isDraggingInfo &&
      !isResizingInfo &&
      !isDraggingLowerPanel &&
      !isPanningVideo &&
      !activeGripResize
    )
      return;

    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingInfo && infoDragRef.current) {
        const dx = e.clientX - infoDragRef.current.startX;
        const dy = e.clientY - infoDragRef.current.startY;
        const vpW = getInteractionViewport()?.clientWidth || getInteractionWindow().innerWidth;
        const vpH = getInteractionViewport()?.clientHeight || getInteractionWindow().innerHeight;
        const panelW = infoPanelRef.current?.offsetWidth || (infoViewMode === "basic" ? basicInfoSize.w : detailedInfoSize.w) || 290;
        const maxX = Math.max(0, vpW - Math.min(panelW, 140));
        const maxY = Math.max(0, vpH - 48);
        const clampedX = Math.max(0, Math.min(maxX, infoDragRef.current.startPosX + dx));
        const clampedY = Math.max(0, Math.min(maxY, infoDragRef.current.startPosY + dy));
        if (infoViewMode === "basic") {
          setBasicInfoPos({
            x: clampedX,
            y: clampedY,
          });
        } else if (infoViewMode === "full") {
          setDetailedInfoPos({
            x: clampedX,
            y: clampedY,
          });
        }
      }
      if (isResizingInfo && infoResizeRef.current) {
        const dx = e.clientX - infoResizeRef.current.startX;
        const scaleChange = dx / infoResizeRef.current.startWidth;
        const newScale = Math.max(0.5, 1 + scaleChange);

        if (infoViewMode === "basic") {
          setBasicInfoSize((prev) => ({
            ...prev,
            w: Math.max(150, infoResizeRef.current!.startWidth * newScale),
          }));
        } else if (infoViewMode === "full") {
          const { axis, startWidth, startHeight, startY } = infoResizeRef.current;
          const viewport = getInteractionViewport();
          const maxW = (viewport?.clientWidth || getInteractionWindow().innerWidth) - 16;
          const maxH = (viewport?.clientHeight || getInteractionWindow().innerHeight) - 16;
          const nextW = Math.max(ADVANCED_INFO_MIN_WIDTH, Math.min(maxW, startWidth + dx));
          const nextH = Math.max(
            ADVANCED_INFO_MIN_HEIGHT,
            Math.min(maxH, startHeight + e.clientY - startY),
          );
          setDetailedInfoSize((prev) => ({
            ...prev,
            w: axis === "y" ? prev.w : nextW,
            h: axis === "x" ? prev.h : nextH,
          }));
        }
      }
      if (isPanningVideo && videoPanRef.current) {
        const dx = e.clientX - videoPanRef.current.startX;
        const dy = e.clientY - videoPanRef.current.startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          hasActivelyPannedRef.current = true;
        }
        const panRatio = getInteractionPanRatio();
        const nextX = round2(videoPanRef.current.startPanX + dx / panRatio);
        const nextY = round2(videoPanRef.current.startPanY + dy / panRatio);
        setAdvancedZoom((prev) => ({
          ...prev,
          panX: nextX,
          panY: nextY,
        }));
      }
      if (activeGripResize && gripResizeRef.current) {
        const dy = e.clientY - gripResizeRef.current.startY;
        // Dragging up (negative dy) increases height, dragging down (positive dy) decreases height
        let newScale = gripResizeRef.current.startScale - dy / 26;
        newScale = Math.max(0.6, Math.min(10.0, Number(newScale.toFixed(2))));
        if (gripResizeRef.current.bar === "current") {
          setCurrentFootageScale?.(newScale);
        } else if (gripResizeRef.current.bar === "footage") {
          setFootageScrubScale?.(newScale);
        } else if (gripResizeRef.current.bar === "album") {
          setAlbumScrubScale?.(newScale);
        }
      }
      if (
        isDraggingLowerPanel &&
        lowerPanelDragRef.current &&
        setThumbnailScale
      ) {
        const dy = e.clientY - lowerPanelDragRef.current.startY;
        // Dragging up (negative dy) increases scale.
        let newScale = lowerPanelDragRef.current.startScale - dy / 52;
        newScale = Math.max(0.6, Math.min(10.0, newScale));
        setThumbnailScale(newScale);

        // Proportionally scale the 3 individual scrub bars, keeping exact ratios
        const ratio = newScale / Math.max(0.01, lowerPanelDragRef.current.startScale);
        const newCurrent = Math.max(0.6, Math.min(10.0, Number((lowerPanelDragRef.current.startCurrentScale * ratio).toFixed(2))));
        const newFootage = Math.max(0.6, Math.min(10.0, Number((lowerPanelDragRef.current.startFootageScale * ratio).toFixed(2))));
        const newAlbum = Math.max(0.6, Math.min(10.0, Number((lowerPanelDragRef.current.startAlbumScale * ratio).toFixed(2))));

        setCurrentFootageScale?.(newCurrent);
        setFootageScrubScale?.(newFootage);
        setAlbumScrubScale?.(newAlbum);
      }
    };

    const handleMouseUp = () => {
      setIsDraggingInfo(false);
      setIsResizingInfo(false);
      setIsDraggingLowerPanel(false);
      setIsPanningVideo(false);
      setActiveGripResize(null);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches && e.touches.length > 0) {
        handleMouseMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY } as MouseEvent);
      }
    };

    const handleTouchEnd = () => {
      handleMouseUp();
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("touchmove", handleTouchMove, { passive: true });
    document.addEventListener("touchend", handleTouchEnd);
    document.addEventListener("touchcancel", handleTouchEnd);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [
    isDraggingInfo,
    isResizingInfo,
    isDraggingLowerPanel,
    isPanningVideo,
    activeGripResize,
    currentFootageScale,
    footageScrubScale,
    albumScrubScale,
    setThumbnailScale,
    setCurrentFootageScale,
    setFootageScrubScale,
    setAlbumScrubScale,
  ]);
  const [copiedStatus, setCopiedStatus] = useState<"dir" | "file" | null>(null);
  const [acknowledgedLimit, setAcknowledgedLimit] = useState(false);
  const [currentLimitHit, setCurrentLimitHit] = useState(false);
  const [scrubBarModeState, setScrubBarMode] = useState<"detailed" | "basic" | "compact" | "minimal">(() => {
    if (initialPlayerUiState?.scrubBarMode) {
      return initialPlayerUiState.scrubBarMode;
    }
    const saved = cfgStorage.getItem("stitch_dvr_scrub_bar_mode");
    if (saved === "basic" || saved === "compact" || saved === "minimal" || saved === "detailed") {
      return saved;
    }
    if (saved === "advanced") {
      return "detailed";
    }
    return "detailed";
  });
  const scrubBarMode = isMobileView ? "basic" : scrubBarModeState;

  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem("stitch_dvr_scrub_bar_mode", scrubBarModeState);
  }, [scrubBarModeState, cfgStorage]);

  const [compactScrubSource, setCompactScrubSource] = useState<"gapless" | "current" | "timeline">(() => {
    if (initialPlayerUiState?.compactScrubSource) {
      return initialPlayerUiState.compactScrubSource;
    }
    const saved = cfgStorage.getItem("stitch_dvr_compact_scrub_source");
    if (saved === "gapless" || saved === "current" || saved === "timeline") {
      return saved;
    }
    return "gapless";
  });

  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem("stitch_dvr_compact_scrub_source", compactScrubSource);
  }, [compactScrubSource, cfgStorage]);

  const activeTimelineViewLabel = useMemo<"Day" | "Week" | "Month" | "Year" | "Album" | "Custom">(() => {
    const albumStart = albumBounds.start;
    const albumEnd = albumBounds.end;
    const isExactAlbum = timeRangeStart === albumStart && timeRangeEnd === albumEnd;
    const isExactDay = getStartOfDay(timeRangeStart) === timeRangeStart && getEndOfDay(timeRangeStart) === timeRangeEnd;
    const isExactWeek = getStartOfWeek(timeRangeStart) === timeRangeStart && getEndOfWeek(timeRangeStart) === timeRangeEnd;
    const isExactMonth = getStartOfMonth(timeRangeStart) === timeRangeStart && getEndOfMonth(timeRangeStart) === timeRangeEnd;
    const isExactYear = getStartOfYear(timeRangeStart) === timeRangeStart && getEndOfYear(timeRangeStart) === timeRangeEnd;

    if (isExactAlbum) return "Album";
    if (isExactYear) return "Year";
    if (isExactMonth) return "Month";
    if (isExactWeek) return "Week";
    if (isExactDay) return "Day";
    return "Custom";
  }, [albumBounds.start, albumBounds.end, timeRangeStart, timeRangeEnd]);

  const timelineViewHeaderTitle = useMemo(() => {
    const s = new Date(timeRangeStart);
    const e = new Date(timeRangeEnd);
    const d = (timeRangeEnd - timeRangeStart) / 86400000;
    if (d <= 1) {
      const dateStr = s.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      return `Day View: ${dateStr}`;
    }
    if (d <= 8) {
      const sMonth = s.toLocaleDateString("en-US", { month: "short" });
      const eMonth = e.toLocaleDateString("en-US", { month: "short" });
      const sYear = s.getFullYear();
      const eYear = e.getFullYear();
      const sDay = s.getDate();
      const eDay = e.getDate();

      if (sYear === eYear) {
        if (sMonth === eMonth) {
          return `Week View: ${sMonth} ${sDay} to ${eDay}, ${sYear}`;
        }
        return `Week View: ${sMonth} ${sDay} to ${eMonth} ${eDay}, ${sYear}`;
      }
      return `Week View: ${sMonth} ${sDay}, ${sYear} to ${eMonth} ${eDay}, ${eYear}`;
    }
    if (d <= 32) {
      const sMonth = s.toLocaleDateString("en-US", { month: "short" });
      const eMonth = e.toLocaleDateString("en-US", { month: "short" });
      const sYear = s.getFullYear();
      const eYear = e.getFullYear();
      const sDay = s.getDate();
      const eDay = e.getDate();

      const isFullMonth =
        sDay === 1 &&
        eDay === new Date(eYear, e.getMonth() + 1, 0).getDate() &&
        sMonth === eMonth &&
        sYear === eYear;

      if (isFullMonth) {
        return `Month View: ${sMonth} ${sYear}`;
      } else if (sYear === eYear && sMonth === eMonth) {
        return `Month View: ${sMonth} ${sDay} to ${eDay}, ${sYear}`;
      } else if (sYear === eYear) {
        return `Month View: ${sMonth} ${sDay} to ${eMonth} ${eDay}, ${sYear}`;
      }
      return `Month View: ${sMonth} ${sDay}, ${sYear} to ${eMonth} ${eDay}, ${eYear}`;
    }
    if (d <= 366) {
      const sMonth = s.toLocaleDateString("en-US", { month: "short" });
      const eMonth = e.toLocaleDateString("en-US", { month: "short" });
      const sYear = s.getFullYear();
      const eYear = e.getFullYear();
      const sDay = s.getDate();
      const eDay = e.getDate();

      const isFullYear =
        sDay === 1 &&
        s.getMonth() === 0 &&
        eDay === 31 &&
        e.getMonth() === 11 &&
        sYear === eYear;

      if (isFullYear) {
        return `Year View: ${sYear}`;
      } else if (sYear === eYear && sMonth === eMonth) {
        return `Year View: ${sMonth} ${sDay} to ${eDay}, ${sYear}`;
      } else if (sYear === eYear) {
        return `Year View: ${sMonth} ${sDay} to ${eMonth} ${eDay}, ${sYear}`;
      }
      return `Year View: ${sMonth} ${sDay}, ${sYear} to ${eMonth} ${eDay}, ${eYear}`;
    }
    return `Custom View: ${s.toLocaleDateString("en-US", { month: "short", year: "numeric" })} to ${e.toLocaleDateString("en-US", { month: "short", year: "numeric" })}`;
  }, [timeRangeStart, timeRangeEnd]);

  const globalScrubRef = useRef<HTMLDivElement>(null);
  const [globalWidth, setGlobalWidth] = useState<number>(600);
  const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const [zoomSlider, setZoomSlider] = useState<number>(() => initialPlayerUiState?.zoomSlider ?? 0);
  const [continuousZoomState, setContinuousZoomState] = useState<{ startContig: number; endContig: number; spanContig: number; centerContig: number } | null>(
    () => initialPlayerUiState?.continuousZoomState ?? null
  );
  const continuousZoomStateRef = useRef<{ startContig: number; endContig: number; spanContig: number; centerContig: number } | null>(
    initialPlayerUiState?.continuousZoomState ?? null
  );
  const isZoomingRef = useRef(false);
  const skipInitialZoomResetRef = useRef(Boolean(initialPlayerUiState?.zoomSlider));
  const [zoomPlaybackMode, setZoomPlaybackMode] = useState<"loop" | "continuous">(
    () => initialPlayerUiState?.zoomPlaybackMode ?? "continuous"
  );
  const zoomPlaybackModeRef = useRef<"loop" | "continuous">(initialPlayerUiState?.zoomPlaybackMode ?? "continuous");
  const zoomSliderRef = useRef<number>(initialPlayerUiState?.zoomSlider ?? 0);

  useEffect(() => {
    zoomSliderRef.current = zoomSlider;
  }, [zoomSlider]);

  const handleSetZoomPlaybackMode = (mode: "loop" | "continuous") => {
    setZoomPlaybackMode(mode);
    zoomPlaybackModeRef.current = mode;
  };

  useEffect(() => {
    if (skipInitialZoomResetRef.current) {
      skipInitialZoomResetRef.current = false;
      isZoomingRef.current = false;
      return;
    }
    if (!isZoomingRef.current) {
      setZoomSlider(0);
      setContinuousZoomState(null);
      continuousZoomStateRef.current = null;
    }
    isZoomingRef.current = false;
  }, [timeRangeStart, timeRangeEnd, daypartFilter]);

  const handleZoomPointerDown = () => {
    isZoomingRef.current = true;
  };

  const handleZoomPointerUp = () => {
    isZoomingRef.current = false;
  };

  const handleTimelineZoomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setZoomSlider(val);

    if (val === 0) {
      setContinuousZoomState(null);
      continuousZoomStateRef.current = null;
      return;
    }

    const baseSpan = Math.max(1000, continuousMap.totalContig);
    const currentFps = (activeVideo?.fps && activeVideo.fps > 0) ? activeVideo.fps : (activeFpsRef.current || 30);
    const frameMs = 1000 / currentFps;
    // Minimum zoom span down to approximately 15 frames
    const targetSpan = Math.max(frameMs, Math.round(15 * frameMs));

    if (baseSpan <= targetSpan) {
      setContinuousZoomState(null);
      continuousZoomStateRef.current = null;
      return;
    }

    // Smooth logarithmic mapping across 0-1000 slider range
    const t = Math.max(0, Math.min(1, val / 1000));
    const zoomedSpan = Math.exp(
      Math.log(baseSpan) + (Math.log(targetSpan) - Math.log(baseSpan)) * t
    );

    // Active scrub position: keep active playhead directly centered
    const center = getCurrentContigTimeMs();
    const halfSpan = zoomedSpan / 2;

    let startContig = center - halfSpan;
    if (startContig < 0) {
      startContig = 0;
    }
    let endContig = startContig + zoomedSpan;
    if (endContig > baseSpan) {
      endContig = baseSpan;
      startContig = Math.max(0, endContig - zoomedSpan);
    }

    const newState = { startContig, endContig, spanContig: zoomedSpan, centerContig: center };
    setContinuousZoomState(newState);
    continuousZoomStateRef.current = newState;
  };

  const [showCustomRangeModal, setShowCustomRangeModal] = useState(false);
  const [customStartStr, setCustomStartStr] = useState("");
  const [customEndStr, setCustomEndStr] = useState("");

  const openCustomModal = () => {
    const toDatetimeLocal = (ts: number) => {
      const d = new Date(ts);
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      return d.toISOString().slice(0, 19);
    };
    setCustomStartStr(toDatetimeLocal(timeRangeStart));
    setCustomEndStr(toDatetimeLocal(timeRangeEnd));
    setShowCustomRangeModal(true);
  };

  const handleApplyCustomRange = () => {
    const startTs = new Date(customStartStr).getTime();
    const endTs = new Date(customEndStr).getTime();
    if (!isNaN(startTs) && !isNaN(endTs) && startTs < endTs && onChangeTimeRange) {
      onChangeTimeRange(startTs, endTs);
    }
    setShowCustomRangeModal(false);
  };

  const renderableGlobalBlocks = useMemo(() => {
    if (!durationMs || durationMs === 0 || sortedVideos.length === 0) return [];

    const gw = Math.max(globalWidth || 600, 100);
    // Cap total rendered scrub blocks for silky 60fps even on 100k+ item databases
    const maxBlocks = Math.min(thumbnailLimit, 240);
    const baseMinPct = (minScrubThumbnailSize / gw) * 100;
    const adaptiveMinPct = Math.max(baseMinPct, (1 / maxBlocks) * 100);

    const sorted = sortedVideos;
    const len = sorted.length;

    // Binary search lower bound for visible range [timeRangeStart, timeRangeEnd]
    let startIdx = 0;
    if (len > 256) {
      let lo = 0;
      let hi = len;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const mv = sorted[mid];
        if (mv.startTime + mv.duration * 1000 < timeRangeStart) lo = mid + 1;
        else hi = mid;
      }
      startIdx = Math.max(0, lo - 1);
    }

    const renderBlocks: any[] = [];
    let currentCluster: any = null;
    const MAX_CLUSTER_SAMPLES = 8;

    const finalizeClusterMid = (cluster: any) => {
      // O(1) midpoint pick using sampled representatives (never loops 10k+ items!)
      const arr = cluster._midArr as VideoFile[];
      if (arr && arr.length > 0) {
        const rep = arr[Math.floor(arr.length / 2)];
        cluster.id = rep.id;
        cluster.file = rep.file;
        cluster.originalId = rep.id;
        cluster.originalVideo = rep;
        // Keep only capped samples on clusterVideos for memory safety
        if (cluster.clusterVideos.length > MAX_CLUSTER_SAMPLES) {
          cluster.clusterVideos = cluster.clusterVideos.slice(0, MAX_CLUSTER_SAMPLES);
        }
        delete cluster._midArr;
      }
    };

    for (let i = startIdx; i < len; i++) {
      const v = sorted[i];
      if (v.startTime > timeRangeEnd) break;
      const startPct = ((v.startTime - timeRangeStart) / durationMs) * 100;
      const widthPct = ((v.duration * 1000) / durationMs) * 100;

      if (startPct > 100 || startPct + widthPct < 0) continue;

      if (widthPct < adaptiveMinPct) {
        if (!currentCluster) {
          currentCluster = {
            id: v.id,
            originalId: v.id,
            originalVideo: v,
            file: v.file,
            name: v.name,
            startTime: v.startTime,
            duration: v.duration,
            startPct,
            widthPct,
            clusterCount: 1,
            clusterVideos: [v],
            _midArr: [v],
          };
          renderBlocks.push(currentCluster);
        } else {
          const clusterEndPct = Math.max(
            currentCluster.startPct + currentCluster.widthPct,
            startPct + widthPct,
          );
          currentCluster.widthPct = clusterEndPct - currentCluster.startPct;
          currentCluster.clusterCount += 1;
          if (currentCluster.clusterVideos.length < MAX_CLUSTER_SAMPLES) {
            currentCluster.clusterVideos.push(v);
          }
          // Track midpoint cheaply via power-of-2 reservoir stride (max 9 samples kept)
          const c = currentCluster.clusterCount;
          if (c <= 9 || (c & (c - 1)) === 0) {
            currentCluster._midArr.push(v);
          }

          if (currentCluster.widthPct >= adaptiveMinPct) {
            finalizeClusterMid(currentCluster);
            currentCluster = null;
          }
        }
      } else {
        if (currentCluster) {
          finalizeClusterMid(currentCluster);
          currentCluster = null;
        }
        renderBlocks.push({
          id: v.id,
          originalId: v.id,
          originalVideo: v,
          file: v.file,
          name: v.name,
          startTime: v.startTime,
          duration: v.duration,
          startPct,
          widthPct,
        });
      }
    }

    if (currentCluster) {
      finalizeClusterMid(currentCluster);
    }

    return renderBlocks;
  }, [
    sortedVideos,
    timeRangeStart,
    timeRangeEnd,
    durationMs,
    minScrubThumbnailSize,
    globalWidth,
    thumbnailLimit,
  ]);

  const timelineTicks = useMemo(() => {
    const ticks: { pct: number; label: string; timestamp: number }[] = [];
    if (globalWidth === 0 || durationMs === 0) return ticks;

    const maxTicks = Math.max(2, Math.floor(globalWidth / 100));
    const rangeDays = (timeRangeEnd - timeRangeStart) / 86400000;

    if (rangeDays <= 1.1) {
      // Day view: 24h
      const candidateIntervals = [1, 2, 3, 4, 6, 8, 12];
      let chosenInterval = 12;
      for (const inv of candidateIntervals) {
        if (24 / inv <= maxTicks) {
          chosenInterval = inv;
          break;
        }
      }
      const startDt = new Date(timeRangeStart);
      startDt.setMinutes(0, 0, 0);
      let curTs = startDt.getTime();
      let iterSafety = 0;
      while (curTs <= timeRangeEnd && iterSafety++ < 200) {
        if (curTs >= timeRangeStart) {
          const d = new Date(curTs);
          ticks.push({
            pct: ((curTs - timeRangeStart) / durationMs) * 100,
            label: d.toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            }),
            timestamp: curTs,
          });
        }
        curTs += Math.max(1, chosenInterval) * 60 * 60 * 1000;
      }
    } else if (rangeDays <= 8) {
      // Week view
      const candidateIntervals = [1, 2, 3];
      let chosenInterval = 3;
      for (const inv of candidateIntervals) {
        if (rangeDays / inv <= maxTicks) {
          chosenInterval = inv;
          break;
        }
      }
      const startDt = new Date(timeRangeStart);
      startDt.setHours(0, 0, 0, 0);
      let curTs = startDt.getTime();
      let iterSafety = 0;
      while (curTs <= timeRangeEnd && iterSafety++ < 200) {
        if (curTs >= timeRangeStart) {
          const d = new Date(curTs);
          ticks.push({
            pct: ((curTs - timeRangeStart) / durationMs) * 100,
            label: d.toLocaleDateString([], { month: "short", day: "numeric" }),
            timestamp: curTs,
          });
        }
        curTs += Math.max(1, chosenInterval) * 24 * 60 * 60 * 1000;
      }
    } else if (rangeDays <= 32) {
      // Month view
      const candidateIntervals = [1, 2, 3, 4, 5, 7, 10, 15];
      let chosenInterval = 15;
      for (const inv of candidateIntervals) {
        if (rangeDays / inv <= maxTicks) {
          chosenInterval = inv;
          break;
        }
      }
      const startDt = new Date(timeRangeStart);
      startDt.setHours(0, 0, 0, 0);
      let curTs = startDt.getTime();
      let iterSafety = 0;
      while (curTs <= timeRangeEnd && iterSafety++ < 200) {
        if (curTs >= timeRangeStart) {
          const d = new Date(curTs);
          ticks.push({
            pct: ((curTs - timeRangeStart) / durationMs) * 100,
            label: d.toLocaleDateString([], { month: "short", day: "numeric" }),
            timestamp: curTs,
          });
        }
        const next = new Date(curTs);
        next.setDate(next.getDate() + Math.max(1, chosenInterval));
        curTs = next.getTime();
      }
    } else {
      // Year view & Multi-year large albums
      const candidateIntervals = [1, 2, 3, 4, 6, 12];
      let chosenInterval = 12;
      for (const inv of candidateIntervals) {
        if (rangeDays / 30 / inv <= maxTicks) {
          chosenInterval = inv;
          break;
        }
      }
      // For very large albums (multiple years), scale interval so we never freeze or create thousands of ticks
      if (chosenInterval === 12 && rangeDays / 30 / 12 > maxTicks) {
        chosenInterval = Math.max(12, Math.ceil((rangeDays / 30) / Math.max(2, maxTicks) / 12) * 12);
      }
      const startDt = new Date(timeRangeStart);
      startDt.setDate(1);
      startDt.setHours(0, 0, 0, 0);
      let curTs = startDt.getTime();
      let iterSafety = 0;
      while (curTs <= timeRangeEnd && iterSafety++ < 200) {
        if (curTs >= timeRangeStart) {
          const d = new Date(curTs);
          ticks.push({
            pct: ((curTs - timeRangeStart) / durationMs) * 100,
            label: d.toLocaleDateString([], {
              month: "short",
              year: "numeric",
            }),
            timestamp: curTs,
          });
        }
        const next = new Date(curTs);
        next.setMonth(next.getMonth() + Math.max(1, chosenInterval));
        curTs = next.getTime();
      }

      // Explicitly guarantee Beginning (0%) and End Point (100%) ticks for Custom View
      const startLabel = new Date(timeRangeStart).toLocaleDateString([], { month: "short", year: "numeric" });
      const endLabel = new Date(timeRangeEnd).toLocaleDateString([], { month: "short", year: "numeric" });
      if (!ticks.some((t) => t.pct <= 3)) {
        ticks.unshift({ pct: 0, label: startLabel, timestamp: timeRangeStart });
      }
      if (!ticks.some((t) => t.pct >= 97)) {
        ticks.push({ pct: 100, label: endLabel, timestamp: timeRangeEnd });
      }
    }

    return ticks;
  }, [globalWidth, timeRangeStart, timeRangeEnd, durationMs]);

  const formatBytes = (bytes: number) => {
    if (bytes >= 1048576) {
      return (bytes / 1048576).toFixed(2) + " MB";
    }
    return (bytes / 1024).toFixed(1) + " KB";
  };

  const getCodecInfo = (video: VideoFile) => {
    if (!video) return "Unknown";
    if (isPhoto(video.file as unknown as File)) return "Image (JPEG/PNG)";
    if (activeStreamProbeRef.current?.videoId === video.id && activeStreamProbeRef.current.probe) {
      return activeStreamProbeRef.current.probe.summary;
    }
    if (codecWarning) return "H.265 / HEVC (Unsupported)";
    const ext = video.name.split(".").pop()?.toLowerCase();
    if (ext === "mov") return "ProRes / HEVC (QuickTime)";
    if (ext === "mkv") return "MKV (Matroska)";
    if (ext === "avi") return "MPEG-4 (AVI)";
    return "H.264 / AVC (MP4)";
  };

  const getBitrateInfo = (video: VideoFile) => {
    if (!video) return "Unknown";
    if (isPhoto(video.file as unknown as File)) return "N/A";
    if (!video.duration || !video.size) return "Unknown";
    const kbps = Math.round((video.size * 8) / video.duration / 1000);
    if (kbps >= 1000) {
      return (kbps / 1000).toFixed(2) + " Mbps";
    }
    return kbps + " Kbps";
  };

  const getDirectoryPath = (video: VideoFile) => {
    const fullPath = video.absolutePath || video.file?.webkitRelativePath || "";
    if (!fullPath) return "/";
    const lastSlashIdx = Math.max(
      fullPath.lastIndexOf("/"),
      fullPath.lastIndexOf("\\"),
    );
    if (lastSlashIdx !== -1) {
      return fullPath.substring(0, lastSlashIdx) || "/";
    }
    return "/";
  };

  const [activeVideoGpsProbeTick, setActiveVideoGpsProbeTick] = useState(0);
  useEffect(() => {
    const onDetails = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || !activeVideo?.id || detail.videoId === activeVideo.id) {
        setActiveVideoGpsProbeTick((n) => n + 1);
      }
    };
    const onGpsProgress = () => {
      setActiveVideoGpsProbeTick((n) => n + 1);
    };
    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
    window.addEventListener(ALBUM_GPS_PROGRESS_EVENT, onGpsProgress);
    return () => {
      window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
      window.removeEventListener(ALBUM_GPS_PROGRESS_EVENT, onGpsProgress);
    };
  }, [activeVideo?.id]);

  const [calcGpsSettings, setCalcGpsSettings] = useState<CalculatedGpsSettings>(() =>
    getCalculatedGpsSettings(),
  );
  const [gpsCopiedKey, setGpsCopiedKey] = useState<string | null>(null);
  const [calcGpsCalculating, setCalcGpsCalculating] = useState(false);
  const [calcGpsFailedMap, setCalcGpsFailedMap] = useState<Record<string, CalculatedGpsDiagnosis>>({});
  const [calcGpsFailureModal, setCalcGpsFailureModal] = useState<{
    videoName: string;
    diagnosis: CalculatedGpsDiagnosis;
  } | null>(null);

  useEffect(() => {
    const onCalcChange = (e: Event) => {
      const detail = (e as CustomEvent<CalculatedGpsSettings>).detail;
      setCalcGpsSettings(detail || getCalculatedGpsSettings());
      setActiveVideoGpsProbeTick((n) => n + 1);
    };
    const onGpsOverrideOrRerun = () => {
      setActiveVideoGpsProbeTick((n) => n + 1);
    };
    window.addEventListener(CALCULATED_GPS_SETTINGS_EVENT, onCalcChange);
    window.addEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, onGpsOverrideOrRerun);
    window.addEventListener(RERUN_GPS_INFERENCE_EVENT, onGpsOverrideOrRerun);
    return () => {
      window.removeEventListener(CALCULATED_GPS_SETTINGS_EVENT, onCalcChange);
      window.removeEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, onGpsOverrideOrRerun);
      window.removeEventListener(RERUN_GPS_INFERENCE_EVENT, onGpsOverrideOrRerun);
    };
  }, []);

  useEffect(() => {
    if (!calcGpsFailureModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setCalcGpsFailureModal(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [calcGpsFailureModal]);

  const resolveRealGpsForPoolItem = useCallback((item: any): GpsCoordinates | null => {
    const eff = getEffectiveGpsCoords(item as VideoFile);
    if (eff) return eff;
    const cached = getAnyCachedGpsCoordsForVideo(item as VideoFile);
    return cached?.coords || null;
  }, []);

  const activeVideoGpsInfo = useMemo(() => {
    if (!activeVideo) {
      return {
        coords: null as GpsCoordinates | null,
        coordStr: null as string | null,
        mapsUrl: null as string | null,
        displayText: "N/A",
        geo: null as ReturnType<typeof reverseGeocodeCoords> | null,
      };
    }
    const det = getCachedMediaDetails(activeVideo);
    const cachedIndex = getAnyCachedGpsCoordsForVideo(activeVideo);
    const coords = getEffectiveGpsCoords(activeVideo, det) || cachedIndex?.coords || null;
    if (!coords) {
      return {
        coords: null,
        coordStr: null,
        mapsUrl: null,
        displayText: "N/A",
        geo: null,
      };
    }
    const geo = reverseGeocodeCoords(coords);
    const coordStr = formatGpsForGoogleMaps(coords);
    const mapsUrl = getGoogleMapsSearchUrl(coords);
    const text = geo.isOcean
      ? `${geo.label} (${coordStr})`
      : getEffectiveLocationText(activeVideo, det) ||
        cachedIndex?.loc ||
        geo.label ||
        coordStr ||
        "N/A";
    return {
      coords,
      coordStr,
      mapsUrl,
      displayText: text,
      geo,
    };
  }, [activeVideo, activeVideoGpsProbeTick]);

  const activeVideoGpsDisplay = activeVideoGpsInfo.displayText;

  const activeVideoCalculatedGps = useMemo(() => {
    if (!activeVideo || activeVideoGpsInfo.coords || !calcGpsSettings.enabled) {
      return null;
    }
    const sortedPool = allVideosIndex.sorted;
    const pool = sortedPool && sortedPool.length > 0
      ? sortedPool
      : getActiveAlbumVideosForCalculatedGps();
    if (!pool || pool.length === 0) return null;
    return computeCalculatedGpsForItem(
      activeVideo,
      pool,
      calcGpsSettings,
      resolveRealGpsForPoolItem,
      pool === sortedPool,
    );
  }, [
    activeVideo,
    activeVideoGpsInfo.coords,
    calcGpsSettings,
    allVideosIndex.sorted,
    activeVideoGpsProbeTick,
    resolveRealGpsForPoolItem,
  ]);

  const activeLocationParts = useMemo<LocationParts>(() => {
    const coords = activeVideoGpsInfo.coords || activeVideoCalculatedGps?.coords || null;
    return getLocationParts(coords, activeVideoGpsInfo.coords ? activeVideoGpsInfo.displayText : activeVideoCalculatedGps?.locationLabel);
  }, [activeVideoGpsInfo, activeVideoCalculatedGps]);

  const activeCalcAttemptKey = useMemo(() => {
    if (!activeVideo) return "";
    return `${activeVideo.id}::${calcGpsSettings.enabled ? 1 : 0}::${calcGpsSettings.maxHours}::${calcGpsSettings.maxFolderSteps}`;
  }, [activeVideo, calcGpsSettings.enabled, calcGpsSettings.maxHours, calcGpsSettings.maxFolderSteps]);

  const activeCalcFailure = activeCalcAttemptKey ? calcGpsFailedMap[activeCalcAttemptKey] || null : null;

  const handleForceCalculateGps = useCallback(async () => {
    if (!activeVideo || !calcGpsSettings.enabled || calcGpsCalculating) return;
    const attemptKey = `${activeVideo.id}::${calcGpsSettings.enabled ? 1 : 0}::${calcGpsSettings.maxHours}::${calcGpsSettings.maxFolderSteps}`;
    setCalcGpsCalculating(true);
    try {
      // First make sure embedded GPS metadata for this specific file has been probed
      let det = getCachedMediaDetails(activeVideo);
      if (!det) {
        det = await Promise.race([
          requestMediaFileDetails(activeVideo, true).catch(() => null),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3500)),
        ]);
      }
      const realNow =
        getEffectiveGpsCoords(activeVideo, det) ||
        getAnyCachedGpsCoordsForVideo(activeVideo)?.coords ||
        null;
      if (realNow) {
        setCalcGpsFailedMap((prev) => {
          if (!prev[attemptKey]) return prev;
          const next = { ...prev };
          delete next[attemptKey];
          return next;
        });
        setActiveVideoGpsProbeTick((n) => n + 1);
        return;
      }

      const sortedPool = allVideosIndex.sorted;
      const pool =
        sortedPool && sortedPool.length > 0
          ? sortedPool
          : getActiveAlbumVideosForCalculatedGps() || [];
      const diagnosis = diagnoseCalculatedGpsForItem(
        activeVideo,
        pool,
        calcGpsSettings,
        resolveRealGpsForPoolItem,
      );

      if (diagnosis.match) {
        setCalcGpsFailedMap((prev) => {
          if (!prev[attemptKey]) return prev;
          const next = { ...prev };
          delete next[attemptKey];
          return next;
        });
        setActiveVideoGpsProbeTick((n) => n + 1);
        return;
      }

      setCalcGpsFailedMap((prev) => ({ ...prev, [attemptKey]: diagnosis }));
      setCalcGpsFailureModal({
        videoName: activeVideo.name,
        diagnosis,
      });
    } finally {
      setCalcGpsCalculating(false);
    }
  }, [
    activeVideo,
    calcGpsSettings,
    calcGpsCalculating,
    allVideosIndex.sorted,
    resolveRealGpsForPoolItem,
  ]);

  const handleCopyGpsForMaps = useCallback((coords: GpsCoordinates, key: string) => {
    const str = formatGpsForGoogleMaps(coords);
    if (!str) return;
    navigator.clipboard?.writeText(str).catch(() => {});
    setGpsCopiedKey(key);
    window.setTimeout(() => {
      setGpsCopiedKey((cur) => (cur === key ? null : cur));
    }, 1800);
  }, []);

  const [scrubState, setScrubState] = useState<{
    barType: "active" | "continuous" | "global";
    rect: DOMRect;
    lastX: number;
    currentPct: number;
    wasPlaying: boolean;
    slowScrubFactor: number;
    maxSlowScrubFactor: number;
    holdEngaged: boolean;
  } | null>(null);

  const [scrubHoldMessage, setScrubHoldMessage] = useState<string | null>(null);

  const [hoverState, setHoverState] = useState<{
    clientX: number;
    clientY: number;
    time: number;
    video: VideoFile | null;
  } | null>(null);

  const pendingHoverStateRef = useRef<{
    clientX: number;
    clientY: number;
    time: number;
    video: VideoFile | null;
  } | null | undefined>(undefined);
  const hoverRafRef = useRef<number | null>(null);
  const hoverStateRef = useRef(hoverState);
  hoverStateRef.current = hoverState;

  const scheduleHoverState = useCallback(
    (next: { clientX: number; clientY: number; time: number; video: VideoFile | null } | null) => {
      if (next === null) {
        if (hoverRafRef.current !== null) {
          cancelAnimationFrame(hoverRafRef.current);
          hoverRafRef.current = null;
        }
        pendingHoverStateRef.current = undefined;
        if (hoverStateRef.current !== null) {
          hoverStateRef.current = null;
          setHoverState(null);
        }
        return;
      }

      const prev = hoverStateRef.current;
      if (
        prev &&
        prev.video?.id === next.video?.id &&
        Math.abs(prev.clientX - next.clientX) < 2 &&
        Math.abs(prev.clientY - next.clientY) < 2 &&
        Math.abs(prev.time - next.time) < 40
      ) {
        return;
      }

      pendingHoverStateRef.current = next;
      if (hoverRafRef.current !== null) return;
      hoverRafRef.current = requestAnimationFrame(() => {
        hoverRafRef.current = null;
        const pending = pendingHoverStateRef.current;
        pendingHoverStateRef.current = undefined;
        if (pending !== undefined) {
          hoverStateRef.current = pending;
          setHoverState(pending);
        }
      });
    },
    [],
  );

  useEffect(() => {
    if (hoverState && hoverState.video) {
      ThumbnailPrioritization.hoveredVideo = hoverState.video;
      ThumbnailPrioritization.hoveredTime = Date.now();
    } else {
      ThumbnailPrioritization.hoveredVideo = null;
    }
  }, [hoverState]);

  const prevIsPlayingForCoordRef = useRef(false);
  useEffect(() => {
    const isScrubbingNow = scrubState !== null;
    ThumbnailPrioritization.isScrubbing = isScrubbingNow;
    ThumbnailPrioritization.isPlaying = isPlaying;
    if (!isPlaying) resumeMapThumbnails();

    if (isScrubbingNow) {
      markUiActivity(400);
    }

    const wasPlaying = prevIsPlayingForCoordRef.current;
    prevIsPlayingForCoordRef.current = isPlaying;

    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    if (isPlaying && !wasPlaying) {
      resetActiveVideoDwell();
      notifyPlaybackTransition(650);
      settleTimer = setTimeout(() => {
        processFilmstripQueue();
      }, getFilmstripSettings().startDelaySec * 1000 + 50);
    } else if (!isPlaying && wasPlaying) {
      resetFootageScrubCancelOnPause();
      processFilmstripQueue();
      pumpVideoThumbQueue();
    }

    if (wasPlaying !== isPlaying) {
      window.dispatchEvent(
        new CustomEvent("playback-state-change", { detail: { isPlaying } })
      );
    }

    return () => {
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, [scrubState, isPlaying]);

  const lastHoverFocusUpdateRef = useRef<number>(0);
  const objectUrlCacheRef = useRef<Map<File, string>>(new Map());
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [filmstrips, setFilmstrips] = useState<Record<string, string>>({});
  const [activeFilmstrip, setActiveFilmstrip] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    video: VideoFile;
    targetBlock?: any;
    /** Opened on the picture instead of a scrub bar. */
    isOnPicture?: boolean;
  } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
    ready: boolean;
  }>({ left: 0, top: 0, maxHeight: 520, ready: false });

  // Thumbnail Regenerator Modal Target State
  const [regenModalVideo, setRegenModalVideo] = useState<VideoFile | null>(null);
  const [regenModalBlock, setRegenModalBlock] = useState<any | null>(null);

  useLayoutEffect(() => {
    if (!contextMenu) {
      setContextMenuPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const el = contextMenuRef.current;
    const margin = 8;
    const vw = getInteractionWindow().innerWidth;
    const vh = getInteractionWindow().innerHeight;
    const measuredW = el ? el.offsetWidth : 240;
    const measuredH = el ? el.scrollHeight : 440;

    let left = contextMenu.x;
    if (left + measuredW + margin > vw) {
      left = Math.max(margin, contextMenu.x - measuredW);
    } else {
      left = Math.max(margin, Math.min(left, vw - measuredW - margin));
    }

    const spaceBelow = Math.max(0, vh - contextMenu.y - margin);
    const spaceAbove = Math.max(0, contextMenu.y - margin);

    if (measuredH <= spaceBelow) {
      setContextMenuPos({
        left,
        top: Math.max(margin, contextMenu.y),
        bottom: undefined,
        maxHeight: Math.max(120, spaceBelow),
        ready: true,
      });
    } else if (measuredH <= spaceAbove || spaceAbove > spaceBelow) {
      setContextMenuPos({
        left,
        top: undefined,
        bottom: Math.max(margin, vh - contextMenu.y),
        maxHeight: Math.max(120, spaceAbove),
        ready: true,
      });
    } else {
      setContextMenuPos({
        left,
        top: Math.max(margin, contextMenu.y),
        bottom: undefined,
        maxHeight: Math.max(120, spaceBelow),
        ready: true,
      });
    }
  }, [contextMenu, activeAlbum, isRepeatingActiveVideo, activeVideo?.id]);

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = (e: MouseEvent | PointerEvent) => {
      const menuEl = contextMenuRef.current || document.getElementById("footage-context-menu");
      if (menuEl && e.target && menuEl.contains(e.target as Node)) {
        return;
      }
      setContextMenu(null);
    };
    const handleScrollOrResize = () => setContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("pointerdown", closeMenu, true);
    window.addEventListener("scroll", handleScrollOrResize, { passive: true, capture: true });
    window.addEventListener("resize", handleScrollOrResize, { passive: true });
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", closeMenu, true);
      window.removeEventListener("scroll", handleScrollOrResize, { capture: true });
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  const rootDriveLetter = useMemo(() => {
    for (const v of videos) {
      const abs = v.absolutePath || (v.file as any)?.absolutePath;
      if (abs) {
        const m = abs.match(/^([a-zA-Z]):/);
        if (m) return `${m[1].toUpperCase()}:`;
      }
    }
    return "E:";
  }, [videos]);

  const getFullFilePath = (video: VideoFile) => {
    if (video.absolutePath) {
      return video.absolutePath.replace(/\//g, "\\");
    }
    const rel = (video.relativePath || video.file?.webkitRelativePath || "").replace(/\//g, "\\");
    if (rel) {
      if (rel.match(/^[a-zA-Z]:/) || rel.startsWith("\\\\")) {
        return rel;
      }
      return `${rootDriveLetter}\\${rel.replace(/^[\\\/]+/, "")}`;
    }
    return `${rootDriveLetter}\\${video.name}`;
  };

  const getParentDirectory = (video: VideoFile) => {
    const full = getFullFilePath(video);
    if (full.includes("\\")) {
      const parts = full.split("\\");
      parts.pop();
      const dir = parts.join("\\");
      return dir.endsWith("\\") ? dir : `${dir}\\`;
    }
    return `${rootDriveLetter}\\`;
  };

  const getRevealFilePath = (video: VideoFile): string => {
    const raw =
      video.absolutePath ||
      (video.file as any)?.__tauriPath ||
      (video.file as any)?.absolutePath ||
      (video.file as any)?.nativePath ||
      (video.file as any)?.path ||
      "";
    if (raw) {
      return String(raw).replace(/\//g, "\\");
    }
    return getFullFilePath(video);
  };

  const videoRef1 = useRef<HTMLVideoElement>(null);
  const videoRef2 = useRef<HTMLVideoElement>(null);
  const [activeVideoIndex, setActiveVideoIndex] = useState<1 | 2>(1);

  useEffect(() => {
    if (
      !audioDspSettings.eqEnabled &&
      !audioDspSettings.waveformVisible &&
      !isAudioStudioOpen
    ) {
      return;
    }
    if (videoRef1.current) kinetiFieldEngine.attachMediaElement(videoRef1.current);
    if (videoRef2.current) kinetiFieldEngine.attachMediaElement(videoRef2.current);
    if (companionAudioRef.current) kinetiFieldEngine.attachMediaElement(companionAudioRef.current);
    if (isPlaying) {
      kinetiFieldEngine.resumeIfNeeded();
    }
  }, [
    audioDspSettings.eqEnabled,
    audioDspSettings.waveformVisible,
    isAudioStudioOpen,
    isPlaying,
    activeVideo?.id,
    activeVideoIndex,
    extractedAudioUrl,
    mediaMountTick,
  ]);

  const videoRef = {
    get current() {
      return activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
    },
  };

  const playerContainerRef = useRef<HTMLDivElement>(null);
  const lowerPanelRef = useRef<HTMLDivElement>(null);
  const [lowerPanelHeight, setLowerPanelHeight] = useState(0);

  useEffect(() => {
    if (!lowerPanelRef.current) return;
    const observer = new ResizeObserver((entries) => {
      setLowerPanelHeight(entries[0].contentRect.height);
    });
    observer.observe(lowerPanelRef.current);
    return () => observer.disconnect();
  }, []);

  // The undocked window has its own size, so its controls wrap to a different height.
  const [popupLowerPanelEl, setPopupLowerPanelEl] = useState<HTMLDivElement | null>(null);
  const [popupLowerPanelHeight, setPopupLowerPanelHeight] = useState(0);
  useEffect(() => {
    if (!popupLowerPanelEl) return;
    const observer = new ResizeObserver(() => {
      // 0 while the controls are hidden: keep the last height so the info panel doesn't jump.
      if (popupLowerPanelEl.offsetHeight) setPopupLowerPanelHeight(popupLowerPanelEl.offsetHeight);
    });
    observer.observe(popupLowerPanelEl);
    return () => observer.disconnect();
  }, [popupLowerPanelEl]);

  const videoViewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: 1280,
    h: 720,
  });
  const mainViewportSize = viewportSize;
  useEffect(() => {
    const el = videoViewportRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setViewportSize((prev) =>
          Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
            ? prev
            : { w: r.width, h: r.height },
        );
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [mainFullscreen, setIsFullscreen] = useState(false);
  const [mainFullWindow, setIsFullWindow] = useState(false);
  const [mainFullViewport, setIsFullViewport] = useState<boolean>(() => {
    if (initialPlayerUiState?.isFullViewport !== undefined) {
      return initialPlayerUiState.isFullViewport;
    }
    return cfgStorage.getItem("stitch_dvr_full_viewport") === "true";
  });
  // As a remote control the main window always shows its controls beside the picture.
  const isFullscreen = !isUndocked && mainFullscreen;
  const isFullWindow = !isUndocked && mainFullWindow;
  const isFullViewport = !isUndocked && mainFullViewport;
  const isExpandedMode = isFullViewport;
  const isAnyFullscreen = isFullscreen || isFullWindow || isExpandedMode;
  const isFullscreenPriorityMode = isAnyFullscreen || scrubBarMode === "minimal";
  const isAnyHudMenuOpen =
    (isClockOverlayOpen && isClockMenuOpen) ||
        (isLocationTextOpen && isLocationMenuOpen) ||
    (isAgeClockOverlayOpen && isAgeClockMenuOpen) ||
    (isStopwatchOverlayOpen && isStopwatchMenuOpen) ||
    (isGrowthChartOverlayOpen && isGrowthChartMenuOpen) ||
    Boolean(isPicturePopoverOpen) ||
    Boolean(isAdvancedZoomOpen);

  const wakeLockSentinelRef = useRef<any>(null);
  const isFullscreenPriorityRef = useRef(false);
  const shouldAutoHideControlsRef = useRef(false);
  const shouldHideCursorRef = useRef(false);
  const scrubBarModeDiagRef = useRef(scrubBarMode);
  scrubBarModeDiagRef.current = scrubBarMode;
  const stallStatsRef = useRef({
    count: 0,
    recoveries: 0,
    lastSummary: null as string | null,
  });
  const playbackAnomalyStatsRef = useRef({
    slowdowns: 0,
    dropBursts: 0,
    lastSummary: null as string | null,
    lastWarnWallMs: 0,
  });
  const isAnyFullscreenRef = useRef(false);
  const webglPresenterStatsRef = useRef<WebGLPresenterStats | null>(null);
  const passthroughBackoffRef = useRef<{
    videoId: string | null;
    highProcTicks: number;
    highDropTicks: number;
  }>({
    videoId: null,
    highProcTicks: 0,
    highDropTicks: 0,
  });
  const wglUploadRateRef = useRef<{
    lastTexUploads: number;
    lastUploadFps: number | null;
  }>({
    lastTexUploads: 0,
    lastUploadFps: null,
  });
  const watchdogCountersRef = useRef({
    earlyDroopWakeups: 0,
    hardReloadsSuppressed: 0,
    hardReloadsExecuted: 0,
    consecutiveSuppressedReloads: 0,
    lastHardReloadClipId: null as string | null,
    hardReloadsOnClip: 0,
    lastHardReloadWallMs: 0,
    lastEarlyDroopWakeupMs: 0,
    lastEarlyDroopWarnMs: 0,
  });
  const rootCauseSliceRef = useRef<{
    samples: Array<{ tMs: number; line: string }>;
    lastVidQ: number | null;
    lastPhoQ: number | null;
    lastFsQ: number | null;
  }>({
    samples: [],
    lastVidQ: null,
    lastPhoQ: null,
    lastFsQ: null,
  });
  const reloadGuardRef = useRef<{ activeUntilMs: number; targetTimeSec: number }>({
    activeUntilMs: 0,
    targetTimeSec: 0,
  });
  const transitionDiagRef = useRef<{
    controlsHiddenSinceMs: number;
    cursorHiddenSinceMs: number;
    lastControlsHidden: boolean;
    lastCursorHidden: boolean;
    lastScrubMode: string;
    lastAnyFs: boolean;
    lastVis: string;
    lastFocus: boolean;
    lastPresenterActive: boolean;
    lastMouseMoveWallMs: number;
    lastSummary: string | null;
  }>({
    controlsHiddenSinceMs: 0,
    cursorHiddenSinceMs: 0,
    lastControlsHidden: false,
    lastCursorHidden: false,
    lastScrubMode: "",
    lastAnyFs: false,
    lastVis: typeof document !== "undefined" ? document.visibilityState : "unknown",
    lastFocus:
      typeof document !== "undefined" && typeof document.hasFocus === "function"
        ? document.hasFocus()
        : true,
    lastPresenterActive: false,
    lastMouseMoveWallMs: typeof performance !== "undefined" ? performance.now() : 0,
    lastSummary: null,
  });
  const vfcRingRef = useRef<{
    lastPresentedFrames: number | null;
    lastMediaTime: number | null;
    lastCallbackWallMs: number;
    samples: Array<{
      mediaTime: number;
      intervalMs: number | null;
      procMs: number | null;
      presentDeltaMs: number | null;
    }>;
  }>({
    lastPresentedFrames: null,
    lastMediaTime: null,
    lastCallbackWallMs: 0,
    samples: [],
  });
  const vfcMetricsRef = useRef<{
    supported: boolean;
    count: number;
    lastFrameWallMs: number;
    maxGapMs: number;
  }>({
    supported:
      typeof HTMLVideoElement !== "undefined" &&
      "requestVideoFrameCallback" in HTMLVideoElement.prototype,
    count: 0,
    lastFrameWallMs: 0,
    maxGapMs: 0,
  });
  const playbackTelemetryRef = useRef<{
    windowStartWallMs: number;
    lastLoopWallMs: number;
    rafCount: number;
    rafMaxGapMs: number;
    lastMediaTime: number;
    lastTotalFrames: number | null;
    lastDroppedFrames: number | null;
    lastCorruptedFrames: number | null;
    lastBufAhead: number | null;
    playbackStartedWallMs: number;
    lastLiveMetrics: {
      rafFps: number;
      rafMaxGapMs: number;
      vfcFps: number | null;
      vfcMaxGapMs: number | null;
      decodedFps: number | null;
      droppedPerSec: number | null;
      corruptedPerSec: number | null;
      playbackSpeedRatio: number | null;
    } | null;
  }>({
    windowStartWallMs: 0,
    lastLoopWallMs: 0,
    rafCount: 0,
    rafMaxGapMs: 0,
    lastMediaTime: -1,
    lastTotalFrames: null,
    lastDroppedFrames: null,
    lastCorruptedFrames: null,
    lastBufAhead: null,
    playbackStartedWallMs: 0,
    lastLiveMetrics: null,
  });

  useEffect(() => {
    const active = Boolean(
      isPlaying && isFullscreenPriorityMode && perfSettings.prioritizeFullscreenPlayback,
    );
    isFullscreenPriorityRef.current = active;
    ThumbnailPrioritization.isFullscreenPriorityActive = active;
    if (!isPlaying || !isActive) {
      ThumbnailPrioritization.controlsHiddenDuringPlayback = false;
      ThumbnailPrioritization.isActiveVideoHevcOr4k = false;
      ThumbnailPrioritization.prebufferInFlight = false;
    }
    void syncPlaybackPowerPriorityToTauri(
      Boolean(isPlaying && isActive),
      Boolean(isFullscreenPriorityMode),
    );
    void refreshOsPowerThrottlingProbe();
    if (!active && !isPlaying) {
      processFilmstripQueue();
      pumpVideoThumbQueue();
    }
    if (!isPlaying || !isActive) return;
    // Periodically refresh Windows process priority & EcoQoS opt-out so late-spawned WebView2
    // MediaFoundation/GPU utility child processes never fall back into background throttling.
    const refreshId = window.setInterval(() => {
      void syncPlaybackPowerPriorityToTauri(
        Boolean(isPlaying && isActive),
        Boolean(isFullscreenPriorityMode),
      );
    }, 10000);
    return () => window.clearInterval(refreshId);
  }, [isPlaying, isActive, isFullscreenPriorityMode, perfSettings.prioritizeFullscreenPlayback]);

  // Keep OS screen/media pipeline awake while video is actively playing even when controls/cursor hide
  useEffect(() => {
    const shouldHoldWakeLock = Boolean(isPlaying && isActive);
    let cancelled = false;

    const releaseWakeLock = async () => {
      const sentinel = wakeLockSentinelRef.current;
      wakeLockSentinelRef.current = null;
      if (sentinel && typeof sentinel.release === "function") {
        try {
          await sentinel.release();
        } catch {
          // ignore
        }
      }
    };

    if (!shouldHoldWakeLock) {
      void releaseWakeLock();
      return;
    }

    const requestWakeLock = async () => {
      try {
        const navAny = typeof navigator !== "undefined" ? (navigator as any) : null;
        if (!navAny?.wakeLock?.request) return;
        if (wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released) return;
        const sentinel = await navAny.wakeLock.request("screen");
        if (cancelled) {
          if (sentinel && typeof sentinel.release === "function") {
            await sentinel.release().catch(() => {});
          }
          return;
        }
        wakeLockSentinelRef.current = sentinel;
      } catch {
        // Screen Wake Lock may be unsupported or require active visibility; ignore gracefully
      }
    };

    void requestWakeLock();
    const onVisChange = () => {
      if (document.visibilityState === "visible" && isPlayingRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisChange);
      void releaseWakeLock();
    };
  }, [isPlaying, isActive]);

  const getDisplayEnvSnapshot = useCallback(() => {
    if (typeof window === "undefined") return null;
    const scr = window.screen as any;
    const mq = (query: string) => {
      try {
        return Boolean(window.matchMedia && window.matchMedia(query).matches);
      } catch {
        return false;
      }
    };
    return {
      screenW: Number(scr?.width) || 0,
      screenH: Number(scr?.height) || 0,
      colorDepth: Number(scr?.colorDepth) || 0,
      isExtended: typeof scr?.isExtended === "boolean" ? scr.isExtended : null,
      hdrDynamicRangeHigh: mq("(dynamic-range: high)"),
      colorGamutP3: mq("(color-gamut: p3)"),
      prefersReducedMotion: mq("(prefers-reduced-motion: reduce)"),
    };
  }, []);

  const getVfcFrameStatsSnapshot = useCallback(() => {
    const samples = vfcRingRef.current.samples;
    if (!samples.length) return null;
    const avg = (vals: number[]) =>
      vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
    const max = (vals: number[]) =>
      vals.length ? Math.round(Math.max(...vals) * 100) / 100 : null;
    const procVals = samples.map((s) => s.procMs).filter((v): v is number => v !== null && Number.isFinite(v));
    const deltaVals = samples
      .map((s) => s.presentDeltaMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const intVals = samples
      .map((s) => s.intervalMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const recentSamples = samples
      .slice(-8)
      .map(
        (s) =>
          `t=${s.mediaTime.toFixed(2)}s dt=${s.intervalMs !== null ? s.intervalMs.toFixed(1) : "?"}ms proc=${s.procMs !== null ? s.procMs.toFixed(2) : "?"}ms pd=${s.presentDeltaMs !== null ? s.presentDeltaMs.toFixed(1) : "?"}ms`,
      );
    return {
      sampleCount: samples.length,
      avgProcMs: avg(procVals),
      maxProcMs: max(procVals),
      avgPresentDeltaMs: avg(deltaVals),
      maxPresentDeltaMs: max(deltaVals),
      avgIntervalMs: avg(intVals),
      maxIntervalMs: max(intVals),
      recentSamples,
    };
  }, []);

  const getExpectedVideoFps = useCallback((video: VideoFile | null, el: HTMLVideoElement | null): number | null => {
    if (video && typeof video.fps === "number" && Number.isFinite(video.fps) && video.fps > 1) {
      return video.fps;
    }
    if (video) {
      const det = getCachedMediaDetails(video);
      if (det && typeof det.fps === "number" && Number.isFinite(det.fps) && det.fps > 1) {
        return det.fps;
      }
    }
    if (el) {
      const detected = detectFpsFromVideoElement(el);
      const decState = decoderStateRef.current;
      // Avoid captureStream reporting a bogus 30fps on steady 24fps cinema files (fixes false EARLY-DROOP-GUARD wakeups)
      if (
        typeof detected === "number" &&
        Number.isFinite(detected) &&
        detected > 1
      ) {
        if (
          decState.detectedSourceFps !== null &&
          Math.abs(detected - decState.detectedSourceFps) >= 3.5
        ) {
          return decState.detectedSourceFps;
        }
        return detected;
      }
      if (decState.detectedSourceFps !== null) {
        return decState.detectedSourceFps;
      }
    }
    return null;
  }, []);

  const pulseCompositorKeepalive = useCallback((_reason?: string) => {
    const canvas = compositorKeepaliveRef.current;
    const strip = fsKeepAwakeCanvasRef.current;
    if (!canvas && !strip) return;
    const tickState = compositorTickRef.current;
    tickState.flip = !tickState.flip;
    tickState.flips += 1;
    tickState.lastMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (canvas) {
      try {
        // Paint an imperceptibly alpha-blended 4x4 GPU-composited rect at viewport center so it intersects
        // the active <video> quad even on ultrawide monitors (defeating Win10 DComp MPO plane isolation).
        const ctx = canvas.getContext("2d", { alpha: true });
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = tickState.flip
            ? "rgba(128,128,128,0.012)"
            : "rgba(128,128,128,0.02)";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      } catch {
        // ignore canvas context errors
      }
      canvas.style.transform = tickState.flip
        ? "translate3d(-50%, -50%, 0px) translate3d(0.5px, 0.5px, 0px)"
        : "translate3d(-50%, -50%, 0px) translate3d(0px, 0px, 0px)";
    }
    if (strip) {
      try {
        // Full-width imperceptible bottom scrub-bar-footprint keepalive (sub-1% alpha, invisible to the eye).
        // Unlike literal CSS opacity:0 (which Chromium culls), this forces an active composited damage band
        // across the bottom edge of the fullscreen <video> quad matching the visible scrub bars' geometry.
        const sctx = strip.getContext("2d", { alpha: true });
        if (sctx) {
          sctx.clearRect(0, 0, strip.width, strip.height);
          sctx.fillStyle = tickState.flip
            ? "rgba(0,0,0,0.004)"
            : "rgba(1,1,1,0.004)";
          sctx.fillRect(0, 0, strip.width, strip.height);
          // Alternating invisible edge scanline prevents DWM from deduplicating static damage regions
          const yRow = tickState.flip ? strip.height - 2 : 0;
          sctx.fillStyle = "rgba(128,128,128,0.004)";
          sctx.fillRect(0, yRow, strip.width, 1);
        }
      } catch {
        // ignore canvas context errors
      }
      strip.style.transform = tickState.flip
        ? "translate3d(0px, 0.5px, 0px)"
        : "translate3d(0px, 0px, 0px)";
    }
  }, []);

  // Attach requestVideoFrameCallback tracer on the active video element to verify actual presented compositor frames
  useEffect(() => {
    const isPhotoItem = activeVideo ? isPhoto(activeVideo.file as unknown as File) : true;
    const el = activeVideoIndex === 1 ? videoRef1.current : videoRef2.current;
    if (!isPlaying || !isActive || isPhotoItem || !el) return;
    const anyEl = el as any;
    if (typeof anyEl.requestVideoFrameCallback !== "function") {
      vfcMetricsRef.current.supported = false;
      return;
    }
    vfcMetricsRef.current.supported = true;
    vfcMetricsRef.current.lastFrameWallMs = performance.now();
    vfcRingRef.current.lastPresentedFrames = null;
    vfcRingRef.current.lastMediaTime = null;
    vfcRingRef.current.lastCallbackWallMs = performance.now();
    vfcRingRef.current.samples = [];
    let cancelled = false;
    let handle = 0;
    const onFrame = (nowTs: number, metadata?: any) => {
      if (cancelled) return;
      const m = vfcMetricsRef.current;
      const now = nowTs || performance.now();
      const gap = m.lastFrameWallMs > 0 ? now - m.lastFrameWallMs : null;
      if (gap !== null && gap > m.maxGapMs) m.maxGapMs = gap;
      m.lastFrameWallMs = now;
      m.count += 1;

      const ring = vfcRingRef.current;
      const mediaTime =
        metadata && typeof metadata.mediaTime === "number" && Number.isFinite(metadata.mediaTime)
          ? metadata.mediaTime
          : Number.isFinite(el.currentTime)
            ? el.currentTime
            : 0;
      const procMs =
        metadata && typeof metadata.processingDuration === "number" && Number.isFinite(metadata.processingDuration)
          ? metadata.processingDuration * 1000
          : null;
      const presentDeltaMs =
        metadata &&
        typeof metadata.expectedDisplayTime === "number" &&
        typeof metadata.presentationTime === "number" &&
        Number.isFinite(metadata.expectedDisplayTime) &&
        Number.isFinite(metadata.presentationTime)
          ? metadata.expectedDisplayTime - metadata.presentationTime
          : null;
      const intervalMs = ring.lastCallbackWallMs > 0 ? now - ring.lastCallbackWallMs : null;
      ring.lastCallbackWallMs = now;
      ring.lastMediaTime = mediaTime;
      if (metadata && typeof metadata.presentedFrames === "number") {
        ring.lastPresentedFrames = metadata.presentedFrames;
      }
      ring.samples.push({ mediaTime, intervalMs, procMs, presentDeltaMs });
      if (ring.samples.length > 25) {
        ring.samples.splice(0, ring.samples.length - 25);
      }

      try {
        handle = anyEl.requestVideoFrameCallback(onFrame);
      } catch {
        // ignore if element detached
      }
    };
    try {
      handle = anyEl.requestVideoFrameCallback(onFrame);
    } catch {
      // ignore
    }
    return () => {
      cancelled = true;
      if (handle && typeof anyEl.cancelVideoFrameCallback === "function") {
        try {
          anyEl.cancelVideoFrameCallback(handle);
        } catch {
          // ignore
        }
      }
    };
  }, [isPlaying, isActive, activeVideoIndex, activeVideo?.id]);

  // Anti-Throttle & Anti-Stall Keepalive Guard for Video Pipeline during Fullscreen / Minimal / Hidden Controls
  useEffect(() => {
    if (!isPlaying || !isActive) return;
    const interval = setInterval(() => {
      const activeEl = activeVideoIndex === 1 ? videoRef1.current : videoRef2.current;
      if (!activeEl || !isPlayingRef.current) return;
      if (
        activeEl.paused &&
        !activeEl.ended &&
        !scrubStateRef.current &&
        !isWheelScrubbingActiveRef.current &&
        performance.now() >= watchdogBypassPauseUntilRef.current
      ) {
        activeEl.play().catch(() => {});
      }
      if (
        shouldAutoHideControlsRef.current ||
        shouldHideCursorRef.current ||
        isFullscreenPriorityRef.current ||
        isPlayerLockedRef.current
      ) {
        if (activeEl.playbackRate !== playbackRateRef.current) {
          activeEl.playbackRate = playbackRateRef.current;
        }
        // Keep Chromium/WebView2 Viz/D3D11 swapchain committing a genuine damage rect when controls & cursor are hidden or locked
        pulseCompositorKeepalive("interval-guard");
      }
    }, 350);
    return () => clearInterval(interval);
  }, [isPlaying, isActive, activeVideoIndex, pulseCompositorKeepalive]);

  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem("stitch_dvr_full_viewport", String(mainFullViewport));
  }, [mainFullViewport, cfgStorage]);

  useEffect(() => {
    if (!globalScrubRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setGlobalWidth(entry.contentRect.width);
      }
    });
    observer.observe(globalScrubRef.current);
    return () => observer.disconnect();
  }, [scrubBarMode, compactScrubSource, isExpandedMode]);

  const readPlayheadConfig = useCallback((): PlayheadConfig => {
    try {
      const saved = cfgStorageRef.current.getItem("stitch_dvr_playhead_config");
      if (saved) {
        return { ...DEFAULT_PLAYHEAD_CONFIG, ...JSON.parse(saved) };
      }
    } catch {}
    return getPlayheadConfig();
  }, []);

  const readScrubHudConfig = useCallback((): ScrubHudConfig => {
    try {
      const saved = cfgStorageRef.current.getItem("stitch_dvr_scrub_hud_config");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          opacity: typeof parsed.opacity === "number" ? Math.max(0, Math.min(1, parsed.opacity)) : 0.25,
          blur: typeof parsed.blur === "number" ? Math.max(0, Math.min(30, parsed.blur)) : 12,
          showLargeHud: typeof parsed.showLargeHud === "boolean" ? parsed.showLargeHud : true,
          showCompactRateHud: typeof parsed.showCompactRateHud === "boolean" ? parsed.showCompactRateHud : true,
          hudUserLatched: typeof parsed.hudUserLatched === "boolean" ? parsed.hudUserLatched : false,
          hudVisibleDurationMs: typeof parsed.hudVisibleDurationMs === "number" ? Math.max(0, parsed.hudVisibleDurationMs) : 0,
        };
      }
    } catch {}
    return getScrubHudConfig();
  }, []);

  const [playheadConfig, setPlayheadConfig] = useState<PlayheadConfig>(() => readPlayheadConfig());
  const [scrubHudConfig, setScrubHudConfig] = useState<ScrubHudConfig>(() => readScrubHudConfig());

  // Auto-dismiss Large Scrubbing HUD after 1 minute (60,000ms) total visible exposure unless latched by user preference
  useEffect(() => {
    let timer: any = null;
    const isHudVisible = scrubHudConfig.showLargeHud && (Boolean(scrubState) || Boolean(scrubHoldMessage)) && !scrubHudConfig.hudUserLatched;

    if (isHudVisible) {
      timer = setInterval(() => {
        setScrubHudConfig(prev => {
          const currentMs = prev.hudVisibleDurationMs || 0;
          const nextMs = currentMs + 1000;
          if (nextMs >= 60000 && !prev.hudUserLatched) {
            // Auto-turn off large HUD after 1 minute total exposure
            const updated: ScrubHudConfig = {
              ...prev,
              showLargeHud: false,
              hudVisibleDurationMs: nextMs,
            };
            if (!cfgStorageRef.current.isMapPlayer || !cfgStorageRef.current.syncWithMain) {
              if (!cfgStorageRef.current.isMapPlayer) {
                saveScrubHudConfig(updated);
              } else {
                cfgStorageRef.current.setItem("stitch_dvr_scrub_hud_config", JSON.stringify(updated));
              }
            }
            return updated;
          }
          const updated: ScrubHudConfig = { ...prev, hudVisibleDurationMs: nextMs };
          if (!cfgStorageRef.current.isMapPlayer || !cfgStorageRef.current.syncWithMain) {
            if (!cfgStorageRef.current.isMapPlayer) {
              saveScrubHudConfig(updated);
            } else {
              cfgStorageRef.current.setItem("stitch_dvr_scrub_hud_config", JSON.stringify(updated));
            }
          }
          return updated;
        });
      }, 1000);
    }

    return () => {
      if (timer) clearInterval(timer);
    };
  }, [Boolean(scrubState), Boolean(scrubHoldMessage), scrubHudConfig.showLargeHud, scrubHudConfig.hudUserLatched]);

  useEffect(() => {
    const handlePlayheadChange = (e: any) => {
      if (cfgStorageRef.current.isMapPlayer && !cfgStorageRef.current.syncWithMain) {
        return;
      }
      if (e?.detail) {
        setPlayheadConfig({ ...DEFAULT_PLAYHEAD_CONFIG, ...e.detail });
      } else {
        setPlayheadConfig(readPlayheadConfig());
      }
    };
    const handleHudChange = () => {
      if (cfgStorageRef.current.isMapPlayer && !cfgStorageRef.current.syncWithMain) {
        return;
      }
      setScrubHudConfig(readScrubHudConfig());
    };
    window.addEventListener("stitch-playhead-config-changed" as any, handlePlayheadChange);
    window.addEventListener("stitch-scrub-hud-config-changed" as any, handleHudChange);
    window.addEventListener("stitch-appearance-changed" as any, handlePlayheadChange);
    return () => {
      window.removeEventListener("stitch-playhead-config-changed" as any, handlePlayheadChange);
      window.removeEventListener("stitch-scrub-hud-config-changed" as any, handleHudChange);
      window.removeEventListener("stitch-appearance-changed" as any, handleHudChange);
    };
  }, []);

  const renderPlayhead = useCallback(
    (pct: number, defaultColor: string, isMinimal: boolean = false) => {
      const activeColor = playheadConfig.useCustomColor ? playheadConfig.customColor : defaultColor;
      const activeGlow = playheadConfig.glowColor || activeColor;
      const glowSize = playheadConfig.glowSize ?? 10;
      const pulseEnabled = playheadConfig.pulseEnabled;
      const pulseSpeed = playheadConfig.pulseSpeed ?? 1.5;
      const style = playheadConfig.style || "diamond";

      const showTop = style !== "line" && playheadConfig.showTopCap !== false;
      const showBottom = style !== "line" && playheadConfig.showBottomCap !== false;

      // Minimal mode or dual-cap mode extends past the scrub bar, whereas single line stays flush
      const topOffsetClass = showTop ? (isMinimal ? "-top-3.5" : "-top-2") : "top-0";
      const bottomOffsetClass = showBottom ? (isMinimal ? "-bottom-3.5" : "-bottom-2") : "bottom-0";
      const barWidthClass = isMinimal ? "w-[3.5px]" : "w-[2px]";
      const handleSize = isMinimal ? { w: "w-3.5", h: "h-3.5" } : { w: "w-2.5", h: "h-2.5" };

      return (
        <div
          className={`absolute ${topOffsetClass} ${bottomOffsetClass} ${barWidthClass} -translate-x-1/2 z-20 pointer-events-none transition-all`}
          style={{
            left: `${pct}%`,
            backgroundColor: activeColor,
            boxShadow: `0 0 ${glowSize}px ${activeGlow}, 0 0 ${Math.max(2, glowSize * 0.4)}px ${activeGlow}`,
            animation: pulseEnabled
              ? `stitchPlayheadPulse ${pulseSpeed}s infinite ease-in-out`
              : "none",
            // @ts-ignore
            "--playhead-glow-size": `${glowSize}px`,
            "--playhead-glow-color": activeGlow,
          }}
        >
          {showTop && (
            <>
              {style === "diamond" && (
                <div
                  className={`absolute ${isMinimal ? "-top-3" : "-top-1.5"} left-1/2 -translate-x-1/2 ${handleSize.w} ${handleSize.h} rotate-45 ${isMinimal ? "border-2" : "border"} border-white rounded-xs shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
              {style === "circle" && (
                <div
                  className={`absolute ${isMinimal ? "-top-3" : "-top-1.5"} left-1/2 -translate-x-1/2 ${handleSize.w} ${handleSize.h} rounded-full ${isMinimal ? "border-2" : "border"} border-white shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
              {style === "arrow" && (
                <div
                  className={`absolute ${isMinimal ? "-top-3.5" : "-top-2"} left-1/2 -translate-x-1/2 w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[7px] border-t-white drop-shadow-md`}
                />
              )}
              {style === "pill" && (
                <div
                  className={`absolute ${isMinimal ? "-top-2.5" : "-top-1.5"} left-1/2 -translate-x-1/2 w-4 h-2 rounded-full border border-white shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
              {style === "wedge" && (
                <div
                  className={`absolute ${isMinimal ? "-top-3" : "-top-1.5"} left-1/2 -translate-x-1/2 w-3.5 h-2.5 [clip-path:polygon(0%_0%,100%_0%,50%_100%)] border border-white shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
            </>
          )}

          {showBottom && (
            <>
              {style === "diamond" && (
                <div
                  className={`absolute ${isMinimal ? "-bottom-3" : "-bottom-1.5"} left-1/2 -translate-x-1/2 ${handleSize.w} ${handleSize.h} rotate-45 ${isMinimal ? "border-2" : "border"} border-white rounded-xs shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
              {style === "circle" && (
                <div
                  className={`absolute ${isMinimal ? "-bottom-3" : "-bottom-1.5"} left-1/2 -translate-x-1/2 ${handleSize.w} ${handleSize.h} rounded-full ${isMinimal ? "border-2" : "border"} border-white shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
              {style === "arrow" && (
                <div
                  className={`absolute ${isMinimal ? "-bottom-3.5" : "-bottom-2"} left-1/2 -translate-x-1/2 w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-b-[7px] border-b-white drop-shadow-md`}
                />
              )}
              {style === "pill" && (
                <div
                  className={`absolute ${isMinimal ? "-bottom-2.5" : "-bottom-1.5"} left-1/2 -translate-x-1/2 w-4 h-2 rounded-full border border-white shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
              {style === "wedge" && (
                <div
                  className={`absolute ${isMinimal ? "-bottom-3" : "-bottom-1.5"} left-1/2 -translate-x-1/2 w-3.5 h-2.5 [clip-path:polygon(50%_0%,100%_100%,0%_100%)] border border-white shadow-md`}
                  style={{ backgroundColor: activeColor }}
                />
              )}
            </>
          )}
        </div>
      );
    },
    [playheadConfig]
  );

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("stitch-fullwindow-change", {
        detail: { isFullWindow },
      }),
    );
  }, [isFullWindow]);
  const [isMouseMovingFullscreen, setIsMouseMovingFullscreen] = useState(true);
  const isMouseMovingFullscreenRef = useRef<boolean>(true);
  isMouseMovingFullscreenRef.current = isMouseMovingFullscreen;
  const fsMouseSettingsRef = useRef<FullscreenMouseBufferSettings>(
    getFullscreenMouseBufferSettings(),
  );
  const fsMouseTrackerRef = useRef<FullscreenMouseBufferTracker>(
    new FullscreenMouseBufferTracker(),
  );

  useEffect(() => {
    const syncFsMouseSettings = () => {
      fsMouseSettingsRef.current = getFullscreenMouseBufferSettings();
    };
    window.addEventListener(FS_MOUSE_SETTINGS_EVENT, syncFsMouseSettings);
    return () => {
      window.removeEventListener(FS_MOUSE_SETTINGS_EVENT, syncFsMouseSettings);
    };
  }, []);
  const [isPointerOverVideoWindow, setIsPointerOverVideoWindow] = useState(false);
  const [isScrubBarPinned, setIsScrubBarPinned] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_scrub_bar_pinned") === "true";
  });
  useEffect(() => {
    if (!didMountPersistRef.current || isReloadingSyncedConfigRef.current) return;
    cfgStorage.setItem("stitch_dvr_scrub_bar_pinned", String(isScrubBarPinned));
  }, [isScrubBarPinned, cfgStorage]);

  const reloadSyncedConfig = useCallback(() => {
    const store = cfgStorageRef.current;
    if (!store.isMapPlayer || !store.syncWithMain) return;
    isReloadingSyncedConfigRef.current = true;
    try {
      const savedMode = store.getItem("stitch_dvr_wheel_scrub_mode");
      setScrubSpeedMode(savedMode === "frame" || savedMode === "time" ? savedMode : "time");
      const savedFrames = parseInt(store.getItem("stitch_dvr_wheel_scrub_frames") || "", 10);
      setScrubFrameCount(Number.isFinite(savedFrames) && savedFrames >= 1 ? savedFrames : 1);
      const savedMs = parseFloat(store.getItem("stitch_dvr_wheel_scrub_ms") || "");
      if (savedMode !== "frame") {
        setScrubSpeedMs(Number.isFinite(savedMs) && savedMs > 0 ? savedMs : 1000);
      }

      setIsMinimapOpen(store.getItem("stitch_dvr_player_minimap_open") === "true");
      setIsLocationTextOpen(store.getItem("stitch_dvr_hud_loc_open") === "true");
      setIsBasicInfoPinned(store.getItem("stitch_dvr_basic_info_pinned") === "true");
      try {
        const s = store.getItem("stitch_dvr_basic_info_pos");
        setBasicInfoPos(s ? JSON.parse(s) : { x: 16, y: 16 });
      } catch {}
      try {
        const s = store.getItem("stitch_dvr_basic_info_size");
        setBasicInfoSize(s ? JSON.parse(s) : { w: 290, h: null });
      } catch {}
      setIsDetailedInfoPinned(store.getItem("stitch_dvr_detailed_info_pinned") === "true");
      try {
        const s = store.getItem("stitch_dvr_detailed_info_pos");
        const parsed = s ? JSON.parse(s) : null;
        if (parsed && typeof parsed.x === "number" && typeof parsed.y === "number" && parsed.x !== 320) {
          setDetailedInfoPos(parsed);
        } else {
          setDetailedInfoPos({ x: 16, y: 16 });
        }
      } catch {}
      setDetailedInfoSize(parseAdvancedInfoSize(store.getItem("stitch_dvr_detailed_info_size")));

      setIsClockOverlayOpen(store.getItem("stitch_dvr_clock_overlay_open") === "true");
      setIsAgeClockOverlayOpen(store.getItem("stitch_dvr_age_clock_overlay_open") === "true");
      setIsStopwatchOverlayOpen(store.getItem("stitch_dvr_stopwatch_overlay_open") === "true");
      setIsGrowthChartOverlayOpen(store.getItem("stitch_dvr_growth_chart_overlay_open") === "true");

      const sb = store.getItem("stitch_dvr_scrub_bar_mode");
      setScrubBarMode(
        sb === "basic" || sb === "compact" || sb === "minimal" || sb === "detailed"
          ? sb
          : "detailed",
      );
      const cs = store.getItem("stitch_dvr_compact_scrub_source");
      setCompactScrubSource(
        cs === "gapless" || cs === "current" || cs === "timeline" ? cs : "gapless",
      );
      setIsFullViewport(store.getItem("stitch_dvr_full_viewport") === "true");
      setIsScrubBarPinned(store.getItem("stitch_dvr_scrub_bar_pinned") === "true");
      setPlayheadConfig(readPlayheadConfig());
      setScrubHudConfig(readScrubHudConfig());

      try {
        const savedMembers = store.getItem("stitch_dvr_age_clock_members");
        const activeId = store.getItem("stitch_dvr_age_clock_active_subject");
        if (savedMembers) {
          const list = JSON.parse(savedMembers);
          if (Array.isArray(list) && list.length > 0) {
            setActiveGrowthSubject(list.find((s: any) => s.id === activeId) || list[0]);
          }
        }
      } catch {}

      setEngineOptionsSeq((p) => p + 1);
      setHudResyncKey((p) => p + 1);
    } catch {
      isReloadingSyncedConfigRef.current = false;
    }
  }, [readPlayheadConfig, readScrubHudConfig]);

  useEffect(() => {
    if (!cfgStorage.isMapPlayer || !cfgStorage.syncWithMain) return;
    if (cfgStorage.configEpoch > 0) {
      reloadSyncedConfig();
    }
  }, [cfgStorage.isMapPlayer, cfgStorage.syncWithMain, cfgStorage.configEpoch, reloadSyncedConfig]);

  useEffect(() => {
    if (!cfgStorage.isMapPlayer || !cfgStorage.syncWithMain) return;
    const onMainConfigUpdated = () => {
      reloadSyncedConfig();
    };
    window.addEventListener(MAIN_PLAYER_CONFIG_UPDATED_EVENT, onMainConfigUpdated);
    window.addEventListener(MAP_PLAYER_RESYNC_EVENT, onMainConfigUpdated);
    return () => {
      window.removeEventListener(MAIN_PLAYER_CONFIG_UPDATED_EVENT, onMainConfigUpdated);
      window.removeEventListener(MAP_PLAYER_RESYNC_EVENT, onMainConfigUpdated);
    };
  }, [cfgStorage.isMapPlayer, cfgStorage.syncWithMain, reloadSyncedConfig]);

  useEffect(() => {
    didMountPersistRef.current = true;
    isReloadingSyncedConfigRef.current = false;
  });
  const [infoViewMode, setInfoViewMode] = useState<"basic" | "full">("basic");
  useEffect(() => {
    if (!isInfoPanelOpen || infoViewMode !== "full" || !activeVideo) return;
    if (activeVideo.gps === undefined && !getCachedMediaDetails(activeVideo)) {
      void requestMediaFileDetails(activeVideo, true);
    }
  }, [isInfoPanelOpen, infoViewMode, activeVideo]);
  const mouseMoveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastGlobalPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextActivityRevealUntilRef = useRef<number>(0);
  const suppressMoveOriginRef = useRef<{ x: number; y: number } | null>(null);
  const preFullscreenStateRef = useRef<{ fullViewport: boolean; active: boolean } | null>(null);
  const fullscreenBlockedRef = useRef<boolean>(false);
  const isDraggingLowerPanelRef = useRef<boolean>(false);
  const activeGripResizeRef = useRef<"current" | "footage" | "album" | null>(null);
  const hasActivePlayerMenuRef = useRef<boolean>(false);
  const objectUrl1Ref = useRef<string | null>(null);
  const objectUrl2Ref = useRef<string | null>(null);

  // Player Control Lock State
  const [isPlayerLocked, setIsPlayerLocked] = useState(false);
  const [lockPin, setLockPin] = useState<string>("");
  const [showLockSetupModal, setShowLockSetupModal] = useState(false);
  const [showUnlockPinModal, setShowUnlockPinModal] = useState(false);
  const [lockBannerMessage, setLockBannerMessage] = useState<{ title: string; subtitle?: string } | null>(null);
  const lockBannerTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastUKeyTimeRef = useRef<number>(0);
  const isPlayerLockedRef = useRef<boolean>(false);
  isPlayerLockedRef.current = isPlayerLocked;
  const showUnlockPinModalRef = useRef<boolean>(false);
  showUnlockPinModalRef.current = showUnlockPinModal;

  const showLockNoticeBanner = useCallback((title: string, subtitle?: string, durationMs = 3000) => {
    if (lockBannerTimerRef.current) clearTimeout(lockBannerTimerRef.current);
    setLockBannerMessage({ title, subtitle });
    lockBannerTimerRef.current = setTimeout(() => {
      setLockBannerMessage(null);
    }, durationMs);
  }, []);

  const handleEngageLock = useCallback((enteredPin: string) => {
    setLockPin(enteredPin);
    isPlayerLockedRef.current = true;
    setIsPlayerLocked(true);
    setIsClockMenuOpen(false);
    setIsAgeClockMenuOpen(false);
    setIsStopwatchMenuOpen(false);
    setIsGrowthChartMenuOpen(false);
    // Enter idle auto-hide immediately when locking so locked fullscreen uses the same compositor path as normal idle fullscreen
    if (mouseMoveTimeoutRef.current) {
      clearTimeout(mouseMoveTimeoutRef.current);
      mouseMoveTimeoutRef.current = null;
    }
    setIsMouseMovingFullscreen(false);
    if (enteredPin && enteredPin.length > 0) {
      showLockNoticeBanner(
        `Pin required to unlock: ${enteredPin}`,
        "Hover top-right corner or press 'U' to restore controls",
        3000
      );
    } else {
      showLockNoticeBanner(
        "Player Controls Locked",
        "Hover top-right corner or press 'U' to restore controls",
        3000
      );
    }
  }, [showLockNoticeBanner]);

  const triggerUnlockRequest = useCallback(() => {
    if (!lockPin || lockPin.length === 0) {
      isPlayerLockedRef.current = false;
      setIsPlayerLocked(false);
      showLockNoticeBanner("Player Unlocked", "Controls restored", 2000);
    } else {
      showUnlockPinModalRef.current = true;
      setShowUnlockPinModal(true);
    }
  }, [lockPin, showLockNoticeBanner]);

  const triggerUnlockRequestRef = useRef(triggerUnlockRequest);
  triggerUnlockRequestRef.current = triggerUnlockRequest;

  const handleUnlockSuccess = useCallback(() => {
    isPlayerLockedRef.current = false;
    showUnlockPinModalRef.current = false;
    setIsPlayerLocked(false);
    setLockPin("");
    setShowUnlockPinModal(false);
    showLockNoticeBanner("Player Unlocked", "Controls restored", 2000);
  }, [showLockNoticeBanner]);

  // Tell the rest of the app about the lock, and guard the main window while the player fills it
  const lockId = cfgStorage.isMapPlayer ? "map" : "main";
  const ownsMainWindow = isPlayerLocked && isActive && isVisibleInMainWindow && !isUndocked;
  const keepsMainFullscreen = ownsMainWindow && (isFullscreen || isFullWindow || isFullViewport);
  useEffect(() => {
    setPlayerLocked(lockId, isPlayerLocked);
  }, [lockId, isPlayerLocked]);
  useEffect(() => () => setPlayerLocked(lockId, false), [lockId]);
  useEffect(() => {
    if (!ownsMainWindow) return;
    setMainWindowGuard(lockId, { fullscreen: keepsMainFullscreen });
    const activeEl = document.activeElement as HTMLElement | null;
    activeEl?.blur?.();
    if (keepsMainFullscreen) {
      try {
        (navigator as any).keyboard?.lock?.(["Escape", "F11", "Tab"])?.catch?.(() => {});
      } catch {
        // Keyboard Lock API unavailable in this environment
      }
    }
    // Browser fallback: if locked fullscreen loses window focus, attempt immediate focus recovery
    const handleLockedBlur = () => {
      setTimeout(() => {
        if (isPlayerLockedRef.current) window.focus();
      }, 25);
    };
    const recoverFocus = keepsMainFullscreen && !isTauriEnvironment();
    if (recoverFocus) window.addEventListener("blur", handleLockedBlur);
    return () => {
      if (recoverFocus) window.removeEventListener("blur", handleLockedBlur);
      setMainWindowGuard(lockId, null);
      try {
        (navigator as any).keyboard?.unlock?.();
      } catch {
        // Ignore
      }
    };
  }, [lockId, ownsMainWindow, keepsMainFullscreen]);

  useEffect(() => {
    if (!startFullscreen) return;
    let cancelled = false;
    const enterFs = async () => {
      if (cancelled) return;
      if (!preFullscreenStateRef.current?.active) {
        preFullscreenStateRef.current = {
          fullViewport: isFullViewport,
          active: true,
        };
      }
      suppressNextActivityRevealUntilRef.current = performance.now() + 650;
      suppressMoveOriginRef.current = lastGlobalPointerPosRef.current;
      if (mouseMoveTimeoutRef.current) {
        clearTimeout(mouseMoveTimeoutRef.current);
        mouseMoveTimeoutRef.current = null;
      }
      setIsMouseMovingFullscreen(false);
      setIsFullWindow(true);
      setIsFullViewport(true);

      try {
        const entered = await enterFullscreenNative();
        if (!cancelled) {
          fullscreenBlockedRef.current = !entered;
          setIsFullscreen(entered);
        }
      } catch (err) {
        console.warn("Fullscreen request failed via startFullscreen prop:", err);
        if (!cancelled) {
          fullscreenBlockedRef.current = true;
        }
      } finally {
        if (!cancelled && onFullscreenHandled) {
          onFullscreenHandled();
        }
      }
    };
    const timer = setTimeout(() => {
      void enterFs();
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [startFullscreen, onFullscreenHandled, isFullViewport]);

  const speedSliderWrapperRef = useRef<HTMLDivElement>(null);

  const renderableContinuousBlocks = useMemo(() => {
    const allBlocks = continuousMap.blocks;
    const totalLen = allBlocks.length;
    if (totalLen === 0) return [];

    const gw = Math.max(globalWidth || 600, 100);
    // Cap rendered scrub-bar DOM nodes so even 114k+ item albums scrub at a locked 60fps
    const maxBlocks = Math.min(thumbnailLimit, 240);
    const baseMinPct = (minScrubThumbnailSize / gw) * 100;
    const adaptiveMinPct = Math.max(baseMinPct, (1 / maxBlocks) * 100);

    const isZoomed = continuousZoomState !== null;
    const viewContigStart = isZoomed ? continuousZoomState.startContig : 0;
    const viewContigSpan = isZoomed ? continuousZoomState.spanContig : continuousMap.totalContig;
    const viewContigEnd = viewContigStart + viewContigSpan;
    const rowSpan = Math.max(1, viewContigSpan / Math.max(1, footageScrubRows));

    // Binary search for visible range [startIdx, endIdx) instead of .filter() over 114k items!
    let startIdx = 0;
    if (isZoomed && totalLen > 128) {
      let lo = 0;
      let hi = totalLen;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (allBlocks[mid].contigEnd <= viewContigStart) lo = mid + 1;
        else hi = mid;
      }
      startIdx = lo;
    }

    const renderBlocks: any[] = [];
    let currentCluster: any = null;
    const MAX_CLUSTER_SAMPLES = 8;

    const finalizeClusterMid = (cluster: any) => {
      // Pick midpoint cheaply from bounded samples in O(1) time (never loops 10k+ items!)
      const midIdx = Math.min(
        cluster._endIdx,
        Math.floor((cluster._startIdx + cluster._endIdx) / 2),
      );
      const closest = allBlocks[midIdx] || cluster.originalVideo;
      if (closest) {
        cluster.id = closest.id;
        cluster.file = closest.file;
        cluster.originalId = closest.id;
        cluster.originalVideo = closest.originalVideo || closest;
      }
      delete cluster._startIdx;
      delete cluster._endIdx;
    };

    for (let i = startIdx; i < totalLen; i++) {
      const v = allBlocks[i];
      if (v.contigStart >= viewContigEnd) break;
      if (v.contigEnd <= viewContigStart) continue;

      const vVisStart = v.contigStart > viewContigStart ? v.contigStart : viewContigStart;
      const vVisEnd = v.contigEnd < viewContigEnd ? v.contigEnd : viewContigEnd;
      const vVisSpan = vVisEnd > vVisStart ? vVisEnd - vVisStart : 0;
      const widthPct = (vVisSpan / rowSpan) * 100;

      if (widthPct < adaptiveMinPct) {
        if (!currentCluster) {
          currentCluster = {
            id: v.id,
            file: v.file,
            name: v.name,
            startTime: v.startTime,
            duration: v.duration,
            contigStart: v.contigStart,
            contigEnd: v.contigEnd,
            isCluster: true,
            clusterCount: 1,
            originalId: v.id,
            originalVideo: v.originalVideo || v,
            clusterVideos: [v.originalVideo || v],
            _startIdx: i,
            _endIdx: i,
          };
          renderBlocks.push(currentCluster);
        } else {
          currentCluster.contigEnd = v.contigEnd;
          currentCluster.clusterCount += 1;
          currentCluster._endIdx = i;
          if (currentCluster.clusterVideos.length < MAX_CLUSTER_SAMPLES) {
            currentCluster.clusterVideos.push(v.originalVideo || v);
          }

          const clusterWidthPct =
            ((currentCluster.contigEnd - currentCluster.contigStart) / rowSpan) * 100;
          if (clusterWidthPct >= adaptiveMinPct) {
            finalizeClusterMid(currentCluster);
            currentCluster = null;
          }
        }
      } else if (isZoomed && widthPct > 1.8 * adaptiveMinPct && v.file) {
        if (currentCluster) {
          finalizeClusterMid(currentCluster);
          currentCluster = null;
        }
        const numSlices = Math.min(
          maxBlocks,
          Math.max(2, Math.floor(widthPct / adaptiveMinPct))
        );
        const sliceSpan = vVisSpan / numSlices;
        for (let sIdx = 0; sIdx < numSlices; sIdx++) {
          const sliceStartContig = vVisStart + sIdx * sliceSpan;
          const sliceEndContig = vVisStart + (sIdx + 1) * sliceSpan;
          const sliceMidContig = sliceStartContig + sliceSpan / 2;
          const seekTimeSeconds = Math.max(0, (sliceMidContig - v.contigStart) / 1000);
          const sliceId = `${v.id}_zoom_${Math.round(sliceStartContig)}_${Math.round(sliceEndContig)}`;

          renderBlocks.push({
            id: sliceId,
            file: v.file,
            name: v.name,
            originalId: v.id,
            originalVideo: v.originalVideo || v,
            isSlice: true,
            sliceIndex: sIdx,
            totalSlices: numSlices,
            contigStart: sliceStartContig,
            contigEnd: sliceEndContig,
            seekTimeSeconds,
            startTime: v.startTime + Math.max(0, sliceStartContig - v.contigStart),
            duration: sliceSpan / 1000,
          });
        }
      } else {
        if (currentCluster) {
          finalizeClusterMid(currentCluster);
          currentCluster = null;
        }
        renderBlocks.push(v);
      }
    }

    if (currentCluster) {
      finalizeClusterMid(currentCluster);
    }

    return renderBlocks;
  }, [continuousMap, minScrubThumbnailSize, globalWidth, continuousZoomState, footageScrubRows, thumbnailLimit]);

  const continuousTicksByRow = useMemo(() => {
    const rows: { pct: number; label: string; blockId?: string }[][] = Array.from({ length: footageScrubRows }).map(() => []);
    if (globalWidth === 0 || continuousMap.totalContig === 0) return rows;

    const isZoomed = continuousZoomState !== null;
    const viewContigStart = isZoomed ? continuousZoomState.startContig : 0;
    const viewContigSpan = isZoomed ? continuousZoomState.spanContig : continuousMap.totalContig;
    const rowDuration = viewContigSpan / footageScrubRows;

    // Show at least 5 ticks across minimum, scaling with available screen width
    const ticksCountPerRow = Math.max(5, Math.min(10, Math.floor(globalWidth / 130)));

    const firstBlock = continuousMap.blocks[0];
    const lastBlock = continuousMap.blocks[continuousMap.blocks.length - 1];
    const isMultiDayFootage =
      continuousMap.blocks.length > 1 &&
      firstBlock &&
      lastBlock &&
      new Date(firstBlock.startTime).toDateString() !==
        new Date(lastBlock.startTime).toDateString();

    for (let r = 0; r < footageScrubRows; r++) {
      const rowStart = viewContigStart + r * rowDuration;

      for (let i = 0; i < ticksCountPerRow; i++) {
        const pct = (i / (ticksCountPerRow - 1)) * 100;
        const targetContig = rowStart + (pct / 100) * rowDuration;

        let block: any = null;
        let low = 0;
        let high = continuousMap.blocks.length - 1;
        let bsIter = 0;
        while (low <= high && bsIter++ < 100) {
          const mid = Math.floor((low + high) / 2);
          const b = continuousMap.blocks[mid];
          if (targetContig >= b.contigStart && targetContig <= b.contigEnd) {
            block = b;
            break;
          } else if (targetContig < b.contigStart) {
            high = mid - 1;
          } else {
            low = mid + 1;
          }
        }

        if (!block && continuousMap.blocks.length > 0) {
          if (high < 0) block = continuousMap.blocks[0];
          else if (low >= continuousMap.blocks.length) block = continuousMap.blocks[continuousMap.blocks.length - 1];
          else block = continuousMap.blocks[Math.max(0, Math.min(continuousMap.blocks.length - 1, high))];
        }

        if (block) {
          const timeInsideBlock = Math.max(0, Math.min(targetContig - block.contigStart, block.duration * 1000));
          const realTime = block.startTime + timeInsideBlock;
          const d = new Date(realTime);

          let label = "";
          if (rowDuration <= 10000) {
            // Very tight zoom (<= 10s): show time with seconds + frame index
            const tickFps = activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFps || 30);
            const frameNum = getFrameWithinSecond(realTime, tickFps);
            const frameStr = `(${String(frameNum).padStart(tickFps >= 100 ? 3 : 2, "\u00A0")}f)`;
            const timePart = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }).replace(/[\s\u202F]+(AM|PM)/i, `${frameStr}$1`);
            label = isMultiDayFootage
              ? `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${timePart}`
              : timePart;
          } else if (isMultiDayFootage || rowDuration < 60 * 60 * 1000) {
            // Multi-day clips or under 60 minutes: explicitly show Date and Time (Month Day, Time)
            label = `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
          } else if (rowDuration < 24 * 60 * 60 * 1000) {
            // Less than 24 hours: show Date & Hour:min AM/PM
            label = `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
          } else if (rowDuration < 30 * 24 * 60 * 60 * 1000) {
            // Less than 30 days: show days (with time if <= 3 days for distinction)
            if (rowDuration <= 3 * 24 * 60 * 60 * 1000) {
              label = `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
            } else {
              label = d.toLocaleDateString([], { month: "short", day: "numeric" });
            }
          } else if (rowDuration < 365 * 24 * 60 * 60 * 1000) {
            // Months view (< 1 year): show Month & Day
            label = d.toLocaleDateString([], { month: "short", day: "numeric" });
          } else {
            // Multi-year view: show Month & Year
            label = d.toLocaleDateString([], { month: "short", year: "numeric" });
          }

          rows[r].push({
            pct,
            label,
            blockId: block?.id,
          });
        }
      }
    }

    // Allow date/time to be shown multiple times for distinct videos (e.g. multi-camera views, re-encoded files)
    const uniqueRows = rows.map((ticks) => {
      const uniqueTicks: { pct: number; label: string; blockId?: string }[] = [];
      for (const t of ticks) {
        const last = uniqueTicks[uniqueTicks.length - 1];
        if (
          !last ||
          last.blockId !== t.blockId ||
          (last.label !== t.label && Math.abs(last.pct - t.pct) >= 4)
        ) {
          uniqueTicks.push(t);
        }
      }
      return uniqueTicks;
    });

    return uniqueRows;
  }, [continuousMap, globalWidth, footageScrubRows, continuousZoomState, activeVideo, activeFps]);

  const lastActiveVideoIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (onActiveVideoChange) {
      const currentId = activeVideo?.id;
      if (currentId !== lastActiveVideoIdRef.current) {
        lastActiveVideoIdRef.current = currentId;
        onActiveVideoChange(activeVideo || null);
      }
    }
  }, [activeVideo, onActiveVideoChange]);

  const resolveVideoFile = useCallback((vid: any): VideoFile | null => {
    if (!vid) return null;
    if (vid.originalVideo && vid.originalVideo.file) return vid.originalVideo as VideoFile;
    if (vid.file) return vid as VideoFile;
    if (vid.clusterVideos && vid.clusterVideos[0]?.file) return vid.clusterVideos[0];
    const foundAll =
      allVideosIndex.byId.get(vid.id) ||
      (vid.originalId ? allVideosIndex.byId.get(vid.originalId) : undefined);
    if (foundAll && foundAll.file) return foundAll;
    const foundVid =
      sortedVideosById.get(vid.id) ||
      (vid.originalId ? sortedVideosById.get(vid.originalId) : undefined);
    if (foundVid && foundVid.file) return foundVid;
    if (activeVideo && (activeVideo.id === vid.id || activeVideo.id === vid.originalId)) return activeVideo;
    return vid as VideoFile;
  }, [allVideosIndex, sortedVideosById, activeVideo]);

  const renderableContinuousBlocksRef = useRef(renderableContinuousBlocks);
  useEffect(() => {
    renderableContinuousBlocksRef.current = renderableContinuousBlocks;
  }, [renderableContinuousBlocks]);

  const renderableGlobalBlocksRef = useRef(renderableGlobalBlocks);
  useEffect(() => {
    renderableGlobalBlocksRef.current = renderableGlobalBlocks;
  }, [renderableGlobalBlocks]);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  const coreTimelineConstructionRef = useRef(coreTimelineConstruction);
  coreTimelineConstructionRef.current = coreTimelineConstruction;

  const scrubBarModeRef = useRef(scrubBarMode);
  scrubBarModeRef.current = scrubBarMode;

  const continuousTotalContigRef = useRef(continuousMap.totalContig);
  continuousTotalContigRef.current = continuousMap.totalContig;

  const handleStartRegenerateModal = useCallback((targetVideo: any, block?: any) => {
    const realVid = resolveVideoFile(targetVideo);
    if (realVid) {
      if (block) setRegenModalBlock(block);
      else setRegenModalBlock(targetVideo);
      setRegenModalVideo(realVid);
    }
  }, [resolveVideoFile]);

  const handleApplyCurrentVideoToAlbumThumbnail = useCallback(() => {
    if (!activeAlbum) return;
    if (isPlaying) {
      setIsPlaying(false);
      try { videoRef1.current?.pause(); } catch(e) {}
      try { videoRef2.current?.pause(); } catch(e) {}
    }
    const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
    let thumbUrl = "";
    if (activeEl && activeEl.videoWidth && activeEl.videoHeight) {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(activeEl.videoWidth, 640);
        canvas.height = Math.round(canvas.width * (activeEl.videoHeight / activeEl.videoWidth));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(activeEl, 0, 0, canvas.width, canvas.height);
          thumbUrl = canvas.toDataURL("image/jpeg", 0.85);
        }
      } catch (err) {
        console.warn("Failed to capture video frame for album thumbnail:", err);
      }
    }
    if (!thumbUrl && activeVideo) {
      if (isPhoto(activeVideo.file as any)) {
        try {
          thumbUrl = createPlayableMediaUrl(activeVideo.file) || "";
        } catch (e) {}
      }
    }

    if (thumbUrl) {
      if (onSetAlbumThumbnail) {
        onSetAlbumThumbnail(activeAlbum.id, thumbUrl);
      }
      safeLocalStorage.setItem(`stitch_album_thumb_${activeAlbum.id}`, thumbUrl);
      safeAlert(`Applied current video frame to Album Thumbnail for "${activeAlbum.name}"!`);
    } else {
      safeAlert("Could not capture video frame. Please ensure video is active.");
    }
  }, [activeAlbum, isPlaying, activeVideo, onSetAlbumThumbnail]);

  const zoomRebuildTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hoveredZoomIndexRef = useRef<number | null>(null);
  const zoomGenerationRunIdRef = useRef<number>(0);
  const generatingThumbIdsRef = useRef<Set<string>>(new Set());
  const pendingThumbBatchRef = useRef<Record<string, string>>({});
  const thumbFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const queueThumbStateUpdate = useCallback((entries: Record<string, string>) => {
    Object.assign(pendingThumbBatchRef.current, entries);
    if (thumbFlushTimerRef.current !== null) return;
    thumbFlushTimerRef.current = setTimeout(() => {
      thumbFlushTimerRef.current = null;
      const batch = pendingThumbBatchRef.current;
      pendingThumbBatchRef.current = {};
      if (Object.keys(batch).length > 0) {
        setThumbnails((prev) => ({ ...prev, ...batch }));
      }
    }, 100);
  }, []);

  useEffect(() => {
    return () => {
      if (thumbFlushTimerRef.current !== null) {
        clearTimeout(thumbFlushTimerRef.current);
        thumbFlushTimerRef.current = null;
      }
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
    };
  }, []);

  const getBlockThumbnail = useCallback((b: any): string | null => {
    if (!b) return null;
    if (thumbnails[b.id] && thumbnails[b.id] !== "error") return thumbnails[b.id];
    const c1 = thumbnailCache.get(b.id);
    if (c1 && c1 !== "error") return c1;

    if (b.originalId) {
      if (thumbnails[b.originalId] && thumbnails[b.originalId] !== "error") return thumbnails[b.originalId];
      const c2 = thumbnailCache.get(b.originalId);
      if (c2 && c2 !== "error") return c2;
    }

    if (b.clusterVideos && Array.isArray(b.clusterVideos)) {
      for (const cv of b.clusterVideos) {
        if (cv?.id) {
          if (thumbnails[cv.id] && thumbnails[cv.id] !== "error") return thumbnails[cv.id];
          const c3 = thumbnailCache.get(cv.id);
          if (c3 && c3 !== "error") return c3;
        }
      }
    }

    const resolved = resolveVideoFile(b);
    if (resolved && resolved.id && resolved.id !== b.id && resolved.id !== b.originalId) {
      if (thumbnails[resolved.id] && thumbnails[resolved.id] !== "error") return thumbnails[resolved.id];
      const c4 = thumbnailCache.get(resolved.id);
      if (c4 && c4 !== "error") return c4;
    }

    return null;
  }, [thumbnails, resolveVideoFile]);

  const getBlockThumbnailRef = useRef(getBlockThumbnail);
  getBlockThumbnailRef.current = getBlockThumbnail;

  const getBlockFilmstrip = useCallback((b: any): string | null => {
    if (!b) return null;
    if (filmstrips[b.id] && filmstrips[b.id] !== "error") return filmstrips[b.id];
    const c1 = filmstripCache.get(b.id);
    if (c1 && c1 !== "error") return c1;

    if (b.originalId) {
      if (filmstrips[b.originalId] && filmstrips[b.originalId] !== "error") return filmstrips[b.originalId];
      const c2 = filmstripCache.get(b.originalId);
      if (c2 && c2 !== "error") return c2;
    }

    if (b.clusterVideos && Array.isArray(b.clusterVideos)) {
      for (const cv of b.clusterVideos) {
        if (cv?.id) {
          if (filmstrips[cv.id] && filmstrips[cv.id] !== "error") return filmstrips[cv.id];
          const c3 = filmstripCache.get(cv.id);
          if (c3 && c3 !== "error") return c3;
        }
      }
    }

    const resolved = resolveVideoFile(b);
    if (resolved && resolved.id && resolved.id !== b.id && resolved.id !== b.originalId) {
      if (filmstrips[resolved.id] && filmstrips[resolved.id] !== "error") return filmstrips[resolved.id];
      const c4 = filmstripCache.get(resolved.id);
      if (c4 && c4 !== "error") return c4;
    }

    return null;
  }, [filmstrips, resolveVideoFile]);

  const getBlockFilmstripRef = useRef(getBlockFilmstrip);
  getBlockFilmstripRef.current = getBlockFilmstrip;

  const lastImmediateHoverReqRef = useRef<{ id: string; at: number }>({ id: "", at: 0 });

  const ensureBlockThumbnail = useCallback((b: any, allowDuringPlayback: boolean = false, tier: "visible" | "forced" = "visible") => {
    if (!b) return false;
    const currentThumb = getBlockThumbnail(b);
    if (currentThumb) return false;

    const targetId = b.id || b.originalId;
    // One that is only waiting in the queue may still be forced
    const isGenerating = generatingThumbIdsRef.current.has(targetId) || (b.id && generatingThumbIdsRef.current.has(b.id));
    if (!targetId || (isGenerating && tier !== "forced")) return false;

    const resolved = resolveVideoFile(b);
    const targetFile = b.file || b.originalVideo?.file || (b.clusterVideos && b.clusterVideos.find((cv: any) => cv?.file)?.file) || resolved?.file;
    if (!targetFile) return false;

    // Playback and UI interactions take strict priority over background block thumbnails,
    // except for the gentle single-block gapless scrub bar trickle once the current video filmstrip is done.
    if (scrubStateRef.current !== null && !isPhoto(targetFile)) {
      return false;
    }
    if (isPlayingRef.current && !isPhoto(targetFile) && !allowDuringPlayback) {
      return false;
    }

    // Defer starting queued visible decode while actively moving mouse if configured (outside gentle playback trickle)
    if (!allowDuringPlayback) {
      const idleCfg = getThumbIdleConfig();
      if (
        idleCfg.mouseIdleHaltEnabled &&
        idleCfg.pauseVisibleDuringMouseMove &&
        isMouseMoving(idleCfg.mouseIdleDelayMs)
      ) {
        return false;
      }
    }

    generatingThumbIdsRef.current.add(targetId);
    if (b.id) generatingThumbIdsRef.current.add(b.id);

    const seekSec = b.seekTimeSeconds;
    generateThumb(targetFile, 1, seekSec, tier)
      .then((dataUrl) => {
        generatingThumbIdsRef.current.delete(targetId);
        if (b.id) generatingThumbIdsRef.current.delete(b.id);
        if (dataUrl && dataUrl.length > 20) {
          thumbnailCache.set(targetId, dataUrl);
          if (b.id) thumbnailCache.set(b.id, dataUrl);
          if (b.originalId) thumbnailCache.set(b.originalId, dataUrl);
          if (resolved?.id) thumbnailCache.set(resolved.id, dataUrl);
          thumbnailStageMap.set(targetId, 1);
          if (b.id) thumbnailStageMap.set(b.id, 1);
          if (b.originalId) thumbnailStageMap.set(b.originalId, 1);
          if (resolved?.id) thumbnailStageMap.set(resolved.id, 1);
          thumbnailFailCountMap.delete(targetId);
          if (b.id) thumbnailFailCountMap.delete(b.id);
          if (b.originalId) thumbnailFailCountMap.delete(b.originalId);
          if (resolved?.id) thumbnailFailCountMap.delete(resolved.id);
          invalidateThumbnailCount();

          const batch: Record<string, string> = { [targetId]: dataUrl };
          if (b.id) batch[b.id] = dataUrl;
          if (b.originalId) batch[b.originalId] = dataUrl;
          if (resolved?.id) batch[resolved.id] = dataUrl;
          queueThumbStateUpdate(batch);

          window.dispatchEvent(
            new CustomEvent("thumb-generated", {
              detail: { id: targetId, videoId: targetId, url: dataUrl, fromUnifiedPlayer: true },
            })
          );
          if (b.id && b.id !== targetId) {
            window.dispatchEvent(
              new CustomEvent("thumb-generated", {
                detail: { id: b.id, videoId: b.id, url: dataUrl, fromUnifiedPlayer: true },
              })
            );
          }
        }
      })
      .catch(() => {
        generatingThumbIdsRef.current.delete(targetId);
        if (b.id) generatingThumbIdsRef.current.delete(b.id);
      });
    return true;
  }, [getBlockThumbnail, resolveVideoFile, queueThumbStateUpdate]);

  const ensureBlockThumbnailRef = useRef(ensureBlockThumbnail);
  ensureBlockThumbnailRef.current = ensureBlockThumbnail;
  /** Files that give no picture must not be tried over and over while a video plays. */
  const playbackThumbTriesRef = useRef(new Map<string, number>());

  const requestImmediateHoverThumbnail = useCallback((b: any, offsetSec?: number) => {
    if (!b || !hoverPreviewEn) return;
    if (getBlockThumbnail(b)) return;
    const targetId = b.id || b.originalId;
    if (!targetId || generatingThumbIdsRef.current.has(targetId) || (b.id && generatingThumbIdsRef.current.has(b.id))) return;

    const nowMs = performance.now();
    if (lastImmediateHoverReqRef.current.id === targetId && nowMs - lastImmediateHoverReqRef.current.at < 55) {
      return;
    }
    lastImmediateHoverReqRef.current = { id: targetId, at: nowMs };

    const resolved = resolveVideoFile(b);
    const targetFile = b.file || b.originalVideo?.file || (b.clusterVideos && b.clusterVideos.find((cv: any) => cv?.file)?.file) || resolved?.file;
    if (!targetFile) return;

    generatingThumbIdsRef.current.add(targetId);
    if (b.id) generatingThumbIdsRef.current.add(b.id);
    const seekSec = offsetSec !== undefined && offsetSec >= 0 ? offsetSec : (b.seekTimeSeconds !== undefined ? b.seekTimeSeconds : 0.2);
    generateThumb(targetFile, 1, seekSec, "immediate")
      .then((dataUrl) => {
        generatingThumbIdsRef.current.delete(targetId);
        if (b.id) generatingThumbIdsRef.current.delete(b.id);
        if (dataUrl && dataUrl.length > 20) {
          thumbnailCache.set(targetId, dataUrl);
          if (b.id) thumbnailCache.set(b.id, dataUrl);
          if (b.originalId) thumbnailCache.set(b.originalId, dataUrl);
          if (resolved?.id) thumbnailCache.set(resolved.id, dataUrl);
          thumbnailStageMap.set(targetId, 1);
          if (b.id) thumbnailStageMap.set(b.id, 1);
          if (b.originalId) thumbnailStageMap.set(b.originalId, 1);
          if (resolved?.id) thumbnailStageMap.set(resolved.id, 1);
          thumbnailFailCountMap.delete(targetId);
          if (b.id) thumbnailFailCountMap.delete(b.id);
          if (b.originalId) thumbnailFailCountMap.delete(b.originalId);
          if (resolved?.id) thumbnailFailCountMap.delete(resolved.id);
          invalidateThumbnailCount();

          const batch: Record<string, string> = { [targetId]: dataUrl };
          if (b.id) batch[b.id] = dataUrl;
          if (b.originalId) batch[b.originalId] = dataUrl;
          if (resolved?.id) batch[resolved.id] = dataUrl;
          queueThumbStateUpdate(batch);
        }
      })
      .catch(() => {
        generatingThumbIdsRef.current.delete(targetId);
        if (b.id) generatingThumbIdsRef.current.delete(b.id);
      });
  }, [hoverPreviewEn, getBlockThumbnail, resolveVideoFile, queueThumbStateUpdate]);

  const requestImmediateHoverThumbnailRef = useRef(requestImmediateHoverThumbnail);
  requestImmediateHoverThumbnailRef.current = requestImmediateHoverThumbnail;

  // Note: visible-only scrub bar prioritization happens after shouldAutoHideControls is defined below (around line 5450).
  // Keep only the hover-independent zoom-slice warm timer trigger helper ref here.
  const zoomRebuildTimerRefHook = true;
  void zoomRebuildTimerRefHook;

  const sweepVisibleThumbnails = useCallback(() => {
    const idleCfg = getThumbIdleConfig();
    if (!isActiveRef.current || !coreTimelineConstructionRef.current) return;
    if (isPlayingRef.current || scrubStateRef.current !== null || isBackgroundProcessingPaused()) return;
    if (!idleCfg.prioritizeVisibleOnIdle) return;
    if (
      idleCfg.mouseIdleHaltEnabled &&
      idleCfg.pauseVisibleDuringMouseMove &&
      isMouseMoving(idleCfg.mouseIdleDelayMs)
    ) {
      return;
    }

    const mode = scrubBarModeRef.current;
    const isContinuousVisible = mode !== "basic" && continuousTotalContigRef.current > 0;
    const isGlobalVisible = mode === "detailed" || mode === "advanced";

    if (isContinuousVisible) {
      renderableContinuousBlocksRef.current.forEach((b) => {
        ensureBlockThumbnail(b);
      });
    }
    if (isGlobalVisible) {
      renderableGlobalBlocksRef.current.forEach((b) => {
        if ((b.widthPct ?? 0) >= 5) {
          ensureBlockThumbnail(b);
        }
      });
    }
    if (activeVideoRef.current) {
      ensureBlockThumbnail(activeVideoRef.current);
    }
    pumpVideoThumbQueue();
  }, [ensureBlockThumbnail]);

  useEffect(() => {
    const handleIdleOrConfigChange = () => {
      sweepVisibleThumbnails();
    };
    const handleBgPauseChange = (e: Event) => {
      const paused = (e as CustomEvent)?.detail?.paused;
      if (!paused) {
        sweepVisibleThumbnails();
      }
    };
    window.addEventListener(MOUSE_IDLE_EVENT, handleIdleOrConfigChange);
    window.addEventListener(THUMB_IDLE_CONFIG_EVENT, handleIdleOrConfigChange);
    window.addEventListener(BACKGROUND_PROCESSING_PAUSE_EVENT, handleBgPauseChange);
    return () => {
      window.removeEventListener(MOUSE_IDLE_EVENT, handleIdleOrConfigChange);
      window.removeEventListener(THUMB_IDLE_CONFIG_EVENT, handleIdleOrConfigChange);
      window.removeEventListener(BACKGROUND_PROCESSING_PAUSE_EVENT, handleBgPauseChange);
    };
  }, [sweepVisibleThumbnails]);

  // Synchronize prioritization queues strictly for rendered/visible bars:
  useEffect(() => {
    const timelineActive = Boolean(isActive && coreTimelineConstruction);
    const scrubBarsHiddenNow =
      !timelineActive ||
      isPlayerLocked ||
      (!isMobileView && !isScrubBarPinned && !isMouseMovingFullscreen && scrubState === null && !isDraggingLowerPanel && activeGripResize === null && !isGrowthChartOverlayOpen && !hasActivePlayerMenuStateFallback());

    function hasActivePlayerMenuStateFallback() {
      return (
        isPicturePopoverOpen ||
        isAdvancedStudioOpen ||
        isNewFlagModalOpen ||
        showCustomRangeModal ||
        contextMenu !== null ||
        showCastDashboard ||
        showWindowsCastModal ||
        showLockSetupModal ||
        isClockMenuOpen ||
        isLocationMenuOpen ||
        isAgeClockMenuOpen ||
        isStopwatchMenuOpen ||
        isGrowthChartMenuOpen
      );
    }

    const isDetailedOrAdvanced = scrubBarMode === "detailed" || scrubBarMode === "advanced";
    // Keep Current Video filmstrip active in Detailed/Advanced mode or when Current Video is selected in Basic/Compact/Minimal,
    // including during smooth playback when controls auto-hide so it is ready right after the start delay.
    const activeFilmstripShown =
      timelineActive &&
      !isPlayerLocked &&
      (isDetailedOrAdvanced || compactScrubSource === "current");
    ThumbnailPrioritization.activeFilmstripVisible = activeFilmstripShown;

    if (!timelineActive) {
      ThumbnailPrioritization.visibleVideos = [];
      ThumbnailPrioritization.syncVisiblePriorityIds([]);
      syncQueuedVisibleThumbTiers([], null, null);
      ThumbnailPrioritization.activeVideo = activeVideo;
      syncActiveVideoDwell(activeVideo?.id ?? null);
      if (zoomRebuildTimerRef.current) {
        clearTimeout(zoomRebuildTimerRef.current);
        zoomRebuildTimerRef.current = null;
      }
      return;
    }

    const idleCfg = getThumbIdleConfig();
    const canEnsureVisibleNow =
      !isPlaying &&
      scrubStateRef.current === null &&
      !isBackgroundProcessingPaused() &&
      !(idleCfg.mouseIdleHaltEnabled && idleCfg.pauseVisibleDuringMouseMove && isMouseMoving(idleCfg.mouseIdleDelayMs));

    const visibleMap = new Map<string, any>();
    const visiblePriorityIds = new Set<string>();
    const visibleFiles: File[] = [];
    const isContinuousVisible =
      (isDetailedOrAdvanced || (!isDetailedOrAdvanced && compactScrubSource === "gapless")) &&
      continuousMap.totalContig > 0;
    const isGlobalVisible =
      isDetailedOrAdvanced || (!isDetailedOrAdvanced && compactScrubSource === "timeline");

    if (isContinuousVisible) {
      renderableContinuousBlocks.forEach((b) => {
        if (b.id) {
          visibleMap.set(b.id, b);
          visiblePriorityIds.add(b.id);
        }
        if (b.originalId) visiblePriorityIds.add(b.originalId);
        const f = b.file || b.originalVideo?.file || b.clusterVideos?.[0]?.file;
        if (f) visibleFiles.push(f);
        if (canEnsureVisibleNow) {
          ensureBlockThumbnail(b);
        }
      });
    }

    if (isGlobalVisible) {
      renderableGlobalBlocks.forEach((b) => {
        // Only prioritize Album Scrub blocks that actually display a thumbnail (>= 5% width)
        if ((b.widthPct ?? 0) >= 5) {
          if (b.id) {
            visibleMap.set(b.id, b);
            visiblePriorityIds.add(b.id);
          }
          if (b.originalId) visiblePriorityIds.add(b.originalId);
          const f = b.file || b.originalVideo?.file || b.clusterVideos?.[0]?.file;
          if (f) visibleFiles.push(f);
          if (canEnsureVisibleNow) {
            ensureBlockThumbnail(b);
          }
        }
      });
    }

    const resolvedActive = activeVideo ? resolveVideoFile(activeVideo) : null;
    const activeFileForTier = resolvedActive?.file || activeVideo?.file || null;
    const hoveredObj = ThumbnailPrioritization.hoveredVideo;
    const resolvedHovered = hoveredObj ? resolveVideoFile(hoveredObj) : null;
    const hoveredFileForTier = hoveredObj?.file || resolvedHovered?.file || null;

    if (activeVideo && activeVideo.id) {
      visibleMap.set(activeVideo.id, activeVideo);
      visiblePriorityIds.add(activeVideo.id);
      if (resolvedActive?.id) visiblePriorityIds.add(resolvedActive.id);
      if (activeFileForTier) visibleFiles.push(activeFileForTier);
    }
    if (hoveredObj?.id) {
      visiblePriorityIds.add(hoveredObj.id);
      if (hoveredFileForTier) {
        visibleFiles.push(hoveredFileForTier);
      }
    }

    ThumbnailPrioritization.visibleVideos = Array.from(visibleMap.values());
    ThumbnailPrioritization.syncVisiblePriorityIds(visiblePriorityIds);
    syncQueuedVisibleThumbTiers(visibleFiles, activeFileForTier, hoveredFileForTier);
    ThumbnailPrioritization.activeVideo = activeVideo;
    syncActiveVideoDwell(activeVideo?.id ?? null);

    // Clear any previous debounce timer for zoom slices
    if (zoomRebuildTimerRef.current) {
      clearTimeout(zoomRebuildTimerRef.current);
      zoomRebuildTimerRef.current = null;
    }

    const currentZoom = continuousZoomStateRef.current;
    const isZoomed = currentZoom !== null && zoomSliderRef.current > 0;

    if (isContinuousVisible && isZoomed && renderableContinuousBlocks.length > 0 && !isPlaying) {
      zoomRebuildTimerRef.current = setTimeout(() => {
        if (isPlayingRef.current || scrubStateRef.current !== null || isBackgroundProcessingPaused()) {
          return;
        }
        const currentRunId = ++zoomGenerationRunIdRef.current;
        const fileMap = new Map<File, ZoomThumbTarget[]>();

        for (let idx = 0; idx < renderableContinuousBlocks.length; idx++) {
          const b = renderableContinuousBlocks[idx];
          const fileToPlay = b.file || b.originalVideo?.file;
          if (!fileToPlay) continue;

          const cached = thumbnailCache.get(b.id);
          if (!cached || cached === "error") {
            const seekSec = b.seekTimeSeconds !== undefined ? b.seekTimeSeconds : 0.2;
            if (!fileMap.has(fileToPlay)) {
              fileMap.set(fileToPlay, []);
            }
            fileMap.get(fileToPlay)!.push({
              id: b.id,
              seekSec,
              blockIndex: idx,
              randomRank: Math.random(),
            });
          }
        }

        fileMap.forEach((targets, file) => {
          generateMultipleThumbsForFile(
            file,
            targets,
            (id, dataUrl) => {
              if (dataUrl && dataUrl.length > 20) {
                thumbnailCache.set(id, dataUrl);
                thumbnailStageMap.set(id, 1);
                invalidateThumbnailCount();
                queueThumbStateUpdate({ [id]: dataUrl });
                window.dispatchEvent(new CustomEvent("thumb-generated", { detail: { id, videoId: id, url: dataUrl, fromUnifiedPlayer: true } }));
              }
            },
            () => hoveredZoomIndexRef.current,
            () => zoomGenerationRunIdRef.current !== currentRunId || isPlayingRef.current || scrubStateRef.current !== null || isBackgroundProcessingPaused()
          ).catch(() => {});
        });
      }, 450);
    }

    return () => {
      if (zoomRebuildTimerRef.current) {
        clearTimeout(zoomRebuildTimerRef.current);
      }
    };
  }, [
    continuousZoomState,
    zoomSlider,
    renderableContinuousBlocks,
    renderableGlobalBlocks,
    activeVideo,
    ensureBlockThumbnail,
    isPlaying,
    queueThumbStateUpdate,
    isActive,
    isPlayerLocked,
    coreTimelineConstruction,
    isMobileView,
    isScrubBarPinned,
    isMouseMovingFullscreen,
    scrubState,
    isDraggingLowerPanel,
    activeGripResize,
    isGrowthChartOverlayOpen,
    scrubBarMode,
    compactScrubSource,
    continuousMap.totalContig,
  ]);

  /** Shows neither a thumbnail nor a filmstrip, and one can still be made. */
  const isBlockBlank = (block: any): boolean => {
    const id = block?.id || block?.originalId;
    return (
      Boolean(id) &&
      thumbnailCache.get(id) !== "error" &&
      !getBlockThumbnailRef.current(block) &&
      !getBlockFilmstripRef.current(block)
    );
  };

  const isGaplessBarShown =
    isActive &&
    coreTimelineConstruction &&
    !isPlayerLocked &&
    (scrubBarMode === "detailed" || scrubBarMode === "advanced" || compactScrubSource === "gapless") &&
    continuousMap.totalContig > 0;
  const isGaplessBarShownRef = useRef(isGaplessBarShown);
  isGaplessBarShownRef.current = isGaplessBarShown;

  // Thumbnails under the mouse on the Gapless bar are made at once, whatever the video does. Once the
  // mouse has been on the bar for GAPLESS_FILL_DELAY_MS, the whole bar is filled, outward from the mouse.
  const [gaplessFillPercent, setGaplessFillPercent] = useState<number | null>(null);
  const gaplessMouseRef = useRef({
    isInside: false,
    since: 0,
    leftAt: -Infinity,
    /** Where the mouse was last, in time along the bar. */
    contigMs: 0,
    /** Blocks the mouse went over, newest first. */
    recentIds: [] as string[],
    isFilling: false,
    timer: null as ReturnType<typeof setInterval> | null,
  });
  const forcedThumbTriesRef = useRef(new Map<string, number>());
  const forcedThumbIdsRef = useRef(new Set<string>());

  const stopGaplessMouseWork = useCallback(() => {
    const mouse = gaplessMouseRef.current;
    if (mouse.timer) clearInterval(mouse.timer);
    mouse.timer = null;
    mouse.isFilling = false;
    mouse.isInside = false;
    mouse.recentIds = [];
    setGaplessFillPercent(null);
  }, []);

  const runGaplessMouseWork = () => {
    const mouse = gaplessMouseRef.current;
    const isPaused = isBackgroundProcessingPaused();
    if (!isGaplessBarShownRef.current || (isPaused && !mouse.isFilling)) {
      stopGaplessMouseWork();
      return;
    }
    // Hidden bars, for example in full screen: carry on when they are back, so that the reason for
    // choppy playback is always on screen
    if (isPaused || shouldAutoHideControlsRef.current || scrubStateRef.current !== null) {
      mouse.isInside = false;
      return;
    }

    const blocks = renderableContinuousBlocksRef.current || [];
    const idOf = (block: any): string => block?.id || block?.originalId || "";
    const isMissing = (block: any) =>
      isBlockBlank(block) &&
      ((forcedThumbTriesRef.current.get(idOf(block)) || 0) < 2 || generatingThumbIdsRef.current.has(idOf(block)));
    const missing = blocks.filter(isMissing);

    if (!mouse.isFilling && mouse.isInside && performance.now() - mouse.since >= GAPLESS_FILL_DELAY_MS && missing.length > 0) {
      mouse.isFilling = true;
    }
    if (mouse.isFilling) {
      setGaplessFillPercent(Math.floor(((blocks.length - missing.length) / Math.max(1, blocks.length)) * 100));
      if (missing.length === 0) {
        mouse.isFilling = false;
        setTimeout(() => {
          if (!gaplessMouseRef.current.isFilling) setGaplessFillPercent(null);
        }, 900);
      }
    }

    const underMouse = mouse.recentIds.map((id) => missing.find((b: any) => idOf(b) === id)).filter(Boolean);
    mouse.recentIds = underMouse.map(idOf);
    if (!mouse.isInside && !mouse.isFilling && underMouse.length === 0) {
      if (mouse.timer) clearInterval(mouse.timer);
      mouse.timer = null;
      return;
    }

    const distance = (b: any) =>
      Math.max(0, b.contigStart - mouse.contigMs, mouse.contigMs - b.contigEnd);
    const wanted = mouse.isFilling
      ? [...underMouse, ...[...missing].sort((a: any, b: any) => distance(a) - distance(b))]
      : underMouse;
    for (const block of wanted) {
      // Nothing waits in line while the mouse picks, so that the newest place always comes next
      if (getForcedThumbRoom(mouse.isFilling ? 1 : 0) <= 0) break;
      const id = idOf(block);
      if (forcedThumbIdsRef.current.has(id) || (forcedThumbTriesRef.current.get(id) || 0) >= 2) continue;
      forcedThumbTriesRef.current.set(id, (forcedThumbTriesRef.current.get(id) || 0) + 1);
      if (ensureBlockThumbnailRef.current(block, true, "forced")) forcedThumbIdsRef.current.add(id);
    }
    for (const id of forcedThumbIdsRef.current) {
      if (!generatingThumbIdsRef.current.has(id)) forcedThumbIdsRef.current.delete(id);
    }
  };
  const runGaplessMouseWorkRef = useRef(runGaplessMouseWork);
  runGaplessMouseWorkRef.current = runGaplessMouseWork;

  const noteGaplessMouse = (contigMs: number) => {
    const mouse = gaplessMouseRef.current;
    const now = performance.now();
    // Going from one row to the next leaves the bar for a moment
    if (!mouse.isInside && now - mouse.leftAt > 500) mouse.since = now;
    mouse.isInside = true;
    mouse.contigMs = contigMs;
    const block = (renderableContinuousBlocksRef.current || []).find(
      (b: any) => contigMs >= b.contigStart && contigMs < b.contigEnd,
    );
    const id = block?.id || block?.originalId;
    if (id && mouse.recentIds[0] !== id && isBlockBlank(block)) {
      mouse.recentIds = [id, ...mouse.recentIds.filter((other) => other !== id)].slice(0, 3);
    }
    if (!mouse.timer) mouse.timer = setInterval(() => runGaplessMouseWorkRef.current(), 100);
  };

  const leaveGaplessBar = () => {
    const mouse = gaplessMouseRef.current;
    if (!mouse.isInside) return;
    mouse.isInside = false;
    mouse.leftAt = performance.now();
  };

  // Another album or period is another bar
  useEffect(() => stopGaplessMouseWork, [activeAlbum?.id, timeRangeStart, timeRangeEnd, stopGaplessMouseWork]);

  useEffect(() => {
    ThumbnailPrioritization.videoDecoder = decoderState.activeEngine;
  }, [decoderState.activeEngine]);

  // While playing, the thumbnails of the Gapless bar are made in between the filmstrips, nearest to
  // the playing video first. The queue itself decides when one may run.
  useEffect(() => {
    if (!isPlaying || !isGaplessBarShown) return;

    const timer = setInterval(() => {
      if (shouldHoldVisibleThumbsDuringPlayback() || isBackgroundProcessingPaused() || hasVisibleThumbWork()) return;
      const blocks = renderableContinuousBlocksRef.current || [];
      const active = activeVideoRef.current;
      const at = Math.max(0, blocks.findIndex((b: any) => active && (b.id === active.id || b.originalId === active.id)));
      const byDistance = blocks
        .map((block: any, i: number) => ({ block, distance: i >= at ? i - at : (at - i) * 2 }))
        .sort((a, b) => a.distance - b.distance);
      const chosen: any[] = [];
      for (const { block } of byDistance) {
        const id = block?.id || block?.originalId;
        if (!id || !isBlockBlank(block) || (playbackThumbTriesRef.current.get(id) || 0) >= 2) continue;
        chosen.push(block);
        if (chosen.length >= 4) break;
      }
      // The queue takes the newest request first
      for (const block of chosen.reverse()) {
        const id = block.id || block.originalId;
        if (ensureBlockThumbnailRef.current(block, true)) {
          playbackThumbTriesRef.current.set(id, (playbackThumbTriesRef.current.get(id) || 0) + 1);
        }
      }
    }, 150);
    return () => clearInterval(timer);
  }, [isPlaying, isGaplessBarShown]);

  const navigationTargets = useMemo(() => {
    const list = allVideos || videos;
    const d = (timeRangeEnd - timeRangeStart) / 86400000;

    let currentStart = timeRangeStart;
    let getPeriodStart: (ts: number) => number;
    let getPeriodEnd: (ts: number) => number;

    if (d <= 1) {
      currentStart = getStartOfDay(timeRangeStart);
      getPeriodStart = getStartOfDay;
      getPeriodEnd = getEndOfDay;
    } else if (d <= 7) {
      currentStart = getStartOfWeek(timeRangeStart);
      getPeriodStart = getStartOfWeek;
      getPeriodEnd = getEndOfWeek;
    } else if (d <= 32) {
      currentStart = getStartOfMonth(timeRangeStart);
      getPeriodStart = getStartOfMonth;
      getPeriodEnd = getEndOfMonth;
    } else {
      currentStart = getStartOfYear(timeRangeStart);
      getPeriodStart = getStartOfYear;
      getPeriodEnd = getEndOfYear;
    }

    const len = list.length;
    if (len === 0) {
      return {
        hasPrev: false,
        hasNext: false,
        prevStart: null,
        prevEnd: null,
        nextStart: null,
        nextEnd: null,
      };
    }

    let prevStart: number | null = null;
    let nextStart: number | null = null;

    if (len > 2000 && list[0].startTime <= list[len - 1].startTime) {
      // O(log N) binary search for previous & next period on large sorted albums
      // instead of calling new Date() 114,000+ times!
      let lo = 0;
      let hi = len;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (list[mid].startTime < currentStart) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0) {
        prevStart = getPeriodStart(list[lo - 1].startTime);
      }

      const currentEndBound = getPeriodEnd(currentStart);
      let lo2 = 0;
      let hi2 = len;
      while (lo2 < hi2) {
        const mid = (lo2 + hi2) >>> 1;
        if (list[mid].startTime <= currentEndBound) lo2 = mid + 1;
        else hi2 = mid;
      }
      if (lo2 < len) {
        nextStart = getPeriodStart(list[lo2].startTime);
      }
    } else {
      // Capture all unique starting positions of the periods that actually contain videos
      const periodStartsSet = new Set<number>();
      for (let i = 0; i < len; i++) {
        periodStartsSet.add(getPeriodStart(list[i].startTime));
      }
      const sortedStarts = Array.from(periodStartsSet).sort((a, b) => a - b);

      for (let i = sortedStarts.length - 1; i >= 0; i--) {
        if (sortedStarts[i] < currentStart) {
          prevStart = sortedStarts[i];
          break;
        }
      }

      for (let i = 0; i < sortedStarts.length; i++) {
        if (sortedStarts[i] > currentStart) {
          nextStart = sortedStarts[i];
          break;
        }
      }
    }

    return {
      hasPrev: prevStart !== null,
      hasNext: nextStart !== null,
      prevStart,
      prevEnd: prevStart !== null ? getPeriodEnd(prevStart) : null,
      nextStart,
      nextEnd: nextStart !== null ? getPeriodEnd(nextStart) : null,
    };
  }, [allVideos, videos, timeRangeStart, timeRangeEnd]);

  const handleNavigate = useCallback(
    (direction: "backward" | "forward") => {
      if (!onChangeTimeRange) return;
      if (
        direction === "backward" &&
        navigationTargets.hasPrev &&
        navigationTargets.prevStart !== null &&
        navigationTargets.prevEnd !== null
      ) {
        onChangeTimeRange(
          navigationTargets.prevStart,
          navigationTargets.prevEnd,
        );
      } else if (
        direction === "forward" &&
        navigationTargets.hasNext &&
        navigationTargets.nextStart !== null &&
        navigationTargets.nextEnd !== null
      ) {
        onChangeTimeRange(
          navigationTargets.nextStart,
          navigationTargets.nextEnd,
        );
      }
    },
    [navigationTargets, onChangeTimeRange],
  );

  const getClosestVideoBinarySearch = useCallback(
    (targetTime: number): VideoFile | undefined => {
      if (sortedVideos.length === 0) return undefined;

      let low = 0;
      let high = sortedVideos.length - 1;
      let closest: VideoFile = sortedVideos[0];
      let minDiff = Infinity;
      let bsIter = 0;

      while (low <= high && bsIter++ < 100) {
        const mid = Math.floor((low + high) / 2);
        const v = sortedVideos[mid];
        const vEnd = v.startTime + v.duration * 1000;

        if (targetTime >= v.startTime && targetTime <= vEnd) {
          return v;
        }

        const distToStart = Math.abs(targetTime - v.startTime);
        const distToEnd = Math.abs(targetTime - vEnd);
        const dist = Math.min(distToStart, distToEnd);

        if (dist < minDiff) {
          minDiff = dist;
          closest = v;
        }

        if (targetTime < v.startTime) {
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }

      return closest;
    },
    [sortedVideos],
  );

  const getClosestValidTimestamp = useCallback(
    (targetTime: number): number => {
      if (sortedVideos.length === 0) return targetTime;

      const closest = getClosestVideoBinarySearch(targetTime);
      if (!closest) return targetTime;

      if (
        targetTime >= closest.startTime &&
        targetTime <= closest.startTime + closest.duration * 1000
      ) {
        return targetTime;
      }

      if (targetTime < closest.startTime) {
        return closest.startTime;
      } else {
        return closest.startTime + closest.duration * 1000 - 1;
      }
    },
    [sortedVideos, getClosestVideoBinarySearch],
  );

  const pendingDragSeekRef = useRef<{ videoId: string; targetSec: number } | null>(null);
  const dragSeekStartedAtRef = useRef(0);
  const dragSeekLagTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // While a scrub bar is dragged into another clip, the player keeps the clip it has open and
  // scrubPreview shows the pictures. The player opens the new clip once the pointer rests or lets go.
  const [scrubHeldVideo, setScrubHeldVideo] = useState<VideoFile | null>(null);
  const scrubHeldVideoRef = useRef<VideoFile | null>(null);
  const holdPlayerClip = useCallback((video: VideoFile | null) => {
    scrubHeldVideoRef.current = video;
    setScrubHeldVideo(video);
  }, []);
  const scrubPreviewRef = useRef<ScrubPreview | null>(null);
  if (!scrubPreviewRef.current) scrubPreviewRef.current = new ScrubPreview();
  const scrubPreview = scrubPreviewRef.current;
  const attachScrubPreview = useCallback((el: HTMLDivElement | null) => scrubPreview.attach(el), [scrubPreview]);
  const scrubRestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubLoadedClipIdRef = useRef<() => string | null>(() => null);

  const holdCurrentPicture = useCallback(() => {
    const loadedId = scrubLoadedClipIdRef.current();
    const loaded = loadedId ? sortedVideos.find((v) => v.id === loadedId) : null;
    const isLoadedPhoto = Boolean(loaded && isPhoto(loaded.file as unknown as File));
    scrubPreview.holdPicture(isLoadedPhoto ? photoImgRef.current : videoRef.current, loaded?.rotation || 0);
    return loaded || activeVideoRef.current || null;
  }, [scrubPreview, sortedVideos]);

  const releasePlayerClip = useCallback(() => {
    if (scrubRestTimerRef.current) clearTimeout(scrubRestTimerRef.current);
    scrubRestTimerRef.current = null;
    if (!scrubHeldVideoRef.current) return;
    holdCurrentPicture();
    scrubPreview.closeIdleFiles();
    holdPlayerClip(null);
  }, [scrubPreview, holdCurrentPicture, holdPlayerClip]);

  const previewScrubTarget = useCallback(
    (video: VideoFile, mediaSec: number) => {
      const loadedId = scrubLoadedClipIdRef.current();
      if (loadedId && video.id !== loadedId) {
        if (!scrubHeldVideoRef.current) {
          const loaded = holdCurrentPicture();
          if (loaded) {
            holdPlayerClip(loaded);
            const el = videoRef.current;
            if (el && !el.paused) el.pause();
          }
        }
      } else if (scrubHeldVideoRef.current) {
        holdPlayerClip(null);
      }
      // Back in the clip the player has open, and nothing covers it: the player shows it by itself.
      if (!scrubHeldVideoRef.current && !scrubPreview.isVisible) return;

      const clipOffset = mediaSec - ((video as any).flagStartOffsetSec || 0);
      scrubPreview.request({
        clipId: video.id,
        file: video.file as unknown as File,
        isPhoto: isPhoto(video.file as unknown as File),
        sec: mediaSec,
        fraction: video.duration > 0 ? clipOffset / video.duration : 0,
        rotation: video.rotation || 0,
        filmstripUrl: getBlockFilmstrip(video),
        thumbnailUrl: getBlockThumbnail(video),
      });

      if (scrubRestTimerRef.current) clearTimeout(scrubRestTimerRef.current);
      const restingSince = performance.now();
      const openWhenResting = () => {
        const waited = performance.now() - restingSince;
        // The picture under the pointer comes first; the player opens the clip after it.
        if (scrubPreview.isIdle || waited > 1200) releasePlayerClip();
        else scrubRestTimerRef.current = setTimeout(openWhenResting, 50);
      };
      scrubRestTimerRef.current = setTimeout(openWhenResting, 250);
    },
    [scrubPreview, holdCurrentPicture, holdPlayerClip, releasePlayerClip, getBlockFilmstrip, getBlockThumbnail],
  );

  useEffect(() => {
    return () => {
      if (scrubRestTimerRef.current) clearTimeout(scrubRestTimerRef.current);
      if (dragSeekLagTimerRef.current) clearTimeout(dragSeekLagTimerRef.current);
      scrubPreview.release();
    };
  }, [scrubPreview]);

  const seekVideoInstantOrCoalesce = useCallback(
    (videoId: string, desiredSec: number, forceImmediate: boolean = false) => {
      const el = videoRef.current;
      if (!el || el.dataset.videoId !== videoId || el.readyState < 1) {
        pendingDragSeekRef.current = { videoId, targetSec: desiredSec };
        return;
      }
      if (Math.abs(el.currentTime - desiredSec) <= 0.005) {
        pendingDragSeekRef.current = null;
        return;
      }
      const seekNow = (sec: number) => {
        pendingDragSeekRef.current = null;
        dragSeekStartedAtRef.current = performance.now();
        el.currentTime = sec;
      };
      const lagMs = performance.now() - dragSeekStartedAtRef.current;
      if (!el.seeking || forceImmediate || lagMs > MAX_SCRUB_LAG_MS) {
        seekNow(desiredSec);
      } else {
        // One picture at a time, then straight to the newest position. A picture that takes longer
        // than MAX_SCRUB_LAG_MS is given up for the newest position.
        pendingDragSeekRef.current = { videoId, targetSec: desiredSec };
        if (dragSeekLagTimerRef.current) clearTimeout(dragSeekLagTimerRef.current);
        dragSeekLagTimerRef.current = setTimeout(() => {
          const pending = pendingDragSeekRef.current;
          if (!pending || pending.videoId !== el.dataset.videoId || !el.seeking) return;
          if (performance.now() - dragSeekStartedAtRef.current >= MAX_SCRUB_LAG_MS) seekNow(pending.targetSec);
        }, MAX_SCRUB_LAG_MS - lagMs + 1);
      }
    },
    [],
  );

  const applyScrubTime = useCallback(
    (barType: "active" | "continuous" | "global", pct: number, forceImmediate: boolean = false) => {
      // Clear any pending jump seek verification and active gap hold immediately when user scrubs
      clearGapHold();
      pendingVideoSeekRef.current = null;
      pendingJumpRef.current = null;
      if (seekVerificationTimerRef.current) {
        clearTimeout(seekVerificationTimerRef.current);
        seekVerificationTimerRef.current = null;
      }
      notifyActiveVideoInteraction(500);

      if (barType === "active" && activeVideo) {
        const quantizedPct = Math.round(pct * 4000) / 4000;
        const isFlag = (activeVideo as any).flagId !== undefined;
        if (isFlag) {
          const flagId = (activeVideo as any).flagId;
          const flagSegments = sortedVideos.filter((v: any) => v.flagId === flagId);
          const flagDurSec = (activeVideo as any).flagDuration || flagSegments.reduce((acc, v) => acc + v.duration, 0) || activeVideo.duration;
          const targetFlagSec = Math.max(0, Math.min(flagDurSec, quantizedPct * flagDurSec));

          let accumSec = 0;
          let matchedSeg = flagSegments[0] || activeVideo;
          let offsetInSegSec = 0;
          for (const seg of flagSegments) {
            if (targetFlagSec <= accumSec + seg.duration) {
              matchedSeg = seg;
              offsetInSegSec = targetFlagSec - accumSec;
              break;
            }
            accumSec += seg.duration;
          }
          if (targetFlagSec >= accumSec && flagSegments.length > 0) {
            matchedSeg = flagSegments[flagSegments.length - 1];
            offsetInSegSec = Math.max(0, matchedSeg.duration - 0.05);
          }

          if (matchedSeg.id !== activeVideo.id) {
            setActiveVideoId(matchedSeg.id);
          }
          const targetTime = matchedSeg.startTime + offsetInSegSec * 1000;
          currentTimestampRef.current = targetTime;
          setLastManualScrubTime(targetTime);
          setCurrentTimestamp(targetTime);
          setGlobalFocusTime(targetTime);

          const baseOffset = (matchedSeg as any)?.flagStartOffsetSec || 0;
          const desiredSec = baseOffset + offsetInSegSec;
          previewScrubTarget(matchedSeg, desiredSec);
          seekVideoInstantOrCoalesce(matchedSeg.id, desiredSec, forceImmediate);
        } else {
          const maxOffsetMs = Math.max(0, activeVideo.duration * 1000 - 150);
          const targetOffsetMs = Math.max(
            0,
            Math.min(maxOffsetMs, quantizedPct * activeVideo.duration * 1000),
          );
          const targetTime = activeVideo.startTime + targetOffsetMs;
          currentTimestampRef.current = targetTime;
          setLastManualScrubTime(targetTime);
          setCurrentTimestamp(targetTime);
          setGlobalFocusTime(targetTime);

          const baseOffset = (activeVideo as any)?.flagStartOffsetSec || 0;
          const desiredSec = baseOffset + targetOffsetMs / 1000;
          previewScrubTarget(activeVideo, desiredSec);
          seekVideoInstantOrCoalesce(activeVideo.id, desiredSec, forceImmediate);
        }
      } else if (barType === "continuous") {
        const quantizedPct = Math.round(pct * 4000) / 4000;
        const viewContigStart = continuousZoomStateRef.current ? continuousZoomStateRef.current.startContig : 0;
        const viewContigSpan = continuousZoomStateRef.current ? continuousZoomStateRef.current.spanContig : continuousMap.totalContig;
        const targetContigTime = Math.max(0, Math.min(continuousMap.totalContig, viewContigStart + Math.max(0, Math.min(1, quantizedPct)) * viewContigSpan));
        const block = findContigBlockBinarySearch(targetContigTime);

        if (block) {
          const offset = Math.max(0, targetContigTime - block.contigStart);
          const videoDurationMs = block.duration * 1000;
          let safeOffset = Math.max(0, Math.min(Math.max(0, videoDurationMs - 150), offset));
          const targetTime = block.startTime + safeOffset;
          setActiveVideoId(block.id);
          currentTimestampRef.current = targetTime;
          setLastManualScrubTime(targetTime);
          setCurrentTimestamp(targetTime);
          setGlobalFocusTime(targetTime);

          const baseOffset = (block as any)?.flagStartOffsetSec || 0;
          const desiredSec = baseOffset + safeOffset / 1000;
          previewScrubTarget(block as VideoFile, desiredSec);
          seekVideoInstantOrCoalesce(block.id, desiredSec, forceImmediate);
        }
      } else if (barType === "global") {
        const quantizedPct = Math.round(pct * 4000) / 4000;
        const targetTime = timeRangeStart + quantizedPct * durationMs;
        const snappedTime = getClosestValidTimestamp(targetTime);
        currentTimestampRef.current = snappedTime;
        setLastManualScrubTime(snappedTime);
        setCurrentTimestamp(snappedTime);
        setGlobalFocusTime(snappedTime);

        const snappedVid = getClosestVideoBinarySearch(snappedTime);
        if (snappedVid) {
          setActiveVideoId(snappedVid.id);
          const baseOffset = (snappedVid as any)?.flagStartOffsetSec || 0;
          const desiredSec = Math.max(0, baseOffset + (snappedTime - snappedVid.startTime) / 1000);
          previewScrubTarget(snappedVid, desiredSec);
          seekVideoInstantOrCoalesce(snappedVid.id, desiredSec, forceImmediate);
        }
      }
    },
    [
      activeVideo,
      sortedVideos,
      continuousMap.totalContig,
      findContigBlockBinarySearch,
      timeRangeStart,
      durationMs,
      setLastManualScrubTime,
      getClosestValidTimestamp,
      getClosestVideoBinarySearch,
      seekVideoInstantOrCoalesce,
      previewScrubTarget,
    ],
  );

  /** The file and time at a place on a scrub bar, without moving the playback there. */
  const resolveScrubSpot = (
    barType: "active" | "continuous" | "global",
    pct: number,
  ): { timestampMs: number; videoId: string } | null => {
    if (barType === "active") {
      if (!activeVideo) return null;
      const segments =
        (activeVideo as any).flagId === undefined
          ? [activeVideo]
          : sortedVideos.filter((v: any) => v.flagId === (activeVideo as any).flagId);
      let restMs = pct * segments.reduce((sum, v) => sum + v.duration * 1000, 0);
      for (const v of segments) {
        const lengthMs = v.duration * 1000;
        if (restMs <= lengthMs || v === segments[segments.length - 1]) {
          return { timestampMs: v.startTime + Math.min(restMs, lengthMs), videoId: v.id };
        }
        restMs -= lengthMs;
      }
      return null;
    }
    if (barType === "continuous") {
      const zoom = continuousZoomStateRef.current;
      const contigMs = (zoom?.startContig ?? 0) + pct * (zoom?.spanContig ?? continuousMap.totalContig);
      const block = findContigBlockBinarySearch(contigMs);
      if (!block) return null;
      const offsetMs = Math.max(0, Math.min(block.duration * 1000, contigMs - block.contigStart));
      return { timestampMs: block.startTime + offsetMs, videoId: block.id };
    }
    const timestampMs = getClosestValidTimestamp(timeRangeStart + pct * durationMs);
    const video = getClosestVideoBinarySearch(timestampMs);
    return video ? { timestampMs, videoId: video.id } : null;
  };

  const handleScrubPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    barType: "active" | "continuous" | "global",
    rowIndex: number = 0
  ) => {
    if (e.button === 2) {
      const bar = e.currentTarget.getBoundingClientRect();
      const barPct = Math.max(0, Math.min(1, (e.clientX - bar.left) / bar.width));
      rightClickSpotRef.current = resolveScrubSpot(
        barType,
        barType === "continuous" ? (rowIndex + barPct) / footageScrubRows : barPct,
      );
    }
    // Clear any pending jump seek verification and active gap hold immediately on scrub start
    clearGapHold();
    pendingVideoSeekRef.current = null;
    pendingJumpRef.current = null;
    if (seekVerificationTimerRef.current) {
      clearTimeout(seekVerificationTimerRef.current);
      seekVerificationTimerRef.current = null;
    }

    if (!corePlaybackSyncing) {
      setScrubHoldMessage(
        "Playback Position Syncing is disabled in Engine Options",
      );
      setTimeout(() => setScrubHoldMessage(null), 2500);
      return;
    }

    if (scrubState && scrubState.holdEngaged) {
      setScrubState(null);
      setScrubHoldMessage("Scrub Hold Disengaged");
      setTimeout(() => setScrubHoldMessage(null), 2000);
      return;
    }

    // Prevent default browser drag-and-drop, text selection, and Edge-specific contextual popup menus
    e.preventDefault();

    e.currentTarget.setPointerCapture(e.pointerId);

    const wasPlaying = isPlaying;
    const rect = e.currentTarget.getBoundingClientRect();
    const rawPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    
    // Adjust pct based on row index and total rows if continuous
    let pct = rawPct;
    if (barType === "continuous") {
       pct = (rowIndex + rawPct) / footageScrubRows;
    }

    let relevantDurationMs = 0;
    if (barType === "global") relevantDurationMs = durationMs;
    else if (barType === "continuous")
      relevantDurationMs = continuousZoomStateRef.current ? continuousZoomStateRef.current.spanContig : continuousMap.totalContig;
    else if (barType === "active") {
      const isFlag = (activeVideo as any)?.flagId !== undefined;
      if (isFlag) {
        const flagSegments = sortedVideos.filter((v: any) => v.flagId === (activeVideo as any).flagId);
        const flagDurSec = (activeVideo as any).flagDuration || flagSegments.reduce((acc, v) => acc + v.duration, 0) || activeVideo.duration;
        relevantDurationMs = flagDurSec * 1000;
      } else {
        relevantDurationMs = activeVideo?.duration
          ? activeVideo.duration * 1000
          : 0;
      }
    }

    const hours = relevantDurationMs / 3600000;
    const maxFac = Math.max(10, Math.pow(hours || 1, 1.25) * 10);

    setIsMouseMovingFullscreen(true);
    setScrubState({
      barType,
      rect,
      lastX: e.clientX,
      currentPct: pct,
      wasPlaying,
      slowScrubFactor: 1,
      maxSlowScrubFactor: maxFac,
      holdEngaged: false,
    });

    // Tag clicked video for immediate thumbnail rendering
    let clickedVid: VideoFile | null = hoverState?.video || null;
    if (!clickedVid) {
      if (barType === "active") clickedVid = activeVideo;
      else if (barType === "continuous") {
        const viewContigStart = continuousZoomStateRef.current ? continuousZoomStateRef.current.startContig : 0;
        const viewContigSpan = continuousZoomStateRef.current ? continuousZoomStateRef.current.spanContig : continuousMap.totalContig;
        const targetContigTime = Math.max(0, viewContigStart + pct * viewContigSpan);
        const block = findContigBlockBinarySearch(targetContigTime);
        if (block) clickedVid = block as VideoFile;
      } else if (barType === "global") {
        const targetTime = timeRangeStart + pct * durationMs;
        clickedVid = getClosestVideoBinarySearch(targetTime);
      }
    }
    if (clickedVid?.id) {
      ThumbnailPrioritization.tagPriorityId(clickedVid.id);
    }

    applyScrubTime(barType, pct, true);
  };

  const scrubStateRef = useRef(scrubState);
  useEffect(() => {
    scrubStateRef.current = scrubState;
  }, [scrubState]);

  // However the drag ends, the player opens the clip that was picked.
  useEffect(() => {
    if (scrubState === null) releasePlayerClip();
  }, [scrubState === null, releasePlayerClip]);

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const state = scrubStateRef.current;
      if (!state) return;

      let newHoldEngaged = state.holdEngaged;

      // drag down below scrub bar by 30px to engage hold
      if (
        !newHoldEngaged &&
        e.buttons !== 0 &&
        e.clientY > state.rect.bottom + 30
      ) {
        newHoldEngaged = true;
        setScrubHoldMessage("Scrub Hold Engaged");
      }

      let factor = 1;
      const interactionViewport = getInteractionViewport();
      if (interactionViewport) {
        const viewportRect = interactionViewport.getBoundingClientRect();

        if (
          e.clientX >= viewportRect.left &&
          e.clientX <= viewportRect.right &&
          e.clientY >= viewportRect.top &&
          e.clientY <= state.rect.top - 100
        ) {
          const minSlowY = state.rect.top - 100;
          const maxSlowY = viewportRect.top;
          const totalDist = minSlowY - maxSlowY;

          if (totalDist > 0) {
            const progress = Math.max(
              0,
              Math.min(1, (minSlowY - e.clientY) / totalDist),
            );

            let relevantDurationMs = 0;
            if (state.barType === "global") relevantDurationMs = durationMs;
            else if (state.barType === "continuous")
              relevantDurationMs = continuousMap.totalContig;
            else if (state.barType === "active")
              relevantDurationMs = activeVideo?.duration
                ? activeVideo.duration * 1000
                : 0;

            const hours = relevantDurationMs / 3600000;
            let maxFactor = slowScrub1h;
            if (hours <= 1) {
              maxFactor = slowScrub1h;
            } else if (hours <= 4) {
              const progressHours = (hours - 1) / 3;
              maxFactor =
                slowScrub1h + progressHours * (slowScrub4h - slowScrub1h);
            } else {
              const progressHours = Math.min(1, (hours - 4) / 8);
              maxFactor =
                slowScrub4h + progressHours * (slowScrub12h - slowScrub4h);
              if (hours > 12) {
                maxFactor += (hours - 12) * ((slowScrub12h - slowScrub4h) / 8);
              }
            }

            factor = Math.round(2 + progress * (maxFactor - 2));
          }
        }
      }

      const dx = e.clientX - state.lastX;
      let deltaPct = dx / state.rect.width / factor;
      if (state.barType === "continuous") {
        deltaPct = deltaPct / footageScrubRows;
      }
      const newPct = Math.max(0, Math.min(1, state.currentPct + deltaPct));

      if (
        dx !== 0 ||
        factor !== state.slowScrubFactor ||
        newHoldEngaged !== state.holdEngaged
      ) {
        const newState = {
          ...state,
          lastX: e.clientX,
          currentPct: newPct,
          slowScrubFactor: Math.round(factor * 10) / 10,
          holdEngaged: newHoldEngaged,
        };
        scrubStateRef.current = newState;
        setScrubState(newState);
        setIsMouseMovingFullscreen(true);
        applyScrubTime(state.barType, newPct);
      }
    };

    const handleUp = (e: PointerEvent) => {
      const state = scrubStateRef.current;
      if (!state) return;
      if (!state.holdEngaged) {
        // Immediately release manual scrub override so video playback owns progression
        setLastManualScrubTime(null);
        pendingManualSeekRef.current = false;
        scrubStateRef.current = null;
        setScrubState(null);
        if (state.wasPlaying) {
          setIsPlaying(true);
          const el = videoRef.current;
          if (el && el.readyState >= 2 && el.paused && !el.ended) {
            el.play().catch(() => {});
          }
        }
      }
    };

    if (scrubState !== null) {
      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
      return () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
      };
    }
  }, [scrubState !== null, applyScrubTime]);

  const handleScrubPointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
    barType: "active" | "continuous" | "global",
    rowIndex: number = 0
  ) => {
    if (barType === "continuous" && !scrubState && continuousMap.totalContig > 0) {
      const bar = e.currentTarget.getBoundingClientRect();
      const across = Math.max(0, Math.min(1, (e.clientX - bar.left) / bar.width));
      const zoom = continuousZoomStateRef.current;
      noteGaplessMouse(
        (zoom?.startContig ?? 0) + ((rowIndex + across) / footageScrubRows) * (zoom?.spanContig ?? continuousMap.totalContig),
      );
    }

    if (!hoverPreviewEn) {
      scheduleHoverState(null);
      return;
    }

    if (scrubState && scrubState.barType === barType) return; // handled by global event

    const rect = e.currentTarget.getBoundingClientRect();
    const rawPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    
    // Adjust pct based on row index and total rows if continuous
    let pct = rawPct;
    if (barType === "continuous") {
       pct = (rowIndex + rawPct) / footageScrubRows;
    }

    const updateHoverFocusThrottled = (t: number) => {
      const nowMs = performance.now();
      if (nowMs - lastHoverFocusUpdateRef.current >= 90) {
        lastHoverFocusUpdateRef.current = nowMs;
        setGlobalFocusTime(t);
      }
    };

    if (barType === "continuous") {
      const viewContigStart = continuousZoomStateRef.current ? continuousZoomStateRef.current.startContig : 0;
      const viewContigSpan = continuousZoomStateRef.current ? continuousZoomStateRef.current.spanContig : continuousMap.totalContig;
      const targetContigTime = Math.max(0, viewContigStart + pct * viewContigSpan);

      const block = findContigBlockBinarySearch(targetContigTime);
      if (block) {
        const offset = targetContigTime - block.contigStart;
        scheduleHoverState({
          clientX: e.clientX,
          clientY: e.clientY,
          time: block.startTime + offset,
          video: block as VideoFile,
        });
        updateHoverFocusThrottled(block.startTime + offset);
      } else {
        scheduleHoverState(null);
      }
    } else if (barType === "global") {
      const hoverTime = timeRangeStart + pct * durationMs;
      const hoverVideo = getClosestVideoBinarySearch(hoverTime);
      if (hoverVideo) {
        scheduleHoverState({
          clientX: e.clientX,
          clientY: e.clientY,
          time: hoverTime,
          video: hoverVideo,
        });
        updateHoverFocusThrottled(hoverTime);
      } else {
        scheduleHoverState(null);
      }
    } else if (barType === "active" && activeVideo) {
      const isFlag = (activeVideo as any)?.flagId !== undefined;
      if (isFlag) {
        const flagSegments = sortedVideos.filter((v: any) => v.flagId === (activeVideo as any).flagId);
        const flagDurSec = (activeVideo as any).flagDuration || flagSegments.reduce((acc, v) => acc + v.duration, 0) || activeVideo.duration;
        const targetFlagSec = Math.max(0, Math.min(flagDurSec, pct * flagDurSec));
        let accumSec = 0;
        let matchedSeg = flagSegments[0] || activeVideo;
        let offsetInSegSec = 0;
        for (const seg of flagSegments) {
          if (targetFlagSec <= accumSec + seg.duration) {
            matchedSeg = seg;
            offsetInSegSec = targetFlagSec - accumSec;
            break;
          }
          accumSec += seg.duration;
        }
        const hoverTime = matchedSeg.startTime + offsetInSegSec * 1000;
        scheduleHoverState({
          clientX: e.clientX,
          clientY: e.clientY,
          time: hoverTime,
          video: matchedSeg,
        });
        updateHoverFocusThrottled(hoverTime);
      } else {
        const hoverTime =
          activeVideo.startTime + pct * activeVideo.duration * 1000;
        scheduleHoverState({
          clientX: e.clientX,
          clientY: e.clientY,
          time: hoverTime,
          video: activeVideo,
        });
        updateHoverFocusThrottled(hoverTime);
      }
    }
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleVideoDragStart = (
    e: React.DragEvent,
    video?: VideoFile | null,
  ) => {
    if (!video) return;
    const url = getFileUrl(video.file);
    const fileUri = video.absolutePath
      ? `file:///${video.absolutePath.replace(/\\/g, "/")}`
      : url;

    e.dataTransfer.setData(
      "DownloadURL",
      `application/octet-stream:${video.name}:${fileUri}`,
    );
    e.dataTransfer.setData("text/uri-list", fileUri);
    e.dataTransfer.setData("text/plain", video.absolutePath || video.name);
    try {
      // @ts-ignore
      e.dataTransfer.items.add(video.file);
    } catch (err) {}
    e.dataTransfer.effectAllowed = "copy";
  };

  const currentTimestampRef = useRef(currentTimestamp);
  useEffect(() => {
    currentTimestampRef.current = currentTimestamp;
  }, [currentTimestamp]);

  const prevActiveVideoIdRef = useRef<string | null>(null);
  const prevActiveStartTimeRef = useRef<number | null>(null);
  const prevActiveOffsetMsRef = useRef<number>(0);

  const activeVideoIndexRef = useRef<1 | 2>(1);
  useEffect(() => {
    activeVideoIndexRef.current = activeVideoIndex;
  }, [activeVideoIndex]);

  const lastJumpTimeRef = useRef<number>(0);

  // Update refs on change to track our exact offset inside the active video
  useEffect(() => {
    if (activeVideo) {
      prevActiveVideoIdRef.current = activeVideo.id;
      prevActiveStartTimeRef.current = activeVideo.startTime;
      prevActiveOffsetMsRef.current = Math.max(
        0,
        currentTimestampRef.current - activeVideo.startTime,
      );
    } else {
      prevActiveVideoIdRef.current = null;
      prevActiveStartTimeRef.current = null;
      prevActiveOffsetMsRef.current = 0;
    }
  }, [activeVideo?.id, activeVideo?.startTime, currentTimestamp]);

  // Execute or resolve jump request
  const executeJump = useCallback((source: string = "direct") => {
    clearGapHold();
    const pending = pendingJumpRef.current;
    if (!pending) return false;

    // If videos are not loaded yet into the player, keep pending so it executes as soon as sortedVideos has items
    if (!sortedVideos || sortedVideos.length === 0) {
      reportDiagnostic("INFO", "JUMP", `[JUMP-QUEUED] Timeline not populated yet. Jump to ${new Date(pending.timestamp).toLocaleTimeString()} queued pending media load.`, {
        source,
        targetTime: pending.timestamp,
        videoId: pending.videoId,
      });
      return false;
    }

    let targetVideo: VideoFile | null = null;
    let targetTime = pending.timestamp;

    // 1. Direct O(1) match by videoId if present
    if (pending.videoId) {
      targetVideo = sortedVideosById.get(pending.videoId) || null;
      if (targetVideo) {
        // Determine the target offset in seconds within this specific video segment
        const isFlagSegment = (targetVideo as any).flagId !== undefined || (targetVideo as any).flagStartOffsetSec !== undefined;
        const baseOffset = (targetVideo as any).flagStartOffsetSec || 0;

        let offsetWithinSegment = 0;
        if (typeof pending.offsetSec === "number" && !isNaN(pending.offsetSec)) {
          if (isFlagSegment && baseOffset > 0 && pending.offsetSec >= baseOffset) {
            // Absolute file offset passed in; normalize to segment-relative offset
            offsetWithinSegment = Math.max(0, pending.offsetSec - baseOffset);
          } else {
            offsetWithinSegment = Math.max(0, pending.offsetSec);
          }
        } else {
          // If no explicit offsetSec, derive from difference between pending.timestamp and raw video's original startTime
          const rawVid = allVideosIndex.byId.get(targetVideo.id) || targetVideo;
          offsetWithinSegment = Math.max(0, (pending.timestamp - rawVid.startTime) / 1000);
        }

        const effDur = targetVideo.duration > 0 ? targetVideo.duration : 0;
        let clampedOffsetSec = offsetWithinSegment;
        if (effDur > 0) {
          if (offsetWithinSegment >= effDur) {
            // Fail-safe: Offset is past the end of this segment
            clampedOffsetSec = 0;
          } else {
            const maxAllowedOffset = Math.max(0, effDur - 0.05);
            clampedOffsetSec = Math.min(offsetWithinSegment, maxAllowedOffset);
          }
        }

        // Crucial: Set targetTime relative to targetVideo's actual position in sortedVideos!
        // This ensures duplicate/coincident recording times (e.g. front A & rear B) resolve to the exact unique timeline segment of that file!
        targetTime = targetVideo.startTime + Math.round(clampedOffsetSec * 1000);
      } else {
        // If the video exists in allVideos, sortedVideos has not synchronized to the target day yet.
        // Keep pendingJumpRef queued so it executes as soon as sortedVideos updates.
        const existsInAll = allVideosIndex.byId.has(pending.videoId);
        if (existsInAll) {
          reportDiagnostic("INFO", "JUMP", `[JUMP-QUEUED] Video "${pending.videoId}" exists in album but timeline is synchronizing. Jump will execute as soon as media window updates.`, {
            source,
            targetTime: pending.timestamp,
            videoId: pending.videoId,
          });
          return false;
        }
      }
    }

    // 1b. Exact filename match (disambiguated by closest timestamp) if videoId wasn't found directly
    if (!targetVideo && pending.videoName) {
      const targetNameLower = pending.videoName.toLowerCase();
      let bestMatch: VideoFile | null = null;
      let bestDiff = Infinity;
      for (let i = 0; i < sortedVideos.length; i++) {
        const v = sortedVideos[i];
        if ((v.name || "").toLowerCase() === targetNameLower) {
          const diff = Math.abs(v.startTime - pending.timestamp);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestMatch = v;
          }
        }
      }
      if (bestMatch) {
        targetVideo = bestMatch;
        const offsetWithinSegment =
          typeof pending.offsetSec === "number" && !isNaN(pending.offsetSec)
            ? Math.max(0, pending.offsetSec)
            : 0;
        const effDur = targetVideo.duration > 0 ? targetVideo.duration : 0;
        const clampedOffsetSec =
          effDur > 0 && offsetWithinSegment < effDur
            ? Math.min(offsetWithinSegment, Math.max(0, effDur - 0.05))
            : 0;
        targetTime = targetVideo.startTime + Math.round(clampedOffsetSec * 1000);
      } else if (allVideos && allVideos.length > sortedVideos.length) {
        const existsByNameInAll = allVideos.some(
          (v) => (v.name || "").toLowerCase() === targetNameLower
        );
        if (existsByNameInAll) {
          return false;
        }
      }
    }

    // 2. Interval match via binary search (if no direct videoId or videoName match)
    if (!targetVideo) {
      let low = 0;
      let high = sortedVideos.length - 1;
      let bsIter = 0;
      while (low <= high && bsIter++ < 100) {
        const mid = Math.floor((low + high) / 2);
        const v = sortedVideos[mid];
        const effDuration = getEffectiveDurationSec(v);
        const vEnd = v.startTime + Math.max(0.05, effDuration) * 1000;
        if (targetTime >= v.startTime && targetTime < vEnd) {
          targetVideo = v;
          break;
        } else if (targetTime < v.startTime) {
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }
    }

    // 3. Fail-safe nearest-neighbor fallback
    // "if it hasn't, you should jump to the nearest instead of silently failing or crashing the program"
    if (!targetVideo) {
      // If targetTime is outside sortedVideos range but allVideos contains media matching targetTime,
      // sortedVideos is likely still updating (e.g. timeRange transitioning across days). Keep queued!
      if (sortedVideos.length > 0 && allVideos && allVideos.length > sortedVideos.length) {
        const minSorted = sortedVideos[0].startTime;
        const maxSorted = sortedVideos[sortedVideos.length - 1].startTime + getEffectiveDurationSec(sortedVideos[sortedVideos.length - 1]) * 1000;
        if (targetTime < minSorted || targetTime > maxSorted) {
          const hasMatchInAll = allVideos.some((v) => {
            const end = v.startTime + getEffectiveDurationSec(v) * 1000;
            return targetTime >= v.startTime && targetTime <= end;
          });
          if (hasMatchInAll) {
            reportDiagnostic("INFO", "JUMP", `[JUMP-QUEUED] Target time is outside active day window, waiting for media range update.`, {
              source,
              targetTime,
            });
            return false;
          }
        }
      }

      let closest: VideoFile = sortedVideos[0];
      let minDiff = Infinity;
      for (let i = 0; i < sortedVideos.length; i++) {
        const v = sortedVideos[i];
        const vEnd = v.startTime + getEffectiveDurationSec(v) * 1000;
        const diff = Math.min(
          Math.abs(v.startTime - targetTime),
          Math.abs(vEnd - targetTime)
        );
        if (diff < minDiff) {
          minDiff = diff;
          closest = v;
        }
      }

      targetVideo = closest;
      targetTime = closest.startTime;

      reportDiagnostic("WARN", "JUMP", `[JUMP-NEAREST] Target time (${new Date(pending.timestamp).toLocaleTimeString()}) unavailable in current interval. Jumped to nearest media: "${closest.name}" at ${new Date(closest.startTime).toLocaleTimeString()}`, {
        source,
        requestedTimestamp: pending.timestamp,
        resolvedTimestamp: targetTime,
        videoName: closest.name,
        videoId: closest.id,
        differenceSeconds: Math.round(minDiff / 1000),
      });
    } else {
      reportDiagnostic("SUCCESS", "JUMP", `[JUMP-RESOLVED] Jumped to video "${targetVideo.name}" at ${new Date(targetTime).toLocaleTimeString()}`, {
        source,
        targetTime,
        videoId: targetVideo.id,
      });
    }

    if (targetVideo) {
      activeVideoRef.current = targetVideo;
      setActiveVideoId(targetVideo.id);
      currentTimestampRef.current = targetTime;
      setCurrentTimestamp(targetTime);
      setGlobalFocusTime(targetTime);
      setLastManualScrubTime(null);
      lastJumpTimeRef.current = performance.now();
      prevActiveVideoIdRef.current = targetVideo.id;
      prevActiveStartTimeRef.current = targetVideo.startTime;

      const isFlagSegment = (targetVideo as any).flagId !== undefined || (targetVideo as any).flagStartOffsetSec !== undefined;
      const baseOffset = (targetVideo as any).flagStartOffsetSec || 0;
      const offsetWithinSegment = Math.max(0, (targetTime - targetVideo.startTime) / 1000);
      let targetOffsetWithinSegment = offsetWithinSegment;

      if (typeof pending.offsetSec === "number" && !isNaN(pending.offsetSec)) {
        if (isFlagSegment && baseOffset > 0 && pending.offsetSec >= baseOffset) {
          targetOffsetWithinSegment = Math.max(0, pending.offsetSec - baseOffset);
        } else {
          targetOffsetWithinSegment = Math.max(0, pending.offsetSec);
        }
      }

      if (targetVideo.duration > 0) {
        targetOffsetWithinSegment = Math.min(targetOffsetWithinSegment, Math.max(0, targetVideo.duration - 0.05));
      }

      const fileSeekTime = baseOffset + targetOffsetWithinSegment;
      prevActiveOffsetMsRef.current = targetOffsetWithinSegment * 1000;
      
      const shouldAutoPlay = isActive && (pending.autoPlay !== undefined ? pending.autoPlay : !startPaused);
      markUiActivity(300);
      notifyActiveVideoInteraction(500);
      if (shouldAutoPlay) {
        notifyPlaybackTransition(650);
      }
      isPlayingRef.current = shouldAutoPlay;
      setIsPlaying(shouldAutoPlay);

      reportAdvancedDiagnostic("INFO", "SEEK", `[JUMP-EXECUTE] Source: "${source}". Target Time: ${new Date(targetTime).toLocaleTimeString()} (${targetTime}ms), Video: "${targetVideo.name}" (ID: ${targetVideo.id}), OffsetSec: ${targetOffsetWithinSegment.toFixed(2)}s, FileSeek: ${fileSeekTime.toFixed(2)}s, AutoPlay: ${shouldAutoPlay}.`);

      // Register pending hardware video seek request to guarantee seeking on single click even while video is still decoding metadata!
      pendingVideoSeekRef.current = {
        videoId: targetVideo.id,
        targetTime: fileSeekTime,
        reqId: pending.reqId,
        autoPlay: shouldAutoPlay,
        applied: false,
      };

      // Seek target video element immediately if already mounted and matching
      const el1 = videoRef1.current;
      const el2 = videoRef2.current;
      const activeEl =
        el1?.dataset.videoId === targetVideo.id
          ? el1
          : el2?.dataset.videoId === targetVideo.id
          ? el2
          : (videoRef.current?.dataset.videoId === targetVideo.id ? videoRef.current : null);

      if (activeEl && activeEl.dataset.videoId === targetVideo.id && activeEl.readyState >= 1) {
        const safeDesired = Math.max(0, fileSeekTime);
        if (Math.abs(activeEl.currentTime - safeDesired) > 0.03) {
          activeEl.currentTime = safeDesired;
        }
        pendingVideoSeekRef.current.applied = true;
        if (!activeEl.seeking && Math.abs(activeEl.currentTime - safeDesired) <= 0.08) {
          pendingVideoSeekRef.current = null;
        }
        if (shouldAutoPlay) {
          activeEl.play().catch(() => {});
        } else {
          activeEl.pause();
        }
      }

      // Schedule fail-safe retries to ensure seeking directly to action time after HTML video loads,
      // without interrupting or re-seeking an in-flight seek or already playing media!
      const verifyAndSeek = (attempt = 1) => {
        const currentTarget = pendingVideoSeekRef.current;
        if (!currentTarget || currentTarget.reqId !== pending.reqId) return;

        // Abort immediately if the user started scrubbing, dragging, or clicked elsewhere
        if (scrubStateRef.current !== null || (performance.now() - lastJumpTimeRef.current) > 2500) {
          pendingVideoSeekRef.current = null;
          return;
        }
        
        const currentActive = activeVideoIndexRef.current === 2 ? videoRef2.current : videoRef1.current;
        const checkEl = (currentActive?.dataset.videoId === targetVideo.id) 
          ? currentActive 
          : (videoRef1.current?.dataset.videoId === targetVideo.id ? videoRef1.current : (videoRef2.current?.dataset.videoId === targetVideo.id ? videoRef2.current : null));
          
        if (checkEl && checkEl.readyState >= 1) {
          // Wait quietly if hardware decoder is actively seeking (onSeeked will finalize!)
          if (checkEl.seeking) {
            if (attempt < 4 && pendingVideoSeekRef.current) {
              seekVerificationTimerRef.current = setTimeout(
                () => verifyAndSeek(attempt + 1),
                attempt === 1 ? 80 : attempt === 2 ? 180 : 350
              );
            }
            return;
          }

          // If seek was applied and currentTime is at or progressing past target, we are DONE!
          if (currentTarget.applied && checkEl.currentTime >= fileSeekTime - 0.15) {
            pendingVideoSeekRef.current = null;
            if (shouldAutoPlay && checkEl.paused) {
              checkEl.play().catch(() => {});
            }
            return;
          }

          const diff = Math.abs(checkEl.currentTime - fileSeekTime);
          if (diff <= 0.08) {
            currentTarget.applied = true;
            pendingVideoSeekRef.current = null;
            if (shouldAutoPlay && checkEl.paused) {
              checkEl.play().catch(() => {});
            }
            return;
          }

          // Only apply initial seek if it has NOT been applied yet (or was clamped/ignored by decoder before ready)
          if (!currentTarget.applied) {
            checkEl.currentTime = fileSeekTime;
            currentTarget.applied = true;
            if (shouldAutoPlay && checkEl.paused) {
              checkEl.play().catch(() => {});
            }
          }
        }
        if (attempt < 4 && pendingVideoSeekRef.current) {
          seekVerificationTimerRef.current = setTimeout(
            () => verifyAndSeek(attempt + 1),
            attempt === 1 ? 60 : attempt === 2 ? 150 : 300
          );
        } else {
          if (pendingVideoSeekRef.current?.reqId === pending.reqId) {
            pendingVideoSeekRef.current = null;
          }
        }
      };

      if (seekVerificationTimerRef.current) {
        clearTimeout(seekVerificationTimerRef.current);
      }
      seekVerificationTimerRef.current = setTimeout(() => verifyAndSeek(1), 40);

      setTimeout(() => {
        if (pendingVideoSeekRef.current?.reqId === pending.reqId) {
          pendingVideoSeekRef.current = null;
        }
      }, 2500);

      // Track whether this playback session was triggered by a search match
      searchPlaybackRef.current = pending.fromSearch
        ? { active: true, videoId: targetVideo.id }
        : null;

      // Initialize candidate for watch history tracking (> 2 seconds of playback)
      currentWatchCandidateRef.current = {
        video: targetVideo,
        timestamp: targetTime,
        fromSearch: pending.fromSearch ?? true,
      };
      watchPlaybackMsRef.current = 0;
      watchRecordedRef.current = false;

      pendingJumpRef.current = null;
      // Loading waits while a jump is pending. If this video was already the active one by then,
      // nothing else would start loading it and the player would stay blank.
      window.setTimeout(() => {
        const id = activeVideoRef.current?.id;
        if (id && !pendingJumpRef.current && currentVideoIdRef.current !== id) requestVideoLoad();
      }, 30);
      return true;
    }

    return false;
  }, [sortedVideos, sortedVideosById, allVideosIndex, startPaused, isActive, setLastManualScrubTime, allVideos]);

  // Handler for when playback of a video selected from search results finishes
  const handleSearchVideoEnded = useCallback((endedVideoId?: string) => {
    if (!searchPlaybackRef.current?.active) return false;
    const targetVideoId = endedVideoId || searchPlaybackRef.current.videoId;
    if (!targetVideoId) return false;

    const searchCfg = getSearchEngineConfig();
    if (!searchCfg.autoAdvanceNextSearchResult) {
      // Auto Advance is OFF: Pause at the end of the single selected search video
      setIsPlaying(false);
      const el = videoRef.current;
      if (el) el.pause();
      searchPlaybackRef.current = null;
      reportDiagnostic(
        "INFO",
        "SEARCH",
        `[SEARCH-PLAYBACK] Single search video playback finished for "${activeVideo?.name || targetVideoId}". Stopping playback (Auto-Advance Next Search Result is OFF).`
      );
      return true;
    } else {
      // Auto Advance is ON: find the next matching video in the search results
      const sourceList = allVideos && allVideos.length > 0 ? allVideos : videos;
      const defaultScope: SearchScope = { includeFolders: true, includeFiles: true };
      const matches = sourceList
        .filter((v) => !v.excluded && isVideoMatchingSearch(v, searchQuery || "", defaultScope, searchCfg).matches)
        .sort((a, b) => a.startTime - b.startTime);
      const curIdx = matches.findIndex((v) => v.id === targetVideoId);
      if (curIdx !== -1 && curIdx + 1 < matches.length) {
        const nextVid = matches[curIdx + 1];
        const matchResult = isVideoMatchingSearch(nextVid, searchQuery || "", defaultScope, searchCfg);
        const targetTime = matchResult.actionTime
          ? nextVid.startTime + matchResult.actionTime.jumpSeconds * 1000
          : nextVid.startTime;

        if (onChangeTimeRange && (targetTime < timeRangeStart || targetTime > timeRangeEnd)) {
          onChangeTimeRange(getStartOfDay(targetTime), getEndOfDay(targetTime));
        }

        pendingJumpRef.current = {
          timestamp: targetTime,
          videoId: nextVid.id,
          reqId: Date.now() + Math.random(),
          requestedAt: Date.now(),
          autoPlay: true,
          fromSearch: true,
        };
        searchPlaybackRef.current = {
          active: true,
          videoId: nextVid.id,
        };
        reportDiagnostic(
          "INFO",
          "SEARCH",
          `[AUTO-ADVANCE] Advancing to next search result (${curIdx + 2} of ${matches.length}): "${nextVid.name}"`
        );
        executeJump("auto-advance-search-result");
        return true;
      } else {
        // Reached the end of all search matches
        setIsPlaying(false);
        const el = videoRef.current;
        if (el) el.pause();
        searchPlaybackRef.current = null;
        reportDiagnostic(
          "INFO",
          "SEARCH",
          `[SEARCH-PLAYBACK] Reached end of search matches (${matches.length} matches). Halting playback.`
        );
        return true;
      }
    }
  }, [activeVideo, allVideos, videos, searchQuery, timeRangeStart, timeRangeEnd, onChangeTimeRange, executeJump]);

  // Extract jump parameters whenever jumpToTime changes
  const jumpTimestamp: number | null =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.timestamp
      : typeof jumpToTime === "number"
      ? jumpToTime
      : null;
  const jumpVideoId: string | undefined =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.videoId
      : undefined;
  const jumpVideoName: string | undefined =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.videoName
      : undefined;
  const jumpOffsetSec: number | undefined =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.offsetSec
      : undefined;
  const jumpReqId: number | string | null =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.reqId
      : typeof jumpToTime === "number"
      ? jumpToTime
      : null;
  const jumpAutoPlay: boolean | undefined =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.autoPlay
      : undefined;
  const jumpFromSearch: boolean | undefined =
    typeof jumpToTime === "object" && jumpToTime !== null
      ? jumpToTime.fromSearch
      : undefined;

  const lastHandledJumpReqIdRef = useRef<number | string | null>(null);

  useEffect(() => {
    if (jumpToTime === null) {
      lastHandledJumpReqIdRef.current = null;
      return;
    }
    if (jumpTimestamp !== null && !isNaN(jumpTimestamp) && jumpReqId !== null) {
      if (lastHandledJumpReqIdRef.current === jumpReqId) {
        // Already executed this jump request! Do NOT re-execute when dependencies update
        return;
      }
      lastHandledJumpReqIdRef.current = jumpReqId;

      if (jumpAutoPlay === false) {
        wasPlayingRef.current = false;
      }
      pendingJumpRef.current = {
        timestamp: jumpTimestamp,
        videoId: jumpVideoId,
        videoName: jumpVideoName,
        offsetSec: jumpOffsetSec,
        reqId: jumpReqId,
        requestedAt: Date.now(),
        autoPlay: jumpAutoPlay !== undefined
          ? jumpAutoPlay
          : (jumpFromSearch ? getSearchEngineConfig().autoPlayOnJump : true),
        fromSearch: jumpFromSearch !== undefined ? jumpFromSearch : true,
      };
      lastJumpTimeRef.current = performance.now();
      prevActiveVideoIdRef.current = null;
      prevActiveStartTimeRef.current = null;
      prevActiveOffsetMsRef.current = 0;
      executeJump("jumpToTime-prop");
    }
  }, [jumpReqId, jumpTimestamp, jumpVideoId, jumpVideoName, jumpOffsetSec, jumpAutoPlay, jumpFromSearch, executeJump, jumpToTime]);

  const lastTimeRangeRef = useRef({ start: timeRangeStart, end: timeRangeEnd });
  const lastVideosRef = useRef<VideoFile[]>(videos);

  useEffect(() => {
    lastTimeRangeRef.current = { start: timeRangeStart, end: timeRangeEnd };

    // If a jump was queued while timeline was empty/loading, execute it now!
    if (pendingJumpRef.current) {
      const handled = executeJump("sortedVideos-update");
      if (handled) {
        lastVideosRef.current = videos;
        return;
      }
    }

    const isRecentlyJumped = performance.now() - lastJumpTimeRef.current < 2500;

    if (sortedVideos.length > 0) {
      const currentVal = currentTimestampRef.current;

      // Stability preservation: ONLY re-align playhead if active video's startTime actually shifted
      // in background AND we did not just execute a direct jump across clips.
      if (
        !isRecentlyJumped &&
        lastVideosRef.current !== videos &&
        prevActiveVideoIdRef.current &&
        prevActiveStartTimeRef.current !== null &&
        !pendingJumpRef.current
      ) {
        const prevId = prevActiveVideoIdRef.current;
        const prevStart = prevActiveStartTimeRef.current;
        const prevInOld = lastVideosRef.current.find((v) => v.id === prevId);
        let found: VideoFile | null = null;
        for (let i = 0; i < sortedVideos.length; i++) {
          if (sortedVideos[i].id === prevId) {
            found = sortedVideos[i];
            break;
          }
        }
        if (
          prevInOld &&
          Math.abs(prevInOld.startTime - prevStart) <= 5 &&
          found &&
          Math.abs(found.startTime - prevStart) > 5
        ) {
          const delta = found.startTime - prevStart;
          const nextTimestamp = currentVal + delta;
          prevActiveStartTimeRef.current = found.startTime;
          currentTimestampRef.current = nextTimestamp;
          setCurrentTimestamp(nextTimestamp);
          lastVideosRef.current = videos;
          return;
        }
      }

      // Normal check: Ensure timestamp points to a valid part of the timeline
      let active = null;
      let low = 0;
      let high = sortedVideos.length - 1;
      let bsIter = 0;
      while (low <= high && bsIter++ < 100) {
        let mid = Math.floor((low + high) / 2);
        let v = sortedVideos[mid];
        const vEnd = v.startTime + getEffectiveDurationSec(v) * 1000;
        if (
          currentVal >= v.startTime &&
          currentVal < vEnd
        ) {
          active = v;
          break;
        } else if (currentVal < v.startTime) {
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }

      if (!active && !isPlayingRef.current && !isRecentlyJumped && !pendingJumpRef.current && scrubStateRef.current === null) {
        // Only clamp if currentVal is strictly before or after all media
        const firstVideoStart = sortedVideos[0].startTime;
        const lastVideo = sortedVideos[sortedVideos.length - 1];
        const lastVideoEnd =
          lastVideo.startTime +
          getEffectiveDurationSec(lastVideo) * 1000;
        if (currentVal < firstVideoStart) {
          currentTimestampRef.current = firstVideoStart;
          setCurrentTimestamp(firstVideoStart);
        } else if (currentVal > lastVideoEnd) {
          currentTimestampRef.current = lastVideoEnd;
          setCurrentTimestamp(lastVideoEnd);
        }
      }
    } else {
      const currentVal = currentTimestampRef.current;
      if (timeRangeEnd > 0 && (currentVal < timeRangeStart || currentVal > timeRangeEnd)) {
        currentTimestampRef.current = timeRangeStart;
        setCurrentTimestamp(timeRangeStart);
      }
    }
    lastVideosRef.current = videos;
  }, [timeRangeStart, timeRangeEnd, videos, sortedVideos, executeJump]);

  useEffect(() => {
    setGlobalFocusTime(currentTimestamp);
  }, [currentTimestamp]);

  const handlePlayPauseToggle = useCallback(() => {
    kinetiFieldEngine.resumeIfNeeded();
    if (!isPlaying) {
      const curSorted = sortedVideosRef.current;
      if (curSorted.length > 0) {
        const lastVid = curSorted[curSorted.length - 1];
        const lastEndMs = lastVid.startTime + getEffectiveDurationSec(lastVid) * 1000;
        const effectiveEndMs = timeRangeEnd > 0 ? Math.min(lastEndMs, timeRangeEnd) : lastEndMs;
        const nearEnd = currentTimestampRef.current >= effectiveEndMs - 250;
        if (nearEnd) {
          const firstVid =
            timeRangeStart > 0
              ? curSorted.find((v) => v.startTime + getEffectiveDurationSec(v) * 1000 > timeRangeStart) || curSorted[0]
              : curSorted[0];
          const restartTs = timeRangeStart > 0 ? Math.max(firstVid.startTime, timeRangeStart) : firstVid.startTime;
          const restartOffset = Math.max(0, (restartTs - firstVid.startTime) / 1000);
          clearGapHold();
          activeVideoRef.current = firstVid;
          setActiveVideoId(firstVid.id);
          currentTimestampRef.current = restartTs;
          setCurrentTimestamp(restartTs);
          setGlobalFocusTime(restartTs);
          setLastManualScrubTime(null);
          pendingJumpRef.current = {
            timestamp: restartTs,
            videoId: firstVid.id,
            offsetSec: restartOffset,
            reqId: Date.now() + Math.random(),
            requestedAt: Date.now(),
            autoPlay: true,
            fromSearch: false,
          };
          lastJumpTimeRef.current = performance.now();
          executeJump("play-from-end-restart");
          return;
        }
      }
      isPlayingRef.current = true;
      setIsPlaying(true);
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      if (activeEl && activeEl.paused && activeEl.readyState >= 1) {
        activeEl.play().catch(() => {});
      }
      return;
    }

    isPlayingRef.current = false;
    setIsPlaying(false);
    const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
    if (activeEl && !activeEl.paused) {
      activeEl.pause();
    }
  }, [isPlaying, getEffectiveDurationSec, timeRangeStart, timeRangeEnd, clearGapHold, executeJump, setLastManualScrubTime]);

  // While a card from the map is shown over this player, its own clip waits, so that only one
  // video is decoded.
  const playerId = cfgStorage.isMapPlayer ? "map" : "main";
  const isMirrorOver = Boolean(useGroupMirror()) && playerId === "main" && !isPlayerLocked;
  const isPreviewOver = useIsPreviewOver(playerId) || isMirrorOver;
  const playPauseToggleRef = useRef(handlePlayPauseToggle);
  playPauseToggleRef.current = handlePlayPauseToggle;
  useEffect(() => {
    if (!isPreviewOver || !isPlayingRef.current) return;
    playPauseToggleRef.current();
    return () => {
      if (!isPlayingRef.current) playPauseToggleRef.current();
    };
  }, [isPreviewOver]);

  useEffect(() => {
    if (!groupTitle) return;
    setGroupPlaying(playerId, isActive && isPlaying);
    return () => setGroupPlaying(playerId, false);
  }, [groupTitle, playerId, isActive, isPlaying]);
  useEffect(() => {
    if (!groupTitle || !mirrorToMain || !isActive) return;
    setGroupMirror({
      title: groupTitle,
      getSource: () => {
        const video = activeVideoRef.current;
        if (video && isPhoto(video.file as unknown as File)) return photoImgRef.current;
        return activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      },
      togglePlay: () => {
        if (!refuseWhileLocked(playerId)) playPauseToggleRef.current();
      },
    });
    return () => setGroupMirror(null);
  }, [groupTitle, mirrorToMain, isActive]);

  // The saved position moves along during playback, so the marker keeps the one from the start.
  const leftOffRef = useRef({ videoId: "", seconds: 0 });
  const leftOffAt = useMemo(() => {
    if (!activeVideo) return 0;
    const saved = getSavedPosition(activeVideo);
    const last = leftOffRef.current;
    // Starting over clears the saved position, but the marker still leads back to it.
    if (saved > 0 || last.videoId !== activeVideo.id) {
      leftOffRef.current = { videoId: activeVideo.id, seconds: saved };
    }
    return leftOffRef.current.seconds;
  }, [activeVideo?.id, jumpToTime]);
  // The marker goes away once it was used, or after ten seconds of watching.
  const [isLeftOffDone, setIsLeftOffDone] = useState(false);
  useEffect(() => setIsLeftOffDone(false), [activeVideo?.id, jumpToTime]);
  useEffect(() => {
    if (!isPlaying || isLeftOffDone || !(leftOffAt > 0) || !activeVideo) return;
    const { startTime } = activeVideo;
    let watchedSec = 0;
    let atMarkerSec = 0;
    const timer = setInterval(() => {
      watchedSec += 1;
      const seconds = (currentTimestampRef.current - startTime) / 1000;
      atMarkerSec = Math.abs(seconds - leftOffAt) < 5 ? atMarkerSec + 1 : 0;
      if (watchedSec >= 10 || atMarkerSec >= 3) setIsLeftOffDone(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [isPlaying, isLeftOffDone, leftOffAt, activeVideo?.id, jumpToTime]);
  const renderSavedPosition = () => {
    if (!activeVideo || isFlagActive || isLeftOffDone) return null;
    if (Math.abs((currentTimestamp - activeVideo.startTime) / 1000 - leftOffAt) < 5) return null;
    return (
      <SavedPositionMarker
        seconds={leftOffAt}
        duration={activeVideo.duration || 0}
        onEnter={() => scheduleHoverState(null)}
        onResume={() => {
          setIsLeftOffDone(true);
          const el = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
          if (el && el.readyState >= 1) el.currentTime = leftOffAt;
          const timestamp = activeVideo.startTime + leftOffAt * 1000;
          currentTimestampRef.current = timestamp;
          setCurrentTimestamp(timestamp);
          setGlobalFocusTime(timestamp);
          if (!isPlayingRef.current) handlePlayPauseToggle();
        }}
      />
    );
  };

  // Remember where each video is left, for the next time it is opened by hand.
  useEffect(() => {
    const recorder = createResumeRecorder();
    const sample = () => {
      const video = activeVideoRef.current;
      const el = videoRef.current;
      if (!video || !el || el.dataset.videoId !== video.id) return;
      if (pendingJumpRef.current || el.seeking || el.readyState < 1) return;
      recorder.record(video, el.currentTime, Number.isFinite(el.duration) ? el.duration : video.duration || 0);
    };
    const timer = setInterval(sample, 1000);
    const unregister = registerResumeSampler(sample);
    return () => {
      sample();
      clearInterval(timer);
      unregister();
    };
  }, []);

  const prevForceContinuousPlayRef = useRef(forceContinuousPlay);
  useEffect(() => {
    const wasFalse = !prevForceContinuousPlayRef.current;
    prevForceContinuousPlayRef.current = forceContinuousPlay;
    // If the user switched Loop ON from Flag Manager while a flag had finished playing at the end,
    // immediately restart playback from the beginning of the flag/playlist.
    if (
      wasFalse &&
      forceContinuousPlay &&
      activeFlagPlayback &&
      !isPlayingRef.current &&
      !pendingJumpRef.current &&
      !pendingVideoSeekRef.current
    ) {
      const curSorted = sortedVideosRef.current;
      if (curSorted.length > 0) {
        const lastVid = curSorted[curSorted.length - 1];
        const lastEndMs = lastVid.startTime + getEffectiveDurationSec(lastVid) * 1000;
        const effectiveEndMs = timeRangeEnd > 0 ? Math.min(lastEndMs, timeRangeEnd) : lastEndMs;
        if (currentTimestampRef.current >= effectiveEndMs - 250) {
          handlePlayPauseToggle();
        }
      }
    }
  }, [forceContinuousPlay, activeFlagPlayback, timeRangeEnd, getEffectiveDurationSec, handlePlayPauseToggle]);

  const handleTogglePlayLoop = useCallback(() => {
    if (!setForceContinuousPlay) return;
    const nextVal = !forceContinuousPlay;
    setForceContinuousPlay(nextVal);
    if (nextVal) {
      if (!isPlayingRef.current) {
        handlePlayPauseToggle();
      } else {
        const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
        if (activeEl && activeEl.paused) {
          activeEl.play().catch(() => {});
        }
      }
    }
  }, [setForceContinuousPlay, forceContinuousPlay, handlePlayPauseToggle]);

  const handleToggleRepeatActiveVideo = useCallback(
    (explicitVideo?: VideoFile | null) => {
      const target = explicitVideo || activeVideoRef.current;
      if (!target) return;

      if (explicitVideo && explicitVideo.id !== activeVideoRef.current?.id) {
        setIsRepeatingActiveVideo(true);
        clearGapHold();
        activeVideoRef.current = explicitVideo;
        setActiveVideoId(explicitVideo.id);
        currentTimestampRef.current = explicitVideo.startTime;
        setCurrentTimestamp(explicitVideo.startTime);
        setGlobalFocusTime(explicitVideo.startTime);
        setLastManualScrubTime(null);
        pendingJumpRef.current = {
          timestamp: explicitVideo.startTime,
          videoId: explicitVideo.id,
          offsetSec: 0,
          reqId: Date.now() + Math.random(),
          requestedAt: Date.now(),
          autoPlay: true,
          fromSearch: false,
        };
        lastJumpTimeRef.current = performance.now();
        executeJump("repeat-explicit-video");
        return;
      }

      const nextRepeat = !isRepeatingActiveVideoRef.current;
      setIsRepeatingActiveVideo(nextRepeat);
      if (nextRepeat) {
        clearGapHold();
        const effDur = getEffectiveDurationSec(target);
        const clipEndMs = target.startTime + effDur * 1000;
        const atClipEnd = currentTimestampRef.current >= clipEndMs - 150;
        if (atClipEnd) {
          currentTimestampRef.current = target.startTime;
          setCurrentTimestamp(target.startTime);
          setGlobalFocusTime(target.startTime);
          setLastManualScrubTime(null);
          pendingJumpRef.current = {
            timestamp: target.startTime,
            videoId: target.id,
            offsetSec: 0,
            reqId: Date.now() + Math.random(),
            requestedAt: Date.now(),
            autoPlay: true,
            fromSearch: false,
          };
          lastJumpTimeRef.current = performance.now();
          executeJump("repeat-active-start");
        } else {
          setIsPlaying(true);
          const el = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
          if (el && el.dataset.videoId === target.id && el.paused) {
            el.play().catch(() => {});
          }
        }
      }
    },
    [clearGapHold, executeJump, getEffectiveDurationSec, setLastManualScrubTime],
  );

  const handleCancelRepeatActiveVideo = useCallback(() => {
    setIsRepeatingActiveVideo(false);
  }, []);

  const handleSliderChange = (val: number) => {
    const isSec = val > 300;
    if (isSec) {
      const ms = Math.floor((val - 300) / 10 + 1) * 1000;
      setScrubSpeedMode("time");
      setScrubSpeedMs(ms);
      setSpeedInputText(formatSpeedMs(ms, "time", 1));
    } else {
      const frames = Math.max(1, Math.floor(val / 10 + 1));
      setScrubSpeedMode("frame");
      setScrubFrameCount(frames);
      const ms = frames * frameDurationMs;
      setScrubSpeedMs(ms);
      setSpeedInputText(`${frames}f`);
    }
  };

  useEffect(() => {
    const el = speedSliderWrapperRef.current;
    if (!el) return;

    const handleSpeedWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerPlayerActivityRef.current();
      setIsWheelScrolling(true);
      if (wheelScrollAnimTimeoutRef.current)
        clearTimeout(wheelScrollAnimTimeoutRef.current);
      wheelScrollAnimTimeoutRef.current = setTimeout(() => {
        setIsWheelScrolling(false);
      }, 250);
      const dir = Math.sign(e.deltaY);

      if (dir > 0) {
        // Scroll DOWN: Increase per-click setting
        if (scrubSpeedMode === "frame") {
          const nextFrames = scrubFrameCount + 1;
          if (nextFrames * frameDurationMs >= 1000) {
            setScrubSpeedMode("time");
            setScrubSpeedMs(1000);
            setSpeedInputText("1s");
          } else {
            setScrubFrameCount(nextFrames);
            setScrubSpeedMs(nextFrames * frameDurationMs);
            setSpeedInputText(`${nextFrames}f`);
          }
        } else {
          setScrubSpeedMs((p) => {
            if (p < 10000) return p + 1000;
            if (p < 60000) return Math.min(60000, p + 5000);
            return 60000;
          });
        }
      } else if (dir < 0) {
        // Scroll UP: Decrease per-click setting
        if (scrubSpeedMode === "time") {
          setScrubSpeedMs((p) => {
            if (p <= 1000) {
              setScrubSpeedMode("frame");
              const maxF = Math.max(1, Math.floor(1000 / frameDurationMs) - 1);
              setScrubFrameCount(maxF);
              setSpeedInputText(`${maxF}f`);
              return maxF * frameDurationMs;
            } else if (p <= 10000) {
              return Math.max(1000, p - 1000);
            } else {
              return Math.max(10000, p - 5000);
            }
          });
        } else {
          const nextFrames = Math.max(1, scrubFrameCount - 1);
          setScrubFrameCount(nextFrames);
          setScrubSpeedMs(nextFrames * frameDurationMs);
          setSpeedInputText(`${nextFrames}f`);
        }
      }
    };

    el.addEventListener("wheel", handleSpeedWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleSpeedWheel);
    };
  }, [scrubSpeedMode, scrubFrameCount, frameDurationMs]);

  const getCurrentContigPct = () => {
    if (continuousMap.totalContig === 0) return 0;
    if (activeVideo) {
      const block = continuousMap.blockById.get(activeVideo.id);
      if (block) {
        let timeInside = currentTimestamp - block.startTime;
        timeInside = Math.max(0, Math.min(timeInside, block.duration * 1000));
        const cTime = block.contigStart + timeInside;
        return (cTime / continuousMap.totalContig) * 100;
      }
    }
    return 0;
  };

  interface QueuedWheelSeek {
    videoId: string;
    targetSec: number;
    dir: 1 | -1;
  }
  const wheelSeekQueueRef = useRef<QueuedWheelSeek[]>([]);
  const wheelSeekRafRef = useRef<number | null>(null);

  const clearWheelSeekQueue = useCallback(() => {
    wheelSeekQueueRef.current = [];
    if (wheelSeekRafRef.current !== null) {
      cancelAnimationFrame(wheelSeekRafRef.current);
      wheelSeekRafRef.current = null;
    }
  }, []);

  const scheduleWheelSeekFlush = useCallback(() => {
    if (wheelSeekRafRef.current !== null) return;
    let attempts = 0;
    const tick = () => {
      wheelSeekRafRef.current = null;
      if (wheelSeekQueueRef.current.length === 0) return;
      const el = videoRef.current;
      if (!el) return;
      const activeVidId = el.dataset.videoId || "";
      const matching = wheelSeekQueueRef.current.filter(
        (item) => !item.videoId || !activeVidId || item.videoId === activeVidId,
      );
      if (matching.length === 0) {
        wheelSeekQueueRef.current = [];
        return;
      }
      const newest = matching[matching.length - 1];
      if (el.readyState >= 1 && !el.seeking && activeVidId === newest.videoId) {
        wheelSeekQueueRef.current = [];
        if (Math.abs(el.currentTime - newest.targetSec) > 0.001) {
          el.currentTime = newest.targetSec;
        }
        return;
      }
      if (attempts++ < 60) {
        wheelSeekRafRef.current = requestAnimationFrame(tick);
      }
    };
    wheelSeekRafRef.current = requestAnimationFrame(tick);
  }, []);

  const performFastVideoSeek = useCallback(
    (targetSec: number, targetVideoId?: string, dir: 1 | -1 = 1) => {
      clearGapHold();
      notifyActiveVideoInteraction(600);
      const el = videoRef.current;
      if (!el) {
        if (targetVideoId) {
          wheelSeekQueueRef.current = [{ videoId: targetVideoId, targetSec, dir }];
          scheduleWheelSeekFlush();
        }
        return;
      }
      const vidId = targetVideoId || el.dataset.videoId || "";
      if (el.dataset.videoId && vidId && el.dataset.videoId !== vidId) {
        wheelSeekQueueRef.current = [{ videoId: vidId, targetSec, dir }];
        scheduleWheelSeekFlush();
        return;
      }

      if (el.readyState >= 1 && !el.seeking) {
        wheelSeekQueueRef.current = [];
        el.currentTime = targetSec;
        return;
      }

      // Coalesce immediately to the single newest wheel target even when readyState === 0 or el.seeking === true
      wheelSeekQueueRef.current = [{ videoId: vidId, targetSec, dir }];
      scheduleWheelSeekFlush();
    },
    [clearGapHold, scheduleWheelSeekFlush],
  );

  const stepFrame = useCallback((dir: 1 | -1, customFrames?: number) => {
    if (!activeVideo) return;
    clearGapHold();
    notifyActiveVideoInteraction(600);
    if (isPlaying) {
      setIsPlaying(false);
    }
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }

    const currentFps = activeVideo.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFpsRef.current || 30);
    const frameMs = 1000 / currentFps;
    const framesToStep = typeof customFrames === "number" && customFrames > 0
      ? customFrames
      : (scrubSpeedMode === "frame" ? scrubFrameCount : 1);

    // Use currentTimestampRef.current to prevent stale state closures during rapid steps or wheel clicks
    const baseTimestamp = currentTimestampRef.current;
    const currentVideoOffsetSec = Math.max(0, (baseTimestamp - activeVideo.startTime) / 1000);
    const currentFrameIndex = Math.floor(currentVideoOffsetSec * currentFps + 0.02);
    const targetFrameIndex = currentFrameIndex + dir * framesToStep;

    const maxSec = Math.max(0, activeVideo.duration - 0.005);
    // Seek to midpoint of the frame (+0.45 frame duration) so browser decoder solidly renders the visual frame
    const targetOffsetSec = Math.min(maxSec, Math.max(0, (targetFrameIndex + 0.45) / currentFps));
    // Preserve exact sub-millisecond floating-point timestamp so frame boundaries (e.g. 4/30s = 133.33ms, 19/30s = 633.33ms) never truncate
    const maxOffsetMs = Math.max(0, activeVideo.duration * 1000 - Math.min(10, frameMs * 0.25));
    const targetTime = activeVideo.startTime + Math.min(
      maxOffsetMs,
      Math.max(0, (targetFrameIndex / currentFps) * 1000)
    );

    // If within current active video bounds:
    if (targetFrameIndex >= 0 && (targetFrameIndex / currentFps) < activeVideo.duration) {
      const baseOffset = (activeVideo as any)?.flagStartOffsetSec || 0;
      performFastVideoSeek(baseOffset + targetOffsetSec, activeVideo.id, dir);
      currentTimestampRef.current = targetTime;
      setLastManualScrubTime(targetTime);
      setCurrentTimestamp(targetTime);
      setGlobalFocusTime(targetTime);

      const block = continuousMap.blockById.get(activeVideo.id);
      if (block && continuousZoomStateRef.current) {
        const timeInside = Math.max(0, Math.min(targetTime - block.startTime, block.duration * 1000));
        const newContig = block.contigStart + timeInside;
        const { startContig, endContig, spanContig } = continuousZoomStateRef.current;
        const margin = spanContig * 0.05;
        if (newContig < startContig + margin || newContig > endContig - margin) {
          const newStart = newContig - spanContig / 2;
          const newEnd = newContig + spanContig / 2;
          const updated = { startContig: newStart, endContig: newEnd, spanContig, centerContig: newContig };
          setContinuousZoomState(updated);
          continuousZoomStateRef.current = updated;
        }
      }
    } else {
      // Cross boundary step using continuous map
      const currentContig = getCurrentContigTimeMs();
      const targetContig = Math.max(0, Math.min(continuousMap.totalContig, currentContig + frameMs * dir * framesToStep));
      const block = findContigBlockBinarySearch(targetContig);
      if (block) {
        const offset = targetContig - block.contigStart;
        const safeOffset = Math.max(0, Math.min(block.duration * 1000 - Math.min(150, frameMs), offset));
        const newTime = block.startTime + safeOffset;
        const baseOffset = (block as any)?.flagStartOffsetSec || 0;
        const targetBlockFps = (block as any)?.fps && (block as any).fps > 0 ? (block as any).fps : currentFps;
        const targetSeekSec = baseOffset + safeOffset / 1000 + 0.45 / targetBlockFps;
        wheelSeekQueueRef.current = [{ videoId: block.id, targetSec: targetSeekSec, dir }];
        scheduleWheelSeekFlush();
        setActiveVideoId(block.id);
        currentTimestampRef.current = newTime;
        setLastManualScrubTime(newTime);
        setCurrentTimestamp(newTime);
        setGlobalFocusTime(newTime);

        if (continuousZoomStateRef.current) {
          const { startContig, endContig, spanContig } = continuousZoomStateRef.current;
          const margin = spanContig * 0.05;
          if (targetContig < startContig + margin || targetContig > endContig - margin) {
            const newStart = targetContig - spanContig / 2;
            const newEnd = targetContig + spanContig / 2;
            const updated = { startContig: newStart, endContig: newEnd, spanContig, centerContig: targetContig };
            setContinuousZoomState(updated);
            continuousZoomStateRef.current = updated;
          }
        }
      }
    }
  }, [activeVideo, isPlaying, continuousMap, findContigBlockBinarySearch, getCurrentContigTimeMs, setLastManualScrubTime, scrubSpeedMode, scrubFrameCount, performFastVideoSeek, clearGapHold, scheduleWheelSeekFlush]);

  const handleSkip = useCallback((dir: 1 | -1) => {
    if (!activeVideo) return;
    const timelineList = sortedVideos.length > 0 ? sortedVideos : videos;
    const currentIndex = findExactSortedIndex(timelineList, activeVideo);
    if (currentIndex === -1) return;

    clearGapHold();
    notifyActiveVideoInteraction(600);
    const keepPlaying = isPlayingRef.current;

    let targetVideo = activeVideo;
    let targetTime = activeVideo.startTime;
    let targetOffsetSec = 0;

    if (dir === 1) {
      const nextDistinct = findNextPlayableInSorted(timelineList, activeVideo);
      if (nextDistinct) {
        targetVideo = nextDistinct;
        targetTime = nextDistinct.startTime;
        targetOffsetSec = 0;
      } else {
        const lastV = timelineList[currentIndex];
        const effDurSec = Math.max(0, getEffectiveDurationSec(lastV) || lastV.duration || 0);
        targetVideo = lastV;
        targetOffsetSec = Math.max(0, effDurSec - 0.05);
        targetTime = lastV.startTime + targetOffsetSec * 1000;
      }
    } else {
      // Read the freshest playback offset inside the active clip (live video element > ref > state)
      const activeEl = videoRef.current;
      const baseOffset = (activeVideo as any)?.flagStartOffsetSec || 0;
      let currentOffsetMs = Math.max(0, currentTimestampRef.current - activeVideo.startTime);
      if (
        !isPhoto(activeVideo.file as unknown as File) &&
        activeEl &&
        activeEl.dataset.videoId === activeVideo.id &&
        Number.isFinite(activeEl.currentTime)
      ) {
        currentOffsetMs = Math.max(0, (activeEl.currentTime - baseOffset) * 1000);
      }

      if (currentOffsetMs > 5000) {
        // More than 5s into current video: jump back to 0s (beginning of current video)
        targetVideo = activeVideo;
        targetOffsetSec = 0;
        targetTime = activeVideo.startTime;
      } else if (currentIndex > 0) {
        // Within 5s of beginning: jump back to ~10s from the end of the previous distinct video
        const curIsFlag = (activeVideo as any)?.flagId !== undefined || (activeVideo as any)?.flagStartOffsetSec !== undefined;
        let prevVideo = timelineList[currentIndex - 1];
        for (let i = currentIndex - 1; i >= 0; i--) {
          const cand = timelineList[i];
          if (isVideoUnplayable(cand.id)) continue;
          const candIsFlag = (cand as any)?.flagId !== undefined || (cand as any)?.flagStartOffsetSec !== undefined;
          if (cand.id !== activeVideo.id || (curIsFlag && candIsFlag && cand !== activeVideo)) {
            prevVideo = cand;
            break;
          }
        }
        const prevDurSec = Math.max(0, getEffectiveDurationSec(prevVideo) || prevVideo.duration || 0);
        targetVideo = prevVideo;
        targetOffsetSec = Math.max(0, prevDurSec - 10);
        targetTime = Math.max(prevVideo.startTime, prevVideo.startTime + targetOffsetSec * 1000);
      } else {
        // Already on the very first video: jump to its start
        targetVideo = timelineList[0];
        targetOffsetSec = 0;
        targetTime = timelineList[0].startTime;
      }
    }

    const isSameVideo = targetVideo.id === activeVideo.id;
    currentTimestampRef.current = targetTime;
    setLastManualScrubTime(targetTime);
    setCurrentTimestamp(targetTime);
    setGlobalFocusTime(targetTime);

    // Reset watch history candidate when skipping to a new position/video
    currentWatchCandidateRef.current = {
      video: targetVideo,
      timestamp: targetTime,
      fromSearch: false,
    };
    watchPlaybackMsRef.current = 0;
    watchRecordedRef.current = false;

    if (isSameVideo && !isPhoto(targetVideo.file as unknown as File)) {
      const baseOffset = (targetVideo as any)?.flagStartOffsetSec || 0;
      const activeEl = videoRef.current;
      if (activeEl && activeEl.dataset.videoId === targetVideo.id && activeEl.readyState >= 1) {
        performFastVideoSeek(baseOffset + targetOffsetSec, targetVideo.id, dir);
        if (keepPlaying && activeEl.paused) {
          activeEl.play().catch(() => {});
        }
      } else {
        pendingJumpRef.current = {
          timestamp: targetTime,
          videoId: targetVideo.id,
          videoName: targetVideo.name,
          offsetSec: targetOffsetSec,
          reqId: Date.now() + Math.random(),
          requestedAt: Date.now(),
          autoPlay: keepPlaying,
          fromSearch: false,
        };
        lastJumpTimeRef.current = performance.now();
        executeJumpRef.current(dir === -1 ? "skip-back-start" : "skip-forward-same");
      }
    } else {
      setActiveVideoId(targetVideo.id);
      pendingJumpRef.current = {
        timestamp: targetTime,
        videoId: targetVideo.id,
        videoName: targetVideo.name,
        offsetSec: targetOffsetSec,
        reqId: Date.now() + Math.random(),
        requestedAt: Date.now(),
        autoPlay: keepPlaying,
        fromSearch: false,
      };
      lastJumpTimeRef.current = performance.now();
      executeJumpRef.current(dir === -1 ? "skip-back-prev" : "skip-forward-next");
    }

    if (continuousZoomStateRef.current) {
      const block = continuousMap.blockById.get(targetVideo.id);
      if (block) {
        const offset = Math.max(0, Math.min(targetTime - block.startTime, block.duration * 1000));
        const newContig = block.contigStart + offset;
        const { spanContig } = continuousZoomStateRef.current;
        const newStart = newContig - spanContig / 2;
        const newEnd = newContig + spanContig / 2;
        const updated = { startContig: newStart, endContig: newEnd, spanContig, centerContig: newContig };
        setContinuousZoomState(updated);
        continuousZoomStateRef.current = updated;
      }
    }
  }, [activeVideo, sortedVideos, videos, clearGapHold, setLastManualScrubTime, performFastVideoSeek, continuousMap]);

  const handleVideoMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    hasActivelyPannedRef.current = false;

    // Always update the pivot point so we know where to zoom into
    const viewport = getInteractionViewport();
    if (viewport) {
      const rect = viewport.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const pivotScale = videoZoom > 0.01 ? videoZoom : 1;
      const ratio = getInteractionPanRatio();
      zoomPivotRef.current = {
        vx: ((e.clientX - centerX) / ratio - videoPan.x) / pivotScale,
        vy: ((e.clientY - centerY) / ratio - videoPan.y) / pivotScale,
      };
    }

    if (hasAnyZoomModification) {
      e.preventDefault();
      setIsPanningVideo(true);
      videoPanRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startPanX: videoPan.x,
        startPanY: videoPan.y,
      };
    }
  };

  const wheelDeltaAccumulatorRef = useRef<number>(0);
  const lastWheelEventTimeRef = useRef<number>(0);

  const handleWheelScrub = useCallback(
    (e: React.WheelEvent | WheelEvent) => {
      if (e.cancelable && typeof e.preventDefault === "function") {
        e.preventDefault();
      }
      clearGapHold();
      notifyActiveVideoInteraction(600);
      triggerPlayerActivityRef.current();
      isWheelScrubbingActiveRef.current = true;
      setIsWheelScrolling(true);
      if (wheelScrollAnimTimeoutRef.current)
        clearTimeout(wheelScrollAnimTimeoutRef.current);
      wheelScrollAnimTimeoutRef.current = setTimeout(() => {
        setIsWheelScrolling(false);
      }, 250);

      if (wheelScrubTimeoutRef.current)
        clearTimeout(wheelScrubTimeoutRef.current);
      wheelScrubTimeoutRef.current = setTimeout(() => {
        isWheelScrubbingActiveRef.current = false;
      }, wheelScrubDelay);

      if (wheelActionOverride === "zoom") {
        const dir = Math.sign(e.deltaY);
        if (dir !== 0) {
          const nextZoomRaw = videoZoom + dir * 0.45;
          const nextZoom = Math.max(1, Math.min(10, nextZoomRaw));
          setWheelZoomOverlay({ dir: dir, zoomLevel: nextZoom, visible: true });
          if (wheelZoomOverlayTimeoutRef.current) {
            clearTimeout(wheelZoomOverlayTimeoutRef.current);
          }
          wheelZoomOverlayTimeoutRef.current = setTimeout(() => {
            setWheelZoomOverlay((prev) => ({ ...prev, visible: false }));
          }, 500);
          handleZoomChange(nextZoomRaw); // scroll down = zoom in
        }
        return;
      }

      // Priority 1 wheel normalization: guarantee discrete wheel ticks never stall regardless of recent pointer movement
      const now = performance.now();
      const timeSinceLast = now - lastWheelEventTimeRef.current;
      lastWheelEventTimeRef.current = now;

      let stepCount = 0;
      let dir: 1 | -1 = 1;

      if (e.deltaMode === 1 || e.deltaMode === 2) {
        if (e.deltaY === 0) return;
        dir = (e.deltaY > 0 ? 1 : -1) as 1 | -1;
        stepCount = 1;
        wheelDeltaAccumulatorRef.current = 0;
      } else {
        const delta = e.deltaY;
        const absDelta = Math.abs(delta);
        if (absDelta === 0) return;

        if (
          timeSinceLast > 150 ||
          (wheelDeltaAccumulatorRef.current !== 0 &&
            Math.sign(delta) !== Math.sign(wheelDeltaAccumulatorRef.current))
        ) {
          wheelDeltaAccumulatorRef.current = 0;
        }

        if (absDelta >= 40 && absDelta <= 180) {
          dir = (delta > 0 ? 1 : -1) as 1 | -1;
          stepCount = 1;
          wheelDeltaAccumulatorRef.current = 0;
        } else if (absDelta > 180) {
          dir = (delta > 0 ? 1 : -1) as 1 | -1;
          stepCount = Math.max(1, Math.round(absDelta / 100));
          wheelDeltaAccumulatorRef.current = 0;
        } else if (absDelta >= 4 && timeSinceLast > 30) {
          // Discrete fine mouse notch (even low-line Windows precision wheels): execute immediately
          dir = (delta > 0 ? 1 : -1) as 1 | -1;
          stepCount = 1;
          wheelDeltaAccumulatorRef.current = 0;
        } else {
          wheelDeltaAccumulatorRef.current += delta;
          const WHEEL_STREAM_STEP_PX = 30;
          if (Math.abs(wheelDeltaAccumulatorRef.current) < WHEEL_STREAM_STEP_PX) {
            return;
          }
          const steps = Math.trunc(wheelDeltaAccumulatorRef.current / WHEEL_STREAM_STEP_PX);
          wheelDeltaAccumulatorRef.current -= steps * WHEEL_STREAM_STEP_PX;
          dir = (steps > 0 ? 1 : -1) as 1 | -1;
          stepCount = Math.abs(steps);
        }
      }

      if (continuousMap.totalContig > 0) {
        notifyActiveVideoInteraction(600);
        const currentFps = activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFpsRef.current || 30);
        const currentFrameMs = 1000 / currentFps;
        const isFrameScrub = scrubSpeedMode === "frame" || scrubSpeedMs <= currentFrameMs * 1.5;

        // Overlay update
        const overlayStepMs = isFrameScrub
          ? (scrubFrameCount * currentFrameMs * stepCount * dir)
          : (scrubSpeedMs * stepCount * dir);

        if (now - wheelScrubAccumulatorRef.current.lastEventTime > 500) {
          wheelScrubAccumulatorRef.current.ms = 0;
        }
        wheelScrubAccumulatorRef.current.ms += overlayStepMs;
        wheelScrubAccumulatorRef.current.lastEventTime = now;

        setWheelScrubOverlay({ accumulatedMs: wheelScrubAccumulatorRef.current.ms, visible: true });

        if (wheelScrubOverlayTimeoutRef.current) {
          clearTimeout(wheelScrubOverlayTimeoutRef.current);
        }
        wheelScrubOverlayTimeoutRef.current = setTimeout(() => {
          setWheelScrubOverlay((prev) => ({ ...prev, visible: false }));
        }, 500);

        if (isFrameScrub) {
          // Precise frame stepping: exactly scrubFrameCount * stepCount frames
          const framesToJump = scrubFrameCount * stepCount;
          stepFrame(dir, framesToJump);
          return;
        }

        // Time scrubbing
        const currentContig = getCurrentContigTimeMs();
        let targetContig = currentContig + scrubSpeedMs * dir * stepCount;

        if (targetContig < 0) {
          targetContig = 0;
        }
        if (targetContig > continuousMap.totalContig) {
          targetContig = continuousMap.totalContig;
        }

        const block = findContigBlockBinarySearch(targetContig);
        if (block) {
          const offset = targetContig - block.contigStart;
          const videoDurationMs = block.duration * 1000;
          const safeOffset = Math.max(0, Math.min(videoDurationMs - 150, offset));
          const targetTime = block.startTime + safeOffset;

          if (isPlaying) {
            setIsPlaying(false);
          }
          setActiveVideoId(block.id);

          // Lightning-fast immediate seek on active video element
          if (block.id === activeVideo?.id && videoRef.current) {
            const baseOffset = (block as any)?.flagStartOffsetSec || 0;
            performFastVideoSeek(baseOffset + safeOffset / 1000, block.id, dir);
          }

          currentTimestampRef.current = targetTime;
          setCurrentTimestamp(targetTime);
          setLastManualScrubTime(targetTime);
          setGlobalFocusTime(targetTime);

          if (continuousZoomStateRef.current) {
            const { startContig, endContig, spanContig } = continuousZoomStateRef.current;
            const margin = spanContig * 0.05;
            if (targetContig < startContig + margin || targetContig > endContig - margin) {
              const newStart = targetContig - spanContig / 2;
              const newEnd = targetContig + spanContig / 2;
              const updated = { startContig: newStart, endContig: newEnd, spanContig, centerContig: targetContig };
              setContinuousZoomState(updated);
              continuousZoomStateRef.current = updated;
            }
          }
        } else {
          if (targetContig <= 0) {
            if (continuousMap.blocks.length > 0) {
              const firstBlock = continuousMap.blocks[0];
              currentTimestampRef.current = firstBlock.startTime;
              setCurrentTimestamp(firstBlock.startTime);
              setLastManualScrubTime(firstBlock.startTime);
              setGlobalFocusTime(firstBlock.startTime);
            }
          } else if (targetContig >= continuousMap.totalContig) {
            if (continuousMap.blocks.length > 0) {
              const lastBlock = continuousMap.blocks[continuousMap.blocks.length - 1];
              const lastSafe = lastBlock.startTime + Math.max(0, lastBlock.duration * 1000 - 150);
              currentTimestampRef.current = lastSafe;
              setCurrentTimestamp(lastSafe);
              setLastManualScrubTime(lastSafe);
              setGlobalFocusTime(lastSafe);
            }
          }
        }
      }
    },
    [
      wheelActionOverride,
      scrubSpeedMs,
      scrubSpeedMode,
      scrubFrameCount,
      activeVideo,
      stepFrame,
      continuousMap,
      findContigBlockBinarySearch,
      getCurrentContigTimeMs,
      setLastManualScrubTime,
      videoZoom,
      handleZoomChange,
      wheelScrubDelay,
      performFastVideoSeek,
      isPlaying,
    ]
  );

  const handleWheelScrubRef = useRef(handleWheelScrub);
  handleWheelScrubRef.current = handleWheelScrub;

  // Non-passive mouse wheel listener attached directly to the video viewport
  // Restores wheel frame stepping and wheel zoom while preserving scrolling inside HUD overlays & menus
  useEffect(() => {
    const viewportEl = videoViewportRef.current;
    if (!viewportEl) return;

    const onViewportWheel = (e: WheelEvent) => {
      if (!isActive || isPlayerLocked) return;
      if (!videosRef.current || videosRef.current.length === 0) return;

      const target = e.target as HTMLElement | null;
      if (target) {
        if (
          target.closest(
            "input, select, textarea, button, [data-interactive], [data-picture-mode-ui], [data-picture-mode-trigger], [data-liquidflow-menu], [data-liquidflow-progress], [data-album-dir-browser], [data-advanced-zoom-modal], [data-wheel-passthrough], [data-cc-interactive], .no-drag-captions, [data-stopwatch-interactive], [data-growth-interactive], [data-fps-hud], .fps-telemetry-hud, .no-drag-stopwatch, .stopwatch-hud, .group\\/stopwatch, .no-drag-clock, .group\\/clock, .no-drag-age-clock, .group\\/ageclock, .growth-hud, .group\\/growth"
          )
        ) {
          return;
        }
        // Let scrollable menu panels inside viewport scroll naturally
        let node: HTMLElement | null = target;
        while (node && node !== viewportEl && node !== popupViewportEl) {
          if (node.scrollHeight > node.clientHeight + 2) {
            const overflowY = window.getComputedStyle(node).overflowY;
            if (overflowY === "auto" || overflowY === "scroll") {
              return;
            }
          }
          node = node.parentElement;
        }
      }

      handleWheelScrubRef.current(e);
    };

    const viewports = popupViewportEl ? [viewportEl, popupViewportEl] : [viewportEl];
    viewports.forEach((el) => el.addEventListener("wheel", onViewportWheel, { passive: false }));
    return () => {
      viewports.forEach((el) => el.removeEventListener("wheel", onViewportWheel));
    };
  }, [isActive, isPlayerLocked, popupViewportEl]);

  // Report live player & UI state continuously for "Last State" restoration
  const onPlayerStateSnapshotChangeRef = useRef(onPlayerStateSnapshotChange);
  onPlayerStateSnapshotChangeRef.current = onPlayerStateSnapshotChange;
  const lastSnapshotEmitAtRef = useRef<number>(0);

  const buildPlayerSnapshot = useCallback(() => {
    const curVid = activeVideoRef.current;
    const baseOffset = ((curVid as any)?.flagStartOffsetSec as number | undefined) || 0;
    const offsetSec = curVid
      ? Math.max(0, baseOffset + (currentTimestampRef.current - curVid.startTime) / 1000)
      : 0;
    return {
      currentTimestamp: currentTimestampRef.current,
      activeVideoId: curVid?.id || null,
      activeVideoName: curVid?.name || null,
      offsetSec,
      isPlaying: isPlayingRef.current,
      playerUi: {
        scrubBarMode: scrubBarModeState,
        compactScrubSource,
        wheelActionOverride,
        advancedZoom,
        zoomSlider,
        continuousZoomState,
        zoomPlaybackMode,
        isFullViewport: mainFullViewport,
      } as PlayerUiStateSnapshot,
    };
  }, [
    scrubBarModeState,
    compactScrubSource,
    wheelActionOverride,
    advancedZoom,
    zoomSlider,
    continuousZoomState,
    zoomPlaybackMode,
    mainFullViewport,
  ]);

  const buildPlayerSnapshotRef = useRef(buildPlayerSnapshot);
  buildPlayerSnapshotRef.current = buildPlayerSnapshot;
  const lastSnapshotVideoIdRef = useRef<string | null>(activeVideo?.id || null);
  const lastSnapshotPlayingRef = useRef<boolean>(isPlaying);

  useEffect(() => {
    if (!onPlayerStateSnapshotChangeRef.current) return;
    const now = performance.now();
    const curVidId = activeVideo?.id || null;
    const videoChanged = curVidId !== lastSnapshotVideoIdRef.current;
    const playingChanged = isPlaying !== lastSnapshotPlayingRef.current;
    lastSnapshotVideoIdRef.current = curVidId;
    lastSnapshotPlayingRef.current = isPlaying;
    const minInterval = isPlaying ? 800 : 120;
    if (videoChanged || playingChanged || !isPlaying || now - lastSnapshotEmitAtRef.current >= minInterval) {
      lastSnapshotEmitAtRef.current = now;
      onPlayerStateSnapshotChangeRef.current(buildPlayerSnapshot());
    }
  }, [currentTimestamp, isPlaying, activeVideo?.id, buildPlayerSnapshot]);

  useEffect(() => {
    if (!onPlayerStateSnapshotChangeRef.current) return;
    lastSnapshotEmitAtRef.current = performance.now();
    onPlayerStateSnapshotChangeRef.current(buildPlayerSnapshot());
  }, [
    scrubBarModeState,
    compactScrubSource,
    wheelActionOverride,
    advancedZoom,
    zoomSlider,
    continuousZoomState,
    zoomPlaybackMode,
    mainFullViewport,
    buildPlayerSnapshot,
  ]);

  useEffect(() => {
    return () => {
      if (onPlayerStateSnapshotChangeRef.current) {
        onPlayerStateSnapshotChangeRef.current(buildPlayerSnapshotRef.current());
      }
    };
  }, []);

  const exitCompleteFullscreen = useCallback(async (keepWindowFullscreen = false) => {
    if (isPlayerLockedRef.current) {
      return;
    }
    suppressNextActivityRevealUntilRef.current = 0;
    suppressMoveOriginRef.current = null;
    fullscreenBlockedRef.current = false;
    const saved = preFullscreenStateRef.current;
    preFullscreenStateRef.current = null;
    const nativeFs = await isFullscreenActive();
    if (nativeFs && !keepWindowFullscreen) {
      await exitFullscreenNative();
    }
    setIsFullscreen(false);
    setIsFullWindow(false);
    if (saved) {
      setIsFullViewport(saved.fullViewport);
    } else {
      setIsFullViewport(false);
    }
  }, []);

  useEffect(() => {
    const onLeave = (e: Event) =>
      void exitCompleteFullscreen(Boolean((e as CustomEvent).detail?.keepWindowFullscreen));
    window.addEventListener(LEAVE_FULLSCREEN_EVENT, onLeave);
    return () => window.removeEventListener(LEAVE_FULLSCREEN_EVENT, onLeave);
  }, [exitCompleteFullscreen]);

  // Width of the top-right button row in each window, so the top-left buttons wrap before it.
  const [rightRowWidths, setRightRowWidths] = useState<Record<SurfaceId, number>>({
    main: 0,
    popup: 0,
  });
  const rightRowRefs = useMemo(() => {
    const make = (id: SurfaceId) => (el: HTMLDivElement | null) => {
      if (!el) return;
      const sync = () => {
        const w = el.offsetWidth;
        setRightRowWidths((prev) => (prev[id] === w ? prev : { ...prev, [id]: w }));
      };
      sync();
      const ro = new ResizeObserver(sync);
      ro.observe(el);
      return () => ro.disconnect();
    };
    return { main: make("main"), popup: make("popup") };
  }, []);

  // ===== Undocked player window =====
  const [popupFullscreen, setPopupFullscreen] = useState(false);
  useReportFullscreen(undockedPopup?.win, popupFullscreen);
  const [popupMaximized, setPopupMaximized] = useState(false);
  const [popupFullViewport, setPopupFullViewport] = useState(true);
  const popupViewportBeforeFsRef = useRef(true);
  const [popupViewportSize, setPopupViewportSize] = useState({ w: 1280, h: 720 });
  const [isPopupAwake, setIsPopupAwake] = useState(true);
  const isPopupAwakeRef = useRef(true);
  isPopupAwakeRef.current = isPopupAwake;
  const popupSleepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popupFullscreenRef = useRef(false);
  popupFullscreenRef.current = popupFullscreen;
  const popupMouseTrackerRef = useRef(new FullscreenMouseBufferTracker());
  const popupPointerRef = useRef<{ x: number; y: number } | null>(null);
  const [popupBounds, setPopupBounds] = useState<SurfaceBounds>(EMPTY_SURFACE_BOUNDS);
  const popupBoundsSetters = useMemo(() => {
    const make = (key: keyof SurfaceBounds) => (b: OverlayBounds | null) =>
      setPopupBounds((prev) =>
        prev[key] === b || JSON.stringify(prev[key]) === JSON.stringify(b)
          ? prev
          : { ...prev, [key]: b },
      );
    return {
      clock: make("clock"),
      ageClock: make("ageClock"),
      stopwatch: make("stopwatch"),
      growthChart: make("growthChart"),
      fpsHud: make("fpsHud"),
      caption: make("caption"),
      resourceMonitor: make("resourceMonitor"),
    };
  }, []);

  const setPopupFullscreenMode = useCallback(async (next: boolean) => {
    const popup = undockedPopupRef.current;
    if (!popup) return;
    const ok = await setPanelWindowFullscreen(popup, next);
    if (!ok) return;
    if (next) {
      setPopupFullViewport((prev) => {
        if (!popupFullscreenRef.current) popupViewportBeforeFsRef.current = prev;
        return true;
      });
    } else {
      setPopupFullViewport(popupViewportBeforeFsRef.current);
    }
    setPopupFullscreen(next);
    popup.win.focus();
  }, []);

  const wakePopupControls = useCallback(() => {
    setIsPopupAwake(true);
    if (popupSleepTimerRef.current) clearTimeout(popupSleepTimerRef.current);
    const delay = popupFullscreenRef.current
      ? Math.max(150, fsMouseSettingsRef.current.hideDurationMs)
      : 2500;
    popupSleepTimerRef.current = setTimeout(() => {
      if (gaplessMouseRef.current.isInside) {
        wakePopupControls();
        return;
      }
      popupMouseTrackerRef.current.reset();
      setIsPopupAwake(false);
    }, delay);
  }, []);

  const handlePopupMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const prev = popupPointerRef.current;
      if (prev && prev.x === e.clientX && prev.y === e.clientY) return;
      popupPointerRef.current = { x: e.clientX, y: e.clientY };
      if (
        popupFullscreenRef.current &&
        popupMouseTrackerRef.current.onPointerMove(
          e.clientX,
          e.clientY,
          isPopupAwakeRef.current,
          fsMouseSettingsRef.current,
        ) === "ignore"
      ) {
        return;
      }
      wakePopupControls();
    },
    [wakePopupControls],
  );

  const claimInteraction = useCallback((id: SurfaceId, force: boolean) => {
    if (interactionSurfaceRef.current === id) return;
    // Merely moving the mouse must not pull an open menu or a running drag into another window.
    if (!force && (hasActivePlayerMenuRef.current || scrubStateRef.current !== null)) return;
    interactionSurfaceRef.current = id;
    setInteractionSurface(id);
  }, []);

  useEffect(() => {
    if (!undockedPopup) {
      interactionSurfaceRef.current = "main";
      setInteractionSurface("main");
      setPopupBounds(EMPTY_SURFACE_BOUNDS);
      setPopupFullscreen(false);
      setPopupMaximized(false);
      return;
    }
    setPopupFullViewport(true);
    wakePopupControls();
    // The main window becomes the remote control, so it must not stay full screen itself.
    if (mainFullscreen || mainFullWindow) void exitCompleteFullscreen();
    const { win } = undockedPopup;
    let cancelled = false;
    const syncWindowState = async () => {
      const fs = await isPanelWindowFullscreen(undockedPopup);
      if (!cancelled && !fs && isTauriDesktop()) {
        setPopupMaximized(
          win.outerWidth >= win.screen.availWidth && win.outerHeight >= win.screen.availHeight,
        );
      }
      if (cancelled || fs === popupFullscreenRef.current) return;
      if (!fs) setPopupFullViewport(popupViewportBeforeFsRef.current);
      setPopupFullscreen(fs);
    };
    // The window can also leave full screen on its own (Esc, Windows shortcuts).
    const poll = setInterval(() => void syncWindowState(), 1000);
    return () => {
      cancelled = true;
      clearInterval(poll);
      if (popupSleepTimerRef.current) clearTimeout(popupSleepTimerRef.current);
    };
  }, [undockedPopup, wakePopupControls]);

  useEffect(() => {
    if (!popupViewportEl) return;
    const sync = () => {
      const w = popupViewportEl.clientWidth;
      const h = popupViewportEl.clientHeight;
      if (w > 0 && h > 0) {
        setPopupViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(popupViewportEl);
    return () => ro.disconnect();
  }, [popupViewportEl]);

  // Clock, age clock, charts and minimap keep their own copy of position and style. When one is
  // changed in one window, remount it in the other so both always match.
  const [hudEpochs, setHudEpochs] = useState<Record<SurfaceId, number>>({ main: 0, popup: 0 });
  useEffect(() => {
    if (!isUndocked) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onConfig = (e: Event) => {
      if (!HUD_CONFIG_KEY_PATTERN.test((e as CustomEvent).detail?.key || "")) return;
      const other: SurfaceId = interactionSurfaceRef.current === "popup" ? "main" : "popup";
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setHudEpochs((prev) => ({ ...prev, [other]: prev[other] + 1 }));
      }, 300);
    };
    window.addEventListener(MAIN_PLAYER_CONFIG_UPDATED_EVENT, onConfig);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener(MAIN_PLAYER_CONFIG_UPDATED_EVENT, onConfig);
    };
  }, [isUndocked]);

  const toggleFullscreen = useCallback(async () => {
    if (undockedPopupRef.current) {
      // From either window, full screen means the undocked player.
      if (!isPlayerLockedRef.current) await setPopupFullscreenMode(!popupFullscreenRef.current);
      return;
    }
    const nativeFs = await isFullscreenActive();
    const isCurrentlyAnyFullscreen =
      nativeFs || isFullWindow || (fullscreenBlockedRef.current && isFullViewport);

    if (isPlayerLockedRef.current && isCurrentlyAnyFullscreen) {
      return;
    }

    if (!isCurrentlyAnyFullscreen) {
      if (!preFullscreenStateRef.current?.active) {
        preFullscreenStateRef.current = {
          fullViewport: isFullViewport,
          active: true,
        };
      }
      suppressNextActivityRevealUntilRef.current = performance.now() + 650;
      suppressMoveOriginRef.current = lastGlobalPointerPosRef.current;
      if (mouseMoveTimeoutRef.current) {
        clearTimeout(mouseMoveTimeoutRef.current);
        mouseMoveTimeoutRef.current = null;
      }
      setIsMouseMovingFullscreen(false);
      setIsFullWindow(true);
      setIsFullViewport(true);

      const canNativeOrDom = isTauriEnvironment() || isDomFullscreenSupported();
      if (canNativeOrDom) {
        const entered = await enterFullscreenNative();
        fullscreenBlockedRef.current = !entered;
        setIsFullscreen(entered);
      } else {
        fullscreenBlockedRef.current = true;
      }
    } else {
      await exitCompleteFullscreen();
    }
  }, [isFullWindow, isFullViewport, exitCompleteFullscreen, setPopupFullscreenMode]);

  useEffect(() => {
    if (!isActive) return;

    const isAllowedPinPadKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.key === "Meta" || e.code.includes("Meta") || e.code.includes("OS")) return false;
      if (e.ctrlKey || e.altKey) return false;
      if (e.key >= "0" && e.key <= "9") return true;
      if (/^(Digit|Numpad)[0-9]$/.test(e.code)) return true;
      if (
        e.key === "Backspace" ||
        e.code === "Backspace" ||
        e.key === "Enter" ||
        e.code === "Enter" ||
        e.code === "NumpadEnter"
      ) {
        return true;
      }
      return false;
    };

    // Keys typed in the undocked window belong to its player only. Keys typed in the main window
    // belong to it only while the remote control is on screen.
    const isKeyForAnotherPlayer = (e: KeyboardEvent) => {
      const from = eventWindow(e);
      return from !== window
        ? from !== undockedPopupRef.current?.win
        : !isVisibleInMainWindow;
    };

    const handleLockedSecondaryKeyEvent = (e: KeyboardEvent) => {
      if (isKeyForAnotherPlayer(e)) return;
      if (!isPlayerLockedRef.current) return;
      if (e.metaKey || e.key === "Meta" || e.code.includes("Meta") || e.code.includes("OS")) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }
      if (showUnlockPinModalRef.current && isAllowedPinPadKey(e)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isKeyForAnotherPlayer(e)) return;
      if (isPlayerLockedRef.current) {
        if (e.metaKey || e.key === "Meta" || e.code.includes("Meta") || e.code.includes("OS")) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          return;
        }

        if (showUnlockPinModalRef.current) {
          // While unlock PIN keypad is open, allow ONLY digits / Backspace / Enter to reach LockPinModal.
          // Everything else (including Escape, U, F11, Space, Tab, Meta, shortcuts) is strictly suppressed.
          if (isAllowedPinPadKey(e)) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          return;
        }

        // Player locked & keypad hidden: ONLY plain 'U' opens unlock; every other key is suppressed.
        if (
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          (e.key === "u" || e.key === "U" || e.code === "KeyU")
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (!e.repeat) {
            triggerUnlockRequestRef.current();
          }
        } else {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
        }
        return;
      }

      const target = e.target as HTMLElement;
      const tagName = target?.tagName?.toLowerCase();
      const isTextInput =
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable ||
        Boolean(target?.closest?.('input, textarea, [contenteditable="true"]'));
      if (isTextInput) {
        return; // Ignore all hotkeys while typing into any text box in the entire app!
      }

      if (e.key === "F11" && undockedPopupRef.current && eventWindow(e) === undockedPopupRef.current.win) {
        e.preventDefault();
        void setPopupFullscreenMode(!popupFullscreenRef.current);
        return;
      }

      if (e.key === "Escape") {
        if (isAdvancedZoomOpen) {
          setIsAdvancedZoomOpen(false);
          return;
        }
        if (isAdvancedStudioOpen) {
          setIsAdvancedStudioOpen(false);
          return;
        }
        if (isPicturePopoverOpen) {
          setIsPicturePopoverOpen(false);
          return;
        }
        if (isUndocked) {
          if (popupFullscreenRef.current) void setPopupFullscreenMode(false);
          return;
        }
        if (preFullscreenStateRef.current?.active) {
          void exitCompleteFullscreen();
          return;
        }
        if (isFullWindow) {
          setIsFullWindow(false);
          return;
        }
        if (isFullViewport) {
          setIsFullViewport(false);
          return;
        }
      }

      if (e.code === "Space" || e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        handlePlayPauseToggle();
      } else if (e.key === "," || e.key === "<") {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === "." || e.key === ">") {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key === "ArrowLeft") {
        if (e.shiftKey) {
          e.preventDefault();
          handleSkip(-1);
        } else if (!isPlaying) {
          e.preventDefault();
          stepFrame(-1);
        }
      } else if (e.key === "ArrowRight") {
        if (e.shiftKey) {
          e.preventDefault();
          handleSkip(1);
        } else if (!isPlaying) {
          e.preventDefault();
          stepFrame(1);
        }
      }
      if (e.code === "Enter" && e.altKey) {
        e.preventDefault();
        toggleFullscreen();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleLockedSecondaryKeyEvent, true);
    window.addEventListener("keypress", handleLockedSecondaryKeyEvent, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleLockedSecondaryKeyEvent, true);
      window.removeEventListener("keypress", handleLockedSecondaryKeyEvent, true);
    };
  }, [isActive, forceContinuousPlay, toggleFullscreen, exitCompleteFullscreen, isFullWindow, isFullViewport, isAdvancedZoomOpen, isAdvancedStudioOpen, isPicturePopoverOpen, isPlaying, handlePlayPauseToggle, stepFrame, handleSkip, isPlayerLocked, isUndocked, isVisibleInMainWindow, setPopupFullscreenMode]);

  const hasActivePlayerMenu =
    isPicturePopoverOpen ||
    isAdvancedStudioOpen ||
    isAdvancedZoomOpen ||
    isNewFlagModalOpen ||
    showCustomRangeModal ||
    contextMenu !== null ||
    showCastDashboard ||
    showWindowsCastModal ||
    showLockSetupModal ||
    regenModalVideo !== null ||
    isClockMenuOpen ||
    isLocationMenuOpen ||
    isAgeClockMenuOpen ||
    isStopwatchMenuOpen ||
    isGrowthChartMenuOpen;

  hasActivePlayerMenuRef.current = hasActivePlayerMenu;
  isDraggingLowerPanelRef.current = isDraggingLowerPanel;
  activeGripResizeRef.current = activeGripResize;

  const shouldAutoHideControls =
    isPlayerLocked ||
    (!isUndocked &&
      !isMobileView &&
      !isScrubBarPinned &&
      !isMouseMovingFullscreen &&
      scrubState === null &&
      !isDraggingLowerPanel &&
      activeGripResize === null &&
      !isGrowthChartOverlayOpen &&
      !hasActivePlayerMenu);

  const evaluatePointerOverVideoWindow = useCallback(
    (clientX: number, clientY: number, eventTarget?: EventTarget | null): boolean => {
      if (!isActive) return false;
      const viewport = videoViewportRef.current;
      if (!viewport) return false;
      const rect = viewport.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return false;
      }
      const topEl =
        (typeof document !== "undefined" ? document.elementFromPoint(clientX, clientY) : null) ||
        (eventTarget instanceof Element ? eventTarget : null);
      if (!topEl || !viewport.contains(topEl)) {
        return false;
      }
      if (
        topEl.closest(
          "button, a, input, select, textarea, label, [role='button'], [data-interactive], [data-picture-mode-ui], [data-picture-mode-trigger], [data-liquidflow-menu], [data-liquidflow-progress], [data-liquidflow-status-chip], .liquidflow-progress-hud, [data-cc-interactive], .no-drag-captions, [data-stopwatch-interactive], [data-growth-interactive], [data-fps-hud], .fps-telemetry-hud, .no-drag-stopwatch, .stopwatch-hud, .no-drag-clock, .no-drag-age-clock, .growth-hud, .stitch-force-cursor",
        )
      ) {
        return false;
      }
      return true;
    },
    [isActive],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleGlobalPointerTrack = (e: MouseEvent) => {
      if (eventWindow(e) !== window) return;
      lastGlobalPointerPosRef.current = { x: e.clientX, y: e.clientY };
      const overVideo = evaluatePointerOverVideoWindow(e.clientX, e.clientY, e.target);
      setIsPointerOverVideoWindow((prev) => (prev === overVideo ? prev : overVideo));
    };
    const handlePointerExitDocument = () => {
      lastGlobalPointerPosRef.current = null;
      setIsPointerOverVideoWindow(false);
    };
    window.addEventListener("mousemove", handleGlobalPointerTrack, true);
    window.addEventListener("pointermove", handleGlobalPointerTrack, true);
    document.addEventListener("mouseleave", handlePointerExitDocument);
    window.addEventListener("blur", handlePointerExitDocument);
    return () => {
      window.removeEventListener("mousemove", handleGlobalPointerTrack, true);
      window.removeEventListener("pointermove", handleGlobalPointerTrack, true);
      document.removeEventListener("mouseleave", handlePointerExitDocument);
      window.removeEventListener("blur", handlePointerExitDocument);
    };
  }, [evaluatePointerOverVideoWindow]);

  useEffect(() => {
    const coords = lastGlobalPointerPosRef.current;
    if (!coords) {
      setIsPointerOverVideoWindow(false);
      return;
    }
    const rafId = requestAnimationFrame(() => {
      const overVideo = evaluatePointerOverVideoWindow(coords.x, coords.y);
      setIsPointerOverVideoWindow((prev) => (prev === overVideo ? prev : overVideo));
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    shouldAutoHideControls,
    scrubBarMode,
    isExpandedMode,
    isFullscreen,
    isFullWindow,
    isActive,
    evaluatePointerOverVideoWindow,
  ]);

  const shouldHideCursor =
    !isPlayerLocked &&
    !isSystemModalOpen &&
    shouldAutoHideControls &&
    isPointerOverVideoWindow;

  shouldAutoHideControlsRef.current = shouldAutoHideControls;
  shouldHideCursorRef.current = shouldHideCursor;
  isAnyFullscreenRef.current = isAnyFullscreen;
  ThumbnailPrioritization.controlsHiddenDuringPlayback = Boolean(
    isPlaying && isActive && shouldAutoHideControls,
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.remove("stitch-fullscreen-cursor-none");
  }, []);

  useEffect(() => {
    const logTransition = (trigger: string) => {
      const now = performance.now();
      const td = transitionDiagRef.current;
      const curVis = typeof document !== "undefined" ? document.visibilityState : "unknown";
      const curFocus =
        typeof document !== "undefined" && typeof document.hasFocus === "function"
          ? document.hasFocus()
          : true;
      const curPresenterActive = Boolean(webglPresenterStatsRef.current?.active);
      const changes: string[] = [];

      if (shouldAutoHideControls !== td.lastControlsHidden) {
        changes.push(`controlsHidden:${td.lastControlsHidden}->${shouldAutoHideControls}`);
        td.controlsHiddenSinceMs = shouldAutoHideControls ? now : 0;
        td.lastControlsHidden = shouldAutoHideControls;
      }
      if (shouldHideCursor !== td.lastCursorHidden) {
        changes.push(`cursorHidden:${td.lastCursorHidden}->${shouldHideCursor}`);
        td.cursorHiddenSinceMs = shouldHideCursor ? now : 0;
        td.lastCursorHidden = shouldHideCursor;
      }
      if (scrubBarMode !== td.lastScrubMode) {
        changes.push(`scrubMode:${td.lastScrubMode || "init"}->${scrubBarMode}`);
        td.lastScrubMode = scrubBarMode;
      }
      if (isAnyFullscreen !== td.lastAnyFs) {
        changes.push(`anyFS:${td.lastAnyFs}->${isAnyFullscreen}`);
        td.lastAnyFs = isAnyFullscreen;
      }
      if (curVis !== td.lastVis) {
        changes.push(`vis:${td.lastVis}->${curVis}`);
        td.lastVis = curVis;
      }
      if (curFocus !== td.lastFocus) {
        changes.push(`focus:${td.lastFocus}->${curFocus}`);
        td.lastFocus = curFocus;
      }
      if (curPresenterActive !== td.lastPresenterActive) {
        changes.push(`wglPresenter:${td.lastPresenterActive}->${curPresenterActive}`);
        td.lastPresenterActive = curPresenterActive;
      }

      if (changes.length > 0) {
        const lastMouseAgo =
          td.lastMouseMoveWallMs > 0 ? Math.round(now - td.lastMouseMoveWallMs) : -1;
        const summary = `[STATE-TRANSITION:${trigger}] ${changes.join(", ")} | locked=${isPlayerLockedRef.current}, lastMouseAgo=${lastMouseAgo}ms, isPlaying=${isPlayingRef.current}, fsKA=${perfSettingsRef.current.fullScreenKeepAwake ? 1 : 0}, fsWake=${fsCompositorWakeRef.current.active ? 1 : 0}, keepaliveFlips=${compositorTickRef.current.flips}`;
        td.lastSummary = summary;
        reportAdvancedDiagnostic("INFO", "PLAYER", summary);
      }
    };

    logTransition("effect");
    const onVis = () => logTransition("visibilitychange");
    const onFocus = () => logTransition("focus");
    const onBlur = () => logTransition("blur");
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [shouldAutoHideControls, shouldHideCursor, scrubBarMode, isAnyFullscreen, isPlayerLocked]);

  const registerPlayerActivity = useCallback(() => {
    transitionDiagRef.current.lastMouseMoveWallMs = performance.now();
    if (isPlayerLocked) {
      // Do NOT keep isMouseMovingFullscreen stuck true while locked (caused locked fullscreen to stall without idle compositor state)
      if (mouseMoveTimeoutRef.current) {
        clearTimeout(mouseMoveTimeoutRef.current);
        mouseMoveTimeoutRef.current = null;
      }
      setIsMouseMovingFullscreen(false);
      return;
    }
    if (performance.now() < suppressNextActivityRevealUntilRef.current) {
      return;
    }
    setIsMouseMovingFullscreen(true);
    if (mouseMoveTimeoutRef.current) {
      clearTimeout(mouseMoveTimeoutRef.current);
      mouseMoveTimeoutRef.current = null;
    }
    if (isMobileView || isScrubBarPinned) return;
    const hideDelayMs = isAnyFullscreenRef.current
      ? Math.max(150, fsMouseSettingsRef.current.hideDurationMs)
      : 2500;
    mouseMoveTimeoutRef.current = setTimeout(() => {
      if (
        scrubStateRef.current !== null ||
        isWheelScrubbingActiveRef.current ||
        isDraggingLowerPanelRef.current ||
        activeGripResizeRef.current !== null ||
        // Resting on the Gapless bar asks for its thumbnails
        gaplessMouseRef.current.isInside ||
        hasActivePlayerMenuRef.current
      ) {
        triggerPlayerActivityRef.current();
        return;
      }
      fsMouseTrackerRef.current.reset();
      setIsMouseMovingFullscreen(false);
    }, hideDelayMs);
  }, [isPlayerLocked, isMobileView, isScrubBarPinned]);

  useEffect(() => {
    triggerPlayerActivityRef.current = registerPlayerActivity;
  }, [registerPlayerActivity]);

  useEffect(() => {
    if (isMobileView || isScrubBarPinned) {
      if (mouseMoveTimeoutRef.current) {
        clearTimeout(mouseMoveTimeoutRef.current);
        mouseMoveTimeoutRef.current = null;
      }
      setIsMouseMovingFullscreen(true);
      return;
    }
    if (performance.now() < suppressNextActivityRevealUntilRef.current) {
      return;
    }
    registerPlayerActivity();
    return () => {
      if (mouseMoveTimeoutRef.current) {
        clearTimeout(mouseMoveTimeoutRef.current);
        mouseMoveTimeoutRef.current = null;
      }
    };
  }, [isMobileView, isScrubBarPinned, scrubBarMode, isExpandedMode, isFullscreen, isFullWindow, registerPlayerActivity]);

  useEffect(() => {
    let mounted = true;
    let resizeSyncTimer: ReturnType<typeof setTimeout> | null = null;

    const onFullscreenChange = async (e?: Event) => {
      const detail = (e as CustomEvent | undefined)?.detail;
      if (mounted && detail && typeof detail.isFullscreen === "boolean") {
        setIsFullscreen(detail.isFullscreen);
      }
      const active = await isFullscreenActive();
      if (!mounted) return;
      setIsFullscreen(active);
      if (!active && isPlayerLockedRef.current) {
        // Keep full-window / full-viewport lock active so menus never appear while PIN-locked.
        if (preFullscreenStateRef.current?.active && !fullscreenBlockedRef.current) {
          void enterFullscreenNative();
        }
        return;
      }
      if (!active && preFullscreenStateRef.current?.active && !fullscreenBlockedRef.current) {
        const saved = preFullscreenStateRef.current;
        preFullscreenStateRef.current = null;
        setIsFullWindow(false);
        setIsFullViewport(saved.fullViewport);
      }
      if (e) {
        if (isMobileView) {
          setIsMouseMovingFullscreen(true);
        } else if (performance.now() >= suppressNextActivityRevealUntilRef.current) {
          registerPlayerActivity();
        }
      }
    };

    const onResizeOrFocusSync = () => {
      if (resizeSyncTimer) clearTimeout(resizeSyncTimer);
      resizeSyncTimer = setTimeout(() => {
        void onFullscreenChange();
      }, 120);
    };

    // Sync immediately on mount and whenever player becomes active
    void onFullscreenChange();

    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);
    window.addEventListener("stitch-fullscreen-change", onFullscreenChange);
    window.addEventListener("resize", onResizeOrFocusSync);
    window.addEventListener("focus", onResizeOrFocusSync);
    return () => {
      mounted = false;
      if (resizeSyncTimer) clearTimeout(resizeSyncTimer);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
      window.removeEventListener("stitch-fullscreen-change", onFullscreenChange);
      window.removeEventListener("resize", onResizeOrFocusSync);
      window.removeEventListener("focus", onResizeOrFocusSync);
    };
  }, [isActive, isMobileView, registerPlayerActivity]);

  const handleFullscreenMouseMove = useCallback(
    (e?: React.MouseEvent | MouseEvent) => {
      if (e && typeof e.clientX === "number" && typeof e.clientY === "number") {
        const prev = lastPointerPosRef.current;
        if (prev && prev.x === e.clientX && prev.y === e.clientY) {
          return;
        }
        lastPointerPosRef.current = { x: e.clientX, y: e.clientY };

        if (performance.now() < suppressNextActivityRevealUntilRef.current) {
          const origin = suppressMoveOriginRef.current;
          if (!origin) {
            suppressMoveOriginRef.current = { x: e.clientX, y: e.clientY };
            return;
          }
          const movedDist = Math.hypot(e.clientX - origin.x, e.clientY - origin.y);
          if (movedDist < 24) {
            return;
          }
          suppressNextActivityRevealUntilRef.current = 0;
          suppressMoveOriginRef.current = null;
        }

        // In all full screen modes, apply the configurable pixel and time buffer
        // for both hiding (ignoring vibration) and unhiding (requiring sustained movement)
        if (isAnyFullscreenRef.current && !isMobileView && !isScrubBarPinned) {
          const action = fsMouseTrackerRef.current.onPointerMove(
            e.clientX,
            e.clientY,
            isMouseMovingFullscreenRef.current,
            fsMouseSettingsRef.current,
          );
          if (action === "ignore") {
            return;
          }
        }
        transitionDiagRef.current.lastMouseMoveWallMs = performance.now();
      } else if (performance.now() < suppressNextActivityRevealUntilRef.current) {
        return;
      }
      registerPlayerActivity();
    },
    [isMobileView, isScrubBarPinned, registerPlayerActivity],
  );

  const currentVideoIdRef = useRef<string | null>(null);
  scrubLoadedClipIdRef.current = () => currentVideoIdRef.current;
  const lastWarmedVideoIdRef = useRef<string | null>(null);

  // Priority 2: Build ONLY the visible active video's filmstrip after a 500ms hold-off
  // so opening or clicking around inside a clip remains completely instantaneous.
  // Surrounding/adjacent videos are NOT eagerly queued.
  useEffect(() => {
    if (!activeVideo) {
      setActiveFilmstrip(null);
      return;
    }

    const resolvedActive = resolveVideoFile(activeVideo) || activeVideo;
    const targetFile = resolvedActive?.file || activeVideo.file;
    const activeOrigId = (activeVideo as any).originalId as string | undefined;
    const resolvedId = resolvedActive?.id;

    const getValidCachedFilmstrip = (): string | null => {
      const candidates = [activeVideo.id, activeOrigId, resolvedId];
      for (const cid of candidates) {
        if (!cid) continue;
        const val = filmstripCache.get(cid);
        if (val && val !== "error" && val.length > 20) {
          return val;
        }
      }
      return null;
    };

    const cachedFs = getValidCachedFilmstrip();
    if (cachedFs) {
      setActiveFilmstrip(cachedFs);
    } else {
      setActiveFilmstrip(null);
    }

    if (!isActive || !coreTimelineConstruction || isPlayerLocked) {
      return;
    }

    syncActiveVideoDwell(activeVideo.id);

    const isVideoSwitch = lastWarmedVideoIdRef.current !== activeVideo.id;
    lastWarmedVideoIdRef.current = activeVideo.id;

    if (isVideoSwitch) {
      notifyActiveVideoInteraction(500);
      setGlobalFocusTime(activeVideo.startTime);
      if (isPlaying) {
        notifyPlaybackTransition(550);
      }
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleActiveStrip = (delayMs: number) => {
      if (cancelled) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        if (ThumbnailPrioritization.activeFilmstripVisible === false) return;

        // Re-check 500ms hold-off in case user recently clicked/scrubbed/jumped inside this video
        if (isActiveVideoFilmstripHeldOff() || scrubStateRef.current !== null || isWheelScrubbingActiveRef.current) {
          scheduleActiveStrip(Math.max(80, getActiveVideoFilmstripHoldRemainingMs()));
          return;
        }

        const alreadyValid = getValidCachedFilmstrip();
        if (alreadyValid) {
          if (!cancelled && activeVideoRef.current?.id === activeVideo.id) {
            setActiveFilmstrip(alreadyValid);
          }
          return;
        }

        if (targetFile && !isPhoto(targetFile)) {
          const neededActiveFrames = Math.min(
            18,
            Math.max(
              8,
              getNeededFilmstripFrameCount(
                globalWidth || window.innerWidth || 1200,
                Math.max(32, Math.round(48 * thumbnailScale)),
                minScrubThumbnailSize,
              ),
            ),
          );
          generateFilmstrip(
            targetFile,
            neededActiveFrames,
            activeVideo.startTime,
            undefined,
            undefined,
            true,
            () => ThumbnailPrioritization.activeVideo?.id === activeVideo.id
          ).then((u) => {
            if (u && u.length > 20) {
              filmstripFailCountMap.delete(activeVideo.id);
              filmstripCache.set(activeVideo.id, u);
              if (activeOrigId) filmstripCache.set(activeOrigId, u);
              if (resolvedId) filmstripCache.set(resolvedId, u);
              invalidateThumbnailCount();
              if (!cancelled && activeVideoRef.current?.id === activeVideo.id) {
                setActiveFilmstrip(u);
              }
              window.dispatchEvent(
                new CustomEvent("filmstrip-generated", {
                  detail: { id: activeVideo.id },
                }),
              );
            } else if (!wasLastFilmstripPreempted(targetFile) && !isBackgroundProcessingPaused()) {
              const fails = (filmstripFailCountMap.get(activeVideo.id) || 0) + 1;
              filmstripFailCountMap.set(activeVideo.id, fails);
              if (fails >= 2) {
                filmstripCache.set(activeVideo.id, "error");
              } else {
                scheduleActiveStrip(1000);
              }
            } else {
              scheduleActiveStrip(500);
            }
          }).catch(() => {});
          processFilmstripQueue();
        }
      }, delayMs);
    };

    // The filmstrip queue itself applies the start delay and waits for smooth playback
    const initialWait = Math.max(500, isVideoSwitch ? 500 : getActiveVideoFilmstripHoldRemainingMs());
    scheduleActiveStrip(initialWait);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeVideo?.id, isActive, coreTimelineConstruction, isPlaying, isAnyFullscreen, perfSettings.prioritizeFullscreenPlayback, scrubBarMode, compactScrubSource, isPlayerLocked, resolveVideoFile]);

  // Keep the filmstrips of upcoming videos ready: the Playback Buffer while playing,
  // plus the Idle Buffer while paused, nearest first. Playing: the next filmstrip, then the
  // thumbnails on screen, then the remaining filmstrips. Paused: the thumbnails go first, then two
  // filmstrips at a time, one on the graphics card and one on the processor.
  const filmstripSettings = useFilmstripSettings();
  const wantedAheadFilmstripsRef = useRef(new Set<string>());
  const filmstripsAhead =
    filmstripSettings.playbackBuffer + (isPlaying ? 0 : filmstripSettings.idleBuffer);
  useEffect(() => {
    wantedAheadFilmstripsRef.current = new Set();
    if (!activeVideo || !isActive || !coreTimelineConstruction || isPlayerLocked || filmstripsAhead <= 0) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const requested = new Set<string>();
    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(buildNext, delayMs);
    };

    const upcoming: { video: VideoFile; file: File; ids: string[] }[] = [];
    const startIdx = findExactSortedIndex(sortedVideos, activeVideo);
    const seen = new Set<any>([activeVideo.file]);
    // The limit only matters for long runs of photos
    const lastIdx = Math.min(sortedVideos.length, startIdx + 1 + 500);
    for (let i = startIdx + 1; startIdx >= 0 && i < lastIdx && upcoming.length < filmstripsAhead; i++) {
      const video = sortedVideos[i];
      if (isPhoto(video.file as any) || isPhoto(video.name)) continue;
      if (video.isYouTube && !video.youtubeCachedPath) continue;
      const resolved = resolveVideoFile(video);
      const file = (resolved?.file || video.file) as File | undefined;
      if (!file || seen.has(file)) continue;
      seen.add(file);
      const ids = [video.id, (video as any).originalId, resolved?.id].filter(Boolean) as string[];
      upcoming.push({ video, file, ids });
    }
    wantedAheadFilmstripsRef.current = new Set(upcoming.map((u) => u.video.id));

    // Thumbnails that stay blank (unreadable files, or held back by a setting) must not stop the filmstrips
    let thumbsLeft = Infinity;
    let thumbsStalledAt = 0;
    const isThumbsTurn = () => {
      if (gaplessMouseRef.current.isFilling) return true;
      if (areThumbsRuledOutWhilePlaying()) return false;
      const missing = (renderableContinuousBlocksRef.current || []).filter(
        (b: any) => isBlockBlank(b) && !(isPlaying && (playbackThumbTriesRef.current.get(b.id || b.originalId) || 0) >= 2),
      ).length;
      if (missing === 0 && !hasVisibleThumbWork()) return false;
      const now = performance.now();
      // Only time in which thumbnails could be made counts as standing still
      if (missing < thumbsLeft || shouldHoldVisibleThumbsDuringPlayback()) {
        thumbsLeft = missing;
        thumbsStalledAt = now;
      }
      if (now - thumbsStalledAt < (isPlaying ? 15000 : 6000)) return true;
      // Playing: one filmstrip, then the thumbnails get another chance
      if (isPlaying) thumbsLeft = Infinity;
      return false;
    };

    const buildNext = () => {
      if (cancelled || ThumbnailPrioritization.activeFilmstripVisible === false) {
        setNearFilmstripsMissing(false);
        return;
      }
      const next = upcoming.find(
        ({ video, ids }) =>
          !requested.has(video.id) &&
          (filmstripFailCountMap.get(video.id) || 0) < 2 && !ids.some((id) => filmstripCache.get(id)),
      );
      const nearCount = getFilmstripsBeforeThumbs();
      const isNear = Boolean(next) && upcoming.indexOf(next!) < nearCount;
      setNearFilmstripsMissing(isNear || upcoming.slice(0, nearCount).some((u) => requested.has(u.video.id)));
      if (!next || requested.size >= (areBothEnginesFree() ? 2 : 1)) return;
      if (!isNear && isThumbsTurn()) {
        scheduleNext(requested.size > 0 ? 300 : 150);
        return;
      }
      const { video, file, ids } = next;
      const frames = Math.min(
        18,
        Math.max(
          8,
          getNeededFilmstripFrameCount(
            globalWidth || window.innerWidth || 1200,
            Math.max(32, Math.round(48 * thumbnailScale)),
            minScrubThumbnailSize,
          ),
        ),
      );
      requested.add(video.id);
      void generateFilmstrip(file, frames, video.startTime, undefined, undefined, false, () =>
        wantedAheadFilmstripsRef.current.has(video.id),
      ).then((url) => {
        requested.delete(video.id);
        if (url && url.length > 20) {
          filmstripFailCountMap.delete(video.id);
          ids.forEach((id) => filmstripCache.set(id, url));
          invalidateThumbnailCount();
          window.dispatchEvent(new CustomEvent("filmstrip-generated", { detail: { id: video.id } }));
        } else if (!wasLastFilmstripPreempted(file) && !isBackgroundProcessingPaused()) {
          filmstripFailCountMap.set(video.id, (filmstripFailCountMap.get(video.id) || 0) + 1);
        }
        scheduleNext(url ? 20 : 600);
      });
      // A second one for the other engine
      if (areBothEnginesFree()) scheduleNext(20);
    };
    // After the current video's own request, which goes in first
    timer = setTimeout(buildNext, 800);

    return () => {
      cancelled = true;
      setNearFilmstripsMissing(false);
      if (timer) clearTimeout(timer);
    };
  }, [activeVideo?.id, isActive, coreTimelineConstruction, isPlayerLocked, isPlaying, filmstripsAhead, sortedVideos, resolveVideoFile, scrubBarMode, compactScrubSource]);

  // Sync cached thumbnails/filmstrips by iterating the small caches directly
  // (avoids scanning 114k+ video entries on every videos change!)
  useEffect(() => {
    const initialThumbs: Record<string, string> = {};
    const initialFilmstrips: Record<string, string> = {};
    for (const [k, t] of thumbnailCache.entries()) {
      if (t && t !== "error" && t.length > 20) initialThumbs[k] = t;
    }
    for (const [k, f] of filmstripCache.entries()) {
      if (f && f !== "error" && f.length > 20) initialFilmstrips[k] = f;
    }
    const blocks = renderableContinuousBlocksRef.current || [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.originalId) {
        const f = filmstripCache.get(b.originalId);
        if (f && f !== "error" && f.length > 20) initialFilmstrips[b.id] = f;
        const t = thumbnailCache.get(b.originalId);
        if (t && t !== "error" && t.length > 20) initialThumbs[b.id] = t;
      }
    }
    setThumbnails(initialThumbs);
    setFilmstrips(initialFilmstrips);

    if (videos.length === 0) {
      for (const [, url] of objectUrlCacheRef.current.entries()) {
        try {
          revokePlayableMediaUrl(url);
        } catch (e) {}
      }
      objectUrlCacheRef.current.clear();
    }
  }, [videos]);

  useEffect(() => {
    const urlMap = objectUrlCacheRef.current;
    return () => {
      for (const [, url] of urlMap.entries()) {
        try {
          revokePlayableMediaUrl(url);
        } catch (e) {}
      }
      urlMap.clear();
    };
  }, []);

  // Thumbnail & filmstrip listener with micro-batched UI updates
  useEffect(() => {
    const handleThumbGen = (e: CustomEvent) => {
      if (e.detail?.fromUnifiedPlayer) return;
      const id = e.detail?.id || e.detail?.videoId;
      const url = e.detail?.url;
      const rawVal = url || (id ? thumbnailCache.get(id) : undefined);
      if (id && rawVal && rawVal !== "error" && rawVal.length > 20) {
        const thumbVal = rawVal;
        const batch: Record<string, string> = { [id]: thumbVal };
        const blocks = renderableContinuousBlocksRef.current || [];
        for (let i = 0; i < blocks.length; i++) {
          const b = blocks[i];
          if (b.id === id || b.originalId === id) {
            batch[b.id] = thumbVal;
          }
        }
        queueThumbStateUpdate(batch);
      } else if (!id) {
        const next: Record<string, string> = {};
        for (const [k, val] of thumbnailCache.entries()) {
          if (val && val !== "error" && val.length > 20) {
            next[k] = val;
          }
        }
        setThumbnails(next);
      }
    };

    const handleFilmstripGen = (e: CustomEvent) => {
      const id = e.detail?.id;
      const u = id ? filmstripCache.get(id) : undefined;
      if (id && u && u !== "error" && u.length > 20) {
        setFilmstrips((prev) => {
          const next = { ...prev, [id]: u };
          const blocks = renderableContinuousBlocksRef.current || [];
          for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i];
            if (b.id === id || b.originalId === id) {
              next[b.id] = u;
            }
          }
          return next;
        });
        const curActive = activeVideoRef.current;
        if (curActive && (id === curActive.id || id === (curActive as any).originalId)) {
          setActiveFilmstrip(u);
        }
        invalidateThumbnailCount();
      }
    };

    window.addEventListener("thumb-generated", handleThumbGen as EventListener);
    window.addEventListener(
      "filmstrip-generated",
      handleFilmstripGen as EventListener,
    );
    return () => {
      window.removeEventListener("thumb-generated", handleThumbGen as EventListener);
      window.removeEventListener("filmstrip-generated", handleFilmstripGen as EventListener);
    };
  }, [queueThumbStateUpdate]);

  // Background Memory Cache Pruner (strictly governed by Thumbnail Generation Threshold)
  useEffect(() => {
    if (!isActive || videos.length === 0) return;
    const prunerInterval = setInterval(() => {
      if (
        safeLocalStorage.getItem("engine_task_cache_pruner_enabled") === "false" ||
        safeLocalStorage.getItem("engine_task_cache_pruner_paused") === "true" ||
        ThumbnailPrioritization.isPlaying ||
        isUiBusy() ||
        isMouseMoving()
      ) {
        return;
      }

      // Check current master threshold from Engine Options
      const threshold = getThumbnailLimit();

      // Count ALL thumbnails across filmstrips, footage scrub, date scrub, album scrub, and list view
      const totalThumbs = getTotalGeneratedThumbnailCount();

      // STRICT REQUIREMENT: Only activate pruning if total count exceeds the Thumbnail Generation Threshold!
      if (totalThumbs <= threshold) {
        // Do NOT delete anything if under threshold!
        return;
      }

      const excessToPrune = Math.max(0, totalThumbs - threshold);
      if (excessToPrune <= 0) {
        return;
      }

      let pruned = 0;

      const visibleIds = new Set([
        ...(ThumbnailPrioritization.visibleVideos?.flatMap((v: any) => [
          v.id,
          v.originalId,
          ...(v.clusterVideos?.map((cv: any) => cv.id) || [])
        ]) || []),
        ThumbnailPrioritization.hoveredVideo?.id,
        ThumbnailPrioritization.activeVideo?.id,
        activeVideo?.id,
        ...Array.from(ThumbnailPrioritization.userPriorityIds),
        ...(ThumbnailPrioritization.lastInteractedId ? [ThumbnailPrioritization.lastInteractedId] : [])
      ].filter(Boolean) as string[]);

      // Prune oldest out-of-view filmstrips first if excess
      for (const [id, url] of filmstripCache.entries()) {
        if (pruned >= excessToPrune) break;
        if (!visibleIds.has(id)) {
          filmstripCache.delete(id);
          if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
          pruned++;
        }
      }

      // If still excess, prune oldest out-of-view thumbnails
      for (const [id, url] of thumbnailCache.entries()) {
        if (pruned >= excessToPrune) break;
        if (!visibleIds.has(id)) {
          thumbnailCache.delete(id);
          thumbnailStageMap.delete(id);
          if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
          pruned++;
        }
      }

      // Clean up dead object URLs if excess (O(N+M) map lookup instead of O(N*M) .find())
      if (pruned < excessToPrune && objectUrlCacheRef.current.size > 0) {
        const videoByFile = new Map<File, VideoFile>();
        for (let i = 0; i < videos.length; i++) {
          const v = videos[i];
          if (v.file) videoByFile.set(v.file, v);
        }
        for (const [file, url] of objectUrlCacheRef.current.entries()) {
          if (pruned >= excessToPrune) break;
          const matchingVideo = videoByFile.get(file);
          if (matchingVideo) {
            if (!visibleIds.has(matchingVideo.id) && currentVideoIdRef.current !== matchingVideo.id) {
              revokePlayableMediaUrl(url);
              objectUrlCacheRef.current.delete(file);
              pruned++;
            }
          } else {
            revokePlayableMediaUrl(url);
            objectUrlCacheRef.current.delete(file);
            pruned++;
          }
        }
      }

      if (pruned > 0) {
        setThumbnails((prev) => {
          const next = { ...prev };
          for (const id in next) {
            if (!thumbnailCache.has(id)) delete next[id];
          }
          return next;
        });

        setFilmstrips((prev) => {
          const next = { ...prev };
          for (const id in next) {
            if (!filmstripCache.has(id)) delete next[id];
          }
          return next;
        });

        const newCount = getTotalGeneratedThumbnailCount();
        window.dispatchEvent(new CustomEvent("thumbnail_count_change", { detail: newCount }));
        window.dispatchEvent(
          new CustomEvent("terminal-log", {
            detail: `[CACHE] Pruner cleared ${pruned} off-screen thumbnails/filmstrips to enforce threshold (${newCount}/${threshold}).`,
          }),
        );
      }
    }, 15000);
    return () => clearInterval(prunerInterval);
  }, [isActive, videos, activeVideo, thumbnailLimit]);

  // Helper to get cached playable media URL (native asset URL in Tauri, blob URL in Browser)
  const getFileUrl = useCallback((file?: File | null) => {
    if (!file) return "";
    if (!objectUrlCacheRef.current.has(file)) {
      try {
        const newUrl = createPlayableMediaUrl(file) || "";
        if (!newUrl) return "";
        objectUrlCacheRef.current.set(file, newUrl);
      } catch (e) {
        return "";
      }
    }
    return objectUrlCacheRef.current.get(file)!;
  }, []);

  // --- Photo Buffer System ---
  const photoBufferSizeRef = useRef(6);
  const loadedPhotosRef = useRef(new Set<any>());
  const loadingPhotosRef = useRef(new Set<any>());
  const photoUnderrunCountRef = useRef(0);
  const lastPhotoUnderrunTimeRef = useRef(0);

  useEffect(() => {
    if (!isPlaying) return;
    const isPhotoMode = activeVideo ? (isPhoto(activeVideo.file as any) || isPhoto(activeVideo.name)) : false;
    if (!isPhotoMode) return;

    // Find the current video index in sortedVideos
    const currentIndex = sortedVideos.findIndex(v => v.id === activeVideo?.id);
    if (currentIndex === -1) return;

    const bufferSize = photoBufferSizeRef.current;
    for (let i = currentIndex; i < Math.min(sortedVideos.length, currentIndex + bufferSize + 1); i++) {
      const v = sortedVideos[i];
      if (isPhoto(v.file as any) || isPhoto(v.name)) {
         const fileKey = v.id || v.name || (v.file as any);
         if (!loadedPhotosRef.current.has(fileKey) && !loadingPhotosRef.current.has(fileKey)) {
            loadingPhotosRef.current.add(fileKey);
            const loadStartTime = performance.now();
            const img = new Image();
            img.onload = () => {
               const loadDuration = performance.now() - loadStartTime;
               recordPhotoLoadDuration(loadDuration);
               if (img.decode) {
                 img.decode().catch(() => {}).finally(() => {
                   loadedPhotosRef.current.add(fileKey);
                   if (v.file) loadedPhotosRef.current.add(v.file as any);
                   loadingPhotosRef.current.delete(fileKey);
                 });
               } else {
                 loadedPhotosRef.current.add(fileKey);
                 if (v.file) loadedPhotosRef.current.add(v.file as any);
                 loadingPhotosRef.current.delete(fileKey);
               }
            };
            img.onerror = () => {
               loadedPhotosRef.current.add(fileKey); // mark as loaded anyway to prevent stuck playback
               if (v.file) loadedPhotosRef.current.add(v.file as any);
               loadingPhotosRef.current.delete(fileKey);
            };
            img.src = getFileUrl(v.file as any);
         }
      } else {
         break;
      }
    }
  }, [currentTimestamp, activeVideo, sortedVideos, isPlaying, getFileUrl]);
  // ---------------------------

  // Setup real Remote Playback (Chromecast/Cast) and WebKit AirPlay listeners on active video element
  useEffect(() => {
    const video = videoRef.current as
      | (HTMLVideoElement & {
          remote?: {
            state: "connecting" | "connected" | "disconnected";
            prompt: () => Promise<void>;
            watchAvailability?: (cb: (available: boolean) => void) => Promise<number>;
            cancelWatchAvailability?: (id?: number) => Promise<void>;
            addEventListener: (name: string, cb: EventListener) => void;
            removeEventListener: (name: string, cb: EventListener) => void;
          };
          webkitShowPlaybackTargetPicker?: () => void;
          webkitCurrentPlaybackTargetIsWireless?: boolean;
        })
      | null;

    const hasRemote = Boolean(video?.remote && typeof video.remote.prompt === "function");
    const hasAirPlay = Boolean(video && typeof video.webkitShowPlaybackTargetPicker === "function");
    setSupportsRemoteCast(hasRemote);
    setSupportsNativeAirPlay(hasAirPlay);

    if (!video) {
      setCastDeviceAvailable(null);
      setAirplayAvailable(false);
      return;
    }

    const cleanups: Array<() => void> = [];

    if (video.remote) {
      const remote = video.remote;
      const handleStateChange = () => {
        if (remote.state === "connected") {
          setCastStatus("connected");
          setCastErrorMsg("");
          setCurrentCastDevice((prev) => prev || "Cast Display");
        } else if (remote.state === "connecting") {
          setCastStatus("connecting");
        } else {
          setCastStatus((prev) => (prev === "connected" || prev === "connecting" ? "idle" : prev));
          setCurrentCastDevice("");
        }
      };

      remote.addEventListener("connect", handleStateChange);
      remote.addEventListener("connecting", handleStateChange);
      remote.addEventListener("disconnect", handleStateChange);
      cleanups.push(() => {
        remote.removeEventListener("connect", handleStateChange);
        remote.removeEventListener("connecting", handleStateChange);
        remote.removeEventListener("disconnect", handleStateChange);
      });

      if (typeof remote.watchAvailability === "function") {
        let cancelled = false;
        let watchId: number | undefined;
        remote
          .watchAvailability((available) => {
            if (!cancelled) setCastDeviceAvailable(available);
          })
          .then((id) => {
            if (cancelled) {
              remote.cancelWatchAvailability?.(id).catch(() => {});
            } else {
              watchId = id;
            }
          })
          .catch(() => {
            if (!cancelled) setCastDeviceAvailable(null);
          });
        cleanups.push(() => {
          cancelled = true;
          if (watchId !== undefined) {
            remote.cancelWatchAvailability?.(watchId).catch(() => {});
          }
        });
      }
    }

    const handleAirPlayAvail = (ev: Event) => {
      const availability = (ev as Event & { availability?: string }).availability;
      setAirplayAvailable(availability === "available");
    };
    const handleAirPlayWireless = () => {
      if (video.webkitCurrentPlaybackTargetIsWireless) {
        setCastServiceType("AirPlay");
        setCastStatus("connected");
        setCastErrorMsg("");
        setCurrentCastDevice("AirPlay Display");
      } else if (castServiceType === "AirPlay") {
        setCastStatus("idle");
        setCurrentCastDevice("");
      }
    };
    video.addEventListener("webkitplaybacktargetavailabilitychanged", handleAirPlayAvail);
    video.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", handleAirPlayWireless);
    cleanups.push(() => {
      video.removeEventListener("webkitplaybacktargetavailabilitychanged", handleAirPlayAvail);
      video.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", handleAirPlayWireless);
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [activeVideo, activeVideoIndex, mediaMountTick, castServiceType]);

  const handleGoogleCast = async () => {
    if (isTauriDesktop()) {
      setShowWindowsCastModal(true);
      return;
    }
    setCastServiceType("Chromecast");
    setCastErrorMsg("");

    const video = videoRef.current as
      | (HTMLVideoElement & {
          remote?: {
            state: string;
            prompt: () => Promise<void>;
          };
        })
      | null;
    const isCurrentPhoto = Boolean(activeVideo && isPhoto(activeVideo.file as unknown as File));

    if (!isCurrentPhoto && video?.remote && typeof video.remote.prompt === "function") {
      try {
        setCastStatus("connecting");
        await video.remote.prompt();
        if (video.remote.state === "connected") {
          setCastStatus("connected");
          setCurrentCastDevice("Cast Display");
        } else {
          setCastStatus("idle");
        }
        return;
      } catch (err: any) {
        const name = err?.name || "";
        if (name === "AbortError") {
          setCastStatus("idle");
          return;
        }
        setCastStatus("idle");
        setCastErrorMsg(
          name === "NotFoundError"
            ? "No Chromecast or Cast devices were found for this video stream."
            : "Direct video casting is not available in this window right now. You can still cast the whole tab or screen below.",
        );
        setShowCastDashboard(true);
        return;
      }
    }

    setCastStatus("idle");
    setCastErrorMsg(
      isCurrentPhoto
        ? "Direct video casting works with video files. To show photos and your full timeline on a TV, cast this tab or screen."
        : "Your current browser or desktop app window does not expose a native Chromecast picker. Use browser tab casting or wireless display below.",
    );
    setShowCastDashboard(true);
  };

  const handleAppleAirPlay = async () => {
    setCastServiceType("AirPlay");
    setCastErrorMsg("");

    const video = videoRef.current as
      | (HTMLVideoElement & {
          webkitShowPlaybackTargetPicker?: () => void;
        })
      | null;
    const isCurrentPhoto = Boolean(activeVideo && isPhoto(activeVideo.file as unknown as File));

    if (!isCurrentPhoto && video && typeof video.webkitShowPlaybackTargetPicker === "function") {
      try {
        setCastStatus("connecting");
        video.webkitShowPlaybackTargetPicker();
        return;
      } catch {
        setCastStatus("idle");
        setCastErrorMsg("AirPlay picker could not open in this window.");
        setShowCastDashboard(true);
        return;
      }
    }

    setCastStatus("idle");
    setCastErrorMsg(
      isCurrentPhoto
        ? "Direct AirPlay video streaming works on videos in Safari. To mirror photos and your timeline, use AirPlay Screen Mirroring on macOS or iOS."
        : "Native AirPlay uses Apple's built-in picker in Safari on macOS and iOS (no extra licensing needed). On Chrome, Edge, or Windows, use Cast or Windows Wireless Display (Win + K).",
    );
    setShowCastDashboard(true);
  };

  const handleDisconnectCast = () => {
    const video = videoRef.current as
      | (HTMLVideoElement & {
          remote?: {
            state: string;
            prompt: () => Promise<void>;
          };
        })
      | null;
    if (castServiceType === "Chromecast" && video?.remote?.state === "connected") {
      video.remote.prompt().catch(() => {});
    }
    setCastStatus("idle");
    setCurrentCastDevice("");
    setCastErrorMsg("");
    setShowCastDashboard(false);
  };

  // The picture in the card above the mouse. It comes before all background work, and only the
  // newest position is decoded: places the mouse has already left are skipped.
  const hoverPreviewRef = useRef<ScrubPreview | null>(null);
  if (!hoverPreviewRef.current) {
    hoverPreviewRef.current = new ScrubPreview((clipId) => {
      const video = hoverStateRef.current?.video;
      if (video?.id !== clipId) return;
      hoverPreviewRef.current?.uncover();
      requestImmediateHoverThumbnailRef.current(video);
    });
  }
  const hoverPreview = hoverPreviewRef.current;
  const attachHoverPreview = useCallback((el: HTMLDivElement | null) => hoverPreview.attach(el), [hoverPreview]);
  const isHoverPreviewShown = hoverState !== null && scrubState === null;
  useEffect(() => {
    if (!isHoverPreviewShown || !hoverState?.video) return;
    const video = hoverState.video;
    const clipSec = Math.max(0, (hoverState.time - video.startTime) / 1000);
    hoverPreview.request({
      clipId: video.id,
      file: video.file as unknown as File,
      isPhoto: isPhoto(video.file as unknown as File),
      sec: ((video as any).flagStartOffsetSec || 0) + clipSec,
      fraction: video.duration > 0 ? clipSec / video.duration : 0,
      rotation: 0,
      filmstripUrl: getBlockFilmstrip(video),
      thumbnailUrl: getBlockThumbnail(video),
    });
    markUiActivity(600);
    const keepFirst = setInterval(() => {
      if (!hoverPreview.isIdle) markUiActivity(600);
    }, 300);
    return () => clearInterval(keepFirst);
  }, [hoverState, isHoverPreviewShown, hoverPreview]);
  useEffect(() => {
    if (isHoverPreviewShown) return;
    hoverPreview.hide();
    const closeFiles = setTimeout(() => hoverPreview.release(), 1500);
    return () => clearTimeout(closeFiles);
  }, [isHoverPreviewShown, hoverPreview]);
  useEffect(() => () => hoverPreview.release(), [hoverPreview]);

  // Manage main video loading and source switching
  useEffect(() => {
    let probeDelayTimer: ReturnType<typeof setTimeout> | null = null;
    if (pendingJumpRef.current || scrubHeldVideo) {
      return;
    }
    if (activeVideo) {
      const isPhotoMode = isPhoto(activeVideo.file as unknown as File);
      if (
        currentVideoIdRef.current !== activeVideo.id ||
        (!isPhotoMode && videoRef.current && !videoRef.current.src)
      ) {
        // Source changed
        currentVideoIdRef.current = activeVideo.id;
        setCodecWarning(false); // Reset warning on new video
        setStreamHealthWarning(null);
        setWebglSurfaceBypassed(false);
        streamRetryAttemptRef.current = { videoId: activeVideo.id, attempt: 0 };
        hasVerifiedVideoFramesRef.current = false;
        zeroFrameCheckStartRef.current = { videoId: activeVideo.id, mediaTime: -1, wallTime: 0 };
        if (streamVerifyTimerRef.current) {
          clearTimeout(streamVerifyTimerRef.current);
          streamVerifyTimerRef.current = null;
        }

        if (!isPhotoMode) {
          const probeVidId = activeVideo.id;
          const probeFile = activeVideo.file;
          const probeName = activeVideo.name;
          const scheduleStreamProbe = (delayMs: number) => {
            probeDelayTimer = setTimeout(() => {
              if (currentVideoIdRef.current !== probeVidId) return;
              if (scrubStateRef.current !== null || isWheelScrubbingActiveRef.current || isUiBusy() || isMouseMoving()) {
                scheduleStreamProbe(Math.max(120, getMouseIdleRemainingMs() + 40));
                return;
              }
              if (activeVideo.isYouTube && !activeVideo.youtubeCachedPath) {
                return;
              }
              if (
                isSteamDashVideo(activeVideo) &&
                !activeVideo.steamDashCachedPath &&
                !(activeVideo.file as any)?.__steamDashCachedPath
              ) {
                return;
              }
              probeVideoStreamInfo(probeFile)
                .then((probe) => {
                  if (currentVideoIdRef.current !== probeVidId) return;
                  activeStreamProbeRef.current = { videoId: probeVidId, probe };
                  setStreamProbeInfo(probe);
                  if (probe) {
                    reportAdvancedDiagnostic(
                      "INFO",
                      "STREAM",
                      `[STREAM-PROBE] "${probeName}": ${probe.summary}`,
                    );
                  }
                })
                .catch(() => {});
            }, delayMs);
          };
          scheduleStreamProbe(520);

          try {
            const el1 = videoRef1.current;
            const el2 = videoRef2.current;
            const preloadedEl =
              el1?.dataset.videoId === activeVideo.id && el1.src && !el1.error
                ? el1
                : el2?.dataset.videoId === activeVideo.id && el2.src && !el2.error
                ? el2
                : null;

            if (preloadedEl) {
              // Next clip was already pre-buffered in the inactive <video> element — swap immediately without reloading!
              const targetIdx = preloadedEl === el1 ? 1 : 2;
              const attachedYtAudio = activeVideo.isYouTube
                ? ((activeVideo.file as any)?.__youtubeAudioProxyUrl as string | undefined) || null
                : null;
              if (activeVideo.isYouTube) {
                setExtractedAudioUrl(attachedYtAudio);
              }
              setMissingFileError(null);
              if (targetIdx !== activeVideoIndex) {
                activeVideoIndexRef.current = targetIdx;
                setActiveVideoIndex(targetIdx);
                const oldEl = targetIdx === 1 ? el2 : el1;
                if (oldEl) {
                  oldEl.pause();
                  oldEl.muted = true;
                }
              }
              preloadedEl.muted = Boolean(attachedYtAudio) || volume === 0;
              preloadedEl.volume = volume;
              preloadedEl.playbackRate = playbackRate;
              if (isPlayingRef.current && preloadedEl.readyState >= 2 && preloadedEl.paused) {
                preloadedEl.play().catch(() => {});
              }
              reportAdvancedDiagnostic("INFO", "BUFFER", `[PREBUFFER-HIT] Instant swap to pre-buffered video "${activeVideo.name}" on videoRef${targetIdx} (readyState=${preloadedEl.readyState}).`);
            } else {
              const newUrl = createPlayableMediaUrl(activeVideo.file);
              if (!newUrl) {
                if (activeVideo.isYouTube || isSteamDashVideo(activeVideo)) {
                  // Clear any previous clip's stale/errored <video> source so it cannot trigger false err=4 skips while resolving/remuxing
                  for (const staleEl of [el1, el2]) {
                    if (staleEl && (staleEl.dataset.videoId !== activeVideo.id || staleEl.error)) {
                      staleEl.pause();
                      staleEl.removeAttribute("src");
                      delete staleEl.dataset.videoId;
                      delete staleEl.dataset.corsFallback;
                      staleEl.load();
                    }
                  }
                  if (activeVideo.isYouTube) {
                    setExtractedAudioUrl(null);
                  }
                  setMissingFileError(null);
                  return;
                }
                setMissingFileError({
                  video: activeVideo,
                  message: `File "${activeVideo.name}" is inaccessible or missing.`,
                });
                return;
              }
              setMissingFileError(null);

              const activeEl =
                activeVideoIndex === 1 ? videoRef1.current : videoRef2.current;
              const inactiveEl =
                activeVideoIndex === 1 ? videoRef2.current : videoRef1.current;
              const inactiveIndex = activeVideoIndex === 1 ? 2 : 1;

              if (activeEl && activeEl.src && activeEl.readyState >= 1) {
                activeEl.pause();

                if (inactiveIndex === 1) {
                  if (objectUrl1Ref.current)
                    revokePlayableMediaUrl(objectUrl1Ref.current);
                  objectUrl1Ref.current = newUrl;
                } else {
                  if (objectUrl2Ref.current)
                    revokePlayableMediaUrl(objectUrl2Ref.current);
                  objectUrl2Ref.current = newUrl;
                }

                if (inactiveEl) {
                  inactiveEl.dataset.videoId = activeVideo.id;
                  delete inactiveEl.dataset.corsFallback;
                  applyMediaCorsForUrl(inactiveEl, newUrl);
                  inactiveEl.preload = "auto";
                  inactiveEl.src = newUrl;
                  inactiveEl.load();
                  reportAdvancedDiagnostic("INFO", "BUFFER", `[PINGPONG-LOAD-INACTIVE] Loading source on videoRef${inactiveIndex} for active item "${activeVideo.name}" (${activeVideo.id}). ActiveIndex is videoRef${activeVideoIndex}.`);
                }
              } else {
                if (activeVideoIndex === 1) {
                  if (objectUrl1Ref.current)
                    revokePlayableMediaUrl(objectUrl1Ref.current);
                  objectUrl1Ref.current = newUrl;
                } else {
                  if (objectUrl2Ref.current)
                    revokePlayableMediaUrl(objectUrl2Ref.current);
                  objectUrl2Ref.current = newUrl;
                }

                if (activeEl) {
                  activeEl.dataset.videoId = activeVideo.id;
                  delete activeEl.dataset.corsFallback;
                  applyMediaCorsForUrl(activeEl, newUrl);
                  activeEl.preload = "auto";
                  activeEl.src = newUrl;
                  activeEl.load();
                  reportAdvancedDiagnostic("INFO", "BUFFER", `[PINGPONG-LOAD-ACTIVE] Loading source directly on active videoRef${activeVideoIndex} for item "${activeVideo.name}" (${activeVideo.id}).`);
                }
              }
            }
          } catch (err: any) {
            setMissingFileError({
              video: activeVideo,
              message: `Failed to open "${activeVideo.name}". If this file was renamed or moved, you can locate it manually.`,
            });
          }
        } else {
          setStreamProbeInfo(null);
          if (videoRef1.current && !videoRef1.current.paused) videoRef1.current.pause();
          if (videoRef2.current && !videoRef2.current.paused) videoRef2.current.pause();
          reportAdvancedDiagnostic("INFO", "PHOTO", `[PHOTO-ACTIVE] Active item is photo "${activeVideo.name}" (${activeVideo.id}). Paused videoRef1 and videoRef2 elements.`);
        }
      }
    } else {
      // In a gap
      currentVideoIdRef.current = null;
      clearWheelSeekQueue();
      setCodecWarning(false);
      setStreamHealthWarning(null);
      setStreamProbeInfo(null);
      setWebglSurfaceBypassed(false);
      if (streamVerifyTimerRef.current) {
        clearTimeout(streamVerifyTimerRef.current);
        streamVerifyTimerRef.current = null;
      }

      if (objectUrl1Ref.current) {
        revokePlayableMediaUrl(objectUrl1Ref.current);
        objectUrl1Ref.current = null;
      }
      if (objectUrl2Ref.current) {
        revokePlayableMediaUrl(objectUrl2Ref.current);
        objectUrl2Ref.current = null;
      }

      if (videoRef1.current) {
        videoRef1.current.removeAttribute("src");
        videoRef1.current.load();
      }
      if (videoRef2.current) {
        videoRef2.current.removeAttribute("src");
        videoRef2.current.load();
      }
    }
    return () => {
      if (probeDelayTimer) clearTimeout(probeDelayTimer);
    };
  }, [activeVideo, activeVideoIndex, clearWheelSeekQueue, volume, playbackRate, videoLoadRequest, scrubHeldVideo]);

  // Uncover the player once it shows the picked clip by itself.
  useEffect(() => {
    if (scrubHeldVideo) return;
    if (!scrubPreview.isVisible) {
      if (scrubState === null) scrubPreview.release();
      return;
    }
    const startedAt = performance.now();
    let frame = 0;
    let readyFrames = 0;
    const check = () => {
      const video = activeVideoRef.current;
      let ready = false;
      if (video && isPhoto(video.file as unknown as File)) {
        const img = photoImgRef.current;
        ready = Boolean(img && img.complete && img.naturalWidth > 0);
      } else if (video) {
        const el = videoRef.current;
        ready = Boolean(el && el.dataset.videoId === video.id && el.readyState >= 2 && !el.seeking);
      }
      readyFrames = ready ? readyFrames + 1 : 0;
      // One extra frame, because the browser needs it to put the picture on screen. A clip that
      // cannot be opened must not stay covered by an old picture.
      const gaveUp = scrubStateRef.current === null && performance.now() - startedAt > 5000;
      if (readyFrames >= 3 || gaveUp || missingFileError || codecWarning || !video) {
        if (scrubStateRef.current === null) scrubPreview.release();
        else scrubPreview.hide();
        return;
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [scrubHeldVideo, activeVideo?.id, scrubState === null, missingFileError, codecWarning, scrubPreview]);

  // YouTube Stream Resolution, .vtt Captions, Chapters & SponsorBlock Loader
  useEffect(() => {
    ytSkippedSegUuidsRef.current.clear();
    setYtChapterMenuOpen(false);

    if (!isActive || !activeVideo || !activeVideo.isYouTube || !activeVideo.youtubeVideoId) {
      setYtResolvingSynced(false);
      setYtErrorSynced(null);
      setYtChapters([]);
      setYtSponsorSegments([]);
      return;
    }

    let cancelled = false;
    const targetVideo = activeVideo;
    const ytId = targetVideo.youtubeVideoId!;
    const ytSettings = getYouTubeSettings();
    const isFlagSeg =
      (targetVideo as any)?.flagId !== undefined ||
      (targetVideo as any)?.flagStartOffsetSec !== undefined;

    setYtErrorSynced(null);
    setYtChapters(targetVideo.youtubeChapters || []);
    setYtSponsorSegments([]);

    // 1. Subtitles (.vtt sidecar via yt-dlp)
    void fetchYouTubeSubtitlesAsTracks(ytId).then((tracks) => {
      if (cancelled || currentVideoIdRef.current !== targetVideo.id || tracks.length === 0) return;
      setSubtitleTracks((prev) => {
        const keep = prev.filter((t) => !t.id.startsWith(`yt_sub_${ytId}_`));
        return [...keep, ...tracks];
      });
      setActiveSubtitleTrackId((prevId) => {
        if (prevId && prevId.startsWith("imported:")) return prevId;
        const pref = subtitleSettings.preferredLanguage.toLowerCase();
        const preferred =
          tracks.find((t) => t.language.toLowerCase().includes(pref) && !t.label.includes("Auto")) ||
          tracks.find((t) => t.language.toLowerCase().includes(pref)) ||
          tracks.find((t) => t.isDefault) ||
          tracks[0];
        return preferred ? preferred.id : prevId;
      });
    });

    // 2. SponsorBlock Segments
    if (ytSettings.sponsorBlockEnabled) {
      void fetchSponsorBlockSegments(ytId, ytSettings.sponsorBlockCategories).then((segs) => {
        if (!cancelled && currentVideoIdRef.current === targetVideo.id) {
          setYtSponsorSegments(segs);
        }
      });
    }

    // Helper to restore saved YouTube resume position once metadata loads
    const applyResumeIfNeeded = (videoEl: HTMLVideoElement) => {
      if (isFlagSeg) return;
      if (ytResumeRestoredIdsRef.current.has(targetVideo.id)) return;
      const prog = getYouTubeVideoProgress(ytId);
      if (!prog || prog.watched || prog.positionSec < 5) return;
      ytResumeRestoredIdsRef.current.add(targetVideo.id);
      const applySeek = () => {
        if (cancelled || currentVideoIdRef.current !== targetVideo.id) return;
        const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : targetVideo.duration || 0;
        if (prog.positionSec < Math.max(0, dur - 5)) {
          videoEl.currentTime = prog.positionSec;
          const nextTs = targetVideo.startTime + prog.positionSec * 1000;
          currentTimestampRef.current = nextTs;
          setCurrentTimestamp(nextTs);
          setGlobalFocusTime(nextTs);
        }
      };
      if (videoEl.readyState >= 1) {
        applySeek();
      } else {
        videoEl.addEventListener("loadedmetadata", applySeek, { once: true });
      }
    };

    // 3. Cached local MP4 or On-Demand yt-dlp Proxy URL
    const useCachedLocal = Boolean(
      ytSettings.preferCachedLocal &&
        (targetVideo.youtubeCachedPath || (targetVideo.file as any)?.__tauriPath),
    );

    if (useCachedLocal) {
      setYtResolvingSynced(false);
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      if (activeEl) applyResumeIfNeeded(activeEl);
      return () => {
        cancelled = true;
      };
    }

    const el1 = videoRef1.current;
    const el2 = videoRef2.current;
    const matchingEl =
      el1?.dataset.videoId === targetVideo.id && el1.src && !el1.error
        ? el1
        : el2?.dataset.videoId === targetVideo.id && el2.src && !el2.error
          ? el2
          : null;
    const hadElementErrorForItem = Boolean(
      (el1?.dataset.videoId === targetVideo.id && el1.error) ||
        (el2?.dataset.videoId === targetVideo.id && el2.error),
    );

    const alreadyAttachedProxy = (targetVideo.file as any)?.__youtubeProxyUrl as string | undefined;
    const alreadyAttachedAudioProxy =
      ((targetVideo.file as any)?.__youtubeAudioProxyUrl as string | undefined) || null;
    const isVideoSwitch = ytLastVideoIdRef.current !== activeVideo.id;
    ytLastVideoIdRef.current = activeVideo.id;
    const effectiveForceRefresh = !isVideoSwitch && (ytRetryNonce > 0 || hadElementErrorForItem);
    if (isVideoSwitch && ytRetryNonce > 0) {
      setYtRetryNonce(0);
    }

    if (alreadyAttachedProxy && !effectiveForceRefresh && !hadElementErrorForItem) {
      setYtResolvingSynced(false);
      setExtractedAudioUrl(alreadyAttachedAudioProxy);
      if (matchingEl) {
        applyResumeIfNeeded(matchingEl);
        return () => {
          cancelled = true;
        };
      }
    }

    if (hadElementErrorForItem || effectiveForceRefresh) {
      delete (targetVideo.file as any).__youtubeProxyUrl;
      delete (targetVideo.file as any).__youtubeAudioProxyUrl;
    }

    setYtResolvingSynced(true);
    void resolveYouTubeStream(ytId, { forceRefresh: effectiveForceRefresh || hadElementErrorForItem })
      .then((resolved) => {
        if (cancelled || currentVideoIdRef.current !== targetVideo.id) return;
        setYtResolvingSynced(false);
        if (!resolved?.proxyUrl) {
          setYtErrorSynced("Unable to resolve YouTube stream.");
          return;
        }

        (targetVideo.file as any).__youtubeProxyUrl = resolved.proxyUrl;
        (targetVideo.file as any).__youtubeAudioProxyUrl = resolved.audioProxyUrl || null;
        setExtractedAudioUrl(resolved.audioProxyUrl || null);
        if (resolved.chapters?.length > 0) {
          targetVideo.youtubeChapters = resolved.chapters;
          setYtChapters(resolved.chapters);
        }
        if (resolved.durationSec > 0 && Math.abs((targetVideo.duration || 0) - resolved.durationSec) > 1) {
          targetVideo.duration = resolved.durationSec;
          targetVideo.refined = true;
          window.dispatchEvent(
            new CustomEvent("duration-refined", {
              detail: { id: targetVideo.id, duration: resolved.durationSec, video: targetVideo },
            }),
          );
        }
        if (resolved.title && /^YouTube(\sVideo)?\s*\(/i.test(targetVideo.name)) {
          targetVideo.name = resolved.title;
        }

        const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
        if (activeEl) {
          setMissingFileError(null);
          activeEl.dataset.videoId = targetVideo.id;
          delete activeEl.dataset.corsFallback;
          delete activeEl.dataset.ytRefreshedOnce;
          delete activeEl.dataset.ytRetryCount;
          applyMediaCorsForUrl(activeEl, resolved.proxyUrl);
          activeEl.preload = "auto";
          activeEl.src = resolved.proxyUrl;
          activeEl.volume = volumeRef.current;
          activeEl.muted = Boolean(resolved.audioProxyUrl) || volumeRef.current === 0;
          activeEl.playbackRate = playbackRateRef.current;
          activeEl.load();
          applyResumeIfNeeded(activeEl);
          if (isPlayingRef.current) {
            activeEl.addEventListener(
              "canplay",
              () => {
                if (!cancelled && isPlayingRef.current && currentVideoIdRef.current === targetVideo.id) {
                  activeEl.play().catch(() => {});
                }
              },
              { once: true },
            );
          }
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        setYtResolvingSynced(false);
        setYtErrorSynced(err?.message || "Failed to resolve YouTube stream.");
      });

    return () => {
      cancelled = true;
    };
  }, [
    isActive,
    activeVideo?.id,
    activeVideo?.youtubeVideoId,
    activeVideo?.youtubeCachedPath,
    ytRetryNonce,
    subtitleSettings.preferredLanguage,
  ]);

  // Lazy on-demand FFmpeg remux for Steam Game Recording (MPEG-DASH .m4s / session.mpd) bundles
  useEffect(() => {
    if (!isActive || !activeVideo || !isSteamDashVideo(activeVideo)) {
      setSteamDashRemuxing(false);
      return;
    }

    const targetVideo = activeVideo;
    const cachedPath =
      targetVideo.steamDashCachedPath ||
      ((targetVideo.file as any)?.__steamDashCachedPath as string | undefined);
    if (cachedPath) {
      setSteamDashRemuxing(false);
      return;
    }

    const folderPath =
      targetVideo.steamDashFolderPath ||
      ((targetVideo.file as any)?.__steamDashFolderPath as string | undefined) ||
      ((targetVideo.file as any)?.__tauriPath as string | undefined);

    if (!folderPath || !isTauriDesktop()) {
      setSteamDashRemuxing(false);
      setMissingFileError({
        video: targetVideo,
        message: "Steam Game Recordings require the desktop app (bundled FFmpeg) to remux MPEG-DASH chunks for playback.",
      });
      return;
    }

    let cancelled = false;
    setMissingFileError(null);
    setSteamDashRemuxing(true);

    void remuxSteamDashSegment({ folderPath, fullSession: true })
      .then((res) => {
        if (cancelled || currentVideoIdRef.current !== targetVideo.id) return;
        setSteamDashRemuxing(false);
        if (!res?.cachedPath) {
          setMissingFileError({
            video: targetVideo,
            message: "FFmpeg did not produce a playable MP4 from this Steam Recording folder.",
          });
          return;
        }

        targetVideo.steamDashCachedPath = res.cachedPath;
        (targetVideo.file as any).__steamDashCachedPath = res.cachedPath;
        if (res.durationSec > 0 && (!targetVideo.refined || Math.abs((targetVideo.duration || 0) - res.durationSec) > 1)) {
          targetVideo.duration = res.durationSec;
          targetVideo.refined = true;
          window.dispatchEvent(
            new CustomEvent("duration-refined", {
              detail: { id: targetVideo.id, duration: res.durationSec, video: targetVideo },
            }),
          );
        }

        const playableUrl = convertNativeFileSrc(res.cachedPath);
        const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
        if (activeEl) {
          setMissingFileError(null);
          activeEl.dataset.videoId = targetVideo.id;
          delete activeEl.dataset.corsFallback;
          applyMediaCorsForUrl(activeEl, playableUrl);
          activeEl.preload = "auto";
          activeEl.src = playableUrl;
          activeEl.volume = volumeRef.current;
          activeEl.muted = volumeRef.current === 0;
          activeEl.playbackRate = playbackRateRef.current;
          activeEl.load();
          if (isPlayingRef.current) {
            activeEl.addEventListener(
              "canplay",
              () => {
                if (!cancelled && isPlayingRef.current && currentVideoIdRef.current === targetVideo.id) {
                  activeEl.play().catch(() => {});
                }
              },
              { once: true },
            );
          }
        }
      })
      .catch((err: any) => {
        if (cancelled || currentVideoIdRef.current !== targetVideo.id) return;
        setSteamDashRemuxing(false);
        setMissingFileError({
          video: targetVideo,
          message:
            err?.message ||
            "Unable to remux this Steam Recording. The folder may have been moved or older background chunks may have been rotated by Steam.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    isActive,
    activeVideo?.id,
    activeVideo?.steamDashFolderPath,
    activeVideo?.steamDashCachedPath,
  ]);

  // YouTube Watch Progress Auto-Save + SponsorBlock Auto-Skip Loop
  useEffect(() => {
    if (!isActive || !activeVideo || !activeVideo.isYouTube || !activeVideo.youtubeVideoId) return;
    const ytId = activeVideo.youtubeVideoId;
    const isFlagSeg =
      (activeVideo as any)?.flagId !== undefined ||
      (activeVideo as any)?.flagStartOffsetSec !== undefined;

    const timer = window.setInterval(() => {
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      if (!activeEl || activeEl.dataset.videoId !== activeVideo.id || activeEl.readyState < 1) return;
      const curSec = activeEl.currentTime;
      const durSec = Number.isFinite(activeEl.duration) && activeEl.duration > 0
        ? activeEl.duration
        : activeVideo.duration || 0;

      // SponsorBlock Auto-Skip
      const ytCfg = getYouTubeSettings();
      if (
        !isFlagSeg &&
        isPlayingRef.current &&
        ytCfg.sponsorBlockEnabled &&
        ytCfg.sponsorBlockAutoSkip &&
        ytSponsorSegments.length > 0
      ) {
        const hit = ytSponsorSegments.find(
          (s) =>
            !ytSkippedSegUuidsRef.current.has(s.uuid) &&
            curSec >= s.startSec + 0.12 &&
            curSec < s.endSec - 0.35,
        );
        if (hit) {
          ytSkippedSegUuidsRef.current.add(hit.uuid);
          const jumpTo = Math.min(durSec > 0 ? durSec - 0.1 : hit.endSec, hit.endSec);
          activeEl.currentTime = jumpTo;
          const nextTs = activeVideo.startTime + jumpTo * 1000;
          currentTimestampRef.current = nextTs;
          setCurrentTimestamp(nextTs);
          setGlobalFocusTime(nextTs);
          const meta = SPONSORBLOCK_CATEGORY_META[hit.category];
          showAppToast(
            `Skipped ${meta?.label || hit.category} (${Math.round(hit.endSec - hit.startSec)}s)`,
            "info",
          );
          return;
        }
      }

      // Persist per-videoId watch progress every ~2s delta
      if (
        !isFlagSeg &&
        (ytLastSavedPosRef.current.videoId !== ytId ||
          Math.abs(curSec - ytLastSavedPosRef.current.sec) >= 2)
      ) {
        ytLastSavedPosRef.current = { videoId: ytId, sec: curSec };
        updateYouTubeVideoProgress(ytId, curSec, durSec);
      }
    }, 250);

    return () => {
      window.clearInterval(timer);
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      if (activeEl && activeEl.dataset.videoId === activeVideo.id && activeEl.readyState >= 1 && !isFlagSeg) {
        const durSec = Number.isFinite(activeEl.duration) && activeEl.duration > 0
          ? activeEl.duration
          : activeVideo.duration || 0;
        updateYouTubeVideoProgress(ytId, activeEl.currentTime, durSec);
      }
    };
  }, [isActive, activeVideo?.id, activeVideo?.youtubeVideoId, ytSponsorSegments]);

  const effectiveLiquidFlowFps = useMemo(() => {
    if (!perfSettings.liquidFlowEnabled) return null;
    if (!isTauriEnvironment()) return null;
    const hz = detectedRefreshRateHz ?? getStoredDetectedRefreshRateHz();
    const eff = getEffectiveTargetFps(perfSettings, true, hz);
    if (!eff || eff <= 0) return null;
    return Math.max(24, Math.min(240, Math.round(eff)));
  }, [perfSettings, detectedRefreshRateHz]);

  playbackRateRef.current = playbackRate;
  volumeRef.current = volume;

  // LiquidFlow optical-flow synthesis pipeline for Tauri desktop builds
  useEffect(() => {
    const prevApplied = liquidFlowAppliedRef.current;

    if (!isTauriEnvironment()) {
      setLiquidFlowJob(null);
      setLiquidFlowFallbackReason(null);
      liquidFlowAppliedRef.current = null;
      setLiquidFlowApplied(null);
      return;
    }

    const isBypassedToOriginal = Boolean(
      activeVideo && rifeOriginalBypassedIds[activeVideo.id],
    );

    if (
      !activeVideo ||
      isPhoto(activeVideo.file as unknown as File) ||
      !perfSettings.liquidFlowEnabled ||
      perfSettings.liquidFlowMethod !== "rife" ||
      !effectiveLiquidFlowFps ||
      isBypassedToOriginal
    ) {
      setLiquidFlowJob(null);
      setLiquidFlowFallbackReason(null);
      if (
        prevApplied &&
        activeVideo &&
        prevApplied.videoId === activeVideo.id &&
        !isPhoto(activeVideo.file as unknown as File)
      ) {
        // Restore native source when LiquidFlow is turned off or set to Source (Native)
        const nativeUrl = createPlayableMediaUrl(activeVideo.file);
        const el1 = videoRef1.current;
        const el2 = videoRef2.current;
        const targetEl =
          el1?.dataset.videoId === activeVideo.id
            ? el1
            : el2?.dataset.videoId === activeVideo.id
              ? el2
              : null;
        if (nativeUrl && targetEl) {
          const resumeTime = targetEl.currentTime || 0;
          const wasPlaying = !targetEl.paused || isPlayingRef.current;
          if (targetEl === el1) {
            if (objectUrl1Ref.current) revokePlayableMediaUrl(objectUrl1Ref.current);
            objectUrl1Ref.current = nativeUrl;
          } else {
            if (objectUrl2Ref.current) revokePlayableMediaUrl(objectUrl2Ref.current);
            objectUrl2Ref.current = nativeUrl;
          }
          applyMediaCorsForUrl(targetEl, nativeUrl);
          targetEl.preload = "auto";
          targetEl.src = nativeUrl;
          targetEl.addEventListener(
            "loadedmetadata",
            () => {
              if (currentVideoIdRef.current !== activeVideo.id) return;
              if (resumeTime > 0.05 && Number.isFinite(targetEl.duration) && resumeTime < targetEl.duration) {
                targetEl.currentTime = resumeTime;
              }
              targetEl.playbackRate = playbackRateRef.current;
              targetEl.volume = volumeRef.current;
              targetEl.muted = volumeRef.current === 0;
              if (wasPlaying && isPlayingRef.current) {
                targetEl.play().catch(() => {});
              }
            },
            { once: true },
          );
          targetEl.load();
        }
      }
      liquidFlowAppliedRef.current = null;
      setLiquidFlowApplied(null);
      return;
    }

    const sourcePath =
      activeVideo.absolutePath ||
      (activeVideo.file as any)?.nativePath ||
      (activeVideo.file as any)?.absolutePath ||
      "";
    if (!sourcePath) {
      setLiquidFlowJob(null);
      setLiquidFlowFallbackReason("Native file path unavailable for RIFE processing.");
      liquidFlowAppliedRef.current = null;
      setLiquidFlowApplied(null);
      return;
    }

    const targetFps = effectiveLiquidFlowFps;
    const gpuIndex = perfSettings.liquidFlowGpuIndex ?? 0;
    const jobKey = `${activeVideo.id}|${targetFps}|${gpuIndex}`;

    if (liquidFlowCancelledKeysRef.current.has(jobKey)) {
      setLiquidFlowJob(null);
      return;
    }

    if (
      prevApplied &&
      prevApplied.videoId === activeVideo.id &&
      prevApplied.targetFps === targetFps &&
      prevApplied.gpuIndex === gpuIndex
    ) {
      return;
    }

    let cancelled = false;
    let inFlight = true;
    let unlistenProgress: (() => void) | null = null;
    let lastLoggedStage = "";

    const applySynthesizedMp4 = (cachedMp4Path: string) => {
      if (cancelled || currentVideoIdRef.current !== activeVideo.id) return;
      if (liquidFlowCancelledKeysRef.current.has(jobKey)) return;

      const playableUrl = convertNativeFileSrc(cachedMp4Path);
      if (!playableUrl) return;

      const el1 = videoRef1.current;
      const el2 = videoRef2.current;
      const preferredEl = activeVideoIndexRef.current === 1 ? el1 : el2;
      const targetEl =
        preferredEl && preferredEl.dataset.videoId === activeVideo.id
          ? preferredEl
          : el1 && el1.dataset.videoId === activeVideo.id
            ? el1
            : el2 && el2.dataset.videoId === activeVideo.id
              ? el2
              : preferredEl;

      if (!targetEl) return;
      const appliedEntry = {
        videoId: activeVideo.id,
        targetFps,
        gpuIndex,
        cachedPath: cachedMp4Path,
      };
      const jobSnap = liquidFlowJobRef.current;
      setCompletedRifeByVideoId((prev) => {
        const existing = prev[activeVideo.id];
        if (
          existing &&
          existing.targetFps === targetFps &&
          existing.cachedPath === cachedMp4Path
        ) {
          return prev;
        }
        return {
          ...prev,
          [activeVideo.id]: {
            targetFps,
            cachedPath: cachedMp4Path,
            sourceFps: jobSnap?.sourceFps,
          },
        };
      });
      if (targetEl.src === playableUrl) {
        liquidFlowAppliedRef.current = appliedEntry;
        setLiquidFlowApplied(appliedEntry);
        setLiquidFlowFallbackReason(null);
        setLiquidFlowJob(null);
        return;
      }

      const resumeTime = targetEl.currentTime || 0;
      const wasPlaying = !targetEl.paused || isPlayingRef.current;

      if (targetEl === el1) {
        if (objectUrl1Ref.current) revokePlayableMediaUrl(objectUrl1Ref.current);
        objectUrl1Ref.current = null;
      } else {
        if (objectUrl2Ref.current) revokePlayableMediaUrl(objectUrl2Ref.current);
        objectUrl2Ref.current = null;
      }

      targetEl.dataset.videoId = activeVideo.id;
      delete targetEl.dataset.corsFallback;
      applyMediaCorsForUrl(targetEl, playableUrl);
      targetEl.preload = "auto";
      targetEl.src = playableUrl;
      targetEl.addEventListener(
        "loadedmetadata",
        () => {
          if (currentVideoIdRef.current !== activeVideo.id) return;
          if (resumeTime > 0.05 && Number.isFinite(targetEl.duration) && resumeTime < targetEl.duration) {
            targetEl.currentTime = resumeTime;
          }
          targetEl.playbackRate = playbackRateRef.current;
          targetEl.volume = volumeRef.current;
          targetEl.muted = volumeRef.current === 0;
          if (wasPlaying && isPlayingRef.current) {
            targetEl.play().catch(() => {});
          }
        },
        { once: true },
      );
      targetEl.load();

      liquidFlowAppliedRef.current = appliedEntry;
      setLiquidFlowApplied(appliedEntry);
      setLiquidFlowFallbackReason(null);
      setLiquidFlowJob(null);
      reportDiagnostic(
        "SUCCESS",
        "LIQUIDFLOW",
        `[LIQUIDFLOW-ACTIVE] Loaded synthesized ${targetFps}Hz clip for "${activeVideo.name}": ${cachedMp4Path}`,
      );
    };

    const cachedKnownPath = liquidFlowCompletedPathsRef.current.get(jobKey);
    if (cachedKnownPath) {
      inFlight = false;
      applySynthesizedMp4(cachedKnownPath);
      return;
    }

    if (lastProgressJobKeyRef.current !== jobKey) {
      lastProgressJobKeyRef.current = jobKey;
      setIsLiquidFlowProgressDismissed(false);
    }

    setLiquidFlowFallbackReason(null);
    setLiquidFlowJob({
      videoId: activeVideo.id,
      targetFps,
      percent: 2,
      stage: "extract",
      message: "Probing video & starting LiquidFlow RIFE worker...",
    });
    reportDiagnostic(
      "INFO",
      "LIQUIDFLOW",
      `[LIQUIDFLOW-START] Target=${targetFps}Hz GPU=${gpuIndex} clip="${activeVideo.name}" path="${sourcePath}"`,
    );

    const normalizedSource = sourcePath.replace(/\\/g, "/").toLowerCase();

    void listenTauriEvent<InterpolationProgressEvent>(
      "interpolation-progress",
      (payload) => {
        if (cancelled) return;
        const evtPath = (payload?.sourcePath || "").replace(/\\/g, "/").toLowerCase();
        if (evtPath && evtPath !== normalizedSource) return;
        const pctRaw =
          typeof payload?.percent === "number"
            ? payload.percent
            : typeof payload?.progress === "number"
              ? payload.progress
              : 0;
        const pct = pctRaw <= 1 && pctRaw > 0 && pctRaw < 1 ? pctRaw * 100 : pctRaw;
        const stageCode = payload?.stage || "extract";
        const messageText =
          payload?.message || payload?.label || payload?.stage || "Synthesizing intermediate frames...";

        if (stageCode && stageCode !== lastLoggedStage) {
          lastLoggedStage = stageCode;
          reportDiagnostic(
            "INFO",
            "LIQUIDFLOW",
            `[LIQUIDFLOW-STAGE:${stageCode.toUpperCase()}] ${Math.round(pct)}%: ${messageText}`,
          );
        }

        setLiquidFlowJob({
          videoId: activeVideo.id,
          targetFps,
          sourceFps: payload?.sourceFps,
          durationSec: payload?.durationSec,
          percent: Math.max(0, Math.min(100, pct)),
          framesDone: payload?.framesDone,
          framesTotal: payload?.framesTotal,
          genFps: payload?.genFps,
          stage: stageCode,
          message: messageText,
        });
      },
    ).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlistenProgress = fn;
      }
    });

    void invokeInterpolateClipFps({
      sourcePath,
      targetFps,
      gpuIndex,
    })
      .then((cachedMp4Path) => {
        inFlight = false;
        if (cancelled) return;
        if (cachedMp4Path) {
          liquidFlowCompletedPathsRef.current.set(jobKey, cachedMp4Path);
          applySynthesizedMp4(cachedMp4Path);
        } else {
          setLiquidFlowJob(null);
        }
      })
      .catch((err: any) => {
        inFlight = false;
        if (cancelled) return;
        const errMsg = err?.message || String(err) || "LiquidFlow synthesis fell back to native playback.";
        reportDiagnostic("WARN", "LIQUIDFLOW", `[LIQUIDFLOW-FALLBACK] ${errMsg}`);
        setLiquidFlowFallbackReason(errMsg);
        setLiquidFlowJob(null);
      });

    return () => {
      cancelled = true;
      if (inFlight) {
        void invokeCancelLiquidFlowJob();
      }
      if (unlistenProgress) {
        unlistenProgress();
      }
    };
  }, [
    activeVideo,
    effectiveLiquidFlowFps,
    perfSettings.liquidFlowEnabled,
    perfSettings.liquidFlowMethod,
    perfSettings.liquidFlowGpuIndex,
    rifeOriginalBypassedIds,
  ]);

  // Broadcast active RIFE job state so the top app header can show a live clickable restore chip
  useEffect(() => {
    const activeJobForClip =
      liquidFlowJob && activeVideo && liquidFlowJob.videoId === activeVideo.id
        ? liquidFlowJob
        : null;
    window.dispatchEvent(
      new CustomEvent("stitch-liquidflow-live-status", {
        detail: {
          job: activeJobForClip,
          dismissed: isLiquidFlowProgressDismissed,
        },
      }),
    );
  }, [liquidFlowJob, activeVideo, isLiquidFlowProgressDismissed]);

  // Keep central Diagnostics TXT snapshot updated with live LiquidFlow playback & synthesis telemetry
  useEffect(() => {
    const isDesktop = isTauriEnvironment();
    const clipName = activeVideo?.name || null;
    const isRifeActive = Boolean(
      liquidFlowApplied && activeVideo && liquidFlowApplied.videoId === activeVideo.id,
    );
    const activeJob =
      liquidFlowJob && activeVideo && liquidFlowJob.videoId === activeVideo.id
        ? liquidFlowJob
        : null;

    let playbackState = "Disabled";
    if (!isDesktop) {
      playbackState = "Browser Mode (Desktop App Required for LiquidFlow)";
    } else if (!perfSettings.liquidFlowEnabled) {
      playbackState = "Disabled (Native Playback)";
    } else if (!effectiveLiquidFlowFps) {
      playbackState = "Standby (Source Native Target)";
    } else if (perfSettings.liquidFlowMethod === "fast") {
      if (fastFlowStats?.error) {
        playbackState = "Fast Optical Flow Fallback (Native)";
      } else if (fastFlowStats?.active) {
        playbackState = `Fast Optical Flow Active (${fastFlowStats.outputFps ?? effectiveLiquidFlowFps} Hz)`;
      } else {
        playbackState = "Fast Optical Flow Standby (Paused/Photo)";
      }
    } else {
      if (isRifeActive) {
        playbackState = `RIFE (Vulkan) Active (${liquidFlowApplied!.targetFps} Hz)`;
      } else if (activeJob) {
        playbackState = `RIFE (Vulkan) Synthesizing (${Math.round(activeJob.percent)}% · ${activeJob.stage})`;
      } else if (liquidFlowFallbackReason) {
        playbackState = "RIFE Fallback (Native)";
      } else {
        playbackState = "RIFE (Vulkan) Standby";
      }
    }

    updateLiquidFlowDiagnosticState({
      playbackState,
      activeMethod: perfSettings.liquidFlowMethod,
      activeClipName: clipName,
      targetFps: effectiveLiquidFlowFps,
      appliedHz: isRifeActive ? liquidFlowApplied!.targetFps : null,
      fastFlowActive: Boolean(fastFlowStats?.active),
      fastFlowOutputFps: fastFlowStats?.outputFps ?? null,
      fastFlowSourceFps: fastFlowStats?.sourceFps ?? null,
      fallbackReason: liquidFlowFallbackReason || fastFlowStats?.error || null,
      rifeJobStage: activeJob?.stage ?? null,
      rifeJobPercent: activeJob ? Math.round(activeJob.percent) : null,
    });
  }, [
    activeVideo,
    perfSettings.liquidFlowEnabled,
    perfSettings.liquidFlowMethod,
    effectiveLiquidFlowFps,
    fastFlowStats,
    liquidFlowApplied,
    liquidFlowJob,
    liquidFlowFallbackReason,
  ]);

  const isRifeSplitCompareActive = Boolean(
    activeVideo &&
      !isPhoto(activeVideo.file as unknown as File) &&
      liquidFlowApplied &&
      liquidFlowApplied.videoId === activeVideo.id &&
      splitScreen.enabled &&
      splitScreen.compareTarget === "liquidflow",
  );

  // Sync hidden native source <video> when comparing Before (Native) vs After (RIFE) in split screen
  useEffect(() => {
    const beforeEl = rifeBeforeVideoRef.current;
    if (!isRifeSplitCompareActive || !activeVideo || !beforeEl) {
      if (beforeEl) {
        try {
          beforeEl.pause();
          beforeEl.removeAttribute("src");
          beforeEl.load();
        } catch {}
      }
      if (rifeBeforeBlobUrlRef.current) {
        revokePlayableMediaUrl(rifeBeforeBlobUrlRef.current);
        rifeBeforeBlobUrlRef.current = null;
      }
      return;
    }

    const nativeUrl = createPlayableMediaUrl(activeVideo.file);
    if (!nativeUrl) return;
    if (rifeBeforeBlobUrlRef.current && rifeBeforeBlobUrlRef.current !== nativeUrl) {
      revokePlayableMediaUrl(rifeBeforeBlobUrlRef.current);
    }
    rifeBeforeBlobUrlRef.current = nativeUrl;

    let cancelled = false;
    const activeEl =
      activeVideoIndex === 1 ? videoRef1.current : videoRef2.current;

    const syncFromActive = (forceSeek = false) => {
      if (cancelled || !beforeEl || !activeEl) return;
      try {
        beforeEl.playbackRate = activeEl.playbackRate || 1;
        if (
          beforeEl.readyState >= 1 &&
          Number.isFinite(activeEl.currentTime) &&
          (forceSeek || Math.abs(beforeEl.currentTime - activeEl.currentTime) > 0.08)
        ) {
          beforeEl.currentTime = activeEl.currentTime;
        }
        if (!activeEl.paused && beforeEl.paused) {
          beforeEl.play().catch(() => {});
        } else if (activeEl.paused && !beforeEl.paused) {
          beforeEl.pause();
        }
      } catch {}
    };

    const onLoadedMeta = () => {
      syncFromActive(true);
      setRifeBeforeReadyTick((t) => t + 1);
    };

    applyMediaCorsForUrl(beforeEl, nativeUrl);
    beforeEl.muted = true;
    beforeEl.preload = "auto";
    beforeEl.src = nativeUrl;
    beforeEl.addEventListener("loadedmetadata", onLoadedMeta, { once: true });
    beforeEl.load();

    const onActivePlay = () => syncFromActive(true);
    const onActivePause = () => syncFromActive(true);
    const onActiveSeeked = () => syncFromActive(true);
    const onActiveRateChange = () => syncFromActive(false);

    if (activeEl) {
      activeEl.addEventListener("play", onActivePlay);
      activeEl.addEventListener("pause", onActivePause);
      activeEl.addEventListener("seeked", onActiveSeeked);
      activeEl.addEventListener("ratechange", onActiveRateChange);
    }

    const syncTimer = window.setInterval(() => syncFromActive(false), 180);

    return () => {
      cancelled = true;
      window.clearInterval(syncTimer);
      beforeEl.removeEventListener("loadedmetadata", onLoadedMeta);
      if (activeEl) {
        activeEl.removeEventListener("play", onActivePlay);
        activeEl.removeEventListener("pause", onActivePause);
        activeEl.removeEventListener("seeked", onActiveSeeked);
        activeEl.removeEventListener("ratechange", onActiveRateChange);
      }
    };
  }, [isRifeSplitCompareActive, activeVideo, activeVideoIndex]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      clearWheelSeekQueue();
      if (objectUrl1Ref.current) revokePlayableMediaUrl(objectUrl1Ref.current);
      if (objectUrl2Ref.current) revokePlayableMediaUrl(objectUrl2Ref.current);
      if (rifeBeforeBlobUrlRef.current) revokePlayableMediaUrl(rifeBeforeBlobUrlRef.current);
    };
  }, [clearWheelSeekQueue]);

  // Sync video position only when paused or actively dragging a scrub bar.
  // Once the user releases the scrubber and playback is active, <video>.currentTime owns timeline progression (one-way sync).
  useEffect(() => {
    if (isWheelScrubbingActiveRef.current) return;
    if (gapHoldRef.current) return;
    if (isPlaying && scrubStateRef.current === null) {
      pendingManualSeekRef.current = false;
      return;
    }
    if (activeVideo && videoRef.current && videoRef.current.readyState >= 1) {
      if (videoRef.current.dataset.videoId !== activeVideo.id) return; // Wait for active index to swap
      if (videoRef.current.seeking && scrubStateRef.current === null) return;
      const isManual = lastManualScrubTimeRef.current !== null || scrubStateRef.current !== null;

      const currentFps = (activeVideo.fps && activeVideo.fps > 0) ? activeVideo.fps : (activeFpsRef.current || 30);
      const frameSec = 1 / currentFps;
      const baseOffset = (activeVideo as any).flagStartOffsetSec || 0;
      const isFlagSegment = (activeVideo as any).flagId !== undefined || baseOffset > 0;
      const tsForSeek = isManual ? currentTimestamp : currentTimestampRef.current;
      const rawDesiredTime = baseOffset + (tsForSeek - activeVideo.startTime) / 1000;
      const effDuration = activeVideo.duration > 0 ? activeVideo.duration : (videoRef.current.duration > 0 ? videoRef.current.duration : 0);
      const minAllowed = isFlagSegment ? baseOffset : 0;
      const maxAllowed = isFlagSegment
        ? (baseOffset + effDuration - 0.02)
        : (effDuration > 0 ? Math.max(0, effDuration - 0.02) : Infinity);

      // Position at +0.45 frame duration so the browser decoder firmly displays this exact frame
      const desiredTime = Math.max(
        minAllowed,
        Math.min(maxAllowed, rawDesiredTime + 0.45 * frameSec),
      );
      const diff = Math.abs(videoRef.current.currentTime - desiredTime);

      if (scrubStateRef.current !== null) {
        // The drag already asked for this position; asking again would restart the decode.
        const wantedSec = pendingDragSeekRef.current?.targetSec ?? videoRef.current.currentTime;
        if (Math.abs(wantedSec - desiredTime) > frameSec) {
          seekVideoInstantOrCoalesce(activeVideo.id, desiredTime);
        }
      } else if (diff > frameSec * 0.5) {
        videoRef.current.currentTime = desiredTime;
      }
      
      if (isManual) {
        pendingManualSeekRef.current = false;
      }
    }
  }, [currentTimestamp, isPlaying, activeVideo, activeVideoIndex]);

  // Handle volume changes (keep <video> muted when companion FFmpeg audio track is active)
  useEffect(() => {
    const mutedForCompanion = useCompanionAudioRef.current;
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = mutedForCompanion || volume === 0;
    }
    if (videoRef1.current && activeVideoIndex === 1) {
      videoRef1.current.volume = volume;
      videoRef1.current.muted = mutedForCompanion || volume === 0;
    }
    if (videoRef2.current && activeVideoIndex === 2) {
      videoRef2.current.volume = volume;
      videoRef2.current.muted = mutedForCompanion || volume === 0;
    }
    if (companionAudioRef.current) {
      companionAudioRef.current.volume = volume;
      companionAudioRef.current.muted = volume === 0;
    }
  }, [volume, activeVideoIndex, isActive, extractedAudioUrl]);

  const swapTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pendingSwapIndexRef = useRef<number | null>(null);

  // Handle swap to make loaded background player active
  const swapToActiveIndex = useCallback(
    (index: number, immediate = false) => {
      if (index !== activeVideoIndexRef.current) {
        // If a swap to this target index is already pending with a timer and not forced immediate,
        // do not cancel and reschedule on every 16ms animation frame!
        if (pendingSwapIndexRef.current === index && swapTimeoutRef.current && !immediate) {
          return;
        }

        if (swapTimeoutRef.current) {
          clearTimeout(swapTimeoutRef.current);
          swapTimeoutRef.current = null;
        }

        const executeSwap = () => {
          pendingSwapIndexRef.current = null;
          swapTimeoutRef.current = null;
          activeVideoIndexRef.current = index as 1 | 2;
          setActiveVideoIndex(index as 1 | 2);
          const curActiveItem = activeVideoRef.current;
          reportAdvancedDiagnostic("INFO", "BUFFER", `[PINGPONG-SWAP] Swapped active video player index -> videoRef${index} for item "${curActiveItem?.name}" (${curActiveItem?.id}).`);

          const oldActiveEl =
            index === 1 ? videoRef2.current : videoRef1.current;
          const newActiveEl =
            index === 1 ? videoRef1.current : videoRef2.current;

          let wasPip = false;
          if (oldActiveEl) {
            if (document.pictureInPictureElement === oldActiveEl) {
              wasPip = true;
            }
            oldActiveEl.pause();
            oldActiveEl.muted = true;
          }
          if (newActiveEl) {
            newActiveEl.muted = volume === 0;
            newActiveEl.volume = volume;
            if (isPlayingRef.current) {
              newActiveEl
                .play()
                .then(() => {
                  if (wasPip) {
                    newActiveEl
                      .requestPictureInPicture()
                      .catch((e) => console.error("Swap PIP error", e));
                  }
                })
                .catch((e) => console.error("Swap play error", e));
            } else {
              if (wasPip) {
                newActiveEl
                  .requestPictureInPicture()
                  .catch((e) => console.error("Swap PIP error", e));
              }
            }
          }
        };

        const oldActiveEl = index === 1 ? videoRef2.current : videoRef1.current;
        const isOldEnded = oldActiveEl
          ? oldActiveEl.ended ||
            (oldActiveEl.duration > 0 &&
              oldActiveEl.currentTime >= oldActiveEl.duration - 0.08)
          : false;

        const isJumpRecent = performance.now() - lastJumpTimeRef.current < 2500;
        if (isOldEnded) {
          if (oldActiveEl) {
            oldActiveEl.pause();
            oldActiveEl.muted = true;
          }
          executeSwap();
        } else if (!immediate && transitionDelay > 0 && isPlayingRef.current && !isJumpRecent) {
          pendingSwapIndexRef.current = index;
          swapTimeoutRef.current = setTimeout(executeSwap, transitionDelay);
        } else {
          executeSwap();
        }
      } else {
        pendingSwapIndexRef.current = null;
      }
    },
    [volume, transitionDelay],
  );

  useEffect(() => {
    return () => {
      if (swapTimeoutRef.current) {
        clearTimeout(swapTimeoutRef.current);
        swapTimeoutRef.current = null;
        pendingSwapIndexRef.current = null;
      }
    };
  }, []);

  const describeVideoElementMetrics = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return null;
    const t = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    let bufferedAheadSec = 0;
    const rangeParts: string[] = [];
    try {
      const b = el.buffered;
      for (let i = 0; i < b.length; i++) {
        const s = b.start(i);
        const e = b.end(i);
        if (i < 4) {
          rangeParts.push(`${s.toFixed(1)}-${e.toFixed(1)}s`);
        }
        if (t >= s - 0.1 && t <= e) {
          bufferedAheadSec = Math.max(bufferedAheadSec, e - t);
        }
      }
      if (b.length > 4) rangeParts.push(`+${b.length - 4}`);
    } catch {
      // ignore
    }
    let totalFrames: number | null = null;
    let droppedFrames: number | null = null;
    let corruptedFrames: number | null = null;
    try {
      if (typeof el.getVideoPlaybackQuality === "function") {
        const q = el.getVideoPlaybackQuality();
        totalFrames = q?.totalVideoFrames ?? null;
        droppedFrames = q?.droppedVideoFrames ?? null;
        corruptedFrames = (q as any)?.corruptedVideoFrames ?? null;
      }
    } catch {
      // ignore
    }
    let srcProtocol: string | null = null;
    let srcUrlSafe: string | null = null;
    try {
      const rawSrc = el.currentSrc || el.src || "";
      if (rawSrc) {
        const match = /^([a-zA-Z0-9+.-]+):/.exec(rawSrc);
        srcProtocol = match ? `${match[1]}:` : "relative";
        if (/^http:\/\/127\.0\.0\.1:/i.test(rawSrc)) {
          srcUrlSafe = rawSrc;
        } else {
          srcUrlSafe = rawSrc.length > 140 ? `${rawSrc.slice(0, 140)}...` : rawSrc;
        }
      }
    } catch {
      srcProtocol = null;
    }
    return {
      videoId: el.dataset.videoId || null,
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : null,
      duration: Number.isFinite(el.duration) ? el.duration : null,
      paused: el.paused,
      readyState: el.readyState,
      networkState: el.networkState,
      bufferedAheadSec,
      bufferedRanges: rangeParts.length > 0 ? rangeParts.join(",") : "empty",
      totalFrames,
      droppedFrames,
      corruptedFrames,
      playbackRate: el.playbackRate,
      videoWidth: el.videoWidth || null,
      videoHeight: el.videoHeight || null,
      muted: el.muted,
      volume: Number.isFinite(el.volume) ? Math.round(el.volume * 100) / 100 : null,
      srcProtocol,
      srcUrlSafe,
      mediaErrorCode: el.error ? el.error.code : null,
      mediaErrorMessage: el.error?.message || null,
      loop: Boolean(el.loop),
      seeking: Boolean(el.seeking),
      ended: Boolean(el.ended),
    };
  }, []);

  useEffect(() => {
    registerPlayerPlaybackDiagnosticsProvider((): PlayerPlaybackDiagnosticsSnapshot => {
      const now = performance.now();
      const curActive = activeVideoRef.current;
      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
      const td = transitionDiagRef.current;
      const wp = webglPresenterStatsRef.current;
      const wc = watchdogCountersRef.current;
      return {
        activeVideoIndex: activeVideoIndexRef.current,
        activeClipName: curActive?.name || null,
        activeClipId: curActive?.id || null,
        isPlaying: isPlayingRef.current,
        isAnyFullscreen: Boolean(isAnyFullscreen),
        isFullscreenPriorityActive: isFullscreenPriorityRef.current,
        scrubBarMode: scrubBarModeDiagRef.current,
        shouldAutoHideControls: shouldAutoHideControlsRef.current,
        shouldHideCursor: shouldHideCursorRef.current,
        wakeLockActive: Boolean(wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released),
        stallCountSession: stallStatsRef.current.count,
        stallRecoveryCountSession: stallStatsRef.current.recoveries,
        lastStallSummary: stallStatsRef.current.lastSummary,
        slowdownCountSession: playbackAnomalyStatsRef.current.slowdowns,
        dropBurstCountSession: playbackAnomalyStatsRef.current.dropBursts,
        lastAnomalySummary: playbackAnomalyStatsRef.current.lastSummary,
        compositorKeepaliveActive: Boolean(compositorKeepaliveRef.current || fsKeepAwakeCanvasRef.current),
        compositorKeepaliveType: fsKeepAwakeCanvasRef.current
          ? perfSettingsRef.current.fullScreenKeepAwake
            ? "fsKeepAwakeBar-alpha0.004"
            : "fsAutoWakeBar-alpha0.004"
          : compositorKeepaliveRef.current
            ? "canvas4x4-rgb-flip"
            : "none",
        compositorKeepaliveFlips: compositorTickRef.current.flips,
        earlyDroopWakeups: wc.earlyDroopWakeups,
        hardReloadsSuppressed: wc.hardReloadsSuppressed,
        hardReloadsExecuted: wc.hardReloadsExecuted,
        controlsHiddenForMs:
          shouldAutoHideControlsRef.current && td.controlsHiddenSinceMs > 0
            ? Math.round(now - td.controlsHiddenSinceMs)
            : 0,
        cursorHiddenForMs:
          shouldHideCursorRef.current && td.cursorHiddenSinceMs > 0
            ? Math.round(now - td.cursorHiddenSinceMs)
            : 0,
        lastMouseMoveAgoMs:
          td.lastMouseMoveWallMs > 0 ? Math.max(0, Math.round(now - td.lastMouseMoveWallMs)) : -1,
        lastTransitionSummary: td.lastSummary,
        expectedVideoFps: getExpectedVideoFps(curActive, activeEl),
        viewportSize: {
          w: typeof window !== "undefined" ? window.innerWidth : 0,
          h: typeof window !== "undefined" ? window.innerHeight : 0,
          dpr: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
          outerW: typeof window !== "undefined" ? window.outerWidth : 0,
          outerH: typeof window !== "undefined" ? window.outerHeight : 0,
        },
        displayEnv: getDisplayEnvSnapshot(),
        loopContext: {
          isRepeatingActiveVideo: Boolean(isRepeatingActiveVideoRef.current),
          nativeLoopActive: Boolean(activeEl?.loop),
          zoomPlaybackMode: zoomPlaybackModeRef.current,
          forceContinuousPlay: Boolean(forceContinuousPlay),
          hasFlagTrim: Boolean(
            curActive &&
              ((curActive as any).flagStartOffsetSec > 0 ||
                (curActive as any).flagEndOffsetSec !== undefined),
          ),
          isNonStitchedMode: Boolean(isNonStitchedModeRef.current),
          autoplayDelaySec: autoplayDelayRef.current,
        },
        webglPresenter: wp
          ? {
              active: wp.active,
              passthroughOnly: wp.passthroughOnly,
              surfaceBypassed: wp.surfaceBypassed,
              forceNativeBypassed: wp.forceNativeBypassed,
              bypassReason: wp.bypassReason,
              texUploads: wp.texUploads,
              vfcUploads: wp.vfcUploads,
              rafFallbackUploads: wp.rafFallbackUploads,
              uploadFps: wglUploadRateRef.current.lastUploadFps,
              uploadP50Ms: wp.uploadP50Ms,
              uploadP95Ms: wp.uploadP95Ms,
              uploadMaxMs: wp.uploadMaxMs,
              uploadSampleCount: wp.uploadSampleCount,
              vfcCallbacks: wp.vfcCallbacks,
              rafDraws: wp.rafDraws,
              passthroughDraws: wp.passthroughDraws,
              heartbeatDraws: wp.heartbeatDraws,
              skippedNeutralReturns: wp.skippedNeutralReturns,
              texSubImageUsed: wp.texSubImageUsed,
              unpackFlipY: wp.unpackFlipY,
              passthroughBackoff:
                Boolean(curActive && passthroughBackoffRef.current.videoId === curActive.id),
              canvasW: wp.canvasW,
              canvasH: wp.canvasH,
              contextLostCount: wp.contextLostCount,
              contextRestoredCount: wp.contextRestoredCount,
              lastUploadAgoMs:
                wp.lastUploadPerfMs > 0 ? Math.max(0, Math.round(now - wp.lastUploadPerfMs)) : null,
              lastDrawAgoMs:
                wp.lastDrawPerfMs > 0 ? Math.max(0, Math.round(now - wp.lastDrawPerfMs)) : null,
              lastDrawSource: wp.lastDrawSource || null,
            }
          : null,
        vfcFrameStats: getVfcFrameStatsSnapshot(),
        liveMetrics: playbackTelemetryRef.current.lastLiveMetrics,
        recentRootCauseSlice: rootCauseSliceRef.current.samples
          .filter((s) => now - s.tMs <= 6000)
          .slice(-8)
          .map((s) => s.line),
        video1: describeVideoElementMetrics(videoRef1.current),
        video2: describeVideoElementMetrics(videoRef2.current),
        youtubeState: curActive
          ? {
              isYouTubeVideo: Boolean(curActive.isYouTube),
              youtubeVideoId: curActive.youtubeVideoId || null,
              resolving: ytStreamResolvingRef.current,
              error: ytStreamErrorRef.current || null,
              companionAudioActive: useCompanionAudioRef.current,
              hasAttachedProxy: Boolean((curActive.file as any)?.__youtubeProxyUrl),
              hasAttachedAudioProxy: Boolean((curActive.file as any)?.__youtubeAudioProxyUrl),
              hasCachedPath: Boolean(curActive.youtubeCachedPath),
            }
          : null,
      };
    });
    return () => registerPlayerPlaybackDiagnosticsProvider(null);
  }, [
    describeVideoElementMetrics,
    forceContinuousPlay,
    getDisplayEnvSnapshot,
    getExpectedVideoFps,
    getVfcFrameStatsSnapshot,
    isAnyFullscreen,
  ]);

  const lastSuspendLogAtRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const handleMediaLifecycleEvent = useCallback(
    (index: 1 | 2, eventName: "waiting" | "stalled" | "suspend" | "pause") => {
      const el = index === 1 ? videoRef1.current : videoRef2.current;
      if (!el) return;
      const isElActive =
        activeVideoIndexRef.current === index &&
        Boolean(activeVideoRef.current?.id) &&
        el.dataset.videoId === activeVideoRef.current?.id;
      const now = performance.now();

      if (eventName === "suspend") {
        if (!isElActive || !isPlayingRef.current) return;
        if (now - lastSuspendLogAtRef.current[index] < 4000) return;
        lastSuspendLogAtRef.current[index] = now;
      }

      const m = describeVideoElementMetrics(el);
      const vis = typeof document !== "undefined" ? document.visibilityState : "unknown";
      const focused = typeof document !== "undefined" && typeof document.hasFocus === "function" ? document.hasFocus() : true;
      const td = transitionDiagRef.current;
      const wp = webglPresenterStatsRef.current;
      const controlsHiddenFor =
        shouldAutoHideControlsRef.current && td.controlsHiddenSinceMs > 0
          ? Math.round(now - td.controlsHiddenSinceMs)
          : 0;
      const cursorHiddenFor =
        shouldHideCursorRef.current && td.cursorHiddenSinceMs > 0
          ? Math.round(now - td.cursorHiddenSinceMs)
          : 0;
      const level = (eventName === "stalled" || eventName === "waiting") && isElActive && isPlayingRef.current
        ? "WARN"
        : "INFO";

      if (isElActive && isPlayingRef.current && (eventName === "waiting" || eventName === "stalled")) {
        setPlaybackBuffering(true, 4500);
      } else if (isElActive && eventName === "pause") {
        setPlaybackBuffering(false);
      }

      if (isElActive || eventName !== "pause") {
        reportAdvancedDiagnostic(
          level,
          "BUFFER",
          `[MEDIA-EVENT:${eventName.toUpperCase()}] videoRef${index} (${isElActive ? "ACTIVE" : "inactive"}, id=${m?.videoId}): t=${m?.currentTime?.toFixed(2)}s, paused=${m?.paused}, ready=${m?.readyState}, net=${m?.networkState}, err=${m?.mediaErrorCode ?? "none"}, bufAhead=${m?.bufferedAheadSec?.toFixed(2)}s, ranges=${m?.bufferedRanges}, frames=${m?.totalFrames}/${m?.droppedFrames}/corrupt=${m?.corruptedFrames ?? "?"}, src=${m?.srcProtocol ?? "?"}, vis=${vis}, focus=${focused}, controlsHidden=${shouldAutoHideControlsRef.current}(${controlsHiddenFor}ms), cursorHidden=${shouldHideCursorRef.current}(${cursorHiddenFor}ms), wgl=${wp ? `${wp.active ? "on" : "off"}${wp.passthroughOnly ? ":pass" : ""}${wp.surfaceBypassed ? ":bypass" : ""}` : "n/a"}, keepaliveFlips=${compositorTickRef.current.flips}`,
        );
      }

      if (
        eventName === "pause" &&
        isElActive &&
        isPlayingRef.current &&
        !gapHoldRef.current &&
        !el.ended &&
        scrubStateRef.current === null &&
        !isWheelScrubbingActiveRef.current &&
        !pendingJumpRef.current &&
        !pendingSwapIndexRef.current &&
        performance.now() >= watchdogBypassPauseUntilRef.current
      ) {
        // Unexpected native pause during active playback — re-resume automatically
        window.setTimeout(() => {
          const curEl = index === 1 ? videoRef1.current : videoRef2.current;
          if (
            curEl &&
            activeVideoIndexRef.current === index &&
            curEl.dataset.videoId === activeVideoRef.current?.id &&
            isPlayingRef.current &&
            !gapHoldRef.current &&
            curEl.paused &&
            !curEl.ended
          ) {
            curEl.play().catch(() => {});
          }
        }, 50);
      }
    },
    [describeVideoElementMetrics],
  );

  const handlePlayingForIndex = useCallback(
    (index: number) => {
      if (index === activeVideoIndex) {
        setPlaybackBuffering(false);
      }
      if (index !== activeVideoIndex) {
        swapToActiveIndex(index);
      }
    },
    [activeVideoIndex, swapToActiveIndex],
  );

  const handleSeekedForIndex = useCallback(
    (index: number) => {
      if (index !== activeVideoIndex) {
        swapToActiveIndex(index);
      }
      const el = index === 1 ? videoRef1.current : videoRef2.current;
      if (el) {
        const activeVidId = el.dataset.videoId || "";
        // Flush any coalesced drag seek target right away
        if (pendingDragSeekRef.current) {
          const dragSeek = pendingDragSeekRef.current;
          pendingDragSeekRef.current = null;
          if (dragSeek.videoId === activeVidId && el.readyState >= 1 && Math.abs(el.currentTime - dragSeek.targetSec) > 0.005) {
            dragSeekStartedAtRef.current = performance.now();
            el.currentTime = dragSeek.targetSec;
            return;
          }
        }

        // Flush latest queued wheel seek immediately without waiting for extra animation frames
        if (wheelSeekQueueRef.current.length > 0) {
          wheelSeekQueueRef.current = wheelSeekQueueRef.current.filter(
            (item) => !item.videoId || item.videoId === activeVidId,
          );
          const nextItem = wheelSeekQueueRef.current.pop();
          wheelSeekQueueRef.current = [];
          if (nextItem && (!nextItem.videoId || activeVidId === nextItem.videoId) && el.readyState >= 1) {
            if (Math.abs(el.currentTime - nextItem.targetSec) > 0.001) {
              el.currentTime = nextItem.targetSec;
              return;
            }
          }
        }
      }
      // If this seek was for a pending jump, mark it cleanly fulfilled on the 1st frame!
      if (pendingVideoSeekRef.current && el && el.dataset.videoId === pendingVideoSeekRef.current.videoId) {
        const shouldPlay = pendingVideoSeekRef.current.autoPlay;
        pendingVideoSeekRef.current = null;
        if (seekVerificationTimerRef.current) {
          clearTimeout(seekVerificationTimerRef.current);
          seekVerificationTimerRef.current = null;
        }
        if (shouldPlay && el.paused && isPlaying) {
          el.play().catch(() => {});
        }
      }
    },
    [activeVideoIndex, swapToActiveIndex, isPlaying],
  );

  const handleResizeForIndex = useCallback((index: number) => {
    const videoEl = index === 1 ? videoRef1.current : videoRef2.current;
    if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      setCodecWarning(false);
      setStreamHealthWarning(null);
    }
  }, []);

  const handleLoadedDataForIndex = useCallback(
    (index: number) => {
      const videoEl = index === 1 ? videoRef1.current : videoRef2.current;
      if (!videoEl) return;
      if (videoEl.dataset.videoId && videoEl.dataset.videoId !== activeVideo?.id) {
        // Inactive pre-buffered next clip finished decoding metadata/first frames — keep silently parked until swap
        videoEl.muted = true;
        if (!videoEl.paused) videoEl.pause();
        return;
      }
      if (videoEl.dataset.videoId === activeVideo?.id) {
        if (index !== activeVideoIndex) {
          swapToActiveIndex(index);
        }
        if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          const q = typeof videoEl.getVideoPlaybackQuality === "function"
            ? videoEl.getVideoPlaybackQuality()
            : null;
          if (!q || q.totalVideoFrames > 0) {
            hasVerifiedVideoFramesRef.current = true;
            setCodecWarning(false);
            setStreamHealthWarning(null);
          } else {
            scheduleDelayedStreamCheck(index as 1 | 2, activeVideo.id);
          }
        } else {
          scheduleDelayedStreamCheck(index as 1 | 2, activeVideo.id);
        }
        if (wheelSeekQueueRef.current.length > 0 && videoEl.readyState >= 1) {
          wheelSeekQueueRef.current = wheelSeekQueueRef.current.filter(
            (item) => !item.videoId || item.videoId === activeVideo?.id,
          );
          const nextWheel = wheelSeekQueueRef.current.pop();
          wheelSeekQueueRef.current = [];
          if (nextWheel) {
            if (Math.abs(videoEl.currentTime - nextWheel.targetSec) > 0.001) {
              videoEl.currentTime = nextWheel.targetSec;
            }
            return;
          }
        }
        if (pendingDragSeekRef.current && pendingDragSeekRef.current.videoId === activeVideo?.id && videoEl.readyState >= 1) {
          const target = pendingDragSeekRef.current.targetSec;
          pendingDragSeekRef.current = null;
          if (Math.abs(videoEl.currentTime - target) > 0.01) {
            videoEl.currentTime = target;
          }
          return;
        }
        if ((scrubStateRef.current !== null || isWheelScrubbingActiveRef.current) && videoEl.readyState >= 1) {
          const curFps = (activeVideo.fps && activeVideo.fps > 0) ? activeVideo.fps : (activeFpsRef.current || 30);
          const baseOffset = (activeVideo as any)?.flagStartOffsetSec || 0;
          const desired = Math.max(0, baseOffset + (currentTimestampRef.current - activeVideo.startTime) / 1000 + 0.45 / curFps);
          if (Math.abs(videoEl.currentTime - desired) > 0.6 / curFps) {
            videoEl.currentTime = desired;
          }
          return;
        }
        const isJumpRecent = (performance.now() - lastJumpTimeRef.current) <= 2500;
        const pendingSeek = isJumpRecent && scrubStateRef.current === null ? pendingVideoSeekRef.current : null;
        if (pendingSeek && pendingSeek.videoId === activeVideo?.id && videoEl.readyState >= 1) {
          // If already applied and playing forward, do NOT re-seek!
          if (pendingSeek.applied && !videoEl.paused && videoEl.currentTime >= pendingSeek.targetTime - 0.05) {
            pendingVideoSeekRef.current = null;
            return;
          }
          let seekTarget = pendingSeek.targetTime;
          if (!pendingSeek.applied && Math.abs(videoEl.currentTime - seekTarget) > 0.08) {
            videoEl.currentTime = seekTarget;
            pendingSeek.applied = true;
          }
        }
      }
    },
    [activeVideo, activeVideoIndex, swapToActiveIndex, scheduleDelayedStreamCheck],
  );

  // Handle loaded metadata (when new video loads)
  const handleLoadedMetadataForIndex = useCallback(
    (index: number) => {
      const videoEl = index === 1 ? videoRef1.current : videoRef2.current;
      if (videoEl) {
        const targetVideoId = videoEl.dataset.videoId;
        const vid =
          allVideos?.find((v) => v.id === targetVideoId) ||
          videos.find((v) => v.id === targetVideoId);
        if (!vid) return;

        // Edge HEVC/DV extensions may defer videoWidth until loadeddata/resize; schedule delayed stream health verification
        if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          setCodecWarning(false);
          setStreamHealthWarning(null);
        } else if (targetVideoId) {
          scheduleDelayedStreamCheck(index as 1 | 2, targetVideoId);
        }

        const vidInSorted = sortedVideos.find((v) => v.id === targetVideoId) || activeVideo;

        const detectedFps = detectFpsFromVideoElement(videoEl);
        if (detectedFps && detectedFps > 0 && detectedFps <= 240) {
          vid.fps = detectedFps;
          if (vidInSorted) vidInSorted.fps = detectedFps;
          if (activeVideo?.id === targetVideoId) {
            setActiveFps(detectedFps);
          }
        } else if (!vid.fps && vid.file) {
          getFastVideoMetadata(vid.file).then((meta) => {
            if (meta.fps) {
              vid.fps = meta.fps;
              if (vidInSorted) vidInSorted.fps = meta.fps;
              if (activeVideo?.id === targetVideoId) {
                setActiveFps(meta.fps);
              }
            }
          }).catch(() => {});
        }

        // Immediately adopt and broadcast true video element duration if unrefined or inaccurate
        // Never overwrite flag segment durations with the full underlying source video file duration!
        const isFlagSegment = (vid as any)?.flagId !== undefined || (vid as any)?.flagStartOffsetSec !== undefined || (vidInSorted as any)?.flagId !== undefined || (vidInSorted as any)?.flagStartOffsetSec !== undefined;
        if (!isFlagSegment && videoEl.duration > 0 && isFinite(videoEl.duration)) {
          const realDur = videoEl.duration;
          if (!vid.refined || Math.abs(vid.duration - realDur) > 0.5) {
            vid.duration = realDur;
            vid.refined = true;
            if (vidInSorted) {
              vidInSorted.duration = realDur;
              vidInSorted.refined = true;
            }
            updateCachedMetadata(vid.id, { duration: realDur, refined: true });
            window.dispatchEvent(
              new CustomEvent("duration-refined", {
                detail: { id: vid.id, duration: realDur, video: vid },
              }),
            );
          }
        }

        const isPrebufferingNext = targetVideoId !== activeVideo?.id;
        const baseOffset = (vidInSorted as any)?.flagStartOffsetSec || 0;
        if (isPrebufferingNext) {
          if (Math.abs(videoEl.currentTime - baseOffset) > 0.03) {
            videoEl.currentTime = baseOffset;
          }
          videoEl.volume = 0;
          videoEl.muted = true;
          videoEl.playbackRate = playbackRate;
          if (!videoEl.paused) {
            videoEl.pause();
          }
          return;
        }

        // Immediately flush any queued wheel frame seeks targeting this newly loaded clip
        if (wheelSeekQueueRef.current.length > 0) {
          wheelSeekQueueRef.current = wheelSeekQueueRef.current.filter(
            (item) => !item.videoId || item.videoId === targetVideoId,
          );
          const nextWheel = wheelSeekQueueRef.current.pop();
          wheelSeekQueueRef.current = [];
          if (nextWheel) {
            if (Math.abs(videoEl.currentTime - nextWheel.targetSec) > 0.001) {
              videoEl.currentTime = nextWheel.targetSec;
            }
            videoEl.volume = index === activeVideoIndex ? volume : 0;
            videoEl.muted = index === activeVideoIndex ? volume === 0 : true;
            videoEl.playbackRate = playbackRate;
            if (index !== activeVideoIndex) {
              swapToActiveIndex(index);
            }
            return;
          }
        }

        const targetStart = vidInSorted ? vidInSorted.startTime : (vid?.startTime ?? 0);
        const effectiveTimestamp = currentTimestampRef.current;
        
        let desiredTime = baseOffset + Math.max(0, (effectiveTimestamp - targetStart) / 1000);
        const isJumpRecent = (performance.now() - lastJumpTimeRef.current) <= 2500;
        const pendingSeek = isJumpRecent && scrubStateRef.current === null ? pendingVideoSeekRef.current : null;
        if (pendingSeek && pendingSeek.videoId === targetVideoId) {
          desiredTime = pendingSeek.targetTime;
        }

        const effDuration = (vidInSorted?.duration && vidInSorted.duration > 0)
          ? vidInSorted.duration
          : (vid.duration > 0 ? vid.duration : (videoEl.duration > 0 ? videoEl.duration : 0));
        
        let finalDesired = desiredTime;
        if (!isFlagSegment && effDuration > 0 && baseOffset === 0) {
          if (desiredTime >= effDuration) {
            // Video is shorter than requested jump time (cut clip): fail-safe start from 0s!
            finalDesired = 0;
          } else {
            const maxAllowed = Math.max(0, effDuration - 0.15);
            finalDesired = Math.max(0, Math.min(maxAllowed, desiredTime));
          }
        } else if (isFlagSegment) {
          const maxAllowed = baseOffset + effDuration;
          finalDesired = Math.max(baseOffset, Math.min(maxAllowed, desiredTime));
        } else {
          finalDesired = Math.max(0, desiredTime);
        }

        const alreadyPlayingPastTarget = !videoEl.paused && videoEl.readyState >= 2 && videoEl.currentTime >= finalDesired - 0.15;
        if (!alreadyPlayingPastTarget && Math.abs(videoEl.currentTime - finalDesired) > 0.03) {
          videoEl.currentTime = finalDesired;
        }
        if (pendingSeek && pendingSeek.videoId === targetVideoId) {
          pendingSeek.applied = true;
        }
        videoEl.volume = index === activeVideoIndex ? volume : 0;
        videoEl.muted = index === activeVideoIndex ? volume === 0 : true;
        videoEl.playbackRate = playbackRate;

        // If this loaded metadata is for the target activeVideo, make sure this element becomes active!
        const didTriggerSwap = index !== activeVideoIndex && targetVideoId === activeVideo?.id;
        if (didTriggerSwap) {
          swapToActiveIndex(index);
        }
        if (isPlaying && !didTriggerSwap && index === activeVideoIndex && videoEl.paused && !gapHoldRef.current) {
          videoEl.volume = volume;
          videoEl.muted = volume === 0;
          videoEl.play().catch((e) => {
            console.error("Play error", e);
            if (!forceContinuousPlay && !isBeingRecovered(videoEl)) {
              setIsPlaying(false);
            }
          });
        }
      }
    },
    [
      videos,
      allVideos,
      sortedVideos,
      activeVideo,
      isPlaying,
      volume,
      playbackRate,
      activeVideoIndex,
      forceContinuousPlay,
      swapToActiveIndex,
      scheduleDelayedStreamCheck,
    ],
  );

  // Handle Play/Pause explicit changes
  useEffect(() => {
    if (!activeVideo || scrubHeldVideo) return;
    const isPhotoMode = isPhoto(activeVideo.file as unknown as File);
    if (isPhotoMode) return;

    const el1 = videoRef1.current;
    const el2 = videoRef2.current;
    const matchingEl =
      el1?.dataset.videoId === activeVideo.id
        ? el1
        : el2?.dataset.videoId === activeVideo.id
        ? el2
        : null;

    if (matchingEl && matchingEl.readyState >= 1) {
      const matchingIndex = matchingEl === el1 ? 1 : 2;
      if (matchingIndex !== activeVideoIndex) {
        swapToActiveIndex(matchingIndex);
      }

      if (isPlaying) {
        if (matchingEl.paused) {
          matchingEl.play().catch((err) => {
            console.error("Play error on matching video element", err);
            if (!forceContinuousPlay && !isBeingRecovered(matchingEl)) {
              setIsPlaying(false);
            }
          });
        }
      } else {
        if (!matchingEl.paused) {
          matchingEl.pause();
        }
      }
    }
  }, [isPlaying, activeVideo, forceContinuousPlay, activeVideoIndex, swapToActiveIndex, scrubHeldVideo]);

  useEffect(() => {
    if (videoRef.current) {
      if (activeVideo && videoRef.current.dataset.videoId !== activeVideo.id)
        return;
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, activeVideo, activeVideoIndex]);

  // Playback keep-in-view / loop handling for continuous zoom
  useEffect(() => {
    if (continuousZoomStateRef.current && isPlaying && zoomSliderRef.current > 0) {
      const ct = getCurrentContigTimeMs();
      const { startContig, endContig, spanContig } = continuousZoomStateRef.current;

      if (zoomPlaybackMode === "loop" && !isRepeatingActiveVideo) {
        // In Loop mode: repeat playback within the magnified zoom window
        if (ct >= endContig - 40 || ct < startContig - 200) {
          const clampedStartContig = Math.max(0, startContig);
          const startBlock = findContigBlockBinarySearch(clampedStartContig) || continuousMap.blocks[0];
          const loopStartTime = startBlock
            ? startBlock.startTime + Math.max(0, clampedStartContig - startBlock.contigStart)
            : getGlobalTimeFromContig(clampedStartContig);
          if (loopStartTime !== null) {
            if (startBlock) {
              activeVideoRef.current = startBlock;
              setActiveVideoId(startBlock.id);
            }

            const targetOffsetSec = startBlock ? Math.max(0, (loopStartTime - startBlock.startTime) / 1000) : 0;
            setLastManualScrubTime(null);
            currentTimestampRef.current = loopStartTime;
            setCurrentTimestamp(loopStartTime);
            setGlobalFocusTime(loopStartTime);

            if (startBlock) {
              const activeEl = videoRef.current;
              if (activeEl && activeEl.dataset.videoId === startBlock.id && activeEl.readyState >= 1) {
                activeEl.currentTime = targetOffsetSec;
                activeEl.play().catch(() => {});
              } else {
                pendingJumpRef.current = {
                  timestamp: loopStartTime,
                  videoId: startBlock.id,
                  offsetSec: targetOffsetSec,
                  reqId: Date.now() + Math.random(),
                  requestedAt: Date.now(),
                  autoPlay: true,
                  fromSearch: false,
                };
                lastJumpTimeRef.current = performance.now();
                executeJump("zoom-loop-effect");
              }
            }
          }
        }
      } else {
        // In Continuous mode: if playhead approaches within 12% of the right edge or passes outside, pan window forward
        if (ct >= endContig - spanContig * 0.12 || ct < startContig) {
          let newStart = ct - spanContig * 0.35;
          if (newStart < 0) newStart = 0;
          if (newStart + spanContig > continuousMap.totalContig) {
            newStart = Math.max(0, continuousMap.totalContig - spanContig);
          }
          const newEnd = newStart + spanContig;
          const updated = { startContig: newStart, endContig: newEnd, spanContig, centerContig: ct };
          setContinuousZoomState(updated);
          continuousZoomStateRef.current = updated;
        }
      }
    }
  }, [currentTimestamp, isPlaying, isRepeatingActiveVideo, getCurrentContigTimeMs, zoomPlaybackMode, getGlobalTimeFromContig, continuousMap.blocks, executeJump]);

  const lastDiagTickTimeRef = useRef<number>(0);
  const lastDiagActiveIdRef = useRef<string | null>(null);
  const lastDiagTimestampRef = useRef<number>(0);
  const lastPlayRetryTimeRef = useRef<number>(0);
  const compositorKeepaliveRef = useRef<HTMLCanvasElement | null>(null);
  const fsKeepAwakeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fsCompositorWakeRef = useRef<{ active: boolean; highProcTicks: number }>({
    active: false,
    highProcTicks: 0,
  });
  const compositorTickRef = useRef<{ lastMs: number; flip: boolean; flips: number }>({ lastMs: 0, flip: false, flips: 0 });
  const watchdogBypassPauseUntilRef = useRef<number>(0);
  const playbackWatchdogRef = useRef<{
    videoId: string | null;
    lastMediaTime: number;
    lastTotalFrames: number | null;
    lastProgressWallMs: number;
    stallStartWallMs: number;
    seekingStartWallMs: number;
    lastRecoveryWallMs: number;
    recoveryAttempts: number;
    pendingRecoverySeekTarget: number | null;
    recoverySeekIssuedWallMs: number;
    lastPausedGuardMs: number;
  }>({
    videoId: null,
    lastMediaTime: -1,
    lastTotalFrames: null,
    lastProgressWallMs: 0,
    stallStartWallMs: 0,
    seekingStartWallMs: 0,
    lastRecoveryWallMs: 0,
    recoveryAttempts: 0,
    pendingRecoverySeekTarget: null,
    recoverySeekIssuedWallMs: 0,
    lastPausedGuardMs: 0,
  });

  const continuousMapRef = useRef(continuousMap);
  continuousMapRef.current = continuousMap;
  const getGlobalTimeFromContigRef = useRef(getGlobalTimeFromContig);
  getGlobalTimeFromContigRef.current = getGlobalTimeFromContig;
  const findContigBlockBinarySearchRef = useRef(findContigBlockBinarySearch);
  findContigBlockBinarySearchRef.current = findContigBlockBinarySearch;
  const isRepeatingActiveVideoRef = useRef(isRepeatingActiveVideo);
  isRepeatingActiveVideoRef.current = isRepeatingActiveVideo;

  // Use native HTML5 loop for untrimmed single-video looping to eliminate ended -> pause -> ready=1 decoder flushes
  useEffect(() => {
    const el1 = videoRef1.current;
    const el2 = videoRef2.current;
    const activeEl = activeVideoIndex === 1 ? el1 : el2;
    const inactiveEl = activeVideoIndex === 1 ? el2 : el1;
    if (inactiveEl) {
      inactiveEl.loop = false;
    }
    if (!activeEl) return;
    const hasFlagTrim = Boolean(
      activeVideo &&
        ((activeVideo as any).flagStartOffsetSec > 0 ||
          (activeVideo as any).flagEndOffsetSec !== undefined),
    );
    const clipsIntoTimeRange = Boolean(
      activeVideo &&
        timeRangeEnd > 0 &&
        activeVideo.startTime + activeVideo.duration * 1000 > timeRangeEnd + 50,
    );
    const shouldNativeLoop = Boolean(
      isRepeatingActiveVideo &&
        !searchPlaybackRef.current?.active &&
        activeVideo &&
        !isPhoto(activeVideo.file as unknown as File) &&
        !hasFlagTrim &&
        !clipsIntoTimeRange,
    );
    if (activeEl.loop !== shouldNativeLoop) {
      activeEl.loop = shouldNativeLoop;
    }
  }, [isRepeatingActiveVideo, activeVideo, activeVideoIndex, timeRangeEnd]);
  const codecWarningRef = useRef(codecWarning);
  codecWarningRef.current = codecWarning;
  const executeJumpRef = useRef(executeJump);
  executeJumpRef.current = executeJump;
  const handleSearchVideoEndedRef = useRef(handleSearchVideoEnded);
  handleSearchVideoEndedRef.current = handleSearchVideoEnded;
  const checkStreamHealthForElementRef = useRef(checkStreamHealthForElement);
  checkStreamHealthForElementRef.current = checkStreamHealthForElement;

  const getPreloadLeadSec = useCallback((mode: string): number => {
    switch ((mode || "balanced").toLowerCase()) {
      case "off":
      case "none":
        return 0;
      case "minimal":
        return 2.5;
      case "high":
        return 15;
      case "ultra":
        return Infinity;
      case "balanced":
      case "standard":
      case "auto":
      default:
        return 6;
    }
  }, []);

  const preloadNextVideoIfReady = useCallback((explicitNextVid?: VideoFile | null) => {
    if (!isActive || scrubStateRef.current !== null || isWheelScrubbingActiveRef.current) return;
    if (isRepeatingActiveVideoRef.current) return;
    if (!isPlayingRef.current && !gapHoldRef.current) return;
    const leadSec = getPreloadLeadSec(preloadBufferRef.current);
    if (leadSec <= 0) return;

    const curSorted = sortedVideosRef.current;
    const curActive = activeVideoRef.current;
    if (!curSorted || curSorted.length === 0) return;

    let nextVid = explicitNextVid || null;
    if (!nextVid && curActive) {
      const queued = peekQueuedNextRef.current?.(curActive) ?? null;
      if (queued === "none" || (!queued && isNonStitchedModeRef.current)) return;
      nextVid = queued;
    }
    if (!nextVid && curActive) {
      nextVid = findNextPlayableInSorted(curSorted, curActive) || null;
      if (!nextVid && forceContinuousPlay && curSorted.length > 0 && curSorted[0].id !== curActive.id) {
        nextVid = curSorted[0];
      }
    }
    if (!nextVid || nextVid.id === curActive?.id || preloadFailedIdsRef.current.has(nextVid.id)) return;

    if (isPhoto(nextVid.file as any) || isPhoto(nextVid.name)) {
      const key = nextVid.id || nextVid.name || (nextVid.file as any);
      if (!loadedPhotosRef.current.has(key) && !loadingPhotosRef.current.has(key)) {
        const imgUrl = getFileUrl(nextVid.file as any);
        if (imgUrl) {
          loadingPhotosRef.current.add(key);
          const img = new Image();
          img.onload = () => {
            loadedPhotosRef.current.add(key);
            if (nextVid?.file) loadedPhotosRef.current.add(nextVid.file as any);
            loadingPhotosRef.current.delete(key);
          };
          img.onerror = () => {
            loadedPhotosRef.current.add(key);
            loadingPhotosRef.current.delete(key);
          };
          img.src = imgUrl;
        }
      }
      return;
    }

    const el1 = videoRef1.current;
    const el2 = videoRef2.current;
    if (
      (el1?.dataset.videoId === nextVid.id && !el1.error) ||
      (el2?.dataset.videoId === nextVid.id && !el2.error)
    ) {
      return;
    }

    const curIdx = activeVideoIndexRef.current;
    const inactiveEl = curIdx === 1 ? el2 : el1;
    const inactiveIndex = curIdx === 1 ? 2 : 1;
    if (!inactiveEl) return;

    if (nextVid.isYouTube && nextVid.youtubeVideoId && !nextVid.youtubeCachedPath) {
      const cachedYt = getCachedResolvedStream(nextVid.youtubeVideoId);
      if (cachedYt?.proxyUrl) {
        (nextVid.file as any).__youtubeProxyUrl = cachedYt.proxyUrl;
        (nextVid.file as any).__youtubeAudioProxyUrl = cachedYt.audioProxyUrl || null;
      } else {
        void prefetchYouTubeStream(nextVid.youtubeVideoId);
        return;
      }
    }

    const nextUrl = createPlayableMediaUrl(nextVid.file);
    if (!nextUrl) return;

    if (inactiveIndex === 1) {
      if (objectUrl1Ref.current && objectUrl1Ref.current !== objectUrl2Ref.current) {
        revokePlayableMediaUrl(objectUrl1Ref.current);
      }
      objectUrl1Ref.current = nextUrl;
    } else {
      if (objectUrl2Ref.current && objectUrl2Ref.current !== objectUrl1Ref.current) {
        revokePlayableMediaUrl(objectUrl2Ref.current);
      }
      objectUrl2Ref.current = nextUrl;
    }

    inactiveEl.pause();
    inactiveEl.muted = true;
    inactiveEl.volume = 0;
    inactiveEl.preload = "auto";
    inactiveEl.dataset.videoId = nextVid.id;
    delete inactiveEl.dataset.corsFallback;
    applyMediaCorsForUrl(inactiveEl, nextUrl);
    inactiveEl.src = nextUrl;
    inactiveEl.load();
    ThumbnailPrioritization.prebufferInFlight = true;
    reportAdvancedDiagnostic("INFO", "BUFFER", `[PREBUFFER-START] Pre-loading next clip "${nextVid.name}" (${nextVid.id}) onto videoRef${inactiveIndex} (buffer=${preloadBufferRef.current}).`);
  }, [isActive, forceContinuousPlay, getPreloadLeadSec, getFileUrl]);

  const preloadNextVideoIfReadyRef = useRef(preloadNextVideoIfReady);
  preloadNextVideoIfReadyRef.current = preloadNextVideoIfReady;

  const advanceImmediatelyToVideo = useCallback((nextVid: VideoFile, reason: string) => {
    gapHoldRef.current = null;
    const prevActiveId = activeVideoRef.current?.id;
    const curActiveEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
    const nextIsPhoto = isPhoto(nextVid.file as any) || isPhoto(nextVid.name);
    const nextIsFlag = (nextVid as any)?.flagId !== undefined || (nextVid as any)?.flagStartOffsetSec !== undefined;
    const nextBaseOffset = (nextVid as any)?.flagStartOffsetSec || 0;
    const targetTime = nextVid.startTime;

    activeVideoRef.current = nextVid;
    setLastManualScrubTime(null);
    setActiveVideoId(nextVid.id);
    currentTimestampRef.current = targetTime;
    setCurrentTimestamp(targetTime);
    setGlobalFocusTime(targetTime);
    if (onActiveVideoChange) {
      onActiveVideoChange(nextVid);
    }

    if (nextIsPhoto) {
      pendingJumpRef.current = null;
      if (videoRef1.current && !videoRef1.current.paused) videoRef1.current.pause();
      if (videoRef2.current && !videoRef2.current.paused) videoRef2.current.pause();
      reportAdvancedDiagnostic("INFO", "TRANSITION", `[SEAMLESS-ADVANCE] (${reason}) -> photo "${nextVid.name}".`);
      return;
    }

    const el1 = videoRef1.current;
    const el2 = videoRef2.current;
    const candidateEl =
      el1?.dataset.videoId === nextVid.id && el1.src
        ? el1
        : el2?.dataset.videoId === nextVid.id && el2.src
        ? el2
        : null;
    // Never treat the just-finished active <video> element as a pre-buffered next clip unless intentionally seeking a flag segment
    const preloadedEl =
      candidateEl && (candidateEl !== curActiveEl || nextIsFlag || prevActiveId !== nextVid.id)
        ? candidateEl
        : null;

    if (preloadedEl) {
      pendingJumpRef.current = null;
      const targetIdx = preloadedEl === el1 ? 1 : 2;
      const needsSeek = preloadedEl.readyState >= 1 && Math.abs(preloadedEl.currentTime - nextBaseOffset) > 0.08;
      if (needsSeek) {
        const seekReqId = Date.now() + Math.random();
        lastJumpTimeRef.current = performance.now();
        pendingVideoSeekRef.current = {
          videoId: nextVid.id,
          targetTime: nextBaseOffset,
          reqId: seekReqId,
          autoPlay: isPlayingRef.current,
          applied: true,
        };
        setTimeout(() => {
          if (pendingVideoSeekRef.current?.reqId === seekReqId) {
            pendingVideoSeekRef.current = null;
          }
        }, 2000);
        preloadedEl.currentTime = nextBaseOffset;
      } else {
        pendingVideoSeekRef.current = null;
      }
      preloadedEl.muted = volume === 0;
      preloadedEl.volume = volume;
      preloadedEl.playbackRate = playbackRate;
      swapToActiveIndex(targetIdx, true);
      if (preloadedEl.readyState >= 1 && preloadedEl.paused && isPlayingRef.current) {
        preloadedEl.play().catch(() => {});
      }
      reportAdvancedDiagnostic("INFO", "TRANSITION", `[SEAMLESS-ADVANCE] (${reason}) Instant swap to pre-buffered "${nextVid.name}" (readyState=${preloadedEl.readyState}).`);
      return;
    }

    if (nextIsFlag) {
      pendingJumpRef.current = {
        timestamp: targetTime,
        videoId: nextVid.id,
        offsetSec: 0,
        reqId: Date.now() + Math.random(),
        requestedAt: Date.now(),
        autoPlay: true,
        fromSearch: false,
      };
      lastJumpTimeRef.current = performance.now();
      executeJumpRef.current(reason);
    } else {
      pendingJumpRef.current = {
        timestamp: targetTime,
        videoId: nextVid.id,
        offsetSec: 0,
        reqId: Date.now() + Math.random(),
        requestedAt: Date.now(),
        autoPlay: true,
        fromSearch: false,
      };
      lastJumpTimeRef.current = performance.now();
    }
    reportAdvancedDiagnostic("INFO", "TRANSITION", `[SEAMLESS-ADVANCE] (${reason}) Advancing to "${nextVid.name}".`);
  }, [playbackRate, volume, swapToActiveIndex, onActiveVideoChange, setLastManualScrubTime]);

  const onConsumeQueuedNextRef = useRef(onConsumeQueuedNext);
  onConsumeQueuedNextRef.current = onConsumeQueuedNext;
  const peekQueuedNextRef = useRef(peekQueuedNext);
  peekQueuedNextRef.current = peekQueuedNext;
  const shouldStopAfterRef = useRef(shouldStopAfter);
  shouldStopAfterRef.current = shouldStopAfter;

  const transitionToNextItemOrGap = useCallback(
    (finishedVid: VideoFile | null, reason: string, finishedEl?: HTMLVideoElement | null): boolean => {
      if (searchPlaybackRef.current?.active) {
        return handleSearchVideoEndedRef.current(searchPlaybackRef.current.videoId);
      }
      if (!finishedVid) return false;

      if (isRepeatingActiveVideoRef.current) {
        gapHoldRef.current = null;
        const baseOffset = (finishedVid as any)?.flagStartOffsetSec || 0;
        const isPic = isPhoto(finishedVid.file as any) || isPhoto(finishedVid.name);
        setLastManualScrubTime(null);
        currentTimestampRef.current = finishedVid.startTime;
        setCurrentTimestamp(finishedVid.startTime);
        setGlobalFocusTime(finishedVid.startTime);
        if (isPic) {
          return true;
        }
        const el1 = videoRef1.current;
        const el2 = videoRef2.current;
        const matchingEl =
          finishedEl && finishedEl.dataset.videoId === finishedVid.id
            ? finishedEl
            : el1?.dataset.videoId === finishedVid.id
            ? el1
            : el2?.dataset.videoId === finishedVid.id
            ? el2
            : null;
        if (matchingEl && matchingEl.readyState >= 1) {
          const reqId = Date.now() + Math.random();
          const nowPerf = performance.now();
          lastJumpTimeRef.current = nowPerf;
          reloadGuardRef.current = { activeUntilMs: nowPerf + 2500, targetTimeSec: baseOffset };
          reportAdvancedDiagnostic(
            "INFO",
            "TRANSITION",
            `[LOOP-WRAP:MANUAL] "${finishedVid.name}" looping back to ${baseOffset.toFixed(2)}s (reason=${reason}, ready=${matchingEl.readyState}, paused=${matchingEl.paused}, nativeLoop=${matchingEl.loop}).`,
          );
          pendingVideoSeekRef.current = {
            videoId: finishedVid.id,
            targetTime: baseOffset,
            reqId,
            autoPlay: isPlayingRef.current,
            applied: true,
          };
          matchingEl.currentTime = baseOffset;
          if (isPlayingRef.current && matchingEl.paused) {
            matchingEl.play().catch(() => {});
          }
        } else {
          pendingJumpRef.current = {
            timestamp: finishedVid.startTime,
            videoId: finishedVid.id,
            offsetSec: 0,
            reqId: Date.now() + Math.random(),
            requestedAt: Date.now(),
            autoPlay: isPlayingRef.current,
            fromSearch: false,
          };
          lastJumpTimeRef.current = performance.now();
          executeJumpRef.current("repeat-active-fallback");
        }
        return true;
      }

      const curSorted = sortedVideosRef.current;
      const queuedVidRaw = onConsumeQueuedNextRef.current?.(finishedVid) ?? null;
      const queuedVid = queuedVidRaw
        ? curSorted.find((v) => v.id === queuedVidRaw.id) || queuedVidRaw
        : null;

      if (!queuedVid && (isNonStitchedModeRef.current || shouldStopAfterRef.current?.(finishedVid))) {
        gapHoldRef.current = null;
        isPlayingRef.current = false;
        setIsPlaying(false);
        if (finishedEl && !finishedEl.paused) finishedEl.pause();
        if (videoRef1.current && !videoRef1.current.paused) videoRef1.current.pause();
        if (videoRef2.current && !videoRef2.current.paused) videoRef2.current.pause();
        return true;
      }

      let nextVid: VideoFile | undefined;
      if (queuedVid) {
        nextVid = queuedVid;
      } else {
        nextVid = findNextPlayableInSorted(curSorted, finishedVid);

        if (nextVid && timeRangeEnd > 0 && nextVid.startTime >= timeRangeEnd) {
          nextVid = undefined;
        }
      }

      if (!nextVid) {
        if (forceContinuousPlay && curSorted.length > 0) {
          nextVid =
            timeRangeStart > 0
              ? curSorted.find((v) => v.startTime >= timeRangeStart) || curSorted[0]
              : curSorted[0];
        } else {
          gapHoldRef.current = null;
          isPlayingRef.current = false;
          setIsPlaying(false);
          if (finishedEl && !finishedEl.paused) {
            finishedEl.pause();
          }
          if (videoRef1.current && !videoRef1.current.paused) {
            videoRef1.current.pause();
          }
          if (videoRef2.current && !videoRef2.current.paused) {
            videoRef2.current.pause();
          }
          const isFinishedFlag =
            (finishedVid as any)?.flagId !== undefined ||
            (finishedVid as any)?.flagStartOffsetSec !== undefined;
          if (isFinishedFlag) {
            const effDur = getEffectiveDurationSec(finishedVid);
            const endTs = finishedVid.startTime + effDur * 1000;
            currentTimestampRef.current = endTs;
            setCurrentTimestamp(endTs);
            setGlobalFocusTime(endTs);
          }
          return true;
        }
      }

      const delaySec = autoplayDelayRef.current;
      const isFlagTransition = Boolean((finishedVid as any)?.flagId !== undefined || (nextVid as any)?.flagId !== undefined);
      if (delaySec > 0 && !isFlagTransition && nextVid) {
        if (gapHoldRef.current && gapHoldRef.current.fromVideoId === finishedVid.id) {
          return true;
        }
        if (finishedEl && !finishedEl.paused) {
          finishedEl.pause();
        }
        const effDur = getEffectiveDurationSec(finishedVid);
        const holdTs = finishedVid.startTime + Math.max(0, effDur * 1000 - 15);
        currentTimestampRef.current = holdTs;
        setCurrentTimestamp(holdTs);
        gapHoldRef.current = {
          fromVideoId: finishedVid.id,
          nextVideoId: nextVid.id,
          startedAt: performance.now(),
          endsAt: performance.now() + delaySec * 1000,
          holdTimestampMs: holdTs,
        };
        preloadNextVideoIfReadyRef.current(nextVid);
        reportAdvancedDiagnostic("INFO", "TRANSITION", `[GAP-HOLD] Holding last frame of "${finishedVid.name}" for ${delaySec}s before transitioning to "${nextVid.name}".`);
        return true;
      }

      advanceImmediatelyToVideo(nextVid, reason);
      return true;
    },
    [forceContinuousPlay, timeRangeStart, timeRangeEnd, advanceImmediatelyToVideo, getEffectiveDurationSec],
  );

  const transitionToNextItemOrGapRef = useRef(transitionToNextItemOrGap);
  transitionToNextItemOrGapRef.current = transitionToNextItemOrGap;

  const advanceImmediatelyToVideoRef = useRef(advanceImmediatelyToVideo);
  advanceImmediatelyToVideoRef.current = advanceImmediatelyToVideo;

  const handleNativeElementEnded = useCallback(
    (index: 1 | 2) => {
      if (index !== activeVideoIndexRef.current) return;
      const el = index === 1 ? videoRef1.current : videoRef2.current;
      const curActive = activeVideoRef.current;
      if (!curActive || el?.dataset.videoId !== curActive.id) return;
      if (searchPlaybackRef.current?.active) {
        handleSearchVideoEndedRef.current(searchPlaybackRef.current.videoId);
        return;
      }
      if (!isPlayingRef.current) return;
      transitionToNextItemOrGapRef.current(curActive, "native-ended", el);
    },
    [],
  );

  // Trigger early pre-buffer when Ultra mode or short clip starts playing
  useEffect(() => {
    if (!isPlaying || !activeVideo || !isActive) return;
    const leadSec = getPreloadLeadSec(preloadBuffer);
    if (leadSec <= 0) return;
    const dur = getEffectiveDurationSec(activeVideo);
    if (leadSec === Infinity || dur <= leadSec) {
      preloadNextVideoIfReady();
    }
  }, [activeVideo?.id, isPlaying, isActive, preloadBuffer, getPreloadLeadSec, preloadNextVideoIfReady]);

  // Playback loop
  useEffect(() => {
    let animationFrameId: number;
    let lastTime = performance.now();

    const loop = (now: number) => {
      if (!isActive) {
        return;
      }

      const dt = now - lastTime;
      lastTime = now;

      const curActiveVideo = activeVideoRef.current;
      const curSortedVideos = sortedVideosRef.current;
      const curActiveVideoIndex = activeVideoIndexRef.current;
      const curContinuousMap = continuousMapRef.current;
      const curTs = currentTimestampRef.current;

      if (isAdvancedDiagEnabled()) {
        // 1. Detect media item handoff
        if (curActiveVideo && lastDiagActiveIdRef.current !== curActiveVideo.id) {
          reportAdvancedDiagnostic("INFO", "TRANSITION", `[HANDOFF-ITEM-CHANGED] Media item switched: "${lastDiagActiveIdRef.current || "none"}" -> "${curActiveVideo.id}" (${curActiveVideo.name}, type=${isPhoto(curActiveVideo.file as any) ? "PHOTO" : "VIDEO"}, duration=${curActiveVideo.duration}s, start=${new Date(curActiveVideo.startTime).toLocaleTimeString()}). Playhead: ${new Date(curTs).toLocaleTimeString()}`);
          lastDiagActiveIdRef.current = curActiveVideo.id;
        }

        // 2. Detect unexpected backward jump or revert in playhead (ignore genuine hard-reload & single-video loop wraps)
        if (
          lastDiagTimestampRef.current > 0 &&
          curTs < lastDiagTimestampRef.current - 500 &&
          lastManualScrubTimeRef.current === null &&
          scrubStateRef.current === null &&
          now >= reloadGuardRef.current.activeUntilMs
        ) {
          const isSingleLoopWrap =
            Boolean(isRepeatingActiveVideoRef.current) &&
            Boolean(curActiveVideo) &&
            lastDiagActiveIdRef.current === curActiveVideo!.id &&
            curTs <= curActiveVideo!.startTime + 2500;
          if (isSingleLoopWrap) {
            reportAdvancedDiagnostic(
              "INFO",
              "TRANSITION",
              `[LOOP-WRAP:NATIVE] "${curActiveVideo?.name}" wrapped cleanly to ${new Date(curTs).toLocaleTimeString()} (from ${new Date(lastDiagTimestampRef.current).toLocaleTimeString()}). Video1[t=${videoRef1.current?.currentTime?.toFixed(2)}s,loop=${videoRef1.current?.loop}] Video2[t=${videoRef2.current?.currentTime?.toFixed(2)}s,loop=${videoRef2.current?.loop}]`,
            );
          } else {
            reportAdvancedDiagnostic("WARN", "JUMP", `[PLAYBACK-REVERT-DETECTED] Playhead jumped backward by ${Math.round(lastDiagTimestampRef.current - curTs)}ms! From ${new Date(lastDiagTimestampRef.current).toLocaleTimeString()} -> ${new Date(curTs).toLocaleTimeString()}. Active item: "${curActiveVideo?.name}" (${curActiveVideo?.id}). Video1 time: ${videoRef1.current?.currentTime?.toFixed(2)}s, Video2 time: ${videoRef2.current?.currentTime?.toFixed(2)}s, ActiveIndex: ${curActiveVideoIndex}`);
          }
        }
        lastDiagTimestampRef.current = curTs;
      }

      // 3. Periodic 1000ms live frame-pacing, rAF/vFC & root-cause anomaly evaluation
      const tm = playbackTelemetryRef.current;
        if (tm.windowStartWallMs === 0) {
          tm.windowStartWallMs = now;
          tm.lastLoopWallMs = now;
        }
        const loopGapMs = tm.lastLoopWallMs > 0 ? now - tm.lastLoopWallMs : dt;
        tm.lastLoopWallMs = now;
        tm.rafCount += 1;
        if (loopGapMs > tm.rafMaxGapMs) tm.rafMaxGapMs = loopGapMs;

        if (now - tm.windowStartWallMs >= 1000) {
          const winSec = Math.max(0.25, (now - tm.windowStartWallMs) / 1000);
          const el1 = videoRef1.current;
          const el2 = videoRef2.current;
          const m1 = describeVideoElementMetrics(el1);
          const m2 = describeVideoElementMetrics(el2);
          const activeMetrics = curActiveVideoIndex === 1 ? m1 : m2;
          const activeRawEl = curActiveVideoIndex === 1 ? el1 : el2;
          const isVideoPlayingNow =
            isPlaying &&
            Boolean(curActiveVideo) &&
            !isPhoto(curActiveVideo!.file as any) &&
            Boolean(activeRawEl) &&
            !activeRawEl!.paused &&
            !activeRawEl!.ended;

          const rafFps = Math.round(tm.rafCount / winSec);
          const rafMaxGapMs = Math.round(tm.rafMaxGapMs);
          const vfcSnap = vfcMetricsRef.current;
          const vfcFps = vfcSnap.supported ? Math.round((vfcSnap.count / winSec) * 10) / 10 : null;
          const vfcMaxGapMs = vfcSnap.supported ? Math.round(vfcSnap.maxGapMs) : null;

          let decodedFps: number | null = null;
          let droppedPerSec: number | null = null;
          let corruptedPerSec: number | null = null;
          let speedRatio: number | null = null;
          let bufDeltaSec: number | null = null;

          if (activeMetrics && isVideoPlayingNow) {
            if (tm.playbackStartedWallMs === 0) tm.playbackStartedWallMs = now;
            if (
              tm.lastMediaTime >= 0 &&
              activeMetrics.currentTime !== null &&
              Math.abs(activeMetrics.currentTime - tm.lastMediaTime) < 3.0
            ) {
              const mediaDtSec = activeMetrics.currentTime - tm.lastMediaTime;
              const expectedDtSec = winSec * Math.max(0.1, playbackRateRef.current || 1);
              speedRatio = Math.max(0, mediaDtSec / expectedDtSec);
            }
            if (tm.lastTotalFrames !== null && activeMetrics.totalFrames !== null && activeMetrics.totalFrames >= tm.lastTotalFrames) {
              decodedFps = Math.round(((activeMetrics.totalFrames - tm.lastTotalFrames) / winSec) * 10) / 10;
            }
            if (tm.lastDroppedFrames !== null && activeMetrics.droppedFrames !== null && activeMetrics.droppedFrames >= tm.lastDroppedFrames) {
              droppedPerSec = activeMetrics.droppedFrames - tm.lastDroppedFrames;
            }
            if (
              tm.lastCorruptedFrames !== null &&
              activeMetrics.corruptedFrames !== null &&
              activeMetrics.corruptedFrames !== undefined &&
              activeMetrics.corruptedFrames >= tm.lastCorruptedFrames
            ) {
              corruptedPerSec = activeMetrics.corruptedFrames - tm.lastCorruptedFrames;
            }
            if (tm.lastBufAhead !== null && activeMetrics.bufferedAheadSec !== null) {
              bufDeltaSec = Math.round((activeMetrics.bufferedAheadSec - tm.lastBufAhead) * 100) / 100;
            }
            tm.lastMediaTime = activeMetrics.currentTime ?? -1;
            tm.lastTotalFrames = activeMetrics.totalFrames ?? null;
            tm.lastDroppedFrames = activeMetrics.droppedFrames ?? null;
            tm.lastCorruptedFrames = activeMetrics.corruptedFrames ?? null;
            tm.lastBufAhead = activeMetrics.bufferedAheadSec ?? null;
          } else {
            tm.playbackStartedWallMs = 0;
            tm.lastMediaTime = -1;
            tm.lastTotalFrames = null;
            tm.lastDroppedFrames = null;
            tm.lastCorruptedFrames = null;
            tm.lastBufAhead = null;
          }

          tm.lastLiveMetrics = {
            rafFps,
            rafMaxGapMs,
            vfcFps,
            vfcMaxGapMs,
            decodedFps,
            droppedPerSec,
            corruptedPerSec,
            playbackSpeedRatio: speedRatio !== null ? Math.round(speedRatio * 100) / 100 : null,
          };

          const settledPlayback = tm.playbackStartedWallMs > 0 && now - tm.playbackStartedWallMs >= 1500;
          const expectedFpsNow = getExpectedVideoFps(curActiveVideo ?? null, activeRawEl ?? null);
          const wc = watchdogCountersRef.current;
          const td = transitionDiagRef.current;
          const wp = webglPresenterStatsRef.current;
          const controlsHiddenFor =
            shouldAutoHideControlsRef.current && td.controlsHiddenSinceMs > 0
              ? Math.round(now - td.controlsHiddenSinceMs)
              : 0;
          const cursorHiddenFor =
            shouldHideCursorRef.current && td.cursorHiddenSinceMs > 0
              ? Math.round(now - td.cursorHiddenSinceMs)
              : 0;
          const lastMouseAgo =
            td.lastMouseMoveWallMs > 0 ? Math.max(0, Math.round(now - td.lastMouseMoveWallMs)) : -1;
          const vfcStatsForGuards = getVfcFrameStatsSnapshot();
          const inactiveRawEl = curActiveVideoIndex === 1 ? el2 : el1;
          const isPrebufferingNow = Boolean(
            isVideoPlayingNow &&
              inactiveRawEl &&
              inactiveRawEl.dataset.videoId &&
              inactiveRawEl.src &&
              inactiveRawEl.readyState < 4 &&
              inactiveRawEl.networkState === 2,
          );
          ThumbnailPrioritization.prebufferInFlight = isPrebufferingNow;
          const activeProbe =
            activeStreamProbeRef.current?.videoId === curActiveVideo?.id
              ? activeStreamProbeRef.current.probe
              : null;
          const isNameOrContainerHevcOr10Bit = Boolean(
            curActiveVideo?.name &&
              /x265|h\.?265|hevc|10[-_. ]?bits?|hi10|hdr10|dovi|\.mkv$/i.test(
                curActiveVideo.name,
              ),
          );
          const isHevcOr4kNow = Boolean(
            isVideoPlayingNow &&
              ((activeRawEl?.videoWidth ?? 0) >= 2560 ||
                (activeRawEl?.videoHeight ?? 0) >= 1440 ||
                (activeProbe?.codedWidth ?? 0) >= 2560 ||
                (activeProbe?.codedHeight ?? 0) >= 1440 ||
                (activeProbe?.bitDepth ?? 0) >= 10 ||
                activeProbe?.isHevc ||
                isNameOrContainerHevcOr10Bit),
          );
          ThumbnailPrioritization.isActiveVideoHevcOr4k = isHevcOr4kNow;

          // Closed-loop hardware decode backpressure: immediately pause/abort secondary filmstrips & thumbnails
          // if the active video experiences rising rVFC decode latency, drops, low readyState, or FPS droop.
          const clipTimeForGuard = activeMetrics?.currentTime ?? 0;
          const isClipInitPhase = clipTimeForGuard < 1.5 && decodedFps === null && (droppedPerSec ?? 0) === 0;
          if (
            isVideoPlayingNow &&
            settledPlayback &&
            activeRawEl &&
            !activeRawEl.seeking &&
            !pendingJumpRef.current &&
            !isClipInitPhase
          ) {
            const avgProcPressure = vfcStatsForGuards?.avgProcMs ?? 0;
            const procThreshold = isHevcOr4kNow ? 110 : 160;
            const fpsLagging =
              expectedFpsNow !== null &&
              decodedFps !== null &&
              decodedFps < expectedFpsNow * 0.85;
            if (
              avgProcPressure >= procThreshold ||
              (droppedPerSec ?? 0) >= 1 ||
              activeRawEl.readyState < 3 ||
              fpsLagging
            ) {
              const wasUnderPressure = isPlaybackPressureActive();
              // Not the frame rate: the expected one is often a guess, and phones record fewer in the dark
              const isVisiblyChoppy =
                (droppedPerSec ?? 0) >= 4 ||
                activeRawEl.readyState < 3 ||
                (speedRatio !== null && speedRatio < 0.8);
              reportPlaybackDecodePressure(isHevcOr4kNow ? 6500 : 4000, isVisiblyChoppy);
              cancelFootageScrubUntilPause();
              if (!wasUnderPressure) {
                reportAdvancedDiagnostic(
                  "INFO",
                  "PERF",
                  `[PLAYBACK-BACKPRESSURE] Engaged for "${curActiveVideo?.name}" (hevcOr4k=${isHevcOr4kNow}, procAvg=${avgProcPressure.toFixed(1)}ms, drop+=${droppedPerSec ?? 0}, dec=${decodedFps ?? "?"}/${expectedFpsNow ?? "?"}, ready=${activeRawEl.readyState}, prebuf=${isPrebufferingNow})`,
                );
              }
            }
          }

          // Automatic Fullscreen Hidden-Controls Compositor Wake Guard:
          // Diagnostics showed that when anyFS=true + controlsHidden=true (+ focus=false), Windows DWM/WebView2
          // can throttle native <video> presentation into a stalling state (procAvg 80 -> 340 -> 1216ms) even
          // with zero GPU load, and immediately recovers the instant the scrub-bar layer reappears.
          const fsw = fsCompositorWakeRef.current;
          const inHiddenFullscreenPlayback =
            isAnyFullscreenRef.current &&
            (shouldAutoHideControlsRef.current || isPlayerLockedRef.current) &&
            isVideoPlayingNow;
          if (!inHiddenFullscreenPlayback) {
            if (fsw.active || fsw.highProcTicks > 0) {
              fsw.highProcTicks = 0;
              if (fsw.active) {
                fsw.active = false;
                setFsAutoWakeActive(false);
              }
            }
          } else if (
            settledPlayback &&
            activeRawEl &&
            !activeRawEl.seeking &&
            !pendingJumpRef.current &&
            !isClipInitPhase &&
            (activeMetrics?.bufferedAheadSec ?? 0) > 1.5
          ) {
            const avgProcFs = vfcStatsForGuards?.avgProcMs ?? 0;
            const fsStallSignal =
              avgProcFs >= 180 ||
              (droppedPerSec ?? 0) >= 3 ||
              activeRawEl.readyState <= 2;
            if (fsStallSignal) {
              fsw.highProcTicks += 1;
              if (!fsw.active && (fsw.highProcTicks >= 2 || activeRawEl.readyState <= 2)) {
                fsw.active = true;
                setFsAutoWakeActive(true);
                pulseCompositorKeepalive("fs-auto-wake");
                reportAdvancedDiagnostic(
                  "WARN",
                  "PERF",
                  `[FS-COMPOSITOR-WAKE] Auto-engaged invisible bottom keep-awake strip for "${curActiveVideo?.name}" (t=${clipTimeForGuard.toFixed(2)}s, procAvg=${avgProcFs.toFixed(1)}ms, drop+=${droppedPerSec ?? 0}, ready=${activeRawEl.readyState}, focus=${typeof document !== "undefined" && typeof document.hasFocus === "function" ? document.hasFocus() : true}, fsKA=${perfSettingsRef.current.fullScreenKeepAwake ? 1 : 0})`,
                );
              }
            } else if (avgProcFs < 120 && (droppedPerSec ?? 0) === 0 && activeRawEl.readyState >= 3) {
              fsw.highProcTicks = 0;
            }
          }
          const loopModeTag = isRepeatingActiveVideoRef.current
            ? activeRawEl?.loop
              ? "native"
              : "manual"
            : zoomPlaybackModeRef.current === "loop" && zoomSliderRef.current > 0
              ? "zoom"
              : "off";
          const ur = wglUploadRateRef.current;
          const pbr = passthroughBackoffRef.current;
          if (curActiveVideo?.id && pbr.videoId && pbr.videoId !== curActiveVideo.id) {
            pbr.videoId = null;
            pbr.highProcTicks = 0;
            pbr.highDropTicks = 0;
            setPassthroughBackoffVideoId(null);
          }
          let uploadFps: number | null = null;
          if (wp) {
            if (wp.texUploads < ur.lastTexUploads) {
              ur.lastTexUploads = wp.texUploads;
            }
            uploadFps = Math.round(((wp.texUploads - ur.lastTexUploads) / winSec) * 10) / 10;
            ur.lastTexUploads = wp.texUploads;
            ur.lastUploadFps = uploadFps;
          } else {
            ur.lastUploadFps = null;
          }
          const isPassthroughBackedOff = Boolean(
            curActiveVideo?.id && pbr.videoId === curActiveVideo.id,
          );
          const wglFmt = wp
            ? `${wp.active ? "on" : "off"}${wp.passthroughOnly ? ":pass" : ""}${isPassthroughBackedOff ? ":backoff" : ""}${wp.forceNativeBypassed ? ":native" : ""}${wp.surfaceBypassed ? `:bypass(${wp.bypassReason || "?"})` : ""}:up=${wp.texUploads}(vfc=${wp.vfcUploads}/fb=${wp.rafFallbackUploads}/upS=${uploadFps ?? "?"})/upMs(${wp.uploadP50Ms ?? "?"}/${wp.uploadP95Ms ?? "?"}/${wp.uploadMaxMs ?? "?"})/hb=${wp.heartbeatDraws}/skip=${wp.skippedNeutralReturns}/sub=${wp.texSubImageUsed ? 1 : 0}/flipY=${wp.unpackFlipY ? 1 : 0}/lost=${wp.contextLostCount}/rst=${wp.contextRestoredCount}`
            : "n/a";

          // Rolling 5-second Root-Cause Slice (queue deltas, WebGL upload timings, state transitions)
          const resSnapTick = getRuntimeResourceSnapshot();
          const rc = rootCauseSliceRef.current;
          const dVidQ = rc.lastVidQ !== null ? resSnapTick.videoThumbQueueLen - rc.lastVidQ : 0;
          const dPhoQ = rc.lastPhoQ !== null ? resSnapTick.photoThumbQueueLen - rc.lastPhoQ : 0;
          const dFsQ = rc.lastFsQ !== null ? resSnapTick.filmstripQueueLen - rc.lastFsQ : 0;
          rc.lastVidQ = resSnapTick.videoThumbQueueLen;
          rc.lastPhoQ = resSnapTick.photoThumbQueueLen;
          rc.lastFsQ = resSnapTick.filmstripQueueLen;
          const visNow = typeof document !== "undefined" ? document.visibilityState : "?";
          const focusNow = typeof document !== "undefined" && typeof document.hasFocus === "function" ? document.hasFocus() : true;
          const sliceLine = `[${new Date().toTimeString().slice(0, 8)}] q(v=${resSnapTick.videoThumbQueueLen}[d${dVidQ >= 0 ? "+" : ""}${dVidQ}]/a${resSnapTick.activeVideoThumbDecoders},p=${resSnapTick.photoThumbQueueLen}[d${dPhoQ >= 0 ? "+" : ""}${dPhoQ}]/a${resSnapTick.activePhotoThumbDecoders},f=${resSnapTick.filmstripQueueLen}[d${dFsQ >= 0 ? "+" : ""}${dFsQ}]/a${resSnapTick.activeFilmstripWorkers}) wgl=${wp ? `${wp.active ? "on" : "off"}${isPassthroughBackedOff ? ":bo" : ""}:u${uploadFps ?? 0}:p95=${wp.uploadP95Ms ?? "?"}` : "n/a"} dec=${decodedFps ?? "?"} drop+=${droppedPerSec ?? 0} cor+=${corruptedPerSec ?? 0} vfc=${vfcFps ?? "?"}(proc=${vfcStatsForGuards?.avgProcMs ?? "?"}) r=${activeRawEl?.readyState ?? "?"} b=${activeMetrics?.bufferedAheadSec?.toFixed(1) ?? "?"}s fs=${isAnyFullscreenRef.current ? 1 : 0} lk=${isPlayerLockedRef.current ? 1 : 0} ch=${shouldAutoHideControlsRef.current ? 1 : 0} cuh=${shouldHideCursorRef.current ? 1 : 0} foc=${focusNow ? 1 : 0} vis=${visNow}`;
          rc.samples.push({ tMs: now, line: sliceLine });
          const sliceCutoff = now - 5500;
          while (rc.samples.length > 0 && (rc.samples[0].tMs < sliceCutoff || rc.samples.length > 20)) {
            rc.samples.shift();
          }

          // Adaptive WebGL2 presenter backoff: if WebGL2 presentation (passthrough OR non-neutral preset in fullscreen/locked mode)
          // stalls the D3D11 decoder queue on a specific clip/driver combo, drop cleanly back to native <video> rendering
          // AND truly stop all WebGL2 texture uploads via forceNativeBypass.
          const isFullscreenOrLockedNow =
            isFullscreenPriorityRef.current || isAnyFullscreenRef.current || isPlayerLockedRef.current;
          if (
            isVideoPlayingNow &&
            settledPlayback &&
            curActiveVideo?.id &&
            activeRawEl &&
            activeMetrics &&
            !activeRawEl.seeking &&
            !pendingJumpRef.current &&
            (activeMetrics.bufferedAheadSec ?? 0) > 1.5 &&
            wp &&
            wp.active &&
            (wp.passthroughOnly || isFullscreenOrLockedNow) &&
            !wp.surfaceBypassed &&
            !isPassthroughBackedOff
          ) {
            const avgProc = vfcStatsForGuards?.avgProcMs ?? 0;
            const highProc = wp.passthroughOnly ? avgProc >= 280 : avgProc >= 320;
            const vfcDeadWhileBuffered =
              vfcSnap.supported &&
              vfcSnap.count === 0 &&
              activeRawEl.readyState <= 2 &&
              (activeMetrics.bufferedAheadSec ?? 0) > 1.5;
            const highDropLowReady =
              ((droppedPerSec ?? 0) >= 5 && activeRawEl.readyState <= 2) || vfcDeadWhileBuffered;
            pbr.highProcTicks = highProc ? pbr.highProcTicks + 1 : 0;
            pbr.highDropTicks = highDropLowReady ? pbr.highDropTicks + 1 : 0;
            if (pbr.highProcTicks >= 2 || pbr.highDropTicks >= 2) {
              pbr.videoId = curActiveVideo.id;
              setPassthroughBackoffVideoId(curActiveVideo.id);
              const slice5s = rc.samples.slice(-6).map((s) => s.line).join(" | ");
              reportAdvancedDiagnostic(
                "WARN",
                "WEBGL",
                `[WEBGL-PRESENTER-BACKOFF] "${curActiveVideo.name}" t=${activeMetrics.currentTime?.toFixed(2)}s | forcing true native <video> bypass (pass=${wp.passthroughOnly}, locked=${isPlayerLockedRef.current}, procAvg=${avgProc.toFixed(1)}ms, drop+=${droppedPerSec ?? 0}, cor+=${corruptedPerSec ?? 0}, ready=${activeRawEl.readyState}, buf=${activeMetrics.bufferedAheadSec?.toFixed(2)}s, upS=${uploadFps ?? "?"}, upP95=${wp.uploadP95Ms ?? "?"}ms, vfc=${vfcFps ?? "?"}fps) | slice5s=[${slice5s}].`,
              );
            }
          } else {
            pbr.highProcTicks = 0;
            pbr.highDropTicks = 0;
          }

          // WebGL2 Presenter Stall Detector: catch dead active upload loops (never spam once backed off)
          if (
            isVideoPlayingNow &&
            settledPlayback &&
            wp &&
            wp.active &&
            !isPassthroughBackedOff &&
            !wp.surfaceBypassed &&
            wp.lastUploadPerfMs > 0 &&
            now - wp.lastUploadPerfMs >= 2200 &&
            now - wc.lastEarlyDroopWarnMs >= 3000
          ) {
            wc.lastEarlyDroopWarnMs = now;
            reportAdvancedDiagnostic(
              "WARN",
              "WEBGL",
              `[WEBGL-PRESENTER-STALL] "${curActiveVideo?.name}" WebGL2 presenter active but last texture upload was ${Math.round(now - wp.lastUploadPerfMs)}ms ago! wgl=${wglFmt}, src=${wp.lastDrawSource}, canvas=${wp.canvasW}x${wp.canvasH}, loop=${loopModeTag}`,
            );
          }

          // Early Frame-Delivery Droop Guard: catch D3D11/DComp cadence & processingDuration spikes BEFORE readyState collapses to 2
          // (Avoid false positives on variable-framerate low-light clips playing smoothly at 1.00x with 0 drops.)
          if (
            isVideoPlayingNow &&
            settledPlayback &&
            activeRawEl &&
            activeMetrics &&
            !activeRawEl.seeking &&
            !pendingJumpRef.current &&
            !isClipInitPhase &&
            (activeMetrics.bufferedAheadSec ?? 0) > 2.0 &&
            (speedRatio === null || speedRatio >= 0.85)
          ) {
            const avgProcGuard = vfcStatsForGuards?.avgProcMs ?? 0;
            const dropsActive = (droppedPerSec ?? 0) > 0;
            const fpsDroop =
              expectedFpsNow !== null &&
              decodedFps !== null &&
              decodedFps < expectedFpsNow * 0.65 &&
              (dropsActive || avgProcGuard >= 140);
            const vfcGapDroop = vfcMaxGapMs !== null && vfcMaxGapMs >= 240;
            const procSpike = avgProcGuard >= (ThumbnailPrioritization.isActiveVideoHevcOr4k ? 180 : 280);
            if ((fpsDroop || vfcGapDroop || procSpike || dropsActive) && now - wc.lastEarlyDroopWakeupMs >= 900) {
              wc.lastEarlyDroopWakeupMs = now;
              wc.earlyDroopWakeups += 1;
              pulseCompositorKeepalive("early-droop");
              if (now - wc.lastEarlyDroopWarnMs >= 3000) {
                wc.lastEarlyDroopWarnMs = now;
                reportAdvancedDiagnostic(
                  "WARN",
                  "PERF",
                  `[EARLY-DROOP-GUARD] "${curActiveVideo?.name}" t=${activeMetrics.currentTime?.toFixed(2)}s | decFps=${decodedFps ?? "?"} (expected=${expectedFpsNow ?? "?"}), drop+=${droppedPerSec ?? 0}, cor+=${corruptedPerSec ?? 0}, vfcGap=${vfcMaxGapMs ?? "?"}ms, procAvg=${vfcStatsForGuards?.avgProcMs ?? "?"}ms, buf=${activeMetrics.bufferedAheadSec?.toFixed(2)}s, loop=${loopModeTag}, locked=${isPlayerLockedRef.current}, controlsHidden=${shouldAutoHideControlsRef.current}(${controlsHiddenFor}ms), cursorHidden=${shouldHideCursorRef.current}(${cursorHiddenFor}ms), wgl=${wglFmt}, wakeups=${wc.earlyDroopWakeups}`,
                );
              }
            }
          }

          const anom = playbackAnomalyStatsRef.current;
          const isSlowdownSample =
            Boolean(isVideoPlayingNow && settledPlayback && activeRawEl && !activeRawEl.seeking) &&
            speedRatio !== null &&
            speedRatio < 0.78 &&
            activeRawEl!.readyState >= 2;
          const isDropBurstSample =
            Boolean(isVideoPlayingNow && settledPlayback && activeRawEl && !activeRawEl.seeking) &&
            droppedPerSec !== null &&
            droppedPerSec >= 4;
          const isRafStallSample =
            Boolean(isVideoPlayingNow && settledPlayback) && rafMaxGapMs >= 160;
          const isVfcFreezeSample =
            Boolean(isVideoPlayingNow && settledPlayback && activeRawEl && !activeRawEl.seeking) &&
            vfcSnap.supported &&
            vfcSnap.count === 0 &&
            (speedRatio === null || speedRatio < 0.25);

          // Feed clean observed FPS to decoder switch engine to guard against captureStream reporting 30fps on 24fps films
          if (
            isVideoPlayingNow &&
            settledPlayback &&
            activeRawEl &&
            !activeRawEl.seeking &&
            !pendingJumpRef.current &&
            speedRatio !== null &&
            speedRatio >= 0.92 &&
            (droppedPerSec ?? 0) === 0 &&
            decodedFps !== null &&
            decodedFps > 10
          ) {
            decoderSwitchEngine.reportFpsSources(
              decodedFps,
              detectFpsFromVideoElement(activeRawEl),
            );
          }

          // Record into preserved GPU or CPU stats bucket and evaluate Auto-Switch
          const switchOutcome = decoderSwitchEngine.recordTelemetrySample({
            winSec,
            clipName: curActiveVideo?.name ?? null,
            decodedFps,
            expectedFps: expectedFpsNow,
            vfcFps,
            avgProcMs: vfcStatsForGuards?.avgProcMs ?? null,
            droppedPerSec,
            corruptedPerSec,
            speedRatio,
            rafMaxGapMs,
            vfcMaxGapMs,
            readyState: activeRawEl?.readyState ?? null,
            bufferedAheadSec: activeMetrics?.bufferedAheadSec ?? null,
            isStall: isVfcFreezeSample || (Boolean(isVideoPlayingNow && settledPlayback && activeRawEl && !activeRawEl.seeking && activeRawEl.readyState <= 2 && (activeMetrics?.bufferedAheadSec ?? 0) > 1.5)),
            isDropBurst: isDropBurstSample,
            isSlowdown: isSlowdownSample,
            isRafStall: isRafStallSample,
            gpuUtilPct: decoderStateRef.current.latestResource?.gpuUsagePct ?? null,
            cpuUtilPct: decoderStateRef.current.latestResource?.cpuUsagePct ?? null,
            isSettledPlaying: Boolean(
              isVideoPlayingNow &&
                settledPlayback &&
                activeRawEl &&
                !activeRawEl.seeking &&
                !pendingJumpRef.current,
            ),
            nativeBypassActive: Boolean(wp?.forceNativeBypassed),
          });
          if (switchOutcome.switched) {
            if (decoderStateRef.current.settings.pauseBgDecodersOnStutter) {
              reportPlaybackDecodePressure(8000);
            }
            reportDiagnostic(
              "WARN",
              "PERF",
              `[DECODER-AUTO-SWITCH] ${switchOutcome.from.toUpperCase()} -> ${switchOutcome.to.toUpperCase()} | ${switchOutcome.reason || "stutter-switch"}`,
            );
            showAppToast(
              `Switched decoder: ${switchOutcome.from.toUpperCase()} → ${switchOutcome.to.toUpperCase()}`,
              "info",
            );
          }

          if (
            isVideoPlayingNow &&
            settledPlayback &&
            activeRawEl &&
            !activeRawEl.seeking &&
            !pendingJumpRef.current &&
            now - lastJumpTimeRef.current >= 1500 &&
            now - anom.lastWarnWallMs >= 2500
          ) {
            const isSlowdown = isSlowdownSample;
            const isDropBurst = isDropBurstSample;
            const isRafStall = isRafStallSample;
            const isVfcFreeze = isVfcFreezeSample;

            if (isSlowdown || isDropBurst || isRafStall || isVfcFreeze) {
              anom.lastWarnWallMs = now;
              if (isSlowdown) anom.slowdowns += 1;
              if (isDropBurst) anom.dropBursts += 1;
              const kinds = [
                isSlowdown ? "SLOWDOWN" : null,
                isDropBurst ? "DROP-BURST" : null,
                isRafStall ? "RAF-STALL" : null,
                isVfcFreeze ? "VFC-FREEZE" : null,
              ]
                .filter(Boolean)
                .join("+");
              const resSnap = resSnapTick;
              const vis = visNow;
              const focus = focusNow;
              const winDim = typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}@${(window.devicePixelRatio || 1).toFixed(2)}` : "?";
              const slice5s = rc.samples.slice(-6).map((s) => s.line).join(" | ");
              const keepaliveDiagLabel = fsKeepAwakeCanvasRef.current
                ? `${perfSettingsRef.current.fullScreenKeepAwake ? "fsKeepAwakeBar" : "fsAutoWakeBar"}(flips=${compositorTickRef.current.flips})`
                : compositorKeepaliveRef.current
                  ? `canvas4x4(flips=${compositorTickRef.current.flips})`
                  : "none";
              const detailStr = `[PLAYBACK-ANOMALY:${kinds}] "${curActiveVideo?.name}" t=${activeMetrics?.currentTime?.toFixed(2)}s | ratio=${speedRatio?.toFixed(2) ?? "?"}x, decFps=${decodedFps ?? "?"}(exp=${expectedFpsNow ?? "?"}), drop+=${droppedPerSec ?? "?"}, cor+=${corruptedPerSec ?? "?"}, vfc=${vfcFps ?? "?"}fps(gap=${vfcMaxGapMs ?? "?"}ms,procAvg=${vfcStatsForGuards?.avgProcMs ?? "?"}ms), raf=${rafFps}Hz(gap=${rafMaxGapMs}ms) | ready=${activeRawEl.readyState}, net=${activeRawEl.networkState}, loop=${loopModeTag}, seek=${activeRawEl.seeking}, buf=${activeMetrics?.bufferedAheadSec?.toFixed(2)}s(d=${bufDeltaSec ?? "?"}s) | queues(vid=${resSnap.videoThumbQueueLen}[d${dVidQ >= 0 ? "+" : ""}${dVidQ}]/act=${resSnap.activeVideoThumbDecoders}, pho=${resSnap.photoThumbQueueLen}[d${dPhoQ >= 0 ? "+" : ""}${dPhoQ}]/act=${resSnap.activePhotoThumbDecoders}, fs=${resSnap.filmstripQueueLen}[d${dFsQ >= 0 ? "+" : ""}${dFsQ}]/act=${resSnap.activeFilmstripWorkers}) | locked=${isPlayerLockedRef.current}, fsPrio=${isFullscreenPriorityRef.current}, controlsHidden=${shouldAutoHideControlsRef.current}(${controlsHiddenFor}ms), cursorHidden=${shouldHideCursorRef.current}(${cursorHiddenFor}ms), lastMouseAgo=${lastMouseAgo}ms, fsKA=${perfSettingsRef.current.fullScreenKeepAwake ? 1 : 0}, fsWake=${fsCompositorWakeRef.current.active ? 1 : 0}, keepalive=${keepaliveDiagLabel}, wgl=${wglFmt}, decoder=${decoderStateRef.current.activeEngine}(${decoderStateRef.current.settings.mode}), droopWakeups=${wc.earlyDroopWakeups}, reloadsSup=${wc.hardReloadsSuppressed}/Exec=${wc.hardReloadsExecuted}, vis=${vis}, focus=${focus}, win=${winDim} | slice5s=[${slice5s}]`;
              anom.lastSummary = detailStr;
              reportDiagnostic("WARN", "PERF", detailStr);
            }
          }

          tm.windowStartWallMs = now;
          tm.rafCount = 0;
          tm.rafMaxGapMs = 0;
          vfcMetricsRef.current.count = 0;
          vfcMetricsRef.current.maxGapMs = 0;

          if (isAdvancedDiagEnabled()) {
            lastDiagTickTimeRef.current = now;
            const vis = visNow;
            const focus = focusNow;
            const pwr = getCachedPlaybackPowerPriorityStatus();
            const keepaliveTickLabel = fsKeepAwakeCanvasRef.current
              ? `${perfSettingsRef.current.fullScreenKeepAwake ? "fsKeepAwakeBar" : "fsAutoWakeBar"}(flips=${compositorTickRef.current.flips})`
              : compositorKeepaliveRef.current
                ? `canvas4x4(flips=${compositorTickRef.current.flips})`
                : "none";
            reportAdvancedDiagnostic(
              "INFO",
              "PLAYER",
              `[PLAYBACK-TICK] Playhead: ${new Date(curTs).toLocaleTimeString()} (${curTs}ms). Active: "${curActiveVideo?.name}" (${curActiveVideo?.id}, isPhoto=${curActiveVideo ? isPhoto(curActiveVideo.file as any) : false}, dur=${curActiveVideo?.duration}s). Video1: [id=${el1?.dataset.videoId}, time=${el1?.currentTime?.toFixed(2)}s, paused=${el1?.paused}, state=${el1?.readyState}, net=${el1?.networkState}, loop=${el1?.loop ?? false}, seek=${el1?.seeking ?? false}, buf=${m1?.bufferedAheadSec?.toFixed(2)}s, q=${m1?.totalFrames}/${m1?.droppedFrames}/c=${m1?.corruptedFrames ?? 0}]. Video2: [id=${el2?.dataset.videoId}, time=${el2?.currentTime?.toFixed(2)}s, paused=${el2?.paused}, state=${el2?.readyState}, net=${el2?.networkState}, loop=${el2?.loop ?? false}, seek=${el2?.seeking ?? false}, buf=${m2?.bufferedAheadSec?.toFixed(2)}s, q=${m2?.totalFrames}/${m2?.droppedFrames}/c=${m2?.corruptedFrames ?? 0}]. ActiveIndex=${curActiveVideoIndex} | raf=${rafFps}Hz(gap=${rafMaxGapMs}ms), vfc=${vfcFps ?? "?"}fps(procAvg=${vfcStatsForGuards?.avgProcMs ?? "?"}ms), dec=${decodedFps ?? "?"}fps(exp=${expectedFpsNow ?? "?"}), drop+=${droppedPerSec ?? "?"}, cor+=${corruptedPerSec ?? "?"}, ratio=${speedRatio?.toFixed(2) ?? "?"}x | queues(v=${resSnapTick.videoThumbQueueLen}/a${resSnapTick.activeVideoThumbDecoders},p=${resSnapTick.photoThumbQueueLen}/a${resSnapTick.activePhotoThumbDecoders},f=${resSnapTick.filmstripQueueLen}/a${resSnapTick.activeFilmstripWorkers}) | loop=${loopModeTag}, locked=${isPlayerLockedRef.current}, vis=${vis}, focus=${focus}, fsPrio=${isFullscreenPriorityRef.current}, controlsHidden=${shouldAutoHideControlsRef.current}(${controlsHiddenFor}ms), cursorHidden=${shouldHideCursorRef.current}(${cursorHiddenFor}ms), lastMouseAgo=${lastMouseAgo}ms, fsKA=${perfSettingsRef.current.fullScreenKeepAwake ? 1 : 0}, fsWake=${fsCompositorWakeRef.current.active ? 1 : 0}, keepalive=${keepaliveTickLabel}, wgl=${wglFmt}, decoder=${decoderStateRef.current.activeEngine}(${decoderStateRef.current.settings.mode}), droopWakeups=${wc.earlyDroopWakeups}, reloadsSup=${wc.hardReloadsSuppressed}/Exec=${wc.hardReloadsExecuted}${pwr ? `, winPrio=${pwr.priorityClass}/ecoOff=${pwr.ecoQosDisabled}` : ""}`,
            );
          }
      }

      if (!isPlaying || isWheelScrubbingActiveRef.current || scrubStateRef.current !== null) {
        playbackWatchdogRef.current.videoId = null;
        playbackWatchdogRef.current.lastTotalFrames = null;
        playbackWatchdogRef.current.stallStartWallMs = 0;
        playbackWatchdogRef.current.recoveryAttempts = 0;
        playbackWatchdogRef.current.pendingRecoverySeekTarget = null;
        playbackWatchdogRef.current.recoverySeekIssuedWallMs = 0;
      }

      if (isWheelScrubbingActiveRef.current || scrubStateRef.current !== null) {
        // Halt timeline advancement while user is wheel-scrubbing or actively dragging a scrub bar. Pending seeks take priority.
        animationFrameId = requestAnimationFrame(loop);
        return;
      }

      if (isPlaying) {
        const activeGap = gapHoldRef.current;
        if (activeGap) {
          const el = videoRef.current;
          if (el && !el.paused) {
            el.pause();
          }
          const nextVidObj = curSortedVideos.find((v) => v.id === activeGap.nextVideoId);
          if (nextVidObj) {
            preloadNextVideoIfReadyRef.current(nextVidObj);
          }
          if (now >= activeGap.endsAt) {
            if (nextVidObj) {
              advanceImmediatelyToVideoRef.current(nextVidObj, "gap-hold-complete");
            } else {
              gapHoldRef.current = null;
              setIsPlaying(false);
            }
          }
          animationFrameId = requestAnimationFrame(loop);
          return;
        }

        const isPhotoMode = curActiveVideo ? isPhoto(curActiveVideo.file as unknown as File) : false;

        const el1 = videoRef1.current;
        const el2 = videoRef2.current;
        let activeEl = curActiveVideoIndex === 1 ? el1 : el2;
        if (
          !isPhotoMode &&
          curActiveVideo &&
          (!activeEl || activeEl.paused || activeEl.dataset.videoId !== curActiveVideo.id)
        ) {
          const altEl = curActiveVideoIndex === 1 ? el2 : el1;
          if (altEl && altEl.dataset.videoId === curActiveVideo.id) {
            activeEl = altEl;
            const altIdx: 1 | 2 = altEl === el1 ? 1 : 2;
            if (activeVideoIndexRef.current !== altIdx) {
              swapToActiveIndex(altIdx, true);
            }
          }
        }

        const pendingSeekForActive =
          pendingVideoSeekRef.current && curActiveVideo && pendingVideoSeekRef.current.videoId === curActiveVideo.id
            ? pendingVideoSeekRef.current
            : null;
        if (pendingSeekForActive && (now - lastJumpTimeRef.current) > 2000) {
          pendingVideoSeekRef.current = null;
        }
        const seekSettleTolerance = curActiveVideo && curActiveVideo.duration > 0
          ? Math.min(0.75, Math.max(0.15, curActiveVideo.duration * 0.4))
          : 0.75;
        const isSeekSettled =
          !pendingSeekForActive ||
          (now - lastJumpTimeRef.current) > 2000 ||
          (pendingSeekForActive.applied &&
            activeEl !== null &&
            !activeEl.seeking &&
            Math.abs(activeEl.currentTime - pendingSeekForActive.targetTime) < seekSettleTolerance);

        if (
          !isPhotoMode &&
          curActiveVideo &&
          activeEl &&
          activeEl.dataset.videoId === curActiveVideo.id &&
          activeEl.paused &&
          !activeEl.ended &&
          !activeEl.seeking &&
          !pendingJumpRef.current &&
          isSeekSettled &&
          now >= watchdogBypassPauseUntilRef.current
        ) {
          const wd = playbackWatchdogRef.current;
          if (now - wd.lastPausedGuardMs > 900) {
            wd.lastPausedGuardMs = now;
            if (activeEl.readyState >= 1) {
              reportAdvancedDiagnostic(
                "WARN",
                "PLAYER",
                `[PLAYBACK-UNEXPECTED-PAUSED] Active video "${curActiveVideo.name}" was natively paused while isPlaying=true (ready=${activeEl.readyState}, t=${activeEl.currentTime.toFixed(2)}s). Re-issuing play().`,
              );
              activeEl.preload = "auto";
              activeEl.play().catch(() => {});
            }
          }
        }

        // Maintain genuine GPU compositor damage rect in rAF when fullscreen or controls/cursor are hidden.
        // For 4K/HEVC (or when decode pressure/droop was detected) with hidden controls/cursor, pulse at ~30Hz (32ms)
        // to match video frame cadence so Windows DWM/DirectComposition never downclocks into idle overlay throttling.
        const keepaliveIntervalMs =
          (shouldAutoHideControlsRef.current || shouldHideCursorRef.current) &&
          (ThumbnailPrioritization.isActiveVideoHevcOr4k ||
            isPlaybackPressureActive() ||
            isAnyFullscreenRef.current ||
            isFullscreenPriorityRef.current)
            ? 32
            : 120;
        if (
          !isPhotoMode &&
          curActiveVideo &&
          activeEl &&
          !activeEl.paused &&
          (isFullscreenPriorityRef.current || shouldAutoHideControlsRef.current || shouldHideCursorRef.current || isPlayerLockedRef.current) &&
          (compositorKeepaliveRef.current || fsKeepAwakeCanvasRef.current) &&
          now - compositorTickRef.current.lastMs >= keepaliveIntervalMs
        ) {
          pulseCompositorKeepalive("raf");
        }

        if (
          !isPhotoMode &&
          curActiveVideo &&
          activeEl &&
          activeEl.dataset.videoId === curActiveVideo.id &&
          !activeEl.paused &&
          !activeEl.ended &&
          !pendingJumpRef.current &&
          isSeekSettled
        ) {
          const wd = playbackWatchdogRef.current;
          const mediaT = Number.isFinite(activeEl.currentTime) ? activeEl.currentTime : 0;
          let curTotalFrames: number | null = null;
          try {
            if (typeof activeEl.getVideoPlaybackQuality === "function") {
              curTotalFrames = activeEl.getVideoPlaybackQuality()?.totalVideoFrames ?? null;
            }
          } catch {
            // ignore
          }

          if (activeEl.seeking) {
            if (wd.seekingStartWallMs === 0) {
              wd.seekingStartWallMs = now;
            }
          } else {
            wd.seekingStartWallMs = 0;
          }
          const stuckSeekingMs = wd.seekingStartWallMs > 0 ? now - wd.seekingStartWallMs : 0;

          // Only ignore active seeking briefly (<1800ms); if seeking stays wedged, do NOT deadlock watchdog recovery!
          if (!activeEl.seeking || stuckSeekingMs >= 1800) {
            if (pendingSeekForActive && !activeEl.seeking) {
              pendingVideoSeekRef.current = null;
            }

            // Expire stale recovery seek expectation after 8s so state never wedges
            if (
              wd.pendingRecoverySeekTarget !== null &&
              wd.recoverySeekIssuedWallMs > 0 &&
              now - wd.recoverySeekIssuedWallMs > 8000
            ) {
              wd.pendingRecoverySeekTarget = null;
              wd.recoverySeekIssuedWallMs = 0;
            }

            // Active Playback Stall Watchdog & Automatic Pipeline Recovery (no pause/play frame-flush & no self-resetting seek loop)
            // A clip that waits for its repaired copy stands still on purpose
            if (wd.videoId !== curActiveVideo.id || repairWaitingIdRef.current === curActiveVideo.id) {
              wd.videoId = curActiveVideo.id;
              wd.lastMediaTime = mediaT;
              wd.lastTotalFrames = curTotalFrames;
              wd.lastProgressWallMs = now;
              wd.stallStartWallMs = 0;
              wd.seekingStartWallMs = 0;
              wd.lastRecoveryWallMs = 0;
              wd.recoveryAttempts = 0;
              wd.pendingRecoverySeekTarget = null;
              wd.recoverySeekIssuedWallMs = 0;
            } else {
              const rawTimeMoved = Math.abs(mediaT - wd.lastMediaTime) > 0.002;
              const waitingOnOwnRecoverySeek =
                wd.pendingRecoverySeekTarget !== null &&
                (activeEl.seeking ||
                  activeEl.readyState < 3 ||
                  (mediaT >= wd.pendingRecoverySeekTarget - 0.1 &&
                    mediaT < wd.pendingRecoverySeekTarget + 0.15));

              if (rawTimeMoved && !waitingOnOwnRecoverySeek) {
                if (wd.stallStartWallMs > 0 && (now - wd.stallStartWallMs >= 450 || wd.recoveryAttempts > 0)) {
                  setPlaybackBuffering(false);
                  const recoveredMs = Math.round(now - wd.stallStartWallMs);
                  stallStatsRef.current.recoveries += 1;
                  reportAdvancedDiagnostic(
                    "INFO",
                    "PLAYER",
                    `[PLAYBACK-STALL-RECOVERED] "${curActiveVideo.name}" resumed advancing after ${recoveredMs}ms (${wd.recoveryAttempts} recovery step(s)) at ${mediaT.toFixed(2)}s (ready=${activeEl.readyState}).`,
                  );
                }
                wd.lastMediaTime = mediaT;
                wd.lastTotalFrames = curTotalFrames;
                wd.lastProgressWallMs = now;
                wd.stallStartWallMs = 0;
                wd.recoveryAttempts = 0;
                wd.pendingRecoverySeekTarget = null;
                wd.recoverySeekIssuedWallMs = 0;
              } else if (
                Number.isFinite(activeEl.duration) &&
                activeEl.duration > 0 &&
                mediaT < activeEl.duration - 0.15
              ) {
                // Keep synced to recovery seek target without resetting recoveryAttempts until genuine forward playback resumes
                if (waitingOnOwnRecoverySeek && rawTimeMoved) {
                  wd.lastMediaTime = mediaT;
                }
                const sinceLastProgressMs = wd.lastProgressWallMs > 0 ? now - wd.lastProgressWallMs : 0;
                // Wait >= 400ms before treating identical 24fps timestamps across 144Hz ticks as a real stall
                if (wd.stallStartWallMs === 0 && sinceLastProgressMs >= 400) {
                  wd.stallStartWallMs = wd.lastProgressWallMs;
                }
                const stallDurationMs = wd.stallStartWallMs > 0 ? now - wd.stallStartWallMs : 0;
                const framesStillDecoding =
                  curTotalFrames !== null &&
                  wd.lastTotalFrames !== null &&
                  curTotalFrames > wd.lastTotalFrames;
                if (curTotalFrames !== null && !waitingOnOwnRecoverySeek) {
                  wd.lastTotalFrames = curTotalFrames;
                }
                const stuckThresholdMs = activeEl.readyState <= 2 ? 2000 : 2400;
                if (
                  stallDurationMs >= stuckThresholdMs &&
                  now - wd.lastRecoveryWallMs >= 2400
                ) {
                  setPlaybackBuffering(true, 5500);
                  wd.lastRecoveryWallMs = now;
                  if (wd.recoveryAttempts === 0) {
                    stallStatsRef.current.count += 1;
                  }
                  const attempt = ++wd.recoveryAttempts;
                  const m = describeVideoElementMetrics(activeEl);
                  const vis = typeof document !== "undefined" ? document.visibilityState : "?";
                  const focus = typeof document !== "undefined" && typeof document.hasFocus === "function" ? document.hasFocus() : true;
                  const resStall = getRuntimeResourceSnapshot();
                  const slice5sStall = rootCauseSliceRef.current.samples.slice(-6).map((s) => s.line).join(" | ");
                  const summary = `attempt=#${attempt} stalledFor=${Math.round(stallDurationMs)}ms seekingFor=${Math.round(stuckSeekingMs)}ms at ${mediaT.toFixed(2)}s (ready=${activeEl.readyState}, seeking=${activeEl.seeking}, net=${activeEl.networkState}, bufAhead=${m?.bufferedAheadSec?.toFixed(2)}s, ranges=${m?.bufferedRanges}, frames=${m?.totalFrames}/${m?.droppedFrames}/corrupt=${m?.corruptedFrames ?? 0}, decoding=${framesStillDecoding}, q=v${resStall.videoThumbQueueLen}/a${resStall.activeVideoThumbDecoders},p${resStall.photoThumbQueueLen}/a${resStall.activePhotoThumbDecoders},f${resStall.filmstripQueueLen}/a${resStall.activeFilmstripWorkers}, vis=${vis}, focus=${focus}, cursorHidden=${shouldHideCursorRef.current})`;
                  stallStatsRef.current.lastSummary = summary;

                  reportAdvancedDiagnostic(
                    "WARN",
                    "BUFFER",
                    `[PLAYBACK-STALL-DETECTED] "${curActiveVideo.name}": ${summary} | slice5s=[${slice5sStall}]. Triggering auto-recovery.`,
                  );

                  // On the very first stall while WebGL2 is actively presenting on fullscreen/locked playback,
                  // immediately drop WebGL2 to true native <video> bypass so 4K texSubImage2D stops starving D3D11.
                  const wpNow = webglPresenterStatsRef.current;
                  const alreadyBackedOffNow = passthroughBackoffRef.current.videoId === curActiveVideo.id;
                  if (
                    wpNow &&
                    wpNow.active &&
                    !alreadyBackedOffNow &&
                    (isFullscreenPriorityRef.current || isAnyFullscreenRef.current || isPlayerLockedRef.current || wpNow.passthroughOnly)
                  ) {
                    passthroughBackoffRef.current.videoId = curActiveVideo.id;
                    setPassthroughBackoffVideoId(curActiveVideo.id);
                    reportAdvancedDiagnostic(
                      "WARN",
                      "WEBGL",
                      `[WEBGL-PRESENTER-BACKOFF] "${curActiveVideo.name}" t=${mediaT.toFixed(2)}s | triggered directly by stall #${attempt} (forcing native <video> bypass).`,
                    );
                  }

                  activeEl.preload = "auto";
                  activeEl.playbackRate = playbackRateRef.current;

                  if (attempt === 1 && !activeEl.seeking) {
                    // Non-destructive wakeup: keep decoded buffer queue intact (NO pause() flush) & commit real compositor damage rect
                    pulseCompositorKeepalive("stall-attempt-1");
                    activeEl.play().catch(() => {});
                  } else if (attempt === 2 && stallDurationMs < 5500) {
                    // Never drop readyState 2 -> 1 with a destructive +0.25s seek when the stream is already buffered and healthy
                    const bufAheadAttempt2 = m?.bufferedAheadSec ?? 0;
                    const skipSeekForBufferedDecode =
                      bufAheadAttempt2 > 2.0 &&
                      activeEl.networkState === 1 &&
                      !activeEl.error;
                    if (!skipSeekForBufferedDecode && activeEl.readyState >= 1 && !activeEl.seeking) {
                      try {
                        const seekTarget = Math.min(activeEl.duration - 0.05, Math.max(0, mediaT + 0.25));
                        wd.pendingRecoverySeekTarget = seekTarget;
                        wd.recoverySeekIssuedWallMs = now;
                        activeEl.currentTime = seekTarget;
                      } catch {
                        // ignore seek errors
                      }
                    } else {
                      pulseCompositorKeepalive("stall-attempt-2-keepbuf");
                    }
                    activeEl.play().catch(() => {});
                  } else if (stallDurationMs >= 5500 || attempt >= 3) {
                    const wcStall = watchdogCountersRef.current;
                    if (wcStall.lastHardReloadClipId !== curActiveVideo.id) {
                      wcStall.lastHardReloadClipId = curActiveVideo.id;
                      wcStall.hardReloadsOnClip = 0;
                      wcStall.consecutiveSuppressedReloads = 0;
                    }
                    const canHardReloadRateLimit =
                      wcStall.hardReloadsOnClip < 2 || now - wcStall.lastHardReloadWallMs >= 30000;
                    const bufAheadNow = m?.bufferedAheadSec ?? 0;
                    const backedOffNow = passthroughBackoffRef.current.videoId === curActiveVideo.id;
                    const escapeHatchWedged =
                      (wcStall.consecutiveSuppressedReloads >= 3 && activeEl.readyState <= 2 && !framesStillDecoding) ||
                      (backedOffNow && stallDurationMs >= 5500 && !framesStillDecoding);
                    const trulyWedged =
                      canHardReloadRateLimit &&
                      (bufAheadNow < 0.5 ||
                        activeEl.networkState === 3 ||
                        Boolean(activeEl.error) ||
                        stallDurationMs >= 10000 ||
                        escapeHatchWedged);
                    if (!trulyWedged) {
                      wcStall.hardReloadsSuppressed += 1;
                      wcStall.consecutiveSuppressedReloads += 1;
                      pulseCompositorKeepalive("reload-suppressed");
                      reportAdvancedDiagnostic(
                        "WARN",
                        "BUFFER",
                        `[STALL-HARD-RELOAD-SUPPRESSED] "${curActiveVideo.name}" kept ${bufAheadNow.toFixed(2)}s buffer intact at ${mediaT.toFixed(2)}s (stalledFor=${Math.round(stallDurationMs)}ms, net=${activeEl.networkState}, decoding=${framesStillDecoding}, seeking=${activeEl.seeking}, suppressed=${wcStall.hardReloadsSuppressed}, consec=${wcStall.consecutiveSuppressedReloads}, backedOff=${backedOffNow}).`,
                      );
                      const allowBufferedNudge =
                        bufAheadNow <= 2.0 ||
                        stallDurationMs >= 9000 ||
                        (stallDurationMs >= 4800 && activeEl.readyState <= 2 && !framesStillDecoding && activeEl.networkState === 1);
                      if (allowBufferedNudge && !activeEl.seeking && !framesStillDecoding && activeEl.readyState >= 1) {
                        try {
                          const stepSec = bufAheadNow > 2.0 ? 0.08 : 0.15;
                          const nudgeTarget = Math.min(activeEl.duration - 0.05, Math.max(0, mediaT + stepSec));
                          wd.pendingRecoverySeekTarget = nudgeTarget;
                          wd.recoverySeekIssuedWallMs = now;
                          activeEl.currentTime = nudgeTarget;
                        } catch {
                          // ignore seek errors
                        }
                      }
                      activeEl.play().catch(() => {});
                    } else {
                      wcStall.consecutiveSuppressedReloads = 0;
                      wcStall.hardReloadsOnClip += 1;
                      wcStall.lastHardReloadWallMs = now;
                      reportAdvancedDiagnostic(
                        "WARN",
                        "BUFFER",
                        `[STALL-HARD-RELOAD-EXEC] "${curActiveVideo.name}" re-opening stream at ${mediaT.toFixed(2)}s (stalledFor=${Math.round(stallDurationMs)}ms, bufAhead=${bufAheadNow.toFixed(2)}s, escapeHatch=${escapeHatchWedged}, clipReloads=${wcStall.hardReloadsOnClip}).`,
                      );
                      // Hard stream re-open at exact timestamp when byte-range pipeline or HEVC decoder is genuinely wedged
                      const reloadUrl = activeEl.currentSrc || activeEl.src;
                      if (reloadUrl) {
                        watchdogCountersRef.current.hardReloadsExecuted += 1;
                        reloadGuardRef.current = { activeUntilMs: now + 3000, targetTimeSec: mediaT };
                        pendingVideoSeekRef.current = {
                          videoId: curActiveVideo.id,
                          targetTime: mediaT,
                          reqId: Date.now() + Math.random(),
                          autoPlay: true,
                          applied: false,
                        };
                        lastJumpTimeRef.current = now;
                        const targetVidId = curActiveVideo.id;
                        activeEl.addEventListener(
                          "loadedmetadata",
                          () => {
                            if (activeEl.dataset.videoId !== targetVidId) return;
                            if (mediaT > 0.05 && Number.isFinite(activeEl.duration) && mediaT < activeEl.duration) {
                              activeEl.currentTime = mediaT;
                            }
                            activeEl.playbackRate = playbackRateRef.current;
                            if (isPlayingRef.current) {
                              activeEl.play().catch(() => {});
                            }
                          },
                          { once: true },
                        );
                        activeEl.src = reloadUrl;
                        activeEl.load();
                        wd.stallStartWallMs = 0;
                        wd.lastProgressWallMs = now;
                        wd.seekingStartWallMs = 0;
                        wd.recoveryAttempts = 0;
                        wd.pendingRecoverySeekTarget = null;
                        wd.recoverySeekIssuedWallMs = 0;
                      }
                    }
                  }
                }
              }
            }
          }

          // Pre-buffer next clip ahead of clip finish based on Pre-Buffer preference
          const leadSec = getPreloadLeadSec(preloadBufferRef.current);
          if (leadSec > 0) {
            const effDurForPreload = getEffectiveDurationSec(curActiveVideo);
            const clipBaseOffset = (curActiveVideo as any).flagStartOffsetSec || 0;
            const remainingRealSec = Math.max(0, effDurForPreload - (activeEl.currentTime - clipBaseOffset)) / Math.max(0.1, playbackRate);
            if (remainingRealSec <= leadSec) {
              preloadNextVideoIfReadyRef.current();
            }
          }

          const baseOffset = (curActiveVideo as any).flagStartOffsetSec || 0;
          const videoTimeMs =
            curActiveVideo.startTime + (activeEl.currentTime - baseOffset) * 1000;

          // If playing a video selected from search results, check if we reached the clip boundary
          if (
            searchPlaybackRef.current?.active &&
            searchPlaybackRef.current.videoId === curActiveVideo.id &&
            curActiveVideo.duration > 0 &&
            activeEl.currentTime >= curActiveVideo.duration - 0.15
          ) {
            handleSearchVideoEndedRef.current(curActiveVideo.id);
            return;
          }

          // Stitched Flag Playback Boundary: Play ONLY the specified ranges for flags and advance smoothly
          const isFlagSegment = (curActiveVideo as any).flagId !== undefined || (curActiveVideo as any).flagStartOffsetSec !== undefined;
          const flagEndLimitSec = (curActiveVideo as any).flagEndOffsetSec !== undefined
            ? (curActiveVideo as any).flagEndOffsetSec
            : (isFlagSegment ? baseOffset + curActiveVideo.duration : undefined);

          if (isFlagSegment && flagEndLimitSec !== undefined && activeEl.currentTime >= flagEndLimitSec - 0.05) {
            transitionToNextItemOrGapRef.current(curActiveVideo, "stitched-flag-advance", activeEl);
            animationFrameId = requestAnimationFrame(loop);
            return;
          }

          // Zoom Playback Handling: Keep playback strictly inside the zoomed Footage Scrub bar timeline
          if (
            continuousZoomStateRef.current &&
            zoomSliderRef.current > 0
          ) {
            const { startContig, endContig, spanContig } = continuousZoomStateRef.current;
            let currentContig = 0;
            const currentBlock = curContinuousMap.blocks.find((b) => b.id === curActiveVideo.id);
            if (currentBlock) {
              const timeInBlock = Math.max(0, Math.min(videoTimeMs - currentBlock.startTime, currentBlock.duration * 1000));
              currentContig = currentBlock.contigStart + timeInBlock;
            }

          if (
            zoomPlaybackModeRef.current === "loop" &&
            !isRepeatingActiveVideoRef.current
          ) {
            // In Loop mode: when playhead reaches the end of the zoomed range (or falls outside), loop back to beginning
            if (currentContig >= endContig - 40 || currentContig < startContig - 200) {
                const clampedStartContig = Math.max(0, startContig);
                const startBlock = findContigBlockBinarySearchRef.current(clampedStartContig) || curContinuousMap.blocks[0];
                const loopStartTime = startBlock
                  ? startBlock.startTime + Math.max(0, clampedStartContig - startBlock.contigStart)
                  : getGlobalTimeFromContigRef.current(clampedStartContig);
                if (loopStartTime !== null) {
                  const targetOffsetSec = startBlock ? Math.max(0, (loopStartTime - startBlock.startTime) / 1000) : 0;
                  setLastManualScrubTime(null);
                  if (startBlock) {
                    activeVideoRef.current = startBlock;
                    setActiveVideoId(startBlock.id);
                  }
                  currentTimestampRef.current = loopStartTime;
                  setCurrentTimestamp(loopStartTime);
                  setGlobalFocusTime(loopStartTime);

                  if (startBlock) {
                    if (activeEl && activeEl.dataset.videoId === startBlock.id && activeEl.readyState >= 1) {
                      activeEl.currentTime = targetOffsetSec;
                      activeEl.play().catch(() => {});
                    } else {
                      pendingJumpRef.current = {
                        timestamp: loopStartTime,
                        videoId: startBlock.id,
                        offsetSec: targetOffsetSec,
                        reqId: Date.now() + Math.random(),
                        requestedAt: Date.now(),
                        autoPlay: true,
                        fromSearch: false,
                      };
                      lastJumpTimeRef.current = performance.now();
                      executeJumpRef.current("zoom-loop");
                    }
                  }
                  animationFrameId = requestAnimationFrame(loop);
                  return;
                }
              }
            } else {
              // In Continuous mode: if playhead approaches within 12% of the right edge, pan window forward smoothly
              if (currentContig >= endContig - spanContig * 0.12 || currentContig < startContig) {
                let newStart = currentContig - spanContig * 0.35;
                if (newStart < 0) newStart = 0;
                if (newStart + spanContig > curContinuousMap.totalContig) {
                  newStart = Math.max(0, curContinuousMap.totalContig - spanContig);
                }
                const newEnd = newStart + spanContig;
                const updated = { startContig: newStart, endContig: newEnd, spanContig, centerContig: currentContig };
                setContinuousZoomState(updated);
                continuousZoomStateRef.current = updated;
              }
            }
          }

          // Flag Range / Time Range Enforced Boundary & Continuous Loop
          if (timeRangeEnd > 0 && videoTimeMs >= timeRangeEnd) {
            if (isRepeatingActiveVideoRef.current) {
              transitionToNextItemOrGapRef.current(curActiveVideo, "repeat-active-range", activeEl);
              animationFrameId = requestAnimationFrame(loop);
              return;
            }
            if (forceContinuousPlay) {
              const loopTargetTime = timeRangeStart > 0 ? timeRangeStart : (curSortedVideos[0]?.startTime || 0);
              const targetBlock = curSortedVideos.find(
                (v) => v.startTime <= loopTargetTime && v.startTime + v.duration * 1000 > loopTargetTime
              ) || curSortedVideos[0];

              const targetBaseOffset = (targetBlock as any)?.flagStartOffsetSec || 0;
              const targetOffsetWithinSegment = targetBlock ? Math.max(0, (loopTargetTime - targetBlock.startTime) / 1000) : 0;
              const targetFileSeek = targetBaseOffset + targetOffsetWithinSegment;

              setLastManualScrubTime(null);
              currentTimestampRef.current = loopTargetTime;
              setCurrentTimestamp(loopTargetTime);
              setGlobalFocusTime(loopTargetTime);

              if (targetBlock) {
                if (activeEl && activeEl.dataset.videoId === targetBlock.id && activeEl.readyState >= 1) {
                  activeEl.currentTime = targetFileSeek;
                  activeEl.play().catch(() => {});
                } else {
                  pendingJumpRef.current = {
                    timestamp: loopTargetTime,
                    videoId: targetBlock.id,
                    offsetSec: targetOffsetWithinSegment,
                    reqId: Date.now() + Math.random(),
                    requestedAt: Date.now(),
                    autoPlay: true,
                    fromSearch: false,
                  };
                  lastJumpTimeRef.current = performance.now();
                  executeJumpRef.current("range-loop");
                }
              }
              animationFrameId = requestAnimationFrame(loop);
              return;
            } else {
              setIsPlaying(false);
              if (activeEl && !activeEl.paused) {
                activeEl.pause();
              }
              currentTimestampRef.current = timeRangeEnd;
              setCurrentTimestamp(timeRangeEnd);
              setGlobalFocusTime(timeRangeEnd);
              return;
            }
          }

          currentTimestampRef.current = videoTimeMs;

          if (lastManualScrubTimeRef.current !== null) {
            const diff = Math.abs(videoTimeMs - lastManualScrubTimeRef.current);
            const elapsed = now - lastManualScrubSetTimeRef.current;
            if (diff > 800 && elapsed < 1500) {
              // Video hasn't caught up to the scrub/wheel time yet, hold display
            } else {
              setLastManualScrubTime(null);
              if (!pendingJumpRef.current) {
                if (Math.abs(videoTimeMs - lastPlaybackStateUpdateTsRef.current) >= 15 || now - lastPlaybackStateUpdateTsRef.current > 40) {
                  lastPlaybackStateUpdateTsRef.current = videoTimeMs;
                  setCurrentTimestamp(videoTimeMs);
                }
                if (now - lastPlaybackFocusDispatchMsRef.current > 100) {
                  lastPlaybackFocusDispatchMsRef.current = now;
                  setGlobalFocusTime(videoTimeMs);
                }
              }
            }
          } else if (!pendingJumpRef.current) {
            // Smooth Playback Optimization: Update currentTimestampRef instantly, throttle React state updates
            if (
              undockedPopupRef.current
                ? now - lastUndockedStateUpdateMsRef.current >= UNDOCKED_STATE_INTERVAL_MS
                : Math.abs(videoTimeMs - lastPlaybackStateUpdateTsRef.current) >= 15 ||
                  now - lastPlaybackStateUpdateTsRef.current > 40
            ) {
              lastUndockedStateUpdateMsRef.current = now;
              lastPlaybackStateUpdateTsRef.current = videoTimeMs;
              setCurrentTimestamp(videoTimeMs);
            }
            if (now - lastPlaybackFocusDispatchMsRef.current > 100) {
              lastPlaybackFocusDispatchMsRef.current = now;
              setGlobalFocusTime(videoTimeMs);
            }
          }

          // Watch History Tracking (> 2 seconds of actual playback)
          if (curActiveVideo) {
            if (
              !currentWatchCandidateRef.current ||
              currentWatchCandidateRef.current.video.id !== curActiveVideo.id
            ) {
              currentWatchCandidateRef.current = {
                video: curActiveVideo,
                timestamp: videoTimeMs,
                fromSearch: false,
              };
              watchPlaybackMsRef.current = 0;
              watchRecordedRef.current = false;
            } else if (!watchRecordedRef.current) {
              // If the user scrubbed/jumped significantly within the same clip before recording, track the new position
              if (Math.abs(videoTimeMs - currentWatchCandidateRef.current.timestamp) > 10000) {
                currentWatchCandidateRef.current.timestamp = videoTimeMs;
                watchPlaybackMsRef.current = 0;
              }
              watchPlaybackMsRef.current += Math.min(dt, 200);
              if (watchPlaybackMsRef.current >= 2000) {
                watchRecordedRef.current = true;
                const cand = currentWatchCandidateRef.current;
                const candAny = cand.video as any;
                const isStitchedFlag = Boolean(candAny.flagId);
                const resolvedAlbumId = isStitchedFlag
                  ? candAny.albumId || activeAlbumRef.current?.id
                  : activeAlbumRef.current?.id || candAny.albumId;
                const resolvedAlbumName = isStitchedFlag
                  ? candAny.albumName || activeAlbumRef.current?.name
                  : activeAlbumRef.current?.name || candAny.albumName;
                const resolvedAbsPath =
                  cand.video.absolutePath ||
                  (cand.video.file as any)?.absolutePath ||
                  candAny.originalAbsolutePath;
                const resolvedRelPath =
                  cand.video.relativePath || cand.video.file?.webkitRelativePath;
                const resolvedDirPath =
                  candAny.directoryPath ||
                  (resolvedAbsPath ? resolvedAbsPath.replace(/[\\/][^\\/]+$/, "") : "") ||
                  getCleanFolderPath(cand.video) ||
                  "";
                addWatchHistoryPoint({
                  videoId: candAny.originalVideoId || cand.video.id,
                  videoName: cand.video.name,
                  folderPath:
                    getCleanFolderPath(cand.video) ||
                    (cand.video.file as any)?.webkitRelativePath ||
                    "",
                  directoryPath: resolvedDirPath || undefined,
                  timestamp: cand.timestamp,
                  dateFormatted: new Date(
                    cand.video.startTime,
                  ).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }),
                  durationSec: Math.round(cand.video.duration || 0),
                  thumbnailUrl: thumbnailCache.get(cand.video.id) || undefined,
                  albumId: resolvedAlbumId,
                  albumName: resolvedAlbumName,
                  absolutePath: resolvedAbsPath,
                  relativePath: resolvedRelPath,
                  fileSize: cand.video.size,
                  lastModified: cand.video.lastModified,
                  videoStartTimeMs: cand.video.startTime,
                  isPhoto: isPhoto(cand.video.file as unknown as File),
                  rotation: cand.video.rotation,
                });
                reportDiagnostic(
                  "INFO",
                  "PLAYER",
                  `Recorded watch history for "${cand.video.name}" after 2s playback at ${new Date(
                    cand.timestamp,
                  ).toLocaleTimeString()}`,
                );
              }
            }

            // Active stream health check: verify video frames are actually decoding during playback
            if (!hasVerifiedVideoFramesRef.current) {
              checkStreamHealthForElementRef.current(activeEl, curActiveVideo, "playback-loop");
            }
          }
        } else {
          // Video is seeking, loading, starting, or we are playing a photo / gap.
          if (!isPhotoMode && activeEl && activeEl.seeking) {
            // Let hardware seek finish; hold playhead steady without synthetic advancement
          } else if (lastManualScrubTimeRef.current !== null) {
            const elapsed = now - lastManualScrubSetTimeRef.current;
            if (elapsed >= 1500) {
              setLastManualScrubTime(null);
            }
          } else {
            const computeNextTimestamp = (prev: number): number => {
              if (curActiveVideo && !isPhotoMode) {
                const effDur = getEffectiveDurationSec(curActiveVideo);
                const end = curActiveVideo.startTime + effDur * 1000;

                // Only treat activeEl.error as a fatal codec failure when activeEl actually belongs to curActiveVideo,
                // and never auto-skip YouTube items on element error (YouTube displays its dedicated Retry / Skip modal + telemetry).
                const activeElMatchesItem = Boolean(activeEl && activeEl.dataset.videoId === curActiveVideo.id);
                const isYouTubePending = Boolean(
                  curActiveVideo.isYouTube &&
                    (ytStreamResolvingRef.current || ytStreamErrorRef.current || !activeElMatchesItem),
                );
                const isCodecUnsupported =
                  !isYouTubePending &&
                  !curActiveVideo.isYouTube &&
                  (codecWarningRef.current || (activeElMatchesItem && activeEl!.error !== null));
                if (isCodecUnsupported) {
                  const nextItem = findNextPlayableInSorted(curSortedVideos, curActiveVideo);
                  if (nextItem) {
                    reportAdvancedDiagnostic("WARN", "PLAYER", `[CODEC-UNSUPPORTED] Video "${curActiveVideo.name}" cannot be decoded. Auto-skipping to "${nextItem.name}" to prevent player lockup.`);
                    setActiveVideoId(nextItem.id);
                    return nextItem.startTime;
                  } else {
                    setIsPlaying(false);
                    return prev;
                  }
                }

                // Wait for pending jump / seek / metadata load / async play() start instead of drifting synthetically
                if (pendingJumpRef.current || pendingVideoSeekRef.current) {
                  return prev;
                }

                if (activeEl && activeEl.dataset.videoId === curActiveVideo.id) {
                  const baseOffsetForEnd = (curActiveVideo as any)?.flagStartOffsetSec || 0;
                  const clipEndTargetSec =
                    (curActiveVideo as any)?.flagEndOffsetSec !== undefined
                      ? (curActiveVideo as any).flagEndOffsetSec
                      : baseOffsetForEnd + effDur;
                  const reachedEnd =
                    activeEl.ended ||
                    (activeEl.duration > 0 && clipEndTargetSec > 0 && activeEl.currentTime >= Math.min(activeEl.duration, clipEndTargetSec) - 0.08);
                  if (!reachedEnd) {
                    if (activeEl.paused && activeEl.readyState >= 2 && !activeEl.seeking && now - lastPlayRetryTimeRef.current > 200) {
                      lastPlayRetryTimeRef.current = now;
                      activeEl.play().catch(() => {});
                    }
                    // Hold current timestamp steady while active video buffers/starts/seeks
                    if (prev >= curActiveVideo.startTime - 100 && prev <= end + 200) {
                      return prev;
                    }
                  } else {
                    if (
                      !isRepeatingActiveVideoRef.current &&
                      continuousZoomStateRef.current &&
                      zoomSliderRef.current > 0 &&
                      zoomPlaybackModeRef.current === "loop"
                    ) {
                      const curBlock = curContinuousMap.blockById.get(curActiveVideo.id);
                      const { startContig, endContig } = continuousZoomStateRef.current;
                      if (curBlock && curBlock.contigEnd >= endContig - 40) {
                        const clampedStartContig = Math.max(0, startContig);
                        const startBlock = findContigBlockBinarySearchRef.current(clampedStartContig) || curContinuousMap.blocks[0];
                        if (startBlock) {
                          const loopStartTime = startBlock.startTime + Math.max(0, clampedStartContig - startBlock.contigStart);
                          const targetOffsetSec = Math.max(0, (loopStartTime - startBlock.startTime) / 1000);
                          activeVideoRef.current = startBlock;
                          setActiveVideoId(startBlock.id);
                          currentTimestampRef.current = loopStartTime;
                          if (activeEl.dataset.videoId === startBlock.id && activeEl.readyState >= 1) {
                            activeEl.currentTime = targetOffsetSec;
                            activeEl.play().catch(() => {});
                          } else {
                            pendingJumpRef.current = {
                              timestamp: loopStartTime,
                              videoId: startBlock.id,
                              offsetSec: targetOffsetSec,
                              reqId: Date.now() + Math.random(),
                              requestedAt: Date.now(),
                              autoPlay: true,
                              fromSearch: false,
                            };
                            lastJumpTimeRef.current = performance.now();
                            executeJumpRef.current("zoom-loop");
                          }
                          return loopStartTime;
                        }
                      }
                    }
                    transitionToNextItemOrGapRef.current(curActiveVideo, "auto-advance", activeEl);
                    return currentTimestampRef.current;
                  }
                } else if (prev >= curActiveVideo.startTime - 100 && prev < end - 50) {
                  // Waiting for DOM element to bind to curActiveVideo
                  return prev;
                } else {
                  transitionToNextItemOrGapRef.current(curActiveVideo, "auto-advance", activeEl);
                  return currentTimestampRef.current;
                }
              }

              let isPhotoBuffering = false;
              if (curActiveVideo && isPhotoMode) {
                 const currentIndex = curSortedVideos.findIndex(v => v.id === curActiveVideo.id);
                 if (currentIndex !== -1) {
                    const currentKey = curActiveVideo.id || curActiveVideo.name || (curActiveVideo.file as any);
                    const nextPhotoVid = curSortedVideos[currentIndex + 1];
                    const nextKey = nextPhotoVid ? (nextPhotoVid.id || nextPhotoVid.name || (nextPhotoVid.file as any)) : "";

                    const isCurrentLoaded = loadedPhotosRef.current.has(currentKey);
                    const isNextLoaded = !nextPhotoVid || !(isPhoto(nextPhotoVid.file as any) || isPhoto(nextPhotoVid.name)) || loadedPhotosRef.current.has(nextKey);

                    const effDur = getEffectiveDurationSec(curActiveVideo);
                    const photoEndTime = curActiveVideo.startTime + effDur * 1000;
                    const timeRemaining = photoEndTime - prev;

                    if (timeRemaining > 20) {
                      isPhotoBuffering = false;
                    } else if (!isCurrentLoaded) {
                      isPhotoBuffering = true;
                    } else if (!isNextLoaded && timeRemaining <= 0) {
                      const nowTime = performance.now();
                      if (lastPhotoUnderrunTimeRef.current === 0) {
                        lastPhotoUnderrunTimeRef.current = nowTime;
                      }
                      if (nowTime - lastPhotoUnderrunTimeRef.current < 350) {
                        isPhotoBuffering = true;
                      } else {
                        isPhotoBuffering = false;
                      }
                    }
                 }
              }

              if (isPhotoBuffering) {
                return prev;
              } else if (isPhotoMode) {
                 lastPhotoUnderrunTimeRef.current = 0;
                 photoUnderrunCountRef.current = 0;

                 if (curActiveVideo) {
                   if (
                     !currentWatchCandidateRef.current ||
                     currentWatchCandidateRef.current.video.id !== curActiveVideo.id
                   ) {
                     currentWatchCandidateRef.current = {
                       video: curActiveVideo,
                       timestamp: prev,
                       fromSearch: false,
                     };
                     watchPlaybackMsRef.current = 0;
                     watchRecordedRef.current = false;
                     } else if (!watchRecordedRef.current) {
                       watchPlaybackMsRef.current += Math.min(dt, 200);
                       if (watchPlaybackMsRef.current >= 2000) {
                         watchRecordedRef.current = true;
                         const cand = currentWatchCandidateRef.current;
                         const candAny = cand.video as any;
                         const isStitchedFlag = Boolean(candAny.flagId);
                         const resolvedAlbumId = isStitchedFlag
                           ? candAny.albumId || activeAlbumRef.current?.id
                           : activeAlbumRef.current?.id || candAny.albumId;
                         const resolvedAlbumName = isStitchedFlag
                           ? candAny.albumName || activeAlbumRef.current?.name
                           : activeAlbumRef.current?.name || candAny.albumName;
                         const resolvedAbsPath =
                           cand.video.absolutePath ||
                           (cand.video.file as any)?.absolutePath ||
                           candAny.originalAbsolutePath;
                         const resolvedRelPath =
                           cand.video.relativePath || cand.video.file?.webkitRelativePath;
                         const resolvedDirPath =
                           candAny.directoryPath ||
                           (resolvedAbsPath ? resolvedAbsPath.replace(/[\\/][^\\/]+$/, "") : "") ||
                           getCleanFolderPath(cand.video) ||
                           "";
                         addWatchHistoryPoint({
                           videoId: candAny.originalVideoId || cand.video.id,
                           videoName: cand.video.name,
                           folderPath:
                             getCleanFolderPath(cand.video) ||
                             (cand.video.file as any)?.webkitRelativePath ||
                             "",
                           directoryPath: resolvedDirPath || undefined,
                           timestamp: cand.timestamp,
                           dateFormatted: new Date(
                             cand.video.startTime,
                           ).toLocaleDateString(undefined, {
                             month: "short",
                             day: "numeric",
                             year: "numeric",
                           }),
                           durationSec: Math.round(cand.video.duration || 0),
                           thumbnailUrl: thumbnailCache.get(cand.video.id) || undefined,
                           albumId: resolvedAlbumId,
                           albumName: resolvedAlbumName,
                           absolutePath: resolvedAbsPath,
                           relativePath: resolvedRelPath,
                           fileSize: cand.video.size,
                           lastModified: cand.video.lastModified,
                           videoStartTimeMs: cand.video.startTime,
                           isPhoto: isPhoto(cand.video.file as unknown as File),
                           rotation: cand.video.rotation,
                         });
                       }
                     }
                 }
              }

              let next = prev + dt * playbackRate;

              // If currently playing a photo (curActiveVideo in photo mode), keep playback anchored
              // strictly to the active photo and advance sequentially in sortedVideos upon completion
              // instead of binary-searching wall-clock time (which can jump backward into overlapping videos).
              if (curActiveVideo && isPhotoMode) {
                const effDur = getEffectiveDurationSec(curActiveVideo);
                const photoEnd = curActiveVideo.startTime + effDur * 1000;

                if (
                  searchPlaybackRef.current?.active &&
                  searchPlaybackRef.current.videoId === curActiveVideo.id &&
                  next >= photoEnd
                ) {
                  const handled = handleSearchVideoEndedRef.current(searchPlaybackRef.current.videoId);
                  if (handled) {
                    return Math.max(curActiveVideo.startTime, photoEnd - 150);
                  }
                }

                if (next < photoEnd) {
                  if (timeRangeEnd > 0 && next > timeRangeEnd) {
                    if (isRepeatingActiveVideoRef.current) {
                      transitionToNextItemOrGapRef.current(curActiveVideo, "repeat-photo-range", activeEl);
                      return currentTimestampRef.current;
                    }
                    if (
                      continuousZoomStateRef.current &&
                      zoomSliderRef.current > 0 &&
                      zoomPlaybackModeRef.current === "loop"
                    ) {
                      const clampedStartContig = Math.max(0, continuousZoomStateRef.current.startContig);
                      const startBlock = findContigBlockBinarySearchRef.current(clampedStartContig) || curContinuousMap.blocks[0];
                      if (startBlock) {
                        activeVideoRef.current = startBlock;
                        setActiveVideoId(startBlock.id);
                        return startBlock.startTime + Math.max(0, clampedStartContig - startBlock.contigStart);
                      }
                    }
                    if (forceContinuousPlay && curSortedVideos.length > 0) {
                      const loopTargetTime = timeRangeStart > 0 ? timeRangeStart : curSortedVideos[0].startTime;
                      const targetBlock = curSortedVideos.find(
                        (v) => v.startTime <= loopTargetTime && v.startTime + v.duration * 1000 > loopTargetTime
                      ) || curSortedVideos[0];
                      if (targetBlock) {
                        activeVideoRef.current = targetBlock;
                        setActiveVideoId(targetBlock.id);
                      }
                      return loopTargetTime;
                    } else {
                      setIsPlaying(false);
                      return Math.max(curActiveVideo.startTime, Math.min(photoEnd - 50, timeRangeEnd));
                    }
                  }
                  return next;
                }

                // Photo duration completed -> zoom loop or sequential stitch advance
                if (
                  !isRepeatingActiveVideoRef.current &&
                  continuousZoomStateRef.current &&
                  zoomSliderRef.current > 0 &&
                  zoomPlaybackModeRef.current === "loop"
                ) {
                  const curBlock = curContinuousMap.blockById.get(curActiveVideo.id);
                  const { startContig, endContig } = continuousZoomStateRef.current;
                  if (curBlock && curBlock.contigEnd >= endContig - 40) {
                    const clampedStartContig = Math.max(0, startContig);
                    const startBlock = findContigBlockBinarySearchRef.current(clampedStartContig) || curContinuousMap.blocks[0];
                    if (startBlock) {
                      const loopStartTime = startBlock.startTime + Math.max(0, clampedStartContig - startBlock.contigStart);
                      activeVideoRef.current = startBlock;
                      setActiveVideoId(startBlock.id);
                      return loopStartTime;
                    }
                  }
                }

                transitionToNextItemOrGapRef.current(curActiveVideo, "auto-advance", activeEl);
                if (
                  gapHoldRef.current ||
                  activeVideoRef.current?.id !== curActiveVideo.id ||
                  isRepeatingActiveVideoRef.current
                ) {
                  return currentTimestampRef.current;
                }
                return Math.max(curActiveVideo.startTime, photoEnd - 50);
              }

              // Gap skipping logic (only reached when there is no active item, e.g. timeline gap)
              let currentVid: VideoFile | undefined = undefined;
              let bLow = 0,
                bHigh = curSortedVideos.length - 1;
              let bIter = 0;
              while (bLow <= bHigh && bIter++ < 100) {
                const mid = Math.floor((bLow + bHigh) / 2);
                const v = curSortedVideos[mid];
                const effDur = getEffectiveDurationSec(v);
                const end = v.startTime + effDur * 1000;
                if (next >= v.startTime && next < end) {
                  currentVid = v;
                  break;
                } else if (next < v.startTime) {
                  bHigh = mid - 1;
                } else {
                  bLow = mid + 1;
                }
              }
              if (
                searchPlaybackRef.current?.active &&
                (!currentVid || (currentVid && currentVid.id !== searchPlaybackRef.current.videoId))
              ) {
                const handled = handleSearchVideoEndedRef.current(searchPlaybackRef.current.videoId);
                if (handled) {
                  const endPos = curActiveVideo
                    ? curActiveVideo.startTime + Math.max(0, curActiveVideo.duration * 1000 - 150)
                    : prev;
                  return endPos;
                }
              }

              if (!currentVid) {
                if (isRepeatingActiveVideoRef.current && curActiveVideo) {
                  next = curActiveVideo.startTime;
                  if (videoRef.current && videoRef.current.dataset.videoId === curActiveVideo.id) {
                    const baseOffset = (curActiveVideo as any)?.flagStartOffsetSec || 0;
                    videoRef.current.currentTime = baseOffset;
                    videoRef.current.play().catch(() => {});
                  }
                } else if (
                  continuousZoomStateRef.current &&
                  zoomSliderRef.current > 0 &&
                  zoomPlaybackModeRef.current === "loop"
                ) {
                  const loopStartTime = getGlobalTimeFromContigRef.current(
                    Math.max(0, continuousZoomStateRef.current.startContig)
                  );
                  if (loopStartTime !== null) {
                    next = loopStartTime;
                  }
                } else {
                  let nextVid: VideoFile | undefined = curActiveVideo
                    ? findNextPlayableInSorted(curSortedVideos, curActiveVideo)
                    : undefined;

                  if (!nextVid && curSortedVideos.length > 0) {
                    const curStart = curActiveVideo ? curActiveVideo.startTime : prev;
                    nextVid = curSortedVideos.find(
                      (v) => v.startTime > curStart && v.id !== curActiveVideo?.id,
                    );
                  }

                  if (nextVid) {
                    if (autoplayDelayRef.current > 0 && curActiveVideo) {
                      transitionToNextItemOrGapRef.current(curActiveVideo, "auto-advance-gap", activeEl);
                      return currentTimestampRef.current;
                    }
                    advanceImmediatelyToVideoRef.current(nextVid, "auto-advance");
                    return nextVid.startTime;
                  } else {
                    if (
                      continuousZoomStateRef.current &&
                      zoomSliderRef.current > 0 &&
                      zoomPlaybackModeRef.current === "loop"
                    ) {
                      const loopStartTime = getGlobalTimeFromContigRef.current(
                        Math.max(0, continuousZoomStateRef.current.startContig)
                      );
                      if (loopStartTime !== null) {
                        next = loopStartTime;
                      } else {
                        setIsPlaying(false);
                        const lastV = curSortedVideos[curSortedVideos.length - 1];
                        return lastV
                          ? lastV.startTime + lastV.duration * 1000 - 150
                          : prev;
                      }
                    } else if (forceContinuousPlay && curSortedVideos.length > 0) {
                      if (autoplayDelayRef.current > 0 && curActiveVideo) {
                        transitionToNextItemOrGapRef.current(curActiveVideo, "loop-gap", activeEl);
                        return currentTimestampRef.current;
                      }
                      advanceImmediatelyToVideoRef.current(curSortedVideos[0], "loop-restart");
                      return curSortedVideos[0].startTime;
                    } else {
                      setIsPlaying(false);
                      const lastV = curSortedVideos[curSortedVideos.length - 1];
                      return lastV
                        ? lastV.startTime + lastV.duration * 1000 - 150
                        : prev;
                    }
                  }
                }
              }

              if (timeRangeEnd > 0 && next > timeRangeEnd) {
                if (
                  continuousZoomStateRef.current &&
                  zoomSliderRef.current > 0 &&
                  zoomPlaybackModeRef.current === "loop"
                ) {
                  const loopStartTime = getGlobalTimeFromContigRef.current(
                    Math.max(0, continuousZoomStateRef.current.startContig)
                  );
                  if (loopStartTime !== null) {
                    return loopStartTime;
                  }
                }
                if (forceContinuousPlay && curSortedVideos.length > 0) {
                  const loopTargetTime = timeRangeStart > 0 ? timeRangeStart : curSortedVideos[0].startTime;
                  const targetBlock = curSortedVideos.find(
                    (v) => v.startTime <= loopTargetTime && v.startTime + v.duration * 1000 > loopTargetTime
                  ) || curSortedVideos[0];
                  if (targetBlock && targetBlock.id !== curActiveVideo?.id) {
                    setActiveVideoId(targetBlock.id);
                  }
                  return loopTargetTime;
                } else {
                  setIsPlaying(false);
                  const lastV = curSortedVideos[curSortedVideos.length - 1];
                  return lastV
                    ? lastV.startTime + lastV.duration * 1000 - 150
                    : timeRangeEnd;
                }
              }
              return next;
            };

            const prev = currentTimestampRef.current;
            const res = computeNextTimestamp(prev);
            if (res !== prev) {
              currentTimestampRef.current = res;
              setCurrentTimestamp(res);
            }
            if (pendingJumpRef.current) {
              executeJumpRef.current("auto-advance");
            }
          }
        }
      }
      animationFrameId = requestAnimationFrame(loop);
    };

    if (isPlaying && isActive) {
      lastTime = performance.now();
      animationFrameId = requestAnimationFrame(loop);
    }

    return () => cancelAnimationFrame(animationFrameId);
  }, [
    isPlaying,
    isActive,
    playbackRate,
    timeRangeStart,
    timeRangeEnd,
    forceContinuousPlay,
    setLastManualScrubTime,
  ]);

  const handleMouseLeave = () => {
    hoveredZoomIndexRef.current = null;
    leaveGaplessBar();
    scheduleHoverState(null);
  };

  const renderGaplessFillProgress = () =>
    gaplessFillPercent !== null && (
      <div
        role="progressbar"
        aria-label="Thumbnail Generation In Progress"
        aria-valuenow={gaplessFillPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="absolute inset-0 z-20 pointer-events-none select-none flex items-center justify-center"
      >
        <span className="px-2 py-0.5 rounded-full bg-black/85 border border-blue-400/60 text-[10px] leading-tight font-semibold text-white whitespace-nowrap tabular-nums shadow">
          Thumbnail Generation In Progress: {gaplessFillPercent}%
        </span>
        <span className="absolute inset-x-0 bottom-0 h-1 bg-black/70 rounded-b overflow-hidden">
          <span
            className="block h-full transition-[width] duration-300"
            style={{
              width: `${gaplessFillPercent}%`,
              background: "linear-gradient(90deg, #2563eb, #93c5fd, #2563eb)",
              backgroundSize: "200% 100%",
              animation: "ds867ShimmerBar 1.4s linear infinite",
            }}
          />
        </span>
      </div>
    );

  const formatNomenclatureSpan = (ms: number): string => {
    if (ms <= 0) return "0 Hours";
    let seconds = Math.floor(ms / 1000);
    let minutes = Math.floor(seconds / 60);
    let hours = Math.floor(minutes / 60);
    let days = Math.floor(hours / 24);

    // Approximate periods
    const years = Math.floor(days / 365);
    days = days % 365;
    const months = Math.floor(days / 30);
    days = days % 30;
    hours = hours % 24;

    const parts: string[] = [];
    if (years > 0) parts.push(`${years} ${years === 1 ? "Year" : "Years"}`);
    if (months > 0)
      parts.push(`${months} ${months === 1 ? "Month" : "Months"}`);
    if (days > 0) parts.push(`${days} ${days === 1 ? "Day" : "Days"}`);
    if (hours > 0 || parts.length === 0)
      parts.push(`${hours} ${hours === 1 ? "Hour" : "Hours"}`);

    return parts.join(", ");
  };

  const isFlagActive = Boolean((activeVideo as any)?.flagId);
  const activeFlagSegments = useMemo(() => {
    if (!isFlagActive || !activeVideo) return [];
    return sortedVideos.filter((v: any) => v.flagId === (activeVideo as any).flagId);
  }, [isFlagActive, activeVideo, sortedVideos]);

  const activeFlagDurationSec = useMemo(() => {
    if (!isFlagActive || !activeVideo) return 0;
    return (activeVideo as any).flagDuration || activeFlagSegments.reduce((acc, v) => acc + v.duration, 0) || activeVideo.duration;
  }, [isFlagActive, activeVideo, activeFlagSegments]);

  const activeFlagElapsedSec = useMemo(() => {
    if (!isFlagActive || !activeVideo) return 0;
    let elapsed = 0;
    for (const seg of activeFlagSegments) {
      if (seg.id === activeVideo.id) {
        const segElapsed = Math.max(0, Math.min(seg.duration, (currentTimestamp - seg.startTime) / 1000));
        elapsed += segElapsed;
        break;
      } else {
        elapsed += seg.duration;
      }
    }
    return Math.max(0, Math.min(activeFlagDurationSec, elapsed));
  }, [isFlagActive, activeVideo, activeFlagSegments, activeFlagDurationSec, currentTimestamp]);

  const activeCurrentSec = isFlagActive
    ? activeFlagElapsedSec
    : (activeVideo
      ? Math.max(
          0,
          Math.min(
            activeVideo.duration,
            (currentTimestamp - activeVideo.startTime) / 1000,
          ),
        )
      : 0);
  const activeCurrentFormatted = formatDuration(activeCurrentSec);
  const activeTotalFormatted = isFlagActive
    ? `${formatDuration(activeFlagDurationSec)} long`
    : (activeVideo
      ? `${formatDuration(activeVideo.duration)} long`
      : "");

  const continuousDurationSec = continuousMap.totalContig / 1000;
  const continuousCurrentSec = getCurrentContigTimeMs() / 1000;
  const continuousCurrentFormatted = formatDuration(continuousCurrentSec);
  const continuousTotalFormatted = formatDuration(continuousDurationSec);

  const globalDurationSec = durationMs / 1000;
  const globalCurrentSec =
    Math.max(0, Math.min(durationMs, currentTimestamp - timeRangeStart)) / 1000;
  const globalCurrentFormatted = formatDuration(globalCurrentSec);
  const globalTotalFormatted = `${formatDuration(globalDurationSec)} total`;

  const formatTimelineTime = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const currentInfoSize =
    infoViewMode === "basic" ? basicInfoSize : detailedInfoSize;
  const currentInfoPos =
    infoViewMode === "basic" ? basicInfoPos : detailedInfoPos;
  const currentIsInfoPinned =
    infoViewMode === "basic" ? isBasicInfoPinned : isDetailedInfoPinned;
  const toggleInfoPinned = () => {
    if (infoViewMode === "basic") setIsBasicInfoPinned(!isBasicInfoPinned);
    else setIsDetailedInfoPinned(!isDetailedInfoPinned);
  };

  useEffect(() => {
    const el = infoPanelRef.current;
    if (!isInfoPanelOpen || !el) {
      setInfoPanelRect(null);
      return;
    }
    const updateRect = () => {
      setInfoPanelRect({ w: el.offsetWidth, h: el.offsetHeight });
    };
    updateRect();
    const observer = new ResizeObserver(updateRect);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isInfoPanelOpen, infoViewMode, activeVideo?.id, currentInfoSize.w, currentInfoSize.h]);

  const currentScrubRangeText = useMemo(() => {
    const visibleSpan = continuousZoomState ? continuousZoomState.spanContig : Math.max(1000, continuousMap.totalContig);
    const curFps = (activeVideo?.fps && activeVideo.fps > 0) ? activeVideo.fps : (activeFpsRef.current || 30);
    return formatRangeSpan(visibleSpan, curFps);
  }, [continuousZoomState, continuousMap.totalContig, activeVideo]);

  const gw = Math.max(globalWidth || 600, 100);
  const baseMinPct = (minScrubThumbnailSize / gw) * 100;
  const adaptiveMinPct = Math.max(baseMinPct, (1 / thumbnailLimit) * 100);
  const isLimitHit = adaptiveMinPct > baseMinPct;

  useEffect(() => {
    if (isLimitHit && !acknowledgedLimit) {
      setCurrentLimitHit(true);
    } else if (!isLimitHit) {
      setCurrentLimitHit(false);
      setAcknowledgedLimit(false);
    }
  }, [isLimitHit, acknowledgedLimit]);

  // V22.7: Calculate real-time Flag & Loop stats for accurate progress bar display and scrubbing
  const flagLoopStats = useMemo(() => {
    if (!activeFlagPlayback || !activeFlagPlayback.flags || activeFlagPlayback.flags.length === 0) {
      return null;
    }
    const flags = activeFlagPlayback.flags;
    const totalFlags = flags.length;
    const totalLoopDurationSec = flags.reduce((sum, f) => sum + (f.duration || 0), 0);

    const currentFlagId = (activeVideo as any)?.flagId || activeFlagPlayback.activeFlag?.id;
    let curFlagIndex = flags.findIndex((f) => f.id === currentFlagId);
    if (curFlagIndex === -1) {
      curFlagIndex = Math.min(activeFlagPlayback.currentIndex || 0, totalFlags - 1);
    }
    const currentFlag = flags[curFlagIndex] || activeFlagPlayback.activeFlag;

    // Calculate elapsed time within current flag
    const flagSegments = sortedVideos.filter((v) => (v as any).flagId === currentFlag?.id);
    let flagElapsedSec = 0;
    if (flagSegments.length > 0) {
      const curSegIdx = flagSegments.findIndex((v) => v.id === activeVideo?.id);
      const priorSegsDuration = flagSegments
        .slice(0, Math.max(0, curSegIdx))
        .reduce((acc, s) => acc + (s.duration || 0), 0);
      const segElapsed = activeVideo
        ? Math.max(0, Math.min(activeVideo.duration || 0, (currentTimestamp - activeVideo.startTime) / 1000))
        : 0;
      flagElapsedSec = Math.max(0, Math.min(currentFlag.duration || 0, priorSegsDuration + segElapsed));
    } else if (currentFlag) {
      flagElapsedSec = Math.max(0, Math.min(currentFlag.duration || 0, (currentTimestamp - currentFlag.startMs) / 1000));
    }

    const priorFlagsDuration = flags
      .slice(0, curFlagIndex)
      .reduce((sum, f) => sum + (f.duration || 0), 0);
    const loopElapsedSec = Math.max(0, Math.min(totalLoopDurationSec, priorFlagsDuration + flagElapsedSec));
    const loopProgress = totalLoopDurationSec > 0 ? loopElapsedSec / totalLoopDurationSec : 0;
    const flagProgress = (currentFlag?.duration || 0) > 0 ? flagElapsedSec / currentFlag.duration : 0;

    return {
      totalFlags,
      curFlagIndex,
      currentFlag,
      flagElapsedSec,
      flagProgress,
      totalLoopDurationSec,
      loopElapsedSec,
      loopProgress,
    };
  }, [activeFlagPlayback, activeVideo, sortedVideos, currentTimestamp]);

  useEffect(() => {
    if (flagLoopStats && onFlagPlaybackProgressChange) {
      onFlagPlaybackProgressChange({
        activeFlagId: flagLoopStats.currentFlag.id,
        flagElapsedSec: flagLoopStats.flagElapsedSec,
        flagProgress: flagLoopStats.flagProgress,
        currentIndex: flagLoopStats.curFlagIndex,
        totalFlags: flagLoopStats.totalFlags,
        loopElapsedSec: flagLoopStats.loopElapsedSec,
        loopTotalSec: flagLoopStats.totalLoopDurationSec,
        loopProgress: flagLoopStats.loopProgress,
      });
    }
  }, [
    flagLoopStats?.currentFlag?.id,
    Math.round((flagLoopStats?.flagElapsedSec || 0) * 10),
    flagLoopStats?.curFlagIndex,
  ]);

  const handleSeekLoop = useCallback((targetLoopSec: number) => {
    if (!activeFlagPlayback || !activeFlagPlayback.flags || activeFlagPlayback.flags.length === 0) return;
    let acc = 0;
    for (const flag of activeFlagPlayback.flags) {
      const fDur = flag.duration || 0;
      if (acc + fDur >= targetLoopSec || flag === activeFlagPlayback.flags[activeFlagPlayback.flags.length - 1]) {
        const offsetInFlag = Math.max(0, targetLoopSec - acc);
        const flagSegments = sortedVideos.filter((v) => (v as any).flagId === flag.id);
        if (flagSegments.length > 0) {
          let segAcc = 0;
          let targetSeg = flagSegments[0];
          let offsetInSeg = 0;
          for (const seg of flagSegments) {
            const sDur = seg.duration || 0;
            if (segAcc + sDur >= offsetInFlag || seg === flagSegments[flagSegments.length - 1]) {
              targetSeg = seg;
              offsetInSeg = Math.max(0, offsetInFlag - segAcc);
              break;
            }
            segAcc += sDur;
          }
          const targetTs = targetSeg.startTime + offsetInSeg * 1000;
          setActiveVideoId(targetSeg.id);
          currentTimestampRef.current = targetTs;
          setCurrentTimestamp(targetTs);
          setGlobalFocusTime(targetTs);
          if (onActiveVideoChange) {
            onActiveVideoChange(targetSeg);
          }
          pendingJumpRef.current = {
            timestamp: targetTs,
            videoId: targetSeg.id,
            offsetSec: offsetInSeg,
            reqId: Date.now() + Math.random(),
            requestedAt: Date.now(),
            autoPlay: isPlaying,
            fromSearch: false,
          };
          lastJumpTimeRef.current = performance.now();
          executeJump("loop-bar-seek");
        }
        break;
      }
      acc += fDur;
    }
  }, [activeFlagPlayback, sortedVideos, onActiveVideoChange, isPlaying, executeJump]);

  // Clocks update less often while undocked, so show the exact frame once playback stops.
  useEffect(() => {
    if (!isUndocked || isPlaying) return;
    setCurrentTimestamp(currentTimestampRef.current);
  }, [isUndocked, isPlaying]);

  // Last drawn scrub panel per window, reused while that window is only being watched.
  const panelCacheRef = useRef<
    Record<SurfaceId, { key: string; at: number; node: React.ReactNode } | null>
  >({ main: null, popup: null });
  /** Opens the New Flag window, after moving to the given spot so that the picture shows what is flagged. */
  const openFlagWindow = (spot: { timestampMs: number; videoId: string } | null) => {
    if (spot) {
      if (isPlaying) handlePlayPauseToggle();
      const video = sortedVideosById.get(spot.videoId);
      const isThere =
        activeVideo?.id === spot.videoId &&
        Math.abs(currentTimestampRef.current - spot.timestampMs) < 40;
      if (video && !isThere) {
        pendingJumpRef.current = {
          timestamp: spot.timestampMs,
          videoId: video.id,
          videoName: video.name,
          offsetSec: Math.max(0, (spot.timestampMs - video.startTime) / 1000),
          reqId: Date.now() + Math.random(),
          requestedAt: Date.now(),
          autoPlay: false,
          fromSearch: false,
        };
        executeJump("add-flag");
      }
    }
    setFlagStartAt(spot);
    setIsNewFlagModalOpen(true);
  };

  const handlePictureContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    // Shift keeps the browser's own menu, which has its casting options
    if (e.defaultPrevented || e.shiftKey || !activeVideo) return;
    // Windows opened over the picture are drawn elsewhere, but their events still arrive here
    if (!e.currentTarget.contains(target)) return;
    if (target.closest("button, input, select, textarea, label, a, [data-map-preview]")) return;
    e.preventDefault();
    e.stopPropagation();
    rightClickSpotRef.current = {
      timestampMs: currentTimestampRef.current,
      videoId: activeVideo.id,
    };
    setContextMenu({ x: e.clientX, y: e.clientY, video: activeVideo, isOnPicture: true });
  };

  const isPanelStaleRef = useRef(false);
  isPanelStaleRef.current = false;
  const [, refreshPanels] = useState(0);
  useEffect(() => {
    // Catch up after the last update, e.g. when playback pauses.
    if (!isPanelStaleRef.current) return;
    const timer = setTimeout(() => refreshPanels((n) => n + 1), PASSIVE_PANEL_INTERVAL_MS + 10);
    return () => clearTimeout(timer);
  });

  // Draws the complete player. Called once for the main window and, while undocked, once more for
  // the player window: same state, same handlers, each laid out for its own window. The names
  // destructured below deliberately shadow the main-window values above.
  const renderSurface = (surface: PlayerSurface) => {
  const { isFullscreen, isFullWindow, isFullViewport, shouldAutoHideControls, shouldHideCursor, viewportSize } =
    surface;
  const isPopup = surface.id === "popup";
  const isExpandedMode = isFullViewport;
  const isAnyFullscreen = isFullscreen || isFullWindow || isExpandedMode;
  const isFullscreenPriorityMode = isAnyFullscreen || scrubBarMode === "minimal";
  const {
    clock: clockBounds,
    ageClock: ageClockBounds,
    stopwatch: stopwatchBounds,
    growthChart: growthChartBounds,
    fpsHud: fpsHudBounds,
    caption: captionBounds,
    resourceMonitor: resourceMonitorBounds,
  } = surface.bounds;
  const hudKey = `${cfgStorage.isMapPlayer ? hudResyncKey : 0}-${surface.hudEpoch}`;

  // Menus, dialogs and hover previews appear only in the window the user is working in.
  const isHere = surface.id === interactionSurface;
  const whenHere = (open: boolean) => isHere && open;
  const ifHere = (set: (open: boolean) => void) => (open: boolean) => {
    if (surface.id === interactionSurfaceRef.current) set(open);
  };
  const portalTarget = surfacePortalTarget(surface.win);
  // Expanded controls float over the video. lowerPanelHeight leaves out their 20px of padding.
  const coveredByControls = !isExpandedMode
    ? 0
    : isPopup
      ? popupLowerPanelHeight
      : lowerPanelHeight
        ? lowerPanelHeight + 20
        : 0;
  const holdPanel = (draw: () => React.ReactNode): React.ReactNode => {
    if (!isUndocked) {
      panelCacheRef.current[surface.id] = null;
      return draw();
    }
    const isHidden =
      isPlayerLocked || shouldAutoHideControls || (!isPopup && !isVisibleInMainWindow);
    const key = [
      isHidden, isHere, isPlaying, activeVideo?.id, activeVideoIndex, extractedAudioUrl,
      scrubBarMode, isExpandedMode, isAnyFullscreen, isPlayerLocked, isMobileView, volume,
    ].join("|");
    const now = performance.now();
    const cached = panelCacheRef.current[surface.id];
    if (cached && cached.key === key) {
      if (isHidden) return cached.node;
      if (!isHere && now - cached.at < PASSIVE_PANEL_INTERVAL_MS) {
        isPanelStaleRef.current = true;
        return cached.node;
      }
    }
    const node = draw();
    panelCacheRef.current[surface.id] = { key, at: now, node };
    return node;
  };
  // Below this width the labelled buttons would not fit on one line beside the top-right row.
  const showTopBarLabels = viewportSize.w >= 1720;

  const clockInTopLeft = isClockOverlayOpen && clockBounds?.isOpen && !clockBounds.isRightSide && clockBounds.top < 220 && clockBounds.left < 360;
  const ageClockInTopLeft = isAgeClockOverlayOpen && ageClockBounds?.isOpen && !ageClockBounds.isRightSide && ageClockBounds.top < 220 && ageClockBounds.left < 360;
  const stopwatchInTopLeft = isStopwatchOverlayOpen && stopwatchBounds?.isOpen && !stopwatchBounds.isRightSide && stopwatchBounds.top < 220 && stopwatchBounds.left < 360;
  const growthChartInTopLeft = isGrowthChartOverlayOpen && growthChartBounds?.isOpen && !growthChartBounds.isRightSide && growthChartBounds.top < 260 && growthChartBounds.left < 460;
  const fpsHudInTopLeft = perfSettings.showRealFps && fpsHudBounds?.isOpen && !fpsHudBounds.isRightSide && fpsHudBounds.top < 64 && fpsHudBounds.left < 560;

  // Fallback if bounds are not yet measured on initial mount
  let fallbackClockTopLeft = false;
  let fallbackAgeClockTopLeft = false;
  let fallbackStopwatchTopLeft = false;
  let fallbackFpsHudTopLeft = false;
  if (isClockOverlayOpen && !clockBounds) {
    try {
      const sc = cfgStorage.getItem("stitch_dvr_hud_position");
      if (sc) {
        const p = JSON.parse(sc);
        if (p.xPercent <= 50 && p.yPercent < 30) fallbackClockTopLeft = true;
      } else {
        fallbackClockTopLeft = true;
      }
    } catch {
      fallbackClockTopLeft = true;
    }
  }
  if (isAgeClockOverlayOpen && !ageClockBounds) {
    try {
      const sa = cfgStorage.getItem("stitch_dvr_age_clock_position") || cfgStorage.getItem("stitch_dvr_ageclock_position");
      if (sa) {
        const p = JSON.parse(sa);
        if (p.xPercent <= 50 && p.yPercent < 30) fallbackAgeClockTopLeft = true;
      }
    } catch {}
  }
  if (isStopwatchOverlayOpen && !stopwatchBounds) {
    try {
      const ss = cfgStorage.getItem("stitch_dvr_stopwatch_position");
      if (ss) {
        const p = JSON.parse(ss);
        if (p.xPercent <= 50 && p.yPercent < 30) fallbackStopwatchTopLeft = true;
      }
    } catch {}
  }
  if (perfSettings.showRealFps && !fpsHudBounds) {
    try {
      const sf = safeLocalStorage.getItem(FPS_HUD_POSITION_STORAGE_KEY);
      if (sf) {
        const p = JSON.parse(sf);
        if (p.xPercent <= 50 && p.yPercent < 6) fallbackFpsHudTopLeft = true;
      }
    } catch {}
  }

  let topOffsetLeftPx = 16;
  if (clockInTopLeft && clockBounds) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, clockBounds.bottom + 8);
  } else if (fallbackClockTopLeft) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, 84);
  }
  if (ageClockInTopLeft && ageClockBounds) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, ageClockBounds.bottom + 8);
  } else if (fallbackAgeClockTopLeft) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, 94);
  }
  if (stopwatchInTopLeft && stopwatchBounds) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, stopwatchBounds.bottom + 8);
  } else if (fallbackStopwatchTopLeft) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, 94);
  }
  if (growthChartInTopLeft && growthChartBounds) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, growthChartBounds.bottom + 8);
  }
  if (fpsHudInTopLeft && fpsHudBounds) {
    const vpH =
      surface.viewportEl?.clientHeight ||
      surface.win.innerHeight;
    topOffsetLeftPx = Math.min(
      Math.max(16, vpH - 56),
      Math.max(topOffsetLeftPx, fpsHudBounds.bottom + 8),
    );
  } else if (fallbackFpsHudTopLeft) {
    topOffsetLeftPx = Math.max(topOffsetLeftPx, 280);
  }
  if (
    hasSubtitlesOnVideo &&
    !missingFileError &&
    captionBounds?.isOpen
  ) {
    const vpW =
      surface.viewportEl?.clientWidth ||
      surface.win.innerWidth;
    const vpH =
      surface.viewportEl?.clientHeight ||
      surface.win.innerHeight;
    const capRightEdge = vpW - captionBounds.right;
    const overlapsLeftHoriz = captionBounds.left < 252 && capRightEdge > 12;
    const overlapsLeftVert =
      captionBounds.top < topOffsetLeftPx + 46 &&
      captionBounds.bottom > topOffsetLeftPx - 4;
    if (overlapsLeftHoriz && overlapsLeftVert) {
      topOffsetLeftPx = Math.min(
        Math.max(16, vpH - 56),
        Math.max(topOffsetLeftPx, captionBounds.bottom + 8),
      );
    }
  }

  let leftOffsetLeftPx = 16;
  if (isInfoPanelOpen) {
    const infoW =
      infoPanelRect?.w ??
      (infoViewMode === "basic"
        ? Math.max(290, basicInfoSize.w || 290)
        : detailedInfoSize.w || 400);
    const infoH =
      infoPanelRect?.h ??
      (infoViewMode === "basic"
        ? basicInfoSize.h || 180
        : detailedInfoSize.h || 360);
    const barW = 224;
    const barH = 40;
    const infoLeft = currentInfoPos.x;
    const infoTop = currentInfoPos.y;
    const infoRight = infoLeft + infoW;
    const infoBottom = infoTop + infoH;

    const overlapsHoriz =
      infoLeft < leftOffsetLeftPx + barW && infoRight > leftOffsetLeftPx - 4;
    const overlapsVert =
      infoTop < topOffsetLeftPx + barH && infoBottom > topOffsetLeftPx - 4;

    if (overlapsHoriz && overlapsVert) {
      const vpWidth =
        surface.viewportEl?.clientWidth ||
        surface.win.innerWidth;
      const vpHeight =
        surface.viewportEl?.clientHeight ||
        surface.win.innerHeight;
      const shiftedRightX = infoRight + 12;
      if (shiftedRightX + barW < vpWidth - 240) {
        leftOffsetLeftPx = shiftedRightX;
      } else {
        topOffsetLeftPx = Math.min(Math.max(16, vpHeight - 56), infoBottom + 8);
      }
    }
  }

  const renderScrubSourceToggle = (variant: "overlay" | "panel") => {
    const containerClass =
      variant === "overlay"
        ? "bg-black/80 border-white/20"
        : isExpandedMode
        ? "bg-black/80 border-white/15"
        : "bg-zinc-950/90 border-zinc-700/80";

    const options: Array<{
      id: "gapless" | "current" | "timeline";
      label: string;
      title: string;
      activeClass: string;
    }> = [
      {
        id: "gapless",
        label: "Gapless",
        title: "Show Gapless Footage Scrub bar",
        activeClass: "bg-amber-500/25 border-amber-400/60 text-amber-200 shadow-sm",
      },
      {
        id: "current",
        label: "Current Video",
        title: "Show Current Video / Photo Scrub bar",
        activeClass: "bg-emerald-500/25 border-emerald-400/60 text-emerald-200 shadow-sm",
      },
      {
        id: "timeline",
        label: activeTimelineViewLabel,
        title: `Show ${activeTimelineViewLabel} View timeline scrub bar`,
        activeClass: "bg-blue-500/25 border-blue-400/60 text-blue-200 shadow-sm",
      },
    ];

    return (
      <div
        className={`inline-flex items-center p-0.5 rounded-lg border shadow-sm select-none ${containerClass}`}
        role="group"
        aria-label="Select Scrub Bar"
        onClick={(e) => e.stopPropagation()}
      >
        {options.map((opt) => {
          const isSelected = compactScrubSource === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCompactScrubSource(opt.id);
              }}
              className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold tracking-tight whitespace-nowrap transition-all cursor-pointer active:scale-95 ${
                isSelected
                  ? opt.activeClass
                  : "border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
              }`}
              title={opt.title}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  };

  const renderCurrentVideoTrackBody = () => {
    if (!activeVideo) return null;

    if (isFlagActive && activeFlagSegments.length > 1) {
      return (
        <div className="absolute inset-0 flex w-full h-full overflow-hidden rounded">
          {activeFlagSegments.map((seg: any, idx: number) => {
            const segWidthPct = Math.max(1, (seg.duration / Math.max(0.01, activeFlagDurationSec)) * 100);
            const segFilmstrip = getBlockFilmstrip(seg) || filmstripCache.get(seg.id);
            const segThumb = getBlockThumbnail(seg) || thumbnailCache.get(seg.id);
            return (
              <div
                key={seg.id || idx}
                className={`relative h-full overflow-hidden ${idx > 0 ? "border-l border-amber-500/50" : ""}`}
                style={{ width: `${segWidthPct}%` }}
                title={`Flag Segment ${idx + 1}: ${seg.name} (${seg.duration.toFixed(1)}s)`}
              >
                {segFilmstrip ? (
                  <AspectLockedFilmstrip
                    src={segFilmstrip}
                    preferredTileWidth={minScrubThumbnailSize}
                    className="opacity-70 group-hover:opacity-100 transition-opacity"
                  />
                ) : segThumb ? (
                  <AspectLockedFilmstrip
                    src={segThumb}
                    isSingleFrame
                    className="opacity-70 group-hover:opacity-100 transition-opacity"
                  />
                ) : (
                  <div className="w-full h-full bg-zinc-850 flex items-center justify-center text-[9px] text-zinc-400 font-mono">
                    {seg.duration.toFixed(1)}s
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    const isPicture = isPhoto(activeVideo.file as any);
    const photoThumb = isPicture
      ? (getBlockThumbnail(activeVideo) || thumbnailCache.get(activeVideo.id) || getFileUrl(activeVideo.file as unknown as File))
      : null;

    if (isPicture && photoThumb) {
      return (
        <div
          className="absolute inset-0 w-full h-full opacity-90 group-hover:opacity-100 transition-opacity rounded select-none flex items-center justify-center bg-zinc-950 overflow-hidden"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
        >
          <img
            src={photoThumb}
            alt={activeVideo.name}
            className="w-full h-full object-contain pointer-events-none select-none"
            draggable={false}
          />
        </div>
      );
    }

    if (activeFilmstrip) {
      return (
        <div
          className="absolute inset-0 w-full h-full opacity-60 group-hover:opacity-100 transition-opacity rounded overflow-hidden select-none"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
        >
          <AspectLockedFilmstrip
            src={activeFilmstrip}
            preferredTileWidth={minScrubThumbnailSize}
          />
        </div>
      );
    }

    return (
      <div className="absolute inset-0 flex items-center justify-center opacity-40 text-[10px] text-zinc-400 font-mono">
        {isPicture ? (
          "Loading photo..."
        ) : filmstripCache.get(activeVideo.id) === "error" ? (
          "Filmstrip unavailable for this video"
        ) : (
          <FilmstripLoadingText file={(resolveVideoFile(activeVideo) || activeVideo).file as File} />
        )}
      </div>
    );
  };

  const renderMinimalScrubStrip = (variant: "overlay" | "docked") => {
    const stripHeight = Math.max(18, Math.round(26 * thumbnailScale * 0.75));
    const isOverlay = variant === "overlay";
    const wrapperClass = isOverlay ? "flex-1 min-w-0 pointer-events-auto mb-1" : "flex-1 min-w-0";
    const boxClass = isOverlay
      ? "w-full bg-zinc-900/95 rounded-lg relative cursor-pointer overflow-visible border border-white/20 shadow-2xl touch-none group"
      : "w-full bg-zinc-800 rounded-lg relative cursor-pointer overflow-visible border border-zinc-700 shadow-inner touch-none group";

    if (!coreTimelineConstruction) {
      return <div className="flex-1" />;
    }

    if (compactScrubSource === "current") {
      if (!activeVideo) {
        return <div className="flex-1" />;
      }
      const pct = isFlagActive
        ? Math.max(0, Math.min(100, (activeFlagElapsedSec / Math.max(0.01, activeFlagDurationSec)) * 100))
        : Math.max(
            0,
            Math.min(
              100,
              ((currentTimestamp - activeVideo.startTime) /
                Math.max(100, (activeVideo.duration || pictureDuration || 3) * 1000)) *
                100
            )
          );

      return (
        <div className={wrapperClass}>
          <div
            className={boxClass}
            style={{ height: `${stripHeight}px` }}
            onPointerDown={(e) => handleScrubPointerDown(e, "active")}
            onPointerMove={(e) => handleScrubPointerMove(e, "active")}
            onPointerUp={handleScrubPointerUp}
            onMouseLeave={handleMouseLeave}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const realVid = resolveVideoFile(activeVideo);
              if (realVid) {
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  video: realVid,
                });
              }
            }}
          >
            <div className="absolute inset-0 rounded-lg overflow-hidden">
              {renderCurrentVideoTrackBody()}
            </div>
            {renderSavedPosition()}
            {renderPlayhead(pct, "#4ADE80", isOverlay)}
          </div>
        </div>
      );
    }

    if (compactScrubSource === "timeline") {
      const safeDur = Math.max(1, durationMs);
      const pct = Math.max(0, Math.min(100, ((currentTimestamp - timeRangeStart) / safeDur) * 100));

      return (
        <div className={wrapperClass}>
          <div
            ref={isPopup ? undefined : globalScrubRef}
            className={boxClass}
            style={{ height: `${stripHeight}px` }}
            onPointerDown={(e) => handleScrubPointerDown(e, "global")}
            onPointerMove={(e) => handleScrubPointerMove(e, "global")}
            onPointerUp={handleScrubPointerUp}
            onMouseLeave={handleMouseLeave}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const realVid = resolveVideoFile(activeVideo);
              if (realVid) {
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  video: realVid,
                });
              }
            }}
          >
            <div className="absolute inset-0 rounded-lg overflow-hidden">
              {renderableGlobalBlocks.map((v, i) => {
                const thumbUrl = getBlockThumbnail(v);
                const hasValidThumb = !!(thumbUrl && thumbUrl !== "error");

                return (
                  <div
                    key={v.clusterCount ? `minimal_gcluster_${variant}_${i}` : `minimal_global_${variant}_${v.id}`}
                    className="absolute h-full bg-blue-500/80 border-r border-black/20 hover:brightness-110 transition-all cursor-pointer select-none overflow-hidden rounded-sm"
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const realVid = resolveVideoFile(v);
                      if (realVid) {
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          video: realVid,
                          targetBlock: v,
                        });
                      }
                    }}
                    style={{
                      left: `${Math.max(0, v.startPct)}%`,
                      width: `${Math.min(100, v.widthPct)}%`,
                    }}
                    title={`${v.clusterCount ? `${v.clusterCount} Media Files` : formatTimelineTime(v.startTime)}`}
                  >
                    {hasValidThumb && v.widthPct >= 5 && (
                      <div
                        className="w-full h-full opacity-60 rounded-sm overflow-hidden select-none"
                        draggable={false}
                        onDragStart={(e) => e.preventDefault()}
                      >
                        <AspectLockedFilmstrip src={thumbUrl} isSingleFrame />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {renderPlayhead(pct, "#EF4444", isOverlay)}
          </div>
        </div>
      );
    }

    if (!(videos.length > 0 && continuousMap.totalContig > 0)) {
      return <div className="flex-1" />;
    }

    return (
      <div className={wrapperClass}>
        <div
          className={boxClass}
          style={{ height: `${stripHeight}px` }}
          onPointerDown={(e) => handleScrubPointerDown(e, "continuous", 0)}
          onPointerMove={(e) => handleScrubPointerMove(e, "continuous", 0)}
          onPointerUp={handleScrubPointerUp}
          onMouseLeave={handleMouseLeave}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const realVid = resolveVideoFile(activeVideo);
            if (realVid) {
              setContextMenu({
                x: e.clientX,
                y: e.clientY,
                video: realVid,
              });
            }
          }}
        >
          <div className="absolute inset-0 rounded-lg overflow-hidden">
            {renderableContinuousBlocks
              .map((v, i) => ({ ...v, originalIndex: i }))
              .map((v, i) => {
                const blockStartInRow = Math.max(0, v.contigStart);
                const blockEndInRow = Math.min(continuousMap.totalContig, v.contigEnd);
                const startPct = (blockStartInRow / continuousMap.totalContig) * 100;
                const widthPct = ((blockEndInRow - blockStartInRow) / continuousMap.totalContig) * 100;

                const thumbUrl = getBlockThumbnail(v);
                const blockFilmstrip = getBlockFilmstrip(v);
                const hasValidThumb = !!(thumbUrl && thumbUrl !== "error");

                return (
                  <div
                    key={`minimal_${variant}_block_${v.id}_${i}`}
                    className={`absolute h-full border-r border-black/80 transition-all select-none cursor-pointer ${
                      !hasValidThumb && !blockFilmstrip ? (isOverlay ? "bg-zinc-800" : "bg-zinc-700") : ""
                    }`}
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    style={{
                      left: `${startPct}%`,
                      width: `${widthPct}%`,
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const realVid = resolveVideoFile(v);
                      if (realVid) {
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          video: realVid,
                          targetBlock: v,
                        });
                      }
                    }}
                  >
                    {blockFilmstrip ? (
                      <div
                        className="w-full h-full brightness-85 hover:brightness-110 transition-all select-none overflow-hidden"
                        draggable={false}
                        onDragStart={(e) => e.preventDefault()}
                      >
                        <AspectLockedFilmstrip
                          src={blockFilmstrip}
                          preferredTileWidth={minScrubThumbnailSize}
                          slicePositionFrac={
                            v.isSlice && v.totalSlices && v.totalSlices > 1
                              ? v.sliceIndex / (v.totalSlices - 1)
                              : undefined
                          }
                        />
                      </div>
                    ) : hasValidThumb ? (
                      <div
                        className="w-full h-full brightness-85 hover:brightness-110 transition-all select-none overflow-hidden"
                        draggable={false}
                        onDragStart={(e) => e.preventDefault()}
                      >
                        <AspectLockedFilmstrip src={thumbUrl} isSingleFrame />
                      </div>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center opacity-10">
                        <ImageIcon className="w-3 h-3 text-white" />
                      </div>
                    )}
                  </div>
                );
              })}
          </div>

          {(() => {
            const currentContigOffset = getCurrentContigTimeMs();
            const rowPct = Math.max(0, Math.min(100, (currentContigOffset / continuousMap.totalContig) * 100));
            return renderPlayhead(rowPct, "#FACC15", isOverlay);
          })()}
          {renderGaplessFillProgress()}
        </div>
      </div>
    );
  };

  return (
    <div
      ref={isPopup ? undefined : playerContainerRef}
      data-fullscreen-player={isFullWindow || isFullscreen ? "true" : undefined}
      data-player-surface={surface.id}
      onMouseMoveCapture={(e) => {
        claimInteraction(surface.id, false);
        if (isPopup) handlePopupMouseMove(e);
        else handleFullscreenMouseMove(e);
      }}
      onWheelCapture={() => {
        claimInteraction(surface.id, false);
        if (isPopup) wakePopupControls();
        else registerPlayerActivity();
      }}
      onPointerDownCapture={() => {
        claimInteraction(surface.id, true);
        if (isPopup) wakePopupControls();
        else registerPlayerActivity();
      }}
      onMouseLeave={() => {
        if (isPopup) popupPointerRef.current = null;
        else lastPointerPosRef.current = null;
      }}
      onClick={() => {
        if (isMobileView && isExpandedMode) {
          setIsMouseMovingFullscreen((prev) => !prev);
        }
      }}

      className={`flex flex-col bg-zinc-950 select-none ${
        (isClockOverlayOpen && isClockMenuOpen) ||
        (isLocationTextOpen && isLocationMenuOpen) ||
        (isAgeClockOverlayOpen && isAgeClockMenuOpen) ||
        (isStopwatchOverlayOpen && isStopwatchMenuOpen) ||
        (isGrowthChartOverlayOpen && isGrowthChartMenuOpen) ||
        isGrowthChartOverlayOpen
          ? "overflow-visible"
          : "overflow-hidden"
      } transition-all ${
        isPopup
          ? "h-full w-full rounded-none border-0 outline-none shadow-none"
          : isFullWindow
          ? "fixed inset-0 z-[9999] w-screen h-screen rounded-none border-0 outline-none shadow-none"
          : isFullscreen
            ? "h-full w-full rounded-none border-0 outline-none shadow-none"
            : "h-full rounded-2xl border border-zinc-800 shadow-2xl"
      } ${isPlayerLocked ? "!cursor-default [&_*]:!cursor-default" : ""}`}
      style={{
        cursor: isPlayerLocked ? "default" : undefined,
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      {/* V22.7: Loop / Flag Playback Notification Banner (Auto-hides in fullscreen when scrub bars hide) */}
      {activeFlagPlayback && flagLoopStats && (
        <div
          className={`select-none transition-all duration-300 z-[180] ${
            isExpandedMode
              ? `absolute top-3 left-1/2 -translate-x-1/2 max-w-3xl w-[94%] bg-red-950/95 border-2 border-red-600 px-4 py-2 rounded-xl shadow-[0_12px_36px_rgba(0,0,0,0.85)] flex items-center justify-between gap-3 text-white ${
                  isPlayerLocked || shouldAutoHideControls
                    ? "opacity-0 pointer-events-none -translate-y-2"
                    : "opacity-100 pointer-events-auto translate-y-0"
                }`
              : "shrink-0 w-full bg-red-950/95 border-b-2 border-red-600 px-4 py-2 flex items-center justify-between gap-3 text-white shadow-[0_4px_16px_rgba(220,38,38,0.4)]"
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Left: Indicator & Flag Info */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500 animate-ping shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-red-100 truncate">
              {forceContinuousPlay ? "Loop Playback" : "Flag Playback"}
              {flagLoopStats.totalFlags > 1 ? ` (Flag ${flagLoopStats.curFlagIndex + 1} of ${flagLoopStats.totalFlags})` : ""}:{" "}
              <span className="text-white font-extrabold">{flagLoopStats.currentFlag.title}</span>
            </span>
          </div>

          {/* Center & Right: Loop Progress Bar + Counters + Cancel */}
          <div className="flex items-center gap-3 shrink-0">
            {/* Loop Playback Progress Bar */}
            <div
              className="relative w-28 sm:w-44 md:w-56 h-3 bg-red-950/90 rounded-full border border-red-600/80 overflow-hidden shadow-inner cursor-pointer hover:border-red-400 transition-colors"
              title={`Loop Progress: ${flagLoopStats.loopElapsedSec.toFixed(1)}s / ${flagLoopStats.totalLoopDurationSec.toFixed(1)}s (${Math.round(flagLoopStats.loopProgress * 100)}%) • Click to scrub across loop`}
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                handleSeekLoop(ratio * flagLoopStats.totalLoopDurationSec);
              }}
            >
              {/* Animated Progress Fill */}
              <div
                className="h-full bg-gradient-to-r from-red-500 via-amber-400 to-red-300 transition-all duration-75"
                style={{ width: `${Math.min(100, Math.max(0, flagLoopStats.loopProgress * 100))}%` }}
              />
              {/* Flag boundary ticks for multiple flags */}
              {flagLoopStats.totalFlags > 1 && (() => {
                let acc = 0;
                return activeFlagPlayback.flags.slice(0, -1).map((f: any, idx: number) => {
                  acc += f.duration || 0;
                  const pct = (acc / flagLoopStats.totalLoopDurationSec) * 100;
                  return (
                    <div
                      key={`tick_${idx}`}
                      className="absolute top-0 bottom-0 w-0.5 bg-black/80 pointer-events-none"
                      style={{ left: `${pct}%` }}
                    />
                  );
                });
              })()}
            </div>

            {/* Time Display */}
            <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-red-200">
              <span>
                {flagLoopStats.loopElapsedSec.toFixed(1)}s / {flagLoopStats.totalLoopDurationSec.toFixed(1)}s
              </span>
              {flagLoopStats.totalFlags > 1 && (
                <span className="text-[10px] text-red-300/80 font-normal hidden lg:inline">
                  (Flag: {flagLoopStats.flagElapsedSec.toFixed(1)}s/{flagLoopStats.currentFlag.duration.toFixed(1)}s)
                </span>
              )}
            </div>

            {/* Loop Toggle & Cancel Buttons */}
            <div className="flex items-center gap-1.5">
              {setForceContinuousPlay && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePlayLoop();
                  }}
                  className={`px-2.5 py-1 rounded-md font-bold text-xs flex items-center gap-1 transition-all cursor-pointer border ${
                    forceContinuousPlay
                      ? "bg-emerald-500 text-black border-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.5)]"
                      : "bg-red-900/70 hover:bg-red-800 text-red-100 border-red-500/50"
                  }`}
                  title={forceContinuousPlay ? "Loop is ON (click to play once)" : "Loop is OFF (click to loop flag playback)"}
                >
                  <Repeat className="w-3 h-3" />
                  <span>{forceContinuousPlay ? "Loop: ON" : "Loop: OFF"}</span>
                </button>
              )}
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  clearGapHold();
                  pendingJumpRef.current = null;
                  pendingVideoSeekRef.current = null;
                  setIsPlaying(false);
                  setIsRepeatingActiveVideo(false);
                  setForceContinuousPlay?.(false);
                  if (videoRef1.current && !videoRef1.current.paused) videoRef1.current.pause();
                  if (videoRef2.current && !videoRef2.current.paused) videoRef2.current.pause();
                  if (onCancelFlagPlayback) {
                    onCancelFlagPlayback();
                  }
                }}
                className="px-3 py-1 rounded-md bg-red-600 hover:bg-red-500 active:scale-95 text-white font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer border border-red-400/50"
                title="Stop flag playback and return to previous view"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}



      {/* Video Viewport - Shift + right-click keeps the browser's own menu for Chromecast / native features */}
      <div
        ref={isPopup ? setPopupViewportEl : videoViewportRef}
        data-video-viewport="true"
        className={`flex-grow min-h-0 bg-black relative flex items-center justify-center border-0 outline-none shadow-none select-none ${
          (isClockOverlayOpen && isClockMenuOpen) ||
        (isLocationTextOpen && isLocationMenuOpen) ||
          (isAgeClockOverlayOpen && isAgeClockMenuOpen) ||
          (isStopwatchOverlayOpen && isStopwatchMenuOpen) ||
          (isGrowthChartOverlayOpen && isGrowthChartMenuOpen) ||
          isPicturePopoverOpen ||
          isAdvancedZoomOpen
            ? "z-[160] overflow-visible"
            : isGrowthChartOverlayOpen
            ? "overflow-visible"
            : "overflow-hidden"
        } ${shouldHideCursor ? "stitch-hide-cursor !cursor-none [&_*]:!cursor-none" : ""}`}
        style={{
          cursor: isPlayerLocked ? "default" : shouldHideCursor ? "none" : undefined,
          userSelect: "none",
          WebkitUserSelect: "none",
        }}
        onMouseEnter={(e) => {
          if (isPopup) return;
          lastGlobalPointerPosRef.current = { x: e.clientX, y: e.clientY };
          hoverPosRef.current = { clientX: e.clientX, clientY: e.clientY };
          const overVideo = evaluatePointerOverVideoWindow(e.clientX, e.clientY, e.target);
          setIsPointerOverVideoWindow(overVideo);
        }}
        onMouseMove={(e) => {
          hoverPosRef.current = { clientX: e.clientX, clientY: e.clientY };
        }}
        onMouseLeave={() => {
          hoverPosRef.current = null;
          if (!isPopup) setIsPointerOverVideoWindow(false);
        }}
        onContextMenu={handlePictureContextMenu}
        onClick={(e) => {
          if (hasActivelyPannedRef.current) return;
          // Ignore clicks on buttons, inputs, interactive controls, and overlay HUDs (stopwatch, clock, age clock, growth chart)
          const target = e.target as HTMLElement | null;
          if (
            target &&
            target.closest(
              "button, input, select, textarea, label, [data-interactive], [data-picture-mode-ui], [data-picture-mode-trigger], [data-liquidflow-menu], [data-liquidflow-progress], [data-liquidflow-status-chip], .liquidflow-progress-hud, [data-cc-interactive], .no-drag-captions, [data-stopwatch-interactive], [data-growth-interactive], [data-fps-hud], .fps-telemetry-hud, .no-drag-stopwatch, .stopwatch-hud, .group\\/stopwatch, .no-drag-clock, .group\\/clock, .no-drag-age-clock, .group\\/ageclock, .growth-hud, .group\\/growth"
            )
          ) {
            return;
          }
          // Provide a bottom buffer zone of 100px from the bottom container boundary so single-clicks near
          // bottom controls don't trigger accidental video pause/play toggles, while still allowing double-click fullscreen.
          const rect = e.currentTarget.getBoundingClientRect();
          const clickYFromBottom = rect.bottom - e.clientY;
          if (e.detail === 1) {
            if (clickYFromBottom < 100) {
              return;
            }
            clickTimeoutRef.current = setTimeout(() => {
              if (activeVideo) {
                handlePlayPauseToggle();
              }
            }, 250);
          } else if (e.detail === 2) {
            if (clickTimeoutRef.current) {
              clearTimeout(clickTimeoutRef.current);
            }
            toggleFullscreen();
          }
        }}
      >
        {(!videos || videos.length === 0) && (
          <div
            id="player-idle-container"
            className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-zinc-950 text-white p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 bg-zinc-900 rounded-full flex items-center justify-center mb-6 border border-zinc-800 shadow-inner">
              <FolderOpen className="w-8 h-8 text-zinc-500 animate-pulse" />
            </div>
            <h1 className="text-xl font-medium tracking-tight mb-2 text-zinc-300">
              {searchQuery ? `No files matching "${searchQuery}"` : "Stitch DVR Player: Idle"}
            </h1>
            <p className="text-zinc-500 text-sm mb-6 leading-relaxed max-w-sm text-center">
              {searchQuery ? (
                <>
                  No media files match your current search query. Try searching for a different keyword or clear the search filter.
                </>
              ) : (
                <>
                  No files are loaded into the Player. Go to the{" "}
                  <span className="font-semibold text-zinc-400">Albums</span> tab to
                  select and open an album, or import a media folder.
                </>
              )}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-mono font-medium rounded-lg transition-all cursor-pointer shadow-sm active:scale-95"
              >
                Clear Search Filter
              </button>
            )}
          </div>
        )}
        {playbackIndicator && (
          <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none">
            <div className="bg-black/70 p-6 rounded-full flex items-center justify-center animate-pop">
              {playbackIndicator === "play" ? (
                <Play className="w-16 h-16 text-white fill-current opacity-90" />
              ) : (
                <Pause className="w-16 h-16 text-white fill-current opacity-90" />
              )}
            </div>
          </div>
        )}

        {castStatus === "connected" && (
          <div
            className="absolute inset-0 bg-zinc-950/95 z-20 flex flex-col items-center justify-center text-center p-6 select-none pointer-events-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative flex items-center justify-center mb-6">
              <div
                className="absolute w-24 h-24 rounded-full border border-blue-500/25 animate-ping"
                style={{ animationDuration: "3s" }}
              />
              <div
                className="absolute w-16 h-16 rounded-full border border-blue-500/40 animate-ping"
                style={{ animationDuration: "2s" }}
              />
              <div className="w-14 h-14 rounded-full bg-blue-600/10 flex items-center justify-center border border-blue-500/30 shrink-0 shadow-[0_0_20px_rgba(59,130,246,0.2)]">
                {castServiceType === "AirPlay" ? (
                  <Airplay className="w-6 h-6 text-orange-400 animate-pulse" />
                ) : (
                  <Cast className="w-6 h-6 text-blue-400 animate-pulse" />
                )}
              </div>
            </div>

            <h4 className="text-white text-base sm:text-lg font-bold tracking-tight">
              Casting to External Screen
            </h4>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1.5 max-w-sm">
              Streaming playback to{" "}
              <strong className="text-blue-300">
                {currentCastDevice || "External Display"}
              </strong>
            </p>
            <div className="mt-4 flex flex-col items-center gap-2">
              <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-lg text-[10px] sm:text-xs">
                <span className="inline-block w-2 h-2 rounded-full bg-green-400 animate-pulse shrink-0" />
                <span className="text-zinc-300 font-mono">
                  Connected via {castServiceType || "Remote Playback"}
                </span>
              </div>
              <button
                onClick={handleDisconnectCast}
                className="mt-3 text-red-400 hover:text-red-300 hover:underline font-medium text-xs pointer-events-auto cursor-pointer"
              >
                Disconnect cast
              </button>
            </div>
          </div>
        )}

        {isMobileView && !isPlaying && activeVideo && !isPhoto(activeVideo.file as unknown as File) && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/40"
            style={{ pointerEvents: "none" }}
          >
            <div className="w-16 h-16 bg-white/25 rounded-full flex items-center justify-center border border-white/30 shadow-[0_0_20px_rgba(0,0,0,0.5)]">
               <Play className="w-8 h-8 text-white fill-current ml-1" />
            </div>
          </div>
        )}

        {activeVideo?.isYouTube && ytStreamResolving && (
          <div className="absolute inset-0 z-35 flex items-center justify-center pointer-events-none">
            <div className="flex items-center gap-2.5 bg-zinc-950/95 border border-red-700/60 text-zinc-100 px-4 py-2.5 rounded-xl shadow-2xl">
              <Loader2 className="w-4 h-4 text-red-500 animate-spin" />
              <span className="text-xs font-mono">Connecting to YouTube stream…</span>
            </div>
          </div>
        )}

        {activeVideo?.isYouTube && ytStreamError && !areErrorsHidden && (
          <div
            className="absolute inset-0 z-35 flex items-center justify-center bg-black/75 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-w-lg bg-zinc-950 border border-red-700/70 rounded-2xl p-5 text-center space-y-3 shadow-2xl">
              <div className="w-11 h-11 rounded-full bg-red-950/70 border border-red-700/60 flex items-center justify-center mx-auto">
                <Youtube className="w-5 h-5 text-red-400" />
              </div>
              <h4 className="text-sm font-bold text-white">YouTube Stream Error</h4>
              <p className="text-xs text-zinc-300 leading-relaxed max-h-40 overflow-y-auto break-words">{ytStreamError}</p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setYtErrorSynced(null);
                    setYtRetryNonce((n) => n + 1);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Retry Stream
                </button>
                {(() => {
                  const curIdx = sortedVideos.findIndex((v) => v.id === activeVideo.id);
                  const nextVid = curIdx !== -1 && curIdx + 1 < sortedVideos.length ? sortedVideos[curIdx + 1] : null;
                  if (!nextVid) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setYtErrorSynced(null);
                        setActiveVideoId(nextVid.id);
                        setCurrentTimestamp(nextVid.startTime);
                        setGlobalFocusTime(nextVid.startTime);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer border border-zinc-700"
                    >
                      Skip to Next Video
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {activeVideo ? (() => {
          // The clip the player has open, which waits while a scrub bar is dragged across other clips.
          const stageVideo = scrubHeldVideo ?? activeVideo;
          const isActivePhoto = isPhoto(stageVideo.file as unknown as File);
          const activeRot = stageVideo?.rotation || 0;
          const activeMediaEl = isActivePhoto
            ? photoImgRef.current
            : activeVideoIndex === 1
              ? videoRef1.current
              : videoRef2.current;
          const natW =
            activeMediaEl instanceof HTMLVideoElement
              ? activeMediaEl.videoWidth || stageVideo.width || 1920
              : activeMediaEl instanceof HTMLImageElement
                ? activeMediaEl.naturalWidth || stageVideo.width || 1920
                : stageVideo.width || 1920;
          const natH =
            activeMediaEl instanceof HTMLVideoElement
              ? activeMediaEl.videoHeight || stageVideo.height || 1080
              : activeMediaEl instanceof HTMLImageElement
                ? activeMediaEl.naturalHeight || stageVideo.height || 1080
                : stageVideo.height || 1080;
          const activeClipPath = computeMediaClipPath(
            advancedZoom.crop,
            viewportSize.w,
            viewportSize.h,
            natW,
            natH,
            activeRot,
          );
          const hasVideoVisualTransform = hasAnyZoomModification || activeRot !== 0;
          if (isPopup) {
            const fit = (size: { w: number; h: number }) =>
              Math.min(size.w / natW, size.h / natH) || 1;
            popupPanRatioRef.current = fit(viewportSize) / fit(mainViewportSize) || 1;
          }
          const panRatio = isPopup ? popupPanRatioRef.current : 1;
          const mediaTransform = hasVideoVisualTransform
            ? `translate3d(${advancedZoom.panX * panRatio}px, ${advancedZoom.panY * panRatio}px, 0) scale(${advancedZoom.zoomX}, ${advancedZoom.zoomY}) rotate(${activeRot}deg)`
            : undefined;
          const isBackedOffActiveClip = Boolean(
            !isActivePhoto && passthroughBackoffVideoId === stageVideo.id,
          );
          const bypassPref = perfSettings.nativeFullscreenBypassMode || "neutral";
          const isCpuDecoderActive = decoderState.activeEngine === "cpu";
          const isNativeFullscreenBypassActive = Boolean(
            !isActivePhoto &&
              (isBackedOffActiveClip ||
                isCpuDecoderActive ||
                (isAnyFullscreen &&
                  (bypassPref === "always" ||
                    (bypassPref === "neutral" && !isPictureAdjustmentActive && !splitScreen.enabled)))),
          );
          const nativeBypassReason = isBackedOffActiveClip
            ? "adaptive-stall-backoff"
            : isCpuDecoderActive
              ? "cpu-decoder-gpu-offload"
              : bypassPref === "always"
                ? "user-native-fullscreen"
                : "neutral-fullscreen-native";
          const cssFilterFallbackActive =
            (!effectiveHwAccel || !webglAvailable || webglSurfaceBypassed || isNativeFullscreenBypassActive) &&
            !isOriginalBypass &&
            isPictureAdjustmentActive;
          void mediaMountTick;
          return (
          <>
            {isPopup && (
              <MediaMirrorCanvas
                getSource={() =>
                  scrubPreview.picture
                    ? scrubPreview.picture
                    : isActivePhoto
                    ? photoImgRef.current
                    : activeVideoIndexRef.current === 1
                      ? videoRef1.current
                      : videoRef2.current
                }
                useProcessedFrames={
                  effectiveHwAccel &&
                  webglAvailable &&
                  !webglSurfaceBypassed &&
                  !isOriginalBypass &&
                  !isBackedOffActiveClip &&
                  !isCpuDecoderActive &&
                  (isPictureAdjustmentActive || splitScreen.enabled)
                }
                className={`absolute inset-0 w-full h-full object-contain select-none ${hasAnyZoomModification ? "cursor-move" : ""}`}
                style={{
                  transform: mediaTransform,
                  clipPath: activeClipPath,
                  filter: cssFilterFallbackActive
                    ? buildCssFilterFallback(activeShaderSettings)
                    : undefined,
                }}
                onMouseDown={handleVideoMouseDown}
              />
            )}
            {!isPopup && (
            <>
            {isActivePhoto ? (
              <img
                ref={assignPhotoImgRef}
                src={getFileUrl(stageVideo.file as unknown as File)}
                crossOrigin={
                  /^(blob|data):/i.test(getFileUrl(stageVideo.file as unknown as File) || "")
                    ? undefined
                    : "anonymous"
                }
                className={`w-full h-full object-contain select-none ${shouldHideCursor ? "cursor-none" : (hasAnyZoomModification ? "cursor-move" : "cursor-grab active:cursor-grabbing")}`}
                style={{
                  transform: mediaTransform,
                  clipPath: activeClipPath,
                  backfaceVisibility: hasVideoVisualTransform ? "hidden" : undefined,
                  userSelect: "none",
                  WebkitUserSelect: "none",
                  filter: cssFilterFallbackActive
                    ? buildCssFilterFallback(activeShaderSettings)
                    : undefined,
                  transition: "none",
                  transitionDuration: "0s",
                  transitionProperty: "none",
                }}
                onLoad={() => setMediaMountTick((t) => t + 1)}
                onError={() => handlePhotoError(stageVideo)}
                draggable={!hasAnyZoomModification}
                onDragStart={(e) => {
                  if (!hasAnyZoomModification) handleVideoDragStart(e, stageVideo);
                  else e.preventDefault();
                }}
                onMouseDown={handleVideoMouseDown}
              />
            ) : (
              <div
                className="absolute inset-0 w-full h-full overflow-hidden select-none"
                style={{ userSelect: "none", WebkitUserSelect: "none" }}
              >
                <video
                  ref={assignVideoRef1}
                  className={`absolute inset-0 w-full h-full object-contain select-none ${hasAnyZoomModification ? "cursor-move" : "cursor-grab active:cursor-grabbing"} ${codecWarning ? "opacity-0" : ""}`}
                  style={{
                    transform: mediaTransform || "translateZ(0)",
                    clipPath: activeClipPath,
                    willChange: isPlaying ? "transform" : undefined,
                    backfaceVisibility: "hidden",
                    userSelect: "none",
                    WebkitUserSelect: "none",
                    filter: cssFilterFallbackActive
                      ? buildCssFilterFallback(activeShaderSettings)
                      : undefined,
                    transition: "none",
                    transitionDuration: "0s",
                    transitionProperty: "none",
                    visibility: activeVideoIndex === 1 ? "visible" : "hidden",
                    opacity: activeVideoIndex === 1 ? 1 : 0,
                    pointerEvents: activeVideoIndex === 1 ? "auto" : "none",
                    zIndex: activeVideoIndex === 1 ? 10 : 1,
                  }}
                  playsInline
                  preload="auto"
                  disableRemotePlayback={false}
                  {...({ "x-webkit-airplay": "allow" } as Record<string, string>)}
                  draggable={!hasAnyZoomModification}
                  onDragStart={(e) => {
                    if (!hasAnyZoomModification) handleVideoDragStart(e, stageVideo);
                    else e.preventDefault();
                  }}
                  onMouseDown={handleVideoMouseDown}
                  onLoadedMetadata={() => handleLoadedMetadataForIndex(1)}
                  onLoadedData={() => handleLoadedDataForIndex(1)}
                  onCanPlay={() => handleLoadedDataForIndex(1)}
                  onWaiting={() => handleMediaLifecycleEvent(1, "waiting")}
                  onStalled={() => handleMediaLifecycleEvent(1, "stalled")}
                  onSuspend={() => handleMediaLifecycleEvent(1, "suspend")}
                  onPause={() => handleMediaLifecycleEvent(1, "pause")}
                  onResize={() => handleResizeForIndex(1)}
                  onError={() => handleVideoError(1)}
                  onPlaying={() => handlePlayingForIndex(1)}
                  onSeeked={() => handleSeekedForIndex(1)}
                  onEnded={() => handleNativeElementEnded(1)}
                />
                <video
                  ref={assignVideoRef2}
                  className={`absolute inset-0 w-full h-full object-contain select-none ${hasAnyZoomModification ? "cursor-move" : "cursor-grab active:cursor-grabbing"} ${codecWarning || missingFileError ? "opacity-0" : ""}`}
                  style={{
                    transform: mediaTransform || "translateZ(0)",
                    clipPath: activeClipPath,
                    willChange: isPlaying ? "transform" : undefined,
                    backfaceVisibility: "hidden",
                    userSelect: "none",
                    WebkitUserSelect: "none",
                    filter: cssFilterFallbackActive
                      ? buildCssFilterFallback(activeShaderSettings)
                      : undefined,
                    transition: "none",
                    transitionDuration: "0s",
                    transitionProperty: "none",
                    visibility: activeVideoIndex === 2 ? "visible" : "hidden",
                    opacity: activeVideoIndex === 2 ? 1 : 0,
                    pointerEvents: activeVideoIndex === 2 ? "auto" : "none",
                    zIndex: activeVideoIndex === 2 ? 10 : 1,
                  }}
                  playsInline
                  preload="auto"
                  disableRemotePlayback={false}
                  {...({ "x-webkit-airplay": "allow" } as Record<string, string>)}
                  draggable={!hasAnyZoomModification}
                  onDragStart={(e) => {
                    if (!hasAnyZoomModification) handleVideoDragStart(e, stageVideo);
                    else e.preventDefault();
                  }}
                  onMouseDown={handleVideoMouseDown}
                  onLoadedMetadata={() => handleLoadedMetadataForIndex(2)}
                  onLoadedData={() => handleLoadedDataForIndex(2)}
                  onCanPlay={() => handleLoadedDataForIndex(2)}
                  onWaiting={() => handleMediaLifecycleEvent(2, "waiting")}
                  onStalled={() => handleMediaLifecycleEvent(2, "stalled")}
                  onSuspend={() => handleMediaLifecycleEvent(2, "suspend")}
                  onPause={() => handleMediaLifecycleEvent(2, "pause")}
                  onResize={() => handleResizeForIndex(2)}
                  onError={() => handleVideoError(2)}
                  onPlaying={() => handlePlayingForIndex(2)}
                  onSeeked={() => handleSeekedForIndex(2)}
                  onEnded={() => handleNativeElementEnded(2)}
                />
              </div>
            )}

            {/* Centered alpha-composited 4x4 GPU keepalive intersecting the video quad so Windows DirectComposition cannot isolate 10-bit HEVC/4K into a stalling MPO overlay plane */}
            <canvas
              ref={compositorKeepaliveRef}
              width={4}
              height={4}
              aria-hidden="true"
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                width: "4px",
                height: "4px",
                transform: "translate3d(-50%, -50%, 0px)",
                willChange: "transform",
                pointerEvents: "none",
                zIndex: 19,
              }}
            />

            {/* Full-width imperceptible bottom scrub-bar-footprint keep-awake layer (active when Full Screen Keep Awake is enabled or auto-recovery wakes a stalled unfocused fullscreen playback) */}
            {!isActivePhoto &&
              isPlaying &&
              isAnyFullscreen &&
              (shouldAutoHideControls || isPlayerLocked) &&
              (perfSettings.fullScreenKeepAwake || fsAutoWakeActive) && (
                <canvas
                  ref={fsKeepAwakeCanvasRef}
                  width={1280}
                  height={96}
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 w-full h-24 pointer-events-none select-none z-[18]"
                  style={{
                    transform: "translate3d(0px, 0px, 0px)",
                    willChange: "transform",
                  }}
                />
              )}

            {/* Hidden Native Source <video> for Before/After RIFE Split Comparison */}
            {!isActivePhoto && isRifeSplitCompareActive && (
              <video
                ref={rifeBeforeVideoRef}
                muted
                playsInline
                preload="auto"
                aria-hidden="true"
                style={{
                  position: "absolute",
                  width: "1px",
                  height: "1px",
                  opacity: 0.001,
                  pointerEvents: "none",
                  zIndex: 0,
                }}
              />
            )}

            {/* Real-Time GPU WebGL2 Fragment Shader Canvas Overlay */}
            {!missingFileError && !codecWarning && (
              <WebGLVideoCanvas
                sourceElement={activeMediaEl}
                beforeSourceElement={
                  isRifeSplitCompareActive && rifeBeforeReadyTick >= 0
                    ? rifeBeforeVideoRef.current
                    : null
                }
                afterSplitLabel={
                  perfSettings.liquidFlowEnabled
                    ? perfSettings.liquidFlowMethod === "rife"
                      ? liquidFlowApplied && liquidFlowApplied.videoId === stageVideo.id
                        ? `After (RIFE ${liquidFlowApplied.targetFps}Hz)`
                        : "After (RIFE Standby)"
                      : effectiveLiquidFlowFps
                        ? `After (Flow ${effectiveLiquidFlowFps}Hz)`
                        : "After (Fast Flow)"
                    : "After (LiquidFlow Off)"
                }
                isPhoto={isActivePhoto}
                isPlaying={isPlaying}
                mediaKey={`${stageVideo.id}_${activeVideoIndex}_${isActivePhoto ? "img" : "vid"}`}
                settings={activeShaderSettings}
                splitScreen={splitScreen}
                isOriginalBypass={isOriginalBypass}
                rotation={activeRot}
                zoom={videoZoom}
                zoomX={advancedZoom.zoomX}
                zoomY={advancedZoom.zoomY}
                pan={videoPan}
                clipPath={activeClipPath}
                hwAcceleration={effectiveHwAccel}
                lowLatencyWebGL={perfSettings.lowLatencyWebGL}
                isFullscreenMode={isAnyFullscreen}
                fullscreenKeepalivePresent={Boolean(
                  !isActivePhoto &&
                  isPlaying &&
                  effectiveHwAccel &&
                  !isNativeFullscreenBypassActive &&
                  passthroughBackoffVideoId !== stageVideo.id &&
                  (isFullscreenPriorityMode ||
                    isAnyFullscreen ||
                    isPlayerLocked ||
                    shouldAutoHideControls ||
                    shouldHideCursor),
                )}
                forceNativeBypass={isNativeFullscreenBypassActive}
                forceNativeBypassReason={isNativeFullscreenBypassActive ? nativeBypassReason : null}
                onPresenterStats={(stats) => {
                  webglPresenterStatsRef.current = stats;
                }}
                fastFlowEnabled={
                  perfSettings.liquidFlowEnabled &&
                  perfSettings.liquidFlowMethod === "fast" &&
                  effectiveHwAccel &&
                  !webglSurfaceBypassed &&
                  !isActivePhoto
                }
                fastFlowTargetFps={effectiveLiquidFlowFps}
                onFastFlowStats={setFastFlowStats}
                onWebGLStatusChange={setWebglAvailable}
                onWebGLSurfaceBypassChange={(bypassed, reason) => {
                  setWebglSurfaceBypassed(bypassed);
                  if (bypassed && reason && stageVideo) {
                    reportDiagnostic(
                      "WARN",
                      "WEBGL",
                      `[WEBGL-BYPASS] "${stageVideo.name}": ${reason}`,
                    );
                  }
                }}
                onChangeSplitPos={(pos) =>
                  handleUpdateSplitScreen({ pos })
                }
              />
            )}
            <div
              ref={attachScrubPreview}
              data-scrub-preview="true"
              className="absolute inset-0 z-20 bg-black overflow-hidden pointer-events-none select-none"
            >
              <div
                className="absolute inset-0"
                style={{
                  transform: hasAnyZoomModification
                    ? `translate3d(${advancedZoom.panX}px, ${advancedZoom.panY}px, 0) scale(${advancedZoom.zoomX}, ${advancedZoom.zoomY})`
                    : undefined,
                }}
              >
                <canvas
                  className="absolute inset-0 w-full h-full object-contain"
                  style={{
                    clipPath: activeClipPath,
                    filter:
                      isPictureAdjustmentActive && !isOriginalBypass
                        ? buildCssFilterFallback(activeShaderSettings)
                        : undefined,
                  }}
                />
              </div>
            </div>
            </>
            )}

            {/* Interactive Closed Captions & Subtitle Overlay (drag to reposition, wheel to scale) */}
            {hasSubtitlesOnVideo && !missingFileError && (
              <SubtitleOverlay
                entries={shownSubtitleEntries}
                chatScrollDirection={subtitleSettings.chatScrollDirection}
                textScript={isSubtitleSampleShown ? "zh-Hant" : subtitleScript}
                mediaTimeSec={subtitleMediaTimeSec}
                style={subtitleSettings.activeStyle}
                positionOverride={activeSubtitleOverride}
                showSnapGuides={subtitleSettings.showSnapGuides}
                isLocked={isPlayerLocked}
                onChangePositionOverride={saveSubtitleOverride}
                onResetPositionOverride={() => {
                  updateSubtitleSettings((prev) => {
                    const nextOverrides = { ...prev.positionOverrides };
                    delete nextOverrides[GLOBAL_POSITION_OVERRIDE_KEY];
                    delete nextOverrides[subtitleOverrideKey];
                    return { ...prev, positionOverrides: nextOverrides };
                  });
                }}
                onOpenStyleEditor={subtitleStyleWindow.open}
                onBoundsChange={surface.setBounds.caption}
              />
            )}

            {/* Hidden file input for re-linking missing/renamed files */}
            <input
              ref={isPopup ? undefined : fileRelinkInputRef}
              type="file"
              accept="video/*,image/*,.mp4,.mov,.m4v,.mkv,.avi,.webm,.m4s,.jpg,.jpeg,.png,.heic"
              onChange={handleFileRelinked}
              className="hidden"
            />

            {!areErrorsHidden && <VideoRepairBadge file={activeVideo.file as File} />}

            {/* Subtle non-blocking status badge while FFmpeg remuxes a Steam Recording */}
            {steamDashRemuxing && !missingFileError && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-950/90 border border-emerald-500/35 text-emerald-200 text-xs font-mono shadow-lg pointer-events-none">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                <span>Remuxing Steam Recording via FFmpeg...</span>
              </div>
            )}
          </>
          );
        })() : (
          <div className="text-zinc-600 font-mono text-sm flex flex-col items-center">
            <span className="mb-2 uppercase tracking-widest text-xs opacity-50">
              Signal Lost
            </span>
            No feed available at {formatTimelineTime(currentTimestamp)}
          </div>
        )}

        {/* Large Scrubbing HUD Overlay (with mode & drag instructions) */}
        {scrubHudConfig.showLargeHud && (scrubState || scrubHoldMessage) && (
          <div
            className={`absolute ${
              isExpandedMode
                ? scrubBarMode === "compact"
                  ? "bottom-[140px]"
                  : scrubBarMode === "minimal"
                  ? "bottom-10"
                  : scrubBarMode === "basic"
                  ? "bottom-[250px]"
                  : "bottom-[420px]"
                : "bottom-4"
            } left-1/2 -translate-x-1/2 z-[100] pointer-events-none select-none flex flex-col gap-2.5 border border-white/15 px-4 py-3 rounded-xl shadow-[0_16px_40px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.1)] transition-all duration-300 min-w-[280px]`}
            style={{
              backgroundColor: `rgba(0, 0, 0, ${scrubHudConfig.opacity})`,
              backdropFilter: `blur(${scrubHudConfig.blur}px)`,
              WebkitBackdropFilter: `blur(${scrubHudConfig.blur}px)`,
            }}
          >
            <div className="flex items-center gap-2.5 w-full">
              {scrubState && (
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]"></span>
                </span>
              )}
              <span className="text-zinc-400 text-[10px] font-bold tracking-widest uppercase font-sans">
                Scrubbing Mode
              </span>
              <div className="flex-1 border-b border-white/5 border-dashed" />
              <span className="text-blue-400 font-mono text-[12px] font-bold flex items-center gap-1.5 whitespace-nowrap">
                {(() => {
                  const holdText =
                    scrubHoldMessage ||
                    (scrubState?.holdEngaged ? "Hold Engaged" : "");
                  const speedText =
                    scrubState?.slowScrubFactor &&
                    scrubState.slowScrubFactor > 1
                      ? `Slow x${scrubState.slowScrubFactor}`
                      : holdText
                        ? ""
                        : "Normal Speed";
                  return [holdText, speedText].filter(Boolean).join(" | ");
                })()}
              </span>
            </div>

            {scrubState && (
              <div className="flex flex-col gap-2 w-full transition-all duration-300">
                {/* Visual Bar */}
                {scrubState.slowScrubFactor > 1 && (
                  <div className="h-1.5 w-full bg-zinc-800/80 rounded-full overflow-hidden shadow-inner">
                    <div
                      className="h-full rounded-full transition-all duration-[50ms] ease-out shadow-[0_0_10px_currentColor]"
                      style={{
                        width: `${Math.min(100, Math.max(3, ((scrubState.slowScrubFactor - 1) / Math.max(1, scrubState.maxSlowScrubFactor - 1)) * 100))}%`,
                        backgroundColor: (() => {
                          const pct =
                            (scrubState.slowScrubFactor - 1) /
                            Math.max(1, scrubState.maxSlowScrubFactor - 1);
                          if (pct < 0.33) return "#22c55e"; // green-500
                          if (pct < 0.66) return "#f97316"; // orange-500
                          return "#ef4444"; // red-500
                        })(),
                      }}
                    />
                  </div>
                )}

                {/* Instructions */}
                {!scrubState.holdEngaged && !scrubHoldMessage && (
                  <div className="flex flex-col text-[10px] items-center gap-1 mt-1 bg-white/5 rounded-lg border border-white/5 p-2 shadow-inner">
                    <div className="flex items-center gap-1.5 grayscale opacity-80 hover:grayscale-0 hover:opacity-100 transition-all">
                      <span className="text-zinc-300 font-bold uppercase tracking-wider">
                        Drag Up
                      </span>
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
                      >
                        <path
                          d="M12 20V4M12 4L5 11M12 4L19 11"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-blue-400"
                        />
                      </svg>
                      <span className="text-zinc-400 font-medium tracking-wide">
                        To Slow Scrub
                      </span>
                    </div>
                    <div className="w-4/5 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
                    <div className="flex items-center gap-1.5 opacity-60 hover:opacity-100 transition-all">
                      <span className="text-zinc-300 font-bold uppercase tracking-wider">
                        Drag Down
                      </span>
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
                      >
                        <path
                          d="M12 4V20M12 20L5 13M12 20L19 13"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-purple-400"
                        />
                      </svg>
                      <span className="text-zinc-400 font-medium tracking-wide">
                        For Scrub Hold
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Compact Speed Rate HUD Badge */}
        {scrubHudConfig.showCompactRateHud && !scrubHudConfig.showLargeHud && (scrubState || scrubHoldMessage) && (
          <div
            className={`absolute ${
              isExpandedMode
                ? scrubBarMode === "compact"
                  ? "bottom-[140px]"
                  : scrubBarMode === "minimal"
                  ? "bottom-10"
                  : scrubBarMode === "basic"
                  ? "bottom-[250px]"
                  : "bottom-[420px]"
                : "bottom-4"
            } left-1/2 -translate-x-1/2 z-[100] pointer-events-none select-none flex items-center gap-2 border border-blue-500/30 px-3.5 py-1.5 rounded-full shadow-[0_12px_32px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.15)] transition-all duration-300 font-mono text-xs font-bold`}
            style={{
              backgroundColor: `rgba(0, 0, 0, ${Math.max(0.6, scrubHudConfig.opacity + 0.35)})`,
              backdropFilter: `blur(${scrubHudConfig.blur}px)`,
              WebkitBackdropFilter: `blur(${scrubHudConfig.blur}px)`,
            }}
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]"></span>
            </span>
            <span className="text-zinc-300 text-[11px] uppercase tracking-wider font-semibold">Rate:</span>
            <span className="text-emerald-400 text-xs font-bold">
              {(() => {
                if (scrubState?.slowScrubFactor && scrubState.slowScrubFactor > 1) {
                  return `1/${scrubState.slowScrubFactor}x Speed`;
                }
                if (scrubHoldMessage) return scrubHoldMessage;
                return "1.0x Speed";
              })()}
            </span>
          </div>
        )}

        {isUndocked && !isPopup && viewportSize.h >= 240 && (
          <div
            data-remote-control-badge="true"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3 py-1 rounded-full bg-black/75 border border-sky-500/50 text-sky-200 text-[11px] font-medium whitespace-nowrap"
          >
            Remote control for the undocked player
          </div>
        )}

        {(isPopup || !isUndocked) && renderCinemaBar?.(isPlayerLocked || shouldAutoHideControls)}

        {/* Top Left Icon Controls Bar (ALWAYS Visible, moves around like Top Right buttons) */}
        <div
          data-font-group="player_overlays"
          data-player-buttons="left"
          className="absolute flex flex-wrap items-center gap-2 z-30 transition-all duration-300 font-group-hover-highlight"
          style={{
            left: `${leftOffsetLeftPx}px`,
            maxWidth: `max(220px, calc(100% - ${leftOffsetLeftPx + rightRowWidths[surface.id] + 32}px))`,
            top: `${topOffsetLeftPx}px`,
            opacity:
              isPlayerLocked || shouldAutoHideControls
                ? 0
                : 1,
            pointerEvents:
              isPlayerLocked || shouldAutoHideControls
                ? "none"
                : "auto",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => handleToggleInfoPanel(!isInfoPanelOpen)}
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              isInfoPanelOpen
                ? "bg-blue-600/85 border-blue-400 text-white shadow-[0_0_10px_rgba(59,130,246,0.4)]"
                : "bg-black/75 hover:bg-black/90 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={isInfoPanelOpen ? "Hide Video Information Panel" : "Show Video Information & Pivot Controls"}
          >
            <Info className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsClockOverlayOpen((prev) => !prev)}
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              isClockOverlayOpen
                ? "bg-blue-600/85 border-blue-400 text-white shadow-[0_0_10px_rgba(59,130,246,0.4)]"
                : "bg-black/75 hover:bg-black/90 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={isClockOverlayOpen ? "Hide Date & Time Overlay" : "Show Elegant Date & Time Overlay"}
          >
            <Clock className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsAgeClockOverlayOpen((prev) => !prev)}
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              isAgeClockOverlayOpen
                ? "bg-emerald-600/85 border-emerald-400 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]"
                : "bg-black/75 hover:bg-black/90 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={isAgeClockOverlayOpen ? "Hide Age Clock Overlay" : "Show Age Clock Overlay (Birthdays & Object Ages)"}
          >
            <Hourglass className="w-4 h-4 text-emerald-400" />
          </button>
          <button
            type="button"
            onClick={() => {
              kinetiFieldEngine.resumeIfNeeded();
              updateAudioDspSettings((prev) => ({
                ...prev,
                waveformVisible: !prev.waveformVisible,
              }));
            }}
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              audioDspSettings.waveformVisible
                ? "bg-cyan-600/85 border-cyan-400 text-white shadow-[0_0_10px_rgba(34,211,238,0.4)]"
                : "bg-black/75 hover:bg-black/90 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={
              audioDspSettings.waveformVisible
                ? "Hide KinetiField Audio Waveform Window"
                : "Show KinetiField Audio Waveform Window (works with EQ/3D/8D ON or OFF)"
            }
          >
            <AudioWaveform className={`w-4 h-4 ${audioDspSettings.waveformVisible ? "text-white" : "text-cyan-400"}`} />
          </button>
          <button
            onClick={() => {
              const nextState = !isGrowthChartOverlayOpen;
              setIsGrowthChartOverlayOpen(nextState);
              cfgStorage.setItem("stitch_dvr_growth_chart_overlay_open", String(nextState));

              if (nextState) {
                // If unhiding, check if any members are currently configured with showGrowthChart: true
                try {
                  const saved = cfgStorage.getItem("stitch_dvr_age_clock_members");
                  const list = saved ? JSON.parse(saved) : DEFAULT_SUBJECTS;
                  if (Array.isArray(list) && list.length > 0) {
                    const enabledMembers = list.filter(
                      (s: any) => (s.category === "person" || s.category === "child") && s.showGrowthChart
                    );
                    // If no members are configured yet in clean state, enable first eligible person/child so a graph pops up
                    if (enabledMembers.length === 0) {
                      const firstEligible = list.find((s: any) => s.category === "person" || s.category === "child");
                      if (firstEligible) {
                        const finalList = list.map((s: any) =>
                          s.id === firstEligible.id ? { ...s, showGrowthChart: true } : s
                        );
                        cfgStorage.setItem("stitch_dvr_age_clock_members", JSON.stringify(finalList));
                        window.dispatchEvent(
                          new CustomEvent("stitch-dvr-age-clock-updated", {
                            detail: { sourceNamespace: cfgStorage.namespace || "main" },
                          }),
                        );
                      }
                    }
                  }
                } catch {}
                window.dispatchEvent(
                  new CustomEvent("stitch-growth-overlay-toggled", {
                    detail: { open: true, sourceNamespace: cfgStorage.namespace || "main" },
                  }),
                );
              } else {
                // When hiding, leave the checked on/off configuration in the Member List completely intact!
                window.dispatchEvent(
                  new CustomEvent("stitch-growth-overlay-toggled", {
                    detail: { open: false, sourceNamespace: cfgStorage.namespace || "main" },
                  }),
                );
              }
            }}
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              isGrowthChartOverlayOpen
                ? "bg-pink-600/80 border-pink-400 text-white shadow-[0_0_10px_rgba(236,72,153,0.4)]"
                : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={isGrowthChartOverlayOpen ? "Hide Growth Tracking Graphs (Preserves Member Settings)" : "Show Growth Tracking Graphs (As Configured in Member List)"}
          >
            <TrendingUp className="w-4 h-4 text-pink-400" />
          </button>
          <button
            onClick={() => setIsStopwatchOverlayOpen((prev) => !prev)}
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              isStopwatchOverlayOpen
                ? "bg-amber-500/80 border-amber-300 text-black font-bold shadow-[0_0_10px_rgba(245,158,11,0.4)]"
                : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={isStopwatchOverlayOpen ? "Hide Stopwatch / Lab Timer Overlay" : "Show Stopwatch / Lab Timer (Precision Experiment & Event Timing)"}
          >
            <Timer className="w-4 h-4 text-amber-400" />
          </button>
          <div ref={isPopup ? undefined : liquidFlowMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsLiquidFlowMenuOpen((prev) => !prev)}
              className={`px-2 py-2 rounded border transition-colors flex items-center gap-1.5 cursor-pointer ${
                perfSettings.liquidFlowEnabled
                  ? "bg-blue-600/80 border-blue-400 text-white shadow-[0_0_10px_rgba(59,130,246,0.4)]"
                  : isLiquidFlowMenuOpen
                    ? "bg-zinc-800 border-zinc-600 text-white"
                    : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
              }`}
              title="LiquidFlow Motion Controls, Split Comparison & RIFE Video Export"
            >
              <LiquidFlowIcon className={`w-4 h-4 ${perfSettings.liquidFlowEnabled ? "text-white" : "text-blue-400"}`} />
              <span className={`text-[11px] font-mono font-semibold tabular-nums ${showTopBarLabels || perfSettings.liquidFlowEnabled ? "hidden sm:inline" : "hidden"}`}>
                {perfSettings.liquidFlowEnabled
                  ? `${perfSettings.liquidFlowMethod === "rife" ? "RIFE" : "Flow"}${effectiveLiquidFlowFps ? ` ${effectiveLiquidFlowFps}Hz` : ""}`
                  : "LiquidFlow"}
              </span>
            </button>

            <LiquidFlowMenuPanel
              isOpen={whenHere(isLiquidFlowMenuOpen)}
              onClose={() => setIsLiquidFlowMenuOpen(false)}
              liquidFlowEnabled={perfSettings.liquidFlowEnabled}
              liquidFlowMethod={perfSettings.liquidFlowMethod}
              targetFrameRatePreset={perfSettings.targetFrameRatePreset}
              customTargetFps={perfSettings.customTargetFps}
              effectiveLiquidFlowFps={effectiveLiquidFlowFps}
              detectedRefreshRateHz={detectedRefreshRateHz}
              splitScreen={splitScreen}
              onUpdateSplitScreen={(patch) => {
                if (
                  patch.enabled &&
                  patch.compareTarget === "liquidflow" &&
                  !perfSettings.liquidFlowEnabled
                ) {
                  savePerformanceSettings({ liquidFlowEnabled: true });
                }
                handleUpdateSplitScreen(patch);
              }}
              onToggleLiquidFlow={(nextEnabled) => {
                if (nextEnabled && activeVideo) {
                  setRifeOriginalBypassedIds((prevBypass) => {
                    if (!prevBypass[activeVideo.id]) return prevBypass;
                    const copy = { ...prevBypass };
                    delete copy[activeVideo.id];
                    return copy;
                  });
                }
                savePerformanceSettings({ liquidFlowEnabled: nextEnabled });
                reportDiagnostic(
                  "INFO",
                  "LIQUIDFLOW",
                  `[LIQUIDFLOW-TOGGLE] ${nextEnabled ? "Enabled" : "Disabled"} (${perfSettings.liquidFlowMethod === "rife" ? "RIFE Vulkan" : "Fast Optical Flow"})`,
                );
              }}
              onSelectLiquidFlowMethod={(method) => {
                if (activeVideo) {
                  setRifeOriginalBypassedIds((prevBypass) => {
                    if (!prevBypass[activeVideo.id]) return prevBypass;
                    const copy = { ...prevBypass };
                    delete copy[activeVideo.id];
                    return copy;
                  });
                }
                savePerformanceSettings({
                  liquidFlowMethod: method,
                  liquidFlowEnabled: true,
                });
                reportDiagnostic(
                  "INFO",
                  "LIQUIDFLOW",
                  `[LIQUIDFLOW-MODE] Switched player mode to ${method === "rife" ? "RIFE (Vulkan)" : "Fast Optical Flow"}`,
                );
              }}
              onSelectTargetFpsPreset={(preset) => {
                if (activeVideo) {
                  setRifeOriginalBypassedIds((prevBypass) => {
                    if (!prevBypass[activeVideo.id]) return prevBypass;
                    const copy = { ...prevBypass };
                    delete copy[activeVideo.id];
                    return copy;
                  });
                }
                savePerformanceSettings({ targetFrameRatePreset: preset });
              }}
              activeJob={
                liquidFlowJob && activeVideo && liquidFlowJob.videoId === activeVideo.id
                  ? liquidFlowJob
                  : null
              }
              isProgressWindowDismissed={isLiquidFlowProgressDismissed}
              onReopenProgressWindow={() => setIsLiquidFlowProgressDismissed(false)}
              onCancelJob={() => {
                if (liquidFlowJob) {
                  const key = `${liquidFlowJob.videoId}|${liquidFlowJob.targetFps}|${perfSettings.liquidFlowGpuIndex}`;
                  liquidFlowCancelledKeysRef.current.add(key);
                  reportDiagnostic(
                    "INFO",
                    "LIQUIDFLOW",
                    `[LIQUIDFLOW-CANCEL] User stopped synthesis at ${Math.round(liquidFlowJob.percent)}% (${liquidFlowJob.stage}). Using native playback.`,
                  );
                }
                void invokeCancelLiquidFlowJob();
                setLiquidFlowFallbackReason("Stopped by user (native playback)");
                setLiquidFlowJob(null);
              }}
              fallbackReason={liquidFlowFallbackReason}
              activeExportQueueCount={
                rifeQueueSnapshot.activeCount + rifeQueueSnapshot.queuedCount
              }
              totalExportQueueCount={rifeQueueSnapshot.items.length}
              onOpenExportModal={() => setIsRifeExportModalOpen(true)}
              onOpenExportQueue={() => rifeExportQueue.openQueue()}
            />
          </div>
          <button
            type="button"
            onClick={() =>
              savePerformanceSettings({ showRealFps: !perfSettings.showRealFps })
            }
            className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
              perfSettings.showRealFps
                ? "bg-emerald-600/80 border-emerald-400 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]"
                : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={
              perfSettings.showRealFps
                ? "Hide Real FPS Telemetry (VIDEO, GENERATED & DISPLAY + Graph)"
                : "Show Real FPS Telemetry (VIDEO, GENERATED & DISPLAY + Graph)"
            }
          >
            <Activity className="w-4 h-4 text-emerald-400" />
          </button>

          {/* Resource Monitor Button right beside Real-Time FPS Telemetry */}
          <button
            type="button"
            onClick={() => setIsResourceMonitorOpen((prev) => !prev)}
            className={`px-2 py-2 rounded border transition-colors flex items-center gap-1.5 cursor-pointer ${
              isResourceMonitorOpen
                ? "bg-emerald-600/80 border-emerald-400 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]"
                : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={
              isResourceMonitorOpen
                ? "Hide Resource Monitor (GPU/CPU Graph & Side-by-Side Stutter Stats)"
                : "Show Resource Monitor (GPU/CPU Graph & Side-by-Side Stutter Stats)"
            }
          >
            <BarChart3 className={`w-4 h-4 ${isResourceMonitorOpen ? "text-white" : "text-sky-400"}`} />
            <span className={`text-[11px] font-mono font-semibold whitespace-nowrap ${showTopBarLabels ? "hidden md:inline" : "hidden"}`}>
              Resource Monitor
            </span>
          </button>

          {/* Resizable World Minimap Overlay Toggle (v1.1.2) */}
          <button
            type="button"
            onClick={() => setIsMinimapOpen((prev) => !prev)}
            className={`px-2 py-2 rounded border transition-colors flex items-center gap-1.5 cursor-pointer ${
              isMinimapOpen
                ? "bg-emerald-600/80 border-emerald-400 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]"
                : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={
              isMinimapOpen
                ? "Hide World Minimap overlay"
                : "Show resizable World Minimap overlay with glowing location pin"
            }
          >
            <MapPin className={`w-4 h-4 ${isMinimapOpen ? "text-white" : "text-emerald-400"}`} />
            <span className={`text-[11px] font-mono font-semibold whitespace-nowrap ${showTopBarLabels ? "hidden lg:inline" : "hidden"}`}>
              Minimap
            </span>
          </button>

          {/* Location text: city and country on the video */}
          <button
            type="button"
            onClick={() => toggleLocationText(!isLocationTextOpen)}
            className={`px-2 py-2 rounded border transition-colors flex items-center gap-1.5 cursor-pointer ${
              isLocationTextOpen
                ? "bg-red-600/70 border-red-400 text-white shadow-[0_0_10px_rgba(239,68,68,0.4)]"
                : "bg-black/60 hover:bg-black/80 text-zinc-300 hover:text-white border-zinc-800"
            }`}
            title={
              isLocationTextOpen
                ? "Hide the location text"
                : "Show where this was recorded as text on the video, such as the city and country"
            }
          >
            <LocationPinIcon className="w-4 h-4" />
            <span className={`text-[11px] font-mono font-semibold whitespace-nowrap ${showTopBarLabels ? "hidden lg:inline" : "hidden"}`}>
              Location
            </span>
          </button>

          {/* CPU / GPU Live Indicator & Manual Override Buttons (controlled in Codec & Audio Settings) */}
          {decoderState.settings.showTopBarButtons && (
            <div
              className="flex items-center rounded border border-zinc-800 bg-black/70 overflow-hidden"
              role="group"
              aria-label="Decoder Engine Selector"
            >
              <button
                type="button"
                onClick={handleResumeAutoDecoder}
                className={`px-1.5 py-2 text-[10px] font-mono font-bold transition-colors flex items-center gap-1 cursor-pointer border-r border-zinc-800 ${
                  decoderState.settings.mode === "auto" && !decoderState.isManualOverride
                    ? "bg-purple-600/85 text-white shadow-[inset_0_0_8px_rgba(192,132,252,0.5)]"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                }`}
                title="Auto Smart Switch: picks whichever engine (GPU or CPU) has the least stutter"
              >
                <Sparkles className="w-3 h-3" />
                <span className="hidden lg:inline">AUTO</span>
              </button>
              <button
                type="button"
                onClick={() => handleManualDecoderOverride("cpu")}
                className={`px-2 py-2 text-[10px] font-mono font-bold transition-colors flex items-center gap-1 cursor-pointer border-r border-zinc-800 ${
                  decoderState.activeEngine === "cpu"
                    ? "bg-sky-600/90 text-white shadow-[0_0_12px_rgba(56,189,248,0.55)]"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                }`}
                title={
                  decoderState.activeEngine === "cpu"
                    ? `Running on CPU${decoderState.isManualOverride ? " (Manual Override)" : " (Auto Selected)"}, click to keep locked on CPU`
                    : "Click to force CPU (Software) decoding and offload GPU"
                }
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>CPU</span>
              </button>
              <button
                type="button"
                onClick={() => handleManualDecoderOverride("gpu")}
                className={`px-2 py-2 text-[10px] font-mono font-bold transition-colors flex items-center gap-1 cursor-pointer ${
                  decoderState.activeEngine === "gpu"
                    ? "bg-emerald-600/90 text-white shadow-[0_0_12px_rgba(52,211,153,0.55)]"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                }`}
                title={
                  decoderState.activeEngine === "gpu"
                    ? `Running on GPU${decoderState.isManualOverride ? " (Manual Override)" : " (Auto Selected)"}, click to keep locked on GPU`
                    : "Click to force GPU (Hardware) decoding"
                }
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>GPU</span>
              </button>
            </div>
          )}

          {/* Top-bar clickable status chip when floating RIFE processing window is dismissed */}
          {liquidFlowJob &&
            activeVideo &&
            liquidFlowJob.videoId === activeVideo.id &&
            isLiquidFlowProgressDismissed && (
              <button
                type="button"
                data-liquidflow-status-chip="true"
                onClick={() => setIsLiquidFlowProgressDismissed(false)}
                className="px-2.5 py-1.5 rounded bg-blue-950/90 hover:bg-blue-900/90 border border-blue-500/70 text-blue-100 text-[11px] font-mono font-semibold flex items-center gap-2 shadow-[0_0_14px_rgba(37,99,235,0.45)] cursor-pointer transition-colors whitespace-nowrap tabular-nums"
                title="RIFE processing in background, click to reopen status window"
              >
                <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
                <span>
                  RIFE {Math.round(liquidFlowJob.percent)}% · {liquidFlowJob.stage}
                </span>
                <span className="text-[10px] text-blue-300 underline underline-offset-2">
                  Open
                </span>
              </button>
            )}
        </div>

        <RifeExportModal
          isOpen={whenHere(isRifeExportModalOpen)}
          onClose={() => setIsRifeExportModalOpen(false)}
          initialVideo={activeVideo}
          availableVideos={allVideos && allVideos.length > 0 ? allVideos : videos}
        />

        <RealFpsTelemetryHud
          enabled={perfSettings.showRealFps}
          videoElement={
            activeVideo && !isPhoto(activeVideo.file as unknown as File)
              ? activeVideoIndex === 1
                ? videoRef1.current
                : videoRef2.current
              : null
          }
          isPlaying={isPlaying}
          isPhoto={Boolean(activeVideo && isPhoto(activeVideo.file as unknown as File))}
          hasActiveMedia={Boolean(activeVideo)}
          liquidFlowMethod={perfSettings.liquidFlowMethod}
          fastFlowStats={fastFlowStats}
          liquidFlowAppliedHz={
            liquidFlowApplied && activeVideo && liquidFlowApplied.videoId === activeVideo.id
              ? liquidFlowApplied.targetFps
              : null
          }
          liquidFlowTargetHz={
            perfSettings.liquidFlowEnabled && isTauriEnvironment() && effectiveLiquidFlowFps
              ? effectiveLiquidFlowFps
              : null
          }
          liquidFlowJob={
            liquidFlowJob && activeVideo && liquidFlowJob.videoId === activeVideo.id
              ? liquidFlowJob
              : null
          }
          liquidFlowFallbackReason={liquidFlowFallbackReason}
          onBoundsChange={surface.setBounds.fpsHud}
        />

        <ResourceMonitorHud
          isOpen={isResourceMonitorOpen}
          isShown={isPopup || isVisibleInMainWindow}
          onClose={() => setIsResourceMonitorOpen(false)}
          decoderState={decoderState}
          onManualOverride={handleManualDecoderOverride}
          onResumeAuto={handleResumeAutoDecoder}
          onBoundsChange={surface.setBounds.resourceMonitor}
        />

        <PlayerMinimapOverlay
          key={`minimap-${hudKey}`}
          isOpen={isMinimapOpen}
          onClose={() => setIsMinimapOpen(false)}
          coords={
            activeVideoGpsInfo.coords ||
            activeVideoCalculatedGps?.coords ||
            null
          }
          locationLabel={
            activeVideoGpsInfo.coords
              ? activeVideoGpsInfo.displayText
              : activeVideoCalculatedGps?.locationLabel || null
          }
          isCalculated={Boolean(
            !activeVideoGpsInfo.coords && activeVideoCalculatedGps?.coords,
          )}
          onOpenOnFullMap={
            onOpenOnMap && activeVideo
              ? () => {
                  const targetCoords =
                    activeVideoGpsInfo.coords ||
                    activeVideoCalculatedGps?.coords ||
                    null;
                  onOpenOnMap(activeVideo.id, targetCoords);
                }
              : undefined
          }
        />

        <LiquidFlowProgressBar
          visible={Boolean(
            liquidFlowJob &&
              activeVideo &&
              liquidFlowJob.videoId === activeVideo.id &&
              !isLiquidFlowProgressDismissed,
          )}
          stage={liquidFlowJob?.stage || "extract"}
          message={liquidFlowJob?.message || "Synthesizing intermediate frames..."}
          percent={liquidFlowJob?.percent ?? 0}
          targetFps={liquidFlowJob?.targetFps ?? (effectiveLiquidFlowFps || 60)}
          sourceFps={liquidFlowJob?.sourceFps}
          framesDone={liquidFlowJob?.framesDone}
          framesTotal={liquidFlowJob?.framesTotal}
          genFps={liquidFlowJob?.genFps}
          onDismiss={() => setIsLiquidFlowProgressDismissed(true)}
          onCancelFallback={() => {
            if (liquidFlowJob) {
              const key = `${liquidFlowJob.videoId}|${liquidFlowJob.targetFps}|${perfSettings.liquidFlowGpuIndex}`;
              liquidFlowCancelledKeysRef.current.add(key);
              reportDiagnostic(
                "INFO",
                "LIQUIDFLOW",
                `[LIQUIDFLOW-CANCEL] User stopped synthesis at ${Math.round(liquidFlowJob.percent)}% (${liquidFlowJob.stage}). Using native playback.`,
              );
            }
            void invokeCancelLiquidFlowJob();
            setLiquidFlowFallbackReason("Stopped by user (native playback)");
            setLiquidFlowJob(null);
          }}
        />

        {/* Video Information Panel Overlay */}
        {isInfoPanelOpen && (
          <div
            ref={isPopup ? undefined : infoPanelRef}
            className={`absolute z-[100] font-mono select-none ${isDraggingInfo ? "" : "transition-all duration-300"}`}
            style={{
              top: `${currentInfoPos.y}px`,
              left: `${currentInfoPos.x}px`,
              // The panel shrinks inside this and scrolls, so its edges stay reachable.
              ...(infoViewMode === "full"
                ? {
                    display: "flex",
                    flexDirection: "column" as const,
                    maxHeight: `max(${ADVANCED_INFO_MIN_HEIGHT}px, calc(100% - ${coveredByControls}px - ${currentInfoPos.y}px - 16px))`,
                  }
                : null),
              opacity:
                isPlayerLocked ||
                (shouldAutoHideControls && !currentIsInfoPinned)
                  ? 0
                  : 1,
              pointerEvents:
                isPlayerLocked ||
                (shouldAutoHideControls && !currentIsInfoPinned)
                  ? "none"
                  : "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {infoViewMode === "basic" ? (
              <div
                data-font-group="hud_video_info"
                className={`flex flex-col relative select-text font-mono leading-relaxed group font-group-hover-highlight ${
                  shouldAutoHideControls && currentIsInfoPinned
                    ? "bg-transparent border-transparent pointer-events-none"
                    : "bg-black/92 rounded-lg border border-zinc-800 shadow-2xl"
                }`}
                style={{
                  width: "max-content",
                  height: currentInfoSize.h || "auto",
                  maxHeight: `calc(100% - ${isExpandedMode ? lowerPanelHeight : 0}px - ${currentInfoPos.y}px - 16px)`,
                  overflowY: "auto",
                  padding: `${Math.max(14, 14 * (currentInfoSize.w / 290))}px`,
                  gap: `${Math.max(8, 8 * (currentInfoSize.w / 290))}px`,
                }}
              >
                <div
                  className={`flex items-center justify-between pb-1.5 flex-row cursor-move ${
                    shouldAutoHideControls && currentIsInfoPinned
                      ? "hidden"
                      : "border-b border-zinc-800/80"
                  }`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsDraggingInfo(true);
                    infoDragRef.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      startPosX: currentInfoPos.x,
                      startPosY: currentInfoPos.y,
                    };
                  }}
                >
                  <span className="text-white font-semibold flex items-center gap-1.5 uppercase text-xs">
                    <Info className="w-3.5 h-3.5 text-blue-400" /> Information
                  </span>
                  <div
                    className="flex items-center gap-1.5 flex-row cursor-auto ml-auto"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => {
                        setDetailedInfoPos(currentInfoPos);
                        setInfoViewMode("full");
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-blue-500/20 hover:bg-blue-500/35 border border-blue-500/40 text-blue-300 hover:text-white transition-all shadow-sm cursor-pointer"
                      title="View Advanced Technical Metadata, Codecs & Details"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400" />
                      <span>Advanced Info</span>
                    </button>
                    <button
                      onClick={toggleInfoPinned}
                      className={`${currentIsInfoPinned ? "text-blue-400 bg-blue-500/20" : "text-zinc-500 hover:text-zinc-300"} p-1 rounded transition-all cursor-pointer`}
                      title="Pin overlay during idle fullscreen"
                    >
                      {currentIsInfoPinned ? (
                        <Pin className="w-3.5 h-3.5" />
                      ) : (
                        <PinOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      onClick={() => handleToggleInfoPanel(false)}
                      className="text-zinc-500 hover:text-white p-1 rounded transition-all hover:bg-white/10 cursor-pointer ml-0.5"
                      title="Close Information Panel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {activeVideo ? (
                  <div
                    className={`flex flex-col gap-1.5 select-text ${
                      shouldAutoHideControls && currentIsInfoPinned
                        ? "*:text-shadow-outline"
                        : ""
                    }`}
                  >
                    <div className="flex flex-col gap-0.5">
                      <span
                        className={`font-medium break-all selection:bg-blue-600/30 select-all ${
                          shouldAutoHideControls && currentIsInfoPinned
                            ? "text-white drop-shadow-[0_1px_1px_rgba(0,0,0,1)] [-webkit-text-stroke:1px_rgba(0,0,0,0.8)]"
                            : "text-white"
                        }`}
                        style={{
                          fontSize:
                            shouldAutoHideControls && currentIsInfoPinned
                              ? `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${16 * (currentInfoSize.w / 290)}px * var(--stitch-font-scale, 1)))`
                              : `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${12 * (currentInfoSize.w / 290)}px * var(--stitch-font-scale, 1)))`,
                        }}
                        title={activeVideo.name}
                      >
                        {activeVideo.name}
                      </span>
                    </div>
                    {getParentDirectory(activeVideo) && (
                      <div className="leading-tight">
                        <span
                          className={`font-medium break-all selection:bg-blue-600/30 select-all ${
                            shouldAutoHideControls && currentIsInfoPinned
                              ? "text-white drop-shadow-[0_1px_1px_rgba(0,0,0,1)] [-webkit-text-stroke:1px_rgba(0,0,0,0.8)]"
                              : "text-zinc-300"
                          }`}
                          style={{
                            fontSize:
                              shouldAutoHideControls && currentIsInfoPinned
                                ? `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${16 * (currentInfoSize.w / 290)}px * var(--stitch-font-scale, 1)))`
                                : `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${12 * (currentInfoSize.w / 290)}px * var(--stitch-font-scale, 1)))`,
                          }}
                          title={formatWindowsPath(getParentDirectory(activeVideo))}
                        >
                          {formatFolderDisplay(getParentDirectory(activeVideo), 45)}
                        </span>
                      </div>
                    )}
                    <div
                      className={`mt-0.5 ${
                        shouldAutoHideControls && currentIsInfoPinned
                          ? "text-zinc-200 drop-shadow-[0_1px_1px_rgba(0,0,0,1)] [-webkit-text-stroke:1px_rgba(0,0,0,0.8)]"
                          : "text-zinc-405"
                      }`}
                      style={{
                        fontSize:
                          shouldAutoHideControls && currentIsInfoPinned
                            ? `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${14 * (currentInfoSize.w / 290)}px * var(--stitch-font-scale, 1)))`
                            : `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${10 * (currentInfoSize.w / 290)}px * var(--stitch-font-scale, 1)))`,
                      }}
                    >
                      {new Date(currentTimestamp).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: true,
                      })}
                    </div>

                    {/* Resizer Handle */}
                    {!(shouldAutoHideControls && currentIsInfoPinned) && (
                      <div
                        className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setIsResizingInfo(true);
                          infoResizeRef.current = {
                            startX: e.clientX,
                            startY: e.clientY,
                            startWidth: currentInfoSize.w,
                            startHeight: currentInfoSize.h || 0,
                          };
                        }}
                      >
                        <div className="w-2 h-2 border-r-2 border-b-2 border-zinc-600 rounded-sm" />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-zinc-500 italic">
                    No media currently loaded
                  </div>
                )}
              </div>
            ) : (
              <AdvancedInfoPanel
                video={activeVideo}
                mode="hud"
                currentTimestamp={currentTimestamp}
                activeFps={activeFps || 30}
                codecLabelOverride={activeVideo ? getCodecInfo(activeVideo) : undefined}
                bitrateLabelOverride={activeVideo ? getBitrateInfo(activeVideo) : undefined}
                fallbackDimensions={(() => {
                  const el = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
                  if (el && el.videoWidth > 0 && el.videoHeight > 0) {
                    return { width: el.videoWidth, height: el.videoHeight };
                  }
                  return null;
                })()}
                realGpsOverride={activeVideoGpsInfo.coords}
                locationLabelOverride={activeVideoGpsInfo.coords ? activeVideoGpsDisplay : null}
                calculatedGpsOverride={!activeVideoGpsInfo.coords ? activeVideoCalculatedGps : null}
                calcGpsSettings={calcGpsSettings}
                calcGpsCalculating={calcGpsCalculating}
                calcGpsFailed={Boolean(activeCalcFailure)}
                onForceCalculateGps={() => void handleForceCalculateGps()}
                onUpdateVideo={onUpdateVideo}
                onGoToFolder={onGoToFolderView}
                onOpenOnMap={onOpenOnMap}
                onChangeTimeRange={onChangeTimeRange}
                onSwitchToBasic={() => {
                  setBasicInfoPos(currentInfoPos);
                  setInfoViewMode("basic");
                }}
                isPinned={currentIsInfoPinned}
                onTogglePinned={toggleInfoPinned}
                shouldAutoHideControls={shouldAutoHideControls}
                onClose={() => {
                  handleToggleInfoPanel(false);
                  setInfoViewMode("basic");
                }}
                width={currentInfoSize.w}
                height={currentInfoSize.h}
                onHeaderMouseDown={(e) => {
                  e.preventDefault();
                  setIsDraggingInfo(true);
                  infoDragRef.current = {
                    startX: e.clientX,
                    startY: e.clientY,
                    startPosX: currentInfoPos.x,
                    startPosY: currentInfoPos.y,
                  };
                }}
                onResizeStart={(axis, e, panel) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsResizingInfo(true);
                  infoResizeRef.current = {
                    startX: e.clientX,
                    startY: e.clientY,
                    startWidth: panel.offsetWidth,
                    startHeight: panel.offsetHeight,
                    axis,
                  };
                }}
                onResizeReset={() => setDetailedInfoSize(parseAdvancedInfoSize(null))}
              />
            )}
        </div>
      )}
          {(scrubState || scrubHoldMessage) && (
            <div className="bg-black/80 border border-blue-500/30 text-white px-3 py-2 rounded-xl text-xs font-mono shadow-[0_8px_24px_rgba(0,0,0,0.6)] font-bold flex flex-col items-center gap-2 shrink-0 select-none min-w-[200px]">
              <div className="flex items-center gap-2 w-full px-1">
                {scrubState && (
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)] animate-pulse" />
                )}
                <span>
                  {(() => {
                    const holdText =
                      scrubHoldMessage ||
                      (scrubState?.holdEngaged ? "Scrub Hold Engaged" : "");
                    const speedText =
                      scrubState?.slowScrubFactor &&
                      scrubState.slowScrubFactor > 1
                        ? `x${scrubState.slowScrubFactor}`
                        : holdText
                          ? ""
                          : "Scrubbing";
                    return [holdText, speedText].filter(Boolean).join(" | ");
                  })()}
                </span>
              </div>
              {scrubState && scrubState.slowScrubFactor > 1 && (
                <div className="w-full h-1 bg-zinc-800 rounded-full overflow-hidden overflow-hidden mt-1">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(5, ((scrubState.slowScrubFactor - 1) / Math.max(1, scrubState.maxSlowScrubFactor - 1)) * 100))}%`,
                      backgroundColor: (() => {
                        const pct =
                          (scrubState.slowScrubFactor - 1) /
                          Math.max(1, scrubState.maxSlowScrubFactor - 1);
                        if (pct < 0.33) return "#22c55e";
                        if (pct < 0.66) return "#f97316";
                        return "#ef4444";
                      })(),
                    }}
                  />
                </div>
              )}
            </div>
          )}

        {/* Date & Time HUD Overlay (toggled via Clock icon) */}
        <DateTimeHudOverlay
          key={`clock-${hudKey}`}
          timestamp={currentTimestamp}
          isOpen={isClockOverlayOpen}
          onClose={() => setIsClockOverlayOpen(false)}
          isExpandedMode={isExpandedMode}
          fps={activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFps || 30)}
          onBoundsChange={surface.setBounds.clock}
          onMenuOpenChange={ifHere(setIsClockMenuOpen)}
          hasActiveVideo={Boolean(activeVideo && currentTimestamp > 0)}
          videoElapsedSec={activeCurrentSec}
          videoDurationSec={isFlagActive ? activeFlagDurationSec : (activeVideo?.duration || 0)}
          videoName={activeVideo?.name}
          viewElapsedSec={continuousCurrentSec}
          viewDurationSec={continuousDurationSec}
          timelineSpanElapsedSec={globalCurrentSec}
          timelineSpanDurationSec={globalDurationSec}
        />

        {/* Location text, which looks and is set up like the clock */}
        <DateTimeHudOverlay
          key={`location-${hudKey}`}
          location={activeLocationParts}
          timestamp={currentTimestamp}
          isOpen={isLocationTextOpen}
          onClose={() => toggleLocationText(false)}
          isExpandedMode={isExpandedMode}
          onMenuOpenChange={ifHere(setIsLocationMenuOpen)}
          hasActiveVideo={Boolean(activeVideo)}
        />

        {/* Age Clock HUD Overlay (toggled via Age Clock / Hourglass icon) */}
        <AgeClockHudOverlay
          key={`age-${hudKey}`}
          timestamp={currentTimestamp}
          isOpen={isAgeClockOverlayOpen}
          onClose={() => setIsAgeClockOverlayOpen(false)}
          isExpandedMode={isExpandedMode}
          fps={activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFps || 30)}
          onBoundsChange={surface.setBounds.ageClock}
          onMenuOpenChange={ifHere(setIsAgeClockMenuOpen)}
        />

        {/* Stopwatch / Lab Timer HUD Overlay (toggled via Timer icon) */}
        <StopwatchHudOverlay
          key={`stopwatch-${hudKey}`}
          timestamp={currentTimestamp}
          isPlaying={isPlaying}
          isOpen={isStopwatchOverlayOpen}
          onClose={() => setIsStopwatchOverlayOpen(false)}
          videoStartTime={activeVideo?.startTime || 0}
          fps={activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFps || 30)}
          isExpandedMode={isExpandedMode}
          onBoundsChange={surface.setBounds.stopwatch}
          onMenuOpenChange={ifHere(setIsStopwatchMenuOpen)}
        />

        {/* Child Growth Tracking Chart HUD Overlay (toggled via Style menu Display Settings or HUD button) */}
        <GrowthChartHudOverlay
          key={`growth-${hudKey}`}
          timestamp={currentTimestamp}
          isOpen={isGrowthChartOverlayOpen}
          onClose={() => setIsGrowthChartOverlayOpen(false)}
          isExpandedMode={isExpandedMode}
          activeSubject={activeGrowthSubject}
          onBoundsChange={surface.setBounds.growthChart}
          onMenuOpenChange={ifHere(setIsGrowthChartMenuOpen)}
        />

        {/* KinetiField™ Floating Movable & Resizable Audio Waveform Window */}
        <WaveformPopupWindow
          settings={audioDspSettings}
          isPlaying={isPlaying}
          isLocked={isPlayerLocked}
          onHide={() =>
            updateAudioDspSettings((prev) => ({ ...prev, waveformVisible: false }))
          }
          onOpenSettings={audioEqWindow.open}
          onChangeBounds={(bounds) =>
            updateAudioDspSettings((prev) => ({ ...prev, waveformBounds: bounds }))
          }
          onCycleVisualizerStyle={(nextStyle) =>
            updateAudioDspSettings((prev) => ({ ...prev, visualizerStyle: nextStyle }))
          }
        />

        {/* New Flag / Range Creation Modal */}
        <NewFlagModal
          isOpen={whenHere(isNewFlagModalOpen)}
          onClose={() => setIsNewFlagModalOpen(false)}
          currentTimestamp={currentTimestamp}
          activeVideo={activeVideo}
          videos={sortedVideos}
          activeAlbum={activeAlbum || null}
          startAt={flagStartAt}
          pictureDuration={pictureDuration}
          isPlaying={isPlaying}
          onTogglePlay={handlePlayPauseToggle}
        />

        {(() => {
          // Actively move down buttons if Clock, Age Clock, Stopwatch, Growth Chart, or FPS HUD are placed in top-right
          const clockInTopRight = isClockOverlayOpen && clockBounds?.isOpen && clockBounds.isRightSide && clockBounds.top < 160 && clockBounds.right < 280;
          const ageClockInTopRight = isAgeClockOverlayOpen && ageClockBounds?.isOpen && ageClockBounds.isRightSide && ageClockBounds.top < 160 && ageClockBounds.right < 280;
          const stopwatchInTopRight = isStopwatchOverlayOpen && stopwatchBounds?.isOpen && stopwatchBounds.isRightSide && stopwatchBounds.top < 160 && stopwatchBounds.right < 280;
          const growthChartInTopRight = isGrowthChartOverlayOpen && growthChartBounds?.isOpen && growthChartBounds.isRightSide && growthChartBounds.top < 260 && growthChartBounds.right < 420;
          const fpsHudInTopRight = perfSettings.showRealFps && fpsHudBounds?.isOpen && fpsHudBounds.isRightSide && fpsHudBounds.top < 64 && fpsHudBounds.right < 420;
          const resMonInTopRight = isResourceMonitorOpen && resourceMonitorBounds?.isOpen && resourceMonitorBounds.isRightSide && resourceMonitorBounds.top < 64 && resourceMonitorBounds.right < 540;

          // LocalStorage fallback for initial mount before measurement
          let fallbackClockTopRight = false;
          let fallbackAgeClockTopRight = false;
          let fallbackStopwatchTopRight = false;
          let fallbackGrowthChartTopRight = false;
          let fallbackFpsHudTopRight = false;
          if (!clockBounds && isClockOverlayOpen) {
            try {
              const sc = cfgStorage.getItem("stitch_dvr_hud_position");
              if (sc) {
                const p = JSON.parse(sc);
                if (p.xPercent > 50 && p.yPercent < 25) fallbackClockTopRight = true;
              }
            } catch {}
          }
          if (!ageClockBounds && isAgeClockOverlayOpen) {
            try {
              const sa = cfgStorage.getItem("stitch_dvr_age_clock_position") || cfgStorage.getItem("stitch_dvr_ageclock_position");
              if (sa) {
                const p = JSON.parse(sa);
                if (p.xPercent > 50 && p.yPercent < 25) fallbackAgeClockTopRight = true;
              }
            } catch {}
          }
          if (!stopwatchBounds && isStopwatchOverlayOpen) {
            try {
              const ss = cfgStorage.getItem("stitch_dvr_stopwatch_position");
              if (ss) {
                const p = JSON.parse(ss);
                if (p.xPercent > 50 && p.yPercent < 25) fallbackStopwatchTopRight = true;
              }
            } catch {}
          }
          if (!growthChartBounds && isGrowthChartOverlayOpen) {
            try {
              const sg = cfgStorage.getItem("stitch_dvr_growth_chart_position");
              if (sg) {
                const p = JSON.parse(sg);
                if (p.xPercent > 50 && p.yPercent < 25) fallbackGrowthChartTopRight = true;
              }
            } catch {}
          }
          if (!fpsHudBounds && perfSettings.showRealFps) {
            try {
              const sf = safeLocalStorage.getItem(FPS_HUD_POSITION_STORAGE_KEY);
              if (sf) {
                const p = JSON.parse(sf);
                if (p.xPercent > 50 && p.yPercent < 6) fallbackFpsHudTopRight = true;
              }
            } catch {}
          }

          let topOffsetPx = 16;
          if (clockInTopRight && clockBounds) {
            topOffsetPx = Math.max(topOffsetPx, clockBounds.bottom + 8);
          } else if (fallbackClockTopRight) {
            topOffsetPx = Math.max(topOffsetPx, 84);
          }

          if (ageClockInTopRight && ageClockBounds) {
            topOffsetPx = Math.max(topOffsetPx, ageClockBounds.bottom + 8);
          } else if (fallbackAgeClockTopRight) {
            topOffsetPx = Math.max(topOffsetPx, 94);
          }

          if (stopwatchInTopRight && stopwatchBounds) {
            topOffsetPx = Math.max(topOffsetPx, stopwatchBounds.bottom + 8);
          } else if (fallbackStopwatchTopRight) {
            topOffsetPx = Math.max(topOffsetPx, 94);
          }

          if (growthChartInTopRight && growthChartBounds) {
            topOffsetPx = Math.max(topOffsetPx, growthChartBounds.bottom + 8);
          } else if (fallbackGrowthChartTopRight) {
            topOffsetPx = Math.max(topOffsetPx, 220);
          }

          if (fpsHudInTopRight && fpsHudBounds) {
            const vpH =
              surface.viewportEl?.clientHeight ||
              surface.win.innerHeight;
            topOffsetPx = Math.min(
              Math.max(16, vpH - 56),
              Math.max(topOffsetPx, fpsHudBounds.bottom + 8),
            );
          } else if (fallbackFpsHudTopRight) {
            topOffsetPx = Math.max(topOffsetPx, 280);
          }
          if (resMonInTopRight && resourceMonitorBounds) {
            const vpH =
              surface.viewportEl?.clientHeight ||
              surface.win.innerHeight;
            topOffsetPx = Math.min(
              Math.max(16, vpH - 56),
              Math.max(topOffsetPx, resourceMonitorBounds.bottom + 8),
            );
          }

          if (
            hasSubtitlesOnVideo &&
            !missingFileError &&
            captionBounds?.isOpen
          ) {
            const vpH =
              surface.viewportEl?.clientHeight ||
              surface.win.innerHeight;
            const overlapsRightHoriz = captionBounds.right < 260;
            const overlapsRightVert =
              captionBounds.top < topOffsetPx + 46 &&
              captionBounds.bottom > topOffsetPx - 4;
            if (overlapsRightHoriz && overlapsRightVert) {
              topOffsetPx = Math.min(
                Math.max(16, vpH - 56),
                Math.max(topOffsetPx, captionBounds.bottom + 8),
              );
            }
          }

          const topOffset = `${topOffsetPx}px`;

          // While undocked, these buttons control the undocked window from either side.
          const viewportOn = isUndocked ? popupFullViewport : isFullViewport;
          const fullWindowOn = isUndocked ? popupMaximized : isFullWindow;
          const fullscreenOn = isUndocked ? popupFullscreen : isFullscreen || isFullWindow;
          const toggleFullViewportButton = () =>
            isUndocked
              ? setPopupFullViewport((prev) => !prev)
              : setIsFullViewport((prev) => !prev);
          const toggleFullWindowButton = async () => {
            if (!isUndocked) {
              setIsFullWindow((prev) => !prev);
              return;
            }
            const next = undockedPopup ? await togglePanelWindowMaximized(undockedPopup) : null;
            if (next !== null) setPopupMaximized(next);
          };

          return (
            <div
              data-font-group="player_overlays"
              ref={rightRowRefs[surface.id]}
              data-player-buttons="right"
              className="absolute right-4 flex items-center gap-2 z-30 transition-all duration-300 font-group-hover-highlight"
              style={{
                top: topOffset,
                opacity: isPlayerLocked || shouldAutoHideControls ? 0 : 1,
                pointerEvents:
                  isPlayerLocked || shouldAutoHideControls ? "none" : "auto",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Lock Controls Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowLockSetupModal(true);
                }}
                className="bg-black/75 hover:bg-black/90 text-white hover:text-amber-400 p-2 rounded border border-zinc-800 transition-colors flex items-center justify-center cursor-pointer"
                title="Lock Player Controls (Double-Click or 'U' to Unlock)"
              >
                <Lock className="w-4 h-4" />
              </button>
              <div className="w-px h-6 bg-white/25 shrink-0" aria-hidden="true" />
              {/* Full Viewport Button */}
              <button
                onClick={toggleFullViewportButton}
                className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
                  viewportOn
                    ? "bg-cyan-500/30 border-cyan-400 text-cyan-300 shadow-[0_0_10px_rgba(6,182,212,0.3)]"
                    : "bg-black/75 hover:bg-black/90 text-white border-zinc-800"
                }`}
                title={viewportOn ? "Exit Full Viewport (Esc)" : "Full Viewport (Overlay Translucent Controls on Video)"}
              >
                <Layers className="w-4 h-4" />
              </button>
              {/* Full Window Button */}
              <button
                onClick={() => void toggleFullWindowButton()}
                className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
                  fullWindowOn
                    ? "bg-amber-500/30 border-amber-400 text-amber-300"
                    : "bg-black/75 hover:bg-black/90 text-white border-zinc-800"
                }`}
                title={fullWindowOn ? isUndocked ? "Exit Full Window" : "Exit Full Window (Esc)" : isUndocked ? "Full Window (Maximize the undocked player)" : "Full Window (Maximize to Browser Window)"}
              >
                {fullWindowOn ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
              {/* Full Screen Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFullscreen();
                }}
                className={`p-2 rounded border transition-colors cursor-pointer ${
                  fullscreenOn
                    ? "bg-blue-600/85 border-blue-400 text-white shadow-[0_0_10px_rgba(59,130,246,0.4)]"
                    : "bg-black/75 hover:bg-black/90 text-white border-zinc-800"
                }`}
                title={
                  fullscreenOn
                    ? "Exit Fullscreen (Esc / Alt+Enter / Double-Click Video)"
                    : "Enter Fullscreen (Alt+Enter / Double-Click Video)"
                }
              >
                {fullscreenOn ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
              <div className="w-px h-6 bg-white/25 shrink-0" aria-hidden="true" />
              <button
                type="button"
                data-advanced-zoom-trigger="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsAdvancedZoomOpen((prev) => !prev);
                }}
                className={`p-2 rounded border transition-colors flex items-center gap-1 cursor-pointer ${
                  isAdvancedZoomOpen || hasAnyZoomModification
                    ? "bg-emerald-600/35 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                    : "bg-black/60 hover:bg-black/80 text-white border-zinc-800"
                }`}
                title="Advanced Zoom, Aspect Ratio & Edge Crop Controls"
              >
                <ZoomIn className="w-4 h-4" />
                {hasAnyZoomModification && (
                  <span className="text-[10px] font-mono hidden sm:inline">
                    {advancedZoom.aspectLocked && !hasAnyCrop
                      ? `${advancedZoom.zoomX.toFixed(2)}x`
                      : `${advancedZoom.zoomX.toFixed(2)}×${advancedZoom.zoomY.toFixed(2)}`}
                  </span>
                )}
              </button>
              <button
                onClick={() => {
                  if (activeVideo && onUpdateVideo) {
                    const nextRot = (((activeVideo.rotation || 0) + 90) % 360);
                    onUpdateVideo({ ...activeVideo, rotation: nextRot });
                  } else {
                    setRotation((r) => (r + 90) % 360);
                  }
                }}
                className="bg-black/75 hover:bg-black/90 text-white p-2 rounded border border-zinc-800 transition-colors flex items-center gap-1 cursor-pointer"
                title="Rotate Video/Photo (90°)"
              >
                <RotateCw className="w-4 h-4" />
                {activeVideo?.rotation ? <span className="text-[10px] font-mono">{activeVideo.rotation}°</span> : null}
              </button>
              <button
                type="button"
                data-picture-mode-trigger="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsPicturePopoverOpen((prev) => !prev);
                }}
                className={`p-2 rounded border transition-colors flex items-center gap-1 cursor-pointer ${
                  isPicturePopoverOpen || isAdvancedStudioOpen || isPictureAdjustmentActive || splitScreen.enabled
                    ? "bg-blue-600/35 border-blue-400 text-blue-200 shadow-[0_0_12px_rgba(59,130,246,0.35)]"
                    : "bg-black/60 hover:bg-black/80 text-white border-zinc-800"
                }`}
                title={`Picture Mode & Display Adjustments (${activePicturePreset.name}${isOriginalBypass ? ", Original Bypass" : ""}${splitScreen.enabled ? ", Split View" : ""})`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                {isPictureAdjustmentActive && (
                  <span className="text-[10px] font-mono hidden sm:inline">
                    {activePicturePreset.name}
                  </span>
                )}
              </button>
              {/* Cast (Windows DLNA/Roku/Chromecast/Kodi/Miracast OR Browser Remote Playback) Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleGoogleCast();
                }}
                className={`relative p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
                  activeWinCastDevice || (castStatus === "connected" && castServiceType === "Chromecast")
                    ? "bg-blue-600/85 border-blue-400 text-white shadow-[0_0_12px_rgba(59,130,246,0.5)]"
                    : castStatus === "connecting" && castServiceType === "Chromecast"
                      ? "bg-blue-500/30 border-blue-400 text-blue-200"
                      : "bg-black/75 hover:bg-black/90 text-white hover:text-blue-300 border-zinc-800"
                }`}
                title={
                  activeWinCastDevice
                    ? `Casting to ${activeWinCastDevice.name} (Click to control)`
                    : castStatus === "connected" && castServiceType === "Chromecast"
                      ? `Casting to ${currentCastDevice || "Cast Display"} (Click to manage)`
                      : isTauriDesktop()
                        ? "Cast & TV Output (DLNA, Roku, Chromecast, Kodi, Miracast, Multi-Monitor)"
                        : castDeviceAvailable
                          ? "Cast to TV (Devices available)"
                          : "Cast to TV / Chromecast"
                }
              >
                <Cast
                  className={`w-4 h-4 ${
                    castStatus === "connecting" && castServiceType === "Chromecast"
                      ? "animate-pulse"
                      : ""
                  }`}
                />
                {(Boolean(activeWinCastDevice) || (castDeviceAvailable === true && castStatus === "idle")) && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
              {/* AirPlay Button: ONLY shown when browser natively supports WebKit AirPlay (Safari on macOS / iOS) */}
              {!isTauriDesktop() && supportsNativeAirPlay && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleAppleAirPlay();
                  }}
                  className={`relative p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
                    castStatus === "connected" && castServiceType === "AirPlay"
                      ? "bg-orange-500/85 border-orange-300 text-white shadow-[0_0_12px_rgba(249,115,22,0.5)]"
                      : castStatus === "connecting" && castServiceType === "AirPlay"
                        ? "bg-orange-500/30 border-orange-400 text-orange-200"
                        : "bg-black/75 hover:bg-black/90 text-white hover:text-orange-300 border-zinc-800"
                  }`}
                  title={
                    castStatus === "connected" && castServiceType === "AirPlay"
                      ? `AirPlaying to ${currentCastDevice || "AirPlay Display"}`
                      : airplayAvailable
                        ? "AirPlay to Apple TV / Mac (Devices available)"
                        : "AirPlay to Apple TV / Mac"
                  }
                >
                  <Airplay
                    className={`w-4 h-4 ${
                      castStatus === "connecting" && castServiceType === "AirPlay"
                        ? "animate-pulse"
                        : ""
                    }`}
                  />
                  {airplayAvailable && castStatus === "idle" && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  )}
                </button>
              )}
              {onToggleUndock && (
                <>
                  <div className="w-px h-6 bg-white/25 shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    data-undock-player="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleUndock();
                    }}
                    className={`p-2 rounded border transition-colors flex items-center justify-center cursor-pointer ${
                      isUndocked
                        ? "bg-sky-600/85 border-sky-400 text-white shadow-[0_0_10px_rgba(14,165,233,0.4)]"
                        : "bg-black/75 hover:bg-black/90 text-white hover:text-sky-300 border-zinc-800"
                    }`}
                    title={
                      isUndocked
                        ? "Redock Player (Bring it back into the main window)"
                        : "Undock Player (Open it in its own window, for example on another monitor)"
                    }
                  >
                    <ExternalLink className={`w-4 h-4 ${isUndocked ? "rotate-180" : ""}`} />
                  </button>
                </>
              )}
            </div>
          );
        })()}

        {/* Picture Mode Quick Popover (anchored cleanly inside videoViewportRef below top-right cluster) */}
        <PictureModePopover
          isOpen={whenHere(isPicturePopoverOpen && !isPlayerLocked)}
          onClose={() => setIsPicturePopoverOpen(false)}
          presets={picturePresets}
          activePreset={activePicturePreset}
          onSelectPreset={handleSelectPicturePreset}
          onUpdateSettings={handleUpdateShaderSettings}
          splitScreen={splitScreen}
          onUpdateSplitScreen={handleUpdateSplitScreen}
          onSaveAsCustom={handleSaveAsCustom}
          onAddCustomMode={handleAddCustomMode}
          onOpenAdvanced={() => setIsAdvancedStudioOpen(true)}
          onResetActive={handleResetActivePreset}
          isOriginalBypass={isOriginalBypass}
          onSetOriginalBypass={setIsOriginalBypass}
          webglAvailable={webglAvailable && !webglSurfaceBypassed}
        />

        <AdvancedZoomModal
          isOpen={whenHere(isAdvancedZoomOpen && !isPlayerLocked)}
          onClose={() => setIsAdvancedZoomOpen(false)}
          geometry={advancedZoom}
          onChangeGeometry={setAdvancedZoom}
          viewportSize={viewportSize}
          mediaNaturalSize={(() => {
            if (!activeVideo) return { w: 1920, h: 1080 };
            const isActivePhoto = isPhoto(activeVideo.file as unknown as File);
            const el = isActivePhoto
              ? photoImgRef.current
              : activeVideoIndex === 1
                ? videoRef1.current
                : videoRef2.current;
            if (el instanceof HTMLVideoElement && el.videoWidth > 0 && el.videoHeight > 0) {
              return { w: el.videoWidth, h: el.videoHeight };
            }
            if (el instanceof HTMLImageElement && el.naturalWidth > 0 && el.naturalHeight > 0) {
              return { w: el.naturalWidth, h: el.naturalHeight };
            }
            return {
              w: activeVideo.width || 1920,
              h: activeVideo.height || 1080,
            };
          })()}
          rotation={activeVideo?.rotation || 0}
        />

        {/* Minimal Mode (Full Viewport Overlay): Translucent Play/Pause & Compact Buttons at bottom-left + Gapless Footage Scrub */}
        {scrubBarMode === "minimal" && isExpandedMode && (
          <div
            data-player-lower-controls
            className={`absolute bottom-0 left-0 right-0 ${
              (isClockOverlayOpen && isClockMenuOpen) ||
        (isLocationTextOpen && isLocationMenuOpen) ||
              (isAgeClockOverlayOpen && isAgeClockMenuOpen) ||
              (isStopwatchOverlayOpen && isStopwatchMenuOpen) ||
              (isGrowthChartOverlayOpen && isGrowthChartMenuOpen) ||
              isPicturePopoverOpen ||
              isAdvancedZoomOpen
                ? "z-[50]"
                : "z-[170]"
            } p-3 flex items-end gap-3 select-none bg-gradient-to-t from-black/85 via-black/35 to-transparent transition-opacity duration-300 ${
              isPlayerLocked || shouldAutoHideControls
                ? perfSettings.fullScreenKeepAwake && isAnyFullscreen && isPlaying && activeVideo && !isPhoto(activeVideo.file as unknown as File)
                  ? "opacity-[0.004] pointer-events-none [&_*]:!pointer-events-none"
                  : "opacity-0 pointer-events-none"
                : "opacity-100 pointer-events-auto"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Bottom-left translucent controls */}
            <div className="flex flex-col items-center gap-1.5 shrink-0 pointer-events-auto">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePlayPauseToggle();
                }}
                className="p-3.5 rounded-full bg-black/75 hover:bg-black/90 border border-white/20 text-white shadow-2xl transition-all hover:scale-105 active:scale-95 flex items-center justify-center cursor-pointer"
                title="Play / Pause (Space)"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setScrubBarMode("compact");
                }}
                className="px-2.5 py-1 rounded bg-black/75 hover:bg-black/90 border border-white/20 text-zinc-300 hover:text-white text-[10px] font-bold uppercase tracking-wider transition-all shadow-lg hover:scale-105 active:scale-95 cursor-pointer"
                title="Switch to Compact View"
              >
                Compact
              </button>
            </div>

            {/* Active Minimal Scrub Strip (Gapless / Current Video / Timeline View) */}
            {renderMinimalScrubStrip("overlay")}

            {/* Loop Clip + Scrub Bar Source Switcher + Pin / Unpin button for Minimal overlay */}
            <div className="flex items-center gap-1.5 shrink-0 mb-1 pointer-events-auto">
              {activeVideo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleRepeatActiveVideo();
                  }}
                  className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer shrink-0 shadow-lg ${
                    isRepeatingActiveVideo
                      ? "bg-amber-500/35 border-amber-400 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.45)]"
                      : "bg-black/60 hover:bg-black/80 border-white/20 text-zinc-300 hover:text-white"
                  }`}
                  title={isRepeatingActiveVideo ? "Cancel Current Clip Loop" : "Loop Current Video/Photo"}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>{isRepeatingActiveVideo ? "Cancel Loop" : "Loop Clip"}</span>
                </button>
              )}
              {renderScrubSourceToggle("overlay")}
              {!isMobileView && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsScrubBarPinned((prev) => !prev);
                  }}
                  className={`p-2 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center shadow-lg ${
                    isScrubBarPinned
                      ? "bg-blue-600/35 border-blue-400 text-blue-200 shadow-[0_0_10px_rgba(59,130,246,0.4)]"
                      : "bg-black/60 hover:bg-black/80 border-white/20 text-zinc-300 hover:text-white"
                  }`}
                  title={isScrubBarPinned ? "Unpin controls (Auto-hide after inactivity)" : "Pin controls (Keep always visible)"}
                  aria-label={isScrubBarPinned ? "Unpin controls" : "Pin controls"}
                >
                  {isScrubBarPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Minimal Mode (Standard Windowed Docked Bar): Own solid bottom bar so video never plays behind it */}
      {scrubBarMode === "minimal" && !isExpandedMode && (
        <div
          className="shrink-0 bg-zinc-900 border-t border-zinc-800 px-4 py-2.5 flex items-center gap-3 select-none relative"
          style={{
            display: isPlayerLocked || shouldAutoHideControls ? "none" : "flex",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePlayPauseToggle();
              }}
              className="p-2.5 rounded-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-white shadow-md transition-all hover:scale-105 active:scale-95 flex items-center justify-center cursor-pointer"
              title="Play / Pause (Space)"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setScrubBarMode("compact");
              }}
              className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer"
              title="Switch to Compact View"
            >
              Compact
            </button>
          </div>

          {renderMinimalScrubStrip("docked")}

          <div className="flex items-center gap-1.5 shrink-0">
            {activeVideo && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleRepeatActiveVideo();
                }}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer shrink-0 shadow-sm ${
                  isRepeatingActiveVideo
                    ? "bg-amber-500/30 border-amber-400/70 text-amber-200 shadow-[0_0_8px_rgba(245,158,11,0.35)]"
                    : "bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700/80 text-zinc-400 hover:text-white"
                }`}
                title={isRepeatingActiveVideo ? "Cancel Current Clip Loop" : "Loop Current Video/Photo"}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>{isRepeatingActiveVideo ? "Cancel Loop" : "Loop Clip"}</span>
              </button>
            )}
            {renderScrubSourceToggle("panel")}
            {!isMobileView && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsScrubBarPinned((prev) => !prev);
                }}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer shrink-0 flex items-center justify-center shadow-sm ${
                  isScrubBarPinned
                    ? "bg-blue-600/30 border-blue-400/70 text-blue-300 shadow-[0_0_8px_rgba(59,130,246,0.35)]"
                    : "bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700/80 text-zinc-400 hover:text-white"
                }`}
                title={isScrubBarPinned ? "Unpin controls (Auto-hide after inactivity)" : "Pin controls (Keep always visible)"}
                aria-label={isScrubBarPinned ? "Unpin controls" : "Pin controls"}
              >
                {isScrubBarPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Playback Controls & Timelines */}
      {holdPanel(() => (
      <div
        ref={isPopup ? setPopupLowerPanelEl : lowerPanelRef}
        data-player-lower-controls
        className={`flex gap-4 select-none ${isMobileView ? "flex-col p-2" : "flex-row"} ${
          isExpandedMode
            ? `absolute bottom-0 left-0 right-0 ${
                (isClockOverlayOpen && isClockMenuOpen) ||
        (isLocationTextOpen && isLocationMenuOpen) ||
                (isAgeClockOverlayOpen && isAgeClockMenuOpen) ||
                (isStopwatchOverlayOpen && isStopwatchMenuOpen) ||
                (isGrowthChartOverlayOpen && isGrowthChartMenuOpen) ||
                isPicturePopoverOpen ||
                isAdvancedZoomOpen
                  ? "z-[50]"
                  : "z-[170]"
              } p-3 pb-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent ${
                isPlayerLocked || shouldAutoHideControls
                  ? perfSettings.fullScreenKeepAwake && isAnyFullscreen && isPlaying && activeVideo && !isPhoto(activeVideo.file as unknown as File)
                    ? "opacity-[0.004] pointer-events-none [&_*]:!pointer-events-none"
                    : "pointer-events-auto"
                  : "pointer-events-auto"
              } ${
                scrubBarMode === "basic" ? "items-end" : "items-center"
              }`
            : scrubBarMode === "compact"
            ? "shrink-0 bg-zinc-900 border-t border-zinc-800 py-2.5 px-4 relative transition-opacity duration-300"
            : "shrink-0 bg-zinc-900 border-t border-zinc-800 py-2.5 px-4 relative"
        } font-group-timeline font-group-hover-highlight`}
        style={{
          display:
            scrubBarMode === "minimal"
              ? "none"
              : (isPlayerLocked || shouldAutoHideControls) &&
                  !(
                    isExpandedMode &&
                    perfSettings.fullScreenKeepAwake &&
                    isAnyFullscreen &&
                    isPlaying &&
                    activeVideo &&
                    !isPhoto(activeVideo.file as unknown as File)
                  )
                ? "none"
                : "flex",
        }}
      >
        {/* Top-Right Scrub Bar Switcher + Pin / Unpin Scrub Bar & HUD Controls Button */}
        {!isMobileView && (
          <div className="absolute top-2 right-3 z-40 flex items-center gap-1.5">
            {(scrubBarMode === "basic" || scrubBarMode === "compact") && renderScrubSourceToggle("panel")}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsScrubBarPinned((prev) => !prev);
              }}
              className={`p-1.5 rounded-lg border transition-all cursor-pointer flex items-center justify-center shadow-sm ${
                isScrubBarPinned
                  ? "bg-blue-600/30 border-blue-400/70 text-blue-300 shadow-[0_0_8px_rgba(59,130,246,0.35)]"
                  : isExpandedMode
                  ? "bg-black/60 hover:bg-black/80 border-white/15 text-zinc-300 hover:text-white"
                  : "bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700/80 text-zinc-400 hover:text-white"
              }`}
              title={
                isScrubBarPinned
                  ? "Unpin controls (Auto-hide after inactivity)"
                  : "Pin controls (Keep always visible)"
              }
              aria-label={isScrubBarPinned ? "Unpin controls" : "Pin controls"}
            >
              {isScrubBarPinned ? (
                <Pin className="w-3.5 h-3.5" />
              ) : (
                <PinOff className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        )}
        {/* Wheel Action Overlays */}
        <div className="absolute bottom-full mb-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none z-[100]">
          {wheelScrubOverlay.visible && wheelScrubOverlay.accumulatedMs !== 0 && (
            <div className="bg-black/80 px-4 py-2 rounded-full flex items-center gap-2 border border-white/10 shadow-xl animate-in fade-in zoom-in-95 duration-150">
              {wheelScrubOverlay.accumulatedMs < 0 && <FastForward className="w-4 h-4 text-white fill-current transform rotate-180" />}
              <span className="text-white font-mono font-bold text-sm">
                {(() => {
                  const ms = Math.abs(wheelScrubOverlay.accumulatedMs);
                  const s = Math.floor(ms / 1000);
                  const m = Math.floor(s / 60);
                  const h = Math.floor(m / 60);
                  let formatted = "";
                  if (h > 0) formatted = `${h}h ${m % 60}m ${s % 60}s`;
                  else if (m > 0) formatted = `${m}m ${s % 60}s`;
                  else formatted = `${(ms / 1000).toFixed(1)}s`;
                  
                  return wheelScrubOverlay.accumulatedMs > 0 ? `${formatted} ->` : `<- ${formatted}`;
                })()}
              </span>
              {wheelScrubOverlay.accumulatedMs > 0 && <FastForward className="w-4 h-4 text-white fill-current" />}
            </div>
          )}

          {wheelZoomOverlay.visible && (
            <div className="bg-black/80 px-4 py-2 rounded-full flex items-center gap-2 border border-white/10 shadow-xl animate-in fade-in zoom-in-95 duration-150">
              <span className="text-white font-mono font-bold text-sm">
                {wheelZoomOverlay.dir > 0 ? "+" : "-"} Zoom: {wheelZoomOverlay.zoomLevel.toFixed(1)}x
              </span>
            </div>
          )}
        </div>

        {/* Resize Handle - Drag to change height (thumbnailScale) */}
        {!isExpandedMode && (
          <div
            className="absolute top-0 left-0 right-0 h-1.5 -mt-[1px] hover:bg-blue-500/30 cursor-ns-resize z-50 transition-colors"
            title="Drag up/down to adjust timeline height (thumbnail size)"
            onMouseDown={(e) => {
              e.preventDefault();
              setIsDraggingLowerPanel(true);
              lowerPanelDragRef.current = {
                startY: e.clientY,
                startScale: thumbnailScale,
                startCurrentScale: currentFootageScale,
                startFootageScale: footageScrubScale,
                startAlbumScale: albumScrubScale,
              };
            }}
          />
        )}

        {/* Hover Thumbnail Overlay */}
        {isHere && hoverState && !scrubState && (
          <div
            data-font-group="scrub_thumbnail_preview"
            className="fixed z-50 pointer-events-none bg-black border border-zinc-700 rounded-lg shadow-2xl overflow-hidden transform font-group-hover-highlight"
            style={{
              left: hoverState.clientX,
              top: hoverState.clientY,
              transform: `translate(-50%, calc(-100% - ${hoverThumbnailOffset}px))`,
            }}
          >
            <div
              className="relative bg-zinc-900"
              style={{
                width: 160 * hoverThumbnailScale,
                height: 96 * hoverThumbnailScale,
              }}
            >
              {!isPopup && (
                <div ref={attachHoverPreview} data-hover-preview="true" className="absolute inset-0 z-10 bg-black">
                  <canvas className="w-full h-full object-cover" />
                </div>
              )}
                  {hoverState.video &&
                    (() => {
                      const v = hoverState.video;
                      const f = getBlockFilmstrip(v);
                      const t = getBlockThumbnail(v);
                      const offsetPct = Math.max(
                        0,
                        Math.min(
                          100,
                          ((hoverState.time - v.startTime) /
                            (v.duration * 1000)) *
                            100,
                        ),
                      );
                      if (f) {
                        return (
                          <div className="absolute inset-0 w-full h-full z-0 pointer-events-none overflow-hidden">
                            <AspectLockedFilmstrip
                              src={f}
                              slicePositionFrac={offsetPct / 100}
                            />
                          </div>
                        );
                      } else if (t) {
                        return (
                          <div
                            className="absolute inset-0 w-full h-full z-0 pointer-events-none"
                            style={{
                              backgroundImage: `url(${t})`,
                              backgroundSize: "cover",
                              backgroundPosition: "center",
                            }}
                          />
                        );
                      }
                      return null;
                    })()}
              <div
                className="absolute bottom-0 left-0 right-0 p-1 bg-gradient-to-t from-black/80 to-transparent text-center text-white font-mono z-20 pointer-events-none"
                style={{ fontSize: `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${10 * hoverThumbnailScale}px * var(--stitch-font-scale, 1)))` }}
              >
                {formatTimelineTime(hoverState.time)}
              </div>
            </div>
          </div>
        )}

        {/* Left Side Panel */}
        <div className={`flex gap-2.5 shrink-0 ${isMobileView ? "flex-row w-full justify-between items-center border-b pb-2" : "flex-col w-auto min-w-[390px] pr-5 border-r"} border-zinc-800 ${
          isExpandedMode && scrubBarMode === "basic" ? "justify-end pb-0.5" : ""
        }`}>
          <div data-font-group="player_transport" className={`flex items-center justify-between gap-2.5 font-group-hover-highlight ${isMobileView ? "flex-1" : ""}`}>
            <div className={`flex gap-2 ${isMobileView ? "flex-row flex-1 justify-center items-center" : "flex-col flex-1 min-w-0"}`}>
              <div className="flex items-center justify-center gap-1.5">
                <button
                  onClick={() => handleSkip(-1)}
                  className="p-1.5 bg-zinc-900 border border-zinc-800 text-white rounded-full hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Rewind / Skip Back (Shift + Left Arrow): >5s to start, ≤5s to previous clip (-10s from end)"
                >
                  <Rewind className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => stepFrame(-1)}
                  className="p-1.5 bg-zinc-900 border border-zinc-800 text-white rounded-full hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Step 1 Frame Back (Key: , or Left Arrow)"
                >
                  <StepBack className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handlePlayPauseToggle}
                  className={`p-3 rounded-full transition-all transform flex items-center justify-center shrink-0 bg-white text-black shadow-[0_0_12px_rgba(255,255,255,0.25)] hover:bg-zinc-200 hover:scale-105 active:scale-95 cursor-pointer`}
                  title="Play / Pause (Space)"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  onClick={() => stepFrame(1)}
                  className="p-1.5 bg-zinc-900 border border-zinc-800 text-white rounded-full hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Step 1 Frame Forward (Key: . or Right Arrow)"
                >
                  <StepForward className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleSkip(1)}
                  className="p-1.5 bg-zinc-900 border border-zinc-800 text-white rounded-full hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Fast Forward / Skip Forward (Shift + Right Arrow)"
                >
                  <FastForward className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 w-full justify-center relative">
                <div
                  className="flex items-center gap-1.5 px-2 py-1 bg-zinc-950/80 rounded-lg border border-zinc-800/60 shadow-[inset_0_1px_2px_rgba(255,255,255,0.05),0_4px_10px_rgba(0,0,0,0.3)] flex-1 justify-center"
                  title="Volume"
                  onWheel={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setVolume((v) => {
                      const next = e.deltaY > 0 ? v - 0.05 : v + 0.05;
                      return Math.max(0, Math.min(1, next));
                    });
                  }}
                >
                  <button
                    onClick={() => {
                      if (onVolumeChange) {
                        togglePlayerAudioMute();
                      } else {
                        setVolume(volume === 0 ? 1 : 0);
                      }
                    }}
                    title={volume === 0 ? "Unmute" : "Mute"}
                    className="cursor-pointer"
                  >
                    {volume === 0 ? (
                      <VolumeX className="w-3.5 h-3.5 text-zinc-400 hover:text-white transition-colors" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-zinc-400 hover:text-white transition-colors" />
                    )}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    className="w-full max-w-[100px] accent-white bg-zinc-800 rounded appearance-none h-1.5 outline-none cursor-pointer select-none caret-transparent"
                  />
                </div>

                {/* KinetiField™ EQ / Spatial Audio Enable Button immediately beside Volume */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    kinetiFieldEngine.resumeIfNeeded();
                    // Only the sound: the waveform window stays open or closed, as the user left it
                    updateAudioDspSettings((prev) => ({ ...prev, eqEnabled: !prev.eqEnabled }));
                  }}
                  className={`relative flex items-center gap-1 px-2 h-[26px] rounded-lg border text-[10px] font-mono font-semibold transition-colors shrink-0 cursor-pointer ${
                    audioDspSettings.eqEnabled
                      ? "bg-cyan-950/70 border-cyan-500/75 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.22)]"
                      : "bg-zinc-950/80 border-zinc-800/60 text-zinc-400 hover:text-white hover:border-zinc-700"
                  }`}
                  title={
                    audioDspSettings.eqEnabled
                      ? "KinetiField EQ / 3D / 8D is ON, click to turn OFF (or use Waveform settings)"
                      : "Turn on KinetiField EQ and 3D/8D Audio (the waveform window stays as it is)"
                  }
                >
                  <AudioWaveform className="w-3.5 h-3.5" />
                  <span>EQ</span>
                  {audioDspSettings.eqEnabled && (
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_5px_#22d3ee]" />
                  )}
                </button>

                {/* Closed Captions (CC) Quick-Select Button immediately beside EQ & Volume */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onMouseEnter={() => {
                      isCaptionBtnHoveredRef.current = true;
                      void setCaptionPriorityBoost(true);
                      void scanLocalSubtitlesForActiveVideo(false, true);
                    }}
                    onMouseLeave={() => {
                      isCaptionBtnHoveredRef.current = false;
                      if (!isSubtitlePopoverOpen && !isMediaTracksLoading && loadingSubtitleStreamIdx === null) {
                        void setCaptionPriorityBoost(false);
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void setCaptionPriorityBoost(true);
                      void scanLocalSubtitlesForActiveVideo(false, true);
                      setIsSubtitlePopoverOpen((open) => !open);
                    }}
                    className={`relative flex items-center justify-center w-8 h-[26px] rounded-lg border transition-colors cursor-pointer ${
                      subtitleSettings.enabled && activeSubtitleTrack
                        ? "bg-cyan-950/60 border-cyan-500/70 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                        : "bg-zinc-950/80 border-zinc-800/60 text-zinc-400 hover:text-white hover:border-zinc-700"
                    }`}
                    title="Audio & Subtitles (CC), hover to prioritize caption loading"
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    {subtitleSettings.enabled && activeSubtitleTrack && (
                      <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />
                    )}
                    {(subtitleTracks.length > 0 || audioTracks.length > 1) && (
                      <span className="absolute -bottom-1 -right-1 px-1 rounded bg-zinc-900 border border-zinc-700 text-[8px] font-mono leading-tight text-zinc-200 tabular-nums">
                        {Math.max(subtitleTracks.length, embeddedSubtitleMetas.filter((m) => !m.isBitmap).length) || audioTracks.length}
                      </span>
                    )}
                  </button>

                  {extractedAudioUrl && !isPopup && (
                    <audio
                      ref={companionAudioRef}
                      src={extractedAudioUrl}
                      crossOrigin={
                        /^(blob|data):/i.test(extractedAudioUrl) ? undefined : "anonymous"
                      }
                      preload="auto"
                      className="hidden"
                    />
                  )}

                  <SubtitlePopover
                    isOpen={whenHere(isSubtitlePopoverOpen)}
                    onClose={() => setIsSubtitlePopoverOpen(false)}
                    tracks={subtitleTracks}
                    embeddedSubtitleMetas={embeddedSubtitleMetas}
                    loadingSubtitleStreamIdx={loadingSubtitleStreamIdx}
                    activeTrackId={activeSubtitleTrackId}
                    enabled={subtitleSettings.enabled}
                    displayMode={subtitleSettings.displayMode}
                    subtitleDelayMs={subtitleSettings.subtitleDelayMs}
                    audioDelayMs={subtitleSettings.audioDelayMs}
                    durationSpeedBias={subtitleSettings.subtitleDurationScaleBias}
                    audioTracks={audioTracks}
                    activeAudioTrackId={activeAudioTrackId}
                    isAudioExtracting={isAudioExtracting}
                    audioStatusMessage={audioStatusMessage}
                    volume={volume}
                    isMediaTracksLoading={isMediaTracksLoading}
                    hasPositionOverride={Boolean(activeSubtitleOverride)}
                    isWhisperRunning={isWhisperRunning}
                    whisperMessage={whisperMessage}
                    onSelectTrack={(trackId) => {
                      if (!trackId) {
                        updateSubtitleSettings((prev) => ({ ...prev, enabled: false }));
                        setActiveSubtitleTrackId(null);
                      } else {
                        setActiveSubtitleTrackId(trackId);
                        updateSubtitleSettings((prev) => ({ ...prev, enabled: true }));
                      }
                    }}
                    onLoadEmbeddedSubtitle={(meta) => {
                      void handleLoadEmbeddedSubtitle(meta);
                    }}
                    onToggleEnabled={() => {
                      updateSubtitleSettings((prev) => {
                        const nextEnabled = !prev.enabled;
                        if (nextEnabled && !activeSubtitleTrackId && subtitleTracks.length > 0) {
                          setActiveSubtitleTrackId(subtitleTracks[0].id);
                        }
                        return { ...prev, enabled: nextEnabled };
                      });
                    }}
                    onSelectAudioTrack={(track) => {
                      void handleSelectAudioTrack(track);
                    }}
                    onVolumeChange={(nextVol) => setVolume(nextVol)}
                    onChangeSubtitleDelayMs={(ms) => {
                      updateSubtitleSettings((prev) => ({ ...prev, subtitleDelayMs: ms }));
                    }}
                    onChangeAudioDelayMs={(ms) => {
                      updateSubtitleSettings((prev) => ({ ...prev, audioDelayMs: ms }));
                    }}
                    onChangeDurationSpeedBias={(bias) => {
                      updateSubtitleSettings((prev) => ({ ...prev, subtitleDurationScaleBias: bias }));
                    }}
                    onChangeDisplayMode={(mode: SubtitleDisplayMode) => {
                      updateSubtitleSettings((prev) => ({ ...prev, displayMode: mode }));
                      if (mode === "detached") {
                        setIsDetachedCaptionsOpen(true);
                      } else {
                        setIsDetachedCaptionsOpen(false);
                      }
                    }}
                    chatScrollDirection={subtitleSettings.chatScrollDirection}
                    onChangeChatScrollDirection={(dir) => {
                      updateSubtitleSettings((prev) => ({ ...prev, chatScrollDirection: dir }));
                    }}
                    historyLines={subtitleSettings.activeStyle.chatHistoryLines}
                    futureLines={subtitleSettings.activeStyle.chatFutureLines}
                    keepUntilNext={!subtitleSettings.activeStyle.chatAutoHide}
                    onChangeLines={(partial) => {
                      updateSubtitleSettings((prev) => ({
                        ...prev,
                        activeStyle: { ...prev.activeStyle, ...partial },
                      }));
                    }}
                    onImportLocalFiles={(files) => {
                      void handleImportSubtitleFiles(files);
                    }}
                    onRescanLocalSidecars={() => {
                      void scanLocalSubtitlesForActiveVideo(true, true);
                    }}
                    onRunOfflineWhisper={() => {
                      void handleRunOfflineWhisper();
                    }}
                    onOpenStyleEditor={() => {
                      setIsSubtitlePopoverOpen(false);
                      subtitleStyleWindow.open();
                    }}
                    onResetDefaultStyle={() => {
                      updateSubtitleSettings((prev) => ({
                        ...prev,
                        activeStyle: { ...DEFAULT_SUBTITLE_STYLE },
                        activePresetId: "cinema-clean",
                        positionOverrides: {},
                      }));
                    }}
                    onResetPosition={() => {
                      updateSubtitleSettings((prev) => {
                        const nextOverrides = { ...prev.positionOverrides };
                        delete nextOverrides[GLOBAL_POSITION_OVERRIDE_KEY];
                        delete nextOverrides[subtitleOverrideKey];
                        return { ...prev, positionOverrides: nextOverrides };
                      });
                    }}
                    onSelectLanguage={(lang) => {
                      const match = subtitleTracks.find((t) => t.language === lang);
                      if (match) {
                        setActiveSubtitleTrackId(match.id);
                        updateSubtitleSettings((prev) => ({
                          ...prev,
                          enabled: true,
                          preferredLanguage: lang,
                        }));
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Scrub Mode Toggle Buttons: Detailed, Basic, Compact, Minimal (Auto-sizing vertical layout) */}
            {!isMobileView && (
              <div className="w-auto min-w-fit shrink-0 flex flex-col rounded-xl overflow-hidden border border-zinc-700/80 bg-gradient-to-b from-zinc-850 via-zinc-900 to-zinc-950 shadow-[0_3px_10px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.12)] divide-y divide-zinc-800/80 select-none">
                {/* Detailed Button */}
                <button
                  onClick={() => setScrubBarMode("detailed")}
                  className={`relative w-full px-2.5 py-0.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer min-h-[18px] gap-2 whitespace-nowrap ${
                    scrubBarMode === "detailed" || (scrubBarMode as string) === "advanced"
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_0_8px_rgba(59,130,246,0.4)]"
                      : "text-zinc-300 hover:text-white hover:bg-zinc-800/80 active:bg-zinc-800"
                  }`}
                  title="Detailed View: All 3 Scrub Bars (Current Video/Photo, Footage, Album View)"
                >
                  <div className="flex flex-col gap-[1.5px] shrink-0 opacity-90">
                    <div className={`w-2.5 h-[2px] rounded-[0.5px] ${scrubBarMode === "detailed" || (scrubBarMode as string) === "advanced" ? "bg-white shadow-[0_0_2px_#fff]" : "bg-zinc-400"}`} />
                    <div className={`w-2.5 h-[2px] rounded-[0.5px] ${scrubBarMode === "detailed" || (scrubBarMode as string) === "advanced" ? "bg-white shadow-[0_0_2px_#fff]" : "bg-zinc-400"}`} />
                    <div className={`w-2.5 h-[2px] rounded-[0.5px] ${scrubBarMode === "detailed" || (scrubBarMode as string) === "advanced" ? "bg-white shadow-[0_0_2px_#fff]" : "bg-zinc-400"}`} />
                  </div>
                  <span className="font-mono whitespace-nowrap select-none">Detailed</span>
                  <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${scrubBarMode === "detailed" || (scrubBarMode as string) === "advanced" ? "bg-cyan-300 shadow-[0_0_4px_#67e8f9]" : "bg-transparent"}`} />
                </button>

                {/* Basic Button */}
                <button
                  onClick={() => setScrubBarMode("basic")}
                  className={`relative w-full px-2.5 py-0.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer min-h-[18px] gap-2 whitespace-nowrap ${
                    scrubBarMode === "basic"
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_0_8px_rgba(59,130,246,0.4)]"
                      : "text-zinc-300 hover:text-white hover:bg-zinc-800/80 active:bg-zinc-800"
                  }`}
                  title="Basic View: 2 Scrub Bars (Footage Scrub & Album Timeline)"
                >
                  <div className="flex flex-col gap-[1.5px] shrink-0 opacity-90">
                    <div className={`w-2.5 h-[2px] rounded-[0.5px] ${scrubBarMode === "basic" ? "bg-white shadow-[0_0_2px_#fff]" : "bg-zinc-400"}`} />
                    <div className={`w-2.5 h-[2px] rounded-[0.5px] ${scrubBarMode === "basic" ? "bg-white shadow-[0_0_2px_#fff]" : "bg-zinc-400"}`} />
                    <div className="w-2.5 h-[2px] opacity-0" />
                  </div>
                  <span className="font-mono whitespace-nowrap select-none">Basic</span>
                  <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${scrubBarMode === "basic" ? "bg-cyan-300 shadow-[0_0_4px_#67e8f9]" : "bg-transparent"}`} />
                </button>

                {/* Compact Button */}
                <button
                  onClick={() => setScrubBarMode("compact")}
                  className={`relative w-full px-2.5 py-0.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer min-h-[18px] gap-2 whitespace-nowrap ${
                    scrubBarMode === "compact"
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_0_8px_rgba(59,130,246,0.4)]"
                      : "text-zinc-300 hover:text-white hover:bg-zinc-800/80 active:bg-zinc-800"
                  }`}
                  title="Compact View: 1 Scrub Bar (Footage Scrub Only at 50% Height)"
                >
                  <div className="flex flex-col gap-[1.5px] shrink-0 opacity-90">
                    <div className="w-2.5 h-[2px] opacity-0" />
                    <div className={`w-2.5 h-[2px] rounded-[0.5px] ${scrubBarMode === "compact" ? "bg-white shadow-[0_0_2px_#fff]" : "bg-zinc-400"}`} />
                    <div className="w-2.5 h-[2px] opacity-0" />
                  </div>
                  <span className="font-mono whitespace-nowrap select-none">Compact</span>
                  <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${scrubBarMode === "compact" ? "bg-cyan-300 shadow-[0_0_4px_#67e8f9]" : "bg-transparent"}`} />
                </button>

                {/* Minimal Button */}
                <button
                  onClick={() => setScrubBarMode("minimal")}
                  className={`relative w-full px-2.5 py-0.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer min-h-[18px] gap-2 whitespace-nowrap ${
                    scrubBarMode === "minimal"
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_0_8px_rgba(59,130,246,0.4)]"
                      : "text-zinc-300 hover:text-white hover:bg-zinc-800/80 active:bg-zinc-800"
                  }`}
                  title="Minimal View: Clean Video Player with No Scrub Bars"
                >
                  <div className="flex items-center justify-center shrink-0 w-2.5 opacity-90">
                    <div className={`w-2.5 h-2 rounded-[1px] border ${scrubBarMode === "minimal" ? "border-white bg-white/20 shadow-[0_0_2px_#fff]" : "border-zinc-400 bg-transparent"}`} />
                  </div>
                  <span className="font-mono whitespace-nowrap select-none">Minimal</span>
                  <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${scrubBarMode === "minimal" ? "bg-cyan-300 shadow-[0_0_4px_#67e8f9]" : "bg-transparent"}`} />
                </button>
              </div>
            )}
          </div>

          <div data-font-group="player_play_loop" className="flex flex-col gap-1.5 mt-auto transition-all w-full font-group-hover-highlight">
            {isMobileView && (
              <div className="flex items-center justify-between gap-2 bg-zinc-950/80 px-3 py-2 rounded-xl border border-zinc-800/60 shadow-lg mb-2">
                {/* 3D Play Loop Toggle Controller (Mobile) */}
                <div
                  onClick={handleTogglePlayLoop}
                  className="flex items-center gap-2 cursor-pointer select-none group"
                  title={
                    forceContinuousPlay
                      ? "Play Loop is ACTIVE (Continual looping playback enabled)"
                      : "Click to enable Play Loop (Keeps looping and playing)"
                  }
                >
                  <button
                    type="button"
                    id="toggle-play-loop-btn-mobile"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTogglePlayLoop();
                    }}
                    className="relative inline-flex h-[22px] w-[42px] shrink-0 items-center rounded-full transition-all duration-200 ease-in-out focus:outline-none cursor-pointer"
                    style={{
                      background: forceContinuousPlay
                        ? "linear-gradient(to bottom, #22c55e, #16a34a, #15803d)"
                        : "linear-gradient(to bottom, #4b5563, #374151, #1f2937)",
                      borderColor: forceContinuousPlay ? "#4ade80" : "#4b5563",
                      borderWidth: "1px",
                      borderStyle: "solid",
                      boxShadow: forceContinuousPlay
                        ? "inset 0 2px 4px rgba(0,0,0,0.35), inset 0 1px 1px rgba(0,0,0,0.25), 0 0 12px rgba(34,197,94,0.7), 0 0 24px rgba(34,197,94,0.35)"
                        : "inset 0 2px 4px rgba(0,0,0,0.6), inset 0 1px 2px rgba(0,0,0,0.4)",
                    }}
                  >
                    <span
                      className={`pointer-events-none absolute left-[2px] top-[1px] inline-block h-[18px] w-[18px] rounded-full bg-gradient-to-b from-white via-slate-100 to-zinc-300 transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                        forceContinuousPlay ? "translate-x-[20px]" : "translate-x-0"
                      }`}
                      style={{
                        boxShadow:
                          "0 2px 5px rgba(0,0,0,0.45), 0 1px 2px rgba(0,0,0,0.3), inset 0 1px 1px #ffffff, inset 0 -1px 1.5px rgba(0,0,0,0.18)",
                      }}
                    />
                  </button>
                  <span
                    className={`text-xs tracking-wide select-none transition-all duration-200 ${
                      forceContinuousPlay
                        ? "text-emerald-400 font-extrabold drop-shadow-[0_0_8px_rgba(52,211,153,0.95)] drop-shadow-[0_0_16px_rgba(16,185,129,0.5)]"
                        : "text-zinc-400 font-bold group-hover:text-zinc-200"
                    }`}
                  >
                    Play Loop
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {activeVideo && (
                    <button
                      type="button"
                      onClick={() => handleToggleRepeatActiveVideo()}
                      className={`px-2 py-1 rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer shadow-sm whitespace-nowrap border ${
                        isRepeatingActiveVideo
                          ? "bg-amber-500 text-black border-amber-300"
                          : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
                      }`}
                      title={isRepeatingActiveVideo ? "Cancel Loop Clip" : "Loop Current Video/Photo"}
                    >
                      <Repeat className="w-3 h-3" />
                      <span>{isRepeatingActiveVideo ? "Cancel" : "Loop Clip"}</span>
                    </button>
                  )}
                  <button
                    onClick={() => openFlagWindow(null)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-bold text-xs flex items-center gap-1 cursor-pointer shadow-sm whitespace-nowrap"
                    title="Add Flag"
                  >
                    <span>Add Flag</span>
                    <Flag className="w-3 h-3 fill-current" />
                  </button>
                </div>
              </div>
            )}
            {!isMobileView && scrubBarMode !== "compact" && (
              <>
                <div className="pt-0.5 pb-0.5">
                  {/* Single Row 3D Toggle Controllers Container */}
                  <div className="flex flex-row items-center justify-between gap-2 bg-zinc-950/80 px-2 py-1.5 rounded-xl border border-zinc-800/60 shadow-[inset_0_1px_2px_rgba(255,255,255,0.05),0_4px_10px_rgba(0,0,0,0.3)]">
                    {/* 3D Play Loop Toggle Controller (Desktop) */}
                    <div
                      onClick={handleTogglePlayLoop}
                      className="flex items-center gap-1.5 shrink-0 cursor-pointer select-none group"
                      title={
                        forceContinuousPlay
                          ? "Play Loop is ACTIVE (Continual looping playback enabled)"
                          : "Click to enable Play Loop (Keeps looping and playing)"
                      }
                    >
                      <button
                        type="button"
                        id="toggle-play-loop-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTogglePlayLoop();
                        }}
                        className="relative inline-flex h-[22px] w-[42px] shrink-0 items-center rounded-full transition-all duration-200 ease-in-out focus:outline-none cursor-pointer"
                        style={{
                          background: forceContinuousPlay
                            ? "linear-gradient(to bottom, #22c55e, #16a34a, #15803d)"
                            : "linear-gradient(to bottom, #4b5563, #374151, #1f2937)",
                          borderColor: forceContinuousPlay ? "#4ade80" : "#4b5563",
                          borderWidth: "1px",
                          borderStyle: "solid",
                          boxShadow: forceContinuousPlay
                            ? "inset 0 2px 4px rgba(0,0,0,0.35), inset 0 1px 1px rgba(0,0,0,0.25), 0 0 12px rgba(34,197,94,0.7), 0 0 24px rgba(34,197,94,0.35)"
                            : "inset 0 2px 4px rgba(0,0,0,0.6), inset 0 1px 2px rgba(0,0,0,0.4)",
                        }}
                      >
                        {/* 3D Tactile Disc Knob */}
                        <span
                          className={`pointer-events-none absolute left-[2px] top-[1px] inline-block h-[18px] w-[18px] rounded-full bg-gradient-to-b from-white via-slate-100 to-zinc-300 transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                            forceContinuousPlay ? "translate-x-[20px]" : "translate-x-0"
                          }`}
                          style={{
                            boxShadow:
                              "0 2px 5px rgba(0,0,0,0.45), 0 1px 2px rgba(0,0,0,0.3), inset 0 1px 1px #ffffff, inset 0 -1px 1.5px rgba(0,0,0,0.18)",
                          }}
                        />
                      </button>

                      {/* Text to the right that says 'Play Loop' */}
                      <span
                        className={`text-[9.5px] tracking-wide select-none transition-all duration-200 ${
                          forceContinuousPlay
                            ? "text-emerald-400 font-extrabold drop-shadow-[0_0_8px_rgba(52,211,153,0.95)] drop-shadow-[0_0_16px_rgba(16,185,129,0.5)]"
                            : "text-zinc-400 font-bold group-hover:text-zinc-200"
                        }`}
                      >
                        Play Loop
                      </span>
                    </div>

                    {/* Loop Current Clip Toggle Button */}
                    {activeVideo && (
                      <>
                        <div className="h-4 w-[1px] bg-zinc-800/80 shrink-0" />
                        <button
                          id="toggle-repeat-active-btn"
                          type="button"
                          onClick={() => handleToggleRepeatActiveVideo()}
                          className={`relative px-2 py-0.5 h-4 rounded font-bold text-[9px] tracking-wide transition-all duration-150 flex items-center gap-1 border select-none cursor-pointer whitespace-nowrap ${
                            isRepeatingActiveVideo
                              ? "bg-amber-500 text-black border-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.5)]"
                              : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
                          }`}
                          title={
                            isRepeatingActiveVideo
                              ? "Currently looping active clip, click to cancel loop"
                              : "Loop only the current active video or photo"
                          }
                        >
                          <Repeat className="w-2.5 h-2.5" />
                          <span>{isRepeatingActiveVideo ? "Cancel Loop" : "Loop Clip"}</span>
                        </button>
                      </>
                    )}

                    {/* Divider line vertically */}
                    <div className="h-4 w-[1px] bg-zinc-800/80 shrink-0" />

                    {/* 3D "Add Flag" Button */}
                    <div className="flex items-center shrink-0">
                      <button
                        id="create-flag-btn"
                        onClick={() => openFlagWindow(null)}
                        className="relative px-2 py-0.5 h-4 rounded font-bold text-[9px] tracking-wide transition-all duration-150 flex items-center gap-1 border select-none cursor-pointer whitespace-nowrap bg-gradient-to-t from-emerald-700 to-emerald-500 text-white border-emerald-600 shadow-[0_1px_0_0_#065f46,0_1.5px_3px_-1px_rgba(16,185,129,0.35)] border-b-[1.5px] hover:brightness-110 active:translate-y-0.5 active:border-b-0 active:shadow-[inset_0_0.5px_1.5px_rgba(0,0,0,0.8)] pb-[0.5px]"
                        title="Add Flag (Point or Range)"
                      >
                        <span>Add Flag</span>
                        <Flag className="w-2.5 h-2.5 fill-current" />
                      </button>
                    </div>

                    {/* Divider line vertically */}
                    {activeVideo && onToggleExclude && (
                      <div className="h-4 w-[1px] bg-zinc-800/80 shrink-0" />
                    )}

                    {/* 3D "Exclude Current" Red "X" Toggle Button */}
                    {activeVideo && onToggleExclude && (
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className="text-[9px] font-bold text-zinc-300 tracking-wide select-none cursor-pointer hover:text-red-400 transition-colors"
                          onClick={() => onToggleExclude(activeVideo)}
                          title="Exclude active video from loop playback"
                        >
                          Exclude
                        </span>
                        <button
                          id="toggle-exclude-active-btn"
                          onClick={() => onToggleExclude(activeVideo)}
                          className={`relative w-4 h-4 rounded font-bold text-[9px] uppercase tracking-wider transition-all duration-150 flex items-center justify-center border select-none cursor-pointer
                              ${
                                activeVideo.excluded
                                  ? "bg-red-950 text-red-500 border-red-900 translate-y-0.5 shadow-[inset_0_0.5px_1.5px_rgba(0,0,0,0.8)] border-b-0 mb-[0.5px]"
                                  : "bg-gradient-to-t from-red-700 to-red-500 text-white border-red-600 shadow-[0_1px_0_0_#991b1b,0_1.5px_3px_-1px_rgba(239,68,68,0.35)] border-b-[1.5px] hover:brightness-110 active:translate-y-0.5 active:border-b-0 active:shadow-[inset_0_0.5px_1.5px_rgba(0,0,0,0.8)] pb-[0.5px] active:pb-[1px]"
                              }`}
                          title={
                            activeVideo.excluded
                              ? "Current video is excluded. Click to include back."
                              : "Exclude Active Video from playback loop"
                          }
                        >
                          <X className="w-2.5 h-2.5 stroke-[3px]" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 mt-auto w-full">
              {/* Combined Wheel/Slider Box */}
              <div className="bg-zinc-950/90 border border-zinc-850 rounded-xl p-2 flex items-center gap-2.5">
                {/* Left Side: Animated Wheel Icon */}
                <div className="flex flex-col items-center justify-center shrink-0 border-r border-zinc-800/80 pr-2 pl-1 select-none w-10">
                  <div
                    className={`p-1 rounded-md bg-zinc-900 border border-zinc-800 ${isWheelScrolling ? "shadow-[0_0_8px_rgba(59,130,246,0.25)]" : ""} transition-all duration-150`}
                  >
                    <Mouse
                      className={`w-3.5 h-3.5 ${
                        isWheelScrolling
                          ? wheelActionOverride === "zoom"
                            ? "text-emerald-400 animate-bounce"
                            : "text-blue-400 animate-bounce"
                          : "text-zinc-500"
                      } transition-colors duration-150`}
                    />
                  </div>
                  <span className="text-[7px] font-mono text-zinc-500 uppercase mt-1 font-bold tracking-wider text-center block">
                    Wheel
                  </span>
                </div>

                {/* Right Side: Two Sliders Rows */}
                <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                  {/* Scrub Slider Row */}
                  <div className="flex items-center gap-2 h-6">
                    {/* Circular selector button for Scrub */}
                    <button
                      type="button"
                      onClick={() => setWheelActionOverride("scrub")}
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
                        wheelActionOverride === "scrub"
                          ? "bg-blue-600 border-blue-400 shadow-[0_0_6px_rgba(59,130,246,0.6)] translate-y-px scale-95 shadow-inner"
                          : "bg-zinc-900 border-zinc-800 hover:border-zinc-600"
                      }`}
                      title="Select mouse wheel for Scrub control"
                    >
                      <span
                        className={`w-1 h-1 rounded-full ${
                          wheelActionOverride === "scrub"
                            ? "bg-white scale-110"
                            : "bg-zinc-700"
                        }`}
                      />
                    </button>

                    {/* Scrub Slider Inner wrapper */}
                    <div
                      ref={isPopup ? undefined : speedSliderWrapperRef}
                      className="flex-1 flex items-center gap-1.5 select-none min-w-0"
                      title="Wheel frame skip scale"
                      onPointerDown={() => setWheelActionOverride("scrub")}
                    >
                      <span
                        className={`text-[9px] font-semibold shrink-0 select-none ${wheelActionOverride === "scrub" ? "text-blue-400" : "text-zinc-500"}`}
                      >
                        Scrub
                      </span>
                      <input
                        type="range"
                        min="1"
                        max="890"
                        step="1"
                        value={getSliderValueFromMs(scrubSpeedMs)}
                        onChange={(e) => {
                          setWheelActionOverride("scrub");
                          handleSliderChange(parseInt(e.target.value));
                        }}
                        className={`flex-1 min-w-0 h-1 bg-zinc-800 outline-none rounded appearance-none cursor-pointer select-none caret-transparent ${wheelActionOverride === "scrub" ? "accent-blue-500" : "accent-zinc-500"}`}
                      />
                      <input
                        type="text"
                        value={speedInputText}
                        onFocus={() => {
                          isEditingSpeedInputRef.current = true;
                        }}
                        onChange={(e) => {
                          setWheelActionOverride("scrub");
                          const val = e.target.value;
                          setSpeedInputText(val);
                          const parsed = parseCustomSpeed(val);
                          if (parsed !== null) {
                            setScrubSpeedMs(parsed.ms);
                            setScrubSpeedMode(parsed.mode);
                            if (parsed.frames) {
                              setScrubFrameCount(parsed.frames);
                            }
                          }
                        }}
                        onBlur={() => {
                          isEditingSpeedInputRef.current = false;
                          setSpeedInputText(formatSpeedMs(scrubSpeedMs));
                        }}
                        className={`w-10 h-4 px-0.5 bg-zinc-900 border ${wheelActionOverride === "scrub" ? "border-blue-500/50 text-blue-100" : "border-zinc-800 text-zinc-300"} rounded text-[8px] font-mono text-center focus:outline-none shrink-0`}
                      />
                    </div>
                  </div>

                  {/* Zoom Slider Row */}
                  <div className="flex items-center gap-2 h-6">
                    {/* Circular selector button for Zoom */}
                    <button
                      type="button"
                      onClick={() => setWheelActionOverride("zoom")}
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
                        wheelActionOverride === "zoom"
                          ? "bg-emerald-600 border-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.6)] translate-y-px scale-95 shadow-inner"
                          : "bg-zinc-900 border-zinc-800 hover:border-zinc-600"
                      }`}
                      title="Select mouse wheel for Zoom control"
                    >
                      <span
                        className={`w-1 h-1 rounded-full ${
                          wheelActionOverride === "zoom"
                            ? "bg-white scale-110"
                            : "bg-zinc-700"
                        }`}
                      />
                    </button>

                    {/* Zoom Slider Inner wrapper */}
                    <div
                      className="flex-1 flex items-center gap-1.5 select-none min-w-0"
                      title="Click ZOOM to open Advanced Zoom, Aspect Ratio & Crop Menu"
                      onPointerDown={(e) => {
                        if (!(e.target as HTMLElement).closest("[data-advanced-zoom-trigger]")) {
                          setWheelActionOverride("zoom");
                        }
                      }}
                      onWheel={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        registerPlayerActivity();
                        setWheelActionOverride("zoom");
                        handleZoomChange(
                          (prev) => prev + Math.sign(e.deltaY) * 0.45,
                        );
                      }}
                    >
                      <button
                        type="button"
                        data-advanced-zoom-trigger="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsAdvancedZoomOpen((prev) => !prev);
                        }}
                        className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wide shrink-0 select-none flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                          isAdvancedZoomOpen || hasAnyZoomModification
                            ? "bg-emerald-500/20 border-emerald-400/70 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.35)] hover:bg-emerald-500/30"
                            : wheelActionOverride === "zoom"
                              ? "bg-zinc-900 border-emerald-500/50 text-emerald-400 hover:bg-emerald-950/60 hover:border-emerald-400 underline decoration-emerald-400/60 underline-offset-2"
                              : "bg-zinc-900/90 border-zinc-700/80 text-zinc-200 hover:text-emerald-300 hover:border-emerald-500/60 hover:bg-zinc-800 underline decoration-zinc-500/70 underline-offset-2"
                        }`}
                        title="Open Advanced Zoom (Unlock Aspect Ratio, H/V Zoom, H/V Position, Edge Crop & Monitor Aspect Presets)"
                      >
                        <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
                        <span>Zoom</span>
                      </button>
                      <input
                        type="range"
                        min="1"
                        max="10"
                        step="0.05"
                        value={Math.max(1, Math.min(10, videoZoom))}
                        onChange={(e) => {
                          setWheelActionOverride("zoom");
                          handleZoomChange(parseFloat(e.target.value));
                        }}
                        className={`flex-1 min-w-0 h-1 bg-zinc-800 outline-none rounded appearance-none cursor-pointer select-none caret-transparent ${wheelActionOverride === "zoom" ? "accent-emerald-500" : "accent-zinc-500"}`}
                      />
                      <button
                        type="button"
                        data-advanced-zoom-trigger="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsAdvancedZoomOpen((prev) => !prev);
                        }}
                        className={`text-[8px] font-mono shrink-0 min-w-[44px] text-right cursor-pointer hover:underline ${
                          hasAnyZoomModification || wheelActionOverride === "zoom"
                            ? "text-emerald-300 font-semibold"
                            : "text-zinc-400"
                        }`}
                        title="Click to edit exact zoom, position & crop values"
                      >
                        {advancedZoom.aspectLocked
                          ? `${advancedZoom.zoomX.toFixed(2)}x`
                          : `${advancedZoom.zoomX.toFixed(2)}×${advancedZoom.zoomY.toFixed(2)}`}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded border border-zinc-800 flex-1 mt-0.5">
                <div className="grid grid-cols-7 gap-0.5 flex-1 p-0.5">
                  {[0.1, 0.5, 1, 2, 4, 8, 16].map((rate) => (
                    <button
                      key={rate}
                      onClick={() => setPlaybackRate(rate)}
                      className={`py-1 rounded font-mono text-[9px] transition-colors ${
                        playbackRate === rate
                          ? "bg-zinc-800 text-white"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                      title={`Set playback speed to ${rate}x`}
                    >
                      {rate}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
          )}
          </div>
        </div>

        {/* Right Timelines Panel */}
        <div className={`flex flex-col gap-1 flex-1 relative min-w-0 ${
          isExpandedMode && scrubBarMode === "basic" ? "justify-end pb-0.5" : "justify-center"
        }`}>
          {isMobileView && (scrubBarMode === "basic" || scrubBarMode === "compact") && (
            <div className="flex justify-end mb-0.5">
              {renderScrubSourceToggle("panel")}
            </div>
          )}
          {!coreTimelineConstruction && (
            <div className="flex flex-col items-center justify-center h-48 bg-zinc-950/85 border border-red-950/80 text-red-400 p-6 rounded-2xl font-mono text-center shadow-inner select-none relative overflow-hidden">
              <div className="absolute inset-0 bg-[radial-gradient(#991b1b_1px,transparent_1px)] [background-size:16px_16px] opacity-10" />
              <AlertTriangle className="w-8 h-8 text-red-500 mb-3 animate-pulse" />
              <span className="text-sm font-bold tracking-wider uppercase text-red-300">
                Continuous Timeline Disabled
              </span>
              <span className="text-xs text-zinc-500 mt-2 max-w-sm leading-relaxed">
                Core timeline construction is currently deactivated in the
                Engine Options Settings page. Toggle this option back on to view
                filmstrip scrubs, segment tracks, and global time spans.
              </span>
            </div>
          )}

          {/* Active Video / Photo Media Scrub (Detailed, Basic, or Compact when toggled to Current Video) */}
          {coreTimelineConstruction &&
            activeVideo &&
            (scrubBarMode === "detailed" ||
              scrubBarMode === "advanced" ||
              ((scrubBarMode === "basic" || scrubBarMode === "compact") &&
                compactScrubSource === "current")) && (
              <div
                className="transition-opacity duration-300"
                style={{
                  opacity: isPlayerLocked || shouldAutoHideControls ? 0 : 1,
                  pointerEvents: isPlayerLocked || shouldAutoHideControls ? "none" : "auto",
                }}
              >
                <div
                  className={`relative flex flex-wrap justify-between items-center mb-0.5 mt-0.5 gap-x-4 gap-y-2 ${
                    (scrubBarMode === "basic" || scrubBarMode === "compact") && !isMobileView
                      ? "pr-[270px]"
                      : "pr-10"
                  }`}
                >
                  <div data-font-group="scrub_video_header" className="flex items-center gap-1.5 text-xs min-w-0 mr-auto shrink max-w-full overflow-hidden font-group-hover-highlight">
                    <span className="text-xs font-semibold text-zinc-100 capitalize shrink-0 z-10 flex items-center gap-1">
                      {isFlagActive ? (
                        <span className="text-amber-400 font-bold flex items-center gap-1">
                          <Flag className="w-3.5 h-3.5 fill-amber-400" />
                          <span>Flag Clip Scrub ({activeFlagDurationSec.toFixed(1)}s)</span>
                        </span>
                      ) : isPhoto(activeVideo.file as any) ? (
                        <>
                          <ImageIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          <span>Current Photo Scrub</span>
                        </>
                      ) : activeVideo.isYouTube ? (
                        <span className="inline-flex items-center gap-1.5 text-red-300 font-bold">
                          <Youtube className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          <span>YouTube Stream</span>
                        </span>
                      ) : (
                        <span>Current Video Scrub</span>
                      )}
                    </span>
                    <span className="text-zinc-500 font-mono text-[10px] shrink-0 font-normal">
                      Playing:
                    </span>
                    <span
                      className="text-white font-semibold font-mono text-xs select-all shrink-0 max-w-[320px] sm:max-w-[460px] md:max-w-[620px] lg:max-w-none truncate"
                      title={`File: ${activeVideo.name}`}
                    >
                      {activeVideo.name}
                    </span>
                    {activeVideo.isYouTube && activeVideo.youtubeVideoId && (
                      <div className="relative flex items-center gap-1.5 shrink-0 ml-1" onClick={(e) => e.stopPropagation()}>
                        {ytChapters.length > 0 && (
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => setYtChapterMenuOpen((o) => !o)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-200 cursor-pointer"
                              title="Jump to YouTube chapter"
                            >
                              <span>Chapters ({ytChapters.length})</span>
                              <ChevronDown className="w-3 h-3" />
                            </button>
                            {ytChapterMenuOpen && (
                              <div className="absolute left-0 bottom-full mb-1.5 w-64 max-h-64 overflow-y-auto bg-zinc-950 border border-zinc-700 rounded-lg shadow-2xl p-1 z-[120]">
                                {ytChapters.map((ch, idx) => (
                                  <button
                                    key={`${ch.startSec}_${idx}`}
                                    type="button"
                                    onClick={() => {
                                      setYtChapterMenuOpen(false);
                                      const activeEl = activeVideoIndexRef.current === 1 ? videoRef1.current : videoRef2.current;
                                      if (activeEl && activeEl.readyState >= 1) {
                                        activeEl.currentTime = ch.startSec;
                                      }
                                      const nextTs = activeVideo.startTime + ch.startSec * 1000;
                                      currentTimestampRef.current = nextTs;
                                      setCurrentTimestamp(nextTs);
                                      setGlobalFocusTime(nextTs);
                                    }}
                                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left text-[11px] hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                                  >
                                    <span className="truncate">{ch.title}</span>
                                    <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                                      {formatDuration(ch.startSec)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        {(() => {
                          const vidId = activeVideo.youtubeVideoId;
                          if (!vidId) return null;
                          const overridePath = Object.prototype.hasOwnProperty.call(
                            ytCachedPathOverrideById,
                            vidId,
                          )
                            ? ytCachedPathOverrideById[vidId]
                            : undefined;
                          const effectiveCachedPath =
                            overridePath !== undefined
                              ? overridePath
                              : activeVideo.youtubeCachedPath || null;
                          const resLabel = formatYouTubeResolutionLabel(
                            ytCachedResById[vidId] || activeVideo.youtubeCachedResolution || "",
                          );
                          const liveProg = ytCacheProgressById[vidId];
                          const dlPct = Math.max(
                            0,
                            Math.min(100, Math.round(liveProg?.percent || 0)),
                          );
                          if (effectiveCachedPath && !ytIsCachingLocal) {
                            return (
                              <span className="inline-flex items-center gap-1">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-[10px] font-mono text-emerald-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>
                                    {resLabel ? `Cached MP4: ${resLabel}` : "Cached MP4"}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void deleteCachedYouTubeVideo(vidId).then((deleted) => {
                                      setYtCachedPathOverrideById((prev) => ({
                                        ...prev,
                                        [vidId]: null,
                                      }));
                                      setYtCachedResById((prev) => {
                                        const next = { ...prev };
                                        delete next[vidId];
                                        return next;
                                      });
                                      activeVideo.youtubeCachedPath = undefined;
                                      activeVideo.youtubeCachedResolution = undefined;
                                      if (deleted) {
                                        showAppToast("Deleted cached YouTube MP4 file.", "success");
                                      }
                                    });
                                  }}
                                  className="p-0.5 rounded bg-zinc-900 hover:bg-red-950/70 border border-zinc-800 hover:border-red-700/60 text-zinc-400 hover:text-red-300 cursor-pointer"
                                  title="Delete cached MP4 file"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </span>
                            );
                          }
                          return (
                            <button
                              type="button"
                              disabled={ytIsCachingLocal}
                              onClick={() => {
                                const targetRes = getYouTubeSettings().defaultCacheResolution;
                                const targetLbl = formatYouTubeResolutionLabel(targetRes);
                                setYtIsCachingLocal(true);
                                setYtCacheProgressById((prev) => ({
                                  ...prev,
                                  [vidId]: {
                                    videoId: vidId,
                                    phase: "starting",
                                    percent: 0,
                                    resolutionLabel: targetLbl,
                                  },
                                }));
                                showAppToast(
                                  `Downloading YouTube MP4 (${targetLbl}) to local cache…`,
                                  "info",
                                );
                                void cacheYouTubeVideoLocally(vidId, targetRes)
                                  .then((res) => {
                                    if (res.cached && res.localPath) {
                                      const savedLbl =
                                        formatYouTubeResolutionLabel(res.resolutionLabel) ||
                                        formatYouTubeResolutionLabel(res.height) ||
                                        targetLbl;
                                      (activeVideo.file as any).__tauriPath = res.localPath;
                                      (activeVideo.file as any).absolutePath = res.localPath;
                                      activeVideo.absolutePath = res.localPath;
                                      activeVideo.youtubeCachedPath = res.localPath;
                                      activeVideo.youtubeCachedResolution = savedLbl || undefined;
                                      setYtCachedPathOverrideById((prev) => ({
                                        ...prev,
                                        [vidId]: res.localPath,
                                      }));
                                      if (savedLbl) {
                                        setYtCachedResById((prev) => ({
                                          ...prev,
                                          [vidId]: savedLbl,
                                        }));
                                      }
                                      showAppToast(
                                        `YouTube video cached locally (${savedLbl || "MP4"}).`,
                                        "success",
                                      );
                                    }
                                  })
                                  .catch((err: any) => {
                                    showAppToast(
                                      err?.message || "Failed to cache video locally.",
                                      "error",
                                    );
                                  })
                                  .finally(() => {
                                    setYtIsCachingLocal(false);
                                    setYtCacheProgressById((prev) => {
                                      const next = { ...prev };
                                      delete next[vidId];
                                      return next;
                                    });
                                  });
                              }}
                              className="relative overflow-hidden inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 hover:text-white cursor-pointer disabled:opacity-90"
                              title={`Download and cache this YouTube video locally (${formatYouTubeResolutionLabel(getYouTubeSettings().defaultCacheResolution)} MP4)`}
                            >
                              {ytIsCachingLocal && (
                                <span
                                  className="absolute inset-y-0 left-0 bg-blue-600/30 transition-all duration-150 pointer-events-none"
                                  style={{ width: `${dlPct}%` }}
                                />
                              )}
                              {ytIsCachingLocal ? (
                                <Loader2 className="relative w-3 h-3 animate-spin text-blue-400" />
                              ) : (
                                <Download className="relative w-3 h-3 text-red-400" />
                              )}
                              <span className="relative whitespace-nowrap">
                                {ytIsCachingLocal
                                  ? liveProg?.phase === "merging"
                                    ? "Merging MP4…"
                                    : liveProg?.phase === "starting"
                                      ? "Starting…"
                                      : `${dlPct}%${liveProg?.speedText ? ` • ${liveProg.speedText}` : ""}${liveProg?.etaText ? ` • ETA ${liveProg.etaText}` : ""}`
                                  : `Cache MP4 (${formatYouTubeResolutionLabel(getYouTubeSettings().defaultCacheResolution)})`}
                              </span>
                            </button>
                          );
                        })()}
                      </div>
                    )}
                    {getParentDirectory(activeVideo) && (
                      <span
                        className="text-zinc-400 font-mono text-[10px] select-all truncate hidden sm:inline max-w-[280px] xl:max-w-[480px]"
                        title={`Folder: ${formatWindowsPath(getParentDirectory(activeVideo))}`}
                      >
                        <span className="text-zinc-600 mx-1">•</span>
                        {formatFolderDisplay(getParentDirectory(activeVideo), 50)}
                      </span>
                    )}
                  </div>
                  <div data-font-group="scrub_video_badge" className="flex-1 flex flex-wrap items-center justify-center gap-2 min-w-[250px] font-group-hover-highlight">
                    <div className="text-[9.5px] font-mono text-zinc-300 flex items-center gap-0.5 whitespace-nowrap bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800 z-10 shadow-lg w-max">
                      <span className="text-zinc-300 font-medium">
                        <strong className="text-white font-bold">
                          {activeCurrentFormatted}
                        </strong>
                        <span className="opacity-50 mx-1">/</span>
                        <span>{activeTotalFormatted}</span>
                      </span>
                    {(() => {
                      const dt = new Date(currentTimestamp);
                      const dateStr = dt.toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      });
                      const hour = dt.getHours();
                      const ampm = hour >= 12 ? "PM" : "AM";
                      const hour12 = hour % 12 || 12;
                      const minuteStr = String(dt.getMinutes()).padStart(
                        2,
                        "0",
                      );
                      const secondStr = String(dt.getSeconds()).padStart(
                        2,
                        "0",
                      );
                      const currentFps = activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFps || 30);
                      const maxFrame = Math.max(1, Math.round(currentFps) - 1);
                      const frameNum = getFrameWithinSecond(currentTimestamp, currentFps);
                      const framePad = maxFrame >= 100 ? 3 : 2;
                      const frameStr = String(frameNum).padStart(framePad, "\u00A0");

                      return (
                        <>
                          <span className="text-zinc-600">,</span>
                          <span className="text-indigo-400 font-semibold ml-1">
                            {dateStr}
                          </span>
                          <span className="text-zinc-600">,</span>
                          <span className="text-emerald-400 font-semibold ml-1">
                            {hour12}:{minuteStr}:{secondStr}
                          </span>
                          <span
                            className="inline-flex items-center justify-center min-w-[38px] px-1 tabular-nums font-mono text-center shrink-0 text-amber-400 font-bold ml-1 select-none py-0.5 rounded bg-amber-400/10 border border-amber-400/20 text-[9.5px]"
                            title={`Current frame offset (at ${Math.round(currentFps * 100) / 100}fps)`}
                          >
                            ({frameStr}f)
                          </span>
                          <span className="text-emerald-400 font-semibold ml-1">
                            {ampm}
                          </span>
                        </>
                      );
                    })()}
                  </div>

                  {(() => {
                    const completedRifeInfo =
                      activeVideo && !isPhoto(activeVideo.file as unknown as File)
                        ? completedRifeByVideoId[activeVideo.id] ||
                          (liquidFlowApplied && liquidFlowApplied.videoId === activeVideo.id
                            ? {
                                targetFps: liquidFlowApplied.targetFps,
                                cachedPath: liquidFlowApplied.cachedPath,
                              }
                            : null)
                        : null;
                    if (!completedRifeInfo || !activeVideo) return null;

                    const isSplitCompareLiquidFlow = Boolean(
                      splitScreen.enabled && splitScreen.compareTarget === "liquidflow",
                    );
                    const isSwapped = Boolean(splitScreen.splitSwapped);
                    const isHorizontal = splitScreen.orientation === "horizontal";
                    const isPlayingRife = Boolean(
                      !isSplitCompareLiquidFlow &&
                        liquidFlowApplied &&
                        liquidFlowApplied.videoId === activeVideo.id &&
                        !rifeOriginalBypassedIds[activeVideo.id],
                    );
                    const isPlayingOriginal =
                      !isSplitCompareLiquidFlow && !isPlayingRife;

                    const activateOriginalFullscreen = () => {
                      if (isSplitCompareLiquidFlow) {
                        handleUpdateSplitScreen({ enabled: false });
                      }
                      setRifeOriginalBypassedIds((prev) => ({
                        ...prev,
                        [activeVideo.id]: true,
                      }));
                    };

                    const activateRifeFullscreen = () => {
                      if (isSplitCompareLiquidFlow) {
                        handleUpdateSplitScreen({ enabled: false });
                      }
                      const gpuIdx = perfSettings.liquidFlowGpuIndex ?? 0;
                      const key = `${activeVideo.id}|${completedRifeInfo.targetFps}|${gpuIdx}`;
                      liquidFlowCancelledKeysRef.current.delete(key);
                      liquidFlowCompletedPathsRef.current.set(
                        key,
                        completedRifeInfo.cachedPath,
                      );
                      setRifeOriginalBypassedIds((prev) => {
                        if (!prev[activeVideo.id]) return prev;
                        const copy = { ...prev };
                        delete copy[activeVideo.id];
                        return copy;
                      });
                      const presetMatch = (["60", "90", "120", "144", "240"] as const).find(
                        (v) => Number(v) === completedRifeInfo.targetFps,
                      );
                      if (effectiveLiquidFlowFps !== completedRifeInfo.targetFps) {
                        savePerformanceSettings({
                          liquidFlowEnabled: true,
                          liquidFlowMethod: "rife",
                          ...(presetMatch
                            ? { targetFrameRatePreset: presetMatch }
                            : {
                                targetFrameRatePreset: "custom",
                                customTargetFps: completedRifeInfo.targetFps,
                              }),
                        });
                      } else if (
                        !perfSettings.liquidFlowEnabled ||
                        perfSettings.liquidFlowMethod !== "rife"
                      ) {
                        savePerformanceSettings({
                          liquidFlowEnabled: true,
                          liquidFlowMethod: "rife",
                        });
                      }
                    };

                    const ensureRifeReadyForSplit = () => {
                      const gpuIdx = perfSettings.liquidFlowGpuIndex ?? 0;
                      const key = `${activeVideo.id}|${completedRifeInfo.targetFps}|${gpuIdx}`;
                      liquidFlowCancelledKeysRef.current.delete(key);
                      liquidFlowCompletedPathsRef.current.set(
                        key,
                        completedRifeInfo.cachedPath,
                      );
                      setRifeOriginalBypassedIds((prev) => {
                        if (!prev[activeVideo.id]) return prev;
                        const copy = { ...prev };
                        delete copy[activeVideo.id];
                        return copy;
                      });
                      if (
                        !perfSettings.liquidFlowEnabled ||
                        perfSettings.liquidFlowMethod !== "rife"
                      ) {
                        savePerformanceSettings({
                          liquidFlowEnabled: true,
                          liquidFlowMethod: "rife",
                        });
                      }
                    };

                    const toggleQuickSplit = (orientation: "vertical" | "horizontal") => {
                      if (
                        isSplitCompareLiquidFlow &&
                        splitScreen.orientation === orientation
                      ) {
                        handleUpdateSplitScreen({ enabled: false });
                      } else {
                        ensureRifeReadyForSplit();
                        handleUpdateSplitScreen({
                          enabled: true,
                          orientation,
                          compareTarget: "liquidflow",
                        });
                      }
                    };

                    const toggleQuickSwap = () => {
                      ensureRifeReadyForSplit();
                      handleUpdateSplitScreen({
                        enabled: true,
                        compareTarget: "liquidflow",
                        splitSwapped: !isSwapped,
                      });
                    };

                    return (
                      <div
                        className="flex items-center gap-1.5 z-10 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={activateOriginalFullscreen}
                          className={`px-2.5 py-0.5 rounded border text-[10px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            isPlayingOriginal
                              ? "bg-zinc-200 text-zinc-950 border-white shadow-sm"
                              : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700 hover:text-white"
                          }`}
                          title="Play original native FPS video"
                        >
                          Original Video
                        </button>
                        <button
                          type="button"
                          onClick={activateRifeFullscreen}
                          className={`px-2.5 py-0.5 rounded border text-[10px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                            isPlayingRife
                              ? "bg-blue-600 text-white border-blue-400 shadow-[0_0_10px_rgba(37,99,235,0.45)]"
                              : "bg-zinc-900 hover:bg-zinc-800 text-blue-300 border-zinc-700 hover:border-blue-500/60 hover:text-white"
                          }`}
                          title={`Play RIFE synthesized ${completedRifeInfo.targetFps}Hz video`}
                        >
                          RIFE - {completedRifeInfo.targetFps}Hz
                        </button>
                        <div className="flex items-center gap-0.5 pl-1 border-l border-zinc-800">
                          <button
                            type="button"
                            onClick={() => toggleQuickSplit("vertical")}
                            className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-semibold transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                              isSplitCompareLiquidFlow && !isHorizontal
                                ? "bg-blue-600/85 text-white border-blue-400"
                                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800 hover:text-white"
                            }`}
                            title="Split screen Left | Right (Original vs RIFE)"
                          >
                            <SplitSquareHorizontal className="w-3 h-3" />
                            <span>L|R</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleQuickSplit("horizontal")}
                            className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-semibold transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                              isSplitCompareLiquidFlow && isHorizontal
                                ? "bg-blue-600/85 text-white border-blue-400"
                                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800 hover:text-white"
                            }`}
                            title="Split screen Top / Bottom (Original vs RIFE)"
                          >
                            <SplitSquareVertical className="w-3 h-3" />
                            <span>T/B</span>
                          </button>
                          <button
                            type="button"
                            onClick={toggleQuickSwap}
                            className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-semibold transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                              isSplitCompareLiquidFlow && isSwapped
                                ? "bg-amber-600/85 text-white border-amber-400"
                                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800 hover:text-white"
                            }`}
                            title="Swap Original and RIFE sides in split view"
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <div className="hidden md:block w-4" /> {/* Spacer for flex layout to balance the title width and keep center timestamp truly centered if possible */}
              </div>

                {/* Manual Grip for Current Footage Scrub Height */}
                <div className="w-full flex items-center justify-center -mb-0.5 z-20 select-none">
                  <div
                    className="group/grip px-4 py-1 cursor-ns-resize flex items-center justify-center"
                    title="Drag up/down to adjust Current Footage Scrub height"
                    onMouseDown={(e) => handleStartGripResize(e, "current")}
                  >
                    <div
                      className={`h-1 rounded-full transition-all duration-150 flex items-center justify-center ${
                        activeGripResize === "current"
                          ? "w-16 bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.8)] ring-2 ring-blue-500/50"
                          : "w-10 bg-zinc-600/80 group-hover/grip:w-14 group-hover/grip:bg-blue-400"
                      }`}
                    >
                      <div className="w-3 h-0.5 bg-zinc-300 rounded-full opacity-60" />
                    </div>
                  </div>
                </div>

                <div
                  className="w-full bg-zinc-800 rounded relative cursor-pointer overflow-visible border border-zinc-700 shadow-inner group touch-none mb-1 mt-0.5"
                  style={{
                    height: `${
                      isMobileView
                        ? scrubBarMode === "compact"
                          ? 20
                          : 40
                        : scrubBarMode === "compact"
                        ? Math.max(14, Math.round(26 * currentFootageScale * 0.5))
                        : Math.max(16, Math.round(26 * currentFootageScale))
                    }px`,
                  }}
                  onPointerDown={(e) => handleScrubPointerDown(e, "active")}
                  onPointerMove={(e) => handleScrubPointerMove(e, "active")}
                  onPointerUp={handleScrubPointerUp}
                  onMouseLeave={handleMouseLeave}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const realVid = resolveVideoFile(activeVideo);
                    if (realVid) {
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        video: realVid,
                      });
                    }
                  }}
                >
                  {renderCurrentVideoTrackBody()}
                  {renderSavedPosition()}

                  {/* SponsorBlock Overlay Segments */}
                  {activeVideo.isYouTube && !isFlagActive && ytSponsorSegments.length > 0 && (
                    <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden rounded">
                      {ytSponsorSegments.map((seg) => {
                        const dur = Math.max(1, activeVideo.duration || 1);
                        const leftPct = Math.max(0, Math.min(100, (seg.startSec / dur) * 100));
                        const widthPct = Math.max(0.4, Math.min(100 - leftPct, ((seg.endSec - seg.startSec) / dur) * 100));
                        const meta = SPONSORBLOCK_CATEGORY_META[seg.category];
                        return (
                          <div
                            key={seg.uuid}
                            className="absolute bottom-0 h-1.5 opacity-90"
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              backgroundColor: meta?.color || "#22c55e",
                            }}
                            title={`${meta?.label || seg.category} (${formatDuration(seg.startSec)} to ${formatDuration(seg.endSec)})`}
                          />
                        );
                      })}
                    </div>
                  )}

                  {/* YouTube Chapter Markers */}
                  {activeVideo.isYouTube && !isFlagActive && ytChapters.length > 1 && (
                    <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden rounded">
                      {ytChapters.map((ch, idx) => {
                        if (ch.startSec <= 0) return null;
                        const dur = Math.max(1, activeVideo.duration || 1);
                        const leftPct = Math.max(0, Math.min(99.8, (ch.startSec / dur) * 100));
                        return (
                          <div
                            key={`${ch.startSec}_${idx}`}
                            className="absolute top-0 bottom-0 w-0.5 bg-white/75 shadow-[0_0_4px_rgba(0,0,0,0.8)]"
                            style={{ left: `${leftPct}%` }}
                            title={`Chapter: ${ch.title} (${formatDuration(ch.startSec)})`}
                          />
                        );
                      })}
                    </div>
                  )}

                  {renderPlayhead(
                    isFlagActive
                      ? Math.max(0, Math.min(100, (activeFlagElapsedSec / Math.max(0.01, activeFlagDurationSec)) * 100))
                      : Math.max(0, Math.min(100, ((currentTimestamp - activeVideo.startTime) / (Math.max(100, (activeVideo.duration || pictureDuration || 3) * 1000))) * 100)),
                    "#4ADE80",
                    false
                  )}
                  {isRepeatingActiveVideo && (
                    <div
                      className="absolute -bottom-7 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-amber-950/95 border border-amber-500/70 rounded-full px-2.5 py-0.5 z-30 shadow-lg cursor-default"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Repeat className="w-3 h-3 text-amber-400" />
                      <span className="text-[10px] font-bold text-amber-200 font-mono tracking-wider">Looping Clip</span>
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCancelRepeatActiveVideo();
                        }}
                        className="ml-1 text-[9px] font-bold bg-amber-500 hover:bg-amber-400 text-black px-2 py-0.5 rounded-full cursor-pointer transition-colors active:scale-95"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

          {/* Empty Daypart Filter Notice */}
          {coreTimelineConstruction &&
            scrubBarMode !== "minimal" &&
            videos.length === 0 &&
            daypartFilter !== "all" && (
              <div className="mb-1.5 px-3 py-1.5 rounded-lg bg-amber-950/35 border border-amber-500/40 flex items-center justify-between gap-2 text-xs font-mono text-amber-200">
                <span>
                  {getDaypartMeta(daypartFilter).icon} No{" "}
                  <strong>{getDaypartMeta(daypartFilter).label}</strong> (
                  {getDaypartMeta(daypartFilter).rangeText}) media in this date
                  range. Select a date bin on the left or switch back to All.
                </span>
                {onClearDaypartFilter && (
                  <button
                    type="button"
                    onClick={onClearDaypartFilter}
                    className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-black font-bold text-[11px] shrink-0 cursor-pointer transition-colors"
                  >
                    Show All Hours
                  </button>
                )}
              </div>
            )}

          {/* Continuous Footage Track */}
          {coreTimelineConstruction &&
            scrubBarMode !== "minimal" &&
            (scrubBarMode === "detailed" ||
              scrubBarMode === "advanced" ||
              ((scrubBarMode === "basic" || scrubBarMode === "compact") &&
                compactScrubSource === "gapless")) &&
            videos.length > 0 &&
            continuousMap.totalContig > 0 && (
              <div>
                <div
                  className={`relative flex flex-wrap items-center justify-between mb-0.5 mt-0.5 gap-x-4 gap-y-2 ${
                    (scrubBarMode === "basic" || scrubBarMode === "compact") && !isMobileView
                      ? "pr-[270px]"
                      : "pr-10"
                  }`}
                >
                  <div data-font-group="scrub_footage_header" className="flex items-center gap-3 shrink-0 flex-wrap z-10 font-group-hover-highlight">
                    <span className="text-xs font-semibold text-zinc-100 capitalize">
                      Footage Scrub (Gaps Removed)
                    </span>
                    {daypartFilter !== "all" && (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[10px] font-mono font-semibold">
                        <span>{getDaypartMeta(daypartFilter).icon}</span>
                        <span>
                          {getDaypartMeta(daypartFilter).label}:{" "}
                          {getDaypartMeta(daypartFilter).rangeText}
                        </span>
                        {onClearDaypartFilter && (
                          <button
                            type="button"
                            onClick={onClearDaypartFilter}
                            className="ml-0.5 text-amber-200 hover:text-white cursor-pointer font-bold"
                            title="Clear 24h time filter (All)"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    )}
                    <div className="flex items-center gap-2.5 group/zoom bg-zinc-900/70 px-2.5 py-1 rounded-lg border border-zinc-800/80 shadow-sm">
                      <ZoomIn className={`w-3.5 h-3.5 transition-colors shrink-0 ${zoomSlider > 0 ? "text-blue-400" : "text-zinc-500 group-hover/zoom:text-blue-400"}`} title="Zoom In (Magnify down to 15 frames)" />
                      <input 
                        type="range" 
                        min="0" 
                        max="1000" 
                        step="1"
                        value={zoomSlider}
                        onPointerDown={handleZoomPointerDown}
                        onPointerUp={handleZoomPointerUp}
                        onChange={handleTimelineZoomChange}
                        onDoubleClick={() => {
                          setZoomSlider(0);
                          setContinuousZoomState(null);
                          continuousZoomStateRef.current = null;
                        }}
                        className="w-44 sm:w-56 md:w-64 lg:w-72 h-1.5 bg-zinc-800 rounded-lg appearance-none select-none outline-none caret-transparent accent-blue-500 cursor-pointer hover:bg-zinc-700/80 transition-colors"
                        title="Magnify into current footage area down to 15 frames. Double-click to reset."
                      />
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono text-zinc-300 bg-zinc-950/90 border border-zinc-800/80 px-2 py-0.5 rounded shadow-inner whitespace-nowrap select-none">
                          Range: <strong className={zoomSlider > 0 ? "text-amber-400 font-bold" : "text-zinc-200 font-semibold"}>{currentScrubRangeText}</strong>
                        </span>
                        {zoomSlider > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setZoomSlider(0);
                              setContinuousZoomState(null);
                              continuousZoomStateRef.current = null;
                            }}
                            className="text-[9px] font-mono font-medium px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700/80 cursor-pointer transition-colors active:scale-95"
                            title="Reset zoom to fit all footage"
                          >
                            Fit
                          </button>
                        )}
                      </div>

                      {zoomSlider > 0 && (
                        <div className="flex items-center border-l border-zinc-700/70 pl-2 ml-0.5">
                          <div 
                            className="inline-flex items-center p-0.5 rounded-md bg-zinc-950/90 border border-zinc-800 shadow-inner"
                            role="group"
                            aria-label="Zoom Playback Mode"
                          >
                            <button
                              type="button"
                              onClick={() => handleSetZoomPlaybackMode("loop")}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium transition-all cursor-pointer ${
                                zoomPlaybackMode === "loop"
                                  ? "bg-blue-600 text-white shadow-sm font-semibold"
                                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60"
                              }`}
                              title="Loop Playback: Continuously repeat the magnified zoom window"
                            >
                              <Repeat className="w-3 h-3 shrink-0" />
                              <span className="whitespace-nowrap">Loop</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetZoomPlaybackMode("continuous")}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium transition-all cursor-pointer ${
                                zoomPlaybackMode === "continuous"
                                  ? "bg-blue-600 text-white shadow-sm font-semibold"
                                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60"
                              }`}
                              title="Continuous Playback: Keep playing past the zoom window and pan forward"
                            >
                              <ArrowRight className="w-3 h-3 shrink-0" />
                              <span className="whitespace-nowrap">Continuous</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div data-font-group="scrub_footage_badge" className="flex-1 flex justify-center min-w-[250px] font-group-hover-highlight">
                    <div className="text-[9.5px] font-mono text-zinc-300 flex items-center gap-1.5 whitespace-nowrap bg-zinc-900/60 px-2 py-0.5 rounded border border-zinc-800/40 z-10 w-max">
                      <strong className="text-white font-bold">
                        {continuousCurrentFormatted}
                      </strong>
                      <span className="opacity-50 mx-1">/</span>
                      <span className="text-zinc-400 mr-0.5">
                        Combined Video:
                      </span>
                      <span className="text-zinc-100 font-semibold">
                        {continuousTotalFormatted}
                      </span>
                    {activeVideo &&
                      (() => {
                        const dt = new Date(currentTimestamp);
                        const dateStr = dt.toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        });
                        const hour = dt.getHours();
                        const ampm = hour >= 12 ? "PM" : "AM";
                        const hour12 = hour % 12 || 12;
                        const minuteStr = String(dt.getMinutes()).padStart(
                          2,
                          "0",
                        );
                        const secondStr = String(dt.getSeconds()).padStart(
                          2,
                          "0",
                        );
                        const currentFps = activeVideo?.fps && activeVideo.fps > 0 ? activeVideo.fps : (activeFps || 30);
                        const maxFrame = Math.max(1, Math.round(currentFps) - 1);
                        const frameNum = getFrameWithinSecond(currentTimestamp, currentFps);
                        const framePad = maxFrame >= 100 ? 3 : 2;
                        const frameStr = String(frameNum).padStart(framePad, "\u00A0");

                        return (
                          <>
                            <span className="text-zinc-600 font-semibold ml-1">
                              |
                            </span>
                            <span className="text-indigo-400 font-semibold ml-1">
                              {dateStr}
                            </span>
                            <span className="text-zinc-600">,</span>
                            <span className="text-emerald-400 font-semibold ml-1">
                              {hour12}:{minuteStr}:{secondStr}
                            </span>
                            {!isPhoto(activeVideo.file as any) && (
                              <span
                                className="inline-flex items-center justify-center min-w-[38px] px-1 tabular-nums font-mono text-center shrink-0 text-amber-400 font-bold ml-1 select-none py-0.5 rounded bg-amber-400/10 border border-amber-400/20 text-[9.5px]"
                                title={`Current frame offset (at ${Math.round(currentFps * 100) / 100}fps)`}
                              >
                                ({frameStr}f)
                              </span>
                            )}
                            <span className="text-emerald-400 font-semibold ml-1">
                              {ampm}
                            </span>
                          </>
                        );
                      })()}
                  </div>
                </div>
              </div>

                {/* Manual Grip for Footage Scrub (Gaps Removed) Height */}
                <div className="w-full flex items-center justify-center -mb-0.5 z-20 select-none">
                  <div
                    className="group/grip px-4 py-1 cursor-ns-resize flex items-center justify-center"
                    title="Drag up/down to adjust Footage Scrub (Gaps Removed) height"
                    onMouseDown={(e) => handleStartGripResize(e, "footage")}
                  >
                    <div
                      className={`h-1 rounded-full transition-all duration-150 flex items-center justify-center ${
                        activeGripResize === "footage"
                          ? "w-16 bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.8)] ring-2 ring-blue-500/50"
                          : "w-10 bg-zinc-600/80 group-hover/grip:w-14 group-hover/grip:bg-blue-400"
                      }`}
                    >
                      <div className="w-3 h-0.5 bg-zinc-300 rounded-full opacity-60" />
                    </div>
                  </div>
                </div>

                {Array.from({ length: footageScrubRows }).map((_, rowIndex) => {
                  const isZoomed = continuousZoomState !== null;
                  const viewContigStart = isZoomed ? continuousZoomState.startContig : 0;
                  const viewContigSpan = isZoomed ? continuousZoomState.spanContig : continuousMap.totalContig;
                  const rowDuration = viewContigSpan / footageScrubRows;
                  const rowStart = viewContigStart + rowIndex * rowDuration;
                  const rowEnd = viewContigStart + (rowIndex + 1) * rowDuration;

                  return (
                    <React.Fragment key={`scrub-row-fragment-${rowIndex}`}>
                      <div
                        className="w-full bg-zinc-800 rounded relative cursor-pointer overflow-visible border border-zinc-700 shadow-inner group touch-none my-1"
                        style={{
                          height: `${
                            isMobileView
                              ? (scrubBarMode === "compact" ? 20 : 40)
                              : (scrubBarMode === "compact" ? Math.max(14, Math.round((26 * footageScrubScale) * 0.5)) : Math.max(16, Math.round(26 * footageScrubScale)))
                          }px`,
                        }}
                        onPointerDown={(e) => handleScrubPointerDown(e, "continuous", rowIndex)}
                        onPointerMove={(e) => handleScrubPointerMove(e, "continuous", rowIndex)}
                        onPointerUp={handleScrubPointerUp}
                        onMouseLeave={handleMouseLeave}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const realVid = resolveVideoFile(activeVideo);
                          if (realVid) {
                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              video: realVid,
                            });
                          }
                        }}
                      >
                      <div className="absolute inset-0 overflow-hidden rounded">
                      {renderableContinuousBlocks
                        .map((v, i) => ({ ...v, originalIndex: i }))
                        .filter(v => v.contigEnd > rowStart && v.contigStart < rowEnd)
                        .map((v, i) => {
                        const blockStartInRow = Math.max(0, v.contigStart - rowStart);
                        const blockEndInRow = Math.min(rowDuration, v.contigEnd - rowStart);
                        
                        const startPct = (blockStartInRow / rowDuration) * 100;
                        const widthPct = ((blockEndInRow - blockStartInRow) / rowDuration) * 100;
                        
                        const thumbUrl = getBlockThumbnail(v);
                        const blockFilmstrip = getBlockFilmstrip(v);
                        const hasValidThumb = !!(thumbUrl && thumbUrl !== "error");

                        return (
                          <div
                            key={v.isCluster ? `cluster_${v.originalIndex !== undefined ? v.originalIndex : i}_${rowIndex}` : `${v.id}_${v.originalIndex !== undefined ? v.originalIndex : i}_${rowIndex}`}
                            className={`absolute h-full border-r border-black/80 transition-all select-none cursor-pointer rounded-sm ${!hasValidThumb && !blockFilmstrip ? "bg-zinc-700" : ""}`}
                            draggable={false}
                            onDragStart={(e) => e.preventDefault()}
                            onPointerEnter={() => {
                              hoveredZoomIndexRef.current = v.originalIndex !== undefined ? v.originalIndex : i;
                            }}
                            style={{
                              left: `${startPct}%`,
                              width: `${widthPct}%`,
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const realVid = resolveVideoFile(v);
                              if (realVid) {
                                setContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  video: realVid,
                                  targetBlock: v,
                                });
                              }
                            }}
                          >
                            {blockFilmstrip ? (
                              <div
                                className="w-full h-full brightness-75 group-hover:brightness-100 transition-all rounded-sm overflow-hidden select-none"
                                draggable={false}
                                onDragStart={(e) => e.preventDefault()}
                              >
                                <AspectLockedFilmstrip
                                  src={blockFilmstrip}
                                  preferredTileWidth={minScrubThumbnailSize}
                                  slicePositionFrac={
                                    v.isSlice && v.totalSlices && v.totalSlices > 1
                                      ? v.sliceIndex / (v.totalSlices - 1)
                                      : undefined
                                  }
                                />
                              </div>
                            ) : hasValidThumb ? (
                              <div
                                className="w-full h-full brightness-75 group-hover:brightness-100 transition-all rounded-sm overflow-hidden select-none"
                                draggable={false}
                                onDragStart={(e) => e.preventDefault()}
                              >
                                <AspectLockedFilmstrip src={thumbUrl} isSingleFrame />
                              </div>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center opacity-10">
                                <ImageIcon className="w-4 h-4 text-white" />
                              </div>
                            )}

                            {/* Date & Time Representation Badge on Footage Segment (hidden when compact track is thin) */}
                            {scrubBarMode !== "compact" && widthPct >= 5 && (
                              <div
                                className="absolute top-0.5 left-1 z-10 pointer-events-none px-1.5 py-0.2 rounded bg-black/80 border border-white/20 text-[9px] font-mono text-zinc-100 font-semibold shadow pointer-events-none select-none truncate max-w-[92%]"
                                title={`${new Date(v.startTime).toLocaleString()} • Duration: ${Math.round(v.duration * 10) / 10}s`}
                              >
                                {new Date(v.startTime).toLocaleDateString([], { month: "short", day: "numeric" })} {new Date(v.startTime).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      </div>

                      {/* Scrubber - Only show on the row where the playhead is */}
                      {(() => {
                        const currentContigOffset = getCurrentContigTimeMs();
                        const isSingleRow = footageScrubRows === 1;
                        const isMatch = isSingleRow
                          ? (currentContigOffset >= rowStart - 1000 && currentContigOffset <= rowEnd + 1000)
                          : (currentContigOffset >= rowStart - 0.5 && currentContigOffset <= rowEnd + 0.5);
                        if (isMatch) {
                           const rowPct = Math.max(0, Math.min(100, ((currentContigOffset - rowStart) / rowDuration) * 100));
                           return renderPlayhead(rowPct, "#FACC15", false);
                        }
                        return null;
                      })()}
                      {rowIndex === 0 && renderGaplessFillProgress()}
                    </div>
                    {/* Ticks container below the row */}
                    <div data-font-group="scrub_footage_ticks" className="relative w-full h-6 mt-1.5 select-none pointer-events-none overflow-visible font-group-hover-highlight">
                      {(continuousTicksByRow[rowIndex] || []).map((tick, idx) => (
                        <div
                          key={`tick-${rowIndex}-${idx}`}
                          className="absolute text-[10px] sm:text-xs text-zinc-500 font-mono transition-all whitespace-nowrap"
                          style={{
                            left: `${tick.pct}%`,
                            transform: `translateX(-${tick.pct}%)`,
                          }}
                        >
                          {tick.label}
                        </div>
                      ))}
                    </div>
                  </React.Fragment>
                );
              })}
              </div>
            )}

          {/* Global Timeline Header & Track */}
          {(scrubBarMode === "detailed" ||
            scrubBarMode === "advanced" ||
            scrubBarMode === "basic" ||
            (scrubBarMode === "compact" && compactScrubSource === "timeline")) && (
            <div>
              <div
                data-font-group="scrub_album_header"
                className={`relative flex flex-wrap items-center mb-1 mt-0.5 gap-x-4 gap-y-2 min-h-[32px] font-group-hover-highlight ${
                  !isMobileView &&
                  (scrubBarMode === "compact" ||
                    (scrubBarMode === "basic" &&
                      (compactScrubSource === "timeline" || videos.length === 0)))
                    ? "pr-[270px]"
                    : ""
                }`}
              >
              <div className="flex items-center gap-2 md:gap-3 shrink-0 flex-wrap mr-auto z-10">
                
                {/* Day/Week/Month/Year Scrub Bar Label (now left-most) */}
                <div className="shrink-0 pr-1">
                  <span className="text-xs font-semibold text-zinc-100 capitalize text-left">
                    {timelineViewHeaderTitle}
                  </span>
                </div>
                {daypartFilter !== "all" && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[10px] font-mono font-semibold shrink-0">
                    <span>{getDaypartMeta(daypartFilter).icon}</span>
                    <span>
                      {getDaypartMeta(daypartFilter).label} (
                      {getDaypartMeta(daypartFilter).rangeText})
                    </span>
                    {onClearDaypartFilter && (
                      <button
                        type="button"
                        onClick={onClearDaypartFilter}
                        className="ml-0.5 text-amber-200 hover:text-white cursor-pointer font-bold"
                        title="Clear 24h time filter (All)"
                      >
                        ×
                      </button>
                    )}
                  </span>
                )}

                {/* Day/Week/Month Navigation */}
                {onChangeTimeRange && (
                  <div className="flex items-center gap-1.5 pointer-events-auto opacity-70 hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => handleNavigate("backward")}
                      disabled={!navigationTargets.hasPrev}
                      className={`p-1 rounded border transition-colors cursor-pointer active:scale-95 ${
                        navigationTargets.hasPrev
                          ? "bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-300"
                          : "bg-zinc-950 border-zinc-900 text-zinc-650 cursor-not-allowed opacity-40"
                      }`}
                      title={
                        navigationTargets.hasPrev
                          ? "Navigate to previous period"
                          : "No previous archive period available"
                      }
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleNavigate("forward")}
                      disabled={!navigationTargets.hasNext}
                      className={`p-1 rounded border transition-colors cursor-pointer active:scale-95 ${
                        navigationTargets.hasNext
                          ? "bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-300"
                          : "bg-zinc-950 border-zinc-900 text-zinc-650 cursor-not-allowed opacity-40"
                      }`}
                      title={
                        navigationTargets.hasNext
                          ? "Navigate to next period"
                          : "No next archive period available"
                      }
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Always-active Zoom Switcher */}
                {onChangeTimeRange && (
                  <div className="flex flex-col items-end gap-1.5 pointer-events-auto z-10">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
                        Change View:
                      </span>
                      <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-lg border border-zinc-800 scale-95 origin-left">
                      {(() => {
                        const albumStart = albumBounds.start;
                        const albumEnd = albumBounds.end;

                        const isExactAlbum = timeRangeStart === albumStart && timeRangeEnd === albumEnd;
                        const isExactDay = getStartOfDay(timeRangeStart) === timeRangeStart && getEndOfDay(timeRangeStart) === timeRangeEnd;
                        const isExactWeek = getStartOfWeek(timeRangeStart) === timeRangeStart && getEndOfWeek(timeRangeStart) === timeRangeEnd;
                        const isExactMonth = getStartOfMonth(timeRangeStart) === timeRangeStart && getEndOfMonth(timeRangeStart) === timeRangeEnd;
                        const isExactYear = getStartOfYear(timeRangeStart) === timeRangeStart && getEndOfYear(timeRangeStart) === timeRangeEnd;

                        let activeView = "Custom";
                        if (isExactAlbum) activeView = "Album";
                        else if (isExactYear) activeView = "Year";
                        else if (isExactMonth) activeView = "Month";
                        else if (isExactWeek) activeView = "Week";
                        else if (isExactDay) activeView = "Day";

                        return [
                          { label: "Day" },
                          { label: "Week" },
                          { label: "Month" },
                          { label: "Year" },
                          { label: "Album" },
                          { label: "Custom" },
                        ].map((btn) => {
                          const isCurrent = btn.label === activeView;

                          return (
                            <button
                              key={btn.label}
                              type="button"
                              onClick={() => {
                                if (btn.label === "Custom") {
                                  openCustomModal();
                                } else if (btn.label === "Album") {
                                  if (albumBounds.end > 0) {
                                    onChangeTimeRange(albumBounds.start, albumBounds.end);
                                  }
                                } else {
                                // Zoom centered around currentTimestamp
                                if (btn.label === "Day") {
                                  onChangeTimeRange(
                                    getStartOfDay(currentTimestamp),
                                    getEndOfDay(currentTimestamp),
                                  );
                                } else if (btn.label === "Week") {
                                  onChangeTimeRange(
                                    getStartOfWeek(currentTimestamp),
                                    getEndOfWeek(currentTimestamp),
                                  );
                                } else if (btn.label === "Month") {
                                  onChangeTimeRange(
                                    getStartOfMonth(currentTimestamp),
                                    getEndOfMonth(currentTimestamp),
                                  );
                                } else if (btn.label === "Year") {
                                  onChangeTimeRange(
                                    getStartOfYear(currentTimestamp),
                                    getEndOfYear(currentTimestamp),
                                  );
                                }
                              }
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono leading-relaxed transition-all cursor-pointer active:scale-95 ${
                              isCurrent
                                ? "bg-emerald-600 text-white font-bold shadow-[0_0_10px_rgba(16,185,129,0.4)] border border-emerald-500"
                                : "text-zinc-400 hover:text-white hover:bg-zinc-900 font-medium border border-transparent"
                            }`}
                          >
                            {btn.label}
                          </button>
                        );
                      })
                      })()}
                    </div>
                  </div>
                </div>
              )}
              </div>

              <div className="flex-1 flex justify-center min-w-[200px]">
                <div className="text-[9.5px] font-mono text-zinc-300 flex items-center gap-1.5 whitespace-nowrap bg-zinc-900/60 px-2 py-0.5 rounded border border-zinc-800/40 z-10 w-max">
                  <strong className="text-white font-bold">
                    {globalCurrentFormatted}
                  </strong>
                  <span className="opacity-50 mx-1">/</span>
                  <span className="text-zinc-400 mr-0.5">Total Time Span:</span>
                  <span className="text-zinc-100 font-semibold">
                    {formatNomenclatureSpan(timeRangeEnd - timeRangeStart)}
                  </span>
                </div>
              </div>

              {/* Photos / Videos / Save Combined Video buttons (Right Justified) */}
              <div className="flex items-center gap-2.5 ml-auto z-10 shrink-0">
                {onTogglePhotos && (
                  <label className="flex items-center gap-1.5 text-zinc-400 cursor-pointer hover:text-zinc-200 text-xs font-medium select-none">
                    <input
                      type="checkbox"
                      checked={includePhotos}
                      onChange={onTogglePhotos}
                      className="rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>Photos</span>
                  </label>
                )}
                {onToggleVideos && (
                  <label className="flex items-center gap-1.5 text-zinc-400 cursor-pointer hover:text-zinc-200 text-xs font-medium select-none">
                    <input
                      type="checkbox"
                      checked={includeVideos}
                      onChange={onToggleVideos}
                      className="rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>Videos</span>
                  </label>
                )}
                {onSaveCombinedVideo && (
                  <button
                    type="button"
                    onClick={onSaveCombinedVideo}
                    className="bg-green-600 hover:bg-green-500 text-white text-xs font-medium px-2.5 py-1 rounded-md transition-all border border-green-500 shrink-0 shadow-[0_0_12px_rgba(34,197,94,0.25)] flex items-center gap-1.5 active:scale-95 cursor-pointer select-none"
                    title="Generate FFmpeg batch script to combine videos in current view"
                  >
                    <span>Save Combined Video</span>
                  </button>
                )}
              </div>
            </div>
            {(scrubBarMode === "detailed" ||
              scrubBarMode === "advanced" ||
              ((scrubBarMode === "basic" || scrubBarMode === "compact") &&
                compactScrubSource === "timeline")) && (
              <div className="flex items-center gap-2 relative">
                {onChangeTimeRange && (
                  <button
                    onClick={() => handleNavigate("backward")}
                    disabled={!navigationTargets.hasPrev}
                    className={`w-7 h-7 rounded border transition-all flex items-center justify-center shrink-0 shadow-md select-none touch-manipulation ${
                      navigationTargets.hasPrev
                        ? "bg-zinc-900 border-zinc-850 hover:bg-zinc-800 hover:text-white text-zinc-300 cursor-pointer active:scale-95"
                        : "bg-zinc-950 border-zinc-900 text-zinc-650 cursor-not-allowed opacity-40"
                    }`}
                    title={
                      navigationTargets.hasPrev
                        ? "Navigate to previous period"
                        : "No previous archive period available"
                    }
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}

                <div className="relative flex-1">
                  {/* Manual Grip for Album Scrub Height */}
                  <div className="w-full flex items-center justify-center -mb-0.5 z-20 select-none">
                    <div
                      className="group/grip px-4 py-1 cursor-ns-resize flex items-center justify-center"
                      title="Drag up/down to adjust Album Scrub height"
                      onMouseDown={(e) => handleStartGripResize(e, "album")}
                    >
                      <div
                        className={`h-1 rounded-full transition-all duration-150 flex items-center justify-center ${
                          activeGripResize === "album"
                            ? "w-16 bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.8)] ring-2 ring-blue-500/50"
                            : "w-10 bg-zinc-600/80 group-hover/grip:w-14 group-hover/grip:bg-blue-400"
                        }`}
                      >
                        <div className="w-3 h-0.5 bg-zinc-300 rounded-full opacity-60" />
                      </div>
                    </div>
                  </div>

                  <div
                    ref={isPopup ? undefined : globalScrubRef}
                    className="w-full bg-zinc-800 rounded relative cursor-pointer overflow-visible border border-zinc-700/50 touch-none my-1"
                    style={{
                      height: `${
                        isMobileView
                          ? scrubBarMode === "compact"
                            ? 20
                            : 40
                          : scrubBarMode === "compact"
                          ? Math.max(14, Math.round(26 * albumScrubScale * 0.5))
                          : Math.max(16, Math.round(26 * albumScrubScale))
                      }px`,
                    }}
                    onPointerDown={(e) => handleScrubPointerDown(e, "global")}
                    onPointerMove={(e) => handleScrubPointerMove(e, "global")}
                    onPointerUp={handleScrubPointerUp}
                    onMouseLeave={handleMouseLeave}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const realVid = resolveVideoFile(activeVideo);
                      if (realVid) {
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          video: realVid,
                        });
                      }
                    }}
                  >
                    {/* Render video blocks */}
                    {renderableGlobalBlocks.map((v, i) => {
                      const thumbUrl = getBlockThumbnail(v);
                      const hasValidThumb = !!(thumbUrl && thumbUrl !== "error");

                      return (
                        <div
                          key={v.clusterCount ? `gcluster_${i}` : v.id}
                          className="absolute h-full bg-blue-500/80 border-r border-black/20 hover:brightness-110 transition-all cursor-pointer select-none overflow-hidden rounded-sm"
                          draggable={false}
                          onDragStart={(e) => e.preventDefault()}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const realVid = resolveVideoFile(v);
                            if (realVid) {
                              setContextMenu({
                                x: e.clientX,
                                y: e.clientY,
                                video: realVid,
                                targetBlock: v,
                              });
                            }
                          }}
                          style={{
                            left: `${Math.max(0, v.startPct)}%`,
                            width: `${Math.min(100, v.widthPct)}%`,
                          }}
                          title={`${v.clusterCount ? `${v.clusterCount} Media Files` : formatTimelineTime(v.startTime)}`}
                        >
                          {hasValidThumb && v.widthPct >= 5 && (
                            <div
                              className="w-full h-full opacity-60 rounded-sm overflow-hidden select-none"
                              draggable={false}
                              onDragStart={(e) => e.preventDefault()}
                            >
                              <AspectLockedFilmstrip src={thumbUrl} isSingleFrame />
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Playhead Scrubber */}
                    {renderPlayhead(
                      ((currentTimestamp - timeRangeStart) / durationMs) * 100,
                      "#EF4444",
                      false
                    )}
                  </div>

                  {/* Ticks container below the scrubber bar */}
                  <div data-font-group="scrub_album_ticks" className="relative w-full h-6 mt-1.5 select-none pointer-events-none overflow-visible font-group-hover-highlight">
                    {timelineTicks.map((tick, idx) => (
                      <div
                        key={idx}
                        className="absolute text-[10px] sm:text-xs text-zinc-500 font-mono transition-all whitespace-nowrap"
                        style={{
                          left: `${tick.pct}%`,
                          transform: `translateX(-${tick.pct}%)`,
                        }}
                      >
                        {tick.label}
                      </div>
                    ))}
                  </div>
                </div>

                {onChangeTimeRange && (
                  <button
                    onClick={() => handleNavigate("forward")}
                    disabled={!navigationTargets.hasNext}
                    className={`w-7 h-7 rounded border transition-all flex items-center justify-center shrink-0 shadow-md select-none touch-manipulation ${
                      navigationTargets.hasNext
                        ? "bg-zinc-900 border-zinc-850 hover:bg-zinc-800 hover:text-white text-zinc-300 cursor-pointer active:scale-95"
                        : "bg-zinc-950 border-zinc-900 text-zinc-650 cursor-not-allowed opacity-40"
                    }`}
                    title={
                      navigationTargets.hasNext
                        ? "Navigate to next period"
                        : "No next archive period available"
                    }
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
          )}
        </div>
      </div>
      ))}

      {/* Cast & AirPlay Panel */}
      {isHere && showCastDashboard && (
        <div
          className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setShowCastDashboard(false)}
        >
          <div
            className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-950">
              <div className="flex items-center gap-2.5">
                {castServiceType === "AirPlay" ? (
                  <Airplay className="w-5 h-5 text-orange-400" />
                ) : (
                  <Cast className="w-5 h-5 text-blue-400" />
                )}
                <h3 className="text-white text-sm sm:text-base font-semibold tracking-tight">
                  {castServiceType === "AirPlay" ? "AirPlay" : "Cast to TV"}
                </h3>
              </div>
              <button
                onClick={() => setShowCastDashboard(false)}
                className="text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 p-1.5 rounded-full transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {castStatus !== "idle" && (
                <div className="bg-blue-600/10 border border-blue-500/30 rounded-xl p-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <Tv className="w-5 h-5 text-blue-400 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-sm font-semibold block text-white truncate">
                        {currentCastDevice ||
                          (castServiceType === "AirPlay"
                            ? "AirPlay Display"
                            : "Cast Display")}
                      </span>
                      <span className="text-[11px] text-blue-300 block font-mono mt-0.5">
                        {castStatus === "connected"
                          ? "Connected"
                          : "Connecting..."}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] bg-blue-950 border border-blue-800 text-blue-300 px-2.5 py-0.5 rounded-full uppercase font-mono shrink-0">
                    {castServiceType || "Cast"}
                  </span>
                </div>
              )}

              {castErrorMsg && (
                <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3.5 text-xs text-zinc-300 leading-relaxed">
                  {castErrorMsg}
                </div>
              )}

              {/* Direct Browser API Status & Triggers */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleGoogleCast()}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800/90 border border-zinc-800 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Cast className="w-4 h-4 text-blue-400 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Chromecast / Cast Video
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {supportsRemoteCast
                          ? castDeviceAvailable
                            ? "Cast device detected on your network"
                            : "Open browser Cast device picker"
                          : "Not supported directly by this browser window"}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      castDeviceAvailable
                        ? "bg-emerald-400"
                        : supportsRemoteCast
                          ? "bg-blue-400"
                          : "bg-zinc-600"
                    }`}
                  />
                </button>

                {!isTauriDesktop() && supportsNativeAirPlay && (
                  <button
                    type="button"
                    onClick={() => void handleAppleAirPlay()}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800/90 border border-zinc-800 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <Airplay className="w-4 h-4 text-orange-400 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-white">
                          Apple AirPlay
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {airplayAvailable
                            ? "AirPlay receiver detected nearby"
                            : "Open native Safari AirPlay picker"}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        airplayAvailable ? "bg-emerald-400" : "bg-orange-400"
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* Practical Tips for Casting the Full Player / Timeline / Photos */}
              <div className="bg-zinc-950/75 rounded-xl border border-zinc-800 p-3.5 text-xs text-zinc-400 space-y-2 leading-relaxed">
                <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-300 font-semibold">
                  Cast Full Player or Photos
                </div>
                <p>
                  <strong className="text-zinc-200">Chrome or Edge:</strong> Open the browser menu (⋮), select <strong className="text-zinc-200">Cast...</strong>, and choose your TV to mirror the full timeline, overlays, and photos.
                </p>
                <p>
                  <strong className="text-zinc-200">Windows desktop app:</strong> Press <strong className="text-zinc-200">Win + K</strong> to send the display wirelessly to any Miracast TV or receiver.
                </p>
                <p>
                  <strong className="text-zinc-200">Safari (Mac / iPhone / iPad):</strong> Native AirPlay is built right in with no extra setup or licensing required.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowCastDashboard(false);
                  void toggleFullscreen();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
              >
                <Maximize className="w-3.5 h-3.5" />
                <span>{isFullscreen || isFullWindow ? "Exit Fullscreen" : "Fullscreen"}</span>
              </button>
              <div className="flex items-center gap-2">
                {castStatus !== "idle" && (
                  <button
                    type="button"
                    onClick={handleDisconnectCast}
                    className="px-3 py-1.5 rounded-lg bg-red-950 text-red-300 border border-red-900/50 hover:bg-red-900 hover:text-white transition-colors text-xs font-semibold cursor-pointer"
                  >
                    Disconnect
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowCastDashboard(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white transition-colors text-xs font-semibold cursor-pointer border border-zinc-700"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Windows Desktop & Media Station Cast Hub */}
      <WindowsCastModal
        isOpen={whenHere(showWindowsCastModal)}
        onClose={() => setShowWindowsCastModal(false)}
        mediaPath={
          ((activeVideo?.file as unknown as { nativePath?: string; path?: string })?.nativePath) ||
          ((activeVideo?.file as unknown as { path?: string })?.path) ||
          null
        }
        mediaTitle={activeVideo?.name || "StitchDVR Media"}
        isPhoto={Boolean(activeVideo && isPhoto(activeVideo.file as unknown as File))}
        currentTimeSec={videoRef.current?.currentTime || 0}
        isFullscreen={Boolean(isFullscreen || isFullWindow)}
        onToggleFullscreen={() => void toggleFullscreen()}
        activeDevice={activeWinCastDevice}
        onActiveDeviceChange={(dev, streamUrl, mode) => {
          setActiveWinCastDevice(dev);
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
      />

      {/* Right-Click Context Menu on Footage Scrub (Portaled above all scrub bars & fullscreen layers) */}
      {isHere && contextMenu &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[10050] bg-transparent cursor-default"
              onPointerDown={(e) => {
                e.stopPropagation();
                setContextMenu(null);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu(null);
              }}
            />
            <div
              ref={contextMenuRef}
              id="footage-context-menu"
              className="fixed z-[10051] w-60 bg-zinc-950/95 border border-zinc-800 rounded-xl shadow-2xl p-1.5 font-sans text-xs select-none text-zinc-300"
              style={{
                left: `${contextMenuPos.left}px`,
                top: contextMenuPos.top !== undefined ? `${contextMenuPos.top}px` : undefined,
                bottom:
                  contextMenuPos.bottom !== undefined ? `${contextMenuPos.bottom}px` : undefined,
                maxHeight: `${contextMenuPos.maxHeight}px`,
                overflowY: "auto",
                visibility: contextMenuPos.ready ? "visible" : "hidden",
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2.5 py-1.5 border-b border-zinc-900 mb-1">
                <span
                  className="block text-[10px] uppercase font-bold text-zinc-550 tracking-wider font-mono truncate"
                  title={contextMenu.video.name}
                >
                  {contextMenu.video.name}
                </span>
              </div>

              <button
                id="add-flag-menu-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu(null);
                  openFlagWindow(rightClickSpotRef.current);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-emerald-950/40 hover:text-emerald-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]"
              >
                <Flag className="w-3.5 h-3.5 text-emerald-400 fill-current shrink-0" />
                <span className="text-emerald-300">
                  {contextMenu.isOnPicture ? "Add Flag" : "Add Flag Here"}
                </span>
              </button>

              <button
                id="regen-thumb-menu-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const v = resolveVideoFile(contextMenu.video);
                  const block = contextMenu.targetBlock;
                  setContextMenu(null);
                  if (v) {
                    handleStartRegenerateModal(v, block);
                  }
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-amber-950/40 hover:text-amber-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-amber-300">Regenerate Thumbnail</span>
              </button>

              {activeAlbum && (
                <button
                  id="apply-current-video-album-thumb-btn"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleApplyCurrentVideoToAlbumThumbnail();
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-emerald-950/40 hover:text-emerald-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300">Apply Current Video to Album Thumbnail</span>
                </button>
              )}

              <button
                id="view-item-list-menu-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const v = resolveVideoFile(contextMenu.video) || contextMenu.video;
                  setContextMenu(null);
                  if (onGoToFolderView && v) {
                    onGoToFolderView(v);
                  }
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-blue-950/40 hover:text-blue-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-blue-300">View Item in Folders View</span>
              </button>

              <PlayerOpenInAlbum
                key={contextMenu.video.id}
                video={resolveVideoFile(contextMenu.video) || (contextMenu.video as VideoFile)}
                openAlbumId={activeAlbum?.id}
                onDone={() => setContextMenu(null)}
              />

              <button
                id="open-in-map-menu-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const clickedVid = resolveVideoFile(contextMenu.video) || contextMenu.video;
                  setContextMenu(null);
                  if (!clickedVid) {
                    showAppToast({
                      variant: "error",
                      title: "Location Unavailable",
                      message: "Unable to resolve file GPS coordinates.",
                    });
                    return;
                  }
                  void (async () => {
                    const pool: VideoFile[] =
                      allVideos && allVideos.length > 0
                        ? allVideos
                        : getActiveAlbumVideosForCalculatedGps().length > 0
                        ? (getActiveAlbumVideosForCalculatedGps() as VideoFile[])
                        : videos;
                    const res = await resolveVideoGpsForMapAsync(
                      clickedVid,
                      pool,
                      calcGpsSettings,
                      activeAlbumRef.current?.id || null,
                    );
                    if (res) {
                      if (onOpenOnMap) {
                        onOpenOnMap(clickedVid.id, res.coords);
                      } else {
                        requestOpenLocationOnMap(clickedVid.id, res.coords);
                      }
                    } else {
                      showAppToast({
                        variant: "error",
                        title: "Location Unavailable",
                        message: `No Real or Calculated GPS location found for "${clickedVid.name}".`,
                      });
                    }
                  })();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-emerald-950/40 hover:text-emerald-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]"
              >
                <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-emerald-300">Open in Map</span>
              </button>

              <button
                id="reveal-in-explorer-menu-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const v = resolveVideoFile(contextMenu.video) || contextMenu.video;
                  setContextMenu(null);
                  void showInExplorer(getRevealFilePath(v), true);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-amber-950/40 hover:text-amber-200 rounded-lg transition-colors cursor-pointer text-left font-semibold text-[11px]"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-amber-200">Reveal in Windows Explorer</span>
              </button>

              <div className="border-t border-zinc-900 my-1" />

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const fullPath = getFullFilePath(contextMenu.video);
                void safeCopyToClipboard(fullPath);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left"
            >
              <Copy className="w-3.5 h-3.5 text-zinc-500" />
              <span>Copy Full Path</span>
            </button>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const dir = getParentDirectory(contextMenu.video);
                void safeCopyToClipboard(dir);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left"
            >
              <Copy className="w-3.5 h-3.5 text-zinc-500" />
              <span>Copy Directory Path</span>
            </button>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void safeCopyToClipboard(contextMenu.video.name);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left"
            >
              <Copy className="w-3.5 h-3.5 text-zinc-500" />
              <span>Copy File Name</span>
            </button>

            <div className="border-t border-zinc-900 my-1" />
            
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (isRepeatingActiveVideo && contextMenu.video.id === activeVideo?.id) {
                  handleCancelRepeatActiveVideo();
                } else {
                  handleToggleRepeatActiveVideo(contextMenu.video);
                }
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left font-mono text-[10px]"
            >
              <Repeat className={`w-3.5 h-3.5 ${isRepeatingActiveVideo && contextMenu.video.id === activeVideo?.id ? "text-amber-400" : "text-red-500"}`} />
              <span className={isRepeatingActiveVideo && contextMenu.video.id === activeVideo?.id ? "text-amber-300 font-bold" : "text-red-400"}>
                {isRepeatingActiveVideo && contextMenu.video.id === activeVideo?.id
                  ? "Cancel Clip Loop"
                  : "Loop This Clip"}
              </span>
            </button>

            {!contextMenu.isOnPicture && (
            <>
            <div className="border-t border-zinc-900 my-1" />

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onChangeTimeRange) {
                  onChangeTimeRange(
                    getStartOfYear(contextMenu.video.startTime),
                    getEndOfYear(contextMenu.video.startTime),
                  );
                }
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left font-mono text-[10px]"
            >
              <ZoomIn className="w-3.5 h-3.5 text-zinc-500" />
              <span>Pivot Zoom: Year View</span>
            </button>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onChangeTimeRange) {
                  onChangeTimeRange(
                    getStartOfMonth(contextMenu.video.startTime),
                    getEndOfMonth(contextMenu.video.startTime),
                  );
                }
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left font-mono text-[10px]"
            >
              <ZoomIn className="w-3.5 h-3.5 text-zinc-500" />
              <span>Pivot Zoom: Month View</span>
            </button>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onChangeTimeRange) {
                  onChangeTimeRange(
                    getStartOfWeek(contextMenu.video.startTime),
                    getEndOfWeek(contextMenu.video.startTime),
                  );
                }
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left font-mono text-[10px]"
            >
              <ZoomIn className="w-3.5 h-3.5 text-zinc-500" />
              <span>Pivot Zoom: Week View</span>
            </button>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onChangeTimeRange) {
                  onChangeTimeRange(
                    getStartOfDay(contextMenu.video.startTime),
                    getEndOfDay(contextMenu.video.startTime),
                  );
                }
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left font-mono text-[10px]"
            >
              <ZoomIn className="w-3.5 h-3.5 text-zinc-500" />
              <span>Pivot Zoom: Day View</span>
            </button>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onChangeTimeRange && videos && videos.length > 0) {
                  onChangeTimeRange(
                    videos[0].startTime,
                    videos[videos.length - 1].startTime + videos[videos.length - 1].duration * 1000
                  );
                }
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-zinc-900 hover:text-white rounded-lg transition-colors cursor-pointer text-left font-mono text-[10px]"
            >
              <ZoomIn className="w-3.5 h-3.5 text-zinc-500" />
              <span>Pivot Zoom: Album View</span>
            </button>
            </>
            )}
            </div>
          </>,
          ((typeof document !== "undefined" && document.fullscreenElement) as HTMLElement) ||
            portalTarget,
        )}

      {/* Custom Range Modal */}
      {isHere && showCustomRangeModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-800 p-6 rounded-xl w-full max-w-md shadow-2xl flex flex-col gap-6">
            <div className="flex items-center gap-3">
              <Calendar className="w-6 h-6 text-blue-500" />
              <h3 className="text-xl font-medium text-white">Custom Date Range</h3>
            </div>
            
            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1">Start Date & Time</label>
                <input
                  type="datetime-local"
                  step="1"
                  value={customStartStr}
                  onChange={(e) => setCustomStartStr(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-white font-mono text-sm focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1">End Date & Time</label>
                <input
                  type="datetime-local"
                  step="1"
                  value={customEndStr}
                  onChange={(e) => setCustomEndStr(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-white font-mono text-sm focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-zinc-800/50 mt-2">
              <button
                onClick={() => setShowCustomRangeModal(false)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-sm font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleApplyCustomRange}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-medium transition-colors"
              >
                Apply Range
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Threshold Hit Modal */}
      {isHere && currentLimitHit && !areErrorsHidden && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-yellow-500/50 p-6 rounded-xl w-full max-w-md shadow-2xl flex flex-col gap-6">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 text-yellow-500" />
              <h3 className="text-xl font-medium text-white">Thumbnail Quantity Threshold Hit</h3>
            </div>
            
            <p className="text-sm text-zinc-300 leading-relaxed">
              The number of required thumbnails for this view exceeds the current memory safety limit ({thumbnailLimit}). 
              Thumbnail generation for some items has been clamped to prevent browser crashes.
            </p>

            <div className="flex flex-col gap-3 pt-2 border-t border-zinc-800/50 mt-2">
              <button
                onClick={() => {
                  setThumbnailLimit?.(thumbnailLimit * 2);
                  setCurrentLimitHit(false);
                }}
                className="w-full px-4 py-2.5 bg-yellow-600 hover:bg-yellow-500 text-white rounded-lg text-sm font-medium transition-colors shadow-lg"
              >
                Double Limit to {thumbnailLimit * 2}
              </button>
              <button
                onClick={() => {
                  setAcknowledgedLimit(true);
                  setCurrentLimitHit(false);
                }}
                className="w-full px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-sm font-medium transition-colors"
              >
                Maintain Threshold (Halt Generation)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Thumbnail Generator Modal */}
      <ThumbnailGeneratorModal
        video={regenModalVideo}
        allVideos={allVideos || videos}
        isOpen={whenHere(!!regenModalVideo)}
        onClose={() => {
          setRegenModalVideo(null);
          setRegenModalBlock(null);
        }}
        onApplyThumbnail={(id, url) => {
          thumbnailCache.set(id, url);
          thumbnailStageMap.set(id, 3);
          thumbnailFailCountMap.delete(id);

          const block = regenModalBlock;
          if (block) {
            if (block.id) {
              thumbnailCache.set(block.id, url);
              thumbnailStageMap.set(block.id, 3);
              thumbnailFailCountMap.delete(block.id);
            }
            if (block.originalId) {
              thumbnailCache.set(block.originalId, url);
              thumbnailStageMap.set(block.originalId, 3);
              thumbnailFailCountMap.delete(block.originalId);
            }
          }

          setThumbnails((prev) => {
            const next = { ...prev, [id]: url };
            if (block?.id) next[block.id] = url;
            if (block?.originalId) next[block.originalId] = url;

            const blocks = renderableContinuousBlocksRef.current || renderableContinuousBlocks;
            for (const b of blocks) {
              if (
                b.id === id ||
                b.originalId === id ||
                (block && (b.id === block.id || b.originalId === block.originalId))
              ) {
                next[b.id] = url;
                thumbnailCache.set(b.id, url);
                thumbnailStageMap.set(b.id, 3);
                thumbnailFailCountMap.delete(b.id);
              }
            }
            return next;
          });

          window.dispatchEvent(new CustomEvent("thumb-generated", { detail: { id, videoId: id, url } }));
          if (block?.id && block.id !== id) {
            window.dispatchEvent(new CustomEvent("thumb-generated", { detail: { id: block.id, videoId: block.id, url } }));
          }
          if (block?.originalId && block.originalId !== id && block.originalId !== block.id) {
            window.dispatchEvent(new CustomEvent("thumb-generated", { detail: { id: block.originalId, videoId: block.originalId, url } }));
          }
        }}
      />

      {/* Locked Mode Click/Event Blocker Layer */}
      {isPlayerLocked && (
        <div
          className="absolute inset-0 z-[150] cursor-default select-none pointer-events-auto"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            // Clicks do nothing here and do NOT bring up the unlock button
            showLockNotice();
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onMouseUp={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onContextMenu={(e) => {
            e.stopPropagation();
            e.preventDefault();
            showLockNotice();
          }}
          onWheel={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
        />
      )}

      {/* Advanced Video Studio (Full-viewport modal inside playerContainerRef) */}

      <AdvancedVideoStudio
        isOpen={whenHere(isAdvancedStudioOpen && !isPlayerLocked)}
        onClose={() => setIsAdvancedStudioOpen(false)}
        presets={picturePresets}
        activePreset={activePicturePreset}
        onSelectPreset={handleSelectPicturePreset}
        onUpdateSettings={handleUpdateShaderSettings}
        splitScreen={splitScreen}
        onUpdateSplitScreen={handleUpdateSplitScreen}
        onRenamePreset={handleRenamePicturePreset}
        onDeletePreset={handleDeletePicturePreset}
        onAddCustomMode={handleAddCustomMode}
        onSaveAsCustom={handleSaveAsCustom}
        onResetActive={handleResetActivePreset}
        onRestoreAllBuiltIns={handleRestoreAllBuiltIns}
        onImportStudioPresets={handleImportStudioPresets}
        isOriginalBypass={isOriginalBypass}
        onSetOriginalBypass={setIsOriginalBypass}
        webglAvailable={webglAvailable}
      />

      {/* Floating Unlock Button (Hidden by default, visible only when hovering over/above the top-right unlock area) */}
      {isPlayerLocked && (
        <div
          className="absolute top-0 right-0 z-[200] group pt-4 pr-4 pb-3 pl-5 flex flex-col items-end gap-1.5 select-none cursor-default"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-col items-end gap-1.5 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-200">
            <button
              onDoubleClick={(e) => {
                e.stopPropagation();
                triggerUnlockRequest();
              }}
              onClick={(e) => {
                e.stopPropagation();
                triggerUnlockRequest();
              }}
              className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 active:scale-95 text-zinc-950 font-bold rounded-xl shadow-[0_0_25px_rgba(245,158,11,0.6)] flex items-center gap-2 border-2 border-amber-300 cursor-pointer transition-all hover:scale-105"
              title="Click to Unlock (or press 'U')"
            >
              <LockOpen className="w-5 h-5 group-hover:animate-pulse" />
              <span className="text-sm font-sans tracking-wide">Unlock Controls</span>
            </button>
            <span className="text-[11px] font-mono text-zinc-300 bg-black/90 px-2.5 py-0.5 rounded-md border border-zinc-750 shadow">
              or Press <kbd className="text-amber-400 font-bold">[U]</kbd> key
            </span>
          </div>
        </div>
      )}

      {/* Lock HUD Notification Banner */}
      {lockBannerMessage && (
        <div className="absolute top-6 left-1/2 -translate-x-1/2 z-[170] select-none pointer-events-none animate-in fade-in slide-in-from-top-4 duration-200">
          <div className="bg-zinc-950/95 border-2 border-amber-500/80 text-zinc-100 px-6 py-3.5 rounded-2xl shadow-[0_0_30px_rgba(0,0,0,0.8)] flex items-center gap-3.5 max-w-md">
            <div className="p-2 bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/30 shrink-0">
              <Lock className="w-6 h-6 animate-pulse" />
            </div>
            <div className="flex flex-col min-w-0">
              <div className="text-base font-bold text-amber-400 tracking-wide font-sans">
                {lockBannerMessage.title}
              </div>
              {lockBannerMessage.subtitle && (
                <div className="text-xs text-zinc-300 mt-0.5 font-sans">
                  {lockBannerMessage.subtitle}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lock Setup Modal */}
      <LockPinModal
        isOpen={whenHere(showLockSetupModal)}
        mode="lock"
        onClose={() => setShowLockSetupModal(false)}
        onLockConfirm={handleEngageLock}
      />

      {/* Unlock PIN Modal */}
      <LockPinModal
        isOpen={whenHere(showUnlockPinModal)}
        mode="unlock"
        expectedPin={lockPin}
        autoHideIdleMs={1000}
        allowEscapeClose={false}
        onClose={() => {
          showUnlockPinModalRef.current = false;
          setShowUnlockPinModal(false);
        }}
        onUnlockSuccess={handleUnlockSuccess}
      />

      {!isPopup && (
        <ToolWindow spec={SUBTITLE_STYLE_WINDOW} state={subtitleStyleWindow.state} onClose={subtitleStyleWindow.close}>
          <SubtitleStylePanel
            settings={subtitleSettings}
            scale={activeSubtitleOverride?.scale ?? 1}
            draggedWidthPct={activeSubtitleOverride?.widthPct}
            onUpdate={updateSubtitleSettings}
            onScale={setSubtitleScale}
            onWidth={setSubtitleWidth}
          />
        </ToolWindow>
      )}

      {/* Detached Resizable Captions Window */}
      <DetachedCaptionsWindow
        isOpen={!isPopup && isDetachedCaptionsOpen}
        onClose={() => {
          setIsDetachedCaptionsOpen(false);
          if (subtitleSettings.displayMode === "detached") {
            updateSubtitleSettings((prev) => ({ ...prev, displayMode: "chatlog" }));
          }
        }}
        mediaName={activeVideo?.name || "StitchDVR"}
        trackLabel={activeSubtitleTrack?.label || null}
        trackLanguage={activeSubtitleTrack?.language || null}
        cues={unifiedSubtitleCues}
        recentCues={chatLogCues}
        activeCueIds={activeCueIdSet}
        mediaTimeSec={subtitleMediaTimeSec}
        defaultShowTimestamps={subtitleSettings.activeStyle.chatShowTimestamps}
        defaultShowSpeakers={subtitleSettings.activeStyle.chatShowSpeakers}
      />

      {/* KinetiField™ Advanced Audio DSP, 10-Band EQ, 3D/8D & Waveform Studio, in a window of its own */}
      {!isPopup && (
        <ToolWindow spec={AUDIO_EQ_WINDOW} state={audioEqWindow.state} onClose={audioEqWindow.close}>
          <KinetiFieldSettingsPanel settings={audioDspSettings} onChange={updateAudioDspSettings} />
        </ToolWindow>
      )}

      {/* Could Not Calculate GPS Diagnostic Modal */}
      {isHere && calcGpsFailureModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            onClick={() => setCalcGpsFailureModal(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-zinc-950 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-rose-950/25">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white leading-tight">
                      Could Not Calculate
                    </h3>
                    <p className="text-[11px] font-mono text-rose-300/90 mt-0.5 truncate">
                      {calcGpsFailureModal.diagnosis.title}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCalcGpsFailureModal(null)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-5 py-4 space-y-3.5 text-xs">
                <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 px-3 py-2 font-mono text-[11px] text-zinc-300 break-words">
                  File: <span className="text-white font-semibold">{calcGpsFailureModal.videoName}</span>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 font-semibold">
                    Reason
                  </span>
                  <p className="text-zinc-200 leading-relaxed">
                    {calcGpsFailureModal.diagnosis.reason}
                  </p>
                </div>

                <div className="space-y-1 rounded-xl bg-amber-950/30 border border-amber-700/45 p-3">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-semibold">
                    How To Fix
                  </span>
                  <p className="text-amber-100/95 leading-relaxed">
                    {calcGpsFailureModal.diagnosis.suggestion}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-0.5 text-center font-mono">
                  <div className="rounded-lg bg-zinc-900/80 border border-zinc-800 px-2 py-1.5">
                    <div className="text-[9px] uppercase text-zinc-500">Time Limit</div>
                    <div className="text-[11px] text-zinc-200 font-semibold">
                      ±{calcGpsFailureModal.diagnosis.details.maxHours}h
                    </div>
                  </div>
                  <div className="rounded-lg bg-zinc-900/80 border border-zinc-800 px-2 py-1.5">
                    <div className="text-[9px] uppercase text-zinc-500">Folder Steps</div>
                    <div className="text-[11px] text-zinc-200 font-semibold">
                      {calcGpsFailureModal.diagnosis.details.maxFolderSteps} step
                      {calcGpsFailureModal.diagnosis.details.maxFolderSteps === 1 ? "" : "s"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-zinc-900/80 border border-zinc-800 px-2 py-1.5">
                    <div className="text-[9px] uppercase text-zinc-500">Geotagged</div>
                    <div className="text-[11px] text-zinc-200 font-semibold">
                      {calcGpsFailureModal.diagnosis.details.donorCount.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/50">
                <button
                  type="button"
                  onClick={() => setCalcGpsFailureModal(null)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer transition-colors"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalcGpsFailureModal(null);
                    requestOpenCalculatedGpsSettings();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-black text-xs font-bold cursor-pointer transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Open GPS Settings</span>
                </button>
              </div>
            </div>
          </div>,
          portalTarget,
        )}
    </div>
  );
  };

  const mainSurface = renderSurface({
    id: "main",
    win: window,
    hudEpoch: hudEpochs.main,
    isFullscreen,
    isFullWindow,
    isFullViewport,
    shouldAutoHideControls,
    shouldHideCursor,
    viewportSize,
    viewportEl: videoViewportRef.current,
    bounds: {
      clock: clockBounds,
      ageClock: ageClockBounds,
      stopwatch: stopwatchBounds,
      growthChart: growthChartBounds,
      fpsHud: fpsHudBounds,
      caption: captionBounds,
      resourceMonitor: resourceMonitorBounds,
    },
    setBounds: {
      clock: setClockBounds,
      ageClock: setAgeClockBounds,
      stopwatch: setStopwatchBounds,
      growthChart: setGrowthChartBounds,
      fpsHud: setFpsHudBounds,
      caption: setCaptionBounds,
      resourceMonitor: setResourceMonitorBounds,
    },
  });

  if (!undockedPopup) return mainSurface;

  const popupControlsHidden =
    isPlayerLocked ||
    (!isScrubBarPinned &&
      !isPopupAwake &&
      !(interactionSurface === "popup" &&
        (hasActivePlayerMenu || scrubState !== null || isDraggingLowerPanel || activeGripResize !== null)));

  return (
    <>
      {mainSurface}
      {createPortal(
        <SurfaceWindowContext.Provider value={undockedPopup.win}>
          {renderSurface({
            id: "popup",
            win: undockedPopup.win,
            hudEpoch: hudEpochs.popup,
            isFullscreen: popupFullscreen,
            isFullWindow: popupMaximized,
            isFullViewport: popupFullViewport,
            shouldAutoHideControls: popupControlsHidden,
            shouldHideCursor: popupControlsHidden && !isPlayerLocked,
            viewportSize: popupViewportSize,
            viewportEl: popupViewportEl,
            bounds: popupBounds,
            setBounds: popupBoundsSetters,
          })}
        </SurfaceWindowContext.Provider>,
        undockedPopup.host,
      )}
    </>
  );
}
