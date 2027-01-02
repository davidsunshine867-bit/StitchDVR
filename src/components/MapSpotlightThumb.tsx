import React, { useEffect, useState } from "react";
import { Film, Image as ImageIcon } from "lucide-react";
import type { VideoFile } from "../types";
import { getCachedMapThumbUrl, getCachedSharpMapThumb, requestSharpMapThumb } from "./mapThumbnailHelper";
import { VideoTriangle } from "./MapThumbMarks";

/** Room between the picture and its pin. */
const PIN_GAP = 18;

export const getSpotlightThumbSize = (mapWidth: number, mapHeight: number) => {
  const width = Math.round(Math.max(160, Math.min(380, mapWidth * 0.34, mapHeight * 0.6)));
  return { width, height: Math.round(width * 0.66) };
};

interface MapSpotlightThumbProps {
  video: VideoFile;
  isPhotoItem: boolean;
  /** The pin, measured from the top left of the map drawing. */
  x: number;
  y: number;
  mapWidth: number;
  mapHeight: number;
  onPlay: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

/** The large, highlighted picture of the item that "Open in Map" went to, above everything on the map. */
export const MapSpotlightThumb: React.FC<MapSpotlightThumbProps> = ({
  video,
  isPhotoItem,
  x,
  y,
  mapWidth,
  mapHeight,
  onPlay,
  onContextMenu,
}) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(getCachedSharpMapThumb(video, 1) ?? getCachedMapThumbUrl(video));
    if (video.file) {
      void requestSharpMapThumb(video, 1).then((sharp) => {
        if (alive && sharp) setUrl(sharp);
      });
    }
    return () => {
      alive = false;
    };
  }, [video]);

  const { width, height } = getSpotlightThumbSize(mapWidth, mapHeight);
  return (
    <div data-map-spotlight className="absolute z-[19] pointer-events-none" style={{ left: x, top: y }}>
      <span className="absolute -left-4 -top-4 w-8 h-8 rounded-full border-2 border-yellow-300 animate-ping" />
      <span className="absolute -left-2 -top-2 w-4 h-4 rounded-full bg-yellow-300 border-2 border-black" />
      <span className="absolute -left-px w-0.5 bg-yellow-300" style={{ top: -PIN_GAP, height: PIN_GAP }} />
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onPlay();
        }}
        onContextMenu={(e) => {
          if (!onContextMenu) return;
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(e);
        }}
        className="group absolute pointer-events-auto rounded-xl overflow-hidden bg-zinc-950 border-4 border-yellow-300 cursor-pointer"
        style={{
          width,
          height,
          left: -width / 2,
          top: -height - PIN_GAP,
          boxShadow: "0 0 0 2px rgba(0,0,0,0.85), 0 0 36px rgba(253,224,71,0.75), 0 18px 48px rgba(0,0,0,0.8)",
        }}
        title={`Play ${video.name}`}
      >
        {url ? (
          <img src={url} alt={video.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
        ) : (
          <span className="w-full h-full flex items-center justify-center">
            {isPhotoItem ? (
              <ImageIcon className="w-8 h-8 text-emerald-400/70" />
            ) : (
              <Film className="w-8 h-8 text-sky-400/70" />
            )}
          </span>
        )}
        <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity" />
        {!isPhotoItem && <VideoTriangle />}
      </button>
    </div>
  );
};
