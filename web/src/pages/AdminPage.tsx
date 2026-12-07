import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';
import { AdminDashboard } from '../components/AdminDashboard';

export function AdminPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AdminPage requires authenticated user');

  return (
    <section className="page-admin card stack">
      <div className="row-between">
        <div>
          <h1>Admin Dashboard</h1>
          <p className="muted-sm">Manage users, plans, bans, and audit log.</p>
        </div>
        <Link to="/analysis" className="btn btn-secondary">
          ← Back to Analysis
        </Link>
      </div>
      <AdminDashboard
        accessToken={accessToken}
        onMeUpdated={async () => {
          // Refresh handled by Supabase auth listener re-fetching me
        }}
        onSignOut={handleSignOut}
      />
    </section>
  );
}
