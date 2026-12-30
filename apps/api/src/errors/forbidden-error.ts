import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class ForbiddenError extends ApplicationError {
  constructor(
    message = 'You do not have permission to perform this action',
    code: string = API_ERROR_CODES.FORBIDDEN
  ) {
    super(message, 403, code, { isOperational: true });
  }
}
