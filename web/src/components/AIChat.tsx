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
  const STORAGE_KEY = 'arcametra:webllm:ready';

  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready' | 'error'>('idle');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [hasCheckedStorage, setHasCheckedStorage] = useState(false);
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
          setDownloadProgress(Math.round(p * 100));
          if (p >= 1) {
            // Progress reached 1.0 — engine is ready (may have been loaded from cache)
            setStatus('ready');
            setDownloadProgress(100);
            localStorage.setItem(STORAGE_KEY, '1');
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
      localStorage.setItem(STORAGE_KEY, '1');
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
    // On first mount, check localStorage to see if the model was already downloaded.
    // This prevents re-downloading the ~500 MB model every time the page is revisited.
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === '1') {
      initializedRef.current = true;
      setStatus('ready');
      setDownloadProgress(100);
    }
    setHasCheckedStorage(true);

    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
        initTimeoutRef.current = null;
      }
    };
  }, []);

  const startDownload = useCallback(() => {
    if (status === 'ready' || status === 'downloading' || initializedRef.current) return;
    void initEngine();
  }, [status, initEngine]);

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
    <section className="card">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">AI Chat (WebLLM)</h2>
        <span
          className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
            status === 'ready'
              ? 'bg-green-500/20 text-green-400 border border-green-500/30'
              : status === 'downloading'
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                : status === 'error'
                  ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                  : 'bg-surface text-muted border border-border'
          }`}
        >
          {status === 'ready' ? 'Ready' : status === 'downloading' ? 'Downloading...' : status === 'error' ? 'Unavailable' : 'Not downloaded'}
        </span>
      </div>

      {status === 'idle' && (
        <div className="p-4 bg-surface border border-border rounded-xl mb-4 text-center">
          <p className="text-muted text-sm mb-3">
            The AI model (~500 MB) runs entirely in your browser via WebGPU. It downloads once and is
            cached locally — no API key, no server calls, unlimited free chats.
          </p>
          <button
            type="button"
            onClick={startDownload}
            disabled={status !== 'idle'}
            className="w-full py-3 bg-accent text-slate-900 rounded-xl font-semibold hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {(status as string) === 'downloading' ? 'Downloading...' : (status as string) === 'ready' ? 'Downloaded' : 'Download AI Model'}
          </button>        </div>
      )}

      {status === 'downloading' && (
        <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl mb-4">
          <p className="text-sm text-blue-400 mb-2">Downloading AI model (~500 MB). This happens once per browser.</p>
          <div className="w-full bg-surface/50 rounded-full h-2 mb-2 overflow-hidden">
            <div
              className="h-full bg-accent rounded-full transition-all duration-300"
              style={{ width: `${Math.min(downloadProgress, 100)}%` }}
            />
          </div>
          <p className="text-xs text-muted">{downloadProgress}% downloaded</p>
          <p className="text-xs text-muted mt-1">
            Keep this tab open — closing it may cancel the download.
          </p>
        </div>
      )}

      {status === 'error' && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl mb-4">
          <p className="text-sm text-red-400 mb-2">{error}</p>
          <button
            type="button"
            onClick={() => {
              initializedRef.current = false;
              setError(null);
              void initEngine();
            }}
            className="text-sm text-blue-400 hover:underline"
          >
            Retry download
          </button>
        </div>
      )}

      {status === 'ready' && (
        <>
          <div className="h-64 overflow-y-auto border border-border rounded-xl bg-surface/50 p-3 mb-4 space-y-3">
            {messages.length === 0 && (
              <p className="text-muted text-sm text-center py-4">
                No messages yet. Ask about ICT/SMC, market structure, news, or trading concepts.
              </p>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`flex flex-col gap-1 ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}>
                <span className="text-xs text-muted">
                  {msg.role === 'user' ? 'You' : 'Arcametra AI'}
                </span>
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-lg rounded-tr-none ${
                    msg.role === 'user'
                      ? 'bg-accent text-slate-900 rounded-tl-none'
                      : 'bg-surface border border-border rounded-tl-none'
                  }`}
                >
                  <p className="text-sm">{msg.content}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-2 border-t border-border pt-4">
            <input
              className="flex-1 px-3 py-2 bg-surface/50 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-accent"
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
              disabled={sending || !input.trim()}
              onClick={() => void sendMessage()}
              className="px-4 py-2 bg-accent text-slate-900 rounded-xl font-semibold hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors text-sm"
            >
              {sending ? 'Sending...' : 'Send'}
            </button>
            <button
              type="button"
              onClick={() => resetChat()}
              className="px-4 py-2 bg-surface border border-border rounded-xl text-sm text-muted hover:bg-surface/80 transition-colors"
            >
              Clear
            </button>
          </div>

          <p className="text-xs text-muted text-center mt-3">
            Disclaimer: Arcametra AI provides general trading information only. Not financial advice.
          </p>
        </>
      )}
    </section>
  );
}
