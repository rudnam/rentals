import { useRef, useState } from 'react';
import { t } from '../../i18n';
import { isBilled, isCurrent, missing, odd, round2, sections, unfinished, type OverdueItem, type Row } from './book';
import { useDesk } from './desk';
import { CantPrintDialog, NoMeters, NoUnits } from './dialogs';
import { BackTo } from './Shell';
import { SlipZoom } from './SlipZoom';
import { Choice, Icon } from './ui';

type Size = 'small' | 'medium' | 'large';
const key = 'rentals.slips';
function savedSize(): Size {
  const v = localStorage.getItem(key);
  return v === 'small' || v === 'large' ? v : 'medium';
}

/** The A4 pages the slips fill: the floors on each, and its slips. */
function pages(floors: [string, Row[]][], size: Size): [string[], Row[]][] {
  const out: [string[], Row[]][] = [];
  const [across, down] = { small: [3, 4], medium: [2, 3], large: [1, 3] }[size];
  let free = 0; // rows left on the last page
  for (const [name, list] of floors) {
    if (size !== 'small') free = 0;
    for (let i = 0; i < list.length; i += across) {
      if (!free) {
        out.push([[], []]);
        free = down;
      }
      const [names, slips] = out.at(-1)!;
      if (!names.includes(name)) names.push(name);
      slips.push(...list.slice(i, i + across));
      free--;
    }
  }
  return out;
}

/**
 * The slips to cut out, on A4 pages as they'll print. Medium is six to an A4 page, large three, and each
 * floor or section starts a page; small is twelve, with floors one after
 * another.
 */
export function Slips() {
  const { book, month, rows, waterOpen, tap, ask, enter } = useDesk();
  const [size, setSize] = useState(savedSize);
  const floors = sections(rows.filter(isBilled));
  const slips = floors.reduce((n, [, l]) => n + l.length, 0);
  const left = missing(month);
  const strange = left || !waterOpen ? undefined : rows.find((r) => isBilled(r) && odd(book, month, r.um));

  function resize(to: Size) {
    setSize(to);
    localStorage.setItem(key, to);
  }
  function print() {
    // Browsers inside other apps, such as Messenger's, may do nothing.
    let printing = false;
    const begun = () => (printing = true);
    addEventListener('beforeprint', begun, { once: true });
    window.print();
    setTimeout(() => {
      removeEventListener('beforeprint', begun);
      if (!printing) ask(<CantPrintDialog />);
      else if (!left && waterOpen && !month.slips_printed) void tap(['POST', `/months/${month.id}/slips-printed`]);
    }, 1000);
  }
  return (
    <>
      <div className="head">
        <BackTo view="water" />
        <h1>{t('Slips')}</h1>
        {slips > 0 && (
          <button type="button" className={left || strange ? 'btn' : 'btn main'} onClick={print}>
            <Icon name="slips" />
            {t('Print all {n}', { n: slips })}
          </button>
        )}
      </div>
      {slips > 0 && (
        <div className="slip-size no-print">
          <span className="muted">{t('Slip size')}</span>
          <Choice
            label={t('Slip size')}
            options={[
              ['small', t('Small')],
              ['medium', t('Medium')],
              ['large', t('Large')],
            ]}
            value={size}
            onChange={resize}
          />
          <span className="muted">{t('Up to {n} on a page', { n: { small: 12, medium: 6, large: 3 }[size] })}</span>
        </div>
      )}
      {!slips && (rows.length ? <NoMeters title={t('No slips to print')} /> : <NoUnits />)}
      {slips > 0 && left && (
        <div className="not-ready no-print">
          <p>{t('Not ready to print: {left}.', { left })}</p>
          {waterOpen && (
            <button type="button" className="btn main" onClick={() => enter({ at: unfinished(month).unread ? 'meters' : 'bills' }, month.id)}>
              {t('Enter what’s missing')}
            </button>
          )}
        </div>
      )}
      {strange && (
        <div className="not-ready no-print">
          <p>{t('Check {unit}’s reading before printing.', { unit: strange.unit.code })}</p>
          <button type="button" className="btn main" onClick={() => enter({ at: 'meters', unit: strange.unit.id }, month.id)}>
            {t('Check the reading')}
          </button>
        </div>
      )}
      {pages(floors, size).map(([names, list]) => (
        <Page key={list[0].unit.id} title={names.join(', ')} list={list} size={size} />
      ))}
    </>
  );
}

/** One A4 page. On a phone it opens to zoom in, as it's too small to read. */
function Page({ title, list, size }: { title: string; list: Row[]; size: Size }) {
  const { ask } = useDesk();
  const paper = useRef<HTMLDivElement>(null);
  const slips = list.map((r) => <Slip key={r.unit.id} row={r} first={list.find((x) => x.unit.section === r.unit.section) === r} />);
  const open = () =>
    ask(
      <SlipZoom title={title} size={size} from={paper.current!}>
        <div className="paper">{slips}</div>
      </SlipZoom>,
    );
  return (
    <section className={`sheet ${size}`}>
      <div className="sheet-head no-print">
        <h2>{title}</h2>
        <button type="button" className="btn quiet phone-only" aria-haspopup="dialog" aria-label={t('Zoom {page}', { page: title })} onClick={open}>
          {t('Zoom')}
        </button>
      </div>
      <div className="paper" ref={paper} onClick={() => matchMedia('(max-width: 860px)').matches && open()}>
        {slips}
      </div>
    </section>
  );
}

const toPay = 'Amount to be paid to me (P)';
/** `first` of its floor on the page, so it starts a row. */
function Slip({ row: r, first }: { row: Row; first: boolean }) {
  const { month } = useDesk();
  const { um, unit } = r;
  const read = um.present !== null;
  // Once the next month has started, this month's water is owed from before
  // too, but it's already the amount to be paid.
  const owed = (kind: string) => [...r.overdue, ...r.due].filter((o) => o.kind === kind && isCurrent(r, o) && !(kind === 'water' && o.month === month.name));
  const when = (o: OverdueItem) => o.month.replace(' ', '');
  // Paid ahead, or since: what's still to pay is what the slip asks for.
  const paid = round2(um.water_charge.due - um.water_charge.left);
  const lines: [string, string | number][] = [
    ['Unit #', unit.code],
    ['Period Covered', month.label],
    ['Present Meter Reading', um.present ?? ''],
    ['Previous Meter Reading', um.previous + um.before],
    ['Total Usage (cu. m.)', read ? um.billed_usage : ''],
    ['Price Rate (P / cu. m.)', month.rate.toFixed(2)],
    ...(paid >= 1 && read ? [['Already Paid (P)', paid.toFixed(2)] as [string, string]] : []),
    [toPay, read ? um.water_charge.left.toFixed(2) : ''],
    ['Water O/Due', owed('water').map((o) => `P${o.left} ${when(o)}${o.note && ` ${o.note}`}`).join(' + ')],
    ['Rent Overdue', owed('rent').map((o) => `${when(o)}${o.note && ` (${o.note})`}`).join(', ')],
  ];
  return (
    <dl className={first ? 'slip first' : 'slip'}>
      {lines.map(([k, v]) => (
        <div key={k} className={k === toPay ? 'to-pay' : undefined}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
