import { useState } from 'react';
import type { EngineOutput } from '../lib/api';

const MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'; // ~500 MB, one-time browser install

interface LocalExplanationProps {
  symbol: string;
  timeframe: string;
  engineOutput: EngineOutput | null;
  serverExplanation?: string | null;
}

export function LocalExplanation({
  symbol,
  timeframe,
  engineOutput,
  serverExplanation,
}: LocalExplanationProps) {
  const [text, setText] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  const explain = async () => {
    setStatus('loading');
    setError(null);
    try {
      if (!('gpu' in navigator)) throw new Error('WebGPU is not available on this device.');
      const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
      const engine = await CreateMLCEngine(MODEL);
      const response = await engine.chat.completions.create({
        messages: [{
          role: 'user',
          content: [
            'Explain this chart in 80 words or fewer. Do not give financial advice or buy/sell instructions.',
            `Market: ${symbol}; timeframe: ${timeframe}.`,
            JSON.stringify({
              trend: engineOutput?.trend ?? 'range',
              levels: engineOutput?.levels?.slice(0, 6) ?? [],
              zones: engineOutput?.zones?.slice(0, 6) ?? [],
              liquidity: engineOutput?.liquidity?.slice(0, 6) ?? [],
              structure: engineOutput?.structure?.slice(-6) ?? [],
              setups: engineOutput?.setups?.slice(0, 2) ?? [],
            }),
          ].join('\n'),
        }],
        temperature: 0.2,
        max_tokens: 180,
      });
      const output = response.choices[0]?.message.content?.trim();
      if (!output) throw new Error('The on-device model returned no explanation.');
      setText(output);
      setStatus('ready');
    } catch (err) {
      setStatus('error');
      const msg = err instanceof Error ? err.message : 'On-device explanation unavailable.';
      setError(msg);
    }
  };

  const retry = () => {
    setError(null);
    setStatus('idle');
    setText(null);
  };

  return (
    <div className="local-explanation">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void explain()} disabled={status === 'loading'}>
        {status === 'loading' ? 'Loading on-device model...' : 'Explanation'}
      </button>
      <span className="muted-sm">One-time ~500 MB model install in your browser. After that, unlimited free AI chats — no API key needed.</span>
      {serverExplanation && (
        <p className="muted-sm">{serverExplanation}</p>
      )}
      {text && <p className="muted-sm">{text}</p>}
      {error && (
        <div className="explanation-error">
          <p className="error-text">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void retry()}>
            Retry
          </button>
        </div>
      )}
      {!text && !error && !serverExplanation && (
        <p className="muted-sm">Run "Save &amp; Run Analysis" to get a server explanation, or click "Explanation" for an on-device summary.</p>
      )}
    </div>
  );
}
