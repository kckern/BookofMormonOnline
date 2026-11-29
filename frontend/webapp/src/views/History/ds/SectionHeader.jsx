import "../history-tokens.css";
import "./ds.css";

// Group heading. variant "time" = quiet rule (years/decades); "editorial" =
// prose heading with optional blurb. A declared `gap` renders the hole in the
// record as content, in the same block family as a card group.
export default function SectionHeader({ id, heading, blurb, gap, count, variant = "time" }) {
  return (
    <>
      <h2 id={id} className={`hx-section is-${variant}`}>
        {heading}
        {count != null ? <span className="hx-section-count">{count}</span> : null}
      </h2>
      {blurb ? <p className="hx-section-blurb">{blurb}</p> : null}
      {gap ? <p className="hx-gap">{gap}</p> : null}
    </>
  );
}
