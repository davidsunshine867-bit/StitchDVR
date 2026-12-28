import type { VideoFile } from "./types";
import type { MediaFileDetailsInfo } from "./platformFs";
import { getCachedMediaDetails } from "./mediaDetailsCache";

export type CameraTypeCategory =
  | "Smartphone"
  | "Action Cam"
  | "Drone"
  | "Mirrorless / DSLR"
  | "Compact Camera"
  | "Camcorder"
  | "Dashcam"
  | "Webcam / Screen"
  | "YouTube / Web"
  | "Other"
  | "Unknown";

export const CAMERA_TYPE_OPTIONS: CameraTypeCategory[] = [
  "Smartphone",
  "Action Cam",
  "Drone",
  "Mirrorless / DSLR",
  "Compact Camera",
  "Camcorder",
  "Dashcam",
  "Webcam / Screen",
  "YouTube / Web",
  "Other",
  "Unknown",
];

/**
 * Classifies a camera model string (and optional filename/folder hints) into a consistent
 * Camera Type category shared across Advanced Info panels and Advanced Map Filter.
 */
export function classifyCameraType(
  cameraModel?: string | null,
  fileName?: string | null,
  folderPath?: string | null,
  isYouTube?: boolean,
): CameraTypeCategory {
  if (isYouTube) return "YouTube / Web";

  const model = (cameraModel || "").trim();
  const m = model.toLowerCase();
  const fn = (fileName || "").trim().toLowerCase();
  const fp = (folderPath || "").trim().toLowerCase();

  if (m) {
    if (m.includes("youtube")) return "YouTube / Web";

    // Drone
    if (
      /\b(dji|mavic|phantom|inspire|avata|skydio|autel|matrice|agras|spark|neo|flip|air\s*[23]s?|mini\s*[234]\s*(?:pro)?)\b/.test(
        m,
      ) &&
      !/osmo\s*(action|pocket)/.test(m)
    ) {
      return "Drone";
    }

    // Action Cam
    if (
      /\b(gopro|hero\s*\d*|insta360|osmo\s*(action|pocket)|fdr-x|hdr-as|akaso|sjcam|apeman|campark|yi\s*4k|session|max\s*360|ace\s*pro)\b/.test(
        m,
      )
    ) {
      return "Action Cam";
    }

    // Dashcam
    if (
      /\b(dash\s*cam|dashcam|viofo|blackvue|thinkware|nextbase|70mai|rexing|vantrue|rove\s*r|garmin\s*dash|ddpai|azdome|apeman\s*c)\b/.test(
        m,
      )
    ) {
      return "Dashcam";
    }

    // Smartphone / Tablet
    if (
      /\b(iphone|ipad|pixel|galaxy|sm-[a-z]\d+|oneplus|xiaomi|redmi|poco|huawei|honor|oppo|vivo|realme|motorola|moto\s*g|moto\s*edge|xperia|zenfone|nothing\s*phone|nokia\s*\d|lg\s*[vg]\d|htc\s*u|lumia|blackberry|surface\s*duo|apple\s*watch)\b/.test(
        m,
      )
    ) {
      return "Smartphone";
    }

    // Mirrorless / DSLR
    if (
      /\b(eos|canon\s*r\d|rebel|ilce-|ilca-|a7\s*[a-z]*\d*|a6\d{3}|a9\s*[a-z]*|a1\b|fx\d+|zv-e|nikon\s*z|nikon\s*d\d|d\d{3,4}|fujifilm|x-t\d|x-h\d|x-s\d|x-e\d|x100|gfx\d|lumix\s*(?:s|g|gh)|dc-(?:s|g|gh)|dmc-(?:g|gh)|olympus|om-d|om-[15]|e-m\d|leica\s*(?:sl|m|q)|hasselblad|pentax|sigma\s*fp|blackmagic|bmpcc|red\s*komodo|arri|sony\s*alpha)\b/.test(
        m,
      )
    ) {
      return "Mirrorless / DSLR";
    }

    // Compact Camera
    if (
      /\b(powershot|coolpix|cyber-shot|dsc-|rx100|rx10|rx1\b|zv-1|ricoh\s*gr|tough\s*tg|tz\d+|zs\d+|lx\d+|sx\d+|g7\s*x|g9\s*x|g1\s*x|ixus|elph|kodak\s*pixpro|finepix)\b/.test(
        m,
      )
    ) {
      return "Compact Camera";
    }

    // Camcorder
    if (
      /\b(handycam|vixia|camcorder|hdr-cx|hdr-pj|hdr-xr|hxr-|pxw-|fdr-ax|xa\d{2}|xf\d{2,3}|legria|everio|hc-v|hc-w|hc-x)\b/.test(
        m,
      )
    ) {
      return "Camcorder";
    }

    // Webcam / Screen
    if (
      /\b(webcam|obs|logitech|brio|c920|c922|elgato|facecam|shadowplay|geforce|screen\s*rec|snipping|bandicam|fraps|xbox\s*game|streamlabs|facetime|integrated\s*camera|hd\s*user\s*facing)\b/.test(
        m,
      )
    ) {
      return "Webcam / Screen";
    }

    return "Other";
  }

  // Fallback heuristics only when no cameraModel metadata tag is present
  if (/^(gopr|gp\d+|gh0\d|gx0\d|gl0\d)/.test(fn) || /\bgopro\b|\binsta360\b|\baction\s*cam\b/.test(fp)) {
    return "Action Cam";
  }
  if (/^dji_\d/.test(fn) || /\b(mavic|phantom|drone)\b/.test(fp)) {
    return "Drone";
  }
  if (/\bdash\s*cam\b|\bdashcam\b|\bviofo\b|\bblackvue\b/.test(fp)) {
    return "Dashcam";
  }
  if (/^(screen|recording\s+\d{4}|replay_\d|capture_\d|obs\s)/.test(fn) || /\b(screen\s*recordings?|screenshots?|shadowplay|obs)\b/.test(fp)) {
    return "Webcam / Screen";
  }
  if (/\b(iphone|pixel|android|galaxy|phone)\b/.test(fp)) {
    return "Smartphone";
  }
  if (/\b(dslr|mirrorless|canon|nikon|fujifilm|sony\s*a\d)\b/.test(fp)) {
    return "Mirrorless / DSLR";
  }

  return "Unknown";
}

export interface EffectiveCameraInfo {
  model: string;
  type: CameraTypeCategory;
  displayModel: string;
}

export function getEffectiveCameraInfo(
  video: Pick<VideoFile, "name" | "cameraModel" | "absolutePath" | "relativePath" | "isYouTube"> &
    Partial<VideoFile>,
  details?: MediaFileDetailsInfo | null,
): EffectiveCameraInfo {
  const cached =
    details !== undefined
      ? details
      : video.id && video.file
        ? getCachedMediaDetails(video as VideoFile)
        : null;
  const model = (cached?.cameraModel || video.cameraModel || "").trim();
  const folder = video.absolutePath || video.relativePath || "";
  const type = classifyCameraType(model, video.name, folder, video.isYouTube);
  return {
    model,
    type,
    displayModel: model || "Unknown",
  };
}

export function getCameraTypeBadgeClass(type: CameraTypeCategory): string {
  switch (type) {
    case "Smartphone":
      return "bg-sky-950/70 border-sky-700/60 text-sky-200";
    case "Action Cam":
      return "bg-amber-950/70 border-amber-700/60 text-amber-200";
    case "Drone":
      return "bg-emerald-950/70 border-emerald-700/60 text-emerald-200";
    case "Mirrorless / DSLR":
      return "bg-purple-950/70 border-purple-700/60 text-purple-200";
    case "Compact Camera":
      return "bg-indigo-950/70 border-indigo-700/60 text-indigo-200";
    case "Camcorder":
      return "bg-rose-950/70 border-rose-700/60 text-rose-200";
    case "Dashcam":
      return "bg-orange-950/70 border-orange-700/60 text-orange-200";
    case "Webcam / Screen":
      return "bg-cyan-950/70 border-cyan-700/60 text-cyan-200";
    case "YouTube / Web":
      return "bg-red-950/70 border-red-700/60 text-red-200";
    case "Other":
      return "bg-zinc-800/80 border-zinc-600/70 text-zinc-200";
    default:
      return "bg-zinc-900 border-zinc-700/70 text-zinc-400";
  }
}
