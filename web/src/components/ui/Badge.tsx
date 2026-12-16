import { HTMLAttributes } from 'react';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'status' | 'success' | 'popular' | 'unlimited' | 'status-active' | 'usage' | 'usage-accent' | 'plan' | 'plan-popular' | 'plan-active' | 'plan-admin' | 'plan-max';
  size?: 'default' | 'sm';
}

export const Badge = ({
  variant = 'status',
  size = 'default',
  className = '',
  children,
  ...props
}: BadgeProps) => {
  const variantClasses = {
    status: 'inline-flex items-center gap-gutter-xs px-3 py-1 rounded-full bg-dark-surface-container border border-dark-primary/40 text-dark-primary font-mono text-label-sm',
    success: 'inline-flex items-center gap-gutter-xs px-3 py-1 rounded-full bg-dark-secondary text-dark-on-secondary font-mono text-label-sm tabular-nums',
    popular: 'px-3 py-1 rounded-full bg-dark-primary text-dark-on-primary font-mono text-label-sm',
    unlimited: 'font-mono text-label-sm text-dark-accent',
    'status-active': 'inline-flex items-center gap-gutter-xs px-2.5 py-1 rounded-full bg-dark-surface-container-high border border-dark-secondary/40 text-dark-secondary font-mono text-label-sm',
    usage: 'inline-flex items-center gap-gutter-xs px-3 py-1.5 rounded-full bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface-variant font-mono text-label-sm tabular-nums',
    'usage-accent': 'inline-flex items-center gap-gutter-xs px-2.5 py-1 rounded-full bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface-variant font-mono text-label-sm tabular-nums',
    plan: 'px-2.5 py-0.5 rounded-full bg-dark-surface-container-high text-dark-on-surface-variant font-mono text-label-sm',
    'plan-popular': 'px-2.5 py-0.5 rounded-full bg-dark-primary text-dark-on-primary font-mono text-label-sm',
    'plan-active': 'px-2.5 py-1 rounded-full bg-dark-secondary/15 text-dark-secondary font-label text-label-sm',
    'plan-admin': 'px-2 py-0.5 rounded-full bg-dark-tertiary/15 text-dark-tertiary font-label text-label-sm',
    'plan-max': 'px-2 py-0.5 rounded-full bg-dark-accent/20 text-dark-accent font-label text-label-sm',
  };

  const sizeClasses = {
    default: '',
    sm: 'text-xs px-2 py-0.5',
  };

  return (
    <span className={`${variantClasses[variant]} ${sizeClasses[size]} ${className}`} {...props}>
      {children}
    </span>
  );
};