// The Four Fours Game, kept for when there is no signal.
//
// This worker keeps one copy of the game's files. It always asks the network
// first and only falls back to its own copy when the network fails, answers
// with a server error, or takes too long. Nothing is ever served from the copy
// while the network is answering, so a release is never held back by it.
//
// Two rules keep the copy honest:
//
// 1. The copy is one release, whole. Every file is checked against the
//    fingerprint in the list below before any of it is kept. If one file is
//    missing or is not the file this worker was written for (a release half
//    way out, a stale copy at the edge), nothing is kept and the browser tries
//    again on a later visit.
// 2. A page is one release, whole. A page that was answered from the copy gets
//    the rest of its files from the copy. A page that the network answered with
//    a newer release than the copy is never patched up with files from the copy.
//
// A worker cannot be taken back once browsers have it: they keep the last one
// they were given. To switch all this off, see "Offline" in the README. Never
// delete this file.
//
// Keep it one file with no imports. Browsers skip their own cache for the
// worker file itself, but not for anything it imports.

// The files to keep, with the SHA-256 of each. `npm run offline` writes this
// block, and `npm test` fails when it is out of date.
// offline:list:start
const BUILD = '255f15fb8c5c';
const FILES = {
  './': 'c9ca01b357bcc59d9978c5a74a40a2cb4291485cdfe20fd5252e22f6ed1d9478',
  'styles.css': '9597efad09e92e04a3ac294c066e9f469af19dedf23a2b13dedd1acb5fa9707d',
  'favicon.svg': '66148a6f66f1dcc43cafb555678c25d983bcfe0ddd722a9f1193c1b6756b5930',
  'manifest.webmanifest': '733d3d4ff54eac78afc0566e29c44af69a2d382915e48afd9c2cab91e99fe54c',
  'src/app.js': 'bfde5e97e0cba6756ac1cc473beced5bdf162645108d306062b8b25cf5d17d59',
  'src/evaluate.js': '09852c9d58d2b0dfe16f8ce45021d9b0b0bc138cf0f0c02cb74c746fe2b3848b',
  'src/format.js': 'bfdfc04571be036b2bf7c6e97bf42472f498bb6e2f5840616fca1e2c6604bb6c',
  'src/guide.js': '82d015b8ef100976acf98f25a4e75a6a39f2ae04233cc91363753299009e5205',
  'src/hints.js': '6cea4f4a30cbd3b847d79efbe253961ab84195d6e54b4005847adad5aa280b3b',
  'src/parser.js': 'c87856b7a198279ba19164d53b1d6982cc55a5345ba078d0405f2371d1e603fd',
  'src/picture.js': 'd1eb5ee3c324c5c1e1c8d2a0635510de1dd0c39e0966ecc07674fa3f6f2e2079',
  'src/rules.js': 'e2cf1027a70404c9a1b3ab3a20593760b0e4af58ea9f36af176e58bfbfc57664',
  'src/share.js': '3facbd208e31f9f4f6b7eb4b8fafb7bf603233addc6523172e59c9f0467c7d30',
  'src/solver-worker.js': '175f51f88937741f50922dd78013c1481bbbc27c31354344423882187956b105',
  'src/solver.js': 'f0f5dd39bb20c48ba5292c42889e46f795c01b293ab26800718d7cca3b511bce',
  'src/store.js': '1880a42b13d30a150396dd18c8b18ca424918a662aed7295a2d86d11a1cf56a5',
  'fonts/andika-400.woff2': 'dd6bb7266c94cd2fc5d797886050e4bb17bf2375c26b3f28c8474018d8c81b73',
  'fonts/andika-700.woff2': '61c90acb5f966627a0970d5742df8d9a212c2528f88caeed3cb7832234c7ee99',
  'fonts/kalam-400.woff2': '954410601a823f37e219f7930b7446f86afa15621326a7078d56fb9c910135cb',
  'fonts/kalam-700.woff2': '252063af6ade8b9a744cde4ddad0fc21ea53b8ba711eed121a0c2e8610ea9c93',
};
// offline:list:end

const PREFIX = 'four-fours-';
const KEPT = PREFIX + BUILD;
const SLOW_MS = 4000;
const ROOT = new URL('./', self.location.href);

/** The name a request goes by in FILES, or null if it isn't one of the kept files. */
function nameOf(url) {
  const { origin, pathname } = new URL(url);
  if (origin !== ROOT.origin || !pathname.startsWith(ROOT.pathname)) return null;
  let name = pathname.slice(ROOT.pathname.length);
  // The page goes by two addresses, and a shared sum adds a query to either.
  if (name === '' || name === 'index.html') name = './';
  return Object.prototype.hasOwnProperty.call(FILES, name) ? name : null;
}

async function fingerprint(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Fetch every file, check every one, and only then keep them. All or nothing. */
async function keepFiles() {
  const fetched = await Promise.all(
    Object.keys(FILES).map(async (name) => {
      const response = await fetch(new URL(name, ROOT), { cache: 'no-cache' });
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      const body = await response.arrayBuffer();
      if ((await fingerprint(body)) !== FILES[name]) throw new Error(`${name} is not the file this worker was written for`);
      const headers = new Headers();
      const type = response.headers.get('content-type');
      if (type) headers.set('content-type', type);
      return [name, new Response(body, { status: 200, headers })];
    }),
  );
  try {
    const cache = await caches.open(KEPT);
    await Promise.all(fetched.map(([name, response]) => cache.put(new URL(name, ROOT), response)));
  } catch (error) {
    await caches.delete(KEPT); // never leave half a copy behind
    throw error;
  }
}

function fromKept(name) {
  // Not caches.open: that would make an empty copy as a side effect.
  return caches.match(new URL(name, ROOT), { cacheName: KEPT, ignoreVary: true, ignoreSearch: true });
}

self.addEventListener('install', (event) => {
  // Take over as soon as the copy is whole. Waiting for every tab to close
  // would leave an old copy in place for days, and nothing is served from the
  // copy while the network answers, so an open page loses nothing.
  event.waitUntil(keepFiles().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== KEPT) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// What is known about each open page: { kept, differs }.
//   kept   it has been given a file from the copy, so the rest come from the copy
//   differs  the network has given it a file that differs from the copy, so nothing may come from the copy
// The worker can be stopped and started again between a page's requests, which
// forgets this. A page then counts as neither, which is right for one that has
// finished loading: the game fetches all its code up front.
const pages = new Map();
const MOST_PAGES = 64;

const remember = (id, page) => {
  if (!id) return;
  pages.delete(id);
  pages.set(id, page);
  if (pages.size > MOST_PAGES) pages.delete(pages.keys().next().value);
};
// Pages whose own id wasn't given with the request for them (not every browser
// gives it). The next request from an id nobody knows is taken to be theirs.
let unclaimed = [];

function pageFor(event) {
  const now = Date.now();
  unclaimed = unclaimed.filter((entry) => now - entry.at < 60000);

  if (event.request.mode === 'navigate') {
    const page = { kept: false, differs: false };
    if (event.resultingClientId) remember(event.resultingClientId, page);
    else unclaimed.push({ page, at: now });
    return page;
  }

  let page = pages.get(event.clientId);
  if (!page) {
    const waiting = unclaimed.shift();
    page = waiting ? waiting.page : { kept: false, differs: false };
    remember(event.clientId, page);
  }
  // A worker the page starts sends its own requests under an id of its own.
  if (event.resultingClientId) remember(event.resultingClientId, page);
  return page;
}

const SLOW = Symbol('slow');
const wait = (ms) => new Promise((resolve) => setTimeout(() => resolve(SLOW), ms));

async function answer(request, name, page) {
  if (page.kept) {
    const kept = await fromKept(name);
    if (kept) return kept;
  }

  // A request given up on as too slow is left to finish by itself. Stopping it
  // (with an AbortController) was tried: it left this worker looking busy to the
  // browser, and a new release could not take over from it.
  const asked = fetch(request).then(
    (response) => response,
    () => null,
  );
  let response = await Promise.race([asked, wait(SLOW_MS)]);

  for (;;) {
    const slow = response === SLOW;
    const arrived = !slow && response !== null && response.ok;
    const same = arrived && (await fingerprint(await response.clone().arrayBuffer())) === FILES[name];
    const kept = same ? null : await fromKept(name);

    // Everything is in hand. From here to each return nothing waits, because
    // the page's other requests are being answered at the same moment and what
    // is known about the page must not change half way through deciding.
    if (same) return response; // the very file the copy holds, wherever it came from
    if (arrived) {
      // A file the copy doesn't have. If the page was moved onto the copy while
      // this was on its way, it gets the copy's file, to stay one release.
      if (page.kept && kept) return kept;
      page.differs = true;
      return response;
    }
    // The network failed, answered with an error, or is taking too long.
    if (kept && (page.kept || !page.differs)) {
      page.kept = true;
      return kept;
    }
    if (!slow) return response || Response.error();
    response = await asked; // nothing to fall back on: keep waiting, then decide again
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const name = nameOf(request.url);
  if (name === null) return; // not one of ours: the browser deals with it as usual

  const page = pageFor(event);
  event.respondWith(answer(request, name, page).catch(() => fetch(request)));

  // If the copy has gone missing (browsers clear storage), take it again.
  if (request.mode === 'navigate') {
    event.waitUntil(
      caches.has(KEPT).then((have) => (have ? null : keepFiles().catch(() => null))),
    );
  }
});
