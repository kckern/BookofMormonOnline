import "@testing-library/jest-dom";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { AppControllerProvider } from "src/contexts/AppControllerContext";
import MessengerController from "src/models/MessengerController";
import Comments from "../Study";
import { StudyGroupChatInput, StudyGroupThread } from "../StudyChat";

const messenger = {
  sb: { currentUser: { nickname: "Reader" } },
  loadThreadedMessages: async () => ({ threadedMessages: [] }),
  updateTypingLocation: vi.fn(),
};
vi.mock("src/contexts/MessengerContext", () => ({ useMessenger: () => messenger }));
vi.mock("react-quill-new", () => ({ default: () => null }));
vi.mock("src/models/analytics/index.js", () => ({ analytics: { goal: vi.fn() }, GOALS: {} }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function mount(kind, highlights, link) {
  let members = [{ nickname: "Anna", user_id: "anna" }];
  let typingLocations = {};
  const sent = [];
  const socket = {
    connected: true,
    emit: vi.fn(),
    timeout(ms) {
      return { emitWithAck: (name, payload) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timed out")), ms);
        sent.push({ payload, ack: result => { clearTimeout(timer); resolve(result); } });
      }) };
    },
  };
  const controller = Object.assign(Object.create(MessengerController.prototype), { socket, channels: new Map() });
  const page = { pageData: { slug: "lehites" }, states: {}, functions: { addToPageComments: vi.fn() } };
  const draw = (url, user = "reader", parent = "42", ordinal = 1) => {
    const channel = controller._normalizeChannel({ channel_url: url, members });
    channel.typingLocations = typingLocations;
    channel.memberMap = Object.fromEntries(channel.members.map(member => [
      member.userId, { ...member, metaData: { activeGroup: url } },
    ]));
    const app = { states: {
      user: { user, social: { user_id: user } }, preferences: {}, popUp: {}, editor: {},
      studyGroup: { activeGroup: channel, studyModeOn: true },
    } };
    page.appController = app;
    const message = controller._normalizeMessage({
      channel_url: url, message_id: parent, message: "Root", created_at: Date.now(), data: "{}",
      user: { user_id: "anna", nickname: "Anna" },
    });
    return <AppControllerProvider appController={app}>
      {link && <div className={"panel " + (link.img ? "i" + link.img : "fax" + link.fax.replace(".", "_"))} />}
      {kind === "root" && <StudyGroupChatInput channel={channel} />}
      {kind === "reply" && <StudyGroupThread channel={channel} parentMessage={message} linkedContent={{}} />}
      {kind === "page" && <Comments highlights={highlights} isOpen pageController={page} linkData={link || { text: ordinal }} />}
    </AppControllerProvider>;
  };
  const view = render(draw("first"));
  const box = () => screen.getByRole("textbox");
  const submit = (text) => {
    if (text) fireEvent.change(box(), { target: { value: text } });
    if (kind === "root") fireEvent.click(view.container.querySelector(".send-btn-group button"));
    else fireEvent.keyDown(box(), { key: "Enter" });
  };
  const succeed = async i => act(async () => {
    const { payload, ack } = sent[i];
    ack({ success: true, message: {
      message_id: "stored", channel_url: payload.channelUrl, message: payload.message,
      parent_message_id: payload.parentMessageId, data: payload.data, created_at: Date.now(),
    } });
  });
  const refreshMembers = next => {
    members = next;
    view.rerender(draw("first"));
  };
  const remoteTyping = active => {
    const { action } = messenger.updateTypingLocation.mock.calls.at(-1)[0];
    typingLocations = active ? { anna: action.locationHash } : {};
    view.rerender(draw("first"));
  };
  const echoPage = (id = "stored") => {
    page.states.commentGroupId = "first";
    const [key, value] = Object.entries(link || { text: 1 })[0];
    page.pageComments = { [key]: { [value]: controller._normalizeMessage({
      channel_url: "first", message_id: id, message: sent[0]?.payload.message ?? "Existing thread",
      custom_type: "lehites", data: sent[0]?.payload.data ?? JSON.stringify({ links: link }), created_at: Date.now(),
      user: { user_id: "reader", nickname: "Reader" },
    }) } };
    view.rerender(draw("first"));
  };
  return { sent, socket, box, submit, succeed, echoPage, refreshMembers, remoteTyping, change: (...args) => view.rerender(draw(...args)) };
}

describe.each(["root", "reply", "page"])("%s composer", kind => {
  it("restores a timed out draft, ignores late success and reuses only the unchanged key", async () => {
    const { sent, box, submit, succeed } = mount(kind);
    const text = "Alma 32 @Anna";
    submit(text);
    submit();
    expect(sent).toHaveLength(1);
    expect(box()).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(box()).toBeEnabled();
    expect(box()).toHaveValue(text);
    expect(screen.getByRole("alert")).toHaveTextContent(/retry/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await succeed(0);
    expect(box()).toBeDisabled();
    expect(box()).toHaveValue(text);
    expect(sent[1].payload).toEqual(sent[0].payload);
    expect(sent[1].payload.clientMessageId).toBeTruthy();
    expect(JSON.parse(sent[1].payload.data).mentionedUserIds).toEqual(["anna"]);
    if (kind === "page") expect(sent[1].payload).toMatchObject({ customType: "lehites", link: { type: "text", target: 1 } });
    if (kind === "reply") expect(sent[1].payload.parentMessageId).toBe("42");
    if (kind === "reply") {
      const payload = sent[1].payload;
      const event = new CustomEvent("addMessageToThread42");
      event.message = {
        messageId: "stored", channelUrl: "first", parentMessageId: "42", data: payload.data,
        message: payload.message, mentionedUsers: [], createdAt: Date.now(), threadInfo: null,
      };
      fireEvent(window, event);
    }
    await succeed(1);
    if (kind === "reply") expect(document.querySelectorAll(".thread .messageContainer")).toHaveLength(2);
    expect(box()).toHaveValue("");
    expect(box()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    submit(text);
    expect(sent[2].payload.clientMessageId).not.toBe(sent[1].payload.clientMessageId);
  });

  it("replays the exact wire body after a rename and membership refresh", async () => {
    const { sent, submit, refreshMembers, succeed } = mount(kind);
    const text = "Hello @Anna and @Sam";
    submit(text);
    const original = JSON.stringify(sent[0].payload);
    expect(JSON.parse(sent[0].payload.data).mentionedUserIds).toEqual(["anna"]);
    await act(() => vi.advanceTimersByTimeAsync(10000));
    refreshMembers([{ user_id: "sam", nickname: "Sam" }, { user_id: "anna", nickname: "Anne" }]);
    submit();
    expect(JSON.stringify(sent[1].payload)).toBe(original);
    await succeed(1);
    submit(text);
    expect(JSON.parse(sent[2].payload.data).mentionedUserIds).toEqual(["sam"]);
    expect(sent[2].payload.clientMessageId).not.toBe(sent[0].payload.clientMessageId);
  });

  it("allows correction after offline and muted attempts", async () => {
    const { socket, sent, box, submit } = mount(kind);
    socket.connected = false;
    await act(async () => submit("Draft"));
    expect(sent).toHaveLength(0);
    expect(box()).toBeEnabled();
    expect(box()).toHaveValue("Draft");
    socket.connected = true;
    submit();
    await act(async () => sent[0].ack({ success: false, error: "muted" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/muted/i);
    expect(box()).toHaveValue("Draft");
    expect(box()).toBeEnabled();
    submit("Changed");
    expect(sent[1].payload.clientMessageId).not.toBe(sent[0].payload.clientMessageId);
    expect(box()).toHaveAttribute("maxlength", "2000");
  });

  it("discards private drafts and ignores acknowledgements after a scope change", async () => {
    const { box, submit, change, succeed } = mount(kind);
    submit("private");
    change("second");
    expect(box()).toBeEnabled();
    expect(box()).toHaveValue("");
    submit("new draft");
    await succeed(0);
    expect(box()).toHaveValue("new draft");
    expect(box()).toBeDisabled();
    change("second", "other");
    expect(box()).toHaveValue("");
    if (kind !== "root") {
      submit("different passage or parent");
      change("second", "other", "43", 2);
      expect(box()).toHaveValue("");
    }
    await act(async () => {});
  });
});

it("preserves a highlighted verse with no typed text through rejection and retry", async () => {
  const { sent, succeed } = mount("page", ["First verse"]);
  fireEvent.click(document.querySelector(".highlightButtons .send"));
  await act(async () => sent[0].ack({ success: false, error: "muted" }));
  expect(screen.getByText(/First verse/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(sent[1].payload).toEqual(sent[0].payload);
  expect(sent[1].payload).toMatchObject({
    message: "•", customType: "lehites", link: { type: "text", target: 1 }, highlights: ["First verse"],
  });
  await succeed(1);
});

it("keeps the original verse root on retry when its broadcast arrives before the ack", async () => {
  const { box, submit, sent, succeed, echoPage } = mount("page");
  submit("First note");
  echoPage();
  await act(() => vi.advanceTimersByTimeAsync(10000));
  expect(box()).toHaveValue("First note");
  submit();
  expect(sent[1].payload).toEqual(sent[0].payload);
  await succeed(1);
  submit("Another note");
  expect(sent[2].payload.parentMessageId).toBe("stored");
});

it("retries the actual verse textarea while another reader starts and stops typing", async () => {
  const { sent, submit, remoteTyping, succeed, box } = mount("page");
  const input = box();
  submit("@Anna listen");
  fireEvent.blur(input);
  await act(() => vi.advanceTimersByTimeAsync(10000));
  remoteTyping(true);
  expect(screen.getAllByRole("textbox")).toHaveLength(2);
  expect(JSON.parse(sent[0].payload.data).mentionedUserIds).toEqual(["anna"]);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(sent).toHaveLength(2);
  expect(sent[1].payload).toEqual(sent[0].payload);
  await act(async () => sent[1].ack({ success: false, error: "muted" }));
  remoteTyping(false);
  expect(box()).toBe(input);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(sent[2].payload).toEqual(sent[0].payload);
  await succeed(2);
  expect(input).toHaveValue("");
});

describe.each([{ img: "7" }, { fax: "1.en" }])("highlight %o", link => {
  it.each(["comment", "highlight"])("retains a timed-out %s across the other action on an existing thread", async first => {
    const { box, sent, succeed, echoPage, submit } = mount("page", undefined, link);
    echoPage("parent");
    fireEvent.change(box(), { target: { value: "Read @Anna" } });
    const highlight = () => fireEvent.click(document.querySelector(".study > button"));
    const [initial, other] = first === "comment" ? [submit, highlight] : [highlight, submit];
    initial();
    const original = JSON.stringify(sent[0].payload);
    expect(sent[0].payload.parentMessageId).toBe("parent");
    await act(() => vi.advanceTimersByTimeAsync(10000));
    other();
    expect(sent[1].payload.parentMessageId).toBe("parent");
    expect(sent[1].payload.clientMessageId).not.toBe(sent[0].payload.clientMessageId);
    await succeed(1);
    expect(box()).toHaveValue(first === "comment" ? "Read @Anna" : "");
    expect(screen.getByRole("alert")).toBeVisible();
    if (first === "comment") submit();
    else fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(JSON.stringify(sent[2].payload)).toBe(original);
    await succeed(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves an unrelated draft intact on immediate success", async () => {
    const { box, succeed, sent } = mount("page", undefined, link);
    fireEvent.change(box(), { target: { value: "Unsent @Anna" } });
    fireEvent.click(document.querySelector(".study > button"));
    await succeed(0);
    expect(box()).toHaveValue("Unsent @Anna");
    expect(JSON.parse(sent[0].payload.data).mentionedUserIds).toBeUndefined();
  });

  it("retries only the highlight even after the broadcast creates a thread", async () => {
    const { box, sent, succeed, echoPage, submit } = mount("page", undefined, link);
    fireEvent.change(box(), { target: { value: "Unsent @Anna" } });
    fireEvent.click(document.querySelector(".study > button"));
    const original = JSON.stringify(sent[0].payload);
    expect(sent[0].payload.message).toBe("•");
    expect(JSON.parse(sent[0].payload.data).mentionedUserIds).toBeUndefined();
    echoPage();
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(box()).toHaveValue("Unsent @Anna");
    fireEvent.change(box(), { target: { value: "Revised @Anna" } });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(JSON.stringify(sent[1].payload)).toBe(original);
    await succeed(1);
    expect(box()).toHaveValue("Revised @Anna");
    submit();
    expect(sent[2].payload).toMatchObject({ message: "Revised @Anna", parentMessageId: "stored" });
    expect(JSON.parse(sent[2].payload.data).mentionedUserIds).toEqual(["anna"]);
    echoPage("another-parent");
    expect(box()).toHaveValue("");
  });
});
