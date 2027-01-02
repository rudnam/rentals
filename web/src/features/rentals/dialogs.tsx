// One small form for each thing the owner sets up or records.
import { useState, type ReactNode } from 'react';
import type { BookChange } from '../../api';
import { t } from '../../i18n';
import {
  alreadyPaid,
  datesLabel,
  depositText,
  dueItems,
  dueNow,
  finalWater,
  hasMeter,
  guess,
  inputDate,
  isCurrent,
  kindName,
  partLabel,
  missing,
  monthChoices,
  monthLabel,
  nextDates,
  nextMonth,
  owing,
  paysRent,
  peso,
  received,
  rentName,
  round2,
  rowsOf,
  setSure,
  shortDate,
  sum,
  today,
  unclosed,
  usedBefore,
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
import { CopyLink } from '../../components/CopyLink';
import { useDesk } from './desk';
import { ImportSheet } from './Import';
import { BigAmount, Choice, DialogTop, Empty, DialogForm, Field, Icon, MoneyField, toNumber, type Values } from './ui';

const num = (s: string | undefined) => toNumber(s ?? '') ?? 0;
/** The change that takes back the last thing added. */
const removeLast =
  (path: string, list: (b: Book) => { id: number }[]) =>
  (_: Book, after: Book): BookChange[] => [['DELETE', `${path}/${Math.max(...list(after).map((x) => x.id))}`]];
/** A payment can have started a month too. */
export function undoPayment(before: Book, after: Book): BookChange[] {
  const first = after.payments.find((p) => !before.payments.some((x) => x.id === p.id))!; // the rest go with it
  const started = before.months.at(-1)!.id !== after.months.at(-1)!.id;
  return [['DELETE', `/payments/${first.id}`], ...(started ? undoMonth(before, after) : [])];
}
/** Everything a unit has to pay now, in one tap. */
export function PaidButton({ row: r }: { row: Row }) {
  const { book, tap } = useDesk();
  const [busy, setBusy] = useState(false);
  const amount = dueNow(r);
  const { code } = r.unit;
  const pay = async () => {
    setBusy(true);
    await tap(
      ['POST', '/payments', { unit_id: r.unit.id, items: dueItems(book, book.months.at(-1)!, r), amount, paid_on: today(), note: '' }],
      t('{unit} {amount} recorded', { unit: code, amount: peso(amount) }),
      undoPayment,
    );
    setBusy(false);
  };
  return (
    <button type="button" className="btn main paid-button" data-pay={r.unit.id} disabled={busy} aria-label={t('{unit} paid {amount}', { unit: code, amount: peso(amount) })} onClick={pay}>
      {t('Paid')}
    </button>
  );
}
export const undoMonth = removeLast('/months', (b) => b.months);

// ---------- money ----------

/** For one unit from its details, or any unit from Home: first who paid, then for what. */
export function PaymentDialog({ unitId, owingKey, paidOn }: { unitId?: number; owingKey?: string; paidOn?: string }) {
  const { book } = useDesk();
  const [unit, setUnit] = useState(unitId);
  // What's owed is the latest month's to pay, also while looking at an earlier one.
  const row = rowsOf(book, book.months.at(-1)!).find((r) => r.unit.id === unit);
  if (!row) return <WhoPaid onPick={setUnit} />;
  if (row.short && !owingKey) return <StayPaymentForm row={row} paidOn={paidOn} onBack={unitId ? undefined : () => setUnit(undefined)} />;
  return <PaymentForm row={row} owingKey={owingKey} onBack={unitId ? undefined : () => setUnit(undefined)} />;
}

function WhoPaid({ onPick }: { onPick: (unitId: number) => void }) {
  const { book } = useDesk();
  // Money that comes in is for the latest month, whichever is on screen.
  const month = book.months.at(-1)!;
  const rows = rowsOf(book, month);
  const [find, setFind] = useState('');
  const text = find.trim().toLowerCase();
  const list = rows
    .map((r) => ({ r, unpaid: sum(owing(book, r, month).filter((o) => !o.early), (o) => o.left) }))
    .filter(({ r, unpaid }) => unpaid || paysRent(r) || r.short)
    .filter(({ r }) => r.unit.code.toLowerCase().includes(text));
  return (
    <div className="who-paid">
      <DialogTop title={t('Who paid?')} />
      <input type="search" aria-label={t('Find a unit')} placeholder={t('Find a unit')} autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
      <ul>
        {list.map(({ r, unpaid }) => (
          <li key={r.unit.id}>
            <button type="button" className="item" onClick={() => onPick(r.unit.id)}>
              <strong>{r.unit.code}</strong>
              {unpaid ? (
                <b className="due">{t('{amount} unpaid', { amount: peso(unpaid) })}</b>
              ) : r.short ? (
                <span className="muted">{t('{amount} received', { amount: peso(r.rent.paid) })}</span>
              ) : (
                <span className="muted">{r.rent.paid_on ? t('Rent paid {date}', { date: shortDate(r.rent.paid_on) }) : t('Rent paid')}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {!list.length && <p className="muted">{text ? t('No unit has that name.') : t('No unit has rent or water to pay yet.')}</p>}
    </div>
  );
}

/** Who, how much, save: what it pays is worked out from the amount, and can be changed. */
function PaymentForm({ row, owingKey, onBack }: { row: Row; owingKey?: string; onBack?: () => void }) {
  const { book, save, ask } = useDesk();
  const month = book.months.at(-1)!;
  const list = owing(book, row, month);
  const paid = alreadyPaid(book, row, month);
  const given = list.find((o) => o.key === owingKey);
  // It opens with what was tapped, or all there is to collect now.
  const [first] = useState(() => (given ? [given.key] : dueItems(book, month, row).map((i) => (i.overdue_id ? String(i.overdue_id) : i.kind))));
  const [amount, setAmount] = useState(given ? String(given.left) : String(dueNow(row) || ''));
  const [typed, setTyped] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(first.length ? first : null); // once chosen by hand
  const { code } = row.unit;
  const total = num(amount);
  const keys = picked ?? guess(list, total);
  // The next month's rent gets what the others leave, and a deposit of any amount what that leaves.
  const items = list.filter((o) => keys.includes(o.key));
  const paying = [...items.filter((o) => o.overdue), ...items.filter((o) => !o.overdue && o.key !== 'next')];
  const next = keys.includes('next') ? nextMonth(book) : undefined;
  const closes = next && unclosed(book);
  const gets = new Map<string, number>();
  let over = total;
  for (const o of [...paying.filter((o) => !o.open), ...items.filter((o) => o.key === 'next'), ...paying.filter((o) => o.open)]) {
    const got = o.open ? over : round2(Math.min(over, o.left));
    gets.set(o.key, got);
    over = round2(over - got);
  }
  // What's over is for whoever lives there now.
  const ahead = items.filter((o) => o.kind !== 'deposit' && (!o.overdue || isCurrent(row, o.overdue)));

  const from = nextDates(month);
  const nothing = t('Nothing is owed now. You can record rent for {dates} from {date}.', { dates: rentName(from), date: shortDate(from.starts_on) });
  if (!list.length) {
    return (
      <>
        <h2 id="dialog-title">{t('{unit} payment', { unit: code })}</h2>
        <AlreadyPaid list={paid} code={code} />
        <p>{nothing}</p>
        <div className="dialog-buttons">
          <button type="button" className="btn" onClick={onBack ?? (() => ask(null))}>
            {onBack ? t('Back') : t('Close')}
          </button>
        </div>
      </>
    );
  }

  function pick(key: string) {
    const adding = !keys.includes(key);
    // Choosing the deposit corrects a guess that left nothing for it.
    const instead = adding && !picked && !over && list.some((o) => o.key === key && o.open);
    const now = instead ? [key] : adding ? [...keys, key] : keys.filter((k) => k !== key);
    setPicked(now);
    if (!typed) setAmount(String(sum(list.filter((o) => now.includes(o.key)), (o) => o.left) || ''));
  }
  async function record(v: Values) {
    if (!total) throw new Error(t('Enter the amount.'));
    if (!items.length) throw new Error(t('Choose what this pays.'));
    if (items.some((o) => o.open && !gets.get(o.key))) throw new Error(t('Nothing is left for the deposit.'));
    const input = {
      unit_id: row.unit.id,
      items: paying.map((o) => ({ overdue_id: o.overdue?.id ?? null, kind: o.kind })),
      next,
      amount: total,
      paid_on: v.paid_on,
      note: v.note ?? '',
    };
    const done = t('{unit} {amount} recorded', { unit: code, amount: peso(total) });
    return save(['POST', '/payments', input], next ? `${done}, ${t('{dates} started', { dates: datesLabel(next) })}` : done, undoPayment);
  }
  return (
    <DialogForm title={t('{unit} payment', { unit: code })} save={t('Save payment')} onSave={record} onBack={onBack}>
      <BigAmount
        value={amount}
        autoFocus={!amount}
        onChange={(e) => {
          setAmount(e.target.value);
          setTyped(e.target.value !== '');
          if (picked === first && !given) setPicked(null); // the amount says what it's for
        }}
        required
      />
      {list.every((o) => o.open) && <p className="hint">{nothing}</p>}
      <fieldset className="picks">
        <legend>{t('Pays for')}</legend>
        <AlreadyPaid list={paid} code={code} />
        {list.map((o) => {
          const got = gets.get(o.key) ?? 0;
          return (
            <label key={o.key}>
              <input type="checkbox" checked={keys.includes(o.key)} onChange={() => pick(o.key)} />
              <span>{o.label}</span>
              <b>{o.open ? got > 0 && peso(got) : got && o.left - got >= 1 ? t('{amount} of {total}', { amount: peso(got), total: peso(o.left) }) : peso(o.left)}</b>
            </label>
          );
        })}
      </fieldset>
      {over >= 1 && ahead.length > 0 && (
        <p className="hint ahead">{ahead.some((o) => o.kind === 'rent') ? t('{amount} extra goes to their next rent.', { amount: peso(over) }) : t('{amount} extra goes to their next water bill.', { amount: peso(over) })}</p>
      )}
      {next && <p className="hint">{t('This also starts {dates}.', { dates: datesLabel(next) })}</p>}
      {closes && (
        <p className="error">
          {t('{dates} isn’t finished: {left}. After this, its water can’t be entered any more.', { dates: monthLabel(closes), left: missing(closes) })}
        </p>
      )}
      <DateLine label={t('Date paid')} name="paid_on" defaultValue={today()} />
      <NoteField />
    </DialogForm>
  );
}

/** What there is no need to record again, with a way to correct it. */
function AlreadyPaid({ list, code }: { list: ReturnType<typeof alreadyPaid>; code: string }) {
  const { ask } = useDesk();
  return list.map(({ label, on, payment }) => (
    <p key={label} className="already-paid">
      <Icon name="check" />
      <span>
        {label}
        <small>{on ? t('Already paid {date}', { date: shortDate(on) }) : t('Already paid')}</small>
      </span>
      {payment && (
        <button type="button" className="text" aria-label={t('Edit {name}', { name: label })} onClick={() => ask(<EditPaymentDialog payment={payment} code={code} />)}>
          {t('Edit')}
        </button>
      )}
    </p>
  ));
}

/** Short stays owe nothing beforehand, so there's nothing to choose. */
function StayPaymentForm({ row: { unit }, paidOn, onBack }: { row: Row; paidOn?: string; onBack?: () => void }) {
  const { save } = useDesk();
  return (
    <DialogForm
      title={t('{unit} payment', { unit: unit.code })}
      save={t('Save payment')}
      onBack={onBack}
      onSave={(v) => {
        const amount = num(v.amount);
        if (!amount) throw new Error(t('Enter the amount.'));
        return save(
          ['POST', '/payments', { unit_id: unit.id, kind: 'rent', amount, paid_on: v.paid_on, note: v.note ?? '' }],
          t('{unit} {amount} recorded', { unit: unit.code, amount: peso(amount) }),
          undoPayment,
        );
      }}
    >
      <BigAmount autoFocus required />
      <DateLine label={t('Date paid')} name="paid_on" defaultValue={paidOn ?? today()} />
      <NoteField />
    </DialogForm>
  );
}

/** A date on a line of its own, its name on the left. */
export function DateLine({ label, name, defaultValue }: { label: string; name: string; defaultValue: string }) {
  return (
    <label className="date-line">
      {label}
      <input type="date" name={name} defaultValue={defaultValue} required />
    </label>
  );
}

/** A note beside a payment, out of the way until it's wanted. */
export function NoteField({ note = '' }: { note?: string }) {
  const [open, setOpen] = useState(note !== '');
  if (open) return <Field label={t('Note')} name="note" defaultValue={note} maxLength={100} autoFocus={!note} />;
  return (
    <button type="button" className="btn quiet add" onClick={() => setOpen(true)}>
      <Icon name="plus" />
      {t('Add a note')}
    </button>
  );
}

/** Corrects or deletes a payment, with what was received together with it: an amount for each, and one date. */
export function EditPaymentDialog({ payment, code }: { payment: Payment; code: string }) {
  const { book, save } = useDesk();
  const [parts] = useState(() => received(book, [payment])[0]); // as opened: once deleted, the book has none
  const [first] = parts;
  const path = `/payments/${first.id}`;
  const old = { unit_id: first.unit_id, paid_on: first.paid_on, note: first.note };
  // Free text dates can't be put back.
  const canUndo = inputDate(first.paid_on) !== '';
  const part = ({ id, amount, kind, overdue_id, month_id, tenancy_id }: Payment) => ({ id, amount, kind, overdue_id, month_id, tenancy_id });
  const together = parts.length > 1;
  return (
    <DialogForm
      title={t('{unit} payment', { unit: code })}
      save={t('Save payment')}
      onSave={(v) =>
        save(
          ['PUT', path, { unit_id: first.unit_id, paid_on: v.paid_on, note: v.note ?? '', parts: parts.map((p) => ({ ...part(p), amount: num(v[`amount ${p.id}`]) })) }],
          t('Payment saved'),
          canUndo ? () => [['PUT', path, { ...old, parts: parts.map(part) }]] : undefined,
        )
      }
      remove={t('Delete payment')}
      onRemove={() => save(['DELETE', path], t('{unit} payment deleted', { unit: code }), canUndo ? () => [['POST', '/payments', { ...old, parts: parts.map(part) }]] : undefined)}
    >
      {together ? (
        <div className="fields">
          {parts.map((p) => (
            <MoneyField key={p.id} label={`${partLabel(book, p)} (₱)`} name={`amount ${p.id}`} defaultValue={p.amount} required wide />
          ))}
        </div>
      ) : (
        <>
          <p className="muted">{partLabel(book, first)}</p>
          <BigAmount name={`amount ${first.id}`} defaultValue={first.amount} required />
        </>
      )}
      <DateLine label={t('Date paid')} name="paid_on" defaultValue={inputDate(first.paid_on)} />
      <NoteField note={first.note} />
    </DialogForm>
  );
}

/** Records the payment of a month known to be paid, but not when. */
export function DatePaidDialog({ row: { unit, um }, month, kind }: { row: Row; month: Month; kind: 'rent' | 'water' }) {
  const { save } = useDesk();
  const c = kind === 'rent' ? um.rent_charge : um.water_charge;
  return (
    <DialogForm
      title={t('{unit} payment', { unit: unit.code })}
      save={t('Save payment')}
      onSave={(v) =>
        save(
          ['POST', '/payments', { unit_id: unit.id, overdue_id: c.undated_id, amount: num(v.amount), paid_on: v.paid_on, note: v.note ?? '' }],
          t('Payment saved'),
          undoPayment,
        )
      }
    >
      <p className="muted">{`${kindName(kind)}, ${month.name}`}</p>
      <div className="fields">
        <MoneyField label={t('Amount (₱)')} name="amount" defaultValue={round2(c.due - c.paid - c.credit)} required />
        <Field label={t('Date paid')} name="paid_on" type="date" required autoFocus />
      </div>
      <NoteField />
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
      remove={t('Remove debt')}
      onRemove={
        item
          ? () =>
              save(
                ['DELETE', `/overdue/${item.id}`],
                t('Debt removed'),
                // What's paid of it stays, so it's still there to owe the rest again. Otherwise only the current tenant's can be added.
                partPaid ? () => [['PUT', `/overdue/${item.id}`, old]] : item.tenancy_id === row.um.tenancy_id ? () => [['POST', '/overdue', old]] : undefined,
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

/** From the unit's form it is the second step, with the date chosen there. */
export function MoveOutDialog({ row, tenancy, date, onBack }: { row: Row; tenancy?: Tenancy; date?: string; onBack?: () => void }) {
  const { book, save } = useDesk();
  const { unit, um } = row;
  const meter = hasMeter(row);
  const [reading, setReading] = useState(String(um.present ?? um.previous));
  const [water, setWater] = useState<string | null>(null); // once typed over
  const final = finalWater(book, row, num(reading));
  const owed = water ?? (Number.isInteger(final) ? String(final) : final.toFixed(2));
  const id = unit.id;
  const { rent_charge: rent, water_charge: used } = um;
  const early = row.rentOf.month !== book.months.at(-1); // paid or not, that rent isn't owed yet
  const ahead = Math.max(0, round2(rent.paid + rent.credit - (early ? 0 : rent.due))) + (final ? 0 : Math.max(0, round2(used.paid + used.credit - used.due)));
  return (
    <DialogForm
      title={t('Move out of {unit}', { unit: unit.code })}
      save={t('Mark as vacant')}
      onBack={onBack}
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
        <Field label={t('Move-out date')} name="date" type="date" defaultValue={date || tenancy?.leaving_on || today()} required wide />
        {meter && <MoneyField label={t('Last meter reading')} value={reading} onChange={(e) => setReading(e.target.value)} required />}
        <MoneyField label={t('Rent still owed (₱)')} name="rent" defaultValue={early ? 0 : rent.left} />
        {um.water === 'billed' && <MoneyField label={t('Water still owed (₱)')} name="water" value={owed} onChange={(e) => setWater(e.target.value)} />}
      </div>
      <p className="hint">
        {tenancy?.deposit && `${depositText(tenancy)}. `}
        {ahead >= 1 && `${t('They have paid {amount} ahead.', { amount: peso(ahead) })} `}
        {t('Anything unpaid stays listed under the previous tenant.')}
      </p>
    </DialogForm>
  );
}

/** Puts a unit's reading back as it is in row. */
const readingChange = ({ unit, um }: Row, month?: Month): BookChange => [
  'PUT',
  `/units/${unit.id}/reading`,
  { previous: um.previous, present: um.present, replaced_usage: um.replaced_usage, month_id: month?.id ?? null },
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
        <Field label={t('Move-in date')} name="date" type="date" defaultValue={today()} required wide />
        {meter && <MoneyField label={t('Starting reading')} name="reading" defaultValue={start} required />}
        <RentFields unit={unit} />
        <MoneyField label={t('First rent, if partial (₱)')} name="first" />
        <Field label={t('Security deposit')} name="deposit" maxLength={60} />
      </div>
    </DialogForm>
  );
}

/** Rent and any extra charge, which is named once there is one. */
/** after gets the rent and extra charge as they're typed. */
function RentFields({ unit, after }: { unit?: Unit; after?: (total: number) => ReactNode }) {
  const [rent, setRent] = useState(unit?.rent ? String(unit.rent) : '');
  const [extra, setExtra] = useState(unit?.extra ? String(unit.extra) : '');
  return (
    <>
      <MoneyField label={t('Rent (₱)')} name="rent" value={rent} onChange={(e) => setRent(e.target.value)} />
      <MoneyField label={t('Extra charge (₱)')} name="extra" value={extra} onChange={(e) => setExtra(e.target.value)} />
      {num(extra) > 0 && (
        <Field wide label={t('What the extra charge is for')} name="extra_label" defaultValue={unit?.extra_label} placeholder={t('Motor')} maxLength={20} />
      )}
      {after?.(num(rent) + num(extra))}
    </>
  );
}

/** Where printing does nothing, as inside Messenger. */
export function CantPrintDialog() {
  const { ask } = useDesk();
  return (
    <>
      <h2 id="dialog-title">{t('Printing didn’t open')}</h2>
      <p>{t('If you’re inside Messenger, open {address} in Chrome instead, and print from there.', { address: location.host })}</p>
      <div className="dialog-buttons">
        <button type="button" className="text" onClick={() => ask(null)}>
          {t('Got it')}
        </button>
        <CopyLink className="btn main" />
      </div>
    </>
  );
}

/** One digit too many, or a leak: only the owner can tell. */
export function HighReadingDialog({ row: { unit, um } }: { row: Row }) {
  const { book, month, ask } = useDesk();
  return (
    <>
      <h2 id="dialog-title">{t('Is {n} right?', { n: um.present! })}</h2>
      <p>
        {t('{unit} would have used {used} cu.m. Last month it used {before}. A mistake here changes everyone’s bill.', { unit: unit.code, used: um.usage, before: usedBefore(book, month, unit.id) ?? 0 })}
      </p>
      <div className="dialog-buttons">
        <button type="button" className="btn main" onClick={() => ask(null)}>
          {t('Correct the reading')}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setSure(month, um);
            ask(null);
          }}
        >
          {t('It’s right')}
        </button>
      </div>
    </>
  );
}

export function MeterDialog({ row }: { row: Row }) {
  const { save, month } = useDesk();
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
          ['PUT', `/units/${unit.id}/reading`, { previous: start, present: um.present, replaced_usage: um.replaced_usage + last - um.previous, month_id: month.id }],
          t('Meter change saved'),
          () => [readingChange(row, month)],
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
  short_stays: u.short_stays,
  moved_in: t?.moved_in ?? '',
  leaving_on: t?.leaving_on ?? '',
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

export function UnitDialog({ row, propertyId, leavingOn }: { row?: Row; propertyId?: number; leavingOn?: string }) {
  const { book, rows, save, ask } = useDesk();
  const unit = row?.unit;
  // Units of one property are mostly alike, so a new one starts from the last.
  const like = unit ?? rows.findLast((r) => r.unit.property_id === (propertyId ?? book.properties[0]?.id))?.unit;
  const tenancy = book.tenancies.find((t) => t.id === row?.um.tenancy_id);
  const [water, setWater] = useState<string>(like?.water ?? 'own');
  const [vacant, setVacant] = useState(row?.vacant ?? false);
  const [short, setShort] = useState(unit?.short_stays ?? false);
  const tenant = !!tenancy && short; // who has to leave first
  const [since, setSince] = useState(tenancy?.moved_in ?? '');
  const [leaving, setLeaving] = useState(leavingOn ?? tenancy?.leaving_on ?? '');
  // A day that has come means they left, which takes a last reading and what they owe.
  const left = !!tenancy && !short && leaving !== '' && leaving <= today() && leaving !== tenancy.leaving_on;
  const input = (v: Values) => ({
    code: v.code,
    property_id: Number(v.property_id),
    section: v.section ?? '',
    water: short && water === 'billed' ? 'common' : water,
    short_stays: short,
    rent: num(v.rent),
    extra: num(v.extra),
    extra_label: v.extra_label ?? '',
    notes: v.notes,
    moved_in: v.moved_in ?? '',
    leaving_on: left ? tenancy.leaving_on : leaving,
    deposit: v.deposit ?? '',
    vacant,
    reading: num(v.reading),
  });
  // A new rent is mostly agreed for the months to come. For someone who left it's the next tenant's.
  const [from, setFrom] = useState<'this_month' | 'next_month'>(() =>
    row && row.rentOf.month !== book.months.at(-1) && !row.um.rent_charge.paid ? 'this_month' : 'next_month',
  );
  const um = row?.um;
  const latest = book.months.at(-1)!;
  const isNew = (total: number) => !!tenancy && !!um && !short && !left && total !== um.rent + um.extra;
  async function edit(unit: Unit, v: Values) {
    const was = unitInput(unit, tenancy);
    const now: Partial<Record<string, unknown>> = input(v);
    const path = `/units/${unit.id}`;
    const later = isNew(num(v.rent) + num(v.extra)) && from === 'next_month';
    // One raised from the next month may have been waiting, apart from this month's.
    const { rent, extra } = um ?? unit;
    const waiting = unit.rent !== rent || unit.extra !== extra;
    const undo = (): BookChange[] => [
      ['PUT', path, { ...was, rent, extra, rent_from: 'this_month' }],
      ...(waiting ? [['PUT', path, { ...was, rent_from: 'next_month' }] satisfies BookChange] : []),
    ];
    let after = book;
    if (!left || Object.entries(was).some(([k, value]) => now[k] !== value)) {
      const done = later ? t('{name} saved. The new rent starts in {month}.', { name: v.code, month: rentName(nextDates(latest)) }) : t('{name} saved', { name: v.code });
      after = await save(['PUT', path, { ...now, rent_from: left ? '' : later ? 'next_month' : 'this_month' }], done, undo);
    }
    const saved = left && rowsOf(after, after.months.at(-1)!).find((r) => r.unit.id === unit.id);
    if (!saved) return;
    return (
      <MoveOutDialog
        row={saved}
        tenancy={after.tenancies.find((x) => x.id === saved.um.tenancy_id)}
        date={leaving}
        onBack={() => ask(<UnitDialog row={saved} leavingOn={leaving} />)}
      />
    );
  }
  return (
    <DialogForm
      title={unit ? t('Edit {name}', { name: unit.code }) : t('Add unit')}
      save={left ? t('Next') : unit ? t('Save unit') : t('Add unit')}
      onSave={(v) =>
        unit
          ? edit(unit, v)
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
        <div className="wide">
          <span className="label">{t('Rent')}</span>
          <Choice
            className="wide"
            label={t('Rent')}
            options={[
              ['monthly', t('Monthly')],
              ['short', t('Short stays')],
            ]}
            value={short ? 'short' : 'monthly'}
            onChange={(k) => {
              setShort(k === 'short');
              if (!unit && k === 'short') setWater('own');
            }}
          />
        </div>
        {short && (
          <p className={tenant ? 'wide error' : 'wide muted'}>
            {tenant ? t('Move the tenant out first, then choose short stays.') : t('Record each payment as it comes in. This unit never shows as unpaid.')}
          </p>
        )}
        {!short && (
          <RentFields
            unit={unit}
            after={(total) =>
              isNew(total) && (
                <div className="wide">
                  <span className="label">{t('The new rent starts')}</span>
                  <Choice
                    className="wide"
                    label={t('The new rent starts')}
                    options={[
                      ['this_month', rentName(latest)],
                      ['next_month', rentName(nextDates(latest))],
                    ]}
                    value={from}
                    onChange={setFrom}
                  />
                </div>
              )
            }
          />
        )}
        {!unit && !short && (
          <label>
            {t('Tenant')}
            <select value={vacant ? 'vacant' : ''} onChange={(e) => setVacant(e.target.value === 'vacant')}>
              <option value="">{t('Occupied')}</option>
              <option value="vacant">{t('Vacant')}</option>
            </select>
          </label>
        )}
        {!vacant && !short && (
          <Field
            label={t('Moved in')}
            name="moved_in"
            value={since}
            onChange={(e) => setSince(e.target.value)}
            maxLength={30}
            type={inputDate(tenancy?.moved_in ?? '') || !tenancy?.moved_in ? 'date' : 'text'}
            wide={!!unit && !tenancy}
          />
        )}
        {tenancy && !short && (
          <Field label={t('Move-out date')} name="leaving_on" type="date" value={leaving} min={inputDate(since)} onChange={(e) => setLeaving(e.target.value)} />
        )}
      </div>
      <details className="more" open={!unit && !short}>
        <summary>
          {short ? t('Water and note') : t('Water, security deposit and note')}
          <Icon name="next" />
        </summary>
        <div className="fields">
          <label className="wide">
            {t('Water')}
            <select value={short && water === 'billed' ? 'common' : water} onChange={(e) => setWater(e.target.value)}>
              <option value="own">{t('Own meter, pays the provider')}</option>
              {!short && <option value="billed">{t('In-house meter, billed by you')}</option>}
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
          {!vacant && !short && <Field label={t('Security deposit')} name="deposit" defaultValue={tenancy?.deposit} maxLength={60} />}
          <Field label={t('Note')} name="notes" defaultValue={unit?.notes} maxLength={200} wide={vacant || short} />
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
      <Field wide label={t('Last day to pay the water')} name="cut_off_on" type="date" defaultValue={dates.cut_off_on} required />
    </div>
  );
}

export function StartMonthDialog() {
  const { book, save, goMonth } = useDesk();
  const last = book.months.at(-1)!;
  const left = missing(last);
  const before = unclosed(book);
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
      <p>{t('Present readings become the previous readings, and what’s unpaid moves to each unit’s “Older debt” after its last day to pay.')}</p>
      {before ? (
        <p className="error">
          {t('{dates} isn’t finished: {left}. After this, its water can’t be entered any more.', { dates: monthLabel(before), left: missing(before) })}
        </p>
      ) : (
        left && <p>{t('You can still enter the water of {dates} after this: {left}.', { dates: monthLabel(last), left })}</p>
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
  const { book, month, shown, ask, goMonth, tap } = useDesk();
  const latest = book.months.at(-1)!;
  // One started early by mistake can go while nothing has been put in it.
  const untouched =
    today() < latest.starts_on &&
    book.months.length > 1 &&
    !book.payments.some((p) => p.month_id === latest.id) &&
    latest.bills.every((b) => !b.amount && !b.usage) &&
    latest.units.every((u) => u.present === null);
  const dates = { starts_on: latest.starts_on, ends_on: latest.ends_on, cut_off_on: latest.cut_off_on };
  return (
    <>
      <h2 id="dialog-title">{t('Months')}</h2>
      <div className="month-list">
        {[...shown].reverse().map(({ month: m, title }) => (
          <button
            key={m.id}
            type="button"
            aria-current={m.id === month.id}
            onClick={() => {
              goMonth(m.id);
              ask(null);
            }}
          >
            {title}
            <small>{m.total_bill ? t('{amount} water', { amount: peso(m.total_bill) }) : t('Not billed yet')}</small>
          </button>
        ))}
      </div>
      <div className="dialog-buttons">
        <button type="button" className="btn" onClick={() => ask(<StartMonthDialog key="start" />)}>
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
