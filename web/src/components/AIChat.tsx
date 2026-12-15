import { useCallback, useState } from 'react';
import { useAuthContext } from '../App';
import { webEnv } from '../config/env';
import type { ApiError } from '../lib/api';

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
  const { session } = useAuthContext();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accessToken = session?.access_token ?? '';

  const SYSTEM_PROMPT = `You are Arcametra's trading assistant. You answer questions about markets, ICT/SMC concepts, trading education, and the Arcametra platform.
Keep answers short, clear, and practical. Do NOT give financial advice, buy/sell signals, or price predictions.
Always end with a reminder that this is not financial advice.
Current context: ${context?.symbol ? `symbol=${context.symbol}, ` : ''}${context?.timeframe ? `timeframe=${context.timeframe}, ` : ''}${context?.trend ? `trend=${context.trend}, ` : ''}${context?.recentNews ? `recent news: ${context.recentNews}` : ''}`;

  const handleSendMessage = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = { role: 'user', content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);
    setError(null);

    const chartSummary = [
      context?.symbol ? `symbol=${context.symbol}` : null,
      context?.timeframe ? `timeframe=${context.timeframe}` : null,
      context?.trend ? `trend=${context.trend}` : null,
      context?.recentNews ? `news=${context.recentNews}` : null,
    ].filter(Boolean).join(', ');

    try {
      const response = await fetch(`${webEnv.apiUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          messages: [...messages, userMsg],
          chartSummary: chartSummary || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        const apiError = data as ApiError;
        throw new Error(apiError.message || 'Chat request failed');
      }

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply },
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Chat failed. Please try again.';
      setError(message);
    } finally {
      setSending(false);
    }
  }, [input, sending, messages, context, accessToken]);

  const resetChat = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return (
    <div className="flex flex-col h-full bg-slate-900/50 rounded-xl border border-slate-700 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">AI Assistant</h3>
        <span className="text-xs text-slate-400">Not financial advice</span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4" role="log" aria-live="polite">
        {messages.length === 0 && (
          <div className="text-center text-slate-500 py-8">
            <p className="text-sm">Ask me about markets, ICT/SMC concepts, or how to use Arcametra.</p>
          </div>
        )}
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[80%] px-4 py-2 rounded-2xl text-sm ${
                msg.role === 'user'
                  ? 'bg-blue-600 text-white rounded-br-none'
                  : 'bg-slate-800 text-white rounded-bl-none'
              }`}
            >
              {msg.content}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="bg-slate-800 text-white px-4 py-2 rounded-2xl rounded-bl-none animate-pulse">
              <span className="flex space-x-1">
                <span>.</span><span>.</span><span>.</span>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="px-4 py-2 bg-red-500/10 border border-red-500/20 text-red-400 text-xs text-center">
          {error}
        </div>
      )}

      {/* Input */}
      <div className="px-4 py-3 border-t border-slate-700">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSendMessage())}
            placeholder="Ask a question..."
            disabled={sending}
            className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-4 py-2 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:opacity-50"
            aria-label="Chat message"
          />
          <button
            onClick={handleSendMessage}
            disabled={sending || !input.trim()}
            className="bg-blue-600 hover:bg-blue-500 disabled:bg-slate-600 disabled:cursor-not-allowed text-white px-4 py-2 rounded-lg font-medium transition-colors"
            aria-label="Send message"
          >
            Send
          </button>
        </div>
        <div className="flex justify-between items-center mt-2">
          <button
            onClick={resetChat}
            className="text-xs text-slate-400 hover:text-slate-300"
          >
            Clear chat
          </button>
        </div>
      </div>
    </div>
  );
}
