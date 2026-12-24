// One small form for each thing the owner sets up or records.
import { useState } from 'react';
import type { BookChange } from '../../api';
import { t } from '../../i18n';
import {
  datesLabel,
  depositText,
  finalWater,
  hasMeter,
  inputDate,
  kindName,
  missing,
  monthChoices,
  monthLabel,
  nextDates,
  nextMonth,
  owing,
  paysRent,
  peso,
  shortDate,
  sum,
  today,
  type Book,
  type Month,
  type MonthDates,
  type OverdueItem,
  type Payment,
  type Property,
  type Row,
  type Tenancy,
  type Unit,
} from './book';
import { useDesk } from './desk';
import { ImportSheet } from './Import';
import { Empty, DialogForm, Field, Icon, MoneyField, toNumber, type Values } from './ui';

const num = (s: string | undefined) => toNumber(s ?? '') ?? 0;
/** The change that takes back the last thing added. */
const removeLast =
  (path: string, list: (b: Book) => { id: number }[]) =>
  (_: Book, after: Book): BookChange[] => [['DELETE', `${path}/${Math.max(...list(after).map((x) => x.id))}`]];
export const undoPayment = removeLast('/payments', (b) => b.payments);
export const undoMonth = removeLast('/months', (b) => b.months);

// ---------- money ----------

/** For one unit from its details, or any unit from Home: first who paid, then for what. */
export function PaymentDialog({ unitId, owingKey }: { unitId?: number; owingKey?: string }) {
  const { rows } = useDesk();
  const [unit, setUnit] = useState(unitId);
  const row = rows.find((r) => r.unit.id === unit);
  if (!row) return <WhoPaid onPick={setUnit} />;
  return <PaymentForm row={row} owingKey={owingKey} onBack={unitId ? undefined : () => setUnit(undefined)} />;
}

function WhoPaid({ onPick }: { onPick: (unitId: number) => void }) {
  const { book, month, rows, ask } = useDesk();
  const [find, setFind] = useState('');
  const text = find.trim().toLowerCase();
  const list = rows
    .map((r) => ({ r, unpaid: sum(owing(book, r, month).filter((o) => o.key !== 'next'), (o) => o.left) }))
    .filter(({ r, unpaid }) => unpaid || paysRent(r))
    .filter(({ r }) => r.unit.code.toLowerCase().includes(text));
  return (
    <div className="who-paid">
      <div className="dialog-top">
        <h2 id="dialog-title">{t('Who paid?')}</h2>
        <button type="button" className="text" onClick={() => ask(null)}>
          {t('Cancel')}
        </button>
      </div>
      <input type="search" aria-label={t('Find a unit')} placeholder={t('Find a unit')} autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
      <ul>
        {list.map(({ r, unpaid }) => (
          <li key={r.unit.id}>
            <button type="button" className="item" onClick={() => onPick(r.unit.id)}>
              <strong>{r.unit.code}</strong>
              {unpaid ? (
                <b className="due">{t('{amount} unpaid', { amount: peso(unpaid) })}</b>
              ) : (
                <span className="muted">{r.um.rent_charge.paid_on ? t('Rent paid {date}', { date: shortDate(r.um.rent_charge.paid_on) }) : t('Rent paid')}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {!list.length && <p className="muted">{text ? t('No unit has that name.') : t('No unit has rent or water to pay yet.')}</p>}
    </div>
  );
}

function PaymentForm({ row, owingKey, onBack }: { row: Row; owingKey?: string; onBack?: () => void }) {
  const { book, month, save, ask } = useDesk();
  const list = owing(book, row, month);
  const [key, setKey] = useState(owingKey ?? list[0]?.key ?? '');
  const item = list.find((o) => o.key === key);
  const [amount, setAmount] = useState(item ? String(item.left) : '');
  const [warned, setWarned] = useState(false);
  const { code } = row.unit;
  const next = item?.key === 'next' ? nextMonth(book) : undefined;
  const unfinishedMonth = missing(month);

  if (!list.length) {
    const from = nextDates(month);
    return (
      <>
        <h2 id="dialog-title">{t('{unit} payment', { unit: code })}</h2>
        <p>
          {t('Nothing is owed now. You can record rent for {dates} from {date}.', { dates: datesLabel(from), date: shortDate(from.starts_on) })}
        </p>
        <div className="dialog-buttons">
          <button type="button" className="btn" onClick={onBack ?? (() => ask(null))}>
            {onBack ? t('Back') : t('Close')}
          </button>
        </div>
      </>
    );
  }

  async function record(v: Values) {
    const input = { unit_id: row.unit.id, overdue_id: item?.overdue?.id ?? null, kind: item?.kind ?? '', amount: num(v.amount), paid_on: v.paid_on };
    const done = t('{unit} {amount} recorded', { unit: code, amount: peso(input.amount) });
    if (!next) return save(['POST', '/payments', input], done, undoPayment);
    if (unfinishedMonth && !warned) {
      setWarned(true);
      throw new Error(t('{dates} isn’t finished: {left}. Its water bills would be wrong.', { dates: monthLabel(month), left: unfinishedMonth }));
    }
    await save(['POST', '/months', next]);
    setKey('rent'); // what it is from here on, if the payment is refused
    return save(['POST', '/payments', input], `${done}, ${t('{dates} started', { dates: datesLabel(next) })}`, (b, after) => [...undoPayment(b, after), ...undoMonth(b, after)]);
  }
  return (
    <DialogForm title={t('{unit} payment', { unit: code })} save={next && warned ? t('Save anyway') : t('Save payment')} onSave={record} onBack={onBack}>
      <fieldset className="picks">
        <legend>{t('Which was paid?')}</legend>
        {list.map((o) => (
          <label key={o.key}>
            <input
              type="radio"
              name="for"
              checked={o.key === key}
              onChange={() => {
                setKey(o.key);
                setAmount(String(o.left));
              }}
            />
            <span>{o.label}</span>
            <b>{peso(o.left)}</b>
          </label>
        ))}
      </fieldset>
      <div className="fields">
        <Field label={t('Date paid')} name="paid_on" type="date" defaultValue={today()} required />
        <MoneyField label={t('Amount (₱)')} name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      </div>
      {next && <p className="hint">{t('This also starts {dates}.', { dates: datesLabel(next) })}</p>}
    </DialogForm>
  );
}

export function EditPaymentDialog({ payment: p, code }: { payment: Payment; code: string }) {
  const { save } = useDesk();
  const old = { unit_id: p.unit_id, overdue_id: p.overdue_id, kind: p.kind, amount: p.amount, paid_on: p.paid_on };
  // Free text dates can't be put back.
  const canUndo = inputDate(p.paid_on) !== '';
  return (
    <DialogForm
      title={p.kind === 'rent' ? t('{unit} rent payment', { unit: code }) : t('{unit} water payment', { unit: code })}
      save={t('Save payment')}
      onSave={(v) =>
        save(
          ['PUT', `/payments/${p.id}`, { ...old, amount: num(v.amount), paid_on: v.paid_on }],
          t('Payment saved'),
          canUndo ? () => [['PUT', `/payments/${p.id}`, old]] : undefined,
        )
      }
      remove={t('Remove payment')}
      onRemove={() => save(['DELETE', `/payments/${p.id}`], t('Payment removed'), canUndo ? () => [['POST', '/payments', old]] : undefined)}
    >
      <div className="fields">
        <Field label={t('Date paid')} name="paid_on" type="date" defaultValue={inputDate(p.paid_on)} required />
        <MoneyField label={t('Amount (₱)')} name="amount" defaultValue={p.amount} required />
      </div>
    </DialogForm>
  );
}

export function OverdueDialog({ row, item }: { row: Row; item?: OverdueItem }) {
  const { month, save } = useDesk();
  const [kind, setKind] = useState<string>(item?.kind ?? 'rent');
  const old = item && { unit_id: item.unit_id, kind: item.kind, month: item.month, amount: item.left, note: item.note };
  const partPaid = item && item.left < item.amount;
  const input = (v: Values) => ({ unit_id: row.unit.id, kind, month: v.month, amount: num(v.amount), note: v.note });
  return (
    <DialogForm
      title={
        item
          ? t('Edit {name}', { name: t('{kind} for {month}', { kind: kindName(item.kind).toLowerCase(), month: item.month }) })
          : t('Add an older debt to {unit}', { unit: row.unit.code })
      }
      save={item ? t('Save') : t('Add debt')}
      onSave={(v) =>
        item
          ? save(['PUT', `/overdue/${item.id}`, input(v)], t('Changes saved'), () => [['PUT', `/overdue/${item.id}`, old]])
          : save(['POST', '/overdue', input(v)], t('Debt added'), removeLast('/overdue', (b) => b.overdue))
      }
      remove={t('Remove item')}
      onRemove={
        item && !partPaid
          ? () =>
              save(
                ['DELETE', `/overdue/${item.id}`],
                t('Item removed'),
                // Only the current tenant's can be added again.
                item.tenancy_id === row.um.tenancy_id ? () => [['POST', '/overdue', old]] : undefined,
              )
          : undefined
      }
    >
      <div className="fields">
        <label>
          {t('Type')}
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="rent">{t('Rent')}</option>
            <option value="water">{t('Water')}</option>
          </select>
        </label>
        <label>
          {t('Month')}
          <select name="month" defaultValue={item?.month}>
            {monthChoices(month, item?.month).map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <MoneyField
          key={item ? 'amount' : kind}
          label={partPaid ? t('Still owed (₱)') : t('Amount (₱)')}
          name="amount"
          defaultValue={item ? item.left : kind === 'rent' ? row.um.rent + row.um.extra || '' : ''}
          required
        />
        <Field label={t('Note')} name="note" defaultValue={item?.note} maxLength={60} />
      </div>
    </DialogForm>
  );
}

// ---------- tenants ----------

export function MoveOutDialog({ row, tenancy }: { row: Row; tenancy?: Tenancy }) {
  const { book, save } = useDesk();
  const { unit, um } = row;
  const meter = hasMeter(row);
  const [reading, setReading] = useState(String(um.present ?? um.previous));
  const [water, setWater] = useState<string | null>(null); // once typed over
  const final = finalWater(book, row, num(reading));
  const owed = water ?? (Number.isInteger(final) ? String(final) : final.toFixed(2));
  const id = unit.id;
  return (
    <DialogForm
      title={t('Move out of {unit}', { unit: unit.code })}
      save={t('Mark as vacant')}
      onSave={(v) =>
        save(
          ['POST', `/units/${id}/move-out`, { date: v.date, reading: num(reading), water_owed: num(v.water), rent_owed: num(v.rent) }],
          t('{unit} is vacant', { unit: unit.code }),
          () => [
            ['POST', `/units/${id}/undo-move`],
            ...(um.present !== null && num(reading) > um.present ? [readingChange(row)] : []),
          ],
        )
      }
    >
      <div className="fields">
        <Field label={t('Move-out date')} name="date" type="date" defaultValue={today()} required wide={!meter} />
        {meter && <MoneyField label={t('Last meter reading')} value={reading} onChange={(e) => setReading(e.target.value)} required />}
        <MoneyField label={t('Rent still owed (₱)')} name="rent" defaultValue={um.rent_charge.left} />
        {um.water === 'billed' && <MoneyField label={t('Water still owed (₱)')} name="water" value={owed} onChange={(e) => setWater(e.target.value)} />}
      </div>
      <p className="hint">
        {tenancy?.deposit && `${depositText(tenancy.deposit)}. `}
        {t('Anything unpaid stays listed under the previous tenant.')}
      </p>
    </DialogForm>
  );
}

/** Puts a unit's reading back as it is in row. */
const readingChange = ({ unit, um }: Row): BookChange => [
  'PUT',
  `/units/${unit.id}/reading`,
  { previous: um.previous, present: um.present, replaced_usage: um.replaced_usage },
];

export function MoveInDialog({ row }: { row: Row }) {
  const { book, save } = useDesk();
  const { unit, um } = row;
  const meter = hasMeter(row);
  const last = book.tenancies.findLast((t) => t.unit_id === unit.id)?.last_reading ?? 0;
  const start = Math.max(um.present ?? um.previous, last);
  const undo = (): BookChange[] => [
    ['POST', `/units/${unit.id}/undo-move`],
    ['PUT', `/units/${unit.id}`, unitInput(unit)],
    ...(um.present !== null ? [readingChange(row)] : []),
  ];
  return (
    <DialogForm
      title={t('Move in to {unit}', { unit: unit.code })}
      save={t('Move in')}
      onSave={(v) =>
        save(
          [
            'POST',
            `/units/${unit.id}/move-in`,
            {
              date: v.date,
              reading: num(v.reading),
              rent: num(v.rent),
              extra: num(v.extra),
              extra_label: v.extra_label ?? '',
              first_rent: v.first ? num(v.first) : null,
              deposit: v.deposit,
            },
          ],
          t('Tenant moved in to {unit}', { unit: unit.code }),
          undo,
        )
      }
    >
      <div className="fields">
        <Field label={t('Move-in date')} name="date" type="date" defaultValue={today()} required wide={!meter} />
        {meter && <MoneyField label={t('Starting reading')} name="reading" defaultValue={start} required />}
        <RentFields unit={unit} />
        <MoneyField label={t('First rent, if partial (₱)')} name="first" />
        <Field label={t('Security deposit')} name="deposit" maxLength={60} />
      </div>
    </DialogForm>
  );
}

/** Rent and any extra charge, which is named once there is one. */
function RentFields({ unit }: { unit?: Unit }) {
  const [extra, setExtra] = useState(unit?.extra ? String(unit.extra) : '');
  return (
    <>
      <MoneyField label={t('Rent (₱)')} name="rent" defaultValue={unit?.rent || ''} />
      <MoneyField label={t('Extra charge (₱)')} name="extra" value={extra} onChange={(e) => setExtra(e.target.value)} />
      {num(extra) > 0 && (
        <Field wide label={t('What the extra charge is for')} name="extra_label" defaultValue={unit?.extra_label} placeholder={t('Motor')} maxLength={20} />
      )}
    </>
  );
}

export function MeterDialog({ row }: { row: Row }) {
  const { save } = useDesk();
  const { unit, um } = row;
  return (
    <DialogForm
      title={t('Was the meter replaced?')}
      save={t('Save meter change')}
      cancel={t('Correct the reading')}
      onSave={async (v) => {
        const [last, start] = [num(v.last), num(v.start)];
        if (last < um.previous) throw new Error(t("The old meter's last reading can't be lower than {n}.", { n: um.previous }));
        if (start > um.present!) throw new Error(t("The new meter can't start above its present reading, {n}.", { n: um.present! }));
        await save(
          ['PUT', `/units/${unit.id}/reading`, { previous: start, present: um.present, replaced_usage: um.replaced_usage + last - um.previous }],
          t('Meter change saved'),
          () => [readingChange(row)],
        );
      }}
    >
      <p>
        {t('{unit} was {previous} last month and now reads {present}. If that’s a typing mistake, go back and correct it.', { unit: unit.code, previous: um.previous, present: um.present! })}
      </p>
      <div className="fields">
        <MoneyField label={t('Old meter, last reading')} name="last" required />
        <MoneyField label={t('New meter, first reading')} name="start" defaultValue={0} required />
      </div>
    </DialogForm>
  );
}

// ---------- set-up ----------

const unitInput = (u: Unit, t?: Tenancy) => ({
  code: u.code,
  property_id: u.property_id,
  section: u.section,
  water: u.water,
  rent: u.rent,
  extra: u.extra,
  extra_label: u.extra_label,
  notes: u.notes,
  moved_in: t?.moved_in ?? '',
  deposit: t?.deposit ?? '',
});

/** The way into a book with no units yet, on every screen that needs them. */
export function NoUnits({ importable }: { importable?: boolean }) {
  const { book, current, ask, goMonth } = useDesk();
  if (!current) {
    return (
      <Empty icon="units" title={t('No units this month')} action={t('Go to the current month')} onAction={() => goMonth(book.months.at(-1)!.id)}>
        {t('Units show from the month they were added.')}
      </Empty>
    );
  }
  const property = book.properties.at(-1);
  return property ? (
    <Empty icon="units" title={t('Add the units in {name}', { name: property.name })} action={t('Add unit')} onAction={() => ask(<UnitDialog propertyId={property.id} />)}>
      {t('With each one’s rent, and how its water is billed.')}
    </Empty>
  ) : (
    <>
      <Empty icon="units" title={t('Add your first property')} action={t('Add property')} onAction={() => ask(<PropertyDialog />)}>
        {t('A building, or any group of units you look after. You’ll add its units next.')}
      </Empty>
      {importable && book.months.length === 1 && (
        <section className="import-later">
          <h2>{t('Or bring in your spreadsheet')}</h2>
          <ImportSheet />
        </section>
      )}
    </>
  );
}

/** For what only units with an in-house meter have. */
export function NoMeters({ title }: { title: string }) {
  const { go } = useDesk();
  return (
    <Empty icon="water" title={title} action={t('Open settings')} onAction={() => go('settings')}>
      {t('Water is worked out for units on a meter of yours. Choose a unit in Settings and set its water to “In-house meter, billed by you”.')}
    </Empty>
  );
}

export function UnitDialog({ row, propertyId }: { row?: Row; propertyId?: number }) {
  const { book, rows, save } = useDesk();
  const unit = row?.unit;
  // Units of one property are mostly alike, so a new one starts from the last.
  const like = unit ?? rows.findLast((r) => r.unit.property_id === (propertyId ?? book.properties[0]?.id))?.unit;
  const tenancy = book.tenancies.find((t) => t.id === row?.um.tenancy_id);
  const [water, setWater] = useState<string>(like?.water ?? 'own');
  const [vacant, setVacant] = useState(row?.vacant ?? false);
  const input = (v: Values) => ({
    code: v.code,
    property_id: Number(v.property_id),
    section: v.section ?? '',
    water,
    rent: num(v.rent),
    extra: num(v.extra),
    extra_label: v.extra_label ?? '',
    notes: v.notes,
    moved_in: v.moved_in ?? '',
    deposit: v.deposit ?? '',
    vacant,
    reading: num(v.reading),
  });
  return (
    <DialogForm
      title={unit ? t('Edit {name}', { name: unit.code }) : t('Add unit')}
      save={unit ? t('Save unit') : t('Add unit')}
      onSave={(v) =>
        unit
          ? save(['PUT', `/units/${unit.id}`, input(v)], t('{name} saved', { name: v.code }), () => [['PUT', `/units/${unit.id}`, unitInput(unit, tenancy)]])
          : save(['POST', '/units', input(v)], t('{name} added', { name: v.code }), removeLast('/units', (b) => b.units))
      }
      remove={t('Remove unit')}
      onRemove={
        unit &&
        (() => save(['DELETE', `/units/${unit.id}`], t('{name} removed', { name: unit.code }), () => [['POST', `/units/${unit.id}/restore`]]))
      }
    >
      <div className="fields">
        <Field label={t('Unit name')} name="code" defaultValue={unit?.code} required maxLength={20} />
        <label>
          {t('Property')}
          <select name="property_id" defaultValue={unit?.property_id ?? propertyId}>
            {book.properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <RentFields unit={unit} />
        {!unit && (
          <label>
            {t('Tenant')}
            <select value={vacant ? 'vacant' : ''} onChange={(e) => setVacant(e.target.value === 'vacant')}>
              <option value="">{t('Occupied')}</option>
              <option value="vacant">{t('Vacant')}</option>
            </select>
          </label>
        )}
        {!vacant && (
          <Field
            label={t('Moved in')}
            name="moved_in"
            defaultValue={tenancy?.moved_in}
            maxLength={30}
            type={inputDate(tenancy?.moved_in ?? '') || !tenancy?.moved_in ? 'date' : 'text'}
            wide={!!unit}
          />
        )}
      </div>
      <details className="more" open={!unit}>
        <summary>
          {t('Water, security deposit and note')}
          <Icon name="next" />
        </summary>
        <div className="fields">
          <label className="wide">
            {t('Water')}
            <select value={water} onChange={(e) => setWater(e.target.value)}>
              <option value="own">{t('Own meter, pays the provider')}</option>
              <option value="billed">{t('In-house meter, billed by you')}</option>
              <option value="common">{t('In-house meter, not billed')}</option>
            </select>
          </label>
          {water !== 'own' && (
            <>
              <Field label={t('Floor or section')} name="section" defaultValue={like?.section} list="sections" maxLength={24} wide={!!unit} />
              <datalist id="sections">
                {[...new Set(rows.map((r) => r.unit.section).filter(Boolean))].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              {!unit && <MoneyField label={t('Starting reading')} name="reading" />}
            </>
          )}
          {!vacant && <Field label={t('Security deposit')} name="deposit" defaultValue={tenancy?.deposit} maxLength={60} />}
          <Field label={t('Note')} name="notes" defaultValue={unit?.notes} maxLength={200} wide={vacant} />
        </div>
      </details>
    </DialogForm>
  );
}

export function PropertyDialog({ property: p }: { property?: Property }) {
  const { save } = useDesk();
  return (
    <DialogForm
      title={p ? t('Edit property') : t('Add property')}
      save={p ? t('Save property') : t('Add property')}
      onSave={(v) =>
        p
          ? save(['PUT', `/properties/${p.id}`, v], t('Property saved'), () => [['PUT', `/properties/${p.id}`, { name: p.name }]])
          : save(['POST', '/properties', v], t('Property added'), removeLast('/properties', (b) => b.properties))
      }
      remove={t('Remove property')}
      onRemove={p && (() => save(['DELETE', `/properties/${p.id}`], t('Property removed'), () => [['POST', '/properties', { name: p.name }]]))}
    >
      <div className="fields">
        <Field wide label={t('Name')} name="name" defaultValue={p?.name} required maxLength={40} />
      </div>
    </DialogForm>
  );
}

export function ProviderDialog() {
  const { book, save } = useDesk();
  const old = { water_provider: book.water_provider };
  return (
    <DialogForm
      title={t('Water provider')}
      save={t('Save provider')}
      onSave={(v) => save(['PUT', '/settings', { water_provider: v.name }], t('Provider saved'), () => [['PUT', '/settings', old]])}
    >
      <div className="fields">
        <Field wide label={t('Name')} name="name" defaultValue={book.water_provider} required maxLength={30} />
      </div>
    </DialogForm>
  );
}

export function MainMeterDialog({ name }: { name?: string }) {
  const { book, month, save } = useDesk();
  const { bills } = month;
  const path = `/months/${month.id}/bills`;
  const undo = (): BookChange[] => [['PUT', path, { bills }]];
  return (
    <DialogForm
      title={name ? t('Edit bill {name}', { name }) : t('Add a {company} bill', { company: book.water_provider })}
      save={name ? t('Save bill') : t('Add bill')}
      onSave={(v) => {
        const next = name
          ? bills.map((b) => (b.name === name ? { ...b, name: v.name } : b))
          : [...bills, { name: v.name, usage: 0, amount: 0 }];
        return save(['PUT', path, { bills: next }], name ? t('Bill saved') : t('Bill added'), undo);
      }}
      remove={t('Remove bill')}
      onRemove={
        name
          ? async () => {
              if (bills.find((b) => b.name === name)?.amount) {
                throw new Error(t('It has an amount this month. Clear that first, or remove it next month.'));
              }
              await save(['PUT', path, { bills: bills.filter((b) => b.name !== name) }], t('Bill removed'), undo);
            }
          : undefined
      }
    >
      <div className="fields">
        <Field wide label={t('Name')} name="name" defaultValue={name} required maxLength={20} />
      </div>
    </DialogForm>
  );
}

// ---------- months ----------

export function DateFields({ dates }: { dates: MonthDates }) {
  return (
    <div className="fields">
      <Field label={t('From')} name="starts_on" type="date" defaultValue={dates.starts_on} required />
      <Field label={t('To')} name="ends_on" type="date" defaultValue={dates.ends_on} required />
      <Field wide label={t('Last day to pay water')} name="cut_off_on" type="date" defaultValue={dates.cut_off_on} required />
    </div>
  );
}

export function StartMonthDialog() {
  const { book, save, goMonth } = useDesk();
  const last = book.months.at(-1)!;
  const left = missing(last);
  return (
    <DialogForm
      title={t('Start a new month')}
      save={t('Start month')}
      cancel={t('Not yet')}
      onSave={async (v) => {
        const after = await save(['POST', '/months', v], t('New month started'), undoMonth);
        goMonth(after.months.at(-1)!.id);
      }}
    >
      <p>{t('Present readings become the previous readings, and unpaid rent moves to each unit’s “Owed from before”. Unpaid water can still be paid until the new month’s date.')}</p>
      {left && (
        <p className="error">
          {t('{dates} isn’t finished: {left}. Its water bills would be wrong.', { dates: monthLabel(last), left })}
        </p>
      )}
      <DateFields dates={nextDates(last)} />
    </DialogForm>
  );
}

function DatesDialog({ month: m }: { month: Month }) {
  const { save } = useDesk();
  const old = { starts_on: inputDate(m.starts_on), ends_on: inputDate(m.ends_on), cut_off_on: inputDate(m.cut_off_on) };
  const undo = old.starts_on && old.cut_off_on ? (): BookChange[] => [['PUT', `/months/${m.id}`, old]] : undefined;
  return (
    <DialogForm title={t('Change dates')} save={t('Save dates')} onSave={(v) => save(['PUT', `/months/${m.id}`, v], t('Dates saved'), undo)}>
      <DateFields dates={old} />
    </DialogForm>
  );
}

export function MonthsDialog() {
  const { book, month, ask, goMonth, tap } = useDesk();
  const latest = book.months.at(-1)!;
  // A month started by mistake can go while nothing has been put in it.
  const untouched =
    book.months.length > 1 &&
    !book.payments.some((p) => p.month_id === latest.id) &&
    latest.bills.every((b) => !b.amount && !b.usage) &&
    latest.units.every((u) => u.present === null);
  const dates = { starts_on: latest.starts_on, ends_on: latest.ends_on, cut_off_on: latest.cut_off_on };
  return (
    <>
      <h2 id="dialog-title">{t('Months')}</h2>
      <div className="month-list">
        {[...book.months].reverse().map((m) => (
          <button
            key={m.id}
            type="button"
            aria-current={m.id === month.id}
            onClick={() => {
              goMonth(m.id);
              ask(null);
            }}
          >
            {monthLabel(m)}
            <small>{m.total_bill ? t('{amount} water', { amount: peso(m.total_bill) }) : t('Not billed yet')}</small>
          </button>
        ))}
      </div>
      <div className="dialog-buttons">
        <button type="button" className="btn main" onClick={() => ask(<StartMonthDialog key="start" />)}>
          {t('Start {dates}', { dates: datesLabel(nextDates(latest)) })}
        </button>
        <button type="button" className="btn" onClick={() => ask(<DatesDialog key="dates" month={latest} />)}>
          {t('Change dates of {dates}', { dates: monthLabel(latest) })}
        </button>
        {untouched && (
          <button
            type="button"
            className="btn remove"
            onClick={() => {
              void tap(['DELETE', `/months/${latest.id}`], t('{name} removed', { name: monthLabel(latest) }), () => [['POST', '/months', dates]]);
              ask(null);
            }}
          >
            {t('Remove {name}', { name: monthLabel(latest) })}
          </button>
        )}
        <button type="button" className="btn" onClick={() => ask(null)}>
          {t('Close')}
        </button>
      </div>
    </>
  );
}
