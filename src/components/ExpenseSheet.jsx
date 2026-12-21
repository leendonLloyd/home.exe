import { useEffect, useState } from 'react';
import DEFAULTS from '../data/expenseDefaults.json';
import Icon from './Icon';
import Sheet from './Sheet';

// Local yyyy-mm-dd, which <input type="date"> needs; toISOString would shift the day across UTC.
const dayOf = (at) => {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const TITLES = { goal: 'goal', card: 'credit card bill', bill: 'monthly bill', debit: 'debit / cash expense', balance: 'bank balance', log: 'purchase', gift: 'gift', pet: 'pet expense' };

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

export default function ExpenseSheet({ open, kind, item, cards = [], paid = 0, onClose, onSave, onDelete, onPay }) {
  const [draft, setDraft] = useState({});
  const [pay, setPay] = useState({});

  useEffect(() => {
    if (open) setDraft(item ?? {});
  }, [open, item]);
  const canPay = Boolean(item && onPay && (kind === 'card' || kind === 'bill') && item.amount > 0);
  const remaining = canPay ? Math.max(0, Math.round((item.amount - paid) * 100) / 100) : 0;
  useEffect(() => {
    if (open) setPay({ amount: remaining ? String(remaining) : '', from: null });
  }, [open, remaining]);

  const patch = (partial) => setDraft((prev) => ({ ...prev, ...partial }));
  const num = (value) => (value === '' || value == null ? NaN : Number(value));

  // goalOnly entries (Pag-IBIG MP2) hold savings, so they appear only as a goal's home.
  const banks = DEFAULTS.banks.filter((bank) => (kind === 'card' ? bank.credit : kind === 'goal' || !bank.goalOnly));
  const named = kind === 'goal' || kind === 'bill' || kind === 'log' || kind === 'gift' || kind === 'pet';
  const isLog = kind === 'log';
  const isGift = kind === 'gift';
  const isPet = kind === 'pet';
  const dated = isLog || isPet || kind === 'debit';
  const paidFrom = kind === 'debit' || kind === 'bill';
  const isBudget = kind === 'budget';
  const owned = ['card', 'bill', 'debit', 'log'].includes(kind);
  const showName = named || kind === 'card' || kind === 'balance' || kind === 'debit';
  const optionalName = { card: ['Card name (optional)', 'e.g. Signature'], balance: ['Account name (optional)', 'e.g. Savings, Don'], debit: ['Note (optional)', 'e.g. Water refill'] }[kind];
  const amountKey = kind === 'goal' ? 'current' : 'amount';

  const optionalAmount = (value) => value === '' || value == null || num(value) >= 0;
  const valid =
    (isGift ? optionalAmount(draft.budget) && optionalAmount(draft.cost) : isBudget ? num(draft.amount) > 0 : num(draft[amountKey]) >= 0) &&
    (!named || Boolean(draft.name?.trim())) &&
    (kind !== 'goal' || num(draft.target) > 0) &&
    (kind !== 'card' || Boolean(draft.bank && draft.network && draft.due)) &&
    (kind !== 'bill' || (Number.isInteger(num(draft.day)) && num(draft.day) >= 1 && num(draft.day) <= 31)) &&
    (kind !== 'balance' || Boolean(draft.bank)) &&
    (!isPet || Boolean(draft.shop));

  const submit = () => {
    if (!valid) return;
    if (isGift) {
      const optional = (value) => (value === '' || value == null ? null : num(value));
      onSave({ name: draft.name.trim(), budget: optional(draft.budget), cost: optional(draft.cost), bought: Boolean(draft.bought) });
      onClose();
      return;
    }
    const data = isBudget || isLog || isPet ? { amount: num(draft.amount) } : { bank: draft.bank ?? null, [amountKey]: num(draft[amountKey]) };
    if (showName) data.name = (draft.name ?? '').trim();
    if (kind === 'goal') data.target = num(draft.target);
    if (kind === 'card') Object.assign(data, { network: draft.network, due: draft.due });
    if (owned) data.owner = draft.owner ?? null;
    if (kind === 'debit') data.category = draft.category ?? 'Others';
    if (dated) {
      const at = draft.at ?? Date.now();
      // Keep the logged time when the day is unchanged; a picked day is stored at noon so no timezone moves it.
      data.at = draft.day && draft.day !== dayOf(at) ? new Date(`${draft.day}T12:00`).getTime() : at;
    }
    if (isLog) Object.assign(data, { category: draft.category ?? 'Groceries', card: draft.card ?? null });
    if (isPet) data.shop = draft.shop;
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
      {canPay ? (
        <div className="xp-pay">
          <label className="field-label" htmlFor="xp-pay-amount">
            {remaining ? `Payment · ${paid ? `₱${paid.toLocaleString('en-PH')} paid, ` : ''}₱${remaining.toLocaleString('en-PH')} left` : 'Paid in full'}
          </label>
          <div className="row-form">
            <input id="xp-pay-amount" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={pay.amount ?? ''}
              onChange={(event) => setPay((prev) => ({ ...prev, amount: event.target.value }))} />
            <button type="button" className="btn primary" disabled={!(num(pay.amount) > 0)}
              onClick={() => { onPay({ amount: num(pay.amount), from: pay.from ?? null }); onClose(); }}>
              Mark paid
            </button>
          </div>
          <div className="chip-wrap">
            <LogoChip option={{ name: 'Cash', icon: 'cash' }} active={!pay.from} onClick={() => setPay((prev) => ({ ...prev, from: null }))} />
            {DEFAULTS.banks.filter((bank) => !bank.goalOnly).map((bank) => (
              <LogoChip key={bank.id} option={bank} active={pay.from === bank.id} onClick={() => setPay((prev) => ({ ...prev, from: bank.id }))} />
            ))}
          </div>
        </div>
      ) : null}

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

      {isPet ? (
        <>
          <label className="field-label">Platform</label>
          <div className="chip-wrap">
            {DEFAULTS.shops.map((shop) => (
              <LogoChip key={shop.id} option={shop} active={draft.shop === shop.id} onClick={() => patch({ shop: shop.id })} />
            ))}
          </div>
        </>
      ) : null}

      {showName ? (
        <>
          <label className="field-label" htmlFor="xp-name">{optionalName?.[0] ?? (isPet ? 'Item' : 'Name')}</label>
          <input id="xp-name" value={draft.name ?? ''} maxLength={40} placeholder={optionalName?.[1]} onChange={(event) => patch({ name: event.target.value })} />
        </>
      ) : null}

      {isGift ? (
        <>
          <Amount id="xp-gift-budget" label="Budget (₱, optional)" value={draft.budget ?? ''} onChange={(value) => patch({ budget: value })} />
          <Amount id="xp-gift-cost" label="Actual cost (₱, optional)" value={draft.cost ?? ''} onChange={(value) => patch({ cost: value })} />
          <label className="check-row">
            <input type="checkbox" checked={Boolean(draft.bought)} onChange={(event) => patch({ bought: event.target.checked })} />
            Bought
          </label>
        </>
      ) : (
        <Amount id="xp-amount" label={kind === 'goal' ? 'Current fund (₱)' : isBudget ? 'Monthly budget (₱)' : isPet ? 'Cost (₱)' : 'Amount (₱)'} value={draft[amountKey] ?? ''}
          onChange={(value) => patch({ [amountKey]: value })} />
      )}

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

      {paidFrom || isLog ? (
        <>
          <label className="field-label">Category</label>
          <div className="chip-wrap">
            {DEFAULTS.categories.map((name) => (
              <LogoChip key={name} option={{ name }} active={(draft.category ?? (kind === 'bill' ? 'Utilities' : isLog ? 'Groceries' : 'Others')) === name} onClick={() => patch({ category: name })} />
            ))}
          </div>
        </>
      ) : null}

      {dated ? (
        <>
          <label className="field-label" htmlFor="xp-log-day">Date</label>
          <input id="xp-log-day" type="date" max={dayOf(Date.now())} value={draft.day ?? dayOf(draft.at ?? Date.now())}
            onChange={(event) => patch({ day: event.target.value })} />
        </>
      ) : null}

      {isLog ? (
        <>
          <label className="field-label">Paid with</label>
          <div className="chip-wrap">
            <LogoChip option={{ name: 'Cash', icon: 'cash' }} active={!draft.card} onClick={() => patch({ card: null })} />
            {cards.map((card) => {
              const bank = DEFAULTS.banks.find((entry) => entry.id === card.bank);
              const network = DEFAULTS.cardTypes.find((entry) => entry.id === card.network);
              return (
                <LogoChip key={card.id} option={{ name: [bank?.name, card.name, network?.name].filter(Boolean).join(' '), logo: bank?.logo }}
                  active={draft.card === card.id} onClick={() => patch({ card: card.id })} />
              );
            })}
          </div>
        </>
      ) : null}

      {isBudget || isLog || isPet || isGift ? null : <label className="field-label">{paidFrom ? 'Paid from' : kind === 'goal' ? 'Bank (optional)' : 'Bank'}</label>}
      {isBudget || isLog || isPet || isGift ? null : <div className="chip-wrap">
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
