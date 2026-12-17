export type AppToastVariant = "info" | "success" | "warning" | "error";

export interface AppToastItem {
  id: string;
  title?: string;
  message: string;
  variant: AppToastVariant;
  durationMs: number;
  createdAt: number;
}

export const APP_TOAST_EVENT = "stitch-app-toast";

export const showAppToast = (options: {
  title?: string;
  message: string;
  variant?: AppToastVariant;
  durationMs?: number;
}): void => {
  if (typeof window === "undefined") return;
  const detail: AppToastItem = {
    id: `toast_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: options.title,
    message: options.message,
    variant: options.variant ?? "info",
    durationMs: options.durationMs ?? 3200,
    createdAt: Date.now(),
  };
  window.dispatchEvent(new CustomEvent<AppToastItem>(APP_TOAST_EVENT, { detail }));
};
