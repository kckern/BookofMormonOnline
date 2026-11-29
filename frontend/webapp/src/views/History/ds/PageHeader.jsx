import "../history-tokens.css";
import "./ds.css";

// Page title block: one h1, optional lede. Centered for collections, left for subjects.
export default function PageHeader({ title, lede, align = "center", children }) {
  return (
    <header className={`hx-pageheader is-${align}`}>
      <h1 className="hx-title">{title}</h1>
      {lede ? <p className="hx-lede">{lede}</p> : null}
      {children}
    </header>
  );
}
