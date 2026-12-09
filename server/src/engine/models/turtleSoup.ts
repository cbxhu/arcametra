/**
 * Turtle Soup Entry Model (Failed Breakout / Fakeout)
 *
 * Pre-condition: Clear swing high/low with liquidity above/below
 * Trigger: Price breaks swing (fakeout) → closes back inside within 3 candles → CHoCH opposite direction
 * Entry: Retrace to 50% of fakeout candle (equilibrium of the trap)
 * Stop: Beyond fakeout extreme
 * TP: Opposing HTF pool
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

export interface TurtleSoupState extends SetupStateMachine {
  model: 'turtle_soup';
  fakeoutCandle: CoreCandle | null;     // The candle that broke the swing
  fakeoutSwing: { price: number; side: 'high' | 'low'; ts: number } | null;
  fakeoutDirection: CoreDirection | null; // Direction of the fakeout
  retraceCount: number;                 // Candles since fakeout close-back-inside
  displacementConfirmed: boolean;
  retraceStartTs: number | null;        // When retrace started
  entryPrice: number | null;
  stopPrice: number | null;
  targetPrice: number | null;
}

export function createTurtleSoupState(): TurtleSoupState {
  return {
    model: 'turtle_soup',
    stage: 'idle',
    direction: 'neutral',
    sweptPool: null,
    mssLevel: null,
    entryZone: null,
    triggerCandleTs: null,
    invalidatedReason: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    fakeoutCandle: null,
    fakeoutSwing: null,
    fakeoutDirection: null,
    retraceCount: 0,
    displacementConfirmed: false,
    retraceStartTs: null,
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
  };
}

export function advanceTurtleSoup(
  state: TurtleSoupState,
  candle: CoreCandle,
  allCandles: CoreCandle[],
  markers: CoreMarker[],
  topDown: TopDownLiquidity | null,
  config: EngineConfig,
): TurtleSoupState {
  const newState = { ...state, updatedAt: Date.now() };
  const atr = averageTrueRange(allCandles, config.atrPeriod);
  const avgVol = avgVolume(allCandles);

  const invalidate = (reason: string): TurtleSoupState => ({
    ...newState,
    stage: 'invalidated',
    invalidatedReason: reason,
  });

  switch (state.stage) {
    case 'idle': {
      // 1. Detect clear swing high/low with liquidity
      if (!topDown) return newState;

      // Look for swing high/low pools that are untouched
      const swingPools = topDown.pools.filter(
        (p) => (p.source === 'swing_high' || p.source === 'swing_low') && p.status === 'untouched' && p.weight > 0,
      );

      if (swingPools.length === 0) return newState;

      // 2. Watch for fakeout: price breaks swing then closes back inside within 3 candles
      // We check the last 4 candles for a fakeout pattern
      if (allCandles.length < 4) return newState;

      for (const pool of swingPools) {
        const swingPrice = pool.price;
        const swingSide = pool.source === 'swing_high' ? 'high' : 'low';

        // Check last 4 candles for fakeout pattern
        for (let i = allCandles.length - 4; i <= allCandles.length - 1; i++) {
          if (i < 0) continue;
          const c = allCandles[i];

          // Fakeout up: high breaks swing high, close back below
          if (swingSide === 'high' && c.high > swingPrice && c.close < swingPrice) {
            const fakeoutDirection: CoreDirection = 'short'; // fakeout up → short
            const prevCandle = i > 0 ? allCandles[i - 1] : null;

            // Check if close-back-inside happened within 3 candles
            let closedInside = false;
            for (let j = i + 1; j <= Math.min(i + 3, allCandles.length - 1); j++) {
              const followUp = allCandles[j];
              if (swingSide === 'high' && followUp.close < swingPrice) {
                closedInside = true;
                break;
              }
            }

            if (!closedInside) continue;

            // Check HTF alignment
            const htfContext = topDown?.contexts.get('1h') ?? topDown?.contexts.get('4h');
            const thisDirection: CoreDirection = 'short'; // fakeout up → short
            if (htfContext && htfContext.bias !== 'limited' && htfContext.bias !== 'range') {
              // short setup needs bearish HTF bias
              if (htfContext.bias !== 'bearish') continue;
            }

            return {
              ...newState,
              stage: 'swept', // Using 'swept' as "fakeout detected"
              direction: thisDirection,
              fakeoutCandle: c,
              fakeoutSwing: { price: swingPrice, side: swingSide, ts: c.ts },
              fakeoutDirection: thisDirection,
              retraceCount: 0,
              displacementConfirmed: false,
            };
          }

          // Fakeout down: low breaks swing low, close back above
          if (swingSide === 'low' && c.low < swingPrice && c.close > swingPrice) {
            const thisDirection: CoreDirection = 'long'; // fakeout down → long
            const prevCandle = i > 0 ? allCandles[i - 1] : null;

            let closedInside = false;
            for (let j = i + 1; j <= Math.min(i + 3, allCandles.length - 1); j++) {
              const followUp = allCandles[j];
              if (swingSide === 'low' && followUp.close > swingPrice) {
                closedInside = true;
                break;
              }
            }

            if (!closedInside) continue;

            const htfContext = topDown?.contexts.get('1h') ?? topDown?.contexts.get('4h');
            if (htfContext && htfContext.bias !== 'limited' && htfContext.bias !== 'range') {
              // long setup needs bullish HTF bias
              if (htfContext.bias !== 'bullish') continue;
            }

            return {
              ...newState,
              stage: 'swept',
              direction: thisDirection,
              fakeoutCandle: c,
              fakeoutSwing: { price: swingPrice, side: swingSide, ts: c.ts },
              fakeoutDirection: thisDirection,
              retraceCount: 0,
              displacementConfirmed: false,
            };
          }
        }
      }
      return newState;
    }

    case 'swept': {
      // Fakeout detected, now wait for CHoCH in opposite direction (MSS)
      if (!state.fakeoutCandle || !state.fakeoutSwing || !state.fakeoutDirection) {
        return invalidate('fakeout data lost');
      }

      // Look for CHoCH in the opposite direction of fakeout
      const choch = markers.find(
        (m) => m.kind === 'choch' && m.direction === state.direction && m.status !== 'invalidated' && m.confirmedAt === candle.ts,
      );

      if (choch) {
        const prevCandle = allCandles[allCandles.length - 2];
        if (prevCandle && hasDisplacement(candle, prevCandle, atr, avgVol)) {
          const eq = topDown?.contexts.get('15m')?.dealingRange?.equilibrium ?? null;
          const entryZone = findEntryZone(markers, state.direction, eq);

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

      // If we're more than 10 candles past fakeout without MSS, invalidate
      if (state.fakeoutCandle && candle.ts - state.fakeoutCandle.ts > 10 * 15 * 60 * 1000) {
        return invalidate('MSS timeout after fakeout');
      }

      return newState;
    }

    case 'mss': {
      if (!state.entryZone) {
        const eq = topDown?.contexts.get('15m')?.dealingRange?.equilibrium ?? null;
        const zone = findEntryZone(markers, state.direction, eq);
        if (zone) return { ...newState, entryZone: zone };
        return newState;
      }

      const zone = state.entryZone;
      const touched = state.direction === 'long'
        ? candle.low <= zone.priceRange.top && candle.low >= zone.priceRange.bottom
        : candle.high >= zone.priceRange.bottom && candle.high <= zone.priceRange.top;

      if (touched) {
        return { ...newState, stage: 'zone_touched' };
      }

      // Entry for Turtle Soup is at 50% of fakeout candle (equilibrium of the trap)
      // This is handled in triggered stage

      const mssPrice = state.mssLevel?.price ?? 0;
      const tooFar = state.direction === 'long'
        ? candle.close < mssPrice * 0.99
        : candle.close > mssPrice * 1.01;
      if (tooFar) return invalidate('Retrace failed');
      return newState;
    }

    case 'zone_touched': {
      if (!state.entryZone || !state.fakeoutCandle) return invalidate('state incomplete');

      const zone = state.entryZone;
      const inside = candle.close >= zone.priceRange.bottom && candle.close <= zone.priceRange.top;

      if (inside) {
        const entry = candle.close;
        const fakeout = state.fakeoutCandle;
        const fakeoutExtreme = state.direction === 'long' ? fakeout.low : fakeout.high;

        // Stop beyond fakeout extreme
        const stop = state.direction === 'long'
          ? Math.min(fakeoutExtreme, zone.priceRange.bottom)
          : Math.max(fakeoutExtreme, zone.priceRange.top);

        // Entry at 50% of fakeout candle (equilibrium of the trap)
        const fakeoutMid = (fakeout.high + fakeout.low) / 2;
        const actualEntry = state.direction === 'long'
          ? Math.max(entry, fakeoutMid) // long: enter at max(current close, fakeout mid)
          : Math.min(entry, fakeoutMid); // short: enter at min(current close, fakeout mid)

        const targetPool = topDown ? getOpposingPool(topDown.pools, state.direction, actualEntry) : null;
        const target = targetPool?.price ?? (state.direction === 'long' ? actualEntry * 1.02 : actualEntry * 0.98);

        if (!checkMinRR(actualEntry, stop, target, state.direction)) {
          return invalidate('Min 1:2 R:R not met');
        }

        return {
          ...newState,
          stage: 'triggered',
          triggerCandleTs: candle.ts,
          entryPrice: actualEntry,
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

export function getTurtleSoupStageLabel(stage: SetupStage): string {
  const labels: Record<SetupStage, string> = {
    idle: 'Waiting for fakeout',
    swept: 'Fakeout detected',
    mss: 'MSS confirmed',
    awaiting_retrace: 'Awaiting retrace',
    zone_touched: 'Zone touched',
    triggered: 'Setup triggered',
    invalidated: 'Invalidated',
  };
  return labels[stage];
}

export function getTurtleSoupStageProgress(stage: SetupStage): number {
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