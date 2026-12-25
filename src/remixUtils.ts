import { get, set, del } from "idb-keyval";
import { Album, VideoFile } from "./types";
import { isPhoto, safeLocalStorage } from "./utils";

export type RemixPacingMode =
  | "match_music_beat"
  | "slow"
  | "medium"
  | "fast"
  | "ultra_fast"
  | "dynamic_swell";

export type RemixTransitionType =
  | "none"
  | "crossfade"
  | "flash_white"
  | "dip_black"
  | "slide_left"
  | "slide_right"
  | "zoom_punch"
  | "wipe_up"
  | "blur_dissolve";

export const RANDOM_TRANSITION_POOL: RemixTransitionType[] = [
  "crossfade",
  "flash_white",
  "dip_black",
  "slide_left",
  "slide_right",
  "zoom_punch",
  "wipe_up",
  "blur_dissolve",
];

export type RemixMoveType =
  | "intro_3s"
  | "mid_2s"
  | "random_spot_1s"
  | "random_spot_2s"
  | "slow_anchor"
  | "action_burst"
  | "photo_single"
  | "photo_burst"
  | "custom";

export interface RemixSettings {
  defaultDurationSec: number;
  pacingMode: RemixPacingMode;
  addTransitions: boolean;
  includePhotos: boolean;
  kenBurnsPhotos: boolean;
  beatSnapGranularity: "beat" | "half_bar" | "bar";
  autoDurationFromMusic: boolean;
  crossfadeSec: number;
  defaultMusicVolume: number;
  defaultClipVolume: number;
  fallbackBpm: number;
}

export interface RemixMusicTrack {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  durationSec: number;
  bpm: number;
  beatTimesSec: number[];
  firstDownbeatSec: number;
  /** Optional explicit user cap (sec); null = auto DJ calculate */
  customKeepSec?: number | null;
  volume: number;
  blobId: string;
  order: number;
}

export interface DjScheduledTrack {
  track: RemixMusicTrack;
  index: number;
  /** Start time in global remix timeline (sec) */
  timelineStartSec: number;
  /** End time in global remix timeline (sec) */
  timelineEndSec: number;
  /** Always 0: DJ keeps song intro and truncates ending */
  sourceStartSec: number;
  /** Duration of source track played (beginning -> truncated end) */
  keepDurationSec: number;
  crossfadeInSec: number;
  crossfadeOutSec: number;
  /** Beat-aligned playback speed nudge (0.94..1.06) to match adjacent track BPM */
  playbackRateBeatMatch: number;
}

export interface RemixClip {
  id: string;
  sourceVideoId: string;
  sourceName: string;
  sourceTimestampMs: number;
  sourceDurationSec: number;
  isPhoto: boolean;
  startOffsetSec: number;
  durationSec: number;
  moveType: RemixMoveType;
  transition: RemixTransitionType;
  volume: number;
  muted: boolean;
  kenBurnsDirection: "in" | "out" | "pan_left" | "pan_right";
  absolutePath?: string;
  relativePath?: string;
  locationName?: string | null;
}

export interface RemixProject {
  id: string;
  albumId: string;
  albumName: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  rating: number;
  notes: string;
  targetDurationSec: number;
  actualDurationSec: number;
  sourceTotalDurationSec: number;
  sourceItemCount: number;
  pacingMode: RemixPacingMode;
  addTransitions: boolean;
  kenBurnsPhotos: boolean;
  crossfadeSec: number;
  musicVolume: number;
  musicTracks: RemixMusicTrack[];
  clips: RemixClip[];
}

export const REMIX_SETTINGS_KEY = "stitch_dvr_remix_settings_v1";
export const REMIX_PROJECTS_IDB_KEY = "stitch_dvr_remixes_v1";
export const REMIX_COUNTER_KEY = "stitch_dvr_remix_seq_counter_v1";
const REMIX_AUDIO_BLOB_PREFIX = "stitch_dvr_remix_audio_v1:";

export const DEFAULT_REMIX_SETTINGS: RemixSettings = {
  defaultDurationSec: 300, // 5m 00s
  pacingMode: "match_music_beat",
  addTransitions: true,
  includePhotos: true,
  kenBurnsPhotos: true,
  beatSnapGranularity: "half_bar",
  autoDurationFromMusic: true,
  crossfadeSec: 2.5,
  defaultMusicVolume: 0.85,
  defaultClipVolume: 0.35,
  fallbackBpm: 120,
};

export const PACING_MODE_META: Record<
  RemixPacingMode,
  {
    label: string;
    shortDesc: string;
    videoRangeSec: [number, number];
    photoRangeSec: [number, number];
    burstProbability: number;
  }
> = {
  match_music_beat: {
    label: "Match Music Beat",
    shortDesc:
      "Cuts & photo bursts snap directly to detected musical beats and bars for an edited music-video feel.",
    videoRangeSec: [1.5, 4.0],
    photoRangeSec: [0.9, 2.0],
    burstProbability: 0.35,
  },
  slow: {
    label: "Slow Transitions",
    shortDesc:
      "Relaxed, cinematic pacing that holds longer 4s to 8.5s video moments and 2.5s to 4s photo frames.",
    videoRangeSec: [4.0, 8.5],
    photoRangeSec: [2.5, 4.0],
    burstProbability: 0.08,
  },
  medium: {
    label: "Medium Transitions",
    shortDesc:
      "Balanced storytelling flow with 2s to 4.5s clips, intro anchors, mid cuts, and 1.5s to 2.5s photos.",
    videoRangeSec: [2.0, 4.5],
    photoRangeSec: [1.4, 2.5],
    burstProbability: 0.22,
  },
  fast: {
    label: "Fast Transitions",
    shortDesc:
      "High-energy montage pulling snappy 1s to 2.3s highlights and quick adjacent photo sequences.",
    videoRangeSec: [1.0, 2.3],
    photoRangeSec: [0.8, 1.5],
    burstProbability: 0.45,
  },
  ultra_fast: {
    label: "Ultra Fast Transitions",
    shortDesc:
      "Adrenaline speed-ramp: switches dynamically between 0.45s to 1.1s rapid bursts and brief 2.4s breather shots.",
    videoRangeSec: [0.45, 2.4],
    photoRangeSec: [0.45, 1.3],
    burstProbability: 0.65,
  },
  dynamic_swell: {
    label: "Dynamic Swell (Story Arc)",
    shortDesc:
      "Starts calm (3.5s to 5s), accelerates through an energetic mid-climax (0.8s to 1.8s), and settles warm at the finale.",
    videoRangeSec: [1.0, 5.0],
    photoRangeSec: [0.8, 3.0],
    burstProbability: 0.32,
  },
};

export function getRemixSettings(): RemixSettings {
  try {
    const raw = safeLocalStorage.getItem(REMIX_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_REMIX_SETTINGS };
    const p = JSON.parse(raw);
    return {
      defaultDurationSec: clampNumber(
        p?.defaultDurationSec,
        15,
        7200,
        DEFAULT_REMIX_SETTINGS.defaultDurationSec,
      ),
      pacingMode:
        p?.pacingMode && p.pacingMode in PACING_MODE_META
          ? p.pacingMode
          : DEFAULT_REMIX_SETTINGS.pacingMode,
      addTransitions:
        typeof p?.addTransitions === "boolean"
          ? p.addTransitions
          : DEFAULT_REMIX_SETTINGS.addTransitions,
      includePhotos:
        typeof p?.includePhotos === "boolean"
          ? p.includePhotos
          : DEFAULT_REMIX_SETTINGS.includePhotos,
      kenBurnsPhotos:
        typeof p?.kenBurnsPhotos === "boolean"
          ? p.kenBurnsPhotos
          : DEFAULT_REMIX_SETTINGS.kenBurnsPhotos,
      beatSnapGranularity:
        p?.beatSnapGranularity === "beat" ||
        p?.beatSnapGranularity === "half_bar" ||
        p?.beatSnapGranularity === "bar"
          ? p.beatSnapGranularity
          : DEFAULT_REMIX_SETTINGS.beatSnapGranularity,
      autoDurationFromMusic:
        typeof p?.autoDurationFromMusic === "boolean"
          ? p.autoDurationFromMusic
          : DEFAULT_REMIX_SETTINGS.autoDurationFromMusic,
      crossfadeSec: clampNumber(
        p?.crossfadeSec,
        0,
        10,
        DEFAULT_REMIX_SETTINGS.crossfadeSec,
      ),
      defaultMusicVolume: clampNumber(
        p?.defaultMusicVolume,
        0,
        1.5,
        DEFAULT_REMIX_SETTINGS.defaultMusicVolume,
      ),
      defaultClipVolume: clampNumber(
        p?.defaultClipVolume,
        0,
        1.5,
        DEFAULT_REMIX_SETTINGS.defaultClipVolume,
      ),
      fallbackBpm: clampNumber(
        p?.fallbackBpm,
        60,
        180,
        DEFAULT_REMIX_SETTINGS.fallbackBpm,
      ),
    };
  } catch {
    return { ...DEFAULT_REMIX_SETTINGS };
  }
}

export function saveRemixSettings(next: RemixSettings): void {
  try {
    safeLocalStorage.setItem(REMIX_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota
  }
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function formatRemixCreatedOn(ts: number): string {
  try {
    const d = new Date(ts);
    const datePart = d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const timePart = d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    return `Created On: ${datePart} @ ${timePart}`;
  } catch {
    return "Created On: Just now";
  }
}

export function formatMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function parseMmSsInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const s = parseFloat(trimmed);
    return Number.isFinite(s) && s > 0 ? s : null;
  }
  const parts = trimmed.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function getNextRemixSequenceNumber(existingRemixes: RemixProject[]): number {
  const stored = parseInt(safeLocalStorage.getItem(REMIX_COUNTER_KEY) || "0", 10) || 0;
  let maxFromNames = 0;
  for (const r of existingRemixes) {
    const m = /^Remix\s*#(\d+)/i.exec(r.name.trim());
    if (m) {
      maxFromNames = Math.max(maxFromNames, parseInt(m[1], 10) || 0);
    }
  }
  const next = Math.max(stored, maxFromNames, existingRemixes.length) + 1;
  safeLocalStorage.setItem(REMIX_COUNTER_KEY, String(next));
  return next;
}

// ============================================================================
// Persistence (IndexedDB Remixes + Audio Blobs)
// ============================================================================

export async function loadAllRemixes(): Promise<RemixProject[]> {
  try {
    const data = await get<RemixProject[]>(REMIX_PROJECTS_IDB_KEY);
    if (!Array.isArray(data)) return [];
    return data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export async function saveAllRemixes(remixes: RemixProject[]): Promise<void> {
  try {
    await set(REMIX_PROJECTS_IDB_KEY, remixes);
  } catch (err) {
    console.warn("Failed saving remixes to IndexedDB:", err);
  }
}

export async function storeRemixAudioBlob(blobId: string, blob: Blob): Promise<void> {
  await set(`${REMIX_AUDIO_BLOB_PREFIX}${blobId}`, blob);
}

export async function loadRemixAudioBlob(blobId: string): Promise<Blob | null> {
  try {
    const b = await get<Blob>(`${REMIX_AUDIO_BLOB_PREFIX}${blobId}`);
    return b instanceof Blob ? b : null;
  } catch {
    return null;
  }
}

export async function deleteRemixAudioBlob(blobId: string): Promise<void> {
  try {
    await del(`${REMIX_AUDIO_BLOB_PREFIX}${blobId}`);
  } catch {
    // ignore
  }
}

// ============================================================================
// Web Audio BPM & Beat Onset Detector
// ============================================================================

let sharedAudioCtx: AudioContext | null = null;
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export async function analyzeAudioTrackBlob(
  blob: Blob,
  name: string,
): Promise<{
  durationSec: number;
  bpm: number;
  beatTimesSec: number[];
  firstDownbeatSec: number;
}> {
  const ctx = getSharedAudioContext();
  if (!ctx) {
    return {
      durationSec: 180,
      bpm: 120,
      beatTimesSec: buildRegularBeatGrid(180, 120, 0),
      firstDownbeatSec: 0,
    };
  }

  try {
    const buf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(buf.slice(0));
    const durationSec = Math.max(1, audioBuf.duration || 1);
    const { bpm, firstDownbeatSec, onsetTimes } = extractBpmAndBeatsFromBuffer(audioBuf);
    const grid = buildRegularBeatGrid(durationSec, bpm, firstDownbeatSec, onsetTimes);
    return {
      durationSec,
      bpm,
      beatTimesSec: grid,
      firstDownbeatSec,
    };
  } catch (err) {
    console.warn(`Audio beat analysis fallback for ${name}:`, err);
    // Try HTMLAudioElement metadata fallback for duration
    const dur = await probeHtmlAudioDuration(blob).catch(() => 180);
    return {
      durationSec: dur,
      bpm: 120,
      beatTimesSec: buildRegularBeatGrid(dur, 120, 0),
      firstDownbeatSec: 0,
    };
  }
}

function probeHtmlAudioDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    const done = (dur: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(dur) && dur > 1 ? dur : 180);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(180);
    audio.src = url;
    window.setTimeout(() => done(180), 2500);
  });
}

function extractBpmAndBeatsFromBuffer(audioBuf: AudioBuffer): {
  bpm: number;
  firstDownbeatSec: number;
  onsetTimes: number[];
} {
  const sampleRate = audioBuf.sampleRate || 44100;
  const ch0 = audioBuf.getChannelData(0);
  const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : null;

  // Analyze up to first 120 seconds for ultra-fast response
  const analyzeSamples = Math.min(ch0.length, Math.floor(sampleRate * 120));
  const hopSamples = Math.max(256, Math.floor(sampleRate * 0.02)); // ~20ms hop (50 Hz)
  const frameCount = Math.floor(analyzeSamples / hopSamples);
  if (frameCount < 32) {
    return { bpm: 120, firstDownbeatSec: 0, onsetTimes: [] };
  }

  // Sub-band weighted RMS energy (low-mid emphasis approximates kick/bass drum)
  const energies = new Float32Array(frameCount);
  let lpPrev = 0;
  const lpAlpha = 0.14;
  for (let f = 0; f < frameCount; f++) {
    const start = f * hopSamples;
    let sumSq = 0;
    for (let i = 0; i < hopSamples; i += 2) {
      const idx = start + i;
      const s = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
      lpPrev = lpPrev + lpAlpha * (s - lpPrev);
      const weighted = lpPrev * 0.65 + s * 0.35;
      sumSq += weighted * weighted;
    }
    energies[f] = Math.sqrt(sumSq / (hopSamples / 2));
  }

  // Onset flux (positive energy derivative)
  const flux = new Float32Array(frameCount);
  for (let f = 1; f < frameCount; f++) {
    flux[f] = Math.max(0, energies[f] - energies[f - 1]);
  }

  // Adaptive threshold peak picking
  const winHalf = 8;
  const onsetFrames: number[] = [];
  for (let f = 2; f < frameCount - 2; f++) {
    const cur = flux[f];
    if (cur <= 0.005) continue;
    if (cur < flux[f - 1] || cur < flux[f + 1]) continue;

    let localSum = 0;
    let localN = 0;
    const lo = Math.max(0, f - winHalf);
    const hi = Math.min(frameCount - 1, f + winHalf);
    for (let j = lo; j <= hi; j++) {
      localSum += flux[j];
      localN++;
    }
    const localMean = localSum / Math.max(1, localN);
    if (cur > localMean * 1.65) {
      if (onsetFrames.length === 0 || (f - onsetFrames[onsetFrames.length - 1]) * 0.02 >= 0.22) {
        onsetFrames.push(f);
      }
    }
  }

  const hopSec = hopSamples / sampleRate;
  const onsetTimes = onsetFrames.map((f) => f * hopSec);

  // Histogram over 65..175 BPM using inter-onset intervals & harmonics
  const bpmScores = new Float32Array(190);
  for (let i = 0; i < onsetTimes.length; i++) {
    for (let k = 1; k <= 4 && i + k < onsetTimes.length; k++) {
      const dt = onsetTimes[i + k] - onsetTimes[i];
      if (dt < 0.28 || dt > 2.2) continue;
      let rawBpm = 60 / dt;
      while (rawBpm < 80) rawBpm *= 2;
      while (rawBpm > 165) rawBpm /= 2;
      const rounded = Math.round(rawBpm);
      if (rounded >= 70 && rounded < 180) {
        bpmScores[rounded] += 1 / k;
        bpmScores[rounded - 1] += 0.45 / k;
        bpmScores[rounded + 1] += 0.45 / k;
      }
    }
  }

  let bestBpm = 120;
  let bestScore = -1;
  for (let b = 75; b <= 170; b++) {
    if (bpmScores[b] > bestScore) {
      bestScore = bpmScores[b];
      bestBpm = b;
    }
  }

  // Phase-align first downbeat against detected onsets
  const beatPeriod = 60 / bestBpm;
  let bestPhase = 0;
  let bestPhaseScore = -1;
  for (let p = 0; p < 24; p++) {
    const phase = (p / 24) * beatPeriod;
    let score = 0;
    for (let i = 0; i < Math.min(onsetTimes.length, 80); i++) {
      const t = onsetTimes[i];
      const mod = (((t - phase) % beatPeriod) + beatPeriod) % beatPeriod;
      const dist = Math.min(mod, beatPeriod - mod);
      if (dist < 0.05) score += 1 - dist / 0.05;
    }
    if (score > bestPhaseScore) {
      bestPhaseScore = score;
      bestPhase = phase;
    }
  }

  return {
    bpm: bestBpm,
    firstDownbeatSec: Number(bestPhase.toFixed(3)),
    onsetTimes,
  };
}

export function buildRegularBeatGrid(
  durationSec: number,
  bpm: number,
  phaseSec: number,
  realOnsets?: number[],
): number[] {
  const safeBpm = Math.max(60, Math.min(180, bpm || 120));
  const period = 60 / safeBpm;
  const beats: number[] = [];
  let t = phaseSec % period;
  if (t < 0) t += period;
  let onsetPtr = 0;
  while (t < durationSec) {
    let chosen = t;
    if (realOnsets && realOnsets.length > 0) {
      while (onsetPtr < realOnsets.length && realOnsets[onsetPtr] < t - 0.06) {
        onsetPtr++;
      }
      if (
        onsetPtr < realOnsets.length &&
        Math.abs(realOnsets[onsetPtr] - t) <= 0.055
      ) {
        chosen = realOnsets[onsetPtr];
      }
    }
    beats.push(Number(chosen.toFixed(3)));
    t += period;
  }
  return beats;
}

// ============================================================================
// DJ Track Scheduler (Keep Intro, Truncate Ends, Beat-Matched Crossfades)
// ============================================================================

export function computeDjMusicSchedule(
  tracks: RemixMusicTrack[],
  targetDurationSec: number,
  baseCrossfadeSec: number = 2.5,
): { schedule: DjScheduledTrack[]; totalDurationSec: number } {
  if (!tracks || tracks.length === 0) {
    return { schedule: [], totalDurationSec: 0 };
  }

  const ordered = [...tracks].sort((a, b) => a.order - b.order);
  const crossfade = ordered.length > 1 ? Math.max(0, Math.min(8, baseCrossfadeSec)) : 0;

  // Natural sum accounting for DJ overlaps between songs
  const rawSum = ordered.reduce((s, t) => s + Math.max(1, t.customKeepSec || t.durationSec), 0);
  const totalOverlap = Math.max(0, ordered.length - 1) * crossfade;
  const naturalMixDuration = Math.max(5, rawSum - totalOverlap);

  const effectiveTarget = Math.max(5, targetDurationSec || naturalMixDuration);
  // Required raw sum before overlap to hit effectiveTarget
  const neededRawSum = effectiveTarget + totalOverlap;
  const ratio = neededRawSum / Math.max(1, rawSum);

  const schedule: DjScheduledTrack[] = [];
  let cursor = 0;

  for (let i = 0; i < ordered.length; i++) {
    const tr = ordered[i];
    const nextTr = i + 1 < ordered.length ? ordered[i + 1] : null;
    const trMax = Math.max(1, tr.customKeepSec || tr.durationSec);

    let keepSec: number;
    if (ordered.length === 1) {
      keepSec = Math.min(tr.durationSec, Math.max(1, effectiveTarget));
    } else if (i === ordered.length - 1) {
      // Last track fills exact remainder
      keepSec = Math.max(2, Math.min(tr.durationSec, effectiveTarget - cursor));
    } else {
      const scaled = trMax * ratio;
      keepSec = Math.max(Math.min(10, tr.durationSec), Math.min(tr.durationSec, scaled));
      // Snap transition point near a musical beat for smooth DJ cut!
      if (tr.beatTimesSec && tr.beatTimesSec.length > 0 && keepSec > 8) {
        let closestBeat = keepSec;
        let minDiff = Infinity;
        for (const b of tr.beatTimesSec) {
          if (b < 4 || b > tr.durationSec - 0.5) continue;
          const d = Math.abs(b - keepSec);
          if (d < minDiff) {
            minDiff = d;
            closestBeat = b;
          }
          if (b > keepSec + 2) break;
        }
        if (minDiff <= 1.5) {
          keepSec = closestBeat;
        }
      }
    }

    const cfOut = nextTr ? Math.min(crossfade, keepSec * 0.4, nextTr.durationSec * 0.4) : 0;
    const cfIn = i > 0 ? schedule[i - 1].crossfadeOutSec : 0;

    // Gentle DJ tempo match nudge toward previous track BPM (clamped to ±6% so pitch stays natural)
    let playbackRateBeatMatch = 1;
    if (i > 0) {
      const prevBpm = schedule[i - 1].track.bpm || 120;
      const curBpm = tr.bpm || 120;
      const ratioBpm = prevBpm / Math.max(40, curBpm);
      if (ratioBpm >= 0.94 && ratioBpm <= 1.06) {
        playbackRateBeatMatch = Number(ratioBpm.toFixed(4));
      }
    }

    const startT = cursor;
    const endT = startT + keepSec;
    schedule.push({
      track: tr,
      index: i,
      timelineStartSec: Number(startT.toFixed(3)),
      timelineEndSec: Number(endT.toFixed(3)),
      sourceStartSec: 0, // Always keep the beginning of each song!
      keepDurationSec: Number(keepSec.toFixed(3)),
      crossfadeInSec: Number(cfIn.toFixed(3)),
      crossfadeOutSec: Number(cfOut.toFixed(3)),
      playbackRateBeatMatch,
    });

    cursor = Math.max(0, endT - cfOut);
  }

  const totalDur = schedule.length > 0 ? schedule[schedule.length - 1].timelineEndSec : 0;
  return { schedule, totalDurationSec: Number(totalDur.toFixed(3)) };
}

export function getCombinedBeatGridFromSchedule(
  schedule: DjScheduledTrack[],
  totalDurationSec: number,
  fallbackBpm: number = 120,
): number[] {
  if (!schedule || schedule.length === 0) {
    return buildRegularBeatGrid(totalDurationSec, fallbackBpm, 0);
  }
  const beats: number[] = [];
  for (const seg of schedule) {
    const srcBeats =
      seg.track.beatTimesSec && seg.track.beatTimesSec.length > 0
        ? seg.track.beatTimesSec
        : buildRegularBeatGrid(seg.track.durationSec, seg.track.bpm || fallbackBpm, 0);
    const rate = seg.playbackRateBeatMatch || 1;
    for (const b of srcBeats) {
      const scaled = b / rate;
      if (scaled > seg.keepDurationSec) break;
      const globalT = Number((seg.timelineStartSec + scaled).toFixed(3));
      if (beats.length === 0 || globalT - beats[beats.length - 1] >= 0.22) {
        beats.push(globalT);
      }
    }
  }
  return beats.length > 0 ? beats : buildRegularBeatGrid(totalDurationSec, fallbackBpm, 0);
}

// ============================================================================
// Chronological Highlight Montage Generator ("Moves" Engine)
// ============================================================================

function getVideoTimestamp(v: VideoFile): number {
  return v.startTime && v.startTime > 0 ? v.startTime : v.lastModified || 0;
}

function getSourcePath(v: VideoFile): string | undefined {
  return (
    v.absolutePath ||
    (v.file as any)?.__tauriPath ||
    (v.file as any)?.absolutePath ||
    undefined
  );
}

function pickRandomTransition(enabled: boolean): RemixTransitionType {
  if (!enabled) return "none";
  return RANDOM_TRANSITION_POOL[Math.floor(Math.random() * RANDOM_TRANSITION_POOL.length)];
}

const KEN_BURNS_DIRS: Array<RemixClip["kenBurnsDirection"]> = [
  "in",
  "out",
  "pan_left",
  "pan_right",
];

function pickKenBurns(): RemixClip["kenBurnsDirection"] {
  return KEN_BURNS_DIRS[Math.floor(Math.random() * KEN_BURNS_DIRS.length)];
}

export function generateRemixClips(params: {
  sourceVideos: VideoFile[];
  targetDurationSec: number;
  settings: RemixSettings;
  djSchedule: DjScheduledTrack[];
}): RemixClip[] {
  const { sourceVideos, targetDurationSec, settings, djSchedule } = params;
  const targetDur = Math.max(5, targetDurationSec || 300);

  // 1. Filter valid media & sort strictly in chronological order
  const eligible = sourceVideos
    .filter((v) => !v.excluded && !v.isYouTube)
    .filter((v) => {
      const photo = isPhoto(v.file as unknown as File);
      if (photo && !settings.includePhotos) return false;
      return true;
    })
    .sort((a, b) => getVideoTimestamp(a) - getVideoTimestamp(b));

  if (eligible.length === 0) return [];

  const beats = getCombinedBeatGridFromSchedule(
    djSchedule,
    targetDur,
    settings.fallbackBpm,
  );
  const modeMeta = PACING_MODE_META[settings.pacingMode] || PACING_MODE_META.medium;

  const snapToBeatDuration = (
    curTimeSec: number,
    desiredDurSec: number,
    minDur: number,
    maxDur: number,
  ): number => {
    if (settings.pacingMode !== "match_music_beat" || beats.length < 2) {
      return desiredDurSec;
    }
    const targetEnd = curTimeSec + desiredDurSec;
    // Choose cadence stride based on beatSnapGranularity
    const stride =
      settings.beatSnapGranularity === "bar"
        ? 4
        : settings.beatSnapGranularity === "half_bar"
          ? 2
          : 1;
    let bestEnd = targetEnd;
    let bestDist = Infinity;
    for (let i = 0; i < beats.length; i += stride) {
      const b = beats[i];
      const dur = b - curTimeSec;
      if (dur < Math.max(0.45, minDur * 0.7) || dur > maxDur * 1.45) continue;
      const dist = Math.abs(b - targetEnd);
      if (dist < bestDist) {
        bestDist = dist;
        bestEnd = b;
      }
    }
    const snapped = bestEnd - curTimeSec;
    return snapped >= 0.45 ? Number(snapped.toFixed(2)) : desiredDurSec;
  };

  // Estimate target clip count so we can stratify evenly across the full chronological timeline!
  const avgClipDur =
    settings.pacingMode === "slow"
      ? 5.0
      : settings.pacingMode === "medium"
        ? 2.8
        : settings.pacingMode === "fast"
          ? 1.5
          : settings.pacingMode === "ultra_fast"
            ? 1.05
            : settings.pacingMode === "dynamic_swell"
              ? 2.4
              : 1.9;
  const approxClipCount = Math.max(4, Math.min(eligible.length * 3, Math.ceil(targetDur / avgClipDur)));

  // Pick chronological indices evenly with smart skipping & occasional adjacent photo bursts
  const chosenQueue: Array<{ item: VideoFile; forceBurst?: boolean }> = [];
  if (eligible.length <= approxClipCount) {
    for (const item of eligible) {
      chosenQueue.push({ item });
    }
  } else {
    const step = eligible.length / approxClipCount;
    let cursorIdx = 0;
    while (chosenQueue.length < approxClipCount && Math.floor(cursorIdx) < eligible.length) {
      const baseIdx = Math.floor(cursorIdx);
      // Slight jitter inside the bucket so remixes feel organic, while staying strictly non-decreasing
      const maxJitter = Math.max(0, Math.floor(step * 0.45));
      const lastPickedIdx =
        chosenQueue.length > 0
          ? eligible.indexOf(chosenQueue[chosenQueue.length - 1].item)
          : -1;
      const minAllowed = Math.max(lastPickedIdx + 1, baseIdx);
      const maxAllowed = Math.min(eligible.length - 1, baseIdx + maxJitter);
      const pickedIdx =
        minAllowed >= eligible.length
          ? eligible.length - 1
          : minAllowed + Math.floor(Math.random() * Math.max(1, maxAllowed - minAllowed + 1));

      const item = eligible[pickedIdx];
      chosenQueue.push({ item });

      // Photo Burst move: occasionally pull 1–2 adjacent photos right next to this shot!
      const isItemPhoto = isPhoto(item.file as unknown as File);
      if (
        isItemPhoto &&
        Math.random() < modeMeta.burstProbability &&
        pickedIdx + 1 < eligible.length &&
        chosenQueue.length + 1 < approxClipCount
      ) {
        const nextItem = eligible[pickedIdx + 1];
        if (isPhoto(nextItem.file as unknown as File)) {
          chosenQueue.push({ item: nextItem, forceBurst: true });
          if (
            Math.random() < 0.45 &&
            pickedIdx + 2 < eligible.length &&
            chosenQueue.length + 1 < approxClipCount
          ) {
            const nextItem2 = eligible[pickedIdx + 2];
            if (isPhoto(nextItem2.file as unknown as File)) {
              chosenQueue.push({ item: nextItem2, forceBurst: true });
            }
          }
        }
      }

      cursorIdx += step;
    }
  }

  // If the album has fewer files than needed to fill duration, allow extra chronological passes/cuts from longer videos
  let safetyLoop = 0;
  while (chosenQueue.length < approxClipCount && safetyLoop < 3) {
    safetyLoop++;
    const longVideos = eligible.filter((v) => !isPhoto(v.file as unknown as File) && (v.duration || 0) >= 6);
    if (longVideos.length === 0) break;
    for (const lv of longVideos) {
      if (chosenQueue.length >= approxClipCount) break;
      chosenQueue.push({ item: lv });
    }
    // Re-sort queue strictly chronologically
    chosenQueue.sort((a, b) => getVideoTimestamp(a.item) - getVideoTimestamp(b.item));
  }

  const clips: RemixClip[] = [];
  let accumulatedSec = 0;

  // Dynamic swell curve helper (0..1 -> energy factor: slow -> fast -> warm)
  const getProgressPacing = (progress: number): [number, number] => {
    if (settings.pacingMode === "dynamic_swell") {
      // Bell-like climax in middle (progress 0.4..0.75 is fastest)
      const energy = Math.sin(Math.min(1, Math.max(0, progress)) * Math.PI);
      const minD = 3.2 - energy * 2.2; // 3.2 -> 1.0 -> 3.2
      const maxD = 5.2 - energy * 3.0; // 5.2 -> 2.2 -> 5.2
      return [Math.max(0.7, minD), Math.max(1.2, maxD)];
    }
    if (settings.pacingMode === "ultra_fast") {
      // Randomly oscillate between ultra-fast bursts and brief 2.2s anchor frames
      const isBurst = Math.random() < 0.78;
      return isBurst ? [0.45, 1.05] : [1.8, 2.6];
    }
    return modeMeta.videoRangeSec;
  };

  for (let idx = 0; idx < chosenQueue.length && accumulatedSec < targetDur - 0.15; idx++) {
    const entry = chosenQueue[idx];
    const item = entry.item;
    const photo = isPhoto(item.file as unknown as File);
    const remaining = targetDur - accumulatedSec;
    const progress = accumulatedSec / targetDur;

    if (photo) {
      const [pMin, pMax] = entry.forceBurst
        ? [0.65, 1.35]
        : settings.pacingMode === "ultra_fast"
          ? [0.45, 1.3]
          : settings.pacingMode === "dynamic_swell"
            ? [
                Math.max(0.8, 2.4 - Math.sin(progress * Math.PI) * 1.4),
                Math.max(1.3, 3.3 - Math.sin(progress * Math.PI) * 1.7),
              ]
            : modeMeta.photoRangeSec;
      // Pick clean 1s, 2s, 3s or snapped beat durations
      const rawPick = pMin + Math.random() * Math.max(0.2, pMax - pMin);
      let dur = entry.forceBurst ? rawPick : Math.max(pMin, Math.min(pMax, Math.round(rawPick * 2) / 2));
      dur = snapToBeatDuration(accumulatedSec, dur, pMin, pMax);
      dur = Math.min(remaining, Math.max(0.45, dur));

      clips.push({
        id: `rc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        sourceVideoId: item.id,
        sourceName: item.name,
        sourceTimestampMs: getVideoTimestamp(item),
        sourceDurationSec: dur,
        isPhoto: true,
        startOffsetSec: 0,
        durationSec: Number(dur.toFixed(2)),
        moveType: entry.forceBurst ? "photo_burst" : "photo_single",
        transition: pickRandomTransition(settings.addTransitions),
        volume: 0,
        muted: true,
        kenBurnsDirection: pickKenBurns(),
        absolutePath: getSourcePath(item),
        relativePath: item.relativePath || item.file?.webkitRelativePath,
        locationName: item.locationName || null,
      });
      accumulatedSec += dur;
      continue;
    }

    // Video highlight extraction moves
    const srcDur = Math.max(1, item.duration || 4);
    const [vMin, vMax] = getProgressPacing(progress);

    let moveType: RemixMoveType;
    let desiredDur: number;
    let startOffset = 0;

    const roll = Math.random();
    if (settings.pacingMode === "slow" && srcDur >= 5) {
      moveType = roll < 0.35 ? "intro_3s" : "slow_anchor";
      desiredDur = Math.min(srcDur, vMin + Math.random() * (vMax - vMin));
      startOffset =
        moveType === "intro_3s"
          ? 0
          : Math.max(0, Math.random() * Math.max(0, srcDur - desiredDur));
    } else if (roll < 0.25) {
      // Intro 3s move
      moveType = "intro_3s";
      desiredDur = Math.min(srcDur, settings.pacingMode === "ultra_fast" ? 1.2 : 3.0);
      startOffset = 0;
    } else if (roll < 0.5 && srcDur >= 3) {
      // Mid 2s move
      moveType = "mid_2s";
      desiredDur = Math.min(srcDur, Math.max(vMin, Math.min(vMax, 2.0)));
      startOffset = Math.max(0, srcDur * 0.5 - desiredDur * 0.5);
    } else if (roll < 0.78 && srcDur >= 2) {
      // Random spot 1s or 2s highlight
      const oneOrTwo = Math.random() < 0.45 && settings.pacingMode !== "slow" ? 1.0 : 2.0;
      moveType = oneOrTwo <= 1.2 ? "random_spot_1s" : "random_spot_2s";
      desiredDur = Math.min(srcDur, Math.max(vMin * 0.85, Math.min(vMax, oneOrTwo)));
      startOffset = Math.max(0, Math.random() * Math.max(0, srcDur - desiredDur));
    } else {
      // Beat / pace-matched burst or anchor
      moveType = desiredIsFast(vMin, vMax) ? "action_burst" : "slow_anchor";
      desiredDur = Math.min(srcDur, vMin + Math.random() * (vMax - vMin));
      startOffset = Math.max(0, Math.random() * Math.max(0, srcDur - desiredDur));
    }

    desiredDur = snapToBeatDuration(accumulatedSec, desiredDur, vMin, Math.min(srcDur, vMax));
    desiredDur = Math.min(remaining, Math.min(srcDur, Math.max(0.45, desiredDur)));
    if (startOffset + desiredDur > srcDur) {
      startOffset = Math.max(0, srcDur - desiredDur);
    }

    clips.push({
      id: `rc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      sourceVideoId: item.id,
      sourceName: item.name,
      sourceTimestampMs: getVideoTimestamp(item),
      sourceDurationSec: srcDur,
      isPhoto: false,
      startOffsetSec: Number(startOffset.toFixed(2)),
      durationSec: Number(desiredDur.toFixed(2)),
      moveType,
      transition: pickRandomTransition(settings.addTransitions),
      volume: settings.defaultClipVolume,
      muted: settings.defaultClipVolume <= 0.01,
      kenBurnsDirection: "in",
      absolutePath: getSourcePath(item),
      relativePath: item.relativePath || item.file?.webkitRelativePath,
      locationName: item.locationName || null,
    });
    accumulatedSec += desiredDur;
  }

  // Final pass: if clips are strictly shorter than targetDur by > 1s and we have spare clips or room to extend, extend smoothly so actual duration matches target cleanly!
  if (clips.length > 0 && accumulatedSec < targetDur - 0.5) {
    let deficit = targetDur - accumulatedSec;
    for (let i = 0; i < clips.length && deficit > 0.1; i++) {
      const c = clips[i];
      const maxAdd = c.isPhoto
        ? Math.min(2.5, deficit)
        : Math.max(0, c.sourceDurationSec - (c.startOffsetSec + c.durationSec));
      if (maxAdd > 0.15) {
        const add = Math.min(deficit, maxAdd);
        c.durationSec = Number((c.durationSec + add).toFixed(2));
        deficit -= add;
      }
    }
  }

  // Guarantee strict chronological sorting at all times
  clips.sort((a, b) => a.sourceTimestampMs - b.sourceTimestampMs);
  return clips;
}

function desiredIsFast(minS: number, maxS: number): boolean {
  return (minS + maxS) * 0.5 < 1.8;
}

export function computeRemixClipsTotalDuration(clips: RemixClip[]): number {
  return Number(
    clips.reduce((sum, c) => sum + Math.max(0.2, c.durationSec || 0), 0).toFixed(2),
  );
}

export const MOVE_TYPE_LABELS: Record<RemixMoveType, string> = {
  intro_3s: "Intro Highlight",
  mid_2s: "Mid Cut",
  random_spot_1s: "Quick 1s Highlight",
  random_spot_2s: "2s Spot Cut",
  slow_anchor: "Cinematic Hold",
  action_burst: "Beat Burst",
  photo_single: "Photo Frame",
  photo_burst: "Photo Burst",
  custom: "Custom Edit",
};

export const TRANSITION_LABELS: Record<RemixTransitionType, string> = {
  none: "Hard Cut",
  crossfade: "Crossfade Dissolve",
  flash_white: "Beat Flash",
  dip_black: "Fade Thru Black",
  slide_left: "Slide Left",
  slide_right: "Slide Right",
  zoom_punch: "Zoom Punch",
  wipe_up: "Vertical Wipe",
  blur_dissolve: "Dream Blur",
};
