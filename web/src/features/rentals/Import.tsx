import { useRef, useState, type DragEvent } from 'react';
import { api, errorMessage } from '../../api';
import { t } from '../../i18n';
import { count } from './book';
import { useDesk } from './desk';
import { Icon } from './ui';

/** Fills an account that has no units yet from the owner's spreadsheet. */
export function ImportSheet() {
  const { replace } = useDesk();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);

  async function read(file?: File) {
    if (!file || busy) return;
    setError('');
    setBusy(file.name);
    try {
      await replace(
        () => api.importSheet(file),
        (b) => t('{units} and {months} added', { units: count(b.units.length, 'unit'), months: count(b.months.length, 'month') }),
      );
    } catch (err) {
      setError(errorMessage(err));
      setBusy('');
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void read(e.dataTransfer.files[0]);
  }
  return (
    <>
      <button
        type="button"
        className={over ? 'drop over' : 'drop'}
        disabled={!!busy}
        onClick={() => input.current!.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <Icon name="upload" />
        <strong>{busy ? t('Adding your records…') : t('Choose Excel file')}</strong>
        <span className={busy ? 'muted' : 'muted can-drop'}>{busy || t('or drop it here')}</span>
        {busy && <i className="working" />}
      </button>
      <input
        ref={input}
        type="file"
        aria-label={t('Excel file')}
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        hidden
        onChange={(e) => {
          void read(e.target.files?.[0]);
          e.target.value = ''; // so the same file can be tried again
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
