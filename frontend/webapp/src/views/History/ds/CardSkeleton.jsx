import CardGrid from "./CardGrid";

// Placeholder with the real controls-row and card geometry so the swap to real
// content doesn't jump the scrollbar or push anything the reader is looking at.
export default function CardSkeleton() {
  return (
    <div aria-hidden="true" className="hx-skel">
      <div className="hx-filterbar hx-skel-controls" />
      <div className="hx-section hx-skel-head">&nbsp;</div>
      <CardGrid density="dense" count={3}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="historySourceCard hx-skel-card" />
        ))}
      </CardGrid>
    </div>
  );
}

