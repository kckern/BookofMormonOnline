import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import labelOr from "src/views/Home/tiles/_ds/labelOr";

/** First focusable element in the shell: jumps keyboard users past the header + sidebar (WCAG 2.4.1). */
export function SkipLink() {
  const go = (e) => {
    const main = document.getElementById("main-panel");
    if (!main) return;
    e.preventDefault(); // a bare #hash would also change the router location
    main.focus();
    main.scrollIntoView?.({ block: "start" });
  };
  return (
    <a className="skip-link" href="#main-panel" onClick={go}>
      {labelOr("skip_to_content", "Skip to main content")}
    </a>
  );
}

// "Reading Plan | Book of Mormon Online" -> "Reading Plan"
const pageTitle = () => (document.title || "").replace(/\s*[|•–]\s*Book of Mormon Online.*$/i, "").trim();

/**
 * After a client-side navigation: tell screen readers which view they are on (polite live region),
 * move focus into <main> (otherwise it stays on the old link or <body>, WCAG 4.1.3 / 2.4.3), and make
 * sure the page has exactly one <h1>: views that already render one are left alone; for the rest a
 * visually hidden h1 carries the page title so the heading outline starts with the page, not the
 * language menu.
 */
export function RouteAnnouncer() {
  const { pathname } = useLocation();
  const first = useRef(true);
  const [announcement, setAnnouncement] = useState("");
  const [fallbackH1, setFallbackH1] = useState("");

  // announce + focus on route CHANGES (not on the initial load)
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    const t = setTimeout(() => {
      setAnnouncement(pageTitle() || pathname);
      const main = document.getElementById("main-panel");
      if (main) main.focus({ preventScroll: true });
    }, 50);
    return () => clearTimeout(t);
  }, [pathname]);

  // keep exactly one h1: add a hidden one only when the view has none of its own
  useEffect(() => {
    const main = document.getElementById("main-panel");
    if (!main) return undefined;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const own = [...main.querySelectorAll("h1")].filter((h) => !h.hasAttribute("data-route-heading"));
        setFallbackH1(own.length ? "" : pageTitle());
      });
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(main, { childList: true, subtree: true });
    const titleEl = document.querySelector("title");
    const mt = titleEl ? new MutationObserver(sync) : null;
    if (mt) mt.observe(titleEl, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      if (mt) mt.disconnect();
    };
  }, [pathname]);

  return (
    <>
      <div role="status" aria-live="polite" className="visually-hidden">
        {announcement}
      </div>
      {fallbackH1 ? (
        <h1 className="visually-hidden" data-route-heading="">
          {fallbackH1}
        </h1>
      ) : null}
    </>
  );
}
