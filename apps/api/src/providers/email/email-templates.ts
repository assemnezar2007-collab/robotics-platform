import { PLATFORM_NAME, type PreferredLanguage } from '@robotics-platform/shared';
import type { EmailMessage } from './email.interface.js';

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
};

/**
 * Escapes user-controlled strings before interpolation into HTML email templates.
 */
export function escapeHtml(input: string): string {
  return input.replace(/[&<>"'/]/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

function buildFrontendActionUrl(
  appWebUrl: string,
  path: string,
  token: string
): string {
  const base = appWebUrl.endsWith('/') ? appWebUrl.slice(0, -1) : appWebUrl;
  const encodedToken = encodeURIComponent(token);
  return `${base}${path}?token=${encodedToken}`;
}

export interface VerificationEmailTemplateInput {
  to: string;
  firstName: string;
  token: string;
  appWebUrl: string;
  expiresHours: number;
  language?: PreferredLanguage;
}

export function buildVerificationEmail(
  input: VerificationEmailTemplateInput
): EmailMessage {
  const actionUrl = buildFrontendActionUrl(
    input.appWebUrl,
    '/verify-email',
    input.token
  );
  const safeName = escapeHtml(input.firstName);
  const safeUrl = escapeHtml(actionUrl);
  const safePlatform = escapeHtml(PLATFORM_NAME);
  const isArabic = input.language === 'ar';

  if (isArabic) {
    return {
      to: input.to,
      subject: `تأكيد البريد الإلكتروني — ${PLATFORM_NAME}`,
      text: [
        `مرحبًا ${input.firstName}،`,
        '',
        `يرجى تأكيد بريدك الإلكتروني لتفعيل حسابك في ${PLATFORM_NAME} عبر الرابط التالي:`,
        actionUrl,
        '',
        `ينتهي هذا الرابط خلال ${input.expiresHours} ساعة. إذا لم تقم بإنشاء هذا الحساب يمكنك تجاهل هذه الرسالة.`,
      ].join('\n'),
      html: `<!doctype html><html lang="ar" dir="rtl"><body style="font-family:sans-serif;line-height:1.6;color:#111827;"><p>مرحبًا ${safeName}،</p><p>يرجى تأكيد بريدك الإلكتروني لتفعيل حسابك في <strong>${safePlatform}</strong>:</p><p><a href="${safeUrl}">تأكيد البريد الإلكتروني</a></p><p>ينتهي هذا الرابط خلال ${input.expiresHours} ساعة. إذا لم تقم بإنشاء هذا الحساب يمكنك تجاهل هذه الرسالة.</p></body></html>`,
    };
  }

  return {
    to: input.to,
    subject: `Verify your email address — ${PLATFORM_NAME}`,
    text: [
      `Hello ${input.firstName},`,
      '',
      `Please verify your email address to activate your ${PLATFORM_NAME} account:`,
      actionUrl,
      '',
      `This link expires in ${input.expiresHours} hours. If you did not create this account, you can safely ignore this email.`,
    ].join('\n'),
    html: `<!doctype html><html lang="en" dir="ltr"><body style="font-family:sans-serif;line-height:1.6;color:#111827;"><p>Hello ${safeName},</p><p>Please verify your email address to activate your <strong>${safePlatform}</strong> account:</p><p><a href="${safeUrl}">Verify email address</a></p><p>This link expires in ${input.expiresHours} hours. If you did not create this account, you can safely ignore this email.</p></body></html>`,
  };
}

export interface PasswordResetEmailTemplateInput {
  to: string;
  firstName: string;
  token: string;
  appWebUrl: string;
  expiresMinutes: number;
  language?: PreferredLanguage;
}

export function buildPasswordResetEmail(
  input: PasswordResetEmailTemplateInput
): EmailMessage {
  const actionUrl = buildFrontendActionUrl(
    input.appWebUrl,
    '/reset-password',
    input.token
  );
  const safeName = escapeHtml(input.firstName);
  const safeUrl = escapeHtml(actionUrl);
  const safePlatform = escapeHtml(PLATFORM_NAME);
  const isArabic = input.language === 'ar';

  if (isArabic) {
    return {
      to: input.to,
      subject: `إعادة تعيين كلمة المرور — ${PLATFORM_NAME}`,
      text: [
        `مرحبًا ${input.firstName}،`,
        '',
        `لقد تلقينا طلبًا لإعادة تعيين كلمة المرور لحسابك في ${PLATFORM_NAME}:`,
        actionUrl,
        '',
        `ينتهي هذا الرابط خلال ${input.expiresMinutes} دقيقة. إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.`,
      ].join('\n'),
      html: `<!doctype html><html lang="ar" dir="rtl"><body style="font-family:sans-serif;line-height:1.6;color:#111827;"><p>مرحبًا ${safeName}،</p><p>لقد تلقينا طلبًا لإعادة تعيين كلمة المرور لحسابك في <strong>${safePlatform}</strong>:</p><p><a href="${safeUrl}">إعادة تعيين كلمة المرور</a></p><p>ينتهي هذا الرابط خلال ${input.expiresMinutes} دقيقة. إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.</p></body></html>`,
    };
  }

  return {
    to: input.to,
    subject: `Reset your password — ${PLATFORM_NAME}`,
    text: [
      `Hello ${input.firstName},`,
      '',
      `We received a request to reset the password for your ${PLATFORM_NAME} account:`,
      actionUrl,
      '',
      `This link expires in ${input.expiresMinutes} minutes. If you did not request a password reset, you can safely ignore this email.`,
    ].join('\n'),
    html: `<!doctype html><html lang="en" dir="ltr"><body style="font-family:sans-serif;line-height:1.6;color:#111827;"><p>Hello ${safeName},</p><p>We received a request to reset the password for your <strong>${safePlatform}</strong> account:</p><p><a href="${safeUrl}">Reset password</a></p><p>This link expires in ${input.expiresMinutes} minutes. If you did not request a password reset, you can safely ignore this email.</p></body></html>`,
  };
}
