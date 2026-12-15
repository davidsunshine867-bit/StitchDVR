import React, { useEffect, useState } from "react";
import { Gauge, X, Check } from "lucide-react";
import { safeLocalStorage } from "../utils";
import { isTauriEnvironment } from "../tauriWindowUtils";
import {
  LIQUIDFLOW_ONBOARDED_STORAGE_KEY,
  TargetFrameRatePreset,
  getPerformanceSettings,
  runPerformanceDetection,
  savePerformanceSettings,
} from "../performanceSettings";

interface AdvisorPromptState {
  gpuName: string;
  detectedHz: number;
}

export const LiquidFlowAdvisorToast: React.FC = () => {
  const [prompt, setPrompt] = useState<AdvisorPromptState | null>(null);

  useEffect(() => {
    if (!isTauriEnvironment()) return;

    const alreadyOnboarded = safeLocalStorage.getItem(LIQUIDFLOW_ONBOARDED_STORAGE_KEY);
    if (alreadyOnboarded) return;

    const currentSettings = getPerformanceSettings();
    if (currentSettings.liquidFlowEnabled) {
      safeLocalStorage.setItem(LIQUIDFLOW_ONBOARDED_STORAGE_KEY, "enabled");
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void runPerformanceDetection(currentSettings).then((caps) => {
        if (cancelled) return;
        if (!caps.isDesktopTauri) return;
        if (!caps.isCapableDiscreteGpu) return;
        const latestSettings = getPerformanceSettings();
        if (latestSettings.liquidFlowEnabled) return;
        if (safeLocalStorage.getItem(LIQUIDFLOW_ONBOARDED_STORAGE_KEY)) return;

        const hz = Math.max(60, Math.min(240, Math.round(caps.displayRefreshRateHz ?? 60)));
        setPrompt({
          gpuName: caps.gpuCleanName || caps.gpuVendorLabel || "Discrete GPU",
          detectedHz: hz,
        });
      });
    }, 900);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!prompt) return null;

  const handleEnable = () => {
    const hz = prompt.detectedHz;
    let preset: TargetFrameRatePreset = "match-monitor";
    if (hz === 60 || hz === 120 || hz === 144 || hz === 240) {
      preset = String(hz) as TargetFrameRatePreset;
    }
    savePerformanceSettings({
      liquidFlowEnabled: true,
      liquidFlowMethod: "fast",
      targetFrameRatePreset: preset,
      customTargetFps: hz,
    });
    safeLocalStorage.setItem(LIQUIDFLOW_ONBOARDED_STORAGE_KEY, "enabled");
    setPrompt(null);
  };

  const handleDismiss = () => {
    safeLocalStorage.setItem(LIQUIDFLOW_ONBOARDED_STORAGE_KEY, "dismissed");
    setPrompt(null);
  };

  return (
    <div
      role="dialog"
      aria-label="LiquidFlow Hardware Optimization Advisor"
      className="fixed bottom-5 right-5 z-[140] max-w-md w-[calc(100vw-2.5rem)] bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.75)] p-4 text-zinc-100 select-none animate-fadeIn"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <Gauge className="w-4 h-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-mono uppercase tracking-wider text-zinc-400">
              LiquidFlow Hardware Advisor
            </div>
            <h3 className="text-sm font-semibold text-white leading-snug">
              {prompt.gpuName} Detected
            </h3>
            <p className="text-xs text-zinc-300 leading-relaxed tabular-nums">
              <span className="font-medium text-blue-300">
                Optimization Suggested: Enable LiquidFlow @ {prompt.detectedHz}Hz
              </span>{" "}
              — Starts in Fast Optical Flow for instant smooth playback up to {prompt.detectedHz}Hz. You can switch between Fast Optical Flow and RIFE (Vulkan) anytime in Player controls or Settings &rarr; LiquidFlow.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss hardware advisor"
          className="text-zinc-500 hover:text-zinc-200 p-1 rounded-md hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 mt-4 pt-3 border-t border-zinc-800/80">
        <button
          type="button"
          onClick={handleDismiss}
          className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          Maybe Later
        </button>
        <button
          type="button"
          onClick={handleEnable}
          className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Enable LiquidFlow @ {prompt.detectedHz}Hz</span>
        </button>
      </div>
    </div>
  );
};

export default LiquidFlowAdvisorToast;
