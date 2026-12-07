import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../App';

export function Navbar() {
  const { session, me, handleSignOut } = useAuthContext();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();

  const handleSignOutAndNavigate = async () => {
    await handleSignOut();
    navigate('/login');
  };

  const isAuthenticated = !!session;
  const isSuperAdmin = me?.plan.isSuperAdmin ?? false;

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <Link to="/" className="navbar-brand">
          Arcametra
        </Link>

        <button
          type="button"
          className="navbar-toggle"
          aria-label="Toggle menu"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          ☰
        </button>

        <div className={`navbar-menu ${mobileMenuOpen ? 'open' : ''}`}>
          {isAuthenticated ? (
            <>
              <Link to="/analysis" className="navbar-link">
                Analysis
              </Link>
              <Link to="/news" className="navbar-link">
                News
              </Link>
              <Link to="/profile" className="navbar-link">
                Profile
              </Link>
              <Link to="/plans" className="navbar-link">
                Plans &amp; Billing
              </Link>
              {isSuperAdmin && (
                <Link to="/admin" className="navbar-link navbar-link-admin">
                  Admin
                </Link>
              )}
              <Link to="/about" className="navbar-link">
                About
              </Link>
              <Link to="/contact" className="navbar-link">
                Contact
              </Link>
              <button
                type="button"
                className="btn btn-secondary navbar-signout"
                onClick={handleSignOutAndNavigate}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="navbar-link">
                Sign in / Create account
              </Link>
              <Link to="/about" className="navbar-link">
                About
              </Link>
              <Link to="/contact" className="navbar-link">
                Contact
              </Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
