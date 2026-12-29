import React, { useEffect, useMemo, useRef, useState } from "react";
import { FilmstripMeta, filmstripMetaByUrl } from "../utils";

export interface AspectLockedFilmstripProps {
  /** Filmstrip sprite dataUrl/blobUrl OR single image thumbnail URL */
  src: string;
  /** True when src represents a single photo/thumbnail frame (not a horizontal sprite sheet) */
  isSingleFrame?: boolean;
  /** Preferred thumbnail width in px (synced with Gapless Scrub Bar minScrubThumbnailSize) */
  preferredTileWidth?: number;
  /** Optional override for source frame count when sprite metadata is known externally */
  knownFrames?: number;
  /** Optional fixed/target slice fraction [0..1] to display when rendering a single slice tile (e.g. Gapless zoomed slice) */
  slicePositionFrac?: number;
  /** Optional className on container */
  className?: string;
  /** Optional img alt */
  alt?: string;
}

const naturalSizeCache = new Map<string, { w: number; h: number }>();

/**
 * Computes optimal integer number of locked-aspect thumbnails to fill a filmstrip of `widthPx × heightPx`,
 * keeping each frame unstretched and capping horizontal crop at 30% (`0.70 * natTileW <= tileW <= natTileW`).
 */
export function computeAspectLockedTileLayout(
  containerW: number,
  containerH: number,
  frameAspect: number,
  preferredTileWidth?: number,
): {
  tileCount: number;
  tileW: number;
  natTileW: number;
  cropFraction: number;
} {
  const safeW = Math.max(1, containerW);
  const safeH = Math.max(1, containerH);
  const safeAspect = Number.isFinite(frameAspect) && frameAspect > 0.15 && frameAspect < 6 ? frameAspect : 16 / 9;

  // Natural width of one frame at 100% of container height with zero stretching
  const natTileW = safeH * safeAspect;
  // Max 30% horizontal crop => minimum rendered tile width is 70% of natural width
  const minAllowedTileW = natTileW * 0.7;
  const maxAllowedTileW = natTileW;

  // Valid integer tile counts that fill 100% of width with 0..30% horizontal crop & 0% vertical crop
  const minN = Math.max(1, Math.ceil(safeW / maxAllowedTileW));
  const maxN = Math.max(1, Math.floor(safeW / minAllowedTileW));

  if (minN <= maxN) {
    const desiredW =
      preferredTileWidth && Number.isFinite(preferredTileWidth) && preferredTileWidth > 8
        ? Math.min(maxAllowedTileW, Math.max(minAllowedTileW, preferredTileWidth))
        : natTileW * 0.92;
    const idealN = Math.round(safeW / Math.max(1, desiredW));
    const tileCount = Math.max(minN, Math.min(maxN, idealN));
    const tileW = safeW / tileCount;
    const cropFraction = Math.max(0, 1 - tileW / natTileW);
    return { tileCount, tileW, natTileW, cropFraction };
  }

  // Edge zone when containerW < 0.70 * natTileW or in tiny 1..2 tile boundary seam:
  // If container is narrower than 1 tile with max 30% crop, render 1 centered tile capped at max 30% crop (never stretch)
  if (safeW < minAllowedTileW) {
    return {
      tileCount: 1,
      tileW: safeW,
      natTileW,
      cropFraction: Math.min(0.3, Math.max(0, 1 - safeW / natTileW)),
    };
  }

  // Small seam between N=1 and N=2 (1.0 < W/natTileW < 1.4): pick N=2 or N=1 cleanly
  const tileCount = Math.max(1, Math.round(safeW / natTileW));
  const tileW = safeW / tileCount;
  return {
    tileCount,
    tileW,
    natTileW,
    cropFraction: Math.max(0, 1 - tileW / natTileW),
  };
}

/**
 * Recommends how many filmstrip frames `generateFilmstrip` should decode to populate a bar cleanly without repetition.
 */
export function getNeededFilmstripFrameCount(
  containerW: number,
  containerH: number,
  preferredTileWidth?: number,
  frameAspect: number = 16 / 9,
): number {
  const { tileCount } = computeAspectLockedTileLayout(
    containerW,
    containerH,
    frameAspect,
    preferredTileWidth,
  );
  return Math.max(6, Math.min(20, tileCount));
}

function inferFilmstripMeta(
  src: string,
  natW: number,
  natH: number,
  isSingleFrame?: boolean,
  knownFrames?: number,
): FilmstripMeta {
  const cached = filmstripMetaByUrl.get(src);
  if (cached && cached.frames >= 1 && cached.frameAspect > 0) {
    return cached;
  }
  if (isSingleFrame || knownFrames === 1) {
    const aspect = natW > 0 && natH > 0 ? natW / natH : 16 / 9;
    return { frames: 1, frameWidth: natW || 320, frameHeight: natH || 180, frameAspect: aspect };
  }
  if (knownFrames && knownFrames > 1 && natW > 0 && natH > 0) {
    const fw = natW / knownFrames;
    return { frames: knownFrames, frameWidth: fw, frameHeight: natH, frameAspect: fw / natH };
  }
  if (natW > 0 && natH > 0) {
    const ratio = natW / natH;
    // Sprite sheets stitch multiple 16:9 / 4:3 / portrait frames side by side (ratio usually >= 4.0)
    if (ratio >= 3.2) {
      const candidates = [4, 6, 8, 10, 12, 16, 20];
      let bestFrames = 8;
      let bestDist = Infinity;
      for (const f of candidates) {
        const candAspect = ratio / f;
        // Prefer standard landscape frame aspect ~ 16:9 or 4:3
        const dist = Math.min(
          Math.abs(candAspect - 16 / 9),
          Math.abs(candAspect - 4 / 3),
        );
        if (candAspect >= 0.45 && candAspect <= 2.4 && dist < bestDist) {
          bestDist = dist;
          bestFrames = f;
        }
      }
      const fw = natW / bestFrames;
      return {
        frames: bestFrames,
        frameWidth: fw,
        frameHeight: natH,
        frameAspect: fw / natH,
      };
    }
    return { frames: 1, frameWidth: natW, frameHeight: natH, frameAspect: ratio };
  }
  return { frames: 8, frameWidth: 280, frameHeight: 158, frameAspect: 16 / 9 };
}

export const AspectLockedFilmstrip: React.FC<AspectLockedFilmstripProps> = ({
  src,
  isSingleFrame = false,
  preferredTileWidth,
  knownFrames,
  slicePositionFrac,
  className = "",
  alt = "",
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(() => {
    return src ? naturalSizeCache.get(src) || null : null;
  });

  // Measure actual pixel dimensions via ResizeObserver so tiles never stretch or overflow
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setBoxSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // Probe natural dimensions for sprite aspect & frame detection if not already cached
  useEffect(() => {
    if (!src || src === "error") return;
    const cached = naturalSizeCache.get(src);
    if (cached) {
      setNaturalDims(cached);
      return;
    }
    const meta = filmstripMetaByUrl.get(src);
    if (meta && meta.frameWidth > 0 && meta.frameHeight > 0) {
      const dims = { w: meta.frameWidth * meta.frames, h: meta.frameHeight };
      naturalSizeCache.set(src, dims);
      setNaturalDims(dims);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const dims = { w: img.naturalWidth || 0, h: img.naturalHeight || 0 };
      if (dims.w > 0 && dims.h > 0) {
        naturalSizeCache.set(src, dims);
        setNaturalDims(dims);
      }
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  const meta = useMemo(() => {
    const w = naturalDims?.w || 0;
    const h = naturalDims?.h || 0;
    return inferFilmstripMeta(src, w, h, isSingleFrame, knownFrames);
  }, [src, naturalDims, isSingleFrame, knownFrames]);

  const containerW = boxSize.w;
  const containerH = boxSize.h;

  // Single slice rendering (used inside Gapless zoomed slice blocks or photos)
  if (isSingleFrame || meta.frames <= 1 || slicePositionFrac !== undefined) {
    if (meta.frames > 1 && slicePositionFrac !== undefined && containerW > 0 && containerH > 0) {
      const clampedFrac = Math.max(0, Math.min(1, slicePositionFrac));
      const frameIdx = Math.min(meta.frames - 1, Math.floor(clampedFrac * meta.frames));
      // Cover-fit at locked aspect ratio, capping horizontal crop so tall narrow blocks never warp
      const natWAtH = containerH * meta.frameAspect;
      const spriteDrawH = natWAtH >= containerW ? containerH : containerW / Math.max(0.2, meta.frameAspect);
      const drawFrameW = spriteDrawH * meta.frameAspect;
      const maxCropOffset = drawFrameW > containerW ? Math.min((drawFrameW - containerW) / 2, drawFrameW * 0.15) : 0;
      const xOffset = frameIdx * drawFrameW + maxCropOffset;
      const yOffset = spriteDrawH > containerH ? (spriteDrawH - containerH) / 2 : 0;

      return (
        <div
          ref={hostRef}
          aria-label={alt || undefined}
          className={`relative w-full h-full overflow-hidden select-none ${className}`}
          style={{
            backgroundImage: `url(${src})`,
            backgroundRepeat: "no-repeat",
            backgroundSize: `${meta.frames * drawFrameW}px ${spriteDrawH}px`,
            backgroundPosition: `${-xOffset}px ${-yOffset}px`,
          }}
        />
      );
    }

    return (
      <div
        ref={hostRef}
        aria-label={alt || undefined}
        className={`relative w-full h-full overflow-hidden select-none flex items-center justify-center bg-zinc-950 ${className}`}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="w-full h-full object-cover object-center pointer-events-none select-none"
        />
      </div>
    );
  }

  // Multi-frame filmstrip rendering: fill width using exact locked-aspect frames cropped max 30% horizontally
  if (containerW <= 0 || containerH <= 0) {
    return (
      <div
        ref={hostRef}
        aria-label={alt || undefined}
        className={`relative w-full h-full overflow-hidden select-none bg-zinc-900 ${className}`}
      />
    );
  }

  const { tileCount, tileW, natTileW } = computeAspectLockedTileLayout(
    containerW,
    containerH,
    meta.frameAspect,
    preferredTileWidth,
  );

  // If container is narrower than natTileW * 0.70 (max 30% horizontal crop rule), center-crop by 30% vertically scaled down or cover
  const isUltraNarrow = tileCount === 1 && tileW < natTileW * 0.7;
  const spriteH = isUltraNarrow ? containerH : containerH;
  const spriteFrameW = isUltraNarrow
    ? Math.max(tileW, tileW / 0.7) // never exceed 30% horizontal crop on a single narrow tile
    : natTileW;
  const spriteFrameH = isUltraNarrow ? spriteFrameW / Math.max(0.2, meta.frameAspect) : spriteH;
  const spriteTotalW = meta.frames * spriteFrameW;
  const cropY = isUltraNarrow && containerH > spriteFrameH ? (containerH - spriteFrameH) / 2 : 0;

  return (
    <div
      ref={hostRef}
      aria-label={alt || undefined}
      className={`relative w-full h-full overflow-hidden flex items-stretch select-none bg-zinc-950 ${className}`}
    >
      {Array.from({ length: tileCount }).map((_, idx) => {
        const frameIdx =
          tileCount === 1
            ? Math.floor(meta.frames / 2)
            : Math.min(
                meta.frames - 1,
                Math.round((idx / Math.max(1, tileCount - 1)) * (meta.frames - 1)),
              );
        const rawCropX = Math.max(0, (spriteFrameW - tileW) / 2);
        // Clamp horizontal crop to <= 30% of spriteFrameW total (15% each side)
        const clampedCropX = Math.min(rawCropX, spriteFrameW * 0.15);
        const posX = -(frameIdx * spriteFrameW + clampedCropX);

        return (
          <div
            key={idx}
            className={`h-full shrink-0 overflow-hidden ${idx > 0 ? "border-l border-black/35" : ""}`}
            style={{
              width: idx === tileCount - 1 ? `${Math.max(1, containerW - tileW * (tileCount - 1))}px` : `${tileW}px`,
              backgroundImage: `url(${src})`,
              backgroundRepeat: "no-repeat",
              backgroundSize: `${spriteTotalW}px ${spriteFrameH}px`,
              backgroundPosition: `${posX}px ${cropY}px`,
            }}
          />
        );
      })}
    </div>
  );
};

export default AspectLockedFilmstrip;
