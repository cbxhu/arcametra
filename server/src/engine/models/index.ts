/**
 * Entry Models Index
 *
 * Exports all ICT/SMC entry model state machines.
 * Each model implements the same interface for unified handling.
 */

export * from './ict2022.js';
export * from './silverBullet.js';
export * from './unicorn.js';
export * from './turtleSoup.js';

import type {
  SetupStateMachine,
  CoreCandle,
  CoreMarker,
  LiquidityPool,
  TopDownLiquidity,
  EngineConfig,
} from '../core.js';
import type {
  Ict2022State,
  SilverBulletState,
  UnicornState,
  TurtleSoupState,
} from './index.js';
import {
  createIct2022State,
  advanceIct2022,
  getIct2022StageLabel,
  getIct2022StageProgress,
} from './ict2022.js';
import {
  createSilverBulletState,
  advanceSilverBullet,
  getSilverBulletStageLabel,
  getSilverBulletStageProgress,
} from './silverBullet.js';
import {
  createUnicornState,
  advanceUnicorn,
  getUnicornStageLabel,
  getUnicornStageProgress,
} from './unicorn.js';
import {
  createTurtleSoupState,
  advanceTurtleSoup,
  getTurtleSoupStageLabel,
  getTurtleSoupStageProgress,
} from './turtleSoup.js';

export type AnySetupState =
  | Ict2022State
  | SilverBulletState
  | UnicornState
  | TurtleSoupState;

export type ModelName = 'ict2022' | 'silver_bullet' | 'unicorn' | 'turtle_soup';

export interface ModelRunner {
  name: ModelName;
  create: (isDST?: boolean) => AnySetupState;
  advance: (
    state: AnySetupState,
    candle: CoreCandle,
    allCandles: CoreCandle[],
    markers: CoreMarker[],
    topDown: TopDownLiquidity | null,
    config: EngineConfig,
  ) => AnySetupState;
  getStageLabel: (stage: SetupStateMachine['stage']) => string;
  getStageProgress: (stage: SetupStateMachine['stage']) => number;
  enabled: boolean; // whether model is enabled (beats baseline)
}

const MODEL_RUNNERS: ModelRunner[] = [
  {
    name: 'ict2022',
    create: createIct2022State,
    advance: advanceIct2022 as ModelRunner['advance'],
    getStageLabel: getIct2022StageLabel,
    getStageProgress: getIct2022StageProgress,
    enabled: true, // Base model always enabled
  },
  {
    name: 'silver_bullet',
    create: (isDST?: boolean) => createSilverBulletState(isDST ?? false),
    advance: advanceSilverBullet as ModelRunner['advance'],
    getStageLabel: getSilverBulletStageLabel,
    getStageProgress: getSilverBulletStageProgress,
    enabled: false, // Disabled until backtester confirms it beats baseline
  },
  {
    name: 'unicorn',
    create: createUnicornState,
    advance: advanceUnicorn as ModelRunner['advance'],
    getStageLabel: getUnicornStageLabel,
    getStageProgress: getUnicornStageProgress,
    enabled: false,
  },
  {
    name: 'turtle_soup',
    create: createTurtleSoupState,
    advance: advanceTurtleSoup as ModelRunner['advance'],
    getStageLabel: getTurtleSoupStageLabel,
    getStageProgress: getTurtleSoupStageProgress,
    enabled: false,
  },
];

export function getModelRunner(name: ModelName): ModelRunner | undefined {
  return MODEL_RUNNERS.find((m) => m.name === name);
}

export function getEnabledModelRunners(): ModelRunner[] {
  return MODEL_RUNNERS.filter((m) => m.enabled);
}

export function getAllModelRunners(): ModelRunner[] {
  return [...MODEL_RUNNERS];
}

export function setModelEnabled(name: ModelName, enabled: boolean): void {
  const runner = MODEL_RUNNERS.find((m) => m.name === name);
  if (runner) runner.enabled = enabled;
}

/** Run all enabled models on a new confirmed candle. */
export function runAllModels(
  states: AnySetupState[],
  candle: CoreCandle,
  allCandles: CoreCandle[],
  markers: CoreMarker[],
  topDown: TopDownLiquidity | null,
  config: EngineConfig,
): AnySetupState[] {
  return states.map((state) => {
    const runner = getModelRunner(state.model);
    if (!runner || !runner.enabled) return state;
    return runner.advance(state, candle, allCandles, markers, topDown, config);
  });
}

/** Create initial states for all enabled models. */
export function createAllModelStates(isDST?: boolean): AnySetupState[] {
  return getEnabledModelRunners().map((r) => r.create(isDST));
}