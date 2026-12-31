# NEOWATCH for Android TV -- WebView shell (v2.1.4)

A minimal native Android app that shows `https://neowatch.soclose.co` full-screen in the
device's **system WebView**. One Activity (`LauncherActivity.java`), zero third-party
dependencies, a ~250 kB APK. Since v2.1.0 it also carries three **phone home-screen widgets**
(see "Home-screen widgets" below); nothing changes on a TV.

- Package: **`co.soclose.neowatch.twa`** (FROZEN: Sentinel House launches the app by this
  package, and `web/public/.well-known/assetlinks.json` is bound to it). The `.twa` suffix is
  historical; the app is no longer a TWA.
- versionCode **8**, versionName **2.1.4** (2.1.3 was versionCode 7, 2.1.2 was 6, 2.1.1 was 5, 2.1.0 was 4, 2.0.0 was 3), minSdk 23, targetSdk 36, compileSdk 36 (34 / 35 until 31/12/2026; version 8 was in the code since 30/10/2026 but never built nor shipped, so the number is kept).
- Signed with the **existing** NEOWATCH key (alias `my-key-alias`, SHA-256
  `C8:6E:CD:...:F2:61`), so it installs over v1/v2 and the verified deep links keep working.

## Why not a TWA any more

v1/v2 were Bubblewrap Trusted Web Activities. A TWA does not render anything itself: it asks
Chrome (or another Custom Tabs browser) to show the site. **TCL Google TVs ship no Chrome**,
so the TWA fell back to Custom Tabs / `com.tcl.browser` and showed nothing (measured on the
two TCL sets on 04/10/2026). The TCL **system WebView** (v153) does play HLS (native + MSE),
so the app now hosts the site in its own WebView. Same package, same key, same deep links.

## What the shell does

| Area | Behaviour |
|---|---|
| Start URL | `https://neowatch.soclose.co/` |
| Deep links | `VIEW https://neowatch.soclose.co/*` (`autoVerify`, verified by the existing assetlinks.json) opens that page, e.g. `/chaine/<id>`. `singleTask`: a deep link while running reuses the same WebView. `http://` on our host is upgraded to https. The check is on the whole raw authority (exactly our host: no user info, no port) and the shell loads a URL rebuilt from the checked parts, never the raw string: an unpatched `android.net.Uri` (API 23 to 26) reads the host of `https://evil.example\@neowatch.soclose.co/` as ours while Chromium loads evil.example (the activity is exported, so any installed app can send that intent). The same check applies to the URL restored after a recreation. |
| Host allowlist | Only `https://neowatch.soclose.co` loads in the main frame. Any other host / scheme is handed to the system with `ACTION_VIEW` (`intent:` URIs are sanitized: no component, no selector, BROWSABLE). If nothing resolves, a toast and we stay put. Sub-frames (YouTube embeds) are not filtered. |
| Launcher | `MAIN` + `LAUNCHER` + `LEANBACK_LAUNCHER`; 320x180 banner; leanback + touchscreen `required=false` (still installs on phones). Activity class name kept as `co.soclose.neowatch.twa.LauncherActivity` (same as the TWA) so pinned entries and `am start -n` still resolve. |
| WebView | JS, DOM storage, database, autoplay (`mediaPlaybackRequiresUserGesture=false`), mixed content NEVER_ALLOW, no file/content access, Safe Browsing on, third-party cookies on (YouTube embeds), text zoom pinned to 100%, hardware accelerated. |
| User agent | default WebView UA + `" NeoWatchTV/2.0"`: the web app can detect the shell with `/NeoWatchTV\//.test(navigator.userAgent)`. |
| TV mode | On a TV (`UI_MODE_TYPE_TELEVISION` or the leanback feature), every page of ours gets `localStorage nw.tv = "1"` at page start (2.1.1). That is the web app's TV switch (`web/src/lib/device.ts`): 10-foot layout, focus ring, D-pad autofocus on "Watch now". The TV WebView user agent does not say "TV", so before 2.1.1 the shell ran the site in desktop mode on a TV and the first OK after launch did nothing (no element had focus). Phones never get the flag. |
| Look | No action bar, fullscreen/immersive, `#05070a` window + WebView background set before the first load (no white flash). |
| Splash (2.1.4) | A cold start shows the Lunaire ink with the icon, the NEOWATCH wordmark in bone and a thin mint line that breathes (`showSplash()`, plain views over the WebView, none focusable: keys still reach the page). It goes with a 220 ms fade on the page's **first paint** (`onPageCommitVisible`), on the offline page (its Retry must be seen) or after 8 s, whichever comes first; never on a warm deep link (`onNewIntent`). Android 12+ (`values-v31/themes.xml`) draws its system splash in the same ink with the same icon, so start-up is one continuous screen. Before: the screen stayed dark for the whole first round trip (2 to 4 s on a far network; Fold audit, 30/10/2026). |
| Soft keyboard (phones) | Under a fullscreen window `adjustResize` is ignored (API 23 to 29), so the window never shrank for the keyboard and a field in the lower half (sign-in password, register) stayed under it. The shell pads its root by the part of the screen the keyboard covers (`getWindowVisibleDisplayFrame`, more than 15% of the screen = a keyboard); where the window does resize, that part is 0 and nothing changes. Not on a TV. |
| Downloads | A file the page makes itself (a `blob:` of our origin, the account's "Download my data") is saved by the shell: the WebView never saves an `a[download]` itself and no other app can open a `blob:`. The page reads the blob (`fetch`, as text, 2 MB max) into `window.__nwSave[<random key>]` and the shell polls it with `evaluateJavascript` (no JavaScript interface, which iframes would see too). API 29+: written to Downloads (no permission). API 23 to 28: a "save as" screen. A toast always says whether the file was saved. Any other download URL goes to the system like a foreign link. |
| Edge to edge (target 36) | On Android 15+ a target 35+ app always lies under the bars and the cutout, and the opt-out is gone at 36. The shell hides the bars (immersive) and pads its root by what the system still reports (API 30+): a bar that shows, the display cutout (the page was letterboxed under a punch hole before, it still is), the keyboard. The insets are consumed, so the page's `env(safe-area-inset-*)` stays 0 and there is one margin, never two. The widget options screen pads its form the same way. Not on a TV (no bars, no cutout). |
| Fullscreen video | `onShowCustomView` / `onHideCustomView`; Back leaves fullscreen first. |
| Screen | `FLAG_KEEP_SCREEN_ON` only while audio/video is actually playing (polled every 15 s), so an idle home screen still lets the TV screensaver / standby kick in. |
| Keys | D-pad / Enter go to the page (the web app has its own spatial navigation). At target 36, Android 16 no longer calls `onBackPressed`: the manifest sets `enableOnBackInvokedCallback` and the shell registers an `OnBackInvokedCallback` (API 33+) that runs the same Back logic (older Android keeps `onBackPressed`). **Back** (2.1.1): leave fullscreen, else ask the page through `window.__nwBack()` (the web app's one Back contract, `web/src/lib/spatialNav.ts`): `true` = handled (closed the player / a modal, went back a page, a deep link with no history went Home, or the "Press Back again to exit" toast), `false` = nothing left (second Back within the toast window): `finish()`; no hook (older site, page still loading) = `WebView.goBack()` if possible, else `finish()`. The JS answer has a **300 ms budget**: past it, the shell does the history Back itself and ignores the late answer, so Back never feels dead. **Play/Pause** (remote media key): a Space keydown is dispatched to the page (the player toggles on Space) only when a `<video>` exists. |
| Offline | A main-frame network error (or 502/503/504 on the page itself) shows a tiny dark page "No connection. Retrying..." with a focused Retry button, in a separate WebView so it never enters the site's back history. Retries 10 s after each failed attempt (immediately on Retry; paused while the app is in the background). |
| Robustness | Renderer crash (`onRenderProcessGone`, low-RAM TV chips) rebuilds the WebView and reopens the current page instead of killing the app. |

Emulator check (08/10/2026, Android TV API 34 emulator, WebView 113, release APK): launches
from the leanback intent, `pm get-app-links` = `neowatch.soclose.co: verified`, cold and warm
deep links to `/chaine/<id>` open the channel in the shell (warm = same process, `onNewIntent`),
Back = history then exit, HLS plays, the Play/Pause key freezes/resumes the picture,
`KEEP_SCREEN_ON` is set while playing and cleared ~15 s after, the offline page shows with Retry
focused on `ERR_NAME_NOT_RESOLVED` and retries. Not checked there: a real TCL, a YouTube channel,
recovery from offline (the emulator could not drop its network).

Web-app finding from that run (not a shell issue): on a `/chaine/<id>` page the D-pad never lands
on the **Regarder** button (Down goes from the logo straight to the "Chaines similaires" row, Up
goes back to the top bar). This is the "fiche_ok_a_donner" limit Sentinel House already knows about.

Emulator check of 2.1.1 (09/10/2026, Android TV API 34 emulator, WebView 113):

| Case | Result |
|---|---|
| Live site ships the hook (desktop Chrome via Playwright) | `typeof window.__nwBack === 'function'`; 1st call `true` (toast), 2nd `false` |
| (a) launch -> Home, OK on "Watch now", Back, Back, Back | release build: player opens; Back closes it, app stays, focus back on the channel card; Back at Home shows "Press Back again to exit"; a Back after the 2.6 s window shows the toast again; two Backs within it leave to the TV launcher |
| (a) first OK right after launch | **bug found**: did nothing (site in desktop mode, nothing focused). Fixed by the TV flag above; re-checked on a fresh install: `data-tv` set on the first load, "Watch now" focused, the first OK opens the player |
| 300 ms fallback | `__nwBack` replaced by a hook that blocks 1.5 s and returns `false`, player open: Back closes the player via history at 300 ms (`__nwBack did not answer in 300 ms` in logcat), the late `false` is ignored (app stays open) |
| No hook | `__nwBack` deleted, player open: Back closes it via history; next Back leaves the app |
| Playback | the hero channel (Glory Kickboxing) stayed on "Buffering..." on the emulator; actual video frames were not confirmed in this run |

Not run in this pass (the test session lost adb access): (b) deep link `/chaine/<id>?play=1`
Back chain, (c) the phone widget tap, (d) Back out of fullscreen video, (e) offline page / Retry
focus, the phone emulator, and the final `apksigner` / `check_widgets.py` pass on the shipped APK.
The fallback and TV-flag checks above used a debug build of the same code (WebView inspection);
case (a) and the first-OK check used the signed release.

Changes after the 2.1.1 build of 09/10/2026 (review fixes, in the code, NOT in the APK built
that day; a rebuild is needed, and a `versionCode` bump if that APK was installed anywhere):
deep links rebuilt from the checked authority, the soft keyboard followed on phones, the page's
own `blob:` downloads saved, and the widget options screen keeps unsaved picks across a
rotation. Checked without a device: `javac` against `android-35/android.jar` and
`python3 -I tools/check_widgets.py` (which now also guards these shell rules); the blob read
and poll scripts were run as is in desktop Chrome.

## Home-screen widgets (v2.1.0, phones)

Three widgets, built from the **Sentinel House widget kit** (SentinelHouse `feat/jarvis-v3`,
`08-sentinel-home/apps/android/KIT-WIDGETS.md`, same organisation, adapted with attribution in
each file) in the Sentinel **Lunaire** language: dark card, IBM Plex Sans + Mono (fonts copied
from the kit, OFL), one mint accent for a fresh read only, a red point + the word LIVE, honest
states with their age. Styles per widget: **Lunar** (default), **Soft** (light, Doux tokens),
**Glass** (translucent); logos or letters only. Strings in EN / FR / RU (device language).

| Widget | Sizes | Reads (PUBLIC routes only) | Tap |
|---|---|---|---|
| **Live now** | S / M / L (3 / 3 / 8 channels) | `GET /api/catalog/home?lang=en\|fr\|ru` -> `featured[]`, then the first rail (online first) | a channel -> `/chaine/<id>?play=1`; the title -> home |
| **My channels** | S = 1 (large card with now / next), M = 4, L = 8 | per channel `GET /api/catalog/channel/<id>?channelId=<tvg-id>` (adopts `canonicalId`), then `GET /api/epg/now?ids=...` | same |
| **Channel shortcut** | 1x1 | `GET /api/catalog/channel/<id>?channelId=` | `/chaine/<id>?play=1` |

- **Options screen** (`WidgetConfigActivity`): opens when a widget is placed and on a long press
  ("Widget settings"). Search = `GET /api/catalog/channels?q=<text>&limit=20` (empty = live
  suggestions); "My channels" keeps up to 8 picks, the shortcut one. Stored per widget in
  SharedPreferences `neowatch_widgets`: `id + channelId + name`, style, logos. Never a token.
- **Taps**: an explicit intent to `LauncherActivity`, `ACTION_VIEW` with the URL as data (only
  `https://neowatch.soclose.co/` or `/chaine/<id>?play=1`; ids validated). The refresh icon and
  the footer refresh through `WidgetActions` (not exported). No purchase, cancel, TV pairing,
  sign-in/out, account, admin action; no `/api/proxy` link, stream URL or JWT is ever stored
  (`Widgets.compacter` keeps an allowlist of fields).
- **Honest states**: `Loading channels...`, `NEOWATCH is not answering.`, `No connection. This is
  the last list.` (grey, LIVE no longer red), `Sign-in needed. Open NEOWATCH.` (401/403),
  `Off air`, `Not checked` (server verdict unknown), `No guide`, `No longer listed` (404),
  footer `checked N min ago` with a mint point only while the read is fresh (< 35 min).
- **Refresh** (the kit's mechanism, no WorkManager): `updatePeriodMillis` = 30 min, each update
  schedules a `JobScheduler` job (`WidgetJob`, network off the main thread, 3 s / 6 s timeouts,
  512 KB cap, no redirects); a manual refresh tap. A non-wakeup inexact alarm (RTC, 1 min)
  only REDRAWS (no network) so "checked N min ago" stays true; it never wakes the phone and
  stops with the last widget. The kit has no "screen off" rule, so none was added.
- **Logos**: fetched in the job (https only, 300 KB, reduced to 80 px PNG in app files, kept
  7 days, a failure retried after a day); an SVG or a dead host shows the two-letter monogram.
- **Static check**: `python3 -I android/tools/check_widgets.py` (port of the kit's
  `tests/test_widgets_android.py`): only RemoteViews-safe views in widget layouts (a bare
  `<View>` = "Can't load widget"), ids used by the code exist, previews exist, period >= 30 min,
  receivers wired and the tap receiver / job not exported, EN/FR/RU keys and format args equal,
  widget sentences <= 12 words, no em dash under `android/`, widget code reads only the four
  public routes and never a token / proxy / auth / billing / pairing route.
- **Android TV**: the leanback launcher hosts no widgets, so the providers simply never run.

Measured on an API 34 Pixel emulator (08/10/2026): the three widgets place, read and draw in
S / M / L, Lunar and Soft, EN / FR / RU; channel taps open `/chaine/<id>?play=1` in the shell
(cold and warm), the title opens the home page; offline shows the kept list greyed with its age.
Two findings that shaped the code: (1) a **never-opened app sits in the NEVER standby bucket**
and JobScheduler runs none of its jobs, so every widget opens its options screen when placed
(that makes the app active and the first read runs); (2) on a 2x2 the state had to go under the
name (`widget_ligne_s.xml`), and L (8 rows) needs about 360 dp of height.

Server notes from that run, since fixed on the server (re-checked on prod 09/10/2026):
`/api/catalog/home?lang=en` rail titles are English, and `/api/catalog/channel/<id>` carries
`canonicalId` / `checkedAt` with a working `?channelId=` fallback. The widget still names the
rails itself (by rail key), adopts the id the server returns, and reads a 404 as "No longer
listed". Seen then and not re-checked: `/api/epg/now` sometimes returned `next` equal to `now`
(the widget then shows no "Next" line).

## Build

Toolchain: JDK 17, Android SDK (`platforms;android-36`, `build-tools;36.0.0`), Gradle 8.11.1 via
the wrapper, AGP 8.9.3 (same as Sentinel House Android; already in `~/.gradle` on the Mac).

```bash
cd android
cp keystore.properties.example keystore.properties   # gitignored; edit paths if needed
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
./gradlew clean assembleRelease
# -> app/build/outputs/apk/release/app-release.apk (signed, zipaligned)
```

### Signing (never commit a secret)

- The key is the existing one in `~/Documents/VsCodeN30/neowatch-signing/` (`signing.keystore`,
  alias `my-key-alias`; passwords in `signing-key-info.txt` next to it). It is NOT in the repo.
- `app/build.gradle` reads `android/keystore.properties` (gitignored) or env vars:
  `NEOWATCH_KEYSTORE`, `NEOWATCH_KEY_ALIAS`, and either `NEOWATCH_SIGNING_INFO` (path to the
  PWABuilder `signing-key-info.txt`, parsed for "Key store password:" / "Key password:") or
  `NEOWATCH_KEYSTORE_PASSWORD` + `NEOWATCH_KEY_PASSWORD`.
- A release build without a signing config **fails on purpose** (an unsigned or debug-signed
  APK would not install over the current app and would break the verified links).
- Do NOT use `neowatch-signing/android.keystore` (alias `android`): that is a different key
  (SHA-256 `6E:B5:70:...`) that does not match the deployed assetlinks.json.

### Verify before shipping

```bash
BT=$ANDROID_HOME/build-tools/36.0.0
APK=app/build/outputs/apk/release/app-release.apk
$BT/apksigner verify --print-certs $APK | grep SHA-256
#   must equal (lowercase, no colons) the fingerprint in web/public/.well-known/assetlinks.json:
#   c86ecdaa204c1161ae1d72b7378a0d4de545370e07284eb1eb164feac9e8f261
$BT/aapt2 dump badging $APK | grep -E "package:|launchable-activity|banner|app-widget|receivers"
#   provides-component:'app-widget' and other-receivers (the 3 widget providers + WidgetActions)
python3 -I tools/check_widgets.py     # static check of the widgets, must print OK
#   package co.soclose.neowatch.twa with the versionCode of app/build.gradle, launchable-activity AND
#   leanback-launchable-activity = co.soclose.neowatch.twa.LauncherActivity, banner present
```

Icons/banner are generated from `web/public/icon-512.png`: `python3 -I android/tools/make_icons.py`
(needs Pillow).

## Publish (only with the owner's go-ahead)

1. Bump `versionCode` / `versionName` in `app/build.gradle` for every new release.
2. Build + verify as above.
3. Upload, from the repo root: `bash scripts/deploy.sh --apk android/app/build/outputs/apk/release/app-release.apk`
   (a normal deploy never ships `app.apk`, it keeps the live one; `--apk` replaces it atomically and
   keeps the previous APK in the rollback copy, see DEPLOY.md).
4. Tell **Sentinel House** the app is now a WebView shell, so it drops the TWA-browser
   assumptions:
   - `sentinel_home/adaptateurs/androidtv.py`: `NAVIGATEURS_DE_TWA["co.soclose.neowatch.twa"]`
     (`com.tcl.browser`) is no longer needed: NEOWATCH itself is the foreground package, and it
     takes audio focus under its own package.
   - `sentinel_home/media.py`: the `twa_sans_chrome` limit (`LIMITE_TWA`) no longer applies once
     v3 (2.0.0) is installed on a TV; the NeoWatch fallback can be considered a working path.
     The `fiche_ok_a_donner` limit is a web-app question, unchanged by the shell.
   - Optional: Sentinel can read the installed version (`dumpsys package co.soclose.neowatch.twa`
     -> `versionCode=3`) to tell a TWA (1-2) from the shell (3+).

## Test checklist (on a real phone, widgets, by the owner)

- [ ] **Install over 2.1.0**: `adb install -r neowatch-2.1.1.apk` succeeds; `versionCode=5`.
- [ ] Long press the home screen -> Widgets -> NEOWATCH: three widgets with a preview.
- [ ] Place **Live now**: the options open, Done, channels appear with LIVE within seconds.
- [ ] Place **My channels**, search, pick 4+, Done: names, now playing, OFF AIR / No guide words.
- [ ] Place **Channel shortcut**: logo + LIVE; a tap opens the channel in NEOWATCH and plays.
- [ ] Resize (2x2, 4x2, 4x4): S / M / L drawings; long press -> Widget settings: change picks and style.
- [ ] Airplane mode + refresh: "No connection. This is the last list." and the age keeps counting.
- [ ] **My channels** options: search, tap 3 channels, rotate the phone before Done: the 3 picks,
      the style and the logos choice are still there.
- [ ] In the app (not a widget): Sign in, tap the password field: the keyboard does not cover it
      and the page scrolls to it (an Android 8 to 10 phone is the case that matters).
- [ ] Account > Download my data: a toast "File saved: ..." and the JSON is in Downloads (API 29+)
      or where the "save as" screen put it; cancelling that screen says "File not saved".

## Test checklist (on a real TV, by the owner)

- [ ] **Install over v2**: `adb install -r neowatch-tv-2.0.0.apk` succeeds (no
      `INSTALL_FAILED_UPDATE_INCOMPATIBLE`); `dumpsys package co.soclose.neowatch.twa` shows
      `versionCode=3`. (Logins made in the TWA's browser do not carry over: sign in once.)
- [ ] **Google TV row**: NEOWATCH appears in Apps with the banner; it opens from the row and from
      the Android launcher on a phone.
- [ ] **No white flash** at start; the home page renders; D-pad focus rings move; Enter opens a channel.
- [ ] **App links verified**: `adb shell pm get-app-links co.soclose.neowatch.twa` -> `neowatch.soclose.co: verified`
      (if not: `adb shell pm verify-app-links --re-verify co.soclose.neowatch.twa`).
- [ ] **Deep link**: `adb shell am start -a android.intent.action.VIEW -d https://neowatch.soclose.co/chaine/<id>`
      opens that channel inside NEOWATCH (not a browser), both cold and while the app is running.
      Same from Sentinel House (app link launch).
- [ ] **Autoplay**: the channel starts playing without an extra click (HLS and a YouTube channel).
- [ ] **Fullscreen**: the player's fullscreen button fills the screen; Back leaves fullscreen.
- [ ] **Back**: from a channel opened in-app, Back returns to the previous page. A cold deep link
      (`/chaine/<id>`, no history) goes to Home. On Home the first Back shows "Press Back again
      to exit"; a second Back within 2.6 s leaves the app (later than that, the toast again).
- [ ] **Play/Pause** media key toggles the HLS player.
- [ ] **Foreign link** (e.g. a footer link to another site): opens the TV browser or nothing,
      never inside NEOWATCH.
- [ ] **Offline**: unplug the network -> "No connection. Retrying..." with Retry focused; replug ->
      the page comes back within 10 s (or press Retry).
- [ ] **Screensaver**: idle on the home page, the TV screensaver still starts; while a channel
      plays, it does not.
- [ ] **Sentinel House**: foreground detection reports `co.soclose.neowatch.twa` (not `com.tcl.browser`).

## 2.1.2 (versionCode 6, published 09/10/2026)
Round-2 fixes on top of 2.1.1: account exports (blob downloads) are saved, the keyboard no longer
hides fields on phones, the own-URL check compares the raw authority and rebuilds the URL, the
widget options survive rotation. Release checks: `apksigner verify` OK, certificate SHA-256
`c86ecdaa...e8f261` = `assetlinks.json`, `aapt2 dump badging` = versionCode 6 with launcher +
leanback + app-widget, `zipalign -c` OK, `check_widgets.py` OK. No device run for 2.1.2 (the TV
flow was emulator-tested on 2.1.1; 2.1.2 changes are Java safety fixes). Published at `/app.apk`.

## 2.1.3 (versionCode 7, 09/10/2026): the owner's rose icon
The launcher icon is the owner-picked NeoWatch icon "screen + play + live dot" in SoClose rose
(kie.ai pack by neobot-e1): adaptive `mipmap-anydpi-v26/ic_launcher(_round).xml` with
`drawable-nodpi/ic_launcher_{bg,fg,mono}.png` (monochrome = Android 13+ themed icons), plus
square and round mipmaps for older launchers. The TV banner is regenerated from the new
`web/public/icon-512.png` by `tools/make_icons.py` (banner only now). Same checks as 2.1.2.

## 2.1.4 (versionCode 8, 30/10/2026): a splash on cold start
Fold audit finding: the app opened on a dark screen with nothing on it until the site's first
paint (the whole first round trip, 2 to 4 s on a far network). The shell now shows a splash
(ink, icon, wordmark, mint line; see the "Splash" row above) until `onPageCommitVisible`, the
offline page or 8 s, and the Android 12+ system splash wears the same ink and icon. The web
side of the same finding (the home rows painted from a stored copy while
`/api/catalog/home` answers) ships with the site, not the APK. Guarded by
`tools/check_widgets.py` (`test_a_cold_start_shows_the_splash_until_the_page_paints`). Same
release checks as 2.1.2; no device run yet (owner checklist: a cold start on the Fold and on a
TV shows the splash, then the home; airplane mode shows the offline page with Retry focused).
