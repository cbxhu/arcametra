import { env } from '../config/env.js';
import type { EngineOutput } from '../engine/ictSmc.js';
import { generateContentWithFallback } from '../lib/llm.js';

const MAX_EXPLANATION_CHARS = 900;

// In-memory cache: one LLM explanation per unique analysis result.
// Key = symbol:timeframe:hash(compactContext). Subsequent requests for the
// same analysis return the cached text, so the LLM is called at most once
// per distinct result (unlimited free WebLLM chats remain client-side).
const llmExplanationCache = new Map<string, string>();
const deepExplanationCache = new Map<string, string>();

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


export interface DeepExplanationContext {
  timeframes: Record<string, unknown>;
  markers: Record<string, unknown>;
  fractal: unknown;
  liquidity: unknown;
}

/** Build a transparent, evidence-grounded prompt for the full trade rationale. */
export function buildDeepExplanationPrompt(
  result: EngineOutput,
  symbol: string,
  timeframe: string,
  context: DeepExplanationContext,
): string {
  const evidence = {
    primaryTimeframe: {
      symbol,
      timeframe,
      trend: result.trend,
      levels: result.levels,
      zones: result.zones,
      liquidity: result.liquidity,
      structure: result.structure,
      setups: result.setups,
      news: result.news,
    },
    higherAndLowerTimeframes: context.timeframes,
    detectedMarkers: context.markers,
    fractalRelationships: context.fractal,
    liquidityHierarchyAndSetupFlow: context.liquidity,
  };

  return [
    'You are Arcametra\'s transparent ICT/SMC trade-analysis explainer.',
    'Explain this deterministic engine output in detail. The engine, not you, selected the setup.',
    'Do not hide the methodology. Explain the actual evidence and decision path in plain language.',
    'Use these sections: OVERALL READ; WHY THIS SETUP WAS SELECTED (or WHY NO SETUP QUALIFIED); TIMEFRAME-BY-TIMEFRAME STRUCTURE; LIQUIDITY STORY; STRUCTURE AND DISPLACEMENT (BOS, CHoCH, MSS, CISD when present); ORDER BLOCKS AND FAIR VALUE GAPS; ENTRY, STOP AND TARGET LOGIC; INVALIDATION AND WHAT WOULD CHANGE THE VIEW.',
    'Discuss internal versus external liquidity and likely sweep sequencing only when supported by supplied levels and markers.',
    'Name the exact timeframe and price levels for every cited concept when available.',
    'Explain which confluences are present, absent, conflicting, mitigated, swept, or invalidated.',
    'Never invent a sweep, MSS, CISD, order block, FVG, trend, price, confidence score, or causal relationship not present in the evidence.',
    'If there is no qualified setup, say so clearly and explain which required conditions are missing.',
    'If lower-timeframe and higher-timeframe direction conflict, explain both; do not erase the lower-timeframe setup.',
    'Do not tell the user to buy or sell, do not predict certainty, and do not provide financial advice.',
    'Be comprehensive but concise (roughly 500-800 words). Use readable headings and bullet points.',
    'ENGINE EVIDENCE JSON:',
    JSON.stringify(evidence),
  ].join('\n');
}

/** Generate and cache a full explanation; failures remain visible instead of silently returning a one-line fallback. */
export async function generateDeepLlmExplanation(
  result: EngineOutput,
  symbol: string,
  timeframe: string,
  context: DeepExplanationContext,
): Promise<string> {
  const prompt = buildDeepExplanationPrompt(result, symbol, timeframe, context);
  const cacheKey = `${symbol}:${timeframe}:${stableHash(prompt)}`;
  const cached = deepExplanationCache.get(cacheKey);
  if (cached) return cached;

  const generated = await generateContentWithFallback({
    requireVision: false,
    timeoutMs: 30_000,
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.15, maxOutputTokens: 1_800 },
  });
  const explanation = generated.text.trim();
  if (explanation.length < 80) {
    throw new Error('AI providers returned an incomplete deep-analysis explanation.');
  }
  deepExplanationCache.set(cacheKey, explanation.slice(0, 12_000));
  return deepExplanationCache.get(cacheKey)!;
}

export async function generateLlmExplanation(
  result: EngineOutput,
  symbol: string,
  timeframe: string,
): Promise<string | null> {
  if (!env.nvidiaApiKey && !env.groqApiKey) return null;

  // Return cached explanation if we already generated one for this exact result.
  const cacheKey = `${symbol}:${timeframe}:${stableHash(JSON.stringify(compactContext(result)))}`;
  const cached = llmExplanationCache.get(cacheKey);
  if (cached) return cached;

  try {
    const llmResult = await generateContentWithFallback({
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
