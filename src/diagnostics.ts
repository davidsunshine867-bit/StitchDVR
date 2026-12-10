// Stitch DVR Central Diagnostics and Fail-Safe Telemetry Engine
// Captures system errors, jump telemetry, playback state, advanced playback tracing, and background refiner diagnostics
import { safeLocalStorage, safeCopyToClipboard } from "./utils";
import { getCurrentDisplayVersion } from "./config/version";

export type DiagnosticLevel = "INFO" | "WARN" | "ERROR" | "SUCCESS";

export interface DiagnosticEvent {
  id: string;
  timestamp: number;
  timeStr: string;
  level: DiagnosticLevel;
  subsystem: "JUMP" | "PLAYER" | "SEARCH" | "ALBUM" | "TIMELINE" | "ENGINE" | "GLOBAL" | "ADVANCED" | "TRANSITION" | "BUFFER" | "PHOTO" | "SEEK" | "STREAM" | "WEBGL";
  message: string;
  data?: any;
}

const MAX_LOGS = 300;
const diagnosticLogs: DiagnosticEvent[] = [];

// Advanced Diagnostics Stream (High-frequency playback tracing with memory limit)
let advancedDiagEnabled = safeLocalStorage.getItem("stitch_dvr_advanced_diag_enabled") === "true";
let advancedDiagMaxBytes = parseInt(safeLocalStorage.getItem("stitch_dvr_advanced_diag_max_bytes") || "1048576", 10); // Default 1 MB (1,048,576 bytes)
if (isNaN(advancedDiagMaxBytes) || advancedDiagMaxBytes < 102400) {
  advancedDiagMaxBytes = 1048576;
}

const advancedDiagnosticLogs: DiagnosticEvent[] = [];
let advancedDiagCurrentBytes = 0;
let advancedDiagAutoStopped = false;

// Initialize global window error handlers once
if (typeof window !== "undefined") {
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
  subsystem: DiagnosticEvent["subsystem"],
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
    timeStr: now.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }) +
      "." + String(now.getMilliseconds()).padStart(3, "0"),
    level,
    subsystem,
    message,
    data: safeData,
  };

  diagnosticLogs.unshift(event);
  if (diagnosticLogs.length > MAX_LOGS) {
    diagnosticLogs.pop();
  }

  // Also record to advanced diagnostics stream if active
  if (advancedDiagEnabled && !advancedDiagAutoStopped) {
    recordToAdvancedStream(event);
  }

  // Also print to browser console for non-verbose events
  const consolePrefix = `[STITCH-DVR][${subsystem}][${level}]`;
  if (level === "ERROR") {
    console.error(`${consolePrefix} ${message}`, data || "");
  } else if (level === "WARN") {
    console.warn(consolePrefix, message, data || "");
  } else if (subsystem !== "ADVANCED") {
    console.log(consolePrefix, message, data || "");
  }

  // Dispatch custom event for UI updates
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
  subsystem: DiagnosticEvent["subsystem"],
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
    timeStr: now.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }) +
      "." + String(now.getMilliseconds()).padStart(3, "0"),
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

function recordToAdvancedStream(event: DiagnosticEvent) {
  if (advancedDiagAutoStopped) return;

  const rawSize = event.message.length + (event.data ? JSON.stringify(event.data).length : 0) + 80;
  if (advancedDiagCurrentBytes + rawSize > advancedDiagMaxBytes) {
    advancedDiagAutoStopped = true;
    const stopMsg = `[ADVANCED DIAGNOSTICS] Auto-stopped recording: Reached configured file limit of ${(advancedDiagMaxBytes / (1024 * 1024)).toFixed(2)} MB (${(advancedDiagCurrentBytes / 1024).toFixed(1)} KB recorded). Memory overflow prevented. Click "Save TXT File" to export full trace.`;
    const stopEvent: DiagnosticEvent = {
      id: `stop-${Date.now()}`,
      timestamp: Date.now(),
      timeStr: new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }) + ".000",
      level: "WARN",
      subsystem: "ADVANCED",
      message: stopMsg,
    };
    advancedDiagnosticLogs.unshift(stopEvent);
    console.warn("[STITCH-DVR][ADVANCED]", stopMsg);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stitch-advanced-diag-autostop", { detail: { maxBytes: advancedDiagMaxBytes, currentBytes: advancedDiagCurrentBytes } }));
    }
    return;
  }

  advancedDiagnosticLogs.unshift(event);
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
    reportDiagnostic("INFO", "ADVANCED", `[ADVANCED DIAGNOSTICS] Enabled recording trace. Max file size: ${(advancedDiagMaxBytes / (1024 * 1024)).toFixed(2)} MB. High-frequency playback ticks, seeks, and dual-buffer transitions will be captured.`);
  }
}

export function getAdvancedDiagMaxBytes(): number {
  return advancedDiagMaxBytes;
}

export function setAdvancedDiagMaxBytes(bytes: number): void {
  advancedDiagMaxBytes = Math.max(102400, bytes); // min 100 KB
  safeLocalStorage.setItem("stitch_dvr_advanced_diag_max_bytes", advancedDiagMaxBytes.toString());
  if (advancedDiagCurrentBytes < advancedDiagMaxBytes) {
    advancedDiagAutoStopped = false;
  }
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

export function generateDiagnosticReport(appContext?: {
  version?: string;
  activeAlbum?: string | null;
  totalVideos?: number;
  timeRange?: { start: number; end: number } | null;
  currentTimestamp?: number;
  activeVideoId?: string | null;
  searchQuery?: string;
  isTimelineFiltered?: boolean;
}): string {
  const now = new Date();
  const errors = diagnosticLogs.filter((l) => l.level === "ERROR");
  const warnings = diagnosticLogs.filter((l) => l.level === "WARN");

  let report = `=======================================================\n`;
  report += ` STITCH DVR SYSTEM DIAGNOSTIC REPORT\n`;
  report += ` Generated: ${now.toISOString()} (${now.toLocaleString()})\n`;
  report += ` App Version: ${appContext?.version || getCurrentDisplayVersion()}\n`;
  report += ` Status: ${errors.length} Error(s), ${warnings.length} Warning(s), ${diagnosticLogs.length} Total Events\n`;
  report += ` User Agent: ${typeof navigator !== "undefined" ? navigator.userAgent : "N/A"}\n`;
  report += `=======================================================\n\n`;

  report += `### ENVIRONMENT STATE:\n`;
  report += `- Active Album: ${appContext?.activeAlbum || "None (Loose Files)"}\n`;
  report += `- Total Media Items: ${appContext?.totalVideos ?? "Unknown"}\n`;
  if (appContext?.timeRange) {
    const s = new Date(appContext.timeRange.start).toLocaleString();
    const e = new Date(appContext.timeRange.end).toLocaleString();
    const spanHours = ((appContext.timeRange.end - appContext.timeRange.start) / 3600000).toFixed(1);
    report += `- Active Timeline Range: ${s} to ${e} (${spanHours} hours span)\n`;
  } else {
    report += `- Active Timeline Range: Full Media Scope (Unrestricted)\n`;
  }
  if (appContext?.currentTimestamp) {
    report += `- Current Playhead Time: ${new Date(appContext.currentTimestamp).toLocaleString()} (${appContext.currentTimestamp})\n`;
  }
  report += `- Active Playing Video ID: ${appContext?.activeVideoId || "None"}\n`;
  report += `- Search Query: "${appContext?.searchQuery || ""}" (Timeline Filtered: ${appContext?.isTimelineFiltered ? "YES" : "NO"})\n\n`;

  report += `### RECENT DIAGNOSTIC EVENTS (Latest first):\n`;
  if (diagnosticLogs.length === 0) {
    report += `  (No events or warnings logged - systems normal)\n`;
  } else {
    diagnosticLogs.slice(0, 100).forEach((entry, idx) => {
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

export function generateAdvancedDiagnosticReport(appContext?: {
  version?: string;
  activeAlbum?: string | null;
  totalVideos?: number;
  timeRange?: { start: number; end: number } | null;
  currentTimestamp?: number;
  activeVideoId?: string | null;
  searchQuery?: string;
  isTimelineFiltered?: boolean;
}): string {
  const now = new Date();
  const allEvents = [...advancedDiagnosticLogs].reverse(); // Chronological (oldest to newest) for replay analysis

  let text = `================================================================================\n`;
  text += ` STITCH DVR - ADVANCED PLAYBACK & TRANSITION DIAGNOSTIC TRACE\n`;
  text += ` Generated At : ${now.toISOString()} (${now.toLocaleString()})\n`;
  text += ` App Version  : ${appContext?.version || getCurrentDisplayVersion()}\n`;
  text += ` Log Buffer   : ${allEvents.length} Events captured (${(advancedDiagCurrentBytes / 1024).toFixed(1)} KB / ${(advancedDiagMaxBytes / (1024 * 1024)).toFixed(2)} MB max)\n`;
  text += ` Auto-Stopped : ${advancedDiagAutoStopped ? "YES (Target limit reached to prevent memory overflow)" : "NO (Actively recording)"}\n`;
  text += ` User Agent   : ${typeof navigator !== "undefined" ? navigator.userAgent : "N/A"}\n`;
  text += `================================================================================\n\n`;

  text += `--------------------------------------------------------------------------------\n`;
  text += ` 1. ACTIVE PLAYER CONTEXT & SCOPE\n`;
  text += `--------------------------------------------------------------------------------\n`;
  text += `Active Album Name        : ${appContext?.activeAlbum || "None (Loose Files)"}\n`;
  text += `Total Media Items        : ${appContext?.totalVideos ?? 0}\n`;
  if (appContext?.timeRange) {
    const s = new Date(appContext.timeRange.start).toLocaleString();
    const e = new Date(appContext.timeRange.end).toLocaleString();
    const spanHours = ((appContext.timeRange.end - appContext.timeRange.start) / 3600000).toFixed(2);
    text += `Active Time Range        : ${s} -> ${e} (${spanHours} hours total)\n`;
  } else {
    text += `Active Time Range        : Unrestricted Full Timeline\n`;
  }
  if (appContext?.currentTimestamp) {
    text += `Current Playhead Time    : ${new Date(appContext.currentTimestamp).toLocaleString()} (${appContext.currentTimestamp})\n`;
  }
  text += `Active Playing Video ID  : ${appContext?.activeVideoId || "None"}\n`;
  text += `Active Search Query      : "${appContext?.searchQuery || ""}"\n\n`;

  text += `--------------------------------------------------------------------------------\n`;
  text += ` 2. CHRONOLOGICAL HIGH-RESOLUTION EVENT LOG (${allEvents.length} events)\n`;
  text += `--------------------------------------------------------------------------------\n`;

  if (allEvents.length === 0) {
    text += `(No events recorded yet. Turn on "Advanced Details" and play/scrub media to collect live trace data).\n`;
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

export async function copyDiagnosticReportToClipboard(appContext?: any): Promise<boolean> {
  const text = generateDiagnosticReport(appContext);
  return await safeCopyToClipboard(text);
}

export function downloadDiagnosticFile(appContext?: any, isAdvanced: boolean = false): void {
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

