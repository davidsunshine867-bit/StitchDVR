import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronsLeft, ChevronsRight, Pause, Play } from "lucide-react";
import {
  getCachedMapThumbUrl,
  getDecodedMapImage,
  hasMapThumbFailed,
  isMapThumbReady,
  loadStoredMapThumbs,
} from "./mapThumbnailHelper";
import type { VideoFile } from "../types";
import type { FanoutMediaItem } from "./MapGroupFanoutOverlay";
import type { MapScreenThumbRect } from "./OfflineVectorMapCanvas";

/** The controls of an expanded map group: pause, countdown, arrows and the mini scrub bar. */

const PANEL_W = 332;
const PANEL_H = 54;
const PANEL_PAD = 6;
const STRIP_H = 17;
const READY_H = 3;
const BAR_H = STRIP_H + 1 + READY_H;
const CELL_W = 20;
const BUBBLE_W = 168;
const BUBBLE_H = 126;

/** Below the source thumbnail, or above it at the lower edge of the map. */
export function getCyclePanelRect(
  origin: MapScreenThumbRect,
  viewW: number,
  viewH: number,
): MapScreenThumbRect {
  const w = Math.min(PANEL_W, viewW - 16);
  const right = viewW - (viewW > 560 ? 66 : 8);
  const x = Math.max(8, Math.min(right - w, origin.x + origin.w / 2 - w / 2));
  const below = origin.y + origin.h + 9;
  const y = below + PANEL_H <= viewH - 8 ? below : Math.max(48, origin.y - PANEL_H - 14);
  return { key: "cycle-panel", x, y, w, h: PANEL_H };
}

/** "Auto-touring", the countdown in the space below the words, and the pause button. */
export const AutoTourControl: React.FC<{
  isShort: boolean;
  isPaused: boolean;
  onPausedChange: (paused: boolean) => void;
  progressRef: React.RefObject<HTMLDivElement | null>;
}> = ({ isShort, isPaused, onPausedChange, progressRef }) => (
  <span data-auto-tour className="flex items-center gap-1.5 whitespace-nowrap text-[10px] text-zinc-400">
    <span className="relative">
      {/* Both texts keep their room, so that the button stays under the mouse */}
      <span className="grid">
        <span className={`col-start-1 row-start-1 ${isPaused ? "invisible" : ""}`}>
          {isShort ? "Auto-touring" : "Auto-touring (hover card to pause)"}
        </span>
        <span className={`col-start-1 row-start-1 ${isPaused ? "" : "invisible"}`}>
          Paused
        </span>
      </span>
      <span className="absolute inset-x-0 -bottom-[2px] h-[2px] rounded-full bg-zinc-700 overflow-hidden">
        <div
          ref={progressRef}
          data-tour-progress
          className={`h-full w-full origin-left rounded-full ${isPaused ? "bg-zinc-500" : "bg-blue-700"}`}
          style={{ transform: "scaleX(0)" }}
        />
      </span>
    </span>
    <button
      type="button"
      onClick={() => onPausedChange(!isPaused)}
      className="p-0.5 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer"
      title={isPaused ? "Continue the auto-tour" : "Pause the auto-tour"}
    >
      {isPaused ? <Play className="w-3 h-3 fill-current text-emerald-400" /> : <Pause className="w-3 h-3 fill-current" />}
    </button>
  </span>
);

const isSettled = (item: FanoutMediaItem): boolean =>
  !item.video.file || hasMapThumbFailed(item.video) || isMapThumbReady(item.video);

/**
 * All items of the group side by side. A blue line below the pictures shows which thumbnails are
 * ready, and the white frame which ones are on the map.
 */
const MiniScrubBar: React.FC<{
  width: number;
  items: FanoutMediaItem[];
  windowStart: number;
  windowEnd: number;
  isBubbleBelow: boolean;
  onJump: (index: number) => void;
  onDraggingChange: (isDragging: boolean) => void;
}> = ({ width, items, windowStart, windowEnd, isBubbleBelow, onJump, onDraggingChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const total = items.length;

  const draw = useCallback((): boolean => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return true;
    const dpr = window.devicePixelRatio || 1;
    const pxW = Math.round(width * dpr);
    const pxH = Math.round(BAR_H * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#27272a";
    ctx.fillRect(0, 0, width, STRIP_H);
    ctx.fillStyle = "#3f3f46";
    ctx.fillRect(0, STRIP_H + 1, width, READY_H);

    let isComplete = true;
    // One picture stands for its neighbours too, as there is no room for all of them
    const cells = Math.max(1, Math.min(total, Math.floor(width / CELL_W)));
    const cellW = width / cells;
    const toLoad: VideoFile[] = [];
    for (let c = 0; c < cells; c++) {
      const first = Math.floor((c * total) / cells);
      const last = Math.max(first + 1, Math.floor(((c + 1) * total) / cells));
      let url: string | null = null;
      for (let i = first; i < last && !url; i++) url = getCachedMapThumbUrl(items[i].video);
      if (!url) {
        const stored = items.slice(first, last).find((it) => isMapThumbReady(it.video));
        if (stored) toLoad.push(stored.video);
        continue;
      }
      const img = getDecodedMapImage(url);
      if (!img) {
        isComplete = false;
        continue;
      }
      const scale = Math.max(cellW / img.naturalWidth, STRIP_H / img.naturalHeight);
      const sw = cellW / scale;
      const sh = STRIP_H / scale;
      ctx.drawImage(
        img,
        (img.naturalWidth - sw) / 2,
        (img.naturalHeight - sh) / 2,
        sw,
        sh,
        c * cellW,
        0,
        cellW - 0.5,
        STRIP_H,
      );
    }

    if (toLoad.length > 0) {
      isComplete = false;
      void loadStoredMapThumbs(toLoad);
    }

    ctx.fillStyle = "#2563eb";
    let runStart = -1;
    for (let i = 0; i <= total; i++) {
      const isReady = i < total && isSettled(items[i]);
      if (i < total && !isReady) isComplete = false;
      if (isReady && runStart < 0) runStart = i;
      if (!isReady && runStart >= 0) {
        ctx.fillRect((runStart / total) * width, STRIP_H + 1, ((i - runStart) / total) * width, READY_H);
        runStart = -1;
      }
    }

    // Sequential wraps around: then the frame is in two parts, at the end and at the beginning
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    const frame = (from: number, to: number) => {
      const x = (from / total) * width;
      ctx.strokeRect(x + 0.75, 0.75, Math.max(3, ((to - from) / total) * width - 1.5), STRIP_H - 1.5);
    };
    if (windowStart < 0) {
      frame(total + windowStart, total);
      frame(0, windowEnd);
    } else {
      frame(windowStart, windowEnd);
    }
    return isComplete;
  }, [items, total, width, windowStart, windowEnd]);

  // The thumbnails arrive from several places, so the bar looks for new ones until it is complete
  useEffect(() => {
    if (draw()) return;
    const timer = window.setInterval(() => {
      if (draw()) window.clearInterval(timer);
    }, total > 5000 ? 1000 : 250);
    return () => window.clearInterval(timer);
  }, [draw, total]);

  const indexAt = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total - 1, Math.floor(((e.clientX - box.left) / Math.max(1, box.width)) * total)));
  };
  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    onDraggingChange(false);
  };

  const pointedItem = pointed !== null ? items[pointed] : undefined;
  const pointedUrl = pointedItem ? getCachedMapThumbUrl(pointedItem.video) : null;
  const [, setLoadedTick] = useState(0);
  useEffect(() => {
    const video = pointed !== null ? items[pointed]?.video : undefined;
    if (!video || getCachedMapThumbUrl(video) || !isMapThumbReady(video)) return;
    void loadStoredMapThumbs([video]).then(() => setLoadedTick((n) => n + 1));
  }, [pointed, items]);
  const bubbleLeft =
    pointed !== null
      ? Math.max(0, Math.min(width - BUBBLE_W, ((pointed + 0.5) / total) * width - BUBBLE_W / 2))
      : 0;

  return (
    <div className="relative" style={{ width, height: BAR_H }}>
      <canvas
        ref={canvasRef}
        data-mini-scrub
        className="block cursor-pointer touch-none"
        style={{ width, height: BAR_H }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          onDraggingChange(true);
          onJump(indexAt(e));
        }}
        onPointerMove={(e) => {
          const index = indexAt(e);
          setPointed(index);
          if (e.currentTarget.hasPointerCapture(e.pointerId)) onJump(index);
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => setPointed(null)}
      />
      {pointedItem && (
        <div
          data-mini-scrub-bubble
          className="absolute pointer-events-none rounded-md overflow-hidden bg-zinc-950 border border-zinc-500 shadow-[0_8px_24px_rgba(0,0,0,0.9)] flex flex-col"
          style={{
            left: bubbleLeft,
            top: isBubbleBelow ? PANEL_H : -BUBBLE_H - 30,
            width: BUBBLE_W,
            height: BUBBLE_H,
          }}
        >
          {pointedUrl ? (
            <img src={pointedUrl} alt="" className="flex-1 min-h-0 w-full object-cover" />
          ) : (
            <span className="flex-1 flex items-center justify-center text-[10px] text-zinc-500">
              {hasMapThumbFailed(pointedItem.video) ? "No picture" : "Not made yet"}
            </span>
          )}
          <span className="px-1.5 py-0.5 text-[9.5px] font-mono text-zinc-300 text-center whitespace-nowrap">
            {(pointed! + 1).toLocaleString()} / {total.toLocaleString()}
            {pointedItem.timestampMs > 0 && (
              <span className="block text-zinc-400">{new Date(pointedItem.timestampMs).toLocaleDateString()}</span>
            )}
          </span>
        </div>
      )}
    </div>
  );
};

const HOLD_DELAY_MS = 500;

/**
 * Piecewise-linear page scroll rate (pages/sec) while holding << or >>:
 * - 0.5s: 1 p/s
 * - 1.0s: 2 p/s
 * - 5.0s: 5 p/s
 * - 10.0s: 8 p/s
 * - 15.0s+: 12 p/s (max)
 */
function getPageScrollRate(heldSec: number): number {
  if (heldSec <= 0.5) return 1;
  if (heldSec <= 1) return 1 + ((heldSec - 0.5) / 0.5) * 1;
  if (heldSec <= 5) return 2 + ((heldSec - 1) / 4) * 3;
  if (heldSec <= 10) return 5 + ((heldSec - 5) / 5) * 3;
  if (heldSec <= 15) return 8 + ((heldSec - 10) / 5) * 4;
  return 12;
}

export const GroupCyclePanel: React.FC<{
  rect: MapScreenThumbRect;
  originRect: MapScreenThumbRect;
  items: FanoutMediaItem[];
  windowStart: number;
  windowEnd: number;
  accentHex: string;
  onTurn: (direction: 1 | -1) => void;
  onJump: (index: number) => void;
  /** True while the mouse is here, so that the tour doesn't move on in the meantime. */
  onHoldChange: (isHeld: boolean) => void;
}> = ({ rect, originRect, items, windowStart, windowEnd, accentHex, onTurn, onJump, onHoldChange }) => {
  const [isInside, setIsInside] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isArrowHolding, setIsArrowHolding] = useState(false);
  const isHeld = isInside || isDragging || isArrowHolding;
  useEffect(() => {
    onHoldChange(isHeld);
  }, [isHeld, onHoldChange]);

  const onTurnRef = useRef(onTurn);
  onTurnRef.current = onTurn;
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef(0);
  const holdDirRef = useRef<1 | -1 | null>(null);
  const ignoreNextClickRef = useRef(false);

  const stopHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdDirRef.current !== null) {
      holdDirRef.current = null;
      setIsArrowHolding(false);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("blur", stopHold);
    return () => {
      window.removeEventListener("blur", stopHold);
      stopHold();
    };
  }, [stopHold]);

  const startHold = useCallback(
    (direction: 1 | -1, e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      e.stopPropagation();
      stopHold();
      ignoreNextClickRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      holdDirRef.current = direction;
      holdStartRef.current = performance.now();
      setIsArrowHolding(true);
      onTurnRef.current(direction);

      const scheduleNext = (delayMs: number) => {
        holdTimerRef.current = window.setTimeout(() => {
          holdTimerRef.current = null;
          if (holdDirRef.current !== direction) return;
          onTurnRef.current(direction);
          const heldSec = (performance.now() - holdStartRef.current) / 1000;
          const rate = getPageScrollRate(heldSec);
          scheduleNext(Math.max(16, Math.round(1000 / rate)));
        }, delayMs);
      };

      scheduleNext(HOLD_DELAY_MS);
    },
    [stopHold],
  );

  const endHold = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      stopHold();
    },
    [stopHold],
  );

  const handleArrowClick = useCallback((direction: 1 | -1) => {
    if (ignoreNextClickRef.current) {
      ignoreNextClickRef.current = false;
      return;
    }
    onTurnRef.current(direction);
  }, []);

  const total = items.length;
  const totalText = useMemo(() => total.toLocaleString(), [total]);
  const arrowClass =
    "p-0.5 rounded-full text-zinc-200 hover:text-white hover:bg-zinc-700 cursor-pointer active:scale-90 touch-none";

  return (
    <div
      data-cycle-panel
      className="absolute z-[31] pointer-events-auto rounded-lg bg-zinc-950/95 shadow-[0_6px_18px_rgba(0,0,0,0.85)] flex flex-col items-center justify-between select-none"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        padding: `3px ${PANEL_PAD - 1}px ${PANEL_PAD - 1}px`,
        border: `1px solid ${accentHex}`,
      }}
      onMouseEnter={() => setIsInside(true)}
      onMouseLeave={() => setIsInside(false)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold whitespace-nowrap" style={{ color: accentHex }}>
        <button
          type="button"
          className={arrowClass}
          onPointerDown={(e) => startHold(-1, e)}
          onPointerUp={endHold}
          onPointerCancel={endHold}
          onLostPointerCapture={stopHold}
          onClick={() => handleArrowClick(-1)}
          title="Previous thumbnails (hold to scroll faster)"
        >
          <ChevronsLeft className="w-4 h-4" />
        </button>
        <span className="tabular-nums text-center" style={{ minWidth: `${totalText.length * 2 + 10}ch` }}>
          {windowEnd.toLocaleString()} / {totalText} cycling
        </span>
        <button
          type="button"
          className={arrowClass}
          onPointerDown={(e) => startHold(1, e)}
          onPointerUp={endHold}
          onPointerCancel={endHold}
          onLostPointerCapture={stopHold}
          onClick={() => handleArrowClick(1)}
          title="Next thumbnails (hold to scroll faster)"
        >
          <ChevronsRight className="w-4 h-4" />
        </button>
      </div>
      <MiniScrubBar
        width={rect.w - PANEL_PAD * 2}
        items={items}
        windowStart={windowStart}
        windowEnd={windowEnd}
        isBubbleBelow={rect.y < originRect.y}
        onJump={onJump}
        onDraggingChange={setIsDragging}
      />
    </div>
  );
};
