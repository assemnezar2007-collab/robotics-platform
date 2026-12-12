import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class UnauthorizedError extends ApplicationError {
  constructor(
    message = 'Authentication is required',
    code:
      | typeof API_ERROR_CODES.UNAUTHORIZED
      | typeof API_ERROR_CODES.TOKEN_EXPIRED = API_ERROR_CODES.UNAUTHORIZED
  ) {
    super(message, 401, code, { isOperational: true });
  }
}
