// UX pack A (spec §5 row 3): the phone drawer (Drawer.js MobileDrawer,
// shown with a commentary payload) as an accessible overlay.
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MobileDrawer } from "../Drawer";
import { expectDialogSemantics, expectFocusMovesInside, expectTabTrapped, pressEscape } from "src/test-utils/a11y";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(() => new Promise(() => {})), assetUrl: "" }));
vi.mock("react-markdown", () => ({ __esModule: true, default: ({ children }) => children }));

const DATA = {
  id: "1558901101",
  title: "Search These Things Diligently",
  reference: "3 Nephi 23:1",
  text: "<p>Search the scriptures.</p>",
  publication: { source_id: "12", source_title: "Student Manual", source_name: "CES", source_year: "1996", source_publisher: "CES" },
};
const mockController = {
  states: { popUp: { open: true, type: "commentary", ids: [DATA.id], activeId: DATA.id }, preferences: {}, user: {} },
  functions: {},
  popUpData: { [DATA.id]: DATA },
};
vi.mock("src/contexts/AppControllerContext", () => ({ useAppController: () => mockController }));

function Harness() {
  const [open, setOpen] = useState(false);
  mockController.states.popUp.open = open;
  mockController.functions.closePopUp = () => setOpen(false);
  mockController.functions.clearPopUp = vi.fn();
  mockController.functions.setPopUp = vi.fn();
  return (
    <>
      <button onClick={() => setOpen(true)}>Read commentary</button>
      {open && <MobileDrawer />}
    </>
  );
}
const drawer = () => document.querySelector(".popupDrawer");

function openIt() {
  render(<Harness />);
  const trigger = screen.getByRole("button", { name: "Read commentary" });
  trigger.focus();
  userEvent.click(trigger);
  return trigger;
}

describe("MobileDrawer accessibility", () => {
  it("shows a named close button", () => {
    openIt();
    expect(screen.getByRole("button", { name: /close/i })).toBeInTheDocument();
  });

  it("the close button closes the drawer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      openIt();
      userEvent.click(screen.getByRole("button", { name: /close/i }));
      vi.advanceTimersByTime(600);
      await waitFor(() => expect(drawer()).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  // KNOWN DEFECT: react-modern-drawer container has no role="dialog"/aria-modal/label (Drawer.js:80-88).
  it.fails("is a labelled modal dialog", () => {
    openIt();
    expectDialogSemantics(drawer());
  });

  // KNOWN DEFECT: no initial focus management in Drawer.js; focus stays on the page behind the sheet.
  it.fails("moves focus inside the drawer when it opens", async () => {
    openIt();
    await expectFocusMovesInside(drawer);
  });

  // KNOWN DEFECT: no focus trap in Drawer.js; Tab walks into the page behind the 85vw sheet.
  it.fails("traps Tab inside the drawer", async () => {
    openIt();
    await expectFocusMovesInside(drawer);
    expectTabTrapped(drawer, 4);
  });

  // KNOWN DEFECT: Drawer.js has no Esc handler (react-modern-drawer is mouse/touch only).
  it.fails("Esc closes the drawer and returns focus to the opener", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const trigger = openIt();
      await expectFocusMovesInside(drawer);
      pressEscape();
      vi.advanceTimersByTime(600);
      await waitFor(() => expect(drawer()).toBeNull());
      expect(document.activeElement).toBe(trigger);
    } finally {
      vi.useRealTimers();
    }
  });

  // KNOWN DEFECT: page content behind the drawer is neither aria-hidden nor inert while open (Drawer.js).
  it.fails("hides background content from assistive tech while open", () => {
    openIt();
    const opener = screen.getByText("Read commentary", { selector: "button" });
    expect(opener.closest("[aria-hidden='true'], [inert]")).not.toBeNull();
  });
});
