#!/usr/bin/env bash
# Daily database backup for the BimbelDesk stack. Run from cron on the host, e.g.
#   15 2 * * * /path/to/repo/deploy/backup.sh >> /data/backups/bimbeldesk/backup.log 2>&1
#
# Writes a compressed custom-format dump to BACKUP_DIR, keeps KEEP_DAYS days locally, uploads it to
# Cloudflare R2 when R2_BUCKET_BACKUP is set in deploy/.env (key db/<file>), and, if
# an rclone remote is configured (RCLONE_REMOTE, e.g. "r2:bimbeldesk-backups"), copies it off-site.
# Restore: docker compose ... exec -T postgres pg_restore -U bimbeldesk -d bimbeldesk --clean < file.dump
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/data/backups/bimbeldesk}"
KEEP_DAYS="${KEEP_DAYS:-14}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/bimbeldesk-$stamp.dump"

docker compose -f "$DIR/compose.yaml" --env-file "$DIR/.env" exec -T postgres \
  pg_dump -U bimbeldesk -d bimbeldesk --format=custom --compress=9 > "$file.partial"
mv "$file.partial" "$file"
chmod 600 "$file"
echo "$(date -u +%FT%TZ) backup written: $file ($(du -h "$file" | cut -f1))"

find "$BACKUP_DIR" -name 'bimbeldesk-*.dump' -mtime +"$KEEP_DAYS" -delete

# Off-site copy in Cloudflare R2 (R2_BUCKET_BACKUP in deploy/.env), uploaded from inside the api
# container so the host needs no extra tool. Objects older than the bucket's lifecycle rule expire there.
# tsx is called directly, not through npx: npx checks the registry and writes "npm notice" lines to the log.
if grep -Eq '^R2_BUCKET_BACKUP=[A-Za-z0-9]' "$DIR/.env" 2>/dev/null; then
  docker compose -f "$DIR/compose.yaml" --env-file "$DIR/.env" exec -T api \
    node_modules/.bin/tsx scripts/r2-unggah.ts "db/$(basename "$file")" < "$file" \
    || echo "$(date -u +%FT%TZ) R2 upload FAILED for $(basename "$file"): the local dump is kept" >&2
fi

if [ -n "$RCLONE_REMOTE" ] && command -v rclone >/dev/null 2>&1; then
  rclone copy "$file" "$RCLONE_REMOTE" --quiet
  echo "$(date -u +%FT%TZ) copied off-site to $RCLONE_REMOTE"
fi
