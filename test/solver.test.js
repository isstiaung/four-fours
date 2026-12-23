import test from 'node:test';
import assert from 'node:assert/strict';

import { solve } from '../src/solver.js';
import { check } from '../src/evaluate.js';
import { defaultRules, RULE_IDS } from '../src/rules.js';

const only = (...ids) => Object.fromEntries(RULE_IDS.map((id) => [id, ids.includes(id)]));

function assertAllValid(answers, rules) {
  for (const [n, text] of answers) {
    const result = check(text, rules);
    assert.equal(result.state, 'value', `${n} = ${text}: ${result.message}`);
    assert.equal(result.integer, n, `${text} should be ${n}`);
    assert.equal(result.fours, 4, `${text} should use four 4s`);
    assert.deepEqual(result.blocked, [], `${text} breaks the rules`);
  }
}

test('with every operation allowed, 0 to 100 can all be made', () => {
  const rules = defaultRules();
  const answers = solve(rules, 100);
  for (let n = 0; n <= 100; n += 1) assert.ok(answers.has(n), `no way found for ${n}`);
  assertAllValid(answers, rules);
});

test('the classic operations with repeating decimals reach all of 0 to 100', () => {
  const rules = only('concat', 'decimal', 'repeating', 'power', 'sqrt', 'factorial');
  const answers = solve(rules, 100);
  assert.equal(answers.size, 101);
  assertAllValid(answers, rules);
});

test('without repeating decimals the famous five are out of reach', () => {
  const rules = only('concat', 'decimal', 'power', 'sqrt', 'factorial');
  const answers = solve(rules, 100);
  const missing = [];
  for (let n = 0; n <= 100; n += 1) if (!answers.has(n)) missing.push(n);
  assert.deepEqual(missing, [73, 77, 87, 93, 99]);
  assertAllValid(answers, rules);
});

test('with only + − × ÷ the answers use nothing else', () => {
  const rules = only();
  const answers = solve(rules, 100);
  assertAllValid(answers, rules);
  for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 15, 16, 17, 20, 24, 28, 32, 36, 48, 60, 64, 68, 80]) {
    assert.ok(answers.has(n), `expected ${n}`);
  }
  assert.ok(!answers.has(10));
  for (const text of answers.values()) assert.match(text, /^[4+−×÷()]+$/);
});

test('easy numbers get easy answers', () => {
  const answers = solve(defaultRules(), 100);
  assert.equal(answers.get(0), '44−44');
  assert.equal(answers.get(1), '44÷44');
  assert.equal(answers.get(100), '44÷.44');
});

test('the page can keep going past 100', () => {
  const rules = defaultRules();
  const answers = solve(rules, 300);
  assert.equal(answers.size, 301);
  assertAllValid(answers, rules);
});

test('logs and square roots alone reach everything: Dirac’s trick', () => {
  const rules = only('log', 'sqrt');
  const answers = solve(rules, 100);
  assert.equal(answers.size, 101);
  assertAllValid(answers, rules);
});

test('the search itself uses logs where nothing simpler will do', () => {
  // log base 4 of 4!! (which is 8) is 1.5, and 4 × (4!! + 1.5) = 38
  const rules = only('log', 'double');
  const answers = solve(rules, 100);
  assertAllValid(answers, rules);
  assert.equal(answers.get(38), '4×(4!!+L4(4!!))');
  assert.ok(!solve(only('double'), 100).has(38));
});

test('Dirac mode is off unless asked for, and hints then never use logs', () => {
  const rules = defaultRules();
  assert.equal(rules.log, false);
  for (const text of solve(rules, 100).values()) assert.ok(!text.includes('L'), text);
});
