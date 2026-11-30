/** @format */
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import moment from "moment";
import CardGrid from "./ds/CardGrid";
import SubjectRail from "./ds/SubjectRail";
import { displayDate, dateSortKey } from "./ds/formatDate";
import CardSkeleton from "./ds/CardSkeleton";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { label } from "../../models/Utils";
import { useAppController } from "src/contexts/AppControllerContext";
import HistoryBreadcrumb from "./HistoryBreadcrumb";
import HistorySourceCard from "./HistorySourceCard";
import WitnessLifeHeatmap from "./WitnessLifeHeatmap";
import { matchesYearMonth } from "./witnessSources";
import "./Witnesses.css";

// The translator himself — a single-subject page in the Witnesses format
// (portrait hero + a life-timeline heatmap + a column of money-quote source
// cards), driven by the 'joseph-smith-statements' history archive.

const JOSEPH = {
  slug: "joseph-smith",
  name: "Joseph Smith",
  birthday: "1805-12-23",
  deathday: "1844-06-27",
};

// A statement is "reported" (non-direct) when its author is someone other than
// Joseph himself — a contemporary recording what Joseph said or did. Those
// follow the witnesses pattern: attribute the quote to the reporter. Joseph's
// own statements (author is Joseph) stay unattributed (the whole page is his).
const isReported = (doc) =>
  !!doc.author && doc.author !== doc.principal && !/joseph\s*smith/i.test(doc.author);
const attributeReporter = (doc) =>
  isReported(doc)
    ? {
        ...doc,
        quote_speaker: doc.quote_speaker || doc.author,
        quote_is_witness_voice: doc.quote_is_witness_voice ?? true,
      }
    : doc;

// Order by the date each card PRINTS, not by event_year: a 1853 recollection of
// an 1823 event sat between 1838 and 1839 cards, so the chips jumped around
// (1838, 1853, 1839, 1830). seq breaks ties within a date.
export const sortByShownDate = (list) =>
  [...(list || [])].sort((a, b) => {
    const ka = dateSortKey(a.date, a.year || a.event_year);
    const kb = dateSortKey(b.date, b.year || b.event_year);
    return ka < kb ? -1 : ka > kb ? 1 : (a.seq || 0) - (b.seq || 0);
  });

export default function JosephSmith() {
  const appController = useAppController();
  const [sources, setSources] = useState(null);
  const [selectedYearMonth, setSelectedYearMonth] = useState(null);

  useEffect(() => {
    document.title = "Joseph Smith | " + label("home_title");
  }, []);

  useEffect(() => {
    let alive = true;
    BoMOnlineAPI({ history: { archive: "joseph-smith-statements" } }).then((r) => {
      if (!alive) return;
      const list = (r && r.history) || [];
      setSources(sortByShownDate(list));
    });
    return () => {
      alive = false;
    };
  }, []);

  const visibleSources = useMemo(() => {
    if (!sources) return sources;
    if (!selectedYearMonth) return sources;
    return sources.filter((s) => matchesYearMonth(s, selectedYearMonth));
  }, [sources, selectedYearMonth]);

  // replaceSlug: the auto-open on a /:source deep link replaces that URL rather
  // than pushing a second entry, so one Back returns to where the link was tapped.
  const openSource = (doc, { replaceSlug = false } = {}) => {
    if (!doc) return;
    appController.functions.setPopUp({
      type: "history",
      ids: [doc.slug],
      popUpData: doc,
      underSlug: "history/joseph-smith",
      vhtop: 10,
      ...(replaceSlug ? { replaceSlug: true } : {}),
    });
  };

  // /history/joseph-smith/<slug> (the Home tile's CTA) opens that statement
  // over the page — the witness route's mechanism. Once per slug: setPopUp
  // hands consumers a new appController, which would otherwise re-fire this.
  const { source: sourceSlug } = useParams();
  const autoOpened = useRef(null);
  useEffect(() => {
    if (!sourceSlug || !sources?.length || !appController) return;
    if (autoOpened.current === sourceSlug) return;
    const doc = sources.find((s) => s.slug === sourceSlug);
    if (!doc) return;
    autoOpened.current = sourceSlug;
    openSource(doc, { replaceSlug: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceSlug, sources, appController]);

  const ageIn1829 = moment("1829-06-28").diff(moment(JOSEPH.birthday), "years");

  return (
    <div className="container" style={{ display: "block" }}>
      <div id="page" className="single-witnesses hx">
        <HistoryBreadcrumb sectionKey="josephSmith" />
        <div className="witness-layout">
          <SubjectRail
            slug="joseph-smith"
            alt="Joseph Smith"
            facts={[
              ["Born", displayDate(JOSEPH.birthday)],
              ["Age in 1829", ageIn1829],
              ["Died", displayDate(JOSEPH.deathday)],
            ]}
            bio={
              <span className="witness-bio-placeholder">
                The translator's own statements on the coming forth of the Book of Mormon.
              </span>
            }
          />

          <main className="witness-sources">
            {sources && sources.length > 0 && (
              <WitnessLifeHeatmap
                witness={JOSEPH}
                sources={sources}
                selectedYearMonth={selectedYearMonth}
                onSelectYearMonth={setSelectedYearMonth}
              />
            )}
            {selectedYearMonth && (
              <div className="witness-sources-head">
                <button
                  type="button"
                  className="witness-filter-chip"
                  onClick={() => setSelectedYearMonth(null)}
                >
                  {selectedYearMonth} <span aria-hidden="true">✕</span>
                </button>
              </div>
            )}
            {sources === null && <CardSkeleton density="reading" count={2} controls={false} />}
            {sources && sources.length === 0 && (
              <div className="witness-sources-empty">No statements available.</div>
            )}
            {visibleSources && visibleSources.length === 0 && sources && sources.length > 0 && (
              <div className="witness-sources-empty">No statements in this month.</div>
            )}
            {visibleSources && visibleSources.length > 0 && (
              <CardGrid density="reading" count={visibleSources.length}>
                {visibleSources.map((doc) => (
                  <HistorySourceCard
                    key={doc.slug}
                    doc={attributeReporter(doc)}
                    subject="Joseph Smith"
                    variant="witness"
                    displayDate={displayDate}
                    onOpen={openSource}
                  />
                ))}
              </CardGrid>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
