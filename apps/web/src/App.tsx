import { useState } from 'react';
import {
  Bell,
  Cpu,
  Globe,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { PLATFORM_NAME } from '@robotics-platform/shared';
import { ErrorBoundary } from './components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  LanguageSwitcher,
  Modal,
  Select,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ToastProvider,
  useToast,
} from './components/ui';
import { getCurrentLanguage, getLanguageDirection, i18n } from './i18n';

function FoundationWorkspace() {
  const { t, i18n: activeI18n } = useTranslation(['common', 'navigation']);
  const { notify } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState('');

  const language = getCurrentLanguage(activeI18n);
  const direction = getLanguageDirection(language);

  const handleSampleToast = () => {
    notify({
      variant: 'success',
      title: t('common:foundation.previewToast.title'),
      description: t('common:foundation.previewToast.description'),
    });
  };

  const handleConfirmPreview = () => {
    setConfirmOpen(false);
    notify({
      variant: 'info',
      title: t('common:foundation.previewConfirm.confirmedTitle'),
      description: t('common:foundation.previewConfirm.confirmedDescription'),
    });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-surface text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t('common:a11y.skipToContent')}
      </a>

      <header className="sticky top-0 z-30 border-b border-border bg-surface-elevated/95 backdrop-blur">
        <div className="rp-container flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-xs"
            >
              <Cpu className="h-5 w-5" />
            </span>
            <div className="min-w-0 text-start">
              <p className="truncate text-base font-extrabold tracking-tight text-ink">
                {t('common:brand.name')}
              </p>
              <p className="hidden truncate text-xs text-ink-muted sm:block">
                {t('common:brand.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge variant="brand" dot className="hidden md:inline-flex">
              {direction === 'rtl'
                ? t('common:language.directionRtl')
                : t('common:language.directionLtr')}
            </Badge>
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        <section className="rp-grid-bg border-b border-border bg-gradient-to-b from-brand-50/70 to-surface py-12 sm:py-16">
          <div className="rp-container space-y-6 text-start">
            <Badge variant="brand" dot>
              {t('common:foundation.badge')}
            </Badge>

            <div className="max-w-3xl space-y-3">
              <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                {t('common:foundation.heroTitle')}
              </h1>
              <p className="text-base text-ink-secondary leading-relaxed sm:text-lg">
                {t('common:foundation.heroDescription')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                variant="primary"
                startIcon={<Bell className="h-4 w-4" />}
                onClick={handleSampleToast}
              >
                {t('common:foundation.previewActions.showToast')}
              </Button>
              <Button variant="outline" onClick={() => setModalOpen(true)}>
                {t('common:foundation.previewActions.openModal')}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
                {t('common:foundation.previewActions.openConfirm')}
              </Button>
            </div>
          </div>
        </section>

        <section className="rp-container py-10 space-y-8">
          <Tabs defaultValue="overview">
            <TabList label={t('common:foundation.badge')}>
              <Tab value="overview">{t('common:foundation.tabs.overview')}</Tab>
              <Tab value="components">{t('common:foundation.tabs.components')}</Tab>
              <Tab value="specs">{t('common:foundation.tabs.specs')}</Tab>
            </TabList>

            <TabPanel value="overview">
              <div className="grid gap-5 md:grid-cols-3">
                <Card interactive>
                  <CardHeader>
                    <div
                      aria-hidden="true"
                      className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700"
                    >
                      <Globe className="h-5 w-5" />
                    </div>
                    <CardTitle>{t('common:foundation.overviewCards.i18nTitle')}</CardTitle>
                    <CardDescription>
                      {t('common:foundation.overviewCards.i18nDescription')}
                    </CardDescription>
                  </CardHeader>
                </Card>

                <Card interactive>
                  <CardHeader>
                    <div
                      aria-hidden="true"
                      className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-circuit-50 text-circuit-700"
                    >
                      <Layers className="h-5 w-5" />
                    </div>
                    <CardTitle>{t('common:foundation.overviewCards.tokensTitle')}</CardTitle>
                    <CardDescription>
                      {t('common:foundation.overviewCards.tokensDescription')}
                    </CardDescription>
                  </CardHeader>
                </Card>

                <Card interactive>
                  <CardHeader>
                    <div
                      aria-hidden="true"
                      className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-success-50 text-success-700"
                    >
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <CardTitle>{t('common:foundation.overviewCards.a11yTitle')}</CardTitle>
                    <CardDescription>
                      {t('common:foundation.overviewCards.a11yDescription')}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </div>
            </TabPanel>

            <TabPanel value="components">
              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <SlidersHorizontal aria-hidden="true" className="h-5 w-5 text-brand-600" />
                      <span>{t('common:foundation.formDemo.title')}</span>
                    </CardTitle>
                    <CardDescription>
                      {t('common:foundation.formDemo.description')}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <FormField
                      label={t('common:foundation.formDemo.kitLabel')}
                      hint={t('common:foundation.formDemo.kitHint')}
                    >
                      <Select
                        value={selectedTrack}
                        onChange={(event) => setSelectedTrack(event.target.value)}
                        placeholder={t('common:foundation.formDemo.kitPlaceholder')}
                        options={[
                          {
                            value: 'embedded',
                            label: t('common:foundation.formDemo.options.embedded'),
                          },
                          {
                            value: 'robotics',
                            label: t('common:foundation.formDemo.options.robotics'),
                          },
                          {
                            value: 'iot',
                            label: t('common:foundation.formDemo.options.iot'),
                          },
                        ]}
                      />
                    </FormField>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>{PLATFORM_NAME}</CardTitle>
                    <CardDescription>{t('common:brand.tagline')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <Alert variant="info" title={t('common:foundation.badge')}>
                      {t('navigation:footer.foundationNote')}
                    </Alert>
                  </CardContent>
                </Card>
              </div>
            </TabPanel>

            <TabPanel value="specs">
              <Table>
                <TableCaption>{t('common:foundation.table.caption')}</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('common:foundation.table.columns.module')}</TableHead>
                    <TableHead>{t('common:foundation.table.columns.status')}</TableHead>
                    <TableHead>{t('common:foundation.table.columns.notes')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="font-semibold">
                      {t('common:foundation.table.rows.designSystem.name')}
                    </TableCell>
                    <TableCell>
                      <Badge variant="success" dot>
                        {t('common:foundation.table.rows.designSystem.status')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-ink-secondary">
                      {t('common:foundation.table.rows.designSystem.notes')}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-semibold">
                      {t('common:foundation.table.rows.i18n.name')}
                    </TableCell>
                    <TableCell>
                      <Badge variant="success" dot>
                        {t('common:foundation.table.rows.i18n.status')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-ink-secondary">
                      {t('common:foundation.table.rows.i18n.notes')}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-semibold">
                      {t('common:foundation.table.rows.proxy.name')}
                    </TableCell>
                    <TableCell>
                      <Badge variant="success" dot>
                        {t('common:foundation.table.rows.proxy.status')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-ink-secondary">
                      {t('common:foundation.table.rows.proxy.notes')}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </TabPanel>
          </Tabs>
        </section>
      </main>

      <footer className="border-t border-border bg-surface-elevated py-6">
        <div className="rp-container flex flex-col items-start justify-between gap-2 text-xs text-ink-muted sm:flex-row sm:items-center">
          <p>{t('navigation:footer.rights')}</p>
          <p className="font-mono">{t('navigation:footer.foundationNote')}</p>
        </div>
      </footer>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('common:foundation.previewModal.title')}
        description={t('common:foundation.previewModal.description')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        footer={
          <Button variant="primary" onClick={() => setModalOpen(false)}>
            {t('common:actions.close')}
          </Button>
        }
      >
        <p>{t('common:foundation.previewModal.body')}</p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmPreview}
        title={t('common:foundation.previewConfirm.title')}
        description={t('common:foundation.previewConfirm.description')}
        confirmLabel={t('common:actions.confirm')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="primary"
      />
    </div>
  );
}

function LocalizedAppShell() {
  const { t } = useTranslation('common');

  return (
    <ToastProvider
      closeLabel={t('a11y.closeNotification')}
      regionLabel={t('a11y.notificationsRegion')}
    >
      <FoundationWorkspace />
    </ToastProvider>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <I18nextProvider i18n={i18n}>
        <LocalizedAppShell />
      </I18nextProvider>
    </ErrorBoundary>
  );
}
