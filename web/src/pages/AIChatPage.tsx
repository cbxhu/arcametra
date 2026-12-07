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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card className="flex flex-col gap-4">
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-3">
            <MessageSquare className="w-6 h-6 text-accent" />
            <div>
              <CardTitle className="text-sm">AI Chat</CardTitle>
              <p className="text-muted text-sm">Trading assistant powered by WebLLM (on-device)</p>
            </div>
          </div>
          <Link to="/analysis" className="btn btn-secondary btn-sm">
            <Bot className="w-4 h-4 mr-1" /> Back to Analysis
          </Link>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-4">
              <Card className="p-4">
                <CardHeader>
                  <CardTitle className="text-xs">How it works</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="text-sm text-muted space-y-3">
                    <li className="flex items-start gap-2">
                      <Zap className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                      <span>
                        The model (~500 MB) runs entirely in your browser via WebGPU.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-success mt-0.5 shrink-0" />
                      <span>No API key, no server calls, unlimited free chats.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Bot className="w-4 h-4 text-muted mt-0.5 shrink-0" />
                      <span>Ask about ICT/SMC, market structure, news, or trading concepts.</span>
                    </li>
                  </ul>
                </CardContent>
              </Card>
              <Card className="p-4">
                <CardHeader>
                  <CardTitle className="text-xs">Current context</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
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
