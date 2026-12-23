// Typed client for the Go API. Shapes mirror the Go handlers' JSON.
import { serverText } from './i18n';
import { language } from './language';

// The JSON types come from the Go server (each feature's api.go), generated
// by scripts/gen.sh into gen/, so they can't drift from it.
import type { AuthOptions, Me } from './gen/account';
import type { Book } from './gen/rentals';

export type { AuthOptions, Me };

/** An error response from the API; message is safe to show the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: {
      'Accept-Language': language(),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data as T;
}

/** One change to the book, e.g. ['DELETE', '/payments/3']; README lists them. */
export type BookChange = [method: 'POST' | 'PUT' | 'DELETE', path: string, input?: unknown];

export const api = {
  me: () => request<Me>('GET', '/api/me'),
  signUp: (email: string, password: string) => request<Me>('POST', '/api/signup', { email, password }),
  signIn: (email: string, password: string) => request<Me>('POST', '/api/login', { email, password }),
  signOut: () => request<void>('POST', '/api/logout'),
  authOptions: () => request<AuthOptions>('GET', '/api/auth/options'),
  startDemo: () => request<Me>('POST', '/api/demo', { tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  resendConfirmation: () => request<void>('POST', '/api/verify-email'),
  forgotPassword: (email: string) => request<void>('POST', '/api/password/forgot', { email }),
  resetPassword: (token: string, password: string) => request<Me>('POST', '/api/password/reset', { token, password }),

  book: () => request<Book>('GET', '/api/rentals/book'),
  /** Every change to the book answers with the whole book after it. */
  changeBook: ([method, path, input]: BookChange) => request<Book>(method, `/api/rentals${path}`, input),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return serverText(err.message);
  return err instanceof Error ? err.message : String(err);
}
