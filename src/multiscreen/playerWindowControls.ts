import { isTauriDesktop } from "../platformFs";

async function invokeWindow<T>(command: string, args: Record<string, unknown>): Promise<T | null> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(command, args);
  } catch (err) {
    console.warn(`${command} failed:`, err);
    return null;
  }
}

/** Resolves to true when the undocked player window is now in the requested state. */
export async function setPlayerWindowFullscreen(win: Window, fullscreen: boolean): Promise<boolean> {
  if (isTauriDesktop()) {
    return Boolean(
      await invokeWindow<boolean>("set_detached_panel_fullscreen", { panelId: "player", fullscreen }),
    );
  }
  try {
    if (fullscreen) await win.document.documentElement.requestFullscreen();
    else if (win.document.fullscreenElement) await win.document.exitFullscreen();
    return true;
  } catch (err) {
    console.warn("Undocked player fullscreen failed:", err);
    return false;
  }
}

export async function isPlayerWindowFullscreen(win: Window): Promise<boolean> {
  if (isTauriDesktop()) {
    return Boolean(
      await invokeWindow<boolean>("is_detached_panel_fullscreen", { panelId: "player" }),
    );
  }
  try {
    return Boolean(win.document.fullscreenElement);
  } catch {
    return false;
  }
}

/** Resolves to the new maximized state, or null where the shell cannot maximize. */
export async function togglePlayerWindowMaximized(): Promise<boolean | null> {
  if (!isTauriDesktop()) return null;
  return invokeWindow<boolean>("toggle_detached_panel_maximized", { panelId: "player" });
}
