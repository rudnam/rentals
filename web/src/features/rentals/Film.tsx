// Plays the app's own screens, with a made-up building in them, for the help.
// They're in a frame of their own, so they are laid out as on a phone
// whatever they're shown on, and nothing in them can be reached.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BookChange } from '../../api';
import { monthFor, rowsOf, shownMonths, today } from './book';
import { DeskContext, type Desk, isMonthly, type MoneyView, type UnitsList, type View } from './desk';
import { changed, type Sample } from './sample';
import { Shell, type Toast } from './Shell';

/**
 * What the hand does. It goes to a button by its name, or a unit's by the
 * unit's, and to anything else by a selector.
 */
export type Act = ['tap' | 'show', string] | ['type', string, string];
export interface Step {
  text: string;
  acts: Act[];
}

const size = { width: 344, height: 640 };
const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Plays the steps over and over from the given one; with less motion, shows it done. */
export function Film({ sample, steps, from, onStep }: { sample: () => Sample; steps: Step[]; from: number; onStep: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const [round, setRound] = useState(0);
  const [hand, setHand] = useState<{ x: number; y: number; tap?: boolean } | null>(null);

  useLayoutEffect(() => {
    const fit = () => box.current?.style.setProperty('--scale', String(box.current.clientHeight / size.height));
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, []);

  /** The frame starts empty, and some browsers empty it again once it has loaded. */
  function dress() {
    const inside = frame.current?.contentDocument;
    if (!inside?.head || inside.head.childElementCount) return;
    const root = document.documentElement;
    inside.documentElement.lang = root.lang;
    if (root.dataset.theme) inside.documentElement.dataset.theme = root.dataset.theme;
    const styles = [...document.querySelectorAll('link[rel=stylesheet], style')].map((el) => inside.importNode(el, true));
    const loaded = styles.map((el) => el.nodeName === 'LINK' && new Promise((done) => (el.addEventListener('load', done), el.addEventListener('error', done))));
    inside.head.append(...styles);
    // Forms focus their first box, which would open the phone's keyboard.
    (inside.defaultView as Window & typeof globalThis).HTMLElement.prototype.focus = () => {};
    void Promise.all(loaded).then(() => frame.current?.contentDocument === inside && setDoc(inside));
  }
  useEffect(dress, []);

  useEffect(() => {
    if (!doc) return;
    let on = true;
    const still = isStill();
    const rest = async (ms: number) => {
      await wait(ms);
      if (!on) throw new Error('stopped');
    };
    async function perform([what, at, text]: Act, quick: boolean) {
      let el: HTMLElement | undefined;
      for (let i = 0; i < 40 && !el; i++) {
        await rest(i ? 50 : 0);
        el = find(doc!, at);
      }
      if (!el) return console.error(`help: nothing to ${what} at ${at}`);
      bring(el);
      if (!quick) {
        const r = el.getBoundingClientRect();
        const to = { x: r.x + Math.min(r.width / 2, 130), y: r.y + r.height / 2 };
        setHand(to);
        await rest(650);
        setHand({ ...to, tap: true });
        await rest(180);
        setHand(to);
      }
      if (what === 'tap') el.click();
      if (what === 'type') {
        const input = el as HTMLInputElement;
        const all = quick || input.type === 'date' ? [text!] : [...text!].map((_, i) => text!.slice(0, i + 1));
        for (const value of all) {
          // As typing does: React hears of it, where setting input.value is its own.
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await rest(quick ? 0 : 110);
        }
        if (input.closest('.water-page')) await rest(700); // it saves once typing stops
      }
      await rest(quick ? 30 : 500);
    }
    async function play() {
      for (let first = from; ; first = 0) {
        setHand(null);
        setRound((n) => n + 1);
        delete box.current!.dataset.done;
        await rest(60);
        for (const [i, { text, acts }] of steps.entries()) {
          const quick = still || i < first;
          if (i >= first) onStep(i);
          if (!quick) await rest(500 + text.length * 18);
          for (const act of acts) await perform(act, quick);
          if (i === steps.length - 1) box.current!.dataset.done = 'true';
          if (still && i === first) return;
          if (!quick) await rest(900);
        }
        setHand(null);
        await rest(2600);
      }
    }
    play().catch(() => {});
    return () => {
      on = false;
    };
  }, [doc]);

  return (
    <div className="film" ref={box} aria-hidden="true">
      <iframe ref={frame} width={size.width} height={size.height} scrolling="no" tabIndex={-1} inert onLoad={dress} />
      {doc && createPortal(<Stage key={round} sample={sample} />, doc.body)}
      {hand && <i className={hand.tap ? 'hand tap' : 'hand'} style={{ left: `calc(${hand.x}px * var(--scale))`, top: `calc(${hand.y}px * var(--scale))` }} />}
    </div>
  );
}

/** In the open dialog, or the message below it, or else the details, or the page. */
function find(doc: Document, at: string): HTMLElement | undefined {
  const pane = '.with-pane .pane:not([inert])';
  const within = doc.querySelector('dialog[open]') ? ['dialog[open]'] : [pane, '.toast', '.desk'];
  for (const place of within) {
    for (const root of doc.querySelectorAll(place)) {
      const all = [...root.querySelectorAll<HTMLElement>(/^[.[]/.test(at) ? at : 'button')].filter((el) => el.checkVisibility?.() ?? el.offsetWidth > 0);
      if (/^[.[]/.test(at)) {
        if (all.length) return all[0];
        continue;
      }
      const el = all.find((b) => [b.getAttribute('aria-label'), b.textContent?.trim()].includes(at)) ?? all.find((b) => b.querySelector('strong')?.textContent === at);
      if (el) return el;
    }
  }
}

/** Scrolls it into sight, and only inside the frame. */
function bring(el: HTMLElement) {
  if (el.closest('nav, .toast, .month')) return;
  const view = el.ownerDocument.defaultView!;
  let by = el.getBoundingClientRect().top - view.innerHeight * 0.45;
  if (Math.abs(by) < view.innerHeight * 0.32) return;
  for (let up = el.parentElement; up && by; up = up.parentElement) {
    if (!/auto|scroll/.test(view.getComputedStyle(up).overflowY)) continue;
    const was = up.scrollTop;
    up.scrollTop += by;
    by -= up.scrollTop - was;
  }
  if (!el.closest('dialog, .pane')) view.scrollBy(0, by);
}

/** The app around the sample. */
function Stage({ sample }: { sample: () => Sample }) {
  const [data, setData] = useState(sample);
  const latest = useRef(data);
  const [view, setView] = useState<View>('home');
  const [monthId, setMonthId] = useState(data.book.months.at(-1)!.id);
  const [selected, setSelected] = useState<number | null>(null);
  const [dialog, setDialog] = useState<ReactNode>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [list, setList] = useState<UnitsList>({ filter: 'all', table: '', property: 0 });
  const [money, setMoney] = useState<MoneyView>({ kind: 'income', time: today().slice(0, 7) });
  const [payFind, setPayFind] = useState('');
  const entering: Desk['entering'] = useRef(null);
  const stepBack: Desk['stepBack'] = useRef(null);
  const { book } = data;
  const shown = shownMonths(book, view);
  const { month } = (isMonthly(view) && shown.find((x) => x.month.id === monthId)) || shown.at(-1)!;
  const rows = useMemo(() => rowsOf(book, month), [book, month]);

  const make = (change: BookChange) => {
    latest.current = changed(latest.current, change);
    setData(latest.current);
    return latest.current.book;
  };
  const save: Desk['save'] = async (change, done, undo) => {
    await wait(100); // as over the network
    const before = latest.current.book;
    const after = make(typeof change === 'function' ? change(before) : change);
    if (done) {
      setToast({
        text: done,
        undo: undo && (() => {
          undo(before, after).forEach(make);
          setToast(null);
        }),
      });
    }
    return after;
  };
  const go = (to: View, id?: number) => {
    setView(to);
    setSelected(null);
    setPayFind('');
    setMonthId(id ?? monthFor(latest.current.book, to).id);
  };
  const hop = (by: number) => setMonthId((shown[shown.findIndex((x) => x.month === month) + by]?.month ?? month).id);
  const nothing = () => {};
  const desk: Desk = {
    book, month, shown, rows, selected, list, money, payFind, entering, stepBack, save, go,
    current: month === book.months.at(-1), waterOpen: true, tap: save, open: setSelected, ask: setDialog,
    setList: (l) => setList((old) => ({ ...old, ...l })),
    setMoney: (m) => setMoney((old) => ({ ...old, ...m })),
    setPayFind, goMonth: setMonthId,
    seePayments: (unit = '') => {
      go('history');
      setPayFind(unit);
    },
    enter: (_, id) => go('water', id),
    startNext: nothing, fail: nothing, help: nothing,
    replace: () => Promise.resolve(book),
  };
  return (
    <DeskContext value={desk}>
      <Shell view={view} email="" toast={toast} hop={hop} later={() => hop(1)}>
        {/* showModal would take the focus. */}
        {dialog && (
          <dialog open className="staged">
            {dialog}
          </dialog>
        )}
      </Shell>
    </DeskContext>
  );
}

