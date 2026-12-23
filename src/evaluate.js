// Works out what a tree is worth, exactly.
//
// Values are exact fractions of BigInts wherever possible, so 4 × .4^44 is
// never mistaken for 0. A value only becomes approximate when it is truly
// irrational (√(4+4), say), and approximate values are kept on a short leash.
//
// A square root that doesn't come out even also remembers what it is exactly:
// surd { n, d, k } means (n/d)^(1/2^k). Logs use that, so a log of √√√4 is
// worked out exactly however many roots are stacked up.

import { parse, canonical, ParseError } from './parser.js';
import { ruleName } from './rules.js';

export class MathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MathError';
  }
}

const MAX_BITS = 20000; // largest exact number we are willing to carry
const MAX_FACTORIAL = 1000;
const APPROX_MIN = 1e-9;
const APPROX_MAX = 1e15;
const TOO_BIG = 'That gets too big to check.';

// ---------- exact fractions ----------

const abs = (a) => (a < 0n ? -a : a);

function gcd(a, b) {
  a = abs(a);
  b = abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

function bits(a) {
  return abs(a).toString(2).length;
}

function exact(n, d = 1n) {
  if (d === 0n) throw new MathError('You can’t divide by zero.');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  if (g > 1n) {
    n /= g;
    d /= g;
  }
  if (bits(n) > MAX_BITS || bits(d) > MAX_BITS) throw new MathError(TOO_BIG);
  return { exact: true, n, d };
}

function approx(x) {
  if (Number.isNaN(x)) throw new MathError('That doesn’t come to a number.');
  if (x !== 0 && (Math.abs(x) > APPROX_MAX || Math.abs(x) < APPROX_MIN)) {
    throw new MathError('That can’t be checked exactly.');
  }
  return { exact: false, x };
}

/** Floor of the k-th root of a non-negative BigInt. */
function iroot(a, k) {
  if (a < 2n) return a;
  const kb = BigInt(k);
  let x = 1n << BigInt(Math.ceil(bits(a) / k));
  for (;;) {
    const y = ((kb - 1n) * x + a / x ** (kb - 1n)) / kb;
    if (y >= x) return x;
    x = y;
  }
}

/** The exact k-th root of a non-negative BigInt, or null if it has none. */
function exactRoot(a, k) {
  const r = iroot(a, k);
  return r ** BigInt(k) === a ? r : null;
}

/** A BigInt as [m, e] with value ≈ m × 2^e, so even enormous ones fit in a float. */
function scaled(a) {
  const extra = bits(a) - 1000;
  return extra <= 0 ? [Number(a), 0] : [Number(a >> BigInt(extra)), extra];
}

export function toNumber(v) {
  if (!v.exact) return v.x;
  const [n, ne] = scaled(v.n);
  const [d, de] = scaled(v.d);
  return (n / d) * 2 ** (ne - de);
}

const isInteger = (v) => v.exact && v.d === 1n;

// ---------- operations ----------

function add(a, b) {
  if (a.exact && b.exact) return exact(a.n * b.d + b.n * a.d, a.d * b.d);
  return approx(toNumber(a) + toNumber(b));
}

function sub(a, b) {
  if (a.exact && b.exact) return exact(a.n * b.d - b.n * a.d, a.d * b.d);
  return approx(toNumber(a) - toNumber(b));
}

function mul(a, b) {
  if (a.exact && b.exact) return exact(a.n * b.n, a.d * b.d);
  return approx(toNumber(a) * toNumber(b));
}

function div(a, b) {
  if (b.exact ? b.n === 0n : b.x === 0) throw new MathError('You can’t divide by zero.');
  if (a.exact && b.exact) return exact(a.n * b.d, a.d * b.n);
  return approx(toNumber(a) / toNumber(b));
}

function neg(a) {
  return a.exact ? exact(-a.n, a.d) : approx(-a.x);
}

function intPow(base, e) {
  // base exact, e a BigInt
  if (e === 0n) {
    if (base.n === 0n) throw new MathError('0 to the power 0 isn’t defined.');
    return exact(1n);
  }
  if (base.n === 0n) {
    if (e < 0n) throw new MathError('You can’t divide by zero.');
    return exact(0n);
  }
  const size = abs(e);
  const trivial = abs(base.n) === 1n && base.d === 1n;
  if (!trivial && size * BigInt(Math.max(bits(base.n), bits(base.d)) - 1) > BigInt(MAX_BITS)) {
    throw new MathError(TOO_BIG);
  }
  const n = base.n ** size;
  const d = base.d ** size;
  return e > 0n ? exact(n, d) : exact(d, n);
}

function pow(a, b) {
  if (a.exact && b.exact) {
    if (b.d === 1n) return intPow(a, b.n);
    // A fractional power: exact when the root comes out even.
    if (a.n < 0n) throw new MathError('A negative number can’t take a fractional power here.');
    if (b.d <= 64n) {
      const k = Number(b.d);
      const rn = exactRoot(a.n, k);
      const rd = exactRoot(a.d, k);
      if (rn !== null && rd !== null) return intPow(exact(rn, rd), b.n);
    }
  }
  const x = toNumber(a);
  const y = toNumber(b);
  if (x < 0 && !Number.isInteger(y)) {
    throw new MathError('A negative number can’t take a fractional power here.');
  }
  if (x === 0 && y <= 0) {
    throw new MathError(y === 0 ? '0 to the power 0 isn’t defined.' : 'You can’t divide by zero.');
  }
  return approx(Math.pow(x, y));
}

function sqrt(a) {
  let surd = null;
  if (a.exact) {
    if (a.n < 0n) throw new MathError('A negative number has no square root here.');
    const rn = exactRoot(a.n, 2);
    const rd = exactRoot(a.d, 2);
    if (rn !== null && rd !== null) return exact(rn, rd);
    surd = { n: a.n, d: a.d, k: 1 };
  } else if (a.x < 0) {
    throw new MathError('A negative number has no square root here.');
  } else if (a.surd) {
    surd = { ...a.surd, k: a.surd.k + 1 };
  }
  const root = approx(Math.sqrt(toNumber(a)));
  if (surd) root.surd = surd;
  return root;
}

/** p/q with base^p = value^q, for two positive fractions, or null if there is none. */
function fractionLog(base, value) {
  if (value.n === value.d) return exact(0n);
  const estimate = Math.log(toNumber(value)) / Math.log(toNumber(base));
  if (!Number.isFinite(estimate)) return null;
  for (let q = 1; q <= 64; q += 1) {
    const p = Math.round(estimate * q);
    if (Math.abs(p) > 4096 || Math.abs(estimate * q - p) > 1e-9 * Math.max(1, Math.abs(p))) continue;
    try {
      const left = intPow(base, BigInt(p));
      const right = intPow(value, BigInt(q));
      if (left.n === right.n && left.d === right.d) return exact(BigInt(p), BigInt(q));
    } catch (error) {
      if (!(error instanceof MathError)) throw error;
    }
  }
  return null;
}

/** A value as (n/d)^(1/2^k), when it is known exactly. */
function asSurd(v) {
  if (v.exact) return { n: v.n, d: v.d, k: 0 };
  return v.surd || null;
}

function log(base, value) {
  const b = toNumber(base);
  const x = toNumber(value);
  if (!(b > 0) || b === 1) throw new MathError('The base of a log has to be above 0, and not 1.');
  if (!(x > 0)) throw new MathError('A log needs a value above 0.');
  const sb = asSurd(base);
  const sx = asSurd(value);
  if (sb && sx) {
    // base = B^(1/2^kb) and value = X^(1/2^kx), so the log is log_B(X) × 2^kb ÷ 2^kx.
    const inner = fractionLog(exact(sb.n, sb.d), exact(sx.n, sx.d));
    if (inner) return exact(inner.n * 2n ** BigInt(sb.k), inner.d * 2n ** BigInt(sx.k));
  }
  return approx(Math.log(x) / Math.log(b));
}

function wholeNumber(a, symbol) {
  if (!isInteger(a) || a.n < 0n) {
    throw new MathError(`${symbol} needs a whole number, and this is ${formatValue(a)}.`);
  }
  if (a.n > BigInt(MAX_FACTORIAL)) throw new MathError(TOO_BIG);
  return Number(a.n);
}

function factorial(a, symbol = '!') {
  const n = wholeNumber(a, symbol);
  let out = 1n;
  for (let i = 2n; i <= BigInt(n); i += 1n) out *= i;
  return exact(out);
}

function doubleFactorial(a) {
  const n = wholeNumber(a, '!!');
  let out = 1n;
  for (let i = BigInt(n); i > 1n; i -= 2n) out *= i;
  return exact(out);
}

function subfactorial(a) {
  const n = wholeNumber(a, 'The ! in front');
  // Derangements: !0 = 1, !1 = 0, !n = (n − 1)(!(n − 1) + !(n − 2))
  let prev = 1n;
  let cur = 0n;
  if (n === 0) return exact(1n);
  for (let i = 2n; i <= BigInt(n); i += 1n) [prev, cur] = [cur, (i - 1n) * (cur + prev)];
  return exact(cur);
}

function gamma(a) {
  if (!isInteger(a) || a.n < 1n) {
    throw new MathError(`Γ needs a whole number of 1 or more, and this is ${formatValue(a)}.`);
  }
  return factorial(exact(a.n - 1n), 'Γ');
}

function number(node) {
  const digits = node.int + node.frac;
  const scale = 10n ** BigInt(node.frac.length);
  const plain = exact(BigInt(digits || '0'), scale);
  if (!node.repeating) return plain;
  // The last digit repeats for ever: add (digit / 9) at that place.
  const last = BigInt(node.frac[node.frac.length - 1]);
  return add(plain, exact(last, 9n * scale));
}

// ---------- walking the tree ----------

/**
 * @returns {{ value: object, fours: number, used: Set<string> }}
 */
export function evaluate(tree) {
  const used = new Set();
  let fours = 0;

  function walk(node) {
    switch (node.type) {
      case 'num':
        fours += node.fours;
        if (node.fours > 1) used.add('concat');
        if (node.frac) used.add('decimal');
        if (node.repeating) used.add('repeating');
        return number(node);
      case 'group':
        return walk(node.a);
      case 'neg':
        return neg(walk(node.a));
      case 'log': {
        used.add('log');
        const base = walk(node.base);
        return log(base, walk(node.a));
      }
      case 'bin': {
        const a = walk(node.a);
        const b = walk(node.b);
        switch (node.op) {
          case '+':
            return add(a, b);
          case '−':
            return sub(a, b);
          case '×':
            return mul(a, b);
          case '÷':
            return div(a, b);
          default:
            used.add('power');
            return pow(a, b);
        }
      }
      case 'pre': {
        const a = walk(node.a);
        if (node.op === '√') {
          used.add('sqrt');
          return sqrt(a);
        }
        if (node.op === 'Γ') {
          used.add('gamma');
          return gamma(a);
        }
        used.add('subfactorial');
        return subfactorial(a);
      }
      case 'post': {
        const a = walk(node.a);
        if (node.op === '!') {
          used.add('factorial');
          return factorial(a);
        }
        if (node.op === '!!') {
          used.add('double');
          return doubleFactorial(a);
        }
        used.add('percent');
        return div(a, exact(100n));
      }
      default:
        throw new Error(`Unknown node ${node.type}`);
    }
  }

  const value = walk(tree);
  return { value, fours, used };
}

/** The whole number a value is, or null if it isn't one. */
export function asInteger(value) {
  if (value.exact) {
    if (value.d !== 1n) return null;
    return abs(value.n) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value.n) : null;
  }
  const nearest = Math.round(value.x);
  if (Math.abs(nearest) > 1e9) return null;
  const tolerance = 1e-9 * Math.max(1, Math.abs(nearest));
  return Math.abs(value.x - nearest) <= tolerance ? nearest : null;
}

/** A short readable form of a value, for "= 4.4". */
export function formatValue(value) {
  if (value.exact && value.d === 1n) {
    const text = abs(value.n).toString();
    const sign = value.n < 0n ? '−' : '';
    if (text.length <= 15) return sign + text;
    return `about ${sign}${text[0]}.${text.slice(1, 3)} × 10^${text.length - 1}`;
  }
  const whole = asInteger(value);
  if (whole !== null) return String(whole).replace('-', '−');
  const x = toNumber(value);
  if (!Number.isFinite(x)) return 'something enormous';
  const magnitude = Math.abs(x);
  let text;
  if (magnitude !== 0 && (magnitude < 1e-4 || magnitude >= 1e15)) {
    text = x.toExponential(2).replace(/e\+?(-?\d+)/, ' × 10^$1');
  } else {
    text = String(Number(x.toPrecision(7)));
  }
  text = text.replace(/-/g, '−');
  const terminates = value.exact && endsAfter(value.d, 6);
  return terminates ? text : `about ${text}`;
}

/** True when 1/d is a decimal with at most `places` digits. */
function endsAfter(d, places) {
  return 10n ** BigInt(places) % d === 0n;
}

// ---------- the one call the game makes ----------

/**
 * Check a written sum against the rules.
 *
 * state:
 *   'empty'       nothing written
 *   'incomplete'  not finished yet ("4+")
 *   'error'       can't be read or worked out
 *   'value'       worked out; see the other fields
 */
export function check(text, rules = null) {
  if (!String(text).trim()) return { state: 'empty', fours: 0 };

  let tree;
  try {
    tree = parse(text);
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    return {
      state: error.kind === 'incomplete' ? 'incomplete' : 'error',
      message: error.message,
      fours: countFours(text),
    };
  }

  let result;
  try {
    result = evaluate(tree);
  } catch (error) {
    if (!(error instanceof MathError)) throw error;
    return { state: 'error', message: error.message, fours: countFours(text), tree };
  }

  const used = [...result.used];
  const blocked = rules ? used.filter((id) => !rules[id]) : [];
  return {
    state: 'value',
    tree,
    canonical: canonical(text),
    value: result.value,
    display: formatValue(result.value),
    integer: asInteger(result.value),
    fours: result.fours,
    used,
    blocked,
    blockedMessage: blocked.length
      ? `Your house rules don’t allow ${listOf(blocked.map(ruleName))}.`
      : null,
  };
}

function countFours(text) {
  return (String(text).match(/4/g) || []).length;
}

function listOf(words) {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}
