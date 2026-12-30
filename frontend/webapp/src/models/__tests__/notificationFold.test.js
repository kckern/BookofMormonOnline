import { describe, expect, test } from "vitest";
import { foldIncomingNotification } from "../notificationFold";
import { appFunctions } from "../appController";
import MessengerController from "../MessengerController";

test("failed retries preserve live alerts until revocation or an authoritative empty feed", async () => {
  const safe = { id: "safe", channel_url: "other", type: "mention", is_read: false };
  const live = { id: "live", channel_url: "private", type: "reply", is_read: false };
  const notification = { items: [safe], unreadCount: 1, overflow: 2 };
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const app = {
    states: { notification, studyGroup: { groupList: [] }, popUp: {} },
    messenger: {
      loadNotifications: MessengerController.prototype.loadNotifications,
      loadNotificationOverflow: vi.fn().mockResolvedValue(0),
      gqlRequest: vi.fn().mockReturnValueOnce(pending)
        .mockRejectedValueOnce(new Error("retry offline"))
        .mockRejectedValueOnce(new Error("revocation refresh offline"))
        .mockResolvedValueOnce({}),
    },
    functions: { setNotifications: val => appFunctions.setNotifications(app, { val }) },
  };
  appFunctions.openNotification(app, { val: true });
  appFunctions.addNotification(app, { val: live });
  await vi.waitFor(() => expect(notification.loading).toBe(false));
  expect(notification).toMatchObject({ items: [live, safe], unreadCount: 2, overflow: 2 });

  appFunctions.revokeStudyGroup(app, { val: "private" });
  release({ notifications: [live, safe] });
  await vi.waitFor(() => expect(notification.loading).toBe(false));
  expect(notification).toMatchObject({ items: [safe], unreadCount: 1, overflow: 0 });

  appFunctions.openNotification(app, { val: true });
  await vi.waitFor(() => expect(notification).toMatchObject({ items: [], unreadCount: 0, loading: false }));
});

test.each(["feed", "overflow"])("a delayed %s cannot undo a socket addition", async delayed => {
  const old = { id: "old", type: "mention", is_read: false };
  const live = { id: "live", type: "reply", is_read: false };
  const notification = { items: [old], unreadCount: 1, overflow: 0 };
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const app = {
    states: { notification },
    messenger: {
      loadNotifications: vi.fn().mockResolvedValue([live, old]).mockReturnValueOnce(delayed === "feed" ? pending : Promise.resolve([old])),
      loadNotificationOverflow: vi.fn().mockResolvedValue(2).mockReturnValueOnce(delayed === "overflow" ? pending : Promise.resolve(9)),
    },
    functions: {
      setNotifications: val => appFunctions.setNotifications(app, { val }),
      setNotificationOverflow: val => appFunctions.setNotificationOverflow(app, { val }),
    },
  };
  appFunctions.openNotification(app, { val: true });
  await Promise.resolve();
  appFunctions.addNotification(app, { val: live });
  expect(notification.unreadCount).toBe(2);
  release(delayed === "feed" ? [old] : 9);
  await vi.waitFor(() => expect(notification).toMatchObject({
    items: [live, old], unreadCount: 2, overflow: 2, loading: false,
  }));
});

test("removal clears private bell targets and ignores an earlier feed response", async () => {
  const item = { id: "a", channel_url: "private", type: "study", is_read: false };
  const safe = { id: "b", channel_url: "other", type: "mention", is_read: false };
  const notification = { items: [item, safe], unreadCount: 2, overflow: 1 };
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const app = {
    states: { notification, studyGroup: { groupList: [] }, popUp: {} },
    messenger: { loadNotifications: vi.fn().mockReturnValueOnce(pending).mockResolvedValue([safe]) },
    functions: { setNotifications: val => appFunctions.setNotifications(app, { val }) },
  };
  appFunctions.openNotification(app, { val: true });
  appFunctions.revokeStudyGroup(app, { val: "private" });
  expect(notification.items).toEqual([safe]);
  expect(notification.unreadCount).toBe(1);
  release([item, safe]);
  await Promise.resolve();
  expect(notification.items).toEqual([safe]);
  expect(notification.overflow).toBe(0);
});

const actor = (id, nickname) => ({ user_id: id, nickname });
const react = (id, who, over = {}) => ({
  id, type: "reaction", message_id: "m1", channel_url: "c", created_at: 1000,
  actor: actor(who, who), text: `${who} reacted to your message`, is_read: false, ...over,
});

describe("foldIncomingNotification", () => {
  test("the first event on a target is added as its own item", () => {
    const r = foldIncomingNotification([], react("a", "Ann"));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].id).toBe("a");
    expect(r.merged).toBe(false);
    expect(r.unreadDelta).toBe(1);
  });

  test("a later reaction on the same message updates that item in place (no new bell item)", () => {
    const first = { ...react("a", "Ann"), count: 1, actors: [actor("Ann", "Ann")], member_ids: ["a"] };
    const r = foldIncomingNotification([first], react("b", "Bo", { created_at: 2000 }));
    expect(r.items).toHaveLength(1);
    expect(r.merged).toBe(true);
    const [g] = r.items;
    expect(g.id).toBe("b");
    expect(g.count).toBe(2);
    expect(g.member_ids).toEqual(["b", "a"]);
    expect(g.created_at).toBe(2000);
    expect(g.text).toBe("Bo and 1 other reacted to your message");
    expect(r.unreadDelta).toBe(0); // already unread: the badge does not move
  });

  test("a new reaction on an already-read item makes it unread again (badge +1)", () => {
    const first = { ...react("a", "Ann", { is_read: true }), count: 1, actors: [actor("Ann", "Ann")], member_ids: ["a"] };
    const r = foldIncomingNotification([first], react("b", "Bo"));
    expect(r.items[0].is_read).toBe(false);
    expect(r.unreadDelta).toBe(1);
  });

  test("reactions on different messages stay separate", () => {
    const r = foldIncomingNotification([react("a", "Ann")], react("b", "Bo", { message_id: "m2" }));
    expect(r.items).toHaveLength(2);
    expect(r.merged).toBe(false);
  });

  test("a reply is never folded, even on the same message", () => {
    const reply = { id: "r1", type: "reply", message_id: "m1", created_at: 5, actor: actor("Cy", "Cy"), text: "Cy replied", is_read: false };
    const r = foldIncomingNotification([react("a", "Ann")], reply);
    expect(r.items).toHaveLength(2);
    expect(r.merged).toBe(false);
  });

  test("the same event arriving twice is ignored", () => {
    const first = { ...react("a", "Ann"), count: 1, actors: [actor("Ann", "Ann")], member_ids: ["a"] };
    const r = foldIncomingNotification([first], react("a", "Ann"));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].count).toBe(1);
    expect(r.unreadDelta).toBe(0);
  });

  test("one person reacting again keeps the actor list distinct", () => {
    const first = { ...react("a", "Ann"), count: 1, actors: [actor("Ann", "Ann")], member_ids: ["a"] };
    const g = foldIncomingNotification([first], react("b", "Ann")).items[0];
    expect(g.count).toBe(2);
    expect(g.actors).toHaveLength(1);
    expect(g.text).toBe("Ann reacted to your message");
  });

  test("does not mutate its input", () => {
    const first = { ...react("a", "Ann"), count: 1, actors: [actor("Ann", "Ann")], member_ids: ["a"] };
    const items = [first];
    const copy = JSON.parse(JSON.stringify(items));
    foldIncomingNotification(items, react("b", "Bo"));
    expect(items).toEqual(copy);
  });
});

describe("foldIncomingNotification: study items (spec 2026-11-30 §5.3)", () => {
  const DAY = Date.UTC(2026, 10, 30, 12);
  const study = (id, who, over = {}) => ({
    id, type: "study", message_id: null, channel_url: "p1", created_at: DAY,
    actor: actor(who, who), text: `${who} started studying Alma 32`, is_read: false, ...over,
  });
  const seeded = (n) => ({ ...n, count: 1, actors: [n.actor], member_ids: [n.id] });

  test("the first study event of the day is its own item with the server's text (badge +1)", () => {
    const r = foldIncomingNotification([], study("study:ann:2026-11-30", "Ann"));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].text).toBe("Ann started studying Alma 32");
    expect(r.unreadDelta).toBe(1);
  });

  test("a second same-day study event updates the existing item in place, no badge change", () => {
    const first = seeded(study("study:ann:2026-11-30", "Ann"));
    const r = foldIncomingNotification([first], study("study:bo:2026-11-30", "Bo", { created_at: DAY + 60_000, channel_url: "p2" }));
    expect(r.items).toHaveLength(1);
    expect(r.merged).toBe(true);
    expect(r.unreadDelta).toBe(0);
    const [g] = r.items;
    expect(g.text).toBe("Bo and 1 other started studying today");
    expect(g.count).toBe(2);
    expect(g.member_ids).toEqual(["study:bo:2026-11-30", "study:ann:2026-11-30"]);
    expect(g.channel_url).toBe("p2");
  });

  test("a live fourth UTC day keeps the newest three until expansion", () => {
    const items = [1, 2, 3].map(i => study(String(i), "Ann", { created_at: DAY - i * 86400000 }));
    const notification = { items, unreadCount: 3, overflow: 0 };
    appFunctions.addNotification({ states: { notification } }, { val: study("today", "Bo") });
    expect(notification.items.map(item => item.id)).toEqual(["today", "1", "2"]);
    expect(notification.unreadCount).toBe(3);
    expect(notification.overflow).toBe(1);
    expect(foldIncomingNotification(items, study("today", "Bo"), true).items).toHaveLength(4);
  });

  test("a study event on a different UTC day does not fold", () => {
    const first = seeded(study("a", "Ann"));
    const r = foldIncomingNotification([first], study("b", "Bo", { created_at: DAY + 24 * 3600_000 }));
    expect(r.items).toHaveLength(2);
    expect(r.unreadDelta).toBe(1);
  });

  test("the same study event delivered twice is a no-op", () => {
    const first = seeded(study("study:ann:2026-11-30", "Ann"));
    const r = foldIncomingNotification([first], study("study:ann:2026-11-30", "Ann"));
    expect(r.items).toEqual([first]);
    expect(r.unreadDelta).toBe(0);
  });

  test("study never folds into a same-day reaction", () => {
    const r = foldIncomingNotification([react("r", "Cy", { created_at: DAY })], study("s", "Ann"));
    expect(r.items).toHaveLength(2);
  });

  test("a study event without a timestamp is added on its own", () => {
    const first = seeded(study("a", "Ann"));
    const r = foldIncomingNotification([first], study("b", "Bo", { created_at: undefined }));
    expect(r.items).toHaveLength(2);
  });
});
