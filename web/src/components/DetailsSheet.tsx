import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Lock, Plus, Check, Grip, X, ExternalLink, Radio } from 'lucide-react';
import { api } from '@/lib/api';
import { fetchNowNext, type NowNext } from '@/lib/epg';
import { categoryLabel } from '@/lib/format';
import { ambianceOf, progressOf } from '@/lib/ambiance';
import { navigateFromLayers } from '@/lib/spatialNav';
import { fmtAge, fmtTime, useT } from '@/lib/i18n';
import type { Channel } from '@/types';
import { useUI, toast } from '@/store/uiStore';
import { useCatalog } from '@/store/catalogStore';
import { usePlayer } from '@/store/playerStore';
import { AmbianceImg, Button, Data, HealthPill, LogoImg, Meta, Overline, Pill, useEscapeClose } from './ui';
import { ChannelCard, countryLabel, languageLabel, qualityLabel } from './ChannelCard';
import { healthOf } from './Rail';

// Details sheet: what a card does not say, without leaving the row. Opened from
// the hero ("More info"), and from any card by right click / long press, the `i`
// key or the remote's Info key (the card itself keeps one action: play). A layer
// of lib/spatialNav (history entry, Back closes it, focus trapped then restored to
// the card). One primary inside: Watch now. Long programme text sits behind "More".

const MULTI_MAX = 9;
const LONG_DESC = 160;

export function DetailsSheet() {
  const t = useT();
  const navigate = useNavigate();
  const ch = useUI((s) => s.details);
  const setDetails = useUI((s) => s.setDetails);
  const setPricing = useUI((s) => s.setPricing);
  const play = usePlayer((s) => s.play);
  const addToMulti = usePlayer((s) => s.addToMulti);
  const multiCount = usePlayer((s) => s.multi.length);
  const inMulti = usePlayer((s) => (ch ? s.isInMulti(ch.url) : false));
  const addRecent = useCatalog((s) => s.addRecent);
  const toggleFavorite = useCatalog((s) => s.toggleFavorite);
  const isFav = useCatalog((s) => (ch ? s.favorites.some((f) => f.url === ch.url) : false));
  const health = useCatalog((s) => s.health);
  const [epg, setEpg] = useState<NowNext | null>(null);
  const [similar, setSimilar] = useState<Channel[]>([]);
  const [longOpen, setLongOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => setDetails(false);
  useEscapeClose(!!ch, close);

  // A new channel in the same sheet (a "More like this" card): its data, the top
  // of the sheet, and the focus back on its Watch button.
  useEffect(() => {
    if (!ch) return;
    let alive = true;
    setEpg(null);
    setSimilar([]);
    setLongOpen(false);
    panel.current?.scrollTo({ top: 0 });
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    if (ch.channelId) fetchNowNext([ch.channelId]).then((m) => alive && setEpg(m[ch.channelId!] || null)).catch(() => {});
    const cat = ch.categories?.find((c) => c && c !== 'undefined');
    const q = cat ? `category=${encodeURIComponent(cat)}` : ch.country ? `country=${encodeURIComponent(ch.country)}` : '';
    if (q) {
      api
        .get<{ items: Channel[] }>(`/catalog/channels?${q}&limit=12`)
        .then((r) => alive && setSimilar((r.items || []).filter((x) => x.url !== ch.url).slice(0, 8)))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [ch]);

  if (!ch) return null;

  const cat = ch.categories?.find((c) => c && c !== 'undefined') || null;
  const amb = ambianceOf(ch);
  const country = countryLabel(ch, t.lang);
  const language = languageLabel(ch, t.lang);
  const q = qualityLabel(ch.quality);
  const now = epg?.now ?? null;
  const next = epg?.next ?? null;
  const progress = progressOf(now);
  const desc = now?.desc || '';
  const isLong = desc.length > LONG_DESC;
  const state = healthOf(ch, health);

  const watch = () => {
    if (ch.locked) {
      close();
      setPricing(true);
      return;
    }
    const queue = [ch, ...similar];
    close();
    addRecent(ch);
    play(ch, { queue, originKey: ch.url });
  };
  // A "More like this" card plays (one card, one action); Back then returns the
  // focus to the card that opened the sheet.
  const playSimilar = (c: Channel) => {
    if (c.locked) {
      close();
      setPricing(true);
      return;
    }
    const origin = ch.url;
    close();
    addRecent(c);
    play(c, { queue: similar, originKey: origin });
  };
  const toggleList = () => {
    toggleFavorite(ch);
    toast(t(isFav ? 'toast.removedList' : 'toast.addedList'), { undo: () => toggleFavorite(ch) });
  };
  const multi = () => {
    if (!inMulti && multiCount < MULTI_MAX) toast(t('toast.addedMulti', { n: multiCount + 1, max: MULTI_MAX }), { ok: true });
    addToMulti(ch);
  };
  const openPage = () => {
    navigateFromLayers(navigate, `/chaine/${ch.canonicalId || ch.id}`);
    close();
  };

  return (
    <div
      data-layer="details"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nw-details-title"
      className="voile fixed inset-0 z-[60] flex animate-fade-in items-end justify-center bg-[var(--scrim-panneau)] sm:items-center sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={panel}
        className="feuille relative max-h-[92vh] max-sm:pt-0 w-full overflow-y-auto overscroll-contain rounded-t-card border border-line bg-[var(--bg-1)] shadow-menu sm:max-w-[min(820px,100%)] sm:rounded-card [:root[data-tv]_&]:max-w-[calc(1240*var(--u))]"
      >
        {/* Art: the category picture, else the logo on its plate; dark in both styles. */}
        <div
          className="sur-image relative aspect-[16/8] w-full overflow-hidden bg-[var(--fond-image)] sm:aspect-[16/7]"
        >
          {amb ? (
            <AmbianceImg name={amb} sizes="(min-width: 820px) 820px, 100vw" className="absolute inset-0" />
          ) : (
            <div aria-hidden="true" className="absolute inset-0 flex items-start justify-end p-5 sm:items-center sm:justify-center">
              <div data-plaque className="flex aspect-[520/320] w-[42%] max-w-[360px] items-center justify-center rounded-card bg-[var(--plaque)] shadow-[inset_0_0_0_1px_var(--line)] sm:w-[46%]">
                <LogoImg key={ch.logo || ''} src={ch.logo} w={640} width={260} height={160} fallback={<Radio size={40} className="text-[color:var(--plaque-encre-3)]" />} className="h-auto max-h-[60%] w-auto max-w-[70%] object-contain" />
              </div>
            </div>
          )}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: 'var(--voile-image), var(--voile-image)' }} />
          <button
            type="button"
            onClick={close}
            aria-label={t('common.close')}
            title={t('common.close')}
            className="btn btn-icon absolute right-3 top-3 border-[var(--line-strong)] bg-[var(--surface-pill-image)] text-[color:var(--encre-image)]"
          >
            <X size={18} aria-hidden="true" />
          </button>
          <div className="absolute inset-x-0 bottom-0 flex min-w-0 flex-col gap-2 p-[var(--pad-panneau)]">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              {ch.locked ? (
                <Pill>
                  <Lock size={12} aria-hidden="true" /> {t('pill.premium')}
                </Pill>
              ) : (
                <HealthPill status={state} />
              )}
              {cat && <Overline className="m-0 text-on-image opacity-90">{categoryLabel(cat)}</Overline>}
            </div>
            <h2 id="nw-details-title" translate="no" className="text-on-image m-0 line-clamp-2 text-titre2 font-semibold [overflow-wrap:anywhere]">
              {ch.name}
            </h2>
          </div>
        </div>

        <div className="flex flex-col gap-4 p-[var(--pad-panneau)]">
          <Meta
            className="m-0 [overflow-wrap:anywhere]"
            parts={[
              country ? <Data>{`${ch.flag ? `${ch.flag} ` : ''}${country}`}</Data> : null,
              language ? <Data>{language}</Data> : null,
              q ? <Data>{q}</Data> : null,
              ch.checkedAt ? t('meta.checked', { age: fmtAge(ch.checkedAt) }) : t('meta.notChecked'),
            ]}
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              data-autofocus=""
              data-key={ch.url}
              onClick={watch}
              icon={ch.locked ? <Lock size={18} aria-hidden="true" /> : <Play size={18} fill="currentColor" aria-hidden="true" />}
            >
              {ch.locked ? t('promo.discover') : t('home.watch')}
            </Button>
            <Button onClick={toggleList} aria-pressed={isFav} icon={isFav ? <Check size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}>
              {isFav ? t('home.inMyList') : t('home.myList')}
            </Button>
            {!ch.locked && (
              <Button variant="quiet" onClick={multi} aria-pressed={inMulti} icon={<Grip size={16} aria-hidden="true" />}>
                {t('nav.multi')}
              </Button>
            )}
            <Button variant="quiet" onClick={openPage} icon={<ExternalLink size={16} aria-hidden="true" />}>
              {t('details.openPage')}
            </Button>
          </div>

          {/* On air now: title, progress, then the long description behind "More". */}
          {now ? (
            <section className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-card p-[var(--pad-carte)]">
              <div className="flex flex-wrap items-center gap-2.5">
                <Pill tone="live">{t('pill.onNow')}</Pill>
                <span className="meta">
                  {fmtTime(now.start)}
                  {now.stop ? ` · ${fmtTime(now.stop)}` : ''}
                </span>
              </div>
              <p translate="no" className="m-0 text-carte font-semibold text-ink [overflow-wrap:anywhere]">
                {now.title}
              </p>
              {progress != null && (
                <div className="h-1 overflow-hidden rounded-pill bg-[var(--bg-3)]" aria-hidden="true">
                  <div className="h-full rounded-pill bg-ink-2" style={{ width: `${progress}%` }} />
                </div>
              )}
              {desc && (
                <p translate="no" className={`m-0 text-sous text-ink-2 [overflow-wrap:anywhere] ${isLong && !longOpen ? 'line-clamp-3' : ''}`}>
                  {desc}
                </p>
              )}
              {isLong && (
                <button type="button" onClick={() => setLongOpen((v) => !v)} aria-expanded={longOpen} className="btn btn-quiet -ml-3 w-fit px-3">
                  {longOpen ? t('details.less') : t('details.more')}
                </button>
              )}
              {next && <p className="meta m-0 [overflow-wrap:anywhere]">{t('card.nextAt', { time: fmtTime(next.start), title: next.title })}</p>}
            </section>
          ) : (
            <p className="m-0 text-sous text-ink-2">{ch.channelId ? t('details.noGuide') : t('details.live')}</p>
          )}

          {/* More like this: the same category (else country), one card = one action. */}
          {similar.length > 0 && (
            <section className="row flex min-w-0 flex-col gap-3">
              <h3 className="row-title m-0">{t('details.moreLike')}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,140px),1fr))] gap-[var(--ecart-cartes)] [:root[data-tv]_&]:grid-cols-4">
                {similar.map((s) => (
                  <ChannelCard key={s.url} channel={s} health={healthOf(s, health)} queue={similar} onPlay={playSimilar} />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
