import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Newspaper, ArrowLeft, Calendar, MessageCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import { NewsPanel } from '../components/NewsPanel';
import { CalendarPanel } from '../components/CalendarPanel';
import { Button, Card, AdminTab } from '../components/ui';
import { Head } from '../components/Head';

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
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('NewsPage requires authenticated user');

  const [activeTab, setActiveTab] = useState<string>('calendar');

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
      <Head
        title="Market News"
        description="Economic calendar events and market headlines from free RSS sources. NFP, CPI, FOMC, GDP, and more."
        path="/news"
        noIndex
      />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/analysis" className="flex items-center gap-gutter-sm">
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/analysis" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Analysis</Link>
            <Link to="/news" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">News</Link>
            <Link to="/ai-chat" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">AI Chat</Link>
            <Link to="/profile" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Profile</Link>
            <Link to="/plans" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Plans</Link>
            {me?.plan?.isSuperAdmin && (
              <Link to="/admin" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Admin</Link>
            )}
            <Link to="/contact" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <span className="font-mono text-label-sm text-dark-on-surface-variant hidden sm:block">
              {me?.profile?.email ?? 'trader@arcametra.app'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md">
          <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Workspace
          </Link>
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">article</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Market News</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">Economic calendar events and market headlines from free RSS sources</p>
            </div>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex gap-gutter-xs overflow-x-auto no-scrollbar pb-gutter-xs" role="tablist">
          {TABS.map((tab) => (
            <AdminTab
              key={tab.id}
              variant={activeTab === tab.id ? 'active' : 'default'}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              aria-selected={activeTab === tab.id}
              icon={<tab.icon className="w-4 h-4" aria-hidden="true" />}
            >
              {tab.label}
            </AdminTab>
          ))}
        </div>

        {/* Tab Panels */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            {activeTab === 'calendar' ? (
              <CalendarPanel accessToken={accessToken} />
            ) : (
              <NewsPanel accessToken={accessToken} />
            )}
          </div>
        </Card>
      </main>
    </div>
  );
}