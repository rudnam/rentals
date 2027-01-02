import { isValidElement, useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { ApiError, errorMessage } from '../../api';
import { t } from '../../i18n';
import { useDesk } from './desk';

const icons = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  back: 'M14.5 5.5L8 12l6.5 6.5',
  next: 'M9.5 5.5L16 12l-6.5 6.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  plus: 'M12 5.5v13M5.5 12h13',
  minus: 'M5.5 12h13',
  person: 'M12 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5zM4.75 20c.6-3.6 3.4-5.5 7.25-5.5s6.65 1.9 7.25 5.5',
  slips: 'M7 9V4.5h10V9M7 16.5H4.5V9h15v7.5H17M7 14h10v5.5H7z',
  water: 'M12 4c3.5 4.2 5.5 7 5.5 9.8a5.5 5.5 0 0 1-11 0C6.5 11 8.5 8.2 12 4z',
  home: 'M4.5 11L12 5l7.5 6v8.5h-15zM10 19.5V14h4v5.5',
  units: 'M5 20V4h14v16zM9 8h2M13 8h2M9 12h2M13 12h2M10 20v-4h4v4',
  calendar: 'M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4',
  settings: 'M4.5 7.5h9M17.5 7.500h2M4.5 16.500h2M10.5 16.500h9M13.5 7.500a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6.5 16.500a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  upload: 'M12 16V4.5M7 9.500l5-5 5 5M4.500 15.500v4h15v-4',
  money: 'M12 3.500a8.500 8.500 0 1 0 8.500 8.500H12zM16 3.800A8.500 8.500 0 0 1 20.200 8H16z',
  help: 'M9 9.2a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.1-1.5 2.4M12 17.3v.2M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  search: 'M5.5 11a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M15.2 15.2l4.3 4.3',
};
export type IconName = keyof typeof icons;
/** What a screen says when it has nothing to show, and the way on. */
export function Empty(props: { icon: IconName; title: string; children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="empty">
      <Icon name={props.icon} />
      <h2>{props.title}</h2>
      <p>{props.children}</p>
      {props.action && (
        <button type="button" className="btn main" onClick={props.onAction}>
          {props.action}
        </button>
      )}
    </div>
  );
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

export function Choice<K extends string>(props: {
  label: string;
  options: [K, string][];
  value: K;
  onChange: (k: K) => void;
  className?: string;
}) {
  return (
    <div className={`choice ${props.className ?? ''}`} role="group" aria-label={props.label}>
      {props.options.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={k === props.value} onClick={() => props.onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** What was typed as a number, or null when it isn't one of at least 0. */
export function toNumber(s: string): number | null {
  const n = Number(s.replace(/[₱,\s]/g, ''));
  return s.trim() === '' || !Number.isFinite(n) || n < 0 ? null : n;
}

/** What's typed but not saved yet, by field: it survives leaving the screen. */
interface Unsaved {
  text: string;
  /** Clears the box that shows it, when that isn't the one it was typed in. */
  saved?: () => void;
}
const unsaved = new Map<string, Unsaved>();

/**
 * A number that saves itself shortly after typing stops, or on leaving it.
 * What can't be saved stays, marked; without a signal it keeps trying.
 * Text rather than type=number, whose value scrolling would change.
 */
export function NumberInput({
  field,
  value,
  onSave,
  clearable,
  ...rest
}: { field: string; value: number | null; onSave: (n: number | null) => Promise<unknown>; clearable?: boolean } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
>) {
  const { fail } = useDesk();
  const [draft, setDraft] = useState<string | null>(() => unsaved.get(field)?.text ?? null);
  const [bad, setBad] = useState(draft !== null);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const pending = useRef<string | null>(null);
  const latest = useRef({ onSave, fail });
  latest.current = { onSave, fail };

  function flush() {
    clearTimeout(timer.current);
    const text = pending.current;
    pending.current = null;
    if (text === null) return;
    const n = toNumber(text);
    if (n === null && text.trim() !== '') {
      setBad(true);
      latest.current.fail(new Error(t('Numbers only')));
    } else if (n !== null || clearable) {
      const it: Unsaved = { text };
      unsaved.set(field, it);
      void send(it, n, true);
    }
  }
  async function send(it: Unsaved, n: number | null, first: boolean) {
    const mine = () => unsaved.get(field) === it;
    if (!mine()) return; // typed over since
    try {
      await latest.current.onSave(n);
      if (!mine()) return;
      unsaved.delete(field);
      it.saved?.();
      setBad(false);
      if (pending.current === null && document.activeElement !== input.current) setDraft(null);
    } catch (err) {
      if (!mine()) return;
      setBad(true);
      if (err instanceof ApiError) {
        unsaved.delete(field);
        latest.current.fail(err);
        return;
      }
      if (first) latest.current.fail(new Error(t('No signal. It will save once you’re back online.')));
      setTimeout(() => void send(it, n, false), 4000);
    }
  }
  // Leaving the screen mid-typing still saves.
  useEffect(() => {
    const waiting = unsaved.get(field);
    if (waiting) {
      waiting.saved = () => {
        setBad(false);
        if (pending.current === null) setDraft(null);
      };
    }
    return () => flush();
  }, []);

  return (
    <input
      {...rest}
      ref={input}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-invalid={bad || undefined}
      value={draft ?? value ?? ''}
      onChange={(e) => {
        setDraft(e.target.value);
        setBad(false);
        pending.current = e.target.value;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, 600);
      }}
      onFocus={(e) => e.target.select()}
      onBlur={() => {
        flush();
        // A box that can't be empty goes back to what it was.
        if (!unsaved.has(field) && (draft === null || draft.trim() === '' || toNumber(draft) === value)) {
          setDraft(null);
          setBad(false);
        }
      }}
    />
  );
}

export function Field({ label, wide, ...input }: { label: string; wide?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={wide ? 'wide' : undefined}>
      {label}
      <input autoComplete="off" {...input} />
    </label>
  );
}
/** An amount or reading in a form; read it back with toNumber. */
export function MoneyField(props: Parameters<typeof Field>[0]) {
  return <Field inputMode="decimal" pattern="[₱0-9.,\s]*" title={t('Numbers only')} {...props} />;
}

/** On a phone a dialog is a sheet, which can be pulled down to close it. */
function pull(ref: RefObject<HTMLDialogElement | null>, close: () => void) {
  let from: { y: number; at: number } | null = null;
  const by = (e: PointerEvent) => Math.max(0, e.clientY - from!.y);
  const end = (e: PointerEvent) => {
    if (!from) return;
    const far = by(e) > 110 || by(e) / (e.timeStamp - from.at) > 0.5;
    from = null;
    if (far) close();
    else ref.current!.style.translate = '';
  };
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      from = { y: e.clientY, at: e.timeStamp };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      if (from) ref.current!.style.translate = `0 ${by(e)}px`;
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

let leaving = 0;
/**
 * The one open dialog. Closing it any way calls onClose. It's a step in the
 * history, so the phone's Back closes it, or goes back a step inside it.
 */
export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const { stepBack } = useDesk();
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef(() => {});
  back.current = () => (stepBack.current ? stepBack.current() : onClose());
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    clearTimeout(leaving);
    const stay = () => history.state?.dialog || history.pushState({ dialog: true }, '');
    stay();
    const popped = () => {
      if (history.state?.dialog) return;
      if (stepBack.current) stay();
      back.current();
    };
    addEventListener('popstate', popped);
    // A phone's keyboard covers the bottom of the page: the sheet stands on it.
    const view = window.visualViewport;
    const lift = () => view && view.scale === 1 && d.style.setProperty('--keys', `${Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))}px`);
    view?.addEventListener('resize', lift);
    view?.addEventListener('scroll', lift);
    return () => {
      removeEventListener('popstate', popped);
      view?.removeEventListener('resize', lift);
      view?.removeEventListener('scroll', lift);
      d.close();
      // Unless it led to another page, its step goes with it.
      leaving = window.setTimeout(() => history.state?.dialog && history.back());
    };
  }, [stepBack]);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        if (e.target !== ref.current) return; // a file picker's
        e.preventDefault();
        back.current();
      }}
      onClose={onClose}
    >
      <i className="grab" aria-hidden="true" {...pull(ref, () => back.current())} />
      {children}
    </dialog>
  );
}

/** A dialog's title, with the way back or out. */
export function DialogTop({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }) {
  const { ask } = useDesk();
  return (
    <div className="dialog-top">
      {onBack && (
        <button type="button" className="round" aria-label={t('Back')} onClick={onBack}>
          <Icon name="back" />
        </button>
      )}
      {children}
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="round" aria-label={t('Cancel')} onClick={() => ask(null)}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** The amount, which most forms are about. */
export function BigAmount(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="amount">
      <span className="unseen">{t('Amount (₱)')}</span>
      <input inputMode="decimal" autoComplete="off" pattern="[₱0-9.,\s]*" name="amount" placeholder="0" {...props} />
    </label>
  );
}

export type Values = Record<string, string>;

/** A dialog's form: its fields, one main button, and the server's reason when it refuses. */
export function DialogForm(props: {
  title: string;
  children?: ReactNode;
  save: string;
  /** The other answer, besides the X; null for neither. */
  cancel?: string | null;
  /** Closes the dialog once done, or opens the one it resolves to. */
  onSave: (v: Values) => Promise<unknown>;
  remove?: string;
  onRemove?: () => Promise<unknown>;
  /** A step back, for a form that is the second of two. */
  onBack?: () => void;
}) {
  const { ask, stepBack } = useDesk();
  const { onBack } = props;
  useEffect(() => {
    if (!onBack) return;
    stepBack.current = onBack;
    return () => void (stepBack.current = null);
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      const next = await fn();
      ask(isValidElement(next) ? next : null);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // The browser's own bubbles are in the browser's language.
    const wrong = [...e.currentTarget.elements].find((x): x is HTMLInputElement => x instanceof HTMLInputElement && !x.validity.valid);
    if (wrong) {
      const label = wrong.labels?.[0]?.firstChild?.textContent ?? '';
      setError(wrong.validity.valueMissing ? t('Fill in “{label}”.', { label }) : wrong.validity.patternMismatch ? t('Numbers only') : t('Check “{label}”.', { label }));
      return wrong.focus();
    }
    const values: Values = {};
    new FormData(e.currentTarget).forEach((v, k) => (values[k] = String(v).trim()));
    void run(() => props.onSave(values));
  }
  return (
    <form noValidate onSubmit={submit}>
      {props.cancel === null ? <h2 id="dialog-title">{props.title}</h2> : <DialogTop title={props.title} onBack={props.onBack} />}
      {props.children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-buttons">
        <button className="btn main" disabled={busy} aria-busy={busy}>
          {props.save}
        </button>
        {props.cancel && (
          <button type="button" className="btn" onClick={() => ask(null)}>
            {props.cancel}
          </button>
        )}
        {props.onRemove && (
          <button type="button" className="btn remove" disabled={busy} onClick={() => run(props.onRemove!)}>
            {props.remove}
          </button>
        )}
      </div>
    </form>
  );
}
