import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  registerRequestSchema,
  type PreferredLanguage,
} from '@robotics-platform/shared';
import { useAuth } from '../../../auth';
import { Alert, Button, FormField, Input, Select } from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { ROUTES } from '../../../app/router/routes.constants';
import { AuthFormShell } from '../components/AuthFormShell';

export function RegisterPage() {
  const { t, i18n } = useTranslation(['auth', 'common', 'validation', 'errors']);
  const { register } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    () => getCurrentLanguage(i18n),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsed = registerRequestSchema.safeParse({
      firstName,
      lastName,
      email,
      password,
      preferredLanguage,
    });

    const errors: Record<string, string> = parsed.success
      ? {}
      : mapZodErrorsToFields(parsed.error, t);

    if (password !== confirmPassword) {
      errors.confirmPassword = t('validation:passwordMismatch');
    }

    if (Object.keys(errors).length > 0 || !parsed.success) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const response = await register(parsed.data);
      setRegisteredEmail(response.user.email);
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

  if (registeredEmail) {
    return (
      <AuthFormShell
        title={t('auth:register.successTitle')}
        subtitle={registeredEmail}
      >
        <div className="space-y-4">
          <Alert variant="success" title={t('auth:register.successTitle')}>
            {t('auth:register.successDescription')}
          </Alert>
          <div className="flex flex-col gap-2">
            <Link
              to={ROUTES.LOGIN}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
            >
              {t('auth:register.loginLink')}
            </Link>
            <Link
              to={ROUTES.VERIFY_EMAIL}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle"
            >
              {t('auth:verifyEmail.resendTitle')}
            </Link>
          </div>
        </div>
      </AuthFormShell>
    );
  }

  return (
    <AuthFormShell
      title={t('auth:register.title')}
      subtitle={t('auth:register.subtitle')}
      footer={
        <p>
          {t('auth:register.hasAccountPrompt')}{' '}
          <Link
            to={ROUTES.LOGIN}
            className="font-semibold text-brand-700 hover:underline"
          >
            {t('auth:register.loginLink')}
          </Link>
        </p>
      }
    >
      <div className="space-y-4">
        {formError && <Alert variant="danger">{formError}</Alert>}

        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('auth:register.firstNameLabel')}
              error={fieldErrors.firstName}
              required
            >
              <Input
                type="text"
                name="firstName"
                autoComplete="given-name"
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                disabled={submitting}
              />
            </FormField>

            <FormField
              label={t('auth:register.lastNameLabel')}
              error={fieldErrors.lastName}
              required
            >
              <Input
                type="text"
                name="lastName"
                autoComplete="family-name"
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                disabled={submitting}
              />
            </FormField>
          </div>

          <FormField
            label={t('auth:register.emailLabel')}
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
            label={t('auth:register.passwordLabel')}
            hint={t('auth:register.passwordHint')}
            error={fieldErrors.password}
            required
          >
            <Input
              type="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <FormField
            label={t('auth:register.confirmPasswordLabel')}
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

          <FormField
            label={t('auth:register.preferredLanguageLabel')}
            error={fieldErrors.preferredLanguage}
          >
            <Select
              name="preferredLanguage"
              value={preferredLanguage}
              onChange={(event) =>
                setPreferredLanguage(event.target.value as PreferredLanguage)
              }
              disabled={submitting}
              options={[
                { value: 'ar', label: t('common:language.arabic') },
                { value: 'en', label: t('common:language.english') },
              ]}
            />
          </FormField>

          <Button type="submit" fullWidth loading={submitting}>
            {t('auth:register.submit')}
          </Button>
        </form>
      </div>
    </AuthFormShell>
  );
}
