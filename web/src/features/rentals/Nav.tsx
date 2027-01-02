import { t, type Key } from '../../i18n';
import { useUnseen } from '../../updates';
import type { View } from './desk';
import { Icon, type IconName } from './ui';

const names: Record<View, Key> = {
  home: 'Home',
  units: 'Units',
  water: 'Water',
  money: 'Money',
  history: 'Payments',
  slips: 'Slips',
  changes: 'Changes',
  settings: 'Settings',
};
/** The section a screen is in, which its Back goes to. */
const within: Partial<Record<View, View>> = { history: 'money', slips: 'water', changes: 'settings' };

/** The screen an address opens. */
export const viewOf = (page: string): View => (page in names ? (page as View) : 'home');
export const viewName = (view: View) => t(names[view]);
export const sectionOf = (view: View) => within[view] ?? view;

interface Props {
  view: View;
  onGo: (v: View) => void;
  onHelp?: () => void;
  /** Records a payment, or on Money adds to it. */
  onAdd?: () => void;
}

/** The sidebar, or the bar at the bottom of a phone. */
export function Nav({ view, onGo, onHelp, onAdd }: Props) {
  const unseen = useUnseen();
  const at = sectionOf(view);
  const item = (v: View, className: string = v) => (
    <button key={v} type="button" className={className} aria-current={v === at ? 'page' : undefined} onClick={() => onGo(v)}>
      <span>
        <Icon name={v as IconName} />
      </span>
      {viewName(v)}
    </button>
  );
  return (
    <aside className="no-print">
      <b className="name">
        <img src="/icon-192.png" alt="" />
        {t('Rentals')}
      </b>
      <nav aria-label={t('Sections')}>
        {item('home')}
        {item('units')}
        <button type="button" className="add" aria-haspopup="dialog" aria-label={at === 'money' ? t('Add income or expense') : t('Record a payment')} disabled={!onAdd} onClick={onAdd}>
          <span>
            <Icon name="plus" />
          </span>
          {at === 'money' ? t('Add') : t('Record')}
        </button>
        {item('water')}
        {item('money')}
        {item('settings', unseen ? 'settings has-new' : 'settings')}
        <button type="button" className="help" aria-haspopup="dialog" disabled={!onHelp} onClick={onHelp}>
          <span>
            <Icon name="help" />
          </span>
          {t('How to use')}
        </button>
      </nav>
    </aside>
  );
}
