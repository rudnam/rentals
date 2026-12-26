import { t } from '../../i18n';
import {
  chargePayments,
  datesLabel,
  depositText,
  count,
  hasMeter,
  isBilled,
  isCurrent,
  odd,
  kindName,
  monthInYear,
  nextDates,
  nextMonth,
  peso,
  received,
  rowsOf,
  shortDate,
  sum,
  today,
  type Kind,
  type OverdueItem,
  type Payment,
  type Row,
  stayPayments,
} from './book';
import { useDesk } from './desk';
import { HighReadingDialog, MeterDialog, MoveInDialog, MoveOutDialog, OverdueDialog, PaymentDialog, UnitDialog } from './dialogs';
import { PaidCell, PaymentRows } from './Payments';
import { Icon, NumberInput } from './ui';
import { useListed } from './Units';

/** Everything about one unit, beside the list, or over it on a phone. */
export function UnitPane({ row: r }: { row: Row }) {
  const { book, rows, current, open, ask, help } = useDesk();
  const listed = useListed();
  const { unit } = r;
  const tenancy = book.tenancies.find((t) => t.id === r.um.tenancy_id);
  const property = book.properties.find((p) => p.id === unit.property_id)?.name;
  const leaving = tenancy && !tenancy.moved_out && tenancy.leaving_on;
  const facts = [
    tenancy?.moved_in && t('Tenant since {date}', { date: shortDate(tenancy.moved_in, true) }),
    leaving && <span className={leaving < today() ? 'due' : undefined}>{t('Moving out {date}', { date: shortDate(leaving, true) })}</span>,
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
        <button type="button" className="round phone-only" aria-label={t('How to use')} aria-haspopup="dialog" onClick={help}>
          <Icon name="help" />
        </button>
        <button type="button" className="round" aria-label={t('Close details')} onClick={() => open(null)}>
          <Icon name="close" />
        </button>
      </header>
      <div className="facts">
        {facts.map((f, i) => f && <div key={i}>{f}</div>)}
      </div>
      <div key={unit.id} className="arrive">
        {r.vacant ? <VacantPart row={r} /> : r.short ? <StaysPart row={r} /> : <RentPart row={r} />}
        {hasMeter(r) && <WaterPart row={r} />}
        <OverduePart row={r} />
        <PaymentsPart row={r} />
        {current && !r.vacant && !r.short && (
          <button type="button" className="btn full move-out" onClick={() => ask(<MoveOutDialog row={r} tenancy={tenancy} />)}>
            {t('Move tenant out')}
          </button>
        )}
        <MonthByMonth row={r} />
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
      <LastMonth row={r} kind="water" />
    </section>
  );
}

/** What earlier months left that isn't late yet, and last month's once it's paid during this month. */
function LastMonth({ row: r, kind }: { row: Row; kind: 'water' | 'rent' }) {
  const { book, month, current } = useDesk();
  const last = current && !r.vacant ? book.months.at(-2) : undefined;
  if (!last) return null;
  const items = kind === 'rent' ? r.rentDue : r.due;
  const paidFor = (name: string) =>
    book.payments.filter((p) => p.unit_id === r.unit.id && p.month_id === month.id && p.kind === kind && p.overdue_month === name && p.tenancy_id === r.um.tenancy_id);
  const names = new Set([...items.map((o) => o.month), ...(paidFor(last.name).length ? [last.name] : [])]);
  return [...names].map((name) => {
    const due = items.filter((o) => o.month === name);
    return (
      <div key={name} className="last-bill">
        <h4>
          {t(kind === 'rent' ? '{month} rent' : '{month} bill', { month: name })}
          {due.length > 0 && <span>{t('pay by {date}', { date: shortDate(due[0].due_by) })}</span>}
        </h4>
        <ul>
          {due.map((o) => (
            <OverdueLine key={o.id} row={r} item={o} />
          ))}
        </ul>
        {paidFor(name).map((p) => (
          <PaidLine key={p.id} payment={p} />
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
  const rent = unit.rent + unit.extra; // one raised from the next month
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
      {current && rent !== full && (
        <p className="muted">{t('{amount} from {date}', { amount: peso(rent), date: shortDate(nextDates(month).starts_on) })}</p>
      )}
      <Paid row={r} kind="rent" />
      <LastMonth row={r} kind="rent" />
      {next && !r.rentLeft && full > 0 && (
        <button type="button" className="btn full" onClick={() => ask(<PaymentDialog unitId={unit.id} owingKey="next" />)}>
          {t('Record rent for {dates}', { dates: datesLabel(next) })}
        </button>
      )}
    </section>
  );
}

/** The unit's latest payments, or an earlier month's own. */
function PaymentsPart({ row: { unit, um } }: { row: Row }) {
  const { book, month, current, seePayments } = useDesk();
  const own = book.payments.filter((p) => p.unit_id === unit.id);
  const all = received(book, own);
  const its = [...chargePayments(book, month, um, 'rent'), ...chargePayments(book, month, um, 'water')];
  const list = current ? all.slice(0, 4) : received(book, own.filter((p) => p.month_id === month.id || its.includes(p)));
  if (!all.length) return null;
  return (
    <section className="part">
      <div className="title-row">
        <h3>{t('Payments')}</h3>
        {all.length > list.length && (
          <button type="button" className="text" onClick={() => seePayments(unit.code)}>
            {t('All payments')}
          </button>
        )}
      </div>
      <PaymentRows list={list} brief />
      {!list.length && <p className="muted">{t('None')}</p>}
    </section>
  );
}

/** What short stays brought in this month. */
function StaysPart({ row: r }: { row: Row }) {
  const { book, month, current, ask } = useDesk();
  const { unit, um } = r;
  const list = stayPayments(book, month, unit.id);
  return (
    <section className="part">
      <h3>{t('Received this month')}</h3>
      <div className="line">
        <span>{count(list.length, 'payment')}</span>
        <b>{peso(um.rent_charge.paid)}</b>
        {current && (
          <button type="button" className="btn" onClick={() => ask(<PaymentDialog unitId={unit.id} />)}>
            {t('Add payment')}
          </button>
        )}
      </div>
    </section>
  );
}

function RecordButton({ row: r, kind }: { row: Row; kind: Kind }) {
  const { book, month, current, ask } = useDesk();
  const { left } = kind === 'rent' ? r.um.rent_charge : r.um.water_charge;
  // What an earlier month left is a debt now, while the unit is still there to pay it.
  const debt = !current && book.months.at(-1)!.units.some((u) => u.unit_id === r.unit.id)
    ? book.overdue.find((o) => o.unit_id === r.unit.id && o.kind === kind && o.month === month.name && o.tenancy_id === r.um.tenancy_id)
    : undefined;
  if (!left || !(current || debt)) return null;
  return (
    <button type="button" className="btn" aria-label={kind === 'rent' ? t('Record rent payment') : t('Record water payment')} onClick={() => ask(<PaymentDialog unitId={r.unit.id} owingKey={debt ? String(debt.id) : kind} />)}>
      {t('Record payment')}
    </button>
  );
}

function PaidLine({ payment: p }: { payment: Payment }) {
  return (
    <p className="paid">
      <Icon name="check" />
      {t('Paid {amount} on {date}', { amount: peso(p.amount), date: shortDate(p.paid_on) })}
    </p>
  );
}

/** The month's payments, and what they leave. */
function Paid({ row: r, kind }: { row: Row; kind: Kind }) {
  const { book, month, current } = useDesk();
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
        <PaidLine key={p.id} payment={p} />
      ))}
      {(list.length > 0 || c.credit > 0) && c.left > 0 && <p className="muted">{t('{amount} left', { amount: peso(c.left) })}</p>}
      {over >= 1 && c.due > 0 && <p className="muted">{t('{amount} extra, for the next month', { amount: peso(over) })}</p>}
      {!current && c.due > 0 && c.left === 0 && c.paid + c.credit < c.due - 1 && (
        <p className="paid">
          <Icon name="check" />
          {c.paid_on && c.paid_on <= month.ends_on ? t('Paid {date}', { date: shortDate(c.paid_on) }) : t('Settled later')}
          {c.paid_on > month.ends_on && `, ${shortDate(c.paid_on)}`}
        </p>
      )}
      {!current && c.left > 0 && !list.length && <p className="due">{t('Not paid')}</p>}
    </>
  );
}

function VacantPart({ row: r }: { row: Row }) {
  const { book, month, current, ask, tap } = useDesk();
  const last = book.tenancies.findLast((t) => t.unit_id === r.unit.id && t.moved_out);
  return (
    <section className="part">
      <h3>{last ? t('Vacant since {date}', { date: shortDate(last.moved_out) }) : t('Vacant')}</h3>
      {current && (
        <button type="button" className="btn main full" onClick={() => ask(<MoveInDialog row={r} />)}>
          {t('Move in a tenant')}
        </button>
      )}
      {current && last?.last_month_id === month.id && (
        <button type="button" className="btn quiet full" onClick={() => tap(['POST', `/units/${r.unit.id}/undo-move`], t('{unit} has its tenant back', { unit: r.unit.code }))}>
          {t('Undo the move-out')}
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
  if ((r.vacant || r.short) && !before.size) return null;
  const list = (items: OverdueItem[]) => (
    <ul>
      {items.map((o) => (
        <OverdueLine key={o.id} row={r} item={o} />
      ))}
    </ul>
  );
  return (
    <section className="part">
      {!r.vacant && !r.short && (
        <>
          <h3>
            {t('Older debt')} {now.length > 0 && <b className="due">{peso(sum(now, (o) => o.left))}</b>}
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
  const { current, ask } = useDesk();
  const what = t('{kind} for {month}', { kind: kindName(o.kind).toLowerCase(), month: o.month });
  const text = (
    <>
      <span className={`kind ${o.kind}`}>{kindName(o.kind)}</span>
      <strong>{o.month}</strong>
      {o.note && <small>{o.note}</small>}
    </>
  );
  return (
    <li className="overdue-item">
      {current ? (
        <button type="button" className="what" aria-label={t('Edit {name}', { name: what })} onClick={() => ask(<OverdueDialog row={row} item={o} />)}>
          {text}
        </button>
      ) : (
        <div className="what">{text}</div>
      )}
      <span>{peso(o.left)}</span>
      {current && (
        <button type="button" className="btn" aria-label={t('Record payment of {what}', { what })} onClick={() => ask(<PaymentDialog unitId={o.unit_id} owingKey={String(o.id)} />)}>
          {t('Record payment')}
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
  if (r.short) {
    return (
      <section className="part">
        <h3>{t('Month by month')}</h3>
        <table>
          <thead>
            <tr>
              <th>{t('Month')}</th>
              <th>{t('Payments')}</th>
              <th>{t('Received')}</th>
            </tr>
          </thead>
          <tbody>
            {months.map(({ m, row }, i) => (
              <tr key={m.id}>
                <td>{monthInYear(m, !i)}</td>
                <td>{row.short && stayPayments(book, m, r.unit.id).length}</td>
                <td>{<PaidCell row={row} month={m} kind="rent" />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }
  const water = r.um.water === 'billed';
  return (
    <section className="part">
      <h3>{t('Month by month')}</h3>
      <table>
        <thead>
          <tr>
            <th>{t('Bill')}</th>
            {hasMeter(r) && <th>{t('cu.m')}</th>}
            {water && <th>{t('Water')}</th>}
            <th>{t('Rent')}</th>
          </tr>
        </thead>
        <tbody>
          {months.map(({ m, um, row }, i) => (
            <tr key={m.id}>
              <td>{monthInYear(m, !i)}</td>
              {hasMeter(r) && <td>{um.present === null ? '' : um.usage}</td>}
              {water && (
                <td>
                  <PaidCell row={row} month={m} kind="water" />
                </td>
              )}
              <td>
                <PaidCell row={row} month={m} kind="rent" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
