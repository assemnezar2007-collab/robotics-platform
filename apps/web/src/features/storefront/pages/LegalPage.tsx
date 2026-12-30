import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../../../components/ui';

export interface LegalPageProps {
  kind: 'privacy' | 'terms';
}

export function LegalPage({ kind }: LegalPageProps) {
  const { t } = useTranslation(['common']);

  const title =
    kind === 'privacy'
      ? t('common:pages.legal.privacyTitle')
      : t('common:pages.legal.termsTitle');
  const subtitle =
    kind === 'privacy'
      ? t('common:pages.legal.privacySubtitle')
      : t('common:pages.legal.termsSubtitle');

  const sectionPrefix =
    kind === 'privacy'
      ? 'common:pages.legal.privacySections'
      : 'common:pages.legal.termsSections';

  const sections = ['s1', 's2', 's3'] as const;

  return (
    <div className="rp-container py-10 sm:py-14 space-y-8 text-start">
      <div className="max-w-3xl space-y-3">
        <Badge variant="brand" dot>
          <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{title}</span>
        </Badge>
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {title}
        </h1>
        <p className="text-base leading-relaxed text-ink-secondary">
          {subtitle}
        </p>
      </div>

      <div className="space-y-4 max-w-3xl">
        {sections.map((sectionKey) => (
          <Card key={sectionKey}>
            <CardHeader>
              <CardTitle className="text-lg">
                {t(`${sectionPrefix}.${sectionKey}Title`)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-ink-secondary">
                {t(`${sectionPrefix}.${sectionKey}Body`)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
