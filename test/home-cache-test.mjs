#!/usr/bin/env node
// NEOWATCH web test -- the Home payload cache (web/src/lib/homeCache.ts): the copy a cold
// open paints before GET /api/catalog/home answers (Fold audit, 30/10/2026).
//
// No server, no browser: the module has no runtime import, so Node runs the TypeScript
// source directly (`node --experimental-strip-types`, Node 22.6+; `npm test` passes the
// flag). The storage is a fake with the Storage shape.
//
// Guards: nothing signed is ever stored or read back (proxyUrl null everywhere, no latency),
// the rest of a channel survives, a copy older than 12 h or from the future is dropped,
// one copy at a time (another language's key goes), free and premium copies are separate,
// a corrupt or older-build entry is refused and removed, a blocked or full storage never
// throws and never leaves a half-written copy.
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await import(pathToFileURL(path.join(ROOT, 'web/src/lib/homeCache.ts')).href);
const { loadHome, saveHome, trimHome, homeCacheKey, HOME_CACHE_PREFIX, HOME_CACHE_MAX_AGE_MS, HOME_CACHE_VERSION } = mod;

let pass = 0, fail = 0;
const fails = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; fails.push(name + (detail ? ` -- ${detail}` : '')); console.log(`  FAIL  ${name}${detail ? ' -- ' + detail : ''}`); }
}

/** A Storage look-alike (getItem/setItem/removeItem/key/length), optionally failing. */
class FakeStore {
  constructor({ throwOnSet = false, throwOnGet = false } = {}) {
    this.m = new Map();
    this.throwOnSet = throwOnSet;
    this.throwOnGet = throwOnGet;
  }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { if (this.throwOnGet) throw new Error('blocked'); return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { if (this.throwOnSet) throw new Error('QuotaExceededError'); this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

const signed = (u) => `/api/proxy?u=${encodeURIComponent(u)}&exp=${Date.now() + 7_200_000}&sig=abc`;
function channel(i, extra = {}) {
  const url = `https://example.test/${i}.m3u8`;
  return {
    id: `c${i}`, channelId: `ch${i}.tv`, name: `Channel ${i}`, url, kind: 'hls', quality: '720p', label: null,
    userAgent: null, referrer: null, logo: `https://logo.test/${i}.png`, categories: ['news'], categoryNames: ['News'],
    country: 'FR', countryName: 'France', flag: 'FR', languages: ['fra'], languageNames: ['French'], website: null,
    nsfw: false, tier: 'free', locked: false, source: 'iptv-org', proxyUrl: signed(url),
    alternates: [{ url: `${url}?alt=1`, proxyUrl: signed(`${url}?alt=1`), userAgent: null, referrer: null }],
    online: true, latency: 321, checkedAt: Date.now(), ...extra,
  };
}
function payload(n = 3) {
  const chans = Array.from({ length: n }, (_, i) => channel(i));
  return {
    rails: [
      { key: 'news', title: 'News', icon: 'newspaper', filter: { category: 'news' }, total: 120, channels: chans },
      { key: 'sports', title: 'Sport', icon: 'trophy', filter: { category: 'sports' }, total: 80, channels: [channel(9)] },
    ],
    featured: [{ ...channel(0), railKey: 'news', railTitle: 'News', railIcon: 'newspaper', heroCategory: 'news' }],
  };
}
const allChannels = (d) => [...d.rails.flatMap((r) => r.channels), ...d.featured];

console.log('\n## home cache: persistence rule (nothing signed)');
{
  const store = new FakeStore();
  const now = 1_700_000_000_000;
  saveHome('en', 'free', payload(), now, store);
  check('one key written, under the neowatch.home. prefix', store.length === 1 && store.key(0) === homeCacheKey('en', 'free') && store.key(0).startsWith(HOME_CACHE_PREFIX));
  const raw = store.getItem(homeCacheKey('en', 'free'));
  check('the stored text carries no signed link and no latency', !/\/api\/proxy|"sig"|"latency"/.test(raw), raw.slice(0, 120));
  const parsed = JSON.parse(raw);
  check('the entry is versioned and dated', parsed.v === HOME_CACHE_VERSION && parsed.at === now);
  const back = loadHome('en', 'free', now + 1000, store);
  check('load returns the payload', !!back && back.rails.length === 2 && back.featured.length === 1);
  const chans = allChannels(back);
  check('every channel read back has proxyUrl null', chans.every((c) => c.proxyUrl === null));
  check('every alternate read back has proxyUrl null, its url kept', chans.every((c) => c.alternates.every((a) => a.proxyUrl === null && typeof a.url === 'string')));
  check('latency is gone, the rest of the channel survives', chans.every((c) => !('latency' in c) && c.name && c.url && c.logo && c.online === true && c.categories[0] === 'news'));
  check('the rail metadata survives (key, title, total, filter)', back.rails[0].key === 'news' && back.rails[0].title === 'News' && back.rails[0].total === 120 && back.rails[0].filter.category === 'news');
  check('the featured extras survive (railKey, heroCategory)', back.featured[0].railKey === 'news' && back.featured[0].heroCategory === 'news');
  const trimmed = trimHome(payload());
  check('trimHome strips without touching the input shape', trimmed.rails[0].channels[0].proxyUrl === null && trimmed.rails.length === 2);
}

console.log('\n## home cache: an older build\'s copy is stripped on read');
{
  const store = new FakeStore();
  const now = Date.now();
  const d = payload(1); // written "as is", as an older build might have (signed links inside)
  store.setItem(homeCacheKey('fr', 'free'), JSON.stringify({ v: HOME_CACHE_VERSION, at: now, data: d }));
  const back = loadHome('fr', 'free', now, store);
  check('a stored signed link never reaches the page', !!back && allChannels(back).every((c) => c.proxyUrl === null && c.alternates.every((a) => a.proxyUrl === null)));
}

console.log('\n## home cache: age');
{
  const store = new FakeStore();
  const now = 1_700_000_000_000;
  saveHome('en', 'free', payload(), now, store);
  check('a copy 11 h 59 old is served', !!loadHome('en', 'free', now + HOME_CACHE_MAX_AGE_MS - 60_000, store));
  check('a copy older than 12 h is dropped and removed', loadHome('en', 'free', now + HOME_CACHE_MAX_AGE_MS + 1, store) === null && store.length === 0);
  saveHome('en', 'free', payload(), now + 3_600_000, store);
  check('a copy dated in the future (clock moved) is dropped', loadHome('en', 'free', now, store) === null && store.length === 0);
}

console.log('\n## home cache: one copy at a time, per language and tier');
{
  const store = new FakeStore();
  const now = Date.now();
  store.setItem('neowatch.favorites', '[]'); // a neighbour key must survive
  saveHome('en', 'free', payload(), now, store);
  saveHome('fr', 'free', payload(), now, store);
  check('the other language\'s copy is removed on save', store.getItem(homeCacheKey('en', 'free')) === null && !!store.getItem(homeCacheKey('fr', 'free')));
  check('other neowatch.* keys are untouched', store.getItem('neowatch.favorites') === '[]');
  saveHome('fr', 'premium', payload(1), now, store);
  check('the premium copy replaces the free one (never both)', store.getItem(homeCacheKey('fr', 'free')) === null && !!store.getItem(homeCacheKey('fr', 'premium')));
  check('a free viewer never reads the premium copy', loadHome('fr', 'free', now, store) === null);
  check('the premium viewer reads it', !!loadHome('fr', 'premium', now, store));
}

console.log('\n## home cache: refused entries');
{
  const store = new FakeStore();
  const now = Date.now();
  store.setItem(homeCacheKey('en', 'free'), '{not json');
  check('corrupt JSON -> null, entry removed', loadHome('en', 'free', now, store) === null && store.length === 0);
  store.setItem(homeCacheKey('en', 'free'), JSON.stringify({ v: HOME_CACHE_VERSION + 1, at: now, data: payload() }));
  check('another version -> null, entry removed', loadHome('en', 'free', now, store) === null && store.length === 0);
  store.setItem(homeCacheKey('en', 'free'), JSON.stringify({ v: HOME_CACHE_VERSION, at: now, data: { rails: 'x', featured: [] } }));
  check('a payload without the Home shape -> null, entry removed', loadHome('en', 'free', now, store) === null && store.length === 0);
  store.setItem(homeCacheKey('en', 'free'), JSON.stringify({ v: HOME_CACHE_VERSION, at: now, data: { rails: [{ key: 'a', channels: [{ name: 'no url' }] }], featured: [] } }));
  check('a channel without a url -> null, entry removed', loadHome('en', 'free', now, store) === null && store.length === 0);
  check('no entry -> null', loadHome('ru', 'free', now, store) === null);
}

console.log('\n## home cache: blocked or full storage never throws');
{
  const full = new FakeStore({ throwOnSet: true });
  let threw = false;
  try { saveHome('en', 'free', payload(), Date.now(), full); } catch { threw = true; }
  check('a quota error on save is swallowed', !threw);
  check('no half-written copy after a quota error', full.getItem(homeCacheKey('en', 'free')) === null);
  const blocked = new FakeStore({ throwOnGet: true });
  threw = false;
  let v = 'unset';
  try { v = loadHome('en', 'free', Date.now(), blocked); } catch { threw = true; }
  check('a blocked read is swallowed and answers null', !threw && v === null);
  threw = false;
  try { v = loadHome('en', 'free', Date.now(), null); saveHome('en', 'free', payload(), Date.now(), null); } catch { threw = true; }
  check('no storage at all: null, no throw', !threw && v === null);
}

console.log('\n## home cache: Home.tsx wiring (static)');
{
  // The behaviour the module exists for lives in the component: the FIRST render reads the
  // copy (not an effect, which would paint the skeleton first), the fresh payload is saved
  // once fetched, and rows that are only the copy keep the first-load retry going.
  const src = readFileSync(path.join(ROOT, 'web/src/components/Home.tsx'), 'utf8');
  check('the first render reads the stored copy (useState initializer)', /useState<HomeData \| null>\(\(\) => loadHome\(lang, tier\)\)/.test(src));
  check('the fresh payload is saved once fetched', /setData\(fresh\);[\s\S]{0,600}saveHome\(lang, tierRef\.current, fresh\)/.test(src));
  check('not saved while a token is sent but no account is resolved (tier would be wrong)', /if \(!getToken\(\) \|\| useAuth\.getState\(\)\.user\) saveHome\(/.test(src));
  check('the copy is keyed by the viewer tier (premium never read by a free viewer)', /useAuth\(\(s\) => !!s\.user\?\.premium\) \? 'premium' : 'free'/.test(src));
  check('rows that are only the copy still count as a first load for the retry', /if \(data && loadedAt\.current\) return;/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log('Failures:');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
