import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class UnprocessableEntityError extends ApplicationError {
  constructor(
    message = 'The requested operation violates domain rules',
    code: string = API_ERROR_CODES.INVALID_STATE_TRANSITION
  ) {
    super(message, 422, code, { isOperational: true });
  }
}
