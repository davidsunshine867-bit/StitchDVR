import { VideoFile } from "./types";
import { resolveVideoDiskPath } from "./exiftoolService";

export interface ExifToolExportPin {
  video: VideoFile;
  lat: number;
  lon: number;
  alt?: number | null;
  placeName?: string | null;
}

function getFilePathForScript(video: VideoFile): string {
  const disk = resolveVideoDiskPath(video);
  if (disk) return disk;
  return video.relativePath || video.file?.webkitRelativePath || video.name || "media_file";
}

function toExifRef(val: number, pos: string, neg: string): { abs: string; ref: string } {
  return {
    abs: Math.abs(val).toFixed(6),
    ref: val >= 0 ? pos : neg,
  };
}

function escapePowerShellDouble(s: string): string {
  return s.replace(/`/g, "``").replace(/\$/g, "`$").replace(/"/g, '`"');
}

function escapeBashSingle(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

function escapeCsvCell(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Generates a Windows PowerShell script (.ps1) that safely invokes ExifTool
 * to permanently write GPS coordinates into each selected file's metadata.
 */
export function buildExifToolPowerShellScript(
  pins: ExifToolExportPin[],
  options?: { keepBackup?: boolean },
): string {
  const keepBackup = options?.keepBackup !== false;
  const overwriteFlag = keepBackup ? "" : " -overwrite_original";
  const lines: string[] = [
    "# StitchDVR Batch ExifTool GPS Write Script (Windows PowerShell)",
    `# Generated: ${new Date().toISOString()} | Items: ${pins.length}`,
    "# Requirement: exiftool must be installed and available on PATH.",
    "$ErrorActionPreference = 'Continue'",
    "",
  ];
  for (const p of pins) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const filePath = getFilePathForScript(p.video);
    const lat = toExifRef(p.lat, "N", "S");
    const lon = toExifRef(p.lon, "E", "W");
    const altPart =
      p.alt != null && Number.isFinite(p.alt)
        ? ` -GPSAltitude=${Math.abs(p.alt).toFixed(1)} -GPSAltitudeRef=${p.alt >= 0 ? 0 : 1}`
        : "";
    lines.push(
      `exiftool${overwriteFlag} -GPSLatitude=${lat.abs} -GPSLatitudeRef=${lat.ref} -GPSLongitude=${lon.abs} -GPSLongitudeRef=${lon.ref}${altPart} "${escapePowerShellDouble(filePath)}"`,
    );
  }
  lines.push("");
  lines.push(`Write-Host "Done writing GPS metadata to ${pins.length} file(s)." -ForegroundColor Green`);
  return lines.join("\r\n");
}

/**
 * Generates a macOS/Linux Bash script (.sh) that safely invokes ExifTool
 * to permanently write GPS coordinates into each selected file's metadata.
 */
export function buildExifToolBashScript(
  pins: ExifToolExportPin[],
  options?: { keepBackup?: boolean },
): string {
  const keepBackup = options?.keepBackup !== false;
  const overwriteFlag = keepBackup ? "" : " -overwrite_original";
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "# StitchDVR Batch ExifTool GPS Write Script (macOS / Linux)",
    `# Generated: ${new Date().toISOString()} | Items: ${pins.length}`,
    "# Requirement: exiftool must be installed and available on PATH.",
    "set -u",
    "",
  ];
  for (const p of pins) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const filePath = getFilePathForScript(p.video);
    const lat = toExifRef(p.lat, "N", "S");
    const lon = toExifRef(p.lon, "E", "W");
    const altPart =
      p.alt != null && Number.isFinite(p.alt)
        ? ` -GPSAltitude=${Math.abs(p.alt).toFixed(1)} -GPSAltitudeRef=${p.alt >= 0 ? 0 : 1}`
        : "";
    lines.push(
      `exiftool${overwriteFlag} -GPSLatitude=${lat.abs} -GPSLatitudeRef=${lat.ref} -GPSLongitude=${lon.abs} -GPSLongitudeRef=${lon.ref}${altPart} ${escapeBashSingle(filePath)}`,
    );
  }
  lines.push("");
  lines.push(`echo "Done writing GPS metadata to ${pins.length} file(s)."`);
  return lines.join("\n");
}

/**
 * Generates an ExifTool CSV import file compatible with:
 *   exiftool -csv=stitchdvr_gps.csv -r .
 */
export function buildExifToolCsv(pins: ExifToolExportPin[]): string {
  const headers = [
    "SourceFile",
    "GPSLatitude",
    "GPSLatitudeRef",
    "GPSLongitude",
    "GPSLongitudeRef",
    "GPSAltitude",
    "GPSAltitudeRef",
  ];
  const rows = pins
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
    .map((p) => {
      const filePath = getFilePathForScript(p.video);
      const lat = toExifRef(p.lat, "N", "S");
      const lon = toExifRef(p.lon, "E", "W");
      const hasAlt = p.alt != null && Number.isFinite(p.alt);
      return [
        filePath,
        lat.abs,
        lat.ref,
        lon.abs,
        lon.ref,
        hasAlt ? Math.abs(p.alt!).toFixed(1) : "",
        hasAlt ? String(p.alt! >= 0 ? 0 : 1) : "",
      ]
        .map(escapeCsvCell)
        .join(",");
    });
  return [headers.join(","), ...rows].join("\n");
}

export function downloadTextFile(filename: string, content: string, mimeType: string = "text/plain;charset=utf-8"): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
