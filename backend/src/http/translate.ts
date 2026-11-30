/**
 * POST /translate — the translator Audit tool's REST surface (ported from the deprecated
 * Apollo backend's src/api/translate.ts, which the greenfield cutover left behind).
 *
 * Differences from the original, deliberately:
 *  - table/refkey are checked against a whitelist and used only as identifiers; every value is a
 *    bound parameter (the original interpolated table and refkey from the request body).
 *  - the acting user comes from the Bearer token, never from the request body.
 *  - reads (list, context) need a logged-in user; writes (audit, update) additionally need the
 *    username to be in env.TRANSLATOR_USERS (empty by default = writes off).
 *  - `list` honours its limit (the original passed one but never applied it).
 */
import { sql, type Kysely } from 'kysely';
import type { FastifyInstance } from 'fastify';
import type { DB } from '../../codegen/db.js';
import { env } from '../config/env.js';
import { verifyToken, type Principal } from '../auth/sessionStore.js';
import { normalizeInternalLang } from '../graphql/lang.js';

/** table -> refkeys the Audit tool translates (mirrors frontend/webapp/src/views/Audit/Audit.js). */
export const TARGETS: Record<string, readonly string[]> = {
  bom_label: ['label_text'],
  bom_page: ['title'],
  bom_section: ['title'],
  bom_text: ['heading'],
  bom_division: ['description'],
  bom_people: ['name', 'title'],
  bom_map: ['name', 'desc'],
  bom_narration: ['description'],
  bom_connection: ['text'],
  bom_capsulation: ['description'],
  bom_places: ['name', 'info'],
  bom_markdown: ['markdown'],
};
/** Tables whose rows are keyed by `slug` rather than `guid` in bom_translation joins. */
const GUID_KEY: Record<string, string> = { bom_people: 'slug' };
const MAX_LIMIT = 500;
const MAX_VALUE_CHARS = 20_000;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseTarget(table: unknown, refkey: unknown): Parsed<{ table: string; refkey: string; guidKey: string }> {
  if (typeof table !== 'string' || !Object.hasOwn(TARGETS, table)) return { ok: false, error: 'Invalid table' };
  if (typeof refkey !== 'string' || !TARGETS[table]!.includes(refkey)) return { ok: false, error: 'Invalid refkey' };
  return { ok: true, value: { table, refkey, guidKey: GUID_KEY[table] ?? 'guid' } };
}

export function parseLang(lang: unknown): Parsed<string> {
  if (typeof lang !== 'string' || !/^[a-z]{2,3}$/i.test(lang)) return { ok: false, error: 'Invalid lang' };
  const l = normalizeInternalLang(lang);
  const supported = env.SUPPORTED_LANGUAGES.split(',').map(normalizeInternalLang);
  return supported.includes(l) ? { ok: true, value: l } : { ok: false, error: 'Unsupported lang' };
}

export function parseLimit(limit: unknown): number {
  const n = Number(limit);
  return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_LIMIT) : 100;
}

export function canWriteTranslations(userId: string): boolean {
  return env.TRANSLATOR_USERS.split(',').map((u) => u.trim()).filter(Boolean).includes(userId);
}

type Db = Kysely<DB>;
const rowsOf = async <T>(q: ReturnType<typeof sql<T>>, db: Db): Promise<T[]> => (await q.execute(db)).rows as T[];

/** People, with their name/title in `lang`, who appear in the verses selected by `whereCol`. */
const peopleFor = (db: Db, lang: string, col: 'page' | 'section' | 'guid', value: string) =>
  rowsOf<{ slug: string; name: string | null; title: string | null; slug_count: number }>(
    sql`SELECT bom_people.slug,
          (SELECT vt.value FROM bom_translation vt WHERE vt.refkey = 'name' AND vt.guid = bom_people.slug AND vt.lang = ${lang}) AS name,
          (SELECT vt.value FROM bom_translation vt WHERE vt.refkey = 'title' AND vt.guid = bom_people.slug AND vt.lang = ${lang}) AS title,
          COUNT(bom_index.slug) AS slug_count
        FROM bom_text
        JOIN bom_lookup ON bom_text.guid = bom_lookup.text_guid
        JOIN bom_index ON bom_lookup.verse_id = bom_index.verse_id
        JOIN bom_people ON bom_index.slug = bom_people.slug
        WHERE ${sql.ref(`bom_text.${col}`)} = ${value}
        GROUP BY bom_people.slug ORDER BY slug_count DESC`,
    db,
  );

const imagesFor = (db: Db, where: 'page' | 'section' | 'guid', value: string) =>
  rowsOf<{ id: number }>(
    where === 'guid'
      ? sql`SELECT id FROM bom_xtras_image WHERE location_guid = ${value}`
      : sql`SELECT id FROM bom_xtras_image WHERE location_guid IN (SELECT guid FROM bom_text WHERE ${sql.ref(where)} = ${value})`,
    db,
  ).then((r) => r.map((x) => x.id));

const verseRefs = (db: Db, lang: string, slug: string) =>
  rowsOf<{ ref: string; text: string }>(
    sql`SELECT CONCAT(book, ' ', chapter, ':', verse) AS ref, text FROM lds_scriptures_translations
        WHERE lang = ${lang} AND verse_id IN (SELECT verse_id FROM bom_index WHERE slug = ${slug})`,
    db,
  );

/** Strip the {Name|slug} / [Name|slug] reference markup, keeping the display text. */
export const plainNarration = (s: string): string => s.replace(/\{(.+?)\|(.+?)\}/g, '$1').replace(/\[(.+?)\|(.+?)\]/g, '$1');

/** Strip tags and the verse/italic markers from a stored text block. */
export const plainText = (s: string): string =>
  s.replace(/<[^>]+>/g, '').replace(/_/g, '').trim().replace(/\[[ic]\]\d+\[\/[ic]\]/g, '').replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();

export async function contextFor(db: Db, table: string, guid: string, lang: string): Promise<Record<string, unknown> | null> {
  switch (table) {
    case 'bom_page': {
      const section_titles = (await rowsOf<{ section_title: string }>(
        sql`SELECT value AS section_title FROM bom_section s JOIN bom_translation x ON s.guid = x.guid AND x.lang = ${lang} AND x.refkey = 'title' WHERE s.parent = ${guid}`, db)).map((r) => r.section_title);
      return { section_titles, page_images: await imagesFor(db, 'page', guid), page_people: await peopleFor(db, lang, 'page', guid) };
    }
    case 'bom_section': {
      const narrations = (await rowsOf<{ narration: string }>(
        sql`SELECT value AS narration FROM bom_narration n JOIN bom_sectionrow sr ON n.parent = sr.guid JOIN bom_section s ON sr.parent = s.guid
            JOIN bom_translation x ON n.guid = x.guid AND x.lang = ${lang} AND x.refkey = 'description' WHERE s.guid = ${guid}`, db)).map((r) => plainNarration(r.narration));
      return { narrations, section_images: await imagesFor(db, 'section', guid), section_people: await peopleFor(db, lang, 'section', guid) };
    }
    case 'bom_text': {
      const row = (await rowsOf<{ text_content: string }>(
        sql`SELECT value AS text_content FROM bom_translation WHERE guid = ${guid} AND lang = ${lang} AND refkey = 'content'`, db))[0];
      return { text_content: row ? plainText(row.text_content) : undefined, text_images: await imagesFor(db, 'guid', guid), text_people: await peopleFor(db, lang, 'guid', guid) };
    }
    case 'bom_people': return { people_refs: await verseRefs(db, lang, guid) };
    case 'bom_places': return { place_refs: await verseRefs(db, lang, guid) };
    default: return null;
  }
}

async function principalOf(db: Db, authorization: string | undefined): Promise<Principal | null> {
  const m = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  return m ? verifyToken(db, m[1]!) : null;
}

export async function translateRoutes(app: FastifyInstance, opts: { db: Db }): Promise<void> {
  const { db } = opts;
  app.post('/translate', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const who = await principalOf(db, req.headers.authorization);
    if (!who) return reply.code(401).send({ error: 'Login required' });
    const action = body.action;

    if (action === 'list') {
      const t = parseTarget(body.table ?? 'bom_people', body.refkey ?? 'name');
      if (!t.ok) return reply.code(400).send({ error: t.error });
      const lang = parseLang(body.lang ?? 'vn');
      if (!lang.ok) return reply.code(400).send({ error: lang.error });
      const { table, refkey, guidKey } = t.value;
      const rows = await rowsOf<{ id: number; guid: string; src: string; dst: string }>(
        sql`SELECT x.id, x.guid, p.${sql.id(refkey)} AS src, x.value AS dst
            FROM ${sql.id(table)} p
            JOIN bom_translation x ON p.${sql.id(guidKey)} = x.guid AND x.refkey = ${refkey} AND x.lang = ${lang.value}
              AND x.score IS NULL AND x.contributor <> ${who.userId}
            ORDER BY x.id LIMIT ${parseLimit(body.limit)}`, db);
      // bom_text rows whose source ends in a digit are numbering stubs, not prose
      return rows.filter((r) => !(table === 'bom_text' && /\d$/.test(String(r.src))));
    }

    if (action === 'context') {
      const lang = parseLang(body.lang);
      if (!lang.ok) return reply.code(400).send({ error: lang.error });
      if (typeof body.guid !== 'string' || !body.guid) return reply.code(400).send({ error: 'guid required' });
      const ctx = await contextFor(db, String(body.table), body.guid, lang.value);
      return ctx ?? reply.code(400).send({ error: 'Invalid table or refkey' });
    }

    if (action === 'audit' || action === 'update') {
      if (!canWriteTranslations(who.userId)) return reply.code(403).send({ error: 'Translation writes are not enabled for this user' });
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid id' });
      if (action === 'audit') {
        const score = Number(body.score);
        if (score !== 0 && score !== 1) return reply.code(400).send({ error: 'Invalid score' });
        await sql`UPDATE bom_translation SET auditor = ${who.userId}, score = ${score} WHERE id = ${id}`.execute(db);
      } else {
        if (typeof body.value !== 'string' || body.value.length > MAX_VALUE_CHARS) return reply.code(400).send({ error: 'Invalid value' });
        await sql`UPDATE bom_translation SET prev_value = value, value = ${body.value}, contributor = ${who.userId}, auditor = NULL, score = NULL WHERE id = ${id}`.execute(db);
      }
      return { success: true };
    }

    return reply.code(404).send({ error: 'Invalid action' });
  });
}
