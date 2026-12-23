import { count, isBilled, isCurrent, sections, unfinished, type OverdueItem, type Row } from './book';
import { useDesk } from './desk';
import { Icon } from './ui';

/** The slips to cut out: one column per floor or section, four across. */
export function Slips() {
  const { month, rows, current, tap } = useDesk();
  const floors = sections(rows.filter(isBilled));
  const slips = floors.reduce((n, [, l]) => n + l.length, 0);
  const deepest = Math.max(0, ...floors.map(([, l]) => l.length));
  const { unread, bills } = unfinished(month);
  const missing = [unread && `${count(unread, 'meter')} not read`, bills && `${count(bills, 'water bill')} not entered`].filter(Boolean);

  function print() {
    window.print();
    if (current && !month.slips_printed) void tap(['POST', `/months/${month.id}/slips-printed`]);
  }
  return (
    <>
      <div className="head">
        <h1>Slips</h1>
        {slips > 0 && (
          <button type="button" className="btn main" onClick={print}>
            <Icon name="slips" />
            Print all {slips}
          </button>
        )}
      </div>
      {!slips && <p className="muted">Slips are for units with an in-house meter that you bill. None are set up yet.</p>}
      {slips > 0 && missing.length > 0 && <p className="error no-print">Not ready to print: {missing.join(', ')}.</p>}
      {slips > 0 && (
        <div className="paper">
          {floors.flatMap(([, list], i) =>
            // More than four sections start another band below.
            list.map((r, j) => (
              <Slip key={r.unit.id} row={r} column={(i % 4) + 1} line={Math.floor(i / 4) * deepest + j + 1} />
            )),
          )}
        </div>
      )}
    </>
  );
}

function Slip({ row: r, column, line }: { row: Row; column: number; line: number }) {
  const { month } = useDesk();
  const { um, unit } = r;
  const read = um.present !== null;
  const owed = (kind: string) => r.overdue.filter((o) => o.kind === kind && isCurrent(r, o));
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
    <dl className="slip" style={{ '--column': column, '--line': line } as React.CSSProperties}>
      {lines.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
