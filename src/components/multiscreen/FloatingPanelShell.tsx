import React, { useRef, useState } from "react";
import {
  Maximize2,
  Minimize2,
  Monitor,
  Pin,
  PinOff,
  X,
  ArrowDownLeft,
} from "lucide-react";
import { DOCKABLE_PANEL_MAP, DockablePanelId } from "../../multiscreen/multiScreenTypes";

interface FloatingPanelShellProps {
  panelId: DockablePanelId;
  initialX?: number;
  initialY?: number;
  initialWidth?: number;
  initialHeight?: number;
  zIndex: number;
  alwaysOnTop?: boolean;
  onFocus: () => void;
  onToggleAlwaysOnTop?: () => void;
  onRedock: () => void;
  onGeometryChange?: (geo: { x: number; y: number; width: number; height: number; maximized: boolean }) => void;
  children: React.ReactNode;
}

export const FloatingPanelShell: React.FC<FloatingPanelShellProps> = ({
  panelId,
  initialX = 60,
  initialY = 60,
  initialWidth = 920,
  initialHeight = 600,
  zIndex,
  alwaysOnTop = false,
  onFocus,
  onToggleAlwaysOnTop,
  onRedock,
  onGeometryChange,
  children,
}) => {
  const meta = DOCKABLE_PANEL_MAP[panelId];
  const [rect, setRect] = useState({
    x: Math.max(12, Math.min(initialX, (typeof window !== "undefined" ? window.innerWidth : 1400) - 360)),
    y: Math.max(12, Math.min(initialY, (typeof window !== "undefined" ? window.innerHeight : 900) - 240)),
    width: Math.max(380, Math.min(initialWidth, (typeof window !== "undefined" ? window.innerWidth : 1400) - 40)),
    height: Math.max(260, Math.min(initialHeight, (typeof window !== "undefined" ? window.innerHeight : 900) - 40)),
  });
  const [maximized, setMaximized] = useState(false);
  const dragRef = useRef<{ mode: "move" | "resize"; startX: number; startY: number; orig: typeof rect } | null>(null);

  const startPointer = (e: React.PointerEvent, mode: "move" | "resize") => {
    if (maximized && mode === "move") return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...rect },
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const st = dragRef.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (st.mode === "move") {
      const next = {
        ...st.orig,
        x: Math.max(0, Math.min(st.orig.x + dx, window.innerWidth - 180)),
        y: Math.max(0, Math.min(st.orig.y + dy, window.innerHeight - 60)),
      };
      setRect(next);
    } else {
      const next = {
        ...st.orig,
        width: Math.max(360, Math.min(st.orig.width + dx, window.innerWidth - st.orig.x)),
        height: Math.max(240, Math.min(st.orig.height + dy, window.innerHeight - st.orig.y)),
      };
      setRect(next);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const st = dragRef.current;
    if (!st) return;
    dragRef.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    onGeometryChange?.({ ...rect, maximized });
  };

  const toggleMax = () => {
    onFocus();
    const next = !maximized;
    setMaximized(next);
    onGeometryChange?.({ ...rect, maximized: next });
  };

  return (
    <div
      onMouseDown={onFocus}
      style={
        maximized
          ? { left: 8, top: 8, right: 8, bottom: 8, zIndex: alwaysOnTop ? zIndex + 500 : zIndex }
          : {
              left: rect.x,
              top: rect.y,
              width: rect.width,
              height: rect.height,
              zIndex: alwaysOnTop ? zIndex + 500 : zIndex,
            }
      }
      className="fixed flex flex-col rounded-xl overflow-hidden bg-zinc-950 border border-zinc-700/90 shadow-[0_24px_80px_rgba(0,0,0,0.75)] ring-1 ring-white/5"
    >
      {/* Title / Drag Bar */}
      <div
        onPointerDown={(e) => startPointer(e, "move")}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={toggleMax}
        className="h-9 shrink-0 px-2.5 flex items-center justify-between gap-2 bg-zinc-900 border-b border-zinc-800 select-none cursor-move"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: meta.accentHex }}
          />
          <Monitor className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="text-xs font-semibold text-white truncate">{meta.label}</span>
          <span className="text-[10px] font-mono text-zinc-500 uppercase hidden sm:inline">
            Floating Window
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {onToggleAlwaysOnTop && (
            <button
              type="button"
              onClick={onToggleAlwaysOnTop}
              className={`p-1 rounded transition-colors cursor-pointer ${
                alwaysOnTop
                  ? "bg-amber-500/25 text-amber-300"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800"
              }`}
              title={alwaysOnTop ? "Pinned Always on Top" : "Pin Always on Top"}
            >
              {alwaysOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onRedock}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-blue-600/80 text-zinc-200 hover:text-white text-[10.5px] font-medium transition-colors cursor-pointer"
            title={`Redock ${meta.label} into Main Window`}
          >
            <ArrowDownLeft className="w-3 h-3" />
            <span>Redock</span>
          </button>
          <button
            type="button"
            onClick={toggleMax}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            title={maximized ? "Restore Size" : "Maximize"}
          >
            {maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onRedock}
            className="p-1 rounded text-zinc-400 hover:text-red-300 hover:bg-red-950/50 cursor-pointer"
            title={`Close & Redock ${meta.label}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden bg-black flex flex-col relative">
        {children}
      </div>

      {/* Corner Resize Grip */}
      {!maximized && (
        <div
          onPointerDown={(e) => startPointer(e, "resize")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize z-30 flex items-end justify-end p-0.5"
          title="Drag to resize window"
        >
          <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-zinc-500/80 rounded-br-sm" />
        </div>
      )}
    </div>
  );
};
