// Typed client for the Go API. Shapes mirror the Go handlers' JSON.
import { serverText } from './i18n';
import { language } from './language';

// The JSON types come from the Go server (each feature's api.go), generated
// by scripts/gen.sh into gen/, so they can't drift from it.
import type { AuthOptions, Me } from './gen/account';
import type {
  BillingPeriod,
  Dashboard,
  OverdueItem,
  RentPayment,
  Unit,
  WaterReading,
} from './gen/rentals';

export type {
  AuthOptions,
  BillingPeriod,
  Dashboard,
  Me,
  OverdueItem,
  RentPayment,
  Unit,
  WaterReading,
};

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

  dashboard: () => request<Dashboard>('GET', '/api/rentals/dashboard'),
  createPeriod: (input: { label: string; cut_off_date: string }) =>
    request<BillingPeriod>('POST', '/api/rentals/periods', input),
  updatePeriod: (
    id: number,
    input: {
      label: string;
      cut_off_date: string;
      mw_1a_cum: number;
      mw_1a_amount: number;
      mw_2a_cum: number;
      mw_2a_amount: number;
      mw_3a_cum: number;
      mw_3a_amount: number;
      mw_4a_cum: number;
      mw_4a_amount: number;
    },
  ) => request<void>('PUT', `/api/rentals/periods/${id}`, input),
  updateReading: (
    id: number,
    input: {
      prev_reading: number;
      present_reading: number;
      paid_date: string;
      paid_amount: number;
    },
  ) => request<void>('PUT', `/api/rentals/readings/${id}`, input),
  createUnit: (input: {
    code: string;
    property_group: string;
    has_water_meter: boolean;
    base_rent: number;
    parking_fee: number;
    move_in_date: string;
    deposit_note: string;
    notes: string;
    sort_order: number;
  }) => request<Unit>('POST', '/api/rentals/units', input),
  updateUnit: (
    id: number,
    input: {
      code: string;
      property_group: string;
      has_water_meter: boolean;
      base_rent: number;
      parking_fee: number;
      move_in_date: string;
      deposit_note: string;
      notes: string;
      sort_order: number;
    },
  ) => request<void>('PUT', `/api/rentals/units/${id}`, input),
  createRentPayment: (input: {
    unit_id: number;
    period_label: string;
    paid_date: string;
    paid_amount: number;
    note: string;
  }) => request<RentPayment>('POST', '/api/rentals/rent-payments', input),
  createOverdue: (input: {
    unit_id: number;
    kind: 'water' | 'rent';
    period_label: string;
    amount: number;
    note: string;
  }) => request<OverdueItem>('POST', '/api/rentals/overdue', input),
  payOverdue: (id: number) => request<void>('POST', `/api/rentals/overdue/${id}/pay`),
  unpayOverdue: (id: number) => request<void>('POST', `/api/rentals/overdue/${id}/unpay`),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return serverText(err.message);
  return err instanceof Error ? err.message : String(err);
}
