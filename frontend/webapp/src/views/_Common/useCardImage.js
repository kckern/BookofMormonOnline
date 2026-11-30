import { useCallback, useEffect, useState } from "react";

// Card artwork for the People / Places / Matters indexes.
//
// Those indexes render 188-476 cards, each painting its picture as a CSS
// background. All of them were requested at once on load, so the browser
// fetched them in no useful order and the first screen sat as rows of hollow
// white (dark: black) boxes for 2-5s while off-screen art competed for the
// pipe. This hook:
//   - starts the download only when the card nears the visible area of its
//     scroll container (phone scrolls an inner panel, not the window, so the
//     observer's root is that panel; a viewport root's margin would not reach
//     past the panel's clip);
//   - preloads through an Image and reports the URL only once it has decoded,
//     so the card shows its neutral placeholder tone and then the finished
//     picture, never a half-painted one;
//   - reports failure, so a card can swap to its fallback.
// Cards are reused across filter changes, so "loaded" is tracked per URL.

const MARGIN = "600px 0px";
const observers = new Map(); // root element (or null) -> IntersectionObserver
const callbacks = new WeakMap(); // element -> start()

export function scrollRootOf(el) {
  for (let n = el?.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

function observerFor(root) {
  let io = observers.get(root);
  // instanceof: a replaced IntersectionObserver (tests, polyfill) gets a fresh one
  if (!(io instanceof IntersectionObserver)) {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const start = callbacks.get(e.target);
          io.unobserve(e.target);
          callbacks.delete(e.target);
          start?.();
        }
      },
      { root, rootMargin: MARGIN },
    );
    observers.set(root, io);
  }
  return io;
}

export function watch(el, start) {
  if (typeof IntersectionObserver === "undefined") {
    start();
    return () => {};
  }
  const io = observerFor(scrollRootOf(el));
  callbacks.set(el, start);
  io.observe(el);
  return () => {
    io.unobserve(el);
    callbacks.delete(el);
  };
}

/**
 * @returns {{ ref: (el) => void, loaded: boolean, failed: boolean, style: object|undefined }}
 *   `style` carries the background-image once the picture is ready.
 */
export default function useCardImage(src) {
  const [el, setEl] = useState(null);
  const [done, setDone] = useState({ src: null, ok: false });
  const ref = useCallback((node) => setEl(node), []);

  useEffect(() => {
    if (!el || !src) return undefined;
    let live = true;
    let img = null;
    const stop = watch(el, () => {
      img = new Image();
      img.decoding = "async";
      img.onload = () => live && setDone({ src, ok: true });
      img.onerror = () => live && setDone({ src, ok: false });
      img.src = src;
    });
    return () => {
      live = false;
      stop();
      if (img) img.onload = img.onerror = null;
    };
  }, [el, src]);

  const settled = done.src === src;
  const loaded = settled && done.ok;
  return {
    ref,
    loaded,
    failed: settled && !done.ok,
    style: loaded ? { backgroundImage: `url(${src})` } : undefined,
  };
}
