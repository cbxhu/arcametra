import type { AnalyzeSuccessResponse, EngineOutput, MarketOverviewResponse, MultiTfSetupFlow } from './api.js';

type EngineOutputWithNews = EngineOutput & {
  news?: MarketOverviewResponse['news'];
};

function confidenceLabel(value: number | undefined): MarketOverviewResponse['confidence'] {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value >= 75) return 'high';
  if (value >= 45) return 'medium';
  return 'low';
}

function validNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Convert the actual /api/analyze engine response into the view model used by
 * TradeIdeaCard and MarketChart. Never cast EngineOutput to MarketOverviewResponse:
 * they are different contracts.
 */
export function toDeepAnalysisOverview(
  response: AnalyzeSuccessResponse,
  fallbackMarket: string,
): MarketOverviewResponse {
  const output = response.analysis?.result_json as EngineOutputWithNews | undefined;
  if (!output || !Array.isArray(output.setups) || !Array.isArray(output.levels)) {
    throw new Error('Deep analysis returned an incomplete engine result. Please retry.');
  }

  const firstSetup = output.setups.find((setup) =>
    setup &&
    (setup.direction === 'long' || setup.direction === 'short') &&
    validNumber(setup.entry) &&
    validNumber(setup.stop) &&
    Array.isArray(setup.targets) &&
    setup.targets.every(validNumber) &&
    validNumber(setup.rr),
  );

  // The top-down flow is currently generated from 15m candles. It may only
  // be used as a fallback when the requested analysis is also 15m; otherwise
  // it would leak a 15m trade plan into a 1m/1h/4h view with no native setup.
  const candidateFlow: MultiTfSetupFlow | null = response.multiTf?.liquidity?.setupFlow ?? null;
  const flow = candidateFlow?.timeframe === response.analysis.timeframe ? candidateFlow : null;
  const setup = firstSetup ?? (
    flow &&
    (flow.direction === 'long' || flow.direction === 'short') &&
    validNumber(flow.entry) &&
    validNumber(flow.stop) &&
    validNumber(flow.target) &&
    validNumber(flow.rr)
      ? {
          direction: flow.direction,
          entry: flow.entry,
          stop: flow.stop,
          targets: [flow.target],
          rr: flow.rr,
          confidence: flow.confidence,
        }
      : null
  );

  const createdAt = response.analysis?.created_at;
  const updatedAt = typeof createdAt === 'string' && Number.isFinite(new Date(createdAt).getTime())
    ? createdAt
    : new Date().toISOString();
  const trend = output.trend === 'bullish' || output.trend === 'bearish' ? output.trend : 'range';
  const market = response.analysis?.symbol || output.symbol || fallbackMarket;

  const explanation = response.analysis?.explanation?.trim() ||
    (setup
      ? `${trend === 'range' ? 'Ranging' : trend === 'bullish' ? 'Bullish' : 'Bearish'} structure with a ${setup.direction} scenario. Entry: ${setup.entry}; stop: ${setup.stop}; risk/reward: ${setup.rr.toFixed(2)}.`
      : `${market} is currently ${trend === 'range' ? 'ranging' : trend}. No valid entry setup was returned by the engine.`);

  return {
    market,
    direction: setup ? (setup.direction === 'long' ? 'buy' : 'sell') : null,
    entry: setup?.entry ?? null,
    stop: setup?.stop ?? null,
    targets: setup?.targets.filter(validNumber) ?? [],
    rr: setup?.rr ?? null,
    confidence: confidenceLabel(setup?.confidence),
    bias: trend,
    explanation,
    updatedAt,
    dataStatus: 'ok',
    candleAgeMinutes: null,
    news: output.news,
  };
}
