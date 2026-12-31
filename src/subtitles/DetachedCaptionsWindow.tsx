import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Minus,
  Pin,
  PinOff,
  Plus,
  Subtitles,
  X,
} from "lucide-react";
import { safeCopyToClipboard } from "../utils";
import { isTauriEnvironment } from "../tauriWindowUtils";
import {
  getCaptionScriptProps,
  openTauriDetachedCaptionsWindow,
  requestCaptionsSync,
  setTauriDetachedCaptionsAlwaysOnTop,
  subscribeCaptionsSync,
} from "./cueStore";
import {
  exportCuesToSrt,
  exportCuesToVtt,
  formatCompactTimestamp,
} from "./parsers";
import { detectChineseScript } from "./textDecoding";
import type {
  DetachedCaptionsFullTrackPayload,
  DetachedCaptionsSyncPayload,
  SubtitleCue,
} from "./types";

interface DetachedCaptionsWindowProps {
  isOpen: boolean;
  onClose: () => void;
  mediaName: string;
  trackLabel: string | null;
  trackLanguage: string | null;
  cues: SubtitleCue[];
  recentCues: SubtitleCue[];
  activeCueIds: Set<string>;
  mediaTimeSec: number;
  defaultShowTimestamps?: boolean;
  defaultShowSpeakers?: boolean;
}

function downloadTextFile(fileName: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CaptionsTranscriptBody: React.FC<{
  mediaName: string;
  trackLabel: string | null;
  trackLanguage: string | null;
  cues: SubtitleCue[];
  activeCueIds: Set<string>;
  activeCueKey: string;
  fontSizePx: number;
  showTimestamps: boolean;
  showSpeakers: boolean;
  isPinnedOnTop?: boolean;
  popOutError?: string | null;
  onTogglePinOnTop?: () => void;
  onChangeFontSize: (next: number) => void;
  onToggleTimestamps: () => void;
  onToggleSpeakers: () => void;
  onPopOutOsWindow?: () => void;
  onClose?: () => void;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}> = ({
  mediaName,
  trackLabel,
  trackLanguage,
  cues,
  activeCueIds,
  activeCueKey,
  fontSizePx,
  showTimestamps,
  showSpeakers,
  isPinnedOnTop,
  popOutError,
  onTogglePinOnTop,
  onChangeFontSize,
  onToggleTimestamps,
  onToggleSpeakers,
  onPopOutOsWindow,
  onClose,
  dragHandleProps,
}) => {
  const [copied, setCopied] = useState(false);
  const scriptProps = useMemo(
    () =>
      getCaptionScriptProps(
        detectChineseScript(cues.slice(0, 400).map((c) => c.text).join("\n")),
        '"Inter", "Segoe UI", system-ui, sans-serif',
      ),
    [cues],
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledKeyRef = useRef<string>("");

  useEffect(() => {
    if (!activeCueKey || activeCueKey === lastScrolledKeyRef.current) return;
    lastScrolledKeyRef.current = activeCueKey;
    const raf = window.requestAnimationFrame(() => {
      activeItemRef.current?.scrollIntoView({ behavior: "auto", block: "center" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeCueKey]);

  const handleCopyAll = async () => {
    const text = cues
      .map((c) => {
        const ts = showTimestamps ? `[${formatCompactTimestamp(c.startSec)}] ` : "";
        const spk = showSpeakers && c.speaker ? `${c.speaker}: ` : "";
        return `${ts}${spk}${c.text}`;
      })
      .join("\n");
    await safeCopyToClipboard(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex flex-col h-full w-full bg-zinc-950/97 text-zinc-100 select-text">
      {/* Header / Drag Bar */}
      <div
        {...dragHandleProps}
        className={`flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/90 shrink-0 select-none ${
          dragHandleProps ? "cursor-move" : ""
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Subtitles className="w-4 h-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              Captions: {mediaName || "No media"}
            </div>
            <div className="text-[10px] font-mono text-zinc-400 truncate">
              {trackLabel || "No track selected"}
              {trackLanguage ? ` · ${trackLanguage}` : ""} · {cues.length} lines
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onTogglePinOnTop && (
            <button
              type="button"
              onClick={onTogglePinOnTop}
              className={`p-1 rounded-md hover:bg-zinc-800 cursor-pointer ${
                isPinnedOnTop ? "text-cyan-300 bg-cyan-950/50" : "text-zinc-400 hover:text-zinc-100"
              }`}
              title={isPinnedOnTop ? "Unpin always on top" : "Pin window always on top"}
            >
              {isPinnedOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>
          )}
          {onPopOutOsWindow && (
            <button
              type="button"
              onClick={onPopOutOsWindow}
              className="p-1 rounded-md text-zinc-400 hover:text-cyan-300 hover:bg-zinc-800 cursor-pointer"
              title="Pop out separate OS window (move to another monitor)"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              title="Close detached captions"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {popOutError && (
        <div className="px-3 py-1.5 bg-red-950/70 border-b border-red-800/70 text-[10px] font-mono text-red-200 shrink-0">
          {popOutError}
        </div>
      )}

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-1.5 border-b border-zinc-800/80 bg-zinc-950 shrink-0 select-none text-[10px] font-mono">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeFontSize(Math.max(11, fontSizePx - 2))}
            className="p-1 rounded bg-zinc-900 border border-zinc-800 hover:border-zinc-600 text-zinc-300 cursor-pointer"
            title="Decrease font size"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="px-1.5 text-cyan-300 tabular-nums">{fontSizePx}px</span>
          <button
            type="button"
            onClick={() => onChangeFontSize(Math.min(48, fontSizePx + 2))}
            className="p-1 rounded bg-zinc-900 border border-zinc-800 hover:border-zinc-600 text-zinc-300 cursor-pointer"
            title="Increase font size"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onToggleTimestamps}
            className={`ml-1 px-1.5 py-0.5 rounded border cursor-pointer ${
              showTimestamps
                ? "bg-cyan-950/50 border-cyan-500/60 text-cyan-200"
                : "bg-zinc-900 border-zinc-800 text-zinc-500"
            }`}
          >
            Time
          </button>
          <button
            type="button"
            onClick={onToggleSpeakers}
            className={`px-1.5 py-0.5 rounded border cursor-pointer ${
              showSpeakers
                ? "bg-amber-950/50 border-amber-500/60 text-amber-200"
                : "bg-zinc-900 border-zinc-800 text-zinc-500"
            }`}
          >
            Speaker
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={cues.length === 0}
            onClick={handleCopyAll}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 text-zinc-200 cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            disabled={cues.length === 0}
            onClick={() => downloadTextFile(`${(mediaName || "captions").replace(/\.[^.]+$/, "")}.srt`, exportCuesToSrt(cues))}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 text-zinc-200 cursor-pointer"
            title="Export as .srt"
          >
            <Download className="w-3 h-3" />
            SRT
          </button>
          <button
            type="button"
            disabled={cues.length === 0}
            onClick={() => downloadTextFile(`${(mediaName || "captions").replace(/\.[^.]+$/, "")}.vtt`, exportCuesToVtt(cues))}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 text-zinc-200 cursor-pointer"
            title="Export as .vtt"
          >
            <Download className="w-3 h-3" />
            VTT
          </button>
        </div>
      </div>

      {/* Scrollable Caption Log */}
      <div
        ref={scrollRef}
        lang={scriptProps.lang}
        className="flex-1 overflow-y-auto p-3 space-y-1.5"
        style={scriptProps.lang ? { fontFamily: scriptProps.fontFamily } : undefined}
      >
        {cues.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500 text-center px-6">
            Waiting for active subtitle cues. Load a local subtitle track in the CC menu.
          </div>
        ) : (
          cues.map((cue) => {
            const isActive = activeCueIds.has(cue.id);
            return (
              <div
                key={cue.id}
                ref={isActive ? activeItemRef : undefined}
                className={`px-2.5 py-1.5 rounded-lg border transition-colors ${
                  isActive
                    ? "bg-cyan-950/45 border-cyan-500/60 text-white"
                    : "bg-zinc-900/35 border-transparent text-zinc-300"
                }`}
                style={{ fontSize: `${fontSizePx}px`, lineHeight: 1.38 }}
              >
                {showTimestamps && (
                  <span className="text-[11px] font-mono text-cyan-400/90 mr-2 tabular-nums">
                    [{formatCompactTimestamp(cue.startSec)}]
                  </span>
                )}
                {showSpeakers && cue.speaker && (
                  <span className="font-bold text-amber-300 mr-1.5">
                    {cue.speaker}:
                  </span>
                )}
                <span>{cue.text}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const DetachedCaptionsWindow: React.FC<DetachedCaptionsWindowProps> = ({
  isOpen,
  onClose,
  mediaName,
  trackLabel,
  trackLanguage,
  cues,
  activeCueIds,
  defaultShowTimestamps = true,
  defaultShowSpeakers = true,
}) => {
  const [fontSizePx, setFontSizePx] = useState(18);
  const [showTimestamps, setShowTimestamps] = useState(defaultShowTimestamps);
  const [showSpeakers, setShowSpeakers] = useState(defaultShowSpeakers);
  const [popOutError, setPopOutError] = useState<string | null>(null);
  const [isPoppingOut, setIsPoppingOut] = useState(false);
  const [rect, setRect] = useState({ x: 32, y: 80, w: 420, h: 320 });
  const dragRef = useRef<{ active: boolean; mode: "move" | "resize"; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number }>({
    active: false,
    mode: "move",
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
    ow: 420,
    oh: 320,
  });

  const activeCueKey = useMemo(
    () => Array.from(activeCueIds).join(","),
    [activeCueIds],
  );

  if (!isOpen) return null;

  const startDrag = (mode: "move" | "resize") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      active: true,
      mode,
      sx: e.clientX,
      sy: e.clientY,
      ox: rect.x,
      oy: rect.y,
      ow: rect.w,
      oh: rect.h,
    };
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active) return;
      if (ev.pointerType === "mouse" && (ev.buttons & 1) === 0) {
        onUp();
        return;
      }
      if (d.mode === "move") {
        setRect((prev) => ({
          ...prev,
          x: Math.max(8, Math.min(window.innerWidth - 180, d.ox + (ev.clientX - d.sx))),
          y: Math.max(8, Math.min(window.innerHeight - 100, d.oy + (ev.clientY - d.sy))),
        }));
      } else {
        setRect((prev) => ({
          ...prev,
          w: Math.max(280, Math.min(window.innerWidth - d.ox - 12, d.ow + (ev.clientX - d.sx))),
          h: Math.max(180, Math.min(window.innerHeight - d.oy - 12, d.oh + (ev.clientY - d.sy))),
        }));
      }
    };
    const onUp = () => {
      dragRef.current.active = false;
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("mouseup", onUp, true);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("mouseup", onUp, true);
    window.addEventListener("blur", onUp);
  };

  const handlePopOutOsWindow = async () => {
    if (isPoppingOut) return;
    setPopOutError(null);
    if (isTauriEnvironment()) {
      setIsPoppingOut(true);
      try {
        const res = await openTauriDetachedCaptionsWindow();
        if (!res.ok) {
          setPopOutError(res.error || "Could not open separate captions window.");
        }
      } finally {
        setIsPoppingOut(false);
      }
      return;
    }
    // Graceful Document Picture-in-Picture fallback in Chromium/Edge browsers (no popup blockers)
    const docPip = (window as any).documentPictureInPicture;
    if (docPip && typeof docPip.requestWindow === "function") {
      try {
        const pipWin: Window = await docPip.requestWindow({ width: 460, height: 320 });
        pipWin.document.title = "StitchDVR: Detached Captions";
        pipWin.document.body.style.margin = "0";
        pipWin.document.body.style.background = "#09090b";
        pipWin.document.body.style.color = "#f4f4f5";
        pipWin.document.body.style.fontFamily = "system-ui, sans-serif";
        const host = pipWin.document.createElement("div");
        host.style.cssText = "padding:14px;display:flex;flex-direction:column;gap:8px;font-size:18px;line-height:1.4;";
        pipWin.document.body.appendChild(host);
        const unsub = subscribeCaptionsSync((payload) => {
          host.replaceChildren();
          for (const cue of payload.activeCues) {
            const line = pipWin.document.createElement("div");
            line.textContent = cue.speaker ? `${cue.speaker}: ${cue.text}` : cue.text;
            host.appendChild(line);
          }
          if (payload.activeCues.length === 0) {
            const empty = pipWin.document.createElement("div");
            empty.style.cssText = "color:#71717a;font-size:13px;";
            empty.textContent = `${payload.mediaName}, awaiting cue...`;
            host.appendChild(empty);
          }
        });
        pipWin.addEventListener("pagehide", () => unsub());
      } catch {
        setPopOutError("Browser Document Picture-in-Picture is unavailable here.");
      }
    } else {
      setPopOutError("Separate OS window requires the desktop app or a browser with Document PiP.");
    }
  };

  return (
    <div
      data-cc-interactive="true"
      className="fixed z-[150] rounded-2xl border border-zinc-700/90 shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden"
      style={{
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.w}px`,
        height: `${rect.h}px`,
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <CaptionsTranscriptBody
        mediaName={mediaName}
        trackLabel={trackLabel}
        trackLanguage={trackLanguage}
        cues={cues}
        activeCueIds={activeCueIds}
        activeCueKey={activeCueKey}
        fontSizePx={fontSizePx}
        showTimestamps={showTimestamps}
        showSpeakers={showSpeakers}
        popOutError={popOutError}
        onChangeFontSize={setFontSizePx}
        onToggleTimestamps={() => setShowTimestamps((v) => !v)}
        onToggleSpeakers={() => setShowSpeakers((v) => !v)}
        onPopOutOsWindow={handlePopOutOsWindow}
        onClose={onClose}
        dragHandleProps={{ onPointerDown: startDrag("move") }}
      />
      {/* Corner Resize Handle */}
      <div
        onPointerDown={startDrag("resize")}
        className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize"
        title="Drag to resize"
      >
        <div className="w-2.5 h-2.5 border-r-2 border-b-2 border-zinc-500/80 m-0.5 rounded-br-sm" />
      </div>
    </div>
  );
};

/** Standalone route view used when Tauri opens `index.html?detachedCaptions=1` */
export const DetachedCaptionsStandaloneView: React.FC = () => {
  const [payload, setPayload] = useState<DetachedCaptionsSyncPayload | null>(null);
  const [fullTrack, setFullTrack] = useState<DetachedCaptionsFullTrackPayload | null>(null);
  const [fontSizePx, setFontSizePx] = useState(20);
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [showSpeakers, setShowSpeakers] = useState(true);
  const [isPinnedOnTop, setIsPinnedOnTop] = useState(false);

  useEffect(() => {
    const unsub = subscribeCaptionsSync(
      (data) => {
        setPayload(data);
      },
      (track) => {
        setFullTrack(track);
      },
    );
    // Ask main window to push the active full track once (and retry shortly in case window finished booting first)
    requestCaptionsSync();
    const retryTimer = window.setTimeout(() => requestCaptionsSync(), 600);
    return () => {
      window.clearTimeout(retryTimer);
      unsub();
    };
  }, []);

  const activeIds = useMemo(
    () => new Set((payload?.activeCues || []).map((c) => c.id)),
    [payload?.activeCues],
  );
  const activeCueKey = useMemo(
    () => (payload?.activeCues || []).map((c) => c.id).join(","),
    [payload?.activeCues],
  );

  const list =
    fullTrack && fullTrack.trackId === payload?.trackId && fullTrack.cues.length > 0
      ? fullTrack.cues
      : payload?.recentCues?.length
        ? payload.recentCues
        : payload?.activeCues || [];

  const handleTogglePin = async () => {
    const next = !isPinnedOnTop;
    const ok = await setTauriDetachedCaptionsAlwaysOnTop(next);
    if (ok) setIsPinnedOnTop(next);
  };

  return (
    <div className="w-screen h-screen bg-zinc-950 overflow-hidden">
      <CaptionsTranscriptBody
        mediaName={payload?.mediaName || fullTrack?.mediaName || "StitchDVR Player"}
        trackLabel={payload?.trackLabel || fullTrack?.trackLabel || null}
        trackLanguage={payload?.trackLanguage || fullTrack?.trackLanguage || null}
        cues={list}
        activeCueIds={activeIds}
        activeCueKey={activeCueKey}
        fontSizePx={fontSizePx}
        showTimestamps={showTimestamps}
        showSpeakers={showSpeakers}
        isPinnedOnTop={isTauriEnvironment() ? isPinnedOnTop : undefined}
        onTogglePinOnTop={isTauriEnvironment() ? handleTogglePin : undefined}
        onChangeFontSize={setFontSizePx}
        onToggleTimestamps={() => setShowTimestamps((v) => !v)}
        onToggleSpeakers={() => setShowSpeakers((v) => !v)}
      />
    </div>
  );
};
