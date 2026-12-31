/**
 * Long lists are worked through in small slices, so that the page can draw and answer clicks between
 * them. Await tick() every few dozen items; most calls return nothing and cost next to nothing.
 */
export interface TimeSlicer {
  tick(): Promise<void> | undefined;
}

export interface SlicePace {
  /** How long one slice may take. */
  workMs: number;
  /** How long the page gets to itself after a slice. */
  restMs: number;
}

const rest = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The pace is asked for after every slice, so work speeds up or waits as soon as things change. */
export const createTimeSlicer = (
  getPace: () => SlicePace | "wait",
  isAborted: () => boolean,
): TimeSlicer => {
  let workMs = 6;
  let sliceStart = performance.now();
  const pause = async (): Promise<void> => {
    let pace = getPace();
    while (pace === "wait" && !isAborted()) {
      await rest(100);
      pace = getPace();
    }
    if (pace !== "wait") {
      workMs = pace.workMs;
      await rest(pace.restMs);
    }
    sliceStart = performance.now();
  };
  return {
    tick: () => (performance.now() - sliceStart < workMs ? undefined : pause()),
  };
};

/** Sorts like Array.sort (stable), but in slices. Returns null when aborted. */
export const sortInSlices = async <T>(
  items: T[],
  compare: (a: T, b: T) => number,
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<T[] | null> => {
  const RUN = 4096;
  let from: T[] = [];
  for (let i = 0; i < items.length; i += RUN) {
    const run = items.slice(i, i + RUN).sort(compare);
    for (let k = 0; k < run.length; k++) from.push(run[k]);
    await slicer.tick();
    if (isAborted()) return null;
  }
  for (let width = RUN; width < items.length; width *= 2) {
    const to: T[] = new Array(from.length);
    for (let lo = 0; lo < from.length; lo += width * 2) {
      const mid = Math.min(lo + width, from.length);
      const hi = Math.min(lo + width * 2, from.length);
      let a = lo;
      let b = mid;
      for (let out = lo; out < hi; out++) {
        to[out] = b >= hi || (a < mid && compare(from[a], from[b]) <= 0) ? from[a++] : from[b++];
        if ((out & 1023) === 1023) {
          await slicer.tick();
          if (isAborted()) return null;
        }
      }
    }
    from = to;
  }
  return from;
};
