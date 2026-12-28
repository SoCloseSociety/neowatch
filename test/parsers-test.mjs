// The pure readers of operator input and guides, and the address guard. No server, no network.
import { parseM3U } from '../server/src/sources.js';
import { parseXmltv, normEpgId } from '../server/src/epg.js';
import { isPrivateIp } from '../server/src/netguard.js';
import { parseDurationMs } from '../server/src/config.js';
import { classifyKind, stableId } from '../server/src/util.js';

let passed = 0, failed = 0;
const is = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? passed++ : failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)})`}`); };

// M3U
const m3u = (...l) => parseM3U(['#EXTM3U', ...l].join('\n'), 'T');
const [a] = m3u('#EXTINF:-1 tvg-id="One.fr" tvg-logo="https://l/x.png" group-title="News, World",One, the first', '#EXTVLCOPT:http-user-agent="My UA/1=2"', '#EXTVLCOPT:http-referrer=https://ref.example/', 'https://s.example/one.m3u8');
is([a.name, a.channelId, a.logo, a.countryName], ['One, the first', 'One.fr', 'https://l/x.png', 'News, World'], 'm3u: commas in the group and in the name');
is([a.userAgent, a.referrer], ['My UA/1=2', 'https://ref.example/'], 'm3u: user agent and referrer, quotes removed');
is(a.id, stableId('https://s.example/one.m3u8'), 'm3u: the id comes from the address');
is(m3u('#EXTINF:-1,A', 'https://s.example/a', '#EXTINF:-1,B', 'https://s.example/a').length, 1, 'm3u: one address, one channel');
is(m3u('#EXTINF:-1,A', 'rtmp://s.example/a', 'https://s.example/b').map((c) => c.name), ['s.example'], 'm3u: a refused address does not give its name to the next one');
is(parseM3U('\uFEFF#EXTM3U\r\n#EXTINF:-1,A\r\nhttps://s.example/a\r\n', '').map((c) => c.name), ['A'], 'm3u: Windows line ends and a byte order mark');
is(m3u('#EXTINF:-1 group-title="XXX",A', 'https://s.example/a').length, 0, 'm3u: adult groups are left out');
is(parseM3U('', 'T'), [], 'm3u: an empty list');

// XMLTV
const tv = (attrs, body) => parseXmltv(`<tv><programme ${attrs}>${body}</programme></tv>`).map;
const one = (attrs, body) => [...tv(attrs, body).values()][0]?.[0];
const at = 'channel="A.fr@SD" start="20261228120000 +0100" stop="20261228130000 +0100"';
is([one(at, '<title>x</title>').start, one(at, '').stop], [Date.UTC(2026, 11, 28, 11), Date.UTC(2026, 11, 28, 12)], 'xmltv: the time zone is applied');
is(one('channel="a" start="20261228120000 -0330"', '').start, Date.UTC(2026, 11, 28, 15, 30), 'xmltv: a negative half-hour zone');
is([...tv(at, '').keys()], ['a.fr'], 'xmltv: feed suffix and case do not matter');
is(normEpgId(null), '', 'xmltv: no id');
is(one(at, '<title lang="fr">Tom &amp; Jerry &lt;3 l&apos;ami</title>').title, "Tom & Jerry <3 l'ami", 'xmltv: named entities');
is(one(at, '<title>Caf&#233; &#xE9;t&#xe9; l&#39;an &#8217;</title>').title, 'Café été l\'an \u2019', 'xmltv: numeric entities');
is(one(at, '<title>&amp;#233;&amp;quot; &#0;&#x110000;&#xD800;</title>').title, 'é"', 'xmltv: text escaped twice, impossible characters dropped');
is(one(at, '<title><![CDATA[A & B]]></title>').title, 'A & B', 'xmltv: CDATA');
is(one(at, '<titles>no</titles><title>yes</title>').title, 'yes', 'xmltv: <titles> is not <title>');
is(tv('channel="a" start="soon"', '<title>x</title>').size, 0, 'xmltv: an unreadable time is skipped');

// Addresses the server must never be sent to
const priv = ['127.0.0.1', '10.8.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
  '::1', '::', '[::1]', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:7f00:1::', 'ff02::1', 'localhost', '', '127.1', '0177.0.0.1'];
is(priv.filter((ip) => !isPrivateIp(ip)), [], 'addresses: private, local and unreadable ones are refused');
is(['1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '192.167.1.1', '2606:4700::1111', '[2606:4700::1111]', '::ffff:1.1.1.1'].filter(isPrivateIp), [], 'addresses: public ones pass');

is(['500', '30s', '15m', '12h', '30 d', '2H', '', 'abc', '-5s', '1.5h', null].map(parseDurationMs), [500, 30000, 900000, 43200000, 2592000000, 7200000, null, null, null, null, null], 'durations');
is(['https://youtu.be/x', 'https://a/live.m3u8'].map(classifyKind), ['youtube', 'hls'], 'kinds');

console.log(`\nparsers: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
