import {
  API_ERROR_CODES,
  type ApiErrorDetail,
} from '@robotics-platform/shared';
import { ApplicationError } from './application-error.js';

export class ValidationError extends ApplicationError {
  constructor(
    details: ApiErrorDetail[],
    message = 'Request validation failed'
  ) {
    super(message, 400, API_ERROR_CODES.VALIDATION_ERROR, { details });
  }
}
