import { HTMLAttributes } from 'react';

export interface ChipProps extends HTMLAttributes<HTMLButtonElement> {
  variant?: 'market' | 'market-active' | 'market-mobile' | 'market-mobile-active' | 'timeframe' | 'timeframe-active' | 'timeframe-mobile' | 'timeframe-mobile-active' | 'overlay-ob' | 'overlay-fvg' | 'overlay-liq' | 'overlay-bos' | 'overlay-mobile';
  active?: boolean;
  onClick?: () => void;
}

export const Chip = ({
  variant = 'market',
  active = false,
  onClick,
  className = '',
  children,
  ...props
}: ChipProps) => {
  const variantClasses = {
    market: 'shrink-0 px-3 py-1.5 rounded-full bg-dark-surface-container-high text-dark-on-surface-variant font-mono text-label-sm transition-colors duration-state-change ease-state-change hover:text-dark-on-surface',
    'market-active': 'shrink-0 px-3 py-1.5 rounded-full bg-dark-primary text-dark-on-primary font-mono text-label-sm transition-colors duration-state-change ease-state-change',
    'market-mobile': 'shrink-0 min-h-[34px] px-3 py-1 rounded-full bg-dark-surface-container-high text-dark-on-surface-variant font-mono text-label-sm',
    'market-mobile-active': 'shrink-0 min-h-[34px] px-3 py-1 rounded-full bg-dark-primary text-dark-on-primary font-mono text-label-sm',
    timeframe: 'px-2.5 py-1 rounded-sm font-mono text-label-sm text-dark-on-surface-variant hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change',
    'timeframe-active': 'px-2.5 py-1 rounded-sm font-mono text-label-sm bg-dark-surface-container-high text-dark-primary',
    'timeframe-mobile': 'px-2 py-1 rounded-sm font-mono text-label-sm text-dark-on-surface-variant min-h-[32px]',
    'timeframe-mobile-active': 'px-2 py-1 rounded-sm font-mono text-label-sm bg-dark-surface-container-high text-dark-primary min-h-[32px]',
    'overlay-ob': 'px-3 py-1 rounded-full bg-dark-surface-container-high border border-dark-secondary/60 text-dark-secondary font-mono text-label-sm transition-opacity duration-state-change ease-state-change',
    'overlay-fvg': 'px-3 py-1 rounded-full bg-dark-surface-container-high border border-dark-primary/60 text-dark-primary font-mono text-label-sm transition-opacity duration-state-change ease-state-change',
    'overlay-liq': 'px-3 py-1 rounded-full bg-dark-surface-container-high border border-dark-tertiary/60 text-dark-tertiary font-mono text-label-sm transition-opacity duration-state-change ease-state-change',
    'overlay-bos': 'px-3 py-1 rounded-full bg-dark-surface-container-high border border-dark-accent/60 text-dark-accent font-mono text-label-sm transition-opacity duration-state-change ease-state-change',
    'overlay-mobile': 'shrink-0 min-h-[32px] px-3 py-1 rounded-full bg-dark-surface-container-high font-mono text-label-sm transition-opacity duration-state-change ease-state-change',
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