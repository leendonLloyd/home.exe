import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ExpenseSheet from '../components/ExpenseSheet';
import ScanSheet from '../components/ScanSheet';
import Icon from '../components/Icon';
import DEFAULTS from '../data/expenseDefaults.json';
import { useExpensesStore } from '../lib/expensesCloud';

const peso = (value = 0) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
const BANKS = Object.fromEntries(DEFAULTS.banks.map((bank) => [bank.id, bank]));
// Parsed as local midnight: a bare yyyy-mm-dd string would be read as UTC and can show the day before.
const dueLabel = (due) => (due ? `Due ${new Date(`${due}T00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}` : 'No due date');
const ordinal = (day) => `${day}${[1, 21, 31].includes(day) ? 'st' : [2, 22].includes(day) ? 'nd' : [3, 23].includes(day) ? 'rd' : 'th'}`;
const BUDGET_WARN_AT = 0.8;
// Seeded cards carry their own colours; any other card falls back to its bank's.
const cardArt = (item) => DEFAULTS.cards.find((seed) => seed.bank === item.bank && seed.network === item.network
  && seed.name.toLowerCase() === (item.name ?? '').trim().toLowerCase())?.art ?? BANKS[item.bank]?.art;
const BILLERS = Object.fromEntries(DEFAULTS.billers.map((biller) => [biller.id, biller]));
const OWNERS = Object.fromEntries(DEFAULTS.owners.map((owner) => [owner.id, owner.name]));
const CARD_TYPES = Object.fromEntries(DEFAULTS.cardTypes.map((type) => [type.id, type]));

// A card's breakdown by category; whatever its breakdown doesn't cover counts as "Credit cards".
function breakdownOf(cards, others = []) {
  const totals = {};
  const add = (name, value) => { totals[name] = (totals[name] ?? 0) + value; };
  cards.forEach((row) => {
    const split = Object.entries(row.breakdown ?? {});
    split.forEach(([name, value]) => add(name, value));
    add('Credit cards', row.amount - split.reduce((total, [, value]) => total + value, 0));
  });
  others.forEach((row) => add(row.category, row.amount));
  return Object.entries(totals).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
}

function BreakdownBars({ rows, total }) {
  return (
    <div className="xp-break">
      {rows.map(([name, value]) => (
        <div key={name} className="xp-break-row">
          <span>{name}</span>
          <i style={{ '--w': `${(value / total) * 100}%` }} />
          <strong>{peso(value)}</strong>
        </div>
      ))}
    </div>
  );
}

function Pill({ option }) {
  if (!option) return null;
  return (
    <span className="xp-pill">
      <img className="xp-logo" src={option.logo} alt="" />
      {option.name}
    </span>
  );
}

function Section({ title, total, onAdd, children }) {
  return (
    <section className="xp-sec">
      <header className="xp-sec-head">
        <h2>{title}</h2>
        <span className="xp-sec-total">{total}</span>
        <button type="button" className="micro-btn" onClick={onAdd} aria-label={`Add to ${title}`}>+</button>
      </header>
      {children}
    </section>
  );
}

export default function Expenses() {
  const store = useExpensesStore();
  const { goal, card, bill, debit, balance } = store.byKind;
  const [editing, setEditing] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [expanded, setExpanded] = useState({});

  // Cards marked personal stay out of the shared dashboard, totals and budget.
  const shared = useMemo(() => card.filter((row) => !row.owner), [card]);
  const breakdown = useMemo(() => breakdownOf(shared, [...bill, ...debit]), [shared, bill, debit]);
  const personal = useMemo(() => DEFAULTS.owners
    .map((owner) => ({ ...owner, cards: card.filter((row) => row.owner === owner.id) }))
    .filter((owner) => owner.cards.length)
    .map((owner) => ({ ...owner, total: sum(owner.cards), breakdown: breakdownOf(owner.cards) })), [card]);

  const total = sum(shared) + sum(bill) + sum(debit);
  const used = store.budget ? total / store.budget : 0;
  const budgetState = used >= 1 ? 'over' : used >= BUDGET_WARN_AT ? 'near' : 'ok';
  const open = (kind, item = null) => setEditing({ kind, item });
  const tile = (kind, item, lines, network) => {
    const [whole, cents] = peso(item.amount).split('.');
    const bank = BANKS[item.bank];
    const art = kind === 'card' ? cardArt(item) : null;
    return (
      <button key={item.id} type="button" className={art ? 'xp-card xp-art' : 'xp-card'} data-owner={item.owner || undefined}
        data-ink={art?.ink} data-texture={art?.texture}
        style={art ? { '--art-from': art.from, '--art-to': art.to, '--art-accent': art.accent } : undefined} onClick={() => open(kind, item)}>
        <span className="xp-card-main">
          <strong>{whole}<small>{cents ? `.${cents}` : ''}</small></strong>
          {lines.map((line) => <span key={line} className="muted">{line}</span>)}
        </span>
        <span className="xp-card-side">
          {BILLERS[item.biller] ? <span className="xp-pill xp-biller" title={BILLERS[item.biller].name}><img className="xp-logo" src={BILLERS[item.biller].logo} alt={BILLERS[item.biller].name} /></span> : null}
          {bank ? <span className="xp-pill" title={bank.name}><img className="xp-logo" src={bank.logo} alt={bank.name} /></span> : null}
          {!bank && (kind === 'debit' || kind === 'bill') ? <span className="xp-pill xp-cash" title="Cash"><Icon name="cash" size={14} /></span> : null}
          {network ? <img className="xp-net" src={network.logo} alt={network.name} /> : null}
        </span>
      </button>
    );
  };
  // Only where a row has a gap, so a full grid gets no extra row; the header + still adds.
  const addTile = (kind, list) => store.ready && (list.length === 0 || list.length % 3) ? (
    <button type="button" className="xp-card xp-add" onClick={() => open(kind)}>+ Add</button>
  ) : null;
  const empty = (list, text) => (list.length === 0 && store.ready ? <p className="muted small">{text}</p> : null);

  return (
    <div className="screen">
      <header className="app-bar">
        <Link to="/" className="icon-btn" aria-label="Back to hub">←</Link>
        <div>
          <h1>Expenses</h1>
          <p className="muted">{store.ready ? `${shared.length + bill.length + debit.length} shared expenses` : 'Syncing…'}</p>
        </div>
        <Link to="/expenses/transactions" className="btn small">History</Link>
        <button type="button" className="btn small" onClick={() => setScanning(true)} disabled={!store.ready}>Scan SOA</button>
      </header>

      <main className="scroll xp">
        {store.error ? (
          <div className="flag warn">
            <strong>{store.error}</strong>
            <button type="button" className="btn small" onClick={store.dismissError}>Dismiss</button>
          </div>
        ) : null}

        <section className="kpi-total xp-dash">
          <div className="xp-dash-top">
            <div>
              <span className="kpi-total-value">{peso(total)}</span>
              <span className="kpi-total-label">total expenses</span>
            </div>
            <div className="kpi-total-meta">
              <span>Saved {peso(sum(goal, 'current'))}</span>
              <span>In banks {peso(sum(balance))}</span>
            </div>
          </div>
          {store.ready ? (
            <button type="button" className={`xp-budget ${budgetState}`}
              onClick={() => open('budget', { id: 'budget', amount: store.budget ?? undefined })}>
              {store.budget ? (
                <>
                  {budgetState === 'ok' ? null : <Icon name="warning" size={14} />}
                  <span>
                    {budgetState === 'over' ? `Over budget by ${peso(total - store.budget)}`
                      : `${Math.round(used * 100)}% of ${peso(store.budget)} budget`}
                  </span>
                  <i style={{ '--w': `${Math.min(100, used * 100)}%` }} />
                </>
              ) : <span>+ Set monthly budget</span>}
            </button>
          ) : null}
          {breakdown.length ? <BreakdownBars rows={breakdown} total={total} /> : null}
        </section>

        {personal.length ? (
          <section className="xp-personal" aria-label="Personal cards">
            {personal.map((owner) => (
              <button key={owner.id} type="button" className="xp-person" data-owner={owner.id} aria-expanded={Boolean(expanded[owner.id])}
                onClick={() => setExpanded((prev) => ({ ...prev, [owner.id]: !prev[owner.id] }))}>
                <span className="xp-person-head">
                  <span className="muted">{owner.name} · personal</span>
                  <span className="xp-chevron" aria-hidden="true">{expanded[owner.id] ? '▴' : '▾'}</span>
                </span>
                <strong>{peso(owner.total)}</strong>
                {expanded[owner.id] ? (
                  owner.breakdown.length ? <BreakdownBars rows={owner.breakdown} total={owner.total} /> : <span className="muted small">Nothing due.</span>
                ) : null}
              </button>
            ))}
          </section>
        ) : null}

        <Section title="Goals" total={`${peso(sum(goal, 'current'))} / ${peso(sum(goal, 'target'))}`} onAdd={() => open('goal')}>
          <ul className="stack-list compact xp-list">
            {goal.map((item) => (
              <li key={item.id} onClick={() => open('goal', item)} className="xp-goal">
                <div className="xp-row-text">
                  <span className="xp-row-name">{item.name}</span>
                  <span className="xp-pills"><Pill option={BANKS[item.bank]} /></span>
                </div>
                <strong>{peso(item.current)} <span className="muted">/ {peso(item.target)}</span></strong>
                <i className="xp-bar" style={{ '--w': `${Math.min(100, (item.current / item.target) * 100)}%` }} />
              </li>
            ))}
          </ul>
          {empty(goal, 'No goals yet.')}
        </Section>

        <Section title="Credit cards" total={peso(sum(card))} onAdd={() => open('card')}>
          <div className="xp-cards">
            {[...card].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
              .map((item) => tile('card', item, [[item.name, OWNERS[item.owner]].filter(Boolean).join(' · '), dueLabel(item.due)].filter(Boolean), CARD_TYPES[item.network]))}
            {addTile('card', card)}
          </div>
        </Section>

        <Section title="Bills" total={peso(sum(bill))} onAdd={() => open('bill')}>
          <div className="xp-cards">
            {[...bill].sort((a, b) => a.day - b.day)
              .map((item) => tile('bill', item, [item.name, `Every ${ordinal(item.day)}`]))}
            {addTile('bill', bill)}
          </div>
        </Section>

        <Section title="Debit / Cash" total={peso(sum(debit))} onAdd={() => open('debit')}>
          <div className="xp-cards">
            {debit.map((item) => tile('debit', item, [item.name, item.category]))}
            {addTile('debit', debit)}
          </div>
        </Section>

        <Section title="Bank balances" total={peso(sum(balance))} onAdd={() => open('balance')}>
          <div className="xp-cards">
            {balance.map((item) => tile('balance', item, [BANKS[item.bank]?.name]))}
            {addTile('balance', balance)}
          </div>
        </Section>
      </main>

      <ScanSheet
        open={scanning}
        cards={card}
        onClose={() => setScanning(false)}
        onApply={store.applyStatement}
      />

      <ExpenseSheet
        open={Boolean(editing)}
        kind={editing?.kind}
        item={editing?.item}
        onClose={() => setEditing(null)}
        onSave={(data) => store.save(editing.kind, editing.item?.id, data)}
        onDelete={() => store.remove(editing.item.id)}
      />
    </div>
  );
}
