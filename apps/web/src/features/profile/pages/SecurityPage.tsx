import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { changePasswordRequestSchema } from '@robotics-platform/shared';
import { useAuth } from '../../../auth';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  Input,
  useToast,
} from '../../../components/ui';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { ROUTES } from '../../../app/router/routes.constants';

export function SecurityPage() {
  const { t } = useTranslation(['account', 'common', 'validation', 'errors']);
  const { changePassword, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [confirmLogoutAllOpen, setConfirmLogoutAllOpen] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsed = changePasswordRequestSchema.safeParse({
      currentPassword,
      newPassword,
    });

    const errors: Record<string, string> = parsed.success
      ? {}
      : mapZodErrorsToFields(parsed.error, t);

    if (newPassword !== confirmNewPassword) {
      errors.confirmNewPassword = t('validation:passwordMismatch');
    }

    if (Object.keys(errors).length > 0 || !parsed.success) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await changePassword(parsed.data);
      notify({
        variant: 'success',
        title: t('account:security.changedSuccess'),
      });
      navigate(ROUTES.LOGIN, { replace: true });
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

  const handleLogoutAllDevices = async () => {
    setSigningOutAll(true);
    try {
      await logout({ allDevices: true });
      setConfirmLogoutAllOpen(false);
      notify({
        variant: 'info',
        title: t('account:security.signOutAllSuccess'),
      });
      navigate(ROUTES.LOGIN, { replace: true });
    } finally {
      setSigningOutAll(false);
    }
  };

  return (
    <div className="space-y-6 text-start">
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-2xl">
            {t('account:security.title')}
          </CardTitle>
          <CardDescription>{t('account:security.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {formError && <Alert variant="danger">{formError}</Alert>}

          <form
            noValidate
            onSubmit={(e) => void handleSubmit(e)}
            className="max-w-lg space-y-4"
          >
            <FormField
              label={t('account:security.currentPasswordLabel')}
              error={fieldErrors.currentPassword}
              required
            >
              <Input
                type="password"
                name="currentPassword"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                disabled={submitting}
              />
            </FormField>

            <FormField
              label={t('account:security.newPasswordLabel')}
              hint={t('account:security.passwordHint')}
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
              label={t('account:security.confirmNewPasswordLabel')}
              error={fieldErrors.confirmNewPassword}
              required
            >
              <Input
                type="password"
                name="confirmNewPassword"
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(event) => setConfirmNewPassword(event.target.value)}
                disabled={submitting}
              />
            </FormField>

            <Button type="submit" loading={submitting}>
              {t('account:security.submit')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('account:security.sessionsTitle')}</CardTitle>
          <CardDescription>
            {t('account:security.sessionsDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="danger"
            onClick={() => setConfirmLogoutAllOpen(true)}
          >
            {t('account:security.signOutAllAction')}
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmLogoutAllOpen}
        onClose={() => setConfirmLogoutAllOpen(false)}
        onConfirm={() => void handleLogoutAllDevices()}
        title={t('account:security.signOutAllConfirmTitle')}
        description={t('account:security.signOutAllConfirmDescription')}
        confirmLabel={t('common:actions.confirm')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="danger"
        loading={signingOutAll}
      />
    </div>
  );
}
