// House rules: the operations a player may switch on or off.
// Plus, minus, times, divide and brackets are always allowed.
//
// Logs are different. With logs and square roots any whole number can be made
// (Paul Dirac's trick), so they are a mode of their own, off until asked for.

export const RULES = [
  { id: 'concat', name: 'Joining 4s', example: '44', note: 'two 4s side by side' },
  { id: 'decimal', name: 'Decimal point', example: '.4', note: 'four tenths' },
  { id: 'repeating', name: 'Repeating decimal', example: '.4…', note: '.444… which is 4/9' },
  { id: 'power', name: 'Powers', example: '4^4', note: '4 × 4 × 4 × 4 = 256' },
  { id: 'sqrt', name: 'Square root', example: '√4', note: '= 2' },
  { id: 'factorial', name: 'Factorial', example: '4!', note: '4 × 3 × 2 × 1 = 24' },
  { id: 'double', name: 'Double factorial', example: '4!!', note: '4 × 2 = 8' },
  { id: 'subfactorial', name: 'Subfactorial', example: '!4', note: '= 9' },
  { id: 'percent', name: 'Percent', example: '4%', note: '= .04' },
  { id: 'gamma', name: 'Gamma', example: 'Γ(4)', note: '3! = 6' },
  {
    id: 'log',
    name: 'Dirac mode',
    example: 'L4(4×4)',
    note: 'allows logs: log base 4 of 16 is 2',
    term: 'logs, which need Dirac mode switched on',
    mode: true,
  },
];

export const RULE_IDS = RULES.map((r) => r.id);

// Starting points, from the bare game to everything.
// They set the ordinary operations and leave Dirac mode as it is.
export const PRESETS = [
  { id: 'plain', name: 'Only + − × ÷', on: [] },
  { id: 'classic', name: 'The classic set', on: ['concat', 'decimal', 'sqrt', 'factorial'] },
  { id: 'all', name: 'Everything', on: RULE_IDS },
];

export function defaultRules() {
  return Object.fromEntries(RULES.map((rule) => [rule.id, !rule.mode]));
}

/** Fill in anything missing from a saved rules object. */
export function completeRules(saved) {
  const rules = defaultRules();
  if (saved && typeof saved === 'object') {
    for (const id of RULE_IDS) {
      if (typeof saved[id] === 'boolean') rules[id] = saved[id];
    }
  }
  return rules;
}

/** A short stable key for a rule set, used to cache solver results. */
export function rulesKey(rules) {
  return RULE_IDS.map((id) => (rules[id] ? '1' : '0')).join('');
}

export function ruleName(id) {
  const rule = RULES.find((r) => r.id === id);
  if (!rule) return id;
  return rule.term || rule.name.toLowerCase();
}
