import { describe, expect, test } from "vitest";
import { foldIncomingNotification } from "../notificationFold";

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
