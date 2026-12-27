import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Channel, HealthStatus } from '@/types';
import type { NowNext } from '@/lib/epg';
import { useCatalog } from '@/store/catalogStore';
import { useT } from '@/lib/i18n';
import { ChannelCard, type PlayFn } from './ChannelCard';
import { Meta } from './ui';

// A row (spec 2.3): title above, mono meta, "See all" on the right, then a track
// of at most 8 16:9 cards and a 9th "See all" card. The next card peeks at the
// right edge. Rows of non-channel media (the Browse row) pass `children`.

export const ROW_MAX = 8;

interface Props {
  title: string;
  /** Meta pieces shown after the title ("1,204 channels · picked now"). */
  meta?: ReactNode[];
  channels?: Channel[];
  onPlay?: PlayFn;
  /** Opens the full list (grid). Adds the header link and the 9th card. */
  onSeeAll?: () => void;
  /** Count shown on the See all card. */
  total?: number;
  wide?: boolean;
  epg?: Record<string, NowNext>;
  /** Custom track content (media cards): replaces the channel cards. */
  children?: ReactNode;
}

/** Health of a card: the live probe map first, else the server verdict carried by the channel. */
export function healthOf(ch: Channel, health: Record<string, HealthStatus>): HealthStatus {
  const h = health[ch.url];
  if (h && h !== 'unknown') return h;
  return ch.online === true ? 'online' : ch.online === false ? 'offline' : 'unknown';
}

export function Rail({ title, meta, channels = [], onPlay, onSeeAll, total, wide, epg, children }: Props) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const health = useCatalog((s) => s.health);
  const shown = channels.slice(0, ROW_MAX);
  const seeAllCard = !!onSeeAll && (total ?? channels.length) > shown.length;

  // Left/Right stay inside the row (the next card is centred); Up/Down are left
  // to the shared spatial navigation (lib/spatialNav.ts).
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = Array.from(track.current?.querySelectorAll<HTMLElement>(':scope > button') || []);
    const active = document.activeElement;
    const idx = items.findIndex((el) => el === active || el.contains(active));
    if (idx === -1) return;
    const next = items[idx + (e.key === 'ArrowRight' ? 1 : -1)];
    e.preventDefault(); // at an end, stay put (no jump to another row)
    if (next) {
      next.focus({ preventScroll: true });
      next.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
    }
  };

  // One page of cards per paddle press (the card under the paddle comes first).
  const scrollBy = (dir: number) => {
    const sc = track.current;
    if (sc) sc.scrollBy({ left: dir * Math.max(240, sc.clientWidth - 120), behavior: 'smooth' });
  };

  // Which ends are reached: a paddle shows only where there is more to see.
  const [ends, setEnds] = useState({ start: true, end: true });
  const readEnds = useCallback(() => {
    const sc = track.current;
    if (!sc) return;
    const start = sc.scrollLeft <= 4;
    const end = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 4;
    setEnds((e) => (e.start === start && e.end === end ? e : { start, end }));
  }, []);
  useEffect(() => {
    const sc = track.current;
    if (!sc) return;
    readEnds();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(readEnds) : null;
    ro?.observe(sc);
    return () => ro?.disconnect();
  }, [readEnds, channels.length, !!children]);

  if (!children && !shown.length) return null;

  return (
    <section className="row group/row mt-[var(--ecart-rangees)]">
      <div className="flex items-center gap-3 px-[var(--gouttiere)]">
        <h2 className="row-title m-0 min-w-0 truncate">{title}</h2>
        {meta && meta.length > 0 && <Meta parts={meta} className="hidden shrink-0 sm:block" />}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {onSeeAll && (
            <button type="button" onClick={onSeeAll} className="btn btn-quiet px-3">
              {t('home.seeAll')}
            </button>
          )}
        </div>
      </div>
      <div className="relative">
      {/* Edge paddles: a fine pointer only, shown on row hover, never on TV or touch.
          Mouse affordances (aria-hidden, out of the Tab and D-pad order): the keyboard
          and the remote walk the row with the arrows. */}
      {(['prev', 'next'] as const).map((side) => (
        <button
          key={side}
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          title={t(side === 'prev' ? 'common.prev' : 'common.next')}
          onClick={() => scrollBy(side === 'prev' ? -1 : 1)}
          className={clsx(
            'paddle absolute bottom-[calc(var(--anneau-l)+10px)] top-[calc(var(--anneau-l)+6px)] z-[2] hidden w-[max(var(--gouttiere),44px)] items-center justify-center text-ink opacity-0 transition-opacity duration-d1 group-hover/row:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:flex [:root[data-tv]_&]:!hidden',
            side === 'prev' ? 'paddle-prev left-0' : 'paddle-next right-0',
            (side === 'prev' ? ends.start : ends.end) && '!hidden'
          )}
        >
          <span className="grid h-10 w-10 place-items-center rounded-full border border-line-strong bg-[var(--surface-pill)] shadow-menu">
            {side === 'prev' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
          </span>
        </button>
      ))}
      <div ref={track} onKeyDown={onKey} onScroll={readEnds} className="row-track scroll-pl-[var(--gouttiere)]">
        {children ??
          shown.map((ch) => {
            const nn = ch.channelId ? epg?.[ch.channelId] : undefined;
            return (
              <ChannelCard
                key={ch.url}
                channel={ch}
                health={healthOf(ch, health)}
                onPlay={onPlay || (() => {})}
                queue={channels}
                now={nn?.now ?? null}
                next={nn?.next ?? null}
                inRow
                wide={wide}
              />
            );
          })}
        {!children && seeAllCard && (
          <button
            type="button"
            onClick={onSeeAll}
            className="lift card-surface flex w-[var(--carte-l)] shrink-0 snap-start flex-col items-center justify-center gap-1 self-start text-center"
          >
            <span className="text-carte font-semibold text-ink">{t('home.seeAll')}</span>
            <span className="meta">{t.n('count.channels', total ?? channels.length)}</span>
          </button>
        )}
        {/* Right edge spacer: the last card can scroll fully in view */}
        <span aria-hidden="true" className="w-[var(--gouttiere)] shrink-0" />
      </div>
      </div>
    </section>
  );
}
