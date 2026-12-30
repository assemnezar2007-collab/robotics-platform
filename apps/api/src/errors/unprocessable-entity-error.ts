import { API_ERROR_CODES, type ApiErrorDetail } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class UnprocessableEntityError extends ApplicationError {
  constructor(
    message = 'The requested operation violates domain rules',
    code: string = API_ERROR_CODES.INVALID_STATE_TRANSITION,
    details?: ApiErrorDetail[]
  ) {
    super(message, 422, code, {
      isOperational: true,
      ...(details !== undefined ? { details } : {}),
    });
  }
}
