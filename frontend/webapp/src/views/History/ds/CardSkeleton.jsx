import CardGrid from "./CardGrid";

// Placeholder with the real controls-row and card geometry so the swap to real
// content doesn't jump the scrollbar or push anything the reader is looking at.
// density/count mirror the CardGrid the page will render (archive feeds: dense
// three-up with a filter row; subject pages: reading two-up, no controls).
export default function CardSkeleton({ density = "dense", count = 3, controls = true }) {
  return (
    <div aria-hidden="true" className="hx-skel">
      {controls ? <div className="hx-filterbar hx-skel-controls" /> : null}
      <div className="hx-section hx-skel-head">&nbsp;</div>
      <CardGrid density={density} count={count}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="historySourceCard hx-skel-card" />
        ))}
      </CardGrid>
    </div>
  );
}
