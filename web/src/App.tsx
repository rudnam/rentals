import { useEffect, useState } from 'react';
import { api, ApiError, errorMessage, openAccount, type Access, type Me, type Owner } from './api';
import { AuthForm } from './components/AuthForm';
import { ResetPasswordForm } from './components/ResetPasswordForm';
import { RentalsPage } from './features/rentals/RentalsPage';
import { t, tx, useLanguage } from './i18n';
import { initialNotice, type Notice } from './notice';
import { replaceRoute, useRoute } from './router';

/**
 * The introduction page's "Try the demo" opens /app/?demo. Read once when
 * the app loads, then dropped from the address so a reload doesn't start
 * another demo.
 */
const demoRequested = (() => {
  const params = new URLSearchParams(location.search);
  if (!params.has('demo')) return false;
  params.delete('demo');
  const qs = params.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
  return true;
})();

type Session =
  | { status: 'loading'; demo?: boolean }
  | { status: 'signed-out'; notice?: Notice | null; mode?: 'sign-up' }
  | { status: 'signed-in'; me: Me; notice?: Notice | null }
  | { status: 'error'; message: string };

export function App() {
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const route = useRoute();
  useLanguage(); // redraw everything when the language changes

  useEffect(() => {
    api
      .me()
      // e.g. "Your email address is confirmed", after opening the emailed link.
      .then((me) => setSession({ status: 'signed-in', me, notice: initialNotice }))
      .catch((err) => {
        if (!(err instanceof ApiError && err.status === 401)) {
          setSession({ status: 'error', message: errorMessage(err) });
          return;
        }
        if (demoRequested) {
          startDemo();
          return;
        }
        setSession({ status: 'signed-out', notice: initialNotice });
      });
  }, []);

  const me = session.status === 'signed-in' ? session.me : null;
  const [access, setAccess] = useState<Access | null>(null);
  const [owner, setOwner] = useState<Owner | null>(null);
  useEffect(() => {
    if (!me || me.demo) return;
    let on = true;
    // Without it, the settings simply don't offer it.
    api.access().then((a) => on && setAccess(a), () => {});
    return () => {
      on = false;
      setAccess(null);
      openAccount(null);
      setOwner(null);
    };
  }, [me]);
  /** Opens the records of someone who let this account in, or its own again. */
  function open(o: Owner | null) {
    openAccount(o?.id ?? null);
    setOwner(o);
    replaceRoute('home');
  }

  /** Signs in to a new demo account full of sample data. */
  async function startDemo() {
    setSession({ status: 'loading', demo: true });
    try {
      setSession({ status: 'signed-in', me: await api.startDemo() });
    } catch (err) {
      setSession({ status: 'signed-out', notice: { message: errorMessage(err), ok: false } });
    }
  }

  /** From a demo to the sign-up form. Signing out deletes the demo. */
  async function leaveDemo() {
    await api.signOut();
    replaceRoute('home');
    setSession({ status: 'signed-out', mode: 'sign-up' });
  }

  async function signOut() {
    await api.signOut();
    replaceRoute('home');
    setSession({ status: 'signed-out' });
  }

  // The emailed reset link, whether or not this browser is signed in.
  const resetting = route.page === 'reset' && (session.status === 'signed-in' || session.status === 'signed-out');

  if (session.status === 'signed-in' && !resetting) {
    const { me, notice } = session;
    return (
      <RentalsPage
        key={owner?.id}
        account={{ email: me.email, demo: !!me.demo, onSignOut: signOut, access, setAccess, owner, onOpen: open }}
        notices={
          <>
            {owner && (
              <div className="notice row" role="note">
                <span className="grow">
                  You’re in <strong>{owner.email}</strong>’s records. What you change here changes for them.
                </span>
                <button type="button" className="secondary" onClick={() => open(null)}>
                  Back to my account
                </button>
              </div>
            )}
            {notice && (
              <p role={notice.ok ? 'status' : 'alert'} className={notice.ok ? 'notice' : 'notice error'}>
                {notice.message}
              </p>
            )}
            {me.demo && <DemoBanner onCreateAccount={leaveDemo} onEnd={signOut} />}
            {me.confirm_email && <ConfirmEmail email={me.email} />}
          </>
        }
      />
    );
  }

  return (
    <main className="page signing-in">
      <a className="brand" href="/">
        <img src="/icon.svg" alt="" />
        Rentals
      </a>
      {session.status === 'loading' && (
        <p className="muted">{session.demo ? t('Setting up your demo…') : t('Loading…')}</p>
      )}
      {session.status === 'error' && (
        <p role="alert" className="error">
          {t('Could not reach the server: {error}', { error: session.message })}
        </p>
      )}
      {resetting && (
        <ResetPasswordForm
          token={route.params.get('token') ?? ''}
          onDone={(me) => {
            // Off the reset page, without leaving the used link in the history.
            replaceRoute('home');
            setSession({ status: 'signed-in', me, notice: { message: t('Your new password is saved.'), ok: true } });
          }}
          onCancel={() => replaceRoute('home')}
        />
      )}
      {!resetting && session.status === 'signed-out' && (
        <AuthForm
          key={`${session.mode}-${session.notice?.message}`}
          mode={session.mode}
          notice={session.notice}
          onSignedIn={(me) => setSession({ status: 'signed-in', me })}
          onDemo={startDemo}
        />
      )}
    </main>
  );
}

/** In a demo: what this is, and the way to an account of one's own. */
function DemoBanner({ onCreateAccount, onEnd }: { onCreateAccount: () => void; onEnd: () => void }) {
  return (
    <div className="notice row" role="note">
      <span className="grow">
        <strong>{t('This is a demo with sample data.')}</strong>{' '}
        {t('Change anything you like. It’s deleted within a day.')}
      </span>
      <button type="button" className="secondary" onClick={onCreateAccount}>
        {t('Create your account')}
      </button>
      <button type="button" className="link" onClick={onEnd}>
        {t('End demo')}
      </button>
    </div>
  );
}

/** A reminder to open the link we emailed, with a way to send it again. */
function ConfirmEmail({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | string>('idle');
  async function resend() {
    setState('sending');
    try {
      await api.resendConfirmation();
      setState('sent');
    } catch (err) {
      setState(errorMessage(err));
    }
  }
  return (
    <div className="notice row">
      <span className="grow">
        {state === 'sent'
          ? tx('Sent. Check your inbox at {email}.', { email: <strong>{email}</strong> })
          : tx('Confirm your email: open the link we sent to {email}.', { email: <strong>{email}</strong> })}
        {state !== 'idle' && state !== 'sending' && state !== 'sent' && <span className="error block">{state}</span>}
      </span>
      {state !== 'sent' && (
        <button type="button" className="link" disabled={state === 'sending'} onClick={resend}>
          {t('Send again')}
        </button>
      )}
    </div>
  );
}
