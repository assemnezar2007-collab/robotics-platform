import nodemailer, { type Transporter } from 'nodemailer';
import type { AppEnv } from '../../config/env.js';
import type { AppLogger } from '../../logger/logger.js';
import type {
  EmailMessage,
  EmailSendResult,
  IEmailProvider,
} from './email.interface.js';

const DEFAULT_SMTP_TIMEOUT_MS = 5_000;

function sanitizeSmtpErrorMessage(raw: string): string {
  return raw
    .replace(/smtps?:\/\/[^\s'"]+/gi, '[REDACTED_SMTP_URI]')
    .replace(/\bAUTH\s+[^\s'"]+(?:\s+[^\s'"]+)?/gi, 'AUTH [REDACTED]')
    .replace(/(["']?pass(?:word)?["']?)\s*([=:])\s*[^\s,;}\]]+/gi, '$1$2[REDACTED]');
}

export class SmtpEmailProvider implements IEmailProvider {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  private readonly logger: AppLogger | undefined;

  constructor(
    env: Pick<
      AppEnv,
      'smtpHost' | 'smtpPort' | 'smtpSecure' | 'smtpUser' | 'smtpPass' | 'smtpFrom'
    >,
    logger?: AppLogger,
    customTransporter?: Transporter
  ) {
    this.fromAddress = env.smtpFrom;
    this.logger = logger;
    this.transporter =
      customTransporter ??
      nodemailer.createTransport({
        host: env.smtpHost,
        port: env.smtpPort,
        secure: env.smtpSecure,
        connectionTimeout: DEFAULT_SMTP_TIMEOUT_MS,
        greetingTimeout: DEFAULT_SMTP_TIMEOUT_MS,
        socketTimeout: DEFAULT_SMTP_TIMEOUT_MS,
        ...(env.smtpUser && env.smtpPass
          ? {
              auth: {
                user: env.smtpUser,
                pass: env.smtpPass,
              },
            }
          : {}),
      });
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      const info = await this.transporter.sendMail({
        from: this.fromAddress,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });

      const messageId =
        typeof info.messageId === 'string' ? info.messageId : undefined;

      this.logger?.info(
        {
          subject: message.subject,
          ...(messageId !== undefined ? { messageId } : {}),
        },
        'Transactional email dispatched'
      );

      return {
        sent: true,
        ...(messageId !== undefined ? { messageId } : {}),
      };
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : String(error);
      this.logger?.error(
        {
          subject: message.subject,
          errorName: error instanceof Error ? error.name : 'Error',
          errorMessage: sanitizeSmtpErrorMessage(rawMsg),
        },
        'Failed to deliver transactional email'
      );
      return { sent: false };
    }
  }
}
