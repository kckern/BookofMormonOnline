#!/usr/bin/env bash
# (Re)create the self-hosted search vector store on the prod box. Run ON the box (bash -s over SSH).
# Qdrant v1.19.1 pinned by digest; Docker-network only (NO published port); 400MB hard cap; both API keys are
# generated here on first run and never leave the box except the READ-ONLY key, which goes to Infisical
# /bom-runtime as QDRANT_API_KEY. The admin key is used only for snapshot restores. Index is rebuildable: it is
# computed on the homeserver (backend/scripts/reindex-search.ts) and pushed as a snapshot. See
# docs/plans/2026-11-28-semantic-search-self-hosted.md. Rollback: `docker rm -f bom-qdrant` (data in $D).
set -euo pipefail
D=/home/ubuntu/bom-qdrant
sudo mkdir -p $D/storage $D/snapshots
sudo chown -R 1000:1000 $D
if [ ! -f $D/keys.env ]; then
  umask 077
  { echo "QDRANT__SERVICE__API_KEY=$(openssl rand -hex 32)"
    echo "QDRANT__SERVICE__READ_ONLY_API_KEY=$(openssl rand -hex 32)"
    echo "QDRANT__TELEMETRY_DISABLED=true"; } | sudo tee $D/keys.env >/dev/null
  sudo chmod 600 $D/keys.env; sudo chown root:root $D/keys.env
fi
sudo docker rm -f bom-qdrant >/dev/null 2>&1 || true
sudo docker run -d --name bom-qdrant --restart always \
  --network "${BOM_DOCKER_NETWORK:-bomdocker_phpnetwork}" --network-alias bom-qdrant \
  --user 1000:1000 --read-only --tmpfs /tmp:rw,size=64m \
  --memory 400m --memory-swap 400m --cpus 1.0 --pids-limit 256 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  --env-file $D/keys.env \
  -v $D/storage:/qdrant/storage -v $D/snapshots:/qdrant/snapshots \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  qdrant/qdrant@sha256:12364fe851b9f17356fc88189fc06d1b521262e04659ec7345975b00c9246a10
