export interface VideoStreamProbeResult {
  container: string;
  hasVideoTrack: boolean;
  hasAudioTrack: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  codedWidth?: number;
  codedHeight?: number;
  isHevc: boolean;
  isDolbyVision: boolean;
  isHdr: boolean;
  bitDepth?: number;
  summary: string;
}

export interface VideoElementStreamSnapshot {
  readyState: number;
  networkState: number;
  currentTime: number;
  duration: number;
  paused: boolean;
  seeking: boolean;
  ended: boolean;
  errorCode: number | null;
  errorMessage: string | null;
  videoWidth: number;
  videoHeight: number;
  videoTrackCount: number | null;
  audioTrackCount: number | null;
  totalVideoFrames: number | null;
  droppedVideoFrames: number | null;
  corruptedVideoFrames: number | null;
  hasVideoDimensions: boolean;
}

const ASCII_DECODER = new TextDecoder("latin1");

function findBytesIndex(
  haystack: Uint8Array,
  needle: number[],
  start = 0,
  end = haystack.length,
): number {
  const limit = Math.min(end, haystack.length) - needle.length;
  for (let i = Math.max(0, start); i <= limit; i++) {
    let matched = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function findAsciiIndex(
  haystack: Uint8Array,
  text: string,
  start = 0,
  end = haystack.length,
): number {
  const needle: number[] = [];
  for (let i = 0; i < text.length; i++) {
    needle.push(text.charCodeAt(i));
  }
  return findBytesIndex(haystack, needle, start, end);
}

function readEbmlVintId(
  bytes: Uint8Array,
  offset: number,
): { id: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let len = 1;
  while (len <= 4 && (first & mask) === 0) {
    mask >>= 1;
    len++;
  }
  if (len > 4 || offset + len > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) {
    id = (id * 256) + bytes[offset + i];
  }
  return { id, length: len };
}

function readEbmlVintSize(
  bytes: Uint8Array,
  offset: number,
): { size: number; length: number; unknown: boolean } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let len = 1;
  while (len <= 8 && (first & mask) === 0) {
    mask >>= 1;
    len++;
  }
  if (len > 8 || offset + len > bytes.length) return null;
  let size = first & ~mask;
  let allOnes = size === (mask - 1);
  for (let i = 1; i < len; i++) {
    const b = bytes[offset + i];
    if (b !== 0xff) allOnes = false;
    size = size * 256 + b;
  }
  return { size, length: len, unknown: allOnes };
}

function readUIntBE(bytes: Uint8Array, offset: number, len: number): number {
  let val = 0;
  for (let i = 0; i < len && offset + i < bytes.length; i++) {
    val = val * 256 + bytes[offset + i];
  }
  return val;
}

function mapMkvCodecId(codecId: string): string {
  const up = codecId.toUpperCase();
  if (up.includes("MPEGH/ISO/HEVC") || up.includes("HEVC")) return "HEVC / H.265";
  if (up.includes("MPEG4/ISO/AVC") || up.includes("AVC")) return "H.264 / AVC";
  if (up.includes("V_AV1")) return "AV1";
  if (up.includes("V_VP9")) return "VP9";
  if (up.includes("V_VP8")) return "VP8";
  if (up.includes("V_MPEG2")) return "MPEG-2";
  if (up.includes("V_MPEG1")) return "MPEG-1";
  if (up.includes("A_EAC3")) return "E-AC-3 (Dolby Digital Plus)";
  if (up.includes("A_AC3")) return "AC-3 (Dolby Digital)";
  if (up.includes("A_AAC")) return "AAC";
  if (up.includes("A_DTS")) return "DTS";
  if (up.includes("A_TRUEHD")) return "Dolby TrueHD";
  if (up.includes("A_OPUS")) return "Opus";
  if (up.includes("A_FLAC")) return "FLAC";
  if (up.includes("A_VORBIS")) return "Vorbis";
  if (up.includes("A_MPEG/L3")) return "MP3";
  return codecId;
}

function probeEbmlMatroska(
  bytes: Uint8Array,
  extContainer: string,
  fileName: string,
): VideoStreamProbeResult {
  let hasVideoTrack = false;
  let hasAudioTrack = false;
  let videoCodec: string | null = null;
  let audioCodec: string | null = null;
  let codedWidth: number | undefined;
  let codedHeight: number | undefined;
  let isHevc = false;
  let isDolbyVision = false;
  let isHdr = false;
  let bitDepth: number | undefined;

  // Locate Tracks master element (0x1654AE6B)
  const tracksIdx = findBytesIndex(bytes, [0x16, 0x54, 0xae, 0x6b]);
  if (tracksIdx !== -1) {
    const tracksHdr = readEbmlVintSize(bytes, tracksIdx + 4);
    const tracksStart = tracksIdx + 4 + (tracksHdr?.length || 0);
    const tracksEnd =
      tracksHdr && !tracksHdr.unknown
        ? Math.min(bytes.length, tracksStart + tracksHdr.size)
        : bytes.length;

    let pos = tracksStart;
    while (pos + 3 < tracksEnd) {
      const elId = readEbmlVintId(bytes, pos);
      if (!elId) break;
      const elSize = readEbmlVintSize(bytes, pos + elId.length);
      if (!elSize) break;
      const payloadStart = pos + elId.length + elSize.length;
      const payloadEnd = elSize.unknown
        ? tracksEnd
        : Math.min(tracksEnd, payloadStart + elSize.size);

      // TrackEntry = 0xAE
      if (elId.id === 0xae) {
        let trackType = 0;
        let trackCodecId = "";
        let tWidth: number | undefined;
        let tHeight: number | undefined;
        let tPos = payloadStart;

        while (tPos + 2 < payloadEnd) {
          const subId = readEbmlVintId(bytes, tPos);
          if (!subId) break;
          const subSize = readEbmlVintSize(bytes, tPos + subId.length);
          if (!subSize) break;
          const subPayload = tPos + subId.length + subSize.length;
          const subEnd = subSize.unknown
            ? payloadEnd
            : Math.min(payloadEnd, subPayload + subSize.size);

          if (subId.id === 0x83) {
            // TrackType: 1=video, 2=audio
            trackType = readUIntBE(bytes, subPayload, subEnd - subPayload);
          } else if (subId.id === 0x86) {
            // CodecID
            trackCodecId = ASCII_DECODER.decode(
              bytes.subarray(subPayload, subEnd),
            ).replace(/\0+$/, "");
          } else if (subId.id === 0xe0) {
            // Video master element
            let vPos = subPayload;
            while (vPos + 2 < subEnd) {
              const vId = readEbmlVintId(bytes, vPos);
              if (!vId) break;
              const vSize = readEbmlVintSize(bytes, vPos + vId.length);
              if (!vSize) break;
              const vPay = vPos + vId.length + vSize.length;
              const vPayEnd = vSize.unknown
                ? subEnd
                : Math.min(subEnd, vPay + vSize.size);
              if (vId.id === 0xb0) {
                tWidth = readUIntBE(bytes, vPay, vPayEnd - vPay);
              } else if (vId.id === 0xba) {
                tHeight = readUIntBE(bytes, vPay, vPayEnd - vPay);
              } else if (vId.id === 0x55b0) {
                // Colour element -> check TransferCharacteristics (0x55BA) / BitsPerChannel (0x55B2) / Primaries (0x55BB)
                let cPos = vPay;
                while (cPos + 2 < vPayEnd) {
                  const cId = readEbmlVintId(bytes, cPos);
                  if (!cId) break;
                  const cSize = readEbmlVintSize(bytes, cPos + cId.length);
                  if (!cSize) break;
                  const cPay = cPos + cId.length + cSize.length;
                  const cPayEnd = cSize.unknown
                    ? vPayEnd
                    : Math.min(vPayEnd, cPay + cSize.size);
                  const val = readUIntBE(bytes, cPay, cPayEnd - cPay);
                  if (cId.id === 0x55b2 && val > 0) bitDepth = val;
                  if (cId.id === 0x55ba && (val === 16 || val === 18)) {
                    isHdr = true;
                  }
                  if (cId.id === 0x55bb && val === 9) {
                    isHdr = true;
                  }
                  if (cPayEnd <= cPos) break;
                  cPos = cPayEnd;
                }
              }
              if (vPayEnd <= vPos) break;
              vPos = vPayEnd;
            }
          } else if (subId.id === 0x41e4) {
            // BlockAdditionMapping (used by Dolby Vision dvcC/dvvC in Matroska)
            const mapChunk = ASCII_DECODER.decode(
              bytes.subarray(subPayload, subEnd),
            );
            if (/dvcC|dvvC|dvhE|dvhe|dvh1/i.test(mapChunk)) {
              isDolbyVision = true;
            }
            // Also check BlockAddIDType = 0x41E7 (value 'dvcc' = 0x64766363 or 'dvvc' = 0x64767663)
            if (
              findAsciiIndex(bytes, "dvcC", subPayload, subEnd) !== -1 ||
              findAsciiIndex(bytes, "dvvC", subPayload, subEnd) !== -1
            ) {
              isDolbyVision = true;
            }
          }

          if (subEnd <= tPos) break;
          tPos = subEnd;
        }

        if (trackType === 1) {
          hasVideoTrack = true;
          if (!videoCodec && trackCodecId) {
            videoCodec = mapMkvCodecId(trackCodecId);
            if (/hevc|h\.265/i.test(videoCodec)) isHevc = true;
          }
          if (tWidth && !codedWidth) codedWidth = tWidth;
          if (tHeight && !codedHeight) codedHeight = tHeight;
        } else if (trackType === 2) {
          hasAudioTrack = true;
          if (!audioCodec && trackCodecId) {
            audioCodec = mapMkvCodecId(trackCodecId);
          }
        }
      }

      if (payloadEnd <= pos) break;
      pos = payloadEnd;
    }
  }

  // Fallback raw ASCII signature scan inside header slice in case Tracks exceeded partial slice
  if (!videoCodec) {
    if (findAsciiIndex(bytes, "V_MPEGH/ISO/HEVC") !== -1) {
      hasVideoTrack = true;
      videoCodec = "HEVC / H.265";
      isHevc = true;
    } else if (findAsciiIndex(bytes, "V_MPEG4/ISO/AVC") !== -1) {
      hasVideoTrack = true;
      videoCodec = "H.264 / AVC";
    } else if (findAsciiIndex(bytes, "V_AV1") !== -1) {
      hasVideoTrack = true;
      videoCodec = "AV1";
    } else if (findAsciiIndex(bytes, "V_VP9") !== -1) {
      hasVideoTrack = true;
      videoCodec = "VP9";
    } else if (findAsciiIndex(bytes, "V_VP8") !== -1) {
      hasVideoTrack = true;
      videoCodec = "VP8";
    } else if (/x265|h\.?265|hevc/i.test(fileName)) {
      hasVideoTrack = true;
      videoCodec = "HEVC / H.265";
      isHevc = true;
    }
  }
  if (!isHevc && /x265|h\.?265|hevc/i.test(fileName)) {
    isHevc = true;
  }
  if (!bitDepth && /\b10[-_. ]?bits?\b|hi10|p010/i.test(fileName)) {
    bitDepth = 10;
  }

  if (!audioCodec) {
    if (findAsciiIndex(bytes, "A_EAC3") !== -1) {
      hasAudioTrack = true;
      audioCodec = "E-AC-3 (Dolby Digital Plus)";
    } else if (findAsciiIndex(bytes, "A_AC3") !== -1) {
      hasAudioTrack = true;
      audioCodec = "AC-3 (Dolby Digital)";
    } else if (findAsciiIndex(bytes, "A_AAC") !== -1) {
      hasAudioTrack = true;
      audioCodec = "AAC";
    } else if (findAsciiIndex(bytes, "A_TRUEHD") !== -1) {
      hasAudioTrack = true;
      audioCodec = "Dolby TrueHD";
    } else if (findAsciiIndex(bytes, "A_DTS") !== -1) {
      hasAudioTrack = true;
      audioCodec = "DTS";
    } else if (findAsciiIndex(bytes, "A_OPUS") !== -1) {
      hasAudioTrack = true;
      audioCodec = "Opus";
    }
  }

  if (
    findAsciiIndex(bytes, "dvcC") !== -1 ||
    findAsciiIndex(bytes, "dvvC") !== -1 ||
    findAsciiIndex(bytes, "dvhE") !== -1 ||
    /\bDV\b|DoVi|Dolby.?Vision/i.test(fileName)
  ) {
    isDolbyVision = true;
  }
  if (!isHdr && (isDolbyVision || /\bHDR\b|HDR10/i.test(fileName))) {
    isHdr = true;
  }

  // Check DocType inside EBML header (`webm` vs `matroska`)
  let container = extContainer;
  if (findAsciiIndex(bytes, "matroska", 0, 128) !== -1) {
    container = "MKV (Matroska)";
  } else if (findAsciiIndex(bytes, "webm", 0, 128) !== -1) {
    container = "WebM (Matroska)";
  }

  const tags: string[] = [];
  if (isDolbyVision) tags.push("Dolby Vision");
  if (isHdr && !isDolbyVision) tags.push("HDR");
  else if (isHdr && isDolbyVision) tags.push("HDR");
  if (bitDepth && bitDepth >= 10) tags.push(`${bitDepth}-bit`);

  const videoPart = videoCodec
    ? `${videoCodec}${tags.length ? ` (${tags.join(", ")})` : ""}${codedWidth && codedHeight ? ` ${codedWidth}×${codedHeight}` : ""}`
    : hasVideoTrack
      ? "Unknown Video Track"
      : "No Video Track Detected";

  const audioPart = audioCodec
    ? `Audio: ${audioCodec}`
    : hasAudioTrack
      ? "Audio: Present"
      : "No Audio";

  return {
    container,
    hasVideoTrack,
    hasAudioTrack,
    videoCodec,
    audioCodec,
    codedWidth,
    codedHeight,
    isHevc,
    isDolbyVision,
    isHdr,
    bitDepth,
    summary: `${container} • Video: ${videoPart} • ${audioPart}`,
  };
}

function probeIsoBmffMp4(
  bytes: Uint8Array,
  extContainer: string,
  fileName: string,
): VideoStreamProbeResult {
  const hasHvc =
    findAsciiIndex(bytes, "hvc1") !== -1 || findAsciiIndex(bytes, "hev1") !== -1;
  const hasDvBox =
    findAsciiIndex(bytes, "dvh1") !== -1 ||
    findAsciiIndex(bytes, "dvhe") !== -1 ||
    findAsciiIndex(bytes, "dvcC") !== -1 ||
    findAsciiIndex(bytes, "dvvC") !== -1;
  const hasAvc = findAsciiIndex(bytes, "avc1") !== -1 || findAsciiIndex(bytes, "avc3") !== -1;
  const hasAv1 = findAsciiIndex(bytes, "av01") !== -1;
  const hasVp9 = findAsciiIndex(bytes, "vp09") !== -1;

  let videoCodec: string | null = null;
  let isHevc = false;
  if (hasHvc || hasDvBox) {
    videoCodec = "HEVC / H.265";
    isHevc = true;
  } else if (hasAvc) {
    videoCodec = "H.264 / AVC";
  } else if (hasAv1) {
    videoCodec = "AV1";
  } else if (hasVp9) {
    videoCodec = "VP9";
  }

  let audioCodec: string | null = null;
  if (findAsciiIndex(bytes, "ec-3") !== -1) audioCodec = "E-AC-3 (DDP)";
  else if (findAsciiIndex(bytes, "ac-3") !== -1) audioCodec = "AC-3";
  else if (findAsciiIndex(bytes, "mp4a") !== -1) audioCodec = "AAC";
  else if (findAsciiIndex(bytes, "Opus") !== -1) audioCodec = "Opus";

  const isDolbyVision = hasDvBox || /\bDV\b|DoVi|Dolby.?Vision/i.test(fileName);
  const isHdr = isDolbyVision || /\bHDR\b|HDR10/i.test(fileName);
  const hasVideoTrack = Boolean(videoCodec || findAsciiIndex(bytes, "vide") !== -1);
  const hasAudioTrack = Boolean(audioCodec || findAsciiIndex(bytes, "soun") !== -1);

  const tags: string[] = [];
  if (isDolbyVision) tags.push("Dolby Vision");
  if (isHdr) tags.push("HDR");

  const videoPart = videoCodec
    ? `${videoCodec}${tags.length ? ` (${tags.join(", ")})` : ""}`
    : hasVideoTrack
      ? "Video Track Present"
      : "Unknown Video Track";

  return {
    container: extContainer,
    hasVideoTrack,
    hasAudioTrack,
    videoCodec,
    audioCodec,
    isHevc,
    isDolbyVision,
    isHdr,
    summary: `${extContainer} • Video: ${videoPart}${audioCodec ? ` • Audio: ${audioCodec}` : ""}`,
  };
}

export async function probeVideoStreamInfo(
  file?: File | null,
): Promise<VideoStreamProbeResult | null> {
  if (!file || typeof file.slice !== "function") return null;
  try {
    const headLen = Math.min(file.size, 524288);
    const headBuf = new Uint8Array(await file.slice(0, headLen).arrayBuffer());

    // EBML magic (MKV / WebM): 1A 45 DF A3
    if (
      headBuf.length >= 4 &&
      headBuf[0] === 0x1a &&
      headBuf[1] === 0x45 &&
      headBuf[2] === 0xdf &&
      headBuf[3] === 0xa3
    ) {
      const extLabel = /\.webm$/i.test(file.name) ? "WebM" : "MKV (Matroska)";
      let probeBuf = headBuf;
      if (findBytesIndex(headBuf, [0x16, 0x54, 0xae, 0x6b]) === -1 && file.size > headLen) {
        const deepLen = Math.min(file.size, 2 * 1024 * 1024);
        probeBuf = new Uint8Array(await file.slice(0, deepLen).arrayBuffer());
      }
      return probeEbmlMatroska(probeBuf, extLabel, file.name);
    }

    // ISO BMFF (MP4 / MOV / M4V): ftyp / moov
    if (
      findAsciiIndex(headBuf, "ftyp", 0, 64) !== -1 ||
      /\.(mp4|mov|m4v|m4s)$/i.test(file.name)
    ) {
      const extLabel = /\.mov$/i.test(file.name) ? "MOV (QuickTime)" : "MP4";
      // If moov isn't in the first 512KB, also check tail 256KB
      if (findAsciiIndex(headBuf, "moov") === -1 && file.size > headLen) {
        const tailStart = Math.max(headLen, file.size - 262144);
        const tailBuf = new Uint8Array(
          await file.slice(tailStart, file.size).arrayBuffer(),
        );
        const combined = new Uint8Array(headBuf.length + tailBuf.length);
        combined.set(headBuf, 0);
        combined.set(tailBuf, headBuf.length);
        return probeIsoBmffMp4(combined, extLabel, file.name);
      }
      return probeIsoBmffMp4(headBuf, extLabel, file.name);
    }

    const fallbackExt =
      file.name.split(".").pop()?.toUpperCase() || file.type || "VIDEO";
    return {
      container: fallbackExt,
      hasVideoTrack: true,
      hasAudioTrack: true,
      videoCodec: null,
      audioCodec: null,
      isHevc: /x265|h\.?265|hevc/i.test(file.name),
      isDolbyVision: /\bDV\b|DoVi|Dolby.?Vision/i.test(file.name),
      isHdr: /\bHDR\b|HDR10/i.test(file.name),
      summary: `${fallbackExt} container`,
    };
  } catch {
    return null;
  }
}

export function getStreamHealthSnapshot(
  videoEl: HTMLVideoElement,
): VideoElementStreamSnapshot {
  let totalVideoFrames: number | null = null;
  let droppedVideoFrames: number | null = null;
  let corruptedVideoFrames: number | null = null;

  try {
    if (typeof videoEl.getVideoPlaybackQuality === "function") {
      const q = videoEl.getVideoPlaybackQuality();
      if (q && typeof q.totalVideoFrames === "number") {
        totalVideoFrames = q.totalVideoFrames;
        droppedVideoFrames = q.droppedVideoFrames ?? null;
        corruptedVideoFrames = q.corruptedVideoFrames ?? null;
      }
    }
  } catch {}

  if (
    totalVideoFrames === null &&
    typeof (videoEl as any).webkitDecodedFrameCount === "number"
  ) {
    totalVideoFrames = (videoEl as any).webkitDecodedFrameCount;
  }

  let videoTrackCount: number | null = null;
  let audioTrackCount: number | null = null;
  try {
    const vt = (videoEl as any).videoTracks;
    if (vt && typeof vt.length === "number") videoTrackCount = vt.length;
    const at = (videoEl as any).audioTracks;
    if (at && typeof at.length === "number") audioTrackCount = at.length;
  } catch {}

  const vw = videoEl.videoWidth || 0;
  const vh = videoEl.videoHeight || 0;

  return {
    readyState: videoEl.readyState,
    networkState: videoEl.networkState,
    currentTime: videoEl.currentTime || 0,
    duration: isFinite(videoEl.duration) ? videoEl.duration : 0,
    paused: videoEl.paused,
    seeking: videoEl.seeking,
    ended: videoEl.ended,
    errorCode: videoEl.error ? videoEl.error.code : null,
    errorMessage: videoEl.error ? videoEl.error.message || null : null,
    videoWidth: vw,
    videoHeight: vh,
    videoTrackCount,
    audioTrackCount,
    totalVideoFrames,
    droppedVideoFrames,
    corruptedVideoFrames,
    hasVideoDimensions: vw > 0 && vh > 0,
  };
}

export interface StreamMimeFallbackCandidate {
  file: File;
  label: string;
}

export function buildFallbackMimeCandidate(
  file: File | null | undefined,
  attempt: number,
): StreamMimeFallbackCandidate | null {
  if (!file) return null;
  const name = file.name || "";
  if (attempt === 1) {
    // Raw unmodified File (preserves native OS/browser sniffing without synthetic video/mp4 override)
    return { file, label: `raw-file (${file.type || "no-mime"})` };
  }
  if (attempt === 2 && /\.(mkv|webm|avi|mov)$/i.test(name)) {
    const mime = /\.webm$/i.test(name)
      ? "video/webm"
      : /\.mov$/i.test(name)
        ? "video/quicktime"
        : /\.avi$/i.test(name)
          ? "video/x-msvideo"
          : "video/x-matroska";
    return {
      file: new File([file], name, { type: mime }),
      label: mime,
    };
  }
  if (attempt === 3 && /\.mkv$/i.test(name)) {
    // Matroska demuxer fallback MIME in Chromium/Edge
    return {
      file: new File([file], name, { type: "video/webm" }),
      label: "video/webm",
    };
  }
  return null;
}
