/**
 * Lets a same-origin child window (the undocked player) share the app's global input handlers.
 *
 * The undocked player is rendered by this window's React tree into another window's document, so
 * hotkeys, drags and click-outside handlers registered on this `window` / `document` would never
 * hear events that happen over there. We remember those registrations and attach the very same
 * listeners to every connected child window, for as long as it stays open.
 *
 * Must be imported before anything registers listeners (first import in main.tsx).
 */
const MIRRORED_TYPES = new Set([
  "pointerdown", "pointermove", "pointerup", "pointercancel",
  "mousedown", "mousemove", "mouseup", "click", "dblclick", "contextmenu",
  "keydown", "keyup", "keypress", "wheel",
  "touchstart", "touchmove", "touchend", "touchcancel",
]);

type Side = "window" | "document";
interface ListenerRecord {
  side: Side;
  type: string;
  listener: EventListenerOrEventListenerObject;
  capture: boolean;
  options?: boolean | AddEventListenerOptions;
}

const records: ListenerRecord[] = [];
const connected = new Set<Window>();

const captureOf = (o?: boolean | EventListenerOptions) =>
  typeof o === "boolean" ? o : Boolean(o?.capture);

const targetIn = (win: Window, side: Side): EventTarget | null => {
  try {
    return side === "window" ? win : win.document;
  } catch {
    return null;
  }
};

const attach = (win: Window, r: ListenerRecord) => {
  targetIn(win, r.side)?.addEventListener(r.type, r.listener, r.options);
};

const patch = (target: Window | Document, side: Side) => {
  const nativeAdd = target.addEventListener.bind(target) as EventTarget["addEventListener"];
  const nativeRemove = target.removeEventListener.bind(target) as EventTarget["removeEventListener"];

  (target as EventTarget).addEventListener = (type, listener, options) => {
    nativeAdd(type, listener, options);
    if (!listener || !MIRRORED_TYPES.has(type)) return;
    if (typeof options === "object" && options && (options.once || options.signal)) return;
    const capture = captureOf(options);
    const known = records.some(
      (r) => r.side === side && r.type === type && r.listener === listener && r.capture === capture,
    );
    if (known) return;
    const record: ListenerRecord = { side, type, listener, capture, options };
    records.push(record);
    connected.forEach((win) => attach(win, record));
  };

  (target as EventTarget).removeEventListener = (type, listener, options) => {
    nativeRemove(type, listener, options);
    if (!listener || !MIRRORED_TYPES.has(type)) return;
    const capture = captureOf(options);
    const idx = records.findIndex(
      (r) => r.side === side && r.type === type && r.listener === listener && r.capture === capture,
    );
    if (idx < 0) return;
    records.splice(idx, 1);
    connected.forEach((win) =>
      targetIn(win, side)?.removeEventListener(type, listener, capture),
    );
  };
};

if (typeof window !== "undefined" && !(window as any).__STITCH_INPUT_BRIDGE__) {
  (window as any).__STITCH_INPUT_BRIDGE__ = true;
  patch(window, "window");
  patch(document, "document");
}

/** Safe to call again after the child window swaps its document: duplicates are ignored. */
export function connectInputWindow(win: Window): void {
  connected.add(win);
  records.forEach((r) => attach(win, r));
}

export function disconnectInputWindow(win: Window): void {
  connected.delete(win);
  records.forEach((r) => {
    try {
      targetIn(win, r.side)?.removeEventListener(r.type, r.listener, r.capture);
    } catch {
      // window already gone
    }
  });
}

/** True when an input event happened in another window than this one. */
export function isEventFromOtherWindow(e: Event | { view?: unknown }): boolean {
  const view = (e as UIEvent).view;
  return Boolean(view) && view !== window;
}
