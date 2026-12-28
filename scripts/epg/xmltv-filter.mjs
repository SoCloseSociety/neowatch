#!/usr/bin/env node
// Two of the guide sites publish whole XMLTV files (tens to hundreds of MB). epg-grabber parses
// them in one piece: 700 MB to 1 GB of memory each, which put the shared 4 GB host in swap
// (28/12/2026). This reads the same files as a stream and keeps only the programmes we ask for.
//
//   node xmltv-filter.mjs <site> <channels.xml> <out.xml> [days]
//
// Same input (channels.xml of curate-catalogue.mjs) and same output as epg-grabber.
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';

const SITES = {
  'i.mjh.nz': { url: (path) => `https://raw.githubusercontent.com/matthuisman/i.mjh.nz/master/${path}.xml`, split: true },
  'epg.iptvx.one': { url: () => 'https://iptvx.one/epg/epg_noarch.xml.gz', gzip: true },
};
const MAX_NODE = 1024 * 1024; // one <programme> never gets near this: past it, the file is broken

const attr = (s, name) => (s.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1] || '';
export function xmltvTime(t) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*(?:([+-])(\d\d)(\d\d))?/.exec(t);
  if (!m) return NaN;
  const off = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) * 60_000 : 0;
  return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - off;
}

/** The wanted programmes of an XMLTV text stream. `ids`: id in the file -> our xmltv_id. */
export async function filterXmltv(chunks, ids, from, to) {
  const kept = [];
  const last = new Map(); // a film cut in parts (Pluto) comes back as one programme
  let buf = '';
  for await (const chunk of chunks) {
    buf += chunk;
    let at = 0;
    for (;;) {
      const end = buf.indexOf('</programme>', at);
      if (end < 0) break;
      const start = buf.lastIndexOf('<programme', end);
      const node = start >= at ? buf.slice(start, end + 12) : '';
      at = end + 12;
      const head = node.slice(0, node.indexOf('>') + 1);
      const id = head && ids.get(attr(head, 'channel'));
      if (!id) continue;
      const t = xmltvTime(attr(head, 'start'));
      if (!(t >= from && t < to)) continue;
      const body = node.slice(head.length);
      const prev = last.get(id);
      if (prev && prev.body === body && prev.stop === attr(head, 'start')) { prev.stop = attr(head, 'stop'); continue; }
      const p = { id, start: attr(head, 'start'), stop: attr(head, 'stop'), body };
      last.set(id, p);
      kept.push(p);
    }
    buf = buf.slice(at);
    // Everything before the last open tag is of no use: <channel> blocks, blanks.
    const open = buf.lastIndexOf('<programme');
    if (open > 0) buf = buf.slice(open);
    else if (open < 0 && buf.length > 64) buf = buf.slice(-64);
    if (buf.length > MAX_NODE) throw new Error('a programme without an end');
  }
  return kept;
}

async function main() {
  const [site, list, out, days = '2'] = process.argv.slice(2);
  const conf = SITES[site];
  if (!conf || !list || !out) { console.error('usage: xmltv-filter.mjs <site> <channels.xml> <out.xml> [days]'); process.exit(2); }
  const byFile = new Map();
  const names = new Map();
  for (const m of readFileSync(list, 'utf8').matchAll(/<channel ([^>]*)>([^<]*)<\/channel>/g)) {
    const id = attr(m[1], 'xmltv_id');
    const raw = attr(m[1], 'site_id');
    const [file, key] = conf.split ? raw.split('#') : ['', raw];
    if (!id || !key) continue;
    names.set(id, m[2]);
    if (!byFile.has(file)) byFile.set(file, new Map());
    byFile.get(file).set(key, id);
  }
  const from = new Date().setUTCHours(0, 0, 0, 0);
  const kept = [];
  let failed = 0;
  for (const [file, ids] of byFile) {
    try {
      const res = await fetch(conf.url(file), { signal: AbortSignal.timeout(300_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let body = Readable.fromWeb(res.body);
      if (conf.gzip) { const src = body; body = createGunzip(); src.on('error', (e) => body.destroy(e)); src.pipe(body); }
      body.setEncoding('utf8');
      kept.push(...(await filterXmltv(body, ids, from, from + Number(days) * 86_400_000)));
    } catch (e) {
      failed += 1;
      console.error(`  ${site} ${file}: ${e.message}`);
    }
  }
  if (!kept.length) process.exit(1);
  const seen = new Set(kept.map((p) => p.id));
  writeFileSync(out, [
    '<?xml version="1.0" encoding="UTF-8"?>', '<tv>',
    ...[...seen].map((id) => `<channel id="${id}"><display-name>${names.get(id)}</display-name></channel>`),
    ...kept.map((p) => `<programme start="${p.start}" stop="${p.stop}" channel="${p.id}">${p.body}`),
    '</tv>', ''].join('\n'));
  console.error(`  ${site}: ${seen.size} channels, ${kept.length} programmes, ${failed} file(s) failed, ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}
if (process.argv[1] && import.meta.url.endsWith('/xmltv-filter.mjs') && process.argv[1].endsWith('xmltv-filter.mjs')) await main();
