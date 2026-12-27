import { useRef, type CSSProperties, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { t } from '../../i18n';
import { useUnseen } from '../../updates';
import { datesLabel, nextMonth } from './book';
import { useDesk, type View } from './desk';
import { MonthsDialog } from './dialogs';
import { History } from './History';
import { Home } from './Home';
import { Nav } from './Nav';
import { Slips } from './Slips';
import { Icon } from './ui';
import { UnitPane } from './UnitPane';
import { Units } from './Units';
import { Water } from './Water';

export interface Toast {
  text: string;
  undo?: () => void;
  bad?: boolean;
}

interface Props {
  view: View;
  email: string;
  toast: Toast | null;
  /** To the month before or after the one on screen. */
  hop: (by: number) => void;
  later: () => void;
  /** Which side a month comes in from. */
  slide?: string;
  style?: CSSProperties;
  edge?: ReactNode;
  notices?: ReactNode;
  settings?: ReactNode;
  main?: HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> };
  /** The open dialog. */
  children?: ReactNode;
}

/** Everything around the book on screen: the owner's, and the help's sample. */
export function Shell({ view, email, toast, hop, later, slide = '', style, edge, notices, settings, main, children }: Props) {
  const { book, month, current, shown, rows, selected, go, ask, help } = useDesk();
  const unseen = useUnseen();
  const row = rows.find((r) => r.unit.id === selected);
  const next = nextMonth(book);
  return (
    <div className={row ? 'desk with-pane' : 'desk'} style={style}>
      <Nav view={view} onGo={go} onHelp={help} />
      {edge}
      <main {...main}>
        {view !== 'settings' && (
          <div className="month no-print">
            <button type="button" className="round" aria-label={t('Previous month')} disabled={month === shown[0].month} onClick={() => hop(-1)}>
              <Icon name="back" />
            </button>
            <button type="button" className="label" aria-haspopup="dialog" onClick={() => ask(<MonthsDialog />)}>
              {shown.find((x) => x.month === month)?.title}
              {!current && <small>{t('Past month')}</small>}
            </button>
            <button type="button" className="round" aria-label={current && next ? t('Start {dates}', { dates: datesLabel(next) }) : t('Next month')} disabled={current && !next} onClick={later}>
              <Icon name="next" />
            </button>
            <button type="button" className="round phone-only" aria-label={t('How to use')} aria-haspopup="dialog" onClick={help}>
              <Icon name="help" />
            </button>
            <button type="button" className={unseen ? 'round phone-only has-new' : 'round phone-only'} aria-label={t('Settings')} onClick={() => go('settings')}>
              <Icon name="settings" />
            </button>
          </div>
        )}
        {notices}
        <div key={`${view} ${month.id}`} className={`arrive ${slide}`}>
          {view === 'home' && <Home />}
          {view === 'units' && <Units />}
          {view === 'water' && <Water />}
          {view === 'history' && <History email={email} />}
          {view === 'slips' && <Slips />}
          {view === 'settings' && settings}
        </div>
      </main>
      <Pane>{row && <UnitPane row={row} />}</Pane>
      {children}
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
