import { fold as latin } from './search.js';

// What a guide programme IS: its theme, its sport, and whether it is live. Pure functions,
// no I/O (test/onair-test.mjs). Guides disagree on everything: French and Italian category
// words, English free services with their own, others with none at all; so the category
// comes first, then the words of the title, then the channel.
//
// House rule: "live" is only said when the guide says so. A programme we know nothing
// about is "on air", and one that carries a sign of a rerun is a "replay".

// fold() spells Cyrillic in Latin letters. The Russian words below are written in Russian,
// so a Cyrillic text is matched as it is, after its Latin spelling.
const fold = (s) => {
  const raw = String(s ?? '');
  return /[\u0400-\u04ff]/.test(raw) ? `${latin(raw)} ${raw.toLowerCase().replace(/ё/g, 'е')}` : latin(raw);
};

export const THEMES = ['sports', 'news', 'movies', 'series', 'kids', 'music', 'documentary'];

const LABELS = {
  football: ['Football', 'Football', 'Футбол'],
  tennis: ['Tennis', 'Tennis', 'Теннис'],
  basketball: ['Basketball', 'Basket', 'Баскетбол'],
  motor: ['Motorsport', 'Auto et moto', 'Автоспорт'],
  rugby: ['Rugby', 'Rugby', 'Регби'],
  combat: ['Combat sports', 'Combat', 'Единоборства'],
  cycling: ['Cycling', 'Cyclisme', 'Велоспорт'],
  golf: ['Golf', 'Golf', 'Гольф'],
  hockey: ['Ice hockey', 'Hockey', 'Хоккей'],
  handball: ['Handball', 'Handball', 'Гандбол'],
  volleyball: ['Volleyball', 'Volley', 'Волейбол'],
  americanfootball: ['American football', 'Foot américain', 'Американский футбол'],
  baseball: ['Baseball', 'Baseball', 'Бейсбол'],
  cricket: ['Cricket', 'Cricket', 'Крикет'],
  winter: ['Winter sports', 'Sports d’hiver', 'Зимние виды'],
  athletics: ['Athletics', 'Athlétisme', 'Лёгкая атлетика'],
  swimming: ['Swimming', 'Natation', 'Плавание'],
  equestrian: ['Horse sports', 'Équitation', 'Конный спорт'],
  sailing: ['Sailing', 'Voile', 'Парусный спорт'],
  cue: ['Snooker and billiards', 'Billard', 'Бильярд'],
  extreme: ['Extreme sports', 'Sports extrêmes', 'Экстрим'],
  poker: ['Poker', 'Poker', 'Покер'],
};
const LANG_AT = { en: 0, fr: 1, ru: 2 };
export const DISCIPLINES = Object.keys(LABELS);
export const disciplineLabel = (id, lang) => LABELS[id]?.[LANG_AT[lang] ?? 0] || null;

// Tested in order on folded text (no accents, lower case, single spaces), so the narrow
// ones come before the wide ones ("american football" before "football").
const SPORT_WORDS = [
  [null, /\bstrongman\b/], // "Strongman Champions League" is no football
  ['poker', /\b(poker|pokergo|wpt)\b|покер/], // before motorsport: "WPT Grand Prix de Paris"
  ['americanfootball', /\b(nfl|super bowl|american football|football america|football americain|college football|cfl|pac 12|acc digital|big ten)\b/],
  ['rugby', /\b(rugby|top 14|six nations|sei nazioni|tournoi des 6 nations|pro d2|nrl)\b|регби/],
  ['handball', /\b(handball|hand ball|handbold|handboll|ehf|pallamano|balonmano)\b|гандбол/],
  ['volleyball', /\b(volley|volleyball|pallavolo|voleibol|voley)\b|волейбол/],
  ['basketball', /\b(basket|basketball|nba|wnba|euroleague|euroligue|eurolega|ncaa basketball|baloncesto)\b|баскетбол/],
  ['baseball', /\b(baseball|mlb|world series)\b|бейсбол/],
  ['cricket', /\b(cricket|ipl|t20|ashes)\b|крикет/],
  ['hockey', /\b(hockey|nhl|khl)\b|хоккей/],
  ['tennis', /\b(tennis|supertennis|atp|wta|roland garros|wimbledon|davis cup|coupe davis|coppa davis|padel|pickleball)\b|теннис/],
  ['golf', /\b(golf|pga|lpga|liv golf|dp world|ryder cup|masters d augusta)\b|гольф/],
  ['combat', /\b(boxe|boxing|boxeo|pugilato|mma|ufc|pfl|bellator|glory|kickboxing|judo|karate|lutte|catch|wrestling|wwe|muay thai|combat|combate|k 1|bare knuckle|swerve|fight night|fight sports)\b|бокс|единоборств|борьба/],
  ['motor', /\b(f1|formule 1|formula 1|formula one|formula e|motogp|moto gp|moto2|moto3|superbike|wrc|rallye|rally|rallycross|nascar|indycar|24 heures du mans|le mans|endurance wec|motocross|supercross|motorsport|motorsports|motor sport|motori|racer|racing|nhra|dakar|karting|monster jam|automobilismo|auto moto|gran premio|grand prix de|aci sport|automotoracing)\b|формула|ралли|автоспорт/],
  ['cycling', /\b(cyclisme|cycling|ciclismo|tour de france|giro d italia|vuelta|cyclo cross|cyclocross|velo|paris roubaix|bmx)\b|велоспорт/],
  ['winter', /\b(ski|skiing|biathlon|snowboard|slalom|patinage|figure skating|sci alpino|sci di fondo|curling|bobsleigh|bob weltcup|weltcup|luge)\b|биатлон|лыж|фигурн/],
  ['athletics', /\b(athletisme|athletics|atletica|atletismo|marathon|track and field|diamond league)\b|атлетик/],
  ['swimming', /\b(natation|swimming|nuoto|natacion|water polo|pallanuoto|diving)\b|плавание/],
  ['equestrian', /\b(equitation|equestrian|equestri|equidia|hippisme|hippique|horse racing|horse tv|jumping international|fei|polo show|chio|quinte|galoppo|trotto|ippica|rodeo|pbr|bull riding|equtv)\b|конный/],
  ['sailing', /\b(voile|vela|sailing|sailgp|regate|regata|vendee globe|america s cup|nautical)\b|парус/],
  ['cue', /\b(snooker|billard|billiard|billiards|biliardo|9 ball|kozoom)\b|бильярд/],
  ['extreme', /\b(surf|surfing|skate|skateboard|x games|freeride|extreme sports?|red bull (?!racing|salzburg|leipzig)|parkour|climbing|escalade|fuel tv)\b|экстрим/],
  ['football', /\b(football|foot|futbol|calcio|soccer|fussball|ligue 1|ligue 2|ligue des champions|champions league|europa league|conference league|premier league|serie a|serie b|bundesliga|liga|laliga|copa america|coppa italia|coupe de france|fa cup|world cup|coupe du monde|mondiali|euro 20\d\d|can 20\d\d|mls|libertadores|golazo|fifa|uefa|solocalcio|futsal)\b|футбол/],
];
const SPORT_OF_CATEGORY = [
  ['football', /calcio/], ['motor', /motori/], ['tennis', /tennis/], ['basketball', /basket/], ['rugby', /rugby/], ['golf', /golf/], ['equestrian', /equestri/], ['sailing', /vela/],
  ['athletics', /atletica/], ['swimming', /nuoto/], ['volleyball', /volley/], ['handball', /pallamano/], ['winter', /sci\b|invernali/], ['cycling', /ciclismo/], ['combat', /pugilato|arti marziali|boxe/],
];

const AMERICAN = /\b(nfl|pac 12|acc|sec network|college)\b/;

/** The sport, or null. `category` and `title` first; the channel last. */
export function disciplineOf({ title = '', desc = '', category = '', channel = '' }) {
  const cat = fold(category);
  if (/^sport|sport$|sport /.test(cat)) for (const [id, re] of SPORT_OF_CATEGORY) if (re.test(cat)) return id;
  for (const text of [fold(title), cat, fold(channel), fold(String(desc || '').slice(0, 160))]) {
    if (!text) continue;
    for (const [id, re] of SPORT_WORDS) {
      if (!re.test(text)) continue;
      // "Football" on an American college or NFL channel is the American one.
      return id === 'football' && AMERICAN.test(fold(channel)) ? 'americanfootball' : id;
    }
  }
  return null;
}

// Category words of the guides we read -> our themes. First match wins.
const THEME_OF_CATEGORY = [
  ['movies', /^(film|cinema|movie|movies|telefilm$|tv movie|spielfilm|feature film|pelicula|кино|фильм)/],
  ['sports', /^sports?\b|informazione sport|magazine sport|tendenze sport|спорт/],
  ['kids', /jeunesse|cartoni|bambini|children|kids|kinder|animazione|dessin anime|ragazzi e musica (telefilm|educational|magazine|altro)|детск|мульт/],
  ['music', /ragazzi e musica (musica|concerto|classica|sinfonica)|tendenze musica|^musi[ckq]|concert|музык/],
  ['documentary', /documentari|documentaire|documentary|dokumentation|natura|scienza|storia|nature|science|history|avventura|viaggi|mondi e culture|reportage|animali|документал/],
  ['series', /^serie|fiction|soap|telenovela|sit com|sitcom|telefilm|giallo|drama|^series|сериал/],
  ['news', /notiziario|informazione (news|economia|regioni)|^news|nachrichten|journal|новост/],
];

/** Theme of a programme, or null when nothing establishes it. A category that belongs to
 * another genre (cooking, games) gives null: a cooking show on a film channel is no film. */
export function themeOf({ title = '', category = '', channelCategories = [] }) {
  const cat = fold(category);
  const own = THEMES.filter((t) => channelCategories.includes(t));
  if (cat) {
    for (const [theme, re] of THEME_OF_CATEGORY) {
      if (!re.test(cat)) continue;
      // Sky Italia files whole news channels under "Informazione/Sport": the title is then
      // often just "News". Trust it only on a sport channel.
      if (theme === 'sports' && /^informazione/.test(cat) && !own.includes('sports')) return null;
      // Pluto TV files gold digging and the like under "News & Information".
      if (theme === 'news' && /^news information/.test(cat) && !own.includes('news')) return null;
      return theme;
    }
  }
  // No useful category: a channel devoted to ONE of our themes speaks for its programmes.
  // Not for children's channels: at night they air stand-up filed under "Divertissement".
  if (own[0] === 'kids' && cat && !/^(other|general)/.test(cat)) return null;
  if (own.length === 1 && (!cat || /^(autre|altr|other|general|entertainment|divertissement|intrattenimento|culture infos)/.test(cat))) return own[0];
  if (own.includes('sports') && disciplineOf({ title })) return 'sports';
  return null;
}

const REPLAY = /\b(replica|repliche|replay|rediffusion|redif|repeat|rerun|classic|classics|classiques?|classici|highlights?|best of|le meilleur de|il meglio di|season review|review|retro|throwback|flashback|archives?|archivio|vintage|legends?|legendes?|leggende|greatest|remastered|rewind|recap|resume|sintesi|memorable|wiederholung|zusammenfassung|resumen|storia d|the story|encore|revive|temporada \d+|saison \d+ (?:episode|ep))\b|повтор|обзор|лучшее/;
// Said by the guide as a label ("Live: ...", "... (live)", "... en direct"), not a word of
// the title: "Only Live Once", "News Live" and "MTV Live" say nothing sure.
const LIVE = /^\s*(?:live|direct|direkt|diretta|en direct|en vivo|ao vivo)\s*[:|–-]|[([]\s*(?:live|direct|en direct|diretta|in diretta|direkt|en vivo|en directo|ao vivo)\s*[)\]]|[|–-]\s*(?:live|en direct|in diretta|diretta|en vivo|en directo|ao vivo)\s*$|\s(?:en direct|in diretta|en vivo|en directo|ao vivo)\s*(?:$|[:|,])|прямой эфир|прямая трансляция/iu;
const NOT_LIVE = /\b(?:concert|session|acoustic|unplugged)\b/i;

/** 'live' (the guide says so), 'replay' (a sign of a rerun) or 'air'. */
export function stateOf({ title = '', desc = '', start, now = Date.now(), theme = null, seenBefore = false, channel = '' }) {
  const raw = String(title);
  const year = new Date(now).getUTCFullYear();
  const t = fold(raw);
  const texts = `${t} ${fold(String(desc || '').slice(0, 300))}`;
  if (theme === 'sports') {
    if (REPLAY.test(texts) || seenBefore) return 'replay';
    // A past year in the title ("Stag. 2019", "CHIO Aachen 2019"), a season that is over
    // ("2020 2021"), or a printed date that is not today's.
    const years = (raw.match(/\b(19[5-9]\d|20[0-4]\d)\b/g) || []).map(Number);
    if (years.length && Math.max(...years) < year) return 'replay';
    // "(11/28/16)" on American services: month first, two digits for the year.
    const us = raw.match(/\((\d{1,2})\/(\d{1,2})\/(\d{2})\)/);
    if (us && Math.abs(Date.UTC(2000 + +us[3], +us[1] - 1, +us[2], 12) - start) > 36 * 3600_000) return 'replay';
    if (/\b(highlights|classics?|retro|vintage)\b/.test(fold(channel))) return 'replay';
    const d = raw.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b/);
    if (d && Math.abs(Date.UTC(+d[3], +d[2] - 1, +d[1], 12) - start) > 36 * 3600_000) return 'replay';
  }
  if ((theme === 'sports' || theme === 'news') && LIVE.test(raw) && !NOT_LIVE.test(raw)) return 'live';
  return 'air';
}

// "Stag. 2026 - Report" -> "Report"; "Serie A - Ep. 48 -" -> "Serie A".
export function cleanTitle(title) {
  let s = String(title || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:stag\.?|stagione|saison|season)\s*\d+\s*(?:ep\.?\s*\d+\s*)?-\s*/i, '');
  s = s.replace(/^(?:ep|episode|episodio|puntata)\.?\s*\d+\s*[-:]\s+(?=\S)/i, '');
  s = s.replace(/\s*-\s*(?:stag\.?\s*\d+\s*)?ep\.?\s*\d+(?:\s*-.*)?$/i, '');
  s = s.replace(/\s*-\s*stag\.?\s*\d+\s*$/i, '');
  return s.replace(/^[\s-]+|[\s-]+$/g, '');
}

// "(LIVE) Bronco Studios" next to a Live badge says it twice. Only for a programme whose
// state is 'live': "Queen (Live)" is the name of a concert.
const LIVE_LABEL = /^\s*(?:live|direct|en direct|diretta|en vivo)\s*[:|–-]\s*(?=\S)|[([]\s*(?:live|direct|en direct|diretta|in diretta|direkt|en vivo|en directo|ao vivo)\s*[)\]]/giu;
export function dropLiveLabel(title) {
  const s = String(title || '').replace(LIVE_LABEL, ' ').replace(/\s+/g, ' ').replace(/^[\s:-]+|[\s:-]+$/g, '');
  return isEmptyTitle(s) ? title : s;
}

// Titles that name no programme: nothing to show for them.
const EMPTY = /^(?:(?:ep|episode|episodio|puntata|folge)\.? ?\d+|news|sport|sports|documentario|documentary|film|programmes? (?:de (?:la )?nuit|non communique.*|start .*)|this is bbc .*|kommende kampe|veckans matcher|rainews|rai news.*|sans titre|no (?:title|information|programme.*|data)|to be announced|tba|fin des programmes|programmazione notturna|sendepause|off air|paid programming?|teleachat.*|teleshopping.*|infomercial|n a|programme|programming|live|unknown)$/;
// So does the channel's own name ("Sky News" on Sky News), or a file name.
export function isEmptyTitle(title, channel = '') {
  const t = fold(title);
  if (t.length < 2 || EMPTY.test(t) || (/^\S{20,}$/.test(String(title).trim()) && /[-_]/.test(title))) return true;
  const bare = (x) => fold(x).replace(/\b(?:hd|sd|tv|channel)\b/g, '').replace(/ /g, '');
  return !!channel && bare(title) === bare(channel);
}

/** "Roma - Juventus", "Lakers vs Celtics": a fixture, shown before magazines. */
// Never put forward on a family screen (28/12/2026: "Sex Therapy" stood among the first four of Home).
// Whole words only ("Middlesex", "La Sexta" are fine). The channel and its guide keep the programme.
const ADULT = /\b(?:sex|sexe|sexo|sesso|seks|sexy|sexual\w*|sexuel\w*|sexuell\w*|porn\w*|erot\w*|playboy|xxx|striptease|strip club|escort girls?)\b/;
export function isAdultTitle(title, category = '') {
  return ADULT.test(fold(title)) || /\b(?:adults?|adulte|erot\w*|porn\w*)\b/.test(fold(category));
}

export function isFixture(title) {
  const s = cleanTitle(title);
  if (/\s(?:vs?\.?|@|contre|contro)\s/i.test(s)) return true;
  return /^(?:[^:]{2,30}:\s*)?\p{Lu}[\p{L}\d.' ]{2,24} [-–] \p{Lu}[\p{L}\d.' ]{2,24}$/u.test(s);
}
