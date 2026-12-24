import type { KeyboardEvent } from 'react';
import { hasMeter, isLow, peso, sections, type Row } from './book';
import { useDesk } from './desk';
import { MeterDialog, NoMeters, NoUnits } from './dialogs';
import { Choice, NumberInput } from './ui';

export function Water() {
  const { book, month, rows, current, waterTab, setWaterTab, tap } = useDesk();
  const meters = rows.filter(hasMeter);
  const setBill = (name: string, change: { usage?: number; amount?: number }) =>
    tap((b) => {
      const m = b.months.at(-1)!;
      return ['PUT', `/months/${m.id}/bills`, { bills: m.bills.map((x) => (x.name === name ? { ...x, ...change } : x)) }];
    });
  if (!meters.length) {
    return (
      <>
        <div className="head">
          <h1>Water</h1>
        </div>
        {rows.length ? <NoMeters title="No in-house meters" /> : <NoUnits />}
      </>
    );
  }
  return (
    <>
      <div className="head">
        <h1>Water</h1>
        <Choice
          className="phone-only"
          label="Show"
          options={[
            ['meters', 'Meters'],
            ['bills', `${book.water_provider} bills`],
          ]}
          value={waterTab}
          onChange={setWaterTab}
        />
      </div>
      <div className="water-page" data-tab={waterTab}>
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
        <div className="bills">
          <h2>{book.water_provider} bills</h2>
          <div className="bill titles" aria-hidden="true">
            <span />
            <span>Amount (₱)</span>
            <span>cu.m</span>
          </div>
          {month.bills.map((b) => (
            <div key={b.name} className="bill">
              <strong>{b.name}</strong>
              <NumberInput
                aria-label={`${b.name} amount`}
                value={b.amount || null}
                clearable
                disabled={!current}
                onSave={(n) => setBill(b.name, { amount: n ?? 0 })}
              />
              <NumberInput
                aria-label={`${b.name} cu.m`}
                value={b.usage || null}
                clearable
                disabled={!current}
                onSave={(n) => setBill(b.name, { usage: n ?? 0 })}
              />
            </div>
          ))}
          <dl className="totals">
            <div>
              <dt>Total bill</dt>
              <dd>{peso(month.total_bill, true)}</dd>
            </div>
            <div>
              <dt>In-house cu.m</dt>
              <dd>{month.usage}</dd>
            </div>
            <div>
              <dt>Rate per cu.m</dt>
              <dd>{peso(month.rate, true)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </>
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
        aria-label={`Present reading for ${unit.code}`}
        placeholder="Present"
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
      <span className="muted">was {um.previous}</span>
      {low ? (
        <button type="button" className="text warn" onClick={() => ask(<MeterDialog row={r} />)}>
          Check this
        </button>
      ) : um.water === 'common' ? (
        <span className="muted">Not billed</span>
      ) : r.vacant ? (
        <span className="muted">Vacant</span>
      ) : (
        <b>{um.present === null ? '' : peso(um.water_charge.due, true)}</b>
      )}
    </div>
  );
}
