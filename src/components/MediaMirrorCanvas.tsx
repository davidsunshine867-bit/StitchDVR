import React, { useEffect, useRef } from "react";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { requestProcessedFrames, subscribeProcessedFrames } from "../multiscreen/frameMirror";

type MirrorSource = HTMLVideoElement | HTMLImageElement | null;

/**
 * Shows the frames an existing <video> or <img> has already decoded. There is no second media
 * element here, so nothing is decoded or heard twice.
 */
export const MediaMirrorCanvas: React.FC<
  {
    getSource: () => MirrorSource;
    /** Copy the picture-adjusted (WebGL) output instead of the raw frames. */
    useProcessedFrames: boolean;
  } & React.HTMLAttributes<HTMLCanvasElement>
> = ({ getSource, useProcessedFrames, ...rest }) => {
  const surfaceWin = useSurfaceWindow();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const getSourceRef = useRef(getSource);
  getSourceRef.current = getSource;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !ctx) return;

    let cancelled = false;
    let rafId = 0;
    let watched: HTMLVideoElement | null = null;
    let vfcHandle = 0;
    let frameReady = true;
    let lastDrawMs = 0;
    let lastProcessedMs = 0;
    let lastProcessedSrc: unknown = null;
    let lastImageKey = "";

    const paint = (src: CanvasImageSource, w: number, h: number) => {
      if (!w || !h) return;
      // Never hold more pixels than this window can show (in coarse steps, so resizing is calm).
      const step = 320;
      const maxW = Math.ceil((surfaceWin.innerWidth * (surfaceWin.devicePixelRatio || 1)) / step) * step;
      const maxH = Math.ceil((surfaceWin.innerHeight * (surfaceWin.devicePixelRatio || 1)) / step) * step;
      const scale = Math.min(1, Math.max(maxW / w, maxH / h) || 1);
      const cw = Math.max(1, Math.round(w * scale));
      const ch = Math.max(1, Math.round(h * scale));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.drawImage(src, 0, 0, cw, ch);
      lastDrawMs = performance.now();
    };

    // True when the adjusted version of the current picture is (now) on screen.
    const showProcessed = (src: unknown) => {
      if (!useProcessedFrames) return false;
      lastProcessedSrc = null;
      requestProcessedFrames();
      return lastProcessedSrc === src;
    };

    const watch = (el: HTMLVideoElement | null) => {
      if (el === watched) return;
      if (watched && vfcHandle) (watched as any).cancelVideoFrameCallback?.(vfcHandle);
      watched = el;
      vfcHandle = 0;
      frameReady = true;
      if (!el) return;
      const arm = () => {
        vfcHandle = (el as any).requestVideoFrameCallback?.(() => {
          if (cancelled || watched !== el) return;
          frameReady = true;
          arm();
        });
      };
      arm();
    };

    const loop = () => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(loop);
      const src = getSourceRef.current();
      const now = performance.now();
      if (!src) {
        watch(null);
        return;
      }
      if (src.nodeName === "IMG") {
        watch(null);
        const img = src as HTMLImageElement;
        const key = `${img.currentSrc || img.src}|${surfaceWin.innerWidth}x${surfaceWin.innerHeight}`;
        if (img.complete && img.naturalWidth > 0 && key !== lastImageKey) {
          if (!showProcessed(img)) paint(img, img.naturalWidth, img.naturalHeight);
          lastImageKey = key;
        }
        return;
      }
      lastImageKey = "";
      const video = src as HTMLVideoElement;
      watch(video);
      if (
        useProcessedFrames &&
        lastProcessedSrc === video &&
        (video.paused || now - lastProcessedMs < 400)
      ) {
        return;
      }
      const overdue = now - lastDrawMs > (video.paused ? 500 : 100);
      if ((frameReady || overdue) && video.readyState >= 2 && !video.seeking) {
        frameReady = false;
        if (!showProcessed(video)) paint(video, video.videoWidth, video.videoHeight);
      }
    };
    rafId = window.requestAnimationFrame(loop);

    const unsubscribe = useProcessedFrames
      ? subscribeProcessedFrames((glCanvas, source) => {
          if (cancelled || !glCanvas.width || source !== getSourceRef.current()) return;
          paint(glCanvas, glCanvas.width, glCanvas.height);
          lastProcessedMs = performance.now();
          lastProcessedSrc = source;
        })
      : undefined;

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      watch(null);
      unsubscribe?.();
    };
  }, [surfaceWin, useProcessedFrames]);

  return <canvas ref={canvasRef} data-media-mirror="true" {...rest} />;
};
