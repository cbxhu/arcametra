import { useLocation } from 'react-router-dom';
import { Link } from 'react-router-dom';

interface NavItem {
  path: string;
  label: string;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { path: '/analysis', label: 'Analysis', icon: 'analytics' },
  { path: '/news', label: 'News', icon: 'article' },
  { path: '/ai-chat', label: 'AI Chat', icon: 'smart_toy' },
  { path: '/profile', label: 'Profile', icon: 'person' },
  { path: '/plans', label: 'Plans', icon: 'workspace_premium' },
];

export function BottomNav() {
  const location = useLocation();
  const currentPath = location.pathname;

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 lg:hidden bg-dark-surface/95 backdrop-blur-md border-t border-dark-outline-variant"
      role="navigation"
      aria-label="Main navigation"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' } as React.CSSProperties}
    >
      <div className="flex items-center justify-around h-[56px] min-h-[56px] px-gutter-xs">
        {NAV_ITEMS.map((item) => {
          const isActive = currentPath === item.path || (item.path !== '/analysis' && currentPath.startsWith(item.path + '/'));
          return (
            <Link
              key={item.path}
              to={item.path}
              className={`flex flex-col items-center justify-center gap-gutter-xs px-gutter-xs min-h-[44px] min-w-[44px] transition-colors duration-state-change ease-state-change rounded-lg ${
                isActive
                  ? 'text-dark-primary bg-dark-primary/10'
                  : 'text-dark-on-surface-variant hover:text-dark-primary hover:bg-dark-primary/5'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {item.icon}
              </span>
              <span className="font-label text-label-xs whitespace-nowrap">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}