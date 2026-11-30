import React from "react";
import { render, act } from "@testing-library/react";
import { vi } from "vitest";
import { createSocketMock } from "src/test-utils/ux";

// Hoisted holder so the vi.mock factory can reach the registry the tests read.
const mock = vi.hoisted(() => ({ current: null }));
vi.mock("socket.io-client", () => ({ io: (...a) => mock.current.io(...a) }));

import { MessengerProvider } from "../MessengerContext";

const makeApp = (userId = "abc123") => ({
  states: { user: { user: "kc", token: "tok", social: { user_id: userId } } },
  functions: {
    setStudyGroups: vi.fn(),
    setNotificationUnreadCount: vi.fn(),
    messengerBridgeChanged: vi.fn(),
  },
});

const tree = (app, strict) => {
  const el = (
    <MessengerProvider appController={app}>
      <div>child</div>
    </MessengerProvider>
  );
  return strict ? <React.StrictMode>{el}</React.StrictMode> : el;
};

beforeEach(() => {
  mock.current = createSocketMock();
  delete window.__messengerSocket;
  // The real controller bootstraps through fetch('/graphql'); keep it inert.
  globalThis.fetch = vi.fn(() =>
    Promise.resolve({ json: () => Promise.resolve({ data: { messengerUser: null } }) }),
  );
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("messenger socket lifecycle (mocked socket.io-client)", () => {
  it("opens exactly one socket on mount and disconnects it on unmount", async () => {
    const { unmount } = render(tree(makeApp(), false));
    await act(async () => {});
    expect(mock.current.sockets).toHaveLength(1);
    expect(mock.current.live()).toHaveLength(1);
    unmount();
    expect(mock.current.live()).toHaveLength(0);
  });

  it("StrictMode double-invoke leaves exactly ONE live socket (no leaked shadow socket)", async () => {
    const { unmount } = render(tree(makeApp(), true));
    await act(async () => {});
    expect(mock.current.live()).toHaveLength(1);
    unmount();
    expect(mock.current.live()).toHaveLength(0);
  });

  it("StrictMode does not register a handler twice on the live socket", async () => {
    render(tree(makeApp(), true));
    await act(async () => {});
    const live = mock.current.live()[0];
    for (const ev of ["connect", "message_received", "typing", "reaction_changed"]) {
      expect(live.listenerCount(ev)).toBe(1);
    }
  });

  it("identity change disconnects the old socket before leaving a single new one", async () => {
    const { rerender } = render(tree(makeApp("userA"), false));
    await act(async () => {});
    rerender(tree(makeApp("userB"), false));
    await act(async () => {});
    expect(mock.current.sockets).toHaveLength(2);
    expect(mock.current.live()).toHaveLength(1);
    expect(mock.current.sockets[0].disconnected).toBe(true);
  });

  it("signed-out (guest) mount never opens a socket", async () => {
    const guest = { ...makeApp(), states: { user: { user: null, token: null, social: null } } };
    render(tree(guest, true));
    await act(async () => {});
    expect(mock.current.sockets).toHaveLength(0);
  });

  it("a connect failure does not crash the tree (study layer degrades, children still render)", async () => {
    const { getByText } = render(tree(makeApp(), false));
    await act(async () => {});
    const sock = mock.current.live()[0];
    act(() => {
      for (const fn of [...(sock.on.mock.calls.filter((c) => c[0] === "connect_error").map((c) => c[1]))]) {
        fn(new Error("handshake failed"));
      }
    });
    expect(getByText("child")).toBeTruthy();
  });

  it("re-joins subscribed public channels when the socket reconnects", async () => {
    const app = makeApp();
    render(tree(app, false));
    await act(async () => {});
    const sock = mock.current.live()[0];
    // subscribe (ack never fires; the controller records the intent regardless)
    app.messenger.subscribePublicChannel("chan-1");
    sock.emit.mockClear();
    sock.on.mock.calls.filter((c) => c[0] === "connect").forEach((c) => c[1]());
    expect(sock.emit).toHaveBeenCalledWith("subscribe_public_channel", { channelUrl: "chan-1" });
  });
});
