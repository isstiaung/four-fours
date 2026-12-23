import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { KEY_GUIDE, guideFor, guideUnder } from '../src/guide.js';
import { check } from '../src/evaluate.js';
import { RULE_IDS, defaultRules } from '../src/rules.js';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const keypad = page.slice(page.indexOf('id="keys"'), page.indexOf('id="commit"'));
const keys = [...keypad.matchAll(/<button[^>]*data-key="([^"]+)"([^>]*)>/g)].map((m) => ({
  key: m[1],
  rules: (m[2].match(/data-rule="([^"]+)"/) || [null, ''])[1].split(' ').filter(Boolean),
}));

test('every key on the keypad has a note, and every note has a key', () => {
  assert.equal(keys.length, 18);
  for (const { key } of keys) assert.ok(guideFor(key), `no note for the ${key} key`);
  const onPage = new Set(keys.map((k) => k.key));
  for (const entry of KEY_GUIDE) {
    for (const key of entry.keys) assert.ok(onPage.has(key), `a note for ${key}, which is not a key`);
  }
  const covered = KEY_GUIDE.flatMap((entry) => entry.keys);
  assert.equal(new Set(covered).size, covered.length, 'a key has two notes');
});

test('a note is switched off by the same house rules as its key', () => {
  for (const { key, rules } of keys) {
    assert.deepEqual(guideFor(key).rules || [], rules, `the ${key} key`);
  }
  for (const entry of KEY_GUIDE) {
    for (const id of entry.rules || []) assert.ok(RULE_IDS.includes(id), id);
  }
});

test('every example in the notes is true', () => {
  for (const entry of KEY_GUIDE) {
    for (const eg of entry.examples) {
      const result = check(eg.text);
      assert.equal(result.state, 'value', eg.text);
      if (eg.makes) {
        assert.equal(result.kind, 'whole', eg.text);
        assert.equal(result.display, eg.makes, eg.text);
      }
      // An example only needs the rules its own key needs, plus the one it is filed under.
      const allowed = new Set([...(entry.rules || []), eg.rule].filter(Boolean));
      if (entry.keys.includes('…')) allowed.add('decimal'); // a repeating decimal starts with a point
      for (const id of result.used) assert.ok(allowed.has(id), `${eg.text} also needs ${id}`);
      if (eg.rule) assert.ok(result.used.includes(eg.rule), `${eg.text} does not use ${eg.rule}`);
    }
  }
});

test('notes follow the house rules', () => {
  const rules = defaultRules();
  const log = guideUnder(guideFor('L'), rules);
  assert.match(log.off, /Dirac mode/);
  assert.equal(log.examples.length, 1, 'a switched-off key still shows what it would do');
  assert.equal(guideUnder(guideFor('L'), { ...rules, log: true }).off, null);

  const bang = guideFor('!');
  assert.equal(guideUnder(bang, rules).examples.length, 3);
  const onlyDouble = { ...rules, factorial: false, subfactorial: false };
  assert.deepEqual(guideUnder(bang, onlyDouble).examples.map((eg) => eg.text), ['4!!']);
  assert.equal(guideUnder(bang, onlyDouble).off, null);
  assert.match(guideUnder(bang, { ...onlyDouble, double: false }).off, /House rules/);

  assert.equal(guideUnder(guideFor('4'), rules).examples.length, 1);
  assert.equal(guideUnder(guideFor('4'), { ...rules, concat: false }).examples.length, 0);
  assert.equal(guideUnder(guideFor('+'), rules).off, null);
});
