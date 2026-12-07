import { useCallback, useEffect, useRef, useState } from 'react';
import type { CandleItem, EngineOutput } from '../lib/api';
import { LocalExplanation } from './LocalExplanation';
import {
  createChart,
  CandlestickSeries,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type Time,
  ColorType,
  CrosshairMode,
  LineStyle,
  type LineWidth,
} from 'lightweight-charts';

interface AnalysisChartProps {
  symbol: string;
  timeframe: string;
  candles: CandleItem[];
  engineOutput: EngineOutput | null;
  serverExplanation?: string | null;
  loading: boolean;
  cached: boolean;
  delayed: boolean;
  feedStatus?: 'connecting' | 'live' | 'delayed' | 'error';
  error: string | null;
  onRefresh: () => void;
  onTimeframeChange?: (timeframe: string) => void;
}

const TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;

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

export function AnalysisChart({
  symbol,
  timeframe,
  candles,
  engineOutput,
  serverExplanation,
  loading,
  cached,
  delayed,
  feedStatus = 'connecting',
  error,
  onRefresh,
  onTimeframeChange,
}: AnalysisChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);

  const hasCandles = candles.length > 0;
  const trend = engineOutput?.trend ?? 'range';
  const hasAnalysis = engineOutput !== null;
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  // ---- Fullscreen ----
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

  // ---- Chart init, data, overlays ----
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;

    let chart = chartRef.current;
    if (!chart) {
      chart = createChart(el, {
        layout: {
          background: { type: ColorType.Solid, color: '#000000' },
          textColor: '#e5e7eb',
          fontSize: 11,
          fontFamily: 'Inter, system-ui, sans-serif',
        },
        width: el.clientWidth || 600,
        height: el.clientHeight || 400,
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
        },
        rightPriceScale: {
          borderColor: '#2d3748',
          scaleMargins: { top: 0.15, bottom: 0.15 },
        },
        leftPriceScale: {
          borderColor: '#2d3748',
          scaleMargins: { top: 0.15, bottom: 0.15 },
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
    }

    const series = seriesRef.current!;

    // Auto-resize to container (no black side bars)
    chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });

    // Set candlestick data (empty array clears the chart on timeframe switch)
    series.setData(
      candles.map((c) => ({
        time: candleTime(c.ts) as unknown as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    // Rebuild engine overlays as price lines
    priceLinesRef.current.forEach((pl) => series.removePriceLine(pl));
    priceLinesRef.current = [];

    if (engineOutput) {
      // Zones: FVG as solid boxes (top/bottom edges), OB as dashed boxes
      engineOutput.zones.forEach((zone) => {
        const isFvg = zone.type === 'fvg';
        const isBull = zone.direction === 'long';
        const base = isFvg
          ? isBull
            ? '#22c55e'
            : '#ef4444'
          : isBull
            ? '#38bdf8'
            : '#fb923c';
        priceLinesRef.current.push(
          addPriceLine(series, zone.top, { color: base, dashed: false }),
          addPriceLine(series, zone.bottom, { color: zone.mitigated ? '#64748b' : base, dashed: zone.mitigated }),
        );
      });

      // Horizontal price levels (PDH/PDL/PWH/PWL, EQ, support, resistance)
      const levelStyle: Record<string, { color: string; dashed: boolean }> = {
        equilibrium: { color: '#a78bfa', dashed: true },
        support: { color: '#38bdf8', dashed: false },
        resistance: { color: '#fb923c', dashed: false },
        pdh: { color: '#60a5fa', dashed: true },
        pdl: { color: '#60a5fa', dashed: true },
        pwh: { color: '#c084fc', dashed: true },
        pwl: { color: '#c084fc', dashed: true },
      };
      engineOutput.levels.forEach((level) => {
        const style = levelStyle[level.type] ?? { color: '#94a3b8', dashed: false };
        priceLinesRef.current.push(
          addPriceLine(series, level.price, {
            color: style.color,
            dashed: style.dashed,
            axisLabel: true,
            title: level.type.toUpperCase(),
          }),
        );
      });

      // Liquidity (equal highs/lows)
      engineOutput.liquidity.forEach((liq) => {
        priceLinesRef.current.push(
          addPriceLine(series, liq.price, {
            color: liq.swept ? '#94a3b8' : '#fbbf24',
            dashed: true,
            axisLabel: true,
            title: liq.swept ? 'SWEPT' : 'LIQ',
          }),
        );
      });

      // Structure: BOS / CHoCH labeled lines
      engineOutput.structure.forEach((ev) => {
        const isChoch = ev.type === 'CHoCH';
        priceLinesRef.current.push(
          addPriceLine(series, ev.price, {
            color: isChoch ? '#f472b6' : '#38bdf8',
            dashed: true,
            axisLabel: true,
            title: ev.type,
          }),
        );
      });

      // Setups: entry / stop / take-profit lines
      engineOutput.setups.forEach((setup) => {
        priceLinesRef.current.push(
          addPriceLine(series, setup.entry, {
            color: '#38bdf8',
            axisLabel: true,
            title: `${setup.direction.toUpperCase()} ENTRY`,
          }),
          addPriceLine(series, setup.stop, {
            color: '#f87171',
            axisLabel: true,
            title: 'SL',
          }),
          ...setup.targets.map((tp, i) =>
            addPriceLine(series, tp, {
              color: '#34d399',
              axisLabel: true,
              title: `TP${setup.targets.length > 1 ? i + 1 : ''}`,
            }),
          ),
        );
      });
    }
  }, [candles, engineOutput, symbol, timeframe, isFullscreen]);

  // Resize observer (auto-resize)
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const update = () => {
      const chart = chartRef.current;
      if (!chart) return;
      chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });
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

  return (
    <div ref={hostRef} className={`status-box ${isFullscreen ? 'fullscreen' : ''}`}>
      <div className="chart-header">
        <div className="chart-title-group">
          <h2 className="section-title">{symbol} · {timeframe}</h2>
          <div className="pill-row">
            {hasAnalysis ? (
              <>
                <span className={trendClass}>Trend: {trend.toUpperCase()}</span>
                <span className="pill">{cached ? 'Cached' : 'Live'}</span>
                {delayed && <span className="pill pill-warn">Delayed data</span>}
                {feedStatus === 'live' && <span className="pill pill-live">● LIVE</span>}
                {feedStatus === 'delayed' && <span className="pill pill-warn">Delayed</span>}
                {feedStatus === 'error' && <span className="pill pill-warn">Feed error</span>}
              </>
            ) : (
              <span className="pill pill-warn">No analysis run yet</span>
            )}
          </div>
        </div>
        <div className="chart-actions">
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
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {exportError && <p className="error-text">{exportError}</p>}

      {/* Timeframe bar (inline buttons above the chart) */}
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

      <div ref={chartWrapRef} className="chart-canvas-wrap">
        {loading && !hasCandles && (
          <div className="loading-overlay">Loading candles…</div>
        )}
        {!loading && !hasCandles && (
          <div className="empty-overlay">
            No candles available yet. Click “Save & Run Analysis” to fetch market data.
          </div>
        )}
      </div>

      {!hasAnalysis ? (
        <p className="muted-sm">
          Click <strong>"Save &amp; Run Analysis"</strong> to generate ICT/SMC analysis (counts
          against your monthly quota).
        </p>
      ) : engineOutput.setups.length > 0 ? (
        <div className="setup-list">
          {engineOutput.setups.map((setup, idx) => (
            <div key={idx} className="setup-card">
              <strong className={setup.direction === 'long' ? 'text-bull' : 'text-bear'}>
                {setup.direction.toUpperCase()} Setup ({setup.rr}R)
              </strong>
              <span className="muted-sm">
                Entry {formatPrice(setup.entry)} · SL {formatPrice(setup.stop)} · TP{' '}
                {setup.targets.map(formatPrice).join(', ')}
              </span>
            </div>
          ))}
        </div>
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
