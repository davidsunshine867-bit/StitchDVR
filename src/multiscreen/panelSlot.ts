/**
 * A slot is a stable element that a screen is rendered into. Moving the slot to another place, or
 * to another window, keeps the screen's state: React never notices the move.
 */
export function createSlot(className = ""): HTMLDivElement {
  const el = document.createElement("div");
  el.className = `flex flex-col flex-1 min-h-0 min-w-0 w-full h-full ${className}`;
  // See panelPopup.ts: elements must always be made by this window's document.
  Object.defineProperty(el, "ownerDocument", { configurable: true, get: () => document });
  return el;
}

/** Moving an element resets its scroll positions, so they are put back afterwards. */
export function moveSlot(slot: HTMLElement, target: HTMLElement): void {
  if (slot.parentNode === target) return;
  const scrolled: Array<[Element, number, number]> = [];
  slot.querySelectorAll("*").forEach((el) => {
    if (el.scrollTop || el.scrollLeft) scrolled.push([el, el.scrollTop, el.scrollLeft]);
  });
  target.appendChild(slot);
  const restore = () => {
    for (const [el, top, left] of scrolled) {
      el.scrollTop = top;
      el.scrollLeft = left;
    }
  };
  restore();
  if (scrolled.length > 0) window.requestAnimationFrame(restore);
}
