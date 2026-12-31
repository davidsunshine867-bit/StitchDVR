/** Arrow keys move between everything that can be opened, as on a TV remote. */

type Direction = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

export const isArrow = (key: string): key is Direction =>
  key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";

const targetsIn = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>("[data-nav]:not(:disabled)")].filter((el) => el.offsetParent !== null);

export function moveFocus(root: HTMLElement, direction: Direction): void {
  const targets = targetsIn(root);
  if (targets.length === 0) return;
  const active = root.ownerDocument.activeElement as HTMLElement | null;
  let next: HTMLElement | null = null;
  if (!active || !targets.includes(active)) {
    next = targets.find((el) => el.hasAttribute("data-nav-first")) ?? targets[0];
  } else {
    const from = active.getBoundingClientRect();
    const isSideways = direction === "ArrowLeft" || direction === "ArrowRight";
    const isForward = direction === "ArrowRight" || direction === "ArrowDown";
    const row = active.closest("[data-nav-row]");
    let best = Infinity;
    for (const el of targets) {
      if (el === active) continue;
      // Left and right stay in a shelf, instead of jumping to another one at its end.
      if (isSideways && row && el.closest("[data-nav-row]") !== row) continue;
      const to = el.getBoundingClientRect();
      const along = isSideways
        ? isForward ? to.left - from.right : from.left - to.right
        : isForward ? to.top - from.bottom : from.top - to.bottom;
      if (along < -4) continue;
      const across = isSideways
        ? Math.max(0, to.top - from.bottom, from.top - to.bottom)
        : Math.max(0, to.left - from.right, from.left - to.right);
      const offset = isSideways ? Math.abs(to.top - from.top) : Math.abs(to.left - from.left);
      if (isSideways && across > 0) continue;
      const score = Math.max(0, along) + across * 3 + offset * 0.2;
      if (score < best) {
        best = score;
        next = el;
      }
    }
  }
  if (!next) return;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
}
