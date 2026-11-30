// Shared L1 accessibility helpers (UX test pack A, docs/specs/2026-11-30-ux-test-strategy.md §5).
// Plain assertions built on RTL + user-event v12 (SYNC API). No app imports.
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, vi } from "vitest";

/** Wait until focus is somewhere inside `dialog` (hooks move focus on a rAF). */
export async function expectFocusMovesInside(getDialog) {
  await waitFor(() => {
    const d = getDialog();
    expect(d).toBeTruthy();
    expect(d.contains(document.activeElement)).toBe(true);
  }, { timeout: 400 });
}

/** role="dialog", aria-modal="true" and a non-empty accessible name. */
export function expectDialogSemantics(dialog) {
  expect(dialog).toBeTruthy();
  expect(dialog.getAttribute("role")).toBe("dialog");
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  const name =
    dialog.getAttribute("aria-label") ||
    (dialog.getAttribute("aria-labelledby") &&
      document.getElementById(dialog.getAttribute("aria-labelledby"))?.textContent);
  expect((name || "").trim()).not.toBe("");
}

/** Tab and Shift+Tab many times: focus must never leave the dialog. */
export function expectTabTrapped(getDialog, presses = 12) {
  for (let i = 0; i < presses; i += 1) {
    userEvent.tab();
    expect(getDialog().contains(document.activeElement)).toBe(true);
  }
  for (let i = 0; i < presses; i += 1) {
    userEvent.tab({ shift: true });
    expect(getDialog().contains(document.activeElement)).toBe(true);
  }
}

/** Esc (real key, key + keyCode) dispatched at the focused element. */
export function pressEscape() {
  fireEvent.keyDown(document.activeElement || document.body, {
    key: "Escape", code: "Escape", keyCode: 27, which: 27,
  });
}

/**
 * Full contract for a modal overlay. `open()` must mount the overlay and return
 * nothing; `isClosed()` reports whether it is gone. `trigger` is the opener.
 */
export async function expectDialogA11y({ getDialog, trigger, isClosed }) {
  await expectFocusMovesInside(getDialog);
  expectDialogSemantics(getDialog());
  expectTabTrapped(getDialog);
  pressEscape();
  await waitFor(() => expect(isClosed()).toBe(true));
  expect(document.activeElement).toBe(trigger);
}

/** render() wrapped in React.StrictMode + MemoryRouter. */
export function renderStrict(ui, { route = "/" } = {}) {
  return render(
    <React.StrictMode>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </React.StrictMode>
  );
}

/** A promise whose settlement the test controls. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve: (v) => act(async () => resolve(v)), reject: (e) => act(async () => reject(e)) };
}

/** Factory for vi.mock("socket.io-client"): a tiny emitter with spies. */
export function mockSocketIo() {
  const handlers = {};
  const socket = {
    connected: false,
    on: vi.fn((ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); return socket; }),
    off: vi.fn((ev, fn) => { handlers[ev] = (handlers[ev] || []).filter((h) => h !== fn); return socket; }),
    emit: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    trigger: (ev, ...args) => (handlers[ev] || []).forEach((h) => h(...args)),
    listenerCount: (ev) => (handlers[ev] || []).length,
  };
  return { io: vi.fn(() => socket), socket };
}
