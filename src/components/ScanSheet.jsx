import { useEffect, useState } from 'react';
import DEFAULTS from '../data/expenseDefaults.json';
import { loadApiKey } from '../lib/expensesCloud';
import { LogoChip } from './ExpenseSheet';
import Sheet from './Sheet';

const BANKS = Object.fromEntries(DEFAULTS.banks.map((bank) => [bank.id, bank]));
const NETWORKS = Object.fromEntries(DEFAULTS.cardTypes.map((type) => [type.id, type]));
const peso = (value) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cardLabel = (card) => `${BANKS[card.bank]?.name ?? ''} ${card.name ?? ''} ${NETWORKS[card.network]?.name ?? ''}`.replace(/\s+/g, ' ').trim();

export default function ScanSheet({ open, cards, onClose, onApply }) {
  const [apiKey, setApiKey] = useState(undefined);
  const [keyError, setKeyError] = useState(null);
  const [rows, setRows] = useState([]);

  useEffect(() => {
    if (!open) return;
    setRows([]);
    setKeyError(null);
    loadApiKey().then(setApiKey, (err) => { setApiKey(null); setKeyError(err.message); });
  }, [open]);

  const patchRow = (id, partial) => setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...partial } : row)));

  const scan = async (id, file, password) => {
    patchRow(id, { status: 'scanning', error: null });
    try {
      const { pdfToImages, readStatement } = await import('../lib/soaScan');
      const images = await pdfToImages(file, password);
      patchRow(id, { status: 'reading' });
      const result = await readStatement(apiKey, images, cards);
      patchRow(id, { status: 'ready', result, cardId: result.cardId });
    } catch (err) {
      if (err?.name === 'PasswordException') patchRow(id, { status: 'locked', wrongPassword: Boolean(password) });
      else patchRow(id, { status: 'error', error: err?.message ?? String(err) });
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
      await onApply(row.cardId, row.result);
      patchRow(row.id, { status: 'saved' });
    } catch (err) {
      patchRow(row.id, { status: 'ready', error: err.message });
    }
  };

  const saveable = rows.filter((row) => row.status === 'ready' && row.cardId);

  return (
    <Sheet
      open={open}
      title="Scan SOA"
      onClose={onClose}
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
              <span className="muted small soa-file">{row.file.name}</span>

              {row.status === 'scanning' ? <p className="muted">Opening…</p> : null}
              {row.status === 'reading' ? <p className="muted">Claude is reading it…</p> : null}
              {row.status === 'error' ? (
                <>
                  <p className="dn small">{row.error}</p>
                  <button type="button" className="btn small" onClick={() => scan(row.id, row.file, row.password)}>Try again</button>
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
                  {row.result.warning ? <p className="warm small">{row.result.warning}</p> : null}
                  {row.error ? <p className="dn small">{row.error}</p> : null}
                  <p className="muted small">
                    {row.status === 'saved' ? 'Saved. ' : row.status === 'saving' ? 'Saving… ' : ''}
                    Scan cost ≈ ${row.result.costUsd.toFixed(3)}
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
