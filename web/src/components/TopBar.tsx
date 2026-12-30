import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { Search, X, Clock, User, WifiOff } from 'lucide-react';
import { useCatalog, isHomeView } from '@/store/catalogStore';
import { usePlayer } from '@/store/playerStore';
import { useUI, toast } from '@/store/uiStore';
import { useAuth } from '@/store/authStore';
import { openAtTop } from '@/lib/scroll';
import { useT, fmtNum, fmtTime } from '@/lib/i18n';
import { debounce } from '@/lib/format';
import { isTV } from '@/lib/device';
import { AvatarMenu } from './AvatarMenu';
import { BrandMark } from './ui';

// Top bar (spec 2.1, Sentinel "Barre"): brand + one status point at the left,
// the four doors (Live TV, Guide, Movies, Radio) and Multi-view, the search,
// then Sign in / the avatar. Everything else (Premium, Install, Language,
// Settings, Admin) lives in the avatar menu. Phones get the Dock at the bottom.

/** The catalog list is "old" past two TTLs (the server rebuilds every 12 h). */
const LIST_OLD_MS = 26 * 60 * 60_000;

export const NAV = [
  { to: '/', key: 'nav.live', end: true },
  { to: '/programme-tv', key: 'nav.guide', end: false },
  { to: '/films', key: 'nav.movies', end: false },
  { to: '/radios', key: 'nav.radio', end: false },
] as const;

/** navigator.onLine, live (offline strip, Home refetch when the network returns). */
export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Status point + one mono line: "8,510 live · list from 14:05" (spec 2.1). */
function Status() {
  const meta = useCatalog((s) => s.meta);
  const online = useOnline();
  const t = useT();
  if (!online) {
    return (
      <div className="flex items-center gap-2" role="status">
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[var(--red)]" />
        <p className="meta">{t('top.offline')}</p>
      </div>
    );
  }
  if (!meta) return null;
  const old = !!meta.updatedAt && Date.now() - meta.updatedAt > LIST_OLD_MS;
  return (
    <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true" className={clsx('h-2 w-2 shrink-0 rounded-full', old ? 'bg-[var(--amber)]' : 'bg-[var(--mint)]')} />
      <p className="meta truncate">
        {t('top.status', { n: fmtNum(meta.online ?? meta.total), time: meta.updatedAt ? fmtTime(meta.updatedAt) : '' })}
        {old && ` · ${t('top.listOld')}`}
      </p>
    </div>
  );
}

/** After a search, OK / Enter should play: move the focus to the first result. */
function focusFirstResult(deadline = Date.now() + 4000) {
  const card = [...document.querySelectorAll<HTMLElement>('main [data-card]')].find((el) => el.getClientRects().length > 0);
  if (card) {
    const target = card.matches('a[href],button,[tabindex]') ? card : card.querySelector<HTMLElement>('a[href],button,[tabindex]');
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  if (Date.now() < deadline) setTimeout(() => focusFirstResult(deadline), 150);
}

function useNarrow() {
  // Under 1024 px the doors leave the box little room: the short placeholder.
  const q = '(max-width: 1023px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setNarrow(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

/** The page's own scroller (<main>) has left its top: read with one capture listener
 *  (scroll does not bubble), so no page has to report it. */
function useMainScrolled(active: boolean, pathname: string) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!active) return;
    const read = () => setScrolled((document.querySelector('main')?.scrollTop || 0) > 24);
    read();
    const onScroll = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el && el.tagName === 'MAIN') setScrolled(el.scrollTop > 24);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [active, pathname]);
  return active && scrolled;
}

export function TopBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const search = useCatalog((s) => s.search);
  const resetFilters = useCatalog((s) => s.resetFilters);
  const filterQ = useCatalog((s) => s.filters.q);
  const multiCount = usePlayer((s) => s.multi.length);
  const multiOpen = usePlayer((s) => s.multiOpen);
  const openMulti = usePlayer((s) => s.openMulti);
  const setLogin = useUI((s) => s.setLogin);
  const avatarOpen = useUI((s) => s.avatarOpen);
  const setAvatar = useUI((s) => s.setAvatar);
  const user = useAuth((s) => s.user);
  const t = useT();
  const narrow = useNarrow();
  const online = useOnline();

  // Home (hero + rows): the bar lies over the hero art, transparent at the top of
  // the page and solid once it scrolls. The TV keeps the solid bar in the flow (its
  // hero collapses under the focus, measured against a bar above the page).
  const homeView = useCatalog((s) => isHomeView(s.filters));
  const gated = useAuth((s) => !!s.config?.requireAuth && !s.user);
  const overlay = pathname === '/' && homeView && !gated && !isTV();
  const scrolled = useMainScrolled(overlay, pathname);
  const onImage = overlay && !scrolled;
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (overlay) root.dataset.barre = 'image';
    else delete root.dataset.barre;
    return () => {
      delete root.dataset.barre;
    };
  }, [overlay]);

  // Back online after a cut: say so once (the pages refetch on their own).
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) toast(t('net.backOnline'), { ok: true });
    wasOnline.current = online;
  }, [online, t]);

  const [local, setLocal] = useState(filterQ);
  // Typing on another page goes to the results (the grid lives on '/'): a search
  // must never run unseen in the background (WEB-16).
  const where = useRef({ pathname, navigate });
  where.current = { pathname, navigate };
  const debounced = useRef(
    debounce((q: string) => {
      search(q);
      if (q.trim() && where.current.pathname !== '/') where.current.navigate('/');
    }, 350)
  ).current;
  // Search history (suggestions): a settled query is remembered after typing stops.
  const searchHistory = useCatalog((s) => s.searchHistory);
  const addSearchTerm = useCatalog((s) => s.addSearchTerm);
  const clearSearchHistory = useCatalog((s) => s.clearSearchHistory);
  const commitHistory = useRef(debounce((q: string) => addSearchTerm(q), 1200)).current;
  const [searchFocus, setSearchFocus] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Run a search now (Enter / a suggestion): no debounce, remember the term, show results.
  const runSearch = (term: string) => {
    const q = term.trim();
    setLocal(q);
    debounced.cancel();
    commitHistory.cancel();
    search(q);
    if (q.length >= 2) addSearchTerm(q);
    setSearchFocus(false);
    if (pathname !== '/') navigate('/');
    // Every device: the focus leaves the box for the first result, so the next
    // OK / Enter plays it (and a phone keyboard closes over the results).
    if (q) {
      inputRef.current?.blur();
      setTimeout(() => focusFirstResult(), 300);
    }
  };
  const clearSearch = () => {
    debounced.cancel();
    commitHistory.cancel();
    setLocal('');
    search('');
    inputRef.current?.focus();
  };
  const showSuggestions = searchFocus && !local.trim() && searchHistory.length > 0;

  useEffect(() => setLocal(filterQ), [filterQ]);

  // "/" (or Ctrl/Cmd+K) focuses the search from anywhere outside a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tgt = e.target as HTMLElement | null;
      const typing = !!tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable);
      const open = (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k');
      if (!open || usePlayer.getState().current || usePlayer.getState().multiOpen) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close the suggestions on an outside click.
  useEffect(() => {
    if (!searchFocus) return;
    const onDoc = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchFocus(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [searchFocus]);

  // Brand = home = every filter cleared.
  const goHome = () => {
    openAtTop();
    resetFilters();
    navigate('/');
  };

  const initials = user ? (user.name || user.email).trim().slice(0, 2).toUpperCase() : '';

  return (
    <header
      className={clsx('top-0 z-30', overlay ? 'absolute inset-x-0' : 'sticky', onImage && 'sur-image')}
      // On the art: the bar's own background is the dark top scrim (so it is, for
      // the eye and for the design verifier, text laid on an image).
      style={onImage ? { backgroundImage: 'var(--voile-barre)' } : undefined}
    >
      {/* The solid bar fades in (opacity only) once the page scrolls; any page but Home has it. */}
      <span aria-hidden="true" className={clsx('pointer-events-none absolute inset-0 border-b border-line bg-surface/90 backdrop-blur-xl transition-opacity duration-d2', onImage ? 'opacity-0' : 'opacity-100')} />
      <div className={clsx('relative mx-auto flex h-[var(--entete-h)] w-full items-center gap-3 px-[var(--gouttiere)]', overlay || isTV() ? 'max-w-none' : 'max-w-[1760px]')}>
        {/* Brand + status point */}
        <button type="button" onClick={goHome} className="flex shrink-0 items-center gap-2 rounded-field py-1 max-[1099px]:min-h-[44px]" title={t('shell.home')}>
          <BrandMark className="text-ink" short={narrow && (searchFocus || !!local)} />
        </button>
        {/* Gives way first: the search box keeps its room (TV scale, long languages). */}
        <div className="hidden min-w-0 overflow-hidden xl:block">
          <Status />
        </div>

        {/* The doors (computer, TV). Under 1100 px they left the search box 2 px of text on a
            tablet or an unfolded phone: those use the rail of the Dock (same width in Dock, App, Radios). */}
        <nav aria-label={t('shell.mainNav')} className="hidden items-center gap-1 min-[1100px]:flex [:root[data-tv]_&]:flex">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              onClick={() => {
                openAtTop();
                if (n.to === '/') resetFilters();
              }}
              className={({ isActive }) =>
                clsx(
                  'relative rounded-field px-3 py-2 text-sous font-medium transition-colors duration-d1',
                  isActive ? 'text-ink after:absolute after:inset-x-3 after:-bottom-[2px] after:h-[3px] after:rounded-full after:bg-[var(--identite)]' : 'text-ink-3 hover:text-ink'
                )
              }
            >
              {t(n.key)}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={openMulti}
            aria-pressed={multiOpen}
            aria-label={t('nav.multi')}
            title={t('nav.multi')}
            className={clsx('flex items-center gap-2 rounded-field px-3 py-2 text-sous font-medium transition-colors duration-d1', multiOpen ? 'text-ink' : 'text-ink-3 hover:text-ink')}
          >
            {t('nav.multi')}
            {multiCount > 0 && (
              <span className="meta text-ink-2" aria-hidden="true">
                {fmtNum(multiCount)}
              </span>
            )}
          </button>
        </nav>

        {/* Search */}
        <div ref={searchRef} className="relative ml-auto min-w-0 flex-1 md:max-w-[420px] xl:min-w-[300px]">
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 sm:left-3.5 -translate-y-1/2 text-ink-3" />
          <input
            ref={inputRef}
            type="search"
            value={local}
            onFocus={() => setSearchFocus(true)}
            onChange={(e) => {
              const v = e.target.value;
              setLocal(v);
              // One letter matches thousands of channels: it waits for the next one, or Enter.
              if (v.trim().length === 1) debounced.cancel();
              else debounced(v);
              if (v.trim().length >= 2) commitHistory(v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                runSearch(local);
              } else if (e.key === 'Escape' && (showSuggestions || local)) {
                e.preventDefault();
                if (showSuggestions) setSearchFocus(false);
                else clearSearch();
              }
            }}
            placeholder={narrow ? t('nav.search') : t('search.placeholder')}
            aria-label={t('search.placeholder')}
            enterKeyHint="search"
            // The right padding makes room for the clear button only when there is text
            // (a 360 px phone keeps its "Search" placeholder readable).
            className={clsx('input h-[var(--btn-h)] min-h-0 w-full rounded-pill pl-9 sm:pl-10 [&::-webkit-search-cancel-button]:hidden', local ? 'pr-10' : 'pr-3')}
          />
          {local && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label={t('search.clear')}
              title={t('search.clear')}
              className="absolute right-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-ink-3 hover:text-ink"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}

          {/* Recent searches (focus on an empty box): one press re-searches, a big help on a remote. */}
          {showSuggestions && (
            <div className="absolute inset-x-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-card border border-line-strong bg-[var(--surface-menu)] py-1 shadow-menu">
              <div className="flex items-center justify-between px-3 py-1.5">
                <span className="overline">{t('search.recent')}</span>
                <button type="button" onClick={clearSearchHistory} className="btn btn-quiet min-h-[32px] px-2 text-meta">
                  {t('search.clear')}
                </button>
              </div>
              {searchHistory.map((term) => (
                <button
                  type="button"
                  key={term}
                  onClick={() => runSearch(term)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sous text-ink-2 hover:bg-[var(--bg-3)] hover:text-ink focus-visible:bg-[var(--bg-3)]"
                >
                  <Clock size={14} aria-hidden="true" className="shrink-0 text-ink-3" />
                  <span translate="no" className="truncate">
                    {term}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Account */}
        {/* On a phone the words typed need the room; the round menu next to it signs in too. */}
        {!user && !(narrow && (searchFocus || local)) && (
          <button type="button" onClick={() => setLogin(true)} className="btn btn-secondary shrink-0 px-3 max-[599px]:hidden sm:px-[18px]">
            {t('top.login')}
          </button>
        )}
        {/* Under 600 px the Dock's Menu replaces the avatar (one way in). */}
        <div className={clsx('relative shrink-0', !isTV() && 'max-[599px]:hidden')}>
          <button
            type="button"
            data-avatar=""
            onClick={() => setAvatar(!avatarOpen)}
            aria-haspopup="menu"
            aria-expanded={avatarOpen}
            aria-label={user ? t('shell.menuFor', { name: user.name || user.email }) : t('shell.menu')}
            title={user ? t('shell.menuFor', { name: user.name || user.email }) : t('shell.menu')}
            className="grid h-[var(--avatar)] w-[var(--avatar)] place-items-center rounded-full border border-line-strong bg-[var(--bg-2)] text-meta font-semibold text-ink"
          >
            {user ? <span translate="no">{initials}</span> : <User size={16} aria-hidden="true" />}
          </button>
          <AvatarMenu />
        </div>
      </div>
      {/* Offline: one line on every page, under the bar (never hidden behind it). */}
      {!online && (
        <div role="status" className="relative border-t border-line bg-[var(--bg-2)]">
          <p className="mx-auto m-0 flex w-full items-center gap-2.5 px-[var(--gouttiere)] py-2 text-sous text-ink">
            <WifiOff size={16} aria-hidden="true" className="shrink-0 text-[color:var(--amber)]" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{t('net.offline')}</span>
          </p>
        </div>
      )}
    </header>
  );
}
