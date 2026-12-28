// web/src/lib/logoTone.ts: which plate a logo reads on. Pure, no server.
import { plateFor } from '../web/src/lib/logoTone.ts';

let passed = 0, failed = 0;
const is = (got, want, name) => { got === want ? passed++ : failed++; console.log(`  ${got === want ? 'PASS' : 'FAIL'}  ${name}${got === want ? '' : ` (got "${got}")`}`); };
const W = 48, H = 27;
const img = (f) => { const d = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) d.set(f(i % W, Math.floor(i / W)), i * 4); return d; };
const inside = (x, y) => x > 8 && x < 40 && y > 6 && y < 20;
const ink = (rgb, back = [0, 0, 0, 0]) => plateFor(img((x, y) => (inside(x, y) ? [...rgb, 255] : back)), W);
is(ink([10, 10, 10]), 'light', 'black ink on nothing: the light plate');
is(ink([20, 60, 150]), 'light', 'dark blue ink: the light plate');
is(ink([250, 250, 250]), '', 'white ink: the dark plate');
is(ink([230, 40, 40]), '', 'red ink: the dark plate');
is(ink([250, 250, 0], [0, 0, 0, 255]), '#000000', 'its own black rectangle is extended, no square on the card');
is(ink([200, 0, 0], [255, 255, 255, 255]), '#ffffff', 'its own white rectangle is extended');
is(plateFor(img((x) => [x * 5, 0, 200, 255]), W), '', 'a gradient or a photo keeps the usual plate');
is(plateFor(img(() => [0, 0, 0, 0]), W), '', 'nothing drawn: the usual plate');
console.log(`\nlogotone: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
