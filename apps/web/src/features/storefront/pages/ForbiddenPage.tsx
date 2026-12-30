import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui';
import { ROUTES } from '../../../app/router/routes.constants';

export function ForbiddenPage() {
  const { t } = useTranslation('navigation');

  return (
    <section className="rp-container py-16">
      <Card className="mx-auto max-w-lg text-center">
        <CardHeader className="items-center">
          <div
            aria-hidden="true"
            className="mb-2 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-50 text-danger-700"
          >
            <ShieldAlert className="h-6 w-6" />
          </div>
          <CardTitle as="h1" className="text-2xl">
            {t('shells.forbiddenTitle')}
          </CardTitle>
          <CardDescription>{t('shells.forbiddenDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            to={ROUTES.HOME}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
          >
            {t('shells.backHome')}
          </Link>
        </CardContent>
      </Card>
    </section>
  );
}
