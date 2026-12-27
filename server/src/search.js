// One search engine for channels and radios: pure functions, no I/O, no state but the
// caller's items. People type "france24", "canal plus", "lequipe", "первый канал",
// "tf1 en direct" or "eurnews"; a plain substring test on the name finds none of them.
//
//   doc   = buildDoc({ names, context })          once per item, at index time
//   found = searchDocs(items, query, (it) => it._search)
//           -> { hits: [{ item, score }], match: 'exact' | 'relaxed' | 'close' | 'none' }
//
// How a query matches, best first: the whole name, the start of the name, a word of the
// name, words split between the name and the context (country, language, category). Only
// when that finds nothing: without the filler words ("hd", "live", "chaine"), then with a
// typo tolerance. Scores leave room (steps >= 40) for the caller's own tie-breaks.

const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ў: 'u', ф: 'f', х: 'kh',
  ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};
const LETTERS = { ß: 'ss', œ: 'oe', æ: 'ae', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

/** Lowercase words of letters and digits: no accent, Cyrillic romanized, "+" read as "plus". */
export function fold(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u0400-\u04ff]/g, (c) => CYRILLIC[c] ?? c)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[ßœæøłđðþı]/g, (c) => LETTERS[c])
    .replace(/\+/g, ' plus ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/yy/g, 'y') // "Pervyy" / "Pervy"
    .trim();
}

const isDigit = (c) => c >= '0' && c <= '9';

// A name ready to match: its words glued together, and where each word starts in that
// string. A letter/digit change also starts a word, so "TF1", "TF 1" and "tf1" are alike.
function buildName(name) {
  const text = fold(name);
  let glued = '';
  const starts = [];
  for (const word of text.split(' ')) {
    if (!word) continue;
    for (let i = 0; i < word.length; i++) {
      if (i === 0 || isDigit(word[i]) !== isDigit(word[i - 1])) starts.push(glued.length + i);
    }
    glued += word;
  }
  return { glued, starts };
}

/** `names`: the display name first, then the other names. `context`: country, categories... */
export function buildDoc({ names = [], context = [] }) {
  const seen = new Set();
  const list = [];
  for (const n of names) {
    const b = buildName(n);
    if (!b.glued || seen.has(b.glued)) continue;
    seen.add(b.glued);
    list.push(b);
  }
  return { names: list, context: [...new Set(context.flatMap((c) => fold(c).split(' ')).filter(Boolean))] };
}

// Same thing, two spellings that no rule can derive.
const SYNONYMS = new Map(Object.entries({
  rossiya: ['russia'], evronyus: ['euronews'], usa: ['states'], ussr: ['soviet'],
}));
// Words around a channel name that rarely belong to it.
const FILLER = new Set(('hd fhd uhd sd 4k live direct direkt en vivo diretta online stream streaming gratuit free tv tele television '
  + 'chaine chaines channel channels kanal la le les the sur regarder watch pryamoy efir smotret').split(' '));

export const TOKENS_MAX = 8;

const startsAWord = (name, token) => name.starts.some((i) => name.glued.startsWith(token, i));

// "allemandes" finds "allemand", "sports" finds "sport": the word typed may be slightly longer.
function inContext(doc, token) {
  return doc.context.some((w) => w === token
    || (token.length >= 3 && w.startsWith(token))
    || (w.length >= 5 && token.length - w.length <= 2 && token.startsWith(w) && !/\d/.test(token)));
}

function scoreName(name, glued, tokens, forms) {
  if (name.glued === glued) return 1000;
  // Closer lengths first: "france 2" puts "France 24" before "France 2 Bretagne Est".
  const close = Math.round((30 * glued.length) / Math.max(glued.length, name.glued.length));
  if (name.glued.startsWith(glued)) {
    // Ends on a word: "rai 1 hd" for "rai 1", before "rai 15".
    return (name.starts.includes(glued.length) ? 700 : 600) + close;
  }
  if (startsAWord(name, glued)) return 480 + close;
  if (tokens.every((_, i) => forms[i].some((f) => startsAWord(name, f)))) return 380 + close;
  return 0;
}

function scoreDoc(doc, glued, tokens, forms) {
  let best = 0;
  for (let i = 0; i < doc.names.length; i++) {
    const s = scoreName(doc.names[i], glued, tokens, forms);
    // Another name counts a little less, and never beats a display name that starts right
    // ("Canal Plus" is also Canal Mas, in Uruguay: Canal+ Docs comes first).
    if (s) best = Math.max(best, i === 0 ? s : Math.min(690, s - 45));
  }
  if (best) return best;
  // Every word somewhere: the name, another name, or the context.
  let inName = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (doc.names.some((n) => forms[i].some((f) => startsAWord(n, f)))) inName++;
    else if (!forms[i].some((f) => inContext(doc, f))) return 0;
  }
  return inName ? 100 + Math.round((100 * inName) / tokens.length) : 60;
}

// Inside a word ("news" in "Euronews"): worth showing, after everything else. Short words
// match too much that way, so they only count when nothing better exists.
const scoreInside = (doc, tokens) => (doc.names.some((n) => tokens.every((t) => n.glued.includes(t))) ? 1 : 0);

// Optimal string alignment distance (a swap of two letters costs 1), given up above `max`.
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}
// A number is never a typo of another number ("france 3" is not "france 2").
const typosAllowed = (t) => (/\d/.test(t) || t.length < 4 ? 0 : t.length < 8 ? 1 : 2);

// The pieces of a name a typed word can be a typo of: one word, or two glued ("aljazeera").
function pieces(name) {
  if (name.pieces) return name.pieces;
  const out = [];
  const { glued, starts } = name;
  for (let i = 0; i < starts.length; i++) {
    out.push(glued.slice(starts[i], starts[i + 1]));
    if (i + 1 < starts.length) out.push(glued.slice(starts[i], starts[i + 2]));
  }
  return (name.pieces = out);
}

function closeHits(items, docOf, tokens) {
  const maxes = tokens.map(typosAllowed);
  if (!maxes.some(Boolean)) return [];
  const memo = tokens.map(() => new Map()); // piece -> typos: a word shared by 1000 names is compared once
  const typos = (i, piece) => {
    let d = memo[i].get(piece);
    if (d === undefined) {
      d = piece === tokens[i] ? 0 : distance(tokens[i], piece, maxes[i]);
      memo[i].set(piece, d);
    }
    return d;
  };
  const hits = [];
  for (const item of items) {
    const doc = docOf(item);
    let best = Infinity;
    let score = 0;
    for (const name of doc.names) {
      let sum = 0;
      for (let i = 0; i < tokens.length && sum < best; i++) {
        if (startsAWord(name, tokens[i])) continue;
        let low = maxes[i] + 1;
        if (maxes[i]) for (const p of pieces(name)) low = Math.min(low, typos(i, p));
        sum += low <= maxes[i] ? low : Infinity;
      }
      if (sum >= best) continue;
      best = sum;
      score = 400 - 50 * sum - Math.min(40, name.glued.length) - (name === doc.names[0] ? 0 : 45);
    }
    if (score) hits.push({ item, score });
  }
  return hits;
}

// "news", "sport", "кино": a category typed in the search box. The caller's order (online,
// close to home) then says more than "the name happens to start with News".
const isTopic = (tokens) => tokens.every((t) => TOPICS.has(t));

function strict(items, docOf, typed) {
  const glued = typed.join('');
  const tokens = [...new Set(typed)];
  const forms = tokens.map((t) => [t, ...(SYNONYMS.get(t) || [])]);
  const topic = isTopic(tokens);
  const hits = [];
  const inside = [];
  for (const item of items) {
    const doc = docOf(item);
    let score = scoreDoc(doc, glued, tokens, forms);
    if (topic && score < 1000 && tokens.every((t) => inContext(doc, t))) score = 720 + (score > 200 ? 8 : 0);
    if (score) hits.push({ item, score });
    else if (scoreInside(doc, tokens)) inside.push({ item, score: 1 });
  }
  return hits.length && tokens.some((t) => t.length < 4) ? hits : hits.concat(inside);
}

/** Every item matching `query`, with a score (higher = better, unsorted). */
export function searchDocs(items, query, docOf) {
  const typed = fold(query).split(' ').filter(Boolean).slice(0, TOKENS_MAX);
  if (!typed.length) return { hits: [], match: 'none' };
  let hits = strict(items, docOf, typed);
  if (hits.length) return { hits, match: 'exact' };
  const core = typed.filter((t) => !FILLER.has(t));
  const relaxed = core.length > 0 && core.length < typed.length;
  if (relaxed) {
    hits = strict(items, docOf, core);
    if (hits.length) return { hits, match: 'relaxed' };
  }
  hits = closeHits(items, docOf, [...new Set(core)]);
  return { hits, match: hits.length ? 'close' : 'none' };
}

// ------------------------------------------------------------ context words
// Country, language and category names in the languages of the app, so "espagne",
// "allemand" or "спорт" work whatever the language of the catalog.
const LANGS = ['en', 'fr', 'ru'];
const displayNames = (type) => LANGS.map((l) => new Intl.DisplayNames([l], { type, fallback: 'none' }));
const regions = displayNames('region');
const languages = displayNames('language');
const nameIn = (sets, code) => sets.map((d) => { try { return d.of(code) || ''; } catch { return ''; } });

const memoize = (fn) => { const m = new Map(); return (k) => { if (!m.has(k)) m.set(k, fn(k)); return m.get(k); }; };
export const countryWords = memoize((code) => (code
  ? [code, ...nameIn(regions, code === 'UK' ? 'GB' : code), ...({ UK: ['gb', 'england', 'angleterre', 'англия'], US: ['usa', 'америка', 'сша'] }[code] || [])]
  : []));
export const languageWords = memoize((code) => (code ? nameIn(languages, code) : []));

const CATEGORY_WORDS = {
  animation: 'dessins animes cartoon anime мультфильмы', auto: 'voiture automobile moto cars авто', business: 'economie finance bourse экономика бизнес',
  classic: 'classique retro классика', comedy: 'comedie humour комедия юмор', cooking: 'cuisine recettes food кухня', culture: 'culture arts культура',
  documentary: 'documentaire documentaires docs документальные', education: 'education apprendre образование', entertainment: 'divertissement развлечения',
  family: 'famille семья', general: 'generaliste общие', interactive: 'interactif', kids: 'enfants enfant jeunesse children дети детские',
  legislative: 'parlement parliament politique парламент', lifestyle: 'art de vivre стиль', movies: 'films film cinema кино фильмы',
  music: 'musique clips музыка', news: 'actualites actualite infos info actu новости', outdoor: 'chasse peche nature природа', relax: 'detente relaxation релакс',
  religious: 'religion foi религия', science: 'sciences наука', series: 'serie сериалы', shop: 'teleachat shopping покупки',
  sports: 'sport спорт', travel: 'voyage voyages путешествия', weather: 'meteo погода',
};
export const categoryWords = (id) => (CATEGORY_WORDS[id] ? [id, CATEGORY_WORDS[id]] : []);
const TOPICS = new Set(Object.entries(CATEGORY_WORDS).flatMap(([id, words]) => [id, ...fold(words).split(' ')]).filter((w) => w.length > 3));
