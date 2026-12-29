#!/usr/bin/env bash
# NEOWATCH web-only release to helper-vps (production). Only with the owner's go-ahead.
# For a change that touches web/ ONLY: the service is not restarted, nothing is built or
# installed on the VPS, nothing is deleted there. Expected interruption: none.
#
#   bash scripts/deploy-web.sh --expect-live SHA256     # release; SHA256 = the live /index.html
#   bash scripts/deploy-web.sh --rollback [STAMP]       # put a saved web release back (newest by default)
#   options: --skip-tests (no local npm test gate)
#
# It refuses when: the tree is not clean, the live page is not the expected one, or the
# server code / manifests on the VPS differ from this tree (then use scripts/deploy.sh).
# After the release it checks health and the new files; on a red check it puts the saved
# release back by itself. Saved releases: /root/neowatch/.web-releases/<stamp>/ (never
# removed here). Do NOT use `deploy.sh --rollback` to undo this script: its copy is older.
set -euo pipefail

HOST="${NEOWATCH_HOST:-helper-vps}"
URL="${NEOWATCH_URL:-https://neowatch.soclose.co}"
APP="${NEOWATCH_APP_DIR:-/root/neowatch}"
WWW="${NEOWATCH_WWW_DIR:-/var/www/neowatch}"
KEEP="$APP/.web-releases"
SSH_BIN="${NEOWATCH_SSH:-ssh}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)
RSH="$SSH_BIN ${SSH_OPTS[*]}"
# Never shipped, never saved: the guide and the APK live on the VPS only.
SKIP=(--exclude=/epg.xml.gz --exclude='/.epg.xml.gz.*' --exclude=/app.apk --exclude='/*.apk.bak' --exclude=/.well-known/acme-challenge/)

MODE=deploy EXPECT="" STAMP="" SKIP_TESTS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --expect-live) EXPECT="${2:-}"; shift ;;
    --rollback) MODE=rollback; case "${2:-}" in ''|--*) ;; *) STAMP="$2"; shift ;; esac ;;
    --skip-tests) SKIP_TESTS=1 ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
remote() { "$SSH_BIN" "${SSH_OPTS[@]}" "$HOST" "$@"; }
json_field() { node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(d));console.log(v ?? "")}catch{console.log("")}})' "$1"; }
live_sha() { curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$URL/" | sha256sum | cut -d' ' -f1; }
code_of() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$URL$1" 2>/dev/null || true; }

# verify WANT_SHA: health, the page served is the wanted one, every file it names answers.
verify() {
  local want="$1" ok="" total="" h got fail=0 path code
  for _ in $(seq 1 15); do
    h="$(curl -fsS --max-time 10 "$URL/api/health" 2>/dev/null || true)"
    ok="$(printf '%s' "$h" | json_field ok)"; total="$(printf '%s' "$h" | json_field catalog.total)"
    if [ "$ok" = "true" ] && [ "${total:-0}" -gt 0 ] 2>/dev/null; then break; fi
    sleep 2
  done
  if [ "$ok" != "true" ] || ! [ "${total:-0}" -gt 0 ] 2>/dev/null; then echo "!! /api/health not ok (ok=$ok total=$total)"; return 1; fi
  echo "   health ok, catalog.total=$total"
  got="$(live_sha || true)"
  if [ "$got" != "$want" ]; then echo "!! live /index.html is $got, wanted $want"; return 1; fi
  echo "   live /index.html = $want"
  for path in $(curl -fsS --max-time 20 "$URL/" | grep -oE '(src|href)="/[^"]+"' | cut -d'"' -f2 | sort -u) /sw.js /programme-tv /films /radios; do
    code="$(code_of "$path")"
    printf '   %-44s %s\n' "$path" "$code"
    [ "$code" = "200" ] || fail=1
  done
  return $fail
}

# put_back STAMP: copy a saved release over the live folder (nothing deleted), then verify.
put_back() {
  local stamp="$1" want
  want="$(remote "sha256sum '$KEEP/$stamp/www/index.html'" | cut -d' ' -f1)"
  [ -n "$want" ] || { echo "!! no saved release $KEEP/$stamp"; return 1; }
  echo "==> putting back $KEEP/$stamp (index.html $want)"
  remote "rsync -a --exclude=/index.html --exclude=/sw.js '$KEEP/$stamp/www/' '$WWW/' && rsync -a '$KEEP/$stamp/www/index.html' '$KEEP/$stamp/www/sw.js' '$WWW/'"
  verify "$want"
}

if [ "$MODE" = rollback ]; then
  [ -n "$STAMP" ] || STAMP="$(remote "ls -1 '$KEEP' 2>/dev/null | sort | tail -1")"
  [ -n "$STAMP" ] || { echo "no saved web release in $KEEP on $HOST"; exit 1; }
  put_back "$STAMP" && echo "==> rollback done ($STAMP)" || { echo "!! rollback verification failed"; exit 1; }
  exit 0
fi

echo "==> 1/6 local gate"
case "$EXPECT" in [0-9a-f][0-9a-f][0-9a-f][0-9a-f]*) ;; *) echo "!! --expect-live SHA256 is required (sha256 of the live /index.html)"; exit 2 ;; esac
SHA="$(git rev-parse --short HEAD)"
echo "   branch $(git rev-parse --abbrev-ref HEAD) @ $SHA"
if [ -n "$(git status --porcelain --untracked-files=normal -- server web package.json package-lock.json)" ]; then
  echo "!! uncommitted changes under server/ web/ or the manifests"; exit 1
fi
if [ "$SKIP_TESTS" = 0 ]; then npm test; else echo "   tests SKIPPED (--skip-tests)"; fi

echo "==> 2/6 the live release is the expected one, and only web/ differs"
GOT="$(live_sha)"
[ "$GOT" = "$EXPECT" ] || { echo "!! live /index.html is $GOT, expected $EXPECT: somebody else released. Nothing done."; exit 1; }
ONDISK="$(remote "sha256sum '$WWW/index.html'" | cut -d' ' -f1)"
[ "$ONDISK" = "$EXPECT" ] || { echo "!! $WWW/index.html on $HOST is $ONDISK, expected $EXPECT. Nothing done."; exit 1; }
# Dry run, by checksum: any line = the server code or the manifests differ.
DIFF="$(rsync -rnc --delete --itemize-changes -e "$RSH" ./server/src/ "$HOST:$APP/server/src/"
        rsync -nc --itemize-changes -e "$RSH" ./package.json ./package-lock.json "$HOST:$APP/"
        rsync -nc --itemize-changes -e "$RSH" ./server/package.json "$HOST:$APP/server/")"
if [ -n "$DIFF" ]; then
  echo "!! the server code or the manifests differ from the VPS: this is not a web-only release (use scripts/deploy.sh)"
  printf '%s\n' "$DIFF" | head -20
  exit 1
fi
echo "   live = $EXPECT, server code and manifests identical"

echo "==> 3/6 build web (here, never on the VPS)"
npm run build
NEW="$(sha256sum web/dist/index.html | cut -d' ' -f1)"
for f in $(grep -oE '(src|href)="/assets/[^"]+"' web/dist/index.html | cut -d'"' -f2); do
  [ -s "web/dist$f" ] || { echo "!! web/dist$f named by index.html is missing"; exit 1; }
done
echo "   new index.html = $NEW"

echo "==> 4/6 save the live web release on the VPS (kept, checked)"
NOW="$(date -u +%Y%m%dT%H%M%SZ)-before-$SHA"
remote "bash -s" <<EOF
set -euo pipefail
free=\$(df -Pm "$APP" | awk 'NR==2{print \$4}')
[ "\$free" -gt 500 ] || { echo "!! only \$free MB free on the VPS"; exit 1; }
[ ! -e "$KEEP/$NOW" ] || { echo "!! $KEEP/$NOW already exists"; exit 1; }
mkdir -p "$KEEP/$NOW/www"
rsync -a ${SKIP[*]} "$WWW/" "$KEEP/$NOW/www/"
a=\$(cd "$WWW" && find . -type f ! -name 'epg.xml.gz' ! -name '.epg.xml.gz.*' ! -name '*.apk' ! -name '*.apk.bak' ! -path './.well-known/acme-challenge/*' | wc -l)
b=\$(cd "$KEEP/$NOW/www" && find . -type f | wc -l)
s=\$(sha256sum "$KEEP/$NOW/www/index.html" | cut -d' ' -f1)
[ "\$a" = "\$b" ] && [ "\$s" = "$EXPECT" ] || { echo "!! saved copy is not faithful (\$a files live, \$b saved, index \$s)"; exit 1; }
echo "   saved \$b files in $KEEP/$NOW (index.html \$s)"
EOF

echo "==> 5/6 ship web/dist (no delete; the page itself last)"
rsync -az "${SKIP[@]}" --exclude=/index.html --exclude=/sw.js -e "$RSH" ./web/dist/ "$HOST:$WWW/"
rsync -az -e "$RSH" ./web/dist/index.html ./web/dist/sw.js "$HOST:$WWW/"

echo "==> 6/6 verify"
if verify "$NEW"; then
  echo "==> web release done: $SHA live. Undo: bash scripts/deploy-web.sh --rollback $NOW"
else
  echo "!! verification FAILED: putting the saved release back"
  if put_back "$NOW"; then echo "!! rolled back to the previous release ($NOW). Nothing else changed."; else echo "!! ROLLBACK FAILED TOO: run  bash scripts/deploy-web.sh --rollback $NOW"; fi
  exit 1
fi
