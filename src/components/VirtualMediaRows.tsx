import React, { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Virtuoso, VirtuosoHandle } from "react-virtuoso";
import { VideoFile } from "../types";

export interface MediaScrollAnchor {
  id: string;
  /** How far the row's top edge sits above the top of the scroll area, in px */
  offset: number;
}

export interface VirtualMediaRowsHandle {
  scrollToItem: (index: number, align: "start" | "center", offset?: number) => void;
  /** First item currently at the top of the scroll area */
  getTopAnchor: () => MediaScrollAnchor | null;
}

interface VirtualMediaRowsProps {
  ref?: React.Ref<VirtualMediaRowsHandle>;
  items: VideoFile[];
  scrollParent: HTMLElement;
  /** When set, items are laid out as a grid with at least this column width */
  minColumnWidth?: number;
  gap: number;
  /** Changing this re-measures every row (e.g. thumbnail size) */
  layoutKey: string;
  renderItem: (item: VideoFile) => React.ReactNode;
}

/**
 * Renders only the rows near the visible area. Mounting every file at once is
 * what locked up the app on very large albums.
 */
export default function VirtualMediaRows({
  ref,
  items,
  scrollParent,
  minColumnWidth,
  gap,
  layoutKey,
  renderItem,
}: VirtualMediaRowsProps) {
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      // Width is 0 while the view is hidden; keep the last real layout
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const columns = minColumnWidth
    ? Math.max(1, Math.floor((width + gap) / (minColumnWidth + gap)))
    : 1;
  const listKey = `${layoutKey}:${columns}`;

  const topItemIndexRef = useRef(0);
  const settleRafRef = useRef(0);
  const getTopAnchor = useCallback((): MediaScrollAnchor | null => {
    const host = hostRef.current;
    if (!host || scrollParent.clientHeight === 0) return null;
    const top = scrollParent.getBoundingClientRect().top;
    for (const row of host.querySelectorAll<HTMLElement>("[data-media-row]")) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > top) {
        topItemIndexRef.current = Number(row.dataset.itemIndex) || 0;
        return { id: row.dataset.mediaRow || "", offset: Math.max(0, Math.round(top - rect.top)) };
      }
    }
    return null;
  }, [scrollParent]);

  // A layout change rebuilds the list; keep the same file at the top
  const appliedKeyRef = useRef(listKey);
  const initialIndexRef = useRef(0);
  if (appliedKeyRef.current !== listKey) {
    appliedKeyRef.current = listKey;
    initialIndexRef.current = topItemIndexRef.current;
  }

  useImperativeHandle(
    ref,
    () => ({
      scrollToItem: (index, align, offset = 0) => {
        const row = Math.floor(index / columns);
        cancelAnimationFrame(settleRafRef.current);
        // Rows are only estimated until they have been drawn, so check where the
        // row landed and correct until it sits exactly where it was asked to.
        let triesLeft = 30;
        let settledFrames = 0;
        const settle = () => {
          const el = hostRef.current?.querySelector(`[data-item-index="${row * columns}"]`);
          if (el && scrollParent.clientHeight > 0) {
            const rect = el.getBoundingClientRect();
            const view = scrollParent.getBoundingClientRect();
            const wanted =
              align === "start"
                ? view.top - offset
                : view.top + Math.max(0, (view.height - rect.height) / 2);
            const before = scrollParent.scrollTop;
            if (Math.abs(rect.top - wanted) > 1) scrollParent.scrollTop += rect.top - wanted;
            settledFrames = scrollParent.scrollTop === before ? settledFrames + 1 : 0;
          } else {
            settledFrames = 0;
            virtuosoRef.current?.scrollToIndex({ index: row, align });
          }
          if (settledFrames < 3 && --triesLeft > 0) {
            settleRafRef.current = requestAnimationFrame(settle);
          }
        };
        settle();
      },
      getTopAnchor,
    }),
    [columns, getTopAnchor, scrollParent],
  );

  // Stop correcting as soon as the user scrolls themselves
  useLayoutEffect(() => {
    const stop = () => cancelAnimationFrame(settleRafRef.current);
    scrollParent.addEventListener("wheel", stop, { passive: true });
    scrollParent.addEventListener("pointerdown", stop);
    return () => {
      stop();
      scrollParent.removeEventListener("wheel", stop);
      scrollParent.removeEventListener("pointerdown", stop);
    };
  }, [scrollParent]);

  const rowCount = Math.ceil(items.length / columns);
  const initialRow = Math.min(rowCount - 1, Math.floor(initialIndexRef.current / columns));

  return (
    <div ref={hostRef}>
      {width > 0 && (
        <Virtuoso
          key={listKey}
          ref={virtuosoRef}
          customScrollParent={scrollParent}
          totalCount={rowCount}
          initialTopMostItemIndex={initialRow > 0 ? initialRow : undefined}
          increaseViewportBy={400}
          itemContent={(rowIndex) => {
            const start = rowIndex * columns;
            const first = items[start];
            if (!first) return <div style={{ height: 1 }} />;
            if (!minColumnWidth) {
              return (
                <div data-media-row={first.id} data-item-index={start} style={{ paddingBottom: gap }}>
                  <React.Fragment key={first.id}>{renderItem(first)}</React.Fragment>
                </div>
              );
            }
            return (
              <div
                data-media-row={first.id} data-item-index={start}
                className="grid items-stretch"
                style={{
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  columnGap: gap,
                  paddingBottom: gap,
                }}
              >
                {items.slice(start, start + columns).map((item) => (
                  <React.Fragment key={item.id}>{renderItem(item)}</React.Fragment>
                ))}
              </div>
            );
          }}
        />
      )}
    </div>
  );
}
