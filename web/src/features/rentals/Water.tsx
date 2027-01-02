import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { t, tn } from '../../i18n';
import { hasMeter, isBilled, missing, monthFor, monthLabel, odd, peso, round2, rowsOf, sections, shortCodes, type Row, type UnitMonth } from './book';
import { useDesk } from './desk';
import { HighReadingDialog, MeterDialog, NoMeters, NoUnits } from './dialogs';
import { Icon, NumberInput } from './ui';

const key = 'rentals.worked';
function savedWorked() {
  try {
    return localStorage.getItem(key) === 'on';
  } catch {
    return false;
  }
}

export function Water() {
  const { rows, entering } = useDesk();
  const page = useRef<HTMLDivElement>(null);
  const [showWorked, setShowWorked] = useState(savedWorked);
  function toggle() {
    setShowWorked(!showWorked);
    try {
      localStorage.setItem(key, showWorked ? 'off' : 'on');
    } catch {
      // Storage blocked: it lasts until the screen is left.
    }
  }
  const meters = rows.filter(hasMeter);
  const codes = shortCodes(meters);
  // From Home's "Read the meters" or "Enter the bills", straight to the first empty one.
  useEffect(() => {
    const at = entering.current;
    entering.current = null;
    if (!at) return;
    const frame = requestAnimationFrame(() =>
      [...page.current!.querySelectorAll<HTMLInputElement>(`.${at.at} input:enabled`)].find((i) => (at.unit ? i.id === `reading-${at.unit}` : !i.value))?.focus(),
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
        <button type="button" className="text" onClick={toggle}>
          {showWorked ? t('Hide calculation') : t('Show calculation')}
        </button>
      </div>
      <div ref={page} className="water-page">
        <Bills />
        <div className="meters">
          <PrintSlips />
          {sections(meters).map(([name, list]) => (
            <section key={name}>
              <h2>{name}</h2>
              {list.map((r) => (
                <Meter key={r.unit.id} row={r} code={codes.get(r.unit.id)!} showWorked={showWorked} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

/** To the slips of this month, or of the one before while this one's readings aren't in. */
function PrintSlips() {
  const { book, month, current, go } = useDesk();
  const of = current ? monthFor(book, 'slips') : month;
  const n = rowsOf(book, of).filter(isBilled).length;
  if (!n) return null;
  const ready = !missing(of);
  return (
    <button type="button" className={ready && !of.slips_printed ? 'btn main full to-slips' : 'btn full to-slips'} onClick={() => go('slips', of.id)}>
      <Icon name="slips" />
      <span>
        {of.slips_printed && ready ? t('Print the slips again') : tn(n, 'Print {n} slip', 'Print {n} slips')}
        {of !== month && <small>{monthLabel(of)}</small>}
      </span>
    </button>
  );
}

/** The water company's bills. On a phone they fold to one line once they're in. */
function Bills() {
  const { book, month, waterOpen, save } = useDesk();
  const { bills } = month;
  const [open, setOpen] = useState(() => bills.some((b) => !b.amount));
  const setBill = (name: string, change: { usage?: number; amount?: number }) =>
    save((b) => {
      const m = b.months.find((x) => x.id === month.id)!;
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
            {open ? t('Done') : waterOpen ? t('Edit') : t('Show')}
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
              field={`${month.id} ${b.name} amount`}
              aria-label={t('{name} amount', { name: b.name })}
              placeholder={waterOpen ? t('Enter') : t('None')}
              value={b.amount || null}
              clearable
              disabled={!waterOpen}
              onSave={(n) => setBill(b.name, { amount: n ?? 0 })}
            />
            <NumberInput
              field={`${month.id} ${b.name} usage`}
              aria-label={`${b.name} cu.m`}
              placeholder={waterOpen ? t('Enter') : t('None')}
              value={b.usage || null}
              clearable
              disabled={!waterOpen}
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

/** How the amount comes about: 13 − 7 = 6 cu.m × ₱44.69. */
function worked(um: UnitMonth, rate: number) {
  if (um.present === null) return '';
  const used = `${um.billed_usage} ${t('cu.m')}`;
  // A replaced meter, or a tenant who came mid-month, isn't a plain subtraction.
  const plain = round2(um.present - um.previous) === um.billed_usage;
  return `${plain ? `${um.present} − ${um.previous} = ` : ''}${used}${rate ? ` × ${peso(rate, true)}` : ''}`;
}

function Meter({ row: r, code, showWorked }: { row: Row; code: string; showWorked: boolean }) {
  const { book, month, waterOpen, save, ask } = useDesk();
  const { unit, um } = r;
  const strange = waterOpen ? odd(book, month, um) : undefined;
  return (
    <div className={strange ? 'meter low' : 'meter'}>
      <strong>{code}</strong>
      <NumberInput
        id={`reading-${unit.id}`}
        field={`${month.id} ${unit.id} present`}
        aria-label={t('Present reading for {unit}', { unit: unit.code })}
        placeholder={t('Present')}
        enterKeyHint="next"
        value={um.present}
        clearable
        disabled={!waterOpen}
        onKeyDown={nextMeter}
        onSave={(present) =>
          save((book) => {
            const now = book.months.find((m) => m.id === month.id)!.units.find((u) => u.unit_id === unit.id)!;
            return ['PUT', `/units/${unit.id}/reading`, { previous: now.previous, present, replaced_usage: now.replaced_usage, month_id: month.id }];
          })
        }
      />
      <span className="muted">{t('was {n}', { n: um.previous })}</span>
      {showWorked && !strange && isBilled(r) && <span className="muted calc">{worked(um, month.rate)}</span>}
      {strange ? (
        <button type="button" className="text warn" onClick={() => ask(strange === 'low' ? <MeterDialog row={r} /> : <HighReadingDialog row={r} />)}>
          {t('Check this')}
        </button>
      ) : um.water === 'common' ? (
        <span className="muted">{t('Not billed')}</span>
      ) : r.vacant ? (
        <span className="muted">{t('Vacant')}</span>
      ) : (
        <b>{um.present === null || !month.rate ? '' : peso(um.water_charge.due, true)}</b>
      )}
    </div>
  );
}
