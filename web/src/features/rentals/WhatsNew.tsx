import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { language } from '../../language';
import { isNew, seeAll, updates } from '../../updates';
import { shortDate } from './book';
import { useDesk } from './desk';
import { Icon } from './ui';

/** The text, with words such as "I-tap" kept on one line. */
const whole = (text: string) => text.replace(/\b(\w{1,3}-)(?=\w)/g, '$1\u2060');

/** What changed in the app, newest first. */
export function WhatsNew() {
  const { ask } = useDesk();
  const [fresh] = useState(() => new Set(updates.filter(isNew).map((u) => u.id)));
  useEffect(seeAll, []);
  return (
    <div className="how-to whats-new">
      <header>
        <h2 id="dialog-title">{t('What’s new')}</h2>
        <button type="button" className="round" aria-label={t('Close')} onClick={() => ask(null)}>
          <Icon name="close" />
        </button>
      </header>
      <div className="questions">
        {[...new Set(updates.map((u) => u.date))].map((date) => (
          <section key={date}>
            <h3>{shortDate(date, true)}</h3>
            <ul>
              {updates
                .filter((u) => u.date === date)
                .map((u) => (
                  <li key={u.id} className={fresh.has(u.id) ? 'fresh' : undefined}>
                    {fresh.has(u.id) && <span className="unseen">{t('New')}: </span>}
                    {whole(u.text[language()])}
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
