import { useSyncExternalStore } from "react";
import { reportDiagnostic } from "./diagnostics";
import { isTauriEnvironment } from "./tauriWindowUtils";
import {
  RifeExportProgressEvent,
  RifeExportResult,
  clampCustomFps,
  clampGpuIndex,
  invokeCancelRifeExportJob,
  invokeExportRifeVideo,
  listenTauriEvent,
  probeVideoFileInfo,
  updateLiquidFlowDiagnosticState,
} from "./performanceSettings";

export type RifeQueueItemStatus =
  | "queued"
  | "running"
  | "completed"
  | "cancelled"
  | "failed";

export interface RifeExportQueueItem {
  id: string;
  name: string;
  sourcePath: string;
  outputPath: string;
  targetFps: number;
  gpuIndex: number;
  durationSec: number | null;
  fileSizeBytes: number | null;
  sourceFps: number | null;
  status: RifeQueueItemStatus;
  stage: string;
  percent: number;
  framesDone: number;
  framesTotal: number;
  genFps: number;
  message: string;
  error: string | null;
  encoderUsed: string | null;
  elapsedMs: number | null;
  reusedCache: boolean;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  etaSeconds: number | null;
}

export interface EnqueueRifeExportInput {
  name?: string;
  sourcePath: string;
  outputPath?: string | null;
  targetFps: number;
  gpuIndex: number;
  durationSec?: number | null;
  fileSizeBytes?: number | null;
  sourceFps?: number | null;
}

export interface RifeExportQueueSnapshot {
  items: RifeExportQueueItem[];
  isQueueOpen: boolean;
  selectedItemId: string | null;
  activeCount: number;
  queuedCount: number;
  completedCount: number;
  failedCount: number;
  cancelledCount: number;
  allJobsEtaSeconds: number | null;
}

export interface ProgressEtaTracker {
  startedAt: number;
  lastSampleAt: number;
  lastPercent: number;
  smoothedPctPerSec: number | null;
  lastEtaSeconds: number | null;
}

export function formatEtaDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "Estimating...";
  }
  if (seconds < 1) return "< 1s";
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `~${rounded}s`;
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return mins > 0 ? `~${hours}h ${mins}m` : `~${hours}h`;
  }
  return secs > 0 ? `~${mins}m ${secs}s` : `~${mins}m`;
}

export function formatEtaClockTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "";
  }
  try {
    const finishDate = new Date(Date.now() + Math.max(1, seconds) * 1000);
    return finishDate.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function formatEstimatedCompletionText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "Estimating...";
  }
  const dur = formatEtaDuration(seconds);
  const clock = formatEtaClockTime(seconds);
  return clock ? `${dur} (${clock})` : dur;
}

export function createProgressEtaTracker(now = Date.now(), initialPercent = 0): ProgressEtaTracker {
  return {
    startedAt: now,
    lastSampleAt: now,
    lastPercent: initialPercent,
    smoothedPctPerSec: null,
    lastEtaSeconds: null,
  };
}

export function updateProgressEtaEstimate(
  tracker: ProgressEtaTracker,
  params: {
    percent: number;
    stage?: string;
    framesDone?: number;
    framesTotal?: number;
    genFps?: number;
    now?: number;
  },
): number | null {
  const now = params.now ?? Date.now();
  const pct = Math.max(0, Math.min(100, params.percent));
  if (pct >= 100) {
    tracker.lastEtaSeconds = 0;
    return 0;
  }

  const totalElapsedSec = Math.max(0.001, (now - tracker.startedAt) / 1000);
  const deltaSec = (now - tracker.lastSampleAt) / 1000;
  const deltaPct = pct - tracker.lastPercent;

  if (deltaPct > 0.05 && deltaSec >= 0.25) {
    const instantRate = deltaPct / deltaSec;
    tracker.smoothedPctPerSec =
      tracker.smoothedPctPerSec !== null
        ? tracker.smoothedPctPerSec * 0.65 + instantRate * 0.35
        : instantRate;
    tracker.lastSampleAt = now;
    tracker.lastPercent = pct;
  }

  const overallRate = pct > 2.5 && totalElapsedSec >= 1.2 ? pct / totalElapsedSec : null;
  const effectivePctPerSec =
    tracker.smoothedPctPerSec !== null && overallRate !== null
      ? tracker.smoothedPctPerSec * 0.65 + overallRate * 0.35
      : tracker.smoothedPctPerSec ?? overallRate;

  let pctBasedRemaining: number | null = null;
  if (effectivePctPerSec && effectivePctPerSec > 0.002 && pct >= 2) {
    pctBasedRemaining = (100 - pct) / effectivePctPerSec;
  }

  let stageFloorRemaining: number | null = null;
  if (
    params.framesDone !== undefined &&
    params.framesTotal !== undefined &&
    params.framesTotal > params.framesDone &&
    params.genFps !== undefined &&
    params.genFps > 0.1
  ) {
    const remainingFrames = params.framesTotal - params.framesDone;
    const stageRem = remainingFrames / params.genFps;
    if (params.stage === "extract") {
      // Extract is ~31% of progress bar; include current stage floor
      stageFloorRemaining = stageRem;
    } else if (params.stage === "interpolate") {
      stageFloorRemaining = stageRem;
    }
  }

  let rawEta: number | null = pctBasedRemaining;
  if (stageFloorRemaining !== null && rawEta !== null) {
    rawEta = Math.max(stageFloorRemaining, rawEta);
  } else if (stageFloorRemaining !== null && params.stage === "interpolate") {
    rawEta = stageFloorRemaining * 1.12;
  }

  if (rawEta === null || !Number.isFinite(rawEta)) {
    return tracker.lastEtaSeconds;
  }

  const clamped = Math.max(1, Math.min(86400, rawEta));
  const smoothed =
    tracker.lastEtaSeconds !== null && tracker.lastEtaSeconds > 0
      ? tracker.lastEtaSeconds * 0.55 + clamped * 0.45
      : clamped;
  tracker.lastEtaSeconds = Math.round(smoothed);
  return tracker.lastEtaSeconds;
}

export function buildSuggestedRifeExportPath(
  sourcePath: string,
  targetFps: number,
  customOutputDir?: string | null,
): string {
  const clean = (sourcePath || "").trim();
  if (!clean) return "";
  const sep = clean.includes("\\") ? "\\" : "/";
  const lastSep = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  const srcDir = lastSep >= 0 ? clean.slice(0, lastSep) : "";
  const file = lastSep >= 0 ? clean.slice(lastSep + 1) : clean;
  const dotIdx = file.lastIndexOf(".");
  const stem = dotIdx > 0 ? file.slice(0, dotIdx) : file || "clip";
  const outName = `${stem}_LiquidFlow_${targetFps}fps.mp4`;
  const targetDir = (customOutputDir || "").trim().replace(/[\\/]+$/, "");
  if (targetDir) {
    const outSep = targetDir.includes("\\") ? "\\" : sep;
    return `${targetDir}${outSep}${outName}`;
  }
  return srcDir ? `${srcDir}${sep}${outName}` : outName;
}

export function extractFilename(pathStr: string): string {
  const clean = (pathStr || "").trim();
  const idx = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  return idx >= 0 ? clean.slice(idx + 1) : clean || "video.mp4";
}

function normalizePathCompare(p: string): string {
  return (p || "").trim().replace(/\\/g, "/").toLowerCase();
}

let itemsState: RifeExportQueueItem[] = [];
let isQueueOpenState = false;
let selectedItemIdState: string | null = null;
let cachedSnapshot: RifeExportQueueSnapshot | null = null;
let observedSecPerNormalizedMediaSec = 1.25; // Best-guess baseline: 1.25s per 1s of 120fps clip
let workerLoopActive = false;
const cancelledJobIds = new Set<string>();
const listeners = new Set<() => void>();
const etaTrackers = new Map<string, ProgressEtaTracker>();

function estimateQueuedItemSeconds(item: RifeExportQueueItem): number {
  const fpsFactor = Math.max(0.4, item.targetFps / 120);
  if (item.durationSec && item.durationSec > 0) {
    return Math.max(4, Math.round(item.durationSec * fpsFactor * observedSecPerNormalizedMediaSec));
  }
  if (item.fileSizeBytes && item.fileSizeBytes > 0) {
    const mb = item.fileSizeBytes / (1024 * 1024);
    return Math.max(5, Math.round(mb * 0.45 * fpsFactor));
  }
  return Math.max(8, Math.round(14 * fpsFactor));
}

function computeSnapshot(): RifeExportQueueSnapshot {
  let activeCount = 0;
  let queuedCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let cancelledCount = 0;
  let totalRemainingSec = 0;
  let hasAnyPending = false;
  let runningMissingEta = false;

  const updatedItems = itemsState.map((item) => {
    if (item.status === "running") {
      activeCount++;
      hasAnyPending = true;
      if (item.etaSeconds !== null && Number.isFinite(item.etaSeconds)) {
        totalRemainingSec += item.etaSeconds;
      } else {
        runningMissingEta = true;
        totalRemainingSec += estimateQueuedItemSeconds(item);
      }
      return item;
    }
    if (item.status === "queued") {
      queuedCount++;
      hasAnyPending = true;
      const qEta = estimateQueuedItemSeconds(item);
      totalRemainingSec += qEta;
      if (item.etaSeconds !== qEta) {
        return { ...item, etaSeconds: qEta };
      }
      return item;
    }
    if (item.status === "completed") completedCount++;
    else if (item.status === "failed") failedCount++;
    else if (item.status === "cancelled") cancelledCount++;
    return item;
  });

  itemsState = updatedItems;

  return {
    items: itemsState,
    isQueueOpen: isQueueOpenState,
    selectedItemId: selectedItemIdState,
    activeCount,
    queuedCount,
    completedCount,
    failedCount,
    cancelledCount,
    allJobsEtaSeconds: hasAnyPending
      ? runningMissingEta && queuedCount === 0 && totalRemainingSec <= 0
        ? null
        : Math.max(1, Math.round(totalRemainingSec))
      : null,
  };
}

function emitChange(): void {
  cachedSnapshot = computeSnapshot();
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

function getSnapshot(): RifeExportQueueSnapshot {
  if (!cachedSnapshot) {
    cachedSnapshot = computeSnapshot();
  }
  return cachedSnapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function updateItem(id: string, updater: (item: RifeExportQueueItem) => RifeExportQueueItem): void {
  let changed = false;
  itemsState = itemsState.map((it) => {
    if (it.id !== id) return it;
    changed = true;
    return updater(it);
  });
  if (changed) {
    emitChange();
  }
}

async function probeAndHydrateMetadata(id: string, sourcePath: string): Promise<void> {
  if (!isTauriEnvironment() || !sourcePath.trim()) return;
  const info = await probeVideoFileInfo(sourcePath);
  if (!info) return;
  updateItem(id, (it) => ({
    ...it,
    durationSec:
      it.durationSec && it.durationSec > 0
        ? it.durationSec
        : info.durationSec > 0
          ? info.durationSec
          : it.durationSec,
    fileSizeBytes:
      it.fileSizeBytes && it.fileSizeBytes > 0
        ? it.fileSizeBytes
        : info.fileSizeBytes > 0
          ? info.fileSizeBytes
          : it.fileSizeBytes,
    sourceFps:
      it.sourceFps && it.sourceFps > 0
        ? it.sourceFps
        : info.sourceFps > 0
          ? info.sourceFps
          : it.sourceFps,
  }));
}

async function runSingleQueueItem(itemSnapshot: RifeExportQueueItem): Promise<void> {
  const jobId = itemSnapshot.id;
  if (cancelledJobIds.has(jobId)) {
    return;
  }

  const tracker = createProgressEtaTracker(Date.now(), 2);
  etaTrackers.set(jobId, tracker);

  updateItem(jobId, (it) => ({
    ...it,
    status: "running",
    stage: "extract",
    percent: 2,
    framesDone: 0,
    framesTotal: 0,
    genFps: 0,
    message: "Initializing RIFE Vulkan export pipeline...",
    error: null,
    startedAt: Date.now(),
    completedAt: null,
    etaSeconds: it.durationSec && it.durationSec > 0 ? estimateQueuedItemSeconds(it) : null,
  }));

  updateLiquidFlowDiagnosticState({
    exportStatus: `Queue Running (${itemSnapshot.name} · ${itemSnapshot.targetFps} FPS · GPU ${itemSnapshot.gpuIndex})`,
    lastExportPath: itemSnapshot.outputPath || null,
    lastExportError: null,
  });
  reportDiagnostic(
    "INFO",
    "LIQUIDFLOW",
    `[RIFE-QUEUE-START] id=${jobId} name="${itemSnapshot.name}" source="${itemSnapshot.sourcePath}" output="${itemSnapshot.outputPath || "(auto)"}" target=${itemSnapshot.targetFps}fps gpu=${itemSnapshot.gpuIndex}`,
  );

  const normalizedSource = normalizePathCompare(itemSnapshot.sourcePath);
  let lastLoggedStage = "";

  const unlisten = await listenTauriEvent<RifeExportProgressEvent>(
    "rife-export-progress",
    (payload) => {
      if (cancelledJobIds.has(jobId)) return;
      const evtSrc = normalizePathCompare(payload?.sourcePath || "");
      if (evtSrc && evtSrc !== normalizedSource) return;

      const stage = payload?.stage || "extract";
      const pct = Math.max(0, Math.min(100, Math.round(payload?.percent ?? 0)));
      const framesDone = payload?.framesDone ?? 0;
      const framesTotal = payload?.framesTotal ?? 0;
      const genFps = payload?.genFps ?? 0;
      const durationSec =
        typeof payload?.durationSec === "number" && payload.durationSec > 0
          ? payload.durationSec
          : null;
      const sourceFps =
        typeof payload?.sourceFps === "number" && payload.sourceFps > 0
          ? payload.sourceFps
          : null;
      const msg = payload?.message || "Rendering RIFE export...";

      if (stage !== lastLoggedStage) {
        lastLoggedStage = stage;
        reportDiagnostic(
          "INFO",
          "LIQUIDFLOW",
          `[RIFE-EXPORT-STAGE:${stage.toUpperCase()}] ${pct}% — ${msg}`,
        );
      }

      const etaSeconds = updateProgressEtaEstimate(tracker, {
        percent: pct,
        stage,
        framesDone,
        framesTotal,
        genFps,
      });

      // Calibrate global throughput ratio once active job passes 15%
      if (durationSec && durationSec > 1 && pct >= 15 && pct < 98) {
        const elapsedSec = Math.max(1, (Date.now() - tracker.startedAt) / 1000);
        const projectedTotalSec = elapsedSec / (pct / 100);
        const fpsFactor = Math.max(0.4, itemSnapshot.targetFps / 120);
        const sampleRatio = projectedTotalSec / (durationSec * fpsFactor);
        if (Number.isFinite(sampleRatio) && sampleRatio > 0.05 && sampleRatio < 40) {
          observedSecPerNormalizedMediaSec =
            observedSecPerNormalizedMediaSec * 0.7 + sampleRatio * 0.3;
        }
      }

      updateItem(jobId, (it) => {
        if (it.status !== "running") return it;
        return {
          ...it,
          stage,
          percent: pct,
          framesDone,
          framesTotal,
          genFps,
          durationSec: it.durationSec && it.durationSec > 0 ? it.durationSec : durationSec,
          sourceFps: it.sourceFps && it.sourceFps > 0 ? it.sourceFps : sourceFps,
          outputPath: payload?.outputPath || it.outputPath,
          message: msg,
          etaSeconds,
        };
      });
    },
  );

  try {
    const res: RifeExportResult = await invokeExportRifeVideo({
      sourcePath: itemSnapshot.sourcePath,
      outputPath: itemSnapshot.outputPath || null,
      targetFps: itemSnapshot.targetFps,
      gpuIndex: itemSnapshot.gpuIndex,
    });

    if (cancelledJobIds.has(jobId)) {
      updateItem(jobId, (it) => ({
        ...it,
        status: "cancelled",
        stage: "cancelled",
        message: "Export cancelled by user.",
        completedAt: Date.now(),
        etaSeconds: null,
      }));
      return;
    }

    const durForThroughput = itemSnapshot.durationSec;
    if (!res.reusedCache && durForThroughput && durForThroughput > 1 && res.elapsedMs > 500) {
      const fpsFactor = Math.max(0.4, res.targetFps / 120);
      const measuredRatio = (res.elapsedMs / 1000) / (durForThroughput * fpsFactor);
      if (Number.isFinite(measuredRatio) && measuredRatio > 0.05 && measuredRatio < 40) {
        observedSecPerNormalizedMediaSec =
          observedSecPerNormalizedMediaSec * 0.5 + measuredRatio * 0.5;
      }
    }

    updateItem(jobId, (it) => ({
      ...it,
      status: "completed",
      stage: "done",
      percent: 100,
      outputPath: res.outputPath || it.outputPath,
      sourceFps: res.sourceFps || it.sourceFps,
      targetFps: res.targetFps || it.targetFps,
      framesDone: res.framesGenerated || it.framesDone,
      framesTotal: res.framesGenerated || it.framesTotal,
      encoderUsed: res.encoderUsed,
      elapsedMs: res.elapsedMs,
      reusedCache: res.reusedCache,
      message: res.reusedCache
        ? `Complete (${res.targetFps} FPS · reused cache)`
        : `Complete (${res.targetFps} FPS · ${res.encoderUsed})`,
      error: null,
      completedAt: Date.now(),
      etaSeconds: 0,
    }));

    updateLiquidFlowDiagnosticState({
      exportStatus: `Completed (${res.targetFps} FPS · ${res.encoderUsed})`,
      lastExportPath: res.outputPath,
      lastExportError: null,
    });
    reportDiagnostic(
      "SUCCESS",
      "LIQUIDFLOW",
      `[RIFE-EXPORT-DONE] saved="${res.outputPath}" encoder=${res.encoderUsed} frames=${res.framesGenerated} elapsedMs=${res.elapsedMs}`,
    );
  } catch (err: any) {
    const errMsg = err?.message || String(err) || "RIFE video export failed.";
    const wasCancelled = cancelledJobIds.has(jobId) || /cancel/i.test(errMsg);
    updateItem(jobId, (it) => ({
      ...it,
      status: wasCancelled ? "cancelled" : "failed",
      stage: wasCancelled ? "cancelled" : "error",
      message: wasCancelled ? "Export cancelled by user." : errMsg,
      error: wasCancelled ? null : errMsg,
      completedAt: Date.now(),
      etaSeconds: null,
    }));

    updateLiquidFlowDiagnosticState({
      exportStatus: wasCancelled ? "Cancelled" : "Failed",
      lastExportError: wasCancelled ? "Cancelled by user" : errMsg,
    });
    reportDiagnostic(
      wasCancelled ? "INFO" : "WARN",
      "LIQUIDFLOW",
      wasCancelled
        ? `[RIFE-EXPORT-CANCEL] Export cancelled for "${itemSnapshot.name}".`
        : `[RIFE-EXPORT-ERROR] ${errMsg}`,
    );
  } finally {
    etaTrackers.delete(jobId);
    unlisten();
  }
}

async function processQueueLoop(): Promise<void> {
  if (workerLoopActive) return;
  workerLoopActive = true;
  try {
    while (true) {
      const nextItem = itemsState.find((it) => it.status === "queued");
      if (!nextItem) break;
      await runSingleQueueItem(nextItem);
    }
  } finally {
    workerLoopActive = false;
  }
}

export const rifeExportQueue = {
  getSnapshot,
  subscribe,

  openQueue(selectItemId?: string | null) {
    isQueueOpenState = true;
    if (selectItemId !== undefined) {
      selectedItemIdState = selectItemId;
    } else if (!selectedItemIdState && itemsState.length > 0) {
      const running = itemsState.find((i) => i.status === "running");
      selectedItemIdState = running?.id ?? itemsState[0]?.id ?? null;
    }
    emitChange();
  },

  closeQueue() {
    isQueueOpenState = false;
    emitChange();
  },

  selectItem(id: string | null) {
    selectedItemIdState = id;
    emitChange();
  },

  enqueueItems(
    inputs: EnqueueRifeExportInput[],
    options?: { openQueue?: boolean },
  ): RifeExportQueueItem[] {
    const added: RifeExportQueueItem[] = [];
    const now = Date.now();

    for (const raw of inputs) {
      const sourcePath = (raw.sourcePath || "").trim();
      if (!sourcePath) continue;
      const targetFps = clampCustomFps(raw.targetFps, 120);
      const gpuIndex = clampGpuIndex(raw.gpuIndex, 0);
      const resolvedOutput =
        (raw.outputPath || "").trim() ||
        buildSuggestedRifeExportPath(sourcePath, targetFps);

      // If identical active/queued job already exists, reuse it rather than duplicating
      const existing = itemsState.find(
        (it) =>
          (it.status === "queued" || it.status === "running") &&
          normalizePathCompare(it.sourcePath) === normalizePathCompare(sourcePath) &&
          normalizePathCompare(it.outputPath) === normalizePathCompare(resolvedOutput) &&
          it.targetFps === targetFps &&
          it.gpuIndex === gpuIndex,
      );
      if (existing) {
        added.push(existing);
        continue;
      }

      const id = `rife_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const name = (raw.name || "").trim() || extractFilename(sourcePath);
      const durationSec =
        typeof raw.durationSec === "number" && Number.isFinite(raw.durationSec) && raw.durationSec > 0
          ? raw.durationSec
          : null;
      const fileSizeBytes =
        typeof raw.fileSizeBytes === "number" && Number.isFinite(raw.fileSizeBytes) && raw.fileSizeBytes > 0
          ? raw.fileSizeBytes
          : null;
      const sourceFps =
        typeof raw.sourceFps === "number" && Number.isFinite(raw.sourceFps) && raw.sourceFps > 0
          ? raw.sourceFps
          : null;

      const item: RifeExportQueueItem = {
        id,
        name,
        sourcePath,
        outputPath: resolvedOutput,
        targetFps,
        gpuIndex,
        durationSec,
        fileSizeBytes,
        sourceFps,
        status: "queued",
        stage: "queued",
        percent: 0,
        framesDone: 0,
        framesTotal: 0,
        genFps: 0,
        message: "Waiting in LiquidFlow Export Queue...",
        error: null,
        encoderUsed: null,
        elapsedMs: null,
        reusedCache: false,
        createdAt: now,
        startedAt: null,
        completedAt: null,
        etaSeconds: null,
      };
      item.etaSeconds = estimateQueuedItemSeconds(item);
      itemsState = [...itemsState, item];
      added.push(item);

      if (!durationSec || !fileSizeBytes) {
        void probeAndHydrateMetadata(id, sourcePath);
      }
    }

    if (added.length > 0) {
      if (!selectedItemIdState) {
        selectedItemIdState = added[0].id;
      }
      reportDiagnostic(
        "INFO",
        "LIQUIDFLOW",
        `[RIFE-QUEUE-ADD] Enqueued ${added.length} export job(s). Total queue items: ${itemsState.length}.`,
      );
    }

    if (options?.openQueue) {
      isQueueOpenState = true;
      if (added[0]) {
        selectedItemIdState = added[0].id;
      }
    }

    emitChange();
    void processQueueLoop();
    return added;
  },

  cancelItem(id: string) {
    const target = itemsState.find((it) => it.id === id);
    if (!target) return;

    if (target.status === "queued") {
      cancelledJobIds.add(id);
      updateItem(id, (it) => ({
        ...it,
        status: "cancelled",
        stage: "cancelled",
        message: "Cancelled before starting.",
        completedAt: Date.now(),
        etaSeconds: null,
      }));
      reportDiagnostic("INFO", "LIQUIDFLOW", `[RIFE-QUEUE-CANCEL] Removed queued job "${target.name}".`);
      return;
    }

    if (target.status === "running") {
      cancelledJobIds.add(id);
      updateItem(id, (it) => ({
        ...it,
        status: "cancelled",
        stage: "cancelled",
        message: "Export cancelled by user.",
        completedAt: Date.now(),
        etaSeconds: null,
      }));
      void invokeCancelRifeExportJob();
      updateLiquidFlowDiagnosticState({
        exportStatus: "Cancelled",
        lastExportError: "Cancelled by user",
      });
      reportDiagnostic("INFO", "LIQUIDFLOW", `[RIFE-EXPORT-CANCEL] Cancelled active job "${target.name}".`);
    }
  },

  cancelAllActive() {
    let cancelledRunning = false;
    itemsState = itemsState.map((it) => {
      if (it.status === "queued" || it.status === "running") {
        cancelledJobIds.add(it.id);
        if (it.status === "running") cancelledRunning = true;
        return {
          ...it,
          status: "cancelled",
          stage: "cancelled",
          message: "Export cancelled by user.",
          completedAt: Date.now(),
          etaSeconds: null,
        };
      }
      return it;
    });
    if (cancelledRunning) {
      void invokeCancelRifeExportJob();
    }
    reportDiagnostic("INFO", "LIQUIDFLOW", "[RIFE-QUEUE-CANCEL-ALL] Cancelled all active/queued jobs.");
    emitChange();
  },

  retryItem(id: string) {
    const target = itemsState.find((it) => it.id === id);
    if (!target || (target.status !== "failed" && target.status !== "cancelled")) return;
    cancelledJobIds.delete(id);
    updateItem(id, (it) => ({
      ...it,
      status: "queued",
      stage: "queued",
      percent: 0,
      framesDone: 0,
      framesTotal: 0,
      genFps: 0,
      error: null,
      encoderUsed: null,
      elapsedMs: null,
      startedAt: null,
      completedAt: null,
      message: "Re-queued in LiquidFlow Export Queue...",
      etaSeconds: estimateQueuedItemSeconds(it),
    }));
    void processQueueLoop();
  },

  removeItem(id: string) {
    const target = itemsState.find((it) => it.id === id);
    if (!target) return;
    if (target.status === "running") {
      cancelledJobIds.add(id);
      void invokeCancelRifeExportJob();
    }
    itemsState = itemsState.filter((it) => it.id !== id);
    if (selectedItemIdState === id) {
      selectedItemIdState = itemsState[0]?.id ?? null;
    }
    emitChange();
  },

  clearCompleted() {
    itemsState = itemsState.filter(
      (it) => it.status === "running" || it.status === "queued",
    );
    if (selectedItemIdState && !itemsState.some((it) => it.id === selectedItemIdState)) {
      selectedItemIdState = itemsState[0]?.id ?? null;
    }
    emitChange();
  },
};

export function useRifeExportQueue(): RifeExportQueueSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
