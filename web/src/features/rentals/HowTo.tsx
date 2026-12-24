// How to use the app, on a few cards to swipe through: shown the first time,
// and again whenever "?" is tapped. Each card plays what it says, over and over.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { t } from '../../i18n';
import { useDesk } from './desk';
import { Icon } from './ui';

const key = 'rentals.how-to';
/** Whether this browser has shown the cards; from then on it has. */
export function firstVisit() {
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, 'seen');
    return localStorage.getItem(key) !== null;
  } catch {
    return false; // storage blocked: don't show them every time
  }
}

const on = (...names: (string | false)[]) => names.filter(Boolean).join(' ');

/** A finger, at x and y in the picture; tapping, or gone. */
function Hand({ x, y, tap, gone }: { x: number; y: number; tap?: boolean; gone?: boolean }) {
  return <i className={on('hand', !!tap && 'tap')} style={{ translate: `${x}px ${y}px`, opacity: gone ? 0 : 1 }} />;
}

interface Scene {
  title: () => string;
  text: () => string;
  /** How long each step lasts, in ms; the last is what stands still. */
  steps: number[];
  draw: (step: number) => ReactNode;
}

const months = ['Nov 11 – Dec 10', 'Dec 11 – Jan 10'];
const typed = (text: string, n: number) => text.slice(0, Math.max(0, n));

const scenes: Scene[] = [
  {
    title: () => t('When someone pays'),
    text: () => t('On Home, tap “{button}”. Choose who paid and type how much. The app works out what it pays for.', { button: t('Record a payment') }),
    steps: [900, 300, 900, 300, 700, 130, 130, 130, 130, 500, 2600],
    draw: (s) => (
      <>
        <div className={on('btn main', s === 1 && 'tap')} style={{ top: 44 }}>
          <Icon name="plus" />
          {t('Record a payment')}
        </div>
        <div className={on('bit', s < 2 && 'off', s === 3 && 'tap', s > 3 && 'picked')} style={{ top: 112 }}>
          <strong>BA-3B</strong>
          <span className="due">₱7,500</span>
        </div>
        <div className={on('bit', s < 4 && 'off', s > 9 && 'picked')} style={{ top: 192, height: 72 }}>
          <span className="who">
            {t('Rent')}, {months[1]}
            {s > 9 && (
              <span className="status paid">
                <Icon name="check" />
                {t('Paid')}
              </span>
            )}
          </span>
          <span className={on('box', s < 10 && 'here')}>{typed('₱7500', s > 4 ? s - 3 : 0)}</span>
        </div>
        <Hand {...(s < 4 ? [{ x: 190, y: 200 }, { x: 190, y: 72, tap: true }, { x: 150, y: 124 }, { x: 150, y: 124, tap: true }][s] : { x: 230, y: 260, gone: true })} />
      </>
    ),
  },
  {
    title: () => t('When a new month begins'),
    text: () => t('Tap the arrow beside the dates.'),
    steps: [1000, 300, 1100, 2400],
    draw: (s) => (
      <>
        <div className="bit" style={{ top: 78, height: 72 }}>
          <strong className="swap">
            <span className={on(s > 1 && 'before')}>{months[0]}</span>
            <span className={on(s < 2 && 'after')}>{months[1]}</span>
          </strong>
          <span className={on('arrow', s > 1 && 'grey', s === 1 && 'tap')}>
            <Icon name="next" />
          </span>
        </div>
        <div className={on('bit dark', s < 2 && 'off')} style={{ top: 166, height: 50 }}>
          <span>{t('{dates} started', { dates: months[1] })}</span>
        </div>
        <span className="arrow-hand">
          <Hand {...[{ x: -90, y: 224 }, { x: 0, y: 95, tap: true }, { x: 0, y: 95, gone: true }, { x: 0, y: 95, gone: true }][s]} />
        </span>
      </>
    ),
  },
  {
    title: () => t('When the water bills come'),
    text: () => t('On Water, enter the bills and each meter’s present reading. The app works out what each unit pays.'),
    steps: [700, 130, 130, 130, 130, 800, 130, 130, 900, 130, 130, 2400],
    draw: (s) => (
      <>
        <WaterLine top={38} name="Manila Water" note={t('Bill {name}', { name: '1F' })} value={typed('₱1,575', s && s + 1)} here={s < 6} />
        <WaterLine top={118} name="BA-1A" note={t('was {n}', { n: 126 })} value={typed('132', s - 5)} here={s > 5 && s < 9} pays="₱270" done={s > 7} />
        <WaterLine top={198} name="BA-1B" note={t('was {n}', { n: 162 })} value={typed('167', s - 8)} here={s > 8} pays="₱225" done={s > 10} />
      </>
    ),
  },
  {
    title: () => t('Give everyone their slip'),
    text: () => t('On Slips, print them all, one page for each floor. To see this again, tap ?'),
    steps: [900, 300, 380, 380, 380, 2400],
    draw: (s) => (
      <>
        {[0, 1, 2, 3].map((k) => {
          const [out, side] = [s > k + 1, k - 1.5];
          const place: CSSProperties = out
            ? { translate: `${side * 46}px ${Math.abs(side) * 5 - 6}px`, rotate: `${side * 5}deg` }
            : { translate: '0 120px', opacity: 0 };
          return (
            <div key={k} className="page-out" style={place}>
              {Array.from({ length: 6 }, (_, i) => (
                <i key={i} />
              ))}
            </div>
          );
        })}
        <div className={on('btn main', s === 1 && 'tap')} style={{ top: 226 }}>
          <Icon name="slips" />
          {t('Print all {n}', { n: 24 })}
        </div>
        <Hand {...(s === 0 ? { x: 220, y: 160 } : { x: 230, y: 240, tap: s === 1, gone: s > 1 })} />
      </>
    ),
  },
];

function WaterLine(props: { top: number; name: string; note: string; value: string; here: boolean; pays?: string; done?: boolean }) {
  return (
    <div className="bit" style={{ top: props.top }}>
      <span className="who">
        <strong>{props.name}</strong>
        <small>{props.note}</small>
      </span>
      <span className={on('box', props.here && 'here')}>{props.value}</span>
      {props.pays && (
        <strong className="pays" style={{ opacity: props.done ? 1 : 0 }}>
          {props.pays}
        </strong>
      )}
    </div>
  );
}

/** The picture on a card, which plays while the card is on screen. */
function Picture({ scene, playing }: { scene: Scene; playing: boolean }) {
  const last = scene.steps.length - 1;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!playing) return setStep(0);
    if (still) return;
    const timer = setTimeout(() => setStep((step + 1) % scene.steps.length), scene.steps[step]);
    return () => clearTimeout(timer);
  }, [playing, still, step, scene]);
  return (
    <div className="picture" aria-hidden="true">
      {scene.draw(still ? last : step)}
    </div>
  );
}

export function HowTo() {
  const { ask } = useDesk();
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const last = at === scenes.length - 1;
  function next() {
    if (last) return ask(null);
    const el = track.current!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: (at + 1) * el.clientWidth, behavior: still ? 'auto' : 'smooth' });
  }
  return (
    <div className="how-to">
      <button type="button" className="text skip" onClick={() => ask(null)}>
        {last ? t('Close') : t('Skip')}
      </button>
      <div ref={track} className="track" onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {scenes.map((s, i) => (
          <section key={i} inert={i !== at}>
            <Picture scene={s} playing={i === at} />
            <h2 id={i === at ? 'dialog-title' : undefined}>{s.title()}</h2>
            <p className="muted">{s.text()}</p>
          </section>
        ))}
      </div>
      <div className="dots" aria-hidden="true">
        {scenes.map((_, i) => (
          <i key={i} className={on(i === at && 'on')} />
        ))}
      </div>
      <button type="button" className="btn main full" ref={(el) => el?.setAttribute('autofocus', '')} onClick={next}>
        {last ? t('Got it') : t('Next')}
      </button>
    </div>
  );
}
