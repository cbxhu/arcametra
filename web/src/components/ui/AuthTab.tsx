import { HTMLAttributes } from 'react';

export interface AuthTabProps extends HTMLAttributes<HTMLButtonElement> {
  variant?: 'active' | 'inactive' | 'mobile-active' | 'mobile-inactive';
  onClick?: () => void;
}

export const AuthTab = ({
  variant = 'inactive',
  onClick,
  className = '',
  children,
  ...props
}: AuthTabProps) => {
  const variantClasses = {
    active: 'py-2 rounded-full bg-dark-primary text-dark-on-primary font-label text-label-lg transition-colors duration-state-change ease-state-change',
    inactive: 'py-2 rounded-full text-dark-on-surface-variant hover:text-dark-on-surface font-label text-label-lg transition-colors duration-state-change ease-state-change',
    'mobile-active': 'min-h-[40px] rounded-full bg-dark-primary text-dark-on-primary font-label text-label-sm',
    'mobile-inactive': 'min-h-[40px] rounded-full text-dark-on-surface-variant font-label text-label-sm',
  };

  const Component = onClick ? 'button' : 'span';

  return (
    <Component
      className={`${variantClasses[variant]} ${className}`}
      onClick={onClick}
      {...(onClick ? { type: 'button' } : {})}
      {...props}
    >
      {children}
    </Component>
  );
};