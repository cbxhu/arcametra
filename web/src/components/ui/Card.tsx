import { forwardRef, HTMLAttributes } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'elevated' | 'elevated-primary' | 'elevated-secondary' | 'elevated-tertiary' | 'elevated-accent' | 'interactive' | 'action' | 'interactive-2';
  padding?: 'none' | 'default' | 'lg';
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  (
    {
      variant = 'elevated',
      padding = 'default',
      className = '',
      children,
      ...props
    },
    ref
  ) => {
    const variantClasses = {
      elevated: 'rounded-lg bg-dark-surface-container-low border border-dark-outline-variant transition-colors duration-state-change ease-state-change hover:border-dark-primary/60',
      'elevated-primary': 'rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-primary/60 transition-colors duration-state-change ease-state-change',
      'elevated-secondary': 'rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-secondary/60 transition-colors duration-state-change ease-state-change',
      'elevated-tertiary': 'rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-tertiary/60 transition-colors duration-state-change ease-state-change',
      'elevated-accent': 'rounded-lg bg-dark-surface-container-low border border-dark-accent/40 hover:border-dark-accent/60 transition-colors duration-state-change ease-state-change',
      interactive: 'p-6 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant transition-colors duration-state-change ease-state-change hover:border-dark-primary/60 flex flex-col',
      action: 'p-6 rounded-lg bg-dark-surface-container-high flex flex-col justify-between gap-gutter-lg',
      'interactive-2': 'p-6 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant flex flex-col gap-gutter-md',
    };

    const paddingClasses = {
      none: '',
      default: 'p-6',
      lg: 'p-8',
    };

    return (
      <div
        ref={ref}
        className={`${variantClasses[variant]} ${paddingClasses[padding]} ${className}`}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';