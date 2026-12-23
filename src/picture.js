// Draws a shareable picture: a strip of the notebook with one sum on it, or a
// score. Everything is drawn straight onto a canvas (no screenshots of the
// page), so it works the same in every browser.

import { parse } from './parser.js';

const WIDTH = 1200;
const HEIGHT = 630;
const COLOUR = {
  paper: '#f8faf8',
  rule: '#c5d6ec',
  margin: '#e58b90',
  ink: '#1d3f9e',
  graphite: '#5c6169',
  quiet: '#666c75',
  red: '#cf2f2b',
};
const HAND = 'Kalam, "Comic Sans MS", cursive';
const TYPE = 'Andika, "Trebuchet MS", sans-serif';
const MANY_ROOTS = 5;
const NAME = 'The Four Fours Game';

async function fontsReady() {
  if (!document.fonts) return;
  try {
    await Promise.all(
      [`400 80px Kalam`, `700 80px Kalam`, `400 30px Andika`].map((font) => document.fonts.load(font)),
    );
  } catch {
    // The fallback fonts will do.
  }
}

// ---------- laying a sum out by hand ----------
//
// Every piece is a box: { w, asc, desc, draw(x, y) } where y is the baseline.

/**
 * @param {boolean} inPieces  false: one box for the whole sum. true: a list of
 *   boxes it can be broken between, each later one starting with its sign, so
 *   a long sum can carry on to the next line the way it would by hand.
 */
function layoutSum(ctx, tree, size, inPieces = false) {
  const word = (str, scale = 1, font = HAND) => {
    const px = size * scale;
    ctx.font = `400 ${px}px ${font}`;
    const w = ctx.measureText(str).width;
    return {
      w,
      asc: px * 0.78,
      desc: px * 0.24,
      draw(x, y) {
        ctx.font = `400 ${px}px ${font}`;
        ctx.fillText(str, x, y);
      },
    };
  };
  const gap = (w) => ({ w, asc: 0, desc: 0, draw() {} });
  const row = (...boxes) => ({
    w: boxes.reduce((sum, box) => sum + box.w, 0),
    asc: Math.max(...boxes.map((box) => box.asc)),
    desc: Math.max(...boxes.map((box) => box.desc)),
    draw(x, y) {
      for (const box of boxes) {
        box.draw(x, y);
        x += box.w;
      }
    },
  });
  /** Move a box down by dy (up when negative). */
  const shift = (box, dy) => ({
    w: box.w,
    asc: box.asc - dy,
    desc: box.desc + dy,
    draw: (x, y) => box.draw(x, y + dy),
  });
  const pen = (scale = 1) => {
    ctx.lineWidth = size * 0.055 * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle;
  };
  const bare = (node) => (node.type === 'group' ? node.a : node);

  /** A root sign on its own, with no bar. */
  const looseRadical = () => ({
    w: size * 0.48,
    asc: size * 0.78,
    desc: size * 0.2,
    draw(x, y) {
      pen();
      ctx.beginPath();
      ctx.moveTo(x + size * 0.03, y - size * 0.3);
      ctx.lineTo(x + size * 0.13, y - size * 0.37);
      ctx.lineTo(x + size * 0.26, y + size * 0.12);
      ctx.lineTo(x + size * 0.44, y - size * 0.72);
      ctx.stroke();
    },
  });

  /** A root sign with its bar over whatever is inside. */
  const root = (inner) => {
    const sign = size * 0.46;
    const pad = size * 0.07;
    const top = inner.asc + size * 0.1;
    const w = sign + pad + inner.w + pad;
    return {
      w,
      asc: top + size * 0.05,
      desc: Math.max(inner.desc, size * 0.2),
      draw(x, y) {
        pen();
        ctx.beginPath();
        ctx.moveTo(x + size * 0.03, y - size * 0.3);
        ctx.lineTo(x + size * 0.13, y - size * 0.37);
        ctx.lineTo(x + size * 0.26, y + size * 0.12);
        ctx.lineTo(x + sign, y - top);
        ctx.lineTo(x + w, y - top);
        ctx.stroke();
        inner.draw(x + sign + pad, y);
      },
    };
  };

  const gamma = () => ({
    w: size * 0.46,
    asc: size * 0.66,
    desc: 0,
    draw(x, y) {
      pen();
      ctx.beginPath();
      ctx.moveTo(x + size * 0.1, y);
      ctx.lineTo(x + size * 0.11, y - size * 0.62);
      ctx.lineTo(x + size * 0.42, y - size * 0.61);
      ctx.stroke();
    },
  });

  const number = (node) => {
    if (!node.repeating) return word(node.text);
    const start = word(`${node.int}.${node.frac.slice(0, -1)}`);
    const last = word(node.frac.slice(-1));
    const barred = {
      ...last,
      draw(x, y) {
        last.draw(x, y);
        pen(0.8);
        ctx.beginPath();
        ctx.moveTo(x + last.w * 0.08, y - size * 0.7);
        ctx.lineTo(x + last.w * 0.92, y - size * 0.7);
        ctx.stroke();
      },
    };
    return row(start, barred);
  };

  const smaller = (node, scale) => layoutSum(ctx, node, size * scale);

  function build(node) {
    switch (node.type) {
      case 'num':
        return number(node);
      case 'group':
        return row(word('('), build(node.a), word(')'));
      case 'neg':
        return row(word('−'), build(node.a));
      case 'bin':
        if (node.op === '^') {
          return row(build(node.a), gap(size * 0.03), shift(smaller(bare(node.b), 0.66), -size * 0.4));
        }
        if (node.implicit) return row(build(node.a), build(node.b));
        return row(build(node.a), gap(size * 0.16), word(node.op), gap(size * 0.16), build(node.b));
      case 'log':
        return row(
          word('log'),
          gap(size * 0.03),
          shift(smaller(bare(node.base), 0.62), size * 0.22),
          word('('),
          build(bare(node.a)),
          word(')'),
        );
      case 'pre': {
        if (node.op === 'Γ') return row(gamma(), word('('), build(bare(node.a)), word(')'));
        if (node.op !== '√') return row(word('!'), build(node.a));
        let depth = 1;
        let inner = node.a;
        while (inner.type === 'pre' && inner.op === '√') {
          depth += 1;
          inner = inner.a;
        }
        if (depth < MANY_ROOTS) return root(build(bare(node.a)));
        // A long stack of roots, written the way a person would: √√…√4, with a count.
        const count = word(`${depth} roots`, 0.34, TYPE);
        const quiet = {
          ...count,
          draw(x, y) {
            const ink = ctx.fillStyle;
            ctx.fillStyle = COLOUR.quiet;
            count.draw(x, y);
            ctx.fillStyle = ink;
          },
        };
        return row(looseRadical(), looseRadical(), word('…'), root(build(bare(inner))), gap(size * 0.14), quiet);
      }
      case 'post':
        return row(build(node.a), word(node.op));
      default:
        return gap(0);
    }
  }

  if (!inPieces) return build(tree);

  // Break only at the loosest signs: between the terms of a sum, and between
  // the factors of each term. Never inside brackets, a root or a power.
  const breakable = (node, signs) => node.type === 'bin' && !node.implicit && signs.includes(node.op);
  const split = (node, signs) => {
    const parts = [];
    let rest = node;
    while (breakable(rest, signs)) {
      parts.unshift({ sign: rest.op, node: rest.b });
      rest = rest.a;
    }
    parts.unshift({ sign: null, node: rest });
    return parts;
  };
  const pieces = [];
  for (const term of split(tree, '+−')) {
    split(term.node, '×÷').forEach((factor, i) => {
      const sign = i === 0 ? term.sign : factor.sign;
      const box = build(factor.node);
      pieces.push(sign ? row(word(sign), gap(size * 0.16), box) : box);
    });
  }
  return pieces.map((box) => ({ box, join: gap(size * 0.16) }));
}

// ---------- the card ----------

function paper(ctx) {
  ctx.fillStyle = COLOUR.paper;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillStyle = COLOUR.ink;
  ctx.font = `700 76px ${HAND}`;
  ctx.fillText(NAME, WIDTH / 2, 112);
  const half = ctx.measureText(NAME).width / 2;
  ctx.strokeStyle = COLOUR.ink;
  ctx.lineWidth = 3;
  for (const y of [128, 137]) {
    ctx.beginPath();
    ctx.moveTo(WIDTH / 2 - half - 6, y);
    ctx.lineTo(WIDTH / 2 + half + 6, y);
    ctx.stroke();
  }
  ctx.textAlign = 'left';
}

function rules(ctx, lines, marginX) {
  ctx.strokeStyle = COLOUR.rule;
  ctx.lineWidth = 2;
  for (const y of lines) {
    ctx.beginPath();
    ctx.moveTo(60, y);
    ctx.lineTo(WIDTH - 60, y);
    ctx.stroke();
  }
  if (marginX) {
    ctx.strokeStyle = COLOUR.margin;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(marginX, lines[0]);
    ctx.lineTo(marginX, lines[lines.length - 1] + 6);
    ctx.stroke();
  }
}

function footer(ctx, site) {
  ctx.fillStyle = COLOUR.quiet;
  ctx.font = `400 27px ${TYPE}`;
  ctx.textAlign = 'left';
  ctx.fillText('Make every number using exactly four 4s.', 60, HEIGHT - 38);
  if (site) {
    ctx.textAlign = 'right';
    ctx.fillText(site, WIDTH - 60, HEIGHT - 38);
    ctx.textAlign = 'left';
  }
}

function tick(ctx, x, y, size) {
  ctx.strokeStyle = COLOUR.red;
  ctx.lineWidth = size * 0.13;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y - size * 0.4);
  ctx.bezierCurveTo(x + size * 0.12, y - size * 0.3, x + size * 0.2, y - size * 0.15, x + size * 0.27, y);
  ctx.bezierCurveTo(x + size * 0.42, y - size * 0.38, x + size * 0.68, y - size * 0.68, x + size, y - size * 0.86);
  ctx.stroke();
}

const PAGE_TOP = 200;
const PAGE_FOOT = 550;
const FULL_PITCH = 130; // the gap between ruled lines when there is room to spare
const FULL_SIZE = 88;
const ONE_LINE_AT_LEAST = 60; // below this, a sum reads better carried onto a second line
const MOST_LINES = 3;

/** Fill lines of at most `room` with the pieces, or null if one piece is too wide by itself. */
function fillLines(pieces, room) {
  const lines = [];
  let line = null;
  for (const { box, join } of pieces) {
    if (box.w > room) return null;
    if (line && line.w + join.w + box.w <= room) {
      line.boxes.push(join, box);
      line.w += join.w + box.w;
    } else {
      line = { boxes: [box], w: box.w };
      lines.push(line);
    }
  }
  return lines;
}

/**
 * How to write the sum: on one line if that is still a good size, otherwise
 * on as many lines as keeps the writing biggest. The ruled lines close up to
 * make room for more rows.
 */
function arrangeSum(ctx, tree, room, hasName) {
  let best = null;
  for (let count = 1; count <= MOST_LINES; count += 1) {
    const rows = count + (hasName ? 1 : 0);
    const pitch = rows <= 2 ? FULL_PITCH : Math.floor((PAGE_FOOT - PAGE_TOP) / rows);
    const largest = Math.round((FULL_SIZE * pitch) / FULL_PITCH);
    for (let size = largest; size >= 20; size -= 2) {
      const lines = fillLines(layoutSum(ctx, tree, size, true), room);
      if (!lines || lines.length > count) continue;
      if (!best || size > best.size) best = { size, lines, pitch };
      break;
    }
    if (best && best.lines.length === 1 && best.size >= ONE_LINE_AT_LEAST) break;
  }
  if (best) return best;
  // Nowhere sensible to break it and too long for any line: one line, as small as it takes.
  let size = 20;
  let box = layoutSum(ctx, tree, size);
  while (box.w > room && size > 8) {
    size = Math.max(8, Math.floor((size * room) / box.w) - 1);
    box = layoutSum(ctx, tree, size);
  }
  return { size, lines: [{ boxes: [box], w: box.w }], pitch: FULL_PITCH };
}

function drawSum(ctx, { n, text, by }) {
  const marginX = 232;
  const left = marginX + 122;
  const room = WIDTH - 60 - 110 - left;
  const { size, lines, pitch } = arrangeSum(ctx, parse(text), room, Boolean(by));

  const ruled = [];
  for (let y = PAGE_TOP; y <= PAGE_FOOT + 2; y += pitch) ruled.push(y);
  if (ruled[ruled.length - 1] < PAGE_FOOT - 20) ruled.push(PAGE_FOOT);
  rules(ctx, ruled, marginX);

  const scale = pitch / FULL_PITCH;
  const baseline = (row) => PAGE_TOP + (row + 1) * pitch - 22 * scale;
  ctx.fillStyle = COLOUR.graphite;
  ctx.font = `400 ${FULL_SIZE * scale}px ${HAND}`;
  ctx.textAlign = 'right';
  ctx.fillText(String(n), marginX - 22, baseline(0));
  ctx.textAlign = 'left';
  ctx.fillText('=', marginX + 26, baseline(0));

  ctx.fillStyle = COLOUR.ink;
  lines.forEach((line, row) => {
    let x = left;
    for (const box of line.boxes) {
      box.draw(x, baseline(row));
      x += box.w;
    }
  });
  // the tick goes at the end of the working, as it would in an exercise book
  tick(ctx, WIDTH - 60 - 84, baseline(lines.length - 1) - 2, 70 * scale);

  if (by) {
    ctx.fillStyle = COLOUR.graphite;
    ctx.font = `400 ${Math.max(34, 46 * scale)}px ${HAND}`;
    ctx.fillText(`found by ${by}`, left, baseline(lines.length) - 2 * scale);
  }
}

function drawScore(ctx, { found, total, sums, by }) {
  rules(ctx, [200, 550], 0);

  const mark = `${found}`;
  const of = ` / ${total}`;
  ctx.save();
  ctx.translate(WIDTH / 2, 372);
  ctx.rotate((-5 * Math.PI) / 180);
  ctx.fillStyle = COLOUR.red;
  ctx.font = `700 190px ${HAND}`;
  const markWidth = ctx.measureText(mark).width;
  ctx.font = `700 120px ${HAND}`;
  const ofWidth = ctx.measureText(of).width;
  const start = -(markWidth + ofWidth) / 2;
  ctx.font = `700 190px ${HAND}`;
  ctx.fillText(mark, start, 40);
  ctx.font = `700 120px ${HAND}`;
  ctx.fillText(of, start + markWidth, 40);
  if (found === total) {
    // full marks get a ring round them
    ctx.strokeStyle = COLOUR.red;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(0, -18, (markWidth + ofWidth) / 2 + 60, 118, 0, 0.1, Math.PI * 2 + 0.35);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = COLOUR.graphite;
  ctx.textAlign = 'center';
  ctx.font = `400 46px ${HAND}`;
  const whose = by ? `${by}’s page: ` : '';
  const all = sums > found ? `, ${sums} sums in all` : '';
  ctx.fillText(`${whose}numbers found from 0 to ${total - 1}${all}`, WIDTH / 2, 520);
  ctx.textAlign = 'left';
}

/**
 * @param {object} what  { kind: 'sum', n, text, by } or { kind: 'score', found, total, sums, by }
 * @param {string} site  shown in the corner, or '' for nothing
 * @returns {Promise<Blob>} a PNG
 */
export async function drawPicture(what, site = '') {
  await fontsReady();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  paper(ctx);
  if (what.kind === 'sum') drawSum(ctx, what);
  else drawScore(ctx, what);
  footer(ctx, site);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png');
  });
}
