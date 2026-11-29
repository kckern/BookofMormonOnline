import "../history-tokens.css";
import "./ds.css";

// One empty/loading/filtered/not-found block. `action` = { label, onClick }.
export default function EmptyState({ kind = "empty", message, action }) {
  return (
    <div className={`hx-empty is-${kind}`} role={kind === "loading" ? "status" : undefined}>
      {message}
      {action ? (
        <>
          {" "}
          <button type="button" className="hx-empty-action" onClick={action.onClick}>
            {action.label}
          </button>
        </>
      ) : null}
    </div>
  );
}
