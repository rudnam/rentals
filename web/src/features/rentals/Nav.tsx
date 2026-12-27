import { t, type Key } from '../../i18n';
import { useUnseen } from '../../updates';
import type { View } from './desk';
import { Icon, type IconName } from './ui';

const views: [View, Key][] = [
  ['home', 'Home'],
  ['units', 'Units'],
  ['water', 'Water'],
  ['history', 'History'],
  ['slips', 'Slips'],
  ['settings', 'Settings'],
];

/** The screen an address opens. */
export const viewOf = (page: string) => views.find(([v]) => v === page)?.[0] ?? 'home';
export const viewName = (view: View) => t(views.find(([v]) => v === view)![1]);

/** The sidebar, or the bar at the bottom of a phone. */
export function Nav({ view, onGo, onHelp }: { view: View; onGo: (v: View) => void; onHelp?: () => void }) {
  const unseen = useUnseen();
  return (
    <aside className="no-print">
      <b className="name">{t('Rentals')}</b>
      <nav aria-label={t('Sections')}>
        {views.map(([v]) => (
          <button key={v} type="button" className={v === 'settings' && unseen ? 'settings has-new' : v} aria-current={v === view ? 'page' : undefined} onClick={() => onGo(v)}>
            <Icon name={v as IconName} />
            {viewName(v)}
          </button>
        ))}
        <button type="button" className="help" aria-haspopup="dialog" disabled={!onHelp} onClick={onHelp}>
          <Icon name="help" />
          {t('How to use')}
        </button>
      </nav>
    </aside>
  );
}
