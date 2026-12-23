import test from 'node:test';
import assert from 'node:assert/strict';

import { check } from '../src/evaluate.js';
import { canonical, normalize } from '../src/parser.js';
import { defaultRules } from '../src/rules.js';

const whole = (text) => {
  const result = check(text);
  assert.equal(result.state, 'value', `${text}: ${result.message}`);
  return result.integer;
};

test('the four basic operations', () => {
  assert.equal(whole('4+4+4+4'), 16);
  assert.equal(whole('4+4-4-4'), 0);
  assert.equal(whole('4*4+4/4'), 17);
  assert.equal(whole('(4+4)/(4+4)'), 1);
  assert.equal(whole('4×4−4÷4'), 15);
});

test('order of operations', () => {
  assert.equal(whole('4+4×4−4'), 16);
  assert.equal(whole('4−4−4−4'), -8);
  assert.equal(whole('4÷4÷4×4'), 1);
  assert.equal(whole('4^4÷4^4'), 1);
  assert.equal(whole('−4^(4÷4)+4'), 0);
  assert.equal(check('4^-(4÷4)').display, '0.25');
});

test('powers are right associative', () => {
  // 4^(4^(4−4)) = 4, not (4^4)^(4−4) = 1
  assert.equal(whole('4^4^(4-4)'), 4);
});

test('joined digits and decimals', () => {
  assert.equal(whole('44-4-4'), 36);
  assert.equal(whole('4/.4+4/.4'), 20);
  assert.equal(whole('44/.44'), 100);
  assert.equal(whole('(4.4+4)/.4'), 21);
  assert.equal(check('4.4').display, '4.4');
});

test('repeating decimals are exact', () => {
  assert.equal(whole('4/.4...'), 9);
  assert.equal(whole('4/.4…+4/.4…'), 18);
  assert.equal(whole('44/.44…'), 99);
  assert.equal(whole('(4.4…−.4…)×4'), 16);
  assert.match(check('.4…').display, /^about 0\.4444/);
});

test('square roots', () => {
  assert.equal(whole('sqrt(4)+sqrt(4)+sqrt(4)+sqrt(4)'), 8);
  assert.equal(whole('√4+√4+√4+√4'), 8);
  assert.equal(whole('√(4×4)+4+4'), 12);
  assert.equal(whole('√√(4×4)×4'), 8);
  assert.equal(whole('4×√.4…'), null); // 8/3
  // √ takes only the next thing: √4^4 is (√4)^4
  assert.equal(whole('√4^4'), 16);
  // and √4! is (√4)!
  assert.equal(whole('√4!'), 2);
});

test('irrational roots that come back to a whole number', () => {
  assert.equal(whole('√(4+4)×√(4+4)'), 8);
  assert.equal(check('√(4+4)').integer, null);
});

test('factorials of every kind', () => {
  assert.equal(whole('4!'), 24);
  assert.equal(whole('4!+4!+4!+4'), 76);
  assert.equal(whole('4!!'), 8); // double factorial, 4 × 2
  assert.equal(whole('(4!)!÷(4!)!'), 1);
  assert.equal(whole('!4'), 9); // subfactorial
  assert.equal(whole('4+!4'), 13);
  assert.equal(whole('!4+4×4×4'), 73);
  assert.equal(whole('(4-4)!'), 1);
  assert.equal(whole('Γ(4)'), 6);
  assert.equal(whole('gamma(4)+4'), 10);
});

test('percent', () => {
  assert.equal(whole('4/4%'), 100);
  assert.equal(whole('(4+4×4)÷4%'), 500);
});

test('implicit multiplication before brackets and roots', () => {
  assert.equal(whole('4(4+4)'), 32);
  assert.equal(whole('(4+4)(4+4)'), 64);
  assert.equal(whole('4√4'), 8);
});

test('counts the 4s and the operations used', () => {
  const result = check('44+√4+4!');
  assert.equal(result.fours, 4);
  assert.deepEqual([...result.used].sort(), ['concat', 'factorial', 'sqrt']);
  assert.equal(check('4+4').fours, 2);
  assert.equal(check('4.44…').fours, 3);
});

test('house rules block what they switch off', () => {
  const rules = { ...defaultRules(), sqrt: false, factorial: false };
  const result = check('√4+4!+4+4', rules);
  assert.deepEqual(result.blocked.sort(), ['factorial', 'sqrt']);
  assert.match(result.blockedMessage, /square root or factorial/);
  assert.deepEqual(check('4+4+4+4', rules).blocked, []);
});

test('tiny numbers are never mistaken for zero', () => {
  // about 1.2 × 10^−17: floating point would happily call 4 + this "4"
  const tiny = check('4×.4^44');
  assert.equal(tiny.state, 'value');
  assert.equal(tiny.integer, null);
  assert.equal(check('4+.4^44').integer, null);
});

test('numbers too large to check are refused, not guessed', () => {
  assert.equal(check('((4!)!)!').state, 'error');
  assert.equal(check('4^4^4^4').state, 'error');
  // 4^(4^4) is 155 digits long and still exact
  assert.equal(whole('4^4^4÷4^4^4'), 1);
});

test('unfinished sums are incomplete, not wrong', () => {
  for (const text of ['4+', '(4+4', '4×(', '√', '4.', '4^']) {
    assert.equal(check(text).state, 'incomplete', text);
  }
  assert.equal(check('').state, 'empty');
});

test('mistakes get an explanation', () => {
  assert.match(check('4+5').message, /Only 4s/);
  assert.match(check('4÷(4−4)').message, /divide by zero/);
  assert.match(check('√(4−44)').message, /square root/);
  assert.match(check('4.4!').message, /whole number/);
  assert.match(check('4)').message, /no \(/);
  assert.match(check('4!4').message, /sign/);
  assert.match(check('4+×4').message, /odd place/);
  assert.match(check('4…').message, /decimal/);
  assert.match(check('(4−4)^(4−4)').message, /0 to the power 0/);
  assert.match(check('4+a').message, /isn’t something/);
});

test('typed shortcuts become the canonical symbols', () => {
  assert.equal(normalize('4 * 4 - 4 / 4'), '4×4−4÷4');
  assert.equal(canonical('4 * 4 - 4 / 4'), '4×4−4÷4');
  assert.equal(canonical('sqrt(4) x 4!'), '√(4)×4!');
  assert.equal(canonical('.4... + !4'), '.4…+!4');
  assert.equal(canonical('4!! + 4**4'), '4!!+4^4');
  assert.equal(canonical(canonical('Γ(4)+!4+4!!')), 'Γ(4)+!4+4!!');
});

test('very large values are described rather than printed', () => {
  assert.match(check('(4!)!').display, /^about 6\.20 × 10\^23$/);
});

test('logarithms: the base comes first, then the value', () => {
  assert.equal(whole('log4(4×4)'), 2);
  assert.equal(whole('L4(4^44)'), 44);
  assert.equal(check('L4(√4)').display, '0.5');
  assert.equal(check('log4(44)').integer, null);
  assert.equal(canonical('log4(4) + LOG(4+4)(4)'), 'L4(4)+L(4+4)(4)');
  assert.deepEqual(check('L4(4)+4+4').used, ['log']);
});

test('Dirac’s trick: n square roots make n, exactly', () => {
  const dirac = (n) => `L(√4÷4)(L4(${'√'.repeat(n)}4))`;
  for (const n of [1, 2, 3, 7, 30, 100, 1000]) {
    const result = check(dirac(n));
    assert.equal(result.integer, n);
    assert.equal(result.fours, 4);
    assert.equal(result.kind, 'whole', `${n} roots should be worked out exactly`);
  }
});

test('logs that make no sense are explained', () => {
  assert.match(check('L4(4−4)').message, /above 0/);
  assert.match(check('L(4÷4)(4)').message, /not 1/);
  assert.equal(check('L4').state, 'incomplete');
  assert.match(check('L+4').message, /base/);
});

test('a tiny fraction with an enormous denominator is still not zero', () => {
  const result = check('4^−(4^4)×4+4');
  assert.equal(result.state, 'value');
  assert.equal(result.integer, null);
});

test('logs are blocked until Dirac mode is on', () => {
  const off = check('L4(4×4)+4−4', defaultRules());
  assert.deepEqual(off.blocked, ['log']);
  assert.match(off.blockedMessage, /Dirac mode/);
  assert.deepEqual(check('L4(4×4)+4−4', { ...defaultRules(), log: true }).blocked, []);
});

test('a near miss is never rounded to a whole number', () => {
  // each of these is within a hair of a whole number, and is not one
  const nearly = {
    '4^.4^44': 'irrational', // 1.000000000000000004…
    '√(4+.4^44)': 'irrational',
    [`44+4+${'√'.repeat(31)}4`]: 'irrational', // enough roots on a 4 looks like 1
    [`${'√'.repeat(60)}4+4+4+4`]: 'irrational',
    '4%^4^4.4': 'unchecked', // underflows to 0 in floating point
    'L4(4+.4%^4!)': 'unchecked',
    '4^L4(4!+4%%%%%%%%%)': 'unchecked',
    '.4^.4^44+4': 'irrational',
  };
  for (const [sum, kind] of Object.entries(nearly)) {
    const result = check(sum);
    assert.equal(result.state, 'value', sum);
    assert.equal(result.integer, null, sum);
    assert.equal(result.kind, kind, sum);
  }
});

test('roots that come back to a whole number are followed exactly', () => {
  const sums = {
    '√(4+4)×√(4+4)−4−4': 0,
    '(√(4+4))^√4+4+4': null, // five 4s, but still exact
    '(√(4!)+√4)×(√(4!)−√4)': 20, // difference of two squares
    '(√(4!)+4)×(√(4!)−4)': 8,
    '(√(4!)+4)÷(√(4!)+4)': 1,
    '(√(4+4)^√4)!!+4': 388,
    '(4^.4)^(4÷.4)': 256,
    '(−√(4!))^4÷4!': 24,
    '(4÷4)^√(4!)+4': null,
    '(4−4)×√(4!)×4': 0,
  };
  for (const [sum, n] of Object.entries(sums)) {
    const result = check(sum);
    assert.equal(result.kind, 'whole', sum);
    if (n !== null) assert.equal(result.integer, n, sum);
  }
  assert.equal(check('√(4+4)+4').kind, 'irrational');
  assert.equal(check('4.4+4').kind, 'fraction');
  assert.equal(check('44^44').kind, 'whole'); // whole, but too big to be a line
  assert.equal(check('44^44').integer, null);
});

test('a log is exact when it is a fraction and unchecked when it is not', () => {
  assert.equal(check('L(√4)(4^4)+4').integer, 12);
  assert.equal(check('L(4^4)(4)').display, '0.25');
  assert.equal(check('L(.4…)(.4…)+4+4').integer, 9);
  assert.equal(check('L4(4!)×L(4!)(4)').kind, 'unchecked'); // really 1, but not provable here
  assert.equal(check('(4−4)×L4(4!)').integer, 0);
});

test('awkward sums are answered quickly', () => {
  const slow = ['L4(4+.4%^44)'.repeat(16), `${'√'.repeat(180)}4`, '(.4…^.4…)^(.4…^.4…)^.4…', '4!!^.4^4!!^.4'];
  for (const sum of slow) {
    const started = performance.now();
    check(sum);
    assert.ok(performance.now() - started < 250, `${sum.slice(0, 30)} took too long`);
  }
});

test('spaces never change what a sum means', () => {
  // these used to be read one way and stored another
  assert.equal(check('((4+4+4)÷4)! !').integer, 3); // a double factorial, not 720
  assert.equal(check('((4+4+4)÷4)! !').canonical, '((4+4+4)÷4)!!');
  assert.equal(check('L4 4+4−4').state, 'error'); // L44 with nothing to take the log of
  for (const sum of ['4 + 4 × 4 − 4', ' 44 ÷ .4 4 ', '4 ! + 4 !! − √ 4 × 4']) {
    const result = check(sum);
    assert.equal(check(result.canonical).integer, result.integer, sum);
  }
});
