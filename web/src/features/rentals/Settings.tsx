import { count, peso } from './book';
import { useDesk } from './desk';
import { MainMeterDialog, PropertyDialog, ProviderDialog, UnitDialog } from './dialogs';
import { Icon } from './ui';

export interface Account {
  email: string;
  demo: boolean;
  onSignOut: () => void;
}

export function Settings({ account }: { account: Account }) {
  const { book, month, rows, ask } = useDesk();
  const { properties } = book;
  return (
    <>
      <div className="head">
        <h1>Settings</h1>
      </div>
      <div className="two settings">
        <section>
          <div className="section-head">
            <h2>Units</h2>
            {properties.length > 0 && (
              <button type="button" className="btn" onClick={() => ask(<UnitDialog />)}>
                <Icon name="plus" />
                Add unit
              </button>
            )}
          </div>
          {!properties.length && <p className="muted">Start with a property, such as a building. Its units go inside it.</p>}
          {properties.map((p) => {
            const units = rows.filter((r) => r.unit.property_id === p.id);
            return (
              <details key={p.id} name="property" open={properties.length === 1 || undefined}>
                <summary>
                  <strong>{p.name}</strong>
                  <span className="muted">{count(units.length, 'unit')}</span>
                  <Icon name="next" />
                </summary>
                {units.map((r) => (
                  <button key={r.unit.id} type="button" className="item" onClick={() => ask(<UnitDialog row={r} />)}>
                    <strong>{r.unit.code}</strong>
                    <b>{r.vacant ? 'Vacant' : r.unit.rent ? peso(r.unit.rent + r.unit.extra) : 'No rent set'}</b>
                  </button>
                ))}
                <div className="item">
                  <button type="button" className="text" onClick={() => ask(<UnitDialog propertyId={p.id} />)}>
                    Add a unit here
                  </button>
                  <button type="button" className="text" onClick={() => ask(<PropertyDialog property={p} />)}>
                    Edit property
                  </button>
                </div>
              </details>
            );
          })}
          <button type="button" className="btn quiet add" onClick={() => ask(<PropertyDialog />)}>
            <Icon name="plus" />
            Add property
          </button>
        </section>
        <div className="column">
          <section>
            <div className="section-head">
              <h2>Water</h2>
            </div>
            <button type="button" className="item" onClick={() => ask(<ProviderDialog />)}>
              <span className="muted">Provider</span>
              <b>{book.water_provider}</b>
            </button>
            {month.bills.map((b) => (
              <button key={b.name} type="button" className="item" onClick={() => ask(<MainMeterDialog name={b.name} />)}>
                <span className="muted">Main meter</span>
                <b>{b.name}</b>
              </button>
            ))}
            <button type="button" className="btn quiet add" onClick={() => ask(<MainMeterDialog />)}>
              <Icon name="plus" />
              Add main meter
            </button>
          </section>
          <section>
            <div className="section-head">
              <h2>Account</h2>
            </div>
            <div className="item">
              <span className="email">{account.demo ? 'Demo' : account.email}</span>
              <button type="button" className="btn" onClick={account.onSignOut}>
                {account.demo ? 'End demo' : 'Sign out'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
