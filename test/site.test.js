import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

// The address is written down in four places. They have to agree.
const home = `https://${read('CNAME').trim()}/`;

test('search engines are pointed at the one page, at the address the site is served from', () => {
  const page = read('index.html');
  const canonical = page.match(/<link rel="canonical" href="([^"]+)"/);
  assert.ok(canonical, 'index.html has no canonical link');
  assert.equal(canonical[1], home);
  assert.doesNotMatch(page, /noindex/i);

  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: *\S/m, 'robots.txt keeps something out');
  assert.match(robots, new RegExp(`^Sitemap: ${home}sitemap\\.xml$`, 'm'));

  const places = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(places, [home]);
});

test('the page says what it is', () => {
  const page = read('index.html');
  assert.match(page, /<title>The Four Fours Game<\/title>/);
  const description = page.match(/<meta\s+name="description"\s+content="([^"]+)"/);
  assert.ok(description && description[1].length > 40 && description[1].length < 160);
});

test('a pasted link has a title, a description and a picture to show', () => {
  const page = read('index.html');
  const tag = (name) => (page.match(new RegExp(`<meta\\s+property="${name}"\\s+content="([^"]*)"`)) || [])[1];
  assert.equal(tag('og:url'), home);
  assert.equal(tag('og:title'), 'The Four Fours Game');
  assert.ok(tag('og:description') && tag('og:description').length <= 160);
  assert.ok(tag('og:image:alt'));

  // The picture's address has to be whole (chat apps don't resolve relative ones), and the file has to be there.
  const image = tag('og:image');
  assert.ok(image && image.startsWith(home), 'og:image is not an address on this site');
  const file = new URL(`../${image.slice(home.length)}`, import.meta.url);
  assert.ok(existsSync(file), `${image} is not in the repo`);

  // A PNG says its own size in bytes 16 to 23.
  const png = readFileSync(file);
  assert.equal(String(png.readUInt32BE(16)), tag('og:image:width'));
  assert.equal(String(png.readUInt32BE(20)), tag('og:image:height'));
  assert.match(page, /<meta name="twitter:card" content="summary_large_image"/);
});
