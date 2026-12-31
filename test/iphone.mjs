#!/usr/bin/env node
// Two defects seen on the owner's iPhone 17 Pro Max (31/12): on /admin the two buttons covered the title;
// on /films a poster still on its way (or missing) was an empty rectangle.
//   npm run build && CHROME=/usr/bin/google-chrome node test/iphone.mjs
// No server: the pages come from web/dist (or DIST=<dir>), every /api answer is written here, nothing goes out.
// SHOTS=<dir> also writes the pictures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DIST = path.resolve(process.env.DIST || path.join(path.dirname(fileURLToPath(import.meta.url)), '../web/dist'));
const { SHOTS } = process.env;
const BASE = 'http://neowatch.test';
// an account whose address and plan are long: the row the phone cut at the card's edge
const LONG = { id: 'u2', email: 'a-very-long-address-of-a-member@a-long-domain-name.example.com', name: 'Long', role: 'user', plan: 'premium', premium: false, planExpires: '2026-11-21T00:00:00Z', status: 'active', favorites: [], multi: [] };
const ADMIN = { id: 'u1', email: 'admin@example.com', name: 'Demo', role: 'admin', plan: 'premium', favorites: [], multi: [] };
const TITLES = ['Arrives', 'On its way', 'Refused: a title long enough to take several lines of the card', 'Missing'];
const films = TITLES.map((title, i) => ({ id: `f${i}`, title, year: 1950 + i, description: '', genres: [], poster: `https://posters.test/${i}` }));
const API = {
  '/api/auth/me': { user: ADMIN }, '/api/config': {}, '/api/films': { films },
  '/api/admin/users': { users: [ADMIN, LONG] }, '/api/admin/config': { billingProvider: 'mock', warnings: [] },
  '/api/admin/channels/audit': { total: 10, online: 6, offline: 2, unchecked: 2, byCategory: {} },
  '/api/admin/blocklist': { urls: [] }, '/api/admin/sources': { sources: [] }, '/api/admin/epg': { sources: [] },
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.x`;
const RED = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="270"><rect width="180" height="270" fill="#b00"/></svg>';

let ok = 0, ko = 0;
const check = (good, what) => { if (good) ok++; else { ko++; console.log(`  KO ${what}`); } };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
try {
  for (const lang of ['en', 'fr', 'ru']) for (const w of [280, 360, 440, 752, 1024]) for (const scale of [1, 1.3]) {
    if (lang !== 'en' && w > 440) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: 956 }, isMobile: true, hasTouch: true, locale: { en: 'en-US', fr: 'fr-FR', ru: 'ru-RU' }[lang], serviceWorkers: 'block' });
    await ctx.addInitScript((t) => localStorage.setItem('neowatch.token', t), TOKEN);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => check(false, `page error: ${e.message}`));
    await page.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.host === 'posters.test') {
        if (u.pathname === '/0') return r.fulfill({ contentType: 'image/svg+xml', body: RED });
        if (u.pathname === '/1') return undefined; // never answered: still loading
        return u.pathname === '/2' ? r.abort('blockedbyresponse') : r.fulfill({ status: 404, body: '' });
      }
      if (u.origin !== BASE) return r.abort();
      if (u.pathname.startsWith('/api/')) return API[u.pathname] ? r.fulfill({ json: API[u.pathname] }) : r.fulfill({ status: 404, json: { error: 'not in this test' } });
      const f = path.join(DIST, u.pathname);
      return r.fulfill({ path: u.pathname !== '/' && fs.existsSync(f) ? f : path.join(DIST, 'index.html') });
    });
    const at = `${lang} ${w} px x${scale}`;
    const open = async (route, ready) => {
      await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
      await page.addStyleTag({ content: `:root{--ech:${scale} !important}` });
      await page.locator(ready).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
    };
    const shot = async (name) => { if (SHOTS && lang === 'en') await page.screenshot({ path: path.join(SHOTS, `${name}-${w}-${scale === 1 ? '100' : '130'}.png`) }); };

    await open('/admin', 'main h1');
    await shot('admin');
    const m = await page.evaluate(() => {
      const main = document.querySelector('main');
      const h1 = main.querySelector('h1');
      const range = document.createRange(); range.selectNodeContents(h1); // the letters, not the box they spill from
      const box = (r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom });
      const head = h1.closest('.mb-2');
      return { title: box(range.getBoundingClientRect()), buttons: [...head.querySelectorAll('button')].map((b) => ({ ...box(b.getBoundingClientRect()), name: b.textContent || b.ariaLabel })), spill: main.scrollWidth - main.clientWidth, who: [...main.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > main.getBoundingClientRect().right + 0.5 && !e.closest('.overflow-x-auto')).map((e) => (e.className?.baseVal ?? e.className) + ':' + e.textContent.slice(0, 40)).slice(0, 3), lines: Math.round(range.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)) };
    });
    check(m.buttons.length === 3, `${at} | admin: ${m.buttons.length} buttons in the head`);
    for (const b of m.buttons) {
      check(b.r <= m.title.l || b.l >= m.title.r || b.b <= m.title.t || b.t >= m.title.b, `${at} | admin: "${b.name}" covers the title`);
      check(b.l >= 0 && b.r <= w, `${at} | admin: "${b.name}" leaves the screen`);
    }
    check(m.title.r <= w && m.spill <= 0, `${at} | admin: wider than the screen: ${m.who.join(' | ')}`);
    check(m.lines <= (w < 440 || lang === 'ru' ? 2 : 1), `${at} | admin: title on ${m.lines} lines`);

    const acc = await page.evaluate(() => {
      const box = document.querySelector('[data-accounts]') || document.querySelector('main table').parentElement; const b = box.getBoundingClientRect();
      const cells = [...box.querySelectorAll('tbody td')].map((c) => { const r = document.createRange(); r.selectNodeContents(c); return r.getBoundingClientRect(); });
      return { rows: box.querySelectorAll('tbody tr').length, spill: box.scrollWidth - box.clientWidth, out: cells.filter((r) => r.width && (r.right > b.right + 0.5 || r.left < b.left - 0.5)).length, btn: [...box.querySelectorAll('button')].filter((x) => { const r = x.getBoundingClientRect(); return r.right > b.right + 0.5; }).length };
    });
    check(acc.rows === 2, `${at} | admin: ${acc.rows} account rows`);
    if (w < 600) check(acc.spill <= 0 && acc.out === 0 && acc.btn === 0, `${at} | admin: the accounts leave their card (scroll ${acc.spill} px, ${acc.out} cells, ${acc.btn} buttons)`);

    await open('/films', '[data-key^="film:"]');
    await shot('films');
    const cards = await page.evaluate(() => [...document.querySelectorAll('[data-key^="film:"]')].map((c) => {
      const plate = c.firstElementChild, p = plate.getBoundingClientRect();
      const top = document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2 - 1);
      const img = plate.querySelector('img');
      const v = plate.querySelector('[data-vignette]')?.getBoundingClientRect();
      return { title: c.title, says: plate.innerText.trim(), drawn: !!img && img.complete && img.naturalWidth > 0, img: !!img, full: !!img && Math.abs(img.getBoundingClientRect().height - p.height) < 1.5, fits: !v || (v.top >= p.top - 1 && v.bottom <= p.bottom + 1 && v.right <= p.right + 1), top: top?.tagName };
    }));
    check(cards.length === TITLES.length, `${at} | films: ${cards.length} cards`);
    check(cards[0].drawn && cards[0].full, `${at} | films: the poster that arrives does not fill its card`);
    for (const c of cards.slice(1)) check(!c.drawn && c.says === c.title, `${at} | films: "${c.title}" is an empty rectangle`);
    for (const c of cards.slice(2)) check(!c.img, `${at} | films: "${c.title}" keeps a broken image`);
    for (const c of cards) check(c.fits, `${at} | films: the title of "${c.title}" leaves its card`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`${ok} OK, ${ko} KO`);
process.exit(ko ? 1 : 0);
