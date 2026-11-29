/**
 * messaging/contentRefs.ts — scripture reference translation helpers.
 *
 * Provides conversion between human-readable scripture reference strings,
 * numeric verse ids (scripture-guide canonical), legacy (slug, ordinal) pairs,
 * and rich display objects backed by the DB.
 *
 * Phase 1 scope:
 *   refToVerseIds / verseIdsToRef — pure, no DB
 *   legacyRefToVerseIds           — DB: (slug, ordinal) → verse ids
 *   resolveVerseDisplay           — DB: verse id → { slug, ordinal, text }
 *   Reference type + resolveReference — dispatcher (verse wired; others deferred)
 */

import { lookup as lookupReference, generateReference, type LanguageCode } from 'scripture-guide';
import type { Kysely } from 'kysely';
import type { DB } from '../../codegen/db.js';
import { SlugResolver } from '../data/slugResolver.js';

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/**
 * Convert a human-readable scripture reference (e.g. "Alma 32:21") to a
 * sorted, de-duped array of numeric verse ids.  Returns [] for any
 * unrecognised or empty input.
 */
export function refToVerseIds(ref: string, lang: string = 'en'): number[] {
  if (!ref || typeof ref !== 'string') return [];
  const ids = lookupReference(ref.replace(/[–—]/g, '-'), lang as LanguageCode)?.verse_ids ?? [];
  if (!ids.length) return [];
  return [...new Set(ids)].sort((a, z) => a - z);
}

/**
 * Convert a sorted array of verse ids back to a human-readable reference
 * string.  Returns '' for an empty array.
 */
export function verseIdsToRef(verseIds: number[], lang: string = 'en'): string {
  if (!verseIds?.length) return '';
  return generateReference([...verseIds].sort((a, z) => a - z), lang as LanguageCode);
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

/**
 * Resolve a legacy (slug, ordinal) pair to verse ids via:
 *   bom_slug(slug=<slug>, type='PG').link  → page guid
 *   bom_text(page=<page>, link=<ordinal>).min_verse_id
 *
 * If slug has no PG row, the last path segment is tried as a fallback.
 * Units with NULL min_verse_id (non-verse headings, etc.) return [].
 */
export async function legacyRefToVerseIds(
  db: Kysely<DB>,
  slug: string,
  ordinal: number,
): Promise<number[]> {
  const pgLink = async (s: string): Promise<string | null> =>
    (
      await db
        .selectFrom('bom_slug')
        .select('link')
        .where('slug', '=', s)
        .where('type', '=', 'PG')
        .executeTakeFirst()
    )?.link ?? null;

  let page = await pgLink(slug);
  if (!page) {
    const leaf = slug.split('/').pop();
    if (leaf && leaf !== slug) page = await pgLink(leaf);
  }
  if (!page) return [];

  const unit = await db
    .selectFrom('bom_text')
    .select('min_verse_id')
    .where('page', '=', page)
    .where('link', '=', ordinal)
    .executeTakeFirst();

  return unit?.min_verse_id ? [Number(unit.min_verse_id)] : [];
}

// ─── Display resolution ───────────────────────────────────────────────────────

export interface VerseDisplay {
  slug: string;
  ordinal: number;
  text: string;
}

/**
 * Resolve a verse id to a display object: { slug, ordinal, text }.
 *
 * Lookup path:
 *   bom_text WHERE min_verse_id = verseId → page guid + link (ordinal) + content
 *   page guid → SlugResolver.pathsForLinks → page slug path
 *   slug = page slug path + "/" + ordinal
 *
 * Returns null if the verse id is not found or has no page mapping.
 */
export async function resolveVerseDisplay(
  db: Kysely<DB>,
  verseId: number,
): Promise<VerseDisplay | null> {
  const unit = await db
    .selectFrom('bom_text')
    .select(['page', 'link', 'content'])
    .where('min_verse_id', '=', verseId)
    .executeTakeFirst();

  if (!unit?.page || unit.link == null) return null;

  const pageSlugs = await new SlugResolver(db).pathsForLinks([unit.page]);
  const pagePath = pageSlugs.get(unit.page);
  if (!pagePath) return null;

  const ordinal = Number(unit.link);
  const slug = `${pagePath}/${ordinal}`;
  const text = String(unit.content ?? '');

  return { slug, ordinal, text };
}

// ─── Passage block resolution (containing-unit) ───────────────────────────────

export interface PassageBlock {
  /** Canonical selected content object. */
  textGuid?: string;
  /** Page slug — the comment join-key / anchor. Does NOT include the ordinal. */
  pageSlug: string;
  /** Unit ordinal on the page (bom_text.link) — the block a reader lands on. */
  ordinal: number;
  /** Verse id at the start of the containing unit (bom_text.min_verse_id). */
  unitFirstVerseId: number;
  /** The unit's HTML content (the text block). */
  text: string;
  heading?: string | null;
}

/** Resolve one known bom_text object, optionally applying its language overlay. */
export async function resolveTextBlockByGuid(
  db: Kysely<DB>,
  textGuid: string,
  lang = 'en',
): Promise<PassageBlock | null> {
  const unit = await db.selectFrom('bom_text')
    .select(['guid', 'page', 'link', 'min_verse_id', 'content', 'heading'])
    .where('guid', '=', textGuid).executeTakeFirst();
  if (!unit?.page || unit.link == null || unit.min_verse_id == null) return null;
  const pagePath = (await new SlugResolver(db).pathsForLinks([unit.page])).get(unit.page);
  if (!pagePath) return null;
  let text = String(unit.content ?? '');
  let heading = unit.heading ?? null;
  if (lang && lang !== 'en') {
    const rows = await db.selectFrom('bom_translation').select(['refkey', 'value'])
      .where('guid', '=', textGuid).where('lang', '=', lang)
      .where('refkey', 'in', ['content', 'heading']).orderBy('id', 'desc').execute();
    text = rows.find((row) => row.refkey === 'content')?.value ?? text;
    heading = rows.find((row) => row.refkey === 'heading')?.value ?? heading;
  }
  return {
    textGuid: unit.guid, pageSlug: pagePath, ordinal: Number(unit.link),
    unitFirstVerseId: Number(unit.min_verse_id), text, heading,
  };
}

/**
 * Resolve a passage reference (e.g. "Jacob 2:23-35") to the page text BLOCK
 * that CONTAINS its first verse — the unit a reader would land on.
 *
 * Unlike resolveVerseDisplay (which requires an exact min_verse_id match, so it
 * only resolves passages that begin on a unit boundary), this finds the
 * containing unit: the largest min_verse_id <= the passage's first verse. That
 * makes mid-unit passages (e.g. Jacob 2:23, which sits inside the unit starting
 * at 2:22) link reliably instead of silently failing.
 *
 * Returns null when the ref is unparseable or has no page mapping — callers
 * MUST treat that as "cannot attach a block" (skip), never post a bare mention.
 */
export async function resolvePassageBlock(
  db: Kysely<DB>,
  passageRef: string,
): Promise<PassageBlock | null> {
  const verseIds = refToVerseIds(passageRef);
  if (!verseIds.length) return null;
  const firstVerse = verseIds[0]!;

  const unit = await db
    .selectFrom('bom_text')
    .select(['guid', 'page', 'link', 'min_verse_id', 'content'])
    .where('min_verse_id', '<=', firstVerse)
    .orderBy('min_verse_id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!unit?.page || unit.link == null || unit.min_verse_id == null) return null;

  const pageSlugs = await new SlugResolver(db).pathsForLinks([unit.page]);
  const pagePath = pageSlugs.get(unit.page);
  if (!pagePath) return null;

  return {
    textGuid: unit.guid,
    pageSlug: pagePath,
    ordinal: Number(unit.link),
    unitFirstVerseId: Number(unit.min_verse_id),
    text: String(unit.content ?? ''),
  };
}

// ─── Reference type + dispatcher ─────────────────────────────────────────────

export type RefType =
  | 'verse'
  | 'highlight'
  | 'text'
  | 'legacy_text'
  | 'commentary'
  | 'image'
  | 'section'
  | 'fax'
  | 'person'
  | 'place'
  | 'object';

export type RefRole = 'subject' | 'highlight';

export interface Reference {
  type: RefType;
  id?: string | number;
  role: RefRole;
  span?: { text: string };
  /** ordinal within a page — used by legacy_text refs */
  ordinal?: number;
  /** page slug — used by legacy_text and section refs */
  slug?: string;
  /** Content language for channel-scoped attachments. */
  lang?: string;
  /** auxiliary discriminator — used by fax refs (e.g. translation variant) */
  aux?: string;
}

export interface ResolvedReference extends Reference {
  display: Record<string, unknown>;
}

/**
 * Resolve a Reference to a ResolvedReference with a display object.
 * Currently wires 'verse' type; all other types return an empty display
 * (to be filled in by later phases).
 */
export async function resolveReference(
  db: Kysely<DB>,
  ref: Reference,
): Promise<ResolvedReference> {
  if (ref.type === 'verse') {
    const d = await resolveVerseDisplay(db, Number(ref.id));
    return { ...ref, display: (d as Record<string, unknown> | null) ?? {} };
  }
  return { ...ref, display: {} };
}

// ─── Legacy → content_refs (the live write path) ─────────────────────────────

// custom_type values that are a post kind, not a page slug.
const NON_ANCHOR = new Set(['', 'comment', 'formatted_comment']);

/**
 * Derive anchor + references from the legacy post shape (link + highlights),
 * with exactly the rules scripts/backfill-content-refs.mjs used, so a post made
 * today looks like a backfilled one. This is what lets clients that still send
 * only `link`/`highlights` populate `content_refs` without changing.
 *
 * `liftVerse` resolves a legacy (slug, ordinal) to verse ids; injected so this
 * stays pure and unit-testable (production passes legacyRefToVerseIds).
 * A text link that cannot be lifted is kept as `legacy_text`, never dropped.
 */
export async function legacyToContentRefs(
  p: {
    customType?: string | null;
    message?: string | null;
    link?: { type?: string | null; target?: string | null; aux?: string | null } | null;
    highlights?: string[];
  },
  liftVerse: (slug: string, ordinal: number) => Promise<number[]>,
): Promise<{ anchor: string | null; references: Reference[] }> {
  const customType = p.customType ?? '';
  const anchor = customType && !NON_ANCHOR.has(customType) ? customType : null;
  const role: RefRole = p.message === '•' ? 'highlight' : 'subject';
  const references: Reference[] = [];
  const link = p.link;
  if (link?.type) {
    const target = link.target ?? '';
    if (link.type === 'text') {
      const ordinal = Number(target);
      const [verseId] = await liftVerse(customType, ordinal);
      references.push(
        verseId
          ? { type: 'verse', id: verseId, slug: customType, ordinal, role }
          : { type: 'legacy_text', slug: customType, ordinal, role },
      );
    } else if (link.type === 'com') references.push({ type: 'commentary', id: Number(target), role });
    else if (link.type === 'img') references.push({ type: 'image', id: Number(target), role });
    else if (link.type === 'section') references.push({ type: 'section', id: target, slug: customType, role });
    else if (link.type === 'fax') references.push({ type: 'fax', id: target, aux: link.aux ?? undefined, role });
  }
  for (const text of p.highlights ?? []) references.push({ type: 'highlight', role: 'highlight', span: { text } });
  return { anchor, references };
}
