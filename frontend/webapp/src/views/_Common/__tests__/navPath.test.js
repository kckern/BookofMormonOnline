import features from "../../../config/features.generated.json";
import { setFrontDoorShown } from "../../FrontDoor/frontDoorView";
import { navPath } from "../navPath";

// Prod 2026-10-20: a place popup over Discover rewrites the URL to /places/<slug>,
// and both navs highlighted Places / Study — "now I'm in places".
describe("navPath", () => {
  const loc = (p) => ({ pathname: p });
  test("no popup: the browser path", () => {
    expect(navPath({ popUp: { open: false } }, loc("/places"))).toBe("/places");
  });
  test("popup open over Home: the page underneath, not the popup's URL", () => {
    expect(navPath({ popUp: { open: true, underSlug: "home" } }, loc("/places/angola"))).toBe("/home");
    expect(navPath({ popUp: { open: true, underSlug: "home/discover" } }, loc("/people/alma2"))).toBe("/home/discover");
  });
  test("popup over a deep page keeps that page's section", () => {
    expect(navPath({ popUp: { open: true, underSlug: "read/alma.32" } }, loc("/commentary/123"))).toBe("/read/alma.32");
  });
  test("leading slashes in underSlug are tolerated; empty underSlug means the site root", () => {
    expect(navPath({ popUp: { open: true, underSlug: "/home" } }, loc("/places/x"))).toBe("/home");
    expect(navPath({ popUp: { open: true, underSlug: "" } }, loc("/places/x"))).toBe("/places/x");
  });
  test("missing state is the browser path", () => {
    expect(navPath(undefined, loc("/map"))).toBe("/map");
    expect(navPath({}, loc("/map"))).toBe("/map");
  });
});

// read-theater audit 2026-11-30: "/" renders Discover or Read without changing the
// URL; the bottom bar lit Study and the sidebar Discover whichever was showing.
describe("navPath at the site root", () => {
  const loc = { pathname: "/" };
  const store = (chapterRef) => ({ getItem: (k) => (k === "chapterRef" ? chapterRef : null) });
  afterEach(() => setFrontDoorShown(null));
  test("follows the view the mounted FrontDoor chose", () => {
    setFrontDoorShown("discover");
    expect(navPath({}, loc, store("Alma 32"))).toBe("/home");
    setFrontDoorShown("read");
    expect(navPath({}, loc, store(null))).toBe("/read");
  });
  test("before the FrontDoor mounts, predicts with the same rule", () => {
    const firstVisit = navPath({}, loc, store(null));
    expect(firstVisit).toBe(features.frontDoor?.firstVisitDiscover ? "/home" : "/read");
    expect(navPath({}, loc, store("Alma 32"))).toBe("/read");
    expect(navPath({ user: { user: { id: 1 } } }, loc, store(null))).toBe("/read");
  });
  test("other paths are untouched", () => {
    setFrontDoorShown("discover");
    expect(navPath({}, { pathname: "/map" }, store(null))).toBe("/map");
  });
});
