import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui';
import { ROUTES } from '../../../app/router/routes.constants';

export interface SurfacePlaceholderPageProps {
  titleKey:
    | 'shells.coursesTitle'
    | 'shells.storeTitle'
    | 'shells.instructorTitle'
    | 'shells.adminTitle';
  descriptionKey:
    | 'shells.coursesDescription'
    | 'shells.storeDescription'
    | 'shells.instructorDescription'
    | 'shells.adminDescription';
  showBackHome?: boolean;
}

export function SurfacePlaceholderPage({
  titleKey,
  descriptionKey,
  showBackHome = false,
}: SurfacePlaceholderPageProps) {
  const { t } = useTranslation(['navigation', 'common']);

  return (
    <section className="rp-container py-10">
      <Card className="text-start">
        <CardHeader>
          <div className="mb-2">
            <Badge variant="brand" dot>
              {t('navigation:footer.foundationNote')}
            </Badge>
          </div>
          <CardTitle as="h1" className="text-2xl">
            {t(`navigation:${titleKey}`)}
          </CardTitle>
          <CardDescription>{t(`navigation:${descriptionKey}`)}</CardDescription>
        </CardHeader>
        {showBackHome && (
          <CardContent>
            <Link
              to={ROUTES.HOME}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle"
            >
              {t('navigation:shells.backHome')}
            </Link>
          </CardContent>
        )}
      </Card>
    </section>
  );
}
