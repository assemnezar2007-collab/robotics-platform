export const errorsEn = {
  codes: {
    VALIDATION_ERROR: 'Please review the submitted details and fix any validation errors.',
    BAD_REQUEST: 'The request could not be processed because some data was invalid.',
    UNAUTHORIZED: 'Please sign in to continue.',
    TOKEN_EXPIRED: 'Your session expired. Please retry or sign in again.',
    FORBIDDEN: 'You do not have permission to perform this action.',
    RESOURCE_NOT_FOUND: 'The requested resource was not found.',
    DUPLICATE_RESOURCE: 'This record already exists.',
    INVALID_STATE_TRANSITION: 'This action cannot be completed in the current state.',
    RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
    CORS_NOT_ALLOWED: 'This request origin is not allowed.',
    SERVICE_UNAVAILABLE: 'The service is temporarily unavailable. Please try again shortly.',
    INTERNAL_SERVER_ERROR: 'An unexpected server error occurred. Please try again later.',
  },
  network: {
    offline: 'Could not connect to the server. Check your network connection and try again.',
    timeout: 'The request took longer than expected. Please try again.',
    unknown: 'An unexpected error occurred. Please try again.',
  },
  boundary: {
    title: 'Something went wrong in the interface',
    description: 'We apologize for the interruption. You can retry or reload the page to continue.',
    retryAction: 'Try again',
  },
} as const;
