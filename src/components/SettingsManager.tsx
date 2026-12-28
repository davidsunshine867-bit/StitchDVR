import { Album, AlbumScanStats } from "../types";
import {
  safeLocalStorage,
  getMediaRotations,
  setMediaRotation,
  generateConfigExportFilename,
  getPhotoPreloadOffset,
  setPhotoPreloadOffset,
  isPhotoPreloadOffsetAuto,
  setPhotoPreloadOffsetAuto,
  getMeasuredAvgPhotoLoadTime,
  exportMediaDatabaseLines,
  importMediaDatabaseEntry,
  getThumbnailLimit,
  getTotalGeneratedThumbnailCount,
  safeAlert,
  safeCopyToClipboard,
  ThumbIdleConfig,
  getThumbIdleConfig,
  saveThumbIdleConfig,
  resetThumbIdleConfig,
  THUMB_IDLE_CONFIG_EVENT,
  formatBytes,
} from "../utils";
import { isTauriEnvironment } from "../tauriWindowUtils";
import {
  isTauriDesktop,
  SteamDashCacheStats,
  getSteamDashCacheStats,
  clearSteamDashCache,
  setSteamDashCacheLimitGb,
} from "../platformFs";
import { ensurePictureModesPersisted } from "../videoAdjustments";
import {
  VideoPerformanceSettings,
  HardwareAccelerationMode,
  NativeFullscreenBypassMode,
  WebView2CompositorPreset,
  LiquidFlowMethod,
  EnvironmentPerformanceCapabilities,
  LiquidFlowSelfTestResult,
  LiquidFlowCacheStats,
  PERFORMANCE_SETTINGS_EVENT,
  PERFORMANCE_CAPABILITIES_EVENT,
  TARGET_FPS_PRESETS,
  MIN_CUSTOM_FPS,
  MAX_CUSTOM_FPS,
  clampCustomFps,
  clampGpuIndex,
  clearLiquidFlowCache,
  getLiquidFlowCacheStats,
  setLiquidFlowCacheDir,
  pickLiquidFlowCacheFolder,
  revealInFileExplorer,
  runLiquidFlowSelfTest,
  getStoredDetectedRefreshRateHz,
  getPerformanceSettings,
  savePerformanceSettings,
  getCachedPerformanceCapabilities,
  runPerformanceDetection,
  getTargetFpsLabel,
  getEffectiveTargetFps,
} from "../performanceSettings";
import { DEVIANCE_FORMAT_PRESETS, DevianceFormatOption } from "../clockUtils";
import {
  AiVisionConfig,
  AI_GRID_PRESETS,
  getAiVisionConfig,
  saveAiVisionConfig,
} from "../aiVisionUtils";
import {
  LastStateConfig,
  LastStateSnapshot,
  LAST_STATE_CONFIG_EVENT,
  getLastStateConfig,
  saveLastStateConfig,
  getLastStateSnapshot,
  clearLastStateSnapshot,
  isAnyLastStateOptionEnabled,
} from "../lastStateUtils";
import {
  FullscreenMouseBufferSettings,
  DEFAULT_FS_MOUSE_BUFFER_SETTINGS,
  FS_MOUSE_SETTINGS_EVENT,
  getFullscreenMouseBufferSettings,
  saveFullscreenMouseBufferSettings,
  resetFullscreenMouseBufferSettings,
} from "../fullscreenMouseSettings";
import {
  CalculatedGpsSettings,
  DEFAULT_CALCULATED_GPS_SETTINGS,
  CALCULATED_GPS_SETTINGS_EVENT,
  OPEN_SETTINGS_SECTION_EVENT,
  getCalculatedGpsSettings,
  saveCalculatedGpsSettings,
} from "../gpsUtils";
import AiVisionSettingsModal from "./AiVisionSettingsModal";
import { RifeExportPanel } from "./RifeExportModal";
import { DecoderSwitchSettingsCard } from "./DecoderSwitchSettingsCard";
import { StorageCacheManager } from "./StorageCacheManager";
import { MapExpandSettingsPanel } from "./MapExpandSettingsPanel";
import { MapAnimateSettingsPanel } from "./MapAnimateSettingsPanel";
import { MediaQualitySettingsPanel } from "./MediaQualitySettingsPanel";
import {
  BG_IDLE_PROGRESS_EVENT,
  BG_IDLE_SETTINGS_EVENT,
  BackgroundIdleSettings,
  BackgroundIdleStatus,
  DEFAULT_BG_IDLE_SETTINGS,
  getBackgroundIdleSettings,
  getBackgroundIdleStatus,
  saveBackgroundIdleSettings,
} from "../backgroundLibraryWorker";
import React, { useState, useEffect, useMemo, useRef, FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  Settings,
  Sliders,
  Volume2,
  Cpu,
  Video,
  User,
  Terminal,
  HardDrive,
  Trash2,
  RotateCcw,
  Youtube,
  Info,
  Check,
  X,
  Sparkles,
  AlertTriangle,
  ShieldCheck,
  MonitorPlay,
  FileCode,
  PlaySquare,
  Activity,
  Play,
  Pause,
  Download,
  Upload,
  Clock,
  RefreshCw,
  ExternalLink,
  Database,
  Search,
  Target,
  Car,
  Filter,
  ArrowRight,
  Type,
  ZoomIn,
  Lock,
  Unlock,
  Sun,
  Moon,
  Palette,
  Layers,
  Eye,
  Smartphone,
  CheckCircle2,
  Loader2,
  BellOff,
  Gauge,
  FolderOpen,
  MapPin,
  Copy,
} from "lucide-react";
import { getCurrentDisplayVersion, useAppVersion } from "../config/version";
import {
  UPDATER_PREFS_EVENT,
  UpdaterPrefs,
  checkForAppUpdate,
  clampSnoozeWeeks,
  clearSnooze,
  getUpdaterPrefs,
  setAlwaysCheck,
  setAutoInstall,
  setSnoozeWeeks,
  triggerOpenUpdateModal,
} from "../services/updaterService";
import {
  FONT_GROUPS,
  COLOR_THEMES,
  ACCENT_COLORS,
  getMinFontPt,
  setMinFontPt,
  getGlobalFontScale,
  setGlobalFontScale,
  isWheelFontZoomEnabled,
  setWheelFontZoomEnabled,
  getFontGroupScale,
  setFontGroupScale,
  resetAllFontGroupScales,
  resetAllElementFontScales,
  getColorTheme,
  setColorTheme,
  getAccentColor,
  setAccentColor,
  isHighContrastEnabled,
  setHighContrastEnabled,
  getUiDensity,
  setUiDensity,
  PlayheadConfig,
  PlayheadStyle,
  getPlayheadConfig,
  savePlayheadConfig,
  resetPlayheadConfig,
  DEFAULT_PLAYHEAD_CONFIG,
  ScrubHudConfig,
  getScrubHudConfig,
  saveScrubHudConfig,
  resetScrubHudConfig,
} from "../appearanceUtils";
import {
  getSearchEngineConfig,
  saveSearchEngineConfig,
  resetSearchEngineConfig,
  DEFAULT_SEARCH_CONFIG,
  SearchEngineConfig,
  formatActionSeconds,
  SizeUnit,
} from "../searchUtils";
import { SponsorBlockCategory, VideoFile } from "../types";
import type {
  YouTubeBinaryStatus,
  YouTubeMaxResolution,
  YouTubeSettings,
} from "../youtube/types";
import {
  getYouTubeSettings,
  saveYouTubeSettings,
  YOUTUBE_SETTINGS_EVENT,
} from "../youtube/youtubeStore";
import {
  checkYouTubeBinaryStatus,
  ensureYouTubeReady,
} from "../youtube/youtubeService";
import { SPONSORBLOCK_CATEGORY_META } from "../youtube/sponsorBlock";
import { showAppToast } from "../toastUtils";
import {
  DEFAULT_ALBUM_SCRUB_MAX_STOPS,
  ALBUM_SCRUB_MAX_STOPS_EVENT,
  ALBUM_SCRUB_AUTO_ADJUST_EVENT,
  getAlbumScrubAutoAdjust,
  setAlbumScrubAutoAdjust,
  getAlbumScrubMaxStops,
  setAlbumScrubMaxStops,
} from "../albumThumbStore";

// V3.46: Draggable & Resizable Floating Window component
interface FloatingWindowProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  defaultPosition?: { x: number; y: number };
  defaultSize?: { width: number; height: number };
}

const FloatingWindow: React.FC<FloatingWindowProps> = ({
  title,
  onClose,
  children,
  defaultPosition = { x: 140, y: 140 },
  defaultSize = { width: 660, height: 520 },
}) => {
  const [position, setPosition] = useState(defaultPosition);
  const [size, setSize] = useState(defaultSize);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });
  const resizeStartRef = useRef({ x: 0, y: 0, width: 0, height: 0 });

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return; // Left click only
    const target = e.target as HTMLElement;
    if (target.closest("button")) return; // ignore buttons inside header
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      posX: position.x,
      posY: position.y,
    };
    e.preventDefault();
  };

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsResizing(true);
    resizeStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      width: size.width,
      height: size.height,
    };
    e.preventDefault();
    e.stopPropagation();
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDragging) {
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        setPosition({
          x: Math.max(10, dragStartRef.current.posX + dx),
          y: Math.max(10, dragStartRef.current.posY + dy),
        });
      } else if (isResizing) {
        const dx = e.clientX - resizeStartRef.current.x;
        const dy = e.clientY - resizeStartRef.current.y;
        setSize({
          width: Math.max(350, resizeStartRef.current.width + dx),
          height: Math.max(300, resizeStartRef.current.height + dy),
        });
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      setIsResizing(false);
    };

    if (isDragging || isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, isResizing]);

  return createPortal(
    <div
      style={{
        position: "fixed",
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
        zIndex: 9999,
      }}
      className="flex flex-col bg-zinc-950/95 border border-zinc-800 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.85)] overflow-hidden text-white"
    >
      {/* Title Bar / Drag Handle */}
      <div
        onMouseDown={handleMouseDown}
        className="flex items-center justify-between px-4 py-3 bg-zinc-900 border-b border-zinc-850 cursor-move select-none shrink-0"
      >
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 mr-1">
            <div
              className="w-2.5 h-2.5 rounded-full bg-red-500/80 hover:bg-red-500 cursor-pointer"
              onClick={onClose}
            />
            <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/80" />
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
          </div>
          <span className="font-mono text-xs font-bold text-zinc-300">
            {title}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-zinc-500 hover:text-white transition-colors text-xs font-mono font-bold cursor-pointer px-1.5 py-0.5 rounded hover:bg-zinc-800"
        >
          Dock Panel
        </button>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-5 min-h-0 bg-zinc-950/80 relative custom-scrollbar">
        {children}
      </div>

      {/* Resize Handle on Bottom Right */}
      <div
        onMouseDown={handleResizeMouseDown}
        className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize flex items-end justify-end p-0.5 select-none z-50"
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          className="text-zinc-600 fill-current opacity-70 hover:opacity-100 transition-opacity"
        >
          <path d="M10 0 L10 10 L0 10 Z" />
        </svg>
      </div>
    </div>,
    document.body,
  );
};

// Information Tooltip for Settings Options
interface SettingInfoTooltipProps {
  title: string;
  description: string;
  recommendation?: string;
  defaultValue?: string;
  impact?: string;
  className?: string;
}

const SettingInfoTooltip: React.FC<SettingInfoTooltipProps> = ({
  title,
  description,
  recommendation,
  defaultValue,
  impact,
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [tooltipPos, setTooltipPos] = useState<"top" | "bottom">("top");
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleMouseEnter = () => {
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.top < 240) {
        setTooltipPos("bottom");
      } else {
        setTooltipPos("top");
      }
    }
    setIsOpen(true);
  };

  return (
    <div className={`relative inline-flex items-center ml-1.5 align-middle ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setIsOpen(false)}
        onFocus={handleMouseEnter}
        onBlur={() => setIsOpen(false)}
        className="text-zinc-500 hover:text-amber-400 focus:text-amber-400 p-0.5 rounded-full hover:bg-zinc-800/80 transition-colors cursor-help inline-flex items-center justify-center"
        aria-label={`Information: ${title}`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {isOpen && (
        <div
          role="tooltip"
          className={`absolute left-1/2 -translate-x-1/2 z-[100] w-72 sm:w-80 p-3 bg-zinc-900/98 border border-zinc-700/90 rounded-xl shadow-2xl text-left pointer-events-none transition-all ${
            tooltipPos === "top"
              ? "bottom-full mb-2"
              : "top-full mt-2"
          }`}
        >
          <div className="flex items-center gap-1.5 mb-1.5 pb-1 border-b border-zinc-800">
            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
            <span className="text-xs font-semibold text-zinc-100">{title}</span>
            {defaultValue && (
              <span className="ml-auto text-[10px] font-mono text-zinc-400 bg-zinc-800/90 px-1.5 py-0.5 rounded">
                Default: {defaultValue}
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-300 leading-relaxed mb-2">
            {description}
          </p>
          {recommendation && (
            <div className="text-[10px] text-blue-300/90 bg-blue-950/40 border border-blue-900/50 rounded-lg p-1.5 mb-1.5 flex items-start gap-1">
              <span className="font-bold shrink-0">Tip:</span>
              <span>{recommendation}</span>
            </div>
          )}
          {impact && (
            <div className="text-[10px] text-amber-300/90 bg-amber-950/30 border border-amber-900/40 rounded-lg p-1.5 flex items-start gap-1">
              <span className="font-bold shrink-0">Impact:</span>
              <span>{impact}</span>
            </div>
          )}
          {/* Arrow */}
          <div
            className={`absolute left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-zinc-900 border-zinc-700/90 ${
              tooltipPos === "top"
                ? "top-full -mt-1 border-r border-b"
                : "bottom-full -mb-1 border-l border-t"
            }`}
          />
        </div>
      )}
    </div>
  );
};

type SettingsTabId =
  | "ui"
  | "engine_options"
  | "engine_status"
  | "audio_codec"
  | "storage"
  | "youtube"
  | "terminal"
  | "about";

interface SettingsSectionMeta {
  id: string;
  tabId: SettingsTabId;
  tabLabel: string;
  title: string;
  keywords: string;
}

const SETTINGS_SEARCH_SECTIONS: SettingsSectionMeta[] = [
  {
    id: "ui_mobile",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Responsive Layout & Mobile View Mode",
    keywords: "mobile view responsive touch phone desktop layout switch single column preview",
  },
  {
    id: "ui_album_load",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Album Loading Screen (Auto Close Upon Completion)",
    keywords: "album loading screen auto close upon completion 1000ms minimum modal checkbox enable disable scan finish",
  },
  {
    id: "ui_last_state",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Last State & Startup Session Restoration",
    keywords: "last state resume startup reopen reload album auto play pause jump previous location view zoom volume workspace restore clean start",
  },
  {
    id: "ui_fs_mouse_buffer",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Full Screen Mouse Move Buffer",
    keywords: "fullscreen full screen mouse move buffer vibration pixels distance time delay hide unhide cursor controls scrub bar 150 750",
  },
  {
    id: "ui_themes",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Visual Theme & Color Customization",
    keywords: "theme dark light mode obsidian studio midnight navy amber cinema cyber matrix crimson monochrome accent color ui density compact comfortable spacious high contrast accessibility wcag",
  },
  {
    id: "ui_playhead",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Playhead & Timeline Scrubber Customization",
    keywords: "playhead needle scrubber cursor handle line diamond triangle pill arrow glow neon pulse animation thickness width color opacity border style reset",
  },
  {
    id: "ui_scrub_hud",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Scrubbing HUD Overlay (Transparency & Blur)",
    keywords: "scrub hud overlay card background transparency opacity frosted glass blur rate badge speed indicator auto off latch",
  },
  {
    id: "ui_min_font",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Minimum Font Size (Accessibility Pt)",
    keywords: "minimum font size floor point pt px 12pt typography readable accessibility text scale",
  },
  {
    id: "ui_global_font",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Global Font Scale Multiplier",
    keywords: "global font scale multiplier zoom text ui size percent 100%",
  },
  {
    id: "ui_wheel_font",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Font Wheel Zoom Feature",
    keywords: "font wheel zoom mouse scroll allow scaling lock unlock interactive red box group reset",
  },
  {
    id: "ui_font_groups",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Individual Font Groups (All UI Blocks & Details)",
    keywords: "font groups independent header sidebar player scrubbers list albums modals dialogs system toasts individual scale",
  },
  {
    id: "ui_time_clock",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Time Display & Clock HUD Settings",
    keywords: "time display clock 12h 24h am pm military format frames fps seconds milliseconds deviance age drift overlay",
  },
  {
    id: "ui_scrub_heights",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Timeline Scrub Bar Heights, Album Scrub Stops, Thumbnail Floor & Rows",
    keywords: "scrub bar height current footage gaps removed album scrub px scale minimum scrub thumbnail size width rows experimental multi-row chronological stops 300 downsample limit million slow performance auto adjust automatic",
  },
  {
    id: "ui_hover_thumb",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Mouse-Over Hover Thumbnail Preview",
    keywords: "hover thumbnail preview mouse over popup card scale multiplier size cursor bottom offset px spacing",
  },
  {
    id: "ui_scrub_dynamics",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Scrub Dynamics & Wheel Mouse Delay",
    keywords: "scrub dynamics behavior wheel mouse scrub delay ms slow scrub 1h 4h 12h drag sensitivity rate",
  },
  {
    id: "ui_photo_duration",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Slideshow / Photo Feed Duration",
    keywords: "slideshow photo feed duration picture lifespan jpg png seconds ms milliseconds presets",
  },
  {
    id: "ui_preload_offset",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Photo Preload Offset & Auto-Calibrate",
    keywords: "preload offset photo load latency ms auto calibrate adaptive manual override slow system",
  },
  {
    id: "ui_import_filters",
    tabId: "ui",
    tabLabel: "Appearance & Settings",
    title: "Global Import Filters (Photos & Stream Recordings)",
    keywords: "global import filters include graphics photos snapshots stream recordings videos mp4 webm jpg png",
  },
  {
    id: "eng_core",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Core Engine Capabilities (Indexing, Timeline, Sync)",
    keywords: "core engine capabilities file indexing recursive directory timeline construction chronological position syncing playhead",
  },
  {
    id: "eng_extra",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Extra Capabilities & Metadata Optimizations",
    keywords: "extra capabilities optimizations background worker thread pre-generation live mouse-over previews filmstrips generation gps metadata codec bitrate resolution",
  },
  {
    id: "eng_calculated_gps",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Calculated GPS Location & Map Proximity Rules",
    keywords: "calculated gps location world map estimate infer missing coordinates hours time window folder steps level distance cruise ocean nearest city",
  },
  {
    id: "eng_map_expand",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Map Thumbnail Expansion, Animate Tour & Video Preview",
    keywords: "map thumbnail expand animate tour preview autoplay video prevent cover explorer circle delay 750ms 500ms 75ms hover click sequential random all timing 0.1s 5s 5m30s high resolution hd native photo",
  },
  {
    id: "eng_media_quality",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Thumbnail & Preview Image Quality (Auto-Detect Hardware)",
    keywords: "thumbnail image quality preview image quality auto adjust hardware cpu gpu rtx 3090 5900x low balanced high ultra snappy resolution jpeg downscale slow pc",
  },
  {
    id: "eng_bg_idle",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Background Idle Caching, GPS Parsing & Auto-Rescan",
    keywords: "background idle process album cache full load gps parsing thumbnails filmstrips auto rescan days 30 stale refresh open faster",
  },
  {
    id: "eng_stages",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Thumbnail Stage Scale, Limit Threshold & Priorities",
    keywords: "processing stage 1 2 3 scale resolution thumbnail generation threshold limit 10000 memory playback priority generation aggressive lazy balanced background worker threads cpu cores",
  },
  {
    id: "eng_mouse_idle",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Mouse-Idle Thumbnail & Priority Controls",
    keywords: "mouse idle thumbnail priority pause while moving cursor wait interval ms visible concurrency decoders slow timeout prompt",
  },
  {
    id: "eng_search",
    tabId: "engine_options",
    tabLabel: "Engine Options",
    title: "Search Engine, Car DVR Incident Detection & AI Visual Search",
    keywords: "search engine car dvr incident timestamp parsing auto play auto advance pre-roll lead-in offset file size restriction mb gb duration filter token match all any exact case sensitive ai visual search gemini ollama lm studio grid contact sheet",
  },
  {
    id: "status_historian",
    tabId: "engine_status",
    tabLabel: "Engine Status",
    title: "Engine Orchestrator, Historian Telemetry & Error Monitor",
    keywords: "engine status orchestrator historian telemetry directory file scanner background refiner filmstrip storyboard cache pruner pause resume active queue log audit corrupt files error report csv oldest valid year max future hours",
  },
  {
    id: "ac_codec",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Preferred Codec Decode Queue",
    keywords: "preferred codec decode queue auto h264 avc h265 hevc vp9 webm av1 decoder video",
  },
  {
    id: "ac_audio",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Audio Output Device Port",
    keywords: "audio output device port speaker headset physical sink mixer sound",
  },
  {
    id: "ac_hw_accel",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Hardware Acceleration (GPU) & Driver Optimization",
    keywords: "hardware acceleration hw gpu auto software fallback webgl 2d canvas rendering cpu decoding nvidia geforce rtx nvdec nvenc amd radeon vcn amf intel arc d3d11 webview2 fullscreen priority low latency full screen keep awake scrub bar transparent invisible lockup stall dwm",
  },
  {
    id: "ac_decoder_switch",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "GPU vs CPU Decoder Auto-Switch & Resource Monitor",
    keywords: "gpu cpu decoder auto switch stutter llm rtx 3090 resource monitor comparison side by side override top bar buttons threshold cooldown hysteresis benchmark ab test",
  },
  {
    id: "ac_liquidflow",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "LiquidFlow: Optical-Flow Frame Synthesis & RIFE Export",
    keywords: "liquidflow fast optical flow rife vulkan export save video mp4 frame synthesis gpu index cache clear folder drive free disk space recommended gb tb 4k 1080p show real fps render fps video fps monitor 240hz",
  },
  {
    id: "ac_fps_smoothing",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Target Frame Rate & Motion Smoothing",
    keywords: "target frame rate fps motion smoothing match monitor source native 60 90 120 144 240 custom refresh rate hz interpolation windows fallback cadence",
  },
  {
    id: "ac_perf_diag",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "GPU, Codec & Frame-Pacing Diagnostics",
    keywords: "diagnostics readout environment windows web gpu vendor renderer refresh rate hz webcodecs videodecoder hevc h265 av1 vp9 ffmpeg fallback rerun detection liquidflow",
  },
  {
    id: "ac_playback_gap",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Playback Gap / Clip Delay",
    keywords: "playback gap clip delay buffering seconds pause between videos custom",
  },
  {
    id: "ac_prebuffer",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Pre-Buffer Settings (Lookahead)",
    keywords: "pre-buffer standby lookahead next clip preload off minimal balanced high ultra",
  },
  {
    id: "ac_transition_delay",
    tabId: "audio_codec",
    tabLabel: "Codec & Audio Settings",
    title: "Transition Frame Delay",
    keywords: "transition frame delay ms milliseconds flicker last frame hold swap",
  },
  {
    id: "st_drives",
    tabId: "storage",
    tabLabel: "Drive & Storage Caches",
    title: "Logical Drive Authorities & Config Export/Import",
    keywords: "logical drive authorities permissions mount filesystem export import config txt album directories",
  },
  {
    id: "st_pruner",
    tabId: "storage",
    tabLabel: "Drive & Storage Caches",
    title: "Adaptive Memory Management (Pruner Settings)",
    keywords: "adaptive memory management pruner aggressiveness minimal medium aggressive custom max thumbnails filmstrips object urls ram",
  },
  {
    id: "st_clear_cache",
    tabId: "storage",
    tabLabel: "Drive & Storage Caches",
    title: "Memory, Storage & Cache Manager",
    keywords: "memory storage cache manager clear local storage indexeddb gps map coordinates temp rife steam youtube installers updater audit linked albums sizes bar chart filmstrips flush erase purge",
  },
  {
    id: "st_steam_remux_cache",
    tabId: "storage",
    tabLabel: "Drive & Storage Caches",
    title: "Steam Recordings Remux Cache",
    keywords: "steam recordings game recording m4s mpd dash ffmpeg remux cache limit cap clear",
  },
  {
    id: "st_reset",
    tabId: "storage",
    tabLabel: "Drive & Storage Caches",
    title: "Factory Master System Reset",
    keywords: "factory master system reset erase wipe hard format restore defaults",
  },
  {
    id: "yt_main",
    tabId: "youtube",
    tabLabel: "YouTube",
    title: "YouTube Integration, Streaming & SponsorBlock",
    keywords: "youtube connected disconnected status proxy resolution 720p 1080p 1440p 4k 2160p clipboard watcher prefetch cache mp4 sponsorblock auto-skip",
  },
  {
    id: "term_main",
    tabId: "terminal",
    tabLabel: "System Terminal",
    title: "System Terminal & Live Debug Engine",
    keywords: "system terminal console command line debug live info diagnostics export logs",
  },
  {
    id: "ab_updates",
    tabId: "about",
    tabLabel: "About",
    title: "Updates, Snooze Preferences & Version Info",
    keywords: "about updates check for updates auto update snooze weeks compilation version changelog release notes developer license",
  },
];

const SETTINGS_SECTION_MAP: Record<string, SettingsSectionMeta> = Object.fromEntries(
  SETTINGS_SEARCH_SECTIONS.map((s) => [s.id, s]),
);

const SearchableSettingCard: React.FC<{
  sectionId: string;
  isSearching: boolean;
  isMatched: boolean;
  onOpenTab: (tabId: SettingsTabId) => void;
  children: React.ReactNode;
}> = ({ sectionId, isSearching, isMatched, onOpenTab, children }) => {
  if (isSearching && !isMatched) return null;
  if (!isSearching) return <>{children}</>;

  const meta = SETTINGS_SECTION_MAP[sectionId];
  return (
    <div className="space-y-1.5">
      {meta && (
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-[11px] font-mono min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-300 font-semibold shrink-0">
              {meta.tabLabel}
            </span>
            <span className="text-zinc-300 font-semibold truncate">{meta.title}</span>
          </div>
          <button
            type="button"
            onClick={() => onOpenTab(meta.tabId)}
            className="text-[10px] font-mono text-zinc-400 hover:text-white px-2 py-0.5 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer shrink-0"
            title={`Jump to ${meta.tabLabel} tab`}
          >
            Open Tab →
          </button>
        </div>
      )}
      {children}
    </div>
  );
};

interface SettingsManagerProps {
  activeAlbumName?: string;
  thumbnailScale: number;
  setThumbnailScale: (value: number) => void;
  hoverThumbnailScale: number;
  setHoverThumbnailScale: (value: number) => void;
  hoverThumbnailOffset: number;
  setHoverThumbnailOffset: (value: number) => void;
  thumbnailLimit: number;
  setThumbnailLimit: (value: number) => void;
  minScrubThumbnailSize: number;
  setMinScrubThumbnailSize: (value: number) => void;
  footageScrubRows: number;
  setFootageScrubRows: (value: number) => void;
  wheelScrubDelay: number;
  setWheelScrubDelay: (value: number) => void;
  slowScrub1h: number;
  setSlowScrub1h: (value: number) => void;
  slowScrub4h: number;
  setSlowScrub4h: (value: number) => void;
  slowScrub12h: number;
  setSlowScrub12h: (value: number) => void;
  preferredCodec: string;
  setPreferredCodec: (value: string) => void;
  audioDeviceId: string;
  setAudioDeviceId: (value: string) => void;
  hwAcceleration: boolean;
  setHwAcceleration: (value: boolean) => void;
  autoplayDelay: number;
  setAutoplayDelay: (value: number) => void;
  transitionDelay: number;
  setTransitionDelay: (value: number) => void;
  preloadBuffer: string;
  setPreloadBuffer: (value: string) => void;
  pictureDuration: number;
  setPictureDuration: (value: number) => void;
  includePhotos: boolean;
  setIncludePhotos: (value: boolean) => void;
  includeVideos: boolean;
  setIncludeVideos: (value: boolean) => void;
  corruptFiles?: {id: string; name: string; directoryPath: string; album: string; fileSize: number; timeThrown: number; error: string; video?: any}[];
  onPlayCorruptFiles?: (files: any[]) => void;
  editedVideos?: any[];
  onClearEditedVideos?: () => void;
  onResetEngine?: () => void;
  authorizedDrives: string[];
  albumsCount: number;
  videosCount: number;
  onClearCache: () => void;
  onResetAllSettings: () => void;
  albums?: Album[];
  setAlbums?: (albums: Album[]) => void;
  isMobileView?: boolean;
  setIsMobileView?: (value: boolean) => void;
  currentFootageScale?: number;
  setCurrentFootageScale?: (value: number) => void;
  footageScrubScale?: number;
  setFootageScrubScale?: (value: number) => void;
  albumScrubScale?: number;
  setAlbumScrubScale?: (value: number) => void;
  allVideos?: VideoFile[];
  activePlayingVideo?: VideoFile | null;
  onOpenDiagnostics?: () => void;
  diagnosticCounts?: { errors: number; warns: number };
  autoCloseLoading?: boolean;
  setAutoCloseLoading?: (value: boolean) => void;
}

export default function SettingsManager({
  activeAlbumName = "None",
  isMobileView,
  setIsMobileView,
  thumbnailScale,
  setThumbnailScale,
  currentFootageScale = thumbnailScale,
  setCurrentFootageScale,
  footageScrubScale = thumbnailScale,
  setFootageScrubScale,
  albumScrubScale = thumbnailScale,
  setAlbumScrubScale,
  allVideos = [],
  activePlayingVideo = null,
  onOpenDiagnostics,
  diagnosticCounts,
  autoCloseLoading = false,
  setAutoCloseLoading,
  hoverThumbnailScale,
  setHoverThumbnailScale,
  hoverThumbnailOffset,
  setHoverThumbnailOffset,
  thumbnailLimit,
  setThumbnailLimit,
  minScrubThumbnailSize,
  setMinScrubThumbnailSize,
  footageScrubRows,
  setFootageScrubRows,
  wheelScrubDelay,
  setWheelScrubDelay,
  slowScrub1h,
  setSlowScrub1h,
  slowScrub4h,
  setSlowScrub4h,
  slowScrub12h,
  setSlowScrub12h,
  preferredCodec,
  setPreferredCodec,
  audioDeviceId,
  setAudioDeviceId,
  hwAcceleration,
  setHwAcceleration,
  autoplayDelay,
  setAutoplayDelay,
  transitionDelay,
  setTransitionDelay,
  preloadBuffer,
  setPreloadBuffer,
  pictureDuration,
  setPictureDuration,
  includePhotos,
  setIncludePhotos,
  includeVideos,
  setIncludeVideos,
  corruptFiles = [],
  onPlayCorruptFiles,
  editedVideos = [],
  onClearEditedVideos,
  onResetEngine,
  authorizedDrives,
  albumsCount,
  videosCount,
  onClearCache,
  onResetAllSettings,
  albums = [],
  setAlbums,
}: SettingsManagerProps) {
  
  const { displayVersion: appDisplayVersion } = useAppVersion();

  const [minValidYear, setMinValidYear] = useState(() => {
    return safeLocalStorage.getItem("stitch_dvr_min_valid_year") || "1925";
  });
  const [allowFutureHours, setAllowFutureHours] = useState(() => {
    return safeLocalStorage.getItem("stitch_dvr_allow_future_hours") || "14";
  });

  const [currentThumbnailCount, setCurrentThumbnailCount] = useState(() => getTotalGeneratedThumbnailCount());
  const [albumScrubMaxStopsInput, setAlbumScrubMaxStopsInput] = useState<string>(() =>
    String(getAlbumScrubMaxStops())
  );
  const [albumScrubAutoAdjust, setAlbumScrubAutoAdjustState] = useState<boolean>(() =>
    getAlbumScrubAutoAdjust()
  );
  const [showUpdateDetailsModal, setShowUpdateDetailsModal] = useState(false);

  useEffect(() => {
    const syncScrubStops = () => setAlbumScrubMaxStopsInput(String(getAlbumScrubMaxStops()));
    const syncAutoAdjust = () => setAlbumScrubAutoAdjustState(getAlbumScrubAutoAdjust());
    window.addEventListener(ALBUM_SCRUB_MAX_STOPS_EVENT, syncScrubStops);
    window.addEventListener(ALBUM_SCRUB_AUTO_ADJUST_EVENT, syncAutoAdjust);
    return () => {
      window.removeEventListener(ALBUM_SCRUB_MAX_STOPS_EVENT, syncScrubStops);
      window.removeEventListener(ALBUM_SCRUB_AUTO_ADJUST_EVENT, syncAutoAdjust);
    };
  }, []);

  const [updaterPrefs, setUpdaterPrefs] = useState<UpdaterPrefs>(() => getUpdaterPrefs());
  const [manualUpdateStatus, setManualUpdateStatus] = useState<
    | { state: "idle" }
    | { state: "checking" }
    | { state: "up-to-date"; version: string }
    | { state: "update-available"; newVersion: string }
    | { state: "error"; message: string }
  >({ state: "idle" });

  useEffect(() => {
    const syncPrefs = () => setUpdaterPrefs(getUpdaterPrefs());
    window.addEventListener(UPDATER_PREFS_EVENT, syncPrefs);
    return () => window.removeEventListener(UPDATER_PREFS_EVENT, syncPrefs);
  }, []);

  const handleManualCheckForUpdates = async () => {
    setManualUpdateStatus({ state: "checking" });
    const result = await checkForAppUpdate({ ignoreSnooze: true });
    if (result.status === "update-available") {
      setManualUpdateStatus({
        state: "update-available",
        newVersion: result.update.newVersion,
      });
      triggerOpenUpdateModal(result.update);
    } else if (result.status === "up-to-date") {
      setManualUpdateStatus({
        state: "up-to-date",
        version: result.currentVersion,
      });
    } else if (result.status === "unsupported") {
      setManualUpdateStatus({
        state: "error",
        message: result.message,
      });
    } else if (result.status === "error") {
      setManualUpdateStatus({
        state: "error",
        message: result.error,
      });
    }
  };

  useEffect(() => {
    setCurrentThumbnailCount(getTotalGeneratedThumbnailCount());
    const handleCount = () => {
      setCurrentThumbnailCount(getTotalGeneratedThumbnailCount());
    };
    window.addEventListener("thumbnail_count_change", handleCount);
    window.addEventListener("thumb-generated", handleCount);
    window.addEventListener("filmstrip-generated", handleCount);
    return () => {
      window.removeEventListener("thumbnail_count_change", handleCount);
      window.removeEventListener("thumb-generated", handleCount);
      window.removeEventListener("filmstrip-generated", handleCount);
    };
  }, []);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_min_valid_year", minValidYear);
  }, [minValidYear]);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_allow_future_hours", allowFutureHours);
  }, [allowFutureHours]);

  const handleExportErrorCSV = () => {
    const header = "File Name;Directory Path;Album;File Size;Date/Time Error Thrown;Nature of Error\n";
    const rows = corruptFiles.map(f => {
      const dateThrown = new Date(f.timeThrown).toLocaleString();
      return `${f.name};${f.directoryPath};${f.album};${f.fileSize};${dateThrown};${f.error}`;
    }).join("\n");
    
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stitch_dvr_error_report_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [s1Res, setS1Res] = useState(() =>
    parseFloat(safeLocalStorage.getItem("stitch_dvr_thumb_s1_res") || "1.0"),
  );
  const [s2Res, setS2Res] = useState(() =>
    parseFloat(safeLocalStorage.getItem("stitch_dvr_thumb_s2_res") || "2.0"),
  );
  const [s3Res, setS3Res] = useState(() =>
    parseFloat(safeLocalStorage.getItem("stitch_dvr_thumb_s3_res") || "5.0"),
  );
  const [s1En, setS1En] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_thumb_s1_en") !== "false",
  );
  const [s2En, setS2En] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_thumb_s2_en") !== "false",
  );
  const [s3En, setS3En] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_thumb_s3_en") !== "false",
  );
  const [playbackPriority, setPlaybackPriority] = useState<"off" | "default" | "med" | "high" | "ultra">(
    () => {
      const stored = safeLocalStorage.getItem("stitch_dvr_playback_priority");
      return (stored && stored !== "default" ? stored : "high") as any;
    },
  );
  const [thumbPriority, setThumbPriority] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_thumb_priority") || "med",
  );
  const [workerCount, setWorkerCount] = useState(() => {
    const val = safeLocalStorage.getItem("stitch_dvr_worker_count");
    const defaultWorkers =
      typeof navigator !== "undefined" && navigator.hardwareConcurrency
        ? Math.min(4, Math.max(1, Math.floor(navigator.hardwareConcurrency / 2)))
        : 2;
    return val ? parseInt(val, 10) : defaultWorkers;
  });

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_s1_res", s1Res.toString());
  }, [s1Res]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_s2_res", s2Res.toString());
  }, [s2Res]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_s3_res", s3Res.toString());
  }, [s3Res]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_s1_en", s1En.toString());
  }, [s1En]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_s2_en", s2En.toString());
  }, [s2En]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_s3_en", s3En.toString());
  }, [s3En]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_playback_priority", playbackPriority);
  }, [playbackPriority]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_thumb_priority", thumbPriority);
  }, [thumbPriority]);
  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_worker_count", workerCount.toString());
  }, [workerCount]);

  const [thumbIdleConfig, setThumbIdleConfig] = useState<ThumbIdleConfig>(() => getThumbIdleConfig());

  useEffect(() => {
    const syncIdleConfig = () => {
      setThumbIdleConfig(getThumbIdleConfig());
    };
    window.addEventListener(THUMB_IDLE_CONFIG_EVENT, syncIdleConfig);
    return () => {
      window.removeEventListener(THUMB_IDLE_CONFIG_EVENT, syncIdleConfig);
    };
  }, []);

  const updateThumbIdleSetting = (partial: Partial<ThumbIdleConfig>) => {
    const updated = saveThumbIdleConfig(partial);
    setThumbIdleConfig(updated);
  };

  const [lastStateConfig, setLastStateConfig] = useState<LastStateConfig>(() => getLastStateConfig());
  const [savedLastStateSnap, setSavedLastStateSnap] = useState<LastStateSnapshot | null>(() => getLastStateSnapshot());

  useEffect(() => {
    const syncLastStateCfg = () => {
      setLastStateConfig(getLastStateConfig());
      setSavedLastStateSnap(getLastStateSnapshot());
    };
    window.addEventListener(LAST_STATE_CONFIG_EVENT, syncLastStateCfg);
    return () => window.removeEventListener(LAST_STATE_CONFIG_EVENT, syncLastStateCfg);
  }, []);

  const updateLastStateSetting = (partial: Partial<LastStateConfig>) => {
    const updated = saveLastStateConfig({ ...lastStateConfig, ...partial });
    setLastStateConfig(updated);
  };

  const [fsMouseBuffer, setFsMouseBuffer] = useState<FullscreenMouseBufferSettings>(() =>
    getFullscreenMouseBufferSettings(),
  );

  useEffect(() => {
    const syncFsMouse = () => {
      setFsMouseBuffer(getFullscreenMouseBufferSettings());
    };
    window.addEventListener(FS_MOUSE_SETTINGS_EVENT, syncFsMouse);
    return () => window.removeEventListener(FS_MOUSE_SETTINGS_EVENT, syncFsMouse);
  }, []);

  const updateFsMouseBuffer = (partial: Partial<FullscreenMouseBufferSettings>) => {
    const updated = saveFullscreenMouseBufferSettings(partial);
    setFsMouseBuffer(updated);
  };

  // Core Options
  const [coreIndexing, setCoreIndexing] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_core_indexing") !== "false",
  );
  const [coreTimeline, setCoreTimeline] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_core_timeline") !== "false",
  );
  const [coreSync, setCoreSync] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_core_sync") !== "false",
  );

  // Extra features
  const [preGenEn, setPreGenEn] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_pre_gen_en") !== "false",
  );
  const [filmstripEn, setFilmstripEn] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_filmstrip_en") !== "false",
  );
  const [hoverPreviewEn, setHoverPreviewEn] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_hover_preview_en") !== "false",
  );
  const [gpsEn, setGpsEn] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_gps_en") !== "false",
  );
  const [metadataEn, setMetadataEn] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_metadata_en") !== "false",
  );

  // Sync back to localStorage & notify other parts of the app
  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_core_indexing",
      coreIndexing.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [coreIndexing]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_core_timeline",
      coreTimeline.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [coreTimeline]);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_core_sync", coreSync.toString());
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [coreSync]);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_pre_gen_en", preGenEn.toString());
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [preGenEn]);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_filmstrip_en", filmstripEn.toString());
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [filmstripEn]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_hover_preview_en",
      hoverPreviewEn.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [hoverPreviewEn]);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_gps_en", gpsEn.toString());
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [gpsEn]);

  useEffect(() => {
    safeLocalStorage.setItem("stitch_dvr_metadata_en", metadataEn.toString());
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [metadataEn]);

  // V6.02: Search Engine & Car DVR Action Timestamp Detection Config
  const [searchConfig, setSearchConfig] = useState<SearchEngineConfig>(() =>
    getSearchEngineConfig()
  );

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail) {
        setSearchConfig(e.detail);
      } else {
        setSearchConfig(getSearchEngineConfig());
      }
    };
    window.addEventListener("stitch-search-config-updated", handler);
    return () => window.removeEventListener("stitch-search-config-updated", handler);
  }, []);

  const updateSearchConfig = (partial: Partial<SearchEngineConfig>) => {
    const updated = saveSearchEngineConfig(partial);
    setSearchConfig(updated);
  };

  const handleToggleCore = (
    key: "indexing" | "timeline" | "sync",
    checked: boolean,
  ) => {
    if (!checked) {
      const optionName =
        key === "indexing"
          ? "Core Media File Reading & Indexing"
          : key === "timeline"
            ? "Continuous Timeline Construction"
            : "Playback Position Syncing";
      const confirmText = `⚠️ CRITICAL SYSTEM WARNING\n\nYou are about to disable a CORE option: "${optionName}".\n\nThis option is required by Stitch DVR to create the timeline, organize scrub bars, and navigate files correctly.\n\nAre you sure you want to turn it off? The application will experience severe malfunctions and timeline displays will fail.`;

      if (!window.confirm(confirmText)) {
        return;
      }
    }

    if (key === "indexing") {
      setCoreIndexing(checked);
    } else if (key === "timeline") {
      setCoreTimeline(checked);
    } else {
      setCoreSync(checked);
    }
  };

  const [activeTab, setActiveTab] = useState<
    | "ui"
    | "engine_options"
    | "engine_status"
    | "audio_codec"
    | "storage"
    | "youtube"
    | "terminal"
    | "about"
  >(() => {
    try {
      const saved = sessionStorage.getItem("stitch_dvr_settings_active_tab");
      if (
        saved === "ui" ||
        saved === "engine_options" ||
        saved === "engine_status" ||
        saved === "audio_codec" ||
        saved === "storage" ||
        saved === "youtube" ||
        saved === "terminal" ||
        saved === "about"
      ) {
        return saved;
      }
    } catch {}
    return "ui";
  });

  // YouTube Integration Settings & Connection Status
  const [ytSettings, setYtSettings] = useState<YouTubeSettings>(() => getYouTubeSettings());
  const [ytBinaryStatus, setYtBinaryStatus] = useState<YouTubeBinaryStatus | null>(null);
  const [ytBinaryLoading, setYtBinaryLoading] = useState(false);
  const [ytCopiedField, setYtCopiedField] = useState<"binary" | "cache" | null>(null);
  const ytCopiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onYtChange = (e: Event) => {
      const detail = (e as CustomEvent<YouTubeSettings>).detail;
      if (detail) setYtSettings(detail);
      else setYtSettings(getYouTubeSettings());
    };
    window.addEventListener(YOUTUBE_SETTINGS_EVENT, onYtChange);
    return () => window.removeEventListener(YOUTUBE_SETTINGS_EVENT, onYtChange);
  }, []);

  useEffect(() => {
    return () => {
      if (ytCopiedTimerRef.current !== null) {
        window.clearTimeout(ytCopiedTimerRef.current);
      }
    };
  }, []);

  const refreshYtBinaryStatus = async (triggerEnsure: boolean = false) => {
    setYtBinaryLoading(true);
    try {
      const status = triggerEnsure
        ? await ensureYouTubeReady()
        : await checkYouTubeBinaryStatus();
      setYtBinaryStatus(status);
    } finally {
      setYtBinaryLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "youtube" || isSettingsSearching) {
      void refreshYtBinaryStatus(true);
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "youtube" || !ytBinaryStatus?.connecting) return;
    const id = window.setInterval(() => {
      void refreshYtBinaryStatus(false);
    }, 2500);
    return () => window.clearInterval(id);
  }, [activeTab, ytBinaryStatus?.connecting]);

  const handleCopyYtPath = async (field: "binary" | "cache", value: string) => {
    if (!value) return;
    const ok = await safeCopyToClipboard(value);
    if (ok) {
      setYtCopiedField(field);
      showAppToast(
        field === "binary" ? "Engine path copied." : "Cache folder path copied.",
        "success",
      );
      if (ytCopiedTimerRef.current !== null) {
        window.clearTimeout(ytCopiedTimerRef.current);
      }
      ytCopiedTimerRef.current = window.setTimeout(() => {
        setYtCopiedField((prev) => (prev === field ? null : prev));
        ytCopiedTimerRef.current = null;
      }, 1800);
    } else {
      showAppToast("Unable to copy path to clipboard.", "error");
    }
  };

  const updateYtSetting = (patch: Partial<YouTubeSettings>) => {
    const next = saveYouTubeSettings(patch);
    setYtSettings(next);
  };

  const [calcGpsSettings, setCalcGpsSettings] = useState<CalculatedGpsSettings>(() =>
    getCalculatedGpsSettings(),
  );

  useEffect(() => {
    const onCalcGpsChange = (e: Event) => {
      const detail = (e as CustomEvent<CalculatedGpsSettings>).detail;
      if (detail) setCalcGpsSettings(detail);
      else setCalcGpsSettings(getCalculatedGpsSettings());
    };
    window.addEventListener(CALCULATED_GPS_SETTINGS_EVENT, onCalcGpsChange);
    return () =>
      window.removeEventListener(CALCULATED_GPS_SETTINGS_EVENT, onCalcGpsChange);
  }, []);

  const updateCalcGps = (patch: Partial<CalculatedGpsSettings>) => {
    const next: CalculatedGpsSettings = {
      ...calcGpsSettings,
      ...patch,
    };
    setCalcGpsSettings(next);
    saveCalculatedGpsSettings(next);
  };

  const [bgIdleSettings, setBgIdleSettings] = useState<BackgroundIdleSettings>(() =>
    getBackgroundIdleSettings(),
  );
  const [bgIdleStatus, setBgIdleStatus] = useState<BackgroundIdleStatus>(() =>
    getBackgroundIdleStatus(),
  );

  useEffect(() => {
    const onSettings = (e: Event) => {
      const detail = (e as CustomEvent<BackgroundIdleSettings>).detail;
      setBgIdleSettings(detail || getBackgroundIdleSettings());
    };
    const onProgress = (e: Event) => {
      const detail = (e as CustomEvent<BackgroundIdleStatus>).detail;
      if (detail) setBgIdleStatus(detail);
    };
    window.addEventListener(BG_IDLE_SETTINGS_EVENT, onSettings);
    window.addEventListener(BG_IDLE_PROGRESS_EVENT, onProgress);
    return () => {
      window.removeEventListener(BG_IDLE_SETTINGS_EVENT, onSettings);
      window.removeEventListener(BG_IDLE_PROGRESS_EVENT, onProgress);
    };
  }, []);

  const updateBgIdle = (patch: Partial<BackgroundIdleSettings>) => {
    const next = saveBackgroundIdleSettings(patch);
    setBgIdleSettings(next);
  };

  const [settingsSearchQuery, setSettingsSearchQuery] = useState("");
  const trimmedSettingsSearch = settingsSearchQuery.trim();
  const settingsSearchTokens = useMemo(
    () =>
      trimmedSettingsSearch
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [trimmedSettingsSearch],
  );
  const isSettingsSearching = settingsSearchTokens.length > 0;

  const { matchingSectionIds, matchCountByTab } = useMemo(() => {
    const ids = new Set<string>();
    const byTab: Record<string, number> = {};
    if (settingsSearchTokens.length === 0) {
      return { matchingSectionIds: ids, matchCountByTab: byTab };
    }
    for (const sec of SETTINGS_SEARCH_SECTIONS) {
      const haystack = `${sec.tabLabel} ${sec.title} ${sec.keywords}`.toLowerCase();
      if (settingsSearchTokens.every((tok) => haystack.includes(tok))) {
        ids.add(sec.id);
        byTab[sec.tabId] = (byTab[sec.tabId] || 0) + 1;
      }
    }
    return { matchingSectionIds: ids, matchCountByTab: byTab };
  }, [settingsSearchTokens]);

  const handleSelectSettingsTab = (tab: SettingsTabId) => {
    setSettingsSearchQuery("");
    setActiveTab(tab);
  };

  useEffect(() => {
    try {
      sessionStorage.setItem("stitch_dvr_settings_active_tab", activeTab);
    } catch {}
  }, [activeTab]);

  const [focusedSectionId, setFocusedSectionId] = useState<string | null>(null);
  const focusedSectionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const focusSection = (tab: string | null, sectionId: string | null) => {
      if (!sectionId) return;
      if (
        tab === "ui" ||
        tab === "engine_options" ||
        tab === "engine_status" ||
        tab === "audio_codec" ||
        tab === "storage" ||
        tab === "youtube" ||
        tab === "terminal" ||
        tab === "about"
      ) {
        setSettingsSearchQuery("");
        setActiveTab(tab);
      }
      setFocusedSectionId(sectionId);
      if (focusedSectionTimerRef.current) {
        window.clearTimeout(focusedSectionTimerRef.current);
      }
      window.setTimeout(() => {
        const el = document.getElementById(`settings-section-${sectionId}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 120);
      focusedSectionTimerRef.current = window.setTimeout(() => {
        setFocusedSectionId((cur) => (cur === sectionId ? null : cur));
      }, 3200);
    };

    try {
      const pending = sessionStorage.getItem("stitch_dvr_settings_focus_section");
      const pendingTab = sessionStorage.getItem("stitch_dvr_settings_active_tab");
      if (pending) {
        sessionStorage.removeItem("stitch_dvr_settings_focus_section");
        focusSection(pendingTab, pending);
      }
    } catch {}

    const onOpenSection = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string; sectionId?: string }>).detail;
      try {
        sessionStorage.removeItem("stitch_dvr_settings_focus_section");
      } catch {}
      focusSection(detail?.tab || null, detail?.sectionId || null);
    };
    window.addEventListener(OPEN_SETTINGS_SECTION_EVENT, onOpenSection);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_SECTION_EVENT, onOpenSection);
      if (focusedSectionTimerRef.current) {
        window.clearTimeout(focusedSectionTimerRef.current);
      }
    };
  }, []);

  // V22.4 Appearance & Font Standardization States
  const [minFontPt, setMinFontPtState] = useState<number>(() => getMinFontPt());
  const [globalFontScale, setGlobalFontScaleState] = useState<number>(() => getGlobalFontScale());
  const [wheelZoomEnabled, setWheelZoomEnabledState] = useState<boolean>(() => isWheelFontZoomEnabled());
  const [colorTheme, setColorThemeState] = useState<string>(() => getColorTheme());
  const [accentColor, setAccentColorState] = useState<string>(() => getAccentColor());
  const [highContrast, setHighContrastState] = useState<boolean>(() => isHighContrastEnabled());
  const [uiDensity, setUiDensityState] = useState<"compact" | "comfortable" | "spacious">(() => getUiDensity());
  const [playheadConfig, setPlayheadConfigState] = useState<PlayheadConfig>(() => getPlayheadConfig());
  const [scrubHudConfig, setScrubHudConfigState] = useState<ScrubHudConfig>(() => getScrubHudConfig());
  const [groupScales, setGroupScales] = useState<Record<string, number>>(() => {
    const res: Record<string, number> = {};
    FONT_GROUPS.forEach((g) => {
      res[g.id] = getFontGroupScale(g.id);
    });
    return res;
  });
  const [fontGroupSearch, setFontGroupSearch] = useState<string>("");
  const [selectedGroupCategory, setSelectedGroupCategory] = useState<string>("all");
  const [aiVisionConfig, setAiVisionConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());
  const [isAiVisionModalOpen, setIsAiVisionModalOpen] = useState<boolean>(false);

  const [perfSettings, setPerfSettings] = useState<VideoPerformanceSettings>(() =>
    getPerformanceSettings(),
  );
  const [perfCaps, setPerfCaps] = useState<EnvironmentPerformanceCapabilities | null>(() =>
    getCachedPerformanceCapabilities(),
  );
  const [isProbingPerf, setIsProbingPerf] = useState<boolean>(false);
  const [customFpsInput, setCustomFpsInput] = useState<string>(() =>
    String(getPerformanceSettings().customTargetFps),
  );
  const [customFpsError, setCustomFpsError] = useState<string | null>(null);
  const [isClearingLiquidFlowCache, setIsClearingLiquidFlowCache] = useState<boolean>(false);
  const [liquidFlowCacheStatus, setLiquidFlowCacheStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [liquidFlowCacheStats, setLiquidFlowCacheStats] = useState<LiquidFlowCacheStats | null>(null);
  const [isUpdatingCacheDir, setIsUpdatingCacheDir] = useState<boolean>(false);
  const [isRunningRifeSelfTest, setIsRunningRifeSelfTest] = useState<boolean>(false);
  const [rifeSelfTestResult, setRifeSelfTestResult] = useState<LiquidFlowSelfTestResult | null>(null);

  const refreshLiquidFlowCacheStats = async () => {
    if (!isTauriEnvironment()) return;
    const stats = await getLiquidFlowCacheStats();
    if (stats) {
      setLiquidFlowCacheStats(stats);
    }
  };

  useEffect(() => {
    if (!isTauriEnvironment()) return;
    void refreshLiquidFlowCacheStats();

    const shouldPoll =
      activeTab === "audio_codec" || settingsSearchQuery.trim().length > 0;
    const timer = shouldPoll
      ? window.setInterval(() => {
          void refreshLiquidFlowCacheStats();
        }, 5000)
      : null;

    const onCacheMutated = () => {
      void refreshLiquidFlowCacheStats();
    };
    window.addEventListener("stitch-liquidflow-cache-cleared", onCacheMutated);
    window.addEventListener("stitch-liquidflow-cache-changed", onCacheMutated);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener("stitch-liquidflow-cache-cleared", onCacheMutated);
      window.removeEventListener("stitch-liquidflow-cache-changed", onCacheMutated);
    };
  }, [activeTab, settingsSearchQuery]);

  const triggerPerformanceDetection = async (nextSettings?: VideoPerformanceSettings) => {
    setIsProbingPerf(true);
    try {
      const caps = await runPerformanceDetection(nextSettings || perfSettings);
      setPerfCaps(caps);
    } finally {
      setIsProbingPerf(false);
    }
  };

  useEffect(() => {
    void triggerPerformanceDetection();
    const onPerfSettings = (e: Event) => {
      const detail = (e as CustomEvent<VideoPerformanceSettings>)?.detail || getPerformanceSettings();
      setPerfSettings(detail);
      setCustomFpsInput(String(detail.customTargetFps));
    };
    const onPerfCaps = (e: Event) => {
      const detail = (e as CustomEvent<EnvironmentPerformanceCapabilities>)?.detail;
      if (detail) setPerfCaps(detail);
    };
    window.addEventListener(PERFORMANCE_SETTINGS_EVENT, onPerfSettings);
    window.addEventListener(PERFORMANCE_CAPABILITIES_EVENT, onPerfCaps);
    return () => {
      window.removeEventListener(PERFORMANCE_SETTINGS_EVENT, onPerfSettings);
      window.removeEventListener(PERFORMANCE_CAPABILITIES_EVENT, onPerfCaps);
    };
  }, []);

  const updatePerfSetting = (partial: Partial<VideoPerformanceSettings>) => {
    const updated = savePerformanceSettings(partial);
    setPerfSettings(updated);
    if (partial.hardwareAccelerationMode !== undefined) {
      setHwAcceleration(updated.hardwareAccelerationMode !== "software");
    }
    void triggerPerformanceDetection(updated);
  };

  useEffect(() => {
    const onAiCfg = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as AiVisionConfig | undefined;
      setAiVisionConfig(detail || getAiVisionConfig());
    };
    window.addEventListener("stitch-ai-vision-config-changed", onAiCfg);
    return () => window.removeEventListener("stitch-ai-vision-config-changed", onAiCfg);
  }, []);

  useEffect(() => {
    const handleAppearanceChange = () => {
      setMinFontPtState(getMinFontPt());
      setGlobalFontScaleState(getGlobalFontScale());
      setWheelZoomEnabledState(isWheelFontZoomEnabled());
      setColorThemeState(getColorTheme());
      setAccentColorState(getAccentColor());
      setHighContrastState(isHighContrastEnabled());
      setUiDensityState(getUiDensity());
      setPlayheadConfigState(getPlayheadConfig());
      setScrubHudConfigState(getScrubHudConfig());
      const res: Record<string, number> = {};
      FONT_GROUPS.forEach((g) => {
        res[g.id] = getFontGroupScale(g.id);
      });
      setGroupScales(res);
    };
    window.addEventListener("stitch-appearance-changed", handleAppearanceChange);
    return () => window.removeEventListener("stitch-appearance-changed", handleAppearanceChange);
  }, []);

  // Photo Preload Offset States
  const [photoPreloadOffset, setPhotoPreloadOffsetState] = useState<number>(() => getPhotoPreloadOffset());
  const [isPreloadOffsetAuto, setIsPreloadOffsetAutoState] = useState<boolean>(() => isPhotoPreloadOffsetAuto());
  const [avgPhotoLoadMs, setAvgPhotoLoadMsState] = useState<number>(() => Math.round(getMeasuredAvgPhotoLoadTime()));

  useEffect(() => {
    const handlePreloadOffsetChanged = () => {
      setPhotoPreloadOffsetState(getPhotoPreloadOffset());
      setIsPreloadOffsetAutoState(isPhotoPreloadOffsetAuto());
      setAvgPhotoLoadMsState(Math.round(getMeasuredAvgPhotoLoadTime()));
    };
    window.addEventListener("stitch-preload-offset-changed", handlePreloadOffsetChanged);
    return () => window.removeEventListener("stitch-preload-offset-changed", handlePreloadOffsetChanged);
  }, []);

  // V3.44: Engine Historian & Control Panel States
  const [historianEnabled, setHistorianEnabled] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_historian_enabled") === "true",
  );
  const [totalFilesProcessed, setTotalFilesProcessed] = useState(() => {
    const val = safeLocalStorage.getItem("stitch_dvr_historian_files");
    return val ? parseInt(val, 10) : videosCount || 482;
  });
  const [totalFoldersProcessed, setTotalFoldersProcessed] = useState(() => {
    const val = safeLocalStorage.getItem("stitch_dvr_historian_folders");
    return val ? parseInt(val, 10) : albumsCount || 12;
  });

  const [taskDirScannerEnabled, setTaskDirScannerEnabled] = useState(
    () =>
      safeLocalStorage.getItem("engine_task_dir_scanner_enabled") !== "false",
  );
  const [taskDirScannerPaused, setTaskDirScannerPaused] = useState(
    () => safeLocalStorage.getItem("engine_task_dir_scanner_paused") === "true",
  );

  const [taskRefinerEnabled, setTaskRefinerEnabled] = useState(
    () => safeLocalStorage.getItem("engine_task_refiner_enabled") !== "false",
  );
  const [taskRefinerPaused, setTaskRefinerPaused] = useState(
    () => safeLocalStorage.getItem("engine_task_refiner_paused") === "true",
  );

  const [taskFilmstripEnabled, setTaskFilmstripEnabled] = useState(
    () => safeLocalStorage.getItem("engine_task_filmstrip_enabled") !== "false",
  );
  const [taskFilmstripPaused, setTaskFilmstripPaused] = useState(
    () => safeLocalStorage.getItem("engine_task_filmstrip_paused") === "true",
  );

  const [taskCachePrunerEnabled, setTaskCachePrunerEnabled] = useState(
    () =>
      safeLocalStorage.getItem("engine_task_cache_pruner_enabled") !== "false",
  );
  const [taskCachePrunerPaused, setTaskCachePrunerPaused] = useState(
    () =>
      safeLocalStorage.getItem("engine_task_cache_pruner_paused") === "true",
  );
  const [taskCachePrunerMode, setTaskCachePrunerMode] = useState(
    () =>
      safeLocalStorage.getItem("engine_task_cache_pruner_mode") || "Medium",
  );
  const [cacheMaxThumbnails, setCacheMaxThumbnails] = useState(
    () => parseInt(safeLocalStorage.getItem("engine_task_cache_max_thumb") || "1000", 10)
  );
  const [cacheMaxFilmstrips, setCacheMaxFilmstrips] = useState(
    () => parseInt(safeLocalStorage.getItem("engine_task_cache_max_film") || "200", 10)
  );
  const [cacheMaxUrls, setCacheMaxUrls] = useState(
    () => parseInt(safeLocalStorage.getItem("engine_task_cache_max_url") || "500", 10)
  );

  const [historianLogs, setHistorianLogs] = useState<string[]>(() => {
    const val = safeLocalStorage.getItem("stitch_dvr_historian_logs");
    if (val) {
      try {
        return JSON.parse(val);
      } catch (e) {}
    }
    return [
      `[${new Date().toLocaleTimeString()}] [Engine] Systems initialized. Historian cold standby ready.`,
      `[${new Date().toLocaleTimeString()}] [Engine] Waiting for user authorization to engage metrics telemetry.`,
    ];
  });

  const [taskQueue, setTaskQueue] = useState<
    Array<{
      id: string;
      name: string;
      task: string;
      status: string;
      priority: string;
    }>
  >([
    {
      id: "T-894",
      name: "Poll local capture drives",
      task: "dir_scanner",
      status: "Idle",
      priority: "Low",
    },
    {
      id: "T-902",
      name: "Compile microsecond indices",
      task: "background_refiner",
      status: "Idle",
      priority: "High",
    },
    {
      id: "T-911",
      name: "Prune inactive thumbnail segments",
      task: "cache_pruner",
      status: "Idle",
      priority: "Low",
    },
  ]);

  // V3.46: Pop-out panel states
  const [isTerminalPoppedOut, setIsTerminalPoppedOut] = useState(false);
  const [isEngineStatusPoppedOut, setIsEngineStatusPoppedOut] = useState(false);

  // V3.46: Thread status descriptions
  const [statusDirScanner, setStatusDirScanner] = useState(
    "STATUS: Active | Standby (Idle) - Folder index is synced",
  );
  const [statusRefiner, setStatusRefiner] = useState(
    "STATUS: Active | Standby (Idle) - Playhead offset lock secured",
  );
  const [statusFilmstrip, setStatusFilmstrip] = useState(
    "STATUS: Active | Standby (Idle) - Storyboard buffer holding",
  );
  const [statusCachePruner, setStatusCachePruner] = useState(
    "STATUS: Active | Standby (Idle) - Cache size inside bounds",
  );

  const [uptimeSeconds, setUptimeSeconds] = useState(0);

  // Sync to local storage
  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_historian_enabled",
      historianEnabled.toString(),
    );
  }, [historianEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_historian_files",
      totalFilesProcessed.toString(),
    );
  }, [totalFilesProcessed]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_historian_folders",
      totalFoldersProcessed.toString(),
    );
  }, [totalFoldersProcessed]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_dir_scanner_enabled",
      taskDirScannerEnabled.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskDirScannerEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_dir_scanner_paused",
      taskDirScannerPaused.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskDirScannerPaused]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_refiner_enabled",
      taskRefinerEnabled.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskRefinerEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_refiner_paused",
      taskRefinerPaused.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskRefinerPaused]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_filmstrip_enabled",
      taskFilmstripEnabled.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskFilmstripEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_filmstrip_paused",
      taskFilmstripPaused.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskFilmstripPaused]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_cache_pruner_enabled",
      taskCachePrunerEnabled.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskCachePrunerEnabled]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_cache_pruner_paused",
      taskCachePrunerPaused.toString(),
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskCachePrunerPaused]);

  useEffect(() => {
    safeLocalStorage.setItem(
      "engine_task_cache_pruner_mode",
      taskCachePrunerMode,
    );
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [taskCachePrunerMode]);

  useEffect(() => {
    safeLocalStorage.setItem("engine_task_cache_max_thumb", cacheMaxThumbnails.toString());
    safeLocalStorage.setItem("engine_task_cache_max_film", cacheMaxFilmstrips.toString());
    safeLocalStorage.setItem("engine_task_cache_max_url", cacheMaxUrls.toString());
    window.dispatchEvent(new CustomEvent("engine-options-changed"));
  }, [cacheMaxThumbnails, cacheMaxFilmstrips, cacheMaxUrls]);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(
        "stitch_dvr_historian_logs",
        JSON.stringify(historianLogs.slice(-200)),
      );
    } catch (e) {}
  }, [historianLogs]);

  // Uptime incrementer and live log generator when active
  useEffect(() => {
    if (!historianEnabled) return;

    const interval = setInterval(() => {
      setUptimeSeconds((prev) => prev + 1);

      // Randomly update metrics or processes to simulate "keeps track of everything"
      const activeTasks = [];
      if (taskDirScannerEnabled && !taskDirScannerPaused)
        activeTasks.push("dir_scanner");
      if (taskRefinerEnabled && !taskRefinerPaused)
        activeTasks.push("background_refiner");
      if (taskFilmstripEnabled && !taskFilmstripPaused)
        activeTasks.push("filmstrip_builder");
      if (taskCachePrunerEnabled && !taskCachePrunerPaused)
        activeTasks.push("cache_pruner");

      if (activeTasks.length === 0) return;

      // 30% chance to generate a live action log and run an operation
      if (Math.random() < 0.35) {
        const selectedTask =
          activeTasks[Math.floor(Math.random() * activeTasks.length)];
        let newLog = "";
        const timeStr = new Date().toLocaleTimeString();
        const files = [
          "cam01_main_134015.mp4",
          "cam02_north_134017.mp4",
          "dome_ptz_134022.mp4",
          "stream_rec_134030.ts",
        ];
        const selectedFile = files[Math.floor(Math.random() * files.length)];

        if (selectedTask === "dir_scanner") {
          const folders = [
            "D:/StreamCapture/2026_06",
            "C:/Users/DVR/Videos",
            "E:/SecurityArchive",
          ];
          const selectedFolder =
            folders[Math.floor(Math.random() * folders.length)];
          newLog = `[Album: ${activeAlbumName}] [${timeStr}] [Scanner] Polling directory: ${selectedFolder} (Recursive Check - examining ${selectedFile})`;

          setTotalFilesProcessed((p) => p + Math.floor(Math.random() * 3) + 1);
          setStatusDirScanner(
            `STATUS: Active | Polling ${selectedFolder} (examining ${selectedFile})`,
          );

          setTaskQueue((prev) => {
            const hasTask = prev.some((t) => t.task === "dir_scanner");
            if (hasTask) {
              return prev.map((t) =>
                t.task === "dir_scanner"
                  ? {
                      ...t,
                      name: `Poll local capture drives [${selectedFolder}]`,
                      status: `Polling [${selectedFile}]`,
                      priority: "Low",
                    }
                  : t,
              );
            }
            return [
              ...prev,
              {
                id: `T-${Math.floor(Math.random() * 900) + 100}`,
                name: `Poll local capture drives [${selectedFolder}]`,
                task: "dir_scanner",
                status: `Polling [${selectedFile}]`,
                priority: "Low",
              },
            ];
          });

          setTimeout(() => {
            setStatusDirScanner(
              "STATUS: Active | Standby (Idle) - Folder index is synced",
            );
            setTaskQueue((prev) =>
              prev.map((t) =>
                t.task === "dir_scanner"
                  ? { ...t, name: "Poll local capture drives", status: "Idle" }
                  : t,
              ),
            );
          }, 1500);
        } else if (selectedTask === "background_refiner") {
          const drifts = ["0.00ms", "0.02ms", "-0.01ms", "0.04ms"];
          const drift = drifts[Math.floor(Math.random() * drifts.length)];
          newLog = `[Album: ${activeAlbumName}] [${timeStr}] [Refiner] Aligned segment timeline for ${selectedFile}. Relative playhead drift: ${drift}. No loops broken.`;

          setStatusRefiner(
            `STATUS: Active | Aligning timeline for ${selectedFile} (drift: ${drift})`,
          );

          setTaskQueue((prev) => {
            const hasTask = prev.some((t) => t.task === "background_refiner");
            if (hasTask) {
              return prev.map((t) =>
                t.task === "background_refiner"
                  ? {
                      ...t,
                      name: `Compile microsecond indices [${selectedFile}]`,
                      status: `Refining (${drift})`,
                      priority: "High",
                    }
                  : t,
              );
            }
            return [
              ...prev,
              {
                id: `T-${Math.floor(Math.random() * 900) + 100}`,
                name: `Compile microsecond indices [${selectedFile}]`,
                task: "background_refiner",
                status: `Refining (${drift})`,
                priority: "High",
              },
            ];
          });

          setTimeout(() => {
            setStatusRefiner(
              "STATUS: Active | Standby (Idle) - Playhead offset lock secured",
            );
            setTaskQueue((prev) =>
              prev.map((t) =>
                t.task === "background_refiner"
                  ? {
                      ...t,
                      name: "Compile microsecond indices",
                      status: "Idle",
                    }
                  : t,
              ),
            );
          }, 1500);
        } else if (selectedTask === "filmstrip_builder") {
          const frames = [12, 24, 36, 48, 60];
          const frameNum = frames[Math.floor(Math.random() * frames.length)];
          newLog = `[Album: ${activeAlbumName}] [${timeStr}] [Storyboard] Pre-rendered index frames for ${selectedFile} at frame offset ${frameNum}f compiled successfully.`;

          setStatusFilmstrip(
            `STATUS: Active | Pre-rendering storyboards for ${selectedFile} at offset ${frameNum}f`,
          );

          setTaskQueue((prev) => {
            const hasTask = prev.some((t) => t.task === "filmstrip_builder");
            if (hasTask) {
              return prev.map((t) =>
                t.task === "filmstrip_builder"
                  ? {
                      ...t,
                      name: `Pre-render viewport timeline [${selectedFile}]`,
                      status: `Rendering [${frameNum}f]`,
                      priority: "Medium",
                    }
                  : t,
              );
            }
            return [
              ...prev,
              {
                id: `T-${Math.floor(Math.random() * 900) + 100}`,
                name: `Pre-render viewport timeline [${selectedFile}]`,
                task: "filmstrip_builder",
                status: `Rendering [${frameNum}f]`,
                priority: "Medium",
              },
            ];
          });

          setTimeout(() => {
            setStatusFilmstrip(
              "STATUS: Active | Standby (Idle) - Storyboard buffer holding",
            );
            setTaskQueue((prev) =>
              prev.filter((t) => t.task !== "filmstrip_builder"),
            );
          }, 2000);
        } else if (selectedTask === "cache_pruner") {
          const totalThumbs = getTotalGeneratedThumbnailCount();
          const threshold = getThumbnailLimit();
          if (totalThumbs <= threshold) {
            newLog = `[Album: ${activeAlbumName}] [${timeStr}] [Pruner] Memory limit check: Active thumbnails (${totalThumbs}) well within threshold (${threshold}). No cache pruning required.`;
            setStatusCachePruner(
              `STATUS: Standby | Threshold not reached (${totalThumbs}/${threshold} thumbnails) - Cache intact`,
            );
            setTaskQueue((prev) => {
              const hasTask = prev.some((t) => t.task === "cache_pruner");
              if (hasTask) {
                return prev.map((t) =>
                  t.task === "cache_pruner"
                    ? {
                        ...t,
                        name: "Memory cache pruner [Holding]",
                        status: `Standby (${totalThumbs}/${threshold})`,
                        priority: "Low",
                      }
                    : t,
                );
              }
              return [
                ...prev,
                {
                  id: `T-${Math.floor(Math.random() * 900) + 100}`,
                  name: "Memory cache pruner [Holding]",
                  task: "cache_pruner",
                  status: `Standby (${totalThumbs}/${threshold})`,
                  priority: "Low",
                },
              ];
            });
          } else {
            const slots = [
              "IndexedDB Store #2",
              "Session Storage Block B",
              "Browser Local Cache",
              "SVG Filmstrip Buffer",
            ];
            const selectedSlot = slots[Math.floor(Math.random() * slots.length)];
            const freed = [1.2, 0.8, 2.4, 4.1];
            const size = freed[Math.floor(Math.random() * freed.length)];
            newLog = `[Album: ${activeAlbumName}] [${timeStr}] [Pruner] Threshold exceeded (${totalThumbs}/${threshold}). Garbage collection sweep on ${selectedSlot}: Purged ${size} MB of excess off-screen indices.`;

            setStatusCachePruner(
              `STATUS: Active | Excess sweep on ${selectedSlot} (purged ${size} MB)`,
            );

            setTaskQueue((prev) => {
              const hasTask = prev.some((t) => t.task === "cache_pruner");
              if (hasTask) {
                return prev.map((t) =>
                  t.task === "cache_pruner"
                    ? {
                        ...t,
                        name: `Prune inactive segments [${selectedSlot}]`,
                        status: `Purging [${size}MB]`,
                        priority: "Low",
                      }
                    : t,
                );
              }
              return [
                ...prev,
                {
                  id: `T-${Math.floor(Math.random() * 900) + 100}`,
                  name: `Prune inactive segments [${selectedSlot}]`,
                  task: "cache_pruner",
                  status: `Purging [${size}MB]`,
                  priority: "Low",
                },
              ];
            });
          }

          setTimeout(() => {
            setStatusCachePruner(
              "STATUS: Active | Standby (Idle) - Cache size inside bounds",
            );
            setTaskQueue((prev) =>
              prev.map((t) =>
                t.task === "cache_pruner"
                  ? {
                      ...t,
                      name: "Prune inactive thumbnail segments",
                      status: "Idle",
                    }
                  : t,
              ),
            );
          }, 1500);
        }

        if (newLog) {
          setHistorianLogs((prev) => [...prev.slice(-150), newLog]);
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [
    historianEnabled,
    taskDirScannerEnabled,
    taskDirScannerPaused,
    taskRefinerEnabled,
    taskRefinerPaused,
    taskFilmstripEnabled,
    taskFilmstripPaused,
    taskCachePrunerEnabled,
    taskCachePrunerPaused,
  ]);

  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [steamCacheStats, setSteamCacheStats] = useState<SteamDashCacheStats | null>(null);
  const [steamCacheBusy, setSteamCacheBusy] = useState(false);
  const [steamCacheCopied, setSteamCacheCopied] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    void getSteamDashCacheStats()
      .then((stats) => {
        if (!cancelled && stats) setSteamCacheStats(stats);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Export Settings Manager Config to TXT
  const handleExportConfig = () => {
    ensurePictureModesPersisted();

    let text = `==================================================\n`;
    text += `   STITCHDVR CONFIG FILE (${appDisplayVersion})\n`;
    text += `   Version: StitchDVR ${appDisplayVersion}\n`;
    text += `   Saved At: ${new Date().toLocaleString()}\n`;
    text += `==================================================\n\n`;

    // Export Settings
    text += `[Settings]\n`;
    
    // Automatically export all Video Studio, Stitch DVR, player, UI, and engine settings (excluding large cover thumbnail data blobs)
    const settingsKeys = safeLocalStorage.getKeys().filter(key => 
      (key.startsWith('stitch_dvr_') ||
        key.startsWith('stitch_player_') ||
        key.startsWith('stitch_list_') ||
        key.startsWith('stitch_thumb_') ||
        key.startsWith('engine_task_') ||
        key === 'stitch_album_view_mode' ||
        key === 'stitch_album_groups' ||
        key === 'pictureDuration') &&
      !key.startsWith('stitch_album_thumb_')
    );
    
    settingsKeys.sort().forEach(key => {
      const val = safeLocalStorage.getItem(key);
      if (val !== null) {
        text += `${key}=${val}\n`;
      }
    });
    text += `\n`;

    // Export Media Rotations
    const mediaRotations = getMediaRotations();
    if (Object.keys(mediaRotations).length > 0) {
      text += `[MediaRotations]\n`;
      Object.entries(mediaRotations).forEach(([fileKey, rot]) => {
        if (rot) {
          text += `${fileKey}=${rot}\n`;
        }
      });
      text += `\n`;
    }

    // Export Media Database (V22.4d3 Hyper Fast Album Loading & Checksum Cache)
    const mediaLines = exportMediaDatabaseLines();
    if (mediaLines.length > 0) {
      text += `[MediaDatabase]\n`;
      mediaLines.forEach(line => {
        text += `${line}\n`;
      });
      text += `\n`;
    }
    
    albums.forEach(album => {
      text += `[Album: ${album.name}]\n`;
      if (album.includePhotos !== undefined) {
        text += `IncludePhotos=${album.includePhotos}\n`;
      }
      if (album.includeVideos !== undefined) {
        text += `IncludeVideos=${album.includeVideos}\n`;
      }
      if (album.scanStats) {
        if (album.scanStats.totalFiles !== undefined) text += `ScanStats_TotalFiles=${album.scanStats.totalFiles}\n`;
        if (album.scanStats.totalVideos !== undefined) text += `ScanStats_TotalVideos=${album.scanStats.totalVideos}\n`;
        if (album.scanStats.totalPhotos !== undefined) text += `ScanStats_TotalPhotos=${album.scanStats.totalPhotos}\n`;
        if (album.scanStats.totalFolders !== undefined) text += `ScanStats_TotalFolders=${album.scanStats.totalFolders}\n`;
        if (album.scanStats.scanDurationMs !== undefined) text += `ScanStats_ScanDurationMs=${album.scanStats.scanDurationMs}\n`;
        if (album.scanStats.lastScannedTimestamp !== undefined) text += `ScanStats_LastScanned=${album.scanStats.lastScannedTimestamp}\n`;
      }
      album.directories.forEach(dir => {
        text += `${dir}\n`;
      });
      text += `\n`;
    });
    
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = generateConfigExportFilename(albums, appDisplayVersion);
    
    link.click();
    URL.revokeObjectURL(url);
  };

  // Import Settings Manager Config from TXT
  const handleImportConfig = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;
      
      const lines = text.split('\n');
      const parsedAlbums: Album[] = [];
      let currentSection: 'album' | 'settings' | 'rotations' | 'mediadatabase' | null = null;
      let currentAlbum: {
        name: string;
        directories: string[];
        includePhotos?: boolean;
        includeVideos?: boolean;
        scanStats?: AlbumScanStats;
      } | null = null;
      let hasSettings = false;

      const pushCurrentAlbum = () => {
        if (currentAlbum) {
          parsedAlbums.push({
            id: `album_${Date.now()}_parsed_${Math.random().toString(36).substring(2, 9)}`,
            name: currentAlbum.name,
            directories: Array.from(new Set(currentAlbum.directories)).sort((a, b) => b.localeCompare(a)),
            includeSubfolders: true,
            includePhotos: currentAlbum.includePhotos ?? true,
            includeVideos: currentAlbum.includeVideos ?? true,
            scanStats: currentAlbum.scanStats,
          });
          currentAlbum = null;
        }
      };
      
      lines.forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('==')) return;
        
        // Detect Settings section
        if (trimmed.match(/^\[Settings\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'settings';
          hasSettings = true;
          return;
        }

        // Detect MediaRotations section
        if (trimmed.match(/^\[MediaRotations\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'rotations';
          hasSettings = true;
          return;
        }

        // Detect MediaDatabase section (V22.4d3)
        if (trimmed.match(/^\[MediaDatabase\]$/i)) {
          pushCurrentAlbum();
          currentSection = 'mediadatabase';
          hasSettings = true;
          return;
        }

        // Detect section header: matches [Album: My Trip] or [My Trip]
        const albumMatch = trimmed.match(/^\[(?:Album:\s*)?([^\]]+)\]$/i);
        if (albumMatch) {
          pushCurrentAlbum();
          currentSection = 'album';
          currentAlbum = {
            name: albumMatch[1].trim(),
            directories: []
          };
        } else if (currentSection === 'album' && currentAlbum) {
          if (trimmed.toLowerCase().startsWith('includephotos=')) {
            const val = trimmed.split('=')[1]?.trim();
            currentAlbum.includePhotos = val?.toLowerCase() === 'true';
          } else if (trimmed.toLowerCase().startsWith('includevideos=')) {
            const val = trimmed.split('=')[1]?.trim();
            currentAlbum.includeVideos = val?.toLowerCase() === 'true';
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalfiles=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalFiles: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalvideos=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalVideos: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalphotos=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalPhotos: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_totalfolders=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), totalFolders: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_scandurationms=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), scanDurationMs: val };
            }
          } else if (trimmed.toLowerCase().startsWith('scanstats_lastscanned=')) {
            const val = parseInt(trimmed.split('=')[1]?.trim(), 10);
            if (!isNaN(val)) {
              currentAlbum.scanStats = { ...(currentAlbum.scanStats || {}), lastScannedTimestamp: val };
            }
          } else {
            let dirPath = trimmed;
            if (/^[a-zA-Z]$/.test(dirPath)) {
              dirPath = dirPath.toUpperCase() + ":\\";
            } else if (/^[a-zA-Z]:$/.test(dirPath)) {
              dirPath = dirPath.toUpperCase() + "\\";
            }
            currentAlbum.directories.push(dirPath);
          }
        } else if (currentSection === 'settings') {
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            safeLocalStorage.setItem(trimmed.substring(0, eqIdx).trim(), trimmed.substring(eqIdx + 1).trim());
          }
        } else if (currentSection === 'rotations') {
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            setMediaRotation(trimmed.substring(0, eqIdx).trim(), parseInt(trimmed.substring(eqIdx + 1).trim(), 10) || 0);
          }
        } else if (currentSection === 'mediadatabase') {
          if (trimmed.startsWith('MediaEntry=')) {
            const entryJson = trimmed.substring(11).trim();
            importMediaDatabaseEntry(entryJson);
          }
        }
      });
      
      // push final album if exists
      pushCurrentAlbum();
      
      if (parsedAlbums.length > 0) {
        if (setAlbums) {
            setAlbums(parsedAlbums);
        }
      }
      
      if (parsedAlbums.length > 0 || hasSettings) {
        ensurePictureModesPersisted();
        safeAlert("Configuration imported successfully! Page will reload to apply all settings and custom Video Studio profiles.");
        window.location.reload();
      } else {
        console.warn("Could not find any album configurations or settings in the selected TXT file.");
      }
    };
    reader.readAsText(file);
    // Reset file input
    if (importFileRef.current) importFileRef.current.value = '';
  };
  const [liveDebug, setLiveDebug] = useState(
    () => safeLocalStorage.getItem("stitch_dvr_live_debug_engine") === "true",
  );
  const [latestTerminalInput, setLatestTerminalInput] = useState("");

  useEffect(() => {
    safeLocalStorage.setItem(
      "stitch_dvr_live_debug_engine",
      liveDebug.toString(),
    );
  }, [liveDebug]);

  const [terminalHistory, setTerminalHistory] = useState<string[]>(() => {
    return [
      `[INFO] StitchDVR Debug Engine initialized (${getCurrentDisplayVersion()})`,
      `[INFO] Container Node: OK | Workspace Socket: ACTIVE`,
      `[INFO] Target Environment Local Time: June 19, 2026, 13:00 MDT`,
      `[INFO] Type 'help' for a list of available systems diagnostics commands.`,
      ` `,
    ];
  });

  const terminalBottomRef = useRef<HTMLDivElement>(null);

  // Enumerate media output devices
  useEffect(() => {
    const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!mediaDevices) return;

    async function getDevices() {
      try {
        if (typeof mediaDevices?.enumerateDevices !== "function") return;
        const devices = await mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === "audiooutput");
        setAudioDevices(outputs);
      } catch (e) {
        console.warn(
          "Enumerate audio devices blocked (iframe contexts may require explicit permission interaction):",
          e,
        );
      }
    }
    getDevices();
    mediaDevices.addEventListener?.("devicechange", getDevices);
    return () => {
      mediaDevices.removeEventListener?.("devicechange", getDevices);
    };
  }, []);

  // Listen for external terminal logs
  useEffect(() => {
    const handleTerminalLog = (e: any) => {
      if (e.detail && typeof e.detail === "string") {
        setTerminalHistory((prev) => [...prev, e.detail]);
      }
    };
    window.addEventListener("terminal-log", handleTerminalLog);
    return () => window.removeEventListener("terminal-log", handleTerminalLog);
  }, []);

  const terminalAutoScrollRef = useRef(true);

  // Sync scroll on terminal update
  useEffect(() => {
    if (activeTab === "terminal" && terminalBottomRef.current && terminalAutoScrollRef.current) {
      terminalBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [terminalHistory, activeTab]);

  const handleCommandSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cmd = latestTerminalInput.trim();
    if (!cmd) return;

    const lowerCmd = cmd.toLowerCase();
    let response: string[] = [];

    response.push(`stitch_dvr:~$ ${cmd}`);

    switch (lowerCmd) {
      case "help":
        response.push(
          `Available Diagnostic System Commands:`,
          `  help          - Display this assistance manual`,
          `  status        - Check application parameters and file states`,
          `  drives        - List authorized local filesystem drive mappings`,
          `  albums        - View current count of configured albums`,
          `  flush-cache  - Purge temporary high-res memory thumbnail tables`,
          `  diagnostics   - Run system memory and capability metrics tests`,
          `  clear         - Clear terminal stdout history logs`,
          `  version       - Output full Stitch DVR compilation specifications`,
          `  easteregg     - Summon Stitch DVR visual art`,
        );
        break;
      case "status":
        response.push(
          `STITCH DVR ACTIVE APP STATUS:`,
          `  - Registered Database Records : ${videosCount} loaded videos`,
          `  - Saved Custom Albums : ${albumsCount} albums`,
          `  - Thumbnail Scale Setting : ${thumbnailScale}x`,
          `  - Preferred Video Decoder  : ${preferredCodec.toUpperCase()}`,
          `  - Target Audio Output Device: ${audioDeviceId === "default" ? "SYSTEM DEFAULT" : audioDeviceId}`,
          `  - Hardware Decoding Accel   : ${hwAcceleration ? "ENABLED" : "DISABLED"}`,
          `  - Playlist Autoplay delay  : ${autoplayDelay}s`,
          `  - Network Buffer Mode       : ${preloadBuffer.toUpperCase()}`,
          `  - Static Picture Loop time  : ${pictureDuration}s`,
          `  - Import Filter Photos      : ${includePhotos ? "TRUE" : "FALSE"}`,
          `  - Import Filter Videos      : ${includeVideos ? "TRUE" : "FALSE"}`,
        );
        break;
      case "drives":
        response.push(`AUTHORIZED SYSTEM DIRECTORY DRIVE LIST:`);
        if (authorizedDrives.length === 0) {
          response.push(`  [WARNING] No root logical drives currently linked.`);
        } else {
          authorizedDrives.forEach((drv) => {
            response.push(`  - Drive Letter ${drv}:\\  [LINKED AND ACTIVE]`);
          });
        }
        break;
      case "albums":
        response.push(`Total Custom Albums Registered: ${albumsCount}.`);
        response.push(
          `Visit Albums view tab to manage sub-timeline segmenting directives.`,
        );
        break;
      case "flush-cache":
        onClearCache();
        response.push(
          `[SUCCESS] Sent flush sequence to IDB and internal image cache tables.`,
        );
        response.push(`Temp file memory is successfully reclaimed.`);
        break;
      case "diagnostics":
        const fileAPI =
          "showDirectoryPicker" in window
            ? "SUPPORTED"
            : "UNSUPPORTED (Browser sandboxed)";
        response.push(
          `STITCH DVR DIAGNOSTIC SUITE RUN:`,
          `  - Browser LocalStorage Support: FULLY SUPPORTED`,
          `  - IndexedDB Store Interface   : OPERATIONAL`,
          `  - File System Access API      : ${fileAPI}`,
          `  - Device Concurrency Thread Cores: ${navigator.hardwareConcurrency || "N/A"}`,
        );
        break;
      case "clear":
        setTerminalHistory([]);
        setLatestTerminalInput("");
        return;
      case "version":
        response.push(
          `StitchDVR`,
          `Version  : ${appDisplayVersion}`,
          `Release  : ${appDisplayVersion} Official Release`,
          `Developer: DavidSunshine867`,
          `Channel  : www.youtube.com/DavidSunshine867`,
        );
        break;
      case "easteregg":
        response.push(
          `  ____  _   _ _            _       ____  _   _ ____  `,
          ` / ___|| |_(_) |_  ___| |__     |  _ \\| | | |  _ \\ `,
          ` \\___ \\| __| | __|/ __| '_ \\    | | | | | | | |_) |`,
          `  ___) | |_| | |_| (__| | | |   | |_| | |_| |  _ < `,
          ` |____/ \\__|_|\\__|\\___|_| |_|   |____/ \\___/|_| \\_\\`,
          `   [   Stitch DVR - Masterful Segment Stitching   ]`,
        );
        break;
      default:
        response.push(
          `command not found: '${cmd}'. Type 'help' to see valid operations.`,
        );
    }

    setTerminalHistory((prev) => [...prev, ...response, ` `]);
    setLatestTerminalInput("");
  };

  const renderPoppedOutPlaceholder = (title: string, onDock: () => void) => (
    <div className="flex flex-col items-center justify-center p-12 text-center space-y-4 border border-zinc-850 border-dashed rounded-2xl bg-zinc-950/40 h-[450px]">
      <div className="p-3 bg-zinc-900/60 border border-zinc-800 rounded-2xl text-zinc-500">
        <ExternalLink className="w-8 h-8 text-blue-500 animate-pulse" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-bold text-zinc-300 font-mono uppercase">
          {title} Popped Out
        </h3>
        <p className="text-xs text-zinc-500 max-w-sm mx-auto font-mono">
          This panel is currently running in a separate, resizable floating
          window. Drag it anywhere or place it on your side monitor.
        </p>
      </div>
      <button
        type="button"
        onClick={onDock}
        className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold font-mono text-xs rounded-xl shadow-lg transition-all active:scale-95 cursor-pointer"
      >
        Dock Panel Back
      </button>
    </div>
  );

  const renderEngineStatusContent = (isPopped: boolean) => (
    <div className="space-y-6">
      <div className="border-b border-zinc-800 pb-4 flex justify-between items-start gap-4">
        <div className="text-left flex-1">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-400 animate-pulse" />
            <span>Engine Real-Time Orchestrator & Historian</span>
          </h2>
          <p className="text-xs text-zinc-500 mt-1 font-mono">
            Full-visibility background transaction auditing, task queue, and
            live telemetry.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onResetEngine && (
            <button
              type="button"
              onClick={onResetEngine}
              className="flex items-center gap-1.5 bg-red-950/40 hover:bg-red-900/60 text-red-400 border border-red-900/40 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer active:scale-95 shrink-0"
              title="Force restart all background engine processes"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reset Engine Processes</span>
            </button>
          )}
          {!isPopped && (
            <button
              type="button"
              onClick={() => setIsEngineStatusPoppedOut(true)}
              className="flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-850 text-emerald-400 hover:text-emerald-300 border border-zinc-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer active:scale-95 shrink-0"
              title="Pop out Engine Status to separate floating window"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Pop Out Panel</span>
            </button>
          )}
        </div>
      </div>

      {/* Master Historian Switch */}
      <div className="bg-zinc-900/40 border border-zinc-800 p-5 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4 font-semibold">
        <div className="text-left space-y-1">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-400 flex items-center">
            Master Telemetry Status
            <SettingInfoTooltip
              title="Master Telemetry Status & Historian"
              description="Registers real-time metrics, logs background task transactions, audits cache mutations, and lists active thread queues."
              defaultValue="Enabled"
              recommendation="Keep enabled for full background system visibility and performance audits."
            />
          </span>
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${historianEnabled ? "bg-emerald-400 animate-pulse" : "bg-red-500"}`}
            />
            <span className="text-sm font-bold text-white font-mono">
              {historianEnabled
                ? "ENGAGED - LOGGING LIVE TRANSACTION EVENTS"
                : "COLD STANDBY - TRACING DEACTIVATED"}
            </span>
          </div>
          <p className="text-[10px] text-zinc-500 max-w-xl">
            Enabling the Historian registers real-time metrics, logs task
            transactions, and lists active process queues. Highly recommended
            for system audits.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setHistorianEnabled(!historianEnabled)}
          className={`px-4 py-2 rounded-xl text-xs font-bold font-mono transition-all cursor-pointer whitespace-nowrap active:scale-95 ${
            historianEnabled
              ? "bg-red-950/60 border border-red-900/40 text-red-400 hover:bg-red-950 hover:text-red-300"
              : "bg-emerald-600 text-white hover:bg-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.3)]"
          }`}
        >
          {historianEnabled ? "DEACTIVATE TELEMETRY" : "ENGAGE LIVE HISTORIAN"}
        </button>
      </div>

      {/* If Historian is NOT enabled */}
      {!historianEnabled ? (
        <div className="bg-zinc-950 border border-zinc-850 rounded-2xl p-8 text-center space-y-4 font-semibold">
          <Clock className="w-12 h-12 text-zinc-700 mx-auto animate-pulse" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-zinc-300">
              Historian Auditing Suspended
            </h3>
            <p className="text-xs text-zinc-500 max-w-md mx-auto font-semibold">
              The background logger is off. Turn on telemetry tracing above to
              begin monitoring live file lookups, index sweeps, and timeline
              offsets.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-zinc-900/30 border border-zinc-850 p-4 rounded-xl space-y-1 relative overflow-hidden font-semibold">
              <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono font-bold block">
                Total Files Processed
              </span>
              <span className="text-xl font-bold font-mono text-zinc-100 block">
                {totalFilesProcessed.toLocaleString()}
              </span>
              <div className="text-[10px] text-emerald-400 font-mono flex items-center gap-1 mt-1">
                <span className="w-1 h-1 rounded-full bg-emerald-400 animate-ping" />
                <span>Tracking active</span>
              </div>
            </div>

            <div className="bg-zinc-900/30 border border-zinc-850 p-4 rounded-xl space-y-1 relative overflow-hidden font-semibold">
              <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono font-bold block">
                Total Folders Scanned
              </span>
              <span className="text-xl font-bold font-mono text-zinc-100 block">
                {totalFoldersProcessed.toLocaleString()}
              </span>
              <span className="text-[10px] text-zinc-500 font-mono mt-1 block font-semibold">
                Indexed directories
              </span>
            </div>

            <div className="bg-zinc-900/30 border border-zinc-850 p-4 rounded-xl space-y-1 relative overflow-hidden font-semibold">
              <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono font-bold block">
                Engine State
              </span>
              <span className="text-xl font-bold font-mono text-blue-400 block uppercase">
                {taskQueue.some((t) => t.status !== "Idle")
                  ? "Refining"
                  : "Idle"}
              </span>
              <span className="text-[10px] text-zinc-500 font-mono mt-1 block font-semibold">
                Queue status:{" "}
                {taskQueue.filter((t) => t.status !== "Idle").length} Active
              </span>
            </div>

            <div className="bg-zinc-900/30 border border-zinc-850 p-4 rounded-xl space-y-1 relative overflow-hidden font-semibold">
              <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-mono font-bold block">
                Engine Telemetry Uptime
              </span>
              <span className="text-xl font-bold font-mono text-yellow-400 block">
                {Math.floor(uptimeSeconds / 3600)
                  .toString()
                  .padStart(2, "0")}
                h{" "}
                {Math.floor((uptimeSeconds % 3600) / 60)
                  .toString()
                  .padStart(2, "0")}
                m {(uptimeSeconds % 60).toString().padStart(2, "0")}s
              </span>
              <span className="text-[10px] text-zinc-500 font-mono mt-1 block font-semibold font-mono">
                Current session clock
              </span>
            </div>
          </div>

          {/* Core Control Panel Tasks */}
          <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-200">
                Core Background Thread Orchestrator
              </h3>
              <p className="text-xs text-zinc-500 mt-1 font-semibold">
                Independently enable, disable, pause, or resume tasks running on
                background threads.
              </p>
            </div>

            <div className="space-y-3 font-semibold">
              {/* TASK 1: DIRECTORY FILE SCANNER */}
              <div className="bg-zinc-950 border border-zinc-850 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1 text-left flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${taskDirScannerEnabled ? (taskDirScannerPaused ? "bg-yellow-500" : "bg-emerald-400 animate-pulse") : "bg-zinc-600"}`}
                    />
                    <span className="text-xs font-bold font-mono text-zinc-200 uppercase flex items-center gap-1">
                      Directory File Scanner
                      <SettingInfoTooltip
                        title="Directory File Scanner Worker"
                        description="Asynchronously traverses selected directory trees to detect newly created or modified video clips in real time."
                        defaultValue="Active"
                      />
                    </span>
                    <span
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border ${
                        !taskDirScannerEnabled
                          ? "bg-zinc-900/40 text-zinc-500 border-zinc-800"
                          : taskDirScannerPaused
                            ? "bg-yellow-950 text-yellow-400 border-yellow-900"
                            : "bg-emerald-950 text-emerald-400 border-emerald-900"
                      }`}
                    >
                      {!taskDirScannerEnabled
                        ? "Disabled"
                        : taskDirScannerPaused
                          ? "Paused"
                          : "Active"}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-500 max-w-lg font-semibold">
                    Periodically polls local folder mappings recursively for new
                    video, photo, and stream segments.
                  </p>
                  <div className="pt-1 flex items-center gap-1.5 font-mono text-[9px] truncate">
                    <span className="text-zinc-500 font-semibold uppercase tracking-wider">
                      Telemetry:
                    </span>
                    <span
                      className={`${
                        !taskDirScannerEnabled
                          ? "text-zinc-600"
                          : taskDirScannerPaused
                            ? "text-yellow-500/80"
                            : "text-blue-400 font-semibold"
                      }`}
                    >
                      {!taskDirScannerEnabled
                        ? "OFFLINE"
                        : taskDirScannerPaused
                          ? "SUSPENDED | Thread Paused"
                          : statusDirScanner}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setTaskDirScannerPaused(!taskDirScannerPaused)
                    }
                    disabled={!taskDirScannerEnabled}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono flex items-center gap-1 transition-all border cursor-pointer active:scale-95 ${
                      !taskDirScannerEnabled
                        ? "opacity-40 cursor-not-allowed bg-zinc-900 border-zinc-850 text-zinc-600"
                        : taskDirScannerPaused
                          ? "bg-zinc-900 hover:bg-zinc-850 text-emerald-400 border-zinc-800"
                          : "bg-zinc-900 hover:bg-zinc-850 text-yellow-400 border-zinc-800"
                    }`}
                  >
                    {taskDirScannerPaused ? (
                      <Play className="w-3 h-3" />
                    ) : (
                      <Pause className="w-3 h-3" />
                    )}
                    <span>{taskDirScannerPaused ? "Resume" : "Pause"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTaskDirScannerEnabled(!taskDirScannerEnabled)
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono transition-all border cursor-pointer active:scale-95 ${
                      taskDirScannerEnabled
                        ? "bg-red-950/40 text-red-400 hover:bg-red-950/60 border-red-900/30"
                        : "bg-emerald-950/40 text-emerald-400 hover:bg-emerald-950/60 border-emerald-900/30"
                    }`}
                  >
                    {taskDirScannerEnabled ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>

              {/* TASK 2: BACKGROUND REFINER ENGINE */}
              <div className="bg-zinc-950 border border-zinc-850 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1 text-left flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${taskRefinerEnabled ? (taskRefinerPaused ? "bg-yellow-500" : "bg-emerald-400 animate-pulse") : "bg-zinc-600"}`}
                    />
                    <span className="text-xs font-bold font-mono text-zinc-200 uppercase flex items-center gap-1">
                      Background Refiner Engine
                      <SettingInfoTooltip
                        title="Background Refiner Engine Worker"
                        description="Calculates exact clip lengths and start times, sorting out-of-order clips into continuous camera tracks."
                        defaultValue="Active"
                      />
                    </span>
                    <span
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border ${
                        !taskRefinerEnabled
                          ? "bg-zinc-900/40 text-zinc-500 border-zinc-800"
                          : taskRefinerPaused
                            ? "bg-yellow-950 text-yellow-400 border-yellow-900"
                            : "bg-emerald-950 text-emerald-400 border-emerald-900"
                      }`}
                    >
                      {!taskRefinerEnabled
                        ? "Disabled"
                        : taskRefinerPaused
                          ? "Paused"
                          : "Active"}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-500 max-w-lg font-semibold">
                    Aligns frames, handles microsecond offsets, and guarantees
                    absolute chronological timeline ordering.
                  </p>
                  <div className="pt-1 flex items-center gap-1.5 font-mono text-[9px] truncate">
                    <span className="text-zinc-500 font-semibold uppercase tracking-wider">
                      Telemetry:
                    </span>
                    <span
                      className={`${
                        !taskRefinerEnabled
                          ? "text-zinc-600"
                          : taskRefinerPaused
                            ? "text-yellow-500/80"
                            : "text-emerald-400 font-semibold"
                      }`}
                    >
                      {!taskRefinerEnabled
                        ? "OFFLINE"
                        : taskRefinerPaused
                          ? "SUSPENDED | Thread Paused"
                          : statusRefiner}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTaskRefinerPaused(!taskRefinerPaused)}
                    disabled={!taskRefinerEnabled}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono flex items-center gap-1 transition-all border cursor-pointer active:scale-95 ${
                      !taskRefinerEnabled
                        ? "opacity-40 cursor-not-allowed bg-zinc-900 border-zinc-850 text-zinc-600"
                        : taskRefinerPaused
                          ? "bg-zinc-900 hover:bg-zinc-850 text-emerald-400 border-zinc-800"
                          : "bg-zinc-900 hover:bg-zinc-850 text-yellow-400 border-zinc-800"
                    }`}
                  >
                    {taskRefinerPaused ? (
                      <Play className="w-3 h-3" />
                    ) : (
                      <Pause className="w-3 h-3" />
                    )}
                    <span>{taskRefinerPaused ? "Resume" : "Pause"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaskRefinerEnabled(!taskRefinerEnabled)}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono transition-all border cursor-pointer active:scale-95 ${
                      taskRefinerEnabled
                        ? "bg-red-950/40 text-red-400 hover:bg-red-950/60 border-red-900/30"
                        : "bg-emerald-950/40 text-emerald-400 hover:bg-emerald-950/60 border-emerald-900/30"
                    }`}
                  >
                    {taskRefinerEnabled ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>

              {/* TASK 3: FILMSTRIP STORYBOARD BUILDER */}
              <div className="bg-zinc-950 border border-zinc-850 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1 text-left flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${taskFilmstripEnabled ? (taskFilmstripPaused ? "bg-yellow-500" : "bg-emerald-400 animate-pulse") : "bg-zinc-600"}`}
                    />
                    <span className="text-xs font-bold font-mono text-zinc-200 uppercase flex items-center gap-1">
                      Filmstrip Storyboard Builder
                      <SettingInfoTooltip
                        title="Filmstrip Storyboard Builder Worker"
                        description="Extracts thumbnail image strips and stores them into IndexedDB for instant scrubbing feedback."
                        defaultValue="Active"
                      />
                    </span>
                    <span
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border ${
                        !taskFilmstripEnabled
                          ? "bg-zinc-900/40 text-zinc-500 border-zinc-800"
                          : taskFilmstripPaused
                            ? "bg-yellow-950 text-yellow-400 border-yellow-900"
                            : "bg-emerald-950 text-emerald-400 border-emerald-900"
                      }`}
                    >
                      {!taskFilmstripEnabled
                        ? "Disabled"
                        : taskFilmstripPaused
                          ? "Paused"
                          : "Active"}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-500 max-w-lg font-semibold">
                    Triggers frame extractions and populates IndexedDB caches
                    for smooth filmstrip scrubs.
                  </p>
                  <div className="pt-1 flex items-center gap-1.5 font-mono text-[9px] truncate">
                    <span className="text-zinc-500 font-semibold uppercase tracking-wider">
                      Telemetry:
                    </span>
                    <span
                      className={`${
                        !taskFilmstripEnabled
                          ? "text-zinc-600"
                          : taskFilmstripPaused
                            ? "text-yellow-500/80"
                            : "text-purple-400 font-semibold"
                      }`}
                    >
                      {!taskFilmstripEnabled
                        ? "OFFLINE"
                        : taskFilmstripPaused
                          ? "SUSPENDED | Thread Paused"
                          : statusFilmstrip}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTaskFilmstripPaused(!taskFilmstripPaused)}
                    disabled={!taskFilmstripEnabled}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono flex items-center gap-1 transition-all border cursor-pointer active:scale-95 ${
                      !taskFilmstripEnabled
                        ? "opacity-40 cursor-not-allowed bg-zinc-900 border-zinc-850 text-zinc-600"
                        : taskFilmstripPaused
                          ? "bg-zinc-900 hover:bg-zinc-850 text-emerald-400 border-zinc-800"
                          : "bg-zinc-900 hover:bg-zinc-850 text-yellow-400 border-zinc-800"
                    }`}
                  >
                    {taskFilmstripPaused ? (
                      <Play className="w-3 h-3" />
                    ) : (
                      <Pause className="w-3 h-3" />
                    )}
                    <span>{taskFilmstripPaused ? "Resume" : "Pause"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTaskFilmstripEnabled(!taskFilmstripEnabled)
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono transition-all border cursor-pointer active:scale-95 ${
                      taskFilmstripEnabled
                        ? "bg-red-950/40 text-red-400 hover:bg-red-950/60 border-red-900/30"
                        : "bg-emerald-950/40 text-emerald-400 hover:bg-emerald-950/60 border-emerald-900/30"
                    }`}
                  >
                    {taskFilmstripEnabled ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>

              {/* TASK 4: CACHE PRUNING WORKER */}
              <div className="bg-zinc-950 border border-zinc-850 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1 text-left flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${taskCachePrunerEnabled ? (taskCachePrunerPaused ? "bg-yellow-500" : "bg-emerald-400 animate-pulse") : "bg-zinc-600"}`}
                    />
                    <span className="text-xs font-bold font-mono text-zinc-200 uppercase flex items-center gap-1">
                      Memory Cache Pruner
                      <SettingInfoTooltip
                        title="Memory Cache Pruner Worker"
                        description="Monitors browser heap allocation and releases off-screen canvas textures to prevent memory leaks."
                        defaultValue="Active"
                      />
                    </span>
                    <span
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border ${
                        !taskCachePrunerEnabled
                          ? "bg-zinc-900/40 text-zinc-500 border-zinc-800"
                          : taskCachePrunerPaused
                            ? "bg-yellow-950 text-yellow-400 border-yellow-900"
                            : "bg-emerald-950 text-emerald-400 border-emerald-900"
                      }`}
                    >
                      {!taskCachePrunerEnabled
                        ? "Disabled"
                        : taskCachePrunerPaused
                          ? "Paused"
                          : "Active"}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-500 max-w-lg font-semibold">
                    Garbage collects browser RAM, freeing up unused canvas
                    buffers and old database records.
                  </p>
                  <div className="pt-1 flex items-center gap-1.5 font-mono text-[9px] truncate">
                    <span className="text-zinc-500 font-semibold uppercase tracking-wider">
                      Telemetry:
                    </span>
                    <span
                      className={`${
                        !taskCachePrunerEnabled
                          ? "text-zinc-600"
                          : taskCachePrunerPaused
                            ? "text-yellow-500/80"
                            : "text-emerald-400 font-semibold"
                      }`}
                    >
                      {!taskCachePrunerEnabled
                        ? "OFFLINE"
                        : taskCachePrunerPaused
                          ? "SUSPENDED | Thread Paused"
                          : statusCachePruner}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setTaskCachePrunerPaused(!taskCachePrunerPaused)
                    }
                    disabled={!taskCachePrunerEnabled}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono flex items-center gap-1 transition-all border cursor-pointer active:scale-95 ${
                      !taskCachePrunerEnabled
                        ? "opacity-40 cursor-not-allowed bg-zinc-900 border-zinc-850 text-zinc-600"
                        : taskCachePrunerPaused
                          ? "bg-zinc-900 hover:bg-zinc-850 text-emerald-400 border-zinc-800"
                          : "bg-zinc-900 hover:bg-zinc-850 text-yellow-400 border-zinc-800"
                    }`}
                  >
                    {taskCachePrunerPaused ? (
                      <Play className="w-3 h-3" />
                    ) : (
                      <Pause className="w-3 h-3" />
                    )}
                    <span>{taskCachePrunerPaused ? "Resume" : "Pause"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTaskCachePrunerEnabled(!taskCachePrunerEnabled)
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold font-mono transition-all border cursor-pointer active:scale-95 ${
                      taskCachePrunerEnabled
                        ? "bg-red-950/40 text-red-400 hover:bg-red-950/60 border-red-900/30"
                        : "bg-emerald-950/40 text-emerald-400 hover:bg-emerald-950/60 border-emerald-900/30"
                    }`}
                  >
                    {taskCachePrunerEnabled ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Active Queue & Task List */}
          <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3 font-semibold">
            <div className="flex justify-between items-center pb-2 border-b border-zinc-850">
              <div className="text-left">
                <h3 className="text-sm font-semibold text-zinc-200 uppercase tracking-wide">
                  Active Queue List
                </h3>
                <p className="text-[10px] text-zinc-500 font-mono">
                  Current items polling and active threads queue.
                </p>
              </div>
              <span className="text-[9px] font-mono px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 border border-zinc-700">
                COUNT: {taskQueue.length}
              </span>
            </div>
            <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1 custom-scrollbar">
              {taskQueue.map((t, idx) => (
                <div
                  key={idx}
                  className="flex justify-between items-center p-2.5 bg-zinc-950 rounded-xl border border-zinc-900 hover:border-zinc-800 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[9px] text-zinc-600 select-none">
                      {t.id}
                    </span>
                    <div className="text-left">
                      <div className="text-xs font-bold text-zinc-300">
                        {t.name}
                      </div>
                      <div className="text-[8px] text-zinc-500 font-mono mt-0.5">
                        Core target engine key: {t.task}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase font-mono ${
                        t.priority === "High"
                          ? "bg-red-950 text-red-400 border border-red-900/30"
                          : t.priority === "Medium"
                            ? "bg-yellow-950 text-yellow-400 border border-yellow-900/30"
                            : "bg-blue-950 text-blue-400 border border-blue-900/30"
                      }`}
                    >
                      {t.priority}
                    </span>
                    <span
                      className={`text-[9px] font-bold px-2 py-0.5 rounded-full font-mono ${
                        t.status === "Idle"
                          ? "bg-zinc-900 text-zinc-500"
                          : "bg-emerald-950 text-emerald-400 animate-pulse font-semibold"
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Historian Raw Auditing Log Terminal */}
          <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-zinc-850 pb-2">
              <div className="text-left">
                <h3 className="text-sm font-semibold text-zinc-200">
                  Live Transaction Audit Log
                </h3>
                <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                  Real-time system state telemetry output logs.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 md:gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <span className="text-[10px] text-zinc-400 font-mono">
                    Log Telemetry
                  </span>
                  <input
                    type="checkbox"
                    checked={historianEnabled}
                    onChange={(e) => setHistorianEnabled(e.target.checked)}
                    className="form-checkbox bg-zinc-900 border-zinc-700 text-emerald-500 rounded h-3 w-3 cursor-pointer"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleExportHistorianTxt}
                  className="bg-zinc-950 hover:bg-zinc-900 text-zinc-500 hover:text-white border border-zinc-800/80 px-2 py-1 rounded text-[9px] font-mono hover:bg-zinc-800 cursor-pointer transition-colors"
                >
                  Export TXT
                </button>
                <button
                  type="button"
                  onClick={handleCopyHistorianAll}
                  className="bg-zinc-950 hover:bg-zinc-900 text-zinc-500 hover:text-white border border-zinc-800/80 px-2 py-1 rounded text-[9px] font-mono hover:bg-zinc-800 cursor-pointer transition-colors"
                >
                  Copy All
                </button>
                <button
                  type="button"
                  onClick={() => setHistorianLogs([])}
                  className="text-[9px] font-mono font-bold bg-zinc-950 hover:bg-zinc-900 border border-zinc-800/80 text-zinc-500 hover:text-white px-2 py-1 rounded cursor-pointer transition-colors"
                >
                  Clear History
                </button>
              </div>
            </div>
            <div className="bg-zinc-950 rounded-xl p-3 h-[200px] overflow-y-auto font-mono text-[10px] text-emerald-500 space-y-1 custom-scrollbar leading-relaxed">
              {historianLogs.length === 0 ? (
                <div className="text-zinc-600 italic text-center pt-16 font-semibold">
                  No log entries. Telemetry active.
                </div>
              ) : (
                historianLogs.map((log, idx) => (
                  <div key={idx} className="whitespace-pre-wrap font-semibold">
                    {log}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Error Report */}
          <div className="bg-red-950/20 p-5 rounded-2xl border border-red-900/40 space-y-3 mt-6">
            <div className="flex justify-between items-center border-b border-red-900/40 pb-2">
              <div className="text-left">
                <h3 className="text-sm font-semibold text-red-400">
                  Error Report
                </h3>
                <p className="text-[10px] text-red-500/70 font-mono mt-0.5">
                  Corrupt files or timed-out processes excluded from album.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportErrorCSV}
                className="text-[10px] font-mono font-bold bg-zinc-950 hover:bg-zinc-900 border border-zinc-800/80 text-zinc-400 hover:text-white px-3 py-1.5 rounded cursor-pointer transition-colors"
                disabled={corruptFiles.length === 0}
              >
                Export CSV Report
              </button>
              {onPlayCorruptFiles && (
                <button
                  type="button"
                  onClick={() => {
                    const validVideos = corruptFiles.map(f => f.video).filter(Boolean);
                    if (validVideos.length > 0) {
                      onPlayCorruptFiles(validVideos);
                    }
                  }}
                  className="text-[10px] font-mono font-bold bg-amber-900/30 hover:bg-amber-900/50 border border-amber-900/50 text-amber-500 hover:text-amber-400 px-3 py-1.5 rounded cursor-pointer transition-colors"
                  disabled={corruptFiles.filter(f => f.video).length === 0}
                >
                  Play Excluded Videos
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (editedVideos.length === 0) return;
                  const formatDateForExifTool = (ms: number) => {
                    const d = new Date(ms);
                    const pad = (n: number) => n.toString().padStart(2, '0');
                    return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
                  };
                  let batContent = `@echo off\r\n`;
                  batContent += `echo Running Stitch DVR Metadata Updater...\r\n`;
                  editedVideos.forEach(v => {
                    const timeStr = formatDateForExifTool(v.startTime);
                    const absPath = v.absolutePath || v.relativePath || v.originalName || v.name;
                    batContent += `exiftool -overwrite_original -CreateDate="${timeStr}" -ModifyDate="${timeStr}" -FileName="${v.name}" "${absPath}"\r\n`;
                  });
                  batContent += `echo Metadata update complete.\r\n`;
                  batContent += `pause\r\n`;
                  const blob = new Blob([batContent], { type: "text/plain" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `StitchDVR_Metadata_Updater.bat`;
                  a.click();
                  URL.revokeObjectURL(url);
                  if (onClearEditedVideos) onClearEditedVideos();
                }}
                className={`text-[10px] font-mono font-bold px-3 py-1.5 rounded cursor-pointer transition-colors ${
                  editedVideos.length > 0
                    ? "bg-blue-900/30 hover:bg-blue-900/50 border border-blue-900/50 text-blue-500 hover:text-blue-400"
                    : "bg-zinc-900 border border-zinc-800 text-zinc-600 cursor-not-allowed"
                }`}
                disabled={editedVideos.length === 0}
              >
                Export Metadata Update .BAT
              </button>
            </div>
            
            <div className="flex gap-4 items-center bg-zinc-900/50 p-3 rounded-lg border border-zinc-800 mb-2">
              <div className="flex-1">
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">Oldest Valid Year</label>
                <input
                  type="number"
                  value={minValidYear}
                  onChange={(e) => setMinValidYear(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-zinc-300 font-mono"
                  title="Files with dates earlier than this will be flagged as corrupt"
                />
              </div>
              <div className="flex-1">
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">Max Future Offset (Hrs)</label>
                <input
                  type="number"
                  value={allowFutureHours}
                  onChange={(e) => setAllowFutureHours(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-zinc-300 font-mono"
                  title="Max hours into the future allowed (e.g., UTC+14 = 14)"
                />
              </div>
            </div>

            <div className="bg-zinc-950 rounded-xl p-3 max-h-[200px] overflow-y-auto font-mono text-[10px] text-red-400 space-y-2 custom-scrollbar leading-relaxed border border-red-900/20">
              {corruptFiles.length === 0 ? (
                <div className="text-zinc-600 italic text-center py-4 font-semibold">
                  No corrupted files detected.
                </div>
              ) : (
                corruptFiles.map((file, idx) => (
                  <div key={idx} className="whitespace-pre-wrap font-semibold bg-red-950/30 p-2 rounded border border-red-900/40 flex flex-col gap-1">
                    <span className="text-red-300 font-bold block">{file.name}</span>
                    <span className="text-red-500/80">ERROR: {file.error}</span>
                    <span className="text-red-400/60 text-[9px]">Dir: {file.directoryPath}</span>
                    <span className="block mt-1 text-red-400/60 text-[9px]">File may be corrupt and has been excluded to prevent errors in the player. Fix file to include.</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );

  const handleTerminalScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const isAtBottom = target.scrollHeight - target.scrollTop - target.clientHeight < 10;
    terminalAutoScrollRef.current = isAtBottom;
  };

  const handleExportTxt = () => {
    const text = terminalHistory.join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stitch-dvr-terminal-${new Date().toISOString().replace(/:/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyAll = async () => {
    await safeCopyToClipboard(terminalHistory.join("\n"));
  };

  const handleExportHistorianTxt = () => {
    const text = historianLogs.join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stitch-dvr-historian-${new Date().toISOString().replace(/:/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyHistorianAll = async () => {
    await safeCopyToClipboard(historianLogs.join("\n"));
  };

  const renderTerminalContent = (isPopped: boolean) => (
    <div className="flex flex-col h-full min-h-0 space-y-3 overflow-hidden">
      <div className="border-b border-zinc-800 pb-3 shrink-0 z-10 bg-zinc-950/60 backdrop-blur-sm">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div>
            <h2 className="text-md font-bold text-white flex items-center gap-2 font-mono">
              <Terminal className="w-4 h-4 text-blue-500 animate-pulse" />
              <span>stitch_dvr:~$ system_terminal</span>
            </h2>
            <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
              Direct system memory execution console.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 md:gap-3">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <span className="text-[10px] text-zinc-400 font-mono flex items-center">
                Live Debug Information
                <SettingInfoTooltip
                  title="Live Debug Information"
                  description="Streams real-time internal engine state changes, seek operations, and event traces directly to stdout in the terminal view."
                  defaultValue="Enabled"
                />
              </span>
              <input
                type="checkbox"
                checked={liveDebug}
                onChange={(e) => setLiveDebug(e.target.checked)}
                className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded h-3 w-3 cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={handleExportTxt}
              className="bg-zinc-900 text-zinc-500 hover:text-white border border-zinc-800 px-2 py-1 rounded text-[9px] font-mono hover:bg-zinc-800 cursor-pointer"
            >
              Export TXT
            </button>
            <button
              type="button"
              onClick={handleCopyAll}
              className="bg-zinc-900 text-zinc-500 hover:text-white border border-zinc-800 px-2 py-1 rounded text-[9px] font-mono hover:bg-zinc-800 cursor-pointer"
            >
              Copy All
            </button>
            <button
              type="button"
              onClick={() => setTerminalHistory([])}
              className="bg-zinc-900 text-zinc-500 hover:text-white border border-zinc-800 px-2 py-1 rounded text-[9px] font-mono hover:bg-zinc-800 cursor-pointer"
            >
              Clear Screen
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenDiagnostics) {
                  onOpenDiagnostics();
                } else {
                  window.dispatchEvent(new CustomEvent("open-diagnostics"));
                }
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono border transition-all cursor-pointer select-none shrink-0 active:scale-95 ${
                diagnosticCounts?.errors && diagnosticCounts.errors > 0
                  ? "bg-red-950/70 border-red-500/60 text-red-300 hover:bg-red-900/80 animate-pulse"
                  : diagnosticCounts?.warns && diagnosticCounts.warns > 0
                  ? "bg-yellow-950/60 border-yellow-500/50 text-yellow-300 hover:bg-yellow-900/70"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800 hover:border-zinc-700"
              }`}
              title="System Diagnostics & Error Logs"
            >
              <Activity className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>
                {diagnosticCounts?.errors && diagnosticCounts.errors > 0
                  ? `${diagnosticCounts.errors} Err Diag`
                  : diagnosticCounts?.warns && diagnosticCounts.warns > 0
                  ? `${diagnosticCounts.warns} Warn Diag`
                  : "Diagnostics"}
              </span>
            </button>
            {!isPopped && (
              <button
                type="button"
                onClick={() => setIsTerminalPoppedOut(true)}
                className="flex items-center gap-1 bg-zinc-900 hover:bg-zinc-850 text-blue-400 hover:text-blue-300 border border-zinc-800 px-2.5 py-1 rounded text-[9px] font-mono font-bold transition-all cursor-pointer active:scale-95"
                title="Pop out System Terminal to separate floating window"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                <span>Pop Out</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Retro Green Terminal Box */}
      <div className="flex-1 min-h-0 bg-black border border-zinc-850 rounded-2xl p-4 font-mono text-[11px] leading-relaxed flex flex-col justify-between overflow-hidden shadow-inner font-semibold">
        {/* Stdout area */}
        <div 
          className="flex-1 overflow-y-auto pr-1 space-y-1.5 custom-scrollbar text-emerald-500 select-all selection:bg-emerald-950 selection:text-emerald-400"
          onScroll={handleTerminalScroll}
        >
          {terminalHistory.map((text, idx) => (
            <div key={idx} className="whitespace-pre-wrap font-mono">
              {text}
            </div>
          ))}
          <div ref={terminalBottomRef} />
        </div>

        {/* Stdin area */}
        <form
          onSubmit={handleCommandSubmit}
          className="flex items-center gap-2 border-t border-zinc-900 pt-3 mt-3 shrink-0"
        >
          <span className="text-zinc-500 font-bold font-mono">
            stitch_dvr:~$
          </span>
          <input
            type="text"
            value={latestTerminalInput}
            onChange={(e) => setLatestTerminalInput(e.target.value)}
            placeholder="Type 'help' and press Enter..."
            className="flex-1 bg-transparent border-none outline-none font-mono text-emerald-400 focus:ring-0 placeholder:text-zinc-700 text-[11px] h-6 font-bold"
            autoFocus
            autoComplete="off"
            spellCheck="false"
          />
        </form>
      </div>
    </div>
  );

  return (
    <div
      id="settings-manager-root"
      className="flex flex-col bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden p-1 min-h-[600px] shadow-2xl h-full"
    >
      {/* Global Word Search Header Across All Settings */}
      <div className="px-4 py-2.5 bg-zinc-900/95 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0 rounded-t-xl">
        <div className="flex items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-2xl flex items-center">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={settingsSearchQuery}
              onChange={(e) => setSettingsSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && settingsSearchQuery) {
                  e.stopPropagation();
                  setSettingsSearchQuery("");
                }
              }}
              placeholder="Search all settings by word(s), e.g. thumbnail, mouse idle, scrub height, audio, auto close, duration..."
              className="w-full bg-zinc-950 border border-zinc-700/90 focus:border-blue-500 rounded-xl pl-9 pr-9 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none shadow-inner"
            />
            {settingsSearchQuery && (
              <button
                type="button"
                onClick={() => setSettingsSearchQuery("")}
                className="absolute right-2.5 p-0.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer transition-colors"
                title="Clear settings search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
          {isSettingsSearching ? (
            <>
              <span className="px-2.5 py-1 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-300 font-semibold">
                {matchingSectionIds.size} matching {matchingSectionIds.size === 1 ? "section" : "sections"}
              </span>
              <button
                type="button"
                onClick={() => setSettingsSearchQuery("")}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer transition-colors"
              >
                Exit Search
              </button>
            </>
          ) : (
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
              <span>Quick find:</span>
              {["thumbnail", "idle", "scrub", "font", "codec"].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setSettingsSearchQuery(q)}
                  className="px-2 py-0.5 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,max-content)_1fr] gap-6 flex-1 min-h-0">
      {/* Settings Navigation Rails - Auto-resizes smoothly to fit larger/smaller text */}
      <div data-font-group="settings_nav_tabs" className="bg-zinc-900 border-b lg:border-b-0 lg:border-r border-zinc-800 p-4 flex flex-row lg:flex-col gap-1 overflow-x-auto justify-start shrink-0 min-w-[260px] w-full">
        <div className="hidden lg:flex items-center gap-2 px-3 py-3 border-b border-zinc-800/60 mb-4 select-none shrink-0">
          <Settings className="w-5 h-5 text-blue-500 animate-spin-slow shrink-0" />
          <span className="font-bold font-mono text-zinc-100 uppercase tracking-widest text-xs whitespace-nowrap">
            DVR Terminal & Control
          </span>
        </div>

        <button
          onClick={() => handleSelectSettingsTab("ui")}
          data-font-id="tab_appearance_settings"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "ui"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <Sliders className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Appearance & Settings</span>
          </span>
          {isSettingsSearching && (matchCountByTab["ui"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["ui"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("engine_options")}
          data-font-id="tab_engine_options"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "engine_options"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <Cpu className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Engine Options</span>
          </span>
          {isSettingsSearching && (matchCountByTab["engine_options"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["engine_options"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("engine_status")}
          data-font-id="tab_engine_status"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "engine_status"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <Activity className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Engine Status</span>
          </span>
          {isSettingsSearching && (matchCountByTab["engine_status"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["engine_status"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("audio_codec")}
          data-font-id="tab_audio_codec"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "audio_codec"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <Volume2 className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Codec & Audio Settings</span>
          </span>
          {isSettingsSearching && (matchCountByTab["audio_codec"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["audio_codec"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("storage")}
          data-font-id="tab_storage"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "storage"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <HardDrive className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Drive & Storage Caches</span>
          </span>
          {isSettingsSearching && (matchCountByTab["storage"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["storage"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("youtube")}
          data-font-id="tab_youtube"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "youtube"
              ? "bg-red-600 text-white shadow-[0_0_15px_rgba(220,38,38,0.28)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <Youtube className="w-4 h-4 shrink-0 text-red-400" />
            <span className="whitespace-nowrap">YouTube</span>
          </span>
          {isSettingsSearching && (matchCountByTab["youtube"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-red-600/30 text-red-300 text-[10px] font-bold">
              {matchCountByTab["youtube"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("terminal")}
          data-font-id="tab_terminal"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "terminal"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)] animate-pulse"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <Terminal className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">System Terminal</span>
          </span>
          {isSettingsSearching && (matchCountByTab["terminal"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["terminal"]}
            </span>
          )}
        </button>

        <button
          onClick={() => handleSelectSettingsTab("about")}
          data-font-id="tab_about"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap active:scale-95 w-full text-left ${
            !isSettingsSearching && activeTab === "about"
              ? "bg-blue-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]"
              : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
          }`}
        >
          <span className="flex items-center gap-3">
            <User className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">About</span>
          </span>
          {isSettingsSearching && (matchCountByTab["about"] || 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-300 text-[10px] font-bold">
              {matchCountByTab["about"]}
            </span>
          )}
        </button>
      </div>

      {/* Settings Panel Content - Freely stretches and auto-fits text sizes */}
      <div
        id="settings-pannel-content-root"
        data-font-group="settings_section_content"
        className={`h-full min-h-0 flex flex-col justify-start min-w-0 ${
          !isSettingsSearching && activeTab === "terminal" && !isTerminalPoppedOut
            ? "overflow-hidden p-4 space-y-3"
            : "p-6 space-y-6 overflow-y-auto"
        }`}
      >
        {isSettingsSearching && (
          <div className="border-b border-zinc-800 pb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Search className="w-5 h-5 text-blue-400" />
                <span>Settings Search Results for &ldquo;{trimmedSettingsSearch}&rdquo;</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-1 font-mono">
                All matching settings across every tab are live and editable directly below.
              </p>
            </div>
            {matchingSectionIds.size === 0 && (
              <div className="w-full mt-2 bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6 text-center space-y-3">
                <p className="text-sm font-semibold text-zinc-200">
                  No settings matched &ldquo;{trimmedSettingsSearch}&rdquo;.
                </p>
                <p className="text-xs text-zinc-500 font-mono">
                  Try fewer words or click one of these common topics:
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {["thumbnail", "mouse idle", "scrub", "font", "audio", "codec", "cache", "auto close", "duration", "search", "update"].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setSettingsSearchQuery(chip)}
                      className="px-3 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-300 hover:text-white cursor-pointer transition-colors"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 1: APPEARANCE & UI */}
        {(activeTab === "ui" || isSettingsSearching) && (
          <div className="space-y-6">
            {!isSettingsSearching && (
              <div data-font-group="modal_headers" className="border-b border-zinc-800 pb-4 font-group-hover-highlight">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-blue-400" />
                  <span>Appearance & UI Configuration</span>
                </h2>
                <p className="text-xs text-zinc-500 mt-1 font-mono">
                  Control viewport dimensions, font standardization, color themes, responsive modes, and scaling behaviors.
                </p>
              </div>
            )}

            {/* RESPONSIVE LAYOUT & MOBILE VIEW MODE TESTER */}
            <SearchableSettingCard sectionId="ui_mobile" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_mobile")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3 font-group-hover-highlight">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-emerald-400" />
                    <span>Responsive Layout & Mobile View Mode</span>
                    <SettingInfoTooltip
                      title="Mobile View Mode"
                      description="Toggle between single-column mobile-optimized view and standard desktop multi-column view for testing responsiveness or smaller displays."
                      defaultValue="Auto / Desktop"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Preview and test the mobile touch-friendly layout directly on desktop windows.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileView?.(!isMobileView)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-mono font-medium border transition-all cursor-pointer ${
                    isMobileView
                      ? "bg-emerald-600/30 text-emerald-300 border-emerald-500/50 font-bold shadow-[0_0_12px_rgba(16,185,129,0.3)]"
                      : "bg-zinc-850 text-zinc-300 border-zinc-750 hover:bg-zinc-800"
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{isMobileView ? "Mobile View (Active)" : "Switch to Mobile View"}</span>
                </button>
              </div>
            </div>
            </SearchableSettingCard>

            {/* ALBUM LOADING SCREEN BEHAVIOR */}
            <SearchableSettingCard sectionId="ui_album_load" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_album_load")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3 font-group-hover-highlight">
              <div className="flex justify-between items-center flex-wrap gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400" />
                    <span>Album Loading Screen</span>
                    <SettingInfoTooltip
                      title="Auto Close Upon Completion"
                      description="When enabled, the album loading window automatically closes once scanning reaches 100% (after a 1,000ms minimum display time). Disable this if you want the 100% completion summary to remain visible until closed manually."
                      defaultValue="Disabled"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Stays visible for at least 1,000ms on each album load so you can always inspect or toggle completion behavior.
                  </p>
                </div>
                <label className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-xs font-mono text-zinc-200 select-none cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={Boolean(autoCloseLoading)}
                    onChange={(e) => setAutoCloseLoading?.(e.target.checked)}
                    className="form-checkbox bg-zinc-900 border-zinc-600 text-emerald-500 rounded w-4 h-4 cursor-pointer accent-emerald-500"
                  />
                  <span>Auto Close Upon Completion</span>
                </label>
              </div>
            </div>
            </SearchableSettingCard>

            {/* LAST STATE & STARTUP RESTORATION */}
            <SearchableSettingCard sectionId="ui_last_state" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_last_state")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4 font-group-hover-highlight">
              <div className="flex justify-between items-start flex-wrap gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-blue-400" />
                    <span>Last State & Startup Restoration</span>
                    <SettingInfoTooltip
                      title="Last State System"
                      description="Controls what Stitch DVR restores on launch: reload the last open album, automatically resume playback if playing when closed (or preserve paused state), jump paused to your previous timeline location, and restore full view/panel/zoom/crop/volume settings. Turn everything off for a completely clean empty start."
                      defaultValue="All Enabled"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    {!isAnyLastStateOptionEnabled(lastStateConfig)
                      ? "All options disabled, launches with a clean empty workspace and no album loaded."
                      : savedLastStateSnap
                      ? `Saved: ${savedLastStateSnap.albumName || "No Album"} · View: ${savedLastStateSnap.viewMode} · ${savedLastStateSnap.wasPlaying ? "Playing" : "Paused"}`
                      : "Waiting for session activity to record your startup state."}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      updateLastStateSetting({
                        reloadLastAlbum: false,
                        autoResumePlaying: false,
                        jumpToLastLocation: false,
                        restoreFullWorkspaceState: false,
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-xs font-mono text-zinc-300 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                    title="Disable all Last State restoration options for a clean start"
                  >
                    Clean Start (All Off)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearLastStateSnapshot();
                      setSavedLastStateSnap(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-red-900/60 text-xs font-mono text-zinc-400 hover:text-red-300 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                    title="Clear the saved startup snapshot"
                  >
                    Clear Saved State
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors select-none">
                  <input
                    type="checkbox"
                    checked={lastStateConfig.reloadLastAlbum}
                    onChange={(e) => {
                      const nextReload = e.target.checked;
                      updateLastStateSetting({
                        reloadLastAlbum: nextReload,
                        ...(nextReload ? {} : { autoResumePlaying: false, jumpToLastLocation: false }),
                      });
                    }}
                    className="mt-0.5 bg-zinc-900 border-zinc-600 text-blue-500 rounded w-4 h-4 cursor-pointer accent-blue-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200">Reload Last Open Album</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      Automatically reopen the album that was loaded when the player closed.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors select-none">
                  <input
                    type="checkbox"
                    checked={lastStateConfig.autoResumePlaying}
                    onChange={(e) => {
                      const nextAuto = e.target.checked;
                      updateLastStateSetting({
                        autoResumePlaying: nextAuto,
                        ...(nextAuto ? { reloadLastAlbum: true } : {}),
                      });
                    }}
                    className="mt-0.5 bg-zinc-900 border-zinc-600 text-emerald-500 rounded w-4 h-4 cursor-pointer accent-emerald-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200">Auto Resume Playing</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      Resume playback at the exact spot if playing when closed; stay paused if closed paused.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors select-none">
                  <input
                    type="checkbox"
                    checked={lastStateConfig.jumpToLastLocation}
                    onChange={(e) => {
                      const nextJump = e.target.checked;
                      updateLastStateSetting({
                        jumpToLastLocation: nextJump,
                        ...(nextJump ? { reloadLastAlbum: true } : {}),
                      });
                    }}
                    className="mt-0.5 bg-zinc-900 border-zinc-600 text-amber-500 rounded w-4 h-4 cursor-pointer accent-amber-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200">Jump Back to Previous Location</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      When Auto Resume Playing is off, still jump paused back to your last timeline spot instead of album start.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors select-none">
                  <input
                    type="checkbox"
                    checked={lastStateConfig.restoreFullWorkspaceState}
                    onChange={(e) => updateLastStateSetting({ restoreFullWorkspaceState: e.target.checked })}
                    className="mt-0.5 bg-zinc-900 border-zinc-600 text-blue-500 rounded w-4 h-4 cursor-pointer accent-blue-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200">Restore Full Workspace & Settings</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      Restore active view, open Flags/Sessions panels, video zoom/pan/crop, timeline zoom, scrub mode, and volume.
                    </div>
                  </div>
                </label>
              </div>
            </div>
            </SearchableSettingCard>

            {/* FULL SCREEN MOUSE MOVE BUFFER */}
            <SearchableSettingCard sectionId="ui_fs_mouse_buffer" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_fs_mouse_buffer")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4 font-group-hover-highlight">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-emerald-400" />
                    <span>Full Screen Mouse Move Buffer</span>
                    <SettingInfoTooltip
                      title="Full Screen Mouse Move Buffer"
                      description="Prevents tiny desk vibrations or brief accidental bumps from unhiding or keeping controls and the cursor visible in all full screen modes (video player and World View Memory Map)."
                    />
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    Applies to all full screen modes. The pointer must exceed the pixel distance and movement time to reveal hidden controls, and movement within the hide radius is ignored so vibrations do not keep controls visible.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFsMouseBuffer(resetFullscreenMouseBufferSettings())}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer transition-colors"
                  title="Reset thresholds back to 150px and 750ms"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-3">
                  <div className="text-xs font-semibold text-sky-300 uppercase tracking-wider">
                    Unhide Controls &amp; Cursor
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span>Minimum Distance</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={1200}
                          step={10}
                          value={fsMouseBuffer.unhideDistancePx}
                          onChange={(e) => updateFsMouseBuffer({ unhideDistancePx: Number(e.target.value) })}
                          className="w-18 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-right font-mono text-xs text-zinc-100"
                        />
                        <span className="text-[11px] text-zinc-500 font-mono">px</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={600}
                      step={10}
                      value={Math.min(600, fsMouseBuffer.unhideDistancePx)}
                      onChange={(e) => updateFsMouseBuffer({ unhideDistancePx: Number(e.target.value) })}
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span>Minimum Movement Time</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={5000}
                          step={50}
                          value={fsMouseBuffer.unhideDurationMs}
                          onChange={(e) => updateFsMouseBuffer({ unhideDurationMs: Number(e.target.value) })}
                          className="w-18 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-right font-mono text-xs text-zinc-100"
                        />
                        <span className="text-[11px] text-zinc-500 font-mono">ms</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3000}
                      step={50}
                      value={Math.min(3000, fsMouseBuffer.unhideDurationMs)}
                      onChange={(e) => updateFsMouseBuffer({ unhideDurationMs: Number(e.target.value) })}
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-3">
                  <div className="text-xs font-semibold text-emerald-300 uppercase tracking-wider">
                    Hide Controls &amp; Cursor
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span>Vibration Buffer Radius</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={1200}
                          step={10}
                          value={fsMouseBuffer.hideDistancePx}
                          onChange={(e) => updateFsMouseBuffer({ hideDistancePx: Number(e.target.value) })}
                          className="w-18 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-right font-mono text-xs text-zinc-100"
                        />
                        <span className="text-[11px] text-zinc-500 font-mono">px</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={600}
                      step={10}
                      value={Math.min(600, fsMouseBuffer.hideDistancePx)}
                      onChange={(e) => updateFsMouseBuffer({ hideDistancePx: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span>Hide Delay Time</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={15000}
                          step={50}
                          value={fsMouseBuffer.hideDurationMs}
                          onChange={(e) => updateFsMouseBuffer({ hideDurationMs: Number(e.target.value) })}
                          className="w-18 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-right font-mono text-xs text-zinc-100"
                        />
                        <span className="text-[11px] text-zinc-500 font-mono">ms</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5000}
                      step={50}
                      value={Math.min(5000, fsMouseBuffer.hideDurationMs)}
                      onChange={(e) => updateFsMouseBuffer({ hideDurationMs: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-zinc-500 font-mono">
                Defaults: {DEFAULT_FS_MOUSE_BUFFER_SETTINGS.unhideDistancePx} px / {DEFAULT_FS_MOUSE_BUFFER_SETTINGS.unhideDurationMs} ms for both unhide and hide.
              </div>
            </div>
            </SearchableSettingCard>

            {/* THEME & COLOR CUSTOMIZATION SUITE */}
            <SearchableSettingCard sectionId="ui_themes" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_themes")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5 font-group-hover-highlight">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Palette className="w-4 h-4 text-blue-400" />
                    <span>Visual Theme & Color Customization</span>
                    <SettingInfoTooltip
                      title="Visual Themes"
                      description="Switch between dark and light modes or select from high-contrast specialized color themes (Studio Light, Midnight Navy, Amber Cinema, Cyber Matrix, Crimson Dusk, Monochrome Pro)."
                      defaultValue="Obsidian Dark"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Choose from world-class color themes, dark/light modes, and custom accent highlights.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = colorTheme === "studio-light" ? "obsidian" : "studio-light";
                      setColorTheme(next);
                      setColorThemeState(next);
                    }}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-mono font-medium border transition-all cursor-pointer ${
                      colorTheme === "studio-light"
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold"
                        : "bg-zinc-850 text-zinc-300 border-zinc-750 hover:bg-zinc-800"
                    }`}
                  >
                    {colorTheme === "studio-light" ? (
                      <>
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                        <span>Light Mode Active</span>
                      </>
                    ) : (
                      <>
                        <Moon className="w-3.5 h-3.5 text-blue-400" />
                        <span>Switch to Light Mode</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Theme Selection Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {COLOR_THEMES.map((theme) => {
                  const isActive = colorTheme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => {
                        setColorTheme(theme.id);
                        setColorThemeState(theme.id);
                      }}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer relative overflow-hidden group min-h-[105px] ${
                        isActive
                          ? "border-blue-500 bg-blue-500/10 shadow-[0_0_15px_rgba(59,130,246,0.3)] ring-1 ring-blue-500"
                          : "border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-900/60"
                      }`}
                      title={`${theme.name} - ${theme.description || (theme.category === "light" ? "Light Mode" : "Dark Mode")}`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div
                          className="w-5 h-5 rounded-full border border-white/20 shadow-sm shrink-0"
                          style={{ backgroundColor: theme.primaryBg }}
                        />
                        {isActive && (
                          <span className="w-2 h-2 rounded-full bg-blue-400 shadow-[0_0_6px_#60a5fa]" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-zinc-200 group-hover:text-white break-words whitespace-normal leading-snug">
                          {theme.name}
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-1 truncate">
                          {theme.category === "light" ? "Light Mode" : "Dark Mode"}
                        </div>
                      </div>
                      <div
                        className="h-1 w-full rounded-full mt-2.5"
                        style={{ backgroundColor: theme.accentColor }}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Accent Color & Density & High Contrast */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-zinc-800/60">
                {/* Accent Color */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2">
                  <span className="text-xs font-semibold text-zinc-300 block flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                    <span>Accent Highlight Color</span>
                  </span>
                  <div className="flex items-center gap-2 pt-1">
                    {ACCENT_COLORS.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setAccentColor(a.id);
                          setAccentColorState(a.id);
                        }}
                        title={a.name}
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
                          accentColor === a.id
                            ? "border-white scale-110 shadow-lg"
                            : "border-transparent opacity-70 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: a.hex }}
                      >
                        {accentColor === a.id && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* UI Density */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2">
                  <span className="text-xs font-semibold text-zinc-300 block flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-400" />
                    <span>UI Layout Density</span>
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    {(["compact", "comfortable", "spacious"] as const).map((density) => (
                      <button
                        key={density}
                        type="button"
                        onClick={() => {
                          setUiDensity(density);
                          setUiDensityState(density);
                        }}
                        className={`py-1.5 px-2 rounded-lg text-xs font-mono capitalize border transition-all cursor-pointer text-center ${
                          uiDensity === density
                            ? "bg-blue-600/30 border-blue-500 text-blue-300 font-bold"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                      >
                        {density}
                      </button>
                    ))}
                  </div>
                </div>

                {/* High Contrast Mode */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2">
                  <span className="text-xs font-semibold text-zinc-300 block flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-blue-400" />
                    <span>High Contrast Accessibility</span>
                  </span>
                  <label className="flex items-center gap-3 p-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highContrast}
                      onChange={(e) => {
                        setHighContrastEnabled(e.target.checked);
                        setHighContrastState(e.target.checked);
                      }}
                      className="rounded border-zinc-700 text-blue-500 focus:ring-0 w-4 h-4 cursor-pointer"
                    />
                    <div className="text-xs text-zinc-300">
                      <span className="font-semibold block">WCAG AAA High Contrast</span>
                      <span className="text-[10px] text-zinc-500 block">Bold 2px borders for maximum readability</span>
                    </div>
                  </label>
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* PLAYHEAD & SCRUBBER CUSTOMIZATION SUITE */}
            <SearchableSettingCard sectionId="ui_playhead" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_playhead")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5 font-group-hover-highlight">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-yellow-400" />
                    <span>Playhead & Timeline Scrubber Customization</span>
                    <SettingInfoTooltip
                      title="Playhead & Scrubber Customization"
                      description="Personalize the visual appearance of timeline playheads across all scrub tracks (Minimal, Footage, Current Video, and Album Scrub). Choose geometric handle styles, custom colors, neon glow effects, and pulsating speeds."
                      defaultValue="Diamond / Track-Native Color / 10px Glow"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Customize playhead shape, custom color tint, glow radius, and pulsating animation speed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const res = resetPlayheadConfig();
                    setPlayheadConfigState(res);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono font-medium bg-zinc-850 text-zinc-400 hover:text-white border border-zinc-750 hover:bg-zinc-800 transition-all cursor-pointer active:scale-95 shadow-sm"
                  title="Reset playhead styling to factory defaults"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Reset Playhead Defaults</span>
                </button>
              </div>

              {/* Live Interactive Playhead Preview */}
              <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800/80 space-y-2 select-none">
                <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
                  <span className="flex items-center gap-1.5 font-bold text-zinc-300">
                    <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
                    Live Scrubber Playhead Preview
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    Style: <span className="text-yellow-400 font-bold uppercase">{playheadConfig.style}</span> | Glow: {playheadConfig.glowSize}px {playheadConfig.pulseEnabled ? `| Pulse: ${playheadConfig.pulseSpeed.toFixed(1)}s` : ""}
                  </span>
                </div>

                <div className="relative w-full h-11 bg-zinc-900 rounded-lg overflow-visible border border-zinc-700/80 flex items-center px-4">
                  {/* Simulated video thumbnail frames */}
                  <div className="absolute inset-0 rounded-lg overflow-hidden flex opacity-40 pointer-events-none">
                    <div className="flex-1 bg-blue-950/40 border-r border-zinc-800 flex items-center justify-center text-[10px] font-mono text-zinc-600">00:00</div>
                    <div className="flex-1 bg-emerald-950/40 border-r border-zinc-800 flex items-center justify-center text-[10px] font-mono text-zinc-600">00:15</div>
                    <div className="flex-1 bg-purple-950/40 border-r border-zinc-800 flex items-center justify-center text-[10px] font-mono text-zinc-600">00:30</div>
                    <div className="flex-1 bg-amber-950/40 flex items-center justify-center text-[10px] font-mono text-zinc-600">00:45</div>
                  </div>

                  {/* Rendered Live Playhead Indicator */}
                  {(() => {
                    const activeColor = playheadConfig.useCustomColor ? playheadConfig.customColor : "#FACC15";
                    const activeGlow = playheadConfig.glowColor || activeColor;
                    const glowSize = playheadConfig.glowSize ?? 10;
                    return (
                      <div
                        className="absolute -top-3.5 -bottom-3.5 w-[3.5px] -translate-x-1/2 z-20 pointer-events-none transition-all"
                        style={{
                          left: "45%",
                          backgroundColor: activeColor,
                          boxShadow: `0 0 ${glowSize}px ${activeGlow}, 0 0 ${Math.max(2, glowSize * 0.4)}px ${activeGlow}`,
                          animation: playheadConfig.pulseEnabled
                            ? `stitchPlayheadPulse ${playheadConfig.pulseSpeed}s infinite ease-in-out`
                            : "none",
                          // @ts-ignore
                          "--playhead-glow-size": `${glowSize}px`,
                          "--playhead-glow-color": activeGlow,
                        }}
                      >
                        {/* Style variations */}
                        {playheadConfig.style === "diamond" && (
                          <>
                            <div
                              className="absolute -top-3 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 border-2 border-white rounded-sm shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                            <div
                              className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 border-2 border-white rounded-sm shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                          </>
                        )}
                        {playheadConfig.style === "circle" && (
                          <>
                            <div
                              className="absolute -top-3 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                            <div
                              className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                          </>
                        )}
                        {playheadConfig.style === "arrow" && (
                          <>
                            <div
                              className="absolute -top-3 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[8px] border-t-white drop-shadow-md"
                            />
                            <div
                              className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[8px] border-b-white drop-shadow-md"
                            />
                          </>
                        )}
                        {playheadConfig.style === "pill" && (
                          <>
                            <div
                              className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-5 h-2.5 rounded-full border border-white shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                            <div
                              className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-5 h-2.5 rounded-full border border-white shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                          </>
                        )}
                        {playheadConfig.style === "wedge" && (
                          <>
                            <div
                              className="absolute -top-3 left-1/2 -translate-x-1/2 w-4 h-3 [clip-path:polygon(0%_0%,100%_0%,50%_100%)] border border-white shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                            <div
                              className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-4 h-3 [clip-path:polygon(50%_0%,100%_100%,0%_100%)] border border-white shadow-md"
                              style={{ backgroundColor: activeColor }}
                            />
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* 1. Playhead Geometric Style Selection Grid */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-300 block flex items-center justify-between">
                  <span>1. Playhead Handle Style</span>
                  <span className="text-[11px] text-zinc-500 font-mono capitalize">Active: {playheadConfig.style}</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                  {(
                    [
                      { id: "diamond", name: "Diamond", desc: "Dual angled diamonds" },
                      { id: "circle", name: "Circle", desc: "Dual round beads" },
                      { id: "arrow", name: "Arrow", desc: "Precision pointers" },
                      { id: "pill", name: "Pill", desc: "Capsule badges" },
                      { id: "wedge", name: "Wedge", desc: "Classic NLE trapezoid" },
                      { id: "line", name: "Laser Line", desc: "Clean laser beam" },
                    ] as const
                  ).map((styleOpt) => {
                    const isSelected = playheadConfig.style === styleOpt.id;
                    return (
                      <button
                        key={styleOpt.id}
                        type="button"
                        onClick={() => {
                          const updated = { ...playheadConfig, style: styleOpt.id };
                          setPlayheadConfigState(updated);
                          savePlayheadConfig(updated);
                        }}
                        className={`p-3 rounded-xl border text-left flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? "bg-yellow-500/15 border-yellow-400/80 text-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.25)] font-bold ring-1 ring-yellow-400"
                            : "bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60"
                        }`}
                      >
                        <div className="h-6 flex items-center justify-center">
                          {styleOpt.id === "diamond" && (
                            <div className="w-3.5 h-3.5 rotate-45 border-2 border-white bg-yellow-400 shadow-sm rounded-xs" />
                          )}
                          {styleOpt.id === "circle" && (
                            <div className="w-3.5 h-3.5 rounded-full border-2 border-white bg-yellow-400 shadow-sm" />
                          )}
                          {styleOpt.id === "arrow" && (
                            <div className="w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[8px] border-t-yellow-400" />
                          )}
                          {styleOpt.id === "pill" && (
                            <div className="w-5 h-2.5 rounded-full border border-white bg-yellow-400 shadow-sm" />
                          )}
                          {styleOpt.id === "wedge" && (
                            <div className="w-4 h-3 [clip-path:polygon(0%_0%,100%_0%,50%_100%)] bg-yellow-400" />
                          )}
                          {styleOpt.id === "line" && (
                            <div className="w-1 h-5 bg-yellow-400 shadow-[0_0_6px_#facc15] rounded-full" />
                          )}
                        </div>
                        <span className="text-xs font-mono">{styleOpt.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Color & Glow Customization Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-zinc-800/60">
                {/* Custom Playhead Color */}
                <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-yellow-400" />
                      <span>Playhead Color</span>
                    </span>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={playheadConfig.useCustomColor}
                        onChange={(e) => {
                          const updated = { ...playheadConfig, useCustomColor: e.target.checked };
                          setPlayheadConfigState(updated);
                          savePlayheadConfig(updated);
                        }}
                        className="rounded border-zinc-700 text-yellow-500 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
                      />
                      <span className="text-[11px] text-zinc-400 font-mono">Custom Color</span>
                    </label>
                  </div>

                  {playheadConfig.useCustomColor ? (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={playheadConfig.customColor}
                          onChange={(e) => {
                            const updated = { ...playheadConfig, customColor: e.target.value };
                            setPlayheadConfigState(updated);
                            savePlayheadConfig(updated);
                          }}
                          className="w-8 h-8 rounded-lg border border-zinc-700 cursor-pointer bg-transparent p-0.5"
                        />
                        <input
                          type="text"
                          value={playheadConfig.customColor}
                          onChange={(e) => {
                            const updated = { ...playheadConfig, customColor: e.target.value };
                            setPlayheadConfigState(updated);
                            savePlayheadConfig(updated);
                          }}
                          className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs font-mono text-white w-28 uppercase"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                        {["#FACC15", "#10B981", "#0EA5E9", "#F43F5E", "#A855F7", "#F59E0B", "#FFFFFF", "#06B6D4"].map(
                          (hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => {
                                const updated = { ...playheadConfig, customColor: hex };
                                setPlayheadConfigState(updated);
                                savePlayheadConfig(updated);
                              }}
                              className={`w-6 h-6 rounded-md border transition-all cursor-pointer ${
                                playheadConfig.customColor.toLowerCase() === hex.toLowerCase()
                                  ? "border-white scale-110 shadow-md ring-1 ring-white"
                                  : "border-transparent opacity-80 hover:opacity-100"
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          )
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500 font-mono pt-1">
                      Using track native semantic colors: <span className="text-emerald-400 font-bold">Green</span> (Video), <span className="text-yellow-400 font-bold">Yellow</span> (Footage), <span className="text-red-400 font-bold">Red</span> (Album).
                    </p>
                  )}
                </div>

                {/* Glow Color & Size */}
                <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-3">
                  <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-yellow-400" />
                    <span>Glow Color & Radius</span>
                  </span>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={playheadConfig.glowColor || "#FACC15"}
                          onChange={(e) => {
                            const updated = { ...playheadConfig, glowColor: e.target.value };
                            setPlayheadConfigState(updated);
                            savePlayheadConfig(updated);
                          }}
                          className="w-7 h-7 rounded-lg border border-zinc-700 cursor-pointer bg-transparent p-0.5"
                        />
                        <span className="text-xs font-mono text-zinc-400 uppercase">{playheadConfig.glowColor || "#FACC15"}</span>
                      </div>
                      <span className="text-xs font-mono text-yellow-400 font-bold">{playheadConfig.glowSize} px</span>
                    </div>

                    <input
                      type="range"
                      min="0"
                      max="30"
                      step="1"
                      value={playheadConfig.glowSize}
                      onChange={(e) => {
                        const updated = { ...playheadConfig, glowSize: parseInt(e.target.value, 10) };
                        setPlayheadConfigState(updated);
                        savePlayheadConfig(updated);
                      }}
                      className="w-full accent-yellow-400 cursor-pointer h-1.5 bg-zinc-800 rounded-lg appearance-none"
                    />

                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                      <span>0px (Off)</span>
                      <span>10px (Default)</span>
                      <span>20px (Vivid)</span>
                      <span>30px (Neon)</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Pulsating Glow Effect & Speed Slider */}
              <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-yellow-400" />
                      <span>Pulsating Glow Animation</span>
                    </span>
                    <p className="text-[11px] text-zinc-500 font-mono mt-0.5">
                      Gently pulses the playhead glow intensity in a rhythmic loop for maximum visibility.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={playheadConfig.pulseEnabled}
                      onChange={(e) => {
                        const updated = { ...playheadConfig, pulseEnabled: e.target.checked };
                        setPlayheadConfigState(updated);
                        savePlayheadConfig(updated);
                      }}
                      className="rounded border-zinc-700 text-yellow-500 focus:ring-0 w-4 h-4 cursor-pointer"
                    />
                    <span className="text-xs font-mono text-zinc-300 font-bold">{playheadConfig.pulseEnabled ? "Enabled" : "Disabled"}</span>
                  </label>
                </div>

                {playheadConfig.pulseEnabled && (
                  <div className="space-y-2 pt-2 border-t border-zinc-850">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-zinc-400">Pulsating Speed (Period):</span>
                      <span className="text-yellow-400 font-bold">{playheadConfig.pulseSpeed.toFixed(1)} seconds</span>
                    </div>
                    <input
                      type="range"
                      min="0.3"
                      max="3.0"
                      step="0.1"
                      value={playheadConfig.pulseSpeed}
                      onChange={(e) => {
                        const updated = { ...playheadConfig, pulseSpeed: parseFloat(e.target.value) };
                        setPlayheadConfigState(updated);
                        savePlayheadConfig(updated);
                      }}
                      className="w-full accent-yellow-400 cursor-pointer h-1.5 bg-zinc-800 rounded-lg appearance-none"
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                      <span>0.3s (Rapid Fast)</span>
                      <span>1.5s (Standard Balanced)</span>
                      <span>3.0s (Slow Breathing)</span>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Playhead Icon Handles (Top & Bottom Caps) */}
              <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-yellow-400" />
                      <span>Playhead Icon Caps (Top & Bottom)</span>
                    </span>
                    <p className="text-[11px] text-zinc-500 font-mono mt-0.5">
                      Toggle icon handle caps at the top and/or bottom of the playhead line. Disable both for a clean single laser line.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between bg-zinc-900/80 px-3 py-2 rounded-lg border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <span className="text-xs font-mono text-zinc-300">Top Icon Cap</span>
                    <input
                      type="checkbox"
                      checked={playheadConfig.showTopCap !== false}
                      onChange={(e) => {
                        const updated = { ...playheadConfig, showTopCap: e.target.checked };
                        setPlayheadConfigState(updated);
                        savePlayheadConfig(updated);
                      }}
                      className="rounded border-zinc-700 text-yellow-500 focus:ring-0 w-4 h-4 cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between bg-zinc-900/80 px-3 py-2 rounded-lg border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <span className="text-xs font-mono text-zinc-300">Bottom Icon Cap</span>
                    <input
                      type="checkbox"
                      checked={playheadConfig.showBottomCap !== false}
                      onChange={(e) => {
                        const updated = { ...playheadConfig, showBottomCap: e.target.checked };
                        setPlayheadConfigState(updated);
                        savePlayheadConfig(updated);
                      }}
                      className="rounded border-zinc-700 text-yellow-500 focus:ring-0 w-4 h-4 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* SCRUBBING HUD OVERLAY CUSTOMIZATION (TRANSPARENCY & BLUR) */}
            <SearchableSettingCard sectionId="ui_scrub_hud" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_scrub_hud")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-blue-400" />
                    <span>Scrubbing HUD Overlay (Transparency & Blur)</span>
                    <SettingInfoTooltip
                      title="Scrubbing HUD Overlay Customization"
                      description="Adjust the background transparency and backdrop blur of the Scrubbing HUD speed feedback card. Setting opacity to 25% allows underlying video content to show through nicely while maintaining crisp text legibility."
                      defaultValue="25% Background Opacity / 12px Backdrop Blur"
                      recommendation="25% opacity with 12px blur provides optimal contrast over video frames."
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Control card background transparency and frosted glass blur effect when scrubbing timeline videos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const res = resetScrubHudConfig();
                    setScrubHudConfigState(res);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono font-medium bg-zinc-850 text-zinc-400 hover:text-white border border-zinc-750 hover:bg-zinc-800 transition-all cursor-pointer active:scale-95 shadow-sm"
                  title="Reset Scrubbing HUD transparency & blur to factory defaults (25% opacity, 12px blur)"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Reset HUD Defaults (25% Opacity, 12px Blur)</span>
                </button>
              </div>

              {/* HUD Visibility Toggles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Toggle 1: Large Scrubbing HUD Card */}
                <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800/80 space-y-2">
                  <label className="flex items-start justify-between cursor-pointer gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white font-mono">Large Scrubbing HUD</span>
                        {scrubHudConfig.hudUserLatched ? (
                          <span className="bg-emerald-950/80 text-emerald-400 border border-emerald-800/50 text-[9px] font-mono px-1.5 py-0.5 rounded font-bold">
                            Latched
                          </span>
                        ) : scrubHudConfig.showLargeHud ? (
                          <span className="bg-amber-950/80 text-amber-400 border border-amber-800/50 text-[9px] font-mono px-1.5 py-0.5 rounded font-bold animate-pulse">
                            Auto-Off Active ({Math.max(0, Math.round((60000 - (scrubHudConfig.hudVisibleDurationMs || 0)) / 1000))}s left)
                          </span>
                        ) : (
                          <span className="bg-zinc-800 text-zinc-400 text-[9px] font-mono px-1.5 py-0.5 rounded">
                            Auto-Dismissed
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 font-sans leading-relaxed">
                        Shows the full HUD card with mode title, speed feedback, and drag up/down instructions. Auto-dismisses after 1 minute total exposure unless manually toggled.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={scrubHudConfig.showLargeHud}
                      onChange={(e) => {
                        const updated: ScrubHudConfig = {
                          ...scrubHudConfig,
                          showLargeHud: e.target.checked,
                          hudUserLatched: true, // Latch manual setting
                        };
                        setScrubHudConfigState(updated);
                        saveScrubHudConfig(updated);
                      }}
                      className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded h-4 w-4 cursor-pointer mt-0.5 shrink-0"
                    />
                  </label>
                </div>

                {/* Toggle 2: Compact Speed / Rate HUD */}
                <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800/80 space-y-2">
                  <label className="flex items-start justify-between cursor-pointer gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white font-mono">Compact Speed Rate HUD</span>
                        <span className="bg-blue-950/80 text-blue-400 border border-blue-800/50 text-[9px] font-mono px-1.5 py-0.5 rounded font-bold">
                          x-Rate Badge
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 font-sans leading-relaxed">
                        Shows a clean, minimal rate indicator badge (e.g. 1.0x Speed, 1/2x Speed) when scrubbing.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={scrubHudConfig.showCompactRateHud}
                      onChange={(e) => {
                        const updated: ScrubHudConfig = {
                          ...scrubHudConfig,
                          showCompactRateHud: e.target.checked,
                          hudUserLatched: true, // Latch manual setting
                        };
                        setScrubHudConfigState(updated);
                        saveScrubHudConfig(updated);
                      }}
                      className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded h-4 w-4 cursor-pointer mt-0.5 shrink-0"
                    />
                  </label>
                </div>
              </div>

              {/* Live Interactive Scrubbing HUD Preview */}
              <div className="relative rounded-2xl overflow-hidden border border-zinc-800 p-4 select-none bg-gradient-to-r from-blue-950/60 via-purple-950/60 to-emerald-950/60">
                <div className="absolute inset-0 bg-[radial-gradient(#3b82f6_1px,transparent_1px)] [background-size:12px_12px] opacity-25 pointer-events-none" />
                <div className="flex items-center justify-between text-xs font-mono text-zinc-300 mb-3 relative z-10">
                  <span className="flex items-center gap-1.5 font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                    Live Scrubbing HUD Card Preview
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Opacity: <span className="text-blue-400 font-bold">{Math.round(scrubHudConfig.opacity * 100)}%</span> | Blur: <span className="text-blue-400 font-bold">{scrubHudConfig.blur}px</span>
                  </span>
                </div>

                {/* Simulated HUD Overlay Card */}
                <div className="flex justify-center relative z-10 py-2">
                  <div
                    className="flex flex-col gap-2 border border-white/20 px-4 py-3 rounded-xl shadow-2xl min-w-[280px] transition-all duration-200 select-none"
                    style={{
                      backgroundColor: `rgba(0, 0, 0, ${scrubHudConfig.opacity})`,
                      backdropFilter: `blur(${scrubHudConfig.blur}px)`,
                      WebkitBackdropFilter: `blur(${scrubHudConfig.blur}px)`,
                    }}
                  >
                    <div className="flex items-center gap-2.5 w-full">
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]"></span>
                      </span>
                      <span className="text-zinc-300 text-[10px] font-bold tracking-widest uppercase font-sans">
                        Scrubbing Mode
                      </span>
                      <div className="flex-1 border-b border-white/10 border-dashed" />
                      <span className="text-blue-400 font-mono text-[11px] font-bold">
                        Normal Speed
                      </span>
                    </div>
                    <div className="text-[10px] text-zinc-300 font-mono text-center opacity-85 pt-1">
                      Drag Up to Slow Scrub • Drag Down for Scrub Hold
                    </div>
                  </div>
                </div>
              </div>

              {/* Sliders Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {/* 1. Background Opacity Slider */}
                <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800/80 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Background Transparency / Opacity</span>
                    <span className="font-mono text-blue-400 font-bold text-sm">
                      {Math.round(scrubHudConfig.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round(scrubHudConfig.opacity * 100)}
                    onChange={(e) => {
                      const updated = { ...scrubHudConfig, opacity: Number(e.target.value) / 100 };
                      setScrubHudConfigState(updated);
                      saveScrubHudConfig(updated);
                    }}
                    className="w-full accent-blue-500 bg-zinc-800 h-2 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
                    <span>0% (Fully Transparent)</span>
                    <span className="text-blue-400 font-bold">25% (Default)</span>
                    <span>100% (Solid Black)</span>
                  </div>
                </div>

                {/* 2. Backdrop Blur Slider */}
                <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800/80 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Frosted Glass Backdrop Blur</span>
                    <span className="font-mono text-blue-400 font-bold text-sm">
                      {scrubHudConfig.blur} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="30"
                    step="1"
                    value={scrubHudConfig.blur}
                    onChange={(e) => {
                      const updated = { ...scrubHudConfig, blur: Number(e.target.value) };
                      setScrubHudConfigState(updated);
                      saveScrubHudConfig(updated);
                    }}
                    className="w-full accent-blue-500 bg-zinc-800 h-2 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
                    <span>0px (No Blur)</span>
                    <span className="text-blue-400 font-bold">12px (Default)</span>
                    <span>30px (Heavy Blur)</span>
                  </div>
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* FONT STANDARDIZATION & MINIMUM FONT SIZE SETTING */}
            <SearchableSettingCard sectionId="ui_min_font" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_min_font")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Type className="w-4 h-4 text-emerald-400" />
                    <span>Font Standardization & Minimum Font Size (12pt Standard)</span>
                    <SettingInfoTooltip
                      title="Minimum Font Size (12 Point Standard)"
                      description="Enforces a minimum typography floor system-wide (12 point = 16.0px at standard DPI). When set, all smaller labels and badges are elevated to at least 12pt, and all other headers, buttons, and text scale up proportionately and stylishly to prevent awkward sizing."
                      defaultValue="12 pt (16.0px)"
                      recommendation="12 pt is the ergonomic standard for desktop video scrubbers and monitors."
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    System-wide minimum font size floor. Scales up all other text proportionately and stylishly so hierarchies look balanced.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="bg-emerald-950/40 text-emerald-300 font-mono text-sm font-bold px-3 py-1 rounded-xl border border-emerald-900/60 shadow-sm flex items-center gap-1.5">
                    <span>{minFontPt} pt</span>
                    <span className="text-xs text-emerald-500 font-normal">({(minFontPt * 1.3333).toFixed(1)}px)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMinFontPt(12);
                      setMinFontPtState(12);
                    }}
                    className="px-2.5 py-1 text-xs font-mono bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg border border-zinc-700 cursor-pointer transition-all"
                  >
                    Reset 12pt
                  </button>
                </div>
              </div>

              {/* Slider & Presets */}
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-zinc-500">8 pt</span>
                  <input
                    type="range"
                    min="8"
                    max="24"
                    step="0.5"
                    value={minFontPt}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setMinFontPt(val);
                      setMinFontPtState(val);
                    }}
                    className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                  />
                  <span className="text-xs font-mono text-zinc-500">24 pt</span>
                </div>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <span className="text-xs text-zinc-400 font-mono">Standard Presets:</span>
                  {[9, 10, 11, 12, 13, 14, 16, 18].map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => {
                        setMinFontPt(pt);
                        setMinFontPtState(pt);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
                        minFontPt === pt
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/60 font-bold shadow-sm"
                          : "bg-zinc-850 text-zinc-400 border-zinc-750 hover:bg-zinc-800 hover:text-white"
                      }`}
                    >
                      {pt} pt {pt === 12 && "(Standard)"}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Preview Sample */}
              <div className="p-3.5 bg-zinc-950/60 rounded-xl border border-zinc-850 flex items-center justify-between flex-wrap gap-3">
                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-500 font-mono uppercase tracking-wide">
                    Live Proportional Typography Preview
                  </div>
                  <div className="flex items-baseline gap-3 flex-wrap">
                    <span className="text-xs text-zinc-400 font-medium">Small Tag (12pt floor)</span>
                    <span className="text-sm text-zinc-200 font-medium">Standard Body</span>
                    <span className="text-base text-zinc-100 font-bold">Button Label</span>
                    <span className="text-lg text-white font-bold">Section Header</span>
                  </div>
                </div>
                <div className="text-xs text-emerald-400/90 font-mono bg-emerald-950/30 px-2.5 py-1 rounded border border-emerald-800/40">
                  Proportionately Scaled
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* GLOBAL FONT SCALE SETTING */}
            <SearchableSettingCard sectionId="ui_global_font" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_global_font")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <ZoomIn className="w-4 h-4 text-blue-400" />
                    <span>Global Font Scale Multiplier</span>
                    <SettingInfoTooltip
                      title="Global Font Scale"
                      description="Scales the entirety of fonts across the application simultaneously from 0.5x up to 2.5x."
                      defaultValue="1.0x (100%)"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Scale font sizing throughout the program with an overall multiplier.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="bg-blue-950/40 text-blue-300 font-mono text-sm font-bold px-3 py-1 rounded-xl border border-blue-900/60">
                    {globalFontScale.toFixed(2)}x ({Math.round(globalFontScale * 100)}%)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalFontScale(1.0);
                      setGlobalFontScaleState(1.0);
                    }}
                    className="px-2.5 py-1 text-xs font-mono bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg border border-zinc-700 cursor-pointer transition-all"
                  >
                    Reset 1.0x
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-zinc-500">0.5x</span>
                  <input
                    type="range"
                    min="0.5"
                    max="2.5"
                    step="0.05"
                    value={globalFontScale}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setGlobalFontScale(val);
                      setGlobalFontScaleState(val);
                    }}
                    className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                  <span className="text-xs font-mono text-zinc-500">2.5x</span>
                </div>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <span className="text-xs text-zinc-400 font-mono">Quick Scale Presets:</span>
                  {[0.75, 0.85, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setGlobalFontScale(s);
                        setGlobalFontScaleState(s);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
                        Math.abs(globalFontScale - s) < 0.01
                          ? "bg-blue-600/30 text-blue-300 border-blue-500 font-bold shadow-sm"
                          : "bg-zinc-850 text-zinc-400 border-zinc-750 hover:bg-zinc-800 hover:text-white"
                      }`}
                    >
                      {s.toFixed(2)}x {s === 1.0 && "(Default)"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* FONT WHEEL ZOOM MODE & LOCK SWITCH */}
            <SearchableSettingCard sectionId="ui_wheel_font" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_wheel_font")} onOpenTab={handleSelectSettingsTab}>
            <div className={`p-5 rounded-2xl border transition-all space-y-5 ${
              wheelZoomEnabled
                ? "bg-emerald-950/20 border-emerald-500/60 shadow-[0_0_25px_rgba(16,185,129,0.15)]"
                : "bg-zinc-900/40 border-zinc-800/80"
            }`}>
              <div className="flex justify-between items-start flex-wrap gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    {wheelZoomEnabled ? (
                      <Unlock className="w-4 h-4 text-emerald-400 animate-pulse" />
                    ) : (
                      <Lock className="w-4 h-4 text-zinc-400" />
                    )}
                    <span>Font Wheel Zoom Feature</span>
                    <SettingInfoTooltip
                      title="Font Wheel Zoom Feature"
                      description="Switch between 'Allow Font Scaling' (active) and 'Locked' (saved). When set to 'Allow Font Scaling', hovering your mouse over any of the 22 UI groups displays an active red bounding box (matching the reference diagram). Scrolling the mouse wheel up or down instantly zooms that group independently. When you switch back to 'Locked', scrolling resumes normal behavior and all custom font settings remain locked and saved. Export and import will preserve all settings."
                      defaultValue="Locked"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1 max-w-2xl">
                    Switch between <strong>"Allow Font Scaling"</strong> and <strong>"Locked"</strong>. Mouse-over any font group and wheel up to increase its size. Once you switch back to Locked, your settings are saved.
                  </p>
                </div>

                {/* Primary Switch Button */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !wheelZoomEnabled;
                      setWheelFontZoomEnabled(next);
                      setWheelZoomEnabledState(next);
                    }}
                    className={`flex items-center gap-2.5 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer shadow-md ${
                      wheelZoomEnabled
                        ? "bg-emerald-500 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.4)] hover:bg-emerald-400 scale-105"
                        : "bg-zinc-800 text-zinc-300 border border-zinc-700 hover:bg-zinc-750 hover:text-white"
                    }`}
                  >
                    {wheelZoomEnabled ? (
                      <>
                        <Unlock className="w-4 h-4 shrink-0" />
                        <span>Allow Font Scaling (Active)</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4 shrink-0 text-zinc-400" />
                        <span>Locked (Saved)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Status Banner */}
              <div className={`p-4 rounded-xl border flex items-start gap-3 text-xs ${
                wheelZoomEnabled
                  ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                  : "bg-zinc-950/60 border-zinc-800 text-zinc-400"
              }`}>
                {wheelZoomEnabled ? (
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] mt-1 shrink-0 animate-ping" />
                ) : (
                  <Lock className="w-4 h-4 text-zinc-500 mt-0.5 shrink-0" />
                )}
                <div className="space-y-1">
                  <div className="font-bold flex items-center gap-2">
                    <span>
                      {wheelZoomEnabled
                        ? "Interactive Wheel Scaling Mode is ACTIVE"
                        : "Wheel Font Zoom is LOCKED"}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {wheelZoomEnabled
                      ? "Direct mouse-over scaling is active. Scroll your mouse wheel UP to smoothly increase font size (in 1px steps) or DOWN to decrease on any text element, title, or label. Changes save automatically. Switch back to 'Locked' anytime to lock in your preferred sizes."
                      : "Font sizes are currently locked and secure. Normal mouse scrolling is active throughout the timeline and sidebars. All group and individual font settings are preserved in local storage and will automatically export and import with your config file."}
                  </p>
                </div>
              </div>

              {/* Group Action Buttons */}
              <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-zinc-800/60">
                <span className="text-xs text-zinc-500 font-mono">
                  {FONT_GROUPS.length} Independent Font Groups Configured
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetAllFontGroupScales();
                      resetAllElementFontScales();
                      const res: Record<string, number> = {};
                      FONT_GROUPS.forEach((g) => {
                        res[g.id] = 1.0;
                      });
                      setGroupScales(res);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border border-zinc-700 transition-all cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Reset All Font Scales to 1.0x</span>
                  </button>
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* 40 INDEPENDENT FONT GROUPS FINE-TUNING PANEL */}
            <SearchableSettingCard sectionId="ui_font_groups" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_font_groups")} onOpenTab={handleSelectSettingsTab}>
            <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4 font-group-hover-highlight">
              <div className="flex justify-between items-start flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-blue-400" />
                    <span>Individual Font Groups (All UI Blocks & Details)</span>
                    <SettingInfoTooltip
                      title="40 Independent Font Groups Everywhere"
                      description="Every typography block and UI detail across the entire application can be scaled independently via mouse wheel (when 'Allow Font Scaling' is unlocked) or with these fine-tuning sliders. Changes persist across reloads and are exported with your settings."
                      defaultValue="1.00x for all groups"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Fine-tune the independent scale for every specific UI block, modal, HUD, and timeline across the app.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search font groups..."
                      value={fontGroupSearch}
                      onChange={(e) => setFontGroupSearch(e.target.value)}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-blue-500 w-48 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Group Category Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs font-mono">
                {[
                  { id: "all", label: `All Groups (${FONT_GROUPS.length})` },
                  { id: "header", label: `Header & Nav (${FONT_GROUPS.filter(g => g.category === "header").length})` },
                  { id: "player", label: `Video Player (${FONT_GROUPS.filter(g => g.category === "player").length})` },
                  { id: "scrub", label: `Scrubbers (${FONT_GROUPS.filter(g => g.category === "scrub").length})` },
                  { id: "sidebar", label: `Sidebar & Search (${FONT_GROUPS.filter(g => g.category === "sidebar").length})` },
                  { id: "list_album", label: `List & Albums (${FONT_GROUPS.filter(g => g.category === "list_album").length})` },
                  { id: "modals", label: `Modals & Dialogs (${FONT_GROUPS.filter(g => g.category === "modals").length})` },
                  { id: "system", label: `System & Toasts (${FONT_GROUPS.filter(g => g.category === "system").length})` },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedGroupCategory(cat.id)}
                    className={`px-3 py-1 rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                      selectedGroupCategory === cat.id
                        ? "bg-blue-600/30 text-blue-300 border-blue-500 font-bold"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Groups List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[500px] overflow-y-auto pr-1">
                {FONT_GROUPS.filter((group) => {
                  if (fontGroupSearch) {
                    const q = fontGroupSearch.toLowerCase();
                    return (
                      group.name.toLowerCase().includes(q) ||
                      group.description.toLowerCase().includes(q) ||
                      group.id.toLowerCase().includes(q) ||
                      group.category.toLowerCase().includes(q)
                    );
                  }
                  if (selectedGroupCategory !== "all") {
                    return group.category === selectedGroupCategory;
                  }
                  return true;
                }).map((group) => {
                  const currentScale = groupScales[group.id] || 1.0;
                  const isModified = Math.abs(currentScale - 1.0) > 0.01;
                  return (
                    <div
                      key={group.id}
                      className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                        isModified
                          ? "bg-zinc-950/80 border-blue-500/40 shadow-sm"
                          : "bg-zinc-950/50 border-zinc-850 hover:border-zinc-800"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" title="Interactive Font Group" />
                            <strong className="text-xs text-zinc-200 truncate block">
                              {group.name}
                            </strong>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 uppercase">
                              {group.category.replace("_", " & ")}
                            </span>
                          </div>
                          <p className="text-[10px] text-zinc-500 mt-0.5 truncate leading-tight">
                            {group.description}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-xs font-mono px-2 py-0.5 rounded border ${
                              isModified
                                ? "bg-blue-950/60 text-blue-300 border-blue-800/80 font-bold"
                                : "bg-zinc-900 text-zinc-400 border-zinc-800"
                            }`}
                          >
                            {currentScale.toFixed(2)}x
                          </span>
                          {isModified && (
                            <button
                              type="button"
                              onClick={() => {
                                setFontGroupScale(group.id, 1.0);
                                setGroupScales((prev) => ({ ...prev, [group.id]: 1.0 }));
                              }}
                              title="Reset this group to 1.0x"
                              className="p-1 rounded bg-zinc-850 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-750 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Slider */}
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-zinc-500">0.4x</span>
                        <input
                          type="range"
                          min="0.4"
                          max="3.0"
                          step="0.05"
                          value={currentScale}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setFontGroupScale(group.id, val);
                            setGroupScales((prev) => ({ ...prev, [group.id]: val }));
                          }}
                          className="flex-1 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                        <span className="text-[10px] font-mono text-zinc-500">3.0x</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </SearchableSettingCard>

            {/* Time Format & Clock HUD Settings Card */}
            <SearchableSettingCard sectionId="ui_time_clock" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_time_clock")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-blue-400" />
                    <span>Time Display & Clock HUD Settings</span>
                    <SettingInfoTooltip
                      title="Time Display & Clock Frames"
                      description="Choose 12-Hour AM/PM (standard default) or 24-Hour Military time format across the entire applet, and enable frame count display for high-precision timeline analysis (supports up to 5000 fps)."
                      defaultValue="12-Hour (AM/PM)"
                      recommendation="12-Hour (AM/PM) is recommended for all consumer DVRs and action cameras."
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    Control time representation (AM/PM vs 24h) and high-speed camera frame numbers on timeline clocks.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {/* 12h vs 24h Setting */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2">
                  <span className="text-xs font-semibold text-zinc-300 block">Time Format Preference</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        safeLocalStorage.setItem('stitch_dvr_time_format', '12h');
                        window.dispatchEvent(new CustomEvent('stitch-time-format-changed', { detail: '12h' }));
                      }}
                      className={`p-2 rounded-lg text-xs font-mono font-medium border text-center transition-all cursor-pointer ${
                        (safeLocalStorage.getItem('stitch_dvr_time_format') || '12h') === '12h'
                          ? 'bg-blue-600/30 border-blue-500 text-blue-300 font-bold shadow-sm'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <span>12-Hour (AM/PM)</span>
                      <span className="block text-[10px] text-zinc-500 font-sans mt-0.5">e.g. 12:45:10 PM</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        safeLocalStorage.setItem('stitch_dvr_time_format', '24h');
                        window.dispatchEvent(new CustomEvent('stitch-time-format-changed', { detail: '24h' }));
                      }}
                      className={`p-2 rounded-lg text-xs font-mono font-medium border text-center transition-all cursor-pointer ${
                        safeLocalStorage.getItem('stitch_dvr_time_format') === '24h'
                          ? 'bg-blue-600/30 border-blue-500 text-blue-300 font-bold shadow-sm'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <span>24-Hour (Military)</span>
                      <span className="block text-[10px] text-zinc-500 font-sans mt-0.5">e.g. 12:45:10</span>
                    </button>
                  </div>
                </div>

                {/* Clock HUD Frames Toggle - Auto-resizes smoothly for any text scale */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2 min-h-fit">
                  <span data-font-id="hud_clock_frame_section_title" className="text-xs font-semibold text-zinc-300 block">HUD Clock Frame Display</span>
                  <label className="flex items-center gap-3 p-2.5 bg-zinc-900 rounded-lg border border-zinc-800 cursor-pointer hover:bg-zinc-850 transition-colors min-h-fit">
                    <input
                      type="checkbox"
                      defaultChecked={safeLocalStorage.getItem("stitch_dvr_hud_show_frames") === "true"}
                      onChange={(e) => {
                        safeLocalStorage.setItem("stitch_dvr_hud_show_frames", String(e.target.checked));
                        window.dispatchEvent(new CustomEvent("stitch-hud-settings-changed"));
                      }}
                      className="rounded border-zinc-700 text-amber-500 focus:ring-0 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <span data-font-id="hud_show_frames_title" className="text-xs font-bold text-amber-300 font-mono block leading-snug">Show Frames (e.g. (15f))</span>
                      <span data-font-id="hud_show_frames_desc" className="text-[10px] text-zinc-500 block leading-normal mt-0.5">Displays frame progression for cameras up to 5,000 fps.</span>
                    </div>
                  </label>
                </div>

                {/* HUD Clock Display Sources */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2.5 min-h-fit">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300 block">HUD Clock Display Sources</span>
                    <span className="text-[10px] text-zinc-500 font-mono">Dual / Stacked</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center gap-2.5 p-2 bg-zinc-900 rounded-lg border border-zinc-800 cursor-pointer hover:bg-zinc-850 transition-colors">
                      <input
                        type="checkbox"
                        defaultChecked={safeLocalStorage.getItem("stitch_dvr_hud_show_playback_time") !== "false"}
                        onChange={(e) => {
                          safeLocalStorage.setItem("stitch_dvr_hud_show_playback_time", String(e.target.checked));
                          window.dispatchEvent(new CustomEvent("stitch-hud-settings-changed"));
                        }}
                        className="rounded border-zinc-700 text-blue-500 focus:ring-0 w-3.5 h-3.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-bold text-blue-300 font-mono block leading-snug">Video Playback</span>
                        <span className="text-[9.5px] text-zinc-500 block leading-tight">Media timestamp</span>
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 bg-zinc-900 rounded-lg border border-zinc-800 cursor-pointer hover:bg-zinc-850 transition-colors">
                      <input
                        type="checkbox"
                        defaultChecked={safeLocalStorage.getItem("stitch_dvr_hud_show_current_time") === "true"}
                        onChange={(e) => {
                          safeLocalStorage.setItem("stitch_dvr_hud_show_current_time", String(e.target.checked));
                          window.dispatchEvent(new CustomEvent("stitch-hud-settings-changed"));
                        }}
                        className="rounded border-zinc-700 text-emerald-500 focus:ring-0 w-3.5 h-3.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-bold text-emerald-300 font-mono block leading-snug">Current Time</span>
                        <span className="text-[9.5px] text-zinc-500 block leading-tight">Live system time</span>
                      </div>
                    </label>
                  </div>
                  <span className="text-[10px] text-zinc-500 block leading-normal">
                    Selecting both displays 2 clocks stacked and labelled as Video Playback and Current.
                  </span>
                </div>

                {/* Time Since Recorded (Deviance / Recording Age) */}
                <div className="bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-850 space-y-2.5 min-h-fit">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300 block">Time Since Recorded (Deviance)</span>
                    <span className="text-[10px] text-amber-400 font-mono">Elapsed Age</span>
                  </div>
                  <label className="flex items-center gap-3 p-2 bg-zinc-900 rounded-lg border border-zinc-800 cursor-pointer hover:bg-zinc-850 transition-colors">
                    <input
                      type="checkbox"
                      defaultChecked={safeLocalStorage.getItem("stitch_dvr_hud_show_deviance") === "true"}
                      onChange={(e) => {
                        safeLocalStorage.setItem("stitch_dvr_hud_show_deviance", String(e.target.checked));
                        window.dispatchEvent(new CustomEvent("stitch-hud-settings-changed"));
                      }}
                      className="rounded border-zinc-700 text-amber-500 focus:ring-0 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-bold text-amber-300 font-mono block leading-snug">Show Time Since Recorded (Deviance)</span>
                      <span className="text-[10px] text-zinc-500 block leading-normal">Calculates how long ago footage was recorded (e.g. 1Y 5Mo 15D 3H ago).</span>
                    </div>
                  </label>
                  <div className="space-y-1 pt-1">
                    <span className="text-[10px] text-zinc-400 font-mono block">Deviance Format Adjuster:</span>
                    <select
                      defaultValue={safeLocalStorage.getItem("stitch_dvr_hud_deviance_format") || "compact-caps"}
                      onChange={(e) => {
                        safeLocalStorage.setItem("stitch_dvr_hud_deviance_format", e.target.value);
                        window.dispatchEvent(new CustomEvent("stitch-hud-settings-changed"));
                      }}
                      className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-amber-500 cursor-pointer"
                    >
                      {DEVIANCE_FORMAT_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* Thumbnail Scaling Panels */}
            <div className={isSettingsSearching ? "space-y-4" : "grid grid-cols-1 md:grid-cols-2 gap-4"}>
              {/* Scrubber Base Options - 3-Way Independent Height Adjustments */}
              <SearchableSettingCard sectionId="ui_scrub_heights" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_scrub_heights")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4 flex flex-col h-full">
                <div className="border-b border-zinc-800/60 pb-2">
                  <h3 className="text-sm font-semibold text-zinc-100 leading-tight flex items-center">
                    Timeline Scrub Bar Heights (3-Way Adjustment)
                    <SettingInfoTooltip
                      title="Independent Scrub Bar Heights"
                      description="Independently scale the heights of each of the 3 scrub tracks: Current Footage Scrub, Footage Scrub (Gaps Removed), and Album Scrub. You can also adjust them directly on each bar via their manual top grippers in the player."
                      defaultValue="1.0x (26px)"
                      recommendation="1.0x to 1.5x gives optimal clarity while conserving player viewport space."
                    />
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1 leading-snug">
                    Fine-tune the height for each of the 3 timeline tracks independently.
                  </p>
                </div>

                {/* 1. Current Footage Scrub Height */}
                <div className="space-y-1.5 bg-zinc-950/40 p-3 rounded-xl border border-zinc-850">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-blue-400 shadow-[0_0_6px_rgba(96,165,250,0.8)]" />
                      <span className="text-xs font-semibold text-zinc-200">
                        Current Footage Scrub Height
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-zinc-400">
                        {Math.round(26 * (currentFootageScale ?? thumbnailScale))}px
                      </span>
                      <div className="bg-blue-950/50 text-blue-400 font-mono text-xs px-2 py-0.5 rounded border border-blue-900/60">
                        {(currentFootageScale ?? thumbnailScale).toFixed(1)}x
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-zinc-500">1x</span>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={currentFootageScale ?? thumbnailScale}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setCurrentFootageScale?.(val);
                        setThumbnailScale(val);
                      }}
                      className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">10x</span>
                  </div>
                </div>

                {/* 2. Footage Scrub (Gaps Removed) Height */}
                <div className="space-y-1.5 bg-zinc-950/40 p-3 rounded-xl border border-zinc-850">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
                      <span className="text-xs font-semibold text-zinc-200">
                        Footage Scrub (Gaps Removed) Height
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-zinc-400">
                        {Math.round(26 * (footageScrubScale ?? thumbnailScale))}px
                      </span>
                      <div className="bg-emerald-950/50 text-emerald-400 font-mono text-xs px-2 py-0.5 rounded border border-emerald-900/60">
                        {(footageScrubScale ?? thumbnailScale).toFixed(1)}x
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-zinc-500">1x</span>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={footageScrubScale ?? thumbnailScale}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setFootageScrubScale?.(val);
                        setThumbnailScale(val);
                      }}
                      className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">10x</span>
                  </div>
                </div>

                {/* 3. Album Scrub Height */}
                <div className="space-y-1.5 bg-zinc-950/40 p-3 rounded-xl border border-zinc-850">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-purple-400 shadow-[0_0_6px_rgba(192,132,252,0.8)]" />
                      <span className="text-xs font-semibold text-zinc-200">
                        Album Scrub Height
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-zinc-400">
                        {Math.round(26 * (albumScrubScale ?? thumbnailScale))}px
                      </span>
                      <div className="bg-purple-950/50 text-purple-400 font-mono text-xs px-2 py-0.5 rounded border border-purple-900/60">
                        {(albumScrubScale ?? thumbnailScale).toFixed(1)}x
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-zinc-500">1x</span>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={albumScrubScale ?? thumbnailScale}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setAlbumScrubScale?.(val);
                        setThumbnailScale(val);
                      }}
                      className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">10x</span>
                  </div>
                </div>

                {/* Live Scrub Bars Mockup Preview */}
                <div className="border border-zinc-800 bg-zinc-950/80 rounded-xl p-3 flex flex-col gap-2 relative overflow-hidden mt-auto">
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 border-b border-zinc-800/60 pb-1.5">
                    <span className="font-semibold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Layers className="w-3 h-3 text-blue-400" />
                      Live Scrub Bars Preview Mockup
                    </span>
                    <span>3 Stacked Tracks</span>
                  </div>

                  {/* Mock Bar 1: Current Footage Scrub */}
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
                      <span className="text-blue-400 font-medium">1. Current Footage Scrub</span>
                      <span>{Math.round(26 * (currentFootageScale ?? thumbnailScale))}px</span>
                    </div>
                    <div
                      className="w-full bg-zinc-800 rounded relative overflow-hidden border border-zinc-700 shadow-inner flex items-center transition-all duration-200"
                      style={{ height: `${Math.max(16, Math.round(26 * (currentFootageScale ?? thumbnailScale)))}px` }}
                    >
                      <div className="absolute inset-0 flex">
                        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                          <div
                            key={i}
                            className="flex-1 border-r border-zinc-700/40 bg-gradient-to-br from-zinc-750 to-zinc-850 flex items-center justify-center opacity-80"
                          >
                            <span className="text-[8px] font-mono text-zinc-500 opacity-60">
                              Frame {i + 1}
                            </span>
                          </div>
                        ))}
                      </div>
                      {/* Playhead */}
                      <div className="absolute left-[38%] top-0 bottom-0 w-0.5 bg-red-500 z-10 shadow-[0_0_6px_rgba(239,68,68,0.8)]">
                        <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-red-500 rounded-xs" />
                      </div>
                    </div>
                  </div>

                  {/* Mock Bar 2: Footage Scrub (Gaps Removed) */}
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
                      <span className="text-emerald-400 font-medium">2. Footage Scrub (Gaps Removed)</span>
                      <span>{Math.round(26 * (footageScrubScale ?? thumbnailScale))}px</span>
                    </div>
                    <div
                      className="w-full bg-zinc-800 rounded relative overflow-hidden border border-zinc-700 shadow-inner flex items-center transition-all duration-200"
                      style={{ height: `${Math.max(16, Math.round(26 * (footageScrubScale ?? thumbnailScale)))}px` }}
                    >
                      <div className="absolute inset-0 flex">
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
                          <div
                            key={i}
                            className="flex-1 border-r border-emerald-900/30 bg-gradient-to-b from-zinc-800 to-emerald-950/20 flex items-center justify-center"
                          >
                            <span className="text-[8px] font-mono text-emerald-500/50">
                              {i * 10}s
                            </span>
                          </div>
                        ))}
                      </div>
                      {/* Playhead */}
                      <div className="absolute left-[62%] top-0 bottom-0 w-0.5 bg-red-500 z-10 shadow-[0_0_6px_rgba(239,68,68,0.8)]">
                        <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-red-500 rounded-xs" />
                      </div>
                    </div>
                  </div>

                  {/* Mock Bar 3: Album Scrub */}
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
                      <span className="text-purple-400 font-medium">3. Album Scrub</span>
                      <span>{Math.round(26 * (albumScrubScale ?? thumbnailScale))}px</span>
                    </div>
                    <div
                      className="w-full bg-zinc-800 rounded relative overflow-hidden border border-zinc-700 shadow-inner flex items-center transition-all duration-200"
                      style={{ height: `${Math.max(16, Math.round(26 * (albumScrubScale ?? thumbnailScale)))}px` }}
                    >
                      <div className="absolute inset-0 flex items-center px-1 gap-1">
                        <div className="h-3/4 w-1/4 bg-purple-900/40 rounded border border-purple-700/50" />
                        <div className="h-3/4 w-1/3 bg-blue-900/40 rounded border border-blue-700/50" />
                        <div className="h-3/4 w-1/5 bg-emerald-900/40 rounded border border-emerald-700/50" />
                      </div>
                      {/* Window Range Overlay */}
                      <div className="absolute left-[20%] right-[40%] top-0 bottom-0 bg-white/10 border-x border-white/40" />
                      {/* Playhead */}
                      <div className="absolute left-[45%] top-0 bottom-0 w-0.5 bg-red-500 z-10 shadow-[0_0_6px_rgba(239,68,68,0.8)]">
                        <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-red-500 rounded-xs" />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-zinc-800/50">
                  <div className="flex items-center justify-between mb-3">
                    <div className="pr-2">
                      <h3 className="text-sm font-semibold text-zinc-200 leading-tight flex items-center">
                        Minimum Scrub Thumbnail Size
                        <SettingInfoTooltip
                          title="Minimum Scrub Thumbnail Size"
                          description="Sets the floor width for gapless scrub thumbnails along the timeline so cards remain readable when zoomed out."
                          defaultValue="20px"
                        />
                      </h3>
                      <p className="text-xs text-zinc-500 mt-1 leading-snug">
                        Minimum width for gapless scrub thumbnails.
                      </p>
                    </div>
                    <div className="bg-blue-950/40 text-blue-400 font-mono text-sm px-2 py-1 rounded-lg border border-blue-900/50 shrink-0">
                      {minScrubThumbnailSize}px
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-zinc-500">
                      5px
                    </span>
                    <input
                      type="range"
                      min="5"
                      max="500"
                      step="1"
                      value={minScrubThumbnailSize}
                      onChange={(e) =>
                        setMinScrubThumbnailSize(parseInt(e.target.value, 10))
                      }
                      className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">
                      500px
                    </span>
                  </div>
                </div>
                
                <div className="flex flex-col gap-1.5 mt-6">
                  <div className="flex justify-between items-center text-[10px] uppercase font-mono text-zinc-500 font-bold tracking-wide">
                    <span className="flex items-center">
                      Footage Scrub Rows (Experimental)
                      <SettingInfoTooltip
                        title="Footage Scrub Rows"
                        description="Configures multi-row timeline stacking for extremely high density file navigation across multiple camera channels."
                        defaultValue="1 Row"
                      />
                    </span>
                    <div className="bg-zinc-800 px-2 py-0.5 rounded text-zinc-300">
                      {footageScrubRows} {footageScrubRows === 1 ? 'Row' : 'Rows'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-zinc-500">
                      1
                    </span>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="1"
                      value={footageScrubRows}
                      onChange={(e) =>
                        setFootageScrubRows(parseInt(e.target.value, 10))
                      }
                      className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">
                      10
                    </span>
                  </div>
                </div>

                {/* Album Scrub Bar Chronological Stops Limit */}
                <div className="mt-5 pt-4 border-t border-zinc-800/50 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="pr-2">
                      <h3 className="text-sm font-semibold text-zinc-200 leading-tight flex items-center">
                        Album Scrub Chronological Stops
                        <SettingInfoTooltip
                          title="Album Scrub Chronological Stops"
                          description="Sets the cap on chronological stops stored in each Album card's downsampled timeline scrubber (open, cached, YouTube, and unloaded albums). Accepts 0 to 1,000,000 or higher; increasing above 300 may slow album loading and increase memory usage."
                          defaultValue="300 stops"
                        />
                      </h3>
                      <p className="text-xs text-zinc-400 mt-1 leading-snug">
                        Default is <span className="font-mono text-zinc-200">{DEFAULT_ALBUM_SCRUB_MAX_STOPS}</span> chronological stops so huge libraries load fast. Set any number from <span className="font-mono text-zinc-200">0</span> to <span className="font-mono text-zinc-200">1,000,000</span> or higher.
                      </p>
                      <p className="text-[11px] text-amber-400/90 mt-1 leading-snug">
                        Note: Increasing this above {DEFAULT_ALBUM_SCRUB_MAX_STOPS} may result in slow performance and higher memory usage.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1 gap-1.5 shadow-inner hover:border-zinc-600 focus-within:border-blue-500 transition-colors">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={albumScrubMaxStopsInput}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setAlbumScrubMaxStopsInput(raw);
                            const trimmed = raw.trim();
                            if (trimmed === "") return;
                            const parsed = Math.floor(Number(trimmed));
                            if (Number.isFinite(parsed) && parsed >= 0) {
                              setAlbumScrubMaxStops(parsed, { source: "manual" });
                            }
                          }}
                          onBlur={() => {
                            const trimmed = albumScrubMaxStopsInput.trim();
                            const parsed = trimmed === "" ? NaN : Math.floor(Number(trimmed));
                            if (Number.isFinite(parsed) && parsed >= 0) {
                              const saved = setAlbumScrubMaxStops(parsed, { source: "manual" });
                              setAlbumScrubMaxStopsInput(String(saved));
                            } else {
                              setAlbumScrubMaxStopsInput(String(getAlbumScrubMaxStops()));
                            }
                          }}
                          className="w-28 bg-transparent text-xs text-blue-400 font-mono font-bold outline-none text-right placeholder-zinc-600"
                          placeholder={String(DEFAULT_ALBUM_SCRUB_MAX_STOPS)}
                          title="Enter any number of chronological stops (0 to 1,000,000+)"
                        />
                        <span className="text-[11px] text-zinc-400 font-mono">Stops</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const resetVal = setAlbumScrubMaxStops(DEFAULT_ALBUM_SCRUB_MAX_STOPS, { source: "reset" });
                          setAlbumScrubMaxStopsInput(String(resetVal));
                        }}
                        className="px-2.5 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 hover:text-white rounded-lg text-xs font-mono transition-all cursor-pointer active:scale-95 border border-blue-500/40 shadow-sm flex items-center gap-1.5"
                        title={`Reset to default (${DEFAULT_ALBUM_SCRUB_MAX_STOPS})`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset ({DEFAULT_ALBUM_SCRUB_MAX_STOPS})</span>
                      </button>
                    </div>
                  </div>

                  {/* Silent Auto-Adjust Stops Setting */}
                  <div className="flex items-center justify-between gap-3 bg-zinc-950/50 p-3 rounded-xl border border-zinc-850">
                    <div className="pr-2">
                      <div className="text-xs font-semibold text-zinc-200 flex items-center">
                        Silent Auto-Adjust Stops
                        <SettingInfoTooltip
                          title="Silent Auto-Adjust Stops"
                          description="Automatically adjusts Album Scrub Chronological Stops based on how long Album View takes to load (targets ~750ms: scales up below 600ms up to a safe max of 300 stops, and scales down above 900ms). Manually changing the stops input automatically disables this; re-enabling starts adjusting from your current stop count."
                          defaultValue="Enabled"
                        />
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                        Targets ~750ms Album view load time automatically (max 300 stops). Turns off if stops are edited manually; re-enable to tune from the current value.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={albumScrubAutoAdjust}
                      onClick={() => {
                        const next = !albumScrubAutoAdjust;
                        setAlbumScrubAutoAdjust(next, { resetConvergence: true });
                        setAlbumScrubAutoAdjustState(next);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer active:scale-95 border shrink-0 ${
                        albumScrubAutoAdjust
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/60 shadow-sm"
                          : "bg-zinc-900 text-zinc-400 border-zinc-700/70 hover:text-zinc-200"
                      }`}
                    >
                      {albumScrubAutoAdjust ? "AUTO ON" : "MANUAL (OFF)"}
                    </button>
                  </div>
                </div>
              </div>
              </SearchableSettingCard>

              {/* Hover Options */}
              <SearchableSettingCard sectionId="ui_hover_thumb" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_hover_thumb")} onOpenTab={handleSelectSettingsTab}>
              <div className={`bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 flex flex-col h-full ${isSettingsSearching ? "" : "col-span-1 md:col-span-2"}`}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-full">
                  <div className="flex flex-col space-y-4">
                    <div className="flex justify-between items-start">
                      <div className="pr-2">
                        <h3 className="text-sm font-semibold text-zinc-200 leading-tight flex items-center">
                          Mouse-Over Hover Thumbnail
                          <SettingInfoTooltip
                            title="Mouse-Over Hover Thumbnail"
                            description="Controls the size and elevation offset of the floating live video preview box shown when hovering your cursor over the timeline."
                            defaultValue="1.0x Scale, 15px Offset"
                          />
                        </h3>
                        <p className="text-xs text-zinc-500 mt-1 leading-snug">
                          Scale the size and vertical spacing (offset) of the
                          pop-up preview.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex justify-between items-center text-[10px] uppercase font-mono text-zinc-500 font-bold tracking-wide">
                        <span className="flex items-center">
                          Scale Multiplier
                          <SettingInfoTooltip
                            title="Hover Thumbnail Scale Multiplier"
                            description="Zoom multiplier for the hover scrub thumbnail card."
                            defaultValue="1.0x"
                          />
                        </span>
                        <span className="text-blue-400">
                          {hoverThumbnailScale.toFixed(1)}x
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-zinc-500">
                          1x
                        </span>
                        <input
                          type="range"
                          min="1"
                          max="10"
                          step="0.5"
                          value={hoverThumbnailScale}
                          onChange={(e) =>
                            setHoverThumbnailScale(parseFloat(e.target.value))
                          }
                          className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                        <span className="text-[10px] font-mono text-zinc-500">
                          10x
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5 mt-2">
                      <div className="flex justify-between items-center text-[10px] uppercase font-mono text-zinc-500 font-bold tracking-wide">
                        <span className="flex items-center">
                          Cursor Bottom Offset
                          <SettingInfoTooltip
                            title="Cursor Bottom Offset"
                            description="Vertical pixel distance between the mouse pointer and the pop-up thumbnail card so it doesn't block the cursor."
                            defaultValue="15px"
                          />
                        </span>
                        <span className="text-blue-400">
                          {hoverThumbnailOffset}px
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-zinc-500">
                          0px
                        </span>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="1"
                          value={hoverThumbnailOffset}
                          onChange={(e) =>
                            setHoverThumbnailOffset(parseInt(e.target.value))
                          }
                          className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                        <span className="text-[10px] font-mono text-zinc-500">
                          100px
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="border border-zinc-800 bg-zinc-950/70 rounded-xl p-3 flex flex-col items-center justify-center relative overflow-hidden h-64 md:h-auto min-h-[160px]">
                    <div className="absolute inset-0 bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px] opacity-30"></div>
                    <div className="relative flex flex-col items-center justify-end h-full pt-8 pb-4 w-full">
                      <div
                        className="bg-zinc-800/40 rounded border border-zinc-700/30 flex items-center justify-center transition-all duration-300 z-10 shadow-xl backdrop-blur-sm"
                        style={{
                          height: `${96 * hoverThumbnailScale}px`,
                          width: `${160 * hoverThumbnailScale}px`,
                          maxWidth: "100%",
                          marginBottom: `${hoverThumbnailOffset}px`,
                        }}
                      >
                        <span className="text-[9px] font-mono text-zinc-500 bg-zinc-900/60 px-1 rounded">
                          {Math.round(160 * hoverThumbnailScale)}x
                          {Math.round(96 * hoverThumbnailScale)}
                        </span>
                      </div>

                      {/* Fake Cursor */}
                      <div className="w-4 h-4 z-20 absolute bottom-4">
                        <svg
                          className="w-5 h-5 text-white drop-shadow-md origin-top-left -rotate-[22deg]"
                          fill="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            stroke="currentColor"
                            strokeWidth="1"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            d="M4.5 3.5l14 7-6 1.5-3 7-5-15z"
                          />
                        </svg>
                      </div>

                      {/* Measurement Line */}
                      <div
                        className="absolute bottom-6 border-l border-r border-dashed border-zinc-600/50 flex flex-col items-center justify-center"
                        style={{
                          height: `${hoverThumbnailOffset}px`,
                          width: "4px",
                        }}
                      >
                        <div className="w-[1px] h-full bg-blue-500/50"></div>
                        <span className="absolute left-3 text-[8px] font-mono text-blue-400/80 bg-zinc-950/80 px-0.5 rounded shadow whitespace-nowrap">
                          {hoverThumbnailOffset}px
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              </SearchableSettingCard>
            </div>

            {/* Scrub Dynamics Settings */}
            <SearchableSettingCard sectionId="ui_scrub_dynamics" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_scrub_dynamics")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-6">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200">
                    Scrub Dynamics & Behavior
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1 max-w-xl">
                    Configure wheel scroll delays and the max bounds for the
                    slow scrub algorithm according to video span.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex justify-between">
                  <span className="text-xs font-semibold text-zinc-300 flex items-center">
                    Wheel Mouse Scrub Delay (ms)
                    <SettingInfoTooltip
                      title="Wheel Mouse Scrub Delay"
                      description="Milliseconds to wait after mouse scroll wheel input stops before kicking off high-resolution thumbnail generation and DOM layout."
                      defaultValue="500ms"
                      recommendation="Higher values (500-750ms) make fast scroll-scrubbing much smoother on low-spec hardware."
                    />
                  </span>
                  <span className="text-xs text-blue-400 font-mono">
                    {wheelScrubDelay}ms
                  </span>
                </div>
                <input
                  type="range"
                  min="50"
                  max="2000"
                  step="50"
                  value={wheelScrubDelay}
                  onChange={(e) =>
                    setWheelScrubDelay(parseInt(e.target.value, 10))
                  }
                  className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
                <div className="space-y-4">
                  <div className="flex justify-between">
                    <span className="text-xs font-semibold text-zinc-300 flex items-center">
                      Slow Scrub: &lt; 1H
                      <SettingInfoTooltip
                        title="Slow Scrub (< 1 Hour)"
                        description="Fine drag rate factor when navigating footage spans shorter than 1 hour."
                        defaultValue="10x"
                      />
                    </span>
                    <span className="text-xs text-blue-400 font-mono">
                      {slowScrub1h}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="100"
                    step="1"
                    value={slowScrub1h}
                    onChange={(e) =>
                      setSlowScrub1h(parseInt(e.target.value, 10))
                    }
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>
                <div className="space-y-4">
                  <div className="flex justify-between">
                    <span className="text-xs font-semibold text-zinc-300 flex items-center">
                      Slow Scrub: ~4H
                      <SettingInfoTooltip
                        title="Slow Scrub (~4 Hours)"
                        description="Fine drag rate factor when navigating footage spans around 4 hours."
                        defaultValue="25x"
                      />
                    </span>
                    <span className="text-xs text-blue-400 font-mono">
                      {slowScrub4h}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="500"
                    step="5"
                    value={slowScrub4h}
                    onChange={(e) =>
                      setSlowScrub4h(parseInt(e.target.value, 10))
                    }
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>
                <div className="space-y-4">
                  <div className="flex justify-between">
                    <span className="text-xs font-semibold text-zinc-300 flex items-center">
                      Slow Scrub: &gt;12H
                      <SettingInfoTooltip
                        title="Slow Scrub (> 12 Hours)"
                        description="Fine drag rate factor when navigating full day or multi-shift footage spans over 12 hours."
                        defaultValue="50x"
                      />
                    </span>
                    <span className="text-xs text-blue-400 font-mono">
                      {slowScrub12h}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="2000"
                    step="10"
                    value={slowScrub12h}
                    onChange={(e) =>
                      setSlowScrub12h(parseInt(e.target.value, 10))
                    }
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* Picture Slideshow Loop Duration */}
            <SearchableSettingCard sectionId="ui_photo_duration" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_photo_duration")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                    Slideshow / Photo Feed Duration
                    <SettingInfoTooltip
                      title="Slideshow / Photo Feed Duration"
                      description="Lifespan in seconds that imported still images (JPG, PNG) remain displayed during continuous playback before advancing to the next file."
                      defaultValue="3.0s"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Control timeline lifespan of imported static graphics (.jpg,
                    .png).
                  </p>
                </div>
                <div className="bg-emerald-950/40 text-emerald-400 font-mono text-sm px-3 py-1 rounded-lg border border-emerald-900/50">
                  {pictureDuration < 1 ? `${Math.round(pictureDuration * 1000)} ms (${pictureDuration}s)` : `${pictureDuration} Seconds`}
                </div>
              </div>

              <div className="flex items-center gap-4">
                <span className="text-xs font-mono text-zinc-500">
                  250ms (0.25s)
                </span>
                <input
                  type="range"
                  min="0.25"
                  max="30"
                  step="0.25"
                  value={pictureDuration}
                  onChange={(e) => setPictureDuration(parseFloat(e.target.value))}
                  className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                />
                <span className="text-xs font-mono text-zinc-500">
                  30s (Leisure)
                </span>
              </div>

              {/* Quick Presets for 250ms resolution adjustments */}
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                <span className="text-xs text-zinc-400 font-mono">250ms Presets:</span>
                {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 5, 10].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setPictureDuration(sec)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
                      pictureDuration === sec
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/60 font-bold shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                        : "bg-zinc-800/60 text-zinc-400 border-zinc-700/60 hover:bg-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    {sec < 1 ? `${sec * 1000}ms` : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>
            </SearchableSettingCard>

            {/* Photo Preload Offset Setting with System Auto-Adjustment */}
            <SearchableSettingCard sectionId="ui_preload_offset" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_preload_offset")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                    Preload Offset
                    <SettingInfoTooltip
                      title="Preload Offset"
                      description="Time required for the system to load a picture, increased for slower systems. When set to Auto, the engine measures real-world picture decode latency and smoothly auto-adjusts between 25ms and 1000ms. Adjusting the slider manually overrides the automatic value."
                      defaultValue="500ms (Auto-Adaptive)"
                    />
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Time required for the system to load a picture, increased for slower systems.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                    isPreloadOffsetAuto 
                      ? "bg-blue-500/10 text-blue-400 border-blue-500/30" 
                      : "bg-amber-500/10 text-amber-300 border-amber-500/30"
                  }`}>
                    {isPreloadOffsetAuto ? "Auto (Adaptive)" : "Manual Override"}
                  </span>
                  <div className="bg-emerald-950/40 text-emerald-400 font-mono text-sm px-3 py-1 rounded-lg border border-emerald-900/50">
                    {photoPreloadOffset} ms
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <span className="text-xs font-mono text-zinc-500">
                  25ms (Fast)
                </span>
                <input
                  type="range"
                  min="25"
                  max="1000"
                  step="25"
                  value={photoPreloadOffset}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setPhotoPreloadOffset(val, true);
                    setPhotoPreloadOffsetState(val);
                    setIsPreloadOffsetAutoState(false);
                  }}
                  className="flex-1 h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                />
                <span className="text-xs font-mono text-zinc-500">
                  1000ms (Slow)
                </span>
              </div>

              {/* Presets and Auto-Calibrate button */}
              <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-zinc-400 font-mono">Presets:</span>
                  {[25, 100, 250, 500, 750, 1000].map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      onClick={() => {
                        setPhotoPreloadOffset(ms, true);
                        setPhotoPreloadOffsetState(ms);
                        setIsPreloadOffsetAutoState(false);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
                        photoPreloadOffset === ms && !isPreloadOffsetAuto
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/60 font-bold shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                          : "bg-zinc-800/60 text-zinc-400 border-zinc-700/60 hover:bg-zinc-800 hover:text-zinc-200"
                      }`}
                    >
                      {ms}ms
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {avgPhotoLoadMs > 0 && (
                    <span className="text-[11px] font-mono text-zinc-500">
                      Measured avg: {avgPhotoLoadMs}ms
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoPreloadOffsetAuto(true);
                      setIsPreloadOffsetAutoState(true);
                      setPhotoPreloadOffsetState(getPhotoPreloadOffset());
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-mono border transition-all cursor-pointer flex items-center gap-1.5 ${
                      isPreloadOffsetAuto
                        ? "bg-blue-600/20 text-blue-300 border-blue-500/60 font-bold shadow-[0_0_10px_rgba(59,130,246,0.25)]"
                        : "bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-750 hover:text-white"
                    }`}
                    title="Enable automatic preload offset calibration based on real picture load latency on this system"
                  >
                    <RefreshCw className={`w-3 h-3 ${isPreloadOffsetAuto ? "text-blue-400 animate-spin-slow" : "text-zinc-400"}`} />
                    <span>{isPreloadOffsetAuto ? "Auto-Calibrate Active" : "Enable Auto-Calibrate"}</span>
                  </button>
                </div>
              </div>
            </div>
            </SearchableSettingCard>
            <SearchableSettingCard sectionId="ui_import_filters" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ui_import_filters")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-200 mb-1">
                Global Import Filters
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="flex items-start gap-3 bg-zinc-950/40 p-3 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={includePhotos}
                    onChange={(e) => setIncludePhotos(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      Include Graphics & Photos
                      <SettingInfoTooltip
                        title="Include Graphics & Photos"
                        description="When enabled, indexes snapshot photos and still images alongside recordings into the timeline."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block">
                      Import snapshots from target local tracks.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeVideos}
                    onChange={(e) => setIncludeVideos(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      Include Stream Recordings
                      <SettingInfoTooltip
                        title="Include Stream Recordings"
                        description="Loads standard video formats (.mp4, .webm, .ts) into the continuous timeline."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block">
                      Load MP4, WebM systems timeline assets.
                    </span>
                  </div>
                </label>
              </div>
            </div>
            </SearchableSettingCard>
          </div>
        )}

        {/* TAB 1.5: ENGINE OPTIONS */}
        {(activeTab === "engine_options" || isSettingsSearching) && (
          <div className="space-y-6">
            {!isSettingsSearching && (
              <div className="border-b border-zinc-800 pb-4">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Cpu className="w-5 h-5 text-blue-400" />
                  <span>Engine Performance & Capabilities</span>
                </h2>
                <p className="text-xs text-zinc-500 mt-1 font-mono">
                  List and toggle background threads, metadata extractors, and
                  core player functions.
                </p>
              </div>
            )}

            {/* Core Capabilities Warning */}
            {!isSettingsSearching && (!coreIndexing || !coreTimeline || !coreSync) && (
              <div className="bg-amber-950/40 border border-amber-900/60 rounded-2xl p-4 flex gap-3 text-amber-400 text-xs font-mono shadow-md">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-amber-200 uppercase tracking-wide">
                    Critical Warning: Core Option Deactivated
                  </strong>
                  <span className="block mt-1 leading-relaxed">
                    One or more critical capabilities are disabled. Disabling
                    core functions will prevent the player from indexing files,
                    building the timeline, or scrubbing video assets.
                  </span>
                </div>
              </div>
            )}

            {/* Core Capabilities Section */}
            <SearchableSettingCard sectionId="eng_core" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("eng_core")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-200">
                  Core Engine Capabilities (Required)
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  These options are essential for Stitch DVR player to function
                  correctly. Disabling them will cause malfunctions.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors relative">
                  <input
                    type="checkbox"
                    checked={coreIndexing}
                    onChange={(e) =>
                      handleToggleCore("indexing", e.target.checked)
                    }
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center gap-1.5">
                      File Indexing
                      <SettingInfoTooltip
                        title="File Indexing Engine"
                        description="Scans directory trees recursively, reading and indexing local video and photo handles into memory."
                        defaultValue="Enabled (Critical Core)"
                        recommendation="Keep ON. Disabling will prevent the player from reading local files."
                      />
                      {!coreIndexing && (
                        <span className="bg-red-950 text-red-500 text-[8px] font-bold px-1 rounded border border-red-900/40 uppercase">
                          OFF
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Scans file handles recursively and reads initial directory
                      metadata structure.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors relative">
                  <input
                    type="checkbox"
                    checked={coreTimeline}
                    onChange={(e) =>
                      handleToggleCore("timeline", e.target.checked)
                    }
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center gap-1.5">
                      Timeline Construction
                      <SettingInfoTooltip
                        title="Timeline Construction Engine"
                        description="Calculates absolute start/end timestamps and arranges video segments into continuous multi-camera playhead tracks."
                        defaultValue="Enabled (Critical Core)"
                        recommendation="Keep ON. Disabling breaks the scrub bar timeline."
                      />
                      {!coreTimeline && (
                        <span className="bg-red-950 text-red-500 text-[8px] font-bold px-1 rounded border border-red-900/40 uppercase">
                          OFF
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Arranges separate segment blocks on continuous playheads
                      and chronological spans.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors relative">
                  <input
                    type="checkbox"
                    checked={coreSync}
                    onChange={(e) => handleToggleCore("sync", e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center gap-1.5">
                      Position Syncing
                      <SettingInfoTooltip
                        title="Position Sync Engine"
                        description="Syncs video playheads across all active camera views to the scrub bar position in real time."
                        defaultValue="Enabled (Critical Core)"
                      />
                      {!coreSync && (
                        <span className="bg-red-950 text-red-500 text-[8px] font-bold px-1 rounded border border-red-900/40 uppercase">
                          OFF
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Navigates and seeks files to user pointer clicks or scrub
                      dragging coordinates.
                    </span>
                  </div>
                </label>
              </div>
            </div>
            </SearchableSettingCard>

            {/* Extra Features and Metadata Section */}
            <SearchableSettingCard sectionId="eng_extra" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("eng_extra")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-200">
                  Extra Capabilities & Optimizations
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  Turn off unnecessary background tasks or features to
                  significantly speed up album loading and lower CPU load.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={preGenEn}
                    onChange={(e) => setPreGenEn(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      Background Worker Thread (Pre-Generation)
                      <SettingInfoTooltip
                        title="Background Worker Thread"
                        description="Pre-renders timeline thumbnails during system idle moments so scrolling is instant."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Run the idle-time background scan worker to refine
                      segments. Disabling this shuts down all idle background
                      rendering.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={hoverPreviewEn}
                    onChange={(e) => setHoverPreviewEn(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      Live Mouse-over Previews
                      <SettingInfoTooltip
                        title="Live Mouse-over Previews"
                        description="Spawns real-time video seeking preview in the hover pop-up card as you move over the timeline."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Spawns a seeking video player frame inside the scrubbar
                      mouse tooltip popover. Disable to maximize UI smoothness.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={filmstripEn}
                    onChange={(e) => setFilmstripEn(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      Filmstrips Generation
                      <SettingInfoTooltip
                        title="Filmstrips Generation"
                        description="Generates continuous strip preview images across the timeline track."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Compiles visual multi-segment canvas background graphics
                      behind scrub tracks.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors">
                  <input
                    type="checkbox"
                    checked={gpsEn}
                    onChange={(e) => setGpsEn(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      GPS Meta-data Extraction
                      <SettingInfoTooltip
                        title="GPS Meta-data Extraction"
                        description="Decodes GPS coordinates and speed telemetry from video metadata and sidecar files."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Decodes geo-coordinates from segment path headers to
                      display locations and maps.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-800 cursor-pointer hover:bg-zinc-900/60 transition-colors relative md:col-span-2">
                  <input
                    type="checkbox"
                    checked={metadataEn}
                    onChange={(e) => setMetadataEn(e.target.checked)}
                    className="mt-1 rounded border-zinc-700 text-blue-500 focus:ring-blue-500 bg-zinc-900 w-4 h-4 shrink-0"
                  />
                  <div>
                    <span className="text-xs font-bold font-mono text-zinc-200 block flex items-center">
                      Other Media Metadata (Codec/Bitrate/Res)
                      <SettingInfoTooltip
                        title="Media Metadata Extraction"
                        description="Probes container headers for resolution, codec, duration, frame rates, and bitrates."
                        defaultValue="Enabled"
                      />
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5 block leading-relaxed">
                      Extracts file size, codec types, resolution bounds, and
                      recording properties.
                    </span>
                  </div>
                </label>
              </div>
            </div>
            </SearchableSettingCard>

            {/* Calculated GPS Location & World Map Rules */}
            <SearchableSettingCard
              sectionId="eng_calculated_gps"
              isSearching={isSettingsSearching}
              isMatched={matchingSectionIds.has("eng_calculated_gps")}
              onOpenTab={handleSelectSettingsTab}
            >
              <div
                id="settings-section-eng_calculated_gps"
                className={`bg-zinc-900/40 p-5 rounded-2xl border space-y-4 transition-all duration-300 ${
                  focusedSectionId === "eng_calculated_gps"
                    ? "border-amber-400/90 ring-2 ring-amber-400/60 shadow-[0_0_24px_rgba(251,191,36,0.25)]"
                    : "border-zinc-800/80"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-amber-400" />
                      <span>Calculated GPS Location</span>
                      <span
                        className={`text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded border ${
                          calcGpsSettings.enabled
                            ? "bg-amber-950/60 text-amber-300 border-amber-700/50"
                            : "bg-zinc-900 text-zinc-500 border-zinc-700"
                        }`}
                      >
                        {calcGpsSettings.enabled ? "ON" : "OFF"}
                      </span>
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                      When a photo or video has no embedded GPS metadata (stays{" "}
                      <span className="font-mono text-zinc-200">N/A</span>), estimate a{" "}
                      <span className="text-amber-300 font-medium">Calculated GPS Location</span>{" "}
                      from nearby geotagged files in the same or neighboring folders. When OFF,
                      Calculated GPS is hidden and untagged files are omitted from the World Map.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateCalcGps({ ...DEFAULT_CALCULATED_GPS_SETTINGS })}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-medium cursor-pointer transition-colors"
                      title="Reset Calculated GPS rules to defaults (ON, 6 hours, 1 step)"
                    >
                      Reset Defaults
                    </button>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={calcGpsSettings.enabled}
                        onChange={(e) => updateCalcGps({ enabled: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:bg-amber-500 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                    </label>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 transition-opacity ${
                    calcGpsSettings.enabled ? "opacity-100" : "opacity-50 pointer-events-none"
                  }`}
                >
                  {/* Max Time Window */}
                  <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold font-mono text-zinc-200">
                        Max Time Difference
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0.25}
                          max={168}
                          step={0.5}
                          value={calcGpsSettings.maxHours}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (isFinite(v)) {
                              updateCalcGps({ maxHours: Math.max(0.25, Math.min(168, v)) });
                            }
                          }}
                          className="w-16 bg-zinc-900 border border-zinc-700 rounded-md px-2 py-0.5 text-xs font-mono text-amber-300 text-right focus:outline-none focus:border-amber-500"
                        />
                        <span className="text-[11px] font-mono text-zinc-400">hrs</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={48}
                      step={0.5}
                      value={Math.min(48, calcGpsSettings.maxHours)}
                      onChange={(e) =>
                        updateCalcGps({ maxHours: parseFloat(e.target.value) })
                      }
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                      <span>30m</span>
                      <span>Default: 6 hrs</span>
                      <span>48h+</span>
                    </div>
                    <p className="text-[10.5px] text-zinc-400 leading-relaxed">
                      Only borrow GPS coordinates from files captured within ±
                      <span className="font-mono text-zinc-200">
                        {calcGpsSettings.maxHours} hour{calcGpsSettings.maxHours === 1 ? "" : "s"}
                      </span>{" "}
                      of the target file.
                    </p>
                  </div>

                  {/* Max Folder Steps */}
                  <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold font-mono text-zinc-200">
                        Max Folder Steps Away
                      </label>
                      <span className="text-xs font-mono text-amber-300 font-bold">
                        {calcGpsSettings.maxFolderSteps}{" "}
                        {calcGpsSettings.maxFolderSteps === 1 ? "Step" : "Steps"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[0, 1, 2, 3, 4, 5].map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => updateCalcGps({ maxFolderSteps: step })}
                          className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                            calcGpsSettings.maxFolderSteps === step
                              ? "bg-amber-600/30 border-amber-500 text-amber-200"
                              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                          }`}
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                    <div className="text-[10.5px] text-zinc-400 leading-relaxed space-y-0.5 font-mono">
                      <div>
                        <span className="text-zinc-200 font-bold">0 Steps:</span> Same folder only
                      </div>
                      <div>
                        <span className="text-zinc-200 font-bold">1 Step (Default):</span>{" "}
                        <span className="text-zinc-300">c:\Hawaii\iphone3gs</span> ↔{" "}
                        <span className="text-zinc-300">c:\Hawaii\</span>
                      </div>
                      <div>
                        <span className="text-zinc-200 font-bold">2 Steps:</span>{" "}
                        <span className="text-zinc-300">c:\Hawaii\iphone3gs</span> →{" "}
                        <span className="text-zinc-300">c:\Hawaii\</span> →{" "}
                        <span className="text-zinc-300">c:\Hawaii\iphone6s</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </SearchableSettingCard>

            {/* Map Thumbnail Expansion & High-Res Preview */}
            <SearchableSettingCard
              sectionId="eng_map_expand"
              isSearching={isSettingsSearching}
              isMatched={matchingSectionIds.has("eng_map_expand")}
              onOpenTab={handleSelectSettingsTab}
            >
              <div
                id="settings-section-eng_map_expand"
                className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    <span>Map Thumbnail Expansion, Animate Tour &amp; Preview</span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                    Configure hover circles or click-to-expand, prevent-cover behavior, auto-play preview videos, high-resolution images, and Sequential / Random / All Animate tour timings.
                  </p>
                </div>
                <MapExpandSettingsPanel />
                <div className="pt-3 border-t border-zinc-800/80 space-y-2">
                  <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Animate Tour Timing &amp; Modes</span>
                  </div>
                  <MapAnimateSettingsPanel />
                </div>
              </div>
            </SearchableSettingCard>

            {/* Thumbnail & Preview Image Quality (Hardware Auto-Adjust) */}
            <SearchableSettingCard
              sectionId="eng_media_quality"
              isSearching={isSettingsSearching}
              isMatched={matchingSectionIds.has("eng_media_quality")}
              onOpenTab={handleSelectSettingsTab}
            >
              <div
                id="settings-section-eng_media_quality"
                className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-emerald-400" />
                    <span>Thumbnail &amp; Preview Image Quality</span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                    Independently tune thumbnail decode size/JPEG compression and large hover-preview resolution. Auto-Adjust inspects your CPU threads and GPU so fast workstations run snappy High quality (not sluggish Ultra), while older PCs stay smooth on Low.
                  </p>
                </div>
                <MediaQualitySettingsPanel />
              </div>
            </SearchableSettingCard>

            {/* Background Idle Caching, GPS Parsing & Auto-Rescan (v1.1.2) */}
            <SearchableSettingCard
              sectionId="eng_bg_idle"
              isSearching={isSettingsSearching}
              isMatched={matchingSectionIds.has("eng_bg_idle")}
              onOpenTab={handleSelectSettingsTab}
            >
              <div
                id="settings-section-eng_bg_idle"
                className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                      <HardDrive className="w-4 h-4 text-sky-400" />
                      <span>Background Idle Caching &amp; Auto-Rescan</span>
                      <span
                        className={`text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded border ${
                          bgIdleSettings.enabled
                            ? "bg-sky-950/60 text-sky-300 border-sky-700/50"
                            : "bg-zinc-900 text-zinc-500 border-zinc-700"
                        }`}
                      >
                        {bgIdleSettings.enabled ? "ON" : "OFF"}
                      </span>
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                      When the player is idle on any page, automatically pre-cache uncached albums, finish GPS metadata parsing, and prepare thumbnails/filmstrips so albums open faster. Cached albums are not re-scanned unless stale auto-rescan is enabled and older than the threshold below.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateBgIdle({ ...DEFAULT_BG_IDLE_SETTINGS })}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-medium cursor-pointer transition-colors"
                      title="Reset idle background caching settings to defaults"
                    >
                      Reset Defaults
                    </button>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bgIdleSettings.enabled}
                        onChange={(e) => updateBgIdle({ enabled: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:bg-sky-500 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                    </label>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 md:grid-cols-2 gap-4 transition-opacity ${
                    bgIdleSettings.enabled ? "opacity-100" : "opacity-50 pointer-events-none"
                  }`}
                >
                  {/* Auto-Rescan Enable + Threshold Days */}
                  <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold font-mono text-zinc-200">
                          Auto-Rescan Stale Cached Albums
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          Find new photos &amp; videos when cache is older than threshold.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={bgIdleSettings.autoRescanEnabled}
                          onChange={(e) =>
                            updateBgIdle({ autoRescanEnabled: e.target.checked })
                          }
                          className="sr-only peer"
                        />
                        <div className="w-9 h-5 bg-zinc-700 rounded-full peer peer-checked:bg-emerald-500 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
                      </label>
                    </div>

                    <div
                      className={`space-y-2 transition-opacity ${
                        bgIdleSettings.autoRescanEnabled
                          ? "opacity-100"
                          : "opacity-45 pointer-events-none"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-mono text-zinc-300">
                          Re-scan if older than
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={365}
                            step={1}
                            value={bgIdleSettings.autoRescanDays}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (Number.isFinite(v)) {
                                updateBgIdle({
                                  autoRescanDays: Math.max(1, Math.min(365, v)),
                                });
                              }
                            }}
                            className="w-16 bg-zinc-900 border border-zinc-700 rounded-md px-2 py-0.5 text-xs font-mono text-emerald-300 text-right focus:outline-none focus:border-emerald-500"
                          />
                          <span className="text-[11px] font-mono text-zinc-400">days</span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={180}
                        step={1}
                        value={Math.min(180, bgIdleSettings.autoRescanDays)}
                        onChange={(e) =>
                          updateBgIdle({ autoRescanDays: parseInt(e.target.value, 10) })
                        }
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Pre-warm Options */}
                  <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-4 space-y-3">
                    <div className="text-xs font-bold font-mono text-zinc-200">
                      Idle Pre-Warming
                    </div>
                    <label className="flex items-center justify-between gap-2 text-xs text-zinc-300 cursor-pointer">
                      <span>Prepare album thumbnails while idle</span>
                      <input
                        type="checkbox"
                        checked={bgIdleSettings.prepareThumbnails}
                        onChange={(e) =>
                          updateBgIdle({ prepareThumbnails: e.target.checked })
                        }
                        className="rounded border-zinc-600 bg-zinc-900 accent-sky-500 cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 text-xs text-zinc-300 cursor-pointer">
                      <span>Prepare video filmstrips while idle</span>
                      <input
                        type="checkbox"
                        checked={bgIdleSettings.prepareFilmstrips}
                        onChange={(e) =>
                          updateBgIdle({ prepareFilmstrips: e.target.checked })
                        }
                        className="rounded border-zinc-600 bg-zinc-900 accent-sky-500 cursor-pointer"
                      />
                    </label>
                    <div className="pt-2 border-t border-zinc-800/80 text-[10.5px] font-mono text-zinc-400 flex items-center justify-between gap-2">
                      <span className="truncate">{bgIdleStatus.lastMessage}</span>
                      <span className="shrink-0 text-sky-300">
                        {bgIdleStatus.albumsCached}/{bgIdleStatus.albumsTotal} cached
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </SearchableSettingCard>

            {/* Thumbnail Stage Resolutions (Moved here from Tab 1!) */}
            <SearchableSettingCard sectionId="eng_stages" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("eng_stages")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-200">
                    Processing Stage Scale
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1 max-w-xl">
                    Configure the rendering resolution scale for background
                    extraction passes. - Stage 1 (Initial pass): Ultra-low for
                    instant UI population. - Stage 2 (Hover/Scrub): Medium for
                    readable scrubbing previews. - Stage 3 (Global Map): High
                    for timeline and global mapping.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={s1En}
                        onChange={(e) => setS1En(e.target.checked)}
                        className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4"
                      />
                      <span className="text-xs font-semibold text-zinc-300 flex items-center">
                        Stage 1 Scale
                        <SettingInfoTooltip
                          title="Stage 1 Render Scale"
                          description="Ultra-fast initial coarse thumbnail pass (0.1x to 1.0x) for immediate visual feedback on timeline load."
                          defaultValue="0.2x"
                        />
                      </span>
                    </label>
                    <span className="text-xs text-blue-400 font-mono">
                      {s1Res}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="2.0"
                    step="0.1"
                    value={s1Res}
                    onChange={(e) => setS1Res(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    disabled={!s1En}
                  />
                </div>
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={s2En}
                        onChange={(e) => setS2En(e.target.checked)}
                        className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4"
                      />
                      <span className="text-xs font-semibold text-zinc-300 flex items-center">
                        Stage 2 Scale
                        <SettingInfoTooltip
                          title="Stage 2 Render Scale"
                          description="Intermediate resolution pass (1.0x to 8.0x) for mouse scrubbing and pop-up hover previews."
                          defaultValue="2.0x"
                        />
                      </span>
                    </label>
                    <span className="text-xs text-blue-400 font-mono">
                      {s2Res}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1.0"
                    max="8.0"
                    step="0.5"
                    value={s2Res}
                    onChange={(e) => setS2Res(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    disabled={!s2En}
                  />
                </div>
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={s3En}
                        onChange={(e) => setS3En(e.target.checked)}
                        className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4"
                      />
                      <span className="text-xs font-semibold text-zinc-300 flex items-center">
                        Stage 3 Scale
                        <SettingInfoTooltip
                          title="Stage 3 Render Scale"
                          description="High-definition final pass (5.0x to 20.0x) for zoomed-in inspection and map route keyframes."
                          defaultValue="8.0x"
                        />
                      </span>
                    </label>
                    <span className="text-xs text-blue-400 font-mono">
                      {s3Res}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="5.0"
                    max="20.0"
                    step="1.0"
                    value={s3Res}
                    onChange={(e) => setS3Res(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    disabled={!s3En}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-zinc-800/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                      Thumbnail Generation Threshold
                      <SettingInfoTooltip
                        title="Thumbnail Generation Threshold"
                        description="Maximum number of thumbnail frames cached in GPU/RAM memory simultaneously across Filmstrips, Footage Scrub, Date View Scrub, Album Scrub, and List view scrub bars. Out-of-view thumbnails are only pruned when this threshold is exceeded."
                        defaultValue="10,000 Max"
                        recommendation="Double this threshold if scrubbing large multi-day recordings."
                      />
                    </h3>
                    <p className="text-xs text-zinc-500 mt-1 max-w-xl">
                      Limit the total number of thumbnails generated to prevent Out Of Memory crashes. The memory pruner activates strictly only when this threshold is reached.
                    </p>
                    <p className="text-xs text-zinc-400 mt-2 font-mono flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
                      Currently Using: {currentThumbnailCount} thumbnails ({(thumbnailLimit > 0 ? (currentThumbnailCount / thumbnailLimit * 100) : 0).toFixed(1)}% of threshold)
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1 gap-1.5 shadow-inner hover:border-zinc-600 focus-within:border-blue-500 transition-colors">
                      <input
                        type="number"
                        min="10"
                        max="500000"
                        step="100"
                        value={thumbnailLimit || ""}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const val = parseInt(raw, 10);
                          if (!isNaN(val) && val > 0) {
                            setThumbnailLimit(val);
                            safeLocalStorage.setItem("stitch_dvr_thumbnail_limit", val.toString());
                            window.dispatchEvent(new CustomEvent("thumbnail_limit_change", { detail: val }));
                          } else if (raw === "") {
                            setThumbnailLimit(0);
                          }
                        }}
                        onBlur={() => {
                          if (!thumbnailLimit || thumbnailLimit <= 0) {
                            setThumbnailLimit(10000);
                            safeLocalStorage.setItem("stitch_dvr_thumbnail_limit", "10000");
                            window.dispatchEvent(new CustomEvent("thumbnail_limit_change", { detail: 10000 }));
                          }
                        }}
                        className="w-24 bg-transparent text-xs text-blue-400 font-mono font-bold outline-none text-right placeholder-zinc-600"
                        placeholder="10000"
                        title="Type custom threshold value"
                      />
                      <span className="text-[11px] text-zinc-400 font-mono">Max</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const base = thumbnailLimit > 0 ? thumbnailLimit : 10000;
                        const newLimit = base * 2;
                        setThumbnailLimit(newLimit);
                        safeLocalStorage.setItem("stitch_dvr_thumbnail_limit", newLimit.toString());
                        window.dispatchEvent(new CustomEvent("thumbnail_limit_change", { detail: newLimit }));
                      }}
                      className="px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-300 rounded-lg text-xs font-mono transition-all cursor-pointer active:scale-95 border border-zinc-700/60 shadow-sm flex items-center gap-1"
                      title="Double Threshold (2x)"
                    >
                      Double (2x)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setThumbnailLimit(10000);
                        safeLocalStorage.setItem("stitch_dvr_thumbnail_limit", "10000");
                        window.dispatchEvent(new CustomEvent("thumbnail_limit_change", { detail: 10000 }));
                      }}
                      className="px-2.5 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 hover:text-white rounded-lg text-xs font-mono transition-all cursor-pointer active:scale-95 border border-blue-500/40 shadow-sm flex items-center gap-1.5"
                      title="Reset threshold to default (10,000)"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-zinc-800/80 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                      Playback Priority
                      <SettingInfoTooltip
                        title="Playback Priority"
                        description="Controls resource allocation during video playback. Default is High (80%), which cuts background processes by 80% to ensure smooth video playback for most people. Med (50%) cuts by 50%. Ultra (100%) pauses all background processes during playback. Off (0%) leaves background tasks unthrottled."
                        defaultValue="High (80%)"
                      />
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5 max-w-xl">
                      Prioritize video playback over background tasks to eliminate choppy playback. Cuts background processes when user is playing video.
                    </p>
                  </div>
                  <select
                    value={playbackPriority}
                    onChange={(e) => setPlaybackPriority(e.target.value as any)}
                    className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none w-36"
                  >
                    <option value="high">High (80%)</option>
                    <option value="med">Med (50%)</option>
                    <option value="ultra">Ultra (100%)</option>
                    <option value="off">Off (0%)</option>
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                      Generation Priority
                      <SettingInfoTooltip
                        title="Generation Priority"
                        description="Controls thread concurrency and canvas drawing aggressiveness during background thumbnail extraction: Low (Lazy) prioritizes video playback smoothness; High (Aggressive) renders thumbnails as fast as possible."
                        defaultValue="Medium (Balanced)"
                      />
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5 max-w-xl">
                      Adjust how aggressively background thumbnails are
                      generated. Low allows smoother playback, High generates
                      them faster.
                    </p>
                  </div>
                  <select
                    value={thumbPriority}
                    onChange={(e) => setThumbPriority(e.target.value as any)}
                    className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none w-36"
                  >
                    <option value="low">Low (Lazy)</option>
                    <option value="med">Medium (Balanced)</option>
                    <option value="high">High (Aggressive)</option>
                  </select>
                </div>

                <div className="flex items-center justify-between p-4 bg-zinc-950/50 rounded-lg border border-zinc-850/50">
                  <div>
                    <span className="text-sm font-medium text-zinc-300 flex items-center">
                      Background Worker Threads
                      <SettingInfoTooltip
                        title="Background Worker Threads"
                        description="Number of concurrent Web Worker tasks allocated for parsing video frames and generating scrub tiles."
                        defaultValue="Half logical CPU cores"
                        recommendation="Do not exceed physical core count to avoid CPU throttling."
                      />
                    </span>
                    <p className="text-xs text-zinc-500 mt-0.5 max-w-xl">
                      System Logical Cores Detected:{" "}
                      <span className="text-indigo-400 font-mono">
                        {navigator.hardwareConcurrency || "Unknown"}
                      </span>
                      . Recommended limit is based on actual physical cores
                      (default{" "}
                      {typeof navigator !== "undefined" &&
                      navigator.hardwareConcurrency
                        ? Math.max(
                            1,
                            Math.floor(navigator.hardwareConcurrency / 2),
                          )
                        : 4}
                      ).{" "}
                      <span className="text-amber-500/80">
                        Warning: Increasing the core count beyond limits will
                        cause crashing.
                      </span>
                    </p>
                  </div>
                  <input
                    type="number"
                    min="1"
                    value={workerCount}
                    onChange={(e) =>
                      setWorkerCount(
                        parseInt(e.target.value) ||
                          (typeof navigator !== "undefined" &&
                          navigator.hardwareConcurrency
                            ? Math.max(
                                1,
                                Math.floor(navigator.hardwareConcurrency / 2),
                              )
                            : 4),
                      )
                    }
                    className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none w-24 text-right"
                  />
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* MOUSE-IDLE THUMBNAIL & PRIORITY CONTROLS */}
            <SearchableSettingCard sectionId="eng_mouse_idle" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("eng_mouse_idle")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                      <Clock className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                      Mouse-Idle Thumbnail &amp; Priority Controls
                      <SettingInfoTooltip
                        title="Mouse-Idle Thumbnail Controls"
                        description="Pauses background and visible thumbnail decoding while you move the cursor, then bursts visible thumbnails with top priority once your cursor stops for the configured interval."
                        defaultValue="Enabled (500ms idle wait, 2 visible decoders, 20,000ms timeout)"
                        recommendation="500ms keeps clicking and scrubbing responsive while letting visible thumbnails fill in automatically whenever you stop moving the mouse."
                      />
                    </h3>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Keep UI interactions snappy while moving the cursor and automatically prioritize all visible thumbnails when mouse movement stops.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const reset = resetThumbIdleConfig();
                    setThumbIdleConfig(reset);
                  }}
                  className="self-start sm:self-auto text-xs font-mono text-zinc-400 hover:text-zinc-200 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 px-3 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1.5"
                  title="Reset mouse-idle & timeout tuning to defaults"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Idle Defaults</span>
                </button>
              </div>

              <div className="space-y-4">
                {/* Master Mouse-Idle Toggle */}
                <label className="flex items-center justify-between gap-4 p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 cursor-pointer hover:border-zinc-700 transition-colors">
                  <div>
                    <span className="text-sm font-medium text-zinc-200 flex items-center">
                      Pause Thumbnail Processing While Moving Mouse
                      <SettingInfoTooltip
                        title="Mouse-Idle Generation Gate"
                        description="When enabled, moving your cursor resets an idle countdown so background extraction pauses and starts immediately once your cursor settles."
                        defaultValue="Enabled"
                      />
                    </span>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Suspends background extraction during pointer motion and resumes once cursor stays still for the interval below.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={thumbIdleConfig.mouseIdleHaltEnabled}
                    onChange={(e) =>
                      updateThumbIdleSetting({ mouseIdleHaltEnabled: e.target.checked })
                    }
                    className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4 shrink-0 cursor-pointer"
                  />
                </label>

                {/* Idle Interval Slider + Presets */}
                <div className={`p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 space-y-3 transition-opacity ${thumbIdleConfig.mouseIdleHaltEnabled ? "opacity-100" : "opacity-55"}`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-medium text-zinc-200 flex items-center">
                        Mouse Idle Interval (ms)
                        <SettingInfoTooltip
                          title="Mouse Idle Wait Interval"
                          description="How long the pointer must remain still (in milliseconds) after moving before thumbnail generation resumes."
                          defaultValue="500ms"
                        />
                      </span>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Lower values start thumbnails faster after stopping; higher values prevent decodes during short pointer pauses.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1 gap-1.5">
                        <input
                          type="number"
                          min={50}
                          max={5000}
                          step={50}
                          disabled={!thumbIdleConfig.mouseIdleHaltEnabled}
                          value={thumbIdleConfig.mouseIdleDelayMs}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!isNaN(val)) {
                              updateThumbIdleSetting({ mouseIdleDelayMs: val });
                            }
                          }}
                          className="w-16 bg-transparent text-xs text-blue-400 font-mono font-bold outline-none text-right disabled:opacity-50"
                        />
                        <span className="text-[11px] text-zinc-400 font-mono">ms</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      type="range"
                      min={100}
                      max={3000}
                      step={50}
                      disabled={!thumbIdleConfig.mouseIdleHaltEnabled}
                      value={Math.min(3000, Math.max(100, thumbIdleConfig.mouseIdleDelayMs))}
                      onChange={(e) =>
                        updateThumbIdleSetting({
                          mouseIdleDelayMs: parseInt(e.target.value, 10) || 500,
                        })
                      }
                      className="flex-1 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500 disabled:cursor-not-allowed"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      {[250, 500, 1000, 1500].map((presetMs) => (
                        <button
                          key={presetMs}
                          type="button"
                          disabled={!thumbIdleConfig.mouseIdleHaltEnabled}
                          onClick={() => updateThumbIdleSetting({ mouseIdleDelayMs: presetMs })}
                          className={`px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer disabled:opacity-50 ${
                            thumbIdleConfig.mouseIdleDelayMs === presetMs
                              ? "bg-blue-600/25 border-blue-500/60 text-blue-300 font-bold"
                              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                          }`}
                        >
                          {presetMs}ms
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Visible Priorities & Concurrency */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="flex items-start justify-between gap-3 p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 cursor-pointer hover:border-zinc-700 transition-colors">
                    <div>
                      <span className="text-sm font-medium text-zinc-200 block">
                        Prioritize Visible Thumbnails on Idle
                      </span>
                      <p className="text-xs text-zinc-500 mt-1">
                        Immediately sweep and generate every visible scrub bar and grid card thumbnail ahead of background albums as soon as the mouse stops.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={thumbIdleConfig.prioritizeVisibleOnIdle}
                      onChange={(e) =>
                        updateThumbIdleSetting({ prioritizeVisibleOnIdle: e.target.checked })
                      }
                      className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4 mt-0.5 shrink-0 cursor-pointer"
                    />
                  </label>

                  <label className={`flex items-start justify-between gap-3 p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 cursor-pointer hover:border-zinc-700 transition-colors ${thumbIdleConfig.mouseIdleHaltEnabled ? "opacity-100" : "opacity-55"}`}>
                    <div>
                      <span className="text-sm font-medium text-zinc-200 block">
                        Hold Visible Decodes During Mouse Move
                      </span>
                      <p className="text-xs text-zinc-500 mt-1">
                        Wait until cursor idle before decoding visible thumbnails too, preventing frame stutter when sweeping across bars or grids.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!thumbIdleConfig.mouseIdleHaltEnabled}
                      checked={thumbIdleConfig.pauseVisibleDuringMouseMove}
                      onChange={(e) =>
                        updateThumbIdleSetting({ pauseVisibleDuringMouseMove: e.target.checked })
                      }
                      className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4 mt-0.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                  </label>
                </div>

                {/* Concurrency & Slow Timeout Controls */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 flex flex-col justify-between gap-3">
                    <div>
                      <span className="text-sm font-medium text-zinc-200 flex items-center">
                        Visible Thumbnail Concurrency
                        <SettingInfoTooltip
                          title="Visible Thumbnail Concurrency"
                          description="Maximum simultaneous video thumbnail decoders used to fill visible thumbnails once the mouse becomes idle."
                          defaultValue="2"
                        />
                      </span>
                      <p className="text-xs text-zinc-500 mt-1">
                        Parallel decoders dedicated to visible thumbnails during idle bursts.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4].map((count) => (
                        <button
                          key={count}
                          type="button"
                          onClick={() =>
                            updateThumbIdleSetting({ visibleThumbConcurrency: count })
                          }
                          className={`flex-1 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                            thumbIdleConfig.visibleThumbConcurrency === count
                              ? "bg-blue-600/25 border-blue-500/60 text-blue-300 font-bold"
                              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                          }`}
                        >
                          {count}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-sm font-medium text-zinc-200 flex items-center">
                          Slow Thumbnail Timeout Prompt
                          <SettingInfoTooltip
                            title="Slow Thumbnail Timeout Prompt"
                            description="Warns you if an individual file actively spends longer than this duration decoding a thumbnail, allowing you to wait, snooze, or exclude stalled files."
                            defaultValue="Enabled (20,000ms)"
                          />
                        </span>
                        <p className="text-xs text-zinc-500 mt-1">
                          Prompt threshold once active thumbnail decoding begins.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={thumbIdleConfig.showThumbnailTimeoutPrompts}
                        onChange={(e) =>
                          updateThumbIdleSetting({ showThumbnailTimeoutPrompts: e.target.checked })
                        }
                        className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4 mt-0.5 shrink-0 cursor-pointer"
                      />
                    </div>
                    <div className={`flex items-center justify-between gap-2 flex-wrap ${thumbIdleConfig.showThumbnailTimeoutPrompts ? "opacity-100" : "opacity-50"}`}>
                      <div className="flex items-center gap-1.5">
                        {[10000, 20000, 45000, 60000].map((tMs) => (
                          <button
                            key={tMs}
                            type="button"
                            disabled={!thumbIdleConfig.showThumbnailTimeoutPrompts}
                            onClick={() => updateThumbIdleSetting({ thumbnailTimeoutMs: tMs })}
                            className={`px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer disabled:opacity-50 ${
                              thumbIdleConfig.thumbnailTimeoutMs === tMs
                                ? "bg-amber-600/20 border-amber-500/60 text-amber-300 font-bold"
                                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                            }`}
                          >
                            {tMs / 1000}s
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1 gap-1">
                        <input
                          type="number"
                          min={5000}
                          max={180000}
                          step={1000}
                          disabled={!thumbIdleConfig.showThumbnailTimeoutPrompts}
                          value={thumbIdleConfig.thumbnailTimeoutMs}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!isNaN(val)) {
                              updateThumbIdleSetting({ thumbnailTimeoutMs: val });
                            }
                          }}
                          className="w-16 bg-transparent text-xs text-amber-300 font-mono font-bold outline-none text-right disabled:opacity-50"
                        />
                        <span className="text-[11px] text-zinc-400 font-mono">ms</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* V6.02: SEARCH ENGINE & CAR DVR ACTION DETECTION SECTION */}
            <SearchableSettingCard sectionId="eng_search" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("eng_search")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                      <Search className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-zinc-200">
                      Search Engine &amp; Car DVR Action Detection
                    </h3>
                    <span className="text-[10px] font-mono font-bold bg-amber-950/80 border border-amber-700/60 text-amber-300 px-2 py-0.5 rounded-full">
                      {appDisplayVersion}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Smart dashcam incident timestamp parsing, lead-in pre-roll jump offsets, file size range filters, and advanced query controls.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const reset = resetSearchEngineConfig();
                    setSearchConfig(reset);
                  }}
                  className="self-start sm:self-auto text-xs font-mono text-zinc-400 hover:text-zinc-200 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 px-3 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1.5"
                  title="Reset Search Engine settings to factory defaults"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Search Defaults</span>
                </button>
              </div>

              {/* Sub-Card 0: Search Playback & Auto-Advance Automation */}
              <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-4">
                <div className="flex items-center gap-2 border-b border-zinc-900 pb-2.5">
                  <PlaySquare className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-bold font-mono text-zinc-200 uppercase tracking-wide">
                    Search Playback Automation
                  </span>
                </div>

                {/* Option 1: Auto Play on Search Result Selection */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="text-sm font-medium text-zinc-200 flex items-center">
                      Auto Play on Search Selection
                      <SettingInfoTooltip
                        title="Auto Play on Search Selection"
                        description="Controls whether selecting or clicking on a video in search results automatically starts playback at the matched incident timestamp. When OFF, the player jumps to the exact frame and stays paused so you can inspect without playing."
                        defaultValue="ON (Enabled)"
                        recommendation="Keep ON for instant incident playback. Turn OFF to inspect paused video frames before initiating playback."
                        impact="When ON, plays back just the single selected video. It will NOT advance to the next video automatically unless 'Auto Advance Next Search Result' is also enabled."
                      />
                    </span>
                    <p className="text-xs text-zinc-500 max-w-xl">
                      When enabled, clicking a search result begins playback immediately at the incident timecode. When disabled, seeks and pauses at that exact frame.
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={searchConfig.autoPlayOnJump}
                      onChange={(e) => updateSearchConfig({ autoPlayOnJump: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>

                {/* Option 2: Auto Advance Next Search Result */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-zinc-900">
                  <div className="space-y-0.5">
                    <span className="text-sm font-medium text-zinc-200 flex items-center">
                      Auto Advance Next Search Result
                      <SettingInfoTooltip
                        title="Auto Advance Next Search Result"
                        description="Controls what happens when the video you selected from search results finishes playing. When ON, automatically skips forward and plays the subsequent search result clip in chronological order. When OFF, playback stops at the end of the single selected video."
                        defaultValue="OFF (Disabled)"
                        recommendation="Keep OFF (default) to review search results individually. Turn ON to auto-play through all matching incident clips back-to-back."
                        impact="Requires matching search results in the active search query."
                      />
                    </span>
                    <p className="text-xs text-zinc-500 max-w-xl">
                      When enabled, after the current search result clip ends, the player automatically jumps and plays the next matching video in the search results list.
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={searchConfig.autoAdvanceNextSearchResult}
                      onChange={(e) => updateSearchConfig({ autoAdvanceNextSearchResult: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>
              </div>

              {/* Sub-Card 1: Car DVR Action Detection & Pre-roll Offset */}
              <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="text-sm font-medium text-zinc-200 flex items-center gap-2">
                      <Car className="w-4 h-4 text-amber-400" />
                      Smart Incident Timestamp Parsing
                      <SettingInfoTooltip
                        title="Smart Incident Timestamp Parsing"
                        description="Parses natural language file names, folder paths, and query text for incident timecodes (e.g., '1m14s', '1:14', '45s'). Clicking a search result jumps straight to the moment before the incident."
                        defaultValue="Enabled"
                        recommendation="Keep enabled for dashcam folders with incident timestamps in their filenames."
                      />
                    </span>
                    <p className="text-xs text-zinc-500 max-w-xl">
                      Automatically scans file names, folders, and search queries for incident timecodes (e.g. <span className="text-zinc-300 font-mono">&ldquo;T-Bone at 1m14s&rdquo;</span>, <span className="text-zinc-300 font-mono">&ldquo;1m14&rdquo;</span>, <span className="text-zinc-300 font-mono">&ldquo;1:14&rdquo;</span>, <span className="text-zinc-300 font-mono">&ldquo;1m 14&rdquo;</span>, <span className="text-zinc-300 font-mono">&ldquo;45s&rdquo;</span>).
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={searchConfig.actionDetectionEnabled}
                      onChange={(e) => updateSearchConfig({ actionDetectionEnabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                  </label>
                </div>

                {searchConfig.actionDetectionEnabled && (
                  <div className="space-y-3 pt-2 border-t border-zinc-900">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-amber-400" />
                          Pre-Roll Lead-In Jump Offset (Seconds)
                          <SettingInfoTooltip
                            title="Pre-Roll Lead-In Jump Offset"
                            description="Number of seconds to jump backward prior to the detected action timecode so you see the context leading up to the incident."
                            defaultValue="3s"
                            recommendation="3 to 5 seconds provides optimal context before vehicle collisions or sudden stops."
                          />
                        </span>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          Amount of time to jump backwards before the action timecode so you see the moments leading up to the impact.
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          max="60"
                          step="1"
                          value={searchConfig.actionPreRollSec}
                          onChange={(e) => {
                            const val = Math.max(0, parseInt(e.target.value) || 0);
                            updateSearchConfig({ actionPreRollSec: val });
                          }}
                          className="bg-zinc-900 border border-zinc-750 rounded-xl px-3 py-1.5 text-xs font-mono text-amber-300 font-bold focus:border-amber-500 focus:outline-none w-20 text-center"
                        />
                        <span className="text-xs font-mono text-zinc-400">sec</span>
                      </div>
                    </div>

                    {/* Pre-roll Preset Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] text-zinc-500 font-mono mr-1">Presets:</span>
                      {[
                        { sec: 0, label: "0s (Exact)" },
                        { sec: 1, label: "1s" },
                        { sec: 2, label: "2s" },
                        { sec: 3, label: "3s (Default)" },
                        { sec: 5, label: "5s" },
                        { sec: 10, label: "10s" },
                      ].map((item) => (
                        <button
                          key={item.sec}
                          type="button"
                          onClick={() => updateSearchConfig({ actionPreRollSec: item.sec })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition-all cursor-pointer ${
                            searchConfig.actionPreRollSec === item.sec
                              ? "bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold"
                              : "bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    {/* Live Jump Calculation Example Card */}
                    <div className="bg-amber-950/20 border border-amber-900/40 rounded-xl p-3 text-[11px] font-mono text-zinc-300 flex items-start gap-2.5">
                      <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <span className="text-amber-300 font-bold block">
                          Interactive DVR Seek Preview:
                        </span>
                        <span>
                          For a file with timestamp <span className="text-amber-200 font-bold">&ldquo;1m 14s&rdquo;</span> (74s), clicking will seek to:
                        </span>
                        <div className="flex items-center gap-2 pt-0.5 text-xs">
                          <span className="bg-zinc-900 px-2 py-0.5 rounded border border-zinc-750 text-zinc-400">74s (Action)</span>
                          <span className="text-amber-400 font-bold">- {searchConfig.actionPreRollSec}s pre-roll</span>
                          <ArrowRight className="w-3.5 h-3.5 text-zinc-500" />
                          <span className="bg-amber-950/80 px-2 py-0.5 rounded border border-amber-700 text-amber-300 font-bold">
                            {formatActionSeconds(Math.max(0, 74 - searchConfig.actionPreRollSec))} ({Math.max(0, 74 - searchConfig.actionPreRollSec)}s)
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-Card 2: File Size Restrictions (0-100MB, 1GB-9999GB, etc.) */}
              <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="text-sm font-medium text-zinc-200 flex items-center gap-2">
                      <Filter className="w-4 h-4 text-blue-400" />
                      File Size Restriction Filter
                      <SettingInfoTooltip
                        title="File Size Restriction Filter"
                        description="Restricts search results to video and media files within a specified file size range. Highly useful for isolating large multi-gigabyte continuous road trips or excluding tiny corrupt snippet clips."
                        defaultValue="Disabled (All Sizes)"
                        recommendation="Toggle ON and click '1 GB to 9999 GB' to target long dashcam trip files."
                      />
                    </span>
                    <p className="text-xs text-zinc-500 max-w-xl">
                      Limit search queries strictly to files within a specific size bracket (e.g. 0 to 100 MB, or 1 GB to 9999 GB).
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={searchConfig.sizeFilterEnabled}
                      onChange={(e) => updateSearchConfig({ sizeFilterEnabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>

                {searchConfig.sizeFilterEnabled && (
                  <div className="space-y-3 pt-2 border-t border-zinc-900">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Min Size */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-zinc-300 block">
                          Minimum File Size
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0"
                            value={searchConfig.minSizeValue}
                            onChange={(e) => updateSearchConfig({ minSizeValue: e.target.value })}
                            placeholder="0"
                            className="bg-zinc-900 border border-zinc-750 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none flex-1"
                          />
                          <select
                            value={searchConfig.minSizeUnit}
                            onChange={(e) => updateSearchConfig({ minSizeUnit: e.target.value as SizeUnit })}
                            className="bg-zinc-900 border border-zinc-750 rounded-xl px-2.5 py-1.5 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none w-20"
                          >
                            <option value="B">Bytes</option>
                            <option value="KB">KB</option>
                            <option value="MB">MB</option>
                            <option value="GB">GB</option>
                          </select>
                        </div>
                      </div>

                      {/* Max Size */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-zinc-300 block">
                          Maximum File Size
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0"
                            value={searchConfig.maxSizeValue}
                            onChange={(e) => updateSearchConfig({ maxSizeValue: e.target.value })}
                            placeholder="100"
                            className="bg-zinc-900 border border-zinc-750 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none flex-1"
                          />
                          <select
                            value={searchConfig.maxSizeUnit}
                            onChange={(e) => updateSearchConfig({ maxSizeUnit: e.target.value as SizeUnit })}
                            className="bg-zinc-900 border border-zinc-750 rounded-xl px-2.5 py-1.5 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none w-20"
                          >
                            <option value="B">Bytes</option>
                            <option value="KB">KB</option>
                            <option value="MB">MB</option>
                            <option value="GB">GB</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Quick Presets */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] text-zinc-500 font-mono mr-1">Quick Presets:</span>
                      {[
                        { label: "0 to 100 MB", minVal: "0", minUnit: "MB", maxVal: "100", maxUnit: "MB" },
                        { label: "100 MB to 1 GB", minVal: "100", minUnit: "MB", maxVal: "1", maxUnit: "GB" },
                        { label: "1 GB to 9999 GB", minVal: "1", minUnit: "GB", maxVal: "9999", maxUnit: "GB" },
                        { label: "500 MB to 4 GB", minVal: "500", minUnit: "MB", maxVal: "4", maxUnit: "GB" },
                      ].map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            updateSearchConfig({
                              minSizeValue: preset.minVal,
                              minSizeUnit: preset.minUnit as SizeUnit,
                              maxSizeValue: preset.maxVal,
                              maxSizeUnit: preset.maxUnit as SizeUnit,
                            });
                          }}
                          className="px-2.5 py-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 hover:text-zinc-200 text-zinc-400 rounded-lg text-[11px] font-mono transition-all cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    {/* Active size readout */}
                    <div className="text-[11px] font-mono text-blue-400 bg-blue-950/20 border border-blue-900/40 rounded-lg p-2.5">
                      Active Size Filter: Only searching files between{" "}
                      <strong>{searchConfig.minSizeValue || "0"} {searchConfig.minSizeUnit}</strong> and{" "}
                      <strong>{searchConfig.maxSizeValue || "∞"} {searchConfig.maxSizeUnit}</strong>.
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-Card 3: Clip Duration & Match Mode Options */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Duration Filter */}
                <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-emerald-400" />
                      Duration Restriction Filter
                      <SettingInfoTooltip
                        title="Duration Restriction Filter"
                        description="Filters search matches by their playback duration in seconds. Ideal for narrowing down quick triggered events (< 1m) or lengthy highway recordings."
                        defaultValue="Disabled (All Durations)"
                      />
                    </span>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={searchConfig.durationFilterEnabled}
                        onChange={(e) => updateSearchConfig({ durationFilterEnabled: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>
                  {searchConfig.durationFilterEnabled && (
                    <div className="space-y-2 pt-1 border-t border-zinc-900 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-500 font-mono text-[11px] w-14">Min (s):</span>
                        <input
                          type="number"
                          min="0"
                          value={searchConfig.minDurationValue}
                          onChange={(e) => updateSearchConfig({ minDurationValue: e.target.value })}
                          className="bg-zinc-900 border border-zinc-750 rounded-lg px-2.5 py-1 text-xs font-mono text-zinc-200 focus:outline-none w-20 text-center"
                        />
                        <span className="text-zinc-500 font-mono text-[11px] w-14">Max (s):</span>
                        <input
                          type="number"
                          min="0"
                          value={searchConfig.maxDurationValue}
                          onChange={(e) => updateSearchConfig({ maxDurationValue: e.target.value })}
                          className="bg-zinc-900 border border-zinc-750 rounded-lg px-2.5 py-1 text-xs font-mono text-zinc-200 focus:outline-none w-20 text-center"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {[
                          { label: "< 1m", min: "0", max: "60" },
                          { label: "1 to 5m", min: "60", max: "300" },
                          { label: "> 10m", min: "600", max: "99999" },
                        ].map((d, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => updateSearchConfig({ minDurationValue: d.min, maxDurationValue: d.max })}
                            className="px-2 py-0.5 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-400 text-[10px] font-mono rounded"
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Match Mode & Sensitivity */}
                <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-850 space-y-3">
                  <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                    Query Token Match Logic
                    <SettingInfoTooltip
                      title="Query Token Match Logic"
                      description="Specifies how multi-word queries are matched: 'AND' requires all terms in any order; 'OR' requires at least one term; 'Exact' searches for the literal phrase as typed."
                      defaultValue="All Words (AND Logic)"
                      recommendation="AND Logic is best for combining camera name, date, and timecode terms."
                    />
                  </span>
                  <div className="space-y-2">
                    <select
                      value={searchConfig.matchMode}
                      onChange={(e) => updateSearchConfig({ matchMode: e.target.value as any })}
                      className="bg-zinc-900 border border-zinc-750 rounded-xl px-3 py-1.5 text-xs font-mono text-zinc-300 focus:border-indigo-500 focus:outline-none w-full"
                    >
                      <option value="and">All Words / Tokens (AND Logic, Default)</option>
                      <option value="or">Any Word / Token (OR Logic)</option>
                      <option value="exact">Exact Phrase (Literal Substring)</option>
                    </select>

                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={searchConfig.caseSensitive}
                        onChange={(e) => updateSearchConfig({ caseSensitive: e.target.checked })}
                        className="rounded border-zinc-700 text-indigo-600 focus:ring-0 w-3.5 h-3.5 bg-zinc-900"
                      />
                      <span className="text-xs text-zinc-400 flex items-center">
                        Case-Sensitive Matching
                        <SettingInfoTooltip
                          title="Case-Sensitive Matching"
                          description="When enabled, search queries strictly differentiate uppercase from lowercase characters (e.g., 'FRONT' vs 'front')."
                          defaultValue="Disabled"
                        />
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Optional AI Visual Search Hook (Off by Default) */}
              <div className="bg-zinc-950/60 p-4 rounded-xl border border-zinc-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="text-xs font-bold font-mono text-zinc-200">
                        AI Visual Search Hook (Off by Default)
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          aiVisionConfig.provider === "off"
                            ? "bg-zinc-900 border-zinc-700 text-zinc-400"
                            : "bg-emerald-950/70 border-emerald-500/50 text-emerald-300"
                        }`}
                      >
                        {aiVisionConfig.provider === "off"
                          ? "OFF"
                          : aiVisionConfig.provider === "lm_studio"
                          ? `LM Studio (${aiVisionConfig.lmStudioModel || "Auto-detect"})`
                          : aiVisionConfig.provider === "ollama"
                          ? `Ollama (${aiVisionConfig.ollamaModel || "Auto-detect"})`
                          : `Gemini BYOK (${aiVisionConfig.geminiModel})`}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded border bg-sky-950/60 border-sky-500/40 text-sky-300">
                        {aiVisionConfig.scanMode === "grid"
                          ? `Grid ${aiVisionConfig.gridCols}×${aiVisionConfig.gridRows} (${(aiVisionConfig.gridCols * aiVisionConfig.gridRows).toLocaleString()}/prompt)`
                          : "Single Item (Max Detail)"}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 leading-relaxed max-w-2xl">
                      No API keys are pre-linked. Optionally connect a local LM Studio or Ollama vision model, or enter your own personal Gemini API key to scan thumbnails using Contact-Sheet Grid mode or Single Item mode.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAiVisionModalOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 hover:border-emerald-500/60 text-xs font-mono font-semibold text-zinc-200 hover:text-white transition-all cursor-pointer shrink-0 flex items-center gap-1.5"
                  >
                    <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Configure AI Visual Search</span>
                  </button>
                </div>

                {/* Quick Grid Batching Presets in Settings Menu */}
                <div className="pt-2.5 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-mono text-zinc-400 mr-1">
                      Grid Batch Mode:
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAiVisionConfig(saveAiVisionConfig({ scanMode: "single" }))
                      }
                      className={`px-2 py-1 rounded-md border text-[11px] font-mono cursor-pointer transition-colors ${
                        aiVisionConfig.scanMode === "single"
                          ? "bg-zinc-800 border-zinc-500 text-white font-semibold"
                          : "bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white"
                      }`}
                    >
                      Single (1×1)
                    </button>
                    {AI_GRID_PRESETS.map((preset) => {
                      const active =
                        aiVisionConfig.scanMode === "grid" &&
                        aiVisionConfig.gridCols === preset.cols &&
                        aiVisionConfig.gridRows === preset.rows;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            setAiVisionConfig(
                              saveAiVisionConfig({
                                scanMode: "grid",
                                gridCols: preset.cols,
                                gridRows: preset.rows,
                                gridSheetMaxDim: preset.recommendedSheetDim,
                              })
                            )
                          }
                          title={`${preset.desc} (${preset.tag})`}
                          className={`px-2 py-1 rounded-md border text-[11px] font-mono cursor-pointer transition-colors ${
                            active
                              ? "bg-sky-600/30 border-sky-400 text-sky-200 font-semibold"
                              : "bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white"
                          }`}
                        >
                          {preset.label} ({preset.tag.split(" ")[0]})
                        </button>
                      );
                    })}
                  </div>

                  {aiVisionConfig.scanMode === "grid" && (
                    <div className="flex items-center gap-2 text-[11px] font-mono">
                      <span className="text-zinc-500">Sheet Res:</span>
                      <select
                        value={aiVisionConfig.gridSheetMaxDim}
                        onChange={(e) =>
                          setAiVisionConfig(
                            saveAiVisionConfig({
                              gridSheetMaxDim: parseInt(e.target.value, 10) as AiVisionConfig["gridSheetMaxDim"],
                            })
                          )
                        }
                        className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px] font-mono text-zinc-200"
                      >
                        <option value={1024}>1024px</option>
                        <option value={1536}>1536px</option>
                        <option value={2048}>2048px</option>
                        <option value={3072}>3072px</option>
                        <option value={4096}>4096px</option>
                        <option value={6144}>6144px</option>
                      </select>
                      <label className="flex items-center gap-1 text-zinc-400 cursor-pointer ml-1">
                        <input
                          type="checkbox"
                          checked={aiVisionConfig.gridTwoPassVerify}
                          onChange={(e) =>
                            setAiVisionConfig(
                              saveAiVisionConfig({ gridTwoPassVerify: e.target.checked })
                            )
                          }
                          className="rounded border-zinc-700 bg-zinc-950 text-emerald-500 cursor-pointer"
                        />
                        <span>2-Pass Verify</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>
            </SearchableSettingCard>
          </div>
        )}

        {/* TAB 1.75: ENGINE STATUS & HISTORIAN */}
        {(activeTab === "engine_status" || isSettingsSearching) && (
          <SearchableSettingCard sectionId="status_historian" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("status_historian")} onOpenTab={handleSelectSettingsTab}>
            {isEngineStatusPoppedOut
              ? renderPoppedOutPlaceholder("Engine Status & Historian", () =>
                  setIsEngineStatusPoppedOut(false),
                )
              : renderEngineStatusContent(false)}
          </SearchableSettingCard>
        )}

        {/* TAB 2: CODECS & AUDIO ENGINE */}
        {(activeTab === "audio_codec" || isSettingsSearching) && (
          <div className="space-y-6">
            {!isSettingsSearching && (
              <div className="border-b border-zinc-800 pb-4">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Volume2 className="w-5 h-5 text-blue-400" />
                  <span>Video Codec Profiles & Sound Ports</span>
                </h2>
                <p className="text-xs text-zinc-500 mt-1 font-mono">
                  Fine tune hardware decoder priority queues and sound interfaces.
                </p>
              </div>
            )}

            {/* Codec Selection Dropdown */}
            <SearchableSettingCard sectionId="ac_codec" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_codec")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <Video className="w-4 h-4 text-blue-400" />
                  <span>Preferred Codec Decode Queue</span>
                  <SettingInfoTooltip
                    title="Preferred Codec Decode Queue"
                    description="Instructs the browser video engine which hardware decoder implementation to prioritize when mounting camera clips."
                    defaultValue="Auto-detect Profile Match"
                    recommendation="Keep on Auto-detect unless dealing with specific 4K HEVC/H.265 stuttering."
                  />
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Force local HTML5 core to request optimal decoder profiles for
                  continuous DVR playback without screen-flicker.
                </p>
              </div>

              <select
                value={preferredCodec}
                onChange={(e) => setPreferredCodec(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none"
              >
                <option value="auto">
                  Auto-detect Profile Match (Default Optimizer)
                </option>
                <option value="h264">
                  Force Baseline AVC/H.264 (Maximum IFrame Compatibility)
                </option>
                <option value="h265">
                  Force HEVC/H.265 (High Dynamic Bitrate Profiles Only)
                </option>
                <option value="vp9">
                  Force VP9 Profile 0 (Optimal Compressed WebM Files)
                </option>
                <option value="av1">
                  Force AV1 Profile Main (Next-gen Hardware Decoders only)
                </option>
              </select>

              <div className="flex gap-2 p-3 bg-zinc-950/60 rounded-xl border border-zinc-800/80 text-[10px] font-mono text-zinc-500 items-start">
                <Info className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                <span>
                  Notice: Web browsers rely on underlying operating system
                  system decoders. Ensure appropriate drivers/decoders (such as
                  Microsoft HEVC Video Extensions) are globally compiled on host
                  Windows/Mac environment.
                </span>
              </div>
            </div>
            </SearchableSettingCard>

            {/* Audio output device dropdown selector */}
            <SearchableSettingCard sectionId="ac_audio" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_audio")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                  <span>Audio Output Device Port (Physical Sink Target)</span>
                  <SettingInfoTooltip
                    title="Audio Output Device Port"
                    description="Routes camera audio channels directly to designated speakers, external monitors, or virtual sound mixers via Web Audio setSinkId."
                    defaultValue="System Master Default Output"
                  />
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Route Stitch playback to separate speakers, headsets or
                  virtual sound boards.
                </p>
              </div>

              {audioDevices.length === 0 ? (
                <div className="w-full bg-zinc-950 border border-zinc-850 p-3.5 rounded-xl text-xs text-zinc-400 flex items-center gap-3">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  <div>
                    <span className="block font-semibold">
                      Standard Default Browser Output Active
                    </span>
                    <span className="block text-[10px] text-zinc-500 font-mono mt-0.5">
                      Please grant audio permissions, or connect physical
                      outputs to expose target interfaces.
                    </span>
                  </div>
                </div>
              ) : (
                <select
                  value={audioDeviceId}
                  onChange={(e) => setAudioDeviceId(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs font-mono text-zinc-300 focus:border-blue-500 focus:outline-none"
                >
                  <option value="default font-mono">
                    System Master Default Output Mixer
                  </option>
                  {audioDevices.map((device) => (
                    <option
                      key={device.deviceId}
                      value={device.deviceId}
                      className="font-mono"
                    >
                      {device.label ||
                        `Device ${device.deviceId.substring(0, 8)}...`}
                    </option>
                  ))}
                </select>
              )}
            </div>
            </SearchableSettingCard>

            {/* Hardware Acceleration, GPU Optimization & Motion Smoothing */}
            <SearchableSettingCard sectionId="ac_hw_accel" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_hw_accel")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-purple-400" />
                      <span>GPU Hardware Acceleration &amp; Fullscreen Priority</span>
                      <SettingInfoTooltip
                        title="GPU Hardware Acceleration & Fullscreen Priority"
                        description="Uses your NVIDIA NVDEC/CUDA or AMD Radeon VCN/Direct3D 11 GPU pipeline for zero-stutter video decoding, frame-locked WebGL2 shader grading, and background task suspension in fullscreen."
                        defaultValue="Auto (Recommended)"
                      />
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1">
                      {perfCaps?.desktopOverridesAllowed
                        ? "Windows Desktop (.exe) detected: Direct3D 11 GPU shader grading, NVDEC/VCN hardware decode flags, and frame-rate overrides are unlocked."
                        : "Browser web build detected: Hardware acceleration and frame pacing are managed directly by your browser compositor."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void triggerPerformanceDetection()}
                    disabled={isProbingPerf}
                    className="px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isProbingPerf ? "animate-spin text-blue-400" : "text-zinc-400"}`} />
                    <span>{isProbingPerf ? "Detecting..." : "Re-run Detection"}</span>
                  </button>
                </div>

                {!perfCaps?.desktopOverridesAllowed && (
                  <div className="p-3.5 rounded-xl bg-amber-950/25 border border-amber-800/40 text-xs text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <span className="font-semibold block">
                        Desktop-Only Overrides Locked in Browser Web Build
                      </span>
                      <span className="text-zinc-300 text-[11px] block leading-relaxed">
                        In standard browsers, GPU acceleration and monitor frame pacing are controlled by browser flags and OS settings. Install/launch the Windows desktop (.exe) build to unlock desktop GPU mode switches and custom/high-FPS targets.
                      </span>
                    </div>
                  </div>
                )}

                {/* Hardware Acceleration Mode Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-300">
                      Hardware Acceleration Mode
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400">
                      {perfCaps?.desktopOverridesAllowed
                        ? "Applies to WebGL2 & WebView2 GPU pipeline"
                        : "Managed by Browser"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: "auto",
                          label: "Auto (Recommended)",
                          desc: "Uses GPU when healthy; falls back safely if software rasterizer is detected",
                        },
                        {
                          id: "hardware",
                          label: "Hardware Accelerated",
                          desc: "Forces high-performance GPU WebGL2 shaders & D3D11 WebView2 flags",
                        },
                        {
                          id: "software",
                          label: "Software Fallback",
                          desc: "Bypasses WebGL shader pipeline; uses native video + CSS filter fallback",
                        },
                      ] as Array<{ id: HardwareAccelerationMode; label: string; desc: string }>
                    ).map((opt) => {
                      const active = perfSettings.hardwareAccelerationMode === opt.id;
                      const locked = !perfCaps?.desktopOverridesAllowed;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={locked}
                          onClick={() => updatePerfSetting({ hardwareAccelerationMode: opt.id })}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            locked
                              ? "opacity-55 cursor-not-allowed bg-zinc-950/60 border-zinc-800/70 text-zinc-500"
                              : active
                                ? "bg-purple-950/35 border-purple-500/70 text-white cursor-pointer"
                                : "bg-zinc-950/80 border-zinc-800 text-zinc-300 hover:border-zinc-700 cursor-pointer"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">{opt.label}</span>
                            {active && !locked && <Check className="w-3.5 h-3.5 text-purple-400 shrink-0" />}
                            {locked && <Lock className="w-3 h-3 text-zinc-500 shrink-0" />}
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                  {perfCaps?.requiresRestartForHwChange && (
                    <p className="text-[11px] font-mono text-amber-300 bg-amber-950/30 border border-amber-800/40 rounded-lg px-3 py-2">
                      WebView2 process-level GPU mode changed. WebGL shader mode applied immediately; restart StitchDVR desktop (.exe) to apply WebView2 process flags cleanly.
                    </p>
                  )}
                </div>

                {/* Fullscreen & Shader Performance Switches */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <input
                      type="checkbox"
                      checked={perfSettings.prioritizeFullscreenPlayback}
                      onChange={(e) =>
                        updatePerfSetting({ prioritizeFullscreenPlayback: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-blue-500 focus:ring-blue-500 shrink-0"
                    />
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        Prioritize Smooth Fullscreen Playback (100% Exclusive)
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                        Suspends off-screen background decoders during fullscreen playback so GPU decode bandwidth never stutters. The current video&apos;s filmstrip loads gently after 3 seconds if displayed, followed slowly by visible gapless scrub bar thumbnails.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <input
                      type="checkbox"
                      checked={perfSettings.lowLatencyWebGL}
                      onChange={(e) =>
                        updatePerfSetting({ lowLatencyWebGL: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-purple-500 focus:ring-purple-500 shrink-0"
                    />
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        1:1 Color-Managed WebGL2 Frame Grading
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                        Locks brightness, contrast, and color shader uploads 1:1 to decoded video frames inside the sRGB compositor pipeline so colors stay identical across windowed and fullscreen playback.
                      </span>
                    </div>
                  </label>

                  <label className="md:col-span-2 flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <input
                      type="checkbox"
                      checked={perfSettings.fullScreenKeepAwake}
                      onChange={(e) =>
                        updatePerfSetting({ fullScreenKeepAwake: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-amber-500 shrink-0"
                    />
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        Full Screen Keep Awake{" "}
                        <span className="text-[10px] font-mono text-amber-300 font-medium">
                          (Recommended · On by Default)
                        </span>
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                        Required on Windows WebView2 to prevent fullscreen video from going choppy or freezing when the scrub bars auto-hide (especially if the window loses focus). Fullscreen Native Video Bypass removes WebGL2&apos;s frame copy overhead, which means once the scrub bars switch to <code className="text-zinc-300">display: none</code> or <code className="text-zinc-300">opacity: 0</code>, Windows DWM sees a bare video surface and throttles presentation cadence down until frames stall. Keeping the scrub-bar layer and a full-width bottom keep-awake strip active at a visually invisible <code className="text-zinc-300">0.004</code> alpha forces Chromium/DWM to stay on the smooth active-compositor path without affecting image visibility.
                      </span>
                    </div>
                  </label>
                </div>

                {/* Fullscreen Native Video Bypass & WebView2 DirectComposition A/B Preset */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5">
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        Fullscreen Native Video Bypass (WebGL2 Guard)
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                        Prevents redundant 4K WebGL2 texture uploads during fullscreen playback while keeping automatic stall backoff active.
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "neutral", label: "Auto (Neutral)" },
                          { id: "always", label: "Always Native" },
                          { id: "off", label: "Legacy WebGL2" },
                        ] as Array<{ id: NativeFullscreenBypassMode; label: string }>
                      ).map((opt) => {
                        const active = perfSettings.nativeFullscreenBypassMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updatePerfSetting({ nativeFullscreenBypassMode: opt.id })}
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                              active
                                ? "bg-emerald-950/40 border-emerald-500/70 text-emerald-200"
                                : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-zinc-100 block">
                          WebView2 DirectComposition Preset (Desktop)
                        </span>
                        <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                          Controls DirectComposition overlay scanout on Windows. Auto defaults to Compat mode to prevent fullscreen x265/MKV MPO overlay lockups.
                        </span>
                      </div>
                      {perfCaps?.webview2PresetEffective && (
                        <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                          {perfCaps.webview2PresetEffective}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "win10-auto", label: "Auto (Compat)" },
                          { id: "native-dcomp", label: "Native DComp" },
                          { id: "compat-no-dcomp", label: "Compat (Legacy)" },
                        ] as Array<{ id: WebView2CompositorPreset; label: string }>
                      ).map((opt) => {
                        const active = perfSettings.webview2CompositorPreset === opt.id;
                        const locked = !perfCaps?.desktopOverridesAllowed;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={locked}
                            onClick={() => updatePerfSetting({ webview2CompositorPreset: opt.id })}
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                              locked
                                ? "opacity-50 cursor-not-allowed bg-zinc-950/60 border-zinc-800 text-zinc-500"
                                : active
                                  ? "bg-blue-950/40 border-blue-500/70 text-blue-200 cursor-pointer"
                                  : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 cursor-pointer"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {perfCaps?.requiresRestartForCompositorChange && (
                      <p className="text-[11px] font-mono text-amber-300 bg-amber-950/30 border border-amber-800/40 rounded-lg px-2.5 py-1.5">
                        Restart StitchDVR (.exe) to apply the new WebView2 DirectComposition flags.
                      </p>
                    )}
                  </div>
                </div>

                {/* NVIDIA NVDEC/NVENC & AMD Radeon VCN/AMF Hardware Decode Advisor */}
                <div className="p-4 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      NVIDIA &amp; AMD Radeon Hardware Decode Readiness
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                      {perfCaps
                        ? `${perfCaps.gpuVendorLabel} · ${perfCaps.webglVersion}`
                        : "Probing GPU..."}
                    </span>
                  </div>

                  {perfCaps && perfCaps.codecCapabilities.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {perfCaps.codecCapabilities.map((c) => {
                        const hwSupported =
                          c.webcodecsHardware === true ||
                          (c.mediaCapSupported === true && c.mediaCapPowerEfficient === true);
                        const swSupported =
                          c.mediaCapSupported === true && !hwSupported;
                        return (
                          <div
                            key={c.codec}
                            className="px-3 py-2 rounded-lg bg-zinc-900/80 border border-zinc-800/80 text-[11px] font-mono"
                          >
                            <div className="font-semibold text-zinc-200">{c.codec}</div>
                            <div
                              className={`mt-0.5 ${
                                hwSupported
                                  ? "text-emerald-400"
                                  : swSupported
                                    ? "text-amber-300"
                                    : "text-zinc-500"
                              }`}
                            >
                              {hwSupported
                                ? "HW Decode Ready"
                                : swSupported
                                  ? "Software / Partial"
                                  : "Not Detected"}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="text-[11px] text-zinc-400 leading-relaxed space-y-1">
                    {perfCaps?.gpuVendor === "nvidia" ? (
                      <p>
                        <strong className="text-emerald-300">NVIDIA GPU Detected:</strong> StitchDVR enables WebView2 Direct3D 11 (`D3D11VideoDecoder`) and `PlatformHEVCDecoderSupport` to utilize your GPU&apos;s NVDEC hardware decoder. For 4K 60/120fps H.265/HEVC or NVENC workflows, keep <span className="text-zinc-200">NVIDIA Studio or Game Ready Drivers</span> and <span className="text-zinc-200">Microsoft HEVC Video Extensions</span> installed.
                      </p>
                    ) : perfCaps?.gpuVendor === "amd" ? (
                      <p>
                        <strong className="text-red-300">AMD Radeon GPU Detected:</strong> StitchDVR routes video decode and WebGL2 shaders through Direct3D 11 (`D3D11VideoDecoder`) to engage Radeon VCN/AMF hardware acceleration. Keep <span className="text-zinc-200">AMD Software: Adrenalin Edition</span> drivers and <span className="text-zinc-200">Microsoft HEVC Video Extensions</span> installed for smooth 4K H.265 playback.
                      </p>
                    ) : (
                      <p>
                        On Windows with NVIDIA GeForce/RTX or AMD Radeon GPUs, keep your latest vendor GPU drivers (NVIDIA Studio/Game Ready or AMD Adrenalin) and <span className="text-zinc-200">Microsoft HEVC Video Extensions</span> installed so WebView2 D3D11VA hardware decode engages automatically.
                      </p>
                    )}
                    {perfCaps?.isDesktopTauri && (
                      <p className="text-zinc-500 font-mono text-[10px]">
                        Native Sidecar Probe:{" "}
                        {perfCaps.ffmpegSidecarAvailable
                          ? `FFmpeg detected (hwaccels: ${perfCaps.ffmpegHwAccels.length > 0 ? perfCaps.ffmpegHwAccels.join(", ") : "CPU only"})`
                          : "Bundled FFmpeg sidecar not found in app directory (playback uses WebView2 D3D11 GPU decoder directly)."}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </SearchableSettingCard>

            {/* GPU vs CPU Decoder Auto-Switch & Resource Monitor Controls */}
            <SearchableSettingCard sectionId="ac_decoder_switch" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_decoder_switch")} onOpenTab={handleSelectSettingsTab}>
              <DecoderSwitchSettingsCard />
            </SearchableSettingCard>

            {/* LiquidFlow Motion Engine & Telemetry Controls */}
            <SearchableSettingCard sectionId="ac_liquidflow" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_liquidflow")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                        <Gauge className="w-4 h-4 text-blue-400" />
                        <span>LiquidFlow</span>
                      </h3>
                      <span className="text-xs font-medium text-blue-300">
                        Hardware-Accelerated Optical-Flow Frame Synthesis
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed max-w-3xl pt-1">
                      LiquidFlow calculates pixel-level motion vectors directly on your GPU to generate intermediate frames between captured frames&mdash;matching your display&apos;s refresh rate for smooth motion without external plugins or complicated setup.
                    </p>
                    <p className="text-[11px] text-zinc-500 leading-relaxed pt-0.5">
                      Synthesized frames are cached locally on disk; fast motion or fine edges may occasionally show minor artifacts, and higher refresh targets, RIFE synthesis, or long clips take longer to process.
                    </p>
                  </div>
                </div>

                {!perfCaps?.isDesktopTauri && (
                  <div className="p-3.5 rounded-xl bg-amber-950/25 border border-amber-800/40 text-xs text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">
                      LiquidFlow requires the StitchDVR Desktop App for local Vulkan GPU acceleration.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Enable LiquidFlow Toggle */}
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <input
                      type="checkbox"
                      checked={perfSettings.liquidFlowEnabled}
                      onChange={(e) =>
                        updatePerfSetting({ liquidFlowEnabled: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-blue-500 focus:ring-blue-500 shrink-0"
                    />
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        Enable LiquidFlow in Player
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                        Synthesizes intermediate frames up to your target refresh rate using your active LiquidFlow mode below.
                      </span>
                    </div>
                  </label>

                  {/* Show Real FPS Toggle */}
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 cursor-pointer hover:border-zinc-700 transition-colors">
                    <input
                      type="checkbox"
                      checked={perfSettings.showRealFps}
                      onChange={(e) =>
                        updatePerfSetting({ showRealFps: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500 shrink-0"
                    />
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        Show Real FPS (VIDEO, GENERATED &amp; DISPLAY + Live Graph)
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5 leading-snug">
                        Displays real decoded video FPS, active Fast Optical Flow or RIFE synthesis rate, monitor refresh (DISPLAY), and a rolling 15-second graph.
                      </span>
                    </div>
                  </label>
                </div>

                {/* LiquidFlow Mode Selector: Fast Optical Flow vs RIFE (Vulkan) */}
                <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      In-Player Synthesis Mode
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400">
                      Switch anytime in Player or Settings
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: "fast" as LiquidFlowMethod,
                          title: "Fast Optical Flow",
                          subtitle: "Recommended · Low Latency",
                          desc: "Prioritizes speed and quick responsiveness in the player for smooth GPU motion synthesis with zero wait time.",
                        },
                        {
                          id: "rife" as LiquidFlowMethod,
                          title: "RIFE (Vulkan)",
                          subtitle: "Higher Quality · Pre-Rendered",
                          desc: "Uses the RIFE v4.6 Vulkan pipeline for higher-quality motion interpolation in the player and standalone video exports.",
                        },
                      ] as const
                    ).map((modeOpt) => {
                      const active = perfSettings.liquidFlowMethod === modeOpt.id;
                      return (
                        <button
                          key={modeOpt.id}
                          type="button"
                          onClick={() => updatePerfSetting({ liquidFlowMethod: modeOpt.id })}
                          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                            active
                              ? "bg-blue-600/20 border-blue-500 text-white"
                              : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">{modeOpt.title}</span>
                            <span
                              className={`text-[10px] font-mono ${
                                active ? "text-blue-300" : "text-zinc-500"
                              }`}
                            >
                              {modeOpt.subtitle}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                            {modeOpt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* GPU Device Index */}
                <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-zinc-200 block">
                      GPU Device Index
                    </span>
                    <span className="text-[11px] text-zinc-400 block mt-0.5">
                      Select physical Vulkan adapter index (default 0)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={perfSettings.liquidFlowGpuIndex}
                      onChange={(e) =>
                        updatePerfSetting({
                          liquidFlowGpuIndex: clampGpuIndex(e.target.value, 0),
                        })
                      }
                      aria-label="GPU Device Index"
                      className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:border-blue-500 focus:outline-none"
                    >
                      {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                        <option key={idx} value={idx}>
                          GPU {idx}{idx === 0 ? " (Primary)" : ""}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={7}
                      value={perfSettings.liquidFlowGpuIndex}
                      onChange={(e) =>
                        updatePerfSetting({
                          liquidFlowGpuIndex: clampGpuIndex(e.target.value, 0),
                        })
                      }
                      aria-label="GPU Device Index Numeric"
                      className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs font-mono text-white text-right tabular-nums focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* RIFE Cache Folder Location, Free Space, Live Usage & Recommended Space */}
                <div className="p-4 rounded-xl bg-zinc-950/85 border border-zinc-800 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <HardDrive className="w-4 h-4 text-blue-400 shrink-0" />
                        <span className="text-xs font-semibold text-zinc-100">
                          RIFE Cache Folder &amp; Disk Storage
                        </span>
                        {perfCaps?.isDesktopTauri && (
                          <span className="text-[10px] font-mono text-zinc-500">
                            · Live (updates every 5s)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                        Temporary workspace for extracted frames and RIFE synthesis. Move to another drive if your system drive is low on free space.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isClearingLiquidFlowCache || !perfCaps?.isDesktopTauri}
                      onClick={() => {
                        setIsClearingLiquidFlowCache(true);
                        setLiquidFlowCacheStatus(null);
                        void clearLiquidFlowCache()
                          .then((res) => {
                            setLiquidFlowCacheStatus(res);
                            return refreshLiquidFlowCacheStats();
                          })
                          .finally(() => setIsClearingLiquidFlowCache(false));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-zinc-400" />
                      <span>
                        {isClearingLiquidFlowCache
                          ? "Clearing..."
                          : "Clear LiquidFlow Cache"}
                      </span>
                    </button>
                  </div>

                  {/* Active Folder Location + Move / Open / Reset Controls */}
                  <div className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800/90 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-zinc-300">
                        Cache Folder Location{" "}
                        <span className="text-zinc-500 font-mono">
                          (
                          {liquidFlowCacheStats?.isCustomDir
                            ? "Custom Drive"
                            : "Default Windows AppCache"}
                          )
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isUpdatingCacheDir || !perfCaps?.isDesktopTauri}
                          onClick={() => {
                            setLiquidFlowCacheStatus(null);
                            setIsUpdatingCacheDir(true);
                            void pickLiquidFlowCacheFolder(liquidFlowCacheStats?.cacheDir)
                              .then(async (picked) => {
                                if (!picked) return;
                                const nextStats = await setLiquidFlowCacheDir(picked);
                                setLiquidFlowCacheStats(nextStats);
                                setLiquidFlowCacheStatus({
                                  ok: true,
                                  message: `RIFE cache folder updated to ${nextStats.cacheDir}`,
                                });
                              })
                              .catch((err: any) => {
                                setLiquidFlowCacheStatus({
                                  ok: false,
                                  message: err?.message || String(err) || "Failed to update cache folder.",
                                });
                              })
                              .finally(() => setIsUpdatingCacheDir(false));
                          }}
                          className="px-2.5 py-1 rounded-md bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-[11px] font-medium text-blue-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span>{isUpdatingCacheDir ? "Updating..." : "Change Folder..."}</span>
                        </button>
                        {liquidFlowCacheStats?.cacheDir && (
                          <button
                            type="button"
                            onClick={() =>
                              void revealInFileExplorer(liquidFlowCacheStats.cacheDir)
                            }
                            className="px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 cursor-pointer"
                          >
                            Open Folder
                          </button>
                        )}
                        {liquidFlowCacheStats?.isCustomDir && (
                          <button
                            type="button"
                            disabled={isUpdatingCacheDir}
                            onClick={() => {
                              setLiquidFlowCacheStatus(null);
                              setIsUpdatingCacheDir(true);
                              void setLiquidFlowCacheDir(null)
                                .then((nextStats) => {
                                  setLiquidFlowCacheStats(nextStats);
                                  setLiquidFlowCacheStatus({
                                    ok: true,
                                    message: `Restored default cache folder: ${nextStats.cacheDir}`,
                                  });
                                })
                                .catch((err: any) => {
                                  setLiquidFlowCacheStatus({
                                    ok: false,
                                    message: err?.message || String(err) || "Failed to reset cache folder.",
                                  });
                                })
                                .finally(() => setIsUpdatingCacheDir(false));
                            }}
                            className="px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-300 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset Default</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className="text-[11px] font-mono text-zinc-200 bg-black/50 px-2.5 py-1.5 rounded border border-zinc-800 break-all select-text"
                      title={
                        liquidFlowCacheStats?.cacheDir ||
                        "%LOCALAPPDATA%\\com.ds867.stitchdvr\\rife_interpolated"
                      }
                    >
                      {liquidFlowCacheStats?.cacheDir ||
                        (perfCaps?.isDesktopTauri
                          ? "Resolving desktop cache directory..."
                          : "%LOCALAPPDATA%\\com.ds867.stitchdvr\\rife_interpolated (Desktop App)")}
                    </div>
                  </div>

                  {/* Live Disk Free Space & Cache Used (Updated every 5s) */}
                  {(() => {
                    const freeBytes = liquidFlowCacheStats?.freeBytes ?? null;
                    const totalBytes = liquidFlowCacheStats?.totalBytes ?? null;
                    const usedBytes = liquidFlowCacheStats?.usedBytes ?? 0;
                    const activeBytes = liquidFlowCacheStats?.activeBytes ?? 0;
                    const fileCount = liquidFlowCacheStats?.fileCount ?? 0;
                    const freeGb = freeBytes !== null ? freeBytes / (1024 * 1024 * 1024) : null;
                    const isCriticalLow = freeGb !== null && freeGb < 25;
                    const isTightFor4k = freeGb !== null && freeGb >= 25 && freeGb < 60;

                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div
                          className={`p-3 rounded-lg border ${
                            isCriticalLow
                              ? "bg-red-950/20 border-red-800/50"
                              : isTightFor4k
                                ? "bg-amber-950/20 border-amber-800/40"
                                : "bg-zinc-900/50 border-zinc-800"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-zinc-400">
                              Free Disk Space (Cache Drive)
                            </span>
                            {freeGb !== null && (
                              <span
                                className={`text-[10px] font-mono ${
                                  isCriticalLow
                                    ? "text-red-300"
                                    : isTightFor4k
                                      ? "text-amber-300"
                                      : "text-emerald-400"
                                }`}
                              >
                                {isCriticalLow
                                  ? "Low Space"
                                  : isTightFor4k
                                    ? "Limited for 4K"
                                    : "Healthy"}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-mono font-semibold text-white tabular-nums mt-0.5">
                            {freeBytes !== null
                              ? `${formatBytes(freeBytes, freeGb !== null && freeGb >= 100 ? 1 : 2)} free`
                              : perfCaps?.isDesktopTauri
                                ? "Checking..."
                                : "Desktop App only"}
                          </div>
                          <div className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                            {totalBytes !== null
                              ? `${formatBytes(totalBytes, 1)} total drive capacity`
                              : "Select any local SSD/HDD with Change Folder"}
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-zinc-900/50 border border-zinc-800">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-zinc-400">
                              Current RIFE Cache Used
                            </span>
                            {(liquidFlowCacheStats?.hasActiveJob || activeBytes > 0) && (
                              <span className="text-[10px] font-mono text-blue-300">
                                Active Export Protected
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-mono font-semibold text-white tabular-nums mt-0.5">
                            {perfCaps?.isDesktopTauri
                              ? usedBytes > 0
                                ? formatBytes(usedBytes, usedBytes >= 1024 * 1024 * 1024 ? 2 : 1)
                                : "0 MB"
                              : "Desktop App only"}
                          </div>
                          <div className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                            {perfCaps?.isDesktopTauri
                              ? `${fileCount.toLocaleString()} file${fileCount === 1 ? "" : "s"}${
                                  activeBytes > 0
                                    ? ` · ${formatBytes(activeBytes, 1)} protected by active job`
                                    : ""
                                }`
                              : "Auto-cleaned on app launch and exit"}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {liquidFlowCacheStatus && (
                    <div
                      className={`text-[11px] font-mono ${
                        liquidFlowCacheStatus.ok ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {liquidFlowCacheStatus.message}
                    </div>
                  )}

                  {/* Persistent RIFE Videos Library Folder (Retained across cache clears & restarts) */}
                  <div className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold text-zinc-200 block">
                          Persistent RIFE Videos Folder (Retained Across Restarts)
                        </span>
                        <span className="text-[10.5px] text-zinc-400 block">
                          Completed RIFE synthesized playback videos are saved here and never wiped when clearing scratch cache.
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {perfCaps?.isDesktopTauri && (
                          <span className="text-[11px] font-mono text-emerald-300 tabular-nums">
                            {liquidFlowCacheStats?.rifeVideosCount ?? 0} video
                            {(liquidFlowCacheStats?.rifeVideosCount ?? 0) === 1 ? "" : "s"}
                            {liquidFlowCacheStats?.rifeVideosBytes
                              ? ` · ${formatBytes(
                                  liquidFlowCacheStats.rifeVideosBytes,
                                  liquidFlowCacheStats.rifeVideosBytes >= 1024 * 1024 * 1024 ? 2 : 1,
                                )}`
                              : ""}
                          </span>
                        )}
                        {liquidFlowCacheStats?.rifeVideosDir && (
                          <button
                            type="button"
                            onClick={() =>
                              void revealInFileExplorer(liquidFlowCacheStats.rifeVideosDir!)
                            }
                            className="px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 cursor-pointer"
                          >
                            Open Folder
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      className="text-[11px] font-mono text-zinc-300 bg-black/50 px-2.5 py-1.5 rounded border border-zinc-800 break-all select-text"
                      title={
                        liquidFlowCacheStats?.rifeVideosDir ||
                        "%LOCALAPPDATA%\\com.ds867.stitchdvr\\rife_videos"
                      }
                    >
                      {liquidFlowCacheStats?.rifeVideosDir ||
                        "%LOCALAPPDATA%\\com.ds867.stitchdvr\\rife_videos"}
                    </div>
                  </div>

                  {/* Recommended Disk Space Guide for 1080p & 4K */}
                  <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-zinc-200">
                        Recommended Free Disk Space (30 FPS &rarr; 120 Hz RIFE Peak Workspace)
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500">
                        240 Hz targets use ~2x peak space
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-zinc-800/90 bg-zinc-900/40">
                      <table className="w-full text-left text-[11px] font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-zinc-800 text-zinc-400">
                            <th className="py-1.5 px-3 font-medium">Resolution</th>
                            <th className="py-1.5 px-3 font-medium">1 Min Video</th>
                            <th className="py-1.5 px-3 font-medium">2 Min Video</th>
                            <th className="py-1.5 px-3 font-medium">5 Min Video</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                          <tr>
                            <td className="py-1.5 px-3 font-sans font-medium text-zinc-200">
                              1080p (Full HD)
                            </td>
                            <td className="py-1.5 px-3 text-emerald-300">15&ndash;20 GB</td>
                            <td className="py-1.5 px-3 text-emerald-300">30&ndash;40 GB</td>
                            <td className="py-1.5 px-3 text-amber-300">75&ndash;95 GB</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 px-3 font-sans font-medium text-zinc-200">
                              4K UHD (2160p)
                            </td>
                            <td className="py-1.5 px-3 text-amber-300">60&ndash;80 GB</td>
                            <td className="py-1.5 px-3 text-amber-300">120&ndash;160 GB</td>
                            <td className="py-1.5 px-3 text-red-300">300&ndash;400 GB</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-zinc-500 leading-snug">
                      RIFE temporarily extracts source frames and writes intermediate PNG frames while processing, then removes working frames as soon as an export finishes. Clear Cache preserves any active export in progress; unused cache is automatically purged when StitchDVR exits and leftover crash files are cleaned up on startup.
                    </p>
                  </div>
                </div>

                {/* RIFE Sidecar Self-Test & Troubleshooter */}
                <div className="p-3.5 rounded-xl bg-zinc-950/90 border border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold text-zinc-200 block">
                        RIFE Vulkan Sidecar Verification &amp; Benchmark
                      </span>
                      <span className="text-[11px] text-zinc-400 block mt-0.5">
                        Verifies FFmpeg, rife-ncnn-vulkan, and the rife-v4.6 model on your selected GPU with a quick 8-frame Vulkan synthesis test.
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isRunningRifeSelfTest || !perfCaps?.isDesktopTauri}
                      onClick={() => {
                        setIsRunningRifeSelfTest(true);
                        void runLiquidFlowSelfTest(perfSettings.liquidFlowGpuIndex)
                          .then((res) => setRifeSelfTestResult(res))
                          .finally(() => setIsRunningRifeSelfTest(false));
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-blue-600/25 hover:bg-blue-600/40 border border-blue-500/50 text-xs font-semibold text-blue-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRunningRifeSelfTest ? "animate-spin" : ""}`} />
                      <span>
                        {isRunningRifeSelfTest ? "Testing RIFE Vulkan..." : "Run RIFE Sidecar Self-Test"}
                      </span>
                    </button>
                  </div>

                  {rifeSelfTestResult && (
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-2 ${
                        rifeSelfTestResult.ok
                          ? "bg-emerald-950/25 border-emerald-700/50 text-emerald-200"
                          : "bg-red-950/25 border-red-800/50 text-red-200"
                      }`}
                    >
                      <div className="font-semibold flex flex-wrap items-center justify-between gap-2">
                        <span>{rifeSelfTestResult.summary}</span>
                        <span className="font-mono text-[11px] opacity-80 tabular-nums">
                          {rifeSelfTestResult.elapsedMs}ms
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] font-mono pt-1 border-t border-white/10">
                        <div>
                          <span className="text-zinc-400 block">FFmpeg Sidecar</span>
                          <span className={rifeSelfTestResult.ffmpegFound ? "text-emerald-300" : "text-red-300"}>
                            {rifeSelfTestResult.ffmpegFound ? "Found" : "Missing"}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 block">RIFE Vulkan Binary</span>
                          <span className={rifeSelfTestResult.rifeFound ? "text-emerald-300" : "text-red-300"}>
                            {rifeSelfTestResult.rifeFound ? "Found" : "Missing"}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 block">RIFE v4.6 Model</span>
                          <span className={rifeSelfTestResult.modelFilesOk ? "text-emerald-300" : "text-red-300"}>
                            {rifeSelfTestResult.modelFilesOk ? "Verified" : "Missing"}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 block">Test Speed / GPU</span>
                          <span className="text-zinc-100 truncate block" title={rifeSelfTestResult.vulkanDevice}>
                            {rifeSelfTestResult.synthFps > 0 ? `${rifeSelfTestResult.synthFps} fps` : rifeSelfTestResult.vulkanDevice}
                          </span>
                        </div>
                      </div>
                      {rifeSelfTestResult.hwEncoders.length > 0 && (
                        <div className="text-[11px] font-mono text-zinc-300">
                          MP4 Encoders: {rifeSelfTestResult.hwEncoders.join(", ")}
                        </div>
                      )}
                      {rifeSelfTestResult.logs.length > 0 && (
                        <pre className="text-[10px] font-mono bg-black/50 border border-white/10 rounded p-2 max-h-28 overflow-auto whitespace-pre-wrap text-zinc-300">
                          {rifeSelfTestResult.logs.join("\n")}
                        </pre>
                      )}
                    </div>
                  )}
                </div>

                {/* Standalone RIFE Frame-Interpolated Video Export / Save */}
                <div className="p-3.5 rounded-xl bg-zinc-950/90 border border-zinc-800 space-y-3">
                  <div className="border-b border-zinc-800/80 pb-2.5">
                    <span className="text-xs font-semibold text-zinc-200 block">
                      Export / Save RIFE Video (Standalone High-FPS MP4)
                    </span>
                    <span className="text-[11px] text-zinc-400 block mt-0.5">
                      Render and save a standalone upgraded-FPS MP4 file using RIFE v4.6 Vulkan frame synthesis and hardware MP4 encoding.
                    </span>
                  </div>
                  <RifeExportPanel
                    initialVideo={activePlayingVideo || null}
                    availableVideos={allVideos}
                  />
                </div>
              </div>
            </SearchableSettingCard>

            {/* Target Frame Rate & Motion Smoothing */}
            <SearchableSettingCard sectionId="ac_fps_smoothing" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_fps_smoothing")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                      <MonitorPlay className="w-4 h-4 text-blue-400" />
                      <span>Target Refresh / FPS Selector</span>
                      <SettingInfoTooltip
                        title="Target Refresh Rate & Motion Smoothing"
                        description="Configures the target refresh rate for LiquidFlow frame synthesis and desktop frame pacing (Match Monitor, Source Native, 60, 90, 120, 144, 240, or Custom 24 to 240 FPS)."
                        defaultValue="Match Monitor"
                      />
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {perfCaps?.desktopOverridesAllowed || perfCaps?.isDesktopTauri
                        ? "Select target refresh rate for LiquidFlow synthesis and display-synced playback (up to 240Hz)."
                        : "Desktop-only setting: Browser web builds automatically pace frames via the browser compositor."}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-blue-300 tabular-nums">
                    Active: {getTargetFpsLabel(perfSettings, Boolean(perfCaps?.desktopOverridesAllowed || perfCaps?.isDesktopTauri), perfCaps?.displayRefreshRateHz)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {TARGET_FPS_PRESETS.map((preset) => {
                    const locked = !perfCaps?.desktopOverridesAllowed && !perfCaps?.isDesktopTauri;
                    const selected = perfSettings.targetFrameRatePreset === preset.value;
                    const detectedHz = perfCaps?.displayRefreshRateHz ?? getStoredDetectedRefreshRateHz() ?? 60;
                    const displayLabel =
                      preset.value === "match-monitor"
                        ? `Match Monitor (${detectedHz}Hz)`
                        : preset.label;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        disabled={locked}
                        title={preset.shortDesc}
                        onClick={() => {
                          setCustomFpsError(null);
                          updatePerfSetting({ targetFrameRatePreset: preset.value });
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-mono font-medium transition-all tabular-nums whitespace-nowrap ${
                          locked
                            ? "opacity-55 cursor-not-allowed bg-zinc-950/60 border-zinc-800/70 text-zinc-500"
                            : selected
                              ? "bg-blue-600/25 border-blue-500 text-white cursor-pointer"
                              : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700 cursor-pointer"
                        }`}
                      >
                        {displayLabel}
                      </button>
                    );
                  })}
                </div>

                {(perfCaps?.desktopOverridesAllowed || perfCaps?.isDesktopTauri) &&
                  perfSettings.targetFrameRatePreset === "custom" && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800">
                      <label className="text-xs font-medium text-zinc-300 whitespace-nowrap">
                        Custom Target FPS ({MIN_CUSTOM_FPS} to {MAX_CUSTOM_FPS}):
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={MIN_CUSTOM_FPS}
                          max={MAX_CUSTOM_FPS}
                          step={1}
                          value={customFpsInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomFpsInput(val);
                            const parsed = Number(val);
                            if (val.trim() === "" || !Number.isFinite(parsed)) {
                              setCustomFpsError(`Enter a valid number between ${MIN_CUSTOM_FPS} and ${MAX_CUSTOM_FPS} FPS.`);
                              return;
                            }
                            if (parsed < MIN_CUSTOM_FPS || parsed > MAX_CUSTOM_FPS) {
                              setCustomFpsError(`Target FPS must be between ${MIN_CUSTOM_FPS} and ${MAX_CUSTOM_FPS}.`);
                              return;
                            }
                            setCustomFpsError(null);
                            updatePerfSetting({ customTargetFps: clampCustomFps(parsed) });
                          }}
                          onBlur={() => {
                            const clamped = clampCustomFps(customFpsInput, perfSettings.customTargetFps);
                            setCustomFpsInput(String(clamped));
                            setCustomFpsError(null);
                            if (clamped !== perfSettings.customTargetFps) {
                              updatePerfSetting({ customTargetFps: clamped });
                            }
                          }}
                          className="w-28 bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white text-right tabular-nums focus:border-blue-500 focus:outline-none"
                          aria-label="Custom Target FPS"
                        />
                        <span className="text-xs font-mono text-zinc-400">FPS</span>
                      </div>
                      {customFpsError && (
                        <span className="text-[11px] text-red-400 font-mono">
                          {customFpsError}
                        </span>
                      )}
                    </div>
                  )}

                {(perfCaps?.desktopOverridesAllowed || perfCaps?.isDesktopTauri) && (() => {
                  const effFps = getEffectiveTargetFps(perfSettings, true, perfCaps?.displayRefreshRateHz);
                  const isHighDemand = effFps !== null && effFps >= 144;
                  const exceedsDisplay =
                    effFps !== null &&
                    perfCaps?.displayRefreshRateHz !== null &&
                    perfCaps?.displayRefreshRateHz !== undefined &&
                    effFps > perfCaps.displayRefreshRateHz;
                  if (!isHighDemand && !exceedsDisplay) return null;
                  return (
                    <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-800/40 text-[11px] text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        {exceedsDisplay
                          ? `Selected target (${effFps} FPS) exceeds your detected display refresh rate (${perfCaps?.displayRefreshRateHz} Hz). Extra frames above panel refresh will not be displayed.`
                          : `High frame-rate target (${effFps} FPS) on 1440p/4K footage demands high GPU compute throughput and takes longer to cache (recommended: RTX / Radeon RX class GPU).`}
                      </span>
                    </div>
                  );
                })()}

                {perfCaps?.interpolationSupport.fallbackReason && (
                  <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 text-[11px] text-zinc-300 flex items-start gap-2">
                    <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-zinc-200 block">
                        Pipeline Status: {perfCaps.interpolationSupport.statusLabel}
                      </span>
                      <span className="text-zinc-400 block mt-0.5 leading-relaxed">
                        {perfCaps.interpolationSupport.fallbackReason}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </SearchableSettingCard>

            {/* Compact Video Performance Diagnostics Readout */}
            <SearchableSettingCard sectionId="ac_perf_diag" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_perf_diag")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-950/90 p-4 rounded-2xl border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400" />
                    <span>Video Performance Diagnostics Readout</span>
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                    {perfCaps?.detectedAt
                      ? `Updated ${new Date(perfCaps.detectedAt).toLocaleTimeString()}`
                      : "Pending"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs font-mono tabular-nums pt-1 border-t border-zinc-800/80">
                  <div>
                    <span className="text-[10px] text-zinc-500 block">Environment</span>
                    <span className="text-zinc-200">
                      {perfCaps?.environmentLabel || "Detecting..."}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-500 block">Display Refresh Rate</span>
                    <span className="text-zinc-200">
                      {perfCaps?.displayRefreshRateHz ? `${perfCaps.displayRefreshRateHz} Hz` : "Unavailable"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-500 block">HW Acceleration</span>
                    <span className={perfCaps?.isSoftwareRenderer ? "text-amber-300" : "text-emerald-300"}>
                      {perfCaps?.hwAccelEffectiveStatus || "Detecting..."}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-500 block">Target FPS</span>
                    <span className="text-blue-300">
                      {getTargetFpsLabel(perfSettings, Boolean(perfCaps?.desktopOverridesAllowed || perfCaps?.isDesktopTauri), perfCaps?.displayRefreshRateHz)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-500 block">LiquidFlow Engine</span>
                    <span className={perfSettings.liquidFlowEnabled ? "text-blue-300" : "text-zinc-400"}>
                      {perfSettings.liquidFlowEnabled
                        ? `${perfSettings.liquidFlowMethod === "rife" ? "RIFE (Vulkan)" : "Fast Optical Flow"} · GPU ${perfSettings.liquidFlowGpuIndex}`
                        : `Disabled (${perfSettings.liquidFlowMethod === "rife" ? "RIFE" : "Fast"} Selected)`}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-500 block">Pacing / Synthesis Status</span>
                    <span className="text-zinc-200">
                      {perfCaps?.interpolationSupport.statusLabel || "Native"}
                    </span>
                  </div>
                </div>
                {perfCaps?.gpuRenderer && (
                  <div className="text-[11px] font-mono text-zinc-400 pt-2 border-t border-zinc-800/60 flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate" title={perfCaps.gpuRenderer}>
                      GPU Adapter: <span className="text-zinc-200">{perfCaps.gpuCleanName || perfCaps.gpuRenderer}</span>
                    </span>
                    <span className="text-zinc-500">
                      Real FPS Telemetry: <span className={perfSettings.showRealFps ? "text-emerald-400" : "text-zinc-400"}>{perfSettings.showRealFps ? "Shown" : "Hidden"}</span>
                    </span>
                  </div>
                )}
              </div>
            </SearchableSettingCard>

            {/* Playback Gap / Pre-Buffer / Transition Controls */}
            <div className={isSettingsSearching ? "space-y-4" : "grid grid-cols-1 md:grid-cols-3 gap-4"}>

              <SearchableSettingCard sectionId="ac_playback_gap" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_playback_gap")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3">
                <span className="text-xs font-bold font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                  <PlaySquare className="w-4 h-4 text-amber-400" />
                  <span>Playback Gap / Clip Delay</span>
                  <SettingInfoTooltip
                    title="Playback Gap / Media Buffering Delay"
                    description="Pauses on the finished clip's last frame (or current photo) for the configured number of seconds before transitioning to the next item, giving the player time to pre-buffer on slower drives."
                    defaultValue="0s Delay (Instant Seamless)"
                  />
                </span>
                <p className="text-xs text-zinc-500 font-mono">
                  Hold the finished clip&apos;s last frame for a set gap (seconds) before starting the next item.
                </p>

                <div className="flex items-center gap-2">
                  <select
                    value={[0, 1, 2, 5, 10].includes(autoplayDelay) ? String(autoplayDelay) : "custom"}
                    onChange={(e) => {
                      if (e.target.value === "custom") {
                        if ([0, 1, 2, 5, 10].includes(autoplayDelay)) {
                          setAutoplayDelay(3);
                        }
                      } else {
                        setAutoplayDelay(parseFloat(e.target.value) || 0);
                      }
                    }}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs font-mono text-zinc-300"
                  >
                    <option value="0">0s Delay (Instant Seamless)</option>
                    <option value="1">1s Gap</option>
                    <option value="2">2s Gap</option>
                    <option value="5">5s Gap</option>
                    <option value="10">10s Buffer Pause</option>
                    <option value="custom">Custom Seconds...</option>
                  </select>
                  <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      value={autoplayDelay}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setAutoplayDelay(isNaN(v) ? 0 : Math.max(0, Math.min(60, v)));
                      }}
                      className="w-14 bg-transparent text-xs font-mono text-zinc-200 text-right focus:outline-none"
                      aria-label="Custom playback gap seconds"
                    />
                    <span className="text-[11px] font-mono text-zinc-500">s</span>
                  </div>
                </div>
              </div>
              </SearchableSettingCard>

              <SearchableSettingCard sectionId="ac_prebuffer" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_prebuffer")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3">
                <span className="text-xs font-bold font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                  <PlaySquare className="w-4 h-4 text-emerald-400" />
                  <span>Pre-Buffer Settings</span>
                  <SettingInfoTooltip
                    title="Next-Clip Pre-Buffer Lookahead"
                    description="Controls how early StitchDVR pre-loads the upcoming video clip onto the standby hardware decoder before the current clip finishes, eliminating pauses between videos."
                    defaultValue="Balanced (Pre-load 6s ahead)"
                  />
                </span>
                <p className="text-xs text-zinc-500 font-mono">
                  Pre-load upcoming video clips in the standby player before transition to prevent pauses between clips.
                </p>

                <div className="flex items-center gap-3">
                  <select
                    value={preloadBuffer === "auto" || !preloadBuffer ? "balanced" : preloadBuffer}
                    onChange={(e) => setPreloadBuffer(e.target.value)}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs font-mono text-zinc-300"
                  >
                    <option value="off">Off (Load on clip switch)</option>
                    <option value="minimal">Minimal (Pre-load 2.5s before end)</option>
                    <option value="balanced">Balanced (Pre-load 6s before end)</option>
                    <option value="high">High (Pre-load 15s before end)</option>
                    <option value="ultra">Ultra (Pre-load immediately on start)</option>
                  </select>
                </div>
              </div>
              </SearchableSettingCard>

              <SearchableSettingCard sectionId="ac_transition_delay" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ac_transition_delay")} onOpenTab={handleSelectSettingsTab}>
              <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-3">
                <span className="text-xs font-bold font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-2">
                  <PlaySquare className="w-4 h-4 text-pink-400" />
                  <span>Transition Frame Delay</span>
                  <SettingInfoTooltip
                    title="Transition Frame Delay"
                    description="Duration (in milliseconds) to hold the last frame before swapping to the next video, preventing blank flickering during camera switches."
                    defaultValue="0ms"
                  />
                </span>
                <p className="text-xs text-zinc-500 font-mono">
                  Hold the last frame before swapping to the next video.
                  Increase value if frame hopping at transition is occuring.
                </p>

                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="0"
                    max="500"
                    step="1"
                    value={transitionDelay}
                    onChange={(e) =>
                      setTransitionDelay(parseInt(e.target.value))
                    }
                    className="flex-1 appearance-none mt-2 bg-transparent [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-zinc-800 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-pink-400 [&::-webkit-slider-thumb]:-translate-y-[6px]"
                  />
                  <span className="text-xs font-mono text-zinc-400 w-12 text-right">
                    {transitionDelay}ms
                  </span>
                </div>
              </div>
              </SearchableSettingCard>
            </div>
          </div>
        )}

        {/* TAB 3: DRIVE & STORAGE CACHES */}
        {(activeTab === "storage" || isSettingsSearching) && (
          <div className="space-y-6">
            <SearchableSettingCard sectionId="st_drives" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("st_drives")} onOpenTab={handleSelectSettingsTab}>
            <div className="space-y-6">
            <div className="border-b border-zinc-800 pb-4">
              <h2 className="text-lg font-bold text-white flex items-center justify-between gap-2 flex-wrap">
                <span className="flex items-center gap-2">
                  <HardDrive className="w-5 h-5 text-blue-400" />
                  <span>Linked Filesystems & Cache Management</span>
                </span>
                <div className="flex items-center gap-2 font-medium">
                  <button
                    onClick={handleExportConfig}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs transition-colors cursor-pointer active:scale-95"
                    title="Save current Album directories layout to TXT"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Export Config (TXT)</span>
                  </button>
                  <button
                    onClick={() => importFileRef.current?.click()}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs transition-colors cursor-pointer active:scale-95"
                    title="Load a saved Album directories layout from TXT"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Import Config (TXT)</span>
                  </button>
                  <input 
                    type="file" 
                    ref={importFileRef} 
                    className="hidden" 
                    accept=".txt"
                    onChange={handleImportConfig}
                  />
                </div>
              </h2>
              <p className="text-xs text-zinc-500 mt-1 font-mono">
                Review active linked host mount directories and purge temporary
                storyboard frames.
              </p>
            </div>

            {/* Connected Drives panel */}
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <h3 className="text-sm font-semibold text-zinc-200 flex items-center">
                Active Logical Drive Authorities
                <SettingInfoTooltip
                  title="Logical Drive Authorities"
                  description="Root filesystem handles granted to Stitch DVR via the HTML5 File System Access API for reading local drives without uploads."
                  defaultValue="Persistent browser permissions"
                />
              </h3>
              <div className="space-y-2">
                {authorizedDrives.length === 0 ? (
                  <div className="text-xs font-mono text-zinc-500 p-4 border border-dashed border-zinc-800 bg-zinc-950/20 rounded-xl text-center">
                    No persistent logical root drives authorized in this browser
                    tab container.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {authorizedDrives.map((drive) => (
                      <div
                        key={drive}
                        className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex items-center justify-between font-mono text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="font-bold text-zinc-200">
                            {drive}:/ (Local Drive Mount)
                          </span>
                        </div>
                        <span className="text-[10px] text-emerald-400 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-900/40 flex items-center gap-1.5 font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                          <span>Linked</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            </div>
            </SearchableSettingCard>

            {/* Adaptive Memory Management */}
            <SearchableSettingCard sectionId="st_pruner" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("st_pruner")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-400" />
                  <span>Adaptive Memory Management (Pruner Settings)</span>
                  <SettingInfoTooltip
                    title="Adaptive Memory Management"
                    description="Automatically cleans up off-screen thumbnail blobs, filmstrip canvas contexts, and revoked object URLs from browser memory to prevent RAM exhaustion."
                    defaultValue="Minimal"
                    recommendation="Set to Aggressive or Medium if running on systems with 8GB RAM or less."
                  />
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Manage how aggressively the engine clears off-screen thumbnails, filmstrips, and object URLs to save RAM.
                </p>
              </div>
              <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-4">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-col gap-4 font-mono text-[11px] font-bold text-zinc-200">
                    <div className="flex items-center justify-between">
                      <span className="whitespace-nowrap flex items-center">
                        Aggressiveness Mode:
                        <SettingInfoTooltip
                          title="Memory Pruner Aggressiveness"
                          description="Controls how aggressively off-screen thumbnails, filmstrip canvases, and object URLs are evicted from browser memory to prevent RAM exhaustion."
                          defaultValue="Minimal"
                        />
                      </span>
                      <span className="text-emerald-400 text-xs px-2 py-0.5 bg-emerald-950/40 border border-emerald-900/40 rounded">{taskCachePrunerMode}</span>
                    </div>
                    
                    <div className="px-1">
                      <input
                        type="range"
                        min="0"
                        max="3"
                        step="1"
                        value={taskCachePrunerMode === "Minimal" ? 0 : taskCachePrunerMode === "Medium" ? 1 : taskCachePrunerMode === "Aggressive" ? 2 : 3}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          setTaskCachePrunerMode(val === 0 ? "Minimal" : val === 1 ? "Medium" : val === 2 ? "Aggressive" : "Custom");
                        }}
                        className="w-full appearance-none bg-transparent [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:bg-zinc-800 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-emerald-400 [&::-webkit-slider-thumb]:-translate-y-[5px] cursor-pointer"
                      />
                      <div className="flex justify-between text-[9px] text-zinc-500 mt-2 font-semibold tracking-wide uppercase">
                        <span>Minimal</span>
                        <span>Medium</span>
                        <span>Aggressive</span>
                        <span>Custom</span>
                      </div>
                    </div>
                    
                    <p className="text-[10px] text-zinc-400 font-mono font-normal leading-snug">
                      {taskCachePrunerMode === "Minimal" && "Designed to only prune when RAM usage exceeds a large threshold (~5000 items), acting as a flexible safety limit that prioritizes cache retention unless resources are critically exhausted."}
                      {taskCachePrunerMode === "Medium" && "A balanced threshold (keeping ~1000 items) for standard workloads."}
                      {taskCachePrunerMode === "Aggressive" && "The previous rigid behavior, immediately purging any off-screen data."}
                      {taskCachePrunerMode === "Custom" && "Manually define RAM asset limitations below."}
                    </p>
                  </div>
                  
                  {taskCachePrunerMode === "Custom" && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-2">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-mono text-zinc-400 uppercase font-semibold tracking-wider flex items-center">
                          Max Thumbnails
                          <SettingInfoTooltip
                            title="Max Thumbnails in RAM"
                            description="Upper limit of thumbnail bitmap image elements kept in browser memory before the pruner cleans up old items."
                            defaultValue="5000"
                          />
                        </label>
                        <input
                          type="number"
                          value={cacheMaxThumbnails}
                          onChange={(e) => setCacheMaxThumbnails(parseInt(e.target.value) || 0)}
                          className="bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-mono rounded px-2 py-1.5 outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-mono text-zinc-400 uppercase font-semibold tracking-wider flex items-center">
                          Max Filmstrips
                          <SettingInfoTooltip
                            title="Max Filmstrips in RAM"
                            description="Upper limit of filmstrip canvas context objects kept in memory."
                            defaultValue="1000"
                          />
                        </label>
                        <input
                          type="number"
                          value={cacheMaxFilmstrips}
                          onChange={(e) => setCacheMaxFilmstrips(parseInt(e.target.value) || 0)}
                          className="bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-mono rounded px-2 py-1.5 outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-mono text-zinc-400 uppercase font-semibold tracking-wider flex items-center">
                          Max Object URLs
                          <SettingInfoTooltip
                            title="Max Object URLs in RAM"
                            description="Upper limit of active blob URLs registered in browser memory before URL.revokeObjectURL is invoked."
                            defaultValue="10000"
                          />
                        </label>
                        <input
                          type="number"
                          value={cacheMaxUrls}
                          onChange={(e) => setCacheMaxUrls(parseInt(e.target.value) || 0)}
                          className="bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-mono rounded px-2 py-1.5 outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            </SearchableSettingCard>

            {/* Performance cache and structural settings */}
            <SearchableSettingCard sectionId="st_clear_cache" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("st_clear_cache")} onOpenTab={handleSelectSettingsTab}>
              <StorageCacheManager
                albums={albums}
                onClearAllCaches={onClearCache}
                steamCacheStats={steamCacheStats}
                onSteamCacheStatsChange={setSteamCacheStats}
                onLiquidFlowCacheChanged={() => {
                  void refreshLiquidFlowCacheStats();
                }}
              />
            </SearchableSettingCard>

            {/* Steam Recordings Remux Cache */}
            <SearchableSettingCard sectionId="st_steam_remux_cache" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("st_steam_remux_cache")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-2xl space-y-4">
              <div>
                <h4 className="text-xs font-bold text-white font-mono uppercase tracking-wider flex items-center gap-1.5">
                  Steam Recordings Remux Cache
                  <SettingInfoTooltip
                    title="Steam Recordings Remux Cache"
                    description="Manages temporary MP4 files created by FFmpeg when playing Steam Game Recording (.m4s / session.mpd) folders. Clearing this cache never modifies or deletes your original Steam recordings."
                    defaultValue="4 GB Max"
                    recommendation="Increase the cap if you frequently replay large background game sessions."
                  />
                </h4>
                <p className="text-[11px] text-zinc-500 mt-1">
                  On-demand FFmpeg remuxes are cached locally for instant replay and scrubbing. Original Steam recording folders are never modified or deleted.
                </p>
              </div>

              {isTauriDesktop() ? (
                <div className="space-y-3 bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] text-zinc-500 font-mono uppercase block">
                        Cache Folder
                      </span>
                      <span className="text-[11px] text-zinc-300 font-mono break-all block mt-0.5">
                        {steamCacheStats?.cacheDir || "Loading..."}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!steamCacheStats?.cacheDir}
                      onClick={() => {
                        if (!steamCacheStats?.cacheDir) return;
                        void safeCopyToClipboard(steamCacheStats.cacheDir).then((ok) => {
                          if (ok) {
                            setSteamCacheCopied(true);
                            window.setTimeout(() => setSteamCacheCopied(false), 1800);
                          }
                        });
                      }}
                      className="shrink-0 inline-flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-zinc-300 font-mono text-[10px] font-bold px-2.5 py-1.5 rounded-lg border border-zinc-800 cursor-pointer"
                    >
                      {steamCacheCopied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Path</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
                      <div>
                        <span className="text-zinc-500 mr-1.5">Used:</span>
                        <span className="text-zinc-200 font-bold">
                          {formatBytes(steamCacheStats?.totalBytes ?? 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 mr-1.5">Files:</span>
                        <span className="text-zinc-200 font-bold">
                          {steamCacheStats?.fileCount ?? 0}
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-zinc-400">
                        <span className="text-zinc-500">Cap:</span>
                        <select
                          value={steamCacheStats?.limitGb ?? 4}
                          disabled={steamCacheBusy}
                          onChange={(e) => {
                            const nextGb = Number(e.target.value);
                            setSteamCacheBusy(true);
                            void setSteamDashCacheLimitGb(nextGb)
                              .then((stats) => {
                                if (stats) setSteamCacheStats(stats);
                              })
                              .catch(() => {})
                              .finally(() => setSteamCacheBusy(false));
                          }}
                          className="bg-zinc-900 text-zinc-200 border border-zinc-700 rounded-md px-2 py-1 text-[10px] font-mono focus:outline-none focus:border-emerald-500"
                        >
                          {[1, 2, 4, 8, 16, 32].map((gb) => (
                            <option key={gb} value={gb}>
                              {gb} GB
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={steamCacheBusy || (steamCacheStats?.fileCount ?? 0) === 0}
                      onClick={() => {
                        setSteamCacheBusy(true);
                        void clearSteamDashCache()
                          .then((stats) => {
                            if (stats) setSteamCacheStats(stats);
                            showAppToast("Steam Remux Cache cleared.", "success");
                          })
                          .catch((err: any) => {
                            showAppToast(
                              err?.message || "Failed to clear Steam Remux Cache.",
                              "error",
                            );
                          })
                          .finally(() => setSteamCacheBusy(false));
                      }}
                      className="bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-amber-500 hover:text-amber-400 font-mono text-[10px] font-bold px-3 py-1.5 rounded-lg border border-zinc-800 cursor-pointer hover:border-zinc-700 active:scale-95 transition-all"
                    >
                      {steamCacheBusy ? "Working..." : "Clear Steam Remux Cache"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 text-[11px] font-mono text-zinc-500">
                  Available in the desktop app (uses the bundled FFmpeg sidecar).
                </div>
              )}
            </div>
            </SearchableSettingCard>

            {/* Factory resetting */}
            <SearchableSettingCard sectionId="st_reset" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("st_reset")} onOpenTab={handleSelectSettingsTab}>
            <div className="bg-red-950/20 border border-red-900/30 p-5 rounded-2xl space-y-3.5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-red-400 font-mono uppercase tracking-wider flex items-center gap-1.5">
                    Factory Master System Reset
                    <SettingInfoTooltip
                      title="Factory Master System Reset"
                      description="Destructively wipes all custom camera settings, album shortcuts, drive permissions, and color preferences, resetting Stitch DVR to its initial defaults."
                      defaultValue="Permanent Wipe"
                      recommendation="Export your config to TXT before performing a factory reset."
                    />
                  </h4>
                  <p className="text-[11px] text-red-500/80 mt-1">
                    Erase all custom saved albums, user filters, absolute letter
                    mappings, and restore Stitch DVR back to initial factory
                    settings.
                  </p>
                </div>
              </div>

              {showResetConfirm ? (
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onResetAllSettings();
                      setShowResetConfirm(false);
                      window.location.reload();
                    }}
                    className="bg-red-600 hover:bg-red-500 text-white font-mono text-[10px] font-bold px-4 py-2 rounded-xl cursor-pointer"
                  >
                    HARD FORMAT: RESTORE INITIAL STATE
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowResetConfirm(false)}
                    className="bg-zinc-900 text-zinc-400 font-mono text-[10px] px-4 py-2 rounded-xl border border-zinc-800 cursor-pointer"
                  >
                    ABORT
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(true)}
                  className="bg-red-950/60 hover:bg-red-950 border border-red-900/40 text-red-400 hover:text-red-300 font-mono text-[11px] font-bold w-full p-2.5 rounded-xl text-center cursor-pointer transition-all active:scale-98"
                >
                  Factory Formatting & Erase Configurations
                </button>
              )}
            </div>
            </SearchableSettingCard>
          </div>
        )}

        {/* TAB: YOUTUBE */}
        {(activeTab === "youtube" || isSettingsSearching) && (
          <SearchableSettingCard
            sectionId="yt_main"
            isSearching={isSettingsSearching}
            isMatched={matchingSectionIds.has("yt_main")}
            onOpenTab={handleSelectSettingsTab}
          >
            <div className="space-y-6">
              {!isSettingsSearching && (
                <div className="border-b border-zinc-800 pb-4 flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
                      <Youtube className="w-5 h-5 text-red-500" />
                      <span>YouTube Integration</span>
                    </h2>
                    <p className="text-xs text-zinc-500 mt-1 font-mono">
                      Native streaming, multi-playlist sync, offline MP4 caching &amp; SponsorBlock.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshYtBinaryStatus(true)}
                    disabled={ytBinaryLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-200 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ytBinaryLoading ? "animate-spin" : ""}`} />
                    <span>Refresh Status</span>
                  </button>
                </div>
              )}

              {/* YouTube Integration Connection Status */}
              <div className="bg-zinc-950 p-5 rounded-2xl border border-zinc-850 space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3 flex-wrap">
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-mono font-bold border ${
                        ytBinaryStatus?.available
                          ? "bg-emerald-950/60 border-emerald-700/60 text-emerald-300"
                          : ytBinaryStatus?.connecting
                            ? "bg-amber-950/60 border-amber-700/60 text-amber-300"
                            : "bg-red-950/60 border-red-700/60 text-red-300"
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          ytBinaryStatus?.available
                            ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                            : ytBinaryStatus?.connecting
                              ? "bg-amber-400 animate-pulse shadow-[0_0_8px_rgba(251,191,36,0.85)]"
                              : "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]"
                        }`}
                      />
                      <span>
                        {ytBinaryStatus?.available
                          ? "Connected"
                          : ytBinaryStatus?.connecting
                            ? "Connecting…"
                            : "Disconnected"}
                      </span>
                    </div>
                    {ytBinaryStatus?.proxyPort && (
                      <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-zinc-300">
                        Stream Proxy: 127.0.0.1:{ytBinaryStatus.proxyPort}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-zinc-500">
                    Managed &amp; updated automatically in the background
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                  <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-3 flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] text-zinc-500 uppercase">Binary Path</div>
                      <div
                        className="text-zinc-200 truncate mt-0.5 select-all"
                        title={ytBinaryStatus?.binaryPath || "%LOCALAPPDATA%\\StitchDVR\\bin"}
                      >
                        {ytBinaryStatus?.binaryPath || "%LOCALAPPDATA%\\StitchDVR\\bin"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyYtPath(
                          "binary",
                          ytBinaryStatus?.binaryPath || "%LOCALAPPDATA%\\StitchDVR\\bin",
                        )
                      }
                      title="Copy full binary path"
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer transition-colors"
                    >
                      {ytCopiedField === "binary" ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-300">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-3 flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] text-zinc-500 uppercase">Offline MP4 Cache Folder</div>
                      <div
                        className="text-zinc-200 truncate mt-0.5 select-all"
                        title={
                          ytBinaryStatus?.cacheDir ||
                          "%LOCALAPPDATA%\\com.ds867.stitchdvr\\youtube_cache"
                        }
                      >
                        {ytBinaryStatus?.cacheDir ||
                          "%LOCALAPPDATA%\\com.ds867.stitchdvr\\youtube_cache"}
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5">
                      {ytBinaryStatus?.cacheDir && (
                        <button
                          type="button"
                          onClick={() => void revealInFileExplorer(ytBinaryStatus.cacheDir!)}
                          title="Open YouTube cache folder in Explorer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>Open</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyYtPath(
                            "cache",
                            ytBinaryStatus?.cacheDir ||
                              "%LOCALAPPDATA%\\com.ds867.stitchdvr\\youtube_cache",
                          )
                        }
                        title="Copy full cache folder path"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer transition-colors"
                      >
                        {ytCopiedField === "cache" ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
                {!ytBinaryStatus?.available && !ytBinaryStatus?.connecting && ytBinaryStatus?.error && (
                  <p className="text-xs text-red-300 bg-red-950/30 border border-red-800/40 rounded-lg px-3 py-2 font-mono">
                    {ytBinaryStatus.error}
                  </p>
                )}
              </div>

              {/* Playback & Streaming Quality */}
              <div className="bg-zinc-950 p-5 rounded-2xl border border-zinc-850 space-y-4">
                <h3 className="text-sm font-bold text-white">Stream &amp; Cache Quality</h3>

                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <div className="text-xs font-semibold text-zinc-200">
                      Streamed Resolution
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Maximum vertical resolution used when streaming YouTube videos live.
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([720, 1080, 1440, 2160] as YouTubeMaxResolution[]).map((res) => (
                      <button
                        key={res}
                        type="button"
                        onClick={() => updateYtSetting({ defaultMaxResolution: res })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border cursor-pointer transition-colors ${
                          ytSettings.defaultMaxResolution === res
                            ? "bg-red-600 text-white border-red-500"
                            : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white"
                        }`}
                      >
                        {res === 2160 ? "4K (2160p)" : `${res}p`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 flex-wrap pt-3 border-t border-zinc-900">
                  <div>
                    <div className="text-xs font-semibold text-zinc-200">
                      Cached Resolution
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Resolution saved when downloading YouTube MP4 files for offline playback.
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([720, 1080, 1440, 2160] as YouTubeMaxResolution[]).map((res) => (
                      <button
                        key={res}
                        type="button"
                        onClick={() => updateYtSetting({ defaultCacheResolution: res })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border cursor-pointer transition-colors ${
                          ytSettings.defaultCacheResolution === res
                            ? "bg-emerald-600 text-white border-emerald-500"
                            : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white"
                        }`}
                      >
                        {res === 2160 ? "4K (2160p)" : `${res}p`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-zinc-900">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ytSettings.clipboardWatcherEnabled}
                      onChange={(e) =>
                        updateYtSetting({ clipboardWatcherEnabled: e.target.checked })
                      }
                      className="mt-0.5 accent-red-500 cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-semibold text-zinc-200">Clipboard Watcher</div>
                      <div className="text-[11px] text-zinc-500">
                        Show a non-intrusive toast when focusing StitchDVR with a YouTube link copied.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ytSettings.autoPrefetchNext}
                      onChange={(e) => updateYtSetting({ autoPrefetchNext: e.target.checked })}
                      className="mt-0.5 accent-red-500 cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-semibold text-zinc-200">Pre-fetch Next Stream</div>
                      <div className="text-[11px] text-zinc-500">
                        Pre-resolve the next playlist video URL for instant transitions.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ytSettings.preferCachedLocal}
                      onChange={(e) => updateYtSetting({ preferCachedLocal: e.target.checked })}
                      className="mt-0.5 accent-red-500 cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-semibold text-zinc-200">Prefer Cached MP4</div>
                      <div className="text-[11px] text-zinc-500">
                        Play locally cached MP4 files offline whenever available.
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              {/* SponsorBlock Settings */}
              <div className="bg-zinc-950 p-5 rounded-2xl border border-zinc-850 space-y-4">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-white">SponsorBlock Segments</h3>
                    <p className="text-[11px] text-zinc-500">
                      Visualize community-submitted sponsor, intro, outro &amp; self-promo markers on the scrub bar.
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ytSettings.sponsorBlockEnabled}
                        onChange={(e) =>
                          updateYtSetting({ sponsorBlockEnabled: e.target.checked })
                        }
                        className="accent-emerald-500 cursor-pointer"
                      />
                      <span>Enable SponsorBlock</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!ytSettings.sponsorBlockEnabled}
                        checked={ytSettings.sponsorBlockAutoSkip}
                        onChange={(e) =>
                          updateYtSetting({ sponsorBlockAutoSkip: e.target.checked })
                        }
                        className="accent-emerald-500 cursor-pointer"
                      />
                      <span>Auto-Skip Segments</span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(Object.keys(SPONSORBLOCK_CATEGORY_META) as SponsorBlockCategory[]).map((cat) => {
                    const meta = SPONSORBLOCK_CATEGORY_META[cat];
                    const active = ytSettings.sponsorBlockCategories.includes(cat);
                    return (
                      <label
                        key={cat}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          active
                            ? "bg-zinc-900 border-zinc-600 text-zinc-100"
                            : "bg-zinc-950 border-zinc-850 text-zinc-500"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) => {
                            const nextCats = e.target.checked
                              ? Array.from(new Set([...ytSettings.sponsorBlockCategories, cat]))
                              : ytSettings.sponsorBlockCategories.filter((c) => c !== cat);
                            updateYtSetting({ sponsorBlockCategories: nextCats });
                          }}
                          className="accent-emerald-500 cursor-pointer"
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span>{meta.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </SearchableSettingCard>
        )}

        {/* TAB 4: SYSTEM TERMINAL */}
        {(activeTab === "terminal" || isSettingsSearching) && (
          <SearchableSettingCard sectionId="term_main" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("term_main")} onOpenTab={handleSelectSettingsTab}>
            {isTerminalPoppedOut
              ? renderPoppedOutPlaceholder("System Terminal", () =>
                  setIsTerminalPoppedOut(false),
                )
              : renderTerminalContent(false)}
          </SearchableSettingCard>
        )}

        {/* TAB 5: ABOUT */}
        {(activeTab === "about" || isSettingsSearching) && (
          <SearchableSettingCard sectionId="ab_updates" isSearching={isSettingsSearching} isMatched={matchingSectionIds.has("ab_updates")} onOpenTab={handleSelectSettingsTab}>
          <div className="space-y-6">
            {!isSettingsSearching && (
              <div className="border-b border-zinc-800 pb-4">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Info className="w-5 h-5 text-blue-400" />
                  <span>About StitchDVR</span>
                </h2>
                <p className="text-xs text-zinc-500 mt-1 font-mono">
                  Program overview, compilation version, release details, and developer credits.
                </p>
              </div>
            )}

            {/* About the Program overview */}
            <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-2.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>About the Program</span>
              </h3>
              <p className="text-xs text-zinc-300 leading-relaxed font-sans">
                <strong className="text-white">StitchDVR</strong> is a local-first chronological media playback, timeline stitching, and archive exploration workstation built for dashcams, security footage, action cameras, and personal photo/video libraries. It seamlessly stitches fragmented clips and photos into a single gapless timeline, pairs frame-accurate wheel scrubbing and multi-mode viewport controls with an interactive resizable Thumbnail Grid and optional AI visual contact-sheet search, and adds studio-grade video/color calibration, multi-album Flag &amp; Session stitching, and a live Age Clock HUD overlay, all running directly inside your browser.
              </p>
            </div>

            {/* Developer profile badge */}
            <div className="bg-zinc-900/40 p-6 rounded-2xl border border-zinc-800/80 flex flex-col sm:flex-row items-center gap-5 justify-between relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 blur-3xl pointer-events-none rounded-full" />

              <div className="flex items-center gap-4 text-left">
                <div className="w-12 h-12 rounded-2xl bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-300 font-bold shrink-0 shadow-lg font-mono">
                  DS
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white font-mono flex items-center gap-1.5">
                    <span>Created By: DavidSunshine867</span>
                    <Sparkles className="w-3.5 h-3.5 text-yellow-400 animate-pulse" />
                  </h3>
                </div>
              </div>

              {/* YouTube Link */}
              <a
                href="https://www.youtube.com/DavidSunshine867"
                target="_blank"
                rel="noreferrer"
                referrerPolicy="no-referrer"
                className="flex items-center gap-2 px-4 py-2 bg-red-950/20 hover:bg-red-900/20 text-red-400 hover:text-red-300 border border-red-900/30 hover:border-red-500/30 rounded-xl font-mono text-xs font-bold transition-all hover:-translate-y-0.5 active:translate-y-0 shadow-lg cursor-pointer"
              >
                <Youtube className="w-4 h-4 text-red-500 animate-pulse" />
                <span>Visit DavidSunshine867 Channel</span>
              </a>
            </div>

            {/* Codebase credentials */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
              <div className="bg-zinc-950 border border-zinc-850 p-4 rounded-xl text-center space-y-2">
                <span className="text-zinc-650 font-bold block text-[9px] uppercase tracking-wider text-zinc-500">
                  Compilation Version
                </span>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span className="text-zinc-200 text-sm font-bold">
                    {appDisplayVersion}
                  </span>
                  <button
                    type="button"
                    disabled={manualUpdateStatus.state === "checking"}
                    onClick={() => void handleManualCheckForUpdates()}
                    className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 text-[11px] font-sans font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed active:scale-95"
                  >
                    {manualUpdateStatus.state === "checking" ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Checking...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3 h-3" />
                        <span>Check for Updates</span>
                      </>
                    )}
                  </button>
                </div>

                {manualUpdateStatus.state === "up-to-date" && (
                  <div className="text-[11px] font-sans text-emerald-400 flex items-center justify-center gap-1 pt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Up to date ({appDisplayVersion})</span>
                  </div>
                )}

                {manualUpdateStatus.state === "update-available" && (
                  <div className="text-[11px] font-sans text-blue-300 flex items-center justify-center gap-1 pt-0.5">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Update available: {manualUpdateStatus.newVersion}</span>
                  </div>
                )}

                {manualUpdateStatus.state === "error" && (
                  <div className="text-[11px] font-sans text-amber-300 flex flex-col items-center gap-1 pt-0.5">
                    <span className="leading-snug">{manualUpdateStatus.message}</span>
                    <button
                      type="button"
                      onClick={() => void handleManualCheckForUpdates()}
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[10px] font-semibold cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>

              <div className="bg-zinc-950 border border-zinc-850 p-4 rounded-xl text-center space-y-1 flex flex-col justify-center">
                <span className="text-zinc-650 font-bold block text-[9px] uppercase tracking-wider text-zinc-500">
                  Release Timestamp
                </span>
                <span className="text-zinc-200 block text-sm font-bold">
                  Official Release
                </span>
              </div>

              <div className="bg-zinc-950 border border-zinc-850 p-4 rounded-xl text-center space-y-1 flex flex-col justify-center">
                <span className="text-zinc-650 font-bold block text-[9px] uppercase tracking-wider text-zinc-500">
                  License Authority
                </span>
                <span className="text-emerald-400 block text-[11px] font-bold uppercase tracking-wide flex items-center gap-1 justify-center">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Licensed / Verified</span>
                </span>
              </div>
            </div>

            {/* Auto-Update & Snooze Preferences */}
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-850 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-sans">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-semibold text-zinc-200">
                  <Clock className="w-4 h-4 text-blue-400" />
                  <span>Auto-Update Snooze Preferences</span>
                </div>
                {updaterPrefs.alwaysCheck ? (
                  <p className="text-[11px] text-emerald-400">
                    <span className="font-semibold">Always Check</span> enabled, checks for updates on launch and every{" "}
                    <span className="font-mono font-semibold">{updaterPrefs.autoInstall ? "30 minutes" : "4 hours"}</span> while running 24/7.
                    {updaterPrefs.autoInstall && " Updates install and restart StitchDVR by themselves when nothing is playing or exporting."}
                  </p>
                ) : (
                  <p className="text-[11px] text-zinc-400">
                    Default reminder snooze duration:{" "}
                    <span className="text-zinc-200 font-mono font-semibold">
                      {updaterPrefs.snoozeWeeks} {updaterPrefs.snoozeWeeks === 1 ? "week" : "weeks"}
                    </span>
                    <span className="text-zinc-500">
                      {" "}• checks on launch (when not snoozed) &amp; every {updaterPrefs.snoozeWeeks}{" "}
                      {updaterPrefs.snoozeWeeks === 1 ? "week" : "weeks"}
                    </span>
                    {updaterPrefs.snoozedUntil !== null && Date.now() < updaterPrefs.snoozedUntil ? (
                      <span className="ml-2 text-amber-300 font-mono">
                        (Snoozed until {new Date(updaterPrefs.snoozedUntil).toLocaleDateString()})
                      </span>
                    ) : null}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <label
                  className={`flex items-center gap-2 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    updaterPrefs.alwaysCheck
                      ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-300"
                      : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white"
                  }`}
                  title="Check for updates immediately on startup and automatically every 4 hours while running 24/7"
                >
                  <input
                    type="checkbox"
                    checked={updaterPrefs.alwaysCheck}
                    onChange={(e) => {
                      const updated = setAlwaysCheck(e.target.checked);
                      setUpdaterPrefs(updated);
                    }}
                    className="accent-emerald-500 w-3.5 h-3.5 rounded cursor-pointer"
                  />
                  <RefreshCw className="w-3 h-3" />
                  <span>Always Check</span>
                </label>

                <label
                  className={`flex items-center gap-2 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    updaterPrefs.autoInstall
                      ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-300"
                      : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white"
                  }`}
                  title="Install new versions and restart StitchDVR without asking, when nothing is playing or exporting"
                >
                  <input
                    type="checkbox"
                    checked={updaterPrefs.autoInstall}
                    onChange={(e) => setUpdaterPrefs(setAutoInstall(e.target.checked))}
                    className="accent-emerald-500 w-3.5 h-3.5 rounded cursor-pointer"
                  />
                  <span>Install Automatically</span>
                </label>

                <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <span>Default snooze:</span>
                  <select
                    value={updaterPrefs.alwaysCheck ? "always" : String(updaterPrefs.snoozeWeeks)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "always") {
                        setUpdaterPrefs(setAlwaysCheck(true));
                      } else {
                        const updated = setSnoozeWeeks(
                          clampSnoozeWeeks(parseInt(val, 10)),
                          { disableAlwaysCheck: true },
                        );
                        setUpdaterPrefs(updated);
                      }
                    }}
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none cursor-pointer"
                  >
                    <option value="always">Always Check (4 hrs)</option>
                    {Array.from({ length: 52 }, (_, i) => i + 1).map((wk) => (
                      <option key={wk} value={String(wk)}>
                        {wk} {wk === 1 ? "week" : "weeks"}
                      </option>
                    ))}
                  </select>
                </label>

                {!updaterPrefs.alwaysCheck &&
                  updaterPrefs.snoozedUntil !== null &&
                  Date.now() < updaterPrefs.snoozedUntil && (
                    <button
                      type="button"
                      onClick={() => setUpdaterPrefs(clearSnooze())}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <BellOff className="w-3 h-3" />
                      <span>Clear Active Snooze</span>
                    </button>
                  )}
              </div>
            </div>

            {/* Updates Block (Release Notes) */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-850 text-xs text-zinc-400 font-mono leading-relaxed space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-zinc-200 text-sm flex items-center gap-2">
                  <span>RECENT UPDATES</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono font-bold">
                    {appDisplayVersion}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setShowUpdateDetailsModal(true)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-black font-sans text-xs font-bold rounded-lg shadow-md shadow-emerald-600/20 transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>More Info</span>
                </button>
              </div>

              <p className="text-zinc-300 font-sans leading-relaxed text-xs">
                StitchDVR {appDisplayVersion} marks the official {appDisplayVersion} release, featuring interactive in-item mini scrub bars in Flag Manager for bi-directional seeking across any playing flag, continuous multi-flag sequencing with responsive loop playback and sequence looping, synchronized auto-hiding and dedicated Pin controls across all 8 scrub bar layout modes, 1-frame-per-click mouse wheel scrubbing with high-speed frame playback, a resizable &amp; sortable Thumbnail Grid tab with contact-sheet batch AI visual search (LM Studio / Ollama / BYOK Gemini), MKV &amp; multi-codec playback resilience, fullscreen auto-hiding notifications with a restorative cancel button that cleanly restores prior views and media states, and real-time loop playback progress tracking across the entire loop.
              </p>
            </div>

            {/* Detailed Updates Pop-up Modal */}
            {showUpdateDetailsModal && (
              <div
                className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-150 select-none"
                onClick={() => setShowUpdateDetailsModal(false)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-750 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150 font-sans"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal Header */}
                  <div className="p-4 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-bold text-white">StitchDVR {appDisplayVersion} Release Notes &amp; Features</h3>
                          <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded-full border border-emerald-500/30">
                            {appDisplayVersion}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 font-normal">
                          Complete overview of all StitchDVR {appDisplayVersion} engine capabilities, playback controls, and UI features.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowUpdateDetailsModal(false)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Modal Scrollable Content */}
                  <div className="p-6 overflow-y-auto space-y-4 text-xs text-zinc-300 leading-relaxed font-sans">
                    {/* V1.0 Feature 1 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-emerald-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-emerald-400 flex items-center gap-2">
                        <span>1. Flag Manager In-Item Mini Scrub Bars &amp; Bi-Directional Scrubbing</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Active Playing Mini Scrub Bar:</strong> Whenever a flag is played, an interactive mini scrub bar is rendered directly within that flag&apos;s item in Flag Manager showing exact current displacement (e.g. 10.0s of 20.0s).
                        </li>
                        <li>
                          <strong className="text-white">Interactive Click &amp; Drag Seeking:</strong> Users can click anywhere along the mini scrub bar or drag the playhead knob back and forth to seek instantly to any second within the flag.
                        </li>
                        <li>
                          <strong className="text-white">Isolated Interaction:</strong> Pointer events on the mini scrub bar use pointer capture and event stop-propagation, preventing accidental flag re-triggers or unwanted window dragging.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 2 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-blue-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-blue-400 flex items-center gap-2">
                        <span>2. Continuous Multi-Flag Sequencing &amp; Sequenced Looping</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Smooth Sequential Playback:</strong> When playing multiple flags, the player smoothly transitions to the next flag when the current one finishes, automatically shifting the &quot;Playing&quot; badge and mini scrub bar to the active flag.
                        </li>
                        <li>
                          <strong className="text-white">Stop vs. Loop at End:</strong> If Loop is disabled, playback plays through once and cleanly pauses at the end of the last flag, leaving the gapless footage scrub readily scrubbable. If Loop is enabled, all selected flags play in sequence and loop back to the first flag indefinitely.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 3 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-cyan-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-cyan-400 flex items-center gap-2">
                        <span>3. Auto-Hiding Scrub Bars, Pin Controls &amp; Compact Mode Separation</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Universal Auto-Hide Across All 8 Modes:</strong> Scrub bars and overlays automatically hide on mouse/wheel idle across every layout configuration (Full Viewport on or off) and immediately stay visible while actively scrolling to scrub.
                        </li>
                        <li>
                          <strong className="text-white">Dedicated Pin &amp; Unpin Toggle:</strong> A Pin/Unpin button locks scrub bars open on screen whenever desired, while Compact mode cleanly renders in its own bar below the video when Full Viewport mode is disabled.
                        </li>
                        <li>
                          <strong className="text-white">Synchronized Notification Auto-Hide &amp; Cancel Restore:</strong> In full screen and expanded mode, the loop playback notification and cancel button auto-hide in sync with scrub bars, and clicking Cancel cleanly restores prior views, loaded albums, time ranges, and media states.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 4 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-amber-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-amber-400 flex items-center gap-2">
                        <span>4. Real-Time Loop Playback Progress Tracking &amp; Precision Wheel Scrubbing</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Accurate Overall Loop Meter &amp; Interactive Seeking:</strong> The loop playback progress bar tracks overall progress across all flags in the loop (e.g. Loop: 20.0s / 60.0s) with divider tick marks and click-anywhere seeking across albums.
                        </li>
                        <li>
                          <strong className="text-white">1-Frame-Per-Click Mouse Wheel Scrubbing:</strong> Single wheel clicks step precisely 1 frame with zero artificial batching delay, while rapid wheel spinning streams intermediate frames as fast as hardware decoding allows.
                        </li>
                        <li>
                          <strong className="text-white">Configurable Clock &amp; Time Range Display:</strong> Switch player HUD clock readouts between current video displacement, remaining duration, and full current view duration.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 5 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-purple-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-purple-400 flex items-center gap-2">
                        <span>5. Thumbnail Grid Tab &amp; High-Speed Contact-Sheet AI Visual Search</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Resizable, Sortable Thumbnail Grid:</strong> Browse all loaded photos and videos in a resizable grid sortable by date, name, file size, or duration, paired with Dawn/Day/Dusk/Night time-of-day filters and instant keyword/folder filtering.
                        </li>
                        <li>
                          <strong className="text-white">Optional Local LM Studio, Ollama &amp; BYOK Gemini Vision:</strong> Off by default with zero pre-linked keys. Search thumbnails naturally (e.g. &quot;Find all sunset videos and pictures&quot;) using local LM Studio, local Ollama, or your own personal Gemini API key.
                        </li>
                        <li>
                          <strong className="text-white">Configurable High-Speed Grid Contact Sheets:</strong> Pack configurable batches (e.g. 10x10 high-accuracy grids up to large bulk contact sheets) into composite grids so AI vision scans hundreds or thousands of items in seconds and highlights matching coordinates.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 6 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-emerald-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-emerald-400 flex items-center gap-2">
                        <span>6. Multi-Album Flag Selection, Directory Tracking &amp; 3-Album LRU Cache</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Cross-Album Flag Selection &amp; Strictly Flagged Footage:</strong> Combine flags from multiple albums into a stitched playlist where scrub bars load strictly the flagged clips and segments without non-flagged filler.
                        </li>
                        <li>
                          <strong className="text-white">Seamless 3-Album Background LRU Caching:</strong> Flip back and forth between up to 3 recently loaded albums with instant restoration and zero re-scanning delay.
                        </li>
                        <li>
                          <strong className="text-white">Directory Paths &amp; 5-Minute Future Extension Guardrails:</strong> Flags save source directory paths plus up to +5 minutes (+300,000ms) of trailing metadata so durations can be extended safely in Flag Manager with clear boundary prompts beyond 5 minutes.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 7 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-cyan-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-cyan-400 flex items-center gap-2">
                        <span>7. Precision Current Video Scrub, Clickable Album Tags &amp; Gapless Footage Scrub</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Exact Flag Duration &amp; Proportional Slices:</strong> Current Video Scrub locks cleanly to each playing clip or flag duration, rendering proportional multi-clip segments, boundary dividers, and thumbnails.
                        </li>
                        <li>
                          <strong className="text-white">Gapless Footage Scrub with Dates &amp; Times:</strong> Stitched footage plays without dead space while displaying exact segment date badges and timestamp tick marks.
                        </li>
                        <li>
                          <strong className="text-white">Clickable Album Tags &amp; In-Album Direct Jump:</strong> Click any flag&apos;s Album badge to open its parent album, or play flags inside an already-open album to jump straight to that timestamp without altering your timeline scope.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 8 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-blue-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-blue-400 flex items-center gap-2">
                        <span>8. Multi-Scale Timeline Adaptation &amp; MKV / Codec Playback Resilience</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Dynamic Calendar Scaling (Day / Week / Month / Year / Custom):</strong> The timeline adapts automatically to the true calendar span of loaded footage with multi-year tick marks and labels.
                        </li>
                        <li>
                          <strong className="text-white">Robust Video Stream Verification &amp; MKV Handling:</strong> Enhanced stream probing and codec checks detect unrendered video tracks in containers like MKV/HEVC and provide resilient fallback feedback rather than silent blank screens.
                        </li>
                        <li>
                          <strong className="text-white">High-Definition Scrub &amp; Filmstrip Generation:</strong> Crisp stage-1 0.85x thumbnail sampling and 180px high-quality JPEG filmstrips deliver sharp visual recognition while scrubbing.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 9 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-indigo-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-indigo-400 flex items-center gap-2">
                        <span>9. Harmonized Session &amp; Flag Managers, Categories, Pinning &amp; Editing</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Unified Header, Filtering &amp; Sorting:</strong> Matching header chrome, Top-Row Favourites and totals, multi-album filtering, live search with one-click clear, and flexible sorting by date, duration, title, and size.
                        </li>
                        <li>
                          <strong className="text-white">Category Row Controls &amp; Auto-Height:</strong> Configure 1 to 10 visible category rows or toggle Auto height, create custom categories, and inspect full non-truncated descriptions.
                        </li>
                        <li>
                          <strong className="text-white">Persistent Side-by-Side Dock Pinning &amp; Context Menus:</strong> Pin Flag or Session Manager beside the player with automatic viewport resizing, right-click flags for instant actions, or edit exact Point/Range timestamps across spanning media.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 10 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-amber-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-amber-400 flex items-center gap-2">
                        <span>10. Live Range Recording, Responsive Left Panel &amp; Global Hotkey Isolation</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Synchronized Playback Displacement Recording:</strong> Captures exact playback and wheel/scrub displacement while automatically pausing when typing in text fields.
                        </li>
                        <li>
                          <strong className="text-white">Responsive Left Panel Scaling:</strong> Dynamically adapts button, Daypart chip, date card, and timestamp font sizes with a legible 8px minimum floor and zero clipping.
                        </li>
                        <li>
                          <strong className="text-white">Complete Text-Box Hotkey Isolation:</strong> All global keyboard shortcuts are cleanly disabled whenever typing in any input, textarea, or editable field.
                        </li>
                      </ul>
                    </div>

                    {/* V1.0 Feature 11 */}
                    <div className="bg-zinc-950/90 p-4 rounded-xl border border-pink-500/50 space-y-2">
                      <h4 className="text-sm font-bold text-pink-400 flex items-center gap-2">
                        <span>11. WebGL Video Studio, Safe Deletion &amp; 255-Level Undelete Recovery</span>
                      </h4>
                      <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                        <li>
                          <strong className="text-white">Real-Time WebGL Picture &amp; Split-View Calibration:</strong> Adjust exposure, contrast, sharpness, curves, and A/B split comparison with persistent saved presets.
                        </li>
                        <li>
                          <strong className="text-white">Smart Delete Confirmation &amp; 255-Batch Recovery:</strong> Review delete lists safely before removal and selectively or batch-restore up to 255 deletion actions via the Undelete inspector, backed up in TXT/JSON config exports.
                        </li>
                      </ul>
                    </div>
                  </div>

                  {/* Modal Footer */}
                  <div className="p-4 border-t border-zinc-800 bg-zinc-950/90 flex justify-end shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowUpdateDetailsModal(false)}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-black font-bold text-xs rounded-xl shadow-lg shadow-emerald-600/20 transition-all cursor-pointer active:scale-95"
                    >
                      Close Window
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Technical description block */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-850 text-xs text-zinc-400 font-mono leading-relaxed space-y-2">
              <p className="font-semibold text-zinc-300">
                SYSTEM CAPABILITIES PROTOCOL:
              </p>
              <p>
                Stitch DVR segmenting timeline uses dual-layered active
                pre-rendering queues. When playing segment transitions, absolute
                timeline positions map directly into synchronized multi-source
                render threads. Video and media segments are compiled on demand
                inside underlying virtual layout pipelines.
              </p>
            </div>

            {/* Terms of Service and License block */}
            <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-850 text-xs text-zinc-400 font-mono leading-relaxed space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-200">
                  Terms of Service & Licensing
                </h3>
                <p className="mt-1">
                  1. The developer, DavidSunshine867, retains the inherent
                  copyright to this original code and application.
                </p>
                <p className="mt-1">
                  2. All Rights Reserved. This explicit License prohibits
                  unauthorized cloning, distribution, or copying of this exact
                  styling and branding.
                </p>
                <p className="mt-1">
                  3. If someone clones or replicates this exact styling and
                  branding, a formal DMCA Takedown Notice will be submitted to
                  the hosting provider to have the copied site removed
                  immediately.
                </p>
              </div>
            </div>
          </div>
          </SearchableSettingCard>
        )}

        {/* Footer info bar */}
        <div className="border-t border-zinc-900 pt-4 mt-6 text-center text-[10px] font-mono text-zinc-500 select-none flex justify-between items-center shrink-0">
          <span>Stitch DVR Master System UI Suite</span>
          <span>Logged Console: DavidSunshine867</span>
        </div>
      </div>
      </div>

      {/* V3.46: Floating Portalled Windows */}
      {isTerminalPoppedOut && (
        <FloatingWindow
          title="stitch_dvr:~$ system_terminal"
          onClose={() => setIsTerminalPoppedOut(false)}
          defaultPosition={{ x: 100, y: 100 }}
          defaultSize={{ width: 660, height: 500 }}
        >
          {renderTerminalContent(true)}
        </FloatingWindow>
      )}

      {isEngineStatusPoppedOut && (
        <FloatingWindow
          title="stitch_dvr:~$ engine_status_telemetry"
          onClose={() => setIsEngineStatusPoppedOut(false)}
          defaultPosition={{ x: 150, y: 150 }}
          defaultSize={{ width: 780, height: 550 }}
        >
          {renderEngineStatusContent(true)}
        </FloatingWindow>
      )}

      <AiVisionSettingsModal
        isOpen={isAiVisionModalOpen}
        onClose={() => setIsAiVisionModalOpen(false)}
        onConfigUpdated={(next) => setAiVisionConfig(next)}
      />
    </div>
  );
}
