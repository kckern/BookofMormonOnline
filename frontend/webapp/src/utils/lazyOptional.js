import { lazy } from "react";

/**
 * React.lazy for shell pieces that live OUTSIDE the route error boundary (popups,
 * dialogs, the study drawer). They were split out of the entry chunk (ClickUp
 * 14ymvzx7y60), so a stale tab after a deploy can fail to fetch one. Route chunks
 * fall back to RouteErrorBoundary; here a failed load would unmount the whole app,
 * so it renders nothing instead (index.js's vite:preloadError handler has already
 * had its chance to reload the page).
 *
 * `pick` selects a named export: lazyOptional(() => import("./X"), (m) => m.X).
 */
export default function lazyOptional(factory, pick = (m) => m.default) {
  return lazy(() =>
    factory()
      .then((m) => {
        const Component = pick(m);
        if (!Component) throw new Error("lazy module has no such export");
        return { default: Component };
      })
      .catch((err) => {
        console.error("optional chunk failed to load:", err);
        return { default: () => null };
      }),
  );
}
