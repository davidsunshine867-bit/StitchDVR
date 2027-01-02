import "dotenv/config";
import express from "express";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const ALLOWED_SERVER_GEMINI_MODELS = new Set([
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
]);

function resolveServerGeminiModel(raw?: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (ALLOWED_SERVER_GEMINI_MODELS.has(s)) return s;
  return "gemini-helium";
}

function getServerGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

interface FolderGpsPromptEntry {
  folderPath: string;
  parentPath?: string;
  folderName: string;
  siblingFolders?: string[];
  sampleFiles?: string[];
  anchorCoords?: string;
  itemCount: number;
  dateHint?: string;
  existingKnownLocation?: string;
}

const DEEP_GPS_RESPONSE_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      videoId: { type: "string", description: "Exact videoId from the input array." },
      placeName: { type: "string", description: "Concise place name or landmark." },
      lat: { type: "number", description: "Latitude in decimal degrees (-90 to 90)." },
      lon: { type: "number", description: "Longitude in decimal degrees (-180 to 180)." },
      confidence: { type: "number", description: "Confidence between 0.0 and 1.0." },
      reasoning: { type: "string", description: "Short detective explanation (1 sentence)." },
    },
    required: ["videoId", "placeName", "lat", "lon", "confidence", "reasoning"],
  },
};

const DEEP_GPS_SYSTEM_INSTRUCTION = `You are a geographic detective for StitchDVR, a photo and video timeline organizer.
You will receive a JSON array of unlocated photos/videos along with each item's exact folderPath, filename, timestamp, neighboring filenames/locations, and any nearby folder anchor coordinates.
Infer the most accurate GPS coordinates using folder hierarchy, descriptive filenames, chronological sequence, and travel speed plausibility between known anchors.
Return ONLY a strict JSON array of objects with exact keys: videoId, placeName, lat, lon, confidence (0.0-1.0), reasoning (1 short sentence).`;

const AI_GPS_RESPONSE_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      folderPath: {
        type: "string",
        description: "Exact relative folderPath from the input array.",
      },
      placeName: {
        type: "string",
        description:
          "Concise human-readable place name (e.g. 'Hoover Dam, NV' or 'Las Vegas, NV').",
      },
      lat: {
        type: "number",
        description: "Latitude in decimal degrees between -90 and 90.",
      },
      lon: {
        type: "number",
        description: "Longitude in decimal degrees between -180 and 180.",
      },
      confidence: {
        type: "number",
        description: "Confidence score between 0.0 and 1.0.",
      },
      reasoning: {
        type: "string",
        description:
          "Short 1-sentence explanation citing itinerary context, landmarks, or historical clues.",
      },
    },
    required: ["folderPath", "placeName", "lat", "lon", "confidence", "reasoning"],
  },
} as const;

const AI_GPS_SYSTEM_INSTRUCTION = `You are a geographic itinerary expert for StitchDVR, a photo and video timeline organizer.
You will receive a JSON payload containing an album name and a full relative folder hierarchy (parent trip folders, numbered/chronological sibling folders, item counts, date hints, and any known EXIF/manual anchor locations).

Your task:
- Infer the most accurate real-world GPS coordinates for every folder whose location can reasonably be determined from the folder names, parent trip context, sibling chronology, and historical knowledge.
- Use trip itinerary reasoning! For example:
  - "Imperial Palace" inside "Nevada Trip Jan 2004" resolves to the historic Imperial Palace Hotel & Casino on the Las Vegas Strip (Las Vegas, NV), even though it was later renamed.
  - "Cortez" ordered between "Ely" and "Carlin" in a Nevada road trip resolves to Cortez, NV (not Cortez, CO).
  - Generic folders like "Day 2", "Photos", "iPhone", or "Misc" may inherit their parent trip folder's city/region at lower confidence (0.35–0.65) when clearly part of that single-destination trip, OR be omitted if the location is genuinely ambiguous/unknowable.
- Return ONLY a JSON array matching the requested schema. Include the exact input folderPath for each returned item.
- Keep reasoning to ONE short, clear sentence (max ~22 words).
- Only include entries with valid WGS84 coordinates (lat in [-90, 90], lon in [-180, 180]). Do not invent coordinates for purely abstract folders like "Desktop", "Downloads", or "Favorites" without geographic context.`;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface CpuSample {
  idle: number;
  total: number;
}

function readCpuSample(): CpuSample {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

let prevCpuSample: CpuSample = readCpuSample();
let cachedNvidia: {
  checkedAt: number;
  available: boolean;
  gpuUsagePct: number | null;
  gpuMemUsedMb: number | null;
  gpuMemTotalMb: number | null;
  gpuName: string | null;
} = {
  checkedAt: 0,
  available: true,
  gpuUsagePct: null,
  gpuMemUsedMb: null,
  gpuMemTotalMb: null,
  gpuName: null,
};
let nvidiaProbeInFlight = false;

function refreshNvidiaSmiIfStale(): void {
  const now = Date.now();
  const minIntervalMs = cachedNvidia.available ? 1500 : 60_000;
  if (nvidiaProbeInFlight || now - cachedNvidia.checkedAt < minIntervalMs) {
    return;
  }
  nvidiaProbeInFlight = true;
  cachedNvidia.checkedAt = now;
  execFile(
    "nvidia-smi",
    [
      "--query-gpu=utilization.gpu,memory.used,memory.total,name",
      "--format=csv,noheader,nounits",
    ],
    { timeout: 1200, windowsHide: true },
    (err, stdout) => {
      nvidiaProbeInFlight = false;
      if (err || !stdout || !stdout.trim()) {
        cachedNvidia = {
          checkedAt: Date.now(),
          available: false,
          gpuUsagePct: null,
          gpuMemUsedMb: null,
          gpuMemTotalMb: null,
          gpuName: null,
        };
        return;
      }
      const line = stdout.trim().split(/\r?\n/)[0] || "";
      const parts = line.split(",").map((s) => s.trim());
      const util = Number(parts[0]);
      const used = Number(parts[1]);
      const total = Number(parts[2]);
      cachedNvidia = {
        checkedAt: Date.now(),
        available: true,
        gpuUsagePct: Number.isFinite(util) ? util : null,
        gpuMemUsedMb: Number.isFinite(used) ? used : null,
        gpuMemTotalMb: Number.isFinite(total) ? total : null,
        gpuName: parts[3] || null,
      };
    },
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  const portArgIndex = process.argv.indexOf("--port");
  const portFromArg =
    portArgIndex !== -1 ? Number(process.argv[portArgIndex + 1]) : NaN;
  const PORT = Number.isFinite(portFromArg)
    ? portFromArg
    : Number(process.env.PORT) || 3000;

  app.get("/api/ai/status", (_req, res) => {
    const serverGeminiAvailable = Boolean((process.env.GEMINI_API_KEY || "").trim());
    res.setHeader("Cache-Control", "no-store");
    res.json({
      serverGeminiAvailable,
      defaultModel: "gemini-helium",
      availableModels: [
        { id: "gemini-helium", label: "Gemini Helium (Recommended · Fast)" },
        { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (Ultra Fast)" },
      ],
    });
  });

  app.post("/api/ai/test", async (req, res) => {
    const ai = getServerGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        message: "Server Gemini API key is not configured. Check Settings > Secrets or use a local Ollama / LM Studio endpoint.",
      });
      return;
    }
    const model = resolveServerGeminiModel(req.body?.model);
    try {
      const interaction = await ai.interactions.create({
        model,
        input: "Reply with the single word: READY",
        generation_config: { thinking_level: "low" },
        store: false,
      });
      const reply = (interaction.output_text || "READY").trim().slice(0, 32);
      res.json({
        ok: true,
        model,
        message: `Connected to ${model} (${reply || "READY"}).`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to connect to Gemini API.";
      res.status(502).json({
        ok: false,
        message: msg,
      });
    }
  });

  app.post("/api/ai/calculate-gps", async (req, res) => {
    const ai = getServerGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: "Server Gemini API key is not configured. Check Settings > Secrets or switch to LM Studio / Ollama.",
      });
      return;
    }

    const rawFolders = req.body?.folders;
    if (!Array.isArray(rawFolders) || rawFolders.length === 0) {
      res.status(400).json({ ok: false, error: "Request must include a non-empty folders array." });
      return;
    }
    if (rawFolders.length > 5000) {
      res.status(400).json({ ok: false, error: "Too many folders in a single batch (max 5000)." });
      return;
    }

    const sanitized: FolderGpsPromptEntry[] = [];
    for (const entry of rawFolders) {
      if (!entry || typeof entry !== "object") continue;
      const folderPath = typeof entry.folderPath === "string" ? entry.folderPath.trim().slice(0, 600) : "";
      if (!folderPath) continue;
      const folderName = typeof entry.folderName === "string"
        ? entry.folderName.trim().slice(0, 220)
        : folderPath.split(/[\\/]/).filter(Boolean).pop() || folderPath;
      const parentPath = typeof entry.parentPath === "string" ? entry.parentPath.trim().slice(0, 450) : undefined;
      const itemCount = Number.isFinite(Number(entry.itemCount))
        ? Math.max(0, Math.floor(Number(entry.itemCount)))
        : 0;
      const dateHint = typeof entry.dateHint === "string" ? entry.dateHint.trim().slice(0, 100) : undefined;
      const existingKnownLocation = typeof entry.existingKnownLocation === "string"
        ? entry.existingKnownLocation.trim().slice(0, 180)
        : undefined;
      const siblingFolders = Array.isArray(entry.siblingFolders)
        ? entry.siblingFolders
            .filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
            .slice(0, 200)
            .map((s: string) => s.trim().slice(0, 140))
        : undefined;

      const sampleFiles = Array.isArray(entry.sampleFiles)
        ? entry.sampleFiles
            .filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
            .slice(0, 5000)
            .map((s: string) => s.trim().slice(0, 180))
        : undefined;
      const anchorCoords =
        typeof entry.anchorCoords === "string" ? entry.anchorCoords.trim().slice(0, 80) : undefined;

      sanitized.push({
        folderPath,
        ...(parentPath ? { parentPath } : {}),
        folderName,
        ...(siblingFolders?.length ? { siblingFolders } : {}),
        ...(sampleFiles?.length ? { sampleFiles } : {}),
        ...(anchorCoords ? { anchorCoords } : {}),
        itemCount,
        ...(dateHint ? { dateHint } : {}),
        ...(existingKnownLocation ? { existingKnownLocation } : {}),
      });
    }

    if (sanitized.length === 0) {
      res.status(400).json({ ok: false, error: "No valid folder entries found." });
      return;
    }

    const albumName =
      typeof req.body?.albumName === "string"
        ? req.body.albumName.trim().slice(0, 160)
        : undefined;
    const model = resolveServerGeminiModel(req.body?.model);

    const promptPayload = JSON.stringify(
      {
        albumName: albumName || null,
        totalFolders: sanitized.length,
        folders: sanitized,
      },
      null,
      2,
    );

    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: AI_GPS_SYSTEM_INSTRUCTION,
        input: `Analyze this folder hierarchy and infer accurate GPS coordinates as a single JSON array:\n${promptPayload}`,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: AI_GPS_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
        },
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const rawText = (interaction.output_text || "[]").trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const match = rawText.match(/\[[\s\S]*\]/);
        parsed = match ? JSON.parse(match[0]) : [];
      }

      if (!Array.isArray(parsed)) {
        res.status(502).json({ ok: false, error: "Model did not return a valid JSON array." });
        return;
      }

      const validFolderSet = new Set(sanitized.map((f) => f.folderPath));
      const results = parsed
        .map((item: any) => {
          if (!item || typeof item !== "object") return null;
          const folderPath = typeof item.folderPath === "string" ? item.folderPath.trim() : "";
          const placeName = typeof item.placeName === "string" ? item.placeName.trim().slice(0, 200) : "";
          const lat = Number(item.lat);
          const lon = Number(item.lon ?? item.lng);
          const confidence = Number(item.confidence);
          const reasoning = typeof item.reasoning === "string" ? item.reasoning.trim().slice(0, 1600) : "";
          if (!folderPath || !validFolderSet.has(folderPath)) return null;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
          if (Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001) return null;
          const clampedConf = Number.isFinite(confidence)
            ? Math.max(0, Math.min(1, Math.round(confidence * 100) / 100))
            : 0.7;
          return {
            folderPath,
            placeName: placeName || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
            lat: Math.round(lat * 1e6) / 1e6,
            lon: Math.round(lon * 1e6) / 1e6,
            confidence: clampedConf,
            reasoning: reasoning || "Inferred from folder hierarchy and itinerary context.",
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      res.json({ ok: true, model, results });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to calculate GPS with Gemini.";
      res.status(502).json({ ok: false, error: msg });
    }
  });

  app.post("/api/ai/deep-gps", async (req, res) => {
    const ai = getServerGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: "Server Gemini API key is not configured. Check Settings > Secrets or switch to LM Studio / Ollama.",
      });
      return;
    }

    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      res.status(400).json({ ok: false, error: "Request must include a non-empty items array." });
      return;
    }
    if (rawItems.length > 5000) {
      res.status(400).json({ ok: false, error: "Too many items in a single deep batch (max 5000)." });
      return;
    }

    const sanitized = rawItems
      .map((it: any) => {
        if (!it || typeof it !== "object") return null;
        const videoId = typeof it.videoId === "string" ? it.videoId.trim().slice(0, 180) : "";
        const fileName = typeof it.fileName === "string" ? it.fileName.trim().slice(0, 220) : "";
        if (!videoId || !fileName) return null;
        return {
          videoId,
          fileName,
          folderPath: typeof it.folderPath === "string" ? it.folderPath.trim().slice(0, 320) : "",
          timestamp: typeof it.timestamp === "string" ? it.timestamp.trim().slice(0, 64) : undefined,
          folderAnchor: typeof it.folderAnchor === "string" ? it.folderAnchor.trim().slice(0, 140) : undefined,
          prevNeighbor: typeof it.prevNeighbor === "string" ? it.prevNeighbor.trim().slice(0, 200) : undefined,
          nextNeighbor: typeof it.nextNeighbor === "string" ? it.nextNeighbor.trim().slice(0, 200) : undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (sanitized.length === 0) {
      res.status(400).json({ ok: false, error: "No valid media items provided." });
      return;
    }

    const model = resolveServerGeminiModel(req.body?.model);
    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: DEEP_GPS_SYSTEM_INSTRUCTION,
        input: `Refine GPS coordinates for these unlocated items as a JSON array:\n${JSON.stringify({ items: sanitized }, null, 2)}`,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: DEEP_GPS_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
        },
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const rawText = (interaction.output_text || "[]").trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const match = rawText.match(/\[[\s\S]*\]/);
        parsed = match ? JSON.parse(match[0]) : [];
      }
      if (!Array.isArray(parsed)) {
        res.status(502).json({ ok: false, error: "Model did not return a valid JSON array." });
        return;
      }

      const validIds = new Set(sanitized.map((s) => s.videoId));
      const results = parsed
        .map((item: any) => {
          if (!item || typeof item !== "object") return null;
          const videoId = typeof item.videoId === "string" ? item.videoId.trim() : "";
          const lat = Number(item.lat);
          const lon = Number(item.lon ?? item.lng);
          if (!videoId || !validIds.has(videoId)) return null;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
          if (Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001) return null;
          const conf = Number(item.confidence);
          return {
            videoId,
            placeName: (typeof item.placeName === "string" ? item.placeName.trim().slice(0, 200) : "") || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
            lat: Math.round(lat * 1e6) / 1e6,
            lon: Math.round(lon * 1e6) / 1e6,
            confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, Math.round(conf * 100) / 100)) : 0.65,
            reasoning: (typeof item.reasoning === "string" ? item.reasoning.trim().slice(0, 1600) : "") || "Inferred from folder and timeline clues.",
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      res.json({ ok: true, model, results });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to run deep GPS refinement.";
      res.status(502).json({ ok: false, error: msg });
    }
  });

  app.get("/api/system-resources", (_req, res) => {
    const cur = readCpuSample();
    const idleDelta = cur.idle - prevCpuSample.idle;
    const totalDelta = cur.total - prevCpuSample.total;
    prevCpuSample = cur;
    const cpuUsagePct =
      totalDelta > 0
        ? Math.max(0, Math.min(100, ((totalDelta - idleDelta) / totalDelta) * 100))
        : null;

    const totalMemMb = os.totalmem() / (1024 * 1024);
    const freeMemMb = os.freemem() / (1024 * 1024);
    const usedMemMb = Math.max(0, totalMemMb - freeMemMb);

    refreshNvidiaSmiIfStale();

    res.setHeader("Cache-Control", "no-store");
    res.json({
      supported: true,
      cpuUsagePct: cpuUsagePct !== null ? Math.round(cpuUsagePct * 10) / 10 : null,
      gpuUsagePct: cachedNvidia.gpuUsagePct,
      gpuMemUsedMb: cachedNvidia.gpuMemUsedMb,
      gpuMemTotalMb: cachedNvidia.gpuMemTotalMb,
      gpuName: cachedNvidia.gpuName,
      ramUsedMb: Math.round(usedMemMb),
      ramTotalMb: Math.round(totalMemMb),
      note: cachedNvidia.available
        ? "Host CPU via os.cpus() · GPU via nvidia-smi"
        : "Host CPU via os.cpus() · GPU utilization unavailable (no nvidia-smi)",
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
