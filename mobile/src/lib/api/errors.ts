// Every failure the app shows is one of these kinds, with a plain sentence. The server's own `error` text is safe to show (it is written for
// people and never carries data), so it is used when present. Raw errors, tokens and bodies are never logged or shown.

export type ApiErrorKind = 'offline' | 'timeout' | 'auth' | 'forbidden' | 'locked' | 'rate' | 'conflict' | 'notFound' | 'validation' | 'server';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  /** The parsed JSON body, for callers that need more than the message (a 409's serverVersion or conflict). */
  readonly body: Record<string, unknown> | null;
  readonly retryAfterSeconds: number | null;

  constructor(kind: ApiErrorKind, message: string, status = 0, body: Record<string, unknown> | null = null, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.body = body;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** Worth sending again later without the person doing anything: no network, a timeout, or the server having a bad moment. */
  get retryable(): boolean {
    return this.kind === 'offline' || this.kind === 'timeout' || (this.kind === 'server' && this.status >= 500) || this.kind === 'rate';
  }
}

const DEFAULTS: Record<ApiErrorKind, string> = {
  offline: 'You are offline. Changes are kept on this device and sent when you are back online.',
  timeout: 'The website took too long to answer. Try again.',
  auth: 'Your session has ended. Sign in again.',
  forbidden: 'Your account cannot do that. Ask your music ministry lead.',
  locked: 'This account is locked for a few minutes. Try again later.',
  rate: 'Too many tries in a short time. Wait a moment and try again.',
  conflict: 'This plan was changed on another device.',
  notFound: 'That item is no longer on the website.',
  validation: 'The website did not accept this. Nothing was saved.',
  server: 'The website hit a problem. Try again in a moment.',
};

export function kindForStatus(status: number): ApiErrorKind {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'notFound';
  if (status === 409) return 'conflict';
  if (status === 423) return 'locked';
  if (status === 429) return 'rate';
  if (status >= 400 && status < 500) return 'validation';
  return 'server';
}

/** The ApiError for an HTTP answer that was not OK. */
export function errorFromResponse(status: number, body: Record<string, unknown> | null, retryAfter: string | null): ApiError {
  const kind = kindForStatus(status);
  const serverText = typeof body?.error === 'string' && body.error.length <= 300 ? body.error : '';
  let message = serverText || DEFAULTS[kind];
  if (kind === 'locked' && typeof body?.minutesLeft === 'number' && !serverText) {
    message = `This account is locked. Try again in ${body.minutesLeft} minute${body.minutesLeft === 1 ? '' : 's'}.`;
  }
  const seconds = retryAfter !== null && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null;
  return new ApiError(kind, message, status, body, seconds);
}

export const offlineError = () => new ApiError('offline', DEFAULTS.offline);
export const timeoutError = () => new ApiError('timeout', DEFAULTS.timeout);

/** A message safe to show for anything thrown. */
export function messageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return 'Something went wrong. Try again.';
}
