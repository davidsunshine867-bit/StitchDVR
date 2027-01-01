import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Info,
  Maximize2,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  applyMediaCorsForUrl,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
} from "../utils";
import { usePlayerAudioSync } from "../utils/playerAudioSync";
import {
  MAP_CYCLE_STYLE_META,
  useMapCycleThumbnailsSettings,
} from "./mapCycleThumbnailsSettings";
import {
  getCachedHighResMapPreview,
  getCachedMapThumbUrl,
  requestHighResMapPreview,
  requestMapThumbUrl,
} from "./mapThumbnailHelper";
import type { FanoutMediaItem } from "./MapGroupFanoutOverlay";
import type {
  OfflineMapPinCluster,
  VisibleMapThumbEntry,
  VisibleMapThumbSnapshot,
} from "./OfflineVectorMapCanvas";

interface CycledCardSlot {
  slotId: string;
  clusterKey: string;
  x: number;
  y: number;
  thumbW: number;
  thumbH: number;
  groupLabel: string;
  totalInCluster: number;
  members: OfflineMapPinCluster[];
  item: FanoutMediaItem;
  burstItems: FanoutMediaItem[];
  enteredAt: number;
}

interface MapCycleThumbnailsOverlayProps {
  visibleThumbsGetterRef: React.MutableRefObject<
    (() => VisibleMapThumbSnapshot | null) | null
  >;
  buildItemsForMembers: (members: OfflineMapPinCluster[]) => FanoutMediaItem[];
  onPlayItem: (item: FanoutMediaItem, groupItems: FanoutMediaItem[], title: string) => void;
  onItemContextMenu?: (e: React.MouseEvent, item: FanoutMediaItem) => void;
  onExpandGroup: (entry: {
    clusterKey: string;
    groupLabel: string;
    x: number;
    y: number;
    thumbW: number;
    thumbH: number;
    members: OfflineMapPinCluster[];
    items: FanoutMediaItem[];
  }) => void;
  onOpenInfo?: (item: FanoutMediaItem, thumbUrl: string | null) => void;
  onOpenSettings: () => void;
  onStop: () => void;
}

function formatShortDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function clampCardPos(
  cx: number,
  cy: number,
  thumbH: number,
  cardW: number,
  cardH: number,
  viewW: number,
  viewH: number,
  offsetBiasX = 0,
): { left: number; top: number; placement: "above" | "below" } {
  const pad = 12;
  const gap = Math.max(14, thumbH * 0.55 + 10);
  const aboveTop = cy - gap - cardH;
  const belowTop = cy + gap;
  const placement: "above" | "below" = aboveTop >= pad ? "above" : "below";
  let top = placement === "above" ? aboveTop : belowTop;
  top = Math.max(pad, Math.min(Math.max(pad, viewH - cardH - 68), top));
  let left = cx - cardW * 0.5 + offsetBiasX;
  left = Math.max(pad, Math.min(Math.max(pad, viewW - cardW - pad), left));
  return { left, top, placement };
}

function makeCurvedArcPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lift = 0.24,
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5 - Math.min(140, Math.max(24, dist * lift));
  return `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
}

function pickNextEntryIndex(
  entries: VisibleMapThumbEntry[],
  currentIdx: number,
  prevCoords: { x: number; y: number } | null,
  visitedKeys: Set<string>,
  order: "shuffle" | "chronological" | "nearest" | "videos_first" | "photos_first",
  buildItems: (m: OfflineMapPinCluster[]) => FanoutMediaItem[],
): number {
  if (entries.length === 0) return 0;
  if (entries.length === 1) return 0;

  let candidates = entries.map((entry, idx) => ({ entry, idx }));
  const unvisited = candidates.filter((c) => !visitedKeys.has(c.entry.key));
  if (unvisited.length > 0) {
    candidates = unvisited;
  } else {
    visitedKeys.clear();
    candidates = candidates.filter((c) => c.idx !== currentIdx);
    if (candidates.length === 0) return 0;
  }

  if (order === "nearest" && prevCoords) {
    let best = candidates[0].idx;
    let bestDist = Infinity;
    for (const c of candidates) {
      const d = Math.hypot(c.entry.x - prevCoords.x, c.entry.y - prevCoords.y);
      if (d < bestDist) {
        bestDist = d;
        best = c.idx;
      }
    }
    return best;
  }

  if (order === "shuffle") {
    return candidates[Math.floor(Math.random() * candidates.length)].idx;
  }

  if (order === "chronological") {
    let best = candidates[0].idx;
    let bestTs = Infinity;
    for (const c of candidates) {
      const items = buildItems(c.entry.members);
      const ts = items[0]?.timestampMs || Number.MAX_SAFE_INTEGER;
      if (ts < bestTs) {
        bestTs = ts;
        best = c.idx;
      }
    }
    return best;
  }

  const preferVideo = order === "videos_first";
  const matched = candidates.filter((c) => {
    const items = buildItems(c.entry.members);
    return items.some((it) => (preferVideo ? !it.isPhotoItem : it.isPhotoItem));
  });
  if (matched.length > 0) {
    return matched[Math.floor(Math.random() * matched.length)].idx;
  }
  return candidates[Math.floor(Math.random() * candidates.length)].idx;
}

function pickItemFromGroup(
  items: FanoutMediaItem[],
  order: "shuffle" | "chronological" | "nearest" | "videos_first" | "photos_first",
  cursorRef: React.MutableRefObject<Map<string, number>>,
  clusterKey: string,
): FanoutMediaItem {
  const pool =
    order === "videos_first"
      ? items.filter((i) => !i.isPhotoItem)
      : order === "photos_first"
        ? items.filter((i) => i.isPhotoItem)
        : items;
  const activePool = pool.length > 0 ? pool : items;
  if (order === "shuffle" || order === "nearest") {
    return activePool[Math.floor(Math.random() * activePool.length)];
  }
  const idx = (cursorRef.current.get(clusterKey) ?? 0) % activePool.length;
  cursorRef.current.set(clusterKey, idx + 1);
  return activePool[idx];
}

const CycleMemoryCard: React.FC<{
  slot: CycledCardSlot;
  widthPx: number;
  isActive: boolean;
  showCaption: boolean;
  playVideoSnippets: boolean;
  videoSnippetSec: number;
  styleMode: "spotlight" | "pulse_tour" | "duo_showcase" | "memory_burst" | "ambient_ripple";
  accentHex: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onPlay: () => void;
  onExpand: () => void;
  onInfo?: (thumbUrl: string | null) => void;
}> = ({
  slot,
  widthPx,
  isActive,
  showCaption,
  playVideoSnippets,
  styleMode,
  accentHex,
  onMouseEnter,
  onMouseLeave,
  onPlay,
  onExpand,
  onInfo,
}) => {
  const playerAudio = usePlayerAudioSync();
  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    getCachedMapThumbUrl(slot.item.video),
  );
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [autoMuteFallback, setAutoMuteFallback] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const shouldPlayVideo =
    isActive && playVideoSnippets && !slot.item.isPhotoItem && Boolean(slot.item.video.file);

  useEffect(() => {
    let alive = true;
    const vid = slot.item.video;
    const cachedHi = getCachedHighResMapPreview(vid);
    if (cachedHi?.url) {
      setThumbUrl(cachedHi.url);
    } else {
      const cached = getCachedMapThumbUrl(vid);
      setThumbUrl(cached);
      if (vid.file) {
        void requestMapThumbUrl(vid, { priority: "high", batchTag: "cycle-thumbs" }).then(
          (url) => {
            if (alive && url) setThumbUrl(url);
          },
        );
        void requestHighResMapPreview(vid).then((hi) => {
          if (alive && hi?.url) setThumbUrl(hi.url);
        });
      }
    }

    let createdUrl: string | null = null;
    setAutoMuteFallback(false);
    if (shouldPlayVideo && vid.file) {
      createdUrl = createPlayableMediaUrl(vid.file) || null;
      setVideoUrl(createdUrl);
    } else {
      setVideoUrl(null);
    }

    return () => {
      alive = false;
      if (createdUrl && createdUrl.startsWith("blob:")) {
        revokePlayableMediaUrl(createdUrl);
      }
    };
  }, [slot.item.video.id, shouldPlayVideo]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoUrl) return;
    applyMediaCorsForUrl(el, videoUrl);
    el.volume = Math.max(0, Math.min(1, playerAudio.volume));
    el.muted = Boolean(playerAudio.muted || autoMuteFallback);
    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        if (!el.muted) {
          setAutoMuteFallback(true);
          el.muted = true;
          void el.play().catch(() => undefined);
        }
      });
    }
  }, [videoUrl, playerAudio.volume, playerAudio.muted, autoMuteFallback]);

  const cardH = Math.round(widthPx * 0.62);
  const dateText = formatShortDate(slot.item.timestampMs);

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`group pointer-events-auto rounded-xl overflow-hidden bg-zinc-950/95 shadow-[0_14px_38px_rgba(0,0,0,0.72)] transition-all duration-500 ${
        styleMode === "ambient_ripple" ? "backdrop-blur-md" : ""
      }`}
      style={{
        width: `${widthPx}px`,
        border: `1.5px solid ${accentHex}${isActive ? "cc" : "66"}`,
        boxShadow: isActive
          ? `0 0 24px ${accentHex}44, 0 14px 38px rgba(0,0,0,0.8)`
          : "0 10px 28px rgba(0,0,0,0.65)",
      }}
    >
      <div
        className="relative w-full overflow-hidden bg-zinc-900 cursor-pointer"
        style={{ height: `${cardH}px` }}
        onClick={onPlay}
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={slot.item.video.name}
            className={`w-full h-full object-cover transition-transform duration-700 ${
              videoUrl ? "opacity-0" : "opacity-100 group-hover:scale-105"
            }`}
            draggable={false}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-zinc-600 text-[10px] font-mono">
            Loading…
          </div>
        )}

        {videoUrl && (
          <video
            ref={videoRef}
            src={videoUrl}
            playsInline
            loop
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Top Badges */}
        <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
          <div className="flex items-center gap-1">
            {!slot.item.isPhotoItem && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/70 border border-white/15 text-[9px] font-mono text-sky-200">
                <Film className="w-2.5 h-2.5" />
                {videoUrl ? "CLIP" : "VID"}
              </span>
            )}
            {slot.totalInCluster > 1 && (
              <span className="px-1.5 py-0.5 rounded bg-black/70 border border-white/15 text-[9px] font-mono text-zinc-200 tabular-nums">
                {slot.totalInCluster}
              </span>
            )}
          </div>
          {videoUrl && (
            <span className="p-0.5 rounded bg-black/65 text-zinc-200">
              {playerAudio.muted || autoMuteFallback ? (
                <VolumeX className="w-2.5 h-2.5 text-zinc-400" />
              ) : (
                <Volume2 className="w-2.5 h-2.5 text-emerald-300" />
              )}
            </span>
          )}
        </div>

        {/* Hover Quick Actions */}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold inline-flex items-center gap-1 shadow cursor-pointer"
            title="Play this memory group in Map Player"
          >
            <Play className="w-3 h-3 fill-current" />
            Play
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExpand();
            }}
            className="p-1 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-600 text-zinc-100 cursor-pointer"
            title="Expand full thumbnail group"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          {onInfo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInfo(thumbUrl);
              }}
              className="p-1 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-600 text-zinc-100 cursor-pointer"
              title="Advanced media info"
            >
              <Info className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {showCaption && (
        <div className="px-2 py-1.5 bg-zinc-950/95 border-t border-zinc-800/80 flex items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-medium text-zinc-100 truncate">
            {slot.item.locationLabel || slot.groupLabel || slot.item.video.name}
          </span>
          {dateText && (
            <span className="text-[9.5px] font-mono text-zinc-400 shrink-0">
              {dateText}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

const MiniBurstThumb: React.FC<{
  item: FanoutMediaItem;
  isHero: boolean;
  sizePx: number;
  accentHex: string;
  onClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}> = ({ item, isHero, sizePx, accentHex, onClick, onContextMenu }) => {
  const [url, setUrl] = useState<string | null>(() => getCachedMapThumbUrl(item.video));

  useEffect(() => {
    let alive = true;
    const cached = getCachedMapThumbUrl(item.video);
    if (cached) {
      setUrl(cached);
      return;
    }
    if (item.video.file) {
      void requestMapThumbUrl(item.video, { priority: "high", batchTag: "cycle-burst" }).then(
        (res) => {
          if (alive && res) setUrl(res);
        },
      );
    }
    return () => {
      alive = false;
    };
  }, [item.video.id]);

  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      className="pointer-events-auto relative rounded-lg overflow-hidden bg-zinc-900 cursor-pointer transition-all duration-300 shrink-0 hover:scale-105"
      style={{
        width: `${sizePx}px`,
        height: `${Math.round(sizePx * 0.68)}px`,
        border: isHero ? `1.5px solid ${accentHex}` : "1px solid rgba(255,255,255,0.18)",
        boxShadow: isHero ? `0 0 12px ${accentHex}55` : "0 6px 18px rgba(0,0,0,0.6)",
      }}
      title={item.video.name}
    >
      {url ? (
        <img src={url} alt={item.video.name} className="w-full h-full object-cover" draggable={false} />
      ) : (
        <div className="w-full h-full bg-zinc-800/80" />
      )}
      {!item.isPhotoItem && (
        <span className="absolute bottom-0.5 right-0.5 p-0.5 rounded bg-black/70 text-sky-200">
          <Film className="w-2.5 h-2.5" />
        </span>
      )}
    </button>
  );
};

export const MapCycleThumbnailsOverlay: React.FC<MapCycleThumbnailsOverlayProps> = ({
  visibleThumbsGetterRef,
  buildItemsForMembers,
  onPlayItem,
  onItemContextMenu,
  onExpandGroup,
  onOpenInfo,
  onOpenSettings,
  onStop,
}) => {
  const settings = useMapCycleThumbnailsSettings();
  const [viewport, setViewport] = useState({ width: 1200, height: 700 });
  const [activeSlots, setActiveSlots] = useState<CycledCardSlot[]>([]);
  const [prevAnchor, setPrevAnchor] = useState<{ x: number; y: number } | null>(null);
  const [manualPaused, setManualPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [stepCount, setStepCount] = useState(0);
  const [availableCount, setAvailableCount] = useState(0);

  const visitedKeysRef = useRef<Set<string>>(new Set());
  const historyRef = useRef<CycledCardSlot[]>([]);
  const groupCursorRef = useRef<Map<string, number>>(new Map());
  const lastIdxRef = useRef<number>(-1);
  const slotCounterRef = useRef(0);

  const isPaused = manualPaused || (settings.pauseOnHover && hoverPaused);

  const accentHex = useMemo(() => {
    switch (settings.style) {
      case "pulse_tour":
        return "#38bdf8";
      case "duo_showcase":
        return "#34d399";
      case "memory_burst":
        return "#a78bfa";
      case "ambient_ripple":
        return "#22d3ee";
      default:
        return "#fbbf24";
    }
  }, [settings.style]);

  const stepToNext = useCallback(
    (direction: 1 | -1 = 1) => {
      const snap = visibleThumbsGetterRef.current?.();
      if (!snap || snap.items.length === 0) {
        setAvailableCount(0);
        setActiveSlots([]);
        return;
      }
      setViewport({ width: snap.width, height: snap.height });
      setAvailableCount(snap.items.length);

      if (direction === -1 && historyRef.current.length > 1) {
        historyRef.current.pop();
        const prev = historyRef.current[historyRef.current.length - 1];
        setActiveSlots((cur) => {
          if (settings.style === "duo_showcase") {
            return [...cur.slice(0, Math.max(0, settings.duoCount - 1)), prev];
          }
          return [prev];
        });
        setStepCount((c) => Math.max(1, c - 1));
        return;
      }

      const prevTop = historyRef.current[historyRef.current.length - 1] || null;
      const nextIdx = pickNextEntryIndex(
        snap.items,
        lastIdxRef.current,
        prevTop ? { x: prevTop.x, y: prevTop.y } : null,
        visitedKeysRef.current,
        settings.order,
        buildItemsForMembers,
      );
      const entry = snap.items[nextIdx];
      if (!entry) return;
      const items = buildItemsForMembers(entry.members);
      if (items.length === 0) return;

      lastIdxRef.current = nextIdx;
      visitedKeysRef.current.add(entry.key);

      const picked = pickItemFromGroup(
        items,
        settings.order,
        groupCursorRef,
        entry.key,
      );

      const burstItems: FanoutMediaItem[] = [picked];
      for (const candidate of items) {
        if (burstItems.length >= settings.burstCount) break;
        if (candidate.video.id !== picked.video.id) {
          burstItems.push(candidate);
        }
      }

      slotCounterRef.current += 1;
      const nextSlot: CycledCardSlot = {
        slotId: `${entry.key}-${slotCounterRef.current}`,
        clusterKey: entry.key,
        x: entry.x,
        y: entry.y,
        thumbW: entry.thumbRect.w,
        thumbH: entry.thumbRect.h,
        groupLabel: entry.primaryLabel || "Memory",
        totalInCluster: entry.itemCount || items.length,
        members: entry.members,
        item: picked,
        burstItems,
        enteredAt: Date.now(),
      };

      if (prevTop) {
        setPrevAnchor({ x: prevTop.x, y: prevTop.y });
      }
      historyRef.current = [...historyRef.current.slice(-19), nextSlot];
      setStepCount((c) => c + 1);

      setActiveSlots((cur) => {
        if (settings.style === "duo_showcase") {
          const maxKeep = settings.duoCount;
          const deduped = cur.filter((s) => s.clusterKey !== nextSlot.clusterKey);
          return [...deduped, nextSlot].slice(-maxKeep);
        }
        return [nextSlot];
      });
    },
    [
      visibleThumbsGetterRef,
      buildItemsForMembers,
      settings.order,
      settings.style,
      settings.duoCount,
      settings.burstCount,
    ],
  );

  // Kick off immediately on mount or style change
  useEffect(() => {
    const boot = window.setTimeout(() => {
      stepToNext(1);
    }, 180);
    return () => window.clearTimeout(boot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.style]);

  // Keep active card coordinates synchronized if user gently pans/zooms the map
  useEffect(() => {
    const syncTimer = window.setInterval(() => {
      const snap = visibleThumbsGetterRef.current?.();
      if (!snap) return;
      setViewport((prev) =>
        prev.width !== snap.width || prev.height !== snap.height
          ? { width: snap.width, height: snap.height }
          : prev,
      );
      setAvailableCount(snap.items.length);
      if (snap.items.length === 0) return;
      const byKey = new Map<string, VisibleMapThumbEntry>(
        snap.items.map((it) => [it.key, it]),
      );
      setActiveSlots((cur) => {
        let changed = false;
        const next = cur.map((slot) => {
          const live = byKey.get(slot.clusterKey);
          if (!live) return slot;
          if (Math.abs(live.x - slot.x) > 1.5 || Math.abs(live.y - slot.y) > 1.5) {
            changed = true;
            return {
              ...slot,
              x: live.x,
              y: live.y,
              thumbW: live.thumbRect.w,
              thumbH: live.thumbRect.h,
            };
          }
          return slot;
        });
        return changed ? next : cur;
      });
    }, 300);
    return () => window.clearInterval(syncTimer);
  }, [visibleThumbsGetterRef]);

  // Advance timer
  const currentPrimary = activeSlots[activeSlots.length - 1] ?? null;
  useEffect(() => {
    if (isPaused) return;
    const isVideo =
      Boolean(currentPrimary) &&
      !currentPrimary!.item.isPhotoItem &&
      settings.playVideoSnippets;
    const delaySec = isVideo ? settings.videoSnippetSec : settings.holdSec;
    const timer = window.setTimeout(() => {
      stepToNext(1);
    }, Math.max(1200, Math.round(delaySec * 1000)));
    return () => window.clearTimeout(timer);
  }, [
    isPaused,
    currentPrimary?.slotId,
    settings.holdSec,
    settings.videoSnippetSec,
    settings.playVideoSnippets,
    stepToNext,
  ]);

  const computeCardWidth = (slot: CycledCardSlot, isPrimary: boolean) => {
    const base = Math.max(slot.thumbW, 74) * settings.enlargeScale;
    const capped = Math.min(settings.maxCardWidthPx, Math.max(142, Math.round(base)));
    if (settings.style === "duo_showcase" && !isPrimary) {
      return Math.round(capped * 0.86);
    }
    if (settings.style === "ambient_ripple") {
      return Math.round(capped * 0.9);
    }
    return capped;
  };

  return (
    <div className="absolute inset-0 z-[17] pointer-events-none overflow-hidden">
      {/* SVG Connector Arcs / Beacons / Ripples */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox={`0 0 ${viewport.width} ${viewport.height}`}
        preserveAspectRatio="none"
      >
        {settings.showConnectorArcs &&
          settings.style === "pulse_tour" &&
          prevAnchor &&
          currentPrimary && (
            <path
              d={makeCurvedArcPath(
                prevAnchor.x,
                prevAnchor.y,
                currentPrimary.x,
                currentPrimary.y,
              )}
              fill="none"
              stroke={accentHex}
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeOpacity="0.72"
            />
          )}

        {activeSlots.map((slot, idx) => {
          const isPrimary = idx === activeSlots.length - 1;
          const cardW = computeCardWidth(slot, isPrimary);
          const cardH = Math.round(cardW * 0.62) + (settings.showCaptions ? 28 : 0);
          const pos = clampCardPos(
            slot.x,
            slot.y,
            slot.thumbH,
            cardW,
            cardH,
            viewport.width,
            viewport.height,
          );
          const cardCX = pos.left + cardW * 0.5;
          const cardEdgeY = pos.placement === "above" ? pos.top + cardH : pos.top;

          return (
            <g key={`fx-${slot.slotId}`}>
              {settings.showConnectorArcs && (
                <path
                  d={makeCurvedArcPath(slot.x, slot.y, cardCX, cardEdgeY, 0.14)}
                  fill="none"
                  stroke={accentHex}
                  strokeWidth={isPrimary ? 1.8 : 1.2}
                  strokeOpacity={isPrimary ? 0.68 : 0.4}
                />
              )}
              <circle
                cx={slot.x}
                cy={slot.y}
                r={isPrimary ? 24 : 16}
                fill="none"
                stroke={accentHex}
                strokeWidth="2"
                strokeOpacity={isPrimary ? 0.78 : 0.45}
                className="animate-ping"
                style={{ transformOrigin: `${slot.x}px ${slot.y}px`, animationDuration: settings.style === "ambient_ripple" ? "3.2s" : "2.1s" }}
              />
              {settings.style === "ambient_ripple" && isPrimary && (
                <circle
                  cx={slot.x}
                  cy={slot.y}
                  r={46}
                  fill="none"
                  stroke={accentHex}
                  strokeWidth="1.2"
                  strokeOpacity="0.32"
                  className="animate-ping"
                  style={{ transformOrigin: `${slot.x}px ${slot.y}px`, animationDuration: "4.4s" }}
                />
              )}
            </g>
          );
        })}
      </svg>

      {/* Active Cycled Cards */}
      {activeSlots.map((slot, idx) => {
        const isPrimary = idx === activeSlots.length - 1;
        const cardW = computeCardWidth(slot, isPrimary);
        const cardH = Math.round(cardW * 0.62) + (settings.showCaptions ? 28 : 0);
        const pos = clampCardPos(
          slot.x,
          slot.y,
          slot.thumbH,
          cardW,
          cardH,
          viewport.width,
          viewport.height,
        );

        const handlePlay = () => {
          const allItems = buildItemsForMembers(slot.members);
          onPlayItem(slot.item, allItems.length > 0 ? allItems : [slot.item], slot.groupLabel);
        };

        const handleExpand = () => {
          const allItems = buildItemsForMembers(slot.members);
          onExpandGroup({
            clusterKey: slot.clusterKey,
            groupLabel: slot.groupLabel,
            x: slot.x,
            y: slot.y,
            thumbW: slot.thumbW,
            thumbH: slot.thumbH,
            members: slot.members,
            items: allItems.length > 0 ? allItems : [slot.item],
          });
        };

        const burstStripItems =
          settings.style === "memory_burst" && slot.burstItems.length > 1
            ? slot.burstItems.slice(1)
            : [];
        const miniSize = Math.max(54, Math.min(76, Math.round(cardW * 0.3)));

        return (
          <div
            key={slot.slotId}
            onContextMenu={(e) => onItemContextMenu?.(e, slot.item)}
            className="absolute transition-all duration-500 ease-out"
            style={{
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              zIndex: isPrimary ? 24 : 19 + idx,
            }}
          >
            <CycleMemoryCard
              slot={slot}
              widthPx={cardW}
              isActive={isPrimary}
              showCaption={settings.showCaptions}
              playVideoSnippets={settings.playVideoSnippets}
              videoSnippetSec={settings.videoSnippetSec}
              styleMode={settings.style}
              accentHex={accentHex}
              onMouseEnter={() => setHoverPaused(true)}
              onMouseLeave={() => setHoverPaused(false)}
              onPlay={handlePlay}
              onExpand={handleExpand}
              onInfo={
                onOpenInfo ? (thumbUrl) => onOpenInfo(slot.item, thumbUrl) : undefined
              }
            />

            {/* Memory Burst Mini Strip */}
            {burstStripItems.length > 0 && isPrimary && (
              <div
                onMouseEnter={() => setHoverPaused(true)}
                onMouseLeave={() => setHoverPaused(false)}
                className="mt-1.5 flex items-center justify-center gap-1.5"
              >
                {burstStripItems.map((bi) => (
                  <MiniBurstThumb
                    key={bi.video.id}
                    item={bi}
                    isHero={false}
                    sizePx={miniSize}
                    accentHex={accentHex}
                    onContextMenu={(e) => onItemContextMenu?.(e, bi)}
                    onClick={() => {
                      const allItems = buildItemsForMembers(slot.members);
                      onPlayItem(bi, allItems.length > 0 ? allItems : slot.burstItems, slot.groupLabel);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Slim Bottom-Center Floating Control HUD */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[28] pointer-events-auto">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-950/92 border border-zinc-700/80 shadow-[0_12px_32px_rgba(0,0,0,0.85)] backdrop-blur-md text-[11px]">
          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: accentHex }} />
          <span className="font-semibold text-zinc-100 whitespace-nowrap">
            {MAP_CYCLE_STYLE_META[settings.style].shortLabel}
          </span>
          <span className="text-zinc-500">·</span>
          <span className="text-zinc-300 truncate max-w-[170px]">
            {availableCount === 0
              ? "Zoom into pins with thumbnails"
              : currentPrimary?.groupLabel || `Cycling ${availableCount} spots`}
          </span>
          {stepCount > 0 && availableCount > 0 && (
            <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
              #{stepCount}
            </span>
          )}
          {hoverPaused && settings.pauseOnHover && !manualPaused && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[9.5px] font-mono">
              PAUSED
            </span>
          )}

          <div className="flex items-center gap-0.5 pl-1 border-l border-zinc-800">
            <button
              type="button"
              onClick={() => stepToNext(-1)}
              className="p-1 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer"
              title="Previous memory"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setManualPaused((p) => !p)}
              className="p-1 rounded-full text-zinc-200 hover:text-white hover:bg-zinc-800 cursor-pointer"
              title={manualPaused ? "Resume cycling" : "Pause cycling"}
            >
              {manualPaused ? (
                <Play className="w-3.5 h-3.5 fill-current text-emerald-400" />
              ) : (
                <Pause className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => stepToNext(1)}
              className="p-1 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer"
              title="Next memory"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="p-1 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer"
              title="Cycle Thumbnails settings"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onStop}
              className="p-1 rounded-full text-zinc-400 hover:text-red-300 hover:bg-zinc-800 cursor-pointer"
              title="Stop Cycle Thumbnails"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
