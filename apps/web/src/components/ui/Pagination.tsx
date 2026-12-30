import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Button } from './Button';

export interface PaginationProps {
  page: number;
  totalPages: number;
  totalItems?: number;
  onPageChange: (nextPage: number) => void;
  previousLabel: string;
  nextLabel: string;
  summaryText?: string;
  disabled?: boolean;
  className?: string;
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  onPageChange,
  previousLabel,
  nextLabel,
  summaryText,
  disabled = false,
  className,
}: PaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const canGoPrev = page > 1 && !disabled;
  const canGoNext = page < safeTotalPages && !disabled;

  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-border pt-4',
        className,
      )}
    >
      <p className="text-xs sm:text-sm text-ink-muted">
        {summaryText ??
          `${page} / ${safeTotalPages}${typeof totalItems === 'number' ? ` (${totalItems})` : ''}`}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canGoPrev}
          onClick={() => onPageChange(page - 1)}
          startIcon={
            <ChevronRight className="h-4 w-4 ltr:rotate-180" aria-hidden="true" />
          }
        >
          {previousLabel}
        </Button>
        <span className="min-w-[3.5rem] text-center text-xs font-semibold tabular-nums text-ink-secondary">
          {page} / {safeTotalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canGoNext}
          onClick={() => onPageChange(page + 1)}
          endIcon={
            <ChevronLeft className="h-4 w-4 ltr:rotate-180" aria-hidden="true" />
          }
        >
          {nextLabel}
        </Button>
      </div>
    </div>
  );
}
