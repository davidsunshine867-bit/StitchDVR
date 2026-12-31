/** Something drawn at a place on the map, with how far its picture reaches from that place, in pixels. */
export interface BoxedMapItem {
  x: number;
  y: number;
  left: number;
  right: number;
  up: number;
  down: number;
}

const EDGE_PX = 6;

/** Where the view's middle may be, on one axis, so that every item stays fully inside the view. */
function middleRange(
  items: Array<{ at: number; before: number; after: number }>,
  view: number,
  factor: number,
): [number, number] {
  let min = -Infinity;
  let max = Infinity;
  for (const it of items) {
    min = Math.max(min, it.at - (view / 2 - it.after - EDGE_PX) / factor);
    max = Math.min(max, it.at + (view / 2 - it.before - EDGE_PX) / factor);
  }
  return [min, max];
}

/** The middle of the box, or the middle of the items where the box's would push one off the edge. */
const chooseMiddle = (boxMiddle: number, [min, max]: [number, number]): number =>
  boxMiddle >= min && boxMiddle <= max ? boxMiddle : (min + max) / 2;

/**
 * The zoom that makes a drawn box fill the view. The result is the magnification and the screen
 * point that becomes the middle.
 *
 * Pictures keep their size while the map grows, and a thumbnail stands above its place, so the
 * place can be just outside a box drawn around the picture. The view then moves, and zooms less
 * only if it must, so that everything in the box is still shown afterwards.
 */
export function fitBoxToView(
  box: { x: number; y: number; w: number; h: number },
  view: { width: number; height: number },
  boxed: BoxedMapItem[],
  maxFactor: number,
): { factor: number; x: number; y: number } {
  const midX = box.x + box.w / 2;
  const midY = box.y + box.h / 2;
  let factor = Math.min(view.width / Math.max(1, box.w), view.height / Math.max(1, box.h), maxFactor);
  if (boxed.length === 0) return { factor, x: midX, y: midY };

  const across = boxed.map((b) => ({ at: b.x, before: b.left, after: b.right }));
  const down = boxed.map((b) => ({ at: b.y, before: b.up, after: b.down }));
  for (;;) {
    const rangeX = middleRange(across, view.width, factor);
    const rangeY = middleRange(down, view.height, factor);
    if ((rangeX[0] <= rangeX[1] && rangeY[0] <= rangeY[1]) || factor <= 1) {
      return { factor, x: chooseMiddle(midX, rangeX), y: chooseMiddle(midY, rangeY) };
    }
    factor = Math.max(1, factor * 0.97);
  }
}
