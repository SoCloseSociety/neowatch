# NEOWATCH -- Tasks / TODO

> Plan-first board. Add checkable items before implementing. Mark complete as you go.
> Add a "Review" section under each batch once done.

## v2.0 -- Refonte (08/10/2026): audit complet + langage Sentinel House

Owner: "analyse, audite, verifie, structure correctement, corrige, ameliore, perfectionne tout le projet", use ScanGithub, copy the Sentinel House design (design, funnels, approach), liaise with the other agents. Branch `refonte-2026-10` (local, not pushed).

Audit: 8 dimensions x (auditor + adversarial verifier) = 177 findings, 176 confirmed (3 critical, ~45 high). Raw: session scratchpad `audit-merged.json`. Design reference: `SentinelHouse/08-sentinel-home/DESIGN-UNIFIE.md` + `ui/charte.css` (Lunaire).

**FROZEN CONTRACT** (Sentinel House `direct.py`/`media.py`/`integrations.py` + Neo `bot/config.py`), confirmed with the sentinelhouse session on 08/10: `GET /api/catalog/channel/:id` (djb2 id, fields url/alternates/online/quality/logo/channelId/name), `GET /api/catalog/channels?q=` (id/name/online), `GET /api/catalog/meta` (categories/total/online), `GET /api/epg/now?ids=`, `GET /api/epg/day?id=`, page `/chaine/<id>`, package `co.soclose.neowatch.twa`, `GET /api/health` (key `ok`, Neo treats < 500 as healthy). Additive changes only.

### Lot S1 -- proxy + stream signing (critical file proxy.js: plan)
- [x] proxy.js: response-header ALLOWLIST (content-type, content-range, accept-ranges, cache-control, last-modified, etag; content-length only when not re-encoded). Never forward set-cookie, clear-site-data, CSP, HSTS, ACAO/ACAC, link, refresh, x-content-type-options.
- [x] proxy.js: Content-Type forced to media types (video/*, audio/*, mpegurl, mp2t, mp4, octet-stream, dash, text/vtt, image/* for disguised segments as octet-stream); anything else -> application/octet-stream. Always set `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` AFTER the copy.
- [x] proxy.js: rewrite only real HLS (body starts with #EXTM3U, whatever the content-type -> fixes text/plain playlists); never sign data:/skd: URIs; rewrite only 2xx bodies; manifest size cap; manifest micro-cache evicts expired entries; mid-stream upstream error destroys the client response.
- [x] proxy.js: refuse blocklisted targets at serve time (signed URLs vended before a takedown).
- [x] signing/config: signing key derived from the EFFECTIVE jwtSecret (never the 'neowatch-dev' literal).
- [x] radio.js: cache stations unsigned, sign proxyUrl per request.
- [x] health.js: /catalog/check ignores client UA/Referer for the shared verdict (uses the catalog's own ua/ref), `force` admin-only; projected verdicts carry checkedAt.
- [x] netguard.js: NAT64/6to4/benchmark ranges blocked; ALLOW_PRIVATE_SOURCES scoped to admin source/EPG fetches only.

### Lot S2 -- catalog + boot + routes (critical file catalog.js: plan)
- [x] catalog.js: stale-while-revalidate (serve the current state, rebuild in background, backoff 10 min on failure); fetch timeout (AbortController 30s); stale disk cache fallback when iptv-org is down; atomic cache writes (tmp + rename); separate baseBuiltAt for the TTL.
- [x] catalog.js: id stability WITHOUT changing the formula: index stableId(alt.url) -> item, persisted id -> channelId alias map (DATA_DIR/id-aliases.json, bounded), optional `?channelId=` fallback on `/catalog/channel/:id`; response adds `canonicalId` (additive). Log djb2 collisions.
- [x] catalog.js: blocklist filters alternates too (copy, never mutate baseItems); atomic + serialized blocklist writes, errors propagate; corrupt file -> .bak + loud log.
- [x] index.js: sources/EPG/health init independent of the catalog warm-up; `/api/health` = {ok, catalog:{total, ageMin, building}, epg:{...}} with 503 when the catalog is empty (key `ok` kept for Neo), user counts moved behind admin.
- [x] index.js: proxy router mounted before gateContent (REQUIRE_AUTH=true breaks streams today); JSON 404 for unknown /api; error handler without stacks; listen errors exit; `/assets` 404 instead of SPA fallback; security headers on the document for the Express/Docker path (X-Frame-Options DENY, CSP frame-ancestors 'none', nosniff); compression skips /api/proxy; page/limit bounds.
- [x] index.js: home rails titles localized (?lang=), rails reordered by health, hero spotlight only online channels with a matching category image.

### Lot S3 -- auth, billing, sources, epg, films (critical file auth.js: plan)
- [x] billing.js: mock checkout refused in production unless `ALLOW_MOCK_BILLING=true`; `planSource` (mock|stripe|admin); plans copy limited to what exists (EN/FR/RU from one source).
- [x] billing.js: Stripe webhook fixed (branch on object type, invoice never downgrades, checkout grants only when paid, period end from items, idempotent by event id, 500 on persistence failure); cancel = cancel_at_period_end (mock: cancelAtPeriodEnd, keep planExpires); account deletion cancels the Stripe subscription; checkout sends customer OR customer_email; already-premium guard.
- [x] auth.js: typed + capped register/login/admin inputs; roaming favorites/multi validated (shape + size) and stored without proxyUrl; pairing throttle + pool cap per IP; prefsRouter no-store scoped to its own routes; GDPR export `GET /api/auth/me/export`.
- [x] sources.js / epg.js: public projections without url/lastError; admin GET routes with them; a failed fetch keeps the previous data; save chain recovers after a failed write; serialized rebuilds; EPG search throttled + capped; XMLTV parser linear on unclosed tags; admin EPG streaming size cap.
- [x] films.js / radio.js: serve stale data on upstream failure; films play endpoint validates the IA id + bounded cache.

#### Review (S1-S3, 08/10)
Three implementers on disjoint files + one adversarial reviewer. integration 66/66, session 83/83, s1 70/70, s2 live 45/45 + fake 56/56 (+ stale 26/26, empty 4/4 by the implementer), s3 dev 83/83 + prod 60/60 + stripe 78/78, typecheck + build green, frozen contract checked route by route (additive only: `canonicalId`, `checkedAt`, `heroCategory`, `?channelId=`). Real playback through the proxy 3/3 before and after.
Behaviour changes to know: mock checkout closes in production unless `ALLOW_MOCK_BILLING=true` (owner's call); `/api/health` returns 503 when the catalog is empty or older than 2x TTL (user counts admin-only); a taken-down stream answers 410 at the proxy; health verdicts older than 12h count as unknown; proxied URLs carry `Cross-Origin-Resource-Policy: same-origin`.
Open for OPS: `.env.example` (drop ACCESS_PASSWORD, add ALLOW_MOCK_BILLING, ALLOW_PRIVATE_SOURCES scope), DEPLOY.md Stripe events + 410, `scripts/epg/grab.sh` atomic write, nginx document headers (X-Frame-Options DENY, CSP frame-ancestors, nosniff, HSTS) -- prod nginx edit needs the owner's explicit OK.

### Lot W0 -- design foundation (alone, first)
- [x] Tokens Lunaire in index.css + tailwind mapping, IBM Plex Sans/Mono, focus ring (bone white + halo + scale), ui primitives (button primary/secondary/discreet, pill, empty state with action, toast), 12px floor, reduced motion, one primary action rule. Exact spec: see Design spec section below.

#### Review (Lot 0, 08/10)
typecheck + build green; tokens 51/51 Lunaire + 24/24 Doux equal to Sentinel charte.css (`node test/verify-design.mjs --tokens`); 0 off-origin font/script requests (66 before); focus faults 139 -> 2; contrast faults 418 -> 84; sub-12px nodes 8334 -> 4751 (rest is page-level, lots A-D); legacy settings migrate to Lunaire. i18n fragments `web/src/lib/i18n/{home,shell,pages,logic}.ts`, primitives in `ui.tsx`, `lib/device.ts` (isTV).

### Lots A-D -- pages + web logic (parallel, disjoint files): see design spec sections 5 + 7
### Lot W-logic -- web correctness
- [x] sw.js: cache-first only for hashed /assets with res.ok and non-HTML; navigation branch only for request.mode==='navigate'; never cache errors. App: vite:preloadError reload-once + ErrorBoundary.
- [x] Stores: guarded localStorage everywhere; persist only stable channel fields (no proxyUrl); `freshChannel()` re-resolves via the frozen `/catalog/channel/:id` before play / mosaic; favorites merge (server + local) instead of overwrite; logout clears per-account state; cross-tab user refresh; /api/config retried.
- [x] HlsVideo.tsx (critical, plan): on fatal 403 in proxy mode refetch the channel once and reload; fallback to proxy only for network/manifest errors, never codec errors or after direct playback started; blocked unmuted autoplay -> retry muted, not escalation; stall recovery does not jump to buffer end on VOD; native path only if canPlayType HLS.
- [x] TV: Back key (Escape, Backspace, 4, 10009, 461) closes the top overlay; overlays in history; focus taken, trapped and restored; Player arrows do not hijack menus; ChannelDetail focuses Watch; `?play=1` autostart (additive, tell Sentinel).
- [x] i18n: browser-language detection (EN first), every hardcoded FR string moved to i18n (EN/FR/RU), Intl locale follows the UI language.

### Lot TV-APK -- Android TV that works without Chrome
- [ ] `android/` WebView shell project in the repo (same package `co.soclose.neowatch.twa`, same signing key from `~/Documents/VsCodeN30/neowatch-signing`, never committed), Leanback launcher + banner, D-pad, autoplay allowed, Back = history back. Build locally; DO NOT publish to /app.apk until the owner says so and Sentinel updates `androidtv.py` (NAVIGATEURS_DE_TWA).

### Lot OPS -- last
- [x] Deps: compression 1.8.2, express 4.22.3 (body-parser 1.20.8, qs 6.16.0), proxy-addr 2.0.8, undici 6.29.0 (major 6: VPS Node 20), react-router-dom 6.30.6; `playwright` ~1.63.0 declared as a root devDependency; `.nvmrc` 20.20.2, engines >=20.19. `scripts/deploy.sh` ships the lockfile + `npm ci --omit=dev -w server`, protect filters (`P`) instead of excludes, post-deploy health + catalog + frozen routes, one-level rollback + `--rollback`, `--apk FILE`.
- [x] Structure: `scripts/` (deploy.sh, start.mjs, epg/), `test/` (run.mjs, contract, integration, proxy, account, catalog, session, e2e-smoke, verify-design), `docs/` (TESTS.md, android-tv.md legacy); root `npm test` / `npm start` (cross-platform) / `npm run verify:design` / `npm run test:e2e`; CI: `permissions: contents: read`, `.nvmrc`, undici-6 guard, typecheck, build, `--keys`, `npm test`, `npm audit --omit=dev --audit-level=high`, em dash guard. `tasks/purge-git-secret.sh` deleted.
- [x] Docker: multi-stage (build / prod deps / runtime), `USER node`, state dirs chowned before the volumes, HEALTHCHECK on /api/health; .dockerignore excludes android/, keystores, apk/aab, test/, docs/, tasks/; compose fails fast without `JWT_SECRET` and reads `.env` when present (`docker compose config` validated; images not built: Docker daemon off).
- [x] Docs: NEO_CONNECTOR (frozen contract table + consumers, additive fields, health 503 rule, 410, Android shell), CLAUDE.md 1/3/6/7/8, README (EN, new screenshots), DEPLOY (deploy/rollback, Stripe events, ALLOW_MOCK_BILLING, nginx document headers, Android publish gated), .env.example, docs/TESTS.md, SECURITY, CONTRIBUTING, lessons.md; `scripts/epg/grab.sh` + `curate-fr.sh` atomic writes; em dashes: 0 in tracked files.

#### Review (OPS, 08/10)
`npm audit --omit=dev`: 1 critical + 2 high + 5 moderate -> 2 moderate (react-router < 7 only: fix needs the v7 major, not taken; one is SSR-only (we are a client-only SPA), the other needs a user-controlled `<Link to>`/`navigate()` target (ours are app routes built in code)). `npm test`: contract 34, integration 66, proxy 70, account 83, catalog 45, session 83 = 381 checks green, seeded and cold (`NW_TEST_SEED=0`: catalog built from iptv-org, 200 real probes). Offline with no cache: clean SKIP (exit 0; `NW_TEST_STRICT=1` -> 1). e2e smoke 15/15 on a throwaway server (rewritten on the verifier contract, copy-agnostic). `scripts/deploy.sh` rehearsed end to end against a fake host (old layout with VPS-local lock + nested node_modules -> new layout, `--apk`, then `--rollback` back to the old layout; `.data`, `.env`, `epg.xml.gz`, acme kept, stale files deleted). NOT run against the VPS.
Needs the owner: the nginx document headers (DEPLOY.md snippet), the deploy itself, the APK publish.

#### Final review (08/10, whole branch vs main + working tree)
Green: typecheck, build, `npm test` (6 suites, 381 checks), `--keys` (557), contract 34/34 on a throwaway server, e2e smoke 15/15, verifier 0 faults outside radio logo hosts, TV funnel at 960x540 (land -> OK plays, Back closes + restores focus, Back on a `/chaine/<id>` deep link goes Home). Fixed: Premium promo strip promised "no ads, bigger multi-view, your playlists" (not Premium features) -> the real ones, and hidden while `billing.checkout` is false; footer "Import a playlist" (opened Pricing, no such user feature) removed; off-air pill contrast (3.35:1 -> ink-2); TV focus lost on a same-page view change (category tile -> grid, Back -> Home); Android shell Back now calls `window.__nwBack()` first (a widget deep link went out of the app instead of Home; compiled, not run on a device); stale `tasks/verify-design.mjs` comments; CLAUDE.md sw.js line.

### Deploy (owner go-ahead required)
- [x] `bash scripts/deploy.sh` after all lots are green; tell sentinelhouse-c3 when live.

## Review (28/12/2026 -- known channels, on air now, stability) -- DEPLOYED

- [x] 52a7c75 deployed (favorites merged between devices, guide sources, guide texts); e2e on production 15/15.
- [x] abcfaf1 deployed (a poker "Grand Prix" is poker, SailGP is sailing); e2e on production 15/15.
- [x] 261bac8 deployed ("News & Information" is news only on a news channel); e2e on production 15/15. Girotiere projector read: logos, sports, news and BFM TV fine.
- [x] Home: the channels people know first, one entry per name.
- [x] Guide: channels with a guide 201 -> 997; on air now / coming up by theme and by sport; trends name their source.
- [x] Web: "on air now" on Home and on each theme, one button per sport.
- [x] 19 defects from two audits, each with a test (`resilience` 9/9 vs 1/9 before, `web-behaviour` 18/18 vs 2/18 before).
- [x] Proof: 13 server suites, e2e 15/15, design measured on desktop / phone / TV (the only flag was the subtitles of a
      stream, now excluded by `verify-design.mjs`).
- [x] Deployed 28/12/2026 (0d33372, owner go-ahead); guide collected: 857 channels, 41 398 programmes; the Sentinel TV app
      is on both houses (6afea81d). The collector was too heavy for the VPS and now streams the two big files (c410117).
- [x] Deployed 28/12/2026 03:19Z (c4e1455): adult titles kept out of the recommended rows (`isAdultTitle`).

## In progress (28/12/2026, owner: "enchaine tout le reste")

- [x] Deploy the adult-title filter (c4e1455).
- [x] `POST /api/auth/signout-everywhere` (critical file `auth.js`): password confirmed like the account deletion, same order as the
      password change (check, `revokeTokens`, `sign`, `save`, `handToken`), rate limited. Button in the Account panel. Tests in `session`.
- [x] Web logo plates: same rule as the TV app (dark blue inks get the light plate, a logo with its own rectangle extends its colour).
- [x] Boot order: the saved health verdicts are read before the server listens (a dead channel turned green after a restart),
      and the first health pass waits for the custom lists (found by a test that failed one time in three).
- [x] Nightly guide collection watched (28/12, 04:12 to 04:41 UTC): 838 channels, 39 736 programmes, every wide site answered, lowest free memory 447 MB, service never restarted.
- [x] Guide sources: france.tv dropped (its API answers 404; every channel but LCP comes from another site), the dead
      `Flash` file of i.mjh.nz no longer uses the cap, parliament channels are picked (LCP): 11 more channels asked.
- [x] Deployed 28/12/2026 04:25Z (8434f0d, owner go-ahead); e2e on production 15/15.
- [x] `main` = what is live.

## Backlog / Next

- [x] Native PNG icons (192/512/maskable) for best iOS "Add to Home Screen" (tracked in web/public).
- [x] Android TV: WebView shell in `android/` (replaces the TWA, which showed nothing on TCL). Publish pending the owner. Tizen/webOS packaging still open.
- [ ] Wire Stripe (keys pending) + real AdSense (client id pending).
- [ ] Per-user custom sources + client-side `collections` prefs (server field exists).
- [x] (`test/parsers-test.mjs`) Unit tests for the pure parsers (parseM3U, parseXmltv, parseDurationMs, isPrivateIp) and the manifest rewrite, to complement `npm test`.
- [ ] Neo service token (BIZ-13): read-only `/api/neo/stats` + blocklist write behind `NEO_SERVICE_TOKEN` (server change).
- [x] (28/12/2026) **"Sign out everywhere" button** (bump tokenVersion, hand a fresh token to this device) in the Account panel. Priority since v1.7: it is the only user-side way to kill a stolen token that keeps being used (sliding sessions removed the 30-day hard stop).
- [ ] Optional absolute session cap (origin `iat` carried over on renewal, e.g. 1 year) -- owner's call.
- [x] (28/12/2026) Favorites on several devices: rebuilt on a new device (already there), and now merged against the last exchange
      (`web/src/lib/favSync.ts`): a removal no longer comes back, two devices adding at once both keep theirs.

## Done (v1.7 -- sliding sessions: TVs and devices stay signed in)

Owner request (06/10): sessions expired every 30 days (JWT_TTL), signing TVs out. Spec written first, tests first (11 red), then code.

- [x] Server: `authenticate` renews a VALID token older than `JWT_RENEW_AFTER` (default: half of the token's own lifetime) -> fresh token in the `X-Renewed-Token` response header (+ `token` field on `GET /auth/me`, the call every app start makes). Never for an expired/invalid token, a deleted or disabled user, or a stale tokenVersion; role re-read from the store; one renewal per threshold (new iat); the token never reaches a log line.
- [x] Revocation (did not exist): `tokenVersion` per user, claim `tv` in the JWT. Bumped on self password change (response hands this device a fresh token), admin password reset and admin disable. Legacy tokens/users (no field) == 0, so nothing is signed out at deploy.
- [x] Web: `api.ts` swaps the renewed token on any response (localStorage -> other tabs); `Account.tsx` keeps the fresh token after a password change. Zero change in the auth store.
- [x] CORS exposes `X-Renewed-Token`; `DATA_DIR`/`CACHE_DIR` env overrides (throwaway test servers); `JWT_RENEW_AFTER` validated at boot.
- [x] `test/session-test.mjs` (60 checks, run with `JWT_TTL=8s JWT_RENEW_AFTER=3s`): active client survives > 2 x TTL, silent client expires, disabled/deleted/garbage never renewed, demoted admin gets `role:user`, password change revokes the other device, TV pairing token slides too, no token in the server log.
- [x] Security review fixes: (1) BLOCKING -- the browser HTTP cache could replay a stored `X-Renewed-Token` (same ETag on `/api/config` for everyone, 304 merges stored headers) and switch the next user of a shared browser/TV into the previous account: every token-carrying response now goes through `handToken()` = `Cache-Control: no-store` + request validators dropped (full 200, never 304); `api.ts` additionally refuses a handed token for another `sub` or with an older `iat`. (2) `PUT /auth/password` put a pre-revocation token in the header: header == body now. (3) Admin resetting their own password via the admin panel keeps the device signed in. (4) `JWT_RENEW_AFTER=0` / `>= JWT_TTL` warn at boot.

### Review (v1.7)
Integration suite 66/66, session suite 60/60, browser proofs (built app, Playwright): renewal 8/8 + cache-replay 6/6, adversarial suite 39/39, typecheck + build green. A TV that opens the app at least once per half-TTL (15 days with `JWT_TTL=30d`) stays signed in indefinitely; an unused device still expires at the TTL. Known, accepted trade-off (written in SPEC/DEPLOY/CLAUDE.md): an old token stays valid until its own `exp` after being renewed and can be renewed again, so a stolen token used at least once per threshold lives until `tokenVersion` is bumped -- hence "sign out everywhere" moved up the backlog. Out of scope, said explicitly: no separate refresh token, no absolute session cap.

## Done (v1.3 -- ultracode audit hardening + completeness)

Driven by a 72-agent adversarial audit (52 confirmed issues). All 5 HIGH + key MED fixed; integration suite at 44/44.

- [x] SECURITY: SSRF `safeFetch` (manual per-hop revalidation + undici DNS-pinned agent, defeats redirect-bypass + DNS-rebinding) applied to proxy/health/sources/epg; signed (HMAC+TTL) proxy URLs replace the JWT-in-`?t=` (no credential in query, no open relay, paywall enforced at vend); random JWT secret if unset + explicit-secret boot guard for prod; trust-proxy hardening; decompression-bomb + streaming size caps; generic proxy errors; Referrer-Policy no-referrer.
- [x] CORRECTNESS: proxy reader cleanup on disconnect; multi/single mutual exclusion; forcedProxy reset per channel; admin error surfacing; cross-tab token sync; custom-source NSFW filter + URL dedup; EPG default-tz.
- [x] PERF (scale): DNS verdict cache, undici keep-alive pooling, 1.5s manifest micro-cache.
- [x] FEATURES: arrow-key/D-pad grid navigation; locked-channel guard (no fav/multi/play of premium); HlsVideo auto-reconnect on network return; Account modal (plan/expiry, cancel premium, self password change) + `PUT /api/auth/password`; Escape-to-close on all modals.

## Done (v1.4 -- bug-hunt v2 + playability/coverage)

Second 46-agent adversarial bug-hunt on the post-refactor code (27 confirmed). Coverage audited: iptv-org lists 39,927 channels but only 15,944 have a stream; we ingest ~all of them (drop only closed/NSFW) -- the ~30k "missing" channels simply have no public feed.

- [x] PLAYABILITY (the "channels that don't work" fix): (H2) route extension-less / .php / path-marker HLS to hls.js (was failing in Chrome/Firefox via native playback) -- broadened `classifyKind` + client uses hls.js for any non-progressive source; (alternates) **auto-fallback to a channel's other feeds** when the primary dies (1,909 channels, 3,999 alternate feeds); skip unplayable DASH (~247) instead of vending broken cards.
- [x] (H1) SSRF `safeFetch` socket leak: drain/cancel each redirect-hop body (was exhausting the undici pool and stalling all playback at scale).
- [x] Player resilience: stall recovery no longer tears down a healthy playing stream; online-reconnect only fires when errored; native-path teardown clears src/onerror.
- [x] Server: custom items compose even if base build failed; proxy manifest-detection case-insensitive; proxy drain-listener leak fixed; signed-URL TTL 6h->2h (bounds post-cancel premium window).
- [x] Client: prefs roll back on 402.

## Done (v1.5 -- background health sweep)

- [x] Server health store now persists to disk + exposes getHealth/isOnline; a gentle, opt-in background sweep (HEALTH_SWEEP=true, or admin "Tester les chaînes" button) probes channels in bounded batches and refreshes on an interval.
- [x] Catalog projects an `online` field per channel and sorts **confirmed-online first**; `hideOffline` query param drops server-confirmed-dead channels catalog-wide (wired to the "En ligne uniquement" toggle).
- [x] Web seeds LIVE/OFFLINE badges instantly from the server `online` field (no per-card probe needed for swept channels).
- [x] Admin: trigger a sweep + see online/offline stats.

## Done (v1.6 -- Netflix/Molotov homepage + QR install + live deploy)

- [x] LIVE on **https://neowatch.soclose.co** (helper VPS, systemd, nginx, TLS) -- see [DEPLOY.md](../DEPLOY.md).
- [x] Welcoming discover **Home** (`Home.tsx`): kie.ai-generated hero (`web/public/hero.jpg`, 272K) + rotating featured spotlight, colourful category tiles, and horizontal **rails** (`Rail.tsx`) per category -- server `GET /api/catalog/home` returns curated, online-first, premium-aware rails + featured. Favorites + Reprendre (recents) rails client-side. The **sidebar stays on desktop** for power users; any filter/search/category switches to the full grid.
- [x] **QR quick-install** panel (`Install.tsx`): QR code (qrcode) of the site + step-by-step for phone/tablet (Add to Home Screen), Android/Smart TV (browser + D-pad), and desktop (install button). Opened from the TopBar.
- [x] Channels auto-ranked: confirmed-online first (deep health), then custom/logo/known; home rails surface the best per category.

## Known residual (low / roadmap)
- Premium self-renewal: a cancelled user keeping a tab open can stream up to ~2h (signed-URL TTL). Full fix = per-request premium re-check via short-lived stream token.
- `.php` streams labelled `kind:other` server-side (cosmetic) but still played via hls.js client-side.

## Review (v1.3)

The app is feature-complete for v1 and hardened: 15,883 channels, free/premium tiers with a real (signed-URL) paywall, M3U import, EPG, multi-screen, PWA, admin + account management, TV/responsive. 44/44 integration tests pass; build + typecheck clean. Remaining items are roadmap (native packaging, Stripe/AdSense keys, unit-test infra).

## Done (v1.1 -- import + hardening + responsive)

- [x] Custom M3U/M3U8 import (URL or pasted text), parsed + merged into the catalog,
      admin-managed, searchable/filterable/playable like every other channel.
- [x] Rate limiting on auth (brute force), health-check, and proxy.
- [x] Code-split hls.js + Player/MultiView/Admin -> initial bundle ~68 kB gzip (was ~234 kB).
- [x] Responsive everywhere: phone/tablet/desktop + 2xl columns for 4K/TV; touch-visible card
      actions; wrapping player bar; visible focus ring on ALL controls (TV/D-pad); PWA safe-areas.
- [x] Player volume quick actions: mute + volume slider + play/pause, keyboard (m / arrows / space),
      native-control sync.
- [x] Second audit pass: SSRF guard on M3U import (+ private-host opt-out), playlist size cap,
      comma-safe M3U name parsing, trust-proxy for real client IP, catalog merge race safeguard.

## Done (v1 -- initial build)

- [x] Monorepo scaffold (workspaces: server + web).
- [x] Server: iptv-org catalog fetch + disk cache + normalization + facets.
- [x] Server: HLS/segment proxy (CORS/geo + custom UA/Referrer, manifest rewrite).
- [x] Server: stream health checks (LIVE / OFFLINE badges) with TTL cache.
- [x] Server: JWT + bcrypt auth, admin/user roles, admin user-management API, content gate.
- [x] Web: HLS player (hls.js tuned) + YouTube embed + direct/proxy fallback.
- [x] Web: channel grid (infinite scroll, lazy logos, density), search + all filters.
- [x] Web: multi-screen mosaic (1-9 tiles, single active audio).
- [x] Web: favorites, recents, themes/accent, settings, login/register, admin dashboard.
- [x] PWA: manifest + service worker (installable, offline shell).
- [x] Security/audit pass: SSRF guard on proxy + health (block private/metadata IPs),
      atomic+serialized user store writes, deterministic channel ids (stable favorites/deep-links),
      request-generation guard against out-of-order pages, JWT-secret boot check, CORS locked to
      same-origin by default, last-admin lock-out guard, HLS proxy-fallback deferred + stall watchdog.

## Review (v1)

Initial build delivered a working, installable, self-hostable live-TV app over the public
iptv-org catalog with admin/user separation and a multi-screen mode. See README for run steps.
Open items above are roadmap, not blockers.

## Review (v2.0 complete, 09/10/2026) -- LIVE @ 4fe6ed3

- Two audit rounds (8 + 5 dimensions, each finding adversarially verified), all confirmed findings fixed or documented; `npm test` = 8 suites (~465 checks) gating every deploy.
- Live validation after the last deploy: e2e 15/15, real playback 7-8/8 (third-party streams flap), TV funnel (land -> OK plays, Back closes + restores focus, deep link Back -> Home, `__nwBack`) all pass, verify-design 63 runs (7 pages x desktop/phone/TV x EN/FR/RU) 0 faults once the verifier waits for cards on a cold host.
- Published: Android shell 2.1.2 / vc6 at `/app.apk` (signature + assetlinks fingerprint verified, sha256 8dd0da13...), `ANDROID_APK=/app.apk` in prod, `tv.html` links it. nginx document headers live (X-Frame-Options DENY, frame-ancestors 'none', nosniff, Referrer-Policy, HSTS).
- Identity: SoClose rose thread (fleet rule), status palette = Sentinel House.
- Owner-only, still open: a real TCL test of 2.1.2 (Sentinel House keeps its no-app fallback until then); which SoClose entity publishes NEOWATCH (+ SIRET) for the legal notice.

## Fold audit 30/10/2026 -- cold open of the Android app (branch `fix/fold-audit-splash-home-cache`)

Finding (audit of the SoClose apps on the Fold, `co.soclose.neowatch.twa`): a cold start shows a dark
screen with nothing on it until the site's first paint, and `/api/catalog/home` took ~3.8 s from the
phone. Measured again from the curator Mac (far from the helper VPS): `/api/health` alone 1.2 s,
home 50.8 kB gzipped (273 kB raw), TTFB 1.3 to 1.9 s, total ~2.5 s; from the hub the same route
answers in 0.1 s. So the server is fast; the cost is the round trip, paid in full before any pixel.

- [x] Shell 2.1.4 (vc 8): a splash (ink, icon, wordmark, mint line) from the first frame until the
      page's first paint (`onPageCommitVisible`), the offline page or 8 s; Android 12+ system splash
      in the same ink + icon (`values-v31/themes.xml`). Guard: `check_widgets.py` shell test.
- [x] Web: `lib/homeCache.ts` + `Home.tsx` paint the last home copy (per language + tier, nothing
      signed, 12 h max) on the first render while the fresh payload is fetched; a copy-only screen
      keeps the first-load retry/online logic. Suite `homecache` (33 checks, incl. the Home.tsx wiring) in `npm test`.
- [ ] Owner: build + publish the APK (`android/README.md` Publish), deploy the web
      (`scripts/deploy.sh`), then a cold start on the Fold: splash, then rows at once.

### Review
Code only, nothing deployed. Server untouched (its `private, no-cache` + ETag stays: the home
payload is per tier and carries 2 h signed links, so a shared or long browser TTL was not the
right tool; the copy lives where the app controls it and `freshChannel()` re-signs before play).

## Streaming UI 19/12/2026 -- design, responsiveness, connectivity (branch `design/streaming-ui`)

Owner (FR, translated): "improve the design and responsiveness of the NeoWatch app, take inspiration
from Netflix, keep upgrading structure, design and connectivity". Read: the PATTERNS of a streaming
app, in NEOWATCH's own identity (BrandMark rose point + wordmark, IBM Plex, Lunaire/Doux palette).
Nothing of Netflix's name, logo, red, type or exact layouts. Base: `9054de1` (home copy on cold open).

Spec (rules kept: one `.btn-primary` per screen, one card = one button with no inner control,
bone focus ring, 12 px floor, sentences <= 12 words, EN/FR/RU for every string, transform/opacity
animations only, content never overflows its card, first row inside the first screen):

### Lot D1 -- shell
- [x] Top bar: on Home it lies over the hero, transparent (a dark top scrim) at the top of the page,
      solid + hairline once the page scrolls (scroll of `<main>`, read with one capture listener).
      Over the art the bar wears the Lunaire inks in both styles (`.sur-image` token block), so Doux
      stays readable on the dark hero. Every other page keeps the solid bar in the flow.
- [x] Home: the Premium/install strip moves below the first rows (a banner row) instead of pushing
      the hero down; other pages keep it under the bar.
- [x] Footer: the BrandMark (rose point) instead of a red dot (red = live/alert only).
- [x] Offline: one strip under the bar on every page while the device is offline ("saved channels
      stay available"), a toast when the network comes back.

### Lot D2 -- hero + details sheet
- [x] Hero runs under the bar (its height grows by the bar, so the first row does not move down),
      the channel's own logo plate above the title on the art, EPG progress when the programme is
      known, actions: Watch now (primary), More info (secondary), Surprise me (quiet).
- [x] Details sheet (`DetailsSheet.tsx`, a uiStore layer: history entry, Back closes, focus trapped
      and restored): art or logo, LIVE pill, category overline, name, meta, now/next + progress,
      Watch (the dialog's one primary), My list, Multi-view, Channel page, "More like this" (same
      category, 8 cards). Long programme text behind "More" (line clamp + toggle).
- [x] Opening it from a card without an inner control: right click / long press (contextmenu), the
      `i` key, the remote Info key (457 / "Info"), and on a fine pointer an info glyph on the card
      (a span, mouse only, aria-hidden: keyboard and remote keep `i` / Info).

### Lot D3 -- rows + cards
- [x] Edge paddles on rows (fine pointer only, shown on row hover, hidden at each end, aria-hidden
      + tabindex -1: arrows stay the keyboard path), replacing the header chevrons.
- [x] Card quick info on hover/focus, inside the 16:9 plate (no clipping by the track): play glyph,
      programme now + progress, or country/language/quality. A thin progress line under the plate
      when the programme on air is known.
- [x] Skeletons: a shimmer (transform only, off under reduced motion), same box sizes as the cards.

### Lot D4 -- connectivity (client only, additive)
- [x] `api.get`: a 20 s timeout (AbortController) so a stalled network ends in the retry path
      instead of an endless skeleton; error status 0 = network.
- [x] Home: rows shown from the stored copy or an older payload while a refresh fails -> a quiet
      notice "Showing the last saved list." + Try again; back online -> refetch at once.
- [x] Prefetch on idle (not on Save-Data / 2g): the player chunk (hls.js) once Home has rows, so the
      first Watch does not wait for 160 kB gzip; logos stay `loading="lazy"` with fixed boxes.
- Untouched: `HlsVideo.tsx` (the fallback chain), the server, the frozen contract. No muted live
  preview in the hero: it would pull hls.js + a live stream into every Home open (bandwidth on the
  shared host, TV SoCs) -- the poster (category art + logo plate) stays.

### Gates
- [x] typecheck, build, `npm test`, `--keys`, verify-design home/grid/detail x desktop/phone/tv/tv1080
      with `--measure` (+ FR/RU on home), screenshots read.

### Review (19/12, branch `design/streaming-ui`, not deployed)
- Gates: typecheck + build green (main bundle 377.4 -> 387.2 kB, gzip 119.6 -> 122.3 kB;
  DetailsSheet lazy 7.3 kB / 3.1 kB gzip); `npm test` ALL SUITES PASSED (520 passed, 1 skipped:
  contract 39, integration 66, proxy 70, img 57, account 83, catalog 45, hardening 39, session 88,
  homecache 33); `--keys` 575 keys, 0 incomplete, 0 unknown; e2e smoke 15/15 on a throwaway server.
- verify-design `--measure`, 0 faults: 44 runs (11 pages x desktop/phone/tv/tv1080, EN), 24 runs
  (home + grid x 3 formats x FR/RU x Lunaire/Doux), 24 final runs after the last bar change, 9 runs
  (multi/films/radios). The only noise was 429s from the logo relay's per-IP limit (600/min) when
  the verifier loads 20+ pages a minute; a re-run on a fresh server is clean.
- First row top (CSS px): desktop 566 -> 511, phone 624 -> 570, TV 423 -> 377, TV 1080 820 -> 746.
- Gestures identical to the base build: land -> play 1, search -> play 4, TV Back restores focus,
  TV sign-in QR first. Details sheet -> Watch -> player -> Escape: focus back on the launching card
  (desktop + TV); browser Back closes the sheet and stays on Home; the info glyph never plays.
- Doux fix found by the verifier: on the art the ring keeps its light trait and the halo is the
  page ink (`:root[data-theme="doux"] .sur-image`), and the bar's own background is the scrim.
- Left out on purpose: a muted live preview in the hero (hls.js + a live stream on every Home
  open: host bandwidth, TV SoCs, and it would touch HlsVideo.tsx); auto-rotating hero (spec 2.2:
  the channel you read is the channel Watch plays); `content-visibility` on rows (spatialNav reads
  card rects); the transparent bar on TV (the hero collapse is measured against a bar above the page).
- Owner: review, then deploy (`scripts/deploy.sh`) after merging; the branch carries `9054de1` +
  `110d1da` (Fold audit, not yet on origin/main).

## Search audit 27/12/2026 (branch `feat/search-engine-v3`)

- [x] Search engine `server/src/search.js` (spacing, accents, Cyrillic, other names, country / language / category in 3 languages, filler words, typos, ranking); radios and guide on the same rules.
- [x] Web: superseded requests and stream checks aborted (results 3.8 s -> under 0.2 s while typing), a new search leaves the open category, "Search all channels" on an empty filtered search, "Close to" title, no late URL echo over the words typed.
- [x] Search box usable at every width (Dock under 1100 px, brand and sign-in give way on a phone, status gives way on TV).
- [x] Logo relay limit 600 -> 1500 per minute (typing a few searches ran out of logos).
- [x] Dependencies: 15 advisories -> 0 (React Router 7, hls.js 1.7, vite 6.4.6, undici 6.29.2).
- [x] Tests: new `search` suite (74), every suite green, e2e 15/15, design 0 faults (36 pages).
- [x] Merged with the streaming UI of `main` (`d7dcaa1`, live since 19/12): every suite, e2e and typing test run again on the merge.
- [x] Deployed 28/12/2026 @ `e453ce3` from senti4 (`NEOWATCH_HOST`/`NEOWATCH_SSH`, the owner's key). Checked live: france24, bfmtv, eurnews, canal plus, первый канал. Sentinel House needs no change: it relays our search. Optional there: send `lang=fr`.

### Review
Checked with Sentinel House's own `rechercher_neowatch()` against prod and this branch: 10 queries of 10 fixed.

### Projector tour, 29/12/2026 00:49-00:58 (Girotiere)
- [x] Seen on screen: Home rows, Search by remote, Sports, Categories, Music, BFM TV sheet; Bloomberg TV, Golf Channel and Red Bull TV play with a picture; BACK from the player returns to the same card.
- [x] Fixed here: a live title no longer repeats "(LIVE)" (`dropLiveLabel`), "Football America!" is American football. All server suites pass (onair 109). Deployed 29/12 04:44Z.
- [ ] Sent to the Sentinel House session: BACK closes the app from a category, the sheet and Home; the UK put first in a French house; two logos with black ink.
- [ ] Not seen: My channels and News tabs on this tour, following a channel, voice, sound by ear, the neosamui house.

### Shared app standard, phase 1: closed Fold 360 x 840 (29/12/2026)
- [x] Captures of 12 pages and 27 popups / states (normal, empty, error, long, keyboard, offline, 280 px), no page overflow, no fault in `verify-design` (formats `fold`, `foldopen` added).
- [x] Dock = four doors + Menu; popups = bottom sheets; filters = one sliding row; Premium strip and duplicate footer links off phones; guide titles stay in sight; dark logos readable in the guide; no "0 channels" on an error; the dock leaves room to the keyboard.
- [x] web-behaviour 33/33 (new `phone`), e2e 15/15. Deployed 29/12/2026 04:44Z (f153f88, app code = b0e3db1, owner go-ahead); e2e on production 15/15, live files identical to the build.
- [x] Text x 1.3 at 360 and 280 px: no overflow; the empty hero grows with its text, doors stay on one line. (The Android shell pins textZoom to 100 and the app has no text-size setting: nothing enlarges it today.)
- [x] SoClose sign-in: plan in `docs/soclose-id-plan.md`. Blocker: helper-vps cannot reach id.soclose.co.
- [ ] Later: open Fold side rail (phase 2), real device check after the deploy. Icon: kept.
- [x] Safety net (owner go-ahead 29/12): accounts encrypted every night on the server, fetched to senti4 and reopened (`scripts/backup/README.md`). First copy: 120 accounts, restored in a temp folder; broken, old and unreadable copies are refused.
- [x] Guide of 29/12: 852 channels, 43 388 programmes, no source failed; 779 catalogue channels have a guide (730 before).
- [ ] Node 20 and Ubuntu 20.04 on helper-vps are past end of life.

### Closed Fold, after the real device check (29/12/2026, branch `fix/fold-1229-suite`)
Seen on the owner's Fold (360 x 840), fixed for phones only (the computer and the TV do not change):
- [x] Grey scroll bar and its 10 px band on every page: the "quiet scrollbars" rule made Android draw a classic bar. On a touch screen (`pointer: coarse`, not TV) no bar, no band.
- [x] Hero: Watch now / More info / Surprise me on one line at 360 and 280 px, text x 1 and x 1.3 (measured: More info becomes a round icon when the words do not fit, then tighter buttons).
- [x] Home: less empty space (hero 10 px foot, first row 16 px under it, rows keep the 26 px of the standard; the hover-only "next" line no longer keeps 20 px under each card on a phone).
- [x] Guide: the header opened with no time (one mark per hour = 300 px, a phone shows about 200). Phones get a mark every half hour and the one under the left edge stays in sight. The now line runs behind the programme text.
- [x] "checked 3 h ago" under the hero: wanted and exact. It is the time of the last stream check (the 6 h sweep; a verdict older than 12 h reads as unknown). Production, 29/12 08:35: `/api/catalog/home` and `/api/catalog/channel/:id` gave the same `checkedAt` for the six featured channels (3.2 to 3.6 h).
- [x] Tests: `web-behaviour` has a new `fold` case (a browser that keeps its scroll bars, 360 and 280 px, text x 1 and x 1.3).
- [x] `scripts/deploy-web.sh`: web-only release (no restart, nothing built or removed on the VPS, refuses when the live page is not the expected one, puts the saved release back by itself on a red check).
- [ ] Next lot (open Fold, 752 px): side rail from 600 px instead of the stretched dock, the 760 px threshold, radios in two columns.
