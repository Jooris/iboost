#!/bin/sh
# Builds and starts the version that is checked out in this folder: images are rebuilt, the
# migrate service brings the database up to date, then changed containers are restarted.
# Run from the deployment folder (the one with .env). The GitHub deploy workflow calls this
# after checking out the new commit; by hand it is: git pull && sh scripts/deploy.sh
set -eu

cd "$(dirname "$0")/.."
[ -f .env ] || { echo "No .env in $(pwd): copy .env.production.example first" >&2; exit 1; }

docker compose build --pull
docker compose up -d --remove-orphans --wait --wait-timeout 300

# Old image layers pile up with every deploy; remove the ones no container uses.
docker image prune -f >/dev/null

docker compose ps
