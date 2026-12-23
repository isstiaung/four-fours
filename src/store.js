// The page the player is filling in, kept in this browser.
//
// lines[n] = {
//   ways:  [{ text, uses }]   sums the player wrote themselves, oldest first
//   shown: { text, uses }     a way revealed by a hint, if any
// }

import { check } from './evaluate.js';
import { completeRules } from './rules.js';

const KEY = 'four-fours:v1';

export const FIRST_PAGE = 100;
export const LAST_LINE = 1000;
export const PAGE_STEP = 100;

export function freshState() {
  return { lines: {}, rules: completeRules(null), max: FIRST_PAGE };
}

/** A sum is only kept if it still makes its number with four 4s. */
function validWay(text, n) {
  if (typeof text !== 'string') return null;
  const result = check(text);
  if (result.state !== 'value' || result.fours !== 4 || result.integer !== n) return null;
  return { text: result.canonical, uses: result.used };
}

export function load() {
  const state = freshState();
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(KEY));
  } catch {
    return state;
  }
  if (!saved || typeof saved !== 'object') return state;

  state.rules = completeRules(saved.rules);
  const max = Number(saved.max);
  if (Number.isInteger(max) && max >= FIRST_PAGE && max <= LAST_LINE) {
    state.max = Math.ceil(max / PAGE_STEP) * PAGE_STEP;
  }
  for (const [key, line] of Object.entries(saved.lines || {})) {
    const n = Number(key);
    if (!Number.isInteger(n) || n < 0 || n > LAST_LINE || !line) continue;
    const seen = new Set();
    const ways = [];
    for (const way of Array.isArray(line.ways) ? line.ways : []) {
      const valid = validWay(way && way.text, n);
      if (valid && !seen.has(valid.text)) {
        seen.add(valid.text);
        ways.push(valid);
      }
    }
    const shown = validWay(line.shown && line.shown.text, n);
    if (ways.length || shown) state.lines[n] = { ways, shown };
  }
  return state;
}

/** @returns {boolean} false when the browser refused to save */
export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// ---------- reading a line under the current rules ----------

const allowed = (way, rules) => way.uses.every((id) => rules[id]);

/**
 * What a line shows right now.
 *
 *   kind:  'found'   the player has a way the rules allow
 *          'shown'   only a way revealed by a hint
 *          'blocked' the player's ways all break the current rules
 *          'empty'
 *   rows:  every sum on the line, in the order it was written:
 *          { text, how }  how: 'ink' (the player's), 'struck' (the player's,
 *          but against the rules), 'pencil' (revealed by a hint)
 *   count: how many of the player's ways the rules allow
 */
export function readLine(state, n) {
  const line = state.lines[n];
  if (!line) return { kind: 'empty', rows: [], count: 0 };
  const rows = line.ways.map((way) => ({
    text: way.text,
    how: allowed(way, state.rules) ? 'ink' : 'struck',
  }));
  const count = rows.filter((row) => row.how === 'ink').length;
  if (count) return { kind: 'found', rows, count };
  if (line.shown && allowed(line.shown, state.rules)) {
    rows.push({ text: line.shown.text, how: 'pencil' });
    return { kind: 'shown', rows, count };
  }
  return { kind: rows.length ? 'blocked' : 'empty', rows, count };
}

export function tally(state) {
  let found = 0;
  let shown = 0;
  let sums = 0;
  for (let n = 0; n <= state.max; n += 1) {
    const { kind, count } = readLine(state, n);
    sums += count;
    if (kind === 'found') found += 1;
    else if (kind === 'shown') shown += 1;
  }
  return { found, shown, sums, total: state.max + 1 };
}
