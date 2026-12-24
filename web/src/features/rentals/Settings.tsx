import { useState } from 'react';
import { api, type Access, type Owner } from '../../api';
import { setTheme, theme } from '../../theme';
import { count, peso } from './book';
import { useDesk } from './desk';
import { MainMeterDialog, PropertyDialog, ProviderDialog, UnitDialog } from './dialogs';
import { Choice, DialogForm, Field, Icon } from './ui';

export interface Account {
  email: string;
  demo: boolean;
  onSignOut: () => void;
  /** Who can open whose records; null in a demo, or until it's loaded. */
  access: Access | null;
  setAccess: (a: Access) => void;
  /** Whose records are open, when they aren't this account's own. */
  owner: Owner | null;
  onOpen: (o: Owner | null) => void;
}

export function Settings({ account }: { account: Account }) {
  const { book, month, rows, ask } = useDesk();
  const { properties } = book;
  const [look, setLook] = useState(theme);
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
              <h2>Appearance</h2>
            </div>
            <Choice
              label="Appearance"
              className="wide"
              options={[
                ['device', 'Same as device'],
                ['light', 'Light'],
                ['dark', 'Dark'],
              ]}
              value={look}
              onChange={(t) => {
                setTheme(t);
                setLook(t);
              }}
            />
          </section>
          <section>
            <div className="section-head">
              <h2>{book.water_provider} bills</h2>
            </div>
            <p className="muted about">The bills you get each month. Together they set the price of water for every tenant.</p>
            {month.bills.map((b) => (
              <button key={b.name} type="button" className="item" onClick={() => ask(<MainMeterDialog name={b.name} />)}>
                <strong>Bill {b.name}</strong>
                <b className="edit">Edit</b>
              </button>
            ))}
            <button type="button" className="item" onClick={() => ask(<ProviderDialog />)}>
              <span className="muted">Water company</span>
              <b>{book.water_provider}</b>
            </button>
            <button type="button" className="btn quiet add" onClick={() => ask(<MainMeterDialog />)}>
              <Icon name="plus" />
              Add a bill
            </button>
          </section>
          {account.access && !account.owner && <Sharing account={account} access={account.access} />}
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

/** Who can open these records, and whose this account can. */
function Sharing({ account, access }: { account: Account; access: Access }) {
  const { ask } = useDesk();
  return (
    <section>
      <div className="section-head">
        <h2>People who can help</h2>
      </div>
      <p className="muted about">They sign in with their own account, and can see and change your records.</p>
      {access.helpers.map((email) => (
        <div key={email} className="item">
          <span className="email">{email}</span>
          <button type="button" className="btn" aria-label={`Remove ${email}`} onClick={() => ask(<RemoveHelperDialog email={email} onDone={account.setAccess} />)}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="btn quiet add" onClick={() => ask(<HelperDialog onDone={account.setAccess} />)}>
        <Icon name="plus" />
        Add a person
      </button>
      {access.owners.map((o) => (
        <div key={o.id} className="item">
          <span className="email">{o.email} lets you open their records</span>
          <button type="button" className="btn" onClick={() => account.onOpen(o)}>
            Open
          </button>
        </div>
      ))}
    </section>
  );
}

function HelperDialog({ onDone }: { onDone: (a: Access) => void }) {
  return (
    <DialogForm title="Add a person" save="Let them in" onSave={async (v) => onDone(await api.addHelper(v.email))}>
      <p className="muted">They’ll be able to see and change everything in your records. They can’t change your password, and you can remove them at any time.</p>
      <div className="fields">
        <Field wide label="Their email address" name="email" type="email" required maxLength={254} />
      </div>
    </DialogForm>
  );
}

function RemoveHelperDialog({ email, onDone }: { email: string; onDone: (a: Access) => void }) {
  return (
    <DialogForm title="Remove this person?" save="Remove" onSave={async () => onDone(await api.removeHelper(email))}>
      <p className="muted">{email} won’t be able to open your records any more.</p>
    </DialogForm>
  );
}
