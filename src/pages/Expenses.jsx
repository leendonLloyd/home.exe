import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ExpenseSheet from '../components/ExpenseSheet';
import ScanSheet from '../components/ScanSheet';
import Icon from '../components/Icon';
import Sheet from '../components/Sheet';
import DEFAULTS from '../data/expenseDefaults.json';
import { useExpensesStore } from '../lib/expensesCloud';

const peso = (value = 0) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
const BANKS = Object.fromEntries(DEFAULTS.banks.map((bank) => [bank.id, bank]));
// Parsed as local midnight: a bare yyyy-mm-dd string would be read as UTC and can show the day before.
const dueLabel = (due) => (due ? `Due ${new Date(`${due}T00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}` : 'No due date');
const ordinal = (day) => `${day}${[1, 21, 31].includes(day) ? 'st' : [2, 22].includes(day) ? 'nd' : [3, 23].includes(day) ? 'rd' : 'th'}`;
// Amber from 70% of the budget, red from 90%.
const BUDGET_WARN_AT = 0.7;
const BUDGET_ALERT_AT = 0.9;
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
// A card is paid per statement (its due date); a bill per calendar month. A new SOA or month starts unpaid again.
const periodOf = (item) => (item.kind === 'card' ? item.due ?? 'none' : monthKey(new Date()));
const shortDate = (at) => new Date(at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
// Seeded cards carry their own colours; any other card falls back to its bank's.
const cardArt = (item) => DEFAULTS.cards.find((seed) => seed.bank === item.bank && seed.network === item.network
  && seed.name.toLowerCase() === (item.name ?? '').trim().toLowerCase())?.art ?? BANKS[item.bank]?.art;
const BILLERS = Object.fromEntries(DEFAULTS.billers.map((biller) => [biller.id, biller]));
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

function Section({ title, total, onAdd, children }) {
  return (
    <section className="xp-sec">
      <header className="xp-sec-head">
        <h2>{title}</h2>
        <span className="xp-sec-total">{total}</span>
        {onAdd ? <button type="button" className="micro-btn" onClick={onAdd} aria-label={`Add to ${title}`}>+</button> : null}
      </header>
      {children}
    </section>
  );
}

export default function Expenses() {
  const store = useExpensesStore();
  const { goal, card, bill, debit, balance, log, payment, gift, pet } = store.byKind;
  const [editing, setEditing] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [personOpen, setPersonOpen] = useState(null);
  const gripY = useRef(null);

  // Debits are dated, so only this month's count; older ones without a date count until they get one.
  const debitNow = useMemo(() => debit.filter((row) => !row.at || monthKey(new Date(row.at)) === monthKey(new Date())), [debit]);
  // Cards, bills and debits marked personal stay out of the shared dashboard, totals and budget.
  const shared = useMemo(() => ({
    card: card.filter((row) => !row.owner),
    other: [...bill, ...debitNow].filter((row) => !row.owner),
  }), [card, bill, debitNow]);
  const breakdown = useMemo(() => breakdownOf(shared.card, shared.other), [shared]);
  const personal = useMemo(() => DEFAULTS.owners
    .map((owner) => ({
      ...owner,
      cards: card.filter((row) => row.owner === owner.id),
      others: [...bill, ...debitNow].filter((row) => row.owner === owner.id),
    }))
    .filter((owner) => owner.cards.length || owner.others.length)
    .map((owner) => ({
      ...owner,
      total: sum(owner.cards) + sum(owner.others),
      breakdown: breakdownOf(owner.cards, owner.others),
    })), [card, bill, debitNow]);

  const total = sum(shared.card) + sum(shared.other);
  const paymentsFor = (item) => payment.filter((row) => row.target === item.id && row.period === periodOf(item));
  const leftOn = (item) => Math.max(0, Math.round((item.amount - sum(paymentsFor(item))) * 100) / 100);
  const toPay = [...shared.card, ...bill.filter((row) => !row.owner)].reduce((left, item) => left + leftOn(item), 0)
    + sum(debitNow.filter((row) => !row.owner && !row.paid));
  // Replaces the tile's due line once anything is paid this period.
  const payLine = (item, fallback) => {
    const paid = paymentsFor(item);
    if (!paid.length || item.amount <= 0) return fallback;
    return leftOn(item) > 0 ? `${peso(leftOn(item))} left` : `✓ Paid ${shortDate(Math.max(...paid.map((row) => row.at)))}`;
  };
  const cardName = (row) => [BANKS[row.bank]?.name, row.name, CARD_TYPES[row.network]?.name].filter(Boolean).join(' ');
  const saved = sum(goal, 'current');
  const inBanks = sum(balance);

  // The hub stays off Firestore, so it shows the totals from the last visit here.
  useEffect(() => {
    if (store.ready) localStorage.setItem('home.exe:expenses-summary', JSON.stringify({ saved, inBanks }));
  }, [store.ready, saved, inBanks]);
  const used = store.budget ? total / store.budget : 0;
  const budgetState = used >= 1 ? 'over' : used >= BUDGET_ALERT_AT ? 'high' : used >= BUDGET_WARN_AT ? 'near' : 'ok';
  const open = (kind, item = null) => setEditing({ kind, item });
  const tile = (kind, item, lines, network, progress) => {
    const [whole, cents] = peso(item[kind === 'goal' ? 'current' : 'amount']).split('.');
    const bank = BANKS[item.bank];
    const art = kind === 'card' ? cardArt(item) : null;
    return (
      <button key={item.id} type="button" className={`xp-card${art ? ' xp-art' : ''}${progress == null ? '' : ' xp-goal'}`} data-owner={item.owner || undefined}
        data-paid={(kind === 'card' || kind === 'bill') && item.amount > 0 && paymentsFor(item).length && !leftOn(item) ? '' : undefined}
        data-ink={art?.ink} data-texture={art?.texture}
        style={art ? { '--art-from': art.from, '--art-to': art.to, '--art-accent': art.accent } : undefined} onClick={() => open(kind, item)}>
        <span className="xp-card-main">
          {kind === 'goal' ? <span className="xp-goal-name">{item.name}</span> : null}
          <strong>{whole}<small>{cents ? `.${cents}` : ''}</small></strong>
          {lines.map((line) => <span key={line} className="muted">{line}</span>)}
        </span>
        <span className="xp-card-side">
          {BILLERS[item.biller] ? <span className="xp-pill xp-biller" title={BILLERS[item.biller].name}><img className="xp-logo" src={BILLERS[item.biller].logo} alt={BILLERS[item.biller].name} /></span> : null}
          {bank ? <span className="xp-pill" title={bank.name}><img className="xp-logo" src={bank.logo} alt={bank.name} /></span> : null}
          {!bank && (kind === 'debit' || kind === 'bill') ? <span className="xp-pill xp-cash" title="Cash"><Icon name="cash" size={14} /></span> : null}
          {network ? <img className="xp-net" src={network.logo} alt={network.name} /> : null}
        </span>
        {progress == null ? null : <i className="xp-bar" style={{ '--w': `${Math.min(100, progress * 100)}%` }} />}
      </button>
    );
  };
  // Only where a row has a gap, so a full grid gets no extra row; the header + still adds.
  const addTile = (kind, list) => store.ready && (list.length === 0 || list.length % 3) ? (
    <button type="button" className="xp-card xp-add" onClick={() => open(kind)}>+ Add</button>
  ) : null;

  return (
    <div className="screen">
      <header className="app-bar">
        <Link to="/" className="icon-btn" aria-label="Back to hub">←</Link>
        <div>
          <h1>Expenses</h1>
          <p className="muted">{store.ready ? `${shared.card.length + shared.other.length} shared expenses` : 'Syncing…'}</p>
        </div>
        <Link to="/expenses/transactions" className="btn small">History</Link>
        <button type="button" className={`btn small${scanStatus === 'done' ? ' primary scan-done' : ''}`} onClick={() => setScanning(true)} disabled={!store.ready}>
          {scanStatus === 'busy' ? <><span className="soa-spinner small" aria-hidden="true" /> Scanning</> : 'Scan SOA'}
        </button>
      </header>

      <div className="xp-dash-fixed">
          <section className="kpi-total xp-dash">
            <div className="xp-dash-top">
              <div>
                <span className="kpi-total-value">{peso(total)}</span>
                <span className="kpi-total-label">total expenses{toPay > 0 ? ` · ${peso(toPay)} still to pay` : ''}</span>
              </div>
              {store.budget ? (
                <div className={`xp-left ${budgetState}`}>
                  <strong>{peso(Math.abs(store.budget - total))}</strong>
                  <span>{budgetState === 'over' ? 'over budget' : 'left this month'}</span>
                </div>
              ) : null}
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
            {breakdown.length || personal.length ? (
              <>
                {showDetails && breakdown.length ? <BreakdownBars rows={breakdown} total={total} /> : null}
                {showDetails && personal.length ? (
                  <div className="xp-personal">
                    {personal.map((owner) => (
                      <button key={owner.id} type="button" className="xp-person" data-owner={owner.id} onClick={() => setPersonOpen(owner.id)}>
                        <span className="muted">{owner.name}</span>
                        <strong>{peso(owner.total)}</strong>
                      </button>
                    ))}
                  </div>
                ) : null}
                {/* A swipe down opens and up closes; a plain tap (or keyboard) toggles. */}
                <button type="button" className="xp-grip" aria-expanded={showDetails}
                  aria-label={showDetails ? 'Hide breakdown and personal expenses' : 'Show breakdown and personal expenses'}
                  onPointerDown={(event) => { gripY.current = { y: event.clientY, swiped: false }; }}
                  onPointerUp={(event) => {
                    const moved = event.clientY - (gripY.current?.y ?? event.clientY);
                    if (Math.abs(moved) > 12) {
                      gripY.current.swiped = true;
                      setShowDetails(moved > 0);
                    }
                  }}
                  onClick={() => {
                    if (!gripY.current?.swiped) setShowDetails((on) => !on);
                    gripY.current = null;
                  }}>
                  <span />
                </button>
              </>
            ) : null}
          </section>
      </div>

      <main className="scroll xp">
        {store.error ? (
          <div className="flag warn">
            <strong>{store.error}</strong>
            <button type="button" className="btn small" onClick={store.dismissError}>Dismiss</button>
          </div>
        ) : null}


        <Section title="Goals" total={`${peso(sum(goal, 'current'))} / ${peso(sum(goal, 'target'))}`} onAdd={() => open('goal')}>
          <div className="xp-cards">
            {goal.map((item) => tile('goal', item, [`of ${peso(item.target)}`], null, item.current / item.target))}
            {addTile('goal', goal)}
          </div>
        </Section>

        <Section title="Credit cards" total={peso(sum(card))} onAdd={() => open('card')}>
          <div className="xp-cards">
            {[...card].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
              .map((item) => tile('card', item, [item.name, payLine(item, dueLabel(item.due))].filter(Boolean), CARD_TYPES[item.network]))}
            {addTile('card', card)}
          </div>
        </Section>

        <Section title="Bills" total={peso(sum(bill))} onAdd={() => open('bill')}>
          <div className="xp-cards">
            {[...bill].sort((a, b) => a.day - b.day)
              .map((item) => tile('bill', item, [item.name, payLine(item, `Every ${ordinal(item.day)}`)]))}
            {addTile('bill', bill)}
          </div>
        </Section>

        <Section title="Debit / Cash" total={`${peso(sum(debitNow))} this month`} onAdd={() => open('debit')}>
          <ul className="xp-log xp-gifts xp-debits">
            {[...debit].sort((a, b) => (b.at ?? Infinity) - (a.at ?? Infinity)).map((item, index, rows) => {
              const month = item.at ? monthKey(new Date(item.at)) : 'undated';
              const bank = BANKS[item.bank];
              return [
                index === 0 || (rows[index - 1].at ? monthKey(new Date(rows[index - 1].at)) : 'undated') !== month ? (
                  <li key={month} className="xp-log-month">{item.at ? new Date(item.at).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) : 'No date'}</li>
                ) : null,
                <li key={item.id} className={item.paid ? 'done' : undefined}>
                  <input type="checkbox" checked={Boolean(item.paid)} aria-label={`${item.category} ${peso(item.amount)} paid`}
                    onChange={() => store.save('debit', item.id, { paid: !item.paid })} />
                  <button type="button" data-owner={item.owner || undefined} onClick={() => open('debit', item)}>
                    <span className="xp-log-date">{item.at ? shortDate(item.at) : '—'}</span>
                    <span className="xp-log-name">{item.category}</span>
                    <strong>{peso(item.amount)}</strong>
                    <span className="muted xp-shop">
                      {bank ? <><img src={bank.logo} alt="" />{bank.name}</> : 'Cash'}
                      {[item.name, DEFAULTS.owners.find((owner) => owner.id === item.owner)?.name].filter(Boolean).map((text) => ` · ${text}`)}
                    </span>
                  </button>
                </li>,
              ];
            })}
            {store.ready && !debit.length ? <li className="muted small xp-log-empty">Add a debit or cash expense.</li> : null}
          </ul>
        </Section>

        <Section title="Bank balances" total={peso(sum(balance))} onAdd={() => open('balance')}>
          <div className="xp-cards">
            {[...balance].sort((a, b) => `${BANKS[a.bank]?.name} ${a.name ?? ''}`.localeCompare(`${BANKS[b.bank]?.name} ${b.name ?? ''}`))
              .map((item) => tile('balance', item, [item.name, BANKS[item.bank]?.name].filter(Boolean)))}
            {addTile('balance', balance)}
          </div>
        </Section>
        <Section title="Purchase log" total={`${peso(sum(log))} · not counted`} onAdd={() => open('log')}>
          {/* Tracking only: these are settled through the card's SOA, so no total, breakdown or budget reads them. */}
          <ul className="xp-log">
            {[...log].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((item) => {
              const used = card.find((row) => row.id === item.card);
              return (
                <li key={item.id}>
                  <button type="button" data-owner={item.owner || undefined} onClick={() => open('log', item)}>
                    <span className="xp-log-date">{new Date(item.at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}</span>
                    <span className="xp-log-name">{item.name}</span>
                    <strong>{peso(item.amount)}</strong>
                    <span className="muted">
                      {[item.category, DEFAULTS.owners.find((owner) => owner.id === item.owner)?.name].filter(Boolean).join(' · ')} · {used ? [BANKS[used.bank]?.name, used.name, CARD_TYPES[used.network]?.name].filter(Boolean).join(' ') : item.card ? 'Removed card' : 'Cash'}
                    </span>
                  </button>
                </li>
              );
            })}
            {store.ready && !log.length ? <li className="muted small xp-log-empty">Log a purchase to track it before the SOA comes.</li> : null}
          </ul>
        </Section>

        <Section title="Payments" total={`${peso(sum(payment.filter((row) => monthKey(new Date(row.at)) === monthKey(new Date()))))} this month`}>
          <ul className="xp-log">
            {[...payment].sort((a, b) => b.at - a.at).map((row, index, rows) => {
              const month = monthKey(new Date(row.at));
              return [
                index === 0 || monthKey(new Date(rows[index - 1].at)) !== month ? (
                  <li key={month} className="xp-log-month">{new Date(row.at).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })}</li>
                ) : null,
                <li key={row.id}>
                  <button type="button" onClick={() => window.confirm(`Remove the ${peso(row.amount)} payment for ${row.label}?`) && store.remove(row.id)}>
                    <span className="xp-log-date">{shortDate(row.at)}</span>
                    <span className="xp-log-name">{row.label}</span>
                    <strong>{peso(row.amount)}</strong>
                    <span className="muted">{row.from ? `from ${BANKS[row.from]?.name ?? row.from}` : 'Cash'}</span>
                  </button>
                </li>,
              ];
            })}
            {store.ready && !payment.length ? <li className="muted small xp-log-empty">Open a card or bill and mark it paid to start the history.</li> : null}
          </ul>
        </Section>
        {(() => {
          const gifts = gift.filter((row) => row.list === DEFAULTS.gifts.list).sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9));
          const bought = gifts.filter((row) => row.bought).length;
          return (
            <Section title={DEFAULTS.gifts.title} total={`${bought}/${gifts.length} · ${peso(sum(gifts, 'cost'))} of ${peso(sum(gifts, 'budget'))}`}
              onAdd={() => open('gift')}>
              {/* Tracking only, like the purchase log: gifts are paid by card or cash, which the totals already count. */}
              <ul className="xp-log xp-gifts">
                {gifts.map((row) => (
                  <li key={row.id} className={row.bought ? 'done' : undefined}>
                    <input type="checkbox" checked={Boolean(row.bought)} aria-label={`${row.name} bought`}
                      onChange={() => store.save('gift', row.id, { bought: !row.bought })} />
                    <button type="button" onClick={() => open('gift', row)}>
                      <span className="xp-log-name">{row.name}</span>
                      <span className="muted">{row.budget == null ? 'No budget' : peso(row.budget)}</span>
                      <strong className={row.cost != null && row.budget != null && row.cost > row.budget ? 'dn' : undefined}>
                        {row.cost == null ? '—' : peso(row.cost)}
                      </strong>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          );
        })()}

        <Section title="Pet expenses" total={`${peso(sum(pet))} · not counted`} onAdd={() => open('pet')}>
          {/* Tracking only, like the purchase log: these orders are paid by card or cash, which the totals already count. */}
          <ul className="xp-log">
            {[...pet].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((item) => {
              const shop = DEFAULTS.shops.find((entry) => entry.id === item.shop);
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => open('pet', item)}>
                    <span className="xp-log-date">{shortDate(item.at)}</span>
                    <span className="xp-log-name">{item.name}</span>
                    <strong>{peso(item.amount)}</strong>
                    <span className="muted xp-shop">{shop ? <><img src={shop.logo} alt="" />{shop.name}</> : 'Other'}</span>
                  </button>
                </li>
              );
            })}
            {store.ready && !pet.length ? <li className="muted small xp-log-empty">Add a pet order to start tracking.</li> : null}
          </ul>
        </Section>
      </main>

      {(() => {
        const owner = personal.find((row) => row.id === personOpen);
        return (
          <Sheet centered open={Boolean(owner)} title={owner ? `${owner.name} · personal` : ''} onClose={() => setPersonOpen(null)}>
            {owner ? (
              <>
                <span className="kpi-total-value">{peso(owner.total)}</span>
                {owner.breakdown.length ? <BreakdownBars rows={owner.breakdown} total={owner.total} /> : <p className="muted">Nothing due.</p>}
                <label className="field-label">Counted here</label>
                <ul className="stack-list compact">
                  {[...owner.cards, ...owner.others].map((row) => (
                    <li key={row.id}>
                      <span>{row.kind === 'card' ? [BANKS[row.bank]?.name, row.name, CARD_TYPES[row.network]?.name].filter(Boolean).join(' ') : row.name}</span>
                      <span>{peso(row.amount)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </Sheet>
        );
      })()}

      <ScanSheet
        open={scanning}
        cards={card}
        onClose={() => setScanning(false)}
        onApply={store.applyStatement}
        onStatus={setScanStatus}
      />

      <ExpenseSheet
        open={Boolean(editing)}
        kind={editing?.kind}
        item={editing?.item}
        cards={card}
        paid={editing?.item ? sum(paymentsFor(editing.item)) : 0}
        onPay={({ amount, from }) => store.save('payment', null, {
          target: editing.item.id, targetKind: editing.kind, period: periodOf(editing.item), amount, from, at: Date.now(),
          label: editing.kind === 'card' ? cardName(editing.item) : editing.item.name,
        })}
        onClose={() => setEditing(null)}
        onSave={(data) => store.save(editing.kind, editing.item?.id, editing.kind === 'gift' && !editing.item
          ? { ...data, list: DEFAULTS.gifts.list, order: Math.max(0, ...gift.map((row) => row.order ?? 0)) + 1 }
          : data)}
        onDelete={() => store.remove(editing.item.id)}
      />
    </div>
  );
}
