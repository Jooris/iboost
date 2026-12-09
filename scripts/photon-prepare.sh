#!/usr/bin/env sh
# Downloads the Belgian address data for Photon (address search) and imports it, with street
# and city names in Dutch, French, English and German. Takes a few minutes and about 2 GB of
# disk. Run again to refresh the addresses, e.g. monthly; restart Photon afterwards.
set -eu
COUNTRY=${PHOTON_COUNTRY:-belgium}
CODE=${PHOTON_COUNTRY_CODE:-BE}
DIR="$(cd "$(dirname "$0")/.." && pwd)/photon-data"
DUMP="photon-dump-$COUNTRY-1.0-latest.jsonl.zst"

mkdir -p "$DIR"
curl -fL -o "$DIR/$DUMP" "https://download1.graphhopper.com/public/europe/$COUNTRY/$DUMP"
docker compose build photon
# Import always starts from an empty database: Photon must not have it open.
docker compose --profile geocoding stop photon

docker compose --profile geocoding run --rm -T photon sh -c \
  "zstd --stdout -d /data/$DUMP | java -Xmx2g -jar /photon/photon.jar import -data-dir /data -import-file - -languages nl,fr,en,de -country-codes $CODE"
rm "$DIR/$DUMP"
echo "Addresses ready in $DIR. Start Photon again: npm run geocoding:up (production: docker compose up -d photon)"
