// Shared helpers for the UX (L1) test packs. Lives outside any __tests__ dir so
// vitest does not collect it as a test file.
import React from "react";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppControllerProvider } from "src/contexts/AppControllerContext";

/** A promise whose settlement the test controls. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Render inside StrictMode (double effects/renders) + a MemoryRouter. */
export function renderStrict(ui, { route = "/" } = {}) {
  return render(
    <React.StrictMode>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </React.StrictMode>,
  );
}

/** Minimal appController fixture; override any slice via `extra`. */
export function makeAppController(extra = {}) {
  return {
    preLoad: { personList: [], placeList: [] },
    states: { user: { user: null, token: null, social: null }, preferences: {}, popUp: { type: null } },
    functions: { setPopUp: vi.fn(), processSignIn: vi.fn() },
    ...extra,
  };
}

export function withAppController(ui, appController = makeAppController()) {
  return <AppControllerProvider appController={appController}>{ui}</AppControllerProvider>;
}

/**
 * Fake socket.io-client. `createSocketMock()` returns the `{ io }` module shape
 * plus a registry so tests can count sockets, live listeners and disconnects.
 */
export function createSocketMock() {
  const sockets = [];
  const io = (...args) => {
    const handlers = new Map();
    const socket = {
      args,
      disconnected: false,
      on: vi.fn((ev, fn) => {
        if (!handlers.has(ev)) handlers.set(ev, new Set());
        handlers.get(ev).add(fn);
        return socket;
      }),
      off: vi.fn((ev, fn) => {
        if (fn) handlers.get(ev)?.delete(fn);
        else handlers.delete(ev);
        return socket;
      }),
      emit: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(() => {
        socket.disconnected = true;
      }),
      removeAllListeners: vi.fn(() => handlers.clear()),
      listenerCount: (ev) => handlers.get(ev)?.size || 0,
      totalListeners: () => [...handlers.values()].reduce((n, s) => n + s.size, 0),
    };
    sockets.push(socket);
    return socket;
  };
  return { io, sockets, live: () => sockets.filter((s) => !s.disconnected) };
}

/**
 * A rejected "promise" that never produces a real unhandled rejection (which
 * would fail the whole vitest run). `.then(f)` with no rejection handler is
 * recorded in `.unhandled` and swallowed; `.then(f, r)` / `.catch(r)` invoke r.
 */
export function rejectedThenable(error = new Error("network")) {
  const t = {
    unhandled: false,
    then(_onFulfilled, onRejected) {
      if (!onRejected) {
        t.unhandled = true;
        return { then: () => {}, catch: () => {}, finally: () => {} };
      }
      Promise.resolve().then(() => onRejected(error));
      return { then: () => {}, catch: () => {}, finally: () => {} };
    },
    catch(onRejected) {
      Promise.resolve().then(() => onRejected(error));
      return { then: () => {}, catch: () => {}, finally: () => {} };
    },
    finally() {
      return t;
    },
  };
  return t;
}
