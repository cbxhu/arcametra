import { Link } from 'react-router-dom';
import { AuthCard } from '../components/AuthCard';

export function LoginPage() {
  return (
    <section className="page-login">
      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-header">
            <h1>Arcametra</h1>
            <p className="login-subtitle">
              Sign in to access ICT/SMC market analysis, charts, and your account.
            </p>
          </div>
          <AuthCard />
          <div className="login-footer">
            <p className="muted-sm">
              New accounts start on the Free plan with 5 analyses per month.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
