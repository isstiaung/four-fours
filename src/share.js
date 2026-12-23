// Sharing a sum, or a score, as a link and as text.
//
// Everything travels in the address itself, so no server is involved:
//   ?n=73&s=f4p4x4x4&by=Asha         one way of making 73
//   ?found=42&of=101&sums=67&by=Asha  a score
//
// A sum is spelled with letters and digits only, because chat apps tend to cut
// brackets and exclamation marks off the end of a link.

import { check } from './evaluate.js';
import { LAST_LINE } from './store.js';

const TO_LINK = {
  4: '4',
  '.': '.',
  '…': 'r',
  '+': 'p',
  '−': 'm',
  '×': 'x',
  '÷': 'd',
  '^': 'e',
  '√': 's',
  Γ: 'g',
  L: 'l',
  '!': 'f',
  '%': 'c',
  '(': 'o',
  ')': 'q',
};
const FROM_LINK = Object.fromEntries(Object.entries(TO_LINK).map(([sign, letter]) => [letter, sign]));

export const MAX_NAME = 24;
const MAX_SUM = 200;

/** A sum in the canonical alphabet, spelled for a link. */
export function encodeSum(text) {
  return [...text].map((ch) => TO_LINK[ch]).join('');
}

/** The reverse, or null if the spelling contains anything unexpected. */
export function decodeSum(code) {
  let text = '';
  for (const letter of String(code)) {
    if (!(letter in FROM_LINK)) return null;
    text += FROM_LINK[letter];
  }
  return text;
}

// Control characters, the invisible ones that reorder or hide text, and markup.
const UNWANTED = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff<>]/g;
const HALF_CHARACTER = /^[\ud800-\udfff]$/;

export function cleanName(name) {
  const tidy = String(name ?? '').replace(UNWANTED, '').replace(/\s+/g, ' ').trim();
  // Counted in whole characters, so an emoji is never cut in half.
  return [...tidy]
    .filter((ch) => !HALF_CHARACTER.test(ch))
    .slice(0, MAX_NAME)
    .join('')
    .trim();
}

function link(base, fields, by) {
  const query = new URLSearchParams(fields);
  const name = cleanName(by);
  if (name) query.set('by', name);
  return `${base}?${query}`;
}

export function sumLink(base, n, text, by) {
  return link(base, { n: String(n), s: encodeSum(text) }, by);
}

export function scoreLink(base, score, by) {
  return link(base, { found: String(score.found), of: String(score.total), sums: String(score.sums) }, by);
}

const wholeNumber = (value) => (/^\d{1,6}$/.test(value ?? '') ? Number(value) : null);

/**
 * What the address is sharing, if anything.
 *   null                                   an ordinary visit
 *   { kind: 'bad' }                        a share link that doesn't hold up
 *   { kind: 'sum', n, text, uses, by }     checked: four 4s that really make n
 *   { kind: 'score', found, total, sums, by }
 */
export function readShared(search) {
  const query = new URLSearchParams(search);
  const by = cleanName(query.get('by'));

  if (query.has('s')) {
    const n = wholeNumber(query.get('n'));
    const code = query.get('s');
    const text = code.length <= MAX_SUM ? decodeSum(code) : null;
    if (n === null || n > LAST_LINE || !text) return { kind: 'bad' };
    const result = check(text);
    if (result.state !== 'value' || result.fours !== 4 || result.integer !== n) return { kind: 'bad' };
    return { kind: 'sum', n, text: result.canonical, uses: result.used, by };
  }

  if (query.has('found')) {
    const found = wholeNumber(query.get('found'));
    const total = wholeNumber(query.get('of'));
    const sums = wholeNumber(query.get('sums')) ?? found;
    const sensible =
      found !== null && total !== null && total >= 1 && total <= LAST_LINE + 1 && found <= total && sums >= found;
    return sensible ? { kind: 'score', found, total, sums, by } : { kind: 'bad' };
  }

  return null;
}

/** A sum as plain text someone can read in a message: 4 × 4 + 4 ÷ 4 */
export function plainSum(text) {
  let out = '';
  let last = '';
  for (const ch of text) {
    // A sign straight after another sign or an opening bracket belongs to the number.
    const joins = '+−×÷'.includes(ch) && last !== '' && !'(+−×÷^'.includes(last);
    out += joins ? ` ${ch} ` : ch === 'L' ? 'log_' : ch;
    last = ch;
  }
  return out;
}

export function sumMessage(n, text, by) {
  const name = cleanName(by);
  return `${n} = ${plainSum(text)}, using exactly four 4s.${name ? ` Found by ${name}.` : ''}`;
}

export function scoreMessage(score, by) {
  const name = cleanName(by);
  const who = name ? `${name} has` : 'I’ve';
  const all = score.sums > score.found ? `, with ${score.sums} sums in all` : '';
  return `${who} found ${score.found} of the ${score.total} numbers from 0 to ${score.total - 1} using exactly four 4s${all}.`;
}
