import { useEffect, useState } from 'react';
import { api } from './api';
import type { Channel, Filters } from '@/types';
import type { Lang } from './i18n';

// What is on now, by theme and by sport (GET /api/epg/onair, /api/epg/trends).
export interface OnAirShow {
  title: string;
  start: number;
  stop: number | null;
  theme: string;
  state: 'live' | 'air' | 'replay';
  discipline: string | null;
  disciplineLabel: string | null;
  channel: Channel;
  news?: { title: string; source: string; link: string | null };
}
export interface OnAirData {
  enabled: boolean;
  disciplines: { id: string; label: string; count: number }[];
  now: OnAirShow[];
  soon: OnAirShow[];
}
export interface TrendRow {
  kind: 'news' | 'guide';
  sources: string[];
  items: OnAirShow[];
}

const THEMES = ['sports', 'news', 'movies', 'series', 'kids', 'music', 'documentary'];

/** The theme of a filtered page, or null: only a plain category (no search, no country). */
export function themeOfFilters(f: Filters): string | null {
  if (f.q.trim() || f.country || f.language || f.favoritesOnly) return null;
  if (f.foot) return 'sports';
  return f.category && THEMES.includes(f.category) ? f.category : null;
}

const REFRESH_MS = 3 * 60_000;

/** A JSON route refreshed while the page is visible. The last answer stays on a failure,
 * and an answer for a previous url never lands on the new one. */
export function useLive<T>(url: string | null, lang: Lang): T | null {
  const [got, setGot] = useState<{ url: string; data: T } | null>(null);
  const full = url ? `${url}${url.includes('?') ? '&' : '?'}lang=${lang}` : null;
  useEffect(() => {
    if (!full) return;
    let alive = true;
    let last = 0;
    const load = () => {
      last = Date.now();
      api.get<T>(full).then((data) => alive && setGot({ url: full, data })).catch(() => {
        last = 0; // try again at the next tick
      });
    };
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > REFRESH_MS - 1000) load();
    };
    load();
    const iv = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive = false;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [full]);
  return got && got.url === full ? got.data : null;
}
