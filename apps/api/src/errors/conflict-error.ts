import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class ConflictError extends ApplicationError {
  constructor(
    message = 'Resource already exists',
    code: string = API_ERROR_CODES.DUPLICATE_RESOURCE
  ) {
    super(message, 409, code, { isOperational: true });
  }
}
