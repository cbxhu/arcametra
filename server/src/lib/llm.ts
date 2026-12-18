import { env } from '../config/env.js';

/**
 * Single NVIDIA NIM client used by chat, explanations, screenshot vision and
 * all other server-side AI calls. Keys rotate only after authentication rejection.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

/* ------------------------------------------------------------------ */
/* Environment configuration                                          */
/* ------------------------------------------------------------------ */

/** Arcametra uses NVIDIA NIM exclusively. */
export type LLMProviderName = 'nvidia';

interface ResolvedProvider {
  type: LLMProviderName;
  baseUrl: string;
  apiKey: string;
  textModel: string;
  visionModel: string;
}

/** NVIDIA NIM defaults; Render should set explicit model IDs. */
export const DEFAULT_TEXT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const DEFAULT_VISION_MODEL = 'meta/llama-3.2-90b-vision-instruct';
export const PREFERRED_TEXT_MODELS: readonly string[] = [DEFAULT_TEXT_MODEL];
export const PREFERRED_VISION_MODELS: readonly string[] = [DEFAULT_VISION_MODEL];

export const MAX_CONCURRENT_REQUESTS = 2;
export const DEFAULT_DAILY_CAP = 300;

/**
 * Resolve the single supported provider. NVIDIA API keys rotate in generateContent.
 */
export function resolveProvider(_preferredProvider?: LLMProviderName): ResolvedProvider {
  return {
    type: 'nvidia',
    baseUrl: env.nvidiaBaseUrl || 'https://integrate.api.nvidia.com/v1',
    apiKey: env.nvidiaApiKeys[0] || '',
    textModel: env.nvidiaTextModel || DEFAULT_TEXT_MODEL,
    visionModel: env.nvidiaVisionModel || DEFAULT_VISION_MODEL,
  };
}

/** True when at least one NVIDIA key and a vision model are configured. */
export function isVisionAvailable(): boolean {
  const hasKey = [
    process.env.NVIDIA_API_KEY,
    process.env.NVIDIA_API_KEY_2,
    process.env.NVIDIA_API_KEY_3,
  ].some((key) => Boolean(key?.trim()));
  return hasKey && Boolean(process.env.NVIDIA_VISION_MODEL?.trim());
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
  readonly keyRejected: boolean;

  constructor(
    message: string,
    opts: { statusCode?: number; isRetryable?: boolean; friendly?: boolean; keyRejected?: boolean } = {},
  ) {
    super(message);
    this.name = 'LLMProviderError';
    this.statusCode = opts.statusCode;
    this.isRetryable = opts.isRetryable ?? false;
    this.friendly = opts.friendly ?? true;
    this.keyRejected = opts.keyRejected ?? false;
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

  // Trust explicit NVIDIA model IDs; model-list discovery is not required for chat completions.
  if (configured) {
    log('info', `LLM using configured NVIDIA ${requireVision ? 'vision' : 'text'} model: ${configured}`);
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
  /** Explicit model override for workflows that require a specific NVIDIA NIM model. */
  model?: string;
  /** NVIDIA NIM chat-template controls, e.g. disable internal reasoning-token generation. */
  chatTemplateKwargs?: Record<string, unknown>;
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
  if (options.generationConfig?.topP !== undefined) config.top_p = options.generationConfig.topP;
  if (options.generationConfig?.topK !== undefined) config.top_k = options.generationConfig.topK;
  if (options.chatTemplateKwargs) config.chat_template_kwargs = options.chatTemplateKwargs;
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
      // Do not log provider bodies: they can contain account details.
      const keyRejected = shouldRotateNvidiaKey(response.status, detail);
      let friendlyMessage: string;
      let isRetryable = false;
      if (response.status === 429) {
        friendlyMessage = 'NVIDIA NIM is rate limited. Try again shortly.';
        isRetryable = true;
      } else if (response.status === 404) {
        friendlyMessage = 'NVIDIA model or endpoint was not found. Check the configured model ID and base URL.';
      } else if (keyRejected) {
        friendlyMessage = 'NVIDIA rejected this API key; trying another configured key.';
      } else if (response.status === 403) {
        friendlyMessage = 'NVIDIA denied this request. Check model access and account permissions.';
      } else if (response.status >= 500) {
        friendlyMessage = 'NVIDIA NIM is temporarily unavailable, try again later.';
      } else {
        friendlyMessage = 'Analysis could not be completed.';
      }
      throw new LLMProviderError(friendlyMessage, {
        statusCode: response.status,
        isRetryable,
        friendly: true,
        keyRejected,
      });
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | Array<{ type?: string; text?: string }> | null;
          reasoning_content?: string | null;
        };
      }>;
    };
    const choice = payload.choices?.[0];
    const message = choice?.message;
    const rawContent = message?.content;
    let text = typeof rawContent === 'string'
      ? rawContent.trim()
      : Array.isArray(rawContent)
        ? rawContent.map((part) => part.text ?? '').join('').trim()
        : '';
    // Never expose reasoning_content; only return the model's user-facing final answer.
    text = text.replace(/<think>[\\s\\S]*?<\\/think>/gi, '').trim();
    if (!text) {
      const finishReason = choice?.finish_reason ?? 'unknown';
      const hadReasoning = Boolean(message?.reasoning_content?.trim());
      log('error', `NVIDIA returned no final answer (finish_reason=${finishReason}, reasoning_only=${hadReasoning}).`);
      const detail = finishReason === 'length'
        ? 'The model exhausted its output-token budget before producing a final answer. Disable reasoning tokens or increase max_tokens.'
        : 'The model response did not contain a user-facing final answer.';
      throw new LLMProviderError(`NVIDIA returned an empty final answer. ${detail}`, {
        statusCode: 502,
        isRetryable: true,
        friendly: true,
      });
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
const rejectedNvidiaKeySlots = new Set<number>();

export interface NvidiaKeyCandidate { slot: number; apiKey: string; }

export function getNvidiaKeyCandidates(keys: readonly string[], rejectedSlots: Iterable<number> = []): NvidiaKeyCandidate[] {
  const rejected = new Set(rejectedSlots);
  return keys.map((apiKey, index) => ({ slot: index + 1, apiKey: apiKey.trim() }))
    .filter((candidate) => candidate.apiKey.length > 0 && !rejected.has(candidate.slot));
}

export function shouldRotateNvidiaKey(status: number, responseBody = ''): boolean {
  return status === 401 ||
    (status === 403 && /invalid.{0,20}api.?key|api.?key.{0,20}(invalid|expired)|unauthori[sz]ed|authentication failed/i.test(responseBody));
}

/** NVIDIA-only generation with process-local invalid-key rotation. */
export async function generateContent(options: LLMGenerateOptions): Promise<LLMGenerateResult> {
  resetDailyCapIfNewDay();
  const cap = dailyCapOverride ?? env.llmDailyCap;
  if (dailyCalls >= cap) {
    throw new LLMProviderError('LLM daily cap reached, try again tomorrow.', { statusCode: 429, friendly: true });
  }

  const hasConfiguredKeys = env.nvidiaApiKeys.some(Boolean);
  const configuredKeys = hasConfiguredKeys ? env.nvidiaApiKeys : [''];
  const candidates = hasConfiguredKeys
    ? getNvidiaKeyCandidates(configuredKeys, rejectedNvidiaKeySlots)
    : [{ slot: 1, apiKey: '' }];
  if (candidates.length === 0) {
    throw new LLMProviderError('All configured NVIDIA API keys were rejected. Replace an expired key in Render and restart the service.', { statusCode: 503, friendly: true });
  }

  const baseProvider = resolveProvider();
  await acquireSlot();
  try {
    const requireVision = !!options.requireVision;
    const model = options.model || (requireVision ? baseProvider.visionModel : baseProvider.textModel) ||
      (await pickBestModel(baseProvider, requireVision)) ||
      (requireVision ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL);
    let lastError: LLMProviderError | null = null;

    for (const candidate of candidates) {
      const provider = { ...baseProvider, apiKey: candidate.apiKey };
      let rotate = false;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const result = await callGenerateContent(provider, model, options);
          dailyCalls += 1;
          log('info', `NVIDIA NIM request succeeded with key slot ${candidate.slot}.`);
          return { text: result.text, model };
        } catch (error) {
          const providerError = error instanceof LLMProviderError ? error :
            new LLMProviderError('NVIDIA NIM request failed.', { statusCode: 500, friendly: true });
          lastError = providerError;
          if (providerError.keyRejected) {
            rejectedNvidiaKeySlots.add(candidate.slot);
            log('warn', `NVIDIA key slot ${candidate.slot} was rejected; rotating to the next configured key.`);
            rotate = true;
            break;
          }
          if (providerError.statusCode === 404) {
            throw new LLMProviderError('NVIDIA returned 404. Verify NVIDIA_BASE_URL and NVIDIA_TEXT_MODEL; key rotation cannot fix a missing model or endpoint.', { statusCode: 404, friendly: true });
          }
          if (providerError.statusCode === 429 && attempt === 0) {
            await sleep(2_000);
            continue;
          }
          throw providerError;
        }
      }
      if (!rotate) break;
    }

    if (lastError?.keyRejected) {
      throw new LLMProviderError('All available NVIDIA API keys were rejected. Check the three NVIDIA key slots in Render.', { statusCode: 401, friendly: true });
    }
    throw lastError ?? new LLMProviderError('NVIDIA NIM is unavailable.', { statusCode: 503, friendly: true });
  } finally {
    releaseSlot();
  }
}

/** Compatibility wrapper retained for callers; NVIDIA is the only provider. */
export async function generateContentWithFallback(options: LLMGenerateOptions): Promise<LLMGenerateResult> {
  return generateContent(options);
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
