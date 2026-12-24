import { useState } from 'react';
import { hasMeter, monthShort, rowsOf } from './book';
import { useDesk } from './desk';
import { NoUnits } from './dialogs';
import { Choice } from './ui';
import { When } from './UnitPane';

type What = 'rent' | 'water' | 'use';

export function History() {
  const { book, month, rows, open } = useDesk();
  const [what, setWhat] = useState<What>('rent');
  const months = book.months.slice(-12).map((m) => ({ m, rows: new Map(rowsOf(book, m).map((r) => [r.unit.id, r])) }));
  const units = rows.filter((r) => (what === 'rent' ? r.um.rent > 0 : what === 'use' ? hasMeter(r) : r.um.water === 'billed'));
  return (
    <>
      <div className="head sticky">
        <h1>History</h1>
        {rows.length > 0 && (
          <Choice
            label="Show"
            options={[
              ['rent', 'Rent paid'],
              ['water', 'Water paid'],
              ['use', 'Water use'],
            ]}
            value={what}
            onChange={setWhat}
          />
        )}
      </div>
      {!rows.length && <NoUnits />}
      {rows.length > 0 && !units.length && <p className="muted">No unit has an in-house meter.</p>}
      {units.length > 0 && (
        <div className="history">
          <table>
            <thead>
              <tr>
                <th>Unit</th>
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
                        {r && (what === 'use' ? r.um.present === null ? <span className="muted">Not read</span> : r.um.usage : <When row={r} kind={what} />)}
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
