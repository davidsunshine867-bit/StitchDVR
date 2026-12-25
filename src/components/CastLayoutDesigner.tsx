import React, { useRef, useState } from "react";
import {
  Monitor,
  AppWindow,
  Layers,
  Columns2,
  Rows2,
  PictureInPicture2,
  Blend,
  Maximize2,
  Sliders,
  Plus,
  Trash2,
  ArrowLeftRight,
  ArrowUp,
  ArrowDown,
  MousePointer2,
} from "lucide-react";
import {
  CastLayerConfig,
  CastLayoutMode,
  CastStudioPrefs,
} from "../castSessionState";
import type { CastMonitorInfo } from "./WindowsCastModal";

interface CastLayoutDesignerProps {
  prefs: CastStudioPrefs;
  monitors: CastMonitorInfo[];
  onChange: (next: CastStudioPrefs) => void;
  isLiveActive?: boolean;
  onApplyLive?: () => void;
  applyingLive?: boolean;
}

const LAYER_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#a855f7"];

const PRESET_BUTTONS: Array<{
  mode: CastLayoutMode;
  label: string;
  title: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { mode: "single", label: "Single", title: "One full screen source", Icon: Monitor },
  { mode: "split_h", label: "Split L/R", title: "Two sources side by side", Icon: Columns2 },
  { mode: "split_v", label: "Split T/B", title: "Two sources stacked top and bottom", Icon: Rows2 },
  { mode: "pip", label: "PIP", title: "Picture in Picture floating window", Icon: PictureInPicture2 },
  { mode: "overlay", label: "Overlay", title: "Blend a translucent layer over the main screen", Icon: Blend },
  { mode: "all_span", label: "All Span", title: "Panorama spanning all connected monitors", Icon: Maximize2 },
  { mode: "custom", label: "Custom", title: "Drag and resize up to 4 custom layers", Icon: Sliders },
];

export function buildPresetLayers(
  mode: CastLayoutMode,
  monitors: CastMonitorInfo[],
  splitRatio: number,
  pipCorner: "br" | "bl" | "tr" | "tl",
  existing: CastLayerConfig[],
): CastLayerConfig[] {
  const firstMon = monitors[0]?.index ?? 0;
  const secondMon = monitors.length > 1 ? monitors[1].index : firstMon;
  const firstSrc = existing[0] || {
    id: "layer-1",
    source: "monitor" as const,
    monitorIndex: firstMon,
    xPct: 0,
    yPct: 0,
    wPct: 100,
    hPct: 100,
    opacity: 1,
    fit: "contain" as const,
    borderPx: 0,
    borderColor: "#3b82f6",
  };
  const secondSrc = existing[1] || {
    id: "layer-2",
    source: monitors.length > 1 ? ("monitor" as const) : ("window" as const),
    monitorIndex: secondMon,
    xPct: 68,
    yPct: 64,
    wPct: 29,
    hPct: 31,
    opacity: 1,
    fit: "contain" as const,
    borderPx: 3,
    borderColor: "#10b981",
  };

  if (mode === "single") {
    return [
      {
        ...firstSrc,
        source: firstSrc.source === "all_span" ? "monitor" : firstSrc.source,
        xPct: 0,
        yPct: 0,
        wPct: 100,
        hPct: 100,
        opacity: 1,
        borderPx: 0,
      },
    ];
  }

  if (mode === "all_span") {
    return [
      {
        id: "layer-span",
        source: "all_span",
        monitorIndex: firstMon,
        xPct: 0,
        yPct: 0,
        wPct: 100,
        hPct: 100,
        opacity: 1,
        fit: "contain",
        borderPx: 0,
        borderColor: "#3b82f6",
      },
    ];
  }

  if (mode === "split_h") {
    const leftW = Math.max(20, Math.min(80, Math.round(splitRatio)));
    return [
      {
        ...firstSrc,
        source: firstSrc.source === "all_span" ? "monitor" : firstSrc.source,
        xPct: 0,
        yPct: 0,
        wPct: leftW,
        hPct: 100,
        opacity: 1,
        borderPx: 1,
        borderColor: firstSrc.borderColor || "#3b82f6",
      },
      {
        ...secondSrc,
        source: secondSrc.source === "all_span" ? "monitor" : secondSrc.source,
        xPct: leftW,
        yPct: 0,
        wPct: 100 - leftW,
        hPct: 100,
        opacity: 1,
        borderPx: 1,
        borderColor: secondSrc.borderColor || "#10b981",
      },
    ];
  }

  if (mode === "split_v") {
    const topH = Math.max(20, Math.min(80, Math.round(splitRatio)));
    return [
      {
        ...firstSrc,
        source: firstSrc.source === "all_span" ? "monitor" : firstSrc.source,
        xPct: 0,
        yPct: 0,
        wPct: 100,
        hPct: topH,
        opacity: 1,
        borderPx: 1,
        borderColor: firstSrc.borderColor || "#3b82f6",
      },
      {
        ...secondSrc,
        source: secondSrc.source === "all_span" ? "monitor" : secondSrc.source,
        xPct: 0,
        yPct: topH,
        wPct: 100,
        hPct: 100 - topH,
        opacity: 1,
        borderPx: 1,
        borderColor: secondSrc.borderColor || "#10b981",
      },
    ];
  }

  if (mode === "pip") {
    const w = 30;
    const h = 32;
    const x = pipCorner === "br" || pipCorner === "tr" ? 100 - w - 2.5 : 2.5;
    const y = pipCorner === "br" || pipCorner === "bl" ? 100 - h - 3 : 3;
    return [
      {
        ...firstSrc,
        source: firstSrc.source === "all_span" ? "monitor" : firstSrc.source,
        xPct: 0,
        yPct: 0,
        wPct: 100,
        hPct: 100,
        opacity: 1,
        borderPx: 0,
      },
      {
        ...secondSrc,
        source: secondSrc.source === "all_span" ? "monitor" : secondSrc.source,
        xPct: x,
        yPct: y,
        wPct: w,
        hPct: h,
        opacity: 1,
        borderPx: 3,
        borderColor: secondSrc.borderColor || "#10b981",
      },
    ];
  }

  if (mode === "overlay") {
    return [
      {
        ...firstSrc,
        source: firstSrc.source === "all_span" ? "monitor" : firstSrc.source,
        xPct: 0,
        yPct: 0,
        wPct: 100,
        hPct: 100,
        opacity: 1,
        borderPx: 0,
      },
      {
        ...secondSrc,
        source: secondSrc.source === "all_span" ? "monitor" : secondSrc.source,
        xPct: 10,
        yPct: 10,
        wPct: 80,
        hPct: 80,
        opacity: secondSrc.opacity < 0.99 ? secondSrc.opacity : 0.45,
        borderPx: 2,
        borderColor: secondSrc.borderColor || "#f59e0b",
      },
    ];
  }

  // custom: ensure at least 2 layers if currently 1
  if (existing.length >= 2) return existing;
  return [firstSrc, secondSrc];
}

export function getOutputDimensions(preset: CastStudioPrefs["outputPreset"]): {
  width: number;
  height: number;
} {
  if (preset === "1080p") return { width: 1920, height: 1080 };
  if (preset === "540p") return { width: 960, height: 540 };
  return { width: 1280, height: 720 };
}

function getLayerDisplayLabel(layer: CastLayerConfig, monitors: CastMonitorInfo[]): string {
  if (layer.source === "window") return "StitchDVR App";
  if (layer.source === "all_span") return "All Monitors Span";
  const mon = monitors.find((m) => m.index === layer.monitorIndex) || monitors[0];
  if (!mon) return `Monitor ${layer.monitorIndex + 1}`;
  return `${mon.name} (${mon.width}x${mon.height})`;
}

export const CastLayoutDesigner: React.FC<CastLayoutDesignerProps> = ({
  prefs,
  monitors,
  onChange,
  isLiveActive = false,
  onApplyLive,
  applyingLive = false,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string>(prefs.layers[0]?.id || "layer-1");
  const dragStateRef = useRef<{
    id: string;
    kind: "move" | "resize";
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const activeLayer =
    prefs.layers.find((l) => l.id === selectedId) || prefs.layers[prefs.layers.length - 1] || prefs.layers[0];

  const handleSelectMode = (mode: CastLayoutMode) => {
    const layers = buildPresetLayers(mode, monitors, prefs.splitRatio, prefs.pipCorner, prefs.layers);
    onChange({
      ...prefs,
      layoutMode: mode,
      layers,
    });
    if (layers.length > 0) {
      setSelectedId(layers[layers.length - 1].id);
    }
  };

  const handlePipCorner = (corner: "br" | "bl" | "tr" | "tl") => {
    const layers = buildPresetLayers("pip", monitors, prefs.splitRatio, corner, prefs.layers);
    onChange({
      ...prefs,
      layoutMode: "pip",
      pipCorner: corner,
      layers,
    });
  };

  const handleSplitRatio = (ratio: number) => {
    const mode = prefs.layoutMode === "split_v" ? "split_v" : "split_h";
    const layers = buildPresetLayers(mode, monitors, ratio, prefs.pipCorner, prefs.layers);
    onChange({
      ...prefs,
      splitRatio: ratio,
      layers,
    });
  };

  const updateLayer = (id: string, patch: Partial<CastLayerConfig>) => {
    const nextLayers = prefs.layers.map((l) => (l.id === id ? { ...l, ...patch } : l));
    onChange({
      ...prefs,
      layers: nextLayers,
    });
  };

  const handleSwapLayers = () => {
    if (prefs.layers.length < 2) return;
    const a = prefs.layers[0];
    const b = prefs.layers[1];
    const next = [...prefs.layers];
    next[0] = {
      ...a,
      source: b.source,
      monitorIndex: b.monitorIndex,
    };
    next[1] = {
      ...b,
      source: a.source,
      monitorIndex: a.monitorIndex,
    };
    onChange({ ...prefs, layers: next });
  };

  const handleMoveZOrder = (id: string, dir: "up" | "down") => {
    const idx = prefs.layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const target = dir === "up" ? idx + 1 : idx - 1;
    if (target < 0 || target >= prefs.layers.length) return;
    const next = [...prefs.layers];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    onChange({ ...prefs, layers: next });
  };

  const handleAddLayer = () => {
    if (prefs.layers.length >= 4) return;
    const idx = prefs.layers.length;
    const monIdx = monitors[idx % Math.max(1, monitors.length)]?.index ?? 0;
    const newLayer: CastLayerConfig = {
      id: `layer-${Date.now()}`,
      source: idx === 1 && monitors.length < 2 ? "window" : "monitor",
      monitorIndex: monIdx,
      xPct: 8 + idx * 8,
      yPct: 8 + idx * 8,
      wPct: 32,
      hPct: 34,
      opacity: 1,
      fit: "contain",
      borderPx: 2,
      borderColor: LAYER_COLORS[idx % LAYER_COLORS.length],
    };
    onChange({
      ...prefs,
      layoutMode: prefs.layoutMode === "single" ? "custom" : prefs.layoutMode,
      layers: [...prefs.layers, newLayer],
    });
    setSelectedId(newLayer.id);
  };

  const handleRemoveLayer = (id: string) => {
    if (prefs.layers.length <= 1) return;
    const next = prefs.layers.filter((l) => l.id !== id);
    onChange({
      ...prefs,
      layoutMode: next.length === 1 ? "single" : prefs.layoutMode,
      layers: next,
    });
    setSelectedId(next[next.length - 1].id);
  };

  const handlePointerDown = (
    e: React.PointerEvent,
    layer: CastLayerConfig,
    kind: "move" | "resize",
  ) => {
    e.stopPropagation();
    setSelectedId(layer.id);
    if (prefs.layoutMode === "all_span") return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      id: layer.id,
      kind,
      startX: e.clientX,
      startY: e.clientY,
      origX: layer.xPct,
      origY: layer.yPct,
      origW: layer.wPct,
      origH: layer.hPct,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const ds = dragStateRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!ds || !rect || rect.width <= 0 || rect.height <= 0) return;

    const dxPct = ((e.clientX - ds.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - ds.startY) / rect.height) * 100;

    if (ds.kind === "move") {
      const xPct = Math.max(0, Math.min(100 - ds.origW, ds.origX + dxPct));
      const yPct = Math.max(0, Math.min(100 - ds.origH, ds.origY + dyPct));
      updateLayer(ds.id, {
        xPct: Math.round(xPct * 10) / 10,
        yPct: Math.round(yPct * 10) / 10,
      });
      if (prefs.layoutMode === "pip" || prefs.layoutMode === "split_h" || prefs.layoutMode === "split_v") {
        onChange({
          ...prefs,
          layoutMode: "custom",
          layers: prefs.layers.map((l) =>
            l.id === ds.id
              ? {
                  ...l,
                  xPct: Math.round(xPct * 10) / 10,
                  yPct: Math.round(yPct * 10) / 10,
                }
              : l,
          ),
        });
      }
    } else {
      const wPct = Math.max(10, Math.min(100 - ds.origX, ds.origW + dxPct));
      const hPct = Math.max(10, Math.min(100 - ds.origY, ds.origH + dyPct));
      const nextLayers = prefs.layers.map((l) =>
        l.id === ds.id
          ? {
              ...l,
              wPct: Math.round(wPct * 10) / 10,
              hPct: Math.round(hPct * 10) / 10,
            }
          : l,
      );
      onChange({
        ...prefs,
        layoutMode: prefs.layoutMode === "single" ? "custom" : prefs.layoutMode,
        layers: nextLayers,
      });
    }
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const sourceOptions = [
    ...monitors.map((m) => ({
      value: `monitor:${m.index}`,
      label: `${m.name} (${m.width}x${m.height})${m.isPrimary ? " Primary" : ""}`,
    })),
    ...(monitors.length === 0 ? [{ value: "monitor:0", label: "Primary Monitor" }] : []),
    { value: "window:0", label: "StitchDVR App Window" },
    { value: "all_span:0", label: "All Monitors Span" },
  ];

  const activeSourceValue =
    activeLayer?.source === "window"
      ? "window:0"
      : activeLayer?.source === "all_span"
        ? "all_span:0"
        : `monitor:${activeLayer?.monitorIndex ?? 0}`;

  return (
    <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-3">
      {/* Header + Live Apply */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-300 font-semibold">
          <Layers className="w-3.5 h-3.5 text-blue-400" />
          <span>Layout Studio ({prefs.layers.length} {prefs.layers.length === 1 ? "layer" : "layers"})</span>
        </div>
        <div className="flex items-center gap-1.5">
          {prefs.layers.length >= 2 && (
            <button
              type="button"
              onClick={handleSwapLayers}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px] font-medium cursor-pointer"
              title="Swap the first two sources"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>Swap</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAddLayer}
            disabled={prefs.layers.length >= 4}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-[10.5px] font-medium cursor-pointer"
            title="Add another monitor or app window layer (max 4)"
          >
            <Plus className="w-3 h-3" />
            <span>Add Layer</span>
          </button>
          {isLiveActive && onApplyLive && (
            <button
              type="button"
              onClick={onApplyLive}
              disabled={applyingLive}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10.5px] font-semibold cursor-pointer"
              title="Push this layout live to your active TV stream"
            >
              <span>{applyingLive ? "Updating..." : "Update Live"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Preset Row */}
      <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
        {PRESET_BUTTONS.map(({ mode, label, title, Icon }) => {
          const active = prefs.layoutMode === mode;
          return (
            <button
              key={mode}
              type="button"
              title={title}
              onClick={() => handleSelectMode(mode)}
              className={`flex flex-col items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg border text-[10px] font-medium cursor-pointer transition-colors ${
                active
                  ? "bg-blue-600/30 border-blue-400/80 text-blue-100"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="leading-none truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Quick Preset Tweaks */}
      {prefs.layoutMode === "pip" && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-zinc-400 font-mono text-[10px] uppercase">PIP Corner:</span>
          {(["tl", "tr", "bl", "br"] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => handlePipCorner(c)}
              className={`px-2 py-0.5 rounded border text-[10.5px] font-medium cursor-pointer uppercase ${
                prefs.pipCorner === c
                  ? "bg-emerald-600/30 border-emerald-400 text-emerald-100"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
              }`}
            >
              {c === "tl" ? "Top Left" : c === "tr" ? "Top Right" : c === "bl" ? "Bottom Left" : "Bottom Right"}
            </button>
          ))}
        </div>
      )}

      {(prefs.layoutMode === "split_h" || prefs.layoutMode === "split_v") && (
        <div className="flex items-center gap-2.5 text-[11px]">
          <span className="text-zinc-400 font-mono text-[10px] uppercase shrink-0">
            Split {prefs.splitRatio}% / {100 - prefs.splitRatio}%
          </span>
          <input
            type="range"
            min={25}
            max={75}
            value={prefs.splitRatio}
            onChange={(e) => handleSplitRatio(Number(e.target.value))}
            className="flex-1 accent-blue-500 cursor-pointer"
          />
        </div>
      )}

      {/* Interactive 16:9 TV Canvas Preview */}
      <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-3 items-start">
        <div className="space-y-1.5">
          <div
            ref={canvasRef}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative w-full aspect-video rounded-lg border border-zinc-700 overflow-hidden select-none touch-none shadow-inner"
            style={{ backgroundColor: prefs.backgroundColor || "#09090b" }}
          >
            {/* Subtle alignment grid */}
            <div
              className="pointer-events-none absolute inset-0 opacity-15"
              style={{
                backgroundImage:
                  "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
                backgroundSize: "25% 25%",
              }}
            />
            {prefs.layers.map((layer, idx) => {
              const isSelected = activeLayer?.id === layer.id;
              const accent = LAYER_COLORS[idx % LAYER_COLORS.length];
              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) => handlePointerDown(e, layer, "move")}
                  style={{
                    left: `${layer.xPct}%`,
                    top: `${layer.yPct}%`,
                    width: `${layer.wPct}%`,
                    height: `${layer.hPct}%`,
                    opacity: Math.max(0.18, layer.opacity),
                    borderColor: layer.borderPx > 0 ? layer.borderColor : accent,
                    borderWidth: `${isSelected ? Math.max(2, Math.min(4, layer.borderPx || 2)) : Math.max(1, Math.min(3, layer.borderPx || 1))}px`,
                    zIndex: idx + 1,
                    backgroundColor: isSelected ? `${accent}30` : `${accent}18`,
                  }}
                  className="absolute border-solid rounded-[3px] cursor-move flex flex-col items-center justify-center p-1 overflow-hidden transition-shadow"
                  title="Drag to move, drag bottom-right corner to resize"
                >
                  <div className="flex items-center gap-1 text-[9.5px] font-semibold text-white drop-shadow truncate max-w-full">
                    {layer.source === "window" ? (
                      <AppWindow className="w-3 h-3 shrink-0" />
                    ) : (
                      <Monitor className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">{getLayerDisplayLabel(layer, monitors)}</span>
                  </div>
                  <div className="text-[8.5px] font-mono text-zinc-200/90 mt-0.5">
                    L{idx + 1} · {Math.round(layer.opacity * 100)}%
                  </div>

                  {prefs.layoutMode !== "all_span" && (
                    <div
                      onPointerDown={(e) => handlePointerDown(e, layer, "resize")}
                      className="absolute right-0 bottom-0 w-3.5 h-3.5 bg-white/85 hover:bg-blue-400 border border-zinc-900 rounded-tl cursor-nwse-resize"
                      title="Drag to resize layer"
                    />
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-zinc-500 flex items-center justify-between">
            <span>Drag boxes to position. Drag corner handle to resize.</span>
            <span className="font-mono">
              {getOutputDimensions(prefs.outputPreset).width}x{getOutputDimensions(prefs.outputPreset).height}
            </span>
          </p>
        </div>

        {/* Selected Layer Inspector */}
        {activeLayer && (
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-lg p-2.5 space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                {prefs.layers.map((l, idx) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedId(l.id)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer border ${
                      activeLayer.id === l.id
                        ? "bg-blue-600/35 border-blue-400 text-white"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400"
                    }`}
                  >
                    L{idx + 1}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleMoveZOrder(activeLayer.id, "down")}
                  className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
                  title="Send layer backward"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveZOrder(activeLayer.id, "up")}
                  className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
                  title="Bring layer forward"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                {prefs.layers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveLayer(activeLayer.id)}
                    className="p-1 rounded bg-red-950/70 hover:bg-red-900 text-red-300 cursor-pointer"
                    title="Remove selected layer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[9.5px] font-mono uppercase text-zinc-400 block">Source</label>
              <select
                value={activeSourceValue}
                onChange={(e) => {
                  const [kind, idxStr] = e.target.value.split(":");
                  const monIdx = parseInt(idxStr || "0", 10) || 0;
                  updateLayer(activeLayer.id, {
                    source: kind === "window" ? "window" : kind === "all_span" ? "all_span" : "monitor",
                    monitorIndex: monIdx,
                  });
                }}
                className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-[11px] text-white outline-none"
              >
                {sourceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[9.5px] font-mono uppercase text-zinc-400 block">Fit</label>
                <select
                  value={activeLayer.fit}
                  onChange={(e) =>
                    updateLayer(activeLayer.id, {
                      fit: e.target.value as "contain" | "cover" | "stretch",
                    })
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 text-[10.5px] text-white outline-none"
                >
                  <option value="contain">Contain</option>
                  <option value="cover">Cover (Crop)</option>
                  <option value="stretch">Stretch</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[9.5px] font-mono uppercase text-zinc-400 block">
                  Border ({activeLayer.borderPx}px)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="range"
                    min={0}
                    max={10}
                    value={activeLayer.borderPx}
                    onChange={(e) =>
                      updateLayer(activeLayer.id, { borderPx: Number(e.target.value) })
                    }
                    className="flex-1 accent-blue-500 cursor-pointer"
                  />
                  <input
                    type="color"
                    value={activeLayer.borderColor || "#3b82f6"}
                    onChange={(e) =>
                      updateLayer(activeLayer.id, { borderColor: e.target.value })
                    }
                    className="w-5 h-5 rounded border border-zinc-700 bg-transparent cursor-pointer shrink-0"
                    title="Border color"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="flex justify-between text-[9.5px] font-mono text-zinc-400">
                <span>OPACITY</span>
                <span>{Math.round(activeLayer.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(activeLayer.opacity * 100)}
                onChange={(e) =>
                  updateLayer(activeLayer.id, { opacity: Number(e.target.value) / 100 })
                }
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {prefs.layoutMode !== "all_span" && (
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-0.5">
                <div>
                  <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                    <span>X</span>
                    <span>{Math.round(activeLayer.xPct)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, Math.round(100 - activeLayer.wPct))}
                    value={Math.round(activeLayer.xPct)}
                    onChange={(e) => updateLayer(activeLayer.id, { xPct: Number(e.target.value) })}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                    <span>Y</span>
                    <span>{Math.round(activeLayer.yPct)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, Math.round(100 - activeLayer.hPct))}
                    value={Math.round(activeLayer.yPct)}
                    onChange={(e) => updateLayer(activeLayer.id, { yPct: Number(e.target.value) })}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                    <span>W</span>
                    <span>{Math.round(activeLayer.wPct)}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={Math.max(10, Math.round(100 - activeLayer.xPct))}
                    value={Math.round(activeLayer.wPct)}
                    onChange={(e) => updateLayer(activeLayer.id, { wPct: Number(e.target.value) })}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                    <span>H</span>
                    <span>{Math.round(activeLayer.hPct)}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={Math.max(10, Math.round(100 - activeLayer.yPct))}
                    value={Math.round(activeLayer.hPct)}
                    onChange={(e) => updateLayer(activeLayer.id, { hPct: Number(e.target.value) })}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Output Quality Bar */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80 text-[10.5px]">
        <div className="flex items-center gap-1">
          <span className="font-mono text-zinc-400 uppercase text-[9.5px]">Res:</span>
          <select
            value={prefs.outputPreset}
            onChange={(e) => {
              const p = e.target.value as CastStudioPrefs["outputPreset"];
              onChange({
                ...prefs,
                outputPreset: p,
                bitrateKbps: p === "1080p" ? 6500 : p === "540p" ? 2500 : 4000,
              });
            }}
            className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-white outline-none"
          >
            <option value="540p">540p (Fastest)</option>
            <option value="720p">720p (Balanced)</option>
            <option value="1080p">1080p (Crisp)</option>
          </select>
        </div>

        <div className="flex items-center gap-1">
          <span className="font-mono text-zinc-400 uppercase text-[9.5px]">FPS:</span>
          <select
            value={prefs.fps}
            onChange={(e) => onChange({ ...prefs, fps: Number(e.target.value) })}
            className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-white outline-none"
          >
            <option value={15}>15 fps</option>
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
            <option value={60}>60 fps (Games)</option>
          </select>
        </div>

        <div className="flex items-center gap-1">
          <span className="font-mono text-zinc-400 uppercase text-[9.5px]">Bitrate:</span>
          <select
            value={prefs.bitrateKbps}
            onChange={(e) => onChange({ ...prefs, bitrateKbps: Number(e.target.value) })}
            className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-white outline-none"
          >
            <option value={2000}>2 Mbps</option>
            <option value={4000}>4 Mbps</option>
            <option value={6500}>6.5 Mbps</option>
            <option value={10000}>10 Mbps</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => onChange({ ...prefs, showCursor: !prefs.showCursor })}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
            prefs.showCursor
              ? "bg-blue-600/25 border-blue-400/70 text-blue-100"
              : "bg-zinc-900 border-zinc-700 text-zinc-400"
          }`}
          title="Show or hide mouse cursor in cast stream"
        >
          <MousePointer2 className="w-3 h-3" />
          <span>{prefs.showCursor ? "Cursor On" : "Cursor Off"}</span>
        </button>

        <div className="flex items-center gap-1 ml-auto">
          <span className="font-mono text-zinc-400 uppercase text-[9.5px]">BG:</span>
          <input
            type="color"
            value={prefs.backgroundColor || "#09090b"}
            onChange={(e) => onChange({ ...prefs, backgroundColor: e.target.value })}
            className="w-5 h-5 rounded border border-zinc-700 bg-transparent cursor-pointer"
            title="Canvas background color behind letterboxed screens"
          />
        </div>
      </div>
    </div>
  );
};
