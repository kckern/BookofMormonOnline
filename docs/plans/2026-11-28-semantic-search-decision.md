# Semantic (Qdrant) search fallback in production — decision memo

**Date:** 2026-11-28
**Status:** Advice for KC; nothing deployed, nothing written to any DB
**Superseded 2026-11-28:** KC overrode the vendor recommendation ("all self hosted with a rag") — see `2026-11-28-semantic-search-self-hosted.md`; the measurements and guards here remain valid.
**Related:** `docs/superpowers/specs/2026-06-17-keyword-first-search-design.md`, `2026-06-16-hybrid-search-rag-qdrant-design.md`, `2026-08-06-advanced-topical-search-design.md`

## TL;DR

**Do it, but not as a Qdrant container on the prod box.** Turn the already-built semantic
tier on against a **Qdrant Cloud free-tier cluster** (0 USD, 0 RAM on the t3a.medium, no new
container, no new inbound port), reindexed **from the dev host** for about **0.40 USD one-time**.
Before that, ship three small guards the code does not have today (timeouts, a cap on the
`highlight` resolver, an embed budget breaker) and a one-line kill switch. If KC does not want
any vendor dependency, the fallback alternative is an in-process brute-force index for verses
(39 MB RAM, 20 ms/query, measured) — more code, no service anywhere.

Independently of the above, **fix the visible defect first**: the "Everything" toggle on
`/search` is shipped in the UI and (as far as can be verified from here) always fails in prod
with the "Topical search is unavailable" toast, because nothing vector-backed is configured.

## What was verified vs assumed

Verified (read-only, this session):

- Code: `backend/src/search/*`, `backend/src/data/loaders/searchhist.ts`,
  `backend/src/graphql/resolvers/searchhist.ts`, frontend `views/Search/*`. The keyword tier is
  a MySQL `LIKE '%q%'` over verses 31103–37706 (6,604 verses), capped at `VERSE_CAP=100`. The
  semantic tier runs **only** when keyword returns zero verses (or `mode=rich`), via
  `searchContent` → OpenAI `text-embedding-3-small` (1536-d) + Qdrant RRF of dense + hashed-term
  sparse vectors, then `searchGroups` (7 entity types, 8 cards each). All failures are caught
  and degrade to empty/keyword results (`resolveCandidates`, `searchGroups`, `highlightResolver`).
- `SEARCH_BACKEND` is read in `config.ts` but **no longer gates anything**; the gate is purely
  "is `OPENAI_EMBED_API_KEY` set and is Qdrant reachable at `QDRANT_URL`".
- `origin/prod` and `dev` are **identical** for every search file (frontend + backend + SDL);
  the `mode=rich` toggle, banner, and toast are in prod source.
- Dev backend (`bom-greenfield`) has **none** of `OPENAI_EMBED_API_KEY`, `QDRANT_URL`,
  `SEARCH_BACKEND` in its runtime env; every zero-keyword query logs
  `[search] semantic fallback failed: OPENAI_EMBED_API_KEY is required` (7 such lines in the last
  20 min, all mine). So the fallback is dark on dev too.
- Dev Qdrant 1.19.1 at 127.0.0.1:6333 holds the real index: **156,869 points** = 6,604 verses,
  145,577 commentary chunks, 3,003 narration, 1,024 events, 431 people, 181 places, 49 pages,
  **0 matters** (adapter exists, never reindexed → the dev index is stale). Collection config:
  dense 1536 cosine, HNSW m=16 in RAM, `on_disk_payload`, **no quantization**. Idle RSS 60 MB
  (vectors are mmapped and paged out on the 28 GB dev host; this is not a prod-RAM estimate).
- Sampled text sizes from the index: verses avg 215 chars (~55 tokens), commentary chunks avg
  481 chars (~120 tokens).
- Pricing (web, official OpenAI page): `text-embedding-3-small` = **0.02 USD / 1M tokens**.
  Qdrant Cloud free tier (official pricing + docs pages): **1 GB RAM, 4 GB disk, 0.5 vCPU,
  1 node, no card, "free forever"**; a third-party page claims pausing after 7 idle days
  (unverified).
- Brute-force cosine in Node 24 (measured here, random data): 6,604×1536 fp32 = 39 MB,
  **19.6 ms/query**; verses + all non-commentary types (11.8k) = 69 MB, 27 ms; all 157k points
  at 512 dims = 307 MB, 145 ms; at 256 dims = 153 MB, 59 ms.
- Backend rate limit: `@fastify/rate-limit` 300 req/min keyed on `request.ip`, loopback
  allow-listed (`backend/src/index.ts:140`). No `trustProxy` found in `index.ts` — whether
  `request.ip` is the real client or NPM's container IP is **unverified** (matters for abuse
  controls, see Q3). Prod NPM has `bom_req_all` 60 r/m for crawler tiers and a search
  concurrency cap of 2 (memory note, not re-verified).
- The `highlight(query, text)` GraphQL query embeds **arbitrary caller-supplied text** with no
  length cap (`highlight.ts`, `searchhist.ts:148`). See Q3.
- Prod deploy passes no `QDRANT_URL`; runtime config comes from the RAM-only secrets bundle
  (`ops/production/README.md`). `docs/plans/2026-10-31-ram-only-runtime-secrets.md` lists
  `OPENAI_EMBED_API_KEY` as an expected bundle key — so prod **may already hold an embed key**
  (not verified; I did not read prod secrets).
- Bot scheduler (`backend/src/bots/scheduler.ts` → `retrieveDiscussionPacket` → `searchContent`)
  also depends on the vector store; in prod it currently degrades to no retrieved evidence.

Assumed / not measurable from here:

- Prod box: t3a.medium, 2 vCPU, ~3.8 GB RAM, no swap, ~16 containers, 34 GB root with little
  free (from `docs/reference/deployment.md` and memory notes). Not re-measured.
- **Real zero-result rate in prod.** No search query is logged anywhere I can reach: the
  backend logs no search telemetry on success, NPM access logs see only `POST /graphql`, and
  there is no search-log table. The frontend route `/search/<term>` would appear in NPM/Next
  access logs on prod (VictoriaLogs), but I did not open a prod session for this.
- Qdrant memory formulas (below) are from Qdrant's documented model, not measured on prod.

## Q1. Is it worth it? How often does keyword return zero verses?

Measured proxy: I ran 92 realistic queries against the live dev `searchAll` (same code and DB
as prod). **17 of 92 (18%) returned zero verses.** The sample is hand-made and skewed toward
conceptual phrasing, so treat it as an upper-middle estimate; a real-traffic figure is likely
5–15%, dominated by one- and two-word queries that do hit.

The zero-hit queries split into two kinds, and the split matters:

| Zero-hit query | Why keyword fails | Fixable without vectors? |
|---|---|---|
| `iron rod` | text says "rod of iron" | yes (any-order AND) |
| `stripling warriors`, `2000 stripling warriors` | text says "stripling soldiers" | synonym list |
| `captain moroni` | words never adjacent | any-order AND |
| `tithing` | text says "tithes"/"tithe" | stemming / prefix |
| `forgiving others`, `forgiveness of enemies` | "forgive" exists; "enemies" far away | partly (stem + AND) |
| `agency`, `free agency`, `scripture study`, `second coming`, `spirit world`, `christ visits americas` | modern vocabulary, not in text | **no** — semantic/topical |
| `pride cycle`, `overcoming temptation`, `dealing with anxiety`, `how to get an answer to prayer` | conceptual | **no** — semantic/topical |

Roughly **half** of the zero-hit sample is a keyword-matching deficiency (substring-of-the-whole-phrase,
no stemming, no word-order freedom). The other half is what embeddings genuinely buy, and for
those the fallback also returns people/places/commentary/narration/events/matters cards,
which the keyword tier never shows.

Also note the latency facts from the spec and probes: keyword ≈ 100–300 ms; semantic
fallback ≈ 0.5–0.8 s warm (one embed round-trip + 8 Qdrant queries). Acceptable for a
zero-result page.

**Verdict:** moderate, real benefit — mostly to the 5–15% of searches that currently show an
empty page, plus it un-breaks the shipped "Everything" toggle and grounds the bots. Not worth
destabilising the prod box for; worth doing if it costs ~0 USD and 0 RAM on the box, which it can.

## Q2. Cheapest, safest deployment on a 3.8 GB no-swap box

Index size facts: 156,869 points × 1536 × 4 B = **964 MB** of fp32 dense vectors; payload
(`text`) ≈ 80–100 MB; HNSW graph ≈ 20–30 MB; sparse index small. Verses alone are 6,604 ×
1536 × 4 B = **39 MB**. Commentary (145,577 chunks) is 93% of everything.

| Option | USD/mo | RAM on prod box | Disk on box | Attack surface | Ops burden | Fail mode |
|---|---|---|---|---|---|---|
| **A. Qdrant container on the host** (as on dev, fp32 in RAM) | 0 | ~1.1–1.3 GB (vectors + HNSW + payload cache + ~60 MB base) → **not viable** on 3.8 GB no-swap | ~1.5 GB data + ~200 MB image | new service on the compromised-once host; REST 6333 + gRPC 6334 on the docker network; patch cadence | image updates, disk pressure (box already at the prune ceiling) | catch → keyword (code already does this) |
| A'. Same, `on_disk: true` + scalar int8 quantization `always_ram` | 0 | ~350–450 MB (241 MB int8 + HNSW + base) — fits but eats the headroom the PM2 recycles already need | ~1.6 GB (fp32 originals stay on disk) | same as A | same as A, plus quantization tuning | same |
| **B. Qdrant Cloud free tier** (1 GB RAM / 4 GB disk) | **0** (no card) | **0** | 0 | outbound HTTPS to a vendor + one API key in the secrets bundle; no inbound change | create cluster, paste 2 secrets, reindex from dev; vendor could change free tier | timeout/catch → keyword (needs the timeout guard below) |
| **C. No vector DB: in-process brute force** (verses, or verses + small types) | 0 | 39–69 MB inside the backend process | 0 (vectors fetched at boot from S3/release asset, or shipped in image) | none new (OpenAI already used by bots) | **new code** (~200 lines + tests), a place to host a 40–70 MB vector file, a build step | pure in-process; no network fail mode except the embed call |
| C'. Brute force over all 157k incl. commentary | 0 | 153 MB @256-d or 307 MB @512-d (requires re-embedding with `dimensions`) | 0 | none new | same as C + 59–145 ms/query CPU on 2 vCPU | same |
| D. Sparse-only / BM25 improvements (no embeddings) | 0 | 0 | 0 | none | SQL/tokeniser work | n/a |

Fit check for B: fp32 vectors in RAM (964 MB) do **not** fit a 1 GB cluster. Configure the
collection with `vectors.dense.on_disk: true` and `quantization_config: { scalar: { type: int8,
always_ram: true } }` → RAM ≈ 241 MB + HNSW ≈ 25 MB + overhead ≈ **~350 MB**; disk ≈ 964 MB
originals + 241 MB quantized + ~100 MB payload + WAL ≈ **~1.5 GB of 4 GB**. Comfortable.
Because `ensureCollection()` only creates the collection when it is missing, the collection
can be created with this config **via one curl/UI step and zero code change** before the
reindex runs.

Recommendation order: **B now** (reuses 100% of the built code, reversible in one redeploy),
**C as the documented exit** if the vendor dependency is unwanted or the free tier changes
(the deterministic reindex makes migrating a 0.40 USD, 20-minute job), **A/A' never** on this
box.

## Q3. Embedding and query cost; abuse controls

One-time reindex (text-embedding-3-small at 0.02 USD/1M tokens, lengths measured above):

| Type | Units | ~tokens each | Tokens | USD |
|---|---|---|---|---|
| verses | 6,604 | 55 | 0.36 M | 0.007 |
| commentary chunks | 145,577 | 120 | 17.5 M | 0.35 |
| narration/events/people/places/pages/matters | ~5,200 | 40–150 | ~0.5 M | 0.01 |
| **Total** | 156,869 (+ matters) | | **~18.4 M** | **~0.40 USD** |

Re-embedding everything at 512 dims (option C') costs the same ~0.40 USD. Ongoing reindex
cost is only for changed rows (deterministic ids; upsert), i.e. cents.

Per-query cost: one embed of the query (~10 tokens) = **0.0000002 USD**; Qdrant Cloud free
= 0. A million abusive zero-hit searches ≈ 0.20 USD. **Cost is not the exposure; latency,
OpenAI rate limits and the box's CPU are.** The exceptions:

1. **`highlight(query, text)` is an unbounded-cost vector.** It embeds every 1–3-clause window
   of caller-supplied `text` (roughly 3× the text's tokens, plus the query). A 8k-token `text`
   ≈ 25k tokens ≈ 0.0005 USD per call; at the current 300 req/min ceiling that is ~9 USD/hour
   from one IP, more from many. Mitigate before enabling: cap `text` at ~1,500 chars and
   `query` at ~200 chars in `highlightResolver`; return null above. (Better: only accept a
   `verse_id`/card id and look the text up server-side — more work, do later.)
2. **Zero-hit storms** (scanner fuzzing `/search/<random>`): each miss costs one embed + 8
   Qdrant queries (~0.6 s of waiting, little CPU locally). Add a per-process **embed budget
   breaker** (there is a precedent in `backend/src/bots/budget.ts`): e.g. max 2,000 embed
   calls/hour and 20,000/day; when tripped, the semantic tier is skipped (keyword-only) until
   the window resets, and a warn line is logged. Also cache `(query, lang) → ids` for ~10 min
   (Redis already exists) so repeated misses cost nothing.
3. **Timeouts (fail-open guarantee).** `searchContent` has **no** timeout on the embed call or
   the Qdrant query (only `qdrantReachable` has one, and nothing calls it on the request path).
   A hung vendor would hang every zero-hit search until Fastify's own limits bite. Wrap the
   semantic branch in `Promise.race` with ~2.0 s (embed) + ~1.5 s (Qdrant) and treat timeout
   like any other failure → keyword result. The `@qdrant/js-client-rest` constructor also
   accepts `timeout`; set it to 2000 ms.
4. **Per-IP limit correctness.** Confirm `request.ip` is the client IP behind NPM/cloudflared
   (`trustProxy` or CF-Connecting-IP). If it is NPM's address, the 300/min limit is a single
   global bucket and the breaker above is the only real abuse control.
5. **OpenAI side:** the embed key should be a **separate project key** with a hard monthly
   budget (e.g. 5 USD) set in the OpenAI dashboard — that is the true cap on spend regardless
   of code.

## Q4. Recommendation and minimal rollout plan

**DO IT THIS WAY — Qdrant Cloud free tier, verses + all entity types, guards first.**

What KC must approve:

- **Spend:** ~0.40 USD one-time on the embed key for the full reindex (re-runs cost cents);
  a hard monthly budget on that OpenAI key (suggest 5 USD). Qdrant Cloud free tier: 0 USD, no
  card. No AWS changes, no instance change, no CloudFront work.
- **New external service:** a Qdrant Cloud cluster (vendor-hosted, outbound only). No new
  container or port on the prod box.
- **Two/three new bundle secrets** pushed via the existing Infisical → `/run/bom-secrets`
  flow: `QDRANT_URL`, `QDRANT_API_KEY`, and `OPENAI_EMBED_API_KEY` if not already present
  (all three names are already in the `load-infisical-env.sh` allowlist).

Ordered steps (each independently revertible):

0. **Stop the visible defect today (no infra):** until step 6 is live, hide the "Everything"
   toggle and the "Try topical search" banner behind a frontend flag (features.yml-style, like
   the other cutover flags) so users stop hitting the "unavailable" toast. Keep the server path.
1. **Guards (dev, tests, then normal deploy):**
   - timeouts around embed + Qdrant in `resolveCandidates`/`searchGroups` (fail → keyword);
   - `highlight` length caps (text ≤ 1,500 chars, query ≤ 200);
   - embed budget breaker (hour/day counters, log on trip) + a Redis miss-cache;
   - **explicit kill switch**: `SEARCH_SEMANTIC_ENABLED` (default off); when off, skip the
     semantic tier entirely — today the only "off" is "the key is missing", which also logs a
     warn per miss. Retire the dead `SEARCH_BACKEND` read while there.
   - one structured log line per fallback: `{query_len, lang, semantic, verse_ids, group_counts,
     ms, outcome}` so VictoriaLogs can answer "how often, how slow, how many timeouts" (this
     also becomes the real measurement Q1 lacks — log the keyword-miss event even while the
     semantic tier is off).
2. **Create the free cluster** (region: us-west-2 to match the box). Create `bom_content` with
   `dense` 1536 cosine `on_disk: true`, sparse `keywords`, scalar int8 quantization
   `always_ram: true`, payload indexes on `type, lang, version, corpus_id, rights_class`
   (same as `ensureCollection`, plus quantization). Enable the API key; TLS is default.
3. **Dry run from dev** (not prod): with `QDRANT_URL` pointed at the cluster and the embed
   key available to the shell only (pipe, never echo), run `npx tsx backend/scripts/reindex-search.ts`.
   Expect ~157k points (+ ~476 matters) and ~0.40 USD. Verify counts per type with the
   `points/count` filter (as done here against dev), then point the **dev** backend at the
   cluster, set `SEARCH_SEMANTIC_ENABLED=1`, restart `bom-greenfield`, and re-run the 92-query
   probe list (`scratchpad/queries.txt` from this session; recreate from the table above) —
   expect the 17 misses to return `semantic:true` with verses and cards, each < 1 s.
4. **Prod, dark:** push `QDRANT_URL`/`QDRANT_API_KEY`(/`OPENAI_EMBED_API_KEY`) into the bundle
   with `SEARCH_SEMANTIC_ENABLED=0`. Deploy. Nothing changes for users; confirms the bundle
   plumbing and that the warn-per-miss noise is gone.
5. **Prod, on, keyword-miss path only:** set `SEARCH_SEMANTIC_ENABLED=1` (bundle push +
   redeploy — the established rotation path). Watch for 48 h in VictoriaLogs: fallback count,
   p95 ms, timeout count, breaker trips, OpenAI dashboard spend (expect < 0.05 USD/day).
   Also watch the host metrics timer (Next memory, PM2 restarts) — nothing should move, since
   the box runs no new process.
6. **Un-hide the "Everything" toggle** (step 0 flag) once step 5 is boring.
7. **Rollback at any step:** set `SEARCH_SEMANTIC_ENABLED=0` (or drop `QDRANT_URL`) and
   redeploy, or `ops/production/rollback-blue-green.sh`. The free cluster can be deleted
   without data loss (MySQL is the system of record; reindex is 0.40 USD).

Side effect worth stating: the bot scheduler's `retrieveDiscussionPacket` will start getting
real retrieved evidence in prod (12 hits/day, negligible cost). Review one or two bot posts
after step 5 to make sure grounding did not change tone.

### If KC says no to the vendor (or later wants out)

Build option C: a `VectorIndex` behind the same `searchContent` seam — a packed `Float32Array`
(or int8) of verse vectors (39 MB) plus the ~5.2k non-commentary entity vectors (another 30 MB),
loaded at boot from an S3 object (needs the instance role to allow that prefix — today it
allows only `profiles/*`) or baked into the image by CI from a release asset. Brute-force
cosine is 20–30 ms/query on this Node version. Commentary cards would be dropped from the
fallback (or embedded at 256 dims, +37 MB int8). The hashed-term sparse score can be computed
in-process too for an RRF-equivalent. This is a 1–2 day change plus tests; the Qdrant path
needs none of it.

### If KC says no to semantic entirely

Cheap keyword improvements that capture about half of the measured misses, in order of value:

1. **Any-order AND of terms** instead of substring-of-the-whole-phrase (`iron rod`,
   `captain moroni`, `forgiving others`): split on whitespace, `LIKE` each term, intersect.
2. **Light stemming / prefix** for English (`tithing` → `tith%`, `forgiving` → `forgiv%`):
   a tiny suffix-strip (`-ing`, `-s`, `-es`, `-ed`, `-ness`) applied to each term, then prefix
   `LIKE`, word-bounded with `REGEXP` or a `FULLTEXT` index (the latter needs admin DDL on
   `lds_scriptures_verses`; coordinate via the tunnel). `FULLTEXT ... IN BOOLEAN MODE` also
   gives relevance ordering for the 100+ floods.
3. **Synonym table** for Book of Mormon idiom (`stripling warriors`→`stripling soldiers`,
   `iron rod`→`rod of iron`, `tithing`→`tithes`, `agency`→`free`/`choose`), seeded from the
   `bom_matters` aliases/tags that already exist.
4. **Matters as the no-vector topical layer:** when verses are zero, `LIKE` the query against
   `bom_matters.name/aliases/tags` and show matter cards — the Matters pages are KC's curated
   topical index and already answer `pride cycle`, `agency`, `second coming`-style queries.

Even if the semantic path ships, items 1–2 are worth doing: they make the keyword tier hit
more often, which keeps the semantic tier rarer, cheaper and lower-risk.

## Sources

- OpenAI model page, `text-embedding-3-small` pricing: https://developers.openai.com/api/docs/models/text-embedding-3-small
- Qdrant Cloud pricing (free tier 1 GB RAM / 4 GB disk): https://qdrant.tech/pricing/
- Qdrant Cloud cluster creation docs (free tier spec): https://qdrant.tech/documentation/cloud/create-cluster/
- Qdrant Cloud billing (free cluster reactivation): https://qdrant.tech/documentation/cloud-pricing-payments/
