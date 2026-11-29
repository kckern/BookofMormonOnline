# Plan: close the container path to the instance role (IMDS hop limit)

Status: SHELVED 2026-11-28 (KC: "forget IMDS"). The count-only firewall rules were removed; nothing on prod was changed. Kept for reference if the risk is revisited. Prior status: PARTLY STARTED. Steps 1 and 4 need an IAM-capable identity (the ops identity is denied); the stopgap below is in observation. Written after the 2026-10-31 Next RCE incident.

## Problem

The prod EC2 instance allows two network hops to the metadata service (hop limit 2), so any
container can fetch the instance role's credentials. Confirmed 2026-11-28: a PUT for an IMDSv2
token from inside the app container returns 200.

A shell in any container (the incident did exactly this, via the Next RCE) can therefore take the
instance role, which is broader than the app needs: it also carries the SSM agent's permissions and
whatever else was attached to the host over time. The app does not need most of it.

What the app actually uses AWS for (the SDK default credential chain, no explicit keys):

| Code | Service |
|---|---|
| `backend/src/media/s3.ts`, `backend/src/media/fax/cache.ts` | S3 (uploads, fax cache) |
| `backend/src/mail/adapters/ses.ts` | SES send |
| `backend/src/mail/adapters/sesEvents.ts` | SES delivery events (SQS) |
| deploy-time CloudFront invalidation | CloudFront |

The host itself (SSM agent, `deploy-blue-green.sh`, `publish-host-metrics.sh`) also uses IMDS, but
from the host network namespace, so it is unaffected by a hop limit of 1.

## What this does and does not buy

Be honest about the limit: an attacker with code execution inside the app container can use
whatever AWS permissions the app has, by any mechanism. Moving credentials from IMDS to env does
not hide them from that attacker. The gains are:

1. Other containers on the box (php/Scripture Guide, sphinx, sendy, vector, cloudflared) stop
   inheriting the app's role. Those are third-party images we cannot harden.
2. The app's credentials shrink to the four services above, instead of the whole instance role.
3. They become revocable and rotatable independent of the instance.

## Recommended design

**A dedicated IAM user for the app, keys delivered through the existing RAM-only path, then hop
limit 1.**

1. Create IAM user `bom-app-runtime` (no console, one access key). Policy, least privilege:
   S3 on the one media bucket (Get/Put/Delete on the specific prefixes the code touches), `ses:SendEmail`
   and `ses:SendRawEmail` on the verified identity, SQS receive/delete on the one events queue,
   CloudFront `CreateInvalidation` on the one distribution. Derive the exact prefixes from CloudTrail
   (last 90 days) before finalizing, so nothing breaks.
2. Put `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in Infisical prod `/bom-runtime`. The existing
   `bom-secrets-push.sh` delivers them to tmpfs and the entrypoint exports them. The SDK default
   chain prefers env credentials over IMDS, so no code change is expected. Verify this against the
   SDK version in use before relying on it.
3. Redeploy (`push-redeploy`). Confirm in logs that S3, SES and SQS calls succeed using the user,
   not the role (CloudTrail `userIdentity.type` shows `IAMUser`).
4. Set the instance's metadata options to hop limit 1 (keep IMDSv2 required). Needs an identity
   allowed `ec2:ModifyInstanceMetadataOptions`; the day-to-day ops identity is denied it.
5. Re-run the container test: the token PUT must time out from inside every container and still
   succeed from the host.
6. Remove from the instance role every permission step 1 moved to the user.

## Rollback

Hop limit is one API call to put back to 2, and takes effect immediately. Removing the env keys and
redeploying makes the SDK fall back to IMDS. Do step 4 only after step 3 is proven, and keep the
old policy attached until step 6.

## Alternatives considered

- **Firewall rule dropping container traffic to the metadata address except from the app.**
  Cheaper, no new credentials, but fragile across Docker restarts and the app still keeps the
  full instance role. Reasonable stopgap if step 1 slips.
- **A host-side credentials proxy (ECS-style endpoint).** Same blast radius as today for the app;
  adds a moving part. Rejected.
- **IAM Roles Anywhere / OIDC federation.** Short-lived credentials, but needs a certificate or token
  source on the box and more infrastructure than a single-instance deployment justifies. Revisit if
  the deployment grows.

## Open questions for KC

- Who runs steps 1 and 4? They need an IAM-capable identity; the ops identity cannot do either.
- Accept long-lived keys (RAM-only, rotatable via `push-redeploy`) in exchange for the narrower scope?

## Stopgap in progress (2026-11-28): count, then block, non-app containers

No IAM needed. Count-only rules (`imds-count`, no drop, no traffic change) were added to the host's
`DOCKER-USER` chain for the three Docker networks, so we can see which networks reach the metadata
address before blocking anything. The Scripture Guide PHP containers are a do-not-touch dependency
and may use the default SDK chain with no env vars (the app itself sets only `AWS_REGION`), so a blind
block could break them.

- Read the counters: `sudo iptables -L DOCKER-USER -n -v | grep imds` (packets per network).
- Sanity-checked: a test request from the app container moved the app network's counter from 0 to 5.
- The rules are runtime-only (lost on reboot). That is acceptable for observation.
- **Decision rule:** after at least 24 to 48 hours, if the two non-app networks are still at 0 packets,
  add `DROP` rules for them and persist them (systemd unit or netfilter-persistent). That stops every
  non-app container from reaching the instance role without touching the app. If either network is
  nonzero, find out which container before deciding.
- Remove: `sudo iptables -D DOCKER-USER ...` with the same arguments (see `iptables -S DOCKER-USER`).
