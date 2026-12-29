// "On air now" and "In the news": what a guide programme is, and what may be recommended.
// Pure modules (server/src/onair.js, freecheck.js, headlines.js), no server, no network.
//   node test/onair-test.mjs
import { themeOf, disciplineOf, stateOf, cleanTitle, dropLiveLabel, isEmptyTitle, isAdultTitle, isFixture, DISCIPLINES, disciplineLabel } from '../server/src/onair.js';
import { isFreeBroadcast, isPayBrand } from '../server/src/freecheck.js';
import { parseFeed, namesOf, crossNews } from '../server/src/headlines.js';

let passed = 0, failed = 0;
const is = (got, want, label) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  if (good) passed++; else failed++;
  console.log(`  ${good ? 'PASS' : 'FAIL'}  ${label}${good ? '' : ` -- got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const NOW = Date.UTC(2026, 11, 28, 20, 0);
const state = (title, more = {}) => stateOf({ title, start: NOW, now: NOW, theme: 'sports', ...more });

// Themes: the real category words of the guides we read
for (const [category, want, own] of [
  ['Sport/Calcio', 'sports'], ['Sport', 'sports'], ['Cinéma', 'movies'], ['Film/Commedia', 'movies'], ['Série TV', 'series'], ['Intrattenimento/Fiction', 'series'],
  ['Jeunesse', 'kids'], ['Ragazzi e Musica/Cartoni Animati', 'kids'], ['Ragazzi e Musica/Musica', 'music'], ['Mondo e Tendenze/Documentario', 'documentary'], ['Informazione/Notiziario', 'news'],
  ['Mondo e Tendenze/Cucina', null, ['movies']], ['Intrattenimento/Quiz', null, ['general']], ['Informazione/Sport', null, ['news']], ['Informazione/Sport', 'sports', ['sports']],
  ['News & Information', null, ['series']], ['News & Information', 'news', ['news']], ['', 'sports', ['sports']], ['Autre', 'news', ['news']], ['', null, ['news', 'sports']], ['', null, ['general']], ['Divertissement', null, ['kids']], ['', 'kids', ['kids']], ['', null, []],
]) is(themeOf({ title: 'X', category, channelCategories: own || [] }), want, `theme "${category}" on [${own || ''}]`);

// Sports, in the languages of the guides
for (const [title, want, more] of [
  ['Ligue 1 : Lyon - Marseille', 'football'], ['Calcio Campionato Italiano Serie A', 'football'], ['Футбол. Чемпионат России', 'football'], ['Boston Celtics - Miami Heat', 'basketball', { category: 'Sport/Basket' }],
  ['Tennis ATP: Season Review Show', 'tennis'], ['GP Italia: Gara', 'motor', { category: 'Sport/Motori' }], ['L’année F1 2026', 'motor'], ['Top 14 : Toulouse - Toulon', 'rugby'], ['MMA : UFC Classiques', 'combat'],
  ['NFL: Chiefs at Bills', 'americanfootball'], ['Biathlon Weltcup', 'winter'], ['Хоккей. Матч', 'hockey'], ['Extra Time with Paul Ross', null], ['Week-end', 'motor', { channel: 'ACI Sport TV' }], ['Studio', 'tennis', { channel: 'SuperTennis' }],
  ['EHF Men\'s Champions League: GOG vs Kielce', 'handball'], ['Strongman Champions League: Dubai', null], ['Studio 42 with Bob Costas', 'baseball', { channel: 'MLB' }], ['Bob: Weltcup', 'winter'], ['World Poker Tour: WPT Grand Prix de Paris', 'poker'], ['Grand Prix de Monaco', 'motor'], ['Football America!', 'americanfootball', { channel: 'DraftKings Network' }], ['Football: PSG vs Lens', 'football'], ['SailGP Highlights', 'sailing', { channel: 'Red Bull TV' }], ['Football: Oregon State vs. Fresno State', 'americanfootball', { channel: 'Pac-12 Insider' }],
]) is(disciplineOf({ title, ...more }), want, `sport of "${title}"`);
is(DISCIPLINES.every((d) => ['en', 'fr', 'ru'].every((l) => disciplineLabel(d, l))), true, 'every sport has its name in three languages');
is(disciplineLabel('football', 'de') === 'Football' && disciplineLabel(null, 'fr') === null, true, 'unknown language falls back to English, no sport has no label');

// Live, on air or rerun
for (const [title, want, more] of [
  ['Roma - Juventus', 'air'], ['Live: Roma - Juventus', 'live'], ['Roma - Juventus (live)', 'live'], ['Cyclisme : Paris-Nice en direct', 'live'], ['Calcio - in diretta', 'live'], ['Футбол. Прямая трансляция', 'live'],
  ['Only Live Once. Kona Rookie Games', 'air'], ['News Live', 'air', { theme: 'news' }], ['Le direct BFMTV', 'air', { theme: 'news' }], ['MTV Live', 'air', { theme: 'music' }], ['Live: Queen', 'air', { theme: 'music' }],
  ['Roma - Juventus (replica)', 'replay'], ['Live: Highlights', 'replay'], ['MMA : UFC Classiques', 'replay'], ['CHIO Aachen 2019', 'replay'], ['The Polo Show 2020 2021', 'replay'], ['Mondial 2026', 'air'],
  ['Magnolia Dreams 21/12/2026', 'replay'], ['Magnolia Dreams 28/12/2026', 'air'], ['Roma - Juventus', 'replay', { seenBefore: true }], ['Live: Roma - Juventus', 'replay', { seenBefore: true }], ['Lazio 1974', 'air', { theme: 'movies' }], ['Обзор тура', 'replay'], ['Football: A vs. B (11/28/16)', 'replay'], ['Football: A vs. B (12/28/26)', 'air'], ['GOG vs Kielce', 'replay', { channel: 'Pluto TV Handbold Highlights' }],
]) is(state(title, more), want, `"${title}"${more?.seenBefore ? ' already shown' : ''} is ${want}`);

// Titles
is(cleanTitle('Stag. 2026 - Report'), 'Report', 'season prefix removed');
is(cleanTitle('Calcio Campionato Italiano Serie A - Ep. 48 -'), 'Calcio Campionato Italiano Serie A', 'episode suffix removed');
is(cleanTitle('Ep. 11 - Enrico Vanzina'), 'Enrico Vanzina', 'episode prefix removed');
is(dropLiveLabel('(LIVE) Bronco Studios'), 'Bronco Studios', 'the Live badge already says it');
is(dropLiveLabel('Live: Lakers vs Celtics'), 'Lakers vs Celtics', 'leading label removed');
is(dropLiveLabel('PSG - Lens (en direct)'), 'PSG - Lens', 'trailing label removed');
is(dropLiveLabel('Only Live Once'), 'Only Live Once', 'a word of the title stays');
is(dropLiveLabel('(Live) News'), '(Live) News', 'never left with an empty title');
is(cleanTitle('Roma - Juventus'), 'Roma - Juventus', 'a fixture is left alone');
is(['Ep.10', 'News', '(sans titre)', 'Programmes de la nuit', 'Documentario', '', 'TouchedByAKiller-feature-eng-spa'].every((t) => isEmptyTitle(t)), true, 'titles that name nothing are dropped');
is([isEmptyTitle('Sky News', 'Sky News HD'), isEmptyTitle('RaiNews', 'Rai 2'), isEmptyTitle('Report', 'Rai 3'), isEmptyTitle('24')], [true, true, false, false], 'so is the name of the channel itself');
is(['Roma - Juventus', 'Lakers vs Celtics', 'Rugby: Galles - Nuova Zelanda'].every(isFixture) && !['Report', 'Jean-Pierre', 'GP Italia: Gara'].some(isFixture), true, 'fixtures are recognised');

// What may be recommended
const ch = (name, channelId, url) => isFreeBroadcast({ name, channelId, url });
is(ch('SuperTennis', 'SuperTennis.it', 'https://live.hiway.media/a.m3u8'), true, 'a listed free channel');
is(ch('Red Bull TV', 'RedBullTV.at', 'https://rbmn-live.akamaized.net/a.m3u8'), true, 'a free channel of its own editor');
is(ch('NFL Channel', 'NFLChannel.us', 'https://x.amagi.tv/a.m3u8'), true, 'a channel of a free ad-supported service');
is(ch('Sky Sport Uno', 'SkySportUno.it', 'https://x.amagi.tv/a.m3u8') || ch('DAZN 1', 'DAZN1.uk', 'https://jmp2.uk/a') || ch('Canal+ Foot', 'CanalPlusFoot.fr', 'https://jmp2.uk/a'), false, 'pay TV, even on a free host');
is(ch('Rai Sport', 'RaiSport.it', 'http://omxx.net/a.m3u8') || ch('TF1', 'TF1.fr', 'http://81.2.3.4/tf1.m3u8'), false, 'a free channel restreamed by someone else');
is(ch('Unknown Sport', 'UnknownSport.xx', 'https://cdn.example.com/a.m3u8') || ch('X', '', '') || isFreeBroadcast(null), false, 'not established = not recommended');
is(['beIN SPORTS XTRA', 'L\'Equipe', 'France 2', 'Canal 26', 'Skyline', 'ESPN8: The Ocho', 'Match! TV'].filter(isPayBrand), [], 'names close to a pay brand are not pay TV');
is(['beIN Sports 1', 'Canal+ Sport', 'Sky Sport F1', 'Eurosport 1', 'ESPN 2', 'Match! Premier', 'HBO'].filter((n) => !isPayBrand(n)), [], 'pay brands are recognised');

// A family screen
is(['Sex Therapy', 'Sex and the City', 'Emmanuelle - film érotique', 'Секс по дружбе', 'Porno Valley', 'SEXY Beach'].filter((t) => !isAdultTitle(t)), [], 'adult titles are never put forward');
is(['Middlesex v Essex', 'La Sexta Noticias', 'Essex Girls', 'Sexta-feira', 'Eros Ramazzotti Live', 'Sextuplets', 'Hardcore Pawn'].filter((t) => isAdultTitle(t)), [], 'names that only look like it stay');
is(isAdultTitle('Late show', 'Adult'), true, 'the category of the guide counts');

// Headlines
const item = (t, d) => `<item><title><![CDATA[${t}]]></title><link>https://n.example/1</link><pubDate>${new Date(d).toUTCString()}</pubDate></item>`;
is(parseFeed(`<rss><channel><title>Feed</title>${item('Guerre en Ukraine', NOW - 3600e3)}${item('Vieux', NOW - 72 * 3600e3)}<item><title>Sans date</title></item></channel></rss>`, NOW).map((h) => h.title), ['Guerre en Ukraine'], 'only dated headlines of the last two days');
is(parseFeed('<item><title>x', NOW), [], 'a cut feed gives nothing');
is(namesOf('Premier League: Manchester City put pressure on Arsenal'), { runs: ['manchester city'], singles: ['arsenal'] }, 'names of a headline');
is(namesOf('Guerre dans le pays'), { runs: [], singles: [] }, 'the capital of the first word names nobody');
const heads = ['Raid sur Kiev en Ukraine', 'La paix en Ukraine', 'Arrivée de Novak Djokovic', 'Une rue de Valence'].map((title) => ({ title, source: 'S', link: null }));
const cross = (title, theme = 'news') => crossNews([{ title, theme }], heads).map((p) => p.news.title);
is(cross('Ukraine This Week'), ['Raid sur Kiev en Ukraine'], 'a name two headlines speak of');
is(cross('Valence la belle'), [], 'a single name in one headline is not a trend');
is(cross('Ukraine, mon amour', 'movies'), [], 'a single name never pulls a film in');
is(cross('Finale : Novak Djokovic - Sinner', 'sports'), ['Arrivée de Novak Djokovic'], 'a full name is enough');
is(cross('Ukrainer unterwegs'), [], 'whole words only');

console.log(`\nonair: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
