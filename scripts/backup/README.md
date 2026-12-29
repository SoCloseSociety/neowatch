# Account backups

| Where | What | When | Kept |
|---|---|---|---|
| server, `/root/neowatch-backups` | `backup.sh`: every JSON file of `server/.data`, encrypted | cron, 02:20 UTC | 14 |
| senti4, `~/.local/share/neowatch-backups` | `pull.sh`: fetches, then opens the newest copy and counts its accounts | user timer `neowatch-backup`, 05:00 local, caught up at the next start | 90 |

- The server only holds the public key. The private key is `~/.config/neowatch-backup/gnupg` on senti4: **without it no copy can be opened**.
- `.env` is not in the copies. A new `JWT_SECRET` only signs everybody out.
- Read the state: `journalctl --user -u neowatch-backup -n 5` on senti4, `/root/neowatch-backups/backup.log` on the server.

## Restore (owner's go-ahead)
On senti4, open a copy in an empty folder:

    mkdir -m 700 /run/user/$UID/nw && gpg --homedir ~/.config/neowatch-backup/gnupg -d COPY.tar.gz.gpg | tar -xz -C /run/user/$UID/nw

On the server: `systemctl stop neowatch`, keep a copy of `server/.data`, put `users.json` (or every file) back
with mode 600, `systemctl start neowatch`. Then delete the open folder.

## After a change to these scripts
`backup.sh` runs from `/root/neowatch-backups/` (owner root, mode 700) and `pull.sh` from `~/.config/neowatch-backup/`:
copy them there by hand, `scripts/deploy.sh` does not.
