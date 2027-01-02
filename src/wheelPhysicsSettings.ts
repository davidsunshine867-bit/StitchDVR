import { useEffect, useState } from "react";

export type WheelPhysicsAxis = "map" | "zoom" | "scrub";

export interface WheelAxisPhysics {
  enabled: boolean;
  /** Base step scale applied on every wheel event (1.0 = original rate). */
  baseMultiplier: number;
  /** Enable exponential step acceleration as wheel cadence speeds up. */
  accelEnabled: boolean;
  /** Curvature / aggressiveness of exponential ramp (0 = off, 3 = very aggressive). */
  accelStrength: number;
  /** Maximum multiplier reached during rapid wheel bursts. */
  maxAccelMultiplier: number;
  /** Enable heavy jog-wheel coasting momentum after fast flicks. */
  momentumEnabled: boolean;
  /** How strongly a flick carries into coasting velocity. */
  momentumStrength: number;
  /** Per-60Hz-frame velocity retention (0.82 = quick stop, 0.97 = heavy flywheel). */
  friction: number;
  /** Minimum smoothed clicks/sec required to trigger coasting momentum. */
  flickMinRate: number;
}

export interface WheelPhysicsConfig {
  map: WheelAxisPhysics;
  zoom: WheelAxisPhysics;
  scrub: WheelAxisPhysics;
}

export const WHEEL_PHYSICS_STORAGE_KEY = "stitch_dvr_wheel_physics_v1";
export const WHEEL_PHYSICS_SETTINGS_EVENT = "stitch-dvr-wheel-physics-changed";

export const DEFAULT_WHEEL_PHYSICS_CONFIG: WheelPhysicsConfig = {
  map: {
    enabled: true,
    baseMultiplier: 1.0,
    accelEnabled: true,
    accelStrength: 1.35,
    maxAccelMultiplier: 10.0,
    momentumEnabled: true,
    momentumStrength: 1.05,
    friction: 0.92,
    flickMinRate: 3.2,
  },
  zoom: {
    enabled: true,
    baseMultiplier: 1.0,
    accelEnabled: true,
    accelStrength: 0.85,
    maxAccelMultiplier: 4.5,
    momentumEnabled: true,
    momentumStrength: 0.75,
    friction: 0.88,
    flickMinRate: 3.8,
  },
  scrub: {
    enabled: true,
    baseMultiplier: 1.0,
    accelEnabled: true,
    accelStrength: 1.15,
    maxAccelMultiplier: 8.0,
    momentumEnabled: true,
    momentumStrength: 0.85,
    friction: 0.90,
    flickMinRate: 3.6,
  },
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function sanitizeAxis(
  raw: Partial<WheelAxisPhysics> | undefined,
  fallback: WheelAxisPhysics,
): WheelAxisPhysics {
  if (!raw || typeof raw !== "object") return { ...fallback };
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : fallback.enabled,
    baseMultiplier: clamp(
      typeof raw.baseMultiplier === "number" ? raw.baseMultiplier : fallback.baseMultiplier,
      0.25,
      4.0,
    ),
    accelEnabled:
      typeof raw.accelEnabled === "boolean" ? raw.accelEnabled : fallback.accelEnabled,
    accelStrength: clamp(
      typeof raw.accelStrength === "number" ? raw.accelStrength : fallback.accelStrength,
      0.0,
      3.0,
    ),
    maxAccelMultiplier: clamp(
      typeof raw.maxAccelMultiplier === "number"
        ? raw.maxAccelMultiplier
        : fallback.maxAccelMultiplier,
      1.0,
      24.0,
    ),
    momentumEnabled:
      typeof raw.momentumEnabled === "boolean"
        ? raw.momentumEnabled
        : fallback.momentumEnabled,
    momentumStrength: clamp(
      typeof raw.momentumStrength === "number"
        ? raw.momentumStrength
        : fallback.momentumStrength,
      0.1,
      2.5,
    ),
    friction: clamp(
      typeof raw.friction === "number" ? raw.friction : fallback.friction,
      0.8,
      0.975,
    ),
    flickMinRate: clamp(
      typeof raw.flickMinRate === "number" ? raw.flickMinRate : fallback.flickMinRate,
      1.2,
      12.0,
    ),
  };
}

let cachedConfig: WheelPhysicsConfig | null = null;

export function getWheelPhysicsConfig(): WheelPhysicsConfig {
  if (cachedConfig) return cachedConfig;
  try {
    const raw = localStorage.getItem(WHEEL_PHYSICS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WheelPhysicsConfig>;
      cachedConfig = {
        map: sanitizeAxis(parsed.map, DEFAULT_WHEEL_PHYSICS_CONFIG.map),
        zoom: sanitizeAxis(parsed.zoom, DEFAULT_WHEEL_PHYSICS_CONFIG.zoom),
        scrub: sanitizeAxis(parsed.scrub, DEFAULT_WHEEL_PHYSICS_CONFIG.scrub),
      };
      return cachedConfig;
    }
  } catch {
    // Ignore storage read/parse errors and fall back to defaults
  }
  cachedConfig = {
    map: { ...DEFAULT_WHEEL_PHYSICS_CONFIG.map },
    zoom: { ...DEFAULT_WHEEL_PHYSICS_CONFIG.zoom },
    scrub: { ...DEFAULT_WHEEL_PHYSICS_CONFIG.scrub },
  };
  return cachedConfig;
}

function persistAndEmit(next: WheelPhysicsConfig): WheelPhysicsConfig {
  cachedConfig = next;
  try {
    localStorage.setItem(WHEEL_PHYSICS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  try {
    window.dispatchEvent(
      new CustomEvent<WheelPhysicsConfig>(WHEEL_PHYSICS_SETTINGS_EVENT, { detail: next }),
    );
  } catch {
    // Ignore if window unavailable
  }
  return next;
}

export function saveWheelPhysicsProfile(
  axis: WheelPhysicsAxis,
  patch: Partial<WheelAxisPhysics>,
): WheelPhysicsConfig {
  const cur = getWheelPhysicsConfig();
  const nextAxis = sanitizeAxis(
    { ...cur[axis], ...patch },
    DEFAULT_WHEEL_PHYSICS_CONFIG[axis],
  );
  return persistAndEmit({
    ...cur,
    [axis]: nextAxis,
  });
}

export function resetWheelPhysicsProfile(axis: WheelPhysicsAxis): WheelPhysicsConfig {
  const cur = getWheelPhysicsConfig();
  return persistAndEmit({
    ...cur,
    [axis]: { ...DEFAULT_WHEEL_PHYSICS_CONFIG[axis] },
  });
}

export function resetAllWheelPhysics(): WheelPhysicsConfig {
  return persistAndEmit({
    map: { ...DEFAULT_WHEEL_PHYSICS_CONFIG.map },
    zoom: { ...DEFAULT_WHEEL_PHYSICS_CONFIG.zoom },
    scrub: { ...DEFAULT_WHEEL_PHYSICS_CONFIG.scrub },
  });
}

export function useWheelPhysicsConfig(): WheelPhysicsConfig {
  const [config, setConfig] = useState<WheelPhysicsConfig>(() => getWheelPhysicsConfig());

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<WheelPhysicsConfig>).detail;
      if (detail) setConfig(detail);
      else setConfig(getWheelPhysicsConfig());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === WHEEL_PHYSICS_STORAGE_KEY) {
        cachedConfig = null;
        setConfig(getWheelPhysicsConfig());
      }
    };
    window.addEventListener(WHEEL_PHYSICS_SETTINGS_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WHEEL_PHYSICS_SETTINGS_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return config;
}

/**
 * Computes the exponential acceleration multiplier for a given wheel event cadence
 * (events per second). Slow deliberate clicks (<= ~2.2/sec) always stay at 1.0 * baseMultiplier.
 */
export function computeWheelAccelMultiplier(
  ratePerSec: number,
  profile: WheelAxisPhysics,
): number {
  if (!profile.enabled || !profile.accelEnabled || profile.accelStrength <= 0) {
    return profile.enabled ? profile.baseMultiplier : 1.0;
  }
  const slowFloor = 2.2; // <= ~2 clicks/sec keeps exact base rate
  const fastSpan = 6.5; // ~8.7 clicks/sec is normalized 1.0
  if (ratePerSec <= slowFloor) return profile.baseMultiplier;
  const norm = clamp((ratePerSec - slowFloor) / fastSpan, 0, 2.8);
  // Smooth exponential ramp that starts cleanly at 1.0 with zero sudden jump
  const expBoost = Math.pow(1 + profile.accelStrength, norm * 2.15) - 1;
  const mult = Math.min(profile.maxAccelMultiplier, 1 + expBoost);
  return mult * profile.baseMultiplier;
}

export interface WheelImpulseResult {
  /** Signed acceleration multiplier to apply to this event's base step. */
  multiplier: number;
  /** Current smoothed wheel spin rate (events/sec). */
  ratePerSec: number;
  /** Whether this event crossed the flick threshold and should impart momentum. */
  shouldCoast: boolean;
  /** Suggested momentum velocity boost in "units per 60Hz frame". */
  momentumBoost: number;
  /** True when direction reversed compared to previous spin. */
  reversed: boolean;
}

/**
 * Lightweight reusable impulse tracker + frame-rate-independent flywheel momentum
 * controller. Safe to keep in a React ref for Map, Globe, Zoom, and Scrub wheels.
 */
export class WheelMomentumController {
  private lastEventMs = 0;
  private lastDir = 0;
  private smoothedRate = 0;
  private velocity = 0; // signed units per second
  private rafId: number | null = null;
  private lastFrameMs = 0;

  public registerWheel(
    dir: number,
    baseDeltaPerTick: number,
    profile: WheelAxisPhysics,
    nowMs: number = performance.now(),
  ): WheelImpulseResult {
    const sign = dir === 0 ? 0 : dir > 0 ? 1 : -1;
    const rawDt = this.lastEventMs > 0 ? nowMs - this.lastEventMs : 1000;
    const reversed = sign !== 0 && this.lastDir !== 0 && sign !== this.lastDir;

    if (reversed) {
      // Opposite direction immediately kills residual spin and restarts ramp
      this.velocity = 0;
      this.smoothedRate = 0;
      this.stopAnimation();
    }

    if (rawDt > 380) {
      this.smoothedRate = 0;
    }

    // Clamp tiny trackpad bursts so a single high-freq burst doesn't instantly peg max
    const clampedDt = clamp(rawDt, 16, 1200);
    const instantRate = rawDt > 380 ? 1.0 : 1000 / clampedDt;
    this.smoothedRate =
      this.smoothedRate <= 0
        ? instantRate
        : this.smoothedRate * 0.42 + instantRate * 0.58;

    this.lastEventMs = nowMs;
    if (sign !== 0) this.lastDir = sign;

    const multiplier = computeWheelAccelMultiplier(this.smoothedRate, profile);
    const stepDelta = Math.abs(baseDeltaPerTick) * multiplier;
    const shouldCoast =
      profile.enabled &&
      profile.momentumEnabled &&
      sign !== 0 &&
      this.smoothedRate >= profile.flickMinRate;

    // Velocity in units/sec, scaled smoothly by how far above the flick threshold we spun
    let momentumBoost = 0;
    if (shouldCoast) {
      const excess = clamp(
        (this.smoothedRate - profile.flickMinRate) / 8.0 + 0.55,
        0.35,
        2.6,
      );
      momentumBoost = sign * stepDelta * 6.0 * profile.momentumStrength * excess;
    }

    return {
      multiplier,
      ratePerSec: this.smoothedRate,
      shouldCoast,
      momentumBoost,
      reversed,
    };
  }

  public addMomentum(
    boostUnitsPerSec: number,
    maxAbsVelocity: number,
    profile: WheelAxisPhysics,
    onStep: (deltaUnits: number) => boolean | void,
    onStop?: () => void,
  ): void {
    if (!profile.enabled || !profile.momentumEnabled || !Number.isFinite(boostUnitsPerSec)) {
      return;
    }
    if (this.velocity !== 0 && Math.sign(boostUnitsPerSec) !== Math.sign(this.velocity)) {
      this.velocity = boostUnitsPerSec;
    } else {
      // Blend + add impulse so repeated flicks build heavy flywheel energy smoothly
      this.velocity = clamp(
        this.velocity * 0.58 + boostUnitsPerSec,
        -maxAbsVelocity,
        maxAbsVelocity,
      );
    }

    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();

    const minSpeed = Math.max(1e-5, maxAbsVelocity * 0.0025);
    const tick = (now: number) => {
      const dtSec = clamp((now - this.lastFrameMs) / 1000, 0.001, 0.05);
      this.lastFrameMs = now;

      const deltaUnits = this.velocity * dtSec;
      const keepGoing = onStep(deltaUnits);

      // Frame-rate-independent exponential decay matching a heavy spinning wheel
      const decay = Math.pow(profile.friction, dtSec * 60);
      this.velocity *= decay;

      if (keepGoing === false || Math.abs(this.velocity) < minSpeed) {
        this.velocity = 0;
        this.rafId = null;
        onStop?.();
        return;
      }

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  public stopAnimation(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public cancel(): void {
    this.stopAnimation();
    this.velocity = 0;
    this.smoothedRate = 0;
  }

  public isCoasting(): boolean {
    return this.rafId !== null && this.velocity !== 0;
  }
}
