import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class ServiceUnavailableError extends ApplicationError {
  constructor(message = 'Service is temporarily unavailable') {
    super(message, 503, API_ERROR_CODES.SERVICE_UNAVAILABLE, {
      isOperational: true,
    });
  }
}
