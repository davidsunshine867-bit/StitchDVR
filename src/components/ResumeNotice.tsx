import React, { useEffect } from "react";
import { RotateCcw, X } from "lucide-react";
import type { VideoFile } from "../types";
import { setResumeNotice, useResumeNotice } from "../resumePlayback";

const SHOWN_FOR_MS = 8000;

const formatPosition = (seconds: number) => {
  const total = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(total % 60)}` : `${m}:${pad(total % 60)}`;
};

/** Says where a video picked up, with a way back to its beginning. */
export const ResumeNotice: React.FC<{
  onStartOver: (video: VideoFile) => void;
  /** The player covers the whole window, not only its place in the page. */
  isPlayerFullWindow?: boolean;
  /** Leaves room for the Cinema bar above it. */
  isLower?: boolean;
}> = ({ onStartOver, isPlayerFullWindow = false, isLower = false }) => {
  const notice = useResumeNotice();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setResumeNotice(null), SHOWN_FOR_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <div
      data-resume-notice
      className={`${isPlayerFullWindow ? "fixed" : "absolute"} ${isLower ? "top-36" : "top-14"} left-1/2 -translate-x-1/2 z-[10001] flex items-center gap-2.5 pl-3.5 pr-2 py-1.5 rounded-full bg-black/85 border border-zinc-600/80 shadow-xl text-xs text-zinc-100 whitespace-nowrap`}
    >
      <span>Resumed at {formatPosition(notice.seconds)}</span>
      <button
        type="button"
        onClick={() => {
          setResumeNotice(null);
          onStartOver(notice.video);
        }}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-600 hover:bg-blue-500 font-semibold cursor-pointer"
      >
        <RotateCcw className="w-3 h-3" />
        Start over
      </button>
      <button
        type="button"
        onClick={() => setResumeNotice(null)}
        className="p-1 rounded-full text-zinc-400 hover:text-white cursor-pointer"
        title="Dismiss"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
