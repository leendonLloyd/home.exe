import { useEffect, useState } from 'react';
import DEFAULTS from '../data/expenseDefaults.json';
import { loadApiKey } from '../lib/expensesCloud';
import { LogoChip } from './ExpenseSheet';
import Sheet from './Sheet';

const BANKS = Object.fromEntries(DEFAULTS.banks.map((bank) => [bank.id, bank]));
const NETWORKS = Object.fromEntries(DEFAULTS.cardTypes.map((type) => [type.id, type]));
const peso = (value) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cardLabel = (card) => `${BANKS[card.bank]?.name ?? ''} ${card.name ?? ''} ${NETWORKS[card.network]?.name ?? ''}`.replace(/\s+/g, ' ').trim();

export default function ScanSheet({ open, cards, onClose, onApply, onStatus }) {
  const [apiKey, setApiKey] = useState(undefined);
  const [keyError, setKeyError] = useState(null);
  const [rows, setRows] = useState([]);

  useEffect(() => {
    if (!open) return;
    setKeyError(null);
    loadApiKey().then(setApiKey, (err) => { setApiKey(null); setKeyError(err.message); });
  }, [open]);

  // Rows live on while minimized, so the page's Scan SOA button can say when they need a look.
  useEffect(() => {
    onStatus?.(rows.some((row) => ['scanning', 'reading'].includes(row.status)) ? 'busy'
      : rows.some((row) => ['ready', 'error', 'locked'].includes(row.status)) ? 'done' : null);
  }, [rows, onStatus]);

  const patchRow = (id, partial) => setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...partial } : row)));

  const scan = async (id, file, password) => {
    patchRow(id, { status: 'scanning', error: null });
    try {
      const { pdfToImages, readStatement } = await import('../lib/soaScan');
      const images = await pdfToImages(file, password);
      patchRow(id, { status: 'reading' });
      const { statements, warning, costUsd } = await readStatement(apiKey, images, cards);
      // A combined SOA (several cards) becomes one row per card, each saved on its own.
      setRows((prev) => prev.flatMap((row) => (row.id !== id ? [row] : statements.map((statement, index) => ({
        ...row,
        id: index ? `${id}-${index}` : id,
        part: statements.length > 1 ? `${index + 1} of ${statements.length}` : null,
        status: 'ready',
        cardId: statement.cardId,
        result: { ...statement, warning: [index ? '' : warning, statement.warning].filter(Boolean).join(' '), costUsd: index ? null : costUsd },
      })))));
    } catch (err) {
      if (err?.name === 'PasswordException') patchRow(id, { status: 'locked', wrongPassword: Boolean(password) });
      else patchRow(id, {
        status: 'error',
        error: err?.message ?? String(err),
        retry: err?.retry ?? true,
        debug: JSON.stringify(err?.debug ?? { type: err?.name, message: err?.message, stack: err?.stack }, null, 2),
        showDebug: false,
      });
    }
  };

  const addFiles = (files) => {
    const added = [...files].map((file) => ({ id: `${file.name}-${Math.random().toString(36).slice(2, 7)}`, file, password: '' }));
    setRows((prev) => [...prev, ...added.map((row) => ({ ...row, status: 'scanning' }))]);
    added.forEach((row) => scan(row.id, row.file));
  };

  const saveRow = async (row) => {
    patchRow(row.id, { status: 'saving' });
    try {
      await onApply(row.cardId, { ...row.result, fileName: row.file.name, label: cardLabel(cards.find((card) => card.id === row.cardId)) });
      patchRow(row.id, { status: 'saved' });
    } catch (err) {
      patchRow(row.id, { status: 'ready', error: err.message });
    }
  };

  const saveable = rows.filter((row) => row.status === 'ready' && row.cardId);

  return (
    <Sheet
      centered
      tall
      open={open}
      title="Scan SOA"
      onMinimize={onClose}
      onClose={() => { setRows([]); onClose(); }}
      footer={saveable.length ? (
        <button type="button" className="btn primary block" onClick={() => saveable.forEach(saveRow)}>
          Save {saveable.length === 1 ? '1 statement' : `${saveable.length} statements`}
        </button>
      ) : null}
    >
      {apiKey === undefined ? <p className="muted">Loading…</p> : null}

      {apiKey === null && !keyError ? (
        <div className="flag warn">
          <strong>No Claude API key yet.</strong>
          <p className="small">Add it in the Firebase console at households → home → settings → anthropic, as a string field named apiKey.</p>
        </div>
      ) : null}
      {keyError ? <p className="dn small">{keyError}</p> : null}

      {apiKey ? (
        <>
          <label className="btn block">
            Choose SOA PDFs
            <input type="file" accept="application/pdf" multiple hidden
              onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
          </label>

          {rows.map((row) => (
            <div key={row.id} className="soa-row">
              <span className="muted small soa-file">{row.file.name}{row.part ? ` · card ${row.part}` : ''}</span>

              {['scanning', 'reading'].includes(row.status) ? (
                <div className="soa-loading" role="status">
                  <span className="soa-spinner" aria-hidden="true" />
                  <div>
                    <p>{row.status === 'scanning' ? 'Opening the PDF…' : 'Claude is reading it…'}</p>
                    <p className="muted small">{row.status === 'scanning' ? 'Turning pages into images' : 'Usually 20–60 seconds'}</p>
                  </div>
                  <div className="soa-skeleton" aria-hidden="true"><span /><span /><span /></div>
                </div>
              ) : null}
              {row.status === 'error' ? (
                <>
                  <p className="dn">{row.error}</p>
                  <p className="muted small">{row.retry ? 'This usually works on a retry.' : 'Retrying won’t fix this.'}</p>
                  <div className="soa-actions">
                    <button type="button" className={`btn small${row.retry ? ' primary' : ''}`} onClick={() => scan(row.id, row.file, row.password)}>Try again</button>
                    <button type="button" className="btn small" aria-expanded={row.showDebug} onClick={() => patchRow(row.id, { showDebug: !row.showDebug })}>
                      {row.showDebug ? 'Hide debug' : 'Debug'}
                    </button>
                    {row.showDebug ? (
                      <button type="button" className="btn small" onClick={() => navigator.clipboard?.writeText(row.debug)}>Copy</button>
                    ) : null}
                  </div>
                  {row.showDebug ? <pre className="soa-debug">{row.debug}</pre> : null}
                </>
              ) : null}

              {row.status === 'locked' ? (
                <>
                  <label className="field-label" htmlFor={`pw-${row.id}`}>{row.wrongPassword ? 'Wrong password, try again' : 'PDF password'}</label>
                  <div className="row-form">
                    <input id={`pw-${row.id}`} type="password" autoComplete="off" value={row.password}
                      onChange={(event) => patchRow(row.id, { password: event.target.value })} />
                    <button type="button" className="btn" disabled={!row.password} onClick={() => scan(row.id, row.file, row.password)}>Unlock</button>
                  </div>
                </>
              ) : null}

              {['ready', 'saving', 'saved'].includes(row.status) ? (
                <>
                  <div className="soa-figures">
                    <strong>{peso(row.result.amount)}</strong>
                    <span className="muted">due {new Date(`${row.result.due}T00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  </div>
                  <label className="field-label">{row.cardId ? 'Card' : 'Pick the card'}</label>
                  <div className="chip-wrap">
                    {cards.map((card) => (
                      <LogoChip key={card.id} option={{ name: cardLabel(card), logo: BANKS[card.bank]?.logo }} active={row.cardId === card.id}
                        onClick={() => row.status === 'ready' && patchRow(row.id, { cardId: card.id })} />
                    ))}
                  </div>
                  {Object.keys(row.result.breakdown).length ? (
                    <ul className="stack-list compact">
                      {Object.entries(row.result.breakdown).map(([name, value]) => (
                        <li key={name}><span>{name}</span><span>{peso(value)}</span></li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="muted small">{row.result.transactions.length} transactions, listed in History once saved.</p>
                  {row.result.warning ? <p className="warm small">{row.result.warning}</p> : null}
                  {row.error ? <p className="dn small">{row.error}</p> : null}
                  <p className="muted small">
                    {row.status === 'saved' ? 'Saved. ' : row.status === 'saving' ? 'Saving… ' : ''}
                    {row.result.costUsd != null ? `Scan cost ≈ $${row.result.costUsd.toFixed(3)}` : null}
                  </p>
                </>
              ) : null}
            </div>
          ))}
        </>
      ) : null}
    </Sheet>
  );
}
