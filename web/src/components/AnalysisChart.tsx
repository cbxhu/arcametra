import { useCallback, useEffect, useRef, useState } from 'react';
import type { CandleItem, EngineOutput } from '../lib/api';
import { LocalExplanation } from './LocalExplanation';
import { overlayFilter, type OverlayFilterOutput } from '../lib/overlayFilter';
import { getOrderFlowFeed } from '../lib/cryptoFeed';
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type Time,
  ColorType,
  CrosshairMode,
  LineStyle,
  type LineWidth,
} from 'lightweight-charts';

import type { MultiTfResult } from '../lib/api';

interface AnalysisChartProps {
  symbol: string;
  timeframe: string;
  candles: CandleItem[];
  engineOutput: EngineOutput | null;
  multiTf?: MultiTfResult | null;
  serverExplanation?: string | null;
  loading: boolean;
  cached: boolean;
  delayed: boolean;
  feedStatus?: 'connecting' | 'live' | 'delayed' | 'error';
  error: string | null;
  source?: string | null;
  lastError?: string | null;
  livePrice?: { price: number; ts: string; source: string } | null;
  livePriceError?: string | null;
  /** ISO timestamp of the newest candle (from /api/candles lastCandleTime). */
  lastCandleTime?: string | null;
  /** ISO timestamp when data was fetched from provider (from /api/candles fetchedAt). */
  fetchedAt?: string | null;
  /** Whether the market for this symbol is currently open (used for staleness badge). */
  marketOpen?: boolean;
  onRefresh: () => void;
  onTimeframeChange?: (timeframe: string) => void;
  forceResetView?: number;
}

const TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;
const VISIBLE_CANDLES = 100;
const MAX_AXIS_LABELS = 3;

function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 10) return price.toFixed(3);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(6);
}

function candleTime(ts: string): number {
  return Math.floor(Date.parse(ts) / 1000);
}

const TIMEFRAME_MINUTES: Record<string, number> = {
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
};

function formatLocalTime(isoTs: string | null): string {
  if (!isoTs) return '—';
  const d = new Date(isoTs);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function lastCandleAgeMinutes(lastCandleTime: string | null): number | null {
  if (!lastCandleTime) return null;
  const d = new Date(lastCandleTime);
  if (!Number.isFinite(d.getTime())) return null;
  return Math.max(0, (Date.now() - d.getTime()) / 60000);
}

function isDataStale(
  lastCandleTime: string | null,
  timeframe: string,
  marketOpen: boolean,
): boolean {
  if (!lastCandleTime || !marketOpen) return false;
  const age = lastCandleAgeMinutes(lastCandleTime);
  if (age === null) return false;
  const minutesPerCandle = TIMEFRAME_MINUTES[timeframe] ?? 15;
  return age > minutesPerCandle * 2;
}

function formatRR(rr: number): string {
  if (!Number.isFinite(rr)) return '—';
  return rr.toFixed(1);
}

function debugInfo(
  candles: CandleItem[],
  source: string,
  lastError: string | null,
  symbol: string,
  timeframe: string,
  engineOutput?: EngineOutput | null,
): string {
  const base = `debug: symbol=${symbol} tf=${timeframe} source=${source}`;
  if (!candles.length) {
    if (engineOutput) {
      const levels = engineOutput.levels?.length ?? 0;
      const zones = engineOutput.zones?.length ?? 0;
      const liquidity = engineOutput.liquidity?.length ?? 0;
      const structure = engineOutput.structure?.length ?? 0;
      const setups = engineOutput.setups?.length ?? 0;
      return `${base} candles=0 levels=${levels} zones=${zones} liquidity=${liquidity} structure=${structure} setups=${setups} trend=${engineOutput.trend}${lastError ? ' lastError=' + lastError : ''}`;
    }
    return `${base} candles=0${lastError ? ' lastError=' + lastError : ''}`;
  }
  const closes = candles.map((c) => c.close).filter(Number.isFinite);
  const min = closes.length ? Math.min(...closes) : 0;
  const max = closes.length ? Math.max(...closes) : 0;
  return `${base} candles=${candles.length} first=${candles[0].ts} last=${candles[candles.length - 1].ts} min=${min.toFixed(2)} max=${max.toFixed(2)}${lastError ? ' lastError=' + lastError : ''}`;
}

function computeATR(candles: CandleItem[], period = 14): number {
  if (candles.length < 2) return 0;
  let trSum = 0;
  let count = 0;
  const start = Math.max(0, candles.length - period - 1);
  for (let i = start + 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - p.close),
      Math.abs(c.low - p.close),
    );
    trSum += tr;
    count++;
  }
  return count > 0 ? trSum / count : 0;
}

function addPriceLine(
  series: ISeriesApi<'Candlestick', Time>,
  price: number,
  opts: { color: string; title?: string; dashed?: boolean; width?: number; axisLabel?: boolean },
): IPriceLine {
  return series.createPriceLine({
    price,
    color: opts.color,
    lineWidth: (opts.width ?? 1) as LineWidth,
    lineStyle: opts.dashed ? LineStyle.Dashed : LineStyle.Solid,
    axisLabelVisible: opts.axisLabel ?? false,
    title: opts.title ?? '',
  });
}

/** Draw a marker box: top edge + middle line + bottom edge price lines. */
function addBox(
  series: ISeriesApi<'Candlestick', Time>,
  top: number,
  bottom: number,
  mid: number,
  opts: { color: string; dashed?: boolean; width?: number; axisLabel?: boolean; title?: string },
): IPriceLine[] {
  const lines: IPriceLine[] = [];
  lines.push(
    series.createPriceLine({
      price: top,
      color: opts.color,
      lineWidth: (opts.width ?? 1) as LineWidth,
      lineStyle: opts.dashed ? LineStyle.Dashed : LineStyle.Solid,
      axisLabelVisible: opts.axisLabel ?? false,
      title: opts.title ?? '',
    }),
  );
  lines.push(
    series.createPriceLine({
      price: mid,
      color: opts.color,
      lineWidth: 1 as LineWidth,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: false,
      title: opts.title ?? '',
    }),
  );
  lines.push(
    series.createPriceLine({
      price: bottom,
      color: opts.color,
      lineWidth: (opts.width ?? 1) as LineWidth,
      lineStyle: opts.dashed ? LineStyle.Dashed : LineStyle.Solid,
      axisLabelVisible: false,
      title: opts.title ?? '',
    }),
  );
  return lines;
}

// ============================================================================
// Worker Types (mirrored from worker)
// ============================================================================

interface WorkerMarker {
  id: string;
  kind: string;
  timeframe: string;
  direction: 'long' | 'short' | 'neutral';
  priceRange: { top: number; bottom: number; mid: number };
  timeRange: { start: number; end: number | null };
  status: 'fresh' | 'tested' | 'mitigated' | 'invalidated' | 'provisional';
  confirmedAt: number;
  reason: string;
  htfAligned?: boolean;
  htfTrend?: 'bullish' | 'bearish' | 'range';
  poolWeight?: number;
  poolStatus?: 'untouched' | 'swept' | 'taken';
  poolTouches?: number;
  poolSource?: string;
  provisionalAt?: number;
}

interface WorkerSetupState {
  model: string;
  stage: 'idle' | 'swept' | 'mss' | 'awaiting_retrace' | 'zone_touched' | 'triggered' | 'invalidated';
  direction: 'long' | 'short' | 'neutral';
  // ... other fields
  [key: string]: any;
}

interface WorkerStatePayload {
  confirmedMarkers: WorkerMarker[];
  provisionalMarkers: WorkerMarker[];
  setupStates: WorkerSetupState[];
  topDown: any;
  lastUpdateMs: number;
  candlesCount: number;
  lastCandleTs: number | undefined;
}

type WorkerMessage =
  | { type: 'init'; payload: { symbol: string; timeframe: string; candles: { ts: number; open: number; high: number; low: number; close: number; volume: number }[]; config?: any; topDown?: any } }
  | { type: 'update'; payload: { closedCandle: { ts: number; open: number; high: number; low: number; close: number; volume: number } } }
  | { type: 'preview'; payload: { formingCandle: { ts: number; open: number; high: number; low: number; close: number; volume: number } } }
  | { type: 'topDown'; payload: { topDown: any } }
  | { type: 'setConfig'; payload: { config: any } }
  | { type: 'getState' }
  | { type: 'cleanProvisional' };

type WorkerResponse =
  | { type: 'ready' }
  | { type: 'state'; payload: WorkerStatePayload }
  | { type: 'error'; payload: { message: string } };

// ============================================================================
// Hook for Engine Worker
// ============================================================================

function useEngineWorker(
  symbol: string,
  timeframe: string,
  candles: CandleItem[],
  engineOutput: EngineOutput | null,
  topDown: any,
) {
  const workerRef = useRef<Worker | null>(null);
  const [workerState, setWorkerState] = useState<WorkerStatePayload | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const candlesRef = useRef(candles);
  const symbolRef = useRef(symbol);
  const timeframeRef = useRef(timeframe);
  const engineOutputRef = useRef(engineOutput);
  const topDownRef = useRef(topDown);

  candlesRef.current = candles;
  symbolRef.current = symbol;
  timeframeRef.current = timeframe;
  engineOutputRef.current = engineOutput;
  topDownRef.current = topDown;

  // Initialize worker
  useEffect(() => {
    if (typeof Worker === 'undefined') {
      // No worker support, fallback to main thread (handled elsewhere)
      return;
    }

    const worker = new Worker(new URL('../workers/engineWorker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'ready':
          setWorkerReady(true);
          // Send initial data
          const validCandles = candlesRef.current.map(c => ({
            ts: Date.parse(c.ts),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume,
          })).slice(-500);
          worker.postMessage({
            type: 'init',
            payload: {
              symbol: symbolRef.current,
              timeframe: timeframeRef.current,
              candles: validCandles,
              config: { lookback: 500, swingSize: 3, atrPeriod: 14 },
              topDown: topDownRef.current,
            },
          } as WorkerMessage);
          break;
        case 'state':
          setWorkerState(msg.payload);
          break;
        case 'error':
          console.error('Engine worker error:', msg.payload.message);
          break;
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
      setWorkerReady(false);
    };
  }, []);

  // Send updates when candles change (new closed candle)
  useEffect(() => {
    if (!workerReady || !workerRef.current) return;
    if (candlesRef.current.length === 0) return;

    // Find the last closed candle
    const lastCandle = candlesRef.current[candlesRef.current.length - 1];
    if (!lastCandle) return;

    workerRef.current.postMessage({
      type: 'update',
      payload: {
        closedCandle: {
          ts: Date.parse(lastCandle.ts),
          open: lastCandle.open,
          high: lastCandle.high,
          low: lastCandle.low,
          close: lastCandle.close,
          volume: lastCandle.volume,
        },
      },
    } as WorkerMessage);
  }, [candles, workerReady, engineOutput]); // Re-send when engineOutput updates (new confirmed analysis)

  // Send preview updates for forming candle (from live feed)
  // This would be called from the parent when live feed updates
  const previewFormingCandle = useCallback((formingCandle: CandleItem) => {
    if (!workerReady || !workerRef.current) return;
    workerRef.current.postMessage({
      type: 'preview',
      payload: {
        formingCandle: {
          ts: Date.parse(formingCandle.ts),
          open: formingCandle.open,
          high: formingCandle.high,
          low: formingCandle.low,
          close: formingCandle.close,
          volume: formingCandle.volume,
        },
      },
    } as WorkerMessage);
  }, [workerReady]);

  const updateTopDown = useCallback((newTopDown: any) => {
    if (!workerReady || !workerRef.current) return;
    workerRef.current.postMessage({
      type: 'topDown',
      payload: { topDown: newTopDown },
    } as WorkerMessage);
  }, [workerReady]);

  return { workerState, workerReady, previewFormingCandle, updateTopDown };
}

// ============================================================================
// Component
// ============================================================================

export function AnalysisChart({
  symbol,
  timeframe,
  candles,
  engineOutput,
  multiTf,
  serverExplanation,
  loading,
  cached,
  delayed,
  feedStatus = 'connecting',
  error,
  source = null,
  lastError = null,
  livePrice = null,
  livePriceError = null,
  lastCandleTime = null,
  fetchedAt = null,
  marketOpen = false,
  onRefresh,
  onTimeframeChange,
  forceResetView,
}: AnalysisChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [orderFlowData, setOrderFlowData] = useState<{ delta: number; cvd: number; buyVol: number; sellVol: number } | null>(null);
  const [showOrderFlow, setShowOrderFlow] = useState(false);

  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const rangeSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const boxLinesRef = useRef<IPriceLine[]>([]);
  const overlayResultRef = useRef<OverlayFilterOutput | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const prevSymbolRef = useRef(symbol);
  const prevTimeframeRef = useRef(timeframe);
  const visibleCandlesRef = useRef<CandleItem[]>([]);

  // Worker for live engine
  const { workerState, workerReady, previewFormingCandle, updateTopDown } = useEngineWorker(
    symbol,
    timeframe,
    candles,
    engineOutput,
    multiTf?.liquidity, // Top-down liquidity from server
  );

  const hasCandles = candles.length > 0;
  const trend = engineOutput?.trend ?? 'range';
  const hasAnalysis = engineOutput !== null;
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  // Screenshot analysis mode: engineOutput exists but no real candles
  // In this case we render a level ladder instead of candlesticks
  const isScreenshotMode = !hasCandles && hasAnalysis;

  // Confirmed markers: from live engine worker, or server multi-TF as fallback
  const confirmedMarkers: Array<{ kind: string; status: string; priceRange: { top: number; bottom: number; mid: number }; timeframe: string; reason: string }> = [];
  if (workerState?.confirmedMarkers?.length) {
    confirmedMarkers.push(...workerState.confirmedMarkers as any);
  } else if (multiTf?.markers?.[timeframe]) {
    confirmedMarkers.push(...multiTf.markers[timeframe]);
  }

  const MARKER_COLOR: Record<string, { color: string; dashed: boolean }> = {
    swing_high: { color: '#ef4444', dashed: false },
    swing_low: { color: '#22c55e', dashed: false },
    bos: { color: '#38bdf8', dashed: true },
    choch: { color: '#f472b6', dashed: true },
    fvg: { color: '#22c55e', dashed: false },
    ob: { color: '#fb923c', dashed: false },
    breaker: { color: '#a78bfa', dashed: true },
    eqh: { color: '#fbbf24', dashed: true },
    eql: { color: '#fbbf24', dashed: true },
    liquidity_pool: { color: '#fbbf24', dashed: true },
    liquidity_pool_1d: { color: '#ef4444', dashed: true },
    liquidity_pool_4h: { color: '#f59e0b', dashed: true },
    liquidity_pool_1h: { color: '#f97316', dashed: true },
    sweep: { color: '#ef4444', dashed: true },
    session_level: { color: '#60a5fa', dashed: true },
    pd_array: { color: '#c084fc', dashed: true },
    premium: { color: '#ef4444', dashed: true },
    discount: { color: '#22c55e', dashed: true },
    equilibrium: { color: '#a78bfa', dashed: true },
    internal_trigger: { color: '#38bdf8', dashed: true },
  } as const;

  type MarkerStatusWeb = 'fresh' | 'tested' | 'mitigated' | 'invalidated' | 'provisional';

  function markerStyle(kind: string, status: MarkerStatusWeb): { color: string; dashed: boolean } {
    const base = MARKER_COLOR[kind] ?? { color: '#94a3b8', dashed: false };
    if (status === 'mitigated' || status === 'invalidated') {
      return { color: '#64748b', dashed: true };
    }
    return base;
  }

  // Order flow for crypto (BTCUSDT, ETHUSDT only)
  useEffect(() => {
    const isCrypto = ['BTCUSDT', 'ETHUSDT'].includes(symbol);
    if (!isCrypto) {
      setShowOrderFlow(false);
      return;
    }
    setShowOrderFlow(true);

    const feed = getOrderFlowFeed();
    feed.subscribe(symbol, timeframe, {
      onDeltaUpdate: (deltaCandles) => {
        const last = deltaCandles[deltaCandles.length - 1];
        if (last) {
          setOrderFlowData({
            delta: last.delta,
            cvd: last.cvd,
            buyVol: last.buyVolume,
            sellVol: last.sellVolume,
          });
        }
      },
    });

    return () => feed.unsubscribe();
  }, [symbol, timeframe]);

  // Update worker with top-down liquidity from server
  useEffect(() => {
    if (multiTf?.liquidity) {
      updateTopDown(multiTf.liquidity);
    }
  }, [multiTf?.liquidity, updateTopDown]);

  // Fullscreen
  const toggleFullscreen = useCallback(() => {
    const el = hostRef.current;
    if (!el) return;
    if (!isFullscreen) {
      void el.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen().catch(() => {});
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Chart init
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;

    try {
    setChartError(null);

    // Debug logging for screenshot analysis: what the chart actually receives
    const isScreenshotAnalysis = !hasCandles && engineOutput !== null;
    if (isScreenshotAnalysis) {
      const countInvalid = (arr: unknown[] | undefined, field: string) =>
        (arr ?? []).filter((x) => {
          if (!x || typeof x !== 'object') return true;
          const v = (x as Record<string, unknown>)[field];
          return typeof v !== 'number' || !Number.isFinite(v);
        }).length;
      const zones = engineOutput?.zones;
      const badZones = (zones ?? []).filter(
        (z) => !z || !Number.isFinite((z as { top?: number }).top) || !Number.isFinite((z as { bottom?: number }).bottom),
      ).length;
      console.debug('[AnalysisChart] Screenshot analysis mode', {
        hasCandles,
        hasEngineOutput: !!engineOutput,
        trend: engineOutput?.trend,
        levelsCount: engineOutput?.levels?.length,
        zonesCount: engineOutput?.zones?.length,
        liquidityCount: engineOutput?.liquidity?.length,
        structureCount: engineOutput?.structure?.length,
        setupsCount: engineOutput?.setups?.length,
        invalidLevels: countInvalid(engineOutput?.levels as unknown[] | undefined, 'price'),
        invalidZones: badZones,
        invalidLiquidity: countInvalid(engineOutput?.liquidity as unknown[] | undefined, 'price'),
        invalidStructure: countInvalid(engineOutput?.structure as unknown[] | undefined, 'price'),
        invalidSetups: countInvalid(engineOutput?.setups as unknown[] | undefined, 'entry'),
        candlesCount: candles.length,
        candleMin: candles.length ? Math.min(...candles.map((c) => c.low)) : null,
        candleMax: candles.length ? Math.max(...candles.map((c) => c.high)) : null,
      });
    }

    // Ensure container has dimensions before creating chart
    const containerWidth = el.clientWidth || el.getBoundingClientRect().width || window.innerWidth - 32 || 600;
    const containerHeight = el.clientHeight || el.getBoundingClientRect().height || 400;

    if (isScreenshotAnalysis) {
      console.debug('[AnalysisChart] Container dimensions', { containerWidth, containerHeight });
    }

    let chart = chartRef.current;
    if (!chart) {
      chart = createChart(el, {
        layout: {
          background: { type: ColorType.Solid, color: '#000000' },
          textColor: '#e5e7eb',
          fontSize: 11,
          fontFamily: 'Inter, system-ui, sans-serif',
        },
        width: containerWidth,
        height: containerHeight,
        autoSize: false,
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: '#7871f5', width: 1, style: LineStyle.Dashed },
          horzLine: { color: '#7871f5', width: 1, style: LineStyle.Dashed },
        },
        grid: { vertLines: { color: '#2d3748' }, horzLines: { color: '#2d3748' } },
        timeScale: {
          timeVisible: true,
          secondsVisible: false,
          borderColor: '#2d3748',
          rightOffset: 20,
          tickMarkFormatter: (time: Time) => {
            const d = new Date((time as unknown as number) * 1000);
            if (!Number.isFinite(d.getTime())) return '';
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          },
        },
        rightPriceScale: {
          borderColor: '#2d3748',
          scaleMargins: { top: 0.15, bottom: 0.15 },
          autoScale: true,
        },
        leftPriceScale: {
          borderColor: '#2d3748',
          scaleMargins: { top: 0.15, bottom: 0.15 },
          autoScale: true,
        },
        handleScroll: true,
        handleScale: true,
      });
      const series = chart.addSeries(CandlestickSeries, {
        upColor: '#22c55e',
        downColor: '#ef4444',
        wickUpColor: '#22c55e',
        wickDownColor: '#ef4444',
        borderVisible: true,
        borderColor: '#22c55e',
        borderDownColor: '#ef4444',
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      });
      chartRef.current = chart;
      seriesRef.current = series;

      resetViewRef.current = () => {
        const c = chartRef.current;
        const s = seriesRef.current;
        if (!c || !s) return;
        c.priceScale('right').applyOptions({ autoScale: true });
        c.priceScale('left').applyOptions({ autoScale: true });
        c.timeScale().scrollToRealTime();
      };
    }

    const series = seriesRef.current!;
    chart.applyOptions({ width: containerWidth, height: containerHeight });

    const symbolChanged = symbol !== prevSymbolRef.current;
    const timeframeChanged = timeframe !== prevTimeframeRef.current;
    prevSymbolRef.current = symbol;
    prevTimeframeRef.current = timeframe;

    // Screenshot mode: render level ladder instead of candlesticks
    if (isScreenshotMode && engineOutput) {
      // Clear old overlays
      [...priceLinesRef.current, ...boxLinesRef.current].forEach((pl) => series.removePriceLine(pl));
      priceLinesRef.current = [];
      boxLinesRef.current = [];

      // Clear candlestick data
      series.setData([]);

      // Hide time scale for screenshot mode (no real time data)
      chart.applyOptions({
        timeScale: {
          visible: false,
        },
      });

      // Compute price range from engine output levels/zones (null-safe)
      const allPrices: number[] = [];
      engineOutput.levels?.forEach((l) => {
        if (l && Number.isFinite(l.price)) allPrices.push(l.price);
      });
      engineOutput.zones?.forEach((z) => {
        if (!z) return;
        if (Number.isFinite(z.top)) allPrices.push(z.top);
        if (Number.isFinite(z.bottom)) allPrices.push(z.bottom);
      });
      engineOutput.liquidity?.forEach((l) => {
        if (l && Number.isFinite(l.price)) allPrices.push(l.price);
      });
      engineOutput.structure?.forEach((s) => {
        if (s && Number.isFinite(s.price)) allPrices.push(s.price);
      });
      engineOutput.setups?.forEach((s) => {
        if (!s) return;
        if (Number.isFinite(s.entry)) allPrices.push(s.entry);
        if (Number.isFinite(s.stop)) allPrices.push(s.stop);
        if (Array.isArray(s.targets)) {
          s.targets.forEach((t) => Number.isFinite(t) && allPrices.push(t));
        }
      });

      // Clean up previous range series
      if (rangeSeriesRef.current) {
        chart.removeSeries(rangeSeriesRef.current);
        rangeSeriesRef.current = null;
      }

      // Create an invisible line series to force the price scale range
      if (allPrices.length > 0) {
        const minPrice = Math.min(...allPrices);
        const maxPrice = Math.max(...allPrices);
        const padding = (maxPrice - minPrice) * 0.1 || (maxPrice * 0.02);
        const rangeMin = minPrice - padding;
        const rangeMax = maxPrice + padding;

        const rangeSeries = chart.addSeries(LineSeries, {
          color: 'rgba(0,0,0,0)',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
        });
        // Add two invisible points at min and max to set the scale.
        // Use numeric UTC timestamps — string times must be YYYY-MM-DD in
        // lightweight-charts v5, and bare '0'/'1' throw inside setData.
        rangeSeries.setData([
          { time: 0 as unknown as Time, value: rangeMin },
          { time: 60 as unknown as Time, value: rangeMax },
        ]);
        rangeSeriesRef.current = rangeSeries;
        chart.priceScale('right').applyOptions({ autoScale: false });
      }

      // Render zones as boxes (top + middle + bottom)
      let axisLabelCount = 0;
      const zoneColors: Record<string, string> = {
        supply: '#ef4444',
        demand: '#22c55e',
        fvg: '#38bdf8',
        ob: '#fb923c',
        breaker: '#a78bfa',
        premium: '#ef4444',
        discount: '#22c55e',
        equilibrium: '#a78bfa',
      };

      engineOutput.zones?.forEach((zone) => {
        if (!zone || !Number.isFinite(zone.top) || !Number.isFinite(zone.bottom)) return;
        if (zone.top <= zone.bottom) return; // invalid box, skip
        const mid = (zone.top + zone.bottom) / 2;
        const color = zoneColors[zone.type] ?? '#94a3b8';
        const isAxisLabel = axisLabelCount < MAX_AXIS_LABELS;
        const title = `${zone.type.toUpperCase()} ${zone.type === 'fvg' ? 'FVG' : zone.type} ${zone.mitigated ? '(mitigated)' : ''}`;

        const boxLines = addBox(series, zone.top, zone.bottom, mid, {
          color,
          dashed: zone.mitigated,
          width: zone.mitigated ? 1 : 2,
          axisLabel: isAxisLabel,
          title,
        });
        boxLinesRef.current.push(...boxLines);
        if (isAxisLabel) axisLabelCount++;
      });

      // Render levels as horizontal lines
      const levelStyles: Record<string, { color: string; dashed: boolean }> = {
        support: { color: '#38bdf8', dashed: false },
        resistance: { color: '#fb923c', dashed: false },
        equilibrium: { color: '#a78bfa', dashed: true },
        pdh: { color: '#60a5fa', dashed: true },
        pdl: { color: '#60a5fa', dashed: true },
        pwh: { color: '#c084fc', dashed: true },
        pwl: { color: '#c084fc', dashed: true },
      };

      engineOutput.levels?.forEach((level) => {
        if (!level || !Number.isFinite(level.price)) return;
        const style = levelStyles[level.type] ?? { color: '#94a3b8', dashed: false };
        const isAxisLabel = axisLabelCount < MAX_AXIS_LABELS;
        priceLinesRef.current.push(addPriceLine(series, level.price, {
          color: style.color,
          dashed: style.dashed,
          width: 2,
          axisLabel: isAxisLabel,
          title: level.type.toUpperCase(),
        }));
        if (isAxisLabel) axisLabelCount++;
      });

      // Render liquidity pools
      engineOutput.liquidity?.forEach((liq) => {
        if (!liq || !Number.isFinite(liq.price)) return;
        const isAxisLabel = axisLabelCount < MAX_AXIS_LABELS;
        priceLinesRef.current.push(addPriceLine(series, liq.price, {
          color: liq.swept ? '#94a3b8' : '#fbbf24',
          dashed: true,
          width: 1,
          axisLabel: isAxisLabel,
          title: `LIQUIDITY ${liq.swept ? '(swept)' : ''}`,
        }));
        if (isAxisLabel) axisLabelCount++;
      });

      // Render structure points
      engineOutput.structure?.forEach((struct) => {
        if (!struct || !Number.isFinite(struct.price)) return;
        const isAxisLabel = axisLabelCount < MAX_AXIS_LABELS;
        priceLinesRef.current.push(addPriceLine(series, struct.price, {
          color: struct.type === 'CHoCH' ? '#f472b6' : '#38bdf8',
          dashed: true,
          width: 1,
          axisLabel: isAxisLabel,
          title: struct.type,
        }));
        if (isAxisLabel) axisLabelCount++;
      });

      // Render setup entry/sl/tp
      engineOutput.setups?.forEach((setup) => {
        if (!setup) return;
        const isAxisLabel = axisLabelCount < MAX_AXIS_LABELS;
        const dirLabel = typeof setup.direction === 'string' ? setup.direction.toUpperCase() : 'SETUP';
        if (Number.isFinite(setup.entry)) {
          priceLinesRef.current.push(addPriceLine(series, setup.entry, {
            color: '#38bdf8',
            dashed: false,
            width: 2,
            axisLabel: isAxisLabel,
            title: `${dirLabel} ENTRY`,
          }));
          if (isAxisLabel) axisLabelCount++;
        }
        if (Number.isFinite(setup.stop)) {
          priceLinesRef.current.push(addPriceLine(series, setup.stop, {
            color: '#f87171',
            dashed: false,
            width: 1,
            axisLabel: false,
            title: 'STOP LOSS',
          }));
        }
        if (!Array.isArray(setup.targets)) return;
        setup.targets.forEach((tp, idx) => {
          if (Number.isFinite(tp)) {
            priceLinesRef.current.push(addPriceLine(series, tp, {
              color: '#34d399',
              dashed: false,
              width: 1,
              axisLabel: false,
              title: `TP${idx + 1}`,
            }));
          }
        });
      });

      // Reset view to fit the price range
      resetViewRef.current = () => {
        const c = chartRef.current;
        if (!c) return;
        c.priceScale('right').applyOptions({ autoScale: false });
        c.priceScale('left').applyOptions({ autoScale: false });
      };

      return; // Skip normal candlestick rendering
    }

    // Normal candlestick mode (drop candles with non-finite OHLC or unparseable time)
    const visible = candles
      .filter(
        (c) =>
          c &&
          Number.isFinite(c.open) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close) &&
          Number.isFinite(candleTime(c.ts)),
      )
      .slice(-VISIBLE_CANDLES);
    visibleCandlesRef.current = visible;
    series.setData(
      visible.map((c) => ({
        time: candleTime(c.ts) as unknown as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    if ((symbolChanged || timeframeChanged) && candles.length > 0) {
      chart.priceScale('right').applyOptions({ autoScale: true });
      chart.priceScale('left').applyOptions({ autoScale: true });
      chart.timeScale().scrollToRealTime();
    }

    // Ensure time scale is visible for normal mode
    chart.applyOptions({
      timeScale: {
        visible: true,
      },
    });

    // Clear old overlays and box lines
    [...priceLinesRef.current, ...boxLinesRef.current].forEach((pl) => series.removePriceLine(pl));
    priceLinesRef.current = [];
    boxLinesRef.current = [];

    let overlayResult: OverlayFilterOutput | null = null;
    if (engineOutput && visible.length > 0) {
      const lastPrice = visible[visible.length - 1].close;
      const atr = computeATR(candles);
      overlayResult = overlayFilter({
        engineOutput,
        lastPrice,
        atr,
        layers: { zones: true, structure: true, levels: true, liquidity: true },
        maxItems: 8,
      });
    }

    const renderItem = (item: OverlayFilterOutput['items'][number]) => {
      if (!item || !Number.isFinite(item.price)) return;
      const add = (price: number, opts: Parameters<typeof addPriceLine>[2]) =>
        priceLinesRef.current.push(addPriceLine(series, price, opts));

      if (item.kind === 'zone') {
        const isBull = item.direction === 'long';
        const isFvg = item.subType === 'fvg';
        const base = isFvg
          ? isBull
            ? '#22c55e'
            : '#ef4444'
          : isBull
            ? '#38bdf8'
            : '#fb923c';
        const mitigated = Boolean(item.mitigated);
        const top = item.top ?? item.price;
        const bottom = item.bottom ?? item.price;
        const mid = (top + bottom) / 2;
        if (top !== bottom) {
          // Zone as a box: top edge + middle dotted line + bottom edge
          const boxLines = addBox(series, top, bottom, mid, {
            color: base,
            dashed: mitigated,
            width: mitigated ? 1 : 2,
            axisLabel: item.axisLabel,
            title: `${item.label} (${top.toFixed(2)}–${bottom.toFixed(2)})`,
          });
          boxLinesRef.current.push(...boxLines);
        } else {
          // Single price line for degenerate zone
          add(top, {
            color: base,
            dashed: mitigated,
            axisLabel: item.axisLabel,
            title: `${item.label} ${top.toFixed(2)}`,
          });
        }
        return;
      }

      if (item.kind === 'level') {
        const style: Record<string, { color: string; dashed: boolean }> = {
          equilibrium: { color: '#a78bfa', dashed: true },
          support: { color: '#38bdf8', dashed: false },
          resistance: { color: '#fb923c', dashed: false },
          pdh: { color: '#60a5fa', dashed: true },
          pdl: { color: '#60a5fa', dashed: true },
          pwh: { color: '#c084fc', dashed: true },
          pwl: { color: '#c084fc', dashed: true },
        };
        const s = style[item.subType] ?? { color: '#94a3b8', dashed: false };
        add(item.price, {
          color: s.color,
          dashed: s.dashed,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }

      if (item.kind === 'liquidity') {
        add(item.price, {
          color: Boolean(item.swept) ? '#94a3b8' : '#fbbf24',
          dashed: true,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }

      if (item.kind === 'structure') {
        add(item.price, {
          color: item.subType === 'CHoCH' ? '#f472b6' : '#38bdf8',
          dashed: true,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }

      if (item.kind === 'setup') {
        const color =
          item.subType === 'stop' ? '#f87171' : item.subType === 'tp' ? '#34d399' : '#38bdf8';
        add(item.price, {
          color,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }
    };

    // Render confirmed markers as boxes (top edge + middle line + bottom edge) with arrow indicators
    let axisLabelCount = 0;

    for (const marker of confirmedMarkers) {
      if (!marker || marker.timeframe !== timeframe) continue;
      if (!marker.priceRange || !Number.isFinite(marker.priceRange.mid)) continue;
      const style = markerStyle(marker.kind, marker.status as MarkerStatusWeb);
      const isAxisLabel = axisLabelCount < MAX_AXIS_LABELS;
      const { top, bottom, mid } = marker.priceRange;
      const dir = (marker as any).direction ?? 'neutral';
      const arrowChar = dir === 'long' ? '▲' : dir === 'short' ? '▼' : '–';
      const title = `${arrowChar} ${marker.reason} (${marker.kind})`;

      if (top !== bottom) {
        // Box: top edge + middle dotted line + bottom edge
        const boxLines = addBox(series, top, bottom, mid, {
          color: style.color,
          dashed: style.dashed,
          width: 1,
          axisLabel: isAxisLabel,
          title,
        });
        boxLinesRef.current.push(...boxLines);
        if (isAxisLabel) axisLabelCount++;
      } else {
        // Single price: solid line with arrow in title
        priceLinesRef.current.push(addPriceLine(series, mid, {
          color: style.color,
          dashed: style.dashed,
          width: 1,
          axisLabel: isAxisLabel,
          title,
        }));
        if (isAxisLabel) axisLabelCount++;
      }
    }

    if (overlayResult) {
      overlayResult.items.forEach(renderItem);
      overlayResultRef.current = overlayResult;
    }

    // Render worker provisional markers as dashed lines with arrow indicators
    if (workerState?.provisionalMarkers) {
      for (const marker of workerState.provisionalMarkers) {
        if (!marker || marker.timeframe !== timeframe) continue;
        if (!marker.priceRange || !Number.isFinite(marker.priceRange.mid)) continue;
        const color = marker.direction === 'long' ? '#22c55e' : marker.direction === 'short' ? '#ef4444' : '#94a3b8';
        const dir = marker.direction;
        const arrowChar = dir === 'long' ? '▲' : dir === 'short' ? '▼' : '–';
        priceLinesRef.current.push(addPriceLine(series, marker.priceRange.mid, {
          color,
          dashed: true,
          width: 1,
          axisLabel: false,
          title: `${arrowChar} ${marker.reason} (forming)`,
        }));
      }
    }
    } catch (err) {
      // Never let a Lightweight Charts call (bad time, bad price, null entry)
      // crash the whole app — show a readable message instead of a blank page.
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[AnalysisChart] chart effect failed:', err);
      setChartError(msg);
    }
  }, [candles, engineOutput, symbol, timeframe, isFullscreen, workerState]);

  // Reset view on forceResetView change
  useEffect(() => {
    resetViewRef.current?.();
  }, [forceResetView]);

  // Resize observer
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const update = () => {
      const chart = chartRef.current;
      if (!chart) return;
      const containerWidth = el.clientWidth || el.getBoundingClientRect().width || window.innerWidth - 32 || 600;
      const containerHeight = el.clientHeight || el.getBoundingClientRect().height || 400;
      chart.applyOptions({ width: containerWidth, height: containerHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const handleDownloadPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    setExportError(null);
    try {
      const img = chart.takeScreenshot();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height + 46;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create canvas context');
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Not financial advice.', canvas.width / 2, img.height + 30);
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `arcametra-${symbol.toLowerCase()}-${timeframe}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export PNG');
    }
  };

  // Get current setup stage from worker state
  const activeSetup = workerState?.setupStates?.find(
    (s: WorkerSetupState) => s.stage !== 'idle' && s.stage !== 'invalidated',
  );

  return (
    <div ref={hostRef} className={`status-box ${isFullscreen ? 'fullscreen' : ''}`}>
      <div className="chart-header flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
        <div className="chart-title-group flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3 flex-wrap">
          <h2 className="section-title">{symbol} · {timeframe}</h2>
          <div className="pill-row">
            {hasAnalysis ? (
              <>
                <span className={trendClass}>Trend: {trend.toUpperCase()}</span>
                {lastCandleTime && (
                  <>
                    <span className="pill">
                      Last candle {formatLocalTime(lastCandleTime)} ({lastCandleAgeMinutes(lastCandleTime)?.toFixed(0) ?? '—'} min ago)
                    </span>
                    {isDataStale(lastCandleTime, timeframe, marketOpen) && (
                      <span className="pill pill-warn">Data delayed</span>
                    )}
                  </>
                )}
                <span className="pill">{cached ? 'Cached' : 'Live'}</span>
                {livePrice && <span className="pill">● ${formatPrice(livePrice.price)}</span>}
                {delayed && <span className="pill pill-warn">Delayed data</span>}
                {feedStatus === 'live' && <span className="pill pill-live">● LIVE</span>}
                {feedStatus === 'delayed' && <span className="pill pill-warn">Delayed</span>}
                {feedStatus === 'error' && <span className="pill pill-warn">Feed error</span>}
                {livePriceError && <span className="pill pill-warn">Price error</span>}
                {workerReady && <span className="pill pill-info">Worker: Active</span>}
              </>
            ) : (
              <span className="pill pill-warn">No analysis run yet</span>
            )}
          </div>
        </div>
        <div className="chart-actions flex flex-col sm:flex-row items-center sm:items-end gap-2 sm:gap-1 flex-wrap w-full sm:w-auto">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => resetViewRef.current?.()}
            title="Reset zoom and price scale to fit current data"
          >
            Reset view
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleFullscreen}
          >
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDownloadPng}
            disabled={loading || !hasCandles}
          >
            Download analysis
          </button>
          {showOrderFlow && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              title="Order flow (delta/CVD)"
            >
              Δ {orderFlowData?.delta.toFixed(2) ?? '—'} | CVD {orderFlowData?.cvd.toFixed(2) ?? '—'}
            </button>
          )}
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {exportError && <p className="error-text">{exportError}</p>}
      {chartError && (
        <p className="error-text" role="alert">
          Chart failed to render: {chartError}
        </p>
      )}

      {/* Debug line behind ?debug=1 */}
      {(() => {
        try {
          const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
          if (params.get('debug') === '1') {
            const src = source ?? (feedStatus === 'live' ? 'websocket' : feedStatus === 'delayed' ? 'polling' : 'unknown');
            return (
              <p className="debug-text">{debugInfo(visibleCandlesRef.current, src, lastError ?? error ?? null, symbol, timeframe, engineOutput)}</p>
            );
          }
        } catch {
          // ignore
        }
        return null;
      })()}

      {/* Setup Stage Card */}
      {workerReady && activeSetup && (
        <div className="setup-stage-card">
          <div className="setup-stage-header">
            <span className="setup-model-badge">{activeSetup.model.toUpperCase()}</span>
            <span className="setup-stage-label">{activeSetup.stage.toUpperCase()}</span>
          </div>
          <div className="setup-stage-progress">
            <div
              className="setup-stage-bar"
              style={{ width: `${((getStageProgress(activeSetup.stage) / 4) * 100)}%` }}
            />
            <span className="setup-stage-steps">{getStageProgress(activeSetup.stage)}/4</span>
          </div>
          <div className="setup-stage-details">
            {activeSetup.direction !== 'neutral' && (
              <span className={`setup-dir ${activeSetup.direction}`}>{activeSetup.direction.toUpperCase()}</span>
            )}
            {activeSetup.entryPrice && <span>Entry: {formatPrice(activeSetup.entryPrice)}</span>}
            {activeSetup.stopPrice && <span>SL: {formatPrice(activeSetup.stopPrice)}</span>}
            {activeSetup.targetPrice && <span>TP: {formatPrice(activeSetup.targetPrice)}</span>}
            {activeSetup.sweptPool && Number.isFinite(activeSetup.sweptPool.price) && (
              <span>Swept: {Number(activeSetup.sweptPool.price).toFixed(2)} ({String(activeSetup.sweptPool.timeframe ?? '')})</span>
            )}
          </div>
        </div>
      )}

      {/* Timeframe bar */}
      {onTimeframeChange && (
        <div className="timeframe-bar">
          <span className="muted-sm">Timeframe</span>
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              className={`btn btn-sm ${timeframe === tf ? 'btn-active' : ''}`}
              onClick={() => onTimeframeChange(tf)}
              disabled={loading}
            >
              {tf}
            </button>
          ))}
        </div>
      )}

      {/* Overlay chips */}
      {hasAnalysis && overlayResultRef.current && (
        <div className="overlay-chips">
          <span className="muted-sm">Overlays</span>
          {[
            { kind: 'zone', label: 'Zones', color: '#38bdf8' },
            { kind: 'level', label: 'Levels', color: '#a78bfa' },
            { kind: 'liquidity', label: 'Liquidity', color: '#fbbf24' },
            { kind: 'structure', label: 'Structure', color: '#f472b6' },
            { kind: 'setup', label: 'Setup', color: '#34d399' },
          ].map((chip) => {
            const count = overlayResultRef.current!.items.filter(
              (i) => i.kind === chip.kind,
            ).length;
            return count > 0 ? (
              <span
                key={chip.kind}
                className="chip chip-outline"
                style={{ borderColor: chip.color, color: chip.color }}
              >
                {chip.label} {count}
              </span>
            ) : null;
          })}
        </div>
      )}

      {/* Marker label legend */}
      {hasAnalysis && confirmedMarkers.length > 0 && (
        <div className="marker-legend">
          <span className="muted-sm">Markers</span>
          {confirmedMarkers
            .filter((m) => m.timeframe === timeframe)
            .slice(0, 8)
            .filter((m) => m && m.priceRange && Number.isFinite(m.priceRange.mid))
            .map((marker) => {
              const style = markerStyle(marker.kind, marker.status as MarkerStatusWeb);
              return (
                <span
                  key={marker.reason + marker.priceRange.mid}
                  className="chip chip-outline"
                  style={{
                    borderColor: style.color,
                    color: style.color,
                    background: style.color + '15',
                  }}
                  title={marker.reason}
                >
                  {marker.kind.replace('_', ' ').toUpperCase()}
                </span>
              );
            })}
        </div>
      )}

      <div ref={chartWrapRef} className="chart-canvas-wrap">
        {loading && !hasCandles && !isScreenshotMode && (
          <div className="loading-overlay">Loading candles…</div>
        )}
        {!loading && !hasCandles && !isScreenshotMode && (
          <div className="empty-overlay">
            No candles available yet. Click "Save & Run Analysis" to fetch market data.
          </div>
        )}
      </div>

      {!hasAnalysis ? (
        <p className="muted-sm">
          Click <strong>"Save &amp; Run Analysis"</strong> to generate ICT/SMC analysis (counts
          against your monthly quota).
        </p>
      ) : Array.isArray(engineOutput.setups) && engineOutput.setups.length > 0 ? (
        <>
          {overlayResultRef.current?.entrySetup && (
            <div className="setup-callout">
              <span className="chip chip-outline" style={{ borderColor: '#38bdf8', color: '#38bdf8' }}>
                {String(overlayResultRef.current.entrySetup.direction ?? 'setup').toUpperCase()} ENTRY
              </span>
              <span className="muted-sm">
                Entry {formatPrice(overlayResultRef.current.entrySetup.price)} ·{' '}
                {overlayResultRef.current.entrySetup.label}
              </span>
              <p className="why-text">
                Why: rule-based ICT/SMC (sweep → CHoCH → unmitigated FVG/OB in premium/discount →{' '}
                RR ≥ 2). Not financial advice.
              </p>
            </div>
          )}
          <div className="setup-list">
            {(Array.isArray(engineOutput.setups) ? engineOutput.setups : []).map((setup, idx) => (
              <div key={idx} className="setup-card">
                <strong className={setup.direction === 'long' ? 'text-bull' : 'text-bear'}>
                  {String(setup.direction ?? 'setup').toUpperCase()} Setup ({formatRR(setup.rr)}R)
                </strong>
                <span className="muted-sm">
                  Entry {formatPrice(setup.entry)} · SL {formatPrice(setup.stop)} · TP{' '}
                  {(Array.isArray(setup.targets) ? setup.targets : []).map(formatPrice).join(', ')}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="muted-sm">
          No qualified ≥ 2R ICT/SMC setup on the current window. Zones, structure, and liquidity
          levels remain overlaid above.
        </p>
      )}

      {hasAnalysis && (
        <LocalExplanation
          symbol={symbol}
          timeframe={timeframe}
          engineOutput={engineOutput}
          serverExplanation={serverExplanation}
        />
      )}
      <p className="muted-sm">
        Charting by TradingView Lightweight Charts · Not financial advice.
      </p>
    </div>
  );
}

// Stage progress helper
function getStageProgress(stage: WorkerSetupState['stage']): number {
  const progress: Record<WorkerSetupState['stage'], number> = {
    idle: 0,
    swept: 1,
    mss: 2,
    awaiting_retrace: 3,
    zone_touched: 3,
    triggered: 4,
    invalidated: 0,
  };
  return progress[stage] ?? 0;
}