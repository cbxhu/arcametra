import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

export function ProfilePage() {
  const { me, handleSignOut } = useAuthContext();
  if (!me) throw new Error('ProfilePage requires authenticated user');

  const { profile, plan, quota } = me;

  return (
    <section className="page-profile card stack">
      <div className="row-between">
        <div>
          <h1>Profile</h1>
          <p className="muted-sm">Your account details and subscription information.</p>
        </div>
        <Link to="/analysis" className="btn btn-secondary">
          ← Back to Analysis
        </Link>
      </div>

      <div className="status-box">
        <h2 className="section-title">Account</h2>
        <div className="status-row">
          <span>Email</span>
          <strong>{profile.email}</strong>
        </div>
        <div className="status-row">
          <span>Member since</span>
          <strong>{formatDate(profile.createdAt)}</strong>
        </div>
        <div className="status-row">
          <span>Telegram user ID</span>
          <strong>{profile.telegramUserId ?? 'Not linked'}</strong>
        </div>
      </div>

      <div className="status-box">
        <h2 className="section-title">Plan</h2>
        <div className="status-row">
          <span>Plan</span>
          <strong>
            {plan.effective === 'max' ? 'Max ($50/mo)' : plan.effective === 'pro' ? 'Pro ($10/mo)' : 'Free'}
          </strong>
        </div>
        <div className="status-row">
          <span>Stored plan</span>
          <strong>{plan.stored}</strong>
        </div>
        {plan.planExpiresAt && (
          <div className="status-row">
            <span>Expires at</span>
            <strong>{formatDate(plan.planExpiresAt)}</strong>
          </div>
        )}
        <div className="status-row">
          <span>Super admin</span>
          <strong>{plan.isSuperAdmin ? 'Yes' : 'No'}</strong>
        </div>
      </div>

      <div className="status-box">
        <h2 className="section-title">Monthly Usage</h2>
        <div className="status-row">
          <span>Month</span>
          <strong>{quota.month}</strong>
        </div>
        <div className="status-row">
          <span>Used</span>
          <strong>{quota.used}</strong>
        </div>
        <div className="status-row">
          <span>Limit</span>
          <strong>{quota.unlimited ? 'Unlimited' : String(quota.limit)}</strong>
        </div>
        <div className="status-row">
          <span>Remaining</span>
          <strong>{quota.unlimited ? 'Unlimited' : String(quota.remaining ?? 0)}</strong>
        </div>
      </div>

      <div className="controls-grid" style={{ marginTop: '1rem' }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void handleSignOut()}
        >
          Sign out
        </button>
      </div>

      <p className="muted-sm">
        Disclaimer: Arcametra provides technical market-structure tools and news summaries for
        informational purposes only. Not financial advice.
      </p>
    </section>
  );
}
