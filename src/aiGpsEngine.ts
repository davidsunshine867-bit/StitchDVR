import { useEffect, useState } from "react";
import { VideoFile } from "./types";
import {
  AI_GPS_CONFIG_UPDATED_EVENT,
  AiGpsAutoMode,
  getAiGpsConfig,
  saveAiGpsConfig,
} from "./aiGpsConfig";
import { getAiVisionConfig, isLlmConnected } from "./aiVisionUtils";
import {
  DeepGpsPromptItem,
  buildFolderTreeHierarchy,
  calculateDeepItemGpsWithAi,
  calculateFolderTreeGpsWithAi,
} from "./aiGpsService";
import {
  applyAiCalculatedGpsBatch,
  applyAiCalculatedItemRefinements,
  getAiGpsForFolder,
  getAiGpsForVideo,
  normalizeFolderKey,
} from "./aiGpsStore";
import { getManualGpsOverride } from "./gpsManualStore";
import { getItemFolderPath, normalizeGpsInput } from "./gpsUtils";

export type AiGpsEnginePhase =
  | "disconnected"
  | "paused"
  | "waiting_for_map"
  | "waiting_for_idle"
  | "pass1_running"
  | "pass2_running"
  | "complete"
  | "error";

export interface AiGpsFeedEvent {
  id: string;
  timestamp: number;
  pass: 1 | 2 | 0; // 0 = system/status
  title: string;
  placeName?: string;
  coords?: string;
  confidence?: number;
  reasoning: string;
  level: "success" | "info" | "warn" | "error";
}

export interface AiGpsEngineSnapshot {
  phase: AiGpsEnginePhase;
  autoMode: AiGpsAutoMode;
  activeView: "map" | "other";
  isIdle: boolean;
  running: boolean;
  activeWorkers: number;
  maxWorkers: number;
  currentTaskLabel: string;
  pass1TotalFolders: number;
  pass1DoneFolders: number;
  pass1AppliedFolders: number;
  pass2TotalItems: number;
  pass2DoneItems: number;
  pass2AppliedItems: number;
  lastError: string | null;
  lastUpdatedAt: number;
  registeredVideoCount: number;
  feed: AiGpsFeedEvent[];
}

const MAX_FEED = 120;
const listeners = new Set<() => void>();

let registeredVideos: VideoFile[] = [];
let activeView: "map" | "other" = "other";
let lastUserActivityAt = Date.now();
let idleListenersAttached = false;
let schedulerTimer: number | null = null;
let abortController: AbortController | null = null;
let isRunActive = false;
let pass1AttemptedFolders = new Set<string>();
let pass2AttemptedItemIds = new Set<string>();
let feedSeq = 0;

const state: AiGpsEngineSnapshot = {
  phase: "disconnected",
  autoMode: getAiGpsConfig().autoMode,
  activeView: "other",
  isIdle: false,
  running: false,
  activeWorkers: 0,
  maxWorkers: getAiGpsConfig().concurrentPredictions,
  currentTaskLabel: "Idle",
  pass1TotalFolders: 0,
  pass1DoneFolders: 0,
  pass1AppliedFolders: 0,
  pass2TotalItems: 0,
  pass2DoneItems: 0,
  pass2AppliedItems: 0,
  lastError: null,
  lastUpdatedAt: Date.now(),
  registeredVideoCount: 0,
  feed: [],
};

function emit(): void {
  state.lastUpdatedAt = Date.now();
  for (const fn of listeners) fn();
}

function pushFeed(entry: Omit<AiGpsFeedEvent, "id" | "timestamp">): void {
  state.feed.unshift({
    ...entry,
    id: `afe_${Date.now()}_${++feedSeq}`,
    timestamp: Date.now(),
  });
  if (state.feed.length > MAX_FEED) state.feed.length = MAX_FEED;
}

function updateUserActivity(): void {
  lastUserActivityAt = Date.now();
}

function ensureIdleListeners(): void {
  if (idleListenersAttached || typeof window === "undefined") return;
  idleListenersAttached = true;
  const evts = ["mousemove", "keydown", "wheel", "pointerdown", "touchstart"];
  for (const e of evts) {
    window.addEventListener(e, updateUserActivity, { passive: true });
  }
  window.addEventListener("stitch-ai-vision-config-changed", () => {
    refreshPhaseFromState();
  });
  window.addEventListener(AI_GPS_CONFIG_UPDATED_EVENT, () => {
    const cfg = getAiGpsConfig();
    state.autoMode = cfg.autoMode;
    state.maxWorkers = cfg.concurrentPredictions;
    if (cfg.autoMode === "paused" && isRunActive) {
      stopAiGpsEngine("Paused by user");
    }
    refreshPhaseFromState();
  });

  if (!schedulerTimer) {
    schedulerTimer = window.setInterval(() => {
      void tickScheduler();
    }, 1500);
  }
}

function computeIsIdle(): boolean {
  const cfg = getAiGpsConfig();
  return Date.now() - lastUserActivityAt >= Math.max(500, cfg.idleDelayMs || 3000);
}

function refreshPhaseFromState(): void {
  const aiCfg = getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  state.autoMode = gpsCfg.autoMode;
  state.maxWorkers = gpsCfg.concurrentPredictions;
  state.activeView = activeView;
  state.isIdle = computeIsIdle();

  if (isRunActive) {
    emit();
    return;
  }
  if (!isLlmConnected(aiCfg)) {
    state.phase = "disconnected";
    state.currentTaskLabel = "LLM disconnected — background AI paused";
  } else if (gpsCfg.autoMode === "paused") {
    state.phase = "paused";
    state.currentTaskLabel = "Paused — manual run only";
  } else if (gpsCfg.autoMode === "idle_map" && activeView !== "map") {
    state.phase = "waiting_for_map";
    state.currentTaskLabel = "Waiting until Map view is active & idle";
  } else if ((gpsCfg.autoMode === "idle_global" || gpsCfg.autoMode === "idle_map") && !state.isIdle) {
    state.phase = "waiting_for_idle";
    state.currentTaskLabel = "Waiting for user idle window";
  }
  emit();
}

export function registerEngineVideos(videos: VideoFile[]): void {
  ensureIdleListeners();
  if (!Array.isArray(videos)) return;
  const seen = new Set<string>();
  const deduped: VideoFile[] = [];
  for (const v of videos) {
    if (!v || !v.id || seen.has(v.id)) continue;
    seen.add(v.id);
    deduped.push(v);
  }
  registeredVideos = deduped;
  state.registeredVideoCount = deduped.length;
  emit();
}

export function getRegisteredEngineVideos(): VideoFile[] {
  return registeredVideos;
}

export function setAiGpsEngineActiveView(view: "map" | "other"): void {
  ensureIdleListeners();
  if (activeView === view) return;
  activeView = view;
  state.activeView = view;
  refreshPhaseFromState();
}

export function setAiGpsEngineAutoMode(mode: AiGpsAutoMode): void {
  ensureIdleListeners();
  saveAiGpsConfig({ autoMode: mode });
  state.autoMode = mode;
  if (mode === "paused" && isRunActive) {
    stopAiGpsEngine("Auto GPS AI paused.");
  } else {
    pushFeed({
      pass: 0,
      level: "info",
      title: `Auto mode set to ${mode.replace(/_/g, " ")}`,
      reasoning:
        mode === "paused"
          ? "Background calculations stopped until resumed or manually triggered."
          : mode === "continuous"
            ? "Engine will run continuously while an LLM is connected."
            : mode === "idle_map"
              ? "Engine will run during idle periods only while viewing the Map."
              : "Engine will run during idle periods anywhere in StitchDVR.",
    });
  }
  refreshPhaseFromState();
}

export function stopAiGpsEngine(reason: string = "Stopped by user"): void {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
  isRunActive = false;
  state.running = false;
  state.activeWorkers = 0;
  state.currentTaskLabel = reason;
  pushFeed({ pass: 0, level: "info", title: reason, reasoning: "In-flight requests aborted cleanly." });
  refreshPhaseFromState();
}

export function clearAiGpsEngineFeed(): void {
  state.feed = [];
  emit();
}

export function resetAiGpsEngineAttempts(): void {
  pass1AttemptedFolders.clear();
  pass2AttemptedItemIds.clear();
}

function getPendingPass1Folders(videos: VideoFile[]) {
  const hierarchy = buildFolderTreeHierarchy(videos);
  return hierarchy.filter((f) => {
    const key = normalizeFolderKey(f.folderPath);
    if (pass1AttemptedFolders.has(key)) return false;
    // Focus Pass 1 on folders that actually contain unlocated items and don't yet have an AI anchor
    return f.unlocatedCount > 0 && !getAiGpsForFolder(f.folderPath);
  });
}

function getPendingPass2Items(videos: VideoFile[]): DeepGpsPromptItem[] {
  const sorted = [...videos].sort((a, b) => {
    const fa = getItemFolderPath(a) || "";
    const fb = getItemFolderPath(b) || "";
    if (fa !== fb) return fa.localeCompare(fb);
    return (a.startTime || a.lastModified || 0) - (b.startTime || b.lastModified || 0);
  });

  const out: DeepGpsPromptItem[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i];
    if (!v || !v.id || pass2AttemptedItemIds.has(v.id)) continue;
    const hasManual = Boolean(getManualGpsOverride(v)) || v.gpsSource === "manual";
    const hasExif = v.gpsSource === "exif" || Boolean(normalizeGpsInput(v.gps));
    if (hasManual || hasExif) continue;

    // Refine items that only have a coarse Pass 1 folder anchor OR no GPS at all
    const existingAi = getAiGpsForVideo(v);
    if (existingAi && "pass" in existingAi && existingAi.pass === 2) continue;

    const folderPath = getItemFolderPath(v) || v.relativePath || "(Root)";
    const folderRec = getAiGpsForFolder(folderPath);
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const ts = v.startTime > 0 ? v.startTime : v.lastModified || 0;
    const describeNeighbor = (n?: VideoFile) => {
      if (!n) return undefined;
      const loc = n.gpsPlaceName || n.locationName || "";
      const c = normalizeGpsInput(n.gps);
      const coord = c ? `${c.lat.toFixed(4)},${c.lng.toFixed(4)}` : "";
      return [n.name, loc, coord].filter(Boolean).join(" | ");
    };
    out.push({
      video: v,
      folderPath,
      timestamp: ts > 0 ? new Date(ts).toISOString().slice(0, 19).replace("T", " ") : undefined,
      folderAnchor: folderRec
        ? `${folderRec.placeName} (${folderRec.lat.toFixed(4)}, ${folderRec.lon.toFixed(4)})`
        : undefined,
      prevNeighbor: describeNeighbor(prev),
      nextNeighbor: describeNeighbor(next),
    });
  }
  return out;
}

async function runPool<T>(
  tasks: T[],
  concurrency: number,
  signal: AbortSignal,
  worker: (task: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, Math.min(16, concurrency));
  let idx = 0;
  const runOne = async () => {
    while (!signal.aborted) {
      const current = idx++;
      if (current >= tasks.length) break;
      state.activeWorkers++;
      emit();
      try {
        await worker(tasks[current]);
      } finally {
        state.activeWorkers = Math.max(0, state.activeWorkers - 1);
        emit();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, () => runOne()));
}

export async function runPass1Now(videosOverride?: VideoFile[], opts?: { chainPass2?: boolean }): Promise<void> {
  ensureIdleListeners();
  const aiCfg = getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  if (!isLlmConnected(aiCfg)) {
    state.phase = "disconnected";
    state.lastError = "Connect and enable an LLM in Settings -> AI & LLM first.";
    emit();
    return;
  }
  if (isRunActive) return;

  const sourceVideos = videosOverride?.length ? videosOverride : registeredVideos;
  if (!sourceVideos.length) {
    pushFeed({ pass: 1, level: "warn", title: "No media items registered", reasoning: "Open an album or the Map view to index media folders." });
    emit();
    return;
  }

  const pendingFolders = getPendingPass1Folders(sourceVideos);
  if (!pendingFolders.length) {
    if (opts?.chainPass2 && gpsCfg.pass2Enabled) {
      await runPass2Now(sourceVideos);
      return;
    }
    state.phase = "complete";
    state.currentTaskLabel = "All GPS-less folders already anchored";
    emit();
    return;
  }

  const rawBatchSize = gpsCfg.maxFoldersPerBatch;
  const batchSize = rawBatchSize <= 0 ? pendingFolders.length : Math.max(1, rawBatchSize);
  const chunks: Array<typeof pendingFolders> = [];
  for (let i = 0; i < pendingFolders.length; i += batchSize) {
    chunks.push(pendingFolders.slice(i, i + batchSize));
  }

  isRunActive = true;
  abortController = new AbortController();
  const signal = abortController.signal;
  state.running = true;
  state.phase = "pass1_running";
  state.lastError = null;
  state.pass1TotalFolders = pendingFolders.length;
  state.pass1DoneFolders = 0;
  state.pass1AppliedFolders = 0;
  state.maxWorkers = gpsCfg.concurrentPredictions;
  state.currentTaskLabel = `Pass 1: Anchoring ${pendingFolders.length} folder${pendingFolders.length === 1 ? "" : "s"} in ${chunks.length} batch${chunks.length === 1 ? "" : "es"}`;
  pushFeed({
    pass: 1,
    level: "info",
    title: `Started Pass 1 (${pendingFolders.length} folders)`,
    reasoning: `${rawBatchSize <= 0 ? "1-Shot Full Hierarchy" : `Batch size ${batchSize}`} · ±${gpsCfg.neighborFoldersWindow} neighbors · up to ${gpsCfg.includeFilenamesInPass1 ? gpsCfg.sampleFilesPerFolder : 0} filenames/folder · concurrency ${gpsCfg.concurrentPredictions}`,
  });
  emit();

  try {
    await runPool(chunks, gpsCfg.concurrentPredictions, signal, async (chunk) => {
      for (const f of chunk) pass1AttemptedFolders.add(normalizeFolderKey(f.folderPath));
      state.currentTaskLabel = `Pass 1: ${chunk[0]?.folderName || "Batch"} (+${Math.max(0, chunk.length - 1)} more)`;
      emit();

      try {
        const res = await calculateFolderTreeGpsWithAi({
          videos: sourceVideos,
          config: aiCfg,
          signal,
          folderEntriesOverride: chunk,
        });
        const accepted = res.suggestions.filter((s) => s.confidence >= gpsCfg.minConfidenceToApply);
        if (accepted.length > 0) {
          applyAiCalculatedGpsBatch(accepted, sourceVideos, {
            overwriteHigherPriority: !gpsCfg.respectExistingRealGps,
          });
          state.pass1AppliedFolders += accepted.length;
          for (const s of accepted) {
            pushFeed({
              pass: 1,
              level: "success",
              title: s.folderPath,
              placeName: s.placeName,
              coords: `${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}`,
              confidence: s.confidence,
              reasoning: s.reasoning,
            });
          }
        }
        if (res.truncated) {
          pushFeed({
            pass: 1,
            level: "warn",
            title: "Response hit max_tokens (salvaged partial JSON)",
            reasoning: `Recovered ${res.suggestions.length} entries before cutoff. Raise Max Response Tokens or lower Folders per Batch in Settings.`,
          });
        }
        state.pass1DoneFolders += chunk.length;
        emit();
      } catch (err: unknown) {
        if (signal.aborted) return;
        const msg = err instanceof Error ? err.message : "Pass 1 batch error";
        state.lastError = msg;
        state.pass1DoneFolders += chunk.length;
        pushFeed({ pass: 1, level: "error", title: `Pass 1 batch failed`, reasoning: msg });
        emit();
      }
    });
  } finally {
    const aborted = signal.aborted;
    isRunActive = false;
    state.running = false;
    state.activeWorkers = 0;
    abortController = null;
    if (!aborted) {
      state.phase = "complete";
      state.currentTaskLabel = `Pass 1 complete · ${state.pass1AppliedFolders} folder anchor${state.pass1AppliedFolders === 1 ? "" : "s"} applied`;
      emit();
      if (opts?.chainPass2 && gpsCfg.pass2Enabled && gpsCfg.autoRunPass2AfterPass1) {
        await runPass2Now(sourceVideos);
      }
    } else {
      refreshPhaseFromState();
    }
  }
}

export async function runPass2Now(videosOverride?: VideoFile[]): Promise<void> {
  ensureIdleListeners();
  const aiCfg = getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  if (!isLlmConnected(aiCfg)) {
    state.phase = "disconnected";
    state.lastError = "Connect and enable an LLM in Settings -> AI & LLM first.";
    emit();
    return;
  }
  if (isRunActive) return;

  const sourceVideos = videosOverride?.length ? videosOverride : registeredVideos;
  const pendingItems = getPendingPass2Items(sourceVideos);
  if (!pendingItems.length) {
    state.phase = "complete";
    state.currentTaskLabel = "All unlocated items already refined";
    emit();
    return;
  }

  const rawDeepBatch = gpsCfg.maxItemsPerDeepBatch;
  const batchSize = rawDeepBatch <= 0 ? pendingItems.length : Math.max(1, rawDeepBatch);
  const chunks: DeepGpsPromptItem[][] = [];
  for (let i = 0; i < pendingItems.length; i += batchSize) {
    chunks.push(pendingItems.slice(i, i + batchSize));
  }

  isRunActive = true;
  abortController = new AbortController();
  const signal = abortController.signal;
  state.running = true;
  state.phase = "pass2_running";
  state.lastError = null;
  state.pass2TotalItems = pendingItems.length;
  state.pass2DoneItems = 0;
  state.pass2AppliedItems = 0;
  state.maxWorkers = gpsCfg.concurrentPredictions;
  state.currentTaskLabel = `Pass 2: Detective refining ${pendingItems.length} item${pendingItems.length === 1 ? "" : "s"}`;
  pushFeed({
    pass: 2,
    level: "info",
    title: `Started Pass 2 Detective (${pendingItems.length} items)`,
    reasoning: `Analyzing filenames, timestamps, and nearby anchors · ${rawDeepBatch <= 0 ? "1-Shot All Items" : `batch size ${batchSize}`}`,
  });
  emit();

  try {
    await runPool(chunks, gpsCfg.concurrentPredictions, signal, async (chunk) => {
      for (const it of chunk) pass2AttemptedItemIds.add(it.video.id);
      state.currentTaskLabel = `Pass 2: ${chunk[0]?.video.name || "Batch"} (+${Math.max(0, chunk.length - 1)} more)`;
      emit();

      try {
        const res = await calculateDeepItemGpsWithAi({ items: chunk, config: aiCfg, signal });
        const byId = new Map(chunk.map((c) => [c.video.id, c.video]));
        const accepted = res.suggestions
          .filter((s) => s.confidence >= gpsCfg.minConfidenceToApply && byId.has(s.videoId))
          .map((s) => ({
            video: byId.get(s.videoId)!,
            placeName: s.placeName,
            lat: s.lat,
            lon: s.lon,
            confidence: s.confidence,
            reasoning: s.reasoning,
            model: res.model,
          }));
        if (accepted.length > 0) {
          const out = applyAiCalculatedItemRefinements(accepted, {
            overwriteHigherPriority: !gpsCfg.respectExistingRealGps,
          });
          state.pass2AppliedItems += out.applied;
          for (const s of accepted) {
            pushFeed({
              pass: 2,
              level: "success",
              title: s.video.name,
              placeName: s.placeName,
              coords: `${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}`,
              confidence: s.confidence,
              reasoning: s.reasoning,
            });
          }
        }
        if (res.truncated) {
          pushFeed({
            pass: 2,
            level: "warn",
            title: "Pass 2 hit max_tokens (salvaged partial JSON)",
            reasoning: `Recovered ${res.suggestions.length} item entries before cutoff. Raise Max Response Tokens or lower Items per Batch in Settings.`,
          });
        }
        state.pass2DoneItems += chunk.length;
        emit();
      } catch (err: unknown) {
        if (signal.aborted) return;
        const msg = err instanceof Error ? err.message : "Pass 2 batch error";
        state.lastError = msg;
        state.pass2DoneItems += chunk.length;
        pushFeed({ pass: 2, level: "error", title: `Pass 2 batch failed`, reasoning: msg });
        emit();
      }
    });
  } finally {
    const aborted = signal.aborted;
    isRunActive = false;
    state.running = false;
    state.activeWorkers = 0;
    abortController = null;
    if (!aborted) {
      state.phase = "complete";
      state.currentTaskLabel = `Pass 2 complete · ${state.pass2AppliedItems} item${state.pass2AppliedItems === 1 ? "" : "s"} refined`;
      emit();
    } else {
      refreshPhaseFromState();
    }
  }
}

async function tickScheduler(): Promise<void> {
  if (isRunActive) return;
  const aiCfg = getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  state.isIdle = computeIsIdle();
  state.autoMode = gpsCfg.autoMode;
  state.activeView = activeView;

  if (!isLlmConnected(aiCfg) || gpsCfg.autoMode === "paused" || registeredVideos.length === 0) {
    refreshPhaseFromState();
    return;
  }

  const allowedByMode =
    gpsCfg.autoMode === "continuous" ||
    (gpsCfg.autoMode === "idle_global" && state.isIdle) ||
    (gpsCfg.autoMode === "idle_map" && activeView === "map" && state.isIdle);

  if (!allowedByMode) {
    refreshPhaseFromState();
    return;
  }

  if (gpsCfg.pass1Enabled) {
    const pending1 = getPendingPass1Folders(registeredVideos);
    if (pending1.length > 0) {
      await runPass1Now(registeredVideos, { chainPass2: gpsCfg.autoRunPass2AfterPass1 });
      return;
    }
  }
  if (gpsCfg.pass2Enabled && gpsCfg.autoRunPass2AfterPass1) {
    const pending2 = getPendingPass2Items(registeredVideos);
    if (pending2.length > 0) {
      await runPass2Now(registeredVideos);
    }
  }
}

export function useAiGpsEngineSnapshot(): AiGpsEngineSnapshot {
  const [snap, setSnap] = useState<AiGpsEngineSnapshot>(() => ({ ...state, feed: [...state.feed] }));
  useEffect(() => {
    ensureIdleListeners();
    const sync = () => setSnap({ ...state, feed: [...state.feed] });
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return snap;
}
