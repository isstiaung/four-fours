import test from 'node:test';
import assert from 'node:assert/strict';

import { freshState, cleanPage, exportPage, mergePage, readLine, tally } from '../src/store.js';
import { check } from '../src/evaluate.js';

const way = (text) => ({ text, uses: check(text).used });
const pageWith = (lines) => ({ ...freshState(), lines });

test('a page saved to a file loads back the same on an empty page', () => {
  const mine = pageWith({
    16: { ways: [way('4+4+4+4'), way('4×4+4−4')], shown: null },
    73: { ways: [], shown: way('!4+4×4×4') },
    256: { ways: [way('4^4+4−4')], shown: null },
  });
  mine.max = 300;
  mine.rules.sqrt = false;
  mine.rules.log = true;

  const file = JSON.parse(JSON.stringify(exportPage(mine)));
  const fresh = freshState();
  assert.deepEqual(mergePage(fresh, file), { added: 3, already: 0 });
  assert.deepEqual(fresh.lines, mine.lines);
  assert.equal(fresh.max, 300);
  assert.deepEqual(fresh.rules, mine.rules);
  assert.equal(readLine(fresh, 73).kind, 'shown');
});

test('loading adds to a page and never removes from it', () => {
  const mine = pageWith({
    16: { ways: [way('4+4+4+4')], shown: null },
    17: { ways: [way('4×4+4÷4')], shown: null },
    73: { ways: [], shown: way('!4+4×4×4') },
  });
  mine.rules.percent = false;
  const theirs = pageWith({
    16: { ways: [way('4+4+4+4'), way('√(4×4×4×4)')], shown: null },
    73: { ways: [way('√√√(4^4!)+4÷.4…')], shown: null },
    0: { ways: [], shown: way('44−44') },
  });
  theirs.rules.sqrt = false;

  assert.deepEqual(mergePage(mine, exportPage(theirs)), { added: 2, already: 1 });
  assert.deepEqual(mine.lines[16].ways.map((w) => w.text), ['4+4+4+4', '√(4×4×4×4)']);
  assert.equal(mine.lines[17].ways.length, 1);
  assert.equal(mine.lines[73].shown, null, 'a real answer replaces a pencilled one');
  assert.equal(mine.lines[0].shown.text, '44−44');
  assert.equal(mine.rules.percent, false, 'my own house rules stay');
  assert.equal(mine.rules.sqrt, true);
  assert.equal(tally(mine).found, 3);
});

test('a file that is not a page is refused, and bad sums inside one are dropped', () => {
  const mine = freshState();
  for (const junk of [null, 42, 'page', [], {}, { app: 'something-else', lines: {} }, { app: 'four-fours', lines: 7 }]) {
    assert.equal(mergePage(mine, junk), null);
  }
  const tampered = {
    app: 'four-fours',
    lines: {
      16: { ways: [{ text: '4+4+4+4' }, { text: '4+4+4' }, { text: '<img onerror=x>' }, { text: '4×4+4−4' }] },
      17: { ways: [{ text: '4+4+4+4' }] },
      99999: { ways: [{ text: '4+4+4+4' }] },
    },
  };
  assert.deepEqual(mergePage(mine, tampered), { added: 2, already: 0 });
  assert.deepEqual(Object.keys(mine.lines), ['16']);
});

test('whatever the browser saved is cleaned the same way', () => {
  assert.equal(cleanPage(null), null);
  const page = cleanPage({ max: 250, lines: { 256: { ways: [{ text: '4^4+4-4' }] } }, rules: { sqrt: false } });
  assert.equal(page.max, 300);
  assert.equal(page.lines[256].ways[0].text, '4^4+4−4');
  assert.equal(page.rules.sqrt, false);
  assert.equal(page.rules.factorial, true);
});

test('a pencilled way survives beside sums that break the house rules', () => {
  const page = cleanPage({
    lines: {
      2: { ways: [{ text: '4÷4+4÷4' }], shown: { text: '(4+4)÷√(4×4)' } },
      3: { ways: [{ text: '(4+4+4)÷4' }], shown: { text: '(4+4+4)÷4' } },
    },
  });
  assert.equal(page.lines[2].shown.text, '(4+4)÷√(4×4)');
  assert.equal(page.lines[3].shown, null, 'not when it is one of the player’s own');
});

test('odd keys, spaced-out sums and enormous sums in a saved page are dealt with', () => {
  const page = cleanPage({
    lines: {
      '16.0': { ways: [{ text: '4+4+4+4' }] },
      '1.6e1': { ways: [{ text: '4×4+4−4' }] },
      '': { ways: [{ text: '44−44' }] },
      16: { ways: [{ text: '4 + 4 + 4 + 4' }, { text: '('.repeat(200000) }] },
      720: { ways: [{ text: '((4+4+4)÷4)! !' }] },
      1: { ways: [{ text: 'L4 4+4−4' }, { text: '4^.4^44' }] },
    },
  });
  assert.deepEqual(Object.keys(page.lines), ['16']);
  assert.deepEqual(page.lines[16].ways.map((way) => way.text), ['4+4+4+4']);
});
