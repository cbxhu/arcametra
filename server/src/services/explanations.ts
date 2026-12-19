import { env } from '../config/env.js';
import type { EngineOutput } from '../engine/ictSmc.js';
import { generateContentWithFallback } from '../lib/llm.js';

const MAX_EXPLANATION_CHARS = 900;

// In-memory cache: one LLM explanation per unique analysis result.
// Key = symbol:timeframe:hash(compactContext). Subsequent requests for the
// same analysis return the cached text, so the LLM is called at most once
// per distinct result; AI Chat is handled separately by the server chat route.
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
    return `${result.trend} ${result.setups[0].direction} setup detected on ${timeframe}. Review its live entry, invalidation and target levels before acting.`;
  }
  const developing = result.entryModelCandidates?.[0];
  const activeZones = result.zones.filter((zone) => !zone.mitigated).slice(0, 3);
  const recentStructure = result.structure.slice(-2);
  const context = [
    `${result.trend} market structure on ${symbol} (${timeframe}).`,
    developing ? `The leading developing scenario is ${developing.label} (${developing.direction}); ${developing.reasons.join(' ')}` : '',
    activeZones.length ? `${activeZones.length} unmitigated POI zone(s) remain under observation.` : '',
    recentStructure.length ? `Recent structure: ${recentStructure.map((event) => `${event.type} ${event.direction ?? 'undirected'} at ${event.price}`).join('; ')}.` : '',
    'No live entry is confirmed at this snapshot; the engine is monitoring for the next valid trigger rather than presenting a missed entry.',
  ].filter(Boolean);
  return context.join(' ');
}

function compactContext(result: EngineOutput): Record<string, unknown> {
  return {
    trend: result.trend,
    levels: result.levels.slice(0, 8),
    zones: result.zones.slice(0, 8),
    liquidity: result.liquidity.slice(0, 8),
    structure: result.structure.slice(-8),
    setups: result.setups.slice(0, 3),
    entryModelCandidates: result.entryModelCandidates?.slice(0, 6) ?? [],
  };
}


export interface DeepExplanationContext {
  timeframes: Record<string, unknown>;
  markers: Record<string, unknown>;
  fractal: unknown;
  liquidity: unknown;
}

/** Bound nested engine evidence so the deep-analysis request stays within provider input limits. */
function compactEvidence(value: unknown, arrayLimit: number, depth = 0, stringLimit = 180): unknown {
  if (depth > 6) return '[depth-limited]';
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.length > stringLimit ? value.slice(0, stringLimit) + '…' : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const selected = value.length > arrayLimit ? value.slice(-arrayLimit) : value;
    return selected.map((item) => compactEvidence(item, arrayLimit, depth + 1, stringLimit));
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 24)
        .map(([key, item]) => [key, compactEvidence(item, arrayLimit, depth + 1, stringLimit)]),
    );
  }
  return String(value);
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
      levels: result.levels.slice(-10),
      zones: result.zones.slice(-8),
      liquidity: result.liquidity.slice(-10),
      structure: result.structure.slice(-10),
      setups: result.setups.slice(0, 4),
      news: compactEvidence(result.news, 3, 0, 120),
    },
    higherAndLowerTimeframes: compactEvidence(context.timeframes, 5, 0, 160),
    detectedMarkers: compactEvidence(context.markers, 6, 0, 140),
    fractalRelationships: compactEvidence(context.fractal, 6, 0, 140),
    liquidityHierarchyAndSetupFlow: compactEvidence(context.liquidity, 8, 0, 140),
  };
  let evidenceJson = JSON.stringify(evidence);
  // Keep this payload well below that ceiling, including the prompt instructions.
  if (evidenceJson.length > 16_000) {
    evidenceJson = JSON.stringify(compactEvidence(evidence, 3, 0, 100));
  }

  return [
    'You are Arcametra\'s transparent ICT/SMC trade-analysis explainer.',
    'Explain this deterministic engine output in detail. The engine, not you, selected the setup.',
    'Do not hide the methodology. Explain the actual evidence and decision path in plain language.',
    'Use these sections: OVERALL READ; WHY THIS SETUP WAS SELECTED (or WHY NO SETUP QUALIFIED); TIMEFRAME-BY-TIMEFRAME STRUCTURE; LIQUIDITY STORY; STRUCTURE AND DISPLACEMENT (BOS, CHoCH, MSS, CISD when present); ORDER BLOCKS AND FAIR VALUE GAPS; ENTRY, STOP AND TARGET LOGIC; INVALIDATION AND WHAT WOULD CHANGE THE VIEW.',
    'Discuss internal versus external liquidity and likely sweep sequencing only when supported by supplied levels and markers.',
    'Name the exact timeframe and price levels for every cited concept when available.',
    'Explain which confluences are present, absent, conflicting, mitigated, swept, or invalidated.',
    'Never invent a sweep, MSS, CISD, order block, FVG, trend, price, confidence score, or causal relationship not present in the evidence.',
    'If there is no qualified live entry, state that honestly but do not stop there: summarize the strongest developing scenario, nearby unmitigated zones, recent structure and the exact trigger still needed. Never imply a trade is available when it is not.',
    'If lower-timeframe and higher-timeframe direction conflict, explain both; do not erase the lower-timeframe setup.',
    'Do not tell the user to buy or sell, do not predict certainty, and do not provide financial advice.',
    'Be comprehensive but concise (roughly 500-800 words). Use readable headings and bullet points.',
    'Use only the compact evidence supplied below. Do not ask for or assume missing context.',
    'ENGINE EVIDENCE JSON:',
    evidenceJson,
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
    // Reasoning tokens share Nemotron's max_tokens budget. Deep Analysis needs
    // the final evidence-based explanation, not a hidden reasoning trace.
    timeoutMs: 120_000,
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    chatTemplateKwargs: { enable_thinking: false },
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 1, topP: 0.95, maxOutputTokens: 4_096 },
  });
  const explanation = generated.text.trim();
  if (explanation.length < 80) {
    throw new Error('NVIDIA NIM returned an incomplete deep-analysis explanation.');
  }
  deepExplanationCache.set(cacheKey, explanation.slice(0, 12_000));
  return deepExplanationCache.get(cacheKey)!;
}

export async function generateLlmExplanation(
  result: EngineOutput,
  symbol: string,
  timeframe: string,
): Promise<string | null> {
  if (!env.nvidiaApiKeys.some(Boolean)) return null;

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
