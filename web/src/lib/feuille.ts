// Phone sheets (index.css `.voile` / `.feuille`): dragging the grip or the title down by
// 80 px, or fast, closes the sheet exactly like a tap on the backdrop.
const NARROW = '(max-width: 599px)';

export function installSheetDrag() {
  let sheet: HTMLElement | null = null;
  let y0 = 0;
  let t0 = 0;
  let dy = 0;
  const end = (cancelled: boolean) => {
    if (!sheet) return;
    const el = sheet;
    sheet = null;
    const fast = dy > 24 && dy / Math.max(1, performance.now() - t0) > 1.2;
    el.style.transform = '';
    if (!cancelled && (dy > 80 || fast)) (el.closest('.voile') as HTMLElement | null)?.click();
  };
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !window.matchMedia?.(NARROW).matches) return;
    const target = e.target as Element | null;
    const el = target?.closest?.('.feuille') as HTMLElement | null;
    if (!el || el.scrollTop > 0 || target?.closest('button,a,input,select,textarea')) return;
    if (e.touches[0].clientY - el.getBoundingClientRect().top > 64) return;
    sheet = el;
    y0 = e.touches[0].clientY;
    t0 = performance.now();
    dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!sheet) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    sheet.style.transform = `translateY(${dy}px)`;
    if (e.cancelable) e.preventDefault(); // the sheet moves, not the list in it
  }, { passive: false });
  document.addEventListener('touchend', () => end(false), { passive: true });
  document.addEventListener('touchcancel', () => end(true), { passive: true });
}
