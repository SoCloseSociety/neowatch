// The editorial order of the home rows (server/src/notable.js). Pure module, no server.
//   node test/notable-test.mjs
import { isNotable, notableBoost, notableIds, uniqueByName } from '../server/src/notable.js';

let passed = 0, failed = 0;
const ok = (cond, label, extra = '') => {
  if (cond) passed++; else failed++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${cond || !extra ? '' : ` -- ${extra}`}`);
};
const names = (l) => uniqueByName(l.map((name) => ({ name }))).map((x) => x.name).join('|');

ok(isNotable('TF1.fr') && isNotable('tf1.FR@SD'), 'known id, any case, with a feed suffix');
ok(!isNotable('111TV.it') && !isNotable('') && !isNotable(null) && !isNotable('TF1'), 'unknown, empty and countryless ids are not known');
ok(notableBoost('TF1.fr') > notableBoost('France2.fr') && notableBoost('France2.fr') > notableBoost('KTO.fr'), 'the list order is the display order');
ok(notableIds().every((id) => { const b = notableBoost(id); return b > 7 && b <= 8; }), 'every boost stays between 7 and 8 (under "online")');
ok(new Set(notableIds()).size === notableIds().length && notableIds().length > 200, 'no id twice', `${notableIds().length}`);
ok(!notableIds().some((id) => /^(canalplus|sky(cinema|sport|prima)|dazn|beinsports|rmcsport|hbo|disneychannel)/.test(id)), 'no pay-TV channel is put forward');
ok(names(['Avatar', 'Avatar', 'Becker']) === 'Avatar|Becker', 'one entry per name');
ok(names(['Best of Paradise Hotel: A', 'Best of Paradise Hotel: B']) === 'Best of Paradise Hotel: A', 'the parts of one series take one place');
ok(names(['Canal', 'Canal+', 'France 2', 'France 24', 'Télé', 'Tele']) === 'Canal|Canal+|France 2|France 24|Télé', 'close names stay apart, accents do not');
ok(uniqueByName([{ name: '' }, { name: '!!' }]).length === 2, 'names without letters are kept');

console.log(`\nnotable: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
