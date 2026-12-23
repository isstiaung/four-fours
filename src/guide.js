// What every key on the keypad does: a name, a sentence and an example.
// The note above a held key and the How to play sheet are both written from this.
//
// `keys`      the keypad keys the entry covers
// `rules`     the house rules that switch the keys on; none means always on
// `examples`  each a sum, what it makes, and a few words; an example with a
//             `rule` is left out when that rule is switched off

export const KEY_GUIDE = [
  {
    keys: ['4'],
    name: 'Four',
    does: 'The only number you can write. Every sum uses exactly four of them.',
    examples: [{ rule: 'concat', text: '44', says: 'two 4s side by side make forty-four' }],
  },
  {
    keys: ['.'],
    rules: ['decimal'],
    name: 'Decimal point',
    does: 'A point in front of a 4 makes four tenths.',
    examples: [{ text: '4÷.4', makes: '10' }],
  },
  {
    keys: ['…'],
    rules: ['repeating'],
    name: 'Repeating decimal',
    does: 'Point four, with the 4 going on for ever: .444… That is four ninths.',
    examples: [{ text: '4÷.4…', makes: '9' }],
  },
  {
    keys: ['(', ')'],
    name: 'Brackets',
    does: 'Whatever is inside brackets gets worked out first.',
    examples: [{ text: '(4+4)×4', makes: '32' }],
  },
  {
    keys: ['+'],
    name: 'Plus',
    does: 'Adds two numbers.',
    examples: [{ text: '4+4', makes: '8' }],
  },
  {
    keys: ['−'],
    name: 'Minus',
    does: 'Takes one number from another.',
    examples: [{ text: '4−4', makes: '0' }],
  },
  {
    keys: ['×'],
    name: 'Times',
    does: 'Multiplies two numbers.',
    examples: [{ text: '4×4', makes: '16' }],
  },
  {
    keys: ['÷'],
    name: 'Divide',
    does: 'Shares one number out by another.',
    examples: [{ text: '4÷4', makes: '1' }],
  },
  {
    keys: ['^'],
    rules: ['power'],
    name: 'Power',
    does: 'Multiplies a number by itself. The small raised number says how many go in.',
    examples: [{ text: '4^4', makes: '256', says: '4 × 4 × 4 × 4' }],
  },
  {
    keys: ['√'],
    rules: ['sqrt'],
    name: 'Square root',
    does: 'The number that, times itself, makes this one.',
    examples: [{ text: '√4', makes: '2', says: 'because 2 × 2 = 4' }],
  },
  {
    keys: ['!'],
    rules: ['factorial', 'double', 'subfactorial'],
    name: 'Factorial',
    does: 'Goes after a number, twice after it, or in front of it.',
    examples: [
      { rule: 'factorial', text: '4!', makes: '24', says: 'factorial: 4 × 3 × 2 × 1' },
      { rule: 'double', text: '4!!', makes: '8', says: 'double factorial: 4 × 2' },
      {
        rule: 'subfactorial',
        text: '!4',
        makes: '9',
        says: 'subfactorial',
        more: 'the ways to hand four hats back so that nobody gets their own',
      },
    ],
  },
  {
    keys: ['%'],
    rules: ['percent'],
    name: 'Percent',
    does: 'Hundredths. 4% is 4 ÷ 100, which is .04.',
    examples: [{ text: '4÷4%', makes: '100' }],
  },
  {
    keys: ['Γ'],
    rules: ['gamma'],
    name: 'Gamma',
    does: 'The factorial of one less than the number in the brackets.',
    examples: [{ text: 'Γ(4)', makes: '6', says: 'the same as 3!, which is 3 × 2 × 1' }],
  },
  {
    keys: ['L'],
    rules: ['log'],
    name: 'Log',
    does: 'How many of the small number multiply together to make the one in brackets.',
    examples: [{ text: 'L4(4×4)', makes: '2', says: 'two 4s multiply to make 16' }],
    off: 'Switched off. Logs need Dirac mode, in House rules.',
  },
  {
    keys: ['back'],
    name: 'Rub out',
    does: 'Rubs out whatever is just before the cursor.',
    examples: [],
  },
  {
    keys: ['left', 'right'],
    name: 'Move along',
    does: 'Moves the cursor back or forward, so you can change the middle of a sum.',
    examples: [],
  },
];

const SWITCHED_OFF = 'Switched off in House rules.';

export function guideFor(key) {
  return KEY_GUIDE.find((entry) => entry.keys.includes(key)) || null;
}

/**
 * An entry as it stands under a set of house rules.
 * @returns {{ entry: object, off: string | null, examples: object[] }}
 *   `off` says why the keys do nothing, or is null when they work
 */
export function guideUnder(entry, rules) {
  const isOff = Boolean(entry.rules) && entry.rules.every((id) => !rules[id]);
  return {
    entry,
    off: isOff ? entry.off || SWITCHED_OFF : null,
    examples: isOff ? entry.examples : entry.examples.filter((eg) => !eg.rule || rules[eg.rule]),
  };
}
