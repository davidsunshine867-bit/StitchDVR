import React, { useState } from "react";
import { BookmarkPlus, Palette, RotateCcw, Trash2, X } from "lucide-react";
import {
  BUILT_IN_STYLE_PRESETS,
  DEFAULT_SUBTITLE_STYLE,
  buildCaptionStyleProps,
} from "./cueStore";
import type {
  SubtitleStyleConfig,
  SubtitleStylePreset,
  SubtitleTextTransform,
} from "./types";

interface SubtitleStyleModalProps {
  isOpen: boolean;
  onClose: () => void;
  style: SubtitleStyleConfig;
  activePresetId: string | null;
  customPresets: SubtitleStylePreset[];
  onChangeStyle: (next: SubtitleStyleConfig, presetId?: string | null) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
}

const FONT_OPTIONS = [
  { label: "Inter / System Sans", value: '"Inter", "Segoe UI", system-ui, sans-serif' },
  { label: "JetBrains Mono", value: '"JetBrains Mono", "Consolas", ui-monospace, monospace' },
  { label: "Georgia Serif", value: 'Georgia, "Times New Roman", serif' },
  { label: "Arial / Helvetica", value: 'Arial, Helvetica, sans-serif' },
  { label: "Trebuchet MS", value: '"Trebuchet MS", sans-serif' },
  { label: "Impact Display", value: 'Impact, "Arial Black", sans-serif' },
];

type PreviewBgMode = "dark" | "light" | "motion" | "split";

export const SubtitleStyleModal: React.FC<SubtitleStyleModalProps> = ({
  isOpen,
  onClose,
  style,
  activePresetId,
  customPresets,
  onChangeStyle,
  onSavePreset,
  onDeletePreset,
}) => {
  const [previewBg, setPreviewBg] = useState<PreviewBgMode>("motion");
  const [presetName, setPresetName] = useState("");
  const [previewSpeaker, setPreviewSpeaker] = useState("HOST");
  const [previewText, setPreviewText] = useState(
    "This is your live WYSIWYG closed caption preview.\nAdjust thickness, glow, shadow, and corner radius.",
  );

  if (!isOpen) return null;

  const update = (partial: Partial<SubtitleStyleConfig>) => {
    onChangeStyle({ ...style, ...partial }, null);
  };

  const allPresets = [...BUILT_IN_STYLE_PRESETS, ...customPresets];
  const { boxStyle, textStyle } = buildCaptionStyleProps(style, 1);

  const previewBgClass: Record<PreviewBgMode, string> = {
    dark: "bg-gradient-to-br from-zinc-950 via-zinc-900 to-black",
    light: "bg-gradient-to-br from-zinc-100 via-white to-sky-100",
    motion:
      "bg-[radial-gradient(circle_at_20%_30%,#1d4ed8_0%,#0f172a_45%,#7c2d12_100%)]",
    split: "bg-[linear-gradient(90deg,#09090b_0%,#09090b_50%,#f4f4f5_50%,#f4f4f5_100%)]",
  };

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] rounded-2xl bg-zinc-950 border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-purple-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Advanced Subtitle Style Editor
              </h2>
              <p className="text-[11px] text-zinc-400">
                Exact live preview with font thickness, multi-layer shadow, glow, and rounded box controls
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeStyle({ ...DEFAULT_SUBTITLE_STYLE }, "cinema-clean")}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Exact Preview Stage */}
        <div className="px-5 pt-4 pb-3 border-b border-zinc-800 shrink-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
              Live Exact Preview Stage
            </span>
            <div className="flex items-center gap-1">
              {(["dark", "light", "motion", "split"] as PreviewBgMode[]).map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setPreviewBg(bg)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono uppercase border cursor-pointer ${
                    previewBg === bg
                      ? "bg-purple-950/50 border-purple-500/70 text-purple-200"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`relative h-[165px] w-full rounded-xl overflow-hidden border border-zinc-800 flex items-end justify-center p-5 ${previewBgClass[previewBg]}`}
          >
            {previewBg === "motion" && (
              <div className="absolute inset-0 opacity-30 bg-[repeating-linear-gradient(120deg,transparent_0px,transparent_22px,rgba(255,255,255,0.22)_22px,rgba(255,255,255,0.22)_26px)] animate-pulse pointer-events-none" />
            )}
            <div className="relative z-10 text-center" style={boxStyle}>
              <div style={textStyle}>
                {previewSpeaker.trim() && (
                  <span className="font-bold text-amber-300 mr-1.5">
                    {previewSpeaker.trim()}:
                  </span>
                )}
                <span>{previewText}</span>
              </div>
            </div>
          </div>

          {/* Presets Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {allPresets.map((p) => {
              const active = activePresetId === p.id;
              return (
                <div
                  key={p.id}
                  className={`flex items-center rounded-lg border text-[11px] overflow-hidden ${
                    active
                      ? "bg-cyan-950/50 border-cyan-500/70 text-cyan-200"
                      : "bg-zinc-900 border-zinc-800 text-zinc-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onChangeStyle({ ...p.style }, p.id)}
                    className="px-2.5 py-1 hover:bg-white/5 cursor-pointer"
                  >
                    {p.name}
                  </button>
                  {!p.builtIn && (
                    <button
                      type="button"
                      onClick={() => onDeletePreset(p.id)}
                      className="px-1.5 py-1 text-zinc-500 hover:text-red-400 border-l border-zinc-800 cursor-pointer"
                      title="Delete preset"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <div className="flex items-center gap-1 ml-auto">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Save preset as..."
                className="w-32 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-100 placeholder-zinc-500 outline-none focus:border-cyan-500/70"
              />
              <button
                type="button"
                disabled={!presetName.trim()}
                onClick={() => {
                  const trimmed = presetName.trim();
                  if (!trimmed) return;
                  onSavePreset(trimmed);
                  setPresetName("");
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600/80 hover:bg-cyan-500 disabled:opacity-40 text-[11px] font-medium text-white cursor-pointer"
              >
                <BookmarkPlus className="w-3 h-3" />
                Save
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Control Grid */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {/* Typography & Thickness */}
          <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-zinc-800 space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Typography &amp; Thickness
            </div>
            <label className="block space-y-1">
              <span className="text-zinc-300">Font Family</span>
              <select
                value={style.fontFamily}
                onChange={(e) => update({ fontFamily: e.target.value })}
                className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <SliderField
              label="Font Size"
              value={style.fontSizePx}
              min={12}
              max={64}
              step={1}
              suffix="px"
              onChange={(v) => update({ fontSizePx: v })}
            />
            <SliderField
              label="Font Weight / Thickness"
              value={style.fontWeight}
              min={100}
              max={900}
              step={100}
              onChange={(v) => update({ fontWeight: v })}
            />
            <SliderField
              label="Faux-Stroke Thickness"
              value={style.fauxStrokePx}
              min={0}
              max={6}
              step={0.2}
              suffix="px"
              onChange={(v) => update({ fauxStrokePx: v })}
            />

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => update({ italic: !style.italic })}
                className={`px-2.5 py-1 rounded-lg border text-[11px] italic cursor-pointer ${
                  style.italic
                    ? "bg-purple-950/50 border-purple-500/70 text-purple-200"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400"
                }`}
              >
                Italic
              </button>
              <select
                value={style.textTransform}
                onChange={(e) => update({ textTransform: e.target.value as SubtitleTextTransform })}
                className="flex-1 px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200"
              >
                <option value="none">Normal Case</option>
                <option value="uppercase">UPPERCASE</option>
                <option value="lowercase">lowercase</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <ColorField label="Text" value={style.textColor} onChange={(v) => update({ textColor: v })} />
              <div className="flex-1">
                <SliderField
                  label="Text Opacity"
                  value={Math.round(style.textOpacity * 100)}
                  min={10}
                  max={100}
                  step={1}
                  suffix="%"
                  onChange={(v) => update({ textOpacity: v / 100 })}
                />
              </div>
            </div>
          </div>

          {/* Shadow, Outer Glow & Stroke */}
          <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                Shadow &amp; Outer Glow
              </span>
              <TogglePill
                checked={style.shadowEnabled}
                label="Shadow"
                onChange={(v) => update({ shadowEnabled: v })}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderField
                label="Shadow X"
                value={style.shadowOffsetX}
                min={-10}
                max={10}
                step={0.5}
                suffix="px"
                onChange={(v) => update({ shadowOffsetX: v })}
              />
              <SliderField
                label="Shadow Y"
                value={style.shadowOffsetY}
                min={-10}
                max={10}
                step={0.5}
                suffix="px"
                onChange={(v) => update({ shadowOffsetY: v })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <SliderField
                label="Blur"
                value={style.shadowBlur}
                min={0}
                max={24}
                step={1}
                suffix="px"
                onChange={(v) => update({ shadowBlur: v })}
              />
              <SliderField
                label="Layers"
                value={style.shadowLayers}
                min={1}
                max={3}
                step={1}
                onChange={(v) => update({ shadowLayers: v })}
              />
            </div>
            <ColorField label="Shadow Color" value={style.shadowColor} onChange={(v) => update({ shadowColor: v })} />

            <div className="pt-2 border-t border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Outer Glow
                </span>
                <TogglePill
                  checked={style.glowEnabled}
                  label="Glow"
                  onChange={(v) => update({ glowEnabled: v })}
                />
              </div>
              <SliderField
                label="Glow Radius"
                value={style.glowRadius}
                min={2}
                max={36}
                step={1}
                suffix="px"
                onChange={(v) => update({ glowRadius: v })}
              />
              <SliderField
                label="Glow Intensity"
                value={Math.round(style.glowIntensity * 100)}
                min={10}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => update({ glowIntensity: v / 100 })}
              />
              <ColorField label="Glow Color" value={style.glowColor} onChange={(v) => update({ glowColor: v })} />
            </div>

            <div className="pt-2 border-t border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Text Stroke
                </span>
                <TogglePill
                  checked={style.strokeEnabled}
                  label="Stroke"
                  onChange={(v) => update({ strokeEnabled: v })}
                />
              </div>
              <SliderField
                label="Stroke Width"
                value={style.strokeWidth}
                min={0.5}
                max={6}
                step={0.1}
                suffix="px"
                onChange={(v) => update({ strokeWidth: v })}
              />
              <ColorField label="Stroke Color" value={style.strokeColor} onChange={(v) => update({ strokeColor: v })} />
            </div>
          </div>

          {/* Background Box, Layout & Chat Log */}
          <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                Background Box
              </span>
              <TogglePill
                checked={style.bgEnabled}
                label="Box"
                onChange={(v) => update({ bgEnabled: v })}
              />
            </div>

            <div className="flex items-center gap-2">
              <ColorField label="Box" value={style.bgColor} onChange={(v) => update({ bgColor: v })} />
              <div className="flex-1">
                <SliderField
                  label="Box Opacity"
                  value={Math.round(style.bgOpacity * 100)}
                  min={0}
                  max={100}
                  step={1}
                  suffix="%"
                  onChange={(v) => update({ bgOpacity: v / 100 })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <SliderField
                label="Padding X"
                value={style.bgPaddingX}
                min={0}
                max={48}
                step={1}
                suffix="px"
                onChange={(v) => update({ bgPaddingX: v })}
              />
              <SliderField
                label="Padding Y"
                value={style.bgPaddingY}
                min={0}
                max={28}
                step={1}
                suffix="px"
                onChange={(v) => update({ bgPaddingY: v })}
              />
            </div>
            <SliderField
              label="Corner Radius (Square -> Pill)"
              value={style.bgBorderRadius}
              min={0}
              max={40}
              step={1}
              suffix="px"
              onChange={(v) => update({ bgBorderRadius: v })}
            />

            <div className="pt-2 border-t border-zinc-800 space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                Layout &amp; Edge Fade
              </div>
              <SliderField
                label="Line Spacing"
                value={style.lineHeight}
                min={1.0}
                max={2.2}
                step={0.05}
                suffix="x"
                onChange={(v) => update({ lineHeight: v })}
              />
              <SliderField
                label="Max Width"
                value={style.maxWidthPct}
                min={30}
                max={98}
                step={2}
                suffix="%"
                onChange={(v) => update({ maxWidthPct: v })}
              />
              <SliderField
                label="Edge Fade Transition"
                value={style.edgeFadeMs}
                min={0}
                max={450}
                step={10}
                suffix="ms"
                onChange={(v) => update({ edgeFadeMs: v })}
              />
            </div>

            <div className="pt-2 border-t border-zinc-800 space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                Chat-Log Stacking Mode
              </div>
              <SliderField
                label="Max Visible Lines"
                value={style.chatMaxLines}
                min={2}
                max={14}
                step={1}
                onChange={(v) => update({ chatMaxLines: v })}
              />
              <div className="flex flex-wrap gap-1.5">
                <TogglePill
                  checked={style.chatShowTimestamps}
                  label="Timestamps"
                  onChange={(v) => update({ chatShowTimestamps: v })}
                />
                <TogglePill
                  checked={style.chatShowSpeakers}
                  label="Speakers"
                  onChange={(v) => update({ chatShowSpeakers: v })}
                />
                <TogglePill
                  checked={style.chatAutoScroll}
                  label="Auto-Scroll"
                  onChange={(v) => update({ chatAutoScroll: v })}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-800 space-y-1.5">
              <span className="text-[10px] font-mono uppercase text-zinc-500">
                Sample Text
              </span>
              <input
                type="text"
                value={previewSpeaker}
                onChange={(e) => setPreviewSpeaker(e.target.value)}
                placeholder="Speaker label"
                className="w-full px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200"
              />
              <textarea
                rows={2}
                value={previewText}
                onChange={(e) => setPreviewText(e.target.value)}
                className="w-full px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 resize-none"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const SliderField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, step, suffix = "", onChange }) => (
  <label className="block space-y-0.5">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-zinc-300">{label}</span>
      <span className="font-mono text-cyan-300 tabular-nums">
        {Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.2 ? 2 : 1)}
        {suffix}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full h-1.5 rounded bg-zinc-800 accent-cyan-400 cursor-pointer"
    />
  </label>
);

const ColorField: React.FC<{
  label: string;
  value: string;
  onChange: (hex: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
    <input
      type="color"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-7 h-6 rounded border border-zinc-700 bg-transparent cursor-pointer"
    />
    <span>{label}</span>
  </label>
);

const TogglePill: React.FC<{
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    onClick={() => onChange(!checked)}
    className={`px-2 py-0.5 rounded-md border text-[10px] font-mono transition-colors cursor-pointer ${
      checked
        ? "bg-emerald-950/50 border-emerald-500/60 text-emerald-200"
        : "bg-zinc-950 border-zinc-800 text-zinc-500"
    }`}
  >
    {label}
  </button>
);
