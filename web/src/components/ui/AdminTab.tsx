import { HTMLAttributes } from 'react';

export interface AdminTabProps extends HTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'active' | 'mobile' | 'mobile-active';
  onClick?: () => void;
  icon?: React.ReactNode;
}

export const AdminTab = ({
  variant = 'default',
  onClick,
  icon,
  className = '',
  children,
  ...props
}: AdminTabProps) => {
  const variantClasses = {
    default: 'inline-flex items-center gap-gutter-xs px-3.5 py-1.5 rounded-DEFAULT bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface font-label text-label-sm transition-colors duration-state-change',
    active: 'inline-flex items-center gap-gutter-xs px-3.5 py-1.5 rounded-DEFAULT bg-dark-primary text-dark-on-primary font-label text-label-sm transition-colors duration-state-change',
    mobile: 'shrink-0 inline-flex items-center gap-gutter-xs px-3.5 py-2 rounded-DEFAULT bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm',
    'mobile-active': 'shrink-0 inline-flex items-center gap-gutter-xs px-3.5 py-2 rounded-DEFAULT bg-dark-primary text-dark-on-primary font-label text-label-sm',
  };

  const Component = onClick ? 'button' : 'span';

  return (
    <Component
      className={`${variantClasses[variant]} ${className}`}
      onClick={onClick}
      {...(onClick ? { type: 'button' } : {})}
      {...props}
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      {children}
    </Component>
  );
};