/**
 * Messenger socket lifecycle against a REAL in-process socket.io server (ClickUp 14ymvzx7wa1).
 *
 * contexts/__tests__/MessengerContext.socketLifecycle.test.js covers the same contract with a mocked
 * socket.io-client; this file uses the real client + a real server (test-utils/socketServer.js,
 * stub token verifier, no DB, no live token), so reconnects, room membership and handler counts are
 * the library's actual behaviour, not a fake's.
 */
import React from "react";
import { AppControllerProvider } from "src/contexts/AppControllerContext";
import { useStudySend } from "src/views/_Common/Study/useStudySend";
import { render, renderHook, act } from "@testing-library/react";
import { vi } from "vitest";
import MessengerController, { md5 } from "../MessengerController";
import { refreshChannel } from "../Utils";
import { appFunctions } from "../appController";
import { MessengerProvider } from "src/contexts/MessengerContext";
import { startSocketServer, publicRoom, until } from "src/test-utils/socketServer";

const RAW_USER = "lifecycle-user";
const UID = md5(RAW_USER);
const TOKEN = "stub-token"; // accepted by the stub verifier only; not a real credential
const MEMBER_CHANNEL = "group-member-1";

let server;
const controllers = [];

const makeApp = (userId = RAW_USER, token = TOKEN) => ({
  states: { user: { user: "u", token, social: { user_id: userId } }, studyGroup: { activeGroup: null } },
  functions: {
    setStudyGroups: vi.fn(),
    setPendingStudyGroups: vi.fn(),
    setNotificationUnreadCount: vi.fn(),
    messengerBridgeChanged: vi.fn(),
    markPopUpComments: vi.fn(),
  },
});

const newController = (app = makeApp()) => {
  const c = new MessengerController(server.url, RAW_USER, TOKEN, app);
  controllers.push(c);
  return c;
};

// The provider's production factory targets window.location.origin; point it at the test server.
const factory = (userId, token, app) => {
  const c = new MessengerController(server.url, userId, token, app);
  controllers.push(c);
  return c;
};

const handlerCounts = (socket) =>
  Object.fromEntries(
    ["connect", "disconnect", "message_received", "typing", "reaction_changed", "user_presence", "notification_received"].map(
      (ev) => [ev, socket.listeners(ev).length],
    ),
  );

beforeEach(async () => {
  server = await startSocketServer({ tokens: { [UID]: TOKEN }, memberships: { [UID]: [MEMBER_CHANNEL] } });
  delete window.__messengerSocket;
  // connect()/getStudyGroups() bootstrap through fetch('/graphql'); keep them inert and offline.
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ data: {} }) }));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  for (const c of controllers.splice(0)) {
    try { c.disconnect(); } catch { /* already down */ }
  }
  await server.close();
});

describe("messenger socket lifecycle (real socket.io, in-process server, stub auth)", () => {
  it("does not dispatch an invitation selection after controller teardown", async () => {
    const app = makeApp();
    Object.assign(app.functions, {
      setActiveStudyGroup: vi.fn(), setStudyMode: vi.fn(), openGroupList: vi.fn(), openDrawer: vi.fn(),
    });
    const controller = newController(app);
    const lookup = Promise.withResolvers();
    vi.spyOn(controller, "getStudyGroups").mockReturnValue(lookup.promise);
    const selection = controller.selectJoinedGroup(MEMBER_CHANNEL);
    controller.disconnect();
    lookup.resolve([{ url: MEMBER_CHANNEL }]);
    await expect(selection).resolves.toBeNull();
    expect(app.functions.setStudyGroups).not.toHaveBeenCalled();
  });

  it("waits for cursor acknowledgements and keeps legacy reads fire-and-forget", async () => {
    const c = newController();
    await until(() => c.socket.connected);
    const [socket] = await server.socketsOf(UID);
    const seen = [];
    socket.on("mark_read", (payload, ack) => {
      seen.push(payload);
      ack?.({ success: true });
    });
    const group = c._normalizeChannel({ channel_url: MEMBER_CHANNEL });
    expect(group.markAsRead()).toBeUndefined();
    expect(await group.markAsRead("10")).toEqual({ success: true });
    expect(seen).toEqual([{ channelUrl: MEMBER_CHANNEL }, { channelUrl: MEMBER_CHANNEL, throughMessageId: "10" }]);
  });

  it("discards superseded refreshes before caching or publishing a badge", async () => {
    const app = makeApp();
    const c = newController(app);
    await until(() => c.socket.connected);
    app.functions.updateListedStudyGroup = vi.fn(val => appFunctions.updateListedStudyGroup(app, { val }));
    const group = { channel_url: MEMBER_CHANNEL, member_count: 2, custom_type: "private" };
    const channel = c._normalizeChannel(group);
    c.channels.set(channel.url, channel);
    app.states.studyGroup.groupList = [channel];
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();
    c.gqlRequest = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const old = refreshChannel(channel, app);
    const latest = refreshChannel(channel, app);
    second.resolve({ messengerChannel: { ...group, unread_message_count: 2 } });
    await latest;
    first.resolve({ messengerChannel: { ...group, unread_message_count: 1 } });
    await old;
    expect(c.channels.get(channel.url).unreadMessageCount).toBe(2);
    expect(app.states.studyGroup.groupList[0].unreadMessageCount).toBe(2);
    expect(app.functions.updateListedStudyGroup).toHaveBeenCalledExactlyOnceWith({
      group: expect.objectContaining({ unreadMessageCount: 2 }),
    });
  });

  it.each([true, false])("orders bulk and individual refreshes per channel (bulk first %s)", async bulkFirst => {
    const c = newController();
    await until(() => c.socket.connected);
    const group = { channel_url: MEMBER_CHANNEL, custom_type: "private" };
    const pending = Promise.withResolvers();
    const data = count => ({
      messengerChannel: { ...group, unread_message_count: count },
      messengerMyChannels: [{ ...group, unread_message_count: count }, { channel_url: "other", unread_message_count: 4 }],
    });
    c.gqlRequest = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(data(2));
    const bulk = () => c.getStudyGroups(true);
    const single = () => c.refetchChannel(MEMBER_CHANNEL);
    const old = bulkFirst ? bulk() : single();
    await (bulkFirst ? single() : bulk());
    pending.resolve(data(1));
    const result = await old;
    expect(c.channels.get(MEMBER_CHANNEL).unreadMessageCount).toBe(2);
    expect(c.channels.get("other").unreadMessageCount).toBe(4);
    expect((bulkFirst ? result[0] : result).unreadMessageCount).toBe(2);
  });

  it("connects with the handshake auth and lands in its personal + membership rooms", async () => {
    const c = newController();
    await until(() => c.socket.connected, { what: "connect" });
    expect(server.count("connection", UID)).toBe(1);
    expect(await server.roomsOf(UID)).toEqual([MEMBER_CHANNEL, `user:${UID}`].sort());
  });

  it("a wrong token is refused at the handshake (connect_error, no server socket)", async () => {
    const c = new MessengerController(server.url, RAW_USER, "wrong-token", makeApp());
    controllers.push(c);
    const err = await new Promise((r) => c.socket.once("connect_error", r));
    expect(err.message).toBe("unauthorized");
    expect(server.count("connection")).toBe(0);
  });

  it("join/leave a public room on group switch, and room broadcasts reach window listeners", async () => {
    const c = newController();
    await until(() => c.socket.connected, { what: "connect" });

    expect(await c.subscribePublicChannel("group-a")).toBe(true);
    expect(await server.roomsOf(UID)).toContain(publicRoom("group-a"));

    const seen = [];
    const onAdd = (e) => seen.push(e.message.channelUrl ?? e.message.channel_url ?? e.message.message);
    window.addEventListener("addMessage", onAdd);
    try {
      // switch groups: leave a, join b
      expect(await c.unsubscribePublicChannel("group-a")).toBe(true);
      expect(await c.subscribePublicChannel("group-b")).toBe(true);
      const rooms = await server.roomsOf(UID);
      expect(rooms).toContain(publicRoom("group-b"));
      expect(rooms).not.toContain(publicRoom("group-a"));

      server.io.to(publicRoom("group-a")).emit("message_received", { channel_url: "group-a", message: "stale", message_id: 1 });
      server.io.to(publicRoom("group-b")).emit("message_received", { channel_url: "group-b", message: "fresh", message_id: 2 });
      await until(() => seen.length >= 1, { what: "broadcast" });
      await new Promise((r) => setTimeout(r, 100)); // give a wrongly-delivered "stale" time to arrive
      expect(seen).toHaveLength(1);
    } finally {
      window.removeEventListener("addMessage", onAdd);
    }
  });

  it("cancels delayed private thread selection when removal opens another group", async () => {
    const app = makeApp();
    const c = newController(app);
    await until(() => c.socket.connected);
    app.messenger = c;
    const group = { url: MEMBER_CHANNEL, myMemberState: "joined", members: [] };
    const other = { ...group, url: "next" };
    const message = { channelUrl: group.url, messageId: 5 };
    app.states.parentMessage = { message: false };
    app.states.popUp = {};
    app.states.editor = { value: "private formatted text", isEditorOpen: true };
    Object.assign(app.states.studyGroup, { activeGroup: group, groupList: [group, other], liveMessageQueue: {} });
    app.functions.setUnreadDMs = vi.fn();
    app.functions.setParentMessage = vi.fn(val => appFunctions.setParentMessage(app, { val }));
    app.functions.revokeStudyGroup = val => appFunctions.revokeStudyGroup(app, { val });
    vi.useFakeTimers();
    try {
      c.scheduleParentMessage(message);
      vi.advanceTimersByTime(1000);
      c.revokeStudyGroup(group.url);
      expect(app.states.studyGroup.activeGroup.url).toBe(other.url);
      expect(app.states.editor).toEqual({ value: "", isEditorOpen: false });
      vi.advanceTimersByTime(2000);
      expect(app.functions.setParentMessage).not.toHaveBeenCalled();
      app.functions.setParentMessage(message);
      expect(app.states.parentMessage.message).toBe(false);
      const next = { channelUrl: other.url, messageId: 6 };
      appFunctions.setPendingStudyGroups(app, { val: [other.url] });
      app.functions.setParentMessage(next);
      expect(app.states.parentMessage.message).toBe(false);
      appFunctions.setPendingStudyGroups(app, { val: [] });
      c.scheduleParentMessage(next);
      vi.advanceTimersByTime(2000);
      expect(app.states.parentMessage.message).toEqual(next);
      appFunctions.setPendingStudyGroups(app, { val: [other.url] });
      expect(app.states.parentMessage.message).toEqual(next);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["retained", "removed"])("keeps private and solo groups suspended until a retry confirms membership is %s", async outcome => {
    const app = makeApp();
    const group = { url: MEMBER_CHANNEL, customType: "private" };
    const solo = { url: "solo", customType: "solo" };
    const open = { url: "open", customType: "open" };
    const groupList = [group, solo, open];
    Object.assign(app.states.studyGroup, { activeGroup: group, groupList });
    app.functions.revokeStudyGroup = vi.fn();
    const c = newController(app);
    const refresh = vi.spyOn(c, "getStudyGroups").mockResolvedValueOnce(groupList);
    await until(() => c.roomsReady && app.functions.setStudyGroups.mock.calls.length === 1);
    expect(app.functions.setStudyGroups).toHaveBeenCalledWith(groupList);
    expect(app.functions.setPendingStudyGroups).toHaveBeenLastCalledWith([]);
    expect(app.functions.revokeStudyGroup).not.toHaveBeenCalled();
    app.functions.setStudyGroups.mockClear();
    app.functions.setPendingStudyGroups.mockClear();
    c.channels.set(group.url, group);
    await c.subscribePublicChannel("unlisted");
    const retry = Promise.withResolvers();
    refresh.mockClear().mockRejectedValueOnce(new Error("offline")).mockReturnValueOnce(retry.promise);
    c.socket.disconnect().connect();
    await until(() => refresh.mock.calls.length === 2);
    expect(app.functions.setPendingStudyGroups).toHaveBeenCalledWith([group.url, solo.url]);
    expect(app.functions.setPendingStudyGroups).not.toHaveBeenCalledWith([]);
    expect(app.functions.revokeStudyGroup).not.toHaveBeenCalled();
    expect(c.channels.get(group.url)).toBe(group);
    const retained = outcome === "retained";
    retry.resolve(retained ? groupList : [solo, open]);
    await until(() => app.functions.setStudyGroups.mock.calls.length === 1);
    expect(app.functions.setPendingStudyGroups).toHaveBeenLastCalledWith([]);
    expect(c.channels.has(group.url)).toBe(retained);
    expect(app.functions.revokeStudyGroup.mock.calls).toEqual(retained ? [] : [[group.url]]);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(await server.roomsOf(UID)).toContain(publicRoom("unlisted"));
  });

  it("re-subscribes its public rooms after the transport drops and the client reconnects", async () => {
    const c = newController();
    await until(() => c.socket.connected, { what: "connect" });
    await c.subscribePublicChannel("group-a");
    const firstSid = c.socket.id;

    await server.dropTransport(UID);
    await until(() => c.socket.connected && c.socket.id !== firstSid, { timeout: 8000, what: "reconnect" });
    await until(async () => (await server.roomsOf(UID)).includes(publicRoom("group-a")), { what: "re-subscribe" });
    expect(await server.roomsOf(UID)).toEqual([MEMBER_CHANNEL, publicRoom("group-a"), `user:${UID}`].sort());
    expect(server.count("subscribe_public_channel", UID)).toBe(2); // once on subscribe, once on reconnect
  });

  it("N reconnects never duplicate handlers: one listener per event, one window event per broadcast", async () => {
    const c = newController();
    await until(() => c.socket.connected, { what: "connect" });
    await c.subscribePublicChannel("group-a");
    const before = handlerCounts(c.socket);
    for (const v of Object.values(before)) expect(v).toBe(1);

    const sids = () => server.log.filter((e) => e.ev === "connection" && e.userId === UID).map((e) => e.sid);
    const subsOn = (sid) => server.log.filter((e) => e.ev === "subscribe_public_channel" && e.sid === sid).length;
    const N = 4;
    for (let i = 0; i < N; i++) {
      const sid = c.socket.id;
      await server.dropTransport(UID);
      await until(() => c.socket.connected && c.socket.id !== sid, { timeout: 8000, what: `reconnect ${i + 1}` });
      // settle: the re-subscribe for THIS connection has reached the server before the next drop
      await until(() => subsOn(c.socket.id) >= 1, { what: `re-subscribe ${i + 1}` });
    }
    expect(handlerCounts(c.socket)).toEqual(before);
    expect((await server.socketsOf(UID)).length).toBe(1); // no shadow sockets server-side either
    // Exactly one subscribe per server-side connection: a duplicated "connect" handler would emit
    // twice per connection. (Counted per connection: under load the client may take an extra cycle.)
    await new Promise((r) => setTimeout(r, 100));
    expect(sids().length).toBeGreaterThanOrEqual(1 + N);
    expect(sids().map(subsOn)).toEqual(sids().map(() => 1));

    let n = 0;
    const onAdd = () => n++;
    window.addEventListener("addMessage", onAdd);
    try {
      server.io.to(publicRoom("group-a")).emit("message_received", { channel_url: "group-a", message: "once", message_id: 3 });
      await until(() => n >= 1, { what: "broadcast" });
      await new Promise((r) => setTimeout(r, 100));
      expect(n).toBe(1);
    } finally {
      window.removeEventListener("addMessage", onAdd);
    }
  }, 30_000);

  it("disconnect() leaves the server with no socket, removes every handler, and never reconnects", async () => {
    const c = newController();
    await until(() => c.socket.connected, { what: "connect" });
    const sock = c.socket;
    c.disconnect();
    await until(async () => (await server.socketsOf(UID)).length === 0, { what: "server-side disconnect" });
    expect(sock.listeners("message_received")).toHaveLength(0);
    expect(sock.listeners("connect")).toHaveLength(0);
    expect(window.__messengerSocket).not.toBe(sock); // the page-wide singleton no longer points at a dead socket
    await new Promise((r) => setTimeout(r, 1600)); // past the max reconnect delay
    expect(server.count("connection", UID)).toBe(1);
  });

  it("MessengerProvider: mount connects once; unmount (route/app teardown, sign-out) disconnects and cleans up", async () => {
    const app = makeApp();
    const { unmount } = render(
      <MessengerProvider appController={app} createController={factory}>
        <div>child</div>
      </MessengerProvider>,
    );
    await act(async () => {});
    const ctrl = app.messenger;
    await until(() => ctrl.socket?.connected, { what: "provider connect" });
    expect((await server.socketsOf(UID)).length).toBe(1);
    const sock = ctrl.socket;

    unmount();
    await until(async () => (await server.socketsOf(UID)).length === 0, { what: "provider teardown" });
    expect(sock.listeners("message_received")).toHaveLength(0);
    expect(server.count("disconnect", UID)).toBe(1);
  });

  it("sign-out (identity → guest) disconnects the socket without unmounting the tree", async () => {
    const app = makeApp();
    const tree = (a) => (
      <MessengerProvider appController={a} createController={factory}>
        <div>child</div>
      </MessengerProvider>
    );
    const { rerender, getByText } = render(tree(app));
    await act(async () => {});
    await until(() => app.messenger.socket?.connected, { what: "connect" });

    const guest = { ...app, states: { ...app.states, user: { user: null, token: null, social: null } } };
    rerender(tree(guest));
    await act(async () => {});
    await until(async () => (await server.socketsOf(UID)).length === 0, { what: "sign-out disconnect" });
    expect(getByText("child")).toBeTruthy();
  });
});

describe("study message acknowledgements", () => {
  it("rejects offline through the builder without buffering either send API", async () => {
    const c = newController();
    await until(() => c.socket.connected);
    const channel = c._normalizeChannel({ channel_url: MEMBER_CHANNEL });
    c.socket.disconnect();
    const failed = vi.fn();
    const attempt = channel.sendUserMessage({ message: "offline" });
    attempt.onFailed(failed);
    expect(c.socket.sendBuffer).toHaveLength(0);
    await expect(attempt).rejects.toThrow(/offline/i);
    expect(failed).toHaveBeenCalledOnce();
    await expect(c.sendUserMessage(channel, "offline")).rejects.toThrow(/offline/i);
    expect(c.socket.sendBuffer).toHaveLength(0);
  });

  it("replays identical bytes after a committed send loses its connection and a member changes name", async () => {
    const app = makeApp();
    const c = newController(app);
    await until(() => c.socket.connected);
    const group = members => c._normalizeChannel({ channel_url: MEMBER_CHANNEL, members });
    const anna = { user_id: "anna", nickname: "Anna" };
    const sam = { user_id: "sam", nickname: "Sam" };
    app.states.studyGroup.activeGroup = group([anna, sam]);
    const { result, rerender } = renderHook(() => useStudySend(app.states.studyGroup.activeGroup), {
      wrapper: ({ children }) => <AppControllerProvider appController={app}>{children}</AppControllerProvider>,
    });
    const sent = [];
    const stored = new Map();
    const receive = socket => socket.on("send_message", (payload, ack) => {
      sent.push(JSON.stringify(payload));
      if (!stored.has(payload.clientMessageId)) stored.set(payload.clientMessageId, {
        message_id: String(stored.size + 1), channel_url: MEMBER_CHANNEL,
        message: payload.message, data: payload.data, created_at: Date.now(),
      });
      if (sent.length === 1) return socket.disconnect();
      ack({ success: true, message: stored.get(payload.clientMessageId) });
    });
    receive(server.io.sockets.sockets.get(c.socket.id));
    server.io.on("connection", receive);
    const body = { message: "@Anna and @Sam", customType: "comment" };
    await act(async () => expect(await result.current.send(body)).toBeNull());
    expect(stored.size).toBe(1);
    const refreshed = group([sam, { ...anna, nickname: "Anne" }]);
    vi.spyOn(c, "getStudyGroups").mockResolvedValue([refreshed]);
    app.functions.setStudyGroups.mockImplementation(([activeGroup]) => {
      app.states.studyGroup.activeGroup = activeGroup;
    });
    c.socket.connect();
    await until(() => app.states.studyGroup.activeGroup === refreshed);
    rerender();
    await act(async () => expect((await result.current.send(body)).messageId).toBe("1"));
    expect(sent[1]).toBe(sent[0]);
    expect(stored.size).toBe(1);
    await act(async () => expect((await result.current.send(body)).messageId).toBe("2"));
    expect(JSON.parse(JSON.parse(sent[0]).data).mentionedUserIds).toEqual(["anna", "sam"]);
    expect(JSON.parse(JSON.parse(sent[2]).data).mentionedUserIds).toEqual(["sam"]);
  });

  it("times out once, replays the committed reply and ignores the late ack", async () => {
    const c = newController();
    await until(() => c.socket.connected);
    const channel = c._normalizeChannel({ channel_url: MEMBER_CHANNEL });
    const rows = new Map();
    const sent = [];
    let late;
    const received = Promise.withResolvers();
    const signals = [];
    server.io.sockets.sockets.get(c.socket.id).on("study_signal", (...args) => signals.push(args));
    server.io.sockets.sockets.get(c.socket.id).on("send_message", (payload, ack) => {
      sent.push(payload);
      const id = payload.clientMessageId;
      if (!rows.has(id)) rows.set(id, {
        message_id: String(rows.size + 1), channel_url: payload.channelUrl,
        message: payload.message, parent_message_id: payload.parentMessageId,
        created_at: Date.now(), data: payload.data,
      });
      const respond = () => ack({ success: true, message: rows.get(id) });
      if (sent.length === 1) {
        late = respond;
        received.resolve();
      } else respond();
    });
    const params = { message: "Alma 32", parentMessageId: "10", mentionedUserIds: ["reader"] };
    const success = vi.fn();
    const failure = vi.fn();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(c.socket.io, "setTimeoutFn").mockImplementation(setTimeout);
    vi.spyOn(c.socket.io, "clearTimeoutFn").mockImplementation(clearTimeout);
    try {
      const attempt = channel.sendUserMessage(params).onSucceeded(success).onFailed(failure);
      const rejected = expect(attempt).rejects.toThrow(/timed out/i);
      await received.promise;
      await vi.advanceTimersByTimeAsync(9999);
      expect(failure).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await rejected;
    } finally {
      vi.useRealTimers();
    }
    late();
    const { clientMessageId } = sent[0];
    expect(clientMessageId).toMatch(/^[a-f0-9-]{36}$/);
    const retry = await channel.sendUserMessage({ ...params, clientMessageId }).onFailed(failure).onSucceeded(success);
    expect(retry).toMatchObject({ messageId: "1", parentMessageId: "10" });
    expect(JSON.parse(retry.data).mentionedUserIds).toEqual(["reader"]);
    expect(success).toHaveBeenCalledExactlyOnceWith(retry);
    expect(failure).toHaveBeenCalledOnce();
    expect(rows.size).toBe(1);
    await channel.sendUserMessage(params);
    expect(rows.size).toBe(2);
    await until(() => signals.length === 3);
    expect(signals).toEqual([["ack_missing"], ["ack_ok"], ["ack_ok"]]);
  });
});
