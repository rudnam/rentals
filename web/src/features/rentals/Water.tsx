import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../../i18n';
import { hasMeter, isLow, monthLabel, peso, sections, type Row } from './book';
import { useDesk } from './desk';
import { MeterDialog, NoMeters, NoUnits } from './dialogs';
import { NumberInput } from './ui';

export function Water() {
  const { rows, entering } = useDesk();
  const page = useRef<HTMLDivElement>(null);
  const meters = rows.filter(hasMeter);
  // From Home's "Read the meters" or "Enter the bills", straight to the first empty one.
  useEffect(() => {
    const at = entering.current;
    entering.current = null;
    if (!at) return;
    const frame = requestAnimationFrame(() =>
      [...page.current!.querySelectorAll<HTMLInputElement>(`.${at} input:enabled`)].find((i) => !i.value)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [entering]);
  if (!meters.length) {
    return (
      <>
        <div className="head">
          <h1>{t('Water')}</h1>
        </div>
        {rows.length ? <NoMeters title={t('No in-house meters')} /> : <NoUnits />}
      </>
    );
  }
  return (
    <>
      <div className="head">
        <h1>{t('Water')}</h1>
      </div>
      <div ref={page} className="water-page">
        <Bills />
        <div className="meters">
          {sections(meters).map(([name, list]) => (
            <section key={name}>
              <h2>{name}</h2>
              {list.map((r) => (
                <Meter key={r.unit.id} row={r} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

/** The water company's bills. On a phone they fold to one line once they're in. */
function Bills() {
  const { book, month, current, tap } = useDesk();
  const { bills } = month;
  const [open, setOpen] = useState(() => bills.some((b) => !b.amount));
  const setBill = (name: string, change: { usage?: number; amount?: number }) =>
    tap((b) => {
      const m = b.months.at(-1)!;
      return ['PUT', `/months/${m.id}/bills`, { bills: m.bills.map((x) => (x.name === name ? { ...x, ...change } : x)) }];
    });
  return (
    <section className={open ? 'bills' : 'bills folded'}>
      <div className="bills-head">
        <div>
          <h2>{t('{company} bills', { company: book.water_provider })}</h2>
          <p className="muted">
            {monthLabel(month)}
            {month.total_bill > 0 && <span className="phone-only">, {peso(month.total_bill)}</span>}
          </p>
        </div>
        {(!open || bills.every((b) => b.amount)) && (
          <button type="button" className="btn phone-only" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('Done') : current ? t('Edit') : t('Show')}
          </button>
        )}
      </div>
      <div className="bills-body">
        <div className="bill titles" aria-hidden="true">
          <span />
          <span>{t('Amount (₱)')}</span>
          <span>{t('cu.m')}</span>
        </div>
        {bills.map((b) => (
          <div key={b.name} className="bill">
            <strong>{b.name}</strong>
            <NumberInput
              aria-label={t('{name} amount', { name: b.name })}
              placeholder={current ? t('Enter') : t('None')}
              value={b.amount || null}
              clearable
              disabled={!current}
              onSave={(n) => setBill(b.name, { amount: n ?? 0 })}
            />
            <NumberInput
              aria-label={`${b.name} cu.m`}
              placeholder={current ? t('Enter') : t('None')}
              value={b.usage || null}
              clearable
              disabled={!current}
              onSave={(n) => setBill(b.name, { usage: n ?? 0 })}
            />
          </div>
        ))}
        {month.total_bill > 0 && (
          <dl className="totals">
            <div>
              <dt>{t('Total bill')}</dt>
              <dd>{peso(month.total_bill, true)}</dd>
            </div>
            <div>
              <dt>{t('In-house cu.m')}</dt>
              <dd>{month.usage}</dd>
            </div>
            <div>
              <dt>{t('Rate per cu.m')}</dt>
              <dd>{peso(month.rate, true)}</dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}

/** Enter goes down the list, as when reading meters one after another. */
function nextMeter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter') return;
  const all = [...document.querySelectorAll<HTMLInputElement>('.meter input')];
  const next = all[all.indexOf(e.currentTarget) + 1];
  if (next) next.focus();
  else e.currentTarget.blur();
}

function Meter({ row: r }: { row: Row }) {
  const { current, tap, ask } = useDesk();
  const { unit, um } = r;
  const low = isLow(um) && current;
  return (
    <div className={low ? 'meter low' : 'meter'}>
      <strong>{unit.code}</strong>
      <NumberInput
        aria-label={t('Present reading for {unit}', { unit: unit.code })}
        placeholder={t('Present')}
        enterKeyHint="next"
        value={um.present}
        clearable
        disabled={!current}
        onKeyDown={nextMeter}
        onSave={(present) =>
          tap((book) => {
            const now = book.months.at(-1)!.units.find((u) => u.unit_id === unit.id)!;
            return ['PUT', `/units/${unit.id}/reading`, { previous: now.previous, present, replaced_usage: now.replaced_usage }];
          })
        }
      />
      <span className="muted">{t('was {n}', { n: um.previous })}</span>
      {low ? (
        <button type="button" className="text warn" onClick={() => ask(<MeterDialog row={r} />)}>
          {t('Check this')}
        </button>
      ) : um.water === 'common' ? (
        <span className="muted">{t('Not billed')}</span>
      ) : r.vacant ? (
        <span className="muted">{t('Vacant')}</span>
      ) : (
        <b>{um.present === null ? '' : peso(um.water_charge.due, true)}</b>
      )}
    </div>
  );
}
