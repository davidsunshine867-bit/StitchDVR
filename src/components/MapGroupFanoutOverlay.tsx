import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ExternalLink,
  Film,
  Filter,
  FolderOpen,
  Image as ImageIcon,
  Info,
  MapPin,
  Monitor,
  Play,
  Volume2,
  VolumeX,
  Waves,
  X,
} from "lucide-react";
import { FilmstripButton, filmstripButtonTitle, VideoTriangle } from "./MapThumbMarks";
import { Album, VideoFile } from "../types";
import { GpsCoordinates, ReverseGeocodeResult, formatGpsForGoogleMaps } from "../gpsUtils";
import { getCachedMediaDetails, requestMediaFileDetails } from "../mediaDetailsCache";
import {
  formatDuration,
  formatInfoSize,
} from "../utils";
import { usePlayerAudioSync } from "../utils/playerAudioSync";
import { isTauriDesktop } from "../platformFs";
import { showAppToast } from "../toastUtils";
import { showInExplorer } from "../showInExplorer";
import { formatMediaResolution } from "./AdvancedInfoPanel";
import {
  HighResMapPreviewEntry,
  getCachedHighResMapPreview,
  getCachedMapThumbUrl,
  prioritizeMapThumbnails,
  requestHighResMapPreview,
  getCachedSharpMapThumb,
  requestMapThumbUrl,
  requestSharpMapThumb,
  SHARP_EXPANDED_MAX_CARDS,
} from "./mapThumbnailHelper";
import { useMapExpandSettings } from "./mapExpandSettings";
import { useIsGroupPlaying } from "./mapGroupPlayback";
import { AutoPlayChoices, MapPreviewVideo } from "./MapPreviewSurfaces";
import {
  setMapPreviewStill,
  showMapPreview,
  cancelWarmMapPreview,
  getMapPreviewVideo,
  stopMapPreview,
  unblockMapPreviewAudio,
  useMapPreview,
  warmMapPreview,
  type PreviewPlayer,
  type PreviewPlayers,
} from "./mapPreviewPlayback";
import { MapAnimateMode, useMapAnimateSettings } from "./mapAnimateSettings";
import { useMediaQualitySettings } from "./mediaQualitySettings";
import { getFolderFromMediaPath } from "../mapAdvancedFilter";
import type { MapScreenThumbRect } from "./OfflineVectorMapCanvas";

function getRevealFilePath(video: VideoFile, matchingAlbums: Album[] = []): string {
  const raw =
    video.absolutePath ||
    (video.file as any)?.__tauriPath ||
    (video.file as any)?.absolutePath ||
    (video.file as any)?.nativePath ||
    (video.file as any)?.path ||
    "";
  if (raw) {
    return String(raw).replace(/\//g, "\\");
  }
  const rel = (video.relativePath || video.file?.webkitRelativePath || "").replace(/\//g, "\\");
  if (rel && (/^[a-zA-Z]:/.test(rel) || rel.startsWith("\\\\"))) {
    return rel;
  }
  for (const alb of matchingAlbums) {
    const dirs = (alb as any).directories;
    if (!Array.isArray(dirs)) continue;
    for (const d of dirs) {
      const dirPath = typeof d === "string" ? d : d?.path;
      if (typeof dirPath === "string" && (/^[a-zA-Z]:/.test(dirPath) || dirPath.startsWith("\\\\"))) {
        const cleanDir = dirPath.replace(/\//g, "\\").replace(/[\\]+$/, "");
        const suffix = (rel || video.name || "").replace(/^[\\]+/, "");
        return suffix ? `${cleanDir}\\${suffix}` : cleanDir;
      }
    }
  }
  return "";
}

export interface FanoutMediaItem {
  video: VideoFile;
  coords: GpsCoordinates;
  isCalculated: boolean;
  isPhotoItem: boolean;
  geo: ReverseGeocodeResult;
  locationLabel: string;
  timestampMs: number;
  albumIds: string[];
}

export interface MapFanoutState {
  clusterKey: string;
  groupLabel: string;
  originX: number;
  originY: number;
  originRect?: MapScreenThumbRect;
  obstacles?: MapScreenThumbRect[];
  width: number;
  height: number;
  totalCount: number;
  hasReal: boolean;
  items: FanoutMediaItem[];
  sourceMode?: "hover" | "animate";
}

interface PositionedSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  ctrlX: number;
  ctrlY: number;
  delayMs: number;
}

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const MIN_PREFERRED_CARDS = 24;
const MAX_FANOUT_CARDS = 36;
const CARD_ASPECT = 1.56; // crisp landscape framing
const PREVIEW_HIDE_DELAY_MS = 1000;

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function buildObstacleRects(
  width: number,
  height: number,
  originRect: MapScreenThumbRect,
  obstacles: MapScreenThumbRect[] | undefined,
  preventCoveringMapThumbs: boolean,
  pillHalfWidth: number,
): Rect[] {
  const out: Rect[] = [];

  // Always keep the highlighted source thumbnail + its top-right X button + bottom badge clear
  out.push({
    x1: Math.max(0, originRect.x - 12),
    y1: Math.max(0, originRect.y - 18),
    x2: Math.min(width, originRect.x + originRect.w + 20),
    y2: Math.min(height, originRect.y + originRect.h + 30),
  });

  // Optionally keep every other visible map thumbnail clear so user can hover them directly
  if (preventCoveringMapThumbs && obstacles && obstacles.length > 0) {
    const obsMargin = 8;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.key === originRect.key) continue;
      out.push({
        x1: Math.max(0, o.x - obsMargin),
        y1: Math.max(0, o.y - obsMargin),
        x2: Math.min(width, o.x + o.w + obsMargin),
        y2: Math.min(height, o.y + o.h + obsMargin),
      });
    }
  }

  // Keep top-center status pill clear
  const pillHalfW = Math.min(pillHalfWidth, width * 0.46);
  out.push({
    x1: Math.max(0, width * 0.5 - pillHalfW),
    y1: 0,
    x2: Math.min(width, width * 0.5 + pillHalfW),
    y2: 44,
  });

  // Keep right zoom/slider bar clear on desktop-sized maps
  if (width > 560) {
    out.push({
      x1: width - 58,
      y1: 0,
      x2: width,
      y2: height,
    });
  }

  // Keep bottom-right scale bar clear on desktop-sized maps
  if (width > 560 && height > 300) {
    out.push({
      x1: width - 196,
      y1: height - 50,
      x2: width,
      y2: height,
    });
  }

  return out;
}

/**
 * Finds the largest axis-aligned rectangle of size at least (w x h)
 * inside `bounds` that does NOT overlap any rect in `blocked`.
 * Actually searches exact obstacle-derived coordinate grid so small counts (1-12)
 * maximize their size inside odd/L-shaped open regions (top-left, bottom-right, etc.).
 */
function findFreeRectForCard(
  w: number,
  h: number,
  bounds: Rect,
  blocked: Rect[],
  preferCenter?: { x: number; y: number },
): Rect | null {
  const xs = new Set<number>([bounds.x1, Math.max(bounds.x1, bounds.x2 - w)]);
  const ys = new Set<number>([bounds.y1, Math.max(bounds.y1, bounds.y2 - h)]);
  for (let i = 0; i < blocked.length; i++) {
    const b = blocked[i];
    if (b.x2 >= bounds.x1 && b.x2 + w <= bounds.x2) xs.add(b.x2);
    if (b.x1 - w >= bounds.x1 && b.x1 <= bounds.x2) xs.add(b.x1 - w);
    if (b.y2 >= bounds.y1 && b.y2 + h <= bounds.y2) ys.add(b.y2);
    if (b.y1 - h >= bounds.y1 && b.y1 <= bounds.y2) ys.add(b.y1 - h);
  }
  const xArr = Array.from(xs).sort((a, b) => a - b);
  const yArr = Array.from(ys).sort((a, b) => a - b);

  // Also add midpoints of large free gaps so cards sit naturally centered
  const bestX: number[] = xArr;
  const bestY: number[] = yArr;

  let best: Rect | null = null;
  let bestScore = -Infinity;

  for (let yi = 0; yi < bestY.length; yi++) {
    const y1 = bestY[yi];
    const y2 = y1 + h;
    if (y2 > bounds.y2 + 0.5) continue;
    for (let xi = 0; xi < bestX.length; xi++) {
      const x1 = bestX[xi];
      const x2 = x1 + w;
      if (x2 > bounds.x2 + 0.5) continue;
      const cand: Rect = { x1, y1, x2, y2 };
      let hit = false;
      for (let k = 0; k < blocked.length; k++) {
        if (rectsOverlap(cand, blocked[k])) {
          hit = true;
          break;
        }
      }
      if (hit) continue;

      // Measure how much breathing room this slot has around it so we place in the BIGGEST open zone
      let freeLeft = x1 - bounds.x1;
      let freeRight = bounds.x2 - x2;
      let freeTop = y1 - bounds.y1;
      let freeBot = bounds.y2 - y2;
      for (let k = 0; k < blocked.length; k++) {
        const b = blocked[k];
        if (b.y1 < y2 && b.y2 > y1) {
          if (b.x2 <= x1) freeLeft = Math.min(freeLeft, x1 - b.x2);
          if (b.x1 >= x2) freeRight = Math.min(freeRight, b.x1 - x2);
        }
        if (b.x1 < x2 && b.x2 > x1) {
          if (b.y2 <= y1) freeTop = Math.min(freeTop, y1 - b.y2);
          if (b.y1 >= y2) freeBot = Math.min(freeBot, b.y1 - y2);
        }
      }
      const openness = Math.min(freeLeft + freeRight, widthClamp(bounds)) + Math.min(freeTop + freeBot, heightClamp(bounds));
      // Slight preference to spread away from previously placed cards
      const distBias = preferCenter
        ? Math.hypot((x1 + x2) * 0.5 - preferCenter.x, (y1 + y2) * 0.5 - preferCenter.y) * 0.25
        : 0;
      const score = openness + distBias;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
  }
  return best;
}

function widthClamp(b: Rect): number {
  return Math.max(0, b.x2 - b.x1);
}
function heightClamp(b: Rect): number {
  return Math.max(0, b.y2 - b.y1);
}

/**
 * After finding a valid placement inside a large free region, gently center the card
 * inside its local unobstructed box so small counts (like 2 photos!) look balanced and intentional.
 */
function centerRectInFreeSpace(r: Rect, bounds: Rect, blocked: Rect[]): Rect {
  const w = r.x2 - r.x1;
  const h = r.y2 - r.y1;
  let minX = bounds.x1;
  let maxX = bounds.x2;
  let minY = bounds.y1;
  let maxY = bounds.y2;
  for (let k = 0; k < blocked.length; k++) {
    const b = blocked[k];
    if (b.y1 < r.y2 && b.y2 > r.y1) {
      if (b.x2 <= r.x1) minX = Math.max(minX, b.x2);
      if (b.x1 >= r.x2) maxX = Math.min(maxX, b.x1);
    }
  }
  const cx = minX + (maxX - minX - w) * 0.5;
  const nx1 = Math.max(bounds.x1, Math.min(bounds.x2 - w, cx));
  const nx2 = nx1 + w;
  for (let k = 0; k < blocked.length; k++) {
    const b = blocked[k];
    if (b.x1 < nx2 && b.x2 > nx1) {
      if (b.y2 <= r.y1) minY = Math.max(minY, b.y2);
      if (b.y1 >= r.y2) maxY = Math.min(maxY, b.y1);
    }
  }
  const cy = minY + (maxY - minY - h) * 0.5;
  const ny1 = Math.max(bounds.y1, Math.min(bounds.y2 - h, cy));
  const candidate: Rect = { x1: nx1, y1: ny1, x2: nx2, y2: ny1 + h };
  for (let k = 0; k < blocked.length; k++) {
    if (rectsOverlap(candidate, blocked[k])) return r;
  }
  return candidate;
}

/**
 * Uses binary search over card width + greedy obstacle-avoiding placement to fit
 * small sets (1..12) at the ABSOLUTE LARGEST balanced size possible around map thumbnails.
 */
function tryGreedyFreeSpacePack(
  count: number,
  w: number,
  h: number,
  bounds: Rect,
  obstacles: Rect[],
  gap: number,
): Array<{ x: number; y: number }> | null {
  const blocked = obstacles.slice();
  const placed: Array<{ x: number; y: number }> = [];
  let sumX = 0;
  let sumY = 0;

  for (let i = 0; i < count; i++) {
    const preferCenter =
      placed.length > 0 ? { x: sumX / placed.length, y: sumY / placed.length } : undefined;
    const slot = findFreeRectForCard(w, h, bounds, blocked, preferCenter);
    if (!slot) return null;
    const centered = centerRectInFreeSpace(slot, bounds, blocked);
    const cx = (centered.x1 + centered.x2) * 0.5;
    const cy = (centered.y1 + centered.y2) * 0.5;
    placed.push({ x: cx, y: cy });
    sumX += cx;
    sumY += cy;
    blocked.push({
      x1: centered.x1 - gap,
      y1: centered.y1 - gap,
      x2: centered.x2 + gap,
      y2: centered.y2 + gap,
    });
  }
  return placed;
}

function pickSpreadSlots(
  slots: Array<{ x: number; y: number }>,
  targetCount: number,
  width: number,
  height: number,
): Array<{ x: number; y: number }> {
  if (slots.length <= targetCount) return slots;
  const ordered = slots.slice().sort((a, b) => {
    const rowA = Math.round(a.y / Math.max(24, height * 0.08));
    const rowB = Math.round(b.y / Math.max(24, height * 0.08));
    if (rowA !== rowB) return rowA - rowB;
    return a.x - b.x;
  });
  const picked: Array<{ x: number; y: number }> = [];
  const stride = (ordered.length - 1) / Math.max(1, targetCount - 1);
  const used = new Set<number>();
  for (let i = 0; i < targetCount; i++) {
    let idx = Math.min(ordered.length - 1, Math.round(i * stride));
    while (used.has(idx) && idx + 1 < ordered.length) idx++;
    if (!used.has(idx)) {
      used.add(idx);
      picked.push(ordered[idx]);
    }
  }
  if (picked.length < targetCount) {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const rem = ordered
      .filter((_, i) => !used.has(i))
      .sort((a, b) => Math.hypot(b.x - cx, b.y - cy) - Math.hypot(a.x - cx, a.y - cy));
    for (let i = 0; i < rem.length && picked.length < targetCount; i++) {
      picked.push(rem[i]);
    }
  }
  return picked;
}

function layoutFanoutSlots(
  originRect: MapScreenThumbRect,
  obstacles: MapScreenThumbRect[] | undefined,
  width: number,
  height: number,
  totalAvailable: number,
  preventCoveringMapThumbs: boolean,
  pillHalfWidth: number,
): { slots: PositionedSlot[]; cardW: number; cardH: number } {
  if (totalAvailable === 0 || width < 180 || height < 140) {
    return { slots: [], cardW: 0, cardH: 0 };
  }

  const originCX = originRect.x + originRect.w * 0.5;
  const originCY = originRect.y + originRect.h * 0.5;
  const obstacleRects = buildObstacleRects(
    width,
    height,
    originRect,
    obstacles,
    preventCoveringMapThumbs,
    pillHalfWidth,
  );

  const safeLeft = 14;
  const safeRight = width - (width > 560 ? 64 : 14);
  const safeTop = 14;
  const safeBottom = height - 14;
  const bounds: Rect = { x1: safeLeft, y1: safeTop, x2: safeRight, y2: safeBottom };
  const usableW = Math.max(120, safeRight - safeLeft);
  const usableH = Math.max(100, safeBottom - safeTop);

  let bestCoords: Array<{ x: number; y: number }> = [];
  let bestW = 92;
  let bestH = Math.round(92 / CARD_ASPECT);

  // Strategy A: For small counts (1..12), binary-search the MAXIMUM balanced card size
  // using exact free-space rectangle fitting so 1-2 photos fill giant open map regions!
  if (totalAvailable <= 12) {
    const gap = totalAvailable <= 3 ? 16 : 12;
    let lo = 72;
    let hi = Math.floor(Math.min(usableW, usableH * CARD_ASPECT));
    let foundCoords: Array<{ x: number; y: number }> | null = null;
    let foundW = lo;
    // Fast binary search (~9 iterations max)
    for (let iter = 0; iter < 11 && lo <= hi; iter++) {
      const mid = (lo + hi) >> 1;
      const midH = Math.round(mid / CARD_ASPECT);
      const attempt = tryGreedyFreeSpacePack(totalAvailable, mid, midH, bounds, obstacleRects, gap);
      if (attempt) {
        foundCoords = attempt;
        foundW = mid;
        lo = mid + 6;
      } else {
        hi = mid - 6;
      }
    }
    if (foundCoords && foundCoords.length === totalAvailable) {
      bestCoords = foundCoords;
      bestW = foundW;
      bestH = Math.round(foundW / CARD_ASPECT);
    }
  }

  // Strategy B: Uncapped uniform grid packer (used for >12 items, or compared for <=12 to beat greedy if denser)
  if (bestCoords.length === 0 || totalAvailable > 12) {
    const minTarget = Math.min(MIN_PREFERRED_CARDS, totalAvailable);
    const maxTarget = Math.min(MAX_FANOUT_CARDS, totalAvailable);
    let gridSlots: Array<{ x: number; y: number }> = [];
    let gridW = 84;
    let gridH = Math.round(84 / CARD_ASPECT);
    let gridCount = 0;
    let gridScore = -1;
    let gridMeetsMin = false;

    const minW = 72;
    const maxW = Math.floor(Math.min(usableW, usableH * CARD_ASPECT));
    // Larger step above 260px so giant open layouts stay instantaneous
    const widths: number[] = [];
    for (let w = maxW; w >= minW; ) {
      widths.push(w);
      w -= w > 280 ? 18 : w > 180 ? 8 : 4;
    }

    for (let wi = 0; wi < widths.length; wi++) {
      const w = widths[wi];
      const h = Math.round(w / CARD_ASPECT);
      const gap = w >= 200 ? 14 : w >= 140 ? 10 : w >= 105 ? 8 : 6;
      const stepX = w + gap;
      const stepY = h + gap;
      const cols = Math.floor((usableW + gap) / stepX);
      const rows = Math.floor((usableH + gap) / stepY);
      if (cols < 1 || rows < 1) continue;
      if (cols * rows < minTarget && gridMeetsMin) continue;

      const totalGridW = cols * w + (cols - 1) * gap;
      const totalGridH = rows * h + (rows - 1) * gap;
      const baseLeft = safeLeft + (usableW - totalGridW) * 0.5;
      const baseTop = safeTop + (usableH - totalGridH) * 0.5;

      const offsets: Array<[number, number]> = [
        [0, 0],
        [-gap * 0.5, 0],
        [gap * 0.5, 0],
        [0, gap * 0.5],
      ];

      for (let oi = 0; oi < offsets.length; oi++) {
        const [ox, oy] = offsets[oi];
        const openSlots: Array<{ x: number; y: number }> = [];
        for (let r = 0; r < rows; r++) {
          const y1 = baseTop + oy + r * stepY;
          const y2 = y1 + h;
          if (y1 < safeTop - 4 || y2 > safeBottom + 4) continue;
          for (let c = 0; c < cols; c++) {
            const x1 = baseLeft + ox + c * stepX;
            const x2 = x1 + w;
            if (x1 < safeLeft - 4 || x2 > safeRight + 4) continue;
            const rect: Rect = { x1, y1, x2, y2 };
            let hit = false;
            for (let k = 0; k < obstacleRects.length; k++) {
              if (rectsOverlap(rect, obstacleRects[k])) {
                hit = true;
                break;
              }
            }
            if (!hit) openSlots.push({ x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 });
          }
        }

        const fitCount = Math.min(maxTarget, openSlots.length);
        if (fitCount === 0) continue;
        const meetsMin = fitCount >= minTarget;
        const score = w * h * fitCount * Math.pow(w / 100, 0.3);

        if (
          (meetsMin && !gridMeetsMin) ||
          (meetsMin === gridMeetsMin &&
            (score > gridScore || (score === gridScore && fitCount > gridCount)))
        ) {
          gridMeetsMin = meetsMin;
          gridScore = score;
          gridSlots = openSlots;
          gridW = w;
          gridH = h;
          gridCount = fitCount;
        }
      }
    }

    if (gridSlots.length > 0 && (bestCoords.length === 0 || (gridCount >= bestCoords.length && gridW > bestW) || totalAvailable > 12)) {
      bestCoords = pickSpreadSlots(gridSlots, gridCount, width, height);
      bestW = gridW;
      bestH = gridH;
    }
  }

  // Fallback if viewport is completely jammed with map thumbnails
  if (bestCoords.length === 0) {
    const w = 84;
    const h = Math.round(w / CARD_ASPECT);
    const stepX = w + 8;
    const stepY = h + 8;
    const maxTarget = Math.min(MAX_FANOUT_CARDS, totalAvailable);
    for (let y = safeTop + h * 0.5 + 36; y < safeBottom - h * 0.5 && bestCoords.length < maxTarget; y += stepY) {
      for (let x = safeLeft + w * 0.5; x < safeRight - w * 0.5 && bestCoords.length < maxTarget; x += stepX) {
        if (Math.hypot(x - originCX, y - originCY) > w * 0.8) bestCoords.push({ x, y });
      }
    }
    bestW = w;
    bestH = h;
  }

  // Sort slots in natural book-reading order (top-left -> right -> next row)
  const orderedCoords = bestCoords.slice().sort((a, b) => {
    const rowA = Math.round(a.y / Math.max(24, bestH * 0.55));
    const rowB = Math.round(b.y / Math.max(24, bestH * 0.55));
    if (rowA !== rowB) return rowA - rowB;
    return a.x - b.x;
  });

  const slots: PositionedSlot[] = orderedCoords.map((pos, idx) => {
    const dx = pos.x - originCX;
    const dy = pos.y - originCY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const curveSign = idx % 2 === 0 ? 1 : -1;
    const bow = Math.min(40, dist * 0.1) * curveSign;
    const nx = -dy / dist;
    const ny = dx / dist;
    return {
      x: pos.x,
      y: pos.y,
      w: bestW,
      h: bestH,
      ctrlX: (originCX + pos.x) * 0.5 + nx * bow,
      ctrlY: (originCY + pos.y) * 0.5 + ny * bow,
      delayMs: Math.min(220, idx * 8),
    };
  });

  return { slots, cardW: bestW, cardH: bestH };
}

/**
 * Computes the largest possible mega-preview box inside the map viewport
 * that does NOT overlap the hovered thumbnail card itself (can extend to map edges!).
 */
function computeMegaPreviewRect(
  card: PositionedSlot,
  viewW: number,
  viewH: number,
): { left: number; top: number; width: number; height: number } {
  const pad = 10;
  const gap = 12;
  const footerH = 100;
  const cardRect: Rect = {
    x1: card.x - card.w * 0.5,
    y1: card.y - card.h * 0.5,
    x2: card.x + card.w * 0.5,
    y2: card.y + card.h * 0.5,
  };

  const regions: Rect[] = [
    // Right of hovered card
    { x1: cardRect.x2 + gap, y1: pad, x2: viewW - pad, y2: viewH - pad },
    // Left of hovered card
    { x1: pad, y1: pad, x2: cardRect.x1 - gap, y2: viewH - pad },
    // Below hovered card
    { x1: pad, y1: cardRect.y2 + gap, x2: viewW - pad, y2: viewH - pad },
    // Above hovered card
    { x1: pad, y1: pad, x2: viewW - pad, y2: cardRect.y1 - gap },
  ];

  let best = { left: pad, top: pad, width: Math.min(480, viewW - pad * 2), height: Math.min(360, viewH - pad * 2), imgArea: -1 };

  for (const r of regions) {
    const rw = r.x2 - r.x1;
    const rh = r.y2 - r.y1;
    if (rw < 240 || rh < 170) continue;

    // Fill the entire available region so the image expands as large as possible without touching the card!
    const imgW = rw;
    const imgH = Math.max(80, rh - footerH);
    const area = imgW * imgH;
    if (area > best.imgArea) {
      best = {
        left: r.x1,
        top: r.y1,
        width: rw,
        height: rh,
        imgArea: area,
      };
    }
  }

  return { left: best.left, top: best.top, width: best.width, height: best.height };
}

const PREVIEW_RING_RADIUS = 8;
const PREVIEW_RING_CIRC = 2 * Math.PI * PREVIEW_RING_RADIUS;

const PreviewProgressBadge: React.FC<{
  slot: PositionedSlot;
  viewW: number;
  viewH: number;
  durationMs: number;
  triggerKey: string;
  isCalculated: boolean;
}> = React.memo(({ slot, viewW, viewH, durationMs, triggerKey, isCalculated }) => {
  const circleRef = useRef<SVGCircleElement | null>(null);

  useEffect(() => {
    const el = circleRef.current;
    if (!el || typeof el.animate !== "function") return;
    const anim = el.animate(
      [
        { strokeDashoffset: PREVIEW_RING_CIRC },
        { strokeDashoffset: 0 },
      ],
      {
        duration: Math.max(80, durationMs),
        easing: "linear",
        fill: "forwards",
      },
    );
    return () => {
      try {
        anim.cancel();
      } catch {
        // ignore
      }
    };
  }, [triggerKey, durationMs]);

  const badgeW = 108;
  const badgeH = 28;
  const cardTop = slot.y - slot.h * 0.5;
  const cardBottom = slot.y + slot.h * 0.5;
  const left = Math.min(Math.max(8, viewW - badgeW - 8), Math.max(8, slot.x - badgeW * 0.5));
  const top =
    cardTop > badgeH + 12
      ? cardTop - badgeH - 6
      : Math.min(viewH - badgeH - 8, cardBottom + 6);
  const strokeColor = isCalculated ? "#fbbf24" : "#38bdf8";
  const borderClass = isCalculated
    ? "border-amber-400/70 shadow-[0_6px_18px_rgba(245,158,11,0.3)]"
    : "border-sky-400/70 shadow-[0_6px_18px_rgba(56,189,248,0.3)]";

  return (
    <div
      className={`absolute z-[35] pointer-events-none flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-950/94 border backdrop-blur-md ${borderClass}`}
      style={{ left, top }}
    >
      <span className="text-[10.5px] font-semibold tracking-wide text-zinc-100 whitespace-nowrap">
        Expanding:
      </span>
      <svg
        width="20"
        height="20"
        viewBox="0 0 22 22"
        className="shrink-0 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="11"
          cy="11"
          r={PREVIEW_RING_RADIUS}
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="2.6"
        />
        <circle
          ref={circleRef}
          cx="11"
          cy="11"
          r={PREVIEW_RING_RADIUS}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray={PREVIEW_RING_CIRC}
          strokeDashoffset={PREVIEW_RING_CIRC}
        />
      </svg>
    </div>
  );
});

const FanoutCardThumb: React.FC<{
  item: FanoutMediaItem;
  batchTag: string;
  cardCount: number;
}> = React.memo(({ item, batchTag, cardCount }) => {
  const isSharp = cardCount <= SHARP_EXPANDED_MAX_CARDS;
  const [sharpUrl, setSharpUrl] = useState<string | null>(() =>
    isSharp ? getCachedSharpMapThumb(item.video, cardCount) : null,
  );
  useEffect(() => {
    const cached = isSharp ? getCachedSharpMapThumb(item.video, cardCount) : null;
    setSharpUrl(cached);
    if (!isSharp || cached || !item.video.file) return;
    let alive = true;
    void requestSharpMapThumb(item.video, cardCount).then((url) => {
      if (alive && url) setSharpUrl(url);
    });
    return () => {
      alive = false;
    };
  }, [item.video, cardCount, isSharp]);

  const [thumbUrl, setThumbUrl] = useState<string | null>(() => getCachedMapThumbUrl(item.video));

  useEffect(() => {
    const cached = getCachedMapThumbUrl(item.video);
    if (cached) {
      setThumbUrl(cached);
      return;
    }
    setThumbUrl(null);
    if (!item.video.file) return;
    let alive = true;
    void requestMapThumbUrl(item.video, {
      allowWhileBackgroundPaused: true,
      priority: "high",
      batchTag,
    }).then((res) => {
      if (alive && res) setThumbUrl(res);
    });
    return () => {
      alive = false;
    };
  }, [item.video, batchTag]);

  const shownUrl = sharpUrl ?? thumbUrl;
  if (shownUrl) {
    return (
      <img
        src={shownUrl}
        alt={item.video.name}
        decoding="async"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
      />
    );
  }
  return (
    <div className="w-full h-full flex items-center justify-center bg-zinc-900">
      {item.isPhotoItem ? (
        <ImageIcon className="w-6 h-6 text-emerald-400/70" />
      ) : (
        <Film className="w-6 h-6 text-sky-400/70" />
      )}
    </div>
  );
});

interface MapGroupFanoutOverlayProps {
  fanout: MapFanoutState | null;
  onDismiss: () => void;
  onPlay: (item: FanoutMediaItem) => void;
  /** Plays every item of the group, also the ones without a card. */
  onPlayAll: () => void;
  onOpenInAlbum: (album: Album, item: FanoutMediaItem) => void;
  onOpenInfo: (item: FanoutMediaItem, thumbUrl: string | null) => void;
  onItemContextMenu?: (e: React.MouseEvent, item: FanoutMediaItem, offsetSec?: number) => void;
  /** A menu or window of an item is open, so the tour has to wait. */
  isMenuOpen?: boolean;
  onFilterMapWithFolder?: (item: FanoutMediaItem, folderPath: string) => void;
  resolveMatchingAlbums: (item: FanoutMediaItem) => Album[];
  animateCycleStep?: number;
  isAnimating?: boolean;
  onVisibleSlotCountChange?: (slotCount: number) => void;
  onInteractionPauseChange?: (paused: boolean) => void;
  /** Which players can be seen now, and so can show the card under the mouse. */
  visiblePlayers: PreviewPlayers;
  onOpenPlayer: (player: PreviewPlayer) => void;
}

export const MapGroupFanoutOverlay: React.FC<MapGroupFanoutOverlayProps> = ({
  fanout,
  onDismiss,
  onPlay,
  onPlayAll,
  onOpenInAlbum,
  onOpenInfo,
  onItemContextMenu,
  isMenuOpen = false,
  onFilterMapWithFolder,
  resolveMatchingAlbums,
  animateCycleStep = 0,
  isAnimating = false,
  onVisibleSlotCountChange,
  onInteractionPauseChange,
  visiblePlayers,
  onOpenPlayer,
}) => {
  const expandSettings = useMapExpandSettings();
  const animateSettings = useMapAnimateSettings();
  const qualitySettings = useMediaQualitySettings();
  const playInCard = expandSettings.autoPlayPreviewVideos;
  // A group that is playing in a player is not interrupted by the card under the mouse.
  const isGroupInMain = useIsGroupPlaying("main");
  const isGroupInMap = useIsGroupPlaying("map");
  const playInMain = expandSettings.autoPlayMainPlayer && visiblePlayers.main && !isGroupInMain;
  const playInMap = expandSettings.autoPlayMapPlayer && visiblePlayers.map && !isGroupInMap;
  const playInPlayers = playInMain || playInMap;
  const playsSomewhere = playInCard || playInPlayers;
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [previewLocked, setPreviewLocked] = useState(false);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [detailsTick, setDetailsTick] = useState(0);
  const [pendingPreview, setPendingPreview] = useState<{
    idx: number;
    triggerKey: string;
    durationMs: number;
  } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const previewDelayTimerRef = useRef<number | null>(null);
  const isPointerOverCardOrPreviewRef = useRef(false);

  const clearPreviewDelayTimer = useCallback((opensNow = false) => {
    if (!opensNow) cancelWarmMapPreview();
    if (previewDelayTimerRef.current !== null) {
      window.clearTimeout(previewDelayTimerRef.current);
      previewDelayTimerRef.current = null;
    }
    setPendingPreview(null);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const isMenuOpenRef = useRef(isMenuOpen);
  isMenuOpenRef.current = isMenuOpen;

  const scheduleHidePreview = useCallback(() => {
    clearHideTimer();
    // The mouse leaves the thumbnail to get to its right-click menu
    if (isMenuOpenRef.current) return;
    const delay = expandSettings.previewHideDelayMs;
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      if (!isPointerOverCardOrPreviewRef.current) {
        setPreviewIdx((cur) => (previewLocked ? cur : null));
        setHoveredIdx(null);
        setAlbumMenuOpen(false);
        onInteractionPauseChange?.(false);
      }
    }, delay);
  }, [clearHideTimer, previewLocked, onInteractionPauseChange, expandSettings.previewHideDelayMs]);

  const wasMenuOpenRef = useRef(false);
  useEffect(() => {
    if (isMenuOpen) clearHideTimer();
    else if (wasMenuOpenRef.current) scheduleHidePreview();
    wasMenuOpenRef.current = isMenuOpen;
  }, [isMenuOpen, clearHideTimer, scheduleHidePreview]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      clearPreviewDelayTimer();
    };
  }, [clearHideTimer, clearPreviewDelayTimer]);

  // Reset active card when group changes
  useEffect(() => {
    clearHideTimer();
    clearPreviewDelayTimer();
    isPointerOverCardOrPreviewRef.current = false;
    setHoveredIdx(null);
    setPreviewIdx(null);
    setPreviewLocked(false);
    setAlbumMenuOpen(false);
    onInteractionPauseChange?.(false);
  }, [fanout?.clusterKey, clearHideTimer, clearPreviewDelayTimer, onInteractionPauseChange]);

  // ESC dismisses fan-out (or closes locked preview first)
  useEffect(() => {
    if (!fanout) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fanout, onDismiss]);

  const originRect = useMemo<MapScreenThumbRect>(() => {
    if (!fanout) return { key: "", x: 0, y: 0, w: 64, h: 42 };
    if (fanout.originRect) return fanout.originRect;
    return {
      key: fanout.clusterKey,
      x: fanout.originX - 36,
      y: fanout.originY - 24,
      w: 72,
      h: 48,
    };
  }, [fanout]);

  const { slots, cardW } = useMemo(() => {
    if (!fanout) return { slots: [] as PositionedSlot[], cardW: 0, cardH: 0 };
    return layoutFanoutSlots(
      originRect,
      fanout.obstacles,
      fanout.width,
      fanout.height,
      fanout.items.length,
      expandSettings.preventCoveringMapThumbs,
      // Without the large preview the Auto-Play choices sit in the bar at the top.
      playInPlayers && !playInCard ? 430 : 290,
    );
  }, [fanout, originRect, expandSettings.preventCoveringMapThumbs, playInPlayers, playInCard]);

  // Report visible slot count to parent so Animate knows step budget
  useEffect(() => {
    onVisibleSlotCountChange?.(slots.length);
  }, [slots.length, onVisibleSlotCountChange]);

  // Stateful slot assignment supporting Sequential, Random (N per tick), and All (batch swap)
  const animAllocRef = useRef<{
    sig: string;
    lastStep: number;
    cursor: number;
    assignedIndices: number[];
    updatedSlots: Set<number>;
    shownCount: number;
  }>({
    sig: "",
    lastStep: -1,
    cursor: 0,
    assignedIndices: [],
    updatedSlots: new Set(),
    shownCount: 0,
  });

  const { cards, recentlyUpdatedSlots, shownProgressCount } = useMemo(() => {
    if (!fanout || slots.length === 0) {
      return {
        cards: [] as Array<{ slot: PositionedSlot; item: FanoutMediaItem }>,
        recentlyUpdatedSlots: new Set<number>(),
        shownProgressCount: 0,
      };
    }

    const items = fanout.items;
    const slotCount = slots.length;
    const total = items.length;
    const mode: MapAnimateMode = animateSettings.mode;
    const sig = `${fanout.clusterKey}|${slotCount}|${total}|${mode}`;

    const alloc = animAllocRef.current;
    if (alloc.sig !== sig || !isAnimating || animateCycleStep <= 0 || alloc.lastStep > animateCycleStep) {
      const initialIndices = new Array<number>(slotCount);
      for (let i = 0; i < slotCount; i++) {
        initialIndices[i] = i % total;
      }
      alloc.sig = sig;
      alloc.lastStep = 0;
      alloc.cursor = Math.min(total, slotCount);
      alloc.assignedIndices = initialIndices;
      alloc.updatedSlots = new Set<number>();
      alloc.shownCount = Math.min(total, slotCount);
    }

    if (isAnimating && animateCycleStep > alloc.lastStep && total > 0) {
      const stepDelta = Math.min(8, animateCycleStep - alloc.lastStep);
      for (let s = 0; s < stepDelta; s++) {
        const curStep = alloc.lastStep + s + 1;
        if (mode === "sequential") {
          const slotIdx = (curStep - 1) % slotCount;
          const itemIdx = (slotCount + curStep - 1) % total;
          alloc.assignedIndices[slotIdx] = itemIdx;
          alloc.updatedSlots = new Set([slotIdx]);
          alloc.shownCount = Math.min(total, slotCount + curStep);
        } else if (mode === "random") {
          const replaceCount = Math.min(slotCount, Math.max(1, animateSettings.randomReplaceCount));
          // Pick `replaceCount` distinct slots randomly via partial Fisher-Yates
          const pool: number[] = new Array(slotCount);
          for (let i = 0; i < slotCount; i++) pool[i] = i;
          for (let i = 0; i < replaceCount; i++) {
            const j = i + Math.floor(Math.random() * (slotCount - i));
            const tmp = pool[i];
            pool[i] = pool[j];
            pool[j] = tmp;
          }
          const picked = new Set<number>();
          for (let i = 0; i < replaceCount; i++) {
            const sIdx = pool[i];
            picked.add(sIdx);
            if (total > slotCount) {
              alloc.assignedIndices[sIdx] = alloc.cursor % total;
              alloc.cursor += 1;
            } else if (total > 1) {
              // Ensure slot visually swaps to a different image in smaller groups
              let candidate = Math.floor(Math.random() * total);
              if (candidate === alloc.assignedIndices[sIdx]) {
                candidate = (candidate + 1) % total;
              }
              alloc.assignedIndices[sIdx] = candidate;
            }
          }
          alloc.updatedSlots = picked;
          alloc.shownCount = Math.min(total, Math.max(slotCount, alloc.cursor));
        } else {
          // mode === "all": replace all visible thumbnails with the next batch at once
          const batchStart = (curStep * slotCount) % total;
          const allPicked = new Set<number>();
          for (let i = 0; i < slotCount; i++) {
            alloc.assignedIndices[i] = (batchStart + i) % total;
            allPicked.add(i);
          }
          alloc.updatedSlots = allPicked;
          alloc.shownCount = Math.min(total, (curStep + 1) * slotCount);
        }
      }
      alloc.lastStep = animateCycleStep;
    }

    const out = slots.map((slot, idx) => ({
      slot,
      item: items[alloc.assignedIndices[idx] % total],
    }));
    return {
      cards: out,
      recentlyUpdatedSlots: new Set(alloc.updatedSlots),
      shownProgressCount: alloc.shownCount,
    };
  }, [fanout, slots, isAnimating, animateCycleStep, animateSettings.mode, animateSettings.randomReplaceCount]);

  const focusedCard = previewIdx !== null ? cards[previewIdx] ?? null : null;

  // Probe details (resolution, size) when previewing a card
  useEffect(() => {
    if (!focusedCard) return;
    const v = focusedCard.item.video;
    const cached = getCachedMediaDetails(v);
    if (!cached || (!cached.width && !cached.height)) {
      void requestMediaFileDetails(v, true)
        .then(() => setDetailsTick((n) => n + 1))
        .catch(() => undefined);
    }
  }, [focusedCard?.item.video.id]);

  const batchTag = fanout ? `group:${fanout.clusterKey}` : "";

  // Prioritize all currently visible expanded cards (plus next lookahead items during Animate)
  useEffect(() => {
    if (!fanout || cards.length === 0) return;
    const toWarm = cards.map((c) => c.item.video);
    if (isAnimating && fanout.items.length > cards.length) {
      const start = Math.min(fanout.items.length, cards.length + animateCycleStep);
      const end = Math.min(fanout.items.length, start + 8);
      for (let i = start; i < end; i++) {
        toWarm.push(fanout.items[i].video);
      }
    }
    prioritizeMapThumbnails(toWarm, batchTag, toWarm.length);
  }, [fanout, cards, batchTag, isAnimating, animateCycleStep]);

  // Pre-warm mega-preview image (instant cached thumb + high-res upgrade) + optional auto-play video stream
  const [previewThumbUrl, setPreviewThumbUrl] = useState<string | null>(null);
  const [previewHighRes, setPreviewHighRes] = useState<HighResMapPreviewEntry | null>(null);
  const playerAudio = usePlayerAudioSync();
  const playback = useMapPreview();
  const autoplayBlockedMute = playback.audioBlocked;
  const effectivePreviewMuted = playerAudio.muted || autoplayBlockedMute;

  useEffect(() => {
    if (!focusedCard) {
      setPreviewThumbUrl(null);
      setPreviewHighRes(null);
      return;
    }
    const video = focusedCard.item.video;
    const cachedThumb = getCachedMapThumbUrl(video);
    setPreviewThumbUrl(cachedThumb);
    let alive = true;
    if (!cachedThumb && video.file) {
      void requestMapThumbUrl(video, {
        allowWhileBackgroundPaused: true,
        priority: "high",
        batchTag,
        front: true,
      }).then((res) => {
        if (alive && res) setPreviewThumbUrl(res);
      });
    }

    // A clip that plays needs no large still, which would decode the same video a second time.
    if (expandSettings.highResPreview && video.file && (focusedCard.item.isPhotoItem || !playsSomewhere)) {
      const cachedHi = getCachedHighResMapPreview(video);
      setPreviewHighRes(cachedHi);
      if (!cachedHi) {
        void requestHighResMapPreview(video).then((entry) => {
          if (alive && entry) setPreviewHighRes(entry);
        });
      }
    } else {
      setPreviewHighRes(null);
    }

    return () => {
      alive = false;
    };
  }, [
    focusedCard?.item.video.id,
    focusedCard?.item.isPhotoItem,
    batchTag,
    expandSettings.highResPreview,
    playsSomewhere,
    qualitySettings.previewMaxDim,
    qualitySettings.previewJpegQuality,
    qualitySettings.previewNativePhotos,
  ]);

  // Play the card in the places that are ticked. One decode serves them all.
  const focusedVideo = focusedCard?.item.video ?? null;
  const focusedIsPhoto = Boolean(focusedCard?.item.isPhotoItem);
  const stillUrl = previewHighRes?.url || previewThumbUrl;
  useEffect(() => {
    if (!focusedVideo) {
      stopMapPreview({ hold: true });
      return;
    }
    // A photo in the large preview is simply shown there.
    if (!playInPlayers && (!playInCard || focusedIsPhoto)) {
      stopMapPreview();
      return;
    }
    showMapPreview({
      video: focusedVideo,
      isPhoto: focusedIsPhoto,
      stillUrl: getCachedMapThumbUrl(focusedVideo),
      players: { main: playInMain, map: playInMap },
    });
    // The card's files are looked up by id; a new object for the same item must not restart it.
  }, [focusedVideo?.id, focusedIsPhoto, playInCard, playInPlayers, playInMain, playInMap]);
  useEffect(() => {
    if (focusedVideo) setMapPreviewStill(focusedVideo.id, stillUrl);
  }, [focusedVideo?.id, stillUrl]);
  useEffect(() => () => stopMapPreview(), []);

  if (!fanout || cards.length === 0) return null;

  const originCX = originRect.x + originRect.w * 0.5;
  const originCY = originRect.y + originRect.h * 0.5;
  const accentStroke = fanout.hasReal ? "16, 185, 129" : "245, 158, 11";
  const accentHex = fanout.hasReal ? "#34d399" : "#fbbf24";
  const closeLeft = Math.min(fanout.width - 28, Math.max(4, originRect.x + originRect.w - 11));
  const closeTop = Math.min(fanout.height - 28, Math.max(4, originRect.y - 11));

  const shownProgress =
    isAnimating && animateCycleStep > 0
      ? Math.min(fanout.items.length, shownProgressCount)
      : cards.length;

  return (
    <div className="absolute inset-0 z-[18] pointer-events-none overflow-hidden">
      {/* Subtle dark veil so fanned-out photos pop while uncovered map thumbnails stay crisp & hoverable */}
      <div className="absolute inset-0 bg-black/18 pointer-events-none transition-opacity duration-200" />

      {/* Elegant curved SVG connector lines linking each thumbnail to its highlighted source group */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox={`0 0 ${fanout.width} ${fanout.height}`}
        preserveAspectRatio="none"
      >
        <defs>
          <filter id="fanout-line-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {cards.map((c, idx) => {
          const isHot = hoveredIdx === idx || previewIdx === idx;
          const isDim = (hoveredIdx !== null || previewIdx !== null) && !isHot;
          const rgb = c.item.isCalculated ? "59, 130, 246" : "37, 99, 235";
          const d = `M ${originCX.toFixed(1)} ${originCY.toFixed(1)} Q ${c.slot.ctrlX.toFixed(1)} ${c.slot.ctrlY.toFixed(1)} ${c.slot.x.toFixed(1)} ${c.slot.y.toFixed(1)}`;
          return (
            <g key={`line_${idx}`}>
              <path
                d={d}
                fill="none"
                stroke={`rgba(${rgb}, ${isHot ? 0.65 : isDim ? 0.05 : 0.22})`}
                strokeWidth={isHot ? 5 : 2}
                strokeLinecap="round"
                style={{ transition: "stroke-opacity 160ms ease, stroke-width 160ms ease" }}
              />
              <path
                d={d}
                fill="none"
                stroke={`rgba(${rgb}, ${isHot ? 0.98 : isDim ? 0.14 : 0.56})`}
                strokeWidth={isHot ? 2 : 1.15}
                strokeDasharray={isHot ? undefined : "4 4"}
                strokeLinecap="round"
                filter={isHot ? "url(#fanout-line-glow)" : undefined}
                style={{ transition: "stroke-opacity 160ms ease" }}
              />
              <circle
                cx={c.slot.x}
                cy={c.slot.y}
                r={isHot ? 4 : 2.5}
                fill={isHot ? "#60a5fa" : "#2563eb"}
                opacity={isDim ? 0.2 : 0.9}
              />
            </g>
          );
        })}
      </svg>

      {/* Highlighted frame around the EXACT source thumbnail being expanded */}
      <div
        className="absolute pointer-events-none rounded-lg"
        style={{
          left: originRect.x - 4,
          top: originRect.y - 4,
          width: originRect.w + 8,
          height: originRect.h + 8,
          border: `3px solid ${accentHex}`,
          boxShadow: `0 0 0 2px rgba(0,0,0,0.85), 0 0 24px rgba(${accentStroke}, 0.85), inset 0 0 12px rgba(${accentStroke}, 0.22)`,
          zIndex: 21,
        }}
      >
        <div
          className="absolute top-full mt-0.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full text-[9.5px] font-semibold tracking-wide whitespace-nowrap shadow-lg"
          style={{
            backgroundColor: "rgba(9, 9, 11, 0.94)",
            border: `1px solid ${accentHex}`,
            color: accentHex,
          }}
        >
          {isAnimating && fanout.items.length > slots.length
            ? `${shownProgress} / ${fanout.totalCount.toLocaleString()} cycling`
            : `${cards.length} of ${fanout.totalCount.toLocaleString()} expanded`}
          <FilmstripButton title={filmstripButtonTitle(fanout.totalCount)} onPress={onPlayAll} />
        </div>
      </div>

      {/* Close X button pinned directly at the top-right corner of the source thumbnail */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseEnter={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        className="absolute pointer-events-auto z-30 flex items-center justify-center w-6 h-6 rounded-full bg-zinc-950/95 border-2 text-white shadow-[0_4px_14px_rgba(0,0,0,0.9)] hover:bg-red-600 hover:border-red-300 transition-colors cursor-pointer"
        style={{
          left: closeLeft,
          top: closeTop,
          borderColor: accentHex,
        }}
        title="Close expanded thumbnails from this group (Esc)"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      {/* Top-center discrete status pill bar to dismiss manually */}
      <div
        className="absolute top-2 left-1/2 -translate-x-1/2 pointer-events-auto z-30 flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-950/92 border border-zinc-700/80 shadow-xl backdrop-blur-md text-[11px] text-zinc-200"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${isAnimating ? "animate-pulse" : ""}`}
          style={{ backgroundColor: accentHex }}
        />
        <span className="truncate max-w-[180px] font-medium">
          {fanout.groupLabel}
        </span>
        <span className="font-mono text-[10px] text-zinc-400">
          {isAnimating && fanout.items.length > slots.length
            ? `${shownProgress} / ${fanout.totalCount.toLocaleString()} shown`
            : `${cards.length} of ${fanout.totalCount.toLocaleString()} shown`}
        </span>
        {playInPlayers && !playInCard ? (
          <AutoPlayChoices visible={visiblePlayers} onOpenPlayer={onOpenPlayer} />
        ) : (
        <span className="text-[10px] text-zinc-500 hidden md:inline">
          {isAnimating
            ? "· Auto-touring (hover card to pause)"
            : expandSettings.previewExpandMode === "click"
              ? "· Click card to enlarge · move map to clear"
              : `· Hold card ${(expandSettings.previewExpandDelayMs / 1000).toFixed(expandSettings.previewExpandDelayMs % 100 === 0 ? 1 : 2)}s to enlarge · move map to clear`}
        </span>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="ml-0.5 p-0.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
          title="Clear expanded thumbnails (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Interactive maximized fanned-out thumbnail cards (deep blue outline to distinguish from glowing map thumbnails) */}
      {cards.map(({ slot, item }, idx) => {
        const isHot = hoveredIdx === idx || previewIdx === idx;
        const isJustUpdated = isAnimating && recentlyUpdatedSlots.has(idx) && !isHot;
        const isLarge = cardW >= 132;
        const isHuge = cardW >= 240;
        const borderClass = isHot
          ? cBorderHot(item.isCalculated)
          : isJustUpdated
            ? "border-2 border-blue-400 ring-2 ring-blue-500/80 shadow-[0_0_22px_rgba(37,99,235,0.65)]"
            : "border-2 border-blue-800 hover:border-blue-400 shadow-[0_12px_30px_rgba(0,0,0,0.82)]";

        return (
          <button
            key={`slot_${idx}`}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseEnter={() => {
              isPointerOverCardOrPreviewRef.current = true;
              clearHideTimer();
              clearPreviewDelayTimer();
              setAlbumMenuOpen(false);
              setHoveredIdx(idx);
              onInteractionPauseChange?.(true);

              // Immediately warm the high-resolution preview in the background while hovering / ring fills
              if (item.video.file) {
                if (
                  expandSettings.highResPreview &&
                  (item.isPhotoItem || !playsSomewhere) &&
                  !getCachedHighResMapPreview(item.video)
                ) {
                  void requestHighResMapPreview(item.video);
                }
                if (!getCachedMapThumbUrl(item.video)) {
                  void requestMapThumbUrl(item.video, {
                    allowWhileBackgroundPaused: true,
                    priority: "high",
                    batchTag,
                    front: true,
                  });
                }
              }

              if (expandSettings.previewExpandMode === "hover") {
                setPreviewLocked(false);
                if (previewIdx === idx) {
                  // Already showing this exact card's preview
                  return;
                }
                const delay = expandSettings.previewExpandDelayMs;
                if (!item.isPhotoItem && playsSomewhere) warmMapPreview(item.video);
                setPendingPreview({
                  idx,
                  triggerKey: `${idx}:${item.video.id}:${Date.now()}`,
                  durationMs: delay,
                });
                previewDelayTimerRef.current = window.setTimeout(() => {
                  previewDelayTimerRef.current = null;
                  setPendingPreview(null);
                  setPreviewIdx(idx);
                }, delay);
              }
            }}
            onMouseLeave={() => {
              isPointerOverCardOrPreviewRef.current = false;
              clearPreviewDelayTimer();
              setHoveredIdx((cur) => (cur === idx ? null : cur));
              scheduleHidePreview();
            }}
            onContextMenu={(e) => {
              clearPreviewDelayTimer();
              onItemContextMenu?.(e, item);
            }}
            onClick={(e) => {
              e.stopPropagation();
              isPointerOverCardOrPreviewRef.current = true;
              clearHideTimer();
              clearPreviewDelayTimer(true);
              setAlbumMenuOpen(false);
              if (previewIdx === idx && previewLocked) {
                setPreviewLocked(false);
                setPreviewIdx(null);
                onInteractionPauseChange?.(false);
              } else {
                setPreviewIdx(idx);
                setPreviewLocked(true);
                onInteractionPauseChange?.(true);
              }
            }}
            className={`absolute pointer-events-auto rounded-lg overflow-hidden bg-zinc-950 cursor-pointer transition-all duration-150 group ${borderClass}`}
            style={{
              left: slot.x - slot.w / 2,
              top: slot.y - slot.h / 2,
              width: slot.w,
              height: slot.h,
              transform: isHot ? "scale(1.03)" : "scale(1)",
              zIndex: isHot ? 28 : isJustUpdated ? 24 : 20,
              animationDelay: `${slot.delayMs}ms`,
            }}
            title={`${item.video.name}${item.timestampMs > 0 ? " · " + new Date(item.timestampMs).toLocaleDateString() : ""}`}
          >
            <FanoutCardThumb item={item} batchTag={batchTag} cardCount={cards.length} />
            {!item.isPhotoItem && <VideoTriangle />}
            <div
              className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/55 to-transparent flex items-center justify-between gap-2 font-mono text-zinc-100 ${
                isHuge ? "px-3 py-1.5 text-[12px]" : isLarge ? "px-2 py-1 text-[10px]" : "px-1.5 py-0.5 text-[9px]"
              }`}
            >
              <span className="truncate">
                {isHuge ? `${item.video.name} · ` : ""}
                {item.timestampMs > 0
                  ? new Date(item.timestampMs).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      ...(isLarge ? { year: "2-digit" as const } : {}),
                    })
                  : item.isPhotoItem
                    ? "Photo"
                    : "Video"}
              </span>
              {!item.isPhotoItem && item.video.duration > 0 && (
                <span className="text-sky-300 shrink-0">
                  {formatDuration(item.video.duration)}
                </span>
              )}
            </div>
          </button>
        );
      })}

      {/* 500ms (configurable) "Preview: (Circle)" progress indicator on hovered expanded card */}
      {pendingPreview && cards[pendingPreview.idx] && (
        <PreviewProgressBadge
          slot={cards[pendingPreview.idx].slot}
          viewW={fanout.width}
          viewH={fanout.height}
          durationMs={pendingPreview.durationMs}
          triggerKey={pendingPreview.triggerKey}
          isCalculated={cards[pendingPreview.idx].item.isCalculated}
        />
      )}

      {/* Giant Hover / Click Expanded Preview — fills open map right to the edge without overlapping the thumbnail itself */}
      {focusedCard && (playInCard || !playInPlayers || previewLocked) && (() => {
        const { item, slot } = focusedCard;
        const details = getCachedMediaDetails(item.video);
        void detailsTick;
        const res = formatMediaResolution(details?.width, details?.height);
        const sz = item.video.size || (item.video.file as any)?.size || details?.sizeBytes || 0;
        const matchingAlbums = resolveMatchingAlbums(item);
        const box = computeMegaPreviewRect(slot, fanout.width, fanout.height);

        return (
          <div
            className="absolute z-40 pointer-events-auto rounded-xl bg-zinc-950/97 border border-zinc-600/90 shadow-[0_24px_70px_rgba(0,0,0,0.92)] backdrop-blur-md overflow-hidden flex flex-col text-zinc-100"
            style={{
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              const isPlayingHere = playInCard && playback.video?.id === item.video.id;
              onItemContextMenu?.(e, item, isPlayingHere ? getMapPreviewVideo()?.currentTime : undefined);
            }}
            onMouseEnter={() => {
              isPointerOverCardOrPreviewRef.current = true;
              clearHideTimer();
              onInteractionPauseChange?.(true);
            }}
            onMouseLeave={() => {
              isPointerOverCardOrPreviewRef.current = false;
              scheduleHidePreview();
            }}
          >
            {/* Full-bleed crisp image / auto-playing video viewport */}
            {(() => {
              const displayUrl =
                (expandSettings.highResPreview ? previewHighRes?.url : null) || previewThumbUrl;
              const showingVideo =
                !item.isPhotoItem &&
                playInCard &&
                playback.video?.id === item.video.id &&
                !playback.failed;

              return (
                <div
                  onClick={() => {
                    if (!showingVideo) onPlay(item);
                  }}
                  className={`relative flex-1 min-h-0 w-full bg-black overflow-hidden flex items-center justify-center ${
                    showingVideo ? "" : "cursor-pointer group/fp"
                  }`}
                >
                  {showingVideo ? (
                    <MapPreviewVideo key={item.video.id} />
                  ) : displayUrl ? (
                    <img
                      src={displayUrl}
                      alt={item.video.name}
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-zinc-500">
                      <Film className="w-10 h-10" />
                      <span className="text-[11px] font-mono">Loading preview…</span>
                    </div>
                  )}

                  {!showingVideo && (
                    <div className="pointer-events-none absolute inset-0 bg-black/0 group-hover/fp:bg-black/20 flex items-center justify-center transition-colors">
                      <Play className="w-12 h-12 text-white opacity-0 group-hover/fp:opacity-95 drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)] transition-opacity" />
                    </div>
                  )}

                  {showingVideo && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="absolute top-2.5 left-2.5 inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/82 border border-zinc-600/80 text-[10.5px] font-mono text-zinc-100 shadow-lg backdrop-blur-sm"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (autoplayBlockedMute) {
                            unblockMapPreviewAudio();
                            return;
                          }
                          playerAudio.toggleMute();
                        }}
                        className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                        title={
                          autoplayBlockedMute
                            ? "Browser muted autoplay; click to enable synced player audio"
                            : playerAudio.muted
                              ? "Unmute (syncs with Player)"
                              : "Mute (syncs with Player)"
                        }
                      >
                        {effectivePreviewMuted ? (
                          <VolumeX className="w-3.5 h-3.5 text-amber-300" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                        )}
                        <span>
                          {autoplayBlockedMute
                            ? "Click Audio"
                            : effectivePreviewMuted
                              ? "Muted"
                              : `${Math.round(playerAudio.volume * 100)}%`}
                        </span>
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={effectivePreviewMuted ? 0 : playerAudio.volume}
                        onChange={(e) => {
                          if (autoplayBlockedMute) unblockMapPreviewAudio();
                          playerAudio.setVolume(parseFloat(e.target.value));
                        }}
                        className="w-16 accent-emerald-400 bg-zinc-700 rounded h-1 cursor-pointer"
                        title="Preview & Player synced volume"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      clearHideTimer();
                      clearPreviewDelayTimer();
                      setPreviewLocked(false);
                      setPreviewIdx(null);
                      setHoveredIdx(null);
                      onInteractionPauseChange?.(false);
                    }}
                    className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-black/75 border border-zinc-600 text-zinc-200 hover:text-white hover:bg-zinc-800 cursor-pointer"
                    title="Close preview"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  {!showingVideo && !item.isPhotoItem && item.video.duration > 0 && (
                    <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded bg-black/82 text-[11px] font-mono text-sky-200 border border-sky-500/30">
                      {formatDuration(item.video.duration)}
                    </span>
                  )}
                  {(res || (expandSettings.highResPreview && previewHighRes)) && (
                    <span
                      className={`absolute ${showingVideo ? "top-2.5 right-12" : "bottom-2.5 right-2.5"} px-2 py-0.5 rounded bg-black/82 text-[11px] font-mono text-cyan-200 border border-cyan-500/30 flex items-center gap-1.5 pointer-events-none`}
                    >
                      <Monitor className="w-3 h-3" />
                      <span>
                        {res?.short ||
                          (previewHighRes && previewHighRes.width > 0
                            ? `${previewHighRes.width}×${previewHighRes.height}`
                            : "HD")}
                      </span>
                      {expandSettings.highResPreview && previewHighRes && (
                        <span className="text-[9.5px] font-bold px-1 py-0 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40 uppercase">
                          {previewHighRes.isNativePhoto
                            ? "FULL"
                            : qualitySettings.previewTier === "custom"
                              ? `${qualitySettings.previewMaxDim}p`
                              : qualitySettings.previewTier}
                        </span>
                      )}
                    </span>
                  )}
                </div>
              );
            })()}

            {/* Compact high-density metadata + action bar */}
            <div className="shrink-0 bg-zinc-950/98 border-t border-zinc-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="w-full">
                <AutoPlayChoices visible={visiblePlayers} onOpenPlayer={onOpenPlayer} />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[12.5px] font-semibold text-white truncate" title={item.video.name}>
                    {item.video.name}
                  </span>
                  <span
                    className={`shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      item.isCalculated
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                        : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    }`}
                  >
                    {item.isCalculated ? "Calc GPS" : "Real GPS"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-zinc-400 font-mono">
                  <span className="inline-flex items-center gap-1 text-zinc-200 truncate max-w-[260px]">
                    {item.geo.isOcean ? (
                      <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
                    ) : (
                      <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                    )}
                    <span className="truncate">{item.locationLabel || formatGpsForGoogleMaps(item.coords)}</span>
                  </span>
                  {item.timestampMs > 0 && (
                    <span>
                      {new Date(item.timestampMs).toLocaleDateString()}{" "}
                      {new Date(item.timestampMs).toLocaleTimeString([], {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                  {sz > 0 && <span>{formatInfoSize(sz)}</span>}
                  {matchingAlbums.length > 0 && (
                    <span className="text-zinc-300 truncate max-w-[180px]">
                      {matchingAlbums.map((a) => a.name).join(", ")}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onPlay(item)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11.5px] font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Play</span>
                </button>

                {matchingAlbums.length > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (matchingAlbums.length === 1) onOpenInAlbum(matchingAlbums[0], item);
                        else setAlbumMenuOpen((v) => !v);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700/90 hover:bg-emerald-600 text-white text-[11.5px] font-semibold cursor-pointer"
                      title="Open in Album"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Open in Album</span>
                      {matchingAlbums.length > 1 && <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                    {albumMenuOpen && matchingAlbums.length > 1 && (
                      <div className="absolute bottom-full right-0 mb-1.5 w-52 rounded-lg bg-zinc-950 border border-zinc-700 shadow-2xl py-1 z-50">
                        {matchingAlbums.map((alb) => (
                          <button
                            key={alb.id}
                            type="button"
                            onClick={() => {
                              setAlbumMenuOpen(false);
                              onOpenInAlbum(alb, item);
                            }}
                            className="w-full text-left px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800 hover:text-white truncate cursor-pointer"
                          >
                            {alb.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onOpenInfo(item, previewThumbUrl)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-100 text-[11.5px] font-medium cursor-pointer"
                  title="Open Advanced Info Panel"
                >
                  <Info className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Info</span>
                </button>

                <button
                  type="button"
                  onClick={() => void showInExplorer(getRevealFilePath(item.video, matchingAlbums), true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-100 text-[11.5px] font-medium cursor-pointer"
                  title="Open in Windows Explorer, focus to front, and select this file"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
                  <span>Open in Windows Explorer</span>
                </button>

                {onFilterMapWithFolder && (
                  <button
                    type="button"
                    onClick={() => {
                      const rawFilePath =
                        getRevealFilePath(item.video, matchingAlbums) ||
                        item.video.absolutePath ||
                        item.video.relativePath ||
                        "";
                      const folderPath = getFolderFromMediaPath(rawFilePath);
                      if (!folderPath) {
                        showAppToast({
                          variant: "info",
                          title: "Filter Map with Folder",
                          message: "No folder path is available for this item.",
                        });
                        return;
                      }
                      onFilterMapWithFolder(item, folderPath);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-950/80 hover:bg-emerald-900/90 border border-emerald-600/70 text-emerald-100 text-[11.5px] font-medium cursor-pointer"
                    title="Open Graphical Folder Selector with this item's folder selected so you can pick it or a parent folder to filter the Map"
                  >
                    <Filter className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Filter Map with Folder</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

function cBorderHot(isCalculated: boolean): string {
  return isCalculated
    ? "border-2 border-blue-300 ring-2 ring-blue-500/90 shadow-[0_0_24px_rgba(37,99,235,0.65)]"
    : "border-2 border-blue-300 ring-2 ring-blue-400/90 shadow-[0_0_24px_rgba(59,130,246,0.7)]";
}
