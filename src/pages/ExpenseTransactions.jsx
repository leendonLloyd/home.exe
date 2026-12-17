import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import DEFAULTS from '../data/expenseDefaults.json';
import { useStatements } from '../lib/expensesCloud';

const peso = (value) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDate = (date, options) => (date ? new Date(`${date}T00:00`).toLocaleDateString('en-PH', options) : '—');
const TYPE_LABELS = { refund: 'Refund', payment: 'Payment', fee: 'Fee' };
// Refunds and payments lower what was spent, so they count against the total.
const signed = ({ type, amount }) => (type === 'refund' || type === 'payment' ? -amount : amount);

export default function ExpenseTransactions() {
  const { statements, ready, error } = useStatements();
  const [statementId, setStatementId] = useState('all');
  const [category, setCategory] = useState('all');

  const sorted = useMemo(() => [...statements].sort((a, b) => b.due.localeCompare(a.due)), [statements]);
  const rows = useMemo(() => sorted
    .filter((statement) => statementId === 'all' || statement.id === statementId)
    .flatMap((statement) => statement.transactions.map((tx, index) => ({ ...tx, key: `${statement.id}-${index}`, label: statement.label })))
    .filter((tx) => category === 'all' || tx.category === category)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')), [sorted, statementId, category]);

  return (
    <div className="screen">
      <header className="app-bar">
        <Link to="/expenses" className="icon-btn" aria-label="Back to expenses">←</Link>
        <div>
          <h1>Transactions</h1>
          <p className="muted">{ready ? `${rows.length} shown · ${peso(rows.reduce((total, tx) => total + (tx.type === 'payment' ? 0 : signed(tx)), 0))} spent` : 'Syncing…'}</p>
        </div>
      </header>

      <main className="scroll">
        {error ? <div className="flag warn"><strong>{error}</strong></div> : null}

        <label className="field-label" htmlFor="tx-soa">SOA</label>
        <select id="tx-soa" value={statementId} onChange={(event) => setStatementId(event.target.value)}>
          <option value="all">All statements</option>
          {sorted.map((statement) => (
            <option key={statement.id} value={statement.id}>
              {statement.label} · due {shortDate(statement.due, { month: 'short', day: 'numeric', year: 'numeric' })}
            </option>
          ))}
        </select>

        <div className="chip-wrap" role="group" aria-label="Category">
          {['all', ...DEFAULTS.categories].map((name) => (
            <button key={name} type="button" className={category === name ? 'chip active' : 'chip'} aria-pressed={category === name}
              onClick={() => setCategory(name)}>
              {name === 'all' ? 'All' : name}
            </button>
          ))}
        </div>

        {ready && !statements.length ? <p className="empty">No scanned statements yet. Scan an SOA to see its transactions here.</p> : null}
        {ready && statements.length > 0 && !rows.length ? <p className="empty">Nothing matches these filters.</p> : null}

        <ul className="tx-list">
          {rows.map((tx) => (
            <li key={tx.key} className="tx-row">
              <span className="tx-date">{shortDate(tx.date, { month: 'short', day: 'numeric' })}</span>
              <span className="tx-merchant">{tx.merchant || 'Unnamed'}</span>
              <strong className={signed(tx) < 0 ? 'credit' : undefined}>{signed(tx) < 0 ? '−' : ''}{peso(tx.amount)}</strong>
              <span className="tx-meta">
                {[TYPE_LABELS[tx.type], tx.category, statementId === 'all' ? tx.label : null].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
