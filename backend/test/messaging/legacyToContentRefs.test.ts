import { describe, expect, it } from 'vitest';
import { legacyToContentRefs } from '../../src/messaging/contentRefs.js';

const lift = (map: Record<string, number>) => async (slug: string, ordinal: number): Promise<number[]> => {
  const id = map[`${slug}:${ordinal}`];
  return id ? [id] : [];
};

describe('legacyToContentRefs (the backfill rules, live)', () => {
  it('lifts a text link to a verse ref and anchors on the page slug', async () => {
    const r = await legacyToContentRefs(
      { customType: '1-nephi/1', message: 'good', link: { type: 'text', target: '4' } },
      lift({ '1-nephi/1:4': 1004 }),
    );
    expect(r.anchor).toBe('1-nephi/1');
    expect(r.references).toEqual([{ type: 'verse', id: 1004, slug: '1-nephi/1', ordinal: 4, role: 'subject' }]);
  });

  it('keeps an unliftable text link as legacy_text so nothing is lost', async () => {
    const r = await legacyToContentRefs(
      { customType: 'some/page', message: 'x', link: { type: 'text', target: '9' } },
      lift({}),
    );
    expect(r.references).toEqual([{ type: 'legacy_text', slug: 'some/page', ordinal: 9, role: 'subject' }]);
  });

  it('maps com, img, section and fax links', async () => {
    const l = lift({});
    expect((await legacyToContentRefs({ customType: 'p', message: 'm', link: { type: 'com', target: '7' } }, l)).references)
      .toEqual([{ type: 'commentary', id: 7, role: 'subject' }]);
    expect((await legacyToContentRefs({ customType: 'p', message: 'm', link: { type: 'img', target: '8' } }, l)).references)
      .toEqual([{ type: 'image', id: 8, role: 'subject' }]);
    expect((await legacyToContentRefs({ customType: 'p', message: 'm', link: { type: 'section', target: 's1' } }, l)).references)
      .toEqual([{ type: 'section', id: 's1', slug: 'p', role: 'subject' }]);
    expect((await legacyToContentRefs({ customType: 'p', message: 'm', link: { type: 'fax', target: 'f1', aux: 'a' } }, l)).references)
      .toEqual([{ type: 'fax', id: 'f1', aux: 'a', role: 'subject' }]);
  });

  it("treats the '•' body as a highlight-role ref", async () => {
    const r = await legacyToContentRefs({ customType: 'p', message: '•', link: { type: 'com', target: '7' } }, lift({}));
    expect(r.references[0]!.role).toBe('highlight');
  });

  it('appends one highlight ref per highlight text, in order', async () => {
    const r = await legacyToContentRefs({ customType: 'p', message: 'm', highlights: ['first', 'second'] }, lift({}));
    expect(r.references).toEqual([
      { type: 'highlight', role: 'highlight', span: { text: 'first' } },
      { type: 'highlight', role: 'highlight', span: { text: 'second' } },
    ]);
  });

  it('does not anchor on non-page custom types', async () => {
    for (const customType of ['', 'comment', 'formatted_comment', undefined]) {
      const r = await legacyToContentRefs({ customType, message: 'm', highlights: ['h'] }, lift({}));
      expect(r.anchor).toBeNull();
    }
  });

  it('returns nothing to store when there is no link and no highlights', async () => {
    const r = await legacyToContentRefs({ customType: 'p', message: 'plain' }, lift({}));
    expect(r.references).toEqual([]);
  });
});
