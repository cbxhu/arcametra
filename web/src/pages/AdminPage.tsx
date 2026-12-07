import { Link } from 'react-router-dom';
import { Users, Shield, List, ArrowLeft } from 'lucide-react';
import { useAuthContext } from '../App';
import { AdminDashboard } from '../components/AdminDashboard';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui';

export function AdminPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AdminPage requires authenticated user');

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card>
        <CardHeader className="flex items-center gap-3">
          <Shield className="w-6 h-6 text-accent" />
          <div>
            <CardTitle className="text-xl">Admin Dashboard</CardTitle>
            <CardDescription>
              Manage users, plans, bans, and audit log.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex items-center justify-between pt-0">
          <Link to="/analysis" className="text-accent hover:underline text-sm flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> Back to Analysis
          </Link>
        </CardContent>
        <CardContent className="pt-0">
          <AdminDashboard
            accessToken={accessToken}
            onMeUpdated={async () => {
              // Refresh handled by Supabase auth listener re-fetching me
            }}
            onSignOut={handleSignOut}
          />
        </CardContent>
      </Card>
    </section>
  );
}
