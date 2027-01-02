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
- Keep reasoning to ONE short sentence (max ~22 words).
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
export function buildFolderTreeHierarchy(videos: VideoFile[]): FolderTreePromptEntry[] {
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
    if (bucket.sampleFiles.length < 8 && v.name && !bucket.sampleFiles.includes(v.name)) {
      bucket.sampleFiles.push(v.name.slice(0, 80));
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
    const siblings = (childrenByParent.get(parentPath || "") || []).filter((s) => s !== folderName);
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
      ...(siblings.length > 0 ? { siblingFolders: siblings.slice(0, 16) } : {}),
      ...(bucket.sampleFiles.length > 0 ? { sampleFiles: bucket.sampleFiles } : {}),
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

function parseJsonArrayFromText(rawText: string): any[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray((parsed as any).results)) return (parsed as any).results;
    if (parsed && Array.isArray((parsed as any).folders)) return (parsed as any).folders;
  } catch {
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // ignore
      }
    }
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
        ? item.placeName.trim().slice(0, 140)
        : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const reasoning =
      typeof item.reasoning === "string" && item.reasoning.trim()
        ? item.reasoning.trim().slice(0, 240)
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
  model: string;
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

  const batchCap = folderEntriesOverride ? 250 : Math.max(5, Math.min(250, gpsCfg.maxFoldersPerBatch || 30));
  const batchFolders = hierarchy.slice(0, batchCap);
  const entriesByPath = new Map<string, FolderTreePromptEntry>();
  for (const e of batchFolders) {
    entriesByPath.set(normalizeFolderKey(e.folderPath), e);
  }

  const promptPayload = batchFolders.map((f) => ({
    folderPath: f.folderPath,
    ...(f.parentPath ? { parentPath: f.parentPath } : {}),
    folderName: f.folderName,
    ...(f.siblingFolders?.length ? { siblingFolders: f.siblingFolders } : {}),
    ...(gpsCfg.includeFilenamesInPass1 && f.sampleFiles?.length ? { sampleFiles: f.sampleFiles } : {}),
    ...(gpsCfg.includeAnchorContext && f.anchorCoords ? { anchorCoords: f.anchorCoords } : {}),
    itemCount: f.itemCount,
    ...(f.dateHint ? { dateHint: f.dateHint } : {}),
    ...(gpsCfg.includeAnchorContext && f.existingKnownLocation
      ? { existingKnownLocation: f.existingKnownLocation }
      : {}),
  }));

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
        max_tokens: Math.max(1024, gpsCfg.maxResponseTokens || config.lmStudioMaxTokens || 2048),
        messages: [
          { role: "system", content: AI_GPS_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`LM Studio returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ""}`);
    }
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || "[]");
    const parsed = parseJsonArrayFromText(content);
    return {
      suggestions: sanitizeSuggestions(parsed, entriesByPath, model),
      totalFoldersAnalyzed: batchFolders.length,
      model,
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
          { role: "system", content: AI_GPS_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        options: { temperature: gpsCfg.promptTemperature ?? 0.1, num_predict: Math.max(1024, gpsCfg.maxResponseTokens || 2048) },
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Ollama returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ""}`);
    }
    const data = await res.json();
    const content = String(data?.message?.content || "[]");
    const parsed = parseJsonArrayFromText(content);
    return {
      suggestions: sanitizeSuggestions(parsed, entriesByPath, model),
      totalFoldersAnalyzed: batchFolders.length,
      model,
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
        systemInstruction: { parts: [{ text: AI_GPS_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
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
    const parsed = parseJsonArrayFromText(text);
    return {
      suggestions: sanitizeSuggestions(parsed, entriesByPath, model),
      totalFoldersAnalyzed: batchFolders.length,
      model,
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
Keep reasoning to ONE short sentence.`;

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
}): Promise<{ suggestions: AiGpsDeepItemSuggestion[]; model: string }> {
  const config = providedConfig || getAiVisionConfig();
  const gpsCfg = getAiGpsConfig();
  if (!isLlmConnected(config)) {
    throw new Error("No LLM is connected. Configure and enable a provider in Settings -> AI & LLM.");
  }
  if (!items.length) return { suggestions: [], model: "" };

  const capped = items.slice(0, Math.max(1, Math.min(60, gpsCfg.maxItemsPerDeepBatch || 20)));
  const byId = new Map<string, DeepGpsPromptItem>();
  for (const it of capped) byId.set(it.video.id, it);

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
            ? r.placeName.trim().slice(0, 140)
            : `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        confidence,
        reasoning:
          typeof r.reasoning === "string" && r.reasoning.trim()
            ? r.reasoning.trim().slice(0, 240)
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
    { items: payload },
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
        max_tokens: Math.max(1024, gpsCfg.maxResponseTokens || config.lmStudioMaxTokens || 2048),
        messages: [
          { role: "system", content: AI_DEEP_GPS_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`LM Studio HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ""}`);
    }
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || "[]");
    return { suggestions: sanitizeDeep(parseJsonArrayFromText(content), model), model };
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
          { role: "system", content: AI_DEEP_GPS_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        options: {
          temperature: gpsCfg.promptTemperature ?? 0.1,
          num_predict: Math.max(1024, gpsCfg.maxResponseTokens || 2048),
        },
      }),
      signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Ollama HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ""}`);
    }
    const data = await res.json();
    const content = String(data?.message?.content || "[]");
    return { suggestions: sanitizeDeep(parseJsonArrayFromText(content), model), model };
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
        systemInstruction: { parts: [{ text: AI_DEEP_GPS_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: gpsCfg.promptTemperature ?? 0.1 },
      }),
      signal,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `Gemini API returned HTTP ${res.status}.`);
    }
    const data = await res.json();
    const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]");
    return { suggestions: sanitizeDeep(parseJsonArrayFromText(text), model), model };
  }

  throw new Error("Unsupported LLM provider.");
}
