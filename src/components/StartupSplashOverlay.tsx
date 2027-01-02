import React, { useEffect, useId, useRef } from "react";
import {
  CheckCircle2,
  Loader2,
  Globe,
  PlayCircle,
  AlertTriangle,
  ShieldAlert,
  Ban,
  RotateCcw,
  SkipForward,
  MinusCircle,
} from "lucide-react";

export type BootStageStatus = "pending" | "loading" | "done" | "skipped" | "background";

export interface BootStageItem {
  id: "album" | "config" | "map" | "updates";
  label: string;
  detail?: string;
  status: BootStageStatus;
}

interface StartupSplashOverlayProps {
  visible: boolean;
  fadingOut: boolean;
  stages: BootStageItem[];
  progressPercent: number;
  versionLabel?: string;
  isSafeMode?: boolean;
  safeModeMessage?: string | null;
  onSkip: () => void;
  rightSlot?: React.ReactNode;
}

const YOUTUBE_URL = "https://www.youtube.com/DavidSunshine867";
const WEBSITE_URL = "https://www.ds867.com";

const FILMSTRIP_W = 820;
const FILMSTRIP_H = 110;
const FILMSTRIP_CENTER_Y = FILMSTRIP_H * 0.52;
const FILMSTRIP_HALF_H = 14.5;

interface SplashParticle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
  color: string;
}

function projectGlobePoint(
  lat: number,
  lon: number,
  radius: number,
  cx: number,
  cy: number,
  tiltX: number,
  rotY: number,
) {
  const x0 = radius * Math.cos(lat) * Math.sin(lon + rotY);
  const y0 = radius * Math.sin(lat);
  const z0 = radius * Math.cos(lat) * Math.cos(lon + rotY);

  const cosT = Math.cos(tiltX);
  const sinT = Math.sin(tiltX);
  const y1 = y0 * cosT - z0 * sinT;
  const z1 = y0 * sinT + z0 * cosT;

  const perspective = 980 / (980 - z1 * 0.55);
  return {
    x: cx + x0 * perspective,
    y: cy + y1 * perspective,
    z: z1,
  };
}

function filmstripWaveY(x: number, phase: number): number {
  const norm = x / FILMSTRIP_W;
  const amp = 17 + 3.5 * Math.sin(phase * 0.6);
  return FILMSTRIP_CENTER_Y + Math.sin(norm * Math.PI * 2.2 - phase) * amp;
}

function filmstripWaveSlope(x: number, phase: number): number {
  const dx = 1.5;
  return (filmstripWaveY(x + dx, phase) - filmstripWaveY(x - dx, phase)) / (2 * dx);
}

export const StartupSplashOverlay: React.FC<StartupSplashOverlayProps> = ({
  visible,
  fadingOut,
  stages,
  progressPercent,
  versionLabel = "V1.1.88",
  isSafeMode = false,
  safeModeMessage = null,
  onSkip,
  rightSlot,
}) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");

  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ribbonFillRef = useRef<SVGPathElement | null>(null);
  const ribbonTopRef = useRef<SVGPathElement | null>(null);
  const ribbonBottomRef = useRef<SVGPathElement | null>(null);
  const ribbonPulseRef = useRef<SVGPathElement | null>(null);
  const filmFramesRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    const particles: SplashParticle[] = [];

    const seedParticles = (count = 68) => {
      particles.length = 0;
      for (let i = 0; i < count; i++) {
        const isCyan = Math.random() > 0.45;
        particles.push({
          x: Math.random() * Math.max(1, width),
          y: Math.random() * Math.max(1, height),
          r: Math.random() * 1.45 + 0.35,
          vx: (Math.random() - 0.5) * 0.22,
          vy: (Math.random() - 0.5) * 0.18 - 0.05,
          alpha: Math.random() * 0.45 + 0.1,
          phase: Math.random() * Math.PI * 2,
          color: isCyan ? "56, 189, 248" : "52, 211, 153",
        });
      }
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    seedParticles(68);

    const onResize = () => {
      resize();
      seedParticles(68);
    };
    window.addEventListener("resize", onResize);

    const drawGlobeAndParticles = (timeMs: number) => {
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.47;
      const radius = Math.min(width, height) * 0.41;
      const tiltX = 0.26;
      const rotY = timeMs * 0.00014;

      // Subtle latitude lines
      const latCount = 7;
      for (let i = 1; i < latCount; i++) {
        const lat = -Math.PI / 2 + (Math.PI * i) / latCount;
        ctx.beginPath();
        for (let s = 0; s <= 72; s++) {
          const lon = (Math.PI * 2 * s) / 72;
          const p = projectGlobePoint(lat, lon, radius, cx, cy, tiltX, rotY);
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = "rgba(56, 189, 248, 0.075)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Depth-modulated emerald meridians
      const lonCount = 12;
      for (let i = 0; i < lonCount; i++) {
        const lon = (Math.PI * 2 * i) / lonCount;
        for (let s = 0; s < 48; s++) {
          const lat1 = -Math.PI / 2 + (Math.PI * s) / 48;
          const lat2 = -Math.PI / 2 + (Math.PI * (s + 1)) / 48;
          const p1 = projectGlobePoint(lat1, lon, radius, cx, cy, tiltX, rotY);
          const p2 = projectGlobePoint(lat2, lon, radius, cx, cy, tiltX, rotY);

          const depthNorm = (p1.z / radius + 1) * 0.5;
          const alpha = 0.025 + depthNorm * 0.095;

          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
          ctx.lineWidth = depthNorm > 0.65 ? 1.15 : 0.75;
          ctx.stroke();
        }
      }

      // Faint outer orbital ring
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.015, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Twinkling micro-particles
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;

        if (pt.x < -10) pt.x = width + 10;
        if (pt.x > width + 10) pt.x = -10;
        if (pt.y < -10) pt.y = height + 10;
        if (pt.y > height + 10) pt.y = -10;

        const twinkle = 0.55 + 0.45 * Math.sin(timeMs * 0.0018 + pt.phase);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${pt.color}, ${(pt.alpha * twinkle).toFixed(3)})`;
        ctx.fill();
      }
    };

    const updateFilmstrip = (timeMs: number) => {
      const ribbonFill = ribbonFillRef.current;
      const ribbonTop = ribbonTopRef.current;
      const ribbonBottom = ribbonBottomRef.current;
      const ribbonPulse = ribbonPulseRef.current;
      const filmFrames = filmFramesRef.current;
      if (!ribbonFill || !ribbonTop || !ribbonBottom || !ribbonPulse || !filmFrames) return;

      const phase = timeMs * 0.00145;
      const step = 10;
      const topPoints: string[] = [];
      const botPoints: string[] = [];

      for (let x = 0; x <= FILMSTRIP_W; x += step) {
        const y = filmstripWaveY(x, phase);
        const angle = Math.atan(filmstripWaveSlope(x, phase));
        const nx = -Math.sin(angle) * FILMSTRIP_HALF_H;
        const ny = Math.cos(angle) * FILMSTRIP_HALF_H;

        topPoints.push(`${(x - nx).toFixed(1)},${(y - ny).toFixed(1)}`);
        botPoints.push(`${(x + nx).toFixed(1)},${(y + ny).toFixed(1)}`);
      }

      const topD = `M ${topPoints.join(" L ")}`;
      const botD = `M ${botPoints.join(" L ")}`;
      const fillD = `${topD} L ${botPoints.slice().reverse().join(" L ")} Z`;

      ribbonTop.setAttribute("d", topD);
      ribbonBottom.setAttribute("d", botD);
      ribbonFill.setAttribute("d", fillD);

      const frameSpacing = 32;
      const scrollOffset = (timeMs * 0.032) % frameSpacing;
      let innerSvg = "";

      for (let x = scrollOffset; x <= FILMSTRIP_W; x += frameSpacing) {
        const norm = x / FILMSTRIP_W;
        const edgeAlpha = Math.sin(Math.min(Math.max(norm, 0), 1) * Math.PI);
        if (edgeAlpha < 0.08) continue;

        const y = filmstripWaveY(x, phase);
        const angleDeg = (Math.atan(filmstripWaveSlope(x, phase)) * 180) / Math.PI;
        const color =
          norm < 0.5
            ? `rgba(56,189,248,${(edgeAlpha * 0.65).toFixed(2)})`
            : `rgba(52,211,153,${(edgeAlpha * 0.65).toFixed(2)})`;
        const holeColor =
          norm < 0.5
            ? `rgba(125,211,252,${(edgeAlpha * 0.72).toFixed(2)})`
            : `rgba(110,231,183,${(edgeAlpha * 0.72).toFixed(2)})`;

        innerSvg += `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})">`;
        innerSvg += `<line x1="0" y1="${-FILMSTRIP_HALF_H + 1}" x2="0" y2="${FILMSTRIP_HALF_H - 1}" stroke="${color}" stroke-width="1" />`;
        innerSvg += `<rect x="6" y="${-FILMSTRIP_HALF_H + 2.5}" width="5.5" height="2.4" rx="0.6" fill="${holeColor}" />`;
        innerSvg += `<rect x="19" y="${-FILMSTRIP_HALF_H + 2.5}" width="5.5" height="2.4" rx="0.6" fill="${holeColor}" />`;
        innerSvg += `<rect x="6" y="${FILMSTRIP_HALF_H - 4.9}" width="5.5" height="2.4" rx="0.6" fill="${holeColor}" />`;
        innerSvg += `<rect x="19" y="${FILMSTRIP_HALF_H - 4.9}" width="5.5" height="2.4" rx="0.6" fill="${holeColor}" />`;
        innerSvg += `</g>`;
      }
      filmFrames.innerHTML = innerSvg;

      // Traveling luminous pulse sweeping left-to-right across the wave
      const pulseSpan = 160;
      const pulseHead = ((timeMs * 0.24) % (FILMSTRIP_W + pulseSpan * 2)) - pulseSpan;
      const pPoints: string[] = [];
      for (let x = Math.max(0, pulseHead - pulseSpan); x <= Math.min(FILMSTRIP_W, pulseHead); x += 8) {
        pPoints.push(`${x.toFixed(1)},${filmstripWaveY(x, phase).toFixed(1)}`);
      }
      if (pPoints.length > 1) {
        ribbonPulse.setAttribute("d", `M ${pPoints.join(" L ")}`);
        ribbonPulse.setAttribute("stroke-opacity", "0.88");
      } else {
        ribbonPulse.setAttribute("d", "");
      }
    };

    const tick = (timeMs: number) => {
      drawGlobeAndParticles(timeMs);
      updateFilmstrip(timeMs);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("resize", onResize);
      window.cancelAnimationFrame(rafId);
    };
  }, [visible]);

  if (!visible) return null;

  const clampedPct = Math.max(0, Math.min(100, Math.round(progressPercent)));
  const hasRightPanel = Boolean(rightSlot);

  const metalGradId = `stitch-metal-${uid}`;
  const sheenGradId = `stitch-sheen-${uid}`;
  const wordmarkClipId = `stitch-wm-clip-${uid}`;
  const textGlowId = `stitch-txt-glow-${uid}`;
  const ribbonGradId = `stitch-ribbon-${uid}`;
  const ribbonFillGradId = `stitch-ribbon-fill-${uid}`;
  const pulseGlowId = `stitch-pulse-glow-${uid}`;

  return (
    <div
      className={`fixed inset-0 z-[400] flex items-center justify-center text-zinc-100 select-none overflow-hidden transition-opacity duration-400 ${
        fadingOut ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
      style={{
        background:
          "radial-gradient(circle at 50% 48%, rgba(16, 36, 52, 0.42) 0%, rgba(10, 18, 26, 0.94) 48%, #04060a 100%)",
      }}
      role="status"
      aria-live="polite"
      aria-label="Starting StitchDVR"
    >
      {/* 1. Fullscreen High-DPI HTML5 Canvas: Rotating 3D Wireframe Globe + Particles */}
      <canvas
        ref={bgCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full z-[1]"
      />

      {/* 2. Anamorphic Lens Flare Streaks & Breathing Central Halo */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-[2]" aria-hidden="true">
        <div className="stitch-splash-flare stitch-splash-flare-1" />
        <div className="stitch-splash-flare stitch-splash-flare-2" />
        <div className="stitch-splash-flare stitch-splash-flare-3" />
        <div className="stitch-splash-flare stitch-splash-flare-4" />
      </div>
      <div
        aria-hidden="true"
        className="stitch-splash-center-glow pointer-events-none fixed z-[2] rounded-full blur-[28px]"
        style={{
          width: "min(72vw, 860px)",
          height: "min(38vh, 320px)",
          background:
            "radial-gradient(ellipse at center, rgba(56, 189, 248, 0.14) 0%, rgba(52, 211, 153, 0.06) 45%, transparent 72%)",
        }}
      />

      {/* Subtle cinematic vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[3]"
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 45%, rgba(2, 4, 8, 0.65) 100%)",
        }}
      />

      {/* Main Content Layout */}
      <div
        className={`relative z-10 w-full max-h-full overflow-y-auto px-6 py-8 flex items-center justify-center gap-8 transition-all duration-300 ${
          hasRightPanel
            ? "max-w-[1160px] flex-col lg:flex-row lg:items-center"
            : "max-w-[920px] flex-col"
        }`}
      >
        <div className="stitch-splash-stage-in w-full max-w-[780px] flex flex-col items-center shrink-0">
          {/* 3. Crisp Vector Wordmark with Animated Metallic Sheen */}
          <svg
            className="w-full max-w-[720px] h-auto overflow-visible"
            viewBox="0 0 820 155"
            role="img"
            aria-label="StitchDVR"
            style={{
              filter:
                "drop-shadow(0 0 18px rgba(255, 255, 255, 0.22)) drop-shadow(0 0 38px rgba(56, 189, 248, 0.28))",
            }}
          >
            <defs>
              <linearGradient id={metalGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="48%" stopColor="#f1f5f9" />
                <stop offset="56%" stopColor="#cbd5e1" />
                <stop offset="100%" stopColor="#94a3b8" />
              </linearGradient>

              <linearGradient id={sheenGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                <stop offset="35%" stopColor="rgba(56,189,248,0.14)" />
                <stop offset="50%" stopColor="rgba(255,255,255,0.95)" />
                <stop offset="65%" stopColor="rgba(52,211,153,0.16)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>

              <clipPath id={wordmarkClipId}>
                <text x="410" y="78" className="stitch-splash-wordmark-text">
                  StitchDVR
                </text>
              </clipPath>

              <filter id={textGlowId} x="-20%" y="-40%" width="140%" height="180%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <text
              x="410"
              y="78"
              className="stitch-splash-wordmark-text"
              fill={`url(#${metalGradId})`}
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="0.7"
              filter={`url(#${textGlowId})`}
            >
              StitchDVR
            </text>

            <g clipPath={`url(#${wordmarkClipId})`}>
              <rect
                x="-260"
                y="-20"
                width="220"
                height="200"
                fill={`url(#${sheenGradId})`}
                transform="skewX(-22)"
              >
                <animate
                  attributeName="x"
                  from="-280"
                  to="1020"
                  dur="4.8s"
                  repeatCount="indefinite"
                  calcMode="spline"
                  keySplines="0.4 0 0.2 1"
                />
              </rect>
            </g>
          </svg>

          {/* 4. Procedural 60fps Sinusoidal Filmstrip Ribbon */}
          <div className="relative w-full max-w-[700px] -mt-2 overflow-visible">
            <svg
              className="w-full h-auto block overflow-visible"
              viewBox={`0 0 ${FILMSTRIP_W} ${FILMSTRIP_H}`}
              aria-hidden="true"
              style={{
                filter:
                  "drop-shadow(0 0 10px rgba(56, 189, 248, 0.45)) drop-shadow(0 0 22px rgba(52, 211, 153, 0.28))",
              }}
            >
              <defs>
                <linearGradient id={ribbonGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="rgba(56,189,248,0)" />
                  <stop offset="16%" stopColor="rgba(56,189,248,0.85)" />
                  <stop offset="50%" stopColor="rgba(45,212,191,0.95)" />
                  <stop offset="84%" stopColor="rgba(52,211,153,0.85)" />
                  <stop offset="100%" stopColor="rgba(52,211,153,0)" />
                </linearGradient>

                <linearGradient id={ribbonFillGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="rgba(56,189,248,0)" />
                  <stop offset="22%" stopColor="rgba(56,189,248,0.12)" />
                  <stop offset="50%" stopColor="rgba(45,212,191,0.18)" />
                  <stop offset="78%" stopColor="rgba(52,211,153,0.12)" />
                  <stop offset="100%" stopColor="rgba(52,211,153,0)" />
                </linearGradient>

                <filter id={pulseGlowId} x="-30%" y="-80%" width="160%" height="260%">
                  <feGaussianBlur stdDeviation="4.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <path ref={ribbonFillRef} fill={`url(#${ribbonFillGradId})`} />
              <path
                ref={ribbonTopRef}
                fill="none"
                stroke={`url(#${ribbonGradId})`}
                strokeWidth="1.35"
              />
              <path
                ref={ribbonBottomRef}
                fill="none"
                stroke={`url(#${ribbonGradId})`}
                strokeWidth="1.35"
              />
              <g ref={filmFramesRef} />
              <path
                ref={ribbonPulseRef}
                fill="none"
                stroke="#e0f2fe"
                strokeWidth="2.6"
                strokeLinecap="round"
                filter={`url(#${pulseGlowId})`}
              />
            </svg>
          </div>

          {/* Creator Attribution + Discrete Links */}
          <div className="mt-4 flex flex-col items-center gap-2.5">
            <p className="text-[12.5px] tracking-[0.14em] uppercase text-slate-400/90 font-medium">
              By <span className="text-slate-100 font-semibold">DavidSunshine867</span>
            </p>

            <div className="flex items-center gap-2.5">
              <a
                href={YOUTUBE_URL}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11.5px] font-medium text-slate-200 hover:text-white bg-slate-900/55 hover:bg-red-950/55 border border-slate-700/60 hover:border-red-500/45 backdrop-blur-md transition-colors"
                title="Open DavidSunshine867 on YouTube"
              >
                <PlayCircle className="w-3.5 h-3.5 text-red-400" />
                <span>YouTube</span>
              </a>

              <a
                href={WEBSITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11.5px] font-medium text-slate-200 hover:text-white bg-slate-900/55 hover:bg-emerald-950/50 border border-slate-700/60 hover:border-emerald-500/45 backdrop-blur-md transition-colors"
                title="Visit www.ds867.com"
              >
                <Globe className="w-3.5 h-3.5 text-emerald-400" />
                <span>www.ds867.com</span>
              </a>
            </div>
          </div>

          {/* Safe Mode notice when S key is held during startup */}
          {isSafeMode && (
            <div className="mt-5 w-full max-w-[440px] rounded-xl bg-amber-950/75 border border-amber-500/50 backdrop-blur-md px-4 py-3 shadow-lg flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="text-[13px] font-semibold text-amber-100">
                  Loading in Safe Mode
                </div>
                <p className="text-[12px] text-amber-200/85 leading-relaxed">
                  {safeModeMessage ||
                    "The 'S' key was held during startup. StitchDVR is starting fresh and will not resume your previous session, album, map, or player."}
                </p>
              </div>
            </div>
          )}

          {/* Real Boot Checklist + Glowing Vector Progress Track */}
          <div
            className={`${isSafeMode ? "mt-3" : "mt-6"} w-full max-w-[440px] rounded-xl bg-slate-950/55 backdrop-blur-md border ${
              isSafeMode ? "border-amber-500/35" : "border-slate-700/50"
            } px-4 py-3.5 shadow-[0_18px_50px_rgba(0,0,0,0.45)]`}
          >
            <div className="space-y-2.5">
              {stages.map((stage) => (
                <div
                  key={stage.id}
                  className="flex items-center justify-between gap-3 text-[12.5px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {stage.status === "done" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : stage.status === "loading" ? (
                      <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                    ) : stage.status === "background" ? (
                      <Loader2 className="w-4 h-4 text-amber-400/90 animate-spin shrink-0" />
                    ) : stage.status === "skipped" ? (
                      <MinusCircle className="w-4 h-4 text-slate-600 shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-slate-700 shrink-0" />
                    )}
                    <span
                      className={`truncate font-medium ${
                        stage.status === "done"
                          ? "text-slate-200"
                          : stage.status === "loading"
                            ? "text-white"
                            : stage.status === "skipped"
                              ? "text-slate-500"
                              : "text-slate-400"
                      }`}
                    >
                      {stage.label}
                    </span>
                  </div>

                  <span className="text-[11px] font-mono text-slate-400/80 shrink-0">
                    {stage.detail ||
                      (stage.status === "done"
                        ? "Ready"
                        : stage.status === "loading"
                          ? "Loading..."
                          : stage.status === "background"
                            ? "Background"
                            : stage.status === "skipped"
                              ? "Skipped"
                              : "Queued")}
                  </span>
                </div>
              ))}
            </div>

            {/* Glowing Progress Bar with Shimmering Tip */}
            <div className="mt-3.5 relative h-[3px] w-full rounded-full bg-slate-400/20 overflow-hidden">
              <div
                className={`relative h-full rounded-full transition-[width] duration-220 ease-out ${
                  isSafeMode
                    ? "bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500"
                    : "bg-gradient-to-r from-sky-400 via-teal-400 to-emerald-400"
                }`}
                style={{
                  width: `${clampedPct}%`,
                  boxShadow: isSafeMode
                    ? "0 0 12px rgba(245, 158, 11, 0.75)"
                    : "0 0 12px rgba(56, 189, 248, 0.75), 0 0 20px rgba(52, 211, 153, 0.45)",
                }}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 blur-[1px]"
                  style={{
                    background:
                      "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.9) 100%)",
                  }}
                />
              </div>
            </div>
          </div>

          {/* Footer metadata + discrete Skip */}
          <div className="mt-3 w-full max-w-[440px] flex items-center justify-between px-1">
            <span className="text-[10.5px] font-mono text-slate-500 tabular-nums">
              {versionLabel} · {clampedPct}%
            </span>
            <button
              type="button"
              onClick={onSkip}
              className={`inline-flex items-center gap-1 text-[11px] transition-colors cursor-pointer ${
                isSafeMode
                  ? "text-amber-300/90 hover:text-amber-100"
                  : "text-slate-400 hover:text-slate-100"
              }`}
              title={
                isSafeMode
                  ? "Dismiss splash and enter Safe Mode now"
                  : "Skip loading screen and continue immediately"
              }
            >
              <span>{isSafeMode ? "Enter Safe Mode now" : "Continue now"}</span>
              <SkipForward className="w-3 h-3" />
            </button>
          </div>
        </div>

        {hasRightPanel && (
          <div className="w-full max-w-[480px] shrink-0 animate-in fade-in slide-in-from-right-4 duration-200">
            {rightSlot}
          </div>
        )}
      </div>

      {/* Subtle corner badge matching the animated splash screen */}
      <div className="pointer-events-none fixed bottom-4 right-5 z-[5] hidden sm:block text-[10.5px] uppercase tracking-[0.08em] text-slate-400/35">
        StitchDVR Engine
      </div>
    </div>
  );
};

interface SafeModePromptModalProps {
  visible: boolean;
  crashCount: number;
  lastReason: string | null;
  onChooseSafeMode: () => void;
  onChooseNoMap: () => void;
  onChooseNormal: () => void;
}

export const SafeModePromptModal: React.FC<SafeModePromptModalProps> = ({
  visible,
  crashCount,
  lastReason,
  onChooseSafeMode,
  onChooseNoMap,
  onChooseNormal,
}) => {
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-[450] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 text-zinc-100">
      <div className="w-full max-w-[480px] rounded-2xl bg-zinc-950 border border-amber-500/40 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
        <div className="px-5 pt-5 pb-4 border-b border-zinc-800/80 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[16px] font-semibold text-white">
              Startup Recovery — Safe Mode
            </h2>
            <p className="text-[12.5px] text-zinc-400 leading-relaxed">
              StitchDVR didn&apos;t finish starting cleanly on the last{" "}
              <span className="text-amber-300 font-semibold">{crashCount}</span> launches
              {lastReason ? ` (${lastReason})` : ""}. Nothing has been loaded yet so you
              can safely recover.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-2.5">
          <button
            type="button"
            onClick={onChooseSafeMode}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/45 text-left transition-colors cursor-pointer"
          >
            <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold text-amber-100">
                Load in Safe Mode (Recommended)
              </div>
              <div className="text-[11.5px] text-amber-200/75">
                Skip auto-loading albums, player media, and the map so you can export your config or remove problematic albums.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onChooseNoMap}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-left transition-colors cursor-pointer"
          >
            <Ban className="w-5 h-5 text-cyan-400 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold text-zinc-100">
                Load Without Map
              </div>
              <div className="text-[11.5px] text-zinc-400">
                Resume normally, but skip loading map data in case the map caused the crash.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onChooseNormal}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl bg-zinc-900/50 hover:bg-zinc-800/70 border border-zinc-800 text-left transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 text-zinc-400 shrink-0" />
            <div>
              <div className="text-[12.5px] font-medium text-zinc-300">
                Try Normal Launch
              </div>
              <div className="text-[11px] text-zinc-500">
                Reset crash counter and load albums, configuration, and map as usual.
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
