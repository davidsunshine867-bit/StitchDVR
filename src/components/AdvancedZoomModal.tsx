import React, { useState, useEffect, useRef, useMemo } from "react";
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { createPortal } from "react-dom";
import {
  X,
  Lock,
  Unlock,
  RotateCcw,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  MoveVertical,
  Crop,
  Monitor,
  AppWindow,
  Crosshair,
  GripHorizontal,
  Link2,
  Scan,
  ArrowUpDown,
  ArrowLeftRight,
} from "lucide-react";

export interface VideoCropEdges {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface AdvancedZoomGeometry {
  aspectLocked: boolean;
  zoomX: number;
  zoomY: number;
  panX: number;
  panY: number;
  crop: VideoCropEdges;
  activeAspectLabel: string | null;
}

export const DEFAULT_VIDEO_CROP: VideoCropEdges = {
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

export const DEFAULT_ADVANCED_ZOOM: AdvancedZoomGeometry = {
  aspectLocked: true,
  zoomX: 1,
  zoomY: 1,
  panX: 0,
  panY: 0,
  crop: { ...DEFAULT_VIDEO_CROP },
  activeAspectLabel: null,
};

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function clamp2(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return round2(Math.max(min, Math.min(max, val)));
}

export function hasActiveCropEdges(crop: VideoCropEdges): boolean {
  return (
    crop.top > 0.001 ||
    crop.bottom > 0.001 ||
    crop.left > 0.001 ||
    crop.right > 0.001
  );
}

export function isAdvancedZoomModified(state: AdvancedZoomGeometry): boolean {
  return (
    !state.aspectLocked ||
    Math.abs(state.zoomX - 1) > 0.005 ||
    Math.abs(state.zoomY - 1) > 0.005 ||
    Math.abs(state.panX) > 0.05 ||
    Math.abs(state.panY) > 0.05 ||
    hasActiveCropEdges(state.crop)
  );
}

export function computeMediaClipPath(
  crop: VideoCropEdges,
  viewportW: number,
  viewportH: number,
  sourceW: number,
  sourceH: number,
  rotationDeg: number,
): string | undefined {
  if (!hasActiveCropEdges(crop)) return undefined;

  const normRot = ((Math.round((rotationDeg || 0) / 90) * 90) % 360 + 360) % 360;
  let mTop = crop.top;
  let mRight = crop.right;
  let mBottom = crop.bottom;
  let mLeft = crop.left;

  if (normRot === 90) {
    mTop = crop.right;
    mRight = crop.bottom;
    mBottom = crop.left;
    mLeft = crop.top;
  } else if (normRot === 180) {
    mTop = crop.bottom;
    mRight = crop.left;
    mBottom = crop.top;
    mLeft = crop.right;
  } else if (normRot === 270) {
    mTop = crop.left;
    mRight = crop.top;
    mBottom = crop.right;
    mLeft = crop.bottom;
  }

  let elTop = mTop;
  let elRight = mRight;
  let elBottom = mBottom;
  let elLeft = mLeft;

  if (viewportW > 0 && viewportH > 0 && sourceW > 0 && sourceH > 0) {
    const scale = Math.min(viewportW / sourceW, viewportH / sourceH);
    const fittedW = sourceW * scale;
    const fittedH = sourceH * scale;
    const fracW = Math.max(0.01, fittedW / viewportW);
    const fracH = Math.max(0.01, fittedH / viewportH);
    const padXPct = ((1 - fracW) / 2) * 100;
    const padYPct = ((1 - fracH) / 2) * 100;

    elTop = padYPct + mTop * fracH;
    elBottom = padYPct + mBottom * fracH;
    elLeft = padXPct + mLeft * fracW;
    elRight = padXPct + mRight * fracW;
  }

  return `inset(${elTop.toFixed(3)}% ${elRight.toFixed(3)}% ${elBottom.toFixed(3)}% ${elLeft.toFixed(3)}%)`;
}

interface PrecisionControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  unit?: string;
  accentClass?: string;
  icon?: React.ReactNode;
  onChange: (nextVal: number) => void;
}

const PrecisionControl: React.FC<PrecisionControlProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  unit = "",
  accentClass = "accent-emerald-500",
  icon,
  onChange,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [textVal, setTextVal] = useState(value.toFixed(2));

  useEffect(() => {
    if (!isFocused) {
      setTextVal(value.toFixed(2));
    }
  }, [value, isFocused]);

  const isModified = Math.abs(value - defaultValue) > 0.005;

  const commitText = (raw: string) => {
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed)) {
      const clamped = clamp2(parsed, min, max);
      onChange(clamped);
      setTextVal(clamped.toFixed(2));
    } else {
      setTextVal(value.toFixed(2));
    }
  };

  return (
    <div className="space-y-1 select-none">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <button
          type="button"
          onDoubleClick={() => onChange(defaultValue)}
          className={`flex items-center gap-1.5 font-medium text-left cursor-pointer transition-colors ${
            isModified ? "text-emerald-300" : "text-zinc-300"
          }`}
          title="Double-click label to reset to default"
        >
          {icon}
          <span>{label}</span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {isModified && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              className="p-0.5 rounded text-zinc-500 hover:text-emerald-300 hover:bg-zinc-800/80 transition-colors cursor-pointer"
              title={`Reset ${label} to ${defaultValue.toFixed(2)}${unit}`}
            >
              <RotateCcw className="w-2.5 h-2.5" />
            </button>
          )}
          <div className="flex items-center bg-zinc-950 border border-zinc-700/80 focus-within:border-emerald-500 rounded-md px-1.5 py-0.5">
            <input
              type="number"
              min={min}
              max={max}
              step={step}
              value={isFocused ? textVal : value.toFixed(2)}
              onFocus={(e) => {
                setIsFocused(true);
                setTextVal(value.toFixed(2));
                e.currentTarget.select();
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setTextVal(raw);
                const parsed = parseFloat(raw);
                if (Number.isFinite(parsed)) {
                  onChange(clamp2(parsed, min, max));
                }
              }}
              onBlur={() => {
                setIsFocused(false);
                commitText(textVal);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  commitText(textVal);
                  e.currentTarget.blur();
                } else if (e.key === "Escape") {
                  setIsFocused(false);
                  setTextVal(value.toFixed(2));
                  e.currentTarget.blur();
                }
              }}
              className="w-[62px] bg-transparent text-right font-mono text-[11px] font-semibold text-zinc-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            {unit && (
              <span className="text-[9.5px] font-mono text-zinc-500 ml-0.5 select-none">
                {unit}
              </span>
            )}
          </div>
        </div>
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, value))}
        onDoubleClick={() => onChange(defaultValue)}
        onChange={(e) => onChange(clamp2(parseFloat(e.target.value), min, max))}
        className={`w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer ${accentClass}`}
      />
    </div>
  );
};

interface AspectPresetDef {
  id: string;
  label: string;
  sublabel?: string;
  ratio: number | "native" | "window" | "monitor";
}

const ASPECT_PRESETS: AspectPresetDef[] = [
  { id: "native", label: "Native", sublabel: "Source", ratio: "native" },
  { id: "16:9", label: "16:9", sublabel: "HD / UHD", ratio: 16 / 9 },
  { id: "16:10", label: "16:10", sublabel: "Studio", ratio: 16 / 10 },
  { id: "21:9", label: "21:9", sublabel: "Ultrawide", ratio: 21 / 9 },
  { id: "32:9", label: "32:9", sublabel: "Super UW", ratio: 32 / 9 },
  { id: "2.39:1", label: "2.39:1", sublabel: "Cinema", ratio: 2.39 },
  { id: "4:3", label: "4:3", sublabel: "Classic", ratio: 4 / 3 },
  { id: "3:2", label: "3:2", sublabel: "Photo", ratio: 3 / 2 },
  { id: "5:4", label: "5:4", sublabel: "Monitor", ratio: 5 / 4 },
  { id: "1:1", label: "1:1", sublabel: "Square", ratio: 1 },
  { id: "4:5", label: "4:5", sublabel: "Portrait", ratio: 4 / 5 },
  { id: "9:16", label: "9:16", sublabel: "Vertical", ratio: 9 / 16 },
  { id: "window", label: "Window AR", sublabel: "Viewport", ratio: "window" },
  { id: "monitor", label: "Monitor AR", sublabel: "Screen", ratio: "monitor" },
];

type AspectApplyMode = "stretch" | "crop_fit" | "crop_fill";

export interface AdvancedZoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  geometry: AdvancedZoomGeometry;
  onChangeGeometry: (
    updater:
      | AdvancedZoomGeometry
      | ((prev: AdvancedZoomGeometry) => AdvancedZoomGeometry),
  ) => void;
  viewportSize: { w: number; h: number };
  mediaNaturalSize: { w: number; h: number };
  rotation: number;
}

export const AdvancedZoomModal: React.FC<AdvancedZoomModalProps> = ({
  isOpen,
  onClose,
  geometry,
  onChangeGeometry,
  viewportSize,
  mediaNaturalSize,
  rotation,
}) => {
  const surfaceWin = useSurfaceWindow();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [linkSymVerticalCrop, setLinkSymVerticalCrop] = useState(false);
  const [linkSymHorizontalCrop, setLinkSymHorizontalCrop] = useState(false);
  const [aspectApplyMode, setAspectApplyMode] =
    useState<AspectApplyMode>("crop_fill");
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        !target?.closest("[data-advanced-zoom-trigger]")
      ) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onMove = (e: MouseEvent) => {
      if (!dragStateRef.current) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      const panelW = panelRef.current?.offsetWidth || 460;
      const panelH = panelRef.current?.offsetHeight || 520;
      const maxX = Math.max(8, surfaceWin.innerWidth - Math.min(panelW, 180));
      const maxY = Math.max(8, surfaceWin.innerHeight - Math.min(panelH, 120));
      setPanelPos({
        x: Math.max(8, Math.min(maxX, dragStateRef.current.origX + dx)),
        y: Math.max(8, Math.min(maxY, dragStateRef.current.origY + dy)),
      });
    };
    const onUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isOpen]);

  const metrics = useMemo(() => {
    const vpW = Math.max(1, viewportSize.w || surfaceWin.innerWidth || 1280);
    const vpH = Math.max(1, viewportSize.h || surfaceWin.innerHeight || 720);
    const rawW = mediaNaturalSize.w > 0 ? mediaNaturalSize.w : 1920;
    const rawH = mediaNaturalSize.h > 0 ? mediaNaturalSize.h : 1080;
    const normRot = ((Math.round((rotation || 0) / 90) * 90) % 360 + 360) % 360;
    const isQuarter = normRot === 90 || normRot === 270;
    const visNatW = isQuarter ? rawH : rawW;
    const visNatH = isQuarter ? rawW : rawH;
    const containScale = Math.min(vpW / visNatW, vpH / visNatH);
    const baseW = visNatW * containScale;
    const baseH = visNatH * containScale;

    const screenW =
      typeof window !== "undefined" && window.screen?.width
        ? window.screen.width
        : 1920;
    const screenH =
      typeof window !== "undefined" && window.screen?.height
        ? window.screen.height
        : 1080;

    const fracW = Math.max(
      0.02,
      (100 - geometry.crop.left - geometry.crop.right) / 100,
    );
    const fracH = Math.max(
      0.02,
      (100 - geometry.crop.top - geometry.crop.bottom) / 100,
    );
    const croppedBaseW = baseW * fracW;
    const croppedBaseH = baseH * fracH;

    const cropCenterShiftX = ((geometry.crop.left - geometry.crop.right) / 200) * baseW;
    const cropCenterShiftY = ((geometry.crop.top - geometry.crop.bottom) / 200) * baseH;

    const effectiveW = croppedBaseW * geometry.zoomX;
    const effectiveH = croppedBaseH * geometry.zoomY;
    const effectiveAR = effectiveH > 0 ? effectiveW / effectiveH : 16 / 9;

    return {
      vpW,
      vpH,
      visNatW,
      visNatH,
      baseW,
      baseH,
      screenW,
      screenH,
      croppedBaseW,
      croppedBaseH,
      cropCenterShiftX,
      cropCenterShiftY,
      effectiveAR,
      nativeAR: visNatW / visNatH,
      windowAR: vpW / vpH,
      monitorAR: screenW / screenH,
    };
  }, [viewportSize, mediaNaturalSize, rotation, geometry]);

  if (!isOpen) return null;

  const panRangeX = Math.max(1200, Math.round(metrics.vpW * 1.5));
  const panRangeY = Math.max(1200, Math.round(metrics.vpH * 1.5));

  const updateZoomX = (val: number) => {
    const z = clamp2(val, 0.1, 10);
    onChangeGeometry((prev) => ({
      ...prev,
      zoomX: z,
      zoomY: prev.aspectLocked ? z : prev.zoomY,
      activeAspectLabel: null,
    }));
  };

  const updateZoomY = (val: number) => {
    const z = clamp2(val, 0.1, 10);
    onChangeGeometry((prev) => ({
      ...prev,
      zoomY: z,
      zoomX: prev.aspectLocked ? z : prev.zoomX,
      activeAspectLabel: null,
    }));
  };

  const toggleAspectLock = () => {
    onChangeGeometry((prev) => {
      const nextLocked = !prev.aspectLocked;
      if (nextLocked) {
        const uniform = clamp2((prev.zoomX + prev.zoomY) / 2, 0.1, 10);
        return {
          ...prev,
          aspectLocked: true,
          zoomX: uniform,
          zoomY: uniform,
        };
      }
      return {
        ...prev,
        aspectLocked: false,
      };
    });
  };

  const updateCropEdge = (edge: keyof VideoCropEdges, rawVal: number) => {
    const val = clamp2(rawVal, 0, 95);
    onChangeGeometry((prev) => {
      const nextCrop = { ...prev.crop };
      if (edge === "top") {
        if (linkSymVerticalCrop) {
          const capped = Math.min(49, val);
          nextCrop.top = capped;
          nextCrop.bottom = capped;
        } else {
          nextCrop.top = Math.min(val, round2(98 - nextCrop.bottom));
        }
      } else if (edge === "bottom") {
        if (linkSymVerticalCrop) {
          const capped = Math.min(49, val);
          nextCrop.top = capped;
          nextCrop.bottom = capped;
        } else {
          nextCrop.bottom = Math.min(val, round2(98 - nextCrop.top));
        }
      } else if (edge === "left") {
        if (linkSymHorizontalCrop) {
          const capped = Math.min(49, val);
          nextCrop.left = capped;
          nextCrop.right = capped;
        } else {
          nextCrop.left = Math.min(val, round2(98 - nextCrop.right));
        }
      } else if (edge === "right") {
        if (linkSymHorizontalCrop) {
          const capped = Math.min(49, val);
          nextCrop.left = capped;
          nextCrop.right = capped;
        } else {
          nextCrop.right = Math.min(val, round2(98 - nextCrop.left));
        }
      }
      return {
        ...prev,
        crop: nextCrop,
        activeAspectLabel: null,
      };
    });
  };

  // Smart Fit / Fill Actions
  const handleFitContain = () => {
    onChangeGeometry((prev) => {
      const s = clamp2(
        Math.min(
          metrics.vpW / metrics.croppedBaseW,
          metrics.vpH / metrics.croppedBaseH,
        ),
        0.1,
        10,
      );
      const finalScale = hasActiveCropEdges(prev.crop) ? s : 1;
      return {
        ...prev,
        aspectLocked: true,
        zoomX: finalScale,
        zoomY: finalScale,
        panX: hasActiveCropEdges(prev.crop)
          ? round2(-metrics.cropCenterShiftX * finalScale)
          : 0,
        panY: hasActiveCropEdges(prev.crop)
          ? round2(-metrics.cropCenterShiftY * finalScale)
          : 0,
        activeAspectLabel: "Fit",
      };
    });
  };

  const handleFillCoverWithCrop = () => {
    onChangeGeometry((prev) => {
      const s = clamp2(
        Math.max(
          metrics.vpW / metrics.croppedBaseW,
          metrics.vpH / metrics.croppedBaseH,
        ),
        0.1,
        10,
      );
      return {
        ...prev,
        aspectLocked: true,
        zoomX: s,
        zoomY: s,
        panX: round2(-metrics.cropCenterShiftX * s),
        panY: round2(-metrics.cropCenterShiftY * s),
        activeAspectLabel: "Fill (Cover)",
      };
    });
  };

  const handleStretchFillNoCrop = () => {
    onChangeGeometry((prev) => {
      const zx = clamp2(metrics.vpW / metrics.croppedBaseW, 0.1, 10);
      const zy = clamp2(metrics.vpH / metrics.croppedBaseH, 0.1, 10);
      return {
        ...prev,
        aspectLocked: false,
        zoomX: zx,
        zoomY: zy,
        panX: round2(-metrics.cropCenterShiftX * zx),
        panY: round2(-metrics.cropCenterShiftY * zy),
        activeAspectLabel: "Fill w/o Crop",
      };
    });
  };

  const handleFillVertically = () => {
    onChangeGeometry((prev) => {
      const zy = clamp2(metrics.vpH / metrics.croppedBaseH, 0.1, 10);
      const zx = prev.aspectLocked ? zy : prev.zoomX;
      return {
        ...prev,
        zoomX: zx,
        zoomY: zy,
        panX: prev.aspectLocked
          ? round2(-metrics.cropCenterShiftX * zx)
          : prev.panX,
        panY: round2(-metrics.cropCenterShiftY * zy),
        activeAspectLabel: "Fill Vertical",
      };
    });
  };

  const handleFillHorizontally = () => {
    onChangeGeometry((prev) => {
      const zx = clamp2(metrics.vpW / metrics.croppedBaseW, 0.1, 10);
      const zy = prev.aspectLocked ? zx : prev.zoomY;
      return {
        ...prev,
        zoomX: zx,
        zoomY: zy,
        panX: round2(-metrics.cropCenterShiftX * zx),
        panY: prev.aspectLocked
          ? round2(-metrics.cropCenterShiftY * zy)
          : prev.panY,
        activeAspectLabel: "Fill Horizontal",
      };
    });
  };

  const handleMatchWindowFill = () => {
    const zx = clamp2(metrics.vpW / metrics.croppedBaseW, 0.1, 10);
    const zy = clamp2(metrics.vpH / metrics.croppedBaseH, 0.1, 10);
    onChangeGeometry((prev) => ({
      ...prev,
      aspectLocked: false,
      zoomX: zx,
      zoomY: zy,
      panX: round2(-metrics.cropCenterShiftX * zx),
      panY: round2(-metrics.cropCenterShiftY * zy),
      activeAspectLabel: "Window AR",
    }));
  };

  const handleMatchMonitorFill = () => {
    applyAspectPreset(
      { id: "monitor", label: "Monitor AR", ratio: "monitor" },
      "stretch",
      true,
    );
  };

  const applyAspectPreset = (
    preset: AspectPresetDef,
    modeOverride?: AspectApplyMode,
    forceFillScreen?: boolean,
  ) => {
    const targetRatio =
      preset.ratio === "native"
        ? metrics.nativeAR
        : preset.ratio === "window"
          ? metrics.windowAR
          : preset.ratio === "monitor"
            ? metrics.monitorAR
            : preset.ratio;

    const mode = modeOverride || aspectApplyMode;

    if (preset.ratio === "native") {
      onChangeGeometry({
        ...DEFAULT_ADVANCED_ZOOM,
        activeAspectLabel: "Native",
      });
      return;
    }

    if (mode === "stretch") {
      // Stretch horizontally/vertically without changing crop
      const baseAR = metrics.croppedBaseW / metrics.croppedBaseH;
      let zx = 1;
      let zy = 1;
      if (forceFillScreen) {
        // Fit targetRatio inside viewport & maximize to fill
        const targetContainW =
          metrics.vpW / metrics.vpH > targetRatio
            ? metrics.vpH * targetRatio
            : metrics.vpW;
        const targetContainH = targetContainW / targetRatio;
        const fillBoost = Math.max(
          metrics.vpW / targetContainW,
          metrics.vpH / targetContainH,
        );
        zx = (targetContainW * fillBoost) / metrics.croppedBaseW;
        zy = (targetContainH * fillBoost) / metrics.croppedBaseH;
      } else {
        // Maximize targetRatio box inside viewport cleanly
        const targetContainW =
          metrics.vpW / metrics.vpH > targetRatio
            ? metrics.vpH * targetRatio
            : metrics.vpW;
        const targetContainH = targetContainW / targetRatio;
        zx = targetContainW / metrics.croppedBaseW;
        zy = targetContainH / metrics.croppedBaseH;
        void baseAR;
      }
      const czx = clamp2(zx, 0.1, 10);
      const czy = clamp2(zy, 0.1, 10);
      onChangeGeometry((prev) => ({
        ...prev,
        aspectLocked: false,
        zoomX: czx,
        zoomY: czy,
        panX: round2(-metrics.cropCenterShiftX * czx),
        panY: round2(-metrics.cropCenterShiftY * czy),
        activeAspectLabel: preset.label,
      }));
      return;
    }

    // Crop-based AR ("crop_fit" or "crop_fill") keeping aspectLocked=true and 0 distortion
    const srcAR = metrics.nativeAR;
    let nextCrop: VideoCropEdges = { top: 0, bottom: 0, left: 0, right: 0 };
    if (srcAR > targetRatio + 0.001) {
      // Source is wider than target -> crop left & right symmetrically
      const trimEachPct = round2(((1 - targetRatio / srcAR) / 2) * 100);
      nextCrop.left = Math.max(0, Math.min(48, trimEachPct));
      nextCrop.right = Math.max(0, Math.min(48, trimEachPct));
    } else if (srcAR < targetRatio - 0.001) {
      // Source is taller than target -> crop top & bottom symmetrically
      const trimEachPct = round2(((1 - srcAR / targetRatio) / 2) * 100);
      nextCrop.top = Math.max(0, Math.min(48, trimEachPct));
      nextCrop.bottom = Math.max(0, Math.min(48, trimEachPct));
    }

    const newVisW =
      metrics.baseW * Math.max(0.02, (100 - nextCrop.left - nextCrop.right) / 100);
    const newVisH =
      metrics.baseH * Math.max(0.02, (100 - nextCrop.top - nextCrop.bottom) / 100);

    const scale =
      mode === "crop_fill"
        ? Math.max(metrics.vpW / newVisW, metrics.vpH / newVisH)
        : Math.min(metrics.vpW / newVisW, metrics.vpH / newVisH);
    const clampedScale = clamp2(scale, 0.1, 10);

    onChangeGeometry({
      aspectLocked: true,
      zoomX: clampedScale,
      zoomY: clampedScale,
      panX: 0,
      panY: 0,
      crop: nextCrop,
      activeAspectLabel: preset.label,
    });
  };

  const handleCenterCropPan = () => {
    onChangeGeometry((prev) => ({
      ...prev,
      panX: round2(-metrics.cropCenterShiftX * prev.zoomX),
      panY: round2(-metrics.cropCenterShiftY * prev.zoomY),
    }));
  };

  const handleResetAll = () => {
    onChangeGeometry({ ...DEFAULT_ADVANCED_ZOOM });
  };

  const portalTarget =
    typeof document !== "undefined"
      ? (document.fullscreenElement as HTMLElement | null) || surfacePortalTarget(surfaceWin)
      : null;

  if (!portalTarget) return null;

  const modalContent = (
    <div
      ref={panelRef}
      data-advanced-zoom-ui="true"
      data-interactive="true"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={
        panelPos
          ? { left: `${panelPos.x}px`, top: `${panelPos.y}px` }
          : { right: "16px", top: "64px" }
      }
      className="fixed z-[100060] w-[470px] max-w-[96vw] max-h-[85vh] flex flex-col bg-zinc-950/95 backdrop-blur-xl border border-zinc-700/90 rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.92)] text-zinc-100 overflow-hidden stitch-force-cursor animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Draggable Header */}
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          const rect = panelRef.current?.getBoundingClientRect();
          if (!rect) return;
          dragStateRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: rect.left,
            origY: rect.top,
          };
        }}
        className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2 cursor-move select-none shrink-0"
        title="Drag header to reposition Advanced Zoom window"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
            <Scan className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-xs font-bold text-white tracking-wide uppercase">
                Advanced Zoom & Framing
              </h3>
              <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            </div>
            <p className="text-[10px] font-mono text-zinc-400 truncate">
              {metrics.visNatW}×{metrics.visNatH} • Eff AR{" "}
              {metrics.effectiveAR.toFixed(2)}:1 • {geometry.zoomX.toFixed(2)}×
              {geometry.zoomY.toFixed(2)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleResetAll}
            className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            title="Reset all zoom, position, aspect ratio lock, and edge crops"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset All</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer transition-colors"
            title="Close Advanced Zoom (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Controls Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 member-menu-scrollbar">
        {/* 1. Quick Fill & Fit Actions */}
        <section className="space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-zinc-400">
            <span className="flex items-center gap-1.5 font-bold text-zinc-300">
              <Maximize2 className="w-3 h-3 text-emerald-400" />
              <span>Quick Fit & Fill Modes</span>
            </span>
            <span className="text-zinc-500">
              Win {metrics.vpW}×{metrics.vpH}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={handleFitContain}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-[10.5px] font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title="Fit active media cleanly inside window without cropping"
            >
              <Minimize2 className="w-3 h-3 text-zinc-400 shrink-0" />
              <span>Fit (1:1)</span>
            </button>

            <button
              type="button"
              onClick={handleFillCoverWithCrop}
              className="px-2 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/60 hover:border-emerald-500 text-[10.5px] font-semibold text-emerald-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title="Lock aspect ratio and zoom uniformly to fill the entire space (crops excess edges)"
            >
              <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>Fill w/ Crop</span>
            </button>

            <button
              type="button"
              onClick={handleStretchFillNoCrop}
              className="px-2 py-1.5 rounded-lg bg-blue-950/60 hover:bg-blue-900/70 border border-blue-700/60 hover:border-blue-500 text-[10.5px] font-semibold text-blue-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title="Unlock aspect ratio and stretch independently to fill 100% width & height with zero cropping"
            >
              <Unlock className="w-3 h-3 text-blue-400 shrink-0" />
              <span>Fill w/o Crop</span>
            </button>

            <button
              type="button"
              onClick={handleFillVertically}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-[10.5px] font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title="Scale height to fill 100% vertically (respects Aspect Lock)"
            >
              <ArrowUpDown className="w-3 h-3 text-cyan-400 shrink-0" />
              <span>Fill Vertical</span>
            </button>

            <button
              type="button"
              onClick={handleFillHorizontally}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-[10.5px] font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title="Scale width to fill 100% horizontally (respects Aspect Lock)"
            >
              <ArrowLeftRight className="w-3 h-3 text-cyan-400 shrink-0" />
              <span>Fill Horiz</span>
            </button>

            <button
              type="button"
              onClick={handleMatchWindowFill}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-[10.5px] font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title={`Fill & match player window aspect ratio (${metrics.windowAR.toFixed(2)}:1)`}
            >
              <AppWindow className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Match Win</span>
            </button>

            <button
              type="button"
              onClick={handleMatchMonitorFill}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-[10.5px] font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title={`Match monitor aspect ratio (${metrics.screenW}×${metrics.screenH} = ${metrics.monitorAR.toFixed(2)}:1)`}
            >
              <Monitor className="w-3 h-3 text-purple-400 shrink-0" />
              <span>Match Mon</span>
            </button>

            <button
              type="button"
              onClick={handleCenterCropPan}
              className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-[10.5px] font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer transition-all"
              title="Center horizontal & vertical position on current cropped area"
            >
              <Crosshair className="w-3 h-3 text-pink-400 shrink-0" />
              <span>Center Pan</span>
            </button>
          </div>
        </section>

        {/* 2. Zoom Controls (Horizontal & Vertical + Aspect Ratio Lock) */}
        <section className="bg-zinc-900/60 border border-zinc-800/90 rounded-xl p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
              <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Scale & Aspect Ratio</span>
            </span>

            <button
              type="button"
              onClick={toggleAspectLock}
              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border flex items-center gap-1.5 cursor-pointer transition-all ${
                geometry.aspectLocked
                  ? "bg-emerald-600/25 border-emerald-500/70 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                  : "bg-amber-600/25 border-amber-500/70 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
              }`}
              title={
                geometry.aspectLocked
                  ? "Aspect ratio is LOCKED (click to unlock independent horizontal/vertical zoom)"
                  : "Aspect ratio is UNLOCKED (horizontal & vertical zoom move independently; click to lock)"
              }
            >
              {geometry.aspectLocked ? (
                <>
                  <Lock className="w-3 h-3" />
                  <span>Aspect Locked</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3 h-3" />
                  <span>Aspect Unlocked</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-2.5">
            <PrecisionControl
              label="Horizontal Zoom (X)"
              value={geometry.zoomX}
              min={0.1}
              max={10}
              step={0.01}
              defaultValue={1}
              unit="x"
              accentClass="accent-emerald-500"
              icon={<MoveHorizontal className="w-3 h-3 text-emerald-400" />}
              onChange={updateZoomX}
            />
            <PrecisionControl
              label="Vertical Zoom (Y)"
              value={geometry.zoomY}
              min={0.1}
              max={10}
              step={0.01}
              defaultValue={1}
              unit="x"
              accentClass="accent-cyan-500"
              icon={<MoveVertical className="w-3 h-3 text-cyan-400" />}
              onChange={updateZoomY}
            />
          </div>
        </section>

        {/* 3. Position Controls (Horizontal & Vertical Pan) */}
        <section className="bg-zinc-900/60 border border-zinc-800/90 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-blue-400" />
              <span>Position Offset</span>
            </span>
            <button
              type="button"
              onClick={() =>
                onChangeGeometry((prev) => ({ ...prev, panX: 0, panY: 0 }))
              }
              className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-mono text-zinc-300 border border-zinc-700 cursor-pointer"
              title="Reset position to exact center (0.00, 0.00)"
            >
              Center (0.00, 0.00)
            </button>
          </div>

          <PrecisionControl
            label="Horizontal Position (X)"
            value={geometry.panX}
            min={-panRangeX}
            max={panRangeX}
            step={0.01}
            defaultValue={0}
            unit="px"
            accentClass="accent-blue-500"
            icon={<MoveHorizontal className="w-3 h-3 text-blue-400" />}
            onChange={(val) =>
              onChangeGeometry((prev) => ({ ...prev, panX: val }))
            }
          />
          <PrecisionControl
            label="Vertical Position (Y)"
            value={geometry.panY}
            min={-panRangeY}
            max={panRangeY}
            step={0.01}
            defaultValue={0}
            unit="px"
            accentClass="accent-indigo-500"
            icon={<MoveVertical className="w-3 h-3 text-indigo-400" />}
            onChange={(val) =>
              onChangeGeometry((prev) => ({ ...prev, panY: val }))
            }
          />
        </section>

        {/* 4. Independent Edge Cropping (Top / Bottom / Left / Right) */}
        <section className="bg-zinc-900/60 border border-zinc-800/90 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
              <Crop className="w-3.5 h-3.5 text-amber-400" />
              <span>Independent Edge Crop</span>
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLinkSymVerticalCrop((v) => !v)}
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono border flex items-center gap-1 cursor-pointer transition-colors ${
                  linkSymVerticalCrop
                    ? "bg-amber-500/25 border-amber-400/70 text-amber-200"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
                title="Link Top & Bottom crops symmetrically"
              >
                <Link2 className="w-2.5 h-2.5" />
                <span>T=B</span>
              </button>
              <button
                type="button"
                onClick={() => setLinkSymHorizontalCrop((v) => !v)}
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono border flex items-center gap-1 cursor-pointer transition-colors ${
                  linkSymHorizontalCrop
                    ? "bg-amber-500/25 border-amber-400/70 text-amber-200"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
                title="Link Left & Right crops symmetrically"
              >
                <Link2 className="w-2.5 h-2.5" />
                <span>L=R</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeGeometry((prev) => ({
                    ...prev,
                    crop: { ...DEFAULT_VIDEO_CROP },
                    activeAspectLabel: null,
                  }))
                }
                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9.5px] font-mono text-zinc-300 border border-zinc-700 cursor-pointer"
                title="Clear all edge crops"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2">
            <PrecisionControl
              label="Crop Top"
              value={geometry.crop.top}
              min={0}
              max={95}
              step={0.01}
              defaultValue={0}
              unit="%"
              accentClass="accent-amber-500"
              onChange={(v) => updateCropEdge("top", v)}
            />
            <PrecisionControl
              label="Crop Bottom"
              value={geometry.crop.bottom}
              min={0}
              max={95}
              step={0.01}
              defaultValue={0}
              unit="%"
              accentClass="accent-amber-500"
              onChange={(v) => updateCropEdge("bottom", v)}
            />
            <PrecisionControl
              label="Crop Left"
              value={geometry.crop.left}
              min={0}
              max={95}
              step={0.01}
              defaultValue={0}
              unit="%"
              accentClass="accent-orange-500"
              onChange={(v) => updateCropEdge("left", v)}
            />
            <PrecisionControl
              label="Crop Right"
              value={geometry.crop.right}
              min={0}
              max={95}
              step={0.01}
              defaultValue={0}
              unit="%"
              accentClass="accent-orange-500"
              onChange={(v) => updateCropEdge("right", v)}
            />
          </div>

          {hasActiveCropEdges(geometry.crop) && (
            <button
              type="button"
              onClick={handleFillCoverWithCrop}
              className="w-full py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 text-[10.5px] font-semibold cursor-pointer transition-all"
            >
              Zoom & Center Cropped Region to Fill Viewport
            </button>
          )}
        </section>

        {/* 5. Standard Monitor & Cinema Aspect Ratio Presets */}
        <section className="bg-zinc-900/60 border border-zinc-800/90 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-purple-400" />
              <span>Monitor & Aspect Presets</span>
            </span>

            {/* How clicking an aspect preset applies */}
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[9.5px] font-mono">
              <button
                type="button"
                onClick={() => setAspectApplyMode("crop_fill")}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                  aspectApplyMode === "crop_fill"
                    ? "bg-purple-600 text-white font-bold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Crop symmetrically & fill screen (Zero distortion)"
              >
                Crop+Fill
              </button>
              <button
                type="button"
                onClick={() => setAspectApplyMode("crop_fit")}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                  aspectApplyMode === "crop_fit"
                    ? "bg-purple-600 text-white font-bold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Crop symmetrically & fit inside window (Zero distortion)"
              >
                Crop+Fit
              </button>
              <button
                type="button"
                onClick={() => setAspectApplyMode("stretch")}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                  aspectApplyMode === "stretch"
                    ? "bg-purple-600 text-white font-bold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Unlock AR and stretch frame to exact aspect ratio (No crop)"
              >
                Stretch
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {ASPECT_PRESETS.map((preset) => {
              const isSelected = geometry.activeAspectLabel === preset.label;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyAspectPreset(preset)}
                  className={`px-2 py-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                    isSelected
                      ? "bg-purple-600/30 border-purple-400 text-white shadow-[0_0_10px_rgba(168,85,247,0.35)]"
                      : "bg-zinc-950/90 hover:bg-zinc-800/80 border-zinc-800 text-zinc-300"
                  }`}
                >
                  <div className="text-[11px] font-mono font-bold leading-tight">
                    {preset.label}
                  </div>
                  {preset.sublabel && (
                    <div className="text-[9px] text-zinc-500 leading-tight truncate">
                      {preset.sublabel}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Live Geometry Readout Footer */}
      <div className="px-4 py-2 border-t border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-400 shrink-0 flex-wrap">
        <span>
          Zoom{" "}
          <strong className="text-emerald-300">
            {geometry.zoomX.toFixed(2)}×{geometry.zoomY.toFixed(2)}
          </strong>{" "}
          | Pos{" "}
          <strong className="text-blue-300">
            {geometry.panX.toFixed(2)}, {geometry.panY.toFixed(2)}
          </strong>
        </span>
        <span>
          Mon {metrics.screenW}×{metrics.screenH} ({metrics.monitorAR.toFixed(2)}
          :1)
        </span>
      </div>
    </div>
  );

  return createPortal(modalContent, portalTarget);
};
