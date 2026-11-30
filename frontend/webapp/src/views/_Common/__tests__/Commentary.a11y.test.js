// UX pack A (spec §5 row 1): the desktop commentary popup (Commentary.js).
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Commentary from "../Commentary";
import { expectDialogSemantics, expectFocusMovesInside, expectTabTrapped } from "src/test-utils/a11y";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(() => new Promise(() => {})), assetUrl: "" }));
vi.mock("src/models/Utils", () => ({
  label: (k) => k, isMobile: () => false, determineLanguage: () => "en",
  snapSelectionToWord: () => {}, log: () => {},
}));
vi.mock("../Study/Study", () => ({ __esModule: true, default: () => null }));
vi.mock("../../Page/Narration", () => ({ ScripturePanelSingle: () => null }));
vi.mock("../PopUp", () => ({ LegalNotice: () => null, Loading: () => null }));
vi.mock("../../Page/TextContent", () => ({ addHighlightTagSelectively: (s, a) => a }));

const mk = (id) => ({
  id,
  title: "Search These Things Diligently",
  reference: "3 Nephi 23:1",
  text: "<p>Search the scriptures.</p>",
  publication: { source_id: "12", source_title: "Student Manual", source_name: "CES", source_year: "1996", source_publisher: "CES", source_url: "https://example.org" },
});
const mockController = {
  states: { popUp: { open: true, loading: false, type: "commentary", ids: ["1558901101"], activeId: "1558901101", top: 0, left: 0 }, preferences: {}, user: {} },
  functions: {},
  popUpData: { 1558901101: mk("1558901101"), 1558901102: mk("1558901102") },
};
vi.mock("src/contexts/AppControllerContext", () => ({ useAppController: () => mockController }));

function Harness() {
  const [open, setOpen] = useState(false);
  mockController.functions.closePopUp = () => setOpen(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>margin bubble</button>
      {open && <Commentary />}
    </>
  );
}
const dlg = () => document.getElementById("popUp");

function openIt() {
  mockController.states.popUp.ids = ["1558901101"];
  mockController.functions.setActivePopUpId = vi.fn();
  render(<Harness />);
  const trigger = screen.getByRole("button", { name: "margin bubble" });
  trigger.focus();
  userEvent.click(trigger);
  return trigger;
}

describe("Commentary popup accessibility", () => {
  it("renders the commentary heading", () => {
    openIt();
    expect(dlg()).toBeInTheDocument();
    expect(screen.getByText("commentary_on_x")).toBeInTheDocument();
  });

  // KNOWN DEFECT: no role/aria-modal/name on #popUp; useModalA11y not adopted (Commentary.js:~357).
  it.fails("is a labelled modal dialog", () => {
    openIt();
    expectDialogSemantics(dlg());
  });

  it("moves focus into the popup on open (container is focused by Commentary.js:33-35)", async () => {
    openIt();
    await expectFocusMovesInside(dlg);
  });

  // KNOWN DEFECT: no focus trap in Commentary.js; Tab leaves the popup.
  it.fails("traps Tab inside the dialog", async () => {
    openIt();
    await expectFocusMovesInside(dlg);
    expectTabTrapped(dlg, 4);
  });

  // KNOWN DEFECT: close is `<li className="close">×</li>` (Commentary.js:~275, :~284): not focusable, unnamed.
  it.fails("has a keyboard-reachable, named close button", () => {
    openIt();
    expect(screen.getByRole("button", { name: /close/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: hide-commentary control is `<div className="commentary_hide_button">×</div>` (Commentary.js:~390): mouse only, no name.
  it.fails("the hide-this-source control is a named button", () => {
    openIt();
    expect(screen.getByRole("button", { name: /hide|disable/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: closing the commentary unmounts the focused popup and never returns focus to the margin bubble that opened it (Commentary.js:33-35 moves focus in; nothing restores it). Esc itself is handled by PopUp.js (see PopUp.a11y.test.js).
  it.fails("closing returns focus to the opener", async () => {
    const trigger = openIt();
    await expectFocusMovesInside(dlg);
    userEvent.click(document.querySelector("#popUp .close"));
    await waitFor(() => expect(dlg()).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  // KNOWN DEFECT: with 2+ commentaries the container's onKeyDown turns Tab into "next commentary" (Commentary.js:~75-82), hijacking the Tab key (WCAG 2.1.2 / 2.4.3).
  it.fails("Tab does not get hijacked to switch commentary tabs", () => {
    mockController.states.popUp.ids = ["1558901101", "1558901102"];
    mockController.functions.setActivePopUpId = vi.fn();
    render(<Harness />);
    userEvent.click(screen.getByRole("button", { name: "margin bubble" }));
    fireEvent.keyDown(dlg(), { key: "Tab", code: "Tab", keyCode: 9 });
    expect(mockController.functions.setActivePopUpId).not.toHaveBeenCalled();
  });
});
