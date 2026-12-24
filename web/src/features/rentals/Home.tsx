import type { CSSProperties } from 'react';
import { t, tn, tx } from '../../i18n';
import {
  collectingLast,
  count,
  floors,
  isBilled,
  kindName,
  monthFull,
  nextTask,
  paysRent,
  peso,
  round2,
  rowsOf,
  shortDate,
  sum,
  type Payment,
  type Row,
  type Task,
} from './book';
import { useDesk, type UnitsList } from './desk';
import { NoUnits, PaymentDialog } from './dialogs';
import { Icon } from './ui';

export function Home() {
  const { book, month, rows, current, ask, go, goMonth, open, setList, enter, startNext, tap } = useDesk();
  const task = nextTask(book, month, rows);
  const paid = book.payments.filter((p) => p.month_id === month.id);
  // Money ahead isn't part of it: it would hide what others still owe.
  const got = (list: Row[], of: 'rent_charge' | 'water_charge') => sum(list, (r) => r.um[of].due - r.um[of].left);
  const renters = rows.filter(paysRent);
  const rentGot = got(renters, 'rent_charge');
  const unpaid = rows.filter((r) => r.rentLeft);
  const rentLeft = sum(unpaid, (r) => r.rentLeft);
  // Until this month's water is billed, last month's is what's coming in, and
  // both are until last month's is late.
  const last = collectingLast(book, month);
  const before = last ?? (current && rows.some((r) => r.due.length) ? book.months.at(-2) : undefined);
  const waterRows = [...(before ? rowsOf(book, before) : []), ...(last ? [] : rows)].filter(isBilled);
  const waterGot = got(waterRows, 'water_charge');
  const waterDue = sum(waterRows, (r) => r.um.water_charge.due);
  const owing = rows.filter((r) => r.owed);
  const latest = [...paid].sort(newestFirst).slice(0, 3);
  const code = (id: number) => book.units.find((u) => u.id === id)?.code;

  function see(l: Partial<UnitsList>) {
    setList({ filter: 'all', sort: 'unit', up: false, property: 0, find: '', ...l });
    go('units');
  }
  function start({ to, unit, month: at }: Task) {
    switch (to) {
      case 'latest':
        return goMonth(book.months.at(-1)!.id);
      case 'start':
        return startNext();
      case 'rent':
        return see({ filter: 'rent' });
      case 'collect':
        return see({ filter: 'water' });
      case 'slips':
        return go('slips', at?.id);
      case undefined:
        return;
      default:
        enter({ at: to, unit }, at?.id);
    }
  }

  if (!rows.length) return <NoUnits importable />;
  return (
    <>
      <div className="home">
        <section className="standing">
          <h1>
            {unpaid.length
              ? tn(unpaid.length, '{n} unit still owes rent', '{n} units still owe rent')
              : renters.length
                ? t('All rent is in')
                : t('No rent to collect yet')}
          </h1>
          <p className="muted lead">
            {unpaid.length ? t('{amount} left to collect', { amount: peso(rentLeft) }) : renters.length ? t('{amount} received', { amount: peso(rentGot) }) : t('Set each unit’s rent in Settings.')}
          </p>
          <div className="buildings">
            <Buildings onProperty={(property) => see({ property })} />
          </div>
        </section>
        <div className="column">
          <section className="next">
            {task.to ? (
              <button type="button" className="btn main full" onClick={() => start(task)}>
                {task.title}
              </button>
            ) : (
              <p className="all-done">
                <Icon name="check" />
                {task.title}
              </p>
            )}
            <p className="muted task-note">{task.note}</p>
            {task.to === 'slips' && (
              <button type="button" className="text already" onClick={() => tap(['POST', `/months/${(task.month ?? month).id}/slips-printed`])}>
                {t('Already printed')}
              </button>
            )}
            {current && (
              <button type="button" className="btn full" onClick={() => ask(<PaymentDialog />)}>
                <Icon name="plus" />
                {t('Record a payment')}
              </button>
            )}
          </section>
          <section>
            <h2>{t('Received')}</h2>
            <div className="figures">
              <Figure name={t('Rent')} value={rentGot} of={round2(rentGot + rentLeft)} onClick={() => see({ sort: 'rent' })} />
              {waterRows.length > 0 && (
                <Figure name={last ? t('Water, {month} bill', { month: monthFull(last) }) : t('Water')} value={waterGot} of={waterDue} onClick={() => see({ sort: 'water' })} />
              )}
              <button type="button" className="figure" onClick={() => see({ filter: 'overdue', sort: 'overdue' })}>
                <span>{t('Older debt')}</span>
                <span>
                  <b className={owing.length ? 'due' : ''}>{peso(sum(owing, (r) => r.owed))}</b>
                  {owing.length > 0 && ` ${t('from {what}', { what: count(owing.length, 'unit') })}`}
                </span>
              </button>
            </div>
          </section>
        </div>
      </div>
      <div className="below">
        <section>
          <h2>{t('Latest payments')}</h2>
          <ul>
            {latest.map((p) => (
              <li key={p.id}>
                <button type="button" className="item" onClick={() => open(p.unit_id)}>
                  <span className="date">{shortDate(p.paid_on)}</span>
                  <span>
                    {code(p.unit_id)} {kindName(p.kind).toLowerCase()}
                    {p.overdue_month && `, ${p.overdue_month}`}
                  </span>
                  <b>{peso(p.amount)}</b>
                </button>
              </li>
            ))}
          </ul>
          {!latest.length && <p className="muted">{t('No payments recorded yet.')}</p>}
        </section>
      </div>
    </>
  );
}

/** Each building as it stands, top floor first; places without floors are one tile each. */
function Buildings({ onProperty }: { onProperty: (id: number) => void }) {
  const { book, rows } = useDesk();
  const places = book.properties
    .map((p) => ({ ...p, rows: rows.filter((r) => r.unit.property_id === p.id && (r.um.water !== 'common' || paysRent(r) || r.short)) }))
    .filter((p) => p.rows.length);
  const tall = places.filter((p) => floors(p.rows).length > 1);
  // With no floors anywhere, the largest place shows its units.
  const drawn = tall.length ? tall : [...places].sort((a, b) => b.rows.length - a.rows.length).slice(0, 1);
  const others = places.filter((p) => !drawn.includes(p));
  return (
    <>
      {drawn.map((p) => {
        const levels = tall.length ? floors(p.rows) : [['', p.rows] as [string, Row[]]];
        const across = Math.min(6, Math.max(4, ...levels.map(([, l]) => l.length)));
        const named = levels.some(([floor]) => floor && !parseInt(floor));
        return (
          <div key={p.id} className="building" style={{ '--across': across, '--label': named ? '72px' : '28px' } as CSSProperties}>
            {places.length > 1 && <h2>{p.name}</h2>}
            {levels.map(([floor, list]) => (
              <div key={floor} className="floor">
                {floor && <span className="muted">{floor.replace(/ floor$/i, '')}</span>}
                <div>
                  {list.map((r) => (
                    <UnitTile key={r.unit.id} row={r} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        );
      })}
      {others.length > 0 && (
        <>
          <h2>{t('Other properties')}</h2>
          <div className="places">
            {others.map((p) => {
              const left = sum(p.rows, (r) => r.rentLeft);
              const pay = p.rows.filter(paysRent).length;
              const stays = p.rows.every((r) => r.short);
              const received = t('{amount} received', { amount: peso(sum(p.rows, (r) => r.um.rent_charge.paid)) });
              return (
                <button key={p.id} type="button" className={`tile ${left ? 'owes' : pay || stays ? '' : 'plain'}`} onClick={() => onProperty(p.id)}>
                  <strong>{p.name}</strong>
                  <span>{left ? t('{amount} due', { amount: peso(left) }) : stays ? received : pay ? t('{what}, all paid', { what: count(p.rows.length, 'unit') }) : count(p.rows.length, 'unit')}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

function UnitTile({ row: r }: { row: Row }) {
  const { open, selected } = useDesk();
  const c = r.um.rent_charge;
  const [kind, text] = r.vacant
    ? ['vacant', t('Vacant')]
    : r.short
      ? ['', t('{amount} received', { amount: peso(c.paid) })]
    : r.rentLeft
      ? ['owes', t(c.paid + c.credit ? '{amount} left' : '{amount} due', { amount: peso(r.rentLeft) })]
      : c.due
        ? ['', c.paid_on ? t('Paid {date}', { date: shortDate(c.paid_on) }) : t('Paid')]
        : ['plain', r.um.rent ? t('New tenant') : t('No rent set')];
  return (
    <button type="button" className={`tile ${kind}`} data-unit={r.unit.id} aria-pressed={r.unit.id === selected} onClick={() => open(r.unit.id)}>
      <strong>{r.unit.code}</strong>
      <span>{text}</span>
    </button>
  );
}

/** By date paid; old records' free text keeps the order it was recorded in. */
function newestFirst(a: Payment, b: Payment) {
  const dates = [a, b].every((p) => /^\d{4}-/.test(p.paid_on));
  return (dates && b.paid_on.localeCompare(a.paid_on)) || b.id - a.id;
}

function Figure(props: { name: string; value: number; of: number; onClick: () => void }) {
  return (
    <button type="button" className="figure" onClick={props.onClick}>
      <span>{props.name}</span>
      <span>
        {!props.of ? t('No bill yet') : tx('{amount} of {total}', { amount: <b>{peso(props.value)}</b>, total: peso(props.of) })}
      </span>
      <i>
        <u style={{ transform: `scaleX(${Math.min(1, props.value / (props.of || 1))})` }} />
      </i>
    </button>
  );
}
