import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  Flag,
  X,
  Sliders,
  Palette,
  Move,
  Sparkles,
  Plus,
  Minus,
  Copy,
  ChevronDown,
  Check,
  Zap,
  FlaskConical,
  Activity,
  Maximize2,
  Minimize2,
  Trash2,
  Download,
} from "lucide-react";
import { safeCopyToClipboard } from "../utils";
import { usePlayerConfigStorage } from "../utils/playerConfigStore";
import { COLOR_PRESETS, ColorPreset, hexToRgba, OverlayBounds } from "./DateTimeHudOverlay";

export type StopwatchMode = "video_sync" | "manual";
export type StopwatchStylePreset =
  | "giant-lab"
  | "retro-lcd"
  | "analog-chrono"
  | "modern-minimal"
  | "cyber-neon"
  | "scientific-dark";

export interface StopwatchLap {
  id: string;
  lapNumber: number;
  elapsedMs: number;
  splitMs: number;
  label?: string;
  timestamp: number;
}

export interface StopwatchHudOverlayProps {
  timestamp: number; // Video playback timestamp (ms)
  isPlaying: boolean; // Video is actively playing
  isOpen: boolean;
  onClose: () => void;
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
  onMenuOpenChange?: (isOpen: boolean) => void;
  videoStartTime?: number;
  fps?: number;
  isExpandedMode?: boolean;
}

export const StopwatchHudOverlay: React.FC<StopwatchHudOverlayProps> = ({
  timestamp,
  isPlaying,
  isOpen,
  onClose,
  onBoundsChange,
  onMenuOpenChange,
  videoStartTime = 0,
  fps = 30,
  isExpandedMode = false,
}) => {
  const cfgStorage = usePlayerConfigStorage();
  const didMountPersistRef = useRef(false);

  // Mode: Sync to video playback vs Manual wall-clock timer
  const [mode, setMode] = useState<StopwatchMode>(() => {
    return (cfgStorage.getItem("stitch_dvr_stopwatch_mode") as StopwatchMode) || "video_sync";
  });

  // Zero-point reference timestamp for video sync mode
  const [zeroTimestamp, setZeroTimestamp] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_stopwatch_zero_ts");
    return saved ? Number(saved) : videoStartTime || timestamp;
  });

  // Manual timer state
  const [isManualRunning, setIsManualRunning] = useState<boolean>(false);
  const [manualElapsedMs, setManualElapsedMs] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_stopwatch_manual_ms");
    return saved ? Number(saved) : 0;
  });
  const manualStartTimeRef = useRef<number | null>(null);
  const manualBaseMsRef = useRef<number>(manualElapsedMs);

  // Style Preset & Sizing
  const [stylePreset, setStylePreset] = useState<StopwatchStylePreset>(() => {
    return (
      (cfgStorage.getItem("stitch_dvr_stopwatch_style_preset") as StopwatchStylePreset) ||
      "giant-lab"
    );
  });

  const [scale, setScale] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_stopwatch_scale");
    return saved ? Math.max(0.5, Math.min(4.0, Number(saved))) : 1.3;
  });

  const [colorPreset, setColorPreset] = useState<ColorPreset>(() => {
    return (cfgStorage.getItem("stitch_dvr_stopwatch_color_preset") as ColorPreset) || "amber-gold";
  });

  const [customColor, setCustomColor] = useState<string>(() => {
    return cfgStorage.getItem("stitch_dvr_stopwatch_custom_color") || "#FBBF24";
  });

  const [precision, setPrecision] = useState<"centiseconds" | "milliseconds" | "tenths" | "seconds">(
    () => {
      return (
        (cfgStorage.getItem("stitch_dvr_stopwatch_precision") as any) ||
        "centiseconds"
      );
    }
  );

  const [labTitle, setLabTitle] = useState<string>(() => {
    return cfgStorage.getItem("stitch_dvr_stopwatch_lab_title") || "EXPERIMENT RUN #1";
  });

  const [showTitle, setShowTitle] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_stopwatch_show_title") !== "false";
  });

  const [showLaps, setShowLaps] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_stopwatch_show_laps") === "true";
  });

  const [laps, setLaps] = useState<StopwatchLap[]>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_stopwatch_laps");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [opacity, setOpacity] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_stopwatch_opacity");
    return saved ? Number(saved) : 95;
  });

  // Percentage positioning (0-100%)
  const [position, setPosition] = useState<{ xPercent: number; yPercent: number }>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_stopwatch_position");
    try {
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.xPercent !== undefined && parsed.yPercent !== undefined) return parsed;
      }
    } catch {}
    return { xPercent: 50, yPercent: 12 };
  });

  // UI state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [copiedLaps, setCopiedLaps] = useState(false);

  useEffect(() => {
    onMenuOpenChange?.(isMenuOpen);
  }, [isMenuOpen, onMenuOpenChange]);

  // Mouse hover & auto-hide
  const [isMousedOver, setIsMousedOver] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const mouseLeaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isDraggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-dismiss settings menu 3 seconds after mouse leaves window/overlay
  useEffect(() => {
    if (!isMenuOpen) {
      if (mouseLeaveTimerRef.current) {
        clearTimeout(mouseLeaveTimerRef.current);
        mouseLeaveTimerRef.current = null;
      }
      return;
    }

    const handleWindowMouseLeave = () => {
      if (mouseLeaveTimerRef.current) clearTimeout(mouseLeaveTimerRef.current);
      mouseLeaveTimerRef.current = setTimeout(() => {
        setIsMenuOpen(false);
      }, 1500);
    };

    document.addEventListener("mouseleave", handleWindowMouseLeave);
    return () => {
      document.removeEventListener("mouseleave", handleWindowMouseLeave);
      if (mouseLeaveTimerRef.current) {
        clearTimeout(mouseLeaveTimerRef.current);
        mouseLeaveTimerRef.current = null;
      }
    };
  }, [isMenuOpen]);

  // Save changes to localStorage
  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_mode", mode);
  }, [mode, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_zero_ts", String(zeroTimestamp));
  }, [zeroTimestamp, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_style_preset", stylePreset);
  }, [stylePreset, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_scale", String(scale));
  }, [scale, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_color_preset", colorPreset);
  }, [colorPreset, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_custom_color", customColor);
  }, [customColor, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_precision", precision);
  }, [precision, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_lab_title", labTitle);
  }, [labTitle, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_show_title", String(showTitle));
  }, [showTitle, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_show_laps", String(showLaps));
  }, [showLaps, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_laps", JSON.stringify(laps));
  }, [laps, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_opacity", String(opacity));
  }, [opacity, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_stopwatch_position", JSON.stringify(position));
  }, [position, cfgStorage]);

  useEffect(() => {
    didMountPersistRef.current = true;
  }, []);

  // Bounds reporting for automatic button positioning
  const reportBounds = useCallback(() => {
    if (!isOpen || !containerRef.current) {
      onBoundsChange?.(null);
      return;
    }
    const parentEl = containerRef.current.parentElement || document.body;
    const parentRect = parentEl.getBoundingClientRect();
    const elemRect = containerRef.current.getBoundingClientRect();
    const leftPx = elemRect.left - parentRect.left;
    const topPx = elemRect.top - parentRect.top;
    const elemWidth = elemRect.width;
    const elemHeight = elemRect.height;
    const isRightSide = leftPx + elemWidth / 2 > parentRect.width / 2;

    onBoundsChange?.({
      isOpen: true,
      top: Math.max(0, topPx),
      bottom: Math.max(0, topPx + elemHeight),
      left: Math.max(0, leftPx),
      right: Math.max(0, parentRect.width - (leftPx + elemWidth)),
      isRightSide,
    });
  }, [isOpen, onBoundsChange]);

  useEffect(() => {
    reportBounds();
    const interval = setInterval(reportBounds, 1000);
    window.addEventListener("resize", reportBounds);
    return () => {
      clearInterval(interval);
      window.removeEventListener("resize", reportBounds);
    };
  }, [reportBounds, position, scale, stylePreset, isOpen]);

  // Manual timer ticker
  useEffect(() => {
    if (!isManualRunning) {
      manualStartTimeRef.current = null;
      return;
    }

    manualStartTimeRef.current = performance.now();
    manualBaseMsRef.current = manualElapsedMs;

    let animId: number;
    const update = () => {
      if (manualStartTimeRef.current !== null) {
        const delta = performance.now() - manualStartTimeRef.current;
        setManualElapsedMs(manualBaseMsRef.current + delta);
      }
      animId = requestAnimationFrame(update);
    };

    animId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animId);
  }, [isManualRunning]);

  // Compute current elapsed time in milliseconds
  const currentElapsedMs = useMemo(() => {
    if (mode === "manual") {
      return Math.max(0, manualElapsedMs);
    }
    // Video synced mode: elapsed time since zeroTimestamp
    const diff = timestamp - zeroTimestamp;
    return Math.max(0, diff);
  }, [mode, manualElapsedMs, timestamp, zeroTimestamp]);

  // Format elapsed time breakdown
  const formattedTime = useMemo(() => {
    const totalMs = currentElapsedMs;
    const totalSec = Math.floor(totalMs / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const remMs = Math.floor(totalMs % 1000);

    const hh = hrs > 0 ? `${String(hrs).padStart(2, "0")}:` : "";
    const mm = `${String(mins).padStart(2, "0")}:`;
    const ss = String(secs).padStart(2, "0");

    let sub = "";
    if (precision === "centiseconds") {
      sub = `.${String(Math.floor(remMs / 10)).padStart(2, "0")}`;
    } else if (precision === "milliseconds") {
      sub = `.${String(remMs).padStart(3, "0")}`;
    } else if (precision === "tenths") {
      sub = `.${Math.floor(remMs / 100)}`;
    }

    return {
      main: `${hh}${mm}${ss}`,
      sub,
      hours: hrs,
      minutes: mins,
      seconds: secs,
      ms: remMs,
      fullText: `${hh}${mm}${ss}${sub}`,
    };
  }, [currentElapsedMs, precision]);

  // Record Lap
  const handleRecordLap = () => {
    const prevElapsed = laps.length > 0 ? laps[0].elapsedMs : 0;
    const split = currentElapsedMs - prevElapsed;
    const newLap: StopwatchLap = {
      id: `lap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      lapNumber: laps.length + 1,
      elapsedMs: currentElapsedMs,
      splitMs: Math.max(0, split),
      timestamp: Date.now(),
    };
    setLaps((prev) => [newLap, ...prev]);
    setShowLaps(true);
  };

  const handleResetStopwatch = () => {
    if (mode === "manual") {
      setIsManualRunning(false);
      setManualElapsedMs(0);
      manualBaseMsRef.current = 0;
      cfgStorage.removeItem("stitch_dvr_stopwatch_manual_ms");
    } else {
      setZeroTimestamp(timestamp);
    }
  };

  const handleZeroAtClipStart = () => {
    if (videoStartTime) {
      setZeroTimestamp(videoStartTime);
    } else {
      setZeroTimestamp(timestamp);
    }
  };

  const handleCopyLaps = () => {
    if (laps.length === 0) return;
    const header = "Lap #\tElapsed Time\tSplit\tNote\n";
    const rows = laps
      .map((l) => {
        const elapsedSec = (l.elapsedMs / 1000).toFixed(2);
        const splitSec = (l.splitMs / 1000).toFixed(2);
        return `Lap ${l.lapNumber}\t${elapsedSec}s\t+${splitSec}s\t${l.label || ""}`;
      })
      .join("\n");
    void safeCopyToClipboard(header + rows);
    setCopiedLaps(true);
    setTimeout(() => setCopiedLaps(false), 1800);
  };

  // Color selection
  const activeColorHex = useMemo(() => {
    if (colorPreset === "custom") return customColor;
    const p = COLOR_PRESETS.find((c) => c.id === colorPreset);
    return p ? p.hex : "#FBBF24";
  }, [colorPreset, customColor]);

  // Dragging logic
  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".no-drag-stopwatch")) return;
    e.preventDefault();
    isDraggingRef.current = true;

    const parent = containerRef.current?.parentElement;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();

    const startX = e.clientX;
    const startY = e.clientY;
    const startXPercent = position.xPercent;
    const startYPercent = position.yPercent;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      const newXPercent = Math.max(1, Math.min(99, startXPercent + (dx / parentRect.width) * 100));
      const newYPercent = Math.max(1, Math.min(99, startYPercent + (dy / parentRect.height) * 100));

      setPosition({ xPercent: newXPercent, yPercent: newYPercent });
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  if (!isOpen) return null;

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={() => {
        setIsMousedOver(true);
        setIsIdle(false);
        if (mouseLeaveTimerRef.current) {
          clearTimeout(mouseLeaveTimerRef.current);
          mouseLeaveTimerRef.current = null;
        }
      }}
      onMouseMove={() => {
        setIsMousedOver(true);
        setIsIdle(false);
        if (mouseLeaveTimerRef.current) {
          clearTimeout(mouseLeaveTimerRef.current);
          mouseLeaveTimerRef.current = null;
        }
      }}
      onMouseLeave={() => {
        setIsMousedOver(false);
        setIsIdle(false);
        if (mouseLeaveTimerRef.current) {
          clearTimeout(mouseLeaveTimerRef.current);
        }
        if (isMenuOpen) {
          mouseLeaveTimerRef.current = setTimeout(() => {
            setIsMenuOpen(false);
          }, 1500);
        }
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        handleMouseDown(e);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
      }}
      data-stopwatch-interactive="true"
      style={{
        left: `${position.xPercent}%`,
        top: `${position.yPercent}%`,
        transform: "translate(-50%, 0)",
        opacity: isExpandedMode && !isMousedOver ? 0.75 : opacity / 100,
      }}
      className={`absolute ${isMenuOpen || isMousedOver ? "z-[99999]" : "z-[140] hover:z-[99999]"} select-none cursor-move transition-all duration-150 animate-in fade-in zoom-in-95 group/stopwatch stopwatch-hud`}
    >
      <div
        style={{
          fontSize: `${16 * scale}px`,
          boxShadow: `0 8px 32px rgba(0, 0, 0, 0.65), 0 0 20px ${hexToRgba(activeColorHex, 0.25)}`,
        }}
        className={`relative flex flex-col rounded-2xl border transition-all ${
          stylePreset === "giant-lab"
            ? "bg-zinc-950/95 border-amber-500/60 ring-2 ring-amber-500/20"
            : stylePreset === "retro-lcd"
            ? "bg-teal-950/90 border-teal-500/60 font-mono ring-2 ring-teal-500/30"
            : stylePreset === "cyber-neon"
            ? "bg-black/90 border-cyan-400/80 shadow-[0_0_25px_rgba(34,211,238,0.3)]"
            : stylePreset === "scientific-dark"
            ? "bg-zinc-900/95 border-zinc-700"
            : "bg-black/80 backdrop-blur-md border-zinc-800"
        } p-3.5`}
      >
        {/* Lab Title Banner (Editable for Lab Videos / Speedruns) */}
        {showTitle && (
          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-800/80 text-[0.65em] font-mono tracking-wider uppercase font-bold text-zinc-400">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <FlaskConical className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              {isEditingTitle ? (
                <input
                  type="text"
                  value={labTitle}
                  onChange={(e) => setLabTitle(e.target.value)}
                  onBlur={() => setIsEditingTitle(false)}
                  onKeyDown={(e) => e.key === "Enter" && setIsEditingTitle(false)}
                  autoFocus
                  className="bg-zinc-900 border border-amber-400 text-amber-300 px-1 py-0.5 rounded text-xs w-full focus:outline-none no-drag-stopwatch"
                />
              ) : (
                <span
                  onClick={() => setIsEditingTitle(true)}
                  className="truncate hover:text-amber-300 transition-colors cursor-pointer"
                  title="Click to edit Experiment Title / Tag"
                >
                  {labTitle || "EXPERIMENT TIMER"}
                </span>
              )}
            </div>

            {/* Sync Mode Badge */}
            <span
              onClick={() => setMode(mode === "video_sync" ? "manual" : "video_sync")}
              className={`text-[0.85em] px-1.5 py-0.5 rounded font-mono font-bold cursor-pointer transition-all no-drag-stopwatch ${
                mode === "video_sync"
                  ? "bg-blue-950/80 text-blue-300 border border-blue-600/60"
                  : "bg-amber-950/80 text-amber-300 border border-amber-600/60"
              }`}
              title={
                mode === "video_sync"
                  ? "Mode: Synced to Video Playback. Click to switch to Manual Timer."
                  : "Mode: Independent Manual Stopwatch. Click to switch to Video Sync."
              }
            >
              {mode === "video_sync" ? "VIDEO SYNC" : "MANUAL CLOCK"}
            </span>
          </div>
        )}

        {/* Stopwatch Main Digits Display */}
        <div className="flex items-baseline justify-center gap-1 px-2 py-1 select-text">
          <span
            style={{
              color: activeColorHex,
              textShadow: `0 0 20px ${hexToRgba(activeColorHex, 0.5)}`,
              fontFamily: stylePreset === "retro-lcd" || stylePreset === "giant-lab" ? "monospace" : "inherit",
            }}
            className="font-mono font-black tracking-tight leading-none text-[2.2em]"
          >
            {formattedTime.main}
          </span>
          {formattedTime.sub && (
            <span
              style={{
                color: activeColorHex,
                opacity: 0.85,
              }}
              className="font-mono font-bold text-[1.25em] leading-none tracking-tighter"
            >
              {formattedTime.sub}
            </span>
          )}
        </div>

        {/* Controller Action Buttons (Start/Pause, Lap, Reset, Zero Frame) */}
        <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-zinc-800/80 text-[0.7em] font-mono no-drag-stopwatch">
          {mode === "manual" ? (
            <button
              type="button"
              onClick={() => setIsManualRunning(!isManualRunning)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer active:scale-95 ${
                isManualRunning
                  ? "bg-amber-500 text-black hover:bg-amber-400 shadow-md"
                  : "bg-emerald-600 text-white hover:bg-emerald-500 shadow-md"
              }`}
            >
              {isManualRunning ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
              <span>{isManualRunning ? "Pause" : "Start"}</span>
            </button>
          ) : (
            <div className="flex items-center gap-1 text-[0.9em] text-zinc-400">
              <span className={`w-2 h-2 rounded-full ${isPlaying ? "bg-emerald-400 animate-pulse" : "bg-zinc-600"}`} />
              <span>{isPlaying ? "Tracking Video" : "Video Paused"}</span>
            </div>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleRecordLap}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 transition-colors cursor-pointer active:scale-95"
              title="Record Lap / Split Timestamp"
            >
              <Flag className="w-3 h-3 text-blue-400" />
              <span>Lap</span>
            </button>

            {mode === "video_sync" && (
              <button
                type="button"
                onClick={() => setZeroTimestamp(timestamp)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 hover:bg-blue-950/70 text-zinc-300 hover:text-blue-300 border border-zinc-800 hover:border-blue-600/60 transition-colors cursor-pointer active:scale-95"
                title="Set current video playback frame as Zero Point (T=00:00:00)"
              >
                <Zap className="w-3 h-3 text-amber-400" />
                <span>Zero Frame</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleResetStopwatch}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-red-300 border border-zinc-800 transition-colors cursor-pointer active:scale-95"
              title="Reset Stopwatch"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                isMenuOpen ? "bg-blue-600 text-white" : "bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800"
              }`}
              title="Stopwatch Customization Settings"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800 hover:bg-red-950/60 hover:border-red-800/60 transition-colors cursor-pointer"
              title="Close Stopwatch Overlay"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Laps List Drawer (Expandable) */}
        {showLaps && laps.length > 0 && (
          <div className="mt-2 pt-2 border-t border-zinc-800/80 text-[0.65em] font-mono no-drag-stopwatch max-h-36 overflow-y-auto pr-1">
            <div className="flex items-center justify-between pb-1 text-zinc-400 font-bold border-b border-zinc-850 mb-1">
              <span>LAPS & SPLITS ({laps.length})</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCopyLaps}
                  className="hover:text-white text-zinc-400 cursor-pointer flex items-center gap-1"
                  title="Copy all laps to clipboard"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedLaps ? "Copied!" : "Copy"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLaps([])}
                  className="hover:text-red-400 text-zinc-400 cursor-pointer ml-1"
                  title="Clear Laps"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div className="space-y-1">
              {laps.map((lap) => (
                <div
                  key={lap.id}
                  className="flex items-center justify-between gap-2 px-2 py-0.5 rounded bg-zinc-900/60 border border-zinc-850/60 text-zinc-300"
                >
                  <span className="font-bold text-amber-400">Lap {lap.lapNumber}</span>
                  <span className="text-white font-mono">{(lap.elapsedMs / 1000).toFixed(2)}s</span>
                  <span className="text-zinc-500 font-mono">+{((lap.splitMs || 0) / 1000).toFixed(2)}s</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Settings Popover Drawer */}
        {isMenuOpen && (
          <div className="mt-3 pt-3 border-t border-zinc-800/80 text-xs font-mono space-y-3 no-drag-stopwatch">
            {/* Scale / Sizing Slider */}
            <div>
              <div className="flex items-center justify-between text-zinc-400 text-[10px] mb-1">
                <span>Timer Size Scale:</span>
                <span className="font-bold text-white">{Math.round(scale * 100)}%</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setScale((s) => Math.max(0.6, s - 0.1))}
                  className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="range"
                  min="0.6"
                  max="3.5"
                  step="0.05"
                  value={scale}
                  onChange={(e) => setScale(parseFloat(e.target.value))}
                  className="flex-1 accent-amber-400 bg-zinc-800 rounded h-1.5"
                />
                <button
                  onClick={() => setScale((s) => Math.min(3.5, s + 0.1))}
                  className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Precision Options */}
            <div>
              <span className="text-zinc-400 text-[10px] block mb-1">Decimal Accuracy:</span>
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                {(
                  [
                    { id: "centiseconds", label: ".cc (1/100s)" },
                    { id: "milliseconds", label: ".ms (1000)" },
                    { id: "tenths", label: ".t (1/10)" },
                    { id: "seconds", label: "00s" },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setPrecision(p.id)}
                    className={`px-1.5 py-1 rounded border text-center transition-colors cursor-pointer ${
                      precision === p.id
                        ? "bg-amber-500/25 border-amber-400 text-amber-300 font-bold"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Style Presets */}
            <div>
              <span className="text-zinc-400 text-[10px] block mb-1">Visual Theme:</span>
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                {(
                  [
                    { id: "giant-lab", label: "Giant Lab" },
                    { id: "retro-lcd", label: "Retro LCD" },
                    { id: "cyber-neon", label: "Cyber Neon" },
                    { id: "scientific-dark", label: "Lab Dark" },
                    { id: "modern-minimal", label: "Minimal" },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    onClick={() => setStylePreset(st.id)}
                    className={`px-1.5 py-1 rounded border text-center transition-colors cursor-pointer ${
                      stylePreset === st.id
                        ? "bg-blue-600/30 border-blue-400 text-blue-300 font-bold"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Color Swatches */}
            <div>
              <span className="text-zinc-400 text-[10px] block mb-1">Accent Color:</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {COLOR_PRESETS.slice(0, 10).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setColorPreset(c.id);
                      setCustomColor(c.hex);
                    }}
                    style={{ backgroundColor: c.hex }}
                    className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                      colorPreset === c.id ? "scale-125 ring-2 ring-white border-white" : "border-zinc-800 hover:scale-110"
                    }`}
                    title={c.label}
                  />
                ))}
              </div>
            </div>

            {/* Bottom Bar with Close Button */}
            <div className="pt-2 mt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
              <span className="text-[10px] text-zinc-500 font-mono italic">
                Dismisses 3s after mouse leaves
              </span>
              <button
                type="button"
                onClick={() => setIsMenuOpen(false)}
                className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-900 text-zinc-200 hover:text-white rounded-lg text-xs font-mono font-medium border border-zinc-700 shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StopwatchHudOverlay;
