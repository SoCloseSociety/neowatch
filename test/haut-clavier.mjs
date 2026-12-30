#!/usr/bin/env node
// SOCLE.md section 14: a page opens at its top, a focused field sits in the middle above the keyboard.
//   BASE=http://127.0.0.1:8931 CHROME=/usr/bin/google-chrome node test/haut-clavier.mjs
// Needs a THROWAWAY server (it creates one account; ADMIN_EMAIL / ADMIN_PASSWORD add the admin page).
// DIST=<dir> answers the pages from another build of the site than the server's own.
// The keyboard is the window losing its height: what Chrome does with interactive-widget=resizes-content.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = process.env.PW
  ? createRequire(path.join(process.env.PW, 'x.js'))('playwright-core')
  : await import('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8931';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(BASE)) throw new Error('a local throwaway server only');
const { DIST } = process.env;
const SCREENS = [
  { w: 360, h: 840, kb: 330, name: 'closed' },
  { w: 752, h: 835, kb: 345, name: 'open' },
  { w: 835, h: 752, kb: 330, name: 'open turned' },
].filter((s) => !process.env.SCREEN || s.name === process.env.SCREEN);
const PASSWORD = 'throwaway-password-1';

let ok = 0, ko = 0, touched = 0;
const check = (good, what) => { if (good) ok++; else { ko++; console.log(`  KO ${what}`); } };
const post = async (url, body, token) => {
  const r = await fetch(BASE + '/api' + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) });
  return r.json();
};
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

async function open(s, scale, route, token) {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, hasTouch: true, isMobile: true, locale: 'en-US', serviceWorkers: 'block' });
  await ctx.addInitScript(([token]) => { if (token) localStorage.setItem('neowatch.token', token); }, [token]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`));
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== BASE) return r.abort();
    if (!DIST || u.pathname.startsWith('/api/')) return r.continue();
    const f = path.join(DIST, u.pathname);
    return r.fulfill({ path: u.pathname !== '/' && fs.existsSync(f) ? f : path.join(DIST, 'index.html') });
  });
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.locator('main').first().waitFor();
  // Normal motion, and smooth scrolling forced on: the code must place the page at once by itself.
  await page.addStyleTag({ content: 'html, main, main *, .feuille, .feuille * { scroll-behavior: smooth }' });
  // Larger text: the app's own scale.
  if (scale !== 1) await page.addStyleTag({ content: `:root{--ech:${scale} !important}` });
  await page.waitForTimeout(1200);
  return { ctx, page };
}

const y = (page) => page.evaluate(() => Math.round(document.querySelector('main')?.scrollTop ?? -1));
/** Nothing moves any more (a busy machine paints late): place, height and page the same for 400 ms, 6 s at most. */
const still = (page) => page.evaluate(() => new Promise((done) => {
  const state = () => { const m = document.querySelector('main'); return m && [m.scrollTop, m.scrollHeight, m.childElementCount, innerHeight, document.activeElement?.getBoundingClientRect().top, document.documentElement.className].join(); };
  const start = performance.now();
  let was = state(), since = start;
  const f = () => {
    const now = performance.now(), is = state();
    if (is !== was) { was = is; since = now; }
    if (now - since > 400 || now - start > 6000) done(); else requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}));
/** Every page is long, whatever the catalogue answered. */
const lengthen = (page) => page.addStyleTag({ content: 'main::before{content:"";display:block;height:0} main > *:last-child{margin-bottom:2600px !important}' });
const down = async (page, to = 900) => {
  await page.evaluate((to) => { document.querySelector('main').scrollTo({ top: to, behavior: 'instant' }); }, to);
  await page.waitForTimeout(80);
};

async function doors(s, scale) {
  const at = `${s.name} x${scale}`;
  const { ctx, page } = await open(s, scale, '/');
  await lengthen(page);
  const go = async (press, what, expect) => {
    // A cold server is still loading its radios: a page too short to scroll proves nothing.
    await page.waitForFunction(() => { const m = document.querySelector('main'); return m && m.scrollHeight - m.clientHeight > 900; }, null, { timeout: 20000 }).catch(() => {});
    await still(page);
    await down(page);
    check((await y(page)) > 400, `${at} | ${what}: the page did not scroll, nothing proved`);
    // Image by image: the page being left may still show, the new one never away from its top.
    await page.evaluate(() => {
      const L = window.__seen = []; // its own list: a slow machine may still be running the last one
      const old = document.querySelector('main').firstElementChild;
      let n = 0;
      const f = () => {
        const m = document.querySelector('main');
        if (m) L.push({ y: Math.round(m.scrollTop), fresh: !old.isConnected });
        if (++n < 45) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    await press();
    await page.waitForTimeout(900);
    await still(page);
    const seen = await page.evaluate(() => window.__seen);
    check(expect(new URL(page.url())), `${at} | ${what}: landed on ${page.url()}`);
    check((await y(page)) === 0, `${at} | ${what}: opened at ${await y(page)}`);
    const up = seen.findIndex((v) => v.y === 0);
    check(up >= 0 && seen.slice(up).every((v) => v.y === 0) && seen.every((v) => !v.fresh || v.y === 0), `${at} | ${what}: images at ${[...new Set(seen.map((v) => `${v.y}${v.fresh ? ' (new page)' : ''}`))].join(', ')}`);
  };
  const dock = (i) => () => page.locator('nav.dock > *').nth(i).evaluate((e) => e.click());
  const list = [[1, '/programme-tv'], [2, '/films'], [3, '/radios'], [0, '/']];
  for (const [i, to] of list) await go(dock(i), `door ${to}`, (u) => u.pathname === to);
  for (const [i, to] of list) {
    await dock(i)();
    await page.waitForTimeout(700);
    await go(dock(i), `open door ${to} touched again`, (u) => u.pathname === to);
  }
  // Home and the grid share one scroller: a search, then the door.
  await go(async () => { await page.locator('header input[type=search]').fill('news'); await page.locator('header input[type=search]').press('Enter'); }, 'search from Home', (u) => u.searchParams.get('q') === 'news');
  await go(dock(0), 'door Live TV from a search', (u) => u.pathname === '/' && !u.search);
  if (s.w >= 600) await go(dock(4), 'door My list', (u) => u.pathname === '/');
  else {
    for (const [name, to] of [[/my list/i, '/']]) {
      await go(async () => {
        await page.locator('nav.dock [data-avatar]').evaluate((e) => e.click());
        await page.waitForTimeout(250);
        await page.getByRole('menuitem', { name }).first().evaluate((e) => e.click());
      }, `menu ${name}`, (u) => u.pathname === to);
    }
  }
  // Multi-view with nothing in it: the doors stay in reach, a real touch opens the next one.
  if (s.w >= 600) {
    await dock(5)();
    await page.locator('[data-layer=multi]').waitFor();
    await still(page);
    const r = await page.locator('nav.dock > *').nth(2).boundingBox();
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(900);
    check(new URL(page.url()).pathname === '/films' && !(await page.locator('[data-layer=multi]').count()), `${at} | the empty Multi-view hides the doors: ${page.url()}`);
  }
  await dock(0)();
  await page.waitForTimeout(700);
  // Back gives the place back: Home after the guide, after a search, after a channel page.
  for (const [what, leave] of [
    ['the movies', dock(2)],
    ['a search', async () => { await page.locator('header input[type=search]').fill('sport'); await page.locator('header input[type=search]').press('Enter'); }],
  ]) {
    await still(page);
    await down(page, 700);
    const left = await y(page);
    // The section titles on screen: the same content at the same place, Home may have grown above it (the latest search).
    const titles = () => page.evaluate(() => [...document.querySelectorAll('main h2')].map((h) => [h.textContent, Math.round(h.getBoundingClientRect().top)]));
    const before = (await titles()).filter(([, top]) => top > 0 && top < s.h);
    await leave();
    await page.waitForTimeout(900);
    await page.goBack();
    await page.waitForTimeout(1100);
    await still(page);
    const after = await titles();
    const held = before.some(([t, top]) => after.some(([u, v]) => u === t && Math.abs(v - top) <= 16));
    check(new URL(page.url()).pathname === '/' && !new URL(page.url()).search, `${at} | Back from ${what}: on ${page.url()}`);
    check(Math.abs((await y(page)) - left) <= 16 || held, `${at} | Back from ${what}: ${left} -> ${await y(page)}, titles ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  }
  // A channel page, then one of its similar channels: the same scroller again.
  const id = await page.evaluate(async () => (await (await fetch('/api/catalog/channels?category=news&limit=1')).json()).items[0].id);
  await page.goto(`${BASE}/chaine/${id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('main .row-track [data-card]').first().waitFor();
  await lengthen(page);
  await go(() => page.locator('main .row-track [data-card]').first().evaluate((e) => e.click()), 'similar channel', (u) => u.pathname.startsWith('/chaine/') && !u.pathname.endsWith(id));
  await ctx.close();
}

const TEXT = 'textarea, input:not([type=checkbox]):not([type=radio]):not([type=range])';
async function fields(page, s, scope, what) {
  const all = page.locator(scope).locator(TEXT);
  await still(page);
  const n = await all.count();
  check(n > 0, `${what}: no field found`);
  for (let i = 0; i < n; i++) {
    const f = all.nth(i);
    if (!(await f.isVisible())) continue;
    const name = `${what} field ${i + 1}/${n} (${await f.evaluate((e) => e.getAttribute('aria-label') || e.placeholder || e.id)})`;
    await f.evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }));
    await page.waitForTimeout(80);
    const spot = () => f.evaluate((e) => {
      let p = e.parentElement;
      while (p && !(p.matches('main, .feuille'))) p = p.parentElement;
      return Math.round(p?.scrollTop ?? 0);
    });
    const was = await spot();
    const r = await f.boundingBox();
    await page.touchscreen.tap(r.x + r.width / 3, r.y + r.height / 2);
    await page.waitForTimeout(90);
    if (!(await f.evaluate((e) => e === document.activeElement))) { check(false, `${name}: not focused by the touch`); continue; }
    touched++;
    await page.setViewportSize({ width: s.w, height: s.h - s.kb });
    await page.waitForTimeout(150);
    await still(page);
    const m = await f.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const box = e.closest('main, .feuille');
      const b = box?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
      const dock = document.querySelector('nav.dock').getBoundingClientRect();
      const bar = !e.closest('.feuille') && dock.width > dock.height ? dock.top : innerHeight;
      const head = box?.querySelector('.feuille-tete')?.getBoundingClientRect().height ?? 0;
      const send = e.form?.querySelector('button[type=submit]')?.getBoundingClientRect();
      const p = document.elementFromPoint(r.left + r.width / 3, r.top + r.height / 2);
      return {
        kept: e === document.activeElement, seen: p === e || e.contains(p), y: box?.scrollTop ?? 0,
        top: r.top, bottom: r.bottom, head: Math.max(0, b.top) + head, low: Math.min(innerHeight, b.bottom, bar),
        send: !send || send.bottom <= innerHeight || (box && /auto|scroll/.test(getComputedStyle(box).overflowY)),
      };
    });
    check(m.kept, `${name}: the keyboard opening took the focus away`);
    check(m.seen && m.top >= m.head - 1 && m.bottom <= m.low + 1, `${name}: field ${Math.round(m.top)}..${Math.round(m.bottom)} outside ${Math.round(m.head)}..${Math.round(m.low)}`);
    check(m.send, `${name}: the send button is out of reach`);
    const mid = (m.top + m.bottom) / 2 - (m.head + m.low) / 2;
    if (m.y > 0) check(Math.abs(mid) <= (m.low - m.head) * 0.2, `${name}: ${Math.round(mid)} px from the middle`);
    await page.setViewportSize({ width: s.w, height: s.h });
    await page.waitForTimeout(150);
    await still(page);
    check(Math.abs((await spot()) - was) <= 2, `${name}: keyboard closed, ${was} -> ${await spot()}`);
    await f.evaluate((e) => e.blur());
    await page.waitForTimeout(120);
  }
}

async function forms(s, scale, token, admin) {
  const at = `${s.name} x${scale}`;
  const run = async (route, tk, scope, before, what = route) => {
    const { ctx, page } = await open(s, scale, route, tk);
    if (before) await before(page);
    await fields(page, s, scope, `${at} | ${what}`);
    await ctx.close();
  };
  const menu = (name) => async (page) => {
    await page.locator('[data-avatar]:visible').first().evaluate((e) => e.click());
    await page.waitForTimeout(250);
    await page.getByRole('menuitem', { name }).first().evaluate((e) => e.click());
    await page.locator('[role=dialog] .feuille, .feuille[role=dialog]').first().waitFor();
    await page.waitForTimeout(400);
    check((await page.locator('.feuille').last().evaluate((e) => e.scrollTop)) === 0, `${at} | sheet ${name} not opened at its top`);
  };
  await run('/', null, 'header', null, 'search box');
  await run('/radios', null, 'main', lengthen);
  await run('/link', null, 'main', null);
  await run('/', null, '.feuille', menu(/sign in|log in/i), 'sign in');
  await run('/', null, '.feuille', async (page) => { await menu(/sign in|log in/i)(page); await page.getByRole('tab').last().evaluate((e) => e.click()); await page.waitForTimeout(200); }, 'create account');
  await run('/', token, '.feuille', async (page) => {
    await menu(/account/i)(page);
    for (const name of [/other devices/i, /delete/i]) await page.getByRole('button', { name }).first().evaluate((e) => e.click());
    await page.waitForTimeout(200);
  }, 'account');
  if (admin) await run('/admin', admin, 'main', null);
}

const html = DIST ? fs.readFileSync(path.join(DIST, 'index.html'), 'utf8') : await (await fetch(BASE)).text();
check(/interactive-widget=resizes-content/.test(html), 'the page does not ask Chrome to shrink above the keyboard');
const mail = `hc-${Date.now()}-${process.pid}@example.com`;
const reg = await post('/auth/register', { email: mail, password: PASSWORD, name: 'Demo' });
check(!!reg.token, `no throwaway account: ${JSON.stringify(reg).slice(0, 120)}`);
const adm = process.env.ADMIN_EMAIL ? (await post('/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).token : null;
for (const s of SCREENS) {
  for (const scale of [1, 1.3]) {
    const a = ko;
    await doors(s, scale);
    const b = ko;
    await forms(s, scale, reg.token, adm);
    console.log(`${s.name} x${scale}: opening ${b - a} KO, keyboard ${ko - b} KO`);
  }
}
await browser.close();
console.log(`${ok} OK, ${ko} KO, ${touched} fields touched`);
process.exit(ko ? 1 : 0);
