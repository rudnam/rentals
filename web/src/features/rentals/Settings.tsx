import { useState } from 'react';
import { api, type Access, type Owner } from '../../api';
import { t } from '../../i18n';
import { language, languages, setLanguage } from '../../language';
import { setTheme, theme } from '../../theme';
import { useUnseen } from '../../updates';
import { count, peso } from './book';
import { useDesk } from './desk';
import { MainMeterDialog, PropertyDialog, ProviderDialog, UnitDialog } from './dialogs';
import { WhatsNew } from './WhatsNew';
import { Choice, DialogForm, Field, Icon } from './ui';

export interface Account {
  email: string;
  onSignOut: () => void;
  /** Who can open whose records; null until it's loaded. */
  access: Access | null;
  setAccess: (a: Access) => void;
  /** Whose records are open, when they aren't this account's own. */
  owner: Owner | null;
  onOpen: (o: Owner | null) => void;
}

export function Settings({ account }: { account: Account }) {
  const { book, month, rows, ask, go } = useDesk();
  const { properties } = book;
  const unseen = useUnseen();
  const [look, setLook] = useState(theme);
  return (
    <>
      <div className="head">
        <h1>{t('Settings')}</h1>
        <button type="button" className={unseen ? 'btn has-new' : 'btn'} onClick={() => ask(<WhatsNew />)}>
          {t('What’s new')}
        </button>
      </div>
      <div className="two settings">
        <section>
          <div className="section-head">
            <h2>{t('Units')}</h2>
            {properties.length > 0 && (
              <button type="button" className="btn" onClick={() => ask(<UnitDialog />)}>
                <Icon name="plus" />
                {t('Add unit')}
              </button>
            )}
          </div>
          {!properties.length && <p className="muted">{t('Start with a property, such as a building. Its units go inside it.')}</p>}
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
                    <b>{r.vacant ? t('Vacant') : r.short ? t('Short stays') : r.unit.rent ? peso(r.unit.rent + r.unit.extra) : t('No rent set')}</b>
                  </button>
                ))}
                <div className="item">
                  <button type="button" className="text" onClick={() => ask(<UnitDialog propertyId={p.id} />)}>
                    {t('Add a unit here')}
                  </button>
                  <button type="button" className="text" onClick={() => ask(<PropertyDialog property={p} />)}>
                    {t('Edit property')}
                  </button>
                </div>
              </details>
            );
          })}
          <button type="button" className="btn quiet add" onClick={() => ask(<PropertyDialog />)}>
            <Icon name="plus" />
            {t('Add property')}
          </button>
        </section>
        <div className="column">
          <section>
            <div className="section-head">
              <h2>{t('Language')}</h2>
            </div>
            <Choice label={t('Language')} className="wide" options={languages} value={language()} onChange={setLanguage} />
          </section>
          <section>
            <div className="section-head">
              <h2>{t('Appearance')}</h2>
            </div>
            <Choice
              label={t('Appearance')}
              className="wide"
              options={[
                ['device', t('Same as device')],
                ['light', t('Light')],
                ['dark', t('Dark')],
              ]}
              value={look}
              onChange={(l) => {
                setTheme(l);
                setLook(l);
              }}
            />
          </section>
          <section>
            <div className="section-head">
              <h2>{t('{company} bills', { company: book.water_provider })}</h2>
            </div>
            <p className="muted about">{t('The bills you get each month. Together they set the price of water for every tenant.')}</p>
            {month.bills.map((b) => (
              <button key={b.name} type="button" className="item" onClick={() => ask(<MainMeterDialog name={b.name} />)}>
                <strong>{t('Bill {name}', { name: b.name })}</strong>
                <b className="edit">{t('Edit')}</b>
              </button>
            ))}
            <button type="button" className="item" onClick={() => ask(<ProviderDialog />)}>
              <span className="muted">{t('Water company')}</span>
              <b>{book.water_provider}</b>
            </button>
            <button type="button" className="btn quiet add" onClick={() => ask(<MainMeterDialog />)}>
              <Icon name="plus" />
              {t('Add a bill')}
            </button>
          </section>
          <section>
            <div className="section-head">
              <h2>{t('Spreadsheet copy')}</h2>
            </div>
            <p className="muted about">{t('A sheet for each month, laid out like the water computation, with the slips and payments. It opens in Google Sheets and Excel.')}</p>
            {/* A plain link, which more of the browsers inside other apps can download. */}
            <a className="btn" href={api.exportLink()} download>
              {t('Download')}
            </a>
          </section>
          <section>
            <div className="section-head">
              <h2>{t('History')}</h2>
            </div>
            <button type="button" className="item" onClick={() => go('changes')}>
              <strong>{t('Changes')}</strong>
              <Icon name="next" />
            </button>
          </section>
          {account.access && !account.owner && <Sharing account={account} access={account.access} />}
          <section>
            <div className="section-head">
              <h2>{t('Account')}</h2>
            </div>
            <div className="item">
              <span className="email">{account.email}</span>
              <button type="button" className="btn" onClick={account.onSignOut}>
                {t('Sign out')}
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
        <h2>{t('Admins')}</h2>
      </div>
      <p className="muted about">{t('An admin signs in with their own account, and can see and change all your records.')}</p>
      {access.helpers.map((email) => (
        <div key={email} className="item">
          <span className="email">{email}</span>
          <button type="button" className="btn" aria-label={t('Remove {name}', { name: email })} onClick={() => ask(<RemoveHelperDialog email={email} onDone={account.setAccess} />)}>
            {t('Remove')}
          </button>
        </div>
      ))}
      <button type="button" className="btn quiet add" onClick={() => ask(<HelperDialog onDone={account.setAccess} />)}>
        <Icon name="plus" />
        {t('Add an admin')}
      </button>
      {access.owners.map((o) => (
        <div key={o.id} className="item">
          <span className="email">{t('{email} made you an admin', { email: o.email })}</span>
          <button type="button" className="btn" onClick={() => account.onOpen(o)}>
            {t('Open')}
          </button>
        </div>
      ))}
    </section>
  );
}

function HelperDialog({ onDone }: { onDone: (a: Access) => void }) {
  return (
    <DialogForm title={t('Add an admin')} save={t('Add admin')} onSave={async (v) => onDone(await api.addHelper(v.email))}>
      <p className="muted">{t('They’ll be able to see and change everything in your records. They can’t change your password, and you can remove them at any time.')}</p>
      <div className="fields">
        <Field wide label={t('Their email address')} name="email" type="email" required maxLength={254} />
      </div>
    </DialogForm>
  );
}

function RemoveHelperDialog({ email, onDone }: { email: string; onDone: (a: Access) => void }) {
  return (
    <DialogForm title={t('Remove this admin?')} save={t('Remove admin')} onSave={async () => onDone(await api.removeHelper(email))}>
      <p className="muted">{t('{email} won’t be able to open your records any more.', { email })}</p>
    </DialogForm>
  );
}
