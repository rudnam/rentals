import { useState } from 'react';
import { t } from '../../i18n';
import {
  datesLabel,
  depositText,
  hasMeter,
  isBilled,
  isCurrent,
  odd,
  kindName,
  monthShort,
  nextMonth,
  peso,
  rowsOf,
  shortDate,
  sum,
  today,
  type Kind,
  type OverdueItem,
  type Payment,
  type Row,
} from './book';
import { useDesk } from './desk';
import { EditPaymentDialog, HighReadingDialog, MeterDialog, MoveInDialog, MoveOutDialog, OverdueDialog, PaymentDialog, undoPayment, UnitDialog } from './dialogs';
import { Icon, NumberInput } from './ui';
import { useListed } from './Units';

/** Everything about one unit, beside the list, or over it on a phone. */
export function UnitPane({ row: r }: { row: Row }) {
  const { book, rows, current, open, ask } = useDesk();
  const listed = useListed();
  const { unit } = r;
  const tenancy = book.tenancies.find((t) => t.id === r.um.tenancy_id);
  const property = book.properties.find((p) => p.id === unit.property_id)?.name;
  const facts = [
    tenancy?.moved_in && t('Tenant since {date}', { date: shortDate(tenancy.moved_in, true) }),
    tenancy?.deposit && depositText(tenancy),
    unit.notes,
    [property, unit.section].filter(Boolean).join(', '),
  ];
  function step(by: number) {
    const list = listed.includes(r) ? listed : rows;
    open(list[(list.indexOf(r) + by + list.length) % list.length].unit.id);
  }
  return (
    <div className="pane-body">
      <header>
        <h2>{unit.code}</h2>
        {current && (
          <button type="button" className="btn quiet" onClick={() => ask(<UnitDialog row={r} />)}>
            {t('Edit')}
          </button>
        )}
        <button type="button" className="round" aria-label={t('Previous unit')} onClick={() => step(-1)}>
          <Icon name="back" />
        </button>
        <button type="button" className="round" aria-label={t('Next unit')} onClick={() => step(1)}>
          <Icon name="next" />
        </button>
        <button type="button" className="round" aria-label={t('Close details')} onClick={() => open(null)}>
          <Icon name="close" />
        </button>
      </header>
      <div className="facts">
        {facts.map((f) => f && <span key={f}>{f}</span>)}
      </div>
      <div key={unit.id} className="arrive">
        {r.vacant ? <VacantPart row={r} /> : <RentPart row={r} />}
        {hasMeter(r) && <WaterPart row={r} />}
        <OverduePart row={r} />
        <MonthByMonth row={r} />
        {current && !r.vacant && (
          <button type="button" className="btn full move-out" onClick={() => ask(<MoveOutDialog row={r} tenancy={tenancy} />)}>
            {t('Move tenant out')}
          </button>
        )}
      </div>
    </div>
  );
}

function WaterPart({ row: r }: { row: Row }) {
  const { book, month, waterOpen, save, ask } = useDesk();
  const { um, unit } = r;
  const strange = waterOpen ? odd(book, month, um) : undefined;
  const set = (change: { previous?: number; present?: number | null }) =>
    save((book) => {
      const now = book.months.find((m) => m.id === month.id)!.units.find((u) => u.unit_id === unit.id)!;
      return ['PUT', `/units/${unit.id}/reading`, { previous: now.previous, present: now.present, replaced_usage: now.replaced_usage, month_id: month.id, ...change }];
    });
  return (
    <section className="part">
      <h3>{t('Water')}</h3>
      <div className="readings">
        <label>
          {t('Present')}
          <NumberInput field={`${month.id} ${unit.id} present`} value={um.present} clearable disabled={!waterOpen} onSave={(present) => set({ present })} />
        </label>
        <label>
          {t('Previous')}
          <NumberInput field={`${month.id} ${unit.id} previous`} value={um.previous} disabled={!waterOpen} onSave={(n) => set({ previous: n! })} />
        </label>
      </div>
      {strange && (
        <button type="button" className="text warn" onClick={() => ask(strange === 'low' ? <MeterDialog row={r} /> : <HighReadingDialog row={r} />)}>
          {strange === 'low' ? t('Lower than the previous reading') : t('Much higher than last month')}
        </button>
      )}
      <div className="line">
        <span>
          {um.present === null ? t('Not read yet') : um.before > 0 && !r.vacant ? `${um.billed_usage} ${t('cu.m since move-in')}` : `${um.usage} ${t('cu.m')}`}
        </span>
        {!isBilled(r) ? <b className="muted">{t('Not billed')}</b> : um.present === null || !month.rate ? <span className="muted">{t('No bill yet')}</span> : <b>{peso(um.water_charge.due, true)}</b>}
        <RecordButton row={r} kind="water" />
      </div>
      <Paid row={r} kind="water" />
      <LastBill row={r} />
    </section>
  );
}

/** Earlier bills not late yet, and last month's once it's paid during this month. */
function LastBill({ row: r }: { row: Row }) {
  const { book, month, current, ask } = useDesk();
  const last = current && !r.vacant ? book.months.at(-2) : undefined;
  if (!last) return null;
  const paidFor = (name: string) =>
    book.payments.filter((p) => p.unit_id === r.unit.id && p.month_id === month.id && p.kind === 'water' && p.overdue_month === name && p.tenancy_id === r.um.tenancy_id);
  const names = new Set([...r.due.map((o) => o.month), ...(paidFor(last.name).length ? [last.name] : [])]);
  return [...names].map((name) => {
    const due = r.due.filter((o) => o.month === name);
    return (
      <div key={name} className="last-bill">
        <h4>
          {t('{month} bill', { month: name })}
          {due.length > 0 && <span>{t('pay by {date}', { date: shortDate(due[0].due_by) })}</span>}
        </h4>
        <ul>
          {due.map((o) => (
            <OverdueLine key={o.id} row={r} item={o} />
          ))}
        </ul>
        {paidFor(name).map((p) => (
          <PaidLine key={p.id} payment={p} onChange={() => ask(<EditPaymentDialog payment={p} code={r.unit.code} />)} />
        ))}
      </div>
    );
  });
}

function RentPart({ row: r }: { row: Row }) {
  const { book, month, current, ask } = useDesk();
  const next = current ? nextMonth(book) : undefined;
  const { um, unit } = r;
  const { due } = um.rent_charge;
  const full = um.rent + um.extra;
  return (
    <section className="part">
      <h3>{t('Rent')}</h3>
      <div className="line">
        <span>
          {due !== full ? t('First month') : um.extra ? `${peso(um.rent)} + ${peso(um.extra)} ${(unit.extra_label || t('extra')).toLowerCase()}` : t('A month')}
        </span>
        <b>{peso(due)}</b>
        <RecordButton row={r} kind="rent" />
      </div>
      <Paid row={r} kind="rent" />
      {book.payments
        .filter((p) => p.kind === 'deposit' && p.tenancy_id === um.tenancy_id && p.month_id === month.id)
        .map((p) => (
          <div key={p.id}>
            <h4>{kindName(p.kind)}</h4>
            <PaidLine payment={p} onChange={() => ask(<EditPaymentDialog payment={p} code={unit.code} />)} />
          </div>
        ))}
      {next && !um.rent_charge.left && full > 0 && (
        <button type="button" className="btn full" onClick={() => ask(<PaymentDialog unitId={unit.id} owingKey="next" />)}>
          {t('Record rent for {dates}', { dates: datesLabel(next) })}
        </button>
      )}
    </section>
  );
}

function RecordButton({ row: r, kind }: { row: Row; kind: Kind }) {
  const { current, ask } = useDesk();
  const { left } = kind === 'rent' ? r.um.rent_charge : r.um.water_charge;
  if (!current || !left) return null;
  return (
    <button type="button" className="btn" aria-label={kind === 'rent' ? t('Record rent payment') : t('Record water payment')} onClick={() => ask(<PaymentDialog unitId={r.unit.id} owingKey={kind} />)}>
      {t('Record payment')}
    </button>
  );
}

function PaidLine({ payment: p, onChange }: { payment: Payment; onChange?: () => void }) {
  return (
    <p className="paid">
      <Icon name="check" />
      <span>
        {t('Paid {amount} on {date}', { amount: peso(p.amount), date: shortDate(p.paid_on) })}
        {p.note && <small>{p.note}</small>}
      </span>
      {onChange && (
        <button type="button" className="text" aria-label={p.kind === 'water' ? t('Change this water payment') : t('Change this rent payment')} onClick={onChange}>
          {t('Change')}
        </button>
      )}
    </p>
  );
}

/** The month's payments, and what they leave. */
function Paid({ row: r, kind }: { row: Row; kind: Kind }) {
  const { book, month, current, ask } = useDesk();
  const c = kind === 'rent' ? r.um.rent_charge : r.um.water_charge;
  const list = book.payments.filter(
    (p) => p.unit_id === r.unit.id && p.month_id === month.id && p.kind === kind && p.overdue_id === null && p.tenancy_id === r.um.tenancy_id,
  );
  const over = c.paid + c.credit - c.due;
  return (
    <>
      {c.credit > 0 && (
        <p className="paid">
          <Icon name="check" />
          {t('{amount} was already paid ahead', { amount: peso(c.credit) })}
        </p>
      )}
      {list.map((p) => (
        <PaidLine key={p.id} payment={p} onChange={() => ask(<EditPaymentDialog payment={p} code={r.unit.code} />)} />
      ))}
      {(list.length > 0 || c.credit > 0) && c.left > 0 && <p className="muted">{t('{amount} left', { amount: peso(c.left) })}</p>}
      {over >= 1 && c.due > 0 && <p className="muted">{t('{amount} extra, for the next month', { amount: peso(over) })}</p>}
      {!current && c.due > 0 && c.left === 0 && c.paid + c.credit < c.due - 1 && (
        <p className="paid">
          <Icon name="check" />
          {t('Settled later')}{c.paid_on && `, ${shortDate(c.paid_on)}`}
        </p>
      )}
      {!current && c.left > 0 && !list.length && <p className="due">{t('Not paid')}</p>}
    </>
  );
}

function VacantPart({ row: r }: { row: Row }) {
  const { book, current, ask } = useDesk();
  const last = book.tenancies.findLast((t) => t.unit_id === r.unit.id && t.moved_out);
  return (
    <section className="part">
      <h3>{last ? t('Vacant since {date}', { date: shortDate(last.moved_out) }) : t('Vacant')}</h3>
      {current && (
        <button type="button" className="btn main full" onClick={() => ask(<MoveInDialog row={r} />)}>
          {t('Move in a tenant')}
        </button>
      )}
    </section>
  );
}

function OverduePart({ row: r }: { row: Row }) {
  const { book, current, ask } = useDesk();
  const now = r.overdue.filter((o) => isCurrent(r, o));
  const before = new Map<number | null, OverdueItem[]>();
  for (const o of r.overdue) if (!isCurrent(r, o)) before.set(o.tenancy_id, [...(before.get(o.tenancy_id) ?? []), o]);
  if (r.vacant && !before.size) return null;
  const list = (items: OverdueItem[]) => (
    <ul>
      {items.map((o) => (
        <OverdueLine key={o.id} row={r} item={o} />
      ))}
    </ul>
  );
  return (
    <section className="part">
      {!r.vacant && (
        <>
          <h3>
            {t('Owed from before')} {now.length > 0 && <b className="due">{peso(sum(now, (o) => o.left))}</b>}
          </h3>
          {now.length ? list(now) : <p className="muted">{t('Nothing')}</p>}
          {current && (
            <button type="button" className="btn quiet add" onClick={() => ask(<OverdueDialog row={r} />)}>
              <Icon name="plus" />
              {t('Add an older debt')}
            </button>
          )}
        </>
      )}
      {[...before].map(([id, items]) => (
        <div key={id} className="former">
          <h3>
            {t('Previous tenant, left {date}', { date: shortDate(book.tenancies.find((x) => x.id === id)?.moved_out ?? '') })}{' '}
            <b className="due">{peso(sum(items, (o) => o.left))}</b>
          </h3>
          {list(items)}
        </div>
      ))}
    </section>
  );
}

function OverdueLine({ row, item: o }: { row: Row; item: OverdueItem }) {
  const { current, ask, tap } = useDesk();
  const [busy, setBusy] = useState(false);
  const what = t('{kind} for {month}', { kind: kindName(o.kind).toLowerCase(), month: o.month });
  const text = (
    <>
      <span className={`kind ${o.kind}`}>{kindName(o.kind)}</span>
      <strong>{o.month}</strong>
      {o.note && <small>{o.note}</small>}
    </>
  );
  async function pay() {
    setBusy(true);
    const payment = { unit_id: o.unit_id, overdue_id: o.id, amount: o.left, paid_on: today() };
    await tap(['POST', '/payments', payment], t('{unit} {what} marked paid', { unit: row.unit.code, what }), undoPayment);
    setBusy(false);
  }
  return (
    <li className={busy ? 'overdue-item done' : 'overdue-item'}>
      {current ? (
        <button type="button" className="what" aria-label={t('Edit {name}', { name: what })} onClick={() => ask(<OverdueDialog row={row} item={o} />)}>
          {text}
        </button>
      ) : (
        <div className="what">{text}</div>
      )}
      <span>{peso(o.left)}</span>
      {current && (
        <button type="button" className="btn" aria-label={t('Mark {what} paid', { what })} disabled={busy} onClick={pay}>
          {busy ? t('Paid') : t('Mark paid')}
        </button>
      )}
    </li>
  );
}

function MonthByMonth({ row: r }: { row: Row }) {
  const { book } = useDesk();
  const months = [...book.months].reverse().flatMap((m) => {
    const row = m.units.some((u) => u.unit_id === r.unit.id) && rowsOf(book, m).find((x) => x.unit.id === r.unit.id);
    return row ? [{ m, um: row.um, row }] : [];
  });
  if (months.length < 2) return null;
  const water = r.um.water === 'billed';
  return (
    <section className="part">
      <h3>{t('Month by month')}</h3>
      <table>
        <thead>
          <tr>
            <th>{t('Bill')}</th>
            {hasMeter(r) && <th>{t('cu.m')}</th>}
            {water && <th>{t('Water paid')}</th>}
            <th>{t('Rent paid')}</th>
          </tr>
        </thead>
        <tbody>
          {months.map(({ m, um, row }) => (
            <tr key={m.id}>
              <td>{monthShort(m)}</td>
              {hasMeter(r) && <td>{um.present === null ? '' : um.usage}</td>}
              {water && (
                <td>
                  <When row={row} kind="water" />
                </td>
              )}
              <td>
                <When row={row} kind="rent" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** The date a month's charge was paid, or why there isn't one. */
export function When({ row: r, kind }: { row: Row; kind: Kind }) {
  const c = kind === 'rent' ? r.um.rent_charge : r.um.water_charge;
  if (r.vacant) return c.paid_on ? <>{shortDate(c.paid_on)}</> : <span className="muted">{t('Vacant')}</span>;
  if (!c.due && !c.paid && !c.credit) return kind === 'water' && r.um.present === null ? null : <span className="muted">{t('None')}</span>;
  if (c.left) return <span className="due">{c.paid + c.credit ? t('Part paid') : t('Unpaid')}</span>;
  return <>{shortDate(c.paid_on) || t('Paid')}</>;
}
