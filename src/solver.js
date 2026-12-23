// Finds a way to make each whole number with four 4s, under a set of house rules.
//
// It builds every value reachable with one 4, then two, then three, and joins
// those to reach four. Values are exact fractions held as ordinary numbers
// (anything that would overflow is dropped), which keeps the search fast. It is
// thorough but not exhaustive, so "nothing found" means exactly that.
//
// Every answer is re-checked by the same checker that marks the player's own
// sums before it is handed out.

import { check } from './evaluate.js';

const SAFE = Number.MAX_SAFE_INTEGER;

// The search runs in stages, each allowed to wander further than the last:
// larger numbers, finer fractions, more √ and ! stacked on one value. A stage
// only runs if the one before it left gaps on the page, so the common case
// stays quick. bounds: [largest numerator, largest denominator] per level.
const STAGES = [
  {
    bounds: { 1: [1e5, 1e3], 2: [1e5, 1e3], 3: [5e3, 50] },
    depth: { 1: 1, 2: 1, 3: 0, 4: 1 },
  },
  {
    bounds: { 1: [1e6, 1e3], 2: [1e6, 1e3], 3: [1e4, 100] },
    depth: { 1: 2, 2: 1, 3: 1, 4: 2 },
  },
  {
    bounds: { 1: [SAFE, 1e6], 2: [SAFE, 1e6], 3: [1e7, 1e4] },
    depth: { 1: 2, 2: 2, 3: 1, 4: 2 },
    // Too slow once the middle stage has this many three-4 values.
    skipAbove: 8000,
  },
];

const COST = {
  '+': 1,
  '−': 1,
  '×': 1,
  '÷': 1,
  '^': 1.6,
  '√': 1.4,
  '!': 1.4,
  '!!': 2.4,
  sub: 2.6,
  '%': 2.2,
  Γ: 2.8,
  log: 3.2,
};

function gcd(a, b) {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

/** The exact k-th root of a positive whole number, or 0 if it has none. */
function root(n, k) {
  const r = Math.round(k === 2 ? Math.sqrt(n) : Math.pow(n, 1 / k));
  let p = 1;
  for (let i = 0; i < k; i += 1) {
    p *= r;
    if (p > SAFE) return 0;
  }
  return p === n ? r : 0;
}

/** n to a whole power, or 0 if it overflows. (n ≥ 1) */
function ipow(n, e) {
  let p = 1;
  for (let i = 0; i < e; i += 1) {
    p *= n;
    if (p > SAFE) return 0;
  }
  return p;
}

const FACTORIALS = [1];
for (let i = 1; i <= 18; i += 1) FACTORIALS.push(FACTORIALS[i - 1] * i);

const SUBFACTORIALS = [1, 0];
for (let i = 2; i <= 18; i += 1) {
  SUBFACTORIALS.push((i - 1) * (SUBFACTORIALS[i - 1] + SUBFACTORIALS[i - 2]));
}

function doubleFactorial(n) {
  let p = 1;
  for (let i = n; i > 1; i -= 2) {
    p *= i;
    if (p > SAFE) return 0;
  }
  return p;
}

// ---------- writing an answer out ----------

const PREFIX = new Set(['√', 'Γ', 'sub', 'log']);
const POSTFIX = new Set(['!', '!!', '%']);

function rank(node) {
  if (node.op === 'lit') return 10;
  if (POSTFIX.has(node.op)) return 9;
  if (PREFIX.has(node.op)) return 8;
  if (node.op === '^') return 7;
  if (node.op === '×' || node.op === '÷') return 5;
  return 4;
}

const wrap = (node, bare) => (bare ? write(node) : `(${write(node)})`);

export function write(node) {
  const { op, a, b } = node;
  switch (op) {
    case 'lit':
      return node.text;
    case '+':
      return `${write(a)}+${write(b)}`;
    case '−':
      return `${write(a)}−${wrap(b, rank(b) > 4)}`;
    case '×':
      return `${wrap(a, rank(a) >= 5)}×${wrap(b, rank(b) >= 5)}`;
    case '÷':
      return `${wrap(a, rank(a) >= 5)}÷${wrap(b, rank(b) > 5)}`;
    case '^':
      return `${wrap(a, rank(a) >= 8)}^${wrap(b, rank(b) >= 7)}`;
    case '√':
      return `√${wrap(a, a.op === 'lit' || a.op === '√')}`;
    case 'Γ':
      return `Γ(${write(a)})`;
    case 'log': // a is the base, b the value
      return `L${wrap(a, a.op === 'lit')}(${write(b)})`;
    case 'sub':
      return `!${wrap(a, a.op === 'lit')}`;
    default:
      return `${wrap(a, a.op === 'lit')}${op}`;
  }
}

// ---------- the search ----------

function literals(count, rules) {
  const out = [];
  if (count > 1 && !rules.concat) return out;
  const digits = '4'.repeat(count);
  const whole = Number(digits);
  out.push({ n: whole, d: 1, c: count + (count - 1) * 0.2, op: 'lit', text: digits });
  if (!rules.decimal) return out;
  for (let point = 0; point < count; point += 1) {
    const places = count - point;
    const scale = 10 ** places;
    const g = gcd(whole, scale);
    const text = `${digits.slice(0, point)}.${digits.slice(point)}`;
    const cost = count + (count - 1) * 0.2 + 0.6;
    out.push({ n: whole / g, d: scale / g, c: cost, op: 'lit', text });
    if (rules.repeating) {
      // digits before the last one, then the last one repeating
      const n = whole * 9 + 4;
      const d = scale * 9;
      const g2 = gcd(n, d);
      out.push({ n: n / g2, d: d / g2, c: cost + 1.2, op: 'lit', text: `${text}…` });
    }
  }
  return out;
}

function search(rules, max, stage) {
  const BOUNDS = stage.bounds;
  const UNARY_DEPTH = stage.depth;
  const levels = { 1: new Map(), 2: new Map(), 3: new Map() };
  const best = new Map(); // whole number -> node

  function unaries(node, emit) {
    const { n, d } = node;
    if (rules.sqrt && n > 0 && !(n === 1 && d === 1)) {
      const rn = root(n, 2);
      const rd = rn && root(d, 2);
      if (rn && rd) emit(rn, rd, '√');
    }
    if (rules.percent && d <= 1e4) {
      const g = gcd(Math.abs(n), 100);
      emit(n / g, d * (100 / g), '%');
    }
    if (d !== 1 || n < 0) return;
    if (rules.factorial && n <= 18 && n !== 1 && n !== 2) emit(FACTORIALS[n], 1, '!');
    if (rules.double && n <= 28 && (n === 0 || n > 3)) {
      const v = doubleFactorial(n);
      if (v) emit(v, 1, '!!');
    }
    if (rules.subfactorial && n <= 18 && SUBFACTORIALS[n] !== n) emit(SUBFACTORIALS[n], 1, 'sub');
    if (rules.gamma && n >= 2 && n <= 19 && FACTORIALS[n - 1] !== n) emit(FACTORIALS[n - 1], 1, 'Γ');
  }

  /** Call emit(n, d, op) for every way of joining two values. */
  function joins(a, b, emit) {
    const an = a.n;
    const ad = a.d;
    const bn = b.n;
    const bd = b.d;

    const x = an * bd;
    const y = bn * ad;
    const den = ad * bd;
    if (Math.abs(x) <= SAFE && Math.abs(y) <= SAFE && den <= SAFE) {
      emit(x + y, den, '+', a, b);
      emit(x - y, den, '−', a, b);
      if (x !== y) emit(y - x, den, '−', b, a);
    }

    const pn = an * bn;
    if (Math.abs(pn) <= SAFE && den <= SAFE) emit(pn, den, '×', a, b);

    if (bn !== 0 && Math.abs(x) <= SAFE && Math.abs(y) <= SAFE) {
      if (y < 0) emit(-x, -y, '÷', a, b);
      else emit(x, y, '÷', a, b);
    }
    if (an !== 0 && Math.abs(x) <= SAFE && Math.abs(y) <= SAFE && x !== y) {
      if (x < 0) emit(-y, -x, '÷', b, a);
      else emit(y, x, '÷', b, a);
    }

    if (rules.power) {
      power(a, b, emit);
      power(b, a, emit);
    }
    if (rules.log && an > 0 && bn > 0 && an !== ad && bn !== bd) {
      logarithm(a, b, emit);
      logarithm(b, a, emit);
    }
  }

  /** log base `base` of `value`, when it is a simple fraction p/q: base^p = value^q. */
  function logarithm(base, value, emit) {
    const estimate = Math.log(value.n / value.d) / Math.log(base.n / base.d);
    for (let q = 1; q <= 4; q += 1) {
      const p = Math.round(estimate * q);
      if (p === 0 || Math.abs(p) > 40 || Math.abs(estimate * q - p) > 1e-9) continue;
      const up = Math.abs(p);
      // base^p = value^q, compared as whole numbers (base flipped over when p is negative)
      const bn = ipow(p > 0 ? base.n : base.d, up);
      const bd = ipow(p > 0 ? base.d : base.n, up);
      if (bn && bd && bn === ipow(value.n, q) && bd === ipow(value.d, q)) {
        const g = gcd(up, q);
        emit(p / g, q / g, 'log', base, value);
      }
      return;
    }
  }

  function power(base, exp, emit) {
    let n = base.n;
    let d = base.d;
    let en = exp.n;
    const ed = exp.d;
    if (n === 0) {
      if (en > 0) emit(0, 1, '^', base, exp);
      return;
    }
    if (d === 1 && (n === 1 || n === -1)) {
      if (ed === 1 && Math.abs(en) <= 1000) emit(n === 1 || en % 2 === 0 ? 1 : -1, 1, '^', base, exp);
      else if (n === 1 && ed <= 6) emit(1, 1, '^', base, exp);
      return;
    }
    if (Math.abs(en) > 64 || ed > 6) return;
    if (en === 0) {
      emit(1, 1, '^', base, exp);
      return;
    }
    if (ed !== 1) {
      if (n < 0) return;
      n = root(n, ed);
      d = n && root(d, ed);
      if (!n || !d) return;
    }
    const negative = n < 0 && en % 2 !== 0;
    const flip = en < 0;
    en = Math.abs(en);
    const pn = ipow(Math.abs(n), en);
    const pd = pn && ipow(d, en);
    if (!pn || !pd) return;
    const sign = negative ? -1 : 1;
    if (flip) emit(sign * pd, pn, '^', base, exp);
    else emit(sign * pn, pd, '^', base, exp);
  }

  function store(level, n, d, c, op, a, b, text) {
    const [maxN, maxD] = BOUNDS[level];
    if (Math.abs(n) > maxN || d > maxD) return null;
    const map = levels[level];
    const key = n / d;
    const old = map.get(key);
    if (old && old.c <= c) return null;
    const node = { n, d, c, op, a, b, text };
    map.set(key, node);
    return node;
  }

  function reduceStore(level, n, d, c, op, a, b) {
    const g = gcd(Math.abs(n), d);
    return g > 1 ? store(level, n / g, d / g, c, op, a, b) : store(level, n, d, c, op, a, b);
  }

  /** Apply √, ! and friends to everything new on a level, a few rounds deep. */
  function close(level, fresh) {
    let frontier = fresh;
    for (let depth = 0; depth < UNARY_DEPTH[level] && frontier.length; depth += 1) {
      const next = [];
      for (const node of frontier) {
        unaries(node, (n, d, op) => {
          const made = store(level, n, d, node.c + COST[op], op, node);
          if (made) next.push(made);
        });
      }
      frontier = next;
    }
  }

  function build(level) {
    const fresh = [];
    let cost = 0;
    const emit = (n, d, op, p, q) => {
      const made = reduceStore(level, n, d, cost + COST[op], op, p, q);
      if (made) fresh.push(made);
    };
    for (const lit of literals(level, rules)) {
      const made = store(level, lit.n, lit.d, lit.c, 'lit', undefined, undefined, lit.text);
      if (made) fresh.push(made);
    }
    for (let left = 1; left <= level - left; left += 1) {
      const right = level - left;
      const as = [...levels[left].values()];
      const bs = left === right ? as : [...levels[right].values()];
      for (let i = 0; i < as.length; i += 1) {
        const a = as[i];
        for (let j = left === right ? i : 0; j < bs.length; j += 1) {
          cost = a.c + bs[j].c;
          joins(a, bs[j], emit);
        }
      }
    }
    close(level, fresh);
  }

  // ---------- the last level: only whole numbers matter ----------
  // A fraction can't become a whole number through √, !, % or Γ, so anything
  // that isn't whole at this point is dropped straight away.

  function record(n, c, op, a, b, text) {
    const old = best.get(n);
    if (old && old.c <= c) return;
    best.set(n, { n, d: 1, c, op, a, b, text });
  }

  function finish(n, c, op, a, b, text, depth) {
    if (n < 0 || n > SAFE) return;
    if (n <= max) record(n, c, op, a, b, text);
    if (depth >= UNARY_DEPTH[4]) return;
    let node = null;
    const inner = () => {
      node = node || { n, d: 1, c, op, a, b, text };
      return node;
    };
    if (rules.sqrt && n > 1) {
      const r = root(n, 2);
      if (r) finish(r, c + COST['√'], '√', inner(), undefined, undefined, depth + 1);
    }
    if (rules.percent && n > 0 && n % 100 === 0) {
      finish(n / 100, c + COST['%'], '%', inner(), undefined, undefined, depth + 1);
    }
    if (n > 28) return;
    if (rules.factorial && n <= 18 && n !== 1 && n !== 2) {
      finish(FACTORIALS[n], c + COST['!'], '!', inner(), undefined, undefined, depth + 1);
    }
    if (rules.double && (n === 0 || n > 3)) {
      const v = doubleFactorial(n);
      if (v) finish(v, c + COST['!!'], '!!', inner(), undefined, undefined, depth + 1);
    }
    if (rules.subfactorial && n <= 18 && SUBFACTORIALS[n] !== n) {
      finish(SUBFACTORIALS[n], c + COST.sub, 'sub', inner(), undefined, undefined, depth + 1);
    }
    if (rules.gamma && n >= 2 && n <= 19 && FACTORIALS[n - 1] !== n) {
      finish(FACTORIALS[n - 1], c + COST.Γ, 'Γ', inner(), undefined, undefined, depth + 1);
    }
  }

  function last() {
    let cost = 0;
    const emit = (n, d, op, p, q) => {
      if (d === 1) finish(n, cost + COST[op], op, p, q, undefined, 0);
      else if (n % d === 0) finish(n / d, cost + COST[op], op, p, q, undefined, 0);
    };
    for (const lit of literals(4, rules)) {
      if (lit.d === 1) finish(lit.n, lit.c, 'lit', undefined, undefined, lit.text, 0);
    }
    for (let left = 1; left <= 2; left += 1) {
      const right = 4 - left;
      const as = [...levels[left].values()];
      const bs = left === right ? as : [...levels[right].values()];
      for (let i = 0; i < as.length; i += 1) {
        const a = as[i];
        for (let j = left === right ? i : 0; j < bs.length; j += 1) {
          cost = a.c + bs[j].c;
          joins(a, bs[j], emit);
        }
      }
    }
  }

  build(1);
  build(2);
  build(3);
  last();
  return { best, threes: levels[3].size };
}

/**
 * @param {object} rules  which operations are allowed
 * @param {number} max    the last number on the page
 * @returns {Map<number, string>} a way to make each number that has one
 */
export function solve(rules, max = 100) {
  const best = new Map();
  let threes = 0;
  for (const stage of STAGES) {
    if (stage.skipAbove && threes > stage.skipAbove) break;
    const found = search(rules, max, stage);
    threes = found.threes;
    for (const [n, node] of found.best) {
      const old = best.get(n);
      if (!old || node.c < old.c) best.set(n, node);
    }
    if (best.size === max + 1) break;
  }

  const answers = new Map();
  const accept = (n, text) => {
    const result = check(text, rules);
    if (result.state === 'value' && result.integer === n && result.fours === 4 && !result.blocked.length) {
      answers.set(n, text);
    }
  };
  for (const [n, node] of best) accept(n, write(node));

  // Dirac's trick: with logs and square roots, n roots stacked on a 4 make n.
  if (rules.log && rules.sqrt) {
    for (let n = 1; n <= max; n += 1) {
      if (!answers.has(n)) accept(n, dirac(n));
    }
  }
  return answers;
}

/** log base ½ of log base 4 of a 4 under n square roots, which is n. */
export function dirac(n) {
  return `L(√4÷4)(L4(${'√'.repeat(n)}4))`;
}
