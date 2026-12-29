#!/usr/bin/env bash
# Nightly encrypted copy of NEOWATCH accounts (runs on the server, cron, see README.md).
# Encrypts with a PUBLIC key only: this host can write copies, never read them back.
set -euo pipefail
umask 077
DATA="${NEOWATCH_DATA:-/root/neowatch/server/.data}"
OUT="${NEOWATCH_BACKUPS:-/root/neowatch-backups}"
PUB="${NEOWATCH_BACKUP_KEY:-$OUT/backup.pub.asc}"
KEEP="${NEOWATCH_BACKUP_KEEP:-14}"

mkdir -p "$OUT"
exec 9>"$OUT/.lock"; flock -n 9 || { echo "another backup is running"; exit 1; }
work="$(mktemp -d "$OUT/.work.XXXXXX")"; trap 'rm -rf "$work"' EXIT
[ -s "$PUB" ] || { echo "FAIL no public key at $PUB"; exit 1; }

# The server writes each file atomically (temp + rename), so a copy is always a whole file.
mkdir "$work/data"
cp -p "$DATA"/*.json "$work/data/"
users="$(node -e 'const u=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const n=Array.isArray(u)?u.length:Object.keys(u).length;if(!n)process.exit(1);console.log(n)' "$work/data/users.json" 2>/dev/null)" \
  || { echo "FAIL users.json is unreadable or empty: older copies kept"; exit 1; }

name="neowatch-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.gpg"
tar -C "$work/data" -czf "$work/a.tar.gz" .
gpg --homedir "$work" --batch --quiet --no-tty --trust-model always --recipient-file "$PUB" \
  --output "$work/$name" --encrypt "$work/a.tar.gz"
[ -s "$work/$name" ]
mv "$work/$name" "$OUT/$name"

# Only our own files, only after a good copy.
ls -1 "$OUT"/neowatch-*.tar.gz.gpg | sort | head -n "-$KEEP" | while read -r f; do rm -f -- "$f"; done
echo "[$(date -u +%FT%TZ)] ok $name users=$users bytes=$(stat -c %s "$OUT/$name")"
