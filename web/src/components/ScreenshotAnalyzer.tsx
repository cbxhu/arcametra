import { useCallback, useMemo, useRef, useState } from 'react';
import { AnalysisChart } from './AnalysisChart';
import type { CandleItem, EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot, ApiError } from '../lib/api';

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_MB = 8;

interface ScreenshotAnalyzerProps {
  accessToken: string;
}

export function ScreenshotAnalyzer({ accessToken }: ScreenshotAnalyzerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ScreenshotAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remainingQuota, setRemainingQuota] = useState<{ used: number; limit: number | null; remaining: number | null } | null>(null);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files?.[0] ?? null;
      setError(null);
      setResult(null);
      setFile(null);
      setPreviewUrl(null);

      if (!selected) return;

      if (!ACCEPTED_IMAGE_TYPES.includes(selected.type)) {
        setError('Please upload a PNG, JPEG, or WebP image.');
        return;
      }

      if (selected.size > MAX_IMAGE_MB * 1024 * 1024) {
        setError(`Image must be smaller than ${MAX_IMAGE_MB} MB.`);
        return;
      }

      setFile(selected);
      setPreviewUrl(URL.createObjectURL(selected));
    },
    [],
  );

  const handleUpload = useCallback(async () => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setResult(null);

    try {
      // Use FileReader for native, performant base64 encoding instead of
      // a slow O(n²) byte-to-string loop that freezes the main thread on
      // larger images.
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          // Strip the "data:image/png;base64," prefix to send raw base64
          resolve(dataUrl.split(',')[1]);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });

      const res = await uploadScreenshot(accessToken, base64, file.type);

      setResult(res);
      // Update shared remaining quota from response
      if (res.quota) {
        setRemainingQuota({
          used: res.quota.used ?? 0,
          limit: res.quota.limit ?? null,
          remaining: res.quota.remaining ?? null,
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 402) {
          setError('Payment required: upgrade your plan to continue analyzing screenshots.');
        } else if (err.status === 429) {
          setError('Rate limited: please wait a moment before analyzing another screenshot.');
        } else if (err.status === 403) {
          setError('Monthly analysis quota reached. Upgrade to Pro or Max for more analyses.');
        } else {
          setError(err.message || 'Screenshot analysis failed');
        }
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Screenshot analysis failed');
      }
    } finally {
      setUploading(false);
    }
  }, [accessToken, file]);

  const isValidEngineOutput = useCallback(
    (value: unknown): value is EngineOutput => {
      if (!value || typeof value !== 'object') return false;
      const obj = value as Record<string, unknown>;
      return (
        typeof obj.symbol === 'string' &&
        typeof obj.timeframe === 'string' &&
        typeof obj.trend === 'string' &&
        Array.isArray(obj.levels) &&
        Array.isArray(obj.zones) &&
        Array.isArray(obj.liquidity) &&
        Array.isArray(obj.structure) &&
        Array.isArray(obj.setups)
      );
    },
    [],
  );

  const engineOutput = useMemo<EngineOutput | null>(() => {
    if (!result?.analysis?.result_json) return null;
    if (!isValidEngineOutput(result.analysis.result_json)) return null;
    return result.analysis.result_json;
  }, [result, isValidEngineOutput]);

  // Derive a price range from engine output zones/levels/liquidity/structure/setups
  const enginePriceRange = useMemo<{ high: number; low: number; current: number } | null>(() => {
    if (!engineOutput) return null;
    const prices: number[] = [];
    engineOutput.levels?.forEach((l) => { if (l && Number.isFinite(l.price)) prices.push(l.price); });
    engineOutput.zones?.forEach((z) => { if (z) { if (Number.isFinite(z.top)) prices.push(z.top); if (Number.isFinite(z.bottom)) prices.push(z.bottom); } });
    engineOutput.liquidity?.forEach((l) => { if (l && Number.isFinite(l.price)) prices.push(l.price); });
    engineOutput.structure?.forEach((s) => { if (s && Number.isFinite(s.price)) prices.push(s.price); });
    engineOutput.setups?.forEach((s) => { if (!s) return; if (Number.isFinite(s.entry)) prices.push(s.entry); if (Number.isFinite(s.stop)) prices.push(s.stop); if (Array.isArray(s.targets)) s.targets.forEach((t) => Number.isFinite(t) && prices.push(t)); });
    if (prices.length === 0) return null;
    const high = Math.max(...prices);
    const low = Math.min(...prices);
    const current = prices[prices.length - 1];
    return { high, low, current };
  }, [engineOutput]);

  // Convert engine candles to frontend CandleItem format
  const candlesFromAnalysis = useMemo<CandleItem[]>(() => {
    // The screenshot analysis synthesizes candles; the server route runs the
    // ICT/SMC engine on them and returns the engine output, but does NOT
    // return the candles in the API response. We need to synthesize them here
    // from the extracted levels (or engine output as fallback) to render the chart.
    if (!result) return [];

    const { recentHigh, recentLow, currentPrice } = result.extractedLevels;

    // Fall back to engine output price range if extracted levels are missing
    let high = recentHigh;
    let low = recentLow;
    let current = currentPrice;
    if ((high === null || low === null || current === null) && enginePriceRange) {
      high = high ?? enginePriceRange.high;
      low = low ?? enginePriceRange.low;
      current = current ?? enginePriceRange.current;
    }

    if (high === null || low === null || current === null) {
      console.debug('[ScreenshotAnalyzer] No valid price levels extracted', { recentHigh, recentLow, currentPrice, enginePriceRange: enginePriceRange ? 'present' : 'null' });
      return [];
    }

    // Synthesize candles matching the server's generateSyntheticCandles logic
    const count = 100;
    const now = Date.now();
    const candles: CandleItem[] = [];
    const range = high - low;
    let price = low;

    for (let i = 0; i < count; i += 1) {
      const ts = new Date(now - (count - i) * 15 * 60 * 1000);
      const open = price;
      const drift = (current - price) / Math.max(1, count - i);
      const noise = (Math.random() - 0.5) * range * 0.02;
      const close = Math.max(open + drift + noise, low * 0.995);
      const candleHigh = Math.max(open, close) + Math.random() * range * 0.03;
      const candleLow = Math.min(open, close) - Math.random() * range * 0.03;

      candles.push({
        symbol: result.analysis.symbol,
        timeframe: result.analysis.timeframe,
        ts: ts.toISOString(),
        open: Number(open.toFixed(4)),
        high: Number(Math.max(candleHigh, open, close).toFixed(4)),
        low: Number(Math.min(candleLow, open, close).toFixed(4)),
        close: Number(close.toFixed(4)),
        volume: 1000 + Math.floor(Math.random() * 500),
      });
      price = close;
    }

    console.debug('[ScreenshotAnalyzer] Synthesized candles for chart', {
      candleCount: candles.length,
      minPrice: Math.min(...candles.map(c => c.low)),
      maxPrice: Math.max(...candles.map(c => c.high)),
      firstTs: candles[0].ts,
      lastTs: candles[candles.length - 1].ts,
      high,
      low,
      current,
      trend: result.extractedLevels.trend,
    });

    return candles;
  }, [result, enginePriceRange]);

  const handleReset = useCallback(() => {
    setFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h2 className="section-title">Chart Screenshot Analysis</h2>
          <p className="muted-sm">
            Upload a screenshot of any trading chart. The system reads approximate
            price levels from the image, runs the ICT/SMC engine, and generates a
            downloadable annotated chart.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleReset}
          disabled={uploading}
        >
          {uploading ? 'Working...' : 'Reset'}
        </button>
      </div>

      <div className="status-box">
        <h3 className="section-title">1. Upload Chart Screenshot</h3>
        <div className="upload-area">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(',')}
            onChange={handleFileChange}
            hidden
          />
          <button
            type="button"
            className="btn"
            onClick={() => void fileInputRef.current?.click()}
            disabled={uploading}
          >
            {file ? 'Change image' : 'Choose screenshot'}
          </button>
          {file && (
            <div className="file-box">
              <span className="file-name">{file.name}</span>
              <span className="file-size">
                {((file.size ?? 0) / 1024 / 1024).toFixed(2)} MB
              </span>
            </div>
          )}
          {error && <p className="error-text">{error}</p>}
          <button
            type="button"
            className="btn btn-sm"
            disabled={uploading || !file || uploading}
            onClick={handleUpload}
          >
            {uploading ? 'Analyzing...' : 'Analyze with ICT/SMC'}
          </button>
        </div>
      </div>

      {result && (
        <div className="status-box">
          <h3 className="section-title">2. Extracted from Screenshot</h3>
          <div className="status-row">
            <span>Symbol</span>
            <strong>{result.analysis.symbol}</strong>
          </div>
          <div className="status-row">
            <span>Timeframe</span>
            <strong>{result.analysis.timeframe}</strong>
          </div>
          <div className="status-row">
            <span>Trend</span>
            <strong>{result.extractedLevels.trend}</strong>
          </div>
          {result.extractedLevels.recentHigh != null && (
            <div className="status-row">
              <span>Recent High</span>
              <strong>{result.extractedLevels.recentHigh.toFixed(2)}</strong>
            </div>
          )}
          {result.extractedLevels.recentLow != null && (
            <div className="status-row">
              <span>Recent Low</span>
              <strong>{result.extractedLevels.recentLow.toFixed(2)}</strong>
            </div>
          )}
          {result.extractedLevels.currentPrice != null && (
            <div className="status-row">
              <span>Current Price</span>
              <strong>{result.extractedLevels.currentPrice.toFixed(2)}</strong>
            </div>
          )}
          {remainingQuota && (
            <div className="status-row">
              <span>Quota Remaining</span>
              <strong>
                {remainingQuota.limit === null ? '∞' : remainingQuota.remaining ?? 0}
                {remainingQuota.limit !== null ? ` / ${remainingQuota.limit}` : ''}
              </strong>
            </div>
          )}
          <p className="muted-sm">
            {result.disclaimer}
          </p>
        </div>
      )}

      {result && engineOutput ? (
        <>
          {/* Check if engine output has any valid zones/levels */}
          {(() => {
            const hasValidData =
              (engineOutput.zones?.length ?? 0) > 0 ||
              (engineOutput.levels?.length ?? 0) > 0 ||
              (engineOutput.liquidity?.length ?? 0) > 0 ||
              (engineOutput.structure?.length ?? 0) > 0 ||
              (engineOutput.setups?.length ?? 0) > 0;

            if (!hasValidData) {
              return (
                <div className="status-box p-8 text-center">
                  <p className="text-red-400 font-semibold mb-2">Could not read this chart</p>
                  <p className="muted-sm">
                    The vision model extracted price levels but the ICT/SMC engine
                    found no valid zones, levels, or structure. Please try a clearer
                    chart image with visible price action and labels.
                  </p>
                </div>
              );
            }
            return (
              <AnalysisChart
                symbol={result.analysis.symbol}
                timeframe={result.analysis.timeframe}
                candles={candlesFromAnalysis}
                engineOutput={engineOutput}
                loading={false}
                cached={false}
                delayed={false}
                error={null}
                onRefresh={handleUpload}
              />
            );
          })()}
        </>
      ) : null}

      {result && !engineOutput && (
        <p className="muted-sm">
          ICT/SMC analysis did not produce qualified setups from the extracted
          chart data. The screenshot was still processed ({result.source}).
        </p>
      )}

      {/* Show "Could not read this chart" when vision extraction failed */}
      {result && !engineOutput && (
        result.extractedLevels.recentHigh === null &&
        result.extractedLevels.recentLow === null &&
        result.extractedLevels.currentPrice === null
      ) && (
        <div className="status-box p-8 text-center">
          <p className="text-red-400 font-semibold mb-2">Could not read this chart</p>
          <p className="muted-sm">
            The vision model could not extract price levels from the screenshot.
            Please try a clearer chart image with visible price labels.
          </p>
        </div>
      )}
    </section>
  );
}
