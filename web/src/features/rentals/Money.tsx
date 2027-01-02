import { useMemo, useState } from 'react';
import type { BookChange } from '../../api';
import type { MoneyItem } from '../../gen/rentals';
import { t } from '../../i18n';
import { kindName, monthLabel, months, peso, round2, shortDate, sum, today, type Book } from './book';
import { useDesk } from './desk';
import { EditPaymentDialog } from './dialogs';
import { entries, inMonth, monthAfter, sourceNote, sources, span, total, yearMonth, type Entry, type MoneyKind } from './money';
import { Counted } from './motion';
import { Pie, pieColor } from './Pie';
import { swipe } from './swipe';
import { BigAmount, Choice, DialogForm, DialogTop, Field, Icon, toNumber } from './ui';

/** What came in and went out, by where from and what for. */
export function Money() {
  const { book, money, setMoney, ask, go } = useDesk();
  const { kind, time } = money;
  const all = useMemo(() => entries(book), [book]);
  const list = sources(book, all, kind, time);
  const isYear = time.length === 4;
  const [first, last] = span(all).map((m) => (isYear ? m.slice(0, 4) : m));
  const to = (by: number) => (isYear ? String(Number(time) + by) : monthAfter(time, by));
  const hop = (by: number) => {
    const next = to(by);
    if (next >= first && next <= last) setMoney({ time: next });
  };
  const income = total(all, 'income', time);
  const expenses = total(all, 'expense', time);
  return (
    <div className="money" {...swipe(hop, true)}>
      <div className="month">
        <button type="button" className="round" aria-label={isYear ? t('Previous year') : t('Previous month')} disabled={time <= first} onClick={() => hop(-1)}>
          <Icon name="back" />
        </button>
        <h1 className="label">{isYear ? time : yearMonth(time)}</h1>
        <button type="button" className="round" aria-label={isYear ? t('Next year') : t('Next month')} disabled={time >= last} onClick={() => hop(1)}>
          <Icon name="next" />
        </button>
        <Choice
          label={t('Show')}
          className="small"
          options={[
            ['month', t('Month')],
            ['year', t('Year')],
          ]}
          value={isYear ? 'year' : 'month'}
          onChange={(v) => {
            if (v === 'year') return setMoney({ time: time.slice(0, 4) });
            const now = today().slice(0, 7);
            if (isYear) setMoney({ time: now.startsWith(time) ? now : `${time}-12` });
          }}
        />
      </div>
      <div className="in-out" role="group" aria-label={t('Show')}>
        {(
          [
            ['income', t('Income'), income],
            ['expense', t('Expenses'), expenses],
          ] as [MoneyKind, string, number][]
        ).map(([k, name, amount]) => (
          <button key={k} type="button" aria-pressed={k === kind} onClick={() => setMoney({ kind: k })}>
            {name}
            <b>
              <Counted value={amount} />
            </b>
          </button>
        ))}
      </div>
      <div key={`${kind} ${time}`} className="arrive money-body">
        {list.length > 0 && <Pie list={list} onPick={(s) => ask(<SourceDialog sourceKey={s.key} />)} />}
        <div>
          {list.length > 0 ? (
            <div className="box">
              {list.map((s) => (
                <button key={s.key} type="button" className="go-to source" data-source={s.name} onClick={() => ask(<SourceDialog sourceKey={s.key} />)}>
                  <i className="swatch" style={{ background: pieColor(s, list) }} />
                  <span>
                    <b>{s.name}</b>
                    <small>{isYear ? share(s.amount, kind === 'income' ? income : expenses) : sourceNote(s, shortDate)}</small>
                  </span>
                  <b>{peso(s.amount)}</b>
                </button>
              ))}
            </div>
          ) : (
            <div className="box nothing">
              <p>{kind === 'income' ? t('No income yet') : t('No expenses yet')}</p>
            </div>
          )}
          <p className="line-total">
            <span>{t('Income less expenses')}</span>
            <b>
              <Counted value={round2(income - expenses)} />
            </b>
          </p>
          {kind === 'income' && (
            <button type="button" className="btn full" onClick={() => go('history')}>
              {t('All payments')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const share = (part: number, of: number) => `${((100 * part) / (of || 1)).toFixed(1)}%`;

/** Everything from one source in the time shown; each opens to correct it. */
function SourceDialog({ sourceKey }: { sourceKey: string }) {
  const { book, money, setMoney, ask, go } = useDesk();
  const { kind, time } = money;
  const s = sources(book, entries(book), kind, time).find((x) => x.key === sourceKey);
  if (!s) return <DialogTop title={t('Nothing here any more')} />;
  const isYear = time.length === 4;
  const codes = new Map(book.units.map((u) => [u.id, u.code]));
  const open = (e: Entry) => {
    if (e.payment) return ask(<EditPaymentDialog payment={e.payment[0]} code={codes.get(e.payment[0].unit_id) ?? ''} />);
    if (e.item) return ask(<MoneyDialog item={e.item} month={e.month} />);
    ask(null);
    go('water', e.bill!.id);
  };
  const title = (e: Entry) => (e.payment ? codes.get(e.payment[0].unit_id) : e.bill ? t('{dates} bill', { dates: monthLabel(e.bill) }) : e.item!.monthly ? t('Every month') : e.item!.note || t('Once'));
  const note = (e: Entry) => (e.payment ? e.payment.map((p) => kindName(p.kind)).filter((k, i, l) => l.indexOf(k) === i).join(', ') : '');
  const byMonth = [...new Set(s.entries.map((e) => e.month))].sort().reverse();
  return (
    <div className="source-dialog">
      <DialogTop title={s.name} />
      <p className="big">{peso(s.amount)}</p>
      <p className="muted">{isYear ? time : yearMonth(time)}</p>
      <ul>
        {isYear
          ? byMonth.map((m) => (
              <li key={m}>
                <button
                  type="button"
                  className="item"
                  onClick={() => {
                    setMoney({ time: m });
                    ask(<SourceDialog key={m} sourceKey={s.key} />);
                  }}
                >
                  <strong>{yearMonth(m)}</strong>
                  <b>{peso(sum(s.entries.filter((e) => e.month === m), (e) => e.amount))}</b>
                  <Icon name="next" />
                </button>
              </li>
            ))
          : s.entries.map((e, i) => (
              <li key={i}>
                <button type="button" className="item" onClick={() => open(e)}>
                  <span className="date">{shortDate(e.on)}</span>
                  <span className="grow">
                    {title(e)}
                    {note(e) && <small>{note(e)}</small>}
                  </span>
                  <b>{peso(e.amount)}</b>
                  <Icon name="next" />
                </button>
              </li>
            ))}
      </ul>
    </div>
  );
}

const values = ({ kind, name, amount, on, monthly, last_month, note }: MoneyItem) => ({ kind, name, amount, on, monthly, last_month, note });
const added = (before: Book, after: Book) => after.money.filter((m) => !before.money.some((x) => x.id === m.id));

/** Adds income or an expense, or changes one: a monthly one from the month it was opened in, or all along. */
export function MoneyDialog({ item, month }: { item?: MoneyItem; month?: string }) {
  const { book, money, setMoney, save } = useDesk();
  const [kind, setKind] = useState<MoneyKind>(item?.kind ?? money.kind);
  const [name, setName] = useState(item?.name ?? '');
  const [monthly, setMonthly] = useState(item?.monthly ?? false);
  const [on, setOn] = useState(item?.on ?? (money.time.length === 7 && money.time !== today().slice(0, 7) ? inMonth(today(), money.time) : today()));
  // One that has been coming for a while can change from this month on.
  const later = item?.monthly && month && month > item.on.slice(0, 7) ? month : '';
  const [from, setFrom] = useState(later);
  const used = [...new Set([...book.money].reverse().filter((m) => m.kind === kind).map((m) => m.name))];
  const usual = kind === 'income' ? [t('Pension'), t('Interest')] : [t('Electricity'), t('Repairs'), t('Association dues'), t('Caretaker')];
  const names = [...used, ...usual.filter((n) => !used.some((u) => u.toLowerCase() === n.toLowerCase()))].slice(0, 8);

  return (
    <DialogForm
      title={item ? item.name : t('Add')}
      save={t('Save')}
      onSave={async (v) => {
        const amount = toNumber(v.amount ?? '') ?? 0;
        if (!amount) throw new Error(t('Enter the amount.'));
        const input = { kind, name: v.name, amount, on, monthly, last_month: monthly ? (item?.last_month ?? '') : '', note: item?.note ?? '' };
        if (!item) {
          await save(['POST', '/money', input], t('{name} {amount} added', { name: v.name, amount: peso(amount) }), (before, after) => added(before, after).map((m): BookChange => ['DELETE', `/money/${m.id}`]));
          setMoney({ kind, time: on.slice(0, 7) > today().slice(0, 7) ? today().slice(0, 7) : on.slice(0, 7) });
          return;
        }
        return save(['PUT', `/money/${item.id}`, { ...input, from }], t('{name} saved', { name: v.name }), (before, after) => [
          ...added(before, after).map((m): BookChange => ['DELETE', `/money/${m.id}`]),
          ['PUT', `/money/${item.id}`, values(item)],
        ]);
      }}
      remove={later ? t('Stop from {month}', { month: yearMonth(later) }) : t('Delete')}
      onRemove={
        item &&
        (() =>
          later
            ? save(['PUT', `/money/${item.id}`, { ...values(item), last_month: monthAfter(later, -1) }], t('{name} stopped', { name: item.name }), () => [['PUT', `/money/${item.id}`, values(item)]])
            : save(['DELETE', `/money/${item.id}`], t('{name} removed', { name: item.name }), () => [['POST', '/money', values(item)]]))
      }
    >
      {!item && (
        <Choice
          label={t('Type')}
          className="wide"
          options={[
            ['income', t('Income')],
            ['expense', t('Expense')],
          ]}
          value={kind}
          onChange={setKind}
        />
      )}
      <BigAmount autoFocus={!item} defaultValue={item?.amount} required />
      <div className="fields">
        <Field wide label={kind === 'income' ? t('From') : t('For')} name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
      </div>
      <div className="chips">
        {names.map((n) => (
          <button key={n} type="button" aria-pressed={n.toLowerCase() === name.trim().toLowerCase()} onClick={() => setName(n)}>
            {n}
          </button>
        ))}
      </div>
      {!later && (
        <label className="date-line">
          {t('Date')}
          <input type="date" name="on" value={on} onChange={(e) => setOn(e.target.value)} required />
        </label>
      )}
      {later ? (
        <div className="from">
          <Choice
            label={t('Change')}
            className="wide"
            options={[
              [later, t('From {month}', { month: `${months[Number(later.slice(5)) - 1]} ${later.slice(0, 4)}` })],
              ['', t('Every month')],
            ]}
            value={from}
            onChange={setFrom}
          />
        </div>
      ) : (
        <label className="switch-line">
          {t('Every month')}
          <input type="checkbox" role="switch" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} />
        </label>
      )}
    </DialogForm>
  );
}

