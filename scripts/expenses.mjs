// Reads and writes the Expenses page's Firestore docs, for Claude sessions (see .claude/skills/expenses).
// Usage: node scripts/expenses.mjs list | add <kind> '<json>' | update <id> '<json>' | remove <id>
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS ?? `${homedir()}/.config/home-exe/service-account.json`;
initializeApp({ credential: cert(JSON.parse(readFileSync(keyPath, 'utf8'))) });
const col = getFirestore().collection('households/home/expenses');

const KINDS = ['goal', 'card', 'bill', 'debit', 'balance', 'log', 'payment', 'pet', 'care'];
const fail = (message) => { console.error(message); process.exit(1); };

const parse = (json) => {
  let data;
  try { data = JSON.parse(json); } catch { fail(`Not valid JSON: ${json}`); }
  ['amount', 'current', 'target', ...Object.keys(data.breakdown ?? {}).map((k) => `breakdown.${k}`)].forEach((key) => {
    const value = key.split('.').reduce((obj, part) => obj?.[part], data);
    if (value !== undefined && !(typeof value === 'number' && value >= 0)) fail(`${key} must be a number ≥ 0`);
  });
  if (data.due !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(data.due)) fail('due must be YYYY-MM-DD');
  delete data.kind;
  return data;
};

const [cmd, a, b] = process.argv.slice(2);

if (cmd === 'list') {
  const snap = await col.get();
  console.log(JSON.stringify(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])), null, 2));
} else if (cmd === 'add') {
  if (!KINDS.includes(a)) fail(`kind must be one of ${KINDS.join(', ')}`);
  const id = `${a}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await col.doc(id).set({ ...parse(b), kind: a });
  console.log(id);
} else if (cmd === 'update') {
  if (!a) fail('update needs an id');
  // update() keeps fields not sent and replaces a sent breakdown whole; it fails if the doc is missing.
  await col.doc(a).update(parse(b));
  console.log(a);
} else if (cmd === 'remove') {
  if (!a) fail('remove needs an id');
  await col.doc(a).delete();
  console.log(a);
} else {
  fail("Usage: list | add <kind> '<json>' | update <id> '<json>' | remove <id>");
}
