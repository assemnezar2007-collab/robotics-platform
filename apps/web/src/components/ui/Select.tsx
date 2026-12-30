import { forwardRef, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options?: readonly SelectOption[];
  placeholder?: string;
  error?: boolean;
}

function isAriaInvalid(
  value: SelectHTMLAttributes<HTMLSelectElement>['aria-invalid'],
): boolean {
  return value !== undefined && value !== false && value !== 'false';
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    options,
    placeholder,
    error = false,
    className,
    children,
    'aria-invalid': ariaInvalidProp,
    ...restProps
  },
  ref,
) {
  const isInvalid = Boolean(error) || isAriaInvalid(ariaInvalidProp);
  const resolvedAriaInvalid = error ? true : ariaInvalidProp;

  return (
    <div className="relative">
      <select
        ref={ref}
        {...restProps}
        aria-invalid={resolvedAriaInvalid}
        className={cn(
          'rp-select-clean block w-full h-10 appearance-none rounded-lg border bg-surface-elevated ps-3.5 pe-10 text-sm text-ink text-start leading-normal',
          'transition-colors cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:border-brand-500',
          'disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted',
          isInvalid
            ? 'border-danger-600 focus-visible:ring-danger-600 focus-visible:border-danger-600'
            : 'border-border-strong hover:border-stone-400',
          className,
        )}
      >
        {placeholder !== undefined && (
          <option value="" disabled={restProps.required}>
            {placeholder}
          </option>
        )}
        {options
          ? options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))
          : children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 end-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
      />
    </div>
  );
});
