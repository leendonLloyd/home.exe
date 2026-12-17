import { useCallback, useEffect, useMemo } from 'react';
import { deleteDoc, setDoc, writeBatch } from 'firebase/firestore';
import DEFAULTS from '../data/expenseDefaults.json';
import { docRef, useCloudDocs } from './cloudDocs';
import { db } from './firebase';

const ref = (id) => docRef('expenses', id);
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const SEEDED = 'meta-seeded';

export const useExpensesStore = () => {
  const { docs, ready, error, setError, report } = useCloudDocs('expenses');

  // The marker doc keeps deleted defaults deleted; fixed ids make two phones seeding at once write the same docs.
  useEffect(() => {
    if (!docs || docs[SEEDED]) return;
    const batch = writeBatch(db);
    DEFAULTS.goals.forEach((goal) =>
      batch.set(ref(`goal-${goal.id}`), { kind: 'goal', name: goal.name, target: goal.target, current: 0, bank: null }));
    DEFAULTS.balances.forEach((bank) => batch.set(ref(`balance-${bank}`), { kind: 'balance', bank, amount: 0 }));
    batch.set(ref(SEEDED), { at: Date.now() });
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

  return { byKind, ready, error, dismissError: () => setError(null), save, remove };
};
