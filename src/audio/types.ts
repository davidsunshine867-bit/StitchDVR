export type VisualizerStyleId =
  | "bars"
  | "wave"
  | "mirror-bars"
  | "circle"
  | "orbital-8d"
  | "ribbon"
  | "particles"
  | "vu-meters"
  | "helix"
  | "flame-waterfall";

export type VisualizerColorThemeId =
  | "kinetifield-cyan"
  | "neon-emerald"
  | "solar-amber"
  | "violet-prism"
  | "arctic-white"
  | "custom";

export type SpatialRoomId = "studio" | "theater" | "arena" | "cathedral";

export type OrbitPatternId = "cw" | "ccw" | "figure8";

export interface EqBandConfig {
  freqHz: number;
  label: string;
  gainDb: number;
}

export interface AudioPreset {
  id: string;
  name: string;
  description: string;
  eqBandsDb: number[]; // 10 bands matching EQ_FREQUENCIES
  bassBoostEnabled?: boolean;
  bassBoostDb?: number;
  trebleBoostEnabled?: boolean;
  trebleBoostDb?: number;
  voiceBoostEnabled?: boolean;
  voiceBoostDb?: number;
  spatial3DEnabled?: boolean;
  spatial3DDepth?: number;
  spatial3DRoom?: SpatialRoomId;
  spatial3DWet?: number;
  audio8DEnabled?: boolean;
  nightModeEnabled?: boolean;
  warmthEnabled?: boolean;
  warmthAmount?: number;
}

export interface WaveformWindowBounds {
  xPct: number; // left % of viewport (0..95)
  yPct: number; // top % of viewport (0..95)
  widthPx: number;
  heightPx: number;
}

export interface AudioDspSettings {
  /** Master EQ / KinetiField DSP processing switch */
  eqEnabled: boolean;
  /** Whether the floating Waveform popup is shown on the video */
  waveformVisible: boolean;
  activePresetId: string;
  /** 10-band EQ gains in dB (-12..+12) */
  eqBandsDb: number[];
  preampDb: number;
  stereoBalance: number; // -1..+1

  // Tone & Clarity Enhancements
  bassBoostEnabled: boolean;
  bassBoostDb: number; // 0..12
  trebleBoostEnabled: boolean;
  trebleBoostDb: number; // 0..12
  voiceBoostEnabled: boolean;
  voiceBoostDb: number; // 0..10
  noiseReductionEnabled: boolean;
  noiseReductionAmount: number; // 0..100

  // Studio Dynamics & Warmth
  nightModeEnabled: boolean;
  nightModeStrength: number; // 0..100, how close loud sounds are held to the voices
  warmthEnabled: boolean;
  warmthAmount: number; // 0..100

  // 3D Spatial Surround Stage
  spatial3DEnabled: boolean;
  spatial3DDepth: number; // 0..100 (stereo mid-side widening)
  spatial3DRoom: SpatialRoomId;
  spatial3DWet: number; // 0..65 (% acoustic reflections)

  // 8D HRTF Orbital Audio Processor
  audio8DEnabled: boolean;
  audio8DSpeedHz: number; // 0.05..0.50 Hz
  audio8DRadius: number; // 1.0..6.0
  audio8DElevation: number; // -2.0..+2.0
  audio8DDirection: OrbitPatternId;

  // Visualizer Window & Style
  visualizerStyle: VisualizerStyleId;
  visualizerTheme: VisualizerColorThemeId;
  customPrimaryColor: string;
  customSecondaryColor: string;
  visualizerSensitivity: number; // 0.5..2.5
  visualizerSmoothing: number; // 0.2..0.95
  visualizerGlow: boolean;
  visualizerBgOpacity: number; // 0..1
  /** Nothing but the animation on the video: no background, frame or title bar */
  visualizerNoBackground: boolean;
  visualizerShowTelemetry: boolean;
  waveformBounds: WaveformWindowBounds;
}

export const EQ_FREQUENCIES: Array<{ freqHz: number; label: string }> = [
  { freqHz: 32, label: "32" },
  { freqHz: 64, label: "64" },
  { freqHz: 125, label: "125" },
  { freqHz: 250, label: "250" },
  { freqHz: 500, label: "500" },
  { freqHz: 1000, label: "1k" },
  { freqHz: 2000, label: "2k" },
  { freqHz: 4000, label: "4k" },
  { freqHz: 8000, label: "8k" },
  { freqHz: 16000, label: "16k" },
];

export const AUDIO_PRESETS: AudioPreset[] = [
  {
    id: "kinetifield-cinema",
    name: "KinetiField Cinema",
    description: "Warm sub-bass weight, crisp dialogue clarity, and subtle 3D stage depth",
    eqBandsDb: [3.5, 2.5, 1.0, 0, -0.5, 0.5, 2.0, 2.5, 2.0, 3.0],
    bassBoostEnabled: true,
    bassBoostDb: 3.0,
    trebleBoostEnabled: true,
    trebleBoostDb: 2.0,
    voiceBoostEnabled: true,
    voiceBoostDb: 2.5,
    spatial3DEnabled: true,
    spatial3DDepth: 38,
    spatial3DRoom: "theater",
    spatial3DWet: 14,
    audio8DEnabled: false,
    nightModeEnabled: false,
    warmthEnabled: true,
    warmthAmount: 18,
  },
  {
    id: "flat",
    name: "Flat Reference",
    description: "Neutral uncolored response",
    eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bassBoostEnabled: false,
    bassBoostDb: 0,
    trebleBoostEnabled: false,
    trebleBoostDb: 0,
    voiceBoostEnabled: false,
    voiceBoostDb: 0,
    spatial3DEnabled: false,
    audio8DEnabled: false,
    nightModeEnabled: false,
    warmthEnabled: false,
  },
  {
    id: "deep-theater",
    name: "Deep Theater Bass",
    description: "Punchy LFE rumble and wide cinema ambience",
    eqBandsDb: [6.5, 5.5, 3.5, 1.0, -1.0, 0, 1.5, 2.5, 3.0, 2.5],
    bassBoostEnabled: true,
    bassBoostDb: 7.0,
    trebleBoostEnabled: true,
    trebleBoostDb: 2.5,
    voiceBoostEnabled: false,
    spatial3DEnabled: true,
    spatial3DDepth: 55,
    spatial3DRoom: "arena",
    spatial3DWet: 18,
    audio8DEnabled: false,
    warmthEnabled: true,
    warmthAmount: 25,
  },
  {
    id: "crystal-dialogue",
    name: "Crystal Dialogue",
    description: "Elevates speech intelligibility and trims background rumble",
    eqBandsDb: [-4.0, -2.5, -1.0, 0.5, 2.0, 4.0, 5.0, 4.0, 2.0, 1.0],
    bassBoostEnabled: false,
    trebleBoostEnabled: true,
    trebleBoostDb: 2.0,
    voiceBoostEnabled: true,
    voiceBoostDb: 6.5,
    spatial3DEnabled: false,
    audio8DEnabled: false,
    nightModeEnabled: true,
    warmthEnabled: false,
  },
  {
    id: "concert-hall",
    name: "Live Concert Hall",
    description: "Spacious acoustic stage with sparkling top-end",
    eqBandsDb: [3.0, 2.0, 0.5, -1.0, 0, 1.0, 2.5, 3.5, 4.0, 4.5],
    bassBoostEnabled: true,
    bassBoostDb: 3.5,
    trebleBoostEnabled: true,
    trebleBoostDb: 4.0,
    voiceBoostEnabled: false,
    spatial3DEnabled: true,
    spatial3DDepth: 68,
    spatial3DRoom: "cathedral",
    spatial3DWet: 28,
    audio8DEnabled: false,
    warmthEnabled: true,
    warmthAmount: 22,
  },
  {
    id: "8d-immersion",
    name: "8D Orbital Immersion",
    description: "Full HRTF binaural 360° head-orbiting spatial soundscape",
    eqBandsDb: [3.0, 2.5, 1.0, 0, 0, 1.0, 2.0, 3.0, 3.5, 3.0],
    bassBoostEnabled: true,
    bassBoostDb: 4.0,
    trebleBoostEnabled: true,
    trebleBoostDb: 3.0,
    voiceBoostEnabled: false,
    spatial3DEnabled: true,
    spatial3DDepth: 55,
    spatial3DRoom: "theater",
    spatial3DWet: 26,
    audio8DEnabled: true,
    warmthEnabled: true,
    warmthAmount: 20,
  },
  {
    id: "night-leveling",
    name: "Night Whisper Mode",
    description: "Tames sudden loud peaks while keeping quiet speech clear",
    eqBandsDb: [-2.0, -1.0, 0, 1.5, 2.5, 3.5, 3.5, 2.5, 1.0, 0],
    bassBoostEnabled: false,
    trebleBoostEnabled: false,
    voiceBoostEnabled: true,
    voiceBoostDb: 4.0,
    spatial3DEnabled: false,
    audio8DEnabled: false,
    nightModeEnabled: true,
    warmthEnabled: false,
  },
];

export const VISUALIZER_COLOR_THEMES: Array<{
  id: VisualizerColorThemeId;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
}> = [
  {
    id: "kinetifield-cyan",
    name: "KinetiField Cyan",
    primary: "#22d3ee",
    secondary: "#3b82f6",
    accent: "#a855f7",
  },
  {
    id: "neon-emerald",
    name: "Neon Matrix",
    primary: "#34d399",
    secondary: "#10b981",
    accent: "#06b6d4",
  },
  {
    id: "solar-amber",
    name: "Solar Plasma",
    primary: "#fbbf24",
    secondary: "#f97316",
    accent: "#ef4444",
  },
  {
    id: "violet-prism",
    name: "Violet Prism",
    primary: "#c084fc",
    secondary: "#ec4899",
    accent: "#6366f1",
  },
  {
    id: "arctic-white",
    name: "Studio White",
    primary: "#f8fafc",
    secondary: "#94a3b8",
    accent: "#38bdf8",
  },
  {
    id: "custom",
    name: "Custom Colors",
    primary: "#22d3ee",
    secondary: "#a855f7",
    accent: "#f472b6",
  },
];

export const VISUALIZER_STYLES: Array<{
  id: VisualizerStyleId;
  name: string;
  description: string;
}> = [
  { id: "bars", name: "Spectrum Bars", description: "64-band EQ bars with floating peak caps" },
  { id: "wave", name: "Oscilloscope Wave", description: "Silky live waveform trace with aura fill" },
  { id: "mirror-bars", name: "Mirror EQ", description: "Dual symmetrical frequency bars" },
  { id: "circle", name: "Radial Halo", description: "360° circular pulsing frequency crown" },
  { id: "orbital-8d", name: "8D Orbit Radar", description: "Live 8D soundstage azimuth orbit + spectrum" },
  { id: "ribbon", name: "Aurora Ribbon", description: "Dual layered smooth frequency curves" },
  { id: "particles", name: "Kinetic Particles", description: "Beat-reactive glowing particle cloud" },
  { id: "vu-meters", name: "Studio VU + Bands", description: "Segmented LED stereo VU + harmonic bars" },
  { id: "helix", name: "Harmonic Helix", description: "Dual phase-shifted audio DNA waves" },
  { id: "flame-waterfall", name: "Spectral Crest", description: "Rolling spectrographic horizon echoes" },
];

export const DEFAULT_WAVEFORM_BOUNDS: WaveformWindowBounds = {
  xPct: 68,
  yPct: 64,
  widthPx: 340,
  heightPx: 164,
};

export const DEFAULT_AUDIO_DSP_SETTINGS: AudioDspSettings = {
  eqEnabled: true,
  waveformVisible: false,
  activePresetId: "kinetifield-cinema",
  eqBandsDb: [3.5, 2.5, 1.0, 0, -0.5, 0.5, 2.0, 2.5, 2.0, 3.0],
  preampDb: 0,
  stereoBalance: 0,
  bassBoostEnabled: true,
  bassBoostDb: 3.0,
  trebleBoostEnabled: true,
  trebleBoostDb: 2.0,
  voiceBoostEnabled: true,
  voiceBoostDb: 2.5,
  noiseReductionEnabled: false,
  noiseReductionAmount: 45,
  nightModeEnabled: false,
  nightModeStrength: 75,
  warmthEnabled: true,
  warmthAmount: 18,
  spatial3DEnabled: true,
  spatial3DDepth: 38,
  spatial3DRoom: "theater",
  spatial3DWet: 14,
  audio8DEnabled: false,
  audio8DSpeedHz: 0.14,
  audio8DRadius: 3.2,
  audio8DElevation: 0.3,
  audio8DDirection: "cw",
  visualizerStyle: "bars",
  visualizerTheme: "kinetifield-cyan",
  customPrimaryColor: "#22d3ee",
  customSecondaryColor: "#a855f7",
  visualizerSensitivity: 1.25,
  visualizerSmoothing: 0.78,
  visualizerGlow: true,
  visualizerBgOpacity: 0.72,
  visualizerNoBackground: false,
  visualizerShowTelemetry: true,
  waveformBounds: { ...DEFAULT_WAVEFORM_BOUNDS },
};
