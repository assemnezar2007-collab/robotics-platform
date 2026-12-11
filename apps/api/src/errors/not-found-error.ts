import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class NotFoundError extends ApplicationError {
  constructor(message = 'Requested resource was not found') {
    super(message, 404, API_ERROR_CODES.RESOURCE_NOT_FOUND);
  }
}
