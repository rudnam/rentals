import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../api';
import type { Change, ChangeField } from '../../gen/rentals';
import { t, tn, type Key } from '../../i18n';
import { language } from '../../language';
import { isNetworkError, loadChanges, saveChanges } from '../../offline';
import { dateOf, kindName, peso, shortDate, today, type Kind } from './book';
import { useDesk } from './desk';
import { yearMonth } from './money';
import { Icon } from './ui';

/** Every edit of the records, the latest first; only for looking. */
export function Changes({ email }: { email: string }) {
  const { book } = useDesk();
  const [find, setFind] = useState('');
  const [list, setList] = useState<Change[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  // Only the last request's answer counts.
  const asked = useRef(0);
  function load(after: Change[] = []) {
    const n = ++asked.current;
    setError('');
    api.changes(after.at(-1)?.id, find.trim()).then(
      (part) => {
        if (n !== asked.current) return;
        const merged = [...after, ...part.changes];
        setList(merged);
        setMore(part.more);
        if (!after.length && !find.trim()) void saveChanges(null, part);
      },
      async (err) => {
        if (n !== asked.current) return;
        if (isNetworkError(err) && !after.length) {
          const cached = await loadChanges(null);
          if (cached && n === asked.current) {
            const q = find.trim().toLowerCase();
            setList(q ? cached.changes.filter((c) => c.unit.toLowerCase().includes(q)) : cached.changes);
            setMore(false);
            return;
          }
        }
        setError(errorMessage(err));
      },
    );
  }
  // Again after an undo at the bottom, or another change.
  useEffect(() => {
    const timer = setTimeout(load, find ? 250 : 0);
    return () => {
      clearTimeout(timer);
      asked.current++;
    };
  }, [book, find]);

  const days = new Map<string, Change[]>();
  for (const c of list ?? []) {
    const day = dateOf(new Date(c.at));
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  return (
    <div className="changes">
      <label className="find">
        <Icon name="search" />
        <input type="search" placeholder={t('Find a unit')} aria-label={t('Find a unit')} autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
      </label>
      {[...days].map(([day, changes]) => (
        <section key={day}>
          <h2>{dayName(day)}</h2>
          {together(changes).map((group) => (group.length > 1 ? <Readings key={group.at(-1)!.id} list={group} email={email} /> : <One key={group[0].id} change={group[0]} email={email} />))}
        </section>
      ))}
      {error ? (
        <p role="alert" className="error">
          {error}{' '}
          <button type="button" className="text" onClick={() => load(list ?? [])}>
            {t('Try again')}
          </button>
        </p>
      ) : !list ? (
        <p className="muted">{t('Loading…')}</p>
      ) : !list.length ? (
        <p className="muted">{find.trim() ? t('No changes to a unit with that name.') : t('No changes yet. They’re listed here from now on.')}</p>
      ) : (
        more && (
          <button type="button" className="btn full" onClick={() => load(list)}>
            {t('Show older')}
          </button>
        )
      )}
    </div>
  );
}

/** Readings one person entered in a row make one entry. */
function together(list: Change[]) {
  const groups: Change[][] = [];
  for (const c of list) {
    const last = groups.at(-1);
    if (c.what === 'reading' && last?.[0].what === 'reading' && last[0].by === c.by) last.push(c);
    else groups.push([c]);
  }
  return groups;
}

function One({ change: c, email }: { change: Change; email: string }) {
  const { title, detail } = describe(c);
  return (
    <div className="change">
      <strong>{title}</strong>
      <Time at={c.at} />
      <Detail parts={[detail, c.by !== email && c.by]} />
    </div>
  );
}

function Readings({ list, email }: { list: Change[]; email: string }) {
  const [open, setOpen] = useState(false);
  const { by, at } = list[0];
  return (
    <>
      <button type="button" className="change" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>{tn(list.length, '{n} water reading', '{n} water readings')}</strong>
        <Time at={at} />
        <Detail parts={[open ? t('Hide') : t('Show'), by !== email && by]} />
      </button>
      {open && (
        <ul className="change-list">
          {list.map((c) => (
            <li key={c.id}>
              <b>{c.unit}</b>
              <span>{describe(c).detail}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Detail({ parts }: { parts: (string | false)[] }) {
  const text = parts.filter(Boolean).join(' · ');
  return text ? <span>{text}</span> : null;
}

const Time = ({ at }: { at: string }) => <time dateTime={at}>{new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time>;

function dayName(day: string) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === today()) return t('Today');
  if (day === dateOf(yesterday)) return t('Yesterday');
  const weekday = new Date(`${day}T12:00`).toLocaleDateString(language() === 'fil' ? 'fil' : 'en-US', { weekday: 'long' });
  return `${weekday}, ${shortDate(day, day.slice(0, 4) !== today().slice(0, 4))}`;
}

const labels: Record<string, Key> = {
  code: 'Unit name',
  property: 'Property',
  section: 'Floor or section',
  water: 'Water',
  rent: 'Rent',
  extra: 'Extra charge',
  extra_label: 'What the extra charge is for',
  note: 'Note',
  short_stays: 'Short stays',
  moved_in: 'Moved in',
  leaving_on: 'Move-out date',
  moved_out: 'Move-out date',
  deposit: 'Security deposit',
  last_reading: 'Last meter reading',
  starts_on: 'From',
  ends_on: 'To',
  cut_off_on: 'Last day to pay the water',
  usage: 'Usage',
  previous: 'Previous',
  replaced_usage: 'Old meter’s usage',
  kind: 'Type',
  month: 'Month',
  paid_on: 'Date paid',
  name: 'Name',
  amount: 'Amount',
  money_kind: 'Type',
  on: 'Date',
  monthly: 'Every month',
  last_month: 'Last month',
};
const waters: Record<string, Key> = { own: 'Own meter, pays the provider', billed: 'In-house meter, billed by you', common: 'In-house meter, not billed' };

function show(field: string, value: string) {
  if (field === 'short_stays' || field === 'monthly') return value ? t('Yes') : t('No');
  if (!value) return t('None');
  if (['amount', 'rent', 'extra'].includes(field)) return peso(Number(value));
  if (field === 'water') return waters[value] ? t(waters[value]) : value;
  if (field === 'money_kind') return value === 'income' ? t('Income') : t('Expense');
  if (field === 'last_month') return yearMonth(value);
  if (field === 'kind') return kindName(value as Kind);
  return shortDate(value); // anything but a date stays as it is
}

/** "Rent ₱5,500 → ₱6,000"; what the entry is about needs no name. */
function changed({ field, from, to }: ChangeField) {
  const values = `${show(field, from)} → ${show(field, to)}`;
  return field === 'amount' || field === 'present' ? values : `${labels[field] ? t(labels[field]) : field} ${values}`;
}

function describe(c: Change): { title: string; detail: string } {
  const { unit, name } = c;
  const field = (f: string) => c.fields.find((x) => x.field === f);
  /** What was added or removed. */
  const its = (f: string) => {
    const x = field(f);
    const value = x && (x.to || x.from);
    return value ? show(f, value) : '';
  };
  const list = (...parts: string[]) => parts.filter(Boolean).join(', ');
  const all = () => list(...c.fields.map(changed));
  const pick = (added: Key, edited: Key, removed: Key, vars: Record<string, string>) => t(c.action === 'changed' ? edited : c.action === 'removed' ? removed : added, vars);

  switch (c.what) {
    case 'payment': {
      const isDeposit = name === 'deposit' && c.action === 'added';
      return {
        title: isDeposit ? t('{unit} deposit recorded', { unit }) : pick('{unit} payment recorded', '{unit} payment changed', '{unit} payment removed', { unit }),
        detail: list(
          isDeposit ? '' : kindName(name as Kind),
          c.action === 'changed' ? all() : list(its('month'), its('amount'), its('paid_on') && t('paid {date}', { date: its('paid_on') }), its('note')),
        ),
      };
    }
    case 'debt':
      return {
        title: pick('{unit} older debt added', '{unit} older debt changed', '{unit} older debt removed', { unit }),
        detail: c.action === 'changed' ? list(field('kind') ? '' : kindName(name as Kind), all()) : list(its('kind'), its('month'), its('amount'), its('note')),
      };
    case 'unit':
      return {
        title: c.action === 'restored' ? t('{unit} restored', { unit }) : pick('{unit} added', '{unit} changed', '{unit} removed', { unit }),
        detail: c.action === 'changed' ? all() : list(its('property'), Number(field('rent')?.to || field('rent')?.from) ? `${t('Rent')} ${its('rent')}` : ''),
      };
    case 'tenant': {
      const out = field('moved_out');
      if (out && !out.from) {
        return {
          title: t('{unit} tenant moved out', { unit }),
          detail: list(
            show('moved_out', out.to),
            field('rent_owed') ? t('{amount} rent still owed', { amount: peso(Number(field('rent_owed')!.to)) }) : '',
            field('water_owed') ? t('{amount} water still owed', { amount: peso(Number(field('water_owed')!.to)) }) : '',
          ),
        };
      }
      if (out && !out.to) return { title: t('{unit} move-out undone', { unit }), detail: '' };
      return {
        title: pick('{unit} tenant moved in', '{unit} tenant changed', '{unit} move-in undone', { unit }),
        detail: c.action === 'changed' ? all() : list(its('moved_in'), its('deposit') && `${t('Security deposit')} ${its('deposit')}`),
      };
    }
    case 'reading':
      return { title: t('{unit} reading', { unit }), detail: all() };
    case 'month': {
      const dates = name.replace(' - ', ' – ');
      if (field('slips_printed') && c.action === 'changed') return { title: t('{dates} slips printed', { dates }), detail: '' };
      return { title: pick('{dates} started', '{dates} changed', '{dates} removed', { dates }), detail: c.action === 'changed' ? all() : '' };
    }
    case 'bill': {
      const bill = t('Bill {name}', { name });
      return { title: pick('{name} added', '{name} changed', '{name} removed', { name: bill }), detail: c.action === 'changed' ? all() : Number(field('amount')?.to || field('amount')?.from) ? its('amount') : '' };
    }
    case 'property':
      return { title: pick('{name} added', '{name} changed', '{name} removed', { name }), detail: c.action === 'changed' ? all() : '' };
    case 'provider':
      return { title: t('Water company changed'), detail: all() };
    case 'money':
      return {
        title: pick('{name} added', '{name} changed', '{name} removed', { name }),
        detail: c.action === 'changed' ? all() : list(its('money_kind'), its('amount'), its('monthly') ? t('Every month') : its('on'), its('note')),
      };
    case 'import':
      return { title: t('Spreadsheet imported'), detail: '' };
  }
}
