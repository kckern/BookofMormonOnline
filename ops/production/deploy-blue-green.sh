#!/bin/sh
set -eu

BASE_DIR="${BOM_DEPLOY_DIR:-/home/ubuntu/greenfield}"
# Deploy the immutable digest CI recorded in $BASE_DIR/desired-image (audit H4),
# not the mutable :prod tag — a repointed tag or leaked Docker Hub token then can't
# change what runs. Production runs come from CI -> SSM `bom-deploy` (root) with
# BOM_IMAGE=<digest>; the bom-deploy.timer reconcile loop is retired (2026-10-31).
# BOM_IMAGE overrides; fall back to :prod only if no pin has been recorded yet.
IMAGE="${BOM_IMAGE:-$(cat "$BASE_DIR/desired-image" 2>/dev/null || echo 'kckern/bookofmormon-online:prod')}"
REDEPLOY_ACTIVE=0
usage() {
  echo "usage: $0 [--redeploy-active]" >&2
  exit 64
}
[ $# -le 1 ] || usage
case "${1:-}" in
  '') ;;
  # Re-run the active slot's own image with a freshly pushed runtime bundle
  # (secrets-receive.sh redeploy), even when it is already healthy.
  --redeploy-active) REDEPLOY_ACTIVE=1 ;;
  *) usage ;;
esac
SECRETS_DIR="${BOM_SECRETS_DIR:-/run/bom-secrets}"
# Non-secret runtime flags (passed with -e, visible in docker inspect).
# SOCKET_CORS_ORIGIN restricts cross-origin socket connections (audit H8) —
# KEEP IN SYNC with frontend/next/lib/locales.ts (HOST_LANG + FORCE_SSR_HOSTS);
# IDN hosts use their punycode (xn--) form since browsers send that in Origin.
SOCKET_CORS_ORIGIN='https://bookofmormon.online,https://www.bookofmormon.online,https://xn--289a67xla.kr,https://libromormon.es,https://livredemormon.fr,https://buchmormon.de,https://swe.bookofmormon.online,https://sachmacmon.vn,https://xn--80aahtjpadfibw.net,https://mormonovaknjiga.si,https://tr.bookofmormon.online,https://tgl.bookofmormon.online,https://ssr.bookofmormon.online,https://ssr-kr.bookofmormon.online'
NETWORK="${BOM_DOCKER_NETWORK:-bomdocker_phpnetwork}"
GATEWAY="${BOM_GATEWAY_CONTAINER:-bookofmormon-online}"
GATEWAY_IMAGE="${BOM_GATEWAY_IMAGE:-nginx:stable-alpine}"
GATEWAY_DIR="$BASE_DIR/gateway"
TEMPLATE="$GATEWAY_DIR/default.conf.template"
CONFIG="$GATEWAY_DIR/default.conf"
STATE_FILE="$BASE_DIR/active-slot"
LOCK_FILE="$BASE_DIR/deploy.lock"
HEALTH_TIMEOUT="${BOM_HEALTH_TIMEOUT:-180}"
GATEWAY_TIMEOUT="${BOM_GATEWAY_TIMEOUT:-60}"
DRAIN_SECONDS="${BOM_DRAIN_SECONDS:-15}"
EMERGENCY_DISK_PERCENT="${BOM_EMERGENCY_DISK_PERCENT:-90}"
# Container stdout logs larger than this are truncated during the emergency
# prune. Docker's json-file driver does not rotate by default, so on a
# long-lived box these — not stale images — are what actually fill the disk.
LOG_TRUNCATE_MB="${BOM_LOG_TRUNCATE_MB:-50}"

log() {
  printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*"
}

# Best-effort deploy-outcome signal to CloudWatch (BOM/Production DeployFailed:
# 1 on any failure exit, 0 on success) so a failed deploy pages the alerts SNS
# topic instead of failing silently (audit M3). Never blocks or masks the deploy.
# Instance id from IMDS (no hardcoded id in this public repo); env override wins.
report_deploy_outcome() {
  command -v aws >/dev/null 2>&1 || return 0
  _iid="${BOM_INSTANCE_ID:-}"
  if [ -z "$_iid" ]; then
    _tok="$(curl -sf -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null || true)"
    if [ -n "$_tok" ]; then
      _iid="$(curl -sf -H "X-aws-ec2-metadata-token: $_tok" http://169.254.169.254/latest/meta-data/instance-id 2>/dev/null || true)"
    else
      _iid="$(curl -sf http://169.254.169.254/latest/meta-data/instance-id 2>/dev/null || true)"
    fi
  fi
  [ -n "$_iid" ] || return 0
  aws cloudwatch put-metric-data --region "${BOM_SM_REGION:-us-west-2}" \
    --namespace "${BOM_METRIC_NAMESPACE:-BOM/Production}" \
    --metric-data "MetricName=DeployFailed,Unit=Count,Value=$1,Dimensions=[{Name=InstanceId,Value=$_iid}]" \
    >/dev/null 2>&1 || true
}

fail() {
  log "ERROR: $*" >&2
  reported=1
  report_deploy_outcome 1
  exit 1
}

# Any other non-zero exit (a `set -e` abort) still reports DeployFailed=1, once.
# Clean exit-0 paths (lock busy, no-op) stay unreported, as before.
reported=0
trap 'rc=$?; [ "$rc" = 0 ] || [ "$reported" = 1 ] || report_deploy_outcome 1' EXIT

# Verify the image's cosign signature before deploying (audit H4, phase 2 —
# fail-closed): never run an unsigned or tampered image, even if a tag/digest was
# somehow swapped. Public key inlined (public by design); cosign is cached at
# $BASE_DIR/cosign (downloaded once, pinned). CI signs the digest in build-push.
verify_signature() {
  cosign_bin="$BASE_DIR/cosign"
  if ! [ -x "$cosign_bin" ]; then
    log "fetching cosign for signature verification"
    curl -fsSL "https://github.com/sigstore/cosign/releases/download/v3.1.3/cosign-linux-amd64" -o "$cosign_bin" 2>/dev/null \
      && chmod +x "$cosign_bin" || fail "could not obtain cosign to verify image signature"
  fi
  pub="$BASE_DIR/cosign.pub"
  cat > "$pub" <<'PUB'
-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE3IY++CXh+1TqhfmQVUt3/PzB2VAd
tY3tSQvf0FhELErHXkae8EPfJASMrERzxA3rUv3Ggl+WoT75HrdX6QMGtw==
-----END PUBLIC KEY-----
PUB
  "$cosign_bin" verify --key "$pub" "$1" >/dev/null 2>&1 \
    || fail "cosign signature verification FAILED for $1 — refusing to deploy"
  log "verified cosign signature for $1"
}

container_exists() {
  docker container inspect "$1" >/dev/null 2>&1
}

container_running() {
  [ "$(docker container inspect -f '{{.State.Running}}' "$1" 2>/dev/null || true)" = "true" ]
}

disk_used_percent() {
  df -P "$BASE_DIR" | awk 'NR == 2 { sub(/%$/, "", $5); print $5 }'
}

truncate_oversized_container_logs() {
  # Truncating a live json.log is safe: the daemon holds the fd and keeps
  # appending, and telemetry ships from the Docker API (vector.yaml uses the
  # docker_logs source), not from these files.
  freed_mb=0
  for f in $(find /var/lib/docker/containers -maxdepth 2 -name '*-json.log' -size +"${LOG_TRUNCATE_MB}"M 2>/dev/null); do
    sz_mb=$(( $(stat -c %s "$f" 2>/dev/null || echo 0) / 1048576 ))
    if : > "$f" 2>/dev/null; then
      cid=$(basename "$(dirname "$f")" | cut -c1-12)
      name=$(docker inspect -f '{{.Name}}' "$cid" 2>/dev/null | sed 's|^/||')
      log "truncated ${sz_mb}MB stdout log of ${name:-$cid}"
      freed_mb=$(( freed_mb + sz_mb ))
    fi
  done

  # Belt and braces for containers still running an image that wrote pm2 log
  # FILES. Current images send pm2 output to /dev/null (ecosystem.config.cjs),
  # so this is a no-op on them, but a slot left over from an older image can
  # still be holding gigabytes.
  for slot in bookofmormon-online-blue bookofmormon-online-green; do
    if container_running "$slot"; then
      docker exec "$slot" pm2 flush >/dev/null 2>&1 \
        && log "flushed pm2 logs in $slot" || true
    fi
  done

  log "log truncation released roughly ${freed_mb}MB"
}

emergency_prune_if_needed() {
  used="$(disk_used_percent)"
  case "$used" in
    ''|*[!0-9]*) fail "could not determine disk usage for $BASE_DIR" ;;
  esac
  if [ "$used" -lt "$EMERGENCY_DISK_PERCENT" ]; then
    return 0
  fi

  log "disk usage ${used}% is at or above ${EMERGENCY_DISK_PERCENT}%; entering emergency prune"

  # Step 1: oversized logs. Deliberately FIRST, because image pruning is the
  # weaker lever on a busy box — every image in use by a running container is
  # unprunable, so on a host running the full stack `docker system prune -a`
  # can report gigabytes "reclaimable" and free nothing. Truncating logs also
  # costs less than step 2, which gives up the rollback slot.
  truncate_oversized_container_logs
  used="$(disk_used_percent)"
  log "disk usage after log truncation: ${used}%"
  if [ "$used" -lt "$EMERGENCY_DISK_PERCENT" ]; then
    return 0
  fi

  # Step 2: give up the rollback slot and prune images. The inactive slot is the
  # only object deliberately retained for rollback; removing it unpins its
  # image. Running containers (the active app, gateway, and unrelated services)
  # are never removed by docker system prune.
  if container_exists "$next"; then
    # Never give up the rollback slot when no candidate could start anyway.
    require_runtime_bundle
    [ "$(docker container inspect -f '{{.State.Running}}' "$next")" = "false" ] \
      || fail "refusing emergency prune because inactive slot $next is running"
    log "removing inactive rollback slot $next to release its pinned image"
    docker rm "$next" >/dev/null
  fi
  docker system prune -a -f >/dev/null

  used="$(disk_used_percent)"
  log "disk usage after emergency prune: ${used}%"
  [ "$used" -lt "$EMERGENCY_DISK_PERCENT" ] \
    || fail "disk remains ${used}% full after truncating logs and pruning images; refusing image pull"
}

render_gateway_config() {
  slot="$1"
  tmp="$CONFIG.next"
  sed "s/__ACTIVE_SLOT__/$slot/g" "$TEMPLATE" > "$tmp"
  mv "$tmp" "$CONFIG"
}

restart_count() {
  _rc="$(docker container inspect -f '{{.RestartCount}}' "$1" 2>/dev/null || true)"
  case "$_rc" in ''|*[!0-9]*) _rc=0 ;; esac
  echo "$_rc"
}

wait_for_health() {
  container="$1"
  elapsed=0
  # Baseline, so restarts from before this wait (e.g. dockerd's attempts while the
  # bundle was missing after a reboot) don't count. A new candidate starts at 0.
  restarts_at_start="$(restart_count "$container")"
  while [ "$elapsed" -lt "$HEALTH_TIMEOUT" ]; do
    status="$(docker container inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container" 2>/dev/null || true)"
    case "$status" in
      healthy)
        return 0
        ;;
      unhealthy)
        docker logs --tail 100 "$container" >&2 || true
        return 1
        ;;
    esac
    # A restart during the wait means the container already exited (e.g. the
    # entrypoint's exit 78 for a missing bundle); don't wait out HEALTH_TIMEOUT.
    restarts="$(restart_count "$container")"
    if [ "$restarts" -gt "$restarts_at_start" ]; then
      log "$container restarted $((restarts - restarts_at_start)) time(s) before becoming healthy"
      docker logs --tail 100 "$container" >&2 || true
      return 1
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  docker logs --tail 100 "$container" >&2 || true
  return 1
}

gateway_status() {
  docker container inspect -f '{{.State.Status}}' "$GATEWAY" 2>/dev/null || true
}

# docker exec into the gateway; `apply_gateway_config quiet` hides nginx's own
# output (used on restore paths) while keeping this script's log lines.
gw_exec() {
  if [ "$GW_QUIET" = 1 ]; then
    docker exec "$GATEWAY" "$@" >/dev/null 2>&1
  else
    docker exec "$GATEWAY" "$@"
  fi
}

# Apply the rendered $CONFIG to the existing gateway. A gateway that is not
# "running" (State.Running stays true while it is "restarting") can't be exec'd
# into: after a reboot it crash-loops because its upstream (the dead active slot)
# does not resolve. Restart it on the new config and wait until nginx -t passes.
# A failed exec reload on a running gateway falls through to the same restart.
apply_gateway_config() {
  GW_QUIET=0
  [ "${1:-}" = quiet ] && GW_QUIET=1
  gw_state="$(gateway_status)"
  if [ "$gw_state" = running ]; then
    if gw_exec nginx -t && gw_exec nginx -s reload; then
      return 0
    fi
    log "gateway $GATEWAY reload failed; restarting it on the rendered config"
  else
    log "gateway $GATEWAY is ${gw_state:-unknown}; restarting it on the rendered config"
  fi
  docker restart "$GATEWAY" >/dev/null || return 1
  gw_elapsed=0
  while [ "$gw_elapsed" -lt "$GATEWAY_TIMEOUT" ]; do
    if [ "$(gateway_status)" = running ] && docker exec "$GATEWAY" nginx -t >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
    gw_elapsed=$((gw_elapsed + 2))
  done
  log "gateway $GATEWAY did not come up within ${GATEWAY_TIMEOUT}s"
  return 1
}

active_is_healthy() {
  [ -n "$active" ] && container_running "$active" \
    && [ "$(docker container inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$active" 2>/dev/null || true)" = healthy ]
}

# Restore target is dead (e.g. after a reboot): never remove the candidate, the
# only slot that may still serve. Leave the gateway on it and record it as active
# so the next deploy does not stop it as an "unexpectedly running inactive slot".
keep_candidate() {
  log "active $active is not healthy; leaving gateway on $next"
  printf '%s\n' "$next" > "$STATE_FILE.next"
  mv "$STATE_FILE.next" "$STATE_FILE"
}

verify_gateway() {
  docker exec "$GATEWAY" wget -q -T 15 -O /dev/null http://127.0.0.1:8200/robots.txt
  docker exec "$GATEWAY" wget -q -T 15 -O /dev/null http://127.0.0.1:5005/health
}

# Runtime config lives only in RAM, pushed from homeserver (scripts/bom-secrets-push.sh).
# After an EC2 reboot it is empty until homeserver re-pushes; refuse rather than start a broken slot.
require_runtime_bundle() {
  [ -s "$SECRETS_DIR/MYSQL_PASSWORD" ] \
    || fail "runtime config not present in $SECRETS_DIR; run scripts/bom-secrets-push.sh push on homeserver"
}

mkdir -p "$BASE_DIR" "$GATEWAY_DIR"
[ -r "$TEMPLATE" ] || fail "missing gateway template: $TEMPLATE"

exec 9>"$LOCK_FILE"
if [ "$REDEPLOY_ACTIVE" = 1 ]; then
  # A redeploy carries a new bundle; dropping it would leave the old config running.
  flock -w 900 9 || fail "lock busy; redeploy not applied"
elif ! flock -n 9; then
  log "another deployment is already running"
  exit 0
fi

active=""
if [ -s "$STATE_FILE" ]; then
  active="$(sed -n '1p' "$STATE_FILE")"
fi

case "$active" in
  bookofmormon-online-blue) next="bookofmormon-online-green" ;;
  bookofmormon-online-green) next="bookofmormon-online-blue" ;;
  *) fail "missing or invalid active slot; run migrate-blue-green.sh first" ;;
esac

# --redeploy-active: re-pull and re-verify (cosign) the reference the active slot
# was started from. Only a digest reference is accepted, so the redeploy runs the
# same image (a mutable tag could resolve to a different one); otherwise deploy via CI.
# This mode never takes the no-op exit, so require the bundle before prune/pull.
if [ "$REDEPLOY_ACTIVE" = 1 ]; then
  require_runtime_bundle
  IMAGE="$(docker container inspect -f '{{.Config.Image}}' "$active")" \
    || fail "cannot read the image of active slot $active for --redeploy-active"
  case "$IMAGE" in
    *@sha256:*) ;;
    *) fail "active slot image is not pinned by digest ($IMAGE); deploy via CI instead" ;;
  esac
  # After a reboot the active slot could not start (its bind source was gone).
  # Bring it back first so the site is up within seconds; blue/green then proceeds.
  if container_exists "$active" && ! container_running "$active"; then
    if docker start "$active" >/dev/null && wait_for_health "$active"; then
      log "restarted active slot $active after runtime config restore"
      # Pull the gateway out of crash-loop backoff now rather than on its next retry.
      if container_exists "$GATEWAY"; then
        render_gateway_config "$active"
        apply_gateway_config || log "gateway $GATEWAY not yet serving $active; the switch below retries"
      fi
    else
      log "active slot $active did not recover on start; continuing with the redeploy"
    fi
  fi
  log "redeploying active image $IMAGE with the current runtime bundle"
fi

# A retained rollback slot must stay down across Docker daemon and host
# restarts. Normalize older slots before a no-op exit and after every drain.
if container_exists "$next"; then
  if container_running "$next"; then
    log "stopping unexpectedly running inactive slot $next"
    docker stop --time 30 "$next" >/dev/null
  fi
  docker update --restart=no "$next" >/dev/null
fi

# Reclaim disk BEFORE the pull. The root volume is small and a full pull can
# otherwise fail with "no space left on device" mid-layer. Pruning here (not just
# after the switch) is safe: image prune -a keeps every image referenced by any
# running OR stopped container, so both live slots and the retained rollback slot
# survive — rollback is pinned by the stopped slot's container, not by image age.
# That is also why the age filter below is NOT the thing protecting rollback, and
# why the unfiltered dangling prune beneath it is safe.
log "reclaiming disk before pull"
docker builder prune -af >/dev/null 2>&1 || true
# Untagged orphans first, with NO age filter. Each deploy leaves the previous
# image untagged once its slot is reused, so on a day with several deploys the
# 24h sweep below matches none of them and disk climbs ~1GB per deploy — enough
# to reach the 90% guard, which reclaims space by GIVING UP THE ROLLBACK SLOT.
# A dangling image is by definition referenced by no container, and the retained
# rollback is pinned by its stopped container, so this cannot touch it: measured
# on prod, 9 dangling images pruned to 2 and both live slots' images survived.
docker image prune -f >/dev/null 2>&1 || true
docker image prune -a -f --filter 'until=24h' >/dev/null 2>&1 || true
emergency_prune_if_needed

log "pulling $IMAGE"
docker pull "$IMAGE"
verify_signature "$IMAGE"
desired_image="$(docker image inspect -f '{{.Id}}' "$IMAGE")"

if [ -n "$active" ] && container_running "$active"; then
  active_image="$(docker container inspect -f '{{.Image}}' "$active")"
  active_health="$(docker container inspect -f '{{.State.Health.Status}}' "$active" 2>/dev/null || true)"
  if [ "$REDEPLOY_ACTIVE" = 0 ] && [ "$active_image" = "$desired_image" ] && [ "$active_health" = "healthy" ]; then
    log "$active already runs the desired healthy image"
    exit 0
  fi
fi

# Before the rollback slot or the active slot is touched.
require_runtime_bundle

if container_exists "$next"; then
  log "removing inactive slot $next"
  docker rm -f "$next" >/dev/null
fi

log "starting candidate $next"
# Bound the container's json.log: Docker's default json-file driver does NOT
# rotate, and an unbounded stdout log is the other half of what filled the
# root disk (a sibling container's json.log had reached 387 MB).
# --init: pm2-runtime is PID 1 in this image and does not reap orphans, so the
# short-lived `timeout`/`sh`/`grep` children that get reparented to it piled up as
# zombies (152 after 5 days, 2026-10-30). tini as PID 1 reaps them.
docker run -d \
  --init \
  --name "$next" \
  --log-driver json-file \
  --log-opt max-size=20m \
  --log-opt max-file=3 \
  --mount "type=bind,src=$SECRETS_DIR,dst=/run/secrets,readonly" \
  -e BOM_REQUIRE_SECRETS=1 \
  -e SANDBOX=0 -e NODE_ENV=production -e BOT_SCHEDULER_ENABLED=true -e LOG_LEVEL=info \
  -e BOT_LLM_DAILY_LIMIT=40 -e BOT_LLM_HOURLY_LIMIT=15 \
  -e PORT=5005 -e APP_BASE_URL=https://bookofmormon.online -e AWS_REGION=us-west-2 \
  -e "SOCKET_CORS_ORIGIN=$SOCKET_CORS_ORIGIN" \
  --network "$NETWORK" \
  --restart always \
  --label com.centurylinklabs.watchtower.enable=false \
  "$IMAGE" >/dev/null

if ! wait_for_health "$next"; then
  docker rm -f "$next" >/dev/null 2>&1 || true
  fail "candidate $next did not become healthy; active slot was not changed"
fi
log "candidate $next is healthy"

render_gateway_config "$next"

gateway_created=0
if container_exists "$GATEWAY"; then
  if ! apply_gateway_config; then
    if active_is_healthy; then
      render_gateway_config "$active"
      apply_gateway_config quiet || true
      docker rm -f "$next" >/dev/null 2>&1 || true
      fail "gateway rejected candidate config; restored $active"
    fi
    keep_candidate
    fail "gateway rejected candidate config; kept $next because $active is not healthy"
  fi
else
  log "starting stable gateway $GATEWAY"
  docker run -d \
    --name "$GATEWAY" \
    --log-driver json-file \
    --log-opt max-size=20m \
    --log-opt max-file=3 \
    --network "$NETWORK" \
    --restart always \
    --label com.centurylinklabs.watchtower.enable=false \
    --health-cmd 'wget -q -T 10 -O /dev/null http://127.0.0.1:8200/robots.txt && wget -q -T 10 -O /dev/null http://127.0.0.1:5005/health' \
    --health-interval 15s \
    --health-timeout 12s \
    --health-retries 3 \
    --health-start-period 30s \
    -v "$GATEWAY_DIR:/etc/nginx/conf.d:ro" \
    "$GATEWAY_IMAGE" >/dev/null
  gateway_created=1
fi

if ! verify_gateway; then
  if [ "$gateway_created" -eq 1 ]; then
    docker rm -f "$GATEWAY" >/dev/null 2>&1 || true
  fi
  if ! active_is_healthy; then
    keep_candidate
    fail "gateway verification failed; kept $next because $active is not healthy"
  fi
  if [ "$gateway_created" -ne 1 ]; then
    render_gateway_config "$active"
    apply_gateway_config quiet || true
  fi
  docker rm -f "$next" >/dev/null 2>&1 || true
  fail "gateway verification failed; restored $active"
fi

tmp_state="$STATE_FILE.next"
printf '%s\n' "$next" > "$tmp_state"
mv "$tmp_state" "$STATE_FILE"
log "gateway switched to $next"

if [ -n "$active" ] && [ "$active" != "$next" ] && container_exists "$active"; then
  if container_running "$active"; then
    log "draining $active for ${DRAIN_SECONDS}s"
    sleep "$DRAIN_SECONDS"
    docker stop --time 30 "$active" >/dev/null
  fi
  # Also when it was not running (e.g. dead after a reboot): with restart=always
  # it would start alongside $next on the next dockerd restart.
  docker update --restart=no "$active" >/dev/null
  log "stopped previous slot $active (retained for rollback until the next deployment)"
fi

# Same pairing as before the pull: unfiltered for this deploy's own orphan,
# age-filtered for unused tagged service images.
docker image prune -f >/dev/null 2>&1 || true
docker image prune -a -f --filter 'until=24h' >/dev/null 2>&1 || true
reported=1
report_deploy_outcome 0
log "deployment complete"
