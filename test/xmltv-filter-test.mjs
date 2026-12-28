// scripts/epg/xmltv-filter.mjs: the streaming reader of the whole-file guide sites. No server, no network.
import { filterXmltv, xmltvTime } from '../scripts/epg/xmltv-filter.mjs';

let passed = 0, failed = 0;
const check = (name, ok, extra = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` ${extra}`}`); };
const from = Date.UTC(2026, 11, 28), to = from + 2 * 86_400_000;
const P = (ch, start, stop, title) => `<programme channel="${ch}" start="${start}" stop="${stop}"><title lang="en">${title}</title></programme>`;
const xml = `<?xml version="1.0"?><tv><channel id="a"><display-name>Été A</display-name></channel>${[
  P('a', '20261228100000 +0000', '20261228110000 +0000', 'Été &amp; co'), P('b', '20261228100000 +0000', '20261228110000 +0000', 'Not asked'),
  P('a', '20261228110000 +0000', '20261228120000 +0000', 'Film'), P('a', '20261228120000 +0000', '20261228130000 +0000', 'Film'),
  P('a', '20261227230000 +0000', '20261228000000 +0000', 'Yesterday'), P('a', '20261230010000 +0300', '20261230020000 +0300', 'Still in the window'),
  P('a', '20261230000000 +0000', '20261230010000 +0000', 'Too late')].join('\n')}</tv>`;
const run = (size) => filterXmltv((function* () { for (let i = 0; i < xml.length; i += size) yield xml.slice(i, i + size); })(), new Map([['a', 'A.fr@SD']]), from, to);

check('time zones', xmltvTime('20261228030000 +0300') === from && xmltvTime('20261228') !== from);
const whole = await run(xml.length);
check('only the asked channel, inside the window', whole.length === 3 && whole.every((p) => p.id === 'A.fr@SD'), JSON.stringify(whole));
check('a film cut in parts is one programme', whole[1].start === '20261228110000 +0000' && whole[1].stop === '20261228130000 +0000');
for (const n of [1, 7, 64]) check(`same answer in pieces of ${n}`, JSON.stringify(await run(n)) === JSON.stringify(whole));
let threw = false;
try { await filterXmltv(['<programme channel="a">' + 'x'.repeat(1_100_000)], new Map(), from, to); } catch { threw = true; }
check('a broken file stops instead of filling the memory', threw);
console.log(`\nxmltv-filter: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
