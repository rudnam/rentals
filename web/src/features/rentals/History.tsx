import { useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { hasMeter, monthShort, rowsOf } from './book';
import { useDesk } from './desk';
import { Changes } from './Changes';
import { NoUnits } from './dialogs';
import { Choice } from './ui';
import { When } from './UnitPane';

type What = 'rent' | 'water' | 'use' | 'changes';

export function History({ email }: { email: string }) {
  const { book, month, rows, open } = useDesk();
  const [what, setWhat] = useState<What>('rent');
  const table = useRef<HTMLDivElement>(null);
  // The newest months are the ones to see; older ones are a swipe away.
  useLayoutEffect(() => {
    table.current?.scrollTo({ left: table.current.scrollWidth });
  }, [what]);
  const months = book.months.slice(-12).map((m) => ({ m, rows: new Map(rowsOf(book, m).map((r) => [r.unit.id, r])) }));
  const units = rows.filter((r) => (what === 'rent' ? r.um.rent > 0 || r.short : what === 'use' ? hasMeter(r) : r.um.water === 'billed'));
  return (
    <>
      <div className="head sticky">
        <h1>{t('History')}</h1>
        {rows.length > 0 && (
          <Choice
            className="four"
            label={t('Show')}
            options={[
              ['rent', t('Rent paid')],
              ['water', t('Water paid')],
              ['use', t('Water use')],
              ['changes', t('Changes')],
            ]}
            value={what}
            onChange={setWhat}
          />
        )}
      </div>
      {!rows.length && <NoUnits />}
      {what === 'changes' && <Changes email={email} />}
      {what !== 'changes' && rows.length > 0 && !units.length && <p className="muted">{t('No unit has an in-house meter.')}</p>}
      {what !== 'changes' && units.length > 0 && (
        <div ref={table} className="history">
          <table>
            <thead>
              <tr>
                <th>{t('Unit')}</th>
                {months.map(({ m }) => (
                  <th key={m.id} data-now={m.id === month.id || undefined}>
                    {monthShort(m)}
                    {what === 'use' && ' cu.m'}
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
                      <td key={m.id} data-now={m.id === month.id || undefined}>
                        {r && (what === 'use' ? r.um.present === null ? <span className="muted">{t('Not read')}</span> : r.um.usage : <When row={r} kind={what} />)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
