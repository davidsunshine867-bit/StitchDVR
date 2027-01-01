import type React from "react";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { eventWindow } from "../multiscreen/surfaceContext";
import { safeLocalStorage } from "../utils";

const PLACE_KEY = "stitch_dvr_cinema_bar_place_v1";
const GAP = 8;
const DRAG_STARTS_AT_PX = 5;

/** Where the bar is, as a share of the room it has, so that it fits every window size. */
interface Place {
  x: number;
  y: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), v));

const readPlace = (): Place | null => {
  try {
    const p = JSON.parse(safeLocalStorage.getItem(PLACE_KEY) || "null");
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) } : null;
  } catch {
    return null;
  }
};

const touches = (a: Box, b: Box) =>
  a.left < b.left + b.width + GAP &&
  b.left < a.left + a.width + GAP &&
  a.top < b.top + b.height + GAP &&
  b.top < a.top + a.height + GAP;

const buttonRows = (stage: HTMLElement) =>
  Array.from(stage.querySelectorAll<HTMLElement>("[data-player-buttons]"));

/** Where a row of buttons belongs, without the shift that this bar gives it. */
const homeOf = (row: HTMLElement): Box => ({
  left: row.offsetLeft,
  top: parseFloat(row.style.top) || 0,
  width: row.offsetWidth,
  height: row.offsetHeight,
});

const shiftRow = (row: HTMLElement, px: number) => {
  const next = px ? `0px ${Math.round(px)}px` : "";
  if (row.style.translate !== next) row.style.translate = next;
};

/**
 * Lets the bar be dragged anywhere on the picture and remembers the place. The button rows at the
 * top slide out of its way, and it stays above the controls at the bottom, so nothing is covered.
 */
export function useCinemaBarPlace(ref: RefObject<HTMLDivElement | null>, isShown: boolean) {
  const placeRef = useRef<Place | null>(readPlace());
  const movedRowsRef = useRef(new Set<HTMLElement>());

  const layoutRef = useRef(() => {});
  layoutRef.current = () => {
    const bar = ref.current;
    const stage = bar?.offsetParent as HTMLElement | null;
    if (!bar || !stage || !stage.clientWidth) return;
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    const origin = stage.getBoundingClientRect();
    const doc = stage.ownerDocument;

    // The controls at the bottom lie over the picture in full screen
    let floor = stage.clientHeight;
    const surface = stage.closest("[data-player-surface]");
    surface?.querySelectorAll("[data-player-lower-controls]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 0) floor = Math.min(floor, r.top - origin.top);
    });

    const rows = buttonRows(stage).map((row) => ({ row, home: homeOf(row) }));
    const roomX = stage.clientWidth - width - 2 * GAP;
    const roomY = stage.clientHeight - height - 2 * GAP;
    const place = placeRef.current;
    const left = GAP + clamp((place?.x ?? 0.5) * roomX, 0, roomX);
    // Without a chosen place: in the middle, below the buttons
    const wanted = place
      ? GAP + place.y * roomY
      : rows.reduce((top, { home }) => Math.max(top, home.top + home.height + 2 * GAP), 72);
    const maxTop = floor - height - GAP;
    const box: Box = { left, width, height, top: clamp(wanted, GAP, maxTop) };

    const notice = doc.querySelector("[data-resume-notice]")?.getBoundingClientRect();
    if (notice?.height) {
      const n: Box = {
        left: notice.left - origin.left,
        top: notice.top - origin.top,
        width: notice.width,
        height: notice.height,
      };
      if (touches(box, n)) {
        const below = n.top + n.height + GAP;
        box.top = below <= maxTop ? below : Math.max(GAP, n.top - GAP - height);
      }
    }

    bar.style.left = `${Math.round(box.left)}px`;
    bar.style.top = `${Math.round(box.top)}px`;

    for (const { row, home } of rows) {
      let shift = 0;
      if (touches(box, home)) {
        const below = box.top + box.height + GAP;
        shift = (below + home.height <= floor ? below : Math.max(0, box.top - GAP - home.height)) - home.top;
      }
      shiftRow(row, shift);
      movedRowsRef.current.add(row);
    }
  };

  useLayoutEffect(() => layoutRef.current());

  useEffect(() => {
    if (!isShown) return;
    const stage = ref.current?.offsetParent as HTMLElement | null;
    const win = stage?.ownerDocument.defaultView;
    if (!stage || !win) return;
    const update = () => layoutRef.current();
    update();
    const sizes = new ResizeObserver(update);
    sizes.observe(stage);
    if (ref.current) sizes.observe(ref.current);
    buttonRows(stage).forEach((row) => sizes.observe(row));
    // Overlays such as the clock move the button rows, and the lower controls change with their mode
    const timer = win.setInterval(update, 400);
    return () => {
      sizes.disconnect();
      win.clearInterval(timer);
    };
  }, [isShown, ref]);

  useEffect(() => {
    const moved = movedRowsRef.current;
    return () => moved.forEach((row) => shiftRow(row, 0));
  }, []);

  const dragRef = useRef<{ id: number; x: number; y: number; dx: number; dy: number; isMoving: boolean } | null>(null);
  const ignoreClickRef = useRef(false);

  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      ignoreClickRef.current = false;
      if (e.button !== 0) return;
      const r = e.currentTarget.getBoundingClientRect();
      dragRef.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        dx: e.clientX - r.left,
        dy: e.clientY - r.top,
        isMoving: false,
      };
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      const bar = e.currentTarget;
      const stage = bar.offsetParent as HTMLElement | null;
      if (!d || d.id !== e.pointerId || !stage) return;
      if (!d.isMoving) {
        if (e.buttons === 0) {
          dragRef.current = null;
          return;
        }
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_STARTS_AT_PX) return;
        d.isMoving = true;
        bar.setPointerCapture(e.pointerId);
      }
      const origin = stage.getBoundingClientRect();
      const roomX = Math.max(1, stage.clientWidth - bar.offsetWidth - 2 * GAP);
      const roomY = Math.max(1, stage.clientHeight - bar.offsetHeight - 2 * GAP);
      placeRef.current = {
        x: clamp((e.clientX - d.dx - origin.left - GAP) / roomX, 0, 1),
        y: clamp((e.clientY - d.dy - origin.top - GAP) / roomY, 0, 1),
      };
      layoutRef.current();
    },
    onPointerUp: () => {
      if (dragRef.current?.isMoving) {
        ignoreClickRef.current = true;
        safeLocalStorage.setItem(PLACE_KEY, JSON.stringify(placeRef.current));
      }
      dragRef.current = null;
    },
    onPointerCancel: () => {
      dragRef.current = null;
    },
    // Letting go after a drag is not a click on the button below the pointer
    onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => {
      if (!ignoreClickRef.current) return;
      ignoreClickRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onClick: (e: React.MouseEvent<HTMLDivElement>) => e.stopPropagation(),
    onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if ((e.target as Element).closest("button")) return;
      placeRef.current = null;
      safeLocalStorage.removeItem(PLACE_KEY);
      eventWindow(e).requestAnimationFrame(() => layoutRef.current());
    },
  };
}
