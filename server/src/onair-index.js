import { Router } from 'express';
import { selectChannels, ensureCatalog, projectChannel } from './catalog.js';
import { airing, epgEnabled, epgStamp, hasEpg, programmesOf } from './epg.js';
import { isPremium } from './auth.js';
import { isFreeBroadcast } from './freecheck.js';
import { isNotable } from './notable.js';
import { getHealth } from './health.js';
import { headlines, crossNews } from './headlines.js';
import { fold } from './search.js';
import { THEMES, DISCIPLINES, disciplineLabel, disciplineOf, themeOf, stateOf, cleanTitle, isEmptyTitle, isAdultTitle, isFixture } from './onair.js';

// GET /api/epg/onair   what is on now and shortly, by theme and by sport
// GET /api/epg/trends  what the guide and today's headlines have in common
// Additive routes (NEO_CONNECTOR.md section 1). Only channels whose free broadcast is
// established are put forward here (freecheck.js), and "live" is only said by the guide.

const AHEAD_MS = 3 * 3600_000;
const TRENDS_AHEAD_MS = 12 * 3600_000;
const TTL_MS = 60_000;
const LANG3 = { fr: 'fra', en: 'eng', ru: 'rus' };
const LANGS = ['en', 'fr', 'ru'];

let built = null; // { at, stamp, now: [], soon: [], cover }

function entryOf(it, p, now, repeated) {
  let title = cleanTitle(p.title);
  if (isEmptyTitle(title, it.name)) return null;
  const theme = themeOf({ title, category: p.cat, channelCategories: it.categories || [] });
  if (!theme) return null;
  if (theme !== 'news' && isAdultTitle(title, p.cat)) return null; // a news story may name the subject
  const discipline = theme === 'sports' ? disciplineOf({ title, desc: p.desc, category: p.cat, channel: it.name }) : null;
  const state = stateOf({ title: p.title, desc: p.desc, start: p.start, now, theme, channel: it.name, seenBefore: theme === 'sports' && repeated(p) });
  // The state already says it: "Live: Roma - Juventus" reads "Roma - Juventus".
  if (state === 'live') title = title.replace(/^\s*(?:live|direct|en direct|diretta|en vivo)\s*[:|–-]\s*(?=\S)/i, '');
  return { it, title, start: p.start, stop: p.stop || null, theme, discipline, state, fixture: theme === 'sports' && isFixture(title) };
}

function build(now) {
  const seen = new Set();
  const nowList = [];
  const soonList = [];
  const cover = Object.fromEntries(THEMES.map((t) => [t, { channels: 0, withGuide: 0 }]));
  for (const it of selectChannels({ hideOffline: true, sort: 'smart', page: 1, limit: 100_000 }).items) {
    const id = String(it.channelId || '').split('@')[0].toLowerCase();
    const guide = !!id && hasEpg(id);
    for (const c of it.categories || []) if (cover[c]) { cover[c].channels++; if (guide) cover[c].withGuide++; }
    if (!guide || seen.has(id) || it.tier === 'premium' || !isFreeBroadcast(it)) continue;
    seen.add(id);
    const a = airing(id, now, TRENDS_AHEAD_MS);
    if (!a) continue;
    // The same title earlier on the same channel (an hour apart at least): a rerun.
    let firsts = null;
    const repeated = (p) => {
      if (!firsts) { firsts = new Map(); for (const q of programmesOf(id)) { const k = fold(q.title); if (!firsts.has(k)) firsts.set(k, q.start); } }
      return p.start - (firsts.get(fold(p.title)) ?? p.start) > 3600_000;
    };
    const e = a.now && entryOf(it, a.now, now, repeated);
    if (e) nowList.push(e);
    for (const p of a.soon) { const s = entryOf(it, p, now, repeated); if (s) soonList.push(s); }
  }
  return { at: now, stamp: epgStamp(), now: nowList, soon: soonList, cover };
}

function current() {
  const now = Date.now();
  if (!built || built.stamp !== epgStamp() || now - built.at > TTL_MS || now < built.at) built = build(now);
  return built;
}

const weight = (e, lang) => (e.state === 'live' ? 9 : e.state === 'replay' ? -7 : 0)
  + (e.fixture ? 5 : 0) + (e.discipline ? 1 : 0)
  + (getHealth(e.it.url)?.online === true ? 6 : 0)
  + (isNotable(e.it.channelId) ? 3 : 0)
  + ((e.it.languages || []).includes(LANG3[lang]) ? 5 : 0);

// One entry per title: two channels showing the same match take one place, the best one.
function best(list, lang, byStart) {
  const ranked = list.map((e) => ({ e, w: weight(e, lang) })).sort((a, b) => b.w - a.w || a.e.start - b.e.start || a.e.it.name.localeCompare(b.e.it.name));
  const titles = new Set();
  const perChannel = new Map();
  const out = [];
  for (const { e } of ranked) {
    const k = fold(e.title);
    const n = perChannel.get(e.it.id) || 0;
    if (titles.has(k) || n >= 2) continue;
    titles.add(k);
    perChannel.set(e.it.id, n + 1);
    out.push(e);
  }
  return byStart ? { ranked: out, order: (l) => l.sort((a, b) => a.start - b.start) } : { ranked: out, order: (l) => l };
}

// No theme asked: the best of each theme in turn, reruns left out.
function mixed(list, lang, limit) {
  const rows = THEMES.map((t) => best(list.filter((e) => e.theme === t && e.state !== 'replay'), lang).ranked);
  const out = [];
  const used = new Set();
  for (let i = 0; out.length < limit && rows.some((r) => i < r.length); i++) {
    for (const r of rows) {
      const e = r[i];
      if (!e || used.has(e.it.id) || out.length >= limit) continue;
      used.add(e.it.id);
      out.push(e);
    }
  }
  return out;
}

const show = (e, lang, premiumOk) => ({
  title: e.title, start: e.start, stop: e.stop, theme: e.theme, state: e.state, fixture: e.fixture,
  discipline: e.discipline, disciplineLabel: disciplineLabel(e.discipline, lang),
  channel: projectChannel(e.it, premiumOk),
  ...(e.news ? { news: e.news } : {}), ...(e.channels ? { channels: e.channels } : {}),
});

export const onairRouter = Router();
const text = (v) => (typeof v === 'string' ? v : '');
const langOf = (req) => (LANGS.includes(req.query.lang) ? req.query.lang : 'en');
const limitOf = (req, dflt) => Math.min(60, Math.max(1, parseInt(text(req.query.limit), 10) || dflt));

onairRouter.get('/epg/onair', async (req, res) => {
  try {
    await ensureCatalog();
    const lang = langOf(req);
    const limit = limitOf(req, 24);
    const theme = text(req.query.theme);
    const discipline = text(req.query.discipline);
    if ((theme && !THEMES.includes(theme)) || (discipline && !DISCIPLINES.includes(discipline))) return res.status(400).json({ error: 'unknown theme or discipline' });
    const premiumOk = isPremium(req.user);
    const c = current();
    const at = Date.now();
    // The index lives a minute: a programme that ended meanwhile is no longer "now".
    const nowAll = c.now.filter((e) => !e.stop || e.stop > at);
    const soonAll = c.soon.filter((e) => e.start > at && e.start <= at + AHEAD_MS);
    let now, soon, disciplines = [];
    if (!theme && !discipline) {
      now = mixed(nowAll, lang, limit);
      soon = mixed(soonAll, lang, limit).sort((a, b) => a.start - b.start);
    } else {
      const wanted = discipline ? 'sports' : theme;
      const inTheme = (l) => l.filter((e) => e.theme === wanted);
      if (wanted === 'sports') {
        // Counted on what the page would show, now and shortly, so a filter is never empty.
        const count = new Map();
        for (const e of [...best(inTheme(nowAll), lang).ranked, ...best(inTheme(soonAll), lang).ranked]) if (e.discipline) count.set(e.discipline, (count.get(e.discipline) || 0) + 1);
        disciplines = [...count].sort((a, b) => b[1] - a[1] || DISCIPLINES.indexOf(a[0]) - DISCIPLINES.indexOf(b[0])).map(([id, n]) => ({ id, label: disciplineLabel(id, lang), count: n }));
      }
      const pick = (l, byStart) => { const b = best(inTheme(l).filter((e) => !discipline || e.discipline === discipline), lang, byStart); return b.order(b.ranked.slice(0, limit)); };
      now = pick(nowAll, false);
      soon = pick(soonAll, true);
    }
    res.json({ enabled: epgEnabled(), at, theme: discipline ? 'sports' : theme || null, discipline: discipline || null, disciplines, now: now.map((e) => show(e, lang, premiumOk)), soon: soon.map((e) => show(e, lang, premiumOk)), coverage: c.cover });
  } catch {
    res.status(503).json({ error: 'catalog unavailable' });
  }
});

// Two rows at most, each naming where it comes from; nothing to say = no row.
onairRouter.get('/epg/trends', async (req, res) => {
  try {
    await ensureCatalog();
    const lang = langOf(req);
    const limit = limitOf(req, 12);
    const premiumOk = isPremium(req.user);
    const at = Date.now();
    const c = current();
    const all = [...c.now.filter((e) => !e.stop || e.stop > at), ...c.soon.filter((e) => e.start > at && e.start < at + TRENDS_AHEAD_MS)].filter((e) => e.state !== 'replay');
    const rows = [];
    const news = best(crossNews(all, headlines(lang)), lang).ranked.slice(0, limit);
    if (news.length) rows.push({ kind: 'news', sources: [...new Set(news.map((e) => e.news.source))], items: news.map((e) => show(e, lang, premiumOk)) });
    // The same programme on three different channels or more, now or shortly.
    const byTitle = new Map();
    for (const e of all) {
      const k = fold(e.title);
      if (k.length < 5 || e.theme === 'news') continue; // a bulletin relayed at night is no trend
      if (!byTitle.has(k)) byTitle.set(k, []);
      byTitle.get(k).push(e);
    }
    const guide = [...byTitle.values()].map((l) => ({ l, n: new Set(l.map((e) => fold(e.it.name))).size })).filter((x) => x.n >= 3)
      .sort((a, b) => b.n - a.n).slice(0, limit).map(({ l, n }) => ({ ...best(l, lang).ranked[0], channels: n }));
    if (guide.length) rows.push({ kind: 'guide', sources: [], items: guide.map((e) => show(e, lang, premiumOk)) });
    res.json({ enabled: epgEnabled(), at, rows });
  } catch {
    res.status(503).json({ error: 'catalog unavailable' });
  }
});
