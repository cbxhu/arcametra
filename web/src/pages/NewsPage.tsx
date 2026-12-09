import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Newspaper, ArrowLeft, Calendar, MessageCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import { NewsPanel } from '../components/NewsPanel';
import { CalendarPanel } from '../components/CalendarPanel';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui';

interface Tab {
  id: string;
  label: string;
  icon: React.ElementType;
}

const TABS: Tab[] = [
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'headlines', label: 'Headlines', icon: MessageCircle },
];

export function NewsPage() {
  const { session, me } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('NewsPage requires authenticated user');

  const [activeTab, setActiveTab] = useState<string>('calendar');

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute inset-0 -z-10 bg-[url('https://images.unsplash.com/photo-1611993690334-e3e856326262?ixlib=rb-4.0.3&auto=format&fit=crop&w=1920&q=80')] bg-cover bg-center opacity-5 blur-sm" />

      <Card variant="glass">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
            <Newspaper className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Market News</CardTitle>
            <CardDescription>Economic calendar events and market headlines from free RSS sources.</CardDescription>
          </div>
        </CardHeader>

        {/* Tab navigation */}
        <div className="flex gap-1 px-2 pb-1">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab.id
                  ? 'bg-accent text-slate-900 border border-accent'
                  : 'bg-transparent text-muted border-border hover:bg-surface/50'
              }`}
            >
              <tab.icon className="w-4 h-4 shrink-0" />
              {tab.label}
            </button>
          ))}
        </div>

        <CardContent className="pt-0">
          {activeTab === 'calendar' ? (
            <CalendarPanel accessToken={accessToken} />
          ) : (
            <NewsPanel accessToken={accessToken} />
          )}
        </CardContent>

        <CardFooter className="pt-4 border-t border-border/50 flex items-center justify-between">
          <Link to="/analysis" className="text-accent hover:underline text-sm flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> Back to Analysis
          </Link>
        </CardFooter>
      </Card>
    </section>
  );
}
