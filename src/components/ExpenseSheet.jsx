import { useEffect, useState } from 'react';
import DEFAULTS from '../data/expenseDefaults.json';
import Icon from './Icon';
import Sheet from './Sheet';

const TITLES = { goal: 'goal', card: 'credit card bill', bill: 'monthly bill', debit: 'debit / cash expense', balance: 'bank balance' };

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
  const named = kind === 'goal' || kind === 'debit' || kind === 'bill';
  const paidFrom = kind === 'debit' || kind === 'bill';
  const isBudget = kind === 'budget';
  const owned = ['card', 'bill', 'debit'].includes(kind);
  const showName = named || kind === 'card' || kind === 'balance';
  const optionalName = { card: ['Card name (optional)', 'e.g. Signature'], balance: ['Account name (optional)', 'e.g. Savings, Don'] }[kind];
  const amountKey = kind === 'goal' ? 'current' : 'amount';

  const valid =
    (isBudget ? num(draft.amount) > 0 : num(draft[amountKey]) >= 0) &&
    (!named || Boolean(draft.name?.trim())) &&
    (kind !== 'goal' || num(draft.target) > 0) &&
    (kind !== 'card' || Boolean(draft.bank && draft.network && draft.due)) &&
    (kind !== 'bill' || (Number.isInteger(num(draft.day)) && num(draft.day) >= 1 && num(draft.day) <= 31)) &&
    (kind !== 'balance' || Boolean(draft.bank));

  const submit = () => {
    if (!valid) return;
    const data = isBudget ? { amount: num(draft.amount) } : { bank: draft.bank ?? null, [amountKey]: num(draft[amountKey]) };
    if (showName) data.name = (draft.name ?? '').trim();
    if (kind === 'goal') data.target = num(draft.target);
    if (kind === 'card') Object.assign(data, { network: draft.network, due: draft.due });
    if (owned) data.owner = draft.owner ?? null;
    if (kind === 'debit') data.category = draft.category ?? 'Others';
    if (kind === 'bill') Object.assign(data, { day: num(draft.day), category: draft.category ?? 'Utilities', biller: draft.biller ?? null });
    onSave(data);
    onClose();
  };

  // A preset fills the name and category, but never overwrites a name typed by hand.
  const pickBiller = (biller) => patch({
    biller: biller?.id ?? null,
    ...(biller && (!draft.name?.trim() || DEFAULTS.billers.some((preset) => preset.name === draft.name)) ? { name: biller.name, category: biller.category } : {}),
  });

  return (
    <Sheet
      open={open}
      title={isBudget ? 'Monthly budget' : `${item ? 'Edit' : 'Add'} ${TITLES[kind]}`}
      onClose={onClose}
      footer={
        <div className="row-form">
          {item && (!isBudget || item.amount != null) ? (
            <button type="button" className="btn danger" onClick={() => { onDelete(); onClose(); }}>Delete</button>
          ) : null}
          <button type="button" className="btn primary block" onClick={submit} disabled={!valid}>Save</button>
        </div>
      }
    >
      {kind === 'bill' ? (
        <>
          <label className="field-label">Biller</label>
          <div className="chip-wrap">
            {DEFAULTS.billers.map((biller) => (
              <LogoChip key={biller.id} option={biller} active={draft.biller === biller.id} onClick={() => pickBiller(biller)} />
            ))}
            <LogoChip option={{ name: 'Other' }} active={!draft.biller} onClick={() => pickBiller(null)} />
          </div>
        </>
      ) : null}

      {showName ? (
        <>
          <label className="field-label" htmlFor="xp-name">{optionalName?.[0] ?? 'Name'}</label>
          <input id="xp-name" value={draft.name ?? ''} maxLength={40} placeholder={optionalName?.[1]} onChange={(event) => patch({ name: event.target.value })} />
        </>
      ) : null}

      <Amount id="xp-amount" label={kind === 'goal' ? 'Current fund (₱)' : isBudget ? 'Monthly budget (₱)' : 'Amount (₱)'} value={draft[amountKey] ?? ''}
        onChange={(value) => patch({ [amountKey]: value })} />

      {kind === 'card' ? (
        <>
          <label className="field-label" htmlFor="xp-due">Due date</label>
          <input id="xp-due" type="date" value={draft.due ?? ''} onChange={(event) => patch({ due: event.target.value })} />
        </>
      ) : null}

      {kind === 'bill' ? (
        <>
          <label className="field-label" htmlFor="xp-day">Due every month on day</label>
          <input id="xp-day" type="number" inputMode="numeric" min="1" max="31" step="1" placeholder="1–31" value={draft.day ?? ''}
            onChange={(event) => patch({ day: event.target.value })} />
        </>
      ) : null}

      {kind === 'goal' ? (
        <Amount id="xp-target" label="Goal fund (₱)" value={draft.target ?? ''} onChange={(value) => patch({ target: value })} />
      ) : null}

      {paidFrom ? (
        <>
          <label className="field-label">Category</label>
          <div className="chip-wrap">
            {DEFAULTS.categories.map((name) => (
              <LogoChip key={name} option={{ name }} active={(draft.category ?? (kind === 'bill' ? 'Utilities' : 'Others')) === name} onClick={() => patch({ category: name })} />
            ))}
          </div>
        </>
      ) : null}

      {isBudget ? null : <label className="field-label">{paidFrom ? 'Paid from' : kind === 'goal' ? 'Bank (optional)' : 'Bank'}</label>}
      {isBudget ? null : <div className="chip-wrap">
        {paidFrom ? (
          <LogoChip option={{ name: 'Cash', icon: 'cash' }} active={!draft.bank} onClick={() => patch({ bank: null })} />
        ) : null}
        {banks.map((bank) => (
          <LogoChip key={bank.id} option={bank} active={draft.bank === bank.id}
            onClick={() => patch({ bank: draft.bank === bank.id && kind !== 'card' && kind !== 'balance' ? null : bank.id })} />
        ))}
      </div>}

      {owned ? (
        <>
          <label className="field-label">Used for</label>
          <div className="chip-wrap">
            {[{ id: null, name: 'Shared' }, ...DEFAULTS.owners].map((owner) => (
              <LogoChip key={owner.name} option={{ name: owner.id ? `${owner.name} (personal)` : owner.name }}
                active={(draft.owner ?? null) === owner.id} onClick={() => patch({ owner: owner.id })} />
            ))}
          </div>
        </>
      ) : null}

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
