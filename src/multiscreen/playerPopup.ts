import { isTauriDesktop } from "../platformFs";
import { nativeCloseDetachedPanel } from "./multiScreenStore";
import { connectInputWindow, disconnectInputWindow } from "./inputBridge";

/** The desktop shell only allows window.open() for this address (see multiscreen.rs). */
export const PLAYER_POPUP_URL = "about:blank#stitch-player";

export interface PlayerPopupHandle {
  win: Window;
  /** React portal container. Lives inside the popup's document. */
  host: HTMLElement;
  close: () => void;
}

function serializeStyles(): string {
  let css = "";
  for (const sheet of Array.from(document.styleSheets)) {
    const owner = sheet.ownerNode as HTMLElement | null;
    if (owner?.nodeName === "STYLE" && owner.textContent) {
      css += `${owner.textContent}\n`;
      continue;
    }
    try {
      for (const rule of Array.from(sheet.cssRules)) css += `${rule.cssText}\n`;
    } catch {
      // cross-origin sheet, not readable
    }
  }
  return css;
}

function copyAttributes(from: Element, to: Element) {
  for (const attr of Array.from(to.attributes)) {
    if (!from.hasAttribute(attr.name)) to.removeAttribute(attr.name);
  }
  for (const attr of Array.from(from.attributes)) {
    if (to.getAttribute(attr.name) !== attr.value) to.setAttribute(attr.name, attr.value);
  }
}

/**
 * While the player is undocked, whichever window is still painting drives animation frames, so
 * minimizing the main window does not freeze the playback clock.
 */
function shareAnimationFrames(popup: Window): () => void {
  const nativeRaf = window.requestAnimationFrame;
  const nativeCancel = window.cancelAnimationFrame;
  const ID_BASE = 1_000_000_000;
  let nextId = ID_BASE;
  const pending = new Map<number, { cb: FrameRequestCallback; own: number; other: number }>();

  const settle = (id: number) => {
    const p = pending.get(id);
    if (!p) return null;
    pending.delete(id);
    nativeCancel.call(window, p.own);
    try {
      if (p.other) popup.cancelAnimationFrame(p.other);
    } catch {
      // popup gone
    }
    return p;
  };

  window.requestAnimationFrame = (cb) => {
    const id = ++nextId;
    const run = () => settle(id)?.cb(performance.now());
    const own = nativeRaf.call(window, run);
    let other = 0;
    try {
      if (!popup.closed) other = popup.requestAnimationFrame(run);
    } catch {
      // popup gone
    }
    pending.set(id, { cb, own, other });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    if (id > ID_BASE) settle(id);
    else nativeCancel.call(window, id);
  };

  return () => {
    window.requestAnimationFrame = nativeRaf;
    // Frames still pending keep their own-window registration; keep honouring their ids.
    window.cancelAnimationFrame = (id) => {
      if (id > ID_BASE) settle(id);
      else nativeCancel.call(window, id);
    };
  };
}

/**
 * Opens the undocked player window. Must run inside the click that asked for it.
 * Returns null when the window could not be opened.
 */
export function openPlayerPopup(opts: {
  width: number;
  height: number;
  onClosed: () => void;
}): PlayerPopupHandle | null {
  const win = window.open(
    PLAYER_POPUP_URL,
    `stitch_player_${Date.now()}`,
    `popup=yes,width=${Math.round(opts.width)},height=${Math.round(opts.height)}`,
  );
  if (!win) return null;

  const host = document.createElement("div");
  host.id = "stitch-player-popup-root";
  host.style.cssText = "position:fixed;inset:0;display:flex;flex-direction:column;background:#000;";
  // React creates elements with container.ownerDocument. Keep them made by this window, so that
  // `instanceof HTMLElement` checks hold and nothing depends on the popup's lifetime.
  Object.defineProperty(host, "ownerDocument", { configurable: true, get: () => document });

  let currentDoc: Document | null = null;
  let styleEl: HTMLStyleElement | null = null;
  let styleTimer = 0;
  let done = false;

  const syncAttributes = () => {
    if (!currentDoc?.body) return;
    copyAttributes(document.documentElement, currentDoc.documentElement);
    copyAttributes(document.body, currentDoc.body);
    currentDoc.body.style.margin = "0";
    currentDoc.body.style.background = "#000";
    currentDoc.body.style.overflow = "hidden";
  };

  const syncStyles = () => {
    styleTimer = 0;
    if (styleEl) styleEl.textContent = serializeStyles();
  };

  // The browser may swap the initial blank document once the window is ready, so mount again
  // whenever the document changes.
  const ensureMounted = () => {
    const doc = win.document;
    if (!doc?.body || !doc.head) return;
    if (doc === currentDoc && doc.body.contains(host)) return;
    currentDoc = doc;
    doc.title = "StitchDVR Player";
    styleEl = doc.createElement("style");
    doc.head.appendChild(styleEl);
    syncStyles();
    syncAttributes();
    doc.body.appendChild(host);
    connectInputWindow(win);
    win.addEventListener("pagehide", onPageHide);
  };

  const headObserver = new MutationObserver(() => {
    if (!styleTimer) styleTimer = window.setTimeout(syncStyles, 60);
  });
  const attrObserver = new MutationObserver(syncAttributes);
  const stopSharing = shareAnimationFrames(win);

  const finish = () => {
    if (done) return;
    done = true;
    window.clearInterval(poll);
    window.clearTimeout(styleTimer);
    headObserver.disconnect();
    attrObserver.disconnect();
    window.removeEventListener("pagehide", closeWindow);
    stopSharing();
    disconnectInputWindow(win);
    opts.onClosed();
  };

  function closeWindow() {
    if (isTauriDesktop()) {
      // The shell owns this window; window.close() would only remove its contents.
      void nativeCloseDetachedPanel("player");
    } else {
      try {
        win!.close();
      } catch {
        // already gone
      }
    }
    finish();
  }

  function onPageHide() {
    // Also fires when the blank document is swapped, so check whether the window really closed.
    window.setTimeout(() => {
      if (win!.closed) finish();
    }, 0);
  }

  const tick = () => {
    if (done) return;
    if (win.closed) {
      finish();
      return;
    }
    try {
      ensureMounted();
    } catch {
      // document not reachable yet
    }
  };
  const poll = window.setInterval(tick, 150);

  headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
  attrObserver.observe(document.documentElement, { attributes: true });
  attrObserver.observe(document.body, { attributes: true });
  window.addEventListener("pagehide", closeWindow);
  tick();

  return { win, host, close: closeWindow };
}
