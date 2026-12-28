#!/usr/bin/env node
// NEOWATCH resilience: what the server says and keeps when iptv-org or a stream misbehaves.
// Boots its OWN throwaway servers against a fake iptv-org on 127.0.0.1: node test/resilience-test.mjs
// The servers run side by side (about 35 s, the time a cold retry takes).
import http from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-resilience-'));
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = netServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };

const N = 200;
const data = {
  channels: Array.from({ length: N }, (_, i) => ({ id: `Lab${i}.fr`, name: `Lab ${i}`, country: 'FR', categories: ['news'], is_nsfw: false })),
  streams: Array.from({ length: N }, (_, i) => ({ channel: `Lab${i}.fr`, url: `https://example.invalid/${i}/index.m3u8` })),
  categories: [{ id: 'news', name: 'News' }], countries: [{ code: 'FR', name: 'France', flag: 'FR', languages: ['fra'] }],
  languages: [{ code: 'fra', name: 'French' }], logos: [], feeds: [],
};
let endless = 0, endlessOpen = 0;

// One fake per server under test, so each has its own mode.
async function fake(state) {
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = /^\/api\/(\w+)\.json$/.exec(u.pathname);
    if (m) {
      if (state.mode === 'down') { state.hits = (state.hits || 0) + 1; return setTimeout(() => { res.statusCode = 500; res.end(); }, state.hits > 7 ? 2500 : 0); }
      res.setHeader('content-type', 'application/json');
      if (m[1] === 'streams') state.streams = (state.streams || 0) + 1;
      const list = state.sweep && m[1] === 'streams' ? data.streams.slice(0, 1) : data[m[1]] || [];
      return res.end(JSON.stringify(m[1] !== 'streams' ? list : state.mode === 'empty' ? [] : state.mode === 'cut' ? list.slice(0, 20) : list));
    }
    if (u.pathname === '/list.m3u') return res.end(`#EXTM3U\n#EXTINF:-1,Zombie TV\nhttp://127.0.0.1:${state.port}/zombie/index.m3u8\n#EXTINF:-1,Good TV\nhttp://127.0.0.1:${state.port}/good/index.m3u8\n#EXTINF:-1,Endless TV\nhttp://127.0.0.1:${state.port}/endless.ts\n`);
    if (/index\.m3u8$/.test(u.pathname)) {
      res.setHeader('content-type', 'application/vnd.apple.mpegurl');
      return res.end('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nseg1.ts\n');
    }
    if (u.pathname === '/good/seg1.ts') return res.end(Buffer.alloc(4096, 0x47));
    if (u.pathname === '/endless.ts') {
      endlessOpen++;
      res.setHeader('content-type', 'video/mp2t');
      const iv = setInterval(() => { res.write(Buffer.alloc(65536, 0x47)); endless += 65536; }, 20);
      return req.on('close', () => { clearInterval(iv); endlessOpen--; });
    }
    res.statusCode = 404; res.end();
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  state.port = s.address().port;
  return s;
}
const kids = [];
async function server(name, state, env = {}, seed = () => {}) {
  const dir = path.join(TMP, name), port = await freePort();
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true }); fs.mkdirSync(path.join(dir, 'cache'));
  fs.writeFileSync(path.join(dir, 'data/sources.json'), JSON.stringify([{ id: 'src1', name: 'lab', url: `http://127.0.0.1:${state.port}/list.m3u`, addedAt: Date.now(), count: 0 }]));
  if (state.noSource) fs.rmSync(path.join(dir, 'data/sources.json'));
  seed(dir);
  const fd = fs.openSync(path.join(dir, 'log'), 'a');
  const p = spawn(process.execPath, ['server/src/index.js'], { cwd: ROOT, stdio: ['ignore', fd, fd], env: { ...process.env, NODE_ENV: 'test', PORT: String(port), DATA_DIR: path.join(dir, 'data'), CACHE_DIR: path.join(dir, 'cache'),
    IPTV_API_BASE: `http://127.0.0.1:${state.port}/api`, JWT_SECRET: 'test-only-resilience-secret-'.padEnd(48, 'x'), ADMIN_EMAIL: 'a@lab.local', ADMIN_PASSWORD: 'lab-pass-12345', ALLOW_PRIVATE_SOURCES: 'true', REQUIRE_AUTH: 'false',
    CUSTOM_PREMIUM: 'false', EPG_DEFAULT_URL: '', NEWS_RSS: 'off', HEALTH_SWEEP: 'false', CATALOG_TTL_HOURS: '12', ...env } });
  kids.push(p);
  const base = `http://127.0.0.1:${port}`;
  const get = async (q, o = {}) => { try { const r = await fetch(base + q, { signal: AbortSignal.timeout(6000), ...o }); return { status: r.status, data: await r.json().catch(() => null) }; } catch { return { status: 0, data: null }; } };
  await until(async () => (await get('/api/config')).status === 200, 15000);
  return { base, port, dir, get };
}

async function outage() {
  const st = { mode: 'down', noSource: true };
  const f = await fake(st);
  const s = await server('outage', st);
  await until(async () => (await s.get('/api/health')).status === 503, 5000);
  const seen = new Set();
  let retried = false;
  const end = Date.now() + 36000;
  while (Date.now() < end && !(retried && st.hits > 14)) {
    const h = await s.get('/api/health');
    seen.add(h.status);
    if (st.hits > 7 && h.data?.catalog?.building) { retried = true; await sleep(300); const again = await s.get('/api/health'); seen.add(again.status); break; }
    await sleep(250);
  }
  check('iptv-org down since the boot: a retry in flight is not "warming up"', retried && seen.size === 1 && seen.has(503), `retried=${retried} statuses=${[...seen]}`);
  st.mode = 'ok';
  f.close();
}

async function badPublication() {
  const st = { mode: 'ok', noSource: true };
  const f = await fake(st);
  const s = await server('publication', st, { CATALOG_TTL_HOURS: '0.0006' }); // 2.2 s
  await until(async () => (await s.get('/api/catalog/meta')).data?.total === N, 15000);
  const disk = () => JSON.parse(fs.readFileSync(path.join(s.dir, 'cache/streams.json'), 'utf8')).data.length;
  st.mode = 'empty'; st.streams = 0;
  await sleep(2400);
  await s.get('/api/catalog/meta');
  await until(() => st.streams > 0, 5000);
  await sleep(500);
  const m = await s.get('/api/catalog/meta'), h = await s.get('/api/health');
  check('an empty stream list does not wipe the catalog', m.data?.total === N && h.status === 200, `total=${m.data?.total} health=${h.status}`);
  check('the disk copy is still the good one', disk() === N, String(disk()));
  // Cold boot on the old good disk copy while the upstream publishes a list cut by 90 %.
  st.mode = 'cut'; st.streams = 0;
  const s2 = await server('publication2', st, { CATALOG_TTL_HOURS: '0.0006' }, (dir) => fs.cpSync(path.join(s.dir, 'cache'), path.join(dir, 'cache'), { recursive: true }));
  await until(async () => (await s2.get('/api/catalog/meta')).data?.total > 0, 8000);
  const m2 = await s2.get('/api/catalog/meta');
  check('a list cut by 90 % is refused too, the saved one is served', st.streams > 0 && m2.data?.total === N, `asked=${st.streams} total=${m2.data?.total}`);
  f.close();
}

async function verdicts() {
  const st = { mode: 'ok' };
  const f = await fake(st);
  const url = (p) => `http://127.0.0.1:${st.port}/${p}`;
  const s = await server('verdicts', st, {}, (dir) => fs.writeFileSync(path.join(dir, 'cache/health.json'), JSON.stringify([[url('zombie/index.m3u8'), { online: false, status: 404, ms: 5, checkedAt: Date.now() - 6 * 60000, deep: true }]])));
  await until(async () => (await s.get('/api/catalog/channels?q=zombie')).data?.total === 1, 15000);
  const post = (items) => s.get('/api/catalog/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) });
  const r = (await post([{ id: 'z', url: url('zombie/index.m3u8') }, { id: 'g', url: url('good/index.m3u8') }])).data?.results || [];
  check('segments proven dead: a manifest that answers does not turn it green', r[0]?.online === false && r[0]?.deep === true, JSON.stringify(r[0]));
  check('a stream never judged keeps the quick check', r[1]?.online === true && !r[1]?.deep, JSON.stringify(r[1]));

  const ch = (await s.get('/api/catalog/channels?q=endless')).data?.items?.[0];
  const before = endless, t0 = Date.now();
  const status = await new Promise((res) => {
    const q = http.request(s.base + ch.proxyUrl, { method: 'HEAD', agent: new http.Agent({ keepAlive: true }) }, (x) => { x.resume(); res(x.statusCode); });
    q.setTimeout(4000, () => { q.destroy(); res(0); });
    q.on('error', () => res(0));
    q.end();
  });
  await sleep(700);
  check('HEAD on a live stream answers at once and downloads nothing more', status === 200 && Date.now() - t0 < 3000 && endlessOpen === 0 && endless - before < 4e6, `status=${status} open=${endlessOpen} bytes=${endless - before}`);

  const J = { 'content-type': 'application/json' };
  const login = async (email, password) => (await s.get('/api/auth/login', { method: 'POST', headers: J, body: JSON.stringify({ email, password }) })).data?.token;
  const admin = await login('a@lab.local', 'lab-pass-12345');
  const H = { ...J, authorization: `Bearer ${admin}` };
  const other = await s.get('/api/auth/register', { method: 'POST', headers: J, body: JSON.stringify({ email: 'b@lab.local', password: 'lab-pass-67890' }) });
  const id = other.data?.user?.id;
  const up = await s.get(`/api/admin/users/${id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ role: 'admin' }) });
  const off = await s.get(`/api/admin/users/${id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ status: 'disabled' }) });
  const del = await s.get('/api/auth/me', { method: 'DELETE', headers: H, body: JSON.stringify({ password: 'lab-pass-12345' }) });
  check('the last ACTIVE admin cannot delete the account', up.status === 200 && off.status === 200 && del.status === 400, `${up.status} ${off.status} ${del.status}`);
  f.close();
}

async function sweep() {
  const st = { mode: 'ok', sweep: true };
  const f = await fake(st);
  const s = await server('sweep', st, { HEALTH_SWEEP: 'true', HEALTH_SWEEP_INTERVAL_HOURS: '0.0008', SWEEP_BATCH_SIZE: '250' }); // 2.9 s
  await sleep(16000);
  // (a verdict under 5 minutes old answers from memory at this speed: the log counts what each pass took on)
  const passes = [...fs.readFileSync(path.join(s.dir, 'log'), 'utf8').matchAll(/sweep pass complete \((\d+) probed/g)].map((m) => Number(m[1]));
  check('every sweep pass takes on every stream (not one pass out of two)', passes.length >= 4 && passes.every((n) => n === 4), passes.join(' '));
  f.close();
}

try {
  await Promise.all([outage(), badPublication(), verdicts(), sweep()]);
} catch (e) { check(`no crash (${e.stack})`, false); }
kids.forEach((p) => p.kill('SIGTERM'));
await sleep(400);
if (fail) console.log(`(logs kept: ${TMP})`); else fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
