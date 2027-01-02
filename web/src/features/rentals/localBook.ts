// Optimistic client-side execution of BookChange mutations when offline.
// The server remains authoritative: once online, queued changes replay in
// order and the server's returned Book replaces the local state.
import type { BookChange } from '../../api';
import type { Charge, MoneyItem } from '../../gen/rentals';
import { t } from '../../i18n';
import type { TempKind } from '../../offline';
import { addMonth, datesLabel, months as monthNames, peso, round2, sum, today, type Book, type Month, type OverdueItem, type Payment, type Tenancy, type Unit, type UnitMonth } from './book';
import { inMonth } from './money';

export interface LocalResult {
  book: Book;
  label: string;
  temp?: { kind: TempKind; id: number };
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function nextTempId(b: Book): number {
  const ids = [
    ...b.properties.map((x) => x.id),
    ...b.units.map((x) => x.id),
    ...b.tenancies.map((x) => x.id),
    ...b.months.map((x) => x.id),
    ...b.overdue.map((x) => x.id),
    ...b.payments.map((x) => x.id),
    ...b.money.map((x) => x.id),
  ];
  return Math.min(0, ...ids) - 1;
}

function remaining(due: number, paid: number): number {
  const left = round2(Math.max(0, due - paid));
  return paid > 0 && left < 1 ? 0 : left;
}

function monthNameOf(endsOn: string): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(endsOn)) return endsOn;
  const m = Number(endsOn.slice(5, 7)) - 1;
  return `${monthNames[m] ?? ''} '${endsOn.slice(2, 4)}`;
}

function monthLabelOf(startsOn: string, endsOn: string): string {
  return datesLabel({ starts_on: startsOn, ends_on: endsOn, cut_off_on: '' }).replace(' – ', ' - ');
}

function emptyCharge(): Charge {
  return { due: 0, paid: 0, left: 0, credit: 0, paid_on: '', undated_id: null };
}

/** Finds or creates the short-stays month matching a payment's calendar date. */
function ensureStayMonth(b: Book, unitId: number, paidOn: string): Month {
  const latest = b.months.at(-1)!;
  const target = b.months.find((m) => m.ends_on.length >= 7 && paidOn.startsWith(m.ends_on.slice(0, 7)));
  if (!target) return latest;
  const existing = target.units.find((x) => x.unit_id === unitId);
  if (existing) return existing.short_stays ? target : latest;
  const u = b.units.find((x) => x.id === unitId);
  if (!u) return latest;
  target.units.push({
    unit_id: unitId,
    tenancy_id: null,
    short_stays: true,
    water: u.water,
    rent: 0,
    extra: 0,
    previous: 0,
    present: null,
    replaced_usage: 0,
    usage: 0,
    before: 0,
    billed_usage: 0,
    water_charge: { due: 0, paid: 0, credit: 0, left: 0, paid_on: '', undated_id: null },
    rent_charge: { due: 0, paid: 0, credit: 0, left: 0, paid_on: '', undated_id: null },
  });
  return target;
}

/** Recomputes usage, water rate, and rent/water charges for a month from payments. */
function recomputeMonth(b: Book, m: Month) {
  m.total_bill = sum(m.bills, (x) => x.amount);
  for (const um of m.units) {
    um.usage = um.present !== null ? Math.max(0, round2(um.present - um.previous + um.replaced_usage)) : 0;
    um.billed_usage = Math.max(0, round2(um.usage - um.before));
  }
  m.usage = sum(
    m.units.filter((u) => u.water !== 'own'),
    (u) => u.usage,
  );
  m.rate = m.usage > 0 ? round2(m.total_bill / m.usage) : 0;

  for (const um of m.units) {
    const pays = b.payments.filter((p) => p.month_id === m.id && p.unit_id === um.unit_id && p.overdue_id === null);
    if (um.tenancy_id === null) {
      if (um.short_stays) {
        const rentPays = pays.filter((p) => p.kind === 'rent' && p.tenancy_id === null);
        um.rent_charge.paid = sum(rentPays, (p) => p.amount);
        um.rent_charge.paid_on = rentPays.at(-1)?.paid_on ?? '';
      }
      continue;
    }
    if (um.water === 'billed') {
      um.water_charge.due = round2(um.billed_usage * m.rate);
    } else {
      um.water_charge.due = 0;
    }
    if (um.rent_charge.due === 0 && um.rent + um.extra > 0) {
      um.rent_charge.due = round2(um.rent + um.extra);
    }
    for (const kind of ['water', 'rent'] as const) {
      const c = kind === 'water' ? um.water_charge : um.rent_charge;
      const list = pays.filter((p) => p.kind === kind && p.tenancy_id === um.tenancy_id);
      c.paid = sum(list, (p) => p.amount);
      if (list.length) c.paid_on = list.at(-1)!.paid_on;
      else if (!c.credit) c.paid_on = '';
      c.left = remaining(c.due, round2(c.paid + c.credit));
    }
  }
}

function unitCode(b: Book, unitId: number): string {
  return b.units.find((u) => u.id === unitId)?.code ?? `#${unitId}`;
}

/** Human-readable label for the Pending changes dialog. */
export function describeChange(b: Book, change: BookChange): string {
  const [method, path, raw] = change;
  const input = (raw ?? {}) as Record<string, unknown>;
  const idMatch = path.match(/^\/(properties|units|months|payments|overdue|money)\/(-?\d+)(?:\/(.+))?$/);
  const id = idMatch ? Number(idMatch[2]) : 0;

  if (path === '/settings') return t('Water provider');
  if (path === '/properties' && method === 'POST') return `${t('Add property')}: ${String(input.name ?? '')}`;
  if (idMatch?.[1] === 'properties') {
    const name = String(input.name ?? b.properties.find((p) => p.id === id)?.name ?? '');
    return method === 'DELETE' ? `${t('Remove property')}: ${name}` : `${t('Edit property')}: ${name}`;
  }
  if (path === '/units' && method === 'POST') return `${t('Add unit')}: ${String(input.code ?? '')}`;
  if (idMatch?.[1] === 'units') {
    const code = String(input.code ?? unitCode(b, id));
    const sub = idMatch[3];
    if (sub === 'reading') {
      const pres = input.present;
      return pres === null || pres === undefined ? `${code} ${t('reading cleared')}` : `${code} ${t('reading')} ${pres}`;
    }
    if (sub === 'move-in') return `${code} ${t('Move in')}`;
    if (sub === 'move-out') return `${code} ${t('Move out')}`;
    if (sub === 'undo-move') return `${code} ${t('Undo move')}`;
    if (sub === 'restore') return `${code} ${t('Restore')}`;
    return method === 'DELETE' ? `${t('Remove unit')}: ${code}` : `${t('Edit unit')}: ${code}`;
  }
  if (path === '/months' && method === 'POST') return t('Start month');
  if (idMatch?.[1] === 'months') {
    const sub = idMatch[3];
    if (sub === 'bills') return t('Water bills');
    if (sub === 'slips-printed') return t('Slips printed');
    return method === 'DELETE' ? t('Remove month') : t('Change dates');
  }
  if (path === '/payments' && method === 'POST') {
    const code = unitCode(b, Number(input.unit_id));
    const amt = typeof input.amount === 'number' ? input.amount : Array.isArray(input.parts) ? sum(input.parts as { amount: number }[], (p) => p.amount) : 0;
    return `${code} ${t('payment')} ${peso(amt)}`;
  }
  if (idMatch?.[1] === 'payments') {
    const p = b.payments.find((x) => x.id === id);
    const code = p ? unitCode(b, p.unit_id) : '';
    return method === 'DELETE' ? `${code} ${t('Delete payment')}`.trim() : `${code} ${t('Edit payment')}`.trim();
  }
  if (path === '/overdue' && method === 'POST') {
    const code = unitCode(b, Number(input.unit_id));
    return `${code} ${t('Older debt')} ${peso(Number(input.amount ?? 0))}`;
  }
  if (idMatch?.[1] === 'overdue') {
    const o = b.overdue.find((x) => x.id === id);
    const code = o ? unitCode(b, o.unit_id) : '';
    return method === 'DELETE' ? `${code} ${t('Remove debt')}`.trim() : `${code} ${t('Edit debt')}`.trim();
  }
  if (path === '/money' || idMatch?.[1] === 'money') {
    const name = String(input.name ?? b.money.find((m) => m.id === id)?.name ?? '');
    return method === 'DELETE' ? t('{name} removed', { name }) : `${name} ${peso(Number(input.amount ?? 0))}`;
  }
  return `${method} ${path}`;
}

/** Applies a BookChange locally to produce an optimistic Book for offline use. */
export function applyLocal(prev: Book, change: BookChange): LocalResult {
  const b = clone(prev);
  const label = describeChange(prev, change);
  const [method, path, raw] = change;
  const input = (raw ?? {}) as Record<string, unknown>;
  const idMatch = path.match(/^\/(properties|units|months|payments|overdue|money)\/(-?\d+)(?:\/(.+))?$/);
  const id = idMatch ? Number(idMatch[2]) : 0;
  let temp: LocalResult['temp'];

  if (path === '/settings' && method === 'PUT') {
    b.water_provider = String(input.water_provider ?? b.water_provider);
    return { book: b, label };
  }

  // Properties
  if (path === '/properties' && method === 'POST') {
    const nid = nextTempId(b);
    b.properties.push({ id: nid, name: String(input.name ?? '').trim() });
    temp = { kind: 'property', id: nid };
    return { book: b, label, temp };
  }
  if (idMatch?.[1] === 'properties') {
    if (method === 'PUT') {
      const p = b.properties.find((x) => x.id === id);
      if (p) p.name = String(input.name ?? p.name).trim();
    } else if (method === 'DELETE') {
      b.properties = b.properties.filter((x) => x.id !== id);
    }
    return { book: b, label };
  }

  // Units
  if (path === '/units' && method === 'POST') {
    const nid = nextTempId(b);
    const u: Unit = {
      id: nid,
      code: String(input.code ?? '').trim(),
      property_id: Number(input.property_id ?? b.properties[0]?.id ?? 0),
      section: String(input.section ?? '').trim(),
      water: (input.water as Unit['water']) ?? 'billed',
      rent: Number(input.rent ?? 0),
      extra: Number(input.extra ?? 0),
      extra_label: String(input.extra_label ?? ''),
      notes: String(input.notes ?? ''),
      short_stays: Boolean(input.short_stays),
    };
    b.units.push(u);
    let tid: number | null = null;
    if (!u.short_stays && input.moved_in) {
      tid = nextTempId(b);
      b.tenancies.push({
        id: tid,
        unit_id: nid,
        moved_in: String(input.moved_in),
        moved_out: '',
        leaving_on: '',
        deposit: String(input.deposit ?? ''),
        deposit_left: 0,
        last_reading: null,
        last_month_id: null,
      });
    }
    const latest = b.months.at(-1);
    if (latest) {
      const um: UnitMonth = {
        unit_id: nid,
        tenancy_id: tid,
        short_stays: u.short_stays,
        water: u.water,
        rent: u.rent,
        extra: u.extra,
        previous: Number(input.previous ?? 0),
        present: null,
        replaced_usage: 0,
        usage: 0,
        before: 0,
        billed_usage: 0,
        water_charge: emptyCharge(),
        rent_charge: { ...emptyCharge(), due: tid !== null ? round2(u.rent + u.extra) : 0, left: tid !== null ? round2(u.rent + u.extra) : 0 },
      };
      latest.units.push(um);
      recomputeMonth(b, latest);
    }
    temp = { kind: 'unit', id: nid };
    return { book: b, label, temp };
  }

  if (idMatch?.[1] === 'units') {
    const sub = idMatch[3];
    const latest = b.months.at(-1);

    if (!sub && method === 'PUT') {
      const u = b.units.find((x) => x.id === id);
      if (u) {
        if (input.code !== undefined) u.code = String(input.code).trim();
        if (input.property_id !== undefined) u.property_id = Number(input.property_id);
        if (input.section !== undefined) u.section = String(input.section).trim();
        if (input.water !== undefined) u.water = input.water as Unit['water'];
        if (input.rent !== undefined) u.rent = Number(input.rent);
        if (input.extra !== undefined) u.extra = Number(input.extra);
        if (input.extra_label !== undefined) u.extra_label = String(input.extra_label);
        if (input.notes !== undefined) u.notes = String(input.notes);
        if (input.short_stays !== undefined && input.short_stays !== null) u.short_stays = Boolean(input.short_stays);
        const um = latest?.units.find((x) => x.unit_id === id);
        if (um && latest) {
          um.water = u.water;
          um.short_stays = u.short_stays;
          if (input.rent_from !== 'next_month') {
            um.rent = u.rent;
            um.extra = u.extra;
            if (um.tenancy_id !== null) um.rent_charge.due = round2(u.rent + u.extra);
          }
          const ten = um.tenancy_id !== null ? b.tenancies.find((x) => x.id === um.tenancy_id) : undefined;
          if (ten) {
            if (input.moved_in !== undefined) ten.moved_in = String(input.moved_in);
            if (input.deposit !== undefined) ten.deposit = String(input.deposit);
            if (input.leaving_on !== undefined && input.leaving_on !== null) ten.leaving_on = String(input.leaving_on);
          }
          recomputeMonth(b, latest);
        }
      }
      return { book: b, label };
    }

    if (!sub && method === 'DELETE') {
      b.units = b.units.filter((x) => x.id !== id);
      if (latest) {
        latest.units = latest.units.filter((x) => x.unit_id !== id);
        recomputeMonth(b, latest);
      }
      return { book: b, label };
    }

    if (sub === 'reading' && method === 'PUT') {
      const m = input.month_id ? b.months.find((x) => x.id === Number(input.month_id)) : latest;
      const um = m?.units.find((x) => x.unit_id === id);
      if (m && um) {
        if (typeof input.previous === 'number') um.previous = input.previous;
        um.present = typeof input.present === 'number' ? input.present : null;
        if (typeof input.replaced_usage === 'number') um.replaced_usage = input.replaced_usage;
        recomputeMonth(b, m);
      }
      return { book: b, label };
    }

    if (sub === 'move-out' && method === 'POST') {
      const um = latest?.units.find((x) => x.unit_id === id);
      if (latest && um && um.tenancy_id !== null) {
        const oldTid = um.tenancy_id;
        const ten = b.tenancies.find((x) => x.id === oldTid);
        if (ten) {
          ten.moved_out = String(input.date ?? today());
          ten.leaving_on = '';
          ten.last_reading = typeof input.reading === 'number' ? input.reading : null;
          ten.last_month_id = latest.id;
        }
        const addDebt = (kind: 'rent' | 'water', amt: number) => {
          if (!(amt > 0)) return;
          b.overdue.push({
            id: nextTempId(b),
            unit_id: id,
            tenancy_id: oldTid,
            kind,
            month: latest.name,
            amount: amt,
            left: amt,
            note: '',
            due_by: '',
          });
        };
        addDebt('rent', Number(input.rent_owed ?? 0));
        addDebt('water', Number(input.water_owed ?? 0));
        um.tenancy_id = null;
        um.rent_charge = emptyCharge();
        um.water_charge = emptyCharge();
        recomputeMonth(b, latest);
      }
      return { book: b, label };
    }

    if (sub === 'move-in' && method === 'POST') {
      const um = latest?.units.find((x) => x.unit_id === id);
      const u = b.units.find((x) => x.id === id);
      if (latest && um && u) {
        const tid = nextTempId(b);
        const dep = String(input.deposit ?? '');
        const depNum = Number(dep.replace(/[₱,\s]/g, ''));
        const ten: Tenancy = {
          id: tid,
          unit_id: id,
          moved_in: String(input.date ?? today()),
          moved_out: '',
          leaving_on: '',
          deposit: dep,
          deposit_left: Number.isFinite(depNum) && depNum > 0 ? depNum : 0,
          last_reading: null,
          last_month_id: null,
        };
        b.tenancies.push(ten);
        if (typeof input.rent === 'number') u.rent = input.rent;
        if (typeof input.extra === 'number') u.extra = input.extra;
        if (input.extra_label !== undefined) u.extra_label = String(input.extra_label);
        um.tenancy_id = tid;
        um.rent = u.rent;
        um.extra = u.extra;
        if (typeof input.reading === 'number' && um.water !== 'own') {
          um.before = Math.max(0, round2(input.reading - um.previous + um.replaced_usage));
        }
        const firstRent = typeof input.first_rent === 'number' ? input.first_rent : round2(u.rent + u.extra);
        um.rent_charge = { ...emptyCharge(), due: firstRent, left: firstRent };
        recomputeMonth(b, latest);
      }
      return { book: b, label };
    }

    if (sub === 'undo-move' && method === 'POST') {
      const um = latest?.units.find((x) => x.unit_id === id);
      if (latest && um) {
        if (um.tenancy_id === null) {
          const prevTen = [...b.tenancies].reverse().find((x) => x.unit_id === id && x.moved_out);
          if (prevTen) {
            prevTen.moved_out = '';
            prevTen.last_reading = null;
            prevTen.last_month_id = null;
            um.tenancy_id = prevTen.id;
            um.rent_charge.due = round2(um.rent + um.extra);
            recomputeMonth(b, latest);
          }
        } else {
          b.tenancies = b.tenancies.filter((x) => x.id !== um.tenancy_id);
          um.tenancy_id = null;
          um.rent_charge = emptyCharge();
          um.water_charge = emptyCharge();
          recomputeMonth(b, latest);
        }
      }
      return { book: b, label };
    }

    return { book: b, label };
  }

  // Months
  if (path === '/months' && method === 'POST') {
    const mid = nextTempId(b);
    const prevM = b.months.at(-1);
    const startsOn = String(input.starts_on ?? '');
    const endsOn = String(input.ends_on ?? '');
    const cutOffOn = String(input.cut_off_on ?? '');
    const newMonth: Month = {
      id: mid,
      label: monthLabelOf(startsOn, endsOn),
      name: monthNameOf(endsOn),
      starts_on: startsOn,
      ends_on: endsOn,
      cut_off_on: cutOffOn,
      slips_printed: false,
      bills: (prevM?.bills ?? [{ name: 'Main', usage: 0, amount: 0 }]).map((x) => ({ name: x.name, usage: 0, amount: 0 })),
      units: b.units.map((u) => {
        const old = prevM?.units.find((x) => x.unit_id === u.id);
        const tid = old?.tenancy_id ?? null;
        return {
          unit_id: u.id,
          tenancy_id: tid,
          short_stays: u.short_stays,
          water: u.water,
          rent: u.rent,
          extra: u.extra,
          previous: old ? (old.present ?? old.previous) : 0,
          present: null,
          replaced_usage: 0,
          usage: 0,
          before: 0,
          billed_usage: 0,
          water_charge: emptyCharge(),
          rent_charge: { ...emptyCharge(), due: tid !== null ? round2(u.rent + u.extra) : 0, left: tid !== null ? round2(u.rent + u.extra) : 0 },
        };
      }),
      total_bill: 0,
      usage: 0,
      rate: 0,
    };
    b.months.push(newMonth);
    temp = { kind: 'month', id: mid };
    return { book: b, label, temp };
  }

  if (idMatch?.[1] === 'months') {
    const sub = idMatch[3];
    const m = b.months.find((x) => x.id === id);
    if (!sub && method === 'PUT' && m) {
      m.starts_on = String(input.starts_on ?? m.starts_on);
      m.ends_on = String(input.ends_on ?? m.ends_on);
      m.cut_off_on = String(input.cut_off_on ?? m.cut_off_on);
      m.label = monthLabelOf(m.starts_on, m.ends_on);
      m.name = monthNameOf(m.ends_on);
    } else if (!sub && method === 'DELETE') {
      b.months = b.months.filter((x) => x.id !== id);
    } else if (sub === 'bills' && method === 'PUT' && m && Array.isArray(input.bills)) {
      m.bills = (input.bills as { name: string; usage?: number; amount?: number }[]).map((x) => ({
        name: x.name,
        usage: Number(x.usage ?? 0),
        amount: Number(x.amount ?? 0),
      }));
      recomputeMonth(b, m);
    } else if (sub === 'slips-printed' && method === 'POST' && m) {
      m.slips_printed = true;
    }
    return { book: b, label };
  }

  // Overdue
  if (path === '/overdue' && method === 'POST') {
    const oid = nextTempId(b);
    const uid = Number(input.unit_id);
    const latest = b.months.at(-1);
    const um = latest?.units.find((x) => x.unit_id === uid);
    const amt = Number(input.amount ?? 0);
    const item: OverdueItem = {
      id: oid,
      unit_id: uid,
      tenancy_id: um?.tenancy_id ?? null,
      kind: (input.kind as 'rent' | 'water') ?? 'rent',
      month: String(input.month ?? ''),
      amount: amt,
      left: amt,
      note: String(input.note ?? ''),
      due_by: '',
    };
    b.overdue.push(item);
    temp = { kind: 'overdue', id: oid };
    return { book: b, label, temp };
  }

  if (idMatch?.[1] === 'overdue') {
    if (method === 'PUT') {
      const o = b.overdue.find((x) => x.id === id);
      if (o) {
        if (input.kind) o.kind = input.kind as 'rent' | 'water';
        if (input.month !== undefined) o.month = String(input.month);
        if (typeof input.amount === 'number') {
          const paid = round2(o.amount - o.left);
          o.amount = round2(paid + input.amount);
          o.left = input.amount;
        }
        if (input.note !== undefined) o.note = String(input.note);
      }
    } else if (method === 'DELETE') {
      b.overdue = b.overdue.filter((x) => x.id !== id);
    }
    return { book: b, label };
  }

  // Payments
  if (path === '/payments' && method === 'POST') {
    if (input.next && typeof input.next === 'object') {
      const started = applyLocal(b, ['POST', '/months', input.next]);
      b.months = started.book.months;
    }
    const latest = b.months.at(-1);
    if (!latest) return { book: b, label };
    const uid = Number(input.unit_id);
    const um = latest.units.find((x) => x.unit_id === uid);
    const paidOn = String(input.paid_on ?? today());
    const note = String(input.note ?? '');
    const firstId = nextTempId(b);
    let nextId = firstId;
    const isStay =
      Boolean(um?.short_stays) &&
      input.overdue_id === undefined &&
      !(Array.isArray(input.items) && (input.items as { overdue_id?: number | null }[]).some((x) => x.overdue_id !== null && x.overdue_id !== undefined));
    const targetMonth = isStay ? ensureStayMonth(b, uid, paidOn) : latest;

    const addPart = (kind: Payment['kind'], amount: number, overdueId: number | null, paidWith: number | null) => {
      if (!(amount > 0)) return;
      const o = overdueId !== null ? b.overdue.find((x) => x.id === overdueId) : undefined;
      const pid = nextId--;
      b.payments.push({
        id: pid,
        unit_id: uid,
        month_id: targetMonth.id,
        tenancy_id: um?.tenancy_id ?? null,
        overdue_id: overdueId,
        overdue_month: o?.month ?? '',
        kind,
        amount: round2(amount),
        paid_on: paidOn,
        note,
        paid_with: paidWith,
      });
      if (o) {
        o.left = remaining(o.left, amount);
        if (o.left === 0) b.overdue = b.overdue.filter((x) => x.id !== o.id);
      }
      if (kind === 'deposit' && um?.tenancy_id !== null) {
        const ten = b.tenancies.find((x) => x.id === um?.tenancy_id);
        if (ten) ten.deposit_left = remaining(ten.deposit_left, amount);
      }
    };

    if (Array.isArray(input.parts) && input.parts.length) {
      const parts = input.parts as { kind: Payment['kind']; amount: number; overdue_id?: number | null }[];
      parts.forEach((p) => addPart(p.kind, Number(p.amount), p.overdue_id ?? null, parts.length > 1 ? firstId : null));
    } else if (Array.isArray(input.items) && input.items.length) {
      let rest = Number(input.amount ?? 0);
      const items = input.items as { kind: Payment['kind']; overdue_id?: number | null }[];
      const multi = items.length > 1;
      for (let i = 0; i < items.length && rest > 0; i++) {
        const it = items[i];
        const last = i === items.length - 1;
        let cap = rest;
        if (!last) {
          if (it.overdue_id) cap = b.overdue.find((x) => x.id === it.overdue_id)?.left ?? rest;
          else if (it.kind === 'rent' && um) cap = um.rent_charge.left || rest;
          else if (it.kind === 'water' && um) cap = um.water_charge.left || rest;
          else if (it.kind === 'deposit' && um?.tenancy_id) cap = b.tenancies.find((x) => x.id === um.tenancy_id)?.deposit_left || rest;
        }
        const take = Math.min(rest, cap);
        addPart(it.kind, take, it.overdue_id ?? null, multi ? firstId : null);
        rest = round2(rest - take);
      }
    } else {
      addPart((input.kind as Payment['kind']) ?? 'rent', Number(input.amount ?? 0), typeof input.overdue_id === 'number' ? input.overdue_id : null, null);
    }

    recomputeMonth(b, targetMonth);
    if (targetMonth !== latest) recomputeMonth(b, latest);
    temp = { kind: 'payment', id: firstId };
    return { book: b, label, temp };
  }

  if (idMatch?.[1] === 'payments') {
    const target = b.payments.find((x) => x.id === id);
    if (target) {
      const groupId = target.paid_with ?? target.id;
      const group = b.payments.filter((x) => (x.paid_with ?? x.id) === groupId);
      const m = b.months.find((x) => x.id === target.month_id);
      if (method === 'DELETE') {
        b.payments = b.payments.filter((x) => (x.paid_with ?? x.id) !== groupId);
        if (m) recomputeMonth(b, m);
      } else if (method === 'PUT') {
        const affected = new Set<Month>();
        if (m) affected.add(m);
        for (const p of group) {
          const prevPaidOn = p.paid_on;
          if (typeof input.paid_on === 'string') p.paid_on = input.paid_on;
          if (typeof input.note === 'string') p.note = input.note;
          const pm = b.months.find((x) => x.id === p.month_id);
          if (p.tenancy_id === null && p.overdue_id === null && p.paid_on !== prevPaidOn && pm?.units.find((x) => x.unit_id === p.unit_id)?.short_stays) {
            const nextM = ensureStayMonth(b, p.unit_id, p.paid_on);
            p.month_id = nextM.id;
            affected.add(nextM);
          }
        }
        if (typeof input.amount === 'number' && group.length === 1) {
          group[0].amount = input.amount;
        }
        for (const am of affected) recomputeMonth(b, am);
      }
    }
    return { book: b, label };
  }

  // Income and expenses typed in by hand.
  if (path === '/money' || idMatch?.[1] === 'money') {
    const at = b.money.findIndex((m) => m.id === id);
    if (method === 'DELETE') {
      b.money = b.money.filter((m) => m.id !== id);
      return { book: b, label };
    }
    const item: MoneyItem = {
      id: nextTempId(b),
      kind: input.kind === 'expense' ? 'expense' : 'income',
      name: String(input.name ?? '').trim(),
      amount: round2(Number(input.amount ?? 0)),
      on: String(input.on ?? today()),
      monthly: Boolean(input.monthly),
      last_month: input.monthly ? String(input.last_month ?? '') : '',
      note: String(input.note ?? '').trim(),
    };
    const old = b.money[at];
    const from = String(input.from ?? '');
    if (method === 'PUT' && old && !(old.monthly && from > old.on.slice(0, 7))) {
      b.money[at] = { ...item, id };
      return { book: b, label };
    }
    if (old) {
      // The months before the change stay as they were.
      old.last_month = addMonth(`${from}-01`, -1).slice(0, 7);
      if (item.on.slice(0, 7) !== from) item.on = inMonth(item.on, from);
    }
    b.money.push(item);
    return { book: b, label, temp: { kind: 'money', id: item.id } };
  }

  return { book: b, label };
}

/** Finds the real server-assigned ID of a newly created item by diffing before vs after Book. */
export function findCreatedId(kind: TempKind, before: Book, after: Book): number | null {
  const pick = (b: Book): number[] => {
    switch (kind) {
      case 'property':
        return b.properties.map((x) => x.id);
      case 'unit':
        return b.units.map((x) => x.id);
      case 'month':
        return b.months.map((x) => x.id);
      case 'payment':
        return b.payments.map((x) => x.id);
      case 'overdue':
        return b.overdue.map((x) => x.id);
      case 'money':
        return b.money.map((x) => x.id);
    }
  };
  const oldIds = new Set(pick(before));
  const added = pick(after).filter((id) => !oldIds.has(id));
  return added.length ? Math.min(...added) : null;
}
