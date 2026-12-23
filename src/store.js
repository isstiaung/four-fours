// The page the player is filling in, kept in this browser.
//
// lines[n] = {
//   ways:  [{ text, uses }]   sums the player wrote themselves, oldest first
//   shown: { text, uses }     a way revealed by a hint, if any
// }

import { check } from './evaluate.js';
import { completeRules } from './rules.js';

export const KEY = 'four-fours:v1';
const MAX_SUM = 200; // longer than anything the page lets you write

export const FIRST_PAGE = 100;
export const LAST_LINE = 1000;
export const PAGE_STEP = 100;

export function freshState() {
  return { lines: {}, rules: completeRules(null), max: FIRST_PAGE };
}

/** A sum is only kept if it still makes its number with four 4s. */
function validWay(text, n) {
  if (typeof text !== 'string' || text.length > MAX_SUM) return null;
  try {
    const result = check(text);
    if (result.state !== 'value' || result.fours !== 4 || result.integer !== n) return null;
    // What gets stored is the tidied spelling, so that has to hold up too.
    if (result.canonical !== text && check(result.canonical).integer !== n) return null;
    return { text: result.canonical, uses: result.used };
  } catch {
    return null;
  }
}

/**
 * Turn anything that claims to be a page (what the browser saved, or a file
 * someone loaded) into a clean one. Sums that don't hold up are dropped.
 * @returns a state, or null if it isn't a page at all
 */
export function cleanPage(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
  if (saved.lines !== undefined && (typeof saved.lines !== 'object' || saved.lines === null)) return null;
  const state = freshState();

  state.rules = completeRules(saved.rules);
  const max = Number(saved.max);
  if (Number.isInteger(max) && max >= FIRST_PAGE && max <= LAST_LINE) {
    state.max = Math.ceil(max / PAGE_STEP) * PAGE_STEP;
  }
  for (const [key, line] of Object.entries(saved.lines || {})) {
    const n = Number(key);
    if (String(n) !== key || !Number.isInteger(n) || n < 0 || n > LAST_LINE || !line) continue;
    const seen = new Set();
    const ways = [];
    for (const way of Array.isArray(line.ways) ? line.ways : []) {
      const valid = validWay(way && way.text, n);
      if (valid && !seen.has(valid.text)) {
        seen.add(valid.text);
        ways.push(valid);
      }
    }
    // A pencilled way stays beside the player's own (they may all be against
    // the house rules), unless it is one of them.
    let shown = validWay(line.shown && line.shown.text, n);
    if (shown && seen.has(shown.text)) shown = null;
    if (ways.length || shown) {
      state.lines[n] = { ways, shown };
      state.max = Math.max(state.max, Math.ceil(n / PAGE_STEP) * PAGE_STEP);
    }
  }
  return state;
}

export function load() {
  try {
    return cleanPage(JSON.parse(localStorage.getItem(KEY))) || freshState();
  } catch {
    return freshState();
  }
}

/** Exactly what the browser has saved, to tell when another tab has changed it. */
export function savedText() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// ---------- a page as a file, for backing up or moving to another device ----------

const FILE_MARK = 'four-fours';

export function exportPage(state) {
  return {
    app: FILE_MARK,
    version: 1,
    saved: new Date().toISOString(),
    max: state.max,
    rules: state.rules,
    lines: state.lines,
  };
}

/**
 * Add a loaded page to the one already here. Nothing is ever removed: sums the
 * player doesn't have are added, the rest are counted as already there. The
 * file's house rules are only taken up if the page here was empty.
 * @returns {{ added: number, already: number } | null} null if the file isn't a page
 */
export function mergePage(state, file) {
  const page = file && file.app === FILE_MARK ? cleanPage(file) : null;
  if (!page) return null;
  const wasEmpty = Object.keys(state.lines).length === 0;
  let added = 0;
  let already = 0;
  for (const [key, theirs] of Object.entries(page.lines)) {
    const mine = state.lines[key] || { ways: [], shown: null };
    for (const way of theirs.ways) {
      if (mine.ways.some((own) => own.text === way.text)) already += 1;
      else {
        mine.ways.push(way);
        added += 1;
      }
    }
    if (mine.ways.length) mine.shown = null;
    else if (!mine.shown) mine.shown = theirs.shown;
    state.lines[key] = mine;
  }
  state.max = Math.max(state.max, page.max);
  if (wasEmpty) state.rules = page.rules;
  return { added, already };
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
