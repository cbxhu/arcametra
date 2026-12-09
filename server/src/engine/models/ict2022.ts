/**
 * ICT 2022 Entry Model (Sweep → MSS → FVG/OB Retrace)
 *
 * State machine stages:
 *   idle → swept → mss → awaiting_retrace → zone_touched → triggered → invalidated
 *
 * Rules:
 * - 1H/4H/1D liquidity pool swept (wicked beyond, closed back inside)
 * - MSS = CHoCH with displacement (body > 1.5×ATR, close in top/bottom 30%, vol > 1.2×avg)
 * - Retrace into unmitigated FVG or OB in discount (long) / premium (short)
 * - Entry: close inside zone (or zone edge if not yet touched)
 * - Stop: beyond sweep extreme
 * - TP: nearest opposing HTF pool
 * - Min 1:2 R:R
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

export interface Ict2022State extends SetupStateMachine {
  model: 'ict2022';
  // Additional ICT 2022 specific fields
  displacementConfirmed: boolean;
  retraceStartTs: number | null;
  entryPrice: number | null;
  stopPrice: number | null;
  targetPrice: number | null;
}

export function createIct2022State(): Ict2022State {
  return {
    model: 'ict2022',
    stage: 'idle',
    direction: 'neutral',
    sweptPool: null,
    mssLevel: null,
    entryZone: null,
    triggerCandleTs: null,
    invalidatedReason: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    displacementConfirmed: false,
    retraceStartTs: null,
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
  };
}

export function advanceIct2022(
  state: Ict2022State,
  candle: CoreCandle,
  allCandles: CoreCandle[],
  markers: CoreMarker[],
  topDown: TopDownLiquidity | null,
  config: EngineConfig,
): Ict2022State {
  const newState = { ...state, updatedAt: Date.now() };
  const atr = averageTrueRange(allCandles, config.atrPeriod);
  const avgVol = avgVolume(allCandles);

  // Helper to invalidate
  const invalidate = (reason: string): Ict2022State => ({
    ...newState,
    stage: 'invalidated',
    invalidatedReason: reason,
  });

  switch (state.stage) {
    case 'idle': {
      // Wait for a liquidity pool sweep (from HTF pools)
      if (!topDown) return newState;

      const currentPrice = candle.close;
      // Check if any HTF pool was just swept on this candle
      for (const pool of topDown.pools) {
        if (pool.status !== 'swept' || !pool.sweptAt) continue;
        if (pool.sweptAt !== candle.ts) continue; // sweep happened on this candle

        // Determine direction from sweep side
        const direction: CoreDirection = pool.source.includes('low') ? 'long' : 'short';

        // Check HTF alignment - sweep should align with HTF bias
        const htfContext = topDown.contexts.get('1h') ?? topDown.contexts.get('4h') ?? topDown.contexts.get('1d');
        if (htfContext && htfContext.bias !== 'limited' && htfContext.bias !== 'range') {
          const aligns = (htfContext.bias === 'bullish' && direction === 'long') ||
            (htfContext.bias === 'bearish' && direction === 'short');
          if (!aligns) continue; // sweep against HTF bias - skip
        }

        return {
          ...newState,
          stage: 'swept',
          direction,
          sweptPool: pool,
          displacementConfirmed: false,
          retraceStartTs: null,
        };
      }
      return newState;
    }

    case 'swept': {
      // Look for MSS (CHoCH with displacement) in the sweep direction
      if (!state.sweptPool) return invalidate('swept pool lost');

      // Find latest CHoCH marker in our direction
      const choch = markers.find(
        (m) => m.kind === 'choch' && m.direction === state.direction && m.status !== 'invalidated',
      );

      if (choch && choch.confirmedAt === candle.ts) {
        // Check displacement on this candle
        const prevCandle = allCandles[allCandles.length - 2];
        if (prevCandle && hasDisplacement(candle, prevCandle, atr, avgVol)) {
          // MSS confirmed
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
      // Sweep candle is getting old - if price moves against us significantly, invalidate
      const sweepPrice = state.sweptPool.price;
      const against = state.direction === 'long'
        ? candle.close < sweepPrice * 0.995
        : candle.close > sweepPrice * 1.005;
      if (against) return invalidate('price moved against sweep');
      return newState;
    }

    case 'mss': {
      // Wait for retrace into entry zone (FVG/OB in discount/premium)
      if (!state.entryZone) {
        // Re-check for entry zone on each candle
        const eq = topDown?.contexts.get('15m')?.dealingRange?.equilibrium ?? null;
        const zone = findEntryZone(markers, state.direction, eq);
        if (zone) {
          return { ...newState, entryZone: zone };
        }
        return newState;
      }

      // Check if price has touched the zone
      const zone = state.entryZone;
      const touched = state.direction === 'long'
        ? candle.low <= zone.priceRange.top && candle.low >= zone.priceRange.bottom
        : candle.high >= zone.priceRange.bottom && candle.high <= zone.priceRange.top;

      if (touched) {
        return {
          ...newState,
          stage: 'zone_touched',
        };
      }

      // If price moves too far against us without touching zone, invalidate
      const mssPrice = state.mssLevel?.price ?? 0;
      const tooFar = state.direction === 'long'
        ? candle.close < mssPrice * 0.99
        : candle.close > mssPrice * 1.01;
      if (tooFar) return invalidate('retrace failed - price moved too far');
      return newState;
    }

    case 'zone_touched': {
      // Price is in zone - wait for trigger (close inside zone)
      if (!state.entryZone) return invalidate('entry zone lost');

      const zone = state.entryZone;
      const inside = candle.close >= zone.priceRange.bottom && candle.close <= zone.priceRange.top;

      if (inside) {
        // Triggered! Compute entry, stop, target
        const entry = candle.close;
        const sweepExtreme = state.sweptPool ? getSweepExtreme(allCandles, state.sweptPool, state.direction) : null;
        const stop = state.direction === 'long'
          ? Math.min(state.mssLevel?.price ?? entry, sweepExtreme ?? entry, zone.priceRange.bottom)
          : Math.max(state.mssLevel?.price ?? entry, sweepExtreme ?? entry, zone.priceRange.top);

        const targetPool = topDown ? getOpposingPool(topDown.pools, state.direction, entry) : null;
        const target = targetPool?.price ?? (state.direction === 'long' ? entry * 1.02 : entry * 0.98);

        // Verify min 1:2 R:R
        if (!checkMinRR(entry, stop, target, state.direction)) {
          return invalidate('min 1:2 R:R not met');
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

      // Zone mitigated before trigger?
      const zoneMarker = markers.find((m) =>
        (m.kind === 'fvg' || m.kind === 'ob') &&
        m.priceRange.top === zone.priceRange.top &&
        m.priceRange.bottom === zone.priceRange.bottom &&
        m.status === 'mitigated',
      );
      if (zoneMarker) return invalidate('zone mitigated before trigger');

      return newState;
    }

    case 'triggered': {
      // Setup is active - monitor for stop or target hit
      if (state.stopPrice === null || state.targetPrice === null || state.entryPrice === null) {
        return invalidate('triggered state incomplete');
      }

      const stopHit = state.direction === 'long'
        ? candle.low <= state.stopPrice
        : candle.high >= state.stopPrice;
      const targetHit = state.direction === 'long'
        ? candle.high >= state.targetPrice
        : candle.low <= state.targetPrice;

      if (stopHit) return invalidate('stop loss hit');
      if (targetHit) return invalidate('take profit hit');

      return newState;
    }

    case 'invalidated':
      return newState; // Terminal state
    default:
      return newState;
  }
}

/** Get human-readable stage description for UI. */
export function getIct2022StageLabel(stage: SetupStage): string {
  const labels: Record<SetupStage, string> = {
    idle: 'Waiting for sweep',
    swept: 'Liquidity swept',
    mss: 'MSS confirmed',
    awaiting_retrace: 'Awaiting retrace',
    zone_touched: 'Zone touched',
    triggered: 'Setup triggered',
    invalidated: 'Invalidated',
  };
  return labels[stage];
}

/** Get stage progress (0-4 for UI card). */
export function getIct2022StageProgress(stage: SetupStage): number {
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