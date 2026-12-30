import { BookOpen, CircuitBoard, Cpu, Globe, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  Badge,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ScrollReveal,
  SpotlightCard,
} from '../../../components/ui';

export function AboutPage() {
  const { t } = useTranslation(['common']);

  return (
    <div className="pb-16">
      <section className="rp-grid-bg border-b border-border bg-gradient-to-b from-brand-50/70 via-surface to-surface py-12">
        <div className="rp-container grid items-center gap-8 lg:grid-cols-12 text-start">
          <div className="space-y-4 lg:col-span-6">
            <Badge variant="brand" dot>
              {t('common:pages.about.eyebrow')}
            </Badge>
            <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
              {t('common:pages.about.title')}
            </h1>
            <p className="text-base leading-relaxed text-ink-secondary">
              {t('common:pages.about.subtitle')}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to={ROUTES.COURSES}
                className="rp-btn-kinetic inline-flex h-10 items-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-bold text-white hover:bg-brand-600"
              >
                <BookOpen aria-hidden="true" className="h-4 w-4" />
                <span>{t('common:pages.about.ctaCourses')}</span>
              </Link>
              <Link
                to={ROUTES.STORE}
                className="rp-btn-kinetic inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-5 text-sm font-semibold text-ink hover:border-brand-300"
              >
                <ShoppingBag aria-hidden="true" className="h-4 w-4 text-brand-600" />
                <span>{t('common:pages.about.ctaStore')}</span>
              </Link>
            </div>
          </div>

          <div className="overflow-hidden rounded-3xl border border-border shadow-[var(--shadow-elevated)] lg:col-span-6">
            <img
              src="/images/student-workshop.jpg"
              alt={t('common:pages.about.title')}
              className="aspect-[16/10] w-full object-cover transition-transform duration-500 hover:scale-105"
            />
          </div>
        </div>
      </section>

      <div className="rp-container pt-12 space-y-10 text-start">
        <ScrollReveal>
          <div className="rounded-3xl bg-surface-dark p-7 text-white sm:p-9">
            <div className="flex items-center gap-2.5 text-brand-400">
              <Cpu aria-hidden="true" className="h-5 w-5" />
              <h2 className="text-xl font-extrabold">
                {t('common:pages.about.missionTitle')}
              </h2>
            </div>
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-stone-300 sm:text-base">
              {t('common:pages.about.missionBody')}
            </p>
          </div>
        </ScrollReveal>

        <section className="space-y-5">
          <h2 className="text-2xl font-extrabold text-ink">
            {t('common:pages.about.pillarsTitle')}
          </h2>
          <div className="grid gap-5 md:grid-cols-3">
            {[
              {
                key: 'education',
                icon: BookOpen,
                title: t('common:pages.about.pillars.educationTitle'),
                body: t('common:pages.about.pillars.educationBody'),
              },
              {
                key: 'hardware',
                icon: CircuitBoard,
                title: t('common:pages.about.pillars.hardwareTitle'),
                body: t('common:pages.about.pillars.hardwareBody'),
              },
              {
                key: 'arabic',
                icon: Globe,
                title: t('common:pages.about.pillars.arabicTitle'),
                body: t('common:pages.about.pillars.arabicBody'),
              },
            ].map(({ key, icon: Icon, title, body }, idx) => (
              <ScrollReveal key={key} delayMs={idx * 70}>
                <SpotlightCard className="h-full">
                  <CardHeader>
                    <span className="mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                      <Icon aria-hidden="true" className="h-5 w-5" />
                    </span>
                    <CardTitle>{title}</CardTitle>
                    <CardDescription className="leading-relaxed">
                      {body}
                    </CardDescription>
                  </CardHeader>
                  <CardContent />
                </SpotlightCard>
              </ScrollReveal>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
