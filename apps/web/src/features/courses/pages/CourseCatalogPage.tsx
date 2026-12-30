import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Filter,
  GraduationCap,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  COURSE_DOMAINS,
  COURSE_LEVELS,
  type CourseDomain,
  type CourseLevel,
  type CoursePricingType,
} from '@robotics-platform/shared';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Skeleton,
} from '../../../components/ui';
import { cn } from '../../../lib/cn';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import { useCoursesQuery } from '../hooks/use-courses';

export function CourseCatalogPage() {
  const { t, i18n } = useTranslation(['lms', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const [searchParams] = useSearchParams();

  const initialDomainParam = searchParams.get('domain');
  const validInitialDomain =
    initialDomainParam &&
    (COURSE_DOMAINS as readonly string[]).includes(initialDomainParam)
      ? (initialDomainParam as CourseDomain)
      : '';

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [domain, setDomain] = useState<CourseDomain | ''>(validInitialDomain);
  const [level, setLevel] = useState<CourseLevel | ''>('');
  const [pricingType, setPricingType] = useState<CoursePricingType | ''>('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    const param = searchParams.get('domain');
    if (param && (COURSE_DOMAINS as readonly string[]).includes(param)) {
      setDomain(param as CourseDomain);
    }
  }, [searchParams]);

  const coursesQuery = useCoursesQuery({
    q: appliedSearch || undefined,
    domain: domain || undefined,
    level: level || undefined,
    pricingType: pricingType || undefined,
    limit: 24,
  });

  const courses = coursesQuery.data?.items ?? [];
  const totalCount = coursesQuery.data?.pagination?.total ?? courses.length;

  const activeFilterCount = [
    appliedSearch,
    domain,
    level,
    pricingType,
  ].filter(Boolean).length;

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setDomain('');
    setLevel('');
    setPricingType('');
  };

  const sidebarFilters = (
    <div className="space-y-6 text-start">
      {/* Domain Filter */}
      <div className="space-y-2.5">
        <h2 className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
          {t('lms:catalog.domainLabel')}
        </h2>
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setDomain('')}
            className={cn(
              'flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm font-semibold transition-colors cursor-pointer',
              domain === ''
                ? 'bg-brand-500 text-white shadow-xs'
                : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
            )}
          >
            <span>{t('lms:catalog.allDomains')}</span>
          </button>
          {COURSE_DOMAINS.map((d) => {
            const active = domain === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setDomain(d)}
                className={cn(
                  'flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-brand-500 text-white font-semibold shadow-xs'
                    : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
                )}
              >
                <span>{t(`lms:catalog.domains.${d}`)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Level Filter */}
      <div className="space-y-2.5 border-t border-border pt-5">
        <h2 className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
          {t('lms:catalog.levelLabel')}
        </h2>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setLevel('')}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-start text-sm transition-colors cursor-pointer',
              level === ''
                ? 'border-brand-400 bg-brand-50 font-semibold text-brand-700'
                : 'border-border bg-surface-elevated text-ink-secondary hover:border-brand-200 hover:text-ink',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-2 w-2 rounded-full',
                level === '' ? 'bg-brand-500' : 'bg-border-strong',
              )}
            />
            <span>{t('lms:catalog.allLevels')}</span>
          </button>
          {COURSE_LEVELS.map((l) => {
            const active = level === l;
            return (
              <button
                key={l}
                type="button"
                onClick={() => setLevel(l)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-start text-sm transition-colors cursor-pointer',
                  active
                    ? 'border-brand-400 bg-brand-50 font-semibold text-brand-700'
                    : 'border-border bg-surface-elevated text-ink-secondary hover:border-brand-200 hover:text-ink',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-2 w-2 rounded-full',
                    active ? 'bg-brand-500' : 'bg-border-strong',
                  )}
                />
                <span>{t(`lms:catalog.levels.${l}`)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pricing Filter */}
      <div className="space-y-2.5 border-t border-border pt-5">
        <h2 className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
          {t('lms:catalog.pricingLabel')}
        </h2>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { value: '', label: t('lms:catalog.allPricing') },
              { value: 'free', label: t('lms:catalog.pricing.free') },
              { value: 'paid', label: t('lms:catalog.pricing.paid') },
            ] as const
          ).map((item) => {
            const active = pricingType === item.value;
            return (
              <button
                key={item.value || 'all'}
                type="button"
                onClick={() => setPricingType(item.value)}
                className={cn(
                  'rounded-xl border px-2 py-2 text-center text-xs font-semibold transition-colors cursor-pointer',
                  active
                    ? 'border-brand-500 bg-brand-500 text-white'
                    : 'border-border bg-surface-elevated text-ink-secondary hover:border-brand-300 hover:text-ink',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeFilterCount > 0 ? (
        <Button
          variant="outline"
          fullWidth
          startIcon={<RotateCcw className="h-4 w-4" />}
          onClick={handleResetFilters}
        >
          {t('lms:catalog.resetFilters')}
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className="pb-16">
      {/* Header Hero with Studio Visual */}
      <section className="relative overflow-hidden border-b border-border bg-surface-dark py-10 text-white sm:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_circle_at_80%_20%,rgba(249,115,22,0.18),transparent_65%)]"
        />
        <div className="rp-container relative">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="space-y-3 text-start lg:col-span-7">
              <span className="inline-flex items-center gap-2 rounded-full border border-brand-500/40 bg-brand-500/15 px-3 py-1 text-xs font-bold text-brand-300">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-400" />
                <span>{t('lms:catalog.title')}</span>
              </span>
              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                {t('lms:catalog.title')}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-stone-300 sm:text-base">
                {t('lms:catalog.subtitle')}
              </p>
            </div>
            <div className="hidden lg:col-span-5 lg:block">
              <div className="overflow-hidden rounded-2xl border border-stone-700/80 shadow-xl">
                <img
                  src="/images/embedded-projects.jpg"
                  alt={t('lms:catalog.title')}
                  className="aspect-[16/9] w-full object-cover transition-transform duration-500 hover:scale-105"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Catalog Workspace: Sticky Side Filters + Course Grid */}
      <section className="rp-container pt-8">
        <div className="grid gap-8 lg:grid-cols-[275px_1fr] items-start">
          {/* Desktop Sticky Sidebar Filters */}
          <aside className="hidden lg:block sticky top-20">
            <Card className="border-border/90 shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3.5">
                <CardTitle className="flex items-center gap-2 text-base">
                  <SlidersHorizontal
                    aria-hidden="true"
                    className="h-4 w-4 text-brand-500"
                  />
                  <span>{t('lms:catalog.filtersTitle')}</span>
                </CardTitle>
                {activeFilterCount > 0 ? (
                  <Badge variant="brand" size="sm">
                    {activeFilterCount}
                  </Badge>
                ) : null}
              </CardHeader>
              <CardContent className="pt-5">{sidebarFilters}</CardContent>
            </Card>
          </aside>

          {/* Right/Main Courses Content */}
          <div className="min-w-0 space-y-6">
            {/* Search & Active Filters Bar */}
            <div className="rounded-2xl border border-border bg-surface-elevated p-4 shadow-xs space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <form
                  onSubmit={handleSearch}
                  className="flex flex-1 gap-2"
                >
                  <div className="flex-1">
                    <Input
                      type="search"
                      aria-label={t('lms:catalog.searchPlaceholder')}
                      placeholder={t('lms:catalog.searchPlaceholder')}
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      startAdornment={<Search className="h-4 w-4" />}
                    />
                  </div>
                  <Button type="submit">{t('common:actions.search')}</Button>
                </form>

                <Button
                  type="button"
                  variant="outline"
                  className="lg:hidden"
                  startIcon={<Filter className="h-4 w-4" />}
                  onClick={() => setMobileFiltersOpen((prev) => !prev)}
                >
                  {t('lms:catalog.toggleMobileFilters')}
                  {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Button>
              </div>

              {mobileFiltersOpen ? (
                <div className="border-t border-border pt-4 lg:hidden">
                  {sidebarFilters}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
                <p className="font-semibold text-ink-secondary">
                  {t('lms:catalog.resultsCount', { count: totalCount })}
                </p>

                {activeFilterCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {domain ? (
                      <button
                        type="button"
                        onClick={() => setDomain('')}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                      >
                        <span>{t(`lms:catalog.domains.${domain}`)}</span>
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    ) : null}
                    {level ? (
                      <button
                        type="button"
                        onClick={() => setLevel('')}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                      >
                        <span>{t(`lms:catalog.levels.${level}`)}</span>
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    ) : null}
                    {pricingType ? (
                      <button
                        type="button"
                        onClick={() => setPricingType('')}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                      >
                        <span>{t(`lms:catalog.pricing.${pricingType}`)}</span>
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="text-xs font-semibold text-ink-muted underline hover:text-brand-600 cursor-pointer"
                    >
                      {t('lms:catalog.resetFilters')}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            {coursesQuery.isLoading && (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <Skeleton key={idx} variant="rect" className="h-80 rounded-2xl" />
                ))}
              </div>
            )}

            {coursesQuery.isError && (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(coursesQuery.error, t)}
              </Alert>
            )}

            {!coursesQuery.isLoading &&
              !coursesQuery.isError &&
              courses.length === 0 && (
                <Card className="border-dashed">
                  <CardContent className="py-12">
                    <EmptyState
                      icon={<GraduationCap className="h-6 w-6" />}
                      title={t('lms:catalog.emptyTitle')}
                      description={t('lms:catalog.emptyDescription')}
                      action={
                        activeFilterCount > 0 ? (
                          <Button variant="outline" onClick={handleResetFilters}>
                            {t('lms:catalog.resetFilters')}
                          </Button>
                        ) : undefined
                      }
                    />
                  </CardContent>
                </Card>
              )}

            {!coursesQuery.isLoading &&
              !coursesQuery.isError &&
              courses.length > 0 && (
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {courses.map((course) => {
                    const displayTitle =
                      language === 'ar' && course.titleAr
                        ? course.titleAr
                        : course.title;
                    const displaySubtitle =
                      language === 'ar' && course.subtitleAr
                        ? course.subtitleAr
                        : course.subtitle;
                    const safeThumb = isSafeAssetUrl(course.thumbnailUrl)
                      ? course.thumbnailUrl
                      : null;
                    const totalMinutes = Math.max(
                      0,
                      Math.round(course.stats.totalDurationSec / 60),
                    );

                    return (
                      <Card
                        key={course.id}
                        className="rp-card-lift group flex flex-col overflow-hidden border-border/90"
                      >
                        <Link
                          to={`/courses/${course.slug}`}
                          className="relative block aspect-[16/9] w-full overflow-hidden bg-surface-subtle"
                        >
                          {safeThumb ? (
                            <img
                              src={safeThumb}
                              alt={displayTitle}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-brand-50/70 text-brand-500">
                              <BookOpen
                                aria-hidden="true"
                                className="h-11 w-11 transition-transform duration-300 group-hover:scale-110"
                              />
                            </div>
                          )}
                          <div className="absolute top-3 start-3 flex flex-wrap gap-1.5">
                            <Badge variant="brand" size="sm">
                              {t(`lms:catalog.domains.${course.domain}`)}
                            </Badge>
                            <Badge variant="neutral" size="sm">
                              {t(`lms:catalog.levels.${course.level}`)}
                            </Badge>
                          </div>
                        </Link>

                        <CardHeader className="pb-2 text-start">
                          <CardTitle className="line-clamp-2 text-base leading-snug">
                            <Link
                              to={`/courses/${course.slug}`}
                              className="transition-colors hover:text-brand-600"
                            >
                              {displayTitle}
                            </Link>
                          </CardTitle>
                          <CardDescription className="line-clamp-2 text-xs leading-relaxed">
                            {displaySubtitle}
                          </CardDescription>
                        </CardHeader>

                        <CardContent className="flex-1 pt-1 text-start">
                          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                            <span className="inline-flex items-center gap-1">
                              <BookOpen aria-hidden="true" className="h-3.5 w-3.5 text-brand-500" />
                              <span>
                                {t('lms:catalog.lessonsCount', {
                                  count: course.stats.totalLessons,
                                })}
                              </span>
                            </span>
                            {totalMinutes > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock aria-hidden="true" className="h-3.5 w-3.5 text-brand-500" />
                                <span>
                                  {totalMinutes}{' '}
                                  {t('common:landing.featuredCourses.minutesUnit')}
                                </span>
                              </span>
                            ) : null}
                            <span className="inline-flex items-center gap-1">
                              <Users aria-hidden="true" className="h-3.5 w-3.5 text-brand-500" />
                              <span>
                                {t('lms:catalog.studentsCount', {
                                  count: course.stats.enrollmentCount,
                                })}
                              </span>
                            </span>
                          </div>
                        </CardContent>

                        <CardFooter className="flex items-center justify-between border-t border-border/80 pt-3.5">
                          <p className="text-base font-extrabold text-ink">
                            {course.pricingType === 'free'
                              ? t('lms:catalog.freeBadge')
                              : formatEgp(
                                  course.salePrice ?? course.price,
                                  language,
                                )}
                          </p>
                          <Link
                            to={`/courses/${course.slug}`}
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-3.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-brand-600"
                          >
                            <span>{t('lms:catalog.viewCourse')}</span>
                            <ArrowLeft
                              aria-hidden="true"
                              className="h-3.5 w-3.5 ltr:rotate-180"
                            />
                          </Link>
                        </CardFooter>
                      </Card>
                    );
                  })}
                </div>
              )}
          </div>
        </div>
      </section>
    </div>
  );
}
