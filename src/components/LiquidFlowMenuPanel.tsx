import React, { useEffect, useRef, useState } from "react";
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeftRight,
  Move,
  RotateCcw,
  SplitSquareHorizontal,
  SplitSquareVertical,
  X,
} from "lucide-react";
import {
  LiquidFlowMethod,
  TARGET_FPS_PRESETS,
  TargetFrameRatePreset,
} from "../performanceSettings";
import { SplitScreenState } from "../videoAdjustments";
import { isTauriEnvironment } from "../tauriWindowUtils";
import { safeLocalStorage } from "../utils";
import { LiquidFlowIcon, LiquidFlowProgressInfo } from "./RealFpsTelemetryHud";

export const LIQUIDFLOW_PANEL_RECT_KEY = "stitch_dvr_liquidflow_panel_rect";

interface PanelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_PANEL_RECT: PanelRect = {
  x: 20,
  y: 120,
  width: 396,
  height: 540,
};

function clampRectToWindow(rect: PanelRect, win: Window): PanelRect {
  if (typeof window === "undefined") return rect;
  const vw = Math.max(360, win.innerWidth);
  const vh = Math.max(360, win.innerHeight);
  const width = Math.max(320, Math.min(vw - 24, Math.min(680, rect.width)));
  const height = Math.max(300, Math.min(vh - 24, rect.height));
  const x = Math.max(8, Math.min(vw - width - 8, rect.x));
  const y = Math.max(8, Math.min(vh - height - 8, rect.y));
  return { x, y, width, height };
}

export interface LiquidFlowMenuPanelProps {
  isOpen: boolean;
  onClose: () => void;
  liquidFlowEnabled: boolean;
  liquidFlowMethod: LiquidFlowMethod;
  targetFrameRatePreset: TargetFrameRatePreset;
  customTargetFps: number;
  effectiveLiquidFlowFps: number | null;
  detectedRefreshRateHz: number | null;
  splitScreen: SplitScreenState;
  onUpdateSplitScreen: (patch: Partial<SplitScreenState>) => void;
  onToggleLiquidFlow: (enabled: boolean) => void;
  onSelectLiquidFlowMethod: (method: LiquidFlowMethod) => void;
  onSelectTargetFpsPreset: (preset: TargetFrameRatePreset) => void;
  activeJob: LiquidFlowProgressInfo | null;
  isProgressWindowDismissed: boolean;
  onReopenProgressWindow: () => void;
  onCancelJob: () => void;
  fallbackReason: string | null;
  activeExportQueueCount: number;
  totalExportQueueCount: number;
  onOpenExportModal: () => void;
  onOpenExportQueue: () => void;
}

export const LiquidFlowMenuPanel: React.FC<LiquidFlowMenuPanelProps> = ({
  isOpen,
  onClose,
  liquidFlowEnabled,
  liquidFlowMethod,
  targetFrameRatePreset,
  customTargetFps,
  effectiveLiquidFlowFps,
  detectedRefreshRateHz,
  splitScreen,
  onUpdateSplitScreen,
  onToggleLiquidFlow,
  onSelectLiquidFlowMethod,
  onSelectTargetFpsPreset,
  activeJob,
  isProgressWindowDismissed,
  onReopenProgressWindow,
  onCancelJob,
  fallbackReason,
  activeExportQueueCount,
  totalExportQueueCount,
  onOpenExportModal,
  onOpenExportQueue,
}) => {
  const surfaceWin = useSurfaceWindow();
  const clampPanelRect = (r: PanelRect) => clampRectToWindow(r, surfaceWin);
  const [rect, setRect] = useState<PanelRect>(() => {
    try {
      const saved = safeLocalStorage.getItem(LIQUIDFLOW_PANEL_RECT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed.x === "number" &&
          typeof parsed.y === "number" &&
          typeof parsed.width === "number" &&
          typeof parsed.height === "number"
        ) {
          return clampPanelRect(parsed);
        }
      }
    } catch {}
    return clampPanelRect(DEFAULT_PANEL_RECT);
  });

  const isDraggingRef = useRef(false);
  const isResizingRef = useRef(false);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(LIQUIDFLOW_PANEL_RECT_KEY, JSON.stringify(rect));
    } catch {}
  }, [rect]);

  useEffect(() => {
    if (!isOpen) return;
    const onResizeWindow = () => {
      setRect((prev) => clampPanelRect(prev));
    };
    window.addEventListener("resize", onResizeWindow);
    return () => window.removeEventListener("resize", onResizeWindow);
  }, [isOpen]);

  if (!isOpen) return null;

  const isDesktop = isTauriEnvironment();
  const fpsPresets = TARGET_FPS_PRESETS.filter((p) => p.value !== "custom");
  const isCustomFpsActive = targetFrameRatePreset === "custom";
  const isLiquidFlowSplitActive = Boolean(
    splitScreen.enabled && splitScreen.compareTarget === "liquidflow",
  );
  const isHorizontal = splitScreen.orientation === "horizontal";
  const isSwapped = Boolean(splitScreen.splitSwapped);

  const toggleSplitMode = (orientation: "vertical" | "horizontal") => {
    if (
      splitScreen.enabled &&
      splitScreen.compareTarget === "liquidflow" &&
      splitScreen.orientation === orientation
    ) {
      onUpdateSplitScreen({ enabled: false });
    } else {
      onUpdateSplitScreen({
        enabled: true,
        orientation,
        compareTarget: "liquidflow",
      });
    }
  };

  const afterShortLabel = liquidFlowEnabled
    ? liquidFlowMethod === "rife"
      ? `RIFE${effectiveLiquidFlowFps ? ` ${effectiveLiquidFlowFps}Hz` : ""}`
      : `Flow${effectiveLiquidFlowFps ? ` ${effectiveLiquidFlowFps}Hz` : ""}`
    : "LiquidFlow Off";

  const sideSummary = isHorizontal
    ? isSwapped
      ? `Top: ${afterShortLabel} / Bottom: Original`
      : `Top: Original / Bottom: ${afterShortLabel}`
    : isSwapped
      ? `Left: ${afterShortLabel} | Right: Original`
      : `Left: Original | Right: ${afterShortLabel}`;

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, select")) return;
    e.preventDefault();
    e.stopPropagation();

    isDraggingRef.current = true;
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = rect;

    const onMove = (ev: MouseEvent) => {
      if (!isDraggingRef.current) return;
      setRect(
        clampPanelRect({
          ...startRect,
          x: startRect.x + (ev.clientX - startX),
          y: startRect.y + (ev.clientY - startY),
        }),
      );
    };
    const onUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    isResizingRef.current = true;
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = rect;

    const onMove = (ev: MouseEvent) => {
      if (!isResizingRef.current) return;
      setRect(
        clampPanelRect({
          ...startRect,
          width: startRect.width + (ev.clientX - startX),
          height: startRect.height + (ev.clientY - startY),
        }),
      );
    };
    const onUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    document.body.style.cursor = "nwse-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const isMovedOrResized =
    Math.abs(rect.x - DEFAULT_PANEL_RECT.x) > 6 ||
    Math.abs(rect.y - DEFAULT_PANEL_RECT.y) > 6 ||
    Math.abs(rect.width - DEFAULT_PANEL_RECT.width) > 8 ||
    Math.abs(rect.height - DEFAULT_PANEL_RECT.height) > 8;

  const panelContent = (
    <div
      data-liquidflow-menu="true"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      style={{
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
      className="fixed z-[100060] flex flex-col rounded-xl bg-zinc-950/96 border border-zinc-700/90 shadow-[0_24px_64px_rgba(0,0,0,0.92)] backdrop-blur-xl select-none text-zinc-100 overflow-hidden"
    >
      {/* Draggable Header */}
      <div
        onMouseDown={handleHeaderMouseDown}
        className="flex items-start justify-between gap-2 px-4 py-3 border-b border-zinc-800/90 bg-zinc-900/75 cursor-move shrink-0"
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Move className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
            <LiquidFlowIcon className="w-4 h-4 text-blue-400 shrink-0" />
            <span>LiquidFlow</span>
          </div>
          <p className="text-[10.5px] text-zinc-400 mt-0.5 leading-snug">
            Hardware-Accelerated Optical-Flow Frame Synthesis
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isMovedOrResized && (
            <button
              type="button"
              onClick={() => setRect(clampPanelRect(DEFAULT_PANEL_RECT))}
              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Reset menu position and size"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close LiquidFlow menu"
            title="Close LiquidFlow menu"
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Adaptive Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
        {!isDesktop && (
          <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-800/45 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              LiquidFlow requires the StitchDVR Desktop App for local Vulkan GPU acceleration.
            </span>
          </div>
        )}

        {/* Enable / Disable LiquidFlow */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-zinc-900/75 border border-zinc-800">
          <div>
            <span className="text-xs font-semibold text-zinc-100 block">
              Enable LiquidFlow
            </span>
            <span className="text-[10.5px] text-zinc-400 block font-mono tabular-nums">
              {liquidFlowEnabled
                ? effectiveLiquidFlowFps
                  ? `Target: ${effectiveLiquidFlowFps} Hz`
                  : "Target: Source Native"
                : "Original source cadence"}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={liquidFlowEnabled}
            onClick={() => onToggleLiquidFlow(!liquidFlowEnabled)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              liquidFlowEnabled
                ? "bg-blue-600 border-blue-400 text-white shadow-sm"
                : "bg-zinc-950 border-zinc-700 text-zinc-300 hover:border-zinc-600"
            }`}
          >
            {liquidFlowEnabled ? "ON" : "OFF"}
          </button>
        </div>

        {/* Synthesis Mode */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold text-zinc-300 block">
            Synthesis Mode
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSelectLiquidFlowMethod("fast")}
              className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                liquidFlowMethod === "fast"
                  ? "bg-blue-600/25 border-blue-500 text-white"
                  : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <span className="text-[11px] font-semibold block whitespace-nowrap">
                Fast Optical Flow
              </span>
              <span className="text-[10px] text-zinc-400 block">
                Instant · Live GPU
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectLiquidFlowMethod("rife")}
              className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                liquidFlowMethod === "rife"
                  ? "bg-emerald-600/20 border-emerald-500 text-white"
                  : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <span className="text-[11px] font-semibold block whitespace-nowrap">
                RIFE (Vulkan)
              </span>
              <span className="text-[10px] text-zinc-400 block">
                Higher Quality
              </span>
            </button>
          </div>
        </div>

        {/* Target FPS Presets (All presets up to 240Hz) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-zinc-300">Target FPS</span>
            <span className="font-mono text-zinc-400 tabular-nums">
              Display: {detectedRefreshRateHz ? `${detectedRefreshRateHz}Hz` : "Auto"}
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {fpsPresets.map((opt) => {
              const active = targetFrameRatePreset === opt.value;
              const shortLabel =
                opt.value === "match-monitor"
                  ? "Match"
                  : opt.value === "source"
                    ? "Native"
                    : opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSelectTargetFpsPreset(opt.value)}
                  title={
                    opt.value === "match-monitor" && detectedRefreshRateHz
                      ? `Match Monitor (${detectedRefreshRateHz}Hz)`
                      : opt.label
                  }
                  className={`py-1.5 px-1 rounded-md border text-[10.5px] font-mono tabular-nums text-center transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-blue-600/35 border-blue-400 text-white font-semibold"
                      : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white"
                  }`}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
          {isCustomFpsActive && (
            <div className="text-[10.5px] font-mono text-blue-300 tabular-nums">
              Custom target active: {customTargetFps} Hz
            </div>
          )}
        </div>

        {/* Before / After Split Screen Controls (Consolidated here) */}
        <div className="pt-2.5 border-t border-zinc-800/90 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-zinc-200">
              Before / After Split Screen
            </span>
            <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
              {isLiquidFlowSplitActive
                ? isHorizontal
                  ? "Horizontal"
                  : "Vertical"
                : "Off"}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateSplitScreen({ enabled: false })}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-mono font-semibold border transition-colors cursor-pointer whitespace-nowrap text-center ${
                !isLiquidFlowSplitActive
                  ? "bg-zinc-800 text-white border-zinc-600"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800"
              }`}
              title="Turn off split-screen comparison"
            >
              Off
            </button>
            <button
              type="button"
              onClick={() => toggleSplitMode("vertical")}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                isLiquidFlowSplitActive && !isHorizontal
                  ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
              }`}
              title="Split Before/After vertically (Left | Right)"
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Split L|R</span>
            </button>
            <button
              type="button"
              onClick={() => toggleSplitMode("horizontal")}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                isLiquidFlowSplitActive && isHorizontal
                  ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
              }`}
              title="Split Before/After horizontally (Top / Bottom)"
            >
              <SplitSquareVertical className="w-3.5 h-3.5 shrink-0" />
              <span>Split T/B</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSplitScreen({
                  enabled: true,
                  compareTarget: "liquidflow",
                  splitSwapped: !isSwapped,
                })
              }
              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                isSwapped && isLiquidFlowSplitActive
                  ? "bg-amber-600/80 text-white border-amber-400"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
              }`}
              title="Swap Original and LiquidFlow sides"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              <span>Swap</span>
            </button>
          </div>

          {isLiquidFlowSplitActive && (
            <div className="space-y-1.5 p-2.5 rounded-lg bg-zinc-900/70 border border-zinc-800/90">
              <div className="flex items-center justify-between text-[10.5px] font-mono">
                <span className="text-zinc-300">{sideSummary}</span>
                <span className="text-blue-300 font-semibold tabular-nums">
                  {Math.round(splitScreen.pos * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={95}
                step={1}
                value={Math.round(splitScreen.pos * 100)}
                onChange={(e) =>
                  onUpdateSplitScreen({ pos: Number(e.target.value) / 100 })
                }
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                title="Slide split divider position"
              />
              {!liquidFlowEnabled && (
                <div className="text-[10px] text-amber-300 leading-snug">
                  Turn LiquidFlow ON above to compare synthesized frames against Original.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Active RIFE Progress or Fallback Status */}
        {activeJob && (
          <div className="p-2.5 rounded-lg bg-zinc-900/90 border border-blue-700/60 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between font-mono text-blue-300 tabular-nums">
              <span className="font-semibold">
                RIFE Synthesis: {activeJob.stage}
              </span>
              <span className="font-bold">{Math.round(activeJob.percent)}%</span>
            </div>
            {activeJob.message && (
              <p className="text-[10.5px] font-mono text-zinc-300 break-words leading-snug">
                {activeJob.message}
              </p>
            )}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              {isProgressWindowDismissed ? (
                <button
                  type="button"
                  onClick={onReopenProgressWindow}
                  className="text-[10.5px] text-blue-300 hover:text-blue-200 underline underline-offset-2 cursor-pointer font-medium"
                >
                  Show Floating Progress Window
                </button>
              ) : (
                <span className="text-[10px] text-zinc-500">
                  Progress window visible
                </span>
              )}
              <button
                type="button"
                onClick={onCancelJob}
                className="text-[10.5px] text-zinc-300 hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Stop &amp; Use Native
              </button>
            </div>
          </div>
        )}

        {!activeJob && fallbackReason && (
          <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[10.5px] text-amber-300 leading-snug break-words">
            {fallbackReason}
          </div>
        )}

        {/* Export / Save RIFE Video Actions */}
        <div className="pt-1 space-y-2">
          <button
            type="button"
            onClick={onOpenExportModal}
            className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <LiquidFlowIcon className="w-3.5 h-3.5" />
            <span>Export / Save RIFE Video...</span>
          </button>

          <button
            type="button"
            onClick={onOpenExportQueue}
            className="w-full py-1.5 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>
              Export Queue
              {totalExportQueueCount > 0
                ? activeExportQueueCount > 0
                  ? ` (${activeExportQueueCount} active)`
                  : ` (${totalExportQueueCount})`
                : ""}
            </span>
          </button>
        </div>
      </div>

      {/* Bottom-Right Resize Grip */}
      <div
        role="separator"
        aria-label="Resize LiquidFlow menu"
        title="Drag corner to resize LiquidFlow menu"
        onMouseDown={handleResizeStart}
        className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-zinc-500 hover:text-zinc-200 transition-colors z-20"
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none">
          <path d="M11 5L5 11M11 9L9 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(panelContent, surfacePortalTarget(surfaceWin)) : null;
};
