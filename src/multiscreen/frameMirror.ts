/** Hands finished WebGL frames to the undocked window. Free when nobody listens. */
type FrameListener = (canvas: HTMLCanvasElement, source: unknown) => void;
const listeners = new Set<FrameListener>();
const redrawers = new Set<() => void>();

export function subscribeProcessedFrames(fn: FrameListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Call right after drawing: the WebGL buffer is only readable until the browser composites it.
 * `source` is the video or image the frame was made from, since several players may be drawing.
 */
export function publishProcessedFrame(canvas: HTMLCanvasElement, source: unknown): void {
  if (listeners.size > 0) listeners.forEach((fn) => fn(canvas, source));
}

/** Lets a WebGL canvas be asked to draw again, e.g. while paused, when it would not on its own. */
export function registerFrameRedraw(fn: () => void): () => void {
  redrawers.add(fn);
  return () => {
    redrawers.delete(fn);
  };
}

/** Draws and publishes synchronously, wherever there is something to draw. */
export function requestProcessedFrames(): void {
  redrawers.forEach((fn) => fn());
}
