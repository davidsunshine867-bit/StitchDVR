import { safeLocalStorage } from "../utils";
import {
  createChannelMatrix,
  FULL_CHANNELS,
  loadChannelProbe,
  probeChannels,
  routesForSource,
  TO_51,
  TO_STEREO,
  type ChannelMatrix,
} from "./channelLayout";
import { createNightLeveler, loadNightLeveler } from "./nightLeveler";
import {
  AUDIO_PRESETS,
  DEFAULT_AUDIO_DSP_SETTINGS,
  DEFAULT_WAVEFORM_BOUNDS,
  EQ_FREQUENCIES,
  type AudioDspSettings,
  type SpatialRoomId,
} from "./types";

const AUDIO_STORAGE_KEY = "stitch_dvr_kinetifield_audio_v1";

export function loadAudioDspSettings(): AudioDspSettings {
  try {
    const raw = safeLocalStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_AUDIO_DSP_SETTINGS,
        eqBandsDb: [...DEFAULT_AUDIO_DSP_SETTINGS.eqBandsDb],
        waveformBounds: { ...DEFAULT_WAVEFORM_BOUNDS },
      };
    }
    const parsed = JSON.parse(raw) as Partial<AudioDspSettings>;
    const eqBands =
      Array.isArray(parsed.eqBandsDb) && parsed.eqBandsDb.length === 10
        ? parsed.eqBandsDb.map((v) =>
            Number.isFinite(v) ? Math.max(-12, Math.min(12, Number(v))) : 0,
          )
        : [...DEFAULT_AUDIO_DSP_SETTINGS.eqBandsDb];

    const bounds = parsed.waveformBounds;
    return {
      ...DEFAULT_AUDIO_DSP_SETTINGS,
      ...parsed,
      eqBandsDb: eqBands,
      preampDb: Number.isFinite(parsed.preampDb)
        ? Math.max(-12, Math.min(12, Number(parsed.preampDb)))
        : 0,
      stereoBalance: Number.isFinite(parsed.stereoBalance)
        ? Math.max(-1, Math.min(1, Number(parsed.stereoBalance)))
        : 0,
      bassBoostDb: Number.isFinite(parsed.bassBoostDb)
        ? Math.max(0, Math.min(12, Number(parsed.bassBoostDb)))
        : DEFAULT_AUDIO_DSP_SETTINGS.bassBoostDb,
      trebleBoostDb: Number.isFinite(parsed.trebleBoostDb)
        ? Math.max(0, Math.min(12, Number(parsed.trebleBoostDb)))
        : DEFAULT_AUDIO_DSP_SETTINGS.trebleBoostDb,
      voiceBoostDb: Number.isFinite(parsed.voiceBoostDb)
        ? Math.max(0, Math.min(10, Number(parsed.voiceBoostDb)))
        : DEFAULT_AUDIO_DSP_SETTINGS.voiceBoostDb,
      noiseReductionAmount: Number.isFinite(parsed.noiseReductionAmount)
        ? Math.max(0, Math.min(100, Number(parsed.noiseReductionAmount)))
        : DEFAULT_AUDIO_DSP_SETTINGS.noiseReductionAmount,
      warmthAmount: Number.isFinite(parsed.warmthAmount)
        ? Math.max(0, Math.min(100, Number(parsed.warmthAmount)))
        : DEFAULT_AUDIO_DSP_SETTINGS.warmthAmount,
      nightModeStrength: Number.isFinite(parsed.nightModeStrength)
        ? Math.max(0, Math.min(100, Number(parsed.nightModeStrength)))
        : DEFAULT_AUDIO_DSP_SETTINGS.nightModeStrength,
      spatial3DDepth: Number.isFinite(parsed.spatial3DDepth)
        ? Math.max(0, Math.min(100, Number(parsed.spatial3DDepth)))
        : DEFAULT_AUDIO_DSP_SETTINGS.spatial3DDepth,
      spatial3DWet: Number.isFinite(parsed.spatial3DWet)
        ? Math.max(0, Math.min(65, Number(parsed.spatial3DWet)))
        : DEFAULT_AUDIO_DSP_SETTINGS.spatial3DWet,
      audio8DSpeedHz: Number.isFinite(parsed.audio8DSpeedHz)
        ? Math.max(0.05, Math.min(0.6, Number(parsed.audio8DSpeedHz)))
        : DEFAULT_AUDIO_DSP_SETTINGS.audio8DSpeedHz,
      audio8DRadius: Number.isFinite(parsed.audio8DRadius)
        ? Math.max(0.8, Math.min(6, Number(parsed.audio8DRadius)))
        : DEFAULT_AUDIO_DSP_SETTINGS.audio8DRadius,
      audio8DElevation: Number.isFinite(parsed.audio8DElevation)
        ? Math.max(-2, Math.min(2, Number(parsed.audio8DElevation)))
        : DEFAULT_AUDIO_DSP_SETTINGS.audio8DElevation,
      visualizerSensitivity: Number.isFinite(parsed.visualizerSensitivity)
        ? Math.max(0.4, Math.min(2.6, Number(parsed.visualizerSensitivity)))
        : DEFAULT_AUDIO_DSP_SETTINGS.visualizerSensitivity,
      visualizerSmoothing: Number.isFinite(parsed.visualizerSmoothing)
        ? Math.max(0.15, Math.min(0.95, Number(parsed.visualizerSmoothing)))
        : DEFAULT_AUDIO_DSP_SETTINGS.visualizerSmoothing,
      visualizerBgOpacity: Number.isFinite(parsed.visualizerBgOpacity)
        ? Math.max(0.08, Math.min(0.95, Number(parsed.visualizerBgOpacity)))
        : DEFAULT_AUDIO_DSP_SETTINGS.visualizerBgOpacity,
      waveformBounds:
        bounds &&
        Number.isFinite(bounds.xPct) &&
        Number.isFinite(bounds.yPct) &&
        Number.isFinite(bounds.widthPx) &&
        Number.isFinite(bounds.heightPx)
          ? {
              xPct: Math.max(0, Math.min(92, Number(bounds.xPct))),
              yPct: Math.max(0, Math.min(92, Number(bounds.yPct))),
              widthPx: Math.max(230, Math.min(960, Number(bounds.widthPx))),
              heightPx: Math.max(120, Math.min(640, Number(bounds.heightPx))),
            }
          : { ...DEFAULT_WAVEFORM_BOUNDS },
    };
  } catch {
    return {
      ...DEFAULT_AUDIO_DSP_SETTINGS,
      eqBandsDb: [...DEFAULT_AUDIO_DSP_SETTINGS.eqBandsDb],
      waveformBounds: { ...DEFAULT_WAVEFORM_BOUNDS },
    };
  }
}

export function saveAudioDspSettings(settings: AudioDspSettings): void {
  try {
    safeLocalStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function applyPresetToAudioSettings(
  current: AudioDspSettings,
  presetId: string,
): AudioDspSettings {
  const preset = AUDIO_PRESETS.find((p) => p.id === presetId);
  if (!preset) return current;
  return {
    ...current,
    activePresetId: preset.id,
    eqBandsDb: [...preset.eqBandsDb],
    bassBoostEnabled: preset.bassBoostEnabled ?? current.bassBoostEnabled,
    bassBoostDb: preset.bassBoostDb ?? current.bassBoostDb,
    trebleBoostEnabled: preset.trebleBoostEnabled ?? current.trebleBoostEnabled,
    trebleBoostDb: preset.trebleBoostDb ?? current.trebleBoostDb,
    voiceBoostEnabled: preset.voiceBoostEnabled ?? current.voiceBoostEnabled,
    voiceBoostDb: preset.voiceBoostDb ?? current.voiceBoostDb,
    spatial3DEnabled: preset.spatial3DEnabled ?? current.spatial3DEnabled,
    spatial3DDepth: preset.spatial3DDepth ?? current.spatial3DDepth,
    spatial3DRoom: preset.spatial3DRoom ?? current.spatial3DRoom,
    spatial3DWet: preset.spatial3DWet ?? current.spatial3DWet,
    audio8DEnabled: preset.audio8DEnabled ?? current.audio8DEnabled,
    nightModeEnabled: preset.nightModeEnabled ?? current.nightModeEnabled,
    warmthEnabled: preset.warmthEnabled ?? current.warmthEnabled,
    warmthAmount: preset.warmthAmount ?? current.warmthAmount,
  };
}

function makeTubeWarmthCurve(amount01: number): Float32Array<ArrayBuffer> {
  const nSamples = 1024;
  const buffer = new ArrayBuffer(nSamples * 4);
  const curve = new Float32Array(buffer);
  const k = Math.max(0.1, amount01 * 14);
  for (let i = 0; i < nSamples; i++) {
    const x = (i * 2) / nSamples - 1;
    // Soft asymmetrical even+odd harmonic tube saturation
    curve[i] = ((1 + k * 0.25) * Math.tanh(x * (1 + k * 0.14))) / (1 + k * 0.18);
  }
  return curve;
}

function synthesizeSpatialRoomIR(
  ctx: AudioContext,
  room: SpatialRoomId,
): AudioBuffer {
  const cfg =
    room === "studio"
      ? { durationSec: 0.42, decay: 4.5, preDelaySec: 0.008 }
      : room === "theater"
        ? { durationSec: 0.95, decay: 3.1, preDelaySec: 0.016 }
        : room === "arena"
          ? { durationSec: 1.55, decay: 2.3, preDelaySec: 0.024 }
          : { durationSec: 2.35, decay: 1.65, preDelaySec: 0.032 };

  const sampleRate = ctx.sampleRate || 48000;
  const totalSamples = Math.max(1024, Math.floor(sampleRate * cfg.durationSec));
  const preDelaySamples = Math.floor(sampleRate * cfg.preDelaySec);
  const ir = ctx.createBuffer(2, totalSamples, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    // Distinct pseudo-random seed per channel for lush stereo decorrelation
    let seed = ch === 0 ? 1337 : 9001;
    let lp = 0;
    const dampCoeff = room === "studio" ? 0.45 : room === "theater" ? 0.34 : 0.26;
    for (let i = preDelaySamples; i < totalSamples; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const tNorm = (i - preDelaySamples) / Math.max(1, totalSamples - preDelaySamples);
      const env = Math.pow(1 - tNorm, cfg.decay);
      lp = lp + dampCoeff * (white - lp);
      // Early reflection spike accents
      const earlyBoost =
        i === preDelaySamples + Math.floor(0.011 * sampleRate) ||
        i === preDelaySamples + Math.floor(0.023 * sampleRate)
          ? 1.5
          : 1.0;
      data[i] = lp * env * 0.42 * earlyBoost;
    }
  }
  return ir;
}

export interface KinetiFieldTelemetry {
  peakDb: number;
  rmsLevel: number; // 0..1
  bassEnergy: number; // 0..1
  midEnergy: number; // 0..1
  highEnergy: number; // 0..1
  leftRms: number; // 0..1
  rightRms: number; // 0..1
  orbitAzimuthRad: number; // current 8D angle
  orbitElevation: number;
  isAudio8DActive: boolean;
  isDspActive: boolean;
  sampleRate: number;
}

/**
 * KinetiField™ Real-Time Web Audio DSP & Analyser Engine
 *
 * Audio Signal Graph:
 *   MediaElement(s) -> spread over 8 fixed channels -> inputBus
 *     -> folded to the speakers Windows has (stereo, 5.1 or 7.1) -> workBus
 *   workBus ─┬─ [eqEnabled=false] -> bypassGain ──────────────────────────────────────────────┐
 *            └─ [eqEnabled=true]  -> preamp -> NR -> 10-Band EQ -> Bass -> Treble -> Voice    │
 *                 -> NR LowPass -> Tube Warmth   (all of these run on every channel)          │
 *                 -> Night Whisper leveler
 *                 -> front L/R: 3D Widener -> 8D Panner -> Room -> Night -> Balance -> Limiter ┤
 *                 -> center, bass and surrounds: own Night -> Balance -> Limiter ─────────────┤
 *                                                                                             ▼
 *                                  outBus -> AudioContext.destination, and a stereo mix for the meters
 *
 * 8D is a headphone effect, so while it is on the movie is folded to stereo first.
 *
 * Note: the meters listen at the output merge so the Waveform UI ALWAYS receives live
 * samples whether EQ, 3D, or 8D are enabled or bypassed!
 */
type SpeakerChannels = 2 | 6 | 8;

/** Center, bass and surround channels after the EQ. Front left and right use the main chain. */
interface SurroundTail {
  input: ChannelSplitterNode;
  frontIn: ChannelSplitterNode;
  output: ChannelMergerNode;
}

export class KinetiFieldEngine {
  private ctx: AudioContext | null = null;
  private sourceNodes = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private attachedElements = new Set<HTMLMediaElement>();

  private inputBus: GainNode | null = null;
  private workBus: GainNode | null = null;
  private outBus: GainNode | null = null;
  private folds = new Map<SpeakerChannels, AudioNode>();
  private tails = new Map<SpeakerChannels, SurroundTail>();
  private tailNightCompressors: DynamicsCompressorNode[] = [];
  private tailBalancePanners: StereoPannerNode[] = [];
  private tailDryGains: GainNode[] = [];
  private speakerChannels: SpeakerChannels = 2;
  private workChannels: SpeakerChannels | null = null;
  private channelProbe: Promise<boolean> | null = null;
  /** After the warmth stage; Night Whisper goes between the two, for all channels at once. */
  private leveledBus: GainNode | null = null;
  private nightLeveler: AudioWorkletNode | null = null;
  private canLevel = false;
  private isLeveling = false;
  private deviceChangeTimer: number | null = null;
  private bypassGain: GainNode | null = null;
  private dspOutGain: GainNode | null = null;

  private preampGain: GainNode | null = null;
  private nrHighPass: BiquadFilterNode | null = null;
  private nrHumNotch60: BiquadFilterNode | null = null;
  private nrLowPass: BiquadFilterNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private bassShelf: BiquadFilterNode | null = null;
  private trebleShelf: BiquadFilterNode | null = null;
  private voiceLowTrim: BiquadFilterNode | null = null;
  private voicePeak: BiquadFilterNode | null = null;

  private warmthDryGain: GainNode | null = null;
  private warmthWetGain: GainNode | null = null;
  private warmthShaper: WaveShaperNode | null = null;
  private warmthMerge: GainNode | null = null;

  // Mid/Side 3D Spatial Width Matrix:
  //   L' = L*(0.5 + w/2) + R*(0.5 - w/2)
  //   R' = R*(0.5 + w/2) + L*(0.5 - w/2)
  private msSplitter: ChannelSplitterNode | null = null;
  private msLL: GainNode | null = null;
  private msLR: GainNode | null = null;
  private msRL: GainNode | null = null;
  private msRR: GainNode | null = null;
  private msMerger: ChannelMergerNode | null = null;

  private panner8D: PannerNode | null = null;
  private convolver3D: ConvolverNode | null = null;
  private roomDryGain: GainNode | null = null;
  private roomWetGain: GainNode | null = null;
  private roomMerge: GainNode | null = null;
  private currentRoomLoaded: SpatialRoomId | null = null;

  private nightCompressor: DynamicsCompressorNode | null = null;
  private balancePanner: StereoPannerNode | null = null;
  private safetyLimiter: DynamicsCompressorNode | null = null;

  private masterAnalyser: AnalyserNode | null = null;
  private stereoSplitter: ChannelSplitterNode | null = null;
  private leftAnalyser: AnalyserNode | null = null;
  private rightAnalyser: AnalyserNode | null = null;

  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1024));
  private timeData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(2048));
  private leftTimeData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private rightTimeData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

  private currentSettings: AudioDspSettings = { ...DEFAULT_AUDIO_DSP_SETTINGS };
  private orbitPhaseRad = 0;
  private lastOrbitTickMs = 0;
  private orbitTimer: number | null = null;
  private currentAzimuthRad = 0;
  private currentElevation = 0;

  private warmthCurveCache = new Map<number, Float32Array<ArrayBuffer>>();
  private lastWarmthCurvePct = -1;
  private roomIRCache = new Map<SpatialRoomId, AudioBuffer>();
  private isDspBranchConnected = false;
  private dspDisconnectTimer: number | null = null;
  private isConvolverConnected = false;
  private convolverDisconnectTimer: number | null = null;
  private lastPannerModel: PanningModelType = "equalpower";
  private lastSmoothingApplied = -1;
  private isPannerResetCenter = false;

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx({ latencyHint: "playback" });
    this.ctx = ctx;

    this.inputBus = ctx.createGain();
    this.inputBus.channelCount = FULL_CHANNELS;
    this.inputBus.channelCountMode = "explicit";
    this.inputBus.channelInterpretation = "discrete";
    this.workBus = ctx.createGain();
    this.outBus = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.dspOutGain = ctx.createGain();

    this.preampGain = ctx.createGain();

    this.nrHighPass = ctx.createBiquadFilter();
    this.nrHighPass.type = "highpass";
    this.nrHighPass.frequency.value = 18;
    this.nrHighPass.Q.value = 0.707;

    this.nrHumNotch60 = ctx.createBiquadFilter();
    // A peaking cut, not a "notch": a notch always cuts, also with Noise Reduction off
    this.nrHumNotch60.type = "peaking";
    this.nrHumNotch60.frequency.value = 60;
    this.nrHumNotch60.Q.value = 6;
    this.nrHumNotch60.gain.value = 0;

    this.eqFilters = EQ_FREQUENCIES.map((b) => {
      const f = ctx.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = b.freqHz;
      f.Q.value = 1.4;
      f.gain.value = 0;
      return f;
    });

    this.bassShelf = ctx.createBiquadFilter();
    this.bassShelf.type = "lowshelf";
    this.bassShelf.frequency.value = 85;
    this.bassShelf.gain.value = 0;

    this.trebleShelf = ctx.createBiquadFilter();
    this.trebleShelf.type = "highshelf";
    this.trebleShelf.frequency.value = 7600;
    this.trebleShelf.gain.value = 0;

    this.voiceLowTrim = ctx.createBiquadFilter();
    this.voiceLowTrim.type = "peaking";
    this.voiceLowTrim.frequency.value = 140;
    this.voiceLowTrim.Q.value = 0.9;
    this.voiceLowTrim.gain.value = 0;

    this.voicePeak = ctx.createBiquadFilter();
    this.voicePeak.type = "peaking";
    this.voicePeak.frequency.value = 2400;
    this.voicePeak.Q.value = 1.1;
    this.voicePeak.gain.value = 0;

    this.nrLowPass = ctx.createBiquadFilter();
    this.nrLowPass.type = "lowpass";
    this.nrLowPass.frequency.value = 20000;
    this.nrLowPass.Q.value = 0.707;

    this.warmthDryGain = ctx.createGain();
    this.warmthWetGain = ctx.createGain();
    this.warmthShaper = ctx.createWaveShaper();
    this.warmthShaper.oversample = "none";
    const initCurve = makeTubeWarmthCurve(0.2);
    this.warmthCurveCache.set(20, initCurve);
    this.warmthShaper.curve = initCurve;
    this.lastWarmthCurvePct = 20;
    this.warmthMerge = ctx.createGain();

    // Mid/Side Widener
    this.msSplitter = ctx.createChannelSplitter(2);
    this.msLL = ctx.createGain();
    this.msLR = ctx.createGain();
    this.msRL = ctx.createGain();
    this.msRR = ctx.createGain();
    this.msMerger = ctx.createChannelMerger(2);

    // 8D HRTF Panner (starts in lightweight equalpower mode; upgrades to HRTF only when 8D is active)
    this.panner8D = ctx.createPanner();
    this.panner8D.panningModel = "equalpower";
    this.lastPannerModel = "equalpower";
    this.panner8D.distanceModel = "inverse";
    this.panner8D.refDistance = 1;
    this.panner8D.maxDistance = 1000;
    this.panner8D.rolloffFactor = 0.25;
    this.panner8D.coneInnerAngle = 360;
    this.panner8D.coneOuterAngle = 360;
    this.panner8D.positionX.value = 0;
    this.panner8D.positionY.value = 0;
    this.panner8D.positionZ.value = -0.5;
    this.isPannerResetCenter = true;

    // 3D Convolver Reverb + Dry/Wet
    this.convolver3D = ctx.createConvolver();
    this.roomDryGain = ctx.createGain();
    this.roomWetGain = ctx.createGain();
    this.roomMerge = ctx.createGain();

    // Dynamics + Balance + Brickwall Safety Limiter
    this.nightCompressor = ctx.createDynamicsCompressor();
    this.balancePanner = ctx.createStereoPanner();
    this.safetyLimiter = this.createSafetyLimiter(ctx);

    // Master Analyser + L/R Split Meters
    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = 2048;
    this.masterAnalyser.smoothingTimeConstant = this.currentSettings.visualizerSmoothing;
    this.freqData = new Uint8Array(new ArrayBuffer(this.masterAnalyser.frequencyBinCount));
    this.timeData = new Uint8Array(new ArrayBuffer(this.masterAnalyser.fftSize));

    this.stereoSplitter = ctx.createChannelSplitter(2);
    this.leftAnalyser = ctx.createAnalyser();
    this.leftAnalyser.fftSize = 256;
    this.leftAnalyser.smoothingTimeConstant = 0.72;
    this.rightAnalyser = ctx.createAnalyser();
    this.rightAnalyser.fftSize = 256;
    this.rightAnalyser.smoothingTimeConstant = 0.72;
    this.leftTimeData = new Uint8Array(new ArrayBuffer(this.leftAnalyser.fftSize));
    this.rightTimeData = new Uint8Array(new ArrayBuffer(this.rightAnalyser.fftSize));

    // Wire Bypass branch (always connected for zero-glitch toggle & waveform monitoring)
    this.workBus.connect(this.bypassGain);
    this.bypassGain.connect(this.outBus);

    // Wire DSP branch internally; workBus -> preampGain is gated by eqEnabled in applySettings()
    this.isDspBranchConnected = false;
    this.preampGain.connect(this.nrHighPass);
    this.nrHighPass.connect(this.nrHumNotch60);

    let chainHead: AudioNode = this.nrHumNotch60;
    for (const bandFilter of this.eqFilters) {
      chainHead.connect(bandFilter);
      chainHead = bandFilter;
    }
    chainHead.connect(this.bassShelf);
    this.bassShelf.connect(this.trebleShelf);
    this.trebleShelf.connect(this.voiceLowTrim);
    this.voiceLowTrim.connect(this.voicePeak);
    this.voicePeak.connect(this.nrLowPass);

    // Parallel Warmth Stage
    this.nrLowPass.connect(this.warmthDryGain);
    this.warmthDryGain.connect(this.warmthMerge);
    this.nrLowPass.connect(this.warmthShaper);
    this.warmthShaper.connect(this.warmthWetGain);
    this.warmthWetGain.connect(this.warmthMerge);

    // Mid/Side 3D Matrix -> HRTF Panner
    this.leveledBus = ctx.createGain();
    this.warmthMerge.connect(this.leveledBus);
    this.leveledBus.connect(this.msSplitter);
    this.msSplitter.connect(this.msLL, 0);
    this.msSplitter.connect(this.msLR, 1);
    this.msSplitter.connect(this.msRL, 0);
    this.msSplitter.connect(this.msRR, 1);
    this.msLL.connect(this.msMerger, 0, 0);
    this.msLR.connect(this.msMerger, 0, 0);
    this.msRL.connect(this.msMerger, 0, 1);
    this.msRR.connect(this.msMerger, 0, 1);

    this.msMerger.connect(this.panner8D);

    // Room Convolver Wet/Dry (convolver3D input is gated dynamically in applySettings())
    this.panner8D.connect(this.roomDryGain);
    this.roomDryGain.connect(this.roomMerge);
    this.isConvolverConnected = false;
    this.convolver3D.connect(this.roomWetGain);
    this.roomWetGain.connect(this.roomMerge);

    this.roomMerge.connect(this.nightCompressor);
    this.nightCompressor.connect(this.balancePanner);
    this.balancePanner.connect(this.safetyLimiter);
    // safetyLimiter -> dspOutGain (stereo) or -> surround tail is wired in syncWorkChannels()
    this.dspOutGain.connect(this.outBus);

    // Output & L/R metering
    this.outBus.connect(ctx.destination);
    const meterMix = createChannelMatrix(ctx, 2, TO_STEREO);
    this.outBus.connect(meterMix.input);
    meterMix.output.connect(this.masterAnalyser);
    this.masterAnalyser.connect(this.stereoSplitter);
    this.stereoSplitter.connect(this.leftAnalyser, 0);
    this.stereoSplitter.connect(this.rightAnalyser, 1);

    this.channelProbe = loadChannelProbe(ctx);
    void loadNightLeveler(ctx).then((ok) => {
      this.canLevel = ok;
      if (ok) this.applySettings(this.currentSettings);
    });
    this.readSpeakers(ctx);
    navigator.mediaDevices?.addEventListener?.("devicechange", this.handleDeviceChange);

    // Apply current settings immediately
    this.applySettings(this.currentSettings);
    return ctx;
  }

  private createSafetyLimiter(ctx: AudioContext): DynamicsCompressorNode {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.2;
    limiter.knee.value = 3;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    return limiter;
  }

  /** Uses as many speakers as the Windows output is set up for: stereo, 5.1 or 7.1. */
  private readSpeakers(ctx: AudioContext): void {
    const max = ctx.destination.maxChannelCount;
    const wanted: SpeakerChannels = max >= 8 ? 8 : max >= 6 ? 6 : 2;
    try {
      // The browser only opens 2 channels unless asked for more
      const channels = Math.max(1, Math.min(wanted, max));
      if (ctx.destination.channelCount !== channels) ctx.destination.channelCount = channels;
      this.speakerChannels = wanted;
    } catch (err) {
      console.warn("[KinetiField] Could not open all speakers, using stereo:", err);
      this.speakerChannels = 2;
    }
  }

  /** Headphones plugged in, HDMI switched on...: look again at how many speakers there are. */
  private handleDeviceChange = (): void => {
    if (this.deviceChangeTimer !== null) window.clearTimeout(this.deviceChangeTimer);
    // The browser keeps the old answer for a few seconds
    this.deviceChangeTimer = window.setTimeout(() => {
      this.deviceChangeTimer = null;
      const ctx = this.ctx;
      if (!ctx) return;
      try {
        // A fresh context knows the new output; the playing one is only touched if it differs
        const fresh = new AudioContext();
        const max = fresh.destination.maxChannelCount;
        void fresh.close().catch(() => {});
        if (max < 1 || max === ctx.destination.maxChannelCount) return;
        ctx.destination.channelCount = ctx.destination.channelCount === 1 ? 2 : 1;
      } catch {
        // keep going with what the context reports
      }
      this.readSpeakers(ctx);
      this.applySettings(this.currentSettings);
    }, 6000);
  };

  public getSpeakerChannels(): number | null {
    return this.ctx ? this.speakerChannels : null;
  }

  private getFold(ctx: AudioContext, channels: SpeakerChannels): AudioNode {
    let fold = this.folds.get(channels);
    if (!fold) {
      if (channels === 8) {
        fold = ctx.createGain();
        this.inputBus!.connect(fold);
      } else {
        const matrix = createChannelMatrix(ctx, channels, channels === 6 ? TO_51 : TO_STEREO);
        this.inputBus!.connect(matrix.input);
        fold = matrix.output;
      }
      this.folds.set(channels, fold);
    }
    return fold;
  }

  /** The stereo-only effects (compressors, balance) in groups, so no channel is dropped. */
  private getTail(ctx: AudioContext, channels: SpeakerChannels): SurroundTail {
    const existing = this.tails.get(channels);
    if (existing) return existing;

    const input = ctx.createChannelSplitter(channels);
    const frontIn = ctx.createChannelSplitter(2);
    const output = ctx.createChannelMerger(channels);
    frontIn.connect(output, 0, 0);
    frontIn.connect(output, 1, 1);

    const groups = channels === 8 ? [[2], [3], [4, 5], [6, 7]] : [[2], [3], [4, 5]];
    for (const group of groups) {
      const join = ctx.createChannelMerger(group.length);
      group.forEach((ch, i) => input.connect(join, ch, i));
      const dry = ctx.createGain();
      const night = ctx.createDynamicsCompressor();
      night.threshold.value = 0;
      night.ratio.value = 1;
      const limiter = this.createSafetyLimiter(ctx);
      join.connect(dry);
      dry.connect(night);
      if (group.length === 2) {
        const balance = ctx.createStereoPanner();
        night.connect(balance);
        balance.connect(limiter);
        this.tailBalancePanners.push(balance);
      } else {
        night.connect(limiter);
      }
      const split = ctx.createChannelSplitter(2);
      limiter.connect(split);
      group.forEach((ch, i) => split.connect(output, i, ch));
      this.tailDryGains.push(dry);
      this.tailNightCompressors.push(night);
    }

    const tail = { input, frontIn, output };
    this.tails.set(channels, tail);
    return tail;
  }

  /** Rewires the chain for stereo, 5.1 or 7.1. 8D is made for headphones, so it gets stereo. */
  private syncWorkChannels(ctx: AudioContext): void {
    const { workBus, leveledBus, safetyLimiter, dspOutGain } = this;
    if (!workBus || !leveledBus || !safetyLimiter || !dspOutGain) return;
    const s = this.currentSettings;
    const wanted: SpeakerChannels = s.eqEnabled && s.audio8DEnabled ? 2 : this.speakerChannels;
    const previous = this.workChannels;
    if (wanted === previous) return;

    if (previous !== null) {
      this.getFold(ctx, previous).disconnect();
      safetyLimiter.disconnect();
      if (previous !== 2) {
        const old = this.getTail(ctx, previous);
        leveledBus.disconnect(old.input);
        old.output.disconnect();
      }
    }
    this.getFold(ctx, wanted).connect(workBus);
    if (wanted === 2) {
      safetyLimiter.connect(dspOutGain);
    } else {
      const tail = this.getTail(ctx, wanted);
      leveledBus.connect(tail.input);
      safetyLimiter.connect(tail.frontIn);
      tail.output.connect(dspOutGain);
    }
    this.workChannels = wanted;
  }

  /** Puts Night Whisper into the chain, or takes it out. False: the browser's compressor has to do it. */
  private syncNightLeveler(ctx: AudioContext): boolean {
    const { warmthMerge, leveledBus } = this;
    if (!this.canLevel || !warmthMerge || !leveledBus) return false;
    const s = this.currentSettings;
    const isOn = s.eqEnabled && s.nightModeEnabled;
    const strength = Math.max(0, Math.min(1, s.nightModeStrength / 100));
    if (isOn && !this.nightLeveler) this.nightLeveler = createNightLeveler(ctx, strength);
    this.nightLeveler?.port.postMessage(strength);
    if (isOn === this.isLeveling || !this.nightLeveler) return true;
    warmthMerge.disconnect(isOn ? leveledBus : this.nightLeveler);
    if (isOn) {
      warmthMerge.connect(this.nightLeveler);
      this.nightLeveler.connect(leveledBus);
    } else {
      this.nightLeveler.disconnect();
      warmthMerge.connect(leveledBus);
    }
    this.isLeveling = isOn;
    return true;
  }

  /** Spreads one movie's channels over the fixed order, whatever layout it comes with. */
  private connectSource(ctx: AudioContext, src: AudioNode, bus: GainNode): void {
    const spread: ChannelMatrix = createChannelMatrix(ctx, FULL_CHANNELS, routesForSource(0));
    src.connect(spread.input);
    spread.output.connect(bus);
    void this.channelProbe?.then((ok) => {
      if (!ok) return;
      try {
        probeChannels(ctx, src, bus, (n) => spread.setRoutes(routesForSource(n)));
      } catch (err) {
        console.warn("[KinetiField] Could not read the channel count:", err);
      }
    });
  }

  public attachMediaElement(el: HTMLMediaElement | null | undefined): void {
    if (!el) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.inputBus) return;
    if (this.attachedElements.has(el)) return;

    try {
      let src = this.sourceNodes.get(el);
      if (!src) {
        src = ctx.createMediaElementSource(el);
        this.sourceNodes.set(el, src);
      }
      this.connectSource(ctx, src, this.inputBus);
      this.attachedElements.add(el);
    } catch (err) {
      // Element may already be attached or restricted; never crash playback
      console.warn("[KinetiField] Could not attach media element to AudioContext:", err);
    }
  }

  public resumeIfNeeded(): void {
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  public applySettings(settings: AudioDspSettings): void {
    this.currentSettings = settings;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.syncWorkChannels(ctx);

    // Cross-switch smoothly between true bypass and DSP chain, disconnecting DSP input when idle
    const dspOn = Boolean(settings.eqEnabled);
    if (dspOn) {
      if (this.dspDisconnectTimer !== null) {
        window.clearTimeout(this.dspDisconnectTimer);
        this.dspDisconnectTimer = null;
      }
      if (!this.isDspBranchConnected && this.workBus && this.preampGain) {
        try {
          this.workBus.connect(this.preampGain);
          this.isDspBranchConnected = true;
        } catch {
          // ignore if already connected
        }
      }
      this.bypassGain?.gain.setTargetAtTime(0, now, 0.02);
      this.dspOutGain?.gain.setTargetAtTime(1, now, 0.02);
    } else {
      this.bypassGain?.gain.setTargetAtTime(1, now, 0.02);
      this.dspOutGain?.gain.setTargetAtTime(0, now, 0.02);
      if (this.isDspBranchConnected && this.dspDisconnectTimer === null) {
        this.dspDisconnectTimer = window.setTimeout(() => {
          this.dspDisconnectTimer = null;
          if (!this.currentSettings.eqEnabled && this.isDspBranchConnected && this.workBus && this.preampGain) {
            try {
              this.workBus.disconnect(this.preampGain);
            } catch {
              // ignore if already disconnected
            }
            this.isDspBranchConnected = false;
          }
        }, 150);
      }
    }

    // Analyser smoothing (only write when changed)
    const nextSmoothing = Math.max(0.1, Math.min(0.95, settings.visualizerSmoothing));
    if (this.masterAnalyser && Math.abs(this.lastSmoothingApplied - nextSmoothing) > 0.001) {
      this.masterAnalyser.smoothingTimeConstant = nextSmoothing;
      this.lastSmoothingApplied = nextSmoothing;
    }

    // Preamp & Balance
    const preampLin = Math.pow(10, (settings.preampDb || 0) / 20);
    this.preampGain?.gain.setTargetAtTime(preampLin, now, 0.02);
    const balance = Math.max(-1, Math.min(1, settings.stereoBalance || 0));
    for (const panner of [this.balancePanner, ...this.tailBalancePanners]) {
      panner?.pan.setTargetAtTime(balance, now, 0.02);
    }

    // 10-Band EQ
    this.eqFilters.forEach((f, idx) => {
      const db = settings.eqBandsDb[idx] ?? 0;
      f.gain.setTargetAtTime(Math.max(-12, Math.min(12, db)), now, 0.02);
    });

    // Bass, Treble, Voice Boost
    this.bassShelf?.gain.setTargetAtTime(
      settings.bassBoostEnabled ? settings.bassBoostDb : 0,
      now,
      0.02,
    );
    this.trebleShelf?.gain.setTargetAtTime(
      settings.trebleBoostEnabled ? settings.trebleBoostDb : 0,
      now,
      0.02,
    );
    this.voiceLowTrim?.gain.setTargetAtTime(
      settings.voiceBoostEnabled ? -Math.min(4.5, settings.voiceBoostDb * 0.45) : 0,
      now,
      0.02,
    );
    this.voicePeak?.gain.setTargetAtTime(
      settings.voiceBoostEnabled ? settings.voiceBoostDb : 0,
      now,
      0.02,
    );

    // Noise Reduction (Rumble HPF + 60Hz Hum Notch + Adaptive De-Hiss LPF)
    const nrAmt = settings.noiseReductionEnabled
      ? Math.max(0, Math.min(1, settings.noiseReductionAmount / 100))
      : 0;
    this.nrHighPass?.frequency.setTargetAtTime(18 + nrAmt * 82, now, 0.025);
    this.nrHumNotch60?.gain.setTargetAtTime(nrAmt > 0.05 ? -24 * nrAmt : 0, now, 0.025);
    this.nrLowPass?.frequency.setTargetAtTime(
      nrAmt > 0.05 ? 20000 - nrAmt * 11500 : 20000,
      now,
      0.025,
    );

    // Tube Warmth Harmonic Exciter (cache curves & NEVER reassign live curve unless warmth actually changed)
    if (this.warmthShaper && this.warmthDryGain && this.warmthWetGain) {
      const wPct = settings.warmthEnabled
        ? Math.max(0, Math.min(100, Math.round(settings.warmthAmount / 5) * 5))
        : 0;
      if (wPct > 0) {
        const wAmt = wPct / 100;
        if (this.lastWarmthCurvePct !== wPct) {
          let cachedCurve = this.warmthCurveCache.get(wPct);
          if (!cachedCurve) {
            cachedCurve = makeTubeWarmthCurve(wAmt);
            this.warmthCurveCache.set(wPct, cachedCurve);
          }
          this.warmthShaper.curve = cachedCurve;
          this.lastWarmthCurvePct = wPct;
        }
        this.warmthDryGain.gain.setTargetAtTime(1 - wAmt * 0.35, now, 0.025);
        this.warmthWetGain.gain.setTargetAtTime(wAmt * 0.48, now, 0.025);
      } else {
        this.warmthDryGain.gain.setTargetAtTime(1, now, 0.025);
        this.warmthWetGain.gain.setTargetAtTime(0, now, 0.025);
      }
    }

    // 3D Mid/Side Stereo Widener (width 1.0 = neutral stereo, up to 1.85 = spacious)
    const widthFactor = settings.spatial3DEnabled
      ? 1 + (Math.max(0, Math.min(100, settings.spatial3DDepth)) / 100) * 0.85
      : 1;
    const sameSide = 0.5 + widthFactor * 0.5;
    const crossSide = 0.5 - widthFactor * 0.5;
    this.msLL?.gain.setTargetAtTime(sameSide, now, 0.025);
    this.msLR?.gain.setTargetAtTime(crossSide, now, 0.025);
    this.msRL?.gain.setTargetAtTime(crossSide, now, 0.025);
    this.msRR?.gain.setTargetAtTime(sameSide, now, 0.025);

    // Only run heavy HRTF binaural panning when 8D is actually active
    const desiredPannerModel: PanningModelType =
      dspOn && settings.audio8DEnabled ? "HRTF" : "equalpower";
    if (this.panner8D && this.lastPannerModel !== desiredPannerModel) {
      this.panner8D.panningModel = desiredPannerModel;
      this.lastPannerModel = desiredPannerModel;
    }

    // Convolver Room Impulse (cached per room; disconnected when wet mix is zero or DSP is bypassed)
    const wetBase = settings.spatial3DEnabled ? settings.spatial3DWet / 100 : 0;
    const wet8DBoost = settings.audio8DEnabled ? Math.max(wetBase, 0.24) : wetBase;
    const finalWet = dspOn ? Math.max(0, Math.min(0.65, wet8DBoost)) : 0;
    if (finalWet > 0.001 && this.convolver3D && this.panner8D) {
      if (this.convolverDisconnectTimer !== null) {
        window.clearTimeout(this.convolverDisconnectTimer);
        this.convolverDisconnectTimer = null;
      }
      if (this.currentRoomLoaded !== settings.spatial3DRoom) {
        let ir = this.roomIRCache.get(settings.spatial3DRoom);
        if (!ir) {
          ir = synthesizeSpatialRoomIR(ctx, settings.spatial3DRoom);
          this.roomIRCache.set(settings.spatial3DRoom, ir);
        }
        this.convolver3D.buffer = ir;
        this.currentRoomLoaded = settings.spatial3DRoom;
      }
      if (!this.isConvolverConnected) {
        try {
          this.panner8D.connect(this.convolver3D);
          this.isConvolverConnected = true;
        } catch {
          // ignore if already connected
        }
      }
    } else if (this.isConvolverConnected && this.convolverDisconnectTimer === null) {
      this.convolverDisconnectTimer = window.setTimeout(() => {
        this.convolverDisconnectTimer = null;
        const cur = this.currentSettings;
        const stillWet =
          cur.eqEnabled &&
          ((cur.spatial3DEnabled && cur.spatial3DWet > 0.1) || cur.audio8DEnabled);
        if (!stillWet && this.isConvolverConnected && this.panner8D && this.convolver3D) {
          try {
            this.panner8D.disconnect(this.convolver3D);
          } catch {
            // ignore if already disconnected
          }
          this.isConvolverConnected = false;
        }
      }, 180);
    }
    for (const dry of [this.roomDryGain, ...this.tailDryGains]) {
      dry?.gain.setTargetAtTime(1 - finalWet * 0.25, now, 0.03);
    }
    this.roomWetGain?.gain.setTargetAtTime(finalWet, now, 0.03);

    // Night Whisper, with the browser's compressors as a stand-in
    const isLeveled = this.syncNightLeveler(ctx);
    for (const night of [this.nightCompressor, ...this.tailNightCompressors]) {
      if (!night) continue;
      if (settings.nightModeEnabled && !isLeveled) {
        night.threshold.setTargetAtTime(-26, now, 0.02);
        night.knee.setTargetAtTime(18, now, 0.02);
        night.ratio.setTargetAtTime(5.5, now, 0.02);
        night.attack.setTargetAtTime(0.008, now, 0.02);
        night.release.setTargetAtTime(0.22, now, 0.02);
      } else {
        night.threshold.setTargetAtTime(0, now, 0.02);
        night.ratio.setTargetAtTime(1, now, 0.02);
      }
    }

    // 8D HRTF Orbital Loop
    this.sync8DOrbitLoop();
  }

  private sync8DOrbitLoop(): void {
    const shouldOrbit =
      Boolean(this.ctx) &&
      Boolean(this.currentSettings.eqEnabled) &&
      Boolean(this.currentSettings.audio8DEnabled);

    if (!shouldOrbit) {
      if (this.orbitTimer !== null) {
        window.clearInterval(this.orbitTimer);
        this.orbitTimer = null;
      }
      // Reset Panner cleanly to center-front once (avoid spamming AudioParams on unrelated slider ticks)
      if (this.ctx && this.panner8D && !this.isPannerResetCenter) {
        const now = this.ctx.currentTime;
        this.panner8D.positionX.setTargetAtTime(0, now, 0.04);
        this.panner8D.positionY.setTargetAtTime(0, now, 0.04);
        this.panner8D.positionZ.setTargetAtTime(-0.5, now, 0.04);
        this.isPannerResetCenter = true;
      }
      return;
    }
    this.isPannerResetCenter = false;

    if (this.orbitTimer !== null) return;
    this.lastOrbitTickMs = performance.now();
    this.orbitTimer = window.setInterval(() => {
      if (!this.ctx || !this.panner8D) return;
      const nowMs = performance.now();
      const dtSec = Math.min(0.2, Math.max(0.005, (nowMs - this.lastOrbitTickMs) / 1000));
      this.lastOrbitTickMs = nowMs;

      const s = this.currentSettings;
      const dirSign = s.audio8DDirection === "ccw" ? -1 : 1;
      this.orbitPhaseRad =
        (this.orbitPhaseRad + dirSign * dtSec * s.audio8DSpeedHz * Math.PI * 2) %
        (Math.PI * 2);

      const radius = Math.max(0.8, Math.min(6.0, s.audio8DRadius));
      let x = 0;
      let z = 0;
      let y = s.audio8DElevation;

      if (s.audio8DDirection === "figure8") {
        // Lissajous figure-8 crossing in front/behind the listener
        x = Math.sin(this.orbitPhaseRad) * radius;
        z = Math.sin(this.orbitPhaseRad * 2) * (radius * 0.72);
        y = s.audio8DElevation + Math.cos(this.orbitPhaseRad) * 0.45;
      } else {
        x = Math.cos(this.orbitPhaseRad) * radius;
        z = Math.sin(this.orbitPhaseRad) * radius;
        y = s.audio8DElevation + Math.sin(this.orbitPhaseRad * 2) * 0.35;
      }

      this.currentAzimuthRad = Math.atan2(z, x);
      this.currentElevation = y;

      const audioNow = this.ctx.currentTime;
      this.panner8D.positionX.setTargetAtTime(x, audioNow, 0.03);
      this.panner8D.positionY.setTargetAtTime(y, audioNow, 0.03);
      this.panner8D.positionZ.setTargetAtTime(z, audioNow, 0.03);
    }, 30);
  }

  public sampleVisualizerFrame(): {
    freq: Uint8Array;
    time: Uint8Array;
    telemetry: KinetiFieldTelemetry;
  } {
    if (!this.masterAnalyser) {
      return {
        freq: this.freqData,
        time: this.timeData,
        telemetry: {
          peakDb: -60,
          rmsLevel: 0,
          bassEnergy: 0,
          midEnergy: 0,
          highEnergy: 0,
          leftRms: 0,
          rightRms: 0,
          orbitAzimuthRad: this.currentAzimuthRad,
          orbitElevation: this.currentElevation,
          isAudio8DActive: this.currentSettings.eqEnabled && this.currentSettings.audio8DEnabled,
          isDspActive: this.currentSettings.eqEnabled,
          sampleRate: 48000,
        },
      };
    }

    this.masterAnalyser.getByteFrequencyData(this.freqData);
    this.masterAnalyser.getByteTimeDomainData(this.timeData);

    let leftRms = 0;
    let rightRms = 0;
    if (this.leftAnalyser && this.rightAnalyser) {
      this.leftAnalyser.getByteTimeDomainData(this.leftTimeData);
      this.rightAnalyser.getByteTimeDomainData(this.rightTimeData);
      let sumL = 0;
      let sumR = 0;
      for (let i = 0; i < this.leftTimeData.length; i++) {
        const dl = (this.leftTimeData[i] - 128) / 128;
        const dr = (this.rightTimeData[i] - 128) / 128;
        sumL += dl * dl;
        sumR += dr * dr;
      }
      leftRms = Math.min(1, Math.sqrt(sumL / this.leftTimeData.length) * 2.2);
      rightRms = Math.min(1, Math.sqrt(sumR / this.rightTimeData.length) * 2.2);
    }

    let sumSq = 0;
    let peakSample = 0;
    for (let i = 0; i < this.timeData.length; i += 2) {
      const norm = Math.abs((this.timeData[i] - 128) / 128);
      if (norm > peakSample) peakSample = norm;
      sumSq += norm * norm;
    }
    const rmsLevel = Math.min(1, Math.sqrt(sumSq / (this.timeData.length / 2)) * 1.9);
    const peakDb = peakSample > 0.001 ? Math.max(-60, 20 * Math.log10(peakSample)) : -60;

    // Frequency band energy breakdown
    let bassSum = 0;
    for (let i = 1; i < 12; i++) bassSum += this.freqData[i];
    let midSum = 0;
    for (let i = 12; i < 90; i++) midSum += this.freqData[i];
    let highSum = 0;
    for (let i = 90; i < 320; i++) highSum += this.freqData[i];

    return {
      freq: this.freqData,
      time: this.timeData,
      telemetry: {
        peakDb,
        rmsLevel,
        bassEnergy: Math.min(1, bassSum / (11 * 255)),
        midEnergy: Math.min(1, midSum / (78 * 255)),
        highEnergy: Math.min(1, highSum / (230 * 255)),
        leftRms,
        rightRms,
        orbitAzimuthRad: this.currentAzimuthRad,
        orbitElevation: this.currentElevation,
        isAudio8DActive: this.currentSettings.eqEnabled && this.currentSettings.audio8DEnabled,
        isDspActive: this.currentSettings.eqEnabled,
        sampleRate: this.ctx?.sampleRate || 48000,
      },
    };
  }
}

export const kinetiFieldEngine = new KinetiFieldEngine();
