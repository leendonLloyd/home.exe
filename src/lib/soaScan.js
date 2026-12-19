import Anthropic from '@anthropic-ai/sdk';
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import DEFAULTS from '../data/expenseDefaults.json';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

const MAX_PAGES = 12;
const KEY_PATH = 'households/home/settings/anthropic';

// Every scan failure carries whether a retry can help, and what was seen, for the sheet's Debug panel.
const scanError = (message, retry, debug = {}) => Object.assign(new Error(message), { retry, debug });
export const TX_TYPES = ['purchase', 'refund', 'payment', 'fee'];
const BANKS = Object.fromEntries(DEFAULTS.banks.map((bank) => [bank.id, bank.name]));
const NETWORKS = Object.fromEntries(DEFAULTS.cardTypes.map((type) => [type.id, type.name]));

// Pages go to Claude as images: the API can't open a locked PDF, and this way the password never leaves the phone.
// Throws pdf.js's PasswordException (err.name) when the file needs a password or the one given is wrong.
export async function pdfToImages(file, password) {
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw scanError(`This statement has ${pdf.numPages} pages; only ${MAX_PAGES} can be read at once.`, false, { step: 'open PDF', pages: pdf.numPages });
    const images = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      images.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    }
    return images;
  } catch (err) {
    if (err?.name === 'PasswordException' || err?.retry !== undefined) throw err;
    throw scanError(
      err?.name === 'InvalidPDFException' ? 'This file is not a readable PDF.' : 'The PDF could not be opened on this phone.',
      err?.name !== 'InvalidPDFException',
      { step: 'open PDF', type: err?.name, message: err?.message },
    );
  } finally {
    await task.destroy();
  }
}

export async function readStatement(apiKey, images, cards) {
  const cardIds = cards.map((card) => card.id);
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['statements', 'warning'],
    properties: {
      statements: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['cardId', 'amountDue', 'dueDate', 'transactions'],
          properties: {
            cardId: { type: 'string', enum: [...cardIds, 'none'] },
            amountDue: { type: 'number' },
            dueDate: { type: 'string', format: 'date' },
            transactions: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['date', 'merchant', 'amount', 'type', 'category'],
                properties: {
                  date: { type: 'string', format: 'date' },
                  merchant: { type: 'string' },
                  amount: { type: 'number' },
                  type: { type: 'string', enum: TX_TYPES },
                  category: { type: 'string', enum: DEFAULTS.categories },
                },
              },
            },
          },
        },
      },
      warning: { type: 'string' },
    },
  };
  const cardList = cards.map((card) => `- ${card.id}: ${BANKS[card.bank]} ${card.name ?? ''} ${NETWORKS[card.network]}`).join('\n');
  const text = `This is a Philippine credit card statement (SOA). Amounts are in pesos.

Cards on file:
${cardList}

One SOA can cover several cards (BPI, for one, combines a person's cards in a single statement). Give one entry in statements per card the SOA covers, in the order printed. For each:
- cardId: the card, matched by bank, card name and network, or "none" if none of them match.
- amountDue: the amount due for that card alone. If the SOA prints only one combined amount due, put it on the first card, 0 on the others, and say so in warning.
- dueDate: the payment due date.
- transactions: every transaction line listed under that card, in the order listed. For each:
  - date: the transaction date (use the posting date if that is the only one; infer the year from the statement period).
  - merchant: the merchant or description as printed, cleaned of reference numbers.
  - amount: always positive.
  - type: purchase, refund (a merchant credit or reversal), payment (a payment to the card), or fee (interest, finance charges, late fees, annual fees).
  - category: ${DEFAULTS.categories.join(', ')}. Use Others when unsure, and for payments and fees.
  Leave out the previous balance and summary lines; they are not transactions.
- warning: for the whole SOA, anything the person should double-check, such as a figure you could not read clearly, or an empty string.`;

  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  let response;
  try {
    response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{
        role: 'user',
        content: [
          ...images.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
          { type: 'text', text },
        ],
      }],
    });
  } catch (err) {
    // Only chosen fields, so the key in the request headers can never end up in the Debug panel.
    const debug = { step: 'call Claude', status: err?.status, requestId: err?.requestID, message: err?.message, error: err?.error };
    // APIConnectionError extends APIError, so it is checked first.
    if (err instanceof Anthropic.APIConnectionError) throw scanError('Could not reach Claude. Check the connection.', true, debug);
    if (err instanceof Anthropic.AuthenticationError) throw scanError(`The Claude API key was rejected. Replace it in the Firebase console (${KEY_PATH}).`, false, debug);
    if (err instanceof Anthropic.PermissionDeniedError) throw scanError('The Claude API key is not allowed to do this. Check it in the Claude Console.', false, debug);
    if (err instanceof Anthropic.RateLimitError) throw scanError('Claude is busy, or the spend limit was reached.', true, debug);
    if (err instanceof Anthropic.APIError) {
      const retry = !err.status || err.status >= 500;
      throw scanError(retry ? 'Claude had a problem on its side.' : `Claude could not take this request (${err.status}).`, retry, debug);
    }
    throw scanError('Something went wrong calling Claude.', true, debug);
  }

  const answer = response.content.find((block) => block.type === 'text')?.text ?? '';
  const seen = {
    step: 'read answer', requestId: response._request_id, model: response.model, stopReason: response.stop_reason,
    stopDetails: response.stop_details, usage: response.usage, answer: answer.slice(0, 3000),
  };
  if (response.stop_reason === 'refusal') throw scanError('Claude declined to read this statement.', false, seen);
  if (response.stop_reason === 'max_tokens') throw scanError('Claude ran out of room before finishing.', true, seen);

  // Model output is untrusted input to the database: check every field before it can be saved.
  let raw;
  try {
    raw = JSON.parse(answer);
  } catch {
    throw scanError('Claude\'s answer was not in the expected format.', true, seen);
  }
  const isAmount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!Array.isArray(raw.statements) || !raw.statements.length) throw scanError('Claude found no card statement in this file.', true, seen);
  const statements = raw.statements.map((card) => {
    if (!isAmount(card.amountDue)) throw scanError('Claude did not return a usable amount due.', true, seen);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(card.dueDate ?? '')) throw scanError('Claude did not return a usable due date.', true, seen);
    const transactions = (card.transactions ?? []).map((line) => {
      if (!DEFAULTS.categories.includes(line.category) || !TX_TYPES.includes(line.type) || !isAmount(line.amount)) {
        throw scanError('Claude returned a transaction line that does not fit.', true, seen);
      }
      return {
        date: /^\d{4}-\d{2}-\d{2}$/.test(line.date ?? '') ? line.date : null,
        merchant: String(line.merchant ?? '').trim().slice(0, 80),
        amount: line.amount,
        type: line.type,
        category: line.category,
      };
    });
    // Built from the lines, so the dashboard split and the audit list can never disagree.
    const breakdown = {};
    transactions.forEach(({ type, category, amount }) => {
      if (type === 'purchase' || type === 'refund') breakdown[category] = (breakdown[category] ?? 0) + (type === 'refund' ? -amount : amount);
    });
    Object.entries(breakdown).forEach(([category, value]) => {
      if (value > 0) breakdown[category] = Math.round(value * 100) / 100;
      else delete breakdown[category];
    });
    const split = Object.values(breakdown).reduce((total, value) => total + value, 0);
    return {
      cardId: cardIds.includes(card.cardId) ? card.cardId : null,
      amount: card.amountDue,
      due: card.dueDate,
      breakdown,
      transactions,
      warning: split > card.amountDue + 0.01 ? 'The breakdown adds up to more than the amount due.' : '',
    };
  });

  const { input_tokens: input = 0, output_tokens: output = 0 } = response.usage ?? {};
  return {
    statements,
    warning: raw.warning?.trim() ?? '',
    // Claude Opus 5.5 list price, $4 in / $20 out per million tokens; a fallback model may bill differently.
    costUsd: (input * 4 + output * 20) / 1e6,
  };
}
