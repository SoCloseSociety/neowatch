#!/usr/bin/env node
// NEOWATCH web behaviour in a real browser: the paths a screenshot does not show (a next page
// that fails, sound refused, focus after Back on a TV, two tabs, a page left open for hours).
// Streams are faked in the page: no third-party stream is touched.
//   BASE=http://127.0.0.1:8931 node test/web-behaviour.mjs [--only name,name]
// A throwaway server with a catalog and a guide; CHROME= like test/e2e-smoke.mjs. About 40 s.
import { chromium } from 'playwright';

const BASE = (process.env.BASE || '').replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(BASE)) { console.error('BASE=http://127.0.0.1:<port> (a throwaway server) is required'); process.exit(2); }
const at = process.argv.indexOf('--only');
const only = at > 0 ? String(process.argv[at + 1] || '').split(',') : [];
const PLAYLIST = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:1\n#EXTINF:6.0,\nseg1.ts\n#EXTINF:6.0,\nseg2.ts\n';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { if (ok) pass++; else fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ` -- ${typeof d === 'string' ? d : JSON.stringify(d)}`}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });

async function open(opts = {}, before) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-US', ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('no page error', false, e.message));
  await ctx.route((u) => !u.href.startsWith(BASE) || u.pathname.startsWith('/api/proxy'), (r) => (/m3u8|\/api\/proxy/.test(r.request().url())
    ? r.fulfill({ status: 200, contentType: 'application/vnd.apple.mpegurl', headers: { 'access-control-allow-origin': '*' }, body: PLAYLIST }) : r.abort()));
  await before?.(page, ctx);
  return { ctx, page };
}
const focus = (page) => page.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); return { tag: a.tagName, card: a.hasAttribute('data-card'), prog: a.hasAttribute('data-prog'), y: Math.round(r.top), row: [...document.querySelectorAll('[data-prog-row]')].indexOf(a.closest('[data-prog-row]')), label: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40), value: a.value }; });
const press = async (page, key, n = 1, ms = 220) => { for (let i = 0; i < n; i++) { await page.keyboard.press(key); await sleep(ms); } };

const T = {
  async nextPage() {
    let asked = 0, broken = true;
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } }, (p) => p.route(/\/api\/catalog\/channels\?.*page=[2-9]/, (r) => { asked++; return broken ? r.fulfill({ status: 502, body: 'x' }) : r.continue(); }));
    await page.goto(`${BASE}/?cat=news`);
    await page.waitForSelector('[data-card]');
    const n0 = await page.locator('[data-card]').count();
    await page.evaluate(() => { const m = document.querySelector('main'); m.scrollTop = m.scrollHeight; });
    await sleep(3500);
    const tries = asked;
    const again = page.getByRole('button', { name: 'Try again' });
    check('a next page that fails is not asked in a loop, and says so', tries >= 1 && tries <= 2 && await again.isVisible(), `${tries} requests in 3.5 s`);
    broken = false;
    await again.click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-card]').length > n, n0, { timeout: 5000 }).catch(() => {});
    check('Try again brings it', await page.locator('[data-card]').count() > n0);
    await ctx.close();
  },
  async onlineOnly() {
    let lists = 0;
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } }, async (p) => {
      p.on('request', (r) => { if (/\/api\/catalog\/channels\?/.test(r.url())) lists++; });
      await p.route('**/api/catalog/check', async (r) => { await sleep(1500); const { items } = r.request().postDataJSON(); return r.fulfill({ json: { results: items.map((i) => ({ id: i.id, online: true, ms: 9 })) } }).catch(() => {}); });
    });
    await page.goto(`${BASE}/?cat=news`);
    await page.waitForSelector('[data-card]');
    const before = lists;
    await page.getByRole('button', { name: /^Online only/ }).first().click().catch(() => {});
    await sleep(5000);
    check('"Online only" checks the page in hand before asking for the next', lists - before <= 4, `${lists - before} lists in 5 s`);
    await ctx.close();
  },
  async sound() {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } }, (p) => p.addInitScript(() => {
      // (sound on by default is the viewer's own setting: the app starts muted without it)
      localStorage.setItem('neowatch.settings', JSON.stringify({ state: { defaultMuted: false }, version: 2 }));
      HTMLMediaElement.prototype.play = function () {
        if (!this.muted) return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
        setTimeout(() => this.dispatchEvent(new Event('playing')), 50);
        return Promise.resolve();
      };
    }));
    await page.goto(`${BASE}/?cat=news`);
    await page.waitForSelector('[data-card]');
    const key = await page.evaluate(() => [...document.querySelectorAll('[data-card]')].map((e) => e.dataset.key).find((k) => /\.m3u8/.test(k)));
    await page.click(`[data-card][data-key="${key}"]`);
    const on = page.getByRole('button', { name: 'Turn sound on' });
    await on.waitFor({ timeout: 6000 }).catch(() => {});
    check('sound refused by the browser: "Turn sound on" is offered', await on.isVisible());
    await page.evaluate(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); });
    if (await on.isVisible()) await on.click();
    await sleep(300);
    check('pressing it unmutes, and the offer goes', !(await on.isVisible()) && !(await page.evaluate(() => document.querySelector('[data-layer="player"] video').muted)));
    await ctx.close();
  },
  async tvFocus() {
    const { ctx, page } = await open();
    await page.goto(`${BASE}/?tv=1`);
    await page.waitForSelector('main [data-card]');
    await sleep(800);
    await page.evaluate(() => [...document.querySelectorAll('main button, main a')].find((e) => /^News/i.test((e.textContent || '').trim()) && !e.dataset.card)?.focus());
    await press(page, 'Enter', 1, 1300);
    const grid = await focus(page);
    check('TV: a category opens on a card or its main action', grid.tag !== 'BODY' && /cat=news/.test(page.url()), grid);
    await press(page, 'Escape', 1, 1400);
    const home = await focus(page);
    check('TV: Back to Home, something has the focus', home.tag !== 'BODY' && !/cat=/.test(page.url()), home);
    await page.goto(`${BASE}/?cat=news&tv=1`);
    await page.waitForSelector('main [data-card]');
    await sleep(900);
    check('TV: a grid opened by its address starts on something', (await focus(page)).tag !== 'BODY');
    // selects
    await page.locator('main select').first().focus();
    const s0 = await focus(page);
    await press(page, 'ArrowDown');
    await press(page, 'ArrowDown');
    const s1 = await focus(page);
    const val = await page.locator('main select').first().inputValue();
    check('TV: arrows leave a list of choices without changing it', s1.tag !== 'SELECT' && val === s0.value, { s0, s1, val });
    await ctx.close();
  },
  async guide() {
    const { ctx, page } = await open();
    await page.goto(`${BASE}/programme-tv?tv=1&country=`);
    await page.waitForSelector('[data-prog]', { timeout: 20000 });
    await sleep(800);
    const f0 = await focus(page);
    check('TV guide: it opens on a programme', f0.prog, f0);
    const rows = [];
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) { await press(page, k); rows.push((await focus(page)).row); }
    check('TV guide: Left and Right stay on the row', new Set(rows).size === 1, rows);
    await page.evaluate(() => document.querySelector('[data-autofocus]')?.focus());
    await press(page, 'ArrowDown', 3);
    const d = await page.evaluate(() => [...document.querySelectorAll('[data-prog-row]')].indexOf(document.activeElement.closest('[data-prog-row]')));
    check('TV guide: Down goes one row at a time', d === 3, String(d));
    await ctx.close();
  },
  async leftOpen() {
    let metas = 0, grids = 0;
    const { ctx, page } = await open({}, async (p) => {
      p.on('request', (r) => { if (/catalog\/meta/.test(r.url())) metas++; if (/epg\/grid/.test(r.url())) grids++; });
      await p.clock.install();
    });
    await page.goto(`${BASE}/programme-tv?country=`);
    await page.waitForSelector('[data-prog]', { timeout: 20000 });
    const line = () => page.evaluate(() => { const b = document.querySelector('.bg-red[aria-hidden]'); return b ? parseFloat(b.style.left) : -1; });
    const [m0, g0, x0] = [metas, grids, await line()];
    await page.clock.runFor(62 * 60_000);
    await sleep(700);
    const x1 = await line();
    check('a guide left open an hour: the now line moved an hour', Math.abs(x1 - x0 - 310) < 12, `${x0} -> ${x1}`);
    check('... and the programmes were read again, without a flash', grids > g0 && await page.locator('[data-prog]').count() > 0, `${grids - g0}`);
    check('... and so was the status line', metas > m0);
    await ctx.close();
  },
  async checks() {
    const sent = [];
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } }, async (p) => {
      // (no channel has a verdict yet, as on a fresh server)
      await p.route(/\/api\/catalog\/channels\?/, async (r) => { const a = await r.fetch(), d = await a.json(); d.items.forEach((c) => { c.online = null; }); return r.fulfill({ response: a, json: d }); });
      await p.route('**/api/catalog/check', async (r) => {
      const { items } = r.request().postDataJSON();
      sent.push(...items.map((i) => i.id));
      await sleep(sent.length <= 80 ? 2500 : 50);
      return r.fulfill({ json: { results: items.map((i) => ({ id: i.id, online: true, ms: 9 })) } }).catch(() => {});
      });
    });
    await page.goto(`${BASE}/?cat=music`);
    await page.waitForSelector('[data-card]');
    const first = await page.evaluate(() => [...document.querySelectorAll('[data-card]')].map((e) => e.dataset.key));
    for (let i = 0; i < 40 && !sent.length; i++) await sleep(100);
    const cut = new Set(sent);
    await page.evaluate(() => { const m = document.querySelector('main'); m.scrollTop = m.scrollHeight; });
    await sleep(6500);
    const again = first.filter((u) => sent.filter((x) => x === u).length > 1).length;
    check('channels whose check was cut by the next page are asked again', cut.size === 0 || again >= Math.min(cut.size, 10), `${cut.size} cut, ${again} asked again`);
    await ctx.close();
  },
  async twoTabs() {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
    const two = await ctx.newPage();
    for (const p of [page, two]) { await p.goto(`${BASE}/?cat=news`); await p.waitForSelector('[data-card]'); }
    const like = async (p, i) => {
      await p.locator('[data-card]').nth(i).click({ button: 'right' });
      await p.locator('[data-layer="details"]').getByRole('button', { name: 'Add to my list' }).click();
      await p.keyboard.press('Escape');
    };
    await like(page, 0);
    await sleep(400);
    await like(two, 3);
    await sleep(400);
    const n = await page.evaluate(() => JSON.parse(localStorage.getItem('neowatch.favorites') || '[]').length);
    check('two tabs: a favorite added in each, both are kept', n === 2, String(n));
    await ctx.close();
  },
  async mosaicTouch() {
    const { ctx, page } = await open({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true }, (p) => p.addInitScript(() => {}));
    await page.goto(`${BASE}/`);
    const css = await page.evaluate(() => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }).some((r) => /hover:\s*none/.test(r.cssText || '') && /opacity:\s*1/.test(r.cssText)));
    check('on a touch screen the Remove button of a tile is in sight', css);
    await ctx.close();
  },
  async signOutOthers() {
    const post = (path, body, token) => fetch(`${BASE}/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
    const me = async (token) => (await fetch(`${BASE}/api/auth/me`, { headers: { authorization: `Bearer ${token}` } })).status;
    const who = { email: `out${Date.now()}@test.local`, password: 'secret123' };
    const here = (await post('/register', who)).token, there = (await post('/login', who)).token;
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 } }, (p) => p.addInitScript((t) => { if (!sessionStorage.s) { sessionStorage.s = 1; localStorage.setItem('neowatch.token', t); } }, here));
    await page.goto(`${BASE}/`);
    await page.waitForSelector('main [data-card]');
    await page.locator('[data-avatar]').click({ timeout: 5000 });
    await page.getByRole('menuitem', { name: 'My account' }).click({ timeout: 5000 });
    await page.getByRole('button', { name: 'Sign out other devices' }).click();
    const ask = page.locator('form', { has: page.getByRole('button', { name: 'Sign them out' }) });
    await ask.locator('input').fill('wrong-one');
    await ask.getByRole('button', { name: 'Sign them out' }).click();
    await page.getByRole('alert').first().waitFor({ timeout: 5000 }).catch(() => {});
    check('sign out other devices: a wrong password changes nothing', await me(there) === 200 && await page.getByRole('alert').count() === 1);
    await ask.locator('input').fill(who.password);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await ask.getByRole('button', { name: 'Sign them out' }).click();
    await page.getByText('Other devices are signed out.').waitFor({ timeout: 5000 }).catch(() => {});
    const now = await page.evaluate(() => localStorage.getItem('neowatch.token'));
    check('sign out other devices: the other one is out, this one stays in', await me(there) === 401 && await me(here) === 401 && await me(now) === 200);
    await page.reload();
    await page.waitForSelector('main [data-card]');
    check('and it survives a reload', await me(await page.evaluate(() => localStorage.getItem('neowatch.token') || '')) === 200);
    await ctx.close();
  },
};
const names = Object.keys(T).filter((n) => !only.length || only.includes(n));
// Three at a time: side by side, without starving each other of the processor.
const queue = [...names];
await Promise.all([0, 1, 2].map(async () => { while (queue.length) { const n = queue.shift(); try { await T[n](); } catch (e) { check(`${n}: ${String(e.message).split('\n')[0]}`, false); } } }));
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
