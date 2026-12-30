import { firstExistingPaths, isTauriDesktop } from "../platformFs";
import { getMediaPath } from "../mediaFileCheck";
import type { VideoFile } from "../types";

const MAX_WAIT_MS = 2000;

interface PointWithCopies {
  video: VideoFile;
  copies?: VideoFile[];
}

/**
 * The map shows a recording once, even if it is in several folders. When the shown file is gone,
 * this swaps in a copy that still exists. Slow drives never hold up playing for long.
 */
export const swapInExistingCopies = async <T extends PointWithCopies>(points: T[]): Promise<T[]> => {
  const withCopies = points.filter((p) => p.copies?.length);
  if (withCopies.length === 0) return points;
  const groups = withCopies.map((p) => [p.video, ...p.copies!].map(getMediaPath));
  const picks = await Promise.race([
    firstExistingPaths(groups).catch(() => null),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), MAX_WAIT_MS)),
  ]);
  if (!picks) return points;
  const swapped = new Map<T, T>();
  withCopies.forEach((p, i) => {
    if (picks[i] > 0) swapped.set(p, { ...p, video: p.copies![picks[i] - 1] });
  });
  return swapped.size > 0 ? points.map((p) => swapped.get(p) ?? p) : points;
};

export const needsCopyCheck = (points: PointWithCopies[]): boolean =>
  isTauriDesktop() && points.some((p) => p.copies?.length);
