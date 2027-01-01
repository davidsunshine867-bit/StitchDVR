import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  ChevronRight,
  GripHorizontal,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { kinetiFieldEngine } from "./kinetiFieldEngine";
import {
  VISUALIZER_COLOR_THEMES,
  VISUALIZER_STYLES,
  type AudioDspSettings,
  type VisualizerStyleId,
  type WaveformWindowBounds,
} from "./types";

interface WaveformPopupWindowProps {
  settings: AudioDspSettings;
  isPlaying: boolean;
  isLocked?: boolean;
  onHide: () => void;
  onOpenSettings: () => void;
  onChangeBounds: (bounds: WaveformWindowBounds) => void;
  onCycleVisualizerStyle: (nextStyle: VisualizerStyleId) => void;
}

interface ParticlePoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hueShift: number;
}

function resolvePalette(settings: AudioDspSettings): {
  primary: string;
  secondary: string;
  accent: string;
} {
  if (settings.visualizerTheme === "custom") {
    return {
      primary: settings.customPrimaryColor || "#22d3ee",
      secondary: settings.customSecondaryColor || "#a855f7",
      accent: settings.customSecondaryColor || "#f472b6",
    };
  }
  const found = VISUALIZER_COLOR_THEMES.find((t) => t.id === settings.visualizerTheme);
  return found
    ? { primary: found.primary, secondary: found.secondary, accent: found.accent }
    : { primary: "#22d3ee", secondary: "#3b82f6", accent: "#a855f7" };
}

function hexAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  const r = parseInt(clean.slice(0, 2), 16) || 34;
  const g = parseInt(clean.slice(2, 4), 16) || 211;
  const b = parseInt(clean.slice(4, 6), 16) || 238;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export const WaveformPopupWindow: React.FC<WaveformPopupWindowProps> = ({
  settings,
  isPlaying,
  isLocked = false,
  onHide,
  onOpenSettings,
  onChangeBounds,
  onCycleVisualizerStyle,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const telemetryRef = useRef<HTMLSpanElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const [liveBounds, setLiveBounds] = useState<WaveformWindowBounds>(settings.waveformBounds);
  const liveBoundsRef = useRef<WaveformWindowBounds>(settings.waveformBounds);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  // Without a background only the animation shows. The title bar comes back while the mouse moves over it.
  const [isPointerNear, setIsPointerNear] = useState(false);
  const pointerTimerRef = useRef<number | null>(null);
  const notePointer = (isOver: boolean) => {
    if (pointerTimerRef.current !== null) window.clearTimeout(pointerTimerRef.current);
    pointerTimerRef.current = isOver ? window.setTimeout(() => setIsPointerNear(false), 2500) : null;
    setIsPointerNear(isOver);
  };
  useEffect(
    () => () => {
      if (pointerTimerRef.current !== null) window.clearTimeout(pointerTimerRef.current);
    },
    [],
  );

  const peaksRef = useRef<Float32Array>(new Float32Array(64));
  const waterfallHistoryRef = useRef<number[][]>([]);
  const particlesRef = useRef<ParticlePoint[]>([]);

  useEffect(() => {
    setLiveBounds(settings.waveformBounds);
    liveBoundsRef.current = settings.waveformBounds;
  }, [
    settings.waveformBounds.xPct,
    settings.waveformBounds.yPct,
    settings.waveformBounds.widthPx,
    settings.waveformBounds.heightPx,
  ]);

  // 60fps Canvas Render Loop (only active while popup is visible/mounted)
  useEffect(() => {
    if (!settings.waveformVisible) return;
    let rafId = 0;

    if (particlesRef.current.length === 0) {
      particlesRef.current = Array.from({ length: 42 }, (_, idx) => ({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.005,
        vy: (Math.random() - 0.5) * 0.005,
        radius: 1.8 + (idx % 4) * 0.9,
        hueShift: idx / 42,
      }));
    }

    let lastRenderMs = 0;
    let lastTelemetryMs = 0;
    let lastTelemetryText = "";

    const renderFrame = (nowMs: number) => {
      const minIntervalMs = isPlayingRef.current ? 32 : 160;
      if (nowMs - lastRenderMs < minIntervalMs) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastRenderMs = nowMs;

      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.max(120, Math.round(rect.width * dpr));
      const targetH = Math.max(60, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const s = settingsRef.current;
      const palette = resolvePalette(s);
      const sens = s.visualizerSensitivity || 1.25;
      const { freq, time, telemetry } = kinetiFieldEngine.sampleVisualizerFrame();

      if (
        telemetryRef.current &&
        s.visualizerShowTelemetry &&
        nowMs - lastTelemetryMs >= 125
      ) {
        lastTelemetryMs = nowMs;
        const dbStr = telemetry.peakDb <= -59 ? "-∞ dB" : `${telemetry.peakDb.toFixed(1)} dB`;
        const nextText = `${dbStr} · ${(telemetry.sampleRate / 1000).toFixed(1)}kHz`;
        if (nextText !== lastTelemetryText) {
          lastTelemetryText = nextText;
          telemetryRef.current.textContent = nextText;
        }
      }

      if (!s.visualizerNoBackground) {
        // Subtle horizon grid
        ctx.strokeStyle = "rgba(255,255,255,0.045)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, h * 0.5);
        ctx.lineTo(w, h * 0.5);
        ctx.stroke();
      }

      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, palette.secondary);
      grad.addColorStop(0.55, palette.primary);
      grad.addColorStop(1, palette.accent);

      const horizGrad = ctx.createLinearGradient(0, 0, w, 0);
      horizGrad.addColorStop(0, palette.secondary);
      horizGrad.addColorStop(0.5, palette.primary);
      horizGrad.addColorStop(1, palette.accent);

      // Avoid expensive per-primitive canvas shadowBlur over 4K D3D11 video layers
      ctx.shadowBlur = 0;

      const styleId = s.visualizerStyle;

      if (styleId === "bars" || styleId === "mirror-bars") {
        const barCount = Math.min(64, Math.max(24, Math.floor(w / 7)));
        const step = Math.max(1, Math.floor((freq.length * 0.62) / barCount));
        const slotW = w / barCount;
        const barW = Math.max(2, slotW * 0.68);
        const peaks = peaksRef.current;

        for (let i = 0; i < barCount; i++) {
          let sum = 0;
          const baseIdx = 1 + i * step;
          for (let j = 0; j < step; j++) {
            sum += freq[Math.min(freq.length - 1, baseIdx + j)] || 0;
          }
          const rawNorm = Math.min(1, ((sum / step) / 255) * sens);
          if (rawNorm > peaks[i]) peaks[i] = rawNorm;
          else peaks[i] = Math.max(0, peaks[i] - 0.012);

          const x = i * slotW + (slotW - barW) * 0.5;
          ctx.fillStyle = grad;

          if (styleId === "bars") {
            const barH = Math.max(2, rawNorm * (h - 14));
            const y = h - barH - 2;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, 2);
            ctx.fill();

            // Floating peak cap
            const peakY = h - Math.max(3, peaks[i] * (h - 14)) - 5;
            ctx.fillStyle = palette.accent;
            ctx.fillRect(x, peakY, barW, 2);
          } else {
            const halfH = Math.max(2, rawNorm * (h * 0.44));
            const cy = h * 0.5;
            ctx.beginPath();
            ctx.roundRect(x, cy - halfH, barW, halfH * 2, 2);
            ctx.fill();
          }
        }
      } else if (styleId === "wave" || styleId === "ribbon") {
        const samples = 128;
        const stride = Math.max(1, Math.floor(time.length / samples));
        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const val = (time[i * stride] - 128) / 128;
          const x = (i / (samples - 1)) * w;
          const y = h * 0.5 + val * (h * 0.42) * sens;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = horizGrad;
        ctx.lineWidth = styleId === "ribbon" ? 2.6 : 2.2;
        ctx.stroke();

        if (styleId === "ribbon") {
          ctx.lineTo(w, h * 0.5);
          ctx.lineTo(0, h * 0.5);
          ctx.closePath();
          ctx.shadowBlur = 0;
          const fillG = ctx.createLinearGradient(0, 0, 0, h);
          fillG.addColorStop(0, hexAlpha(palette.primary, 0.36));
          fillG.addColorStop(0.5, hexAlpha(palette.secondary, 0.14));
          fillG.addColorStop(1, hexAlpha(palette.accent, 0.36));
          ctx.fillStyle = fillG;
          ctx.fill();

          // Mirror inverted shimmer wave
          ctx.beginPath();
          for (let i = 0; i < samples; i++) {
            const val = (time[i * stride] - 128) / 128;
            const x = (i / (samples - 1)) * w;
            const y = h * 0.5 - val * (h * 0.28) * sens;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = hexAlpha(palette.accent, 0.65);
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      } else if (styleId === "circle" || styleId === "orbital-8d") {
        const cx = w * 0.5;
        const cy = h * 0.5;
        const baseR = Math.min(w, h) * (styleId === "orbital-8d" ? 0.27 : 0.25);
        const maxBar = Math.min(w, h) * 0.2;
        const spokes = 64;
        const bassPulse = telemetry.bassEnergy * 8 * sens;

        // Inner pulse ring
        ctx.beginPath();
        ctx.arc(cx, cy, baseR + bassPulse * 0.5, 0, Math.PI * 2);
        ctx.strokeStyle = hexAlpha(palette.secondary, 0.5);
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Radial spectrum bars
        for (let i = 0; i < spokes; i++) {
          const angle = (i / spokes) * Math.PI * 2 - Math.PI * 0.5;
          const idx = Math.min(freq.length - 1, 2 + i * 3);
          const mag = Math.min(1, (freq[idx] / 255) * sens);
          const r1 = baseR + bassPulse * 0.4;
          const r2 = r1 + Math.max(3, mag * maxBar);

          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
          ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
          ctx.strokeStyle = i % 2 === 0 ? palette.primary : palette.accent;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }

        if (styleId === "orbital-8d") {
          const orbitR = baseR + maxBar + 6;
          // Outer soundstage ring
          ctx.beginPath();
          ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(255,255,255,0.14)";
          ctx.setLineDash([3, 4]);
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.setLineDash([]);

          // Listener head silhouette at center
          ctx.beginPath();
          ctx.arc(cx, cy, 6, 0, Math.PI * 2);
          ctx.fillStyle = hexAlpha(palette.primary, 0.4);
          ctx.fill();

          const angle = telemetry.isAudio8DActive
            ? telemetry.orbitAzimuthRad
            : (nowMs * 0.0008) % (Math.PI * 2);
          const ox = cx + Math.cos(angle) * orbitR;
          const oy = cy + Math.sin(angle) * orbitR;

          ctx.beginPath();
          ctx.arc(ox, oy, telemetry.isAudio8DActive ? 6 : 4, 0, Math.PI * 2);
          ctx.fillStyle = telemetry.isAudio8DActive ? palette.accent : hexAlpha(palette.primary, 0.45);
          ctx.fill();
        }
      } else if (styleId === "particles") {
        const particles = particlesRef.current;
        const kick = telemetry.bassEnergy * sens;
        const shimmer = telemetry.highEnergy * sens;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const dx = p.x - 0.5;
          const dy = p.y - 0.5;
          const boost = 1 + kick * 0.06;
          p.x += p.vx * boost + dx * kick * 0.015;
          p.y += p.vy * boost + dy * kick * 0.015;
          if (p.x < 0.03 || p.x > 0.97) p.vx *= -1;
          if (p.y < 0.05 || p.y > 0.95) p.vy *= -1;
          p.x = Math.max(0.03, Math.min(0.97, p.x));
          p.y = Math.max(0.05, Math.min(0.95, p.y));

          const px = p.x * w;
          const py = p.y * h;
          const r = p.radius * (0.9 + kick * 1.4 + shimmer * 0.7);

          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle =
            i % 3 === 0
              ? hexAlpha(palette.accent, 0.85)
              : i % 2 === 0
                ? hexAlpha(palette.primary, 0.82)
                : hexAlpha(palette.secondary, 0.78);
          ctx.fill();
        }
      } else if (styleId === "vu-meters") {
        // Top: Dual L/R segmented LED VU meters; Bottom: 10-band mini EQ spectrum
        const segs = 22;
        const padX = 12;
        const meterW = w - padX * 2;
        const drawMeter = (label: string, level: number, yPos: number) => {
          ctx.shadowBlur = 0;
          ctx.fillStyle = "rgba(255,255,255,0.6)";
          ctx.font = "bold 9px ui-monospace, monospace";
          ctx.fillText(label, padX, yPos + 9);
          const barX = padX + 16;
          const availW = meterW - 16;
          const segSlot = availW / segs;
          const lit = Math.round(Math.min(1, level * sens) * segs);
          for (let i = 0; i < segs; i++) {
            const sx = barX + i * segSlot;
            const isHot = i >= segs - 3;
            const isWarm = i >= segs - 7 && !isHot;
            ctx.fillStyle =
              i < lit
                ? isHot
                  ? "#ef4444"
                  : isWarm
                    ? "#f59e0b"
                    : palette.primary
                : "rgba(255,255,255,0.08)";
            ctx.fillRect(sx, yPos, Math.max(2, segSlot - 2), 10);
          }
        };
        drawMeter("L", telemetry.leftRms, 10);
        drawMeter("R", telemetry.rightRms, 26);

        // Bottom 10-band columns
        const bands = 10;
        const bw = meterW / bands;
        const topY = 44;
        const availH = Math.max(24, h - topY - 6);
        for (let b = 0; b < bands; b++) {
          const fIdx = Math.min(freq.length - 1, Math.round(Math.pow(2, b) * 0.9));
          const mag = Math.min(1, (freq[fIdx] / 255) * sens);
          const bh = Math.max(3, mag * availH);
          ctx.fillStyle = grad;
          ctx.fillRect(padX + b * bw + 3, topY + availH - bh, Math.max(4, bw - 6), bh);
        }
      } else if (styleId === "helix") {
        const pts = 96;
        const phase = nowMs * 0.004;
        const energy = (telemetry.rmsLevel * 0.7 + telemetry.bassEnergy * 0.6) * sens;
        for (let strand = 0; strand < 2; strand++) {
          ctx.beginPath();
          for (let i = 0; i < pts; i++) {
            const xNorm = i / (pts - 1);
            const x = xNorm * w;
            const fVal = (freq[Math.min(freq.length - 1, 2 + i * 2)] / 255) * sens;
            const env = Math.sin(xNorm * Math.PI);
            const yOffset =
              Math.sin(xNorm * Math.PI * 4 + phase + strand * Math.PI) *
              (h * 0.24 * (0.4 + energy * 0.9)) *
              env +
              ((time[i * 4] - 128) / 128) * 14 * sens;
            const y = h * 0.5 + yOffset;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);

            if (i % 6 === 0 && strand === 0) {
              ctx.fillStyle = hexAlpha(palette.accent, Math.min(1, 0.35 + fVal));
              ctx.fillRect(x - 1, y - 1, 2.5, 2.5);
            }
          }
          ctx.strokeStyle = strand === 0 ? palette.primary : palette.accent;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else if (styleId === "flame-waterfall") {
        const bins = 40;
        const row: number[] = [];
        for (let i = 0; i < bins; i++) {
          const val = Math.min(1, (freq[2 + i * 4] / 255) * sens);
          row.push(val);
        }
        const history = waterfallHistoryRef.current;
        history.unshift(row);
        if (history.length > 14) history.pop();

        for (let r = history.length - 1; r >= 0; r--) {
          const rowVals = history[r];
          const depth = r / Math.max(1, history.length - 1);
          const baseY = h * (0.9 - depth * 0.65);
          const scaleY = (1 - depth * 0.55) * (h * 0.32);

          ctx.beginPath();
          for (let i = 0; i < rowVals.length; i++) {
            const x = (i / (rowVals.length - 1)) * w;
            const y = baseY - rowVals[i] * scaleY;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle =
            r === 0
              ? palette.primary
              : hexAlpha(r % 2 === 0 ? palette.secondary : palette.accent, (1 - depth) * 0.72);
          ctx.lineWidth = r === 0 ? 2.2 : 1.2;
          ctx.stroke();
        }
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [settings.waveformVisible]);

  if (!settings.waveformVisible) return null;

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const beginDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (isLocked || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("[data-wf-resize]")) return;
    e.preventDefault();
    e.stopPropagation();

    const parent = containerRef.current?.parentElement;
    if (!parent) return;
    const pr = parent.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startXPct = liveBoundsRef.current.xPct;
    const startYPct = liveBoundsRef.current.yPct;

    setIsDragging(true);

    const onMove = (ev: PointerEvent) => {
      const dxPct = ((ev.clientX - startX) / Math.max(1, pr.width)) * 100;
      const dyPct = ((ev.clientY - startY) / Math.max(1, pr.height)) * 100;
      const maxXPct = Math.max(0, 100 - (liveBoundsRef.current.widthPx / Math.max(1, pr.width)) * 100);
      const maxYPct = Math.max(0, 100 - (liveBoundsRef.current.heightPx / Math.max(1, pr.height)) * 100);
      const next: WaveformWindowBounds = {
        ...liveBoundsRef.current,
        xPct: Math.max(0, Math.min(maxXPct, startXPct + dxPct)),
        yPct: Math.max(0, Math.min(maxYPct, startYPct + dyPct)),
      };
      liveBoundsRef.current = next;
      setLiveBounds(next);
    };

    const onEnd = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
      window.removeEventListener("blur", onEnd);
      setIsDragging(false);
      onChangeBounds(liveBoundsRef.current);
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onEnd, true);
    window.addEventListener("pointercancel", onEnd, true);
    window.addEventListener("blur", onEnd);
  };

  const beginResize = (
    edge: "se" | "e" | "s",
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (isLocked || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const parent = containerRef.current?.parentElement;
    if (!parent) return;
    const pr = parent.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = liveBoundsRef.current.widthPx;
    const startH = liveBoundsRef.current.heightPx;

    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const maxW = Math.max(240, pr.width - (liveBoundsRef.current.xPct / 100) * pr.width - 8);
      const maxH = Math.max(120, pr.height - (liveBoundsRef.current.yPct / 100) * pr.height - 8);
      const next: WaveformWindowBounds = {
        ...liveBoundsRef.current,
        widthPx:
          edge === "s" ? startW : Math.max(230, Math.min(maxW, Math.round(startW + dx))),
        heightPx:
          edge === "e" ? startH : Math.max(120, Math.min(maxH, Math.round(startH + dy))),
      };
      liveBoundsRef.current = next;
      setLiveBounds(next);
    };

    const onEnd = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
      window.removeEventListener("blur", onEnd);
      setIsResizing(false);
      onChangeBounds(liveBoundsRef.current);
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onEnd, true);
    window.addEventListener("pointercancel", onEnd, true);
    window.addEventListener("blur", onEnd);
  };

  const currentStyleObj =
    VISUALIZER_STYLES.find((st) => st.id === settings.visualizerStyle) || VISUALIZER_STYLES[0];

  const handleCycleStyle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = VISUALIZER_STYLES.findIndex((st) => st.id === settings.visualizerStyle);
    const next = VISUALIZER_STYLES[(idx + 1) % VISUALIZER_STYLES.length];
    onCycleVisualizerStyle(next.id);
  };

  const activeBadges: string[] = [];
  if (!settings.eqEnabled) {
    activeBadges.push("BYPASS");
  } else {
    activeBadges.push("EQ");
    if (settings.spatial3DEnabled) activeBadges.push("3D");
    if (settings.audio8DEnabled) activeBadges.push("8D");
    if (settings.bassBoostEnabled) activeBadges.push("BASS");
    if (settings.voiceBoostEnabled) activeBadges.push("VOICE");
    if (settings.noiseReductionEnabled) activeBadges.push("NR");
  }

  const isBare =
    settings.visualizerNoBackground && !isDragging && !isResizing && (isLocked || !isPointerNear);
  const background = settings.visualizerNoBackground
    ? isBare
      ? 0
      : 0.35
    : Math.max(0, Math.min(1, settings.visualizerBgOpacity));
  // Keeps the small text readable when there is little or nothing behind it
  const textShadow = background < 0.6 ? "0 0 3px #000, 0 1px 2px #000" : undefined;
  const chrome = `transition-opacity duration-200 ${isBare ? "opacity-0" : "opacity-100"}`;

  return (
    <div
      ref={containerRef}
      data-waveform-window={isBare ? "bare" : "framed"}
      onPointerMove={() => notePointer(true)}
      onPointerLeave={() => notePointer(false)}
      data-cc-interactive="true"
      data-wheel-passthrough="true"
      onClick={stopBubble}
      onDoubleClick={stopBubble}
      onMouseDown={stopBubble}
      onMouseUp={stopBubble}
      onWheel={stopBubble}
      onContextMenu={stopBubble}
      className={`absolute z-[42] flex flex-col overflow-hidden select-none ${
        isLocked ? "pointer-events-none" : "pointer-events-auto"
      } ${
        isBare
          ? ""
          : `rounded-2xl border ${background > 0.3 ? "shadow-[0_18px_48px_rgba(0,0,0,0.75)]" : ""} ${
              isDragging || isResizing
                ? "border-cyan-400/80 ring-1 ring-cyan-400/40"
                : "border-zinc-700/75 hover:border-zinc-500/80"
            }`
      }`}
      style={{
        left: `${liveBounds.xPct}%`,
        top: `${liveBounds.yPct}%`,
        width: `${liveBounds.widthPx}px`,
        height: `${liveBounds.heightPx}px`,
        backgroundColor: `rgba(9, 10, 15, ${background})`,
        padding: isBare ? 1 : undefined,
        textShadow,
      }}
    >
      {/* Header Bar (Drag Handle + Status Badges + Style Cycle + Settings + X) */}
      <div
        onPointerDown={beginDrag}
        className={`flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border-b border-white/10 cursor-grab active:cursor-grabbing shrink-0 ${chrome}`}
        style={{ backgroundColor: `rgba(24, 24, 27, ${0.7 * background})` }}
        title="Drag to move waveform window anywhere • Drag corner or edges to resize"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <Sparkles className="w-3 h-3 text-cyan-400 shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide text-white whitespace-nowrap">
            KinetiField
          </span>
          <div className="hidden sm:flex flex-wrap items-center gap-0.5">
            {activeBadges.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className={`px-1 py-px rounded text-[8px] font-mono uppercase tracking-wider border ${
                  tag === "8D"
                    ? "bg-purple-950/70 border-purple-500/50 text-purple-200"
                    : tag === "BYPASS"
                      ? "bg-zinc-900 border-zinc-700 text-zinc-400"
                      : "bg-cyan-950/60 border-cyan-500/45 text-cyan-200"
                }`}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <button
            type="button"
            onClick={handleCycleStyle}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700/80 text-[9px] font-mono text-zinc-200 cursor-pointer"
            title={`Style: ${currentStyleObj.name} (click to cycle visualizers)`}
          >
            <Activity className="w-2.5 h-2.5 text-cyan-400" />
            <span className="whitespace-nowrap">{currentStyleObj.name}</span>
            <ChevronRight className="w-2.5 h-2.5 text-zinc-400" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSettings();
            }}
            className="p-1 rounded text-zinc-300 hover:text-cyan-300 hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Open KinetiField Advanced Audio, EQ, 3D/8D & Visualizer Settings"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onHide();
            }}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Hide Waveform (keeps EQ/3D/8D active, restore via the button beside Age Clock)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Canvas Stage (also draggable) */}
      <div
        onPointerDown={beginDrag}
        className="relative flex-1 w-full min-h-0 cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {settings.visualizerShowTelemetry && (
          <div
            className={`pointer-events-none absolute left-2 right-4 bottom-1 flex items-center justify-between gap-2 text-[9px] font-mono text-zinc-300/90 ${chrome}`}
          >
            <span>
              {settings.eqEnabled
                ? settings.audio8DEnabled
                  ? "8D HRTF ORBIT"
                  : settings.spatial3DEnabled
                    ? `3D ${settings.spatial3DRoom.toUpperCase()}`
                    : "10-BAND EQ"
                : "PASSTHROUGH MONITOR"}
            </span>
            <span ref={telemetryRef} className="tabular-nums text-cyan-300/90">
              -∞ dB
            </span>
          </div>
        )}
      </div>

      {/* Resize Handles (Right Edge, Bottom Edge, Bottom-Right Corner) */}
      {!isLocked && (
        <>
          <div
            data-wf-resize="e"
            onPointerDown={(e) => beginResize("e", e)}
            className="absolute right-0 top-7 bottom-3 w-2 cursor-ew-resize"
            title="Resize width"
          />
          <div
            data-wf-resize="s"
            onPointerDown={(e) => beginResize("s", e)}
            className="absolute left-3 right-3 bottom-0 h-2 cursor-ns-resize"
            title="Resize height"
          />
          <div
            data-wf-resize="se"
            onPointerDown={(e) => beginResize("se", e)}
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-1"
            title="Drag to resize waveform window"
          >
            <span className={`w-2 h-2 ${chrome} border-r-2 border-b-2 border-cyan-400/75 rounded-br-sm`} />
          </div>
        </>
      )}
    </div>
  );
};
