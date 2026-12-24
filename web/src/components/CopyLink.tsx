import { useState } from 'react';
import { t } from '../i18n';

/** Messenger, Facebook and Instagram open links in a browser of their own. */
export const insideApp = /FBAN|FBAV|FB_IAB|Messenger|Instagram/.test(navigator.userAgent);

/** Copies the site's address, to open it in another browser. */
export function CopyLink({ className }: { className?: string }) {
  const [state, setState] = useState<'' | 'copied' | 'failed'>('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.origin);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  if (state === 'failed') return <strong className="address">{location.origin}</strong>; // to copy by hand
  return (
    <button type="button" className={className} onClick={copy}>
      {state ? t('Link copied') : t('Copy the link')}
    </button>
  );
}
