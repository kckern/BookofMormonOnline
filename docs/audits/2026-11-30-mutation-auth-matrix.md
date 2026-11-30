# Mutation auth matrix — 2026-11-30

ClickUp 14ymvzx7wah. Guard: `backend/test/graphql/mutation-auth-matrix.test.ts` (unit project, stubbed DB).

## What the test does

- Enumerates every `Mutation` field from the executable schema (`buildSchema()`), so new mutations are covered automatically.
- Calls each one in-process through Yoga with **no Authorization header**, an **unknown token** in any `token` arg, and a value for **every** argument (so a "missing arg" early return can't pass as an auth check).
- The stub DB is **permissive**: every precondition lookup (channel exists, membership row, operator role) finds a row. Only the credential lookup (`bom_user_token`) misses. So the auth gate is the only thing that can stop the call.
- A pass needs both of these: the response is a rejection (an auth GraphQL error, or the resolver's soft-failure shape `null` / `false` / `{isSuccess:false}`), and **nothing was written**. That means no INSERT/UPDATE/DELETE reached the driver, no realtime bus emit or room change, no S3 upload, and no Clicky forward.
- **Positive control:** every guarded mutation is also run authenticated and must either reach a write or get past an explicit auth refusal. This shows that, in the anonymous run, the fixtures were good enough and the auth check is what stopped the call.
- A mutation that is neither rejected nor allowlisted fails with its name. So do stale allowlist entries.

## Results

40 mutations in the schema. 31 are guarded and all of them reject anonymous callers. 9 are allowlisted as public.

| Public mutation | Reason |
|---|---|
| `_` | schema placeholder, no resolver |
| `signup` | creates the account |
| `signout` | the token arg is the credential being revoked; an unknown token deletes nothing |
| `requestPasswordReset` | pre-auth recovery; always `true`, rate-limited per IP and per account |
| `requestAccountRecovery` | pre-auth username reminder; same |
| `resetPassword` | the single-use emailed reset token is the credential |
| `log` | anonymous readers log progress under their client token (by design) |
| `shortlink` | anonymous readers create share links (find-or-create) |
| `ping` | analytics beacon, no account state |

**Findings: none.** No non-public mutation accepted an anonymous caller, so no resolver changes were made.

Observations (not bugs, no action taken):
- `shortlink` lets an anonymous caller insert any string into `bom_shortlinks`. Only the global per-IP rate limit bounds it. This is accepted because the product needs it.
- The legacy mutations take the credential in a `token` **argument**, not the Bearer header. These are the community, reading-plan, profile and password mutations. The matrix treats an unknown token arg as anonymous, which is the realistic attack shape.

Out of scope: role/authorization checks (operator, self-only). The socket write paths and REST routes are also out of scope; `/translate` already has its own 401 test.
