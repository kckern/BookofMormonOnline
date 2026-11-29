import "../history-tokens.css";
import "./ds.css";

// One chip family for History. kind: date | facet | firsthand | count | filter.
// tone "gold" is the single accent. onRemove turns it into a removable filter chip.
export default function Chip({ kind = "facet", tone = "neutral", onRemove, className = "", children, ...rest }) {
  return (
    <span className={`hx-chip is-${kind} is-${tone} ${className}`.trim()} {...rest}>
      {children}
      {onRemove ? (
        <button type="button" className="hx-chip-x" aria-label="Remove filter" onClick={onRemove}>
          &times;
        </button>
      ) : null}
    </span>
  );
}
