import "../history-tokens.css";
import "./ds.css";

// Horizontal in-page navigation to group headers (narratives, decades, places).
// Navigation, not a filter: it scrolls to a SectionHeader and never hides cards.
export default function JumpBar({ groups, label = "Jump to" }) {
  if (!groups || groups.length < 3) return null;
  const jump = (id) => (e) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <nav className="hx-jump" aria-label={label}>
      {groups.map((g, i) => (
        <a key={g.id} href={`#${g.id}`} onClick={jump(g.id)} className="hx-jump-link">
          <span className="hx-jump-n">{i + 1}</span>
          {g.label}
          {g.count != null ? <span className="hx-jump-count">{g.count}</span> : null}
        </a>
      ))}
    </nav>
  );
}
