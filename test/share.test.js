import test from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeSum,
  decodeSum,
  sumLink,
  scoreLink,
  readShared,
  plainSum,
  sumMessage,
  scoreMessage,
  cleanName,
} from '../src/share.js';
import { solve } from '../src/solver.js';
import { defaultRules } from '../src/rules.js';

const BASE = 'https://example.test/four-fours/';
const searchOf = (link) => new URL(link).search;

test('a sum survives the trip through a link', () => {
  const rules = { ...defaultRules(), log: true };
  for (const [n, text] of solve(rules, 300)) {
    assert.equal(decodeSum(encodeSum(text)), text);
    const shared = readShared(searchOf(sumLink(BASE, n, text, 'Asha')));
    assert.deepEqual({ kind: shared.kind, n: shared.n, text: shared.text, by: shared.by }, {
      kind: 'sum',
      n,
      text,
      by: 'Asha',
    });
  }
});

test('a link is letters, digits and dots only, so chat apps keep all of it', () => {
  const link = sumLink(BASE, 16, '(4+4)÷.4…−√4!×Γ(4)^4%', '');
  assert.match(new URL(link).searchParams.get('s'), /^[a-z0-9.]+$/);
  assert.equal(link, `${BASE}?n=16&s=o4p4qd.4rms4fxgo4qe4c`);
});

test('a sum that does not make its number is refused', () => {
  assert.deepEqual(readShared('?n=17&s=4p4p4p4'), { kind: 'bad' }); // that is 16
  assert.deepEqual(readShared('?n=1&s=4e.4e44'), { kind: 'bad' }); // 1.000000000000000004…, not 1
  assert.deepEqual(readShared(`?n=49&s=44p4p${'s'.repeat(31)}4`), { kind: 'bad' }); // 31 roots is not 1
  assert.deepEqual(readShared('?n=8&s=4p4'), { kind: 'bad' }); // only two 4s
  assert.deepEqual(readShared('?n=16&s=4p4p4p'), { kind: 'bad' }); // unfinished
  assert.deepEqual(readShared('?n=16&s=<script>'), { kind: 'bad' });
  assert.deepEqual(readShared('?n=16&s='), { kind: 'bad' });
  assert.deepEqual(readShared('?n=-4&s=4m4m4m4'), { kind: 'bad' });
  assert.deepEqual(readShared(`?n=16&s=${'4p'.repeat(200)}4`), { kind: 'bad' });
});

test('an ordinary visit shares nothing', () => {
  assert.equal(readShared(''), null);
  assert.equal(readShared('?utm_source=x'), null);
});

test('a score travels too, and has to add up', () => {
  const link = scoreLink(BASE, { found: 42, total: 101, sums: 67 }, 'Asha');
  assert.deepEqual(readShared(searchOf(link)), { kind: 'score', found: 42, total: 101, sums: 67, by: 'Asha' });
  assert.deepEqual(readShared('?found=120&of=101'), { kind: 'bad' });
  assert.deepEqual(readShared('?found=abc&of=101'), { kind: 'bad' });
  assert.deepEqual(readShared('?found=5&of=99999'), { kind: 'bad' });
});

test('names are trimmed, shortened and stripped of markup', () => {
  assert.equal(cleanName('  Asha   Rao  '), 'Asha Rao');
  assert.equal(cleanName('<b>Asha</b>'), 'bAsha/b');
  assert.equal(cleanName('x'.repeat(60)).length, 24);
  assert.equal(cleanName(null), '');
  assert.equal(readShared('?n=16&s=4p4p4p4&by=%3Cimg%3E').by, 'img');
  assert.equal(cleanName(`${'a'.repeat(23)}😀😀`), `${'a'.repeat(23)}😀`, 'an emoji is never cut in half');
  assert.equal(cleanName('\u202Eevil\u202C Asha\u200B'), 'evil Asha', 'no hidden reordering characters');
  assert.equal(cleanName('\ud83d lone'), 'lone');
});

test('the text version reads like a sum', () => {
  assert.equal(plainSum('4×4+4÷4'), '4 × 4 + 4 ÷ 4');
  assert.equal(plainSum('−4+(−4+4)×4'), '−4 + (−4 + 4) × 4');
  assert.equal(plainSum('L4(4×4)+4'), 'log_4(4 × 4) + 4');
  assert.equal(plainSum('4×−4+4^−4'), '4 × −4 + 4^−4');
  assert.equal(sumMessage(17, '4×4+4÷4', 'Asha'), '17 = 4 × 4 + 4 ÷ 4, using exactly four 4s. Found by Asha.');
  assert.equal(sumMessage(17, '4×4+4÷4', ''), '17 = 4 × 4 + 4 ÷ 4, using exactly four 4s.');
  assert.equal(
    scoreMessage({ found: 42, total: 101, sums: 67 }, ''),
    'I’ve found 42 of the 101 numbers from 0 to 100 using exactly four 4s, with 67 sums in all.',
  );
  assert.equal(
    scoreMessage({ found: 3, total: 101, sums: 3 }, 'Asha'),
    'Asha has found 3 of the 101 numbers from 0 to 100 using exactly four 4s.',
  );
});

test('a link built to be slow is answered quickly', () => {
  const code = 'l4o4p.4ce44q'.repeat(16); // sixteen logs that are each a hair off a whole number
  const started = performance.now();
  assert.deepEqual(readShared(`?n=1&s=${code}`), { kind: 'bad' });
  assert.ok(performance.now() - started < 250);
});
