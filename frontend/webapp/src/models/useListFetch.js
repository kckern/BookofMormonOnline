import { useCallback, useEffect, useRef, useState } from "react";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";

/**
 * Fetch a `{ [field]: true }` list once per mount (effect, not render body), with explicit failure.
 * A rejected request or a resolved `{ error }` (BoMOnlineAPI's 45 s timeout) yields `error: true`
 * instead of an endless spinner; `retry()` refetches. The started-ref keeps StrictMode's double
 * effect from issuing two requests, and the alive-ref drops a response that lands after unmount.
 * Uses the two-argument `.then(ok, fail)` form so it works with any thenable.
 */
export default function useListFetch(field) {
  const [state, setState] = useState({ list: null, error: false });
  const started = useRef(false);
  const alive = useRef(true);

  const load = useCallback(() => {
    started.current = true;
    setState({ list: null, error: false });
    BoMOnlineAPI({ [field]: true }).then(
      (result) => {
        if (!alive.current) return;
        const list = result?.[field];
        setState(Array.isArray(list) ? { list, error: false } : { list: null, error: true });
      },
      () => { if (alive.current) setState({ list: null, error: true }); }
    );
  }, [field]);

  useEffect(() => {
    alive.current = true;
    if (!started.current) load();
    return () => { alive.current = false; };
  }, [load]);

  return { list: state.list, error: state.error, retry: load };
}
