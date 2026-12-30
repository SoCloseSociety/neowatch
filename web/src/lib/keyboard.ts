// The on-screen keyboard (SOCLE.md section 14). index.html asks Chrome to shrink the page above
// it (interactive-widget=resizes-content); iOS only shrinks the visual viewport, so what it
// covers is published as --s-clavier (index.css lifts the sheets by it).
// The focused field goes to the middle of the room left in its scroller (a page's <main>, a
// sheet), once; when the keyboard closes the scroller returns to where it was. html.clavier
// hides the bottom bar, --s-reste is the room under the last field so that it can rise too.
const FIELD =
  'textarea, [contenteditable=true], input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit])';
const MIN_KEYBOARD_PX = 120;

type Place = { box: Element; top: number };
/** Where the scroller was before the keyboard moved it. */
let before: Place | null = null;
/** The same, noted when the field is touched: a short window can already lay the page out differently. */
let touched: Place | null = null;

/** A new page or a finger that scrolls: nothing to give back when the keyboard closes. */
export function forgetKeyboardScroll() {
  before = touched = null;
}

function field(): HTMLElement | null {
  const at = document.activeElement;
  return at instanceof HTMLElement && at.matches(FIELD) ? at : null;
}

function scrollerOf(el: HTMLElement): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null; // the search box of the top bar, a sheet already whole
}

function centre(el: HTMLElement, bottom: number, force: boolean) {
  const box = scrollerOf(el);
  if (!box) return;
  const area = box.getBoundingClientRect();
  // The title of a sheet stays in view while it scrolls.
  const head = box.querySelector('.feuille-tete')?.getBoundingClientRect().height ?? 0;
  const top = Math.max(0, area.top) + head;
  const low = Math.min(area.bottom, bottom);
  const r = el.getBoundingClientRect();
  const off = (r.top + r.bottom) / 2 - (top + low) / 2;
  const seen = r.top >= top && r.bottom <= low;
  if (seen && (!force || Math.abs(off) <= (low - top) * 0.15)) return;
  if (before?.box !== box) before = touched?.box === box ? touched : { box, top: box.scrollTop };
  const want = Math.max(0, box.scrollTop + off);
  const max = box.scrollHeight - box.clientHeight;
  if (want > max) {
    const root = document.documentElement;
    const had = parseFloat(root.style.getPropertyValue('--s-reste')) || 0;
    root.style.setProperty('--s-reste', `${Math.ceil(had + want - max)}px`);
  }
  box.scrollTo({ top: want, behavior: 'instant' });
}

export function installKeyboard() {
  const root = document.documentElement;
  const vv = window.visualViewport;
  let tall = window.innerHeight; // the window without its keyboard, at this width
  let width = window.innerWidth;
  let open = false;
  const update = (force: boolean) => {
    const h = window.innerHeight;
    const el = field();
    if (window.innerWidth !== width || h > tall || (!open && !el)) {
      width = window.innerWidth;
      tall = h;
    }
    const covered = vv && vv.scale === 1 ? Math.max(0, Math.round(h - vv.height - vv.offsetTop)) : 0;
    const lift = covered > MIN_KEYBOARD_PX ? covered : 0;
    // The keyboard outlives the focus for an instant: it is closed when the room is back.
    open = (lift > 0 || tall - h > MIN_KEYBOARD_PX) && (open || !!el);
    root.style.setProperty('--s-clavier', `${lift}px`);
    root.classList.toggle('clavier', open);
    if (open) {
      if (el) centre(el, h - lift, force);
      return;
    }
    root.style.removeProperty('--s-reste');
    if (before?.box.isConnected) before.box.scrollTo({ top: before.top, behavior: 'instant' });
    before = null;
  };
  const note = () => {
    const box = open ? null : field() && scrollerOf(field()!);
    if (box) touched = { box, top: box.scrollTop };
  };
  const onResize = () => update(true);
  const onFocus = () => setTimeout(onResize, 60);
  vv?.addEventListener('resize', onResize);
  window.addEventListener('resize', onResize);
  document.addEventListener('focusin', note);
  document.addEventListener('focusin', onFocus);
  document.addEventListener('focusout', onFocus);
  document.addEventListener('input', () => update(false));
  document.addEventListener('touchmove', forgetKeyboardScroll, { passive: true });
}
