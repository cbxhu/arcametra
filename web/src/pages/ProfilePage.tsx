import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Separator,
} from '../components/ui';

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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Profile</CardTitle>
          <CardDescription>Your account details and subscription information.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Email</span>
                <strong className="text-text">{profile.email}</strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Member since</span>
                <strong className="text-text">{formatDate(profile.createdAt)}</strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Telegram user ID</span>
                <strong className="text-text">
                  {profile.telegramUserId ?? 'Not linked'}
                </strong>
              </div>
            </CardContent>
          </Card>

          <Separator />

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Plan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Plan</span>
                <strong className="text-text">
                  {plan.effective === 'max' ? 'Max ($50/mo)' : plan.effective === 'pro' ? 'Pro ($10/mo)' : 'Free'}
                </strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Stored plan</span>
                <strong className="text-text">{plan.stored}</strong>
              </div>
              {plan.planExpiresAt && (
                <div className="flex justify-between items-center">
                  <span className="text-muted text-sm">Expires at</span>
                  <strong className="text-text">{formatDate(plan.planExpiresAt)}</strong>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Super admin</span>
                <strong className="text-text">{plan.isSuperAdmin ? 'Yes' : 'No'}</strong>
              </div>
            </CardContent>
          </Card>

          <Separator />

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Monthly Usage</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Month</span>
                <strong className="text-text">{quota.month}</strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Used</span>
                <strong className="text-text">{quota.used}</strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Limit</span>
                <strong className="text-text">
                  {quota.unlimited ? 'Unlimited' : String(quota.limit)}
                </strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted text-sm">Remaining</span>
                <strong className="text-text">
                  {quota.unlimited ? 'Unlimited' : String(quota.remaining ?? 0)}
                </strong>
              </div>
            </CardContent>
          </Card>

          <Button variant="outline" onClick={() => void handleSignOut()}>
            Sign out
          </Button>

          <p className="muted-sm text-center">
            Disclaimer: Arcametra provides technical market-structure tools and news summaries for
            informational purposes only. Not financial advice.
          </p>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Link to="/analysis" className="text-accent hover:underline">
          ← Back to Analysis
        </Link>
      </div>
    </section>
  );
}
