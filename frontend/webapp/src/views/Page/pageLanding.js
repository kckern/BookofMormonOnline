/**
 * Pure landing decisions for Page (kept out of the component so they test).
 */

/**
 * Whether a fresh page identity should reset the window to the top before its
 * data arrives. Deep links that land on a row/section/fax position the
 * viewport themselves once the page renders. A /commentary/:id or /image/:id
 * link does too — but only seconds later, after the note → host page lookup;
 * until then the old scroll offset (often thousands of px down Home) sat over a
 * one-screen Loader and the reader saw a blank navy curtain (audit
 * commentary-D5). So note links reset like a plain page.
 */
export function resetsToTopOnLanding(initOpen = {}) {
  return !(initOpen.textId || initOpen.goToSection || initOpen.faxVersion);
}

/**
 * The URL a row open should write while a note deeplink is resolving to its
 * host row. Null = leave the URL alone: the reader asked for /commentary/:id,
 * and writing the host row slug first bounced the address bar
 * (/commentary/N → /jesus/74 → /commentary/N) before the note opened.
 * `mounted: false` (the Page is gone) → null as well.
 */
export function rowSlugDuringNoteLanding({ resolvingNoteLink, slug, mounted = true }) {
  // A Page that has unmounted (Back left mid-landing) owns no URL any more
  // (R6 commentary-E1).
  if (!mounted) return null;
  return resolvingNoteLink ? null : slug;
}

/**
 * The rows a textId deeplink will open, read from the page DATA so they can be
 * rendered open on the very first paint. Without this the rows rendered shut
 * and the deeplink campaign expanded them ~1.5s later, shoving the rest of the
 * first section down (~170px on phones, CLS ~0.13).
 *
 * Mirrors usePageInit's buildOpenList (which reads the DOM): the target is the
 * text whose slug is `${pageSlug}/${textId}`, else the first one whose last
 * segment equals textId (bare-leaf alias); a quote target also opens its host
 * row first. Document order: section → row → text → its quotes. Returns
 * [parent?, target] or [] when there is no textId or no match.
 */
export function deeplinkOpenSlugs(pageData, { pageSlug, textId } = {}) {
  if (!pageData?.sections || textId == null || textId === "") return [];
  const texts = []; // { slug, parent } in document order
  for (const section of pageData.sections) {
    for (const row of section?.rows || []) {
      const text = row?.narration?.text;
      if (!text?.slug) continue;
      texts.push({ slug: text.slug, parent: null });
      for (const q of text.quotes || []) {
        if (q?.slug) texts.push({ slug: q.slug, parent: text.slug });
      }
    }
  }
  const want = `${pageSlug}/${textId}`;
  const hit =
    texts.find((t) => t.slug === want) ||
    texts.find((t) => t.slug.split("/").pop() === String(textId));
  if (!hit) return [];
  return hit.parent && hit.parent !== hit.slug ? [hit.parent, hit.slug] : [hit.slug];
}
