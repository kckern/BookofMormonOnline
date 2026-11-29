import { useEffect, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { narrativeOrder } from "../narratives";
import { HISTORY_SECTIONS } from "../sections";
import "../history-tokens.css";
import "./ds.css";

// Archive keys that don't match a section's own `archive` field.
const ARCHIVE_SECTION = { "joseph-smith-statements": "josephSmith", witnesses: "witnesses" };

export function sectionForDoc(doc) {
  if (!doc) return null;
  const key = ARCHIVE_SECTION[doc.archive];
  return HISTORY_SECTIONS.find((s) => (key ? s.key === key : s.archive && s.archive === doc.archive)) || null;
}

// Where a document sits and where to go next: "History › Collection" crumb plus
// "More from <voice>" / "More on <narrative>" links into the filtered collection
// (the FilterBar's query params). Rendered at the top of the document view in the
// modal, the drawer and the entity page, so a document is never a dead end.
// Ordered slugs per archive, fetched once. Same ordering the collection page uses
// (manuscript order for Lost Pages; otherwise year, then seq).
const orderCache = new Map();
function orderedDocs(section, rows) {
  const y = (d) => Number(d.event_year || d.year) || Infinity;
  const seq = (d) => d.seq || 0;
  return [...rows].sort((a, b) =>
    section.key === "lostPages"
      ? narrativeOrder(a.narrative) - narrativeOrder(b.narrative) || seq(a) - seq(b)
      : y(a) - y(b) || seq(a) - seq(b)
  );
}
function useNeighbours(doc, section) {
  const [list, setList] = useState(() => (section && orderCache.get(section.archive)) || null);
  useEffect(() => {
    if (!section || !section.archive || list) return undefined;
    let alive = true;
    Promise.resolve(BoMOnlineAPI({ history: { archive: section.archive } }))
      .then((r) => {
        const rows = Array.isArray(r && r.history) ? r.history.filter(Boolean) : [];
        const ordered = orderedDocs(section, rows);
        orderCache.set(section.archive, ordered);
        if (alive) setList(ordered);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [section, list]);
  if (!list || !doc) return {};
  const i = list.findIndex((d) => d.slug === doc.slug);
  return i < 0 ? {} : { prev: list[i - 1], next: list[i + 1] };
}

export default function DocumentContext({ doc, onOpenDoc }) {
  const inRouter = useInRouterContext();
  const section = sectionForDoc(doc);
  const { prev, next } = useNeighbours(doc, section);
  if (!section) return null;
  const A = ({ to, children }) => (inRouter ? <Link to={to}>{children}</Link> : <a href={to}>{children}</a>);
  // Inside the modal, previous/next swap the popup's document instead of navigating.
  const Step = ({ d, children }) =>
    onOpenDoc ? (
      <a
        href={`/history/${d.slug}`}
        onClick={(e) => {
          e.preventDefault();
          onOpenDoc(d);
        }}
      >
        {children}
      </a>
    ) : (
      <A to={`/history/${d.slug}`}>{children}</A>
    );
  const more = [];
  if (section.key === "translation" && doc.principal) {
    more.push([`${section.path}?voice=${encodeURIComponent(doc.principal)}`, `More from ${doc.principal}`]);
  }
  if (section.key === "lostPages" && doc.narrative) {
    more.push([`${section.path}?narrative=${encodeURIComponent(doc.narrative)}`, "More on this narrative"]);
  }
  if (section.key === "nyPa1820s" && doc.place) {
    more.push([`${section.path}?place=${encodeURIComponent(doc.place)}`, "More from this place"]);
  }
  return (
    <nav className="hx-doccontext" aria-label="Document location">
      <A to="/history">History</A>
      <span className="hx-doccontext-sep"> › </span>
      <A to={section.path}>{section.title}</A>
      {more.map(([to, text]) => (
        <span key={to}>
          <span className="hx-doccontext-sep"> · </span>
          <A to={to}>{text}</A>
        </span>
      ))}
      {prev || next ? (
        <span className="hx-doccontext-step">
          {prev ? <Step d={prev}>‹ Previous</Step> : null}
          {prev && next ? <span className="hx-doccontext-sep"> | </span> : null}
          {next ? <Step d={next}>Next ›</Step> : null}
        </span>
      ) : null}
    </nav>
  );
}
