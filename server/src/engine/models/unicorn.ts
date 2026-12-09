/**
 * Unicorn Entry Model (Breaker + FVG)
 *
 * Pre-condition: Breaker level exists on 1H/4H (broken swing that held as S/R)
 * Trigger: Liquidity sweep → MSS → retrace into FVG that OVERLAPS the breaker zone
 * Entry: FVG touch + breaker confluence
 */

import type {
  CoreCandle,
  CoreMarker,
  LiquidityPool,
  TopDownLiquidity,
  SetupStateMachine,
  EngineConfig,
  CoreDirection,
} from '../core.js';
import { checkMinRR, averageTrueRange, type SetupStage } from '../core.js';
import { findEntryZone, getOpposingPool, getSweepExtreme, hasDisplacement, avgVolume } from './utils.js';

export interface UnicornState extends SetupStateMachine {
  model: 'unicorn';
  breakerLevel: { price: number; direction: CoreDirection; ts: number } | null;
  breakerConfirmed: boolean;
  displacementConfirmed: boolean;
  retraceStartTs: number | null;
  entryPrice: number | null;
  stopPrice: number | null;
  targetPrice: number | null;
}

export function createUnicornState(): UnicornState {
  return {
    model: 'unicorn',
    stage: 'idle',
    direction: 'neutral',
    sweptPool: null,
    mssLevel: null,
    entryZone: null,
    triggerCandleTs: null,
    invalidatedReason: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    breakerLevel: null,
    breakerConfirmed: false,
    displacementConfirmed: false,
    retraceStartTs: null,
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
  };
}

export function advanceUnicorn(
  state: UnicornState,
  candle: CoreCandle,
  allCandles: CoreCandle[],
  markers: CoreMarker[],
  topDown: TopDownLiquidity | null,
  config: EngineConfig,
): UnicornState {
  const newState = { ...state, updatedAt: Date.now() };
  const atr = averageTrueRange(allCandles, config.atrPeriod);
  const avgVol = avgVolume(allCandles);

  const invalidate = (reason: string): UnicornState => ({
    ...newState,
    stage: 'invalidated',
    invalidatedReason: reason,
  });

  switch (state.stage) {
    case 'idle': {
      // 1. Detect breaker on 1H/4H (broken structure that held)
      // A breaker is a BOS level that was broken and then price retested it
      const breakerMarkers = markers.filter(
        (m) => m.kind === 'breaker' && m.status === 'tested' && (m.timeframe === '1h' || m.timeframe === '4h'),
      );

      if (breakerMarkers.length > 0) {
        const breaker = breakerMarkers[0]; // Most recent tested breaker
        const direction: CoreDirection = breaker.direction;

        // 2. Wait for liquidity sweep in the breaker direction
        if (topDown) {
          for (const pool of topDown.pools) {
            if (pool.status !== 'swept' || !pool.sweptAt) continue;
            if (pool.sweptAt >= candle.ts) continue;

            const sweepDirection: CoreDirection = pool.source.includes('low') ? 'long' : 'short';
            if (sweepDirection !== direction) continue; // sweep must align with breaker

            // Check HTF alignment
            const htfContext = topDown.contexts.get('4h') ?? topDown.contexts.get('1d');
            if (htfContext && htfContext.bias !== 'limited' && htfContext.bias !== 'range') {
              const aligns = (htfContext.bias === 'bullish' && direction === 'long') ||
                (htfContext.bias === 'bearish' && direction === 'short');
              if (!aligns) continue;
            }

            return {
              ...newState,
              stage: 'swept',
              direction,
              sweptPool: pool,
              breakerLevel: { price: breaker.priceRange.mid, direction, ts: breaker.confirmedAt },
              breakerConfirmed: true,
              displacementConfirmed: false,
              retraceStartTs: null,
            };
          }
        }
      }
      return newState;
    }

    case 'swept': {
      // Look for MSS (CHoCH with displacement) in breaker direction
      if (!state.sweptPool || !state.breakerLevel) return invalidate('state incomplete');

      const choch = markers.find(
        (m) => m.kind === 'choch' && m.direction === state.direction && m.status !== 'invalidated' && m.confirmedAt === candle.ts,
      );

      if (choch) {
        const prevCandle = allCandles[allCandles.length - 2];
        if (prevCandle && hasDisplacement(candle, prevCandle, atr, avgVol)) {
          const eq = topDown?.contexts.get('15m')?.dealingRange?.equilibrium ?? null;
          const entryZone = findEntryZone(markers, state.direction, eq);

          // Verify FVG overlaps breaker zone
          if (entryZone) {
            const overlaps =
              (entryZone.priceRange.top >= state.breakerLevel.price && entryZone.priceRange.bottom <= state.breakerLevel.price) ||
              (state.direction === 'long' && entryZone.priceRange.bottom <= state.breakerLevel.price) ||
              (state.direction === 'short' && entryZone.priceRange.top >= state.breakerLevel.price);

            if (!overlaps) {
              return invalidate('FVG does not overlap breaker');
            }
          }

          return {
            ...newState,
            stage: 'mss',
            mssLevel: { price: choch.priceRange.mid, ts: choch.confirmedAt },
            displacementConfirmed: true,
            entryZone,
            retraceStartTs: candle.ts,
          };
        }
      }
      return newState;
    }

    case 'mss': {
      if (!state.entryZone) {
        const eq = topDown?.contexts.get('15m')?.dealingRange?.equilibrium ?? null;
        const zone = findEntryZone(markers, state.direction, eq);
        if (zone) {
          // Verify overlap with breaker
          if (state.breakerLevel) {
            const overlaps =
              (zone.priceRange.top >= state.breakerLevel.price && zone.priceRange.bottom <= state.breakerLevel.price) ||
              (state.direction === 'long' && zone.priceRange.bottom <= state.breakerLevel.price) ||
              (state.direction === 'short' && zone.priceRange.top >= state.breakerLevel.price);
            if (!overlaps) return invalidate('No overlapping FVG/OB with breaker');
          }
          return { ...newState, entryZone: zone };
        }
        return newState;
      }

      const zone = state.entryZone;
      const touched = state.direction === 'long'
        ? candle.low <= zone.priceRange.top && candle.low >= zone.priceRange.bottom
        : candle.high >= zone.priceRange.bottom && candle.high <= zone.priceRange.top;

      if (touched) {
        return { ...newState, stage: 'zone_touched' };
      }

      const mssPrice = state.mssLevel?.price ?? 0;
      const tooFar = state.direction === 'long'
        ? candle.close < mssPrice * 0.99
        : candle.close > mssPrice * 1.01;
      if (tooFar) return invalidate('Retrace failed');
      return newState;
    }

    case 'zone_touched': {
      if (!state.entryZone) return invalidate('Entry zone lost');

      const zone = state.entryZone;
      const inside = candle.close >= zone.priceRange.bottom && candle.close <= zone.priceRange.top;

      if (inside) {
        const entry = candle.close;
        const sweepExtreme = state.sweptPool ? getSweepExtreme(allCandles, state.sweptPool, state.direction) : null;
        const stop = state.direction === 'long'
          ? Math.min(state.mssLevel?.price ?? entry, sweepExtreme ?? entry, zone.priceRange.bottom, state.breakerLevel?.price ?? entry)
          : Math.max(state.mssLevel?.price ?? entry, sweepExtreme ?? entry, zone.priceRange.top, state.breakerLevel?.price ?? entry);

        const targetPool = topDown ? getOpposingPool(topDown.pools, state.direction, entry) : null;
        const target = targetPool?.price ?? (state.direction === 'long' ? entry * 1.02 : entry * 0.98);

        if (!checkMinRR(entry, stop, target, state.direction)) {
          return invalidate('Min 1:2 R:R not met');
        }

        return {
          ...newState,
          stage: 'triggered',
          triggerCandleTs: candle.ts,
          entryPrice: entry,
          stopPrice: stop,
          targetPrice: target,
        };
      }

      const zoneMarker = markers.find((m) =>
        (m.kind === 'fvg' || m.kind === 'ob') &&
        m.priceRange.top === zone.priceRange.top &&
        m.priceRange.bottom === zone.priceRange.bottom &&
        m.status === 'mitigated',
      );
      if (zoneMarker) return invalidate('Zone mitigated before trigger');

      return newState;
    }

    case 'triggered': {
      if (state.stopPrice === null || state.targetPrice === null || state.entryPrice === null) {
        return invalidate('Triggered state incomplete');
      }

      const stopHit = state.direction === 'long'
        ? candle.low <= state.stopPrice
        : candle.high >= state.stopPrice;
      const targetHit = state.direction === 'long'
        ? candle.high >= state.targetPrice
        : candle.low <= state.targetPrice;

      if (stopHit) return invalidate('Stop loss hit');
      if (targetHit) return invalidate('Take profit hit');

      return newState;
    }

    case 'invalidated':
      return newState;
    default:
      return newState;
  }
}

export function getUnicornStageLabel(stage: SetupStage): string {
  const labels: Record<SetupStage, string> = {
    idle: 'Waiting for breaker',
    swept: 'Sweep confirmed',
    mss: 'MSS confirmed',
    awaiting_retrace: 'Awaiting retrace',
    zone_touched: 'Zone touched',
    triggered: 'Setup triggered',
    invalidated: 'Invalidated',
  };
  return labels[stage];
}

export function getUnicornStageProgress(stage: SetupStage): number {
  const progress: Record<SetupStage, number> = {
    idle: 0,
    swept: 1,
    mss: 2,
    awaiting_retrace: 3,
    zone_touched: 3,
    triggered: 4,
    invalidated: 0,
  };
  return progress[stage];
}