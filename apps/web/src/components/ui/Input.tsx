import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
  startAdornment?: ReactNode;
  endAdornment?: ReactNode;
}

function isAriaInvalid(
  value: InputHTMLAttributes<HTMLInputElement>['aria-invalid'],
): boolean {
  return value !== undefined && value !== false && value !== 'false';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    error = false,
    startAdornment,
    endAdornment,
    className,
    'aria-invalid': ariaInvalidProp,
    ...restProps
  },
  ref,
) {
  const isInvalid = Boolean(error) || isAriaInvalid(ariaInvalidProp);
  const resolvedAriaInvalid = error ? true : ariaInvalidProp;

  const inputElement = (
    <input
      ref={ref}
      {...restProps}
      aria-invalid={resolvedAriaInvalid}
      className={cn(
        'block w-full h-10 rounded-lg border bg-surface-elevated px-3.5 text-sm text-ink text-start',
        'placeholder:text-ink-muted transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:border-brand-600',
        'disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted',
        isInvalid
          ? 'border-danger-600 focus-visible:ring-danger-600 focus-visible:border-danger-600'
          : 'border-border-strong hover:border-slate-400',
        startAdornment && 'ps-10',
        endAdornment && 'pe-10',
        className,
      )}
    />
  );

  if (!startAdornment && !endAdornment) {
    return inputElement;
  }

  return (
    <div className="relative flex items-center">
      {startAdornment && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute start-3 inline-flex items-center text-ink-muted"
        >
          {startAdornment}
        </span>
      )}
      {inputElement}
      {endAdornment && (
        <span className="absolute end-3 inline-flex items-center text-ink-muted">
          {endAdornment}
        </span>
      )}
    </div>
  );
});
