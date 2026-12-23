// Turns a tree into the way it would be written by hand: a root sign with its
// bar over the top, powers raised, a bar over a repeating digit.

import { parse } from './parser.js';

// The handwriting font has no √ or Γ, so both are drawn as pen strokes.
export const RADICAL =
  '<svg class="radical" viewBox="0 0 10 20" preserveAspectRatio="none" aria-hidden="true"><path d="M0.8 12.5 L3 11 L5.6 18.6 L10 1"/></svg>';
export const GAMMA =
  '<svg class="gamma" viewBox="0 0 10 16" aria-hidden="true"><path d="M2.6 15 C2.2 10.5 2.3 5.5 2.7 1.6 C5 1.3 7.2 1.3 9.2 1.7"/></svg>';

const LOOSE_RADICAL = RADICAL.replace('class="radical"', 'class="radical is-loose"');
const MANY_ROOTS = 5;

const bare = (node) => (node.type === 'group' ? node.a : node);

function numberHTML(node) {
  if (!node.repeating) return node.text;
  const frac = node.frac;
  return `${node.int}.${frac.slice(0, -1)}<span class="rep">${frac.slice(-1)}</span>`;
}

export function toHTML(node) {
  switch (node.type) {
    case 'num':
      return numberHTML(node);
    case 'group':
      return `(${toHTML(node.a)})`;
    case 'neg':
      return `−${toHTML(node.a)}`;
    case 'bin':
      if (node.op === '^') return `${toHTML(node.a)}<sup>${toHTML(bare(node.b))}</sup>`;
      if (node.implicit) return toHTML(node.a) + toHTML(node.b);
      return `${toHTML(node.a)}<span class="op">${node.op}</span>${toHTML(node.b)}`;
    case 'log':
      return `log<sub>${toHTML(bare(node.base))}</sub>(${toHTML(bare(node.a))})`;
    case 'pre':
      if (node.op === '√') {
        // A long stack of roots is written the way a person would: √√…√4, with a count.
        let depth = 1;
        let inner = node.a;
        while (inner.type === 'pre' && inner.op === '√') {
          depth += 1;
          inner = inner.a;
        }
        const last = `<span class="root">${RADICAL}<span class="radicand">${toHTML(bare(inner))}</span></span>`;
        if (depth >= MANY_ROOTS) {
          return `<span class="roots">${LOOSE_RADICAL}${LOOSE_RADICAL}…${last}<span class="roots-count">${depth} roots</span></span>`;
        }
        return `<span class="root">${RADICAL}<span class="radicand">${toHTML(bare(node.a))}</span></span>`;
      }
      if (node.op === 'Γ') return `${GAMMA}(${toHTML(bare(node.a))})`;
      return `!${toHTML(node.a)}`;
    case 'post':
      return `${toHTML(node.a)}${node.op}`;
    default:
      return '';
  }
}

/** HTML for a sum already known to be valid. */
export function sumHTML(text) {
  return toHTML(parse(text));
}

/** A version of a sum that reads sensibly aloud. */
export function spoken(text) {
  return text
    .replace(/…/g, ' repeating')
    .replace(/√/g, ' root ')
    .replace(/Γ/g, ' gamma ')
    .replace(/L/g, ' log base ')
    .replace(/\^/g, ' to the power ')
    .replace(/×/g, ' times ')
    .replace(/÷/g, ' divided by ')
    .replace(/−/g, ' minus ')
    .replace(/\+/g, ' plus ')
    .replace(/\s+/g, ' ')
    .trim();
}
