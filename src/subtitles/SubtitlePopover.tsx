import React, { useRef } from "react";
import {
  Check,
  ExternalLink,
  FolderOpen,
  Languages,
  Layers,
  Mic,
  Palette,
  RotateCcw,
  Subtitles,
  Upload,
  X,
} from "lucide-react";
import type {
  SubtitleDisplayMode,
  SubtitleHoldMode,
  SubtitleTrack,
} from "./types";

interface SubtitlePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: SubtitleTrack[];
  activeTrackId: string | null;
  enabled: boolean;
  displayMode: SubtitleDisplayMode;
  holdMode: SubtitleHoldMode;
  hasPositionOverride: boolean;
  isWhisperRunning: boolean;
  whisperMessage: string | null;
  onSelectTrack: (trackId: string | null) => void;
  onChangeDisplayMode: (mode: SubtitleDisplayMode) => void;
  onChangeHoldMode: (mode: SubtitleHoldMode) => void;
  onImportLocalFiles: (files: FileList) => void;
  onRescanLocalSidecars: () => void;
  onRunOfflineWhisper: () => void;
  onOpenStyleEditor: () => void;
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

export const SubtitlePopover: React.FC<SubtitlePopoverProps> = ({
  isOpen,
  onClose,
  tracks,
  activeTrackId,
  enabled,
  displayMode,
  holdMode,
  hasPositionOverride,
  isWhisperRunning,
  whisperMessage,
  onSelectTrack,
  onChangeDisplayMode,
  onChangeHoldMode,
  onImportLocalFiles,
  onRescanLocalSidecars,
  onRunOfflineWhisper,
  onOpenStyleEditor,
  onResetPosition,
  onSelectLanguage,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const uniqueLanguages = Array.from(new Set(tracks.map((t) => t.language).filter(Boolean)));
  const activeTrack = tracks.find((t) => t.id === activeTrackId) || null;

  return (
    <div
      className="fixed bottom-[98px] left-4 sm:left-auto sm:absolute sm:bottom-full sm:left-1/2 sm:-translate-x-1/2 sm:mb-2.5 w-[310px] max-w-[92vw] rounded-2xl bg-zinc-950/96 border border-zinc-700/80 shadow-[0_18px_50px_rgba(0,0,0,0.8)] backdrop-blur-xl text-zinc-100 z-[90] overflow-hidden select-none"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-zinc-800/80 bg-zinc-900/70">
        <div className="flex items-center gap-2">
          <Subtitles className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-semibold tracking-wide text-white">
            Closed Captions
          </span>
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
            {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRescanLocalSidecars}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Rescan local sidecar & embedded subtitles"
          >
            <FolderOpen className="w-3.5 h-3.5" />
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

      <div className="p-3 space-y-3 max-h-[65vh] overflow-y-auto">
        {/* Tracks List */}
        <div className="space-y-1">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
              Subtitle Track (Local Only)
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

          <button
            type="button"
            onClick={() => onSelectTrack(null)}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
              !enabled || !activeTrackId
                ? "bg-zinc-800/90 text-white border border-zinc-600/80"
                : "text-zinc-300 hover:bg-zinc-900 border border-transparent"
            }`}
          >
            <span>Off</span>
            {(!enabled || !activeTrackId) && <Check className="w-3.5 h-3.5 text-cyan-400" />}
          </button>

          {tracks.length === 0 ? (
            <div className="px-2.5 py-2.5 rounded-lg bg-zinc-900/60 border border-dashed border-zinc-800 text-[11px] text-zinc-400 leading-snug">
              No local subtitle tracks loaded for this clip. Import a `.srt`, `.vtt`, `.ass`, `.ssa`, or `.lrc` file or drop it onto the video.
            </div>
          ) : (
            tracks.map((track) => {
              const selected = enabled && activeTrackId === track.id;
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
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">{track.label}</div>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono text-zinc-400">
                      <span>{SOURCE_BADGE[track.source]}</span>
                      <span>·</span>
                      <span>{track.format.toUpperCase()}</span>
                      <span>·</span>
                      <span>{track.language}</span>
                      <span>·</span>
                      <span className="tabular-nums">{track.cues.length} cues</span>
                    </div>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                </button>
              );
            })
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

        {/* Display Mode */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 px-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
            <Layers className="w-3 h-3" />
            <span>Display Mode</span>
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

        {/* Actions */}
        <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-zinc-800/80">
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
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span>Import File...</span>
          </button>

          <button
            type="button"
            onClick={onOpenStyleEditor}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5 text-purple-400" />
            <span>Style...</span>
          </button>
        </div>

        {/* Opt-in Local Offline Whisper Hook */}
        <button
          type="button"
          disabled={isWhisperRunning}
          onClick={onRunOfflineWhisper}
          className={`w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
            isWhisperRunning
              ? "opacity-60 cursor-wait bg-zinc-900 border-zinc-800 text-zinc-400"
              : "bg-zinc-900/60 hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 cursor-pointer"
          }`}
          title="Uses a local offline whisper.cpp sidecar if installed — never uploads audio or connects to the internet"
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
    </div>
  );
};
