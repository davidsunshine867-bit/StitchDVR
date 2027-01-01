import type {
  SubtitleAlign,
  SubtitleCue,
  SubtitleCuePosition,
  SubtitleFormat,
} from "./types";
import { detectChineseScript } from "./textDecoding";

const SUBTITLE_EXTENSIONS = new Set<SubtitleFormat>(["srt", "vtt", "ass", "ssa", "lrc"]);

const LANG_NAME_MAP: Record<string, string> = {
  en: "English",
  eng: "English",
  english: "English",
  es: "Spanish",
  spa: "Spanish",
  spanish: "Spanish",
  fr: "French",
  fra: "French",
  fre: "French",
  french: "French",
  de: "German",
  deu: "German",
  ger: "German",
  german: "German",
  it: "Italian",
  ita: "Italian",
  pt: "Portuguese",
  por: "Portuguese",
  ja: "Japanese",
  jpn: "Japanese",
  ko: "Korean",
  kor: "Korean",
  zh: "Chinese",
  zho: "Chinese",
  chi: "Chinese",
  ru: "Russian",
  rus: "Russian",
  nl: "Dutch",
  nld: "Dutch",
  pl: "Polish",
  pol: "Polish",
  ar: "Arabic",
  ara: "Arabic",
  hi: "Hindi",
  hin: "Hindi",
  sv: "Swedish",
  swe: "Swedish",
  tr: "Turkish",
  tur: "Turkish",
  vi: "Vietnamese",
  vie: "Vietnamese",
  th: "Thai",
  tha: "Thai",
  und: "Unknown",
};

const CHINESE_TRADITIONAL_LABEL = "Chinese (Traditional)";
const CHINESE_SIMPLIFIED_LABEL = "Chinese (Simplified)";

export function isSupportedSubtitleFileName(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() as SubtitleFormat | undefined;
  return Boolean(ext && SUBTITLE_EXTENSIONS.has(ext));
}

export function getMediaStem(nameOrPath: string): string {
  const base = nameOrPath.split(/[/\\]/).pop() || nameOrPath;
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}

export function guessLanguageFromFilename(name: string): { code: string; label: string } {
  const base = name.split(/[/\\]/).pop() || name;
  const withoutExt = base.replace(/\.[^.]+$/, "");
  const parts = withoutExt.split(/[._\-\s]+/).filter(Boolean);
  // zh-TW, zh.Hant, cht, tc, big5 and the Chinese names must win over the plain "zh" below
  const tail = parts.slice(1).slice(-3).map((p) => p.toLowerCase());
  const isZh = tail.some((t) => t === "zh" || t === "zho" || t === "chi" || t === "chinese");
  if (
    /繁[體体中]|正體/.test(withoutExt) ||
    tail.some((t) => t === "cht" || t === "tc" || t === "hant" || t === "big5" || t === "traditional") ||
    (isZh && tail.some((t) => t === "tw" || t === "hk" || t === "mo"))
  ) {
    return { code: "zh-Hant", label: CHINESE_TRADITIONAL_LABEL };
  }
  if (
    /[简簡][体體中]/.test(withoutExt) ||
    tail.some((t) => t === "chs" || t === "hans" || t === "simplified") ||
    (isZh && tail.some((t) => t === "cn" || t === "sg"))
  ) {
    return { code: "zh-Hans", label: CHINESE_SIMPLIFIED_LABEL };
  }
  for (let i = parts.length - 1; i >= Math.max(0, parts.length - 3); i--) {
    const token = parts[i].toLowerCase();
    if (LANG_NAME_MAP[token]) {
      return { code: token.slice(0, 2) === "un" ? "und" : token, label: LANG_NAME_MAP[token] };
    }
    const baseLang = token.split("-")[0];
    if (token.includes("-") && LANG_NAME_MAP[baseLang]) {
      return { code: token, label: `${LANG_NAME_MAP[baseLang]} (${token.toUpperCase()})` };
    }
  }
  return { code: "en", label: "Default" };
}

/** Language from the file name, or from the text itself when the name does not say which Chinese it is. */
export function guessSubtitleLanguage(name: string, cues: SubtitleCue[]): { code: string; label: string } {
  const fromName = guessLanguageFromFilename(name);
  if (fromName.label !== "Default" && fromName.label !== "Chinese") return fromName;
  const script = detectChineseScript(cues.slice(0, 400).map((c) => c.text).join("\n"));
  if (script === "zh-Hant") return { code: script, label: CHINESE_TRADITIONAL_LABEL };
  if (script === "zh-Hans") return { code: script, label: CHINESE_SIMPLIFIED_LABEL };
  return fromName;
}

export function formatSubtitleTimestamp(sec: number, separator: "," | "." = "."): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(clamped * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}${separator}${String(ms).padStart(3, "0")}`;
}

export function formatCompactTimestamp(sec: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function stripBomAndNormalize(raw: string): string {
  return raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function sanitizePlainText(input: string): string {
  // Strip HTML/ASS inline tags cleanly without using dangerouslySetInnerHTML
  return input
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>|<\d[\d:.]*>/gi, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\u200E|\u200F/g, "")
    .trim();
}

function extractInlineSpeaker(text: string): { speaker?: string; body: string } {
  const trimmed = text.trim();
  // Match "<v Speaker Name>..." (already stripped for VTT via dedicated path) or "[Speaker] text" or "SPEAKER: text"
  const bracketMatch = /^\[([A-Za-z0-9 .,'_-]{1,28})\]\s*([\s\S]+)$/.exec(trimmed);
  if (bracketMatch) {
    return { speaker: bracketMatch[1].trim(), body: bracketMatch[2].trim() };
  }
  const colonMatch = /^([A-Z][A-Za-z0-9 .'-]{1,24}):\s+([\s\S]+)$/.exec(trimmed);
  if (colonMatch && !/^https?$/i.test(colonMatch[1])) {
    return { speaker: colonMatch[1].trim(), body: colonMatch[2].trim() };
  }
  return { body: trimmed };
}

function parseGenericTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":");
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return h * 3600 + m * 60 + s;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) {
      return m * 60 + s;
    }
  }
  return null;
}

/**
 * Some files repeat a line: the same cue twice, or (YouTube's automatic captions) each cue starting with the
 * line that is already on screen. Shown together with the older lines, that looks like double captions.
 */
function removeRepeatedLines(cues: SubtitleCue[]): SubtitleCue[] {
  const out: SubtitleCue[] = [];
  // Last line of the text as it was in the file, before repeats were taken out
  let prevLastLine = "";
  for (const cue of cues) {
    const prev = out[out.length - 1];
    const lastLine = cue.lines[cue.lines.length - 1] ?? "";
    if (prev && cue.startSec <= prev.endSec + 0.06) {
      const samePlace = JSON.stringify(cue.position) === JSON.stringify(prev.position);
      if (samePlace && cue.text === prev.text) {
        prev.endSec = Math.max(prev.endSec, cue.endSec);
        prevLastLine = lastLine;
        continue;
      }
      if (cue.id.startsWith("vtt-") && samePlace && cue.lines[0] === prevLastLine) {
        const rest = cue.lines.slice(1);
        prevLastLine = lastLine;
        if (rest.length === 0) {
          prev.endSec = Math.max(prev.endSec, cue.endSec);
          continue;
        }
        out.push({ ...cue, lines: rest, text: rest.join("\n") });
        continue;
      }
    }
    prevLastLine = lastLine;
    out.push({ ...cue });
  }
  return out;
}

function finalizeCueList(cues: SubtitleCue[]): SubtitleCue[] {
  const sorted = cues
    .filter((c) => c.text.length > 0 && Number.isFinite(c.startSec) && Number.isFinite(c.endSec))
    .map((c) => ({
      ...c,
      startSec: Math.max(0, c.startSec),
      endSec: Math.max(c.startSec + 0.15, c.endSec),
    }))
    .sort((a, b) => a.startSec - b.startSec || a.rawIndex - b.rawIndex);
  return removeRepeatedLines(sorted);
}

export function detectSubtitleFormat(fileName: string, content: string): SubtitleFormat {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "vtt") return "vtt";
  if (ext === "ass") return "ass";
  if (ext === "ssa") return "ssa";
  if (ext === "lrc") return "lrc";
  if (ext === "srt") return "srt";

  const head = content.slice(0, 600);
  if (/^\uFEFF?\s*WEBVTT\b/i.test(head)) return "vtt";
  if (/\[Script Info\]/i.test(head) || /\[Events\]/i.test(head)) return "ass";
  if (/^\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/m.test(head)) return "lrc";
  return "srt";
}

/** Time lines typed with an Asian keyboard can hold full-width digits, colons, commas and arrows. */
function normalizeSrtTimeLine(line: string): string {
  return line
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\u2014\u2013\u2212]/g, "-")
    .replace(/\s*(?:-{1,3}>|\u2192)\s*/, " --> ");
}

const SRT_TIME_LINE =
  /^\s*(\d{1,3}\s*:\s*\d{1,2}\s*:\s*\d{1,2}(?:\s*[,.:]\s*\d{1,3})?)\s-->\s(\d{1,3}\s*:\s*\d{1,2}\s*:\s*\d{1,2}(?:\s*[,.:]\s*\d{1,3})?)/;

function parseSrtTimestamp(raw: string): number {
  const [h, m, s, frac = "0"] = raw.replace(/\s/g, "").split(/[:,.]/);
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(frac) / Math.pow(10, frac.length);
}

export function parseSrt(raw: string): SubtitleCue[] {
  // Cues are found by their time lines, not by empty lines: some files have spaces on the empty lines, no empty
  // lines at all, or an empty line inside a cue.
  const lines = stripBomAndNormalize(raw).split("\n");
  const timeLines: Array<{ at: number; startSec: number; endSec: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/>|\uFF1E|\u2192/.test(lines[i])) continue;
    const match = SRT_TIME_LINE.exec(normalizeSrtTimeLine(lines[i]));
    if (!match) continue;
    timeLines.push({ at: i, startSec: parseSrtTimestamp(match[1]), endSec: parseSrtTimestamp(match[2]) });
  }

  const cues: SubtitleCue[] = [];
  let idx = 0;
  for (let t = 0; t < timeLines.length; t++) {
    const { at, startSec, endSec } = timeLines[t];
    const next = timeLines[t + 1];
    let end = next ? next.at : lines.length;
    // The line right above the next time line is that cue's number, unless it belongs to this cue's text
    if (next && end - 1 > at && /^\s*[\d\uFF10-\uFF19]+\s*$/.test(lines[end - 1])) end--;

    const rawBody = lines.slice(at + 1, end).join("\n");
    // Aegisub-style {\an8} tags are common in fan-made SRT files: hide them, keep the text with the others
    const payload = sanitizePlainText(rawBody.replace(/\{\\[^}]*\}/g, "").replace(/\\N/g, "\n"));
    if (!payload) continue;
    const { speaker, body } = extractInlineSpeaker(payload);
    const bodyLines = body.split("\n").map((l) => l.trim()).filter(Boolean);
    if (bodyLines.length === 0) continue;

    cues.push({
      id: `srt-${idx}`,
      rawIndex: idx++,
      startSec,
      endSec,
      text: bodyLines.join("\n"),
      lines: bodyLines,
      speaker,
    });
  }
  return finalizeCueList(cues);
}

function parseVttSettings(settingsStr: string): SubtitleCuePosition | undefined {
  const pos: SubtitleCuePosition = {};
  let hasAny = false;
  const tokens = settingsStr.trim().split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const [k, v] = tok.split(":");
    if (!k || !v) continue;
    if (k === "line") {
      const pctMatch = /^(-?\d+(?:\.\d+)?)%/.exec(v);
      if (pctMatch) {
        pos.linePct = Math.max(2, Math.min(98, Number(pctMatch[1])));
        hasAny = true;
      } else if (/^-?\d+$/.test(v)) {
        const n = Number(v);
        pos.linePct = n < 0 ? Math.max(10, 100 + n * 5) : Math.max(2, Math.min(98, n * 5));
        hasAny = true;
      }
    } else if (k === "position") {
      const pctMatch = /^(\d+(?:\.\d+)?)%/.exec(v);
      if (pctMatch) {
        pos.positionPct = Math.max(5, Math.min(95, Number(pctMatch[1])));
        hasAny = true;
      }
    } else if (k === "align") {
      const norm = v.toLowerCase();
      if (norm === "start" || norm === "left") {
        pos.align = "left";
        hasAny = true;
      } else if (norm === "end" || norm === "right") {
        pos.align = "right";
        hasAny = true;
      } else if (norm === "center" || norm === "middle") {
        pos.align = "center";
        hasAny = true;
      }
    }
  }
  return hasAny ? pos : undefined;
}

export function parseVtt(raw: string): SubtitleCue[] {
  const text = stripBomAndNormalize(raw);
  const blocks = text.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let idx = 0;

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (/^WEBVTT\b/i.test(trimmed)) continue;
    if (/^(NOTE|STYLE|REGION)\b/i.test(trimmed)) continue;

    const lines = trimmed.split("\n");
    let timeLineIdx = -1;
    for (let i = 0; i < Math.min(2, lines.length); i++) {
      if (lines[i].includes("-->")) {
        timeLineIdx = i;
        break;
      }
    }
    if (timeLineIdx === -1) continue;

    const timeLine = lines[timeLineIdx];
    const match = /([\d:.,]+)\s*-->\s*([\d:.,]+)(?:\s+(.*))?$/.exec(timeLine);
    if (!match) continue;
    const startSec = parseGenericTimestamp(match[1]);
    const endSec = parseGenericTimestamp(match[2]);
    if (startSec === null || endSec === null) continue;

    const position = match[3] ? parseVttSettings(match[3]) : undefined;
    const rawBody = lines.slice(timeLineIdx + 1).join("\n");

    // Extract WebVTT <v Speaker>...</v> voice tag before stripping markup
    let vttSpeaker: string | undefined;
    const voiceMatch = /<v(?:\.[^ >]+)?\s+([^>]+)>/i.exec(rawBody);
    if (voiceMatch) {
      vttSpeaker = voiceMatch[1].trim();
    }

    const cleaned = sanitizePlainText(rawBody);
    if (!cleaned) continue;
    const extracted = vttSpeaker ? { speaker: vttSpeaker, body: cleaned } : extractInlineSpeaker(cleaned);
    const bodyLines = extracted.body.split("\n").map((l) => l.trim()).filter(Boolean);
    if (bodyLines.length === 0) continue;

    cues.push({
      id: `vtt-${idx}`,
      rawIndex: idx++,
      startSec,
      endSec,
      text: bodyLines.join("\n"),
      lines: bodyLines,
      speaker: extracted.speaker,
      position,
    });
  }
  return finalizeCueList(cues);
}

function assAnToAlign(an: number): SubtitleAlign {
  if (an === 1 || an === 4 || an === 7) return "left";
  if (an === 3 || an === 6 || an === 9) return "right";
  return "center";
}

export function parseAssOrSsa(raw: string): SubtitleCue[] {
  const text = stripBomAndNormalize(raw);
  const lines = text.split("\n");
  let playResX = 0;
  let playResY = 0;
  let inEvents = false;
  let formatCols: string[] = [];
  const cues: SubtitleCue[] = [];
  let idx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";")) continue;

    if (line.startsWith("[") && line.endsWith("]")) {
      inEvents = line.toLowerCase() === "[events]";
      continue;
    }

    if (!inEvents) {
      const rx = /^PlayResX\s*:\s*(\d+)/i.exec(line);
      if (rx) playResX = Number(rx[1]) || 0;
      const ry = /^PlayResY\s*:\s*(\d+)/i.exec(line);
      if (ry) playResY = Number(ry[1]) || 0;
      continue;
    }

    if (/^Format\s*:/i.test(line)) {
      formatCols = line
        .replace(/^Format\s*:/i, "")
        .split(",")
        .map((c) => c.trim().toLowerCase());
      continue;
    }

    if (!/^Dialogue\s*:/i.test(line)) continue;
    const payload = line.replace(/^Dialogue\s*:/i, "").trim();
    if (formatCols.length === 0) {
      formatCols = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
    }
    // Split up to formatCols.length - 1 commas so dialogue text preserves commas
    const parts: string[] = [];
    let remaining = payload;
    for (let c = 0; c < formatCols.length - 1; c++) {
      const comma = remaining.indexOf(",");
      if (comma === -1) break;
      parts.push(remaining.slice(0, comma).trim());
      remaining = remaining.slice(comma + 1);
    }
    parts.push(remaining);

    const startIdx = formatCols.indexOf("start");
    const endIdx = formatCols.indexOf("end");
    const nameIdx = formatCols.indexOf("name");
    const textIdx = formatCols.indexOf("text");
    if (startIdx < 0 || endIdx < 0 || textIdx < 0) continue;

    const startSec = parseGenericTimestamp(parts[startIdx] || "");
    const endSec = parseGenericTimestamp(parts[endIdx] || "");
    if (startSec === null || endSec === null) continue;

    const rawSpeaker = nameIdx >= 0 ? (parts[nameIdx] || "").trim() : "";
    const rawDialogue = parts[textIdx] || "";

    // Parse ASS positioning tags before stripping override blocks
    const effResX = playResX > 0 ? playResX : 1920;
    const effResY = playResY > 0 ? playResY : 1080;
    const position: SubtitleCuePosition = {};
    let hasPos = false;

    const anMatch = /\\an([1-9])/.exec(rawDialogue);
    if (anMatch) {
      position.assAn = Number(anMatch[1]);
      position.align = assAnToAlign(position.assAn);
      hasPos = true;
    }

    const posMatch = /\\pos\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/.exec(rawDialogue);
    if (posMatch) {
      const x = Number(posMatch[1]);
      const y = Number(posMatch[2]);
      position.posXPct = Math.max(2, Math.min(98, (x / effResX) * 100));
      position.posYPct = Math.max(2, Math.min(98, (y / effResY) * 100));
      hasPos = true;
    }

    const moveMatch =
      /\\move\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(
        rawDialogue,
      );
    if (moveMatch) {
      position.posXPct = Math.max(2, Math.min(98, (Number(moveMatch[1]) / effResX) * 100));
      position.posYPct = Math.max(2, Math.min(98, (Number(moveMatch[2]) / effResY) * 100));
      position.moveToXPct = Math.max(2, Math.min(98, (Number(moveMatch[3]) / effResX) * 100));
      position.moveToYPct = Math.max(2, Math.min(98, (Number(moveMatch[4]) / effResY) * 100));
      hasPos = true;
    }

    const cleanedText = sanitizePlainText(
      rawDialogue
        .replace(/\{[^}]*\}/g, "")
        .replace(/\\N/gi, "\n")
        .replace(/\\n/g, "\n")
        .replace(/\\h/g, " "),
    );
    if (!cleanedText) continue;

    const extracted = rawSpeaker
      ? { speaker: rawSpeaker, body: cleanedText }
      : extractInlineSpeaker(cleanedText);
    const bodyLines = extracted.body.split("\n").map((l) => l.trim()).filter(Boolean);
    if (bodyLines.length === 0) continue;

    cues.push({
      id: `ass-${idx}`,
      rawIndex: idx++,
      startSec,
      endSec,
      text: bodyLines.join("\n"),
      lines: bodyLines,
      speaker: extracted.speaker,
      position: hasPos ? position : undefined,
    });
  }
  return finalizeCueList(cues);
}

export function parseLrc(raw: string): SubtitleCue[] {
  const text = stripBomAndNormalize(raw);
  const lines = text.split("\n");
  const entries: Array<{ startSec: number; text: string; rawIndex: number }> = [];
  let idx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip metadata tags like [ar:Artist] [ti:Title]
    const timeMatches = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (timeMatches.length === 0) continue;

    const bodyRaw = line.replace(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, "").trim();
    const cleaned = sanitizePlainText(bodyRaw);
    if (!cleaned) continue;

    for (const m of timeMatches) {
      const mins = Number(m[1]);
      const secs = Number(m[2]);
      const fracStr = m[3] || "0";
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      entries.push({ startSec: mins * 60 + secs + frac, text: cleaned, rawIndex: idx++ });
    }
  }

  entries.sort((a, b) => a.startSec - b.startSec || a.rawIndex - b.rawIndex);
  const cues: SubtitleCue[] = entries.map((e, i) => {
    const next = entries[i + 1];
    const endSec = next ? Math.max(e.startSec + 0.5, Math.min(next.startSec, e.startSec + 10)) : e.startSec + 4;
    const { speaker, body } = extractInlineSpeaker(e.text);
    return {
      id: `lrc-${i}`,
      rawIndex: i,
      startSec: e.startSec,
      endSec,
      text: body,
      lines: body.split("\n").filter(Boolean),
      speaker,
    };
  });
  return finalizeCueList(cues);
}

export function parseSubtitleFile(
  fileName: string,
  content: string,
): { format: SubtitleFormat; cues: SubtitleCue[] } {
  const format = detectSubtitleFormat(fileName, content);
  switch (format) {
    case "vtt":
      return { format, cues: parseVtt(content) };
    case "ass":
    case "ssa":
      return { format, cues: parseAssOrSsa(content) };
    case "lrc":
      return { format, cues: parseLrc(content) };
    default:
      return { format: "srt", cues: parseSrt(content) };
  }
}

/**
 * Normalizes cues for stitched Flag/Session trims where the active playback segment
 * may begin at `flagStartOffsetSec` or end at `flagEndOffsetSec`.
 */
export function buildUnifiedTimelineCues(
  cues: SubtitleCue[],
  options?: {
    clipOffsetSec?: number;
    flagStartOffsetSec?: number;
    flagEndOffsetSec?: number;
  },
): SubtitleCue[] {
  const clipOffset = options?.clipOffsetSec ?? 0;
  const flagStart = options?.flagStartOffsetSec ?? 0;
  const flagEnd = options?.flagEndOffsetSec;

  if (clipOffset === 0 && flagStart === 0 && flagEnd === undefined) {
    return cues;
  }

  return cues
    .filter((c) => {
      const shiftedStart = c.startSec + clipOffset;
      const shiftedEnd = c.endSec + clipOffset;
      if (flagEnd !== undefined && shiftedStart > flagEnd) return false;
      if (flagStart > 0 && shiftedEnd < flagStart) return false;
      return true;
    })
    .map((c) => ({
      ...c,
      startSec: Math.max(0, c.startSec + clipOffset),
      endSec: Math.max(0.1, c.endSec + clipOffset),
    }));
}

export function exportCuesToSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue, i) => {
      const body = cue.speaker ? `${cue.speaker}: ${cue.text}` : cue.text;
      return `${i + 1}\n${formatSubtitleTimestamp(cue.startSec, ",")} --> ${formatSubtitleTimestamp(cue.endSec, ",")}\n${body}`;
    })
    .join("\n\n");
}

export function exportCuesToVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map((cue) => {
      const text = cue.speaker ? `<v ${cue.speaker}>${cue.text}` : cue.text;
      return `${formatSubtitleTimestamp(cue.startSec, ".")} --> ${formatSubtitleTimestamp(cue.endSec, ".")}\n${text}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${body}\n`;
}
