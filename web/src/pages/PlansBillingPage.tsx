import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';
import { UpgradeCheckout } from '../components/UpgradeCheckout';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Separator,
} from '../components/ui';

export function PlansBillingPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('PlansBillingPage requires authenticated user');

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Plans &amp; Billing</CardTitle>
          <CardDescription>
            Upgrade your plan to increase your monthly analysis quota.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-lg font-semibold">
                {me.plan.effective === 'max'
                  ? 'Max ($50/mo)'
                  : me.plan.effective === 'pro'
                    ? 'Pro ($10/mo)'
                    : 'Free'}
              </div>
              <p className="text-muted text-sm">Current plan</p>
            </div>
            <Link to="/analysis" className="text-accent hover:underline text-sm">
              ← Back to Analysis
            </Link>
          </div>

          <Separator className="my-4" />

          <UpgradeCheckout
            accessToken={accessToken}
            currentEffectivePlan={me.plan.effective}
            onPlanActivated={async () => {
              // Refresh quota after plan change
            }}
          />

          <Separator className="my-4" />

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Plan Comparison</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="p-4 border border-border">
                <CardContent className="pt-0 space-y-2">
                  <div className="font-bold">Free</div>
                  <ul className="text-sm text-muted space-y-1">
                    <li>• 5 analyses per month</li>
                    <li>• Candlestick charts</li>
                    <li>• ICT/SMC analysis (quota-gated)</li>
                    <li>• News feed</li>
                  </ul>
                </CardContent>
              </Card>
              <Card className="p-4 border border-accent/20 bg-accent/5">
                <CardContent className="pt-0 space-y-2">
                  <div className="font-bold text-accent">Pro — $10/month</div>
                  <ul className="text-sm text-muted space-y-1">
                    <li>• 15 analyses per month</li>
                    <li>• All Free features</li>
                    <li>• Crypto invoice payments</li>
                  </ul>
                </CardContent>
              </Card>
              <Card className="p-4 border border-accent/20 bg-accent/5">
                <CardContent className="pt-0 space-y-2">
                  <div className="font-bold text-accent">Max — $50/month</div>
                  <ul className="text-sm text-muted space-y-1">
                    <li>• Unlimited analyses</li>
                    <li>• All Pro features</li>
                    <li>• Private Telegram group access</li>
                  </ul>
                </CardContent>
              </Card>
            </CardContent>
          </Card>

          <p className="muted-sm text-center text-sm">
            Payments are non-custodial USDT invoices (TRC20, BEP20, ERC20). You send funds to your
            own wallet address — we never hold your crypto. Disclaimer: Not financial advice.
          </p>

          <Button variant="outline" onClick={() => void handleSignOut()}>
            Sign out
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
