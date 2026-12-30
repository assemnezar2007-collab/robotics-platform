import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  resendVerificationRequestSchema,
  verifyEmailRequestSchema,
} from '@robotics-platform/shared';
import { isApiClientError, isRequestAbortedError } from '../../../api';
import { useAuth } from '../../../auth';
import {
  Alert,
  Button,
  FormField,
  Input,
  Spinner,
} from '../../../components/ui';
import {
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { ROUTES } from '../../../app/router/routes.constants';
import { AuthFormShell } from '../components/AuthFormShell';

type VerificationState = 'idle' | 'verifying' | 'verified' | 'error';
type VerificationError =
  | { kind: 'invalid_token' }
  | { kind: 'api_error'; error: unknown };

export function VerifyEmailPage() {
  const { t } = useTranslation(['auth', 'validation', 'errors']);
  const { verifyEmail, resendVerification } = useAuth();
  const [searchParams] = useSearchParams();
  const tokenParam = searchParams.get('token')?.trim() ?? '';

  const [verificationState, setVerificationState] = useState<VerificationState>(
    () => (tokenParam ? 'verifying' : 'idle'),
  );
  const [verificationError, setVerificationError] =
    useState<VerificationError | null>(null);

  const [resendEmail, setResendEmail] = useState('');
  const [resendFieldError, setResendFieldError] = useState<string | undefined>();
  const [resendSubmitting, setResendSubmitting] = useState(false);
  const [resendSuccess, setResendSuccess] = useState(false);
  const [resendError, setResendError] = useState<unknown>(null);

  useEffect(() => {
    if (!tokenParam) {
      setVerificationState('idle');
      setVerificationError(null);
      return;
    }

    const parsed = verifyEmailRequestSchema.safeParse({ token: tokenParam });
    if (!parsed.success) {
      setVerificationState('error');
      setVerificationError({ kind: 'invalid_token' });
      return;
    }

    const controller = new AbortController();
    setVerificationState('verifying');
    setVerificationError(null);

    verifyEmail(parsed.data, { signal: controller.signal })
      .then(() => {
        if (!controller.signal.aborted) {
          setVerificationState('verified');
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isRequestAbortedError(error)) {
          return;
        }
        setVerificationState('error');
        if (
          isApiClientError(error) &&
          error.status !== undefined &&
          (error.status === 400 ||
            error.status === 401 ||
            error.status === 404 ||
            error.status === 409 ||
            error.status === 422)
        ) {
          setVerificationError({ kind: 'invalid_token' });
        } else {
          setVerificationError({ kind: 'api_error', error });
        }
      });

    return () => {
      controller.abort();
    };
  }, [tokenParam, verifyEmail]);

  const handleResendSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResendError(null);
    setResendSuccess(false);

    const parsed = resendVerificationRequestSchema.safeParse({
      email: resendEmail,
    });
    if (!parsed.success) {
      const mapped = mapZodErrorsToFields(parsed.error, t);
      setResendFieldError(mapped.email);
      return;
    }

    setResendFieldError(undefined);
    setResendSubmitting(true);
    try {
      await resendVerification(parsed.data);
      setResendSuccess(true);
    } catch (error) {
      setResendError(error);
    } finally {
      setResendSubmitting(false);
    }
  };

  const renderedVerificationError =
    verificationError?.kind === 'api_error'
      ? getLocalizedApiErrorMessage(verificationError.error, t)
      : t('auth:verifyEmail.invalidToken');

  return (
    <AuthFormShell title={t('auth:verifyEmail.title')}>
      <div className="space-y-6">
        {verificationState === 'verifying' && (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <Spinner size="md" label={t('auth:verifyEmail.verifying')} />
          </div>
        )}

        {verificationState === 'verified' && (
          <div className="space-y-4">
            <Alert variant="success" title={t('auth:verifyEmail.successTitle')}>
              {t('auth:verifyEmail.successDescription')}
            </Alert>
            <Link
              to={ROUTES.LOGIN}
              className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
            >
              {t('auth:verifyEmail.goToLogin')}
            </Link>
          </div>
        )}

        {verificationState === 'error' && (
          <Alert variant="danger">{renderedVerificationError}</Alert>
        )}

        {verificationState === 'idle' && (
          <Alert variant="info">{t('auth:verifyEmail.missingTokenHint')}</Alert>
        )}

        {verificationState !== 'verified' && (
          <div className="space-y-4 border-t border-border pt-5">
            <h2 className="text-sm font-bold text-ink">
              {t('auth:verifyEmail.resendTitle')}
            </h2>

            {resendSuccess && (
              <Alert variant="success">
                {t('auth:verifyEmail.resendSuccess')}
              </Alert>
            )}
            {resendError !== null && (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(resendError, t)}
              </Alert>
            )}

            <form
              noValidate
              onSubmit={(e) => void handleResendSubmit(e)}
              className="space-y-3"
            >
              <FormField
                label={t('auth:verifyEmail.emailLabel')}
                error={resendFieldError}
                required
              >
                <Input
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder={t('auth:verifyEmail.emailPlaceholder')}
                  value={resendEmail}
                  onChange={(event) => setResendEmail(event.target.value)}
                  disabled={resendSubmitting}
                />
              </FormField>

              <Button
                type="submit"
                variant="outline"
                fullWidth
                loading={resendSubmitting}
              >
                {t('auth:verifyEmail.resendSubmit')}
              </Button>
            </form>
          </div>
        )}
      </div>
    </AuthFormShell>
  );
}
