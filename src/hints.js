// Asks the solver for answers, once per set of rules and page length.

import { rulesKey } from './rules.js';

let worker = null;
let nextId = 1;
const waiting = new Map(); // id -> resolve
const cache = new Map(); // key -> Promise<Map<number, string>>

function startWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./solver-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (event) => {
    const resolve = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    if (resolve) resolve(new Map(event.data.answers));
  };
  worker.onerror = () => {
    // The worker could not start (an old browser, say): solve here instead.
    worker = null;
    for (const [id, resolve] of waiting) {
      waiting.delete(id);
      resolve(null);
    }
  };
  return worker;
}

async function solveHere(rules, max) {
  const { solve } = await import('./solver.js');
  await new Promise((resolve) => setTimeout(resolve, 0));
  return solve(rules, max);
}

/** @returns {Promise<Map<number, string>>} a way to make each number that has one */
export function answersFor(rules, max) {
  const key = `${rulesKey(rules)}:${max}`;
  if (cache.has(key)) return cache.get(key);

  const promise = new Promise((resolve) => {
    let w;
    try {
      w = startWorker();
    } catch {
      resolve(null);
      return;
    }
    const id = nextId;
    nextId += 1;
    waiting.set(id, resolve);
    w.postMessage({ id, rules: { ...rules }, max });
  }).then((answers) => answers || solveHere(rules, max));

  cache.set(key, promise);
  return promise;
}
