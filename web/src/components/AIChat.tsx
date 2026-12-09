import { useCallback, useState } from 'react';
import { useAuthContext } from '../App';
import { useWebLLMChat, type ChatEngine } from '../lib/useWebLLMChat';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  engine?: ChatEngine;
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
  const { session } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  const {
    engine,
    engineReason,
    cloudNoteShown,
    status,
    downloadProgress,
    error,
    isWebGPUAvailable,
    startDownload,
    sendMessage,
    retry,
    reset,
    debugInfo,
  } = useWebLLMChat(accessToken);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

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

    const chartSummary = [
      context?.symbol ? `symbol=${context.symbol}` : null,
      context?.timeframe ? `timeframe=${context.timeframe}` : null,
      context?.trend ? `trend=${context.trend}` : null,
      context?.recentNews ? `news=${context.recentNews}` : null,
    ].filter(Boolean).join(', ');

    try {
      const { text, engine: usedEngine } = await sendMessage(
        SYSTEM_PROMPT,
        [...messages, userMsg],
        chartSummary || undefined,
      );
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: text, engine: usedEngine },
      ]);
      setChatError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloud chat failed.';
      // Try to extract error code from the error message if it's a JSON response
      let displayError = message;
      try {
        const parsed = JSON.parse(message);
        if (parsed.code) {
          displayError = `${parsed.code}: ${parsed.message || message}`;
        }
      } catch {
        // Not JSON, use message as-is
      }
      setChatError(displayError);
    } finally {
      setSending(false);
    }
  }, [input, sending, messages, sendMessage, context]);

  const resetChat = useCallback(() => {
    setMessages([]);
    reset();
  }, [reset]);

  const showCloudNote = cloudNoteShown && engine === 'cloud';

  const statusVariant = (status: string) => {
    if (status === 'ready') return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20 badge-pulse';
    if (status === 'downloading') return 'text-blue-400 bg-blue-500/10 border-blue-500/20 badge-pulse-blue';
    if (status === 'error') return 'text-red-400 bg-red-500/10 border-red-500/20 badge-pulse';
    return 'text-slate-400 bg-slate-500/10 border-slate-500/20';
  };

  const isDebug = typeof window !== 'undefined' && window.location.search.includes('debug=1');

  return (
    <section className="alive-card p-0">
      <div className="p-5">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
              <svg className="w-4 h-4 text-slate-900" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            </div>
            <h2 className="text-lg font-semibold text-gradient">AI Chat</h2>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${statusVariant(status)}`}>
            {status === 'ready' ? 'Ready' : status === 'downloading' ? 'Downloading...' : status === 'error' ? 'Unavailable' : 'Not downloaded'}
          </span>
        </div>

        {/* Not downloaded state */}
        {status === 'idle' && (
          <div className="p-5 rounded-2xl border border-dashed border-border bg-surface/50 mb-5 text-center animate-in fade-in slide-in-from-bottom-4">
            <div className="w-12 h-12 rounded-full bg-accent/10 flex items-center justify-center text-accent mx-auto mb-3">
              <svg className="w-6 h-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
            </div>
            <p className="text-muted text-sm mb-4">
              The AI model (~500 MB) runs entirely in your browser via WebGPU. It downloads once and is
              cached locally — no API key, no server calls, unlimited free chats.
            </p>
            <button
              type="button"
              onClick={startDownload}
              disabled={status !== 'idle' || !isWebGPUAvailable}
              className="w-full py-3.5 btn-primary text-sm font-semibold"
            >
              Enable on-device AI
            </button>
            {!isWebGPUAvailable && (
              <p className="text-xs text-red-400 mt-3">
                WebGPU is not available on this browser. AI chat uses the cloud instead.
              </p>
            )}
          </div>
        )}

        {/* Downloading state */}
        {status === 'downloading' && (
          <div className="p-5 rounded-2xl border border-blue-500/20 bg-blue-500/5 mb-5">
            <p className="text-sm text-blue-400 mb-3">
              Downloading AI model (~500 MB). This happens once per browser.
            </p>
            <div className="w-full h-2.5 rounded-full bg-surface border border-border mb-2 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-accent to-blue-600 rounded-full transition-all duration-300 animate-[shimmer_1.5s_infinite]"
                style={{ width: `${Math.min(downloadProgress, 100)}%` }}
              />
            </div>
            <p className="text-xs text-muted">{downloadProgress}% downloaded</p>
            <p className="text-xs text-muted mt-1">
              Keep this tab open — closing it may cancel the download.
            </p>
          </div>
        )}

        {/* Error state */}
        {status === 'error' && (
          <div className="p-5 rounded-2xl border border-red-500/20 bg-red-500/5 mb-5">
            <p className="text-sm text-red-400 mb-3">{error}</p>
            <button
              type="button"
              onClick={retry}
              className="text-sm text-blue-400 hover:underline font-medium"
            >
              Retry download
            </button>
            <p className="text-xs text-muted mt-3">
              Cloud chat is still available — send a message to use it.
            </p>
          </div>
        )}

        {/* Messages area */}
        <div className="h-72 overflow-y-auto border border-border rounded-2xl bg-surface/50 p-4 mb-5 space-y-4">
          {messages.length === 0 && (
            <p className="text-muted text-sm text-center py-8">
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
                className={`max-w-[85%] px-4 py-2.5 rounded-2xl ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-br from-accent to-blue-600 text-slate-900 rounded-tl-none shadow-lg shadow-accent/25'
                    : 'bg-surface border border-border rounded-tr-none'
                }`}
              >
                <p className="text-sm leading-relaxed">{msg.content}</p>
                {msg.role === 'assistant' && msg.engine && (
                  <p className={`text-[10px] uppercase tracking-wider mt-1 ${
                    msg.engine === 'on-device'
                      ? 'text-emerald-400 font-semibold'
                      : 'text-blue-400 font-semibold'
                  }`}>
                    {msg.engine === 'on-device' ? 'On-device' : 'Cloud'}
                  </p>
                )}
                {msg.role === 'assistant' && msg.engine === 'cloud' && showCloudNote && i === messages.length - 1 && (
                  <p className="text-[10px] text-blue-300 mt-1">
                    Cloud mode sends your messages to our server and NVIDIA's API.
                  </p>
                )}
              </div>
            </div>
          ))}
          {chatError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm mb-2">
              {chatError}
            </div>
          )}
        </div>

        {/* Input area */}
        <div className="flex gap-2 border-t border-border pt-4">
          <input
            className="flex-1 px-4 py-3 rounded-xl bg-surface border border-border text-sm focus:outline-none focus:ring-2 focus:ring-accent transition-all duration-200"
            type="text"
            placeholder="Ask about trading, ICT/SMC, markets, or news..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
              if (e.key === 'Enter' && !sending) void handleSendMessage();
            }}
            disabled={sending}
          />
          <button
            type="button"
            disabled={sending || !input.trim()}
            onClick={() => void handleSendMessage()}
            className="px-5 py-3 btn-primary text-sm font-semibold"
          >
            {sending ? 'Sending...' : 'Send'}
          </button>
          <button
            type="button"
            onClick={resetChat}
            className="px-5 py-3 rounded-xl bg-surface border border-border text-sm text-muted hover:bg-surface/80 transition-colors"
          >
            Clear
          </button>
        </div>

        <p className="text-xs text-muted text-center mt-4">
          Disclaimer: Arcametra AI provides general trading information only. Not financial advice.
        </p>

        {isDebug && (
          <div className="mt-4 p-3 rounded-xl bg-surface border border-border/30 text-xs text-muted">
            <div className="font-semibold mb-1">Debug (chat):</div>
            <div className="break-all">{debugInfo}</div>
          </div>
        )}
      </div>
    </section>
  );
}
