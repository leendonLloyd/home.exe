---
name: expenses
description: Add or update entries on the home.exe Expenses page (credit card bills, monthly bills, debit expenses, goals, bank balances) in Firestore. Use when the user gives a credit card SOA / statement to break down, or asks to add, change or remove an expense, goal or balance.
---

# Expenses page data

The page at `#/expenses` reads `households/home/expenses` in Firestore live, so writes show up on both phones at once. Write through `scripts/expenses.mjs` only:

```sh
node scripts/expenses.mjs list
node scripts/expenses.mjs add <goal|card|bill|debit|balance> '<json>'
node scripts/expenses.mjs update <id> '<json>'   # changes only the fields sent
node scripts/expenses.mjs remove <id>
```

It needs the service-account key at `~/.config/home-exe/service-account.json` (or `GOOGLE_APPLICATION_CREDENTIALS`). If the key is missing, stop and tell the user. Never print the key, read it, or copy it into the repo.

Allowed ids for banks, card types and categories are in `src/data/expenseDefaults.json`. Use those exact values.

## Doc shapes (amounts are pesos, plain numbers)

- `card`: `{ "bank": "bpi", "network": "visa", "name": "Signature", "amount": 18450.5, "due": "2027-01-05", "breakdown": { "Food": 3200, "Shopping": 9000 } }`. `name` is the card's product name without the bank (Amore, Signature, Platinum). RCBC has two Platinum cards, told apart by network (JCB and Mastercard). `bank` must be a bank with `credit: true`. `breakdown` is optional and splits the bill across categories; whatever it doesn't cover counts as "Credit cards" on the dashboard. `owner` is `"don"` or `"shy"` for a personal card, kept out of the shared dashboard; leave it unchanged when updating from an SOA.
- `log`: a purchase tracked before the SOA, `{ "name": "S&R run", "amount": 5320.75, "category": "Groceries", "card": "card-bpi-amore", "at": 1797500000000 }`. `card` is a card doc id or null for cash; `at` is epoch ms; `owner` is `"don"`, `"shy"` or null. Logs are never counted in any total.
- `payment`: a card or bill marked paid, `{ "target": "card-bpi-amore", "targetKind": "card", "period": "2026-12-22", "amount": 9200, "from": "maya", "at": 1797500000000, "label": "BPI Amore Visa" }`. `period` is the card's due date, or `YYYY-MM` for a bill; `from` is a bank id or null for cash. Payments never change bank balances.
- `pet`: a pet order, `{ "name": "Cat litter 10L", "amount": 450, "shop": "shopee", "at": 1797500000000 }`. `shop` is shopee, lazada, temu, shein or tiktok. Pet expenses are never counted in any total.
- `care`: a self care purchase, `{ "name": "Haircut", "place": "Bench Fix", "amount": 350, "at": 1797500000000 }`. Never counted in any total.
- `bill` and `debit` also take `owner` (`"don"`, `"shy"` or null) the same way cards do.
- `bill`: a monthly bill, `{ "name": "Converge", "amount": 1899, "day": 5, "category": "Utilities", "bank": null }`. `day` is the due day of the month (1–31); `bank` null means paid in cash. `biller` is `"pldt"`, `"meralco"`, `"byd"` (auto loan) or null, and picks the logo.
- `debit`: `{ "name": "Meralco", "amount": 3500, "category": "Utilities", "bank": "maya" }`. `bank` null means paid in cash.
- `goal`: `{ "name": "Baby fund", "current": 250000, "target": 1000000, "bank": "maya" }`.
- `balance`: `{ "bank": "maya", "name": "Savings", "amount": 140000 }`. A bank can have several accounts, told apart by `name` (optional).

## From an SOA

1. Read the statement and find the bank, the card's name (for example BPI Signature), the card network, the **total amount due** and the **payment due date**.
2. Put each transaction into one category from `categories`, then sum by category for `breakdown`. Use `Others` when unsure. The breakdown must not add up to more than the amount due. If the amount due includes earlier balances or fees, leave them out of the breakdown so they count as "Credit cards".
3. Run `list` first. Cards already exist as docs (for example `card-bpi-signature`). Find the one with the same bank, network and name and `update` its `amount`, `due` and `breakdown`. Add a new card only if none matches, and ask first.
4. Before writing, show the user the bank, network, amount, due date and breakdown table. Write only after they confirm.
5. Run `list` again and report what changed.
