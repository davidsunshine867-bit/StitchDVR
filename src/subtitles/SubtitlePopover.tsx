import React, { useRef, useState } from "react";
import {
  Check,
  ExternalLink,
  Info,
  Languages,
  Layers,
  Loader2,
  Mic,
  Palette,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Subtitles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  formatDurationBiasLabel,
  formatMpcAudioLabel,
  formatMpcSubtitleLabel,
} from "./cueStore";
import type {
  AudioTrackInfo,
  EmbeddedSubtitleMeta,
  SubtitleDisplayMode,
  SubtitleHoldMode,
  SubtitleOverlayScrollDirection,
  SubtitleTrack,
} from "./types";

interface SubtitlePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: SubtitleTrack[];
  embeddedSubtitleMetas?: EmbeddedSubtitleMeta[];
  loadingSubtitleStreamIdx?: number | null;
  activeTrackId: string | null;
  enabled: boolean;
  displayMode: SubtitleDisplayMode;
  holdMode: SubtitleHoldMode;
  subtitleDelayMs: number;
  audioDelayMs: number;
  durationSpeedBias?: number;
  overlayScrollDirection?: SubtitleOverlayScrollDirection;
  overlayKeepCount?: number;
  audioTracks?: AudioTrackInfo[];
  activeAudioTrackId?: string | null;
  isAudioExtracting?: boolean;
  audioStatusMessage?: string | null;
  volume?: number;
  isMediaTracksLoading?: boolean;
  hasPositionOverride: boolean;
  isWhisperRunning: boolean;
  whisperMessage: string | null;
  onSelectTrack: (trackId: string | null) => void;
  onLoadEmbeddedSubtitle?: (meta: EmbeddedSubtitleMeta) => void;
  onToggleEnabled: () => void;
  onSelectAudioTrack?: (track: AudioTrackInfo | null) => void;
  onVolumeChange?: (nextVol: number) => void;
  onChangeSubtitleDelayMs: (ms: number) => void;
  onChangeAudioDelayMs: (ms: number) => void;
  onChangeDurationSpeedBias?: (bias: number) => void;
  onChangeDisplayMode: (mode: SubtitleDisplayMode) => void;
  onChangeHoldMode: (mode: SubtitleHoldMode) => void;
  onChangeOverlayScrollDirection?: (dir: SubtitleOverlayScrollDirection) => void;
  onChangeOverlayKeepCount?: (count: number) => void;
  onImportLocalFiles: (files: FileList) => void;
  onRescanLocalSidecars: () => void;
  onRunOfflineWhisper: () => void;
  onOpenStyleEditor: () => void;
  onResetDefaultStyle: () => void;
  onResetPosition: () => void;
  onSelectLanguage: (lang: string) => void;
}

const HOLD_OPTIONS: Array<{ id: SubtitleHoldMode; label: string }> = [
  { id: "off", label: "1.0x" },
  { id: "1.5x", label: "1.5x" },
  { id: "2.0x", label: "2.0x" },
  { id: "3.0x", label: "3.0x" },
  { id: "until-next", label: "Hold Next" },
];

const SOURCE_BADGE: Record<SubtitleTrack["source"], string> = {
  sidecar: "SIDECAR",
  embedded: "MUXED",
  imported: "LOCAL",
  whisper: "WHISPER",
};

type MenuTab = "subtitles" | "audio" | "options";

export const SubtitlePopover: React.FC<SubtitlePopoverProps> = ({
  isOpen,
  onClose,
  tracks,
  embeddedSubtitleMetas = [],
  loadingSubtitleStreamIdx = null,
  activeTrackId,
  enabled,
  displayMode,
  holdMode,
  subtitleDelayMs,
  audioDelayMs,
  durationSpeedBias = 2,
  overlayScrollDirection = "scroll-down",
  overlayKeepCount = 1,
  audioTracks = [],
  activeAudioTrackId = null,
  isAudioExtracting = false,
  audioStatusMessage = null,
  volume = 1,
  isMediaTracksLoading = false,
  hasPositionOverride,
  isWhisperRunning,
  whisperMessage,
  onSelectTrack,
  onLoadEmbeddedSubtitle,
  onToggleEnabled,
  onSelectAudioTrack,
  onVolumeChange,
  onChangeSubtitleDelayMs,
  onChangeAudioDelayMs,
  onChangeDurationSpeedBias,
  onChangeDisplayMode,
  onChangeHoldMode,
  onChangeOverlayScrollDirection,
  onChangeOverlayKeepCount,
  onImportLocalFiles,
  onRescanLocalSidecars,
  onRunOfflineWhisper,
  onOpenStyleEditor,
  onResetDefaultStyle,
  onResetPosition,
  onSelectLanguage,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<MenuTab>("subtitles");

  if (!isOpen) return null;

  const uniqueLanguages = Array.from(new Set(tracks.map((t) => t.language).filter(Boolean)));
  const activeTrack = tracks.find((t) => t.id === activeTrackId) || null;
  const activeAudioTrack = audioTracks.find((a) => a.id === activeAudioTrackId) || null;

  // Embedded subtitle metas not yet extracted into `tracks`
  const loadedStreamIndices = new Set(
    tracks
      .filter((t) => t.source === "embedded" && t.streamIndex !== undefined)
      .map((t) => t.streamIndex as number),
  );
  const extraSubtitleMetas = embeddedSubtitleMetas.filter(
    (m) => !loadedStreamIndices.has(m.streamIndex),
  );
  const totalSubtitleCount = tracks.length + extraSubtitleMetas.filter((m) => !m.isBitmap).length;

  return (
    <div
      className="fixed bottom-[98px] left-3 sm:left-0 sm:translate-x-0 sm:absolute sm:bottom-full sm:mb-2.5 w-[calc(100vw-24px)] sm:w-[560px] max-w-[94vw] rounded-2xl bg-zinc-950/97 border border-zinc-700/80 shadow-[0_20px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl text-zinc-100 z-[250] overflow-hidden select-none"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Hidden file input (shared across tabs) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa,.lrc,text/plain"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportLocalFiles(e.target.files);
            e.target.value = "";
          }
        }}
      />

      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-zinc-800/80 bg-zinc-900/80">
        <div className="flex items-center gap-2 min-w-0">
          <Subtitles className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold tracking-wide text-white truncate">
            Audio &amp; Subtitles
          </span>
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
            A:{audioTracks.length || 1} · S:{totalSubtitleCount}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onRescanLocalSidecars}
            className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] font-mono text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Reload embedded MKV/MP4 audio & subtitle tracks and local sidecar files"
          >
            <RefreshCw className={`w-3 h-3 ${isMediaTracksLoading ? "animate-spin text-cyan-400" : ""}`} />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* MPC-Style Quick Action Bar: Options... | Styles... | Enable | Default Style */}
      <div className="grid grid-cols-4 border-b border-zinc-800/80 bg-zinc-900/40 text-[11px]">
        <button
          type="button"
          onClick={() => setActiveTab((t) => (t === "options" ? "subtitles" : "options"))}
          className={`flex items-center justify-center gap-1 py-1.5 border-r border-zinc-800/70 transition-colors cursor-pointer ${
            activeTab === "options"
              ? "bg-zinc-800/90 text-cyan-300 font-semibold"
              : "text-zinc-300 hover:bg-zinc-800/60 hover:text-white"
          }`}
          title="Audio & Subtitle timing, display mode, and hold options"
        >
          <SlidersHorizontal className="w-3 h-3" />
          <span>Options…</span>
        </button>
        <button
          type="button"
          onClick={onOpenStyleEditor}
          className="flex items-center justify-center gap-1 py-1.5 border-r border-zinc-800/70 text-zinc-300 hover:bg-zinc-800/60 hover:text-white transition-colors cursor-pointer"
          title="Open Advanced Subtitle Style Editor"
        >
          <Palette className="w-3 h-3 text-purple-400" />
          <span>Styles…</span>
        </button>
        <button
          type="button"
          onClick={onToggleEnabled}
          className={`flex items-center justify-center gap-1 py-1.5 border-r border-zinc-800/70 transition-colors cursor-pointer ${
            enabled
              ? "text-cyan-300 bg-cyan-950/30 hover:bg-cyan-950/50 font-semibold"
              : "text-zinc-400 hover:bg-zinc-800/60 hover:text-white"
          }`}
          title="Enable or disable subtitle display"
        >
          {enabled ? <Check className="w-3 h-3" /> : <span className="w-3" />}
          <span>Enable</span>
        </button>
        <button
          type="button"
          onClick={onResetDefaultStyle}
          className="flex items-center justify-center gap-1 py-1.5 text-zinc-300 hover:bg-zinc-800/60 hover:text-white transition-colors cursor-pointer"
          title="Reset subtitle style & position to Default Style"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Default</span>
        </button>
      </div>

      {/* Underline Section Tabs: Subtitle Track | Audio Track | Options */}
      <div className="flex border-b border-zinc-800/80 bg-zinc-950 text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setActiveTab("subtitles")}
          className={`flex-1 py-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            activeTab === "subtitles"
              ? "border-cyan-400 text-cyan-200 bg-cyan-950/15"
              : "border-transparent text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Subtitles className="w-3.5 h-3.5" />
          <span>Subtitle Track</span>
          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">({totalSubtitleCount})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("audio")}
          className={`flex-1 py-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            activeTab === "audio"
              ? "border-emerald-400 text-emerald-200 bg-emerald-950/15"
              : "border-transparent text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Audio Track</span>
          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
            ({audioTracks.length || 1})
          </span>
        </button>
      </div>

      <div className="p-3 space-y-3 max-h-[60vh] overflow-y-auto">
        {activeTab === "subtitles" && (
          <>
            {/* Active Audio Summary Quick Link */}
            {audioTracks.length > 1 && (
              <button
                type="button"
                onClick={() => setActiveTab("audio")}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-950/25 border border-emerald-700/40 text-[11px] text-emerald-200 hover:bg-emerald-950/40 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Volume2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {activeAudioTrack
                      ? formatMpcAudioLabel(activeAudioTrack)
                      : `A: Default (${audioTracks.length} tracks in file)`}
                  </span>
                </span>
                <span className="text-[10px] font-mono text-emerald-400 shrink-0">Switch ▸</span>
              </button>
            )}

            {/* Embedded & Local Subtitle Tracks (MPC-style radio list) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Embedded &amp; Local Subtitles
                </span>
                {hasPositionOverride && (
                  <button
                    type="button"
                    onClick={onResetPosition}
                    className="flex items-center gap-1 text-[10px] font-mono text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Reset Pos
                  </button>
                )}
              </div>

              {tracks.map((track) => {
                const selected = enabled && activeTrackId === track.id;
                const displayLabel = formatMpcSubtitleLabel(
                  track.label,
                  track.language,
                  track.format === "srt" ? "subrip" : track.format,
                );
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onSelectTrack(track.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                      selected
                        ? "bg-cyan-950/50 border border-cyan-500/60 text-white"
                        : "bg-zinc-900/40 border border-transparent text-zinc-300 hover:bg-zinc-900"
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                          selected ? "bg-cyan-400 shadow-[0_0_6px_#22d3ee]" : "border border-zinc-500"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium break-words leading-snug" title={displayLabel}>
                          {displayLabel}
                        </div>
                        <div className="flex items-center flex-wrap gap-1.5 mt-0.5 text-[10px] font-mono text-zinc-400">
                          <span>{SOURCE_BADGE[track.source]}</span>
                          {track.isDefault && <span className="text-emerald-400">DEFAULT</span>}
                          <span>·</span>
                          <span className="tabular-nums">{track.cues.length} cues</span>
                        </div>
                      </div>
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                  </button>
                );
              })}

              {/* Additional probed MKV/MP4 tracks (on-demand text or bitmap info) */}
              {extraSubtitleMetas.map((meta) => {
                const label = formatMpcSubtitleLabel(meta.title, meta.language, meta.codec);
                const isLoading = loadingSubtitleStreamIdx === meta.streamIndex;
                return (
                  <button
                    key={`meta-${meta.streamIndex}`}
                    type="button"
                    disabled={meta.isBitmap || isLoading || !onLoadEmbeddedSubtitle}
                    onClick={() => onLoadEmbeddedSubtitle?.(meta)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                      meta.isBitmap
                        ? "bg-zinc-900/25 border border-zinc-800/50 text-zinc-500 cursor-not-allowed"
                        : "bg-zinc-900/40 border border-transparent text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                    }`}
                    title={
                      meta.isBitmap
                        ? "Bitmap image subtitle (PGS/VobSub), text OCR is not supported in this player"
                        : "Click to extract and load this embedded track"
                    }
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span className="mt-1 w-2 h-2 rounded-full border border-zinc-600 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium break-words leading-snug" title={label}>{label}</div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono text-zinc-500">
                          <span>MUXED</span>
                          {meta.isDefault && <span className="text-emerald-500/80">DEFAULT</span>}
                          {meta.isForced && <span className="text-amber-400/80">FORCED</span>}
                          {meta.isSdh && <span className="text-cyan-400/80">SDH</span>}
                          <span>·</span>
                          <span>{meta.isBitmap ? "Image track (not text)" : "Click to extract"}</span>
                        </div>
                      </div>
                    </div>
                    {isLoading && <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />}
                  </button>
                );
              })}

              {/* MPC-style "S: No subtitles" radio option */}
              <button
                type="button"
                onClick={() => onSelectTrack(null)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  !enabled || !activeTrackId
                    ? "bg-zinc-800/90 text-white border border-zinc-600/80"
                    : "text-zinc-300 hover:bg-zinc-900 border border-transparent"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      !enabled || !activeTrackId
                        ? "bg-zinc-200"
                        : "border border-zinc-500"
                    }`}
                  />
                  <span>S: No subtitles</span>
                </span>
                {(!enabled || !activeTrackId) && <Check className="w-3.5 h-3.5 text-cyan-400" />}
              </button>

              {totalSubtitleCount === 0 && embeddedSubtitleMetas.length === 0 && (
                <div className="px-2.5 py-2 rounded-lg bg-zinc-900/50 border border-dashed border-zinc-800 text-[11px] text-zinc-400 leading-snug">
                  No subtitle tracks found yet. Import a `.srt`, `.vtt`, `.ass`, `.ssa`, or `.lrc` file (or drop onto the video), or click <b>Reload</b> in the desktop app to scan embedded MKV/MP4 tracks with the bundled FFmpeg sidecar.
                </div>
              )}
            </div>

            {/* Language Switcher (when multiple languages exist) */}
            {uniqueLanguages.length > 1 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 px-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  <Languages className="w-3 h-3" />
                  <span>Language</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {uniqueLanguages.map((lang) => {
                    const isLangActive = activeTrack?.language === lang && enabled;
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => onSelectLanguage(lang)}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                          isLangActive
                            ? "bg-cyan-950/50 border-cyan-500/60 text-cyan-200"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Timing Delay */}
            <div className="space-y-1.5 pt-1.5 border-t border-zinc-800/70">
              <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                <span
                  className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                  title="Shifts when subtitles appear relative to the video. i.e. +500 ms makes the text appear 0.5 s later; -500 ms makes the text appear 0.5 s earlier."
                >
                  <span>Subtitle Sync Delay</span>
                  <Info className="w-3 h-3 text-zinc-500 group-hover:text-cyan-400 transition-colors" />
                  <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                    Shifts when subtitles appear relative to the video.
                    <br />
                    <span className="text-cyan-300">i.e. +500 ms</span> makes the text appear <b>0.5 s later</b>.
                    <br />
                    <span className="text-cyan-300">i.e. -500 ms</span> makes the text appear <b>0.5 s earlier</b>.
                  </span>
                </span>
                <span className={subtitleDelayMs !== 0 ? "text-cyan-300 tabular-nums" : "text-zinc-500 tabular-nums"}>
                  {subtitleDelayMs > 0 ? `+${subtitleDelayMs} ms` : `${subtitleDelayMs} ms`}
                </span>
              </div>
              <div className="flex items-center gap-2 px-1">
                <span className="text-[9px] font-mono text-zinc-500 shrink-0">-5s</span>
                <input
                  type="range"
                  min="-5000"
                  max="5000"
                  step="50"
                  value={Math.max(-5000, Math.min(5000, subtitleDelayMs))}
                  onChange={(e) => onChangeSubtitleDelayMs(Number(e.target.value))}
                  aria-label="Subtitle Sync Delay"
                  title="Drag to shift subtitle timing. i.e. +500 ms makes text appear 0.5 s later; -500 ms makes it appear 0.5 s earlier."
                  className="flex-1 accent-cyan-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                />
                <span className="text-[9px] font-mono text-zinc-500 shrink-0">+5s</span>
              </div>
              <div className="grid grid-cols-5 gap-1 text-[10px] font-mono">
                {[-500, -100, 0, 100, 500].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    title={
                      delta === 0
                        ? "Reset subtitle delay to 0 ms (original timing)"
                        : delta > 0
                          ? `Delay captions by ${(delta / 1000).toFixed(1)} s (text appears later)`
                          : `Advance captions by ${(Math.abs(delta) / 1000).toFixed(1)} s (text appears earlier)`
                    }
                    onClick={() =>
                      onChangeSubtitleDelayMs(delta === 0 ? 0 : Math.max(-30000, Math.min(30000, subtitleDelayMs + delta)))
                    }
                    className="py-1 rounded bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
                  >
                    {delta === 0 ? "0 ms" : delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            </div>

            {/* Caption Display Time (-3x to +3x) */}
            {onChangeDurationSpeedBias && (
              <div className="space-y-1.5 pt-1.5 border-t border-zinc-800/70">
                <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                  <span
                    className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                    title="Controls how long each subtitle stays on screen (Display Time). i.e. +2x displays twice as long (2.00x time); 0 is normal (1.0x); -2x displays half as long (0.50x time)."
                  >
                    <span>Display Time</span>
                    <Info className="w-3 h-3 text-zinc-500 group-hover:text-amber-400 transition-colors" />
                    <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                      Controls how long each subtitle stays on screen.
                      <br />
                      <span className="text-amber-300">i.e. +2.0x</span> displays captions <b>twice as long</b> (2.00x time).
                      <br />
                      <span className="text-amber-300">i.e. -2.0x</span> displays captions <b>half as long</b> (0.50x time).
                    </span>
                  </span>
                  <span className={Math.abs(durationSpeedBias) >= 0.01 ? "text-amber-300 tabular-nums" : "text-zinc-500 tabular-nums"}>
                    {formatDurationBiasLabel(durationSpeedBias)}
                  </span>
                </div>
                <div className="flex items-center gap-2 px-1">
                  <span className="text-[9px] font-mono text-zinc-500 shrink-0">-3x</span>
                  <input
                    type="range"
                    min="-3"
                    max="3"
                    step="0.1"
                    value={Math.max(-3, Math.min(3, durationSpeedBias))}
                    onChange={(e) => onChangeDurationSpeedBias(Number(e.target.value))}
                    aria-label="Display Time"
                    className="flex-1 accent-amber-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                  />
                  <span className="text-[9px] font-mono text-zinc-500 shrink-0">+3x</span>
                </div>
                <div className="grid grid-cols-7 gap-1 text-[10px] font-mono">
                  {[-3, -2, -1, 0, 1, 2, 3].map((val) => {
                    const active = Math.abs(durationSpeedBias - val) < 0.05;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChangeDurationSpeedBias(val)}
                        title={
                          val === 0
                            ? "Normal display time (1.0x)"
                            : val > 0
                              ? `Display longer (${formatDurationBiasLabel(val)})`
                              : `Display shorter (${formatDurationBiasLabel(val)})`
                        }
                        className={`py-1 rounded border cursor-pointer transition-colors ${
                          active
                            ? "bg-amber-950/40 border-amber-500/60 text-amber-200"
                            : "bg-zinc-900/70 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
                        }`}
                      >
                        {val === 0 ? "0" : val > 0 ? `+${val}x` : `${val}x`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bottom Actions */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-cyan-400" />
                <span>Import File…</span>
              </button>

              <button
                type="button"
                onClick={onOpenStyleEditor}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-purple-400" />
                <span>Styles…</span>
              </button>
            </div>
          </>
        )}

        {activeTab === "audio" && (
          <>
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Embedded Audio Tracks
                </span>
                {isAudioExtracting && (
                  <span className="flex items-center gap-1 text-[10px] font-mono text-emerald-300">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Preparing…
                  </span>
                )}
              </div>

              {/* Default / Original Track */}
              <button
                type="button"
                onClick={() => onSelectAudioTrack?.(null)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                  !activeAudioTrackId
                    ? "bg-emerald-950/45 border border-emerald-500/60 text-white"
                    : "bg-zinc-900/40 border border-transparent text-zinc-300 hover:bg-zinc-900"
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <span
                    className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                      !activeAudioTrackId
                        ? "bg-emerald-400 shadow-[0_0_6px_#34d399]"
                        : "border border-zinc-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">
                      A: Default (Original Playback Audio)
                    </div>
                    <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                      Direct native decoder · lowest latency
                    </div>
                  </div>
                </div>
                {!activeAudioTrackId && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              </button>

              {audioTracks.map((track) => {
                const selected = activeAudioTrackId === track.id;
                const label = formatMpcAudioLabel(track);
                return (
                  <button
                    key={track.id}
                    type="button"
                    disabled={isAudioExtracting}
                    onClick={() => onSelectAudioTrack?.(track)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                      selected
                        ? "bg-emerald-950/45 border border-emerald-500/60 text-white"
                        : "bg-zinc-900/40 border border-transparent text-zinc-300 hover:bg-zinc-900"
                    } ${isAudioExtracting ? "opacity-70 cursor-wait" : "cursor-pointer"}`}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                          selected
                            ? "bg-emerald-400 shadow-[0_0_6px_#34d399]"
                            : "border border-zinc-500"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium break-words leading-snug" title={label}>
                          {label}
                        </div>
                        <div className="flex items-center flex-wrap gap-1.5 mt-0.5 text-[10px] font-mono text-zinc-400">
                          <span>{track.source === "native" ? "NATIVE" : "MUXED"}</span>
                          {track.isDefault && <span className="text-emerald-400">DEFAULT</span>}
                          {track.isForced && <span className="text-amber-400">FORCED</span>}
                          {track.isCommentary && <span className="text-purple-400">COMMENTARY</span>}
                          {track.sampleRateHz && (
                            <span className="tabular-nums">
                              · {(track.sampleRateHz / 1000).toFixed(track.sampleRateHz % 1000 === 0 ? 0 : 1)} kHz
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}

              {audioTracks.length === 0 && (
                <div className="px-2.5 py-2 rounded-lg bg-zinc-900/50 border border-dashed border-zinc-800 text-[11px] text-zinc-400 leading-snug">
                  No additional embedded audio tracks detected. In the StitchDVR desktop app, click <b>Reload</b> to inspect MKV/MP4 audio streams (DDP5.1, EAC3, AC3, AAC, Opus, DTS, FLAC) using the bundled FFmpeg sidecar.
                </div>
              )}

              {audioStatusMessage && (
                <p className="text-[10px] font-mono text-amber-300 bg-amber-950/30 border border-amber-800/40 rounded-lg px-2.5 py-1.5 leading-snug">
                  {audioStatusMessage}
                </p>
              )}
            </div>

            {/* Volume & Mute control */}
            {onVolumeChange && (
              <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                  <span className="uppercase tracking-wider text-zinc-400">Volume</span>
                  <span className="text-zinc-200 tabular-nums">{Math.round(volume * 100)}%</span>
                </div>
                <div className="flex items-center gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => onVolumeChange(volume > 0 ? 0 : 1)}
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                    title={volume > 0 ? "Mute" : "Unmute"}
                  >
                    {volume === 0 ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={volume}
                    onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                    className="flex-1 accent-emerald-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* Audio Sync Delay */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                <span
                  className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                  title="Shifts switched embedded audio relative to the video. i.e. +500 ms plays audio 0.5 s later; -500 ms plays audio 0.5 s earlier."
                >
                  <span>Audio Delay / Sync Offset</span>
                  <Info className="w-3 h-3 text-zinc-500 group-hover:text-emerald-400 transition-colors" />
                  <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                    Shifts switched embedded audio relative to the video.
                    <br />
                    <span className="text-emerald-300">i.e. +500 ms</span> delays audio <b>0.5 s later</b>.
                    <br />
                    <span className="text-emerald-300">i.e. -500 ms</span> plays audio <b>0.5 s earlier</b>.
                  </span>
                </span>
                <span className={audioDelayMs !== 0 ? "text-emerald-300 tabular-nums" : "text-zinc-500 tabular-nums"}>
                  {audioDelayMs > 0 ? `+${audioDelayMs} ms` : `${audioDelayMs} ms`}
                </span>
              </div>
              <div className="flex items-center gap-2 px-1">
                <span className="text-[9px] font-mono text-zinc-500 shrink-0">-5s</span>
                <input
                  type="range"
                  min="-5000"
                  max="5000"
                  step="25"
                  value={Math.max(-5000, Math.min(5000, audioDelayMs))}
                  onChange={(e) => onChangeAudioDelayMs(Number(e.target.value))}
                  aria-label="Audio Delay / Sync Offset"
                  title="Drag to shift switched embedded audio timing. i.e. +500 ms plays audio 0.5 s later; -500 ms plays it 0.5 s earlier."
                  className="flex-1 accent-emerald-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                />
                <span className="text-[9px] font-mono text-zinc-500 shrink-0">+5s</span>
              </div>
              <div className="grid grid-cols-5 gap-1 text-[10px] font-mono">
                {[-500, -50, 0, 50, 500].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    title={
                      delta === 0
                        ? "Reset audio delay to 0 ms (original sync)"
                        : delta > 0
                          ? `Delay audio by ${(delta / 1000).toFixed(2)} s (plays later)`
                          : `Advance audio by ${(Math.abs(delta) / 1000).toFixed(2)} s (plays earlier)`
                    }
                    onClick={() =>
                      onChangeAudioDelayMs(delta === 0 ? 0 : Math.max(-5000, Math.min(5000, audioDelayMs + delta)))
                    }
                    className="py-1 rounded bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
                  >
                    {delta === 0 ? "0 ms" : delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-zinc-500 px-1 leading-snug">
                Applies when playing a switched embedded audio track via the desktop FFmpeg decoder.
              </p>
            </div>
          </>
        )}

        {activeTab === "options" && (
          <>
            {/* Display Mode */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                <Layers className="w-3 h-3" />
                <span>Subtitle Display Mode</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: "overlay", label: "Overlay" },
                    { id: "chatlog", label: "Chat Log" },
                    { id: "detached", label: "Detached" },
                  ] as Array<{ id: SubtitleDisplayMode; label: string }>
                ).map((opt) => {
                  const active = displayMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeDisplayMode(opt.id)}
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                        active
                          ? "bg-blue-950/50 border-blue-500/70 text-blue-200"
                          : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {opt.id === "detached" && <ExternalLink className="w-3 h-3" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Overlay Mode Settings (Scroll Direction & Keep Old Messages) */}
            {(onChangeOverlayScrollDirection || onChangeOverlayKeepCount) && (
              <div className="space-y-2 pt-2 border-t border-zinc-800/80">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    Overlay Mode Settings
                  </span>
                  <span className="text-[10px] font-mono text-cyan-400">
                    {overlayScrollDirection === "scroll-down" ? "New on Top" : "New on Bottom"}
                  </span>
                </div>

                {onChangeOverlayScrollDirection && (
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: "scroll-down", label: "Scroll Down (New on Top)" },
                        { id: "scroll-up", label: "Scroll Up (New on Bottom)" },
                      ] as Array<{ id: SubtitleOverlayScrollDirection; label: string }>
                    ).map((opt) => {
                      const active = overlayScrollDirection === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeOverlayScrollDirection(opt.id)}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? "bg-cyan-950/50 border-cyan-500/70 text-cyan-200"
                              : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                          }`}
                          title={
                            opt.id === "scroll-down"
                              ? "Newest caption stays anchored at the top and older lines are pushed down below it."
                              : "Older captions stay on top and newest captions appear at the bottom."
                          }
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {onChangeOverlayKeepCount && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                      <span
                        className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                        title="How many older closed caption history lines to keep visible in Overlay Mode when a newer caption arrives. Setting 0 force-clears old text immediately even if Hold or Display Time is extended."
                      >
                        <span>History Lines (Keep Old)</span>
                        <Info className="w-3 h-3 text-zinc-500 group-hover:text-cyan-400 transition-colors" />
                        <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                          Sets how many older caption history lines stay on screen in Overlay Mode.
                          <br />
                          <span className="text-cyan-300">0</span> = force-clear old text immediately when a newer caption arrives, even if display time is extended.
                          <br />
                          <span className="text-cyan-300">1 to 5</span> = keep that many older history lines (default: 1 line).
                        </span>
                      </span>
                      <span className="text-cyan-300 tabular-nums">
                        {overlayKeepCount === 0
                          ? "0 (Force clear)"
                          : `${overlayKeepCount} ${overlayKeepCount === 1 ? "line" : "lines"}`}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 gap-1 text-[10px] font-mono">
                      {[0, 1, 2, 3, 4, 5].map((count) => {
                        const active = overlayKeepCount === count;
                        return (
                          <button
                            key={count}
                            type="button"
                            onClick={() => onChangeOverlayKeepCount(count)}
                            title={
                              count === 0
                                ? "Force-clear old caption text when a newer message arrives (even if extended)"
                                : `Keep up to ${count} older history ${count === 1 ? "line" : "lines"} visible`
                            }
                            className={`py-1 rounded border cursor-pointer transition-colors ${
                              active
                                ? "bg-cyan-950/50 border-cyan-500/70 text-cyan-200"
                                : "bg-zinc-900/70 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
                            }`}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>
                    {overlayKeepCount === 0 && (
                      <p className="text-[10px] text-zinc-500 px-1 leading-snug">
                        Force-clears old text when new captions arrive, even if time is extended.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Hold / Extend Display Time */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Hold / Extend Display Time
                </span>
                <span className="text-[10px] font-mono text-cyan-400">
                  {holdMode === "off" ? "Normal" : holdMode === "until-next" ? "Until Next Cue" : holdMode}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {HOLD_OPTIONS.map((opt) => {
                  const active = holdMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeHoldMode(opt.id)}
                      className={`px-1 py-1.5 rounded-lg text-[10px] font-mono border transition-colors cursor-pointer ${
                        active
                          ? "bg-amber-950/40 border-amber-500/60 text-amber-200"
                          : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Subtitle & Audio Timing Sliders */}
            <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
              <div className="space-y-1">
                <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                  <span
                    className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                    title="Shifts when subtitles appear relative to the video. i.e. +500 ms makes text come up 0.5 s later; -500 ms makes text come up 0.5 s earlier."
                  >
                    <span>Subtitle Sync</span>
                    <Info className="w-3 h-3 text-zinc-500 group-hover:text-cyan-400 transition-colors" />
                    <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                      Shifts when subtitles appear relative to the video.
                      <br />
                      <span className="text-cyan-300">i.e. +500 ms</span> makes text come up <b>0.5 s later</b>.
                      <br />
                      <span className="text-cyan-300">i.e. -500 ms</span> makes text come up <b>0.5 s earlier</b>.
                    </span>
                  </span>
                  <span className="text-cyan-300 tabular-nums">
                    {subtitleDelayMs > 0 ? `+${subtitleDelayMs} ms` : `${subtitleDelayMs} ms`}
                  </span>
                </div>
                <input
                  type="range"
                  min="-5000"
                  max="5000"
                  step="50"
                  value={Math.max(-5000, Math.min(5000, subtitleDelayMs))}
                  onChange={(e) => onChangeSubtitleDelayMs(Number(e.target.value))}
                  className="w-full accent-cyan-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                />
              </div>

              {onChangeDurationSpeedBias && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                    <span
                      className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                      title="Controls how long captions stay on screen (Display Time). i.e. +2x displays twice as long (2.00x time); -2x displays half as long (0.50x time)."
                    >
                      <span>Display Time (-3x to +3x)</span>
                      <Info className="w-3 h-3 text-zinc-500 group-hover:text-amber-400 transition-colors" />
                      <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                        Controls how long captions stay on screen.
                        <br />
                        <span className="text-amber-300">i.e. +2.0x</span> displays captions <b>twice as long</b> (2.00x time).
                        <br />
                        <span className="text-amber-300">i.e. -2.0x</span> displays captions <b>half as long</b> (0.50x time).
                      </span>
                    </span>
                    <span className="text-amber-300 tabular-nums">
                      {formatDurationBiasLabel(durationSpeedBias)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-3"
                    max="3"
                    step="0.1"
                    value={Math.max(-3, Math.min(3, durationSpeedBias))}
                    onChange={(e) => onChangeDurationSpeedBias(Number(e.target.value))}
                    aria-label="Display Time"
                    className="w-full accent-amber-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between px-1 text-[10px] font-mono">
                  <span
                    className="group relative inline-flex items-center gap-1 uppercase tracking-wider text-zinc-400 cursor-help"
                    title="Shifts switched embedded audio relative to the video. i.e. +500 ms plays audio 0.5 s later."
                  >
                    <span>Audio Sync</span>
                    <Info className="w-3 h-3 text-zinc-500 group-hover:text-emerald-400 transition-colors" />
                    <span className="pointer-events-none hidden group-hover:block absolute left-0 bottom-full mb-1.5 w-72 rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-[10px] font-sans normal-case tracking-normal text-zinc-200 shadow-2xl z-[300] leading-snug">
                      Shifts switched embedded audio relative to the video.
                      <br />
                      <span className="text-emerald-300">i.e. +500 ms</span> plays audio <b>0.5 s later</b>.
                      <br />
                      <span className="text-emerald-300">i.e. -500 ms</span> plays audio <b>0.5 s earlier</b>.
                    </span>
                  </span>
                  <span className="text-emerald-300 tabular-nums">
                    {audioDelayMs > 0 ? `+${audioDelayMs} ms` : `${audioDelayMs} ms`}
                  </span>
                </div>
                <input
                  type="range"
                  min="-5000"
                  max="5000"
                  step="25"
                  value={Math.max(-5000, Math.min(5000, audioDelayMs))}
                  onChange={(e) => onChangeAudioDelayMs(Number(e.target.value))}
                  className="w-full accent-emerald-400 bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer"
                />
              </div>
            </div>

            {/* Style / Position Reset + Offline Whisper */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onResetDefaultStyle}
                  className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Default Style</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 cursor-pointer"
                >
                  <Upload className="w-3 h-3 text-cyan-400" />
                  <span>Import Sub…</span>
                </button>
              </div>

              <button
                type="button"
                disabled={isWhisperRunning}
                onClick={onRunOfflineWhisper}
                className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                  isWhisperRunning
                    ? "opacity-60 cursor-wait bg-zinc-900 border-zinc-800 text-zinc-400"
                    : "bg-zinc-900/60 hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 cursor-pointer"
                }`}
                title="Uses a local offline whisper.cpp sidecar if installed, never uploads audio or connects to the internet"
              >
                <Mic className="w-3 h-3 text-emerald-400" />
                <span>
                  {isWhisperRunning
                    ? "Generating Local Captions..."
                    : "Generate Offline Captions (Local Whisper)"}
                </span>
              </button>

              {whisperMessage && (
                <p className="text-[10px] font-mono text-amber-300 bg-amber-950/30 border border-amber-800/40 rounded-lg px-2.5 py-1.5 leading-snug">
                  {whisperMessage}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
