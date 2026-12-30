import { Component, useEffect, useRef, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { Filters } from '@/types';
import { Lock, Compass } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { Dock } from './components/Dock';
import { PromoStrip } from './components/PromoStrip';
import { FilterBar } from './components/FilterBar';
import { ChannelGrid } from './components/ChannelGrid';
import { ThemeOnAir } from './components/OnAir';
import { Home } from './components/Home';
import { Install } from './components/Install';
import { Settings } from './components/Settings';
import { Login } from './components/Login';
import { Pricing } from './components/Pricing';
import { ProgramSearch } from './components/ProgramSearch';
import { Preferences } from './components/Preferences';
import { Account } from './components/Account';
import { Spinner, EmptyState, ToastHost, BrandMark } from './components/ui';
import { loadPlayer, loadMulti } from './lib/prefetch';

// A deploy replaces the hashed chunks: a tab opened before it fails to load a
// lazy page ("Failed to fetch dynamically imported module"). Reload ONCE to get
// the new index (a flag in sessionStorage stops a reload loop when the server is down).
const RELOAD_FLAG = 'nw.chunkReload';
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (e) => {
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOAD_FLAG) || 0);
    } catch {
      /* storage blocked: still reload once per page */
    }
    if (Date.now() - last < 60_000) return; // already tried: the ErrorBoundary takes over
    try {
      sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
    } catch {
      /* storage blocked */
    }
    e.preventDefault();
    window.location.reload();
  });
}

/** Anything that throws while rendering lands here instead of a blank screen. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[neowatch] render error', error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex h-screen flex-col items-center justify-center gap-3 bg-surface px-6 text-center text-ink">
        <BrandMark as="p" className="text-ink-2" />
        <p className="text-carte font-semibold">{tr('shell.crashTitle')}</p>
        <p className="max-w-sm text-sous text-ink-2">{tr('shell.crashBody')}</p>
        <button type="button" autoFocus onClick={() => window.location.reload()} className="btn btn-primary mt-2">
          {tr('shell.reload')}
        </button>
      </div>
    );
  }
}

// Lazy-loaded: these pull in hls.js: keep it out of the initial bundle so the
// channel grid loads fast; the player chunk loads on first play / multi-screen.
// Opening either one fetches both: switching from one to the other never waits.
// (lib/prefetch.ts: the same imports, so Home can warm the chunk on idle.)
const Player = lazy(() => { void loadMulti().catch(() => {}); return loadPlayer().then((m) => ({ default: m.Player })); });
const MultiView = lazy(() => { void loadPlayer().catch(() => {}); return loadMulti().then((m) => ({ default: m.MultiView })); });
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const ChannelDetail = lazy(() => import('./components/ChannelDetail').then((m) => ({ default: m.ChannelDetail })));
const ProgrammeTv = lazy(() => import('./components/ProgrammeTv').then((m) => ({ default: m.ProgrammeTv })));
const LinkDevice = lazy(() => import('./components/LinkDevice').then((m) => ({ default: m.LinkDevice })));
const Films = lazy(() => import('./components/Films').then((m) => ({ default: m.Films })));
const Radios = lazy(() => import('./components/Radios').then((m) => ({ default: m.Radios })));
const Legal = lazy(() => import('./components/Legal').then((m) => ({ default: m.Legal })));
const DetailsSheet = lazy(() => import('./components/DetailsSheet').then((m) => ({ default: m.DetailsSheet })));
import { useAuth } from './store/authStore';
import { useCatalog, isHomeView } from './store/catalogStore';
import { usePlayer, type PlayOptions } from './store/playerStore';
import { useUI } from './store/uiStore';
import { usePrefs } from './store/prefsStore';
import { applyTheme } from './store/settingsStore';
import { initSpatialNav, bindNavigate, focusAutofocus, isGridEntry } from './lib/spatialNav';
import { isTV } from './lib/device';
import { useScrollPosition } from './lib/scroll';
import { applyLang, useT, t as tr } from './lib/i18n';

// Sync the catalog filters <-> the URL query string so a filtered/searched view is
// shareable and survives reload (e.g. /?q=foot&cat=sports&country=FR). Personal
// toggles (favorites, hide-geo) stay out of the URL.
type UrlFilter = 'q' | 'category' | 'country' | 'language' | 'sort' | 'onlineOnly' | 'foot';
function filterQuery(f: Pick<Filters, UrlFilter>): string {
  const next = new URLSearchParams();
  if (f.q.trim()) next.set('q', f.q.trim());
  if (f.category) next.set('cat', f.category);
  if (f.country) next.set('country', f.country);
  if (f.language) next.set('lang', f.language);
  if (f.sort && f.sort !== 'smart') next.set('sort', f.sort);
  if (f.onlineOnly) next.set('online', '1');
  if (f.foot) next.set('foot', '1');
  return next.toString();
}
const URL_KEYS = ['q', 'cat', 'country', 'lang', 'sort', 'online', 'foot'];
function urlQuery(params: URLSearchParams): string {
  const next = new URLSearchParams();
  for (const k of URL_KEYS) {
    const v = params.get(k);
    if (v) next.set(k, v);
  }
  return filterQuery(filtersOf(next));
}
function filtersOf(params: URLSearchParams): Pick<Filters, UrlFilter> {
  const sort = params.get('sort');
  return {
    q: params.get('q') || '',
    category: params.get('cat') || '',
    country: params.get('country') || '',
    language: params.get('lang') || '',
    sort: sort === 'name' || sort === 'latency' ? sort : 'smart',
    onlineOnly: params.get('online') === '1',
    foot: params.get('foot') === '1',
  };
}
function useFilterUrlSync() {
  // The last query string this hook wrote itself: when the router reports it (possibly
  // late, on a slow TV) it is an echo, never an order to put older words back in the box.
  const written = useRef<string | null>(null);
  const [params, setParams] = useSearchParams();
  const filters = useCatalog((s) => s.filters);
  const setFilters = useCatalog((s) => s.setFilters);
  const hydrated = useRef(false);

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const patch: Partial<Filters> = {};
    const q = params.get('q'); if (q) patch.q = q;
    const cat = params.get('cat'); if (cat) patch.category = cat;
    const country = params.get('country'); if (country) patch.country = country;
    const lang = params.get('lang'); if (lang) patch.language = lang;
    const sort = params.get('sort'); if (sort === 'name' || sort === 'latency') patch.sort = sort;
    if (params.get('online') === '1') patch.onlineOnly = true;
    if (params.get('foot') === '1') patch.foot = true;
    if (Object.keys(patch).length) setFilters(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Filters -> URL. Entering a filtered view from Home adds ONE history entry, so
  // the system Back (phone, installed PWA, iOS swipe) returns Home instead of
  // leaving the app (WEB-10); refining the view replaces that entry. Read from the
  // store, not this render: on mount the hydration above has just set them.
  useEffect(() => {
    if (!hydrated.current) return;
    const next = filterQuery(useCatalog.getState().filters);
    const cur = urlQuery(new URLSearchParams(window.location.search));
    if (next === cur) return;
    const grid = isGridEntry();
    const inLayer = (window.history.state as { nwLayer?: unknown } | null)?.nwLayer != null;
    if (!next && grid && !inLayer) {
      // Back to Home from a pushed view: pop it rather than stack a second Home.
      window.history.back();
      return;
    }
    written.current = next;
    const push = !cur && !!next && !inLayer;
    setParams(new URLSearchParams(next), { replace: !push, state: push || grid ? { nwGrid: true } : undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.q, filters.category, filters.country, filters.language, filters.sort, filters.onlineOnly, filters.foot]);

  // URL -> filters, for Back / Forward between those entries (not on mount: the
  // hydration above owns it).
  const search = urlQuery(params);
  const lastSearch = useRef(search);
  useEffect(() => {
    if (lastSearch.current === search) return;
    lastSearch.current = search;
    const echo = written.current === search;
    written.current = null;
    if (echo) return;
    const state = useCatalog.getState();
    if (filterQuery(state.filters) === search) return;
    if (!search) state.resetFilters();
    else state.setFilters(filtersOf(new URLSearchParams(search)));
  }, [search]);
}

function Browse() {
  useFilterUrlSync();
  const play = usePlayer((s) => s.play);
  const addRecent = useCatalog((s) => s.addRecent);
  const loadChannels = useCatalog((s) => s.loadChannels);
  const f = useCatalog((s) => s.filters);
  const userId = useAuth((s) => s.user?.id ?? null);
  const premium = useAuth((s) => !!s.user?.premium);
  // The options carry the row the channel came from: zapping stays inside it.
  const onPlay = (ch: Parameters<typeof play>[0], opts?: PlayOptions) => {
    addRecent(ch);
    play(ch, opts);
  };
  // Default view = welcoming home (discover). Any filter/search switches to the grid.
  const isHome = isHomeView(f);
  // The grid list loads only when the grid shows (Home has its own rows, TV-11),
  // and again when the account or Premium changes. A filter change already
  // started its own load (setFilters): no second request then.
  const loadedFor = useRef<string | null>(null);
  const catalogKey = `${userId}|${premium}`;
  useEffect(() => {
    if (isHome || loadedFor.current === catalogKey) return;
    loadedFor.current = catalogKey;
    if (!useCatalog.getState().loading) loadChannels();
  }, [isHome, catalogKey, loadChannels]);
  return (
    <main className="flex-1 overflow-y-auto">
      {/* Home runs full bleed (hero art edge to edge on wide screens and TVs); the grid keeps its measure. */}
      <div className={isHome ? 'w-full' : 'mx-auto w-full max-w-[1760px]'}>
        {isHome ? (
          <Home onPlay={onPlay} />
        ) : (
          <>
            <FilterBar />
            <ProgramSearch />
            <ThemeOnAir onPlay={onPlay} />
            <ChannelGrid onPlay={onPlay} />
          </>
        )}
      </div>
    </main>
  );
}

function AuthWall() {
  const setLogin = useUI((s) => s.setLogin);
  const t = useT();
  useEffect(() => setLogin(true), [setLogin]);
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <Lock size={28} aria-hidden="true" className="text-ink-3" />
      <BrandMark as="h1" className="m-0 text-ink" />
      <p className="max-w-xs text-sous text-ink-2">{t('gate.body')}</p>
      <button type="button" data-autofocus="" onClick={() => setLogin(true)} className="btn btn-primary mt-2">
        {t('top.login')}
      </button>
    </main>
  );
}

/** Unknown address: say so, one way back. */
function NotFound() {
  const navigate = useNavigate();
  const t = useT();
  return (
    <main className="flex flex-1 items-center justify-center px-6">
      <EmptyState
        icon={<Compass size={36} />}
        title={t('shell.notFoundTitle')}
        body={t('shell.notFoundBody')}
        action={{ label: t('empty.backToChannels'), onClick: () => navigate('/', { replace: true }), variant: 'primary' }}
      />
    </main>
  );
}

/** Gives spatialNav the router (Back from a deep link) and focuses the page's main action on TV. */
function RouterBridge() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  useScrollPosition(useCatalog((s) => (pathname === '/' && isHomeView(s.filters) ? 'home' : 'page')));
  useEffect(() => {
    bindNavigate((to, o) => navigate(to, o));
    return () => bindNavigate(null);
  }, [navigate]);
  // A new page on TV: its main action ([data-autofocus]) takes the focus once it renders.
  useEffect(() => {
    if (!isTV()) return;
    const a = document.activeElement;
    if (a && a !== document.body && document.body.contains(a) && a.closest('main')) (a as HTMLElement).blur();
    focusAutofocus(4000, '[data-card],[data-prog]'); // a grid or the guide opened by its address has no main action
  }, [pathname]);
  // Same page, new view (a category tile opens the grid, Back returns Home): the
  // element that had the focus is gone. Only when nothing holds it (never steal it
  // from a filter or the search box): the page's main action, else its first card.
  const lastSearch = useRef(search);
  useEffect(() => {
    if (lastSearch.current === search) return; // first render: the effect above owns it
    lastSearch.current = search;
    if (!isTV()) return;
    // One beat later: the card that held the focus is still there while this runs, and it
    // leaves with the old view a moment after (OK then did nothing until an arrow).
    const timers = [60, 400].map((ms) => setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a !== document.documentElement) return;
      focusAutofocus(4000, '[data-card],[data-prog]');
    }, ms));
    return () => timers.forEach(clearTimeout);
  }, [search]);
  return null;
}

function AppShell() {
  const { init, ready, config, user, authPending } = useAuth();
  const loadMeta = useCatalog((s) => s.loadMeta);
  const current = usePlayer((s) => s.current);
  const multiOpen = usePlayer((s) => s.multiOpen);
  const detailsOpen = useUI((s) => s.detailsOpen);

  useEffect(() => {
    applyTheme();
    applyLang();
    init();
    initSpatialNav();
  }, [init]);

  // On sign-in (incl. QR pairing on a TV), pick up the multi-screen config saved on
  // the account so the mosaic set up on a computer is ready on the TV.
  useEffect(() => {
    if (user) usePlayer.getState().hydrateMulti(user.multi);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Returning from Stripe checkout: poll for the webhook-granted premium, then
  // refresh the catalog + home so unlocked channels appear. Own effect + cleanup.
  useEffect(() => {
    if (typeof window === 'undefined' || !/[?&]upgraded=1/.test(window.location.search)) return;
    window.history.replaceState({}, '', window.location.pathname);
    let tries = 0;
    const iv = setInterval(async () => {
      await useAuth.getState().refresh();
      if (useAuth.getState().user?.premium || ++tries >= 6) {
        clearInterval(iv);
        useCatalog.getState().loadChannels();
        useUI.getState().bumpHome();
      }
    }, 2500);
    return () => clearInterval(iv);
  }, []);

  // Load catalog once we're allowed to (public, or authenticated in SaaS mode).
  // The discover Home is the consistent default; premium prefs (hidden/pinned
  // categories) still apply to the home/grid.
  // Keyed on what changes the catalog (the gate, the account, Premium), never on
  // the user object itself: /auth/me hands a new object on every refresh, and a
  // favorite or a renewal must not reload the whole catalog (WEB-9).
  // A held token whose /auth/me has not answered yet (502 during a deploy, an
  // offline TV) is not "signed out": wait for it instead of showing the wall.
  const locked = !!config?.requireAuth && !user;
  const gated = locked && !authPending;
  const userId = user?.id ?? null;
  const premium = !!user?.premium;
  useEffect(() => {
    if (!ready || locked) return;
    loadMeta();
    if (userId) usePrefs.getState().load();
    else usePrefs.getState().reset();
  }, [ready, locked, userId, premium, loadMeta]);

  if (!ready || (locked && authPending)) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-surface" aria-busy="true">
        <BrandMark as="p" className="text-ink-2" />
        <Spinner />
      </div>
    );
  }

  return (
    <BrowserRouter>
      <RouterBridge />
      <div className="cadre relative flex h-screen flex-col bg-surface text-ink">
        <TopBar />
        <PromoStrip />
        <div className="flex min-h-0 flex-1 flex-col pb-[var(--dock-h)] min-[1100px]:pb-0 [:root[data-tv]_&]:pb-0">
        <Routes>
          <Route path="/" element={gated ? <AuthWall /> : <Browse />} />
          <Route
            path="/admin"
            element={
              !ready ? (
                <div className="flex flex-1 items-center justify-center"><Spinner /></div>
              ) : user?.role === 'admin' ? (
                <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                  <AdminDashboard />
                </Suspense>
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route
            path="/chaine/:id"
            element={
              gated ? <AuthWall /> : (
                <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                  <ChannelDetail />
                </Suspense>
              )
            }
          />
          <Route
            path="/programme-tv"
            element={
              gated ? <AuthWall /> : (
                <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                  <ProgrammeTv />
                </Suspense>
              )
            }
          />
          <Route
            path="/link"
            element={
              <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                <LinkDevice />
              </Suspense>
            }
          />
          <Route
            path="/films"
            element={
              gated ? <AuthWall /> : (
                <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                  <Films />
                </Suspense>
              )
            }
          />
          <Route
            path="/radios"
            element={
              gated ? <AuthWall /> : (
                <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                  <Radios />
                </Suspense>
              )
            }
          />
          <Route
            path="/legal"
            element={
              <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
                <Legal />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </div>
        <Dock />
      </div>

      {/* Global overlays (lazy: load hls.js only when first used). One boundary
          each: while one chunk loads, the other overlay is never kept mounted
          hidden (a closed player playing on with sound, WEB-8). The player is not
          keyed by channel: zapping keeps its sound and focus (it resets the video). */}
      <Suspense fallback={null}>{current && <Player channel={current} />}</Suspense>
      <Suspense fallback={null}>{multiOpen && <MultiView />}</Suspense>
      <Suspense fallback={null}>{detailsOpen && <DetailsSheet />}</Suspense>
      <Settings />
      <Login />
      <Pricing />
      <Preferences />
      <Account />
      <Install />
      <ToastHost />
    </BrowserRouter>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
