import { VideoFile } from './types';
import {
  safeLocalStorage,
  thumbnailCache,
  generateThumb,
  isPhoto,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  applyMediaCorsForUrl,
} from './utils';
import { getCleanFolderPath } from './searchUtils';

export type AiVisionProvider = 'off' | 'lm_studio' | 'ollama' | 'gemini_server' | 'gemini';
export type AiVideoSamplingMode = 'thumbnail' | 'multi_frame';
export type AiScanMode = 'grid' | 'single';

export function getAiProviderDisplayName(provider: AiVisionProvider): string {
  switch (provider) {
    case 'lm_studio':
      return 'LM Studio';
    case 'ollama':
      return 'Ollama';
    case 'gemini_server':
      return 'Gemini';
    case 'gemini':
      return 'Gemini (BYOK)';
    default:
      return 'Off';
  }
}

export interface AiGridPreset {
  id: string;
  label: string;
  cols: number;
  rows: number;
  tag: string;
  desc: string;
  recommendedSheetDim: 1024 | 1536 | 2048 | 3072 | 4096 | 6144;
}

export const AI_GRID_PRESETS: AiGridPreset[] = [
  {
    id: '5x5',
    label: '5 × 5',
    cols: 5,
    rows: 5,
    tag: '25 / prompt',
    desc: 'High detail per tile · Small objects',
    recommendedSheetDim: 2048,
  },
  {
    id: '10x10',
    label: '10 × 10',
    cols: 10,
    rows: 10,
    tag: '100 / prompt',
    desc: 'Balanced accuracy & 100x faster',
    recommendedSheetDim: 2048,
  },
  {
    id: '20x20',
    label: '20 × 20',
    cols: 20,
    rows: 20,
    tag: '400 / prompt',
    desc: 'Fast bulk object/scene scan',
    recommendedSheetDim: 3072,
  },
  {
    id: '32x32',
    label: '32 × 32',
    cols: 32,
    rows: 32,
    tag: '1,024 / prompt',
    desc: '10,000 items in ~10 prompts',
    recommendedSheetDim: 4096,
  },
  {
    id: '100x100',
    label: '100 × 100',
    cols: 100,
    rows: 100,
    tag: '10,000 / prompt',
    desc: 'Ultra bulk finder (lowest detail per cell)',
    recommendedSheetDim: 6144,
  },
];

export interface AiVisionConfig {
  provider: AiVisionProvider;
  /** Strict opt-in flag: must be explicitly true AND connectionVerified to show AI UI anywhere outside Settings. */
  enabled: boolean;
  /** True only after a successful manual connection test in Settings -> AI & LLM. */
  connectionVerified: boolean;
  lastConnectedAt?: number;
  lastVerifiedModel?: string;
  // Standard LM Studio settings (OpenAI-compatible)
  lmStudioBaseUrl: string;
  lmStudioApiKey: string;
  lmStudioModel: string;
  lmStudioTemperature: number;
  lmStudioMaxTokens: number;
  lmStudioTimeoutSec: number;
  // Local Ollama settings
  ollamaBaseUrl: string;
  ollamaApiKey: string;
  ollamaModel: string;
  ollamaTemperature: number;
  ollamaMaxTokens: number;
  ollamaTimeoutSec: number;
  // Server-backed Gemini settings (uses server process.env.GEMINI_API_KEY)
  geminiServerModel: string;
  // Cloud Gemini settings (Bring Your Own Key only)
  geminiModel: string;
  geminiCustomApiKey: string;
  // Visual scanning behavior
  scanMode: AiScanMode;
  gridCols: number;
  gridRows: number;
  gridSheetMaxDim: 1024 | 1536 | 2048 | 3072 | 4096 | 6144;
  gridShowCoords: boolean;
  gridTwoPassVerify: boolean;
  imageMaxDimension: 384 | 512 | 768 | 1024;
  videoSamplingMode: AiVideoSamplingMode;
  confidenceThreshold: number;
  concurrency: number;
  // Auto-detected model diagnostics (populated during Test & Connect)
  detectedContextSize?: number | null;
  detectedMaxContextSize?: number | null;
  detectedVisionCapable?: boolean | null;
  detectedModelInfo?: string | null;
  /** Manual override to enable Visual Search even when auto-detection reports non-vision. */
  manualVisionOverride: boolean;
}

export interface ModelDiagnostics {
  id: string;
  contextSize: number | null;
  maxContextSize: number | null;
  visionCapable: boolean | null;
  type?: string;
  quantization?: string;
  architecture?: string;
  state?: string;
  summary?: string;
}

export interface AiVisionMatchResult {
  videoId: string;
  match: boolean;
  confidence: number;
  reason: string;
  checkedAt: number;
}

export interface AiVisionProgress {
  scanned: number;
  total: number;
  matchesFound: number;
  currentItemName: string;
  statusText: string;
  sheetSummary?: string;
}

const AI_VISION_CONFIG_KEY = 'stitch_dvr_ai_vision_config';

export const DEFAULT_AI_VISION_CONFIG: AiVisionConfig = {
  provider: 'off', // Strictly OFF by default until user configures and connects in Settings -> AI & LLM
  enabled: false,
  connectionVerified: false,
  lmStudioBaseUrl: 'http://localhost:1234/v1',
  lmStudioApiKey: 'lm-studio',
  lmStudioModel: '',
  lmStudioTemperature: 0.1,
  lmStudioMaxTokens: 1200,
  lmStudioTimeoutSec: 60,
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaApiKey: '',
  ollamaModel: '',
  ollamaTemperature: 0.1,
  ollamaMaxTokens: 1200,
  ollamaTimeoutSec: 90,
  geminiServerModel: 'gemini-helium',
  geminiModel: 'gemini-2.5-flash',
  geminiCustomApiKey: '',
  scanMode: 'grid',
  gridCols: 10,
  gridRows: 10,
  gridSheetMaxDim: 2048,
  gridShowCoords: true,
  gridTwoPassVerify: false,
  imageMaxDimension: 512,
  videoSamplingMode: 'thumbnail',
  confidenceThreshold: 60,
  concurrency: 1,
  detectedContextSize: null,
  detectedMaxContextSize: null,
  detectedVisionCapable: null,
  detectedModelInfo: null,
  manualVisionOverride: false,
};

export function isLlmConnected(config?: AiVisionConfig | null): boolean {
  const cfg = config ?? getAiVisionConfig();
  if (!cfg || !cfg.enabled || !cfg.connectionVerified || cfg.provider === 'off') {
    return false;
  }
  if (cfg.provider === 'gemini') {
    return Boolean((cfg.geminiCustomApiKey || '').trim());
  }
  if (cfg.provider === 'lm_studio') {
    return Boolean((cfg.lmStudioBaseUrl || '').trim());
  }
  if (cfg.provider === 'ollama') {
    return Boolean((cfg.ollamaBaseUrl || '').trim());
  }
  if (cfg.provider === 'gemini_server') {
    return true;
  }
  return false;
}

const VISION_NAME_REGEX =
  /(?:^|[-_/.:\s])(vl|vlm|vision|llava|pixtral|gemma[-_]?3|gemma[-_]?4|minicpm[-_]?v|internvl|moondream|bakllava|cogvlm|idefics|qwen[\d.]*[-_]?vl|phi[-_\d.]*vision|llama[-_]?3\.2[-_]?[\d]*b?[-_]?vision|mistral[-_]?small[-_]?3\.1|omni|paligemma|molmo|smolvlm)(?:$|[-_/.:\s])/i;

export function detectVisionCapability(
  modelId: string,
  meta?: {
    type?: unknown;
    capabilities?: unknown;
    modalities?: unknown;
    architecture?: unknown;
    projector_info?: unknown;
  },
): boolean {
  if (meta) {
    const t = String(meta.type || '').toLowerCase();
    if (t === 'vlm' || t.includes('vision') || t.includes('multimodal')) return true;
    const caps = Array.isArray(meta.capabilities)
      ? meta.capabilities.map((c) => String(c).toLowerCase())
      : [];
    if (caps.some((c) => c.includes('vision') || c.includes('image') || c === 'vlm')) {
      return true;
    }
    if (meta.projector_info && typeof meta.projector_info === 'object' && Object.keys(meta.projector_info as object).length > 0) {
      return true;
    }
    const arch = String(meta.architecture || '').toLowerCase();
    if (arch.includes('vl') || arch.includes('vision') || arch.includes('llava')) {
      return true;
    }
    const mods = Array.isArray(meta.modalities)
      ? meta.modalities.map((m) => String(m).toLowerCase())
      : [];
    if (mods.includes('image') || mods.includes('vision')) return true;
    // Explicitly declared text-only LLM in LM Studio /api/v0/models
    if (t === 'llm' && caps.length > 0 && !caps.some((c) => c.includes('vision') || c.includes('image'))) {
      return false;
    }
  }
  return VISION_NAME_REGEX.test(modelId || '');
}

/**
 * Returns true if Visual Search UI & execution should be enabled.
 * Strictly requires an active LLM connection AND either a vision-capable model
 * (auto-detected) or the user's explicit manualVisionOverride toggle.
 */
export function isVisualSearchEnabled(config?: AiVisionConfig | null): boolean {
  const cfg = config ?? getAiVisionConfig();
  if (!isLlmConnected(cfg)) return false;
  if (cfg.provider === 'gemini_server') return false;
  if (cfg.manualVisionOverride) return true;
  if (cfg.detectedVisionCapable === false) return false;
  return true;
}

export function formatContextSize(tokens?: number | null): string {
  if (!tokens || !Number.isFinite(tokens) || tokens <= 0) return 'Unknown';
  if (tokens >= 1024) {
    const k = tokens / 1024;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K (${tokens.toLocaleString()})`;
  }
  return tokens.toLocaleString();
}

export function clampGridDimension(val: number, fallback: number = 10): number {
  const n = Math.round(Number(val));
  if (!isFinite(n) || n < 1) return fallback;
  return Math.min(100, n);
}

function normalizeGeminiModelId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return s || 'gemini-2.5-flash';
}

export function getAiVisionConfig(): AiVisionConfig {
  try {
    const raw = safeLocalStorage.getItem(AI_VISION_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_VISION_CONFIG };
    const parsed = JSON.parse(raw);
    const provider: AiVisionProvider =
      parsed?.provider === 'lm_studio' ||
      parsed?.provider === 'ollama' ||
      parsed?.provider === 'gemini_server' ||
      parsed?.provider === 'gemini'
        ? parsed.provider
        : 'off';
    return {
      ...DEFAULT_AI_VISION_CONFIG,
      ...(parsed || {}),
      provider,
      enabled: parsed?.enabled === true && provider !== 'off',
      connectionVerified: parsed?.connectionVerified === true && provider !== 'off',
      geminiServerModel:
        typeof parsed?.geminiServerModel === 'string' && parsed.geminiServerModel.trim()
          ? parsed.geminiServerModel.trim()
          : 'gemini-helium',
      geminiModel: normalizeGeminiModelId(parsed?.geminiModel),
      scanMode: parsed?.scanMode === 'single' ? 'single' : 'grid',
      gridCols: clampGridDimension(parsed?.gridCols, 10),
      gridRows: clampGridDimension(parsed?.gridRows, 10),
      gridShowCoords: parsed?.gridShowCoords !== false,
      gridTwoPassVerify: Boolean(parsed?.gridTwoPassVerify),
      concurrency: Math.max(1, Math.min(16, Math.round(Number(parsed?.concurrency) || 1))),
      detectedContextSize:
        Number.isFinite(Number(parsed?.detectedContextSize)) && Number(parsed?.detectedContextSize) > 0
          ? Math.round(Number(parsed.detectedContextSize))
          : null,
      detectedMaxContextSize:
        Number.isFinite(Number(parsed?.detectedMaxContextSize)) && Number(parsed?.detectedMaxContextSize) > 0
          ? Math.round(Number(parsed.detectedMaxContextSize))
          : null,
      detectedVisionCapable:
        typeof parsed?.detectedVisionCapable === 'boolean' ? parsed.detectedVisionCapable : null,
      detectedModelInfo:
        typeof parsed?.detectedModelInfo === 'string' && parsed.detectedModelInfo.trim()
          ? parsed.detectedModelInfo.trim()
          : null,
      manualVisionOverride: Boolean(parsed?.manualVisionOverride),
    };
  } catch {
    return { ...DEFAULT_AI_VISION_CONFIG };
  }
}

export function saveAiVisionConfig(
  partial: Partial<AiVisionConfig>
): AiVisionConfig {
  const current = getAiVisionConfig();
  const nextProvider = partial.provider ?? current.provider;
  const next: AiVisionConfig = {
    ...current,
    ...partial,
    provider: nextProvider,
    enabled: nextProvider === 'off' ? false : Boolean(partial.enabled ?? current.enabled),
    connectionVerified:
      nextProvider === 'off'
        ? false
        : Boolean(partial.connectionVerified ?? current.connectionVerified),
    gridCols: clampGridDimension(partial.gridCols ?? current.gridCols, 10),
    gridRows: clampGridDimension(partial.gridRows ?? current.gridRows, 10),
  };
  safeLocalStorage.setItem(AI_VISION_CONFIG_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('stitch-ai-vision-config-changed', { detail: next })
    );
  }
  return next;
}

export function resetAiVisionConfig(): AiVisionConfig {
  const next = { ...DEFAULT_AI_VISION_CONFIG };
  safeLocalStorage.setItem(AI_VISION_CONFIG_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('stitch-ai-vision-config-changed', { detail: next })
    );
  }
  return next;
}

export async function fetchServerAiStatus(): Promise<{
  serverGeminiAvailable: boolean;
  defaultModel: string;
  availableModels: Array<{ id: string; label: string }>;
}> {
  try {
    const res = await fetch('/api/ai/status', { cache: 'no-store' });
    if (!res.ok) {
      return { serverGeminiAvailable: false, defaultModel: 'gemini-helium', availableModels: [] };
    }
    const data = await res.json();
    return {
      serverGeminiAvailable: Boolean(data?.serverGeminiAvailable),
      defaultModel: typeof data?.defaultModel === 'string' ? data.defaultModel : 'gemini-helium',
      availableModels: Array.isArray(data?.availableModels) ? data.availableModels : [],
    };
  } catch {
    return { serverGeminiAvailable: false, defaultModel: 'gemini-helium', availableModels: [] };
  }
}

export async function testServerGeminiConnection(
  model: string = 'gemini-helium'
): Promise<{ ok: boolean; message: string; model?: string }> {
  try {
    const res = await fetch('/api/ai/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        message: data?.message || data?.error || `Server returned HTTP ${res.status}.`,
      };
    }
    return {
      ok: true,
      model: data.model || model,
      message: data.message || `Connected to ${model}.`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Could not reach server Gemini endpoint.',
    };
  }
}

// In-memory cache of AI scan results keyed by query + provider + model + mode + videoId
const aiResultCache = new Map<string, AiVisionMatchResult>();

export function clearAiVisionCache(): void {
  aiResultCache.clear();
}

export function getAiResultCacheSize(): number {
  return aiResultCache.size;
}

function buildCacheKey(
  videoId: string,
  query: string,
  config: AiVisionConfig
): string {
  const modelKey =
    config.provider === 'lm_studio'
      ? config.lmStudioModel || 'auto'
      : config.provider === 'ollama'
      ? config.ollamaModel || 'auto'
      : config.geminiModel;
  const modeKey =
    config.scanMode === 'grid'
      ? `grid:${config.gridCols}x${config.gridRows}@${config.gridSheetMaxDim}:${config.gridTwoPassVerify ? '2p' : '1p'}`
      : `single:${config.videoSamplingMode}:${config.imageMaxDimension}`;
  return `${config.provider}::${modelKey}::${modeKey}::${query
    .trim()
    .toLowerCase()}::${videoId}`;
}

export function normalizeLmStudioBaseUrl(rawUrl: string): string {
  let clean = (rawUrl || 'http://localhost:1234/v1').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  if (!clean.endsWith('/v1')) {
    clean = `${clean}/v1`;
  }
  return clean;
}

function parsePositiveInt(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function buildDiagnosticsSummary(diag: ModelDiagnostics): string {
  const parts: string[] = [];
  if (diag.type) parts.push(diag.type.toUpperCase());
  if (diag.architecture) parts.push(diag.architecture);
  if (diag.quantization) parts.push(diag.quantization);
  if (diag.state) parts.push(diag.state);
  return parts.join(' · ');
}

export async function fetchLmStudioModels(
  baseUrl: string,
  apiKey: string = 'lm-studio',
  timeoutMs: number = 8000
): Promise<{
  ok: boolean;
  models: string[];
  modelsMeta?: Record<string, ModelDiagnostics>;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const normalizedV1 = normalizeLmStudioBaseUrl(baseUrl);
  const rootBase = normalizedV1.replace(/\/v1$/i, '');
  try {
    const headers: Record<string, string> = {};
    if (apiKey && apiKey.trim()) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }

    const modelsMeta: Record<string, ModelDiagnostics> = {};
    const list: string[] = [];
    const seen = new Set<string>();

    // Prefer LM Studio native /api/v0/models for context length + vision capability + quantization
    try {
      const v0Res = await fetch(`${rootBase}/api/v0/models`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      if (v0Res.ok) {
        const v0Data = await v0Res.json();
        const items = Array.isArray(v0Data?.data) ? v0Data.data : [];
        for (const m of items) {
          const id = String(m?.id || '').trim();
          if (!id) continue;
          const loadedCtx = parsePositiveInt(m?.loaded_context_length ?? m?.context_length);
          const maxCtx = parsePositiveInt(m?.max_context_length ?? m?.context_length);
          const typeStr = typeof m?.type === 'string' ? m.type : undefined;
          const vision =
            typeStr?.toLowerCase() === 'vlm'
              ? true
              : detectVisionCapability(id, {
                  type: m?.type,
                  capabilities: m?.capabilities,
                  architecture: m?.arch ?? m?.architecture,
                });
          const diag: ModelDiagnostics = {
            id,
            contextSize: loadedCtx ?? maxCtx,
            maxContextSize: maxCtx,
            visionCapable: vision,
            type: typeStr,
            quantization: typeof m?.quantization === 'string' ? m.quantization : undefined,
            architecture: typeof (m?.arch ?? m?.architecture) === 'string' ? (m.arch ?? m.architecture) : undefined,
            state: typeof m?.state === 'string' ? m.state : undefined,
          };
          diag.summary = buildDiagnosticsSummary(diag);
          modelsMeta[id] = diag;
          if (!seen.has(id)) {
            seen.add(id);
            // Put currently loaded models first
            if (diag.state === 'loaded') list.unshift(id);
            else list.push(id);
          }
        }
      }
    } catch {
      // Fall back silently to standard OpenAI-compatible /v1/models below
    }

    // Standard OpenAI-compatible /v1/models (also merges any missing models)
    const res = await fetch(`${normalizedV1}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!res.ok && list.length === 0) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        models: [],
        error: `LM Studio responded with HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`,
      };
    }
    if (res.ok) {
      const data = await res.json();
      const items = Array.isArray(data?.data) ? data.data : [];
      for (const m of items) {
        const id = String(m?.id || '').trim();
        if (!id) continue;
        if (!seen.has(id)) {
          seen.add(id);
          list.push(id);
        }
        if (!modelsMeta[id]) {
          const ctx = parsePositiveInt(
            m?.loaded_context_length ??
              m?.context_length ??
              m?.max_model_len ??
              m?.max_context_length ??
              m?.meta?.n_ctx_train ??
              m?.meta?.context_length,
          );
          const diag: ModelDiagnostics = {
            id,
            contextSize: ctx,
            maxContextSize: parsePositiveInt(m?.max_context_length ?? m?.meta?.n_ctx_train) ?? ctx,
            visionCapable: detectVisionCapability(id, {
              type: m?.type,
              capabilities: m?.capabilities,
              architecture: m?.architecture ?? m?.arch,
            }),
          };
          diag.summary = buildDiagnosticsSummary(diag);
          modelsMeta[id] = diag;
        }
      }
    }

    return {
      ok: true,
      models: list,
      modelsMeta,
      error:
        list.length === 0
          ? 'Connected to LM Studio, but no model is currently loaded.'
          : undefined,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const isNetwork =
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('AbortError') ||
      msg.includes('abort');
    return {
      ok: false,
      models: [],
      error: isNetwork
        ? 'Could not reach LM Studio. Ensure Local Server is running on port 1234 with Enable CORS turned ON.'
        : msg,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function normalizeOllamaBaseUrl(rawUrl: string): string {
  let clean = (rawUrl || 'http://localhost:11434').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  clean = clean.replace(/\/(v1|api)$/i, '');
  return clean;
}

export async function fetchOllamaModelDiagnostics(
  baseUrl: string,
  model: string,
  apiKey: string = '',
  timeoutMs: number = 6000,
): Promise<ModelDiagnostics | null> {
  if (!model) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const cleanBase = normalizeOllamaBaseUrl(baseUrl);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey && apiKey.trim()) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }
    const res = await fetch(`${cleanBase}/api/show`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: model }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const info = data?.model_info && typeof data.model_info === 'object' ? data.model_info : {};
    let ctx: number | null = null;
    for (const [k, v] of Object.entries(info)) {
      if (/context_length$/i.test(k)) {
        const parsed = parsePositiveInt(v);
        if (parsed && (!ctx || parsed > ctx)) ctx = parsed;
      }
    }
    const params = String(data?.parameters || '');
    const numCtxMatch = params.match(/num_ctx\s+(\d+)/i);
    const loadedCtx = numCtxMatch ? parsePositiveInt(numCtxMatch[1]) : null;
    const vision = detectVisionCapability(model, {
      capabilities: data?.capabilities,
      projector_info: data?.projector_info,
      architecture: data?.details?.family,
    });
    const diag: ModelDiagnostics = {
      id: model,
      contextSize: loadedCtx ?? ctx,
      maxContextSize: ctx,
      visionCapable: vision,
      quantization: typeof data?.details?.quantization_level === 'string' ? data.details.quantization_level : undefined,
      architecture: typeof data?.details?.family === 'string' ? data.details.family : undefined,
    };
    diag.summary = buildDiagnosticsSummary(diag);
    return diag;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchOllamaModels(
  baseUrl: string,
  apiKey: string = '',
  timeoutMs: number = 8000
): Promise<{
  ok: boolean;
  models: string[];
  modelsMeta?: Record<string, ModelDiagnostics>;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const cleanBase = normalizeOllamaBaseUrl(baseUrl);
  try {
    const headers: Record<string, string> = {};
    if (apiKey && apiKey.trim()) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }

    const res = await fetch(`${cleanBase}/api/tags`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (res.status === 404) {
      // Fallback for OpenAI-compatible proxy pointing to Ollama /v1
      const v1Res = await fetch(`${cleanBase}/v1/models`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      if (!v1Res.ok) {
        return {
          ok: false,
          models: [],
          error: `Ollama responded with HTTP ${v1Res.status}`,
        };
      }
      const v1Data = await v1Res.json();
      const v1List: string[] = Array.isArray(v1Data?.data)
        ? v1Data.data.map((m: any) => String(m.id || '')).filter(Boolean)
        : [];
      const modelsMeta: Record<string, ModelDiagnostics> = {};
      for (const id of v1List) {
        modelsMeta[id] = {
          id,
          contextSize: null,
          maxContextSize: null,
          visionCapable: detectVisionCapability(id),
        };
      }
      return {
        ok: true,
        models: v1List,
        modelsMeta,
        error:
          v1List.length === 0
            ? 'Connected to Ollama, but no models are installed yet (run e.g. ollama pull qwen2.5vl).'
            : undefined,
      };
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        models: [],
        error: `Ollama responded with HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`,
      };
    }

    const data = await res.json();
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const list: string[] = rawModels
      .map((m: any) => String(m.name || m.model || ''))
      .filter(Boolean);
    const modelsMeta: Record<string, ModelDiagnostics> = {};
    for (const m of rawModels) {
      const id = String(m.name || m.model || '').trim();
      if (!id) continue;
      modelsMeta[id] = {
        id,
        contextSize: null,
        maxContextSize: null,
        visionCapable: detectVisionCapability(id, { architecture: m?.details?.family }),
        quantization: m?.details?.quantization_level,
        architecture: m?.details?.family,
      };
    }
    return {
      ok: true,
      models: list,
      modelsMeta,
      error:
        list.length === 0
          ? 'Connected to Ollama, but no models are installed yet (run e.g. ollama pull qwen2.5vl).'
          : undefined,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const isNetwork =
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('AbortError') ||
      msg.includes('abort');
    return {
      ok: false,
      models: [],
      error: isNetwork
        ? `Could not reach Ollama at ${cleanBase}. Ensure Ollama is running and OLLAMA_ORIGINS=* is set for browser access.`
        : msg,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function testGeminiConnection(
  config: AiVisionConfig
): Promise<{ ok: boolean; message: string }> {
  const key = (config.geminiCustomApiKey || '').trim();
  if (!key) {
    return {
      ok: false,
      message: 'Enter your personal Gemini API key above to connect.',
    };
  }

  const model = normalizeGeminiModelId(config.geminiModel);

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Reply with the single word: READY' }] }],
      }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return {
        ok: false,
        message: errData?.error?.message || `Gemini API returned HTTP ${res.status}.`,
      };
    }
    const data = await res.json().catch(() => ({}));
    const reply = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || 'READY').trim();
    return {
      ok: true,
      message: `Connected to ${model} with your personal API key (${reply || 'READY'}).`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Failed to connect to Gemini API.',
    };
  }
}

function resizeDataUrlToJpegBase64(
  sourceDataUrl: string,
  maxDim: number,
  quality: number = 0.85
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    applyMediaCorsForUrl(img, sourceDataUrl);
    img.onload = () => {
      const w = img.naturalWidth || img.width || 640;
      const h = img.naturalHeight || img.height || 360;
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const targetW = Math.max(32, Math.round(w * scale));
      const targetH = Math.max(32, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(sourceDataUrl);
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);
      try {
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

async function captureVideoFramesForAi(
  video: VideoFile,
  maxDim: number,
  samplingMode: AiVideoSamplingMode
): Promise<string[]> {
  const file = video.file;
  if (!file) return [];

  const isPic = isPhoto(file as any);
  if (isPic || samplingMode === 'thumbnail') {
    let rawUrl = thumbnailCache.get(video.id);
    if (!rawUrl || rawUrl === 'error') {
      try {
        rawUrl = await generateThumb(file, 1);
        if (rawUrl) {
          thumbnailCache.set(video.id, rawUrl);
          window.dispatchEvent(new CustomEvent('thumbnail_count_change'));
        }
      } catch {
        rawUrl = '';
      }
    }
    if (!rawUrl || rawUrl === 'error') return [];
    const resized = await resizeDataUrlToJpegBase64(rawUrl, maxDim, 0.86);
    return [resized];
  }

  // Multi-frame sampling (15%, 50%, 85%) for thorough video scanning
  const objUrl = createPlayableMediaUrl(file) || '';
  if (!objUrl) return [];
  try {
    const frames = await new Promise<string[]>((resolve) => {
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      applyMediaCorsForUrl(vid, objUrl);
      vid.src = objUrl;

      let settled = false;
      const finish = (out: string[]) => {
        if (settled) return;
        settled = true;
        clearTimeout(overallTimer);
        vid.onloadedmetadata = null;
        vid.onseeked = null;
        vid.onerror = null;
        vid.removeAttribute('src');
        vid.load();
        resolve(out);
      };

      const overallTimer = window.setTimeout(() => finish([]), 12000);
      vid.onerror = () => finish([]);

      vid.onloadedmetadata = async () => {
        const dur =
          isFinite(vid.duration) && vid.duration > 0
            ? vid.duration
            : video.duration || 0;
        const ratios = dur > 3 ? [0.15, 0.5, 0.85] : [0.2];
        const captured: string[] = [];

        for (const r of ratios) {
          const targetTime = Math.max(0.1, Math.min(dur > 0.3 ? dur - 0.15 : 0.1, dur * r));
          await new Promise<void>((seekDone) => {
            const t = window.setTimeout(() => seekDone(), 3500);
            vid.onseeked = () => {
              window.clearTimeout(t);
              seekDone();
            };
            try {
              vid.currentTime = targetTime;
            } catch {
              window.clearTimeout(t);
              seekDone();
            }
          });

          const vw = vid.videoWidth || 640;
          const vh = vid.videoHeight || 360;
          if (vw > 0 && vh > 0) {
            const scale = Math.min(1, maxDim / Math.max(vw, vh));
            const cw = Math.max(32, Math.round(vw * scale));
            const ch = Math.max(32, Math.round(vh * scale));
            const canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              try {
                ctx.drawImage(vid, 0, 0, cw, ch);
                captured.push(canvas.toDataURL('image/jpeg', 0.84));
              } catch {
                // Ignore transient drawImage/toDataURL decode errors on broken frames
              }
            }
          }
        }
        finish(captured);
      };
    });

    if (frames.length > 0) return frames;
  } finally {
    revokePlayableMediaUrl(objUrl);
  }

  // Fallback to thumbnail if multi-frame seek failed
  const cached = thumbnailCache.get(video.id);
  if (cached && cached !== 'error') {
    return [await resizeDataUrlToJpegBase64(cached, maxDim, 0.85)];
  }
  return [];
}

function parseVlmJsonResponse(rawText: string): {
  match: boolean;
  confidence: number;
  reason: string;
} {
  // Strip <think>...</think> blocks emitted by reasoning models
  let cleaned = (rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  cleaned = cleaned.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();

  const tryExtract = (str: string) => {
    try {
      const obj = JSON.parse(str);
      const match = Boolean(obj.match ?? obj.is_match ?? obj.found);
      let confidence = Number(obj.confidence ?? obj.score ?? (match ? 85 : 10));
      if (isNaN(confidence)) confidence = match ? 80 : 10;
      if (confidence > 0 && confidence <= 1) confidence = Math.round(confidence * 100);
      confidence = Math.max(0, Math.min(100, Math.round(confidence)));
      const reason = String(obj.reason || obj.description || obj.explanation || '').trim();
      return { match, confidence, reason: reason || (match ? 'Matched query' : 'Did not match') };
    } catch {
      return null;
    }
  };

  const direct = tryExtract(cleaned);
  if (direct) return direct;

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    const extracted = tryExtract(jsonMatch[0]);
    if (extracted) return extracted;
  }

  // Fallback heuristic if VLM returned plain text instead of strict JSON
  const lower = cleaned.toLowerCase();
  const affirmative =
    /\b(yes|true|match(?:es|ed)?|found|contains|shows)\b/.test(lower) &&
    !/\b(no match|does not|doesn't|not found|false|not visible|no\b)/.test(lower);
  return {
    match: affirmative,
    confidence: affirmative ? 75 : 15,
    reason: cleaned.slice(0, 120) || 'Evaluated by model',
  };
}

async function queryLmStudioSingleItem(
  query: string,
  video: VideoFile,
  imagesBase64: string[],
  config: AiVisionConfig,
  resolvedModel: string,
  signal?: AbortSignal
): Promise<AiVisionMatchResult> {
  const baseUrl = normalizeLmStudioBaseUrl(config.lmStudioBaseUrl);
  const endpoint = `${baseUrl}/chat/completions`;
  const isPic = isPhoto(video.file as any);
  const folder = getCleanFolderPath(video) || 'Root';

  const contentParts: Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
  > = [
    {
      type: 'text',
      text: [
        `You are a strict visual media search assistant.`,
        `User Query: "${query}"`,
        `Media metadata -> type: ${isPic ? 'picture/photo' : 'video'}, filename: "${video.name}", folder: "${folder}".`,
        `Look carefully at the attached ${imagesBase64.length > 1 ? `${imagesBase64.length} frames from this video` : 'image'}.`,
        `If the query specifies "picture", "photo", or "video", respect the media type.`,
        `Reply ONLY with valid JSON in this exact format:`,
        `{"match": true or false, "confidence": 0-100 integer, "reason": "short 4-12 word description of what is visible"}`,
      ].join('\n'),
    },
  ];

  for (const dataUrl of imagesBase64) {
    contentParts.push({
      type: 'image_url',
      image_url: { url: dataUrl },
    });
  }

  const timeoutController = new AbortController();
  const timeoutMs = Math.max(5000, (config.lmStudioTimeoutSec || 45) * 1000);
  const timeoutId = window.setTimeout(() => timeoutController.abort(), timeoutMs);
  const onParentAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onParentAbort);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.lmStudioApiKey && config.lmStudioApiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.lmStudioApiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: timeoutController.signal,
      body: JSON.stringify({
        model: resolvedModel || 'local-model',
        temperature: config.lmStudioTemperature ?? 0.1,
        max_tokens: config.lmStudioMaxTokens ?? 300,
        messages: [
          {
            role: 'user',
            content: contentParts,
          },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`LM Studio HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
    }

    const data = await res.json();
    const rawContent = data?.choices?.[0]?.message?.content || '';
    const parsed = parseVlmJsonResponse(rawContent);
    const passesThreshold = parsed.match && parsed.confidence >= config.confidenceThreshold;

    return {
      videoId: video.id,
      match: passesThreshold,
      confidence: parsed.confidence,
      reason: parsed.reason,
      checkedAt: Date.now(),
    };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function queryOllamaSingleItem(
  query: string,
  video: VideoFile,
  imagesBase64: string[],
  config: AiVisionConfig,
  resolvedModel: string,
  signal?: AbortSignal
): Promise<AiVisionMatchResult> {
  const baseUrl = normalizeOllamaBaseUrl(config.ollamaBaseUrl);
  const endpoint = `${baseUrl}/api/chat`;
  const isPic = isPhoto(video.file as any);
  const folder = getCleanFolderPath(video) || 'Root';

  const promptText = [
    `You are a strict visual media search assistant.`,
    `User Query: "${query}"`,
    `Media metadata -> type: ${isPic ? 'picture/photo' : 'video'}, filename: "${video.name}", folder: "${folder}".`,
    `Look carefully at the attached ${imagesBase64.length > 1 ? `${imagesBase64.length} frames from this video` : 'image'}.`,
    `If the query specifies "picture", "photo", or "video", respect the media type.`,
    `Reply ONLY with valid JSON in this exact format:`,
    `{"match": true or false, "confidence": 0-100 integer, "reason": "short 4-12 word description of what is visible"}`,
  ].join('\n');

  const cleanImages = imagesBase64
    .map((d) => d.replace(/^data:[^;]+;base64,/, ''))
    .filter(Boolean);

  const timeoutController = new AbortController();
  const timeoutMs = Math.max(5000, (config.ollamaTimeoutSec || 90) * 1000);
  const timeoutId = window.setTimeout(() => timeoutController.abort(), timeoutMs);
  const onParentAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onParentAbort);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.ollamaApiKey && config.ollamaApiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.ollamaApiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: timeoutController.signal,
      body: JSON.stringify({
        model: resolvedModel,
        stream: false,
        format: 'json',
        options: {
          temperature: config.ollamaTemperature ?? 0.1,
          num_predict: config.ollamaMaxTokens ?? 300,
        },
        messages: [
          {
            role: 'user',
            content: promptText,
            images: cleanImages,
          },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
    }

    const data = await res.json();
    const rawContent =
      data?.message?.content || data?.choices?.[0]?.message?.content || '';
    const parsed = parseVlmJsonResponse(rawContent);
    const passesThreshold = parsed.match && parsed.confidence >= config.confidenceThreshold;

    return {
      videoId: video.id,
      match: passesThreshold,
      confidence: parsed.confidence,
      reason: parsed.reason,
      checkedAt: Date.now(),
    };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function queryGeminiBatch(
  query: string,
  batch: Array<{ video: VideoFile; imagesBase64: string[] }>,
  config: AiVisionConfig,
  signal?: AbortSignal
): Promise<AiVisionMatchResult[]> {
  const key = (config.geminiCustomApiKey || '').trim();
  if (!key) {
    throw new Error('No Gemini API key entered. Paste your personal Gemini API key in AI Visual Search Settings.');
  }

  const model = normalizeGeminiModelId(config.geminiModel);
  const payloadItems = batch.map(({ video, imagesBase64 }) => ({
    id: video.id,
    name: video.name,
    folder: getCleanFolderPath(video) || 'Root',
    timestamp: new Date(video.startTime).toLocaleString(),
    isPhoto: isPhoto(video.file as any),
    imagesBase64,
  }));

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: [
        `You are a strict visual media search analyzer.`,
        `User Query: "${query}"`,
        `Inspect the visual contents (and filename/folder context if helpful) of EVERY item listed below.`,
        `If the query specifically asks for pictures/photos or videos, respect the item's type ("photo" vs "video") as well as what is visible in the frame(s).`,
        `Return JSON: {"results": [{"id": string, "match": boolean, "confidence": integer 0-100, "reason": string}]}.`,
        `Keep "reason" concise (under 14 words) describing what is actually seen in the image.`,
      ].join('\n'),
    },
  ];

  for (const item of payloadItems) {
    parts.push({
      text: `\n--- ITEM ---\nid: ${item.id}\ntype: ${item.isPhoto ? 'photo' : 'video'}\nname: ${item.name}\nfolder: ${item.folder}\ndate: ${item.timestamp}`,
    });
    for (const raw of item.imagesBase64) {
      const clean = raw.replace(/^data:[^;]+;base64,/, '');
      if (clean) parts.push({ inlineData: { mimeType: 'image/jpeg', data: clean } });
    }
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            results: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  id: { type: 'STRING' },
                  match: { type: 'BOOLEAN' },
                  confidence: { type: 'INTEGER' },
                  reason: { type: 'STRING' },
                },
                required: ['id', 'match', 'confidence', 'reason'],
              },
            },
          },
          required: ['results'],
        },
      },
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || `Gemini HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  let parsed: { results?: any[] } = {};
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const m = rawText.match(/\{[\s\S]*\}/);
    if (m) parsed = JSON.parse(m[0]);
  }
  const resultsMap = new Map<string, any>(
    (Array.isArray(parsed?.results) ? parsed.results : []).map((r: any) => [String(r.id), r])
  );
  return batch.map(({ video }) => {
    const entry = resultsMap.get(video.id);
    const confidence = Math.max(0, Math.min(100, Math.round(Number(entry?.confidence ?? 0))));
    const match = Boolean(entry?.match) && confidence >= config.confidenceThreshold;
    return {
      videoId: video.id,
      match,
      confidence,
      reason: String(entry?.reason || (match ? 'Visual match' : 'No visual match')),
      checkedAt: Date.now(),
    };
  });
}

// --- Contact-Sheet Grid Mode Engine ---

interface ContactSheetResult {
  sheetDataUrl: string;
  cols: number;
  activeRows: number;
  tileSize: number;
  width: number;
  height: number;
  populatedCount: number;
}

interface ParsedGridCoordMatch {
  x: number; // 1-based column
  y: number; // 1-based row
  confidence: number;
  reason: string;
}

function loadDrawableFromDataUrl(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function getGridTileDrawable(
  video: VideoFile,
  tilePixelTarget: number
): Promise<{ drawable: ImageBitmap | HTMLImageElement; isBitmap: boolean } | null> {
  // 1) Fast path: cached thumbnail already in memory
  const cached = thumbnailCache.get(video.id);
  if (cached && cached !== 'error') {
    const img = await loadDrawableFromDataUrl(cached);
    if (img) return { drawable: img, isBitmap: false };
  }

  const file = video.file;
  if (!file) return null;

  // 2) Fast GPU bitmap decode for photos
  if (isPhoto(file as any) && typeof createImageBitmap === 'function') {
    try {
      const targetDim = Math.max(48, Math.min(256, tilePixelTarget * 2));
      const bmp = await createImageBitmap(file, {
        resizeWidth: targetDim,
        resizeQuality: 'medium',
      } as any);
      return { drawable: bmp, isBitmap: true };
    } catch {
      // Fallback to standard thumb generator below
    }
  }

  // 3) Generate video/photo thumbnail and cache it
  try {
    const thumbUrl = await generateThumb(file, 1);
    if (thumbUrl && thumbUrl !== 'error') {
      thumbnailCache.set(video.id, thumbUrl);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('thumbnail_count_change'));
      }
      const img = await loadDrawableFromDataUrl(thumbUrl);
      if (img) return { drawable: img, isBitmap: false };
    }
  } catch {
    // Ignore decode failure for individual item
  }
  return null;
}

async function buildContactSheetGrid({
  batch,
  cols,
  sheetMaxDim,
  showCoords,
  signal,
  onTileProgress,
}: {
  batch: VideoFile[];
  cols: number;
  sheetMaxDim: number;
  showCoords: boolean;
  signal?: AbortSignal;
  onTileProgress?: (ready: number, total: number) => void;
}): Promise<ContactSheetResult> {
  const safeCols = Math.max(1, Math.min(100, cols));
  const activeRows = Math.max(1, Math.ceil(batch.length / safeCols));

  const axisLeft = showCoords ? (activeRows >= 100 ? 38 : 30) : 0;
  const axisTop = showCoords ? 26 : 0;
  const maxCanvasLimit = Math.min(8192, Math.max(512, sheetMaxDim));

  const maxSpan = Math.max(safeCols, activeRows);
  const availDim = maxCanvasLimit - Math.max(axisLeft, axisTop);
  const tileSize = Math.max(14, Math.floor(availDim / maxSpan));

  const width = axisLeft + safeCols * tileSize;
  const height = axisTop + activeRows * tileSize;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not allocate contact-sheet 2D canvas context.');
  }

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = tileSize >= 64 ? 'high' : 'medium';

  // Draw outer axis coordinate guides (X = 1..cols on top, Y = 1..activeRows on left)
  if (showCoords) {
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, width, axisTop);
    ctx.fillRect(0, 0, axisLeft, height);

    const colStep = safeCols <= 25 ? 1 : safeCols <= 50 ? 5 : 10;
    const rowStep = activeRows <= 25 ? 1 : activeRows <= 50 ? 5 : 10;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = `bold ${tileSize >= 36 ? 11 : 10}px monospace`;

    for (let c = 1; c <= safeCols; c++) {
      const cx = axisLeft + (c - 1) * tileSize + tileSize / 2;
      if (c === 1 || c % colStep === 0 || c === safeCols) {
        ctx.fillStyle = c % 5 === 0 || c === 1 ? '#38bdf8' : '#d4d4d8';
        ctx.fillText(String(c), cx, axisTop / 2);
      } else {
        ctx.fillStyle = '#52525b';
        ctx.fillRect(cx - 0.5, axisTop - 5, 1, 5);
      }
    }

    for (let r = 1; r <= activeRows; r++) {
      const cy = axisTop + (r - 1) * tileSize + tileSize / 2;
      if (r === 1 || r % rowStep === 0 || r === activeRows) {
        ctx.fillStyle = r % 5 === 0 || r === 1 ? '#38bdf8' : '#d4d4d8';
        ctx.fillText(String(r), axisLeft / 2, cy);
      } else {
        ctx.fillStyle = '#52525b';
        ctx.fillRect(axisLeft - 5, cy - 0.5, 5, 1);
      }
    }

    ctx.fillStyle = '#71717a';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('X/Y', axisLeft / 2, axisTop / 2);
  }

  // Decode and blit tiles concurrently in small worker pool so memory stays low
  const workerCount = 6;
  let nextIdx = 0;
  let readyCount = 0;

  const processTileWorker = async () => {
    while (!signal?.aborted) {
      const idx = nextIdx++;
      if (idx >= batch.length) break;

      const video = batch[idx];
      const col = idx % safeCols; // 0-based
      const row = Math.floor(idx / safeCols); // 0-based
      const destX = axisLeft + col * tileSize;
      const destY = axisTop + row * tileSize;

      const loaded = await getGridTileDrawable(video, tileSize);
      if (signal?.aborted) {
        if (loaded?.isBitmap) (loaded.drawable as ImageBitmap).close();
        break;
      }

      if (loaded) {
        const d = loaded.drawable;
        const srcW = loaded.isBitmap
          ? (d as ImageBitmap).width
          : (d as HTMLImageElement).naturalWidth || (d as HTMLImageElement).width;
        const srcH = loaded.isBitmap
          ? (d as ImageBitmap).height
          : (d as HTMLImageElement).naturalHeight || (d as HTMLImageElement).height;

        if (srcW > 0 && srcH > 0) {
          // Center-crop square cover fill into cell
          const scale = Math.max(tileSize / srcW, tileSize / srcH);
          const cropW = tileSize / scale;
          const cropH = tileSize / scale;
          const sx = Math.max(0, (srcW - cropW) / 2);
          const sy = Math.max(0, (srcH - cropH) / 2);
          try {
            ctx.drawImage(d, sx, sy, cropW, cropH, destX, destY, tileSize, tileSize);
          } catch {
            ctx.fillStyle = '#18181b';
            ctx.fillRect(destX, destY, tileSize, tileSize);
          }
        }
        if (loaded.isBitmap) {
          (d as ImageBitmap).close();
        }
      } else {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(destX, destY, tileSize, tileSize);
      }

      // Per-cell coordinate pill + subtle video badge when cells are large enough
      if (showCoords && tileSize >= 56) {
        const coordText = `${col + 1},${row + 1}`;
        ctx.font = tileSize >= 96 ? 'bold 11px monospace' : 'bold 9px monospace';
        const textW = ctx.measureText(coordText).width;
        const padX = 4;
        const boxH = tileSize >= 96 ? 15 : 12;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(destX + 2, destY + 2, textW + padX * 2, boxH);
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(coordText, destX + 2 + padX, destY + 4);
      }

      if (tileSize >= 72 && !isPhoto(video.file as any)) {
        ctx.font = 'bold 9px monospace';
        const tag = 'VID';
        const tw = ctx.measureText(tag).width;
        ctx.fillStyle = 'rgba(30, 64, 175, 0.85)';
        ctx.fillRect(destX + tileSize - tw - 8, destY + 2, tw + 6, 12);
        ctx.fillStyle = '#e0f2fe';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(tag, destX + tileSize - tw - 5, destY + 4);
      }

      readyCount++;
      if (readyCount === batch.length || readyCount % 16 === 0) {
        onTileProgress?.(readyCount, batch.length);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => processTileWorker()));

  // Crisp separator grid lines on top of tiles so columns and rows never blur together
  ctx.strokeStyle = tileSize >= 32 ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= safeCols; c++) {
    const gx = axisLeft + c * tileSize + 0.5;
    ctx.moveTo(gx, axisTop);
    ctx.lineTo(gx, height);
  }
  for (let r = 0; r <= activeRows; r++) {
    const gy = axisTop + r * tileSize + 0.5;
    ctx.moveTo(axisLeft, gy);
    ctx.lineTo(width, gy);
  }
  ctx.stroke();

  const quality = batch.length > 500 ? 0.82 : 0.88;
  const sheetDataUrl = canvas.toDataURL('image/jpeg', quality);

  return {
    sheetDataUrl,
    cols: safeCols,
    activeRows,
    tileSize,
    width,
    height,
    populatedCount: batch.length,
  };
}

function parseGridMatchesResponse(
  rawText: string,
  cols: number,
  activeRows: number,
  batchLength: number
): ParsedGridCoordMatch[] {
  let cleaned = (rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  cleaned = cleaned.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();

  let rawMatches: any[] = [];
  const tryParseJson = (str: string): boolean => {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        rawMatches = parsed;
        return true;
      }
      if (parsed && Array.isArray(parsed.matches)) {
        rawMatches = parsed.matches;
        return true;
      }
      if (parsed && Array.isArray(parsed.results)) {
        rawMatches = parsed.results;
        return true;
      }
      if (parsed && Array.isArray(parsed.coordinates)) {
        rawMatches = parsed.coordinates;
        return true;
      }
    } catch {
      // Ignore parse miss
    }
    return false;
  };

  if (!tryParseJson(cleaned)) {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      tryParseJson(objMatch[0]);
    } else {
      const arrMatch = cleaned.match(/\[[\s\S]*\]/);
      if (arrMatch) tryParseJson(arrMatch[0]);
    }
  }

  const dedup = new Map<string, ParsedGridCoordMatch>();
  const addCoord = (xRaw: any, yRaw: any, confRaw: any, reasonRaw: any) => {
    const x = Math.round(Number(xRaw));
    const y = Math.round(Number(yRaw));
    if (!isFinite(x) || !isFinite(y)) return;
    if (x < 1 || x > cols || y < 1 || y > activeRows) return;
    const flatIdx = (y - 1) * cols + (x - 1);
    if (flatIdx < 0 || flatIdx >= batchLength) return;

    let confidence = Number(confRaw ?? 85);
    if (!isFinite(confidence)) confidence = 85;
    if (confidence > 0 && confidence <= 1) confidence = Math.round(confidence * 100);
    confidence = Math.max(0, Math.min(100, Math.round(confidence)));

    const reason = String(reasonRaw || '').trim() || `Grid match at (${x},${y})`;
    const key = `${x},${y}`;
    const existing = dedup.get(key);
    if (!existing || confidence > existing.confidence) {
      dedup.set(key, { x, y, confidence, reason });
    }
  };

  for (const item of rawMatches) {
    if (!item) continue;
    if (typeof item === 'string') {
      const m = item.match(/(\d+)\s*[,xX:]\s*(\d+)/);
      if (m) addCoord(m[1], m[2], 82, 'Matched in grid');
      continue;
    }
    if (Array.isArray(item) && item.length >= 2) {
      addCoord(item[0], item[1], item[2] ?? 85, item[3]);
      continue;
    }
    if (typeof item === 'object') {
      if (item.x !== undefined || item.col !== undefined || item.column !== undefined) {
        addCoord(
          item.x ?? item.col ?? item.column,
          item.y ?? item.row,
          item.confidence ?? item.score ?? 85,
          item.reason ?? item.description
        );
      } else if (typeof item.coord === 'string' || typeof item.cell === 'string') {
        const m = String(item.coord || item.cell).match(/(\d+)\s*[,xX:]\s*(\d+)/);
        if (m) {
          addCoord(
            m[1],
            m[2],
            item.confidence ?? item.score ?? 85,
            item.reason ?? item.description
          );
        }
      } else if (item.index !== undefined || item.id !== undefined) {
        const flat1 = Math.round(Number(item.index ?? item.id));
        if (isFinite(flat1) && flat1 >= 1 && flat1 <= batchLength) {
          const x = ((flat1 - 1) % cols) + 1;
          const y = Math.floor((flat1 - 1) / cols) + 1;
          addCoord(x, y, item.confidence ?? 85, item.reason);
        }
      }
    }
  }

  return Array.from(dedup.values());
}

async function queryLmStudioGridBatch(
  query: string,
  sheet: ContactSheetResult,
  config: AiVisionConfig,
  resolvedModel: string,
  signal?: AbortSignal
): Promise<ParsedGridCoordMatch[]> {
  const baseUrl = normalizeLmStudioBaseUrl(config.lmStudioBaseUrl);
  const endpoint = `${baseUrl}/chat/completions`;

  const promptText = [
    `You are a fast visual contact-sheet grid scanner.`,
    `This image is a contact-sheet grid of ${sheet.populatedCount} thumbnails (${sheet.cols} columns wide, ${sheet.activeRows} rows tall, arranged left-to-right, top-to-bottom).`,
    `Top border ticks/numbers indicate X column (1 to ${sheet.cols}). Left border ticks/numbers indicate Y row (1 to ${sheet.activeRows}).`,
    `User Query: "${query}"`,
    `Scan every cell in the grid and return the 1-indexed (x, y) coordinates of ALL cells matching the query.`,
    `Reply ONLY with valid JSON in this exact format:`,
    `{"matches": [{"x": 1, "y": 1, "confidence": 85, "reason": "short description"}]}`,
    `If no cells match, reply ONLY with: {"matches": []}`,
  ].join('\n');

  const timeoutController = new AbortController();
  const timeoutMs = Math.max(15000, (config.lmStudioTimeoutSec || 60) * 1000);
  const timeoutId = window.setTimeout(() => timeoutController.abort(), timeoutMs);
  const onParentAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onParentAbort);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.lmStudioApiKey && config.lmStudioApiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.lmStudioApiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: timeoutController.signal,
      body: JSON.stringify({
        model: resolvedModel || 'local-model',
        temperature: config.lmStudioTemperature ?? 0.1,
        max_tokens: Math.max(config.lmStudioMaxTokens || 1200, 1500),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: sheet.sheetDataUrl } },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`LM Studio HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
    }

    const data = await res.json();
    const rawContent = data?.choices?.[0]?.message?.content || '';
    return parseGridMatchesResponse(
      rawContent,
      sheet.cols,
      sheet.activeRows,
      sheet.populatedCount
    );
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function queryOllamaGridBatch(
  query: string,
  sheet: ContactSheetResult,
  config: AiVisionConfig,
  resolvedModel: string,
  signal?: AbortSignal
): Promise<ParsedGridCoordMatch[]> {
  const baseUrl = normalizeOllamaBaseUrl(config.ollamaBaseUrl);
  const endpoint = `${baseUrl}/api/chat`;
  const cleanBase64 = sheet.sheetDataUrl.replace(/^data:[^;]+;base64,/, '');

  const promptText = [
    `You are a fast visual contact-sheet grid scanner.`,
    `This image is a contact-sheet grid of ${sheet.populatedCount} thumbnails (${sheet.cols} columns wide, ${sheet.activeRows} rows tall, arranged left-to-right, top-to-bottom).`,
    `Top border ticks/numbers indicate X column (1 to ${sheet.cols}). Left border ticks/numbers indicate Y row (1 to ${sheet.activeRows}).`,
    `User Query: "${query}"`,
    `Scan every cell in the grid and return the 1-indexed (x, y) coordinates of ALL cells matching the query.`,
    `Reply ONLY with valid JSON in this exact format:`,
    `{"matches": [{"x": 1, "y": 1, "confidence": 85, "reason": "short description"}]}`,
    `If no cells match, reply ONLY with: {"matches": []}`,
  ].join('\n');

  const timeoutController = new AbortController();
  const timeoutMs = Math.max(15000, (config.ollamaTimeoutSec || 90) * 1000);
  const timeoutId = window.setTimeout(() => timeoutController.abort(), timeoutMs);
  const onParentAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onParentAbort);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.ollamaApiKey && config.ollamaApiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.ollamaApiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: timeoutController.signal,
      body: JSON.stringify({
        model: resolvedModel,
        stream: false,
        format: 'json',
        options: {
          temperature: config.ollamaTemperature ?? 0.1,
          num_predict: Math.max(config.ollamaMaxTokens || 1200, 1500),
        },
        messages: [
          {
            role: 'user',
            content: promptText,
            images: [cleanBase64],
          },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
    }

    const data = await res.json();
    const rawContent =
      data?.message?.content || data?.choices?.[0]?.message?.content || '';
    return parseGridMatchesResponse(
      rawContent,
      sheet.cols,
      sheet.activeRows,
      sheet.populatedCount
    );
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function queryGeminiGridBatch(
  query: string,
  sheet: ContactSheetResult,
  config: AiVisionConfig,
  signal?: AbortSignal
): Promise<ParsedGridCoordMatch[]> {
  const key = (config.geminiCustomApiKey || '').trim();
  if (!key) {
    throw new Error('No Gemini API key entered. Paste your personal Gemini API key in AI Visual Search Settings.');
  }

  const model = normalizeGeminiModelId(config.geminiModel);
  const cleanBase64 = sheet.sheetDataUrl.replace(/^data:[^;]+;base64,/, '');
  const promptText = [
    `You are a high-speed visual contact-sheet scanner.`,
    `This single image is an organized contact-sheet grid containing ${sheet.populatedCount} media thumbnails arranged left-to-right, top-to-bottom.`,
    `Grid layout: ${sheet.cols} columns wide (x = 1 to ${sheet.cols}, left to right) by ${sheet.activeRows} populated rows tall (y = 1 to ${sheet.activeRows}, top to bottom).`,
    `Top border ticks/numbers show column X coordinates; left border ticks/numbers show row Y coordinates.`,
    `User Search Query: "${query}"`,
    `Carefully scan every cell in the grid and return the 1-indexed (x, y) grid coordinates of EVERY thumbnail cell that matches the search query.`,
    `Rules:`,
    `- x must be an integer 1..${sheet.cols} (column from left).`,
    `- y must be an integer 1..${sheet.activeRows} (row from top).`,
    `- confidence must be an integer 0..100.`,
    `- reason should be 3-10 words describing what is visible in that cell.`,
    `- Only include genuine matches. If no cells match, return {"matches": []}.`,
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: promptText },
            { inlineData: { mimeType: 'image/jpeg', data: cleanBase64 } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            matches: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  x: { type: 'INTEGER' },
                  y: { type: 'INTEGER' },
                  confidence: { type: 'INTEGER' },
                  reason: { type: 'STRING' },
                },
                required: ['x', 'y', 'confidence', 'reason'],
              },
            },
          },
          required: ['matches'],
        },
      },
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || `Gemini HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  return parseGridMatchesResponse(
    rawText,
    sheet.cols,
    sheet.activeRows,
    sheet.populatedCount
  );
}

export async function runAiVisionSearch({
  query,
  videos,
  config,
  signal,
  onProgress,
  onResult,
  onResultsBatch,
}: {
  query: string;
  videos: VideoFile[];
  config: AiVisionConfig;
  signal?: AbortSignal;
  onProgress: (p: AiVisionProgress) => void;
  onResult?: (result: AiVisionMatchResult) => void;
  onResultsBatch?: (results: AiVisionMatchResult[]) => void;
}): Promise<{ completed: number; matches: number; error?: string }> {
  const cleanQuery = query.trim();
  if (!cleanQuery || videos.length === 0 || !isLlmConnected(config)) {
    return { completed: 0, matches: 0 };
  }

  if (config.provider === 'gemini_server') {
    return {
      completed: 0,
      matches: 0,
      error: 'Visual thumbnail search requires a local vision model (LM Studio / Ollama) or Gemini BYOK in Settings -> AI & LLM. Folder-tree AI GPS works with Gemini Server.',
    };
  }

  const emitBatch = (items: AiVisionMatchResult[]) => {
    if (items.length === 0) return;
    if (onResultsBatch) {
      onResultsBatch(items);
    } else if (onResult) {
      for (const r of items) onResult(r);
    }
  };

  // Validate Gemini BYOK key early
  if (config.provider === 'gemini' && !(config.geminiCustomApiKey || '').trim()) {
    return {
      completed: 0,
      matches: 0,
      error: 'No Gemini API key entered. Paste your personal Gemini API key in Settings -> AI & LLM.',
    };
  }

  // If LM Studio model isn't explicitly chosen, auto-detect the currently loaded model
  let resolvedLmModel = (config.lmStudioModel || '').trim();
  if (config.provider === 'lm_studio' && !resolvedLmModel) {
    const probe = await fetchLmStudioModels(
      config.lmStudioBaseUrl,
      config.lmStudioApiKey
    );
    if (!probe.ok) {
      return { completed: 0, matches: 0, error: probe.error };
    }
    if (probe.models.length > 0) {
      resolvedLmModel = probe.models[0];
    }
  }

  // If Ollama model isn't explicitly chosen, auto-detect an available Ollama model
  let resolvedOllamaModel = (config.ollamaModel || '').trim();
  if (config.provider === 'ollama' && !resolvedOllamaModel) {
    const probe = await fetchOllamaModels(
      config.ollamaBaseUrl,
      config.ollamaApiKey
    );
    if (!probe.ok) {
      return { completed: 0, matches: 0, error: probe.error };
    }
    if (probe.models.length === 0) {
      return {
        completed: 0,
        matches: 0,
        error: 'No models found in Ollama. Install a vision model (e.g. ollama pull qwen2.5vl).',
      };
    }
    const preferredVision = probe.models.find((m) =>
      /(vl|vision|llava|gemma3|minicpm|moondream|bakllava)/i.test(m)
    );
    resolvedOllamaModel = preferredVision || probe.models[0];
  }

  let scanned = 0;
  let matchesFound = 0;
  const total = videos.length;
  const toScan: VideoFile[] = [];
  const cachedEmit: AiVisionMatchResult[] = [];

  for (const v of videos) {
    const cKey = buildCacheKey(v.id, cleanQuery, config);
    const cached = aiResultCache.get(cKey);
    if (cached) {
      const adjustedMatch = cached.confidence >= config.confidenceThreshold && cached.match;
      const out = { ...cached, match: adjustedMatch };
      scanned++;
      if (out.match) matchesFound++;
      cachedEmit.push(out);
    } else {
      toScan.push(v);
    }
  }

  emitBatch(cachedEmit);

  onProgress({
    scanned,
    total,
    matchesFound,
    currentItemName: toScan[0]?.name || '',
    statusText:
      toScan.length === 0
        ? 'Loaded cached AI visual results.'
        : `Preparing ${toScan.length} items...`,
  });

  if (toScan.length === 0) {
    return { completed: scanned, matches: matchesFound };
  }

  // --- FAST CONTACT-SHEET GRID MODE ---
  if (config.scanMode === 'grid') {
    const cols = clampGridDimension(config.gridCols, 10);
    const rows = clampGridDimension(config.gridRows, 10);
    const cellsPerSheet = Math.max(1, cols * rows);
    const totalSheets = Math.ceil(toScan.length / cellsPerSheet);

    const candidateHitsForPass2: Array<{ video: VideoFile; coordResult: AiVisionMatchResult }> = [];

    for (let sIdx = 0; sIdx < totalSheets; sIdx++) {
      if (signal?.aborted) break;
      const slice = toScan.slice(sIdx * cellsPerSheet, (sIdx + 1) * cellsPerSheet);
      const sheetNum = sIdx + 1;

      onProgress({
        scanned,
        total,
        matchesFound,
        currentItemName: `${slice.length} items (Grid ${cols}×${rows})`,
        statusText: `Building ${cols}×${rows} grid sheet ${sheetNum}/${totalSheets} (${slice.length} items)...`,
        sheetSummary: `${cols}×${rows} · ${slice.length} tiles`,
      });

      let sheet: ContactSheetResult;
      try {
        sheet = await buildContactSheetGrid({
          batch: slice,
          cols,
          sheetMaxDim: config.gridSheetMaxDim || 2048,
          showCoords: config.gridShowCoords !== false,
          signal,
          onTileProgress: (ready, sliceLen) => {
            onProgress({
              scanned,
              total,
              matchesFound,
              currentItemName: `${slice.length} items`,
              statusText: `Preparing grid ${sheetNum}/${totalSheets}: ${ready}/${sliceLen} thumbnails...`,
              sheetSummary: `${cols}×${rows} · ${sliceLen} tiles`,
            });
          },
        });
      } catch (err: unknown) {
        if (signal?.aborted || (err as Error)?.name === 'AbortError') break;
        return {
          completed: scanned,
          matches: matchesFound,
          error: err instanceof Error ? err.message : 'Failed building thumbnail contact sheet.',
        };
      }

      if (signal?.aborted) break;

      onProgress({
        scanned,
        total,
        matchesFound,
        currentItemName: `${sheet.width}×${sheet.height}px sheet`,
        statusText: `${getAiProviderDisplayName(config.provider)} scanning ${cols}×${sheet.activeRows} grid (${sheet.populatedCount} items) in prompt ${sheetNum}/${totalSheets}...`,
        sheetSummary: `${cols}×${sheet.activeRows} · ${sheet.tileSize}px/tile`,
      });

      let coordMatches: ParsedGridCoordMatch[] = [];
      try {
        if (config.provider === 'lm_studio') {
          coordMatches = await queryLmStudioGridBatch(
            cleanQuery,
            sheet,
            config,
            resolvedLmModel,
            signal
          );
        } else if (config.provider === 'ollama') {
          coordMatches = await queryOllamaGridBatch(
            cleanQuery,
            sheet,
            config,
            resolvedOllamaModel,
            signal
          );
        } else {
          coordMatches = await queryGeminiGridBatch(cleanQuery, sheet, config, signal);
        }
      } catch (err: unknown) {
        if (signal?.aborted || (err as Error)?.name === 'AbortError') break;
        return {
          completed: scanned,
          matches: matchesFound,
          error:
            err instanceof Error
              ? err.message
              : 'Grid contact-sheet AI request failed.',
        };
      }

      if (signal?.aborted) break;

      // Map matched (x, y) coordinates back to slice VideoFiles
      const hitMap = new Map<number, ParsedGridCoordMatch>();
      for (const m of coordMatches) {
        const flatIdx = (m.y - 1) * sheet.cols + (m.x - 1);
        if (flatIdx >= 0 && flatIdx < slice.length) {
          hitMap.set(flatIdx, m);
        }
      }

      const now = Date.now();
      const sheetResults: AiVisionMatchResult[] = [];
      for (let idx = 0; idx < slice.length; idx++) {
        const video = slice[idx];
        const hit = hitMap.get(idx);
        const cx = (idx % sheet.cols) + 1;
        const cy = Math.floor(idx / sheet.cols) + 1;

        let res: AiVisionMatchResult;
        if (hit && hit.confidence >= config.confidenceThreshold) {
          res = {
            videoId: video.id,
            match: true,
            confidence: hit.confidence,
            reason: `Grid (${cx},${cy}): ${hit.reason}`,
            checkedAt: now,
          };
          if (config.gridTwoPassVerify) {
            candidateHitsForPass2.push({ video, coordResult: res });
          }
        } else {
          res = {
            videoId: video.id,
            match: false,
            confidence: hit ? hit.confidence : 0,
            reason: hit ? hit.reason : `Not matched in grid (${cx},${cy})`,
            checkedAt: now,
          };
        }

        if (!config.gridTwoPassVerify || !res.match) {
          aiResultCache.set(buildCacheKey(video.id, cleanQuery, config), res);
        }
        sheetResults.push(res);
      }

      scanned += slice.length;
      matchesFound += sheetResults.filter((r) => r.match).length;
      emitBatch(sheetResults);

      onProgress({
        scanned,
        total,
        matchesFound,
        currentItemName: slice[slice.length - 1]?.name || '',
        statusText: `Grid prompt ${sheetNum}/${totalSheets} done (${scanned}/${total} scanned, ${matchesFound} found)`,
        sheetSummary: `${cols}×${sheet.activeRows} · ${sheet.tileSize}px/tile`,
      });
    }

    // Optional Pass 2: verify shortlisted (x,y) hits individually at full detail
    if (!signal?.aborted && config.gridTwoPassVerify && candidateHitsForPass2.length > 0) {
      const verifyTotal = candidateHitsForPass2.length;
      let verifiedMatches = 0;
      const nonMatchedCount = Math.max(0, matchesFound - verifyTotal);

      onProgress({
        scanned,
        total,
        matchesFound,
        currentItemName: candidateHitsForPass2[0].video.name,
        statusText: `Pass 2/2: High-res verifying ${verifyTotal} grid hit${verifyTotal === 1 ? '' : 's'}...`,
      });

      if (config.provider === 'lm_studio' || config.provider === 'ollama') {
        for (let i = 0; i < candidateHitsForPass2.length; i++) {
          if (signal?.aborted) break;
          const { video } = candidateHitsForPass2[i];
          try {
            const frames = await captureVideoFramesForAi(
              video,
              config.imageMaxDimension,
              config.videoSamplingMode
            );
            const verified =
              frames.length > 0
                ? config.provider === 'lm_studio'
                  ? await queryLmStudioSingleItem(
                      cleanQuery,
                      video,
                      frames,
                      config,
                      resolvedLmModel,
                      signal
                    )
                  : await queryOllamaSingleItem(
                      cleanQuery,
                      video,
                      frames,
                      config,
                      resolvedOllamaModel,
                      signal
                    )
                : {
                    videoId: video.id,
                    match: false,
                    confidence: 0,
                    reason: 'Pass 2 decode failed',
                    checkedAt: Date.now(),
                  };
            aiResultCache.set(buildCacheKey(video.id, cleanQuery, config), verified);
            if (verified.match) verifiedMatches++;
            emitBatch([verified]);
          } catch {
            // Keep Pass 1 result if Pass 2 single request errors transiently
            verifiedMatches++;
          }
          onProgress({
            scanned,
            total,
            matchesFound: nonMatchedCount + verifiedMatches,
            currentItemName: video.name,
            statusText: `Pass 2/2: Verified ${i + 1}/${verifyTotal} grid hits...`,
          });
        }
      } else {
        const vBatchSize = config.videoSamplingMode === 'multi_frame' ? 3 : 6;
        for (let i = 0; i < candidateHitsForPass2.length; i += vBatchSize) {
          if (signal?.aborted) break;
          const vSlice = candidateHitsForPass2.slice(i, i + vBatchSize);
          const prepared: Array<{ video: VideoFile; imagesBase64: string[] }> = [];
          for (const entry of vSlice) {
            const frames = await captureVideoFramesForAi(
              entry.video,
              config.imageMaxDimension,
              config.videoSamplingMode
            ).catch(() => []);
            if (frames.length > 0) {
              prepared.push({ video: entry.video, imagesBase64: frames });
            }
          }
          if (prepared.length > 0) {
            try {
              const verifiedList = await queryGeminiBatch(cleanQuery, prepared, config, signal);
              for (const vr of verifiedList) {
                aiResultCache.set(buildCacheKey(vr.videoId, cleanQuery, config), vr);
                if (vr.match) verifiedMatches++;
              }
              emitBatch(verifiedList);
            } catch {
              verifiedMatches += prepared.length;
            }
          }
          onProgress({
            scanned,
            total,
            matchesFound: nonMatchedCount + verifiedMatches,
            currentItemName: vSlice[vSlice.length - 1].video.name,
            statusText: `Pass 2/2: Verified ${Math.min(verifyTotal, i + vBatchSize)}/${verifyTotal} hits...`,
          });
        }
      }
      matchesFound = nonMatchedCount + verifiedMatches;
    }

    return { completed: scanned, matches: matchesFound };
  }

  // --- SINGLE-ITEM / SMALL-BATCH MODE (Legacy High-Resolution Mode) ---
  if (config.provider === 'lm_studio' || config.provider === 'ollama') {
    const isOllama = config.provider === 'ollama';
    const providerLabel = isOllama ? 'Ollama' : 'LM Studio';
    const activeModel = isOllama ? resolvedOllamaModel : resolvedLmModel;
    const workers = Math.max(1, Math.min(4, config.concurrency || 1));
    let nextIdx = 0;
    let firstFatalError: string | undefined;

    const runWorker = async () => {
      while (!signal?.aborted && !firstFatalError) {
        const myIdx = nextIdx++;
        if (myIdx >= toScan.length) break;
        const video = toScan[myIdx];

        onProgress({
          scanned,
          total,
          matchesFound,
          currentItemName: video.name,
          statusText: `${providerLabel} (${activeModel || 'local'}) scanning ${video.name}`,
        });

        try {
          const frames = await captureVideoFramesForAi(
            video,
            config.imageMaxDimension,
            config.videoSamplingMode
          );
          if (signal?.aborted) break;

          let result: AiVisionMatchResult;
          if (frames.length === 0) {
            result = {
              videoId: video.id,
              match: false,
              confidence: 0,
              reason: 'Could not decode image/video frame',
              checkedAt: Date.now(),
            };
          } else {
            result = isOllama
              ? await queryOllamaSingleItem(
                  cleanQuery,
                  video,
                  frames,
                  config,
                  resolvedOllamaModel,
                  signal
                )
              : await queryLmStudioSingleItem(
                  cleanQuery,
                  video,
                  frames,
                  config,
                  resolvedLmModel,
                  signal
                );
          }

          aiResultCache.set(buildCacheKey(video.id, cleanQuery, config), result);
          scanned++;
          if (result.match) matchesFound++;
          emitBatch([result]);
          onProgress({
            scanned,
            total,
            matchesFound,
            currentItemName: video.name,
            statusText: `Scanned ${scanned} of ${total}`,
          });
        } catch (err: unknown) {
          if (signal?.aborted || (err as Error)?.name === 'AbortError') break;
          const msg = err instanceof Error ? err.message : String(err);
          // Connection-level failure should stop the loop cleanly and show user message
          if (
            msg.includes('Could not reach') ||
            msg.includes('Failed to fetch') ||
            msg.includes('NetworkError')
          ) {
            firstFatalError = isOllama
              ? 'Lost connection to Ollama. Verify Ollama is running on port 11434 with OLLAMA_ORIGINS=*.'
              : 'Lost connection to LM Studio. Verify the local server is running on port 1234 with CORS enabled.';
            break;
          }
          // Non-fatal single-item failure: record and continue
          const fallbackRes: AiVisionMatchResult = {
            videoId: video.id,
            match: false,
            confidence: 0,
            reason: `Error: ${msg.slice(0, 80)}`,
            checkedAt: Date.now(),
          };
          scanned++;
          emitBatch([fallbackRes]);
          onProgress({
            scanned,
            total,
            matchesFound,
            currentItemName: video.name,
            statusText: `Scanned ${scanned} of ${total}`,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: workers }, () => runWorker()));
    return { completed: scanned, matches: matchesFound, error: firstFatalError };
  }

  // Gemini Cloud small-batch scanning (6 items per request)
  const batchSize = config.videoSamplingMode === 'multi_frame' ? 3 : 6;
  for (let i = 0; i < toScan.length; i += batchSize) {
    if (signal?.aborted) break;
    const slice = toScan.slice(i, i + batchSize);
    onProgress({
      scanned,
      total,
      matchesFound,
      currentItemName: slice[0].name,
      statusText: `Gemini (${config.geminiModel}) inspecting batch ${Math.floor(i / batchSize) + 1}...`,
    });

    const prepared: Array<{ video: VideoFile; imagesBase64: string[] }> = [];
    const failedEmpty: AiVisionMatchResult[] = [];
    for (const v of slice) {
      if (signal?.aborted) break;
      let frames: string[] = [];
      try {
        frames = await captureVideoFramesForAi(
          v,
          config.imageMaxDimension,
          config.videoSamplingMode
        );
      } catch {
        frames = [];
      }
      if (frames.length > 0) {
        prepared.push({ video: v, imagesBase64: frames });
      } else {
        failedEmpty.push({
          videoId: v.id,
          match: false,
          confidence: 0,
          reason: 'Could not extract frame',
          checkedAt: Date.now(),
        });
        scanned++;
      }
    }
    emitBatch(failedEmpty);

    if (signal?.aborted) break;
    if (prepared.length === 0) continue;

    try {
      const batchResults = await queryGeminiBatch(cleanQuery, prepared, config, signal);
      for (const r of batchResults) {
        aiResultCache.set(buildCacheKey(r.videoId, cleanQuery, config), r);
        scanned++;
        if (r.match) matchesFound++;
      }
      emitBatch(batchResults);
      onProgress({
        scanned,
        total,
        matchesFound,
        currentItemName: slice[slice.length - 1].name,
        statusText: `Scanned ${scanned} of ${total}`,
      });
    } catch (err: unknown) {
      if (signal?.aborted || (err as Error)?.name === 'AbortError') break;
      return {
        completed: scanned,
        matches: matchesFound,
        error: err instanceof Error ? err.message : 'Gemini Vision request failed.',
      };
    }
  }

  return { completed: scanned, matches: matchesFound };
}
