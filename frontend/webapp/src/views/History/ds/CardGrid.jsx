import "../history-tokens.css";
import "./ds.css";

// One grid for every History card list. Columns follow the item count, not just
// the viewport, so a group of one or two sources never strands empty columns
// (the old per-group masonry kept 3–4 column tracks regardless).
// density: "dense" 3/2/1 columns, "reading" 2/1, "list" 1.
export default function CardGrid({ density = "dense", count, children }) {
  const n = count != null ? count : Array.isArray(children) ? children.length : 1;
  return (
    <div className={`hx-grid is-${density}`} data-n={Math.min(n, 3)}>
      {children}
    </div>
  );
}
