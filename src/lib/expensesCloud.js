import { useCallback, useEffect, useMemo } from 'react';
import { deleteDoc, getDoc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import DEFAULTS from '../data/expenseDefaults.json';
import { docRef, useCloudDocs } from './cloudDocs';
import { db } from './firebase';

const ref = (id) => docRef('expenses', id);
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// One marker per batch of defaults, so defaults added later still seed where earlier ones already did.
const SEEDS = {
  'meta-seeded': () => [
    ...DEFAULTS.goals.map((goal) => [`goal-${goal.id}`, { kind: 'goal', name: goal.name, target: goal.target, current: 0, bank: null }]),
    ...DEFAULTS.balances.map((bank) => [`balance-${bank}`, { kind: 'balance', bank, amount: 0 }]),
  ],
  'meta-seeded-cards': () => DEFAULTS.cards.map(({ id, ...card }) => [`card-${id}`, { kind: 'card', ...card, amount: 0, due: null }]),
};

export const useExpensesStore = () => {
  const { docs, ready, error, setError, report } = useCloudDocs('expenses');

  // The marker doc keeps deleted defaults deleted; fixed ids make two phones seeding at once write the same docs.
  useEffect(() => {
    const pending = docs ? Object.keys(SEEDS).filter((marker) => !docs[marker]) : [];
    if (!pending.length) return;
    const batch = writeBatch(db);
    pending.forEach((marker) => {
      SEEDS[marker]().forEach(([id, data]) => batch.set(ref(id), data));
      batch.set(ref(marker), { at: Date.now() });
    });
    batch.commit().catch(report);
  }, [docs, report]);

  const byKind = useMemo(() => {
    const out = { goal: [], card: [], debit: [], balance: [] };
    Object.entries(docs ?? {}).forEach(([id, value]) => out[value.kind]?.push({ ...value, id }));
    return out;
  }, [docs]);

  // Merge keeps fields the page doesn't edit, like a card's SOA breakdown written by scripts/expenses.mjs.
  const save = useCallback((kind, id, data) =>
    setDoc(ref(id ?? `${kind}-${uid()}`), { ...data, kind }, { merge: true }).catch(report), [report]);

  const remove = useCallback((id) => deleteDoc(ref(id)).catch(report), [report]);

  // update, not a merging set, so a new statement's breakdown replaces the old one instead of mixing with it.
  const applyStatement = useCallback((id, { amount, due, breakdown }) =>
    updateDoc(ref(id), { amount, due, breakdown }), []);

  return { byKind, ready, error, dismissError: () => setError(null), save, remove, applyStatement };
};

// Kept apart from the expenses docs so the page's live listener never carries it; read only when scanning.
const keyRef = () => docRef('settings', 'anthropic');
// Set by hand in the Firebase console, never from the app.
export const loadApiKey = async () => (await getDoc(keyRef())).data()?.apiKey?.trim() || null;
