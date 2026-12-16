import { type HTMLProps } from 'react';

interface SeparatorProps extends HTMLProps<HTMLDivElement> {
  variant?: 'default' | 'gradient';
}

export function Separator({ variant = 'default', className = '', ...props }: SeparatorProps) {
  const baseClass = 'w-full h-px';
  const variantClass = variant === 'gradient'
    ? 'bg-gradient-to-r from-transparent via-dark-primary to-transparent'
    : 'bg-dark-outline-variant';

  return <div className={`${baseClass} ${variantClass} ${className}`} {...props} />;
}