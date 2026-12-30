import { ArrowLeft, Bot, CircuitBoard, Cpu, ShoppingBag, Wifi } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  Badge,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ScrollReveal,
  SpotlightCard,
} from '../../../components/ui';

const TRACK_ITEMS = [
  {
    key: 'electronicsTrack',
    domain: 'electronics',
    icon: CircuitBoard,
    image: '/images/student-workshop.jpg',
    accentBg: 'bg-amber-50 text-amber-700',
  },
  {
    key: 'embeddedTrack',
    domain: 'embedded',
    icon: Cpu,
    image: '/images/embedded-projects.jpg',
    accentBg: 'bg-stone-900 text-brand-400',
  },
  {
    key: 'iotTrack',
    domain: 'iot',
    icon: Wifi,
    image: '/images/kits-showcase.jpg',
    accentBg: 'bg-brand-50 text-brand-600',
  },
  {
    key: 'roboticsTrack',
    domain: 'robotics',
    icon: Bot,
    image: '/images/hero-robotics-lab.jpg',
    accentBg: 'bg-brand-500 text-white',
  },
] as const;

export function LearningTracksPage() {
  const { t } = useTranslation(['common']);

  return (
    <div className="pb-16">
      <section className="rp-grid-bg border-b border-border bg-gradient-to-b from-brand-50/80 via-surface to-surface py-12">
        <div className="rp-container max-w-4xl space-y-3 text-start">
          <Badge variant="brand" dot>
            {t('common:pages.tracks.eyebrow')}
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            {t('common:pages.tracks.title')}
          </h1>
          <p className="text-base leading-relaxed text-ink-secondary">
            {t('common:pages.tracks.subtitle')}
          </p>
        </div>
      </section>

      <section className="rp-container pt-10 text-start">
        <div className="grid gap-6 md:grid-cols-2">
          {TRACK_ITEMS.map(({ key, domain, icon: Icon, image, accentBg }, idx) => (
            <ScrollReveal key={key} delayMs={idx * 70}>
              <SpotlightCard className="group flex h-full flex-col overflow-hidden">
                <div className="relative aspect-[16/8] w-full overflow-hidden bg-surface-dark">
                  <img
                    src={image}
                    alt={t(`common:pages.tracks.items.${key}.title`)}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-stone-950/70 via-transparent to-transparent" />
                  <div className="absolute bottom-3 start-3 flex items-center gap-2">
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl shadow-md ${accentBg}`}
                    >
                      <Icon aria-hidden="true" className="h-5 w-5" />
                    </span>
                    <Badge variant="neutral" size="sm" className="bg-surface-elevated/95">
                      {t(`common:pages.tracks.items.${key}.level`)}
                    </Badge>
                  </div>
                </div>

                <CardHeader className="space-y-2">
                  <CardTitle className="text-xl">
                    {t(`common:pages.tracks.items.${key}.title`)}
                  </CardTitle>
                  <CardDescription className="leading-relaxed">
                    {t(`common:pages.tracks.items.${key}.description`)}
                  </CardDescription>
                </CardHeader>

                <CardContent className="flex-1">
                  <div className="rounded-xl border border-border bg-surface-subtle/70 p-3.5 text-xs font-semibold text-ink-secondary">
                    {t(`common:pages.tracks.items.${key}.topics`)}
                  </div>
                </CardContent>

                <CardFooter className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                  <Link
                    to={`${ROUTES.COURSES}?domain=${domain}`}
                    className="rp-btn-kinetic inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-bold text-white hover:bg-brand-600"
                  >
                    <span>{t('common:pages.tracks.browseCoursesCta')}</span>
                    <ArrowLeft aria-hidden="true" className="h-4 w-4 ltr:rotate-180" />
                  </Link>
                  <Link
                    to={ROUTES.STORE}
                    className="rp-btn-kinetic inline-flex h-9 items-center gap-1.5 rounded-xl border border-border-strong bg-surface-elevated px-3.5 text-sm font-semibold text-ink hover:border-brand-300 hover:bg-brand-50/50"
                  >
                    <ShoppingBag aria-hidden="true" className="h-4 w-4 text-brand-600" />
                    <span>{t('common:pages.tracks.browseStoreCta')}</span>
                  </Link>
                </CardFooter>
              </SpotlightCard>
            </ScrollReveal>
          ))}
        </div>
      </section>
    </div>
  );
}
