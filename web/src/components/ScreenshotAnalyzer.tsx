import { useCallback, useMemo, useRef, useState } from 'react';
import type { EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot, ApiError } from '../lib/api';
import {
  buildKeyLevels,
  detectDecimals,
  findValidSetup,
  formatPrice,
  levelColor,
  levelMeaning,
  shortLabel,
} from '../lib/screenshotResult.js';

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_MB = 8;
const MAX_LEVELS = 8;
const MIN_RR = 2;

interface ScreenshotAnalyzerProps {
  accessToken: string;
}

/** Bias color. */
function biasColor(trend: string): string {
  const k = (trend ?? '').toLowerCase();
  if (k === 'bullish') return '#22c55e';
  if (k === 'bearish') return '#ef4444';
  return '#f59e0b';
}

export function ScreenshotAnalyzer({ accessToken }: ScreenshotAnalyzerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ScreenshotAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remainingQuota, setRemainingQuota] = useState<{
    used: number;
    limit: number | null;
    remaining: number | null;
  } | null>(null);

  // Editable symbol / timeframe
  const [editMode, setEditMode] = useState(false);
  const [userSymbol, setUserSymbol] = useState('');
  const [userTimeframe, setUserTimeframe] = useState('');

  // Decimal places detected from result prices
  const [axisDecimals, setAxisDecimals] = useState<number | null>(null);
  const [newsBlocked, setNewsBlocked] = useState(false);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files?.[0] ?? null;
      setError(null);
      setResult(null);
      setFile(null);
      setPreviewUrl(null);
      setEditMode(false);
      setUserSymbol('');
      setUserTimeframe('');
      setAxisDecimals(null);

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
      const url = URL.createObjectURL(selected);
      setPreviewUrl(url);
    },
    [],
  );

  const handleUpload = useCallback(async () => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setResult(null);
    setEditMode(false);
    setUserSymbol('');
    setUserTimeframe('');
    setAxisDecimals(null);

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          resolve(dataUrl.split(',')[1]);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });

      const res = await uploadScreenshot(accessToken, base64, file.type);

      setResult(res);
      setNewsBlocked(!!res.news?.blocked);
      if (res.quota) {
        setRemainingQuota({
          used: res.quota.used ?? 0,
          limit: res.quota.limit ?? null,
          remaining: res.quota.remaining ?? null,
        });
      }

      // Initialize editable symbol/timeframe from vision result
      setUserSymbol(res.analysis.symbol ?? '');
      setUserTimeframe(res.analysis.timeframe ?? '');

      // Detect decimals from all prices in the result
      const prices: number[] = [];
      if (res.extractedLevels.recentHigh != null) prices.push(res.extractedLevels.recentHigh);
      if (res.extractedLevels.recentLow != null) prices.push(res.extractedLevels.recentLow);
      if (res.extractedLevels.currentPrice != null) prices.push(res.extractedLevels.currentPrice);
      const eng = res.analysis.result_json as EngineOutput | undefined;
      if (eng?.levels) {
        for (const l of eng.levels) {
          if (Number.isFinite(l.price)) prices.push(l.price);
        }
      }
      if (eng?.zones) {
        for (const z of eng.zones) {
          if (Number.isFinite(z.top)) prices.push(z.top);
          if (Number.isFinite(z.bottom)) prices.push(z.bottom);
        }
      }
      if (eng?.setups) {
        for (const s of eng.setups) {
          if (Number.isFinite(s.entry)) prices.push(s.entry);
          if (Number.isFinite(s.stop)) prices.push(s.stop);
          for (const t of s.targets) {
            if (Number.isFinite(t)) prices.push(t);
          }
        }
      }
      if (prices.length > 0) {
        const d = detectDecimals(prices);
        if (d > 0) setAxisDecimals(d);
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

  const handleReset = useCallback(() => {
    setFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    setEditMode(false);
    setUserSymbol('');
    setUserTimeframe('');
    setAxisDecimals(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleAnalyzeAgain = useCallback(() => {
    if (!file) return;
    setResult(null);
    setError(null);
    setEditMode(false);
    setUserSymbol('');
    setUserTimeframe('');
    setAxisDecimals(null);
    void handleUpload();
  }, [file, handleUpload]);

  const handleDownloadPng = useCallback(() => {
    if (!previewUrl || !result) return;

    const img = new Image();
    img.onload = () => {
      // Canvas width: 800px, height scales with content
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = 800;
      let y = 20;
      const lineH = 24;
      const pad = 24;

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, 900); // dark background

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('Arcametra — Screenshot Analysis', pad, y);
      y += lineH * 1.5;

      ctx.font = '14px sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Upload a chart screenshot and get the key levels and a trade idea in plain English.', pad, y);
      y += lineH * 2;

      // Screenshot image (scaled to fit width)
      const imgW = W - pad * 2;
      const imgH = (img.height * imgW) / img.width;
      ctx.drawImage(img, pad, y, imgW, imgH);
      y += imgH + lineH;

      // Read line
      const sym = (result.analysis.symbol || userSymbol || 'unknown').toUpperCase();
      const tf = result.analysis.timeframe || userTimeframe || '15m';
      const cp = result.extractedLevels.currentPrice;
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`Read from your chart: ${sym}, ${tf}, last price ${cp != null ? formatPrice(cp, axisDecimals ?? undefined) : '—'}`, pad, y);
      y += lineH * 1.5;

      // Bias
      const trend = result.extractedLevels.trend;
      ctx.fillStyle = biasColor(trend);
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`Bias: ${trend.charAt(0).toUpperCase() + trend.slice(1)}`, pad, y);
      y += lineH;

      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px sans-serif';
      const why =
        trend === 'bullish'
          ? 'Price is trending upward with higher highs and higher lows.'
          : trend === 'bearish'
          ? 'Price is trending downward with lower highs and lower lows.'
          : 'Price is moving sideways in a range.';
      ctx.fillText(why, pad, y);
      y += lineH * 2;

      // Key levels
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('Key Levels', pad, y);
      y += lineH;

      const levels = buildKeyLevels(result, axisDecimals ?? undefined);
      ctx.font = '13px sans-serif';
      for (const lv of levels) {
        ctx.fillStyle = lv.color;
        ctx.fillRect(pad, y - 12, 8, 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(lv.label, pad + 16, y);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px sans-serif';
        ctx.fillText(lv.price, W - pad - 80, y);
        y += lineH * 0.9;
      }
      y += lineH;

      // Trade idea
      const setup = result.analysis.result_json as EngineOutput | undefined;
      const validSetup = setup?.setups?.find(
        (s) => Number.isFinite(s.rr) && s.rr >= MIN_RR && Number.isFinite(s.entry) && Number.isFinite(s.stop) && s.targets.length > 0,
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(validSetup ? 'Trade Idea' : 'No Clear Setup', pad, y);
      y += lineH;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px sans-serif';
      if (validSetup) {
        const rrStr = `1:${validSetup.rr.toFixed(1)}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`Entry ${formatPrice(validSetup.entry, axisDecimals ?? undefined)}  Stop ${formatPrice(validSetup.stop, axisDecimals ?? undefined)}  Target ${formatPrice(validSetup.targets[0], axisDecimals ?? undefined)}  RR ${rrStr}`, pad, y);
        y += lineH;
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`Invalidated if price reaches ${formatPrice(validSetup.stop, axisDecimals ?? undefined)}`, pad, y);
      } else {
        ctx.fillText('The engine did not find a setup with at least 1:2 risk-to-reward.', pad, y);
      }
      y += lineH * 2;

      // Explanation
      const explanation = result.analysis.explanation || '';
      const sentences = explanation.split(/(?<=[.!?])\s+/).slice(0, 5);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('Explanation', pad, y);
      y += lineH;
      ctx.fillStyle = '#d1d5db';
      ctx.font = '14px sans-serif';
      for (const s of sentences) {
        ctx.fillText(s.trim(), pad, y);
        y += lineH * 1.1;
      }
      y += lineH;

      // Disclaimer
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'italic 12px sans-serif';
      ctx.fillText(result.disclaimer, pad, y);
      y += lineH * 2;

      canvas.height = y + 40;

      const link = document.createElement('a');
      link.download = `arcametra-result-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = previewUrl;
  }, [previewUrl, result, axisDecimals, userSymbol, userTimeframe]);

  /** Build key levels list: zones + levels, sorted high to low, max 8. */
  const keyLevels = useMemo(() => {
    if (!result) return [];
    const eng = result.analysis.result_json as EngineOutput | undefined;
    const currentPrice = result.extractedLevels.currentPrice ?? 0;
    const items: {
      label: string;
      price: string;
      color: string;
      meaning: string;
      sortPrice: number;
    }[] = [];

    if (eng?.zones) {
      for (const z of eng.zones) {
        if (!Number.isFinite(z.top) || !Number.isFinite(z.bottom) || z.top <= z.bottom) continue;
        items.push({
          label: shortLabel(z.type),
          price: `${formatPrice(z.bottom, axisDecimals ?? undefined)} – ${formatPrice(z.top, axisDecimals ?? undefined)}`,
          color: levelColor(z.type),
          meaning: levelMeaning(z.type),
          sortPrice: (z.top + z.bottom) / 2,
        });
      }
    }

    if (eng?.levels) {
      for (const l of eng.levels) {
        if (!Number.isFinite(l.price)) continue;
        items.push({
          label: shortLabel(l.type),
          price: formatPrice(l.price, axisDecimals ?? undefined),
          color: levelColor(l.type),
          meaning: levelMeaning(l.type),
          sortPrice: l.price,
        });
      }
    }

    items.sort((a, b) => b.sortPrice - a.sortPrice);
    return items.slice(0, MAX_LEVELS);
  }, [result, axisDecimals]);

  /** Best valid setup with RR >= 2. */
  const validSetup = useMemo(() => {
    if (!result) return null;
    const eng = result.analysis.result_json as EngineOutput | undefined;
    return (
      eng?.setups?.find(
        (s) =>
          Number.isFinite(s.rr) && s.rr >= MIN_RR && Number.isFinite(s.entry) && Number.isFinite(s.stop) && s.targets.length > 0,
      ) ?? null
    );
  }, [result]);

  /** Truncated explanation (max 5 sentences). */
  const shortExplanation = useMemo(() => {
    if (!result?.analysis?.explanation) return '';
    return result.analysis.explanation
      .split(/(?<=[.!?])\s+/)
      .slice(0, 5)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
  }, [result]);

  /** Bias sentence. */
  const biasSentence = useMemo(() => {
    const t = result?.extractedLevels.trend;
    if (t === 'bullish') return 'Price is trending upward with higher highs and higher lows.';
    if (t === 'bearish') return 'Price is trending downward with lower highs and lower lows.';
    return 'Price is moving sideways in a range.';
  }, [result]);

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h2 className="section-title">Chart Screenshot Analysis</h2>
          <p className="muted-sm">
            Upload a chart screenshot and get the key levels and a trade idea in
            plain English.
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

      {!result ? (
        // ============ UPLOAD SCREEN ============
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
              disabled={uploading || !file}
              onClick={handleUpload}
            >
              {uploading ? 'Analyzing...' : 'Analyze'}
            </button>
          </div>
        </div>
      ) : (
        // ============ RESULT SCREEN ============
        <div className="status-box">
          {/* 1. Screenshot unmodified */}
          <h3 className="section-title">Your Chart</h3>
          <div
            className="relative max-w-full cursor-pointer"
            onClick={() => {
              // Tap to enlarge — open image in new tab
              if (previewUrl) window.open(previewUrl, '_blank');
            }}
          >
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Chart screenshot"
                className="max-w-full h-auto block w-full rounded-lg border border-border"
              />
            )}
          </div>

          {/* 2. Read line */}
          <div className="mt-4 p-3 bg-surface border border-border rounded-xl">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-text">Read from your chart:</span>
              <span className="font-mono text-accent">
                {result.analysis.symbol?.toUpperCase() ?? userSymbol?.toUpperCase() ?? 'unknown'}
              </span>
              <span className="font-mono text-accent">
                {', ' + (result.analysis.timeframe ?? userTimeframe ?? '15m')}
              </span>
              <span className="font-mono text-accent">
                {', last price ' +
                  (result.extractedLevels.currentPrice != null
                    ? formatPrice(result.extractedLevels.currentPrice, axisDecimals ?? undefined)
                    : '—')}
              </span>
            </div>
            {editMode ? (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={userSymbol}
                  onChange={(e) => setUserSymbol(e.target.value.toUpperCase())}
                  className="px-2 py-1 rounded border text-sm font-mono w-20"
                  placeholder="SYMBOL"
                />
                <input
                  type="text"
                  value={userTimeframe}
                  onChange={(e) => setUserTimeframe(e.target.value)}
                  className="px-2 py-1 rounded border text-sm font-mono w-16"
                  placeholder="15m"
                />
                <button
                  type="button"
                  onClick={() => {
                    setEditMode(false);
                    void handleUpload();
                  }}
                  className="px-3 py-1.5 rounded bg-accent text-slate-900 text-sm font-semibold hover:bg-accent/90"
                >
                  Re-analyze
                </button>
                <button
                  type="button"
                  onClick={() => setEditMode(false)}
                  className="px-3 py-1.5 rounded bg-surface border border-border text-sm hover:bg-surface/50"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditMode(true)}
                className="text-xs text-accent underline hover:text-accent/80"
              >
                Edit symbol / timeframe
              </button>
            )}
          </div>

          {/* 3. Bias card */}
          <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
            <div className="flex items-center gap-3">
              <span
                className={`px-3 py-1 rounded-full font-semibold text-slate-900 text-sm`}
                style={{ backgroundColor: biasColor(result.extractedLevels.trend) + '20', color: biasColor(result.extractedLevels.trend) }}
              >
                {result.extractedLevels.trend.charAt(0).toUpperCase() + result.extractedLevels.trend.slice(1)}
              </span>
              <p className="text-sm text-text">{biasSentence}</p>
            </div>
          </div>

          {/* 4. Key levels list */}
          <div className="mt-4">
            <h4 className="section-title">Key Levels</h4>
            <div className="space-y-2">
              {keyLevels.map((lv, i) => {
                const isCurrent =
                  result.extractedLevels.currentPrice != null &&
                  Math.abs(lv.sortPrice - result.extractedLevels.currentPrice!) / lv.sortPrice < 0.002;
                return (
                  <div
                    key={i}
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg border border-border bg-surface ${
                      isCurrent ? 'bg-accent/10 border-accent/30' : ''
                    } cursor-pointer hover:bg-surface/50`}
                    onClick={() => {
                      // Tap shows meaning — could use a toast or just rely on the label
                    }}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: lv.color }} />
                    <span className="flex-1 text-sm font-mono text-text">{lv.label}</span>
                    <span className="text-sm font-mono text-text">{lv.price}</span>
                    <span className="text-xs text-muted">{lv.meaning}</span>
                  </div>
                );
              })}
              {keyLevels.length === 0 && (
                <div className="p-4 text-center text-muted text-sm">
                  No key levels detected in this screenshot.
                </div>
              )}
            </div>
          </div>

          {/* 5. Trade idea card */}
          <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
            <h4 className="section-title">Trade Idea</h4>
            {newsBlocked ? (
              <div className="text-center text-muted text-sm py-4">
                <span className="pill pill-warn inline-block mb-2">Paused for news</span>
                <p>High-impact event nearby — new trade setups are paused.</p>
              </div>
            ) : validSetup ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-text">
                    Entry {formatPrice(validSetup.entry, axisDecimals ?? undefined)}
                  </span>
                  <span className="font-mono text-text">
                    Stop {formatPrice(validSetup.stop, axisDecimals ?? undefined)}
                  </span>
                  <span className="font-mono text-text">
                    Target {formatPrice(validSetup.targets[0], axisDecimals ?? undefined)}
                  </span>
                  <span className="font-mono font-bold text-accent">
                    1:{validSetup.rr.toFixed(1)}
                  </span>
                </div>
                <p className="text-sm text-text">
                  Invalidated if price reaches{' '}
                  <span className="font-mono text-accent">
                    {formatPrice(validSetup.stop, axisDecimals ?? undefined)}
                  </span>
                  .
                </p>
              </div>
            ) : (
              <div className="text-center text-muted text-sm py-4">
                No clear setup — the engine did not find a trade with at least 1:2 risk-to-reward.
              </div>
            )}
          </div>

          {/* 6. Explanation */}
          <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
            <h4 className="section-title">Explanation</h4>
            <p className="text-sm text-text leading-relaxed">
              {shortExplanation || 'No explanation available.'}
            </p>
          </div>

          {/* 7. Disclaimer */}
          <div className="mt-4 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl">
            <p className="text-sm text-amber-400">
              Not financial advice. Prices are read from your screenshot and are approximate.
            </p>
          </div>

          {/* 8. Buttons */}
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              className="flex-1 btn"
              onClick={handleDownloadPng}
              disabled={!previewUrl}
            >
              📥 Download result as image
            </button>
            <button
              type="button"
              className="flex-1 btn btn-secondary"
              onClick={handleAnalyzeAgain}
            >
              Analyze another
            </button>
          </div>

          {remainingQuota && (
            <div className="mt-4 p-3 text-xs text-muted text-center">
              Quota remaining:{' '}
              {remainingQuota.limit === null ? '∞' : remainingQuota.remaining ?? 0}{' '}
              {remainingQuota.limit !== null ? ` / ${remainingQuota.limit}` : ''}
            </div>
          )}
        </div>
      )}
    </section>
  );
}


