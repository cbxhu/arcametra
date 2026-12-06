import { useEffect, useMemo, useRef, useState } from 'react';
import type { CandleItem, EngineOutput } from '../lib/api';
import {
  DEFAULT_OVERLAYS,
  exportAnalysisPngDataUrl,
  formatPrice,
  renderChartCanvas,
  type OverlayVisibility,
} from '../lib/chartRenderer';

interface AnalysisChartProps {
  symbol: string;
  timeframe: string;
  candles: CandleItem[];
  engineOutput: EngineOutput | null;
  loading: boolean;
  cached: boolean;
  delayed: boolean;
  error: string | null;
  onRefresh: () => void;
}

const WINDOW_OPTIONS = [80, 150, 300] as const;

const OVERLAY_LABELS: { key: keyof OverlayVisibility; label: string }[] = [
  { key: 'zones', label: 'FVG / OB' },
  { key: 'levels', label: 'Levels' },
  { key: 'liquidity', label: 'Liquidity' },
  { key: 'structure', label: 'BOS / CHoCH' },
  { key: 'setups', label: 'Entry / SL / TP' },
];

export function AnalysisChart({
  symbol,
  timeframe,
  candles,
  engineOutput,
  loading,
  cached,
  delayed,
  error,
  onRefresh,
}: AnalysisChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 600,
    height: 360,
  });
  const [visibleCount, setVisibleCount] = useState<number>(80);
  const [overlays, setOverlays] = useState<OverlayVisibility>(DEFAULT_OVERLAYS);
  const [exportError, setExportError] = useState<string | null>(null);

  const visibleCandles = useMemo(() => {
    if (candles.length <= visibleCount) return candles;
    return candles.slice(-visibleCount);
  }, [candles, visibleCount]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = width < 480 ? 320 : 400;
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderChartCanvas(ctx, size.width, size.height, {
      candles: visibleCandles,
      engineOutput,
      symbol,
      timeframe,
      overlays,
      exportMode: false,
    });
  }, [size, visibleCandles, engineOutput, symbol, timeframe, overlays]);

  const toggleOverlay = (key: keyof OverlayVisibility) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleDownloadPng = () => {
    setExportError(null);
    try {
      const dataUrl = exportAnalysisPngDataUrl({
        candles: visibleCandles,
        engineOutput,
        symbol,
        timeframe,
        overlays,
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `arcametra-${symbol.toLowerCase()}-${timeframe}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export PNG');
    }
  };

  const trend = engineOutput?.trend ?? 'range';
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  return (
    <div className="status-box">
      <div className="chart-header">
        <div className="chart-title-group">
          <h2 className="section-title">
            {symbol} · {timeframe}
          </h2>
          <div className="pill-row">
            <span className={trendClass}>Trend: {trend.toUpperCase()}</span>
            <span className="pill">{cached ? 'Cached' : 'Live'}</span>
            {delayed && <span className="pill pill-warn">Delayed data</span>}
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
            onClick={handleDownloadPng}
            disabled={loading || visibleCandles.length === 0}
          >
            Download analysis
          </button>
        </div>
      </div>

      <div className="chart-toolbar">
        <div className="pill-row">
          {OVERLAY_LABELS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`chip ${overlays[item.key] ? 'chip-active' : ''}`}
              onClick={() => toggleOverlay(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="pill-row">
          {WINDOW_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              className={`chip ${visibleCount === count ? 'chip-active' : ''}`}
              onClick={() => setVisibleCount(count)}
            >
              {count} bars
            </button>
          ))}
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {exportError && <p className="error-text">{exportError}</p>}

      <div ref={containerRef} className="chart-canvas-wrap">
        <canvas ref={canvasRef} aria-label={`${symbol} ${timeframe} ICT/SMC chart`} />
      </div>

      {engineOutput && engineOutput.setups.length > 0 ? (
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

      <p className="muted-sm">Not financial advice.</p>
    </div>
  );
}
