import { env } from '../config/env.js';
import type { EngineOutput } from '../engine/ictSmc.js';

const GEMINI_TIMEOUT_MS = 8_000;
const MAX_EXPLANATION_CHARS = 900;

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

export async function generateGeminiExplanation(
  result: EngineOutput,
  symbol: string,
  timeframe: string,
): Promise<string | null> {
  if (!env.geminiApiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const model = encodeURIComponent(env.geminiModel);
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
        }),
      },
    );
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim();
    return text ? text.slice(0, MAX_EXPLANATION_CHARS) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
