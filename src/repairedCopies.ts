/** Playable copies of damaged videos, by the path of the original. Imports nothing, because utils.ts needs it first. */
export interface RepairedCopy {
  url: string;
  /** "sound" keeps the picture as it is, "full" has the picture made again too. */
  mode: "sound" | "full";
}

export const repairedCopies = new Map<string, RepairedCopy>();

export const getRepairedUrl = (path: string): string | null => repairedCopies.get(path)?.url ?? null;
