
import Parser from "html-react-parser";
import { assetUrl } from "src/models/BoMOnlineAPI";
import { withBrackets, renderMoneyQuote } from "../_Common/moneyQuote";
import Chip from "./ds/Chip";
import Quote from "./ds/Quote";
import "./history-tokens.css";
import "./HistorySourceCard.css";

// Re-exported for backward compatibility (tests import withBrackets from here).
export { withBrackets, renderMoneyQuote };

// Comparable text: tags stripped, entities decoded, whitespace/punctuation folded.
const plain = (html) => {
  const s = String(html || "").replace(/<[^>]*>/g, " ");
  let t = s;
  if (typeof document !== "undefined") {
    const el = document.createElement("textarea");
    el.innerHTML = s;
    t = el.value;
  }
  return t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
};

// A title that merely repeats the teaser (same sentence, ±a few words). A short
// real title the teaser happens to mention ("American Antiquities") is kept.
export function isDuplicateTitle(title, teaser) {
  const a = plain(title);
  const b = plain(teaser);
  if (!a || !b) return false;
  return b.includes(a) && a.length >= 0.8 * b.length;
}

// Reliability facets, currently carried only by the lost-116-pages archive.
// Three independent facets, deliberately NOT collapsed into one score: a
// single-witness contemporaneous notice and a well-corroborated late
// recollection are differently trustworthy, not rankable on one axis.
// Renders nothing when a doc carries none of them, so other archives are
// untouched. See docs/specs/2026-08-18-lost-116-pages-archive.md §4.
export function ReliabilityFacets({ doc, part = "all" }) {
  if (!doc) return null;
  const chain = Array.isArray(doc.provenance_chain) ? doc.provenance_chain : null;
  const hasChain = !!(chain && chain.length);
  if (!doc.proximity && !doc.attestation && !hasChain) return null;
  const showChain = hasChain && part !== "chips";
  const showChips = (doc.proximity || doc.attestation) && part !== "chain";
  if (!showChain && !showChips) return null;
  return (
    <div className="historyFacets">
      {showChain && (
        <div className="facetChain" title="How the information reached this document">
          {chain.map((step, i) => (
            <span key={i} className="facetChainStep">
              {i > 0 && <span className="facetChainArrow"> &rarr; </span>}
              {step}
            </span>
          ))}
        </div>
      )}
      {showChips && (
        <div className="facetChips">
          {doc.proximity && (
            <Chip kind="facet" tone={doc.proximity === "contemporaneous" ? "gold" : "neutral"} className={"facetChip facetProximity is-" + doc.proximity}>
              {doc.proximity === "contemporaneous" ? "contemporaneous" : "recollection"}
            </Chip>
          )}
          {doc.attestation && (
            <Chip kind="facet" className={"facetChip facetAttestation is-" + doc.attestation}>
              {doc.attestation === "independent" ? "independently attested" : "single witness"}
            </Chip>
          )}
        </div>
      )}
    </div>
  );
}

// One historical-source card, money-quote-led. Shared by the witness view and
// the reception main view. variant="reception" additionally shows the source
// (header) and document title (support); variant="witness" is the original
// witness card, unchanged. onOpen(doc) fires on click (both open a popup).
// Letters only, lowercased: "Peter Whitmer, Jr." and "Peter Whitmer Jr." compare equal.
const nameKey = (s) => String(s || "").toLowerCase().replace(/[^a-z]/g, "");

export default function HistorySourceCard({ doc, variant = "reception", displayDate, onOpen, subject, ownWordsLabel = "In his own words" }) {
  if (!doc) return null;
  const isReception = variant === "reception";
  const dateText = displayDate ? displayDate(doc.date) : (doc.date || "");
  const firsthand = !!doc.quote_is_witness_voice;
  // "In his own words" is only true when the speaker IS the page's subject. On a
  // subject page (e.g. Joseph Smith) a contemporary reporter's firsthand account
  // (Lucy Mack Smith) is attributed to her but must not wear the subject's badge.
  // `subject` is a name or a list of names (a witness's principalNames, which
  // include the group statement they signed, e.g. "Eight Witnesses").
  const speakerKey = nameKey(doc.quote_speaker);
  const subjects = (Array.isArray(subject) ? subject : subject ? [subject] : []).map(nameKey).filter(Boolean);
  const ownWords = firsthand && (!subjects.length || (!!speakerKey && subjects.some((s) => speakerKey.includes(s))));
  // Attribution shown outside the quote itself, for a card with no money quote to
  // attribute (or a quote that already names a different reporter in its own
  // footer) — a bare quote_speaker there would otherwise be the only place a
  // reader learns who this account is from.
  const byline = doc.reporter_label || doc.author;
  // A thumbnail is the first facsimile page, so it exists only when the document has facsimile
  // pages (Reception: 580/580; Translation: 0/155). Requesting one for every document 404'd 155
  // times on /history/translation and the card then collapsed the empty thumb (a layout shift).
  const hasThumb = !!doc.id && Number(doc.pages) > 0;
  const open = () => onOpen && onOpen(doc);
  // Translation rows carry the same sentence as teaser AND document title; the card
  // printed it twice. Show the title only when it says something the teaser doesn't.
  const docTitleDup = isDuplicateTitle(doc.document, doc.teaser);
  const hasSource = isReception && !!doc.source;
  return (
    <div
      className={`historycard historySourceCard card${firsthand ? " is-firsthand" : ""}`}
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
      }}
    >
      <div className={"historyHeader" + (hasSource ? " has-source" : "")}>
        <Chip kind="date" className="dateChip">{dateText}</Chip>
        {isReception && doc.source && <div className="historySource">{doc.source}</div>}
        {byline && <div className="historyByline">{byline}</div>}
        <ReliabilityFacets doc={doc} part="chips" />
      </div>

      {/* Lead with the money quote when present (attribution rule lives in Quote). */}
      {doc.money_quote && <Quote doc={doc} size="card" />}

      {doc.teaser && <div className="historyTeaserText">{Parser(doc.teaser)}</div>}

      {ownWords && <Chip kind="firsthand" className="firsthand-badge">{ownWordsLabel}</Chip>}

      <div className="historySupport">
        {hasThumb && (
          <div className="historyThumb">
            <img
              style={{ aspectRatio: "1 / " + (parseFloat(doc.aspect) || 1) }}
              src={`${assetUrl}/history/thumbs/${String(doc.id).padStart(4, "0")}`}
              alt={doc.document}
              loading="lazy"
              onError={(e) => {
                const wrap = e.currentTarget.closest(".historyThumb");
                if (wrap) wrap.style.display = "none";
              }}
            />
          </div>
        )}
        {isReception ? (
          <div className="historySupportMain">
            <ReliabilityFacets doc={doc} part="chain" />
            {doc.document && !docTitleDup && <h5 className="historyDocTitle">{Parser(String(doc.document))}</h5>}
            {doc.citation && <div className="citation">{Parser(doc.citation + "")}</div>}
          </div>
        ) : (
          doc.citation && <div className="citation">{Parser(doc.citation + "")}</div>
        )}
      </div>
    </div>
  );
}
