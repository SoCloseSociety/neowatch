import { isNotable } from './notable.js';

// Which channels may be PUT FORWARD (spotlight, "on air now", trends). Every channel of the
// catalogue stays in its lists and in the search; this only decides what we recommend.
// The rule is an allowlist: a channel is put forward when its free broadcast is
// established, never because nobody listed it as pay TV.
//   - it is in the editorial list of free channels (notable.js), or in FREE below, or its
//     stream comes from the operator of a free ad-supported service (FREE_HOSTS);
//   - and its name is not a pay-TV brand;
//   - and its stream has a real host name, not a bare address or a known restreamer
//     (a free channel restreamed by someone else is not an official broadcast).

// Free-to-air, or offered free online by their own editor. iptv-org ids.
const FREE = new Set((
  'ACISportTV.it EQUtv.it SuperTennis.it RaiSport.it Sportitalia.it Sportitalia24.it SportitaliaMotori.it SportitaliaSolocalcio.it HorseTV.it NauticalChannel.it SanMarinoRTVSport.sm '
  + 'LEquipe.fr Africa24Sport.fr KozoomTV.fr RedBullTV.at ORFSportPlus.at Teledeporte.es Esport3.es RealMadridTV.es BetisTV.es MoreThanSportsTV.de Sport1.de '
  + 'TRTSpor.tr TRTSporYildiz.tr ASpor.tr HTSporTV.tr TJKTV.tr FBTV.tr SuspilneSport.ua Belarus5.by QazSport.kz RTSHSport.al TVRSport.ro CBCSport.az LRTPlius.lt M4Sport.hu '
  + 'DDSports.in AlkassOne.qa SharjahSports.ae OmanSportsTV.om BahrainSports1.bh KTVSport.kw JordanSport.jo AlIraqiaSport.iq '
  + 'FIFAPlus.uk talkSPORT.uk FITE247.us RallyTV.us FTFSports.us BEKSports.us StadiumTV.us Kabaddi24x7.in'
).toLowerCase().split(/\s+/));

const FREE_HOSTS = [
  'amagi.tv', 'wurl.tv', 'wurl.com', 'frequency.stream', 'jmp2.uk', 'pluto.tv', 'plex.tv', 'samsung.wurl.tv', 'sofast.tv', 'ottera.tv', 'otteravision.com',
  'transmit.live', 'rakuten.tv', 'xumo.com', 'tubi.io', 'redbull.com', 'cbsivideo.com', 'nbcuni.com', 'getpublica.com', 'zype.com', 'vgcdn.net',
  // public broadcasters serving their own channels
  'rtve.es', '3catdirectes.cat', 'ors.at', 'france24.com', 'francetelevisions.fr', 'ftven.fr', 'arte.tv', 'ard-mcdn.de', 'zdf.de', 'dwstream', 'rai.it', 'rtp.pt', 'nhk.or.jp', 'nhkworld.jp', 'bbc.co.uk', 'aljazeera.com', 'aljazeera.net', 'lrt.lt', 'euronews.com',
];

const RESTREAMERS = ['omxx.net', 'dyndns.org', 'dynu.net', 'dpdns.org', 'workers.dev', 'alwaysdata.net', 'githubusercontent.com', 'freem3u.xyz', 'rezofoot.tv', 'aynaott.com', 'smartplaytv.in', 'pishow.tv', 'ektv.in', 'tangotv.in', 'iptv-24.net', 'google.com', 'tinyurl.com'];

const PAY = new RegExp('(^|[^a-z])(?:' + [
  'sky (?:sport|cinema|uno|atlantic|racing|nature|arte|crime|investigation|serie|max|documentar)', 'sky ?1', 'dazn', 'bein(?! ?sports xtra)', 'canal ?\\+', 'canal\\+', 'canal plus', 'eurosport', 'espn(?!8)', 'fox sports', 'fs[12]', 'movistar',
  'supersport', 'setanta', 'viaplay', 'ziggo', 'arena ?sport', 'nova sport', 'tnt sports', 'bt sport', 'premier sports', 'rmc sport', 'eleven', 'polsat sport', 'digi sport', 'cosmote',
  'sport tv ?\\d', 'sportv', 'match!(?! ?tv)', 'khl', 'willow', 'nba tv', 'nfl (?:network|redzone)', 'nhl (?:network|antenaplay)', 'mlb network', 'nba antenaplay', 'golf channel', 'sec network', 'big ten', 'acc network', 'nesn', 'marquee', 'tsn(?! the ocho)', 'sportsnet', 'ten sports', 'star sports', 'sony (?:ten|sports)', 'tigo sports', 'dsports', 'tudn', 'orange sport', 'max sport', 'prima sport', 'spiler', 'fightbox', 'fast ?& ?fun', 'filmbox', 'cinemax', 'hbo', 'showtime', 'starz', 'encore', 'epix', 'mgm\\+', 'axn', 'ocs', 'cin[eé] ?\\+', 'paramount (?:network|channel)', 'disney', 'nickelodeon', 'nick jr', 'nicktoons', 'cartoon network', 'boomerang', 'discovery', 'national geographic', 'nat ?geo', 'history channel', 'animal planet', 'amc$', 'syfy', 'warner tv', 'comedy central', 'zee ', 'star (?:movies|plus)', 'sony ', 'colors', 'utsav', 'viasat', 'tv ?1000', 'mezzo', 'stingray', 'osn', 'rotana', 'amedia', 'multisport',
].join('|') + ')', 'i');

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}
const under = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));

export const isPayBrand = (name) => PAY.test(String(name || ''));

/** May this channel be recommended? `it` = { name, channelId, url }. */
export function isFreeBroadcast(it) {
  if (!it || !it.url || isPayBrand(it.name)) return false;
  const host = hostOf(it.url);
  if (!host || /^[\d.]+$/.test(host) || host.startsWith('[') || under(host, RESTREAMERS)) return false;
  const id = String(it.channelId || '').split('@')[0].toLowerCase();
  return isNotable(id) || FREE.has(id) || under(host, FREE_HOSTS);
}
