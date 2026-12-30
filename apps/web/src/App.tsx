import { BrowserRouter, MemoryRouter } from 'react-router';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { AuthProvider, type AuthSessionController } from './auth';
import { ErrorBoundary } from './components/feedback';
import { ToastProvider } from './components/ui';
import { i18n } from './i18n';
import { AppRoutes } from './app/router';

export interface AppProps {
  router?: 'browser' | 'memory';
  initialEntries?: string[];
  authController?: AuthSessionController;
  autoInitializeAuth?: boolean;
}

function LocalizedRouterShell({
  router = 'browser',
  initialEntries,
}: Pick<AppProps, 'router' | 'initialEntries'>) {
  const { t } = useTranslation('common');

  return (
    <ToastProvider
      closeLabel={t('a11y.closeNotification')}
      regionLabel={t('a11y.notificationsRegion')}
    >
      {router === 'memory' ? (
        <MemoryRouter initialEntries={initialEntries ?? ['/']}>
          <AppRoutes />
        </MemoryRouter>
      ) : (
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      )}
    </ToastProvider>
  );
}

export function App({
  router = 'browser',
  initialEntries,
  authController,
  autoInitializeAuth = true,
}: AppProps = {}) {
  return (
    <ErrorBoundary>
      <I18nextProvider i18n={i18n}>
        <AuthProvider
          controller={authController}
          autoInitialize={autoInitializeAuth}
        >
          <LocalizedRouterShell
            router={router}
            initialEntries={initialEntries}
          />
        </AuthProvider>
      </I18nextProvider>
    </ErrorBoundary>
  );
}
