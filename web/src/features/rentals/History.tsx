import { useLayoutEffect, useRef } from 'react';
import { t } from '../../i18n';
import { hasMeter, monthShort, rentWaits, rowsOf } from './book';
import { useDesk } from './desk';
import { Changes } from './Changes';
import { NoUnits } from './dialogs';
import { AllPayments, PaidCell } from './Payments';
import { Choice } from './ui';

export function History({ email }: { email: string }) {
  const { rows, history: what, setHistory } = useDesk();
  return (
    <>
      <div className="head sticky">
        <h1>{t('History')}</h1>
        {rows.length > 0 && (
          <Choice
            className="four"
            label={t('Show')}
            options={[
              ['payments', t('Payments')],
              ['rent', t('Rent')],
              ['water', t('Water')],
              ['changes', t('Changes')],
            ]}
            value={what}
            onChange={setHistory}
          />
        )}
      </div>
      {!rows.length ? <NoUnits /> : what === 'payments' ? <AllPayments /> : what === 'changes' ? <Changes email={email} /> : <Months key={what} kind={what} />}
    </>
  );
}

/** Each unit's last twelve months: when it paid, and for water, what it used. */
function Months({ kind }: { kind: 'rent' | 'water' }) {
  const { book, month, rows, open } = useDesk();
  const table = useRef<HTMLDivElement>(null);
  // The newest months are the ones to see; older ones are a swipe away.
  useLayoutEffect(() => {
    table.current?.scrollTo({ left: table.current.scrollWidth });
  }, []);
  const months = book.months.slice(-12).map((m) => ({ m, rows: new Map(rowsOf(book, m).map((r) => [r.unit.id, r])) }));
  const now = kind === 'rent' && rentWaits(book, month) ? book.months.at(-2) : month;
  const units = rows.filter((r) => (kind === 'rent' ? r.um.rent > 0 || r.short : hasMeter(r)));
  if (!units.length) return <p className="muted">{kind === 'water' ? t('No unit has an in-house meter.') : t('No rent set')}</p>;
  return (
    <div ref={table} className="history">
      <table>
        <thead>
          <tr>
            <th>{t('Unit')}</th>
            {months.map(({ m }) => (
              <th key={m.id} data-now={m === now || undefined}>
                {monthShort(m)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {units.map(({ unit }) => (
            <tr key={unit.id}>
              <td>
                <button type="button" data-unit={unit.id} onClick={() => open(unit.id)}>
                  {unit.code}
                </button>
              </td>
              {months.map(({ m, rows }) => {
                const r = rows.get(unit.id);
                return (
                  <td key={m.id} data-now={m === now || undefined}>
                    {r && (kind === 'rent' || r.um.water === 'billed') && <PaidCell row={r} month={m} kind={kind} />}
                    {r && kind === 'water' && hasMeter(r) && <small>{r.um.present === null ? t('Not read') : `${r.um.usage} ${t('cu.m')}`}</small>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
