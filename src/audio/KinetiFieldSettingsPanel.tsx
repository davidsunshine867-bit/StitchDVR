import React, { useEffect, useState } from "react";
import {
  Activity,
  AudioWaveform,
  Compass,
  Headphones,
  Mic,
  Moon,
  Palette,
  Power,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  Waves,
} from "lucide-react";
import {
  AUDIO_PRESETS,
  DEFAULT_AUDIO_DSP_SETTINGS,
  DEFAULT_WAVEFORM_BOUNDS,
  EQ_FREQUENCIES,
  VISUALIZER_COLOR_THEMES,
  VISUALIZER_STYLES,
  type AudioDspSettings,
  type OrbitPatternId,
  type SpatialRoomId,
} from "./types";
import { applyPresetToAudioSettings, kinetiFieldEngine } from "./kinetiFieldEngine";

interface KinetiFieldSettingsPanelProps {
  settings: AudioDspSettings;
  onChange: (next: AudioDspSettings) => void;
}

type StudioTab = "eq-tone" | "spatial-8d" | "visualizer";

/** The content of the "Sound and EQ" window (see multiscreen/ToolWindow.tsx). */
export const KinetiFieldSettingsPanel: React.FC<KinetiFieldSettingsPanelProps> = ({
  settings,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>("eq-tone");

  const [speakers, setSpeakers] = useState<number | null>(null);

  useEffect(() => {
    const read = () => setSpeakers(kinetiFieldEngine.getSpeakerChannels());
    read();
    const timer = window.setInterval(read, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const update = (partial: Partial<AudioDspSettings>) => {
    onChange({ ...settings, ...partial });
  };

  const handleEqBandChange = (idx: number, nextDb: number) => {
    const nextBands = [...settings.eqBandsDb];
    nextBands[idx] = nextDb;
    onChange({
      ...settings,
      activePresetId: "custom",
      eqBandsDb: nextBands,
    });
  };

  return (
      <div className="h-full w-full bg-zinc-950 flex flex-col overflow-hidden text-zinc-100 select-none">
        {/* Top Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-800 bg-gradient-to-r from-zinc-900 via-zinc-900/95 to-cyan-950/30 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/25 to-purple-500/25 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <AudioWaveform className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold tracking-wide text-white">
                  KinetiField™ Spatial Audio &amp; EQ Studio
                </h2>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-cyan-950/60 border border-cyan-500/40 text-cyan-300">
                  WebAudio DSP
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                10-Band EQ, HRTF 8D Orbital Panner, 3D Acoustic Stage, Vocal Clarity, Noise Reduction &amp; Live Visualizer
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => update({ eqEnabled: !settings.eqEnabled })}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                settings.eqEnabled
                  ? "bg-emerald-950/60 border-emerald-500/70 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.25)]"
                  : "bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white"
              }`}
              title="Enable or bypass KinetiField audio processing (Waveform continues monitoring even when bypassed)"
            >
              <Power className="w-3.5 h-3.5" />
              <span>{settings.eqEnabled ? "DSP Active" : "Bypassed"}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onChange({
                  ...DEFAULT_AUDIO_DSP_SETTINGS,
                  eqBandsDb: [...DEFAULT_AUDIO_DSP_SETTINGS.eqBandsDb],
                  waveformVisible: settings.waveformVisible,
                  waveformBounds: settings.waveformBounds,
                })
              }
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
              title="Reset KinetiField audio DSP settings to Cinema Default"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 border-b border-zinc-800 bg-zinc-950 text-xs font-medium shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("eq-tone")}
            className={`py-2.5 flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === "eq-tone"
                ? "border-cyan-400 text-cyan-200 bg-cyan-950/15"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>10-Band EQ &amp; Tone Boost</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("spatial-8d")}
            className={`py-2.5 flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === "spatial-8d"
                ? "border-purple-400 text-purple-200 bg-purple-950/15"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>3D Stage &amp; 8D Orbital</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("visualizer")}
            className={`py-2.5 flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === "visualizer"
                ? "border-amber-400 text-amber-200 bg-amber-950/15"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Waveform &amp; Colors</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 min-h-0">
          {activeTab === "eq-tone" && (
            <>
              {/* Presets Strip */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                    Acoustic Profiles
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {AUDIO_PRESETS.find((p) => p.id === settings.activePresetId)?.description ||
                      "Custom user curve"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AUDIO_PRESETS.map((preset) => {
                    const active = settings.activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onChange(applyPresetToAudioSettings(settings, preset.id))}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? "bg-cyan-950/60 border-cyan-500/70 text-cyan-200"
                            : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white"
                        }`}
                        title={preset.description}
                      >
                        {preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {speakers !== null && (
                <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <Headphones className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>
                    {speakers === 2
                      ? "Windows sound output: stereo. Every movie channel, voices included, is mixed into left and right before the EQ."
                      : `Windows sound output: ${speakers === 8 ? "7.1" : "5.1"} surround. The EQ runs on each of the ${speakers} channels${
                          settings.audio8DEnabled ? ", except while 8D is on, which plays in stereo" : ""
                        }.`}
                  </span>
                </div>
              )}

              {/* 10-Band Vertical Graphic Equalizer */}
              <div className="p-4 rounded-xl bg-zinc-900/55 border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                    10-Band Graphic Equalizer (-12 dB to +12 dB)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...settings,
                        activePresetId: "flat",
                        eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                      })
                    }
                    className="text-[11px] font-mono text-zinc-400 hover:text-cyan-300 cursor-pointer"
                  >
                    Flatten All
                  </button>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 pt-1">
                  {EQ_FREQUENCIES.map((band, idx) => {
                    const val = settings.eqBandsDb[idx] ?? 0;
                    return (
                      <div
                        key={band.freqHz}
                        className="flex flex-col items-center gap-1.5 p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/80"
                      >
                        <span
                          className={`text-[10px] font-mono tabular-nums ${
                            Math.abs(val) > 0.1 ? "text-cyan-300" : "text-zinc-500"
                          }`}
                        >
                          {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                        </span>
                        <input
                          type="range"
                          min="-12"
                          max="12"
                          step="0.5"
                          value={val}
                          onChange={(e) => handleEqBandChange(idx, Number(e.target.value))}
                          className="h-24 w-2 accent-cyan-400 cursor-pointer"
                          style={{ writingMode: "vertical-lr", direction: "rtl" }}
                          title={`${band.label}Hz: ${val > 0 ? `+${val}` : val} dB`}
                        />
                        <span className="text-[10px] font-mono text-zinc-400">
                          {band.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Boosts, Clarity, Noise Reduction & Studio Processors */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {/* Bass Boost */}
                <ProcessorCard
                  icon={<Volume2 className="w-4 h-4 text-rose-400" />}
                  title="Bass Boost (85Hz LFE)"
                  subtitle="Deep sub-harmonic weight"
                  enabled={settings.bassBoostEnabled}
                  onToggle={(v) => update({ bassBoostEnabled: v })}
                >
                  <SliderRow
                    label="Boost Gain"
                    value={settings.bassBoostDb}
                    min={0}
                    max={12}
                    step={0.5}
                    suffix=" dB"
                    accent="accent-rose-400"
                    onChange={(v) => update({ bassBoostDb: v, bassBoostEnabled: v > 0 })}
                  />
                </ProcessorCard>

                {/* Treble / Air Boost */}
                <ProcessorCard
                  icon={<Sparkles className="w-4 h-4 text-sky-400" />}
                  title="Treble / Air Boost"
                  subtitle="7.6kHz sparkle & detail"
                  enabled={settings.trebleBoostEnabled}
                  onToggle={(v) => update({ trebleBoostEnabled: v })}
                >
                  <SliderRow
                    label="Air Gain"
                    value={settings.trebleBoostDb}
                    min={0}
                    max={12}
                    step={0.5}
                    suffix=" dB"
                    accent="accent-sky-400"
                    onChange={(v) => update({ trebleBoostDb: v, trebleBoostEnabled: v > 0 })}
                  />
                </ProcessorCard>

                {/* Voice / Dialogue Boost */}
                <ProcessorCard
                  icon={<Mic className="w-4 h-4 text-amber-400" />}
                  title="Voice / Dialogue Boost"
                  subtitle="Focuses 2.4kHz speech clarity"
                  enabled={settings.voiceBoostEnabled}
                  onToggle={(v) => update({ voiceBoostEnabled: v })}
                >
                  <SliderRow
                    label="Clarity Boost"
                    value={settings.voiceBoostDb}
                    min={0}
                    max={10}
                    step={0.5}
                    suffix=" dB"
                    accent="accent-amber-400"
                    onChange={(v) => update({ voiceBoostDb: v, voiceBoostEnabled: v > 0 })}
                  />
                </ProcessorCard>

                {/* Noise Reduction */}
                <ProcessorCard
                  icon={<ShieldCheck className="w-4 h-4 text-emerald-400" />}
                  title="Noise Reduction"
                  subtitle="Rumble cut, 60Hz hum notch & hiss filter"
                  enabled={settings.noiseReductionEnabled}
                  onToggle={(v) => update({ noiseReductionEnabled: v })}
                >
                  <SliderRow
                    label="Cleanup Strength"
                    value={settings.noiseReductionAmount}
                    min={0}
                    max={100}
                    step={5}
                    suffix="%"
                    accent="accent-emerald-400"
                    onChange={(v) =>
                      update({ noiseReductionAmount: v, noiseReductionEnabled: v > 0 })
                    }
                  />
                </ProcessorCard>

                {/* Tube Warmth Harmonic Exciter */}
                <ProcessorCard
                  icon={<Waves className="w-4 h-4 text-orange-400" />}
                  title="Tube Warmth Exciter"
                  subtitle="Analog even-harmonic saturation"
                  enabled={settings.warmthEnabled}
                  onToggle={(v) => update({ warmthEnabled: v })}
                >
                  <SliderRow
                    label="Saturation Drive"
                    value={settings.warmthAmount}
                    min={0}
                    max={100}
                    step={5}
                    suffix="%"
                    accent="accent-orange-400"
                    onChange={(v) => update({ warmthAmount: v, warmthEnabled: v > 0 })}
                  />
                </ProcessorCard>

                {/* Night Mode + Master Preamp & Balance */}
                <ProcessorCard
                  icon={<Moon className="w-4 h-4 text-indigo-400" />}
                  title="Night Whisper Leveler"
                  subtitle="Holds gunfire and explosions near the level of the voices"
                  enabled={settings.nightModeEnabled}
                  onToggle={(v) => update({ nightModeEnabled: v })}
                >
                  <div className="space-y-2">
                    <SliderRow
                      label="Hold Down Loud Sounds"
                      value={settings.nightModeStrength}
                      min={0}
                      max={100}
                      step={5}
                      suffix="%"
                      accent="accent-indigo-400"
                      onChange={(v) => update({ nightModeStrength: v, nightModeEnabled: true })}
                    />
                    <SliderRow
                      label="Master Preamp"
                      value={settings.preampDb}
                      min={-12}
                      max={12}
                      step={0.5}
                      suffix=" dB"
                      accent="accent-indigo-400"
                      onChange={(v) => update({ preampDb: v })}
                    />
                    <SliderRow
                      label="L/R Balance"
                      value={Math.round(settings.stereoBalance * 100)}
                      min={-100}
                      max={100}
                      step={5}
                      suffix="%"
                      accent="accent-indigo-400"
                      onChange={(v) => update({ stereoBalance: v / 100 })}
                    />
                  </div>
                </ProcessorCard>
              </div>
            </>
          )}

          {activeTab === "spatial-8d" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* 3D Spatial Soundstage */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-cyan-900/50 space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Headphones className="w-4 h-4 text-cyan-400" />
                    <div>
                      <div className="font-semibold text-white">
                        3D Spatial Surround Stage
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Mid/Side stereo widener + synthetic acoustic convolver
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.spatial3DEnabled}
                    onChange={(v) => update({ spatial3DEnabled: v })}
                  />
                </div>

                <SliderRow
                  label="3D Stage Width (Mid/Side Matrix)"
                  value={settings.spatial3DDepth}
                  min={0}
                  max={100}
                  step={2}
                  suffix="%"
                  accent="accent-cyan-400"
                  onChange={(v) => update({ spatial3DDepth: v, spatial3DEnabled: true })}
                />

                <SliderRow
                  label="Acoustic Room Reflections (Wet Mix)"
                  value={settings.spatial3DWet}
                  min={0}
                  max={65}
                  step={1}
                  suffix="%"
                  accent="accent-cyan-400"
                  onChange={(v) => update({ spatial3DWet: v, spatial3DEnabled: true })}
                />

                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    Virtual Room Model
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["studio", "theater", "arena", "cathedral"] as SpatialRoomId[]).map(
                      (room) => (
                        <button
                          key={room}
                          type="button"
                          onClick={() => update({ spatial3DRoom: room, spatial3DEnabled: true })}
                          className={`py-1.5 rounded-lg border text-[11px] capitalize cursor-pointer ${
                            settings.spatial3DRoom === room
                              ? "bg-cyan-950/60 border-cyan-500/70 text-cyan-200"
                              : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {room}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              </div>

              {/* 8D HRTF Orbital Audio */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-purple-900/50 space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-purple-400" />
                    <div>
                      <div className="font-semibold text-white">
                        8D HRTF Orbital Processor
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Open-source Web Audio KEMAR/IRCAM HRTF binaural 360° orbit
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={settings.audio8DEnabled}
                    onChange={(v) => update({ audio8DEnabled: v })}
                  />
                </div>

                <SliderRow
                  label="Orbit Speed"
                  value={Number(settings.audio8DSpeedHz.toFixed(2))}
                  min={0.05}
                  max={0.5}
                  step={0.01}
                  suffix=" Hz"
                  accent="accent-purple-400"
                  onChange={(v) => update({ audio8DSpeedHz: v, audio8DEnabled: true })}
                />

                <SliderRow
                  label="Spatial Orbit Radius"
                  value={Number(settings.audio8DRadius.toFixed(1))}
                  min={1.0}
                  max={6.0}
                  step={0.2}
                  suffix=" m"
                  accent="accent-purple-400"
                  onChange={(v) => update({ audio8DRadius: v, audio8DEnabled: true })}
                />

                <SliderRow
                  label="Head Elevation (Vertical Z/Y)"
                  value={Number(settings.audio8DElevation.toFixed(1))}
                  min={-2.0}
                  max={2.0}
                  step={0.1}
                  suffix=" m"
                  accent="accent-purple-400"
                  onChange={(v) => update({ audio8DElevation: v, audio8DEnabled: true })}
                />

                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    Orbit Path Pattern
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "cw", label: "Clockwise 360°" },
                        { id: "ccw", label: "Counter-CW" },
                        { id: "figure8", label: "Figure-8 Infinity" },
                      ] as Array<{ id: OrbitPatternId; label: string }>
                    ).map((pat) => (
                      <button
                        key={pat.id}
                        type="button"
                        onClick={() => update({ audio8DDirection: pat.id, audio8DEnabled: true })}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] cursor-pointer ${
                          settings.audio8DDirection === pat.id
                            ? "bg-purple-950/60 border-purple-500/70 text-purple-200"
                            : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {pat.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "visualizer" && (
            <div className="space-y-4 text-xs">
              {/* Popup visibility & reset bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-zinc-900/55 border border-zinc-800">
                <div>
                  <div className="font-semibold text-white">Floating Audio Waveform Window</div>
                  <div className="text-[11px] text-zinc-400">
                    Monitors live audio whether EQ, 3D, or 8D DSP are enabled or bypassed
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => update({ waveformBounds: { ...DEFAULT_WAVEFORM_BOUNDS } })}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
                  >
                    Reset Position &amp; Size
                  </button>
                  <ToggleSwitch
                    checked={settings.waveformVisible}
                    onChange={(v) => update({ waveformVisible: v })}
                  />
                </div>
              </div>

              {/* 10 Visual Representations */}
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Visual Representation Style (10 Modes)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {VISUALIZER_STYLES.map((st) => {
                    const active = settings.visualizerStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => update({ visualizerStyle: st.id, waveformVisible: true })}
                        className={`flex flex-col justify-start p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? "bg-amber-950/45 border-amber-500/70 text-white"
                            : "bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <div className="font-semibold text-[11px] break-words">{st.name}</div>
                        <div className="text-[10px] text-zinc-400 leading-snug mt-0.5 break-words">
                          {st.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Themes + Custom Colors + Reactivity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-zinc-900/55 border border-zinc-800 space-y-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                    <Palette className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Waveform Color Palette</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {VISUALIZER_COLOR_THEMES.map((theme) => {
                      const active = settings.visualizerTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => update({ visualizerTheme: theme.id })}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                            active
                              ? "bg-zinc-800 border-cyan-500/70 text-white"
                              : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                            style={{
                              background: `linear-gradient(135deg, ${theme.primary}, ${theme.accent})`,
                            }}
                          />
                          <span className="min-w-0 break-words text-left">{theme.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {settings.visualizerTheme === "custom" && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                        <span className="text-zinc-300">Primary</span>
                        <input
                          type="color"
                          value={settings.customPrimaryColor}
                          onChange={(e) => update({ customPrimaryColor: e.target.value })}
                          className="w-6 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                        <span className="text-zinc-300">Accent</span>
                        <input
                          type="color"
                          value={settings.customSecondaryColor}
                          onChange={(e) => update({ customSecondaryColor: e.target.value })}
                          className="w-6 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-zinc-900/55 border border-zinc-800 space-y-3">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                    Motion, Glow &amp; Window Transparency
                  </div>
                  <SliderRow
                    label="Visual Reactivity / Gain"
                    value={Number(settings.visualizerSensitivity.toFixed(2))}
                    min={0.5}
                    max={2.5}
                    step={0.05}
                    suffix="x"
                    accent="accent-amber-400"
                    onChange={(v) => update({ visualizerSensitivity: v })}
                  />
                  <SliderRow
                    label="Motion Smoothing"
                    value={Math.round(settings.visualizerSmoothing * 100)}
                    min={20}
                    max={95}
                    step={5}
                    suffix="%"
                    accent="accent-amber-400"
                    onChange={(v) => update({ visualizerSmoothing: v / 100 })}
                  />
                  <SliderRow
                    label="Window Background Opacity"
                    value={Math.round(settings.visualizerBgOpacity * 100)}
                    min={0}
                    max={100}
                    step={5}
                    suffix="%"
                    accent="accent-amber-400"
                    onChange={(v) => update({ visualizerBgOpacity: v / 100, visualizerNoBackground: false })}
                  />
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div>
                      <div className="text-zinc-300">Hide Background Completely</div>
                      <div className="text-[10px] text-zinc-500 leading-snug">
                        Only the animation shows on the video. Move the mouse over it to move, resize or change it.
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={settings.visualizerNoBackground}
                      onChange={(v) => update({ visualizerNoBackground: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-zinc-300">Neon Glow Aura</span>
                    <ToggleSwitch
                      checked={settings.visualizerGlow}
                      onChange={(v) => update({ visualizerGlow: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-300">Show Live Peak dB Telemetry</span>
                    <ToggleSwitch
                      checked={settings.visualizerShowTelemetry}
                      onChange={(v) => update({ visualizerShowTelemetry: v })}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
  );
};

const ToggleSwitch: React.FC<{ checked: boolean; onChange: (v: boolean) => void }> = ({
  checked,
  onChange,
}) => (
  <button
    type="button"
    onClick={() => onChange(!checked)}
    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase border transition-colors cursor-pointer ${
      checked
        ? "bg-cyan-500/20 border-cyan-400/70 text-cyan-200"
        : "bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300"
    }`}
  >
    {checked ? "ON" : "OFF"}
  </button>
);

const ProcessorCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  children: React.ReactNode;
}> = ({ icon, title, subtitle, enabled, onToggle, children }) => (
  <div
    className={`p-3.5 rounded-xl border transition-colors space-y-2.5 ${
      enabled ? "bg-zinc-900/70 border-zinc-700" : "bg-zinc-900/35 border-zinc-800/70 opacity-85"
    }`}
  >
    <div className="flex items-start justify-between gap-2">
      <div className="flex items-start gap-2 min-w-0">
        <div className="mt-0.5 shrink-0">{icon}</div>
        <div className="min-w-0">
          <div className="font-semibold text-white break-words">{title}</div>
          <div className="text-[10px] text-zinc-400 leading-snug">{subtitle}</div>
        </div>
      </div>
      <ToggleSwitch checked={enabled} onChange={onToggle} />
    </div>
    <div>{children}</div>
  </div>
);

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  accent?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, suffix = "", accent = "accent-cyan-400", onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[10px] font-mono">
      <span className="text-zinc-400">{label}</span>
      <span className="text-zinc-200 tabular-nums">
        {value}
        {suffix}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`w-full ${accent} bg-zinc-800 rounded appearance-none h-1.5 cursor-pointer`}
    />
  </div>
);
