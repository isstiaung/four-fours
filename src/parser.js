// Turns what the player wrote into a tree.
//
// The canonical alphabet is one character per symbol:
//   4 . …   numbers (… marks a repeating last digit: .4… is .444…)
//   + − × ÷ ^
//   √ Γ     prefix functions
//   L       log: its base comes first, then its value: L4(4×4) is log base 4 of 16
//   !       factorial after a value, subfactorial before one
//   %       percent
//   ( )
//
// Grammar, loosest to tightest:
//   expr    := term (('+' | '−') term)*
//   term    := unary (('×' | '÷') unary | implicit)*     implicit: 4(4+4), 4√4
//   unary   := ('−' | '+') unary | power
//   power   := postfix ('^' unary)?                       right associative
//   postfix := prefix ('!' | '!!' | '%')*
//   prefix  := ('√' | 'Γ' | '!') prefix                   √ grabs only the next thing
//            | 'L' primary prefix                         log, base, value
//            | primary
//   primary := number | '(' expr ')'

export class ParseError extends Error {
  /** @param {string} message @param {'incomplete'|'invalid'} kind */
  constructor(message, kind = 'invalid') {
    super(message);
    this.name = 'ParseError';
    this.kind = kind;
  }
}

/** Convert anything typed or pasted into the canonical alphabet. */
export function normalize(text) {
  return String(text)
    .replace(/sqrt|root/gi, '√')
    .replace(/gamma/gi, 'Γ')
    .replace(/log/gi, 'L')
    .replace(/\*\*/g, '^')
    .replace(/\.\.\.|\u0305|~/g, '…')
    .replace(/[*x·✕]/gi, '×')
    .replace(/[/:]/g, '÷')
    .replace(/[-\u2010-\u2015]/g, '−')
    .replace(/[[{]/g, '(')
    .replace(/[\]}]/g, ')')
    .replace(/\s+/g, ''); // spaces never mean anything, so `! !` and `!!` can't differ
}

const VALUE_ENDERS = new Set(['num', ')', '!', '!!', '%']);

export function tokenize(text) {
  const src = normalize(text);
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ') {
      i += 1;
      continue;
    }
    if (/[0-9.…]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.…]/.test(src[j])) j += 1;
      tokens.push(numberToken(src.slice(i, j)));
      i = j;
      continue;
    }
    if (ch === '!') {
      const prev = tokens.length ? tokens[tokens.length - 1].type : null;
      if (VALUE_ENDERS.has(prev)) {
        if (src[i + 1] === '!') {
          tokens.push({ type: '!!' });
          i += 2;
        } else {
          tokens.push({ type: '!' });
          i += 1;
        }
      } else {
        tokens.push({ type: 'sub' });
        i += 1;
      }
      continue;
    }
    if ('+−×÷^√ΓL%()'.includes(ch)) {
      tokens.push({ type: ch });
      i += 1;
      continue;
    }
    throw new ParseError(`“${ch}” isn’t something this game uses.`);
  }
  return tokens;
}

function numberToken(text) {
  const other = text.match(/[0-35-9]/);
  if (other) {
    throw new ParseError(`Only 4s are allowed, and that’s a ${other[0]}.`);
  }
  if (/^\.?…?$/.test(text) || /\.$/.test(text) || /\.…$/.test(text)) {
    throw new ParseError('Put a 4 after the decimal point.', 'incomplete');
  }
  const match = text.match(/^(4*)(?:\.(4+)(…)?)?$/);
  if (!match) {
    if (text.includes('…') && !text.includes('.')) {
      throw new ParseError('Only a decimal can repeat, like .4…');
    }
    throw new ParseError(`${text} isn’t a number.`);
  }
  const [, int, frac = '', rep] = match;
  return {
    type: 'num',
    text,
    int,
    frac,
    repeating: Boolean(rep),
    fours: int.length + frac.length,
  };
}

const NAMES = {
  '+': '+',
  '−': '−',
  '×': '×',
  '÷': '÷',
  '^': '^',
  '√': '√',
  Γ: 'Γ',
  L: 'L',
  sub: '!',
  '!': '!',
  '!!': '!!',
  '%': '%',
  '(': '(',
  ')': ')',
};

/** A token in the canonical alphabet. */
function show(token) {
  return token.type === 'num' ? token.text : NAMES[token.type];
}

/** A token as it is named in a message to the player. */
function say(token) {
  return token.type === 'L' ? 'log' : show(token);
}

export function parse(text) {
  const tokens = tokenize(text);
  if (tokens.length === 0) throw new ParseError('Nothing written yet.', 'incomplete');
  let pos = 0;

  const peek = () => tokens[pos];
  const at = (type) => pos < tokens.length && tokens[pos].type === type;
  const next = () => tokens[pos++];

  function expr() {
    let left = term();
    while (at('+') || at('−')) {
      const op = next().type;
      left = { type: 'bin', op, a: left, b: term() };
    }
    return left;
  }

  function term() {
    let left = unary();
    for (;;) {
      if (at('×') || at('÷')) {
        const op = next().type;
        left = { type: 'bin', op, a: left, b: unary() };
      } else if (at('(') || at('√') || at('Γ') || at('L')) {
        left = { type: 'bin', op: '×', implicit: true, a: left, b: unary() };
      } else if (at('num') || at('sub')) {
        throw new ParseError(`Put a sign before ${say(peek())}.`);
      } else {
        return left;
      }
    }
  }

  function unary() {
    if (at('−')) {
      next();
      return { type: 'neg', a: unary() };
    }
    if (at('+')) {
      next();
      return unary();
    }
    return power();
  }

  function power() {
    const base = postfix();
    if (at('^')) {
      next();
      return { type: 'bin', op: '^', a: base, b: unary() };
    }
    return base;
  }

  function postfix() {
    let node = prefix();
    while (at('!') || at('!!') || at('%')) {
      node = { type: 'post', op: next().type, a: node };
    }
    return node;
  }

  function prefix() {
    if (at('√') || at('Γ') || at('sub')) {
      const op = next().type;
      return { type: 'pre', op, a: prefix() };
    }
    if (at('L')) {
      next();
      const hint = 'A log needs its base and then a value, like log4(4×4).';
      if (!peek()) throw new ParseError(hint, 'incomplete');
      if (!at('num') && !at('(')) throw new ParseError(hint);
      const base = primary();
      if (!peek()) throw new ParseError(hint, 'incomplete');
      return { type: 'log', base, a: prefix() };
    }
    return primary();
  }

  function primary() {
    const token = peek();
    if (!token) {
      const last = tokens[pos - 1];
      throw new ParseError(`Something is missing after ${say(last)}.`, 'incomplete');
    }
    if (token.type === 'num') {
      next();
      return {
        type: 'num',
        text: token.text,
        int: token.int,
        frac: token.frac,
        repeating: token.repeating,
        fours: token.fours,
      };
    }
    if (token.type === '(') {
      next();
      if (at(')')) throw new ParseError('Those brackets are empty.');
      const inner = expr();
      if (!at(')')) {
        if (pos >= tokens.length) throw new ParseError('Close the bracket.', 'incomplete');
        throw new ParseError(`Expected ) before ${say(peek())}.`);
      }
      next();
      return { type: 'group', a: inner };
    }
    if (token.type === ')') {
      throw new ParseError(pos === 0 ? 'That ) has no ( before it.' : `Something is missing before ).`);
    }
    throw new ParseError(
      pos === 0 ? `A sum can’t start with ${say(token)}.` : `${say(token)} is in an odd place.`,
    );
  }

  const tree = expr();
  if (pos < tokens.length) {
    const extra = peek();
    if (extra.type === ')') throw new ParseError('That ) has no ( before it.');
    throw new ParseError(`${say(extra)} is in an odd place.`);
  }
  return tree;
}

/** The canonical one-character-per-symbol string for some input. */
export function canonical(text) {
  return tokenize(text)
    .map(show)
    .join('');
}
