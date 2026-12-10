import { useEffect, useState } from "react";
import packageJson from "../../package.json";

export const APP_VERSION_UPDATED_EVENT = "stitchdvr-app-version-updated";

export function normalizeSemver(raw?: string | null): string {
  return String(raw ?? "")
    .trim()
    .replace(/^[vV]+/, "");
}

export const PACKAGE_VERSION: string = normalizeSemver(packageJson?.version) || "1.0.2";

/**
 * Formats a semver string for display:
 * - Normalizes any leading v/V prefix ("1.0.2", "v1.0.2", "V1.0.2" -> "V1.0.2")
 * - "X.Y.0" -> "VX.Y" (e.g. "1.0.0" -> "V1.0", "1.1.0" -> "V1.1")
 * - Non-zero patch -> "VX.Y.Z" (e.g. "1.0.2" -> "V1.0.2")
 */
export function formatDisplayVersion(semver?: string | null): string {
  const cleaned = normalizeSemver(semver);
  if (!cleaned) {
    return formatDisplayVersion(PACKAGE_VERSION);
  }

  const dashIdx = cleaned.indexOf("-");
  const plusIdx = cleaned.indexOf("+");
  let splitIdx = -1;
  if (dashIdx !== -1 && plusIdx !== -1) splitIdx = Math.min(dashIdx, plusIdx);
  else splitIdx = Math.max(dashIdx, plusIdx);

  const core = splitIdx === -1 ? cleaned : cleaned.slice(0, splitIdx);
  const suffix = splitIdx === -1 ? "" : cleaned.slice(splitIdx);
  const parts = core.split(".");

  if (parts.length >= 3 && parts[2] === "0" && !suffix) {
    return `V${parts[0]}.${parts[1]}`;
  }
  return `V${cleaned}`;
}

export const DISPLAY_VERSION: string = formatDisplayVersion(PACKAGE_VERSION);

export interface RuntimeVersionInfo {
  semver: string;
  displayVersion: string;
  tauriSemver: string | null;
  matchesPackage: boolean;
}

let currentRuntimeVersionInfo: RuntimeVersionInfo = {
  semver: PACKAGE_VERSION,
  displayVersion: DISPLAY_VERSION,
  tauriSemver: null,
  matchesPackage: true,
};

let pendingResolutionPromise: Promise<RuntimeVersionInfo> | null = null;

function updateRuntimeVersionCache(next: RuntimeVersionInfo): void {
  const changed =
    currentRuntimeVersionInfo.semver !== next.semver ||
    currentRuntimeVersionInfo.displayVersion !== next.displayVersion ||
    currentRuntimeVersionInfo.tauriSemver !== next.tauriSemver;

  currentRuntimeVersionInfo = next;

  if (changed && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(APP_VERSION_UPDATED_EVENT, { detail: next }),
    );
  }
}

export function getCurrentVersionInfo(): RuntimeVersionInfo {
  return currentRuntimeVersionInfo;
}

export function getCurrentSemver(): string {
  return currentRuntimeVersionInfo.semver;
}

export function getCurrentDisplayVersion(): string {
  return currentRuntimeVersionInfo.displayVersion;
}

/**
 * Resolves the live running application version:
 * - Inside Tauri v2 desktop builds: reads `getVersion()` from `@tauri-apps/api/app`.
 * - Outside Tauri or if `getVersion()` is unavailable: falls back to `package.json`.
 * Updates the shared runtime cache so Settings/About, exports, and updater status stay identical.
 */
export async function resolveRuntimeAppVersion(): Promise<RuntimeVersionInfo> {
  const isTauri =
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  if (!isTauri) {
    const browserInfo: RuntimeVersionInfo = {
      semver: PACKAGE_VERSION,
      displayVersion: DISPLAY_VERSION,
      tauriSemver: null,
      matchesPackage: true,
    };
    updateRuntimeVersionCache(browserInfo);
    return browserInfo;
  }

  if (pendingResolutionPromise) {
    return pendingResolutionPromise;
  }

  pendingResolutionPromise = (async () => {
    try {
      const { getVersion } = await import("@tauri-apps/api/app");
      const rawTauriVersion = await getVersion();
      const tauriSemver = normalizeSemver(rawTauriVersion);

      if (!tauriSemver) {
        const fallbackInfo: RuntimeVersionInfo = {
          semver: PACKAGE_VERSION,
          displayVersion: DISPLAY_VERSION,
          tauriSemver: null,
          matchesPackage: true,
        };
        updateRuntimeVersionCache(fallbackInfo);
        return fallbackInfo;
      }

      const matchesPackage = tauriSemver === PACKAGE_VERSION;
      const resolvedInfo: RuntimeVersionInfo = {
        semver: tauriSemver,
        displayVersion: formatDisplayVersion(tauriSemver),
        tauriSemver,
        matchesPackage,
      };
      updateRuntimeVersionCache(resolvedInfo);
      return resolvedInfo;
    } catch {
      const fallbackInfo: RuntimeVersionInfo = {
        semver: PACKAGE_VERSION,
        displayVersion: DISPLAY_VERSION,
        tauriSemver: null,
        matchesPackage: true,
      };
      updateRuntimeVersionCache(fallbackInfo);
      return fallbackInfo;
    } finally {
      pendingResolutionPromise = null;
    }
  })();

  return pendingResolutionPromise;
}

/**
 * React hook subscribing to the live running application version.
 * Starts with the current resolved version (package.json fallback) and automatically
 * updates all UI consumers if Tauri's live `getVersion()` differs.
 */
export function useAppVersion(): RuntimeVersionInfo {
  const [info, setInfo] = useState<RuntimeVersionInfo>(() => getCurrentVersionInfo());

  useEffect(() => {
    let active = true;
    const handleUpdated = (e: Event) => {
      const detail = (e as CustomEvent<RuntimeVersionInfo>)?.detail;
      if (active && detail) {
        setInfo(detail);
      }
    };

    window.addEventListener(APP_VERSION_UPDATED_EVENT, handleUpdated);
    void resolveRuntimeAppVersion().then((resolved) => {
      if (active) {
        setInfo(resolved);
      }
    });

    return () => {
      active = false;
      window.removeEventListener(APP_VERSION_UPDATED_EVENT, handleUpdated);
    };
  }, []);

  return info;
}

if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
  void resolveRuntimeAppVersion();
}
