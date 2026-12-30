import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { loginRequestSchema } from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import { Alert, Button, FormField, Input } from '../../../components/ui';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import type { RouteRedirectState } from '../../../app/router/guards';
import { ROUTES, sanitizeRedirectPath } from '../../../app/router/routes.constants';
import {
  createCommerceApi,
  persistGuestCartToken,
  readGuestCartToken,
} from '../../commerce/api/commerce.api';
import { AuthFormShell } from '../components/AuthFormShell';

export function LoginPage() {
  const { t } = useTranslation(['auth', 'validation', 'errors']);
  const { login, apiClient, status, sessionExpiredReason } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsed = loginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await login(parsed.data);
      const guestToken = readGuestCartToken();
      if (guestToken) {
        try {
          const mergedCart = await createCommerceApi(apiClient).mergeGuestCart(
            guestToken,
          );
          queryClient.setQueryData(QUERY_KEYS.cart.current(), mergedCart);
          await queryClient.invalidateQueries({
            queryKey: QUERY_KEYS.orders.all,
          });
        } catch {
          persistGuestCartToken(null);
          await queryClient.invalidateQueries({
            queryKey: QUERY_KEYS.cart.all,
          });
        }
      }
      const state = location.state as RouteRedirectState | null;
      const target = sanitizeRedirectPath(state?.from, ROUTES.ACCOUNT_PROFILE);
      navigate(target, { replace: true });
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
      }
      setFormError(getLocalizedApiErrorMessage(error, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFormShell
      title={t('auth:login.title')}
      subtitle={t('auth:login.subtitle')}
      footer={
        <p>
          {t('auth:login.noAccountPrompt')}{' '}
          <Link
            to={ROUTES.REGISTER}
            className="font-semibold text-brand-700 hover:underline"
          >
            {t('auth:login.registerLink')}
          </Link>
        </p>
      }
    >
      <div className="space-y-4">
        {status === 'session_expired' && sessionExpiredReason && !formError && (
          <Alert variant="warning" title={t('auth:session.expiredTitle')}>
            {t('auth:session.expiredDescription')}
          </Alert>
        )}

        {formError && <Alert variant="danger">{formError}</Alert>}

        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <FormField
            label={t('auth:login.emailLabel')}
            error={fieldErrors.email}
            required
          >
            <Input
              type="email"
              name="email"
              autoComplete="email"
              placeholder={t('auth:login.emailPlaceholder')}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <FormField
            label={t('auth:login.passwordLabel')}
            error={fieldErrors.password}
            required
          >
            <Input
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder={t('auth:login.passwordPlaceholder')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <div className="flex justify-end">
            <Link
              to={ROUTES.FORGOT_PASSWORD}
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              {t('auth:login.forgotPasswordLink')}
            </Link>
          </div>

          <Button type="submit" fullWidth loading={submitting}>
            {t('auth:login.submit')}
          </Button>
        </form>
      </div>
    </AuthFormShell>
  );
}
