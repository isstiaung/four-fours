import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
