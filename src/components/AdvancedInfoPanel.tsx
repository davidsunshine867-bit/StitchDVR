import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Crosshair,
  Edit2,
  ExternalLink,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Minimize2,
  Monitor,
  Pin,
  PinOff,
  Play,
  SlidersHorizontal,
  Waves,
  History,
  X,
} from "lucide-react";
import { Album, VideoFile } from "../types";
import {
  CalculatedGpsMatch,
  CalculatedGpsSettings,
  GpsCoordinates,
  ReverseGeocodeResult,
  formatGpsForGoogleMaps,
  formatTimeDeltaShort,
  getCalculatedGpsSettings,
  getGoogleMapsSearchUrl,
  requestOpenLocationOnMap,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  MEDIA_DETAILS_UPDATED_EVENT,
  getCachedMediaDetails,
  getEffectiveGpsCoords,
  requestMediaFileDetails,
} from "../mediaDetailsCache";
import { getCameraTypeBadgeClass, getEffectiveCameraInfo } from "../cameraTypeUtils";
import { getAnyCachedGpsCoordsForVideo, RERUN_GPS_INFERENCE_EVENT } from "../gpsIndexStore";
import {
  MANUAL_GPS_OVERRIDES_UPDATED_EVENT,
  getManualGpsOverride,
} from "../gpsManualStore";
import {
  GPS_HISTORIAN_UPDATED_EVENT,
  getGpsHistoryActionLabel,
  getGpsHistoryForVideo,
} from "../gpsHistorianStore";
import {
  getKeepOriginalBackupSetting,
  writeDateMetadataBatch,
  writeGpsMetadataBatch,
} from "../exiftoolService";
import { isTauriDesktop } from "../platformFs";
import { showAppToast } from "../toastUtils";
import {
  formatInfoDuration,
  formatInfoSize,
  getEndOfDay,
  getEndOfMonth,
  getEndOfWeek,
  getEndOfYear,
  getStartOfDay,
  getStartOfMonth,
  getStartOfWeek,
  getStartOfYear,
  isPhoto,
  safeCopyToClipboard,
} from "../utils";

export function formatMediaResolution(
  width?: number | null,
  height?: number | null,
): { dims: string; tier: string | null; short: string } | null {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const w = Math.round(width);
  const h = Math.round(height);
  if (w <= 0 || h <= 0) return null;
  const longEdge = Math.max(w, h);
  const shortEdge = Math.min(w, h);
  let tier: string | null = null;
  if (longEdge >= 7600 || shortEdge >= 4300) tier = "8K UHD";
  else if (longEdge >= 3800 || shortEdge >= 2100) tier = "4K UHD";
  else if (longEdge >= 2500 || shortEdge >= 1400) tier = "1440p QHD";
  else if (longEdge >= 1900 || shortEdge >= 1060) tier = "1080p FHD";
  else if (longEdge >= 1260 || shortEdge >= 700) tier = "720p HD";
  else if (shortEdge >= 460) tier = "480p SD";
  const orientation = h > w ? "Portrait" : null;
  const badge = [tier, orientation].filter(Boolean).join(" · ") || null;
  const dims = `${w.toLocaleString()} × ${h.toLocaleString()}`;
  return {
    dims,
    tier: badge,
    short: tier ? `${w}×${h} (${tier.split(" ")[0]})` : `${w}×${h}`,
  };
}

function getDirectoryPath(video: VideoFile): string {
  const fullPath = video.absolutePath || video.file?.webkitRelativePath || "";
  if (!fullPath) return "/";
  const lastSlashIdx = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
  if (lastSlashIdx !== -1) return fullPath.substring(0, lastSlashIdx) || "/";
  return "/";
}

function formatCreatedDate(ts: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return "Unknown";
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = d.getHours();
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  const min = String(d.getMinutes()).padStart(2, "0");
  const sec = String(d.getSeconds()).padStart(2, "0");
  return `${y}-${m}-${day}, ${h12}:${min}:${sec} ${ampm}`;
}

function toLocalDateTimeInputValue(ts: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return "";
  const d = new Date(ts);
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` +
    `T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  );
}

function parseLocalDateTimeInputValue(val: string): number | null {
  const m = val
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) {
    const fallback = new Date(val).getTime();
    return Number.isFinite(fallback) && fallback > 0 ? fallback : null;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  const ms = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

const InlineEditableValue: React.FC<{
  value: string;
  displayValue?: string;
  type?: "text" | "number" | "datetime-local";
  onSave?: (val: string) => void;
  className?: string;
}> = ({ value, displayValue, type = "text", onSave, className = "" }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  if (!onSave) {
    return <span className={className}>{displayValue ?? value}</span>;
  }

  if (editing) {
    return (
      <input
        type={type}
        value={draft}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (draft !== value) onSave(draft);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            setEditing(false);
            if (draft !== value) onSave(draft);
          } else if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full px-1.5 py-0.5 rounded bg-zinc-900 border border-blue-500/60 text-white text-[12px] outline-none"
      />
    );
  }

  return (
    <span
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      title="Double-click to edit"
      className={`cursor-text hover:underline decoration-dotted underline-offset-2 ${className}`}
    >
      {displayValue ?? value}
    </span>
  );
};

export const ADVANCED_INFO_MIN_WIDTH = 420;
export const ADVANCED_INFO_MIN_HEIGHT = 200;
const ADVANCED_INFO_DEFAULT_WIDTH = 900;

export type AdvancedInfoResizeAxis = "x" | "y" | "both";

/** `h: null` means the panel is as tall as its content. */
export interface AdvancedInfoSize {
  w: number;
  h: number | null;
  v: 2;
}

export function parseAdvancedInfoSize(saved: string | null): AdvancedInfoSize {
  try {
    const parsed = saved ? JSON.parse(saved) : null;
    if (parsed && Number.isFinite(parsed.w)) {
      if (parsed.v === 2) {
        return {
          w: Math.max(ADVANCED_INFO_MIN_WIDTH, parsed.w),
          h: Number.isFinite(parsed.h) ? Math.max(ADVANCED_INFO_MIN_HEIGHT, parsed.h) : null,
          v: 2,
        };
      }
      // Saved before the middle column got wider: grow the panel so the other two keep their width.
      return {
        w: Math.max(ADVANCED_INFO_DEFAULT_WIDTH, Math.round(parsed.w * 1.15)),
        h: null,
        v: 2,
      };
    }
  } catch {
    // unreadable, use the default
  }
  return { w: ADVANCED_INFO_DEFAULT_WIDTH, h: null, v: 2 };
}

/** Files whose camera was looked for since the start of the program. */
const cameraReadFor = new Set<string>();

export interface AdvancedInfoPanelProps {
  video: VideoFile | null;
  mode: "hud" | "modal";
  onClose: () => void;

  // Optional live player state & metadata overrides
  currentTimestamp?: number;
  activeFps?: number;
  codecLabelOverride?: string;
  bitrateLabelOverride?: string;
  fallbackDimensions?: { width: number; height: number } | null;
  calculatedGpsOverride?: CalculatedGpsMatch | null;
  realGpsOverride?: GpsCoordinates | null;
  locationLabelOverride?: string | null;
  calcGpsSettings?: CalculatedGpsSettings;
  calcGpsCalculating?: boolean;
  calcGpsFailed?: boolean;
  onForceCalculateGps?: () => void;
  thumbUrl?: string | null;
  matchingAlbums?: Album[];

  // Shared actions
  onUpdateVideo?: (video: VideoFile) => void;
  onGoToFolder?: (video: VideoFile) => void;
  onOpenOnMap?: (videoId: string, coords?: GpsCoordinates | null) => void;
  onChangeTimeRange?: (start: number, end: number) => void;
  onPlayMedia?: (video: VideoFile) => void;
  onOpenInAlbum?: (album: Album, video: VideoFile) => void;

  // HUD-specific controls (Player)
  onSwitchToBasic?: () => void;
  isPinned?: boolean;
  onTogglePinned?: () => void;
  shouldAutoHideControls?: boolean;
  width?: number;
  height?: number | null;
  onHeaderMouseDown?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onResizeStart?: (
    axis: AdvancedInfoResizeAxis,
    e: React.MouseEvent<HTMLDivElement>,
    panel: HTMLDivElement,
  ) => void;
  onResizeReset?: () => void;
}

export const AdvancedInfoPanel: React.FC<AdvancedInfoPanelProps> = ({
  video,
  mode,
  onClose,
  currentTimestamp,
  activeFps,
  codecLabelOverride,
  bitrateLabelOverride,
  fallbackDimensions,
  calculatedGpsOverride,
  realGpsOverride,
  locationLabelOverride,
  calcGpsSettings,
  calcGpsCalculating = false,
  calcGpsFailed = false,
  onForceCalculateGps,
  thumbUrl,
  matchingAlbums = [],
  onUpdateVideo,
  onGoToFolder,
  onOpenOnMap,
  onChangeTimeRange,
  onPlayMedia,
  onOpenInAlbum,
  onSwitchToBasic,
  isPinned = false,
  onTogglePinned,
  shouldAutoHideControls = false,
  width = ADVANCED_INFO_DEFAULT_WIDTH,
  height = null,
  onHeaderMouseDown,
  onResizeStart,
  onResizeReset,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [detailsTick, setDetailsTick] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [writingExif, setWritingExif] = useState(false);
  const [writingDateExif, setWritingDateExif] = useState(false);
  const [editingTimeField, setEditingTimeField] = useState<"created" | "playback" | null>(null);
  const [timeDraft, setTimeDraft] = useState("");
  const isDesktop = isTauriDesktop();

  const isPhotoItem = useMemo(
    () => (video ? isPhoto((video.file as unknown as File) || video.name) : false),
    [video],
  );

  const [isReadingCamera, setIsReadingCamera] = useState(false);

  // Request media details (resolution, codec, bitrate, fps, camera) when panel opens
  useEffect(() => {
    if (!video) return;
    const cached = getCachedMediaDetails(video);
    // Details saved by an earlier version can be without the camera, so those are read once more.
    const key = `${video.name}|${video.size || 0}`;
    const isCameraMissing = !cached?.cameraModel && !video.cameraModel && !cameraReadFor.has(key);
    if (isCameraMissing) cameraReadFor.add(key);
    setIsReadingCamera(isCameraMissing);
    let isOld = false;
    if (!cached || (!cached.width && !cached.height) || isCameraMissing) {
      void requestMediaFileDetails(video, true, isCameraMissing)
        .finally(() => !isOld && setIsReadingCamera(false))
        .then(() => setDetailsTick((n) => n + 1))
        .catch(() => undefined);
    }
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.videoId === video.id) {
        setDetailsTick((n) => n + 1);
      }
    };
    const onOverrideOrRerun = () => {
      setDetailsTick((n) => n + 1);
    };
    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onUpdated);
    window.addEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, onOverrideOrRerun);
    window.addEventListener(RERUN_GPS_INFERENCE_EVENT, onOverrideOrRerun);
    window.addEventListener(GPS_HISTORIAN_UPDATED_EVENT, onOverrideOrRerun);
    setEditingTimeField(null);
    return () => {
      isOld = true;
      window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onUpdated);
      window.removeEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, onOverrideOrRerun);
      window.removeEventListener(RERUN_GPS_INFERENCE_EVENT, onOverrideOrRerun);
      window.removeEventListener(GPS_HISTORIAN_UPDATED_EVENT, onOverrideOrRerun);
    };
  }, [video?.id]);

  // ESC to close in modal mode
  useEffect(() => {
    if (mode !== "modal") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mode, onClose]);

  const details = useMemo(
    () => (video ? getCachedMediaDetails(video) : null),
    [video, detailsTick],
  );

  const effectiveCalcSettings = useMemo(
    () => calcGpsSettings ?? getCalculatedGpsSettings(),
    [calcGpsSettings],
  );

  const manualOverride = useMemo(
    () => (video ? getManualGpsOverride(video) : null),
    [video, detailsTick],
  );

  const realGpsInfo = useMemo(() => {
    if (!video) {
      return { coords: null as GpsCoordinates | null, geo: null as ReverseGeocodeResult | null, coordStr: null as string | null, mapsUrl: null as string | null, label: "" };
    }
    const coords =
      (manualOverride ? { lat: manualOverride.lat, lng: manualOverride.lng } : null) ||
      realGpsOverride ||
      getEffectiveGpsCoords(video, details) ||
      getAnyCachedGpsCoordsForVideo(video)?.coords ||
      null;
    if (!coords) {
      return { coords: null, geo: null, coordStr: null, mapsUrl: null, label: "" };
    }
    const geo = reverseGeocodeCoords(coords);
    const coordStr = formatGpsForGoogleMaps(coords);
    const label =
      manualOverride?.locationName?.trim() ||
      (!manualOverride ? locationLabelOverride?.trim() : "") ||
      (geo.isOcean ? geo.label : video.locationName?.trim() || geo.label) ||
      coordStr ||
      "";
    return {
      coords,
      geo,
      coordStr,
      mapsUrl: getGoogleMapsSearchUrl(coords),
      label,
    };
  }, [video, manualOverride, realGpsOverride, details, locationLabelOverride]);

  const handleOpenGpsPicker = (coords: GpsCoordinates | null) => {
    if (!video) return;
    requestOpenLocationOnMap(video.id, coords, { pickGps: true, video });
    if (mode === "modal") onClose();
  };

  const handleWriteGpsTags = async (coords: GpsCoordinates) => {
    if (!video || writingExif) return;
    setWritingExif(true);
    try {
      const res = await writeGpsMetadataBatch(
        [
          {
            video,
            lat: coords.lat,
            lng: coords.lng,
            alt: manualOverride?.alt ?? video.altitude ?? null,
          },
        ],
        getKeepOriginalBackupSetting(),
      );
      const first = res.results[0];
      showAppToast({
        variant:
          res.verifiedCount > 0 ? "success" : res.skipped > 0 ? "info" : "error",
        title: "ExifTool GPS Write-Back",
        message: first?.message || res.message,
      });
      setDetailsTick((n) => n + 1);
    } catch (err: any) {
      showAppToast({
        variant: "error",
        title: "ExifTool Write Error",
        message: err?.message || String(err),
      });
    } finally {
      setWritingExif(false);
    }
  };

  const openTimeEditor = (field: "created" | "playback") => {
    if (!video) return;
    const seedTs =
      field === "playback" && typeof currentTimestamp === "number" && currentTimestamp > 0
        ? currentTimestamp
        : video.startTime || video.lastModified || Date.now();
    setTimeDraft(toLocalDateTimeInputValue(seedTs));
    setEditingTimeField(field);
  };

  const computeNewStartTimeFromDraft = (): number | null => {
    if (!video) return null;
    const parsedMs = parseLocalDateTimeInputValue(timeDraft);
    if (!parsedMs) return null;
    if (
      editingTimeField === "playback" &&
      typeof currentTimestamp === "number" &&
      currentTimestamp > 0 &&
      video.startTime > 0
    ) {
      const offsetMs = currentTimestamp - video.startTime;
      const shiftedStart = parsedMs - offsetMs;
      return shiftedStart > 0 ? shiftedStart : parsedMs;
    }
    return parsedMs;
  };

  const handleWriteDateTags = async (timestampMs: number) => {
    if (!video || writingDateExif || !timestampMs || timestampMs <= 0) return;
    setWritingDateExif(true);
    try {
      const res = await writeDateMetadataBatch(
        [{ video, timestampMs }],
        getKeepOriginalBackupSetting(),
      );
      const first = res.results[0];
      showAppToast({
        variant:
          res.verifiedCount > 0 ? "success" : res.skipped > 0 ? "info" : "error",
        title: "ExifTool Date Write-Back",
        message: first?.message || res.message,
      });
      setDetailsTick((n) => n + 1);
    } catch (err: any) {
      showAppToast({
        variant: "error",
        title: "ExifTool Date Write Error",
        message: err?.message || String(err),
      });
    } finally {
      setWritingDateExif(false);
    }
  };

  const handleSaveTimeEdit = async (writeToFile: boolean) => {
    if (!video) return;
    const nextStartTime = computeNewStartTimeFromDraft();
    if (!nextStartTime) {
      showAppToast({
        variant: "error",
        title: "Invalid Date / Time",
        message: "Please enter a valid date and time.",
      });
      return;
    }
    if (onUpdateVideo) {
      onUpdateVideo({ ...video, startTime: nextStartTime });
    }
    if (writeToFile) {
      await handleWriteDateTags(nextStartTime);
    } else {
      showAppToast({
        variant: "success",
        title: editingTimeField === "playback" ? "Playback Time Updated" : "Created Time Updated",
        message: `Clip start set to ${formatCreatedDate(nextStartTime)}.`,
      });
    }
    setEditingTimeField(null);
  };

  const resolutionInfo = useMemo(() => {
    const w = details?.width ?? fallbackDimensions?.width ?? null;
    const h = details?.height ?? fallbackDimensions?.height ?? null;
    return formatMediaResolution(w, h);
  }, [details?.width, details?.height, fallbackDimensions?.width, fallbackDimensions?.height]);

  const codecText = useMemo(() => {
    if (codecLabelOverride) return codecLabelOverride;
    if (!video) return "Unknown";
    if (details?.codec) return details.codec;
    if (isPhotoItem) {
      const ext = video.name.split(".").pop()?.toUpperCase();
      return ext ? `Image (${ext})` : "Image";
    }
    const ext = video.name.split(".").pop()?.toLowerCase();
    if (ext === "mov") return "QuickTime (MOV)";
    if (ext === "mkv") return "Matroska (MKV)";
    if (ext === "avi") return "MPEG-4 (AVI)";
    if (ext === "webm") return "WebM (VP8/VP9)";
    return "H.264 / AVC (MP4)";
  }, [codecLabelOverride, video, details?.codec, isPhotoItem]);

  const bitrateText = useMemo(() => {
    if (bitrateLabelOverride) return bitrateLabelOverride;
    if (!video || isPhotoItem) return "N/A";
    if (details?.bitrateKbps && details.bitrateKbps > 0) {
      return details.bitrateKbps >= 1000
        ? `${(details.bitrateKbps / 1000).toFixed(2)} Mbps`
        : `${Math.round(details.bitrateKbps)} Kbps`;
    }
    const sz = video.size || (video.file as any)?.size || details?.sizeBytes || 0;
    const dur = video.duration || details?.durationSec || 0;
    if (!dur || !sz) return "Unknown";
    const kbps = Math.round((sz * 8) / dur / 1000);
    return kbps >= 1000 ? `${(kbps / 1000).toFixed(2)} Mbps` : `${kbps} Kbps`;
  }, [bitrateLabelOverride, video, isPhotoItem, details]);

  const fpsText = useMemo(() => {
    if (isPhotoItem) return "Still";
    const fps = video?.fps && video.fps > 0 ? video.fps : details?.fps && details.fps > 0 ? details.fps : activeFps;
    if (!fps || !Number.isFinite(fps) || fps <= 0) return "—";
    return `${Math.round(fps * 100) / 100} fps`;
  }, [isPhotoItem, video?.fps, details?.fps, activeFps]);

  const durationSec = video?.duration || details?.durationSec || 0;
  const sizeBytes = video?.size || (video?.file as any)?.size || details?.sizeBytes || 0;
  const dirPath = video ? getDirectoryPath(video) : "/";
  const cameraInfo = useMemo(() => {
    if (!video) return null;
    return getEffectiveCameraInfo(video, details);
  }, [video, details]);

  const copyWithFeedback = (key: string, text: string) => {
    void safeCopyToClipboard(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1600);
  };

  const ghostHidden = mode === "hud" && shouldAutoHideControls && isPinned;

  const panelCard = (
    <div
      ref={panelRef}
      data-font-group={mode === "hud" ? "hud_video_info" : undefined}
      className={`rounded-xl border flex flex-col shadow-2xl relative select-text font-sans group transition-colors ${
        ghostHidden
          ? "bg-transparent border-transparent pointer-events-none text-zinc-100"
          : "bg-[#090c11]/95 border-zinc-700/80 text-zinc-200 backdrop-blur-md"
      } ${mode === "modal" ? "w-full max-w-[1080px] overflow-hidden" : "font-group-hover-highlight"}`}
      style={
        mode === "hud"
          ? {
              width,
              height: height || "auto",
              minHeight: 0,
              maxWidth: "calc(100vw - 32px)",
            }
          : { maxHeight: "86vh" }
      }
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2.5 shrink-0 rounded-t-xl ${
          ghostHidden
            ? "hidden"
            : "border-b border-zinc-800/90 bg-zinc-900/65"
        } ${mode === "hud" && onHeaderMouseDown ? "cursor-move" : ""}`}
        onMouseDown={mode === "hud" ? onHeaderMouseDown : undefined}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {mode === "modal" && thumbUrl && (
            <img
              src={thumbUrl}
              alt={video?.name || "Preview"}
              referrerPolicy="no-referrer"
              className="w-12 h-8 rounded-md object-cover border border-zinc-700/80 shrink-0 bg-zinc-900"
            />
          )}
          <SlidersHorizontal className="w-4 h-4 text-blue-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-white flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>Advanced Information</span>
              {video && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                    isPhotoItem
                      ? "bg-emerald-950/60 border-emerald-700/50 text-emerald-300"
                      : "bg-sky-950/60 border-sky-700/50 text-sky-300"
                  }`}
                >
                  {isPhotoItem ? <ImageIcon className="w-2.5 h-2.5" /> : <Film className="w-2.5 h-2.5" />}
                  {isPhotoItem ? "PHOTO" : "VIDEO"}
                </span>
              )}
              {resolutionInfo && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-zinc-800 border border-zinc-700 text-zinc-100">
                  <Monitor className="w-2.5 h-2.5 text-cyan-400" />
                  {resolutionInfo.short}
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 shrink-0 cursor-auto"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {mode === "hud" && onSwitchToBasic && (
            <button
              type="button"
              onClick={onSwitchToBasic}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition-colors cursor-pointer"
              title="Switch to Basic Information View"
            >
              <Minimize2 className="w-3 h-3" />
              <span>Basic Info</span>
            </button>
          )}
          {mode === "hud" && onTogglePinned && (
            <button
              type="button"
              onClick={onTogglePinned}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isPinned
                  ? "text-blue-400 bg-blue-500/20 border border-blue-500/30"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
              title="Pin overlay during idle fullscreen"
            >
              {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white p-1.5 rounded-md hover:bg-white/10 transition-colors cursor-pointer"
            title="Close Advanced Information Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Horizontal 3-Column Content Body */}
      {video ? (
        <div className="@container p-3.5 flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto [color-scheme:dark]">
          <div className="grid flex-[1_0_auto] grid-cols-1 @min-[640px]:grid-cols-[minmax(0,1.28fr)_minmax(0,1.5fr)_minmax(0,1.08fr)] gap-3">
            {/* Column 1: Identity & Timing */}
            <section className="rounded-lg bg-zinc-900/55 border border-zinc-800/80 p-3 flex flex-col gap-2 min-w-0">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80 pb-1">
                Identity &amp; Timing
              </h3>
              <div className="min-w-0">
                <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                  File Name
                </span>
                <div className="text-[12.5px] font-semibold text-white break-words leading-snug select-all">
                  <InlineEditableValue
                    value={video.name}
                    onSave={
                      onUpdateVideo
                        ? (val) => onUpdateVideo({ ...video, name: val })
                        : undefined
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 pt-0.5">
                <div>
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    Duration
                  </span>
                  <span className="text-[12px] font-mono text-zinc-100">
                    <InlineEditableValue
                      value={durationSec.toString()}
                      displayValue={isPhotoItem ? "Still" : formatInfoDuration(durationSec)}
                      type="number"
                      onSave={
                        onUpdateVideo && !isPhotoItem
                          ? (val) => {
                              const num = parseFloat(val);
                              if (!isNaN(num)) onUpdateVideo({ ...video, duration: num });
                            }
                          : undefined
                      }
                    />
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    File Size
                  </span>
                  <span className="text-[12px] font-mono text-zinc-100">
                    <InlineEditableValue
                      value={sizeBytes.toString()}
                      displayValue={formatInfoSize(sizeBytes)}
                      type="number"
                      onSave={
                        onUpdateVideo
                          ? (val) => {
                              const num = parseInt(val, 10);
                              if (!isNaN(num)) onUpdateVideo({ ...video, size: num });
                            }
                          : undefined
                      }
                    />
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold">
                    Created At
                  </span>
                  <div className="flex items-center gap-1">
                    {onUpdateVideo && editingTimeField !== "created" && (
                      <button
                        type="button"
                        onClick={() => openTimeEditor("created")}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[9.5px] font-mono cursor-pointer transition-colors"
                        title="Edit created date & time"
                      >
                        <Edit2 className="w-2.5 h-2.5" />
                        <span>Edit</span>
                      </button>
                    )}
                    {isDesktop && video.startTime > 0 && editingTimeField !== "created" && (
                      <button
                        type="button"
                        disabled={writingDateExif}
                        onClick={() => void handleWriteDateTags(video.startTime)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-950/75 hover:bg-indigo-900/80 border border-indigo-700/60 text-indigo-200 text-[9.5px] font-mono cursor-pointer transition-colors disabled:opacity-50"
                        title="Write created date & time directly into file metadata via ExifTool"
                      >
                        {writingDateExif ? (
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        ) : (
                          <HardDrive className="w-2.5 h-2.5" />
                        )}
                        <span>{writingDateExif ? "Writing..." : "Write Date"}</span>
                      </button>
                    )}
                  </div>
                </div>

                {editingTimeField !== "created" ? (
                  <span
                    onDoubleClick={
                      onUpdateVideo
                        ? (e) => {
                            e.stopPropagation();
                            openTimeEditor("created");
                          }
                        : undefined
                    }
                    title={onUpdateVideo ? "Double-click to edit created date & time" : undefined}
                    className={`text-[11.5px] font-mono text-zinc-100 break-words block ${
                      onUpdateVideo ? "cursor-text hover:underline decoration-dotted underline-offset-2" : ""
                    }`}
                  >
                    {formatCreatedDate(video.startTime || video.lastModified)}
                  </span>
                ) : (
                  <div className="rounded-md bg-zinc-950/90 border border-blue-500/60 p-2 space-y-2 mt-1">
                    <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono uppercase tracking-wider text-blue-300">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Edit Created Time (Local)
                      </span>
                    </div>
                    <input
                      type="datetime-local"
                      step={1}
                      value={timeDraft}
                      autoFocus
                      onChange={(e) => setTimeDraft(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") void handleSaveTimeEdit(false);
                        else if (e.key === "Escape") setEditingTimeField(null);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      className="w-full min-w-[235px] px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 focus:border-blue-500 text-white text-[12px] font-mono outline-none [color-scheme:dark]"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={writingDateExif}
                        onClick={() => void handleSaveTimeEdit(false)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        <span>Save</span>
                      </button>
                      {isDesktop && (
                        <button
                          type="button"
                          disabled={writingDateExif}
                          onClick={() => void handleSaveTimeEdit(true)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                          title="Save locally and write timestamp into file metadata via ExifTool"
                        >
                          {writingDateExif ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <HardDrive className="w-3 h-3" />
                          )}
                          <span>{writingDateExif ? "Writing..." : "Write to File"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingTimeField(null)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px] font-medium cursor-pointer transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {typeof currentTimestamp === "number" && currentTimestamp > 0 && (
                <div className="pt-1.5 border-t border-zinc-800/70 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold">
                      Playback Clock
                    </span>
                    {onUpdateVideo && editingTimeField !== "playback" && (
                      <button
                        type="button"
                        onClick={() => openTimeEditor("playback")}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-blue-300 text-[9.5px] font-mono cursor-pointer transition-colors"
                        title="Edit playback clock at current frame (adjusts clip start time automatically)"
                      >
                        <Edit2 className="w-2.5 h-2.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>

                  {editingTimeField !== "playback" ? (
                    <span
                      onDoubleClick={
                        onUpdateVideo
                          ? (e) => {
                              e.stopPropagation();
                              openTimeEditor("playback");
                            }
                          : undefined
                      }
                      title={
                        onUpdateVideo
                          ? "Double-click to edit playback time at this frame"
                          : undefined
                      }
                      className={`text-[11.5px] font-mono font-semibold text-blue-400 block ${
                        onUpdateVideo
                          ? "cursor-text hover:underline decoration-dotted underline-offset-2"
                          : ""
                      }`}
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
                    </span>
                  ) : (
                    <div className="rounded-md bg-zinc-950/90 border border-blue-500/60 p-2 space-y-2 mt-1">
                      <div className="text-[9.5px] font-mono uppercase tracking-wider text-blue-300 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>Edit Playback Time (Local)</span>
                      </div>
                      <input
                        type="datetime-local"
                        step={1}
                        value={timeDraft}
                        autoFocus
                        onChange={(e) => setTimeDraft(e.target.value)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter") void handleSaveTimeEdit(false);
                          else if (e.key === "Escape") setEditingTimeField(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="w-full min-w-[235px] px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 focus:border-blue-500 text-white text-[12px] font-mono outline-none [color-scheme:dark]"
                      />
                      {(() => {
                        const previewStart = computeNewStartTimeFromDraft();
                        return previewStart ? (
                          <div className="text-[10px] font-mono text-zinc-400 leading-snug">
                            New clip start:{" "}
                            <span className="text-zinc-200">{formatCreatedDate(previewStart)}</span>
                          </div>
                        ) : null;
                      })()}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={writingDateExif}
                          onClick={() => void handleSaveTimeEdit(false)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                        {isDesktop && (
                          <button
                            type="button"
                            disabled={writingDateExif}
                            onClick={() => void handleSaveTimeEdit(true)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10.5px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                            title="Update playback time locally and write new clip start timestamp into file metadata via ExifTool"
                          >
                            {writingDateExif ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <HardDrive className="w-3 h-3" />
                            )}
                            <span>{writingDateExif ? "Writing..." : "Write to File"}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingTimeField(null)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px] font-medium cursor-pointer transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Column 2: Technical Specs */}
            <section className="rounded-lg bg-zinc-900/55 border border-zinc-800/80 p-3 flex flex-col gap-2 min-w-0">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80 pb-1">
                Technical Specs
              </h3>

              <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
                <div className="col-span-2">
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    Resolution
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="text-[13px] font-mono font-semibold text-cyan-300">
                      {resolutionInfo ? resolutionInfo.dims : "Probing..."}
                    </span>
                    {resolutionInfo?.tier && (
                      <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-700/50 text-[9.5px] font-mono text-cyan-200">
                        {resolutionInfo.tier}
                      </span>
                    )}
                  </div>
                </div>

                <div className="col-span-2">
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    Codec / Format
                  </span>
                  <span className="text-[11.5px] font-mono text-zinc-100 break-words">
                    {codecText}
                  </span>
                </div>

                <div>
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    Bitrate
                  </span>
                  <span className="text-[11.5px] font-mono text-zinc-100">{bitrateText}</span>
                </div>

                <div>
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    Framerate
                  </span>
                  <span className="text-[11.5px] font-mono text-zinc-100">{fpsText}</span>
                </div>
              </div>

              {cameraInfo && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold">
                      Camera Type
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-semibold ${getCameraTypeBadgeClass(
                        cameraInfo.type,
                      )}`}
                    >
                      {cameraInfo.type}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                      Camera
                    </span>
                    <span className={`text-[11px] font-mono break-words ${cameraInfo.model ? "text-zinc-200" : "text-zinc-500"}`}>
                      {cameraInfo.model || (isReadingCamera ? "Reading..." : "Not saved in this file")}
                    </span>
                  </div>
                </div>
              )}

              <div className="mt-auto pt-1 border-t border-zinc-800/70">
                <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                  Directory Path
                </span>
                <div className="text-[10.5px] font-mono text-zinc-400 break-all bg-zinc-950/70 px-2 py-1 rounded border border-zinc-800/70 select-all max-h-[calc(8lh+10px)] overflow-y-auto mt-0.5">
                  {dirPath}
                </div>
              </div>
            </section>

            {/* Column 3: Location & GPS */}
            <section className="rounded-lg bg-zinc-900/55 border border-zinc-800/80 p-3 flex flex-col gap-2 min-w-0">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80 pb-1">
                Location &amp; GPS
              </h3>

              {realGpsInfo.coords ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {manualOverride ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-950/75 border border-sky-600/60 text-sky-200 text-[9.5px] font-mono font-semibold">
                        MANUAL PIN · 1.0
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-300 text-[9.5px] font-mono font-semibold">
                        EMBEDDED EXIF
                      </span>
                    )}
                    {manualOverride?.exifVerifiedAt && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/50 text-emerald-200 text-[9.5px] font-mono">
                        <Check className="w-2.5 h-2.5" />
                        File Tagged
                      </span>
                    )}
                  </div>
                  <div
                    className={`flex items-start gap-1.5 text-[12px] font-medium ${
                      realGpsInfo.geo?.isOcean ? "text-cyan-300" : "text-emerald-300"
                    }`}
                  >
                    {realGpsInfo.geo?.isOcean ? (
                      <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    <span className="break-words leading-snug">{realGpsInfo.label}</span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    {realGpsInfo.coordStr}
                    {(manualOverride?.alt ?? video.altitude) !== null &&
                      (manualOverride?.alt ?? video.altitude) !== undefined && (
                        <span className="text-zinc-500">
                          {" "}
                          · Alt {Math.round((manualOverride?.alt ?? video.altitude ?? 0) * 10) / 10}m
                        </span>
                      )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => copyWithFeedback("gps", realGpsInfo.coordStr || "")}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[10.5px] font-mono cursor-pointer transition-colors"
                    >
                      {copiedKey === "gps" ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy GPS</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenOnMap) onOpenOnMap(video.id, realGpsInfo.coords);
                        else requestOpenLocationOnMap(video.id, realGpsInfo.coords, { video });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-700/60 text-emerald-200 text-[10.5px] font-mono cursor-pointer transition-colors"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>Open Map</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenGpsPicker(realGpsInfo.coords)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-950/70 hover:bg-sky-900/80 border border-sky-700/60 text-sky-200 text-[10.5px] font-mono cursor-pointer transition-colors"
                      title="Open Map View in Pick / Move GPS Pin mode"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Move Pin</span>
                    </button>
                    {isDesktop && (
                      <button
                        type="button"
                        disabled={writingExif}
                        onClick={() => void handleWriteGpsTags(realGpsInfo.coords!)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-950/70 hover:bg-indigo-900/80 border border-indigo-700/60 text-indigo-200 text-[10.5px] font-mono cursor-pointer transition-colors disabled:opacity-50"
                        title="Write GPS tags directly into file metadata via ExifTool"
                      >
                        {writingExif ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <HardDrive className="w-3 h-3" />
                        )}
                        <span>{writingExif ? "Writing..." : "Write Tags"}</span>
                      </button>
                    )}
                    {realGpsInfo.mapsUrl && (
                      <a
                        href={realGpsInfo.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10.5px] font-mono transition-colors"
                        title="Open in Google Maps"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ) : calculatedGpsOverride ? (
                <div
                  className={`space-y-1.5 rounded-md p-2 border ${
                    video.gpsSource === "ai_calculated"
                      ? "bg-cyan-950/30 border-cyan-700/40"
                      : "bg-amber-950/30 border-amber-700/40"
                  }`}
                >
                  <span
                    className={`text-[9.5px] font-semibold uppercase tracking-wide flex items-center gap-1.5 ${
                      video.gpsSource === "ai_calculated" ? "text-cyan-300" : "text-amber-400"
                    }`}
                  >
                    <span>{video.gpsSource === "ai_calculated" ? "AI Calculated GPS" : "Calculated GPS"}</span>
                    {video.gpsSource === "ai_calculated" && typeof video.gpsConfidence === "number" && (
                      <span className="font-mono text-[9px] text-cyan-200/80 tabular-nums">
                        ({Math.round(video.gpsConfidence * 100)}%)
                      </span>
                    )}
                  </span>
                  <div
                    className={`flex items-start gap-1.5 text-[11.5px] ${
                      video.gpsSource === "ai_calculated" ? "text-cyan-100" : "text-amber-200"
                    }`}
                  >
                    {calculatedGpsOverride.geo.isOcean ? (
                      <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                    ) : (
                      <MapPin
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          video.gpsSource === "ai_calculated" ? "text-cyan-400" : "text-amber-400"
                        }`}
                      />
                    )}
                    <span className="break-words leading-snug">
                      {video.gpsPlaceName || calculatedGpsOverride.locationLabel}
                    </span>
                  </div>
                  <div
                    className={`text-[10.5px] font-mono tabular-nums ${
                      video.gpsSource === "ai_calculated" ? "text-cyan-300/85" : "text-amber-300/85"
                    }`}
                  >
                    {formatGpsForGoogleMaps(calculatedGpsOverride.coords)}
                  </div>
                  {video.gpsSource === "ai_calculated" && video.gpsReasoning ? (
                    <div className="text-[10px] font-mono text-cyan-200/80 break-words">
                      {video.gpsReasoning}
                    </div>
                  ) : (
                    <div className="text-[10px] font-mono text-amber-300/75 break-words">
                      From {calculatedGpsOverride.sourceVideoName} · {calculatedGpsOverride.folderSteps} step
                      {calculatedGpsOverride.folderSteps === 1 ? "" : "s"} ·{" "}
                      {formatTimeDeltaShort(calculatedGpsOverride.timeDiffMs)} apart
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        copyWithFeedback(
                          "calc-gps",
                          formatGpsForGoogleMaps(calculatedGpsOverride.coords) || "",
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[10.5px] font-mono cursor-pointer transition-colors"
                    >
                      {copiedKey === "calc-gps" ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy GPS</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenOnMap) onOpenOnMap(video.id, calculatedGpsOverride.coords);
                        else requestOpenLocationOnMap(video.id, calculatedGpsOverride.coords, { video });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-900/60 hover:bg-amber-800/70 border border-amber-600/60 text-amber-100 text-[10.5px] font-mono cursor-pointer transition-colors"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>Open Map</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenGpsPicker(calculatedGpsOverride.coords)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-950/70 hover:bg-sky-900/80 border border-sky-700/60 text-sky-200 text-[10.5px] font-mono cursor-pointer transition-colors"
                      title="Pin / override GPS location on Map"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Pick / Move Pin</span>
                    </button>
                    {isDesktop && (
                      <button
                        type="button"
                        disabled={writingExif}
                        onClick={() => void handleWriteGpsTags(calculatedGpsOverride.coords)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-950/70 hover:bg-indigo-900/80 border border-indigo-700/60 text-indigo-200 text-[10.5px] font-mono cursor-pointer transition-colors disabled:opacity-50"
                        title="Write Calculated GPS tags into file metadata via ExifTool"
                      >
                        {writingExif ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <HardDrive className="w-3 h-3" />
                        )}
                        <span>{writingExif ? "Writing..." : "Write Tags"}</span>
                      </button>
                    )}
                    {(() => {
                      const u = getGoogleMapsSearchUrl(calculatedGpsOverride.coords);
                      return u ? (
                        <a
                          href={u}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10.5px] font-mono transition-colors"
                          title="Open in Google Maps"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null;
                    })()}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[11.5px] text-zinc-400">
                    {!effectiveCalcSettings.enabled
                      ? "No embedded GPS metadata (N/A)."
                      : calcGpsFailed
                        ? "Calculated GPS lookup failed."
                        : "No embedded GPS yet."}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {effectiveCalcSettings.enabled && onForceCalculateGps && (
                      <button
                        type="button"
                        onClick={onForceCalculateGps}
                        disabled={calcGpsCalculating}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono font-semibold cursor-pointer transition-colors disabled:opacity-60 ${
                          calcGpsFailed
                            ? "bg-rose-950/60 hover:bg-rose-900/70 border-rose-700/70 text-rose-200"
                            : "bg-amber-950/60 hover:bg-amber-900/75 border-amber-600/60 text-amber-200"
                        }`}
                      >
                        {calcGpsCalculating ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Calculating...</span>
                          </>
                        ) : (
                          <>
                            <MapPin className="w-3 h-3" />
                            <span>{calcGpsFailed ? "Retry Calculate" : "Calculate GPS"}</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenGpsPicker(null)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-950/70 hover:bg-sky-900/80 border border-sky-700/60 text-sky-200 text-[11px] font-mono font-semibold cursor-pointer transition-colors"
                      title="Pick GPS location on StitchDVR's Map view"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Pick Pin on Map</span>
                    </button>
                  </div>
                </div>
              )}

              {(() => {
                const fileHistory = getGpsHistoryForVideo(video).slice(0, 6);
                if (fileHistory.length === 0) return null;
                return (
                  <div className="pt-1.5 border-t border-zinc-800/70 space-y-1">
                    <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold flex items-center gap-1">
                      <History className="w-3 h-3 text-cyan-400" />
                      <span>GPS History ({fileHistory.length})</span>
                    </span>
                    <div className="space-y-1">
                      {fileHistory.map((h) => (
                        <div key={h.id} className="text-[10px] font-mono text-zinc-400 flex items-center justify-between gap-2">
                          <span className="text-zinc-200 truncate">{getGpsHistoryActionLabel(h.action)}</span>
                          <span className="text-zinc-500 shrink-0 tabular-nums">
                            {new Date(h.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {matchingAlbums.length > 0 && (
                <div className="mt-auto pt-1.5 border-t border-zinc-800/70">
                  <span className="text-[9.5px] uppercase tracking-wide text-zinc-500 font-semibold block">
                    Album{matchingAlbums.length === 1 ? "" : "s"}
                  </span>
                  <div className="text-[11px] text-zinc-200 truncate" title={matchingAlbums.map((a) => a.name).join(", ")}>
                    {matchingAlbums.map((a) => a.name).join(", ")}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Horizontal Bottom Action Strip */}
          <div className="flex flex-wrap shrink-0 items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
            <div className="flex flex-wrap items-center gap-1.5">
              {onPlayMedia && (
                <button
                  type="button"
                  onClick={() => onPlayMedia(video)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Play</span>
                </button>
              )}

              {onOpenInAlbum && matchingAlbums.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (matchingAlbums.length === 1) {
                        onOpenInAlbum(matchingAlbums[0], video);
                      } else {
                        setAlbumMenuOpen((v) => !v);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-emerald-700/85 hover:bg-emerald-600 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>
                      {matchingAlbums.length === 1
                        ? "Open in Album"
                        : `Open in Album (${matchingAlbums.length})`}
                    </span>
                  </button>
                  {albumMenuOpen && matchingAlbums.length > 1 && (
                    <div className="absolute bottom-full left-0 mb-1.5 w-52 rounded-lg bg-zinc-950 border border-zinc-700 shadow-2xl py-1 z-50">
                      {matchingAlbums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => {
                            setAlbumMenuOpen(false);
                            onOpenInAlbum(alb, video);
                          }}
                          className="w-full text-left px-3 py-1.5 text-[11.5px] text-zinc-200 hover:bg-zinc-800 hover:text-white truncate cursor-pointer"
                        >
                          {alb.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => copyWithFeedback("dir", dirPath)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-mono cursor-pointer transition-colors"
                title="Copy parent directory path"
              >
                {copiedKey === "dir" ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === "dir" ? "Copied!" : "Copy Path"}</span>
              </button>

              <button
                type="button"
                onClick={() => copyWithFeedback("file", video.name)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-mono cursor-pointer transition-colors"
                title="Copy active media filename"
              >
                {copiedKey === "file" ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === "file" ? "Copied!" : "Copy Name"}</span>
              </button>

              {onGoToFolder && (
                <button
                  type="button"
                  onClick={() => onGoToFolder(video)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 text-[11px] font-mono cursor-pointer transition-colors"
                  title="Go to parent directory list"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Go Folder</span>
                </button>
              )}
            </div>

            {onChangeTimeRange && video.startTime > 0 && (
              <div className="flex items-center gap-1">
                <span className="text-[9.5px] uppercase tracking-wider text-zinc-500 font-semibold mr-1">
                  Pivot Zoom
                </span>
                {(["Year", "Month", "Week", "Day"] as const).map((label) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      if (label === "Year") {
                        onChangeTimeRange(getStartOfYear(video.startTime), getEndOfYear(video.startTime));
                      } else if (label === "Month") {
                        onChangeTimeRange(getStartOfMonth(video.startTime), getEndOfMonth(video.startTime));
                      } else if (label === "Week") {
                        onChangeTimeRange(getStartOfWeek(video.startTime), getEndOfWeek(video.startTime));
                      } else {
                        onChangeTimeRange(getStartOfDay(video.startTime), getEndOfDay(video.startTime));
                      }
                    }}
                    className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700/80 hover:bg-zinc-800 hover:text-white text-zinc-300 text-[10.5px] font-medium cursor-pointer transition-colors"
                    title={`Pivot timeline view to ${label}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="text-zinc-500 py-8 text-center text-xs">
          No active media file selected.
        </div>
      )}

      {/* Resize handles in HUD mode: right edge, bottom edge, corner */}
      {mode === "hud" &&
        !ghostHidden &&
        onResizeStart &&
        (
          [
            ["x", "top-3 bottom-4 -right-1 w-2 cursor-ew-resize", "Drag to change the width"],
            ["y", "left-3 right-4 -bottom-1 h-2 cursor-ns-resize", "Drag to change the height"],
            ["both", "-bottom-1 -right-1 w-5 h-5 cursor-nwse-resize", "Drag to resize"],
          ] as const
        ).map(([axis, placement, hint]) => (
          <div
            key={axis}
            data-info-resize={axis}
            className={`absolute z-10 rounded-full hover:bg-blue-500/40 transition-colors ${placement}`}
            title={`${hint}. Double-click for automatic size.`}
            onMouseDown={(e) => {
              if (e.button === 0 && panelRef.current) onResizeStart(axis, e, panelRef.current);
            }}
            onDoubleClick={onResizeReset}
          >
            {axis === "both" && (
              <div className="absolute bottom-1.5 right-1.5 w-2 h-2 border-r-2 border-b-2 border-zinc-500 rounded-sm" />
            )}
          </div>
        ))}
    </div>
  );

  if (mode === "modal") {
    return (
      <div
        className="fixed inset-0 z-[260] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        onClick={onClose}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {panelCard}
      </div>
    );
  }

  return panelCard;
};
