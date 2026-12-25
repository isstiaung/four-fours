// The offline worker, run here with a pretend browser around it, so that the
// order in which a page's requests are answered can be chosen exactly.
//
// The rule being tested: a page is one release, whole. Whatever order things
// happen in, a page must never be given a file that differs from the kept copy
// and also a file out of the kept copy.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { keptFiles } from '../tools/offline.mjs';

const at = (name) => new URL(`../${name}`, import.meta.url);
const code = readFileSync(at('sw.js'), 'utf8');
const switchedOff = code === readFileSync(at('tools/sw-retire.js'), 'utf8');

const HOME = 'https://example.test/';
const onDisk = new Map(keptFiles().map(([name, file]) => [name, readFileSync(at(file))]));
const TYPES = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2' };
const typeOf = (name) => TYPES[name.split('.').pop()] || 'text/html';

const theFile = (name) => new Response(onDisk.get(name), { status: 200, headers: { 'content-type': typeOf(name) } });
const aNewerFile = (name) => new Response(Buffer.concat([onDisk.get(name), Buffer.from('\n/* newer */')]), { status: 200 });

/** Let everything that is ready to happen, happen. */
async function settle() {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** A worker with a pretend browser around it. */
function startWorker() {
  const handlers = {};
  const stores = new Map(); // cache name -> Map(address -> { body, type })
  const timers = [];
  const calls = []; // what the worker has asked the network for: { name, give(response), fail() }

  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(url, response) {
          store.set(String(url).split('?')[0], { body: Buffer.from(await response.arrayBuffer()), type: response.headers.get('content-type') });
        },
      };
    },
    async match(url, { cacheName }) {
      const hit = stores.has(cacheName) ? stores.get(cacheName).get(String(url).split('?')[0]) : undefined;
      return hit ? Object.assign(new Response(hit.body, { status: 200 }), { fromTheCopy: true }) : undefined;
    },
    async keys() {
      return [...stores.keys()];
    },
    async has(name) {
      return stores.has(name);
    },
    async delete(name) {
      return stores.delete(name);
    },
  };

  const sandbox = {
    self: {
      location: { href: `${HOME}sw.js` },
      addEventListener: (type, handler) => {
        handlers[type] = handler;
      },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches,
    fetch: (request) => {
      const url = typeof request === 'string' || request instanceof URL ? String(request) : request.url;
      let name = new URL(url).pathname.slice(1);
      if (name === '' || name === 'index.html') name = './';
      return new Promise((resolve, reject) => {
        calls.push({ name, give: resolve, fail: () => reject(new TypeError('no network')) });
      });
    },
    // SHA-256, worked out at once so that a test decides when things happen
    crypto: { subtle: { digest: async (kind, data) => createHash('sha256').update(Buffer.from(data)).digest() } },
    setTimeout: (run) => timers.push(run),
    Response,
    Headers,
    URL,
    AbortController,
    console,
  };
  vm.runInNewContext(code, sandbox, { filename: 'sw.js' });

  let ids = 0;
  const ask = (name, clientId, { page = false, withId = true } = {}) => {
    const event = {
      request: { url: HOME + (name === './' ? '' : name), method: 'GET', mode: page ? 'navigate' : 'cors', headers: new Headers() },
      clientId: page ? '' : clientId,
      resultingClientId: page && withId ? clientId : '',
      respondWith(answer) {
        this.answer = Promise.resolve(answer);
      },
      waitUntil() {},
    };
    handlers.fetch(event);
    return event.answer;
  };

  return {
    calls,
    stores,
    timers,
    ask,
    newId: () => `client-${(ids += 1)}`,
    /** The network's next waiting request for a file. */
    waiting: (name) => calls.find((call) => call.name === name && !call.done),
    async install(serve = theFile) {
      let outcome;
      const done = new Promise((resolve) => {
        handlers.install({ waitUntil: (work) => work.then(() => resolve('kept'), (error) => resolve(`failed: ${error.message}`)) });
      });
      await settle();
      for (const call of calls.splice(0)) {
        const response = serve(call.name);
        if (response) call.give(response);
        else call.fail();
      }
      outcome = await done;
      return outcome;
    },
  };
}

/** Where an answer came from: the copy, the network with the copy's own file, or the network with another. */
async function kindOf(answer, name) {
  let response;
  try {
    response = await answer;
  } catch {
    return 'nothing';
  }
  if (!response || response.type === 'error' || !response.ok) return 'nothing';
  if (response.fromTheCopy) return 'copy';
  const body = Buffer.from(await response.clone().arrayBuffer());
  return body.equals(onDisk.get(name)) ? 'network, same' : 'network, differs';
}

const oneRelease = (kinds) => !(kinds.includes('copy') && kinds.includes('network, differs'));

test('the copy is kept whole or not at all', { skip: switchedOff }, async () => {
  const good = startWorker();
  assert.equal(await good.install(), 'kept');
  assert.equal(good.stores.size, 1);
  assert.equal([...good.stores.values()][0].size, onDisk.size);

  const stale = startWorker();
  assert.match(await stale.install((name) => (name === 'src/evaluate.js' ? aNewerFile(name) : theFile(name))), /^failed: src\/evaluate\.js is not the file/);
  assert.equal(stale.stores.size, 0, 'a release with one wrong file left something behind');

  const missing = startWorker();
  assert.match(await missing.install((name) => (name === 'styles.css' ? new Response('', { status: 404 }) : theFile(name))), /^failed: styles\.css: 404/);
  assert.equal(missing.stores.size, 0);

  const cutOff = startWorker();
  assert.match(await cutOff.install((name) => (name === 'fonts/kalam-400.woff2' ? null : theFile(name))), /^failed/);
  assert.equal(cutOff.stores.size, 0);
});

test('with no network, every file comes from the copy, and a shared sum finds the page', { skip: switchedOff }, async () => {
  const worker = startWorker();
  await worker.install();
  const id = worker.newId();
  const page = worker.ask('./?n=16&s=4p4p4p4', id, { page: true });
  await settle();
  worker.waiting('./').fail();
  assert.equal(await kindOf(page, './'), 'copy');
  // the page is on the copy now, so its files don't wait for the network at all
  const script = worker.ask('src/app.js', id);
  await settle();
  assert.equal(await kindOf(script, 'src/app.js'), 'copy');
  assert.equal(worker.waiting('src/app.js'), undefined, 'a page on the copy still asked the network');
});

test('while the network answers, nothing comes from the copy', { skip: switchedOff }, async () => {
  const worker = startWorker();
  await worker.install();
  const id = worker.newId();
  const asked = ['./', 'styles.css', 'src/app.js', 'src/evaluate.js'].map((name) => [name, worker.ask(name, id, { page: name === './' })]);
  await settle();
  for (const [name] of asked) worker.waiting(name).give(aNewerFile(name));
  for (const [name, answer] of asked) assert.equal(await kindOf(answer, name), 'network, differs');
});

test('a page is one release, in whatever order its requests are answered', { skip: switchedOff }, async () => {
  // The page arrives, then three files are asked for at once: a script, another script and a font.
  // Each can come back as the copy's own file, as a newer one, or not at all, and in any order.
  const files = ['src/app.js', 'src/evaluate.js', 'fonts/kalam-400.woff2'];
  const outcomes = ['same', 'differs', 'fails'];
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  let tried = 0;

  for (const pageComes of outcomes) {
    for (const withId of [true, false]) {
      for (const a of outcomes) for (const b of outcomes) for (const c of outcomes) {
        for (const order of orders) {
          const worker = startWorker();
          await worker.install();
          const id = worker.newId();
          const happens = { './': pageComes, [files[0]]: a, [files[1]]: b, [files[2]]: c };
          const finish = (name) => {
            const call = worker.waiting(name);
            if (!call) return; // already answered from the copy without asking
            call.done = true;
            if (happens[name] === 'same') call.give(theFile(name));
            else if (happens[name] === 'differs') call.give(aNewerFile(name));
            else call.fail();
          };

          const answers = [['./', worker.ask('./', id, { page: true, withId })]];
          await settle();
          finish('./');
          await settle();
          for (const name of files) answers.push([name, worker.ask(name, id)]);
          await settle();
          for (const i of order) {
            finish(files[i]);
            await settle();
          }
          // a late file, asked for once the others are in
          answers.push(['src/parser.js', worker.ask('src/parser.js', id)]);
          await settle();
          happens['src/parser.js'] = 'fails';
          finish('src/parser.js');
          await settle();

          const kinds = [];
          for (const [name, answer] of answers) kinds.push(await kindOf(answer, name));
          tried += 1;
          assert.ok(
            oneRelease(kinds),
            `a mix: page ${pageComes}, then ${files.map((f, i) => `${f} ${[a, b, c][i]}`).join(', ')}, answered in order ${order}` +
              ` (${withId ? 'page id known' : 'page id not given'}) gave ${kinds.join(' | ')}`,
          );
          // and offline play still works: if the page and everything else failed, it all came from the copy
          if ([pageComes, a, b, c].every((o) => o === 'fails')) assert.ok(kinds.every((kind) => kind === 'copy'), kinds.join(' | '));
        }
      }
    }
  }
  assert.equal(tried, 3 * 2 * 27 * 6);
});

test('a crawling network: the copy after a wait, and still one release', { skip: switchedOff }, async () => {
  const worker = startWorker();
  await worker.install();
  const id = worker.newId();
  const page = worker.ask('./', id, { page: true });
  await settle();
  worker.waiting('./').give(theFile('./'));
  const slow = worker.ask('src/app.js', id);
  const other = worker.ask('src/evaluate.js', id);
  await settle();
  // four seconds pass with no answer to either
  for (const run of worker.timers.splice(0)) run();
  await settle();
  assert.equal(await kindOf(slow, 'src/app.js'), 'copy');
  assert.equal(await kindOf(other, 'src/evaluate.js'), 'copy');
  assert.equal(await kindOf(page, './'), 'network, same');

  // nothing to fall back on (the page was a newer release): keep waiting for the network
  const second = startWorker();
  await second.install();
  const id2 = second.newId();
  const newPage = second.ask('./', id2, { page: true });
  await settle();
  second.waiting('./').give(aNewerFile('./'));
  await settle();
  const waits = second.ask('src/app.js', id2);
  await settle();
  for (const run of second.timers.splice(0)) run();
  await settle();
  second.waiting('src/app.js').give(aNewerFile('src/app.js'));
  assert.equal(await kindOf(waits, 'src/app.js'), 'network, differs');
  assert.equal(await kindOf(newPage, './'), 'network, differs');
});

test('requests that are not the game are left to the browser', { skip: switchedOff }, async () => {
  const worker = startWorker();
  await worker.install();
  assert.equal(worker.ask('robots.txt', worker.newId()), undefined);
  assert.equal(worker.ask('icons/icon-192.png', worker.newId()), undefined);
});
