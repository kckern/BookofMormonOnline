import features from "../../config/features.generated.json";
import { frontDoorView, frontDoorShown, readChapterRef } from "../FrontDoor/frontDoorView";

/**
 * The path the navs (sidebar, bottom bar) should treat as "where the reader is".
 *
 * A popup writes its own URL (/places/<slug>) natively, behind the Router, but
 * the page underneath is unchanged. Highlighting the browser path made the nav
 * claim Places / Study over a place popup on Discover; while a popup is open
 * the page beneath it (underSlug) is the answer.
 */
export function navPath(states, loc = window.location, storage = safeStorage()) {
  const popUp = states?.popUp;
  if (popUp?.open && popUp.underSlug) return `/${String(popUp.underSlug).replace(/^\/+/, "")}`;
  // "/" renders Discover (first visit) or Read (everyone else) without changing
  // the URL. The bottom bar used to light Study and the sidebar Discover for "/"
  // whichever was showing. Use what the mounted FrontDoor chose; before it
  // mounts, predict with the same rule it will apply.
  if (loc.pathname === "/") {
    const view =
      frontDoorShown() ||
      frontDoorView({
        enabled: !!features.frontDoor?.firstVisitDiscover,
        signedIn: !!states?.user?.user,
        chapterRef: storage ? readChapterRef(storage) : null,
      });
    return view === "discover" ? "/home" : "/read";
  }
  return loc.pathname;
}

function safeStorage() {
  try { return window.localStorage; } catch (e) { return null; }
}
