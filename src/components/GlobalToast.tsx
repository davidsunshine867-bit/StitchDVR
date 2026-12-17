import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { APP_TOAST_EVENT, AppToastItem } from "../toastUtils";

export const GlobalToast: React.FC = () => {
  const [toasts, setToasts] = useState<AppToastItem[]>([]);

  useEffect(() => {
    const timers = new Map<string, number>();

    const handleToast = (e: Event) => {
      const detail = (e as CustomEvent<AppToastItem>).detail;
      if (!detail) return;
      setToasts((prev) => [...prev.slice(-3), detail]);
      const t = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== detail.id));
        timers.delete(detail.id);
      }, detail.durationMs);
      timers.set(detail.id, t);
    };

    window.addEventListener(APP_TOAST_EVENT, handleToast);
    return () => {
      window.removeEventListener(APP_TOAST_EVENT, handleToast);
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[280] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-2 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((toast) => {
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
            </div>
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
        );
      })}
    </div>
  );
};
