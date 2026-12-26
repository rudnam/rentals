import { useState, type CSSProperties, type ReactNode } from 'react';
import { t } from '../../i18n';
import { navigate, useRoute } from '../../router';
import type { View } from './desk';
import { Nav, viewName, viewOf } from './Nav';
import './rentals.css';
import { useSidebar } from './SidebarEdge';
import { Icon } from './ui';

/**
 * The app while the records load: the real navigation, and a shape where
 * each thing will be. It uses the screens' own classes, so nothing moves
 * when they arrive.
 */
export function Skeleton() {
  const view = viewOf(useRoute().page);
  const [sidebar] = useSidebar();
  // Keeps the light in step when one of these takes over from another.
  const [at] = useState(() => performance.now());
  const style = { '--at': `${-at}ms`, ...(sidebar ? { '--side': `${sidebar}px` } : {}) } as CSSProperties;
  return (
    <div className="desk" style={style}>
      <Nav view={view} onGo={(v) => navigate(v)} />
      <main>
        <p role="status" className="unseen">
          {t('Loading…')}
        </p>
        <div aria-hidden="true">
          {view !== 'settings' && (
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
      <section className="standing">
        <div className="line-1">
          <Bone w={232} h={24} />
        </div>
        <div className="lead line-2">
          <Bone w={150} h={14} />
        </div>
        <div className="buildings">
          <div className="soon-title">
            <Bone w={110} h={18} />
          </div>
          <div className="building" style={{ '--across': 6, '--label': '28px' } as CSSProperties}>
            {times(4, (i) => (
              <div key={i} className="floor">
                <span>
                  <Bone w={22} h={14} />
                </span>
                <div>
                  {times(6, (j) => (
                    <Bone key={j} h={80} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className="column">
        <section className="next">
          <Bone h={46} />
          <div className="note">
            <Bone w={140} h={14} />
          </div>
          <Bone h={46} />
        </section>
        <section>
          <div className="figures">
            {times(3, (i) => (
              <div key={i} className="figure">
                <Bone w={vary(i, 60, 50)} h={14} />
                <Bone w={vary(i, 150, 40)} h={22} />
                <Bone h={5} />
              </div>
            ))}
          </div>
        </section>
        <section className="latest">
          <div className="title-row">
            <Bone w={132} h={18} />
          </div>
          {times(3, (i) => (
            <div key={i} className="soon-row tall">
              <Bone w={vary(i, 120, 40)} h={14} />
              <Bone w={58} h={14} />
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function Shape({ view }: { view: View }) {
  return (
    <>
      <div className="head">
        <h1>{viewName(view)}</h1>
        {view === 'water' && <Bone w={124} h={16} />}
        {view === 'slips' && <Bone w={142} h={46} />}
        {(view === 'units' || view === 'history') && <i className="bone soon-choice" />}
        {view === 'units' && (
          <div className="soon-tools">
            <Bone h={48} />
            <Bone h={48} />
          </div>
        )}
      </div>
      {shapes[view as keyof typeof shapes]()}
    </>
  );
}

const shapes = {
  units: () => (
    <>
      <div className="unit-row titles" />
      <div className="unit-list">
        {times(10, (i) => (
          <div key={i} className="unit-row">
            <Bone w={62} h={18} />
            <Bone w={vary(i, 90, 40)} h={14} />
            <Bone w={vary(i + 4, 90, 40)} h={14} />
            <span className="soon-end">
              <Bone w={vary(i, 50, 60)} h={14} />
            </span>
          </div>
        ))}
      </div>
    </>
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
  history: () => (
    <div className="changes">
      <Bone h={48} />
      <h2>
        <Bone w={130} h={16} />
      </h2>
      {times(10, (i) => (
        <div key={i} className="soon-row tall">
          <Bone w={vary(i, 130, 50)} h={14} />
          <Bone w={58} h={14} />
        </div>
      ))}
    </div>
  ),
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
