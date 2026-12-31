export type SubtitleFormat = "srt" | "vtt" | "ass" | "ssa" | "lrc";

export type SubtitleSourceKind = "sidecar" | "embedded" | "imported" | "whisper";

export type SubtitleDisplayMode = "overlay" | "chatlog" | "detached";

export type SubtitleHoldMode = "off" | "1.5x" | "2.0x" | "3.0x" | "until-next";

export type SubtitleOverlayScrollDirection = "scroll-down" | "scroll-up";

export type SubtitleAlign = "left" | "center" | "right";

export type SubtitleTextTransform = "none" | "uppercase" | "lowercase";

export interface SubtitleCuePosition {
  /** WebVTT line percentage (0..100, top=0, bottom=100) */
  linePct?: number;
  /** WebVTT horizontal position percentage (0..100) */
  positionPct?: number;
  align?: SubtitleAlign;
  /** Normalized ASS/SSA \pos X percentage (0..100) */
  posXPct?: number;
  /** Normalized ASS/SSA \pos Y percentage (0..100) */
  posYPct?: number;
  /** Normalized ASS/SSA \move target X percentage (0..100) */
  moveToXPct?: number;
  /** Normalized ASS/SSA \move target Y percentage (0..100) */
  moveToYPct?: number;
  /** ASS/SSA numpad alignment (1..9) */
  assAn?: number;
}

export interface SubtitleCue {
  id: string;
  rawIndex: number;
  startSec: number;
  endSec: number;
  text: string;
  lines: string[];
  speaker?: string;
  position?: SubtitleCuePosition;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  language: string;
  format: SubtitleFormat;
  source: SubtitleSourceKind;
  mediaStem?: string;
  filePath?: string;
  cues: SubtitleCue[];
  isDefault?: boolean;
  /** Optional raw track index for embedded streams */
  streamIndex?: number;
}

export interface SubtitleStyleConfig {
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  fauxStrokePx: number;
  italic: boolean;
  textTransform: SubtitleTextTransform;
  textColor: string;
  textOpacity: number;
  /** Opacity of the older lines in Overlay mode (0..1) */
  overlayHistoryOpacity: number;
  shadowEnabled: boolean;
  shadowLayers: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  shadowColor: string;
  glowEnabled: boolean;
  glowRadius: number;
  glowColor: string;
  glowIntensity: number;
  strokeEnabled: boolean;
  strokeWidth: number;
  strokeColor: string;
  bgEnabled: boolean;
  bgColor: string;
  bgOpacity: number;
  bgPaddingX: number;
  bgPaddingY: number;
  bgBorderRadius: number;
  lineHeight: number;
  maxWidthPct: number;
  edgeFadeMs: number;
  chatMaxLines: number;
  chatHistoryLines: number;
  chatFutureLines: number;
  chatBgEnabled: boolean;
  chatBgColor: string;
  chatBgOpacity: number;
  chatBorderRadius: number;
  chatPaddingX: number;
  chatPaddingY: number;
  chatLineGapPx: number;
  chatBlurEnabled: boolean;
  chatFadeOlderHistory: boolean;
  chatHistoryColor: string;
  chatHistorySizeScale: number;
  chatHistoryOpacity: number;
  chatHistoryFontWeight: number;
  chatHistoryItalic: boolean;
  chatCurrentColor: string;
  chatCurrentSizeScale: number;
  chatCurrentOpacity: number;
  chatCurrentFontWeight: number;
  chatCurrentItalic: boolean;
  chatFutureColor: string;
  chatFutureSizeScale: number;
  chatFutureOpacity: number;
  chatFutureFontWeight: number;
  chatFutureItalic: boolean;
  chatShowTimestamps: boolean;
  chatShowSpeakers: boolean;
  chatAutoScroll: boolean;
}

export interface SubtitleStylePreset {
  id: string;
  name: string;
  builtIn?: boolean;
  style: SubtitleStyleConfig;
}

export interface SubtitlePositionOverride {
  /** Percentage of stage width for box horizontal anchor (0..100) */
  xPct: number;
  /** Percentage of stage height for box top edge (when anchorMode === "edge") or legacy anchor (0..100) */
  yPct: number;
  /** Bottom edge of the box (0..100), used when lines move upwards so the newest line keeps its place */
  bottomPct?: number;
  /** Wheel-adjusted font scale multiplier (0.5..3.0) */
  scale: number;
  /** Optional user-resized box width percentage of stage width (16..98) */
  widthPct?: number;
  /** "edge" stores exact top edge yPct (0..100) so dragging to the top never jumps across 35%/65% */
  anchorMode?: "edge";
}

export interface AudioTrackInfo {
  id: string;
  source: "native" | "embedded";
  /** Container stream index (0-based across all streams, used for ffmpeg -map 0:<idx>) */
  streamIndex?: number;
  /** Ordinal among audio streams (0, 1, 2... matches HTMLMediaElement.audioTracks order) */
  audioOrdinal: number;
  codec: string;
  language: string;
  title: string;
  channels: number;
  channelLayout: string;
  sampleRateHz?: number;
  bitRateKbps?: number;
  isDefault?: boolean;
  isForced?: boolean;
  isCommentary?: boolean;
  /** Set for native HTMLMediaElement.audioTracks */
  nativeTrackIndex?: number;
  isActiveNative?: boolean;
}

export interface EmbeddedSubtitleMeta {
  streamIndex: number;
  subtitleOrdinal: number;
  codec: string;
  language: string;
  title: string;
  isDefault: boolean;
  isForced: boolean;
  isSdh: boolean;
  isBitmap: boolean;
}

export interface SubtitleWorkstationSettings {
  enabled: boolean;
  displayMode: SubtitleDisplayMode;
  holdMode: SubtitleHoldMode;
  preferredLanguage: string;
  autoDiscoverLocal: boolean;
  showSnapGuides: boolean;
  /** Shift subtitle cue timing in milliseconds (positive delays cues, negative advances) */
  subtitleDelayMs: number;
  /** Shift extracted companion audio timing in milliseconds */
  audioDelayMs: number;
  /** Adjust caption Display Time (-3x = shorter 0.40x, 0 = normal 1.0x, +2x = 2.0x longer, +3x = 2.5x longer) */
  subtitleDurationScaleBias: number;
  /** Overlay stacking direction: "scroll-down" puts newest at top & pushes older down; "scroll-up" puts newest at bottom */
  overlayScrollDirection: SubtitleOverlayScrollDirection;
  /** How many older Overlay history lines to keep on screen when newer text arrives (0..5; default 1) */
  overlayKeepCount: number;
  /** Chat Log direction: "scroll-up" puts new lines at the bottom, "scroll-down" puts new lines on top */
  chatScrollDirection: SubtitleOverlayScrollDirection;
  /** Internal defaults revision so upgraded installs receive new recommended caption defaults once */
  defaultsRevision?: number;
  activeStyle: SubtitleStyleConfig;
  activePresetId: string | null;
  customPresets: SubtitleStylePreset[];
  positionOverrides: Record<string, SubtitlePositionOverride>;
}

export type ChatLogCueRole = "history" | "current" | "future";

export interface ChatLogLineEntry {
  cue: SubtitleCue;
  role: ChatLogCueRole;
  /** 0 = closest line to current (most recent history / next upcoming future) */
  distance: number;
}

export interface DetachedCaptionsSyncPayload {
  type: "captions-sync";
  updatedAt: number;
  mediaName: string;
  mediaId: string | null;
  trackId?: string | null;
  trackLabel: string | null;
  trackLanguage: string | null;
  isPlaying: boolean;
  mediaTimeSec: number;
  holdMode: SubtitleHoldMode;
  activeCues: SubtitleCue[];
  /** Lightweight window of nearby cues around playhead (avoids cloning thousands of cues per tick) */
  recentCues: SubtitleCue[];
  allCuesCount: number;
  style: SubtitleStyleConfig;
  showTimestamps: boolean;
  showSpeakers: boolean;
}

export interface DetachedCaptionsFullTrackPayload {
  type: "captions-full-track";
  trackId: string | null;
  mediaName: string;
  trackLabel: string | null;
  trackLanguage: string | null;
  cues: SubtitleCue[];
}

export interface DetachedCaptionsRequestSyncPayload {
  type: "captions-request-sync";
}
