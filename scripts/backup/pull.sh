#!/usr/bin/env bash
# Fetches the encrypted copies to this machine and PROVES the newest one can be restored.
# Runs on the machine that holds the private key (systemd user timer, see README.md).
set -euo pipefail
umask 077
HOST="${NEOWATCH_HOST:-root@212.227.202.92}"
CONF="${NEOWATCH_BACKUP_CONF:-$HOME/.config/neowatch-backup}"
DEST="${NEOWATCH_BACKUP_DEST:-$HOME/.local/share/neowatch-backups}"
SRC="${NEOWATCH_BACKUPS:-/root/neowatch-backups}"
KEEP="${NEOWATCH_BACKUP_KEEP:-90}"
MAX_AGE_H="${NEOWATCH_BACKUP_MAX_AGE_H:-30}"
RSH="${NEOWATCH_SSH:-ssh -i $HOME/.ssh/github_ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$CONF/known_hosts} -o BatchMode=yes -o ConnectTimeout=20"

mkdir -p "$DEST"
work="$(mktemp -d "${XDG_RUNTIME_DIR:-/tmp}/nwb.XXXXXX")"
trap 'rm -rf "$work"' EXIT
fail() {
  echo "FAIL $1"
  command -v notify-send >/dev/null && notify-send -u critical "NeoWatch" "Sauvegarde des comptes : $1" 2>/dev/null || true
  exit 1
}

# No --delete: a wiped or hacked server cannot erase the copies held here.
# --ignore-existing: nor replace them.
timeout 300 rsync -a --ignore-existing --include='neowatch-*.tar.gz.gpg' --exclude='*' -e "$RSH" "$HOST:$SRC/" "$DEST/" \
  || fail "server not reachable"
last="$(ls -1 "$DEST"/neowatch-*.tar.gz.gpg 2>/dev/null | sort | tail -1)"
[ -n "$last" ] || fail "no copy found"
stamp="$(basename "$last" | sed -E 's/neowatch-(....)(..)(..)T(..)(..)(..)Z.*/\1-\2-\3T\4:\5:\6Z/')"
age=$(( ($(date +%s) - $(date -d "$stamp" +%s)) / 3600 ))
[ "$age" -le "$MAX_AGE_H" ] || fail "last copy is $age h old"

gpg --homedir "$CONF/gnupg" --batch --quiet --no-tty --decrypt "$last" 2>/dev/null | tar -xz -C "$work" || fail "last copy cannot be opened"
users="$(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))))' "$work/users.json")" || fail "accounts unreadable in the last copy"
[ "$users" -gt 0 ] || fail "no account in the last copy"

ls -1 "$DEST"/neowatch-*.tar.gz.gpg | sort | head -n "-$KEEP" | while read -r f; do rm -f -- "$f"; done
echo "[$(date -u +%FT%TZ)] ok $(basename "$last") users=$users age=${age}h copies=$(ls -1 "$DEST"/neowatch-*.tar.gz.gpg | wc -l)"
