import { useRef, useState } from 'react';
import { t, tn } from '../../i18n';
import { alreadyPaid, byProperty, count, dueNow, isBilled, months, nextTask, paidDay, paysRent, peso, received, rentWaits, shortCodes, stayPayments, sum, type Row, type Task } from './book';
import { useDesk } from './desk';
import { NoUnits, PaidButton, PaymentDialog } from './dialogs';
import { entries, propertyIncome } from './money';
import { Counted, useSlide } from './motion';
import { PaymentRows } from './Payments';
import { Icon } from './ui';

export function Home() {
  const { book, month, rows, current, go, setList, seePayments } = useDesk();
  const page = useRef<HTMLDivElement>(null);
  useSlide(page, book);
  if (!rows.length) return <NoUnits importable />;
  const owing = rows.filter((r) => dueNow(r) > 0);
  const debts = rows.filter((r) => r.owed);
  const pays = rows.some((r) => paysRent(r) || r.um.water_charge.due > 0);
  // A new month starts with the last one's payments still at hand.
  const latest = received(book, current ? book.payments : book.payments.filter((p) => p.month_id === month.id)).slice(0, 4);
  const calendar = (rentWaits(book, month) ? book.months.at(-2)! : month).ends_on.slice(0, 7);
  const all = entries(book);
  const places = byProperty(book, rows).map((p) => ({ ...p, got: propertyIncome(all, p.name, calendar), calendar }));
  // One unit that has paid needs only half the width, when there's another to stand beside it.
  const small = places.filter((p) => p.rows.length === 1 && !dueNow(p.rows[0]));
  if (small.length % 2) small.pop();
  return (
    <div className="home" ref={page}>
      <h1>
        {owing.length ? (
          <>
            <b className="big">
              <Counted value={sum(owing, dueNow)} />
            </b>{' '}
            <span>{current ? tn(owing.length, 'to collect from {n} unit', 'to collect from {n} units') : tn(owing.length, 'unpaid by {n} unit', 'unpaid by {n} units')}</span>
          </>
        ) : pays ? (
          <b className="big words">{t('Everyone has paid')}</b>
        ) : (
          <>
            <b className="big words">{t('No rent to collect yet')}</b> <span>{t('Set each unit’s rent in Settings.')}</span>
          </>
        )}
      </h1>
      <div className="cards">
        <Next />
        {places.map((p) => (
          <PropertyCard key={p.id} place={p} half={small.includes(p)} />
        ))}
        {current && debts.length > 0 && (
          <button
            type="button"
            className="box go-to"
            data-k="debts"
            onClick={() => {
              setList({ filter: 'overdue' });
              go('units');
            }}
          >
            <span>
              <b>{t('Older debt')}</b>
              <small>{count(debts.length, 'unit')}</small>
            </span>
            <b>{peso(sum(debts, (r) => r.owed))}</b>
            <Icon name="next" />
          </button>
        )}
      </div>
      <section className="latest" data-k="latest">
        <div className="title-row">
          <h2>{t('Latest payments')}</h2>
          {book.payments.length > 0 && (
            <button type="button" className="text" onClick={() => seePayments()}>
              {t('All payments')}
            </button>
          )}
        </div>
        {latest.length ? (
          <div className="box">
            <PaymentRows list={latest} />
          </div>
        ) : (
          <p className="muted">{t('No payments recorded yet.')}</p>
        )}
      </section>
    </div>
  );
}

type Place = ReturnType<typeof byProperty>[number] & { got: number; calendar: string };

/** At the start of a month everyone owes: a card starts with a few, and remembers being opened. */
const few = 6;
const whole = new Set<number>();

/** A property: what came in under its name, what's left on the right, and who owes it, each with one tap to record it. */
function PropertyCard({ place: p, half }: { place: Place; half: boolean }) {
  const { book, month, current, ask, open, go, setList } = useDesk();
  const codes = shortCodes(p.rows);
  const owing = p.rows.filter((r) => dueNow(r) > 0);
  const paying = p.rows.filter((r) => dueNow(r) > 0 || paysRent(r) || (isBilled(r) && r.um.water_charge.due > 0)).length;
  const [showAll, setAll] = useState(whole.has(p.id));
  const all = showAll || owing.length <= few + 2;
  const stays = p.rows.filter((r) => r.short);
  const note = paying
    ? paying > 1
      ? t('All paid')
      : t('Paid')
    : stays.length
      ? count(sum(stays, (r) => stayPayments(book, r.rentOf.month, r.unit.id).length), 'payment')
      : p.rows.every((r) => r.vacant)
        ? t('Vacant')
        : count(p.rows.length, 'unit');
  // Paid, though nothing came in this month: it came in another one, unless nobody wrote down when.
  const paidIn = owing.length || p.got || p.rows.some((r) => r.rent.undated_id !== null) ? [] : [...new Set(p.rows.flatMap((r) => alreadyPaid(book, r, month)).flatMap((c) => (c.payment ? paidDay(book, c.payment).slice(0, 7) : [])))].filter(Boolean);
  const came = !paidIn.length
    ? t('{amount} received', { amount: peso(p.got) })
    : paidIn.length === 1
      ? t('Received in {month}', { month: months[Number(paidIn[0].slice(5)) - 1] })
      : paidIn.every((m) => m < p.calendar)
        ? t('Received earlier')
        : t('Received later');
  return (
    <section className={half ? 'card-of half' : 'card-of'} data-c={p.color % 9} data-k={`property ${p.id}`}>
      <button
        type="button"
        className="top"
        onClick={() => {
          setList({ filter: 'all', property: p.id });
          go('units');
        }}
      >
        <span>
          <b>{p.name}</b>
          <small>{came}</small>
        </span>
        <span className="left">
          {owing.length ? (
            <>
              <b>
                <Counted value={sum(owing, dueNow)} />
              </b>
              <small>{current ? t('to collect') : t('unpaid')}</small>
            </>
          ) : (
            <b>
              {paying > 0 && <Icon name="check" />}
              {note}
            </b>
          )}
        </span>
      </button>
      {owing.length > 0 && (
        <ul>
          {(all ? owing : owing.slice(0, few)).map((r) => (
            <li key={r.unit.id} data-k={`unit ${r.unit.id}`}>
              <button
                type="button"
                className="who"
                data-unit={r.unit.id}
                aria-label={`${r.unit.code}, ${t('{amount} due', { amount: peso(dueNow(r)) })}, ${why(r)}`}
                onClick={() => (current ? ask(<PaymentDialog unitId={r.unit.id} />) : open(r.unit.id))}
              >
                <strong>{codes.get(r.unit.id)}</strong>
                <span>
                  <b>{peso(dueNow(r))}</b>
                  <small>{why(r)}</small>
                </span>
              </button>
              {current && <PaidButton row={r} />}
            </li>
          ))}
          {!all && (
            <li key="more">
              <button
                type="button"
                className="more-units"
                onClick={() => {
                  whole.add(p.id);
                  setAll(true);
                }}
              >
                {t('Show all {n}', { n: owing.length })}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** What a unit's amount is for. */
function why(r: Row) {
  const part = r.rentLeft > 0 && r.rent.paid + r.rent.credit > 0;
  if (r.rentLeft && r.waterLeft) return part ? t('Rest of rent, and water') : t('Rent and water');
  return r.rentLeft ? (part ? t('Rest of rent') : t('Rent')) : t('Water');
}

/** What's left to do this month besides collecting, which the cards show. */
function Next() {
  const { book, month, rows, go, goMonth, enter, startNext, tap } = useDesk();
  const task = nextTask(book, month, rows);
  const start = ({ to, unit, month: at }: Task) => {
    if (to === 'latest') goMonth(book.months.at(-1)!.id);
    else if (to === 'start') startNext();
    else if (to === 'slips') go('slips', at?.id);
    else if (to === 'meters' || to === 'bills') enter({ at: to, unit }, at?.id);
  };
  if (!task.to || task.to === 'collect' || task.to === 'rent') return null;
  return (
    <div className="box next" data-k="next">
      <button type="button" className="go-to" onClick={() => start(task)}>
        <Icon name={task.to === 'slips' ? 'slips' : task.to === 'meters' || task.to === 'bills' ? 'water' : 'calendar'} />
        <span>
          <b>{task.title}</b>
          <small>{task.note}</small>
        </span>
        <Icon name="next" />
      </button>
      {task.to === 'slips' && (
        <button type="button" className="text already" onClick={() => tap(['POST', `/months/${(task.month ?? month).id}/slips-printed`])}>
          {t('Already printed')}
        </button>
      )}
    </div>
  );
}
