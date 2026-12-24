import { useState } from 'react';
import { t } from '../../i18n';
import { isBilled, isCurrent, missing, sections, type OverdueItem, type Row } from './book';
import { useDesk } from './desk';
import { NoMeters, NoUnits } from './dialogs';
import { Choice, Icon } from './ui';

type Size = 'small' | 'medium' | 'large';
const key = 'rentals.slips';
function savedSize(): Size {
  const v = localStorage.getItem(key);
  return v === 'small' || v === 'large' ? v : 'medium';
}

/**
 * The slips to cut out. Medium is six to an A4 page, large three, and each
 * floor or section starts a page; small is twelve, with floors one after
 * another.
 */
export function Slips() {
  const { month, rows, current, tap } = useDesk();
  const [size, setSize] = useState(savedSize);
  const floors = sections(rows.filter(isBilled));
  const slips = floors.reduce((n, [, l]) => n + l.length, 0);
  const left = missing(month);

  function resize(to: Size) {
    setSize(to);
    localStorage.setItem(key, to);
  }
  function print() {
    window.print();
    if (current && !month.slips_printed) void tap(['POST', `/months/${month.id}/slips-printed`]);
  }
  return (
    <>
      <div className="head">
        <h1>{t('Slips')}</h1>
        {slips > 0 && (
          <button type="button" className="btn main" onClick={print}>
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
      {slips > 0 && left && <p className="error no-print">{t('Not ready to print: {left}.', { left })}</p>}
      {floors.map(([name, list]) => (
        <section key={name} className={`sheet ${size}`}>
          <h2 className="no-print">{name}</h2>
          <div className="paper">
            {list.map((r) => (
              <Slip key={r.unit.id} row={r} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Slip({ row: r }: { row: Row }) {
  const { month } = useDesk();
  const { um, unit } = r;
  const read = um.present !== null;
  const owed = (kind: string) => [...r.overdue, ...r.due].filter((o) => o.kind === kind && isCurrent(r, o));
  const when = (o: OverdueItem) => o.month.replace(' ', '');
  const lines: [string, string | number][] = [
    ['Unit #', unit.code],
    ['Period Covered', month.label],
    ['Present Meter Reading', um.present ?? ''],
    ['Previous Meter Reading', um.previous + um.before],
    ['Total Usage (cu. m.)', read ? um.billed_usage : ''],
    ['Price Rate (P / cu. m.)', month.rate.toFixed(2)],
    ['Amount to be paid to me (P)', read ? um.water_charge.due.toFixed(2) : ''],
    ['Water O/Due', owed('water').map((o) => `P${o.left} ${when(o)}${o.note && ` ${o.note}`}`).join(' + ')],
    ['Rent Overdue', owed('rent').map((o) => `${when(o)}${o.note && ` (${o.note})`}`).join(', ')],
  ];
  return (
    <dl className="slip">
      {lines.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
