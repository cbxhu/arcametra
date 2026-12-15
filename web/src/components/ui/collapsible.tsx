import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

interface CollapsibleProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
  className?: string;
}

export const Collapsible = ({ open = false, onOpenChange, children, className }: CollapsibleProps) => {
  return (
    <div
      className={cn('border border-slate-700 rounded-lg overflow-hidden', className)}
      data-state={open ? 'open' : 'closed'}
    >
      {children}
    </div>
  );
};

interface CollapsibleTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  className?: string;
}

export const CollapsibleTrigger = React.forwardRef<HTMLButtonElement, CollapsibleTriggerProps>(
  ({ open, onOpenChange, children, className, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        onClick={() => onOpenChange(!open)}
        className={cn(
          'w-full flex items-center justify-between px-4 py-3 text-left transition-colors',
          'hover:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 focus:ring-offset-slate-900',
          className
        )}
        aria-expanded={open}
        {...props}
      >
        <span>{children}</span>
        <ChevronDown
          className={cn(
            'w-5 h-5 text-slate-400 transition-transform duration-200',
            open && 'rotate-180'
          )}
          aria-hidden="true"
        />
      </button>
    );
  }
);
CollapsibleTrigger.displayName = 'CollapsibleTrigger';

interface CollapsibleContentProps {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}

export const CollapsibleContent = React.forwardRef<HTMLDivElement, CollapsibleContentProps>(
  ({ open, children, className, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          'overflow-hidden transition-all duration-200 ease-in-out',
          open ? 'max-h-[500px] opacity-100' : 'max-h-0 opacity-0'
        )}
        {...props}
      >
        <div className="pt-2">{children}</div>
      </div>
    );
  }
);
CollapsibleContent.displayName = 'CollapsibleContent';