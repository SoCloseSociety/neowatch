import type { Channel } from '@/types';

// Hero artwork by the channel's OWN category, never by rail (DESIGN-1): the home
// hero and the details sheet. Anything else gets the logo window. /hero.webp is
// never used. test/verify-design.mjs checks the home hero against the same map.
export const AMBIANCE: Record<string, string> = {
  sports: 'sport', foot: 'sport',
  movies: 'cinema', series: 'cinema', animation: 'cinema', classic: 'cinema',
  music: 'music',
  news: 'news', business: 'news', weather: 'news', legislative: 'news', documentary: 'news',
};

export function ambianceOf(ch: (Pick<Channel, 'categories'> & { heroCategory?: string | null }) | null | undefined): string | null {
  if (!ch) return null;
  const c0 = ch.categories?.[0];
  if (c0 && AMBIANCE[c0]) return AMBIANCE[c0];
  // The server's heroCategory counts only when the channel really carries it.
  const hc = ch.heroCategory;
  if (hc && ch.categories?.includes(hc) && AMBIANCE[hc]) return AMBIANCE[hc];
  return null;
}

/** Share of the programme on air already shown, 0 to 100, or null when unknown. */
export function progressOf(now: { start: number; stop: number | null } | null | undefined, at = Date.now()): number | null {
  if (!now || !now.stop || now.stop <= now.start) return null;
  return Math.min(100, Math.max(0, ((at - now.start) / (now.stop - now.start)) * 100));
}
