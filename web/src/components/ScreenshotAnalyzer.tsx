import { useCallback, useRef, useState } from 'react';
import type { ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot, ApiError } from '../lib/api';
import {
  formatPrice,
  buildKeyPrices,
  buildOutlook,
  biasLabel,
  biasSentence,
  biasColor,
  type VisionResult,
  type OutlookResult,
} from '../lib/screenshotResult.js';
import { CRYPTO_SYMBOLS, SUPPORTED_SYMBOLS } from '../config/symbols';

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_MB = 8;

interface ScreenshotAnalyzerProps {
  accessToken: string;
}

/** Check if a symbol is a supported crypto pair for the "Run full analysis" button. */
function isSupportedCrypto(symbol: string): boolean {
  const upper = symbol.toUpperCase();
  return SUPPORTED_SYMBOLS.includes(upper);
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
  const [outlook, setOutlook] = useState<OutlookResult | null>(null);

  // Editable symbol / timeframe
  const [editMode, setEditMode] = useState(false);
  const [userSymbol, setUserSymbol] = useState('');
  const [userTimeframe, setUserTimeframe] = useState('');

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
      if (res.quota) {
        setRemainingQuota({
          used: res.quota.used ?? 0,
          limit: res.quota.limit ?? null,
          remaining: res.quota.remaining ?? null,
        });
      }

      // Initialize editable symbol/timeframe from vision result
      const vision = res.vision;
      if (vision) {
        setUserSymbol(vision.symbol ?? '');
        setUserTimeframe(vision.timeframe ?? '');
        // Compute outlook from validated vision data
        setOutlook(buildOutlook(vision as VisionResult));
      } else {
        setUserSymbol(res.analysis.symbol ?? '');
        setUserTimeframe(res.analysis.timeframe ?? '');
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
    setOutlook(null);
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
    setOutlook(null);
    void handleUpload();
  }, [file, handleUpload]);

  const handleDownloadPng = useCallback(() => {
    if (!previewUrl || !result) return;

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = 800;
      let y = 20;
      const lineH = 24;
      const pad = 24;

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, 900);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('Arcametra — Screenshot Analysis', pad, y);
      y += lineH * 1.5;

      ctx.font = '14px sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Upload a chart screenshot to get an AI read of the trend and key prices.', pad, y);
      y += lineH * 2;

      // Screenshot image (scaled to fit width)
      const imgW = W - pad * 2;
      const imgH = (img.height * imgW) / img.width;
      ctx.drawImage(img, pad, y, imgW, imgH);
      y += imgH + lineH;

      // Read line
      const vision = result.vision;
      const sym = (vision?.symbol || result.analysis.symbol || userSymbol || 'unknown').toUpperCase();
      const tf = vision?.timeframe || result.analysis.timeframe || userTimeframe || '15m';
      const cp = vision?.lastPrice ?? result.extractedLevels.currentPrice;
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`Read from your chart: ${sym}, ${tf}, last price ${cp != null ? formatPrice(cp) : '—'}`, pad, y);
      y += lineH * 1.5;

      // Bias card
      const trend = vision?.trend || result.extractedLevels.trend;
      ctx.fillStyle = biasColor(trend);
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`Trend: ${biasLabel(trend)}`, pad, y);
      y += lineH;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px sans-serif';
      ctx.fillText(biasSentence(trend), pad, y);
      y += lineH * 2;

      // Key prices
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('Key Prices', pad, y);
      y += lineH;

      const keyPrices = result.vision ? buildKeyPrices(result.vision as VisionResult) : [];
      ctx.font = '13px sans-serif';
      for (const kp of keyPrices) {
        ctx.fillStyle = kp.color;
        ctx.fillRect(pad, y - 12, 8, 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(kp.label, pad + 16, y);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px sans-serif';
        ctx.fillText(kp.price, W - pad - 80, y);
        y += lineH * 0.9;
      }
      y += lineH;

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
      y += lineH * 2;

      // Outlook
      if (outlook) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('Outlook', pad, y);
        y += lineH;

        if (outlook.missingLevels) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '13px sans-serif';
          ctx.fillText('Not enough clear levels for an outlook.', pad, y);
          y += lineH * 1.5;
        } else if (outlook.scenarios) {
          // Bias
          ctx.fillStyle = biasColor(outlook.bias.toLowerCase());
          ctx.font = 'bold 14px sans-serif';
          ctx.fillText(`Bias: ${outlook.bias} (Confidence: ${outlook.biasConfidence})`, pad, y);
          y += lineH * 1.3;

          // Scenarios
          ctx.font = '13px sans-serif';
          for (const scenario of outlook.scenarios) {
            ctx.fillStyle = '#ffffff';
            ctx.fillText(scenario.label, pad, y);
            y += lineH * 1.1;
            ctx.fillStyle = '#d1d5db';
            ctx.fillText(`${scenario.level} | Distance: ${scenario.distancePoints} pts (${scenario.distancePercent}%)`, pad + 10, y);
            y += lineH * 1.1;
          }

          // Invalidation
          if (outlook.invalidation) {
            ctx.fillStyle = '#94a3b8';
            ctx.font = 'italic 12px sans-serif';
            ctx.fillText(`What would change this: ${outlook.invalidation}`, pad, y);
            y += lineH * 1.5;
          }
        }

        // Outlook disclaimer
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'italic 11px sans-serif';
        ctx.fillText('This is a scenario outlook, not a prediction or financial advice. Markets can move either way.', pad, y);
        y += lineH * 2;
      }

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
  }, [previewUrl, result, outlook]);

  /** Build key prices list from vision data using pure helper. */
  const keyPrices = useCallback(() => {
    if (!result?.vision) return [];
    return buildKeyPrices(result.vision as VisionResult);
  }, [result]);

  const handleOpenFullAnalysis = useCallback(() => {
    if (!result) return;
    const vision = result.vision;
    if (!vision) return;
    const symbol = vision.symbol;
    const timeframe = vision.timeframe || '15m';
    if (!isSupportedCrypto(symbol)) return;
    window.open(`/analysis?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`, '_blank');
  }, [result]);

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h2 className="section-title">Chart Screenshot Analysis</h2>
          <p className="muted-sm">
            Upload a chart screenshot to get an AI read of the trend and key prices.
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
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-text">Read from your chart:</span>
              <span className="font-mono text-accent">
                {result.vision?.symbol?.toUpperCase() ?? result.analysis.symbol?.toUpperCase() ?? userSymbol?.toUpperCase() ?? 'unknown'}
              </span>
              <span className="font-mono text-accent">
                {', ' + (result.vision?.timeframe ?? result.analysis.timeframe ?? userTimeframe ?? (result.vision?.timeframe == null ? 'Timeframe not detected' : '15m'))}
              </span>
              <span className="font-mono text-accent">
                {', last price ' +
                  (result.vision?.lastPrice != null
                    ? formatPrice(result.vision.lastPrice)
                    : result.extractedLevels.currentPrice != null
                    ? formatPrice(result.extractedLevels.currentPrice)
                    : '—')}
              </span>
            </div>
            {editMode ? (
              <div className="mt-2 flex gap-2 flex-wrap">
                <input
                  type="text"
                  value={userSymbol}
                  onChange={(e) => setUserSymbol(e.target.value.toUpperCase())}
                  className="px-2 py-1 rounded border text-sm font-mono w-20"
                  placeholder="SYMBOL"
                />
                <select
                  value={userTimeframe}
                  onChange={(e) => setUserTimeframe(e.target.value)}
                  className="px-2 py-1 rounded border text-sm font-mono w-24"
                >
                  <option value="">Timeframe not detected</option>
                  <option value="15m">15m</option>
                  <option value="1h">1h</option>
                  <option value="4h">4h</option>
                  <option value="1d">1d</option>
                  <option value="1w">1w</option>
                </select>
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

          {/* 3. Trend card */}
          <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
            <div className="flex items-center gap-3 flex-wrap">
              <span
                className={`px-3 py-1 rounded-full font-semibold text-slate-900 text-sm`}
                style={{
                  backgroundColor: biasColor(result.vision?.trend || result.extractedLevels.trend) + '20',
                  color: biasColor(result.vision?.trend || result.extractedLevels.trend),
                }}
              >
                {biasLabel(result.vision?.trend || result.extractedLevels.trend)}
              </span>
              <p className="text-sm text-text">
                {biasSentence(result.vision?.trend || result.extractedLevels.trend)}
              </p>
            </div>
          </div>

          {/* 4. Key prices list */}
          <div className="mt-4">
            <h4 className="section-title">Key Prices</h4>
            <div className="space-y-2">
              {keyPrices().map((kp, i) => (
                <div
                  key={i}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg border border-border bg-surface ${
                    kp.isCurrent ? 'bg-accent/10 border-accent/30' : ''
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: kp.color }} />
                  <span className="flex-1 text-sm font-mono text-text">{kp.label}</span>
                  <span className="text-sm font-mono text-text">{kp.price}</span>
                </div>
              ))}
              {keyPrices().length === 0 && (
                <div className="p-4 text-center text-muted text-sm">
                  No key prices detected in this screenshot.
                </div>
              )}
            </div>
          </div>

          {/* 5. Explanation */}
          <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
            <h4 className="section-title">Explanation</h4>
            <p className="text-sm text-text leading-relaxed">
              {result.analysis.explanation || 'No explanation available.'}
            </p>
          </div>

          {/* 6. Outlook (Scenarios) */}
          <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
            <h4 className="section-title">Outlook</h4>
            {outlook?.missingLevels ? (
              <p className="text-sm text-muted">Not enough clear levels for an outlook.</p>
            ) : outlook?.scenarios ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-sm">
                  <span className="font-semibold text-text">Bias:</span>
                  <span
                    className="px-2 py-1 rounded-full font-semibold text-slate-900 text-xs"
                    style={{
                      backgroundColor: biasColor(outlook.bias.toLowerCase()) + '20',
                      color: biasColor(outlook.bias.toLowerCase()),
                    }}
                  >
                    {outlook.bias}
                  </span>
                  <span className="px-2 py-1 rounded-full font-semibold text-slate-900 text-xs bg-muted/50">
                    Confidence: {outlook.biasConfidence}
                  </span>
                </div>
                <div className="space-y-2">
                  {outlook.scenarios.map((scenario, i) => (
                    <div key={i} className="p-3 bg-muted/30 rounded-lg border border-border">
                      <p className="text-sm font-medium text-text">{scenario.label}</p>
                      <p className="text-sm text-text mt-1">{scenario.level}</p>
                      <p className="text-xs text-muted mt-1">
                        Distance: {scenario.distancePoints} pts ({scenario.distancePercent}%)
                      </p>
                    </div>
                  ))}
                </div>
                {outlook.invalidation && (
                  <p className="text-sm text-muted mt-2">
                    <span className="font-medium">What would change this:</span> {outlook.invalidation}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted">Outlook unavailable.</p>
            )}
            <p className="text-xs text-muted mt-3 italic">
              This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
            </p>
          </div>

          {/* 7. Run full analysis button (for supported crypto) */}
          {result.vision && isSupportedCrypto(result.vision.symbol) && (
            <div className="mt-4 p-4 bg-surface border border-border rounded-xl">
              <button
                type="button"
                className="w-full btn"
                onClick={handleOpenFullAnalysis}
              >
                Run full ICT/SMC analysis with live data
              </button>
              <p className="text-xs text-muted text-center mt-2">
                Opens the Analysis page with live candles for {result.vision.symbol} {result.vision.timeframe || 'select timeframe first'}.
              </p>
            </div>
          )}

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