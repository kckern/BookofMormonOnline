/** @format */
import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { label } from "src/models/Utils";
import { useAppController } from "src/contexts/AppControllerContext";
import HistoryBreadcrumb from "./HistoryBreadcrumb";
import HistorySourceCard from "./HistorySourceCard";
import CardGrid from "./ds/CardGrid";
import { displayDate } from "./ds/formatDate";
import JumpBar from "./ds/JumpBar";
import SectionHeader from "./ds/SectionHeader";
import PageHeader from "./ds/PageHeader";
import FilterBar from "./ds/FilterBar";
import EmptyState from "./ds/EmptyState";
import CardSkeleton from "./ds/CardSkeleton";
import { useState } from "react";
import { getSection } from "./sections";
import { LOST_PAGES_NARRATIVES } from "./narratives";
import { JSNY_PLACES } from "./places";
import "./history-tokens.css";
import "./HistoryArchiveFeed.css";

const yearOf = (d) => {
  const y = Number(d.event_year || d.year);
  return Number.isFinite(y) && y > 0 ? y : null;
};

// Chronological sort; undated docs last; seq breaks ties within a year.
function sortChronologically(docs) {
  return [...(docs || [])].sort((a, b) => {
    const ya = yearOf(a);
    const yb = yearOf(b);
    if (ya === null && yb === null) return (a.seq || 0) - (b.seq || 0);
    if (ya === null) return 1;
    if (yb === null) return -1;
    return ya - yb || (a.seq || 0) - (b.seq || 0);
  });
}

// Ascending year buckets; items ordered by seq within a year; undated docs last.
export function groupByYearAscending(docs) {
  const buckets = [];
  let cur = null;
  for (const d of sortChronologically(docs)) {
    const y = yearOf(d);
    if (!cur || cur.year !== y) {
      cur = { year: y, items: [] };
      buckets.push(cur);
    }
    cur.items.push(d);
  }
  return buckets;
}

// Ascending decade buckets (1830s, 1840s, …); undated docs last.
export function groupByDecadeAscending(docs) {
  const buckets = [];
  let cur = null;
  for (const d of sortChronologically(docs)) {
    const y = yearOf(d);
    const decade = y === null ? null : Math.floor(y / 10) * 10;
    if (!cur || cur.decade !== decade) {
      cur = { decade, items: [] };
      buckets.push(cur);
    }
    cur.items.push(d);
  }
  return buckets;
}

// Group by an ordered editorial key (lost-pages narrative, JSNY place, …) rather
// than chronologically. Chronology is meaningless for archives whose sources span
// a century but all describe the same short period. `table` is the ordered list of
// {key, title, gap?, blurb?}; entries declaring a `gap` survive with no items so a
// hole in the record still renders. Unknown keys collect last.
export function groupByOrderedKey(docs, field, table) {
  const byKey = new Map();
  for (const d of docs || []) {
    const k = d[field] || "";
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(d);
  }
  const bySeq = (a, b) => (a.seq || 0) - (b.seq || 0);
  const buckets = table.map((n) => ({
    key: n.key,
    heading: n.title,
    blurb: n.blurb || null,
    gap: n.gap || null,
    items: (byKey.get(n.key) || []).sort(bySeq),
  }));
  const known = new Set(table.map((n) => n.key));
  const rest = [...byKey.entries()]
    .filter(([k]) => !known.has(k))
    .flatMap(([, v]) => v)
    .sort(bySeq);
  if (rest.length) buckets.push({ key: null, heading: "Other", blurb: null, gap: null, items: rest });
  return buckets.filter((b) => b.items.length || b.gap);
}

// Distinct keys present in the data, in table order, with counts.
export function orderedKeyOptions(docs, field, table) {
  const counts = new Map();
  for (const d of docs || []) {
    if (d[field]) counts.set(d[field], (counts.get(d[field]) || 0) + 1);
  }
  return table.filter((n) => counts.has(n.key)).map((n) => [n.key, n.title, counts.get(n.key)]);
}

// Back-compat wrappers — the lost-116-pages archive and its tests use these.
export const groupByNarrative = (docs) =>
  groupByOrderedKey(docs, "narrative", LOST_PAGES_NARRATIVES).map((b) => ({ ...b, narrative: b.key }));
export const narrativeOptions = (docs) =>
  orderedKeyOptions(docs, "narrative", LOST_PAGES_NARRATIVES);

// Wide, sparse archives (e.g. Translation spans 1827–1998) group by decade
// instead of dozens of single-item year sections. Threshold: >40yr span.
export function shouldPackFeed(buckets) {
  const years = (buckets || []).map((b) => b.year).filter((y) => y != null);
  if (years.length < 2) return false;
  return years[years.length - 1] - years[0] > 40;
}

// Pack runs of consecutive small groups (fewer cards than the grid has columns)
// into one shared row, left to right, so a decade or narrative with a single
// source sits beside its neighbours instead of stranding a full-width row of
// empty space. Chronological / editorial order is preserved; a group that can
// fill a row on its own keeps its own row. Returns [{ packed, groups }].
export function packGroups(groups, cols = 3) {
  const rows = [];
  let run = null;
  const span = (g) => Math.max(1, Math.min(g.items.length, cols));
  for (const g of groups || []) {
    const small = g.items.length < cols;
    if (!small) {
      run = null;
      rows.push({ packed: false, groups: [g] });
      continue;
    }
    if (run && run.used + span(g) <= cols) {
      run.groups.push(g);
      run.used += span(g);
    } else {
      run = { packed: true, groups: [g], used: span(g) };
      rows.push(run);
    }
  }
  // A small group alone still renders as a packed row: it keeps the row's column
  // tracks, so its cards are the same width as every other card on the page (a
  // lone two-card group used to stretch to two half-width cards).
  return rows.map((r) => ({ packed: r.packed, groups: r.groups }));
}

// One continuous, row-major flow of every card in chronological order. Each item
// knows whether it opens its group (it carries the group heading) and whether it
// shares a row with its group's opening card (its heading slot continues the
// heading's rule), so a decade can start mid-row instead of stranding the end of
// the previous row. `cols` = the grid's current column count.
export function flowItems(groups, cols = 3) {
  const out = [];
  let pos = 0;
  for (const g of groups || []) {
    const startRow = Math.floor(pos / cols);
    g.items.forEach((doc, k) => {
      out.push({
        doc,
        group: g,
        first: k === 0,
        continues: k > 0 && Math.floor(pos / cols) === startRow,
        firstRow: pos < cols,
      });
      pos += 1;
    });
  }
  return out;
}

// The flow's column count, kept in step with .hx-flow's breakpoints in ds.css.
const FLOW_QUERIES = ["(min-width: 1200px)", "(min-width: 700px)"];
function useFlowColumns() {
  const read = () => {
    if (typeof window === "undefined" || !window.matchMedia) return 3;
    return window.matchMedia(FLOW_QUERIES[0]).matches ? 3 : window.matchMedia(FLOW_QUERIES[1]).matches ? 2 : 1;
  };
  const [cols, setCols] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mqs = FLOW_QUERIES.map((q) => window.matchMedia(q));
    const on = () => setCols(read());
    mqs.forEach((m) => (m.addEventListener ? m.addEventListener("change", on) : m.addListener(on)));
    return () => mqs.forEach((m) => (m.removeEventListener ? m.removeEventListener("change", on) : m.removeListener(on)));
  }, []);
  return cols;
}

// Distinct principals with counts, most frequent first.
export function principalOptions(docs) {
  const counts = new Map();
  for (const d of docs || []) {
    if (d.principal) counts.set(d.principal, (counts.get(d.principal) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// A chronological, year-grouped feed of one history archive's accounts, each an
// attributed money-quote card. Reused by /history/translation and
// /history/joseph-smith. archive = the DB archive key; sectionKey = the
// sections.js key (drives title / blurb / breadcrumb / popup underSlug).
const DIMENSIONS = {
  narrative: { field: "narrative", table: LOST_PAGES_NARRATIVES, label: "Narrative", all: "All narratives", empty: "narrative" },
  place: { field: "place", table: JSNY_PLACES, label: "Place", all: "All places", empty: "place" },
};

export default function HistoryArchiveFeed({ archive, sectionKey, groupBy = "chronological" }) {
  const dim = DIMENSIONS[groupBy] || null;
  const byNarrative = !!dim;
  const appController = useAppController();
  const section = getSection(sectionKey) || {};
  const underSlug = (section.path || "/history").replace(/^\//, "");

  const [docs, setDocs] = useState(null);
  const flowCols = useFlowColumns();
  // Filter lives in the URL (?narrative= / ?place= / ?voice=) so it is shareable and
  // survives Back. `principal` keeps its old name: a voice or an editorial key.
  const [params, setParams] = useSearchParams();
  const paramKey = byNarrative ? dim.field : "voice";
  const principal = params.get(paramKey) || "";
  const setPrincipal = (v) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v) next.set(paramKey, v);
        else next.delete(paramKey);
        return next;
      },
      { replace: true }
    );

  useEffect(() => {
    document.title = (section.title || "History") + " | " + label("home_title");
  }, [section.title]);

  useEffect(() => {
    let alive = true;
    setDocs(null);
    BoMOnlineAPI({ history: { archive } }).then((r) => {
      // an archive with no rows can come back as [undefined] (or a non-array); keep only real documents
      if (alive) setDocs(Array.isArray(r && r.history) ? r.history.filter(Boolean) : []);
    });
    return () => {
      alive = false;
    };
  }, [archive]);

  // `filter` holds a principal on chronological archives, a narrative key on
  // narrative ones — one control, two meanings, so the markup stays shared.
  const options = useMemo(
    () =>
      byNarrative
        ? orderedKeyOptions(docs, dim.field, dim.table).map(([key, title, n]) => [key, n, title])
        : principalOptions(docs).map(([p, n]) => [p, n, p]),
    [docs, byNarrative, dim]
  );
  const visible = useMemo(
    () =>
      (docs || []).filter((d) =>
        !principal ? true : byNarrative ? d[dim.field] === principal : d.principal === principal
      ),
    [docs, principal, byNarrative, dim]
  );
  const buckets = useMemo(
    () => (byNarrative ? [] : groupByYearAscending(visible)),
    [visible, byNarrative]
  );
  const packed = useMemo(() => (byNarrative ? false : shouldPackFeed(buckets)), [buckets, byNarrative]);
  // Narrative archives group by manuscript order; wide/sparse chronological
  // archives group by decade; dense ones stay per-year.
  const groups = useMemo(() => {
    if (!byNarrative) return packed ? groupByDecadeAscending(visible) : buckets;
    const all = groupByOrderedKey(visible, dim.field, dim.table);
    // A sourceless narrative survives grouping on its `gap` alone, so when the
    // reader has filtered to one narrative it would otherwise tag along.
    return principal ? all.filter((b) => b.key === principal) : all;
  }, [byNarrative, packed, visible, buckets, principal, dim]);

  // Editorial archives navigate through the FilterBar (same keys); time-grouped
  // ones (years/decades) get a JumpBar when there are enough groups to need one.
  const jumpGroups = useMemo(
    () =>
      byNarrative
        ? []
        : groups.map((b) => {
            const k = packed ? b.decade ?? "undated" : b.year ?? "undated";
            return { id: `grp-${k}`, label: packed ? (b.decade != null ? `${b.decade}s` : "Undated") : String(b.year ?? "Undated"), count: b.items.length };
          }),
    [byNarrative, groups, packed]
  );

  const groupKey = (bucket) =>
    byNarrative ? bucket.key ?? "other" : packed ? bucket.decade ?? "undated" : bucket.year ?? "undated";
  const groupHeading = (bucket) =>
    byNarrative
      ? bucket.heading
      : packed
      ? bucket.decade != null
        ? `${bucket.decade}s`
        : "Undated"
      : String(bucket.year ?? "Undated");
  const card = (doc) => (
    <HistorySourceCard key={doc.slug} doc={doc} variant="reception" displayDate={displayDate} onOpen={openDoc} />
  );

  // One editorial group: its header and card grid. In a packed row the section
  // spans as many of the row's columns as it has cards, and is split into a head
  // and a body that sit on the pack's shared row tracks (subgrid), so a heading
  // that wraps to two lines can't push its cards below its neighbours'.
  const renderGroup = (bucket, inPack) => {
    const key = groupKey(bucket);
    const id = `grp-${key}`;
    const cls = "archiveYearGroup" + (inPack ? " hx-pack-cell" : "");
    const span = inPack ? Math.max(1, Math.min(bucket.items.length, 3)) : undefined;
    const variant = byNarrative ? "editorial" : "time";
    // A declared narrative with no sources renders the gap itself —
    // a stated hole in the record is content, not an empty section.
    const body = bucket.items.length ? (
      <CardGrid density="dense" count={bucket.items.length}>
        {bucket.items.map(card)}
      </CardGrid>
    ) : (
      <p className="hx-gap">{bucket.gap}</p>
    );
    if (inPack) {
      return (
        <section key={key} className={cls} data-span={span}>
          <div className="hx-pack-head">
            <SectionHeader id={id} heading={groupHeading(bucket)} blurb={byNarrative ? bucket.blurb : null} variant={variant} />
          </div>
          <div className="hx-pack-body">{body}</div>
        </section>
      );
    }
    return (
      <section key={key} className={cls}>
        <SectionHeader id={id} heading={groupHeading(bucket)} blurb={byNarrative ? bucket.blurb : null} variant={variant} />
        {body}
      </section>
    );
  };

  // Time-grouped archives: one continuous flow (see flowItems). The first card of
  // each year/decade carries its heading on the flow's shared heading track.
  const renderFlow = () => (
    <div className="hx-flow">
      {flowItems(groups, flowCols).map(({ doc, group, first, continues, firstRow }) => (
        <div
          key={doc.slug}
          className={
            "hx-flow-item" +
            (first ? " starts-group" : "") +
            (continues ? " continues-group" : "") +
            (firstRow ? " is-first-row" : "")
          }
        >
          {first ? (
            <SectionHeader id={`grp-${groupKey(group)}`} heading={groupHeading(group)} variant="time" />
          ) : (
            <div className="hx-flow-spacer" aria-hidden="true" />
          )}
          {card(doc)}
        </div>
      ))}
    </div>
  );

  const openDoc = (doc) =>
    appController.functions.setPopUp({
      type: "history",
      ids: [doc.slug],
      popUpData: doc,
      underSlug,
      vhtop: 10,
    });

  return (
    <div className="container" style={{ display: "block" }}>
      <div id="page" className="historyArchiveFeed hx">
        <HistoryBreadcrumb sectionKey={sectionKey} />
        <PageHeader title={section.title || "History"} lede={section.blurb || null} />

        {docs === null ? (
          <CardSkeleton />
        ) : (
          <>
            <FilterBar
              label={byNarrative ? dim.label : "Voice"}
              allLabel={byNarrative ? dim.all : "All voices"}
              options={options.map(([value, n, text]) => ({ value, count: n, label: text }))}
              value={principal}
              onChange={setPrincipal}
              limit={byNarrative ? undefined : 11}
              total={docs.length}
              shown={visible.length}
            />
            {!byNarrative && !principal ? <JumpBar groups={jumpGroups} /> : null}

            {docs.length === 0 ? (
              <EmptyState message="This collection is still being assembled. Check back soon." />
            ) : visible.length === 0 ? (
              <EmptyState
                kind="filtered"
                message={`No accounts for this ${byNarrative ? dim.empty : "voice"}.`}
                action={{ label: "Show all", onClick: () => setPrincipal("") }}
              />
            ) : !byNarrative ? (
              renderFlow()
            ) : (
              packGroups(groups).map((row) => {
                const rendered = row.groups.map((bucket) => renderGroup(bucket, row.packed));
                return row.packed ? (
                  <div key={"pack-" + rendered[0].key} className="hx-pack">
                    {rendered}
                  </div>
                ) : (
                  rendered[0]
                );
              })
            )}
          </>
        )}
      </div>
    </div>
  );
}
