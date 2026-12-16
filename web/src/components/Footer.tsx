import React from 'react';
import { Link } from 'react-router-dom';

const FOOTER_LINKS = [
  { path: '/privacy', label: 'Privacy Policy' },
  { path: '/terms', label: 'Terms of Service' },
  { path: '/refund-policy', label: 'Refund Policy' },
  { path: '/contact', label: 'Contact' },
  { path: '/learn/ict-smc-basics', label: 'ICT/SMC Basics' },
  { path: '/learn/how-arcametra-analyses', label: 'How Analyses Work' },
];

export function Footer() {
  return (
    <footer className="border-t border-dark-outline-variant bg-dark-surface-container-lowest">
      <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin py-6 flex flex-col md:flex-row items-center justify-between gap-gutter-sm">
        <p className="font-body text-body-sm text-dark-on-surface-variant">
          Charting by TradingView Lightweight Charts · Not financial advice.
        </p>
        <div className="flex flex-wrap items-center gap-gutter-md font-body text-body-sm text-dark-on-surface-variant">
          {FOOTER_LINKS.map((link, i) => (
            <React.Fragment key={link.path}>
              {i > 0 && <span className="text-dark-outline-variant">·</span>}
              <Link to={link.path} className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">
                {link.label}
              </Link>
            </React.Fragment>
          ))}
          <span className="font-mono text-label-sm tabular-nums">© 2026 Arcametra</span>
        </div>
      </div>
    </footer>
  );
}