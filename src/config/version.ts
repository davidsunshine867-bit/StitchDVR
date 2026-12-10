import packageJson from "../../package.json";

export const PACKAGE_VERSION: string = String(packageJson?.version || "1.0.0").trim();

/**
 * Formats a semver string for display:
 * - "X.Y.0" -> "VX.Y" (e.g. "1.0.0" -> "V1.0", "1.1.0" -> "V1.1")
 * - Non-zero patch -> "VX.Y.Z" (e.g. "1.1.2" -> "V1.1.2")
 */
export function formatDisplayVersion(semver: string): string {
  const cleaned = String(semver || "")
    .trim()
    .replace(/^[vV]/, "");
  if (!cleaned) return "V1.0";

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

/**
 * Cross-checks package.json version against Tauri's runtime app version when
 * running inside the Tauri v2 desktop container. Fails safely in plain browsers.
 */
export async function resolveRuntimeAppVersion(): Promise<RuntimeVersionInfo> {
  const isTauri =
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  if (!isTauri) {
    return {
      semver: PACKAGE_VERSION,
      displayVersion: DISPLAY_VERSION,
      tauriSemver: null,
      matchesPackage: true,
    };
  }

  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    const tauriSemver = String((await getVersion()) || "").trim();
    const matchesPackage = tauriSemver === PACKAGE_VERSION;
    if (tauriSemver && !matchesPackage) {
      console.warn(
        `[Version] package.json (${PACKAGE_VERSION}) differs from Tauri app version (${tauriSemver}).`,
      );
    }
    return {
      semver: tauriSemver || PACKAGE_VERSION,
      displayVersion: tauriSemver
        ? formatDisplayVersion(tauriSemver)
        : DISPLAY_VERSION,
      tauriSemver: tauriSemver || null,
      matchesPackage,
    };
  } catch {
    return {
      semver: PACKAGE_VERSION,
      displayVersion: DISPLAY_VERSION,
      tauriSemver: null,
      matchesPackage: true,
    };
  }
}
