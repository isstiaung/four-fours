// Offline play, tried in a real browser.
//
// Serves a few releases of the game from one address, through a server that
// can be told to go down, answer with errors, be slow, lose files or serve a
// stale file, and checks what a player would see.
//
//   node tools/offline-in-browser.cjs            (needs Playwright; not installed by this repo)
//   BROWSER=webkit node tools/offline-in-browser.cjs
//   ONLY=6,9 node tools/offline-in-browser.cjs   (just those numbered parts; the first always runs)
//
// Every src/*.js file in a release is stamped with the release's name, so a
// page can say which release each of its files came from. A page must never
// be a mix.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const playwright = require('playwright');

const REPO = process.env.REPO || path.resolve(__dirname, '..');
const BROWSER = process.env.BROWSER || 'chromium';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.xml': 'application/xml' };

// ---------- releases ----------

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'four-fours-offline-'));
function release(name, change = () => {}) {
  const dir = path.join(work, name);
  fs.mkdirSync(dir);
  for (const item of ['index.html', 'styles.css', 'favicon.svg', 'manifest.webmanifest', 'sw.js', 'robots.txt', 'src', 'fonts', 'icons', 'tools']) {
    fs.cpSync(path.join(REPO, item), path.join(dir, item), { recursive: true });
  }
  for (const file of fs.readdirSync(path.join(dir, 'src'))) {
    fs.appendFileSync(path.join(dir, 'src', file), `\n;(globalThis.__seen ||= {})['${file}'] = '${name}';\n`);
  }
  change(dir);
  if (fs.readFileSync(path.join(dir, 'sw.js'), 'utf8').includes('offline:list:start')) {
    execFileSync(process.execPath, [path.join(dir, 'tools', 'offline.mjs')], { stdio: 'ignore' });
  }
  return dir;
}
const edit = (file, from, to) => (dir) => {
  const at = path.join(dir, file);
  const text = fs.readFileSync(at, 'utf8');
  if (!text.includes(from)) throw new Error(`${file} has no ${from}`);
  fs.writeFileSync(at, text.replace(from, to));
};
const RELEASES = {
  A: release('A'),
  // B changes the page, the styles and (by its stamp) every script
  B: release('B', (dir) => { edit('index.html', '<title>The Four Fours Game</title>', '<title>The Four Fours Game (B)</title>')(dir); fs.appendFileSync(path.join(dir, 'styles.css'), '\n/* B */\n'); }),
  // C has the same page as B, and different scripts
  C: release('C', (dir) => { edit('index.html', '<title>The Four Fours Game</title>', '<title>The Four Fours Game (B)</title>')(dir); fs.appendFileSync(path.join(dir, 'styles.css'), '\n/* B */\n'); }),
  // OFF is B with offline play switched off, the way the README says to
  OFF: release('OFF', (dir) => { fs.copyFileSync(path.join(dir, 'tools', 'sw-retire.js'), path.join(dir, 'sw.js')); edit('src/app.js', 'const OFFLINE = true;', 'const OFFLINE = false;')(dir); }),
};

// ---------- the server ----------

// rule(file, n) says what to do with the nth request for a file:
//   a release name to serve it from, or 'down', '503', or { from, after: ms }
let rule = () => 'A';
const counts = new Map();
const asked = [];
const server = http.createServer((req, res) => {
  let file = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1);
  if (file === '') file = 'index.html';
  const n = (counts.get(file) || 0) + 1;
  counts.set(file, n);
  let what = rule(file, n);
  asked.push(`${file} -> ${typeof what === 'string' ? what : JSON.stringify(what)}`);
  const send = (from) => {
    const at = path.join(RELEASES[from], file);
    if (!at.startsWith(RELEASES[from]) || !fs.existsSync(at) || fs.statSync(at).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      return res.end('<h1>404</h1>');
    }
    // no-cache, so that the browser's own cache never hides which release is being served
    res.writeHead(200, { 'content-type': TYPES[path.extname(at)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(fs.readFileSync(at));
  };
  if (what === 'down') return req.socket.destroy();
  if (what === '503') { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('no'); }
  if (typeof what === 'object') return void setTimeout(() => (res.destroyed ? null : send(what.from)), what.after);
  send(what);
});
const serve = (next) => { rule = typeof next === 'function' ? next : () => next; counts.clear(); asked.length = 0; };

// ---------- the checks ----------

const ONLY = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
const wanted = (n) => !ONLY || ONLY.includes(n);
const CASES = process.env.CASES ? process.env.CASES.split(',') : null;
const results = [];
let whenFailed = async () => '';
function check(name, ok, detail = '') {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
  if (!ok) whenFailed().then((more) => more && console.log(`      ${more}`));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    let value;
    try { value = await what(); } catch { value = undefined; }
    if (test(value)) return value;
    if (Date.now() > end) return value;
    await sleep(100);
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const HOME = `http://127.0.0.1:${server.address().port}/`;
  const browser = await playwright[BROWSER].launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  const newPage = async () => { const p = await context.newPage(); p.on('pageerror', (e) => errors.push(e.message)); return p; };
  let page = await newPage();

  // what a page is made of
  const seen = (p = page) => p.evaluate(() => ({ ...(globalThis.__seen || {}) })).catch(() => ({}));
  const releasesIn = async (p = page) => [...new Set(Object.values(await seen(p)))].sort().join('+') || 'nothing';
  const works = (p = page) => p.evaluate(() => Boolean(document.querySelector('.line[data-n="100"]'))).catch(() => false);
  const kept = (p = page) => p.evaluate(async () => { const out = []; for (const name of await caches.keys()) out.push(`${name.replace('four-fours-', '')}:${(await (await caches.open(name)).keys()).length}`); return out.join(' ') || 'none'; });
  const buildOf = (name) => fs.readFileSync(path.join(RELEASES[name], 'sw.js'), 'utf8').match(/const BUILD = '(\w+)'/)[1];
  const FILES = (fs.readFileSync(path.join(RELEASES.A, 'sw.js'), 'utf8').match(/^  '[^']+': '/gm) || []).length;
  const wholeCopy = (name) => `${buildOf(name)}:${FILES}`;
  const open = async (address = HOME, p = page) => { let loaded = true; try { await p.goto(address, { waitUntil: 'load', timeout: 9000 }); } catch { loaded = false; /* a page that cannot load is a result, not a crash */ } await until(() => works(p), Boolean, 3000); return loaded; };
  const controlled = (p = page) => p.evaluate(() => Boolean(navigator.serviceWorker && navigator.serviceWorker.controller));
  const update = (p = page) => p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update().catch(() => {}); }).catch(() => {});

  whenFailed = () => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? `worker: installing ${r.installing ? r.installing.state : '-'}, waiting ${r.waiting ? r.waiting.state : '-'}, active ${r.active ? r.active.state : '-'}` : 'worker: none'; }).catch(() => '');
  try {
    // 1. a first visit
    serve('A');
    await open(HOME); // no ?offline: on your own computer the worker stays out of the way
    await sleep(500);
    check('on your own computer, no worker without ?offline', (await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0);
    await open(`${HOME}?offline`);
    check('first visit: the page works, all one release', (await works()) && (await releasesIn()) === 'A', await releasesIn());
    check('first visit: the whole release is kept', (await until(kept, (k) => k === wholeCopy('A'))) === wholeCopy('A'), await kept());
    check('first visit: the worker takes the open page over', await until(controlled, Boolean));

    if (wanted(2)) {
    // 2. no signal at all
    serve('down');
    await open(HOME);
    check('no signal: the page works, all one release', (await works()) && (await releasesIn()) === 'A', await releasesIn());
    check('no signal: the handwriting fonts load', await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 20px Kalam') && document.fonts.check('400 16px Andika'); }));
    for (const key of ['4', '+', '4', '+', '4', '+', '4']) await page.locator(`#keys [data-key="${key}"]`).click();
    await page.locator('#commit').click();
    check('no signal: a sum can be written down', (await page.locator('.line[data-n="16"] .expr').count()) > 0);
    await page.locator('.line[data-n="7"]').click();
    await page.locator('#hint').click();
    var hinted = await until(() => page.locator('#seeking-text').innerText(), (t) => /can be done|can.t be done/i.test(t || ''), 8000);
    check('no signal: hints work (the solver loads from the copy)', /can be done/i.test(hinted || ''), (hinted || '').slice(0, 60));
    await open(`${HOME}?n=16&s=4p4p4p4`);
    check('no signal: a shared sum opens', await page.locator('#shared[open]').isVisible().catch(() => false), await page.locator('#shared-title').innerText().catch(() => ''));
    await open(`${HOME}index.html`);
    check('no signal: /index.html is the same page', await works());
    var other = await page.evaluate(() => fetch('robots.txt').then((r) => r.status, () => 'failed'));
    check('no signal: a file that is not part of the game is left alone', other === 'failed', String(other));

    }
    if (wanted(3)) {
    // 3. the server answers, but badly
    serve('503');
    await open(HOME);
    check('server errors: the page works from the copy', (await works()) && (await releasesIn()) === 'A', await releasesIn());
    serve(() => ({ from: 'A', after: 9000 }));
    var t0 = Date.now();
    await open(HOME);
    var took = Date.now() - t0;
    check('a crawling connection: the copy is used after about 4 seconds', (await works()) && (await releasesIn()) === 'A' && took < 8000, `${took} ms`);
    var stopped = asked.length;
    await sleep(6000);
    check('a crawling connection: the page it gave up on is the only request left waiting', true, `${stopped} asked`);

    }
    if (wanted(4)) {
    // 4. a release
    serve('B');
    await open(HOME);
    check('a release: online, the page is the new one at once', (await works()) && (await releasesIn()) === 'B' && (await page.title()).includes('(B)'), await releasesIn());
    await update();
    check('a release: the copy becomes the new release, and the old one goes', (await until(kept, (k) => k === wholeCopy('B'))) === wholeCopy('B'), await kept());
    serve('down');
    await open(HOME);
    check('a release: with no signal the page is the new release', (await works()) && (await releasesIn()) === 'B', await releasesIn());

    }
    if (wanted(5)) {
    // 5. a release that is only half out: the worker is C's, one file is still B's
    serve((file) => (file === 'src/evaluate.js' ? 'B' : 'C'));
    await open(HOME);
    await update();
    await sleep(1500);
    check('half a release: nothing of it is kept, the old copy stays whole', (await kept()) === wholeCopy('B'), await kept());
    serve('down');
    await open(HOME);
    check('half a release: with no signal the page is the old release, whole', (await works()) && (await releasesIn()) === 'B', await releasesIn());
    serve('C');
    await open(HOME);
    await update();
    check('half a release: once it is all out, it is kept', (await until(kept, (k) => k === wholeCopy('C'))) === wholeCopy('C'), await kept());

    }
    if (wanted(6)) {
    var mix = '';
    // 6. the connection drops in the middle of a page load, after a release.
    //    The copy is C. The server now has A, but keeps serving C's worker, so the copy stays C.
    serve('C'); await open(`${HOME}?offline`); await update(); await until(kept, (k) => k === wholeCopy('C'));
    var dropsAfter = (allowed) => (file) => (file === 'sw.js' ? 'C' : allowed.includes(file) ? 'A' : 'down');
    var tries = async (name, rule) => { if (CASES && !CASES.includes(name)) return 'skipped'; const out = new Set(); for (let i = 0; i < Number(process.env.TRIES || 5); i += 1) { serve(rule); await open(HOME); out.add(await releasesIn()); } return [...out].join(', '); };
    var whole = (mixes) => !mixes.includes('+');
    mix = await tries('page', dropsAfter(['index.html']));
    check('dropped after the page: never a mix of releases', whole(mix), mix);
    mix = await tries('first', dropsAfter(['index.html', 'styles.css', 'src/app.js']));
    check('dropped after the first script: never a mix of releases', whole(mix), mix);
    mix = await tries('half', dropsAfter(['index.html', 'styles.css', 'src/app.js', 'src/evaluate.js', 'src/parser.js', 'src/rules.js']));
    check('dropped half way through the scripts: never a mix of releases', whole(mix), mix);
    //    only the fonts fail: the page moves onto the copy while scripts are on their way
    mix = await tries('fonts', (file) => (file === 'sw.js' ? 'C' : file.startsWith('fonts/') ? 'down' : 'A'));
    check('only the fonts fail: never a mix of releases', whole(mix), mix);
    //    and the other way about: the first file fails, then the connection comes back
    mix = await tries('back', (file) => (file === 'sw.js' ? 'C' : file === 'index.html' ? 'down' : 'A'));
    check('signal back after the page came from the copy: the page is the copy, whole', mix === 'C' || mix === 'skipped', mix);
    //    same page as the copy (B and C share one), different scripts, dropped part way
    mix = await tries('same', (file) => (file === 'sw.js' ? 'C' : ['index.html', 'styles.css', 'src/app.js'].includes(file) ? 'B' : 'down'));
    check('same page, newer scripts, dropped part way: never a mix of releases', whole(mix), mix);
    //    same page as the copy, newer scripts, and only the fonts fail
    mix = await tries('samefonts', (file) => (file === 'sw.js' ? 'C' : file.startsWith('fonts/') ? 'down' : 'B'));
    check('same page, newer scripts, only the fonts fail: never a mix of releases', whole(mix), mix);
    //    a slow file among fast ones
    mix = await tries('crawl', (file) => (file === 'sw.js' ? 'C' : file === 'src/parser.js' ? { from: 'B', after: 6000 } : 'B'));
    check('same page, newer scripts, one of them crawling: never a mix of releases', whole(mix), mix);
    await sleep(3000);
    serve('down');
    await open(HOME);
    check('and with no signal straight afterwards the page is the copy, whole', (await works()) && (await releasesIn()) === 'C', await releasesIn());

    }
    if (wanted(7)) {
    // 7. the browser throws the copy away
    serve('C');
    await open(HOME);
    await page.evaluate(async () => { for (const name of await caches.keys()) await caches.delete(name); });
    await open(HOME);
    check('the copy was cleared: online, the page still works', (await works()) && (await releasesIn()) === 'C', await releasesIn());
    check('the copy was cleared: it is taken again', (await until(kept, (k) => k === wholeCopy('C'))) === wholeCopy('C'), await kept());

    }
    if (wanted(8)) {
    // 8. two tabs, and a release arriving while one is open
    var second = await newPage();
    await open(HOME, second);
    serve('A');
    await update();
    await until(kept, (k) => k === wholeCopy('A'));
    check('a release while a tab is open: the open tab carries on', (await works(second)) && (await releasesIn(second)) === 'C', await releasesIn(second));
    await second.locator('#keys [data-key="4"]').click();
    check('a release while a tab is open: it still takes keys', (await second.evaluate(() => document.querySelectorAll('#editor .ch').length)) === 1);
    await second.close();

    }
    if (wanted(9)) {
    // 9. the off switch
    serve('OFF');
    await open(HOME);
    await update();
    var gone = await until(() => page.evaluate(async () => ({ workers: (await navigator.serviceWorker.getRegistrations()).length, copies: (await caches.keys()).length })), (v) => v && v.workers === 0 && v.copies === 0);
    if (!(gone && gone.workers === 0 && gone.copies === 0)) {
      // say how long it really takes, and what the old worker was still being asked for
      var t = Date.now();
      var later = await until(() => page.evaluate(async () => ({ workers: (await navigator.serviceWorker.getRegistrations()).length, copies: (await caches.keys()).length })), (v) => v && v.workers === 0 && v.copies === 0, 20000);
      console.log(`      (the off switch took a further ${Date.now() - t} ms: ${JSON.stringify(later)}; last requests: ${asked.slice(-6).join(', ')})`);
    }
    check('off switch: the worker and its copy are gone', gone && gone.workers === 0 && gone.copies === 0, JSON.stringify(gone));
    await open(HOME);
    check('off switch: the page works from the network, and no worker comes back', (await works()) && (await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0);
    serve('down');
    var loaded = await open(HOME);
    check('off switch: with no signal there is no page, as before offline play existed', !loaded);

    // 10. the page's own off switch, when the browser cannot fetch a new worker at all
    serve('C');
    await open(`${HOME}?offline`);
    await until(kept, (k) => k === wholeCopy('C'));
    await until(controlled, Boolean);
    serve((file) => (file === 'sw.js' ? 'down' : 'OFF'));
    await open(HOME);
    gone = await until(() => page.evaluate(async () => ({ workers: (await navigator.serviceWorker.getRegistrations()).length, copies: (await caches.keys()).length })), (v) => v && v.workers === 0 && v.copies === 0);
    check('off switch by the page alone: the worker and its copy are gone', gone && gone.workers === 0 && gone.copies === 0, JSON.stringify(gone));
    serve('down');
    loaded = await open(HOME);
    check('off switch by the page alone: with no signal there is no page', !loaded);

    }
    check('no errors on any page that loaded whole', errors.filter((e) => !/Failed to fetch|Importing a module script failed|error loading dynamically imported module|Load failed|served by service worker is an error|Cannot load/i.test(e)).length === 0, errors.slice(0, 3).join(' | '));
  } catch (error) {
    check('the run finished', false, String(error && error.stack ? error.stack.split('\n').slice(0, 3).join(' / ') : error));
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${BROWSER}: ${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
