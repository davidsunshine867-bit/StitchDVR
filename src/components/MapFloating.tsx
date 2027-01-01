import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, FolderOpen } from "lucide-react";
import type { Album } from "../types";
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";

const MARGIN = 8;

/** The full screen map if the element is in it, since nothing outside it is drawn then. */
const floatingHost = (anchor: Element, win: Window): HTMLElement =>
  anchor.closest<HTMLElement>("[data-map-fullscreen]") ?? surfacePortalTarget(win);

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

// React events travel through portals: without this a click on the card would also pan the map.
const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const KEEP_EVENTS = {
  onClick: stop,
  onDoubleClick: stop,
  onContextMenu: stop,
  onPointerDown: stop,
  onPointerMove: stop,
  onPointerUp: stop,
  onMouseDown: stop,
  onMouseMove: stop,
  onMouseUp: stop,
  onWheel: stop,
};

interface MapInfoCardProps {
  /** The pin, measured from the top left of the map drawing. */
  x: number;
  y: number;
  width: number;
  /** A picture of this size stands on the pin: the card goes next to it instead of over it. */
  beside?: { width: number; height: number } | null;
  onContextMenu?: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}

/** The card of a clicked pin: above the toolbars, and always completely inside the window. */
export const MapInfoCard: React.FC<MapInfoCardProps> = ({
  x,
  y,
  width,
  beside,
  onContextMenu = stop,
  children,
}) => {
  const win = useSurfaceWindow();
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (anchorRef.current) setHost(floatingHost(anchorRef.current, win));
  }, [win]);

  // Written straight to the element, because the pin moves on every frame of a pan.
  const placeRef = useRef(() => {});
  placeRef.current = () => {
    const map = anchorRef.current?.parentElement;
    const card = cardRef.current;
    if (!map || !card) return;
    const box = map.getBoundingClientRect();
    const height = card.offsetHeight;
    const maxLeft = win.innerWidth - card.offsetWidth - MARGIN;
    const maxTop = win.innerHeight - height - MARGIN;
    const pinX = clamp(box.left + x, box.left, box.right);
    const pinY = clamp(box.top + y, box.top, box.bottom);
    const above = pinY - 22 - height;
    const below = pinY + 22;
    let left = pinX - card.offsetWidth / 2;
    let top = above;
    if (beside) {
      const right = pinX + beside.width / 2 + 16;
      const leftSide = pinX - beside.width / 2 - 16 - card.offsetWidth;
      left = right <= maxLeft || leftSide < MARGIN ? right : leftSide;
      top = pinY - 18 - beside.height;
    } else if (above < MARGIN) {
      top = below;
      if (below > maxTop) {
        // No room above or below: beside the pin, so that it stays visible.
        const right = pinX + 48;
        left = right <= maxLeft ? right : pinX - 48 - card.offsetWidth;
        top = pinY - height / 2;
      }
    }
    card.style.left = `${Math.round(clamp(left, MARGIN, Math.max(MARGIN, maxLeft)))}px`;
    card.style.top = `${Math.round(clamp(top, MARGIN, Math.max(MARGIN, maxTop)))}px`;
    card.style.visibility = "visible";
  };
  useLayoutEffect(() => placeRef.current());

  useEffect(() => {
    const map = anchorRef.current?.parentElement;
    if (!host || !map) return;
    const place = () => placeRef.current();
    const observer = new ResizeObserver(place);
    observer.observe(map);
    if (cardRef.current) observer.observe(cardRef.current);
    win.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      win.removeEventListener("resize", place);
    };
  }, [host, win]);

  return (
    <>
      <span ref={anchorRef} className="hidden" />
      {host &&
        createPortal(
          <div
            ref={cardRef}
            data-map-info-card
            className="fixed z-[49] rounded-xl bg-zinc-950/95 border border-zinc-700 shadow-2xl p-2.5 text-zinc-100 space-y-2 backdrop-blur-md overflow-y-auto"
            style={{ width, maxHeight: `calc(100vh - ${MARGIN * 2}px)`, visibility: "hidden" }}
            {...KEEP_EVENTS}
            onContextMenu={onContextMenu}
          >
            {children}
          </div>,
          host,
        )}
    </>
  );
};

interface OpenInAlbumButtonProps {
  matchingAlbums: Album[];
  onPickAlbum: (album: Album) => void;
  compact?: boolean;
}

export const OpenInAlbumButton: React.FC<OpenInAlbumButtonProps> = ({
  matchingAlbums,
  onPickAlbum,
  compact = false,
}) => {
  const win = useSurfaceWindow();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const close = () => setHost(null);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!host || !button || !menu) return;
    const box = button.getBoundingClientRect();
    const maxLeft = win.innerWidth - menu.offsetWidth - MARGIN;
    const maxTop = win.innerHeight - menu.offsetHeight - MARGIN;
    const above = box.top - menu.offsetHeight - 4;
    menu.style.left = `${clamp(box.right - menu.offsetWidth, MARGIN, Math.max(MARGIN, maxLeft))}px`;
    menu.style.top = `${clamp(above >= MARGIN ? above : box.bottom + 4, MARGIN, Math.max(MARGIN, maxTop))}px`;
    menu.style.visibility = "visible";
  }, [host, win, matchingAlbums]);

  useEffect(() => {
    if (!host) return;
    const isInside = (e: Event) => {
      const target = e.target as Node | null;
      return Boolean(menuRef.current?.contains(target) || buttonRef.current?.contains(target));
    };
    const onOutside = (e: Event) => {
      if (!isInside(e)) close();
    };
    const openedAt = buttonRef.current?.getBoundingClientRect();
    const onScroll = (e: Event) => {
      // The menu does not move with the list, so it goes once its button has scrolled away.
      const box = buttonRef.current?.getBoundingClientRect();
      const isMoved = !box || !openedAt || Math.hypot(box.x - openedAt.x, box.y - openedAt.y) > 24;
      if (isMoved && !isInside(e)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    win.addEventListener("pointerdown", onOutside, true);
    win.addEventListener("scroll", onScroll, true);
    win.addEventListener("resize", close);
    win.addEventListener("keydown", onKey);
    return () => {
      win.removeEventListener("pointerdown", onOutside, true);
      win.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("resize", close);
      win.removeEventListener("keydown", onKey);
    };
  }, [host, win]);

  if (matchingAlbums.length === 0) return null;
  const hasChoice = matchingAlbums.length > 1;
  const iconSize = compact ? "w-2.5 h-2.5" : "w-3 h-3";

  return (
    <div onClick={stop}>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          if (!hasChoice) onPickAlbum(matchingAlbums[0]);
          else setHost(host ? null : floatingHost(e.currentTarget, win));
        }}
        className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 font-medium cursor-pointer transition-colors ${
          compact ? "px-2 py-1 text-[10px]" : "px-2.5 py-1.5 text-[11px]"
        }`}
        title={
          hasChoice
            ? `In ${matchingAlbums.length} albums, click to choose`
            : `Open in album: ${matchingAlbums[0].name}`
        }
      >
        <FolderOpen className={iconSize} />
        <span>
          {!hasChoice
            ? "Open in Album"
            : compact
              ? `Album (${matchingAlbums.length})`
              : `Open in Album (${matchingAlbums.length})`}
        </span>
        {hasChoice && <ChevronDown className={iconSize} />}
      </button>

      {host &&
        hasChoice &&
        createPortal(
          <div
            ref={menuRef}
            data-map-album-menu
            className="fixed z-[60] w-60 bg-zinc-950 border border-zinc-700 rounded-lg shadow-2xl overflow-hidden"
            style={{ visibility: "hidden" }}
            {...KEEP_EVENTS}
          >
            <div className="px-2.5 py-1 text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 border-b border-zinc-800">
              Select Album
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-zinc-800/70">
              {matchingAlbums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => {
                    close();
                    onPickAlbum(alb);
                  }}
                  title={alb.name}
                  className="w-full text-left px-2.5 py-1.5 text-[11px] text-zinc-100 hover:bg-emerald-600/20 hover:text-emerald-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="truncate">{alb.name}</span>
                </button>
              ))}
            </div>
          </div>,
          host,
        )}
    </div>
  );
};
