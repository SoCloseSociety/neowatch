#!/usr/bin/env node
// Which channels to ask each guide site for: only channels the catalogue can really play,
// each one asked to ONE site (the first of the list that has it), sport and well-known
// channels first, and never more than the site's cap so the nightly grab stays bounded.
//
//   node curate-catalogue.mjs <epg clone> <out dir> [site:cap ...]
//
// Writes <out dir>/<site>.channels.xml (same format as the clone's). A site left without
// any channel gets no file. The channel list comes from the iptv-org API.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [clone, out, ...wanted] = process.argv.slice(2);
if (!clone || !out || !wanted.length) {
  console.error('usage: curate-catalogue.mjs <epg clone> <out dir> site:cap ...');
  process.exit(2);
}
const API = process.env.IPTV_API_BASE || 'https://iptv-org.github.io/api';
const CACHE = process.env.CATALOG_CACHE || ''; // a folder holding streams.json / channels.json
async function list(name) {
  const file = CACHE && join(CACHE, `${name}.json`);
  const raw = file && existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : await (await fetch(`${API}/${name}.json`, { signal: AbortSignal.timeout(60_000) })).json();
  return Array.isArray(raw) ? raw : raw.data;
}
const [streams, channels] = await Promise.all([list('streams'), list('channels')]);
const bare = (id) => String(id || '').split('@')[0].toLowerCase();
const playable = new Set(streams.map((s) => bare(s.channel)).filter(Boolean));
const meta = new Map(channels.map((c) => [bare(c.id), c]));

// Themes people look for "right now", in the order the room is given.
const THEME = { sports: 6, news: 4, movies: 3, kids: 3, documentary: 3, series: 3, music: 2, general: 3, entertainment: 2, legislative: 2 };
// Files whose source is gone (404): asking them would only waste the site's cap.
const GONE = new Set(['i.mjh.nz_flash.channels.xml']);
// Channels already asked elsewhere: SKIP_FILES = channels.xml files, separated by ":".
const taken = new Set((process.env.SKIP_FILES || '').split(':').filter((f) => f && existsSync(f))
  .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/xmltv_id="([^"]+)"/g)].map((m) => bare(m[1]))));
const score = (id) => Math.max(0, ...(meta.get(id)?.categories || []).map((c) => THEME[c] || 0));

mkdirSync(out, { recursive: true });
for (const spec of wanted) {
  const [site, capRaw] = spec.split(':');
  const cap = Number(capRaw) || 60;
  const dir = join(clone, 'sites', site);
  if (!existsSync(dir)) { console.error(`  ${site}: unknown site`); continue; }
  const found = new Map();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.channels.xml') && !GONE.has(n)).sort()) {
    for (const line of readFileSync(join(dir, f), 'utf8').match(/<channel [^>]*>[^<]*<\/channel>/g) || []) {
      const id = bare((line.match(/xmltv_id="([^"]*)"/) || [])[1]);
      if (id && playable.has(id) && !taken.has(id) && !found.has(id) && meta.has(id) && !meta.get(id).is_nsfw) found.set(id, line);
    }
  }
  const keep = [...found].map(([id, line]) => ({ id, line, s: score(id) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.id.localeCompare(b.id)).slice(0, cap);
  for (const k of keep) taken.add(k.id);
  if (!keep.length) { console.error(`  ${site}: nothing to ask`); continue; }
  writeFileSync(join(out, `${site}.channels.xml`),
    `<?xml version="1.0" encoding="UTF-8"?>\n<channels>\n${keep.map((k) => `  ${k.line}`).join('\n')}\n</channels>\n`);
  console.error(`  ${site}: ${keep.length} channels (of ${found.size} playable)`);
}
