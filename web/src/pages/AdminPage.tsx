import { Link } from 'react-router-dom';
import { Shield, ArrowLeft } from 'lucide-react';
import { useAuthContext } from '../App';
import { AdminDashboard } from '../components/AdminDashboard';
import { Button } from '../components/ui';
import { Head } from '../components/Head';

export function AdminPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AdminPage requires authenticated user');

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
      <Head
        title="Admin Dashboard"
        description="Arcametra admin dashboard for super admins: user management, audit logs, data health, payments, and configuration."
        path="/admin"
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
            <Link to="/admin" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Admin</Link>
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

      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg">
        <AdminDashboard
          accessToken={accessToken}
          onMeUpdated={async () => {
            // Refresh handled by Supabase auth listener re-fetching me
          }}
          onSignOut={handleSignOut}
        />
      </main>
    </div>
  );
}