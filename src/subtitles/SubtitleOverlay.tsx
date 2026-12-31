import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Palette, RotateCcw } from "lucide-react";
import type { OverlayBounds } from "../components/DateTimeHudOverlay";
import {
  buildCaptionStyleProps,
  buildChatLogBoxStyle,
  buildChatLogLineStyle,
  getCaptionScriptProps,
} from "./cueStore";
import { formatCompactTimestamp } from "./parsers";
import type {
  ChatLogLineEntry,
  SubtitleCue,
  SubtitleDisplayMode,
  SubtitleOverlayScrollDirection,
  SubtitlePositionOverride,
  SubtitleStyleConfig,
} from "./types";

interface SubtitleOverlayProps {
  activeCues: SubtitleCue[];
  chatLogCues: SubtitleCue[];
  chatLogEntries?: ChatLogLineEntry[];
  displayMode: SubtitleDisplayMode;
  overlayScrollDirection?: SubtitleOverlayScrollDirection;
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

const MIN_WIDTH_PCT = 16;
const MAX_WIDTH_PCT = 98;

function resolveCueAnchor(
  cue: SubtitleCue | undefined,
  mediaTimeSec: number,
  override: SubtitlePositionOverride | null,
  topAnchoredDefault = false,
  movesUp = false,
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
          yPct: Math.max(0, Math.min(100, override.bottomPct)),
          align: "center",
          transformX: "-50%",
          transformY: "-100%",
          isEdgeAnchored: true,
        };
      }
      return {
        xPct: Math.max(0, Math.min(100, override.xPct)),
        yPct: Math.max(0, Math.min(100, override.yPct)),
        align: "center",
        transformX: "-50%",
        transformY: "0%",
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
  activeCues,
  chatLogCues,
  chatLogEntries,
  displayMode,
  overlayScrollDirection = "scroll-down",
  chatScrollDirection = "scroll-up",
  textScript,
  mediaTimeSec,
  style: savedStyle,
  positionOverride,
  showSnapGuides,
  isLocked,
  onChangePositionOverride,
  onResetPositionOverride,
  onOpenStyleEditor,
  onBoundsChange,
}) => {
  const scriptProps = getCaptionScriptProps(textScript, savedStyle.fontFamily);
  const style = useMemo(
    () => ({ ...savedStyle, fontFamily: scriptProps.fontFamily }),
    [savedStyle, scriptProps.fontFamily],
  );
  const stageRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const interactionRef = useRef<ActiveInteraction | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const [interactionMode, setInteractionMode] = useState<InteractionMode | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [snapGuideX, setSnapGuideX] = useState(false);
  const [snapGuideY, setSnapGuideY] = useState(false);
  const [toolbarBelow, setToolbarBelow] = useState(false);
  const [liveScale, setLiveScale] = useState<number>(positionOverride?.scale ?? 1);
  const [liveWidthPct, setLiveWidthPct] = useState<number | undefined>(positionOverride?.widthPct);
  const liveScaleRef = useRef<number>(positionOverride?.scale ?? 1);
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

  const isChatMode = displayMode === "chatlog";
  const movesUp = (isChatMode ? chatScrollDirection : overlayScrollDirection) === "scroll-up";
  const movesUpRef = useRef(movesUp);
  movesUpRef.current = movesUp;
  const resolvedChatEntries: ChatLogLineEntry[] = isChatMode
    ? chatLogEntries && chatLogEntries.length > 0
      ? chatLogEntries
      : chatLogCues.map((cue, idx) => ({
          cue,
          role: idx === chatLogCues.length - 1 ? "current" : "history",
          distance: Math.max(0, chatLogCues.length - 1 - idx),
        }))
    : [];
  const hasVisibleCues =
    displayMode !== "detached" &&
    (isChatMode ? resolvedChatEntries.length > 0 : activeCues.length > 0);
  const currentChatEntry = resolvedChatEntries.find((e) => e.role === "current");
  const primaryCue = isChatMode
    ? currentChatEntry?.cue || resolvedChatEntries[resolvedChatEntries.length - 1]?.cue
    : activeCues[activeCues.length - 1];
  const anchor = resolveCueAnchor(
    primaryCue,
    mediaTimeSec,
    positionOverride,
    !isChatMode && overlayScrollDirection === "scroll-down",
    movesUp,
  );
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;

  useEffect(() => {
    const s = positionOverride?.scale ?? 1;
    liveScaleRef.current = s;
    setLiveScale(s);
  }, [positionOverride?.scale]);

  useEffect(() => {
    liveWidthPctRef.current = positionOverride?.widthPct;
    setLiveWidthPct(positionOverride?.widthPct);
  }, [positionOverride?.widthPct]);

  useEffect(() => {
    if (displayMode === "chatlog" && style.chatAutoScroll && chatScrollRef.current) {
      chatScrollRef.current.scrollTop =
        chatScrollDirection === "scroll-up" ? chatScrollRef.current.scrollHeight : 0;
    }
  }, [displayMode, resolvedChatEntries.length, currentChatEntry?.cue.id, style.chatAutoScroll, chatScrollDirection]);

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

  // Keep edge-anchored box cleanly clamped inside stage bounds even when longer/shorter cues swap in
  useLayoutEffect(() => {
    if (!hasVisibleCues) {
      onBoundsChangeRef.current?.(null);
      return;
    }
    const stage = stageRef.current;
    const box = boxRef.current;
    if (!stage || !box) return;

    if (anchor.isEdgeAnchored && !interactionRef.current) {
      const stageRect = stage.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      if (stageRect.width > 0 && stageRect.height > 0) {
        const desiredLeftPx = (anchor.xPct / 100) * stageRect.width - boxRect.width / 2;
        const growsUp = anchor.transformY === "-100%";
        const desiredTopPx = (anchor.yPct / 100) * stageRect.height - (growsUp ? boxRect.height : 0);
        const maxLeftPx = Math.max(0, stageRect.width - boxRect.width);
        const maxTopPx = Math.max(0, stageRect.height - boxRect.height);
        const clampedLeftPx = Math.max(0, Math.min(maxLeftPx, desiredLeftPx));
        const clampedTopPx = Math.max(0, Math.min(maxTopPx, desiredTopPx));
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
      }
    }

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
    activeCues,
    chatLogCues,
    style,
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
    const ro = new ResizeObserver(() => {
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

      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      const nextScale = Math.max(0.5, Math.min(3.0, Math.round((liveScaleRef.current + delta) * 100) / 100));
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
        yPct: Math.round(Math.max(0, Math.min(100, active.liveTopYPct)) * 10) / 10,
        scale: Math.round(liveScaleRef.current * 100) / 100,
        anchorMode: "edge",
        ...(stageHeight > 0
          ? {
              bottomPct:
                Math.round(Math.min(100, active.liveTopYPct + (boxHeight / stageHeight) * 100) * 10) / 10,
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
        const maxLeftPx = Math.max(0, sr.width - curW);
        const maxTopPx = Math.max(0, sr.height - curH);

        let nextLeftPx = Math.max(0, Math.min(maxLeftPx, ds.startLeftPx + dxPx));
        let nextTopPx = Math.max(0, Math.min(maxTopPx, ds.startTopPx + dyPx));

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
          if (nextTopPx <= 6) {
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
        const maxTopPx = Math.max(0, sr.height - newH);
        const clampedTopPx = Math.max(0, Math.min(maxTopPx, ds.startTopPx));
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

  const { boxStyle, textStyle } = buildCaptionStyleProps(style, liveScale);
  const chatBoxStyle = buildChatLogBoxStyle(style, liveScale);
  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const resolvedWidthCss =
    liveWidthPct !== undefined
      ? `${liveWidthPct.toFixed(1)}%`
      : isChatMode
        ? `${Math.min(style.maxWidthPct, 68)}%`
        : "max-content";
  const resolvedMaxWidthCss =
    liveWidthPct !== undefined ? `${MAX_WIDTH_PCT}%` : `${style.maxWidthPct}%`;

  const isInteracting = interactionMode !== null;

  return (
    <div
      ref={stageRef}
      className="absolute inset-0 pointer-events-none overflow-hidden select-none"
      style={{ zIndex: 22 }}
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
            borderRadius: `${style.bgBorderRadius}px`,
            zIndex: 23,
          } as React.CSSProperties
        }
        title={isLocked ? undefined : "Hold & drag to move • Drag left/right edges to resize width • Scroll wheel to scale text"}
      >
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
                title={isChatMode ? "Open Chat Log Style Settings" : "Open Caption Style Settings"}
              >
                <Palette className="w-2.5 h-2.5" />
                <span>Style</span>
              </button>
            )}
            {positionOverride && (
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

        {isChatMode ? (
          <div
            ref={chatScrollRef}
            className="flex flex-col overflow-hidden w-full"
            style={chatBoxStyle}
          >
            {(movesUp ? resolvedChatEntries : [...resolvedChatEntries].reverse()).map((entry) => {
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
                  className="flex items-baseline gap-2 w-full"
                  style={{ opacity: lineOpacity }}
                >
                  {style.chatShowTimestamps && (
                    <span className={`text-[11px] font-mono shrink-0 tabular-nums ${tsColorClass}`}>
                      [{formatCompactTimestamp(entry.cue.startSec)}]
                    </span>
                  )}
                  <div className="w-full" style={lineStyle}>
                    {style.chatShowSpeakers && entry.cue.speaker && (
                      <span className="font-bold mr-1.5 opacity-90">
                        {entry.cue.speaker}:
                      </span>
                    )}
                    <span>{entry.cue.text}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className="flex flex-col gap-1.5 items-center w-full"
            style={{ ...boxStyle, width: "100%", maxWidth: "100%" }}
          >
            {(() => {
              const orderedCues =
                overlayScrollDirection === "scroll-down"
                  ? [...activeCues].reverse()
                  : activeCues;
              const newestIdx = activeCues.length - 1;
              const baseFontPx = parseFloat(String(textStyle.fontSize || "28")) || 28;
              return orderedCues.map((cue) => {
                const chronologicalIdx = activeCues.findIndex((c) => c.id === cue.id);
                const ageSteps = Math.max(0, newestIdx - (chronologicalIdx >= 0 ? chronologicalIdx : newestIdx));
                const isHistoryLine = ageSteps > 0;
                const lineStyle: React.CSSProperties = isHistoryLine
                  ? {
                      ...textStyle,
                      fontSize: `${(baseFontPx * Math.max(0.76, 0.88 - (ageSteps - 1) * 0.04)).toFixed(1)}px`,
                      opacity: (style.overlayHistoryOpacity ?? 0.8) * Math.max(0.7, 1 - (ageSteps - 1) * 0.1),
                      transition:
                        style.edgeFadeMs > 0
                          ? `opacity ${style.edgeFadeMs}ms ease, font-size ${style.edgeFadeMs}ms ease`
                          : "none",
                    }
                  : textStyle;
                return (
                  <div key={cue.id} className="w-full" style={lineStyle}>
                    {cue.speaker && (
                      <span
                        className={`font-bold mr-1.5 ${
                          isHistoryLine ? "text-amber-300/80" : "text-amber-300"
                        }`}
                      >
                        {cue.speaker}:
                      </span>
                    )}
                    <span>{cue.text}</span>
                  </div>
                );
              });
            })()}
          </div>
        )}
      </div>
    </div>
  );
};
