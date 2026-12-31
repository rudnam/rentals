import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { api, ApiError, errorMessage, type BookChange } from '../../api';
import { t, tn } from '../../i18n';
import {
  enqueueChange,
  isNetworkError,
  listQueue,
  loadBook,
  newKey,
  removeQueueItem,
  rewriteQueueId,
  saveBook,
  updateQueueItem,
  type QueuedChange,
} from '../../offline';
import { navigate, useRoute } from '../../router';
import { datesLabel, monthFor, nextDates, nextMonth, rowsOf, shownMonths, startsItself, unclosed, type Book } from './book';
import { DeskContext, useDesk, type Desk, type HistoryTab, type UnitsList, type View } from './desk';
import { ImportSheet } from './Import';
import { DateFields, StartMonthDialog, undoMonth } from './dialogs';
import { firstVisit, HowTo } from './HowTo';
import { applyLocal, findCreatedId } from './localBook';
import './rentals.css';
import { Settings, type Account } from './Settings';
import { SidebarEdge, useSidebar } from './SidebarEdge';
import { viewOf } from './Nav';
import { Shell, type Toast } from './Shell';
import { Skeleton } from './Skeleton';
import { DialogForm, Modal } from './ui';

/** The whole app once signed in: a landlord's book, month by month. */
export function RentalsPage({ account, notices, reminder }: { account: Account; notices: ReactNode; reminder: ReactNode }) {
  const [book, setBook] = useState<Book | null>(null);
  const [failed, setFailed] = useState('');
  const [monthId, setMonthId] = useState<number | null>(null); // null: the latest
  const [slide, setSlide] = useState('');
  const [dialog, setDialog] = useState<ReactNode>(null);
  const [saving, setSaving] = useState(0); // changes on their way
  const [toast, setToast] = useState<Toast | null>(null);
  const [list, setList] = useState<UnitsList>({ filter: 'all', sort: 'unit', up: false, property: 0, find: '' });
  const [history, setHistory] = useState<HistoryTab>('payments');
  const [payFind, setPayFind] = useState('');
  const entering: Desk['entering'] = useRef(null);
  const stepBack: Desk['stepBack'] = useRef(null);
  const [sidebar, setSidebar] = useSidebar();
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const accountId = account.owner?.id ?? null;
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pending, setPending] = useState<QueuedChange[]>([]);
  const [syncing, setSyncing] = useState(false);
  const pendingRef = useRef<QueuedChange[]>([]);
  const syncingRef = useRef(false);
  const setQueue = useCallback((items: QueuedChange[]) => {
    pendingRef.current = items;
    setPending(items);
  }, []);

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
    if (b.units.length && firstVisit()) setDialog(<HowTo view="home" />);
  }

  /** Replays queued offline changes in FIFO order, remapping temporary IDs. */
  const sync = useCallback(
    async (retryFailed = false) => {
      if (syncingRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      const initial = await listQueue(accountId);
      setQueue(initial);
      const runnable = initial.filter((x) => x.status === 'pending' || retryFailed);
      if (!runnable.length) return;

      syncingRef.current = true;
      setSyncing(true);
      let serverBook: Book | null = null;
      let syncedAny = false;
      try {
        // Fetch authoritative server book before replaying so temp-ID diffs are exact.
        serverBook = await api.book();
        setOnline(true);

        for (const item of runnable) {
          // Re-read in case an earlier iteration remapped a temp ID in this item.
          const freshList = await listQueue(accountId);
          const current = freshList.find((x) => x.id === item.id);
          if (!current) continue;
          try {
            const beforeBook = serverBook;
            const afterBook = await api.changeBook(current.change, current.key, accountId);
            if (current.temp) {
              const realId = findCreatedId(current.temp.kind, beforeBook, afterBook);
              if (realId !== null) await rewriteQueueId(accountId, current.temp.kind, current.temp.id, realId);
            }
            if (current.id !== undefined) await removeQueueItem(current.id);
            serverBook = afterBook;
            syncedAny = true;
            setQueue(await listQueue(accountId));
          } catch (err) {
            if (isNetworkError(err)) {
              setOnline(false);
              break;
            }
            if (err instanceof ApiError && err.status === 401) break;
            await updateQueueItem({ ...current, status: 'failed', error: errorMessage(err) });
            setQueue(await listQueue(accountId));
          }
        }

        const rest = await listQueue(accountId);
        setQueue(rest);
        if (serverBook) {
          let finalBook = serverBook;
          for (const rem of rest) finalBook = applyLocal(finalBook, rem.change).book;
          now.current = finalBook;
          setBook(finalBook);
          void saveBook(accountId, finalBook);
          if (syncedAny && !rest.length) {
            setToast({ text: t('All changes synced') });
          }
        }
      } catch (err) {
        if (isNetworkError(err)) setOnline(false);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [accountId, setQueue],
  );

  const load = useCallback(async () => {
    const queued = await listQueue(accountId);
    setQueue(queued);
    if (queued.length) {
      if (typeof navigator === 'undefined' || navigator.onLine) await sync(false);
      return;
    }
    const first = !now.current;
    enqueue(() => api.book()).then(
      (b) => {
        setOnline(true);
        setFailed('');
        void saveBook(accountId, b);
        if (first) welcome(b);
      },
      async (err) => {
        if (isNetworkError(err)) {
          setOnline(false);
          if (!now.current) {
            const cached = await loadBook(accountId);
            if (cached?.book) {
              now.current = cached.book;
              setBook(cached.book);
              return;
            }
          } else {
            return;
          }
        } else {
          now.current = null;
          setBook(null);
        }
        setFailed(errorMessage(err));
      },
    );
  }, [accountId, enqueue, setQueue, sync]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const queued = await listQueue(accountId);
      if (!alive) return;
      setQueue(queued);
      // Hydrate from cache right away when offline or when local unsynced edits exist;
      // online with an empty queue lets the server answer first (so Skeleton & 403s behave normally).
      if (queued.length || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        const cached = await loadBook(accountId);
        if (!alive) return;
        if (cached?.book && !now.current) {
          now.current = cached.book;
          setBook(cached.book);
        }
      }
      void load();
    })();
    // Pick up what another device changed, or sync when back online.
    const back = () => document.visibilityState === 'visible' && void load();
    const wentOnline = () => {
      setOnline(true);
      void load();
    };
    const wentOffline = () => setOnline(false);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', wentOnline);
    window.addEventListener('offline', wentOffline);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', wentOnline);
      window.removeEventListener('offline', wentOffline);
    };
  }, [accountId, load, setQueue]);

  // Retry pending changes periodically in case signal returns without a browser 'online' event.
  const hasPending = pending.some((x) => x.status === 'pending');
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(() => void sync(false), 4000);
    return () => clearInterval(timer);
  }, [hasPending, sync]);

  // A new month starts by itself on its first day. A refusal means another
  // device was first, whose month the next load brings.
  const tried = useRef('');
  useEffect(() => {
    if (!online || pending.length) return;
    const dates = book && !dialog ? startsItself(book) : undefined;
    if (!dates || tried.current === dates.starts_on) return;
    tried.current = dates.starts_on;
    enqueue(() => api.changeBook(['POST', '/months', dates])).then(
      (b) => {
        void saveBook(accountId, b);
        setToast((shown) => shown ?? { text: t('{dates} started', { dates: datesLabel(dates) }) });
      },
      () => {},
    );
  }, [accountId, book, dialog, enqueue, online, pending.length]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(timer);
  }, [toast]);

  const view = viewOf(route.page);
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
  const shown = book ? shownMonths(book, view) : [];
  const month = (view !== 'settings' && shown.find((x) => x.month.id === monthId)?.month) || book?.months.at(-1);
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

  if (!book && !failed) return <Skeleton />;
  if (!book) {
    return (
      <div className="page">
        <p role="alert" className="error">
          {failed}{' '}
          <button
            className="link"
            onClick={() => {
              setFailed('');
              load();
            }}
          >
            {t('Try again')}
          </button>{' '}
          {account.owner && (
            <button className="link" onClick={() => account.onOpen(null)}>
              {t('Back to my account')}
            </button>
          )}
        </p>
      </div>
    );
  }

  const save: Desk['save'] = async (change, done, undo) => {
    let before = book;
    setSaving((n) => n + 1);
    const key = newKey();
    let queuedOffline = false;
    const applyOffline = async (b: Book, c: BookChange) => {
      queuedOffline = true;
      const local = applyLocal(b, c);
      await enqueueChange({
        key,
        accountId,
        change: c,
        label: local.label,
        temp: local.temp,
        createdAt: Date.now(),
        status: 'pending',
      });
      await saveBook(accountId, local.book);
      setQueue(await listQueue(accountId));
      return local.book;
    };
    const after = await enqueue(async (b) => {
      before = b!;
      const c = typeof change === 'function' ? change(b!) : change;
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || pendingRef.current.length > 0) {
        const next = await applyOffline(b!, c);
        if (typeof navigator === 'undefined' || navigator.onLine) void sync(false);
        return next;
      }
      try {
        const res = await api.changeBook(c, key, accountId);
        setOnline(true);
        void saveBook(accountId, res);
        return res;
      } catch (err) {
        if (isNetworkError(err)) {
          setOnline(false);
          return applyOffline(b!, c);
        }
        throw err;
      }
    }).finally(() => setSaving((n) => n - 1));
    if (queuedOffline && !done) setToast({ text: t('No signal. It will save once you’re back online.'), bad: true });
    else if (done) setToast({ text: done, undo: undo && (() => void takeBack(undo(before, after))) });
    return after;
  };
  const replace: Desk['replace'] = async (request, done) => {
    const after = await enqueue(request);
    void saveBook(accountId, after);
    chosen.current = false;
    setMonthId(null);
    setToast({ text: done(after) });
    welcome(after);
    return after;
  };
  async function takeBack(changes: BookChange[]) {
    setToast(null);
    try {
      for (const c of changes) await save(c);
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
  function hop(by: number) {
    const to = shown[shown.findIndex((x) => x.month === month) + by];
    if (to) goMonth(to.month.id);
  }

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
    shown,
    current: at === book.months.length - 1,
    waterOpen: at >= book.months.length - 2,
    rows,
    selected,
    list,
    setList: (l) => setList((old) => ({ ...old, ...l })),
    history,
    setHistory,
    payFind,
    setPayFind,
    seePayments: (unit = '') => {
      desk.go('history');
      setPayFind(unit);
    },
    startNext,
    entering,
    enter: (what, id) => {
      entering.current = what;
      desk.go('water', id);
    },
    go: (v, id) => {
      setSlide('');
      if (v === 'history') {
        setHistory('payments');
        setPayFind('');
      }
      given.current = !!id && v !== view;
      if (id || !chosen.current) showFor(v, book, id);
      navigate(v);
    },
    goMonth,
    open,
    ask: setDialog,
    help: () => setDialog(<HowTo view={selected ? 'units' : view} />),
    save,
    tap,
    fail,
    stepBack,
    replace,
  };

  async function discardPending(id: number) {
    await removeQueueItem(id);
    const rest = await listQueue(accountId);
    setQueue(rest);
    if (!rest.length && online) void load();
  }

  const failedCount = pending.filter((x) => x.status === 'failed').length;
  const offlineBanner = (!online || pending.length > 0) && (
    <div className={`notice row offline-bar${failedCount ? ' warn' : ''}`} role="status">
      <span className="grow">
        {failedCount
          ? tn(failedCount, '{n} change couldn’t sync.', '{n} changes couldn’t sync.')
          : syncing
            ? t('Syncing changes…')
            : !online && pending.length
              ? t('Offline — {what} waiting for signal.', { what: tn(pending.length, '{n} change', '{n} changes') })
              : !online
                ? t('Offline — showing saved records. Changes will sync once you’re back online.')
                : tn(pending.length, '{n} change waiting to sync.', '{n} changes waiting to sync.')}
      </span>
      {pending.length > 0 && (
        <button
          type="button"
          className="secondary"
          onClick={() =>
            setDialog(
              <PendingDialog
                items={pending}
                online={online}
                syncing={syncing}
                onSync={() => void sync(true)}
                onDiscard={discardPending}
                onClose={() => setDialog(null)}
              />,
            )
          }
        >
          {t('Review')} ({pending.length})
        </button>
      )}
    </div>
  );

  if (!month) {
    return (
      <DeskContext value={desk}>
        <FirstMonth account={account} notices={<>{offlineBanner}{notices}{reminder}</>} />
      </DeskContext>
    );
  }
  return (
    <DeskContext value={desk}>
      <Shell
        view={view}
        email={account.email}
        toast={toast}
        hop={hop}
        later={later}
        slide={slide}
        style={sidebar ? ({ '--side': `${sidebar}px` } as CSSProperties) : undefined}
        edge={<SidebarEdge width={sidebar} onResize={setSidebar} />}
        main={{ ref: main, ...swipe(hop, view !== 'settings') }}
        notices={
          <div className="notices no-print">
            {offlineBanner}
            {notices}
            {['home', 'settings'].includes(view) && reminder}
          </div>
        }
        settings={<Settings account={account} />}
      >
        {saving > 0 && !dialog && <i className="saving no-print" />}
        {dialog && <Modal onClose={() => setDialog(null)}>{dialog}</Modal>}
      </Shell>
    </DeskContext>
  );
}

/** Lists offline changes waiting to sync (or rejected by the server). */
function PendingDialog(props: {
  items: QueuedChange[];
  online: boolean;
  syncing: boolean;
  onSync: () => void;
  onDiscard: (id: number) => Promise<void>;
  onClose: () => void;
}) {
  const [list, setList] = useState(props.items);
  async function drop(id: number) {
    await props.onDiscard(id);
    const next = list.filter((x) => x.id !== id);
    setList(next);
    if (!next.length) props.onClose();
  }
  return (
    <div className="pending-dialog">
      <h2 id="dialog-title">{t('Pending changes')}</h2>
      <ul className="pending-list">
        {list.map((item) => (
          <li key={item.id ?? item.key}>
            <div className="grow">
              <strong>{item.label}</strong>
              <small className={item.status === 'failed' ? 'error' : 'muted'}>
                {item.status === 'failed' ? item.error || t('Couldn’t sync') : t('Waiting for signal')}
              </small>
            </div>
            {item.id !== undefined && (
              <button type="button" className="text warn" onClick={() => void drop(item.id!)}>
                {t('Discard')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="dialog-buttons">
        <button
          type="button"
          className="btn main"
          disabled={!props.online || props.syncing}
          onClick={() => {
            props.onSync();
            props.onClose();
          }}
        >
          {t('Sync now')}
        </button>
        <button type="button" className="btn" onClick={props.onClose}>
          {t('Close')}
        </button>
      </div>
    </div>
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
