import { isTauriDesktop } from "../platformFs";
import type { PanelPopupHandle } from "./panelPopup";

async function invokeWindow<T>(command: string, args: Record<string, unknown>): Promise<T | null> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(command, args);
  } catch (err) {
    console.warn(`${command} failed:`, err);
    return null;
  }
}

/** Resolves to true when the undocked window is now in the requested state. */
export async function setPanelWindowFullscreen(
  { panelId, win }: PanelPopupHandle,
  fullscreen: boolean,
): Promise<boolean> {
  if (isTauriDesktop()) {
    return Boolean(
      await invokeWindow<boolean>("set_detached_panel_fullscreen", { panelId, fullscreen }),
    );
  }
  try {
    if (fullscreen) await win.document.documentElement.requestFullscreen();
    else if (win.document.fullscreenElement) await win.document.exitFullscreen();
    return true;
  } catch (err) {
    console.warn("Undocked window full screen failed:", err);
    return false;
  }
}

export async function isPanelWindowFullscreen({ panelId, win }: PanelPopupHandle): Promise<boolean> {
  if (isTauriDesktop()) {
    return Boolean(
      await invokeWindow<boolean>("is_detached_panel_fullscreen", { panelId }),
    );
  }
  try {
    return Boolean(win.document.fullscreenElement);
  } catch {
    return false;
  }
}

/** Resolves to the new maximized state, or null where the shell cannot maximize. */
export async function togglePanelWindowMaximized({
  panelId,
}: PanelPopupHandle): Promise<boolean | null> {
  if (!isTauriDesktop()) return null;
  return invokeWindow<boolean>("toggle_detached_panel_maximized", { panelId });
}
