import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import { keptFiles, listBlock, blockIn } from '../tools/offline.mjs';

const at = (name) => new URL(`../${name}`, import.meta.url);
const read = (name) => readFileSync(at(name), 'utf8');

const worker = read('sw.js');
// Offline play can be switched off by putting the off switch in the worker's place.
const switchedOff = worker === read('tools/sw-retire.js');

test('the worker is still there', () => {
  // Browsers keep the last worker they were given. Deleting sw.js strands them with it.
  assert.ok(existsSync(at('sw.js')), 'sw.js must never be deleted: put tools/sw-retire.js in its place instead');
  assert.match(read('src/app.js'), /^const OFFLINE = (true|false);$/m);
  const on = /^const OFFLINE = true;$/m.test(read('src/app.js'));
  assert.equal(on, !switchedOff, 'OFFLINE in src/app.js and the worker in sw.js must be switched together');
});

test('the list of kept files in sw.js is up to date', { skip: switchedOff }, () => {
  assert.equal(blockIn(worker), listBlock(), 'a file the game needs has changed: run `npm run offline`');
});

test('everything the game loads is on the list', { skip: switchedOff }, () => {
  const kept = new Set(keptFiles().map(([, file]) => file));
  const wanted = new Set();

  const page = read('index.html');
  for (const [, path] of page.matchAll(/<(?:link|script)\b[^>]*\b(?:href|src)="([^"#?]+)"/g)) {
    if (!/^[a-z]+:/.test(path)) wanted.add(path);
  }
  for (const [, path] of read('styles.css').matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) wanted.add(path);
  for (const name of readdirSync(at('src/'))) {
    if (!name.endsWith('.js')) continue;
    wanted.add(`src/${name}`);
    const code = read(`src/${name}`);
    const asked = [
      ...code.matchAll(/\bfrom\s+'(\.[^']+)'/g),
      ...code.matchAll(/\bimport\(\s*'(\.[^']+)'/g),
      ...code.matchAll(/new URL\(\s*'(\.[^']+)'\s*,\s*import\.meta\.url/g),
    ];
    for (const [, path] of asked) wanted.add(new URL(path, 'file:///src/').pathname.slice(1));
  }

  // Icons are for the home screen, not for playing, and the canonical link is an address, not a file.
  const notNeeded = (path) => path.startsWith('icons/');
  for (const path of wanted) {
    if (!notNeeded(path)) assert.ok(kept.has(path), `${path} is loaded by the game but not kept for offline`);
  }
  for (const path of kept) assert.ok(existsSync(at(path)), `${path} is on the list but is not a file`);
});

test('the worker is one file, and the off switch answers nothing', () => {
  for (const name of ['sw.js', 'tools/sw-retire.js']) {
    const code = read(name);
    assert.doesNotMatch(code, /importScripts|^\s*import\s|\bimport\(/m, `${name} must not import anything`);
  }
  const retire = read('tools/sw-retire.js');
  assert.doesNotMatch(retire, /addEventListener\('fetch'/);
  assert.match(retire, /registration\.unregister\(\)/);
  assert.match(retire, /caches\.delete/);
  // Both must agree on what the kept copies are called, or the off switch leaves them behind.
  assert.match(retire, /'four-fours-'/);
  if (!switchedOff) assert.match(worker, /const PREFIX = 'four-fours-';/);
});

test('the app can be put on a home screen', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.name, 'The Four Fours Game');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');

  const sizeOf = (file) => {
    const png = readFileSync(at(file));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', `${file} is not a PNG`);
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  for (const icon of manifest.icons) assert.equal(sizeOf(icon.src), icon.sizes, icon.src);
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && !icon.purpose));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));

  const page = read('index.html');
  assert.match(page, /<link rel="manifest" href="manifest\.webmanifest"/);
  assert.match(page, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon\.png"/);
  assert.equal(sizeOf('icons/apple-touch-icon.png'), '180x180');
});
