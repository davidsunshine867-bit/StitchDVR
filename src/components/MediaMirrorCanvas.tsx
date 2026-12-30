import React, { useEffect, useRef } from "react";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { requestProcessedFrames, subscribeProcessedFrames } from "../multiscreen/frameMirror";

type MirrorSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;

/** Feeds ready-made frames into a <video>, which the browser then shows without script. */
function createFrameStream(target: HTMLVideoElement) {
  const Generator = (window as any).MediaStreamTrackGenerator;
  const Frame = (window as any).VideoFrame;
  if (typeof Generator !== "function" || typeof Frame !== "function") return null;
  try {
    const track = new Generator({ kind: "video" });
    const writer = track.writable.getWriter();
    writer.closed.catch(() => {});
    target.srcObject = new MediaStream([track]);
    void target.play().catch(() => {});
    return {
      /** Throws when the source may not be read (cross-origin media without permission). */
      push(source: CanvasImageSource, mayDrop: boolean) {
        if (mayDrop && writer.desiredSize !== null && writer.desiredSize <= 0) return;
        const frame = new Frame(source, { timestamp: Math.round(performance.now() * 1000) });
        writer.write(frame).catch(() => frame.close());
      },
      close() {
        writer.close().catch(() => {});
        track.stop();
        target.srcObject = null;
      },
    };
  } catch {
    return null;
  }
}

/**
 * Shows the frames an existing <video> or <img> has already decoded. Nothing is decoded or heard
 * twice: the <video> here only displays frames handed to it, which keeps the undocked window
 * smooth while this page is busy. The canvas covers photos, the first frame, and any system where
 * frames cannot be handed over.
 */
export const MediaMirrorCanvas: React.FC<
  {
    getSource: () => MirrorSource;
    /** Copy the picture-adjusted (WebGL) output instead of the raw frames. */
    useProcessedFrames: boolean;
  } & React.HTMLAttributes<HTMLElement>
> = ({ getSource, useProcessedFrames, ...rest }) => {
  const surfaceWin = useSurfaceWindow();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<ReturnType<typeof createFrameStream>>(null);
  const getSourceRef = useRef(getSource);
  getSourceRef.current = getSource;

  useEffect(() => {
    const target = streamVideoRef.current;
    if (!target) return;
    target.muted = true;
    target.style.visibility = "hidden";
    const stream = createFrameStream(target);
    streamRef.current = stream;
    return () => {
      streamRef.current = null;
      stream?.close();
    };
  }, [surfaceWin]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const streamVideo = streamVideoRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !streamVideo || !ctx) return;

    let cancelled = false;
    let rafId = 0;
    let watched: HTMLVideoElement | null = null;
    let vfcHandle = 0;
    let revealHandle = 0;
    let frameReady = true;
    let lastDrawMs = 0;
    let lastProcessedMs = 0;
    let lastProcessedSrc: unknown = null;
    let lastImageKey = "";

    const showStream = (on: boolean) => {
      streamVideo.style.visibility = on ? "visible" : "hidden";
      canvas.style.visibility = on ? "hidden" : "visible";
    };
    const isStreamShown = () => streamVideo.style.visibility === "visible";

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
    };

    const present = (src: CanvasImageSource, w: number, h: number, playing: boolean) => {
      lastDrawMs = performance.now();
      const stream = streamRef.current;
      if (stream) {
        try {
          stream.push(src, playing);
        } catch {
          streamRef.current = null;
          stream.close();
        }
      }
      if (!streamRef.current) {
        showStream(false);
        paint(src, w, h);
      } else if (!isStreamShown()) {
        // Keep drawing on the canvas until the stream has really put a picture on screen.
        paint(src, w, h);
        if (!revealHandle) {
          revealHandle = streamVideo.requestVideoFrameCallback(() => {
            revealHandle = 0;
            if (!cancelled && streamRef.current) showStream(true);
          });
        }
      }
    };

    // True when the adjusted version of the current picture is (now) on screen.
    const showProcessed = (src: unknown) => {
      if (!useProcessedFrames) return false;
      lastProcessedSrc = null;
      requestProcessedFrames();
      return lastProcessedSrc === src;
    };

    const presentVideo = (video: HTMLVideoElement) => {
      if (
        useProcessedFrames &&
        lastProcessedSrc === video &&
        (video.paused || performance.now() - lastProcessedMs < 400)
      ) {
        return;
      }
      if (video.readyState < 2 || video.seeking) return;
      frameReady = false;
      if (!showProcessed(video)) {
        present(video, video.videoWidth, video.videoHeight, !video.paused);
      }
    };

    const watch = (el: HTMLVideoElement | null) => {
      if (el === watched) return;
      if (watched && vfcHandle) watched.cancelVideoFrameCallback(vfcHandle);
      watched = el;
      vfcHandle = 0;
      frameReady = true;
      if (!el) return;
      const arm = () => {
        vfcHandle = el.requestVideoFrameCallback(() => {
          if (cancelled || watched !== el) return;
          arm();
          frameReady = true;
          // Hand the frame over right away; waiting for the next animation frame causes judder.
          if (getSourceRef.current() === el) presentVideo(el);
        });
      };
      arm();
    };

    const loop = () => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(loop);
      const src = getSourceRef.current();
      if (!src) {
        watch(null);
        return;
      }
      if (src.nodeName === "CANVAS") {
        // Pictures shown while a scrub bar is dragged.
        watch(null);
        const picture = src as HTMLCanvasElement;
        const key = `scrub|${picture.dataset.version}|${surfaceWin.innerWidth}x${surfaceWin.innerHeight}`;
        if (key !== lastImageKey) {
          paint(picture, picture.width, picture.height);
          showStream(false);
          lastImageKey = key;
        }
        return;
      }
      if (src.nodeName === "IMG") {
        watch(null);
        const img = src as HTMLImageElement;
        const key = `${img.currentSrc || img.src}|${surfaceWin.innerWidth}x${surfaceWin.innerHeight}`;
        if (img.complete && img.naturalWidth > 0 && key !== lastImageKey) {
          if (!showProcessed(img)) paint(img, img.naturalWidth, img.naturalHeight);
          showStream(false);
          lastImageKey = key;
        }
        return;
      }
      lastImageKey = "";
      const video = src as HTMLVideoElement;
      watch(video);
      const overdue = performance.now() - lastDrawMs > (video.paused ? 500 : 100);
      if (frameReady || overdue) presentVideo(video);
    };
    rafId = window.requestAnimationFrame(loop);

    const unsubscribe = useProcessedFrames
      ? subscribeProcessedFrames((glCanvas, source) => {
          if (cancelled || !glCanvas.width || source !== getSourceRef.current()) return;
          if (source instanceof HTMLVideoElement) {
            present(glCanvas, glCanvas.width, glCanvas.height, !source.paused);
          } else {
            paint(glCanvas, glCanvas.width, glCanvas.height);
          }
          lastProcessedMs = performance.now();
          lastProcessedSrc = source;
        })
      : undefined;

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (revealHandle) streamVideo.cancelVideoFrameCallback(revealHandle);
      watch(null);
      unsubscribe?.();
    };
  }, [surfaceWin, useProcessedFrames]);

  return (
    <>
      <canvas ref={canvasRef} data-media-mirror="canvas" {...rest} />
      <video ref={streamVideoRef} data-media-mirror="video" muted playsInline {...rest} />
    </>
  );
};
