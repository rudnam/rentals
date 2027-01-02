import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Owner } from '../../api';
import { t } from '../../i18n';
import { navigate, useRoute } from '../../router';
import { isMonthly, type View } from './desk';
import { Nav, viewName, viewOf } from './Nav';
import './rentals.css';
import { useSidebar } from './SidebarEdge';
import { Icon } from './ui';
import { Whose } from './Whose';

/**
 * The app while the records load: the real navigation, and a shape where
 * each thing will be. It uses the screens' own classes, so nothing moves
 * when they arrive.
 */
export function Skeleton({ owner }: { owner: Owner | null }) {
  const view = viewOf(useRoute().page);
  const [sidebar] = useSidebar();
  // Keeps the light in step when one of these takes over from another.
  const [at] = useState(() => performance.now());
  const style = { '--at': `${-at}ms`, ...(sidebar ? { '--side': `${sidebar}px` } : {}) } as CSSProperties;
  return (
    <div className="desk" style={style}>
      <Nav view={view} onGo={(v) => navigate(v)} />
      <main>
        <Whose owner={owner} />
        <p role="status" className="unseen">
          {t('Loading…')}
        </p>
        <div aria-hidden="true">
          {isMonthly(view) && (
            <div className="month">
              <span className="round soon">
                <Icon name="back" />
              </span>
              <span className="label">
                <Bone w={118} h={16} />
              </span>
              <span className="round soon">
                <Icon name="next" />
              </span>
              <span className="round soon phone-only">
                <Icon name="help" />
              </span>
              <span className="round soon phone-only">
                <Icon name="settings" />
              </span>
            </div>
          )}
          {view === 'home' ? <HomeShape /> : <Shape view={view} />}
        </div>
      </main>
    </div>
  );
}

/** One thing to come, w wide and h tall, in pixels unless said otherwise. */
const Bone = ({ w = '100%', h }: { w?: number | string; h: number | string }) => <i className="bone" style={{ width: w, height: h }} />;
const times = (n: number, of: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => of(i));
/** Widths that differ, as words do. */
const vary = (i: number, least: number, more: number) => least + ((i * 37) % more);

function HomeShape() {
  return (
    <div className="home">
      <div className="soon-big">
        <Bone w={196} h={38} />
        <Bone w={170} h={16} />
      </div>
      <div className="cards">
        {times(4, (i) => (
          <i key={i} className={i > 1 ? 'bone soon-card half' : 'bone soon-card'} style={{ height: i ? 116 : 220 }} />
        ))}
      </div>
      <section className="latest">
        <div className="title-row">
          <Bone w={132} h={18} />
        </div>
        <div className="box">{rows(4)}</div>
      </section>
    </div>
  );
}

const rows = (n: number) =>
  times(n, (i) => (
    <div key={i} className="soon-row tall">
      <Bone w={vary(i, 120, 40)} h={14} />
      <Bone w={58} h={14} />
    </div>
  ));

function Shape({ view }: { view: View }) {
  return (
    <>
      <div className="head">
        <h1>{viewName(view)}</h1>
        {view === 'water' && <Bone w={124} h={16} />}
        {view === 'slips' && <Bone w={142} h={46} />}
        {view === 'units' && <i className="bone soon-choice" />}
      </div>
      {shapes[view as keyof typeof shapes]()}
    </>
  );
}

const shapes = {
  units: () => (
    <div className="building" style={{ '--across': 6 } as CSSProperties}>
      <div className="soon-title">
        <Bone w={130} h={18} />
      </div>
      {times(4, (i) => (
        <div key={i} className="floor">
          {times(6, (j) => (
            <i key={j} className="bone tile" />
          ))}
        </div>
      ))}
    </div>
  ),
  money: () => (
    <div className="money">
      <div className="in-out">
        <Bone h={72} />
        <Bone h={72} />
      </div>
      <div className="money-body">
        <i className="bone soon-pie" />
        <div className="box">{rows(4)}</div>
      </div>
    </div>
  ),
  water: () => (
    <div className="water-page">
      <section className="bills">
        <Bone w={150} h={18} />
        <div className="bills-body">
          {times(4, (i) => (
            <div key={i} className="bill">
              <Bone w={26} h={48} />
              <Bone h={48} />
              <Bone h={48} />
            </div>
          ))}
        </div>
      </section>
      <div className="meters">
        <div className="soon-title">
          <Bone w={70} h={18} />
        </div>
        {times(8, (i) => (
          <div key={i} className="meter">
            <Bone w={58} h={18} />
            <Bone h={48} />
            <Bone w={vary(i, 50, 30)} h={14} />
          </div>
        ))}
      </div>
    </div>
  ),
  history: () => <div className="changes">{rows(10)}</div>,
  changes: () => <div className="changes">{rows(10)}</div>,
  slips: () => (
    <>
      <div className="slip-size">
        <Bone w={64} h={16} />
        <i className="bone soon-choice" />
        <Bone w={130} h={16} />
      </div>
      <div className="sheet">
        <div className="sheet-head">
          <Bone w={76} h={18} />
        </div>
        <div className="paper">
          {times(6, (i) => (
            <div key={i} className="slip">
              {times(9, (j) => (
                <div key={j}>
                  <Bone w={`calc(${vary(j, 18, 22)} * var(--mm))`} h="calc(4.2 * var(--mm))" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  ),
  settings: () => (
    <div className="two settings">
      {times(2, (k) => (
        <section key={k}>
          <div className="section-head">
            <Bone w={90} h={18} />
            {!k && <Bone w={122} h={46} />}
          </div>
          {times(6, (i) => (
            <div key={i} className="soon-row tall">
              <Bone w={vary(i, 80, 60)} h={16} />
              <Bone w={62} h={14} />
            </div>
          ))}
        </section>
      ))}
    </div>
  ),
};
