import { Mail, Package } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  Alert,
  Badge,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ScrollReveal,
  Skeleton,
  SpotlightCard,
} from '../../../components/ui';
import { usePublicSettingsQuery } from '../../admin/ops/hooks/use-admin-ops';

export function ContactPage() {
  const { t } = useTranslation(['common']);
  const settingsQuery = usePublicSettingsQuery();
  const supportEmail = settingsQuery.data?.supportEmail ?? null;

  return (
    <div className="pb-16">
      <section className="rp-grid-bg border-b border-border bg-gradient-to-b from-brand-50/70 via-surface to-surface py-12">
        <div className="rp-container max-w-4xl space-y-3 text-start">
          <Badge variant="brand" dot>
            {t('common:pages.contact.eyebrow')}
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            {t('common:pages.contact.title')}
          </h1>
          <p className="text-base leading-relaxed text-ink-secondary">
            {t('common:pages.contact.subtitle')}
          </p>
        </div>
      </section>

      <div className="rp-container pt-10 space-y-8 text-start">
        <div className="grid gap-6 md:grid-cols-2">
          <ScrollReveal>
            <SpotlightCard className="h-full">
              <CardHeader>
                <span className="mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <Mail aria-hidden="true" className="h-5 w-5" />
                </span>
                <CardTitle>{t('common:pages.contact.emailCardTitle')}</CardTitle>
                <CardDescription>
                  {t('common:pages.contact.emailCardDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {settingsQuery.isLoading ? (
                  <Skeleton className="h-10 w-56 rounded-lg" />
                ) : supportEmail ? (
                  <>
                    <p
                      dir="ltr"
                      className="inline-block rounded-lg border border-border bg-surface-subtle px-3 py-2 font-mono text-sm font-semibold text-ink"
                    >
                      {supportEmail}
                    </p>
                    <div>
                      <a
                        href={`mailto:${supportEmail}`}
                        className="rp-btn-kinetic inline-flex h-10 items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-bold text-white hover:bg-brand-600"
                      >
                        <Mail aria-hidden="true" className="h-4 w-4" />
                        <span>{t('common:pages.contact.emailAction')}</span>
                      </a>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-ink-muted">
                    {t('common:pages.contact.emailUnavailable')}
                  </p>
                )}
              </CardContent>
            </SpotlightCard>
          </ScrollReveal>

          <ScrollReveal delayMs={80}>
            <SpotlightCard className="h-full">
              <CardHeader>
                <span className="mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-stone-900 text-brand-400">
                  <Package aria-hidden="true" className="h-5 w-5" />
                </span>
                <CardTitle>{t('common:pages.contact.ordersCardTitle')}</CardTitle>
                <CardDescription>
                  {t('common:pages.contact.ordersCardDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  to={ROUTES.ACCOUNT_ORDERS}
                  className="rp-btn-kinetic inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink hover:border-brand-300 hover:bg-brand-50/50"
                >
                  <span>{t('common:pages.contact.ordersAction')}</span>
                </Link>
              </CardContent>
            </SpotlightCard>
          </ScrollReveal>
        </div>

        <Alert variant="info" title={t('common:pages.contact.formNoticeTitle')}>
          {t('common:pages.contact.formNoticeBody')}
        </Alert>
      </div>
    </div>
  );
}
