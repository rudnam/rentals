// Income and expenses by calendar month: what was typed in by hand, every
// rent and water payment in the month it came in, and the water bills.
// Deposits aren't income: they go back to the tenant.
import type { MoneyItem } from '../../gen/rentals';
import { t } from '../../i18n';
import { addMonth, full, monthLabel, paidDay, paidFor, received, round2, sum, today, type Book, type Month, type Payment } from './book';

export type MoneyKind = MoneyItem['kind'];

/** One time money came in or went out. */
export interface Entry {
  kind: MoneyKind;
  /** What it's added up under. */
  key: string;
  name: string;
  /** YYYY-MM */
  month: string;
  on: string;
  amount: number;
  /** What it is: the payment, the water bill's month, or the record typed in. */
  payment?: Payment[];
  bill?: Month;
  item?: MoneyItem;
}
/** All of one source's in the time shown. */
export interface Source {
  key: string;
  name: string;
  amount: number;
  /** Its place among the colours, the same in every month. */
  color: number;
  entries: Entry[];
}

const keyOf = (name: string) => name.trim().toLowerCase();
/** The same day in another month (YYYY-MM), or its last. */
export function inMonth(date: string, month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${month}-${String(Math.min(Number(date.slice(8)), last)).padStart(2, '0')}`;
}
export const monthAfter = (month: string, by = 1) => addMonth(`${month}-01`, by).slice(0, 7);
/** December 2026 */
export const yearMonth = (month: string) => `${full[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

/** Everything that came in and went out, in no order. */
export function entries(book: Book): Entry[] {
  const out: Entry[] = [];
  const property = new Map(book.properties.map((p) => [p.id, p.name]));
  const units = new Map(book.units.map((u) => [u.id, property.get(u.property_id) ?? '']));
  for (const parts of received(book, book.payments.filter((p) => p.kind !== 'deposit'))) {
    const payment = parts.filter((p) => p.kind !== 'deposit');
    const on = paidDay(book, parts[0]);
    if (!on) continue;
    const name = units.get(parts[0].unit_id) || t('Other');
    out.push({ kind: 'income', key: keyOf(name), name, month: on.slice(0, 7), on, amount: round2(sum(payment, (p) => p.amount)), payment });
  }
  for (const m of book.months) {
    if (!m.total_bill || !/^\d{4}-\d\d-\d\d$/.test(m.ends_on)) continue;
    out.push({ kind: 'expense', key: keyOf(book.water_provider), name: book.water_provider, month: m.ends_on.slice(0, 7), on: m.ends_on, amount: m.total_bill, bill: m });
  }
  const now = today().slice(0, 7);
  for (const item of book.money) {
    const first = item.on.slice(0, 7);
    const end = !item.monthly ? first : item.last_month && item.last_month < now ? item.last_month : now;
    for (let month = first; month <= end; month = monthAfter(month)) {
      out.push({ kind: item.kind, key: keyOf(item.name), name: item.name, month, on: inMonth(item.on, month), amount: item.amount, item });
    }
  }
  return out;
}

/** What was received for a property in a month, the same as Money shows. */
export const propertyIncome = (all: Entry[], name: string, month: string) => sum(all.filter((e) => e.payment && e.month === month && e.key === keyOf(name)), (e) => e.amount);

/** The sources of a kind, the largest first. `time` is a month, or a year. */
export function sources(book: Book, all: Entry[], kind: MoneyKind, time: string): Source[] {
  // Each keeps its colour: the properties' in their order, then the others'.
  const order = [...(kind === 'income' ? book.properties.map((p) => p.name) : [book.water_provider]), ...book.money.filter((m) => m.kind === kind).map((m) => m.name)].map(keyOf);
  const places = [...new Set(order)];
  const by = new Map<string, Entry[]>();
  for (const e of all) if (e.kind === kind && e.month.startsWith(time)) by.set(e.key, [...(by.get(e.key) ?? []), e]);
  return [...by]
    .map(([key, list]) => ({
      key,
      name: list[0].name,
      amount: round2(sum(list, (e) => e.amount)),
      color: places.indexOf(key),
      entries: list.sort((a, b) => b.on.localeCompare(a.on)),
    }))
    .sort((a, b) => b.amount - a.amount);
}
export const total = (all: Entry[], kind: MoneyKind, time: string) => round2(sum(all.filter((e) => e.kind === kind && e.month.startsWith(time)), (e) => e.amount));

/** The months there is anything for, up to now. */
export function span(all: Entry[]): [string, string] {
  const now = today().slice(0, 7);
  return all.reduce(([a, b], e) => [e.month < a ? e.month : a, e.month > b ? e.month : b], [now, now]);
}

/** Where it comes from, in a few words: "Rent and water", "Every month". */
export function sourceNote(s: Source, shortDate: (d: string) => string) {
  const paid = s.entries.flatMap((e) => e.payment ?? []);
  if (paid.length) {
    const kinds = ['rent', 'water'].flatMap((k) => paid.find((p) => p.kind === k) ?? []);
    const text = paidFor(kinds);
    return text[0].toUpperCase() + text.slice(1);
  }
  const [e] = s.entries;
  if (e.bill) return monthLabel(e.bill);
  if (s.entries.every((x) => x.item?.monthly)) return t('Every month');
  return s.entries.length > 1 ? t('{n} times', { n: s.entries.length }) : e.item?.note || shortDate(e.on);
}
