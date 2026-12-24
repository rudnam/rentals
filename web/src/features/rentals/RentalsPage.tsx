import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { api, errorMessage, type BookChange } from '../../api';
import { t, type Key } from '../../i18n';
import { navigate, useRoute } from '../../router';
import { datesLabel, monthFor, monthLabel, nextDates, nextMonth, rowsOf, startsItself, unclosed, type Book } from './book';
import { DeskContext, useDesk, type Desk, type UnitsList, type View } from './desk';
import { ImportSheet } from './Import';
import { DateFields, MonthsDialog, StartMonthDialog, undoMonth } from './dialogs';
import { History } from './History';
import { Home } from './Home';
import { firstVisit, HowTo } from './HowTo';
import './rentals.css';
import { Settings, type Account } from './Settings';
import { SidebarEdge, useSidebar } from './SidebarEdge';
import { Slips } from './Slips';
import { DialogForm, Icon, Modal, type IconName } from './ui';
import { UnitPane } from './UnitPane';
import { Units } from './Units';
import { Water } from './Water';

const views: [View, Key][] = [
  ['home', 'Home'],
  ['units', 'Units'],
  ['water', 'Water'],
  ['history', 'History'],
  ['slips', 'Slips'],
  ['settings', 'Settings'],
];

interface Toast {
  text: string;
  undo?: () => void;
  bad?: boolean;
}

/** The whole app once signed in: a landlord's book, month by month. */
export function RentalsPage({ account, notices, reminder }: { account: Account; notices: ReactNode; reminder: ReactNode }) {
  const [book, setBook] = useState<Book | null>(null);
  const [failed, setFailed] = useState('');
  const [monthId, setMonthId] = useState<number | null>(null); // null: the latest
  const [slide, setSlide] = useState('');
  const [dialog, setDialog] = useState<ReactNode>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [list, setList] = useState<UnitsList>({ filter: 'all', sort: 'unit', up: false, property: 0, find: '' });
  const entering: Desk['entering'] = useRef(null);
  const stepBack: Desk['stepBack'] = useRef(null);
  const [sidebar, setSidebar] = useSidebar();
  const route = useRoute();
  const main = useRef<HTMLElement>(null);

  // One request at a time, so an earlier answer never replaces a later one.
  const now = useRef<Book | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useRef((request: (b: Book | null) => Promise<Book>) => {
    const next = queue.current
      .catch(() => {})
      .then(() => request(now.current))
      .then((b) => {
        now.current = b;
        setBook(b);
        return b;
      });
    queue.current = next;
    return next;
  }).current;

  /** Shows how to use it, once there are units to do it with. */
  function welcome(b: Book) {
    if (b.units.length && firstVisit()) setDialog(<HowTo />);
  }
  const load = useRef(() => {
    const first = !now.current;
    enqueue(() => api.book()).then(
      (b) => {
        setFailed('');
        if (first) welcome(b);
      },
      (err) => setFailed(errorMessage(err)),
    );
  }).current;
  useEffect(() => {
    load();
    // Pick up what another device changed.
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  // A new month starts by itself on its first day. A refusal means another
  // device was first, whose month the next load brings.
  const tried = useRef('');
  useEffect(() => {
    const dates = book && !dialog ? startsItself(book) : undefined;
    if (!dates || tried.current === dates.starts_on) return;
    tried.current = dates.starts_on;
    enqueue(() => api.changeBook(['POST', '/months', dates])).then(
      () => setToast((shown) => shown ?? { text: t('{dates} started', { dates: datesLabel(dates) }) }),
      () => {},
    );
  }, [book, dialog, enqueue]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(timer);
  }, [toast]);

  const view = views.find(([v]) => v === route.page)?.[0] ?? 'home';
  // Unless a month was chosen, each screen shows the one it's about.
  const chosen = useRef(false);
  const given = useRef(false); // the screen was opened at a month of its own
  const showFor = (v: View, b: Book, id = monthFor(b, v).id) => setMonthId(id === b.months.at(-1)!.id ? null : id);
  const months = book?.months.length;
  useLayoutEffect(() => {
    if (book && months && !chosen.current && !given.current) showFor(view, book);
    given.current = false;
  }, [view, months]);
  // Settings are always the latest month's.
  const month = (view !== 'settings' && book?.months.find((m) => m.id === monthId)) || book?.months.at(-1);
  const rows = useMemo(() => (book && month ? rowsOf(book, month) : []), [book, month]);
  const row = view === 'settings' ? undefined : rows.find((r) => r.unit.id === Number(route.params.get('unit')));
  const selected = row?.unit.id ?? null;

  function open(unitId: number | null) {
    navigate(view, unitId ? { unit: unitId } : undefined);
  }
  // Closing the details returns to the row they were opened from.
  const was = useRef<number | null>(null);
  useEffect(() => {
    if (was.current && !selected) {
      document.querySelector<HTMLElement>(`.desk main [data-unit="${was.current}"]`)?.focus({ preventScroll: true });
    }
    was.current = selected;
  }, [selected]);

  useEffect(() => {
    main.current?.scrollTo(0, 0);
    scrollTo(0, 0); // on a phone the page itself scrolls
  }, [view]);

  useEffect(() => {
    if (!selected) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) open(null);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (!book) {
    return (
      <div className="page">
        {failed ? (
          <p role="alert" className="error">
            {failed}{' '}
            <button className="link" onClick={load}>
              {t('Try again')}
            </button>{' '}
            {account.owner && (
              <button className="link" onClick={() => account.onOpen(null)}>
                {t('Back to my account')}
              </button>
            )}
          </p>
        ) : (
          <p className="muted">{t('Loading…')}</p>
        )}
      </div>
    );
  }

  const save: Desk['save'] = async (change, done, undo) => {
    let before = book;
    const after = await enqueue((b) => {
      before = b!;
      return api.changeBook(typeof change === 'function' ? change(b!) : change);
    });
    if (done) setToast({ text: done, undo: undo && (() => void takeBack(undo(before, after))) });
    return after;
  };
  const replace: Desk['replace'] = async (request, done) => {
    const after = await enqueue(request);
    chosen.current = false;
    setMonthId(null);
    setToast({ text: done(after) });
    welcome(after);
    return after;
  };
  async function takeBack(changes: BookChange[]) {
    setToast(null);
    try {
      for (const c of changes) await enqueue(() => api.changeBook(c));
    } catch (err) {
      fail(err);
    }
  }
  const tap: Desk['tap'] = (...args) =>
    save(...args).catch((err) => {
      fail(err);
      return book;
    });
  const fail = (err: unknown) => setToast({ text: errorMessage(err), bad: true });

  const at = month ? book.months.indexOf(month) : -1;
  function goMonth(id: number) {
    const to = now.current!.months.findIndex((m) => m.id === id);
    if (to === at) return;
    chosen.current = to < now.current!.months.length - 1;
    setSlide(to > at ? 'later' : 'earlier');
    setMonthId(to === now.current!.months.length - 1 ? null : id);
  }
  const hop = (by: number) => book.months[at + by] && goMonth(book.months[at + by].id);

  const next = nextMonth(book);
  /** The arrow after the latest month starts the next one, once it has begun. */
  function later() {
    if (at < book!.months.length - 1) hop(1);
    else if (next) startNext();
  }
  /** Asks only when the dates are still ahead, or the water of the month before would be left unfinished. */
  function startNext() {
    if (!next || unclosed(book!)) return setDialog(<StartMonthDialog />);
    setSlide('later');
    void tap(['POST', '/months', next], t('{dates} started', { dates: datesLabel(next) }), undoMonth);
  }

  const desk: Desk = {
    book,
    month: month!,
    current: at === book.months.length - 1,
    waterOpen: at >= book.months.length - 2,
    rows,
    selected,
    list,
    setList: (l) => setList((old) => ({ ...old, ...l })),
    startNext,
    entering,
    enter: (what, id) => {
      entering.current = what;
      desk.go('water', id);
    },
    go: (v, id) => {
      setSlide('');
      given.current = !!id && v !== view;
      if (id || !chosen.current) showFor(v, book, id);
      navigate(v);
    },
    goMonth,
    open,
    ask: setDialog,
    save,
    tap,
    fail,
    stepBack,
    replace,
  };

  if (!month) {
    return (
      <DeskContext value={desk}>
        <FirstMonth account={account} notices={<>{notices}{reminder}</>} />
      </DeskContext>
    );
  }
  return (
    <DeskContext value={desk}>
      <div className={row ? 'desk with-pane' : 'desk'} style={sidebar ? ({ '--side': `${sidebar}px` } as CSSProperties) : undefined}>
        <aside className="no-print">
          <b className="name">{t('Rentals')}</b>
          <nav aria-label={t('Sections')}>
            {views.map(([v, label]) => (
              <button key={v} type="button" className={v} aria-current={v === view ? 'page' : undefined} onClick={() => desk.go(v)}>
                <Icon name={v as IconName} />
                {t(label)}
              </button>
            ))}
            <button type="button" className="help" aria-haspopup="dialog" onClick={() => setDialog(<HowTo />)}>
              <Icon name="help" />
              {t('How to use')}
            </button>
          </nav>
        </aside>
        <SidebarEdge width={sidebar} onResize={setSidebar} />
        <main ref={main} {...swipe(hop, view !== 'settings')}>
          {view !== 'settings' && (
            <div className="month no-print">
              <button type="button" className="round" aria-label={t('Previous month')} disabled={at === 0} onClick={() => hop(-1)}>
                <Icon name="back" />
              </button>
              <button type="button" className="label" aria-haspopup="dialog" onClick={() => setDialog(<MonthsDialog />)}>
                {monthLabel(month)}
                {!desk.current && <small>{t('Past month')}</small>}
              </button>
              <button type="button" className="round" aria-label={desk.current && next ? t('Start {dates}', { dates: datesLabel(next) }) : t('Next month')} disabled={desk.current && !next} onClick={later}>
                <Icon name="next" />
              </button>
              <button type="button" className="round phone-only" aria-label={t('How to use')} aria-haspopup="dialog" onClick={() => setDialog(<HowTo />)}>
                <Icon name="help" />
              </button>
              <button type="button" className="round phone-only" aria-label={t('Settings')} onClick={() => desk.go('settings')}>
                <Icon name="settings" />
              </button>
            </div>
          )}
          <div className="notices no-print">
            {notices}
            {['home', 'settings'].includes(view) && reminder}
          </div>
          <div key={`${view} ${month.id}`} className={`arrive ${slide}`}>
            {view === 'home' && <Home />}
            {view === 'units' && <Units />}
            {view === 'water' && <Water />}
            {view === 'history' && <History />}
            {view === 'slips' && <Slips />}
            {view === 'settings' && <Settings account={account} />}
          </div>
        </main>
        <Pane>{row && <UnitPane row={row} />}</Pane>
        {dialog && <Modal onClose={() => setDialog(null)}>{dialog}</Modal>}
        <div className={toast ? 'toast on no-print' : 'toast no-print'} role="status">
          {toast && (
            <>
              <span className={toast.bad ? 'bad' : ''}>
                {!toast.bad && <Icon name="check" />}
                {toast.text}
              </span>
              {toast.undo && (
                <button type="button" onClick={toast.undo}>
                  {t('Undo')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </DeskContext>
  );
}

/** Keeps the last unit in place while the details slide away. */
function Pane({ children }: { children: ReactNode }) {
  const last = useRef<ReactNode>(null);
  if (children) last.current = children;
  return (
    <section className="pane no-print" aria-label={t('Unit details')} inert={!children}>
      {last.current}
    </section>
  );
}

/** A new account: nothing to show until there's a month to put it in. */
function FirstMonth({ account, notices }: { account: Account; notices: ReactNode }) {
  const { save } = useDesk();
  const [empty, setEmpty] = useState(false);
  return (
    <main className="desk first-month">
      <div className="notices">{notices}</div>
      <img src="/icon.svg" alt="" />
      {empty ? (
        <>
          <DialogForm title={t('Start your first month')} save={t('Start')} cancel={null} onSave={(v) => save(['POST', '/months', v])}>
            <p>{t('Use the dates on your water bill. You can change them later, and you’ll add your units next.')}</p>
            <DateFields dates={nextDates()} />
          </DialogForm>
          <button type="button" className="btn full" onClick={() => setEmpty(false)}>
            {t('Use a spreadsheet instead')}
          </button>
        </>
      ) : (
        <>
          <h2>{t('Bring in your spreadsheet')}</h2>
          <p className="muted">{t('Choose the Excel file you use every month. Your units, tenants, payments and unpaid balances come with it.')}</p>
          <ImportSheet />
          <div className="no-sheet">
            {t('No spreadsheet?')}
            <button type="button" className="btn" onClick={() => setEmpty(true)}>
              {t('Start with an empty month')}
            </button>
          </div>
        </>
      )}
      {!account.owner &&
        account.access?.owners.map((o) => (
          <div key={o.id} className="no-sheet">
            <span className="email">{t('{email} made you an admin', { email: o.email })}</span>
            <button type="button" className="btn" onClick={() => account.onOpen(o)}>
              {t('Open')}
            </button>
          </div>
        ))}
      <p className="signed-in">
        {account.email}
        <button type="button" className="text" onClick={account.onSignOut}>
          {t('Sign out')}
        </button>
      </p>
    </main>
  );
}

/** On a phone, a swipe across the page goes to the next or previous month. */
function swipe(hop: (by: number) => void, on: boolean) {
  if (!on) return {};
  return {
    onTouchStart(e: TouchEvent<HTMLElement>) {
      const el = e.target as HTMLElement;
      const start = e.touches.length === 1 && !el.closest('input, select, .history');
      e.currentTarget.dataset.from = start ? `${e.touches[0].clientX},${e.touches[0].clientY}` : '';
    },
    onTouchEnd(e: TouchEvent<HTMLElement>) {
      const from = e.currentTarget.dataset.from;
      if (!from) return;
      const [x, y] = from.split(',').map(Number);
      const [dx, dy] = [e.changedTouches[0].clientX - x, e.changedTouches[0].clientY - y];
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) hop(dx < 0 ? 1 : -1);
    },
  };
}
