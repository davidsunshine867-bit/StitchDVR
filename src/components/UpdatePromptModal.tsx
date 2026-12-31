import React, { useState, useEffect, useRef } from "react";
import { isAnyPlayerLocked, refuseWhileLocked } from "../playerLock";
import {
  Download,
  RefreshCw,
  X,
  Clock,
  Sparkles,
  AlertTriangle,
  ArrowRight,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { formatBytes, ThumbnailPrioritization } from "../utils";
import { hasActiveLongJobs } from "../services/longJobTracker";
import {
  AvailableUpdateInfo,
  UpdateDownloadProgress,
  clampSnoozeWeeks,
  closePendingUpdateHandle,
  getUpdaterPrefs,
  installUpdateAndRelaunch,
  setSnoozeWeeks,
  snoozeCurrentUpdate,
} from "../services/updaterService";

interface UpdatePromptModalProps {
  update: AvailableUpdateInfo | null;
  onClose: () => void;
  /** Render as a side-by-side card to the right of the startup splash screen without blocking it */
  inlineBesideSplash?: boolean;
}

const AUTO_INSTALL_IDLE_SECONDS = 20;

const WEEK_OPTIONS = Array.from({ length: 52 }, (_, idx) => idx + 1);

export const UpdatePromptModal: React.FC<UpdatePromptModalProps> = ({
  update,
  onClose,
  inlineBesideSplash = false,
}) => {
  const [selectedWeeks, setSelectedWeeks] = useState<number>(() =>
    getUpdaterPrefs().snoozeWeeks,
  );
  const [isInstalling, setIsInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [autoInstallIn, setAutoInstallIn] = useState<number | null>(null);
  const installRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (!update) return;
    setSelectedWeeks(getUpdaterPrefs().snoozeWeeks);
    setIsInstalling(false);
    setProgress(null);
    setInstallError(null);
  }, [update]);

  // Automatic install: starts after a stretch with no input, no playback and no running export.
  // Any input restarts the countdown, closing the prompt cancels it, and a failed attempt is not retried.
  useEffect(() => {
    if (!update || !getUpdaterPrefs().autoInstall) {
      setAutoInstallIn(null);
      return;
    }
    let lastBusyAt = Date.now();
    const markBusy = () => {
      lastBusyAt = Date.now();
    };
    const inputEvents = ["pointerdown", "pointermove", "wheel", "keydown"] as const;
    inputEvents.forEach((name) => window.addEventListener(name, markBusy, { capture: true, passive: true }));
    setAutoInstallIn(AUTO_INSTALL_IDLE_SECONDS);
    const timer = window.setInterval(() => {
      if (ThumbnailPrioritization.isPlaying || hasActiveLongJobs() || isAnyPlayerLocked()) markBusy();
      const left = AUTO_INSTALL_IDLE_SECONDS - Math.floor((Date.now() - lastBusyAt) / 1000);
      if (left > 0) {
        setAutoInstallIn(left);
        return;
      }
      stop();
      setAutoInstallIn(null);
      void installRef.current();
    }, 1000);
    const stop = () => {
      window.clearInterval(timer);
      inputEvents.forEach((name) => window.removeEventListener(name, markBusy, { capture: true }));
    };
    return stop;
  }, [update]);

  if (!update) return null;

  const formattedReleaseDate = (() => {
    if (!update.releaseDate) return null;
    const parsed = new Date(update.releaseDate);
    if (isNaN(parsed.getTime())) return update.releaseDate;
    return parsed.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  })();

  const handleInstallAndRestart = async () => {
    if (isInstalling || refuseWhileLocked("any")) return;
    setIsInstalling(true);
    setInstallError(null);
    try {
      await installUpdateAndRelaunch(update, (p) => {
        setProgress(p);
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : "Failed to download or install update.";
      setInstallError(message);
      setIsInstalling(false);
    }
  };

  installRef.current = handleInstallAndRestart;

  const handleSnooze = async () => {
    if (isInstalling) return;
    const clamped = clampSnoozeWeeks(selectedWeeks);
    setSnoozeWeeks(clamped);
    snoozeCurrentUpdate(clamped);
    await closePendingUpdateHandle(update.handle);
    onClose();
  };

  const handleDismiss = async () => {
    if (isInstalling) return;
    await closePendingUpdateHandle(update.handle);
    onClose();
  };

  const weekLabel = `${selectedWeeks} ${selectedWeeks === 1 ? "week" : "weeks"}`;

  const phaseText =
    progress?.phase === "restarting"
      ? "Restarting StitchDVR..."
      : progress?.phase === "installing"
      ? "Installing update..."
      : "Downloading update...";

  const cardContent = (
      <div
        className={`bg-zinc-900 border border-blue-500/45 rounded-2xl w-full shadow-2xl overflow-hidden flex flex-col font-sans ${
          inlineBesideSplash
            ? "max-w-[480px] shadow-[0_24px_80px_rgba(0,0,0,0.8)]"
            : "max-w-lg animate-in zoom-in-95 duration-150"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/35 flex items-center justify-center text-blue-400 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-white">
                  Update Available
                </h2>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                  <span>{update.currentVersion}</span>
                  <ArrowRight className="w-3 h-3 text-blue-400" />
                  <span className="text-emerald-400">{update.newVersion}</span>
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                {inlineBesideSplash
                  ? "Would you like to update now or skip to continue?"
                  : formattedReleaseDate
                    ? `Released ${formattedReleaseDate} • Ready to download & install`
                    : "A new version of StitchDVR is ready to install."}
              </p>
            </div>
          </div>

          {!isInstalling && (
            <button
              type="button"
              onClick={() => void handleDismiss()}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
              title="Close update prompt"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Release Notes */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-semibold">
              Release Notes ({update.newVersion})
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 max-h-48 overflow-y-auto text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
              {update.releaseNotes?.trim()
                ? update.releaseNotes.trim()
                : `StitchDVR ${update.newVersion} includes stability enhancements, performance refinements, and compatibility updates.`}
            </div>
          </div>

          {/* Data preservation guarantee */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-950/30 border border-emerald-500/25 text-[11px] text-emerald-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Your albums, flags, sessions, settings, and local cache stay completely intact across updates.
            </span>
          </div>

          {autoInstallIn !== null && !isInstalling && (
            <p className="text-xs text-zinc-400" role="status">
              Installs and restarts by itself after {autoInstallIn}s with nothing playing or exporting. Close this to skip it.
            </p>
          )}

          {/* Live Download & Install Progress Bar */}
          {progress && (
            <div className="bg-zinc-950 border border-blue-500/30 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-blue-300 font-semibold flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                  <span>{phaseText}</span>
                </span>
                <span className="text-zinc-300">
                  {progress.percent !== null
                    ? `${progress.percent}%`
                    : progress.downloadedBytes > 0
                    ? formatBytes(progress.downloadedBytes)
                    : "Starting..."}
                </span>
              </div>

              <div className="w-full h-2.5 bg-zinc-800 rounded-full overflow-hidden border border-zinc-700/70">
                {progress.percent !== null ? (
                  <div
                    className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
                  />
                ) : (
                  <div className="h-full w-1/3 bg-gradient-to-r from-blue-500 to-emerald-400 animate-pulse rounded-full" />
                )}
              </div>

              {progress.contentLength !== null && progress.contentLength > 0 && (
                <div className="text-[11px] font-mono text-zinc-400 text-right">
                  {formatBytes(progress.downloadedBytes)} / {formatBytes(progress.contentLength)}
                </div>
              )}
            </div>
          )}

          {/* Error state */}
          {installError && (
            <div className="bg-red-950/40 border border-red-500/40 rounded-xl p-3 flex items-start gap-2.5 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-red-300">Update Failed</p>
                <p className="text-red-200/90 break-words">{installError}</p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 bg-zinc-950 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* 1-52 Week Snooze Control */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1">
              <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <select
                value={selectedWeeks}
                disabled={isInstalling}
                onChange={(e) => {
                  const nextWeeks = clampSnoozeWeeks(parseInt(e.target.value, 10));
                  setSelectedWeeks(nextWeeks);
                  setSnoozeWeeks(nextWeeks);
                }}
                aria-label="Snooze duration in weeks"
                className="bg-transparent text-xs font-mono text-zinc-200 focus:outline-none cursor-pointer disabled:opacity-50"
              >
                {WEEK_OPTIONS.map((wk) => (
                  <option key={wk} value={wk} className="bg-zinc-900 text-zinc-200">
                    {wk} {wk === 1 ? "week" : "weeks"}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={isInstalling}
              onClick={() => void handleSnooze()}
              className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold border border-zinc-700 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Snooze for {weekLabel}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {inlineBesideSplash && (
              <button
                type="button"
                disabled={isInstalling}
                onClick={() => void handleDismiss()}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold border border-zinc-700 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title="Skip this update for now and finish launching StitchDVR"
              >
                Skip
              </button>
            )}
            {/* Install & Restart Button */}
            <button
              type="button"
              disabled={isInstalling}
              onClick={() => void handleInstallAndRestart()}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-black font-bold text-xs shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
            >
              {isInstalling ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{progress?.phase === "restarting" ? "Restarting..." : "Updating..."}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>{installError ? "Retry Update" : inlineBesideSplash ? "Update Now" : "Install & Restart Now"}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
  );

  if (inlineBesideSplash) {
    return cardContent;
  }

  return (
    <div
      className="fixed inset-0 z-[120000] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150 select-none pointer-events-auto"
      onClick={() => {
        if (!isInstalling) void handleDismiss();
      }}
    >
      {cardContent}
    </div>
  );
};

export default UpdatePromptModal;
