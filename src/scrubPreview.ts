import { isTauriDesktop } from "./platformFs";
import { getScrubTiming } from "./scrubQuality";
import { applyMediaCorsForUrl, createPlayableMediaUrl, filmstripMetaByUrl, revokePlayableMediaUrl } from "./utils";

/** A picture further behind the pointer than this is skipped: work jumps to where the pointer is now. */
export const MAX_SCRUB_LAG_MS = 500;
/** Without movement for this long, the pointer counts as held still. */
const HOLD_STILL_MS = 120;
const MAX_OPEN_CLIPS = 3;
const MAX_QUICK_IMAGES = 16;

export interface ScrubTarget {
  clipId: string;
  file: File;
  isPhoto: boolean;
  /** Position in the media file. */
  sec: number;
  /** Position in the clip, 0 to 1, for looking up a filmstrip picture. */
  fraction: number;
  rotation: number;
  /** Pictures that were already made for this clip. */
  filmstripUrl: string | null;
  thumbnailUrl: string | null;
}

type TimedTarget = ScrubTarget & { at: number };

interface OpenClip {
  clipId: string;
  url: string;
  el: HTMLVideoElement;
  usedAt: number;
}

interface Job {
  target: TimedTarget;
  /** Started after a jump over a backlog. */
  isJump: boolean;
  stop: () => void;
}

/** In a web browser the file itself is at hand, while its path on the drive cannot be opened. */
export const openMediaUrl = (file: File): string | null =>
  !isTauriDesktop() && file instanceof File && (file as any).absolutePath && !(file as any).initSegment
    ? URL.createObjectURL(file)
    : createPlayableMediaUrl(file);

/**
 * The picture shown over the player while a scrub bar is dragged across clips, and in the card above
 * the mouse. It stays on the last picture until a newer one is ready, so it never goes black.
 *
 * One picture is decoded at a time. When it is done, the next one is always the newest position, so
 * at a steady speed the pictures trail the pointer by one decode. Work that falls more than
 * maxLagMs behind is cancelled for the newest position, which then gets maxJumpLagMs. Both, and how
 * soon a small stand-in may appear, follow the Scrub Picture Quality setting. Holding still cancels work for any other clip.
 */
export class ScrubPreview {
  private canvas: HTMLCanvasElement | null = null;
  private layer: HTMLElement | null = null;
  private clips: OpenClip[] = [];
  private quickImages = new Map<string, HTMLImageElement>();
  private broken = new Set<string>();
  private latest: TimedTarget | null = null;
  private job: Job | null = null;
  private lagTimer = 0;
  private stillTimer = 0;
  private standInTimer = 0;
  private sharpClipId: string | null = null;
  private shown: TimedTarget | null = null;
  private visible = false;
  /** Counts drawn pictures, so that mirrors know when to copy. */
  version = 0;

  /** `onUnreadable` hears about files that give no picture here. */
  constructor(
    private readonly onUnreadable?: (clipId: string) => void,
    private readonly getQuality: () => number = () => 0,
  ) {}

  private get timing() {
    return getScrubTiming(this.getQuality());
  }

  attach(layer: HTMLElement | null) {
    this.layer = layer;
    this.canvas = layer?.querySelector("canvas") ?? null;
    if (layer) layer.style.visibility = this.visible ? "visible" : "hidden";
  }

  get isVisible() {
    return this.visible;
  }

  get picture() {
    return this.visible ? this.canvas : null;
  }

  /** True when nothing is left to decode for the newest position. */
  get isIdle() {
    return this.job === null;
  }

  /** Keeps the picture that is on screen now, for when the player is about to open another clip. */
  holdPicture(source: HTMLVideoElement | HTMLImageElement | null, rotation: number) {
    if (this.visible || !source) return;
    if (source instanceof HTMLVideoElement) {
      if (source.readyState >= 2) this.draw(source, source.videoWidth, source.videoHeight, rotation);
    } else if (source.complete) {
      this.draw(source, source.naturalWidth, source.naturalHeight, rotation);
    }
  }

  request(target: ScrubTarget) {
    this.latest = { ...target, at: performance.now() };
    this.showQuickPictureWhenDue();
    window.clearTimeout(this.stillTimer);
    this.stillTimer = window.setTimeout(this.onHeldStill, HOLD_STILL_MS);
    if (!this.job) this.startNewest();
  }

  /** Shows what is underneath again. */
  uncover() {
    this.visible = false;
    if (this.layer) this.layer.style.visibility = "hidden";
    this.sharpClipId = null;
    this.shown = null;
    this.stopStandInTimer();
  }

  /** Nothing is wanted any more; the files stay open for the next request. */
  hide() {
    this.uncover();
    this.latest = null;
    window.clearTimeout(this.stillTimer);
    this.cancelJob();
  }

  /** Closes the files that are not being read right now, so that the player has the drive to itself. */
  closeIdleFiles() {
    const readingId = this.job?.target.clipId;
    this.clips.filter((clip) => clip.clipId !== readingId).forEach((clip) => this.dropClip(clip));
  }

  /** Closes all files. */
  release() {
    this.hide();
    this.clips.forEach((clip) => this.closeClip(clip));
    this.clips = [];
    this.quickImages.clear();
    this.broken.clear();
  }

  private onHeldStill = () => {
    if (this.job && this.latest && this.job.target.clipId !== this.latest.clipId) this.jumpToNewest();
  };

  private jumpToNewest() {
    this.cancelJob();
    this.startNewest(true);
  }

  private cancelJob() {
    window.clearTimeout(this.lagTimer);
    const job = this.job;
    this.job = null;
    job?.stop();
  }

  private startNewest(isJump = false) {
    const target = this.latest;
    if (!target || this.job || this.broken.has(target.clipId)) return;
    const job: Job = { target, isJump, stop: () => {} };
    this.job = job;
    this.watchLag(job);
    if (target.isPhoto) this.decodePhoto(job);
    else this.decodeVideo(job);
  }

  private watchLag(job: Job) {
    window.clearTimeout(this.lagTimer);
    const { maxLagMs, maxJumpLagMs } = this.timing;
    const maxLag = job.isJump ? maxJumpLagMs : maxLagMs;
    const check = () => {
      if (this.job !== job) return;
      // Still wanted when the pointer has not moved since: then it only needs more time.
      if (this.latest !== job.target) this.jumpToNewest();
      else this.lagTimer = window.setTimeout(check, 50);
    };
    this.lagTimer = window.setTimeout(check, Math.max(0, job.target.at + maxLag - performance.now()));
  }

  private finish(job: Job, draw: (() => void) | null) {
    if (this.job !== job) return;
    window.clearTimeout(this.lagTimer);
    this.job = null;
    if (draw) {
      // Never step back from a clip further along that already has its quick picture on screen.
      const isStepBack =
        this.shown !== null && this.shown.clipId !== job.target.clipId && this.shown.at > job.target.at;
      if (!isStepBack) {
        draw();
        this.sharpClipId = job.target.clipId;
        this.shown = job.target;
        this.stopStandInTimer();
      }
    } else {
      this.broken.add(job.target.clipId);
      this.onUnreadable?.(job.target.clipId);
    }
    if (this.latest) this.showQuickPictureWhenDue();
    if (this.latest !== job.target) this.startNewest();
  }

  private decodePhoto(job: Job) {
    const url = openMediaUrl(job.target.file);
    if (!url) return this.finish(job, null);
    const img = new Image();
    applyMediaCorsForUrl(img, url);
    job.stop = () => {
      img.onload = img.onerror = null;
      img.src = "";
      revokePlayableMediaUrl(url);
    };
    img.onload = () => {
      this.finish(job, () => this.draw(img, img.naturalWidth, img.naturalHeight, job.target.rotation));
      revokePlayableMediaUrl(url);
    };
    img.onerror = () => {
      this.finish(job, null);
      revokePlayableMediaUrl(url);
    };
    img.src = url;
  }

  private decodeVideo(job: Job) {
    const clip = this.openClip(job.target);
    if (!clip) return this.finish(job, null);
    const { el } = clip;

    const seek = () => {
      // The pointer may have moved on within this clip while the file was being opened.
      if (this.latest && this.latest.clipId === clip.clipId && this.latest !== job.target) {
        job.target = this.latest;
        this.watchLag(job);
      }
      const end = Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.05) : job.target.sec;
      el.currentTime = Math.min(end, Math.max(0, job.target.sec));
    };
    const onReady = () => {
      if (el.seeking || el.readyState < 2) return;
      stopListening();
      this.finish(job, () => this.draw(el, el.videoWidth, el.videoHeight, job.target.rotation));
    };
    const onError = () => {
      stopListening();
      this.dropClip(clip);
      this.finish(job, null);
    };
    const stopListening = () => {
      el.removeEventListener("loadedmetadata", seek);
      el.removeEventListener("seeked", onReady);
      el.removeEventListener("canplay", onReady);
      el.removeEventListener("error", onError);
    };
    job.stop = () => {
      stopListening();
      // A file that is still opening would keep the drive busy for a picture nobody waits for.
      if (el.readyState < 1 && this.latest?.clipId !== clip.clipId) this.dropClip(clip);
    };
    el.addEventListener("seeked", onReady);
    el.addEventListener("error", onError);
    if (el.readyState >= 1) {
      el.addEventListener("canplay", onReady);
      seek();
    } else {
      el.addEventListener("loadedmetadata", () => el.addEventListener("canplay", onReady), { once: true });
      el.addEventListener("loadedmetadata", seek);
    }
  }

  private openClip(target: TimedTarget): OpenClip | null {
    const open = this.clips.find((c) => c.clipId === target.clipId);
    if (open) {
      open.usedAt = target.at;
      return open;
    }
    const url = openMediaUrl(target.file);
    if (!url) return null;
    if (this.clips.length >= MAX_OPEN_CLIPS) {
      this.dropClip(this.clips.reduce((a, b) => (a.usedAt <= b.usedAt ? a : b)));
    }
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    applyMediaCorsForUrl(el, url);
    el.src = url;
    const clip = { clipId: target.clipId, url, el, usedAt: target.at };
    this.clips.push(clip);
    return clip;
  }

  private dropClip(clip: OpenClip) {
    this.clips = this.clips.filter((c) => c !== clip);
    this.closeClip(clip);
  }

  private closeClip({ el, url }: OpenClip) {
    el.removeAttribute("src");
    el.load();
    revokePlayableMediaUrl(url);
  }

  private stopStandInTimer() {
    window.clearTimeout(this.standInTimer);
    this.standInTimer = 0;
  }

  /** The last picture may stay a while, in the hope that a sharp one comes in time. */
  private showQuickPictureWhenDue() {
    const target = this.latest;
    if (!target || this.sharpClipId === target.clipId) return;
    const { standInDelayMs } = this.timing;
    const isAlreadyStandIn = this.shown !== null && this.sharpClipId === null && this.shown.clipId === target.clipId;
    if (standInDelayMs === 0 || !this.visible || isAlreadyStandIn || this.broken.has(target.clipId)) {
      this.showQuickPicture(target);
      return;
    }
    if (this.standInTimer || standInDelayMs === Infinity) return;
    this.standInTimer = window.setTimeout(() => {
      this.standInTimer = 0;
      if (this.latest) this.showQuickPicture(this.latest);
    }, standInDelayMs);
  }

  /** Until the sharp picture is there: the nearest filmstrip picture, or else the thumbnail. */
  private showQuickPicture(target: TimedTarget) {
    const url = target.filmstripUrl || target.thumbnailUrl;
    if (!url || this.sharpClipId === target.clipId) return;
    const cached = this.quickImages.get(url);
    if (cached) {
      if (cached.complete && cached.naturalWidth > 0) this.drawQuick(cached, target);
      return;
    }
    const img = new Image();
    this.quickImages.set(url, img);
    if (this.quickImages.size > MAX_QUICK_IMAGES) {
      this.quickImages.delete(this.quickImages.keys().next().value!);
    }
    img.onload = () => {
      const now = this.latest;
      if (now && now.clipId === target.clipId && this.sharpClipId !== target.clipId) this.drawQuick(img, now);
    };
    img.src = url;
  }

  private drawQuick(img: HTMLImageElement, target: TimedTarget) {
    const meta = target.filmstripUrl ? filmstripMetaByUrl.get(target.filmstripUrl) : null;
    if (target.filmstripUrl && !meta) return;
    const frames = meta?.frames ?? 1;
    const width = img.naturalWidth / frames;
    const index = Math.min(frames - 1, Math.max(0, Math.floor(target.fraction * frames)));
    this.draw(img, width, img.naturalHeight, target.rotation, index * width);
    this.sharpClipId = null;
    this.shown = target;
  }

  private draw(source: CanvasImageSource, w: number, h: number, rotation: number, sourceX = 0) {
    const { canvas, layer } = this;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !layer || !ctx || !w || !h) return;
    // Never more pixels than the screen can show: that keeps 4K and larger photos quick.
    const dpr = window.devicePixelRatio || 1;
    const fit = Math.max((layer.clientWidth * dpr) / w, (layer.clientHeight * dpr) / h);
    const scale = sourceX > 0 || w < 640 ? 1 : Math.min(1, fit || 1);
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.drawImage(source, sourceX, 0, w, h, 0, 0, cw, ch);
    canvas.style.rotate = rotation ? `${rotation}deg` : "";
    this.version += 1;
    canvas.dataset.version = String(this.version);
    this.visible = true;
    layer.style.visibility = "visible";
  }
}
