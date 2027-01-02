import { useEffect, type CSSProperties } from 'react';
import { t } from '../../i18n';
import { byProperty, dueNow, floors, isBilled, paysRent, peso, shortCodes, sum, type Row } from './book';
import { useDesk, type Filter } from './desk';
import { NoUnits } from './dialogs';
import { Months } from './Months';
import { Choice, Icon } from './ui';

const filters: Record<Filter, (r: Row) => boolean> = {
  all: () => true,
  owes: (r) => dueNow(r) > 0,
  overdue: (r) => r.owed > 0,
};

/** The units as filtered; the details' next and previous follow them too. */
export function useListed(): Row[] {
  const { rows, list } = useDesk();
  const shown = rows.filter(filters[list.filter]);
  return list.filter === 'overdue' ? shown.sort((a, b) => b.owed - a.owed) : shown;
}

export function Units() {
  const { book, rows, list, setList } = useDesk();
  const shown = useListed();
  const { property } = list;
  // From a property on Home, to its units.
  useEffect(() => {
    if (!property) return;
    document.getElementById(`property-${property}`)?.scrollIntoView({ block: 'start' });
    setList({ property: 0 });
  }, [property]);
  if (!rows.length) {
    return (
      <>
        <div className="head">
          <h1>{t('Units')}</h1>
        </div>
        <NoUnits />
      </>
    );
  }
  const owes = rows.filter(filters.owes).length;
  return (
    <>
      <div className="head">
        <h1>{t('Units')}</h1>
        <Choice
          label={t('Show')}
          className="small"
          options={[
            ['now', t('Now')],
            ['months', t('By month')],
          ]}
          value={list.table ? 'months' : 'now'}
          onChange={(to) => setList({ table: to === 'months' ? 'rent' : '' })}
        />
        {list.table ? (
          <Choice
            label={t('By month')}
            className="wide"
            options={[
              ['rent', t('Rent')],
              ['amounts', t('Amounts')],
              ['water', t('Water')],
            ]}
            value={list.table}
            onChange={(table) => setList({ table })}
          />
        ) : (
          <Choice
            label={t('Show')}
            className="wide filter"
            options={[
              ['all', t('All')],
              ['owes', owes ? `${t('Owes')} ${owes}` : t('Owes')],
              ['overdue', t('Older debt')],
            ]}
            value={list.filter}
            onChange={(filter) => setList({ filter })}
          />
        )}
      </div>
      {list.table ? <Months key={list.table} kind={list.table} /> : list.filter === 'overdue' ? <Debts list={shown} /> : <Tiles list={shown} all={byProperty(book, rows)} />}
      {!list.table && !shown.length && <p className="muted no-match">{list.filter === 'owes' ? t('Everyone has paid') : t('No units match.')}</p>}
    </>
  );
}

/** Each property floor by floor, the top one first. */
function Tiles({ list, all }: { list: Row[]; all: ReturnType<typeof byProperty> }) {
  const { list: shown } = useDesk();
  return all.map((p) => {
    const codes = shortCodes(p.rows);
    const rows = p.rows.filter((r) => list.includes(r));
    if (!rows.length) return null;
    const levels = floors(p.rows);
    const across = Math.min(6, Math.max(3, ...levels.map(([, l]) => l.length)));
    // Filtered, the few left stand together.
    const drawn = shown.filter === 'all' && levels.length > 1 ? levels.map(([, l]) => l) : [rows];
    return (
      <section key={p.id} id={`property-${p.id}`} className="building" style={{ '--across': across } as CSSProperties}>
        <h2>{p.name}</h2>
        {drawn.map((l) => (
          <div key={l[0].unit.id} className="floor">
            {l.map((r) => (
              <Tile key={r.unit.id} row={r} code={codes.get(r.unit.id)!} />
            ))}
          </div>
        ))}
      </section>
    );
  });
}

function Tile({ row: r, code }: { row: Row; code: string }) {
  const { open, selected } = useDesk();
  const due = dueNow(r);
  const pays = paysRent(r) || isBilled(r);
  const [kind, text, says] = due
    ? [r.rentLeft > 0 ? 'owes-rent' : 'owes-water', Math.round(due).toLocaleString('en-PH'), t('{amount} due', { amount: peso(due) })]
    : r.vacant
      ? ['vacant', t('Vacant'), t('Vacant')]
      : r.short
        ? ['', Math.round(r.rent.paid).toLocaleString('en-PH'), t('{amount} received', { amount: peso(r.rent.paid) })]
        : pays
          ? ['settled', <Icon name="check" />, t('Paid')]
          : ['plain', '', t('No rent set')];
  return (
    <button type="button" className={`tile ${kind}`} data-unit={r.unit.id} aria-pressed={r.unit.id === selected} aria-label={`${r.unit.code}, ${says}`} onClick={() => open(r.unit.id === selected ? null : r.unit.id)}>
      <strong>{code}</strong>
      <span>{text}</span>
    </button>
  );
}

/** What's still owed from long ago, the most first. */
function Debts({ list }: { list: Row[] }) {
  const { open, selected } = useDesk();
  if (!list.length) return null;
  return (
    <>
      <div className="box debts">
        {list.map((r) => (
          <button key={r.unit.id} type="button" className="item" data-unit={r.unit.id} aria-pressed={r.unit.id === selected} onClick={() => open(r.unit.id === selected ? null : r.unit.id)}>
            <strong>{r.unit.code}</strong>
            <b>{peso(r.owed)}</b>
            <Icon name="next" />
          </button>
        ))}
      </div>
      <p className="line-total">
        <span>{t('Total')}</span>
        <b>{peso(sum(list, (r) => r.owed))}</b>
      </p>
    </>
  );
}
