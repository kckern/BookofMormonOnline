import "../history-tokens.css";
import "./ds.css";
import { useState } from "react";
import Chip from "./Chip";

// Filter control for one dimension: option chips with counts + an "All" chip,
// active filter shown pressed, "N sources · Clear" summary. Replaces the bare
// <select>. State is owned by the caller (the feed mirrors it to ?query params).
// options: [{ value, label, count }]
// limit: show only the first N options (callers pass them most-frequent first)
// behind a "+N more" toggle — Translation has ~110 voices, which rendered as a
// wall of chips taller than the first screen. The active option always shows.
export default function FilterBar({ label, allLabel, options, value, onChange, total, shown, required = false, limit }) {
  const [expanded, setExpanded] = useState(false);
  if (!options || options.length < 2) return null;
  const capped = limit && options.length > limit + 1 && !expanded;
  const list = capped ? options.filter((o, i) => i < limit || o.value === value) : options;
  const hidden = options.length - list.length;
  return (
    <div className="hx-filterbar" role="group" aria-label={label}>
      <div className="hx-filter-opts">
        {!required && (
          <button type="button" className={"hx-opt" + (!value ? " is-on" : "")} aria-pressed={!value} onClick={() => onChange("")}>
            {allLabel} <span className="hx-opt-n">{total}</span>
          </button>
        )}
        {list.map((o) => (
          <button
            key={o.value}
            type="button"
            className={"hx-opt" + (value === o.value ? " is-on" : "")}
            aria-pressed={value === o.value}
            title={o.title}
            onClick={() => onChange(required || value !== o.value ? o.value : "")}
          >
            {o.label}
            {o.count != null ? <span className="hx-opt-n">{o.count}</span> : null}
          </button>
        ))}
        {capped ? (
          <button type="button" className="hx-opt hx-opt-more" aria-expanded="false" onClick={() => setExpanded(true)}>
            +{hidden} more
          </button>
        ) : limit && expanded ? (
          <button type="button" className="hx-opt hx-opt-more" aria-expanded="true" onClick={() => setExpanded(false)}>
            Fewer
          </button>
        ) : null}
      </div>
      {value && !required ? (
        <div className="hx-filter-summary">
          <Chip kind="filter" tone="gold" onRemove={() => onChange("")}>
            {options.find((o) => o.value === value)?.label}
          </Chip>
          <span>{shown} sources</span>
        </div>
      ) : null}
    </div>
  );
}
