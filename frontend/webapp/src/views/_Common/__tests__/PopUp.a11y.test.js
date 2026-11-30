// UX pack A (spec §5 row 2): the desktop entity popup (PopUp.js, shown here
// through its group variant) as an accessible overlay.
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PopUp from "../PopUp";
import {
  expectDialogSemantics, expectFocusMovesInside, expectTabTrapped, pressEscape,
} from "src/test-utils/a11y";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(() => new Promise(() => {})), assetUrl: "" }));
vi.mock("react-markdown", () => ({ __esModule: true, default: ({ children }) => children }));
vi.mock("src/models/Utils", () => ({
  label: (k) => k, isMobile: () => false, determineLanguage: () => "en",
  processName: (n) => n, replaceNumbers: (n) => n, snapSelectionToWord: () => {}, log: () => {},
}));
vi.mock("../Study/Study", () => ({ __esModule: true, default: () => null }));
vi.mock("../../Page/Narration", () => ({ ScripturePanelSingle: () => null }));
vi.mock("../../User/Victory", () => ({ Victory: () => null }));

const mockController = {
  states: { popUp: { open: true, type: "group", ids: ["nephites"], activeId: "nephites", top: 0, left: 0 } },
  functions: {},
  popUpData: { nephites: { slug: "nephites", name: "Nephites", xrels: [] } },
};
vi.mock("src/contexts/AppControllerContext", () => ({ useAppController: () => mockController }));

function Harness() {
  const [open, setOpen] = useState(false);
  mockController.functions.closePopUp = () => setOpen(false);
  mockController.functions.setPopUp = vi.fn();
  return (
    <>
      <button onClick={() => setOpen(true)}>Open group</button>
      {open && <PopUp />}
    </>
  );
}

function openPopup() {
  render(<Harness />);
  const trigger = screen.getByRole("button", { name: "Open group" });
  trigger.focus();
  userEvent.click(trigger);
  return trigger;
}

describe("PopUp (desktop entity window) accessibility", () => {
  it("Esc closes the popup (real keypress)", async () => {
    openPopup();
    expect(document.getElementById("popUp")).toBeInTheDocument();
    pressEscape();
    await waitFor(() => expect(document.getElementById("popUp")).toBeNull());
  });

  // KNOWN DEFECT: same `<li className="close">` (no button role/name) as above.
  it.fails("has a visible, named close button", () => {
    openPopup();
    expect(screen.getByRole("button", { name: /close/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: close control is `<li className="close">×</li>` with only an onClick (PopUp.js:~550, Commentary.js:~275): not focusable, no role/name, so keyboard and screen-reader users cannot click it.
  it.fails("the close control is a focusable button reachable by Tab", () => {
    openPopup();
    const close = document.querySelector("#popUp .close");
    expect(close.tagName).toBe("BUTTON");
  });

  // KNOWN DEFECT: popup is a bare <div id="popUp"> with no role/aria-modal/label and does not adopt useModalA11y (PopUp.js:~540).
  it.fails("exposes role=dialog, aria-modal and an accessible name", () => {
    openPopup();
    expectDialogSemantics(document.getElementById("popUp"));
  });

  // KNOWN DEFECT: focus is never moved into the popup on open (PopUp.js has no focus management).
  it.fails("moves focus inside the popup when it opens", async () => {
    openPopup();
    await expectFocusMovesInside(() => document.getElementById("popUp"));
  });

  // KNOWN DEFECT: no focus trap (PopUp.js); Tab walks off into the page behind.
  it.fails("traps Tab inside the popup", async () => {
    openPopup();
    await expectFocusMovesInside(() => document.getElementById("popUp"));
    expectTabTrapped(() => document.getElementById("popUp"), 4);
  });

  // KNOWN DEFECT: after Esc the focus is not returned to the control that opened the popup (PopUp.js:63-73 only closes).
  it.fails("returns focus to the opener after Esc", async () => {
    const trigger = openPopup();
    // focus must first have been moved into the popup, otherwise "returns" is vacuous
    await expectFocusMovesInside(() => document.getElementById("popUp"));
    pressEscape();
    await waitFor(() => expect(document.getElementById("popUp")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("drag handle is not a fake tab stop", () => {
    openPopup();
    const header = document.querySelector("#popUp .card-header");
    expect(header.getAttribute("tabindex")).toBeNull();
  });
});
