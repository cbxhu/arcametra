/**
 * Live Engine for Crypto Charts
 *
 * Pure deterministic TypeScript engine that runs in Web Worker to avoid UI jank.
 * Implements top-down liquidity model (1D → 4H → 1H → 15m) and order flow from Binance.
 *
 * - update(state, closedCandle)  -> confirmed marks (never repaint)
 * - preview(state, formingCandle) -> provisional marks (status="provisional", never persisted)
 */

import type {
  CoreCandle,
  CoreMarker,
  CoreDirection,
  HTFContext,
  LiquidityPool,
  EngineConfig,
  TopDownLiquidity,
  EngineState,
  MarkerStatus,
  EngineOutput,
} from './core.js';
import {
  analyzeCore,
  computeHTFContext,
  runTopDownAnalysis,
  extractMarkers,
  updateEngine,
  previewEngine,
  cleanProvisionalMarkers as cleanProvisionalMarkersCore,
  updateTopDown as updateTopDownCore,
  DEFAULT_ENGINE_CONFIG,
  EngineState as CoreEngineState,
} from './core.js';
import type { AnySetupState, ModelRunner, ModelName } from './models/index.js';
import { createAllModelStates, runAllModels } from './models/index.js';

/**
 * Live Engine State - wraps core EngineState with model states
 */
export interface LiveEngineState {
  core: CoreEngineState;
  modelStates: AnySetupState[];
  topDown: TopDownLiquidity | null;
}

/**
 * Live Engine Interface
 */
export interface LiveEngine {
  /**
   * Initialize the engine with initial state
   */
  init(symbol: string, timeframe: string, candles: CoreCandle[], config?: Partial<EngineConfig>): LiveEngineState;

  /**
   * Preview the engine with a forming candle (provisional marks)
   */
  preview(state: LiveEngineState, formingCandle: CoreCandle): LiveEngineState;

  /**
   * Update the engine with a confirmed candle
   */
  update(state: LiveEngineState, closedCandle: CoreCandle): LiveEngineState;

  /**
   * Get confirmed markers for chart rendering
   */
  getConfirmedMarkers(state: LiveEngineState): CoreMarker[];

  /**
   * Get provisional markers for chart rendering
   */
  getProvisionalMarkers(state: LiveEngineState): CoreMarker[];

  /**
   * Get all markers (confirmed + provisional)
   */
  getAllMarkers(state: LiveEngineState): CoreMarker[];

  /**
   * Update top-down liquidity context (from server)
   */
  setTopDown(state: LiveEngineState, topDown: TopDownLiquidity | null): LiveEngineState;

  /**
   * Clean up stale provisional markers
   */
  cleanProvisional(state: LiveEngineState): LiveEngineState;
}

/**
 * Create a live engine instance
 */
export function createLiveEngine(): LiveEngine {
  return {
    init,
    preview,
    update,
    getConfirmedMarkers,
    getProvisionalMarkers,
    getAllMarkers,
    setTopDown,
    cleanProvisional,
  };
}

/**
 * Initialize the engine state with historical candles.
 * Runs core analysis once and extracts confirmed markers.
 */
function init(
  symbol: string,
  timeframe: string,
  candles: CoreCandle[],
  config?: Partial<EngineConfig>,
): LiveEngineState {
  const mergedConfig = { ...DEFAULT_ENGINE_CONFIG, ...config };
  const state = updateEngine(
    {
      symbol,
      timeframe,
      candles: [],
      formingCandle: null,
      lastUpdateMs: Date.now(),
      confirmedMarkers: [],
      provisionalMarkers: [],
      topDown: null,
      config: mergedConfig,
    },
    candles[candles.length - 1] ?? candles[0] ?? { ts: Date.now(), open: 0, high: 0, low: 0, close: 0, volume: 0 },
  );
  // Re-run with all candles to get proper initial state
  const fullState = {
    ...state,
    candles,
    lastUpdateMs: Date.now(),
  };
  const output = analyzeCore(symbol, timeframe, candles, mergedConfig);
  const confirmedMarkers = extractMarkers(
    symbol,
    timeframe,
    output,
    candles,
    8,
    { liquidityPools: [], htfContexts: new Map() },
  );

  return {
    core: {
      ...fullState,
      confirmedMarkers,
      provisionalMarkers: [],
    },
    modelStates: [],
    topDown: null,
  };
}

/**
 * Update with a confirmed candle - recomputes confirmed markers.
 * Provisional markers are cleared.
 */
function update(state: LiveEngineState, closedCandle: CoreCandle): LiveEngineState {
  const newCore = updateEngine(state.core, closedCandle);

  // Advance enabled model state machines
  const newModelStates = runAllModels(
    state.modelStates,
    closedCandle,
    newCore.candles,
    newCore.confirmedMarkers,
    state.topDown,
    newCore.config,
  );

  return {
    core: newCore,
    modelStates: newModelStates,
    topDown: state.topDown,
  };
}

/**
 * Preview with a forming candle - computes provisional markers.
 * These carry status="provisional" and are never persisted.
 */
function preview(state: LiveEngineState, formingCandle: CoreCandle): LiveEngineState {
  const newCore = previewEngine(state.core, formingCandle);
  return {
    core: newCore,
    modelStates: state.modelStates,
    topDown: state.topDown,
  };
}

/**
 * Get confirmed markers from state.
 */
function getConfirmedMarkers(state: LiveEngineState): CoreMarker[] {
  return state.core.confirmedMarkers;
}

/**
 * Get provisional markers from state.
 */
function getProvisionalMarkers(state: LiveEngineState): CoreMarker[] {
  return state.core.provisionalMarkers;
}

/**
 * Get all markers (confirmed + provisional).
 */
function getAllMarkers(state: LiveEngineState): CoreMarker[] {
  const { confirmedMarkers, provisionalMarkers } = state.core;
  return [...confirmedMarkers, ...provisionalMarkers];
}

/**
 * Update top-down liquidity context and re-extract markers.
 */
function setTopDown(
  state: LiveEngineState,
  topDown: TopDownLiquidity | null,
): LiveEngineState {
  // If null, just clear the context without re-extracting
  if (topDown === null) {
    return { ...state, core: { ...state.core, topDown: null }, topDown: null };
  }
  const newCore = updateTopDownCore(state.core, topDown);
  // Re-extract markers with new pool context
  const candles = newCore.candles;
  if (candles.length > 0) {
    const output = analyzeCore(newCore.symbol, newCore.timeframe, candles, newCore.config);
    const confirmedMarkers = extractMarkers(
      newCore.symbol,
      newCore.timeframe,
      output,
      candles,
      8,
      { liquidityPools: topDown.pools, htfContexts: topDown.contexts },
    );
    newCore.confirmedMarkers = confirmedMarkers;
  }
  return {
    core: newCore,
    modelStates: state.modelStates,
    topDown,
  };
}

/**
 * Clean up stale provisional markers (older than TTL).
 */
function cleanProvisional(state: LiveEngineState): LiveEngineState {
  return {
    ...state,
    core: cleanProvisionalMarkersCore(state.core),
  };
}
