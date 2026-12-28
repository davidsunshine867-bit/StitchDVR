import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Info,
  MapPin,
  Monitor,
  Play,
  Waves,
  X,
} from "lucide-react";
import { Album, VideoFile } from "../types";
import { GpsCoordinates, ReverseGeocodeResult, formatGpsForGoogleMaps } from "../gpsUtils";
import { getCachedMediaDetails, requestMediaFileDetails } from "../mediaDetailsCache";
import { formatDuration, formatInfoSize } from "../utils";
import { formatMediaResolution } from "./AdvancedInfoPanel";
import { getCachedMapThumbUrl, requestMapThumbUrl } from "./mapThumbnailHelper";
import type { MapScreenThumbRect } from "./OfflineVectorMapCanvas";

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
}

interface PositionedFanoutCard {
  item: FanoutMediaItem;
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
const CARD_ASPECT = 1.56; // crisp landscape photo/video framing

function sampleGroupItems(items: FanoutMediaItem[], maxCount: number): FanoutMediaItem[] {
  if (items.length <= maxCount) return items;
  const out: FanoutMediaItem[] = [];
  const stride = (items.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    out.push(items[Math.min(items.length - 1, Math.round(i * stride))]);
  }
  return out;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function buildObstacleRects(
  width: number,
  height: number,
  originRect: MapScreenThumbRect,
  obstacles: MapScreenThumbRect[] | undefined,
): Rect[] {
  const out: Rect[] = [];

  // Keep the highlighted source thumbnail + its top-right X button clear
  out.push({
    x1: originRect.x - 14,
    y1: originRect.y - 20,
    x2: originRect.x + originRect.w + 22,
    y2: originRect.y + originRect.h + 14,
  });

  // Keep every other visible map thumbnail clear so user can hover them directly
  if (obstacles && obstacles.length > 0) {
    const obsMargin = 8;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.key === originRect.key) continue;
      out.push({
        x1: o.x - obsMargin,
        y1: o.y - obsMargin,
        x2: o.x + o.w + obsMargin,
        y2: o.y + o.h + obsMargin,
      });
    }
  }

  // Keep top-center status pill clear
  const pillHalfW = Math.min(280, width * 0.34);
  out.push({
    x1: width * 0.5 - pillHalfW,
    y1: 0,
    x2: width * 0.5 + pillHalfW,
    y2: 46,
  });

  // Keep bottom-right scale bar clear on desktop-sized maps
  if (width > 560 && height > 300) {
    out.push({
      x1: width - 196,
      y1: height - 52,
      x2: width,
      y2: height,
    });
  }

  return out;
}

/**
 * Selects up to `targetCount` slots from a pool of valid open grid slots
 * with even spatial coverage across the entire map viewport (including corners like top-left).
 */
function pickSpreadSlots(
  slots: Array<{ x: number; y: number }>,
  targetCount: number,
  width: number,
  height: number,
): Array<{ x: number; y: number }> {
  if (slots.length <= targetCount) return slots;
  // Sort deterministically in reading order, then sample evenly across the list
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
  // Ensure corners are balanced if any slots remain unused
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

function layoutFanoutCards(
  originRect: MapScreenThumbRect,
  obstacles: MapScreenThumbRect[] | undefined,
  width: number,
  height: number,
  allItems: FanoutMediaItem[],
): { cards: PositionedFanoutCard[]; cardW: number; cardH: number } {
  const totalAvailable = allItems.length;
  if (totalAvailable === 0 || width < 180 || height < 140) {
    return { cards: [], cardW: 0, cardH: 0 };
  }

  const originCX = originRect.x + originRect.w * 0.5;
  const originCY = originRect.y + originRect.h * 0.5;

  const minTarget = Math.min(MIN_PREFERRED_CARDS, totalAvailable);
  const maxTarget = Math.min(MAX_FANOUT_CARDS, totalAvailable);
  const obstacleRects = buildObstacleRects(width, height, originRect, obstacles);

  const safeLeft = 14;
  const safeRight = width - (width > 560 ? 64 : 14);
  const safeTop = 18;
  const safeBottom = height - 16;
  const usableW = Math.max(120, safeRight - safeLeft);
  const usableH = Math.max(100, safeBottom - safeTop);

  // Track best layout by total visible photo area while guaranteeing >= minTarget (24) whenever possible
  let bestSlots: Array<{ x: number; y: number }> = [];
  let bestW = 92;
  let bestH = Math.round(92 / CARD_ASPECT);
  let bestCount = 0;
  let bestScore = -1;
  let bestMeetsMin = false;

  const minW = 78;
  const maxW = Math.min(256, Math.floor(usableW * 0.34));

  for (let w = maxW; w >= minW; w -= 4) {
    const h = Math.round(w / CARD_ASPECT);
    const gap = w >= 150 ? 11 : w >= 115 ? 9 : 7;
    const stepX = w + gap;
    const stepY = h + gap;
    const cols = Math.floor((usableW + gap) / stepX);
    const rows = Math.floor((usableH + gap) / stepY);
    if (cols < 1 || rows < 1) continue;

    // Quick upper bound prune
    if (cols * rows < minTarget && bestMeetsMin) continue;

    const totalGridW = cols * w + (cols - 1) * gap;
    const totalGridH = rows * h + (rows - 1) * gap;
    const baseLeft = safeLeft + (usableW - totalGridW) * 0.5;
    const baseTop = safeTop + (usableH - totalGridH) * 0.5;

    // Try a couple of clean grid alignments so obstacle gaps are maximized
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
          if (!hit) {
            openSlots.push({ x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 });
          }
        }
      }

      const fitCount = Math.min(maxTarget, openSlots.length);
      if (fitCount === 0) continue;

      const meetsMin = fitCount >= minTarget;
      // Score maximizes total visible picture pixel area, slightly preferring bigger cards
      const score = w * h * fitCount * Math.pow(w / 100, 0.25);

      if (
        (meetsMin && !bestMeetsMin) ||
        (meetsMin === bestMeetsMin &&
          (score > bestScore || (score === bestScore && fitCount > bestCount)))
      ) {
        bestMeetsMin = meetsMin;
        bestScore = score;
        bestSlots = openSlots;
        bestW = w;
        bestH = h;
        bestCount = fitCount;
      }
    }
  }

  // Absolute fallback if map is completely jammed with thumbnails
  if (bestSlots.length === 0) {
    const w = 96;
    const h = Math.round(w / CARD_ASPECT);
    const stepX = w + 10;
    const stepY = h + 10;
    for (let y = safeTop + h * 0.5 + 36; y < safeBottom - h * 0.5; y += stepY) {
      for (let x = safeLeft + w * 0.5; x < safeRight - w * 0.5; x += stepX) {
        const d = Math.hypot(x - originCX, y - originCY);
        if (d > w * 0.9) bestSlots.push({ x, y });
      }
    }
    bestW = w;
    bestH = h;
    bestCount = Math.min(maxTarget, bestSlots.length);
  }

  const chosenSlots = pickSpreadSlots(bestSlots, bestCount, width, height);
  const chosenItems = sampleGroupItems(allItems, chosenSlots.length);

  // Assign items in reading order so fanning feels intentional and balanced
  const orderedSlots = chosenSlots.slice().sort((a, b) => {
    const rowA = Math.round(a.y / Math.max(24, bestH * 0.6));
    const rowB = Math.round(b.y / Math.max(24, bestH * 0.6));
    if (rowA !== rowB) return rowA - rowB;
    return a.x - b.x;
  });

  const cards: PositionedFanoutCard[] = orderedSlots.map((pos, idx) => {
    const dx = pos.x - originCX;
    const dy = pos.y - originCY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const curveSign = idx % 2 === 0 ? 1 : -1;
    const bow = Math.min(40, dist * 0.11) * curveSign;
    const nx = -dy / dist;
    const ny = dx / dist;
    const ctrlX = (originCX + pos.x) * 0.5 + nx * bow;
    const ctrlY = (originCY + pos.y) * 0.5 + ny * bow;
    return {
      item: chosenItems[idx],
      x: pos.x,
      y: pos.y,
      w: bestW,
      h: bestH,
      ctrlX,
      ctrlY,
      delayMs: Math.min(260, idx * 10),
    };
  });

  return { cards, cardW: bestW, cardH: bestH };
}

const FanoutCardThumb: React.FC<{
  item: FanoutMediaItem;
}> = React.memo(({ item }) => {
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
    void requestMapThumbUrl(item.video, { allowWhileBackgroundPaused: true }).then((res) => {
      if (alive && res) setThumbUrl(res);
    });
    return () => {
      alive = false;
    };
  }, [item.video]);

  if (thumbUrl) {
    return (
      <img
        src={thumbUrl}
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
        <ImageIcon className="w-5 h-5 text-emerald-400/70" />
      ) : (
        <Film className="w-5 h-5 text-sky-400/70" />
      )}
    </div>
  );
});

interface MapGroupFanoutOverlayProps {
  fanout: MapFanoutState | null;
  onDismiss: () => void;
  onPlay: (item: FanoutMediaItem) => void;
  onOpenInAlbum: (album: Album, item: FanoutMediaItem) => void;
  onOpenInfo: (item: FanoutMediaItem, thumbUrl: string | null) => void;
  resolveMatchingAlbums: (item: FanoutMediaItem) => Album[];
}

export const MapGroupFanoutOverlay: React.FC<MapGroupFanoutOverlayProps> = ({
  fanout,
  onDismiss,
  onPlay,
  onOpenInAlbum,
  onOpenInfo,
  resolveMatchingAlbums,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [detailsTick, setDetailsTick] = useState(0);

  // Reset active card when group changes
  useEffect(() => {
    setHoveredIdx(null);
    setActiveIdx(null);
    setAlbumMenuOpen(false);
  }, [fanout?.clusterKey]);

  // ESC dismisses fan-out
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
    // Graceful fallback when canvas didn't supply exact rect (e.g. pin hover)
    return {
      key: fanout.clusterKey,
      x: fanout.originX - 36,
      y: fanout.originY - 24,
      w: 72,
      h: 48,
    };
  }, [fanout]);

  const { cards } = useMemo(() => {
    if (!fanout) return { cards: [] as PositionedFanoutCard[], cardW: 0, cardH: 0 };
    return layoutFanoutCards(
      originRect,
      fanout.obstacles,
      fanout.width,
      fanout.height,
      fanout.items,
    );
  }, [fanout, originRect]);

  const focusedCard = activeIdx !== null ? cards[activeIdx] ?? null : null;

  // Probe details (for resolution) when a fan-out card is clicked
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

  if (!fanout || cards.length === 0) return null;

  const originCX = originRect.x + originRect.w * 0.5;
  const originCY = originRect.y + originRect.h * 0.5;
  const accentStroke = fanout.hasReal ? "16, 185, 129" : "245, 158, 11";
  const accentHex = fanout.hasReal ? "#34d399" : "#fbbf24";
  const closeLeft = Math.min(fanout.width - 28, Math.max(4, originRect.x + originRect.w - 11));
  const closeTop = Math.min(fanout.height - 28, Math.max(4, originRect.y - 11));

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
          const isHot = hoveredIdx === idx || activeIdx === idx;
          const isDim = (hoveredIdx !== null || activeIdx !== null) && !isHot;
          const rgb = c.item.isCalculated ? "245, 158, 11" : "16, 185, 129";
          const d = `M ${originCX.toFixed(1)} ${originCY.toFixed(1)} Q ${c.ctrlX.toFixed(1)} ${c.ctrlY.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
          return (
            <g key={c.item.video.id + "_" + idx}>
              <path
                d={d}
                fill="none"
                stroke={`rgba(${rgb}, ${isHot ? 0.6 : isDim ? 0.06 : 0.18})`}
                strokeWidth={isHot ? 5 : 2.2}
                strokeLinecap="round"
                style={{ transition: "stroke-opacity 160ms ease, stroke-width 160ms ease" }}
              />
              <path
                d={d}
                fill="none"
                stroke={`rgba(${rgb}, ${isHot ? 0.98 : isDim ? 0.14 : 0.52})`}
                strokeWidth={isHot ? 2 : 1.05}
                strokeDasharray={isHot ? undefined : "4 4"}
                strokeLinecap="round"
                filter={isHot ? "url(#fanout-line-glow)" : undefined}
                style={{ transition: "stroke-opacity 160ms ease" }}
              />
              <circle
                cx={c.x}
                cy={c.y}
                r={isHot ? 4 : 2.5}
                fill={c.item.isCalculated ? "#fbbf24" : "#34d399"}
                opacity={isDim ? 0.2 : 0.85}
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
          className="absolute -bottom-5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[9.5px] font-semibold tracking-wide whitespace-nowrap shadow-lg"
          style={{
            backgroundColor: "rgba(9, 9, 11, 0.94)",
            border: `1px solid ${accentHex}`,
            color: accentHex,
          }}
        >
          {cards.length} of {fanout.totalCount.toLocaleString()} expanded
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
        className="absolute top-2.5 left-1/2 -translate-x-1/2 pointer-events-auto z-30 flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-950/92 border border-zinc-700/80 shadow-xl backdrop-blur-md text-[11px] text-zinc-200"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: accentHex }}
        />
        <span className="truncate max-w-[260px] font-medium">
          {fanout.groupLabel}
        </span>
        <span className="font-mono text-[10px] text-zinc-400">
          {cards.length} of {fanout.totalCount.toLocaleString()} shown
        </span>
        <span className="text-[10px] text-zinc-500 hidden md:inline">
          · Hover another thumbnail to switch, or move map / zoom out
        </span>
        <button
          type="button"
          onClick={onDismiss}
          className="ml-0.5 p-0.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
          title="Clear expanded thumbnails (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Interactive maximized fanned-out thumbnail cards */}
      {cards.map((c, idx) => {
        const isHot = hoveredIdx === idx || activeIdx === idx;
        const isLarge = c.w >= 132;
        const borderClass = isHot
          ? c.item.isCalculated
            ? "border-amber-300 ring-2 ring-amber-400/70"
            : "border-emerald-300 ring-2 ring-emerald-400/70"
          : c.item.isCalculated
            ? "border-amber-500/80 hover:border-amber-300"
            : "border-emerald-500/80 hover:border-emerald-300";

        return (
          <button
            key={c.item.video.id + "_card_" + idx}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
            onClick={(e) => {
              e.stopPropagation();
              setAlbumMenuOpen(false);
              setActiveIdx((cur) => (cur === idx ? null : idx));
            }}
            className={`absolute pointer-events-auto rounded-lg overflow-hidden border bg-zinc-950 shadow-[0_12px_32px_rgba(0,0,0,0.78)] cursor-pointer transition-transform duration-150 group ${borderClass}`}
            style={{
              left: c.x - c.w / 2,
              top: c.y - c.h / 2,
              width: c.w,
              height: c.h,
              transform: isHot ? "scale(1.06)" : "scale(1)",
              zIndex: isHot ? 26 : 20,
              animationDelay: `${c.delayMs}ms`,
            }}
            title={`${c.item.video.name}${c.item.timestampMs > 0 ? " · " + new Date(c.item.timestampMs).toLocaleDateString() : ""}`}
          >
            <FanoutCardThumb item={c.item} />
            <div
              className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/55 to-transparent flex items-center justify-between gap-1.5 font-mono text-zinc-100 ${
                isLarge ? "px-2 py-1 text-[10px]" : "px-1.5 py-0.5 text-[9px]"
              }`}
            >
              <span className="truncate">
                {c.item.timestampMs > 0
                  ? new Date(c.item.timestampMs).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      ...(isLarge ? { year: "2-digit" as const } : {}),
                    })
                  : c.item.isPhotoItem
                    ? "Photo"
                    : "Video"}
              </span>
              {!c.item.isPhotoItem && c.item.video.duration > 0 && (
                <span className="text-sky-300 shrink-0">
                  {formatDuration(c.item.video.duration)}
                </span>
              )}
            </div>
          </button>
        );
      })}

      {/* Focused fanned-out item preview card (Play, Open in Album, Info, rich metadata) */}
      {focusedCard && (() => {
        const { item } = focusedCard;
        const details = getCachedMediaDetails(item.video);
        void detailsTick;
        const res = formatMediaResolution(details?.width, details?.height);
        const sz = item.video.size || (item.video.file as any)?.size || details?.sizeBytes || 0;
        const matchingAlbums = resolveMatchingAlbums(item);
        const thumbUrl = getCachedMapThumbUrl(item.video);
        const cardW = 320;
        const left = Math.max(12, Math.min(fanout.width - cardW - 12, focusedCard.x - cardW / 2));
        const showAbove = focusedCard.y > fanout.height * 0.54;
        const top = showAbove
          ? Math.max(54, focusedCard.y - focusedCard.h / 2 - 12)
          : Math.min(fanout.height - 245, focusedCard.y + focusedCard.h / 2 + 12);

        return (
          <div
            className="absolute z-40 pointer-events-auto rounded-xl bg-zinc-950/96 border border-zinc-700/90 shadow-[0_18px_50px_rgba(0,0,0,0.85)] backdrop-blur-md p-2.5 text-zinc-100 space-y-2"
            style={{
              width: cardW,
              left,
              top,
              transform: showAbove ? "translateY(-100%)" : "none",
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-white truncate" title={item.video.name}>
                  {item.video.name}
                </div>
                <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1.5 mt-0.5">
                  <span className={item.isCalculated ? "text-amber-400" : "text-emerald-400"}>
                    {item.isCalculated ? "Calc GPS" : "Real GPS"}
                  </span>
                  {item.timestampMs > 0 && (
                    <>
                      <span>·</span>
                      <span>{new Date(item.timestampMs).toLocaleDateString()}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveIdx(null)}
                className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
                title="Close preview"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              onClick={() => onPlay(item)}
              className="relative h-32 w-full rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 cursor-pointer group/fp"
            >
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt={item.video.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-zinc-500">
                  <Film className="w-6 h-6" />
                </div>
              )}
              <div className="absolute inset-0 bg-black/0 group-hover/fp:bg-black/35 flex items-center justify-center transition-colors">
                <Play className="w-7 h-7 text-white opacity-0 group-hover/fp:opacity-100 drop-shadow" />
              </div>
              {!item.isPhotoItem && item.video.duration > 0 && (
                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-sky-200">
                  {formatDuration(item.video.duration)}
                </span>
              )}
              {res && (
                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-cyan-200 flex items-center gap-1">
                  <Monitor className="w-2.5 h-2.5" />
                  {res.short}
                </span>
              )}
            </div>

            <div className="rounded-lg bg-zinc-900/70 border border-zinc-800/80 px-2 py-1.5 space-y-1 text-[10.5px]">
              <div className="flex items-start gap-1.5 text-zinc-200">
                {item.geo.isOcean ? (
                  <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                ) : (
                  <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                )}
                <span className="truncate">{item.locationLabel || formatGpsForGoogleMaps(item.coords)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-zinc-400">
                {sz > 0 && <span>{formatInfoSize(sz)}</span>}
                {item.timestampMs > 0 && (
                  <span>
                    {new Date(item.timestampMs).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                )}
                {matchingAlbums.length > 0 && (
                  <span className="truncate max-w-[160px] text-zinc-300">
                    {matchingAlbums.map((a) => a.name).join(", ")}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onPlay(item)}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3" />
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
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-700/85 hover:bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                    title="Open in Album"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>Album</span>
                    {matchingAlbums.length > 1 && <ChevronDown className="w-3 h-3" />}
                  </button>
                  {albumMenuOpen && matchingAlbums.length > 1 && (
                    <div className="absolute bottom-full right-0 mb-1 w-48 rounded-lg bg-zinc-950 border border-zinc-700 shadow-2xl py-1 z-50">
                      {matchingAlbums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => {
                            setAlbumMenuOpen(false);
                            onOpenInAlbum(alb, item);
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800 hover:text-white truncate cursor-pointer"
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
                onClick={() => onOpenInfo(item, thumbUrl)}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer"
                title="Open Advanced Info Panel"
              >
                <Info className="w-3 h-3 text-cyan-400" />
                <span>Info</span>
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
