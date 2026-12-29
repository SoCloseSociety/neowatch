# Plan: "Continue with SoClose" on NEOWATCH (29/12/2026, not started)

Nothing exists on our side yet and nothing was created on id.soclose.co. Owner order:
`~/dev-context/coordination/soclose-id-partout-ordre-owner-20261219.md`. Reference: KontentReach
(`backend/app/core/soclose_sso.py`, `routes/soclose_auth.py`).

## To settle first
1. **Production cannot reach the provider.** Measured on 29/12: helper-vps resolves id.soclose.co to
   10.8.0.1 but the connection fails (no mesh interface on that host). The code exchange and the key
   list are read server side. Chosen for every app of that host, waiting for the owner's yes
   (`coordination/socle-apps/CONNEXION-SOCLOSE.md` section 4): the hub's nginx admits 212.227.202.92 on
   `/token`, `/jwks.json` and the discovery document only, and helper-vps maps id.soclose.co to the hub's
   public address (one line in `/etc/hosts` for our systemd service).
   Not the mesh: that host carries public client sites, a break-in there would land on the private network.
2. NEOWATCH is a public site and the provider answers only on the SoClose network. The button shows
   only when the server says it is on, and says plainly when the network is missing. The email login stays.

## Client to register (by the SoClose ID lane)
- Client `neowatch`, PKCE S256, DPoP, scope `openid profile`, `login_max_age` 86400.
- Redirect address: `https://neowatch.soclose.co/auth/soclose/callback` (the only one).
- Caller to allow on `/token`: 212.227.202.92. No Docker network: systemd service.

## Server (`server/src/soclose.js` + a few lines in `auth.js`)
- `GET /api/auth/soclose/config`: on or off. `POST /start`: state, nonce, verifier kept 10 min. `POST /callback`:
  exchange, signature / issuer / audience / nonce / expiry checked, then our own token through `handToken()`.
- `POST /link` and `DELETE /link`: only from an open session, password confirmed. New field `user.socloseSub`, unique.
- The link is by `sub` only. Unknown `sub` = refused, never an email match, never an account created.
  The role stays the one of the NEOWATCH user. A disabled user stays refused; `tokenVersion` applies as today.
- Settings: `SOCLOSE_LOGIN` (off by default), `SOCLOSE_ISSUER`, `SOCLOSE_CLIENT_ID`, `SOCLOSE_DPOP_KEY` (file, 0600).
- Session: `JWT_TTL` is 30 days sliding in production; the fleet rule is 90. The token lives in localStorage, so
  longer means a stolen one lasts longer: owner's decision.

## Web and Android
- Secondary button under the form; `prompt=none` tried once per tab and only for a browser that already used SoClose;
  the owner lands on `/admin`.
- Android: the shell is a WebView and a passkey must not run in it. It opens the system browser; the return goes
  through a one-shot code on the verified link `https://neowatch.soclose.co/auth/soclose/app`, redeemed with the
  secret the app kept. This needs a new APK. TV: the existing pairing by phone is enough.

## Tests before going live
Unknown `sub`, replayed code, wrong nonce / issuer / audience, expired state, disabled user, unlink, password change
ends the session, provider unreachable, feature off = no route; all current account and session suites.
