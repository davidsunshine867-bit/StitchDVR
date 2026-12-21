import React, { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { buildCaptionStyleProps } from "./cueStore";
import { formatCompactTimestamp } from "./parsers";
import type {
  SubtitleCue,
  SubtitleDisplayMode,
  SubtitlePositionOverride,
  SubtitleStyleConfig,
} from "./types";

interface SubtitleOverlayProps {
  activeCues: SubtitleCue[];
  chatLogCues: SubtitleCue[];
  displayMode: SubtitleDisplayMode;
  mediaTimeSec: number;
  style: SubtitleStyleConfig;
  positionOverride: SubtitlePositionOverride | null;
  showSnapGuides: boolean;
  isLocked: boolean;
  onChangePositionOverride: (next: SubtitlePositionOverride) => void;
  onResetPositionOverride: () => void;
}

function resolveCueAnchor(
  cue: SubtitleCue | undefined,
  mediaTimeSec: number,
  override: SubtitlePositionOverride | null,
): {
  xPct: number;
  yPct: number;
  align: "left" | "center" | "right";
  transformX: string;
  transformY: string;
} {
  if (override) {
    return {
      xPct: override.xPct,
      yPct: override.yPct,
      align: "center",
      transformX: "-50%",
      transformY: override.yPct > 65 ? "-100%" : override.yPct < 35 ? "0%" : "-50%",
    };
  }

  const pos = cue?.position;
  if (!pos || !cue) {
    return {
      xPct: 50,
      yPct: 88,
      align: "center",
      transformX: "-50%",
      transformY: "-100%",
    };
  }

  // ASS/SSA \move interpolation
  if (pos.posXPct !== undefined && pos.posYPct !== undefined) {
    let x = pos.posXPct;
    let y = pos.posYPct;
    if (pos.moveToXPct !== undefined && pos.moveToYPct !== undefined) {
      const dur = Math.max(0.05, cue.endSec - cue.startSec);
      const t = Math.max(0, Math.min(1, (mediaTimeSec - cue.startSec) / dur));
      x = pos.posXPct + (pos.moveToXPct - pos.posXPct) * t;
      y = pos.posYPct + (pos.moveToYPct - pos.posYPct) * t;
    }
    const an = pos.assAn ?? 2;
    const tx = an === 1 || an === 4 || an === 7 ? "0%" : an === 3 || an === 6 || an === 9 ? "-100%" : "-50%";
    const ty = an >= 7 ? "0%" : an >= 4 ? "-50%" : "-100%";
    return {
      xPct: Math.max(3, Math.min(97, x)),
      yPct: Math.max(3, Math.min(97, y)),
      align: pos.align || "center",
      transformX: tx,
      transformY: ty,
    };
  }

  // WebVTT line / position / align
  const xPct = pos.positionPct ?? (pos.align === "left" ? 8 : pos.align === "right" ? 92 : 50);
  const yPct = pos.linePct ?? 88;
  const align = pos.align || "center";
  const tx = align === "left" ? "0%" : align === "right" ? "-100%" : "-50%";
  const ty = yPct > 65 ? "-100%" : yPct < 35 ? "0%" : "-50%";
  return {
    xPct: Math.max(3, Math.min(97, xPct)),
    yPct: Math.max(3, Math.min(97, yPct)),
    align,
    transformX: tx,
    transformY: ty,
  };
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  activeCues,
  chatLogCues,
  displayMode,
  mediaTimeSec,
  style,
  positionOverride,
  showSnapGuides,
  isLocked,
  onChangePositionOverride,
  onResetPositionOverride,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startClientX: number;
    startClientY: number;
    startXPct: number;
    startYPct: number;
    liveXPct: number;
    liveYPct: number;
  }>({
    dragging: false,
    startClientX: 0,
    startClientY: 0,
    startXPct: 50,
    startYPct: 88,
    liveXPct: 50,
    liveYPct: 88,
  });

  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [snapGuideX, setSnapGuideX] = useState(false);
  const [snapGuideY, setSnapGuideY] = useState(false);
  const [liveScale, setLiveScale] = useState<number>(positionOverride?.scale ?? 1);
  const liveScaleRef = useRef<number>(positionOverride?.scale ?? 1);
  const wheelPersistTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const s = positionOverride?.scale ?? 1;
    liveScaleRef.current = s;
    setLiveScale(s);
  }, [positionOverride?.scale]);

  useEffect(() => {
    if (displayMode === "chatlog" && style.chatAutoScroll && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [displayMode, chatLogCues.length, style.chatAutoScroll]);

  useEffect(() => {
    return () => {
      if (wheelPersistTimerRef.current !== null) {
        window.clearTimeout(wheelPersistTimerRef.current);
      }
    };
  }, []);

  if (displayMode === "detached") return null;

  const isChatMode = displayMode === "chatlog";
  const hasVisibleCues = isChatMode ? chatLogCues.length > 0 : activeCues.length > 0;
  if (!hasVisibleCues) return null;

  const primaryCue = isChatMode ? chatLogCues[chatLogCues.length - 1] : activeCues[activeCues.length - 1];
  const anchor = resolveCueAnchor(primaryCue, mediaTimeSec, positionOverride);
  const { boxStyle, textStyle } = buildCaptionStyleProps(style, liveScale);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLocked || e.button !== 0) return;
    // Let reset button clicks pass through cleanly
    if ((e.target as HTMLElement).closest("[data-cc-reset='true']")) return;
    const stage = stageRef.current;
    if (!stage) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      dragging: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXPct: anchor.xPct,
      startYPct: anchor.yPct,
      liveXPct: anchor.xPct,
      liveYPct: anchor.yPct,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds.dragging || !stageRef.current || !boxRef.current) return;
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxPct = ((e.clientX - ds.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - ds.startClientY) / rect.height) * 100;
    let nextX = Math.max(5, Math.min(95, ds.startXPct + dxPct));
    let nextY = Math.max(6, Math.min(95, ds.startYPct + dyPct));

    // Gentle magnetic snap guides near horizontal center (50%) and bottom safe zone (88%) / top (12%)
    let snappedX = false;
    let snappedY = false;
    if (showSnapGuides) {
      if (Math.abs(nextX - 50) <= 2.2) {
        nextX = 50;
        snappedX = true;
      }
      if (Math.abs(nextY - 88) <= 2.2) {
        nextY = 88;
        snappedY = true;
      } else if (Math.abs(nextY - 50) <= 2.0) {
        nextY = 50;
        snappedY = true;
      } else if (Math.abs(nextY - 12) <= 2.2) {
        nextY = 12;
        snappedY = true;
      }
      if (snappedY) {
        stageRef.current.style.setProperty("--cc-guide-y", `${nextY}%`);
      }
    }
    setSnapGuideX(snappedX);
    setSnapGuideY(snappedY);

    ds.liveXPct = nextX;
    ds.liveYPct = nextY;
    // Update DOM position via CSS vars for zero React re-render overhead during drag
    boxRef.current.style.setProperty("--cc-x", `${nextX.toFixed(2)}%`);
    boxRef.current.style.setProperty("--cc-y", `${nextY.toFixed(2)}%`);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds.dragging) return;
    e.stopPropagation();
    ds.dragging = false;
    setIsDragging(false);
    setSnapGuideX(false);
    setSnapGuideY(false);
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore release errors
    }
    onChangePositionOverride({
      xPct: Math.round(ds.liveXPct * 10) / 10,
      yPct: Math.round(ds.liveYPct * 10) / 10,
      scale: Math.round(liveScaleRef.current * 100) / 100,
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isLocked) return;
    // Only capture wheel events while hovering the caption box
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    const nextScale = Math.max(0.5, Math.min(3.0, Math.round((liveScaleRef.current + delta) * 100) / 100));
    liveScaleRef.current = nextScale;
    setLiveScale(nextScale);
    if (wheelPersistTimerRef.current !== null) {
      window.clearTimeout(wheelPersistTimerRef.current);
    }
    wheelPersistTimerRef.current = window.setTimeout(() => {
      wheelPersistTimerRef.current = null;
      onChangePositionOverride({
        xPct: Math.round((positionOverride?.xPct ?? anchor.xPct) * 10) / 10,
        yPct: Math.round((positionOverride?.yPct ?? anchor.yPct) * 10) / 10,
        scale: nextScale,
      });
    }, 140);
  };

  return (
    <div
      ref={stageRef}
      className="absolute inset-0 pointer-events-none overflow-hidden select-none"
      style={{ zIndex: 22 }}
    >
      {/* Magnetic Snap Guides during Drag */}
      {isDragging && showSnapGuides && (
        <>
          {snapGuideX && (
            <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-px bg-cyan-400/75 shadow-[0_0_8px_rgba(34,211,238,0.8)] pointer-events-none" />
          )}
          {snapGuideY && (
            <div
              className="absolute left-0 right-0 h-px bg-cyan-400/75 shadow-[0_0_8px_rgba(34,211,238,0.8)] pointer-events-none"
              style={{ top: "var(--cc-guide-y, 88%)" }}
            />
          )}
        </>
      )}

      {/* Draggable & Wheel-Scalable Caption Box */}
      <div
        ref={boxRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`absolute flex flex-col ${
          isLocked
            ? "pointer-events-none"
            : isDragging
              ? "pointer-events-auto cursor-grabbing ring-1 ring-cyan-400/80"
              : "pointer-events-auto cursor-grab hover:ring-1 hover:ring-white/30"
        }`}
        style={
          {
            "--cc-x": `${anchor.xPct}%`,
            "--cc-y": `${anchor.yPct}%`,
            left: "var(--cc-x)",
            top: "var(--cc-y)",
            transform: `translate(${anchor.transformX}, ${anchor.transformY})`,
            textAlign: anchor.align,
            maxWidth: `${style.maxWidthPct}%`,
            width: isChatMode ? `${Math.min(style.maxWidthPct, 68)}%` : "max-content",
            borderRadius: `${style.bgBorderRadius}px`,
            zIndex: 23,
          } as React.CSSProperties
        }
        title={isLocked ? undefined : "Drag to reposition • Scroll wheel to resize captions"}
      >
        {/* Subtle hover toolbar for Reset Position & Scale readout */}
        {!isLocked && (isHovered || isDragging) && (
          <div className="absolute -top-6 right-0 flex items-center gap-1 bg-zinc-950/90 border border-zinc-700/80 rounded-md px-1.5 py-0.5 text-[10px] font-mono text-zinc-200 shadow-lg pointer-events-auto">
            <span className="tabular-nums text-cyan-300">{Math.round(liveScale * 100)}%</span>
            {positionOverride && (
              <button
                type="button"
                data-cc-reset="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onResetPositionOverride();
                }}
                className="flex items-center gap-0.5 text-zinc-300 hover:text-white cursor-pointer pl-1 border-l border-zinc-700"
                title="Reset caption position & scale"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        )}

        {isChatMode ? (
          <div
            ref={chatScrollRef}
            className="flex flex-col gap-1.5 overflow-hidden"
            style={boxStyle}
          >
            {chatLogCues.map((cue, idx) => {
              const isLatest = idx === chatLogCues.length - 1;
              const ageFactor = isLatest
                ? 1
                : Math.max(0.45, 1 - (chatLogCues.length - 1 - idx) * 0.14);
              return (
                <div
                  key={cue.id}
                  className="flex items-baseline gap-2 transition-all"
                  style={{
                    opacity: ageFactor,
                    transitionDuration: `${Math.max(80, style.edgeFadeMs)}ms`,
                  }}
                >
                  {style.chatShowTimestamps && (
                    <span className="text-[11px] font-mono text-cyan-300/90 shrink-0 tabular-nums">
                      [{formatCompactTimestamp(cue.startSec)}]
                    </span>
                  )}
                  <div style={{ ...textStyle, fontSize: `${Math.max(11, style.fontSizePx * liveScale * (isLatest ? 1 : 0.88)).toFixed(1)}px` }}>
                    {style.chatShowSpeakers && cue.speaker && (
                      <span className="font-bold text-amber-300 mr-1.5">
                        {cue.speaker}:
                      </span>
                    )}
                    <span>{cue.text}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-1 items-center" style={boxStyle}>
            {activeCues.map((cue) => (
              <div key={cue.id} style={textStyle}>
                {cue.speaker && (
                  <span className="font-bold text-amber-300 mr-1.5">
                    {cue.speaker}:
                  </span>
                )}
                <span>{cue.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
