import { useEffect, useState } from "react";
import { VideoFile } from "./types";
import {
  AiVisionConfig,
  getAiVisionConfig,
  isLlmConnected,
  normalizeLmStudioBaseUrl,
  normalizeOllamaBaseUrl,
} from "./aiVisionUtils";
import { getItemFolderPath, normalizeGpsInput } from "./gpsUtils";
import { getManualGpsOverride } from "./gpsManualStore";
import { getAiGpsForFolder, normalizeFolderKey } from "./aiGpsStore";

import { getAiGpsConfig } from "./aiGpsConfig";

export interface FolderTreePromptEntry {
  folderPath: string;
  parentPath?: string;
  folderName: string;
  siblingFolders?: string[];
  sampleFiles?: string[];
  anchorCoords?: string;
  itemCount: number;
  dateHint?: string;
  existingKnownLocation?: string;
  manualCount: number;
  exifCount: number;
  aiCount: number;
  unlocatedCount: number;
}

export interface AiGpsDeepItemSuggestion {
  videoId: string;
  fileName: string;
  folderPath: string;
  placeName: string;
  lat: number;
  lon: number;
  confidence: number;
  reasoning: string;
  model?: string;
}

export interface AiGpsFolderSuggestion {
  folderPath: string;
  placeName: string;
  lat: number;
  lon: number;
  confidence: number; // 0.0 - 1.0
  reasoning: string; // short 1-sentence explanation
  itemCount: number;
  manualCount: number;
  exifCount: number;
  unlocatedCount: number;
  existingAiPlaceName?: string;
  model?: string;
}

export const AI_GPS_SYSTEM_PROMPT = `You are a geographic itinerary expert for StitchDVR, a photo and video timeline organizer.
You will receive a JSON payload containing an album name and a full relative folder hierarchy (parent trip folders, numbered/chronological sibling folders, item counts, date hints, and any known EXIF/manual anchor locations).

Your task:
- Infer the most accurate real-world GPS coordinates for every folder whose location can reasonably be determined from the folder names, parent trip context, sibling chronology, and historical knowledge.
- Use trip itinerary reasoning! For example:
  - "Imperial Palace" inside "Nevada Trip Jan 2004" resolves to the historic Imperial Palace Hotel & Casino on the Las Vegas Strip (Las Vegas, NV), even though it was later renamed.
  - "Cortez" ordered between "Ely" and "Carlin" in a Nevada road trip resolves to Cortez, NV (not Cortez, CO).
  - Generic folders like "Day 2", "Photos", "iPhone", or "Misc" may inherit their parent trip folder's city/region at lower confidence (0.35–0.65) when clearly part of that single-destination trip, OR be omitted if the location is genuinely ambiguous/unknowable.
- Return ONLY a strict JSON array matching this exact structure (no markdown fences, no commentary):
[
  {
    "folderPath": "...",
    "placeName": "Hoover Dam, NV",
    "lat": 36.0161,
    "lon": -114.7377,
    "confidence": 0.98,
    "reasoning": "Matched landmark within Nevada Trip Jan 2004 itinerary."
  }
]
- Keep reasoning to ONE concise factual sentence (~25 words).
- Only include entries with valid WGS84 coordinates (lat in [-90, 90], lon in [-180, 180]).`;

export const AI_GPS_DETAILED_SYSTEM_PROMPT = `You are an expert geographic itinerary & digital forensics detective for StitchDVR, a photo and video timeline organizer.
You will receive a JSON payload containing an album name and a relative folder hierarchy (folder paths, neighboring chronological sibling folders, sample filenames, item counts, date hints, and any known EXIF/manual anchor coordinates).

Your task:
- Infer the most accurate real-world GPS coordinates for EVERY folder whose location can be determined from folder names, parent trip context, sibling chronology, filenames, timestamps, and historical/geographic knowledge.
- Use deep trip itinerary & timeline reasoning! For example:
  - "Imperial Palace" inside "Nevada Trip Jan 2004" resolves to the historic Imperial Palace Hotel & Casino on the Las Vegas Strip (Las Vegas, NV), even though it was later renamed.
  - "Cortez" ordered between "Ely" and "Carlin" in a Nevada road trip resolves to Cortez, NV (not Cortez, CO).
  - Generic folders like "Day 2", "Photos", "iPhone", or "Misc" may inherit or interpolate from their neighboring folders, filenames, and parent trip destination at appropriate confidence when clearly part of that trip.
- Provide DETAILED detective reasoning explaining every clue you used (folder name, surrounding neighbor folders, date hints, sample filenames, landmarks, routes/highways, and nearby anchors).
- Return ONLY a strict JSON array matching this exact structure (no markdown fences, no commentary):
[
  {
    "folderPath": "...",
    "placeName": "Hoover Dam, NV",
    "lat": 36.0161,
    "lon": -114.7377,
    "confidence": 0.98,
    "reasoning": "Matched Hoover Dam landmark within the Nevada Trip Jan 2004 itinerary, consistent with US-93 route between Boulder City and Kingman folders and timestamps."
  }
]
- Only include entries with valid WGS84 coordinates (lat in [-90, 90], lon in [-180, 180]).`;

/**
 * React hook returning the live strict opt-in LLM connection state.
 * Updates immediately whenever Settings -> AI & LLM connects, disconnects, or toggles enabled.
 */
export function useLlmConnection(): {
  config: AiVisionConfig;
  isConnected: boolean;
} {
  const [config, setConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());

  useEffect(() => {
    const sync = (evt?: Event) => {
      const detail = (evt as CustomEvent<AiVisionConfig> | undefined)?.detail;
      setConfig(detail || getAiVisionConfig());
    };
    window.addEventListener("stitch-ai-vision-config-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("stitch-ai-vision-config-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return {
    config,
    isConnected: isLlmConnected(config),
  };
}

function formatDateHint(minTs: number, maxTs: number): string | undefined {
  if (!Number.isFinite(minTs) || minTs <= 0) return undefined;
  const fmt = (ms: number) => {
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return "";
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };
  const a = fmt(minTs);
  const b = maxTs > minTs ? fmt(maxTs) : a;
  if (!a) return undefined;
  return a === b ? a : `${a} – ${b}`;
}

function stripDrivePrefix(path: string): string {
  const norm = (path || "").replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "").trim();
  return norm.replace(/^[a-zA-Z]:\/?/, "");
}

/**
 * Builds a single structured folder hierarchy summarizing every folder, its parent trip folder,
 * chronological siblings, date range hints, and known EXIF/manual anchors.
 * Never sends one request per photo.
 */
export function buildFolderTreeHierarchy(
  videos: VideoFile[],
  options?: { neighborWindow?: number; sampleFilesLimit?: number },
): FolderTreePromptEntry[] {
  const gpsCfg = getAiGpsConfig();
  const neighborWindow =
    options?.neighborWindow ?? gpsCfg.neighborFoldersWindow ?? 4;
  const sampleFilesLimit =
    options?.sampleFilesLimit ??
    (gpsCfg.includeFilenamesInPass1 ? gpsCfg.sampleFilesPerFolder ?? 12 : 0);

  const byFolder = new Map<
    string,
    {
      rawPath: string;
      itemCount: number;
      minTs: number;
      maxTs: number;
      manualCount: number;
      exifCount: number;
      aiCount: number;
      unlocatedCount: number;
      knownLocationCounts: Map<string, number>;
      sampleFiles: string[];
      anchorLatSum: number;
      anchorLonSum: number;
      anchorCoordCount: number;
    }
  >();

  for (const v of videos) {
    if (!v) continue;
    const rawFolder = getItemFolderPath(v) || v.relativePath || "";
    const cleaned = stripDrivePrefix(rawFolder) || "(Root)";
    const key = normalizeFolderKey(cleaned);
    let bucket = byFolder.get(key);
    if (!bucket) {
      bucket = {
        rawPath: cleaned,
        itemCount: 0,
        minTs: Infinity,
        maxTs: 0,
        manualCount: 0,
        exifCount: 0,
        aiCount: 0,
        unlocatedCount: 0,
        knownLocationCounts: new Map(),
        sampleFiles: [],
        anchorLatSum: 0,
        anchorLonSum: 0,
        anchorCoordCount: 0,
      };
      byFolder.set(key, bucket);
    }

    bucket.itemCount++;
    if (
      sampleFilesLimit > 0 &&
      bucket.sampleFiles.length < sampleFilesLimit &&
      v.name &&
      !bucket.sampleFiles.includes(v.name)
    ) {
      bucket.sampleFiles.push(v.name.slice(0, 180));
    }
    const ts = v.startTime > 0 ? v.startTime : v.lastModified || 0;
    if (ts > 0) {
      if (ts < bucket.minTs) bucket.minTs = ts;
      if (ts > bucket.maxTs) bucket.maxTs = ts;
    }

    const manual = getManualGpsOverride(v);
    if (manual || v.gpsSource === "manual") {
      bucket.manualCount++;
      if (manual && Number.isFinite(manual.lat) && Number.isFinite(manual.lng)) {
        bucket.anchorLatSum += manual.lat;
        bucket.anchorLonSum += manual.lng;
        bucket.anchorCoordCount++;
      }
      const loc = (manual?.locationName || v.locationName || "").trim();
      if (loc) bucket.knownLocationCounts.set(loc, (bucket.knownLocationCounts.get(loc) || 0) + 1);
    } else if (v.gpsSource === "exif" || normalizeGpsInput(v.gps)) {
      bucket.exifCount++;
      const c = normalizeGpsInput(v.gps);
      if (c) {
        bucket.anchorLatSum += c.lat;
        bucket.anchorLonSum += c.lng;
        bucket.anchorCoordCount++;
      }
      const loc = (v.locationName || "").trim();
      if (loc) bucket.knownLocationCounts.set(loc, (bucket.knownLocationCounts.get(loc) || 0) + 1);
    } else if (v.gpsSource === "ai_calculated" || getAiGpsForFolder(cleaned)) {
      bucket.aiCount++;
    } else {
      bucket.unlocatedCount++;
    }
  }

  // Group siblings by parent path for trip chronology context
  const childrenByParent = new Map<string, string[]>();
  for (const bucket of byFolder.values()) {
    const parts = bucket.rawPath.split("/").filter(Boolean);
    const parentPath = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
    const folderName = parts[parts.length - 1] || bucket.rawPath;
    const list = childrenByParent.get(parentPath) || [];
    list.push(folderName);
    childrenByParent.set(parentPath, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }

  const entries: FolderTreePromptEntry[] = [];
  for (const bucket of byFolder.values()) {
    const parts = bucket.rawPath.split("/").filter(Boolean);
    const parentPath = parts.length > 1 ? parts.slice(0, -1).join("/") : undefined;
    const folderName = parts[parts.length - 1] || bucket.rawPath;
    const siblingList = childrenByParent.get(parentPath || "") || [];
    const selfIdx = siblingList.indexOf(folderName);
    const nearbySiblings: string[] = [];
    if (selfIdx !== -1 && neighborWindow > 0) {
      for (
        let i = Math.max(0, selfIdx - neighborWindow);
        i <= Math.min(siblingList.length - 1, selfIdx + neighborWindow);
        i++
      ) {
        if (i !== selfIdx) nearbySiblings.push(siblingList[i]);
      }
    }
    let topKnown: string | undefined;
    let topCount = 0;
    for (const [loc, count] of bucket.knownLocationCounts.entries()) {
      if (count > topCount) {
        topCount = count;
        topKnown = loc;
      }
    }

    const anchorCoords =
      bucket.anchorCoordCount > 0
        ? `${(bucket.anchorLatSum / bucket.anchorCoordCount).toFixed(4)}, ${(bucket.anchorLonSum / bucket.anchorCoordCount).toFixed(4)}`
        : undefined;

    entries.push({
      folderPath: bucket.rawPath,
      ...(parentPath ? { parentPath } : {}),
      folderName,
      ...(nearbySiblings.length > 0 ? { siblingFolders: nearbySiblings } : {}),
      ...(sampleFilesLimit > 0 && bucket.sampleFiles.length > 0
        ? { sampleFiles: bucket.sampleFiles.slice(0, sampleFilesLimit) }
        : {}),
      ...(anchorCoords ? { anchorCoords } : {}),
      itemCount: bucket.itemCount,
      dateHint: formatDateHint(bucket.minTs, bucket.maxTs),
      ...(topKnown ? { existingKnownLocation: topKnown } : {}),
      manualCount: bucket.manualCount,
      exifCount: bucket.exifCount,
      aiCount: bucket.aiCount,
      unlocatedCount: bucket.unlocatedCount,
    });
  }

  entries.sort((a, b) =>
    a.folderPath.localeCompare(b.folderPath, undefined, { numeric: true, sensitivity: "base" }),
  );
  return entries;
}

function salvageCompleteObjectsFromTruncatedJson(text: string): any[] {
  const startArr = text.indexOf("[");
  const slice = startArr !== -1 ? text.slice(startArr) : text;
  const salvaged: any[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === "}") {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart !== -1) {
          const candidate = slice.slice(objStart, i + 1);
          try {
            const obj = JSON.parse(candidate);
            if (obj && typeof obj === "object" && !Array.isArray(obj)) {
              salvaged.push(obj);
            }
          } catch {
            // Skip malformed fragment
          }
          objStart = -1;
        }
      }
    }
  }
  return salvaged;
}

function parseJsonArrayFromText(
  rawText: string,
  opts?: { finishReason?: string | null },
): { items: any[]; salvagedFromTruncation: boolean } {
  // Strip inline <think>...</think> blocks emitted by some reasoning models
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Prefer content inside a fenced ```json ... ``` block if present
  const fencedMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  const cleaned = (fencedMatch ? fencedMatch[1] : withoutThink)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return { items: parsed, salvagedFromTruncation: false };
    if (parsed && Array.isArray((parsed as any).results)) {
      return { items: (parsed as any).results, salvagedFromTruncation: false };
    }
    if (parsed && Array.isArray((parsed as any).folders)) {
      return { items: (parsed as any).folders, salvagedFromTruncation: false };
    }
    if (parsed && Array.isArray((parsed as any).items)) {
      return { items: (parsed as any).items, salvagedFromTruncation: false };
    }
  } catch {
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (Array.isArray(parsed)) return { items: parsed, salvagedFromTruncation: false };
      } catch {
        // Fall through to object salvaging
      }
    }
  }

  // Salvage complete objects if the array was truncated mid-stream (e.g. finish_reason: "length")
  const salvaged = salvageCompleteObjectsFromTruncatedJson(cleaned);
  if (salvaged.length > 0) {
    return { items: salvaged, salvagedFromTruncation: true };
  }

  if (opts?.finishReason === "length") {
    throw new Error(
      "LLM response hit max_tokens before returning a complete JSON array (common with reasoning models). Increase Max Response Tokens or lower Folders per Batch in Settings -> AI & LLM.",
    );
  }
  throw new Error("The configured LLM did not return a valid JSON array.");
}

function sanitizeSuggestions(
  rawItems: any[],
  entriesByPath: Map<string, FolderTreePromptEntry>,
  modelUsed?: string,
): AiGpsFolderSuggestion[] {
  const out: AiGpsFolderSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const rawPath = typeof item.folderPath === "string" ? item.folderPath.trim() : "";
    if (!rawPath) continue;
    const norm = normalizeFolderKey(stripDrivePrefix(rawPath));
    const entry = entriesByPath.get(norm);
    if (!entry || seen.has(norm)) continue;

    const lat = Number(item.lat);
    const lon = Number(item.lon ?? item.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    if (Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001) continue;

    const confRaw = Number(item.confidence);
    const confidence = Number.isFinite(confRaw)
      ? Math.max(0, Math.min(1, Math.round(confRaw * 100) / 100))
      : 0.7;
    const placeName =
      typeof item.placeName === "string" && item.placeName.trim()
        ? item.placeName.trim().slice(0, 200)
        : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const reasoning =
      typeof item.reasoning === "string" && item.reasoning.trim()
        ? item.reasoning.trim().slice(0, 1600)
        : "Inferred from folder path and trip itinerary context.";

    const existingAi = getAiGpsForFolder(entry.folderPath);
    seen.add(norm);
    out.push({
      folderPath: entry.folderPath,
      placeName,
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      confidence,
      reasoning,
      itemCount: entry.itemCount,
      manualCount: entry.manualCount,
      exifCount: entry.exifCount,
      unlocatedCount: entry.unlocatedCount,
      existingAiPlaceName: existingAi?.placeName,
      model: modelUsed,
    });
  }
  return out;
}

export interface CalculateFolderTreeGpsOptions {
  videos: VideoFile[];
  albumName?: string;
  config?: AiVisionConfig;
  signal?: AbortSignal;
  /** Optional explicit subset of folders (for chunked background Pass 1 runs). */
  folderEntriesOverride?: FolderTreePromptEntry[];
}

export interface CalculateFolderTreeGpsResult {
  suggestions: AiGpsFolderSuggestion[];
  totalFoldersAnalyzed: number;
  totalFoldersAvailable?: number;
  model: string;
  truncated?: boolean;
}

/**
 * Performs a single structured batch text pass sending the full relative folder hierarchy
 * to the configured LLM (Server Gemini, local LM Studio, local Ollama, or Gemini BYOK).
 */
export async function calculateFolderTreeGpsWithAi({
  videos,
  albumName,
  config: providedConfig,
  signal,
  folderEntriesOverride,
}: CalculateFolderTreeGpsOptions): Promise<CalculateFolderTreeGpsResult> {
  const config = providedConfig || getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  if (!isLlmConnected(config)) {
    throw new Error("No LLM is connected. Configure and enable a provider in Settings -> AI & LLM.");
  }

  const hierarchy = folderEntriesOverride ?? buildFolderTreeHierarchy(videos);
  if (hierarchy.length === 0) {
    throw new Error("No folders found in the selected album or view.");
  }

  const requestedCap = gpsCfg.maxFoldersPerBatch;
  const batchCap = folderEntriesOverride
    ? hierarchy.length
    : requestedCap <= 0
      ? hierarchy.length
      : Math.max(1, requestedCap);
  const batchFolders = hierarchy.slice(0, batchCap);
  const entriesByPath = new Map<string, FolderTreePromptEntry>();
  for (const e of batchFolders) {
    entriesByPath.set(normalizeFolderKey(e.folderPath), e);
  }

  const sampleCap = gpsCfg.sampleFilesPerFolder ?? 12;
  const promptPayload = batchFolders.map((f) => ({
    folderPath: f.folderPath,
    ...(f.siblingFolders?.length ? { neighborFolders: f.siblingFolders } : {}),
    ...(gpsCfg.includeFilenamesInPass1 && sampleCap > 0 && f.sampleFiles?.length
      ? { sampleFiles: f.sampleFiles.slice(0, sampleCap) }
      : {}),
    ...(gpsCfg.includeAnchorContext && f.anchorCoords ? { anchorCoords: f.anchorCoords } : {}),
    itemCount: f.itemCount,
    ...(f.dateHint ? { dateHint: f.dateHint } : {}),
    ...(gpsCfg.includeAnchorContext && f.existingKnownLocation
      ? { existingKnownLocation: f.existingKnownLocation }
      : {}),
  }));

  const pass1SystemPrompt = gpsCfg.detailedResponses
    ? AI_GPS_DETAILED_SYSTEM_PROMPT
    : AI_GPS_SYSTEM_PROMPT;
  const configuredMaxTokens = gpsCfg.maxResponseTokens === 0 ? 0 : Math.max(512, gpsCfg.maxResponseTokens || 16384);

  if (config.provider === "gemini_server") {
    const model = config.geminiServerModel || "gemini-helium";
    const res = await fetch("/api/ai/calculate-gps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        albumName,
        model,
        folders: promptPayload,
      }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Server Gemini request failed (HTTP ${res.status}).`);
    }
    const suggestions = sanitizeSuggestions(
      Array.isArray(data.results) ? data.results : [],
      entriesByPath,
      data.model || model,
    );
    return {
      suggestions,
      totalFoldersAnalyzed: batchFolders.length,
      totalFoldersAvailable: hierarchy.length,
      model: data.model || model,
    };
  }

  const userPrompt = `Analyze this full relative folder hierarchy and return strictly typed JSON:\n${JSON.stringify(
    { albumName: albumName || null, totalFolders: promptPayload.length, folders: promptPayload },
    null,
    2,
  )}`;

  if (config.provider === "lm_studio") {
    const baseUrl = normalizeLmStudioBaseUrl(config.lmStudioBaseUrl);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.lmStudioApiKey?.trim()) {
      headers["Authorization"] = `Bearer ${config.lmStudioApiKey.trim()}`;
    }
    const model = config.lmStudioModel || config.lastVerifiedModel || "local-model";
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        temperature: gpsCfg.promptTemperature ?? 0.1,
        ...(configuredMaxTokens > 0 ? { max_tokens: configuredMaxTokens } : {}),
        messages: [
          { role: "system", content: pass1SystemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`LM Studio returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 180)}` : ""}`);
    }
    const data = await res.json();
    const choice = data?.choices?.[0];
    const finishReason = choice?.finish_reason || null;
    const rawContent = String(choice?.message?.content || "").trim();
    const content = rawContent || String(choice?.message?.reasoning_content || "");
    const { items: parsed, salvagedFromTruncation } = parseJsonArrayFromText(content, { finishReason });
    return {
      suggestions: sanitizeSuggestions(parsed, entriesByPath, model),
      totalFoldersAnalyzed: batchFolders.length,
      totalFoldersAvailable: hierarchy.length,
      model,
      truncated: finishReason === "length" || salvagedFromTruncation,
    };
  }

  if (config.provider === "ollama") {
    const baseUrl = normalizeOllamaBaseUrl(config.ollamaBaseUrl);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.ollamaApiKey?.trim()) {
      headers["Authorization"] = `Bearer ${config.ollamaApiKey.trim()}`;
    }
    const model = config.ollamaModel || config.lastVerifiedModel || "";
    if (!model) {
      throw new Error("No Ollama model selected. Test & choose a model in Settings -> AI & LLM.");
    }
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        messages: [
          { role: "system", content: pass1SystemPrompt },
          { role: "user", content: userPrompt },
        ],
        options: {
          temperature: gpsCfg.promptTemperature ?? 0.1,
          ...(configuredMaxTokens > 0 ? { num_predict: configuredMaxTokens } : {}),
        },
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Ollama returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 180)}` : ""}`);
    }
    const data = await res.json();
    const finishReason = data?.done_reason || null;
    const content = String(data?.message?.content || "");
    const { items: parsed, salvagedFromTruncation } = parseJsonArrayFromText(content, { finishReason });
    return {
      suggestions: sanitizeSuggestions(parsed, entriesByPath, model),
      totalFoldersAnalyzed: batchFolders.length,
      totalFoldersAvailable: hierarchy.length,
      model,
      truncated: finishReason === "length" || salvagedFromTruncation,
    };
  }

  if (config.provider === "gemini") {
    const key = (config.geminiCustomApiKey || "").trim();
    if (!key) {
      throw new Error("No Gemini BYOK API key configured in Settings -> AI & LLM.");
    }
    const model = config.geminiModel || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: pass1SystemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: gpsCfg.promptTemperature ?? 0.1,
          ...(configuredMaxTokens > 0 ? { maxOutputTokens: configuredMaxTokens } : {}),
        },
      }),
      signal,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `Gemini API returned HTTP ${res.status}.`);
    }
    const data = await res.json();
    const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]");
    const { items: parsed, salvagedFromTruncation } = parseJsonArrayFromText(text);
    return {
      suggestions: sanitizeSuggestions(parsed, entriesByPath, model),
      totalFoldersAnalyzed: batchFolders.length,
      totalFoldersAvailable: hierarchy.length,
      model,
      truncated: salvagedFromTruncation,
    };
  }

  throw new Error("Unsupported LLM provider.");
}

export const AI_DEEP_GPS_SYSTEM_PROMPT = `You are a geographic detective for StitchDVR, a photo and video timeline organizer.
You will receive a JSON array of unlocated photos/videos with their folderPath, filename, timestamp, folder anchor (if any), and neighboring items' filenames/locations.
Use folder structure, filenames, timestamps, and itinerary continuity to estimate the most accurate GPS coordinates for each item.
Return ONLY a strict JSON array matching:
[
  {
    "videoId": "...",
    "placeName": "Hoover Dam Overlook, NV",
    "lat": 36.0161,
    "lon": -114.7377,
    "confidence": 0.85,
    "reasoning": "Shot 12 minutes after Hoover Dam anchor along US-93."
  }
]
Keep reasoning to ONE concise sentence.`;

export const AI_DEEP_GPS_DETAILED_SYSTEM_PROMPT = `You are an expert geographic & timeline forensics detective for StitchDVR, a photo and video timeline organizer.
You will receive a JSON array of photos/videos with their folderPath, filename, timestamp, folder anchor (if any), and neighboring items' filenames/locations.
Analyze every item carefully using folder hierarchy, chronological timestamps, burst sequences, filename prefixes/clues, and itinerary travel speeds between known anchors to estimate the most accurate GPS coordinates for EACH item.
Provide DETAILED detective reasoning explaining the timeline, folder, filename, and geographic route clues used.
Return ONLY a strict JSON array matching:
[
  {
    "videoId": "...",
    "placeName": "Hoover Dam Overlook, NV",
    "lat": 36.0161,
    "lon": -114.7377,
    "confidence": 0.85,
    "reasoning": "Captured 12 minutes after the Boulder City EXIF anchor heading east along US-93 toward Hoover Dam, matching neighboring spillway clip timestamps and folder chronology."
  }
]`;

export interface DeepGpsPromptItem {
  video: VideoFile;
  folderPath: string;
  timestamp?: string;
  folderAnchor?: string;
  prevNeighbor?: string;
  nextNeighbor?: string;
}

/**
 * Pass 2: Deep detective item-level GPS inference for batches of unlocated photos/videos
 * using folder hierarchy, sequential timelines, filenames, and nearby anchors.
 */
export async function calculateDeepItemGpsWithAi({
  items,
  config: providedConfig,
  signal,
}: {
  items: DeepGpsPromptItem[];
  config?: AiVisionConfig;
  signal?: AbortSignal;
}): Promise<{ suggestions: AiGpsDeepItemSuggestion[]; model: string; truncated?: boolean }> {
  const config = providedConfig || getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  if (!isLlmConnected(config)) {
    throw new Error("No LLM is connected. Configure and enable a provider in Settings -> AI & LLM.");
  }
  if (!items.length) return { suggestions: [], model: "" };

  const deepCap = gpsCfg.maxItemsPerDeepBatch === 0 ? items.length : Math.max(1, gpsCfg.maxItemsPerDeepBatch || 25);
  const capped = items.slice(0, deepCap);
  const byId = new Map<string, DeepGpsPromptItem>();
  for (const it of capped) byId.set(it.video.id, it);

  const deepSystemPrompt = gpsCfg.detailedResponses
    ? AI_DEEP_GPS_DETAILED_SYSTEM_PROMPT
    : AI_DEEP_GPS_SYSTEM_PROMPT;
  const configuredMaxTokens = gpsCfg.maxResponseTokens === 0 ? 0 : Math.max(512, gpsCfg.maxResponseTokens || 16384);

  const payload = capped.map((it) => ({
    videoId: it.video.id,
    fileName: it.video.name,
    folderPath: it.folderPath,
    ...(it.timestamp ? { timestamp: it.timestamp } : {}),
    ...(it.folderAnchor ? { folderAnchor: it.folderAnchor } : {}),
    ...(it.prevNeighbor ? { prevNeighbor: it.prevNeighbor } : {}),
    ...(it.nextNeighbor ? { nextNeighbor: it.nextNeighbor } : {}),
  }));

  const sanitizeDeep = (rawArr: any[], modelUsed: string): AiGpsDeepItemSuggestion[] => {
    const out: AiGpsDeepItemSuggestion[] = [];
    const seen = new Set<string>();
    for (const r of rawArr) {
      if (!r || typeof r !== "object") continue;
      const videoId = typeof r.videoId === "string" ? r.videoId.trim() : "";
      const source = byId.get(videoId);
      if (!source || seen.has(videoId)) continue;
      const lat = Number(r.lat);
      const lon = Number(r.lon ?? r.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
      if (Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001) continue;
      const confRaw = Number(r.confidence);
      const confidence = Number.isFinite(confRaw)
        ? Math.max(0, Math.min(1, Math.round(confRaw * 100) / 100))
        : 0.65;
      seen.add(videoId);
      out.push({
        videoId,
        fileName: source.video.name,
        folderPath: source.folderPath,
        placeName:
          typeof r.placeName === "string" && r.placeName.trim()
            ? r.placeName.trim().slice(0, 200)
            : `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        confidence,
        reasoning:
          typeof r.reasoning === "string" && r.reasoning.trim()
            ? r.reasoning.trim().slice(0, 1600)
            : "Refined from folder structure and timeline context.",
        model: modelUsed,
      });
    }
    return out;
  };

  if (config.provider === "gemini_server") {
    const model = config.geminiServerModel || "gemini-helium";
    const res = await fetch("/api/ai/deep-gps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, items: payload }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Server Gemini deep GPS failed (HTTP ${res.status}).`);
    }
    return {
      suggestions: sanitizeDeep(Array.isArray(data.results) ? data.results : [], data.model || model),
      model: data.model || model,
    };
  }

  const userPrompt = `Refine GPS coordinates for these items and return strictly typed JSON:\n${JSON.stringify(
    { totalItems: payload.length, items: payload },
    null,
    2,
  )}`;

  if (config.provider === "lm_studio") {
    const baseUrl = normalizeLmStudioBaseUrl(config.lmStudioBaseUrl);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.lmStudioApiKey?.trim()) headers["Authorization"] = `Bearer ${config.lmStudioApiKey.trim()}`;
    const model = config.lmStudioModel || config.lastVerifiedModel || "local-model";
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        temperature: gpsCfg.promptTemperature ?? 0.1,
        ...(configuredMaxTokens > 0 ? { max_tokens: configuredMaxTokens } : {}),
        messages: [
          { role: "system", content: deepSystemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`LM Studio HTTP ${res.status}${txt ? `: ${txt.slice(0, 180)}` : ""}`);
    }
    const data = await res.json();
    const choice = data?.choices?.[0];
    const finishReason = choice?.finish_reason || null;
    const rawContent = String(choice?.message?.content || "").trim();
    const content = rawContent || String(choice?.message?.reasoning_content || "");
    const { items: parsed, salvagedFromTruncation } = parseJsonArrayFromText(content, { finishReason });
    return {
      suggestions: sanitizeDeep(parsed, model),
      model,
      truncated: finishReason === "length" || salvagedFromTruncation,
    };
  }

  if (config.provider === "ollama") {
    const baseUrl = normalizeOllamaBaseUrl(config.ollamaBaseUrl);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.ollamaApiKey?.trim()) headers["Authorization"] = `Bearer ${config.ollamaApiKey.trim()}`;
    const model = config.ollamaModel || config.lastVerifiedModel || "";
    if (!model) throw new Error("No Ollama model selected in Settings -> AI & LLM.");
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        messages: [
          { role: "system", content: deepSystemPrompt },
          { role: "user", content: userPrompt },
        ],
        options: {
          temperature: gpsCfg.promptTemperature ?? 0.1,
          ...(configuredMaxTokens > 0 ? { num_predict: configuredMaxTokens } : {}),
        },
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Ollama HTTP ${res.status}${txt ? `: ${txt.slice(0, 180)}` : ""}`);
    }
    const data = await res.json();
    const finishReason = data?.done_reason || null;
    const content = String(data?.message?.content || "");
    const { items: parsed, salvagedFromTruncation } = parseJsonArrayFromText(content, { finishReason });
    return {
      suggestions: sanitizeDeep(parsed, model),
      model,
      truncated: finishReason === "length" || salvagedFromTruncation,
    };
  }

  if (config.provider === "gemini") {
    const key = (config.geminiCustomApiKey || "").trim();
    if (!key) throw new Error("No Gemini BYOK API key configured.");
    const model = config.geminiModel || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: deepSystemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: gpsCfg.promptTemperature ?? 0.1,
          ...(configuredMaxTokens > 0 ? { maxOutputTokens: configuredMaxTokens } : {}),
        },
      }),
      signal,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `Gemini API returned HTTP ${res.status}.`);
    }
    const data = await res.json();
    const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]");
    const { items: parsed, salvagedFromTruncation } = parseJsonArrayFromText(text);
    return { suggestions: sanitizeDeep(parsed, model), model, truncated: salvagedFromTruncation };
  }

  throw new Error("Unsupported LLM provider.");
}
