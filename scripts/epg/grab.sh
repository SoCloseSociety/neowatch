#!/usr/bin/env bash
# NEOWATCH EPG grab: pull several EU TV-guide sites, merge, gzip, host.
# Safe: writes to temp files and only swaps the live guide (atomic rename) on success.
# Repo copy: scripts/epg/ (scripts/deploy.sh ships it to /root/epg).
set -u
cd /root/epg/epg || exit 1

OUT="${OUT:-/root/epg/guide.xml}"
HOSTED="${HOSTED:-/var/www/neowatch/epg.xml.gz}"
# programme-tv.net (curated ~48 FR) + tv.blue.ch (curated:
# BFMTV/C8, which the FR aggregators 404 on) + guidatv.sky.it (IT). Dropped
# tv-programme.telecablesat.fr / mi.tv / ontvtonight.com -- they chronically time out,
# and france.tv (28/12/2026: its guide API is gone, 404; its channels come from the others).
SITES="${SITES:-programme-tv.net tv.blue.ch guidatv.sky.it}"
# Per-site budget: the FR aggregators (~300 channels x 2 days) need far more than the
# old 20 min, so allow 50 min each.
SITE_TIMEOUT="${SITE_TIMEOUT:-3000}"
PARTS="$(mktemp -d /tmp/epg-parts.XXXXXX)"
TMPOUT="$(mktemp /tmp/epg-guide.XXXXXX.xml)"

echo "[$(date -u +%FT%TZ)] grab start sites: $SITES"
for s in $SITES; do
  cfg="sites/$s/$s.config.js"
  # Prefer a curated channels file (just the channels we surface) when present --
  # the full site channels.xml (~300 ch) is too slow/flaky to finish reliably.
  if [ -f "/root/epg/curated/$s.channels.xml" ]; then
    ch="/root/epg/curated/$s.channels.xml"
  else
    ch="$(ls sites/$s/$s*.channels.xml 2>/dev/null | head -1)"
  fi
  if [ ! -f "$cfg" ] || [ -z "$ch" ]; then echo "  skip $s (no cfg/channels)"; continue; fi
  if timeout "$SITE_TIMEOUT" npx epg-grabber --config="$cfg" --channels="$ch" --output="$PARTS/$s.xml" --days=2 >/dev/null 2>&1; then
    echo "  ok $s ($(grep -c '<programme' "$PARTS/$s.xml" 2>/dev/null) progs)"
  else
    echo "  FAIL/timeout $s"
  fi
done

# Wider coverage (28/12/2026): the channels of OUR catalogue that the sites above do not
# have, sport and news first, each asked to one site only (curate-catalogue.mjs). One
# request at a time per site, half a second apart, two sites at once: about 25 minutes on
# this 2-CPU host. A site that fails only loses its own channels. WIDE="" turns it off.
WIDE="${WIDE-i.mjh.nz:180 plex.tv:90 sky.com:160 tv.blue.ch:180 tv.sfr.fr:60 pluto.tv:120 epg.iptvx.one:60 web.magentatv.de:40}"
AUTO=/root/epg/curated-auto
wide_one() {
  local s="$1"
  case "$s" in i.mjh.nz|epg.iptvx.one)
    # Whole XMLTV files: read as a stream (100 MB of memory instead of 1 GB, seconds instead of minutes).
    if nice timeout 1500 node --max-old-space-size=384 /root/epg/xmltv-filter.mjs "$s" "$AUTO/$s.channels.xml" "$PARTS/wide-$s.xml" 2; then
      echo "  ok wide $s ($(grep -c '<programme' "$PARTS/wide-$s.xml" 2>/dev/null) progs)"
    else
      echo "  FAIL/timeout wide $s"; rm -f "$PARTS/wide-$s.xml"
    fi
    return ;;
  esac
  if NODE_OPTIONS=--max-old-space-size=384 nice timeout 1500 npx epg-grabber --config="sites/$s/$s.config.js" --channels="$AUTO/$s.channels.xml" --output="$PARTS/wide-$s.xml" --days=2 --delay=500 >/dev/null 2>&1; then
    echo "  ok wide $s ($(grep -c '<programme' "$PARTS/wide-$s.xml" 2>/dev/null) progs)"
  else
    echo "  FAIL/timeout wide $s"
    rm -f "$PARTS/wide-$s.xml" # half a file would be merged as if it were whole
  fi
}
if [ -n "$WIDE" ]; then
  rm -f "$AUTO"/*.channels.xml
  # shellcheck disable=SC2086
  if CATALOG_CACHE="${CATALOG_CACHE:-/root/neowatch/server/.cache}" \
     SKIP_FILES="/root/epg/curated/programme-tv.net.channels.xml:/root/epg/curated/tv.blue.ch.channels.xml:sites/guidatv.sky.it/guidatv.sky.it.channels.xml" \
     node /root/epg/curate-catalogue.mjs /root/epg/epg "$AUTO" $WIDE; then
    export -f wide_one; export AUTO PARTS
    for f in "$AUTO"/*.channels.xml; do [ -f "$f" ] && basename "$f" .channels.xml; done | xargs -r -P 2 -I{} bash -c 'wide_one "$1"' _ {}
  else
    echo "  wide: channel list failed, keeping the usual sites"
  fi
fi

if node /root/epg/merge.mjs "$PARTS" "$TMPOUT"; then
  PROGS="$(grep -c '<programme' "$TMPOUT" 2>/dev/null || echo 0)"
  CHANS="$(grep -c '<channel ' "$TMPOUT" 2>/dev/null || echo 0)"
  # Guard on CHANNEL COUNT: a real grab (curated FR ~48 + IT) has 30+
  # channels; a partial run of a few channels must NOT overwrite a richer
  # guide. Channel count is a better quality signal than raw programme count (one
  # Italian site alone can dwarf the FR channels we actually care about).
  if [ "$CHANS" -ge 30 ] && [ "$PROGS" -gt 1000 ]; then
    mv -f "$TMPOUT" "$OUT"
    # Atomic swap of the hosted guide: gzip next to it, then rename (same filesystem), so
    # nginx and the server's 6h refresh never read a half-written file.
    HOSTED_TMP="$(dirname "$HOSTED")/.$(basename "$HOSTED").$$"
    if gzip -c "$OUT" > "$HOSTED_TMP"; then
      mv -f "$HOSTED_TMP" "$HOSTED"
    else
      rm -f "$HOSTED_TMP"
      echo "[$(date -u +%FT%TZ)] ABORT: gzip failed, keeping the hosted guide"
      rm -rf "$PARTS"
      exit 1
    fi
    echo "[$(date -u +%FT%TZ)] hosted $CHANS channels / $PROGS programmes -> $HOSTED"
  else
    echo "[$(date -u +%FT%TZ)] ABORT: only $CHANS channels / $PROGS programmes, keeping previous guide"
    rm -f "$TMPOUT"
  fi
fi
rm -rf "$PARTS"
