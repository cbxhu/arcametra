import type { EngineOutput, EngineZone, Direction } from './ictSmc.js';

export interface ProjectedEntryCandidate {
  id: string;
  model: 'fvg' | 'order_block' | 'ote';
  label: string;
  /** Source timeframe of the POI, not the execution timeframe. */
  timeframe: string;
  /** Selected chart timeframe that must independently confirm any execution. */
  executionTimeframe: string;
  /** Projected zones are context only; they are never executable setups. */
  role: 'context_poi';
  direction: Direction;
  status: 'at_price' | 'pending';
  entryZone: { top: number; bottom: number };
  invalidation: number;
  target: number | null;
  distance: number;
  snapshotPrice: number;
  snapshotAt: string;
  snapshotSource: 'live_quote' | 'last_closed_candle';
  priority: 'major' | 'context';
  reasons: string[];
}

const FORWARD_TIMEFRAMES: Record<string, string[]> = {
  '1m': ['5m', '15m', '1h', '4h'],
  '5m': ['15m', '1h', '4h'],
  '15m': ['1h', '4h'],
  '1h': ['4h', '1d'],
  '4h': ['1d'],
  '1d': [],
};

function nearestTarget(output: EngineOutput, direction: Direction, price: number): number | null {
  const levels = output.levels
    .filter((level) => direction === 'long' ? level.price > price : level.price < price)
    .filter((level) => ['swing_high', 'swing_low', 'pdh', 'pdl', 'pwh', 'pwl', 'support', 'resistance'].includes(level.type))
    .map((level) => level.price);
  if (!levels.length) return null;
  return direction === 'long' ? Math.min(...levels) : Math.max(...levels);
}

function classifyZone(zone: EngineZone, price: number): ProjectedEntryCandidate['status'] | null {
  if (price >= zone.bottom && price <= zone.top) return 'at_price';
  if (zone.direction === 'long' && zone.top < price) return 'pending';
  if (zone.direction === 'short' && zone.bottom > price) return 'pending';
  return null;
}

/**
 * Projects only still-unmitigated higher-timeframe POIs relative to the live
 * quote captured for this analysis request. It does not forecast that price
 * will reach a zone and never marks a projected zone as a confirmed trade.
 */
export function scanProjectedEntries(
  timeframes: Map<string, EngineOutput>,
  currentPrice: number,
  selectedTimeframe: string,
  snapshotAt: string,
  snapshotSource: ProjectedEntryCandidate['snapshotSource'] = 'live_quote',
): ProjectedEntryCandidate[] {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return [];
  // FVG/OTE watch zones come from the next execution-context timeframes.
  // Order blocks are deliberately sourced ONLY from 1H and 4H, regardless
  // of the user's selected execution timeframe.
  const forwardTimeframes = FORWARD_TIMEFRAMES[selectedTimeframe] ?? [];
  const sourceTimeframes = [...new Set([...forwardTimeframes, '1h', '4h'])];
  const candidates: ProjectedEntryCandidate[] = [];

  for (const timeframe of sourceTimeframes) {
    const output = timeframes.get(timeframe);
    if (!output) continue;

    for (const zone of output.zones) {
      if (zone.mitigated || (zone.direction !== 'long' && zone.direction !== 'short')) continue;
      const isOrderBlock = zone.type === 'ob';
      if (isOrderBlock && timeframe !== '1h' && timeframe !== '4h') continue;
      if (!isOrderBlock && !forwardTimeframes.includes(timeframe)) continue;
      const status = classifyZone(zone, currentPrice);
      if (!status) continue;
      const entry = (zone.top + zone.bottom) / 2;
      candidates.push({
        id: `${timeframe}:${zone.type}:${zone.direction}:${zone.startTs}`,
        model: zone.type === 'fvg' ? 'fvg' : 'order_block',
        label: zone.type === 'fvg' ? 'Fair Value Gap' : 'Order Block',
        timeframe,
        executionTimeframe: selectedTimeframe,
        role: 'context_poi',
        direction: zone.direction,
        status,
        entryZone: { top: zone.top, bottom: zone.bottom },
        invalidation: zone.direction === 'long' ? zone.bottom : zone.top,
        target: nearestTarget(output, zone.direction, entry),
        distance: Math.abs(currentPrice - entry),
        snapshotPrice: currentPrice,
        snapshotAt,
        snapshotSource,
        priority: isOrderBlock ? 'major' : 'context',
        reasons: [
          isOrderBlock
            ? `${timeframe.toUpperCase()} ${zone.direction === 'long' ? 'bullish' : 'bearish'} order block; higher-timeframe context POI only.`
            : `Unmitigated ${zone.direction === 'long' ? 'bullish' : 'bearish'} ${zone.type.toUpperCase()} on ${timeframe}; context POI only.`,
          `Execution must be independently confirmed on the selected ${selectedTimeframe} timeframe; this POI is not a ${selectedTimeframe} entry.`,
          status === 'at_price'
            ? 'The live quote is inside this zone; lower-timeframe confirmation is still required.'
            : 'The zone is ahead of price in the expected retracement direction; it is a pending scenario, not an active trade.',
        ],
      });
    }

    // Approximate OTE from the most recent visible swing extremes. This is a
    // projected retracement band, not proof of a clean impulse leg.
    const swingHighs = output.levels.filter((level) => level.type === 'swing_high').map((level) => level.price);
    const swingLows = output.levels.filter((level) => level.type === 'swing_low').map((level) => level.price);
    if (swingHighs.length && swingLows.length && output.trend !== 'range') {
      const high = Math.max(...swingHighs);
      const low = Math.min(...swingLows);
      const range = high - low;
      if (Number.isFinite(range) && range > 0) {
        const direction: Direction = output.trend === 'bullish' ? 'long' : 'short';
        const zone = direction === 'long'
          ? { top: high - range * 0.62, bottom: high - range * 0.79 }
          : { top: low + range * 0.79, bottom: low + range * 0.62 };
        const status = classifyZone({ type: 'fvg', ...zone, direction, mitigated: false, startTs: '' }, currentPrice);
        if (status) {
          const entry = (zone.top + zone.bottom) / 2;
          candidates.push({
            id: `${timeframe}:ote:${direction}`,
            model: 'ote',
            label: 'OTE retracement (62–79%)',
            timeframe,
            executionTimeframe: selectedTimeframe,
            role: 'context_poi',
            direction,
            status,
            entryZone: zone,
            invalidation: direction === 'long' ? low : high,
            target: nearestTarget(output, direction, entry),
            distance: Math.abs(currentPrice - entry),
            snapshotPrice: currentPrice,
            snapshotAt,
            snapshotSource,
            priority: 'context',
            reasons: [
              `Projected 62–79% retracement band from recent ${timeframe} swing extremes.`,
              'Impulse-leg quality is not independently confirmed; treat this as a watch zone.',
            ],
          });
        }
      }
    }
  }

  const priorityRank = { major: 0, context: 1 } as const;
  return candidates
    .sort((a, b) => (a.status === b.status
      ? priorityRank[a.priority] - priorityRank[b.priority] || a.distance - b.distance
      : a.status === 'at_price' ? -1 : 1))
    .slice(0, 12);
}
