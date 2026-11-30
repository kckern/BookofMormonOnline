import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { lookupReference } from "scripture-guide";
import ReadScripture from "../Read";
import BoMOnlineAPI from "../../../models/BoMOnlineAPI";
import { AppControllerProvider } from "src/contexts/AppControllerContext";

vi.mock("../../../models/BoMOnlineAPI", () => ({
  __esModule: true,
  default: vi.fn(),
  assetUrl: "http://test-assets",
}));

// Build chapter data in the shape the GraphQL layer returns, using real
// verse ids from scripture-guide so verse links resolve to real slugs.
const buildChapterData = (ref) => {
  const ids = lookupReference(ref).verse_ids;
  return {
    sections: [
      {
        heading: `${ref} heading`,
        ref,
        blocks: [
          {
            voice: "narrator",
            person_slug: "alma2",
            lines: ids.map((verseId, i) => ({
              verse_id: verseId,
              verse_num: i + 1,
              text: `${ref} verse ${i + 1} text.`,
              format: "",
            })),
          },
        ],
      },
    ],
  };
};

const appController = { functions: { setPopUp: vi.fn() } };

const renderRead = (path) =>
  render(
    <AppControllerProvider appController={appController}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/read/:bookCh?/:verseNum?" element={<ReadScripture />} />
        </Routes>
      </MemoryRouter>
    </AppControllerProvider>
  );

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  BoMOnlineAPI.mockImplementation(({ read }) =>
    Promise.resolve({ read: { [read]: buildChapterData(read) } })
  );
});

test("clicking a verse highlights it without refetching the chapter", async () => {
  renderRead("/read/alma.32");

  const verse21 = await screen.findByText("Alma 32 verse 21 text.");
  const callsAfterInitialLoad = BoMOnlineAPI.mock.calls.length;

  // Each verse is a <Link> to /read/alma.32/21 — clicking it is a route change
  userEvent.click(verse21);

  await waitFor(() => {
    expect(
      screen.getByText("Alma 32 verse 21 text.").closest("a").className
    ).toContain("highlighted");
  });

  // The chapter was already mounted: highlighting must not trigger a refetch
  expect(BoMOnlineAPI.mock.calls.length).toBe(callsAfterInitialLoad);
  // ...and the rest of the chapter must still be mounted
  expect(screen.getByText("Alma 32 verse 1 text.")).toBeTruthy();
});

test("navigating to a different chapter still refetches", async () => {
  renderRead("/read/alma.32");
  await screen.findByText("Alma 32 verse 1 text.");
  const callsAfterInitialLoad = BoMOnlineAPI.mock.calls.length;

  // Header next-chapter button reads "Alma 33 ▶" (there may also be a footer button)
  userEvent.click(screen.getAllByText(/Alma 33/)[0]);

  await waitFor(() => {
    expect(BoMOnlineAPI.mock.calls.length).toBeGreaterThan(
      callsAfterInitialLoad
    );
  });
});

test("verse click in an appended chapter updates header without teardown", async () => {
  renderRead("/read/alma.32");
  await screen.findByText("Alma 32 verse 1 text.");

  // Append Alma 33 via the manual footer load button (header next button
  // renders first in the DOM, footer button last)
  const nextButtons = screen.getAllByText(/Alma 33/);
  userEvent.click(nextButtons[nextButtons.length - 1]);
  await screen.findByText("Alma 33 verse 1 text.");
  const callsAfterAppend = BoMOnlineAPI.mock.calls.length;

  userEvent.click(screen.getByText("Alma 33 verse 5 text."));
  await waitFor(() => {
    expect(
      screen.getByText("Alma 33 verse 5 text.").closest("a").className
    ).toContain("highlighted");
  });

  // Header reflects the chapter actually being read...
  expect(
    screen.getByRole("heading", { level: 1 }).textContent
  ).toContain("Alma 33");
  // ...and the prev button points at Alma 32, not Alma 31
  expect(screen.getByText(/◀/).textContent).toContain("Alma 32");
  // No refetch; both chapters still mounted
  expect(BoMOnlineAPI.mock.calls.length).toBe(callsAfterAppend);
  expect(screen.getByText("Alma 32 verse 1 text.")).toBeTruthy();
});

test("fast-path verse click into an appended chapter updates title and resume state", async () => {
  renderRead("/read/alma.32");
  await screen.findByText("Alma 32 verse 1 text.");
  const nextButtons = screen.getAllByText(/Alma 33/);
  userEvent.click(nextButtons[nextButtons.length - 1]);
  await screen.findByText("Alma 33 verse 1 text.");

  userEvent.click(screen.getByText("Alma 33 verse 5 text."));
  await waitFor(() => {
    expect(document.title).toBe("Alma 33");
  });
  expect(localStorage.getItem("chapterRef")).toBe("Alma 33");
});

test("header prev button performs a real navigation after appending chapters", async () => {
  renderRead("/read/alma.32");
  await screen.findByText("Alma 32 verse 1 text.");
  // Append Alma 33, then navigate into it via verse click
  const nextButtons = screen.getAllByText(/Alma 33/);
  userEvent.click(nextButtons[nextButtons.length - 1]);
  await screen.findByText("Alma 33 verse 1 text.");
  userEvent.click(screen.getByText("Alma 33 verse 5 text."));
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Alma 33")
  );
  const callsBefore = BoMOnlineAPI.mock.calls.length;

  // Header ◀ button now reads "◀ Alma 32" — explicit nav must tear down
  userEvent.click(screen.getByText(/◀/));

  // Refetches the target chapter...
  await waitFor(() =>
    expect(BoMOnlineAPI.mock.calls.length).toBeGreaterThan(callsBefore)
  );
  // ...and unmounts the appended chapter (single-chapter view again)
  await waitFor(() =>
    expect(screen.queryByText("Alma 33 verse 1 text.")).toBeNull()
  );
  expect(await screen.findByText("Alma 32 verse 1 text.")).toBeTruthy();
});

// Audit 2026-10-15 notes-D4/E4: a verse deeplink (tile "See in context",
// popup Read link) must keep the verse in the URL and scroll its section into
// view once the chapter mounts — verseRefs was never populated, so the
// first-load scroll never fired, and loadContent replaced the URL with the
// chapter-only slug.
test("verse deeplink keeps the verse slug and scrolls to its section on first load", async () => {
  window.history.replaceState(null, "", "/read/alma.32/21");
  renderRead("/read/alma.32/21");
  await screen.findByText("Alma 32 verse 21 text.");
  await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled(), { timeout: 2000 });
  const target = Element.prototype.scrollIntoView.mock.instances[0];
  expect(target.classList.contains("read-section")).toBe(true);
  expect(target.textContent).toContain("Alma 32 verse 21 text.");
  expect(window.location.pathname).toBe("/read/alma.32/21");
});

// Desk review H11: Tab was aliased to "next verse" with preventDefault, so on
// /read focus never left <body>. Tab must reach the browser untouched.
test("Tab is not swallowed by the reading shortcuts (focus can move)", async () => {
  renderRead("/read/alma.32");
  await screen.findByText("Alma 32 verse 1 text.");
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  document.body.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(false);
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
});

test("ArrowDown still steps to the next verse; Alt/Ctrl-modified arrows are left to the browser", async () => {
  renderRead("/read/alma.32");
  await screen.findByText("Alma 32 verse 1 text.");
  const altLeft = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true });
  const callsBefore = BoMOnlineAPI.mock.calls.length;
  document.body.dispatchEvent(altLeft);
  const ctrlDown = new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, bubbles: true, cancelable: true });
  document.body.dispatchEvent(ctrlDown);
  expect(ctrlDown.defaultPrevented).toBe(false);
  expect(BoMOnlineAPI.mock.calls.length).toBe(callsBefore);

  const down = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
  document.body.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(true);
});
