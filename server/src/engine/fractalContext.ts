import type { EngineOutput } from './ictSmc.js';
import type { EngineMarker } from './markers.js';

export type FractalScope = 'internal' | 'external' | 'overlapping' | 'unknown';
export type FractalAlignment = 'aligned' | 'countertrend' | 'neutral';
export type FractalConceptKind = 'structure' | 'order_block' | 'fair_value_gap' | 'liquidity' | 'level' | 'breaker' | 'premium' | 'discount' | 'equilibrium' | 'session_level' | 'internal_trigger' | 'cisd' | 'mss' | 'swing' | 'equal_level' | 'pd_array';

export interface FractalRange {
  high: number;
  low: number;
  equilibrium: number;
}

export interface FractalConcept {
  id: string;
  kind: FractalConceptKind;
  timeframe: string;
  priceHigh: number;
  priceLow: number;
  timestamp: string | null;
  direction: 'long' | 'short' | null;
  status: 'active' | 'mitigated' | 'swept' | 'taken' | 'unknown';
  label: string;
  parentTimeframe: string | null;
  scopeRangeTimeframe: string | null;
  scope: FractalScope;
  alignment: FractalAlignment;
  parentTrend: EngineOutput['trend'] | null;
}

export interface FractalTimeframeContext {
  timeframe: string;
  trend: EngineOutput['trend'];
  dealingRange: FractalRange | null;
  scopeRange: FractalRange | null;
  rangeTimeframe: string | null;
  parentTimeframe: string | null;
  concepts: FractalConcept[];
}

export interface FractalAnalysis {
  primaryTimeframe: string;
  contexts: Record<string, FractalTimeframeContext>;
  concepts: FractalConcept[];
}

const TIMEFRAME_MINUTES: Record<string, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
};

function timeframeRank(timeframe: string): number {
  return TIMEFRAME_MINUTES[timeframe] ?? 0;
}

function getParentTimeframe(timeframe: string, available: string[]): string | null {
  const currentRank = timeframeRank(timeframe);
  return available
    .filter((candidate) => timeframeRank(candidate) > currentRank)
    .sort((a, b) => timeframeRank(a) - timeframeRank(b))[0] ?? null;
}

function getDealingRange(output: EngineOutput): FractalRange | null {
  const highs = output.levels
    .filter((level) => level.type === 'swing_high' || level.type === 'resistance')
    .map((level) => level.price)
    .filter(Number.isFinite);
  const lows = output.levels
    .filter((level) => level.type === 'swing_low' || level.type === 'support')
    .map((level) => level.price)
    .filter(Number.isFinite);

  if (highs.length === 0 || lows.length === 0) return null;
  const high = Math.max(...highs);
  const low = Math.min(...lows);
  if (!(high > low)) return null;
  return { high, low, equilibrium: (high + low) / 2 };
}

function classifyScope(
  priceHigh: number,
  priceLow: number,
  range: FractalRange | null,
): FractalScope {
  if (!range) return 'unknown';
  if (priceLow >= range.low && priceHigh <= range.high) return 'internal';
  if (priceLow > range.high || priceHigh < range.low) return 'external';
  return 'overlapping';
}

function classifyAlignment(
  direction: 'long' | 'short' | null,
  trend: EngineOutput['trend'] | null,
): FractalAlignment {
  if (!direction || !trend || trend === 'range') return 'neutral';
  return (direction === 'long' && trend === 'bullish') ||
    (direction === 'short' && trend === 'bearish')
    ? 'aligned'
    : 'countertrend';
}

/**
 * Relates already-detected ICT concepts to the nearest available higher
 * timeframe. It does not invent signals or force lower-timeframe direction
 * to match higher-timeframe trend; it records the relationship for the
 * decision/explanation layers.
 */
export function buildFractalAnalysis(
  outputs: Map<string, EngineOutput>,
  primaryTimeframe: string,
  markers?: Map<string, EngineMarker[]>,
): FractalAnalysis {
  const available = [...outputs.keys()].sort((a, b) => timeframeRank(a) - timeframeRank(b));
  const contexts: Record<string, FractalTimeframeContext> = {};
  const allConcepts: FractalConcept[] = [];

  for (const timeframe of available) {
    const output = outputs.get(timeframe);
    if (!output) continue;

    const parentTimeframe = getParentTimeframe(timeframe, available);
    const parentOutput = parentTimeframe ? outputs.get(parentTimeframe) ?? null : null;
    const ownRange = getDealingRange(output);
    // Skip higher timeframes without a valid swing range instead of making
    // every concept unknown. The highest timeframe falls back to its own range.
    const higherRange = available
      .filter((candidate) => timeframeRank(candidate) > timeframeRank(timeframe))
      .map((candidate) => ({ timeframe: candidate, range: getDealingRange(outputs.get(candidate)!) }))
      .find((candidate) => candidate.range !== null);
    const classificationRange = higherRange?.range ?? ownRange;
    const classificationRangeTimeframe = higherRange?.timeframe ?? (ownRange ? timeframe : null);
    const concepts: FractalConcept[] = [];

    const add = (
      id: string,
      kind: FractalConceptKind,
      priceHigh: number,
      priceLow: number,
      timestamp: string | null,
      direction: 'long' | 'short' | null,
      status: FractalConcept['status'],
      label: string,
    ) => {
      const concept: FractalConcept = {
        id,
        kind,
        timeframe,
        priceHigh,
        priceLow,
        timestamp,
        direction,
        status,
        label,
        parentTimeframe,
        scopeRangeTimeframe: classificationRangeTimeframe,
        scope: classifyScope(priceHigh, priceLow, classificationRange),
        alignment: classifyAlignment(direction, parentOutput?.trend ?? null),
        parentTrend: parentOutput?.trend ?? null,
      };
      concepts.push(concept);
      allConcepts.push(concept);
    };

    const timeframeMarkers = markers?.get(timeframe);
    if (timeframeMarkers) {
      for (const marker of timeframeMarkers) {
        // Top-down liquidity pools are attached to every chart's marker list;
        // keep each pool on its source timeframe to avoid duplicating it as LTF liquidity.
        if (marker.timeframe !== timeframe) continue;
        const markerKind: FractalConceptKind =
          marker.kind === 'ob' ? 'order_block' :
          marker.kind === 'fvg' ? 'fair_value_gap' :
          marker.kind === 'bos' || marker.kind === 'choch' ? 'structure' :
          marker.kind === 'sweep' || marker.kind.startsWith('liquidity_pool') ? 'liquidity' :
          marker.kind === 'breaker' ? 'breaker' :
          marker.kind === 'premium' ? 'premium' :
          marker.kind === 'discount' ? 'discount' :
          marker.kind === 'equilibrium' ? 'equilibrium' :
          marker.kind === 'session_level' ? 'session_level' :
          marker.kind === 'internal_trigger' ? 'internal_trigger' :
          marker.kind === 'cisd' ? 'cisd' :
          marker.kind === 'mss' ? 'mss' :
          marker.kind === 'swing_high' || marker.kind === 'swing_low' ? 'swing' :
          marker.kind === 'eqh' || marker.kind === 'eql' ? 'equal_level' : 'pd_array';
        const status: FractalConcept['status'] =
          marker.poolStatus === 'swept' ? 'swept' :
          marker.poolStatus === 'taken' ? 'taken' :
          marker.status === 'mitigated' ? 'mitigated' :
          marker.status === 'invalidated' ? 'unknown' : 'active';
        add(
          marker.id, markerKind, marker.priceRange.top, marker.priceRange.bottom,
          marker.timeRange.start, marker.direction === 'neutral' ? null : marker.direction,
          status, marker.reason,
        );
      }
    } else {
      output.structure.forEach((event, index) => add(
        `${timeframe}:structure:${event.ts}:${index}`,
        'structure', event.price, event.price, event.ts, null, 'active', event.type,
      ));

      output.zones.forEach((zone, index) => add(
        `${timeframe}:${zone.type}:${zone.startTs}:${index}`,
        zone.type === 'ob' ? 'order_block' : 'fair_value_gap',
        zone.top, zone.bottom, zone.startTs, zone.direction,
        zone.mitigated ? 'mitigated' : 'active', zone.type.toUpperCase(),
      ));

      output.liquidity.forEach((pool, index) => add(
        `${timeframe}:liquidity:${pool.price}:${index}`,
        'liquidity', pool.price, pool.price, null, null,
        pool.swept ? 'swept' : 'active', pool.swept ? 'Swept liquidity' : 'Liquidity',
      ));

      output.levels.forEach((level, index) => add(
        `${timeframe}:level:${level.type}:${level.price}:${index}`,
        'level', level.price, level.price, null, null, 'unknown', level.type,
      ));
    }

    contexts[timeframe] = {
      timeframe,
      trend: output.trend,
      dealingRange: ownRange,
      scopeRange: classificationRange,
      rangeTimeframe: classificationRangeTimeframe,
      parentTimeframe,
      concepts,
    };
  }

  return { primaryTimeframe, contexts, concepts: allConcepts };
}
