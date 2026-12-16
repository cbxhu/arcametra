import type { AnalyzeSuccessResponse, MarketOverviewResponse } from './api.js';

/**
 * Convert the persisted ICT/SMC EngineOutput returned by POST /api/analyze
 * into the overview model consumed by the Deep Analysis page cards.
 *
 * The two models are intentionally different: EngineOutput contains setups[],
 * not top-level direction/entry/targets fields.
 */
export function toDeepAnalysisOverview(
  response: AnalyzeSuccessResponse,
): MarketOverviewResponse | null {
  const engine = response.analysis?.result_json;
  if (!engine || typeof engine !== 'object') return null;

  const setups = Array.isArray(engine.setups) ? engine.setups : [];
  const setup = setups.find((candidate) =>
    candidate &&
    (candidate.direction === 'long' || candidate.direction === 'short') &&
    Number.isFinite(candidate.entry) &&
    Number.isFinite(candidate.stop),
  );

  const rawConfidence = setup?.confidence;
  const confidence: MarketOverviewResponse['confidence'] =
    typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
      ? rawConfidence >= 70 ? 'high' : rawConfidence >= 40 ? 'medium' : 'low'
      : null;

  const targets = Array.isArray(setup?.targets)
    ? setup.targets.filter((target): target is number => Number.isFinite(target))
    : [];

  return {
    market: response.analysis.symbol || engine.symbol,
    direction: setup ? (setup.direction === 'long' ? 'buy' : 'sell') : null,
    entry: setup?.entry ?? null,
    stop: setup?.stop ?? null,
    targets,
    rr: typeof setup?.rr === 'number' && Number.isFinite(setup.rr) ? setup.rr : null,
    confidence,
    bias: engine.trend === 'bullish' || engine.trend === 'bearish' ? engine.trend : 'range',
    explanation: response.analysis.explanation ?? '',
    updatedAt: response.analysis.created_at ?? '',
    dataStatus: 'ok',
    candleAgeMinutes: null,
    news: response.news ? {
      state: response.news.state,
      blocked: response.news.blocked,
      eventTitle: response.news.eventTitle ?? null,
      minutesUntil: response.news.minutesUntil ?? null,
    } : undefined,
  };
}
