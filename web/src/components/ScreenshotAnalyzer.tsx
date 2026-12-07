import { useCallback, useMemo, useRef, useState } from 'react';
import { AnalysisChart } from './AnalysisChart';
import type { CandleItem, EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot } from '../lib/api';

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
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);

      const res = await uploadScreenshot(accessToken, base64, file.type);

      setResult(res);
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Screenshot analysis failed');
      }
    } finally {
      setUploading(false);
    }
  }, [accessToken, file]);

  const engineOutput = useMemo<EngineOutput | null>(() => {
    if (!result?.analysis?.result_json) return null;
    return result.analysis.result_json as EngineOutput;
  }, [result]);

  // Convert engine candles to frontend CandleItem format
  const candlesFromAnalysis = useMemo<CandleItem[]>(() => {
    // The screenshot analysis synthesizes candles; we don't return them in the
    // API response, so we show the chart using the extracted levels context.
    // The AnalysisChart will render raw candles only if provided; here we pass
    // an empty array and let the engine output drive the overlays.
    return [];
  }, [result]);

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
          {previewUrl && (
            <div className="image-preview">
              <img src={previewUrl} alt="Uploaded chart" />
              <p className="muted-sm">{file?.name} · {((file?.size ?? 0) / 1024 / 1024).toFixed(2)} MB</p>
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
          <p className="muted-sm">
            {result.disclaimer}
          </p>
        </div>
      )}

      {result && engineOutput ? (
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
      ) : null}

      {result && !engineOutput && (
        <p className="muted-sm">
          ICT/SMC analysis did not produce qualified setups from the extracted
          chart data. The screenshot was still processed ({result.source}).
        </p>
      )}
    </section>
  );
}
