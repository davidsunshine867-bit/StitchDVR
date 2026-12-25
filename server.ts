import "dotenv/config";
import express from "express";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { fileURLToPath } from "url";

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
  const portArgIndex = process.argv.indexOf("--port");
  const portFromArg =
    portArgIndex !== -1 ? Number(process.argv[portArgIndex + 1]) : NaN;
  const PORT = Number.isFinite(portFromArg)
    ? portFromArg
    : Number(process.env.PORT) || 3000;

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
