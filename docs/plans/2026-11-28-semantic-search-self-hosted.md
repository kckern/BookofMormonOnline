# Semantic search + RAG, fully self-hosted — decision memo (v2)

**Date:** 2026-11-28
**Status:** Advice for KC; nothing deployed, no DB/index writes, no secrets read
**Supersedes the vendor recommendation in:** `2026-11-28-semantic-search-decision.md` (its
measurements, cost tables and the shipped guards remain valid and are referenced here).
**KC's override:** "we need this all self hosted with a rag" — no Qdrant Cloud, no external
vendor for retrieval.

## TL;DR

**Build at home, push to prod, serve locally.** Re-embed the whole 157k-point corpus on the
homeserver with a small self-hosted model (**bge-small-en-v1.5, 384-d, int8 ONNX, 33 MB**),
build a Qdrant snapshot there, push it to prod over the existing outward-only SSH path, and
serve it from a **Qdrant container on the prod box configured for disk residency**
(~100–200 MB RSS, hard-capped at 400 MB, docker-network only, read-only API key). Queries are
embedded **in the backend process** with the same model (+~125 MB RSS, ~20 ms here, ~30–50 ms
on the t3a.medium). OpenAI disappears from retrieval entirely; it remains only for bot
generation. Monthly cost: 0 USD beyond electricity. Everything fails open to keyword.

The honest cost is RAM on a box with none to spare: **~250–350 MB total new resident memory**
(Qdrant + in-process model). Before KC approves, someone must read `free -m` and the PM2
recycle pattern on prod; if MemAvailable at daily peak is under ~1 GB, run the embedder as the
only new thing (verses + entity types in-process, 17 MB) and defer commentary/RAG.

## What "all self-hosted" means here (interpretation)

1. **Vector store on infrastructure KC controls.** Prod EC2 and/or the homeserver. Chosen:
   the index is *computed* on the homeserver (16 cores, 28 GB, DB tunnel, already holds the
   156,869-point Qdrant 1.19.1 index) and *served* on prod. Nothing on prod ever reaches back
   into the home network — the homeserver→prod direction is preserved exactly as the secrets
   push works today (`scripts/bom-secrets-push.sh` is an outbound SSH session from home).
2. **Embedding model self-hosted too.** Queries (search fallback, `highlight`, bot RAG) and
   corpus embedding both use a local ONNX model. No OpenAI call anywhere in retrieval. OpenAI
   stays for bot generation only (separate decision, separate budget guard, already shipped
   in `4c034d11`/`abdfa234`).
3. **Serves both existing consumers unchanged at the seam.** `searchContent()` is the only
   interface used by `resolveCandidates`/`searchGroups` (search) and by
   `retrieveDiscussionPacket`/`retrieveChunks`/`createBotRagTool` (bots). The design changes
   what sits behind that seam, not the seam.

Justification: KC's two stated concerns are vendor dependence and security model. Computing
at home and pushing a finished artifact gives the box the smallest possible new footprint
(one read-mostly container + one native library), keeps the write credential off prod, and
keeps retrieval working when the home link is down — which a live tunnel cannot.

## Verified vs assumed

Verified this session (read-only):

- **Shipped guards** (`bed7217a`): `SEARCH_SEMANTIC_ENABLED` kill switch (default off),
  `guardSemantic` timeouts (verses 3500 ms, groups 4000 ms, highlight 4000 ms), in-process
  budget 2,000/h + 20,000/day (`SEARCH_EMBED_HOURLY/DAILY`), 10-min query-embedding TtlCache
  (500 entries), `HIGHLIGHT_MAX_TEXT=1500`/`HIGHLIGHT_MAX_QUERY=200`, one JSON log line per
  run, topical UI behind the dark `topicalSearch` flag. **Bot RAG (`rag.ts`) calls
  `searchContent` directly and is NOT behind `guardSemantic`** — it has its own try/catch but
  ignores the kill switch and budget.
- Prod runs **no Redis** (commit `4c034d11`), so all guards are per-process; fine, there is
  one backend process.
- Prod image is **`node:<ver>-alpine`** (Dockerfile line 7/34). `onnxruntime-node` ships
  glibc-only prebuilt binaries (package README; no musl build) — **the in-process embedder
  will not load on the current base image** without a glibc base (`node:*-slim`) or a sidecar.
- Homeserver→prod is **SSH, outbound from home** (`bom-secrets-push.sh`, `with-prod-secrets.sh
  ssh`), and prod runs the redeploy in its own transient unit (`secrets-receive.sh`). A
  snapshot push can reuse this exact path.
- Dev Qdrant 1.19.1: 156,869 points (6,604 verse / 145,577 commentary / 3,003 narration /
  1,024 event / 431 person / 181 place / 49 page / **0 matter** — the matters adapter was
  never indexed). Snapshot API answers (`GET /collections/bom_content/snapshots` → `[]`).
  Collection is dense-1536 cosine, HNSW in RAM, no quantization. Indexer writes `lang:'en'`
  only — **the semantic index is English-only**; Korean sessions (`lang:'ko'`) filter to zero.
- **Embedder measurements** (this host, Ryzen 7 5800H, **pinned to 2 cores** with `taskset`,
  Node 24, `@huggingface/transformers` 3.8.1 + `onnxruntime-node`):

  | Model (384-d) | Load RSS | Query embed | Verse text (~70 tok) batched | Commentary (~120 tok) batched | Model file |
  |---|---|---|---|---|---|
  | **bge-small-en-v1.5 q8** | **+123 MB** (327 MB under batch load) | **20 ms** | 42 ms/text | 71 ms/text | 33 MB |
  | bge-small-en-v1.5 fp32 | +275 MB | 32 ms | 65 ms/text | 115 ms/text | 127 MB |
  | all-MiniLM-L6-v2 q8 | +126 MB | 15 ms | 29 ms/text | 35 ms/text | 22 MB |
  | multilingual-e5-small q8 | **+481 MB** | 15 ms | 47 ms/text | 83 ms/text | 113 MB |

  `node_modules` for this stack is **379 MB** (`onnxruntime-node` 208 MB incl. non-Linux
  binaries that can be pruned, `onnxruntime-web` 92 MB that is not needed server-side).
- **Brute-force cosine at 384-d** (2 cores, Node 24): all 157k fp32 = 230 MB, **140 ms/query**;
  all 157k int8 = 57 MB, 199 ms (no SIMD win in JS); verses + small types (11.8k) fp32 = 17 MB,
  **13.5 ms**; verses only 6,604 = 10 MB, 7 ms.
- Quality (web): bge-small-en-v1.5 scores **53.9** on MTEB English-v2 retrieval vs
  all-MiniLM-L6-v2 **42.9**; text-embedding-3-small's published figure is the 62.3 *overall*
  MTEB average (not retrieval-only), so a like-for-like number was not found. From memory
  (unverified): 3-small's retrieval average is in the low 50s, i.e. **bge-small is roughly at
  parity with 3-small on retrieval and far ahead of MiniLM**.

Assumed / not measurable from here:

- Prod box: t3a.medium (2 vCPU AMD EPYC ~2.5 GHz, ~3.8 GB, no swap), ~16 containers, disk near
  the prune ceiling (`docs/reference/deployment.md`, memory notes). **Per-core speed vs this
  host:** assume prod is 1.5–2× slower → 30–50 ms per query embed, 60–140 ms per text at reindex
  (irrelevant: reindex runs at home).
- **Prod MemAvailable at peak: unknown.** This is the gating number for the recommendation.
- Qdrant RAM/disk figures below are from Qdrant's documented storage model (fp32 originals on
  disk, int8 quantized copy, HNSW graph ≈ N × m × 2 × 4 B), not measured on prod. The dev
  Qdrant could not be measured under load (idle RSS 60 MB with vectors paged out).
- Scripture-domain quality of bge-small vs 3-small is **not** evaluated; MTEB is a proxy. The
  dev dry-run (step D3 below) with the 92-query probe list is where this gets checked.

## Corpus facts that drive the design

- 157k points; **commentary is 93%** (145,577 chunks of ≤600 chars). Verses + every other
  entity type together are **11.8k points**.
- At 384-d: all points fp32 = 230 MB, int8 = 57 MB; verses + small types fp32 = 17 MB.
- Reindex compute at home with bge-small q8: ~145k × 71 ms ÷ (16 cores ≈ 6–8× over the
  2-core figure) ≈ **20–40 minutes**; verses + small types ≈ 2 minutes. Cost: electricity.
- The bot RAG asks for `['verse','commentary','matter']` with `limit 12` — **commentary is the
  grounding corpus**, so any design that drops commentary drops the RAG KC asked for.

## Options

### 1. Prod-box Qdrant at 384-d + in-process small embedder — recommended

Qdrant container on prod serving a 384-d collection built at home; backend embeds queries
in-process with bge-small q8.

| | |
|---|---|
| Monthly cost | 0 USD. No instance change. CPU: ~40 ms per zero-hit query + ~10 ms Qdrant; the budget caps it at 2,000/h → ≤ ~100 CPU-seconds/hour worst case, no credit risk. |
| RAM on prod | Qdrant: 157k × 384 B (int8, `always_ram`) = 60 MB + HNSW ≈ 20 MB + process base ≈ 60–80 MB → **~150–180 MB RSS**; or with `hnsw_config.on_disk: true` and quantized vectors also on disk → **~80–100 MB RSS** + reclaimable page cache. Backend: **+~125 MB** idle (model + ORT), +~200 MB during a burst (ORT arena). Hard-cap the container at `--memory=400m`. **Total new resident: ~250–350 MB.** |
| Disk on prod | Qdrant image ~190 MB (one-time); data: 230 MB fp32 originals + 60 MB int8 + ~100 MB payload (`text`) + WAL ≈ **~450 MB**; snapshot file ~400 MB transient during restore (delete after). Backend image grows by ~110 MB (onnxruntime-node Linux-x64 binary ~70 MB after pruning other platforms + 33 MB model) **plus** the base-image switch alpine→slim (+~80 MB). Must fit under the 90% guard in `deploy-blue-green.sh`; check `df` first. |
| Attack surface | One new container (Rust; REST 6333/gRPC 6334) **bound to the docker network only, no published port**, `QDRANT__SERVICE__API_KEY` (write) + `QDRANT__SERVICE__READ_ONLY_API_KEY` (what the app gets), `QDRANT__TELEMETRY_DISABLED=true`, non-root, read-only rootfs except `/qdrant/storage`, `--log-opt` caps like the others. The write key lives only at home and is supplied per push session over SSH. In-process: one native library (ONNX Runtime) parsing a model file shipped in the image (checksum it) and tokenising user text — no new listener. Base image change to glibc is a real but modest surface change (prefer `node:<ver>-slim`, same Debian family as the vendor images already on the box). |
| Ops burden | Image updates for Qdrant (pin a digest, bump quarterly); one more thing to prune carefully. Index lifecycle is a home-side script (below). |
| Failure mode | Qdrant down/OOM-killed → `searchContent` throws → `guardSemantic`/`rag.ts` catch → keyword / no evidence. Embedder load failure at boot → must be **non-fatal**: log once, mark semantic unavailable, serve keyword. Timeouts already in place (3.5–4 s). Add a **circuit breaker**: after 5 consecutive failures skip the tier for 5 minutes so a dead Qdrant costs no latency. |
| Reindex | At home: `reindex-search.ts` → homeserver Qdrant collection `bom_content_v2` (384-d) → `POST /collections/bom_content_v2/snapshots` → `scp` over the existing push path → on prod `PUT /collections/bom_content/snapshots/upload?priority=snapshot` (or `recover` from a mounted file). Idempotent, deterministic point ids. |
| Incremental | Content edits are rare. Home-side `push-search-delta` script: re-embed changed rows (by `updated_at` or an explicit id list), write the upsert body to a file, apply to prod Qdrant through the SSH session (write key via stdin). Weekly or on-demand full snapshot as the backstop. Matters (never indexed) get picked up by the first full run. |

**Fit for the 1 GB "no Redis, one process" box:** yes if MemAvailable at peak ≥ ~1 GB today.
If it is not, use option 2 as the first step.

### 2. In-process brute force + in-process embedder (no vector DB anywhere on prod)

Packed `Float32Array` of 384-d vectors loaded at boot; cosine in a worker thread.

| | |
|---|---|
| Monthly cost | 0 USD. |
| RAM on prod | Verses + small types: **17 MB** + embedder ~125 MB. All 157k incl. commentary: 230 MB fp32 (int8 is *slower* in JS, 199 ms) — not acceptable inside the single backend process. |
| CPU | 13.5 ms/query (11.8k) here, ~25 ms on prod — fine. 140 ms (157k) here, ~250 ms on prod and it must run in a `worker_thread` or it blocks the event loop — not fine. |
| Disk | Vector file 17 MB (or 230 MB); must be hosted: baked into the image by CI from a release asset, or pushed over the SSH path like the snapshot. |
| Attack surface | Smallest: no new container, no listener. Still needs the glibc base for ORT. |
| Ops burden | **New code**: a `VectorIndex` behind `searchContent` (load, cosine top-k, type/lang filter, hashed-term sparse score + RRF to keep parity), ~250 lines + tests; a packer script at home. 1–2 days. |
| Failure mode | Pure in-process; only the embedder can fail. |
| Reindex / incremental | Repack file at home, push, restart backend (PM2) to reload — or reload on SIGHUP. |
| **What dropping commentary loses** | The 8 commentary cards on every zero-hit search (the richest supplement) and **the bot RAG's grounding corpus** (`retrieveDiscussionPacket` asks for verse+commentary+matter). With verses + entities only, bots get verses and matters but no commentary evidence. For search alone this is acceptable; for "with a RAG" it is not. |

**Two-tier variant** (hot in-process index for verses + entities; commentary via Qdrant) is
exactly option 1 with extra code — the in-process tier buys ~10 ms and nothing else once
Qdrant is on the box. Not worth two code paths. Option 2 is the **fallback plan if prod RAM
cannot take Qdrant**, and the **first increment** in the rollout regardless (it validates the
embedder on prod with 17 MB of risk).

### 3. sqlite-vec / pgvector / MySQL-stored vectors

- **MySQL 8.0.40** (prod) has no `VECTOR` type and no ANN index (that is MySQL 9 + HeatWave);
  storing 157k × 384 floats as BLOBs and scanning in SQL is slower than option 2 and needs
  admin DDL via the tunnel. No.
- **pgvector** means a Postgres container: a second relational engine on a 3.8 GB box. No.
- **sqlite-vec** (via `better-sqlite3`): brute-force KNN with int8/binary quantization, no
  ANN; for 157k × 384 it is roughly the JS brute-force numbers with a native dependency and a
  second native build on alpine. It is a reasonable packaging of option 2's file (one `.db`
  instead of a `.bin` + sidecar metadata) but adds nothing over `Float32Array` at this size.
  Not worth the dependency.

### 4. Vector store stays on the homeserver behind an outward-initiated tunnel

Homeserver opens `ssh -R 6333:127.0.0.1:6333 prod` (or a WireGuard/cloudflared equivalent);
prod backend queries `127.0.0.1:6333`.

- **Security model:** the *connection* is outward-initiated, but the *data path* is prod →
  homeserver. A compromised prod process gets a live socket into a home-LAN host's Qdrant
  API. Mitigations (read-only API key, dedicated SSH user with `PermitListen`, Qdrant bound to
  the tunnel only) reduce but do not remove a persistent inbound-capable channel — which is
  the thing KC's model exists to prevent. The 2026-10-31 RCE is the exact scenario.
- **Latency:** residential upload RTT + 1 verse query + 7 group queries ≈ +100–300 ms.
- **Failure mode when the home link is down:** every zero-hit search waits for the 3.5 s
  timeout before falling back (the circuit breaker above would cut that to one failure per 5
  min). Bot RAG degrades to no evidence. Fails open, but slowly and often (home power/ISP).
- **Cost/RAM on prod:** 0 — its only merit.

**Not recommended.** Use the homeserver for *computing* the index and *pushing* it, which is
the same direction as every other prod operation today.

### 5. Alternatives considered and set aside

- **Embedding sidecar container** instead of in-process ORT: isolates the native library and
  keeps the alpine base, costs ~150 MB RSS of its own, one more container (17), one more
  docker-network listener. Pick this only if the base-image switch is refused.
- **multilingual-e5-small** for Korean semantic search: +481 MB RSS — not on this box. Korean
  keeps keyword `LIKE` over `lds_scriptures_translations`; revisit if the box ever grows.
- **Keeping text-embedding-3-small vectors** and only self-hosting Qdrant: violates (b) and
  keeps the per-query OpenAI dependency; and 1536-d is 4× the RAM/disk of 384-d for no
  measurable retrieval gain over bge-small. No.

## What must change in code because the embedder becomes local

- `backend/src/search/embed.ts`: provider switch `SEARCH_EMBED_PROVIDER=local|openai`
  (default `local`). Local path: lazy-load `@huggingface/transformers` `feature-extraction`
  pipeline with `{ dtype: 'q8', device: 'cpu' }`, `pooling: 'cls'`, `normalize: true`,
  **query prefix** `"Represent this sentence for searching relevant passages: "` for bge
  queries (not for documents). Set ORT intra-op threads to 1 (`session_options.intraOpNumThreads`)
  so a burst cannot starve Next/CRA on 2 vCPU. Load failure → `semanticAvailable=false`, log
  once, never throw at boot.
- `backend/src/search/qdrant.ts`: `DENSE_SIZE` from config (`SEARCH_EMBED_DIM`, 384);
  `COLLECTION` from config (`SEARCH_COLLECTION`, default `bom_content_v2`) so the 1536-d dev
  collection can coexist during the switch; `ensureCollection` adds
  `quantization_config: { scalar: { type: 'int8', always_ram: true } }` and
  `vectors.dense.on_disk: true` (and optionally `hnsw_config.on_disk: true`).
- `backend/src/search/guard.ts`: the budget no longer protects dollars; it protects CPU.
  Keep it (rename the log event to `semantic.cpu_budget_exhausted` or leave as is), **add a
  concurrency limiter** (max 2 in-flight embeds, queue ≤ 20, overflow → throw → keyword),
  and a **circuit breaker** on consecutive Qdrant failures. `units: 3` on highlight stays.
- `backend/src/graphql/resolvers/searchhist.ts` `highlight`: with a local model a highlight
  call is 20–60 span embeds ≈ 1–2.5 s of prod CPU. Keep it **off in prod** (`SEARCH_HIGHLIGHT_ENABLED`,
  default off) until spans are precomputed or the cap drops to ~400 chars.
- `backend/src/bots/mastra/rag.ts`: route `searchContent` calls through `guardSemantic` (or at
  least `semanticEnabled()` + a timeout) so the kill switch and budget cover the bots too.
- `backend/scripts/reindex-search.ts`: accept `--types`, `--since`, `--collection`; print the
  per-type counts (as measured here via `points/count`) at the end. New `backend/scripts/
  push-search-snapshot.sh` (home side) and a receive step on prod mirroring `secrets-receive.sh`.
- `Dockerfile`: base `node:<ver>-slim`; `npm ci` then prune `onnxruntime-node/bin` to
  `linux/x64` only and drop `onnxruntime-web`; copy the model files into the image
  (`/app/models/bge-small-en-v1.5/`) with `env.allowRemoteModels=false` so prod never fetches
  from Hugging Face. Verify image size delta in CI before merging.
- Env allowlists: add `SEARCH_EMBED_PROVIDER`, `SEARCH_EMBED_DIM`, `SEARCH_COLLECTION`,
  `SEARCH_HIGHLIGHT_ENABLED` to `scripts/load-infisical-env.sh`; `OPENAI_EMBED_API_KEY` becomes
  unused (remove from the bundle after cutover).
- Tests: `embed.test.ts` with a stubbed pipeline; `guard.test.ts` for limiter + breaker;
  `qdrant` ensureCollection config; `candidates.test.ts` unchanged.

## Recommendation and rollout

**DO IT THIS WAY:** option 1, reached through option 2 as the first prod increment, with the
homeserver as the only place embeddings of the corpus are ever computed.

### Dev-only work (no KC approval, no prod change)

- **D1. Local embedder behind the seam** (code above). Dev `bom-greenfield` gets
  `SEARCH_EMBED_PROVIDER=local`, `SEARCH_SEMANTIC_ENABLED=1`. Unit tests green.
- **D2. Reindex into dev Qdrant as `bom_content_v2`** (384-d, quantized, on-disk) with the
  local model, all 8 types incl. matters. Record wall time, per-type counts, Qdrant RSS under
  load (`/metrics` `memory_active_bytes`, `ps` RSS) and `du` of the collection dir — these
  replace the formula estimates above.
- **D3. Quality gate.** Re-run the 92-query probe (17 misses in the earlier memo) and the
  bot's `retrieveDiscussionPacket` on 5 recent discussion requests; eyeball top-5 for the 17
  conceptual misses vs the OpenAI-indexed `bom_content` (still present on dev — switch
  `SEARCH_COLLECTION`/`SEARCH_EMBED_PROVIDER` to compare side by side). Decide bge-small vs
  fp32 vs MiniLM from this, not from MTEB.
- **D4. Snapshot rehearsal on dev.** `POST .../snapshots`, size it, restore into a *second*
  throwaway Qdrant container on the homeserver with the exact prod flags (`--memory=400m`,
  non-root, read-only rootfs, API keys, no published port), query it through the backend.
  Measure cold-query latency with `hnsw_config.on_disk` on vs off.
- **D5. Image build.** Dockerfile on slim base; CI build; report size delta. Boot the image
  locally with no Qdrant reachable and with the model file missing — both must come up and
  serve keyword search.
- **D6. Guards for the local world:** concurrency limiter, circuit breaker, bots behind the
  kill switch, highlight flag default off. Log lines already exist; add `provider` and
  `collection` fields.

### Prod changes (need KC)

- **P0 — Approval items.** (i) Base image alpine→slim (+~190 MB image incl. ORT + model);
  (ii) a `bom-qdrant` container (image digest-pinned, `--memory=400m`, docker network only,
  two API keys, telemetry off) — **only after `free -m`/`df -h` on prod are read and
  recorded in this doc**; (iii) bundle keys `QDRANT_URL=http://bom-qdrant:6333`,
  `QDRANT_API_KEY=<read-only>`, `SEARCH_EMBED_PROVIDER=local`, `SEARCH_COLLECTION`,
  `SEARCH_SEMANTIC_ENABLED` (start 0); (iv) a disk budget: ~450 MB data + ~400 MB transient
  snapshot. Spend: 0 USD.
- **P1 — Embedder only, dark.** Deploy the slim image with `SEARCH_SEMANTIC_ENABLED=0`. Watch
  backend RSS and PM2 restarts for 24 h (host metrics timer). This isolates the base-image and
  ORT risk from the Qdrant risk.
- **P2 — Option 2 slice, on.** Ship the 17 MB verses+entities packed file (if built in D1 as
  the `VectorIndex` fallback) *or* skip straight to P3 if RAM headroom was comfortable in P1.
  Flip `SEARCH_SEMANTIC_ENABLED=1`. Zero-hit searches now return verses + people/places/
  matters/narration/events/pages cards, no commentary yet, bots get verse+matter evidence.
- **P3 — Qdrant on the box.** Start `bom-qdrant`, push the snapshot from home over SSH,
  recover, verify `points/count` per type with the read-only key, point `QDRANT_URL` at it,
  redeploy. Watch 48 h: `semantic` log outcomes (ok/timeout/error/budget), p95 ms, Qdrant RSS,
  OOM kills (`docker inspect` `OOMKilled`), disk, NPM 5xx alarm. Review two bot posts for
  grounding tone.
- **P4 — Steady state.** Weekly (or on-edit) delta push from home; monthly full snapshot;
  Qdrant image bump quarterly. Remove `OPENAI_EMBED_API_KEY` from the bundle.

### Kill switch and rollback

- `SEARCH_SEMANTIC_ENABLED=0` in the bundle → push-redeploy (established path): semantic tier
  and bot RAG retrieval skip instantly; keyword search unaffected.
- `docker stop bom-qdrant`: every semantic call fails fast (connection refused) and the
  circuit breaker silences the tier; nothing else notices.
- Image problem: `ops/production/rollback-blue-green.sh` to the previous (alpine) slot.
- Data: MySQL is the system of record; the index is rebuildable at home in ~30 minutes for
  the price of electricity; the dev 1536-d collection stays until P3 is boring.

### If RAM headroom turns out to be too small for Qdrant

Stop at P2: verses + all non-commentary entity types in-process (17 MB), local embedder,
no Qdrant on prod. Commentary cards and commentary RAG evidence wait for a bigger box or a
second small host; the keyword improvements from the first memo (any-order AND, stemming,
synonyms, matters-as-topical-layer) still apply and shrink the semantic tier's share.

## Sources

- bge-small-en-v1.5 vs all-MiniLM-L6-v2 MTEB English-v2 retrieval (53.86 vs 42.92):
  https://supermemory.ai/blog/best-open-source-embedding-models-benchmarked-and-ranked/
- all-MiniLM-L6-v2 retrieval 41.95 (model metadata): https://huggingface.co/spaces/Nymbo/MTEB-Arena/raw/main/model_meta.py
- text-embedding-3-small 62.3 overall MTEB (not retrieval-only): https://vercel.com/ai-gateway/models/text-embedding-3-small/about
- onnxruntime-node prebuilt platforms (no musl): https://npmjs.com/package/onnxruntime-node
- musl/glibc build issue in ONNX Runtime: https://github.com/microsoft/onnxruntime/issues/24264
- Qdrant Cloud pricing/free tier (for the superseded option): https://qdrant.tech/pricing/
