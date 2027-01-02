import React, { useEffect, useState } from "react";
import {
  Sparkles,
  Server,
  Cpu,
  Cloud,
  PowerOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sliders,
  Unplug,
  Trash2,
  Eye,
  EyeOff,
  Activity,
  RotateCcw,
} from "lucide-react";
import {
  AiVisionConfig,
  AiVisionProvider,
  ModelDiagnostics,
  detectVisionCapability,
  fetchLmStudioModels,
  fetchOllamaModelDiagnostics,
  fetchOllamaModels,
  fetchServerAiStatus,
  formatContextSize,
  getAiProviderDisplayName,
  getAiVisionConfig,
  isLlmConnected,
  isVisualSearchEnabled,
  resetAiVisionConfig,
  saveAiVisionConfig,
  testGeminiConnection,
  testServerGeminiConnection,
} from "../aiVisionUtils";
import {
  AI_GPS_CONFIG_UPDATED_EVENT,
  AiGpsAutoMode,
  AiGpsConfig,
  getAiGpsConfig,
  resetAiGpsConfig,
  saveAiGpsConfig,
} from "../aiGpsConfig";
import { clearAllAiCalculatedGps, getAiGpsCount } from "../aiGpsStore";
import { showAppToast } from "../toastUtils";

interface AiLlmSettingsSectionProps {
  onOpenVisualSettings?: () => void;
  onOpenDashboard?: (tab?: "dashboard" | "pins" | "historian") => void;
  onConfigUpdated?: (next: AiVisionConfig) => void;
}

export const AiLlmSettingsSection: React.FC<AiLlmSettingsSectionProps> = ({
  onOpenVisualSettings,
  onOpenDashboard,
  onConfigUpdated,
}) => {
  const [config, setConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());
  const [gpsCfg, setGpsCfg] = useState<AiGpsConfig>(() => getAiGpsConfig());
  const [serverGeminiAvailable, setServerGeminiAvailable] = useState<boolean>(false);
  const [serverModels, setServerModels] = useState<Array<{ id: string; label: string }>>([
    { id: "gemini-helium", label: "Gemini Helium (Recommended · Fast)" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (Ultra Fast)" },
  ]);
  const [lmModels, setLmModels] = useState<string[]>([]);
  const [lmModelsMeta, setLmModelsMeta] = useState<Record<string, ModelDiagnostics>>({});
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaModelsMeta, setOllamaModelsMeta] = useState<Record<string, ModelDiagnostics>>({});
  const [isTesting, setIsTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedAiFolderCount, setSavedAiFolderCount] = useState<number>(() => getAiGpsCount());

  useEffect(() => {
    void fetchServerAiStatus().then((st) => {
      setServerGeminiAvailable(st.serverGeminiAvailable);
      if (st.availableModels.length > 0) {
        setServerModels(st.availableModels);
      }
    });
  }, []);

  useEffect(() => {
    const onCfg = (e: Event) => {
      const detail = (e as CustomEvent<AiVisionConfig> | undefined)?.detail;
      setConfig(detail || getAiVisionConfig());
    };
    const onGpsCfg = (e: Event) => {
      const detail = (e as CustomEvent<AiGpsConfig> | undefined)?.detail;
      setGpsCfg(detail || getAiGpsConfig());
    };
    const onAiGps = () => setSavedAiFolderCount(getAiGpsCount());
    window.addEventListener("stitch-ai-vision-config-changed", onCfg);
    window.addEventListener(AI_GPS_CONFIG_UPDATED_EVENT, onGpsCfg);
    window.addEventListener("stitch-ai-gps-updated", onAiGps);
    return () => {
      window.removeEventListener("stitch-ai-vision-config-changed", onCfg);
      window.removeEventListener(AI_GPS_CONFIG_UPDATED_EVENT, onGpsCfg);
      window.removeEventListener("stitch-ai-gps-updated", onAiGps);
    };
  }, []);

  const connected = isLlmConnected(config);
  const visualActive = isVisualSearchEnabled(config);

  const commit = (partial: Partial<AiVisionConfig>) => {
    const next = saveAiVisionConfig({ ...config, ...partial });
    setConfig(next);
    onConfigUpdated?.(next);
    return next;
  };

  const commitGps = (partial: Partial<AiGpsConfig>) => {
    const next = saveAiGpsConfig(partial);
    setGpsCfg(next);
    if (partial.concurrentPredictions != null && partial.concurrentPredictions !== config.concurrency) {
      commit({ concurrency: partial.concurrentPredictions });
    }
    return next;
  };

  const handleSelectProvider = (provider: AiVisionProvider) => {
    setStatus(null);
    if (provider === "off") {
      commit({ provider: "off", enabled: false, connectionVerified: false });
      return;
    }
    const changingProvider = provider !== config.provider;
    commit({
      provider,
      ...(changingProvider
        ? {
            connectionVerified: false,
            enabled: false,
            detectedContextSize: null,
            detectedMaxContextSize: null,
            detectedVisionCapable: null,
            detectedModelInfo: null,
          }
        : {}),
    });
  };

  const handleSelectLmModel = (modelId: string) => {
    const meta = lmModelsMeta[modelId];
    commit({
      lmStudioModel: modelId,
      detectedContextSize: meta?.contextSize ?? null,
      detectedMaxContextSize: meta?.maxContextSize ?? null,
      detectedVisionCapable: meta ? meta.visionCapable : detectVisionCapability(modelId),
      detectedModelInfo: meta?.summary ?? null,
    });
  };

  const handleSelectOllamaModel = async (modelId: string) => {
    const baseMeta = ollamaModelsMeta[modelId];
    commit({
      ollamaModel: modelId,
      detectedContextSize: baseMeta?.contextSize ?? null,
      detectedMaxContextSize: baseMeta?.maxContextSize ?? null,
      detectedVisionCapable: baseMeta ? baseMeta.visionCapable : detectVisionCapability(modelId),
      detectedModelInfo: baseMeta?.summary ?? null,
    });
    const diag = await fetchOllamaModelDiagnostics(config.ollamaBaseUrl, modelId, config.ollamaApiKey);
    if (diag) {
      setOllamaModelsMeta((prev) => ({ ...prev, [modelId]: diag }));
      commit({
        detectedContextSize: diag.contextSize,
        detectedMaxContextSize: diag.maxContextSize,
        detectedVisionCapable: diag.visionCapable,
        detectedModelInfo: diag.summary ?? null,
      });
    }
  };

  const handleTestAndConnect = async () => {
    setIsTesting(true);
    setStatus(null);
    try {
      if (config.provider === "gemini_server") {
        const res = await testServerGeminiConnection(config.geminiServerModel || "gemini-helium");
        if (res.ok) {
          commit({
            provider: "gemini_server",
            connectionVerified: true,
            enabled: true,
            lastConnectedAt: Date.now(),
            lastVerifiedModel: res.model || config.geminiServerModel,
            detectedContextSize: 1048576,
            detectedMaxContextSize: 1048576,
            detectedVisionCapable: false,
            detectedModelInfo: "Server text-only folder/item GPS endpoint",
          });
          setStatus({ ok: true, text: res.message });
        } else {
          commit({ connectionVerified: false, enabled: false });
          setStatus({ ok: false, text: res.message });
        }
        return;
      }

      if (config.provider === "lm_studio") {
        const res = await fetchLmStudioModels(config.lmStudioBaseUrl, config.lmStudioApiKey);
        setLmModels(res.models);
        setLmModelsMeta(res.modelsMeta || {});
        if (res.ok && res.models.length > 0) {
          const pickedModel =
            config.lmStudioModel && res.models.includes(config.lmStudioModel)
              ? config.lmStudioModel
              : res.models[0];
          const meta = res.modelsMeta?.[pickedModel];
          const visionDetected = meta ? meta.visionCapable : detectVisionCapability(pickedModel);
          commit({
            provider: "lm_studio",
            lmStudioModel: pickedModel,
            connectionVerified: true,
            enabled: true,
            lastConnectedAt: Date.now(),
            lastVerifiedModel: pickedModel,
            detectedContextSize: meta?.contextSize ?? null,
            detectedMaxContextSize: meta?.maxContextSize ?? null,
            detectedVisionCapable: visionDetected,
            detectedModelInfo: meta?.summary ?? null,
          });
          const ctxMsg = meta?.contextSize ? ` · Context ${formatContextSize(meta.contextSize)}` : "";
          const visMsg = visionDetected ? " · Vision detected" : " · Text-only (Visual Search off unless overridden)";
          setStatus({
            ok: true,
            text: `Connected to LM Studio · ${pickedModel}${ctxMsg}${visMsg}`,
          });
        } else {
          commit({ connectionVerified: false, enabled: false });
          setStatus({ ok: false, text: res.error || "Could not connect to LM Studio." });
        }
        return;
      }

      if (config.provider === "ollama") {
        const res = await fetchOllamaModels(config.ollamaBaseUrl, config.ollamaApiKey);
        setOllamaModels(res.models);
        setOllamaModelsMeta(res.modelsMeta || {});
        if (res.ok && res.models.length > 0) {
          const pickedModel =
            config.ollamaModel && res.models.includes(config.ollamaModel)
              ? config.ollamaModel
              : res.models[0];
          const diag = await fetchOllamaModelDiagnostics(config.ollamaBaseUrl, pickedModel, config.ollamaApiKey);
          const meta = diag || res.modelsMeta?.[pickedModel];
          const visionDetected = meta ? meta.visionCapable : detectVisionCapability(pickedModel);
          commit({
            provider: "ollama",
            ollamaModel: pickedModel,
            connectionVerified: true,
            enabled: true,
            lastConnectedAt: Date.now(),
            lastVerifiedModel: pickedModel,
            detectedContextSize: meta?.contextSize ?? null,
            detectedMaxContextSize: meta?.maxContextSize ?? null,
            detectedVisionCapable: visionDetected,
            detectedModelInfo: meta?.summary ?? null,
          });
          const ctxMsg = meta?.contextSize ? ` · Context ${formatContextSize(meta.contextSize)}` : "";
          setStatus({
            ok: true,
            text: `Connected to Ollama · ${pickedModel}${ctxMsg}${visionDetected ? " · Vision detected" : " · Text-only"}`,
          });
        } else {
          commit({ connectionVerified: false, enabled: false });
          setStatus({ ok: false, text: res.error || "Could not connect to Ollama." });
        }
        return;
      }

      if (config.provider === "gemini") {
        const res = await testGeminiConnection(config);
        if (res.ok) {
          commit({
            provider: "gemini",
            connectionVerified: true,
            enabled: true,
            lastConnectedAt: Date.now(),
            lastVerifiedModel: config.geminiModel,
            detectedVisionCapable: true,
            detectedModelInfo: "Cloud multimodal Gemini",
          });
          setStatus({ ok: true, text: res.message });
        } else {
          commit({ connectionVerified: false, enabled: false });
          setStatus({ ok: false, text: res.message });
        }
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleDisconnect = () => {
    const reset = resetAiVisionConfig();
    setConfig(reset);
    setStatus(null);
    onConfigUpdated?.(reset);
    showAppToast({
      variant: "info",
      title: "AI & LLM Disconnected",
      message: "All AI action buttons and search fields are now disabled. Saved AI Calculated GPS pins remain visible.",
    });
  };

  const showDiagnosticsBar =
    config.provider !== "off" &&
    (config.detectedContextSize != null ||
      config.detectedVisionCapable != null ||
      Boolean(config.detectedModelInfo));

  return (
    <div className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2 flex-wrap">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>AI &amp; LLM Connection (Strictly Opt-In)</span>
            <span
              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                connected
                  ? "bg-emerald-950/60 border-emerald-600/60 text-emerald-300"
                  : "bg-zinc-900 border-zinc-700 text-zinc-400"
              }`}
            >
              {connected
                ? `Connected · ${getAiProviderDisplayName(config.provider)}`
                : "Disconnected"}
            </span>
          </h3>
          <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
            All AI/LLM UI across StitchDVR stays completely disabled unless manually enabled by connecting and testing an LLM. Disabling or disconnecting immediately disables all AI action buttons and functionality again while preserving saved AI generated data, e.g.: <span className="font-mono text-zinc-200">ai_calculated</span> GPS pins.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {connected && (
            <button
              type="button"
              onClick={handleDisconnect}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-700 hover:border-red-700/60 text-zinc-200 hover:text-red-200 text-xs font-mono flex items-center gap-1.5 cursor-pointer"
            >
              <Unplug className="w-3.5 h-3.5" />
              <span>Disconnect</span>
            </button>
          )}
          <label className="flex items-center gap-2 text-xs font-mono text-zinc-300 cursor-pointer">
            <span>Enable AI UI</span>
            <input
              type="checkbox"
              checked={Boolean(config.enabled && config.provider !== "off" && config.connectionVerified)}
              disabled={config.provider === "off" || !config.connectionVerified}
              onChange={(e) => commit({ enabled: e.target.checked })}
              className="accent-cyan-500 cursor-pointer disabled:opacity-40"
            />
          </label>
        </div>
      </div>

      {/* Provider Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {(
          [
            {
              id: "off" as const,
              title: "Off (Default)",
              desc: "All AI UI disabled.",
              icon: PowerOff,
            },
            {
              id: "gemini_server" as const,
              title: "Gemini (Server)",
              desc: serverGeminiAvailable
                ? "Fast folder-tree GPS via server"
                : "Server key not configured",
              icon: Cloud,
            },
            {
              id: "lm_studio" as const,
              title: "LM Studio (Local)",
              desc: "OpenAI-compatible port 1234",
              icon: Server,
            },
            {
              id: "ollama" as const,
              title: "Ollama (Local)",
              desc: "Local server on port 11434",
              icon: Cpu,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = config.provider === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectProvider(item.id)}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                active
                  ? item.id === "off"
                    ? "bg-zinc-800 border-zinc-500 text-white"
                    : "bg-cyan-600/15 border-cyan-500 text-white"
                  : "bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Icon className={`w-4 h-4 shrink-0 ${active && item.id !== "off" ? "text-cyan-400" : "text-zinc-400"}`} />
                <span>{item.title}</span>
              </div>
              <span className="text-[11px] font-mono text-zinc-400">{item.desc}</span>
            </button>
          );
        })}
      </div>

      {/* Selected Provider Controls */}
      {config.provider === "gemini_server" && (
        <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-white">Gemini (Server Endpoint)</div>
              <div className="text-[11px] font-mono text-zinc-400">
                Runs batch folder-tree &amp; detective GPS inference through the server without exposing credentials to the browser.
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTestAndConnect()}
              disabled={isTesting}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Test &amp; Connect</span>
            </button>
          </div>
          <div className="max-w-sm space-y-1">
            <label className="text-[11px] font-mono text-zinc-400 block">Model</label>
            <select
              value={config.geminiServerModel || "gemini-helium"}
              onChange={(e) => commit({ geminiServerModel: e.target.value, connectionVerified: false, enabled: false })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
            >
              {serverModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {config.provider === "lm_studio" && (
        <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-white">LM Studio Local Endpoint</div>
              <div className="text-[11px] font-mono text-zinc-400">
                OpenAI-compatible server. Enable CORS in LM Studio Developer settings for browser access.
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTestAndConnect()}
              disabled={isTesting}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Test &amp; Connect</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-400 block">Endpoint Base URL</label>
              <input
                type="text"
                value={config.lmStudioBaseUrl}
                onChange={(e) => commit({ lmStudioBaseUrl: e.target.value })}
                placeholder="http://localhost:1234/v1"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-400 block">Model</label>
              {lmModels.length > 0 ? (
                <select
                  value={config.lmStudioModel}
                  onChange={(e) => handleSelectLmModel(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                >
                  {lmModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={config.lmStudioModel}
                  onChange={(e) => handleSelectLmModel(e.target.value)}
                  placeholder="Auto-detect on connect"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                />
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-400 block">Concurrent Predictions</label>
              <input
                type="number"
                min={1}
                max={8}
                value={gpsCfg.concurrentPredictions}
                onChange={(e) =>
                  commitGps({
                    concurrentPredictions: Math.max(1, Math.min(8, Math.round(Number(e.target.value) || 1))),
                  })
                }
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
              />
              <span className="text-[10px] font-mono text-zinc-500">Default: 1 (recommended for local GPUs)</span>
            </div>
          </div>
        </div>
      )}

      {config.provider === "ollama" && (
        <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-white">Ollama Local Endpoint</div>
              <div className="text-[11px] font-mono text-zinc-400">
                Set <code className="text-zinc-200">OLLAMA_ORIGINS=*</code> when connecting from a browser window.
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTestAndConnect()}
              disabled={isTesting}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Test &amp; Connect</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-400 block">Ollama Base URL</label>
              <input
                type="text"
                value={config.ollamaBaseUrl}
                onChange={(e) => commit({ ollamaBaseUrl: e.target.value })}
                placeholder="http://localhost:11434"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-400 block">Model</label>
              {ollamaModels.length > 0 ? (
                <select
                  value={config.ollamaModel}
                  onChange={(e) => void handleSelectOllamaModel(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                >
                  {ollamaModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={config.ollamaModel}
                  onChange={(e) => void handleSelectOllamaModel(e.target.value)}
                  placeholder="Auto-detect on connect"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                />
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-400 block">Concurrent Predictions</label>
              <input
                type="number"
                min={1}
                max={8}
                value={gpsCfg.concurrentPredictions}
                onChange={(e) =>
                  commitGps({
                    concurrentPredictions: Math.max(1, Math.min(8, Math.round(Number(e.target.value) || 1))),
                  })
                }
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
              />
              <span className="text-[10px] font-mono text-zinc-500">Default: 1</span>
            </div>
          </div>
        </div>
      )}

      {/* Detected Model Diagnostics (Context Size + Vision Detection + Manual Override) */}
      {showDiagnosticsBar && (
        <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <div>
              <span className="text-zinc-500">Context Size: </span>
              <span className="text-zinc-100 font-semibold tabular-nums">
                {formatContextSize(config.detectedContextSize)}
              </span>
              {config.detectedMaxContextSize &&
                config.detectedContextSize &&
                config.detectedMaxContextSize > config.detectedContextSize && (
                  <span className="text-zinc-500 text-[10.5px]">
                    {" "}
                    (max {formatContextSize(config.detectedMaxContextSize)})
                  </span>
                )}
            </div>

            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] ${
                config.detectedVisionCapable === true
                  ? "bg-emerald-950/60 border-emerald-700/60 text-emerald-300"
                  : config.detectedVisionCapable === false
                    ? "bg-amber-950/60 border-amber-700/60 text-amber-300"
                    : "bg-zinc-900 border-zinc-700 text-zinc-400"
              }`}
            >
              {config.detectedVisionCapable ? (
                <Eye className="w-3 h-3" />
              ) : (
                <EyeOff className="w-3 h-3" />
              )}
              <span>
                {config.detectedVisionCapable === true
                  ? "Vision Detected"
                  : config.detectedVisionCapable === false
                    ? "No Vision Detected"
                    : "Vision Unknown"}
              </span>
            </span>

            {config.detectedModelInfo && (
              <span className="text-zinc-500 text-[10.5px]">{config.detectedModelInfo}</span>
            )}
          </div>

          {config.provider !== "gemini_server" && (
            <label
              className="flex items-center gap-2 text-[11px] font-mono text-zinc-300 cursor-pointer"
              title="Enable Visual Search even if auto-detection incorrectly flagged this model as non-vision."
            >
              <input
                type="checkbox"
                checked={Boolean(config.manualVisionOverride)}
                onChange={(e) => commit({ manualVisionOverride: e.target.checked })}
                className="accent-cyan-500 cursor-pointer"
              />
              <span>
                Force Enable Visual Search
                <span className="text-zinc-500"> ({visualActive ? "ON" : "OFF"})</span>
              </span>
            </label>
          )}
        </div>
      )}

      {status && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-mono flex items-start gap-2 ${
            status.ok
              ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-300"
              : "bg-red-950/50 border-red-800/60 text-red-300"
          }`}
        >
          {status.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{status.text}</span>
        </div>
      )}

      {/* Two-Pass AI GPS Strategy & Performance Settings */}
      <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
              AI GPS Strategy &amp; Performance Settings
            </h4>
            <p className="text-[11px] text-zinc-400 mt-1 max-w-2xl leading-relaxed">
              <strong className="text-cyan-300">Fastest Accurate Method:</strong> Pass 1 sends folder hierarchy (with neighboring folders, filenames &amp; nearby anchors) for quick folder anchors, then Pass 2 refines every unlocated photo/video. Set batch sizes to <span className="font-mono text-zinc-200">0</span> to send everything in <span className="font-mono text-zinc-200">1 shot</span> for high-context models (up to 480K+ tokens).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const targetTok =
                  config.detectedContextSize && config.detectedContextSize >= 65536
                    ? Math.min(480000, config.detectedContextSize)
                    : 256000;
                commitGps({
                  maxFoldersPerBatch: 0,
                  maxItemsPerDeepBatch: 0,
                  neighborFoldersWindow: 12,
                  sampleFilesPerFolder: 2000,
                  maxResponseTokens: targetTok,
                  detailedResponses: true,
                  includeFilenamesInPass1: true,
                  includeAnchorContext: true,
                });
                showAppToast({
                  variant: "success",
                  title: "1-Shot High Context Applied",
                  message: `All folders & items in 1 shot · ${targetTok.toLocaleString()} max tokens · ±12 neighbors · up to 2,000 filenames/folder.`,
                });
              }}
              className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-[11px] font-mono text-cyan-200 cursor-pointer"
              title="Send all folders/items in 1 shot with rich filename & neighbor context for 256K–480K+ context models"
            >
              1-Shot High Context (256K+)
            </button>
            <button
              type="button"
              onClick={() => {
                const def = resetAiGpsConfig();
                setGpsCfg(def);
                commit({ concurrency: def.concurrentPredictions });
                showAppToast({ variant: "info", title: "AI GPS Defaults Restored", message: "Performance settings reset to recommended defaults." });
              }}
              className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-300 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Defaults</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
          <div className="space-y-1">
            <label className="text-[10.5px] text-zinc-400 block">Auto Calculation Mode</label>
            <select
              value={gpsCfg.autoMode}
              onChange={(e) => commitGps({ autoMode: e.target.value as AiGpsAutoMode })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100"
            >
              <option value="idle_global">Idle Background (Default)</option>
              <option value="idle_map">Idle in Map View Only</option>
              <option value="continuous">Always On (Continuous)</option>
              <option value="paused">Paused (Manual Only)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] text-zinc-400 block">Concurrent Predictions</label>
            <input
              type="number"
              min={1}
              max={16}
              value={gpsCfg.concurrentPredictions}
              onChange={(e) =>
                commitGps({ concurrentPredictions: Math.max(1, Math.min(16, Math.round(Number(e.target.value) || 1))) })
              }
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100 tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label className="text-[10.5px] text-zinc-400 block">Pass 1 Folders / Batch (0 = All)</label>
              <button
                type="button"
                onClick={() => commitGps({ maxFoldersPerBatch: gpsCfg.maxFoldersPerBatch === 0 ? 30 : 0 })}
                className="text-[9.5px] text-cyan-300 hover:underline cursor-pointer"
              >
                {gpsCfg.maxFoldersPerBatch === 0 ? "All (1 Shot)" : "Set 1-Shot"}
              </button>
            </div>
            <input
              type="number"
              min={0}
              max={10000}
              value={gpsCfg.maxFoldersPerBatch}
              onChange={(e) => commitGps({ maxFoldersPerBatch: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100 tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label className="text-[10.5px] text-zinc-400 block">Pass 2 Items / Batch (0 = All)</label>
              <button
                type="button"
                onClick={() => commitGps({ maxItemsPerDeepBatch: gpsCfg.maxItemsPerDeepBatch === 0 ? 25 : 0 })}
                className="text-[9.5px] text-cyan-300 hover:underline cursor-pointer"
              >
                {gpsCfg.maxItemsPerDeepBatch === 0 ? "All (1 Shot)" : "Set 1-Shot"}
              </button>
            </div>
            <input
              type="number"
              min={0}
              max={50000}
              value={gpsCfg.maxItemsPerDeepBatch}
              onChange={(e) => commitGps({ maxItemsPerDeepBatch: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100 tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label
              className="text-[10.5px] text-zinc-400 block"
              title="Number of sibling folders included before AND after each folder for route context (e.g. 2 = 2 before + 2 after)"
            >
              Neighbor Folders (± Before/After)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={gpsCfg.neighborFoldersWindow}
              onChange={(e) => commitGps({ neighborFoldersWindow: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100 tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label
              className="text-[10.5px] text-zinc-400 block"
              title="Maximum sample filenames sent per folder in Pass 1 (set 2000–10000 to send entire folders)"
            >
              Sample Filenames / Folder
            </label>
            <input
              type="number"
              min={0}
              max={10000}
              step={5}
              value={gpsCfg.sampleFilesPerFolder}
              onChange={(e) => commitGps({ sampleFilesPerFolder: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100 tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] text-zinc-400 block">Min Confidence ({Math.round(gpsCfg.minConfidenceToApply * 100)}%)</label>
            <input
              type="range"
              min={0.1}
              max={0.95}
              step={0.05}
              value={gpsCfg.minConfidenceToApply}
              onChange={(e) => commitGps({ minConfidenceToApply: Number(e.target.value) })}
              className="w-full accent-cyan-500 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] text-zinc-400 block">Idle Delay (sec) &amp; Temp</label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                min={1}
                max={30}
                title="Idle Delay (seconds)"
                value={Math.round(gpsCfg.idleDelayMs / 1000)}
                onChange={(e) => commitGps({ idleDelayMs: Math.max(1, Math.min(30, Number(e.target.value) || 3)) * 1000 })}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-100 tabular-nums"
              />
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                title="LLM Temperature"
                value={gpsCfg.promptTemperature}
                onChange={(e) => commitGps({ promptTemperature: Number(e.target.value) })}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-100 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1 sm:col-span-2 lg:col-span-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[10.5px] text-zinc-400">
                Max Response Tokens (up to 500,000 · <span className="text-zinc-300">0 = Model / Server Max</span>)
              </label>
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                {[
                  { label: "16K", val: 16384 },
                  { label: "64K", val: 65536 },
                  { label: "256K", val: 262144 },
                  { label: "480K", val: 480000 },
                  { label: "Auto (0)", val: 0 },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => commitGps({ maxResponseTokens: p.val })}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      gpsCfg.maxResponseTokens === p.val
                        ? "bg-cyan-600/25 border-cyan-500/60 text-cyan-200"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              min={0}
              max={500000}
              step={4096}
              value={gpsCfg.maxResponseTokens}
              onChange={(e) => commitGps({ maxResponseTokens: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100 tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] font-mono text-zinc-300 pt-1">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.pass1Enabled} onChange={(e) => commitGps({ pass1Enabled: e.target.checked })} className="accent-cyan-500" />
            <span>Enable Pass 1 (Folder Anchors)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.pass2Enabled} onChange={(e) => commitGps({ pass2Enabled: e.target.checked })} className="accent-cyan-500" />
            <span>Enable Pass 2 (Deep Detective)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.autoRunPass2AfterPass1} onChange={(e) => commitGps({ autoRunPass2AfterPass1: e.target.checked })} className="accent-cyan-500" />
            <span>Auto-chain Pass 2 after Pass 1</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.detailedResponses} onChange={(e) => commitGps({ detailedResponses: e.target.checked })} className="accent-cyan-500" />
            <span>Detailed detective reasoning</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.includeFilenamesInPass1} onChange={(e) => commitGps({ includeFilenamesInPass1: e.target.checked })} className="accent-cyan-500" />
            <span>Include sample filenames in Pass 1</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.includeAnchorContext} onChange={(e) => commitGps({ includeAnchorContext: e.target.checked })} className="accent-cyan-500" />
            <span>Include nearby EXIF/manual anchors</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={gpsCfg.respectExistingRealGps} onChange={(e) => commitGps({ respectExistingRealGps: e.target.checked })} className="accent-cyan-500" />
            <span>Lock Manual &amp; EXIF pins</span>
          </label>
        </div>
      </div>

      {/* Utility Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80 text-xs font-mono">
        <div className="flex items-center gap-3 text-zinc-400">
          <span>Saved AI GPS folders: <strong className="text-zinc-200 tabular-nums">{savedAiFolderCount}</strong></span>
          {savedAiFolderCount > 0 && (
            <button
              type="button"
              onClick={() => {
                const removed = clearAllAiCalculatedGps();
                setSavedAiFolderCount(0);
                showAppToast({
                  variant: "info",
                  title: "Cleared AI Calculated GPS",
                  message: `Removed ${removed} saved folder record${removed === 1 ? "" : "s"}. Manual and EXIF tags were preserved.`,
                });
              }}
              className="inline-flex items-center gap-1 text-red-300 hover:text-red-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Saved</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenDashboard && (
            <button
              type="button"
              onClick={() => onOpenDashboard(connected ? "dashboard" : "pins")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{connected ? "Dashboard, Pins & Historian" : "Pin Manager & Historian"}</span>
            </button>
          )}
          {onOpenVisualSettings && (
            <button
              type="button"
              onClick={onOpenVisualSettings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              <span>Advanced Visual Search Options</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
