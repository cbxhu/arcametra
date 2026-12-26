export type IctV2Direction = 'long' | 'short';
export type IctV2EventKind = 'swing_confirmed' | 'liquidity_sweep' | 'mss_confirmed' | 'entry_triggered' | 'setup_rejected' | 'setup_expired';

export interface IctV2Candle {
  ts: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IctV2Config {
  swingLeftBars: number;
  swingRightBars: number;
  atrPeriod: number;
  displacementBodyRatio: number;
  displacementRangeMedianMultiple: number;
  displacementCloseExtreme: number;
  maxBarsAfterSweep: number;
  maxBarsAfterMss: number;
  minimumRewardRisk: number;
  targetDistanceMinimum: number;
  sweepBufferAtrFraction: number;
}

export const DEFAULT_ICT_V2_CONFIG: Readonly<IctV2Config> = Object.freeze({
  swingLeftBars: 3,
  swingRightBars: 2,
  atrPeriod: 14,
  displacementBodyRatio: 0.6,
  displacementRangeMedianMultiple: 1.1,
  displacementCloseExtreme: 0.2,
  maxBarsAfterSweep: 24,
  maxBarsAfterMss: 16,
  minimumRewardRisk: 2,
  targetDistanceMinimum: 0,
  sweepBufferAtrFraction: 0.02,
});

export interface IctV2Swing {
  kind: 'high' | 'low';
  index: number;
  confirmedIndex: number;
  price: number;
}

export interface IctV2Fvg {
  direction: IctV2Direction;
  top: number;
  bottom: number;
  formedIndex: number;
  formedAt: string;
}

export interface IctV2Event {
  kind: IctV2EventKind;
  index: number;
  timestamp: string;
  direction?: IctV2Direction;
  level?: number;
  detail: string;
}

export interface IctV2Setup {
  model: 'sweep_mss_fvg_retrace';
  direction: IctV2Direction;
  sweepIndex: number;
  mssIndex: number;
  entryIndex: number;
  sweepLevel: number;
  sweepExtreme: number;
  structureLevel: number;
  fvg: IctV2Fvg;
  entry: number;
  stop: number;
  target: number;
  rewardRisk: number;
  targetDistance: number;
  formedAt: string;
  entryAt: string;
}

export interface IctV2ScanResult {
  symbol: string;
  timeframe: string;
  candlesProcessed: number;
  events: IctV2Event[];
  setups: IctV2Setup[];
  warnings: string[];
}
