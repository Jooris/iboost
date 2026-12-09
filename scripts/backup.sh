#!/usr/bin/env sh
# Backs up the production database and photos into backups/ (next to docker-compose.prod.yml)
# and keeps the last 14 days. Run it daily from cron, e.g.:
#   30 2 * * * cd /opt/immoboost && sh scripts/backup.sh >> backups/backup.log 2>&1
# Then copy backups/ to another machine or disk: a backup on the same disk is no backup.
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
STAMP=$(date +%Y-%m-%d_%H%M)

docker compose exec -T db pg_dump -U immoboost -Fc immoboost > "backups/db-$STAMP.dump"
# Photos in the photos volume (an almost empty archive when they are on S3).
docker compose exec -T api tar -czf - -C /app/var storage > "backups/photos-$STAMP.tar.gz"

find backups -name 'db-*.dump' -mtime +14 -delete
find backups -name 'photos-*.tar.gz' -mtime +14 -delete
echo "$(date -Is) backup done: db-$STAMP.dump, photos-$STAMP.tar.gz"
