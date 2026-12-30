import React from "react";

/**
 * Marks on map thumbnails: a see-through triangle that says "this is a video", and a raised filmstrip
 * button that builds and plays a filmstrip of the thumbnail's items. Drawn on a canvas for the maps
 * and as SVG for the expanded thumbnails.
 */

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ThumbButton {
  x: number;
  y: number;
  /** Half the width of the button. */
  hw: number;
  /** Half the height of the button. */
  hh: number;
}

/** The filmstrip button in the bottom right corner of a thumbnail. */
export function thumbFilmstripButton(rect: Rect): ThumbButton {
  const hw = Math.max(9, Math.min(20, Math.min(rect.w, rect.h) * 0.24));
  const hh = hw * 0.74;
  return { x: rect.x + rect.w - hw - 3, y: rect.y + rect.h - hh - 4, hw, hh };
}

export const filmstripButtonTitle = (itemCount: number): string =>
  itemCount > 1
    ? `Make a filmstrip of these ${itemCount.toLocaleString()} items and play it`
    : "Make a filmstrip of this item and play it";

export const isOnThumbButton = (b: ThumbButton, px: number, py: number, slack = 2): boolean =>
  Math.abs(px - b.x) <= b.hw + slack && Math.abs(py - b.y) <= b.hh + slack;

export function drawThumbFilmstripButton(
  ctx: CanvasRenderingContext2D,
  button: ThumbButton,
  isHovered: boolean,
): void {
  const grow = isHovered ? 1.22 : 1;
  const hw = button.hw * grow;
  const hh = button.hh * grow;
  const depth = Math.max(1.5, hh * 0.2) * (isHovered ? 1.7 : 1);
  const x = button.x - (isHovered ? button.hw * 0.12 : 0);
  // Under the mouse the face rises while its lower edge stays where it is
  const y = button.y - (isHovered ? depth : 0);
  const left = x - hw;
  const top = y - hh;
  const radius = hh * 0.34;

  ctx.save();
  // The side of the button, with its shadow on the picture
  ctx.shadowColor = isHovered ? "rgba(0, 0, 0, 0.9)" : "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = isHovered ? 12 : 4;
  ctx.shadowOffsetY = isHovered ? 4 : 1.5;
  ctx.fillStyle = isHovered ? "#065f46" : "#18181b";
  ctx.beginPath();
  ctx.roundRect(left, top + depth, hw * 2, hh * 2, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  const face = ctx.createLinearGradient(0, top, 0, top + hh * 2);
  face.addColorStop(0, isHovered ? "#6ee7b7" : "#71717a");
  face.addColorStop(0.5, isHovered ? "#10b981" : "#3f3f46");
  face.addColorStop(1, isHovered ? "#059669" : "#27272a");
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.roundRect(left, top, hw * 2, hh * 2, radius);
  ctx.fill();
  ctx.strokeStyle = isHovered ? "#ffffff" : "rgba(255, 255, 255, 0.75)";
  ctx.lineWidth = Math.max(1, hh * 0.1);
  ctx.stroke();

  // The film: two rows of holes and three pictures
  ctx.fillStyle = "#ffffff";
  const holeW = hw * 0.2;
  const holeH = hh * 0.2;
  for (let i = 0; i < 4; i++) {
    const hx = x + hw * (-0.6 + i * 0.4) - holeW / 2;
    ctx.fillRect(hx, y - hh * 0.72, holeW, holeH);
    ctx.fillRect(hx, y + hh * 0.52, holeW, holeH);
  }
  const frameW = hw * 0.46;
  for (let i = -1; i <= 1; i++) {
    ctx.fillRect(x + i * hw * 0.54 - frameW / 2, y - hh * 0.36, frameW, hh * 0.72);
  }
  ctx.restore();
}

/** A see-through embossed triangle in the middle of a thumbnail that is, or holds, a video. */
export function drawVideoTriangle(ctx: CanvasRenderingContext2D, rect: Rect): void {
  const r = Math.min(rect.w, rect.h) * 0.24;
  // On small thumbnails it moves a little to the left, clear of the filmstrip button
  const button = thumbFilmstripButton(rect);
  const overlap = rect.x + rect.w / 2 + r * 1.02 - (button.x - button.hw);
  const cx = rect.x + rect.w / 2 - Math.max(0, Math.min(rect.w * 0.12, overlap));
  const cy = rect.y + rect.h / 2;
  const triangle = () => {
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.68, cy - r);
    ctx.lineTo(cx + r * 1.02, cy);
    ctx.lineTo(cx - r * 0.68, cy + r);
    ctx.closePath();
  };
  const edge = Math.max(1, r * 0.09);
  ctx.save();
  ctx.lineJoin = "round";
  // Shaded lower right edge, then the white face, then the lit upper left edge
  ctx.translate(edge, edge);
  triangle();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.42)";
  ctx.lineWidth = edge * 1.6;
  ctx.stroke();
  ctx.translate(-edge, -edge);
  triangle();
  ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
  ctx.lineWidth = edge;
  ctx.stroke();
  ctx.restore();
}

/** The same triangle for thumbnails that are part of the page. Fills a positioned parent. */
export const VideoTriangle: React.FC<{ className?: string }> = ({ className = "" }) => (
  <svg
    data-video-triangle
    aria-hidden
    viewBox="-1.15 -1.15 2.3 2.3"
    className={`pointer-events-none absolute inset-0 w-full h-full ${className}`}
  >
    <g strokeLinejoin="round">
      <path
        d="M-0.34 -0.5 L0.51 0 L-0.34 0.5 Z"
        transform="translate(0.045 0.045)"
        fill="none"
        stroke="rgba(0,0,0,0.42)"
        strokeWidth={0.075}
      />
      <path
        d="M-0.34 -0.5 L0.51 0 L-0.34 0.5 Z"
        fill="rgba(255,255,255,0.4)"
        stroke="rgba(255,255,255,0.78)"
        strokeWidth={0.045}
      />
    </g>
  </svg>
);

/** A raised filmstrip button for the page, the same look as the one on the maps. */
export const FilmstripButton: React.FC<{ title: string; onPress: () => void }> = ({ title, onPress }) => (
  <button
    type="button"
    data-play-group
    title={title}
    onPointerDown={(e) => e.stopPropagation()}
    onClick={(e) => {
      e.stopPropagation();
      onPress();
    }}
    className="pointer-events-auto flex items-center justify-center w-7 h-5 rounded-[5px] cursor-pointer border border-white/75 bg-gradient-to-b from-zinc-500 via-zinc-700 to-zinc-800 shadow-[0_2px_0_#18181b,0_3px_5px_rgba(0,0,0,0.6)] transition-transform duration-100 hover:-translate-y-0.5 hover:scale-[1.2] hover:border-white hover:from-emerald-300 hover:via-emerald-500 hover:to-emerald-600 hover:shadow-[0_4px_0_#065f46,0_8px_12px_rgba(0,0,0,0.85)] active:translate-y-0.5 active:shadow-none"
  >
    <svg aria-hidden viewBox="0 0 20 14" className="w-5 h-3.5" fill="#ffffff">
      {[3, 7, 11, 15].map((x) => (
        <React.Fragment key={x}>
          <rect x={x} y={1} width={2} height={1.8} />
          <rect x={x} y={11.2} width={2} height={1.8} />
        </React.Fragment>
      ))}
      {[2.2, 7.6, 13].map((x) => (
        <rect key={x} x={x} y={4} width={4.6} height={6} />
      ))}
    </svg>
  </button>
);
