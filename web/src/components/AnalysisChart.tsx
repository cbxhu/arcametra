import { useCallback, useEffect, useRef, useState } from 'react';
import type { CandleItem, EngineOutput } from '../lib/api';
import { LocalExplanation } from './LocalExplanation';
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
  serverExplanation?: string | null;
  loading: boolean;
  cached: boolean;
  delayed: boolean;
  error: string | null;
  onRefresh: () => void;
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
  error,
  onRefresh,
}: AnalysisChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullscreenHostRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [barWindow, setBarWindow] = useState<number | null>(null);

  // ---- Fullscreen ----
  const toggleFullscreen = useCallback(() => {
    const el = fullscreenHostRef.current;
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

  // Bar window: null = all fetched candles; otherwise show last N candles
  const visibleCandles = barWindow === null
    ? candles
    : candles.slice(Math.max(0, candles.length - barWindow));

  // Render chart - no pan/zoom/crosshair gestures
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderChartCanvas(ctx, Math.floor(rect.width), Math.floor(rect.height), {
      candles: visibleCandles,
      engineOutput,
      symbol,
      timeframe,
      overlays: DEFAULT_OVERLAYS,
      exportMode: false,
      crosshair: null,
    });
  }, [visibleCandles, engineOutput, symbol, timeframe, isFullscreen]);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      // canvas rect is the source of truth; size read from bounding rect in render
      void el.getBoundingClientRect();
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  const handleDownloadPng = () => {
    setExportError(null);
    try {
      const dataUrl = exportAnalysisPngDataUrl({
        candles,
        engineOutput,
        symbol,
        timeframe,
        overlays: DEFAULT_OVERLAYS,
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
  const hasAnalysis = engineOutput !== null;
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  return (
    <div
      ref={fullscreenHostRef}
      className={`status-box ${isFullscreen ? 'fullscreen' : ''}`}
    >
      <div className="chart-header">
        <div className="chart-title-group">
          <h2 className="section-title">
            {symbol} · {timeframe}
          </h2>
          <div className="pill-row">
            {hasAnalysis ? (
              <>
                <span className={trendClass}>Trend: {trend.toUpperCase()}</span>
                <span className="pill">{cached ? 'Cached' : 'Live'}</span>
                {delayed && <span className="pill pill-warn">Delayed data</span>}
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
          <div className="window-select">
            {[80, 150, 300, null].map((bars) => (
              <button
                key={bars}
                type="button"
                className={`btn btn-sm ${
                  barWindow === bars ? 'btn-active' : ''
                }`}
                onClick={() => setBarWindow(bars)}
                disabled={loading || candles.length === 0}
              >
                {bars === null ? 'All' : bars}
              </button>
            ))}
          </div>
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
            disabled={loading || candles.length === 0}
          >
            Download analysis
          </button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {exportError && <p className="error-text">{exportError}</p>}

      <div ref={containerRef} className="chart-canvas-wrap">
        <canvas
          ref={canvasRef}
          aria-label={`${symbol} ${timeframe} ICT/SMC chart`}
          style={{ display: 'block', width: '100%' }}
        />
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
      <p className="muted-sm">Not financial advice.</p>
    </div>
  );
}
