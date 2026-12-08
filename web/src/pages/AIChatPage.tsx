import { useState } from 'react';
import { useAuthContext } from '../App';
import { AIChat } from '../components/AIChat';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui';
import { Link } from 'react-router-dom';
import { Bot, MessageSquare, Zap, ShieldCheck } from 'lucide-react';

export function AIChatPage() {
  const { me } = useAuthContext();
  const [context, setContext] = useState<{
    symbol?: string;
    timeframe?: string;
    trend?: string;
    recentNews?: string;
  }>({});

  if (!me) throw new Error('AIChatPage requires authenticated user');

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      <Card variant="glass">
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
              <MessageSquare className="w-5 h-5 text-slate-900" />
            </div>
            <div>
              <CardTitle className="text-xl text-gradient">AI Chat</CardTitle>
              <p className="text-muted text-sm">Trading assistant — on-device WebLLM with cloud fallback</p>
            </div>
          </div>
          <Link to="/analysis" className="text-accent hover:underline text-sm flex items-center gap-1">
            <Bot className="w-4 h-4" /> Back to Analysis
          </Link>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-4">
              <Card variant="elevated" className="p-5">
                <CardHeader>
                  <CardTitle className="text-xs uppercase tracking-wider text-muted">How it works</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="text-sm text-muted space-y-4">
                    <li className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-accent/10 flex items-center justify-center text-accent shrink-0">
                        <Zap className="w-4 h-4" />
                      </div>
                      <span>
                        The model (~500 MB) runs entirely in your browser via WebGPU.
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 shrink-0">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <span>
                        No API key, no server calls, unlimited free chats.
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-surface flex items-center justify-center text-muted shrink-0">
                        <Bot className="w-4 h-4" />
                      </div>
                      <span>
                        Ask about ICT/SMC, market structure, news, or trading concepts.
                      </span>
                    </li>
                  </ul>
                </CardContent>
              </Card>
              <Card variant="elevated" className="p-5">
                <CardHeader>
                  <CardTitle className="text-xs uppercase tracking-wider text-muted">Current context</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted">Symbol</span>
                    <span className="text-text font-mono">{context.symbol || '—'}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted">Timeframe</span>
                    <span className="text-text font-mono">{context.timeframe || '—'}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted">Trend</span>
                    <span className="text-text font-mono capitalize">{context.trend || '—'}</span>
                  </div>
                </CardContent>
              </Card>
            </div>
            <div className="lg:col-span-9">
              <AIChat context={context} />
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
