import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Server,
  Cpu,
  Cloud,
  PowerOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Trash2,
  RotateCcw,
  Loader2,
  Grid,
  Zap,
} from 'lucide-react';
import {
  AiVisionConfig,
  AiVisionProvider,
  AiVideoSamplingMode,
  AiScanMode,
  ModelDiagnostics,
  AI_GRID_PRESETS,
  clampGridDimension,
  detectVisionCapability,
  formatContextSize,
  getAiVisionConfig,
  saveAiVisionConfig,
  resetAiVisionConfig,
  fetchLmStudioModels,
  fetchOllamaModelDiagnostics,
  fetchOllamaModels,
  testGeminiConnection,
  clearAiVisionCache,
  getAiResultCacheSize,
} from '../aiVisionUtils';
import { saveAiGpsConfig } from '../aiGpsConfig';

const GEMINI_PRESET_MODELS = [
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Recommended)' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Ultra Fast)' },
  { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (High Detail)' },
  { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Legacy Fast)' },
];

interface AiVisionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigUpdated?: (config: AiVisionConfig) => void;
}

export default function AiVisionSettingsModal({
  isOpen,
  onClose,
  onConfigUpdated,
}: AiVisionSettingsModalProps) {
  const [config, setConfig] = useState<AiVisionConfig>(() => getAiVisionConfig());
  const [lmModels, setLmModels] = useState<string[]>([]);
  const [lmModelsMeta, setLmModelsMeta] = useState<Record<string, ModelDiagnostics>>({});
  const [isTestingLm, setIsTestingLm] = useState(false);
  const [lmStatus, setLmStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaModelsMeta, setOllamaModelsMeta] = useState<Record<string, ModelDiagnostics>>({});
  const [isTestingOllama, setIsTestingOllama] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const [isTestingGemini, setIsTestingGemini] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCustomKey, setShowCustomKey] = useState(false);
  const [useCustomGeminiModel, setUseCustomGeminiModel] = useState(false);
  const [cacheCount, setCacheCount] = useState<number>(() => getAiResultCacheSize());

  useEffect(() => {
    if (!isOpen) return;
    const loaded = getAiVisionConfig();
    setConfig(loaded);
    setUseCustomGeminiModel(
      !GEMINI_PRESET_MODELS.some((m) => m.id === loaded.geminiModel)
    );
    setCacheCount(getAiResultCacheSize());
    setLmStatus(null);
    setOllamaStatus(null);
    setGeminiStatus(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const updateLocal = (partial: Partial<AiVisionConfig>) => {
    const next = { ...config, ...partial };
    setConfig(next);
  };

  const handleTestLmStudio = async () => {
    setIsTestingLm(true);
    setLmStatus(null);
    const res = await fetchLmStudioModels(
      config.lmStudioBaseUrl,
      config.lmStudioApiKey
    );
    setIsTestingLm(false);
    setLmModels(res.models);
    setLmModelsMeta(res.modelsMeta || {});
    if (res.ok && res.models.length > 0) {
      const picked =
        config.lmStudioModel && res.models.includes(config.lmStudioModel)
          ? config.lmStudioModel
          : res.models[0];
      const meta = res.modelsMeta?.[picked];
      const visionDetected = meta ? meta.visionCapable : detectVisionCapability(picked);
      updateLocal({
        lmStudioModel: picked,
        connectionVerified: true,
        enabled: true,
        lastVerifiedModel: picked,
        lastConnectedAt: Date.now(),
        detectedContextSize: meta?.contextSize ?? null,
        detectedMaxContextSize: meta?.maxContextSize ?? null,
        detectedVisionCapable: visionDetected,
        detectedModelInfo: meta?.summary ?? null,
      });
      const ctxPart = meta?.contextSize ? ` · Context ${formatContextSize(meta.contextSize)}` : '';
      const visPart = visionDetected ? ' · Vision detected' : ' · No vision detected';
      setLmStatus({
        ok: true,
        text: `Connected · ${res.models.length} model${res.models.length === 1 ? '' : 's'} available (${picked}${ctxPart}${visPart})`,
      });
    } else {
      updateLocal({ connectionVerified: false, enabled: false });
      setLmStatus({
        ok: false,
        text: res.error || 'Failed to connect to LM Studio.',
      });
    }
  };

  const handleTestOllama = async () => {
    setIsTestingOllama(true);
    setOllamaStatus(null);
    const res = await fetchOllamaModels(
      config.ollamaBaseUrl,
      config.ollamaApiKey
    );
    setOllamaModels(res.models);
    setOllamaModelsMeta(res.modelsMeta || {});
    if (res.ok && res.models.length > 0) {
      const preferredVision = res.models.find((m) =>
        /(vl|vision|llava|gemma3|minicpm|moondream|bakllava)/i.test(m)
      );
      const picked =
        config.ollamaModel && res.models.includes(config.ollamaModel)
          ? config.ollamaModel
          : preferredVision || res.models[0];
      const diag = await fetchOllamaModelDiagnostics(
        config.ollamaBaseUrl,
        picked,
        config.ollamaApiKey
      );
      const meta = diag || res.modelsMeta?.[picked];
      const visionDetected = meta ? meta.visionCapable : detectVisionCapability(picked);
      if (diag) {
        setOllamaModelsMeta((prev) => ({ ...prev, [picked]: diag }));
      }
      setIsTestingOllama(false);
      updateLocal({
        ollamaModel: picked,
        connectionVerified: true,
        enabled: true,
        lastVerifiedModel: picked,
        lastConnectedAt: Date.now(),
        detectedContextSize: meta?.contextSize ?? null,
        detectedMaxContextSize: meta?.maxContextSize ?? null,
        detectedVisionCapable: visionDetected,
        detectedModelInfo: meta?.summary ?? null,
      });
      const ctxPart = meta?.contextSize ? ` · Context ${formatContextSize(meta.contextSize)}` : '';
      const visPart = visionDetected ? ' · Vision detected' : ' · No vision detected';
      setOllamaStatus({
        ok: true,
        text: `Connected · ${res.models.length} model${res.models.length === 1 ? '' : 's'} installed (${picked}${ctxPart}${visPart})`,
      });
    } else {
      setIsTestingOllama(false);
      updateLocal({ connectionVerified: false, enabled: false });
      setOllamaStatus({
        ok: false,
        text: res.error || 'Failed to connect to Ollama.',
      });
    }
  };

  const handleTestGemini = async () => {
    setIsTestingGemini(true);
    setGeminiStatus(null);
    const res = await testGeminiConnection(config);
    setIsTestingGemini(false);
    if (res.ok) {
      updateLocal({
        connectionVerified: true,
        enabled: true,
        lastVerifiedModel: config.geminiModel,
        lastConnectedAt: Date.now(),
      });
    } else {
      updateLocal({ connectionVerified: false, enabled: false });
    }
    setGeminiStatus({ ok: res.ok, text: res.message });
  };

  const handleSave = () => {
    const saved = saveAiVisionConfig({
      ...config,
      enabled: config.provider === 'off' ? false : Boolean(config.enabled && config.connectionVerified),
      connectionVerified: config.provider === 'off' ? false : Boolean(config.connectionVerified),
    });
    saveAiGpsConfig({ concurrentPredictions: saved.concurrency });
    onConfigUpdated?.(saved);
    onClose();
  };

  const handleReset = () => {
    const reset = resetAiVisionConfig();
    setConfig(reset);
    setUseCustomGeminiModel(false);
    setLmStatus(null);
    setOllamaStatus(null);
    setGeminiStatus(null);
    onConfigUpdated?.(reset);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-950 border border-zinc-800 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl text-zinc-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-900/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                AI Visual Search Settings
              </h2>
              <p className="text-[11px] font-mono text-zinc-400 truncate">
                Off by default · Connect LM Studio, Ollama, or your own Gemini API key
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Provider Selector */}
          <div className="space-y-2">
            <label className="text-xs font-mono uppercase tracking-wider text-zinc-400 block">
              AI Provider Connection (No Pre-Linked Keys)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {(
                [
                  {
                    id: 'off',
                    title: 'Off (Default)',
                    desc: 'Filename & folder search only',
                    icon: PowerOff,
                  },
                  {
                    id: 'lm_studio',
                    title: 'LM Studio (Local)',
                    desc: 'Local OpenAI server on port 1234',
                    icon: Server,
                  },
                  {
                    id: 'ollama',
                    title: 'Ollama (Local)',
                    desc: 'Local Ollama server on port 11434',
                    icon: Cpu,
                  },
                  {
                    id: 'gemini',
                    title: 'Gemini (Your Key)',
                    desc: 'Enter your own personal Gemini API key',
                    icon: Cloud,
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = config.provider === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => updateLocal({ provider: item.id as AiVisionProvider })}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                      active
                        ? item.id === 'off'
                          ? 'bg-zinc-800/90 border-zinc-500 text-white shadow-sm'
                          : 'bg-blue-600/20 border-blue-500 text-white shadow-[0_0_16px_rgba(59,130,246,0.2)]'
                        : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-xs">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active && item.id !== 'off' ? 'text-blue-400' : 'text-zinc-400'
                        }`}
                      />
                      <span>{item.title}</span>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-400 leading-snug">
                      {item.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Standard LM Studio Configuration */}
          {config.provider === 'lm_studio' && (
            <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs font-bold text-white">
                    Standard LM Studio Server Settings
                  </h3>
                  <p className="text-[11px] font-mono text-zinc-400">
                    Load a vision-capable model (e.g. Qwen3-VL / Qwen4-VL) in LM Studio Developer &gt; Local Server.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestLmStudio}
                  disabled={isTestingLm}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-mono font-semibold cursor-pointer transition-colors flex items-center gap-1.5 shrink-0"
                >
                  {isTestingLm ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Connect & Detect Models</span>
                </button>
              </div>

              {lmStatus && (
                <div
                  className={`px-3 py-2 rounded-lg border text-xs font-mono flex items-start gap-2 ${
                    lmStatus.ok
                      ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300'
                      : 'bg-red-950/50 border-red-800/60 text-red-300'
                  }`}
                >
                  {lmStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{lmStatus.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Base URL (OpenAI v1)
                  </label>
                  <input
                    type="text"
                    value={config.lmStudioBaseUrl}
                    onChange={(e) => updateLocal({ lmStudioBaseUrl: e.target.value })}
                    placeholder="http://localhost:1234/v1"
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Model Identifier (Blank = Auto-detect)
                  </label>
                  {lmModels.length > 0 ? (
                    <select
                      value={config.lmStudioModel}
                      onChange={(e) => {
                        const modelId = e.target.value;
                        const meta = lmModelsMeta[modelId];
                        updateLocal({
                          lmStudioModel: modelId,
                          detectedContextSize: meta?.contextSize ?? null,
                          detectedMaxContextSize: meta?.maxContextSize ?? null,
                          detectedVisionCapable: modelId ? (meta ? meta.visionCapable : detectVisionCapability(modelId)) : null,
                          detectedModelInfo: meta?.summary ?? null,
                        });
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                    >
                      <option value="">Auto-detect loaded model</option>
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
                      onChange={(e) => updateLocal({ lmStudioModel: e.target.value })}
                      placeholder="Auto-detect or e.g. qwen/qwen3-vl-8b"
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                    />
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    API Key / Bearer Token
                  </label>
                  <input
                    type="text"
                    value={config.lmStudioApiKey}
                    onChange={(e) => updateLocal({ lmStudioApiKey: e.target.value })}
                    placeholder="lm-studio"
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">Temp</label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.lmStudioTemperature}
                      onChange={(e) =>
                        updateLocal({ lmStudioTemperature: parseFloat(e.target.value) || 0.1 })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">Max Tok</label>
                    <input
                      type="number"
                      min={128}
                      max={500000}
                      step={1024}
                      value={config.lmStudioMaxTokens}
                      onChange={(e) =>
                        updateLocal({ lmStudioMaxTokens: parseInt(e.target.value, 10) || 1200 })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">Timeout (s)</label>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      step={5}
                      value={config.lmStudioTimeoutSec}
                      onChange={(e) =>
                        updateLocal({ lmStudioTimeoutSec: parseInt(e.target.value, 10) || 60 })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-mono text-zinc-400 bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-3 py-2">
                Tip: In LM Studio, go to <span className="text-zinc-200">Developer &rarr; Server Settings</span> and turn <span className="text-zinc-200">Enable CORS</span> ON when connecting from a browser window.
              </div>

              {(config.detectedContextSize != null || config.detectedVisionCapable !== null) && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-950/90 border border-zinc-800 text-[11px] font-mono">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-zinc-400">
                      Context:{' '}
                      <strong className="text-zinc-100 tabular-nums">
                        {config.detectedContextSize != null ? formatContextSize(config.detectedContextSize) : 'Unknown'}
                      </strong>
                      {config.detectedMaxContextSize != null &&
                        config.detectedMaxContextSize !== config.detectedContextSize && (
                          <span className="text-zinc-500"> / max {formatContextSize(config.detectedMaxContextSize)}</span>
                        )}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                        config.detectedVisionCapable
                          ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                          : 'bg-amber-950/60 border-amber-700/60 text-amber-300'
                      }`}
                    >
                      {config.detectedVisionCapable ? 'Vision Detected' : 'No Vision Detected'}
                    </span>
                  </div>
                  {!config.detectedVisionCapable && (
                    <label className="flex items-center gap-1.5 text-[10.5px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.manualVisionOverride)}
                        onChange={(e) => updateLocal({ manualVisionOverride: e.target.checked })}
                        className="rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-0 cursor-pointer"
                      />
                      <span>Force Enable Visual Search</span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Local Ollama Configuration */}
          {config.provider === 'ollama' && (
            <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs font-bold text-white">
                    Local Ollama Server Settings
                  </h3>
                  <p className="text-[11px] font-mono text-zinc-400">
                    Connect to a local Ollama vision model (e.g. qwen2.5vl, llama3.2-vision, gemma3).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestOllama}
                  disabled={isTestingOllama}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-mono font-semibold cursor-pointer transition-colors flex items-center gap-1.5 shrink-0"
                >
                  {isTestingOllama ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Connect &amp; Detect Models</span>
                </button>
              </div>

              {ollamaStatus && (
                <div
                  className={`px-3 py-2 rounded-lg border text-xs font-mono flex items-start gap-2 ${
                    ollamaStatus.ok
                      ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300'
                      : 'bg-red-950/50 border-red-800/60 text-red-300'
                  }`}
                >
                  {ollamaStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{ollamaStatus.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Ollama Base URL
                  </label>
                  <input
                    type="text"
                    value={config.ollamaBaseUrl}
                    onChange={(e) => updateLocal({ ollamaBaseUrl: e.target.value })}
                    placeholder="http://localhost:11434"
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Vision Model (Blank = Auto-detect)
                  </label>
                  {ollamaModels.length > 0 ? (
                    <select
                      value={config.ollamaModel}
                      onChange={async (e) => {
                        const modelId = e.target.value;
                        const baseMeta = ollamaModelsMeta[modelId];
                        updateLocal({
                          ollamaModel: modelId,
                          detectedContextSize: baseMeta?.contextSize ?? null,
                          detectedMaxContextSize: baseMeta?.maxContextSize ?? null,
                          detectedVisionCapable: modelId ? (baseMeta ? baseMeta.visionCapable : detectVisionCapability(modelId)) : null,
                          detectedModelInfo: baseMeta?.summary ?? null,
                        });
                        if (modelId) {
                          const diag = await fetchOllamaModelDiagnostics(config.ollamaBaseUrl, modelId, config.ollamaApiKey);
                          if (diag) {
                            setOllamaModelsMeta((prev) => ({ ...prev, [modelId]: diag }));
                            setConfig((prev) => ({
                              ...prev,
                              detectedContextSize: diag.contextSize,
                              detectedMaxContextSize: diag.maxContextSize,
                              detectedVisionCapable: diag.visionCapable,
                              detectedModelInfo: diag.summary ?? null,
                            }));
                          }
                        }
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                    >
                      <option value="">Auto-detect vision model</option>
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
                      onChange={(e) => updateLocal({ ollamaModel: e.target.value })}
                      placeholder="Auto-detect or e.g. qwen2.5vl:7b"
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                    />
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Bearer Token (Optional / Reverse Proxy)
                  </label>
                  <input
                    type="text"
                    value={config.ollamaApiKey}
                    onChange={(e) => updateLocal({ ollamaApiKey: e.target.value })}
                    placeholder="Leave blank for local Ollama"
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">Temp</label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.ollamaTemperature}
                      onChange={(e) =>
                        updateLocal({ ollamaTemperature: parseFloat(e.target.value) || 0.1 })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">Max Tok</label>
                    <input
                      type="number"
                      min={128}
                      max={500000}
                      step={1024}
                      value={config.ollamaMaxTokens}
                      onChange={(e) =>
                        updateLocal({ ollamaMaxTokens: parseInt(e.target.value, 10) || 1200 })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">Timeout (s)</label>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      step={5}
                      value={config.ollamaTimeoutSec}
                      onChange={(e) =>
                        updateLocal({ ollamaTimeoutSec: parseInt(e.target.value, 10) || 90 })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-mono text-zinc-400 bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-3 py-2">
                Tip: When connecting from a browser window, start Ollama with{' '}
                <span className="text-zinc-200">OLLAMA_ORIGINS=*</span> so cross-origin requests to port 11434 are allowed.
              </div>

              {(config.detectedContextSize != null || config.detectedVisionCapable !== null) && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-950/90 border border-zinc-800 text-[11px] font-mono">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-zinc-400">
                      Context:{' '}
                      <strong className="text-zinc-100 tabular-nums">
                        {config.detectedContextSize != null ? formatContextSize(config.detectedContextSize) : 'Unknown'}
                      </strong>
                      {config.detectedMaxContextSize != null &&
                        config.detectedMaxContextSize !== config.detectedContextSize && (
                          <span className="text-zinc-500"> / max {formatContextSize(config.detectedMaxContextSize)}</span>
                        )}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                        config.detectedVisionCapable
                          ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                          : 'bg-amber-950/60 border-amber-700/60 text-amber-300'
                      }`}
                    >
                      {config.detectedVisionCapable ? 'Vision Detected' : 'No Vision Detected'}
                    </span>
                  </div>
                  {!config.detectedVisionCapable && (
                    <label className="flex items-center gap-1.5 text-[10.5px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.manualVisionOverride)}
                        onChange={(e) => updateLocal({ manualVisionOverride: e.target.checked })}
                        className="rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-0 cursor-pointer"
                      />
                      <span>Force Enable Visual Search</span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Cloud Gemini Configuration (Bring Your Own Key Only) */}
          {config.provider === 'gemini' && (
            <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs font-bold text-white">
                    Gemini Vision Settings (Bring Your Own API Key)
                  </h3>
                  <p className="text-[11px] font-mono text-zinc-400">
                    No API key is built in or linked. Enter your personal Gemini API key below. It stays in your browser&apos;s local storage.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestGemini}
                  disabled={isTestingGemini}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-mono font-semibold cursor-pointer transition-colors flex items-center gap-1.5 shrink-0"
                >
                  {isTestingGemini ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Test Key</span>
                </button>
              </div>

              {geminiStatus && (
                <div
                  className={`px-3 py-2 rounded-lg border text-xs font-mono flex items-start gap-2 ${
                    geminiStatus.ok
                      ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300'
                      : 'bg-red-950/50 border-red-800/60 text-red-300'
                  }`}
                >
                  {geminiStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{geminiStatus.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Gemini Model
                  </label>
                  <select
                    value={useCustomGeminiModel ? '__custom__' : config.geminiModel}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setUseCustomGeminiModel(true);
                      } else {
                        setUseCustomGeminiModel(false);
                        updateLocal({ geminiModel: val });
                      }
                    }}
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                  >
                    {GEMINI_PRESET_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    <option value="__custom__">Custom model ID...</option>
                  </select>
                  {useCustomGeminiModel && (
                    <input
                      type="text"
                      value={config.geminiModel}
                      onChange={(e) => updateLocal({ geminiModel: e.target.value })}
                      placeholder="e.g. gemini-2.5-flash"
                      className="mt-1.5 w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                    />
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-zinc-400 block">
                    Your Gemini API Key (Required)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showCustomKey ? 'text' : 'password'}
                      value={config.geminiCustomApiKey}
                      onChange={(e) => updateLocal({ geminiCustomApiKey: e.target.value })}
                      placeholder="Paste your AIza... key (saved locally)"
                      autoComplete="off"
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500 rounded-lg pl-3 pr-9 py-1.5 text-xs font-mono text-zinc-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCustomKey((s) => !s)}
                      className="absolute right-2.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      title={showCustomKey ? 'Hide key' : 'Show key'}
                    >
                      {showCustomKey ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-mono text-zinc-400 bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-3 py-2">
                Your API key is sent directly from your browser to Google&apos;s Gemini API (<span className="text-zinc-200">generativelanguage.googleapis.com</span>) and is never stored on any server.
              </div>
            </div>
          )}

          {/* Grid Batching & Visual Scan Tuning */}
          <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Grid className="w-4 h-4 text-sky-400 shrink-0" />
                <h3 className="text-xs font-bold text-white">
                  Scan Speed &amp; Contact-Sheet Grid Batching
                </h3>
              </div>
              <div className="flex items-center rounded-lg bg-zinc-950 border border-zinc-800 p-0.5 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => updateLocal({ scanMode: 'grid' as AiScanMode })}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors flex items-center gap-1 ${
                    config.scanMode === 'grid'
                      ? 'bg-sky-600/30 text-sky-200 font-semibold border border-sky-500/50'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Zap className="w-3 h-3" />
                  <span>Grid Sheet (Fast)</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateLocal({ scanMode: 'single' as AiScanMode })}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    config.scanMode === 'single'
                      ? 'bg-zinc-800 text-white font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Single Item (Max Detail)
                </button>
              </div>
            </div>

            {config.scanMode === 'grid' ? (
              <div className="space-y-3">
                <p className="text-[11px] font-mono text-zinc-400 leading-relaxed">
                  Packs thumbnails into one labeled contact-sheet JPEG per prompt and asks the AI for matching <span className="text-sky-300">(X, Y)</span> coordinates. Smaller grids (<span className="text-zinc-200">10×10</span>) give sharper tiles; huge grids (<span className="text-zinc-200">32×32</span> / <span className="text-zinc-200">100×100</span>) act as ultra-fast bulk finders.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {AI_GRID_PRESETS.map((preset) => {
                    const isSelected =
                      config.gridCols === preset.cols && config.gridRows === preset.rows;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateLocal({
                            scanMode: 'grid',
                            gridCols: preset.cols,
                            gridRows: preset.rows,
                            gridSheetMaxDim: preset.recommendedSheetDim,
                          })
                        }
                        className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-sky-500/20 border-sky-400 text-white'
                            : 'bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                        title={preset.desc}
                      >
                        <div className="text-xs font-bold font-mono">{preset.label}</div>
                        <div className="text-[10px] font-mono text-sky-300">{preset.tag}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">
                      Custom Columns (X: 1 to 100)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={config.gridCols}
                      onChange={(e) =>
                        updateLocal({ gridCols: clampGridDimension(Number(e.target.value), 10) })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">
                      Custom Rows (Y: 1 to 100)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={config.gridRows}
                      onChange={(e) =>
                        updateLocal({ gridRows: clampGridDimension(Number(e.target.value), 10) })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-100 tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">
                      Contact Sheet Resolution
                    </label>
                    <select
                      value={config.gridSheetMaxDim}
                      onChange={(e) =>
                        updateLocal({
                          gridSheetMaxDim: parseInt(e.target.value, 10) as AiVisionConfig['gridSheetMaxDim'],
                        })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-100"
                    >
                      <option value={1024}>1024px (Fastest / Low VRAM)</option>
                      <option value={1536}>1536px (Compact)</option>
                      <option value={2048}>2048px (Recommended 10×10)</option>
                      <option value={3072}>3072px (High Detail 20×20)</option>
                      <option value={4096}>4096px (Dense 32×32 ~1K)</option>
                      <option value={6144}>6144px (Max Bulk 100×100)</option>
                    </select>
                  </div>
                </div>

                {(() => {
                  const perPrompt = Math.max(1, config.gridCols * config.gridRows);
                  const promptsFor10k = Math.ceil(10000 / perPrompt);
                  const approxTilePx = Math.max(
                    14,
                    Math.floor((config.gridSheetMaxDim - 38) / Math.max(config.gridCols, config.gridRows))
                  );
                  return (
                    <div className="px-3 py-2 rounded-lg bg-zinc-950/90 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-300">
                      <span>
                        Batch size: <strong className="text-sky-300 tabular-nums">{perPrompt.toLocaleString()}</strong> items/prompt ·{' '}
                        10,000 items ≈ <strong className="text-emerald-300 tabular-nums">{promptsFor10k}</strong> prompt{promptsFor10k === 1 ? '' : 's'}
                      </span>
                      <span className="text-zinc-400 tabular-nums">
                        Tile detail: ~{approxTilePx}×{approxTilePx}px
                      </span>
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="flex items-center gap-2 text-[11px] font-mono text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.gridShowCoords}
                      onChange={(e) => updateLocal({ gridShowCoords: e.target.checked })}
                      className="rounded border-zinc-700 bg-zinc-950 text-sky-500 focus:ring-0 cursor-pointer"
                    />
                    <span>Draw X/Y grid borders &amp; coordinate axis rulers</span>
                  </label>

                  <label
                    className="flex items-center gap-2 text-[11px] font-mono text-zinc-300 cursor-pointer"
                    title="After a fast grid scan spots candidate (X, Y) matches, re-check only those matches at full resolution"
                  >
                    <input
                      type="checkbox"
                      checked={config.gridTwoPassVerify}
                      onChange={(e) => updateLocal({ gridTwoPassVerify: e.target.checked })}
                      className="rounded border-zinc-700 bg-zinc-950 text-emerald-500 focus:ring-0 cursor-pointer"
                    />
                    <span>2-Pass Auto-Verify (re-check grid hits at high detail)</span>
                  </label>
                </div>
              </div>
            ) : (
              <div className="text-[11px] font-mono text-zinc-400 bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-3 py-2">
                Single-Item mode inspects 1 item per prompt (LM Studio / Ollama) or 6 per batch (Gemini) at full resolution, best for small sets when maximum accuracy is needed.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800/80">
              {(config.scanMode === 'single' || config.gridTwoPassVerify) && (
                <>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">
                      Video Sampling Mode
                    </label>
                    <select
                      value={config.videoSamplingMode}
                      onChange={(e) =>
                        updateLocal({
                          videoSamplingMode: e.target.value as AiVideoSamplingMode,
                        })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                    >
                      <option value="thumbnail">Thumbnail Frame Only (Fastest)</option>
                      <option value="multi_frame">3 Keyframes per Video (15%, 50%, 85%)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-zinc-400 block">
                      Single-Item / Pass-2 Resolution
                    </label>
                    <select
                      value={config.imageMaxDimension}
                      onChange={(e) =>
                        updateLocal({
                          imageMaxDimension: parseInt(e.target.value, 10) as AiVisionConfig['imageMaxDimension'],
                        })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100"
                    >
                      <option value={384}>384px (Fastest / Low VRAM)</option>
                      <option value={512}>512px (Standard Balanced)</option>
                      <option value={768}>768px (High Detail, Small Objects)</option>
                      <option value={1024}>1024px (Maximum Detail)</option>
                    </select>
                  </div>
                </>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                  <span>Minimum Match Confidence</span>
                  <span className="text-zinc-200 font-semibold tabular-nums">
                    {config.confidenceThreshold}%
                  </span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={95}
                  step={5}
                  value={config.confidenceThreshold}
                  onChange={(e) =>
                    updateLocal({ confidenceThreshold: parseInt(e.target.value, 10) })
                  }
                  className="w-full accent-blue-500 cursor-pointer"
                />
              </div>

              {(config.provider === 'lm_studio' || config.provider === 'ollama') && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                    <span>Concurrent Predictions (Default: 1)</span>
                    <span className="text-zinc-200 font-semibold tabular-nums">
                      {config.concurrency}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={1}
                    value={config.concurrency}
                    onChange={(e) =>
                      updateLocal({ concurrency: parseInt(e.target.value, 10) })
                    }
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/70 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                clearAiVisionCache();
                setCacheCount(0);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-mono cursor-pointer flex items-center gap-1.5"
              title="Clear cached AI visual scan scores"
            >
              <Trash2 className="w-3.5 h-3.5 text-zinc-400" />
              <span>Clear Cache ({cacheCount})</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-mono cursor-pointer flex items-center gap-1.5"
              title="Reset AI settings and turn off"
            >
              <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
              <span>Reset &amp; Turn Off</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-mono cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shadow-sm"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
