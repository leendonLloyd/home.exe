import Anthropic from '@anthropic-ai/sdk';
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import DEFAULTS from '../data/expenseDefaults.json';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

const MAX_PAGES = 12;
const BANKS = Object.fromEntries(DEFAULTS.banks.map((bank) => [bank.id, bank.name]));
const NETWORKS = Object.fromEntries(DEFAULTS.cardTypes.map((type) => [type.id, type.name]));

// Pages go to Claude as images: the API can't open a locked PDF, and this way the password never leaves the phone.
// Throws pdf.js's PasswordException (err.name) when the file needs a password or the one given is wrong.
export async function pdfToImages(file, password) {
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error(`This statement has ${pdf.numPages} pages; only ${MAX_PAGES} can be read at once.`);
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
  } finally {
    await task.destroy();
  }
}

export async function readStatement(apiKey, images, cards) {
  const cardIds = cards.map((card) => card.id);
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['cardId', 'amountDue', 'dueDate', 'breakdown', 'warning'],
    properties: {
      cardId: { type: 'string', enum: [...cardIds, 'none'] },
      amountDue: { type: 'number' },
      dueDate: { type: 'string', format: 'date' },
      breakdown: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['category', 'amount'],
          properties: { category: { type: 'string', enum: DEFAULTS.categories }, amount: { type: 'number' } },
        },
      },
      warning: { type: 'string' },
    },
  };
  const cardList = cards.map((card) => `- ${card.id}: ${BANKS[card.bank]} ${card.name ?? ''} ${NETWORKS[card.network]}`).join('\n');
  const text = `This is a Philippine credit card statement (SOA). Amounts are in pesos.

Cards on file:
${cardList}

Give:
- cardId: the card this statement belongs to, matched by bank, card name and network, or "none" if none of them match.
- amountDue: the total amount due on this statement.
- dueDate: the payment due date.
- breakdown: this statement's new purchases summed by category (${DEFAULTS.categories.join(', ')}). Use Others when unsure. Leave out payments, credits, the previous balance, interest and fees, so the breakdown never adds up to more than amountDue.
- warning: anything the person should double-check, such as a figure you could not read clearly, or an empty string.`;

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
    if (err instanceof Anthropic.AuthenticationError) throw new Error('The Claude API key was rejected. Replace it in the Firebase console (households/home/settings/anthropic).');
    if (err instanceof Anthropic.PermissionDeniedError) throw new Error('The Claude API key is not allowed to do this. Check it in the Claude Console.');
    if (err instanceof Anthropic.RateLimitError) throw new Error('Claude is busy or the spend limit was reached. Try again in a minute.');
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API error ${err.status ?? ''}: ${err.message}`);
    throw err;
  }
  if (response.stop_reason === 'refusal') throw new Error('Claude declined to read this statement.');
  if (response.stop_reason === 'max_tokens') throw new Error('Claude ran out of room before finishing. Try again.');

  // Model output is untrusted input to the database: check every field before it can be saved.
  const raw = JSON.parse(response.content.find((block) => block.type === 'text')?.text ?? '{}');
  const isAmount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!isAmount(raw.amountDue)) throw new Error('Claude did not return a usable amount due.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate ?? '')) throw new Error('Claude did not return a usable due date.');
  const breakdown = {};
  for (const line of raw.breakdown ?? []) {
    if (!DEFAULTS.categories.includes(line.category) || !isAmount(line.amount)) throw new Error('Claude returned a breakdown line that does not fit.');
    breakdown[line.category] = Math.round(((breakdown[line.category] ?? 0) + line.amount) * 100) / 100;
  }
  const warnings = [raw.warning?.trim()].filter(Boolean);
  const split = Object.values(breakdown).reduce((total, value) => total + value, 0);
  if (split > raw.amountDue + 0.01) warnings.push('The breakdown adds up to more than the amount due.');

  const { input_tokens: input = 0, output_tokens: output = 0 } = response.usage ?? {};
  return {
    cardId: cardIds.includes(raw.cardId) ? raw.cardId : null,
    amount: raw.amountDue,
    due: raw.dueDate,
    breakdown,
    warning: warnings.join(' '),
    // Claude Opus 5.5 list price, $4 in / $20 out per million tokens; a fallback model may bill differently.
    costUsd: (input * 4 + output * 20) / 1e6,
  };
}
