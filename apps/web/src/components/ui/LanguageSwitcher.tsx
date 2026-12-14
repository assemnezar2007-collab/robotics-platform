import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PreferredLanguage } from '@robotics-platform/shared';
import { getCurrentLanguage, setAppLanguage } from '../../i18n';
import { cn } from '../../lib/cn';

export interface LanguageSwitcherProps {
  className?: string;
}

const LANGUAGES: readonly {
  code: PreferredLanguage;
  label: string;
  ariaLabelKey: 'language.switchToArabic' | 'language.switchToEnglish';
}[] = [
  { code: 'ar', label: 'العربية', ariaLabelKey: 'language.switchToArabic' },
  { code: 'en', label: 'EN', ariaLabelKey: 'language.switchToEnglish' },
];

export function LanguageSwitcher({ className }: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation('common');
  const activeLanguage = getCurrentLanguage(i18n);

  const handleSelect = (language: PreferredLanguage) => {
    void setAppLanguage(language);
  };

  return (
    <div
      role="group"
      aria-label={t('a11y.languageSwitcher')}
      className={cn(
        'inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle p-1',
        className,
      )}
    >
      <Languages aria-hidden="true" className="ms-1.5 h-4 w-4 text-ink-muted shrink-0" />
      {LANGUAGES.map((item) => {
        const isActive = activeLanguage === item.code;
        return (
          <button
            key={item.code}
            type="button"
            lang={item.code}
            aria-label={t(item.ariaLabelKey)}
            aria-pressed={isActive}
            onClick={() => handleSelect(item.code)}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer',
              isActive
                ? 'bg-surface-elevated text-brand-700 shadow-xs'
                : 'text-ink-secondary hover:text-ink',
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
