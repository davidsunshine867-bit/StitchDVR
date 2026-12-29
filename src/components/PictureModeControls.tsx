import React, { useState, useEffect, useRef } from "react";
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { createPortal } from "react-dom";
import {
  SlidersHorizontal,
  X,
  RotateCcw,
  Plus,
  Sparkles,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronRight,
  Trash2,
  Edit2,
  Check,
  Copy,
  Sun,
  Palette,
  Layers,
  Activity,
  Wand2,
  SplitSquareHorizontal,
  SplitSquareVertical,
  Save,
  Download,
  Upload,
} from "lucide-react";
import {
  VideoShaderSettings,
  SplitScreenState,
  PictureModePreset,
  ChannelMode,
  StoredPictureModesState,
  NEUTRAL_SHADER_SETTINGS,
  getFactorySettingsForKey,
  areSettingsEqual,
  exportVideoStudioJson,
  parseAndNormalizeVideoStudioJson,
} from "../videoAdjustments";

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
  leftHint?: string;
  rightHint?: string;
}

const StudioSlider: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  formatValue,
  onChange,
  leftHint,
  rightHint,
}) => {
  const isModified = Math.abs(value - defaultValue) > 0.001;
  const display = formatValue ? formatValue(value) : String(value);

  return (
    <div
      className="space-y-1 select-none group"
      onDoubleClick={() => onChange(defaultValue)}
      title="Double-click to reset to default"
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span
          className={`font-medium cursor-pointer leading-tight min-w-0 ${
            isModified ? "text-blue-300" : "text-zinc-300"
          }`}
        >
          {label}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {isModified && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              className="text-zinc-500 hover:text-blue-300 p-0.5 rounded cursor-pointer transition-colors"
              title={`Reset ${label}`}
            >
              <RotateCcw className="w-2.5 h-2.5" />
            </button>
          )}
          <span
            className={`font-mono text-[10px] px-1.5 py-0.5 rounded border min-w-[46px] text-right ${
              isModified
                ? "bg-blue-950/60 border-blue-500/40 text-blue-200 font-semibold"
                : "bg-zinc-950/80 border-zinc-800 text-zinc-400"
            }`}
          >
            {display}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onDoubleClick={() => onChange(defaultValue)}
        className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500 hover:accent-blue-400"
      />
      {(leftHint || rightHint) && (
        <div className="flex justify-between text-[9px] font-mono text-zinc-500">
          <span>{leftHint}</span>
          <span>{rightHint}</span>
        </div>
      )}
    </div>
  );
};

interface ToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  accentColor?: string;
}

const StudioToggle: React.FC<ToggleRowProps> = ({
  label,
  description,
  checked,
  onChange,
  accentColor = "bg-blue-600",
}) => (
  <div className="flex items-center justify-between gap-2 py-1 select-none">
    <div className="min-w-0">
      <div className="text-[11px] font-medium text-zinc-200 leading-tight">{label}</div>
      {description && (
        <div className="text-[9.5px] text-zinc-500 leading-tight">{description}</div>
      )}
    </div>
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 border ${
        checked
          ? `${accentColor} border-white/20`
          : "bg-zinc-800 border-zinc-700"
      }`}
    >
      <div
        className={`w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-4" : "translate-x-0"
        }`}
      />
    </button>
  </div>
);

interface AbCompareButtonProps {
  isOriginalBypass: boolean;
  onSetOriginalBypass: (val: boolean) => void;
  compact?: boolean;
}

const AbCompareButton: React.FC<AbCompareButtonProps> = ({
  isOriginalBypass,
  onSetOriginalBypass,
  compact = false,
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const wasHeldRef = useRef(false);
  const preHoldStateRef = useRef(false);
  const skipNextClickRef = useRef(false);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    wasHeldRef.current = false;
    skipNextClickRef.current = false;
    preHoldStateRef.current = isOriginalBypass;
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
    }
    holdTimerRef.current = window.setTimeout(() => {
      wasHeldRef.current = true;
      onSetOriginalBypass(true);
    }, 200);
  };

  const endHold = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (wasHeldRef.current) {
      wasHeldRef.current = false;
      skipNextClickRef.current = true;
      onSetOriginalBypass(preHoldStateRef.current);
    }
  };

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerUp={endHold}
      onPointerCancel={endHold}
      onPointerLeave={endHold}
      onClick={(e) => {
        e.stopPropagation();
        if (skipNextClickRef.current) {
          skipNextClickRef.current = false;
          return;
        }
        onSetOriginalBypass(!isOriginalBypass);
      }}
      className={
        compact
          ? `px-2 py-1 rounded-md text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1 select-none ${
              isOriginalBypass
                ? "bg-amber-500 text-black border-amber-400"
                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
            }`
          : `px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all cursor-pointer flex items-center gap-1 select-none ${
              isOriginalBypass
                ? "bg-amber-500 text-black border-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.5)]"
                : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700"
            }`
      }
      title="Click to toggle Original view, or press & hold to peek Original (A/B)"
    >
      {isOriginalBypass ? (
        <EyeOff className={compact ? "w-3 h-3" : "w-3.5 h-3.5"} />
      ) : (
        <Eye className={compact ? "w-3 h-3" : "w-3.5 h-3.5"} />
      )}
      <span>
        {compact
          ? isOriginalBypass
            ? "Original"
            : "A/B"
          : isOriginalBypass
            ? "ORIGINAL"
            : "A/B Compare"}
      </span>
    </button>
  );
};

export interface PictureModePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  presets: PictureModePreset[];
  activePreset: PictureModePreset;
  onSelectPreset: (id: string) => void;
  onUpdateSettings: (patch: Partial<VideoShaderSettings>) => void;
  splitScreen: SplitScreenState;
  onUpdateSplitScreen: (patch: Partial<SplitScreenState>) => void;
  onSaveAsCustom: (sourcePreset: PictureModePreset) => void;
  onAddCustomMode: () => void;
  onOpenAdvanced: () => void;
  onResetActive: () => void;
  isOriginalBypass: boolean;
  onSetOriginalBypass: (val: boolean) => void;
  webglAvailable: boolean;
}

export const PictureModePopover: React.FC<PictureModePopoverProps> = ({
  isOpen,
  onClose,
  presets,
  activePreset,
  onSelectPreset,
  onUpdateSettings,
  splitScreen,
  onUpdateSplitScreen,
  onSaveAsCustom,
  onAddCustomMode,
  onOpenAdvanced,
  onResetActive,
  isOriginalBypass,
  onSetOriginalBypass,
}) => {
  const surfaceWin = useSurfaceWindow();
  const popRef = useRef<HTMLDivElement | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        popRef.current &&
        !popRef.current.contains(target) &&
        !target?.closest("[data-picture-mode-trigger]")
      ) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const s = activePreset.settings;
  const factoryDefaults = getFactorySettingsForKey(activePreset.factoryKey);
  const isModifiedFromBaseline = activePreset.isBuiltIn
    ? !areSettingsEqual(s, factoryDefaults)
    : !areSettingsEqual(s, NEUTRAL_SHADER_SETTINGS);

  const toggleSplitMode = (orientation: "vertical" | "horizontal") => {
    if (
      splitScreen.enabled &&
      splitScreen.orientation === orientation &&
      (splitScreen.compareTarget || "color") === "color"
    ) {
      onUpdateSplitScreen({ enabled: false });
    } else {
      onUpdateSplitScreen({
        enabled: true,
        orientation,
        compareTarget: "color",
      });
    }
  };

  const content = (
    <div
      ref={popRef}
      data-picture-mode-ui="true"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed right-4 top-16 z-[100050] w-[430px] max-w-[96vw] max-h-[82vh] overflow-y-auto overflow-x-hidden bg-zinc-950/95 backdrop-blur-md border border-zinc-700/80 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.9)] p-4 text-zinc-100 space-y-3 animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Header */}
      <div className="space-y-2 pb-2.5 border-b border-zinc-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-blue-400 shrink-0" />
            <div className="text-xs font-bold text-white whitespace-nowrap">
              Picture Mode
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onResetActive}
              className="p-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700 cursor-pointer"
              title="Reset current mode to default"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-zinc-400 hover:text-white rounded-md hover:bg-zinc-800 cursor-pointer"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Original + Horizontal/Vertical Split Comparison Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <AbCompareButton
            compact
            isOriginalBypass={isOriginalBypass}
            onSetOriginalBypass={onSetOriginalBypass}
          />
          <button
            type="button"
            onClick={() => toggleSplitMode("vertical")}
            className={`px-2 py-1 rounded-md text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1 ${
              splitScreen.enabled &&
              (splitScreen.compareTarget || "color") === "color" &&
              splitScreen.orientation !== "horizontal"
                ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
            }`}
            title="Split Before/After vertically (Left: Original | Right: Adjusted)"
          >
            <SplitSquareHorizontal className="w-3 h-3" />
            <span>Split L|R</span>
          </button>
          <button
            type="button"
            onClick={() => toggleSplitMode("horizontal")}
            className={`px-2 py-1 rounded-md text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1 ${
              splitScreen.enabled &&
              (splitScreen.compareTarget || "color") === "color" &&
              splitScreen.orientation === "horizontal"
                ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
            }`}
            title="Split Before/After horizontally (Top: Original / Bottom: Adjusted)"
          >
            <SplitSquareVertical className="w-3 h-3" />
            <span>Split T/B</span>
          </button>
        </div>

        {splitScreen.enabled && (splitScreen.compareTarget || "color") === "color" && (
          <div className="pt-1">
            <StudioSlider
              label={
                splitScreen.orientation === "horizontal"
                  ? "Split Position (Top / Bottom)"
                  : "Split Position (Left / Right)"
              }
              value={Math.round(splitScreen.pos * 100)}
              min={5}
              max={95}
              step={1}
              defaultValue={50}
              formatValue={(v) => `${v}%`}
              onChange={(v) => onUpdateSplitScreen({ pos: v / 100 })}
            />
          </div>
        )}
      </div>

      {/* Presets Grid */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 flex items-center justify-between gap-2">
          <span>Modes</span>
          <span className="text-zinc-300 text-right font-semibold">{activePreset.name}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const isActive = p.id === activePreset.id;
            const hasFactoryDiff =
              p.isBuiltIn &&
              p.factoryKey &&
              !areSettingsEqual(p.settings, getFactorySettingsForKey(p.factoryKey));
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPreset(p.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  isActive
                    ? "bg-blue-600 text-white border-blue-400 shadow-[0_0_12px_rgba(37,99,235,0.4)] font-semibold"
                    : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800"
                }`}
                title={p.description || p.name}
              >
                <span>{p.name}</span>
                {hasFactoryDiff && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isActive ? "bg-amber-300" : "bg-amber-400"
                    }`}
                    title="Modified from factory default"
                  />
                )}
              </button>
            );
          })}
        </div>
        {activePreset.description && (
          <p className="text-[10px] text-zinc-400 leading-snug px-0.5">
            {activePreset.description}
          </p>
        )}
      </div>

      {/* Built-in Edit Action Bar (Save / Save as Custom / Reset) */}
      {isModifiedFromBaseline && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-950/35 border border-amber-500/35 text-[10px]">
          <span className="text-amber-300 font-mono">
            {activePreset.isBuiltIn ? "Mode Tweaked (Auto-Saved)" : "Adjusted"}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSavedToast(true);
                setTimeout(() => setSavedToast(false), 1200);
              }}
              className="px-1.5 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              title="Keep saved in this mode"
            >
              {savedToast ? "Saved ✓" : "Save"}
            </button>
            {activePreset.isBuiltIn && activePreset.factoryKey !== "custom" && (
              <button
                type="button"
                onClick={() => onSaveAsCustom(activePreset)}
                className="px-1.5 py-0.5 rounded bg-blue-600/80 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                title="Save tweaks to a Custom mode and reset built-in"
              >
                To Custom
              </button>
            )}
            <button
              type="button"
              onClick={onResetActive}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
              title="Reset mode back to default"
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {/* Quick Tune Sliders */}
      <div className="space-y-2.5 pt-1 border-t border-zinc-800/80">
        <StudioSlider
          label="Brightness"
          value={s.brightness}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
          onChange={(v) => onUpdateSettings({ brightness: v })}
        />
        <StudioSlider
          label="Contrast"
          value={s.contrast}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
          onChange={(v) => onUpdateSettings({ contrast: v })}
        />
        <StudioSlider
          label="Peak White Limiter"
          value={Math.round(s.peakWhiteLimit * 100)}
          min={10}
          max={100}
          step={1}
          defaultValue={100}
          formatValue={(v) => `${v}%`}
          onChange={(v) => onUpdateSettings({ peakWhiteLimit: v / 100 })}
        />
        <StudioSlider
          label="Saturation"
          value={s.saturation}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
          onChange={(v) => onUpdateSettings({ saturation: v })}
        />
      </div>

      {/* Footer Actions */}
      <div className="flex items-center gap-2 pt-2 border-t border-zinc-800">
        <button
          type="button"
          onClick={() => {
            onAddCustomMode();
            onClose();
          }}
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-emerald-400" />
          <span>Add Custom Mode</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenAdvanced();
            onClose();
          }}
          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer shadow-md transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Advanced</span>
        </button>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, surfacePortalTarget(surfaceWin)) : null;
};

export interface AdvancedVideoStudioProps {
  isOpen: boolean;
  onClose: () => void;
  presets: PictureModePreset[];
  activePreset: PictureModePreset;
  onSelectPreset: (id: string) => void;
  onUpdateSettings: (patch: Partial<VideoShaderSettings>) => void;
  splitScreen: SplitScreenState;
  onUpdateSplitScreen: (patch: Partial<SplitScreenState>) => void;
  onRenamePreset: (id: string, name: string) => void;
  onDeletePreset: (id: string) => void;
  onAddCustomMode: () => void;
  onSaveAsCustom: (sourcePreset: PictureModePreset) => void;
  onResetActive: () => void;
  onRestoreAllBuiltIns: () => void;
  onImportStudioPresets?: (state: StoredPictureModesState) => void;
  isOriginalBypass: boolean;
  onSetOriginalBypass: (val: boolean) => void;
  webglAvailable: boolean;
}

type StudioSectionKey = "all" | "tone" | "color" | "channels" | "inspect" | "effects";

const CHANNEL_BUTTONS: { id: ChannelMode; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "greyscale", label: "All Greyscale" },
  { id: "all_red", label: "All Red" },
  { id: "all_green", label: "All Green" },
  { id: "all_blue", label: "All Blue" },
  { id: "red_only", label: "Red-Only Ch" },
  { id: "green_only", label: "Green-Only Ch" },
  { id: "blue_only", label: "Blue-Only Ch" },
  { id: "mono_tint", label: "Mono Tint" },
];

const PEAKING_COLORS = [
  { label: "Green", hex: "#22c55e" },
  { label: "Red", hex: "#ef4444" },
  { label: "Blue", hex: "#3b82f6" },
  { label: "Yellow", hex: "#facc15" },
  { label: "White", hex: "#ffffff" },
];

export const AdvancedVideoStudio: React.FC<AdvancedVideoStudioProps> = ({
  isOpen,
  onClose,
  presets,
  activePreset,
  onSelectPreset,
  onUpdateSettings,
  splitScreen,
  onUpdateSplitScreen,
  onRenamePreset,
  onDeletePreset,
  onAddCustomMode,
  onSaveAsCustom,
  onResetActive,
  onRestoreAllBuiltIns,
  onImportStudioPresets,
  isOriginalBypass,
  onSetOriginalBypass,
}) => {
  const [activeTab, setActiveTab] = useState<StudioSectionKey>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState(activePreset.name);
  const [savedNotice, setSavedNotice] = useState(false);
  const [studioBackupToast, setStudioBackupToast] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRenameInput(activePreset.name);
    setIsRenaming(false);
  }, [activePreset.id, activePreset.name]);

  if (!isOpen) return null;

  const s = activePreset.settings;
  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const showSection = (sec: Exclude<StudioSectionKey, "all">) =>
    activeTab === "all" || activeTab === sec;

  const isExpanded = (sec: string) => activeTab !== "all" || !collapsed[sec];

  const handleCommitRename = () => {
    const trimmed = renameInput.trim();
    if (trimmed) {
      onRenamePreset(activePreset.id, trimmed);
    }
    setIsRenaming(false);
  };

  const toggleSplitMode = (orientation: "vertical" | "horizontal") => {
    if (
      splitScreen.enabled &&
      splitScreen.orientation === orientation &&
      (splitScreen.compareTarget || "color") === "color"
    ) {
      onUpdateSplitScreen({ enabled: false });
    } else {
      onUpdateSplitScreen({
        enabled: true,
        orientation,
        compareTarget: "color",
      });
    }
  };

  return (
    <div
      data-picture-mode-ui="true"
      className="fixed inset-0 z-[200] pointer-events-none flex items-center justify-end p-2 sm:p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="pointer-events-auto w-[560px] max-w-[96vw] h-[88vh] max-h-[840px] bg-zinc-950/95 backdrop-blur-xl border border-zinc-700/90 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-zinc-100"
      >
        {/* Top Bar */}
        <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/90 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                <SlidersHorizontal className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white whitespace-nowrap">
                Advanced Video Studio
              </h3>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
              title="Close Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Original + Horizontal & Vertical Split Before/After Controls */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <AbCompareButton
              isOriginalBypass={isOriginalBypass}
              onSetOriginalBypass={onSetOriginalBypass}
            />
            <button
              type="button"
              onClick={() => toggleSplitMode("vertical")}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1 ${
                splitScreen.enabled &&
                (splitScreen.compareTarget || "color") === "color" &&
                splitScreen.orientation !== "horizontal"
                  ? "bg-blue-600 text-white border-blue-400 shadow-[0_0_10px_rgba(37,99,235,0.45)]"
                  : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700"
              }`}
              title="Split Before/After vertically (Left: Original | Right: Adjusted)"
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              <span>Split L | R</span>
            </button>
            <button
              type="button"
              onClick={() => toggleSplitMode("horizontal")}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1 ${
                splitScreen.enabled &&
                (splitScreen.compareTarget || "color") === "color" &&
                splitScreen.orientation === "horizontal"
                  ? "bg-blue-600 text-white border-blue-400 shadow-[0_0_10px_rgba(37,99,235,0.45)]"
                  : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700"
              }`}
              title="Split Before/After horizontally (Top: Original / Bottom: Adjusted)"
            >
              <SplitSquareVertical className="w-3.5 h-3.5" />
              <span>Split T / B</span>
            </button>
          </div>

          {splitScreen.enabled && (splitScreen.compareTarget || "color") === "color" && (
            <div className="pt-1 border-t border-zinc-800/80">
              <StudioSlider
                label={
                  splitScreen.orientation === "horizontal"
                    ? "Split Position (Top / Bottom)"
                    : "Split Position (Left / Right)"
                }
                value={Math.round(splitScreen.pos * 100)}
                min={5}
                max={95}
                step={1}
                defaultValue={50}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onUpdateSplitScreen({ pos: v / 100 })}
              />
            </div>
          )}
        </div>

        {/* Mode Manager Bar */}
        <div className="px-3.5 py-2.5 border-b border-zinc-800/80 bg-zinc-900/50 space-y-2 shrink-0">
          <div className="flex items-center gap-1.5">
            {isRenaming ? (
              <div className="flex-1 flex items-center gap-1">
                <input
                  type="text"
                  value={renameInput}
                  autoFocus
                  onChange={(e) => setRenameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCommitRename();
                    if (e.key === "Escape") setIsRenaming(false);
                  }}
                  className="flex-1 bg-zinc-950 border border-blue-500 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCommitRename}
                  className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  title="Save name"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <select
                value={activePreset.id}
                onChange={(e) => onSelectPreset(e.target.value)}
                className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isBuiltIn ? " (Preset)" : " (Custom)"}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setIsRenaming(true)}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
              title="Rename Mode"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onAddCustomMode}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-400 hover:text-emerald-300 cursor-pointer"
              title="Create New Custom Mode"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSaveAsCustom(activePreset)}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-blue-400 hover:text-blue-300 cursor-pointer"
              title="Duplicate as Custom Mode"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            {presets.length > 1 && (
              <button
                type="button"
                onClick={() => onDeletePreset(activePreset.id)}
                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-red-950/70 border border-zinc-700 hover:border-red-700 text-zinc-400 hover:text-red-400 cursor-pointer"
                title="Delete this Mode"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-1.5 text-[10px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSavedNotice(true);
                  setTimeout(() => setSavedNotice(false), 1200);
                }}
                className="px-2 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 font-semibold flex items-center gap-1 cursor-pointer"
                title="Saved automatically to localStorage"
              >
                <Save className="w-3 h-3" />
                <span>{savedNotice ? "Saved ✓" : "Save"}</span>
              </button>
              <button
                type="button"
                onClick={onResetActive}
                className="px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 font-semibold flex items-center gap-1 cursor-pointer"
                title="Reset active mode to default"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Mode</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSplitScreen({
                  enabled: !(splitScreen.enabled && (splitScreen.compareTarget || "color") === "color"),
                  compareTarget: "color",
                })
              }
              className={`px-2 py-1 rounded-md border font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                splitScreen.enabled && (splitScreen.compareTarget || "color") === "color"
                  ? "bg-blue-600 text-white border-blue-400"
                  : "bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700"
              }`}
              title="Toggle Split-Screen Before/After divider on video (persists across modes)"
            >
              {splitScreen.orientation === "horizontal" ? (
                <SplitSquareVertical className="w-3 h-3" />
              ) : (
                <SplitSquareHorizontal className="w-3 h-3" />
              )}
              <span>{splitScreen.enabled && (splitScreen.compareTarget || "color") === "color" ? "Split On" : "Split Off"}</span>
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="px-4 py-2 border-b border-zinc-800 bg-zinc-950 flex flex-wrap items-center gap-1.5 shrink-0">
          {(
            [
              { id: "all", label: "All" },
              { id: "tone", label: "Tone" },
              { id: "color", label: "Color" },
              { id: "channels", label: "Channels" },
              { id: "inspect", label: "Inspect" },
              { id: "effects", label: "Effects" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1 rounded-md text-[11px] font-mono font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === t.id
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Scrollable Sections */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-3">
          {/* 1. Tone & Exposure */}
          {showSection("tone") && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection("tone")}
                className="w-full px-3 py-2 flex items-center justify-between bg-zinc-900/80 hover:bg-zinc-800/80 text-xs font-bold text-zinc-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  Tone &amp; Exposure
                </span>
                {isExpanded("tone") ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              {isExpanded("tone") && (
                <div className="p-3 space-y-3">
                  <StudioSlider
                    label="Brightness"
                    value={s.brightness}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ brightness: v })}
                  />
                  <StudioSlider
                    label="Contrast"
                    value={s.contrast}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ contrast: v })}
                  />
                  <StudioSlider
                    label="Exposure"
                    value={s.exposure}
                    min={-3}
                    max={3}
                    step={0.05}
                    defaultValue={0}
                    formatValue={(v) => `${v > 0 ? "+" : ""}${v.toFixed(2)} EV`}
                    onChange={(v) => onUpdateSettings({ exposure: v })}
                  />
                  <StudioSlider
                    label="Highlights"
                    value={s.highlights}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ highlights: v })}
                  />
                  <StudioSlider
                    label="Shadows"
                    value={s.shadows}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ shadows: v })}
                  />
                  <StudioSlider
                    label="Whites"
                    value={s.whites}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ whites: v })}
                  />
                  <StudioSlider
                    label="Blacks"
                    value={s.blacks}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ blacks: v })}
                  />
                  <StudioSlider
                    label="Gamma"
                    value={s.gamma}
                    min={0.25}
                    max={3}
                    step={0.01}
                    defaultValue={1}
                    formatValue={(v) => v.toFixed(2)}
                    onChange={(v) => onUpdateSettings({ gamma: v })}
                  />
                  <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                    <StudioSlider
                      label="Peak White Limiter"
                      value={Math.round(s.peakWhiteLimit * 100)}
                      min={10}
                      max={100}
                      step={1}
                      defaultValue={100}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onUpdateSettings({ peakWhiteLimit: v / 100 })}
                    />
                    <StudioToggle
                      label="Soft-Knee Peak Roll-Off"
                      description="Smooth highlight ceiling instead of hard clipping (Dark Room friendly)"
                      checked={s.peakWhiteSoftKnee}
                      onChange={(c) => onUpdateSettings({ peakWhiteSoftKnee: c })}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Color & White Balance */}
          {showSection("color") && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection("color")}
                className="w-full px-3 py-2 flex items-center justify-between bg-zinc-900/80 hover:bg-zinc-800/80 text-xs font-bold text-zinc-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Palette className="w-3.5 h-3.5 text-pink-400" />
                  Color &amp; White Balance
                </span>
                {isExpanded("color") ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              {isExpanded("color") && (
                <div className="p-3 space-y-3">
                  <StudioSlider
                    label="Saturation"
                    value={s.saturation}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ saturation: v })}
                  />
                  <StudioSlider
                    label="Vibrance"
                    value={s.vibrance}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ vibrance: v })}
                  />
                  <StudioSlider
                    label="Hue Rotate"
                    value={s.hue}
                    min={0}
                    max={360}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => `${Math.round(v)}°`}
                    onChange={(v) => onUpdateSettings({ hue: v })}
                  />
                  <StudioSlider
                    label="Color Temperature"
                    value={s.temperature}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    leftHint="Cool"
                    rightHint="Warm"
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ temperature: v })}
                  />
                  <StudioSlider
                    label="Tint"
                    value={s.tint}
                    min={-100}
                    max={100}
                    step={1}
                    defaultValue={0}
                    leftHint="Green"
                    rightHint="Magenta"
                    formatValue={(v) => (v > 0 ? `+${v}` : String(v))}
                    onChange={(v) => onUpdateSettings({ tint: v })}
                  />
                </div>
              )}
            </div>
          )}

          {/* 3. Channel Isolation & Monochrome */}
          {showSection("channels") && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection("channels")}
                className="w-full px-3 py-2 flex items-center justify-between bg-zinc-900/80 hover:bg-zinc-800/80 text-xs font-bold text-zinc-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  Channel Isolation &amp; Monochrome
                </span>
                {isExpanded("channels") ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              {isExpanded("channels") && (
                <div className="p-3 space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {CHANNEL_BUTTONS.map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => onUpdateSettings({ channelMode: btn.id })}
                        className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-mono font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                          s.channelMode === btn.id
                            ? "bg-emerald-600 text-white border-emerald-400 shadow-sm"
                            : "bg-zinc-950 hover:bg-zinc-800 text-zinc-300 border-zinc-800"
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-medium text-zinc-300">
                      Monochrome Tint Color
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={s.monoTintColor}
                        onChange={(e) =>
                          onUpdateSettings({
                            monoTintColor: e.target.value,
                            channelMode: "mono_tint",
                          })
                        }
                        className="w-7 h-6 rounded border border-zinc-700 bg-transparent cursor-pointer"
                      />
                      <span className="text-[10px] font-mono text-zinc-400 uppercase">
                        {s.monoTintColor}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-800/80 space-y-2.5">
                    <StudioSlider
                      label="Red Gain"
                      value={s.redGain}
                      min={0}
                      max={2.5}
                      step={0.02}
                      defaultValue={1}
                      formatValue={(v) => `${v.toFixed(2)}x`}
                      onChange={(v) => onUpdateSettings({ redGain: v })}
                    />
                    <StudioSlider
                      label="Green Gain"
                      value={s.greenGain}
                      min={0}
                      max={2.5}
                      step={0.02}
                      defaultValue={1}
                      formatValue={(v) => `${v.toFixed(2)}x`}
                      onChange={(v) => onUpdateSettings({ greenGain: v })}
                    />
                    <StudioSlider
                      label="Blue Gain"
                      value={s.blueGain}
                      min={0}
                      max={2.5}
                      step={0.02}
                      defaultValue={1}
                      formatValue={(v) => `${v.toFixed(2)}x`}
                      onChange={(v) => onUpdateSettings({ blueGain: v })}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. Pro Video Inspection Tools */}
          {showSection("inspect") && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection("inspect")}
                className="w-full px-3 py-2 flex items-center justify-between bg-zinc-900/80 hover:bg-zinc-800/80 text-xs font-bold text-zinc-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  Pro Video Inspection Tools
                </span>
                {isExpanded("inspect") ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              {isExpanded("inspect") && (
                <div className="p-3 space-y-3">
                  {/* Zebra Stripes */}
                  <div className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800 space-y-2">
                    <StudioToggle
                      label="Highlight Clipping / Zebra Stripes"
                      description="Animated diagonal stripes over blown-out bright pixels"
                      checked={s.zebraEnabled}
                      onChange={(c) => onUpdateSettings({ zebraEnabled: c })}
                      accentColor="bg-amber-500"
                    />
                    {s.zebraEnabled && (
                      <>
                        <StudioSlider
                          label="Highlight Threshold"
                          value={Math.round(s.zebraThreshold * 100)}
                          min={50}
                          max={100}
                          step={1}
                          defaultValue={92}
                          formatValue={(v) => `${v}%`}
                          onChange={(v) => onUpdateSettings({ zebraThreshold: v / 100 })}
                        />
                        <StudioToggle
                          label="Animate Stripes"
                          checked={s.zebraAnimated}
                          onChange={(c) => onUpdateSettings({ zebraAnimated: c })}
                          accentColor="bg-amber-500"
                        />
                      </>
                    )}
                  </div>

                  {/* Shadow Crush Warning */}
                  <div className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800 space-y-2">
                    <StudioToggle
                      label="Shadow Crush Warning"
                      description="Highlights crushed black pixels in electric cyan"
                      checked={s.shadowCrushEnabled}
                      onChange={(c) => onUpdateSettings({ shadowCrushEnabled: c })}
                      accentColor="bg-cyan-600"
                    />
                    {s.shadowCrushEnabled && (
                      <StudioSlider
                        label="Shadow Threshold"
                        value={Math.round(s.shadowCrushThreshold * 100)}
                        min={0}
                        max={30}
                        step={1}
                        defaultValue={6}
                        formatValue={(v) => `${v}%`}
                        onChange={(v) =>
                          onUpdateSettings({ shadowCrushThreshold: v / 100 })
                        }
                      />
                    )}
                  </div>

                  {/* False Color Exposure Map */}
                  <div className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800 space-y-2">
                    <StudioToggle
                      label="False Color Exposure Map"
                      description="Maps luminance ranges to studio IRE exposure zones"
                      checked={s.falseColorEnabled}
                      onChange={(c) => onUpdateSettings({ falseColorEnabled: c })}
                      accentColor="bg-purple-600"
                    />
                    {s.falseColorEnabled && (
                      <div className="flex flex-wrap gap-1 pt-1 text-[9px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-purple-800 text-white">0-7% Crush</span>
                        <span className="px-1.5 py-0.5 rounded bg-blue-700 text-white">8-18% Dark</span>
                        <span className="px-1.5 py-0.5 rounded bg-cyan-600 text-white">19-36% Low</span>
                        <span className="px-1.5 py-0.5 rounded bg-green-600 text-white">37-47% Mid Grey</span>
                        <span className="px-1.5 py-0.5 rounded bg-pink-500 text-white">57-72% Skin</span>
                        <span className="px-1.5 py-0.5 rounded bg-yellow-400 text-black">73-90% High</span>
                        <span className="px-1.5 py-0.5 rounded bg-red-600 text-white">91%+ Clip</span>
                      </div>
                    )}
                  </div>

                  {/* Focus / Edge Peaking */}
                  <div className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800 space-y-2">
                    <StudioToggle
                      label="Focus / Edge Peaking (Sobel)"
                      description="Highlights sharp in-focus edges via GLSL Sobel kernel"
                      checked={s.focusPeakingEnabled}
                      onChange={(c) => onUpdateSettings({ focusPeakingEnabled: c })}
                      accentColor="bg-emerald-600"
                    />
                    {s.focusPeakingEnabled && (
                      <>
                        <StudioSlider
                          label="Peaking Sensitivity"
                          value={Math.round(s.focusPeakingSensitivity * 100)}
                          min={5}
                          max={100}
                          step={1}
                          defaultValue={35}
                          formatValue={(v) => `${v}%`}
                          onChange={(v) =>
                            onUpdateSettings({ focusPeakingSensitivity: v / 100 })
                          }
                        />
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-zinc-300">Highlight Color</span>
                          <div className="flex items-center gap-1.5">
                            {PEAKING_COLORS.map((pc) => (
                              <button
                                key={pc.hex}
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({ focusPeakingColor: pc.hex })
                                }
                                className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                                  s.focusPeakingColor.toLowerCase() === pc.hex.toLowerCase()
                                    ? "border-white scale-110"
                                    : "border-zinc-700"
                                }`}
                                style={{ backgroundColor: pc.hex }}
                                title={pc.label}
                              />
                            ))}
                            <input
                              type="color"
                              value={s.focusPeakingColor}
                              onChange={(e) =>
                                onUpdateSettings({ focusPeakingColor: e.target.value })
                              }
                              className="w-6 h-5 rounded border border-zinc-700 bg-transparent cursor-pointer"
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. Optical & Creative Effects */}
          {showSection("effects") && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection("effects")}
                className="w-full px-3 py-2 flex items-center justify-between bg-zinc-900/80 hover:bg-zinc-800/80 text-xs font-bold text-zinc-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                  Optical &amp; Creative Effects
                </span>
                {isExpanded("effects") ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              {isExpanded("effects") && (
                <div className="p-3 space-y-3">
                  <StudioSlider
                    label="Unsharp Mask / Sharpen"
                    value={s.sharpen}
                    min={0}
                    max={2}
                    step={0.02}
                    defaultValue={0}
                    formatValue={(v) => v.toFixed(2)}
                    onChange={(v) => onUpdateSettings({ sharpen: v })}
                  />
                  <StudioSlider
                    label="Gaussian Blur"
                    value={s.blur}
                    min={0}
                    max={12}
                    step={0.2}
                    defaultValue={0}
                    formatValue={(v) => `${v.toFixed(1)} px`}
                    onChange={(v) => onUpdateSettings({ blur: v })}
                  />
                  <StudioSlider
                    label="Vignette Amount"
                    value={Math.round(s.vignetteAmount * 100)}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onUpdateSettings({ vignetteAmount: v / 100 })}
                  />
                  <StudioSlider
                    label="Vignette Radius"
                    value={Math.round(s.vignetteRadius * 100)}
                    min={20}
                    max={120}
                    step={1}
                    defaultValue={75}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onUpdateSettings({ vignetteRadius: v / 100 })}
                  />
                  <StudioSlider
                    label="Posterize (Color Levels)"
                    value={s.posterizeLevels}
                    min={0}
                    max={32}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v < 2 ? "Off" : `${v} lvls`)}
                    onChange={(v) =>
                      onUpdateSettings({ posterizeLevels: v === 1 ? 2 : v })
                    }
                  />
                  <StudioSlider
                    label="Pixelate / Mosaic"
                    value={s.pixelateSize}
                    min={0}
                    max={64}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => (v < 2 ? "Off" : `${v} px`)}
                    onChange={(v) =>
                      onUpdateSettings({ pixelateSize: v === 1 ? 2 : v })
                    }
                  />
                  <StudioSlider
                    label="CRT Scanlines"
                    value={Math.round(s.scanlines * 100)}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={0}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onUpdateSettings({ scanlines: v / 100 })}
                  />
                  <StudioSlider
                    label="RGB Chromatic Aberration"
                    value={s.chromaticAberration}
                    min={0}
                    max={20}
                    step={0.5}
                    defaultValue={0}
                    formatValue={(v) => `${v.toFixed(1)} px`}
                    onChange={(v) => onUpdateSettings({ chromaticAberration: v })}
                  />

                  <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                    <StudioToggle
                      label="High-Contrast B&W Threshold"
                      checked={s.bwThresholdEnabled}
                      onChange={(c) => onUpdateSettings({ bwThresholdEnabled: c })}
                    />
                    {s.bwThresholdEnabled && (
                      <StudioSlider
                        label="B&W Cutoff Threshold"
                        value={Math.round(s.bwThreshold * 100)}
                        min={0}
                        max={100}
                        step={1}
                        defaultValue={50}
                        formatValue={(v) => `${v}%`}
                        onChange={(v) => onUpdateSettings({ bwThreshold: v / 100 })}
                      />
                    )}
                    <StudioToggle
                      label="Color Invert (Negative)"
                      checked={s.invert}
                      onChange={(c) => onUpdateSettings({ invert: c })}
                    />
                    <StudioToggle
                      label="Split-Screen Before / After"
                      description="Global comparison divider across all picture modes"
                      checked={splitScreen.enabled}
                      onChange={(c) => onUpdateSplitScreen({ enabled: c })}
                    />
                    {splitScreen.enabled && (
                      <div className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSplitScreen({ orientation: "vertical" })
                            }
                            className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-semibold border flex items-center justify-center gap-1 cursor-pointer ${
                              splitScreen.orientation !== "horizontal"
                                ? "bg-blue-600 text-white border-blue-400"
                                : "bg-zinc-950 hover:bg-zinc-800 text-zinc-300 border-zinc-800"
                            }`}
                          >
                            <SplitSquareHorizontal className="w-3.5 h-3.5" />
                            <span>Left | Right</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSplitScreen({ orientation: "horizontal" })
                            }
                            className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-semibold border flex items-center justify-center gap-1 cursor-pointer ${
                              splitScreen.orientation === "horizontal"
                                ? "bg-blue-600 text-white border-blue-400"
                                : "bg-zinc-950 hover:bg-zinc-800 text-zinc-300 border-zinc-800"
                            }`}
                          >
                            <SplitSquareVertical className="w-3.5 h-3.5" />
                            <span>Top / Bottom</span>
                          </button>
                        </div>
                        <StudioSlider
                          label="Split Divider Position"
                          value={Math.round(splitScreen.pos * 100)}
                          min={5}
                          max={95}
                          step={1}
                          defaultValue={50}
                          formatValue={(v) => `${v}%`}
                          onChange={(v) => onUpdateSplitScreen({ pos: v / 100 })}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2 text-[10px] shrink-0">
          <span className="text-zinc-500 font-mono">
            {studioBackupToast || "Tip: Double-click any slider to reset"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const json = exportVideoStudioJson(presets, activePreset.id);
                const blob = new Blob([json], { type: "application/json;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = `stitch_video_studio_profiles_${new Date().toISOString().slice(0, 10)}.json`;
                link.click();
                URL.revokeObjectURL(url);
                setStudioBackupToast("Studio profiles exported!");
                setTimeout(() => setStudioBackupToast(null), 2200);
              }}
              className="px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-mono flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="Export all Video Studio presets, custom names, and settings to JSON"
            >
              <Download className="w-3 h-3 text-blue-400" />
              <span>Export Studio</span>
            </button>
            {onImportStudioPresets && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      const raw = ev.target?.result;
                      if (typeof raw !== "string") return;
                      const parsed = parseAndNormalizeVideoStudioJson(raw);
                      if (parsed) {
                        onImportStudioPresets(parsed);
                        setStudioBackupToast(`Imported ${parsed.presets.length} modes!`);
                      } else {
                        setStudioBackupToast("Invalid Video Studio file");
                      }
                      setTimeout(() => setStudioBackupToast(null), 2600);
                    };
                    reader.readAsText(file);
                    if (importInputRef.current) importInputRef.current.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-mono flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Import Video Studio presets and custom names from JSON"
                >
                  <Upload className="w-3 h-3 text-emerald-400" />
                  <span>Import Studio</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onRestoreAllBuiltIns}
              className="text-zinc-400 hover:text-amber-300 underline cursor-pointer font-mono whitespace-nowrap ml-1"
              title="Restore all deleted or modified built-in presets (Default, Optimized, Movie, Gaming, Dark, Bright, Custom)"
            >
              Restore Built-ins
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
