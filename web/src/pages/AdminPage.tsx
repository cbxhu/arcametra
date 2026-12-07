import { Link } from 'react-router-dom';
import { Shield, ArrowLeft } from 'lucide-react';
import { useAuthContext } from '../App';
import { AdminDashboard } from '../components/AdminDashboard';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui';

export function AdminPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AdminPage requires authenticated user');

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      <Card variant="glass">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
            <Shield className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Admin Dashboard</CardTitle>
            <CardDescription>Manage users, plans, bans, and audit log.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <AdminDashboard
            accessToken={accessToken}
            onMeUpdated={async () => {
              // Refresh handled by Supabase auth listener re-fetching me
            }}
            onSignOut={handleSignOut}
          />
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
