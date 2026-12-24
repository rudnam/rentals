import { useState } from 'react';
import {
  datesLabel,
  depositText,
  hasMeter,
  isBilled,
  isCurrent,
  isLow,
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
import { EditPaymentDialog, MeterDialog, MoveInDialog, MoveOutDialog, OverdueDialog, PaymentDialog, undoPayment, UnitDialog } from './dialogs';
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
    tenancy?.moved_in && `Tenant since ${shortDate(tenancy.moved_in, true)}`,
    tenancy?.deposit && depositText(tenancy.deposit),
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
            Edit
          </button>
        )}
        <button type="button" className="round" aria-label="Previous unit" onClick={() => step(-1)}>
          <Icon name="back" />
        </button>
        <button type="button" className="round" aria-label="Next unit" onClick={() => step(1)}>
          <Icon name="next" />
        </button>
        <button type="button" className="round" aria-label="Close details" onClick={() => open(null)}>
          <Icon name="close" />
        </button>
      </header>
      <div className="facts">
        {facts.map((f) => f && <span key={f}>{f}</span>)}
        {current && !r.vacant && (
          <button type="button" className="text" onClick={() => ask(<MoveOutDialog row={r} tenancy={tenancy} />)}>
            Move tenant out
          </button>
        )}
      </div>
      <div key={unit.id} className="arrive">
        {r.vacant ? <VacantPart row={r} /> : <RentPart row={r} />}
        {hasMeter(r) && <WaterPart row={r} />}
        <OverduePart row={r} />
        <MonthByMonth row={r} />
      </div>
    </div>
  );
}

function WaterPart({ row: r }: { row: Row }) {
  const { current, tap, ask } = useDesk();
  const { um, unit } = r;
  const set = (change: { previous?: number; present?: number | null }) =>
    tap((book) => {
      const now = book.months.at(-1)!.units.find((u) => u.unit_id === unit.id)!;
      return ['PUT', `/units/${unit.id}/reading`, { previous: now.previous, present: now.present, replaced_usage: now.replaced_usage, ...change }];
    });
  return (
    <section className="part">
      <h3>Water</h3>
      <div className="readings">
        <label>
          Previous
          <NumberInput value={um.previous} disabled={!current} onSave={(n) => set({ previous: n! })} />
        </label>
        <label>
          Present
          <NumberInput value={um.present} clearable disabled={!current} onSave={(present) => set({ present })} />
        </label>
      </div>
      {isLow(um) && current && (
        <button type="button" className="text warn" onClick={() => ask(<MeterDialog row={r} />)}>
          Lower than the previous reading
        </button>
      )}
      <div className="line">
        <span>
          {um.billed_usage || um.usage} cu.m{um.before > 0 && !r.vacant && ' since move-in'}
        </span>
        {isBilled(r) ? <b>{peso(um.water_charge.due, true)}</b> : <b className="muted">Not billed</b>}
        <RecordButton row={r} kind="water" />
      </div>
      <Paid row={r} kind="water" />
      <LastBill row={r} />
    </section>
  );
}

/** Last month's water, paid during this month. */
function LastBill({ row: r }: { row: Row }) {
  const { book, month, current, ask } = useDesk();
  const last = current && !r.vacant ? book.months.at(-2) : undefined;
  if (!last) return null;
  const paid = book.payments.filter(
    (p) => p.unit_id === r.unit.id && p.month_id === month.id && p.kind === 'water' && p.overdue_month === last.name && p.tenancy_id === r.um.tenancy_id,
  );
  if (!r.due.length && !paid.length) return null;
  return (
    <div className="last-bill">
      <h4>
        {last.name} bill
        {r.due.length > 0 && <span>pay by {shortDate(r.due[0].due_by)}</span>}
      </h4>
      <ul>
        {r.due.map((o) => (
          <OverdueLine key={o.id} row={r} item={o} />
        ))}
      </ul>
      {paid.map((p) => (
        <PaidLine key={p.id} payment={p} onChange={() => ask(<EditPaymentDialog payment={p} code={r.unit.code} />)} />
      ))}
    </div>
  );
}

function RentPart({ row: r }: { row: Row }) {
  const { book, current, ask } = useDesk();
  const next = current ? nextMonth(book) : undefined;
  const { um, unit } = r;
  const { due } = um.rent_charge;
  const full = um.rent + um.extra;
  return (
    <section className="part">
      <h3>Rent</h3>
      <div className="line">
        <span>
          {due !== full ? 'First month' : um.extra ? `${peso(um.rent)} + ${peso(um.extra)} ${(unit.extra_label || 'extra').toLowerCase()}` : 'A month'}
        </span>
        <b>{peso(due)}</b>
        <RecordButton row={r} kind="rent" />
      </div>
      <Paid row={r} kind="rent" />
      {next && !um.rent_charge.left && full > 0 && (
        <button type="button" className="btn full" onClick={() => ask(<PaymentDialog unitId={unit.id} owingKey="next" />)}>
          Record rent for {datesLabel(next)}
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
    <button type="button" className="btn" aria-label={`Record ${kind} payment`} onClick={() => ask(<PaymentDialog unitId={r.unit.id} owingKey={kind} />)}>
      Record payment
    </button>
  );
}

function PaidLine({ payment: p, onChange }: { payment: Payment; onChange?: () => void }) {
  return (
    <p className="paid">
      <Icon name="check" />
      Paid {peso(p.amount)} on {shortDate(p.paid_on)}
      {onChange && (
        <button type="button" className="text" aria-label={`Change this ${p.kind} payment`} onClick={onChange}>
          Change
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
  const over = c.paid - c.due;
  return (
    <>
      {list.map((p) => (
        <PaidLine key={p.id} payment={p} onChange={current ? () => ask(<EditPaymentDialog payment={p} code={r.unit.code} />) : undefined} />
      ))}
      {list.length > 0 && c.left > 0 && <p className="muted">{peso(c.left)} left</p>}
      {list.length > 0 && over >= 1 && <p className="muted">{peso(over)} over</p>}
      {!current && c.due > 0 && c.left === 0 && c.paid < c.due - 1 && (
        <p className="paid">
          <Icon name="check" />
          Settled later{c.paid_on && `, ${shortDate(c.paid_on)}`}
        </p>
      )}
      {!current && c.left > 0 && !list.length && <p className="due">Not paid</p>}
    </>
  );
}

function VacantPart({ row: r }: { row: Row }) {
  const { book, current, ask } = useDesk();
  const last = book.tenancies.findLast((t) => t.unit_id === r.unit.id && t.moved_out);
  return (
    <section className="part">
      <h3>Vacant{last && ` since ${shortDate(last.moved_out)}`}</h3>
      {current && (
        <button type="button" className="btn main full" onClick={() => ask(<MoveInDialog row={r} />)}>
          Move in a tenant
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
            Owed from before {now.length > 0 && <b className="due">{peso(sum(now, (o) => o.left))}</b>}
          </h3>
          {now.length ? list(now) : <p className="muted">Nothing. Unpaid months move here by themselves.</p>}
          {current && (
            <button type="button" className="btn quiet add" onClick={() => ask(<OverdueDialog row={r} />)}>
              <Icon name="plus" />
              Add an older debt
            </button>
          )}
        </>
      )}
      {[...before].map(([id, items]) => (
        <div key={id} className="former">
          <h3>
            Previous tenant, left {shortDate(book.tenancies.find((t) => t.id === id)?.moved_out ?? '')}{' '}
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
  const what = `${o.kind} for ${o.month}`;
  const text = (
    <>
      <span className={`kind ${o.kind}`}>{o.kind === 'rent' ? 'Rent' : 'Water'}</span>
      <strong>{o.month}</strong>
      {o.note && <small>{o.note}</small>}
    </>
  );
  async function pay() {
    setBusy(true);
    const payment = { unit_id: o.unit_id, overdue_id: o.id, amount: o.left, paid_on: today() };
    await tap(['POST', '/payments', payment], `${row.unit.code} ${what} marked paid`, undoPayment);
    setBusy(false);
  }
  return (
    <li className={busy ? 'overdue-item done' : 'overdue-item'}>
      {current ? (
        <button type="button" className="what" aria-label={`Edit ${what}`} onClick={() => ask(<OverdueDialog row={row} item={o} />)}>
          {text}
        </button>
      ) : (
        <div className="what">{text}</div>
      )}
      <span>{peso(o.left)}</span>
      {current && (
        <button type="button" className="btn" aria-label={`Mark ${what} paid`} disabled={busy} onClick={pay}>
          {busy ? 'Paid' : 'Mark paid'}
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
      <h3>Month by month</h3>
      <table>
        <thead>
          <tr>
            <th>Bill</th>
            {hasMeter(r) && <th>cu.m</th>}
            {water && <th>Water paid</th>}
            <th>Rent paid</th>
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
  if (r.vacant) return c.paid_on ? <>{shortDate(c.paid_on)}</> : <span className="muted">Vacant</span>;
  if (!c.due && !c.paid) return <span className="muted">None</span>;
  if (c.left) return <span className="due">{c.paid ? 'Part paid' : 'Unpaid'}</span>;
  return <>{shortDate(c.paid_on) || 'Paid'}</>;
}
