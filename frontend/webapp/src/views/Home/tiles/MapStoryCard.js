
import RefPill from "./RefPill";
import TileImage from "./_ds/TileImage";
import ExpandableText from "./ExpandableText";
import labelOr from "./_ds/labelOr";
import { castName, displayPlaceName, supDigits } from "./textUtils";

const placeLabel = (name, slug) => displayPlaceName(name || slug || "");

const hide = (event) => { event.currentTarget.style.display = "none"; };

// 20px thumbnails: the 256w variant is plenty even at 3x DPR.
const PlaceThumb = ({ slug, sizer }) =>
  sizer ? <span className="mapStoryPlaceThumb" aria-hidden="true" /> : slug ? (
    <TileImage
      className="mapStoryPlaceThumb"
      path={`places/${slug}`}
      widths={[256]}
      sizes="20px"
      width={20}
      height={20}
      alt=""
      onError={hide}
    />
  ) : null;

/**
 * "A, B, C +2" as spans, so a multi-word name can carry its disambiguation
 * digit in `title` while the text stays clean (castName). `names` are castName
 * results; `overflow` is the count not shown.
 */
const Cast = ({ names, overflow }) => (
  <>
    {names.map((person, index) => (
      <span key={`${person.text}-${index}`}>
        {index > 0 ? ", " : ""}
        <span title={person.title}>{person.text}</span>
      </span>
    ))}
    {overflow > 0 ? ` +${overflow}` : ""}
  </>
);

/** The beat's travellers: the cast list, or the legacy free-text field. */
const travelerLine = (move) => {
  const people = (move?.people || []).filter((person) => person?.slug);
  if (!people.length) return move?.travelers ? supDigits(move.travelers) : null;
  const names = people.slice(0, 3).map((person) => castName(person.name || person.slug));
  return <Cast names={names} overflow={people.length - names.length} />;
};

const TravelerFoot = ({ children }) => (
  <p className="mapStoryTravelerText">
    <span className="mapStoryBullet" aria-hidden="true">●</span>
    <strong>{labelOr("mapstory_traveling", "Traveling:")}</strong> {children}
  </p>
);

/**
 * Compact current-beat caption. Sentence first (overhaul Phase 2): the
 * narrative is the card's primary text, then one meta row — scripture ref,
 * duration, and the `from → to` leg demoted to a small line with its
 * thumbnails — then the travellers as the foot. A leg that does not continue
 * from the previous move is drawn dashed on the map, not narrated here.
 */
export function MapStoryMoveCard({ move, step, sizer = false }) {
  const travelers = travelerLine(move);
  const from = placeLabel(move.startName, move.start);
  const to = placeLabel(move.endName, move.end);
  return (
    <section className="mapStoryBeat">
      <div className="mapStoryBeatIndex" aria-hidden="true">{step + 1}</div>
      <div className="mapStoryBeatBody">
        {/* Word-safe fade clamp + in-place Read more (audit C4/H3: the CSS
            ellipsis cut "ministerin…" with no way to read on in Layer 1).
            Four lines: the median sentence (21–31 words) fits, so the pill —
            and the stage reserve it costs every beat (B2 sizers) — is rare. */}
        {move.description ? (
          <ExpandableText className="mapStoryDesc" lines={4} fade>{move.description}</ExpandableText>
        ) : null}
        <div className="mapStoryBeatMeta">
          <RefPill refText={move.ref} className="mapStoryRef" />
          {move.duration ? <span className="mapStoryDuration">{move.duration}</span> : null}
          <span className="mapStoryLeg">
            <span className="mapStoryLegPlace">
              <PlaceThumb slug={move.start} sizer={sizer} />
              <span className="mapStoryLegPlaceName" title={from}>{from}</span>
            </span>
            <span className="mapStoryArrow" aria-hidden="true">→</span>
            <span className="mapStoryLegPlace">
              <PlaceThumb slug={move.end} sizer={sizer} />
              <span className="mapStoryLegPlaceName" title={to}>{to}</span>
            </span>
          </span>
        </div>
        {travelers ? <TravelerFoot>{travelers}</TravelerFoot> : null}
      </div>
    </section>
  );
}

/**
 * Whole-journey summary: the route as its heading and the whole cast. The
 * story's description is the tile header's dek, so it is not repeated here.
 */
export function MapStoryCompleteCard({ heading, travelers }) {
  return (
    <section className="mapStoryBeat mapStoryComplete">
      <div className="mapStoryCompleteMark" aria-hidden="true">✓</div>
      <div className="mapStoryBeatBody">
        <div className="mapStoryCompleteHeading">{heading}</div>
        {/* The whole journey's cast, as the beats' foot line (blind story
            audit 2026-10-20 A1: the complete card had no foot, only slack). */}
        {travelers ? (
          <TravelerFoot>
            <Cast names={travelers.names} overflow={travelers.overflow} />
          </TravelerFoot>
        ) : null}
      </div>
    </section>
  );
}

/** Everyone who travels in the story, in order of appearance: `{ names, overflow }` or null. */
export const journeyTravelers = (moves, max = 4) => {
  const seen = new Map();
  (moves || []).forEach((move) => (move?.people || []).forEach((person) => {
    if (person?.slug && !seen.has(person.slug)) seen.set(person.slug, castName(person.name || person.slug));
  }));
  const names = [...seen.values()];
  if (!names.length) return null;
  return { names: names.slice(0, max), overflow: Math.max(0, names.length - max) };
};
