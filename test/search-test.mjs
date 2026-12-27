// Search engine (server/src/search.js): what people really type must find the channel.
// Pure module, no server, no network.   node test/search-test.mjs
import { buildDoc, categoryWords, countryWords, distance, fold, languageWords, searchDocs } from '../server/src/search.js';

let passed = 0, failed = 0;
const ok = (cond, label, extra = '') => {
  if (cond) passed++; else failed++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${cond || !extra ? '' : ` -- ${extra}`}`);
};

const ch = (name, country, lang, cat, alt = []) => ({
  name,
  _search: buildDoc({ names: [name, ...alt], context: [...countryWords(country), ...languageWords(lang), ...categoryWords(cat)] }),
});
const CHANNELS = [
  ch('TF1', 'FR', 'fra', 'general'), ch('TF1 Series Films', 'FR', 'fra', 'movies'),
  ch('France 2', 'FR', 'fra', 'general'), ch('France 3', 'FR', 'fra', 'general'), ch('France 24', 'FR', 'fra', 'news'),
  ch('Africa 24', 'FR', 'fra', 'news'), ch('Franceinfo', 'FR', 'fra', 'news'), ch('BFM TV', 'FR', 'fra', 'news'), ch('BFM2', 'FR', 'fra', 'news'),
  ch('Canal+', 'FR', 'fra', 'movies'), ch('Canal+ Docs', 'FR', 'fra', 'documentary'), ch('Canal Mas', 'UY', 'spa', 'general', ['Canal Plus']),
  ch("L'Equipe", 'FR', 'fra', 'sports'), ch('RTL9', 'LU', 'fra', 'general'), ch('Euronews', 'FR', 'fra', 'news'),
  ch('Al Jazeera', 'QA', 'ara', 'news'), ch('Al Jazeera Documentary', 'QA', 'ara', 'documentary'),
  ch('Rai 1', 'IT', 'ita', 'general', ['Rai Uno']), ch('Bahrain Sports 1', 'BH', 'ara', 'sports'),
  ch('Channel One', 'RU', 'rus', 'general', ['Pervyy Kanal']), ch('Russia-24', 'RU', 'rus', 'news'),
  ch('La Une', 'BE', 'fra', 'general'), ch('Das Erste', 'DE', 'deu', 'general'), ch('Télé Lyon', 'FR', 'fra', 'general'),
  ch('Discovery Channel', 'UK', 'eng', 'documentary'), ch('Charterfeber', 'SE', 'swe', 'travel'), ch('arte', 'DE', 'fra', 'culture'),
  ch('86', 'RU', 'rus', 'general', ['C86 Surgut']), ch('الجزيرة مباشر', 'QA', 'ara', 'news'),
];
const run = (q, list = CHANNELS) => {
  const r = searchDocs(list, q, (x) => x._search);
  return { match: r.match, names: r.hits.sort((a, b) => b.score - a.score).map((h) => h.item.name) };
};
const first = (q, name, match) => {
  const r = run(q);
  ok(r.names[0] === name && (!match || r.match === match), `"${q}" -> ${name}${match ? ` (${match})` : ''}`, `${r.match}: ${r.names.slice(0, 4).join(', ')}`);
};

console.log('\n## spacing, accents, punctuation');
for (const q of ['tf1', 'TF 1', 'TF-1']) first(q, 'TF1', 'exact');
for (const q of ['france 24', 'france24', 'FRANCE24', '  France   24 ']) first(q, 'France 24', 'exact');
for (const q of ['france 2', 'France2']) first(q, 'France 2', 'exact');
for (const q of ['bfm tv', 'bfmtv', 'BFM-TV']) first(q, 'BFM TV', 'exact');
for (const q of ['canal+', 'canal +', 'canal plus', 'canalplus']) first(q, 'Canal+', 'exact');
for (const q of ["l'equipe", 'L’Équipe', 'lequipe', 'equipe']) first(q, "L'Equipe", 'exact');
for (const q of ['al jazeera', 'aljazeera', 'al-jazeera']) first(q, 'Al Jazeera', 'exact');
for (const q of ['france info', 'franceinfo']) first(q, 'Franceinfo', 'exact');
for (const q of ['rtl 9', 'rtl9']) first(q, 'RTL9', 'exact');
first('tele lyon', 'Télé Lyon', 'exact');
first('الجزيرة', 'الجزيرة مباشر', 'exact');

console.log('\n## other names and other alphabets');
first('rai uno', 'Rai 1', 'exact');
first('первый канал', 'Channel One', 'exact');
first('россия 24', 'Russia-24', 'exact');
first('евроньюс', 'Euronews', 'exact');
ok(run('canal plus').names.indexOf('Canal+ Docs') < run('canal plus').names.indexOf('Canal Mas'), 'a name that starts right beats another channel\'s other name');

console.log('\n## words around the name');
first('tf1 en direct', 'TF1', 'relaxed');
first('france 2 hd', 'France 2', 'relaxed');
first('chaine france 24', 'France 24', 'relaxed');
first('la une', 'La Une', 'exact');

console.log('\n## typos (only when nothing matches)');
first('eurnews', 'Euronews', 'close');
first('fance 24', 'France 24', 'close');
first('discvoery', 'Discovery Channel', 'close');
first('aljazira', 'Al Jazeera', 'close');
ok(!run('fance 24').names.includes('France 2'), 'a number is never a typo of another number');
ok(run('tf3').match === 'none', 'a short name is never corrected (tf3 is not tf1)');
ok(run('zzzzqq').match === 'none' && !run('zzzzqq').names.length, 'nonsense finds nothing');

console.log('\n## country, language, category');
ok(run('espagne', [ch('24 Horas', 'ES', 'spa', 'news'), ...CHANNELS]).names[0] === '24 Horas', 'a French country name finds its channels');
ok(run('chaine allemande').names.includes('Das Erste'), '"chaine allemande" finds a German channel');
ok(run('спорт').names.includes("L'Equipe"), 'a Russian category word finds sport');
ok(run('actualites').names.includes('France 24') && !run('actualites').names.includes('TF1'), 'a category word keeps to its category');
ok(run('angleterre').names.includes('Discovery Channel'), 'the UK code resolves (it is GB in Intl)');

console.log('\n## noise stays out');
ok(!run('france24').names.includes('TF1'), '"france24" does not list every French channel');
ok(!run('rai 1').names.includes('Bahrain Sports 1'), '"rai" does not match inside Bahrain when Rai 1 exists');
ok(run('arte').names.at(-1) === 'Charterfeber', 'a match inside a word comes last');
ok(run('uipe').names[0] === "L'Equipe", 'a match inside a word still counts');
for (const q of ['', '   ', '!!!', '...']) ok(run(q).match === 'none' && !run(q).names.length, `${JSON.stringify(q)} finds nothing, no throw`);
for (const q of ['(', '[a-', '\\', '*', '%', '\u0000', '👍', 'constructor', '__proto__']) ok(Array.isArray(run(q).names), `${JSON.stringify(q)} is only text`);

console.log('\n## helpers');
ok(fold('Télé Œuvre ß & Ко') === 'tele oeuvre ss ko', 'fold', fold('Télé Œuvre ß & Ко'));
ok(distance('discovery', 'discvoery', 2) === 1, 'a swap costs 1');
ok(distance('abc', 'xyz', 1) > 1 && distance('ab', 'abcdef', 2) > 2, 'the distance gives up above its limit');

console.log('\n## speed (12 000 channels)');
const big = Array.from({ length: 12000 }, (_, i) => ch(`${CHANNELS[i % CHANNELS.length].name} ${i.toString(36)} Regional`, 'FR', 'fra', 'general'));
for (const q of ['france 24', 'eurnewz reginal', 'a b c d e f g h i j k l', 'x'.repeat(100)]) {
  const t = performance.now();
  run(q, big);
  const ms = performance.now() - t;
  ok(ms < 1000, `"${q.slice(0, 24)}" in ${Math.round(ms)} ms`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
