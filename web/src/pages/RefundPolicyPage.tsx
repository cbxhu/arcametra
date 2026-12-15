import { useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuthContext } from '../App';

export const RefundPolicyPage = () => {
  const navigate = useNavigate();
  const { me } = useAuthContext();

  useEffect(() => {
    if (!me) {
      navigate('/login?redirect=/refund-policy');
    }
  }, [me, navigate]);

  if (!me) {
    return null;
  }

  return (
    <div className="page-container">
      <div className="policy-content">
        <header className="policy-header">
          <h1>Refund Policy</h1>
          <p className="last-updated">Last updated: 10 December 2026</p>
        </header>

        <section className="policy-section">
          <h2>No Refunds</h2>
          <p>
            All payments for Arcametra subscription plans (Pro, Max) are final and non-refundable.
            We do not offer refunds, partial refunds, or credits for any reason, including but not limited to:
          </p>
          <ul>
            <li>Unused portion of a subscription period</li>
            <li>Change of mind or dissatisfaction with the service</li>
            <li>Technical issues that are temporary or resolved</li>
            <li>Failure to use the service during the subscription period</li>
            <li>Account closure or termination</li>
          </ul>
        </section>

        <section className="policy-section">
          <h2>Subscription Cancellation</h2>
          <p>
            You may cancel your subscription at any time. Upon cancellation:
          </p>
          <ul>
            <li>Your current plan remains active until the end of the paid billing period</li>
            <li>No further charges will be applied</li>
            <li>No refund or credit will be issued for the remaining time</li>
            <li>After the period ends, your account reverts to the Free tier</li>
          </ul>
        </section>

        <section className="policy-section">
          <h2>Free Tier</h2>
          <p>
            The Free tier is provided at no cost. No payment is required, and therefore no refund applies.
            Free tier limits (3 analyses per day, 10 AI chat messages per day) are subject to change.
          </p>
        </section>

        <section className="policy-section">
          <h2>Service Availability</h2>
          <p>
            We strive to maintain high availability but do not guarantee uninterrupted access.
            Temporary outages, maintenance windows, or third‑party data provider issues do not entitle you to a refund.
          </p>
        </section>

        <section className="policy-section">
          <h2>Disputes</h2>
          <p>
            If you believe a charge was made in error (e.g., duplicate charge, unauthorized transaction),
            contact us via the <Link to="/contact">Contact</Link> page within 7 days of the charge.
            We will investigate and correct any genuine billing errors.
            This does not constitute a refund for voluntary purchases.
          </p>
        </section>

        <section className="policy-section">
          <h2>Contact</h2>
          <p>
            Questions about this policy? Use the <Link to="/contact">Contact</Link> page.
          </p>
        </section>

        <footer className="policy-footer">
          <Link to="/analysis" className="back-link">← Back to Analysis</Link>
        </footer>
      </div>
    </div>
  );
};

export default RefundPolicyPage;