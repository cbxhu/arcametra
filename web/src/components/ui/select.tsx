import * as React from 'react';
import { cn } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  children?: React.ReactNode;
  onValueChange?: (value: string) => void;
}

export function Select({ className, children, onValueChange, ...props }: SelectProps) {
  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onValueChange?.(e.target.value);
  };

  return (
    <div className={cn('relative', className)}>
      <select
        className={cn(
          'flex h-10 w-full items-center justify-between rounded-xl border border-input bg-background px-4 py-2.5 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 appearance-none transition-all duration-200',
          className,
        )}
        onChange={handleChange}
        {...props}
      >
        {children}
        <ChevronDown className="absolute right-3 top-1/2 -mt-1 h-4 w-4 text-muted pointer-events-none" />
      </select>
    </div>
  );
}

interface SelectItemProps extends React.OptionHTMLAttributes<HTMLOptionElement> {}
export function SelectItem({ className, ...props }: SelectItemProps) {
  return <option className={cn(className)} {...props} />;
}

export function SelectTrigger(props: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} />;
}

export function SelectValue(props: React.HTMLAttributes<HTMLSpanElement>) {
  return <span {...props} />;
}

export function SelectContent(props: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} />;
}

export function SelectSeparator(props: React.HTMLAttributes<HTMLHRElement>) {
  return <hr {...props} />;
}

export function SelectGroup(props: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} />;
}
