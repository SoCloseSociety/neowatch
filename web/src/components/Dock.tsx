import type { MouseEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { Tv, CalendarClock, Film, RadioTower, Heart, LayoutGrid, Settings, Menu, type LucideIcon } from 'lucide-react';
import { useCatalog } from '@/store/catalogStore';
import { usePlayer } from '@/store/playerStore';
import { useUI } from '@/store/uiStore';
import { useT } from '@/lib/i18n';
import { isTV } from '@/lib/device';
import { navigateFromLayers } from '@/lib/spatialNav';
import { openAtTop } from '@/lib/scroll';

// The doors under 1100 px, one <nav>. Under 600 px: a bar at the bottom, four doors + Menu.
// From 600 px (the phone unfolded, a tablet): a rail on the left, the seven doors by name and
// no Menu; the account sits in the head of the page. Hidden from 1100 px up (the top bar
// shows the doors) and on TV. Same widths in index.css (--rail-l, --dock-h) and TopBar.

const ITEMS = [
  { to: '/', key: 'nav.live', icon: Tv, end: true },
  { to: '/programme-tv', key: 'nav.guide', icon: CalendarClock, end: false },
  { to: '/films', key: 'nav.movies', icon: Film, end: false },
  { to: '/radios', key: 'nav.radio', icon: RadioTower, end: false },
] as const;

const cell = 'dock-porte relative flex min-h-[var(--cible-doigt)] flex-1 flex-col items-center justify-center gap-1 rounded-field text-min font-medium transition-colors duration-d1';

function Face({ icon: Icon, label, active, count }: { icon: LucideIcon; label: string; active: boolean; count?: number }) {
  return (
    <>
      {active && <span aria-hidden="true" className="dock-fil absolute top-0 h-[3px] w-6 rounded-full bg-[var(--identite)]" />}
      <Icon size={20} aria-hidden="true" strokeWidth={active ? 2.2 : 1.8} />
      <span className="dock-mot">{label}{!!count && <span className="meta text-ink-2"> {count}</span>}</span>
    </>
  );
}

export function Dock() {
  const t = useT();
  const { pathname } = useLocation();
  const resetFilters = useCatalog((s) => s.resetFilters);
  const setFilters = useCatalog((s) => s.setFilters);
  const myList = useCatalog((s) => s.filters.favoritesOnly) && pathname === '/';
  const multiOpen = usePlayer((s) => s.multiOpen);
  const multiCount = usePlayer((s) => s.multi.length);
  const { openMulti, closeMulti } = usePlayer.getState();
  const navigate = useNavigate();
  const menuOpen = useUI((s) => s.avatarOpen);
  const setMenu = useUI((s) => s.setAvatar);
  const settingsOpen = useUI((s) => s.settingsOpen);
  const setSettings = useUI((s) => s.setSettings);
  if (isTV()) return null;
  // From the empty Multi-view the door takes its place in the history, Back does not reopen it.
  const door = (to: string) => (e: MouseEvent) => {
    openAtTop();
    if (!multiOpen) return;
    e.preventDefault();
    navigateFromLayers(navigate, to);
    closeMulti();
  };
  const ink = (on: boolean) => (on ? 'text-ink' : 'text-ink-3');

  return (
    <nav aria-label={t('shell.mainNav')} className="dock fixed z-40 border-line bg-surface/95 backdrop-blur-xl min-[1100px]:hidden">
      {ITEMS.map(({ to, key, icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          title={t(key)}
          onClick={(e) => {
            if (to === '/') resetFilters();
            door(to)(e);
          }}
          aria-current={to === '/' && myList ? false : undefined}
          className={({ isActive }) => clsx(cell, ink(isActive && !(to === '/' && myList)))}
        >
          {({ isActive }) => <Face icon={icon} label={t(key)} active={isActive && !(to === '/' && myList)} />}
        </NavLink>
      ))}
      <NavLink
        to="/"
        title={t('menu.myList')}
        onClick={(e) => {
          setFilters({ favoritesOnly: true });
          door('/')(e);
        }}
        aria-current={myList ? 'page' : false}
        className={clsx(cell, 'max-[599px]:hidden', ink(myList))}
      >
        <Face icon={Heart} label={t('menu.myList')} active={myList} />
      </NavLink>
      <button type="button" onClick={openMulti} title={t('nav.multi')} aria-haspopup="dialog" aria-expanded={multiOpen} className={clsx(cell, 'max-[599px]:hidden', ink(multiOpen))}>
        <Face icon={LayoutGrid} label={t('nav.multi')} active={multiOpen} count={multiCount} />
      </button>
      <button type="button" onClick={() => setSettings(true)} title={t('menu.settings')} aria-haspopup="dialog" aria-expanded={settingsOpen} className={clsx(cell, 'max-[599px]:hidden', ink(settingsOpen))}>
        <Face icon={Settings} label={t('menu.settings')} active={settingsOpen} />
      </button>
      <button
        type="button"
        data-avatar=""
        onClick={() => setMenu(!menuOpen)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={clsx(cell, 'min-[600px]:hidden', ink(menuOpen))}
      >
        <Face icon={Menu} label={t('shell.menu')} active={false} />
      </button>
    </nav>
  );
}
