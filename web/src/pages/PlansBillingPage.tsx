import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';
import { UpgradeCheckout } from '../components/UpgradeCheckout';

export function PlansBillingPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('PlansBillingPage requires authenticated user');

  return (
    <section className="page-plans card stack">
      <div className="row-between">
        <div>
          <h1>Plans &amp; Billing</h1>
          <p className="muted-sm">
            Upgrade your plan to increase your monthly analysis quota.
          </p>
        </div>
        <Link to="/analysis" className="btn btn-secondary">
          ← Back to Analysis
        </Link>
      </div>

      <div className="status-box">
        <h2 className="section-title">Current Plan</h2>
        <div className="status-row">
          <span>Plan</span>
          <strong>
            {me.plan.effective === 'max' ? 'Max ($50/mo)' : me.plan.effective === 'pro' ? 'Pro ($10/mo)' : 'Free'}
          </strong>
        </div>
      </div>

      <div className="status-box">
        <h2 className="section-title">Upgrade</h2>
        <UpgradeCheckout
          accessToken={accessToken}
          currentEffectivePlan={me.plan.effective}
          onPlanActivated={async () => {
            // Refresh quota after plan change
            // The parent App will re-fetch me on next load
          }}
        />
      </div>

      <div className="status-box">
        <h2 className="section-title">Plan Comparison</h2>
        <div className="controls-grid">
          <div>
            <strong>Free</strong>
            <ul className="plan-features">
              <li>5 analyses per month</li>
              <li>Candlestick charts</li>
              <li>ICT/SMC analysis (quota-gated)</li>
              <li>News feed</li>
            </ul>
          </div>
          <div>
            <strong>Pro — $10/month</strong>
            <ul className="plan-features">
              <li>15 analyses per month</li>
              <li>All Free features</li>
              <li>Crypto invoice payments</li>
            </ul>
          </div>
          <div>
            <strong>Max — $50/month</strong>
            <ul className="plan-features">
              <li>Unlimited analyses</li>
              <li>All Pro features</li>
              <li>Private Telegram group access</li>
            </ul>
          </div>
        </div>
      </div>

      <p className="muted-sm">
        Payments are non-custodial USDT invoices (TRC20, BEP20, ERC20). You send funds to your own
        wallet address — we never hold your crypto. Disclaimer: Not financial advice.
      </p>
    </section>
  );
}
