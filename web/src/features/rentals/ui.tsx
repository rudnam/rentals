import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { errorMessage } from '../../api';
import { t } from '../../i18n';
import { useDesk } from './desk';

const icons = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  back: 'M14.5 5.5L8 12l6.5 6.5',
  next: 'M9.5 5.5L16 12l-6.5 6.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  plus: 'M12 5.5v13M5.5 12h13',
  slips: 'M7 9V4.5h10V9M7 16.5H4.5V9h15v7.5H17M7 14h10v5.5H7z',
  water: 'M12 4c3.5 4.2 5.5 7 5.5 9.8a5.5 5.5 0 0 1-11 0C6.5 11 8.5 8.2 12 4z',
  home: 'M4.5 11L12 5l7.5 6v8.5h-15zM10 19.5V14h4v5.5',
  units: 'M5 20V4h14v16zM9 8h2M13 8h2M9 12h2M13 12h2M10 20v-4h4v4',
  history: 'M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4',
  settings: 'M4.5 7.5h9M17.5 7.500h2M4.5 16.500h2M10.5 16.500h9M13.5 7.500a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6.5 16.500a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  upload: 'M12 16V4.5M7 9.500l5-5 5 5M4.500 15.500v4h15v-4',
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

/**
 * A number that saves itself shortly after typing stops, or on leaving it.
 * Text rather than type=number, whose value scrolling would change.
 */
export function NumberInput({
  value,
  onSave,
  clearable,
  ...rest
}: { value: number | null; onSave: (n: number | null) => Promise<unknown>; clearable?: boolean } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
>) {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef(0);
  const pending = useRef<string | null>(null);
  const save = useRef(onSave);
  save.current = onSave;

  function flush() {
    clearTimeout(timer.current);
    const text = pending.current;
    pending.current = null;
    if (text === null) return Promise.resolve();
    const n = toNumber(text);
    if (n === null && !(clearable && text.trim() === '')) return Promise.resolve();
    return save.current(n);
  }
  // Leaving the screen mid-typing still saves.
  useEffect(() => () => void flush(), []);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={draft ?? value ?? ''}
      onChange={(e) => {
        setDraft(e.target.value);
        pending.current = e.target.value;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, 600);
      }}
      onFocus={(e) => e.target.select()}
      onBlur={() => void flush().finally(() => pending.current === null && setDraft(null))}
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

/** The one open dialog. Closing it any way calls onClose. */
export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={onClose}>
      {children}
    </dialog>
  );
}

export type Values = Record<string, string>;

/** A dialog's form: its fields, one main button, and the server's reason when it refuses. */
export function DialogForm(props: {
  title: string;
  children?: ReactNode;
  save: string;
  /** null for none. */
  cancel?: string | null;
  onSave: (v: Values) => Promise<unknown>;
  remove?: string;
  onRemove?: () => Promise<unknown>;
  /** A step back, for a form that is the second of two. */
  onBack?: () => void;
}) {
  const { ask } = useDesk();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      ask(null);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values: Values = {};
    new FormData(e.currentTarget).forEach((v, k) => (values[k] = String(v).trim()));
    void run(() => props.onSave(values));
  }
  return (
    <form onSubmit={submit}>
      {props.onBack ? (
        <div className="dialog-top">
          <button type="button" className="round" aria-label={t('Back')} onClick={props.onBack}>
            <Icon name="back" />
          </button>
          <h2 id="dialog-title">{props.title}</h2>
        </div>
      ) : (
        <h2 id="dialog-title">{props.title}</h2>
      )}
      {props.children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-buttons">
        <button className="btn main" disabled={busy}>
          {props.save}
        </button>
        {props.cancel !== null && (
          <button type="button" className="btn" onClick={() => ask(null)}>
            {props.cancel ?? t('Cancel')}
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
