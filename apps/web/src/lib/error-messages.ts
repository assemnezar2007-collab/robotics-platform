import type { TFunction } from 'i18next';
import {
  API_ERROR_CODES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@robotics-platform/shared';
import type { ZodError } from 'zod';
import {
  isApiClientError,
  isNetworkError,
  RequestTimeoutError,
} from '../api';

const KNOWN_ERROR_CODES = new Set<string>(Object.values(API_ERROR_CODES));

export function getLocalizedApiErrorMessage(
  error: unknown,
  t: TFunction,
): string {
  if (error instanceof RequestTimeoutError) {
    return t('errors:network.timeout');
  }

  if (isNetworkError(error)) {
    return t('errors:network.offline');
  }

  if (isApiClientError(error)) {
    if (KNOWN_ERROR_CODES.has(error.code)) {
      return t(`errors:codes.${error.code}`);
    }
    return t('errors:network.unknown');
  }

  return t('errors:network.unknown');
}

function localizeFieldIssue(
  field: string,
  issueMessage: string,
  t: TFunction,
): string {
  if (/required/i.test(issueMessage)) {
    return t('validation:required');
  }
  if (field === 'email' && /at most/i.test(issueMessage)) {
    return t('validation:maxLength', { max: 254 });
  }
  if (field === 'email' && /email/i.test(issueMessage)) {
    return t('validation:invalidEmail');
  }
  if (field === 'phone') {
    return t('validation:invalidPhone');
  }
  if (field === 'token') {
    return t('validation:invalidToken');
  }
  if (field === 'avatarUrl') {
    return t('validation:invalidUrl');
  }
  if (field === 'preferredLanguage') {
    return t('validation:invalidLanguage');
  }
  if (
    (field === 'password' || field === 'newPassword') &&
    /differ/i.test(issueMessage)
  ) {
    return t('validation:passwordMustDiffer');
  }
  if (
    (field === 'password' || field === 'newPassword') &&
    /at least/i.test(issueMessage)
  ) {
    return t('validation:passwordMinLength', { min: PASSWORD_MIN_LENGTH });
  }
  if (
    (field === 'password' || field === 'newPassword') &&
    /at most/i.test(issueMessage)
  ) {
    return t('validation:passwordMaxLength', { max: PASSWORD_MAX_LENGTH });
  }
  if (
    (field === 'password' || field === 'newPassword') &&
    /lowercase|uppercase|digit/i.test(issueMessage)
  ) {
    return t('auth:register.passwordHint');
  }

  return t('errors:codes.VALIDATION_ERROR');
}

/**
 * Extracts backend validation field errors, normalizing `body.` / `params.` / `query.`
 * prefixes emitted by `validateRequest` middleware and localizing messages cleanly.
 */
export function extractApiFieldErrors(
  error: unknown,
  t: TFunction,
): Record<string, string> {
  if (!isApiClientError(error) || !error.details) {
    return {};
  }

  const fieldErrors: Record<string, string> = {};
  for (const detail of error.details) {
    if (!detail.field) {
      continue;
    }
    const normalizedField = detail.field.replace(/^(body|params|query)\./, '');
    if (normalizedField && !(normalizedField in fieldErrors)) {
      fieldErrors[normalizedField] = localizeFieldIssue(
        normalizedField,
        detail.issue,
        t,
      );
    }
  }
  return fieldErrors;
}

/**
 * Translates shared Zod schema validation issues into localized `validation:*` messages
 * while preserving field keys for accessible inline error display.
 */
export function mapZodErrorsToFields(
  zodError: ZodError,
  t: TFunction,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const issue of zodError.issues) {
    const field = issue.path[0];
    const key = typeof field === 'string' ? field : '_form';
    if (key in result) {
      continue;
    }

    const message = issue.message;

    if (/required/i.test(message)) {
      result[key] = t('validation:required');
    } else if (
      (key === 'password' || key === 'newPassword') &&
      /differ/i.test(message)
    ) {
      result[key] = t('validation:passwordMustDiffer');
    } else if (
      (key === 'password' || key === 'newPassword') &&
      /at least/i.test(message)
    ) {
      result[key] = t('validation:passwordMinLength', {
        min: PASSWORD_MIN_LENGTH,
      });
    } else if (
      (key === 'password' || key === 'newPassword') &&
      /at most/i.test(message)
    ) {
      result[key] = t('validation:passwordMaxLength', {
        max: PASSWORD_MAX_LENGTH,
      });
    } else if (
      (key === 'password' || key === 'newPassword') &&
      /lowercase|uppercase|digit/i.test(message)
    ) {
      result[key] = t('auth:register.passwordHint');
    } else if (issue.code === 'too_big') {
      const max =
        'maximum' in issue && typeof issue.maximum === 'number'
          ? issue.maximum
          : 255;
      result[key] = t('validation:maxLength', { max });
    } else if (key === 'email' && /email/i.test(message)) {
      result[key] = t('validation:invalidEmail');
    } else if (key === 'phone') {
      result[key] = t('validation:invalidPhone');
    } else if (key === 'token') {
      result[key] = t('validation:invalidToken');
    } else if (key === 'avatarUrl') {
      result[key] = t('validation:invalidUrl');
    } else if (key === 'preferredLanguage') {
      result[key] = t('validation:invalidLanguage');
    } else if (issue.code === 'too_small') {
      const min =
        'minimum' in issue && typeof issue.minimum === 'number'
          ? issue.minimum
          : 1;
      result[key] =
        min <= 1
          ? t('validation:required')
          : t('validation:minLength', { min });
    } else {
      result[key] = t('errors:codes.VALIDATION_ERROR');
    }
  }

  return result;
}
