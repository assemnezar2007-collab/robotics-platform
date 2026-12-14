import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { cn } from '../../lib/cn';

export type ToastVariant = 'info' | 'success' | 'warning' | 'danger';

export interface ToastInput {
  id?: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

export interface ToastItem extends Required<Pick<ToastInput, 'title' | 'variant'>> {
  id: string;
  description?: string;
  durationMs: number;
  version: number;
}

interface ToastContextValue {
  toasts: readonly ToastItem[];
  notify: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

const DEFAULT_TOAST_DURATION_MS = 5000;
const MAX_VISIBLE_TOASTS = 5;

const ToastContext = createContext<ToastContextValue | null>(null);

export interface ToastProviderProps {
  children: ReactNode;
  maxToasts?: number;
  closeLabel?: string;
  regionLabel?: string;
}

interface ScheduledTimer {
  version: number;
  handle: ReturnType<typeof setTimeout>;
}

export function ToastProvider({
  children,
  maxToasts = MAX_VISIBLE_TOASTS,
  closeLabel = 'Close notification',
  regionLabel = 'Notifications',
}: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ScheduledTimer>>(new Map());
  const counterRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setToasts([]);
  }, []);

  const notify = useCallback(
    (input: ToastInput): string => {
      counterRef.current += 1;
      const version = counterRef.current;
      const id = input.id ?? `toast-${version}`;
      const durationMs = input.durationMs ?? DEFAULT_TOAST_DURATION_MS;
      const item: ToastItem = {
        id,
        title: input.title,
        description: input.description,
        variant: input.variant ?? 'info',
        durationMs,
        version,
      };

      setToasts((prev) => {
        const withoutDuplicate = prev.filter((existing) => existing.id !== id);
        const next = [...withoutDuplicate, item];
        if (next.length <= maxToasts) {
          return next;
        }
        return next.slice(next.length - maxToasts);
      });

      return id;
    },
    [maxToasts],
  );

  // Reconcile timers outside state updaters so eviction, replacement, dismiss,
  // clearAll, and React StrictMode double-invocations remain pure and leak-free.
  useEffect(() => {
    const timers = timersRef.current;
    const activeById = new Map(toasts.map((toast) => [toast.id, toast]));

    for (const [id, scheduled] of timers.entries()) {
      const current = activeById.get(id);
      if (
        !current ||
        current.version !== scheduled.version ||
        current.durationMs <= 0
      ) {
        clearTimeout(scheduled.handle);
        timers.delete(id);
      }
    }

    for (const toast of toasts) {
      if (toast.durationMs <= 0) {
        continue;
      }
      if (!timers.has(toast.id)) {
        const handle = setTimeout(() => {
          dismiss(toast.id);
        }, toast.durationMs);
        timers.set(toast.id, { version: toast.version, handle });
      }
    }
  }, [toasts, dismiss]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const scheduled of timers.values()) {
        clearTimeout(scheduled.handle);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, notify, dismiss, clearAll }),
    [toasts, notify, dismiss, clearAll],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster
        toasts={toasts}
        onDismiss={dismiss}
        closeLabel={closeLabel}
        regionLabel={regionLabel}
      />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast() must be called inside <ToastProvider>');
  }
  return ctx;
}

export interface ToasterProps {
  toasts: readonly ToastItem[];
  onDismiss: (id: string) => void;
  closeLabel?: string;
  regionLabel?: string;
}

const TOAST_STYLES: Record<ToastVariant, string> = {
  info: 'border-info-200 bg-surface-elevated text-ink',
  success: 'border-success-200 bg-surface-elevated text-ink',
  warning: 'border-warning-200 bg-surface-elevated text-ink',
  danger: 'border-danger-200 bg-surface-elevated text-ink',
};

const ICON_STYLES: Record<ToastVariant, string> = {
  info: 'text-info-600',
  success: 'text-success-600',
  warning: 'text-warning-600',
  danger: 'text-danger-600',
};

const TOAST_ICONS: Record<ToastVariant, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
};

export function Toaster({
  toasts,
  onDismiss,
  closeLabel = 'Close notification',
  regionLabel = 'Notifications',
}: ToasterProps) {
  return (
    <div
      role="region"
      aria-label={regionLabel}
      className="pointer-events-none fixed bottom-4 end-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((toast) => {
        const Icon = TOAST_ICONS[toast.variant];
        const isAssertive = toast.variant === 'danger' || toast.variant === 'warning';

        return (
          <div
            key={toast.id}
            role={isAssertive ? 'alert' : 'status'}
            aria-live={isAssertive ? 'assertive' : 'polite'}
            aria-atomic="true"
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-xl border p-4 shadow-elevated text-start',
              TOAST_STYLES[toast.variant],
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn('mt-0.5 h-5 w-5 shrink-0', ICON_STYLES[toast.variant])}
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-bold text-ink">{toast.title}</p>
              {toast.description && (
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={closeLabel}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink cursor-pointer"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
