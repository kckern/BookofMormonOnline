// UX pack A (spec §5 row 3): HistoryDrawer.js, the phone sheet for a history doc.
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import HistoryDrawer from "../HistoryDrawer";
import { expectDialogSemantics, expectFocusMovesInside, pressEscape } from "src/test-utils/a11y";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "https://media.example" }));

const DOC = {
  slug: "1875-04-12-john-whitmer", id: null, pages: 1,
  document: "Whitmer reaffirms his testimony to Davis.",
  teaser: "Whitmer reaffirms his testimony to Davis.",
  principal: "John Whitmer", date: "1875-04-12",
  transcript: "<p>Elder Joshua Davis, of Provo, called at this office.</p>",
};

describe("HistoryDrawer accessibility", () => {
  beforeEach(() => BoMOnlineAPI.mockResolvedValue({ history: { [DOC.slug]: DOC } }));

  it("both close controls have an accessible name and fire onClose", async () => {
    const onClose = vi.fn();
    render(<HistoryDrawer slug={DOC.slug} onClose={onClose} />);
    await screen.findAllByText(/Elder Joshua Davis/);
    const closers = screen.getAllByRole("button", { name: /close/i });
    expect(closers.length).toBe(2);
    closers[1].click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // KNOWN DEFECT: the drawer root is a bare <div className="historyDrawer"> with no role/aria-modal/label (HistoryDrawer.js:34).
  it.fails("is a labelled dialog", async () => {
    const { container } = render(<HistoryDrawer slug={DOC.slug} onClose={() => {}} />);
    await screen.findAllByText(/Elder Joshua Davis/);
    expectDialogSemantics(container.querySelector(".historyDrawer"));
  });

  // KNOWN DEFECT: no focus management (HistoryDrawer.js): focus stays behind the sheet.
  it.fails("moves focus inside when it opens", async () => {
    const { container } = render(<HistoryDrawer slug={DOC.slug} onClose={() => {}} />);
    await expectFocusMovesInside(() => container.querySelector(".historyDrawer"));
  });

  // KNOWN DEFECT: no Esc handler (HistoryDrawer.js); only the two Close buttons work.
  it.fails("Esc closes the drawer", async () => {
    const onClose = vi.fn();
    render(<HistoryDrawer slug={DOC.slug} onClose={onClose} />);
    await screen.findAllByText(/Elder Joshua Davis/);
    pressEscape();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  // KNOWN DEFECT: while the doc loads the body is silently empty: no spinner, role=status or aria-busy (HistoryDrawer.js:44).
  it.fails("announces a loading state while the document is pending", () => {
    let release;
    BoMOnlineAPI.mockReturnValue(new Promise((r) => { release = r; }));
    const { container } = render(<HistoryDrawer slug={DOC.slug} onClose={() => {}} />);
    const busy = container.querySelector("[aria-busy='true'], [role='status'], [role='progressbar']");
    release({ history: {} });
    expect(busy).not.toBeNull();
  });
});
