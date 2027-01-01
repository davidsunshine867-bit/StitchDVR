import React from "react";
import splashBanner from "../assets/images/stitchdvr_splash_banner_1798354791652.jpg";
import {
  CheckCircle2,
  Loader2,
  Globe,
  PlayCircle,
  AlertTriangle,
  ShieldAlert,
  Ban,
  RotateCcw,
  SkipForward,
  MinusCircle,
} from "lucide-react";

export type BootStageStatus = "pending" | "loading" | "done" | "skipped" | "background";

export interface BootStageItem {
  id: "album" | "config" | "map" | "updates";
  label: string;
  detail?: string;
  status: BootStageStatus;
}

interface StartupSplashOverlayProps {
  visible: boolean;
  fadingOut: boolean;
  stages: BootStageItem[];
  progressPercent: number;
  versionLabel?: string;
  isSafeMode?: boolean;
  safeModeMessage?: string | null;
  onSkip: () => void;
  rightSlot?: React.ReactNode;
}

const YOUTUBE_URL = "https://www.youtube.com/DavidSunshine867";
const WEBSITE_URL = "https://www.ds867.com";

export const StartupSplashOverlay: React.FC<StartupSplashOverlayProps> = ({
  visible,
  fadingOut,
  stages,
  progressPercent,
  versionLabel = "V1.1.11",
  isSafeMode = false,
  safeModeMessage = null,
  onSkip,
  rightSlot,
}) => {
  if (!visible) return null;

  const clampedPct = Math.max(0, Math.min(100, Math.round(progressPercent)));
  const hasRightPanel = Boolean(rightSlot);

  return (
    <div
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-[#06080b] text-zinc-100 select-none overflow-y-auto py-6 transition-opacity duration-400 ${
        fadingOut ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
      role="status"
      aria-live="polite"
      aria-label="Starting StitchDVR"
    >
      {/* Subtle radial atmospheric glow behind the card */}
      <div
        className="pointer-events-none fixed inset-0 opacity-60"
        style={{
          background:
            "radial-gradient(ellipse 60% 45% at 50% 40%, rgba(16,185,129,0.12), rgba(6,182,212,0.06) 40%, transparent 72%)",
        }}
      />

      <div
        className={`relative z-10 w-full px-6 flex items-center justify-center gap-6 transition-all duration-300 ${
          hasRightPanel
            ? "max-w-[1120px] flex-col lg:flex-row lg:items-center"
            : "max-w-[648px] flex-col"
        }`}
      >
      <div className="w-full max-w-[560px] flex flex-col items-center shrink-0">
        {/* Hero Splash Banner — easy to replace image later */}
        <div className="w-full rounded-2xl overflow-hidden border border-zinc-800/90 bg-zinc-950 shadow-[0_24px_80px_rgba(0,0,0,0.75)] ring-1 ring-white/5">
          <img
            src={splashBanner}
            alt="StitchDVR"
            referrerPolicy="no-referrer"
            className="w-full aspect-video object-cover block"
          />
        </div>

        {/* Creator Attribution + Discrete Elegant Links */}
        <div className="mt-5 flex flex-col items-center gap-2.5">
          <p className="text-[13px] tracking-[0.14em] uppercase text-zinc-400 font-medium">
            By <span className="text-zinc-200 font-semibold">DavidSunshine867</span>
          </p>

          <div className="flex items-center gap-2.5">
            <a
              href={YOUTUBE_URL}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11.5px] font-medium text-zinc-300 hover:text-white bg-zinc-900/70 hover:bg-red-950/50 border border-zinc-800 hover:border-red-500/40 transition-colors"
              title="Open DavidSunshine867 on YouTube"
            >
              <PlayCircle className="w-3.5 h-3.5 text-red-400" />
              <span>YouTube</span>
            </a>

            <a
              href={WEBSITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11.5px] font-medium text-zinc-300 hover:text-white bg-zinc-900/70 hover:bg-emerald-950/40 border border-zinc-800 hover:border-emerald-500/40 transition-colors"
              title="Visit www.ds867.com"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              <span>www.ds867.com</span>
            </a>
          </div>
        </div>

        {/* Safe Mode notice when S key is held during startup */}
        {isSafeMode && (
          <div className="mt-6 w-full max-w-[420px] rounded-xl bg-amber-950/75 border border-amber-500/50 px-4 py-3 shadow-lg flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-[13px] font-semibold text-amber-100">
                Loading in Safe Mode
              </div>
              <p className="text-[12px] text-amber-200/85 leading-relaxed">
                {safeModeMessage ||
                  "The 'S' key was held during startup. StitchDVR is starting fresh and will not resume your previous session, album, map, or player."}
              </p>
            </div>
          </div>
        )}

        {/* Animated Loading Checklist */}
        <div
          className={`${isSafeMode ? "mt-3" : "mt-6"} w-full max-w-[420px] rounded-xl bg-zinc-950/80 border ${
            isSafeMode ? "border-amber-500/35" : "border-zinc-800/80"
          } px-4 py-3.5 shadow-lg`}
        >
          <div className="space-y-2.5">
            {stages.map((stage) => (
              <div
                key={stage.id}
                className="flex items-center justify-between gap-3 text-[12.5px]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {stage.status === "done" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : stage.status === "loading" ? (
                    <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                  ) : stage.status === "background" ? (
                    <Loader2 className="w-4 h-4 text-amber-400/90 animate-spin shrink-0" />
                  ) : stage.status === "skipped" ? (
                    <MinusCircle className="w-4 h-4 text-zinc-600 shrink-0" />
                  ) : (
                    <span className="w-4 h-4 rounded-full border border-zinc-700 shrink-0" />
                  )}
                  <span
                    className={`truncate font-medium ${
                      stage.status === "done"
                        ? "text-zinc-200"
                        : stage.status === "loading"
                          ? "text-white"
                          : stage.status === "skipped"
                            ? "text-zinc-500"
                            : "text-zinc-400"
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>

                <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                  {stage.detail ||
                    (stage.status === "done"
                      ? "Ready"
                      : stage.status === "loading"
                        ? "Loading..."
                        : stage.status === "background"
                          ? "Background"
                          : stage.status === "skipped"
                            ? "Skipped"
                            : "Queued")}
                </span>
              </div>
            ))}
          </div>

          {/* Sleek horizontal progress bar */}
          <div className="mt-3.5 h-1 w-full rounded-full bg-zinc-800/90 overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-200 ease-out ${
                isSafeMode
                  ? "bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500"
                  : "bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-400"
              }`}
              style={{ width: `${clampedPct}%` }}
            />
          </div>
        </div>

        {/* Footer metadata + discrete Skip */}
        <div className="mt-3 w-full max-w-[420px] flex items-center justify-between px-1">
          <span className="text-[10.5px] font-mono text-zinc-600">{versionLabel}</span>
          <button
            type="button"
            onClick={onSkip}
            className={`inline-flex items-center gap-1 text-[11px] transition-colors cursor-pointer ${
              isSafeMode ? "text-amber-300/90 hover:text-amber-100" : "text-zinc-500 hover:text-zinc-200"
            }`}
            title={
              isSafeMode
                ? "Dismiss splash and enter Safe Mode now"
                : "Skip loading screen and continue immediately"
            }
          >
            <span>{isSafeMode ? "Enter Safe Mode now" : "Continue now"}</span>
            <SkipForward className="w-3 h-3" />
          </button>
        </div>
      </div>

      {hasRightPanel && (
        <div className="w-full max-w-[480px] shrink-0 animate-in fade-in slide-in-from-right-4 duration-200">
          {rightSlot}
        </div>
      )}
      </div>
    </div>
  );
};

interface SafeModePromptModalProps {
  visible: boolean;
  crashCount: number;
  lastReason: string | null;
  onChooseSafeMode: () => void;
  onChooseNoMap: () => void;
  onChooseNormal: () => void;
}

export const SafeModePromptModal: React.FC<SafeModePromptModalProps> = ({
  visible,
  crashCount,
  lastReason,
  onChooseSafeMode,
  onChooseNoMap,
  onChooseNormal,
}) => {
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-[450] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 text-zinc-100">
      <div className="w-full max-w-[480px] rounded-2xl bg-zinc-950 border border-amber-500/40 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
        <div className="px-5 pt-5 pb-4 border-b border-zinc-800/80 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[16px] font-semibold text-white">
              Startup Recovery — Safe Mode
            </h2>
            <p className="text-[12.5px] text-zinc-400 leading-relaxed">
              StitchDVR didn&apos;t finish starting cleanly on the last{" "}
              <span className="text-amber-300 font-semibold">{crashCount}</span> launches
              {lastReason ? ` (${lastReason})` : ""}. Nothing has been loaded yet so you
              can safely recover.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-2.5">
          <button
            type="button"
            onClick={onChooseSafeMode}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/45 text-left transition-colors cursor-pointer"
          >
            <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold text-amber-100">
                Load in Safe Mode (Recommended)
              </div>
              <div className="text-[11.5px] text-amber-200/75">
                Skip auto-loading albums, player media, and the map so you can export your config or remove problematic albums.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onChooseNoMap}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-left transition-colors cursor-pointer"
          >
            <Ban className="w-5 h-5 text-cyan-400 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold text-zinc-100">
                Load Without Map
              </div>
              <div className="text-[11.5px] text-zinc-400">
                Resume normally, but skip loading map data in case the map caused the crash.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onChooseNormal}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl bg-zinc-900/50 hover:bg-zinc-800/70 border border-zinc-800 text-left transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 text-zinc-400 shrink-0" />
            <div>
              <div className="text-[12.5px] font-medium text-zinc-300">
                Try Normal Launch
              </div>
              <div className="text-[11px] text-zinc-500">
                Reset crash counter and load albums, configuration, and map as usual.
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
