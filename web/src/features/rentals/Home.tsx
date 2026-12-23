import {
  collectingLast,
  count,
  isBilled,
  monthLabel,
  monthShort,
  nextTask,
  paysRent,
  peso,
  rowsOf,
  shortDate,
  sum,
  type Payment,
} from './book';
import { useDesk, type Filter } from './desk';
import { PaymentDialog, StartMonthDialog } from './dialogs';
import { Icon } from './ui';

export function Home() {
  const desk = useDesk();
  const { book, month, rows, current, ask, go, goMonth, open, setList, setWaterTab } = desk;
  const task = nextTask(book, month, rows);
  const paid = book.payments.filter((p) => p.month_id === month.id);
  const rentGot = sum(paid.filter((p) => p.kind === 'rent' && p.overdue_id === null), (p) => p.amount);
  const renters = rows.filter(paysRent);
  const billed = rows.filter(isBilled);
  // Until this month's water is billed, last month's is what's coming in.
  const last = collectingLast(book, month);
  const waterMonth = last ?? month;
  const waterRows = last ? rowsOf(book, last).filter(isBilled) : billed;
  const waterGot = sum(
    book.payments.filter((p) => p.kind === 'water' && (p.overdue_id === null ? p.month_id === waterMonth.id : p.overdue_month === waterMonth.name)),
    (p) => p.amount,
  );
  const rentIn = renters.filter((r) => !r.um.rent_charge.left).length;
  const waterIn = waterRows.filter((r) => !r.um.water_charge.left && r.um.water_charge.due > 0).length;
  const vacant = rows.filter((r) => r.vacant).length;
  const owing = rows.filter((r) => r.owed).sort((a, b) => b.owed - a.owed);
  const latest = [...paid].sort(newestFirst).slice(0, 5);
  const months = book.months.slice(-6);
  const most = Math.max(1, ...months.map((m) => m.total_bill));
  const code = (id: number) => book.units.find((u) => u.id === id)?.code;

  function start() {
    switch (task.to) {
      case 'latest':
        return goMonth(book.months.at(-1)!.id);
      case 'start':
        return ask(<StartMonthDialog />);
      case 'units':
        return go('settings');
      case 'collect':
        return see('water');
      case 'slips':
        return go('slips');
      default:
        setWaterTab(task.to);
        go('water');
    }
  }
  function see(filter: Filter, sort: 'rent' | 'water' | 'overdue' = filter === 'all' ? 'rent' : filter) {
    setList({ filter, sort, up: false, property: 0, find: '' });
    go('units');
  }

  return (
    <>
      <div className="head">
        <h1>Home</h1>
        <button type="button" className="btn phone-only" onClick={() => go('settings')}>
          <Icon name="settings" />
          Settings
        </button>
      </div>
      <button type="button" className={current ? 'task' : 'task past'} onClick={start}>
        <span>
          <strong>{task.title}</strong>
          {task.note}
        </span>
        <Icon name="next" />
      </button>
      {current && rows.length > 0 && (
        <button type="button" className="btn record" onClick={() => ask(<PaymentDialog />)}>
          <Icon name="plus" />
          Record a payment
        </button>
      )}
      {rows.length > 0 && (
        <div className="figures">
          <Figure
            name="Rent received"
            value={rentGot}
            note={`${rentIn} of ${count(renters.length, 'unit')}${vacant ? `, ${vacant} vacant` : ''}`}
            part={[rentIn, renters.length]}
            className="rent"
            onClick={() => see('all')}
          />
          {billed.length > 0 && (
            <Figure
              name={last ? `Water received, ${last.name} bill` : 'Water received'}
              value={waterGot}
              note={`${waterIn} of ${count(waterRows.length, 'unit')}`}
              part={[waterIn, waterRows.length]}
              className="water"
              onClick={() => see('all', 'water')}
            />
          )}
          <Figure
            name="Overdue, all months"
            value={sum(owing, (r) => r.owed)}
            note={count(owing.length, 'unit')}
            className="overdue"
            onClick={() => see('overdue')}
          />
        </div>
      )}
      {rows.length > 0 && (
        <div className="two">
          <section>
            <h2>Largest overdue balances</h2>
            {owing.slice(0, 8).map((r) => (
              <button key={r.unit.id} type="button" className="item" data-unit={r.unit.id} onClick={() => open(r.unit.id)}>
                <strong>{r.unit.code}</strong>
                <span className="muted">{count(r.overdue.length, 'item')}</span>
                <b>{peso(r.owed)}</b>
              </button>
            ))}
            {!owing.length && <p className="muted">Nothing overdue.</p>}
          </section>
          <div className="column">
            <section>
              <h2>Latest payments</h2>
              <ul>
                {latest.map((p) => (
                  <li key={p.id} className="item">
                    <span className="date">{shortDate(p.paid_on)}</span>
                    <span>
                      {code(p.unit_id)} {p.kind}
                      {p.overdue_month && `, ${p.overdue_month}`}
                    </span>
                    <b>{peso(p.amount)}</b>
                  </li>
                ))}
              </ul>
              {!latest.length && <p className="muted">No payments recorded yet.</p>}
            </section>
            {months.length > 1 && (
              <section>
                <h2>{book.water_provider} bill</h2>
                <div className="bars">
                  {months.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-current={m.id === month.id}
                      aria-label={`${monthLabel(m)}, ${peso(m.total_bill)}`}
                      onClick={() => goMonth(m.id)}
                    >
                      <span>{m.total_bill ? peso(Math.round(m.total_bill)) : 'None'}</span>
                      <i style={{ height: (m.total_bill / most) * 108 }} />
                      {monthShort(m)}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** By date paid; old records' free text keeps the order it was recorded in. */
function newestFirst(a: Payment, b: Payment) {
  const dates = [a, b].every((p) => /^\d{4}-/.test(p.paid_on));
  return (dates && b.paid_on.localeCompare(a.paid_on)) || b.id - a.id;
}

function Figure(props: { name: string; value: number; note: string; part?: [number, number]; className: string; onClick: () => void }) {
  return (
    <button type="button" className={`figure ${props.className}`} onClick={props.onClick}>
      <span>{props.name}</span>
      <b>{peso(props.value, true)}</b>
      {props.part && (
        <i>
          <u style={{ transform: `scaleX(${props.part[0] / (props.part[1] || 1)})` }} />
        </i>
      )}
      <small>{props.note}</small>
    </button>
  );
}
