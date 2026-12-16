import { forwardRef, ButtonHTMLAttributes } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'secondary-accent' | 'ghost' | 'icon' | 'icon-accent' | 'icon-error' | 'disabled';
  size?: 'default' | 'sm' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'default',
      isLoading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      className = '',
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const baseClasses = 'inline-flex items-center justify-center gap-gutter-sm font-label transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dark-primary';

    const variantClasses = {
      primary: 'neon-gradient-btn text-dark-on-primary rounded-full',
      secondary: 'bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary rounded-full',
      'secondary-accent': 'bg-dark-surface-container-high text-dark-on-surface border border-dark-accent/60 hover:border-dark-accent rounded-full',
      ghost: 'bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary rounded-full',
      icon: 'bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary rounded-full',
      'icon-accent': 'bg-dark-surface-container-high text-dark-on-surface border border-dark-accent/60 hover:border-dark-accent rounded-full',
      'icon-error': 'bg-dark-error text-dark-on-error rounded-full',
      disabled: 'opacity-75 cursor-default',
    };

    const sizeClasses = {
      default: 'px-5 py-2.5 text-label-lg',
      sm: 'px-3 py-1.5 text-label-sm',
      lg: 'px-6 py-3 text-label-lg',
    };

    const widthClass = fullWidth ? 'w-full' : '';

    const isDisabled = disabled || isLoading;

    return (
      <button
        ref={ref}
        className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${widthClass} ${isDisabled ? variantClasses.disabled : ''} ${className}`}
        disabled={isDisabled}
        {...props}
      >
        {isLoading ? (
          <>
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
            <span>Loading...</span>
          </>
        ) : (
          <>
            {leftIcon && <span aria-hidden="true">{leftIcon}</span>}
            {children}
            {rightIcon && <span aria-hidden="true">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';