import { forwardRef, type InputHTMLAttributes } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  value: string;
  onValueChange: (value: string) => void;
  clearLabel?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    {
      value,
      onValueChange,
      clearLabel = 'Clear search',
      className,
      placeholder,
      disabled,
      ...props
    },
    ref,
  ) {
    return (
      <div className={cn('relative flex items-center', className)}>
        <Search
          className="pointer-events-none absolute start-3 h-4 w-4 text-ink-muted"
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="search"
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(e) => onValueChange(e.target.value)}
          className={cn(
            'block w-full h-10 rounded-lg border border-border-strong bg-surface-elevated ps-9 pe-9 text-sm text-ink placeholder:text-ink-muted transition-colors',
            'hover:border-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20',
            'disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted',
          )}
          {...props}
        />
        {value.length > 0 && !disabled ? (
          <button
            type="button"
            onClick={() => onValueChange('')}
            aria-label={clearLabel}
            className="absolute end-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  },
);
