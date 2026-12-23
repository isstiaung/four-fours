// Runs the solver off the main thread so the page never stutters.

import { solve } from './solver.js';

self.onmessage = (event) => {
  const { id, rules, max } = event.data;
  const answers = solve(rules, max);
  self.postMessage({ id, answers: [...answers] });
};
