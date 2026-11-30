// UX pack A (spec §5 row 8): FaxVerseModal (verse inspector) and the mobile
// viewer's page-navigator sheet.
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import FaxVerseModal from "../FaxVerseModal";
import FacsimilePageViewerMobile from "../FacsimilePageViewerMobile";
import {
  expectDialogSemantics, expectFocusMovesInside, expectTabTrapped, pressEscape,
} from "src/test-utils/a11y";

vi.mock("src/models/BoMOnlineAPI", () => ({
  __esModule: true, default: vi.fn(), assetUrl: "https://media.example", renderBaseUrl: "https://render.example",
}));
vi.mock("src/models/Utils", () => ({ label: (k) => k, isMobile: () => false, determineLanguage: () => "en" }));
vi.mock("../useFaxHighlight", () => ({ useFaxHighlight: () => null }));
vi.mock("../useFaxPageVerses", () => ({ useFaxPageVerses: () => ({}) }));
vi.mock("../FaxScrollPageRow", () => ({ __esModule: true, default: () => null }));
vi.mock("../../_Common/StudyBreadcrumb", () => ({ __esModule: true, default: () => null }));
vi.mock("../../_Common/ScriptureExcerpt", () => ({ readPath: () => null }));

beforeEach(() => {
  global.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
});

const verse = {
  verse_id: 100, ref: "Alma 5:1", text: "verse text here", person_slug: "alma",
  boxes: [{ x: 100, y: 200, w: 300, h: 80 }], pageAssetUrl: "https://media.example/p.jpg",
};

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>verse chip</button>
      {open && <FaxVerseModal verse={verse} version="1830" onPrev={() => {}} onNext={() => {}} onClose={() => setOpen(false)} />}
    </>
  );
}
const modal = () => document.querySelector(".faxVerseModal");
function openModal() {
  render(<ModalHarness />);
  const trigger = screen.getByRole("button", { name: "verse chip" });
  trigger.focus();
  userEvent.click(trigger);
  return trigger;
}

describe("FaxVerseModal accessibility", () => {
  it("is a labelled aria-modal dialog with named close/prev/next buttons", () => {
    openModal();
    expectDialogSemantics(modal());
    const d = within(modal());
    expect(d.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Previous verse" })).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Next verse" })).toBeInTheDocument();
  });

  it("Esc closes the modal", async () => {
    openModal();
    pressEscape();
    await waitFor(() => expect(modal()).toBeNull());
  });

  // KNOWN DEFECT: FaxVerseModal.jsx does not adopt useModalA11y: opening it never moves focus into the dialog (FaxVerseModal.jsx:233).
  it.fails("moves focus inside on open", async () => {
    openModal();
    await expectFocusMovesInside(modal);
  });

  // KNOWN DEFECT: no Tab trap in FaxVerseModal.jsx (only Esc/arrow keys are handled, :36-47).
  it.fails("traps Tab inside the dialog", async () => {
    openModal();
    await expectFocusMovesInside(modal);
    expectTabTrapped(modal, 4);
  });

  // KNOWN DEFECT: after Esc focus is not returned to the verse that opened the modal (FaxVerseModal.jsx:36-47).
  it.fails("Esc returns focus to the opener", async () => {
    const trigger = openModal();
    await expectFocusMovesInside(modal);
    pressEscape();
    await waitFor(() => expect(modal()).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});

const leaves = [0, 1, 2].map((i) => ({ leafCursor: i, pageSlugLeaf: `${i}`, faxPageSlug: `${i}`, thumbAssetUrl: "", pageAssetUrl: "" }));
function renderViewer() {
  render(
    <MemoryRouter initialEntries={["/fax/1830/1"]}>
      <FacsimilePageViewerMobile item={{ slug: "1830" }} leafIndex={leaves} pgoffset={0} />
    </MemoryRouter>
  );
}
const sheet = () => document.querySelector(".faxScrubSheet");

describe("FacsimilePageViewerMobile page navigator", () => {
  it("the floating trigger is a named button that opens a labelled dialog", () => {
    renderViewer();
    userEvent.click(screen.getByRole("button", { name: "Navigate pages" }));
    expect(screen.getByRole("dialog", { name: "Navigate pages" })).toBeInTheDocument();
  });

  it("slider, jump field and close button all have accessible names", () => {
    renderViewer();
    userEvent.click(screen.getByRole("button", { name: "Navigate pages" }));
    expect(screen.getByRole("slider", { name: "Scrub pages" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Jump to page or reference" })).toBeInTheDocument();
    userEvent.click(screen.getByRole("button", { name: "Close page navigator" }));
    expect(sheet()).toBeNull();
  });

  // KNOWN DEFECT: the sheet has role=dialog but no aria-modal and no focus management (FacsimilePageViewerMobile.js:337): focus stays on the (now unmounted) FAB.
  it.fails("moves focus into the sheet and marks it aria-modal", async () => {
    renderViewer();
    userEvent.click(screen.getByRole("button", { name: "Navigate pages" }));
    expect(sheet().getAttribute("aria-modal")).toBe("true");
    await expectFocusMovesInside(sheet);
  });

  // KNOWN DEFECT: no Esc handler for the sheet (FacsimilePageViewerMobile.js:267 only handles ArrowUp/Down for edition switching).
  it.fails("Esc closes the sheet", async () => {
    renderViewer();
    userEvent.click(screen.getByRole("button", { name: "Navigate pages" }));
    pressEscape();
    await waitFor(() => expect(sheet()).toBeNull());
  });

  // KNOWN DEFECT: the FAB is unmounted while the sheet is open (`!scrubOpen &&`, :326), so closing it cannot return focus to the opener; focus falls to <body>.
  it.fails("closing the sheet returns focus to the Navigate pages button", async () => {
    renderViewer();
    userEvent.click(screen.getByRole("button", { name: "Navigate pages" }));
    userEvent.click(screen.getByRole("button", { name: "Close page navigator" }));
    await waitFor(() => expect(sheet()).toBeNull());
    expect(screen.getByRole("button", { name: "Navigate pages" })).toHaveFocus();
  });

  // KNOWN DEFECT: no aria-live region: scrolling to another page or switching edition is silent (FacsimilePageViewerMobile.js).
  it.fails("announces the current page via an aria-live region", () => {
    renderViewer();
    expect(document.querySelector("[aria-live], [role='status']")).not.toBeNull();
  });
});
