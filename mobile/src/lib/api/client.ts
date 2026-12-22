// One way to call the website: JSON in and out, a timeout on every request, the session credential attached, and every failure turned into
// an ApiError with a plain message. Retries are the caller's choice (the sync engine retries; sign-in never does).
import { API_BASE_URL } from '@/config';
import { ApiError, errorFromResponse, offlineError, timeoutError } from './errors';
import { authHeaders, type SessionCredential } from '../auth/transport';

export interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  query?: Record<string, string | undefined>;
  credential?: SessionCredential | null;
  timeoutMs?: number;
}

export interface RawResponse<T> {
  data: T;
  headers: Headers;
}

export const DEFAULT_TIMEOUT_MS = 15_000;

/** The full URL of an API route. Both Vercel (/api/<name>) and a later host use the same path. */
export function apiUrl(name: string, query?: Record<string, string | undefined>): string {
  const url = new URL(`/api/${name}`, API_BASE_URL);
  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined) url.searchParams.set(key, value);
  return url.toString();
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
let fetchImpl: FetchLike = (input, init) => fetch(input, init);

/** Tests swap the network for a fake. */
export function setFetchForTests(impl: FetchLike | null): void {
  fetchImpl = impl ?? ((input, init) => fetch(input, init));
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function requestRaw<T>(name: string, options: RequestOptions = {}): Promise<RawResponse<T>> {
  const { method = 'GET', body, query, credential = null, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(apiUrl(name, query), {
      method,
      // The credential is sent by hand (authHeaders), so the platform's own cookie jar is kept out of it.
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...authHeaders(credential),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) throw timeoutError();
    if (err instanceof ApiError) throw err;
    throw offlineError();
  } finally {
    clearTimeout(timer);
  }
  const json = await readJson(response).catch(() => null);
  if (!response.ok) throw errorFromResponse(response.status, json, response.headers.get('retry-after'));
  return { data: (json ?? {}) as T, headers: response.headers };
}

export async function request<T>(name: string, options: RequestOptions = {}): Promise<T> {
  return (await requestRaw<T>(name, options)).data;
}
