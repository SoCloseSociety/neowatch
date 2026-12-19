// The player and the mosaic are lazy chunks (they carry hls.js, ~160 kB gzip):
// App.tsx loads them on first play. Home warms them once its rows are on screen,
// when the browser is idle, so the first "Watch now" does not wait for the
// download -- unless the viewer asked to save data or the link is 2G.
export const loadPlayer = () => import('../components/Player');
export const loadMulti = () => import('../components/MultiView');

let warmed = false;
export function prefetchPlayer(): void {
  if (warmed || typeof window === 'undefined') return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || '')) return;
  warmed = true;
  const run = () => {
    void loadPlayer().catch(() => {
      warmed = false; // offline: the next Home render tries again
    });
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 6000 });
  else setTimeout(run, 2500);
}
