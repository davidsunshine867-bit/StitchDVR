import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FolderOpen, HelpCircle, Info, X, XCircle } from "lucide-react";
import { useIsWindowFullscreen } from "../fullscreenState";
import { requestOpenHotkeyHints } from "../hotkeys";
import { APP_TOAST_EVENT, AppToastItem } from "../toastUtils";

const isError = (toast: AppToastItem) => toast.variant === "error" || toast.variant === "warning";

export const GlobalToast: React.FC = () => {
  const [toasts, setToasts] = useState<AppToastItem[]>([]);
  const isFullscreen = useIsWindowFullscreen(window);
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;
  /** Errors from full screen, which are told only after it is left. */
  const heldRef = useRef<AppToastItem[]>([]);
  const showRef = useRef<(toast: AppToastItem) => void>(() => {});

  useEffect(() => {
    if (isFullscreen) return;
    const held = heldRef.current;
    heldRef.current = [];
    held.forEach((toast) => showRef.current(toast));
  }, [isFullscreen]);

  useEffect(() => {
    const timers = new Map<string, number>();

    const show = (detail: AppToastItem) => {
      if (isFullscreenRef.current && isError(detail)) {
        const others = heldRef.current.filter((t) => t.message !== detail.message);
        heldRef.current = [...others.slice(-3), detail];
        return;
      }
      setToasts((prev) => [...prev.slice(-3), detail]);
      const t = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== detail.id));
        timers.delete(detail.id);
      }, detail.durationMs);
      timers.set(detail.id, t);
    };
    showRef.current = show;
    const handleToast = (e: Event) => {
      const detail = (e as CustomEvent<AppToastItem>).detail;
      if (detail) show(detail);
    };

    window.addEventListener(APP_TOAST_EVENT, handleToast);
    return () => {
      window.removeEventListener(APP_TOAST_EVENT, handleToast);
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const visible = isFullscreen ? toasts.filter((t) => !isError(t)) : toasts;
  if (visible.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[280] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-2 sm:px-0"
      aria-live="polite"
    >
      {visible.map((toast) => {
        const borderClass =
          toast.variant === "success"
            ? "border-emerald-500/60 bg-zinc-950/95"
            : toast.variant === "error"
            ? "border-red-500/60 bg-zinc-950/95"
            : toast.variant === "warning"
            ? "border-amber-500/60 bg-zinc-950/95"
            : "border-blue-500/50 bg-zinc-950/95";

        const Icon =
          toast.variant === "success"
            ? CheckCircle2
            : toast.variant === "error"
            ? XCircle
            : toast.variant === "warning"
            ? AlertTriangle
            : Info;

        const iconColor =
          toast.variant === "success"
            ? "text-emerald-400"
            : toast.variant === "error"
            ? "text-red-400"
            : toast.variant === "warning"
            ? "text-amber-400"
            : "text-blue-400";

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border ${borderClass} px-3.5 py-2.5 shadow-2xl backdrop-blur-md text-xs text-zinc-100 animate-in fade-in slide-in-from-bottom-2 duration-150`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              {toast.title && (
                <div className="font-semibold text-white text-[12px] leading-tight">
                  {toast.title}
                </div>
              )}
              <div className="text-zinc-300 text-[11px] leading-snug break-words">
                {toast.message}
              </div>
              {toast.actionLabel && toast.onAction && (
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toast.onAction?.()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{toast.actionLabel}</span>
                  </button>
                </div>
              )}
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {toast.showHotkeyHintsButton && (
                <button
                  type="button"
                  onClick={() => {
                    requestOpenHotkeyHints("player", window);
                    setToasts((prev) => prev.filter((item) => item.id !== toast.id));
                  }}
                  className="text-sky-400 hover:text-sky-200 hover:bg-sky-500/15 p-0.5 rounded transition-colors cursor-pointer shrink-0"
                  title="Show all hot keys (unhide & unsnooze hints card)"
                  aria-label="Show hot keys hints card"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== toast.id))
                }
                className="text-zinc-500 hover:text-white p-0.5 rounded transition-colors cursor-pointer shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
