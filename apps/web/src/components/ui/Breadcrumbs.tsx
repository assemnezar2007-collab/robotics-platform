import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '../../lib/cn';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  ariaLabel?: string;
  className?: string;
}

export function Breadcrumbs({
  items,
  ariaLabel = 'Breadcrumb',
  className,
}: BreadcrumbsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <nav aria-label={ariaLabel} className={cn('min-w-0', className)}>
      <ol className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm text-ink-muted">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5 min-w-0">
              {idx > 0 ? (
                <ChevronLeft
                  className="h-3.5 w-3.5 shrink-0 text-ink-muted ltr:rotate-180"
                  aria-hidden="true"
                />
              ) : null}
              {isLast || !item.to ? (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={cn(
                    'truncate',
                    isLast ? 'font-semibold text-ink' : 'text-ink-muted',
                  )}
                >
                  {item.label}
                </span>
              ) : (
                <Link
                  to={item.to}
                  className="truncate text-ink-secondary transition-colors hover:text-brand-600"
                >
                  {item.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
