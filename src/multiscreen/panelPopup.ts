import { flushSync } from "react-dom";
import { isTauriDesktop } from "../platformFs";
import { nativeCloseDetachedPanel } from "./multiScreenStore";
import type { DockablePanelId, ToolWindowId } from "./multiScreenTypes";
import { POPUP_ROOT_ID } from "./surfaceContext";
import { connectInputWindow, disconnectInputWindow } from "./inputBridge";

/** The desktop shell only allows window.open() for these addresses (see multiscreen.rs). */
const popupUrl = (panelId: DockablePanelId | ToolWindowId) => `about:blank#stitch-${panelId}`;

export interface PanelPopupHandle {
  panelId: DockablePanelId | ToolWindowId;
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

const popupWindows = new Set<Window>();
let stopSharingFrames: (() => void) | null = null;

/**
 * While something is undocked, whichever window is still painting drives animation frames, so
 * minimizing the main window does not freeze the playback clock or the map.
 */
function installSharedFrames(): () => void {
  const nativeRaf = window.requestAnimationFrame;
  const nativeCancel = window.cancelAnimationFrame;
  const ID_BASE = 1_000_000_000;
  let nextId = ID_BASE;
  const pending = new Map<
    number,
    { cb: FrameRequestCallback; own: number; others: Array<[Window, number]> }
  >();

  const settle = (id: number) => {
    const p = pending.get(id);
    if (!p) return null;
    pending.delete(id);
    nativeCancel.call(window, p.own);
    for (const [win, handle] of p.others) {
      try {
        win.cancelAnimationFrame(handle);
      } catch {
        // popup gone
      }
    }
    return p;
  };

  window.requestAnimationFrame = (cb) => {
    const id = ++nextId;
    const run = () => settle(id)?.cb(performance.now());
    const own = nativeRaf.call(window, run);
    const others: Array<[Window, number]> = [];
    popupWindows.forEach((win) => {
      try {
        if (!win.closed) others.push([win, win.requestAnimationFrame(run)]);
      } catch {
        // popup gone
      }
    });
    pending.set(id, { cb, own, others });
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

function shareAnimationFrames(popup: Window): () => void {
  popupWindows.add(popup);
  if (!stopSharingFrames) stopSharingFrames = installSharedFrames();
  return () => {
    popupWindows.delete(popup);
    if (popupWindows.size === 0) {
      stopSharingFrames?.();
      stopSharingFrames = null;
    }
  };
}

/** Local files are served to the main window; should an undocked window be refused one, pass it on. */
function retryImageFromMainWindow(e: Event) {
  const img = e.target as HTMLImageElement | null;
  if (img?.nodeName !== "IMG" || img.dataset.retried || !/asset[.:]/.test(img.src)) return;
  const src = img.src;
  img.dataset.retried = "1";
  void fetch(src)
    .then((r) => (r.ok ? r.blob() : null))
    .then((blob) => {
      if (!blob || img.src !== src) return;
      const url = URL.createObjectURL(blob);
      img.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
      img.src = url;
    })
    .catch(() => {})
    .finally(() => {
      delete img.dataset.retried;
    });
}

/** The shell opens web links in the default browser, but only for clicks in the main window. */
function openWebLink(e: MouseEvent) {
  const link = (e.target as Element | null)?.closest?.("a") as HTMLAnchorElement | null;
  if (!link || link.target !== "_blank" || !/^https?:/i.test(link.href)) return;
  e.preventDefault();
  e.stopPropagation();
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("plugin:shell|open", { path: link.href }))
    .catch((err) => console.warn("Could not open the link:", err));
}

/**
 * Opens an undocked window. It is a blank page that this window's React tree draws into, so it
 * shows the real screen with the real data, not a copy. Must run inside the click that asked for it.
 * Returns null when the window could not be opened.
 */
export function openPanelPopup(opts: {
  panelId: DockablePanelId | ToolWindowId;
  title: string;
  width: number;
  height: number;
  onClosed: () => void;
}): PanelPopupHandle | null {
  const win = window.open(
    popupUrl(opts.panelId),
    `stitch_${opts.panelId}_${Date.now()}`,
    `popup=yes,width=${Math.round(opts.width)},height=${Math.round(opts.height)}`,
  );
  if (!win) return null;

  const host = document.createElement("div");
  host.id = POPUP_ROOT_ID;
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
    doc.title = opts.title;
    styleEl = doc.createElement("style");
    doc.head.appendChild(styleEl);
    syncStyles();
    syncAttributes();
    host.style.visibility = "";
    host.style.pointerEvents = "";
    doc.body.appendChild(host);
    connectInputWindow(win);
    win.addEventListener("pagehide", onPageHide);
    doc.addEventListener("error", retryImageFromMainWindow, true);
    if (isTauriDesktop()) doc.addEventListener("click", openWebLink, true);
  };

  const headObserver = new MutationObserver(() => {
    if (!styleTimer) styleTimer = window.setTimeout(syncStyles, 60);
  });
  const attrObserver = new MutationObserver(syncAttributes);
  const stopSharing = shareAnimationFrames(win);

  // A canvas goes blank for good if its window closes around it, so everything is taken out first.
  const rescueContent = () => {
    if (host.ownerDocument.body.contains(host)) return;
    host.style.visibility = "hidden";
    host.style.pointerEvents = "none";
    document.body.appendChild(host);
  };

  const finish = () => {
    if (done) return;
    done = true;
    rescueContent();
    window.clearInterval(poll);
    window.clearTimeout(styleTimer);
    headObserver.disconnect();
    attrObserver.disconnect();
    window.removeEventListener("pagehide", closeWindow);
    stopSharing();
    disconnectInputWindow(win);
    unlistenClose?.();
    flushSync(opts.onClosed);
    host.remove();
  };

  function closeWindow() {
    finish();
    if (isTauriDesktop()) {
      // The shell owns this window; window.close() would only remove its contents.
      void nativeCloseDetachedPanel(opts.panelId);
    } else {
      try {
        win!.close();
      } catch {
        // already gone
      }
    }
  }

  function onPageHide() {
    // Also fires when the blank document is swapped, so check whether the window really closed.
    if (done) return;
    rescueContent();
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

  // The shell asks before it closes the window, see multiscreen.rs.
  let unlistenClose: (() => void) | null = null;
  if (isTauriDesktop()) {
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<string>("stitch-dock-close-requested", (e) => {
          if (e.payload === opts.panelId) closeWindow();
        }),
      )
      .then((unlisten) => {
        if (done) unlisten();
        else unlistenClose = unlisten;
      })
      .catch((err) => console.warn("Could not follow the undocked window:", err));
  }

  return { panelId: opts.panelId, win, host, close: closeWindow };
}
