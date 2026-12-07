import * as React from 'react';
import { cn } from '@/lib/utils';

interface SeparatorProps extends React.HTMLAttributes<HTMLHRElement> {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
  decorative?: boolean;
  variant?: 'default' | 'gradient' | 'glow' | 'dashed';
}

export function Separator({
  className,
  orientation = 'horizontal',
  decorative = true,
  variant = 'default',
  ...props
}: SeparatorProps) {
  return (
    <hr
      className={cn(
        'shrink-0 border-none',
        orientation === 'horizontal' ? 'h-[1px] w-full' : 'h-full w-[1px]',
        variant === 'gradient' &&
          'bg-gradient-to-r from-transparent via-accent to-transparent',
        variant === 'glow' &&
          'bg-border box-shadow-[0_0_10px_rgba(56,189,248,0.3)]',
        variant === 'dashed' &&
          'border-b border-dashed border-border',
        className,
      )}
      {...props}
    />
  );
}
