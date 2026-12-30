import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { forgotPasswordRequestSchema } from '@robotics-platform/shared';
import { useAuth } from '../../../auth';
import { Alert, Button, FormField, Input } from '../../../components/ui';
import {
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { ROUTES } from '../../../app/router/routes.constants';
import { AuthFormShell } from '../components/AuthFormShell';

export function ForgotPasswordPage() {
  const { t } = useTranslation(['auth', 'validation', 'errors']);
  const { forgotPassword } = useAuth();

  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsed = forgotPasswordRequestSchema.safeParse({ email });
    if (!parsed.success) {
      const mapped = mapZodErrorsToFields(parsed.error, t);
      setFieldError(mapped.email);
      return;
    }

    setFieldError(undefined);
    setSubmitting(true);
    try {
      await forgotPassword(parsed.data);
      setSubmitted(true);
    } catch (error) {
      setFormError(getLocalizedApiErrorMessage(error, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFormShell
      title={t('auth:forgotPassword.title')}
      subtitle={t('auth:forgotPassword.subtitle')}
      footer={
        <Link
          to={ROUTES.LOGIN}
          className="font-semibold text-brand-700 hover:underline"
        >
          {t('auth:forgotPassword.backToLogin')}
        </Link>
      }
    >
      <div className="space-y-4">
        {submitted ? (
          <Alert variant="success">
            {t('auth:forgotPassword.successMessage')}
          </Alert>
        ) : (
          <>
            {formError && <Alert variant="danger">{formError}</Alert>}
            <form
              noValidate
              onSubmit={(e) => void handleSubmit(e)}
              className="space-y-4"
            >
              <FormField
                label={t('auth:forgotPassword.emailLabel')}
                error={fieldError}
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

              <Button type="submit" fullWidth loading={submitting}>
                {t('auth:forgotPassword.submit')}
              </Button>
            </form>
          </>
        )}
      </div>
    </AuthFormShell>
  );
}
