// Works out what a tree is worth, exactly.
//
// Nothing is ever accepted as a whole number because it rounds to one. A value
// is one of two things:
//
//   exact      a sum of terms c × x^(1/m), with c and x fractions of BigInts
//              and m a whole number. A plain fraction is the term with m = 1.
//              Roots and fractional powers stay in this form, so √(4+4) × √(4+4)
//              is 8 and (√4! + 4) × (√4! − 4) is 8, exactly.
//   unchecked  a floating-point estimate, for anything this arithmetic can't
//              follow (most logs, a power with an irrational exponent). It is
//              shown to the player but never counted as a whole number.
//
// Terms are kept so that no two have a ratio that is a fraction. Roots like
// that are linearly independent over the fractions, so an exact value is a
// whole number only when it is a single plain fraction with denominator 1.
// That is how 4^.4^44 (1.000000000000000004…) is told apart from 1.

import { parse, canonical, ParseError } from './parser.js';
import { ruleName } from './rules.js';

export class MathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MathError';
  }
}

/**
 * Thrown inside the exact arithmetic when it has to give up; never escapes.
 * `irrational` is set when the value is known not to be a fraction, just too
 * unwieldy to carry.
 */
class GiveUp extends Error {
  constructor(irrational = false) {
    super('gave up');
    this.irrational = irrational;
  }
}

const MAX_BITS = 20000; // largest exact number we are willing to carry
const MAX_FACTORIAL = 1000;
const MAX_TERMS = 8;
const MAX_ROOT_BITS = 2048; // a root of anything longer is only estimated
const MAX_WHOLE_POWER = 64n; // (a + √b)^n is multiplied out up to here
const APPROX_MIN = 1e-9;
const APPROX_MAX = 1e15;
const TOO_BIG = 'That gets too big to check.';
const NO_ROOT = 'A negative number has no square root here.';
const NO_POWER = 'A negative number can’t take a fractional power here.';
const NO_DIVIDE = 'You can’t divide by zero.';

// ---------- whole numbers ----------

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
  if (a < 2n || k === 1) return a;
  if (bits(a) <= k) return null; // below 2^k, so its root would be below 2
  const r = iroot(a, k);
  return r ** BigInt(k) === a ? r : null;
}

let primeList = [2];
/** Every prime up to `limit`, smallest first. */
function primesUpTo(limit) {
  let last = primeList[primeList.length - 1];
  while (last < limit) {
    last += 1;
    if (primeList.every((p) => p * p > last || last % p !== 0)) primeList.push(last);
  }
  return primeList.filter((p) => p <= limit);
}

/** How many times the prime p divides a. */
function valuation(a, p) {
  if (p === 2n) return BigInt(bits(a & -a) - 1);
  let count = 0n;
  while (a % p === 0n) {
    a /= p;
    count += 1n;
  }
  return count;
}

// ---------- fractions ----------

/** A fraction in lowest terms with a positive denominator. */
function frac(n, d = 1n) {
  if (d === 0n) throw new MathError(NO_DIVIDE);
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
  return { n, d };
}

const F0 = { n: 0n, d: 1n };
const F1 = { n: 1n, d: 1n };
const fAdd = (a, b) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const fMul = (a, b) => frac(a.n * b.n, a.d * b.d);
const fDiv = (a, b) => frac(a.n * b.d, a.d * b.n);
const fNeg = (a) => ({ n: -a.n, d: a.d });
const fAbs = (a) => ({ n: abs(a.n), d: a.d });
const fSame = (a, b) => a.n === b.n && a.d === b.d;
const fIsOne = (a) => a.n === 1n && a.d === 1n;
const fBits = (a) => Math.max(bits(a.n), bits(a.d));

/** A fraction to a whole-number power (e is a BigInt). */
function fPow(base, e) {
  if (e === 0n) return F1;
  if (base.n === 0n) {
    if (e < 0n) throw new MathError(NO_DIVIDE);
    return F0;
  }
  const size = abs(e);
  const trivial = abs(base.n) === 1n && base.d === 1n;
  if (!trivial && size * BigInt(fBits(base) - 1) > BigInt(MAX_BITS)) throw new MathError(TOO_BIG);
  const n = base.n ** size;
  const d = base.d ** size;
  return e > 0n ? frac(n, d) : frac(d, n);
}

/** A BigInt as [m, e] with value ≈ m × 2^e, so even enormous ones fit in a float. */
function scaled(a) {
  const extra = bits(a) - 1000;
  return extra <= 0 ? [Number(a), 0] : [Number(a >> BigInt(extra)), extra];
}

function fNumber(a) {
  const [n, ne] = scaled(a.n);
  const [d, de] = scaled(a.d);
  return (n / d) * 2 ** (ne - de);
}

// ---------- roots: x^(1/m) for a positive fraction x ----------

/**
 * The same number with the smallest m it can be written with. If the number
 * is really a fraction, m comes back as 1.
 */
function reduceRoot(x, m) {
  if (fIsOne(x)) return { x: F1, m: 1n };
  if (bits(m) > MAX_BITS) throw new GiveUp();
  let size = fBits(x);
  for (const p of primesUpTo(size)) {
    if (m === 1n) break;
    if (p >= size) break; // a number below 2^p is not a p-th power
    const big = BigInt(p);
    while (m % big === 0n) {
      const rn = exactRoot(x.n, p);
      const rd = rn === null ? null : exactRoot(x.d, p);
      if (rd === null) break;
      x = { n: rn, d: rd };
      m /= big;
      size = fBits(x);
    }
  }
  return { x, m };
}

/** The m-th root of a positive fraction when that is itself a fraction, else null. */
function fRoot(q, m) {
  if (fIsOne(q)) return F1;
  if (m > BigInt(fBits(q))) return null;
  const k = Number(m);
  const rn = exactRoot(q.n, k);
  const rd = rn === null ? null : exactRoot(q.d, k);
  return rd === null ? null : { n: rn, d: rd };
}

/**
 * q = t^k for the fraction t > 1 that is not itself a power of anything.
 * Two fractions have a log that is a fraction only if they share the same t.
 */
function primitive(q) {
  let { n, d } = q;
  let sign = 1n;
  if (n < d) {
    [n, d] = [d, n];
    sign = -1n;
  }
  // A perfect p-th power has every prime in it a multiple of p times.
  let shared = 0n;
  for (const p of primesUpTo(97)) {
    const big = BigInt(p);
    for (const part of [n, d]) {
      const times = valuation(part, big);
      if (times > 0n) shared = gcd(shared, times);
    }
  }
  let candidates;
  if (shared > 0n) {
    candidates = primesUpTo(Number(shared)).filter((p) => shared % BigInt(p) === 0n);
  } else {
    // No small primes at all, so any root is over 100 and the power is small.
    const size = Math.max(bits(n), bits(d));
    if (size > 4096) throw new GiveUp();
    candidates = primesUpTo(Math.floor(size / 6));
  }
  let k = 1n;
  for (const p of candidates) {
    for (;;) {
      const rn = exactRoot(n, p);
      const rd = rn === null ? null : exactRoot(d, p);
      if (rd === null) break;
      n = rn;
      d = rd;
      k *= BigInt(p);
    }
  }
  return { t: { n, d }, k: sign * k };
}

// ---------- values ----------

/** One term: c × x^(1/m). The root is reduced, and a plain fraction has x = 1, m = 1. */
function term(c, x = F1, m = 1n) {
  const root = reduceRoot(x, m);
  if (root.m === 1n) return { c: fMul(c, root.x), x: F1, m: 1n };
  if (fBits(root.x) > MAX_ROOT_BITS) throw new GiveUp(); // too slow to keep comparing
  return { c, x: root.x, m: root.m };
}

/** The fraction q with a's root = q × b's root, or null if there isn't one. */
function rootRatio(a, b) {
  if (a.m !== b.m) return null; // reduced roots that differ by a fraction share their m
  if (a.m === 1n) return F1;
  return fRoot(fDiv(a.x, b.x), a.m);
}

/** An exact value from terms, merging any whose roots differ only by a fraction. */
function exactOf(terms) {
  const kept = [];
  for (const t of terms) {
    let merged = false;
    for (const u of kept) {
      const ratio = rootRatio(t, u);
      if (ratio) {
        u.c = fAdd(u.c, fMul(t.c, ratio));
        merged = true;
        break;
      }
    }
    if (!merged) kept.push({ ...t });
  }
  const live = kept.filter((t) => t.c.n !== 0n);
  if (live.length > MAX_TERMS) throw new GiveUp();
  return { terms: live };
}

const whole = (n) => (n === 0n ? { terms: [] } : { terms: [{ c: { n, d: 1n }, x: F1, m: 1n }] });
const fromFraction = (q) => (q.n === 0n ? { terms: [] } : { terms: [{ c: q, x: F1, m: 1n }] });
const ZERO = whole(0n);
const ONE = whole(1n);

const isExact = (v) => Array.isArray(v.terms);
const isZero = (v) => isExact(v) && v.terms.length === 0;
const isFraction = (v) => isExact(v) && (v.terms.length === 0 || (v.terms.length === 1 && v.terms[0].m === 1n));
/** The fraction an exact value is, or null if it has a root left in it. */
const fractionOf = (v) => (!isFraction(v) ? null : v.terms.length ? v.terms[0].c : F0);

function unchecked(x, irrational = false) {
  if (Number.isNaN(x)) throw new MathError('That doesn’t come to a number.');
  if (x !== 0 && (Math.abs(x) > APPROX_MAX || Math.abs(x) < APPROX_MIN)) {
    throw new MathError('That can’t be checked exactly.');
  }
  return irrational ? { float: x, irrational: true } : { float: x };
}

function termNumber(t) {
  return t.m === 1n ? fNumber(t.c) : fNumber(t.c) * Math.pow(fNumber(t.x), 1 / Number(t.m));
}

export function toNumber(v) {
  return isExact(v) ? v.terms.reduce((sum, t) => sum + termNumber(t), 0) : v.float;
}

/**
 * Do it exactly if both sides are exact and the arithmetic can follow it;
 * otherwise fall back to an estimate that will never count as a whole number.
 */
function carefully(exactly, roughly, ...values) {
  let irrational = false;
  if (values.every(isExact)) {
    try {
      return exactly();
    } catch (error) {
      const tooBig = error instanceof MathError && error.message === TOO_BIG;
      const plain = values.every(isFraction);
      if (!(error instanceof GiveUp) && !(tooBig && !plain)) throw error;
      irrational = error.irrational === true;
    }
  }
  return unchecked(roughly(), irrational);
}

// ---------- operations ----------

const negTerms = (v) => v.terms.map((t) => ({ ...t, c: fNeg(t.c) }));

/** An irrational number stays irrational when a fraction is added to it, or it is scaled by one. */
function stillIrrational(a, b, scaling) {
  const [odd, other] = a.irrational ? [a, b] : [b, a];
  return odd.irrational === true && isFraction(other) && !(scaling && isZero(other));
}

function add(a, b) {
  if (stillIrrational(a, b, false)) return unchecked(toNumber(a) + toNumber(b), true);
  return carefully(() => exactOf([...a.terms, ...b.terms]), () => toNumber(a) + toNumber(b), a, b);
}

function sub(a, b) {
  if (stillIrrational(a, b, false)) return unchecked(toNumber(a) - toNumber(b), true);
  return carefully(() => exactOf([...a.terms, ...negTerms(b)]), () => toNumber(a) - toNumber(b), a, b);
}

function neg(a) {
  return isExact(a) ? { terms: negTerms(a) } : unchecked(-a.float, a.irrational === true);
}

function mulTerms(t, u) {
  const c = fMul(t.c, u.c);
  if (t.m === 1n) return { c, x: u.x, m: u.m };
  if (u.m === 1n) return { c, x: t.x, m: t.m };
  if (t.m === u.m) return term(c, fMul(t.x, u.x), t.m);
  const g = gcd(t.m, u.m);
  return term(c, fMul(fPow(t.x, u.m / g), fPow(u.x, t.m / g)), (t.m / g) * u.m);
}

function mulExact(a, b) {
  const terms = [];
  for (const t of a.terms) for (const u of b.terms) terms.push(mulTerms(t, u));
  return exactOf(terms);
}

function mul(a, b) {
  if (isZero(a) || isZero(b)) return ZERO; // nothing times anything is nothing
  if (stillIrrational(a, b, true)) return unchecked(toNumber(a) * toNumber(b), true);
  return carefully(() => mulExact(a, b), () => toNumber(a) * toNumber(b), a, b);
}

const oneOver = (t) => ({ c: fDiv(F1, t.c), x: t.m === 1n ? F1 : fDiv(F1, t.x), m: t.m });

function divExact(a, b) {
  if (b.terms.length === 1) return mulExact(a, { terms: [oneOver(b.terms[0])] });
  // Dividing by a sum of roots: only followed when the top is a fraction of the bottom.
  if (!a.terms.length) return ZERO;
  for (const t of a.terms) {
    const ratio = rootRatio(t, b.terms[0]);
    if (!ratio) continue;
    const q = fDiv(fMul(t.c, ratio), b.terms[0].c);
    const rest = exactOf([...a.terms, ...mulExact(b, fromFraction(fNeg(q))).terms]);
    if (!rest.terms.length) return fromFraction(q);
  }
  throw new GiveUp();
}

function div(a, b) {
  if (isExact(b) ? isZero(b) : b.float === 0) throw new MathError(NO_DIVIDE);
  if (isZero(a) && b.irrational) return ZERO;
  if (stillIrrational(a, b, true)) return unchecked(toNumber(a) / toNumber(b), true);
  return carefully(() => divExact(a, b), () => toNumber(a) / toNumber(b), a, b);
}

function powExact(a, b) {
  const e = fractionOf(b);
  if (e === null) {
    // An irrational power. 1 to it is still 1; anything else can't be followed.
    const base = fractionOf(a);
    if (base && fIsOne(base)) return ONE;
    throw new GiveUp();
  }
  if (e.n === 0n) {
    if (isZero(a)) throw new MathError('0 to the power 0 isn’t defined.');
    return ONE;
  }
  if (isZero(a)) {
    if (e.n < 0n) throw new MathError(NO_DIVIDE);
    return ZERO;
  }
  if (a.terms.length === 1) {
    const t = a.terms[0];
    let sign = 1n;
    if (t.c.n < 0n) {
      if (e.d !== 1n) throw new MathError(NO_POWER);
      if (e.n % 2n !== 0n) sign = -1n;
    }
    // |a| = (|c|^m × x)^(1/m), so |a|^(p/q) is (|c|^m × x)^(p/(m × q)).
    const inside = fIsOne(fAbs(t.c)) ? t.x : fMul(fPow(fAbs(t.c), t.m), t.x);
    const root = reduceRoot(inside, t.m * e.d);
    const shared = gcd(e.n, root.m);
    const up = e.n / shared;
    const down = root.m / shared;
    let raised;
    try {
      raised = fPow(root.x, up);
    } catch (error) {
      // Too big to write out. With a root still left on it, it is no fraction.
      if (down > 1n && error instanceof MathError && error.message === TOO_BIG) throw new GiveUp(true);
      throw error;
    }
    return exactOf([term({ n: sign, d: 1n }, raised, down)]);
  }
  // A sum of roots: multiplied out for a small whole power, and no further.
  if (e.d !== 1n || e.n < 0n || e.n > MAX_WHOLE_POWER) throw new GiveUp();
  let out = ONE;
  let square = a;
  for (let left = e.n; left > 0n; left >>= 1n) {
    if (left & 1n) out = mulExact(out, square);
    if (left > 1n) square = mulExact(square, square);
  }
  return out;
}

function pow(a, b) {
  const base = isExact(a) ? fractionOf(a) : null;
  if (base && fIsOne(base)) return ONE; // 1 to any power
  return carefully(
    () => powExact(a, b),
    () => {
      const x = toNumber(a);
      const y = toNumber(b);
      if (x < 0 && !Number.isInteger(y)) throw new MathError(NO_POWER);
      if (x === 0 && y <= 0) {
        throw new MathError(y === 0 ? '0 to the power 0 isn’t defined.' : NO_DIVIDE);
      }
      return Math.pow(x, y);
    },
    a,
    b,
  );
}

const HALF = fromFraction({ n: 1n, d: 2n });

function sqrt(a) {
  if (isExact(a) && a.terms.length === 1 && a.terms[0].c.n < 0n) throw new MathError(NO_ROOT);
  return carefully(
    () => powExact(a, HALF),
    () => {
      const x = toNumber(a);
      if (x < 0) throw new MathError(NO_ROOT);
      return Math.sqrt(x);
    },
    a,
  );
}

/** A single positive term as one root: { x, m } with value x^(1/m). */
function asRoot(v) {
  if (v.terms.length !== 1 || v.terms[0].c.n <= 0n) return null;
  const t = v.terms[0];
  if (t.m === 1n) return { x: t.c, m: 1n };
  return reduceRoot(fIsOne(t.c) ? t.x : fMul(fPow(t.c, t.m), t.x), t.m);
}

function logExact(base, value) {
  const plain = fractionOf(value);
  if (plain && fIsOne(plain)) return ZERO; // the log of 1 is 0 in any base
  const b = asRoot(base);
  const v = asRoot(value);
  if (!b || !v) throw new GiveUp();
  // base = B^(1/mb) and value = V^(1/mv), so the log is log_B(V) × mb ÷ mv,
  // and log_B(V) is a fraction only when B and V are powers of the same thing.
  const pb = primitive(b.x);
  const pv = primitive(v.x);
  if (!fSame(pb.t, pv.t)) throw new GiveUp(); // irrational
  return fromFraction(frac(pv.k * b.m, pb.k * v.m));
}

function log(base, value) {
  const b = toNumber(base);
  const x = toNumber(value);
  const one = isExact(base) && fractionOf(base) && fIsOne(fractionOf(base));
  if (!(b > 0) || b === 1 || one) throw new MathError('The base of a log has to be above 0, and not 1.');
  if (!(x > 0)) throw new MathError('A log needs a value above 0.');
  return carefully(() => logExact(base, value), () => Math.log(x) / Math.log(b), base, value);
}

function wholeNumber(a, symbol) {
  const q = isExact(a) ? fractionOf(a) : null;
  if (!q || q.d !== 1n || q.n < 0n) {
    throw new MathError(`${symbol} needs a whole number, and this is ${formatValue(a)}.`);
  }
  if (q.n > BigInt(MAX_FACTORIAL)) throw new MathError(TOO_BIG);
  return Number(q.n);
}

function factorial(a, symbol = '!') {
  const n = wholeNumber(a, symbol);
  let out = 1n;
  for (let i = 2n; i <= BigInt(n); i += 1n) out *= i;
  return whole(out);
}

function doubleFactorial(a) {
  const n = wholeNumber(a, '!!');
  let out = 1n;
  for (let i = BigInt(n); i > 1n; i -= 2n) out *= i;
  return whole(out);
}

function subfactorial(a) {
  const n = wholeNumber(a, 'The ! in front');
  // Derangements: !0 = 1, !1 = 0, !n = (n − 1)(!(n − 1) + !(n − 2))
  let prev = 1n;
  let cur = 0n;
  if (n === 0) return ONE;
  for (let i = 2n; i <= BigInt(n); i += 1n) [prev, cur] = [cur, (i - 1n) * (cur + prev)];
  return whole(cur);
}

function gamma(a) {
  const q = isExact(a) ? fractionOf(a) : null;
  if (!q || q.d !== 1n || q.n < 1n) {
    throw new MathError(`Γ needs a whole number of 1 or more, and this is ${formatValue(a)}.`);
  }
  return factorial(whole(q.n - 1n), 'Γ');
}

function number(node) {
  const digits = node.int + node.frac;
  const scale = 10n ** BigInt(node.frac.length);
  let q = frac(BigInt(digits || '0'), scale);
  if (node.repeating) {
    // The last digit repeats for ever: add (digit / 9) at that place.
    const last = BigInt(node.frac[node.frac.length - 1]);
    q = fAdd(q, frac(last, 9n * scale));
  }
  return fromFraction(q);
}

const HUNDRED = whole(100n);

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
        return div(a, HUNDRED);
      }
      default:
        throw new Error(`Unknown node ${node.type}`);
    }
  }

  const value = walk(tree);
  return { value, fours, used };
}

/**
 * What sort of number a value is:
 *   'whole'      a whole number, for certain
 *   'fraction'   a fraction that is not whole
 *   'irrational' proved not to be a fraction at all
 *   'unchecked'  only estimated, so nothing is known for certain
 */
export function kindOf(value) {
  if (!isExact(value)) return value.irrational ? 'irrational' : 'unchecked';
  const q = fractionOf(value);
  if (!q) return 'irrational';
  return q.d === 1n ? 'whole' : 'fraction';
}

/** The whole number a value is, or null if it isn't one (or is too big to hold). */
export function asInteger(value) {
  const q = isExact(value) ? fractionOf(value) : null;
  if (!q || q.d !== 1n) return null;
  return abs(q.n) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(q.n) : null;
}

/** A short readable form of a value, for "= 4.4". */
export function formatValue(value) {
  const q = isExact(value) ? fractionOf(value) : null;
  if (q && q.d === 1n) {
    const text = abs(q.n).toString();
    const sign = q.n < 0n ? '−' : '';
    if (text.length <= 15) return sign + text;
    return `about ${sign}${text[0]}.${text.slice(1, 3)} × 10^${text.length - 1}`;
  }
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
  const terminates = q && endsAfter(q.d, 6);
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
    kind: kindOf(result.value),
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
