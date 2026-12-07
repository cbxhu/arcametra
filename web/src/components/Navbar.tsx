import { Link, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../App';
import {
  BarChart3,
  Image as ImageIcon,
  Newspaper,
  Bot,
  User,
  DollarSign,
  Shield,
  Info,
  Mail,
  LogOut,
} from 'lucide-react';

const navLinks = [
  { path: '/analysis', label: 'Analysis', icon: BarChart3 },
  { path: '/screenshot-analysis', label: 'Screenshot Analysis', icon: ImageIcon },
  { path: '/news', label: 'News', icon: Newspaper },
  { path: '/ai-chat', label: 'AI Chat', icon: Bot },
  { path: '/profile', label: 'Profile', icon: User },
  { path: '/plans', label: 'Plans & Billing', icon: DollarSign },
  { path: '/admin', label: 'Admin', icon: Shield, adminOnly: true },
  { path: '/about', label: 'About', icon: Info },
  { path: '/contact', label: 'Contact', icon: Mail },
];

export function Navbar() {
  const { session, me, handleSignOut } = useAuthContext();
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
        <div className="navbar-brand-section">
          <Link to="/" className="navbar-brand">
            Arcametra
          </Link>
        </div>

        <div className="navbar-links">
          {isAuthenticated ? (
            <>
              {navLinks
                .filter((link) => !link.adminOnly || isSuperAdmin)
                .map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      key={link.path}
                      to={link.path}
                      className="navbar-link flex items-center gap-1.5"
                    >
                      <Icon className="w-4 h-4" />
                      {link.label}
                    </Link>
                  );
                })}
              <button
                type="button"
                className="btn btn-secondary btn-sm navbar-signout"
                onClick={handleSignOutAndNavigate}
              >
                <LogOut className="w-3 h-3 mr-1" /> Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="navbar-link flex items-center gap-1.5">
                <LogOut className="w-4 h-4" /> Sign in / Create account
              </Link>
              <Link to="/about" className="navbar-link flex items-center gap-1.5">
                <Info className="w-4 h-4" /> About
              </Link>
              <Link to="/contact" className="navbar-link flex items-center gap-1.5">
                <Mail className="w-4 h-4" /> Contact
              </Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
