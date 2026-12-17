import { useEffect, useState } from 'react';
import DEFAULTS from '../data/expenseDefaults.json';
import Icon from './Icon';
import Sheet from './Sheet';

const TITLES = { goal: 'goal', card: 'credit card bill', debit: 'debit / cash expense', balance: 'bank balance' };

export function LogoChip({ option, active, onClick }) {
  return (
    <button type="button" className={active ? 'chip active' : 'chip'} onClick={onClick}>
      {option.logo ? <img className="xp-logo" src={option.logo} alt="" /> : null}
      {option.icon ? <Icon name={option.icon} size={14} /> : null}
      {option.name}
    </button>
  );
}

function Amount({ id, label, value, onChange }) {
  return (
    <>
      <label className="field-label" htmlFor={id}>{label}</label>
      <input id={id} type="number" inputMode="decimal" min="0" step="0.01" value={value} placeholder="0.00"
        onChange={(event) => onChange(event.target.value)} />
    </>
  );
}

export default function ExpenseSheet({ open, kind, item, onClose, onSave, onDelete }) {
  const [draft, setDraft] = useState({});

  useEffect(() => {
    if (open) setDraft(item ?? {});
  }, [open, item]);

  const patch = (partial) => setDraft((prev) => ({ ...prev, ...partial }));
  const num = (value) => (value === '' || value == null ? NaN : Number(value));

  const banks = kind === 'card' ? DEFAULTS.banks.filter((bank) => bank.credit) : DEFAULTS.banks;
  const named = kind === 'goal' || kind === 'debit';
  const showName = named || kind === 'card';
  const amountKey = kind === 'goal' ? 'current' : 'amount';

  const valid =
    num(draft[amountKey]) >= 0 &&
    (!named || Boolean(draft.name?.trim())) &&
    (kind !== 'goal' || num(draft.target) > 0) &&
    (kind !== 'card' || Boolean(draft.bank && draft.network && draft.due)) &&
    (kind !== 'balance' || Boolean(draft.bank));

  const submit = () => {
    if (!valid) return;
    const data = { bank: draft.bank ?? null, [amountKey]: num(draft[amountKey]) };
    if (showName) data.name = (draft.name ?? '').trim();
    if (kind === 'goal') data.target = num(draft.target);
    if (kind === 'card') Object.assign(data, { network: draft.network, due: draft.due });
    if (kind === 'debit') data.category = draft.category ?? 'Others';
    onSave(data);
    onClose();
  };

  return (
    <Sheet
      open={open}
      title={`${item ? 'Edit' : 'Add'} ${TITLES[kind]}`}
      onClose={onClose}
      footer={
        <div className="row-form">
          {item ? (
            <button type="button" className="btn danger" onClick={() => { onDelete(); onClose(); }}>Delete</button>
          ) : null}
          <button type="button" className="btn primary block" onClick={submit} disabled={!valid}>Save</button>
        </div>
      }
    >
      {showName ? (
        <>
          <label className="field-label" htmlFor="xp-name">{kind === 'card' ? 'Card name (optional)' : 'Name'}</label>
          <input id="xp-name" value={draft.name ?? ''} maxLength={40} placeholder={kind === 'card' ? 'e.g. Signature' : undefined} onChange={(event) => patch({ name: event.target.value })} />
        </>
      ) : null}

      <Amount id="xp-amount" label={kind === 'goal' ? 'Current fund (₱)' : 'Amount (₱)'} value={draft[amountKey] ?? ''}
        onChange={(value) => patch({ [amountKey]: value })} />

      {kind === 'card' ? (
        <>
          <label className="field-label" htmlFor="xp-due">Due date</label>
          <input id="xp-due" type="date" value={draft.due ?? ''} onChange={(event) => patch({ due: event.target.value })} />
        </>
      ) : null}

      {kind === 'goal' ? (
        <Amount id="xp-target" label="Goal fund (₱)" value={draft.target ?? ''} onChange={(value) => patch({ target: value })} />
      ) : null}

      {kind === 'debit' ? (
        <>
          <label className="field-label">Category</label>
          <div className="chip-wrap">
            {DEFAULTS.categories.map((name) => (
              <LogoChip key={name} option={{ name }} active={(draft.category ?? 'Others') === name} onClick={() => patch({ category: name })} />
            ))}
          </div>
        </>
      ) : null}

      <label className="field-label">{kind === 'debit' ? 'Paid from' : kind === 'goal' ? 'Bank (optional)' : 'Bank'}</label>
      <div className="chip-wrap">
        {kind === 'debit' ? (
          <LogoChip option={{ name: 'Cash', icon: 'cash' }} active={!draft.bank} onClick={() => patch({ bank: null })} />
        ) : null}
        {banks.map((bank) => (
          <LogoChip key={bank.id} option={bank} active={draft.bank === bank.id}
            onClick={() => patch({ bank: draft.bank === bank.id && kind !== 'card' && kind !== 'balance' ? null : bank.id })} />
        ))}
      </div>

      {kind === 'card' ? (
        <>
          <label className="field-label">Card type</label>
          <div className="chip-wrap">
            {DEFAULTS.cardTypes.map((type) => (
              <LogoChip key={type.id} option={type} active={draft.network === type.id} onClick={() => patch({ network: type.id })} />
            ))}
          </div>
        </>
      ) : null}
    </Sheet>
  );
}
