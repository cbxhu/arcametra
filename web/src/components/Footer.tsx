import React from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';

const FOOTER_LINKS = [
  { path: '/privacy', label: 'Privacy Policy' },
  { path: '/terms', label: 'Terms of Service' },
  { path: '/refund-policy', label: 'Refund Policy' },
  { path: '/contact', label: 'Contact' },
];

export function Footer() {
  return (
    <footer className="footer">
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex items-center justify-center gap-2 text-xs text-muted">
          <span>Charting by TradingView Lightweight Charts</span>
          <span className="text-border/50">·</span>
          <span>Not financial advice.</span>
        </div>
        <nav className="flex flex-wrap justify-center gap-4 text-xs text-muted">
          {FOOTER_LINKS.map((link, i) => (
            <React.Fragment key={link.path}>
              {i > 0 && <span className="text-border/50">·</span>}
              <Link
                to={link.path}
                className="hover:text-accent hover:underline transition-colors"
              >
                {link.label}
              </Link>
            </React.Fragment>
          ))}
        </nav>
        <p className="text-xs text-border/50">
          © {new Date().getFullYear()} Arcametra
        </p>
      </div>
    </footer>
  );
}
