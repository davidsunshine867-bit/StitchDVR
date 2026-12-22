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

export const enterFullscreenNative = async (): Promise<boolean> => {
  const appWindow = await getTauriAppWindow();
  if (appWindow) {
    try {
      const isCurrentlyFullscreen = await appWindow.isFullscreen();
      if (!isCurrentlyFullscreen) {
        await appWindow.setFullscreen(true);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("stitch-fullscreen-change", { detail: { isFullscreen: true } })
        );
      }
      return true;
    } catch (err) {
      console.warn("Tauri enterFullscreen failed, attempting browser fallback:", err);
    }
  }

  try {
    if (typeof document === "undefined") return false;
    if (isDomFullscreenActive()) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("stitch-fullscreen-change", { detail: { isFullscreen: true } })
        );
      }
      return true;
    }
    if (!isDomFullscreenSupported()) return false;
    const el = document.documentElement;
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if ((el as any).webkitRequestFullscreen) {
      await (el as any).webkitRequestFullscreen();
    } else if ((el as any).msRequestFullscreen) {
      await (el as any).msRequestFullscreen();
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("stitch-fullscreen-change", { detail: { isFullscreen: true } })
      );
    }
    return true;
  } catch (err) {
    console.warn("Browser enterFullscreen failed:", err);
    return false;
  }
};

export const exitFullscreenNative = async (force = false): Promise<boolean> => {
  if (!force && isStitchPlayerLocked()) {
    return false;
  }

  let didExit = false;

  // 1. Tauri v2 Native Window Management
  const appWindow = await getTauriAppWindow();
  if (appWindow) {
    try {
      const isCurrentlyFullscreen = await appWindow.isFullscreen();
      if (isCurrentlyFullscreen) {
        await appWindow.setFullscreen(false);
        didExit = true;
      }
    } catch (err) {
      console.warn("Tauri exitFullscreen failed, checking browser:", err);
    }
  }

  // 2. Browser DOM Fullscreen Fallback
  try {
    if (isDomFullscreenActive()) {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if ((document as any).webkitExitFullscreen) {
        await (document as any).webkitExitFullscreen();
      } else if ((document as any).msExitFullscreen) {
        await (document as any).msExitFullscreen();
      }
      didExit = true;
    }
  } catch (err) {
    console.warn("Browser exitFullscreen failed:", err);
  }

  if (didExit && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("stitch-fullscreen-change", { detail: { isFullscreen: false } })
    );
  }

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

