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
} from "lucide-react";
import {
  AiVisionConfig,
  AiVisionProvider,
  fetchLmStudioModels,
  fetchOllamaModels,
  fetchServerAiStatus,
  getAiProviderDisplayName,
  getAiVisionConfig,
  isLlmConnected,
  resetAiVisionConfig,
  saveAiVisionConfig,
  testGeminiConnection,
  testServerGeminiConnection,
} from "../aiVisionUtils";
import { clearAllAiCalculatedGps, getAiGpsCount } from "../aiGpsStore";
import { showAppToast } from "../toastUtils";

interface AiLlmSettingsSectionProps {
  onOpenVisualSettings?: () => void;
  onConfigUpdated?: (next: AiVisionConfig) => void;
}

export const AiLlmSettingsSection: React.FC<AiLlmSettingsSectionProps> = ({
  onOpenVisualSettings,
  onConfigUpdated,
}) => {
  const [config, setConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());
  const [serverGeminiAvailable, setServerGeminiAvailable] = useState<boolean>(false);
  const [serverModels, setServerModels] = useState<Array<{ id: string; label: string }>>([
    { id: "gemini-helium", label: "Gemini Helium (Recommended · Fast)" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (Ultra Fast)" },
  ]);
  const [lmModels, setLmModels] = useState<string[]>([]);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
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
    const onAiGps = () => setSavedAiFolderCount(getAiGpsCount());
    window.addEventListener("stitch-ai-vision-config-changed", onCfg);
    window.addEventListener("stitch-ai-gps-updated", onAiGps);
    return () => {
      window.removeEventListener("stitch-ai-vision-config-changed", onCfg);
      window.removeEventListener("stitch-ai-gps-updated", onAiGps);
    };
  }, []);

  const connected = isLlmConnected(config);

  const commit = (partial: Partial<AiVisionConfig>) => {
    const next = saveAiVisionConfig({ ...config, ...partial });
    setConfig(next);
    onConfigUpdated?.(next);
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
      ...(changingProvider ? { connectionVerified: false, enabled: false } : {}),
    });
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
        if (res.ok && res.models.length > 0) {
          const pickedModel = config.lmStudioModel || res.models[0];
          commit({
            provider: "lm_studio",
            lmStudioModel: pickedModel,
            connectionVerified: true,
            enabled: true,
            lastConnectedAt: Date.now(),
            lastVerifiedModel: pickedModel,
          });
          setStatus({
            ok: true,
            text: `Connected to LM Studio · ${res.models.length} model${res.models.length === 1 ? "" : "s"} (${pickedModel})`,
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
        if (res.ok && res.models.length > 0) {
          const pickedModel = config.ollamaModel || res.models[0];
          commit({
            provider: "ollama",
            ollamaModel: pickedModel,
            connectionVerified: true,
            enabled: true,
            lastConnectedAt: Date.now(),
            lastVerifiedModel: pickedModel,
          });
          setStatus({
            ok: true,
            text: `Connected to Ollama · ${res.models.length} model${res.models.length === 1 ? "" : "s"} (${pickedModel})`,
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
      message: "All AI action buttons and search fields are now hidden. Existing saved AI Calculated GPS pins remain visible.",
    });
  };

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
            All AI/LLM UI across StitchDVR stays completely hidden for standard users until you manually configure, test, and enable a connection here. Disabling or disconnecting immediately hides all AI action buttons again while preserving previously saved <span className="font-mono text-zinc-200">ai_calculated</span> GPS pins.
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
              desc: "Hide all AI UI across the app",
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
                Runs batch folder-tree GPS inference through the server without exposing credentials to the browser.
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  onChange={(e) => commit({ lmStudioModel: e.target.value })}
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
                  onChange={(e) => commit({ lmStudioModel: e.target.value })}
                  placeholder="Auto-detect on connect"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                />
              )}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  onChange={(e) => commit({ ollamaModel: e.target.value })}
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
                  onChange={(e) => commit({ ollamaModel: e.target.value })}
                  placeholder="Auto-detect on connect"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                />
              )}
            </div>
          </div>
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
  );
};
