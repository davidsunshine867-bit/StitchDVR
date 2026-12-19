import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import {
  Activity,
  X,
  HardDrive,
  FileVideo,
  Image as ImageIcon,
  FolderOpen,
  Clock,
  Zap,
  Gauge,
  Cpu,
  Layers,
  Maximize2,
  Minimize2,
  CheckCircle2,
  Film,
} from 'lucide-react';
import { formatBytes, isPhoto, getPlayableFile, createPlayableMediaUrl, revokePlayableMediaUrl, applyMediaCorsForUrl, isNativeTauriFile, thumbnailCache } from '../utils';
import { VideoFile } from '../types';
import { useAppVersion } from '../config/version';

// Helper to calculate clean, nice integer step values for chart Y-axes (e.g. 5, 10, 15, 20, 25, 50, 100, 125, 150, 200, 250, 300)
export function calculateNiceIntegerTicks(rawMax: number): { niceMax: number; ticks: number[] } {
  if (rawMax <= 0) {
    return { niceMax: 10, ticks: [0, 2, 4, 6, 8, 10] };
  }

  // Allowed base step increments that make clean, easy-to-read tick marks
  const allowedSteps = [1, 2, 5, 10, 15, 20, 25, 50, 75, 100, 125, 150, 200, 225, 250, 275, 300, 400, 500, 750, 1000];

  let bestStep = 10;
  let bestIntervals = 4;
  let minNiceMax = Infinity;

  // Compute magnitude for large numbers
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(rawMax)) - 2));

  for (const intervals of [4, 5]) {
    for (const baseStep of allowedSteps) {
      const step = baseStep * mag;
      const niceMax = step * intervals;
      if (niceMax >= rawMax && niceMax < minNiceMax) {
        minNiceMax = niceMax;
        bestStep = step;
        bestIntervals = intervals;
      }
    }
  }

  if (minNiceMax === Infinity) {
    bestStep = Math.ceil(rawMax / 4);
    bestIntervals = 4;
    minNiceMax = bestStep * 4;
  }

  const ticks: number[] = [];
  for (let i = 0; i <= bestIntervals; i++) {
    ticks.push(Math.round(i * bestStep));
  }

  return { niceMax: ticks[ticks.length - 1], ticks };
}

export function calculateDataByteTicks(rawBytes: number): {
  niceMaxBytes: number;
  ticks: { valInUnit: number; yRatio: number; label: string }[];
} {
  const GB = 1024 * 1024 * 1024;
  const MB = 1024 * 1024;
  const KB = 1024;

  if (rawBytes <= 0) {
    return {
      niceMaxBytes: 100 * MB,
      ticks: [
        { valInUnit: 0, yRatio: 0, label: '0 Bytes' },
        { valInUnit: 25, yRatio: 0.25, label: '25 MB' },
        { valInUnit: 50, yRatio: 0.5, label: '50 MB' },
        { valInUnit: 75, yRatio: 0.75, label: '75 MB' },
        { valInUnit: 100, yRatio: 1.0, label: '100 MB' },
      ],
    };
  }

  let unitStr = 'Bytes';
  let unitDivisor = 1;

  if (rawBytes >= GB) {
    unitStr = 'GB';
    unitDivisor = GB;
  } else if (rawBytes >= MB) {
    unitStr = 'MB';
    unitDivisor = MB;
  } else if (rawBytes >= KB) {
    unitStr = 'KB';
    unitDivisor = KB;
  }

  const rawUnitVal = rawBytes / unitDivisor;
  const { niceMax: niceMaxUnit, ticks: unitTicks } = calculateNiceIntegerTicks(rawUnitVal);

  const niceMaxBytes = niceMaxUnit * unitDivisor;
  const ticks = unitTicks.map((val) => ({
    valInUnit: val,
    yRatio: niceMaxUnit > 0 ? val / niceMaxUnit : 0,
    label: val === 0 ? '0 Bytes' : `${val} ${unitStr}`,
  }));

  return { niceMaxBytes, ticks };
}

export interface ScanTelemetrySample {
  timeSec: number;
  files: number;
  bytes: number;
  filesRate: number; // files/sec
  bytesRate: number; // bytes/sec
}

interface ScanGeekMetricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMinimizeScan?: () => void;
  onCancelScan?: () => void;
  autoCloseLoading?: boolean;
  onToggleAutoClose?: (checked: boolean) => void;
  scannedFolders: number;
  totalFolders: number;
  scannedFiles: number;
  scannedVideos: number;
  scannedPhotos: number;
  scannedBytes: number;
  scanStartTime: number | null;
  currentScanDir: string;
  currentFile: string;
  progressPercent: number;
  estimateText: string;
  timeSeriesData: ScanTelemetrySample[];
  albumName?: string;
  scannedMedia?: VideoFile[];
}

const MINI_TIMELINE_SLOTS = 24;

interface FlyingThumbnailParticle {
  flyId: string;
  item: VideoFile;
  isPic: boolean;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  slotIdx: number;
}

export default function ScanGeekMetricsModal({
  isOpen,
  onClose,
  onMinimizeScan,
  onCancelScan,
  autoCloseLoading = false,
  onToggleAutoClose,
  scannedFolders,
  totalFolders,
  scannedFiles,
  scannedVideos,
  scannedPhotos,
  scannedBytes,
  scanStartTime,
  currentScanDir,
  currentFile,
  progressPercent,
  estimateText,
  timeSeriesData,
  albumName,
  scannedMedia = [],
}: ScanGeekMetricsModalProps) {
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseChartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastCanvasDimRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 0 });
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const [chartSize, setChartSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [modalWidth, setModalWidth] = useState(() => {
    if (typeof window !== 'undefined') {
      return Math.min(1280, Math.max(1020, Math.round(window.innerWidth * 0.95)));
    }
    return 1160;
  });
  const [modalHeight, setModalHeight] = useState(() => {
    if (typeof window !== 'undefined') {
      return Math.min(1080, Math.max(900, Math.round(window.innerHeight * 0.94)));
    }
    return 940;
  });

  const [hoverData, setHoverData] = useState<{
    timeSec: number;
    files: number;
    bytes: number;
    x: number;
    y: number;
  } | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);

  // Precision 1:1 mouse drag resizing anchored to mouse cursor
  const handleGripMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const modalEl = modalRef.current;
    if (!modalEl) return;
    const rect = modalEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = rect.width;
    const startH = rect.height;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      setModalWidth(Math.max(520, Math.min(window.innerWidth - 16, startW + deltaX)));
      setModalHeight(Math.max(420, Math.min(window.innerHeight - 16, startH + deltaY)));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // ResizeObserver for canvas auto-resizing
  useEffect(() => {
    if (!isOpen || !chartContainerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          setChartSize({
            width: entry.contentRect.width,
            height: entry.contentRect.height,
          });
        }
      }
    });
    observer.observe(chartContainerRef.current);
    return () => observer.disconnect();
  }, [isOpen]);

  // Elapsed time & Completion status
  const [now, setNow] = useState(Date.now());
  const isComplete = progressPercent >= 100 || (scannedFolders >= totalFolders && totalFolders > 0 && totalFolders > 1);
  const finalElapsedRef = useRef<number | null>(null);
  const prevScanStartRef = useRef<number | null>(null);
  const prevAlbumRef = useRef<string | undefined>(undefined);

  // Live mini-timeline & flying thumbnail state
  const mediaContainerRef = useRef<HTMLDivElement>(null);
  const videosCardRef = useRef<HTMLDivElement>(null);
  const photosCardRef = useRef<HTMLDivElement>(null);
  const timelineTrackRef = useRef<HTMLDivElement>(null);

  const [microThumbs, setMicroThumbs] = useState<Record<string, string>>({});
  const microThumbMapRef = useRef<Map<string, string>>(new Map());
  const inFlightMicroRef = useRef<Set<string>>(new Set());
  const thumbWaitQueueRef = useRef<VideoFile[]>([]);
  const activeVideoDecodesRef = useRef(0);
  const activePhotoDecodesRef = useRef(0);
  const isMountedRef = useRef(true);

  const seenMediaIdsRef = useRef<Set<string>>(new Set());
  const flyQueueRef = useRef<VideoFile[]>([]);
  const [activeFlyers, setActiveFlyers] = useState<FlyingThumbnailParticle[]>([]);
  const [landedPulseSlots, setLandedPulseSlots] = useState<Record<number, number>>({});
  const [hoveredSlotIdx, setHoveredSlotIdx] = useState<number | null>(null);
  const flyerTimersRef = useRef<number[]>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      flyerTimersRef.current.forEach((t) => window.clearTimeout(t));
      flyerTimersRef.current = [];
    };
  }, []);

  // Reset metrics & live timeline state when scan restarts or modal closes
  useEffect(() => {
    if (prevScanStartRef.current !== scanStartTime || prevAlbumRef.current !== albumName) {
      prevScanStartRef.current = scanStartTime;
      prevAlbumRef.current = albumName;
      finalElapsedRef.current = null;
      setHoverData(null);
      seenMediaIdsRef.current.clear();
      flyQueueRef.current = [];
      thumbWaitQueueRef.current = [];
      inFlightMicroRef.current.clear();
      microThumbMapRef.current.clear();
      setMicroThumbs({});
      setActiveFlyers([]);
      setLandedPulseSlots({});
      setHoveredSlotIdx(null);
      flyerTimersRef.current.forEach((t) => window.clearTimeout(t));
      flyerTimersRef.current = [];
    }
  }, [scanStartTime, albumName]);

  useEffect(() => {
    if (!isOpen) {
      finalElapsedRef.current = null;
      setHoverData(null);
      setActiveFlyers([]);
      flyQueueRef.current = [];
      setHoveredSlotIdx(null);
      flyerTimersRef.current.forEach((t) => window.clearTimeout(t));
      flyerTimersRef.current = [];
      return;
    }
    if (isComplete) return;
    finalElapsedRef.current = null;
    const interval = setInterval(() => setNow(Date.now()), 150);
    return () => clearInterval(interval);
  }, [isOpen, isComplete, scanStartTime]);

  const recordMicroThumb = useCallback((id: string, url: string) => {
    if (!url || !isMountedRef.current) return;
    if (microThumbMapRef.current.size > 220) {
      const oldestKey = microThumbMapRef.current.keys().next().value;
      if (oldestKey) microThumbMapRef.current.delete(oldestKey);
    }
    microThumbMapRef.current.set(id, url);
    setMicroThumbs((prev) => (prev[id] === url ? prev : { ...prev, [id]: url }));
  }, []);

  const pumpMicroThumbQueue = useCallback(() => {
    if (!isOpen || !isMountedRef.current) return;

    while (thumbWaitQueueRef.current.length > 0) {
      const nextIdx = thumbWaitQueueRef.current.findIndex((item) => {
        const isPic = isPhoto(item.file as any);
        return isPic ? activePhotoDecodesRef.current < 4 : activeVideoDecodesRef.current < 2;
      });
      if (nextIdx === -1) break;

      const [item] = thumbWaitQueueRef.current.splice(nextIdx, 1);
      if (!item || !item.file) continue;
      if (microThumbMapRef.current.has(item.id)) {
        inFlightMicroRef.current.delete(item.id);
        continue;
      }

      const cached = thumbnailCache.get(item.id);
      if (cached && cached !== 'error' && cached.length > 20) {
        inFlightMicroRef.current.delete(item.id);
        recordMicroThumb(item.id, cached);
        continue;
      }

      const isPic = isPhoto(item.file as any);
      if (isPic) {
        activePhotoDecodesRef.current += 1;
        const finishPhoto = (url: string) => {
          activePhotoDecodesRef.current = Math.max(0, activePhotoDecodesRef.current - 1);
          inFlightMicroRef.current.delete(item.id);
          if (url) recordMicroThumb(item.id, url);
          pumpMicroThumbQueue();
        };

        const decodePhotoViaImage = () => {
          const objUrl = createPlayableMediaUrl(item.file);
          if (!objUrl) {
            finishPhoto('');
            return;
          }
          const img = new Image();
          applyMediaCorsForUrl(img, objUrl);
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = 96;
              canvas.height = Math.max(48, Math.round((img.height / Math.max(1, img.width)) * 96));
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                revokePlayableMediaUrl(objUrl);
                finishPhoto(canvas.toDataURL('image/jpeg', 0.68));
              } else {
                revokePlayableMediaUrl(objUrl);
                finishPhoto('');
              }
            } catch {
              revokePlayableMediaUrl(objUrl);
              finishPhoto('');
            }
          };
          img.onerror = () => {
            revokePlayableMediaUrl(objUrl);
            finishPhoto('');
          };
          img.src = objUrl;
        };

        if (typeof createImageBitmap === 'function' && !isNativeTauriFile(item.file)) {
          createImageBitmap(item.file, { resizeWidth: 96, resizeQuality: 'low' } as any)
            .then((bmp) => {
              const w = Math.max(24, bmp.width);
              const h = Math.max(18, bmp.height);
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(bmp, 0, 0, w, h);
                bmp.close();
                finishPhoto(canvas.toDataURL('image/jpeg', 0.68));
              } else {
                bmp.close();
                finishPhoto('');
              }
            })
            .catch(() => decodePhotoViaImage());
        } else {
          decodePhotoViaImage();
        }
      } else {
        const objUrl = createPlayableMediaUrl(item.file) || '';
        if (!objUrl) {
          inFlightMicroRef.current.delete(item.id);
          continue;
        }
        activeVideoDecodesRef.current += 1;
        let settled = false;
        const vid = document.createElement('video');
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'metadata';
        applyMediaCorsForUrl(vid, objUrl);

        const cleanupVid = (capturedUrl: string) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          vid.onloadeddata = null;
          vid.onseeked = null;
          vid.onerror = null;
          try {
            vid.removeAttribute('src');
            vid.load();
          } catch {}
          if (objUrl) revokePlayableMediaUrl(objUrl);
          activeVideoDecodesRef.current = Math.max(0, activeVideoDecodesRef.current - 1);
          inFlightMicroRef.current.delete(item.id);
          if (capturedUrl) recordMicroThumb(item.id, capturedUrl);
          pumpMicroThumbQueue();
        };

        const timer = window.setTimeout(() => cleanupVid(''), 1600);

        const grabFrame = () => {
          if (settled) return;
          try {
            const vw = vid.videoWidth || 96;
            const vh = vid.videoHeight || 54;
            const canvas = document.createElement('canvas');
            canvas.width = 96;
            canvas.height = Math.max(40, Math.round((vh / vw) * 96));
            const ctx = canvas.getContext('2d');
            if (ctx && vw > 0) {
              ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
              cleanupVid(canvas.toDataURL('image/jpeg', 0.65));
              return;
            }
          } catch {}
          cleanupVid('');
        };

        vid.onloadeddata = () => {
          if (settled) return;
          const dur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 2;
          const targetSeek = dur > 0.6 ? Math.min(0.4, dur * 0.15) : 0.05;
          if (Math.abs(vid.currentTime - targetSeek) < 0.08 && vid.readyState >= 2) {
            grabFrame();
          } else {
            try {
              vid.currentTime = targetSeek;
            } catch {
              grabFrame();
            }
          }
        };
        vid.onseeked = grabFrame;
        vid.onerror = () => cleanupVid('');
        vid.src = objUrl;
      }
    }
  }, [isOpen, recordMicroThumb]);

  const enqueueMicroThumb = useCallback((item: VideoFile, front: boolean = false) => {
    if (!item || !item.id || !item.file) return;
    if (microThumbMapRef.current.has(item.id) || inFlightMicroRef.current.has(item.id)) return;
    const cached = thumbnailCache.get(item.id);
    if (cached && cached !== 'error' && cached.length > 20) {
      recordMicroThumb(item.id, cached);
      return;
    }
    if (thumbWaitQueueRef.current.length > 60) {
      if (!front) return;
      thumbWaitQueueRef.current.pop();
    }
    inFlightMicroRef.current.add(item.id);
    if (front) thumbWaitQueueRef.current.unshift(item);
    else thumbWaitQueueRef.current.push(item);
    pumpMicroThumbQueue();
  }, [pumpMicroThumbQueue, recordMicroThumb]);

  // Build chronological mini-timeline slots from scanned media using bounded O(1) sampling
  // (never scans 100k+ items synchronously on the main thread during scanning).
  const timelineData = useMemo(() => {
    if (!scannedMedia || scannedMedia.length === 0) {
      return {
        minTime: 0,
        maxTime: 0,
        span: 0,
        slots: Array.from({ length: MINI_TIMELINE_SLOTS }, () => null as null | {
          slotIdx: number;
          rep: VideoFile;
          count: number;
          videoCount: number;
          photoCount: number;
        }),
        occupiedCount: 0,
      };
    }

    const totalLen = scannedMedia.length;
    const MAX_SAMPLE = 600;
    const stride = totalLen > MAX_SAMPLE ? totalLen / MAX_SAMPLE : 1;
    const sampleCount = totalLen > MAX_SAMPLE ? MAX_SAMPLE : totalLen;

    let minTime = Infinity;
    let maxTime = -Infinity;
    for (let s = 0; s < sampleCount; s++) {
      const idx = Math.min(totalLen - 1, Math.floor(s * stride));
      const t = scannedMedia[idx].startTime;
      if (t < minTime) minTime = t;
      if (t > maxTime) maxTime = t;
    }
    if (!isFinite(minTime) || !isFinite(maxTime)) {
      minTime = Date.now();
      maxTime = minTime;
    }
    const span = Math.max(0, maxTime - minTime);

    const slots: (null | {
      slotIdx: number;
      rep: VideoFile;
      count: number;
      videoCount: number;
      photoCount: number;
    })[] = Array.from({ length: MINI_TIMELINE_SLOTS }, () => null);

    const scaleWeight = totalLen / sampleCount;
    for (let s = 0; s < sampleCount; s++) {
      const idx = Math.min(totalLen - 1, Math.floor(s * stride));
      const item = scannedMedia[idx];
      const isPic = isPhoto(item.file as any);
      const ratio = span > 0
        ? (item.startTime - minTime) / span
        : (sampleCount > 1 ? s / (sampleCount - 1) : 0.5);
      const slotIdx = Math.max(0, Math.min(MINI_TIMELINE_SLOTS - 1, Math.floor(ratio * MINI_TIMELINE_SLOTS * 0.9999)));
      const existing = slots[slotIdx];
      if (!existing) {
        slots[slotIdx] = {
          slotIdx,
          rep: item,
          count: Math.max(1, Math.round(scaleWeight)),
          videoCount: isPic ? 0 : Math.max(1, Math.round(scaleWeight)),
          photoCount: isPic ? Math.max(1, Math.round(scaleWeight)) : 0,
        };
      } else {
        const w = Math.max(1, Math.round(scaleWeight));
        existing.count += w;
        if (isPic) existing.photoCount += w;
        else existing.videoCount += w;
        const existingHasThumb = microThumbMapRef.current.has(existing.rep.id) || thumbnailCache.has(existing.rep.id);
        const currHasThumb = microThumbMapRef.current.has(item.id) || thumbnailCache.has(item.id);
        if (!existingHasThumb && currHasThumb) {
          existing.rep = item;
        }
      }
    }

    let occupiedCount = 0;
    for (let s = 0; s < slots.length; s++) {
      if (slots[s]) occupiedCount++;
    }

    return { minTime, maxTime, span, slots, occupiedCount };
  }, [scannedMedia]);

  // Decode micro-thumbnails for populated timeline slots
  useEffect(() => {
    if (!isOpen || timelineData.occupiedCount === 0) return;
    for (const slot of timelineData.slots) {
      if (slot && slot.rep) {
        enqueueMicroThumb(slot.rep, false);
      }
    }
  }, [isOpen, timelineData, enqueueMicroThumb]);

  // Enqueue representative newly discovered videos & photos to fly from Videos/Photos cards onto the mini-timeline
  useEffect(() => {
    if (!isOpen || isComplete || !scannedMedia || scannedMedia.length === 0) return;

    const unseenVideos: VideoFile[] = [];
    const unseenPhotos: VideoFile[] = [];

    const totalLen = scannedMedia.length;
    const MAX_INSPECT = 120;
    const stride = totalLen > MAX_INSPECT ? totalLen / MAX_INSPECT : 1;
    const inspectCount = totalLen > MAX_INSPECT ? MAX_INSPECT : totalLen;

    if (seenMediaIdsRef.current.size > 1500) {
      seenMediaIdsRef.current.clear();
    }

    for (let s = 0; s < inspectCount; s++) {
      const idx = Math.min(totalLen - 1, Math.floor(s * stride));
      const item = scannedMedia[idx];
      if (!seenMediaIdsRef.current.has(item.id)) {
        seenMediaIdsRef.current.add(item.id);
        if (isPhoto(item.file as any)) unseenPhotos.push(item);
        else unseenVideos.push(item);
      }
    }

    const pickSpread = (arr: VideoFile[], maxCount: number) => {
      if (arr.length <= maxCount) return arr;
      const picks: VideoFile[] = [];
      for (let k = 0; k < maxCount; k++) {
        const idx = Math.floor((k / maxCount) * arr.length);
        picks.push(arr[idx]);
      }
      return picks;
    };

    const chosenVideos = pickSpread(unseenVideos, 4);
    const chosenPhotos = pickSpread(unseenPhotos, 4);

    // Interleave videos & photos so both cards animate harmoniously
    const interleaved: VideoFile[] = [];
    const maxLen = Math.max(chosenVideos.length, chosenPhotos.length);
    for (let k = 0; k < maxLen; k++) {
      if (k < chosenVideos.length) interleaved.push(chosenVideos[k]);
      if (k < chosenPhotos.length) interleaved.push(chosenPhotos[k]);
    }

    for (const item of interleaved) {
      if (flyQueueRef.current.length >= 28) {
        flyQueueRef.current.shift();
      }
      flyQueueRef.current.push(item);
      enqueueMicroThumb(item, true);
    }
  }, [isOpen, isComplete, scannedMedia, enqueueMicroThumb]);

  // Dispatcher: launches queued thumbnails smoothly from Videos / Photos cards down into timeline slots
  const timelineMetaRef = useRef({ minTime: 0, span: 0, count: 0 });
  useEffect(() => {
    timelineMetaRef.current = {
      minTime: timelineData.minTime,
      span: timelineData.span,
      count: scannedMedia.length,
    };
  }, [timelineData.minTime, timelineData.span, scannedMedia.length]);

  useEffect(() => {
    if (!isOpen) return;

    const launchTick = () => {
      if (!isMountedRef.current || flyQueueRef.current.length === 0) return;
      const container = mediaContainerRef.current;
      const track = timelineTrackRef.current;
      if (!container || !track) return;

      const item = flyQueueRef.current.shift();
      if (!item) return;

      const isPic = isPhoto(item.file as any);
      const sourceEl = isPic ? photosCardRef.current : videosCardRef.current;
      if (!sourceEl) return;

      const contRect = container.getBoundingClientRect();
      const srcRect = sourceEl.getBoundingClientRect();
      const trackRect = track.getBoundingClientRect();
      if (contRect.width === 0 || trackRect.width === 0) return;

      const { minTime, span } = timelineMetaRef.current;
      const ratio = span > 0
        ? Math.max(0.02, Math.min(0.98, (item.startTime - minTime) / span))
        : 0.15 + Math.random() * 0.7;
      const slotIdx = Math.max(0, Math.min(MINI_TIMELINE_SLOTS - 1, Math.floor(ratio * MINI_TIMELINE_SLOTS * 0.9999)));

      const jitterX = (Math.random() - 0.5) * Math.min(36, srcRect.width * 0.28);
      const jitterY = (Math.random() - 0.5) * 10;
      const startX = srcRect.left - contRect.left + srcRect.width * 0.5 + jitterX;
      const startY = srcRect.top - contRect.top + srcRect.height * 0.62 + jitterY;

      const slotCenterX = ((slotIdx + 0.5) / MINI_TIMELINE_SLOTS) * trackRect.width;
      const endX = trackRect.left - contRect.left + slotCenterX;
      const endY = trackRect.top - contRect.top + trackRect.height * 0.5;

      const flyId = `${item.id}_${performance.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const particle: FlyingThumbnailParticle = {
        flyId,
        item,
        isPic,
        startX,
        startY,
        dx: endX - startX,
        dy: endY - startY,
        slotIdx,
      };

      setActiveFlyers((prev) => [...prev.slice(-13), particle]);

      const tPulse = window.setTimeout(() => {
        if (!isMountedRef.current) return;
        setLandedPulseSlots((prev) => ({ ...prev, [slotIdx]: Date.now() }));
      }, 650);

      const tClean = window.setTimeout(() => {
        if (!isMountedRef.current) return;
        setActiveFlyers((prev) => prev.filter((p) => p.flyId !== flyId));
      }, 760);

      flyerTimersRef.current.push(tPulse, tClean);
    };

    const interval = window.setInterval(launchTick, 75);
    return () => window.clearInterval(interval);
  }, [isOpen]);

  const elapsedSec = useMemo(() => {
    if (!scanStartTime) return 0.1;
    return Math.max(0.1, (now - scanStartTime) / 1000);
  }, [scanStartTime, now]);

  if (isComplete && finalElapsedRef.current === null) {
    finalElapsedRef.current = elapsedSec;
  }

  const activeElapsedSec = isComplete && finalElapsedRef.current !== null ? finalElapsedRef.current : elapsedSec;

  const formatElapsedText = (sec: number) => {
    const totalS = Math.round(sec);
    const m = Math.floor(totalS / 60);
    const s = totalS % 60;
    if (m > 0) return `${m}m${s}s`;
    return `${s}s`;
  };

  // Rates (frozen on completion)
  const avgFilesPerSec = useMemo(() => {
    return Math.round((scannedFiles / activeElapsedSec) * 10) / 10;
  }, [scannedFiles, activeElapsedSec]);

  const avgBytesPerSec = useMemo(() => {
    return scannedBytes / activeElapsedSec;
  }, [scannedBytes, activeElapsedSec]);

  const avgFoldersPerSec = useMemo(() => {
    return Math.round((scannedFolders / activeElapsedSec) * 10) / 10;
  }, [scannedFolders, activeElapsedSec]);

  const peakFilesRate = useMemo(() => {
    if (timeSeriesData.length === 0) return avgFilesPerSec;
    return Math.max(...timeSeriesData.map((d) => d.filesRate), avgFilesPerSec);
  }, [timeSeriesData, avgFilesPerSec]);

  const peakBytesRate = useMemo(() => {
    if (timeSeriesData.length === 0) return avgBytesPerSec;
    return Math.max(...timeSeriesData.map((d) => d.bytesRate), avgBytesPerSec);
  }, [timeSeriesData, avgBytesPerSec]);

  // Cached base chart geometry for instant hover redraws
  const chartGeomRef = useRef<{
    width: number;
    height: number;
    dpr: number;
    padLeft: number;
    padTop: number;
    plotWidth: number;
    plotHeight: number;
    maxFiles: number;
    maxBytes: number;
  } | null>(null);

  // Dual-Y Axis Base Graph rendering (only runs when data or size changes, NOT on hover)
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (!baseChartCanvasRef.current) {
      baseChartCanvasRef.current = document.createElement('canvas');
    }
    const baseCanvas = baseChartCanvasRef.current;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (baseCanvas.width !== targetW || baseCanvas.height !== targetH) {
      baseCanvas.width = targetW;
      baseCanvas.height = targetH;
    }
    const ctx = baseCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Padding for dual Y-axes
    const padLeft = 68;
    const padRight = 92;
    const padTop = 25;
    const padBottom = 35;
    const plotWidth = width - padLeft - padRight;
    const plotHeight = height - padTop - padBottom;

    ctx.clearRect(0, 0, width, height);

    // Prepare clean, sanitized data points strictly ascending in timeSec
    const cleanSeries: ScanTelemetrySample[] = [];
    let lastTime = 0;
    for (const sample of timeSeriesData) {
      if (
        sample &&
        typeof sample.timeSec === 'number' &&
        !isNaN(sample.timeSec) &&
        sample.timeSec >= 0 &&
        sample.timeSec >= lastTime &&
        sample.timeSec <= activeElapsedSec + 2
      ) {
        cleanSeries.push(sample);
        lastTime = sample.timeSec;
      }
    }

    const dataPoints: ScanTelemetrySample[] = [
      { timeSec: 0, files: 0, bytes: 0, filesRate: 0, bytesRate: 0 },
      ...cleanSeries,
    ];

    const lastPt = dataPoints[dataPoints.length - 1];
    if (
      !lastPt ||
      lastPt.timeSec < activeElapsedSec ||
      lastPt.files !== scannedFiles ||
      lastPt.bytes !== scannedBytes
    ) {
      dataPoints.push({
        timeSec: Math.max(lastTime, activeElapsedSec),
        files: scannedFiles,
        bytes: scannedBytes,
        filesRate: avgFilesPerSec,
        bytesRate: avgBytesPerSec,
      });
    }

    const rawMaxTime = Math.max(10, activeElapsedSec, ...dataPoints.map((d) => d.timeSec));
    const rawMaxFiles = Math.max(10, scannedFiles, ...dataPoints.map((d) => d.files));
    const rawMaxBytes = Math.max(1024 * 1024, scannedBytes, ...dataPoints.map((d) => d.bytes));

    const filesAxis = calculateNiceIntegerTicks(rawMaxFiles);
    const bytesAxis = calculateDataByteTicks(rawMaxBytes);

    const maxTime = rawMaxTime;

    // Coordinate conversion
    const getX = (t: number) => padLeft + (t / maxTime) * plotWidth;
    const getYFiles = (f: number) => padTop + plotHeight - (filesAxis.niceMax > 0 ? (f / filesAxis.niceMax) * plotHeight : 0);
    const getYBytes = (b: number) => padTop + plotHeight - (bytesAxis.niceMaxBytes > 0 ? (b / bytesAxis.niceMaxBytes) * plotHeight : 0);

    // Draw Grid Lines (horizontal) & Left Axis Ticks (Files)
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';

    filesAxis.ticks.forEach((fVal) => {
      const y = padTop + plotHeight - (filesAxis.niceMax > 0 ? (fVal / filesAxis.niceMax) * plotHeight : 0);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotWidth, y);
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.font = '13px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(fVal.toLocaleString(), padLeft - 8, y + 4);
    });

    // Draw Right Axis Ticks (Data Bytes in Whole MB/GB Numbers)
    bytesAxis.ticks.forEach(({ yRatio, label }) => {
      const y = padTop + plotHeight - yRatio * plotHeight;
      ctx.fillStyle = '#34d399';
      ctx.font = '13px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(label, padLeft + plotWidth + 8, y + 4);
    });

    // Vertical time gridlines
    const vGridLines = 5;
    for (let i = 0; i <= vGridLines; i++) {
      const x = padLeft + (plotWidth / vGridLines) * i;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotHeight);
      ctx.stroke();

      const tVal = Math.round((maxTime / vGridLines) * i);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${tVal}s`, x, padTop + plotHeight + 18);
    }
    ctx.setLineDash([]);

    // Helper to draw smooth curves through data points
    const drawSmoothCurve = (pts: { x: number; y: number }[]) => {
      if (pts.length < 2) return;
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const midX = (p0.x + p1.x) / 2;
        const midY = (p0.y + p1.y) / 2;
        ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    };

    // 1. Shaded Underside & Glowing Curve for DATA (Emerald #34d399) - Draw first
    if (dataPoints.length > 1) {
      const bytePts = dataPoints.map((dp) => ({
        x: getX(dp.timeSec),
        y: getYBytes(dp.bytes),
      }));

      // Area Fill
      const gradBytes = ctx.createLinearGradient(0, padTop, 0, padTop + plotHeight);
      gradBytes.addColorStop(0, 'rgba(52, 211, 153, 0.38)');
      gradBytes.addColorStop(0.7, 'rgba(52, 211, 153, 0.10)');
      gradBytes.addColorStop(1, 'rgba(52, 211, 153, 0.0)');

      ctx.beginPath();
      ctx.moveTo(bytePts[0].x, padTop + plotHeight);
      ctx.lineTo(bytePts[0].x, bytePts[0].y);
      drawSmoothCurve(bytePts);
      ctx.lineTo(bytePts[bytePts.length - 1].x, padTop + plotHeight);
      ctx.closePath();
      ctx.fillStyle = gradBytes;
      ctx.fill();

      // Glowing Line
      ctx.save();
      ctx.shadowColor = 'rgba(52, 211, 153, 0.95)';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      drawSmoothCurve(bytePts);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Shaded Underside & Glowing Curve for FILES (Cyan #38bdf8) - Draw second
    if (dataPoints.length > 1) {
      const filePts = dataPoints.map((dp) => ({
        x: getX(dp.timeSec),
        y: getYFiles(dp.files),
      }));

      // Area Fill
      const gradFiles = ctx.createLinearGradient(0, padTop, 0, padTop + plotHeight);
      gradFiles.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      gradFiles.addColorStop(0.7, 'rgba(56, 189, 248, 0.12)');
      gradFiles.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

      ctx.beginPath();
      ctx.moveTo(filePts[0].x, padTop + plotHeight);
      ctx.lineTo(filePts[0].x, filePts[0].y);
      drawSmoothCurve(filePts);
      ctx.lineTo(filePts[filePts.length - 1].x, padTop + plotHeight);
      ctx.closePath();
      ctx.fillStyle = gradFiles;
      ctx.fill();

      // Glowing Line
      ctx.save();
      ctx.shadowColor = 'rgba(56, 189, 248, 1.0)';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      drawSmoothCurve(filePts);
      ctx.stroke();
      ctx.restore();
    }

    chartGeomRef.current = {
      width,
      height,
      dpr,
      padLeft,
      padTop,
      plotWidth,
      plotHeight,
      maxFiles: filesAxis.niceMax,
      maxBytes: bytesAxis.niceMaxBytes,
    };

    // Blit cached base graph onto visible canvas immediately
    const visCtx = canvas.getContext('2d');
    if (visCtx) {
      if (
        lastCanvasDimRef.current.w !== targetW ||
        lastCanvasDimRef.current.h !== targetH ||
        lastCanvasDimRef.current.dpr !== dpr
      ) {
        canvas.width = targetW;
        canvas.height = targetH;
        lastCanvasDimRef.current = { w: targetW, h: targetH, dpr };
      }
      visCtx.setTransform(1, 0, 0, 1, 0, 0);
      visCtx.clearRect(0, 0, targetW, targetH);
      visCtx.drawImage(baseCanvas, 0, 0);
    }
  }, [isOpen, timeSeriesData, activeElapsedSec, scannedFiles, scannedBytes, avgFilesPerSec, avgBytesPerSec, chartSize]);

  // Lightweight hover overlay redraw (zero gradient/shadowBlur recomputation!)
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    const baseCanvas = baseChartCanvasRef.current;
    const geom = chartGeomRef.current;
    if (!canvas || !baseCanvas || !geom) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const targetW = Math.round(geom.width * geom.dpr);
    const targetH = Math.round(geom.height * geom.dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      lastCanvasDimRef.current = { w: targetW, h: targetH, dpr: geom.dpr };
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(baseCanvas, 0, 0);

    if (hoverData) {
      ctx.setTransform(geom.dpr, 0, 0, geom.dpr, 0, 0);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hoverData.x, geom.padTop);
      ctx.lineTo(hoverData.x, geom.padTop + geom.plotHeight);
      ctx.stroke();
      ctx.restore();

      const fY = geom.padTop + geom.plotHeight - (geom.maxFiles > 0 ? (hoverData.files / geom.maxFiles) * geom.plotHeight : 0);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(hoverData.x, fY, 4.5, 0, Math.PI * 2);
      ctx.fill();

      const bY = geom.padTop + geom.plotHeight - (geom.maxBytes > 0 ? (hoverData.bytes / geom.maxBytes) * geom.plotHeight : 0);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(hoverData.x, bY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [isOpen, hoverData, timeSeriesData, activeElapsedSec, chartSize]);

  const lastHoverXRef = useRef<number>(-999);
  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const padLeft = 68;
    const padRight = 92;
    const plotWidth = rect.width - padLeft - padRight;

    if (mouseX < padLeft || mouseX > padLeft + plotWidth) {
      if (lastHoverXRef.current !== -999) {
        lastHoverXRef.current = -999;
        setHoverData(null);
      }
      return;
    }

    if (Math.abs(mouseX - lastHoverXRef.current) < 2) return;
    lastHoverXRef.current = mouseX;

    const maxTime = Math.max(10, activeElapsedSec);
    const timeAtX = ((mouseX - padLeft) / plotWidth) * maxTime;

    // Sanitize sample points for hover lookup
    const cleanSeries: ScanTelemetrySample[] = [];
    let lastTime = 0;
    for (const sample of timeSeriesData) {
      if (
        sample &&
        typeof sample.timeSec === 'number' &&
        !isNaN(sample.timeSec) &&
        sample.timeSec >= 0 &&
        sample.timeSec >= lastTime &&
        sample.timeSec <= activeElapsedSec + 2
      ) {
        cleanSeries.push(sample);
        lastTime = sample.timeSec;
      }
    }

    // Find nearest sample
    const allSamples: ScanTelemetrySample[] = [
      { timeSec: 0, files: 0, bytes: 0, filesRate: 0, bytesRate: 0 },
      ...cleanSeries,
      {
        timeSec: Math.max(lastTime, activeElapsedSec),
        files: scannedFiles,
        bytes: scannedBytes,
        filesRate: avgFilesPerSec,
        bytesRate: avgBytesPerSec,
      },
    ];

    let nearest = allSamples[0];
    let minDiff = Infinity;
    for (const s of allSamples) {
      const diff = Math.abs(s.timeSec - timeAtX);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = s;
      }
    }

    setHoverData({
      timeSec: nearest.timeSec,
      files: nearest.files,
      bytes: nearest.bytes,
      x: mouseX,
      y: e.clientY - rect.top,
    });
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/80 p-3 animate-in fade-in duration-150">
      <div
        ref={modalRef}
        className={`bg-zinc-950 border border-zinc-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col font-sans select-none animate-in zoom-in-95 duration-150 relative ${
          !isComplete ? "ds-processing-modal" : ""
        } ${isFullScreen ? "fixed inset-3 z-[150]" : ""}`}
        style={
          isFullScreen
            ? { width: 'calc(100vw - 24px)', height: 'calc(100vh - 24px)', maxWidth: 'none', maxHeight: 'none' }
            : { width: `${modalWidth}px`, height: `${modalHeight}px`, maxWidth: '97vw', maxHeight: '96vh' }
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Checkered Race Finish Ribbon (Celebratory Banner when complete) */}
        {isComplete && (
          <div
            className="h-2 w-full shrink-0 animate-in fade-in duration-300"
            style={{
              backgroundImage:
                "repeating-linear-gradient(45deg, #000 0, #000 7px, #fff 7px, #fff 14px, #10b981 14px, #10b981 21px)",
              boxShadow: "0 0 16px rgba(16, 185, 129, 0.9)",
            }}
          />
        )}

        {/* Header Bar */}
        <div data-font-group="modal_headers" className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-3 shrink-0 font-group-hover-highlight relative overflow-hidden">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.2)]">
              <Activity className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-white text-sm font-bold tracking-wide uppercase font-mono">
                  Scanning Details
                </h3>
                <span className="text-[12px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-mono font-bold">
                  {appDisplayVersion}
                </span>
              </div>
              <p className="text-[13px] text-zinc-400 font-mono">
                {albumName ? `Target: "${albumName}"` : 'Directory Indexing Progress'}
              </p>
            </div>
          </div>

          {/* Race Finish Line Flag & 100% COMPLETE Prominent Centerpiece Banner */}
          {isComplete && (
            <div className="flex items-center gap-3 px-4 py-1.5 rounded-xl bg-gradient-to-r from-emerald-950/90 via-zinc-900/95 to-emerald-950/90 border border-emerald-500/70 shadow-[0_0_24px_rgba(16,185,129,0.4)] animate-in zoom-in-95 duration-200">
              <span className="text-2xl select-none animate-bounce" title="Race Finish Line Flag">
                🏁
              </span>
              <div className="flex flex-col items-center justify-center">
                <div className="flex items-center gap-2">
                  <span className="text-emerald-300 font-mono font-black text-base tracking-widest uppercase drop-shadow-[0_0_12px_rgba(52,211,153,0.9)]">
                    100% COMPLETE
                  </span>
                </div>
                <span className="text-[10px] text-emerald-400 font-mono font-bold tracking-wider uppercase opacity-95">
                  FINISH LINE REACHED • ALL MEDIA INDEXED
                </span>
              </div>
              <span className="text-2xl select-none animate-bounce" title="Race Finish Line Flag">
                🏁
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-sm font-mono font-bold px-3 py-1 rounded-lg border flex items-center gap-1.5 ${
                isComplete
                  ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500 shadow-[0_0_14px_rgba(16,185,129,0.35)]'
                  : 'bg-blue-950/60 text-blue-400 border-blue-800/60'
              }`}
            >
              {isComplete && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              <span>{isComplete ? '100% COMPLETE' : `${progressPercent}% COMPLETE`}</span>
            </span>

            {/* Full Screen Expand Button */}
            <button
              onClick={() => setIsFullScreen(!isFullScreen)}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title={isFullScreen ? "Exit Fullscreen" : "Expand to Fullscreen"}
            >
              {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {/* Close / Minimize Button */}
            <button
              onClick={() => {
                if (!isComplete && onMinimizeScan) {
                  onMinimizeScan();
                } else {
                  onClose();
                }
              }}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors cursor-pointer"
              title={!isComplete && onMinimizeScan ? "Continue Scanning in Background" : "Close Window"}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div data-font-group="diagnostics_panel" className="p-5 space-y-4 flex-1 flex flex-col overflow-hidden font-group-hover-highlight">
          {/* Top KPI Metric Cards Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* Card 1: Data Throughput */}
            <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-xl p-3 flex flex-col justify-between shadow-sm">
              <div className="flex items-center justify-between text-zinc-400 text-sm mb-1">
                <span className="font-mono text-[12px] uppercase font-bold text-emerald-400 flex items-center gap-1">
                  <HardDrive className="w-3.5 h-3.5" />
                  Data Processed
                </span>
                <span className="text-[12px] font-mono text-zinc-500">
                  {formatBytes(avgBytesPerSec)}/s avg
                </span>
              </div>
              <div className="text-lg font-bold font-mono text-emerald-300">
                {formatBytes(scannedBytes)}
              </div>
              <div className="text-[12px] font-mono text-zinc-500 mt-1 flex justify-between">
                <span>Peak: {formatBytes(peakBytesRate)}/s</span>
                <span className="text-emerald-400/80 font-medium">Data Stream</span>
              </div>
            </div>

            {/* Card 2: Files Scanned */}
            <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-xl p-3 flex flex-col justify-between shadow-sm">
              <div className="flex items-center justify-between text-zinc-400 text-sm mb-1">
                <span className="font-mono text-[12px] uppercase font-bold text-sky-400 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" />
                  Files Scanned
                </span>
                <span className="text-[12px] font-mono text-zinc-500">
                  {avgFilesPerSec} f/s avg
                </span>
              </div>
              <div className="text-lg font-bold font-mono text-sky-300">
                {scannedFiles.toLocaleString()}{' '}
                <span className="text-sm text-zinc-400 font-normal">files</span>
              </div>
              <div className="text-[12px] font-mono text-zinc-500 mt-1 flex justify-between">
                <span>Peak: {peakFilesRate} f/s</span>
                <span className="text-sky-400/80 font-medium">File Indexing</span>
              </div>
            </div>

            {/* Card 3: Folders */}
            <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-xl p-3 flex flex-col justify-between shadow-sm">
              <div className="flex items-center justify-between text-zinc-400 text-sm mb-1">
                <span className="font-mono text-[12px] uppercase font-bold text-amber-400 flex items-center gap-1">
                  <FolderOpen className="w-3.5 h-3.5" />
                  Folders Scanned
                </span>
                <span className="text-[12px] font-mono text-zinc-500">
                  {avgFoldersPerSec} dir/s
                </span>
              </div>
              <div className="text-lg font-bold font-mono text-amber-300">
                {scannedFolders}{' '}
                <span className="text-sm text-zinc-400 font-normal">of {totalFolders}</span>
              </div>
              <div className="text-[12px] font-mono text-zinc-500 mt-1 flex justify-between">
                <span>Total Folders</span>
                <span className="text-amber-400 font-semibold">
                  {totalFolders > 0 ? Math.round((scannedFolders / totalFolders) * 100) : 0}%
                </span>
              </div>
            </div>

            {/* Card 4: Precision Time & ETA */}
            <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-xl p-3 flex flex-col justify-between shadow-sm">
              <div className="flex items-center justify-between text-zinc-400 text-sm mb-1">
                <span className="font-mono text-[12px] uppercase font-bold text-purple-400 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Elapsed / ETA
                </span>
                <span className="text-[12px] font-mono text-zinc-500">{isComplete ? 'Complete' : 'Live'}</span>
              </div>
              <div className="text-base font-bold font-mono text-purple-300">
                {isComplete
                  ? `Completed in ${formatElapsedText(activeElapsedSec)}.`
                  : `${activeElapsedSec.toFixed(1)}s`}
              </div>
              <div className="text-[12px] font-mono text-zinc-400 mt-1 truncate">
                ETA:{' '}
                <span className={`font-semibold ${isComplete ? 'text-emerald-400 font-bold' : 'text-purple-300'}`}>
                  {isComplete ? 'Complete' : estimateText || 'Calculating...'}
                </span>
              </div>
            </div>
          </div>

          {/* Real-time Dual-Y Axis Live Glowing Graph */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3.5 relative flex flex-col shadow-inner flex-1 min-h-[210px]">
            <div className="flex items-center justify-between mb-2 shrink-0">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-mono font-bold text-white uppercase tracking-wider">
                  Scanning Progress Graph
                </span>
              </div>

              {/* Legends */}
              <div className="flex items-center gap-4 text-sm font-mono">
                <div className="flex items-center gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
                  <span className="text-sky-300 text-[13px]">Files</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                  <span className="text-emerald-300 text-[13px]">Data</span>
                </div>
              </div>
            </div>

            {/* Resizable Canvas Container */}
            <div ref={chartContainerRef} className="relative w-full bg-black/60 rounded-lg border border-zinc-850 overflow-hidden flex-1 min-h-[160px]">
              <canvas
                ref={canvasRef}
                onMouseMove={handleCanvasMouseMove}
                onMouseLeave={() => setHoverData(null)}
                className="w-full h-full cursor-crosshair block"
              />

              {/* Interactive Tooltip Callout */}
              {hoverData && (
                <div
                  className="absolute pointer-events-none z-20 bg-zinc-950/95 border border-zinc-700 text-sm font-mono rounded-lg p-2 shadow-2xl text-white transform -translate-x-1/2 -translate-y-full mb-2"
                  style={{
                    left: `${hoverData.x}px`,
                    top: `${Math.max(35, hoverData.y)}px`,
                  }}
                >
                  <div className="text-[12px] text-zinc-400 border-b border-zinc-800 pb-0.5 mb-1">
                    Time: <strong className="text-white">{hoverData.timeSec.toFixed(1)}s</strong>
                  </div>
                  <div className="text-sky-400 font-bold">
                    Files: {hoverData.files.toLocaleString()}
                  </div>
                  <div className="text-emerald-400 font-bold">
                    Data: {formatBytes(hoverData.bytes)}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-[12px] font-mono text-zinc-500 mt-1.5 px-1">
              <span>Real-time file processing telemetry</span>
              <span>Hover chart to inspect details</span>
            </div>
          </div>

          {/* Media Breakdown + Live Timeline Build and Scanning Status */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-sm items-stretch shrink-0">
            {/* Media + Flying Thumbnails + Mini-Timeline Builder */}
            <div
              ref={mediaContainerRef}
              className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3 flex flex-col justify-between relative overflow-visible"
            >
              <div>
                <span className="text-zinc-400 font-bold block text-[12px] uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-400" />
                  Media
                </span>
                <div className="grid grid-cols-2 gap-2 pt-1.5">
                  <div
                    ref={videosCardRef}
                    className="bg-black/40 border border-zinc-800/60 rounded-lg p-2.5 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 text-blue-400 font-bold mb-0.5">
                      <FileVideo className="w-4 h-4" />
                      <span>Videos</span>
                    </div>
                    <div className="text-base font-bold text-white tabular-nums">
                      {scannedVideos.toLocaleString()}
                    </div>
                    <div className="text-[12px] text-zinc-500 mt-0.5 tabular-nums">
                      {scannedFiles > 0
                        ? `${Math.round((scannedVideos / scannedFiles) * 100)}% of total`
                        : '0%'}
                    </div>
                  </div>

                  <div
                    ref={photosCardRef}
                    className="bg-black/40 border border-zinc-800/60 rounded-lg p-2.5 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 text-emerald-400 font-bold mb-0.5">
                      <ImageIcon className="w-4 h-4" />
                      <span>Photos</span>
                    </div>
                    <div className="text-base font-bold text-white tabular-nums">
                      {scannedPhotos.toLocaleString()}
                    </div>
                    <div className="text-[12px] text-zinc-500 mt-0.5 tabular-nums">
                      {scannedFiles > 0
                        ? `${Math.round((scannedPhotos / scannedFiles) * 100)}% of total`
                        : '0%'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Chronological Mini-Timeline Strip */}
              <div className="mt-2.5 pt-2 border-t border-zinc-800/70">
                <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1.5">
                  <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Film className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Timeline Build</span>
                  </span>
                  <span className="text-zinc-500 tabular-nums truncate ml-2">
                    {scannedMedia.length > 0
                      ? `${scannedMedia.length.toLocaleString()} placed`
                      : 'Waiting for media...'}
                  </span>
                </div>

                {/* Horizontal Mini-Timeline Track */}
                <div
                  ref={timelineTrackRef}
                  className="relative h-12 w-full bg-black/70 border border-zinc-800/90 rounded-lg p-1 flex items-center gap-[2px] overflow-visible shadow-inner"
                >
                  {/* Background chronological rail sweep */}
                  {!isComplete && scannedMedia.length > 0 && (
                    <div
                      className="absolute inset-y-0 left-0 bg-gradient-to-r from-sky-500/5 via-emerald-500/10 to-transparent pointer-events-none transition-all duration-300 rounded-lg"
                      style={{ width: `${Math.max(8, Math.min(100, progressPercent))}%` }}
                    />
                  )}

                  {timelineData.slots.map((slot, sIdx) => {
                    const pulseTs = landedPulseSlots[sIdx] || 0;
                    const isRecentlyLanded = Date.now() - pulseTs < 450;
                    if (!slot) {
                      return (
                        <div
                          key={sIdx}
                          className="flex-1 h-full rounded-[3px] bg-zinc-900/55 border border-zinc-800/35"
                        />
                      );
                    }
                    const repThumb = microThumbs[slot.rep.id] || thumbnailCache.get(slot.rep.id);
                    const hasThumbImg = !!(repThumb && repThumb !== 'error' && repThumb.length > 20);
                    const repIsPic = isPhoto(slot.rep.file as any);

                    return (
                      <div
                        key={sIdx}
                        onMouseEnter={() => setHoveredSlotIdx(sIdx)}
                        onMouseLeave={() => setHoveredSlotIdx((prev) => (prev === sIdx ? null : prev))}
                        className={`relative flex-1 h-full rounded-[3px] overflow-hidden border transition-colors cursor-default ${
                          repIsPic
                            ? 'border-emerald-500/45 bg-emerald-950/35'
                            : 'border-sky-500/45 bg-sky-950/35'
                        } ${isRecentlyLanded ? 'stitch-slot-landed ring-1 ring-emerald-400/80' : ''}`}
                      >
                        {/* Top 2px media-type accent hairline */}
                        <div
                          className={`absolute top-0 inset-x-0 h-[2px] z-10 ${
                            slot.videoCount > 0 && slot.photoCount > 0
                              ? 'bg-gradient-to-r from-sky-400 to-emerald-400'
                              : repIsPic
                                ? 'bg-emerald-400'
                                : 'bg-sky-400'
                          }`}
                        />
                        {hasThumbImg ? (
                          <img
                            src={repThumb}
                            alt={slot.rep.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover block"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            {repIsPic ? (
                              <ImageIcon className="w-2.5 h-2.5 text-emerald-400/75" />
                            ) : (
                              <FileVideo className="w-2.5 h-2.5 text-sky-400/75" />
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Hovered Slot Mini-Preview Callout */}
                  {hoveredSlotIdx !== null && timelineData.slots[hoveredSlotIdx] && (() => {
                    const hSlot = timelineData.slots[hoveredSlotIdx]!;
                    const hThumb = microThumbs[hSlot.rep.id] || thumbnailCache.get(hSlot.rep.id);
                    const hValid = !!(hThumb && hThumb !== 'error' && hThumb.length > 20);
                    const pctLeft = ((hoveredSlotIdx + 0.5) / MINI_TIMELINE_SLOTS) * 100;
                    return (
                      <div
                        className="absolute bottom-full mb-2 z-40 pointer-events-none bg-zinc-950/95 border border-zinc-700 rounded-lg p-1.5 shadow-2xl w-44"
                        style={{
                          left: `${Math.max(18, Math.min(82, pctLeft))}%`,
                          transform: 'translateX(-50%)',
                        }}
                      >
                        {hValid && (
                          <div className="w-full h-20 rounded overflow-hidden bg-black mb-1.5 border border-zinc-800">
                            <img
                              src={hThumb}
                              alt={hSlot.rep.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="text-[11px] text-white font-semibold truncate">
                          {hSlot.rep.name}
                        </div>
                        <div className="text-[10px] text-zinc-400 flex items-center justify-between mt-0.5 tabular-nums">
                          <span>{new Date(hSlot.rep.startTime).toLocaleDateString()}</span>
                          <span>{hSlot.count} {hSlot.count === 1 ? 'item' : 'items'}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Chronological Span Footer */}
                <div className="flex items-center justify-between text-[10px] text-zinc-500 mt-1 tabular-nums">
                  <span>
                    {timelineData.minTime > 0
                      ? new Date(timelineData.minTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                      : 'Start'}
                  </span>
                  <span className="text-zinc-600">
                    {isComplete ? 'Chronological Timeline Ready' : 'Assembling chronologically...'}
                  </span>
                  <span>
                    {timelineData.maxTime > 0
                      ? new Date(timelineData.maxTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                      : 'End'}
                  </span>
                </div>
              </div>

              {/* Flying Thumbnails Layer (animates from Videos / Photos cards into Timeline Track) */}
              <div className="pointer-events-none absolute inset-0 z-30 overflow-visible">
                {activeFlyers.map((fly) => {
                  const thumb = microThumbs[fly.item.id] || thumbnailCache.get(fly.item.id);
                  const hasThumb = !!(thumb && thumb !== 'error' && thumb.length > 20);
                  return (
                    <div
                      key={fly.flyId}
                      className={`stitch-fly-thumb absolute w-8 h-6 rounded-[4px] overflow-hidden border shadow-lg ${
                        fly.isPic
                          ? 'border-emerald-400/90 bg-emerald-950/90 shadow-emerald-500/30'
                          : 'border-sky-400/90 bg-sky-950/90 shadow-sky-500/30'
                      }`}
                      style={
                        {
                          left: `${fly.startX - 16}px`,
                          top: `${fly.startY - 12}px`,
                          '--fly-dx': `${fly.dx}px`,
                          '--fly-dy': `${fly.dy}px`,
                        } as React.CSSProperties
                      }
                    >
                      {hasThumb ? (
                        <img
                          src={thumb}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover block"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          {fly.isPic ? (
                            <ImageIcon className="w-3.5 h-3.5 text-emerald-300" />
                          ) : (
                            <FileVideo className="w-3.5 h-3.5 text-sky-300" />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Current Active Stream Telemetry */}
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3 space-y-2 flex flex-col justify-between">
              <div>
                <span className="text-zinc-400 font-bold block text-[12px] uppercase tracking-wider flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                  Scanning Status
                </span>
                <div className="mt-2 space-y-1.5 text-base">
                  <div>
                    <span className="text-zinc-500 text-xs">Current Folder:</span>
                    <div
                      className="text-blue-300 bg-black/50 border border-zinc-800/80 px-3 py-2 rounded-lg mt-1 font-mono text-xs break-all line-clamp-2 max-h-14 overflow-y-auto select-text leading-relaxed shadow-inner"
                      title={isComplete ? 'Complete' : (currentScanDir || 'Root Target')}
                    >
                      {isComplete ? 'Complete' : (currentScanDir || 'Root Target')}
                    </div>
                  </div>
                  <div>
                    <span className="text-zinc-500 text-xs">Current File:</span>
                    <div
                      className="text-amber-300 bg-black/50 border border-zinc-800/80 px-3 py-2 rounded-lg mt-1 font-mono text-xs break-all line-clamp-2 max-h-14 overflow-y-auto select-text leading-relaxed shadow-inner"
                      title={isComplete ? 'Complete' : (currentFile || 'Scanning buffer...')}
                    >
                      {isComplete ? 'Complete' : (currentFile || 'Scanning buffer...')}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950 flex flex-wrap items-center justify-between shrink-0 font-mono text-sm gap-3">
          <span className="text-zinc-500 text-[13px] hidden sm:inline">
            StitchDVR {appDisplayVersion}
          </span>
          <div className="flex flex-wrap items-center gap-3 ml-auto">
            {onToggleAutoClose && (
              <label
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800/90 border border-zinc-700/80 text-xs font-sans font-medium text-zinc-200 hover:text-white select-none cursor-pointer transition-colors"
                title="Automatically close this loading screen after completion (minimum 1,000ms display)"
              >
                <input
                  type="checkbox"
                  checked={Boolean(autoCloseLoading)}
                  onChange={(e) => onToggleAutoClose(e.target.checked)}
                  className="form-checkbox bg-zinc-950 border-zinc-600 text-emerald-500 rounded w-4 h-4 cursor-pointer accent-emerald-500"
                />
                <span>Auto Close Upon Completion</span>
              </label>
            )}
            {onCancelScan && !isComplete && (
              <button
                type="button"
                onClick={onCancelScan}
                className="px-3.5 py-1.5 rounded-lg text-sm font-sans font-semibold transition-all cursor-pointer flex items-center gap-1.5 bg-red-950/40 hover:bg-red-900/50 text-red-300 hover:text-white border border-red-800/60 shadow-sm active:scale-95"
                title="Cancel loading this album and keep the player clean and empty"
              >
                <X className="w-4 h-4 text-red-400" />
                <span>Cancel Album Load</span>
              </button>
            )}
            {isComplete && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg text-sm font-sans font-bold transition-all cursor-pointer flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950 animate-pulse active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Complete: Close Window</span>
              </button>
            )}
          </div>
        </div>

        {/* Precision 1:1 Resizing Grip Handle in Bottom-Right Corner */}
        {!isFullScreen && (
          <div
            onMouseDown={handleGripMouseDown}
            className="absolute bottom-1 right-1 w-5 h-5 cursor-nwse-resize text-zinc-500 hover:text-white flex items-center justify-center transition-colors z-30"
            title="Drag to resize window (1:1 cursor anchored)"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
              <path d="M14 14H12V12H14V14ZM14 10H12V8H14V10ZM10 14H8V12H10V14ZM14 6H12V4H14V6ZM6 14H4V12H6V14ZM10 10H8V8H10V10Z" />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
