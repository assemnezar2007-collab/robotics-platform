import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  updateProfileRequestSchema,
  type PreferredLanguage,
  type UpdateProfileRequestDto,
} from '@robotics-platform/shared';
import { useAuth } from '../../../auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Select,
  useToast,
} from '../../../components/ui';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { useUpdateProfileMutation } from '../hooks/use-profile';

export function ProfilePage() {
  const { t } = useTranslation(['account', 'common', 'validation', 'errors']);
  const { user } = useAuth();
  const { notify } = useToast();
  const updateProfile = useUpdateProfileMutation();

  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    user?.preferredLanguage ?? 'ar',
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName);
    setLastName(user.lastName);
    setPhone(user.phone ?? '');
    setAvatarUrl(user.avatarUrl ?? '');
    setPreferredLanguage(user.preferredLanguage);
  }, [user]);

  if (!user) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setInfoMessage(null);

    const payload: UpdateProfileRequestDto = {};
    const trimmedFirst = firstName.trim();
    const trimmedLast = lastName.trim();
    const trimmedPhone = phone.trim();
    const trimmedAvatar = avatarUrl.trim();

    if (trimmedFirst !== user.firstName) {
      payload.firstName = trimmedFirst;
    }
    if (trimmedLast !== user.lastName) {
      payload.lastName = trimmedLast;
    }
    if (trimmedPhone !== (user.phone ?? '')) {
      payload.phone = trimmedPhone === '' ? null : trimmedPhone;
    }
    if (trimmedAvatar !== (user.avatarUrl ?? '')) {
      payload.avatarUrl = trimmedAvatar === '' ? null : trimmedAvatar;
    }
    if (preferredLanguage !== user.preferredLanguage) {
      payload.preferredLanguage = preferredLanguage;
    }

    if (Object.keys(payload).length === 0) {
      setFieldErrors({});
      setInfoMessage(t('account:profile.noChanges'));
      return;
    }

    const parsed = updateProfileRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      await updateProfile.mutateAsync(parsed.data);
      notify({
        variant: 'success',
        title: t('account:profile.updatedSuccess'),
      });
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
      }
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  return (
    <Card className="text-start">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle as="h1" className="text-2xl">
              {t('account:profile.title')}
            </CardTitle>
            <CardDescription>{t('account:profile.subtitle')}</CardDescription>
          </div>
          <Badge variant={user.isEmailVerified ? 'success' : 'warning'} dot>
            {user.isEmailVerified
              ? t('account:profile.emailVerified')
              : t('account:profile.emailUnverified')}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {formError && <Alert variant="danger">{formError}</Alert>}
        {infoMessage && <Alert variant="info">{infoMessage}</Alert>}

        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
        >
          <FormField label={t('account:profile.emailLabel')}>
            <Input type="email" value={user.email} disabled readOnly />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('account:profile.firstNameLabel')}
              error={fieldErrors.firstName}
              required
            >
              <Input
                type="text"
                name="firstName"
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                disabled={updateProfile.isPending}
              />
            </FormField>

            <FormField
              label={t('account:profile.lastNameLabel')}
              error={fieldErrors.lastName}
              required
            >
              <Input
                type="text"
                name="lastName"
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                disabled={updateProfile.isPending}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('account:profile.phoneLabel')}
              hint={t('common:states.optional')}
              error={fieldErrors.phone}
            >
              <Input
                type="tel"
                name="phone"
                placeholder={t('account:profile.phonePlaceholder')}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={updateProfile.isPending}
              />
            </FormField>

            <FormField
              label={t('account:profile.preferredLanguageLabel')}
              error={fieldErrors.preferredLanguage}
            >
              <Select
                name="preferredLanguage"
                value={preferredLanguage}
                onChange={(event) =>
                  setPreferredLanguage(event.target.value as PreferredLanguage)
                }
                disabled={updateProfile.isPending}
                options={[
                  { value: 'ar', label: t('common:language.arabic') },
                  { value: 'en', label: t('common:language.english') },
                ]}
              />
            </FormField>
          </div>

          <FormField
            label={t('account:profile.avatarUrlLabel')}
            hint={t('common:states.optional')}
            error={fieldErrors.avatarUrl}
          >
            <Input
              type="url"
              name="avatarUrl"
              placeholder={t('account:profile.avatarUrlPlaceholder')}
              value={avatarUrl}
              onChange={(event) => setAvatarUrl(event.target.value)}
              disabled={updateProfile.isPending}
            />
          </FormField>

          <div className="pt-2">
            <Button type="submit" loading={updateProfile.isPending}>
              {t('account:profile.saveChanges')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
