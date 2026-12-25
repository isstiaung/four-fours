// Writes the list of files kept for offline play into sw.js, with a
// fingerprint of each, so that sw.js changes whenever any of them does.
// That change is what tells browsers there is a release to fetch.
//
//   npm run offline            write the list
//   node tools/offline.mjs --check   say whether it is up to date
//
// `npm test` makes the same check, so a pull request that changes the game
// without running this cannot be merged.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const START = '// offline:list:start';
const END = '// offline:list:end';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const inFolder = (folder, ending) =>
  readdirSync(new URL(folder, root))
    .filter((name) => name.endsWith(ending))
    .sort()
    .map((name) => folder + name);

/** Everything the game needs to run: [the name the worker knows it by, its file]. */
export function keptFiles() {
  return [
    ['./', 'index.html'],
    ['styles.css', 'styles.css'],
    ['favicon.svg', 'favicon.svg'],
    ['manifest.webmanifest', 'manifest.webmanifest'],
    ...inFolder('src/', '.js').map((file) => [file, file]),
    ...inFolder('fonts/', '.woff2').map((file) => [file, file]),
  ];
}

/** The block as it should stand in sw.js for the files as they are now. */
export function listBlock() {
  const lines = keptFiles().map(([name, file]) => [name, sha256(readFileSync(new URL(file, root)))]);
  const build = sha256(lines.map(([name, hash]) => `${name} ${hash}\n`).join('')).slice(0, 12);
  return [
    START,
    `const BUILD = '${build}';`,
    'const FILES = {',
    ...lines.map(([name, hash]) => `  '${name}': '${hash}',`),
    '};',
    END,
  ].join('\n');
}

/** The block as it stands in the worker now, or null if the markers are missing. */
export function blockIn(worker) {
  const from = worker.indexOf(START);
  const to = worker.indexOf(END);
  return from < 0 || to < from ? null : worker.slice(from, to + END.length);
}

// Run as a command, not imported by the tests. Real paths, because a folder
// reached through a link would otherwise look like a different file.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const path = new URL('sw.js', root);
  const worker = readFileSync(path, 'utf8');
  const old = blockIn(worker);
  if (old === null) {
    console.error('sw.js has no list to write. If offline play has been switched off, there is nothing to do.');
    process.exit(1);
  }
  const fresh = listBlock();
  if (process.argv.includes('--check')) {
    if (old !== fresh) {
      console.error('The offline list in sw.js is out of date. Run: npm run offline');
      process.exit(1);
    }
    console.log('The offline list in sw.js is up to date.');
  } else if (old === fresh) {
    console.log('The offline list in sw.js was already up to date.');
  } else {
    writeFileSync(path, worker.replace(old, fresh));
    console.log(`Wrote ${keptFiles().length} files into sw.js.`);
  }
}
