import { Link } from 'react-router-dom';
import { DollarSign, ArrowLeft, Lock, LogOut } from 'lucide-react';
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

  const planLabel =
    me.plan.effective === 'max' ? 'Max ($50/mo)' : me.plan.effective === 'pro' ? 'Pro ($10/mo)' : 'Free';
  const planVariant =
    me.plan.effective === 'max'
      ? 'bg-gradient-to-br from-purple-500 via-purple-600 to-purple-700 text-white shadow-purple-500/25'
      : me.plan.effective === 'pro'
        ? 'bg-gradient-to-br from-emerald-500 via-emerald-600 to-emerald-700 text-white shadow-emerald-500/25'
        : 'bg-gradient-to-br from-blue-500 via-blue-600 to-blue-700 text-white shadow-blue-500/25';

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />

      <Card variant="glow">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-blue-500 flex items-center justify-center shadow-lg shadow-emerald-400/30">
            <DollarSign className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Plans &amp; Billing</CardTitle>
            <CardDescription>Upgrade your plan to increase your monthly analysis quota.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="pt-0 space-y-6">
          {/* Current plan */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full ${planVariant}`}>
                {planLabel}
              </div>
              <p className="text-muted text-sm">Current plan</p>
            </div>
            <Link to="/analysis" className="text-accent hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Back to Analysis
            </Link>
          </div>

          <Separator variant="gradient" className="my-2" />

          <UpgradeCheckout
            accessToken={accessToken}
            currentEffectivePlan={me.plan.effective}
            onPlanActivated={async () => {
              // Refresh quota after plan change
            }}
          />

          <Separator variant="gradient" className="my-2" />

          {/* Plan comparison */}
          <Card variant="elevated" className="p-5">
            <CardHeader className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Plan Comparison</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card variant="elevated" className="p-4">
                <CardContent className="pt-0 space-y-3">
                  <div className="text-sm font-semibold text-text">Free</div>
                  <div className="text-2xl font-bold text-text">$0/mo</div>
                  <ul className="text-sm text-muted space-y-1 mt-3">
                    <li><Lock className="w-3 h-3 inline mr-1.5 text-muted" /> 5 analyses per month</li>
                    <li>• Candlestick charts</li>
                    <li>• ICT/SMC analysis (quota-gated)</li>
                    <li>• News feed</li>
                  </ul>
                </CardContent>
              </Card>
              <Card variant="elevated" className="p-4 border-accent/30 bg-accent/5">
                <CardContent className="pt-0 space-y-3">
                  <div className="text-sm font-semibold text-accent">Pro — $10/month</div>
                  <div className="text-2xl font-bold text-text">$10/mo</div>
                  <ul className="text-sm text-muted space-y-1 mt-3">
                    <li><Lock className="w-3 h-3 inline mr-1.5 text-muted" /> 15 analyses per month</li>
                    <li>• All Free features</li>
                    <li>• Crypto invoice payments</li>
                  </ul>
                </CardContent>
              </Card>
              <Card variant="elevated" className="p-4 border-purple-500/30 bg-purple-500/5">
                <CardContent className="pt-0 space-y-3">
                  <div className="text-sm font-semibold text-purple-400">Max — $50/month</div>
                  <div className="text-2xl font-bold text-text">$50/mo</div>
                  <ul className="text-sm text-muted space-y-1 mt-3">
                    <li><Lock className="w-3 h-3 inline mr-1.5 text-muted" /> Unlimited analyses</li>
                    <li>• All Pro features</li>
                    <li>• Private Telegram group access</li>
                  </ul>
                </CardContent>
              </Card>
            </CardContent>
          </Card>

          <p className="muted-sm text-center text-sm">
            Payments are non-custodial USDT invoices (TRC20, BEP20, ERC20). You send funds to your own wallet address — we never hold your crypto. Disclaimer: Not financial advice.
          </p>

          <Button variant="outline" className="w-full" onClick={() => void handleSignOut()}>
            <LogOut className="w-4 h-4 mr-2" /> Sign out
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
