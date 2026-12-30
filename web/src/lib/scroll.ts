// A page opens at its top (SOCLE.md section 14), whatever opened it: a door, a card, a link.
// Back gives the place it left. The scroller is the <main> of the page: a new page brings its
// own, but Home and the grid share one, so do two channel pages in a row.
// A TV is left alone: there the focus leads the page (spatialNav.ts).
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { isTV } from './device';
import { forgetKeyboardScroll } from './keyboard';

/** How long Back waits for a page tall enough, and how long the place must hold. */
const WAIT_MS = 3000;
const SETTLED_MS = 600;

const places = new Map<string, number>();
const main = () => document.querySelector('main');
let stopWaiting = () => {};
let waiting = false;
let doorAt = -1e9;
let unanswered = 0;

/** A door was touched: its page opens at the top, also when it is the page already open.
    The page being left is not moved: Back must find it where it was. */
export function openAtTop() {
  if (isTV()) return;
  doorAt = performance.now();
  clearTimeout(unanswered);
  // Nothing opened (the door of this very page, nothing to change): it goes up by itself.
  unanswered = window.setTimeout(toTop, 120);
}

/** At once: a CSS `scroll-behavior: smooth` would show the page gliding up from its middle. */
const jump = (el: Element | null, top: number) => el?.scrollTo({ top, behavior: 'instant' });

function toTop() {
  clearTimeout(unanswered);
  stopWaiting();
  jump(main(), 0);
}

function restore(y: number) {
  if (!y) return toTop(); // nothing to wait for: a scroll made right after must hold
  stopWaiting();
  const until = performance.now() + WAIT_MS;
  let since = 0;
  let frame = 0;
  let held: HTMLElement | null = null;
  waiting = true;
  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const stop = () => stopWaiting();
  stopWaiting = () => {
    cancelAnimationFrame(frame);
    events.forEach((e) => window.removeEventListener(e, stop));
    held?.style.removeProperty('overflow-anchor');
    waiting = false;
    stopWaiting = () => {};
  };
  const step = () => {
    const now = performance.now();
    const el = main();
    // The top bar changes with the page: Chrome would "hold" the content by its height, 64 px off.
    if (el !== held) (held = el)?.style.setProperty('overflow-anchor', 'none');
    jump(el, y);
    if (!el || y - el.scrollTop > 1) since = 0;
    else since = since || now;
    if ((since && now - since > SETTLED_MS) || now > until) stopWaiting();
    else frame = requestAnimationFrame(step);
  };
  events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  step();
}

/** Home and the grid can share one address for a moment: each keeps its own place. */
const place = (at: { key: string; view: string }) => `${at.key} ${at.view}`;

/** Mounted once, beside the routes. `view`: what the page at this address shows (Home or the grid). */
export function useScrollPosition(view: string) {
  const loc = useLocation();
  const how = useNavigationType();
  const last = useRef<{ key: string; pathname: string; view: string } | null>(null);

  useEffect(() => {
    if (isTV()) return;
    window.history.scrollRestoration = 'manual';
    const onScroll = (e: Event) => {
      if (!waiting && last.current && e.target === main()) places.set(place(last.current), (e.target as HTMLElement).scrollTop);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  // Before the first paint of the new page: it never shows at the old position.
  useLayoutEffect(() => {
    const from = last.current;
    const { key, pathname } = loc;
    last.current = { key, pathname, view };
    if (!from || isTV()) return;
    const moved = from.key !== key;
    if (!moved && from.view === view) return;
    // The door Live TV closes a filtered view with a history step back: still a door.
    const door = performance.now() - doorAt < 600;
    if (how === 'POP' && !door) {
      forgetKeyboardScroll();
      return restore(places.get(place(last.current)) ?? 0);
    }
    // A filter of the page already open: ChannelGrid shows its new results from the first.
    if (how === 'REPLACE' && !door && from.pathname === pathname && from.view === view) return;
    forgetKeyboardScroll();
    toTop();
  }, [loc, how, view]);
}
