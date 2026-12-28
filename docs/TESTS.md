# NEOWATCH -- Tests

Everything automated runs from the repo root. Manual checks (real TV, real phone, real payments)
are listed at the end.

## 1. Commands

| Command | What it proves | Time |
|---|---|---|
| `npm run typecheck` | web TypeScript | 10 s |
| `npm run build` | typecheck + production build (`web/dist`) | 20 s |
| `npm test` | every server suite below, on throwaway servers | 2 to 3 min |
| `node test/run.mjs contract proxy` | a subset of suites (names: `contract integration proxy img account catalog hardening resilience session search parsers notable onair xmltv logotone favsync homecache`) | |
| `node test/verify-design.mjs --keys` | every `t('key')` used in `web/src` exists in EN, FR and RU (static) | 1 s |
| `node test/verify-design.mjs <port> --pages ... --formats ... --measure --out DIR` | design rules in a real Chrome (12 px floor, one primary, contrast, focus ring, jargon, mixed languages...), one screenshot per page | 1 to 5 min |
| `npm run test:e2e` | Playwright smoke: home, search, channel page, play, guide, filter URL, language (`BASE=` the server; default: the live site, GET only) | 1 min |
| `npm audit --omit=dev --audit-level=high` | no high/critical advisory in production dependencies | 5 s |

CI (`.github/workflows/ci.yml`, Node from `.nvmrc`) runs: `npm ci`, an undici-major-6 guard,
typecheck, build, `--keys`, `npm test`, the audit, and an em dash guard. `--tokens` (comparison
with Sentinel House `charte.css`) is local only: that file is not in this repo.

## 2. The test runner (`test/run.mjs`)

- One fresh server per suite: free port, temp `DATA_DIR` (its own accounts, rate-limit counters
  and pairings), shared temp `CACHE_DIR`. Your `server/.data` and `server/.cache` are never written.
- The cache is seeded from `server/.cache` when it exists (fast, works offline). Health verdicts
  in the COPY are re-dated to now so online-only paths have data. `NW_TEST_SEED=0` forces a cold
  build from iptv-org; a cold cache is then warmed with real probes of 200 streams (5 categories).
- Offline-safe: no cache and iptv-org unreachable -> every suite is skipped with a clear message
  and exit 0 (`NW_TEST_STRICT=1` makes that a failure).
- Every setting a developer `.env` could carry is pinned for the throwaway servers
  (`NODE_ENV=test`, `ALLOW_PRIVATE_SOURCES=true` for the crafted local upstreams, mock billing,
  no guide URL, no sweep...). The session suite gets its own server with `JWT_TTL=8s JWT_RENEW_AFTER=3s`.
- `KEEP=1` keeps the temp dir (server logs, data) for inspection; it is also kept on failure.

## 3. Suites

| Suite | File | Covers | Checks |
|---|---|---|---|
| contract | `test/contract-test.mjs` | the FROZEN API (NEO_CONNECTOR.md): health, meta, channels?q, channel/:id fields + `canonicalId` + `?channelId=`, `/chaine/<id>` (+ `?play=1`), epg/now + epg/day shapes with a pasted XMLTV, unsigned proxy 403 | 34 |
| integration | `test/integration-test.mjs` | config, catalog, auth and roles, admin gating, billing, signed proxy URLs, preferences (Premium feature), password change, M3U sources, guide, health check, home rails, language, sort and search, pagination, channel page, robustness | 66 |
| proxy | `test/proxy-test.mjs` | lot S1: SSRF ranges, bounded reads, signing key, signature scope (ua/ref/root/lan), header allowlist + forced content type, range, playlist sniffing/rewrite, manifest caps + micro-cache, mid-stream failure, LAN custom sources, health probes, takedown 410 at serve time, radio links | 70 |
| img | `test/img-test.mjs` | logo relay `/api/img`: only vended URLs (catalog logos, radio favicons; 404 otherwise, also after a takedown or a source removal), magic-byte sniffing (HTML as PNG, lying labels, polyglot), SVG refused (415), 1 MB cap (chunked + announced), redirects re-checked (other LAN host, cloud metadata), 10 s timeout, our headers only (no upstream header, no renewed token), LRU + 304 + one fetch per URL, negative cache, 204 for an `<img>` (no console error), imgur 640 px rendition, per-IP rate limit | 53 |
| account | `test/account-test.mjs` (`S3_MODE=dev`) | lot S3: typed and capped inputs, roaming favorites/mosaic, prefs no-store, GDPR export, pairing caps, sources and guide projections, keep-last-good, XMLTV parser, films ids, save-chain recovery, plan copy, mock billing grant/cancel/resume, write throttles | 83 |
| catalog | `test/catalog-test.mjs` (`MODE=live`) | lot S2: JSON 404, no stacks, bounded paging, health shape and privacy, document headers, `/assets` 404, localized rails, spotlights online only, id resolution (exact, alternate, `?channelId=`), blocklist on alternates, proxy not compressed, failed save -> 500 | 45 |
| hardening | `test/hardening-test.mjs` | QA round 2: corrupt stores never saved over, a search that does not block the event loop, EPG caps that keep what airs now, a hung provider that does not stall source changes, races on the admin user store, long-lived caching of hashed assets | 34 |
| session | `test/session-test.mjs` | sliding sessions: renewal, expiry, revocation (`tokenVersion`), demoted admin, password races (409), TV pairing, no-store, no 304 replay, HS256 pinned, no token on `/api/proxy`, boot warnings, no token in the server log | 88 |
| parsers | `test/parsers-test.mjs` (no server) | the readers alone: M3U lists, XMLTV guides (time zones, entities), private addresses refused, durations | 22 |
| search | `test/search-test.mjs` (no server) | the search engine (`server/src/search.js`): spacing, accents, punctuation, other names, Cyrillic, filler words, typos, country / language / category words in EN / FR / RU, ranking, hostile input, speed on 12 000 channels | 74 |
| notable | `test/notable-test.mjs` (no server) | the editorial order of rows and lists (`server/src/notable.js`): known free channels first, never above a working one when down, no pay-TV, one entry per name | 10 |
| onair | `test/onair-test.mjs` (no server) | what a guide programme is (`onair.js`: theme, sport, live / on air / rerun, titles), which channels may be recommended (`freecheck.js`), headlines crossed with the guide (`headlines.js`) | 94 |
| resilience | `test/resilience-test.mjs` (boots its own servers against a fake iptv-org) | an outage since the boot is never "warming up" (503 all along); an empty or halved stream list is refused, in memory and on disk; a channel whose segments are dead is not turned green by a quick check; every sweep pass takes on every stream; HEAD on a live stream answers and stops the download; the last active admin cannot delete the account | 9 |
| xmltv | `test/xmltv-filter-test.mjs` (no server, no network) | the streaming reader of the whole-file guide sites (`scripts/epg/xmltv-filter.mjs`): asked channels and window only, films cut in parts joined, same answer however the bytes arrive, a broken file never fills the memory | 7 |
| logotone | `test/logo-tone-test.mjs` (no server; Node 22.6+) | which plate a logo reads on (`web/src/lib/logoTone.ts`): dark, light, or the colour of its own rectangle | 8 |
| favsync | `test/fav-sync-test.mjs` (no server; Node 22.6+) | favorites of one account on several devices (`web/src/lib/favSync.ts`): a removal stays removed, two additions are both kept, a device that lost its storage never empties the account | 8 |
| homecache | `test/home-cache-test.mjs` (no server; Node 22.6+ runs the TypeScript source with `--experimental-strip-types`, skipped on an older Node) | the Home payload copy a cold open paints before `/api/catalog/home` answers (`web/src/lib/homeCache.ts`): nothing signed stored or read back, 12 h max age, one copy at a time per language and tier, a free viewer never reads a premium copy, corrupt or older-build entries refused, blocked or full storage never throws, the Home.tsx wiring (first render reads the copy, fresh payload saved only once the account is known, keyed by tier) | 33 |

The catalog and account suites have other modes for one-off runs (each file's header explains
the server to start): `MODE=fake|stale|empty` (crafted iptv-org upstream, outage, no cache) and
`S3_MODE=prod|stripe` (mock billing closed in production; Stripe checkout and signed webhooks
against a fake Stripe API). Running a suite by hand:

```bash
PORT=8931 DATA_DIR=/tmp/nw-data CACHE_DIR=/tmp/nw-cache ADMIN_EMAIL=a@a.local ADMIN_PASSWORD=test-password-123 \
  JWT_SECRET=test-secret-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx ALLOW_PRIVATE_SOURCES=true node server/src/index.js
BASE=http://localhost:8931 ADMIN_EMAIL=a@a.local ADMIN_PASSWORD=test-password-123 \
  JWT_SECRET=test-secret-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx node test/proxy-test.mjs
```

Sessions by hand: start the server with `JWT_TTL=8s JWT_RENEW_AFTER=3s ALLOW_PRIVATE_SOURCES=true
JWT_SECRET=<test> ... 2>&1 | tee /tmp/nw.log`, then `BASE=... TTL_S=8 RENEW_S=3 JWT_SECRET=<test>
SERVER_LOG=/tmp/nw.log ADMIN_EMAIL=... ADMIN_PASSWORD=... node test/session-test.mjs`. Without
`JWT_SECRET` the algorithm and proxy sections are skipped; without `ALLOW_PRIVATE_SOURCES=true`
the proxy section is skipped (never counted as a failure).

## 4. Manual checks (not automated)

- Play an HLS channel (direct), a CORS-blocked one (proxy fallback) and a YouTube channel; quality,
  audio and subtitle menus, PiP, fullscreen.
- Multi-view: add 2 to 9 channels, move the sound, remove one, clear.
- TV (`?tv=1` or a real TV): D-pad reaches every control, the focus ring is always visible, Back
  closes the top overlay then goes back, focus returns to the card that started the player.
- Phone: the dock, install to the home screen, the PWA opens offline on the app shell.
- QR sign-in: the TV shows a code, the phone approves, the TV is signed in.
- Android shell and widgets: the checklists in `android/README.md` (owner, real devices). No
  device needed for `python3 -I android/tools/check_widgets.py` (widget layouts and strings, plus
  the shell guards: deep-link authority check, blob downloads saved, keyboard followed on phones).
- Stripe with real keys (test mode first): checkout, renewal, cancel at period end, deletion.
- AdSense with a real publisher id: the consent prompt, then an ad for a free user only.
- `docker compose up --build` with a `.env` holding `JWT_SECRET`: the app on `PORT`, data kept
  across `docker compose down && up`, `docker inspect --format '{{.State.Health.Status}}' neowatch`
  reports `healthy`.

## Web behaviour in a real browser

`BASE=http://127.0.0.1:<port> node test/web-behaviour.mjs [--only name,name]` (Playwright, a throwaway
server with a catalog and a guide, streams faked in the page, about 40 s). Not part of `npm test`: it needs
a browser. It covers what a screenshot does not show: a next page that fails, "Online only" paging, sound
refused by the browser, focus after Back on a TV, arrows on a list of choices and along the guide, a guide
left open an hour, checks cut by the next page, favorites in two tabs, the mosaic on a touch screen (18 checks).
