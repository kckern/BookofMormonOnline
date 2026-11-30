# History archive data defects found by the UI audit

**Date:** 2026-11-30 (investigated 2026-11-29 against dev, read-only)
**Status:** Applied 2026-11-30 to `bom_prd` (one guarded transaction, admin login): defects 1, 3, 4, 5, 6 (a-d, without the optional generic citation and without slug renames) and 7 (a-c: 91+23 ISO dates, 14 entity rows). **Not applied:** defect 2 (needs MS 5873 checked), the 3 translation date ranges, translation teasers, the 51 sibling `quote_is_witness_voice` rows, Emma Smith/William B. Smith 'Self' bylines (1273, 1277, 1110), and the 1213/1075 duplicate decision. Pre-change copy of every touched row (plus all translation rows): `~/db-backups/history-2026-11-30-pre-datafix.json` on the dev host. Verified on the live site (no 'Invalid date', no entities, no 'Self', Abner Cole byline). **Update 2026-12-01:** the open items were decided in `docs/bugs/2026-12-01-history-data-decisions.md` and 11 rows were applied in one guarded transaction (5 `quote_is_witness_voice` corrections out of the 54 reviewed, the 3 'Self' bylines, the 3 translation ranges converted to ISO start dates with the original kept in `metadata.date_text`). Kept on purpose: 1213 (the only card of the obituary on Peter Whitmer Jr.'s page) and 1265. Still open: defect 2 (1524, needs MS 5873), translation teasers. Pre-change copy: `~/db-backups/history-2026-12-01-pre-decisions.json`.
The text below is the original proposal.
**Scope:** table `bom_xtras_history` (PK `seq`, unique `slug`), archives `witnesses` (360 rows) and `translation` (155 rows).
Related, earlier write-up: `docs/bugs/2026-07-19-witnesses-ingest-timestamp-dates.md` (access/ingest dates written into `date`/`event_date`; defect 1 is one row of that cluster).

## How this was gathered

Read-only SELECTs as `bom_dev_ro` through the dev tunnel. No secret values were printed or recorded. No write was issued.

Column semantics in this table (inferred from the data, no schema comments):

| column | meaning |
|---|---|
| `author` | the byline: the speaker or reporter of the passage |
| `principal` | the witness or person the card is filed under |
| `document` | card title, normally `"<principal> — <author>"` in the witnesses archive |
| `year` | publication year of the source; `event_year` and `event_date` are the event date |
| `date` | document date, free text in the data (ISO in every archive except `translation`) |
| `teaser` | the card summary |
| `metadata` (JSON) | `reporter_label` and `quote_speaker` mirror `author`; `quote_is_witness_voice` and `quote_contains_witness_speech` are flags |

## How to run the SQL

Run each block as the admin login through the tunnel, one defect at a time.

1. Run the pre-image SELECT and confirm it returns exactly the rows named.
2. Run the transaction body.
3. Check the post-image SELECT. `COMMIT` if it is right, otherwise `ROLLBACK`.

Every `UPDATE` and `DELETE` is keyed on the primary key `seq` and asserts the expected slug. `ROW_COUNT()` must equal the number of rows in the `WHERE`. If it does not, `ROLLBACK`.

Confidence is per proposal: **high** means the fix is mechanical and the evidence is in the row. **medium** means the fix is probably right but rests on one inference. **low** means a human must check the source.

---

## 1. Duplicate Lucy Mack Smith 1845 "Eight Witnesses" passage

| | `seq` 1266 | `seq` 1269 |
|---|---|---|
| slug | `1829-06-lucy-mack-smith-eight-witnesses` | `2021-08-11-lucy-mack-smith-eight-witnesses` |
| `date` / `event_date` | `1845` / `1829-06` | `2021-08-11` / `2021-08-11` (both are the website access date) |
| `year` / `event_year` | 1845 / 1829 | 1845 / 1829 |
| `type` | History | Manuscript |
| `link`, `archive_id` | NULL | josephsmithpapers.org `.../lucy-mack-smith-history-1845/160`, "The Joseph Smith Papers" |
| citation | `Lucy Mack Smith, History, 1845, 155–57.` | `... 155–157, The Joseph Smith Papers website, accessed August 11, 2021` |
| transcript | 473 chars, print-edition excerpt | 1,268 chars, JSP transcription with `<del>` edit marks and the "[Testimony of Eight Witnesses]" bracket |
| metadata | `source:csv`, `reaction`, `source_row` | `source:mormonr`, `mormonr_url`, `mormonr_record_id`, `hearsay_tags`, `external_source_url`, `secondary_rescued(_note)`, `date_text` |

Both rows describe the same passage: both give the same `money_quote`, the same teaser idea and the same `quote_is_witness_voice=false`.

**Recommendation (confidence: medium).** Keep 1266. Its slug and `event_date` are correct, and its slug is a permalink that was not tainted by the ingest-date default. Copy the unique fields of 1269 into it, then delete 1269. The unique fields are `link`, `archive_id`, and the provenance keys in `metadata`. That keeps the Joseph Smith Papers link, which 1266 lacks.

Needs human judgement:
- Whether to also adopt 1269's longer transcript. It carries editorial `<del>` markup and a bracketed placeholder, so it is deliberately **not** copied below. It is easy to add.
- Whether the citation should become the JSP one. It is not changed below. The JSP citation has an access date and no useful scholarly value beyond the link.
- `metadata.people` on 1269 is corrupted by CSV quoting (`"\"Joseph Smith"`, `"Sr.\""`). It is deliberately not copied.
- The only references to either slug found in the repo are in docs. I could not search other tables for references (the schema has no obvious slug foreign key). If bookmarks matter, 1269's slug could redirect, but it was an ingest-date slug and is unlikely to have been shared.

```sql
-- Pre-image
SELECT seq, slug, date, event_date, type, link, archive_id, CHAR_LENGTH(transcript) tlen
FROM bom_xtras_history WHERE seq IN (1266, 1269);

START TRANSACTION;

UPDATE bom_xtras_history k
JOIN bom_xtras_history d ON d.seq = 1269
   AND d.slug = '2021-08-11-lucy-mack-smith-eight-witnesses'
SET k.link       = d.link,
    k.archive_id = d.archive_id,
    k.metadata   = JSON_MERGE_PATCH(k.metadata, JSON_OBJECT(
        'mormonr_url',         JSON_UNQUOTE(JSON_EXTRACT(d.metadata, '$.mormonr_url')),
        'mormonr_record_id',   JSON_UNQUOTE(JSON_EXTRACT(d.metadata, '$.mormonr_record_id')),
        'external_source_url', JSON_UNQUOTE(JSON_EXTRACT(d.metadata, '$.external_source_url')),
        'document_type',       'Manuscript',
        'hearsay_tags',        JSON_EXTRACT(d.metadata, '$.hearsay_tags')))
WHERE k.seq = 1266 AND k.slug = '1829-06-lucy-mack-smith-eight-witnesses';
SELECT ROW_COUNT();   -- expect 1

DELETE FROM bom_xtras_history
WHERE seq = 1269 AND slug = '2021-08-11-lucy-mack-smith-eight-witnesses';
SELECT ROW_COUNT();   -- expect 1

-- Post-image
SELECT seq, slug, link, archive_id, JSON_KEYS(metadata) FROM bom_xtras_history
WHERE seq IN (1266, 1269);   -- expect only 1266
-- COMMIT;  or  ROLLBACK;
```

**Same defect, not in this task's list.** Ten other witnesses rows have an access date as `date`/`event_date` and as the slug prefix (for example `seq` 1382, 1378, 1379 on the same Lucy page). They are listed in the 2026-07-19 doc. They need real source dates, so no SQL is proposed here.

---

## 2. Peter Whitmer Jr. journal: date 1831-12-13 vs citation "December 13, 1830"

Row `seq` 1524, slug `1831-12-13-peter-whitmer-jr`.

Current: `year=1831`, `event_year=1831`, `date=event_date=1831-12-13`. Citation: `Peter Whitmer, Jr., Journal, December 13, 1830, MS 5873, CHL`. `metadata.reference` also says 1830, but `metadata.date_text` says `Dec 13, 1831`. So the source record disagrees with itself. The transcript begins "1830 the word of the Lord came unto me ... on the tenth month", which supports 1830 as the year of the events described. It does not date the entry itself.

**Proposed (confidence: low-medium).** Set `year`, `event_year` to 1830 and `date`, `event_date` to `1830-12-13`, matching the citation (two of three internal sources agree).

Needs human judgement: check the Church History Library catalog for MS 5873. The entry may be a later retrospective written in 1831, in which case the date is right and the citation is wrong. If so, change the citation instead. The slug is a permalink. The block below changes it. Delete the `slug = ...` line to keep the old URL. The target slug `1830-12-13-peter-whitmer-jr` is free.

```sql
SELECT seq, slug, year, event_year, date, event_date, citation
FROM bom_xtras_history WHERE seq = 1524;

START TRANSACTION;
UPDATE bom_xtras_history
SET year = 1830, event_year = 1830,
    date = '1830-12-13', event_date = '1830-12-13',
    slug = '1830-12-13-peter-whitmer-jr',
    metadata = JSON_SET(metadata, '$.date_text', 'Dec 13, 1830')
WHERE seq = 1524 AND slug = '1831-12-13-peter-whitmer-jr';
SELECT ROW_COUNT();   -- expect 1
SELECT seq, slug, year, event_year, date, event_date FROM bom_xtras_history WHERE seq = 1524;
-- COMMIT;  or  ROLLBACK;
```

---

## 3. Oliver Cowdery obituary row: date "1835" vs Peter Whitmer Jr.'s death (Sept 1836)

Row `seq` 1213, slug `1836-12-oliver-cowdery-christian-whitmer-and-peter-whitmer-jr`.

Current: `date='1835'`, `year=1836`, `event_year=1836`, `event_date='1836-12'`, citation `Oliver Cowdery, Messenger and Advocate, 1835`. The transcript says Peter Whitmer Jr. died "the 22nd of September last". Christian died 27 November 1835. The piece is "The Closing Year", December 1836. So `date` is wrong. The citation's "1835" is also wrong. Probably someone took Christian's death year.

Evidence from siblings: `seq` 1075 (same article, `date=1836-12-31`, full citation: `"The Closing Year," Messenger and Advocate 3, no. 3, December 1836, 426`) and `seq` 1214 (`date='1836'`, same slug prefix).

**Proposed (confidence: high for date, medium for citation).** `date='1836-12'` (matches the row's own `event_date`; the exact day is 31 Dec on 1075 but this row only has month precision). Citation changed to the 1075 form.

Notes for a human:
- 1213 shares the **same transcript** as 1075, so it is a near-duplicate of that card. Deciding whether to merge or delete is an editorial call, so no DELETE is proposed.
- 1214 cites page `42`, while 1075 cites `426`. This looks like a truncation. Fix it only after checking the source. Not included below.

```sql
SELECT seq, slug, date, event_date, citation FROM bom_xtras_history WHERE seq IN (1213, 1075, 1214);

START TRANSACTION;
UPDATE bom_xtras_history
SET date = '1836-12',
    citation = 'Oliver Cowdery, "The Closing Year," <em>Messenger and Advocate</em> 3, no. 3, December 1836, 426'
WHERE seq = 1213 AND slug = '1836-12-oliver-cowdery-christian-whitmer-and-peter-whitmer-jr';
SELECT ROW_COUNT();   -- expect 1
SELECT seq, date, event_date, citation FROM bom_xtras_history WHERE seq = 1213;
-- COMMIT;  or  ROLLBACK;
```

---

## 4. "Whitmar" card: the byline holds the person reported on, not the speaker

Row `seq` 1265, slug `1831-03-19-whitmar-eight-witnesses`.

Current: `author='Whitmar'`, `principal='Eight Witnesses'`, `document='Eight Witnesses — Whitmar'`, `teaser='Whitmar recounts being led by Joseph Smith to a field...'`, `metadata.reporter_label='Whitmar'`. But `metadata.quote_speaker` is already `Abner Cole`. The citation is "Gold Bible, No. 6", The Reflector (Palmyra), 19 March 1831, p. 126, which is Abner Cole's ("Obadiah Dogberry") article. "Whitmar" is Cole's spelling of the Whitmer he reports on. The transcript's own opening is "Whitmar relates that he was led by Smith...".

Context: this card's transcript is a one-paragraph excerpt of the full article stored as `seq` 809 (`1831-03-19-abner-cole-david-whitmer`, `author='Abner Cole'`, `principal='David Whitmer'`). In 809, "Whitmar relates" appears at offset 1026 of the transcript. 809 already treats it as David Whitmer. This is a second card for the same article.

**Proposed (confidence: high for byline fields, low for principal).**
- `author` → `Abner Cole`.
- `document` → `Eight Witnesses — Abner Cole`.
- `metadata.reporter_label` → `Abner Cole`.
- `teaser` reworded so the reporter is the subject.
- `slug`, `principal` and the `money_quote` text are **not** changed. The quote is verbatim and must keep "Whitmar".

Needs human judgement:
- Which Whitmer is meant. 809 says David. If it is David, `principal` should probably be `David Whitmer` and this card is largely redundant with 809. That is an editorial call, so no DELETE is proposed.
- Whether to rename the slug to `1831-03-19-abner-cole-eight-witnesses`. It is free, but it changes the permalink.

```sql
SELECT seq, slug, author, principal, document, teaser,
       JSON_EXTRACT(metadata,'$.reporter_label') rl
FROM bom_xtras_history WHERE seq = 1265;

START TRANSACTION;
UPDATE bom_xtras_history
SET author   = 'Abner Cole',
    document = 'Eight Witnesses — Abner Cole',
    teaser   = 'Abner Cole, in The Reflector, reports a Whitmer''s account of being led by Joseph Smith to a field where they found the book lying on the ground.',
    metadata = JSON_SET(metadata, '$.reporter_label', 'Abner Cole')
WHERE seq = 1265 AND slug = '1831-03-19-whitmar-eight-witnesses';
SELECT ROW_COUNT();   -- expect 1
SELECT seq, author, document, teaser FROM bom_xtras_history WHERE seq = 1265;
-- COMMIT;  or  ROLLBACK;
```

---

## 5. Thomas Ford row flagged as the witness's own voice

Row `seq` 820, slug `1854-thomas-ford-eight-witnesses`. `author='Thomas Ford'`, `principal='Eight Witnesses'`.

`metadata.quote_is_witness_voice = true` and `quote_contains_witness_speech = true`. Ford is Illinois governor writing in *A History of Illinois* (1854), and the teaser says he claims the Eight were "self-deluded". The `money_quote` is Ford's paraphrase ("the said Smith ... they did handle with their hands"), not their words. Every comparable row sets both flags false, for example 1266 and 1269.

**Proposed (confidence: high for `quote_is_witness_voice`; medium for `quote_contains_witness_speech`).** Set `quote_is_witness_voice=false`. The second flag is also set false, since the text is Ford's paraphrase of the testimony, not a transcription.

Needs human judgement: **51 other witnesses rows** (all with `author` different from `principal`, for example `seq` 794, 830, 890, 968, 973) also carry `quote_is_witness_voice=true`. Many of these are third-party reminiscences that may legitimately quote the witness. This audit did not review them and no bulk change is proposed.

```sql
SELECT seq, slug, JSON_EXTRACT(metadata,'$.quote_is_witness_voice') v,
       JSON_EXTRACT(metadata,'$.quote_contains_witness_speech') s
FROM bom_xtras_history WHERE seq = 820;

START TRANSACTION;
UPDATE bom_xtras_history
SET metadata = JSON_SET(metadata,
      '$.quote_is_witness_voice', CAST('false' AS JSON),
      '$.quote_contains_witness_speech', CAST('false' AS JSON))
WHERE seq = 820 AND slug = '1854-thomas-ford-eight-witnesses';
SELECT ROW_COUNT();   -- expect 1
SELECT seq, JSON_EXTRACT(metadata,'$.quote_is_witness_voice') v FROM bom_xtras_history WHERE seq = 820;  -- expect false
-- COMMIT;  or  ROLLBACK;
```

---

## 6. Lucy Mack Smith witness page

### 6a. Bylines "Self" (confidence: high that these are wrong)

Five rows in the whole table have `author='Self'`, all in `witnesses`. Two are on the Lucy page. Their `metadata.reporter_label` is also `Self`, and the `document` title reads `"<principal> — Self"`.

| seq | slug | principal | notes |
|---|---|---|---|
| 932 | `1853-self-lucy-mack-smith` | Lucy Mack Smith | *Biographical Sketches* (1853), p. 101. A first-person quote. |
| 1377 | `1906-11-01-self-lucy-mack-smith` | Lucy Mack Smith | see 6b |
| 1273 | `1879-10-01-self-emma-smith` | Emma Smith | **not on this page**, same defect (Saints' Herald interview) |
| 1277 | `1931-11-27-self-emma-smith` | Emma Smith | **not on this page**, same defect; the interviewee is Emma, the interviewer and recorder are others, so the byline needs checking |
| 1110 | `1883-self-william-b-smith` | William B. Smith | **not on this page**, same defect (*William Smith on Mormonism*) |

The proper byline is the principal when the witness is speaking for themselves, which matches `quote_speaker` on 1110. For 1273 and 1277 a human should confirm who the speaker is, since Emma's statements were taken down by interviewers. The SQL below covers the two Lucy rows only.

### 6b. The 6 January 1831 letter dated 1 Nov 1906 (`seq` 1377)

Current: `date=event_date=1906-11-01`, `year=1906`, `type='Diary Entry'`, `author='Self'`, `document='Lucy Mack Smith — Self'`. Citation: `Lucy Mack Smith to Solomon Mack, 6 Jan 1831, cit. Elders' Journal (1 Nov 1906):60-62.` So 1 Nov 1906 is the reprint date in the *Elders' Journal*, and the document is a letter, not a diary entry.

**Proposed (confidence: high for date and type; medium for the slug).** `date = event_date = 1831-01-06`, `event_year=1831`, `type='Letter'`, `author='Lucy Mack Smith'`. `year` stays 1906 (publication year, consistent with the convention for other rows). The slug `1831-01-06-lucy-mack-smith-solomon-mack` is free. Keep or drop the slug line as a permalink decision.

Also note the `link` points to a boap.org page that is a compilation, not the source. This is not changed.

### 6c. Cards with no byline (`seq` 1384, 1385, 1386)

All three have `author=NULL`, `citation=NULL`, `principal='Lucy Mack Smith'` and `year=1845` (so they are from her 1845 *History*). Slugs `1827-lucy-mack-smith`, `1827-09-22-lucy-mack-smith`, `1827-09-lucy-mack-smith`. The transcript is in her voice. **Proposed (confidence: high for the byline).** `author='Lucy Mack Smith'` and `metadata.reporter_label` the same. The `citation` is NULL on all three. A human has to supply the page. A proposed generic citation, "Lucy Mack Smith, History, 1845" (confidence: medium), is included in the SQL as a separate statement. Skip it if you would rather have the real page numbers. Also, `document` is just `Lucy Mack Smith` on all three; no change proposed.

### 6d. Two Sally Parker, August 1838 near-duplicate cards

| | `seq` 936 | `seq` 1375 |
|---|---|---|
| slug | `1838-08-26-sally-bradford-parker-lucy-mack-smith` | `1838-08-26-sally-parker-lucy-mack-smith` |
| `date` | `1838-08-26` | `2020` (the PDF upload year) |
| `type` | Letter | Newspaper Article (wrong) |
| link | FamilySearch ark (primary) | BYU Studies PDF (secondary) |
| transcript | 3,137 chars, full letter; the 1375 sentence ("The plates were in the house and sometimes in the woods for eight months...") appears at offset 2511 | 120 chars, one sentence |

1375 is a strict subset of 936 with worse metadata. **Proposed (confidence: medium-high).** Delete 1375, keep 936. Human check: 1375 carries a "spelling modernized" modernised-text citation, so if the site wants the modernised sentence shown separately, keep it and only fix its `date` and `type`. Also check that the Lucy page's displayed quote is not read from 1375.

```sql
-- Pre-image
SELECT seq, slug, author, principal, type, date, event_date, document, citation,
       JSON_EXTRACT(metadata,'$.reporter_label') rl
FROM bom_xtras_history WHERE seq IN (932, 1377, 1384, 1385, 1386, 936, 1375);
SELECT slug FROM bom_xtras_history WHERE slug = '1831-01-06-lucy-mack-smith-solomon-mack';  -- expect empty

START TRANSACTION;

-- 6a: Self byline on the 1853 Biographical Sketches card
UPDATE bom_xtras_history
SET author = 'Lucy Mack Smith',
    document = 'Lucy Mack Smith — Biographical Sketches (1853)',
    metadata = JSON_SET(metadata, '$.reporter_label', 'Lucy Mack Smith')
WHERE seq = 932 AND slug = '1853-self-lucy-mack-smith';
SELECT ROW_COUNT();   -- expect 1

-- 6b: the 6 Jan 1831 letter
UPDATE bom_xtras_history
SET author = 'Lucy Mack Smith',
    type = 'Letter',
    date = '1831-01-06', event_date = '1831-01-06', event_year = 1831,
    document = 'Lucy Mack Smith to Solomon Mack (6 January 1831)',
    slug = '1831-01-06-lucy-mack-smith-solomon-mack',
    metadata = JSON_SET(metadata, '$.reporter_label', 'Lucy Mack Smith')
WHERE seq = 1377 AND slug = '1906-11-01-self-lucy-mack-smith';
SELECT ROW_COUNT();   -- expect 1

-- 6c: no byline
UPDATE bom_xtras_history
SET author = 'Lucy Mack Smith',
    metadata = JSON_SET(metadata, '$.reporter_label', 'Lucy Mack Smith')
WHERE seq IN (1384, 1385, 1386) AND author IS NULL
  AND slug IN ('1827-lucy-mack-smith', '1827-09-22-lucy-mack-smith', '1827-09-lucy-mack-smith');
SELECT ROW_COUNT();   -- expect 3

-- 6c (optional, confidence medium): generic citation
UPDATE bom_xtras_history
SET citation = 'Lucy Mack Smith, History, 1845'
WHERE seq IN (1384, 1385, 1386) AND citation IS NULL;
SELECT ROW_COUNT();   -- expect 3

-- 6d: remove the subset duplicate
DELETE FROM bom_xtras_history
WHERE seq = 1375 AND slug = '1838-08-26-sally-parker-lucy-mack-smith';
SELECT ROW_COUNT();   -- expect 1

-- Post-image
SELECT seq, slug, author, type, date, event_date, document
FROM bom_xtras_history WHERE seq IN (932, 1377, 1384, 1385, 1386, 936, 1375);  -- 1375 absent
-- COMMIT;  or  ROLLBACK;
```

---

## 7. Translation archive normalisation

Table `bom_xtras_history`, `archive='translation'`, 155 rows. The UI's "title" is the `document` column and its "summary" is `teaser`.

### Findings (all confirmed by query)

**Date format.** `translation` is the only archive with non-ISO dates. The other four archives have zero.

| form | rows | example |
|---|---|---|
| `Mon D, YYYY` | 91 | `Jul 17, 1829` |
| `Mon YYYY` | 23 | `Jul 1828` |
| `YYYY` | 38 | `1833` (already fine) |
| ranges | 3 | `Dec 1827 - Feb 1828`, `1838 - 1839`, `1844 - 1845` |

In every row `date = event_date`, and `year = event_year`. All 91 day-precision dates are valid calendar dates. Every slug already starts with the ISO form of its date, except the three ranges. So the slug is a safe cross-check, and no slug has to change.

**Summary equals title.** 155 of 155 rows have `teaser = '<p>' || document || '</p>'`. The frontend already hides the duplicate title (`isDuplicateTitle` in `frontend/webapp/src/views/History/TranslationSources.jsx`, and the comment at line 108), so users do not see it twice. But the summary field carries no information beyond the title.

**HTML entities.** 14 rows have `&#x27;` in `document`, and the same 14 in `teaser`. 34 occurrences in total, no other entity types. This is the single-encoded form. The UI audit saw `&amp;#x27;`, so a second escape is being applied somewhere between the DB and the page. I did not trace it. Fixing the data at rest is right regardless, but verify afterwards on dev that the page shows an apostrophe. Eg. `seq` 1572, 1594, 1606, 1612, 1615, 1626, 1630, 1637 (first 8 of 14). (The `lost-116-pages` archive has 3 rows with `&amp;` in `document`, outside this scope but the same class of problem.)

**'-00' placeholders.** None. No row in any archive has `-00` in `date` or `event_date`, and no translation slug contains `-00`.

### Proposed migration (proposal only, run against a copy first)

Confidence: high for entities, high for the 114 single-date conversions, low for ranges and for summaries.

```sql
-- Pre-image counts
SELECT SUM(date REGEXP '^[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}$') mdy,
       SUM(date REGEXP '^[A-Z][a-z]{2} [0-9]{4}$') my,
       SUM(document LIKE '%&#x27;%') ent
FROM bom_xtras_history WHERE archive = 'translation';   -- expect 91, 23, 14

START TRANSACTION;

-- (a) "Aug 11, 1829" -> "1829-08-11"   (event_date is identical in every row)
UPDATE bom_xtras_history
SET date       = DATE_FORMAT(STR_TO_DATE(date, '%b %e, %Y'), '%Y-%m-%d'),
    event_date = DATE_FORMAT(STR_TO_DATE(event_date, '%b %e, %Y'), '%Y-%m-%d')
WHERE archive = 'translation'
  AND date REGEXP '^[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}$'
  AND date = event_date;
SELECT ROW_COUNT();   -- expect 91

-- (b) "Jul 1828" -> "1828-07"
UPDATE bom_xtras_history
SET date       = DATE_FORMAT(STR_TO_DATE(CONCAT('1 ', date), '%e %b %Y'), '%Y-%m'),
    event_date = DATE_FORMAT(STR_TO_DATE(CONCAT('1 ', event_date), '%e %b %Y'), '%Y-%m')
WHERE archive = 'translation'
  AND date REGEXP '^[A-Z][a-z]{2} [0-9]{4}$'
  AND date = event_date;
SELECT ROW_COUNT();   -- expect 23

-- (c) entities, in the title and the summary
UPDATE bom_xtras_history
SET document = REPLACE(document, '&#x27;', ''''),
    teaser   = REPLACE(teaser,   '&#x27;', '''')
WHERE archive = 'translation' AND (document LIKE '%&#x27;%' OR teaser LIKE '%&#x27;%');
SELECT ROW_COUNT();   -- expect 14

-- Post-image: every date should now be ISO, except the 3 ranges
SELECT seq, slug, date FROM bom_xtras_history
WHERE archive = 'translation' AND NOT date REGEXP '^[0-9]{4}(-[0-9]{2}){0,2}$';  -- expect 3
-- COMMIT;  or  ROLLBACK;
```

Required before running (a) and (b): grep the frontend for consumers that parse the old format. `HistorySourceCard.jsx` passes `doc.date` through a `displayDate` prop. I did not read how `displayDate` handles an ISO string for the translation view. The other archives already pass ISO, so it very likely works, but check. Also check any date sort (lexicographic sort of `Aug ...` strings is wrong today, and gets fixed by this change).

**Ranges (3 rows, confidence: low, needs a decision).** `seq` 1565 (`Dec 1827 - Feb 1828`), 1631 (`1838 - 1839`), 1654 (`1844 - 1845`). Not converted above. The options are the ISO 8601 interval `1827-12/1828-02`, or the start date in `date` and the end in a new field. Decide first how the heatmap and sort should place them. The slug and `year` already carry the start year.

**Summary equals title (confidence: low, needs a design decision).** Do not set `teaser` to NULL. `sampleArchiveDoc` in `backend/src/graphql/resolvers/homesampler.ts` selects `WHERE teaser IS NOT NULL AND CHAR_LENGTH(teaser) > 30` for the featured translation tile, and that tile would go empty. Options: (1) leave as is, since the frontend already de-duplicates; (2) generate a real summary from `transcript` through an editorial or LLM pass and write it to `teaser` (in a script that writes a review CSV first, then applies by `seq`); (3) loosen the sampler. Option 2 script outline: select rows where `teaser` equals the wrapped title, produce a 1-2 sentence summary of `transcript` (strip the `slate-html` wrapper), write `seq, slug, old, new` to a CSV for human review, then apply `UPDATE ... WHERE seq = ? AND teaser = ?` (the second condition makes it safe to re-run).

---

## Summary of what needs a human

| defect | confidence | the human call |
|---|---|---|
| 1 duplicate Lucy passage | medium | keep 1266, merge JSP link in, delete 1269; decide on transcript and citation |
| 2 Peter Whitmer Jr. date | low-medium | check MS 5873 to decide whether the date or the citation is wrong |
| 3 Cowdery obituary date | high / medium | confirm citation text; decide what to do with the duplicate transcript on 1075 |
| 4 "Whitmar" card | high / low | which Whitmer; whether the card is redundant with 809 |
| 5 Thomas Ford flag | high | none for this row; 51 sibling rows have the flag on and were not reviewed |
| 6 Lucy page | high / medium | page numbers for 1384-1386; slug rename on 1377; confirm 1375 holds nothing unique; Emma and William B. "Self" rows |
| 7 translation normalisation | high / low | date ranges; whether to author real summaries; verify the double-escape source |
