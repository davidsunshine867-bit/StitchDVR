import { eventWindow, useSurfaceWindow } from "../multiscreen/surfaceContext";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckSquare, Search, Square, X } from "lucide-react";
import { safeLocalStorage } from "../utils";

export interface FilterSelectionItem {
  id: string;
  label: string;
  subLabel?: string;
  countText?: string;
  countTone?: "emerald" | "cyan" | "zinc" | "amber";
  progressPct?: number;
  progressTone?: "emerald" | "cyan" | "amber";
}

interface FilterSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  storageKey: string;
  items: FilterSelectionItem[];
  /** null means ALL items are selected. */
  selectedIds: Set<string> | null;
  onChangeSelected: (next: Set<string> | null) => void;
  accent?: "emerald" | "sky";
  searchPlaceholder?: string;
  emptyText?: string;
}

interface ModalSize {
  width: number;
  height: number;
}

function loadModalSize(storageKey: string, win: Window): ModalSize {
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ModalSize>;
      if (typeof p.width === "number" && typeof p.height === "number") {
        return {
          width: Math.max(340, Math.min(win.innerWidth - 32, p.width)),
          height: Math.max(340, Math.min(win.innerHeight - 48, p.height)),
        };
      }
    }
  } catch {
    // ignore
  }
  return {
    width: Math.min(540, Math.max(380, Math.round(win.innerWidth * 0.44))),
    height: Math.min(620, Math.max(420, Math.round(win.innerHeight * 0.7))),
  };
}

export const FilterSelectionModal: React.FC<FilterSelectionModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  storageKey,
  items,
  selectedIds,
  onChangeSelected,
  accent = "emerald",
  searchPlaceholder = "Search...",
  emptyText = "No matching items.",
}) => {
  const surfaceWin = useSurfaceWindow();
  const [size, setSize] = useState<ModalSize>(() => loadModalSize(storageKey, surfaceWin));
  const [query, setQuery] = useState("");
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    initW: number;
    initH: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSize(loadModalSize(storageKey, surfaceWin));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose, storageKey]);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(storageKey, JSON.stringify(size));
    } catch {
      // ignore
    }
  }, [size, storageKey]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        (it.subLabel || "").toLowerCase().includes(q),
    );
  }, [items, query]);

  const isItemChecked = useCallback(
    (id: string) => selectedIds === null || selectedIds.has(id),
    [selectedIds],
  );

  const toggleOne = useCallback(
    (id: string) => {
      if (selectedIds === null) {
        const next = new Set(items.map((it) => it.id));
        next.delete(id);
        onChangeSelected(next);
      } else {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        onChangeSelected(next.size === items.length ? null : next);
      }
    },
    [items, onChangeSelected, selectedIds],
  );

  const applyCheckedToGroup = useCallback(
    (groupIds: Iterable<string>, checkOn: boolean) => {
      const next =
        selectedIds === null ? new Set(items.map((it) => it.id)) : new Set(selectedIds);
      for (const id of groupIds) {
        if (checkOn) next.add(id);
        else next.delete(id);
      }
      onChangeSelected(next.size === items.length ? null : next);
    },
    [items, onChangeSelected, selectedIds],
  );

  // Drag-box (marquee) multi-select inside list container
  const updateMarqueeSelection = useCallback(
    (clientX: number, clientY: number) => {
      const container = listRef.current;
      const start = marqueeStartRef.current;
      if (!container || !start) return;
      const cRect = container.getBoundingClientRect();
      const curX = clientX - cRect.left + container.scrollLeft;
      const curY = clientY - cRect.top + container.scrollTop;
      const box = {
        x1: Math.min(start.x, curX),
        y1: Math.min(start.y, curY),
        x2: Math.max(start.x, curX),
        y2: Math.max(start.y, curY),
      };
      setMarquee(box);

      const hits = new Set<string>();
      rowRefs.current.forEach((el, id) => {
        const r = el.getBoundingClientRect();
        const rx1 = r.left - cRect.left + container.scrollLeft;
        const ry1 = r.top - cRect.top + container.scrollTop;
        const rx2 = rx1 + r.width;
        const ry2 = ry1 + r.height;
        const overlaps = !(rx2 < box.x1 || rx1 > box.x2 || ry2 < box.y1 || ry1 > box.y2);
        if (overlaps) hits.add(id);
      });
      setHighlightedIds(hits);
    },
    [],
  );

  const handleListPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      // Only start marquee when dragging on background or holding primary drag over rows
      const target = e.target as HTMLElement;
      if (target.closest("input[type='checkbox']") || target.closest("button")) return;
      const container = listRef.current;
      if (!container) return;
      const cRect = container.getBoundingClientRect();
      const startX = e.clientX - cRect.left + container.scrollLeft;
      const startY = e.clientY - cRect.top + container.scrollTop;
      marqueeStartRef.current = { x: startX, y: startY };
      let startedDrag = false;

      const onMove = (ev: PointerEvent) => {
        if (!marqueeStartRef.current) return;
        const curX = ev.clientX - cRect.left + container.scrollLeft;
        const curY = ev.clientY - cRect.top + container.scrollTop;
        if (!startedDrag && Math.hypot(curX - startX, curY - startY) < 6) return;
        startedDrag = true;
        updateMarqueeSelection(ev.clientX, ev.clientY);
      };
      const onUp = () => {
        marqueeStartRef.current = null;
        setMarquee(null);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [updateMarqueeSelection],
  );

  const handleStartResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      resizeRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        initW: size.width,
        initH: size.height,
      };
      const onMove = (ev: PointerEvent) => {
        const st = resizeRef.current;
        if (!st) return;
        setSize({
          width: Math.max(
            340,
            Math.min(eventWindow(ev).innerWidth - 32, st.initW + (ev.clientX - st.startX)),
          ),
          height: Math.max(
            340,
            Math.min(eventWindow(ev).innerHeight - 48, st.initH + (ev.clientY - st.startY)),
          ),
        });
      };
      const onUp = () => {
        resizeRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [size.height, size.width],
  );

  if (!isOpen) return null;

  const checkedCount =
    selectedIds === null
      ? items.length
      : items.filter((it) => selectedIds.has(it.id)).length;
  const accentBtn =
    accent === "sky"
      ? "text-sky-400 hover:text-sky-300"
      : "text-emerald-400 hover:text-emerald-300";
  const accentBox =
    accent === "sky"
      ? "bg-sky-500/18 border-sky-400/75"
      : "bg-emerald-500/18 border-emerald-400/75";
  const accentCheck = accent === "sky" ? "accent-sky-500" : "accent-emerald-500";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative flex flex-col bg-zinc-950 border border-zinc-700/90 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden"
        style={{ width: size.width, height: size.height }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">{title}</h3>
            <p className="text-[11px] text-zinc-400 truncate">
              {subtitle ||
                `${checkedCount.toLocaleString()} of ${items.length.toLocaleString()} selected · Drag a box across rows to multi-select`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Bulk Actions */}
        <div className="p-3 border-b border-zinc-800/90 space-y-2 shrink-0 bg-zinc-950">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/70"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  query.trim()
                    ? applyCheckedToGroup(
                        filteredItems.map((it) => it.id),
                        true,
                      )
                    : onChangeSelected(null)
                }
                className={`${accentBtn} font-medium cursor-pointer`}
              >
                {query.trim() ? `Check Visible (${filteredItems.length})` : "Select All"}
              </button>
              <button
                type="button"
                onClick={() =>
                  query.trim()
                    ? applyCheckedToGroup(
                        filteredItems.map((it) => it.id),
                        false,
                      )
                    : onChangeSelected(new Set())
                }
                className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                {query.trim() ? "Uncheck Visible" : "Clear All"}
              </button>
            </div>

            {highlightedIds.size > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-mono text-sky-300">
                  {highlightedIds.size} highlighted:
                </span>
                <button
                  type="button"
                  onClick={() => applyCheckedToGroup(highlightedIds, true)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-500/50 text-emerald-200 text-[10.5px] font-semibold cursor-pointer"
                >
                  <CheckSquare className="w-3 h-3" />
                  <span>Check ON</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyCheckedToGroup(highlightedIds, false)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-200 text-[10.5px] font-semibold cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  <span>Check OFF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHighlightedIds(new Set())}
                  className="p-0.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  title="Clear selection box highlight"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Selectable List with Drag-Box Marquee */}
        <div
          ref={listRef}
          onPointerDown={handleListPointerDown}
          className="relative flex-1 overflow-y-auto p-2 space-y-1 select-none"
        >
          {marquee && (
            <div
              className={`absolute pointer-events-none z-20 border rounded-sm ${accentBox}`}
              style={{
                left: marquee.x1,
                top: marquee.y1,
                width: Math.max(1, marquee.x2 - marquee.x1),
                height: Math.max(1, marquee.y2 - marquee.y1),
              }}
            />
          )}

          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">{emptyText}</div>
          ) : (
            filteredItems.map((it) => {
              const checked = isItemChecked(it.id);
              const isHighlighted = highlightedIds.has(it.id);
              const countCls =
                it.countTone === "emerald"
                  ? "text-emerald-400"
                  : it.countTone === "cyan"
                    ? "text-cyan-300"
                    : it.countTone === "amber"
                      ? "text-amber-300"
                      : "text-zinc-400";
              const barCls =
                it.progressTone === "emerald"
                  ? "bg-emerald-500"
                  : it.progressTone === "cyan"
                    ? "bg-cyan-400"
                    : "bg-amber-500/80";

              return (
                <div
                  key={it.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(it.id, el);
                    else rowRefs.current.delete(it.id);
                  }}
                  onClick={() => toggleOne(it.id)}
                  className={`px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                    isHighlighted
                      ? "bg-sky-950/55 border-sky-400/70"
                      : checked
                        ? "bg-zinc-900/80 border-zinc-800 hover:bg-zinc-900"
                        : "bg-zinc-950 border-zinc-900 hover:bg-zinc-900/60 opacity-70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(it.id)}
                        onClick={(e) => e.stopPropagation()}
                        className={`rounded border-zinc-600 bg-zinc-900 cursor-pointer shrink-0 ${accentCheck}`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs text-zinc-100 truncate font-medium">
                          {it.label}
                        </div>
                        {it.subLabel && (
                          <div className="text-[10px] text-zinc-500 truncate">
                            {it.subLabel}
                          </div>
                        )}
                      </div>
                    </div>
                    {it.countText && (
                      <span
                        className={`text-[10.5px] font-mono tabular-nums shrink-0 ${countCls}`}
                      >
                        {it.countText}
                      </span>
                    )}
                  </div>
                  {typeof it.progressPct === "number" && (
                    <div className="mt-1 h-1 w-full bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${barCls}`}
                        style={{ width: `${Math.max(0, Math.min(100, it.progressPct))}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-zinc-800 bg-zinc-900/80 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[10.5px] font-mono text-zinc-400">
            Drag to box-select · Click row to toggle
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>

        {/* Bottom-right resize grip */}
        <div
          onPointerDown={handleStartResize}
          className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-zinc-500 hover:text-zinc-200"
          title="Drag to resize window"
        >
          <div className="w-2.5 h-2.5 border-r-2 border-b-2 border-current rounded-br-sm" />
        </div>
      </div>
    </div>
  );
};

export default FilterSelectionModal;
