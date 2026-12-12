import { API_ERROR_CODES } from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class RateLimitError extends ApplicationError {
  constructor(message = 'Too many requests. Please try again later.') {
    super(message, 429, API_ERROR_CODES.RATE_LIMITED, { isOperational: true });
  }
}
