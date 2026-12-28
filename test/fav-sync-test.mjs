// web/src/lib/favSync.ts: favorites of one account on several devices. Pure, no server.
import { mergeFavorites as m } from '../web/src/lib/favSync.ts';

let passed = 0, failed = 0;
const is = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? passed++ : failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)})`}`); };
const r = (drop, fetch, want, write) => ({ drop, fetch, want, write });
is(m(null, ['a'], ['b']), r([], ['b'], ['a', 'b'], true), 'first exchange: nothing is lost on either side');
is(m(['a', 'b'], ['a', 'b'], ['b']), r(['a'], [], ['b'], false), 'removed on another device: it leaves this one');
is(m(['a', 'b'], ['b'], ['a', 'b']), r([], [], ['b'], true), 'removed here: it leaves the account');
is(m(['a'], ['a', 'c'], ['a', 'd']), r([], ['d'], ['a', 'c', 'd'], true), 'added on both sides: both are kept');
is(m(['a'], ['a'], ['a']), r([], [], ['a'], false), 'nothing changed: nothing is written');
is(m(['a'], [], []), r([], [], [], false), 'removed on both sides');
is(m([], ['a'], ['a', 'x']), r([], ['x'], ['a', 'x'], false), 'an address this device cannot show stays on the account');
is(m(null, [], ['a', 'b']), r([], ['a', 'b'], ['a', 'b'], false), 'a device that lost its memory never empties the account');
console.log(`\nfavsync: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
