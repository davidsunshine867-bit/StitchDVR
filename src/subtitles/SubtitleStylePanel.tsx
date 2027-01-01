import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RotateCcw,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  BUILT_IN_STYLE_PRESETS,
  DEFAULT_SUBTITLE_STYLE,
  MAX_CAPTION_SCALE,
  MIN_CAPTION_SCALE,
  applyStylePreset,
  buildChatLogLineStyle,
  clampCaptionScale,
  clampDurationBias,
  durationBiasToMultiplier,
  findStylePreset,
  hexToRgba,
  isPresetAdjusted,
} from "./cueStore";
import { setVideoLayerClean, useVideoLayerClean } from "../cleanVideoLayer";
import { DirectionButtons } from "./DirectionButtons";
import { FONT_OPTIONS } from "./stylePresets";
import type {
  ChatLogCueRole,
  SubtitleStyleConfig,
  SubtitleStylePreset,
  SubtitleTextTransform,
  SubtitleWorkstationSettings,
} from "./types";

interface SubtitleStylePanelProps {
  settings: SubtitleWorkstationSettings;
  /** Size (1 = 100%) */
  scale: number;
  /** Width in % of the video when it was dragged on the video, otherwise undefined */
  draggedWidthPct: number | undefined;
  onUpdate: (updater: (prev: SubtitleWorkstationSettings) => SubtitleWorkstationSettings) => void;
  onScale: (scale: number) => void;
  onWidth: (widthPct: number) => void;
}

type Tab = "styles" | "text" | "lines" | "background" | "effects";
type Filter = "all" | "mine" | "clean" | "cover";
type Snapshot = Pick<SubtitleWorkstationSettings, "activeStyle" | "activePresetId" | "chatScrollDirection"> & {
  scale: number;
};

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "styles", label: "Styles" },
  { id: "text", label: "Text" },
  { id: "lines", label: "Lines" },
  { id: "background", label: "Background" },
  { id: "effects", label: "Effects" },
];

const FILTERS: Array<{ id: Filter; label: string; title: string }> = [
  { id: "all", label: "All", title: "Your own styles first, then all 99" },
  { id: "mine", label: "Mine", title: "Styles you saved" },
  { id: "clean", label: "Normal videos", title: "For videos without captions of their own" },
  { id: "cover", label: "Hide built-in captions", title: "Also hide captions that are part of the picture" },
];

const MAX_RECENT = 6;
/** A style counts as used once it was kept this long, so flipping through does not fill the list */
const USED_AFTER_MS = 4000;
const UNDO_LIMIT = 60;

const SubtitleStylePanelInner: React.FC<SubtitleStylePanelProps> = ({
  settings,
  scale,
  draggedWidthPct,
  onUpdate,
  onScale,
  onWidth,
}) => {
  const isLayerClean = useVideoLayerClean();
  const [tab, setTab] = useState<Tab>("styles");
  const [filter, setFilter] = useState<Filter>("all");
  const [naming, setNaming] = useState<{ mode: "new" | "rename"; id?: string; name: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<Snapshot[]>([]);
  const lastUndoPushRef = useRef(0);

  const { activeStyle: style, activePresetId, customPresets, recentPresetIds } = settings;
  const latestRef = useRef({ settings, scale });
  latestRef.current = { settings, scale };

  /** Remembers how things were. Changes in quick succession, such as one slider drag, are one step. */
  const remember = useCallback((ownStep = false) => {
    const now = Date.now();
    const since = now - lastUndoPushRef.current;
    lastUndoPushRef.current = now;
    if (!ownStep && since < 700) return;
    const { settings: s, scale: k } = latestRef.current;
    const { activeStyle, activePresetId: id, chatScrollDirection } = s;
    setUndoStack((prev) => [
      ...prev.slice(1 - UNDO_LIMIT),
      { activeStyle, activePresetId: id, chatScrollDirection, scale: k },
    ]);
  }, []);

  const undo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const { scale: k, ...rest } = last;
    setUndoStack((prev) => prev.slice(0, -1));
    lastUndoPushRef.current = 0;
    onUpdate((prev) => ({ ...prev, ...rest }));
    if (k !== scale) onScale(k);
  };

  const update = useCallback(
    (partial: Partial<SubtitleStyleConfig>) => {
      remember();
      onUpdate((prev) => ({ ...prev, activeStyle: { ...prev.activeStyle, ...partial } }));
    },
    [onUpdate, remember],
  );

  const changeScale = (next: number) => {
    remember();
    onScale(clampCaptionScale(next));
  };

  const choose = useCallback(
    (preset: SubtitleStylePreset) => {
      remember(true);
      onUpdate((prev) => ({
        ...prev,
        activeStyle: applyStylePreset(prev.activeStyle, preset),
        activePresetId: preset.id,
      }));
      if (preset.scale !== undefined) onScale(preset.scale);
    },
    [onScale, onUpdate, remember],
  );

  const current = findStylePreset(settings, activePresetId);
  const adjusted = current ? isPresetAdjusted(style, scale, current) : true;

  useEffect(() => {
    if (!activePresetId || recentPresetIds[0] === activePresetId) return;
    const timer = window.setTimeout(() => {
      onUpdate((prev) => ({
        ...prev,
        recentPresetIds: [activePresetId, ...prev.recentPresetIds.filter((id) => id !== activePresetId)].slice(
          0,
          MAX_RECENT,
        ),
      }));
    }, USED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [activePresetId, recentPresetIds, onUpdate]);

  const shown = useMemo(() => {
    if (filter === "mine") return customPresets;
    if (filter === "all") return [...customPresets, ...BUILT_IN_STYLE_PRESETS];
    return BUILT_IN_STYLE_PRESETS.filter((p) => p.group === filter);
  }, [filter, customPresets]);
  const shownIndex = shown.findIndex((p) => p.id === activePresetId);
  const step = (by: number) => {
    if (shown.length === 0) return;
    const from = shownIndex < 0 ? (by > 0 ? -1 : 0) : shownIndex;
    choose(shown[(from + by + shown.length) % shown.length]);
  };

  const suggestName = () => {
    const taken = new Set(customPresets.map((p) => p.name));
    const stem = current ? (current.builtIn ? `My ${current.name}` : current.name) : "My style";
    let name = stem;
    for (let i = 2; taken.has(name); i++) name = `${stem} ${i}`;
    return name;
  };

  const saveNaming = () => {
    const name = naming?.name.trim();
    if (!naming || !name) return;
    if (naming.mode === "rename") {
      onUpdate((prev) => ({
        ...prev,
        customPresets: prev.customPresets.map((p) => (p.id === naming.id ? { ...p, name } : p)),
      }));
    } else {
      const id = `custom-${Date.now()}`;
      onUpdate((prev) => ({
        ...prev,
        activePresetId: id,
        customPresets: [{ id, name, scale, style: { ...prev.activeStyle } }, ...prev.customPresets],
      }));
      setTab("styles");
    }
    setNaming(null);
  };

  const saveChanges = () => {
    onUpdate((prev) => ({
      ...prev,
      customPresets: prev.customPresets.map((p) =>
        p.id === activePresetId ? { ...p, scale, style: { ...prev.activeStyle } } : p,
      ),
    }));
  };

  const remove = (id: string) => {
    setConfirmDeleteId(null);
    onUpdate((prev) => ({
      ...prev,
      activePresetId: prev.activePresetId === id ? null : prev.activePresetId,
      customPresets: prev.customPresets.filter((p) => p.id !== id),
      recentPresetIds: prev.recentPresetIds.filter((r) => r !== id),
    }));
  };

  const reset = () => {
    remember(true);
    onUpdate((prev) => ({
      ...prev,
      activeStyle: { ...DEFAULT_SUBTITLE_STYLE },
      activePresetId: "cinema-clean",
    }));
    onScale(1);
  };

  const recent = recentPresetIds
    .map((id) => findStylePreset(settings, id))
    .filter((p): p is SubtitleStylePreset => Boolean(p?.builtIn));

  const backgroundKind = style.coverEnabled ? "cover" : style.chatBgEnabled ? "box" : "none";
  const roles = [
    { role: "history", title: "Past lines", hint: "already said" },
    { role: "current", title: "Current line", hint: "being said now" },
    { role: "future", title: "Next lines", hint: "coming up" },
  ] as Array<{ role: ChatLogCueRole; title: string; hint: string }>;

  return (
    <div className="flex flex-col w-full h-full min-h-0 bg-zinc-950 text-zinc-100 text-[13px] select-none">
      {/* Current style: always visible, whatever tab is open */}
      <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-zinc-800 bg-zinc-900/70 space-y-2.5">
        <div className="flex items-center gap-2">
          <IconButton label="Previous style" onClick={() => step(-1)}>
            <ChevronLeft className="w-5 h-5" />
          </IconButton>
          <div className="flex-1 min-w-0 text-center" data-style-name="true">
            <div className="text-sm font-semibold text-white truncate">
              {current?.name ?? "Your current look"}
              {current && adjusted ? " (changed)" : ""}
            </div>
            <div className="text-[11px] text-zinc-400 tabular-nums">
              {shownIndex >= 0 ? `${shownIndex + 1} of ${shown.length}` : `${shown.length} styles`}
            </div>
          </div>
          <IconButton label="Next style" onClick={() => step(1)}>
            <ChevronRight className="w-5 h-5" />
          </IconButton>
        </div>

        {naming ? (
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              aria-label="Style name"
              value={naming.name}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setNaming({ ...naming, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveNaming();
                if (e.key === "Escape") setNaming(null);
              }}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-cyan-600 text-zinc-100 outline-none select-text"
            />
            <TextButton primary disabled={!naming.name.trim()} onClick={saveNaming}>
              {naming.mode === "rename" ? "Rename" : "Save"}
            </TextButton>
            <TextButton onClick={() => setNaming(null)}>Cancel</TextButton>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {current && !current.builtIn && adjusted && (
              <TextButton primary onClick={saveChanges} title={`Update "${current.name}" with your changes`}>
                Save changes
              </TextButton>
            )}
            <TextButton
              primary={adjusted && (!current || current.builtIn)}
              onClick={() => setNaming({ mode: "new", name: suggestName() })}
              title="Keep this look under a name of your own"
            >
              Save as my style
            </TextButton>
            <span className="flex-1" />
            <TextButton disabled={undoStack.length === 0} onClick={undo} title="Undo the last change">
              <Undo2 className="w-3.5 h-3.5" />
              Undo
            </TextButton>
            <TextButton onClick={reset} title="Back to the standard look and size (you can undo this)">
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </TextButton>
          </div>
        )}
        <SizeControl scale={scale} onChange={changeScale} />
      </div>

      <div role="tablist" className="shrink-0 flex border-b border-zinc-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 py-2.5 text-xs font-medium border-b-2 cursor-pointer transition-colors ${
              tab === t.id
                ? "border-cyan-400 text-cyan-200"
                : "border-transparent text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {tab === "styles" && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <Choice key={f.id} active={filter === f.id} title={f.title} onClick={() => setFilter(f.id)}>
                  {f.label}
                </Choice>
              ))}
            </div>

            {filter === "all" && recent.length > 0 && (
              <Section title="Used recently">
                <div className="flex flex-wrap gap-1.5">
                  {recent.map((p) => (
                    <Choice key={p.id} active={p.id === activePresetId} onClick={() => choose(p)}>
                      {p.name}
                    </Choice>
                  ))}
                </div>
              </Section>
            )}

            {(filter === "all" || filter === "mine") && (
              <Section title="My styles">
                {customPresets.length === 0 ? (
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Pick any style, change what you like, then press Save as my style. It will be kept here at the top.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {customPresets.map((p) => (
                      <div key={p.id}>
                        <StyleTile preset={p} active={p.id === activePresetId} onChoose={choose} />
                        <div className="flex items-center justify-end gap-1 pt-1">
                          {confirmDeleteId === p.id ? (
                            <>
                              <TextButton danger onClick={() => remove(p.id)}>
                                Delete
                              </TextButton>
                              <TextButton onClick={() => setConfirmDeleteId(null)}>Keep</TextButton>
                            </>
                          ) : (
                            <>
                              <IconButton
                                small
                                label={`Rename ${p.name}`}
                                onClick={() => setNaming({ mode: "rename", id: p.id, name: p.name })}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton small label={`Delete ${p.name}`} onClick={() => setConfirmDeleteId(p.id)}>
                                <Trash2 className="w-3.5 h-3.5" />
                              </IconButton>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {(["clean", "cover"] as const)
              .filter((g) => filter === "all" || filter === g)
              .map((g) => (
                <Section
                  key={g}
                  title={g === "clean" ? "For normal videos" : "Hide captions built into the video"}
                >
                  {g === "cover" && (
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Drag your subtitles over the captions in the video. They are blurred away behind your text.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {BUILT_IN_STYLE_PRESETS.filter((p) => p.group === g).map((p) => (
                      <StyleTile key={p.id} preset={p} active={p.id === activePresetId} onChoose={choose} />
                    ))}
                  </div>
                </Section>
              ))}
          </>
        )}

        {tab === "text" && (
          <>
            <label className="block space-y-1.5">
              <span className="text-zinc-300">Font</span>
              <select
                value={style.fontFamily}
                onChange={(e) => update({ fontFamily: e.target.value })}
                className="w-full px-2.5 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100"
              >
                {!FONT_OPTIONS.some((f) => f.value === style.fontFamily) && (
                  <option value={style.fontFamily}>Current font</option>
                )}
                {FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <Row label="Line up text">
              {(
                [
                  ["left", AlignLeft, "Left"],
                  ["center", AlignCenter, "Center"],
                  ["right", AlignRight, "Right"],
                ] as const
              ).map(([id, Icon, label]) => (
                <Choice key={id} active={style.chatAlign === id} title={label} onClick={() => update({ chatAlign: id })}>
                  <Icon className="w-4 h-4" />
                </Choice>
              ))}
            </Row>
            <Row label="Capital letters">
              {(
                [
                  ["none", "As written"],
                  ["uppercase", "ALL CAPS"],
                  ["lowercase", "all small"],
                ] as Array<[SubtitleTextTransform, string]>
              ).map(([id, label]) => (
                <Choice key={id} active={style.textTransform === id} onClick={() => update({ textTransform: id })}>
                  {label}
                </Choice>
              ))}
            </Row>
            <SliderField
              label="Extra thickness"
              value={style.fauxStrokePx}
              min={0}
              max={6}
              step={0.1}
              suffix="px"
              onChange={(v) => update({ fauxStrokePx: v })}
            />
            <SliderField
              label="Row spacing"
              value={style.lineHeight}
              min={0.9}
              max={2.2}
              step={0.05}
              suffix="x"
              onChange={(v) => update({ lineHeight: v })}
            />
            <SliderField
              label="Widest the text may get"
              value={draggedWidthPct ?? style.maxWidthPct}
              min={16}
              max={98}
              step={1}
              suffix="% of the video"
              onChange={(v) => {
                if (draggedWidthPct !== undefined) onWidth(v);
                else update({ maxWidthPct: v });
              }}
            />
          </>
        )}

        {tab === "lines" && (
          <>
            <Section title="How lines move and how long they stay">
              <DirectionButtons
                value={settings.chatScrollDirection}
                onChange={(dir) => {
                  remember(true);
                  onUpdate((prev) => ({ ...prev, chatScrollDirection: dir }));
                }}
              />
              <Toggle
                checked={!style.chatAutoHide}
                label="Keep each line until the next one"
                onChange={(v) => update({ chatAutoHide: !v })}
              />
              {style.chatAutoHide && (
                <DisplayTimeField
                  value={settings.subtitleDurationScaleBias}
                  onChange={(v) => onUpdate((prev) => ({ ...prev, subtitleDurationScaleBias: clampDurationBias(v) }))}
                />
              )}
              <Toggle
                checked={style.chatShowTimestamps}
                label="Show the time of each line"
                onChange={(v) => update({ chatShowTimestamps: v })}
              />
              <Toggle
                checked={style.chatShowSpeakers}
                label="Show who is speaking"
                onChange={(v) => update({ chatShowSpeakers: v })}
              />
              {style.chatShowSpeakers && (
                <Row label="Speaker name color">
                  <Choice active={!style.chatSpeakerColor} onClick={() => update({ chatSpeakerColor: "" })}>
                    Same as line
                  </Choice>
                  <ColorField
                    label="Speaker name color"
                    value={style.chatSpeakerColor || "#FCD34D"}
                    onChange={(v) => update({ chatSpeakerColor: v })}
                  />
                </Row>
              )}
              <SliderField
                label="Gap between lines"
                value={style.chatLineGapPx}
                min={0}
                max={60}
                step={1}
                suffix="px"
                onChange={(v) => update({ chatLineGapPx: v })}
              />
              <SliderField
                label="Fade between lines"
                value={style.edgeFadeMs}
                min={0}
                max={450}
                step={10}
                suffix="ms"
                onChange={(v) => update({ edgeFadeMs: v })}
              />
            </Section>
            {roles.map(({ role, title, hint }) => (
              <LineCard key={role} role={role} title={title} hint={hint} style={style} onChange={update} />
            ))}
          </>
        )}

        {tab === "background" && (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["none", "None", "Only the text"],
                  ["box", "Box", "A colored box behind the text"],
                  ["cover", "Hide captions", "Blur away captions that are part of the video"],
                ] as const
              ).map(([id, label, title]) => (
                <Choice
                  key={id}
                  active={backgroundKind === id}
                  title={title}
                  onClick={() => update({ coverEnabled: id === "cover", chatBgEnabled: id === "box" })}
                >
                  {label}
                </Choice>
              ))}
            </div>
            {backgroundKind !== "none" && (
              <Toggle
                checked={style.chatFitWidth}
                label="Only as wide as the text"
                onChange={(v) => update({ chatFitWidth: v })}
              />
            )}
            {backgroundKind === "none" && (
              <p className="text-xs text-zinc-400">Only the text is shown, straight on the video.</p>
            )}
            {backgroundKind === "box" && (
              <>
                <Row label="Color">
                  <ColorField
                    label="Box color"
                    value={style.chatBgColor}
                    onChange={(v) => update({ chatBgColor: v })}
                  />
                </Row>
                <PercentField
                  label="Transparency"
                  opacity={style.chatBgOpacity}
                  onChange={(v) => update({ chatBgOpacity: v })}
                />
                <Toggle
                  checked={style.chatBlurEnabled}
                  label="Blur the video behind the box"
                  onChange={(v) => update({ chatBlurEnabled: v })}
                />
                <Toggle
                  checked={isLayerClean}
                  label="Keep RTX VSR working (no blur over the video)"
                  onChange={setVideoLayerClean}
                />
                <SliderField label="Round corners" value={style.chatBorderRadius} min={0} max={60} step={1} suffix="px" onChange={(v) => update({ chatBorderRadius: v })} />
                <SliderField label="Space left and right" value={style.chatPaddingX} min={0} max={100} step={1} suffix="px" onChange={(v) => update({ chatPaddingX: v })} />
                <SliderField label="Space above and below" value={style.chatPaddingY} min={0} max={60} step={1} suffix="px" onChange={(v) => update({ chatPaddingY: v })} />
              </>
            )}
            {backgroundKind === "cover" && (
              <>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Drag your subtitles over the captions in the video, then make this just large enough to hide them.
                </p>
                <Row label="Shape">
                  {(
                    [
                      ["soft", "Soft edges"],
                      ["pill", "Rounded"],
                      ["band", "Full width"],
                    ] as const
                  ).map(([id, label]) => (
                    <Choice key={id} active={style.coverShape === id} onClick={() => update({ coverShape: id })}>
                      {label}
                    </Choice>
                  ))}
                </Row>
                {style.coverShape !== "band" && (
                  <SliderField label="Smallest width" value={style.coverMinWidthPct} min={0} max={100} step={1} suffix="% of the video" onChange={(v) => update({ coverMinWidthPct: v })} />
                )}
                <SliderField label="Taller" value={style.coverPadY} min={0} max={200} step={1} suffix="px" onChange={(v) => update({ coverPadY: v })} />
                <SliderField label="Blur" value={style.coverBlurPx} min={0} max={80} step={1} suffix="px" onChange={(v) => update({ coverBlurPx: v })} />
                <Toggle
                  checked={isLayerClean}
                  label="Keep RTX VSR working (no blur over the video)"
                  onChange={setVideoLayerClean}
                />
                {style.coverShape !== "pill" && (
                  <SliderField label="Softness of the edges" value={style.coverFeatherPx} min={0} max={100} step={1} suffix="px" onChange={(v) => update({ coverFeatherPx: v })} />
                )}
                <Row label="Tint">
                  <ColorField label="Tint color" value={style.coverColor} onChange={(v) => update({ coverColor: v })} />
                </Row>
                <PercentField
                  label="Transparency of the tint"
                  opacity={style.coverOpacity}
                  onChange={(v) => update({ coverOpacity: v })}
                />
              </>
            )}
          </>
        )}

        {tab === "effects" && (
          <>
            <EffectCard title="Outline" on={style.strokeEnabled} onToggle={(v) => update({ strokeEnabled: v })}>
              <Row label="Color">
                <ColorField label="Outline color" value={style.strokeColor} onChange={(v) => update({ strokeColor: v })} />
              </Row>
              <SliderField label="Thickness" value={style.strokeWidth} min={0.2} max={12} step={0.1} suffix="px" onChange={(v) => update({ strokeWidth: v })} />
            </EffectCard>
            <EffectCard title="Shadow" on={style.shadowEnabled} onToggle={(v) => update({ shadowEnabled: v })}>
              <Row label="Color">
                <ColorField label="Shadow color" value={style.shadowColor} onChange={(v) => update({ shadowColor: v })} />
              </Row>
              <SliderField label="Softness" value={style.shadowBlur} min={0} max={40} step={1} suffix="px" onChange={(v) => update({ shadowBlur: v })} />
              <SliderField label="Strength" value={style.shadowLayers} min={1} max={3} step={1} onChange={(v) => update({ shadowLayers: v })} />
              <SliderField label="Move left or right" value={style.shadowOffsetX} min={-20} max={20} step={0.5} suffix="px" onChange={(v) => update({ shadowOffsetX: v })} />
              <SliderField label="Move up or down" value={style.shadowOffsetY} min={-20} max={20} step={0.5} suffix="px" onChange={(v) => update({ shadowOffsetY: v })} />
            </EffectCard>
            <EffectCard title="Glow" on={style.glowEnabled} onToggle={(v) => update({ glowEnabled: v })}>
              <Row label="Color">
                <ColorField label="Glow color" value={style.glowColor} onChange={(v) => update({ glowColor: v })} />
              </Row>
              <SliderField label="Size" value={style.glowRadius} min={2} max={60} step={1} suffix="px" onChange={(v) => update({ glowRadius: v })} />
              <SliderField label="Strength" value={Math.round(style.glowIntensity * 100)} min={10} max={100} step={1} suffix="%" onChange={(v) => update({ glowIntensity: v / 100 })} />
            </EffectCard>
          </>
        )}
      </div>
    </div>
  );
};

/** The player redraws many times a second while playing; this only when something in it changed. */
export const SubtitleStylePanel = React.memo(SubtitleStylePanelInner);

const LINE_FIELDS = {
  history: {
    count: "chatHistoryLines",
    color: "chatHistoryColor",
    size: "chatHistorySizeScale",
    opacity: "chatHistoryOpacity",
    weight: "chatHistoryFontWeight",
    italic: "chatHistoryItalic",
  },
  current: {
    count: null,
    color: "chatCurrentColor",
    size: "chatCurrentSizeScale",
    opacity: "chatCurrentOpacity",
    weight: "chatCurrentFontWeight",
    italic: "chatCurrentItalic",
  },
  future: {
    count: "chatFutureLines",
    color: "chatFutureColor",
    size: "chatFutureSizeScale",
    opacity: "chatFutureOpacity",
    weight: "chatFutureFontWeight",
    italic: "chatFutureItalic",
  },
} as const;

const LineCard: React.FC<{
  role: ChatLogCueRole;
  title: string;
  hint: string;
  style: SubtitleStyleConfig;
  onChange: (partial: Partial<SubtitleStyleConfig>) => void;
}> = ({ role, title, hint, style, onChange }) => {
  const f = LINE_FIELDS[role];
  const count = f.count ? style[f.count] : 1;
  const color = style[f.color];
  return (
    <div className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-zinc-100">{title}</span>
        <span className="text-[11px] text-zinc-500 flex-1">{hint}</span>
        {f.count && (
          <Stepper label={title} value={count} max={10} onChange={(v) => onChange({ [f.count as string]: v })} />
        )}
      </div>
      {count > 0 && (
        <>
          <Row label="Color">
            <ColorField label={`${title} color`} value={color} onChange={(v) => onChange({ [f.color]: v })} />
            <Choice active={style[f.italic]} onClick={() => onChange({ [f.italic]: !style[f.italic] })}>
              <span className="italic">Italic</span>
            </Choice>
          </Row>
          <PercentField label="Transparency" opacity={style[f.opacity]} onChange={(v) => onChange({ [f.opacity]: v })} />
          <SliderField label="Size compared to the others" value={Math.round(style[f.size] * 100)} min={30} max={300} step={1} suffix="%" onChange={(v) => onChange({ [f.size]: v / 100 })} />
          <SliderField label="Boldness" value={style[f.weight]} min={100} max={900} step={100} onChange={(v) => onChange({ [f.weight]: v })} />
          {role === "history" && count > 1 && (
            <Toggle
              checked={style.chatFadeOlderHistory}
              label="Fade out the oldest lines"
              onChange={(v) => onChange({ chatFadeOlderHistory: v })}
            />
          )}
        </>
      )}
    </div>
  );
};

const StyleTile = React.memo<{
  preset: SubtitleStylePreset;
  active: boolean;
  onChoose: (preset: SubtitleStylePreset) => void;
}>(({ preset, active, onChoose }) => {
  const look = useMemo(() => {
    const s = { ...DEFAULT_SUBTITLE_STYLE, ...preset.style, fontSizePx: 28, edgeFadeMs: 0 };
    const line = buildChatLogLineStyle(s, "current", 0.62);
    const back = s.coverEnabled
      ? hexToRgba(s.coverColor, Math.max(0.35, s.coverOpacity))
      : s.chatBgEnabled
        ? hexToRgba(s.chatBgColor, s.chatBgOpacity)
        : "transparent";
    return {
      line: { ...line, whiteSpace: "nowrap" } as React.CSSProperties,
      back: { background: back, borderRadius: s.coverEnabled && s.coverShape !== "pill" ? 0 : 10 },
    };
  }, [preset]);
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onChoose(preset)}
      className={`w-full rounded-lg overflow-hidden border text-left cursor-pointer transition-colors ${
        active ? "border-cyan-400 ring-1 ring-cyan-400" : "border-zinc-800 hover:border-zinc-500"
      }`}
    >
      <div className="h-12 flex items-center justify-center overflow-hidden bg-[linear-gradient(120deg,#3b5b7a_0%,#7a8f86_50%,#b58b63_100%)]">
        <div className="px-3 py-0.5" style={look.back}>
          <div style={look.line}>Hello 字幕</div>
        </div>
      </div>
      <div className="flex items-center gap-1 px-2 py-1 bg-zinc-900 text-[11px] text-zinc-200">
        <span className="truncate flex-1">{preset.name}</span>
        {active && <Check className="w-3 h-3 text-cyan-300 shrink-0" />}
      </div>
    </button>
  );
});

/**
 * Follows an input as fast as it reports, but passes on at most one change every 33 ms. Dragging in the color
 * picker sends hundreds of changes, and drawing the player for each of them made React give up and crash.
 * The input keeps its own value while it is being used, so it never waits for the player.
 */
function useThrottledInput<T extends string | number>(
  value: T,
  onChange: (value: T) => void,
  show?: (value: T) => void,
) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingRef = useRef<T | null>(null);
  const timerRef = useRef(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (pendingRef.current !== null) return;
    const el = inputRef.current;
    if (el && el.value !== String(value)) el.value = String(value);
    show?.(value);
  });

  const flush = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;
    const next = pendingRef.current;
    pendingRef.current = null;
    if (next !== null) onChangeRef.current(next);
  }, []);
  // The last change must not get lost when the tab is switched right after it
  useEffect(() => flush, [flush]);

  const push = (next: T) => {
    pendingRef.current = next;
    show?.(next);
    if (!timerRef.current) timerRef.current = window.setTimeout(flush, 33);
  };
  return { inputRef, push };
}

const SliderField: React.FC<{
  label: string;
  value: number;
  /** Shown instead of the plain number */
  display?: string;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
}> = ({ label, value, display, min, max, step, suffix = "", onChange }) => {
  const outRef = useRef<HTMLSpanElement | null>(null);
  const format = (v: number) =>
    `${Number.isInteger(step) ? Math.round(v) : v.toFixed(step < 0.1 ? 2 : 1)}${suffix}`;
  const { inputRef, push } = useThrottledInput<number>(value, onChange, (v) => {
    if (outRef.current) outRef.current.textContent = display !== undefined && v === value ? display : format(v);
  });
  return (
    <label className="block space-y-1">
      <span className="flex items-center justify-between">
        <span className="text-zinc-300">{label}</span>
        <span ref={outRef} className="text-xs text-cyan-300 tabular-nums" />
      </span>
      <input
        ref={inputRef}
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        defaultValue={value}
        onInput={(e) => push(parseFloat(e.currentTarget.value))}
        className="w-full h-1.5 rounded bg-zinc-800 accent-cyan-400 cursor-pointer"
      />
    </label>
  );
};

const DisplayTimeField: React.FC<{ value: number; onChange: (value: number) => void }> = ({
  value,
  onChange,
}) => {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed !== null) {
      const cleaned = typed.trim().replace(/x$/i, "").replace(/^\+/, "").trim();
      const parsed = parseFloat(cleaned);
      if (Number.isFinite(parsed)) onChange(clampDurationBias(parsed));
      setTyped(null);
    }
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-zinc-300">Time on screen</span>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-zinc-400 tabular-nums">
            ({durationBiasToMultiplier(value).toFixed(2)}x time)
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Time on screen value"
            title="Type any exact Display Time value (e.g. -2, 0, 2, 5, 10). Press Enter to apply."
            value={typed ?? String(value)}
            onFocus={(e) => {
              setTyped(String(value));
              e.currentTarget.select();
            }}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                commit();
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                setTyped(null);
                e.currentTarget.blur();
              }
            }}
            className="w-16 px-2 py-0.5 rounded-lg bg-zinc-950 border border-zinc-700 focus:border-amber-400 focus:outline-none text-right tabular-nums text-xs text-amber-300 select-text"
          />
          <span className="text-zinc-400 text-xs">x</span>
        </div>
      </div>
      <input
        type="range"
        aria-label="Time on screen"
        min={-3}
        max={3}
        step={0.1}
        value={Math.max(-3, Math.min(3, value))}
        onChange={(e) => onChange(parseFloat(e.currentTarget.value))}
        className="w-full h-1.5 rounded bg-zinc-800 accent-amber-400 cursor-pointer"
      />
    </div>
  );
};

/** Transparency as people say it: 0% is solid, 100% is invisible. */
const PercentField: React.FC<{ label: string; opacity: number; onChange: (opacity: number) => void }> = ({
  label,
  opacity,
  onChange,
}) => (
  <SliderField
    label={label}
    value={Math.round((1 - opacity) * 100)}
    min={0}
    max={100}
    step={1}
    suffix="%"
    onChange={(v) => onChange(Math.round(100 - v) / 100)}
  />
);

const ColorField: React.FC<{ label: string; value: string; onChange: (hex: string) => void }> = ({
  label,
  value,
  onChange,
}) => {
  const { inputRef, push } = useThrottledInput<string>(value.toLowerCase(), onChange);
  return (
    <input
      ref={inputRef}
      type="color"
      aria-label={label}
      title={label}
      defaultValue={value}
      onInput={(e) => push(e.currentTarget.value)}
      className="w-12 h-8 rounded-lg border border-zinc-700 bg-zinc-900 cursor-pointer"
    />
  );
};

const LOG_MIN = Math.log10(MIN_CAPTION_SCALE);
const LOG_MAX = Math.log10(MAX_CAPTION_SCALE);

/** 10% to 10000%. The slider grows by steps in proportion, so both ends stay easy to set. */
const SizeControl: React.FC<{ scale: number; onChange: (scale: number) => void }> = ({ scale, onChange }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const toScale = (pos: number) => clampCaptionScale(10 ** (LOG_MIN + (pos / 1000) * (LOG_MAX - LOG_MIN)));
  const { inputRef, push } = useThrottledInput<number>(
    Math.round(((Math.log10(scale) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 1000),
    (pos) => onChange(toScale(pos)),
  );
  const commit = () => {
    const pct = parseFloat(typed ?? "");
    if (Number.isFinite(pct) && pct > 0) onChange(pct / 100);
    setTyped(null);
  };
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-zinc-300 shrink-0">Size</span>
      <input
        ref={inputRef}
        type="range"
        aria-label="Subtitle size"
        min={0}
        max={1000}
        step={1}
        defaultValue={0}
        onInput={(e) => push(parseFloat(e.currentTarget.value))}
        className="flex-1 min-w-0 h-1.5 rounded bg-zinc-800 accent-cyan-400 cursor-pointer"
      />
      <input
        type="text"
        inputMode="numeric"
        aria-label="Subtitle size in percent"
        title="Type any size from 10 to 10000"
        value={typed ?? String(Math.round(scale * 100))}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
        className="w-16 px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-700 text-right tabular-nums text-zinc-100 select-text"
      />
      <span className="text-zinc-400">%</span>
    </div>
  );
};

export const Stepper: React.FC<{
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}> = ({ label, value, max, onChange }) => (
  <div className="flex items-center rounded-lg border border-zinc-700 overflow-hidden shrink-0">
    <button
      type="button"
      aria-label={`Fewer: ${label}`}
      disabled={value <= 0}
      onClick={() => onChange(value - 1)}
      className="w-8 h-7 text-base leading-none hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
    >
      −
    </button>
    <span className="w-7 text-center text-xs tabular-nums text-cyan-200">{value}</span>
    <button
      type="button"
      aria-label={`More: ${label}`}
      disabled={value >= max}
      onClick={() => onChange(value + 1)}
      className="w-8 h-7 text-base leading-none hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
    >
      +
    </button>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2.5">
    <h3 className="text-xs font-semibold text-zinc-400">{title}</h3>
    {children}
  </section>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <span className="text-zinc-300">{label}</span>
    <div className="flex items-center gap-1.5">{children}</div>
  </div>
);

const EffectCard: React.FC<{
  title: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: React.ReactNode;
}> = ({ title, on, onToggle, children }) => (
  <div className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
    <Toggle checked={on} label={title} onChange={onToggle} />
    {on && children}
  </div>
);

const Toggle: React.FC<{ checked: boolean; label: string; onChange: (next: boolean) => void }> = ({
  checked,
  label,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
  >
    <span className="text-zinc-200">{label}</span>
    <span className={`w-9 h-5 rounded-full p-0.5 shrink-0 transition-colors ${checked ? "bg-cyan-500" : "bg-zinc-700"}`}>
      <span className={`block w-4 h-4 rounded-full bg-white transition-transform ${checked ? "translate-x-4" : ""}`} />
    </span>
  </button>
);

const Choice: React.FC<{
  active: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, title, onClick, children }) => (
  <button
    type="button"
    aria-pressed={active}
    title={title}
    onClick={onClick}
    className={`flex items-center justify-center px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
      active
        ? "bg-cyan-950/60 border-cyan-500 text-cyan-100"
        : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-zinc-500"
    }`}
  >
    {children}
  </button>
);

const TextButton: React.FC<{
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ primary, danger, disabled, title, onClick, children }) => (
  <button
    type="button"
    disabled={disabled}
    title={title}
    onClick={onClick}
    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-default ${
      danger
        ? "bg-red-700 border-red-600 text-white hover:bg-red-600"
        : primary
          ? "bg-cyan-600 border-cyan-500 text-white hover:bg-cyan-500"
          : "bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800"
    }`}
  >
    {children}
  </button>
);

const IconButton: React.FC<{
  label: string;
  small?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, small, onClick, children }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className={`flex items-center justify-center rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer ${
      small ? "w-7 h-6" : "w-10 h-9 border border-zinc-700 bg-zinc-900"
    }`}
  >
    {children}
  </button>
);
