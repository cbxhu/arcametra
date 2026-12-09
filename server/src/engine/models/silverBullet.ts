/**
 * Silver Bullet Entry Model
 *
 * NY Session specific model (10:00-11:00 ET / 14:00-15:00 UTC standard, 13:00-14:00 UTC DST)
 *
 * Pre-condition: 1H sweep during Asian/London session
 * Trigger: MSS on 15m WITHIN the Silver Bullet window
 * Entry: Retrace to 15m FVG/OB in correct half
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

export interface SilverBulletState extends SetupStateMachine {
  model: 'silver_bullet';
  isDST: boolean;                    // NY DST flag
  windowStartHour: number;           // UTC hour when window opens
  windowEndHour: number;             // UTC hour when window closes
  preSweepConfirmed: boolean;        // 1H sweep happened before window
  displacementConfirmed: boolean;
  retraceStartTs: number | null;
  entryPrice: number | null;
  stopPrice: number | null;
  targetPrice: number | null;
}

export function createSilverBulletState(isDST: boolean = false): SilverBulletState {
  // NY 10:00-11:00 ET = 14:00-15:00 UTC (standard) or 13:00-14:00 UTC (DST)
  return {
    model: 'silver_bullet',
    stage: 'idle',
    direction: 'neutral',
    sweptPool: null,
    mssLevel: null,
    entryZone: null,
    triggerCandleTs: null,
    invalidatedReason: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isDST,
    windowStartHour: isDST ? 13 : 14,
    windowEndHour: isDST ? 14 : 15,
    preSweepConfirmed: false,
    displacementConfirmed: false,
    retraceStartTs: null,
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
  };
}

function inSilverBulletWindow(candle: CoreCandle, startHour: number, endHour: number): boolean {
  const hour = new Date(candle.ts).getUTCHours();
  return hour >= startHour && hour < endHour;
}

export function advanceSilverBullet(
  state: SilverBulletState,
  candle: CoreCandle,
  allCandles: CoreCandle[],
  markers: CoreMarker[],
  topDown: TopDownLiquidity | null,
  config: EngineConfig,
): SilverBulletState {
  const newState = { ...state, updatedAt: Date.now() };
  const atr = averageTrueRange(allCandles, config.atrPeriod);
  const avgVol = avgVolume(allCandles);
  const inWindow = inSilverBulletWindow(candle, state.windowStartHour, state.windowEndHour);

  const invalidate = (reason: string): SilverBulletState => ({
    ...newState,
    stage: 'invalidated',
    invalidatedReason: reason,
  });

  switch (state.stage) {
    case 'idle': {
      // Wait for 1H sweep BEFORE the window opens
      if (!topDown) return newState;

      for (const pool of topDown.pools) {
        if (pool.timeframe !== '1h') continue;
        if (pool.status !== 'swept' || !pool.sweptAt) continue;
        if (pool.sweptAt >= candle.ts) continue; // sweep must be before current candle

        const direction: CoreDirection = pool.source.includes('low') ? 'long' : 'short';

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
          preSweepConfirmed: true,
          displacementConfirmed: false,
          retraceStartTs: null,
        };
      }
      return newState;
    }

    case 'swept': {
      // Wait for Silver Bullet window to open
      if (!inWindow) {
        // If we're past the window without MSS, invalidate
        const hour = new Date(candle.ts).getUTCHours();
        if (hour >= state.windowEndHour) {
          return invalidate('Silver Bullet window closed without MSS');
        }
        return newState;
      }

      // In window - look for MSS (CHoCH with displacement)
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
      return newState;
    }

    case 'mss': {
      // Must still be in window for retrace
      if (!inWindow) return invalidate('Window closed during retrace');

      if (!state.entryZone) {
        const eq = topDown?.contexts.get('15m')?.dealingRange?.equilibrium ?? null;
        const zone = findEntryZone(markers, state.direction, eq);
        if (zone) return { ...newState, entryZone: zone };
        return newState;
      }

      const zone = state.entryZone!;
      const touched = state.direction === 'long'
        ? candle.low <= zone.priceRange.top && candle.low >= zone.priceRange.bottom
        : candle.high >= zone.priceRange.bottom && candle.high <= zone.priceRange.top;

      if (touched) {
        return { ...newState, stage: 'zone_touched' };
      }

      // Price moving against us
      const mssPrice = state.mssLevel?.price ?? 0;
      const tooFar = state.direction === 'long'
        ? candle.close < mssPrice * 0.99
        : candle.close > mssPrice * 1.01;
      if (tooFar) return invalidate('Retrace failed');
      return newState;
    }

    case 'zone_touched': {
      if (!inWindow) return invalidate('Window closed before trigger');

      if (!state.entryZone) return invalidate('Entry zone lost');

      const zone = state.entryZone;
      const inside = candle.close >= zone.priceRange.bottom && candle.close <= zone.priceRange.top;

      if (inside) {
        const entry = candle.close;
        const sweepExtreme = state.sweptPool ? getSweepExtreme(allCandles, state.sweptPool, state.direction) : null;
        const stop = state.direction === 'long'
          ? Math.min(state.mssLevel?.price ?? entry, sweepExtreme ?? entry, zone.priceRange.bottom)
          : Math.max(state.mssLevel?.price ?? entry, sweepExtreme ?? entry, zone.priceRange.top);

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

export function getSilverBulletStageLabel(stage: SetupStage): string {
  const labels: Record<SetupStage, string> = {
    idle: 'Waiting for 1H sweep',
    swept: 'Pre-sweep confirmed',
    mss: 'MSS in window',
    awaiting_retrace: 'Awaiting retrace',
    zone_touched: 'Zone touched',
    triggered: 'Setup triggered',
    invalidated: 'Invalidated',
  };
  return labels[stage];
}

export function getSilverBulletStageProgress(stage: SetupStage): number {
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