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

export const showAppToast = (
  optionsOrMessage:
    | {
        title?: string;
        message: string;
        variant?: AppToastVariant;
        durationMs?: number;
      }
    | string,
  variantArg?: AppToastVariant,
): void => {
  if (typeof window === "undefined") return;
  const opts =
    typeof optionsOrMessage === "string"
      ? { message: optionsOrMessage, variant: variantArg }
      : optionsOrMessage;
  const detail: AppToastItem = {
    id: `toast_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: opts.title,
    message: opts.message,
    variant: opts.variant ?? "info",
    durationMs: opts.durationMs ?? 3200,
    createdAt: Date.now(),
  };
  window.dispatchEvent(new CustomEvent<AppToastItem>(APP_TOAST_EVENT, { detail }));
};
