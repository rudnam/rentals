import { t } from '../../i18n';
import { collectingLast, isBilled, kindName, lastWater, paysRent, peso, shortDate, type Row } from './book';
import { useDesk, type Filter, type Sort } from './desk';
import { NoUnits } from './dialogs';
import { Choice, Icon } from './ui';

const filters: Record<Filter, (r: Row) => boolean> = {
  all: () => true,
  rent: (r) => r.rentLeft > 0,
  water: (r) => r.waterLeft > 0,
  overdue: (r) => r.owed > 0,
};
const sorts: Record<Exclude<Sort, 'unit'>, (r: Row) => number> = {
  rent: (r) => (paysRent(r) || r.rentLeft ? r.rentLeft : -1),
  water: (r) => (isBilled(r) ? r.waterLeft : -1),
  overdue: (r) => r.owed,
};

/** The list as filtered and sorted; the details' next and previous follow it too. */
export function useListed(): Row[] {
  const { rows, list } = useDesk();
  const find = list.find.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      filters[list.filter](r) &&
      (!list.property || r.unit.property_id === list.property) &&
      `${r.unit.code} ${r.unit.notes}${r.vacant ? ` ${t('Vacant')}` : ''}`.toLowerCase().includes(find),
  );
  if (list.sort !== 'unit') {
    const by = sorts[list.sort];
    shown.sort((a, b) => (list.up ? by(a) - by(b) : by(b) - by(a)));
  } else if (list.up) shown.reverse();
  return shown;
}

export function Units() {
  const { book, rows, list, setList, selected, open } = useDesk();
  const shown = useListed();
  const most = Math.max(1, ...shown.map((r) => r.owed));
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
  return (
    <>
      <div className="head sticky">
        <h1>{t('Units')}</h1>
        <div className="tools">
          <Choice
            label={t('Show')}
            options={[
              ['all', t('All')],
              ['rent', t('Rent due')],
              ['water', t('Water due')],
              ['overdue', t('Older debt')],
            ]}
            value={list.filter}
            onChange={(filter) => setList({ filter, ...(filter === 'overdue' ? { sort: 'overdue', up: false } : list.sort === 'overdue' && { sort: 'unit', up: false }) })}
          />
          {book.properties.length > 1 && (
            <select aria-label={t('Property')} value={list.property} onChange={(e) => setList({ property: Number(e.target.value) })}>
              <option value={0}>{t('All properties')}</option>
              {book.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <label className="find">
            <Icon name="search" />
            <input
              type="search"
              placeholder={t('Find a unit')}
              aria-label={t('Find a unit')}
              value={list.find}
              onChange={(e) => setList({ find: e.target.value })}
            />
          </label>
        </div>
      </div>
      <div className="unit-row titles">
        {(['unit', 'rent', 'water', 'overdue'] as Sort[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === list.sort}
            className={k === list.sort && list.up ? 'up' : ''}
            onClick={() => setList({ sort: k, up: k === list.sort && !list.up })}
          >
            {{ unit: t('Unit'), rent: t('Rent'), water: t('Water'), overdue: t('Older debt') }[k]}
          </button>
        ))}
      </div>
      <div className="unit-list">
        {shown.map((r) => (
          <button
            key={r.unit.id}
            type="button"
            className="unit-row"
            data-unit={r.unit.id}
            aria-pressed={r.unit.id === selected}
            onClick={() => open(r.unit.id === selected ? null : r.unit.id)}
          >
            <strong>{r.unit.code}</strong>
            <Status row={r} kind="rent" />
            <Status row={r} kind="water" />
            <span className={r.owed ? 'owed' : 'owed none'}>
              <i style={{ transform: `scaleX(${r.owed / most})` }} />
              <b data-label={t('Older debt')}>{r.owed ? peso(r.owed) : t('None')}</b>
            </span>
          </button>
        ))}
        {!shown.length && <p className="muted no-match">{t('No units match.')}</p>}
      </div>
    </>
  );
}

function Status({ row: r, kind }: { row: Row; kind: 'rent' | 'water' }) {
  const { book, month } = useDesk();
  // Until this month's water is billed, last month's is what's being paid.
  const last = kind === 'water' ? lastWater(book, month, r) : undefined;
  const settled = last && !last.left ? last : undefined;
  const c = kind === 'rent' ? { ...r.um.rent_charge, left: r.rentLeft } : { ...(settled ?? r.um.water_charge), left: r.waterLeft };
  const unbilled = !c.due || (!settled && !!collectingLast(book, month));
  const none =
    kind === 'rent'
      ? r.vacant
        ? t('Vacant')
        : !c.due && !c.left && t('No rent set')
      : r.vacant
        ? ' '
        : r.um.water !== 'billed'
          ? t('Not billed')
          : unbilled && !c.left && (r.um.present === null ? t('Not read yet') : t('No bill yet'));
  if (r.short && kind === 'rent') return <span className="status">{t('{amount} received', { amount: peso(c.paid) })}</span>;
  if (none && !c.paid) return <span className="status muted">{none}</span>;
  return (
    <span className={`status ${c.left ? 'due' : 'paid'}`} data-kind={kindName(kind)}>
      {c.left ? (
        t('{amount} due', { amount: peso(c.left) })
      ) : (
        <>
          <Icon name="check" />
          {shortDate(c.paid_on) || t('Paid')}
        </>
      )}
    </span>
  );
}
