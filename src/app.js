// The page: a notebook of lines to fill in, and a desk to write sums at.

import { check } from './evaluate.js';
import { normalize } from './parser.js';
import { RULES, PRESETS, rulesKey } from './rules.js';
import { KEY_GUIDE, guideFor, guideUnder } from './guide.js';
import { sumHTML, spoken, RADICAL, GAMMA } from './format.js';
import {
  load,
  save,
  readLine,
  tally,
  exportPage,
  mergePage,
  savedText,
  FIRST_PAGE,
  LAST_LINE,
  PAGE_STEP,
} from './store.js';
import { answersFor } from './hints.js';
import { cleanName, sumLink, scoreLink, sumMessage, scoreMessage, readShared } from './share.js';
import { drawPicture } from './picture.js';

const $ = (id) => document.getElementById(id);

const ALPHABET = '4.…+−×÷^√ΓL!%()';
const MAX_LENGTH = 140;
const SIGNS = ['+', '−', '×', '÷'];
const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const INGREDIENTS = {
  concat: '4s joined together',
  decimal: 'a decimal point',
  repeating: 'a repeating decimal',
  power: 'a power',
  sqrt: 'a square root',
  factorial: 'a factorial',
  double: 'a double factorial',
  subfactorial: 'a subfactorial',
  percent: 'a percent sign',
  gamma: 'gamma',
  log: 'a log',
};
const TICK =
  '<svg class="tick" viewBox="0 0 24 20" aria-hidden="true"><path pathLength="1" d="M2 11 C4.5 13 6.5 15.5 8 18 C11 11 16 5 22.5 1.5"/></svg>';

const state = load();

let text = ''; // the sum being written, in the one-character-per-symbol alphabet
let caret = 0;
let target = null; // the line the player is looking for, if any
let hintStep = 0; // 0 nothing yet, 1 told it can be done, 2 nudged, 3 no more to give
let hintText = '';
let note = null; // { text, tone, share? }: a one-off message, cleared by the next edit
let saveWarned = false;

const el = {
  date: $('date'),
  brief: $('brief'),
  score: $('score'),
  lines: $('lines'),
  more: $('more'),
  desk: $('desk'),
  seeking: $('seeking'),
  seekingText: $('seeking-text'),
  hint: $('hint'),
  stopSeeking: $('stop-seeking'),
  editor: $('editor'),
  result: $('result'),
  clear: $('clear'),
  fours: $('fours'),
  status: $('status'),
  ways: $('ways'),
  keys: $('keys'),
  keyNote: $('key-note'),
  openHowto: $('open-howto'),
  nudge: $('nudge'),
  nudgeHowto: $('nudge-howto'),
  howto: $('howto'),
  howtoEg: $('howto-eg'),
  guideList: $('guide-list'),
  commit: $('commit'),
  rules: $('rules'),
  ruleList: $('rule-list'),
  presets: $('presets'),
  dirac: $('dirac'),
  modeNote: $('mode-note'),
  reach: $('reach'),
  openRules: $('open-rules'),
  fresh: $('fresh'),
  freshConfirm: $('fresh-confirm'),
  freshYes: $('fresh-yes'),
  freshNo: $('fresh-no'),
  savePage: $('save-page'),
  loadPage: $('load-page'),
  loadFile: $('load-file'),
  backupStatus: $('backup-status'),
  shareScore: $('share-score'),
  shareLast: $('share-last'),
  share: $('share'),
  shareTitle: $('share-title'),
  sharePicture: $('share-picture'),
  shareName: $('share-name'),
  shareLink: $('share-link'),
  shareLocal: $('share-local'),
  shareSend: $('share-send'),
  shareCopyLink: $('share-copy-link'),
  shareCopyText: $('share-copy-text'),
  shareSave: $('share-save'),
  shareStatus: $('share-status'),
  shared: $('shared'),
  sharedTitle: $('shared-title'),
  sharedSum: $('shared-sum'),
  sharedNote: $('shared-note'),
  sharedKeep: $('shared-keep'),
  sharedClose: $('shared-close'),
};

const listOf = (parts) =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const pageFor = (n) => Math.max(FIRST_PAGE, Math.ceil(n / PAGE_STEP) * PAGE_STEP);
const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let lastSaved = savedText(); // what the browser held when this tab last read or wrote it

function persist() {
  const kept = save(state);
  lastSaved = savedText();
  if (kept || saveWarned) return;
  saveWarned = true;
  note = { text: 'This browser isn’t saving your page, so it will be gone when you close it.', tone: 'warn' };
}

/**
 * The game may be open in another tab, which saves to the same place. Before
 * anything is changed here, pick up whatever that tab wrote, so that neither
 * tab ever saves over the other's sums.
 */
function adoptSavedPage() {
  const now = savedText();
  if (now === lastSaved) return;
  lastSaved = now;
  const fresh = load();
  state.lines = fresh.lines;
  state.rules = fresh.rules;
  state.max = fresh.max;
  hintStep = 0;
  hintText = '';
  if (note && note.share) note = null;
  if (target !== null && target > state.max) target = null;
  renderRules();
  renderLines();
  renderKeys();
  renderDesk();
  refreshReach();
}

// ---------- the notebook ----------

const ROW_LABELS = {
  ink: (said) => said,
  struck: (said) => `${said}, which breaks the house rules`,
  pencil: (said) => `${said}, pencilled in from a hint`,
};

/** One numbered line of the page, with a row for every sum written on it. */
function lineHTML(n, newText = null) {
  const line = readLine(state, n);
  const classes = ['line', `is-${line.kind}`];
  if (n === target) classes.push('is-target');

  const rows = line.rows.map((row) => {
    const isNew = row.text === newText ? ' is-new' : '';
    // long sums are written smaller so they still fit on the line
    const size = row.text.length > 20 ? ' is-longer' : row.text.length > 13 ? ' is-long' : '';
    return (
      `<span class="sum is-${row.how}${isNew}${size}"><span class="eq">=</span>` +
      `<span class="expr">${sumHTML(row.text)}</span>${row.how === 'ink' ? TICK : ''}</span>`
    );
  });
  if (!rows.length) rows.push('<span class="sum"><span class="eq">=</span></span>');

  const label = line.rows.length
    ? `${n} equals ${line.rows.map((row) => ROW_LABELS[row.how](spoken(row.text))).join('; also ')}`
    : `${n}, not found yet`;

  return (
    `<li><button type="button" class="${classes.join(' ')}" data-n="${n}" ` +
    `aria-pressed="${n === target}" aria-label="${label}">` +
    `<span class="n">${n}</span><span class="sums">${rows.join('')}</span>` +
    `</button></li>`
  );
}

function renderLines() {
  const parts = [];
  for (let n = 0; n <= state.max; n += 1) parts.push(lineHTML(n));
  el.lines.innerHTML = parts.join('');
  renderFurniture();
}

function lineButton(n) {
  return el.lines.querySelector(`.line[data-n="${n}"]`);
}

function updateLine(n, newText = null) {
  const button = lineButton(n);
  if (!button) return;
  const hadFocus = document.activeElement === button;
  button.parentElement.outerHTML = lineHTML(n, newText);
  if (hadFocus) lineButton(n).focus({ preventScroll: true });
  renderFurniture();
}

/** The parts of the page that depend on how much is filled in. */
function renderFurniture() {
  const { found, shown, sums, total } = tally(state);
  el.brief.textContent = `Make every number from 0 to ${state.max} using exactly four 4s.`;
  const notes = [];
  if (sums > found) notes.push(`${sums} sums written`);
  if (shown) notes.push(`${shown} pencilled in`);
  el.score.innerHTML =
    `<span class="score-mark">${found}<span class="score-of"><span class="score-slash">/</span>${total}</span></span>` +
    (notes.length ? `<span class="score-notes">${notes.join('<br />')}</span>` : '');
  el.score.classList.toggle('is-full', found === total);
  el.score.setAttribute('aria-label', [`${found} of ${total} numbers found`, ...notes].join(', '));

  el.modeNote.hidden = !state.rules.log;
  el.nudge.hidden = howtoSeen || sums > 0;

  if (state.max >= LAST_LINE) {
    el.more.hidden = true;
  } else {
    el.more.hidden = false;
    el.more.textContent = `Add lines ${state.max + 1} to ${state.max + PAGE_STEP}`;
  }
}

function setTarget(n) {
  const old = target;
  target = n;
  hintStep = 0;
  hintText = '';
  note = null;
  for (const m of [old, n]) {
    if (m === null) continue;
    const button = lineButton(m);
    if (!button) continue;
    button.classList.toggle('is-target', m === target);
    button.setAttribute('aria-pressed', String(m === target));
  }
  renderDesk();
}

// ---------- judging the sum on the desk ----------

function judge() {
  const result = check(text, state.rules);
  const verdict = { result, canWrite: false, tone: 'plain', message: '', value: '', n: null, label: 'Write it down' };

  if (result.state === 'empty') {
    verdict.message =
      target === null
        ? 'Write a sum with four 4s. It goes on the line for whatever it makes.'
        : `Make ${target} with four 4s.`;
    return verdict;
  }
  if (result.state === 'incomplete') {
    verdict.message = result.message;
    return verdict;
  }
  if (result.state === 'error') {
    verdict.message = result.message;
    verdict.tone = 'warn';
    return verdict;
  }

  verdict.value = `= ${result.display}`;
  if (result.blocked.length) {
    verdict.message = result.blockedMessage;
    verdict.tone = 'warn';
  } else if (result.fours < 4) {
    const left = 4 - result.fours;
    verdict.message = `${left === 1 ? 'One more 4' : `${COUNT_WORDS[left]} more 4s`} to use.`;
    verdict.message = verdict.message[0].toUpperCase() + verdict.message.slice(1);
  } else if (result.fours > 4) {
    verdict.message = `That uses ${COUNT_WORDS[result.fours] || result.fours} 4s. Only four are allowed.`;
    verdict.tone = 'warn';
  } else if (result.kind === 'unchecked') {
    verdict.message = 'Four 4s, but that can’t be checked exactly, so it can’t go on the page.';
  } else if (result.kind !== 'whole') {
    verdict.message = 'Four 4s, but not a whole number.';
  } else if (result.integer === null) {
    // a whole number too long to hold: far off one end of the page
    verdict.message = result.display.includes('−') ? 'Below zero. The page starts at 0.' : `The page stops at ${LAST_LINE}.`;
  } else if (result.integer < 0) {
    verdict.message = 'Below zero. The page starts at 0.';
  } else if (result.integer > LAST_LINE) {
    verdict.message = `The page stops at ${LAST_LINE}.`;
  } else {
    const n = result.integer;
    const line = state.lines[n];
    verdict.n = n;
    if (line && line.ways.some((way) => way.text === result.canonical)) {
      verdict.message = `You already wrote that on line ${n}.`;
    } else if (line && line.shown && line.shown.text === result.canonical) {
      verdict.message = 'That is the way you were shown. Find a different one to ink it in.';
    } else {
      verdict.canWrite = true;
      verdict.tone = 'good';
      verdict.label =
        n > state.max ? `Add lines up to ${pageFor(n)} and write it on line ${n}` : `Write it on line ${n}`;
      if (target !== null && n !== target) {
        verdict.message = `That makes ${n}, not ${target}. It can still go on line ${n}.`;
        verdict.tone = 'plain';
      } else if (readLine(state, n).kind === 'found') {
        verdict.message = `Another way to make ${n}.`;
      } else {
        verdict.message = `That makes ${n}.`;
      }
    }
  }
  return verdict;
}

// ---------- the desk ----------

/**
 * Which characters are the base of a log, and so are written small and low:
 * the number straight after "log", or the bracket straight after it.
 */
function logBases(sum) {
  const low = new Array(sum.length).fill(false);
  for (let i = 0; i < sum.length; i += 1) {
    if (sum[i] !== 'L') continue;
    let j = i + 1;
    if (sum[j] === '(') {
      let depth = 0;
      for (; j < sum.length; j += 1) {
        low[j] = true;
        if (sum[j] === '(') depth += 1;
        else if (sum[j] === ')') depth -= 1;
        if (depth === 0) break;
      }
    } else {
      for (; j < sum.length && '4.…'.includes(sum[j]); j += 1) low[j] = true;
    }
  }
  return low;
}

function glyph(ch, repeats) {
  if (ch === '√') return RADICAL;
  if (ch === 'Γ') return GAMMA;
  if (ch === 'L') return 'log';
  if (ch === '…') return '';
  if (ch === '4' && repeats) return '<span class="rep">4</span>';
  return ch;
}

function renderEditor() {
  const parts = [];
  const low = logBases(text);
  for (let i = 0; i <= text.length; i += 1) {
    if (i === caret) parts.push('<span class="caret"></span>');
    if (i === text.length) break;
    const ch = text[i];
    let kind = SIGNS.includes(ch) ? ' ch-sign' : ch === '…' ? ' ch-mark' : '';
    if (low[i]) kind += ' ch-low';
    parts.push(`<span class="ch${kind}" data-i="${i}">${glyph(ch, text[i + 1] === '…')}</span>`);
  }
  el.editor.innerHTML = parts.join('');
  el.editor.setAttribute('aria-label', text ? `Your sum: ${spoken(text)}` : 'Your sum, nothing written yet');
  const caretEl = el.editor.querySelector('.caret');
  if (caretEl && el.editor.scrollWidth > el.editor.clientWidth) {
    caretEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function renderDesk() {
  const verdict = judge();
  const { result } = verdict;

  renderEditor();
  el.result.textContent = verdict.value;
  el.clear.hidden = text === '';

  const used = result.fours || 0;
  el.fours.classList.toggle('is-over', used > 4);
  [...el.fours.children].forEach((four, i) => four.classList.toggle('is-used', i < used));

  const said = note || { text: verdict.message, tone: verdict.tone };
  el.status.textContent = said.text;
  el.status.dataset.tone = said.tone;
  el.shareLast.hidden = !(note && note.share);

  el.commit.disabled = !verdict.canWrite;
  el.commit.textContent = verdict.label;

  renderSeeking();
}

function renderSeeking() {
  if (target === null) {
    el.seeking.hidden = true;
    el.ways.hidden = true;
    return;
  }
  el.seeking.hidden = false;
  const line = readLine(state, target);
  const HINT_LABELS = ['Can it be done?', 'Give me a nudge', 'Show me a way'];

  if (line.kind === 'found') {
    el.seekingText.textContent = `${target} has ${plural(line.count, 'way')}. Write another, or pick a different line.`;
    el.hint.hidden = true;
  } else if (line.kind === 'shown') {
    el.seekingText.textContent =
      hintText || `${target} is pencilled in from a hint. Find a different way to ink it in.`;
    el.hint.hidden = true;
  } else {
    const lead =
      line.kind === 'blocked' ? `Your sum for ${target} breaks the house rules.` : `Looking for ${target}.`;
    el.seekingText.textContent = hintText ? `${lead} ${hintText}` : lead;
    el.hint.hidden = hintStep >= HINT_LABELS.length;
    el.hint.textContent = HINT_LABELS[hintStep] || '';
  }

  const ways = state.lines[target] ? state.lines[target].ways : [];
  el.ways.hidden = ways.length === 0;
  el.ways.innerHTML = ways
    .map((way, i) => {
      const broken = way.uses.some((id) => !state.rules[id]);
      return (
        `<li class="${broken ? 'is-broken' : ''}">` +
        `<span class="expr">${sumHTML(way.text)}</span>` +
        (broken ? '<span class="way-note">breaks the house rules</span>' : '') +
        `<button type="button" class="link" data-share="${i}" aria-label="Share ${spoken(way.text)}">Share</button>` +
        `<button type="button" class="link quiet" data-remove="${i}" ` +
        `aria-label="Remove ${spoken(way.text)}">Remove</button></li>`
      );
    })
    .join('');
}

// ---------- editing ----------

function edited() {
  note = null;
  renderDesk();
}

function insert(symbols) {
  for (const ch of symbols) {
    if (!ALPHABET.includes(ch) || text.length >= MAX_LENGTH) continue;
    // Three dots in a row are how a repeating decimal is typed: .4...
    if (ch === '.' && caret >= 2 && text.slice(caret - 2, caret) === '..') {
      text = `${text.slice(0, caret - 2)}…${text.slice(caret)}`;
      caret -= 1;
    } else {
      text = text.slice(0, caret) + ch + text.slice(caret);
      caret += 1;
    }
  }
  edited();
}

/** The repeating key: bar the 4 just written if it is a decimal, else start ".4" with a bar. */
function insertRepeat() {
  const before = text.slice(0, caret);
  if (before.endsWith('…')) return;
  const number = before.match(/[4.]*$/)[0];
  if (number.endsWith('4') && number.includes('.')) insert('…');
  else insert('.4…');
}

function backspace() {
  if (caret === 0) return;
  text = text.slice(0, caret - 1) + text.slice(caret);
  caret -= 1;
  edited();
}

function deleteForward() {
  if (caret >= text.length) return;
  text = text.slice(0, caret) + text.slice(caret + 1);
  edited();
}

function moveCaret(to) {
  caret = Math.max(0, Math.min(text.length, to));
  renderEditor();
}

function clearSum() {
  text = '';
  caret = 0;
  edited();
}

function pressKey(key) {
  if (key === 'back') backspace();
  else if (key === 'left') moveCaret(caret - 1);
  else if (key === 'right') moveCaret(caret + 1);
  else if (key === '…') insertRepeat();
  else insert(key);
}

// ---------- writing a sum down ----------

function commit() {
  const verdict = judge();
  if (!verdict.canWrite) return;
  const { n, result } = verdict;

  const grew = n > state.max;
  if (grew) state.max = pageFor(n);
  const line = state.lines[n] || { ways: [], shown: null };
  line.ways.push({ text: result.canonical, uses: result.used });
  line.shown = null;
  state.lines[n] = line;
  rememberHowtoSeen(); // anyone who has written a sum knows how to play

  text = '';
  caret = 0;
  const wasTarget = target === n;
  if (wasTarget) {
    target = null;
    hintStep = 0;
    hintText = '';
  }

  const { found, total } = tally(state);
  note = { text: `Written on line ${n}.`, tone: 'good', share: { kind: 'sum', n, text: result.canonical } };
  if (found === total) {
    note.text =
      state.max < LAST_LINE
        ? `That fills every line from 0 to ${state.max}. Add more lines at the foot of the page to keep going.`
        : `That fills every line from 0 to ${state.max}.`;
  }
  persist();

  if (grew) renderLines();
  updateLine(n, result.canonical);
  if (grew) refreshReach();
  renderDesk();

  const button = lineButton(n);
  if (button) button.scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' });
}

function removeWay(index) {
  if (target === null || !state.lines[target]) return;
  const n = target;
  const line = state.lines[n];
  line.ways.splice(index, 1);
  if (!line.ways.length && !line.shown) delete state.lines[n];
  note = null;
  persist();
  updateLine(n);
  renderDesk();
}

// ---------- hints ----------

const DIRAC = /^L\(√4÷4\)\(L4\((√+)4\)\)$/;

function ingredients(answer) {
  const trick = answer.match(DIRAC);
  if (trick) {
    return `One way is Dirac’s trick: ${plural(trick[1].length, 'square root')} stacked on a 4, then two logs.`;
  }
  const { used } = check(answer);
  const parts = [...used.map((id) => INGREDIENTS[id]), ...SIGNS.filter((sign) => answer.includes(sign))];
  return `One way uses ${listOf(parts)}.`;
}

async function giveHint() {
  if (target === null) return;
  const n = target;
  el.hint.disabled = true;
  const thinking = setTimeout(() => {
    if (target === n) el.seekingText.textContent = `Looking for ${n}. Thinking…`;
  }, 150);
  let answers;
  try {
    // Ask again if the house rules or the page changed while it was thinking.
    let asked;
    do {
      asked = `${rulesKey(state.rules)}:${state.max}`;
      answers = await answersFor(state.rules, state.max);
    } while (asked !== `${rulesKey(state.rules)}:${state.max}`);
  } finally {
    clearTimeout(thinking);
    el.hint.disabled = false;
  }
  if (target !== n) return;

  const answer = answers.get(n);
  if (!answer) {
    hintText = 'I can’t find a way with these house rules.';
    hintStep = 3;
  } else if (hintStep === 0) {
    hintText = 'It can be done.';
    hintStep = 1;
  } else if (hintStep === 1) {
    hintText = ingredients(answer);
    hintStep = 2;
  } else {
    const line = state.lines[n] || { ways: [], shown: null };
    line.shown = { text: answer, uses: check(answer).used };
    state.lines[n] = line;
    hintText = `${n} is pencilled in. Find a different way to ink it in.`;
    hintStep = 3;
    persist();
    updateLine(n, answer);
  }
  renderDesk();
}

// ---------- house rules ----------

function renderRules() {
  el.presets.innerHTML = PRESETS.map(
    (preset) => `<button type="button" class="link" data-preset="${preset.id}">${preset.name}</button>`,
  ).join('');
  const row = (rule) =>
    `<label class="rule"><input type="checkbox" data-rule="${rule.id}"${state.rules[rule.id] ? ' checked' : ''} />` +
    `<span class="rule-name">${rule.name}</span>` +
    `<span class="rule-eg expr">${sumHTML(rule.example)}</span>` +
    `<span class="rule-note">${rule.note}</span></label>`;
  el.ruleList.innerHTML = RULES.filter((rule) => !rule.mode)
    .map((rule) => `<li>${row(rule)}</li>`)
    .join('');
  el.dirac.innerHTML = row(RULES.find((rule) => rule.mode));
}

function renderKeys() {
  hideKeyNote();
  // A key that is switched off stays pressable, so that it can say why it does nothing.
  for (const key of el.keys.querySelectorAll('[data-rule]')) {
    const off = key.dataset.rule.split(' ').every((id) => !state.rules[id]);
    key.setAttribute('aria-disabled', String(off));
  }
}

// ---------- what the keys do ----------

const HOWTO_KEY = 'four-fours:howto';
const HOLD_MS = 400; // how long a finger rests on a key before its note comes up
const HOVER_MS = 500;
const NOTE_STAYS_MS = 4000; // how long a note stays once the finger has lifted
const WORKED_EXAMPLE = { text: '4×4+4÷4', makes: 17 };

let howtoSeen = readHowtoSeen();
let noteKey = null; // the key whose note is showing
let noteBy = null; // what brought it up: 'hold', 'tap', 'hover' or 'focus'
let noteTimer = 0;
let hoverTimer = 0;
let hold = null; // { id, x, y, timer, shown }: a finger resting on a key
let skipClick = false; // the press that brought a note up types nothing
let lastTouch = -Infinity; // when a finger or pen last did anything on the keys
const fingers = new Set(); // the touches that are down on the keys right now

function readHowtoSeen() {
  try {
    return localStorage.getItem(HOWTO_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberHowtoSeen() {
  if (howtoSeen) return;
  howtoSeen = true;
  try {
    localStorage.setItem(HOWTO_KEY, '1');
  } catch {
    // It will be offered again next time, which does no harm.
  }
}

const isOff = (key) => key.getAttribute('aria-disabled') === 'true';

/** @param full  the How to play sheet has room for the longer explanations */
function exampleHTML(eg, full = false) {
  const says = [eg.says, full ? eg.more : null].filter(Boolean).join(': ');
  return (
    `<span class="eg"><span class="expr" role="img" aria-label="${spoken(eg.text)}">${sumHTML(eg.text)}</span>` +
    (eg.makes ? `<span class="eg-makes"> = ${eg.makes}</span>` : '') +
    (says ? `<span class="eg-says">${says}</span>` : '') +
    '</span>'
  );
}

/**
 * @param by  what brought the note up. A note is only put away by its own
 *   kind of leaving: a hover note when the mouse leaves, a focus note when
 *   focus moves on. Phones move focus and send mouse events of their own
 *   during a long press, and those must not close a note a finger is holding.
 */
function showKeyNote(key, by, staysFor = 0) {
  const entry = guideFor(key.dataset.key);
  if (!entry) return;
  clearTimeout(noteTimer);
  noteBy = by;
  const { off, examples } = guideUnder(entry, state.rules);
  const note = el.keyNote;
  note.innerHTML =
    `<strong class="key-note-name">${entry.name}</strong>` +
    (off ? `<span class="key-note-off">${off}</span>` : '') +
    `<span>${entry.does}</span>` +
    examples.map((eg) => exampleHTML(eg)).join('');
  note.hidden = false;
  note.classList.remove('is-below');
  if (noteKey) noteKey.removeAttribute('aria-describedby');
  noteKey = key;
  key.setAttribute('aria-describedby', note.id);

  // Above the key and pointing at it, kept inside the keypad from side to side.
  const middle = key.offsetLeft + key.offsetWidth / 2;
  const left = Math.max(0, Math.min(middle - note.offsetWidth / 2, el.keys.clientWidth - note.offsetWidth));
  note.style.left = `${left}px`;
  note.style.setProperty('--point', `${Math.max(12, Math.min(middle - left, note.offsetWidth - 12))}px`);
  note.style.top = '';
  note.style.bottom = `${el.keys.clientHeight - key.offsetTop + 9}px`;
  if (note.getBoundingClientRect().top < 4) {
    // no room above: hang it under the key instead
    note.classList.add('is-below');
    note.style.bottom = '';
    note.style.top = `${key.offsetTop + key.offsetHeight + 9}px`;
  }

  if (staysFor) noteTimer = setTimeout(hideKeyNote, staysFor);
}

function hideKeyNote() {
  clearTimeout(noteTimer);
  clearTimeout(hoverTimer);
  if (!noteKey) return;
  noteKey.removeAttribute('aria-describedby');
  noteKey = null;
  noteBy = null;
  el.keyNote.hidden = true;
}

/** A finger has lifted, or the browser has taken the touch away. */
function endHold(event) {
  if (!hold || (event && event.pointerId !== hold.id)) return;
  clearTimeout(hold.timer);
  if (hold.shown) {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(hideKeyNote, NOTE_STAYS_MS);
    // skipClick stays set until the next press: some browsers send a click
    // when a long press ends and some never do.
  }
  hold = null;
}

/**
 * A long press makes some browsers put keyboard focus on the key. Hand it
 * back, as a tap does, so that Enter writes the sum down and doesn't press the key.
 * @param to  where the focus was before, if anywhere
 */
function giveBackFocus(to = null) {
  const focused = document.activeElement;
  if (!focused || !el.keys.contains(focused)) return;
  if (to instanceof HTMLElement && to.isConnected && !el.keys.contains(to)) to.focus({ preventScroll: true });
  else focused.blur();
}

function wireKeyNotes() {
  // Any press puts the last note away, wherever it lands, and is a press of its own.
  document.addEventListener(
    'pointerdown',
    () => {
      hideKeyNote();
      skipClick = false;
    },
    true,
  );
  window.addEventListener('resize', hideKeyNote);

  const byTouch = (event) => event.pointerType === 'touch' || event.pointerType === 'pen';
  // Phones follow a touch with mouse events of their own; those are not a mouse.
  const realMouse = (event) => event.pointerType === 'mouse' && performance.now() - lastTouch > 800;

  el.keys.addEventListener('pointerdown', (event) => {
    const key = event.target.closest('[data-key]');
    if (hold) {
      // a second finger: someone typing with two thumbs, not reading
      clearTimeout(hold.timer);
      hold = null;
    }
    // The mouse gets its note by resting on a key; a finger gets it by holding one.
    if (!key || !byTouch(event)) return;
    lastTouch = performance.now();
    fingers.add(event.pointerId);
    const press = { id: event.pointerId, x: event.clientX, y: event.clientY, shown: false, timer: 0 };
    press.timer = setTimeout(() => {
      press.shown = true;
      skipClick = true;
      showKeyNote(key, 'hold');
    }, HOLD_MS);
    hold = press;
  });
  el.keys.addEventListener('pointermove', (event) => {
    // A finger that slides away was not holding the key.
    if (!hold || hold.shown || event.pointerId !== hold.id) return;
    if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 12) endHold(event);
  });
  for (const kind of ['pointerup', 'pointercancel']) {
    window.addEventListener(kind, (event) => {
      if (byTouch(event)) lastTouch = performance.now();
      endHold(event);
      if (fingers.delete(event.pointerId) && fingers.size === 0) giveBackFocus();
    });
  }
  // A long press must not bring up the browser's own menu.
  el.keys.addEventListener('contextmenu', (event) => {
    if (hold || skipClick || byTouch(event)) event.preventDefault();
  });

  el.keys.addEventListener('pointerover', (event) => {
    const key = event.target.closest('[data-key]');
    if (!key || !realMouse(event) || event.buttons) return;
    if (key.contains(event.relatedTarget)) return; // moving about inside the same key
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => showKeyNote(key, 'hover'), HOVER_MS);
  });
  el.keys.addEventListener('pointerout', (event) => {
    const key = event.target.closest('[data-key]');
    if (!key || event.pointerType !== 'mouse' || key.contains(event.relatedTarget)) return;
    clearTimeout(hoverTimer);
    if (noteBy === 'hover') hideKeyNote();
  });

  // Someone moving through the keys with Tab gets the note for the key they are on.
  el.keys.addEventListener('focusin', (event) => {
    const key = event.target.closest('[data-key]');
    if (!key) return;
    if (fingers.size) giveBackFocus(event.relatedTarget); // put there by a long press, not by the keyboard
    else if (key.matches(':focus-visible')) showKeyNote(key, 'focus');
  });
  el.keys.addEventListener('focusout', () => {
    if (noteBy === 'focus') hideKeyNote();
  });
}

function renderGuide() {
  const caps = new Map([...el.keys.querySelectorAll('[data-key]')].map((key) => [key.dataset.key, key]));
  el.guideList.innerHTML = KEY_GUIDE.map((item) => {
    const { entry, off, examples } = guideUnder(item, state.rules);
    const drawn = entry.keys
      .map((id) => caps.get(id))
      .filter(Boolean)
      .map((key) => `<span class="cap ${key.className}" aria-hidden="true">${key.innerHTML}</span>`)
      .join('');
    return (
      `<li class="guide-row${off ? ' is-off' : ''}"><span class="guide-caps">${drawn}</span>` +
      `<span class="guide-text"><strong class="guide-name">${entry.name}</strong>` +
      (off ? `<span class="guide-off">${off}</span>` : '') +
      `<span>${entry.does}</span>` +
      examples.map((eg) => exampleHTML(eg, true)).join('') +
      '</span></li>'
    );
  }).join('');
}

function openHowto() {
  hideKeyNote();
  renderGuide();
  el.howtoEg.innerHTML =
    `<span class="expr" role="img" aria-label="${spoken(WORKED_EXAMPLE.text)}">${sumHTML(WORKED_EXAMPLE.text)}</span>` +
    `<span>= ${WORKED_EXAMPLE.makes}</span>${TICK}`;
  rememberHowtoSeen();
  renderFurniture();
  el.howto.showModal();
  el.howto.scrollTop = 0;
}

let reachTicket = 0;
function refreshReach() {
  reachTicket += 1;
  const ticket = reachTicket;
  const max = state.max;
  el.reach.textContent = 'Working out what these rules can reach…';
  answersFor(state.rules, max).then((answers) => {
    if (ticket !== reachTicket) return;
    el.reach.textContent =
      answers.size === max + 1
        ? `Every number from 0 to ${max} can be made with these rules.`
        : `With these rules I can find a way for ${answers.size} of the ${max + 1} numbers on your page.`;
  });
}

function rulesChanged() {
  hintStep = 0;
  hintText = '';
  persist();
  renderLines();
  renderKeys();
  renderDesk();
  refreshReach();
}

function usePreset(id) {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) return;
  for (const rule of RULES) {
    if (!rule.mode) state.rules[rule.id] = preset.on.includes(rule.id);
  }
  renderRules();
  rulesChanged();
}

function freshPage() {
  state.lines = {};
  state.max = FIRST_PAGE;
  target = null;
  hintStep = 0;
  hintText = '';
  text = '';
  caret = 0;
  note = null;
  persist();
  renderLines();
  renderDesk();
  refreshReach();
  el.freshConfirm.hidden = true;
  el.fresh.hidden = false;
  el.rules.close();
  window.scrollTo({ top: 0 });
}

// ---------- backing the page up to a file ----------

function savePageToFile() {
  const name = `four-fours-page-${new Date().toISOString().slice(0, 10)}.json`;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(exportPage(state), null, 2)], { type: 'application/json' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  el.rules.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  el.backupStatus.textContent = `Saved ${plural(tally(state).sums, 'sum')} as ${name}. Look in your downloads.`;
  el.backupStatus.dataset.tone = 'good';
}

async function loadPageFromFile(file) {
  let result = null;
  try {
    if (file.size <= 5_000_000) result = mergePage(state, JSON.parse(await file.text()));
  } catch {
    result = null;
  }
  if (!result) {
    el.backupStatus.textContent = 'That file isn’t a Four Fours page.';
    el.backupStatus.dataset.tone = 'warn';
    return;
  }
  hintStep = 0;
  hintText = '';
  persist();
  renderRules();
  renderLines();
  renderKeys();
  renderDesk();
  refreshReach();
  const had = result.already ? ` ${plural(result.already, 'sum')} ${result.already === 1 ? 'was' : 'were'} already on your page.` : '';
  el.backupStatus.textContent = result.added
    ? `Added ${plural(result.added, 'sum')} from the file.${had}`
    : `Nothing new in that file.${had}`;
  el.backupStatus.dataset.tone = 'good';
}

// ---------- sharing ----------

const NAME_KEY = 'four-fours:name';
const pageAddress = () => window.location.origin + window.location.pathname;
const onOwnComputer = () => /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(window.location.hostname);

let sharing = null; // what the share sheet is showing: { kind, ... , link, message, blob }
let shareTicket = 0;

function savedName() {
  try {
    return cleanName(localStorage.getItem(NAME_KEY));
  } catch {
    return '';
  }
}

function openShare(what) {
  sharing = { ...what };
  el.shareTitle.textContent = what.kind === 'sum' ? `Share your ${what.n}` : 'Share your score';
  el.shareName.value = savedName();
  el.shareStatus.textContent = '';
  el.shareLocal.hidden = !onOwnComputer();
  el.shareSend.hidden = typeof navigator.share !== 'function';
  el.sharePicture.removeAttribute('src'); // not the last thing that was shared
  el.shareSave.hidden = true;
  renderShare();
  el.share.showModal();
}

/** Rebuild the link, the text and the picture, for whatever name is in the box. */
async function renderShare() {
  if (!sharing) return;
  const by = cleanName(el.shareName.value);
  try {
    localStorage.setItem(NAME_KEY, by);
  } catch {
    // The name just won't be remembered.
  }

  let picture;
  if (sharing.kind === 'sum') {
    sharing.link = sumLink(pageAddress(), sharing.n, sharing.text, by);
    sharing.message = sumMessage(sharing.n, sharing.text, by);
    sharing.file = `four-fours-${sharing.n}.png`;
    picture = { kind: 'sum', n: sharing.n, text: sharing.text, by };
    el.sharePicture.alt = sharing.message;
  } else {
    const score = tally(state);
    sharing.link = scoreLink(pageAddress(), score, by);
    sharing.message = scoreMessage(score, by);
    sharing.file = 'four-fours-score.png';
    picture = { kind: 'score', ...score, by };
    el.sharePicture.alt = sharing.message;
  }
  el.shareLink.value = sharing.link;

  shareTicket += 1;
  const ticket = shareTicket;
  const site = onOwnComputer() ? '' : window.location.host + window.location.pathname.replace(/\/$/, '');
  try {
    const blob = await drawPicture(picture, site);
    if (ticket !== shareTicket) return;
    if (sharing.url) URL.revokeObjectURL(sharing.url);
    sharing.blob = blob;
    sharing.url = URL.createObjectURL(blob);
    el.sharePicture.src = sharing.url;
    el.shareSave.href = sharing.url;
    el.shareSave.download = sharing.file;
    el.shareSave.hidden = false;
  } catch {
    if (ticket !== shareTicket) return;
    sharing.blob = null;
    el.sharePicture.removeAttribute('src');
    el.shareSave.hidden = true;
  }
}

async function copy(textToCopy, done) {
  try {
    await navigator.clipboard.writeText(textToCopy);
    el.shareStatus.textContent = done;
  } catch {
    el.shareLink.focus();
    el.shareLink.select();
    el.shareStatus.textContent = 'Copying is blocked here. The link is selected, so copy it by hand.';
  }
}

async function sendShare() {
  if (!sharing) return;
  const data = { title: 'The Four Fours Game', text: sharing.message, url: sharing.link };
  if (sharing.blob && navigator.canShare) {
    const file = new File([sharing.blob], sharing.file, { type: 'image/png' });
    if (navigator.canShare({ files: [file] })) data.files = [file];
  }
  try {
    await navigator.share(data);
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    el.shareStatus.textContent = 'Sharing didn’t open. Copy the link instead.';
  }
}

// ---------- opening something that was shared ----------

let arrived = null;

function showShared(shared) {
  arrived = shared;
  const who = shared.by || 'Someone';
  el.sharedSum.classList.toggle('is-score', shared.kind === 'score');
  el.sharedKeep.hidden = shared.kind !== 'sum';
  el.sharedNote.textContent = '';

  if (shared.kind === 'bad') {
    el.sharedTitle.textContent = 'That link didn’t work';
    el.sharedSum.textContent = '';
    el.sharedNote.textContent = 'It should hold a sum with four 4s, but part of it is missing or wrong.';
  } else if (shared.kind === 'score') {
    el.sharedTitle.textContent = `${who} has found`;
    el.sharedSum.textContent = `${shared.found} / ${shared.total}`;
    const all = shared.sums > shared.found ? `, with ${shared.sums} sums in all` : '';
    el.sharedNote.textContent = `That is ${shared.found} of the numbers from 0 to ${shared.total - 1}, each made with exactly four 4s${all}. Your page is underneath.`;
  } else {
    el.sharedTitle.textContent = `${who} made ${shared.n} like this`;
    el.sharedSum.innerHTML = `<span class="shared-n">${shared.n} = </span><span class="expr">${sumHTML(shared.text)}</span>`;
    const line = state.lines[shared.n];
    const have = Boolean(line && line.ways.some((way) => way.text === shared.text));
    const blocked = shared.uses.filter((id) => !state.rules[id]);
    el.sharedKeep.disabled = have;
    if (have) {
      el.sharedNote.textContent = 'You already have this one on your page.';
    } else if (blocked.length) {
      el.sharedNote.textContent = `It uses ${listOf(blocked.map((id) => INGREDIENTS[id]))}, which your house rules don’t allow. It will be crossed out on your page until you switch that on.`;
    }
  }
  el.shared.showModal();
}

function keepShared() {
  if (!arrived || arrived.kind !== 'sum') return;
  const { n, text: sum, uses } = arrived;
  const grew = n > state.max;
  if (grew) state.max = pageFor(n);
  const line = state.lines[n] || { ways: [], shown: null };
  if (!line.ways.some((way) => way.text === sum)) line.ways.push({ text: sum, uses });
  line.shown = null;
  state.lines[n] = line;
  persist();
  el.shared.close();
  if (grew) {
    renderLines();
    refreshReach();
  }
  updateLine(n, sum);
  renderDesk();
  const button = lineButton(n);
  if (button) button.scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' });
}

// ---------- wiring ----------

const TYPED = {
  4: '4',
  '.': '.',
  '+': '+',
  '-': '−',
  '−': '−',
  '*': '×',
  x: '×',
  X: '×',
  '×': '×',
  '/': '÷',
  '÷': '÷',
  '^': '^',
  '!': '!',
  '%': '%',
  '(': '(',
  ')': ')',
  '[': '(',
  ']': ')',
  s: '√',
  S: '√',
  r: '√',
  R: '√',
  '√': '√',
  g: 'Γ',
  G: 'Γ',
  Γ: 'Γ',
  l: 'L',
  L: 'L',
};

/**
 * Put the keyboard on the writing line. Without this, typing a sum after
 * clicking a line or a button would leave that button focused, and Enter would
 * press it again instead of writing the sum down.
 */
function focusEditor() {
  if (document.activeElement !== el.editor) el.editor.focus({ preventScroll: true });
}

function onKeydown(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const { key } = event;
  if (key !== 'Tab' && key !== 'Shift') hideKeyNote(); // typing puts a key's note away
  const control = event.target.closest ? event.target.closest('button, a, input, select, textarea') : null;
  if (control && (key === 'Enter' || key === ' ')) return;
  const writing = !control || control === el.editor;

  if (key in TYPED) {
    insert(TYPED[key]);
    focusEditor();
  } else if (key === '~' || key === '_') {
    insertRepeat();
    focusEditor();
  } else if (/^[0-9]$/.test(key)) {
    note = { text: `Only 4s are allowed, and that’s a ${key}.`, tone: 'warn' };
    renderDesk();
  } else if (key === 'Enter') commit();
  else if (key === 'Backspace') {
    backspace();
    focusEditor();
  } else if (key === 'Delete') deleteForward();
  else if (key === 'Escape') {
    if (text) clearSum();
    else if (target !== null) setTarget(null);
    else return;
  } else if (writing && key === 'ArrowLeft') moveCaret(caret - 1);
  else if (writing && key === 'ArrowRight') moveCaret(caret + 1);
  else if (document.activeElement === el.editor && key === 'Home') moveCaret(0);
  else if (document.activeElement === el.editor && key === 'End') moveCaret(text.length);
  else return;
  event.preventDefault();
}

function onPaste(event) {
  if (document.querySelector('dialog[open]')) return;
  const pasted = event.clipboardData ? event.clipboardData.getData('text') : '';
  if (!pasted) return;
  event.preventDefault();
  insert([...normalize(pasted)].filter((ch) => ALPHABET.includes(ch)).join(''));
  focusEditor();
}

function onEditorPointer(event) {
  const ch = event.target.closest('.ch');
  if (ch) {
    const box = ch.getBoundingClientRect();
    const i = Number(ch.dataset.i);
    moveCaret(event.clientX < box.left + box.width / 2 ? i : i + 1);
  } else {
    const first = el.editor.querySelector('.ch');
    moveCaret(first && event.clientX < first.getBoundingClientRect().left ? 0 : text.length);
  }
}

// Offline play. To switch it off, see "Offline" in the README: this line is half of it.
const OFFLINE = true;

/**
 * Hand the game's files to a worker (sw.js) that keeps a copy for when there
 * is no signal. On your own computer it only starts at /?offline, because a
 * worker outlives the server and would answer for whatever runs on that port next.
 */
function keepForOffline() {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker) return;
  if (!OFFLINE) {
    forgetOffline();
    return;
  }
  if (onOwnComputer() && !new URLSearchParams(window.location.search).has('offline')) return;
  const register = () => navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/**
 * Offline play has been switched off: remove the worker an earlier release
 * left in this browser, and its copy. The worker that replaces it (see
 * tools/sw-retire.js) does the same, but only once the old one steps aside,
 * which a browser can put off for minutes. This doesn't wait for that.
 */
function forgetOffline() {
  const here = new URL('./', window.location.href).href;
  navigator.serviceWorker
    .getRegistrations()
    .then((all) => all.filter((one) => one.scope === here).forEach((one) => one.unregister()))
    .catch(() => {});
  if ('caches' in window) {
    window.caches
      .keys()
      .then((names) => names.filter((name) => name.startsWith('four-fours-')).forEach((name) => window.caches.delete(name)))
      .catch(() => {});
  }
}

function start() {
  el.date.textContent = new Date().toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  renderRules();
  renderKeys();
  renderLines();
  renderDesk();

  // Pick up another tab's changes as they happen, when this tab comes back
  // into view, and in any case before anything the player does here.
  window.addEventListener('storage', adoptSavedPage);
  window.addEventListener('pageshow', adoptSavedPage);
  window.addEventListener('focus', adoptSavedPage);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) adoptSavedPage();
  });
  for (const kind of ['pointerdown', 'keydown', 'change', 'paste']) {
    window.addEventListener(kind, adoptSavedPage, true);
  }

  document.addEventListener('keydown', onKeydown);
  document.addEventListener('paste', onPaste);
  el.editor.addEventListener('pointerdown', onEditorPointer);

  el.lines.addEventListener('click', (event) => {
    const button = event.target.closest('.line');
    if (!button) return;
    const n = Number(button.dataset.n);
    setTarget(n === target ? null : n);
  });
  el.more.addEventListener('click', () => {
    const first = state.max + 1;
    state.max = Math.min(LAST_LINE, state.max + PAGE_STEP);
    persist();
    renderLines();
    renderDesk();
    refreshReach();
    const button = lineButton(first);
    if (button) button.focus();
  });

  // Keys must not take focus, or Enter would press the key again instead of writing the sum down.
  el.keys.addEventListener('mousedown', (event) => event.preventDefault());
  wireKeyNotes();
  el.keys.addEventListener('click', (event) => {
    const key = event.target.closest('[data-key]');
    if (!key) return;
    if (skipClick && event.detail > 0) {
      skipClick = false; // this press was held to read the note
      return;
    }
    if (isOff(key)) {
      showKeyNote(key, 'tap', NOTE_STAYS_MS); // it does nothing, so say why
      return;
    }
    pressKey(key.dataset.key);
    // A tap or click (not Enter on a key someone tabbed to) hands the keyboard to the writing line.
    if (event.detail > 0) focusEditor();
  });
  el.clear.addEventListener('click', clearSum);
  el.commit.addEventListener('click', commit);
  el.hint.addEventListener('click', giveHint);
  el.stopSeeking.addEventListener('click', () => setTarget(null));
  el.ways.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (remove) removeWay(Number(remove.dataset.remove));
    const share = event.target.closest('[data-share]');
    if (share && target !== null && state.lines[target]) {
      const way = state.lines[target].ways[Number(share.dataset.share)];
      if (way) openShare({ kind: 'sum', n: target, text: way.text });
    }
  });

  el.shareLast.addEventListener('click', () => {
    if (note && note.share) openShare(note.share);
  });
  el.shareScore.addEventListener('click', () => openShare({ kind: 'score' }));
  el.shareName.addEventListener('input', renderShare);
  el.shareCopyLink.addEventListener('click', () => sharing && copy(sharing.link, 'Link copied.'));
  el.shareCopyText.addEventListener('click', () => {
    if (sharing) copy(`${sharing.message}\n${sharing.link}`, 'Text copied.');
  });
  el.shareSend.addEventListener('click', sendShare);
  el.shareLink.addEventListener('focus', () => el.shareLink.select());
  el.openHowto.addEventListener('click', openHowto);
  el.nudgeHowto.addEventListener('click', openHowto);
  for (const sheet of [el.share, el.shared, el.howto]) {
    sheet.addEventListener('click', (event) => {
      if (event.target === sheet) sheet.close(); // a click on the backdrop
    });
  }
  el.sharedKeep.addEventListener('click', keepShared);
  el.sharedClose.addEventListener('click', () => el.shared.close());

  el.savePage.addEventListener('click', savePageToFile);
  el.loadPage.addEventListener('click', () => el.loadFile.click());
  el.loadFile.addEventListener('change', () => {
    const [file] = el.loadFile.files;
    if (file) loadPageFromFile(file);
    el.loadFile.value = ''; // so the same file can be chosen again
  });

  el.openRules.addEventListener('click', () => {
    el.freshConfirm.hidden = true;
    el.fresh.hidden = false;
    el.backupStatus.textContent = '';
    el.rules.showModal();
    refreshReach();
  });
  el.rules.addEventListener('click', (event) => {
    if (event.target === el.rules) el.rules.close(); // a click on the backdrop
  });
  el.rules.addEventListener('change', (event) => {
    const box = event.target.closest('[data-rule]');
    if (!box) return;
    state.rules[box.dataset.rule] = box.checked;
    rulesChanged();
  });
  el.presets.addEventListener('click', (event) => {
    const button = event.target.closest('[data-preset]');
    if (button) usePreset(button.dataset.preset);
  });
  el.fresh.addEventListener('click', () => {
    el.fresh.hidden = true;
    el.freshConfirm.hidden = false;
    el.freshNo.focus();
  });
  el.freshNo.addEventListener('click', () => {
    el.freshConfirm.hidden = true;
    el.fresh.hidden = false;
    el.fresh.focus();
  });
  el.freshYes.addEventListener('click', freshPage);

  // On a phone the desk is pinned to the bottom; the page needs to know its height.
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--desk-height', `${el.desk.offsetHeight}px`);
    }).observe(el.desk);
  }

  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    el.editor.focus({ preventScroll: true });
  }

  // Warm the solver up so the first hint is instant.
  answersFor(state.rules, state.max);

  keepForOffline();

  // Someone may have arrived on a shared link. Show it, then tidy the address
  // so that reloading the page doesn't show it again.
  const shared = readShared(window.location.search);
  if (shared) {
    window.history.replaceState(null, '', window.location.pathname);
    showShared(shared);
  }
}

start();
