/** Machine-readable error codes. Clients should branch on these, never on messages. */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'INVALID_CREDENTIALS',
  'EMAIL_NOT_VERIFIED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface FieldError {
  /** Dotted path to the invalid input, for example `body.email`. */
  path: string;
  message: string;
}

/** The body of every failed API response. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    /** Matches the `X-Request-Id` header and the server logs. */
    requestId: string;
    details?: FieldError[];
  };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'connected' | 'disconnected';
  uptimeSeconds: number;
}
