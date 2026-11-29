import PeopleTile from "./PeopleTile";
import TextTile from "./TextTile";
import PlacesTile from "./PlacesTile";
import FaxTile from "./FaxTile";
import HistoryTile from "./HistoryTile";
import CommentaryTile from "./CommentaryTile";
import ContentsTile from "./ContentsTile";
import NarrationTile from "./NarrationTile";
import ReadingPlanTile from "./ReadingPlanTile";
import CommunityTile from "./CommunityTile";
import BiblePhrasesTile from "./BiblePhrasesTile";
import ChiasmusTile from "./ChiasmusTile";
import ImageArtTile from "./ImageArtTile";
import NotesTile from "./NotesTile";
import FaxVerseTile from "./FaxVerseTile";
import MapStoryTile from "./MapStoryTile";
import PersonProfileTile, { hasPersonProfile } from "./PersonProfileTile";
import PlaceProfileTile from "./PlaceProfileTile";
import WitnessTile from "./WitnessTile";
// eslint-disable-next-line no-unused-vars -- parked until translation quotes are curated (see reservePool)
import TranslationTile from "./TranslationTile";
import JosephSmithTile from "./JosephSmithTile";
import MattersNarrativeTile from "./MattersNarrativeTile";
import MattersMaterialTile from "./MattersMaterialTile";
import MattersConceptTile from "./MattersConceptTile";
import MatterProfileTile, { hasProfileMatter } from "./MatterProfileTile";
import { HIDE_PASSAGE_NOTES, HIDE_MAP_STORY_TILE, SHOW_COMMUNITY_FEED, isMessengerEnabled } from "src/models/featureFlags";

/**
 * Sampler tile registry. Adding a tile type:
 *   1. backend: field on HomeSampler + sampler fn (homesampler.ts)
 *   2. add the field to the homesampler query in GraphQLQueries.js
 *   3. write a tile component in this directory
 *   4. append an entry here — key must match the payload field
 * span is a CSS class in Sampler.css controlling the grid footprint (col- and
 * row-spans). ORDER IS LAYOUT: the left rail (Sampler.js LEFT_KEYS) holds
 * narration, contents, community + activity; people spans the grid top, the
 * rest pairs beneath (text-with-text, visual-with-visual for balanced rows).
 *
 * This module is the SINGLE registry. Besides `tileRegistry` (the default grid)
 * it also exports `reservePool` (balancer fill tiles) and `batchTiles`
 * (infinite-scroll tiles) — see their definitions below. `personProfile`,
 * `placeProfile` and `witness` live ONLY in those pools, not in the
 * default rotation, so add such tiles to the matching pool here.
 */
export const tileRegistry = [
  { key: "readingplan", component: ReadingPlanTile, span: "tile-readingplan", isReady: () => true },
  { key: "section",     component: NarrationTile,   span: "tile-narration",   isReady: (p) => p?.section?.rows?.some?.((r) => r?.narration) },
  { key: "contents",    component: ContentsTile,    span: "tile-contents",    isReady: (p) => !!p?.contents },
  // community: its own live stream. `pending` (undefined = fetch in flight)
  // tells the Sampler to hold the slot with a skeleton so the arrival never
  // re-flows the grid. Messenger off on this host → /home/community redirects
  // to Home, so neither ready nor pending (no tile at all).
  { key: "community",   component: CommunityTile,   span: "tile-community",   isReady: (p) => (isMessengerEnabled() || SHOW_COMMUNITY_FEED) && !!p?.community,
    pending: (p) => (isMessengerEnabled() || SHOW_COMMUNITY_FEED) && !!p && p.community === undefined },
  { key: "people",      component: PeopleTile,      span: "tile-people",      isReady: (p) => p?.people?.length > 0 },
  { key: "text",        component: TextTile,        span: "tile-text",        isReady: (p) => !!p?.text },
  { key: "commentary",  component: CommentaryTile,  span: "tile-commentary",  isReady: (p) => !!p?.commentary },
  { key: "commentary2", component: CommentaryTile,  span: "tile-commentary",  isReady: (p) => !!p?.commentary2 },
  { key: "commentary3", component: CommentaryTile,  span: "tile-commentary",  isReady: (p) => !!p?.commentary3 },
  { key: "history",     component: HistoryTile,     span: "tile-history",     isReady: (p) => !!p?.history },
  { key: "fax",         component: FaxTile,         span: "tile-fax",         isReady: (p) => !!p?.fax },
  { key: "places",      component: PlacesTile,      span: "tile-places",      isReady: (p) => p?.places?.length > 0 },
  { key: "mattersNarrative", component: MattersNarrativeTile, span: "tile-mattersNarrative", isReady: (p) => (p?.mattersNarrative?.length || 0) > 0 },
  { key: "mattersMaterial",  component: MattersMaterialTile,  span: "tile-mattersMaterial",  isReady: (p) => (p?.mattersMaterial?.length || 0) > 0 },
  { key: "mattersConcept",   component: MattersConceptTile,   span: "tile-mattersConcept",   isReady: (p) => (p?.mattersConcept?.length || 0) > 0 },
  // biblephrases + chiasmus fetch their own data client-side (seeded off
  // payload.seed) — no homesampler field, so they're always "ready".
  { key: "biblephrases", component: BiblePhrasesTile, span: "tile-biblephrases", isReady: () => true },
  { key: "chiasmus",    component: ChiasmusTile,    span: "tile-chiasmus",    isReady: () => true },
  // one standalone artwork in the default rotation; more are held in reserve
  { key: "art",         component: ImageArtTile,    span: "tile-art",         isReady: (p) => (p?.art?.length || 0) > 0 },
  // Prod builds hide passage notes in Read (features.yml → HIDE_PASSAGE_NOTES);
  // the tile deep-links there, so it is gated by the same flag (grid + batches).
  { key: "notes",       component: NotesTile,       span: "tile-notes",       isReady: (p) => !HIDE_PASSAGE_NOTES && (p?.notes?.length || 0) > 0 },
  { key: "faxVerse",   component: FaxVerseTile,    span: "tile-faxVerse",    isReady: (p) => !!p?.faxVerse?.page },
  { key: "mapstory",    component: MapStoryTile,    span: "tile-mapstory",    isReady: (p) => !HIDE_MAP_STORY_TILE && (p?.mapstory?.moves?.length || 0) >= 2 },
];

/**
 * Reserve tiles: NOT part of the default rotation. Sampler's balancer measures
 * the left rail against the masonry and inserts these onto the shorter side
 * until the columns bottom out together. Cheap/relevant first. (The old
 * interactive Map reserve was removed 2026-10-15: it sat 10th behind
 * MAX_RESERVES=5 so it never rendered, and when forced it was an unlabeled,
 * seed-invariant dud; MapStory and the per-place map pins carry the map on
 * Home.) `mainOnly` forces a tile into the masonry; `props` are passed through; `dataKey`/`seedOffset` are
 * read by Sampler's renderReserve.
 */
export const reservePool = [
  { key: "personProfile", component: PersonProfileTile, isReady: (p) => (p?.people?.length || 0) > 14 && hasPersonProfile(p) },
  { key: "witness",       component: WitnessTile,       dataKey: "witnesses", isReady: (p) => (p?.witnesses?.length || 0) > 0 },
  // translation: REMOVED from the pool (audit R2.5 translation H1). Every
  // translation-archive row is still "needs-editorial-quote" (0/155 carry a
  // money_quote), so the sampler returns null for every seed and the slot
  // shipped nothing. TranslationTile stays; re-add this line once quotes exist:
  // { key: "translation", component: TranslationTile, dataKey: "translation", isReady: (p) => !!p?.translation },
  { key: "josephSmith",  component: JosephSmithTile,   dataKey: "josephSmith",  isReady: (p) => !!p?.josephSmith },
  { key: "placeProfile",  component: PlaceProfileTile,  isReady: (p) => (p?.places?.length || 0) > 11 },
  { key: "matterProfile", component: MatterProfileTile, props: { group: "concept" }, isReady: (p) => hasProfileMatter(p, "concept") },
  { key: "artFill1",      component: ImageArtTile,      props: { artIndex: 1 }, span: "tile-art", isReady: (p) => (p?.art?.length || 0) > 1 },
  { key: "chiasmus2",     component: ChiasmusTile,      props: { seed: 0 }, seedOffset: 97, span: "tile-chiasmus", isReady: () => true },
  { key: "artFill2",      component: ImageArtTile,      props: { artIndex: 2 }, span: "tile-art", isReady: (p) => (p?.art?.length || 0) > 2 },
];

// Infinite-scroll batch tiles: the repeatable content types re-sampled under a
// fresh seed as the reader nears the bottom. Fixed/live tiles (reading plan,
// narration, contents, community) are excluded — they render once.
const INFINITE_REGISTRY_KEYS = ["art", "commentary", "commentary2", "commentary3", "history", "fax", "faxVerse", "places", "biblephrases", "chiasmus", "text", "notes", "mattersNarrative", "mattersMaterial", "mattersConcept"];
export const batchTiles = [
  ...tileRegistry
    .filter((t) => INFINITE_REGISTRY_KEYS.includes(t.key))
    .map((t) => ({ key: t.key, component: t.component, isReady: t.isReady, span: t.span })),
  { key: "personProfile", component: PersonProfileTile, isReady: hasPersonProfile, span: "tile-personProfile" },
  { key: "placeProfile",  component: PlaceProfileTile,  isReady: (p) => (p?.places?.length || 0) > 0, span: "tile-placeProfile" },
  { key: "matterProfile", component: MatterProfileTile, props: { group: "concept" }, isReady: (p) => hasProfileMatter(p, "concept"), span: "tile-matterProfile" },
  { key: "witness",       component: WitnessTile, dataKey: "witnesses", isReady: (p) => (p?.witnesses?.length || 0) > 0, span: "tile-witness" },
  // re-seeded per batch, so the 26 Joseph Smith statements rotate through the feed
  { key: "josephSmith",   component: JosephSmithTile, dataKey: "josephSmith", isReady: (p) => !!p?.josephSmith, span: "tile-josephSmith" },
  { key: "artB",          component: ImageArtTile, props: { artIndex: 1 }, isReady: (p) => (p?.art?.length || 0) > 1, span: "tile-art" },
];
