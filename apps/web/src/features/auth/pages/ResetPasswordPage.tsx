import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  opaqueTokenSchema,
  resetPasswordRequestSchema,
} from '@robotics-platform/shared';
import { useAuth } from '../../../auth';
import { Alert, Button, FormField, Input } from '../../../components/ui';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { ROUTES } from '../../../app/router/routes.constants';
import { AuthFormShell } from '../components/AuthFormShell';

export function ResetPasswordPage() {
  const { t } = useTranslation(['auth', 'validation', 'errors']);
  const { resetPassword } = useAuth();
  const [searchParams] = useSearchParams();

  const initialToken = searchParams.get('token')?.trim() ?? '';
  const hasValidInitialToken = opaqueTokenSchema.safeParse(initialToken).success;

  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);

  useEffect(() => {
    setToken(initialToken);
  }, [initialToken]);

  const showTokenField = !hasValidInitialToken || Boolean(fieldErrors.token);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsed = resetPasswordRequestSchema.safeParse({
      token,
      newPassword,
    });

    const errors: Record<string, string> = parsed.success
      ? {}
      : mapZodErrorsToFields(parsed.error, t);

    if (newPassword !== confirmPassword) {
      errors.confirmPassword = t('validation:passwordMismatch');
    }

    if (Object.keys(errors).length > 0 || !parsed.success) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await resetPassword(parsed.data);
      setSucceeded(true);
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
      title={t('auth:resetPassword.title')}
      subtitle={t('auth:resetPassword.subtitle')}
      footer={
        <Link
          to={ROUTES.LOGIN}
          className="font-semibold text-brand-700 hover:underline"
        >
          {t('auth:forgotPassword.backToLogin')}
        </Link>
      }
    >
      {succeeded ? (
        <div className="space-y-4">
          <Alert variant="success" title={t('auth:resetPassword.successTitle')}>
            {t('auth:resetPassword.successDescription')}
          </Alert>
          <Link
            to={ROUTES.LOGIN}
            className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
          >
            {t('auth:resetPassword.goToLogin')}
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {!initialToken && !formError && (
            <Alert variant="warning">
              {t('auth:resetPassword.missingToken')}
            </Alert>
          )}
          {initialToken && !hasValidInitialToken && !formError && (
            <Alert variant="danger">{t('validation:invalidToken')}</Alert>
          )}
          {formError && <Alert variant="danger">{formError}</Alert>}

          <form
            noValidate
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4"
          >
            {showTokenField && (
              <FormField
                label={t('auth:resetPassword.tokenLabel')}
                error={fieldErrors.token}
                required
              >
                <Input
                  type="text"
                  name="token"
                  placeholder={t('auth:resetPassword.tokenPlaceholder')}
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  disabled={submitting}
                />
              </FormField>
            )}

            <FormField
              label={t('auth:resetPassword.newPasswordLabel')}
              hint={t('auth:register.passwordHint')}
              error={fieldErrors.newPassword}
              required
            >
              <Input
                type="password"
                name="newPassword"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={submitting}
              />
            </FormField>

            <FormField
              label={t('auth:resetPassword.confirmPasswordLabel')}
              error={fieldErrors.confirmPassword}
              required
            >
              <Input
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={submitting}
              />
            </FormField>

            <Button type="submit" fullWidth loading={submitting}>
              {t('auth:resetPassword.submit')}
            </Button>
          </form>
        </div>
      )}
    </AuthFormShell>
  );
}
