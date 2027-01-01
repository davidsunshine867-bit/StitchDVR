import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Palette, RotateCcw } from "lucide-react";
import type { OverlayBounds } from "../components/DateTimeHudOverlay";
import {
  buildChatLogBoxStyle,
  buildChatLogLineStyle,
  buildCoverStyle,
  clampCaptionScale,
  getCaptionScriptProps,
  hexToRgba,
} from "./cueStore";
import { useVideoLayerClean } from "../cleanVideoLayer";
import { formatCompactTimestamp } from "./parsers";
import type {
  ChatLogLineEntry,
  SubtitleCue,
  SubtitleOverlayScrollDirection,
  SubtitlePositionOverride,
  SubtitleStyleConfig,
} from "./types";

interface SubtitleOverlayProps {
  entries: ChatLogLineEntry[];
  chatScrollDirection?: SubtitleOverlayScrollDirection;
  /** Set when the track is Chinese, so its characters get a matching font */
  textScript?: "zh-Hant" | "zh-Hans" | null;
  mediaTimeSec: number;
  style: SubtitleStyleConfig;
  positionOverride: SubtitlePositionOverride | null;
  showSnapGuides: boolean;
  isLocked: boolean;
  onChangePositionOverride: (next: SubtitlePositionOverride) => void;
  onResetPositionOverride: () => void;
  onOpenStyleEditor?: () => void;
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
}

type InteractionMode = "drag" | "resize-left" | "resize-right";

interface ActiveInteraction {
  mode: InteractionMode;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startLeftPx: number;
  startTopPx: number;
  startWidthPx: number;
  startHeightPx: number;
  liveCenterXPct: number;
  liveTopYPct: number;
  liveWidthPct: number | undefined;
}

/** Keeps the box inside the video. A box larger than the video can be moved until its far edge shows. */
const keepOnStage = (pos: number, size: number, stage: number) =>
  Math.max(Math.min(0, stage - size), Math.min(Math.max(0, stage - size), pos));

const MIN_WIDTH_PCT = 16;
const MAX_WIDTH_PCT = 98;

function resolveCueAnchor(
  cue: SubtitleCue | undefined,
  mediaTimeSec: number,
  override: SubtitlePositionOverride | null,
  topAnchoredDefault = false,
  movesUp = false,
  autoHide = false,
): {
  xPct: number;
  yPct: number;
  align: "left" | "center" | "right";
  transformX: string;
  transformY: string;
  isEdgeAnchored: boolean;
} {
  if (override) {
    if (override.anchorMode === "edge") {
      // Lines that move up grow from the bottom edge, so the newest line stays where the box was put
      if (movesUp && override.bottomPct !== undefined) {
        return {
          xPct: Math.max(0, Math.min(100, override.xPct)),
          yPct: override.bottomPct,
          align: "center",
          transformX: "-50%",
          transformY: "-100%",
          isEdgeAnchored: true,
        };
      }
      return {
        xPct: Math.max(0, Math.min(100, override.xPct)),
        yPct: override.yPct,
        align: "center",
        transformX: "-50%",
        transformY: "0%",
        isEdgeAnchored: true,
      };
    }
    if (topAnchoredDefault) {
      return {
        xPct: Math.max(0, Math.min(100, override.xPct)),
        yPct: override.yPct,
        align: "center",
        transformX: "-50%",
        transformY: "0%",
        isEdgeAnchored: true,
      };
    }
    if (movesUp && autoHide) {
      return {
        xPct: Math.max(0, Math.min(100, override.xPct)),
        yPct: override.bottomPct ?? override.yPct,
        align: "center",
        transformX: "-50%",
        transformY: "-100%",
        isEdgeAnchored: true,
      };
    }
    return {
      xPct: override.xPct,
      yPct: override.yPct,
      align: "center",
      transformX: "-50%",
      transformY: override.yPct > 65 ? "-100%" : override.yPct < 35 ? "0%" : "-50%",
      isEdgeAnchored: false,
    };
  }

  const pos = cue?.position;
  if (!pos || !cue) {
    if (topAnchoredDefault) {
      // Scroll Down mode anchors the top edge so newest text pops up at the exact same spot
      // and never jumps downward when an older line underneath exits.
      return {
        xPct: 50,
        yPct: 78,
        align: "center",
        transformX: "-50%",
        transformY: "0%",
        isEdgeAnchored: true,
      };
    }
    return {
      xPct: 50,
      yPct: 88,
      align: "center",
      transformX: "-50%",
      transformY: "-100%",
      isEdgeAnchored: false,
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
      xPct: Math.max(0, Math.min(100, x)),
      yPct: Math.max(0, Math.min(100, y)),
      align: pos.align || "center",
      transformX: tx,
      transformY: ty,
      isEdgeAnchored: false,
    };
  }

  // WebVTT line / position / align
  const xPct = pos.positionPct ?? (pos.align === "left" ? 8 : pos.align === "right" ? 92 : 50);
  const yPct = pos.linePct ?? 88;
  const align = pos.align || "center";
  const tx = align === "left" ? "0%" : align === "right" ? "-100%" : "-50%";
  const ty = yPct > 65 ? "-100%" : yPct < 35 ? "0%" : "-50%";
  return {
    xPct: Math.max(0, Math.min(100, xPct)),
    yPct: Math.max(0, Math.min(100, yPct)),
    align,
    transformX: tx,
    transformY: ty,
    isEdgeAnchored: false,
  };
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  entries,
  chatScrollDirection = "scroll-up",
  textScript,
  mediaTimeSec,
  style: savedStyle,
  positionOverride: savedOverride,
  showSnapGuides,
  isLocked,
  onChangePositionOverride,
  onResetPositionOverride,
  onOpenStyleEditor,
  onBoundsChange,
}) => {
  // An override that only holds a size leaves the box at its default place
  const positionOverride = savedOverride?.auto ? null : savedOverride;
  const scriptProps = getCaptionScriptProps(textScript, savedStyle.fontFamily);
  const style = useMemo(
    () => ({ ...savedStyle, fontFamily: scriptProps.fontFamily }),
    [savedStyle, scriptProps.fontFamily],
  );
  const stageRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const currentLineRef = useRef<HTMLDivElement | null>(null);
  const lastCurrentLayoutRef = useRef<{
    currentCueId: string;
    contextKey: string;
    topPx: number;
    leftPx: number;
    stageW: number;
    stageH: number;
  } | null>(null);
  const interactionRef = useRef<ActiveInteraction | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const [interactionMode, setInteractionMode] = useState<InteractionMode | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [snapGuideX, setSnapGuideX] = useState(false);
  const [snapGuideY, setSnapGuideY] = useState(false);
  const [toolbarBelow, setToolbarBelow] = useState(false);
  const [liveScale, setLiveScale] = useState<number>(savedOverride?.scale ?? 1);
  const [liveWidthPct, setLiveWidthPct] = useState<number | undefined>(positionOverride?.widthPct);
  const liveScaleRef = useRef<number>(savedOverride?.scale ?? 1);
  const liveWidthPctRef = useRef<number | undefined>(positionOverride?.widthPct);
  const wheelPersistTimerRef = useRef<number | null>(null);
  const boundsRafRef = useRef<number | null>(null);

  const onChangePositionOverrideRef = useRef(onChangePositionOverride);
  onChangePositionOverrideRef.current = onChangePositionOverride;
  const onBoundsChangeRef = useRef(onBoundsChange);
  onBoundsChangeRef.current = onBoundsChange;
  const positionOverrideRef = useRef(positionOverride);
  positionOverrideRef.current = positionOverride;
  const showSnapGuidesRef = useRef(showSnapGuides);
  showSnapGuidesRef.current = showSnapGuides;
  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;

  const movesUp = chatScrollDirection === "scroll-up";
  const movesUpRef = useRef(movesUp);
  movesUpRef.current = movesUp;
  const hasVisibleCues = entries.length > 0;
  const currentEntry = entries.find((e) => e.role === "current");
  const currentCueId = currentEntry?.cue.id ?? null;
  const primaryCue = (currentEntry || entries[entries.length - 1])?.cue;
  const anchor = resolveCueAnchor(
    primaryCue,
    mediaTimeSec,
    positionOverride,
    // Lines come and go here, so the newest one on top must not move with them
    !movesUp && style.chatAutoHide,
    movesUp,
    style.chatAutoHide,
  );
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const currentCueIdRef = useRef(currentCueId);
  currentCueIdRef.current = currentCueId;
  const layoutContextKey = useMemo(
    () =>
      JSON.stringify([
        movesUp,
        positionOverride?.xPct ?? null,
        positionOverride?.yPct ?? null,
        positionOverride?.bottomPct ?? null,
        positionOverride?.anchorMode ?? null,
        liveWidthPct ?? null,
        liveScale,
        style.fontFamily,
        style.fontSizePx,
        style.lineHeight,
        style.maxWidthPct,
        style.chatFitWidth,
        style.chatAlign,
        style.chatPaddingX,
        style.chatPaddingY,
        style.chatLineGapPx,
        style.chatHistorySizeScale,
        style.chatCurrentSizeScale,
        style.chatFutureSizeScale,
        style.chatShowTimestamps,
        style.chatShowSpeakers,
      ]),
    [
      movesUp,
      positionOverride?.xPct,
      positionOverride?.yPct,
      positionOverride?.bottomPct,
      positionOverride?.anchorMode,
      liveWidthPct,
      liveScale,
      style.fontFamily,
      style.fontSizePx,
      style.lineHeight,
      style.maxWidthPct,
      style.chatFitWidth,
      style.chatAlign,
      style.chatPaddingX,
      style.chatPaddingY,
      style.chatLineGapPx,
      style.chatHistorySizeScale,
      style.chatCurrentSizeScale,
      style.chatFutureSizeScale,
      style.chatShowTimestamps,
      style.chatShowSpeakers,
    ],
  );
  const layoutContextKeyRef = useRef(layoutContextKey);
  layoutContextKeyRef.current = layoutContextKey;

  useEffect(() => {
    const s = savedOverride?.scale ?? 1;
    liveScaleRef.current = s;
    setLiveScale(s);
  }, [savedOverride?.scale]);

  useEffect(() => {
    liveWidthPctRef.current = positionOverride?.widthPct;
    setLiveWidthPct(positionOverride?.widthPct);
  }, [positionOverride?.widthPct]);

  const reportBoundsNow = useCallback(() => {
    const cb = onBoundsChangeRef.current;
    if (!cb) return;
    const stage = stageRef.current;
    const box = boxRef.current;
    if (!stage || !box || !hasVisibleCues) {
      cb(null);
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0 || boxRect.width <= 0 || boxRect.height <= 0) {
      cb(null);
      return;
    }
    const topPx = boxRect.top - stageRect.top;
    const leftPx = boxRect.left - stageRect.left;
    const bottomPx = topPx + boxRect.height;
    const rightPx = Math.max(0, stageRect.width - (leftPx + boxRect.width));
    const isRightSide = leftPx + boxRect.width / 2 > stageRect.width / 2;
    setToolbarBelow(topPx < 30);
    cb({
      isOpen: true,
      top: Math.max(0, topPx),
      bottom: Math.max(0, bottomPx),
      left: Math.max(0, leftPx),
      right: rightPx,
      isRightSide,
    });
  }, [hasVisibleCues]);

  const scheduleBoundsReport = useCallback(() => {
    if (boundsRafRef.current !== null) return;
    boundsRafRef.current = window.requestAnimationFrame(() => {
      boundsRafRef.current = null;
      reportBoundsNow();
    });
  }, [reportBoundsNow]);

  // Keeps an edge-anchored box inside the video, whatever the length and size of its text
  const placeBox = () => {
    const stage = stageRef.current;
    const box = boxRef.current;
    if (!stage || !box || !anchor.isEdgeAnchored || interactionRef.current) return;
    const stageRect = stage.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;
    const desiredLeftPx = (anchor.xPct / 100) * stageRect.width - boxRect.width / 2;
    const growsUp = anchor.transformY === "-100%";
    const desiredTopPx = (anchor.yPct / 100) * stageRect.height - (growsUp ? boxRect.height : 0);
    const clampedLeftPx = keepOnStage(desiredLeftPx, boxRect.width, stageRect.width);
    const clampedTopPx = keepOnStage(desiredTopPx, boxRect.height, stageRect.height);
    const clampedCenterXPct = ((clampedLeftPx + boxRect.width / 2) / stageRect.width) * 100;
    const clampedYPct = ((clampedTopPx + (growsUp ? boxRect.height : 0)) / stageRect.height) * 100;
    box.style.setProperty("--cc-x", `${clampedCenterXPct.toFixed(3)}%`);
    box.style.setProperty("--cc-y", `${clampedYPct.toFixed(3)}%`);
    // A drag switches the box to its top edge directly in the DOM, so put the right edge back here
    box.style.transform = `translate(${anchor.transformX}, ${anchor.transformY})`;

    // Boxes placed before this direction existed only know their top edge
    if (movesUp && positionOverride?.anchorMode === "edge" && positionOverride.bottomPct === undefined) {
      onChangePositionOverrideRef.current({
        ...positionOverride,
        bottomPct: Math.round(((clampedTopPx + boxRect.height) / stageRect.height) * 1000) / 10,
      });
    }
  };
  const placeBoxRef = useRef(placeBox);
  placeBoxRef.current = placeBox;

  // Keeps the active current line pinned at its exact pixel position while that same cue stays on screen
  // (e.g. when a history line expires above/below it, or stage-edge clamping changes, or fitWidth shrinks).
  const pinCurrentLinePosition = () => {
    const stage = stageRef.current;
    const box = boxRef.current;
    const lineEl = currentLineRef.current;
    const cueId = currentCueIdRef.current;
    if (!stage || !box || !lineEl || !cueId || interactionRef.current) {
      if (!cueId || interactionRef.current) {
        lastCurrentLayoutRef.current = null;
      }
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const lineRect = lineEl.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0 || lineRect.height <= 0) return;

    const curTopPx = lineRect.top - stageRect.top;
    const curLeftPx = lineRect.left - stageRect.left;
    const ctxKey = layoutContextKeyRef.current;
    const prev = lastCurrentLayoutRef.current;

    if (
      prev &&
      prev.currentCueId === cueId &&
      prev.contextKey === ctxKey &&
      Math.abs(prev.stageW - stageRect.width) < 1 &&
      Math.abs(prev.stageH - stageRect.height) < 1
    ) {
      const dyPx = prev.topPx - curTopPx;
      const dxPx = prev.leftPx - curLeftPx;
      if (Math.abs(dyPx) > 0.25 || Math.abs(dxPx) > 0.25) {
        const curBoxLeftPx = boxRect.left - stageRect.left;
        const curBoxTopPx = boxRect.top - stageRect.top;
        const nextBoxLeftPx = curBoxLeftPx + dxPx;
        const nextBoxTopPx = curBoxTopPx + dyPx;
        const growsUp = anchorRef.current.transformY === "-100%";
        const nextCenterXPct = ((nextBoxLeftPx + boxRect.width / 2) / stageRect.width) * 100;
        const nextAnchorYPct =
          ((nextBoxTopPx + (growsUp ? boxRect.height : 0)) / stageRect.height) * 100;
        box.style.setProperty("--cc-x", `${nextCenterXPct.toFixed(3)}%`);
        box.style.setProperty("--cc-y", `${nextAnchorYPct.toFixed(3)}%`);
        return;
      }
    }

    lastCurrentLayoutRef.current = {
      currentCueId: cueId,
      contextKey: ctxKey,
      topPx: curTopPx,
      leftPx: curLeftPx,
      stageW: stageRect.width,
      stageH: stageRect.height,
    };
  };
  const pinCurrentLinePositionRef = useRef(pinCurrentLinePosition);
  pinCurrentLinePositionRef.current = pinCurrentLinePosition;

  useLayoutEffect(() => {
    if (!hasVisibleCues) {
      lastCurrentLayoutRef.current = null;
      onBoundsChangeRef.current?.(null);
      return;
    }
    placeBoxRef.current();
    pinCurrentLinePositionRef.current();
    reportBoundsNow();
  }, [
    hasVisibleCues,
    anchor.xPct,
    anchor.yPct,
    anchor.isEdgeAnchored,
    anchor.transformX,
    anchor.transformY,
    movesUp,
    interactionMode,
    positionOverride,
    liveScale,
    entries,
    style,
    layoutContextKey,
    reportBoundsNow,
  ]);

  // Observe stage & box resizing so button avoidance stays accurate on window resize / fullscreen toggles
  useEffect(() => {
    if (!hasVisibleCues) {
      onBoundsChangeRef.current?.(null);
      return;
    }
    const stage = stageRef.current;
    const box = boxRef.current;
    if (!stage || !box || typeof ResizeObserver === "undefined") return;
    // The font size changes gradually, so the box reaches its real size only after it was placed
    const ro = new ResizeObserver(() => {
      placeBoxRef.current();
      pinCurrentLinePositionRef.current();
      scheduleBoundsReport();
    });
    ro.observe(stage);
    ro.observe(box);
    return () => ro.disconnect();
  }, [hasVisibleCues, scheduleBoundsReport]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      if (wheelPersistTimerRef.current !== null) {
        window.clearTimeout(wheelPersistTimerRef.current);
      }
      if (boundsRafRef.current !== null) {
        window.cancelAnimationFrame(boundsRafRef.current);
      }
      onBoundsChangeRef.current?.(null);
    };
  }, []);

  // Native non-passive wheel listener on the caption box so it ALWAYS intercepts wheel
  // BEFORE UnifiedPlayer's native viewport wheel zoom / frame-scrub listener!
  useEffect(() => {
    if (!hasVisibleCues) return;
    const el = boxRef.current;
    if (!el) return;

    const handleNativeWheel = (e: WheelEvent) => {
      if (isLockedRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }

      // Steps grow with the size, so reaching 10000% does not take a thousand notches
      const step = Math.max(0.05, liveScaleRef.current * 0.08);
      const nextScale = clampCaptionScale(liveScaleRef.current + (e.deltaY < 0 ? step : -step));
      liveScaleRef.current = nextScale;
      setLiveScale(nextScale);
      scheduleBoundsReport();

      if (wheelPersistTimerRef.current !== null) {
        window.clearTimeout(wheelPersistTimerRef.current);
      }
      wheelPersistTimerRef.current = window.setTimeout(() => {
        wheelPersistTimerRef.current = null;
        const cur = positionOverrideRef.current;
        const stage = stageRef.current;
        const box = boxRef.current;
        let xPct = cur?.xPct ?? anchorRef.current.xPct;
        let yPct = cur?.yPct ?? anchorRef.current.yPct;
        let bottomPct = cur?.bottomPct;
        let anchorMode = cur?.anchorMode;

        if ((!cur || cur.anchorMode === "edge") && stage && box) {
          const sr = stage.getBoundingClientRect();
          const br = box.getBoundingClientRect();
          if (sr.width > 0 && sr.height > 0) {
            if (!cur) xPct = ((br.left - sr.left + br.width / 2) / sr.width) * 100;
            // Keep the edge the box is pinned to, and refresh the other one for its new height
            if (!cur || movesUpRef.current) yPct = ((br.top - sr.top) / sr.height) * 100;
            if (!cur || !movesUpRef.current || bottomPct === undefined) {
              bottomPct = ((br.bottom - sr.top) / sr.height) * 100;
            }
            anchorMode = "edge";
          }
        }

        const nextOverride: SubtitlePositionOverride = {
          xPct: Math.round(xPct * 10) / 10,
          yPct: Math.round(yPct * 10) / 10,
          scale: nextScale,
          ...(liveWidthPctRef.current !== undefined ? { widthPct: liveWidthPctRef.current } : {}),
          ...(bottomPct !== undefined ? { bottomPct: Math.round(bottomPct * 10) / 10 } : {}),
          ...(anchorMode ? { anchorMode } : {}),
        };
        onChangePositionOverrideRef.current(nextOverride);
      }, 140);
    };

    el.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleNativeWheel);
    };
  }, [hasVisibleCues, scheduleBoundsReport]);

  const finishActiveInteraction = useCallback((save: boolean) => {
    const active = interactionRef.current;
    if (!active) return;
    interactionRef.current = null;

    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }

    setInteractionMode(null);
    setSnapGuideX(false);
    setSnapGuideY(false);

    const box = boxRef.current;
    if (box) {
      try {
        box.releasePointerCapture(active.pointerId);
      } catch {
        // ignore if pointer capture was already released
      }
    }

    if (save) {
      const stageHeight = stageRef.current?.getBoundingClientRect().height || 0;
      const boxHeight = box?.getBoundingClientRect().height || 0;
      const nextOverride: SubtitlePositionOverride = {
        xPct: Math.round(Math.max(0, Math.min(100, active.liveCenterXPct)) * 10) / 10,
        yPct: Math.round(active.liveTopYPct * 10) / 10,
        scale: Math.round(liveScaleRef.current * 100) / 100,
        anchorMode: "edge",
        ...(stageHeight > 0
          ? {
              bottomPct:
                Math.round((active.liveTopYPct + (boxHeight / stageHeight) * 100) * 10) / 10,
            }
          : {}),
        ...(active.liveWidthPct !== undefined
          ? { widthPct: Math.round(Math.max(MIN_WIDTH_PCT, Math.min(MAX_WIDTH_PCT, active.liveWidthPct)) * 10) / 10 }
          : {}),
      };
      liveWidthPctRef.current = nextOverride.widthPct;
      setLiveWidthPct(nextOverride.widthPct);
      onChangePositionOverrideRef.current(nextOverride);
      scheduleBoundsReport();
    }
  }, [scheduleBoundsReport]);

  // Safety: if the lock toggles on mid-drag, immediately cancel and save where it is
  useEffect(() => {
    if (isLocked && interactionRef.current) {
      finishActiveInteraction(true);
    }
  }, [isLocked, finishActiveInteraction]);

  const beginInteraction = (mode: InteractionMode, e: React.PointerEvent<HTMLElement>) => {
    if (isLocked || e.button !== 0) return;
    const stage = stageRef.current;
    const box = boxRef.current;
    if (!stage || !box) return;

    e.stopPropagation();
    e.preventDefault();

    // Ensure any stale previous interaction is finalized cleanly
    if (interactionRef.current) {
      finishActiveInteraction(true);
    }

    const stageRect = stage.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;

    const startLeftPx = boxRect.left - stageRect.left;
    const startTopPx = boxRect.top - stageRect.top;
    const startWidthPx = boxRect.width;
    const startHeightPx = boxRect.height;

    const initialCenterXPct = ((startLeftPx + startWidthPx / 2) / stageRect.width) * 100;
    const initialTopYPct = (startTopPx / stageRect.height) * 100;
    const initialWidthPct =
      mode === "drag"
        ? liveWidthPctRef.current
        : Math.max(MIN_WIDTH_PCT, Math.min(MAX_WIDTH_PCT, (startWidthPx / stageRect.width) * 100));

    // Switch box immediately to exact edge-anchored coordinates so it NEVER jumps when dragging/resizing
    box.style.setProperty("--cc-x", `${initialCenterXPct.toFixed(3)}%`);
    box.style.setProperty("--cc-y", `${initialTopYPct.toFixed(3)}%`);
    box.style.transform = "translate(-50%, 0%)";
    if (initialWidthPct !== undefined) {
      box.style.width = `${initialWidthPct.toFixed(2)}%`;
    }

    interactionRef.current = {
      mode,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeftPx,
      startTopPx,
      startWidthPx,
      startHeightPx,
      liveCenterXPct: initialCenterXPct,
      liveTopYPct: initialTopYPct,
      liveWidthPct: initialWidthPct,
    };

    setInteractionMode(mode);

    try {
      box.setPointerCapture(e.pointerId);
    } catch {
      // window-level listeners below still guarantee click-and-hold accuracy
    }

    const handleWindowMove = (ev: PointerEvent) => {
      const ds = interactionRef.current;
      if (!ds) return;
      // Crucial click-and-hold guard: if the primary mouse button is no longer held down, end immediately & save!
      if (ev.pointerType === "mouse" && (ev.buttons & 1) === 0) {
        finishActiveInteraction(true);
        return;
      }
      if (ev.pointerId !== ds.pointerId) return;

      const s = stageRef.current;
      const b = boxRef.current;
      if (!s || !b) return;
      const sr = s.getBoundingClientRect();
      if (sr.width <= 0 || sr.height <= 0) return;

      const dxPx = ev.clientX - ds.startClientX;
      const dyPx = ev.clientY - ds.startClientY;

      if (ds.mode === "drag") {
        // Measure current rendered box dimensions so top (0px) through bottom edge are exact
        const br = b.getBoundingClientRect();
        const curW = br.width || ds.startWidthPx;
        const curH = br.height || ds.startHeightPx;
        const nextLeftPx = keepOnStage(ds.startLeftPx + dxPx, curW, sr.width);
        const nextTopPx = keepOnStage(ds.startTopPx + dyPx, curH, sr.height);

        let nextCenterXPct = ((nextLeftPx + curW / 2) / sr.width) * 100;
        let nextTopYPct = (nextTopPx / sr.height) * 100;

        let snappedX = false;
        let snappedY = false;
        if (showSnapGuidesRef.current) {
          if (Math.abs(nextCenterXPct - 50) <= 1.8) {
            nextCenterXPct = 50;
            snappedX = true;
          }
          const bottomEdgePct = ((nextTopPx + curH) / sr.height) * 100;
          const centerYPct = ((nextTopPx + curH / 2) / sr.height) * 100;
          if (Math.abs(nextTopPx) <= 6) {
            nextTopYPct = 0;
            snappedY = true;
            s.style.setProperty("--cc-guide-y", "0%");
          } else if (Math.abs(centerYPct - 50) <= 1.6) {
            nextTopYPct = Math.max(0, ((sr.height / 2 - curH / 2) / sr.height) * 100);
            snappedY = true;
            s.style.setProperty("--cc-guide-y", "50%");
          } else if (Math.abs(bottomEdgePct - 92) <= 1.8) {
            nextTopYPct = Math.max(0, ((sr.height * 0.92 - curH) / sr.height) * 100);
            snappedY = true;
            s.style.setProperty("--cc-guide-y", "92%");
          }
        }

        setSnapGuideX(snappedX);
        setSnapGuideY(snappedY);

        ds.liveCenterXPct = nextCenterXPct;
        ds.liveTopYPct = nextTopYPct;
        b.style.setProperty("--cc-x", `${nextCenterXPct.toFixed(3)}%`);
        b.style.setProperty("--cc-y", `${nextTopYPct.toFixed(3)}%`);
        setToolbarBelow((nextTopYPct / 100) * sr.height < 30);
      } else {
        // Horizontal resize: keep opposite edge anchored and let text wrap / height auto-adjust!
        const minWpx = (MIN_WIDTH_PCT / 100) * sr.width;
        const maxWpx = (MAX_WIDTH_PCT / 100) * sr.width;

        let newLeftPx = ds.startLeftPx;
        let newWidthPx = ds.startWidthPx;

        if (ds.mode === "resize-right") {
          const maxPossibleW = Math.min(maxWpx, sr.width - ds.startLeftPx);
          newWidthPx = Math.max(minWpx, Math.min(maxPossibleW, ds.startWidthPx + dxPx));
          newLeftPx = ds.startLeftPx;
        } else {
          const rightEdgePx = ds.startLeftPx + ds.startWidthPx;
          const maxPossibleW = Math.min(maxWpx, rightEdgePx);
          newWidthPx = Math.max(minWpx, Math.min(maxPossibleW, ds.startWidthPx - dxPx));
          newLeftPx = rightEdgePx - newWidthPx;
        }

        const nextWidthPct = (newWidthPx / sr.width) * 100;
        const nextCenterXPct = ((newLeftPx + newWidthPx / 2) / sr.width) * 100;

        b.style.width = `${nextWidthPct.toFixed(2)}%`;
        b.style.maxWidth = `${MAX_WIDTH_PCT}%`;
        b.style.setProperty("--cc-x", `${nextCenterXPct.toFixed(3)}%`);

        // Re-clamp top Y so wrapped taller text never clips off the bottom edge
        const newH = b.getBoundingClientRect().height || ds.startHeightPx;
        const clampedTopPx = keepOnStage(ds.startTopPx, newH, sr.height);
        const nextTopYPct = (clampedTopPx / sr.height) * 100;
        b.style.setProperty("--cc-y", `${nextTopYPct.toFixed(3)}%`);

        ds.liveWidthPct = nextWidthPct;
        ds.liveCenterXPct = nextCenterXPct;
        ds.liveTopYPct = nextTopYPct;
        liveWidthPctRef.current = nextWidthPct;
        setLiveWidthPct(nextWidthPct);
      }

      scheduleBoundsReport();
    };

    const handleWindowEnd = () => {
      finishActiveInteraction(true);
    };

    window.addEventListener("pointermove", handleWindowMove, true);
    window.addEventListener("pointerup", handleWindowEnd, true);
    window.addEventListener("pointercancel", handleWindowEnd, true);
    window.addEventListener("mouseup", handleWindowEnd, true);
    window.addEventListener("blur", handleWindowEnd);

    cleanupListenersRef.current = () => {
      window.removeEventListener("pointermove", handleWindowMove, true);
      window.removeEventListener("pointerup", handleWindowEnd, true);
      window.removeEventListener("pointercancel", handleWindowEnd, true);
      window.removeEventListener("mouseup", handleWindowEnd, true);
      window.removeEventListener("blur", handleWindowEnd);
    };
  };

  if (!hasVisibleCues) return null;

  const chatBoxStyle = buildChatLogBoxStyle(style, liveScale);
  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const resolvedWidthCss =
    liveWidthPct !== undefined
      ? `${liveWidthPct.toFixed(1)}%`
      : !style.chatFitWidth
        ? `${style.maxWidthPct}%`
        : "max-content";
  const resolvedMaxWidthCss =
    liveWidthPct !== undefined ? `${MAX_WIDTH_PCT}%` : `${style.maxWidthPct}%`;

  const isInteracting = interactionMode !== null;
  const isLayerClean = useVideoLayerClean();
  const coverStyle = buildCoverStyle(style, liveScale);
  // Without its blur, only a dense tint still hides the captions in the picture
  if (coverStyle && isLayerClean && coverStyle.backdropFilter) {
    coverStyle.backgroundColor = hexToRgba(style.coverColor ?? "#000000", Math.max(0.88, style.coverOpacity ?? 0));
  }
  const chatAlign = style.chatAlign ?? "center";

  return (
    <div
      ref={stageRef}
      className="absolute inset-0 pointer-events-none overflow-hidden select-none"
      style={{ zIndex: 22, containerType: "size" }}
    >
      {/* Magnetic Snap Guides during Drag */}
      {interactionMode === "drag" && showSnapGuides && (
        <>
          {snapGuideX && (
            <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-px bg-cyan-400/75 shadow-[0_0_8px_rgba(34,211,238,0.8)] pointer-events-none" />
          )}
          {snapGuideY && (
            <div
              className="absolute left-0 right-0 h-px bg-cyan-400/75 shadow-[0_0_8px_rgba(34,211,238,0.8)] pointer-events-none"
              style={{ top: "var(--cc-guide-y, 50%)" }}
            />
          )}
        </>
      )}

      {/* Draggable, Horizontally Resizable & Wheel-Scalable Caption Box */}
      <div
        ref={boxRef}
        lang={scriptProps.lang}
        data-cc-interactive="true"
        data-wheel-passthrough="true"
        onPointerDown={(e) => {
          const target = e.target as HTMLElement;
          if (
            target.closest("[data-cc-reset='true']") ||
            target.closest("[data-cc-style='true']") ||
            target.closest("[data-cc-resize-handle]")
          ) {
            e.stopPropagation();
            return;
          }
          beginInteraction("drag", e);
        }}
        onClick={stopBubble}
        onDoubleClick={stopBubble}
        onMouseDown={stopBubble}
        onMouseUp={stopBubble}
        onContextMenu={stopBubble}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`no-drag-captions absolute flex flex-col ${
          isLocked
            ? "pointer-events-none"
            : interactionMode === "drag"
              ? "pointer-events-auto cursor-grabbing ring-1 ring-cyan-400/80"
              : interactionMode === "resize-left" || interactionMode === "resize-right"
                ? "pointer-events-auto cursor-ew-resize ring-1 ring-cyan-400/80"
                : "pointer-events-auto cursor-grab hover:ring-1 hover:ring-white/35"
        }`}
        style={
          {
            "--cc-x": `${anchor.xPct}%`,
            "--cc-y": `${anchor.yPct}%`,
            left: "var(--cc-x)",
            top: "var(--cc-y)",
            transform: `translate(${anchor.transformX}, ${anchor.transformY})`,
            textAlign: anchor.align,
            maxWidth: resolvedMaxWidthCss,
            width: resolvedWidthCss,
            height: "auto",
            borderRadius: `${style.chatBorderRadius}px`,
            zIndex: 23,
          } as React.CSSProperties
        }
        title={isLocked ? undefined : "Hold & drag to move • Drag left/right edges to resize width • Scroll wheel to scale text"}
      >
        {coverStyle && <div data-cc-cover="true" style={coverStyle} />}

        {/* Left Horizontal Resize Handle */}
        {!isLocked && (
          <div
            data-cc-resize-handle="left"
            data-cc-interactive="true"
            onPointerDown={(e) => beginInteraction("resize-left", e)}
            onClick={stopBubble}
            onMouseDown={stopBubble}
            onDoubleClick={stopBubble}
            title="Drag to resize caption box width"
            className={`absolute -left-2 top-0 bottom-0 w-3.5 flex items-center justify-center cursor-ew-resize z-10 transition-opacity ${
              isHovered || isInteracting ? "opacity-100" : "opacity-0"
            }`}
          >
            <div className="w-1 h-7 max-h-[65%] rounded-full bg-cyan-300/80 shadow-[0_0_6px_rgba(34,211,238,0.65)]" />
          </div>
        )}

        {/* Right Horizontal Resize Handle */}
        {!isLocked && (
          <div
            data-cc-resize-handle="right"
            data-cc-interactive="true"
            onPointerDown={(e) => beginInteraction("resize-right", e)}
            onClick={stopBubble}
            onMouseDown={stopBubble}
            onDoubleClick={stopBubble}
            title="Drag to resize caption box width"
            className={`absolute -right-2 top-0 bottom-0 w-3.5 flex items-center justify-center cursor-ew-resize z-10 transition-opacity ${
              isHovered || isInteracting ? "opacity-100" : "opacity-0"
            }`}
          >
            <div className="w-1 h-7 max-h-[65%] rounded-full bg-cyan-300/80 shadow-[0_0_6px_rgba(34,211,238,0.65)]" />
          </div>
        )}

        {/* Subtle hover toolbar for Scale, Width & Reset Position (flips below box when at top of viewport) */}
        {!isLocked && (isHovered || isInteracting) && (
          <div
            data-cc-interactive="true"
            onClick={stopBubble}
            onMouseDown={stopBubble}
            onDoubleClick={stopBubble}
            className={`absolute ${
              toolbarBelow ? "-bottom-6" : "-top-6"
            } right-0 flex items-center gap-1.5 bg-zinc-950/92 border border-zinc-700/80 rounded-md px-1.5 py-0.5 text-[10px] font-mono text-zinc-200 shadow-lg pointer-events-auto whitespace-nowrap z-20`}
          >
            <span className="tabular-nums text-cyan-300" title="Caption text scale (scroll wheel over box)">
              {Math.round(liveScale * 100)}%
            </span>
            {liveWidthPct !== undefined && (
              <span className="tabular-nums text-amber-300 pl-1 border-l border-zinc-700" title="Caption box width (% of video window)">
                W:{Math.round(liveWidthPct)}%
              </span>
            )}
            {onOpenStyleEditor && (
              <button
                type="button"
                data-cc-style="true"
                onPointerDown={stopBubble}
                onMouseDown={stopBubble}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenStyleEditor();
                }}
                className="flex items-center gap-0.5 text-purple-300 hover:text-purple-100 cursor-pointer pl-1 border-l border-zinc-700"
                title="Open the subtitle style window"
              >
                <Palette className="w-2.5 h-2.5" />
                <span>Style</span>
              </button>
            )}
            {savedOverride && (
              <button
                type="button"
                data-cc-reset="true"
                onPointerDown={stopBubble}
                onMouseDown={stopBubble}
                onClick={(e) => {
                  e.stopPropagation();
                  onResetPositionOverride();
                }}
                className="flex items-center gap-0.5 text-zinc-300 hover:text-white cursor-pointer pl-1 border-l border-zinc-700"
                title="Reset caption position, width & scale"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        )}

        <div
          className="relative flex flex-col w-full"
          style={{ ...chatBoxStyle, textAlign: chatAlign }}
        >
          {(movesUp ? entries : [...entries].reverse()).map((entry) => {
            const { opacity: lineOpacity, ...lineStyle } = buildChatLogLineStyle(
              style,
              entry.role,
              liveScale,
              entry.distance,
            );
            const tsColorClass =
              entry.role === "history"
                ? "text-amber-300/75"
                : entry.role === "future"
                  ? "text-sky-300/75"
                  : "text-cyan-300/95";
            return (
              <div
                key={`${entry.role}:${entry.cue.id}`}
                ref={entry.role === "current" ? currentLineRef : undefined}
                data-cc-role={entry.role}
                className="flex items-baseline gap-2 w-full"
                style={{ opacity: lineOpacity }}
              >
                {style.chatShowTimestamps && (
                  <span className={`text-[11px] font-mono shrink-0 tabular-nums ${tsColorClass}`}>
                    [{formatCompactTimestamp(entry.cue.startSec)}]
                  </span>
                )}
                <div className={style.chatFitWidth && !style.chatShowTimestamps ? "w-full" : "flex-1 min-w-0"} style={lineStyle}>
                  {style.chatShowSpeakers && entry.cue.speaker && (
                    <span
                      className="font-bold mr-1.5 opacity-90"
                      style={style.chatSpeakerColor ? { color: style.chatSpeakerColor } : undefined}
                    >
                      {entry.cue.speaker}:
                    </span>
                  )}
                  <span>{entry.cue.text}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
