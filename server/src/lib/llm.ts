import { env } from '../config/env.js';

/**
 * Single provider-agnostic LLM client used by every server-side LLM call:
 *   - screenshot vision  (server/src/services/screenshotAnalysis.ts)
 *   - chart explanation  (server/src/services/explanations.ts)
 *   - news tagging       (server/src/services/news.ts)
 *   - AI chat            (server/src/routes/chat.ts)
 *
 * Backend: any OpenAI-compatible chat-completions endpoint. Provider is
 * selected via LLM_PROVIDER env var (or auto-detected from API keys):
 *   - Groq:    POST {GROQ_BASE_URL}/chat/completions,  Authorization: Bearer <GROQ_API_KEY>
 *   - NVIDIA:  POST {NVIDIA_BASE_URL}/chat/completions, Authorization: Bearer <NVIDIA_API_KEY>
 *
 * Model selection:
 *   - Groq:    uses GROQ_TEXT_MODEL env var (default: qwen-2.5-32b). No model discovery.
 *   - NVIDIA:  NVIDIA_TEXT_MODEL / NVIDIA_VISION_MODEL env vars (optional).
 *              When unset, models are discovered ONCE per process via
 *              GET {NVIDIA_BASE_URL}/models, cached in memory.
 *   - On 404 / model-not-found, models are rediscovered once and retried (NVIDIA only).
 *   - Never calls /models per request.
 *
 * Free-tier protection:
 *   - Global concurrency limit (2).
 *   - Per-user cooldown (10s on /api/analyze-screenshot).
 *   - In-memory global daily cap (LLM_DAILY_CAP, default 300).
 *   - On 429, back off and retry once.
 *
 * Never leaks raw provider JSON to callers — friendly messages only.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

/* ------------------------------------------------------------------ */
/* Environment configuration                                          */
/* ------------------------------------------------------------------ */

/** LLM provider: 'groq' or 'nvidia'. Resolved once at module load. */
export type LLMProviderName = 'groq' | 'nvidia';

interface ResolvedProvider {
  type: LLMProviderName;
  baseUrl: string;
  apiKey: string;
  textModel: string;
  visionModel: string;
}

/** Default model used when no env var is set and discovery finds nothing (Groq). */
export const DEFAULT_TEXT_MODEL = 'qwen/qwen3.8-27b';

/** Default vision model used when no env var is set and discovery finds nothing (Groq). */
export const DEFAULT_VISION_MODEL = 'qwen-2.5-vl';

/** Ordered preferred text models (Groq, most preferred first). */
export const PREFERRED_TEXT_MODELS: readonly string[] = [
  'qwen-2.5-32b',
  'qwen-qwq-32b',
  'deepseek-r1-distill-qwen-32b',
];

/** Ordered preferred vision models (Groq, most preferred first). */
export const PREFERRED_VISION_MODELS: readonly string[] = [
  'qwen-2.5-vl',
];

export const MAX_CONCURRENT_REQUESTS = 2;
export const DEFAULT_DAILY_CAP = 300;

/**
 * Resolve the active LLM provider from env.
 * - When LLM_PROVIDER=groq (or GROQ_API_KEY is set and no LLM_PROVIDER), use Groq.
 * - Otherwise fall back to NVIDIA NIM.
 * Always returns a provider (defaults to NVIDIA with empty key if nothing
 * configured) so callers can proceed — callGenerateContent will throw a
 * friendly error if the API key is missing.
 */
export function resolveProvider(preferredProvider?: LLMProviderName): ResolvedProvider {
  const provider = preferredProvider || env.llmProvider || (env.groqApiKey ? 'groq' : 'nvidia');

  if (provider === 'groq' && (env.groqApiKey || preferredProvider === 'groq')) {
    return {
      type: 'groq',
      baseUrl: env.groqBaseUrl || 'https://api.groq.com/openai/v1',
      apiKey: env.groqApiKey,
      textModel: env.groqTextModel || DEFAULT_TEXT_MODEL,
      visionModel: env.groqVisionModel || env.groqTextModel || DEFAULT_VISION_MODEL,
    };
  }

  return {
    type: 'nvidia',
    baseUrl: env.nvidiaBaseUrl || 'https://integrate.api.nvidia.com/v1',
    apiKey: env.nvidiaApiKey || '',
    textModel: env.nvidiaTextModel || '',
    visionModel: env.nvidiaVisionModel || '',
  };
}

/**
 * Returns true when the active LLM provider has a vision model configured
 * (i.e. image/screenshot analysis is supported). Groq: visionModel must be
 * non-empty. NVIDIA: nvidiaVisionModel (or NVIDIA_VISION_MODEL env) must be set.
 */
export function isVisionAvailable(): boolean {
  const groqApiKey = process.env.GROQ_API_KEY?.trim();
  const nvidiaApiKey = process.env.NVIDIA_API_KEY?.trim();
  const provider = process.env.LLM_PROVIDER?.trim() || (groqApiKey ? 'groq' : 'nvidia');

  if (provider === 'groq' && groqApiKey) {
    return Boolean(process.env.GROQ_VISION_MODEL?.trim());
  }
  // NVIDIA
  return Boolean(nvidiaApiKey && process.env.NVIDIA_VISION_MODEL?.trim());
}

/** Chat completions URL for the resolved provider. */
function chatCompletionsUrl(provider: ResolvedProvider): string {
  return `${provider.baseUrl.replace(/\/$/, '')}/chat/completions`;
}

/** Models URL for the resolved provider (NVIDIA only). */
function modelsUrl(provider: ResolvedProvider): string {
  return `${provider.baseUrl.replace(/\/$/, '')}/models`;
}

/* ------------------------------------------------------------------ */
/* Daily cap (in-memory, reset on process restart)                    */
/* ------------------------------------------------------------------ */

let dailyCalls = 0;
let dailyCallsDate = '';
let dailyCapOverride: number | null = null;

function resetDailyCapIfNewDay(): void {
  const today = new Date().toDateString();
  if (dailyCallsDate !== today) {
    dailyCallsDate = today;
    dailyCalls = 0;
  }
}

export function getDailyCallCount(): number {
  resetDailyCapIfNewDay();
  return dailyCalls;
}

export function setDailyCapOverride(cap: number): void {
  dailyCapOverride = cap;
}

export function dailyCapRemaining(): number {
  resetDailyCapIfNewDay();
  const cap = dailyCapOverride ?? env.llmDailyCap;
  return Math.max(0, cap - dailyCalls);
}

export function clearDailyCapForTests(): void {
  dailyCalls = 0;
  dailyCallsDate = '';
  dailyCapOverride = null;
}

/* ------------------------------------------------------------------ */
/* Concurrency limit (global)                                         */
/* ------------------------------------------------------------------ */

let activeRequests = 0;
const waitQueue: Array<{ resolve: () => void }> = [];

function acquireSlot(): Promise<void> {
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push({ resolve });
  });
}

function releaseSlot(): void {
  activeRequests = Math.max(0, activeRequests - 1);
  const next = waitQueue.shift();
  if (next) {
    activeRequests += 1;
    next.resolve();
  }
}

/* ------------------------------------------------------------------ */
/* Per-user cooldown                                                  */
/* ------------------------------------------------------------------ */

const userLastCall = new Map<string, number>();

export function checkUserCooldown(
  userId: string,
  cooldownMs: number,
): { ok: boolean; retryAfterMs: number } {
  const now = Date.now();
  const last = userLastCall.get(userId) ?? 0;
  const elapsed = now - last;
  if (elapsed < cooldownMs) {
    return { ok: false, retryAfterMs: cooldownMs - elapsed };
  }
  userLastCall.set(userId, now);
  return { ok: true, retryAfterMs: 0 };
}

export function clearUserCooldowns(): void {
  userLastCall.clear();
}

/* ------------------------------------------------------------------ */
/* Errors                                                             */
/* ------------------------------------------------------------------ */

export class LLMProviderError extends Error {
  readonly statusCode?: number;
  readonly isRetryable: boolean;
  readonly friendly: boolean;

  constructor(
    message: string,
    opts: { statusCode?: number; isRetryable?: boolean; friendly?: boolean } = {},
  ) {
    super(message);
    this.name = 'LLMProviderError';
    this.statusCode = opts.statusCode;
    this.isRetryable = opts.isRetryable ?? false;
    this.friendly = opts.friendly ?? true;
  }
}

/** Short, safe error codes for client display (no secrets). */
export type LLMErrorCode =
  | 'model_not_found'
  | 'rate_limited'
  | 'daily_cap'
  | 'upstream_error'
  | 'unknown';

/**
 * Convert any error into a client-safe response with a short error code.
 * Full details are logged server-side; the client only sees code + friendly message.
 */
export function llmFriendlyError(err: unknown): { statusCode: number; message: string; code: LLMErrorCode } {
  console.error('[llm] provider error details:', err);
  if (err instanceof LLMProviderError) {
    const code = mapProviderErrorToCode(err);
    return {
      statusCode: err.statusCode ?? 500,
      message: err.friendly ? err.message : 'Analysis could not be completed.',
      code,
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[llm] unexpected error:', msg);
  return {
    statusCode: 500,
    message: 'Analysis is temporarily unavailable, try again later.',
    code: 'upstream_error',
  };
}

function mapProviderErrorToCode(err: LLMProviderError): LLMErrorCode {
  if (err.statusCode === 404) return 'model_not_found';
  if (err.statusCode === 429) return 'rate_limited';
  if (err.statusCode === 403 && /daily.*cap|cap.*reached/i.test(err.message)) return 'daily_cap';
  if (err.statusCode && err.statusCode >= 500) return 'upstream_error';
  return 'unknown';
}

function log(level: 'info' | 'warn' | 'error', msg: string): void {
  const prefix = '[llm]';
  if (level === 'error') console.error(prefix, msg);
  else if (level === 'warn') console.warn(prefix, msg);
  else console.log(prefix, msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------------ */
/* Model discovery (GET /models, once per process)                    */
/* ------------------------------------------------------------------ */

interface ModelInfo {
  id: string;
  object?: string;
  created?: number;
  owned_by?: string;
}

let modelsCache: ModelInfo[] | null = null;
let modelsPromise: Promise<ModelInfo[] | null> | null = null;

async function listModels(provider: ResolvedProvider): Promise<ModelInfo[] | null> {
  if (modelsCache) return modelsCache;
  if (modelsPromise) return modelsPromise;

  modelsPromise = (async (): Promise<ModelInfo[] | null> => {
    try {
      const response = await fetch(modelsUrl(provider), {
        signal: AbortSignal.timeout(10_000),
        headers: provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {},
      });
      if (!response.ok) {
        log('warn', `List models failed: HTTP ${response.status}`);
        return null;
      }
      const payload = (await response.json()) as { data?: ModelInfo[] };
      modelsCache = payload.data ?? [];
      log('info', `Models cached: ${modelsCache.length} models`);
      return modelsCache;
    } catch (err) {
      log('warn', `List models error: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    } finally {
      modelsPromise = null;
    }
  })();

  return modelsPromise;
}

function modelSupportsCapability(models: ModelInfo[], modelId: string, capability: string): boolean {
  // OpenAI-compatible /models may not list capabilities per model.
  // When the model id is explicitly configured, we trust it. When discovered,
  // accept any model id that matches (capability metadata is unreliable).
  return models.some((m) => m.id === modelId);
}

async function pickBestModel(
  provider: ResolvedProvider,
  requireVision: boolean,
): Promise<string | null> {
  const preferred = requireVision ? PREFERRED_VISION_MODELS : PREFERRED_TEXT_MODELS;
  const configured = requireVision ? provider.visionModel : provider.textModel;

  // If an explicit model is configured, use it (discovery only verifies it exists for NVIDIA).
  if (configured) {
    if (provider.type === 'nvidia') {
      const models = await listModels(provider);
      if (models && models.length > 0) {
        const exists = models.some((m) => m.id === configured);
        if (exists) {
          log('info', `LLM using configured ${requireVision ? 'vision' : 'text'} model: ${configured}`);
          return configured;
        }
        log('warn', `Configured model ${configured} not found in /models; trying discovery`);
      } else {
        log('info', `LLM using configured ${requireVision ? 'vision' : 'text'} model: ${configured} (discovery unavailable)`);
        return configured;
      }
    }
    // Groq: trust the configured model without discovery.
    log('info', `LLM using configured ${requireVision ? 'vision' : 'text'} model: ${configured}`);
    return configured;
  }

  // Discovery: pick first usable model from preferred list (NVIDIA only).
  if (provider.type === 'nvidia') {
    const models = await listModels(provider);
    if (!models || models.length === 0) return null;

    const availableIds = new Set(models.map((m) => m.id));
    for (const candidate of preferred) {
      if (availableIds.has(candidate)) {
        log('info', `LLM auto-selected ${requireVision ? 'vision' : 'text'} model: ${candidate}`);
        return candidate;
      }
    }

    // Fallback: first model in the list.
    const first = models[0];
    if (first) {
      log('info', `LLM auto-selected ${requireVision ? 'vision' : 'text'} model: ${first.id} (fallback)`);
      return first.id;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Low-level provider call (OpenAI-compatible chat/completions)       */
/* ------------------------------------------------------------------ */

interface LLMContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

interface LLMGenerateOptions {
  /** Optional system prompt (built server-side, never from client). */
  systemPrompt?: string;
  /** Optional OpenAI-style messages array. When provided, `contents` is ignored. */
  messages?: Array<{ role: string; content: string }>;
  /** Legacy contents format (image parts etc.). Ignored when `messages` is provided. */
  contents?: Array<{
    parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
  }>;
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    topP?: number;
    topK?: number;
  };
  requireVision?: boolean;
  /** Explicit provider override, used only for controlled provider failover. */
  provider?: LLMProviderName;
  timeoutMs?: number;
  /** When true, the response is expected to be strict JSON (validated + repaired once). */
  strictJson?: boolean;
  /** JSON schema for strict validation (simple property/type checks). */
  jsonSchema?: Record<string, unknown>;
}

function buildMessages(options: LLMGenerateOptions): Array<{ role: string; content: unknown }> {
  // When `messages` is provided (OpenAI-style), use it directly with optional systemPrompt prepended.
  if (options.messages) {
    const msgs: Array<{ role: string; content: unknown }> = [];
    if (options.systemPrompt) {
      msgs.push({ role: 'system', content: options.systemPrompt });
    }
    for (const m of options.messages) {
      // Plain string content for text-only messages; content-part arrays only when images are present.
      msgs.push({ role: m.role, content: m.content });
    }
    return msgs;
  }

  // Legacy contents format (image parts etc.).
  const contents = options.contents ?? [];
  return contents.map((c) => ({
    role: 'user',
    content: c.parts.map((part) => {
      if (part.inlineData) {
        return {
          type: 'image_url' as const,
          image_url: {
            url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
          },
        };
      }
      return { type: 'text' as const, text: part.text ?? '' };
    }),
  }));
}

function buildGenerationConfig(options: LLMGenerateOptions): Record<string, unknown> {
  const config: Record<string, unknown> = {
    temperature: options.generationConfig?.temperature ?? 0.1,
    stream: false,
  };
  // Reasoning models (qwen3, deepseek-r1) need more tokens; cap at 2048.
  const maxTokens = options.generationConfig?.maxOutputTokens ?? 1024;
  config.max_tokens = maxTokens;
  if (options.strictJson) {
    config.response_format = { type: 'json_object' };
  }
  return config;
}

async function callGenerateContent(
  provider: ResolvedProvider,
  model: string,
  options: LLMGenerateOptions,
): Promise<{ text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const messages = buildMessages(options);
    const response = await fetch(chatCompletionsUrl(provider), {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        ...buildGenerationConfig(options),
      }),
    });

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 500);
      } catch {
        // ignore
      }
      console.error(
        `[llm] provider error details:`,
        `HTTP ${response.status}: ${detail || response.statusText}`,
      );
      let friendlyMessage: string;
      let isRetryable = false;
      if (response.status === 429) {
        friendlyMessage = 'Analysis is busy, try again in a minute.';
        isRetryable = true;
      } else if (response.status === 404 || response.status === 403) {
        friendlyMessage = 'Analysis provider is unavailable right now.';
      } else if (response.status === 401) {
        friendlyMessage = 'Analysis provider is not configured correctly.';
      } else if (response.status >= 500) {
        friendlyMessage = 'Analysis is temporarily unavailable, try again later.';
      } else {
        friendlyMessage = 'Analysis could not be completed.';
      }
      throw new LLMProviderError(friendlyMessage, {
        statusCode: response.status,
        isRetryable,
        friendly: true,
      });
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: { content?: string };
      }>;
    };
    let text = payload.choices?.[0]?.message?.content?.trim() ?? '';
    // Strip reasoning tags (qwen3, deepseek-r1 etc.) so the client only sees the final answer.
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!text) {
      throw new LLMProviderError('LLM returned an empty response.', { friendly: true });
    }
    return { text };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Validates a JSON response against a simple schema (property presence + type).
 * Returns null when invalid (caller may retry with a repair prompt).
 */
function validateJsonAgainstSchema(text: string, schema: Record<string, unknown>): boolean {
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return false;
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const key of required) {
      if (!(key in parsed)) return false;
    }
    const properties = schema.properties as Record<string, unknown> | undefined;
    if (properties) {
      for (const [key, rule] of Object.entries(properties)) {
        const r = rule as Record<string, unknown> | undefined;
        const expectedType = r?.type;
        const value = parsed[key];
        if (value === undefined) continue;
        if (expectedType === 'string' && typeof value !== 'string') return false;
        if (expectedType === 'number' && typeof value !== 'number') return false;
        if (expectedType === 'integer' && !Number.isInteger(value)) return false;
        if (expectedType === 'boolean' && typeof value !== 'boolean') return false;
        if (expectedType === 'array' && !Array.isArray(value)) return false;
        if (expectedType === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value)))
          return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts a JSON object from text (handles markdown fences and extra prose).
 */
function extractJsonObject(text: string): string | null {
  // Try fenced code block first
  const fenceMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/i);
  if (fenceMatch) return fenceMatch[1].trim();

  // Try the first balanced brace object
  const braceMatch = text.match(/\{[\s\S]*\}/);
  if (braceMatch) return braceMatch[0];

  return null;
}

/* ------------------------------------------------------------------ */
/* Public API: generateContent                                        */
/* ------------------------------------------------------------------ */

export interface LLMGenerateResult {
  text: string;
  model: string;
}

/**
 * Generate text via the OpenAI-compatible LLM endpoint with model config,
 * auto-recovery, retries, concurrency limits, daily cap, and friendly
 * error handling. Never throws raw provider details to the caller.
 */
export async function generateContent(
  options: LLMGenerateOptions,
): Promise<LLMGenerateResult> {
  // Daily cap check
  resetDailyCapIfNewDay();
  const cap = dailyCapOverride ?? env.llmDailyCap;
  if (dailyCalls >= cap) {
    throw new LLMProviderError('LLM daily cap reached, try again tomorrow.', {
      statusCode: 429,
      isRetryable: false,
      friendly: true,
    });
  }

  const provider = resolveProvider(options.provider);

  await acquireSlot();
  try {
    let model: string | null = null;
    let recovered = false;
    let lastErr: Error | null = null;

    // Resolve model
    const requireVision = !!options.requireVision;
    model =
      (requireVision ? provider.visionModel : provider.textModel) ||
      (await pickBestModel(provider, requireVision)) ||
      (requireVision ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL);

    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const result = await callGenerateContent(provider, model, options);
        dailyCalls += 1;
        if (recovered) {
          log('info', `LLM request succeeded on recovered model: ${model}`);
        }
        return { text: result.text, model: model || 'unknown' };
      } catch (err) {
        const ge = err as LLMProviderError;
        lastErr = err as Error;

        // 404 / model not found: auto-recovery for NVIDIA only
        if (!recovered && (ge.statusCode === 404 || /not found|invalid model/i.test(ge.message || ''))) {
          recovered = true;
          if (provider.type === 'nvidia') {
            modelsCache = null; // force rediscovery
            modelsPromise = null;
            const chosen = await pickBestModel(provider, requireVision);
            if (chosen) {
              model = chosen;
              continue; // retry with recovered model
            }
          }
          // Groq: do NOT auto-fallback. Throw model_not_found error so the user sees it.
          throw new LLMProviderError('Configured model not found on provider.', {
            statusCode: 404,
            isRetryable: false,
            friendly: true,
          });
        }

        // 429 / quota: back off and retry once
        if (ge.statusCode === 429 && attempt < 3) {
          await sleep(2_000);
          continue;
        }

        throw ge; // non-retryable
      }
    }

    throw lastErr ?? new LLMProviderError('LLM provider unavailable', { friendly: true });
  } finally {
    releaseSlot();
  }
}


/** Return provider order without exposing or reading secret values. */
export function getLlmProviderOrder(config: {
  preferred?: LLMProviderName;
  groqAvailable: boolean;
  nvidiaAvailable: boolean;
}): LLMProviderName[] {
  const primary = config.preferred ?? (config.groqAvailable ? 'groq' : 'nvidia');
  const candidates: LLMProviderName[] = [primary, primary === 'groq' ? 'nvidia' : 'groq'];
  return candidates.filter((provider, index) =>
    candidates.indexOf(provider) === index &&
    (provider === 'groq' ? config.groqAvailable : config.nvidiaAvailable),
  );
}

/** Use the preferred configured provider, then fail over to the other configured provider. */
export async function generateContentWithFallback(
  options: LLMGenerateOptions,
): Promise<LLMGenerateResult> {
  const preferred = options.provider ??
    (env.llmProvider === 'groq' || env.llmProvider === 'nvidia' ? env.llmProvider : undefined);
  const providers = getLlmProviderOrder({
    preferred,
    groqAvailable: Boolean(env.groqApiKey),
    nvidiaAvailable: Boolean(env.nvidiaApiKey),
  });

  if (providers.length === 0) {
    throw new LLMProviderError('No AI explanation provider is configured.', {
      statusCode: 503,
      friendly: true,
    });
  }

  let lastError: unknown;
  for (let index = 0; index < providers.length; index++) {
    const provider = providers[index];
    try {
      const result = await generateContent({ ...options, provider });
      log('info', `AI explanation completed with ${provider}.`);
      return result;
    } catch (error) {
      lastError = error;
      if (index < providers.length - 1) {
        log('warn', `${provider} failed; trying configured AI provider fallback.`);
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new LLMProviderError('All configured AI explanation providers are unavailable.', {
        statusCode: 503,
        friendly: true,
      });
}

/**
 * Generate strict JSON. Validates against an optional schema; on invalid JSON
 * or schema mismatch, retries once with a repair prompt. Throws LLMProviderError
 * with a friendly message on final failure.
 */
export async function generateStrictJson(
  options: LLMGenerateOptions & { strictJson?: true; jsonSchema?: Record<string, unknown> },
): Promise<{ text: string; model: string; parsed: unknown }> {
  const schema = options.jsonSchema;
  let lastText = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await generateContent({
      ...options,
      strictJson: true,
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: options.generationConfig?.maxOutputTokens ?? 400,
      },
    });
    lastText = result.text;

    const jsonText = extractJsonObject(lastText);
    if (!jsonText) {
      if (attempt === 0) {
        // Retry with a repair prompt
        const contents = options.contents ?? [];
        contents.push({
          parts: [
            {
              text: 'Your previous response was not valid JSON. Reply with ONLY a raw JSON object matching the required schema. No markdown, no explanation.',
            },
          ],
        });
        continue;
      }
      throw new LLMProviderError('LLM returned invalid JSON after repair attempt.', {
        statusCode: 500,
        friendly: true,
      });
    }

    const parsed = JSON.parse(jsonText);
    if (schema && !validateJsonAgainstSchema(jsonText, schema)) {
      if (attempt === 0) {
        const contents = options.contents ?? [];
        contents.push({
          parts: [
            {
              text: 'Your previous response was valid JSON but did not match the required schema. Reply with ONLY a raw JSON object matching the required schema. No markdown, no explanation.',
            },
          ],
        });
        continue;
      }
      throw new LLMProviderError('LLM returned schema-invalid JSON after repair attempt.', {
        statusCode: 500,
        friendly: true,
      });
    }

    return { text: jsonText, model: result.model, parsed };
  }

  throw new LLMProviderError('LLM failed to produce valid JSON.', { statusCode: 500, friendly: true });
}

/**
 * Convenience: generate text from a single user text part.
 */
export async function generateText(
  text: string,
  opts: { requireVision?: boolean; timeoutMs?: number; strictJson?: boolean; jsonSchema?: Record<string, unknown> } = {},
): Promise<LLMGenerateResult> {
  return generateContent({
    contents: [{ parts: [{ text }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 300 },
    requireVision: opts.requireVision,
    timeoutMs: opts.timeoutMs,
    strictJson: opts.strictJson,
    jsonSchema: opts.jsonSchema,
  });
}

/* ------------------------------------------------------------------ */
/* Backward-compatible re-exports for existing callers                */
/* ------------------------------------------------------------------ */

export {
  MAX_CONCURRENT_REQUESTS as MAX_CONCURRENT_LLM_REQUESTS,
};
