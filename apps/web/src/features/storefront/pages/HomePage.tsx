import { useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CircuitBoard,
  Clock,
  Cpu,
  Layers,
  Package,
  Radio,
  ShoppingBag,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../../../app/router/routes.constants';
import { useAuth } from '../../../auth';
import {
  Badge,
  ScrollReveal,
  Skeleton,
} from '../../../components/ui';
import { cn } from '../../../lib/cn';
import { getCurrentLanguage } from '../../../i18n';
import { formatEgp } from '../../../lib/formatters';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import { useCoursesQuery } from '../../courses/hooks/use-courses';
import { useProductsQuery } from '../../catalog/hooks/use-catalog';

const TECH_STRIP_ITEMS = [
  'Arduino',
  'ESP32',
  'IoT',
  'Electronics',
  'Sensors',
  'Embedded Systems',
] as const;

const JOURNEY_STAGES = [
  { key: 'electronics', code: '01' },
  { key: 'arduino', code: '02' },
  { key: 'esp32', code: '03' },
  { key: 'sensors', code: '04' },
  { key: 'iot', code: '05' },
  { key: 'projects', code: '06' },
] as const;

const KIT_HOTSPOTS = [
  { id: 'esp32', x: '27%', y: '34%', label: 'ESP32-S3 // Wi-Fi + BLE' },
  { id: 'sensors', x: '56%', y: '28%', label: 'Ultrasonic & LiDAR Sensors' },
  { id: 'actuators', x: '72%', y: '64%', label: 'Actuators & Servos' },
  { id: 'display', x: '37%', y: '72%', label: 'OLED & Prototyping Kit' },
] as const;

const LEARN_BUILD_STEPS = [
  { numKey: 'contentNum', titleKey: 'contentTitle', descKey: 'contentDesc' },
  { numKey: 'hardwareNum', titleKey: 'hardwareTitle', descKey: 'hardwareDesc' },
  { numKey: 'practiceNum', titleKey: 'practiceTitle', descKey: 'practiceDesc' },
  { numKey: 'projectsNum', titleKey: 'projectsTitle', descKey: 'projectsDesc' },
] as const;

const WHY_PLATFORM_ROWS = [
  { num: '01', titleKey: 'w1Title', descKey: 'w1Desc' },
  { num: '02', titleKey: 'w2Title', descKey: 'w2Desc' },
  { num: '03', titleKey: 'w3Title', descKey: 'w3Desc' },
  { num: '04', titleKey: 'w4Title', descKey: 'w4Desc' },
  { num: '05', titleKey: 'w5Title', descKey: 'w5Desc' },
] as const;

export function HomePage() {
  const { t } = useTranslation(['common', 'navigation', 'lms', 'catalog']);
  const lang = getCurrentLanguage();
  const { isAuthenticated } = useAuth();

  const [activeStageIndex, setActiveStageIndex] = useState(2);
  const [activeHotspot, setActiveHotspot] = useState<string>('esp32');
  const [heroTilt, setHeroTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });

  // Fetch actual single flagship course & real available store products
  const coursesQuery = useCoursesQuery({ limit: 1 });
  const productsQuery = useProductsQuery({ limit: 6 });

  const flagshipCourse = coursesQuery.data?.items?.[0] ?? null;
  const storeProducts = productsQuery.data?.items ?? [];

  const flagshipCourseUrl = flagshipCourse
    ? `/courses/${encodeURIComponent(flagshipCourse.slug)}`
    : ROUTES.COURSES;

  const flagshipTitle = flagshipCourse
    ? lang === 'ar' && flagshipCourse.titleAr
      ? flagshipCourse.titleAr
      : flagshipCourse.title
    : t('common:landing.editorial.flagship.fallbackTitle');

  const flagshipDescription = flagshipCourse
    ? (lang === 'ar' && flagshipCourse.descriptionAr
        ? flagshipCourse.descriptionAr
        : flagshipCourse.description) ||
      (lang === 'ar' && flagshipCourse.subtitleAr
        ? flagshipCourse.subtitleAr
        : flagshipCourse.subtitle)
    : t('common:landing.editorial.flagship.fallbackDescription');

  const flagshipThumb =
    flagshipCourse?.thumbnailUrl && isSafeAssetUrl(flagshipCourse.thumbnailUrl)
      ? flagshipCourse.thumbnailUrl
      : '/images/embedded-projects.jpg';

  const flagshipMinutes = flagshipCourse
    ? Math.max(0, Math.round(flagshipCourse.stats.totalDurationSec / 60))
    : 0;

  const flagshipOutcomes =
    flagshipCourse && flagshipCourse.learningOutcomes.length > 0
      ? flagshipCourse.learningOutcomes.slice(0, 4)
      : [
          t('common:landing.editorial.flagship.outcomesFallback.o1'),
          t('common:landing.editorial.flagship.outcomesFallback.o2'),
          t('common:landing.editorial.flagship.outcomesFallback.o3'),
          t('common:landing.editorial.flagship.outcomesFallback.o4'),
        ];

  const activeStage = JOURNEY_STAGES[activeStageIndex] ?? JOURNEY_STAGES[0];
  const leadProduct = storeProducts[0] ?? null;
  const secondaryProducts = storeProducts.slice(1, 5);

  const handleHeroMove = (e: MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = (e.clientX - rect.left) / rect.width;
    const yRatio = (e.clientY - rect.top) / rect.height;
    setHeroTilt({
      rx: (0.5 - yRatio) * 5.5,
      ry: (xRatio - 0.5) * 7,
      gx: Math.round(xRatio * 100),
      gy: Math.round(yRatio * 100),
    });
  };

  const handleHeroLeave = () => {
    setHeroTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
  };

  return (
    <div className="flex flex-col overflow-x-clip">
      {/* =================================================================== */}
      {/* A. ASYMMETRIC EDITORIAL HERO                                        */}
      {/* =================================================================== */}
      <section
        onMouseMove={handleHeroMove}
        onMouseLeave={handleHeroLeave}
        className="rp-blueprint-grid relative overflow-hidden border-b border-border bg-surface py-12 sm:py-16 lg:py-24"
      >
        {/* Subtle cursor-tracking warm orange engineering glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-500"
          style={{
            background: `radial-gradient(680px circle at ${heroTilt.gx}% ${heroTilt.gy}%, rgba(249, 115, 22, 0.11), transparent 62%)`,
          }}
        />

        {/* Decorative subtle SVG circuit traces */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute end-0 top-0 h-full w-1/2 opacity-[0.14] text-brand-500"
          viewBox="0 0 600 600"
          fill="none"
        >
          <path
            d="M40 90 H210 L260 140 H540"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <circle cx="210" cy="90" r="4" fill="currentColor" />
          <circle cx="260" cy="140" r="4" fill="currentColor" />
          <path
            d="M120 480 H320 L380 420 H580"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <circle cx="320" cy="480" r="4" fill="currentColor" />
          <circle cx="380" cy="420" r="4" fill="currentColor" />
        </svg>

        <div className="rp-container relative">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Start Column: Monumental Asymmetric Typography */}
            <div className="rp-animate-fade-up space-y-7 text-start lg:col-span-6">
              <div className="inline-flex items-center gap-2.5 border-s-2 border-brand-500 ps-3">
                <span className="h-2 w-2 rounded-full bg-brand-500" />
                <span
                  dir="ltr"
                  className="font-mono text-xs font-bold uppercase tracking-wider text-brand-700"
                >
                  {t('common:landing.hero.badge')}
                </span>
              </div>

              <h1 className="rp-display text-4xl font-black leading-[1.12] text-ink sm:text-5xl lg:text-[3.5rem]">
                {t('common:landing.hero.title')}
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                {t('common:landing.hero.subtitle')}
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  to={flagshipCourseUrl}
                  className="rp-btn-kinetic group inline-flex h-13 items-center justify-center gap-2.5 rounded-xl bg-brand-600 px-7 text-base font-bold text-white shadow-sm hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                >
                  <span>{t('common:landing.hero.primaryCta')}</span>
                  <ArrowLeft
                    aria-hidden="true"
                    className="h-4 w-4 transition-transform group-hover:-translate-x-1 ltr:rotate-180 ltr:group-hover:translate-x-1"
                  />
                </Link>
                <Link
                  to={ROUTES.STORE}
                  className="rp-btn-kinetic inline-flex h-13 items-center justify-center gap-2.5 rounded-xl border border-ink/20 bg-surface-elevated px-6 text-base font-bold text-ink hover:border-brand-500 hover:text-brand-700"
                >
                  <ShoppingBag
                    aria-hidden="true"
                    className="h-4 w-4 text-brand-600"
                  />
                  <span>{t('common:landing.hero.secondaryCta')}</span>
                </Link>
              </div>

              {/* Crisp technical spec footer inside Hero */}
              <div className="grid grid-cols-3 gap-4 border-t border-border pt-6">
                <div>
                  <p className="font-mono text-[11px] font-bold text-brand-600">
                    01
                  </p>
                  <p className="mt-1 text-xs font-semibold text-ink sm:text-sm">
                    {t('common:landing.hero.highlights.tracks')}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[11px] font-bold text-brand-600">
                    02
                  </p>
                  <p className="mt-1 text-xs font-semibold text-ink sm:text-sm">
                    {t('common:landing.hero.highlights.kits')}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[11px] font-bold text-brand-600">
                    03
                  </p>
                  <p className="mt-1 text-xs font-semibold text-ink sm:text-sm">
                    {t('common:landing.hero.highlights.projects')}
                  </p>
                </div>
              </div>
            </div>

            {/* End Column: Architectural Industrial Hardware Showcase */}
            <div className="lg:col-span-6">
              <div className="relative mx-auto max-w-xl">
                {/* Engineering crop marks */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-3 -start-3 font-mono text-sm font-bold text-brand-500"
                >
                  +
                </span>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-3 -end-3 font-mono text-sm font-bold text-brand-500"
                >
                  +
                </span>

                <div
                  className="relative overflow-hidden rounded-2xl border border-stone-300/80 bg-surface-dark p-1.5 shadow-[var(--shadow-elevated)] transition-transform duration-300 ease-out"
                  style={{
                    transform: `perspective(1100px) rotateX(${heroTilt.rx}deg) rotateY(${heroTilt.ry}deg)`,
                  }}
                >
                  <div className="relative overflow-hidden rounded-xl">
                    <img
                      src="/images/hero-robotics-lab.jpg"
                      alt={t('common:landing.hero.labCard.title')}
                      className="aspect-[16/11] w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#141210]/90 via-[#141210]/20 to-transparent" />

                    {/* Top engineering status overlay */}
                    <div
                      dir="ltr"
                      className="absolute top-3.5 inset-x-3.5 flex items-center justify-between"
                    >
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#141210]/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-brand-400 backdrop-blur border border-white/10">
                        <Radio aria-hidden="true" className="h-3 w-3" />
                        <span>ESP32-S3 // ARDUINO // IOT</span>
                      </span>
                      <span className="hidden rounded-md bg-brand-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white sm:inline-block">
                        LAB READY
                      </span>
                    </div>

                    {/* Bottom editorial caption */}
                    <div className="absolute bottom-4 inset-x-4 flex items-end justify-between gap-4 text-start text-white">
                      <div className="max-w-[70%]">
                        <p className="text-[11px] font-bold text-brand-300">
                          {t('common:landing.hero.labCard.label')}
                        </p>
                        <p className="mt-0.5 text-base font-extrabold sm:text-lg">
                          {t('common:landing.hero.labCard.title')}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Secondary floating technical callout card — anchored at end side, zero text overlap */}
                <div className="rp-animate-float pointer-events-none absolute -bottom-6 end-5 hidden items-center gap-3 rounded-xl border border-border bg-surface-elevated/95 px-4 py-2.5 shadow-lg backdrop-blur sm:flex">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
                    <Cpu aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="text-start">
                    <p
                      dir="ltr"
                      className="font-mono text-xs font-bold text-ink"
                    >
                      ESP32 + Arduino
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {t('common:landing.hero.labCard.modules.mcuDesc')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* B. TYPOGRAPHIC TECHNOLOGY STRIP (Deep Carbon — Zero Cards)          */}
      {/* =================================================================== */}
      <section
        aria-label={t('common:landing.editorial.techStripLabel')}
        className="border-b border-stone-800 bg-surface-dark py-5 text-white"
      >
        <div className="rp-container">
          <div
            dir="ltr"
            className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
          >
            {TECH_STRIP_ITEMS.map((item, idx) => (
              <div
                key={item}
                className="flex items-center gap-6"
              >
                <span className="font-mono text-sm font-bold tracking-widest uppercase text-stone-200 transition-colors hover:text-brand-400 sm:text-base">
                  {item}
                </span>
                {idx < TECH_STRIP_ITEMS.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="hidden h-1.5 w-1.5 rotate-45 bg-brand-500 sm:inline-block"
                  />
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* C. FLAGSHIP LEARNING EXPERIENCE — ONE MAIN COURSE (Editorial Spread)*/}
      {/* =================================================================== */}
      <section className="border-b border-border bg-surface-elevated py-16 sm:py-24">
        <div className="rp-container space-y-12 text-start">
          <ScrollReveal>
            <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
              <div className="space-y-3 lg:col-span-7">
                <p className="font-mono text-xs font-bold tracking-wide text-brand-600">
                  {t('common:landing.editorial.flagship.index')}
                </p>
                <h2 className="rp-display text-3xl font-black tracking-tight text-ink sm:text-4xl lg:text-[2.75rem] lg:leading-[1.15]">
                  {t('common:landing.editorial.flagship.title')}
                </h2>
              </div>
              <p className="text-sm leading-relaxed text-ink-secondary sm:text-base lg:col-span-5">
                {t('common:landing.editorial.flagship.subtitle')}
              </p>
            </div>
          </ScrollReveal>

          {/* Interactive 6-Stage Progression Rail inside the Single Course */}
          <ScrollReveal delayMs={50}>
            <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                  {t('common:landing.editorial.flagship.journeyLabel')}
                </p>
                <span
                  dir="ltr"
                  className="font-mono text-xs font-bold text-brand-600"
                >
                  STAGE {activeStage.code} / 06
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {JOURNEY_STAGES.map((stage, idx) => {
                  const isActive = idx === activeStageIndex;
                  const isPassed = idx <= activeStageIndex;
                  return (
                    <button
                      key={stage.key}
                      type="button"
                      onClick={() => setActiveStageIndex(idx)}
                      onMouseEnter={() => setActiveStageIndex(idx)}
                      className={cn(
                        'group relative flex flex-col gap-1.5 rounded-xl border p-3.5 text-start transition-all duration-250 cursor-pointer',
                        isActive
                          ? 'border-brand-500 bg-brand-600 text-white shadow-md'
                          : isPassed
                            ? 'border-brand-200 bg-brand-50/70 text-ink hover:border-brand-400'
                            : 'border-border bg-surface-elevated text-ink-secondary hover:border-brand-300',
                      )}
                    >
                      <span
                        className={cn(
                          'font-mono text-[11px] font-bold',
                          isActive ? 'text-orange-100' : 'text-brand-600',
                        )}
                      >
                        {stage.code}
                      </span>
                      <span className="text-xs font-extrabold sm:text-sm">
                        {t(
                          `common:landing.editorial.flagship.stages.${stage.key}.label`,
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-start gap-3 border-t border-border pt-4">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-500" />
                <p className="text-sm font-medium leading-relaxed text-ink">
                  {t(
                    `common:landing.editorial.flagship.stages.${activeStage.key}.detail`,
                  )}
                </p>
              </div>
            </div>
          </ScrollReveal>

          {/* Monumental Single-Course Editorial Showcase */}
          <ScrollReveal delayMs={90}>
            {coursesQuery.isLoading ? (
              <Skeleton className="h-[420px] rounded-3xl" />
            ) : (
              <div className="grid overflow-hidden rounded-3xl border border-border bg-surface shadow-[var(--shadow-card)] lg:grid-cols-12">
                {/* Large Course Hardware Visual + Live Metadata Strip */}
                <div className="relative flex flex-col justify-between bg-surface-dark lg:col-span-6">
                  <div className="relative h-full min-h-72 overflow-hidden">
                    <img
                      src={flagshipThumb}
                      alt={flagshipTitle}
                      className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#141210] via-[#141210]/30 to-transparent" />

                    {flagshipCourse ? (
                      <div className="absolute top-5 start-5 flex flex-wrap gap-2">
                        <Badge variant="brand" size="sm">
                          {t(`lms:catalog.levels.${flagshipCourse.level}`, {
                            defaultValue: flagshipCourse.level,
                          })}
                        </Badge>
                        <Badge
                          variant="neutral"
                          size="sm"
                          className="bg-[#141210]/80 text-stone-200 border-stone-700"
                        >
                          {t(`lms:catalog.domains.${flagshipCourse.domain}`, {
                            defaultValue: flagshipCourse.domain,
                          })}
                        </Badge>
                      </div>
                    ) : null}

                    {/* Real course specs — strictly rendered only when available from API */}
                    {flagshipCourse ? (
                      <div className="absolute bottom-5 inset-x-5 flex flex-wrap items-center gap-4 border-t border-white/15 pt-4 text-xs text-stone-200">
                        {flagshipCourse.stats.totalLessons > 0 ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <BookOpen
                              aria-hidden="true"
                              className="h-4 w-4 text-brand-400"
                            />
                            <span>
                              {flagshipCourse.stats.totalLessons}{' '}
                              {t('common:landing.editorial.flagship.lessonsUnit')}
                            </span>
                          </span>
                        ) : null}
                        {flagshipMinutes > 0 ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <Clock
                              aria-hidden="true"
                              className="h-4 w-4 text-brand-400"
                            />
                            <span>
                              {flagshipMinutes}{' '}
                              {t('common:landing.featuredCourses.minutesUnit')}
                            </span>
                          </span>
                        ) : null}
                        <span className="ms-auto rounded-lg bg-brand-600 px-3 py-1 font-mono text-sm font-extrabold text-white">
                          {flagshipCourse.pricingType === 'free'
                            ? t('common:landing.featuredCourses.freeLabel')
                            : formatEgp(
                                flagshipCourse.salePrice ?? flagshipCourse.price,
                                lang,
                              )}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Editorial Details Column */}
                <div className="flex flex-col justify-between gap-7 p-7 sm:p-10 lg:col-span-6">
                  <div className="space-y-5">
                    <h3 className="rp-display text-2xl font-black leading-snug text-ink sm:text-3xl">
                      {flagshipTitle}
                    </h3>
                    <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                      {flagshipDescription}
                    </p>

                    <div className="space-y-3 border-t border-border pt-5">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-brand-700">
                        {t('common:landing.editorial.flagship.whatYouLearnTitle')}
                      </p>
                      <ul className="space-y-2.5">
                        {flagshipOutcomes.map((outcome, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2.5 text-sm leading-relaxed text-ink"
                          >
                            <CheckCircle2
                              aria-hidden="true"
                              className="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
                            />
                            <span>{outcome}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-2 border-t border-border pt-5">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                        {t('common:landing.editorial.flagship.technologiesTitle')}
                      </p>
                      <div dir="ltr" className="flex flex-wrap gap-1.5">
                        {[
                          'Electronics',
                          'Arduino',
                          'ESP32',
                          'Sensors',
                          'IoT',
                          'Embedded C',
                        ].map((tech) => (
                          <span
                            key={tech}
                            className="rounded-md border border-border bg-surface-elevated px-2.5 py-1 font-mono text-xs font-semibold text-ink-secondary"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Link
                      to={flagshipCourseUrl}
                      className="rp-btn-kinetic group inline-flex h-12 items-center justify-center gap-2.5 rounded-xl bg-brand-600 px-6 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
                    >
                      <span>{t('common:landing.editorial.flagship.enrollCta')}</span>
                      <ArrowLeft
                        aria-hidden="true"
                        className="h-4 w-4 transition-transform group-hover:-translate-x-1 ltr:rotate-180"
                      />
                    </Link>
                    <Link
                      to={ROUTES.COURSES}
                      className="inline-flex h-12 items-center justify-center rounded-xl px-4 text-sm font-bold text-ink-secondary transition-colors hover:text-brand-700"
                    >
                      {t('common:landing.editorial.flagship.inspectCurriculum')}
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </ScrollReveal>
        </div>
      </section>

      {/* =================================================================== */}
      {/* D. PROMINENT ELECTRONICS & ROBOTICS STORE (Asymmetric Tech Retail)  */}
      {/* =================================================================== */}
      <section className="border-b border-border bg-surface py-16 sm:py-24">
        <div className="rp-container space-y-12 text-start">
          <ScrollReveal>
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl space-y-3">
                <p className="font-mono text-xs font-bold tracking-wide text-brand-600">
                  {t('common:landing.editorial.storeShowcase.index')}
                </p>
                <h2 className="rp-display text-3xl font-black tracking-tight text-ink sm:text-4xl lg:text-[2.65rem] lg:leading-[1.15]">
                  {t('common:landing.editorial.storeShowcase.title')}
                </h2>
                <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                  {t('common:landing.editorial.storeShowcase.subtitle')}
                </p>
              </div>
              <Link
                to={ROUTES.STORE}
                className="rp-btn-kinetic group inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-ink bg-surface-dark px-6 text-sm font-bold text-white hover:border-brand-600 hover:bg-brand-600"
              >
                <ShoppingBag aria-hidden="true" className="h-4 w-4" />
                <span>
                  {t('common:landing.editorial.storeShowcase.exploreAllCta')}
                </span>
                <ArrowLeft
                  aria-hidden="true"
                  className="h-4 w-4 transition-transform group-hover:-translate-x-1 ltr:rotate-180"
                />
              </Link>
            </div>
          </ScrollReveal>

          {productsQuery.isLoading ? (
            <div className="grid gap-5 lg:grid-cols-12">
              <Skeleton className="h-96 rounded-2xl lg:col-span-7" />
              <Skeleton className="h-96 rounded-2xl lg:col-span-5" />
            </div>
          ) : leadProduct ? (
            /* Live Real Products — Varied Proportions Industrial Store Layout */
            <div className="space-y-6">
              {/* Lead Flagship Product Spread */}
              <ScrollReveal>
                {(() => {
                  const name =
                    lang === 'ar' && leadProduct.nameAr
                      ? leadProduct.nameAr
                      : leadProduct.name;
                  const shortDesc =
                    lang === 'ar' && leadProduct.shortDescriptionAr
                      ? leadProduct.shortDescriptionAr
                      : leadProduct.shortDescription;
                  const rawImg =
                    leadProduct.images.find((i) => i.isPrimary) ??
                    leadProduct.images[0];
                  const imgUrl =
                    rawImg && isSafeAssetUrl(rawImg.url) ? rawImg.url : null;

                  return (
                    <div className="group grid overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-[var(--shadow-card)] lg:grid-cols-12">
                      <Link
                        to={`/store/${encodeURIComponent(leadProduct.slug)}`}
                        className="relative flex min-h-72 items-center justify-center overflow-hidden bg-surface-subtle p-8 lg:col-span-6"
                      >
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt={name}
                            loading="lazy"
                            className="max-h-72 max-w-full object-contain transition-transform duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center rounded-xl bg-brand-50/70 p-10 text-brand-500">
                            <CircuitBoard
                              aria-hidden="true"
                              className="h-16 w-16"
                            />
                          </div>
                        )}
                        <div className="absolute top-4 start-4 flex gap-2">
                          <Badge variant="brand" size="sm">
                            {t(
                              'common:landing.editorial.storeShowcase.featuredTag',
                            )}
                          </Badge>
                          <Badge
                            variant={leadProduct.inStock ? 'success' : 'danger'}
                            size="sm"
                            dot
                          >
                            {t(
                              `catalog:store.availability.${leadProduct.availability}`,
                            )}
                          </Badge>
                        </div>
                      </Link>

                      <div className="flex flex-col justify-between gap-6 p-7 sm:p-9 lg:col-span-6">
                        <div className="space-y-3">
                          <div
                            dir="ltr"
                            className="flex flex-wrap items-center gap-2 font-mono text-xs"
                          >
                            <span className="font-bold uppercase text-brand-700">
                              {leadProduct.brand}
                            </span>
                            {leadProduct.mpn ? (
                              <span className="rounded bg-surface-subtle px-2 py-0.5 text-ink-muted">
                                {leadProduct.mpn}
                              </span>
                            ) : null}
                          </div>

                          <h3 className="rp-display text-2xl font-black text-ink sm:text-3xl">
                            <Link
                              to={`/store/${encodeURIComponent(leadProduct.slug)}`}
                              className="transition-colors hover:text-brand-600"
                            >
                              {name}
                            </Link>
                          </h3>
                          {shortDesc ? (
                            <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                              {shortDesc}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-5">
                          <div>
                            {leadProduct.maxPrice > leadProduct.minPrice ? (
                              <p className="text-xs text-ink-muted">
                                {t('catalog:store.card.fromPrice')}
                              </p>
                            ) : null}
                            <p className="font-mono text-2xl font-black text-ink">
                              {formatEgp(leadProduct.minPrice, lang)}
                            </p>
                          </div>
                          <Link
                            to={`/store/${encodeURIComponent(leadProduct.slug)}`}
                            className="rp-btn-kinetic inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white hover:bg-brand-700"
                          >
                            <span>
                              {t(
                                'common:landing.editorial.storeShowcase.addToCartCta',
                              )}
                            </span>
                            <ArrowLeft
                              aria-hidden="true"
                              className="h-4 w-4 ltr:rotate-180"
                            />
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </ScrollReveal>

              {/* Secondary Real Products Gallery (only if more than 1 product exists) */}
              {secondaryProducts.length > 0 ? (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {secondaryProducts.map((product, idx) => {
                    const name =
                      lang === 'ar' && product.nameAr
                        ? product.nameAr
                        : product.name;
                    const shortDesc =
                      lang === 'ar' && product.shortDescriptionAr
                        ? product.shortDescriptionAr
                        : product.shortDescription;
                    const rawImg =
                      product.images.find((i) => i.isPrimary) ??
                      product.images[0];
                    const imgUrl =
                      rawImg && isSafeAssetUrl(rawImg.url) ? rawImg.url : null;

                    return (
                      <ScrollReveal key={product.id} delayMs={idx * 55}>
                        <Link
                          to={`/store/${encodeURIComponent(product.slug)}`}
                          className="rp-card-lift group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface-elevated"
                        >
                          <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-surface-subtle p-5">
                            {imgUrl ? (
                              <img
                                src={imgUrl}
                                alt={name}
                                loading="lazy"
                                className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                              />
                            ) : (
                              <Cpu
                                aria-hidden="true"
                                className="h-12 w-12 text-brand-500/70"
                              />
                            )}
                            <div className="absolute top-3 start-3">
                              <Badge
                                variant={product.inStock ? 'success' : 'danger'}
                                size="sm"
                                dot
                              >
                                {t(
                                  `catalog:store.availability.${product.availability}`,
                                )}
                              </Badge>
                            </div>
                          </div>

                          <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                            <div className="space-y-1.5">
                              <p
                                dir="ltr"
                                className="font-mono text-[11px] font-bold uppercase text-brand-700"
                              >
                                {product.brand}
                              </p>
                              <h3 className="line-clamp-2 text-sm font-extrabold text-ink group-hover:text-brand-600">
                                {name}
                              </h3>
                              {shortDesc ? (
                                <p className="line-clamp-2 text-xs text-ink-muted">
                                  {shortDesc}
                                </p>
                              ) : null}
                            </div>

                            <div className="flex items-center justify-between border-t border-border pt-3">
                              <span className="font-mono text-sm font-extrabold text-ink">
                                {formatEgp(product.minPrice, lang)}
                              </span>
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-brand-600">
                                <span>
                                  {t(
                                    'common:landing.editorial.storeShowcase.viewProductCta',
                                  )}
                                </span>
                                <ArrowLeft
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 ltr:rotate-180"
                                />
                              </span>
                            </div>
                          </div>
                        </Link>
                      </ScrollReveal>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            /* Honest Interactive Hardware Studio Showcase when DB has 0 stocked products */
            <ScrollReveal>
              <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-border bg-surface-elevated p-6 shadow-[var(--shadow-card)] sm:p-8 lg:grid-cols-12">
                <div className="relative overflow-hidden rounded-2xl border border-border bg-surface-subtle lg:col-span-7">
                  <img
                    src="/images/kits-showcase.jpg"
                    alt={t('common:landing.editorial.storeShowcase.title')}
                    loading="lazy"
                    className="aspect-[16/10] w-full object-cover"
                  />
                  {KIT_HOTSPOTS.map((spot) => {
                    const selected = activeHotspot === spot.id;
                    return (
                      <button
                        key={spot.id}
                        type="button"
                        onClick={() => setActiveHotspot(spot.id)}
                        onMouseEnter={() => setActiveHotspot(spot.id)}
                        aria-label={spot.label}
                        style={{ left: spot.x, top: spot.y }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className="rp-hotspot-ring absolute inset-0 rounded-full bg-brand-500"
                        />
                        <span
                          className={cn(
                            'relative flex h-5 w-5 items-center justify-center rounded-full border-2 border-white shadow-md transition-transform',
                            selected
                              ? 'scale-125 bg-brand-600'
                              : 'bg-surface-dark hover:bg-brand-600',
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        </span>
                        {selected ? (
                          <span
                            dir="ltr"
                            className="absolute bottom-full start-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-brand-500/40 bg-surface-dark/95 px-2.5 py-1 font-mono text-[11px] font-bold text-brand-300 shadow-lg"
                          >
                            {spot.label}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-5 lg:col-span-5">
                  <div className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
                    <Package aria-hidden="true" className="h-4 w-4" />
                    <span>ESP32 • Arduino • Sensors • Kits</span>
                  </div>
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    {t(
                      'common:landing.editorial.storeShowcase.noProductsNotice',
                    )}
                  </p>
                  <div dir="ltr" className="flex flex-wrap gap-1.5">
                    {KIT_HOTSPOTS.map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        onClick={() => setActiveHotspot(spot.id)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold transition-colors cursor-pointer',
                          activeHotspot === spot.id
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-border bg-surface text-ink-secondary hover:border-brand-400',
                        )}
                      >
                        {spot.label}
                      </button>
                    ))}
                  </div>
                  <Link
                    to={ROUTES.STORE}
                    className="rp-btn-kinetic inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white hover:bg-brand-700"
                  >
                    <ShoppingBag aria-hidden="true" className="h-4 w-4" />
                    <span>
                      {t(
                        'common:landing.editorial.storeShowcase.exploreAllCta',
                      )}
                    </span>
                  </Link>
                </div>
              </div>
            </ScrollReveal>
          )}
        </div>
      </section>

      {/* =================================================================== */}
      {/* E. LEARN + BUILD CONCEPT (Deep Carbon Architectural Manifesto)      */}
      {/* =================================================================== */}
      <section className="rp-blueprint-grid-dark relative overflow-hidden bg-surface-dark py-16 text-white sm:py-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 end-10 h-72 w-72 rounded-full bg-brand-500/15 blur-3xl"
        />

        <div className="rp-container relative text-start">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Editorial Manifesto + Connected Vertical Engineering Flow */}
            <div className="space-y-8 lg:col-span-6">
              <ScrollReveal>
                <div className="space-y-3">
                  <p className="font-mono text-xs font-bold tracking-wide text-brand-400">
                    {t('common:landing.editorial.learnBuild.index')}
                  </p>
                  <h2 className="rp-display text-3xl font-black leading-[1.16] text-white sm:text-4xl lg:text-[2.75rem]">
                    {t('common:landing.editorial.learnBuild.title')}
                  </h2>
                  <p className="text-sm leading-relaxed text-stone-300 sm:text-base">
                    {t('common:landing.editorial.learnBuild.subtitle')}
                  </p>
                </div>
              </ScrollReveal>

              <ol className="relative space-y-5 border-s border-stone-700 ps-6">
                {LEARN_BUILD_STEPS.map((step, idx) => (
                  <li key={step.numKey} className="group relative">
                    <span
                      aria-hidden="true"
                      className="absolute -start-[29px] top-1.5 flex h-3 w-3 items-center justify-center rounded-full bg-brand-500 ring-4 ring-surface-dark transition-transform group-hover:scale-125"
                    />
                    <ScrollReveal delayMs={idx * 55}>
                      <div className="flex items-baseline gap-3">
                        <span className="font-mono text-xs font-bold text-brand-400">
                          {t(
                            `common:landing.editorial.learnBuild.steps.${step.numKey}`,
                          )}
                        </span>
                        <h3 className="text-base font-extrabold text-white group-hover:text-brand-300 transition-colors">
                          {t(
                            `common:landing.editorial.learnBuild.steps.${step.titleKey}`,
                          )}
                        </h3>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-stone-400 sm:text-sm">
                        {t(
                          `common:landing.editorial.learnBuild.steps.${step.descKey}`,
                        )}
                      </p>
                    </ScrollReveal>
                  </li>
                ))}
              </ol>
            </div>

            {/* Large Editorial Workbench Photo with Technical Callout Frame */}
            <div className="lg:col-span-6">
              <ScrollReveal delayMs={80}>
                <div className="relative">
                  <div className="overflow-hidden rounded-2xl border border-stone-700/80 shadow-2xl">
                    <img
                      src="/images/student-workshop.jpg"
                      alt={t('common:landing.editorial.learnBuild.title')}
                      loading="lazy"
                      className="aspect-[16/11] w-full object-cover transition-transform duration-700 hover:scale-105"
                    />
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-3 font-mono text-[11px] text-stone-300">
                    <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
                      <Wrench
                        aria-hidden="true"
                        className="mb-1.5 h-4 w-4 text-brand-400"
                      />
                      <span dir="ltr">OSCILLOSCOPE + LAB</span>
                    </div>
                    <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
                      <Layers
                        aria-hidden="true"
                        className="mb-1.5 h-4 w-4 text-brand-400"
                      />
                      <span dir="ltr">BREADBOARD → PCB</span>
                    </div>
                    <div className="rounded-xl border border-brand-500/40 bg-brand-500/10 p-3 text-brand-300">
                      <Sparkles
                        aria-hidden="true"
                        className="mb-1.5 h-4 w-4 text-brand-400"
                      />
                      <span dir="ltr">REAL IOT BUILD</span>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* F. WHY THIS PLATFORM (Editorial Numbered Index — Zero Card Grid!)   */}
      {/* =================================================================== */}
      <section className="bg-surface-elevated py-16 sm:py-24">
        <div className="rp-container text-start">
          <div className="grid gap-12 lg:grid-cols-12">
            {/* Sticky Editorial Heading Column */}
            <div className="space-y-4 lg:col-span-5 lg:sticky lg:top-24 lg:self-start">
              <p className="font-mono text-xs font-bold tracking-wide text-brand-600">
                {t('common:landing.editorial.whyPlatform.index')}
              </p>
              <h2 className="rp-display text-3xl font-black leading-[1.15] text-ink sm:text-4xl">
                {t('common:landing.editorial.whyPlatform.title')}
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                {t('common:landing.editorial.whyPlatform.subtitle')}
              </p>
            </div>

            {/* Oversized Typographic Numbered Hairline Rows */}
            <div className="divide-y divide-border border-y border-border lg:col-span-7">
              {WHY_PLATFORM_ROWS.map((row, idx) => (
                <ScrollReveal key={row.num} delayMs={idx * 45}>
                  <div className="rp-editorial-row group grid gap-3 py-6 transition-all sm:grid-cols-12 sm:items-baseline">
                    <span className="font-mono text-lg font-black text-brand-500 transition-transform duration-300 group-hover:translate-x-1 sm:col-span-2">
                      {row.num}
                    </span>
                    <div className="space-y-1.5 sm:col-span-10">
                      <h3 className="rp-display text-xl font-extrabold text-ink transition-colors group-hover:text-brand-700 sm:text-2xl">
                        {t(
                          `common:landing.editorial.whyPlatform.items.${row.titleKey}`,
                        )}
                      </h3>
                      <p className="text-sm leading-relaxed text-ink-secondary">
                        {t(
                          `common:landing.editorial.whyPlatform.items.${row.descKey}`,
                        )}
                      </p>
                    </div>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* G. MONUMENTAL ORANGE CLOSING STATEMENT                              */}
      {/* =================================================================== */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-600 via-brand-500 to-brand-700 py-16 text-white sm:py-24">
        <div
          aria-hidden="true"
          className="rp-blueprint-grid-dark pointer-events-none absolute inset-0 opacity-45"
        />
        <div className="rp-container relative">
          <ScrollReveal>
            <div className="flex flex-col gap-8 text-start lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl space-y-4">
                <p className="font-mono text-xs font-bold tracking-widest text-orange-100/90">
                  {t('common:landing.editorial.closing.index')}
                </p>
                <h2 className="rp-display text-3xl font-black leading-[1.12] text-white sm:text-5xl">
                  {t('common:landing.editorial.closing.title')}
                </h2>
                <p className="max-w-xl text-base leading-relaxed text-orange-50/95">
                  {t('common:landing.editorial.closing.subtitle')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3.5">
                <Link
                  to={isAuthenticated ? flagshipCourseUrl : ROUTES.REGISTER}
                  className="rp-btn-kinetic group inline-flex h-13 items-center justify-center gap-2.5 rounded-xl bg-surface-dark px-8 text-base font-extrabold text-white shadow-lg hover:bg-stone-950"
                >
                  <span>{t('common:landing.editorial.closing.cta')}</span>
                  <ArrowLeft
                    aria-hidden="true"
                    className="h-4 w-4 transition-transform group-hover:-translate-x-1 ltr:rotate-180"
                  />
                </Link>
                <Link
                  to={ROUTES.STORE}
                  className="rp-btn-kinetic inline-flex h-13 items-center justify-center rounded-xl border border-white/40 bg-white/10 px-6 text-sm font-bold text-white backdrop-blur hover:bg-white/20"
                >
                  {t('common:landing.editorial.closing.secondaryCta')}
                </Link>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>
    </div>
  );
}
