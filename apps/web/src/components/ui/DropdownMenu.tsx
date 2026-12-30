import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/cn';

export interface DropdownMenuItem {
  id: string;
  label: string;
  to?: string;
  onSelect?: () => void;
  icon?: ReactNode;
  variant?: 'default' | 'danger';
  dividerBefore?: boolean;
  disabled?: boolean;
}

export interface DropdownMenuProps {
  trigger: ReactNode;
  triggerLabel: string;
  items: DropdownMenuItem[];
  header?: ReactNode;
  align?: 'start' | 'end';
  className?: string;
  triggerClassName?: string;
}

export function DropdownMenu({
  trigger,
  triggerLabel,
  items,
  header,
  align = 'end',
  className,
  triggerClassName,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={cn('relative inline-flex', className)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={triggerLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex items-center gap-2 rounded-lg transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
          triggerClassName,
        )}
      >
        {trigger}
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          className={cn(
            'absolute top-full z-50 mt-2 min-w-56 rounded-xl border border-border bg-surface-elevated p-1.5 shadow-[var(--shadow-elevated)]',
            align === 'end' ? 'end-0' : 'start-0',
          )}
        >
          {header ? (
            <div className="border-b border-border px-3 py-2 mb-1">
              {header}
            </div>
          ) : null}

          <div className="flex flex-col gap-0.5">
            {items.map((item) => {
              const itemClasses = cn(
                'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm font-medium transition-colors cursor-pointer',
                item.variant === 'danger'
                  ? 'text-danger-700 hover:bg-danger-50'
                  : 'text-ink-secondary hover:bg-brand-50 hover:text-brand-700',
                item.disabled && 'pointer-events-none opacity-50',
              );

              return (
                <div key={item.id}>
                  {item.dividerBefore ? (
                    <div className="my-1 border-t border-border" role="separator" />
                  ) : null}
                  {item.to ? (
                    <Link
                      role="menuitem"
                      to={item.to}
                      onClick={() => setOpen(false)}
                      className={itemClasses}
                    >
                      {item.icon ? (
                        <span aria-hidden="true" className="inline-flex shrink-0">
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="truncate">{item.label}</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setOpen(false);
                        item.onSelect?.();
                      }}
                      className={itemClasses}
                    >
                      {item.icon ? (
                        <span aria-hidden="true" className="inline-flex shrink-0">
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="truncate">{item.label}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
