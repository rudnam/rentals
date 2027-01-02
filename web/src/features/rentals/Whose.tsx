import type { Owner } from '../../api';
import { t } from '../../i18n';
import { Icon } from './ui';

/** For an admin: whose records these are, and the way back to their own. */
export function Whose({ owner, onBack }: { owner: Owner | null; onBack?: () => void }) {
  if (!owner) return null;
  return (
    <div className="whose no-print" role="note">
      <Icon name="person" />
      <span>{owner.email}</span>
      <button type="button" className="text" disabled={!onBack} onClick={onBack}>
        {t('My account')}
      </button>
    </div>
  );
}
