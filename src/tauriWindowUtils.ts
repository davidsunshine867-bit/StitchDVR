/**
 * Checks whether the app is executing inside a Tauri v2 native desktop shell.
 */
export const isTauriEnvironment = (): boolean => {
  if (typeof window === "undefined") return false;
  return Boolean(
    (window as any).__TAURI_INTERNALS__?.metadata?.currentWindow ||
    (window as any).__TAURI__
  );
};

/**
 * Safely retrieves the Tauri current window instance.
 */
export const getTauriAppWindow = async () => {
  if (!isTauriEnvironment()) return null;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return getCurrentWindow();
  } catch (err) {
    console.warn("Tauri getCurrentWindow() invocation failed:", err);
    return null;
  }
};

/**
 * Returns true if any browser DOM element is currently in fullscreen mode.
 */
export const isDomFullscreenActive = (): boolean => {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).msFullscreenElement
  );
};

/**
 * Check if fullscreen is currently active in either Tauri v2 native window or browser DOM.
 */
export const isFullscreenActive = async (): Promise<boolean> => {
  const domFs = isDomFullscreenActive();
  const appWindow = await getTauriAppWindow();
  if (appWindow) {
    try {
      const nativeFs = await appWindow.isFullscreen();
      return Boolean(nativeFs || domFs);
    } catch (err) {
      console.warn("Tauri isFullscreen check failed, checking DOM:", err);
    }
  }

  return domFs;
};

/**
 * Toggles fullscreen mode using Tauri v2 getCurrentWindow() if running in Tauri,
 * or standard browser document.documentElement.requestFullscreen() if running outside Tauri.
 */
export const isDomFullscreenSupported = (): boolean => {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.fullscreenEnabled ||
      (document as any).webkitFullscreenEnabled ||
      (document as any).msFullscreenEnabled
  );
};

/**
 * Returns true while the player control lock is engaged.
 */
export const isStitchPlayerLocked = (): boolean => {
  if (typeof window === "undefined") return false;
  return Boolean((window as any).__STITCH_PLAYER_LOCKED__);
};

/**
 * Engages or releases the native desktop kiosk lock guard (OS Windows-key/Alt-Tab/Esc
 * hook + 25ms focus/fullscreen recovery when locked in fullscreen mode).
 */
export const syncPinLockKioskGuard = async (
  locked: boolean,
  maintainFullscreen: boolean
): Promise<void> => {
  if (!isTauriEnvironment()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_pin_lock_kiosk_guard", {
      locked,
      maintainFullscreen,
    });
  } catch (err) {
    console.warn("syncPinLockKioskGuard failed:", err);
  }
};

/**
 * The page's own full screen needs a click, so at startup only the desktop shell can do it.
 * Resolves to false where there is no shell, or it refused.
 */
const setShellFullscreen = async (fullscreen: boolean): Promise<boolean> => {
  if (!isTauriEnvironment()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_main_window_fullscreen", { fullscreen });
    return true;
  } catch (err) {
    console.warn("set_main_window_fullscreen failed:", err);
    return false;
  }
};

const announceFullscreen = (isFullscreen: boolean) => {
  window.dispatchEvent(new CustomEvent("stitch-fullscreen-change", { detail: { isFullscreen } }));
};

export const enterFullscreenNative = async (): Promise<boolean> => {
  if (typeof document === "undefined") return false;
  if (await isFullscreenActive()) {
    announceFullscreen(true);
    return true;
  }
  const hasClicked = (navigator as any).userActivation?.isActive ?? true;
  if (isDomFullscreenSupported() && (hasClicked || !isTauriEnvironment())) {
    try {
      const el = document.documentElement as any;
      await (el.requestFullscreen ?? el.webkitRequestFullscreen ?? el.msRequestFullscreen).call(el);
      announceFullscreen(true);
      return true;
    } catch (err) {
      console.warn("Browser enterFullscreen failed:", err);
    }
  }
  if (!(await setShellFullscreen(true))) return false;
  announceFullscreen(true);
  return true;
};

export const exitFullscreenNative = async (force = false): Promise<boolean> => {
  if (!force && isStitchPlayerLocked()) {
    return false;
  }
  if (!(await isFullscreenActive())) return false;
  let didExit = false;
  if (isDomFullscreenActive()) {
    try {
      const doc = document as any;
      await (doc.exitFullscreen ?? doc.webkitExitFullscreen ?? doc.msExitFullscreen).call(doc);
      didExit = true;
    } catch (err) {
      console.warn("Browser exitFullscreen failed:", err);
    }
  }
  // Also when the page was in full screen: the window may have been so before it.
  if (await setShellFullscreen(false)) didExit = true;
  if (didExit) announceFullscreen(false);
  return didExit;
};

export const toggleFullscreenNative = async (force = false): Promise<boolean> => {
  const currentlyActive = await isFullscreenActive();
  if (currentlyActive) {
    if (!force && isStitchPlayerLocked()) {
      return true;
    }
    await exitFullscreenNative(force);
    return await isFullscreenActive();
  }
  const entered = await enterFullscreenNative();
  return entered ? true : await isFullscreenActive();
};

