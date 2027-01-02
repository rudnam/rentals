import { useEffect, useState } from 'react';
import { api, ApiError, bookSoon, errorMessage, openAccount, type Access, type Me, type Owner } from './api';
import { clearOfflineData, isNetworkError, loadSession, saveSession } from './offline';
import { AuthForm } from './components/AuthForm';
import { ResetPasswordForm } from './components/ResetPasswordForm';
import { RentalsPage } from './features/rentals/RentalsPage';
import { Skeleton } from './features/rentals/Skeleton';
import { t, tx, useLanguage } from './i18n';
import { initialNotice, type Notice } from './notice';
import { replaceRoute, useRoute } from './router';

type Session =
  | { status: 'loading' }
  | { status: 'signed-out'; notice?: Notice | null }
  | { status: 'signed-in'; me: Me; notice?: Notice | null }
  | { status: 'error'; message: string };

// Whether someone was signed in here last time: what to show and ask for
// before the server answers. It's only a guess, and opens nothing.
const guess = {
  key: 'rentals:signed-in',
  get: () => {
    try {
      return localStorage.getItem(guess.key) === '1';
    } catch {
      return false; // storage blocked
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(guess.key, '1');
      else localStorage.removeItem(guess.key);
    } catch {
      // The next visit starts without it.
    }
  },
};

// Whose records were open here last, for an admin who mostly looks at someone
// else's: the next visit starts there. Signing out forgets it.
const last = {
  key: 'rentals:account',
  get: (): Owner | null => {
    try {
      const o = JSON.parse(localStorage.getItem(last.key) ?? 'null');
      return typeof o?.id === 'number' && typeof o.email === 'string' ? o : null;
    } catch {
      return null;
    }
  },
  set: (o: Owner | null) => {
    try {
      if (o) localStorage.setItem(last.key, JSON.stringify(o));
      else localStorage.removeItem(last.key);
    } catch {
      // The next visit starts with their own.
    }
  },
};

export function App() {
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const route = useRoute();
  const [owner, setOwner] = useState(() => {
    const o = guess.get() ? last.get() : null;
    openAccount(o?.id ?? null);
    return o;
  });
  useLanguage(); // redraw everything when the language changes

  useEffect(() => {
    if (guess.get()) bookSoon();
    else api.authOptions().catch(() => {});
    const check = () =>
      api
        .me()
        // e.g. "Your email address is confirmed", after opening the emailed link.
        .then((me) => {
          void saveSession(me);
          setSession({ status: 'signed-in', me, notice: initialNotice });
        })
        .catch(async (err) => {
          if (err instanceof ApiError && err.status === 401) {
            await clearOfflineData(true);
            setSession({ status: 'signed-out', notice: initialNotice });
            return;
          }
          if (isNetworkError(err)) {
            const cached = await loadSession();
            if (cached) {
              setSession({ status: 'signed-in', me: cached, notice: initialNotice });
              return;
            }
          }
          setSession({ status: 'error', message: errorMessage(err) });
        });
    void check();
    const back = () => void check();
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, []);

  useEffect(() => {
    if (session.status === 'signed-in') guess.set(true);
    if (session.status === 'signed-out') {
      guess.set(false);
      show(null);
    }
  }, [session.status]);

  const me = session.status === 'signed-in' ? session.me : null;
  const [access, setAccess] = useState<Access | null>(null);
  useEffect(() => {
    if (!me) return;
    let on = true;
    // Without it, the settings simply don't offer it.
    api.access().then(
      (a) => {
        if (!on) return;
        setAccess(a);
        // No longer let in: back to their own.
        setOwner((o) => {
          if (!o || a.owners.some((x) => x.id === o.id)) return o;
          openAccount(null);
          last.set(null);
          return null;
        });
      },
      () => {},
    );
    return () => {
      on = false;
    };
  }, [me]);
  // Someone else signed in.
  const email = me?.email;
  useEffect(() => {
    if (!email) return;
    return () => {
      setAccess(null);
      show(null);
    };
  }, [email]);
  function show(o: Owner | null) {
    openAccount(o?.id ?? null);
    last.set(o);
    setOwner(o);
  }
  /** Opens the records of someone who let this account in, or its own again. */
  function open(o: Owner | null) {
    show(o);
    replaceRoute('home');
  }

  async function signOut() {
    try {
      await api.signOut();
    } catch (err) {
      if (!isNetworkError(err)) throw err;
    }
    await clearOfflineData();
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
        account={{ email: me.email, onSignOut: signOut, access, setAccess, owner, onOpen: open }}
        reminder={me.confirm_email && <ConfirmEmail email={me.email} />}
        notices={
          <>
            {notice && (
              <p role={notice.ok ? 'status' : 'alert'} className={notice.ok ? 'notice' : 'notice error'}>
                {notice.message}
              </p>
            )}
          </>
        }
      />
    );
  }

  if (session.status === 'loading' && guess.get() && route.page !== 'reset') return <Skeleton owner={owner} />;
  return (
    <main className="page signing-in">
      <a className="brand" href="/">
        <img src="/icon-192.png" alt="" />
        Rentals
      </a>
      {session.status === 'loading' && <p className="muted">{t('Loading…')}</p>}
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
          key={session.notice?.message}
          notice={session.notice}
          onSignedIn={(me) => setSession({ status: 'signed-in', me })}
        />
      )}
    </main>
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
          : t('Open your email to confirm your account.')}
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
