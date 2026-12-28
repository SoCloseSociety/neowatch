import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { useCatalog } from '@/store/catalogStore';
import { usePrefs } from '@/store/prefsStore';
import { useI18n, useT } from '@/lib/i18n';
import { themeOfFilters, useLive, type OnAirData, type OnAirShow, type TrendRow } from '@/lib/onair';
import { ChannelCard, type PlayFn } from './ChannelCard';
import { healthOf, Rail } from './Rail';

// "On air now", "Coming up" and the trends. The server decides what is put forward (free
// channels only) and what may be called live; a row with nothing to show does not exist.

const HOME_MAX = 10;

function ShowRail({ title, meta, shows, onPlay, note, wide }: { title: string; meta?: string[]; shows: OnAirShow[]; onPlay: PlayFn; note?: (s: OnAirShow) => string | null; wide?: boolean }) {
  const health = useCatalog((s) => s.health);
  if (!shows.length) return null;
  const queue = shows.map((s) => s.channel);
  return (
    <Rail title={title} meta={meta}>
      {shows.map((s) => (
        <ChannelCard
          key={`${s.channel.url}|${s.start}`}
          channel={s.channel}
          health={healthOf(s.channel, health)}
          onPlay={onPlay}
          queue={queue}
          show={{ title: s.title, start: s.start, stop: s.stop, state: s.state, note: note ? note(s) : s.disciplineLabel }}
          inRow
          wide={wide}
        />
      ))}
    </Rail>
  );
}

const keepWith = (hidden: string[]) => (s: OnAirShow) => !hidden.includes(s.theme);

/** Home: a mix of every theme. */
export function HomeOnAir({ onPlay }: { onPlay: PlayFn }) {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const hidden = usePrefs((s) => s.prefs.hiddenCategories);
  const air = useLive<OnAirData>(`/epg/onair?limit=${HOME_MAX}`, lang);
  const trends = useLive<{ rows: TrendRow[] }>(`/epg/trends?limit=${HOME_MAX}`, lang);
  const keep = keepWith(hidden);
  return (
    <>
      <ShowRail title={t('onair.now')} shows={(air?.now || []).filter(keep)} onPlay={onPlay} wide />
      {(trends?.rows || []).map((r) => {
        const shows = r.items.filter(keep);
        // One card is no trend.
        if (shows.length < 2) return null;
        return r.kind === 'news' ? (
          <ShowRail key={r.kind} title={t('onair.news')} meta={[t('onair.newsFrom', { source: r.sources.join(', ') })]} shows={shows} onPlay={onPlay} note={(s) => s.news?.title || null} />
        ) : (
          <ShowRail key={r.kind} title={t('onair.guide')} meta={[t('onair.guideFrom')]} shows={shows} onPlay={onPlay} />
        );
      })}
    </>
  );
}

/** A category page: what is on now and shortly, above the channels. Sport adds one button per sport. */
export function ThemeOnAir({ onPlay }: { onPlay: PlayFn }) {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const filters = useCatalog((s) => s.filters);
  const theme = themeOfFilters(filters);
  // The "Football" tile opens the sport page on football.
  const [sport, setSport] = useState<string | null>(filters.foot ? 'football' : null);
  useEffect(() => setSport(filters.foot ? 'football' : null), [theme, filters.foot]);
  const all = useLive<OnAirData>(theme ? `/epg/onair?theme=${theme}&limit=20` : null, lang);
  const picked = theme === 'sports' && sport && all?.disciplines.some((d) => d.id === sport) ? sport : null;
  const one = useLive<OnAirData>(picked ? `/epg/onair?discipline=${picked}&limit=20` : null, lang);
  if (!theme || !all || !(all.now.length || all.soon.length)) return null;
  const data = picked ? one : all;
  return (
    <div className="pb-2">
      {theme === 'sports' && all.disciplines.length > 1 && (
        <div role="group" aria-label={t('onair.chooseSport')} className="flex gap-2 overflow-x-auto px-[var(--gouttiere)] py-2 pt-5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
          {[{ id: null as string | null, label: t('onair.allSports') }, ...all.disciplines].map((d) => (
            <button
              key={d.id || 'all'}
              type="button"
              aria-pressed={picked === d.id}
              onClick={() => setSport(d.id)}
              className={clsx('btn shrink-0 px-3.5', picked === d.id ? 'btn-secondary' : 'btn-quiet')}
            >
              {d.label}
            </button>
          ))}
        </div>
      )}
      {data && <ShowRail title={t('onair.now')} shows={data.now} onPlay={onPlay} />}
      {data && <ShowRail title={t('onair.soon')} shows={data.soon} onPlay={onPlay} />}
      <h2 className="row-title m-0 mt-[var(--ecart-rangees)] px-[var(--gouttiere)]">{t('onair.channels')}</h2>
    </div>
  );
}
