import React, { useEffect, useRef, useState } from "react";
import type { VideoFile } from "../types";
import { convertNativeFileSrc, findPosters, isTauriDesktop } from "../platformFs";
import { generateThumb } from "../utils";
import { knownDuration, videoPath } from "./cinemaLibrary";

/** The poster saved beside a movie or show, or else a frame of the video itself. */

const MAX_KEPT = 600;
const frames = new Map<string, string>();
const posters = new Map<string, string | null>();

function keep<T>(map: Map<string, T>, key: string, value: T): void {
  map.set(key, value);
  if (map.size > MAX_KEPT) map.delete(map.keys().next().value as string);
}

let waiting: { file: string; folders: string[]; done: (url: string | null) => void }[] = [];

function requestPoster(video: VideoFile, folders: string[]): Promise<string | null> {
  const file = video.absolutePath || (video.file as any)?.__tauriPath || "";
  if (!isTauriDesktop() || !file) return Promise.resolve(null);
  const known = posters.get(file);
  if (known !== undefined) return Promise.resolve(known);
  return new Promise((resolve) => {
    if (waiting.length === 0) {
      // All cards on screen ask at once.
      setTimeout(async () => {
        const batch = waiting;
        waiting = [];
        const found = await findPosters(batch.map(({ file, folders }) => ({ file, folders }))).catch(() => []);
        batch.forEach(({ file, done }, i) => {
          const url = found[i] ? convertNativeFileSrc(found[i]!) : null;
          keep(posters, file, url);
          done(url);
        });
      }, 30);
    }
    waiting.push({ file, folders, done: resolve });
  });
}

/** Past the logos at the start, but not so far that it gives the story away. */
const frameTime = (video: VideoFile) => {
  const duration = knownDuration(video);
  return duration > 0 ? duration * 0.12 : 90;
};

export const CinemaPicture: React.FC<{
  video: VideoFile;
  title: string;
  /** Folders whose poster belongs to it; leave out to always show a frame. */
  posterFolders?: string[];
  /** The frame at this position instead of the usual one. */
  atSeconds?: number;
  /** A poster fills the whole space too, instead of standing in the middle of it. */
  isFilled?: boolean;
  className?: string;
}> = ({ video, title, posterFolders, atSeconds, isFilled, className = "" }) => {
  const ref = useRef<HTMLDivElement>(null);
  const seconds = Math.round(atSeconds || frameTime(video));
  const frameKey = `${videoPath(video)}|${atSeconds ? seconds : "cover"}`;
  const [poster, setPoster] = useState<string | null>(null);
  const [frame, setFrame] = useState(() => frames.get(frameKey) ?? "");
  const [isNear, setIsNear] = useState(false);
  const [isPosterBroken, setIsPosterBroken] = useState(false);
  const wantsPoster = posterFolders !== undefined && !isPosterBroken;
  const folders = (posterFolders ?? []).join("|");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => setIsNear(entries.some((entry) => entry.isIntersecting)),
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isNear) return;
    let isGone = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let tries = 0;
    const loadFrame = async () => {
      const kept = frames.get(frameKey);
      if (kept) return setFrame(kept);
      const url = await generateThumb(video.file, 3, seconds, "visible").catch(() => "");
      if (url && url !== "error") {
        keep(frames, frameKey, url);
        if (!isGone) setFrame(url);
      } else if (!isGone && ++tries < 4) {
        // Pictures are not made while something plays.
        retry = setTimeout(loadFrame, 4000 * tries);
      }
    };
    void (async () => {
      const found = wantsPoster ? await requestPoster(video, folders ? folders.split("|") : []) : null;
      if (isGone) return;
      setPoster(found);
      if (!found) void loadFrame();
    })();
    return () => {
      isGone = true;
      if (retry) clearTimeout(retry);
    };
  }, [isNear, frameKey, wantsPoster, folders]);

  return (
    <div ref={ref} className={`relative overflow-hidden bg-gradient-to-br from-zinc-800 via-zinc-900 to-blue-950 ${className}`}>
      {poster ? (
        <>
          <img src={poster} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-50" />
          <img
            src={poster}
            alt=""
            draggable={false}
            onError={() => setIsPosterBroken(true)}
            className={`absolute inset-0 w-full h-full ${isFilled ? "object-cover object-[50%_25%]" : "object-contain"}`}
          />
        </>
      ) : frame ? (
        <img src={frame} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-[1em] text-center text-[1.05em] font-semibold text-zinc-400 [overflow-wrap:anywhere] line-clamp-3">
          {title}
        </span>
      )}
    </div>
  );
};
