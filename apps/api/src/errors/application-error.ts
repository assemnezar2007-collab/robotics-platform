import {
  API_ERROR_CODES,
  type ApiErrorDetail,
} from '@robotics-platform/shared';

export interface ApplicationErrorOptions {
  details?: ApiErrorDetail[];
  isOperational?: boolean;
  cause?: unknown;
}

export class ApplicationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: ApiErrorDetail[];

  constructor(
    message: string,
    statusCode = 500,
    code: string = API_ERROR_CODES.INTERNAL_SERVER_ERROR,
    options: ApplicationErrorOptions = {}
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = options.isOperational ?? true;
    if (options.details !== undefined) {
      this.details = options.details;
    }

    Object.setPrototypeOf(this, new.target.prototype);
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, new.target);
    }
  }
}
