import { useState } from 'react';
import { t } from '../../i18n';
import { full, paidBy, paidDay, paidFor, peso, received, rentPaid, shortDate, stayPayments, sum, type Kind, type Month, type Payment, type Row } from './book';
import { useDesk } from './desk';
import { DatePaidDialog, EditPaymentDialog } from './dialogs';
import { Icon } from './ui';

/** Payments to tap, to correct or delete. */
export function PaymentRows({ list, brief }: { list: Payment[][]; brief?: boolean }) {
  const { book, ask } = useDesk();
  const codes = new Map(book.units.map((u) => [u.id, u.code]));
  return (
    <ul>
      {list.map((parts) => {
        const [p] = parts;
        const code = codes.get(p.unit_id) ?? '';
        const what = paidFor(parts);
        const months = parts.every((x) => x.kind === p.kind) ? parts.map((x) => x.overdue_month).filter(Boolean) : [];
        return (
          <li key={p.id}>
            <button type="button" className="item payment" onClick={() => ask(<EditPaymentDialog payment={p} code={code} />)}>
              <span className="date">{shortDate(p.paid_on)}</span>
              <span>
                {brief ? what[0].toUpperCase() + what.slice(1) : `${code} ${what}`}
                {months.map((m) => `, ${m}`)}
                {p.note && <small>{p.note}</small>}
              </span>
              <b>{peso(sum(parts, (x) => x.amount))}</b>
              <Icon name="next" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Every payment of every month, by when it was paid. */
export function AllPayments() {
  const { book, payFind, setPayFind } = useDesk();
  const [most, setMost] = useState(50);
  const text = payFind.trim().toLowerCase();
  const units = new Set(book.units.filter((u) => u.code.toLowerCase().includes(text)).map((u) => u.id));
  const months = new Map<string, Payment[][]>();
  for (const parts of received(book, book.payments.filter((p) => units.has(p.unit_id)))) {
    const at = paidDay(book, parts[0]).slice(0, 7);
    months.set(at, [...(months.get(at) ?? []), parts]);
  }
  let shown = 0;
  const some = [...months].filter(([, list]) => {
    const show = shown < most;
    if (show) shown += list.length;
    return show;
  });
  return (
    <div className="changes">
      <label className="find">
        <Icon name="search" />
        <input
          type="search"
          placeholder={t('Find a unit')}
          aria-label={t('Find a unit')}
          autoComplete="off"
          value={payFind}
          onChange={(e) => {
            setPayFind(e.target.value);
            setMost(50);
          }}
        />
      </label>
      {some.map(([at, list]) => (
        <section key={at}>
          <h2>
            {at ? `${full[Number(at.slice(5)) - 1]} ${at.slice(0, 4)}` : t('Older')}
            <span>{peso(sum(list.flat(), (p) => p.amount))}</span>
          </h2>
          <PaymentRows list={list} />
        </section>
      ))}
      {!months.size && <p className="muted">{text ? t('No payments from a unit with that name.') : t('No payments recorded yet.')}</p>}
      {some.length < months.size && (
        <button type="button" className="btn full" onClick={() => setMost(shown + 50)}>
          {t('Show older')}
        </button>
      )}
    </div>
  );
}

/** When a month's charge was paid (or how much, with amount set), to tap for the payment, the list when there were several, or to add when it was. */
export function PaidCell({ row: r, month, kind, amount }: { row: Row; month: Month; kind: 'rent' | 'water'; amount?: boolean }) {
  const { book, ask, seePayments } = useDesk();
  const { code, id } = r.unit;
  const list = r.short ? (kind === 'rent' ? stayPayments(book, month, id) : []) : paidBy(book, month, r.um, kind);
  const paid = amount ? rentPaid(book, month, r) : 0;
  const what = r.vacant ? (
    <VacantWhen row={r} month={month} kind={kind} list={list} amount={amount} paid={paid} />
  ) : (
    <When row={r} kind={kind} early={kind === 'rent' && r.rentOf.month !== month} amount={amount} paid={paid} />
  );
  const undated = !list.length && (kind === 'rent' ? r.um.rent_charge : r.um.water_charge).undated_id;
  if (!list.length && !undated) return what;
  const tap = () => {
    if (undated) ask(<DatePaidDialog row={r} month={month} kind={kind} />);
    else if (list.length > 1) seePayments(code);
    else ask(<EditPaymentDialog payment={list[0]} code={code} />);
  };
  return (
    <button type="button" className="when" onClick={tap}>
      {what}
    </button>
  );
}

/** The date (or amount) a month's charge was paid, or why there isn't one. */
function When({ row: r, kind, early, amount, paid }: { row: Row; kind: Kind; early: boolean; amount?: boolean; paid: number }) {
  const c = kind === 'rent' ? r.um.rent_charge : r.um.water_charge;
  if (r.short) return kind === 'rent' && c.paid ? <>{peso(c.paid)}</> : <span className="muted">{t('None')}</span>;
  if (!c.due && !c.paid && !c.credit) return kind === 'water' && r.um.present === null ? null : <span className="muted">{t('None')}</span>;
  if (early && c.left && !c.paid && !c.credit) return null;
  if (c.left) return <span className="due">{amount ? (paid ? peso(paid) : t('Unpaid')) : c.paid + c.credit ? t('Part paid') : t('Unpaid')}</span>;
  return <>{amount ? peso(paid) : shortDate(c.paid_on) || t('Paid')}</>;
}

/** The same for a month nobody is billed for: what a tenant who left had paid or owes, or an older debt added for it. */
function VacantWhen({ row: r, month, kind, list, amount, paid }: { row: Row; month: Month; kind: Kind; list: Payment[]; amount?: boolean; paid: number }) {
  const { book } = useDesk();
  const last = list.at(-1);
  if (book.overdue.some((o) => o.unit_id === r.unit.id && o.kind === kind && o.month === month.name)) {
    return <span className="due">{amount ? (paid ? peso(paid) : t('Unpaid')) : last ? t('Part paid') : t('Unpaid')}</span>;
  }
  return last ? <>{amount ? peso(paid) : shortDate(last.paid_on)}</> : <span className="muted">{t('Vacant')}</span>;
}
