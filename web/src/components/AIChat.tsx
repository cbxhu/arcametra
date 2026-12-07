import { useCallback, useState } from 'react';
import { useWebLLM } from '../lib/useWebLLM';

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
  const {
    status,
    downloadProgress,
    error,
    engine,
    isWebGPUAvailable,
    startDownload,
    sendMessage,
    retry,
  } = useWebLLM();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const SYSTEM_PROMPT = `You are Arcametra's trading assistant. You talk about markets, ICT/SMC concepts (order blocks, fair value gaps, liquidity, BOS, CHoCH, structure), crypto, forex, gold, and economic news.
Keep answers short, clear, and practical. Do NOT give financial advice, buy/sell signals, or tell the user what to trade. Always end with a reminder that this is not financial advice.
Current context: ${context?.symbol ? `symbol=${context.symbol}, ` : ''}${context?.timeframe ? `timeframe=${context.timeframe}, ` : ''}${context?.trend ? `trend=${context.trend}, ` : ''}${context?.recentNews ? `recent news: ${context.recentNews}` : ''}`;

  const handleSendMessage = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = { role: 'user', content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const output = await sendMessage(SYSTEM_PROMPT, [...messages, userMsg]);
      setMessages((prev) => [...prev, { role: 'assistant', content: output }]);
    } catch (err) {
      // Error is handled by the hook internally; just reset sending state
    } finally {
      setSending(false);
    }
  }, [input, sending, messages, sendMessage]);

  const resetChat = useCallback(() => {
    setMessages([]);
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
            disabled={status !== 'idle' || !isWebGPUAvailable}
            className="w-full py-3 bg-accent text-slate-900 rounded-xl font-semibold hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {(status as string) === 'downloading' ? 'Downloading...' : (status as string) === 'ready' ? 'Downloaded' : 'Download AI Model'}
          </button>
          {!isWebGPUAvailable && (
            <p className="text-xs text-red-400 mt-2">
              WebGPU is not available on this browser. AI chat requires Chrome/Edge with WebGPU support.
            </p>
          )}
        </div>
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
            onClick={retry}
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
                if (e.key === 'Enter' && !sending) void handleSendMessage();
              }}
              disabled={sending || !engine}
            />
            <button
              type="button"
              disabled={sending || !input.trim() || !engine}
              onClick={() => void handleSendMessage()}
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
