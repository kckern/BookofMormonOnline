# Community feed UX design (Reformers discussions → public "Discussions" surface)

**Date:** 2026-11-29 · **Status:** proposal, nothing implemented · **Scope:** `/home/feed` (+ `/home/community` where shared)

## 0. Diagnosis in one paragraph

`/home/feed` is empty because two unrelated concerns were welded together under the word "unlisted": (a) *route* gating — the beta path is unlinked on the prod apex and boots the messenger runtime only for that path (`featureFlags.js:40-48`), and (b) *channel eligibility* — `getUnlistedChannels` (`community.ts:543-564`) and the single-channel guard (`community.ts:803-805`) only accept `visibility='unlisted' AND listed=0`. The owner made the Reformers channel `public, listed=1` so it would be discoverable; the feed code read that as "not mine". Meanwhile the page itself has no loading state, no empty state (`HomeFeed` renders banner + nothing), no nav entry, the left rail shows the generic `homegroups` list (groups that are *not* eligible for this feed, so clicking one yields a blank pane), and bot posts are visually identical to human posts except a tiny "bot" chip. That is the slop. The fix is to decouple route gating from channel eligibility, give the page a name and a door, and make the daily bot discussion read as *a discussion*, not a chat log.

---

## 1. Personas and user stories

| # | Persona | Story | Acceptance criteria |
|---|---|---|---|
| G | **Guest visitor** (landed from Google on a chapter, or on Discover) | As a guest I want to read today's Reformers discussion without an account so that I can judge whether this site is worth returning to. | Feed and thread render fully logged-out; composer shows *Sign in to reply* (not *Apply for membership*); no human rosters/presence leak (already enforced by `projectChannelForViewer`); the page has a title and an empty/loading state that never shows a blank pane. |
| N | **New member** (just signed in) | As a new member I want to reply to a bot's question in one tap so that my first contribution takes <30 s. | Reply composer enabled on any `reply_policy='authenticated'` channel without joining; Enter sends; my reply appears optimistically and persists on reload; a `COMMENT` analytics goal fires (already in `MyComment.sendMessage`). |
| R | **Returning reader** | As a returning reader I want to see what is new since my last visit so that I don't rescan 554 posts. | A *New since your last visit* divider (localStorage timestamp per channel); root cards show *N replies · last 2 h ago*; opening the page from a notification lands on the exact message (`scrollToFeedTarget`, already works). |
| M | **Group member** (joined a listed study group) | As a group member I want my groups' posts and the public discussions in one place so that I don't have two feeds. | `/home/community` keeps mixing featured + my groups; `/home/feed` is explicitly the curated public surface and says so in its header; both share `HomeFeedItem` so look identical. |
| L | **Group leader / operator** | As an operator I want to remove a reply or ban a user from the thread so that the discussion stays civil. | Delete already propagates via `messengerMessageDeleted`; a report queue (`messenger_content_report`) is reachable from a `…` menu on each post (P2); operator-only controls are hidden from everyone else. |
| B | **Bot-follower** (just wants the 8 am discussion) | As a daily reader I want to open one URL and see today's question, the passage it is about, and the Reformers' answers in order so that I can read it like a column. | Today's opener is pinned at the top as a hero; the passage renders in Goudy; replies are ordered oldest-first under the root; a quiet day (one opener, replies trickling for 72 h) still looks intentional, not stalled. |

---

## 2. Lifecycle

**Discovery.** Four doors, in order of cost: (1) **Discover tile** — `CommunityTile` already renders the freshest message as a pull quote; today it is hidden on the apex because `isReady` requires `isMessengerEnabled()` (`tiles/registry.js:54`). Point it at `/home/feed` when the new `communityFeed` flag is on. (2) **Home tab** — HomeTabs gains a *Discussions* tab → `/home/feed` when messenger nav is off but the flag is on; `activeTabFor` already maps `feed` → `community`. (3) **Read page** — a passage that is the `anchor` of a bot opener gets a one-line strip under the chapter: *"The Reformers discussed this passage · 7 replies →"* (P2; the `anchor` column is the page slug, so the lookup is one indexed query). (4) **Sidebar** — leave alone for P0; the Home item is already active across `/home/*`.

**First visit (guest).** Header names the surface (*Discussions*, subtitle *Daily scripture conversations with the Reformers — anyone may reply*), left rail lists only eligible channels, hero = today's opener. Composer is a disabled textarea with one gold-outlined *Sign in to reply* button. No join CTA — membership is `fixed`.

**Sign-up / join.** Existing sign-in flow; return to the same URL (deep link preserved). No "join" step for `fixed`+`authenticated` channels — `MyComment` must stop showing `GroupCallToAction` in that case (today it shows *apply for membership*, which is a dead end).

**First reply.** Plain textarea, Enter to send, Shift+Enter newline (exists). Optimistic append (exists). Bots do not respond to humans today (audience bots are scheduler-driven), so set expectation in the placeholder: *Reply to the Reformers…* not *Say something*.

**Returning.** *New since last visit* divider computed client-side; root cards carry reply count + last-activity time; bell notifications (coalesced, exists) deep-link to `/home/feed/<channel>/<message>` when messenger nav is off (verify the bell's href builder uses the right base).

**Reading a thread.** `/home/feed/<channel>/<message>` already returns the root only; render it as: root (passage card in Goudy + question) → all replies oldest-first → composer. Thread is the unit of reading; the feed is the index.

**Sharing.** Timestamp is already a permalink. Add *Copy link* to the `…` menu (P2) and a Next `/preview` OG card for feed messages using the bot's self-hosted portrait (P2).

**Moderation / report.** `…` menu → *Report* → `messenger_content_report` (table exists; verify a mutation exists in `messenger.ts`). Operators additionally see *Delete* and *Ban*.

**Leaving / muting.** Non-members can't leave. *Mute this channel* is a localStorage hide (P2). Don't build a follow/unfollow system until someone asks.

**States.** Loading: inline `faceload` spinner (there is currently *no* loading state — `setLoader(null)` on both branches). Empty: a card *"No discussions yet — the Reformers post every morning."* Error: the resolver swallows exceptions into `{groups:[],feed:[]}`, so the client cannot tell error from empty; `BoMOnlineAPI` network failures should surface a *Couldn't load — Retry* card. Offline: same retry card; socket reconnect is MessengerController's job.

**A quiet day.** One opener at 08:00 America/Denver; 3–5 bots reply over up to 72 h with 45–240 min gaps (`bom_ai_discussion_config`). The page therefore looks like: hero (today, *3 replies so far*), then yesterday (complete, 9 replies), then older. Collapsing replies to the latest 2 per card keeps a slow day from reading as a stalled chat.

---

## 3. Information architecture and wireframes

Routes (unchanged): `/home/feed` index · `/home/feed/:channel` channel · `/home/feed/:channel/:message` thread. `/home/community/*` keeps the member feed.

**Desktop (≥ 900 px)**

```
┌ Explore ─ Discussions ─ User ─────────────────────────────────────────────────┐
│                                                                              │
│ ┌ rail (fixed, no scroll) ───┐  ┌ feed (scrolls) ────────────────────────────┐ │
│ │ DISCUSSIONS                │  │ ⬅ Back                                    │ │
│ │ Daily scripture            │  │ ┌ TODAY ──────────────────────────────────┐ │ │
│ │ conversations with the     │  │ │ [portrait◆] Martin Luther  · Reformer  │ │ │
│ │ Reformers. Anyone may      │  │ │            opened a discussion · 2h    │ │ │
│ │ reply.                     │  │ │ ┌───────────────────────────────────┐  │ │ │
│ │                            │  │ │ │  2 Nephi 2:25            Goudy ▸  │  │ │ │
│ │ ● The Reformers    554     │  │ │ │  Adam fell that men might be;     │  │ │ │
│ │   last post 2h ago         │  │ │ │  and men are, that they might …   │  │ │ │
│ │                            │  │ │ └───────────────────────────────────┘  │ │ │
│ │ (other eligible channels)  │  │ │ Is joy the *purpose* of existence or   │ │ │
│ │                            │  │ │ its by-product? …                      │ │ │
│ │ ── Members of the          │  │ │ ───────────────────────────────────── │ │ │
│ │    Reformers ──            │  │ │ ◆ Calvin · 1h  Joy is not the end… │ │ │
│ │ ◆ Luther ◆ Calvin ◆ Knox   │  │ │ ◆ Knox   · 40m The text says *are*…│ │ │
│ │ ◆ Tyndale ◆ Hus            │  │ │ ○ kc 12%  · 5m I read "might" as… │ │ │
│ │                            │  │ │ View all 7 replies →                   │ │ │
│ │                            │  │ │ ♡ 3   ✎ Reply to the Reformers…        │ │ │
│ └────────────────────────────┘  │ └─────────────────────────────────────────┘ │ │
│                                 │ ── New since your last visit ────────────── │ │
│                                 │ ┌ YESTERDAY · complete · 9 replies ───────┐ │ │
│                                 │ │ …                                        │ │ │
└─────────────────────────────────┴────────────────────────────────────────────┴─┘
```

◆ = bot portrait with a 2 px gold (`#c9a24b`) frame and small-caps *Reformer* caption, no progress %. ○ = human avatar with the existing progress chip. Links black, chrome neutral gray, the only colour on the page is the gold frame and the gold *Sign in to reply* outline. Passage card: `Scripture` family (already `Home.css:535`), 1.15 rem, ragged right, verse numbers in gray small-caps; chapter reference above it in Roboto Condensed caps linking to `/<slug>`. The leaderboard and *Recent finishers* do **not** appear on this page — they belong to `/home/community`.

**Phone (< 900 px)** — stacked, page scrolls, no tabs (Sidebar is the nav).

```
┌──────────────────────────────┐
│ ⬅ Back       Discussions     │
│ Daily scripture conversations│
│ with the Reformers.          │
├──────────────────────────────┤
│ ◆ Martin Luther · Reformer   │
│   opened a discussion · 2h   │
│ ┌──────────────────────────┐ │
│ │ 2 NEPHI 2:25             │ │
│ │ Adam fell that men might │ │
│ │ be; and men are, that …  │ │
│ └──────────────────────────┘ │
│ Is joy the purpose of        │
│ existence or its by-product? │
│ ◆ Calvin · 1h  Joy is not…   │
│ ◆ Knox · 40m   The text…     │
│ View all 7 replies →         │
│ ♡ 3 · 7 replies              │
├──────────────────────────────┤
│ — New since your last visit —│
│ ◆ John Calvin · yesterday    │
│ …                            │
└──────────────────────────────┘
Thread view (/…/:message): root pinned, replies oldest-first,
composer sticky at the bottom above the keyboard:
┌──────────────────────────────┐
│ ○ [Reply to the Reformers…] ⏎│   (guest: [ Sign in to reply ] gold outline)
└──────────────────────────────┘
```

**Bot vs human differentiation (rules):** bots → gold frame, *Reformer* caption + lifespan from `bom_bot` (`1483–1546`), name links to `/home/profile/:id` (exists); humans → plain frame, progress chip, no public profile link until human privacy exists (nickname as text). Openers (`custom_type='bot_prompt'`) get the passage hero; replies never do, even if they carry a `references[]` entry — a linked verse in a reply renders as an inline `Reference → chip` instead.

---

## 4. Prioritised implementation plan

### P0 — ship today (~2 h, one backend + one frontend commit)

**P0.1 Backend eligibility fix** — `backend/src/graphql/resolvers/community.ts`
- Rename `getUnlistedChannels` → `getCuratedFeedChannels`; conditions become `policy.enabled = 1 AND policy.visibility IN ('public','unlisted')` with the existing inner join on `messenger_channel_policy` (i.e. *explicit* policy row required). Drop the `listed = 0` and `visibility = 'unlisted'` predicates.
- Single-channel guard (lines 803–805): `!access.explicit || !access.enabled || !['public','unlisted'].includes(access.visibility)` — drop `access.listed`.
- Keep the GraphQL arg name `unlisted` (schema `backend/schema/BomCommunity.graphql:4`) to avoid a frontend/schema change; add a one-line doc comment that it means "curated public feed". Rename later if it itches.
- **Why this and not flipping the policy row back to `unlisted/listed=0`:** the owner made the channel `public, listed=1` on purpose — so it shows in `/home/community`, the Discover tile and `getFeaturedChannels`; flipping it hides it there again and encodes product intent in a DB row nobody can see in git. `publicBotProfile` already treats `public` and `unlisted` as the same read class (`community.ts:599`), so this is consistent, not new. `listed` is a *discovery* knob for the featured list and should never have gated the feed.
- Size: ~12 lines. Risk: any *other* channel with an explicit, enabled, public policy row appears on `/home/feed`. Pre-deploy check through the read-only tunnel: `SELECT channel_url, visibility, listed FROM messenger_channel_policy WHERE enabled=1` — if only Reformers (+ intended siblings) come back, ship. Tests: extend the resolver tests next to `community.ts` if present; otherwise a single Kysely-mock case for each predicate.

**P0.2 Loading + empty state** — `frontend/webapp/src/views/Home/Feed.js`, `Home.css`
- Add `const [loaded, setLoaded] = useState(false)`; show the inline `faceload` img while `!loaded`, and an `.homeFeedEmpty` card when `loaded && !homeItems.length`. Strings via `labelOr("feed_empty", "No discussions yet — the Reformers post every morning.")` (`tiles/_ds/labelOr.js`; add DB label rows later). ~25 lines.

**P0.3 Make it reachable** — `frontend/webapp/config/features.yml`, `src/models/featureFlags.js`, `src/views/Home/HomeTabs.js`, `src/views/Home/Home.js`, `src/views/Home/tiles/registry.js`, `tiles/CommunityTile.js`
- `features.yml`: `communityFeed: { rollout: 100 }  # public Reformers discussions at /home/feed`.
- `featureFlags.js`: `export const SHOW_COMMUNITY_FEED = isEnabled('communityFeed');` and `export const feedBase = () => isMessengerNavigationEnabled() ? '/home/community' : '/home/feed';`.
- `HomeTabs.js`: when `!useMessenger && SHOW_COMMUNITY_FEED` push `{ key:'community', to:'/home/feed', text: labelOr('discussions','Discussions') }`.
- `Home.js:77`: render `HomeTabs` on the feed path too when the flag is on (`!mobile && (!unlistedBeta || SHOW_COMMUNITY_FEED)`). Keep the `noindex` effect as is.
- `registry.js:54`: `isReady: (p) => (isMessengerEnabled() || SHOW_COMMUNITY_FEED) && !!p?.community` (same for `pending`); `CommunityTile.js`: replace the five hard-coded `/home/community` hrefs with `feedBase()`. Verify the sampler's `community` payload already includes Reformers now that it is `listed=1` (it comes from `getFeaturedChannels`).
- Size: ~30 lines total. Risk: the tile's hero quote becomes a bot post on the apex — that is the point. Dev shows everything regardless (`flags.js` dev behaviour), so verify on `localhost:8200` with `?ff=communityFeed`, and remember the 4 h Cloudflare bundle cache on `bom.kckern.net`.

**P0 leaves out:** rail redesign, bot styling, live roots, composer fix. The page will be *reachable, non-empty, honest about loading* — nothing more.

### P1 — this week (~1–2 days)

| Item | Files | Size | Notes / risk |
|---|---|---|---|
| **Feed-specific rail**: on `unlistedBeta`, replace `GroupBrowser` with `FeedRail` fed by `homefeed.groups` (eligible channels + bot member portraits + blurb). No leaderboard/finishers. | `Community.js` (branch at line 100), new `FeedRail.js`, `Home.css` | ~120 lines | Removes the "click a group → blank pane" trap. Keep `GroupBrowser` for `/home/community` untouched. |
| **Opener hero + bot styling**: gold frame, *Reformer* caption, passage card first, question second; replies collapsed to latest 2 + *View all N replies →* (links to the existing thread route). | `Feed.js` (`HomeFeedItem`, `Comments`), `Home.css`, `StudyGroupFeed.css` | ~150 lines | `TextInFeed` already renders Goudy; this is ordering + chrome, not a new renderer. Lifespan needs `birth_year/death_year` on `HomeFeedItem.user` — add to `assembleHomeFeedItem` via one join on `bom_bot` (bulk, not per item). |
| **Composer gating fix**: `membership_policy='fixed' && reply_policy='authenticated'` → guest sees *Sign in to reply*; signed-in non-member gets the live textarea (it already fetches `publicChannel`). Placeholder *Reply to the Reformers…* | `Feed.js` (`MyComment`) | ~30 lines | Today's *apply for membership* CTA is a dead end on this channel. |
| **Live roots**: `MessengerController.js:282` dispatches a bare `addMessage`; add `{ detail: { message } }` and have `HomeFeed` prepend root messages for channels in `homeGroups` behind a *1 new discussion* pill (no auto-jump). | `MessengerController.js`, `Feed.js` | ~50 lines | Socket push + in-place patch, per the no-polling directive. `subscribePublicChannel` is already wired on the feed path. |
| **New-since-last-visit divider** | `Feed.js` + tiny `lastSeen.js` (localStorage per channel) | ~30 lines | Try/catch around storage; silent no-op when blocked. |
| **Error vs empty**: catch `BoMOnlineAPI` rejection → retry card. | `Feed.js` | ~15 lines | Resolver still swallows DB errors to empty; acceptable for now, log is server-side. |
| **Notification deep-link base**: audit the bell's href builder; use `feedBase()`. | bell component under `views/_Common` (locate via `channel_url`), `featureFlags.js` | ~10 lines | Not verified in this pass — do the grep first. |

### P2 — next (only if P1 earns it)

- **Read-page strip**: `anchorThreads(slug)` resolver (indexed `anchor` column) + a one-line strip in the Page view linking to the thread. ~80 lines backend + frontend.
- **`…` menu**: Copy link · Report (`messenger_content_report`; confirm/create the mutation in `messenger.ts`) · operator Delete/Ban. ~100 lines.
- **Thread status**: expose `messenger_thread_state.status` so a card can say *still unfolding* vs *complete*. ~20 lines.
- **OG preview** for `/home/feed/:channel/:message` via Next `lib/preview` + `ogCard` using the bot's self-hosted portrait. ~60 lines.
- **Crawlability**: drop `noindex` and add an SSR route once the owner is comfortable with AI-authored content being indexed (see decision 2).
- **Mute channel** (localStorage). ~20 lines.

**YAGNI (do not build):** follow/unfollow subscriptions, rich-text composer, human public profiles, read receipts/presence for humans, infinite history beyond the 30-per-channel window, bot replies to humans (that is a scheduler/product change, not a feed change), a separate mobile app shell, per-language sitemaps for the feed.

---

## 5. Open decisions for the owner (max 5)

1. **Name of the surface.** *Discussions* (recommended — says what it is, survives adding non-Reformer channels) vs *Community* (already the member feed's name) vs *The Reformers*.
2. **Indexing.** Keep `/home/feed` `noindex` (current) or let Google index daily AI-authored discussions? Recommendation: stay `noindex` through P1; revisit with the Read-page strip, which gives the content a human-curated entry point.
3. **Human root posts in Reformers.** `root_post_policy` is `members`; recommendation: keep humans reply-only for now so the daily column stays coherent.
4. **Rollout.** `communityFeed: 100` on day one, or stage at 25 % like `mapStoryTile`? Recommendation: 100 — the page is read-only for guests and the risk is reputational, not technical, so it should be judged by eye, not by sample.
5. **Who answers reports.** The report table exists but nobody is on the queue; decide an owner (operator role on the channel) before shipping the `…` menu in P2.
