import "../history-tokens.css";
import "./ds.css";
import Chip from "./Chip";

// Filter control for one dimension: option chips with counts + an "All" chip,
// active filter shown pressed, "N sources · Clear" summary. Replaces the bare
// <select>. State is owned by the caller (the feed mirrors it to ?query params).
// options: [{ value, label, count }]
export default function FilterBar({ label, allLabel, options, value, onChange, total, shown, required = false }) {
  if (!options || options.length < 2) return null;
  return (
    <div className="hx-filterbar" role="group" aria-label={label}>
      <div className="hx-filter-opts">
        {!required && (
          <button type="button" className={"hx-opt" + (!value ? " is-on" : "")} aria-pressed={!value} onClick={() => onChange("")}>
            {allLabel} <span className="hx-opt-n">{total}</span>
          </button>
        )}
        {options.map((o) => (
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
