// Channels most viewers know, in display order: an EDITORIAL list, not an audience
// measure (no source we use has one). Without it every home row and list was A to Z:
// "111 TV, A2i TV, Acheloos TV". Free-to-air or officially free online services only:
// never put a pay-TV channel forward here. Ids are iptv-org ids; one that leaves the
// catalogue is simply unused. First in the list = first on screen, all else equal.
const BY_COUNTRY = {
  fr: 'TF1 France2 France3 M6 France24 BFMTV arte France5 Franceinfo CNews LCI W9 TMC TFX France4 Gulli RMCStory RMCDecouverte 6ter TF1SeriesFilms CStar T18 NOVO19 LEquipe LCP EuronewsFrench TV5Monde TV5MondeInfo TV5MondeFranceBelgiumSwitzerlandMonaco BFMBusiness BFM2 BFMTechCo RMCLife Africa24 AfricanewsFrench NRJHits TraceUrban KTO MyZenTV EuronewsEnglish EuronewsGerman EuronewsItalian EuronewsSpanish EuronewsRussian EuronewsPortuguese AfricanewsEnglish',
  uk: 'BBCOne BBCTwo BBCNews ITV1 Channel4 BBCThree BBCFour ITV2 ITV3 ITV4 GBNews TalkTV CBBC CBeebies BBCScotland BBCAlba S4C BBCParliament PBSAmerica RealWild HistoryHit Wonder TogetherTV FIFAPlus talkSPORT NOWRock Now80s Now70s Now90s00s Pop TinyPop TrueCrime TopGear MrBeanAnimated BBCArabic BBCPersian IranInternational',
  de: 'DasErste ZDF RTL ProSieben DW 3sat KiKA ZDFneo ZDFinfo phoenix tagesschau24 WELT ntv One VOX KabelEins RTLZwei Nitro DMAX ARDalpha NDRFernsehen WDRFernsehen MDRFernsehen BRFernsehen SWRFernsehenHD N24Doku DeluxeMusic Sport1 TELE5 Sixx',
  it: 'Rai1 Rai2 Rai3 Canale5 Italia1 Rete4 LA7 RaiNews24 TV8 Nove Rai4 Rai5 RaiMovie RaiSport RaiStoria RaiPremium TGCom24 RaiGulp RaiYoyo RealTime DMAX Cine34 Iris La5 20 LA7d Super K2 SuperTennis Sportitalia RadioItaliaTV RTL1025TV DeejayTV TV2000 FoodNetwork MediasetExtra',
  es: 'La1 La2 Cuatro Telecinco LaSexta 24Horas Teledeporte Clan TV3 3CatInfo Neox Nova Mega Energy Divinity Boing DMAX Trece Telemadrid CanalSurAndalucia ETB2 TVEInternacionalEurope RealMadridTV Esport3 Atrescine ElPaisTV BeMad',
  ru: 'ChannelOne Russia1 NTV Russia24 RussiaK Channel5 RENTV TNT STS Domashniy Zvezda TV3 Friday Mir24 Mir OTR Carousel Moskva24 RBKTV MuzTV 2x2 Mult RTRPlaneta 360 Izvestia MoyaPlaneta',
  us: 'ABCNewsLive NBCNewsNOW CBSNews247 BloombergTV BloombergOriginals PBS LiveNOWfromFOX ScrippsNews AccuWeatherNOW FoxWeather NewsmaxTV CheddarNews VOATV CourtTV BabyFirst PBSKids NBCSportsNOW CBSSportsHQ',
  be: 'LaUne Tipik BX1 KanaalZ CanalZ',
  ch: 'RTS1 SRF1 RTSInfo SRFinfo SRFzwei LemanBleu',
  pt: 'RTP1 RTP2 RTPNoticias RTPMundo TVI SICNoticias CNNPortugal PortoCanal RTPMemoria',
  nl: 'NPO1 NPO2 NPO3 BVN AT5',
  at: 'ORF1 ORF2 ORFIII ServusTV RedBullTV',
  ie: 'SkyNews TG4',
  qa: 'AlJazeera AlJazeeraMubasher AlJazeeraDocumentary',
  ca: 'CBCNewsNetwork CBCTelevision IciRadioCanadaTele IciRDI LoveNature CP24',
  jp: 'NHKWorldJapan',
  cn: 'CGTN CGTNFrench CGTNDocumentary',
  tr: 'TRTWorld TRT1',
  in: 'WION NDTV24x7 IndiaToday',
  il: 'i24NEWSEnglishWorld i24NEWSFrench',
  kr: 'ArirangTV KBSWorld',
  sg: 'CNA',
  ua: 'Freedom',
  pl: 'TVPInfo TVP1 TVP2 TVPWorld',
};

const ORDER = new Map(); // id in lower case, without feed -> place in its country's list
for (const [cc, ids] of Object.entries(BY_COUNTRY)) {
  ids.split(' ').forEach((id, i) => ORDER.set(`${id}.${cc}`.toLowerCase(), i));
}

/** 0 when the channel is not in the list, else 7 to 8: under the 8 points of "online",
 * so a known channel that is down never passes a working one. */
export function notableBoost(channelId) {
  if (!channelId) return 0;
  const place = ORDER.get(String(channelId).split('@')[0].toLowerCase());
  return place === undefined ? 0 : 7 + (1 - place / 100);
}
export const isNotable = (channelId) => notableBoost(channelId) > 0;
export const notableIds = () => [...ORDER.keys()];

/** One entry per name: the same channel listed twice ("Avatar", "Avatar") and the parts
 * of one series ("Best of X: A", "Best of X: B") take a single place in a row. */
export function uniqueByName(items) {
  const seen = new Set();
  return items.filter((it) => {
    const key = String(it.name || '').split(/:\s/)[0].normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, '');
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
