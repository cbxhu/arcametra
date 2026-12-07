import { useCallback, useEffect, useRef, useState } from 'react';

const MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'; // ~500 MB, one-time browser install

// NOTE: AI chat uses WebLLM (on-device, via WebGPU) exclusively. No Gemini,
// no server API calls, no API key is consumed. Gemini is used only as a
// fallback for chart explanations, never for chatting.

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AIChatProps {
  context?: {
    symbol?: string;
    timeframe?: string;
    trend?: string;
    recentNews?: string;
  };
}

export function AIChat({ context }: AIChatProps = {}) {
  const [status, setStatus] = useState<
    'idle' | 'downloading' | 'ready' | 'error'
  >('idle');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const engineRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const initializedRef = useRef(false);
  const initTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const SYSTEM_PROMPT = `You are Arcametra's trading assistant. You talk about markets, ICT/SMC concepts (order blocks, fair value gaps, liquidity, BOS, CHoCH, structure), crypto, forex, gold, and economic news.
Keep answers short, clear, and practical. Do NOT give financial advice, buy/sell signals, or tell the user what to trade. Always end with a reminder that this is not financial advice.
Current context: ${context?.symbol ? `symbol=${context.symbol}, ` : ''}${context?.timeframe ? `timeframe=${context.timeframe}, ` : ''}${context?.trend ? `trend=${context.trend}, ` : ''}${context?.recentNews ? `recent news: ${context.recentNews}` : ''}`;

  const initEngine = useCallback(async () => {
    if (initializedRef.current) return;
    if (!('gpu' in navigator)) {
      setStatus('error');
      setError('WebGPU is not available on this device. AI chat requires a browser with WebGPU support.');
      return;
    }
    setStatus('downloading');
    setError(null);
    initializedRef.current = true;

    // Safety timeout: if model doesn't settle within 60s, stop showing download UI
    initTimeoutRef.current = setTimeout(() => {
      if (mountedRef.current && status === 'downloading') {
        setError('Model download is taking longer than expected. Please check your connection and try again.');
      }
    }, 60000);

    try {
      const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
      const engine = await CreateMLCEngine(MODEL, {
        initProgressCallback: (report: any) => {
          if (!mountedRef.current) return;
          const p = report?.progress ?? 0;
          setDownloadProgress(p);
          if (p >= 1) {
            // Progress reached 1.0 — engine is ready (may have been loaded from cache)
            setStatus('ready');
            setDownloadProgress(100);
            if (initTimeoutRef.current) {
              clearTimeout(initTimeoutRef.current);
              initTimeoutRef.current = null;
            }
          }
        },
      });
      if (!mountedRef.current) return;
      engineRef.current = engine;
      setStatus('ready');
      setDownloadProgress(100);
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
        initTimeoutRef.current = null;
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Failed to load AI chat model.');
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
        initTimeoutRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void initEngine();
    return () => {
      mountedRef.current = false;
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
        initTimeoutRef.current = null;
      }
    };
  }, [initEngine]);

  const sendMessage = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || sending || !engineRef.current) return;

    const userMsg: ChatMessage = { role: 'user', content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const response = await engineRef.current.chat.completions.create({
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...messages.slice(-10),
          userMsg,
        ],
        temperature: 0.4,
        max_tokens: 300,
      });
      const output = response.choices[0]?.message.content?.trim();
      if (!output) throw new Error('The AI model returned no response.');
      setMessages((prev) => [...prev, { role: 'assistant', content: output }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI chat response failed.');
    } finally {
      setSending(false);
    }
  }, [input, sending, messages]);

  const resetChat = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return (
    <section className="card stack ai-chat">
      <div className="row-between">
        <h2>AI Chat (WebLLM)</h2>
        <span className="muted-sm" style={{ fontSize: '11px' }}>On-device via WebGPU — no API key, no server calls</span>
        <span className="badge" title={status}>
          {status === 'ready' ? 'Ready' : status === 'downloading' ? 'Downloading model...' : status === 'error' ? 'Unavailable' : 'Initializing...'}
        </span>
      </div>

      {status === 'downloading' && (
        <div className="ai-download">
          <div className="muted-sm">Downloading AI model (~500 MB). This happens once per browser.</div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.min(downloadProgress, 100)}%` }} />
          </div>
          <p className="muted-sm">{Math.round(downloadProgress)}% downloaded</p>
        </div>
      )}

      {status === 'error' && (
        <div className="ai-error">
          <p className="error-text">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
            initializedRef.current = false;
            void initEngine();
          }}>
            Retry
          </button>
        </div>
      )}

      {status === 'ready' && (
        <>
          <div className="ai-messages" ref={undefined}>
            {messages.length === 0 && (
              <p className="muted-sm">No messages yet. Ask about ICT/SMC, market structure, news, or trading concepts.</p>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`ai-message ai-${msg.role}`}>
                <strong className="muted-sm">{msg.role === 'user' ? 'You' : 'Arcametra AI'}</strong>
                <p className="ai-content">{msg.content}</p>
              </div>
            ))}
          </div>

          <div className="ai-input-row">
            <input
              className="ai-input"
              type="text"
              placeholder="Ask about trading, ICT/SMC, markets, or news..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
                if (e.key === 'Enter' && !sending) void sendMessage();
              }}
              disabled={sending}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={sending || !input.trim()}
              onClick={() => void sendMessage()}
            >
              {sending ? 'Sending...' : 'Send'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => resetChat()}
            >
              Clear
            </button>
          </div>

          <p className="muted-sm">
            Disclaimer: Arcametra AI provides general trading information only. Not financial advice. Always do your own research before trading.
          </p>
        </>
      )}
    </section>
  );
}
