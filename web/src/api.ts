// Typed client for the Go API. Shapes mirror the Go handlers' JSON.
import { serverText, t } from './i18n';
import { language } from './language';

// The JSON types come from the Go server (each feature's api.go), generated
// by scripts/gen.sh into gen/, so they can't drift from it.
import type { Access, AuthOptions, Me, Owner } from './gen/account';
import type { Book, Changes } from './gen/rentals';

export type { Access, AuthOptions, Me, Owner };

/** An error response from the API; message is safe to show the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// Whose records are open: someone else's, once they've let this account in.
let owner: number | null = null;
export function openAccount(id: number | null) {
  owner = id;
}

async function request<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const file = body instanceof Blob;
  const sent = fetch(path, {
    method,
    headers: {
      'Accept-Language': language(),
      ...(body === undefined ? {} : { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }),
      ...(owner !== null && path.startsWith('/api/rentals') ? { 'X-Account': String(owner) } : {}),
      ...headers,
    },
    body: file ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await sent.catch(() => {
    throw new Error(t('No signal. Check your internet and try again.'));
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data as T;
}

// What the first screen needs, asked for before it's shown.
let earlyBook: Promise<Book> | null = null;
let earlyOwner: number | null = null;
let options: Promise<AuthOptions> | null = null;
/** Asks for the records at once, for someone who was signed in last time. */
export function bookSoon() {
  earlyOwner = owner;
  earlyBook = request<Book>('GET', '/api/rentals/book');
  earlyBook.catch(() => (earlyBook = null)); // signed out since, or no signal: ask again when it's needed
}

/** One change to the book, e.g. ['DELETE', '/payments/3']; README lists them. */
export type BookChange = [method: 'POST' | 'PUT' | 'DELETE', path: string, input?: unknown];

export const api = {
  me: () => request<Me>('GET', '/api/me'),
  signUp: (email: string, password: string) => request<Me>('POST', '/api/signup', { email, password }),
  signIn: (email: string, password: string) => request<Me>('POST', '/api/login', { email, password }),
  signOut: () => request<void>('POST', '/api/logout'),
  authOptions: () =>
    (options ??= request<AuthOptions>('GET', '/api/auth/options').catch((err) => {
      options = null;
      throw err;
    })),
  resendConfirmation: () => request<void>('POST', '/api/verify-email'),
  forgotPassword: (email: string) => request<void>('POST', '/api/password/forgot', { email }),
  resetPassword: (token: string, password: string) => request<Me>('POST', '/api/password/reset', { token, password }),

  access: () => request<Access>('GET', '/api/access'),
  addHelper: (email: string) => request<Access>('POST', '/api/access', { email }),
  removeHelper: (email: string) => request<Access>('DELETE', '/api/access', { email }),

  book: () => {
    const early = owner === earlyOwner ? earlyBook : null;
    earlyBook = null;
    return early ?? request<Book>('GET', '/api/rentals/book');
  },
  /** Every change to the book answers with the whole book after it. */
  changeBook: ([method, path, input]: BookChange, idempotencyKey?: string, accountId?: number | null) =>
    request<Book>(method, `/api/rentals${path}`, input, {
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      ...(accountId !== undefined ? (accountId === null ? {} : { 'X-Account': String(accountId) }) : {}),
    }),
  /** The history of changes: older than an entry, and for units whose name has the text. */
  changes: (before = 0, unit = '') => request<Changes>('GET', `/api/rentals/changes?before=${before}&unit=${encodeURIComponent(unit)}`),
  exportLink: () => `/api/rentals/export${owner === null ? '' : `?account=${owner}`}`,
  importSheet: (file: File) => request<Book>('POST', '/api/rentals/import', file),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return serverText(err.message);
  return err instanceof Error ? err.message : String(err);
}
