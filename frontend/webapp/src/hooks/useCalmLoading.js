import { useEffect, useRef, useState } from "react";

// Keeps a loading indicator from flashing. While `loading` is true the caller
// renders nothing ("wait") for `delay` ms; only if loading is still going on
// after that does it show the loader ("loader"), and once shown the loader
// stays for at least `minShow` ms so it never blinks on and off. A load that
// finishes inside the delay goes straight to the content with no loader frame.
//
// Returns "wait" | "loader" | "content".
export const CALM_DELAY_MS = 300;
export const CALM_MIN_SHOW_MS = 600;

export function useCalmLoading(loading, { delay = CALM_DELAY_MS, minShow = CALM_MIN_SHOW_MS } = {}) {
  const [phase, setPhase] = useState(loading ? "wait" : "content");
  const shownAt = useRef(null);

  useEffect(() => {
    if (loading) {
      if (phase === "content") setPhase("wait");
      if (phase === "loader") return undefined;
      const t = setTimeout(() => {
        shownAt.current = Date.now();
        setPhase("loader");
      }, delay);
      return () => clearTimeout(t);
    }
    // Not loading any more.
    if (phase === "wait") {
      setPhase("content");
      return undefined;
    }
    if (phase === "loader") {
      const left = minShow - (Date.now() - (shownAt.current ?? 0));
      if (left <= 0) {
        setPhase("content");
        return undefined;
      }
      const t = setTimeout(() => setPhase("content"), left);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [loading, phase, delay, minShow]);

  // A load that just ended inside the delay must not keep the old "wait"
  // frame for one more render.
  if (!loading && phase === "wait") return "content";
  // Likewise a load that just started must not render content for a frame.
  if (loading && phase === "content") return "wait";
  return phase;
}
