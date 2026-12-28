import { mergeFavorites } from '@/lib/favSync';
import { create } from 'zustand';
import { api, getToken, claims } from '@/lib/api';
import { freshChannel, stableChannel, stableId } from '@/lib/fresh';
import { filmChannel, filmIdOfUrl, loadFilmList } from '@/lib/films';
import { currentLang, t } from '@/lib/i18n';
import type { CatalogMeta, Channel, ChannelPage, Filters, HealthStatus } from '@/types';

const LS_FAV = 'neowatch.favorites';
const LS_RECENT = 'neowatch.recents';
const LS_SEARCHES = 'neowatch.searches';

const loadLS = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const saveLS = (key: string, val: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage blocked */ }
};
const dropLS = (key: string) => {
  try { localStorage.removeItem(key); } catch { /* storage blocked */ }
};

// Persisted channels never carry signed links (they expire after 2 h): strip them on
// write AND on read (copies written by older builds). Playback re-resolves the
// channel through freshChannel() (HlsVideo does it when the links are missing).
const loadChannelsLS = (key: string): Channel[] => {
  const v = loadLS<unknown>(key, []);
  return Array.isArray(v) ? v.filter((c): c is Channel => !!c && typeof (c as Channel).url === 'string').map(stableChannel) : [];
};
const saveChannelsLS = (key: string, list: Channel[]) => saveLS(key, list.map(stableChannel));

// Favorites roaming (WEB-4). `accountId` is the account the favorites are synced with.
// An account favorite this device cannot turn into a channel (offline, removed from the
// catalog) stays on the account: it never enters the base. `LS_FAV_BASE` = what this device and
// the account both held at the last exchange (lib/favSync.ts).
const LS_FAV_BASE = 'neowatch.favorites.base';
let accountId: string | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

function loadBase(): string[] | null {
  // Without the list itself (cleared storage), its base would read as "all removed here".
  try { if (!Array.isArray(JSON.parse(localStorage.getItem(LS_FAV) || 'null'))) return null; } catch { return null; }
  const v = loadLS<{ id?: string; urls?: string[] } | null>(LS_FAV_BASE, null);
  return v && v.id === accountId && Array.isArray(v.urls) ? v.urls : null;
}
/** Only what really is on this device's disk AND on the account. */
function saveBase(server: readonly string[], moved: readonly string[] = []) {
  const held = new Set(loadChannelsLS(LS_FAV).map((f) => f.url));
  saveLS(LS_FAV_BASE, { id: accountId, urls: [...server.filter((u) => held.has(u)), ...moved] });
}

// Only push while the token held is the synced account's (WEB-25: another tab may
// have switched accounts; never write one account's list into another).
function canPush(): boolean {
  const tk = getToken();
  return !!tk && !!accountId && claims(tk)?.sub === accountId;
}
/** After a change here: read the account's list, merge, write. Offline = the next sign-in does it. */
function pushFavorites() {
  if (!canPush()) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    pushTimer = null;
    const id = accountId;
    try {
      const me = await api.get<{ user?: { id?: string; favorites?: string[] } }>('/auth/me');
      if (id && canPush() && accountId === id && me.user?.id === id) await useCatalog.getState().syncFavorites(id, me.user.favorites || []);
    } catch { /* offline */ }
  }, 400);
}

// Auto-retry a failed grid load (WEB-24): 5 s, 10 s, 20 s, 40 s, then every 60 s.
// The catalog meta (filters, status) and Home's rows use the same steps (WEB-6).
export const RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 40_000, 60_000];

/** No filter and no search: '/' shows the Home (hero + rows), not the grid. */
export function isHomeView(f: Filters): boolean {
  return !f.category && !f.country && !f.language && !f.q.trim() && !f.foot && !f.favoritesOnly && !f.onlineOnly && !f.hideGeoBlocked;
}
let metaRetryTimer: ReturnType<typeof setTimeout> | null = null;
let metaRetryCount = 0;
let loadRetryTimer: ReturnType<typeof setTimeout> | null = null;
let loadRetryCount = 0;
// One list and one round of checks at a time. A stream check can last 20 s and a browser
// opens 6 connections per host: the checks of every prefix typed ("ca", "can", "cana")
// used to hold them all, and the results of the last word waited seconds behind them.
let loadAbort: AbortController | null = null;
let checkAbort: AbortController | null = null;
let moreRetryTimer: ReturnType<typeof setTimeout> | null = null;
let moreRetryCount = 0;
let metaAt = 0; // when the facets and the status line were last read
// End the running round of checks. What it had not answered is "not checked yet" again, at
// once: left as "checking", the next round skipped those channels and nobody asked again.
function endChecks() {
  checkAbort?.abort();
  checkAbort = null;
  const { health } = useCatalog.getState();
  const cut = Object.keys(health).filter((u) => health[u] === 'checking');
  if (!cut.length) return;
  const h = { ...health };
  for (const u of cut) h[u] = 'unknown';
  useCatalog.setState({ health: h });
}
function cancelLoadRetry() {
  if (loadRetryTimer) clearTimeout(loadRetryTimer);
  loadRetryTimer = null;
  if (moreRetryTimer) clearTimeout(moreRetryTimer);
  moreRetryTimer = null;
}

const DEFAULT_FILTERS: Filters = {
  category: null,
  country: null,
  language: null,
  q: '',
  foot: false,
  favoritesOnly: false,
  onlineOnly: false,
  hideGeoBlocked: false,
  sort: 'smart',
};

// What narrows the list besides the words typed.
const SCOPE = { category: null, country: null, language: null, foot: false, favoritesOnly: false } as const;
export const isScoped = (f: Filters): boolean => !!(f.category || f.country || f.language || f.foot || f.onlineOnly || f.hideGeoBlocked);

interface CatalogState {
  meta: CatalogMeta | null;
  filters: Filters;
  channels: Channel[];
  page: number;
  pages: number;
  total: number;
  /** The results are look-alikes: no channel has the name typed. */
  closeMatch: boolean;
  loading: boolean;
  loadingMore: boolean;
  /** The next page did not come (retried on its own, slower and slower). */
  moreError: boolean;
  /** Localized message when the channel grid failed to load (null = fine). Render it with a Retry action. */
  error: string | null;
  /** The facets (/catalog/meta) failed to load. */
  metaError: boolean;

  favorites: Channel[];
  recents: Channel[];
  searchHistory: string[]; // recent search terms (for the searchbar suggestions)
  health: Record<string, HealthStatus>;
  latency: Record<string, number>;
  gen: number; // request generation guard against out-of-order responses

  loadMeta: () => Promise<void>;
  setFilters: (patch: Partial<Filters>) => void;
  /** The search box. A NEW search covers every channel (a category left open must not hide
   *  the answer); filters picked afterwards then narrow it while the words change. */
  search: (q: string) => void;
  resetFilters: () => void;
  loadChannels: () => Promise<void>;
  loadMore: () => Promise<void>;
  /** Reload what failed (facets and/or the grid) now. */
  retry: () => void;

  toggleFavorite: (ch: Channel) => void;
  isFavorite: (url: string) => boolean;
  addRecent: (ch: Channel) => void;
  addSearchTerm: (q: string) => void;
  clearSearchHistory: () => void;
  checkHealth: (channels: Channel[], force?: boolean) => Promise<void>;

  /** After sign-in: union of this device's favorites and the account's (never overwrite). */
  syncFavorites: (userId: string, serverUrls: string[]) => Promise<void>;
  /** After sign-out: forget the account's favorites, history and searches on this device. */
  clearAccountData: () => void;
}

function buildQuery(f: Filters, page: number): string {
  const p = new URLSearchParams();
  if (f.category) p.set('category', f.category);
  if (f.country) p.set('country', f.country);
  if (f.language) p.set('language', f.language);
  if (f.q.trim()) {
    p.set('q', f.q.trim());
    p.set('lang', currentLang()); // two channels of the same name: the viewer's language first
  }
  if (f.foot) p.set('foot', '1');
  if (f.onlineOnly) p.set('hideOffline', '1'); // drop server-confirmed-dead catalog-wide
  if (f.sort && f.sort !== 'smart') p.set('sort', f.sort);
  p.set('page', String(page));
  p.set('limit', '60');
  return p.toString();
}

// Seed the health/latency maps from the server-provided `online` field so
// LIVE/OFFLINE badges appear instantly (no per-card probe) for swept channels.
function seedHealth(set: any, get: any, items: Channel[]) {
  const h = { ...get().health };
  const lat = { ...get().latency };
  let changed = false;
  for (const it of items) {
    if (it.online === true || it.online === false) {
      const v = it.online ? 'online' : 'offline';
      if (h[it.url] !== v) { h[it.url] = v; changed = true; }
      if (it.latency != null) lat[it.url] = it.latency;
    }
  }
  if (changed) set({ health: h, latency: lat });
}

export const useCatalog = create<CatalogState>((set, get) => ({
  meta: null,
  filters: DEFAULT_FILTERS,
  channels: [],
  page: 0,
  pages: 0,
  total: 0,
  closeMatch: false,
  loading: false,
  loadingMore: false,
  moreError: false,
  error: null,
  metaError: false,

  favorites: loadChannelsLS(LS_FAV),
  recents: loadChannelsLS(LS_RECENT),
  searchHistory: loadLS<string[]>(LS_SEARCHES, []),
  health: {},
  latency: {},
  gen: 0,

  loadMeta: async () => {
    if (metaRetryTimer) clearTimeout(metaRetryTimer);
    metaRetryTimer = null;
    try {
      const meta = await api.get<CatalogMeta>('/catalog/meta');
      metaRetryCount = 0;
      metaAt = Date.now();
      set({ meta, metaError: false });
    } catch {
      set({ metaError: true });
      // A TV switched on before its Wi-Fi: the filters and the status come back on
      // their own (and at once on 'online', below).
      const delay = RETRY_DELAYS_MS[Math.min(metaRetryCount, RETRY_DELAYS_MS.length - 1)];
      metaRetryCount++;
      metaRetryTimer = setTimeout(() => {
        metaRetryTimer = null;
        if (get().metaError) get().loadMeta();
      }, delay);
    }
  },

  setFilters: (patch) => {
    set({ filters: { ...get().filters, ...patch } });
    // Server-side filters trigger a reload; pure client filters do not.
    const serverKeys = ['category', 'country', 'language', 'q', 'foot', 'onlineOnly', 'sort', 'favoritesOnly'];
    if (Object.keys(patch).some((k) => serverKeys.includes(k))) {
      get().loadChannels();
    }
  },

  search: (q) => {
    const f = get().filters;
    if (q === f.q) return;
    get().setFilters(q.trim() && (!f.q.trim() || f.favoritesOnly) ? { ...SCOPE, q } : { q });
  },

  resetFilters: () => {
    set({ filters: DEFAULT_FILTERS });
    get().loadChannels();
  },

  loadChannels: async () => {
    const { filters } = get();
    const gen = get().gen + 1;
    set({ gen });
    cancelLoadRetry();
    loadAbort?.abort();
    endChecks(); // they are for the list being replaced
    moreRetryCount = 0;
    set({ moreError: false });
    if (filters.favoritesOnly) {
      // Served entirely from local favorites.
      set({ channels: get().favorites, page: 1, pages: 1, total: get().favorites.length, closeMatch: false, loading: false, error: null });
      return;
    }
    set({ loading: true, closeMatch: false, error: null });
    loadAbort = new AbortController();
    try {
      const data = await api.get<ChannelPage>(`/catalog/channels?${buildQuery(filters, 1)}`, { signal: loadAbort.signal });
      if (get().gen !== gen) return; // a newer request superseded this one
      seedHealth(set, get, data.items);
      loadRetryCount = 0;
      set({ channels: data.items, page: data.page, pages: data.pages, total: data.total, closeMatch: data.match === 'close', loading: false, error: null });
    } catch {
      if (get().gen !== gen) return;
      set({ loading: false, error: t('catalog.unavailable') });
      // A TV switched on during a deploy recovers on its own.
      const delay = RETRY_DELAYS_MS[Math.min(loadRetryCount, RETRY_DELAYS_MS.length - 1)];
      loadRetryCount++;
      loadRetryTimer = setTimeout(() => {
        loadRetryTimer = null;
        if (get().gen === gen && get().error) get().loadChannels();
      }, delay);
    }
  },

  loadMore: async () => {
    const { filters, page, pages, loadingMore, channels, gen } = get();
    if (filters.favoritesOnly || loadingMore || page >= pages) return;
    if (moreRetryTimer) clearTimeout(moreRetryTimer);
    moreRetryTimer = null;
    set({ loadingMore: true, moreError: false });
    try {
      const data = await api.get<ChannelPage>(`/catalog/channels?${buildQuery(filters, page + 1)}`);
      // Drop if filters changed (generation bumped) while this page was in flight.
      if (get().gen !== gen) {
        set({ loadingMore: false });
        return;
      }
      moreRetryCount = 0;
      seedHealth(set, get, data.items);
      set({ channels: [...channels, ...data.items], page: data.page, loadingMore: false });
    } catch {
      if (get().gen !== gen) return set({ loadingMore: false });
      set({ loadingMore: false, moreError: true });
      // The end of the list is still in view: without a pause this asked 60 times a second.
      const delay = RETRY_DELAYS_MS[Math.min(moreRetryCount, RETRY_DELAYS_MS.length - 1)];
      moreRetryCount++;
      moreRetryTimer = setTimeout(() => {
        moreRetryTimer = null;
        if (get().gen === gen && get().moreError) get().loadMore();
      }, delay);
    }
  },

  retry: () => {
    loadRetryCount = 0;
    if (!get().meta || get().metaError) get().loadMeta();
    get().loadChannels();
  },

  toggleFavorite: (ch) => {
    if (!ch?.url) return;
    const exists = get().favorites.some((f) => f.url === ch.url);
    const favorites = exists ? get().favorites.filter((f) => f.url !== ch.url) : [ch, ...get().favorites];
    set({ favorites });
    saveChannelsLS(LS_FAV, favorites);
    // Roams across devices when signed in (the full list incl. account-only entries).
    pushFavorites();
    if (get().filters.favoritesOnly) get().loadChannels();
  },

  isFavorite: (url) => get().favorites.some((f) => f.url === url),

  addRecent: (ch) => {
    if (!ch?.url) return;
    const recents = [ch, ...get().recents.filter((r) => r.url !== ch.url)].slice(0, 24);
    set({ recents });
    saveChannelsLS(LS_RECENT, recents);
  },

  // Remember a settled search term (deduped, case-insensitive, newest first, cap 8)
  // so the searchbar can suggest past searches -- a big help with a TV remote.
  addSearchTerm: (q) => {
    const term = q.trim();
    if (term.length < 2) return;
    const lower = term.toLowerCase();
    const searchHistory = [term, ...get().searchHistory.filter((s) => s.toLowerCase() !== lower)].slice(0, 8);
    set({ searchHistory });
    saveLS(LS_SEARCHES, searchHistory);
  },
  clearSearchHistory: () => { set({ searchHistory: [] }); saveLS(LS_SEARCHES, []); },

  checkHealth: async (channels, force = false) => {
    // Skip locked channels (no URL): nothing to probe.
    const due = () => channels.filter((c) => c.url && (force || !get().health[c.url] || get().health[c.url] === 'unknown'));
    if (!due().length) return;
    endChecks();
    const toCheck = due(); // with those the round just ended had not answered
    const { signal } = (checkAbort = new AbortController());
    const pending = { ...get().health };
    toCheck.forEach((c) => (pending[c.url] = 'checking'));
    set({ health: pending });

    // Chunk into batches of 40 (server cap).
    for (let i = 0; i < toCheck.length; i += 40) {
      const batch = toCheck.slice(i, i + 40);
      try {
        const { results } = await api.post<{ results: { id: string; online: boolean | null; ms: number }[] }>(
          '/catalog/check',
          { items: batch.map((c) => ({ id: c.url, url: c.url, ua: c.userAgent, ref: c.referrer })), force },
          signal
        );
        const h = { ...get().health };
        const lat = { ...get().latency };
        results.forEach((r) => {
          h[r.id] = r.online === null ? 'unknown' : r.online ? 'online' : 'offline'; // null = our server could not look
          lat[r.id] = r.ms;
        });
        set({ health: h, latency: lat });
      } catch {
        if (signal.aborted) return; // superseded: endChecks() handed the rest back
        const h = { ...get().health };
        batch.forEach((c) => { if (h[c.url] === 'checking') h[c.url] = 'unknown'; });
        set({ health: h });
      }
    }
  },

  syncFavorites: async (userId, serverUrls) => {
    const server = [...new Set((serverUrls || []).filter((u) => typeof u === 'string' && u))];
    accountId = userId;
    const m = mergeFavorites(loadBase(), get().favorites.map((f) => f.url), server);
    const missing = m.fetch;
    if (m.drop.length) {
      const gone = new Set(m.drop);
      const favorites = get().favorites.filter((f) => !gone.has(f.url));
      set({ favorites });
      saveChannelsLS(LS_FAV, favorites);
      if (get().filters.favoritesOnly) get().loadChannels();
    }
    if (!m.write) saveBase(server);
    else if (canPush()) {
      // The base moves only once the account has answered: a failed write is redone next time.
      try {
        const r = await api.put<{ favorites?: string[] }>('/auth/favorites', { favorites: m.want.slice(0, 1000) });
        if (accountId === userId) saveBase(r.favorites || m.want);
      } catch { /* offline */ }
    }
    if (!missing.length) return;
    // Turn account-only urls into channels (frozen /catalog/channel/:id, id = djb2(url)),
    // a few at a time.
    const resolved: Channel[] = [];
    const moved: string[] = []; // its stream changed address: the new one replaces it on the account
    const queue = missing.slice(0, 300);
    const worker = async () => {
      while (queue.length) {
        const url = queue.shift() as string;
        // A film is not in the catalog: rebuild it from the film list (QA-5).
        const filmId = filmIdOfUrl(url);
        if (filmId) {
          const f = (await loadFilmList()).find((x) => x.id === filmId);
          if (f) resolved.push(filmChannel(f, url));
          continue;
        }
        const stub = { id: stableId(url), url } as Channel; // the rest comes from the server
        const ch = await freshChannel(stub, { force: true });
        if (ch === stub || !ch.name) continue;
        // Same id, other address: two addresses share a hash and this is the OTHER channel.
        if (ch.url !== url && ch.id === stub.id) continue;
        resolved.push(ch);
        if (ch.url !== url) moved.push(url);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (accountId !== userId || !resolved.length) return; // signed out meanwhile
    const cur = get().favorites;
    const have = new Set(cur.map((f) => f.url));
    const add = resolved.filter((c) => !have.has(c.url));
    const favorites = [...cur, ...add];
    if (add.length) {
      set({ favorites });
      saveChannelsLS(LS_FAV, favorites);
    }
    // In the base without being held here = "to be removed from the account" (lib/favSync.ts).
    saveBase([...new Set([...(loadBase() || []), ...add.map((c) => c.url).filter((u) => server.includes(u))])], moved);
    if (moved.length) pushFavorites();
    if (get().filters.favoritesOnly) get().loadChannels();
  },

  clearAccountData: () => {
    accountId = null;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = null;
    dropLS(LS_FAV);
    dropLS(LS_FAV_BASE);
    dropLS(LS_RECENT);
    dropLS(LS_SEARCHES);
    set({ favorites: [], recents: [], searchHistory: [] });
    if (get().filters.favoritesOnly) get().loadChannels();
  },
}));

// Client-side post-filters (online-only, hide geo-blocked) applied to the loaded list.
export function applyClientFilters(channels: Channel[], filters: Filters, health: Record<string, HealthStatus>): Channel[] {
  let list = channels;
  if (filters.hideGeoBlocked) list = list.filter((c) => !/geo-?block/i.test(c.label || ''));
  // Strict: show only channels confirmed reachable (probes resolve within seconds).
  if (filters.onlineOnly) list = list.filter((c) => health[c.url] === 'online');
  return list;
}

// Back online: a failed meta load is retried now, not at the next backoff step.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (useCatalog.getState().metaError) useCatalog.getState().loadMeta();
    if (useCatalog.getState().moreError) useCatalog.getState().loadMore();
  });
  // Another tab added a favorite or played a channel: follow it. Each tab wrote its own old
  // copy over the other's, and the last one to click won.
  window.addEventListener('storage', (e) => {
    if (e.key === LS_FAV) {
      useCatalog.setState({ favorites: loadChannelsLS(LS_FAV) });
      if (useCatalog.getState().filters.favoritesOnly) useCatalog.getState().loadChannels();
    } else if (e.key === LS_RECENT) useCatalog.setState({ recents: loadChannelsLS(LS_RECENT) });
  });
  // A TV left on: the status line and the filter counts follow the server's list (it used to
  // say "list is old" for ever, about a list the server had renewed long before).
  const META_MAX_MS = 30 * 60_000;
  const freshen = () => {
    if (document.visibilityState === 'visible' && metaAt && Date.now() - metaAt > META_MAX_MS) useCatalog.getState().loadMeta();
  };
  setInterval(freshen, 5 * 60_000);
  document.addEventListener('visibilitychange', freshen);
}
