import type { Channel, HomeData } from '../types';

// The last Home payload, kept in localStorage per language and tier, so a cold open
// paints the rows at once instead of waiting for GET /api/catalog/home (the Android
// shell on a far network sat 2 to 4 s on a dark screen before the first row: Fold
// audit, 30/10/2026). Home shows the copy while the fresh answer is fetched; the fresh
// answer always replaces it, and a failed refresh keeps the copy (as it keeps any rows).
//
// Rules:
//  - the persistence rule of fresh.ts stableChannel(): no signed link (proxyUrl null, on
//    the alternates too), no latency. A copy without proxyUrl is re-resolved by
//    freshChannel() before play, so playback never uses a dead link;
//  - a copy older than HOME_CACHE_MAX_AGE_MS is dropped: a health verdict older than
//    12 h counts as unknown (server health.js), so an older LIVE badge would be a lie;
//  - one copy at a time (the current language + tier, about 230 kB): every other
//    neowatch.home.* key is removed on save;
//  - keyed by tier: a premium copy can carry the URLs of locked custom items, so a
//    signed-out viewer never reads it;
//  - storage can be blocked or full (TV browsers, private mode): never throws.
//
// No runtime import (types only): test/home-cache-test.mjs runs this file under Node.

export const HOME_CACHE_PREFIX = 'neowatch.home.';
export const HOME_CACHE_VERSION = 1;
export const HOME_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export type HomeTier = 'free' | 'premium';

/** The part of Storage this module uses (localStorage, or a fake in tests). */
export type HomeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

interface Stored {
  v: number;
  at: number;
  data: HomeData;
}

function storage(): HomeStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // some TV / strict-privacy browsers throw on the accessor itself
  }
}

export function homeCacheKey(lang: string, tier: HomeTier): string {
  return `${HOME_CACHE_PREFIX}${lang}.${tier}`;
}

/** stableChannel()'s rule, without its imports: nothing signed, nothing transient. */
function strip<T extends Channel>(ch: T): T {
  const { proxyUrl: _p, latency: _l, ...rest } = ch;
  void _p;
  void _l;
  return {
    ...rest,
    proxyUrl: null,
    alternates: (ch.alternates || []).map((a) => ({ ...a, proxyUrl: null })),
  } as T;
}

const isChannel = (c: unknown): c is Channel =>
  !!c && typeof c === 'object' && typeof (c as Channel).url === 'string' && typeof (c as Channel).name === 'string';

/** The payload shape Home renders; anything else (an older build, a corrupt entry) is refused. */
function isHomeData(v: unknown): v is HomeData {
  if (!v || typeof v !== 'object') return false;
  const d = v as HomeData;
  if (!Array.isArray(d.rails) || !Array.isArray(d.featured)) return false;
  if (!d.rails.every((r) => !!r && typeof r.key === 'string' && Array.isArray(r.channels) && r.channels.every(isChannel))) return false;
  return d.featured.every(isChannel);
}

/** A copy safe to persist: every channel stripped, nothing else changed. */
export function trimHome(data: HomeData): HomeData {
  return {
    rails: data.rails.map((r) => ({ ...r, channels: r.channels.map(strip) })),
    featured: data.featured.map(strip),
  };
}

/**
 * The last copy for this language and tier, or null (none, too old, corrupt, blocked
 * storage). Stripped again on read: a copy written by an older build must not carry a link.
 */
export function loadHome(lang: string, tier: HomeTier, now = Date.now(), store = storage()): HomeData | null {
  if (!store) return null;
  const key = homeCacheKey(lang, tier);
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    if (!s || s.v !== HOME_CACHE_VERSION || typeof s.at !== 'number' || !isHomeData(s.data)) {
      store.removeItem(key);
      return null;
    }
    if (now - s.at > HOME_CACHE_MAX_AGE_MS || s.at > now + 60_000) {
      store.removeItem(key);
      return null;
    }
    return trimHome(s.data);
  } catch {
    try { store.removeItem(key); } catch { /* storage blocked */ }
    return null;
  }
}

/** Keep this payload as the copy for this language and tier; every other copy goes. */
export function saveHome(lang: string, tier: HomeTier, data: HomeData, now = Date.now(), store = storage()): void {
  if (!store) return;
  const key = homeCacheKey(lang, tier);
  try {
    const others: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(HOME_CACHE_PREFIX) && k !== key) others.push(k);
    }
    for (const k of others) store.removeItem(k);
    const s: Stored = { v: HOME_CACHE_VERSION, at: now, data: trimHome(data) };
    store.setItem(key, JSON.stringify(s));
  } catch {
    // Quota or blocked storage: a half-written copy must not survive.
    try { store.removeItem(key); } catch { /* storage blocked */ }
  }
}
