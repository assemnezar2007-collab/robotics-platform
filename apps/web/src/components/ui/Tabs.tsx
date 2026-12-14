import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';

interface TabsContextValue {
  baseId: string;
  activeValue: string;
  fallbackFocusValue: string | null;
  setFallbackFocusValue: (nextValue: string | null) => void;
  setActiveValue: (nextValue: string) => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabsContext(): TabsContextValue {
  const ctx = useContext(TabsContext);
  if (!ctx) {
    throw new Error('Tabs subcomponents must be rendered inside <Tabs>');
  }
  return ctx;
}

function resolveIsRtl(element: HTMLElement): boolean {
  const dirAncestor = element.closest('[dir]');
  const explicitDir = dirAncestor?.getAttribute('dir')?.toLowerCase();
  if (explicitDir === 'rtl') {
    return true;
  }
  if (explicitDir === 'ltr') {
    return false;
  }
  return typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
}

export interface TabsProps {
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children: ReactNode;
}

export function Tabs({
  defaultValue = '',
  value,
  onValueChange,
  className,
  children,
}: TabsProps) {
  const baseId = useId();
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [fallbackFocusValue, setFallbackFocusValue] = useState<string | null>(null);
  const activeValue = value !== undefined ? value : uncontrolledValue;

  const setActiveValue = (nextValue: string) => {
    if (value === undefined) {
      setUncontrolledValue(nextValue);
    }
    onValueChange?.(nextValue);
  };

  return (
    <TabsContext.Provider
      value={{
        baseId,
        activeValue,
        fallbackFocusValue,
        setFallbackFocusValue,
        setActiveValue,
      }}
    >
      <div className={cn('flex flex-col gap-4', className)}>{children}</div>
    </TabsContext.Provider>
  );
}

export interface TabListProps extends HTMLAttributes<HTMLDivElement> {
  label?: string;
}

export function TabList({
  label,
  className,
  onKeyDown,
  children,
  ...props
}: TabListProps) {
  const { activeValue, setFallbackFocusValue } = useTabsContext();
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const listNode = listRef.current;
    if (!listNode) {
      return;
    }

    const enabledTabs = Array.from(
      listNode.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'),
    );
    const hasActiveEnabledTab = enabledTabs.some(
      (tab) => tab.dataset.tabValue === activeValue,
    );
    const nextFallback = hasActiveEnabledTab
      ? null
      : (enabledTabs[0]?.dataset.tabValue ?? null);

    setFallbackFocusValue(nextFallback);
  }, [activeValue, children, setFallbackFocusValue]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) {
      return;
    }

    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]:not([disabled])',
      ),
    );
    if (tabs.length === 0) {
      return;
    }

    const currentIndex = tabs.findIndex((tab) => tab === document.activeElement);
    if (currentIndex === -1) {
      return;
    }

    const isRtl = resolveIsRtl(event.currentTarget);

    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      const delta = isRtl ? -1 : 1;
      nextIndex = (currentIndex + delta + tabs.length) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      const delta = isRtl ? 1 : -1;
      nextIndex = (currentIndex + delta + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex !== null) {
      const nextTab = tabs[nextIndex];
      if (nextTab) {
        event.preventDefault();
        nextTab.focus();
        nextTab.click();
      }
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface-subtle p-1',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface TabProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
}

export function Tab({
  value,
  disabled,
  className,
  onClick,
  children,
  ...props
}: TabProps) {
  const { baseId, activeValue, fallbackFocusValue, setActiveValue } =
    useTabsContext();
  const isSelected = activeValue === value;
  const isTabbable = !disabled && (isSelected || fallbackFocusValue === value);

  return (
    <button
      id={`${baseId}-tab-${value}`}
      data-tab-value={value}
      type="button"
      role="tab"
      disabled={disabled}
      aria-selected={isSelected}
      aria-controls={`${baseId}-panel-${value}`}
      tabIndex={isTabbable ? 0 : -1}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && !disabled) {
          setActiveValue(value);
        }
      }}
      className={cn(
        'inline-flex items-center justify-center rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer',
        'disabled:cursor-not-allowed disabled:opacity-50',
        isSelected
          ? 'bg-surface-elevated text-brand-700 shadow-xs'
          : 'text-ink-secondary hover:text-ink',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export interface TabPanelProps extends HTMLAttributes<HTMLDivElement> {
  value: string;
}

export function TabPanel({ value, className, children, ...props }: TabPanelProps) {
  const { baseId, activeValue } = useTabsContext();
  const isSelected = activeValue === value;

  if (!isSelected) {
    return null;
  }

  return (
    <div
      id={`${baseId}-panel-${value}`}
      role="tabpanel"
      aria-labelledby={`${baseId}-tab-${value}`}
      tabIndex={0}
      className={cn(
        'focus-visible:outline-2 focus-visible:outline-brand-600 rounded-lg',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
