import React, { memo, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { type BaseStrip, type DetailBar, type DetailTile, getStoredStrip, pickTilePicture, useDetailFrames } from "../detailFrames";
import { filmstripMetaByUrl } from "../utils";
import { computeAspectLockedTileLayout } from "./AspectLockedFilmstrip";

interface DetailFilmstripProps {
  file: File;
  /** The part of the file this strip shows. */
  fromSec: number;
  toSec: number;
  bar: DetailBar;
  /** The same part in the units of the bar. */
  fromPos: number;
  toPos: number;
  /** Shown until every place has its own picture. */
  filmstripUrl?: string | null;
  thumbnailUrl?: string | null;
  preferredTileWidth?: number;
  /** A fixed number of pictures, whatever the width. */
  tileCount?: number;
}

const aspectByUrl = new Map<string, number>();

/** Shape of the video, from its thumbnail when there is no filmstrip yet. */
const useImageAspect = (url: string | null | undefined): number | undefined => {
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (!url || aspectByUrl.has(url)) return;
    let isGone = false;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        aspectByUrl.set(url, img.naturalWidth / img.naturalHeight);
        if (aspectByUrl.size > 500) aspectByUrl.delete(aspectByUrl.keys().next().value as string);
      }
      if (!isGone) setLoaded((n) => n + 1);
    };
    img.src = url;
    return () => {
      isGone = true;
    };
  }, [url]);
  return url ? aspectByUrl.get(url) : undefined;
};

/** A filmstrip in which every place gets a picture of its own moment, as many as fit the width. */
export const DetailFilmstrip = memo<DetailFilmstripProps>(
  ({ file, fromSec, toSec, bar, fromPos, toPos, filmstripUrl: loadedStripUrl, thumbnailUrl, preferredTileWidth, tileCount }) => {
    const id = useId();
    const hostRef = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState({ w: 0, h: 0 });
    useDetailFrames(file);
    const filmstripUrl = loadedStripUrl || getStoredStrip(file);

    useLayoutEffect(() => {
      const el = hostRef.current;
      if (!el) return;
      const measure = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    const meta = filmstripUrl ? filmstripMetaByUrl.get(filmstripUrl) : undefined;
    const hasStrip = Boolean(meta && meta.frames > 1);
    const thumbAspect = useImageAspect(hasStrip ? null : thumbnailUrl);
    const aspect = (hasStrip ? meta!.frameAspect : thumbAspect) || 16 / 9;
    const count =
      box.w <= 0 || box.h <= 0
        ? 0
        : (tileCount ?? computeAspectLockedTileLayout(box.w, box.h, aspect, preferredTileWidth).tileCount);

    const base: BaseStrip | null = hasStrip
      ? meta!.durationSec
        ? { frames: meta!.frames, startSec: 0, durationSec: meta!.durationSec }
        : { frames: meta!.frames, startSec: fromSec, durationSec: toSec - fromSec }
      : null;
    const tiles: DetailTile[] = Array.from({ length: count }, (_, i) => ({
      file,
      fromSec: fromSec + ((toSec - fromSec) * i) / count,
      toSec: fromSec + ((toSec - fromSec) * (i + 1)) / count,
      pos: fromPos + ((toPos - fromPos) * (i + 0.5)) / count,
      base,
    }));

    useEffect(() => {
      bar.setTiles(id, tiles);
    }, [bar, id, file, fromSec, toSec, fromPos, toPos, count, filmstripUrl, hasStrip]);
    useEffect(() => () => bar.setTiles(id, []), [bar, id]);

    // A picture covers its place without stretching; what sticks out is cut off evenly
    const tileW = count > 0 ? box.w / count : 0;
    const drawH = Math.max(box.h, tileW / aspect);
    const drawW = drawH * aspect;

    return (
      <div ref={hostRef} className="relative w-full h-full overflow-hidden flex items-stretch select-none bg-zinc-950">
        {tiles.map((tile, i) => {
          const { url, baseIndex } = pickTilePicture(tile);
          const coverUrl = url || (baseIndex < 0 ? thumbnailUrl : null);
          return (
            <div
              key={i}
              className={`h-full flex-1 min-w-0 overflow-hidden ${i > 0 ? "border-l border-black/35" : ""}`}
              style={
                coverUrl
                  ? {
                      backgroundImage: `url(${coverUrl})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                      backgroundRepeat: "no-repeat",
                    }
                  : baseIndex >= 0
                    ? {
                        backgroundImage: `url(${filmstripUrl})`,
                        backgroundSize: `${meta!.frames * drawW}px ${drawH}px`,
                        backgroundPosition: `${-(baseIndex * drawW + (drawW - tileW) / 2)}px ${(box.h - drawH) / 2}px`,
                        backgroundRepeat: "no-repeat",
                      }
                    : undefined
              }
            />
          );
        })}
      </div>
    );
  },
);

export default DetailFilmstrip;
