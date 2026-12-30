import React from "react";
import { render, act } from "@testing-library/react";
import { appFunctions } from "../../models/appController";
import {
  MessengerProvider,
  useMessenger,
  noopController,
} from "../MessengerContext";

// Minimal appController fixture. social: null = guest.
const makeApp = ({ social = null, token = "tok-1", user = null } = {}) => ({
  states: { user: { user, token, social }, notification: { items: [], unreadCount: 0 } },
  functions: {
    setStudyGroups: vi.fn(),
    setNotificationUnreadCount: vi.fn(),
    setNotifications: vi.fn(),
    messengerBridgeChanged: vi.fn(),
  },
});

// Probe component records what useMessenger() returns each render.
let lastCtx;
function Probe() {
  lastCtx = useMessenger();
  return null;
}

const renderProvider = (app, factory) =>
  render(
    <MessengerProvider appController={app} createController={factory}>
      <Probe />
    </MessengerProvider>,
  );

beforeEach(() => {
  lastCtx = undefined;
});

test("guest mount: no controller created, context is the noop stub, bridge untouched", () => {
  const app = makeApp();
  const factory = vi.fn();
  renderProvider(app, factory);
  expect(factory).not.toHaveBeenCalled();
  // useMessenger() is never null: with no controller it falls back to the noop
  // stub so consumers can call it unconditionally (drop-in for the bridge).
  expect(lastCtx).not.toBeNull();
  expect(typeof lastCtx.getStudyGroups).toBe("function");
  expect(app.messenger).toBeUndefined();
});

test("noopController has the legacy stub surface", async () => {
  const stub = noopController("u1");
  expect(stub.disconnect).toBeInstanceOf(Function);
  expect(stub.updateUserState).toBeInstanceOf(Function);
  expect(stub.getCurrentUser()).toMatchObject({ userId: "u1" });
  expect(stub.sb.currentUser.userId).toBe("u1");
  await expect(stub.getStudyGroups()).resolves.toEqual([]);
  await expect(stub.loadUnreadDMs()).resolves.toEqual({});
  await expect(stub.loadThreadedMessages()).resolves.toEqual({
    parentMessage: null,
    threadedMessages: [],
  });
  await expect(stub.loadPageComments()).resolves.toEqual({ messages: [], counts: {} });
});

const makeController = () => ({
  disconnect: vi.fn(),
  getStudyGroups: vi.fn().mockResolvedValue([{ url: "g1" }]),
  loadNotificationUnreadCount: vi.fn().mockResolvedValue(0),
  loadNotifications: vi.fn().mockResolvedValue([]),
});

test("a second study actor after sign-in folds into the existing unread day before opening the bell", async () => {
  const app = makeApp({ social: { user_id: "reader" }, user: "reader" });
  const ctrl = makeController();
  const first = { id: "first", type: "study", created_at: Date.UTC(2026, 11, 30, 10), is_read: false,
    actor: { user_id: "ann", nickname: "Ann" }, channel_url: "first-group" };
  ctrl.loadNotificationUnreadCount.mockResolvedValue(1);
  ctrl.loadNotifications.mockResolvedValue([first]);
  for (const name of ["setNotifications", "setNotificationUnreadCount"]) {
    app.functions[name] = val => appFunctions[name](app, { val });
  }
  renderProvider(app, () => ctrl);
  await act(async () => {});
  expect(app.states.notification.unreadCount).toBe(1);
  appFunctions.addNotification(app, { val: { ...first, id: "second", created_at: first.created_at + 1000,
    actor: { user_id: "bo", nickname: "Bo" }, channel_url: "second-group" } });
  expect(app.states.notification.unreadCount).toBe(1);
  expect(app.states.notification.items).toMatchObject([{ count: 2, channel_url: "second-group" }]);
});

const rerenderWith = (rerender, app, factory) =>
  rerender(
    <MessengerProvider appController={app} createController={factory}>
      <Probe />
    </MessengerProvider>,
  );

test("sign-in: creates controller, bridges appController.messenger, bootstraps groups", async () => {
  const app = makeApp({ social: { user_id: "abc123" }, user: "kc" });
  const ctrl = makeController();
  const factory = vi.fn(() => ctrl);
  renderProvider(app, factory);

  expect(factory).toHaveBeenCalledWith("abc123", "tok-1", app);
  expect(app.messenger).toBe(ctrl);
  expect(lastCtx).toBe(ctrl);
  // bootstrap (getStudyGroups → setStudyGroups) moved here from the dispatch fns
  await act(async () => {});
  expect(ctrl.getStudyGroups).toHaveBeenCalled();
  expect(app.functions.setStudyGroups).toHaveBeenCalledWith([{ url: "g1" }]);
});

test("guest → sign-in transition creates the controller", () => {
  const app = makeApp();
  const ctrl = makeController();
  const factory = vi.fn(() => ctrl);
  const { rerender } = renderProvider(app, factory);
  expect(factory).not.toHaveBeenCalled();

  const signedIn = makeApp({ social: { user_id: "abc123" }, user: "kc" });
  rerender(
    <MessengerProvider appController={signedIn} createController={factory}>
      <Probe />
    </MessengerProvider>,
  );
  expect(factory).toHaveBeenCalledTimes(1);
  expect(factory).toHaveBeenCalledWith("abc123", "tok-1", signedIn);
  expect(signedIn.messenger).toBe(ctrl);
});

test("falls back to social.access_token when user token is absent", () => {
  const app = makeApp({ social: { user_id: "abc123", access_token: "at-9" }, token: null });
  const factory = vi.fn(() => makeController());
  renderProvider(app, factory);
  expect(factory).toHaveBeenCalledWith("abc123", "at-9", app);
});

test("switching accounts clears the previous bell and ignores its outstanding request", async () => {
  const app = makeApp({ social: { user_id: "first" }, user: "first" });
  const first = makeController();
  const second = makeController();
  let release;
  first.loadNotifications.mockReturnValue(new Promise(resolve => { release = resolve; }));
  const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
  const { rerender } = renderProvider(app, factory);
  Object.assign(app.states.notification, { items: [{ id: "private" }], unreadCount: 1, overflow: 1 });
  app.states.user = { social: { user_id: "next" }, user: "next", token: "next" };
  rerenderWith(rerender, app, factory);
  expect(app.states.notification).toMatchObject({ items: [], unreadCount: 0, overflow: 0 });
  await act(async () => { release([{ id: "private" }]); });
  expect(app.functions.setNotifications).toHaveBeenCalledTimes(1);
});

test("identity change: disconnect old, create new", () => {
  const appA = makeApp({ social: { user_id: "userA" }, user: "a" });
  const ctrlA = makeController();
  const ctrlB = makeController();
  const factory = vi.fn().mockReturnValueOnce(ctrlA).mockReturnValueOnce(ctrlB);
  const { rerender } = renderProvider(appA, factory);

  const appB = makeApp({ social: { user_id: "userB" }, user: "b" });
  rerenderWith(rerender, appB, factory);

  expect(ctrlA.disconnect).toHaveBeenCalledTimes(1);
  expect(factory).toHaveBeenCalledTimes(2);
  expect(appB.messenger).toBe(ctrlB);
});

test("sign-out: disconnect, bridge resets to no-op stub (never null), context is the no-op stub", () => {
  const app = makeApp({ social: { user_id: "userA" }, user: "a" });
  const ctrl = makeController();
  const factory = vi.fn(() => ctrl);
  const { rerender } = renderProvider(app, factory);

  const guest = makeApp(); // processSignOut clears social
  rerenderWith(rerender, guest, factory);

  expect(ctrl.disconnect).toHaveBeenCalledTimes(1);
  // Task 1 contract: the context value is never null — after disconnect it is
  // the noopController stub (see the two sibling never-null assertions below).
  expect(lastCtx).not.toBeNull();
  // cleanup bridges the stub onto the appController live at cleanup time
  expect(guest.messenger).toBeDefined();
  expect(guest.messenger).not.toBeNull();
  expect(guest.messenger.disconnect).toBeInstanceOf(Function);
  // Teardown writes through appRef.current (the appController live at cleanup
  // time = guest); the original app keeps its bridged controller untouched.
  expect(app.messenger).toBe(ctrl);
});

test("unmount disconnects", () => {
  const app = makeApp({ social: { user_id: "userA" }, user: "a" });
  const ctrl = makeController();
  const { unmount } = renderProvider(app, vi.fn(() => ctrl));
  unmount();
  expect(ctrl.disconnect).toHaveBeenCalledTimes(1);
});

test("signed-out mount: useMessenger() returns the noop stub, never null", () => {
  const app = makeApp({ token: null }); // social null + token null = fully signed out
  const factory = vi.fn();
  renderProvider(app, factory);
  expect(factory).not.toHaveBeenCalled(); // no controller created
  expect(lastCtx).not.toBeNull();
  expect(typeof lastCtx.getStudyGroups).toBe("function");
  expect(typeof lastCtx.disconnect).toBe("function");
});

test("bridge changes are announced via messengerBridgeChanged dispatch", () => {
  const app = makeApp({ social: { user_id: "abc123" }, user: "kc" });
  const factory = vi.fn(() => makeController());
  const { rerender } = renderProvider(app, factory);
  // create
  expect(app.functions.messengerBridgeChanged).toHaveBeenCalledTimes(1);

  const guest = makeApp(); // sign-out
  rerenderWith(rerender, guest, factory);
  // cleanup announces on the appController live at teardown
  expect(guest.functions.messengerBridgeChanged).toHaveBeenCalledTimes(1);
});

test("leaving the apex beta disconnects and ignores late membership", async () => {
  const app = makeApp({ social: { user_id: "reader" } });
  const ctrl = makeController();
  app.states.studyGroup = { studyModeOn: true, groupList: [{ url: "private" }] };
  let finish;
  ctrl.getStudyGroups.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const factory = vi.fn(() => ctrl);
  vi.stubGlobal("location", { host: "apex.study.test", pathname: "/home/feed" });
  try {
    const { rerender } = renderProvider(app, factory);
    expect(lastCtx).toBe(ctrl);
    window.location.pathname = "/lehites";
    rerenderWith(rerender, app, factory);
    expect(ctrl.disconnect).toHaveBeenCalledTimes(1);
    expect(lastCtx).not.toBe(ctrl);
    expect(app.messenger).not.toBe(ctrl);
    expect(app.states.studyGroup).toMatchObject({ studyModeOn: false, groupList: [] });
    await act(async () => finish([{ url: "private" }]));
    expect(app.functions.setStudyGroups).not.toHaveBeenCalled();
    window.location.pathname = "/home/feed";
    rerenderWith(rerender, app, factory);
    expect(factory).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
