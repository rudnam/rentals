// "How do I…": the questions that come up, each answered by showing it on the
// app's own screens. Opens by itself the first time, and from "?".
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { addMonth, inputDate, nextDates, rentName, today, type Month } from './book';
import { useDesk, type Desk, type Filter, type View } from './desk';
import { PaymentDialog } from './dialogs';
import { Film, type Step } from './Film';
import { yearMonth } from './money';
import { changed, sample, sampleUnit, type Sample } from './sample';
import { Icon } from './ui';

const key = 'rentals.help';
/** Whether this browser has shown the help; from then on it has. */
export function firstVisit() {
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, 'seen');
    return localStorage.getItem(key) !== null;
  } catch {
    return false; // storage blocked: don't show it every time
  }
}

interface Answer {
  title: string;
  steps: Step[];
  /** The button to where it's done, or to the form itself. */
  button: string;
  go: (desk: Desk) => void;
  /** What the sample is like, when it isn't the usual. */
  sample?: () => Sample;
}

const step = (text: string, ...acts: Step['acts']): Step => ({ text, acts });
const see = (desk: Desk, filter: Filter = 'all') => {
  desk.setList({ filter, table: '', property: 0 });
  desk.go('units');
};
const last = (s: Sample): Month => s.book.months[0];
/** The sample with last month's bills or a reading not in yet, or wrong. */
function unread(unit: string, present: number | null, bill = true) {
  const s = sample();
  const m = last(s);
  const id = sampleUnit(unit);
  const now = changed(s, ['PUT', `/units/${id}/reading`, { present, month_id: m.id }]);
  return bill ? now : changed(now, ['PUT', `/months/${m.id}/bills`, { bills: m.bills.map((b) => ({ ...b, amount: 0 })) }]);
}
function moved() {
  const s = sample();
  const at = s.book.months.at(-1)!;
  return changed(s, ['POST', `/units/${sampleUnit('2C')}/move-out`, { date: at.starts_on, reading: 313, rent_owed: 0 }]);
}
/** The sample with a pension that has been coming since last month. */
const pension = () => changed(sample(), ['POST', '/money', { kind: 'income', name: t('Pension'), amount: 10650, on: addMonth(today(), -1), monthly: true, last_month: '', note: '' }]);

function answers() {
  const record = { button: t('Record a payment'), go: (d: Desk) => (d.go('home'), d.ask(<PaymentDialog />)) };
  const payments = { button: t('Open Payments'), go: (d: Desk) => d.go('history') };
  const money = { button: t('Open Money'), go: (d: Desk) => d.go('money') };
  const units = { button: t('Open Units'), go: (d: Desk) => see(d) };
  const water = { button: t('Open Water'), go: (d: Desk) => d.go('water') };
  const who = ['tap', t('Record a payment')] as const;
  const save = ['tap', t('Save payment')] as const;
  const history = ['tap', t('All payments')] as const;
  const toUnits = ['tap', t('Units')] as const;
  // Two days after it was recorded.
  const paid = sample().book.payments.find((p) => p.unit_id === sampleUnit('1C'))!.paid_on;
  const other = new Date(inputDate(paid) + 'T12:00');
  other.setDate(other.getDate() + 2);
  const date = `${other.getFullYear()}-${String(other.getMonth() + 1).padStart(2, '0')}-${String(other.getDate()).padStart(2, '0')}`;
  const quote = { save: t('Save payment'), record: t('Record'), all: t('All payments'), money: t('Money'), units: t('Units'), water: t('Water') };
  return {
    paid: {
      title: t('Someone paid all they owe'),
      button: t('Open Home'),
      go: (d: Desk) => d.go('home'),
      steps: [
        step(t('On Home, tap “{paid}” beside the unit.', { paid: t('Paid') }), ['tap', `[data-pay="${sampleUnit('2A')}"]`]),
        step(t('The wrong one? Tap “{undo}”.', { undo: t('Undo') }), ['tap', t('Undo')]),
      ],
    },
    record: {
      ...record,
      title: t('Record a payment'),
      steps: [
        step(t('Tap “{record}”.', quote), [...who]),
        step(t('Choose who paid.'), ['tap', '2A']),
        step(t('Type the amount. The app ticks what it pays for.'), ['type', '[name=amount]', '6500']),
        step(t('Tap “{save}”.', quote), [...save]),
      ],
    },
    edit: {
      ...payments,
      title: t('Change a payment’s date or amount'),
      steps: [
        step(t('On Home, tap “{all}”.', quote), [...history]),
        step(t('Find the unit and tap the payment.'), ['type', '.find input', '1C'], ['tap', '.changes .payment']),
        step(t('Change the date or the amount.'), ['type', '[name=paid_on]', date]),
        step(t('Tap “{save}”.', quote), [...save]),
      ],
    },
    remove: {
      ...payments,
      title: t('Delete a payment'),
      steps: [
        step(t('On Home, tap “{all}”, then the payment.', quote), [...history], ['tap', '.changes .payment']),
        step(t('Tap “{button}”. What it paid shows as unpaid again.', { button: t('Delete payment') }), ['tap', t('Delete payment')]),
        step(t('The wrong one? Tap “{undo}”.', { undo: t('Undo') }), ['tap', t('Undo')]),
      ],
    },
    part: {
      ...record,
      title: t('Someone paid only part'),
      steps: [
        step(t('Tap “{record}” and choose who paid.', quote), [...who], ['tap', '2C']),
        step(t('Type what they gave. The rest stays unpaid.'), ['type', '[name=amount]', '3000']),
        step(t('Tap “{save}”. Home shows what’s left.', quote), [...save], ['show', `[data-unit="${sampleUnit('2C')}"]`]),
      ],
    },
    both: {
      ...record,
      title: t('Rent and water paid together'),
      steps: [
        step(t('Tap “{record}” and choose who paid.', quote), [...who], ['tap', '1C']),
        step(t('Type the whole amount. Both get ticked.'), ['type', '[name=amount]', '6405']),
        step(t('Tap “{save}”. It’s kept as one payment.', quote), [...save]),
      ],
    },
    seen: {
      ...payments,
      title: t('See what a unit has paid'),
      steps: [
        step(t('On Home, tap “{all}”.', quote), [...history]),
        step(t('Type the unit’s name. Its payments show, newest first.'), ['type', '.find input', '1A']),
      ],
    },
    unpaid: {
      title: t('See who hasn’t paid'),
      button: t('Open Units'),
      go: (d: Desk) => see(d, 'owes'),
      steps: [
        step(t('Open {units}.', quote), [...toUnits]),
        step(t('Tap “{owes}”.', { owes: t('Owes') }), ['tap', '.filter button:nth-child(2)']),
        step(t('Tap a unit to see what it owes.'), ['tap', '2A']),
      ],
    },
    colours: {
      ...units,
      title: t('What the colours on Units mean'),
      steps: [
        step(t('Open {units}.', quote), [...toUnits]),
        step(t('Filled orange: rent isn’t paid.'), ['show', '.tile.owes-rent']),
        step(t('Only the number is orange: the rent is paid, but not the water.'), ['show', '.tile.owes-water']),
        step(t('Grey with a check: everything is paid.'), ['show', '.tile.settled']),
      ],
    },
    debt: {
      title: t('Remove an old debt'),
      button: t('Open Units'),
      go: (d: Desk) => see(d, 'overdue'),
      steps: [
        step(t('Open {units}, then “{debt}”.', { ...quote, debt: t('Older debt') }), [...toUnits], ['tap', t('Older debt')]),
        step(t('Tap the unit, then the debt.'), ['tap', '2B'], ['tap', '.what']),
        step(t('Tap “{button}”. What they already paid stays.', { button: t('Remove debt') }), ['tap', t('Remove debt')]),
      ],
    },
    bills: {
      ...water,
      title: t('Enter the water bills and readings'),
      sample: () => unread('1C', null, false),
      steps: [
        step(t('Open {water}.', quote), ['tap', t('Water')]),
        step(t('Type the amount of each water bill.'), ['type', '.bill input', '2070']),
        step(t('Type each meter’s reading. What the unit pays shows beside it.'), ['type', `[id="reading-${sampleUnit('1C')}"]`, '203']),
      ],
    },
    reading: {
      ...water,
      title: t('Fix a wrong reading'),
      sample: () => unread('1C', 230),
      steps: [
        step(t('Open {water}. For last month’s reading, tap “‹”.', quote), ['tap', t('Water')], ['tap', t('Previous month')]),
        step(t('Type the right reading. Every unit’s water is worked out again.'), ['type', `[id="reading-${sampleUnit('1C')}"]`, '203']),
      ],
    },
    slips: {
      title: t('Print the slips'),
      button: t('Open Water'),
      go: (d: Desk) => d.go('water'),
      sample: () => unread('1C', 203),
      steps: [
        step(t('Open {water}, then tap the button that prints the slips.', quote), ['tap', t('Water')], ['tap', '.to-slips']),
        step(t('Choose their size, then tap “{print}”.', { print: t('Print all {n}', { n: 6 }) }), ['show', '.head .btn']),
      ],
    },
    out: {
      ...units,
      title: t('A tenant moves out'),
      steps: [
        step(t('Open {units} and tap the unit.', quote), [...toUnits], ['tap', '2C']),
        step(t('Tap “{button}”.', { button: t('Move tenant out') }), ['tap', t('Move tenant out')]),
        step(t('Check the date, the last reading and what they still owe.'), ['show', '[name=rent]']),
        step(t('Tap “{button}”. What’s unpaid stays listed under them.', { button: t('Mark as vacant') }), ['tap', t('Mark as vacant')]),
      ],
    },
    in: {
      ...units,
      title: t('A new tenant moves in'),
      sample: moved,
      steps: [
        step(t('Open {units} and tap the vacant unit.', quote), [...toUnits], ['tap', '2C']),
        step(t('Tap “{button}”.', { button: t('Move in a tenant') }), ['tap', t('Move in a tenant')]),
        step(t('Type the rent. If the first month isn’t a full one, type that rent too.'), ['type', '[name=rent]', '7800'], ['type', '[name=first]', '4000']),
        step(t('Tap “{button}”.', { button: t('Move in') }), ['tap', t('Move in')]),
      ],
    },
    raise: {
      ...units,
      title: t('Raise the rent'),
      steps: [
        step(t('Open {units}, tap the unit, then “{edit}”.', { ...quote, edit: t('Edit') }), [...toUnits], ['tap', '1A'], ['tap', t('Edit')]),
        step(t('Type the new rent.'), ['type', '[name=rent]', '5500']),
        step(t('Choose when it starts.'), ['tap', rentName(nextDates(sample().book.months[1]))]),
        step(t('Tap “{button}”.', { button: t('Save unit') }), ['tap', t('Save unit')]),
      ],
    },
    month: {
      title: t('See an earlier month'),
      button: t('Open Home'),
      go: (d: Desk) => d.go('home'),
      steps: [
        step(t('Tap “‹” beside the month at the top.'), ['tap', t('Previous month')]),
        step(t('Every screen now shows that month. Tap “›” to come back.'), ['tap', t('Next month')]),
      ],
    },
    months: {
      title: t('See payments month by month'),
      button: t('Open Units'),
      go: (d: Desk) => {
        d.setList({ filter: 'all', table: 'rent', property: 0 });
        d.go('units');
      },
      steps: [
        step(t('Open {units}, then tap “{months}”. It shows when each unit paid its rent.', { ...quote, months: t('By month') }), [...toUnits], ['tap', t('By month')]),
        step(t('Tap “{amounts}” to see how much rent each paid.', { amounts: t('Amounts') }), ['tap', t('Amounts')]),
        step(t('Tap “{water}” to see when the water was paid, and how much was used.', quote), ['tap', '.choice.wide button:nth-child(3)']),
      ],
    },
    earn: {
      ...money,
      title: t('Add a pension or other income'),
      steps: [
        step(t('Open {money}, then tap “{add}”.', { ...quote, add: t('Add') }), ['tap', t('Money')], ['tap', t('Add income or expense')]),
        step(t('Type the amount, and where it’s from.'), ['type', '[name=amount]', '10650'], ['tap', t('Pension')]),
        step(t('If it comes every month, turn on “{every}”.', { every: t('Every month') }), ['tap', '[role=switch]']),
        step(t('Tap “{save}”.', { save: t('Save') }), ['tap', t('Save')]),
      ],
    },
    spend: {
      ...money,
      title: t('Add an expense'),
      steps: [
        step(t('Open {money}, then tap “{add}”.', { ...quote, add: t('Add') }), ['tap', t('Money')], ['tap', t('Add income or expense')]),
        step(t('Tap “{expense}”.', { expense: t('Expense') }), ['tap', t('Expense')]),
        step(t('Type the amount, and what it was for.'), ['type', '[name=amount]', '1500'], ['tap', t('Repairs')]),
        step(t('Tap “{save}”.', { save: t('Save') }), ['tap', t('Save')]),
      ],
    },
    fix: {
      ...money,
      title: t('Change or delete income or an expense'),
      sample: pension,
      steps: [
        step(t('Open {money} and tap what you want to change.', quote), ['tap', t('Money')], ['tap', `[data-source="${t('Pension')}"]`]),
        step(t('Tap it again in the list.'), ['tap', '.source-dialog .item']),
        step(t('To change it, type the right amount, then tap “{save}”.', { save: t('Save') }), ['show', '[name=amount]']),
        step(t('To remove it, tap “{delete}”. If it came in earlier months too, tap “{stop}”: those months keep it.', { delete: t('Delete'), stop: t('Stop from {month}', { month: yearMonth(today().slice(0, 7)) }) }), [
          'tap',
          t('Stop from {month}', { month: yearMonth(today().slice(0, 7)) }),
        ]),
      ],
    },
  } satisfies Record<string, Answer>;
}
type Id = keyof ReturnType<typeof answers>;

const groups = {
  pay: ['paid', 'record', 'edit', 'remove', 'part', 'both', 'seen'],
  owe: ['unpaid', 'colours', 'debt'],
  water: ['bills', 'reading', 'slips'],
  tenants: ['out', 'in', 'raise'],
  money: ['earn', 'spend', 'fix'],
  months: ['month', 'months'],
} satisfies Record<string, Id[]>;
type Group = keyof typeof groups;
/** What's asked about most where it was opened comes first. */
const order: Record<View, Group[]> = {
  home: ['pay', 'owe', 'water', 'money', 'tenants', 'months'],
  units: ['tenants', 'owe', 'pay', 'water', 'money', 'months'],
  water: ['water', 'pay', 'owe', 'money', 'tenants', 'months'],
  money: ['money', 'pay', 'owe', 'water', 'tenants', 'months'],
  history: ['pay', 'money', 'owe', 'water', 'tenants', 'months'],
  slips: ['water', 'pay', 'owe', 'money', 'tenants', 'months'],
  changes: ['pay', 'owe', 'water', 'money', 'tenants', 'months'],
  settings: ['tenants', 'pay', 'owe', 'water', 'money', 'months'],
};

export function HowTo({ view }: { view: View }) {
  const { ask, stepBack } = useDesk();
  const [open, setOpen] = useState<Id | null>(null);
  const was = useRef<Id | null>(null); // to come back to in the list
  const all: Record<Id, Answer> = answers();
  const names: Record<Group, string> = { pay: t('Payments'), owe: t('Unpaid and debts'), water: t('Water and slips'), tenants: t('Tenants'), money: t('Money'), months: t('Months') };
  useEffect(() => {
    if (!open) return;
    was.current = open;
    stepBack.current = () => setOpen(null);
    return () => {
      stepBack.current = null;
    };
  }, [open, stepBack]);
  const close = (
    <button type="button" className="round" aria-label={t('Close')} onClick={() => ask(null)}>
      <Icon name="close" />
    </button>
  );
  if (open) return <Shown key={open} answer={all[open]} onBack={() => setOpen(null)} close={close} />;
  return (
    <div className="how-to">
      <header>
        <h2 id="dialog-title">{t('How do I…')}</h2>
        {close}
      </header>
      <div className="questions">
        {order[view].map((g) => (
          <section key={g}>
            <h3>{names[g]}</h3>
            {groups[g].map((id) => (
              <button key={id} type="button" className="item" ref={(el) => void (el && id === was.current && el.focus())} onClick={() => setOpen(id)}>
                <span>{all[id].title}</span>
                <Icon name="next" />
              </button>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function Shown({ answer, onBack, close }: { answer: Answer; onBack: () => void; close: ReactNode }) {
  const desk = useDesk();
  const [at, setAt] = useState(0);
  const [from, setFrom] = useState({ step: 0, times: 0 });
  return (
    <div className="how-to">
      <header>
        <button type="button" className="round" aria-label={t('Back')} onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2 id="dialog-title">{answer.title}</h2>
        {close}
      </header>
      <Film key={from.times} sample={answer.sample ?? sample} steps={answer.steps} from={from.step} onStep={setAt} />
      <ol>
        {answer.steps.map((s, i) => (
          <li key={i}>
            <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => setFrom({ step: i, times: from.times + 1 })}>
              <b>{i + 1}</b>
              <span>{s.text}</span>
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn main full"
        onClick={() => {
          desk.ask(null);
          answer.go(desk);
        }}
      >
        {answer.button}
      </button>
    </div>
  );
}
