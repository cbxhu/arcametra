import { env } from '../config/env.js';
import type { EngineOutput } from '../engine/ictSmc.js';
import { generateContent } from '../lib/llm.js';

const MAX_EXPLANATION_CHARS = 900;

// In-memory cache: one LLM explanation per unique analysis result.
// Key = symbol:timeframe:hash(compactContext). Subsequent requests for the
// same analysis return the cached text, so the LLM is called at most once
// per distinct result (unlimited free WebLLM chats remain client-side).
const llmExplanationCache = new Map<string, string>();

function stableHash(input: string): string {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

export function deterministicExplanation(result: EngineOutput, symbol: string, timeframe: string): string {
  if (result.setups.length > 0) {
    return `${result.trend} ${result.setups[0].direction} setup detected from the ICT/SMC engine. Review the levels and risk before acting.`;
  }
  return `ICT/SMC engine found no qualified setup for ${symbol} (${timeframe}).`;
}

function compactContext(result: EngineOutput): Record<string, unknown> {
  return {
    trend: result.trend,
    levels: result.levels.slice(0, 8),
    zones: result.zones.slice(0, 8),
    liquidity: result.liquidity.slice(0, 8),
    structure: result.structure.slice(-8),
    setups: result.setups.slice(0, 3),
  };
}

export async function generateLlmExplanation(
  result: EngineOutput,
  symbol: string,
  timeframe: string,
): Promise<string | null> {
  if (!env.nvidiaApiKey) return null;

  // Return cached explanation if we already generated one for this exact result.
  const cacheKey = `${symbol}:${timeframe}:${stableHash(JSON.stringify(compactContext(result)))}`;
  const cached = llmExplanationCache.get(cacheKey);
  if (cached) return cached;

  try {
    const llmResult = await generateContent({
      requireVision: false,
      timeoutMs: 8_000,
      contents: [{
        parts: [{
          text: [
            'Explain this deterministic ICT/SMC chart result in plain language.',
            'Use at most 100 words. Mention when there is no qualified setup.',
            'Do not give financial advice, predictions, or instructions to buy or sell.',
            `Market: ${symbol}. Timeframe: ${timeframe}.`,
            JSON.stringify(compactContext(result)),
          ].join('\n'),
        }],
      }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 180 },
    });

    const explanation = llmResult.text.slice(0, MAX_EXPLANATION_CHARS);
    llmExplanationCache.set(cacheKey, explanation);
    return explanation;
  } catch {
    return null;
  }
}
