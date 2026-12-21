import type React from "react";
import { safeLocalStorage } from "../utils";
import { isTauriEnvironment } from "../tauriWindowUtils";
import { invokeTauriCommand } from "../performanceSettings";
import {
  getMediaStem,
  guessLanguageFromFilename,
  parseSubtitleFile,
} from "./parsers";
import type {
  AudioTrackInfo,
  DetachedCaptionsSyncPayload,
  EmbeddedSubtitleMeta,
  SubtitleCue,
  SubtitleDisplayMode,
  SubtitleHoldMode,
  SubtitlePositionOverride,
  SubtitleStyleConfig,
  SubtitleStylePreset,
  SubtitleTrack,
  SubtitleWorkstationSettings,
} from "./types";

const STORAGE_KEY = "stitch_dvr_subtitles_workstation_v1";
export const CAPTIONS_SYNC_CHANNEL = "stitchdvr-captions-sync";

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleConfig = {
  fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
  fontSizePx: 26,
  fontWeight: 600,
  fauxStrokePx: 0,
  italic: false,
  textTransform: "none",
  textColor: "#FFFFFF",
  textOpacity: 1,
  shadowEnabled: true,
  shadowLayers: 2,
  shadowOffsetX: 0,
  shadowOffsetY: 2,
  shadowBlur: 6,
  shadowColor: "#000000",
  glowEnabled: false,
  glowRadius: 12,
  glowColor: "#38BDF8",
  glowIntensity: 0.65,
  strokeEnabled: false,
  strokeWidth: 1.5,
  strokeColor: "#000000",
  bgEnabled: true,
  bgColor: "#09090B",
  bgOpacity: 0.68,
  bgPaddingX: 16,
  bgPaddingY: 7,
  bgBorderRadius: 10,
  lineHeight: 1.32,
  maxWidthPct: 82,
  edgeFadeMs: 140,
  chatMaxLines: 6,
  chatShowTimestamps: true,
  chatShowSpeakers: true,
  chatAutoScroll: true,
};

export const BUILT_IN_STYLE_PRESETS: SubtitleStylePreset[] = [
  {
    id: "cinema-clean",
    name: "Cinema Clean",
    builtIn: true,
    style: { ...DEFAULT_SUBTITLE_STYLE },
  },
  {
    id: "broadcast-box",
    name: "Broadcast Box",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      fontFamily: '"JetBrains Mono", "Consolas", ui-monospace, monospace',
      fontSizePx: 22,
      fontWeight: 600,
      bgColor: "#000000",
      bgOpacity: 0.88,
      bgBorderRadius: 2,
      bgPaddingX: 14,
      bgPaddingY: 6,
      shadowEnabled: false,
      glowEnabled: false,
    },
  },
  {
    id: "outline-only",
    name: "Transparent Outline",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      bgEnabled: false,
      fontSizePx: 30,
      fontWeight: 700,
      strokeEnabled: true,
      strokeWidth: 2.2,
      strokeColor: "#000000",
      fauxStrokePx: 0.8,
      shadowEnabled: true,
      shadowLayers: 2,
      shadowOffsetY: 2,
      shadowBlur: 5,
    },
  },
  {
    id: "neon-glow",
    name: "Neon Cyan Glow",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      bgColor: "#020617",
      bgOpacity: 0.48,
      bgBorderRadius: 16,
      textColor: "#E0F2FE",
      glowEnabled: true,
      glowRadius: 16,
      glowColor: "#0EA5E9",
      glowIntensity: 0.85,
      shadowEnabled: true,
      shadowLayers: 1,
      shadowBlur: 4,
    },
  },
  {
    id: "high-contrast-pill",
    name: "High-Contrast Amber Pill",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      fontWeight: 800,
      fontSizePx: 27,
      textColor: "#FDE047",
      bgEnabled: true,
      bgColor: "#000000",
      bgOpacity: 0.86,
      bgPaddingX: 22,
      bgPaddingY: 9,
      bgBorderRadius: 36,
      shadowEnabled: true,
      shadowLayers: 2,
      strokeEnabled: true,
      strokeWidth: 1,
      strokeColor: "#000000",
    },
  },
];

export const DEFAULT_WORKSTATION_SETTINGS: SubtitleWorkstationSettings = {
  enabled: true,
  displayMode: "overlay",
  holdMode: "off",
  preferredLanguage: "en",
  autoDiscoverLocal: true,
  showSnapGuides: true,
  subtitleDelayMs: 0,
  audioDelayMs: 0,
  activeStyle: { ...DEFAULT_SUBTITLE_STYLE },
  activePresetId: "cinema-clean",
  customPresets: [],
  positionOverrides: {},
};

export function loadSubtitleSettings(): SubtitleWorkstationSettings {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSTATION_SETTINGS, activeStyle: { ...DEFAULT_SUBTITLE_STYLE } };
    const parsed = JSON.parse(raw) as Partial<SubtitleWorkstationSettings>;
    return {
      ...DEFAULT_WORKSTATION_SETTINGS,
      ...parsed,
      subtitleDelayMs: Number.isFinite(parsed.subtitleDelayMs) ? Number(parsed.subtitleDelayMs) : 0,
      audioDelayMs: Number.isFinite(parsed.audioDelayMs) ? Number(parsed.audioDelayMs) : 0,
      activeStyle: {
        ...DEFAULT_SUBTITLE_STYLE,
        ...(parsed.activeStyle || {}),
      },
      customPresets: Array.isArray(parsed.customPresets) ? parsed.customPresets : [],
      positionOverrides:
        parsed.positionOverrides && typeof parsed.positionOverrides === "object"
          ? parsed.positionOverrides
          : {},
    };
  } catch {
    return { ...DEFAULT_WORKSTATION_SETTINGS, activeStyle: { ...DEFAULT_SUBTITLE_STYLE } };
  }
}

export function saveSubtitleSettings(next: SubtitleWorkstationSettings): void {
  try {
    safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota failures
  }
}

export function getOverrideKey(albumName: string | null | undefined, trackId: string | null): string {
  const scope = (albumName || "global").toLowerCase().trim();
  const t = (trackId || "default").toLowerCase().trim();
  return `${scope}::${t}`;
}

export function hexToRgba(hex: string, opacity: number): string {
  const clean = hex.replace("#", "").trim();
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0;
    g = parseInt(clean[1] + clean[1], 16) || 0;
    b = parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) || 0;
    g = parseInt(clean.slice(2, 4), 16) || 0;
    b = parseInt(clean.slice(4, 6), 16) || 0;
  }
  const a = Math.max(0, Math.min(1, opacity));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

export function buildCaptionTextShadow(style: SubtitleStyleConfig): string {
  const shadows: string[] = [];

  if (style.shadowEnabled) {
    const layers = Math.max(1, Math.min(3, Math.round(style.shadowLayers || 1)));
    for (let i = 1; i <= layers; i++) {
      const mult = i === 1 ? 1 : i === 2 ? 1.6 : 2.3;
      const ox = (style.shadowOffsetX * mult).toFixed(1);
      const oy = (style.shadowOffsetY * mult).toFixed(1);
      const bl = (style.shadowBlur * mult).toFixed(1);
      const op = i === 1 ? 0.92 : i === 2 ? 0.65 : 0.4;
      shadows.push(`${ox}px ${oy}px ${bl}px ${hexToRgba(style.shadowColor, op)}`);
    }
  }

  if (style.glowEnabled && style.glowRadius > 0 && style.glowIntensity > 0) {
    const r1 = Math.max(1, style.glowRadius * 0.5).toFixed(1);
    const r2 = Math.max(2, style.glowRadius).toFixed(1);
    const r3 = Math.max(3, style.glowRadius * 1.6).toFixed(1);
    const i1 = Math.min(1, style.glowIntensity);
    const i2 = Math.min(1, style.glowIntensity * 0.72);
    const i3 = Math.min(1, style.glowIntensity * 0.45);
    shadows.push(`0 0 ${r1}px ${hexToRgba(style.glowColor, i1)}`);
    shadows.push(`0 0 ${r2}px ${hexToRgba(style.glowColor, i2)}`);
    shadows.push(`0 0 ${r3}px ${hexToRgba(style.glowColor, i3)}`);
  }

  // Faux thickness micro-halo so users can thicken any font even without variable font weights
  if (style.fauxStrokePx > 0.05) {
    const f = Math.min(3, style.fauxStrokePx * 0.38).toFixed(2);
    const c = hexToRgba(style.textColor, Math.min(1, style.textOpacity * 0.9));
    shadows.push(`${f}px 0 0 ${c}`, `-${f}px 0 0 ${c}`, `0 ${f}px 0 ${c}`, `0 -${f}px 0 ${c}`);
  }

  return shadows.length > 0 ? shadows.join(", ") : "none";
}

export function buildCaptionStyleProps(
  style: SubtitleStyleConfig,
  scaleOverride = 1,
): {
  boxStyle: React.CSSProperties;
  textStyle: React.CSSProperties;
} {
  const effectiveFontPx = Math.max(10, Math.min(120, style.fontSizePx * scaleOverride));
  const strokeWidth = style.strokeEnabled ? style.strokeWidth : 0;

  const boxStyle: React.CSSProperties = {
    backgroundColor: style.bgEnabled ? hexToRgba(style.bgColor, style.bgOpacity) : "transparent",
    padding: style.bgEnabled
      ? `${Math.round(style.bgPaddingY * Math.min(1.5, Math.max(0.7, scaleOverride)))}px ${Math.round(style.bgPaddingX * Math.min(1.5, Math.max(0.7, scaleOverride)))}px`
      : "2px 6px",
    borderRadius: `${style.bgBorderRadius}px`,
    maxWidth: `${style.maxWidthPct}%`,
    transition:
      style.edgeFadeMs > 0
        ? `opacity ${style.edgeFadeMs}ms ease, transform ${style.edgeFadeMs}ms ease`
        : "none",
    backdropFilter: style.bgEnabled && style.bgOpacity > 0.08 && style.bgOpacity < 0.92 ? "blur(6px)" : undefined,
  };

  const textStyle: React.CSSProperties = {
    fontFamily: style.fontFamily,
    fontSize: `${effectiveFontPx.toFixed(1)}px`,
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? "italic" : "normal",
    textTransform: style.textTransform,
    color: hexToRgba(style.textColor, style.textOpacity),
    lineHeight: style.lineHeight,
    textShadow: buildCaptionTextShadow(style),
    WebkitTextStroke:
      strokeWidth > 0 ? `${strokeWidth.toFixed(2)}px ${style.strokeColor}` : undefined,
    paintOrder: strokeWidth > 0 ? ("stroke fill" as any) : undefined,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  };

  return { boxStyle, textStyle };
}

export function getEffectiveCueEndSec(
  cues: SubtitleCue[],
  cueIndex: number,
  holdMode: SubtitleHoldMode,
): number {
  const cue = cues[cueIndex];
  if (!cue) return 0;
  const dur = Math.max(0.15, cue.endSec - cue.startSec);
  if (holdMode === "off") return cue.endSec;
  if (holdMode === "1.5x") return cue.startSec + dur * 1.5;
  if (holdMode === "2.0x") return cue.startSec + dur * 2.0;
  if (holdMode === "3.0x") return cue.startSec + dur * 3.0;
  // "until-next" holds cue on screen until the next cue starts (capped at +60s)
  const next = cues[cueIndex + 1];
  return next ? Math.max(cue.endSec, next.startSec) : cue.endSec + 60;
}

/** O(log N) binary search for latest cue whose startSec <= mediaTimeSec */
function findLastCueAtOrBefore(cues: SubtitleCue[], mediaTimeSec: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= mediaTimeSec) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export function getActiveCuesForTime(
  cues: SubtitleCue[],
  mediaTimeSec: number,
  holdMode: SubtitleHoldMode,
  displayMode: SubtitleDisplayMode,
): SubtitleCue[] {
  if (!cues || cues.length === 0) return [];
  const lastIdx = findLastCueAtOrBefore(cues, mediaTimeSec);
  if (lastIdx < 0) return [];

  const active: SubtitleCue[] = [];
  // Scan backward up to 8 cues to capture overlapping/held cues cleanly in O(1)
  const minIdx = Math.max(0, lastIdx - 8);
  for (let i = minIdx; i <= lastIdx; i++) {
    const effEnd = getEffectiveCueEndSec(cues, i, holdMode);
    if (mediaTimeSec >= cues[i].startSec && mediaTimeSec <= effEnd) {
      active.push(cues[i]);
    } else if (holdMode === "until-next" && displayMode === "chatlog") {
      // Keep handled below by getChatLogCues
    }
  }
  return active;
}

export function getChatLogCuesForTime(
  cues: SubtitleCue[],
  mediaTimeSec: number,
  maxLines: number,
): SubtitleCue[] {
  if (!cues || cues.length === 0) return [];
  const lastIdx = findLastCueAtOrBefore(cues, mediaTimeSec);
  if (lastIdx < 0) return [];
  const count = Math.max(1, Math.min(20, Math.round(maxLines || 6)));
  const startIdx = Math.max(0, lastIdx - count + 1);
  return cues.slice(startIdx, lastIdx + 1);
}

// ---------- Local-Only Tauri Desktop Discovery & Extraction ----------

interface DiscoveredSubtitleDto {
  path: string;
  fileName: string;
  content: string;
  source: "sidecar";
}

interface ExtractedSubtitleDto {
  streamIndex: number;
  language: string;
  title: string;
  content: string;
}

export async function discoverLocalSubtitlesForMedia(
  mediaPath: string | null | undefined,
): Promise<SubtitleTrack[]> {
  if (!mediaPath || !isTauriEnvironment()) return [];
  try {
    const items = await invokeTauriCommand<DiscoveredSubtitleDto[]>(
      "discover_local_subtitles",
      { mediaPath },
    );
    if (!Array.isArray(items)) return [];
    const stem = getMediaStem(mediaPath);
    const tracks: SubtitleTrack[] = [];
    for (const item of items) {
      const { format, cues } = parseSubtitleFile(item.fileName, item.content);
      if (cues.length === 0) continue;
      const lang = guessLanguageFromFilename(item.fileName);
      tracks.push({
        id: `sidecar:${item.path}`,
        label: item.fileName,
        language: lang.label,
        format,
        source: "sidecar",
        mediaStem: stem,
        filePath: item.path,
        cues,
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

export async function probeEmbeddedSubtitlesForMedia(
  mediaPath: string | null | undefined,
): Promise<SubtitleTrack[]> {
  if (!mediaPath || !isTauriEnvironment()) return [];
  try {
    const items = await invokeTauriCommand<ExtractedSubtitleDto[]>(
      "probe_and_extract_embedded_subtitles",
      { mediaPath },
    );
    if (!Array.isArray(items)) return [];
    const stem = getMediaStem(mediaPath);
    const tracks: SubtitleTrack[] = [];
    for (const item of items) {
      const { format, cues } = parseSubtitleFile("embedded.vtt", item.content);
      if (cues.length === 0) continue;
      tracks.push({
        id: `embedded:${mediaPath}#${item.streamIndex}`,
        label: item.title || `Embedded Track #${item.streamIndex}`,
        language: item.language || "Unknown",
        format,
        source: "embedded",
        mediaStem: stem,
        filePath: mediaPath,
        streamIndex: item.streamIndex,
        cues,
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

interface EmbeddedAudioTrackDto {
  streamIndex: number;
  audioOrdinal: number;
  codec: string;
  language: string;
  title: string;
  channels: number;
  channelLayout: string;
  sampleRateHz?: number | null;
  bitRateKbps?: number | null;
  isDefault: boolean;
  isForced: boolean;
  isCommentary: boolean;
}

interface MediaTracksProbeDto {
  audioTracks: EmbeddedAudioTrackDto[];
  subtitleTracks: EmbeddedSubtitleMeta[];
  ffprobeAvailable: boolean;
  ffmpegAvailable: boolean;
}

export interface MediaTracksProbeOutput {
  audioTracks: AudioTrackInfo[];
  subtitleMetas: EmbeddedSubtitleMeta[];
  ffprobeAvailable: boolean;
  ffmpegAvailable: boolean;
}

export function formatMpcAudioLabel(track: AudioTrackInfo): string {
  const parts: string[] = [];
  if (track.codec && track.codec !== "unknown") parts.push(track.codec.toLowerCase());
  if (track.channelLayout) parts.push(track.channelLayout);
  if (track.bitRateKbps && track.bitRateKbps > 0) parts.push(`${track.bitRateKbps} kb/s`);
  const langTag = track.language && track.language !== "und" ? ` [${track.language}]` : "";
  const techTag = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return `A: ${track.title}${langTag}${techTag}`;
}

export function formatMpcSubtitleLabel(label: string, language?: string, codecOrFormat?: string): string {
  const langTag = language && language !== "und" && language !== "Unknown" ? ` [${language}]` : "";
  const fmtTag = codecOrFormat ? ` (${codecOrFormat.toLowerCase()})` : "";
  return `S: ${label}${langTag}${fmtTag}`;
}

export function readNativeAudioTracks(videoEl: HTMLVideoElement | null | undefined): AudioTrackInfo[] {
  if (!videoEl) return [];
  const nativeList = (videoEl as any).audioTracks;
  if (!nativeList || typeof nativeList.length !== "number" || nativeList.length === 0) {
    return [];
  }
  const out: AudioTrackInfo[] = [];
  for (let i = 0; i < nativeList.length; i++) {
    const t = nativeList[i];
    if (!t) continue;
    out.push({
      id: `native:${i}`,
      source: "native",
      audioOrdinal: i,
      nativeTrackIndex: i,
      codec: "native",
      language: String(t.language || "und"),
      title: String(t.label || `Audio Track #${i + 1}`),
      channels: 0,
      channelLayout: "",
      isDefault: i === 0,
      isActiveNative: Boolean(t.enabled),
    });
  }
  return out;
}

export async function probeMediaTracks(
  mediaPath: string | null | undefined,
): Promise<MediaTracksProbeOutput> {
  if (!mediaPath || !isTauriEnvironment()) {
    return {
      audioTracks: [],
      subtitleMetas: [],
      ffprobeAvailable: false,
      ffmpegAvailable: false,
    };
  }
  try {
    const res = await invokeTauriCommand<MediaTracksProbeDto>("probe_media_tracks", {
      mediaPath,
    });
    const audioTracks: AudioTrackInfo[] = Array.isArray(res?.audioTracks)
      ? res.audioTracks.map((t) => ({
          id: `embedded-audio:${mediaPath}#${t.streamIndex}`,
          source: "embedded",
          streamIndex: t.streamIndex,
          audioOrdinal: t.audioOrdinal,
          codec: t.codec,
          language: t.language,
          title: t.title,
          channels: t.channels,
          channelLayout: t.channelLayout,
          sampleRateHz: t.sampleRateHz ?? undefined,
          bitRateKbps: t.bitRateKbps ?? undefined,
          isDefault: t.isDefault,
          isForced: t.isForced,
          isCommentary: t.isCommentary,
        }))
      : [];
    const subtitleMetas: EmbeddedSubtitleMeta[] = Array.isArray(res?.subtitleTracks)
      ? res.subtitleTracks
      : [];
    return {
      audioTracks,
      subtitleMetas,
      ffprobeAvailable: Boolean(res?.ffprobeAvailable),
      ffmpegAvailable: Boolean(res?.ffmpegAvailable),
    };
  } catch {
    return {
      audioTracks: [],
      subtitleMetas: [],
      ffprobeAvailable: false,
      ffmpegAvailable: false,
    };
  }
}

export async function extractSingleEmbeddedSubtitle(
  mediaPath: string,
  meta: EmbeddedSubtitleMeta,
): Promise<SubtitleTrack | null> {
  if (!mediaPath || !isTauriEnvironment()) return null;
  try {
    const item = await invokeTauriCommand<ExtractedSubtitleDto>(
      "extract_single_embedded_subtitle",
      { mediaPath, streamIndex: meta.streamIndex },
    );
    const { format, cues } = parseSubtitleFile("embedded.vtt", item.content);
    if (cues.length === 0) return null;
    return {
      id: `embedded:${mediaPath}#${meta.streamIndex}`,
      label: meta.title || `Subtitle #${meta.streamIndex}`,
      language: meta.language || "und",
      format,
      source: "embedded",
      mediaStem: getMediaStem(mediaPath),
      filePath: mediaPath,
      streamIndex: meta.streamIndex,
      isDefault: meta.isDefault,
      cues,
    };
  } catch {
    return null;
  }
}

export async function extractEmbeddedAudioTrack(
  mediaPath: string,
  streamIndex: number,
): Promise<{ ok: boolean; path?: string; cached?: boolean; error?: string }> {
  if (!mediaPath) return { ok: false, error: "No active local media file path available." };
  if (!isTauriEnvironment()) {
    return {
      ok: false,
      error: "Switching embedded MKV audio tracks requires the StitchDVR desktop app with FFmpeg.",
    };
  }
  try {
    const res = await invokeTauriCommand<{ path: string; streamIndex: number; cached: boolean }>(
      "extract_embedded_audio_track",
      { mediaPath, streamIndex },
    );
    return { ok: true, path: res.path, cached: res.cached };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || String(err) || "Failed to extract embedded audio track.",
    };
  }
}

export async function generateLocalWhisperTrack(
  mediaPath: string | null | undefined,
  language?: string,
): Promise<{ ok: boolean; track?: SubtitleTrack; error?: string }> {
  if (!mediaPath) {
    return { ok: false, error: "No active local media file path available." };
  }
  if (!isTauriEnvironment()) {
    return {
      ok: false,
      error: "Offline Whisper transcription requires the StitchDVR desktop app with a local whisper.cpp binary.",
    };
  }
  try {
    const item = await invokeTauriCommand<ExtractedSubtitleDto>(
      "generate_whisper_subtitles",
      { mediaPath, language: language || null },
    );
    const { format, cues } = parseSubtitleFile("whisper.srt", item.content);
    if (cues.length === 0) {
      return { ok: false, error: "Whisper completed but produced no subtitle cues." };
    }
    return {
      ok: true,
      track: {
        id: `whisper:${mediaPath}:${Date.now()}`,
        label: item.title || "Offline Whisper Captions",
        language: item.language || language || "Auto",
        format,
        source: "whisper",
        mediaStem: getMediaStem(mediaPath),
        filePath: mediaPath,
        cues,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || String(err) || "Local Whisper sidecar not installed.",
    };
  }
}

export async function openTauriDetachedCaptionsWindow(): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invokeTauriCommand("open_detached_captions_window");
    return true;
  } catch {
    return false;
  }
}

// ---------- Cross-Window BroadcastChannel Sync ----------

let sharedSyncChannel: BroadcastChannel | null = null;

function getSyncChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!sharedSyncChannel) {
    sharedSyncChannel = new BroadcastChannel(CAPTIONS_SYNC_CHANNEL);
  }
  return sharedSyncChannel;
}

export function broadcastCaptionsSync(payload: DetachedCaptionsSyncPayload): void {
  try {
    getSyncChannel()?.postMessage(payload);
  } catch {
    // ignore clone/channel errors
  }
}

export function subscribeCaptionsSync(
  handler: (payload: DetachedCaptionsSyncPayload) => void,
): () => void {
  const ch = getSyncChannel();
  if (!ch) return () => {};
  const onMsg = (ev: MessageEvent) => {
    if (ev.data && ev.data.type === "captions-sync") {
      handler(ev.data as DetachedCaptionsSyncPayload);
    }
  };
  ch.addEventListener("message", onMsg);
  return () => ch.removeEventListener("message", onMsg);
}
