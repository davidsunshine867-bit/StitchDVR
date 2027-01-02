// Stitch DVR Central Diagnostics and Fail-Safe Telemetry Engine
// Captures system errors, jump telemetry, UI click-to-paint latency, browser Long Tasks,
// React render durations, background queue/cache snapshots, and playback diagnostics.
import {
  safeLocalStorage,
  safeCopyToClipboard,
  getRuntimeResourceSnapshot,
  registerPerfSpanObserver,
} from "./utils";
import { getCurrentDisplayVersion } from "./config/version";
import {
  detectRuntimeEnvironment,
  getCachedOsPowerThrottlingProbe,
  getCachedPlaybackPowerPriorityStatus,
  getCachedPerformanceCapabilities,
  getEffectiveTargetFps,
  getLiquidFlowDiagnosticSnapshot,
  getPerformanceSettings,
  getStoredDetectedRefreshRateHz,
  getTargetFpsLabel,
} from "./performanceSettings";
import { formatEtaDuration, rifeExportQueue } from "./rifeExportQueue";
import { getBookmarkDiagnosticsSummary } from "./bookmarksUtils";
import {
  HIGH_PRIORITY_DIAG_CHANGED_EVENT,
  enqueueRollingLogLine,
  initRollingDiagnostics,
  isDiagnosticsHighPriority,
  notifyRollingLogLimitsChanged,
  registerMaxFileBytesGetter,
} from "./diagRollingLog";
import { isTauriDesktop } from "./platformFs";

export type DiagnosticLevel = "INFO" | "WARN" | "ERROR" | "SUCCESS";

export type DiagnosticSubsystem =
  | "JUMP"
  | "PLAYER"
  | "SEARCH"
  | "ALBUM"
  | "TIMELINE"
  | "ENGINE"
  | "GLOBAL"
  | "ADVANCED"
  | "TRANSITION"
  | "BUFFER"
  | "PHOTO"
  | "SEEK"
  | "STREAM"
  | "WEBGL"
  | "PERF"
  | "UI"
  | "CACHE"
  | "LIQUIDFLOW";

export interface DiagnosticEvent {
  id: string;
  timestamp: number;
  timeStr: string;
  level: DiagnosticLevel;
  subsystem: DiagnosticSubsystem;
  message: string;
  data?: any;
}

export interface AppInspectorContext {
  version?: string;
  viewMode?: string;
  activeAlbum?: string | null;
  totalVideos?: number;
  allAlbumVideosCount?: number;
  albumVideosCacheCount?: number;
  albumVideosCacheTotalItems?: number;
  corruptFilesCount?: number;
  editedVideosCount?: number;
  isScanningDirs?: boolean;
  backgroundRunning?: boolean;
  backgroundMessage?: string;
  timeRange?: { start: number; end: number } | null;
  currentTimestamp?: number;
  activeVideoId?: string | null;
  searchQuery?: string;
  isTimelineFiltered?: boolean;
  isAppFullscreen?: boolean;
  isFullscreenPriorityActive?: boolean;
  scrubBarMode?: string | null;
}

export interface PlayerPlaybackDiagnosticsSnapshot {
  activeVideoIndex: number;
  activeClipName: string | null;
  activeClipId: string | null;
  isPlaying: boolean;
  isAnyFullscreen: boolean;
  isFullscreenPriorityActive: boolean;
  scrubBarMode: string;
  shouldAutoHideControls: boolean;
  shouldHideCursor: boolean;
  wakeLockActive: boolean;
  stallCountSession: number;
  stallRecoveryCountSession: number;
  lastStallSummary: string | null;
  slowdownCountSession?: number;
  dropBurstCountSession?: number;
  lastAnomalySummary?: string | null;
  compositorKeepaliveActive?: boolean;
  compositorKeepaliveType?: string | null;
  compositorKeepaliveFlips?: number;
  earlyDroopWakeups?: number;
  hardReloadsSuppressed?: number;
  hardReloadsExecuted?: number;
  controlsHiddenForMs?: number;
  cursorHiddenForMs?: number;
  lastMouseMoveAgoMs?: number;
  lastTransitionSummary?: string | null;
  expectedVideoFps?: number | null;
  viewportSize?: { w: number; h: number; dpr: number; outerW?: number; outerH?: number } | null;
  displayEnv?: {
    screenW: number;
    screenH: number;
    colorDepth: number;
    isExtended: boolean | null;
    hdrDynamicRangeHigh: boolean;
    colorGamutP3: boolean;
    prefersReducedMotion: boolean;
  } | null;
  loopContext?: {
    isRepeatingActiveVideo: boolean;
    nativeLoopActive: boolean;
    zoomPlaybackMode: string;
    forceContinuousPlay: boolean;
    hasFlagTrim: boolean;
    isNonStitchedMode: boolean;
    autoplayDelaySec: number;
  } | null;
  webglPresenter?: {
    active: boolean;
    passthroughOnly: boolean;
    surfaceBypassed: boolean;
    forceNativeBypassed?: boolean;
    bypassReason: string | null;
    texUploads: number;
    vfcUploads?: number;
    rafFallbackUploads?: number;
    uploadFps?: number | null;
    uploadP50Ms?: number | null;
    uploadP95Ms?: number | null;
    uploadMaxMs?: number | null;
    uploadSampleCount?: number;
    vfcCallbacks: number;
    rafDraws: number;
    passthroughDraws?: number;
    heartbeatDraws?: number;
    skippedNeutralReturns?: number;
    texSubImageUsed?: boolean;
    unpackFlipY?: boolean;
    passthroughBackoff?: boolean;
    canvasW?: number;
    canvasH?: number;
    contextLostCount: number;
    contextRestoredCount?: number;
    lastUploadAgoMs: number | null;
    lastDrawAgoMs?: number | null;
    lastDrawSource?: string | null;
  } | null;
  vfcFrameStats?: {
    sampleCount: number;
    avgProcMs: number | null;
    maxProcMs: number | null;
    avgPresentDeltaMs: number | null;
    maxPresentDeltaMs: number | null;
    avgIntervalMs: number | null;
    maxIntervalMs: number | null;
    recentSamples: string[];
  } | null;
  liveMetrics?: {
    rafFps: number;
    rafMaxGapMs: number;
    vfcFps: number | null;
    vfcMaxGapMs: number | null;
    decodedFps: number | null;
    droppedPerSec: number | null;
    corruptedPerSec?: number | null;
    playbackSpeedRatio: number | null;
  } | null;
  recentRootCauseSlice?: string[];
  video1: {
    videoId: string | null;
    currentTime: number | null;
    duration: number | null;
    paused: boolean | null;
    readyState: number | null;
    networkState: number | null;
    bufferedAheadSec: number | null;
    bufferedRanges: string | null;
    totalFrames: number | null;
    droppedFrames: number | null;
    corruptedFrames?: number | null;
    playbackRate: number | null;
    videoWidth?: number | null;
    videoHeight?: number | null;
    muted?: boolean | null;
    volume?: number | null;
    srcProtocol?: string | null;
    srcUrlSafe?: string | null;
    mediaErrorCode?: number | null;
    mediaErrorMessage?: string | null;
    loop?: boolean | null;
    seeking?: boolean | null;
    ended?: boolean | null;
  } | null;
  video2: {
    videoId: string | null;
    currentTime: number | null;
    duration: number | null;
    paused: boolean | null;
    readyState: number | null;
    networkState: number | null;
    bufferedAheadSec: number | null;
    bufferedRanges: string | null;
    totalFrames: number | null;
    droppedFrames: number | null;
    corruptedFrames?: number | null;
    playbackRate: number | null;
    videoWidth?: number | null;
    videoHeight?: number | null;
    muted?: boolean | null;
    volume?: number | null;
    srcProtocol?: string | null;
    srcUrlSafe?: string | null;
    mediaErrorCode?: number | null;
    mediaErrorMessage?: string | null;
    loop?: boolean | null;
    seeking?: boolean | null;
    ended?: boolean | null;
  } | null;
  youtubeState?: {
    isYouTubeVideo: boolean;
    youtubeVideoId: string | null;
    resolving: boolean;
    error: string | null;
    companionAudioActive: boolean;
    hasAttachedProxy: boolean;
    hasAttachedAudioProxy: boolean;
    hasCachedPath: boolean;
  } | null;
}

export interface YouTubeDiagnosticsProviderPayload {
  backendSnapshot: {
    status: {
      available: boolean;
      binaryPath: string | null;
      version: string | null;
      proxyPort: number | null;
      cacheDir: string | null;
      error?: string | null;
    };
    activeProxyTargets: number;
    totalProxyRequests: number;
    recentEvents: Array<{
      timestampMs: number;
      stage: string;
      videoId: string | null;
      ok: boolean;
      message: string;
    }>;
  } | null;
  settings?: {
    defaultMaxResolution: number;
    defaultCacheResolution?: number;
    preferCachedLocal: boolean;
    autoPrefetchNext: boolean;
    sponsorBlockEnabled: boolean;
  } | null;
}

interface ActivitySpan {
  perfTs: number;
  timeStr: string;
  subsystem: string;
  detail: string;
  durationMs?: number;
}

interface LongTaskRecord {
  perfTs: number;
  timeStr: string;
  durationMs: number;
  name: string;
  attribution: string;
}

interface SlowClickRecord {
  timeStr: string;
  target: string;
  viewMode: string;
  paintMs: number;
  rafMs: number;
  longTaskCount: number;
  blockingLongTaskMs: number;
  processesInBetween: string[];
}

const MAX_LOGS = 300;
const diagnosticLogs: DiagnosticEvent[] = [];

// Advanced Diagnostics Stream (High-frequency playback & UI performance tracing with memory limit)
let advancedDiagEnabled = safeLocalStorage.getItem("stitch_dvr_advanced_diag_enabled") === "true";
let advancedDiagMaxBytes = parseInt(safeLocalStorage.getItem("stitch_dvr_advanced_diag_max_bytes") || "1048576", 10);
if (isNaN(advancedDiagMaxBytes) || advancedDiagMaxBytes < 102400) {
  advancedDiagMaxBytes = 1048576;
}
registerMaxFileBytesGetter(() => advancedDiagMaxBytes);

const advancedDiagnosticLogs: DiagnosticEvent[] = [];
const advancedDiagnosticSizes: number[] = [];
let advancedDiagCurrentBytes = 0;
let advancedDiagAutoStopped = false;

// Live activity & Long Task ring buffers for explaining what ran between a click and paint
const MAX_ACTIVITY_RING = 160;
const recentActivityRing: ActivitySpan[] = [];
const MAX_LONGTASK_RING = 80;
const recentLongTasks: LongTaskRecord[] = [];
const MAX_CLICK_HISTORY = 30;
const recentClickBenchmarks: SlowClickRecord[] = [];

let appInspectorProvider: (() => AppInspectorContext) | null = null;
let playerPlaybackDiagProvider: (() => PlayerPlaybackDiagnosticsSnapshot) | null = null;
let youtubeDiagProvider: (() => YouTubeDiagnosticsProviderPayload) | null = null;
let interactionTracersInstalled = false;

function formatClockTime(d: Date = new Date()): string {
  return (
    d.toLocaleTimeString([], {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }) +
    "." +
    String(d.getMilliseconds()).padStart(3, "0")
  );
}

export function registerAppPerformanceInspector(provider: (() => AppInspectorContext) | null): void {
  appInspectorProvider = provider;
}

export function registerPlayerPlaybackDiagnosticsProvider(
  provider: (() => PlayerPlaybackDiagnosticsSnapshot) | null,
): void {
  playerPlaybackDiagProvider = provider;
}

export function registerYouTubeDiagnosticsProvider(
  provider: (() => YouTubeDiagnosticsProviderPayload) | null,
): void {
  youtubeDiagProvider = provider;
}

export function recordSubsystemActivity(subsystem: string, detail: string, durationMs?: number): void {
  const entry: ActivitySpan = {
    perfTs: typeof performance !== "undefined" ? performance.now() : Date.now(),
    timeStr: formatClockTime(),
    subsystem,
    detail,
    durationMs,
  };
  recentActivityRing.push(entry);
  if (recentActivityRing.length > MAX_ACTIVITY_RING) {
    recentActivityRing.shift();
  }
}

function getDomAndMemorySnapshot() {
  if (typeof document === "undefined") {
    return {
      domNodes: 0,
      videoElements: 0,
      imgElements: 0,
      canvasElements: 0,
      jsHeapUsedMB: null as number | null,
      jsHeapTotalMB: null as number | null,
      jsHeapLimitMB: null as number | null,
    };
  }
  const domNodes = document.getElementsByTagName("*").length;
  const videoElements = document.getElementsByTagName("video").length;
  const imgElements = document.getElementsByTagName("img").length;
  const canvasElements = document.getElementsByTagName("canvas").length;

  const perfMem = (performance as any)?.memory;
  const jsHeapUsedMB = perfMem?.usedJSHeapSize
    ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
    : null;
  const jsHeapTotalMB = perfMem?.totalJSHeapSize
    ? Math.round((perfMem.totalJSHeapSize / (1024 * 1024)) * 10) / 10
    : null;
  const jsHeapLimitMB = perfMem?.jsHeapSizeLimit
    ? Math.round((perfMem.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10
    : null;

  return {
    domNodes,
    videoElements,
    imgElements,
    canvasElements,
    jsHeapUsedMB,
    jsHeapTotalMB,
    jsHeapLimitMB,
  };
}

export function getFullSystemPerfSnapshot(appContextOverride?: AppInspectorContext) {
  const inspectorCtx = appInspectorProvider ? appInspectorProvider() : {};
  const ctx: AppInspectorContext = { ...inspectorCtx, ...(appContextOverride || {}) };
  const resources = getRuntimeResourceSnapshot();
  const domMem = getDomAndMemorySnapshot();

  return {
    app: ctx,
    resources,
    domMem,
    recentLongTasksCount: recentLongTasks.length,
    recentClicksCount: recentClickBenchmarks.length,
  };
}

function describeTargetElement(el: EventTarget | null): string {
  if (!el || !(el instanceof HTMLElement)) return "window/non-element";
  const explicitLabel = el.getAttribute("data-diag-label");
  if (explicitLabel) return explicitLabel;

  const clickable = (el.closest("button, a, [role='button'], [role='tab'], input, select, label") as HTMLElement) || el;
  const tag = clickable.tagName.toLowerCase();
  const idPart = clickable.id ? `#${clickable.id}` : "";
  const aria = clickable.getAttribute("aria-label") || clickable.getAttribute("title") || "";
  const rawText = (clickable.innerText || clickable.textContent || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);

  const label = aria || rawText;
  return label ? `${tag}${idPart} ("${label}")` : `${tag}${idPart}`;
}

const renderBurstTracker = new Map<string, { windowStart: number; count: number; lastAlertAt: number }>();

export function onReactProfileRender(
  id: string,
  phase: "mount" | "update" | "nested-update",
  actualDuration: number,
  baseDuration: number,
): void {
  const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
  const actMs = Math.round(actualDuration * 10) / 10;
  const baseMs = Math.round(baseDuration * 10) / 10;

  // Detect React render loops regardless of individual commit duration
  const burst = renderBurstTracker.get(id);
  if (!burst || nowPerf - burst.windowStart > 500) {
    renderBurstTracker.set(id, { windowStart: nowPerf, count: 1, lastAlertAt: burst?.lastAlertAt ?? 0 });
  } else {
    burst.count += 1;
    if (burst.count >= 25 && nowPerf - burst.lastAlertAt > 2500) {
      burst.lastAlertAt = nowPerf;
      const snap = getFullSystemPerfSnapshot();
      reportDiagnostic(
        "ERROR",
        "PERF",
        `[RENDER-LOOP] <${id}> (${phase}) rendered ${burst.count}x within ${Math.round(nowPerf - burst.windowStart)}ms (last=${actMs}ms, view=${snap.app.viewMode || "?"})`,
        {
          component: id,
          phase,
          rendersInWindow: burst.count,
          lastDurationMs: actMs,
          domNodes: snap.domMem.domNodes,
          heapUsedMB: snap.domMem.jsHeapUsedMB,
          viewMode: snap.app.viewMode,
        },
      );
    }
  }

  const highPrio = isDiagnosticsHighPriority();
  if (actMs < (highPrio ? 4 : 6)) return;

  recordSubsystemActivity("REACT", `${id} [${phase}] commit ${actMs}ms (base ${baseMs}ms)`, actMs);

  if (advancedDiagEnabled && !advancedDiagAutoStopped && actMs >= (highPrio ? 8 : 12)) {
    reportAdvancedDiagnostic(
      actMs >= 50 ? "WARN" : "INFO",
      "PERF",
      `[RENDER] <${id}> (${phase}) took ${actMs}ms (unmemoized base ${baseMs}ms)`,
      { component: id, phase, actualDurationMs: actMs, baseDurationMs: baseMs },
    );
  } else if (actMs >= 150) {
    reportDiagnostic(
      "WARN",
      "PERF",
      `Slow React render <${id}> (${phase}) blocked UI for ${actMs}ms`,
      { component: id, phase, actualDurationMs: actMs, baseDurationMs: baseMs },
    );
  }
}

export function installPerformanceDiagnostics(): void {
  if (interactionTracersInstalled || typeof window === "undefined") return;
  interactionTracersInstalled = true;

  // Hook utils background spans into recentActivityRing & Advanced stream
  registerPerfSpanObserver((subsystem, detail, durationMs) => {
    recordSubsystemActivity(subsystem, detail, durationMs);
    if (advancedDiagEnabled && !advancedDiagAutoStopped && (durationMs === undefined || durationMs >= 20)) {
      reportAdvancedDiagnostic(
        durationMs && durationMs >= 100 ? "WARN" : "INFO",
        subsystem === "CACHE" ? "CACHE" : "ENGINE",
        durationMs !== undefined ? `${detail} (${durationMs}ms)` : detail,
        durationMs !== undefined ? { durationMs } : undefined,
      );
    }
  });

  // 1. Browser Long Task Observer (captures main-thread blocks > 50ms natively)
  if (typeof PerformanceObserver !== "undefined") {
    try {
      const longTaskObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const dur = Math.round(entry.duration);
          if (dur < 20) continue;
          const attrList = (entry as any).attribution as Array<any> | undefined;
          const attribution =
            attrList && attrList.length > 0
              ? attrList.map((a) => `${a.name || "script"}:${a.containerName || a.containerSrc || "main"}`).join(", ")
              : "main-thread";

          const rec: LongTaskRecord = {
            perfTs: entry.startTime,
            timeStr: formatClockTime(),
            durationMs: dur,
            name: entry.name || "self",
            attribution,
          };
          recentLongTasks.push(rec);
          if (recentLongTasks.length > MAX_LONGTASK_RING) {
            recentLongTasks.shift();
          }

          recordSubsystemActivity("LONGTASK", `Main-thread LongTask (${attribution})`, dur);

          if (advancedDiagEnabled && !advancedDiagAutoStopped) {
            reportAdvancedDiagnostic(
              dur >= 100 ? "WARN" : "INFO",
              "PERF",
              `[LONGTASK] Main thread blocked for ${dur}ms (${attribution})`,
              { durationMs: dur, startTime: Math.round(entry.startTime), attribution },
            );
          } else if (dur >= 180) {
            reportDiagnostic(
              "WARN",
              "PERF",
              `Main-thread freeze detected: ${dur}ms LongTask (${attribution})`,
              { durationMs: dur, attribution },
            );
          }
        }
      });
      longTaskObs.observe({ entryTypes: ["longtask"] });
    } catch {
      // PerformanceObserver('longtask') not supported in all webviews
    }
  }

  // 2. Automatic Click / Menu-Open Latency Tracer
  // Measures pointerdown -> microtask -> rAF -> post-paint rAF and lists all processes in between
  let lastClickPerfTs = 0;
  const handleUserActionCapture = (ev: MouseEvent | PointerEvent) => {
    const startPerf = performance.now();
    // Dedupe paired pointerdown + click within 25ms when pointerdown already started a trace
    if (ev.type === "click" && startPerf - lastClickPerfTs < 25) return;
    if (ev.type === "pointerdown") {
      lastClickPerfTs = startPerf;
    }

    const targetLabel = describeTargetElement(ev.target);
    const appCtxBefore = appInspectorProvider ? appInspectorProvider() : {};
    const viewBefore = appCtxBefore.viewMode || "unknown";
    const resBefore = getRuntimeResourceSnapshot();
    const domBefore = getDomAndMemorySnapshot();
    const eventTimeStr = formatClockTime();

    let microtaskMs = 0;
    let rafMs = 0;

    Promise.resolve().then(() => {
      microtaskMs = Math.round((performance.now() - startPerf) * 10) / 10;
    });

    requestAnimationFrame(() => {
      rafMs = Math.round((performance.now() - startPerf) * 10) / 10;
      requestAnimationFrame(() => {
        const endPerf = performance.now();
        const paintMs = Math.round((endPerf - startPerf) * 10) / 10;
        const appCtxAfter = appInspectorProvider ? appInspectorProvider() : {};
        const viewAfter = appCtxAfter.viewMode || viewBefore;
        const resAfter = getRuntimeResourceSnapshot();
        const domAfter = getDomAndMemorySnapshot();

        // Gather processes / LongTasks / React renders / Background tasks that ran between click and paint
        const processesInBetween: string[] = [];
        for (let i = 0; i < recentActivityRing.length; i++) {
          const item = recentActivityRing[i];
          if (item.perfTs >= startPerf - 2 && item.perfTs <= endPerf + 2) {
            const offsetMs = Math.max(0, Math.round(item.perfTs - startPerf));
            const durPart = item.durationMs !== undefined ? ` [${item.durationMs}ms]` : "";
            processesInBetween.push(`+${offsetMs}ms [${item.subsystem}] ${item.detail}${durPart}`);
          }
        }

        const overlappingLongTasks = recentLongTasks.filter(
          (lt) => lt.perfTs + lt.durationMs >= startPerf && lt.perfTs <= endPerf,
        );
        const blockingLongTaskMs = overlappingLongTasks.reduce((sum, lt) => sum + lt.durationMs, 0);

        const clickSummary: SlowClickRecord = {
          timeStr: eventTimeStr,
          target: targetLabel,
          viewMode: viewBefore === viewAfter ? viewAfter : `${viewBefore} -> ${viewAfter}`,
          paintMs,
          rafMs,
          longTaskCount: overlappingLongTasks.length,
          blockingLongTaskMs,
          processesInBetween: processesInBetween.slice(0, 25),
        };
        recentClickBenchmarks.unshift(clickSummary);
        if (recentClickBenchmarks.length > MAX_CLICK_HISTORY) {
          recentClickBenchmarks.pop();
        }

        const shouldLogAdvanced = advancedDiagEnabled && !advancedDiagAutoStopped;
        const isSlow = paintMs >= 100 || blockingLongTaskMs >= 80;

        if (shouldLogAdvanced) {
          const payload = {
            target: targetLabel,
            view: clickSummary.viewMode,
            timingsMs: {
              microtask: microtaskMs,
              nextFrame: rafMs,
              paintComplete: paintMs,
              longTasksTotal: blockingLongTaskMs,
            },
            domDelta: {
              nodesBefore: domBefore.domNodes,
              nodesAfter: domAfter.domNodes,
              diff: domAfter.domNodes - domBefore.domNodes,
              videosAfter: domAfter.videoElements,
              imgsAfter: domAfter.imgElements,
              heapUsedMB: domAfter.jsHeapUsedMB,
            },
            queuesAfter: {
              videoThumbQueue: resAfter.videoThumbQueueLen,
              photoThumbQueue: resAfter.photoThumbQueueLen,
              filmstripQueue: resAfter.filmstripQueueLen,
              activeDecoders: resAfter.activeVideoThumbDecoders + resAfter.activePhotoThumbDecoders + resAfter.activeFilmstripWorkers,
              paused: resAfter.isBackgroundPaused,
            },
            cachesDelta: {
              thumbs: `${resBefore.thumbnailCacheSize} -> ${resAfter.thumbnailCacheSize}`,
              filmstrips: `${resBefore.filmstripCacheSize} -> ${resAfter.filmstripCacheSize}`,
              albumCacheItems: appCtxAfter.albumVideosCacheTotalItems ?? 0,
            },
            processesInBetween,
            longTasksInWindow: overlappingLongTasks.map((lt) => `${lt.durationMs}ms (${lt.attribution})`),
          };

          reportAdvancedDiagnostic(
            paintMs >= 180 ? "WARN" : "INFO",
            "UI",
            `[CLICK -> PAINT] ${targetLabel} in [${clickSummary.viewMode}] took ${paintMs}ms (rAF=${rafMs}ms, inBetween=${processesInBetween.length}, longTasks=${overlappingLongTasks.length}/${blockingLongTaskMs}ms)`,
            payload,
          );
        } else if (isSlow) {
          reportDiagnostic(
            paintMs >= 250 ? "WARN" : "INFO",
            "PERF",
            `Slow UI response: click on ${targetLabel} in [${clickSummary.viewMode}] took ${paintMs}ms to paint (longTasks=${blockingLongTaskMs}ms, processes=${processesInBetween.length})`,
            {
              target: targetLabel,
              view: clickSummary.viewMode,
              paintMs,
              rafMs,
              domNodes: domAfter.domNodes,
              albumCacheItems: appCtxAfter.albumVideosCacheTotalItems ?? 0,
              queues: {
                videoThumbs: resAfter.videoThumbQueueLen,
                photoThumbs: resAfter.photoThumbQueueLen,
                filmstrips: resAfter.filmstripQueueLen,
              },
              processesInBetween: processesInBetween.slice(0, 12),
            },
          );
        }
      });
    });
  };

  window.addEventListener("pointerdown", handleUserActionCapture, { capture: true, passive: true });
  window.addEventListener("click", handleUserActionCapture, { capture: true, passive: true });
}

/** The desktop app reports a frozen window, or slow background work, once it is over. */
async function listenForNativeStalls(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    await listen<{ source: string; durationMs: number }>("stitch-native-stall", ({ payload }) => {
      const seconds = (payload.durationMs / 1000).toFixed(1);
      reportDiagnostic(
        "WARN",
        "PERF",
        payload.source === "window"
          ? `[WINDOW-STALL] The app window stopped responding for ${seconds}s. No video or photo can load during that time.`
          : `[SLOW-NATIVE] Background task "${payload.source}" took ${seconds}s.`,
        payload,
      );
    });
  } catch {
    // Diagnostics only.
  }
}

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
function syncHighPriorityHeartbeat(): void {
  if (typeof window === "undefined") return;
  const active = isDiagnosticsHighPriority();
  if (!active) {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    return;
  }
  if (heartbeatTimer !== null) return;
  let lastTick = performance.now();
  let lastAliveEmit = lastTick;
  heartbeatTimer = setInterval(() => {
    const now = performance.now();
    const driftMs = Math.round(now - lastTick - 400);
    lastTick = now;
    if (driftMs >= 350) {
      const snap = getFullSystemPerfSnapshot();
      const recent = recentActivityRing.slice(-6).map((a) => `[${a.subsystem}] ${a.detail}`);
      enqueueRollingLogLine(
        `[${new Date().toISOString()}] [${formatClockTime()}] [WARN   ] [PERF      ] [MAIN-THREAD-STALL] Event loop stalled ${driftMs + 400}ms | view=${snap.app.viewMode || "?"} dom=${snap.domMem.domNodes} heapMB=${snap.domMem.jsHeapUsedMB ?? "?"} | recent=${JSON.stringify(recent)}`,
        true,
      );
      lastAliveEmit = now;
      return;
    }
    if (now - lastAliveEmit >= 10000) {
      lastAliveEmit = now;
      const snap = getFullSystemPerfSnapshot();
      enqueueRollingLogLine(
        `[${new Date().toISOString()}] [${formatClockTime()}] [INFO   ] [SYSTEM    ] [HEARTBEAT] view=${snap.app.viewMode || "?"} dom=${snap.domMem.domNodes} heapMB=${snap.domMem.jsHeapUsedMB ?? "?"} queues=v:${snap.resources.videoThumbQueueLen}/p:${snap.resources.photoThumbQueueLen}/f:${snap.resources.filmstripQueueLen}`,
        true,
      );
    }
  }, 400);
}

// Low-overhead high-memory warning watcher (logs only if JS heap approaches WebView2 OOM limits)
const HEAP_WARN_INTERVAL_MS = 60_000;
const HEAP_WARN_COOLDOWN_MS = 5 * 60_000;
const HEAP_WARN_MIN_MB = 1500;
const HEAP_WARN_RATIO = 0.75;
let lastHeapWarnAt = 0;

function startMemoryPressureWatcher(): void {
  if (typeof window === "undefined") return;
  window.setInterval(() => {
    const perfMem = (performance as { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } })?.memory;
    const usedBytes = perfMem?.usedJSHeapSize ?? 0;
    const limitBytes = perfMem?.jsHeapSizeLimit ?? 0;
    if (!usedBytes) return;
    const usedMB = usedBytes / (1024 * 1024);
    const ratio = limitBytes > 0 ? usedBytes / limitBytes : 0;
    if (usedMB < HEAP_WARN_MIN_MB && ratio < HEAP_WARN_RATIO) return;
    const now = Date.now();
    if (now - lastHeapWarnAt < HEAP_WARN_COOLDOWN_MS) return;
    lastHeapWarnAt = now;
    const snap = getFullSystemPerfSnapshot();
    reportDiagnostic(
      "WARN",
      "PERF",
      `[MEMORY-HIGH] JS heap reached ${Math.round(usedMB)} MB${limitBytes > 0 ? ` (${Math.round(ratio * 100)}% of ${Math.round(limitBytes / (1024 * 1024))} MB limit)` : ""} in [${snap.app.viewMode || "?"}]`,
      {
        heapUsedMB: snap.domMem.jsHeapUsedMB,
        heapLimitMB: snap.domMem.jsHeapLimitMB,
        domNodes: snap.domMem.domNodes,
        videos: snap.domMem.videoElements,
        imgs: snap.domMem.imgElements,
        canvases: snap.domMem.canvasElements,
        thumbs: snap.resources.thumbnailCacheSize,
        filmstrips: snap.resources.filmstripCacheSize,
        albumCacheItems: snap.app.albumVideosCacheTotalItems ?? 0,
      },
    );
  }, HEAP_WARN_INTERVAL_MS);
}

// Initialize global window error handlers & interaction latency tracers once
if (typeof window !== "undefined") {
  installPerformanceDiagnostics();
  initRollingDiagnostics();
  void listenForNativeStalls();
  syncHighPriorityHeartbeat();
  startMemoryPressureWatcher();
  window.addEventListener(HIGH_PRIORITY_DIAG_CHANGED_EVENT, syncHighPriorityHeartbeat);

  window.addEventListener("error", (event) => {
    const msg = String(event.message || "");
    if (
      msg.includes("ResizeObserver loop completed with undelivered notifications") ||
      msg.includes("ResizeObserver loop limit exceeded")
    ) {
      return;
    }
    reportDiagnostic("ERROR", "GLOBAL", `Uncaught Global Error: ${msg || "Unknown error"}`, {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      errorStack: event.error?.stack,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reasonMsg =
      event.reason instanceof Error
        ? event.reason.message
        : typeof event.reason === "string"
        ? event.reason
        : String(event.reason?.message || event.reason || "Unknown promise rejection");
    reportDiagnostic("ERROR", "GLOBAL", `Unhandled Promise Rejection: ${reasonMsg}`, {
      reason: event.reason instanceof Error ? event.reason.message : event.reason,
      stack: event.reason?.stack,
    });
  });
}

export function reportDiagnostic(
  level: DiagnosticLevel,
  subsystem: DiagnosticSubsystem,
  message: string,
  data?: any
) {
  let safeData: any = undefined;
  if (data !== undefined) {
    try {
      safeData = JSON.parse(JSON.stringify(data, getCircularReplacer()));
    } catch {
      safeData = String(data);
    }
  }

  const now = new Date();
  const event: DiagnosticEvent = {
    id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: now.getTime(),
    timeStr: formatClockTime(now),
    level,
    subsystem,
    message,
    data: safeData,
  };

  diagnosticLogs.unshift(event);
  if (diagnosticLogs.length > MAX_LOGS) {
    diagnosticLogs.pop();
  }

  recordSubsystemActivity(subsystem, message);

  // Stream to crash-safe rolling log files (always on when Rolling Log is enabled)
  const isUrgentRolling =
    isDiagnosticsHighPriority() || level === "ERROR" || level === "WARN" || subsystem === "UI";
  enqueueRollingLogLine(formatEventForRollingLog(event), isUrgentRolling);

  // Also record to advanced diagnostics stream if active
  if (advancedDiagEnabled) {
    recordToAdvancedStream(event, true);
  }

  // Print concise logs to console
  const consolePrefix = `[STITCH-DVR][${subsystem}][${level}]`;
  if (level === "ERROR") {
    console.error(`${consolePrefix} ${message}`, data || "");
  } else if (level === "WARN") {
    console.warn(consolePrefix, message, data || "");
  } else if (subsystem !== "ADVANCED" && subsystem !== "UI" && subsystem !== "PERF") {
    console.log(consolePrefix, message, data || "");
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("stitch-diagnostic-event", {
        detail: event,
      })
    );
  }

  return event;
}

export function reportAdvancedDiagnostic(
  level: DiagnosticLevel,
  subsystem: DiagnosticSubsystem,
  message: string,
  data?: any
) {
  if (!advancedDiagEnabled || advancedDiagAutoStopped) {
    return;
  }

  let safeAdvData: any = undefined;
  if (data !== undefined) {
    try {
      safeAdvData = JSON.parse(JSON.stringify(data, getCircularReplacer()));
    } catch {
      safeAdvData = String(data);
    }
  }

  const now = new Date();
  const event: DiagnosticEvent = {
    id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: now.getTime(),
    timeStr: formatClockTime(now),
    level,
    subsystem,
    message,
    data: safeAdvData,
  };

  recordToAdvancedStream(event);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("stitch-advanced-diag-event", {
        detail: event,
      })
    );
  }
}

function formatEventForRollingLog(event: DiagnosticEvent): string {
  const iso = new Date(event.timestamp).toISOString();
  let line = `[${iso}] [${event.timeStr}] [${event.level.padEnd(7)}] [${event.subsystem.padEnd(10)}] ${event.message}`;
  if (event.data !== undefined) {
    try {
      const compact = JSON.stringify(event.data, getCircularReplacer());
      if (compact && compact.length <= 2500) {
        line += ` | DATA=${compact}`;
      } else if (compact) {
        line += ` | DATA=${compact.slice(0, 2500)}...[truncated]`;
      }
    } catch {
      line += ` | DATA=[unserializable]`;
    }
  }
  return line;
}

function recordToAdvancedStream(event: DiagnosticEvent, alreadyWrittenToRolling: boolean = false) {
  if (!alreadyWrittenToRolling) {
    const isUrgentRolling =
      isDiagnosticsHighPriority() ||
      event.level === "ERROR" ||
      event.level === "WARN" ||
      event.subsystem === "UI";
    enqueueRollingLogLine(formatEventForRollingLog(event), isUrgentRolling);
  }

  const rawSize = event.message.length + (event.data ? JSON.stringify(event.data).length : 0) + 80;
  // Rolling ring buffer: drop oldest entries when over max file size so we keep recording through crashes
  while (advancedDiagnosticLogs.length > 0 && advancedDiagCurrentBytes + rawSize > advancedDiagMaxBytes) {
    advancedDiagnosticLogs.pop();
    const removedSize = advancedDiagnosticSizes.pop() || 0;
    advancedDiagCurrentBytes = Math.max(0, advancedDiagCurrentBytes - removedSize);
  }

  advancedDiagAutoStopped = false;
  advancedDiagnosticLogs.unshift(event);
  advancedDiagnosticSizes.unshift(rawSize);
  advancedDiagCurrentBytes += rawSize;
}

export function isAdvancedDiagEnabled(): boolean {
  return advancedDiagEnabled;
}

export function setAdvancedDiagEnabled(enabled: boolean): void {
  advancedDiagEnabled = enabled;
  if (enabled) {
    advancedDiagAutoStopped = false;
  }
  safeLocalStorage.setItem("stitch_dvr_advanced_diag_enabled", enabled ? "true" : "false");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-advanced-diag-toggle", { detail: { enabled } }));
  }
  if (enabled) {
    const snap = getFullSystemPerfSnapshot();
    reportDiagnostic(
      "INFO",
      "ADVANCED",
      `[ADVANCED DIAGNOSTICS] Enabled click-to-paint & performance trace (max ${(advancedDiagMaxBytes / (1024 * 1024)).toFixed(2)} MB). Capturing mouse clicks, menu/tab open latency, main-thread Long Tasks, React renders, queues & cache sizes.`,
      snap,
    );
  }
}

export function getAdvancedDiagMaxBytes(): number {
  return advancedDiagMaxBytes;
}

export function setAdvancedDiagMaxBytes(bytes: number): void {
  advancedDiagMaxBytes = Math.max(102400, bytes); // min 100 KB
  safeLocalStorage.setItem("stitch_dvr_advanced_diag_max_bytes", advancedDiagMaxBytes.toString());
  while (advancedDiagnosticLogs.length > 0 && advancedDiagCurrentBytes > advancedDiagMaxBytes) {
    advancedDiagnosticLogs.pop();
    const removedSize = advancedDiagnosticSizes.pop() || 0;
    advancedDiagCurrentBytes = Math.max(0, advancedDiagCurrentBytes - removedSize);
  }
  advancedDiagAutoStopped = false;
  notifyRollingLogLimitsChanged();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-advanced-diag-limit-change", { detail: { maxBytes: advancedDiagMaxBytes } }));
  }
}

export function getAdvancedDiagCurrentBytes(): number {
  return advancedDiagCurrentBytes;
}

export function isAdvancedDiagAutoStopped(): boolean {
  return advancedDiagAutoStopped;
}

export function getAdvancedDiagnostics(): DiagnosticEvent[] {
  return [...advancedDiagnosticLogs];
}

export function clearAdvancedDiagnostics(): void {
  advancedDiagnosticLogs.length = 0;
  advancedDiagnosticSizes.length = 0;
  advancedDiagCurrentBytes = 0;
  advancedDiagAutoStopped = false;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-advanced-diag-event", { detail: null }));
  }
}

export function getDiagnostics(): DiagnosticEvent[] {
  return [...diagnosticLogs];
}

export function clearDiagnostics(): void {
  diagnosticLogs.length = 0;
  recentClickBenchmarks.length = 0;
  recentLongTasks.length = 0;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-diagnostic-event", { detail: null }));
  }
}

function getCircularReplacer() {
  const seen = new WeakSet();
  return (_key: string, value: any) => {
    if (typeof value === "object" && value !== null) {
      if (seen.has(value)) {
        return "[Circular Reference]";
      }
      seen.add(value);
    }
    return value;
  };
}

function formatRuntimeSnapshotSection(appContext?: AppInspectorContext): string {
  const snap = getFullSystemPerfSnapshot(appContext);
  const { app, resources, domMem } = snap;
  let out = `### LIVE RUNTIME, MEMORY, DOM & CACHE SNAPSHOT:\n`;
  out += `- Current View Mode: ${app.viewMode || "Unknown"}\n`;
  out += `- Active Album: ${app.activeAlbum || "None (Unloaded)"}\n`;
  out += `- Loaded Videos (in active state): ${app.totalVideos ?? 0} (All Album Scope: ${app.allAlbumVideosCount ?? "N/A"})\n`;
  out += `- Retained Album LRU Cache: ${app.albumVideosCacheCount ?? 0} album(s), ${app.albumVideosCacheTotalItems ?? 0} retained VideoFile objects\n`;
  out += `- Background Engine Paused: ${resources.isBackgroundPaused ? "YES" : "NO"} | Scanning Dirs: ${app.isScanningDirs ? "YES" : "NO"} | Refiner Running: ${app.backgroundRunning ? "YES" : "NO"}\n`;
  if (app.backgroundMessage) {
    out += `- Background Status Banner: ${app.backgroundMessage}\n`;
  }
  out += `- Input / Activity State: isPlaying=${resources.isPlaying}, isScrubbing=${resources.isScrubbing}, isUiBusy=${resources.isUiBusy}, isMouseMoving=${resources.isMouseMoving} (idleWait=${resources.mouseIdleRemainingMs}ms)\n`;
  if (typeof document !== "undefined") {
    const hasFocus = typeof document.hasFocus === "function" ? document.hasFocus() : true;
    const domFs = Boolean(document.fullscreenElement || (document as any).webkitFullscreenElement);
    out += `- Window / Visibility State: visibilityState=${document.visibilityState}, hidden=${document.hidden}, hasFocus=${hasFocus}, domFullscreen=${domFs}, appFullscreen=${Boolean(app.isAppFullscreen)}, fullscreenPriorityActive=${Boolean(app.isFullscreenPriorityActive)}, scrubBarMode=${app.scrubBarMode || "unknown"}\n`;
  }
  const powerStatus = getCachedPlaybackPowerPriorityStatus();
  if (powerStatus) {
    out += `- OS Power / Priority Guard: supported=${powerStatus.supported}, active=${powerStatus.active}, fullscreen=${powerStatus.fullscreen}, priorityClass=${powerStatus.priorityClass}, ecoQosDisabled=${powerStatus.ecoQosDisabled}, displayWakeLock=${powerStatus.displayWakeLock}\n`;
  }
  const osPowerProbe = getCachedOsPowerThrottlingProbe();
  if (osPowerProbe) {
    out += `- Windows Power & Throttling Probe: supported=${osPowerProbe.supported}, winBuild=${osPowerProbe.windowsBuildNumber ?? "?"}, ac=${osPowerProbe.acLineStatus ?? "?"}, battery=${osPowerProbe.batteryFlag ?? "?"}${osPowerProbe.batteryLifePercent !== null ? `(${osPowerProbe.batteryLifePercent}%)` : ""}, saver=${osPowerProbe.systemStatusSaver ?? "?"}, scheme=${osPowerProbe.activePowerScheme ? `"${osPowerProbe.activePowerScheme}"` : "?"}, prio=${osPowerProbe.priorityClass}, ecoQosDisabled=${osPowerProbe.ecoQosDisabled}, wakeLock=${osPowerProbe.displayWakeLock}\n`;
  }
  const playerSnap = playerPlaybackDiagProvider ? playerPlaybackDiagProvider() : null;
  if (playerSnap) {
    const fmtEl = (label: string, s: PlayerPlaybackDiagnosticsSnapshot["video1"]) => {
      if (!s) return `${label}=unmounted`;
      const dim = s.videoWidth && s.videoHeight ? `${s.videoWidth}x${s.videoHeight}` : "?x?";
      const proto = s.srcProtocol || "?";
      const corr = s.corruptedFrames ?? 0;
      const err =
        s.mediaErrorCode || s.mediaErrorMessage
          ? `, err=${s.mediaErrorCode ?? "?"}${s.mediaErrorMessage ? `("${s.mediaErrorMessage}")` : ""}`
          : "";
      const urlInfo = s.srcUrlSafe ? `, url=${s.srcUrlSafe}` : "";
      const aud = s.muted !== undefined ? `, muted=${s.muted}, vol=${s.volume !== null && s.volume !== undefined ? s.volume.toFixed(2) : "?"}` : "";
      const flags = [
        s.loop ? "loop" : null,
        s.seeking ? "seeking" : null,
        s.ended ? "ended" : null,
      ]
        .filter(Boolean)
        .join(",");
      const flagStr = flags ? `, flags=[${flags}]` : "";
      return `${label}[id=${s.videoId || "none"}, ${dim}, src=${proto}${urlInfo}, t=${s.currentTime?.toFixed(2) ?? "?"}/${s.duration?.toFixed(2) ?? "?"}s, paused=${s.paused}, ready=${s.readyState}, net=${s.networkState}${err}${flagStr}, bufAhead=${s.bufferedAheadSec?.toFixed(2) ?? "?"}s, ranges=${s.bufferedRanges || "none"}, frames=${s.totalFrames ?? "?"}/drop=${s.droppedFrames ?? "?"}/corrupt=${corr}, rate=${s.playbackRate ?? "?"}${aud}]`;
    };
    const vpStr = playerSnap.viewportSize
      ? `${Math.round(playerSnap.viewportSize.w)}x${Math.round(playerSnap.viewportSize.h)}@${playerSnap.viewportSize.dpr.toFixed(2)}${playerSnap.viewportSize.outerW && playerSnap.viewportSize.outerH ? ` (outer=${Math.round(playerSnap.viewportSize.outerW)}x${Math.round(playerSnap.viewportSize.outerH)})` : ""}`
      : "?";
    const lm = playerSnap.liveMetrics;
    const lmStr = lm
      ? `raf=${lm.rafFps}Hz(maxGap=${Math.round(lm.rafMaxGapMs)}ms), vfc=${lm.vfcFps ?? "?"}fps(maxGap=${lm.vfcMaxGapMs !== null ? Math.round(lm.vfcMaxGapMs) : "?"}ms), decFps=${lm.decodedFps ?? "?"}, drop/s=${lm.droppedPerSec ?? "?"}, corrupt/s=${lm.corruptedPerSec ?? "?"}, speedRatio=${lm.playbackSpeedRatio?.toFixed(2) ?? "?"}x, expectedFps=${playerSnap.expectedVideoFps ?? "?"}`
      : "n/a";
    out += `- Live Media Engine: activeIdx=${playerSnap.activeVideoIndex}, clip="${playerSnap.activeClipName || "None"}", isPlaying=${playerSnap.isPlaying}, anyFS=${playerSnap.isAnyFullscreen}, fsPrio=${playerSnap.isFullscreenPriorityActive}, controlsHidden=${playerSnap.shouldAutoHideControls}(${playerSnap.controlsHiddenForMs ?? 0}ms), cursorHidden=${playerSnap.shouldHideCursor}(${playerSnap.cursorHiddenForMs ?? 0}ms), lastMouseAgo=${playerSnap.lastMouseMoveAgoMs ?? -1}ms, keepalive=${playerSnap.compositorKeepaliveType || (playerSnap.compositorKeepaliveActive ? "active" : "none")}(flips=${playerSnap.compositorKeepaliveFlips ?? 0}), viewport=${vpStr}, screenWakeLock=${playerSnap.wakeLockActive}\n`;
    if (playerSnap.loopContext) {
      const lc = playerSnap.loopContext;
      out += `  -> Loop / Playback Mode: repeatActive=${lc.isRepeatingActiveVideo}, nativeLoop=${lc.nativeLoopActive}, zoomPlaybackMode=${lc.zoomPlaybackMode}, forceContinuousPlay=${lc.forceContinuousPlay}, hasFlagTrim=${lc.hasFlagTrim}, nonStitched=${lc.isNonStitchedMode}, autoplayDelaySec=${lc.autoplayDelaySec}\n`;
    }
    if (playerSnap.youtubeState && playerSnap.youtubeState.isYouTubeVideo) {
      const yt = playerSnap.youtubeState;
      out += `  -> Active YouTube State: ytId=${yt.youtubeVideoId || "?"}, resolving=${yt.resolving}, companionAudio=${yt.companionAudioActive}, attachedProxy=${yt.hasAttachedProxy}, attachedAudioProxy=${yt.hasAttachedAudioProxy}, cachedLocal=${yt.hasCachedPath}, error=${yt.error ? `"${yt.error}"` : "none"}\n`;
    }
    out += `  -> Watchdog Counters: stalls=${playerSnap.stallCountSession}, recoveries=${playerSnap.stallRecoveryCountSession}, slowdowns=${playerSnap.slowdownCountSession ?? 0}, dropBursts=${playerSnap.dropBurstCountSession ?? 0}, earlyDroopWakeups=${playerSnap.earlyDroopWakeups ?? 0}, hardReloadsSuppressed=${playerSnap.hardReloadsSuppressed ?? 0}, hardReloadsExecuted=${playerSnap.hardReloadsExecuted ?? 0}\n`;
    if (playerSnap.displayEnv) {
      const de = playerSnap.displayEnv;
      out += `  -> Display / Color / Monitor: screen=${de.screenW}x${de.screenH}@${de.colorDepth}bit, multiMonitor=${de.isExtended === null ? "unknown" : de.isExtended}, hdrHigh=${de.hdrDynamicRangeHigh}, gamutP3=${de.colorGamutP3}, reducedMotion=${de.prefersReducedMotion}\n`;
    }
    if (playerSnap.webglPresenter) {
      const wp = playerSnap.webglPresenter;
      out += `  -> WebGL2 Presenter Guard: active=${wp.active}, passthroughOnly=${wp.passthroughOnly}, backoff=${wp.passthroughBackoff ?? false}, forceNative=${wp.forceNativeBypassed ?? false}, surfaceBypassed=${wp.surfaceBypassed}${wp.bypassReason ? `("${wp.bypassReason}")` : ""}, canvas=${wp.canvasW ?? 0}x${wp.canvasH ?? 0}, texUploads=${wp.texUploads}(vfc=${wp.vfcUploads ?? 0}/fb=${wp.rafFallbackUploads ?? 0}/upS=${wp.uploadFps ?? "?"}/sub=${wp.texSubImageUsed ?? false}/flipY=${wp.unpackFlipY ?? false}), uploadMs(p50=${wp.uploadP50Ms ?? "?"}/p95=${wp.uploadP95Ms ?? "?"}/max=${wp.uploadMaxMs ?? "?"}/n=${wp.uploadSampleCount ?? 0}), passthroughDraws=${wp.passthroughDraws ?? 0}, heartbeatDraws=${wp.heartbeatDraws ?? 0}, skippedNeutral=${wp.skippedNeutralReturns ?? 0}, vfcCallbacks=${wp.vfcCallbacks}, rafDraws=${wp.rafDraws}, contextLost=${wp.contextLostCount}/restored=${wp.contextRestoredCount ?? 0}, lastUploadAgo=${wp.lastUploadAgoMs ?? "?"}ms, lastDrawAgo=${wp.lastDrawAgoMs ?? "?"}ms(${wp.lastDrawSource ?? "?"})\n`;
    }
    out += `  -> Live Frame Pacing: ${lmStr}\n`;
    if (playerSnap.vfcFrameStats && playerSnap.vfcFrameStats.sampleCount > 0) {
      const vs = playerSnap.vfcFrameStats;
      out += `  -> rVFC Timing (last ${vs.sampleCount}): interval avg=${vs.avgIntervalMs ?? "?"}ms max=${vs.maxIntervalMs ?? "?"}ms | decode/proc avg=${vs.avgProcMs ?? "?"}ms max=${vs.maxProcMs ?? "?"}ms | presentDelta avg=${vs.avgPresentDeltaMs ?? "?"}ms max=${vs.maxPresentDeltaMs ?? "?"}ms\n`;
      if (vs.recentSamples.length > 0) {
        out += `  -> rVFC Samples (t|dt|proc|disp): ${vs.recentSamples.slice(-15).join(" ; ")}\n`;
      }
    }
    if (playerSnap.lastTransitionSummary) {
      out += `  -> Last State Transition: ${playerSnap.lastTransitionSummary}\n`;
    }
    out += `  -> ${fmtEl("Video1", playerSnap.video1)} | ${fmtEl("Video2", playerSnap.video2)}\n`;
    if (playerSnap.lastStallSummary) {
      out += `  -> Last Stall Event: ${playerSnap.lastStallSummary}\n`;
    }
    if (playerSnap.lastAnomalySummary) {
      out += `  -> Last Playback Anomaly: ${playerSnap.lastAnomalySummary}\n`;
    }
    if (playerSnap.recentRootCauseSlice && playerSnap.recentRootCauseSlice.length > 0) {
      out += `  -> 5s Root-Cause Slice (latest ${playerSnap.recentRootCauseSlice.length}):\n`;
      playerSnap.recentRootCauseSlice.forEach((line) => {
        out += `     ${line}\n`;
      });
    }
  }
  out += `- Caches: thumbnailCache=${resources.thumbnailCacheSize} (valid=${resources.validThumbnailCount}), filmstripCache=${resources.filmstripCacheSize} (valid=${resources.validFilmstripCount}), stageMap=${resources.thumbnailStageSize}, metadataCache=${resources.metadataCacheSize}\n`;
  out += `- Queues & Workers: videoThumbQueue=${resources.videoThumbQueueLen} (active=${resources.activeVideoThumbDecoders}), photoThumbQueue=${resources.photoThumbQueueLen} (active=${resources.activePhotoThumbDecoders}), filmstripQueue=${resources.filmstripQueueLen} (active=${resources.activeFilmstripWorkers})\n`;
  out += `- Prioritization Tracking: visibleVideos=${resources.visibleVideosCount}, userPriorityIds=${resources.userPriorityIdsCount}, activeVideoId=${resources.activeVideoId || "None"}\n`;
  out += `- DOM Footprint: ${domMem.domNodes} total nodes | <video>=${domMem.videoElements} | <img>=${domMem.imgElements} | <canvas>=${domMem.canvasElements}\n`;
  if (domMem.jsHeapUsedMB !== null) {
    out += `- JS Heap Memory: ${domMem.jsHeapUsedMB} MB used / ${domMem.jsHeapTotalMB} MB allocated (limit ${domMem.jsHeapLimitMB} MB)\n`;
  } else {
    out += `- JS Heap Memory: N/A (performance.memory unavailable in this WebView)\n`;
  }
  out += `\n`;

  try {
    const perfSettings = getPerformanceSettings();
    const perfCaps = getCachedPerformanceCapabilities();
    const env = detectRuntimeEnvironment();
    const detectedHz = perfCaps?.displayRefreshRateHz ?? getStoredDetectedRefreshRateHz();
    const effTarget = getEffectiveTargetFps(
      perfSettings,
      env.desktopOverridesAllowed || env.isDesktopTauri,
      detectedHz,
    );
    const lfSnap = getLiquidFlowDiagnosticSnapshot();
    const methodLabel =
      perfSettings.liquidFlowMethod === "rife" ? "RIFE (Vulkan)" : "Fast Optical Flow";
    out += `### LIQUIDFLOW MOTION ENGINE & RIFE EXPORT STATE:\n`;
    out += `- Environment: ${perfCaps?.environmentLabel || env.environmentLabel} | HW Accel: ${perfSettings.hardwareAccelerationMode.toUpperCase()} (${perfCaps?.hwAccelEffectiveStatus || "Pending probe"}) | Native FS Bypass: ${perfSettings.nativeFullscreenBypassMode}\n`;
    out += `- WebView2 Compositor Preset: configured=${perfSettings.webview2CompositorPreset}, persisted=${perfCaps?.persistedWebview2Preset ?? "none"}, effective=${perfCaps?.webview2PresetEffective ?? "n/a"}, winBuild=${perfCaps?.windowsBuildNumber ?? "?"}\n`;
    if (perfCaps?.webview2GpuArgsApplied) {
      out += `- WebView2 GPU Flags: ${perfCaps.webview2GpuArgsApplied}\n`;
    }
    if (perfCaps?.gpuCleanName || perfCaps?.gpuRenderer) {
      out += `- GPU Adapter: ${perfCaps.gpuCleanName || perfCaps.gpuRenderer}${perfCaps.gpuRenderer && perfCaps.gpuCleanName !== perfCaps.gpuRenderer ? ` (${perfCaps.gpuRenderer})` : ""}\n`;
    }
    out += `- LiquidFlow Enabled: ${perfSettings.liquidFlowEnabled ? "YES" : "NO"} | Method: ${methodLabel} | Target: ${getTargetFpsLabel(perfSettings, env.desktopOverridesAllowed || env.isDesktopTauri, detectedHz)}${effTarget ? ` (${effTarget} Hz)` : ""} | Display Hz: ${detectedHz ? `${detectedHz} Hz` : "Unknown"} | GPU Index: ${perfSettings.liquidFlowGpuIndex}\n`;
    out += `- Playback Synthesis: ${lfSnap.playbackState}${lfSnap.activeClipName ? ` | Clip="${lfSnap.activeClipName}"` : ""}${lfSnap.fastFlowActive && lfSnap.fastFlowOutputFps ? ` | FastFlow=${lfSnap.fastFlowOutputFps} Hz (src=${lfSnap.fastFlowSourceFps ?? "?"} FPS)` : ""}${lfSnap.appliedHz ? ` | RIFE Loaded=${lfSnap.appliedHz} Hz` : ""}${lfSnap.rifeJobStage ? ` | RIFE Job=${lfSnap.rifeJobStage} (${Math.round(lfSnap.rifeJobPercent ?? 0)}%)` : ""}\n`;
    if (lfSnap.fallbackReason) {
      out += `- Fallback / Note: ${lfSnap.fallbackReason}\n`;
    }
    out += `- RIFE Video Export Status: ${lfSnap.exportStatus}${lfSnap.lastExportPath ? ` | Output="${lfSnap.lastExportPath}"` : ""}${lfSnap.lastExportError ? ` | Error="${lfSnap.lastExportError}"` : ""}\n`;
    const qSnap = rifeExportQueue.getSnapshot();
    if (qSnap.items.length > 0) {
      out += `- LiquidFlow Export Queue: ${qSnap.items.length} total (${qSnap.activeCount} running, ${qSnap.queuedCount} queued, ${qSnap.completedCount} complete, ${qSnap.failedCount} failed, ${qSnap.cancelledCount} cancelled)${qSnap.allJobsEtaSeconds !== null ? ` | All-Jobs ETA=${formatEtaDuration(qSnap.allJobsEtaSeconds)}` : ""}\n`;
    }
    out += `- Real FPS Telemetry Overlay: ${perfSettings.showRealFps ? "Shown" : "Hidden"}\n\n`;
  } catch {
    // ignore snapshot formatting errors
  }

  try {
    const bmStats = getBookmarkDiagnosticsSummary();
    const catBreakdown = Object.entries(bmStats.byCategory)
      .map(([cat, count]) => `${cat}=${count}`)
      .join(", ");
    out += `### BOOKMARKS SYSTEM STATE:\n`;
    out += `- Total Bookmarks: ${bmStats.total} (Drives=${bmStats.drives}, Folders=${bmStats.folders}, Videos=${bmStats.videos}, Photos=${bmStats.photos})\n`;
    out += `- Categories Defined: ${bmStats.categoriesCount} | Cached Offline/Unavailable Paths: ${bmStats.unavailableCount}\n`;
    if (catBreakdown) {
      out += `- Distribution by Category: ${catBreakdown}\n`;
    }
    out += `\n`;
  } catch {
    // ignore bookmark snapshot errors
  }

  try {
    const ytDiag = youtubeDiagProvider ? youtubeDiagProvider() : null;
    if (ytDiag && (ytDiag.backendSnapshot || ytDiag.settings)) {
      out += `### YOUTUBE RESOLVER & PROXY DIAGNOSTICS:\n`;
      if (ytDiag.settings) {
        out += `- Settings: defaultMaxResolution=${ytDiag.settings.defaultMaxResolution}p, defaultCacheResolution=${ytDiag.settings.defaultCacheResolution ?? ytDiag.settings.defaultMaxResolution}p, preferCachedLocal=${ytDiag.settings.preferCachedLocal}, autoPrefetchNext=${ytDiag.settings.autoPrefetchNext}, sponsorBlockEnabled=${ytDiag.settings.sponsorBlockEnabled}\n`;
      }
      const bs = ytDiag.backendSnapshot;
      if (bs) {
        const st = bs.status;
        out += `- yt-dlp Binary: available=${st.available}, version=${st.version || "unknown"}, path=${st.binaryPath || "none"}${st.error ? `, error="${st.error}"` : ""}\n`;
        out += `- Local HTTP Range Proxy: port=${st.proxyPort ?? "unstarted"}, activeTargets=${bs.activeProxyTargets}, totalProxyRequests=${bs.totalProxyRequests}, cacheDir=${st.cacheDir || "unknown"}\n`;
        if (bs.recentEvents.length > 0) {
          out += `- Backend Stream & Proxy Trace (${bs.recentEvents.length} events, oldest -> newest):\n`;
          bs.recentEvents.forEach((ev, idx) => {
            const iso = ev.timestampMs ? new Date(ev.timestampMs).toISOString().slice(11, 23) : "?";
            out += `  [${idx + 1}] [${iso}] [${ev.ok ? "OK" : "FAIL"}] [${ev.stage}] vid=${ev.videoId || "-"} | ${ev.message}\n`;
          });
        } else {
          out += `- Backend Stream & Proxy Trace: (No YouTube resolve/proxy events recorded in backend yet)\n`;
        }
      } else {
        out += `- Backend Snapshot: (Not yet fetched from Tauri backend)\n`;
      }
      out += `\n`;
    }
  } catch {
    // ignore youtube snapshot formatting errors
  }

  out += `### RECENT INTERACTION LATENCY BENCHMARKS (Click -> Paint, latest ${recentClickBenchmarks.length}):\n`;
  if (recentClickBenchmarks.length === 0) {
    out += `  (No click benchmarks recorded yet)\n\n`;
  } else {
    recentClickBenchmarks.slice(0, 20).forEach((c, idx) => {
      out += `  [${idx + 1}] [${c.timeStr}] ${c.target} @ ${c.viewMode} => paint=${c.paintMs}ms (rAF=${c.rafMs}ms, longTasks=${c.longTaskCount}/${c.blockingLongTaskMs}ms)\n`;
      if (c.processesInBetween.length > 0) {
        c.processesInBetween.slice(0, 8).forEach((p) => {
          out += `       -> ${p}\n`;
        });
      }
    });
    out += `\n`;
  }

  out += `### RECENT MAIN-THREAD LONG TASKS (>=20ms, latest ${recentLongTasks.length}):\n`;
  if (recentLongTasks.length === 0) {
    out += `  (None captured yet)\n\n`;
  } else {
    recentLongTasks
      .slice(-20)
      .reverse()
      .forEach((lt, idx) => {
        out += `  [${idx + 1}] [${lt.timeStr}] ${lt.durationMs}ms (${lt.attribution})\n`;
      });
    out += `\n`;
  }

  return out;
}

export function generateDiagnosticReport(appContext?: AppInspectorContext): string {
  const now = new Date();
  const inspectorCtx = appInspectorProvider ? appInspectorProvider() : {};
  const mergedCtx: AppInspectorContext = { ...inspectorCtx, ...(appContext || {}) };
  const errors = diagnosticLogs.filter((l) => l.level === "ERROR");
  const warnings = diagnosticLogs.filter((l) => l.level === "WARN");

  let report = `=======================================================\n`;
  report += ` STITCH DVR SYSTEM DIAGNOSTIC REPORT\n`;
  report += ` Generated: ${now.toISOString()} (${now.toLocaleString()})\n`;
  report += ` App Version: ${mergedCtx.version || getCurrentDisplayVersion()}\n`;
  report += ` Status: ${errors.length} Error(s), ${warnings.length} Warning(s), ${diagnosticLogs.length} Total Events\n`;
  report += ` User Agent: ${typeof navigator !== "undefined" ? navigator.userAgent : "N/A"}\n`;
  report += `=======================================================\n\n`;

  report += `### ENVIRONMENT STATE:\n`;
  report += `- Active Album: ${mergedCtx.activeAlbum || "None (Loose Files / Unloaded)"}\n`;
  report += `- Total Media Items: ${mergedCtx.totalVideos ?? "Unknown"}\n`;
  if (mergedCtx.timeRange) {
    const s = new Date(mergedCtx.timeRange.start).toLocaleString();
    const e = new Date(mergedCtx.timeRange.end).toLocaleString();
    const spanHours = ((mergedCtx.timeRange.end - mergedCtx.timeRange.start) / 3600000).toFixed(1);
    report += `- Active Timeline Range: ${s} to ${e} (${spanHours} hours span)\n`;
  } else {
    report += `- Active Timeline Range: Full Media Scope (Unrestricted)\n`;
  }
  if (mergedCtx.currentTimestamp) {
    report += `- Current Playhead Time: ${new Date(mergedCtx.currentTimestamp).toLocaleString()} (${mergedCtx.currentTimestamp})\n`;
  }
  report += `- Active Playing Video ID: ${mergedCtx.activeVideoId || "None"}\n`;
  report += `- Search Query: "${mergedCtx.searchQuery || ""}" (Timeline Filtered: ${mergedCtx.isTimelineFiltered ? "YES" : "NO"})\n\n`;

  report += formatRuntimeSnapshotSection(mergedCtx);

  report += `### RECENT DIAGNOSTIC EVENTS (Latest first):\n`;
  if (diagnosticLogs.length === 0) {
    report += `  (No events or warnings logged - systems normal)\n`;
  } else {
    diagnosticLogs.slice(0, 150).forEach((entry, idx) => {
      report += `[#${idx + 1}] [${entry.timeStr}] [${entry.level}] [${entry.subsystem}] ${entry.message}\n`;
      if (entry.data) {
        try {
          const serialized = JSON.stringify(entry.data, null, 2);
          report += `    Data: ${serialized.split("\n").join("\n    ")}\n`;
        } catch {
          report += `    Data: [Serialization error]\n`;
        }
      }
    });
  }

  report += `\n================== END OF REPORT ==================\n`;
  return report;
}

export function generateAdvancedDiagnosticReport(appContext?: AppInspectorContext): string {
  const now = new Date();
  const inspectorCtx = appInspectorProvider ? appInspectorProvider() : {};
  const mergedCtx: AppInspectorContext = { ...inspectorCtx, ...(appContext || {}) };
  const allEvents = [...advancedDiagnosticLogs].reverse(); // Chronological (oldest to newest)

  let text = `================================================================================\n`;
  text += ` STITCH DVR - ADVANCED PERFORMANCE, CLICK LATENCY & PLAYBACK TRACE\n`;
  text += ` Generated At : ${now.toISOString()} (${now.toLocaleString()})\n`;
  text += ` App Version  : ${mergedCtx.version || getCurrentDisplayVersion()}\n`;
  text += ` Log Buffer   : ${allEvents.length} Events captured (${(advancedDiagCurrentBytes / 1024).toFixed(1)} KB / ${(advancedDiagMaxBytes / (1024 * 1024)).toFixed(2)} MB max)\n`;
  text += ` Auto-Stopped : ${advancedDiagAutoStopped ? "YES (Target limit reached to prevent memory overflow)" : "NO (Actively recording)"}\n`;
  text += ` User Agent   : ${typeof navigator !== "undefined" ? navigator.userAgent : "N/A"}\n`;
  text += `================================================================================\n\n`;

  text += `--------------------------------------------------------------------------------\n`;
  text += ` 1. ACTIVE PLAYER CONTEXT, MEMORY & CACHE TELEMETRY\n`;
  text += `--------------------------------------------------------------------------------\n`;
  text += `Active Album Name        : ${mergedCtx.activeAlbum || "None (Loose Files / Unloaded)"}\n`;
  text += `Total Media Items        : ${mergedCtx.totalVideos ?? 0}\n`;
  if (mergedCtx.timeRange) {
    const s = new Date(mergedCtx.timeRange.start).toLocaleString();
    const e = new Date(mergedCtx.timeRange.end).toLocaleString();
    const spanHours = ((mergedCtx.timeRange.end - mergedCtx.timeRange.start) / 3600000).toFixed(2);
    text += `Active Time Range        : ${s} -> ${e} (${spanHours} hours total)\n`;
  } else {
    text += `Active Time Range        : Unrestricted Full Timeline\n`;
  }
  if (mergedCtx.currentTimestamp) {
    text += `Current Playhead Time    : ${new Date(mergedCtx.currentTimestamp).toLocaleString()} (${mergedCtx.currentTimestamp})\n`;
  }
  text += `Active Playing Video ID  : ${mergedCtx.activeVideoId || "None"}\n`;
  text += `Active Search Query      : "${mergedCtx.searchQuery || ""}"\n\n`;

  text += formatRuntimeSnapshotSection(mergedCtx);

  text += `--------------------------------------------------------------------------------\n`;
  text += ` 2. CHRONOLOGICAL HIGH-RESOLUTION EVENT LOG (${allEvents.length} events)\n`;
  text += `--------------------------------------------------------------------------------\n`;

  if (allEvents.length === 0) {
    text += `(No events recorded yet. Turn on "Advanced Details" and click menus/tabs or play/scrub media to collect live trace data).\n`;
  } else {
    allEvents.forEach((ev, i) => {
      text += `[${String(i + 1).padStart(5, "0")}] [${ev.timeStr}] [${ev.level.padEnd(7)}] [${ev.subsystem.padEnd(10)}] ${ev.message}\n`;
      if (ev.data) {
        try {
          const s = JSON.stringify(ev.data, null, 2);
          text += `       DATA: ${s.split("\n").join("\n       ")}\n`;
        } catch {
          text += `       DATA: [Serialization Error]\n`;
        }
      }
    });
  }

  text += `\n================================================================================\n`;
  text += ` END OF ADVANCED DIAGNOSTIC TRACE\n`;
  text += `================================================================================\n`;
  return text;
}

export async function copyDiagnosticReportToClipboard(appContext?: AppInspectorContext): Promise<boolean> {
  const text = advancedDiagEnabled
    ? generateAdvancedDiagnosticReport(appContext)
    : generateDiagnosticReport(appContext);
  return await safeCopyToClipboard(text);
}

export function downloadDiagnosticFile(appContext?: AppInspectorContext, isAdvanced: boolean = false): void {
  const text = isAdvanced
    ? generateAdvancedDiagnosticReport(appContext)
    : generateDiagnosticReport(appContext);

  const prefix = isAdvanced ? "stitch-dvr-advanced-diagnostics" : "stitch-dvr-diagnostics";
  const now = new Date();
  const dateStr = now.toISOString().split("T")[0];
  const timeStr = `${String(now.getHours()).padStart(2, "0")}_${String(now.getMinutes()).padStart(2, "0")}_${String(now.getSeconds()).padStart(2, "0")}`;
  const filename = `${prefix}-${dateStr}-${timeStr}.txt`;

  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
