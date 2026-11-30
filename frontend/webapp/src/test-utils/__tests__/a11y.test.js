// Positive control for the shared a11y helpers: a dialog built on the real
// useModalA11y hook MUST satisfy expectDialogA11y. If this fails, the helper
// (not the app) is broken, so every it.fails() built on it would be unsound.
import React, { useRef, useState } from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import useModalA11y from "src/views/_Common/AppModal/useModalA11y";
import { expectDialogA11y, deferred, mockSocketIo } from "../a11y";

function Good() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useModalA11y(open, { onClose: () => setOpen(false), label: "Demo", dialogRef: ref });
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      {open && (
        <div ref={ref} data-testid="dlg">
          <button>one</button>
          <button>two</button>
        </div>
      )}
    </>
  );
}

it("expectDialogA11y passes for a useModalA11y dialog (helper control)", async () => {
  render(<Good />);
  const trigger = screen.getByText("opener");
  trigger.focus();
  userEvent.click(trigger);
  await expectDialogA11y({
    getDialog: () => screen.queryByTestId("dlg"),
    trigger,
    isClosed: () => screen.queryByTestId("dlg") === null,
  });
});

it("deferred and mockSocketIo behave", async () => {
  const d = deferred();
  const p = d.promise;
  await d.resolve(3);
  await expect(p).resolves.toBe(3);
  const { socket } = mockSocketIo();
  const fn = vi.fn();
  socket.on("x", fn);
  socket.trigger("x", 1);
  expect(fn).toHaveBeenCalledWith(1);
  socket.off("x", fn);
  expect(socket.listenerCount("x")).toBe(0);
});
