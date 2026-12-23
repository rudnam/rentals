import { useEffect, useMemo, useState } from 'react';
import {
  api,
  errorMessage,
  type BillingPeriod,
  type Dashboard,
  type OverdueItem,
  type RentPayment,
  type Unit,
  type WaterReading,
} from '../../api';

type Tab = 'water' | 'rent' | 'slips';
type GroupFilter = 'all' | 'ba-water' | 'ba-rent' | 'lh' | 'dma' | 'gp-eton';

const GROUP_LABELS: Record<string, string> = {
  'ba-water': 'Bagong Anyo 1A–4F',
  'ba-rent': 'Bagong Anyo Ba-A–F',
  lh: 'Lifehomes',
  dma: 'DMA',
  'gp-eton': 'Govs Place & Eton',
};

function php(n: number): string {
  return `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function phpShort(n: number): string {
  return `₱${n.toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
}

export function RentalsPage() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('water');

  async function refresh() {
    try {
      setError(null);
      const data = await api.dashboard();
      setDash(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  if (loading) {
    return <p className="muted">Loading rentals…</p>;
  }
  if (error && !dash) {
    return (
      <div className="card stack">
        <p role="alert" className="error">{error}</p>
        <button type="button" onClick={() => void refresh()}>Try again</button>
      </div>
    );
  }
  if (!dash) return null;

  return (
    <div className="stack">
      {error && <p role="alert" className="notice error">{error}</p>}

      <nav className="tabs no-print" role="tablist" aria-label="Rentals sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'water'}
          className={tab === 'water' ? 'tab active' : 'tab'}
          onClick={() => setTab('water')}
        >
          Water Billing (BA-1A–4F)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'rent'}
          className={tab === 'rent' ? 'tab active' : 'tab'}
          onClick={() => setTab('rent')}
        >
          Rent &amp; Overdue (All Units)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'slips'}
          className={tab === 'slips' ? 'tab active' : 'tab'}
          onClick={() => setTab('slips')}
        >
          Print Slips (BA-1A–4F)
        </button>
      </nav>

      {tab === 'water' && <WaterTab dash={dash} onRefresh={refresh} onError={setError} />}
      {tab === 'rent' && <RentTab dash={dash} onRefresh={refresh} onError={setError} />}
      {tab === 'slips' && <SlipsTab dash={dash} />}
    </div>
  );
}

function WaterTab({
  dash,
  onRefresh,
  onError,
}: {
  dash: Dashboard;
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
}) {
  const [periodForm, setPeriodForm] = useState<BillingPeriod>(dash.period);
  const [savingPeriod, setSavingPeriod] = useState(false);
  const [newMonthOpen, setNewMonthOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newCutOff, setNewCutOff] = useState('');
  const [creatingMonth, setCreatingMonth] = useState(false);

  useEffect(() => {
    setPeriodForm(dash.period);
  }, [dash.period]);

  const unitById = useMemo(() => {
    const map = new Map<number, Unit>();
    for (const u of dash.units) map.set(u.id, u);
    return map;
  }, [dash.units]);

  async function savePeriod(e: React.FormEvent) {
    e.preventDefault();
    setSavingPeriod(true);
    onError(null);
    try {
      await api.updatePeriod(periodForm.id, {
        label: periodForm.label,
        cut_off_date: periodForm.cut_off_date,
        mw_1a_cum: Number(periodForm.mw_1a_cum) || 0,
        mw_1a_amount: Number(periodForm.mw_1a_amount) || 0,
        mw_2a_cum: Number(periodForm.mw_2a_cum) || 0,
        mw_2a_amount: Number(periodForm.mw_2a_amount) || 0,
        mw_3a_cum: Number(periodForm.mw_3a_cum) || 0,
        mw_3a_amount: Number(periodForm.mw_3a_amount) || 0,
        mw_4a_cum: Number(periodForm.mw_4a_cum) || 0,
        mw_4a_amount: Number(periodForm.mw_4a_amount) || 0,
      });
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setSavingPeriod(false);
    }
  }

  async function handleNewMonth(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setCreatingMonth(true);
    onError(null);
    try {
      await api.createPeriod({ label: newLabel.trim(), cut_off_date: newCutOff.trim() });
      setNewMonthOpen(false);
      setNewLabel('');
      setNewCutOff('');
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setCreatingMonth(false);
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row wrap-between">
          <div>
            <h2 className="section-title">Billing Period &amp; Manila Water Bills</h2>
            <p className="muted small">
              Enter the 4 Manila Water main bills below. The rate per cu.m updates automatically.
            </p>
          </div>
          <button type="button" className="secondary" onClick={() => setNewMonthOpen((v) => !v)}>
            {newMonthOpen ? 'Cancel' : '+ New Month'}
          </button>
        </div>

        {newMonthOpen && (
          <form onSubmit={handleNewMonth} className="subpanel stack">
            <div className="grid-2">
              <label className="field">
                <span>New Period Label</span>
                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. Dec 11 - Jan 10"
                  required
                />
              </label>
              <label className="field">
                <span>Cut-Off Date</span>
                <input
                  value={newCutOff}
                  onChange={(e) => setNewCutOff(e.target.value)}
                  placeholder="e.g. Jan 19"
                />
              </label>
            </div>
            <p className="muted small">
              Starting a new month copies every unit&apos;s present reading into next month&apos;s previous reading.
            </p>
            <div>
              <button type="submit" disabled={creatingMonth}>
                {creatingMonth ? 'Creating…' : 'Create New Billing Month'}
              </button>
            </div>
          </form>
        )}

        <form onSubmit={savePeriod} className="stack">
          <div className="grid-2">
            <label className="field">
              <span>Period Covered</span>
              <input
                value={periodForm.label}
                onChange={(e) => setPeriodForm({ ...periodForm, label: e.target.value })}
                required
              />
            </label>
            <label className="field">
              <span>Cut-Off Date</span>
              <input
                value={periodForm.cut_off_date}
                onChange={(e) => setPeriodForm({ ...periodForm, cut_off_date: e.target.value })}
              />
            </label>
          </div>

          <div className="grid-4">
            <div className="meter-box">
              <div className="meter-title">Manila Water 1A</div>
              <label className="field small-label">
                <span>cu.m</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_1a_cum}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_1a_cum: Number(e.target.value) })}
                />
              </label>
              <label className="field small-label">
                <span>Amount (₱)</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_1a_amount}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_1a_amount: Number(e.target.value) })}
                />
              </label>
            </div>

            <div className="meter-box">
              <div className="meter-title">Manila Water 2A</div>
              <label className="field small-label">
                <span>cu.m</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_2a_cum}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_2a_cum: Number(e.target.value) })}
                />
              </label>
              <label className="field small-label">
                <span>Amount (₱)</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_2a_amount}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_2a_amount: Number(e.target.value) })}
                />
              </label>
            </div>

            <div className="meter-box">
              <div className="meter-title">Manila Water 3A</div>
              <label className="field small-label">
                <span>cu.m</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_3a_cum}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_3a_cum: Number(e.target.value) })}
                />
              </label>
              <label className="field small-label">
                <span>Amount (₱)</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_3a_amount}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_3a_amount: Number(e.target.value) })}
                />
              </label>
            </div>

            <div className="meter-box">
              <div className="meter-title">Manila Water 4A</div>
              <label className="field small-label">
                <span>cu.m</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_4a_cum}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_4a_cum: Number(e.target.value) })}
                />
              </label>
              <label className="field small-label">
                <span>Amount (₱)</span>
                <input
                  type="number"
                  step="any"
                  value={periodForm.mw_4a_amount}
                  onChange={(e) => setPeriodForm({ ...periodForm, mw_4a_amount: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>

          <div className="row wrap-between">
            <div className="summary-strip">
              <div>
                <span className="muted small">Total Manila Water Bill</span>
                <strong className="summary-val">{php(dash.total_manila_bill)}</strong>
              </div>
              <div>
                <span className="muted small">In-House Usage</span>
                <strong className="summary-val">{dash.total_inhouse_usage} cu.m</strong>
              </div>
              <div>
                <span className="muted small">Auto Rate</span>
                <strong className="summary-val accent-text">{php(dash.rate_per_cum)} / cu.m</strong>
              </div>
            </div>
            <button type="submit" disabled={savingPeriod}>
              {savingPeriod ? 'Saving…' : 'Save Bills'}
            </button>
          </div>
        </form>
      </section>

      <section className="card stack">
        <div>
          <h2 className="section-title">In-House Water Sub-Meters (BA-1A to BA-4F)</h2>
          <p className="muted small">
            Edit any Present Reading and click Save on that row to recalculate usage and rate.
          </p>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Unit</th>
                <th>Present</th>
                <th>Previous</th>
                <th>Usage</th>
                <th>To Pay</th>
                <th>Water Paid</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {dash.water_readings.map((r) => (
                <WaterRow
                  key={r.id}
                  reading={r}
                  unitCode={unitById.get(r.unit_id)?.code ?? `Unit #${r.unit_id}`}
                  onRefresh={onRefresh}
                  onError={onError}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function WaterRow({
  reading,
  unitCode,
  onRefresh,
  onError,
}: {
  reading: WaterReading;
  unitCode: string;
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
}) {
  const [present, setPresent] = useState(String(reading.present_reading));
  const [prev, setPrev] = useState(String(reading.prev_reading));
  const [paidDate, setPaidDate] = useState(reading.paid_date);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPresent(String(reading.present_reading));
    setPrev(String(reading.prev_reading));
    setPaidDate(reading.paid_date);
  }, [reading.present_reading, reading.prev_reading, reading.paid_date]);

  const dirty =
    Number(present) !== reading.present_reading ||
    Number(prev) !== reading.prev_reading ||
    paidDate !== reading.paid_date;

  async function save(nextPaidDate = paidDate, nextPaidAmt = reading.paid_amount) {
    setSaving(true);
    onError(null);
    try {
      await api.updateReading(reading.id, {
        prev_reading: Number(prev) || 0,
        present_reading: Number(present) || 0,
        paid_date: nextPaidDate,
        paid_amount: nextPaidAmt,
      });
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <tr>
      <td className="font-bold">{unitCode}</td>
      <td>
        <input
          type="number"
          step="any"
          className="cell-input"
          aria-label={`Present reading for ${unitCode}`}
          value={present}
          onChange={(e) => setPresent(e.target.value)}
        />
      </td>
      <td>
        <input
          type="number"
          step="any"
          className="cell-input"
          aria-label={`Previous reading for ${unitCode}`}
          value={prev}
          onChange={(e) => setPrev(e.target.value)}
        />
      </td>
      <td className="tabular">{reading.usage} cu.m</td>
      <td className="tabular font-bold">{php(reading.amount_due)}</td>
      <td>
        <input
          type="text"
          className="cell-input cell-date"
          placeholder="e.g. Dec 15"
          aria-label={`Water paid date for ${unitCode}`}
          value={paidDate}
          onChange={(e) => setPaidDate(e.target.value)}
        />
      </td>
      <td className="text-right">
        <div className="row-actions">
          {dirty && (
            <button type="button" className="btn-sm" disabled={saving} onClick={() => void save()}>
              {saving ? '…' : 'Save'}
            </button>
          )}
          {!reading.paid_date && reading.amount_due > 0 && (
            <button
              type="button"
              className="btn-sm secondary"
              disabled={saving}
              onClick={() => {
                const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                setPaidDate(today);
                void save(today, reading.amount_due);
              }}
            >
              Mark Paid
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function RentTab({
  dash,
  onRefresh,
  onError,
}: {
  dash: Dashboard;
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
}) {
  const [filter, setFilter] = useState<GroupFilter>('all');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const latestPaymentByUnit = useMemo(() => {
    const map = new Map<number, RentPayment>();
    for (const p of dash.rent_payments) {
      if (!map.has(p.unit_id)) map.set(p.unit_id, p);
    }
    return map;
  }, [dash.rent_payments]);

  const overduesByUnit = useMemo(() => {
    const map = new Map<number, OverdueItem[]>();
    for (const od of dash.overdue_items) {
      const list = map.get(od.unit_id) ?? [];
      list.push(od);
      map.set(od.unit_id, list);
    }
    return map;
  }, [dash.overdue_items]);

  const filteredUnits = useMemo(() => {
    return dash.units.filter((u) => {
      if (filter !== 'all' && u.property_group !== filter) return false;
      if (overdueOnly && (overduesByUnit.get(u.id)?.length ?? 0) === 0) return false;
      return true;
    });
  }, [dash.units, filter, overdueOnly, overduesByUnit]);

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row wrap-between">
          <div>
            <h2 className="section-title">Rent &amp; Overdue Tracker ({dash.units.length} Units)</h2>
            <p className="muted small">
              Record rent payments and manage unpaid water or rent balances across all properties.
            </p>
          </div>
          <label className="checkbox-pill">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
            />
            <span>Overdue only ({overduesByUnit.size})</span>
          </label>
        </div>

        <div className="filter-pills">
          {(
            [
              ['all', 'All'],
              ['ba-water', 'Bagong Anyo 1A–4F'],
              ['ba-rent', 'Bagong Anyo Ba-A–F'],
              ['lh', 'Lifehomes'],
              ['dma', 'DMA'],
              ['gp-eton', 'Govs Place & Eton'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'pill active' : 'pill'}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <div className="stack">
        {filteredUnits.map((u) => (
          <UnitCard
            key={u.id}
            unit={u}
            latestPayment={latestPaymentByUnit.get(u.id)}
            overdues={overduesByUnit.get(u.id) ?? []}
            onRefresh={onRefresh}
            onError={onError}
          />
        ))}
        {filteredUnits.length === 0 && (
          <p className="card muted">No units match this filter.</p>
        )}
      </div>
    </div>
  );
}

function UnitCard({
  unit,
  latestPayment,
  overdues,
  onRefresh,
  onError,
}: {
  unit: Unit;
  latestPayment?: RentPayment;
  overdues: OverdueItem[];
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showPayForm, setShowPayForm] = useState(false);
  const [payDate, setPayDate] = useState(
    new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  );
  const [payAmount, setPayAmount] = useState(String(unit.base_rent + unit.parking_fee));

  const [showAddOverdue, setShowAddOverdue] = useState(false);
  const [odKind, setOdKind] = useState<'rent' | 'water'>('rent');
  const [odPeriod, setOdPeriod] = useState('');
  const [odAmount, setOdAmount] = useState(String(unit.base_rent + unit.parking_fee));

  async function markOverduePaid(id: number) {
    setBusyId(id);
    onError(null);
    try {
      await api.payOverdue(id);
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function submitRentPayment(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    try {
      await api.createRentPayment({
        unit_id: unit.id,
        period_label: 'Current',
        paid_date: payDate.trim(),
        paid_amount: Number(payAmount) || 0,
        note: '',
      });
      setShowPayForm(false);
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  async function submitOverdue(e: React.FormEvent) {
    e.preventDefault();
    if (!odPeriod.trim()) return;
    onError(null);
    try {
      await api.createOverdue({
        unit_id: unit.id,
        kind: odKind,
        period_label: odPeriod.trim(),
        amount: Number(odAmount) || 0,
        note: '',
      });
      setShowAddOverdue(false);
      setOdPeriod('');
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  return (
    <div className="card stack">
      <div className="row wrap-between">
        <div className="stack-xs">
          <div className="row wrap">
            <strong className="unit-code">{unit.code}</strong>
            <span className="badge">{GROUP_LABELS[unit.property_group] ?? unit.property_group}</span>
            {unit.base_rent > 0 && (
              <span className="badge">
                Rent: {phpShort(unit.base_rent)}
                {unit.parking_fee > 0 ? ` + ${phpShort(unit.parking_fee)} motor` : ''}
              </span>
            )}
            {overdues.length === 0 ? (
              <span className="badge ok">Up to date</span>
            ) : (
              <span className="badge warn">{overdues.length} Overdue</span>
            )}
          </div>
          <div className="muted small">
            {[
              unit.move_in_date ? `Move-in: ${unit.move_in_date}` : '',
              unit.deposit_note,
              latestPayment?.paid_date
                ? `Last rent paid: ${latestPayment.paid_date} (${phpShort(latestPayment.paid_amount)})`
                : 'No rent recorded yet',
              unit.notes,
            ]
              .filter(Boolean)
              .join(' • ')}
          </div>
        </div>

        <div className="row-actions">
          <button
            type="button"
            className="btn-sm secondary"
            onClick={() => {
              setShowPayForm((v) => !v);
              setShowAddOverdue(false);
            }}
          >
            Record Rent
          </button>
          <button
            type="button"
            className="btn-sm secondary"
            onClick={() => {
              setShowAddOverdue((v) => !v);
              setShowPayForm(false);
            }}
          >
            + Overdue
          </button>
        </div>
      </div>

      {showPayForm && (
        <form onSubmit={submitRentPayment} className="subpanel row wrap">
          <label className="field grow">
            <span>Date Paid</span>
            <input value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
          </label>
          <label className="field grow">
            <span>Amount (₱)</span>
            <input
              type="number"
              step="any"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />
          </label>
          <button type="submit" className="btn-sm">Save Rent</button>
        </form>
      )}

      {showAddOverdue && (
        <form onSubmit={submitOverdue} className="subpanel row wrap">
          <label className="field">
            <span>Type</span>
            <select value={odKind} onChange={(e) => setOdKind(e.target.value as 'rent' | 'water')}>
              <option value="rent">Rent</option>
              <option value="water">Water</option>
            </select>
          </label>
          <label className="field grow">
            <span>Month / Period</span>
            <input
              placeholder="e.g. Dec '26"
              value={odPeriod}
              onChange={(e) => setOdPeriod(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Amount (₱)</span>
            <input
              type="number"
              step="any"
              value={odAmount}
              onChange={(e) => setOdAmount(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-sm">Add</button>
        </form>
      )}

      {overdues.length > 0 && (
        <div className="overdue-list">
          {overdues.map((od) => (
            <div key={od.id} className="overdue-item">
              <div>
                <span className={od.kind === 'water' ? 'kind-tag water' : 'kind-tag rent'}>
                  {od.kind === 'water' ? 'Water O/Due' : 'Rent O/Due'}
                </span>{' '}
                <strong>{od.period_label}</strong> — {phpShort(od.amount)}
                {od.note ? <span className="muted"> ({od.note})</span> : null}
              </div>
              <button
                type="button"
                className="btn-sm"
                disabled={busyId === od.id}
                onClick={() => void markOverduePaid(od.id)}
              >
                {busyId === od.id ? 'Saving…' : 'Mark Paid'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SlipsTab({ dash }: { dash: Dashboard }) {
  const unitById = useMemo(() => {
    const map = new Map<number, Unit>();
    for (const u of dash.units) map.set(u.id, u);
    return map;
  }, [dash.units]);

  const overduesByUnit = useMemo(() => {
    const map = new Map<number, OverdueItem[]>();
    for (const od of dash.overdue_items) {
      const list = map.get(od.unit_id) ?? [];
      list.push(od);
      map.set(od.unit_id, list);
    }
    return map;
  }, [dash.overdue_items]);

  const tenantSlips = dash.water_readings.filter((r) => {
    const code = unitById.get(r.unit_id)?.code ?? '';
    return code.toLowerCase() !== 'service';
  });

  return (
    <div className="stack">
      <div className="card row wrap-between no-print">
        <div>
          <h2 className="section-title">Printable Billing Slips ({tenantSlips.length} Units)</h2>
          <p className="muted small">
            Formatted with dashed scissor cut lines. Long overdue lists wrap cleanly so nothing gets cut off.
          </p>
        </div>
        <button type="button" onClick={() => window.print()}>
          Print All Slips
        </button>
      </div>

      <div className="slips-grid">
        {tenantSlips.map((r) => {
          const u = unitById.get(r.unit_id);
          const ods = overduesByUnit.get(r.unit_id) ?? [];
          const waterOds = ods.filter((o) => o.kind === 'water');
          const rentOds = ods.filter((o) => o.kind === 'rent');

          return (
            <article key={r.id} className="slip-card">
              <div className="slip-head">
                <strong>Unit #: {u?.code ?? r.unit_id}</strong>
                <span>{dash.period.label}</span>
              </div>
              <div className="slip-rows">
                <div className="slip-row">
                  <span>Present Meter Reading</span>
                  <span className="tabular">{r.present_reading}</span>
                </div>
                <div className="slip-row">
                  <span>Previous Meter Reading</span>
                  <span className="tabular">{r.prev_reading}</span>
                </div>
                <div className="slip-row">
                  <span>Total Usage (cu. m.)</span>
                  <span className="tabular">{r.usage}</span>
                </div>
                <div className="slip-row">
                  <span>Price Rate (₱ / cu. m.)</span>
                  <span className="tabular">{dash.rate_per_cum.toFixed(2)}</span>
                </div>
                <div className="slip-row slip-total">
                  <span>Amount to be paid (₱)</span>
                  <span className="tabular">{r.amount_due.toFixed(2)}</span>
                </div>
              </div>
              <div className="slip-overdue">
                <div>
                  <strong>Water O/Due:</strong>{' '}
                  {waterOds.length === 0 ? (
                    <span className="muted">None</span>
                  ) : (
                    <span className="error-text">
                      {waterOds.map((o) => `${phpShort(o.amount)} (${o.period_label})`).join(' + ')}
                    </span>
                  )}
                </div>
                <div>
                  <strong>Rent O/Due:</strong>{' '}
                  {rentOds.length === 0 ? (
                    <span className="muted">None</span>
                  ) : (
                    <span className="error-text">
                      {rentOds
                        .map((o) => (o.note ? `${o.period_label} (${o.note})` : o.period_label))
                        .join(', ')}
                    </span>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
