import { forwardRef, InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  fullWidth?: boolean;
  variant?: 'default' | 'mobile';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helperText,
      fullWidth = true,
      variant = 'default',
      className = '',
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');

    const variantClasses = {
      default: 'w-full px-4 py-2.5 rounded-DEFAULT bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary',
      mobile: 'w-full min-h-[44px] px-3.5 py-2 rounded-DEFAULT bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-dark-primary focus:outline-none',
    };

    const errorClasses = error ? 'border-dark-error focus:border-dark-error focus-visible:ring-dark-error' : '';

    return (
      <div className={fullWidth ? 'w-full' : ''}>
        {label && (
          <label htmlFor={inputId} className="block text-label-sm text-dark-on-surface-variant mb-gutter-xs">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`${variantClasses[variant]} ${errorClasses} ${className}`}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
          {...props}
        />
        {error && (
          <p id={`${inputId}-error`} className="mt-gutter-xs text-label-sm text-dark-error" role="alert">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={`${inputId}-helper`} className="mt-gutter-xs text-label-sm text-dark-on-surface-variant">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
  fullWidth?: boolean;
  variant?: 'default' | 'mobile';
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      label,
      error,
      helperText,
      fullWidth = true,
      variant = 'default',
      className = '',
      id,
      ...props
    },
    ref
  ) => {
    const textareaId = id || label?.toLowerCase().replace(/\s+/g, '-');

    const variantClasses = {
      default: 'w-full px-4 py-2.5 rounded-DEFAULT bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary',
      mobile: 'w-full px-3.5 py-2.5 rounded-DEFAULT bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-dark-primary focus:outline-none',
    };

    const errorClasses = error ? 'border-dark-error focus:border-dark-error focus-visible:ring-dark-error' : '';

    return (
      <div className={fullWidth ? 'w-full' : ''}>
        {label && (
          <label htmlFor={textareaId} className="block text-label-sm text-dark-on-surface-variant mb-gutter-xs">
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          className={`${variantClasses[variant]} ${errorClasses} ${className}`}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${textareaId}-error` : helperText ? `${textareaId}-helper` : undefined}
          {...props}
        />
        {error && (
          <p id={`${textareaId}-error`} className="mt-gutter-xs text-label-sm text-dark-error" role="alert">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={`${textareaId}-helper`} className="mt-gutter-xs text-label-sm text-dark-on-surface-variant">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  fullWidth?: boolean;
  variant?: 'default' | 'mobile';
  options: { value: string; label: string }[];
  placeholder?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      error,
      helperText,
      fullWidth = true,
      variant = 'default',
      options,
      placeholder,
      className = '',
      id,
      ...props
    },
    ref
  ) => {
    const selectId = id || label?.toLowerCase().replace(/\s+/g, '-');

    const variantClasses = {
      default: 'px-3 py-2 rounded-DEFAULT bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface font-body text-body-sm focus:border-dark-primary focus:ring-0',
      mobile: 'w-full px-3 py-2 rounded-DEFAULT bg-dark-surface-container-low border border-dark-outline-variant text-dark-on-surface font-body text-body-sm',
    };

    const errorClasses = error ? 'border-dark-error focus:border-dark-error' : '';

    return (
      <div className={fullWidth ? 'w-full' : ''}>
        {label && (
          <label htmlFor={selectId} className="block text-label-sm text-dark-on-surface-variant mb-gutter-xs">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={`${variantClasses[variant]} ${errorClasses} ${className}`}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${selectId}-error` : helperText ? `${selectId}-helper` : undefined}
          {...props}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {error && (
          <p id={`${selectId}-error`} className="mt-gutter-xs text-label-sm text-dark-error" role="alert">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={`${selectId}-helper`} className="mt-gutter-xs text-label-sm text-dark-on-surface-variant">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';