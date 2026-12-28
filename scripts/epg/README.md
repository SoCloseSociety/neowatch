# EPG (TV guide) -- how it's wired on the VPS

NEOWATCH shows real now/next + day schedules on the home rails and channel detail
pages. The guide is grabbed on the VPS and hosted as a static file the server polls.

## On the VPS (helper-vps)
- `iptv-org/epg` grabber lives at `/root/epg/epg` (clone, no chromium -- `PUPPETEER_SKIP_DOWNLOAD=1`).
- `grab.sh` pulls several EU TV-guide sites, merges them with `merge.mjs`, gzips, and
  hosts the result at `/var/www/neowatch/epg.xml.gz`. It only swaps the live guide when
  the merge yields 30+ channels and 1000+ programmes (so a partial/failed grab never blanks
  the guide), and the swap is atomic (gzip to a temp file next to it, then rename).
- The repo copy is this folder (`scripts/epg/`). `scripts/deploy.sh` ships `grab.sh`,
  `curate-fr.sh` and `merge.mjs` to `/root/epg/` on every deploy (no delete: `curated/` and the
  grabber clone stay); `scripts/deploy.sh` protects `epg.xml.gz` from the web `--delete`.
- Nightly cron: `12 4 * * * /root/epg/grab.sh >> /root/epg/grab.log 2>&1`.
- The server reads it via `EPG_DEFAULT_URL=https://neowatch.soclose.co/epg.xml.gz` in
  `/root/neowatch/.env`.

## Wider coverage (28/12/2026)
After the usual sites, `grab.sh` asks eight more (`WIDE`, `site:max channels`) for the channels of our own catalogue the
first ones do not have: `curate-catalogue.mjs` writes `/root/epg/curated-auto/<site>.channels.xml` (sport and news first,
each channel asked to one site only). One request at a time per site, 0.5 s apart, two sites at once. Measured on
28/12/2026 against the guide in production (channels with a guide, on-air index):

| theme | before | after |
|---|---|---|
| sport | 9 | 113 |
| news | 11 | 103 |
| movies | 10 | 117 |
| series | 3 | 99 |
| kids | 8 | 59 |
| music | 4 | 31 |
| documentary | 1 | 47 |

201 -> 997 channels, 12 300 -> 47 700 programmes, 4 MB gzipped, about 12 MB more memory in the server. `WIDE=""` goes back
to the usual sites. `tv.mail.ru` was tried and dropped (404).

## Matching (important)
Grabber channel ids carry a feed suffix and vary in case (`Arte.fr@SD`, `BabyTV.uk@UK`),
while the catalog tvg-id is the bare id (`arte.fr`). `server/src/epg.js` (`normEpgId`) and
`catalog.js#getByChannelId` strip the `@feed` suffix and lowercase both sides so now/next,
day and search actually match. Don't remove that normalization or coverage drops to ~0.

## Reliability notes (learned the hard way)
- The full `programme-tv.net` channels.xml (~299 ch) is too slow/flaky to finish under
  the grab budget, so `curate-fr.sh` builds `/root/epg/curated/programme-tv.net.channels.xml`
  (~48 popular FR channels: TF1, Arte, CNews, M6, BFM, France2-5, W9, TMC, LCI, RMC, Gulli...).
  `grab.sh` prefers a `curated/<site>.channels.xml` when present. The curated FR grab pulls
  ~4350 programmes in ~5 min reliably.
- BFMTV + C8 are NOT on programme-tv.net (and 404 on the FR aggregators), so `curate-fr.sh`
  also builds `curated/tv.blue.ch.channels.xml` (Swiss site, has both) and `grab.sh` includes
  `tv.blue.ch`. That closes the last gap -> 14/14 popular FR channels.
- `grab.sh` guards on **channel count >= 30** (not raw programme count) before swapping the
  live guide, so a partial france.tv-only run (8 ch) can't overwrite a richer guide.
- The Node server re-fetches the hosted guide **every 6h in-process** (`epg.js` refreshTimer),
  so the nightly grab reaches users without a restart. (Before this, the server only loaded
  EPG at boot -- the file updated but users saw a stale guide.)

## Refresh manually
```bash
ssh helper-vps 'bash /root/epg/curate-fr.sh'                       # rebuild the curated FR list
ssh helper-vps 'SITES="france.tv programme-tv.net" bash /root/epg/grab.sh'   # fast FR-only (~5 min)
ssh helper-vps 'bash /root/epg/grab.sh'                            # full (FR + IT), slower
```
Coverage: **14/14 popular FR channels** (incl. BFMTV + C8 via tv.blue.ch) + ~55 channels total
after the curated grab. The long tail has no public guide; the detail page degrades gracefully
("Programme non disponible").

`i.mjh.nz` and `epg.iptvx.one` publish whole XMLTV files: epg-grabber parses them in one piece (0.7 to 1 GB of memory
each), which put the shared 4 GB host in swap on the first run (28/12/2026). `xmltv-filter.mjs` reads them as a stream
instead (about 100 MB, seconds); the other sites run with a 384 MB heap limit.
