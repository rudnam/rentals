// A made-up building for the help's pictures, and what the server would make
// of the changes they show. Its ids are negative, so none are the owner's.
import type { BookChange } from '../../api';
import { addMonth, dateOf, months, nextDates, round2, shortDate, sum, today, type Book, type Kind, type Month, type OverdueItem, type Payment, type UnitMonth } from './book';

export interface Sample {
  book: Book;
  /** Debts that were removed. */
  gone: number[];
  /** What tenants who left still owe. */
  left: OverdueItem[];
}

const codes = ['1A', '1B', '1C', '2A', '2B', '2C'];
const rents = [5000, 5500, 6000, 6500, 7000, 7500];
const usage = [6, 5, 9, 7, 11, 8];
const debtId = (kind: Kind, unit: number) => (kind === 'rent' ? -100 : -200) + unit;

/** The unit's id. */
export const sampleUnit = (code: string) => -1 - codes.indexOf(code);
const now = -1;
const before = -2;

function day(from: string, by: number) {
  const d = new Date(from + 'T12:00');
  d.setDate(d.getDate() + by);
  return dateOf(d);
}
const back = (date: string) => addMonth(date, -1);
/** Dates whose rent and water are both this month's, whatever day it is. */
function thisMonth() {
  const dates = nextDates();
  const end = today();
  return dates.ends_on.slice(0, 7) === end.slice(0, 7) ? dates : { starts_on: day(back(end), 1), ends_on: end, cut_off_on: day(end, 10) };
}

export function sample(): Sample {
  const dates = thisMonth();
  const month = (id: number, starts_on: string, ends_on: string, cut_off_on: string, units: UnitMonth[]): Month => {
    const [y, m] = ends_on.split('-');
    return {
      id, starts_on, ends_on, cut_off_on, units, label: `${shortDate(starts_on)} - ${shortDate(ends_on)}`, name: `${months[Number(m) - 1]} '${y.slice(2)}`,
      slips_printed: true, bills: [{ name: '1F', usage: 0, amount: 0 }], total_bill: 0, usage: 0, rate: 0,
    };
  };
  const charge = { due: 0, paid: 0, left: 0, credit: 0, paid_on: '', undated_id: null };
  const units = (latest: boolean) =>
    codes.map((code, i): UnitMonth => {
      const previous = 120 + 37 * i;
      return {
        unit_id: sampleUnit(code), tenancy_id: sampleUnit(code), short_stays: false, water: 'billed', rent: rents[i], extra: 0,
        previous: latest ? previous + usage[i] : previous, present: latest ? null : previous + usage[i],
        replaced_usage: 0, usage: 0, before: 0, billed_usage: 0, water_charge: charge, rent_charge: charge,
      };
    });
  const last = month(before, back(dates.starts_on), back(dates.ends_on), back(dates.cut_off_on), units(false));
  last.bills[0].amount = 45 * sum(usage, (n) => n);
  const pay = (id: number, code: string, month_id: number, kind: Kind, amount: number, paid_on: string, rest: Partial<Payment> = {}): Payment => ({
    id, unit_id: sampleUnit(code), month_id, tenancy_id: sampleUnit(code), overdue_id: null, overdue_month: '', kind, amount, paid_on, note: '', paid_with: null, ...rest,
  });
  // This month's are from the last few days, if it has had any.
  const lately = (days: number) => [dates.starts_on, day(today(), -days)].sort()[1];
  return figure({
    gone: [],
    left: [],
    book: {
      water_provider: 'Manila Water',
      properties: [{ id: -1, name: 'Sampaguita' }],
      units: codes.map((code, i) => ({
        id: sampleUnit(code), code, property_id: -1, section: code[0] === '1' ? '1st floor' : '2nd floor', water: 'billed', rent: rents[i], extra: 0, extra_label: '', notes: '', short_stays: false,
      })),
      tenancies: codes.map((code, i) => ({
        id: sampleUnit(code), unit_id: sampleUnit(code), moved_in: `202${i % 4}-0${i + 2}-15`, moved_out: '', leaving_on: '', deposit: '', deposit_left: 0, last_reading: null, last_month_id: null,
      })),
      months: [last, month(now, dates.starts_on, dates.ends_on, dates.cut_off_on, units(true))],
      overdue: [],
      money: [],
      payments: [
        ...codes.map((code, i) => pay(-99 + i, code, before, 'rent', code === '2B' ? 3000 : rents[i], day(last.starts_on, 14 + i))),
        pay(-90, '1A', now, 'rent', rents[0], lately(2)),
        pay(-89, '1A', now, 'water', 45 * usage[0], lately(2), { overdue_id: debtId('water', sampleUnit('1A')), overdue_month: last.name, paid_with: -90 }),
        pay(-88, '1B', now, 'rent', rents[1], lately(1)),
      ],
    },
  });
}

/** Works out usage, rates and what each tenant owes. */
function figure(s: Sample): Sample {
  const { book } = s;
  book.overdue = [];
  for (const m of book.months) {
    for (const um of m.units) um.usage = um.billed_usage = um.present === null ? 0 : Math.max(0, um.present - um.previous);
    m.total_bill = sum(m.bills, (b) => b.amount);
    m.usage = sum(m.units, (um) => um.usage);
    const rate = m.usage ? m.total_bill / m.usage : 0;
    m.rate = round2(rate);
    for (const um of m.units) {
      const charge = (kind: 'rent' | 'water', due: number) => {
        const own = book.payments.filter((p) => p.unit_id === um.unit_id && p.kind === kind && p.month_id === m.id && !p.overdue_id && p.tenancy_id === um.tenancy_id);
        const paid = sum(own, (p) => p.amount);
        const c = { due, paid, left: round2(Math.max(0, due - paid)), credit: 0, paid_on: own.at(-1)?.paid_on ?? '', undated_id: null };
        if (m.id === now || !c.left) return c;
        // What last month left is owed from before.
        const id = debtId(kind, um.unit_id);
        const later = book.payments.filter((p) => p.overdue_id === id);
        const left = s.gone.includes(id) ? 0 : round2(Math.max(0, c.left - sum(later, (p) => p.amount)));
        if (left) {
          const due_by = kind === 'water' ? book.months.at(-1)!.ends_on : '';
          book.overdue.push({ id, unit_id: um.unit_id, tenancy_id: um.tenancy_id, kind, month: m.name, amount: c.left, left, note: '', due_by });
        }
        return { ...c, left, paid_on: later.at(-1)?.paid_on ?? c.paid_on };
      };
      um.rent_charge = charge('rent', um.tenancy_id ? um.rent : 0);
      um.water_charge = charge('water', um.tenancy_id ? round2(um.usage * rate) : 0);
    }
  }
  book.overdue.push(...s.left);
  return s;
}

/** The sample after a change, as the server makes it; one no picture shows leaves it as it is. */
export function changed(old: Sample, [method, path, body]: BookChange): Sample {
  const s = structuredClone(old);
  const { book } = s;
  const [, what, at, more] = path.split('/');
  const id = Number(at);
  // Each picture sends what the form in it does.
  const input = body as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const latest = book.months.at(-1)!;
  const unit = book.units.find((u) => u.id === id);
  const um = latest.units.find((x) => x.unit_id === id);
  const first = (p: Payment) => p.paid_with ?? p.id;
  switch (`${method} ${what}${more ? ` ${more}` : ''}`) {
    case 'POST payments': {
      const tenancy_id = latest.units.find((x) => x.unit_id === input.unit_id)!.tenancy_id;
      let rest: number = input.amount;
      const parts: Partial<Payment>[] =
        input.parts ??
        input.items.map(({ kind, overdue_id }: Payment) => {
          const c = latest.units.find((x) => x.unit_id === input.unit_id)!;
          const left = overdue_id ? book.overdue.find((o) => o.id === overdue_id)!.left : kind === 'rent' ? c.rent_charge.left : c.water_charge.left;
          const amount = Math.min(rest, left);
          rest -= amount;
          return { kind, overdue_id, amount, month_id: now, tenancy_id };
        });
      const start = Math.max(...book.payments.map((p) => p.id)) + 1;
      parts.forEach((part, i) =>
        book.payments.push({
          ...(part as Payment), id: start + i, unit_id: input.unit_id, overdue_month: part.overdue_id ? book.months[0].name : '',
          paid_on: input.paid_on, note: input.note, paid_with: i ? start : null,
        }),
      );
      break;
    }
    case 'PUT payments':
      for (const part of input.parts) Object.assign(book.payments.find((p) => p.id === part.id)!, { amount: part.amount, paid_on: input.paid_on, note: input.note });
      break;
    case 'DELETE payments': {
      const it = first(book.payments.find((p) => p.id === id)!);
      book.payments = book.payments.filter((p) => first(p) !== it);
      break;
    }
    case 'POST money':
      book.money.push({ ...input, id: -400 - book.money.length });
      break;
    case 'PUT money':
      Object.assign(book.money.find((m) => m.id === id)!, input);
      break;
    case 'DELETE money':
      book.money = book.money.filter((m) => m.id !== id);
      break;
    case 'DELETE overdue':
      s.gone.push(id);
      break;
    case 'PUT units':
      Object.assign(unit!, { rent: input.rent, extra: input.extra });
      if (input.rent_from !== 'next_month') Object.assign(um!, { rent: input.rent, extra: input.extra });
      break;
    case 'PUT units reading':
      Object.assign(book.months.find((m) => m.id === input.month_id)!.units.find((x) => x.unit_id === id)!, { present: input.present });
      break;
    case 'PUT months bills':
      book.months.find((m) => m.id === id)!.bills = input.bills;
      break;
    case 'POST units move-out': {
      const tenancy = book.tenancies.find((x) => x.id === um!.tenancy_id)!;
      Object.assign(tenancy, { moved_out: input.date, last_reading: input.reading, last_month_id: now });
      if (input.rent_owed) {
        s.left.push({ id: -300 + id, unit_id: id, tenancy_id: tenancy.id, kind: 'rent', month: latest.name, amount: input.rent_owed, left: input.rent_owed, note: '', due_by: '' });
      }
      um!.tenancy_id = null;
      break;
    }
    case 'POST units move-in': {
      const tenancy = { id: -50, unit_id: id, moved_in: input.date, moved_out: '', leaving_on: '', deposit: input.deposit, deposit_left: 0, last_reading: null, last_month_id: null };
      book.tenancies.push(tenancy);
      Object.assign(unit!, { rent: input.rent });
      Object.assign(um!, { rent: input.rent, tenancy_id: tenancy.id });
    }
  }
  return figure(s);
}
