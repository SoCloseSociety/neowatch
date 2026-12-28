import { config } from './config.js';
import { safeFetch, readCapped } from './netguard.js';
import { fold } from './search.js';

// Public RSS headlines of two public broadcasters, used for ONE thing: saying that a
// programme of the guide is about a subject of the day ("In the news", source named on
// screen). Only title, link and date are kept, in memory. NEWS_RSS=off turns it off.
const FEEDS = {
  fr: [['France 24', 'https://www.france24.com/fr/rss'], ['France 24', 'https://www.france24.com/fr/sports/rss']],
  en: [['France 24', 'https://www.france24.com/en/rss'], ['France 24', 'https://www.france24.com/en/sport/rss'], ['Deutsche Welle', 'https://rss.dw.com/rdf/rss-en-all']],
  ru: [['Deutsche Welle', 'https://rss.dw.com/xml/rss-ru-news']],
};
const TTL_MS = 30 * 60_000;
const RETRY_MS = 5 * 60_000;
const DEADLINE_MS = 10_000;
const MAX_BYTES = 1024 * 1024;
const MAX_AGE_MS = 48 * 3600_000; // "the news" is at most two days old

const plain = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d{1,6});/g, (_, n) => { const c = Number(n); return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : ' '; })
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
const inside = (item, tag) => {
  const a = item.indexOf(`<${tag}>`);
  const b = a < 0 ? -1 : item.indexOf(`</${tag}>`, a);
  return b < 0 ? '' : plain(item.slice(a + tag.length + 2, Math.min(b, a + 2000)));
};

/** RSS 2.0 or RDF -> [{ title, link, at }], recent items only. Linear (indexOf). */
export function parseFeed(xml, now = Date.now()) {
  const out = [];
  let pos = 0;
  while (out.length < 120) {
    const a = xml.indexOf('<item', pos);
    if (a < 0) break;
    const b = xml.indexOf('</item>', a);
    if (b < 0) break;
    pos = b + 7;
    if (!/[\s>]/.test(xml[a + 5] || '')) { pos = a + 5; continue; } // <items>
    const item = xml.slice(a, b);
    const title = inside(item, 'title').slice(0, 220);
    const at = Date.parse(inside(item, 'pubDate') || inside(item, 'dc:date'));
    const link = inside(item, 'link');
    // No date = we cannot say it is today's news.
    if (!title || !Number.isFinite(at) || now - at > MAX_AGE_MS || at > now + 3600_000) continue;
    out.push({ title, link: /^https:\/\//.test(link) ? link.slice(0, 500) : null, at });
  }
  return out;
}

const cache = new Map(); // lang -> { at, items, busy }
async function load(lang) {
  const now = Date.now();
  const lists = await Promise.all(FEEDS[lang].map(async ([source, url]) => {
    try {
      const signal = AbortSignal.timeout(DEADLINE_MS);
      const res = await safeFetch(url, { headers: { 'User-Agent': 'NEOWATCH/1.0' }, signal });
      if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
      return parseFeed((await readCapped(res, MAX_BYTES)).toString('utf8'), now).map((h) => ({ ...h, source }));
    } catch { return null; }
  }));
  return lists.every((l) => l === null) ? null : lists.flatMap((l) => l || []);
}

/** Headlines at hand, never awaited by a request: the first call starts the download and
 * answers what is there (nothing), later ones refresh in the background. */
export function headlines(lang) {
  if (!config.newsRss) return [];
  const key = FEEDS[lang] ? lang : 'en';
  let c = cache.get(key);
  if (!c) cache.set(key, (c = { at: 0, items: [], busy: false }));
  if (!c.busy && Date.now() - c.at > TTL_MS) {
    c.busy = true;
    load(key).then((items) => {
      if (items) { c.items = items; c.at = Date.now(); } else c.at = Date.now() - TTL_MS + RETRY_MS;
    }).catch(() => { c.at = Date.now() - TTL_MS + RETRY_MS; }).finally(() => { c.busy = false; });
  }
  const now = Date.now();
  return c.items.filter((h) => now - h.at <= MAX_AGE_MS);
}

// Capitalised words that name nobody, and names too broad to mean "about this story".
const COMMON = new Set(('the a an le la les un une des du de el los las il lo gli der die das in on at en au aux et and or pour with why how what who when after pourquoi comment qui que quand apres avant '
  + 'live direct video photos news football tennis rugby basket sport sports monde world france french français francais paris london londres europe europeen european america americain american us usa uk '
  + 'russia russie russian russe rossiya germany allemagne german england italy italie spain espagne china chine noel christmas new year president premier league ligue minister ministre '
  + 'v na po iz za ob s i o eto kak chto').split(' '));

/** The names a headline speaks about, folded: runs of capitalised words ("Roland Garros",
 * "Olympique lyonnais" gives nothing sure) and single proper names. */
export function namesOf(title) {
  const words = String(title).replace(/[’']s\b/g, '').split(/\s+/);
  const out = { runs: [], singles: [] };
  let run = [];
  let first = false; // the run opens the headline: its capital says nothing ("Guerre en Ukraine")
  const close = () => {
    const kept = run.filter((w) => !COMMON.has(w) && w.length > 1);
    if (kept.length >= 2) out.runs.push(run.join(' '));
    else if (kept.length === 1 && kept[0].length >= 5 && !first) out.singles.push(kept[0]);
    run = [];
  };
  words.forEach((w, i) => {
    const bare = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^(?:[lLdDqQsSnN]|[jJ]usqu)[’'](?=\p{L})/u, '');
    if (/^\p{Lu}[\p{L}\p{N}’'.-]+$/u.test(bare)) {
      const f = fold(bare);
      if (!run.length && COMMON.has(f)) return; // "The", "France" do not open a name
      if (!run.length) first = i === 0;
      run.push(f);
      if (/[,:;.!?»")]$/.test(w)) close();
    } else close();
  });
  close();
  return out;
}

/** programmes -> those a headline of the day is about: the title carries a full name of
 * the headline, or a single name that at least two headlines speak of. */
export function crossNews(programmes, items) {
  const runs = new Map();
  const singles = new Map();
  for (const h of items) {
    const n = namesOf(h.title);
    for (const r of n.runs) if (!runs.has(r)) runs.set(r, h);
    for (const s of new Set([...n.singles, ...n.runs.flatMap((r) => r.split(' ').filter((w) => w.length >= 5 && !COMMON.has(w)))])) {
      if (!singles.has(s)) singles.set(s, []);
      singles.get(s).push(h);
    }
  }
  const out = [];
  for (const p of programmes) {
    const t = ` ${fold(p.title)} `;
    let h = null;
    for (const [r, head] of runs) if (t.includes(` ${r} `)) { h = head; break; }
    if (!h && ['news', 'sports', 'documentary'].includes(p.theme)) {
      for (const [s, heads] of singles) if (heads.length >= 2 && t.includes(` ${s} `)) { h = heads[0]; break; }
    }
    if (h) out.push({ ...p, news: { title: h.title, source: h.source, link: h.link } });
  }
  return out;
}
