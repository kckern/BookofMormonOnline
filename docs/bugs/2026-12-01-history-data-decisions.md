# History archive: decisions on the items left open by the 2026-11-30 data fix

**Date:** 2026-12-01 (reviewed 2026-11-30 against `bom_prd`, read-only, then applied)
**Follows:** `docs/bugs/2026-11-30-history-data-defects.md` (its "Not applied" list).
**Status:** Applied 2026-11-30 to `bom_prd` (admin login, one transaction, each UPDATE keyed on `seq` + `slug` + the expected current value; 11 of 11 affected, committed). Pre-change copy of the 11 rows: `~/db-backups/history-2026-12-01-pre-decisions.json` on the dev host. Verified on https://bookofmormon.online with Playwright: no 'Invalid date' and no 'Self' on the Harris, Whitmer, Cowdery, Emma Smith, William Smith or translation pages. The Strang, Aveson (x2), Clark and Hart-verse cards carry no 'In his own words' badge, and Homer, Hart's dispatch and William Smith's own book still do. The translation chips read 'Dec 1827', '1838', '1844'. Unresolved: 1524 (see c).

The owner delegated these calls. The rule used: change a row only when the row's own text, citation or
sibling rows justify it, and skip anything that needs the source checked.

Table `bom_xtras_history`. Column meanings are as in the 2026-11-30 doc. Two flags matter here:

- `metadata.quote_is_witness_voice`: the `money_quote` is the witness's own words. Together with
  `quote_speaker` matching the page subject, this drives the "In his/her own words" badge
  (`HistorySourceCard.jsx`) and the "quote — Speaker" layout (`ds/Quote.jsx`). When it is false the card
  shows "Speaker: “quote”" (reported speech) and no badge.
- `metadata.quote_contains_witness_speech`: the quote contains words attributed to the witness at all.

## (a) `quote_is_witness_voice = true` on rows where `author != principal`

Today's query (`archive='witnesses' AND author <> principal AND quote_is_witness_voice = true`) returns
**54** rows, not 51. The 3 extra are string mismatches of the same person (830 `Emma Hale Smith` vs
`Emma Smith`, 1110 `Self`, 1368 `The Saints Herald` / `Katherine`), not new cases.

For each row I read the `money_quote`, the citation, and the 200 characters of transcript before the
quote (the lead-in shows how the reporter introduces it). 49 rows are a reporter or interviewer giving
the witness's words as direct, first-person speech ("he said:", "He—I did so!", Q/A transcripts,
affidavits quoting the witness). Those stay `true`. Second-hand chains (a son retelling a father's
visit, 1509; Brigham Young retelling a Michigan lawyer, 1064) stay `true` too: the flag records that the
words are offered as the witness's own speech, and the hearsay chain is already carried by the byline
and `hearsay_tags`.

Five rows change:

| seq | slug | before (v / s) | after (v / s) | reason | confidence |
|---|---|---|---|---|---|
| 1093 | `1851-james-j-strang-three-witnesses` | true / true | false / false | The quote is the "TESTIMONY" printed in Strang's *Book of the Law of the Lord* (1851). Its own text says "James J. Strang has the plates of the ancient Book of the Law of the Lord ... and has shown them to us". The speakers are the witnesses to Strang's plates, not the Book of Mormon Three Witnesses. The card is filed under `Three Witnesses`, so it currently wears "In his own words" on the Harris, Cowdery and Whitmer pages. | high |
| 1177 | `1883-08-21-james-h-hart-david-whitmer` | true / true | false / false | Hart's verse account (*The Contributor*, Oct 1883): "I met an aged man the other day, / In Richmond...". The quote ("My written statement I have ne'er denied; / I saw the messenger...") is rhymed couplets Hart composed. It is not Whitmer's words. Hart's prose dispatch of the same interview (1176) keeps `true`. | high |
| 1022 | `1874-07-10-robert-aveson-martin-harris` | true / true | false / false | The transcript introduces the quote with "he replied **in substance**:". The reporter says himself that it is a paraphrase. | medium-high |
| 1411 | `1927-04-16-robert-aveson-martin-harris` | true / true | false / false | The same Aveson article and quote as 1022 ("he replied in substance:"). | medium-high |
| 1467 | `1840-08-31-john-a-clark-martin-harris` | true / true | false / true | The `money_quote` begins with the reporter's own words ("Harris replied, “Yes, I saw them...”"). It is third-hand: an unnamed Palmyra lawyer told Clark. Harris's words are inside it, so `contains_witness_speech` stays true. The quote as a whole is not in his voice, though. | medium |

Rows reviewed and kept `true` (49): 794, 830, 890, 896, 968, 973, 976, 977, 987, 988, 994, 1004, 1009,
1010, 1018, 1019, 1064, 1067, 1069, 1110, 1152, 1161, 1166, 1171, 1176, 1182, 1183, 1186, 1194, 1219,
1220, 1221, 1222, 1223, 1225, 1233, 1251, 1314, 1316, 1329, 1368, 1402, 1441, 1455, 1464, 1492, 1509,
1547, 1555.

Noted, not changed:
- 1093's `quote_speaker` is `Three Witnesses`. With the flag false, the card now shows
  "Three Witnesses: “We examined [the plates]...”", which still names the wrong group. The row text
  carries no signer names, so I could not set a correct speaker. Its `principal` (filed under the Three
  Witnesses) is also questionable for the same reason. Both need a source check.
- 1022 and 1411 are the same Aveson article with two different dates (1874-07-10 is the interview, 1927
  is the publication). They are a near-duplicate pair. Not merged.

## (b) "Self" bylines

The convention (`docs/bugs/2026-11-30-history-data-defects.md`, applied to Lucy Mack Smith rows 932 and
1377) is: `author` is the speaker when the witness speaks for themselves, or the reporter when someone
else recorded it. `document` is `<principal> — <author or source>`, and `metadata.reporter_label` mirrors
`author`.

| seq | before | after | reason | confidence |
|---|---|---|---|---|
| 1110 | author `Self`; document `William B. Smith — Self`; reporter_label `Self` | author `William B. Smith`; document `William B. Smith — William Smith on Mormonism (1883)`; reporter_label `William B. Smith` | *William Smith on Mormonism* is his own book. `quote_speaker` is already `William B. Smith`. The document form follows 932 (`Lucy Mack Smith — Biographical Sketches (1853)`). | high |
| 1273 | author `Self`; document `Emma Smith — Self`; reporter_label `Self` | author `Emma Smith`; document `Emma Smith — Saints’ Herald interview (1879)`; reporter_label `Emma Smith` | This is the Saints' Herald 1 Oct 1879 Q/A ("Last Testimony of Sister Emma"). Its transcript is Emma's answer. The row names no interviewer. Sibling 830, the same interview and page, bylines the interviewee (`Emma Hale Smith`). I used the `principal` spelling, as 932 does. | high |
| 1277 | author `Self`; document `Emma Smith — Self`; reporter_label `Self` | author `Parley P. Pratt Jr. and Nels Madsen`; document `Emma Smith — Parley P. Pratt Jr. and Nels Madsen`; reporter_label the same | The citation is "Interview by Parley P. Pratt, Jr. recorded by Nels Madsen, 27 November 1931". The row's date is 1931 and Emma died in 1879, so the record is the recorder's later account. Emma is the speaker of the quoted words. The interviewer and the recorder are the reporters. A joint byline follows the existing precedent `Orson Pratt and Joseph F. Smith` (1222/1223), so I did not have to choose one of them. | medium |

Slugs (`...-self-...`) are permalinks and were not renamed.

## (c) Peter Whitmer Jr. journal, row 1524: UNRESOLVED, no change

`slug 1831-12-13-peter-whitmer-jr`. `date`, `event_date` = `1831-12-13`. `metadata.date_text` =
`Dec 13, 1831`. Both `citation` and `metadata.reference` say "December 13, 1830". All three come from one
upstream record (mormonr `4LyZub-0U3Z5d`), so "two of three agree" counts one source twice.

The transcript is a retrospective. It opens "1830 the word of the Lord came unto me ... on the tenth month"
and then summarizes the mission to the "tribe of Bufolow" and to Ohio ("we Babtised one 100 and thirty
members"). A heading year like "1830" and a summary of past travel fit either an entry of 13 Dec 1830 or
one of 13 Dec 1831 that looks back. Nothing in the row settles it. Deciding would take the manuscript
(MS 5873, the catalog link is on the row) or outside history that I was told not to treat as fact. Date
and citation are left as they are. Next step: check the dated page image of MS 5873, then fix whichever
field is wrong.

## (d) Translation date ranges

Consumers checked:
- `frontend/webapp/src/views/History/ds/formatDate.js`. `displayDate` formats ISO `YYYY` as "1838" and
  `YYYY-MM` as "Dec 1827" (strict moment parse). `dateSortKey` handles both. (The brief's
  `formatDate.js` lives at `ds/formatDate.js`.)
- `TranslationSources.jsx` and `Translation.js` are thin wrappers around `HistoryArchiveFeed`
  (`archive="translation"`), which uses `displayDate` and buckets by `event_year || year`. Those year
  fields are unchanged.
- `witnessSources.js` uses `parseYearMonth`, which takes a `YYYY` or `YYYY-MM` prefix. It accepts both
  forms. It is used for the witnesses and reception archives, not translation.
- Backend: `searchhist.ts` orders by `date` ASC. ISO sorts correctly, which the range text did not.
  `homesampler.ts` and `search/adapters.ts` pass `date` through unparsed. Next SSR
  `app/history/[slug]/page.tsx` prints `date` raw, the same as for the 114 rows converted already.

| seq | before (`date` = `event_date`) | after | `year`/`event_year` | confidence |
|---|---|---|---|---|
| 1565 | `Dec 1827 - Feb 1828` | `1827-12`; `metadata.date_text = 'Dec 1827 - Feb 1828'` | 1827 (kept) | high |
| 1631 | `1838 - 1839` | `1838`; `metadata.date_text = '1838 - 1839'` | 1838 (kept) | high |
| 1654 | `1844 - 1845` | `1844`; `metadata.date_text = '1844 - 1845'` | 1844 (kept) | high |

Each slug already starts with the new start date. Trade-off: the card chip now shows the start only
("Dec 1827", "1838", "1844"). The range survives in `metadata.date_text`, which no surface reads yet.

## (e) Duplicate Cowdery obituary cards (1213 vs 1075), and the "Whitmar" card (1265)

**1213: KEEP (no change).** It has the same article and almost the same transcript as 1075 (937 vs 946
chars, different whitespace and markup). But the rows are filed differently:

- 1075: `principal = 'Oliver Cowdery'`. It shows on Cowdery's page.
- 1213: `principal = 'Christian Whitmer and Peter Whitmer, Jr.'`. It shows on **both** the Christian
  Whitmer and the Peter Whitmer Jr. pages (`people.js` `principalNames`).
- 1214: `principal = 'Christian Whitmer'`, a shorter excerpt.

1213 is the only card for this obituary on Peter Whitmer Jr.'s page. Deleting it would remove his death
notice from his own page, so something unique would be lost. Its date and citation were already
corrected on 2026-11-30. Remaining small items, not changed: 1214 cites page `42` (1075 has `426`;
needs the source), and 1213 duplicates 1214 on Christian's page.

**1265 ("Whitmar", `principal = 'Eight Witnesses'`): KEEP AS IS.** The transcript says "Whitmar relates
that he was led by Smith into an open field, on his father's farm near Waterloo". That is the Whitmer
family farm, so the text fits any Whitmer son. Row 809's reading of it as David is an editorial inference.
David was one of the Three, so if 809 is right, the `Eight Witnesses` filing is wrong. If Cole meant one of
the Eight (John, Jacob, Christian or Peter Jr.), 1265 is right and 809 is wrong. The two cards reach
different pages (809: David's; 1265: the eight pages). Neither is clearly redundant, and the row cannot
tell us which Whitmer Cole meant. Both cards already carry `quote_is_witness_voice=false` and the Abner
Cole byline, so neither shows a wrong badge.

## Applied

11 rows in one guarded transaction: (a) 5, (b) 3, (d) 3. Not applied: (c) 1524, (e) 1213 and 1265.
