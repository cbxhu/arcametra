import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../App';
import {
  BarChart3,
  Newspaper,
  User,
  DollarSign,
  Info,
  Mail,
  LogOut,
  MessageSquare,
  Menu,
  X,
} from 'lucide-react';

const navLinks = [
  { path: '/analysis', label: 'Analysis', icon: BarChart3 },
  { path: '/news', label: 'News', icon: Newspaper },
  { path: '/ai-chat', label: 'AI Chat', icon: MessageSquare },
  { path: '/profile', label: 'Profile', icon: User },
  { path: '/plans', label: 'Plans & Billing', icon: DollarSign },
  { path: '/about', label: 'About Us', icon: Info },
  { path: '/contact', label: 'Contact', icon: Mail },
];

export function Navbar() {
  const { session, handleSignOut } = useAuthContext();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSignOutAndNavigate = async () => {
    setMobileMenuOpen(false);
    await handleSignOut();
    navigate('/login');
  };

  if (!session) return null;

  return (
    <header className="sticky top-0 z-40 border-b border-dark-outline-variant bg-dark-surface/95 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-gutter-md md:px-page-margin">
        <Link to="/analysis" className="shrink-0 font-headline text-title-md text-dark-on-surface" onClick={() => setMobileMenuOpen(false)}>
          Arcametra
        </Link>

        <nav aria-label="Primary navigation" className="hidden flex-1 items-center justify-end gap-3 xl:flex">
          {navLinks.map(({ path, label, icon: Icon }) => (
            <Link key={path} to={path} className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container-high hover:text-dark-primary">
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </Link>
          ))}
          <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-dark-outline-variant px-3 text-sm text-dark-on-surface hover:border-dark-primary" onClick={handleSignOutAndNavigate}>
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
          </button>
        </nav>

        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-dark-outline-variant bg-dark-surface-container-low text-dark-on-surface hover:border-dark-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-dark-primary xl:hidden"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          aria-controls="authenticated-mobile-menu"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileMenuOpen && (
        <nav id="authenticated-mobile-menu" aria-label="Mobile primary navigation" className="border-t border-dark-outline-variant bg-dark-surface px-gutter-md py-3 shadow-xl xl:hidden">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-2">
            {navLinks.map(({ path, label, icon: Icon }) => (
              <Link
                key={path}
                to={path}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-12 items-center gap-2 rounded-lg border border-dark-outline-variant/70 bg-dark-surface-container-low px-3 py-2 text-sm text-dark-on-surface transition-colors hover:border-dark-primary hover:text-dark-primary"
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
            <button type="button" onClick={handleSignOutAndNavigate} className="col-span-2 flex min-h-12 items-center justify-center gap-2 rounded-lg border border-dark-outline-variant px-3 py-2 text-sm text-dark-on-surface hover:border-dark-primary">
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
