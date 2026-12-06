#!/usr/bin/env sh
# Downloads the OpenStreetMap extract of Belgium and prepares it for the OSRM route server
# (car profile, multi-level Dijkstra). Run again to refresh the road data, e.g. monthly.
set -eu
IMAGE=ghcr.io/project-osrm/osrm-backend:v5.27.1
REGION=${OSRM_REGION:-europe/belgium}
NAME=$(basename "$REGION")-latest
DIR="$(cd "$(dirname "$0")/.." && pwd)/osrm-data"

mkdir -p "$DIR"
curl -fL -o "$DIR/$NAME.osm.pbf" "https://download.geofabrik.de/$REGION-latest.osm.pbf"
docker run --rm -v "$DIR:/data" "$IMAGE" osrm-extract -p /opt/car.lua "/data/$NAME.osm.pbf"
docker run --rm -v "$DIR:/data" "$IMAGE" osrm-partition "/data/$NAME.osrm"
docker run --rm -v "$DIR:/data" "$IMAGE" osrm-customize "/data/$NAME.osrm"
echo "Road data ready in $DIR. Start the server with: npm run routing:up"
