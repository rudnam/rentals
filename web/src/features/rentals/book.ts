// What the screens work out from the book the server sends.
import { t, tn, type Key } from '../../i18n';
import type { Book, Charge, Month, OverdueItem, Payment, Property, Tenancy, Unit, UnitMonth } from '../../gen/rentals';

export type { Book, Month, OverdueItem, Payment, Property, Tenancy, Unit, UnitMonth };
export type Kind = Payment['kind'];

/** A unit in the month on screen. */
export interface Row {
  unit: Unit;
  um: UnitMonth;
  vacant: boolean;
  /** For short stays: nobody owes rent, and rent_charge.paid is what came in. */
  short: boolean;
  /** Owed and late, by whoever lived there. */
  overdue: OverdueItem[];
  owed: number;
  /** Last month's water, which isn't late until this month's cut-off. */
  due: OverdueItem[];
  /** Last month's rent, until that month is over. */
  rentDue: OverdueItem[];
  /** Whose rent is being collected: this one's, or the one before's until this one's month begins. */
  rentOf: { month: Month; um: UnitMonth };
  rent: Charge;
  /** Rent to collect now: what's left of it. */
  rentLeft: number;
  /** Water to collect now: last month's, and this month's once it's billed. */
  waterLeft: number;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
/** ₱1,234.50; whole amounts lose the cents unless exact is set. */
export const peso = (n: number, exact = false) =>
  '₱' + n.toLocaleString('en-PH', exact || !Number.isInteger(n) ? two : undefined);
export const count = (n: number, what: 'unit' | 'month' | 'meter' | 'water bill' | 'payment') => tn(n, `{n} ${what}` as Key, `{n} ${what}s` as Key);
export const sum = <T>(list: T[], of: (x: T) => number) => round2(list.reduce((s, x) => s + of(x), 0));

// Dates are YYYY-MM-DD, or free text in old records, which is shown as it is.
export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isISO = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s);
const parse = (s: string) => new Date(s + 'T12:00');
export const dateOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => dateOf(new Date());
export function shortDate(s: string, year = false) {
  if (!isISO(s)) return s;
  const d = parse(s);
  return `${months[d.getMonth()]} ${d.getDate()}${year ? `, ${d.getFullYear()}` : ''}`;
}
/** For a date input: empty when the record is free text. */
export const inputDate = (s: string) => (isISO(s) ? s : '');
export function addMonth(s: string, by = 1) {
  const d = parse(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + by);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return dateOf(d);
}

/** Deposits are free text; old records start theirs with "Dep". */
export function depositText({ deposit: s, deposit_left: left }: Tenancy) {
  if (left) return t('Security deposit: {amount} still to be paid', { amount: peso(left) });
  const amount = s.replace(/^dep(osit)?\b[.:]?\s*/i, '');
  return amount ? t('Security deposit held: {amount}', { amount: `${/^[\d,.]+$/.test(amount) ? '₱' : ''}${amount}` }) : t('Security deposit held');
}

export interface MonthDates {
  starts_on: string;
  ends_on: string;
  cut_off_on: string;
}
export function nextDates(last?: Month): MonthDates {
  if (last && isISO(last.starts_on)) {
    return { starts_on: addMonth(last.starts_on), ends_on: addMonth(last.ends_on), cut_off_on: addMonth(last.cut_off_on) };
  }
  // The bills run from the 11th to the 10th, due on the 20th.
  const d = new Date();
  const at = (month: number, day: number) => dateOf(new Date(d.getFullYear(), d.getMonth() + month, day));
  const n = d.getDate() > 10 ? 1 : 0;
  return { starts_on: at(n - 1, 11), ends_on: at(n, 10), cut_off_on: at(n, 20) };
}
/** Nov 11 – Dec 10 */
export const monthLabel = (m: Month) => m.label.replace(' - ', ' – ');
export const datesLabel = (d: MonthDates) => `${shortDate(d.starts_on)} – ${shortDate(d.ends_on)}`;
export const full = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthFull = (m: Month) => full[months.indexOf(monthShort(m))] ?? m.name;
export const monthShort = (m: Month) => m.name.slice(0, 3);

// The dates are the water's. The rent is for the calendar month they end in:
// Nov 11 – Dec 10 has December's.
/** December 2026 */
export const rentName = (m: { ends_on: string; name?: string }) =>
  isISO(m.ends_on) ? `${full[Number(m.ends_on.slice(5, 7)) - 1]} ${m.ends_on.slice(0, 4)}` : monthText(m.name ?? '');
export const rentStart = (m: { ends_on: string }) => (isISO(m.ends_on) ? `${m.ends_on.slice(0, 7)}-01` : '');
/** Whether the latest month has started for its water, but not yet for its rent. */
export const rentWaits = (book: Book, month: Month) =>
  book.months.length > 1 && month.id === book.months.at(-1)!.id && today() < rentStart(month);
/**
 * The months a screen can show, and what it calls them. Water and Slips go by
 * the water's dates, the others by the rent's month: there the latest stands
 * for the one before until its own rent begins.
 */
export function shownMonths(book: Book, view: string): { month: Month; title: string }[] {
  if (['water', 'slips'].includes(view)) return book.months.map((month) => ({ month, title: monthLabel(month) }));
  const latest = book.months.at(-1);
  if (!latest || !rentWaits(book, latest)) return book.months.map((month) => ({ month, title: rentName(month) }));
  return [...book.months.slice(0, -2).map((month) => ({ month, title: rentName(month) })), { month: latest, title: rentName(book.months.at(-2)!) }];
}

/** "Jan '27" where the year starts, and otherwise "Feb". */
export const monthInYear = (m: Month, first: boolean) => (first || m.name.startsWith('Jan') ? m.name : monthShort(m));
/** The months an older debt can be for: the five years before this one. */
export function monthChoices(m: Month, also?: string) {
  const end = isISO(m.ends_on) ? parse(m.ends_on) : new Date();
  const list = Array.from({ length: 60 }, (_, i) => {
    const d = new Date(end.getFullYear(), end.getMonth() - 1 - i, 1);
    return `${months[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
  });
  return also && !list.includes(also) ? [also, ...list] : list;
}

export function rowsOf(book: Book, month: Month): Row[] {
  const units = new Map(book.units.map((u) => [u.id, u]));
  const collecting = collectingLast(book, month);
  const latest = month.id === book.months.at(-1)?.id; // what an earlier one left is in its charges
  const now = today();
  const before = rentWaits(book, month) ? book.months.at(-2) : undefined;
  return month.units.map((um) => {
    const items = book.overdue.filter((o) => o.unit_id === um.unit_id);
    // Someone who has left won't be paying at the usual time.
    const isDue = (o: OverdueItem) => isISO(o.due_by) && o.due_by >= now && o.tenancy_id === um.tenancy_id;
    const due = items.filter((o) => isDue(o) && o.kind === 'water');
    const rentDue = items.filter((o) => isDue(o) && o.kind === 'rent');
    const overdue = items.filter((o) => !isDue(o));
    // Who has just moved in owes their first rent now.
    const last = before?.units.find((u) => u.unit_id === um.unit_id && u.tenancy_id === um.tenancy_id && u.short_stays === um.short_stays);
    const rentOf = before && last ? { month: before, um: last } : { month, um };
    return {
      unit: units.get(um.unit_id)!,
      um,
      vacant: um.tenancy_id === null && !um.short_stays,
      short: um.short_stays,
      overdue,
      owed: sum(overdue, (o) => o.left),
      due,
      rentDue,
      rentOf,
      rent: rentOf.um.rent_charge,
      rentLeft: round2((latest ? sum(rentDue, (o) => o.left) : 0) + (last ? 0 : um.rent_charge.left)),
      waterLeft: round2((latest ? sum(due, (o) => o.left) : 0) + (collecting ? 0 : um.water_charge.left)),
    };
  });
}

/**
 * The month whose water is being paid while this one isn't billed yet: tenants
 * pay each bill during the month after it.
 */
export function collectingLast(book: Book, month: Month): Month | undefined {
  const { unread, bills } = unfinished(month);
  return month.id === book.months.at(-1)?.id && (unread || bills) ? book.months.at(-2) : undefined;
}
/** The unit's water charge in the month being collected, if it's this tenant's. */
export function lastWater(book: Book, month: Month, r: Row) {
  const um = collectingLast(book, month)?.units.find((u) => u.unit_id === r.unit.id);
  return um?.water_charge.due && !r.vacant && um.tenancy_id === r.um.tenancy_id ? um.water_charge : undefined;
}

/** What to collect from a unit now: its rent and water, but not what it owes from long before. */
export const dueNow = (r: Row) => round2(r.rentLeft + r.waterLeft);
/** What's being collected, as what a payment of exactly that pays. */
export function dueItems(book: Book, month: Month, r: Row): { overdue_id: number | null; kind: Kind }[] {
  const own = (kind: 'rent' | 'water', left: number) => (left > 0 ? [{ overdue_id: null, kind }] : []);
  return [
    ...[...r.rentDue, ...r.due].map((o) => ({ overdue_id: o.id, kind: o.kind })),
    ...own('rent', r.rentOf.month === month ? r.um.rent_charge.left : 0),
    ...own('water', collectingLast(book, month) ? 0 : r.um.water_charge.left),
  ];
}
/** The units' names without what they all start with: "Bagong Anyo 1A" is "1A" among its own. */
export function shortCodes(rows: Row[]): Map<number, string> {
  const codes = rows.map((r) => r.unit.code);
  let n = 0;
  if (codes.length > 1) {
    while (n < codes[0].length && codes.every((c) => c[n] === codes[0][n])) n++;
    while (n && !/[\s\-–]/.test(codes[0][n - 1])) n--;
    if (codes.some((c) => c.length <= n)) n = 0;
  }
  return new Map(rows.map((r) => [r.unit.id, r.unit.code.slice(n)]));
}
/** Each property's units that are shown: not the meters nobody pays for. */
export const byProperty = (book: Book, rows: Row[]) =>
  book.properties
    .map((p, color) => ({ ...p, color, rows: rows.filter((r) => r.unit.property_id === p.id && (r.um.water !== 'common' || paysRent(r) || r.short)) }))
    .filter((p) => p.rows.length);

export const hasMeter = (r: Row) => r.um.water !== 'own';
export const isBilled = (r: Row) => r.um.water === 'billed' && !r.vacant;
export const paysRent = (r: Row) => !r.vacant && r.rent.due > 0;
export const isLow = (um: UnitMonth) => um.present !== null && um.present < um.previous;
/** High readings the owner has said are right, on this device. */
const sureKey = 'rentals.sure';
const readingKey = (month: Month, um: UnitMonth) => `${month.id} ${um.unit_id} ${um.present}`;
const sure = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(sureKey) ?? '[]');
  } catch {
    return [];
  }
};
export function setSure(month: Month, um: UnitMonth) {
  try {
    localStorage.setItem(sureKey, JSON.stringify([...sure(), readingKey(month, um)].slice(-50)));
  } catch {
    // Storage blocked: it asks again.
  }
}
/** A unit's use last month, when there was one. */
export const usedBefore = (book: Book, month: Month, unitId: number) =>
  book.months[book.months.indexOf(month) - 1]?.units.find((u) => u.unit_id === unitId && u.present !== null)?.usage;
/** A reading that looks mistyped: lower than the last, or far more used than last month. */
export function odd(book: Book, month: Month, um: UnitMonth): 'low' | 'high' | undefined {
  if (isLow(um)) return 'low';
  const before = um.present !== null && um.usage >= 40 ? usedBefore(book, month, um.unit_id) : undefined;
  return before !== undefined && um.usage > 4 * before && !sure().includes(readingKey(month, um)) ? 'high' : undefined;
}
/** Overdue items of who lives there now; the rest are a previous tenant's. */
export const isCurrent = (r: Row, o: OverdueItem) => !r.vacant && o.tenancy_id === r.um.tenancy_id;

/** Rows grouped by floor or section, in the units' order. */
export function sections(rows: Row[]): [string, Row[]][] {
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    const name = r.unit.section || t('Other');
    out.set(name, [...(out.get(name) ?? []), r]);
  }
  return [...out];
}

/** A building's floors, top first, then its parts that aren't floors. */
export function floors(rows: Row[]) {
  const level = ([name]: [string, Row[]]) => parseInt(name) || -1;
  return sections(rows).sort((a, b) => level(b) - level(a));
}

/** "Aug '26" as "August 2026". Old records' free text stays as it is. */
function monthText(s: string) {
  const [, m, y] = /^([A-Z][a-z]{2}) '(\d\d)$/.exec(s) ?? [];
  return y && months.includes(m) ? `${full[months.indexOf(m)]} 20${y}` : s;
}
/** For sorting "Aug '26"; what has no year comes first. */
function monthOrder(s: string) {
  const [, m, y] = /^([A-Z][a-z]{2})\w* ?'?(\d\d)?/.exec(s) ?? [];
  return y ? Number(y) * 12 + months.indexOf(m) : -1;
}

/** The month after the latest, once its first day has come. */
export function nextMonth(book: Book): MonthDates | undefined {
  const last = book.months.at(-1);
  if (!last || !isISO(last.starts_on)) return undefined;
  const next = nextDates(last);
  return today() >= next.starts_on ? next : undefined;
}

/** The month before the latest, while its water isn't all in: another month would close it. */
export function unclosed(book: Book): Month | undefined {
  const before = book.months.at(-2);
  return before && missing(before) ? before : undefined;
}
/**
 * The month a screen is about: Water stays on last month until its readings
 * and bills are in, and Slips until this month's are.
 */
export function monthFor(book: Book, view: string): Month {
  const [before, latest] = [book.months.at(-2), book.months.at(-1)!];
  return before && missing(view === 'slips' ? latest : before) && ['water', 'slips'].includes(view) ? before : latest;
}
/** The month to start now without asking: its first day has come, and it closes nothing unfinished. */
export const startsItself = (book: Book) => (unclosed(book) ? undefined : nextMonth(book));

/** What a unit's short stays paid in a month, by date. */
export const stayPayments = (book: Book, month: Month, unitId: number) =>
  book.payments
    .filter((p) => p.unit_id === unitId && p.month_id === month.id && p.kind === 'rent' && p.overdue_id === null && p.tenancy_id === null)
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on));

/** Newest first, by date paid; old records' free text goes by its month, then the order it was recorded in. */
export function newestFirst(book: Book, list: Payment[]) {
  const by = new Map(list.map((p) => [p.id, paidDay(book, p)]));
  return [...list].sort((a, b) => by.get(b.id)!.localeCompare(by.get(a.id)!) || b.id - a.id);
}
/** The day it was paid, or for free text when its month started; empty if that isn't a date either. */
export const paidDay = (book: Book, p: Payment) => inputDate(p.paid_on) || inputDate(book.months.find((m) => m.id === p.month_id)?.starts_on ?? '');

/** Payments as they were received, newest first: what was received together is one, also when only a part of it is listed. */
export function received(book: Book, list: Payment[]): Payment[][] {
  const first = (p: Payment) => p.paid_with ?? p.id;
  const listed = new Set(list.map(first));
  const by = new Map<number, Payment[]>();
  for (const p of book.payments) if (listed.has(first(p))) by.set(first(p), [...(by.get(first(p)) ?? []), p]);
  // The rent first, whichever was paid first.
  const at = (p: Payment) => ['rent', 'water', 'deposit'].indexOf(p.kind);
  return newestFirst(book, [...by.values()].map((parts) => parts[0])).map((p) => by.get(first(p))!.sort((a, b) => at(a) - at(b)));
}
/** What a payment was for: "rent and water". */
export function paidFor(parts: Payment[]) {
  const kinds = [...new Set(parts.map((p) => kindName(p.kind).toLowerCase()))];
  return kinds.length > 1 ? t('{list} and {last}', { list: kinds.slice(0, -1).join(', '), last: kinds.at(-1)! }) : kinds[0];
}
/** One part of it: "Rent, Nov 11 – Dec 10". */
export function partLabel(book: Book, p: Payment) {
  const month = book.months.find((m) => m.id === p.month_id);
  return [kindName(p.kind), p.overdue_month || (p.kind !== 'deposit' && month && (p.kind === 'rent' ? rentName(month) : monthLabel(month)))].filter(Boolean).join(', ');
}

/** What paid a unit's rent or water of a month, also later, in the order it was recorded. */
export function chargePayments(book: Book, month: Month, um: UnitMonth, kind: Kind) {
  return book.payments.filter(
    (p) =>
      p.unit_id === um.unit_id &&
      p.kind === kind &&
      (p.overdue_id === null ? p.month_id === month.id : p.overdue_month === month.name) &&
      (p.tenancy_id === um.tenancy_id || um.tenancy_id === null),
  );
}

/** How much rent was paid for a unit's month, counting late payments and credit without double-counting advances. */
export function rentPaid(book: Book, month: Month, r: Row): number {
  if (r.short) return r.um.rent_charge.paid;
  if (r.vacant) return sum(chargePayments(book, month, r.um, 'rent'), (p) => p.amount);
  const c = r.um.rent_charge;
  if (!c.due && !c.paid && !c.credit) return 0;
  if (c.due > 0) return Math.max(0, round2(c.due - c.left));
  return round2(c.paid + c.credit);
}

/** What paid a month's rent or water, or paid too much for an earlier one and so covered it. */
export function paidBy(book: Book, month: Month, um: UnitMonth, kind: 'rent' | 'water') {
  const list = chargePayments(book, month, um, kind);
  const c = kind === 'rent' ? um.rent_charge : um.water_charge;
  if (list.length || !c.credit || c.left) return list;
  for (const m of book.months.slice(0, book.months.indexOf(month)).reverse()) {
    const last = book.payments.findLast((p) => p.month_id === m.id && p.kind === kind && p.overdue_id === null && p.tenancy_id === um.tenancy_id);
    if (last) return [last];
  }
  return [];
}

/** The rent and water being collected now that are already paid, and what last paid them. */
export function alreadyPaid(book: Book, r: Row, month: Month): { label: string; on: string; payment?: Payment }[] {
  const before = collectingLast(book, month);
  const last = before?.units.find((u) => u.unit_id === r.unit.id && u.tenancy_id === r.um.tenancy_id);
  const of = (m: Month, um: UnitMonth, kind: 'rent' | 'water') => {
    const c = kind === 'rent' ? um.rent_charge : um.water_charge;
    if (!c.due || c.left || r.vacant || r.short) return [];
    return [{ label: `${kindName(kind)}, ${kind === 'rent' ? rentName(m) : monthLabel(m)}`, on: c.paid_on, payment: paidBy(book, m, um, kind).at(-1) }];
  };
  const { month: due, um } = r.rentOf;
  return [...of(due, um, 'rent'), ...(due === month ? [] : of(month, r.um, 'rent')), ...(before && last ? of(before, last, 'water') : of(month, r.um, 'water'))];
}

export const kindName = (k: Kind) => (k === 'rent' ? t('Rent') : k === 'water' ? t('Water') : t('Security deposit'));

export interface Owing {
  /** An overdue item's ID, what's owed this month, or the next month's rent. */
  key: Kind | 'next' | string;
  label: string;
  left: number;
  kind: Kind;
  overdue?: OverdueItem;
  /** Rent of a month that hasn't begun: offered, but nobody owes it yet. */
  early?: boolean;
  /** A deposit of any amount: it gets what the others leave. */
  open?: boolean;
}
/** All a unit can pay: the rent due now, the next month's once it has begun, then the rest from the oldest. */
export function owing(book: Book, r: Row, month: Month): Owing[] {
  const next = nextMonth(book);
  const rent = (key: Owing['key'], of: MonthDates | Month, left: number, early: boolean): Owing[] =>
    left > 0 ? [{ key, label: `${t('Rent')}, ${rentName(of)}`, left, kind: 'rent', early }] : [];
  const item = (o: OverdueItem) => ({
    key: String(o.id),
    label: `${kindName(o.kind)}, ${monthText(o.month)}${isCurrent(r, o) ? '' : `, ${t('previous tenant')}`}`,
    left: o.left,
    kind: o.kind,
    overdue: o,
  });
  const items = [...r.overdue, ...r.due].map(item);
  items.sort((a, b) => monthOrder(a.overdue.month) - monthOrder(b.overdue.month));
  const water = r.um.water_charge.left;
  const tenancy = book.tenancies.find((x) => x.id === r.um.tenancy_id);
  const deposit = tenancy?.deposit_left ?? 0;
  const open = tenancy !== undefined && !book.payments.some((p) => p.kind === 'deposit' && p.tenancy_id === tenancy.id);
  return [
    ...r.rentDue.map(item),
    ...rent('rent', month, r.um.rent_charge.left, r.rentOf.month !== month),
    ...(next && !r.vacant ? rent('next', next, r.unit.rent + r.unit.extra, true) : []),
    ...items,
    ...(water > 0 ? [{ key: 'water', label: `${t('Water')}, ${monthText(month.name)}`, left: water, kind: 'water' as Kind }] : []),
    ...(deposit > 0 || open ? [{ key: 'deposit', label: kindName('deposit'), left: deposit, kind: 'deposit' as Kind, open: !deposit }] : []),
  ];
}

/**
 * What an amount most likely pays, as people pay: one thing in full, or
 * everything, or the fewest that add up to it, give or take the rounding.
 * Otherwise the rent due first, the oldest water, then other rent, with the rest ahead.
 * A deposit of any amount is never guessed: it can be the same as the rent.
 */
export function guess(all: Owing[], amount: number): string[] {
  const list = all.filter((o) => !o.open);
  if (!(amount > 0)) return [];
  const is = (picked: Owing[]) => Math.abs(sum(picked, (o) => o.left) - amount) < 1;
  const now = list.filter((o) => !o.early);
  const few = list.slice(0, 14);
  const groups = [...few.map((o) => [o]), now];
  for (let bits = 1; bits < 1 << few.length; bits++) groups.push(few.filter((_, i) => bits & (1 << i)));
  const exact = groups.filter((g, i) => g.length && (i < few.length + 1 || g.length > 1) && is(g));
  const best = exact.find((g) => g.length === 1) ?? exact.find((g) => g.length === now.length) ?? exact.sort((a, b) => a.length - b.length)[0];
  if (best) return best.map((o) => o.key);
  const rent = list.find((o) => o.key === 'rent' || o.key === 'next' || (o.kind === 'rent' && o.overdue && o.overdue.due_by >= today()));
  const water = list.filter((o) => o.kind === 'water');
  const picked: Owing[] = [];
  let rest = amount;
  // A little over the water, and not enough for the rent, is water rounded up.
  const bills = sum(water, (o) => o.left);
  const rounded = amount <= bills + Math.max(50, bills / 4);
  if (rent && (amount >= rent.left || (rent.key !== 'next' && !rounded))) {
    picked.push(rent);
    rest -= rent.left;
  }
  // Older rent comes before anything is kept for later.
  for (const o of [...water, ...list.filter((o) => o.kind === 'rent' && o !== rent && !o.early)]) {
    if (rest < 1) break;
    picked.push(o);
    rest -= o.left;
  }
  return (picked.length ? picked : list.slice(0, 1)).map((o) => o.key);
}

/** What isn't in yet, which makes the month's rate wrong. */
export function unfinished(month: Month) {
  const meters = month.units.filter((u) => u.water !== 'own');
  return {
    meters: meters.length,
    unread: meters.filter((u) => u.present === null).length,
    bills: month.bills.filter((b) => !b.amount).length,
  };
}

/** What's missing from the month, in words; empty when it's finished. */
export function missing(month: Month) {
  const { unread, bills } = unfinished(month);
  return [unread && t('{what} not read', { what: count(unread, 'meter') }), bills && t('{what} not entered', { what: count(bills, 'water bill') })].filter(Boolean).join(', ');
}

/** Water owed by a tenant leaving at this reading: at last month's rate while this month's isn't known. */
export function finalWater(book: Book, r: Row, reading: number) {
  const month = book.months.at(-1)!;
  const { unread, bills } = unfinished(month);
  const rate = (unread || bills ? book.months.at(-2)?.rate : 0) || month.rate;
  const used = Math.max(0, reading - r.um.previous) + r.um.replaced_usage - r.um.before;
  return Math.max(0, round2(used * rate - r.um.water_charge.paid - r.um.water_charge.credit));
}

export interface Task {
  /** None when there's nothing to do. */
  to?: 'latest' | 'meters' | 'bills' | 'slips' | 'collect' | 'rent' | 'start';
  title: string;
  note: string;
  /** The month it's in, when that's the one before. */
  month?: Month;
  unit?: number;
}
/** What's left to read or enter in the month, if anything. */
function waterTask(book: Book, month: Month, rows: Row[]): Task | undefined {
  for (const { unit, um } of rows.filter(isBilled)) {
    const is = odd(book, month, um);
    if (is) return { to: 'meters', unit: unit.id, title: t("Check {unit}'s reading", { unit: unit.code }), note: is === 'low' ? t('It is lower than last month') : t('It is much higher than last month') };
  }
  const { meters, unread, bills } = unfinished(month);
  if (unread) return { to: 'meters', title: t('Read the meters'), note: t('{n} of {total} left', { n: unread, total: meters }) };
  if (bills) return { to: 'bills', title: t('Enter the {company} bills', { company: book.water_provider }), note: t('{n} of {total} left', { n: bills, total: month.bills.length }) };
}
/** The next thing to do, in the order a month goes. */
export function nextTask(book: Book, month: Month, rows: Row[]): Task {
  const latest = book.months.at(-1)!;
  if (month.id !== latest.id) return { to: 'latest', title: t('Go to the current month'), note: shownMonths(book, 'home').at(-1)!.title };
  // Last month's readings and bills can still be coming in.
  const before = book.months.at(-2);
  const unsure = before && !before.slips_printed && rowsOf(book, before).some((r) => isBilled(r) && odd(book, before, r.um));
  if (before && (missing(before) || unsure)) {
    const task = waterTask(book, before, rowsOf(book, before));
    if (task) return { ...task, note: `${monthLabel(before)}, ${task.note}`, month: before };
  } else if (before && !before.slips_printed) {
    if (rows.some((r) => r.due.length)) {
      return { to: 'slips', title: t('Print the slips'), note: t('{month} bill, {what}', { month: before.name, what: count(rowsOf(book, before).filter(isBilled).length, 'unit') }), month: before };
    }
  }
  const billed = rows.filter(isBilled);
  if (billed.length) {
    const strange = billed.some((r) => odd(book, month, r.um));
    if (strange) return waterTask(book, month, rows)!;
    // The meters are read once the month is over; until then, last month's water comes in.
    const last = collectingLast(book, month);
    const due = rows.filter((r) => r.due.length).length;
    if (last && due && today() < month.ends_on) {
      return { to: 'collect', title: t('Collect water payments'), note: t('{month} bill, {what} left', { month: last.name, what: count(due, 'unit') }) };
    }
    const water = waterTask(book, month, rows);
    if (water) return water;
    if (!month.slips_printed) {
      return { to: 'slips', title: t('Print the slips'), note: t('All {n} are ready', { n: billed.length }) };
    }
    const unpaid = billed.filter((r) => r.waterLeft > 0).length;
    if (unpaid) return { to: 'collect', title: t('Collect water payments'), note: t('{what} left', { what: count(unpaid, 'unit') }) };
  }
  const unpaid = rows.filter((r) => r.rentLeft > 0).length;
  if (unpaid) return { to: 'rent', title: t('Collect rent'), note: t('{what} left', { what: count(unpaid, 'unit') }) };
  // Dates in old records can be free text, which nothing can start from.
  const next = nextDates(month);
  if (!isISO(month.starts_on) || today() >= next.starts_on) return { to: 'start', title: t('Start the next month'), note: datesLabel(next) };
  return { title: t('All done for now'), note: t('The next month starts by itself on {date}.', { date: shortDate(rentStart(rentWaits(book, month) ? month : next)) }) };
}
