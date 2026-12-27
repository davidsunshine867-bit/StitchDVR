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

const MAX_FANOUT_CARDS = 28;

function sampleGroupItems(items: FanoutMediaItem[], maxCount: number): FanoutMediaItem[] {
  if (items.length <= maxCount) return items;
  const out: FanoutMediaItem[] = [];
  const stride = (items.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    out.push(items[Math.min(items.length - 1, Math.round(i * stride))]);
  }
  return out;
}

function layoutFanoutCards(
  originX: number,
  originY: number,
  width: number,
  height: number,
  items: FanoutMediaItem[],
): PositionedFanoutCard[] {
  const count = items.length;
  if (count === 0 || width < 180 || height < 140) return [];

  const cardW = count > 18 ? 92 : count > 10 ? 104 : 116;
  const cardH = Math.round(cardW * 0.62);
  const padX = cardW / 2 + 16;
  const padTop = cardH / 2 + 54;
  const padBot = cardH / 2 + 24;

  const usableW = Math.max(120, width - padX * 2);
  const usableH = Math.max(100, height - padTop - padBot);

  // Build candidate slots on 2–3 elliptical rings spanning the full map viewport
  // centered smoothly on the map while curving gracefully away from the origin thumbnail.
  const cx = width * 0.5;
  const cy = padTop + usableH * 0.5;
  const rxOuter = usableW * 0.48;
  const ryOuter = usableH * 0.47;

  const candidates: Array<{ x: number; y: number; distOrigin: number }> = [];
  const rings =
    count <= 8
      ? [{ rx: rxOuter * 0.62, ry: ryOuter * 0.62, n: count }]
      : count <= 16
        ? [
            { rx: rxOuter * 0.5, ry: ryOuter * 0.48, n: Math.ceil(count * 0.4) },
            { rx: rxOuter * 0.96, ry: ryOuter * 0.95, n: Math.ceil(count * 0.72) },
          ]
        : [
            { rx: rxOuter * 0.4, ry: ryOuter * 0.39, n: 8 },
            { rx: rxOuter * 0.71, ry: ryOuter * 0.7, n: 14 },
            { rx: rxOuter * 1.0, ry: ryOuter * 0.98, n: 20 },
          ];

  rings.forEach((ring, ringIdx) => {
    const angleOffset = (ringIdx * Math.PI) / ring.n + 0.22;
    for (let i = 0; i < ring.n; i++) {
      const a = angleOffset + (i / ring.n) * Math.PI * 2;
      const x = Math.max(padX, Math.min(width - padX, cx + Math.cos(a) * ring.rx));
      const y = Math.max(padTop, Math.min(height - padBot, cy + Math.sin(a) * ring.ry));
      const dO = Math.hypot(x - originX, y - originY);
      // Avoid overlapping the origin thumbnail itself
      if (dO < cardW * 1.05) continue;
      candidates.push({ x, y, distOrigin: dO });
    }
  });

  // Greedy non-overlapping selection keeping cards spread harmoniously
  const minDx = cardW + 10;
  const minDy = cardH + 10;
  const placed: Array<{ x: number; y: number }> = [];

  for (const c of candidates) {
    if (placed.length >= count) break;
    const collides = placed.some(
      (p) => Math.abs(p.x - c.x) < minDx && Math.abs(p.y - c.y) < minDy,
    );
    if (!collides) placed.push({ x: c.x, y: c.y });
  }

  // Fallback fill if viewport is small — pick furthest remaining candidates
  if (placed.length < count) {
    const rem = candidates
      .filter((c) => !placed.some((p) => p.x === c.x && p.y === c.y))
      .sort((a, b) => b.distOrigin - a.distOrigin);
    for (const c of rem) {
      if (placed.length >= count) break;
      const tooClose = placed.some(
        (p) => Math.abs(p.x - c.x) < cardW * 0.78 && Math.abs(p.y - c.y) < cardH * 0.78,
      );
      if (!tooClose) placed.push({ x: c.x, y: c.y });
    }
  }

  return placed.slice(0, count).map((pos, idx) => {
    const dx = pos.x - originX;
    const dy = pos.y - originY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    // Gentle perpendicular bow so lines feel elegant & organic instead of rigid spokes
    const curveSign = idx % 2 === 0 ? 1 : -1;
    const bow = Math.min(44, dist * 0.14) * curveSign;
    const nx = -dy / dist;
    const ny = dx / dist;
    const ctrlX = (originX + pos.x) * 0.5 + nx * bow;
    const ctrlY = (originY + pos.y) * 0.5 + ny * bow;
    return {
      item: items[idx],
      x: pos.x,
      y: pos.y,
      w: cardW,
      h: cardH,
      ctrlX,
      ctrlY,
      delayMs: Math.min(340, idx * 14),
    };
  });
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
        <ImageIcon className="w-4 h-4 text-emerald-400/70" />
      ) : (
        <Film className="w-4 h-4 text-sky-400/70" />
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

  const cards = useMemo(() => {
    if (!fanout) return [];
    const sampled = sampleGroupItems(fanout.items, MAX_FANOUT_CARDS);
    return layoutFanoutCards(
      fanout.originX,
      fanout.originY,
      fanout.width,
      fanout.height,
      sampled,
    );
  }, [fanout]);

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

  const accentStroke = fanout.hasReal ? "16, 185, 129" : "245, 158, 11";
  const accentHex = fanout.hasReal ? "#34d399" : "#fbbf24";

  return (
    <div className="absolute inset-0 z-[18] pointer-events-none overflow-hidden">
      {/* Subtle dark veil so fanned-out photos & connector lines pop elegantly */}
      <div className="absolute inset-0 bg-black/28 pointer-events-none transition-opacity duration-200" />

      {/* Elegant curved SVG connector lines linking each thumbnail to its source group */}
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
          const d = `M ${fanout.originX.toFixed(1)} ${fanout.originY.toFixed(1)} Q ${c.ctrlX.toFixed(1)} ${c.ctrlY.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
          return (
            <g key={c.item.video.id + "_" + idx}>
              <path
                d={d}
                fill="none"
                stroke={`rgba(${rgb}, ${isHot ? 0.55 : isDim ? 0.08 : 0.22})`}
                strokeWidth={isHot ? 5 : 2.5}
                strokeLinecap="round"
                style={{ transition: "stroke-opacity 180ms ease, stroke-width 180ms ease" }}
              />
              <path
                d={d}
                fill="none"
                stroke={`rgba(${rgb}, ${isHot ? 0.95 : isDim ? 0.18 : 0.58})`}
                strokeWidth={isHot ? 1.8 : 1.05}
                strokeDasharray={isHot ? undefined : "4 4"}
                strokeLinecap="round"
                filter={isHot ? "url(#fanout-line-glow)" : undefined}
                style={{ transition: "stroke-opacity 180ms ease" }}
              />
              <circle
                cx={c.x}
                cy={c.y}
                r={isHot ? 4 : 2.5}
                fill={c.item.isCalculated ? "#fbbf24" : "#34d399"}
                opacity={isDim ? 0.25 : 0.9}
              />
            </g>
          );
        })}

        {/* Source group anchor halo */}
        <circle
          cx={fanout.originX}
          cy={fanout.originY}
          r={16}
          fill={`rgba(${accentStroke}, 0.14)`}
          stroke={`rgba(${accentStroke}, 0.72)`}
          strokeWidth={1.5}
        />
        <circle cx={fanout.originX} cy={fanout.originY} r={5} fill={accentHex} />
      </svg>

      {/* Top-center discrete status bar to dismiss manually */}
      <div
        className="absolute top-3 left-1/2 -translate-x-1/2 pointer-events-auto z-30 flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-950/90 border border-zinc-700/80 shadow-xl backdrop-blur-md text-[11px] text-zinc-200"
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
        <span className="text-[10px] text-zinc-500 hidden sm:inline">
          · Move map or zoom out to clear
        </span>
        <button
          type="button"
          onClick={onDismiss}
          className="ml-0.5 p-0.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
          title="Clear fanned-out thumbnails (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Interactive fanned-out thumbnail cards */}
      {cards.map((c, idx) => {
        const isHot = hoveredIdx === idx || activeIdx === idx;
        const borderClass = isHot
          ? c.item.isCalculated
            ? "border-amber-300 ring-2 ring-amber-400/60"
            : "border-emerald-300 ring-2 ring-emerald-400/60"
          : c.item.isCalculated
            ? "border-amber-500/75 hover:border-amber-300"
            : "border-emerald-500/75 hover:border-emerald-300";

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
            className={`absolute pointer-events-auto rounded-lg overflow-hidden border bg-zinc-950 shadow-[0_10px_28px_rgba(0,0,0,0.72)] cursor-pointer transition-transform duration-150 group ${borderClass}`}
            style={{
              left: c.x - c.w / 2,
              top: c.y - c.h / 2,
              width: c.w,
              height: c.h,
              transform: isHot ? "scale(1.1)" : "scale(1)",
              zIndex: isHot ? 26 : 20,
              animationDelay: `${c.delayMs}ms`,
            }}
            title={`${c.item.video.name}${c.item.timestampMs > 0 ? " · " + new Date(c.item.timestampMs).toLocaleDateString() : ""}`}
          >
            <FanoutCardThumb item={c.item} />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-1.5 py-0.5 flex items-center justify-between gap-1 text-[8.5px] font-mono text-zinc-100">
              <span className="truncate">
                {c.item.timestampMs > 0
                  ? new Date(c.item.timestampMs).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "2-digit",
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
        const cardW = 312;
        const left = Math.max(12, Math.min(fanout.width - cardW - 12, focusedCard.x - cardW / 2));
        const showAbove = focusedCard.y > fanout.height * 0.54;
        const top = showAbove
          ? Math.max(54, focusedCard.y - focusedCard.h / 2 - 12)
          : Math.min(fanout.height - 230, focusedCard.y + focusedCard.h / 2 + 12);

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
              className="relative h-28 w-full rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 cursor-pointer group/fp"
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
