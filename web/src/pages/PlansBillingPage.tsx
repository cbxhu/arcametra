import { Link } from 'react-router-dom';
import { CreditCard, List, DollarSign, ArrowLeft, Lock, LogOut } from 'lucide-react';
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
        <CardHeader className="flex items-center gap-3">
          <DollarSign className="w-6 h-6 text-accent" />
          <div>
            <CardTitle className="text-xl">Plans &amp; Billing</CardTitle>
            <CardDescription>
              Upgrade your plan to increase your monthly analysis quota.
            </CardDescription>
          </div>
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
            <Link to="/analysis" className="text-accent hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Back to Analysis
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
            <CardHeader className="flex items-center gap-2">
              <List className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Plan Comparison</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="p-4 border border-border">
                <CardContent className="pt-0 space-y-2">
                  <div className="font-bold text-muted">Free</div>
                  <div className="text-lg font-semibold text-text">$0/mo</div>
                  <ul className="text-sm text-muted space-y-1 mt-2">
                    <li><Lock className="w-3 h-3 inline mr-1 text-muted" /> 5 analyses per month</li>
                    <li>• Candlestick charts</li>
                    <li>• ICT/SMC analysis (quota-gated)</li>
                    <li>• News feed</li>
                  </ul>
                </CardContent>
              </Card>
              <Card className="p-4 border border-accent/20 bg-accent/5">
                <CardContent className="pt-0 space-y-2">
                  <div className="font-bold text-accent">Pro — $10/month</div>
                  <div className="text-lg font-semibold text-text">$10/mo</div>
                  <ul className="text-sm text-muted space-y-1 mt-2">
                    <li><Lock className="w-3 h-3 inline mr-1 text-muted" /> 15 analyses per month</li>
                    <li>• All Free features</li>
                    <li>• Crypto invoice payments</li>
                  </ul>
                </CardContent>
              </Card>
              <Card className="p-4 border border-accent/20 bg-accent/5">
                <CardContent className="pt-0 space-y-2">
                  <div className="font-bold text-accent">Max — $50/month</div>
                  <div className="text-lg font-semibold text-text">$50/mo</div>
                  <ul className="text-sm text-muted space-y-1 mt-2">
                    <li><Lock className="w-3 h-3 inline mr-1 text-muted" /> Unlimited analyses</li>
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
            <LogOut className="w-4 h-4 mr-2" /> Sign out
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
