import type { AuthContext } from '../authorization/auth-context.js';

export interface ValidatedRequestData {
  body?: unknown;
  params?: unknown;
  query?: unknown;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      validated?: ValidatedRequestData;
      auth?: AuthContext;
    }
  }
}

export {};
