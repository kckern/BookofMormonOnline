import labelOr from "src/views/Home/tiles/_ds/labelOr";

/** Failure notice with retry for a list view (announced; never an endless spinner). */
export function ListError({ onRetry }) {
  return (
    <div role="alert" className="text-center" style={{ margin: "2em 0" }}>
      <p>{labelOr("list_load_failed", "This list could not be loaded.")}</p>
      <button type="button" onClick={onRetry}>{labelOr("try_again", "Try again")}</button>
    </div>
  );
}

/** Loaded-but-nothing-to-show notice (empty data or filters that match nothing). */
export function ListEmpty() {
  return <p className="text-center" style={{ margin: "2em 0" }}>{labelOr("no_results", "No results")}</p>;
}
