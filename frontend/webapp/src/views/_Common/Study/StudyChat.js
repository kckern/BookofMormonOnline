import { useStudySend, SendError } from "./useStudySend";
import { randomHex } from "src/models/randomHex";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { applyReplyChanges, mergeStudyPage, newestFirst } from "src/models/studyHistory";
import {
  ImageInFeed,
  SectionInFeed,
  FaxInFeed,
  CommentaryInFeed,
} from "src/views/_Common/Study/StudyInFeed";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { analytics, GOALS } from "../../../models/analytics/index.js";
import {
  breakCache,
  isMobile,
  label,
  testJSON,
  timeAgoString,
  MAX_MESSAGE_LENGTH,
} from "src/models/Utils";
import { LikeButton, CommentInput } from "./Study.js";
import ReactTooltip from "react-tooltip";
import { TextInFeed } from "./StudyInFeed.js";
import ReactQuill from "react-quill-new";
import "react-quill-new/dist/quill.snow.css";
import sendicon from "src/views/_Common/Study/svg/send.svg";
import typing from "src/views/_Common/Study/svg/typing.svg";
import TagList from "./TagList.js";
import { getUsersFromTextInput } from "src/models/Utils";
import { formatText, ParseMessage } from "src/models/messageRendering";

import {
  Button,
  ButtonGroup,
  Dropdown,
  DropdownItem,
  DropdownToggle,
  DropdownMenu,
} from "reactstrap";


import Loader from "../Loader/index.js";
import { useAppController } from "src/contexts/AppControllerContext";
import { useMessenger } from "src/contexts/MessengerContext";

const modules = {
  toolbar: [
    [{ header: [1, 2, 3, 4, 5, 6, false] }],
    ["bold", "italic", "underline", "strike", "blockquote"],
    [
      { list: "ordered" },
      { list: "bullet" },
      { indent: "-1" },
      { indent: "+1" },
    ],
    ["link", "image"],
    ["clean"],
  ],
};

const formats = [
  "header",
  "bold",
  "italic",
  "underline",
  "strike",
  "blockquote",
  "list",
  "bullet",
  "indent",
  "link",
  "image",
];

export function StudyGroupChatInput({ channel }) {
  const appController = useAppController();
  const [showTagList, setShowTagList] = useState(false);
  const [editorBounds, setEditorBounds] = useState(null);
  const inputRef = useRef(null);

  const { send, pending, error, scope } = useStudySend(channel);
  const sendMessage = async () => {
    const textbox = inputRef.current;
    const formatted = appController.states.editor.value;
    const text = formatted || textbox.value;
    const message = await send({
      message: text,
      customType: formatted ? "formatted_comment" : "comment",
    });
    if (!message) return;
    channel.endTyping();
    analytics.goal(GOALS.COMMENT);
    textbox.value = "";
    auto_grow(textbox);
    const chat = textbox.closest(".StudyGroupChatPanel")?.querySelector(".StudyGroupChat");
    if (chat) chat.scrollTop = 0;
    const event = new CustomEvent("addMessage");
    event.message = message;
    window.dispatchEvent(event);
    if (formatted) appController.functions.openEditor({ isOpen: false, value: "" });
    textbox.focus();
  };

  const [isOpen, setOpen] = useState(false);

  const [timeoutIds, setTimeoutIds] = useState([]);
  const [, setTyping] = useState(false);
  const typingIndicator = () => {
    channel.startTyping();
    setTyping(true);
    timeoutIds.map((id) => clearTimeout(id));
    let newId = setTimeout(() => {
      channel.endTyping();
      setTimeoutIds([]);
      setTyping(false);
    }, 5000);
    setTimeoutIds((prevIds) => [newId, ...prevIds]);
  };
  const auto_grow = (element) => {
    if (element.scrollHeight < 40) return false;
    element.style.height = `8px`;
    element.style.height = `calc(${element.scrollHeight}px + 8px)`;
    const input = element.closest(".StudyGroupChatInput");
    const chat = input?.closest(".StudyGroupChatPanel")?.querySelector(".StudyGroupChat");
    if (!chat) return;
    chat.style.height = `calc(100% - ${element.scrollHeight}px - 2.7rem)`;
    input.style.height = `calc(${element.scrollHeight}px + 2.7rem)`;
  };
  return (
    <div className={"StudyGroupChatInput"}>
      <SendError error={error} retry={sendMessage} />
      <div className="topRow">
        <textarea
          key={scope}
          disabled={pending || appController.states.editor.isEditorOpen}
          autoFocus={!isMobile()}
          type="text"
          id="inputGroupChat"
          ref={inputRef}
          maxLength={MAX_MESSAGE_LENGTH}
          aria-label={label("say_something")}
          placeholder={label("say_something")}
          onKeyPress={(e) => {
            // TagList owns nav keys (Arrow/Enter/Tab/Esc) while open via a
            // capture-phase listener; let other keys through to filter.
            if (e.key === "@") {
              setShowTagList(true);
            }
            auto_grow(e.target);
            typingIndicator();

            if (!showTagList && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              setTyping(false);
              sendMessage(e.target);
            }
          }}
          onClick={(e) => {
            showTagList && setShowTagList(false);
          }}
        />
        {!appController.states.editor.isEditorOpen && showTagList && (
          <TagList
            setShowTagList={setShowTagList}
            inputRef={inputRef}
          />
        )}
        <Dropdown
          className="noselect"
          isOpen={isOpen}
          toggle={() => setOpen(!isOpen)}
        >
          <ButtonGroup className="send-btn-group">
            <Button
              disabled={pending}
              onClick={sendMessage}
              aria-label={
                label("action_send") === "action_send"
                  ? "Send"
                  : label("action_send")
              }
            >
              <img src={sendicon} alt="" />
            </Button>
            <DropdownToggle disabled={pending} caret className="carret" />
          </ButtonGroup>
          <DropdownMenu right>
            <DropdownItem
              onClick={() => {
                if (!appController.states.editor.isEditorOpen) {
                  if (
                    document.querySelector(".ql-editor").innerHTML ===
                    "<p><br></p>"
                  )
                    document.querySelector(".ql-editor").innerHTML = " ";

                  return appController.functions.openEditor({
                    isOpen: true,
                    value: document
                      .querySelector("#inputGroupChat")
                      .value.trim(),
                  });
                }
              }}
            >
              {label("advanced_editor")}
            </DropdownItem>
          </DropdownMenu>
        </Dropdown>
      </div>
      <div
        className={`div-editor ${
          appController.states.editor.isEditorOpen ? "maxi" : "mini"
        }`}
      >
        <ReactQuill
          readOnly={pending}
          placeholder=""
          value={appController.states.editor.value || ""}
          onKeyPress={(e) => {
            if (e.key === "@") {
              if (appController.states.editor.value) {
                setShowTagList(true);
              } else {
                setTimeout(() => {
                  setShowTagList(true);
                }, []);
              }
            }
          }}
          onChange={(content) => {
            if (appController.states.editor.isEditorOpen) {
              appController.functions.openEditor({
                isOpen: true,
                value: content,
              });
            }
          }}
          onChangeSelection={(range, source, editor) => {
            if (range?.index) {
              setEditorBounds(editor.getBounds(range.index, range.length));
            }
          }}
          theme="snow"
          modules={modules}
          formats={formats}
          className="chatSurface"
        />
        {appController.states.editor.isEditorOpen && showTagList && (
          <TagList
            setShowTagList={setShowTagList}
            editorBounds={editorBounds}
            isEditor={true}
          />
        )}
        <div className="advancedButtons">
          <Button
            disabled={pending}
            className="advancedExit"
            onClick={() => {
              let text = document.querySelector(".ql-editor").innerText.trim();
              inputRef.current.value = text;
              return appController.functions.openEditor({
                isOpen: false,
                value: "",
              });
            }}
          >
            <div>{label("Cancel")} ×</div>
          </Button>
          <Button disabled={pending} className="advancedSend" onClick={sendMessage}>
            <div>{label("send")}</div> <img src={sendicon} alt="" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function prepareQuery(messages) {
  //Preload Content, etc
  //Loop, get all data, return query
  let query = {};
  let slug = null;
  for (let i in messages) {
    let message = messages[i];
    let key,
      val = null;
    if (message.link) {
      key = message.link.key;
      val = message.link.val;
    } else {
      if (!testJSON(message.data)) continue;
      let data = JSON.parse(message.data);
      if (data.links === undefined) continue;
      key = Object.keys(data.links).shift();
      val = data.links[key];
    }

    let baseUrl = (message.customType && message.customType + "/") || "";

    switch (key) {
      case "fax":
        if (!query.textInFeed) query.textInFeed = [];
        if (!val || typeof val !== "string") break;
        slug = baseUrl + val.replace(/\..+/, "");
        if (query.textInFeed.indexOf(slug) < 0) query.textInFeed.push(slug);
        break;
      case "text":
        if (!query.textInFeed) query.textInFeed = [];
        if (!val) break;
        slug = baseUrl + val;
        if (query.textInFeed.indexOf(slug) < 0) query.textInFeed.push(slug);
        break;
      case "img":
        if (!query.imageInFeed) query.imageInFeed = [];
        if (!val) break;
        if (query.imageInFeed.indexOf(val) < 0)
          query.imageInFeed.push(String(val));
        break;
      case "com":
        if (!query.commentaryInFeed) query.commentaryInFeed = [];
        if (!val) break;
        if (query.commentaryInFeed.indexOf(val) < 0)
          query.commentaryInFeed.push(String(val));
        break;
      case "section":
        if (!query.sectionInFeed) query.sectionInFeed = [];
        if (!val) break;
        if (query.sectionInFeed.indexOf(val) < 0) query.sectionInFeed.push(val);
        break;
      default:
        break;
    }
  }

  //do some grouping by speaker, threads, etc.
  return query;
}

function useStudyHistory(channel, parentMessageId = null, onParent) {
  const channelUrl = channel.url;
  const messenger = useMessenger();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(null);
  const [more, setMore] = useState(false);
  const older = useRef(null);

  useLayoutEffect(() => {
    let generation = 0;
    let rows = [];
    let cursor;
    let replyChanges = new Map();
    const observedRoots = new Set();
    let busy = false;
    let changes = new Map();
    const id = row => String(row.messageId);
    const merge = (current, incoming) => mergeStudyPage(channelUrl, parentMessageId, current, incoming);
    const replyAdded = ({ message }) => {
      if (message?.channelUrl !== channelUrl || !message.parentMessageId) return;
      if (busy) replyChanges.set(id(message), message);
      const change = new Map([[id(message), message]]);
      const next = rows.map(root => applyReplyChanges(root, change));
      if (next.some((row, index) => row !== rows[index])) show(next);
    };
    const show = next => {
      if (!parentMessageId) {
        const active = new Set(next.map(id));
        for (const root of observedRoots) {
          if (active.has(root)) continue;
          window.removeEventListener("addMessageToThread" + root, replyAdded);
          observedRoots.delete(root);
        }
        for (const root of active) {
          if (observedRoots.has(root)) continue;
          observedRoots.add(root);
          window.addEventListener("addMessageToThread" + root, replyAdded);
        }
      }
      rows = next;
      setMessages(rows);
    };
    const matchesParent = row => parentMessageId && row?.channelUrl === channelUrl &&
      id(row) === String(parentMessageId);
    const updateParent = ({ message }) => {
      if (!matchesParent(message)) return;
      if (busy) changes.set(id(message), message);
      onParent(message);
    };
    const receive = ({ message, type }) => {
      if (message?.channelUrl !== channelUrl ||
          String(message.parentMessageId || "") !== String(parentMessageId || "")) return;
      if (type.startsWith("update")) {
        const current = rows.find(row => id(row) === id(message));
        if (!current) {
          if (busy) changes.set(id(message), message);
          return;
        }
        if (!parentMessageId) message = { ...message, threadInfo: current.threadInfo };
      }
      if (busy) changes.set(id(message), message);
      show(merge(rows, [message]));
    };
    const remove = ({ detail, message }) => {
      const deleted = message || detail;
      if (deleted?.channelUrl !== channelUrl) return;
      if (matchesParent(deleted)) {
        generation++;
        onParent(false);
        return;
      }
      if (busy) changes.set(id(deleted), null);
      if (busy) replyChanges.set(id(deleted), null);
      const change = new Map([[id(deleted), null]]);
      show(rows.filter(row => id(row) !== id(deleted)).map(row => applyReplyChanges(row, change)));
    };
    const disconnect = () => {
      generation++;
      busy = false;
    };

    async function load(mode, beforeMerge) {
      if (busy) return;
      busy = true;
      const request = ++generation;
      changes = new Map();
      replyChanges = new Map();
      setLoading(true);
      setRetry(null);
      let fetchingParent = parentMessageId && mode === "recover";
      try {
        let incoming = [];
        const replace = !!parentMessageId || mode === "recover";
        if (parentMessageId) {
          if (fetchingParent) {
            const parent = await messenger.sb.message.getMessage({ messageId: parentMessageId });
            if (request !== generation) return;
            if (!changes.has(String(parentMessageId))) {
              if (!matchesParent(parent) || parent.parentMessageId) {
                onParent(false);
                return;
              }
              onParent(parent);
            }
            fetchingParent = false;
          }
          const result = await messenger.loadThreadedMessages({ messageId: parentMessageId }, { rejectErrors: true });
          if (request !== generation) return;
          incoming = result.threadedMessages;
        } else {
          const boundary = mode === "recover" ? rows.at(-1) : null;
          let before = mode === "older" ? cursor : undefined;
          while (true) {
            const page = await messenger.loadStudyPage(channelUrl, before);
            if (request !== generation) return;
            incoming.push(...page);
            const last = page.at(-1);
            if (!boundary || page.length < 30 || newestFirst(last, boundary) >= 0) {
              cursor = last ? id(last) : undefined;
              setMore(page.length === 30);
              break;
            }
            if (before === id(last)) throw new Error("History cursor did not advance");
            before = id(last);
          }
        }
        const fetched = incoming.map(row => {
          if (!changes.has(id(row))) return row;
          const changed = changes.get(id(row));
          return parentMessageId || !changed ? changed : { ...changed, threadInfo: row.threadInfo };
        }).filter(Boolean);
        const live = rows.filter(row => changes.has(id(row)));
        beforeMerge?.();
        const next = merge(replace ? live : rows, fetched);
        show(replyChanges.size ? next.map(row => applyReplyChanges(row, replyChanges)) : next);
        if (mode === "recover") messenger.reportStudy?.("recovered");
      } catch {
        if (request === generation) {
          messenger.reportStudy?.("history_error");
          setRetry({ run: () => load(mode, beforeMerge), label: fetchingParent ? "Retry loading thread" : "Retry loading replies" });
        }
      } finally {
        if (request === generation) {
          busy = false;
          setLoading(false);
        }
      }
    }

    const events = {
      messengerDisconnected: disconnect,
      messengerReconnected: () => { disconnect(); load("recover"); },
      messengerMessageDeleted: remove,
      ...(parentMessageId ? {
        updateMessage: updateParent,
        deleteChatMessage: remove,
        ["addMessageToThread" + parentMessageId]: receive,
        ["updateMessageInThread" + parentMessageId]: receive,
        addMessageToThread: receive,
        updateMessageToThread: receive,
        deleteThreadChatMessage: remove,
      } : {
        fireMessage: replyAdded,
        deleteThreadChatMessage: remove,
        addMessage: receive,
        updateMessage: receive,
        deleteChatMessage: remove,
      }),
    };
    for (const [name, handler] of Object.entries(events)) window.addEventListener(name, handler);
    older.current = beforeMerge => load("older", beforeMerge);
    const verifyOnMount = parentMessageId && isMobile() && ["private", "solo"].includes(channel.customType);
    load(verifyOnMount ? "recover" : "initial");
    return () => {
      generation++;
      older.current = null;
      for (const root of observedRoots) window.removeEventListener("addMessageToThread" + root, replyAdded);
      for (const [name, handler] of Object.entries(events)) window.removeEventListener(name, handler);
    };
  }, [messenger, channelUrl, parentMessageId]);

  return { messages, loading, retry, more, older };
}

export function StudyGroupChat({
  setThreadMessage,
  linkedContent,
  setPrevLoader,
  channel,
  setPanel,
}) {
  const { messages, loading, retry, more, older } = useStudyHistory(channel);
  const [myLastRead] = useState(channel.myLastRead);
  const chat = useRef(null);
  const oldest = useRef(null);
  const oldestId = messages.at(-1)?.messageId;
  const newestId = messages[0]?.messageId;
  const { studyGroup: study, popUp } = useAppController().states;
  const isDM = channel.customType === "DM";
  const open = isDM || (study.studyModeOn && study.activeGroup?.url === channel.url &&
    !study.pendingGroupUrls?.includes(channel.url) &&
    (isMobile() ? study.isMobileChat && !popUp?.open : study.isDrawerOpen));
  const settledRead = useRef(null);
  const initialScroll = useRef(true);
  const position = useRef(null);

  useLayoutEffect(() => {
    const newest = chat.current.querySelector("[messageid]");
    if (!open || !newestId || !newest) return;
    if (settledRead.current?.url === channel.url && settledRead.current.id === newestId) return;
    let observer;
    let pending;
    let retryTimer;
    let retried = false;
    const markVisible = async () => {
      if (pending || document.visibilityState !== "visible" || !newest.isConnected) return;
      const attempt = {};
      pending = attempt;
      let result;
      try {
        if (isDM) {
          channel.markAsRead();
          result = { success: true };
        } else {
          result = await channel.markAsRead(String(newestId));
        }
      } catch {
        result = { success: false };
      }
      if (pending !== attempt) return;
      pending = null;
      if (result?.success || result?.error === "invalid or stale read cursor") {
        settledRead.current = { url: channel.url, id: newestId };
        stopObserving();
      } else if (!retried) {
        retried = true;
        retryTimer = setTimeout(observe, 1000);
      }
    };
    function stopObserving() {
      clearTimeout(retryTimer);
      observer?.disconnect();
      observer = null;
    }
    function observe() {
      stopObserving();
      if (settledRead.current?.url === channel.url && settledRead.current.id === newestId) return;
      const current = new IntersectionObserver(entries => {
        if (current === observer && entries.at(-1).isIntersecting) markVisible();
      });
      observer = current;
      observer.observe(newest);
    }
    const disconnect = () => {
      pending = null;
      stopObserving();
    };
    const onConnect = () => {
      pending = null;
      retried = false;
      observe();
    };
    observe();
    document.addEventListener("visibilitychange", observe);
    window.addEventListener("messengerDisconnected", disconnect);
    window.addEventListener("messengerConnected", onConnect);
    window.addEventListener("messengerReconnected", onConnect);
    return () => {
      disconnect();
      document.removeEventListener("visibilitychange", observe);
      window.removeEventListener("messengerDisconnected", disconnect);
      window.removeEventListener("messengerConnected", onConnect);
      window.removeEventListener("messengerReconnected", onConnect);
    };
  }, [open, channel.url, isDM, newestId]);

  useEffect(() => {
    setPrevLoader(loading && !!oldestId);
    if (!oldest.current || loading || retry || !more) return;
    const observer = new IntersectionObserver(entries => {
      if (!oldest.current || !entries.some(entry => entry.isIntersecting)) return;
      older.current?.(() => {
        const row = oldest.current;
        if (row) position.current = { row, top: row.getBoundingClientRect().top };
      });
    }, { root: isMobile() ? null : chat.current });
    observer.observe(oldest.current);
    return () => observer.disconnect();
  }, [oldestId, more, loading, retry]);

  useLayoutEffect(() => {
    const saved = position.current;
    if (saved && !loading) {
      position.current = null;
      if (saved.row.isConnected) {
        const offset = () => saved.row.getBoundingClientRect().top - saved.top;
        chat.current.scrollTop += offset();
        const remaining = offset();
        if (remaining) window.scrollBy({ top: remaining, behavior: "instant" });
      }
    }
    if (!oldestId || !initialScroll.current) return;
    initialScroll.current = false;
    if (isMobile()) chat.current.scrollIntoView({ block: "end", behavior: "instant" });
  }, [oldestId, loading]);

  useEffect(() => {
    if (!messages.length) return;
    const query = prepareQuery(messages);
    if (!Object.keys(query).length) return;
    let current = true;
    BoMOnlineAPI(query).then(result => {
      if (!current) return;
      linkedContent.setChatLinkedContent(previous => {
        const next = { ...previous };
        for (const kind in result) next[kind] = { ...previous[kind], ...result[kind] };
        return next;
      });
    });
    return () => { current = false; };
  }, [oldestId, newestId]);

  useEffect(() => {
    if (channel.myMemberState === "invited") channel.acceptInvitation();
  }, []);

  let isSameSender = false;
  let max_i = messages.length - 1;
  return (
    <div className="StudyGroupChat" ref={chat}>
      <TypingIndicators channel={channel} />
      {retry && <button onClick={retry.run}>Retry loading history</button>}
      {loading && !messages.length ? (
        <Loader />
      ) : messages.length === 0 ? (
        <div className="emptyHall">
          <h4>
            {/* label() returns the key itself when the dictionary lacks it —
                fall back to English so a missing translation never shows a raw
                snake_case key. */}
            {label("start_the_conversation") === "start_the_conversation"
              ? "Start the conversation"
              : label("start_the_conversation")}
          </h4>
          <p>
            {label("empty_hall_prompt") === "empty_hall_prompt"
              ? "No messages yet — share a thought, a question, or a verse to get your group going."
              : label("empty_hall_prompt")}
          </p>
        </div>
      ) : (
        messages.map((message, i) => {
          if (message && messages[i + 1] && messages[i + 1]?.sender)
            isSameSender =
              messages[i + 1]?.sender?.userId === message?.sender?.userId;
          if (i === max_i) isSameSender = false;
          let classes = [];
          classes.push(messages.length - 1 === i ? "last" : "");
          if (
            message.createdAt > myLastRead &&
            messages[i + 1]?.createdAt <= myLastRead
          )
            classes.push("unreadMsg");
          return (
            <div
              ref={i === max_i ? oldest : null}
              messageid={message.messageId}
              className={classes.join(" ")}
              key={message.messageId}
            >
              <BaseMessage
                isSameSender={isSameSender}
                key={message.messageId}
                inThread={false}
                id={message.messageId}
                setThreadMessage={setThreadMessage}
                message={message}
                inStudyGroupChat={true}
                chatLinkedContent={linkedContent.chatLinkedContent}
                channel={channel}
                setPanel={setPanel}
              />
            </div>
          );
        })
      )}
    </div>
  );
}

function TypingIndicators({ channel }) {
  const appController = useAppController();
  let groupUrl = channel.url;
  let typerIds = appController.states.studyGroup?.typers?.[groupUrl];
  let lastMessageTime =
    appController.states.studyGroup.activeGroup.lastMessage?.createdAt || 0;
  let timeSince = new Date().getTime() - lastMessageTime;

  if (!typerIds || typerIds?.length === 0 || timeSince < 5000) return null;

  let typers = typerIds.map((id) =>
    appController.states.studyGroup.activeGroup.members.find(
      (member) => member.userId === id,
    ),
  );
  if (typers.length === 0) return null;
  let image = typers.map((user) => (
    <img
      src={user?.plainProfileUrl}
      alt={user?.nickname}
      onError={breakCache}
    />
  ));

  return (
    <div className={"messageContainer"}>
      {image}
      <div className={"messageContent"}>
        <span className="senderName">
          {typers.map((user) => user.nickname).join(", ")}
        </span>
        <div className={`messageBody typing`}>
          <img src={typing} alt="" />
        </div>
      </div>
    </div>
  );

  return null;
}

export function StudyGroupThread({
  setThreadMessage,
  parentMessage,
  linkedContent,
  channel,
  setPanel,
}) {
  const appController = useAppController();
  const inputRef = useRef(null);
  const changeParent = message => {
    if (!message && isMobile()) appController.functions.closePopUp();
    else setThreadMessage(message);
  };
  useEffect(() => {
    inputRef.current?.focus();
  }, [channel.url, parentMessage.messageId]);
  const { send, pending, error, scope } = useStudySend(channel, parentMessage.messageId);
  const sendMessage = async (textbox) => {
    const message = await send({
      message: textbox.value,
      parentMessageId: parentMessage.messageId,
    });
    if (!message) return;
    channel.endTyping();
    analytics.goal(GOALS.COMMENT);
    textbox.value = "";
    textbox.focus();
    const thread = textbox.closest(".thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
    const event = new CustomEvent("addMessageToThread" + message.parentMessageId);
    event.message = message;
    window.dispatchEvent(event);
  };

  const closeThreadMessage = () => {
    changeParent(false);
    const event = new CustomEvent("removeThreadCountListener");
    window.dispatchEvent(event);
  };

  let close = (
    <span className="close" onClick={closeThreadMessage}>
      ✕
    </span>
  );

  const [threadHash] = useState(
    randomHex(16),
  );

  return (
    <div className={"thread"}>
      <h3 className={"threadHeader"}>
        {label("message_thread")} {close}
      </h3>
      <ThreadMessages
        parentMessage={parentMessage}
        setThreadMessage={changeParent}
        chatLinkedContent={linkedContent.chatLinkedContent}
        channel={channel}
        setPanel={setPanel}
      />
      <div className="threadCommentInput">
        <SendError error={error} retry={() => sendMessage(inputRef.current)} />
        <CommentInput
          key={scope}
          pending={pending}
          sendMessage={sendMessage}
          parentMessage={parentMessage}
          threadHash={threadHash}
          channel={channel}
          inputRef={inputRef}
        />
        <img
          src={appController.states.user.social?.profile_url}
          onError={breakCache}
          className={"threadAvatar"}
        />
      </div>
    </div>
  );
}

function ThreadMessages({
  parentMessage,
  setThreadMessage,
  chatLinkedContent,
  channel,
  setPanel,
}) {
  const [highlights, setHighlights] = useState(
    testJSON(parentMessage.data)
      ? JSON.parse(parentMessage.data).highlights
      : [],
  );

  const [messagesCount, setMessageCount] = useState(null);
  if (!parentMessage) {
    //Load from API
    return <Loader />;
  }

  //TODO: Keep count current with realtime updates;
  let messages = (
    <ThreadedMessages
      parentMessage={parentMessage}
      onParent={setThreadMessage}
      setHighlights={setHighlights}
      chatLinkedContent={chatLinkedContent}
      setMessageCount={setMessageCount}
      channel={channel}
      setPanel={setPanel}
    />
  );

  return (
    <div>
      <BaseMessage
        inThread={true}
        isParent={true}
        setThreadMessage={setThreadMessage}
        message={parentMessage}
        highlights={highlights}
        chatLinkedContent={chatLinkedContent}
        messagesCount={messagesCount}
        channel={channel}
        setPanel={setPanel}
      />
      {messages}
    </div>
  );
}

function ThreadedMessages({
  parentMessage,
  onParent,
  chatLinkedContent,
  setHighlights,
  setMessageCount,
  channel,
  setPanel,
}) {
  const { messages, retry } = useStudyHistory(channel, parentMessage.messageId, onParent);
  useEffect(() => setMessageCount(messages.length), [messages.length]);

  return <>
    {retry && <button onClick={retry.run}>{retry.label}</button>}
    {messages.slice().reverse().map((message, i, ordered) => (
      <BaseMessage
        key={message.messageId}
        isSameSender={i > 0 && ordered[i - 1].sender?.userId === message.sender?.userId}
        inThread={true}
        isParent={false}
        message={message}
        chatLinkedContent={chatLinkedContent}
        setHighlights={setHighlights}
        channel={channel}
        setPanel={setPanel}
      />
    ))}
  </>;
}

function BaseMessage({
  message,
  chatLinkedContent,
  isSameSender,
  setThreadMessage,
  isParent,
  inThread,
  highlights,
  setHighlights,
  inStudyGroupChat,
  messagesCount,
  channel,
  setPanel,
}) {
  const appController = useAppController();
  const [isEdit, setIsEdit] = useState(false);
  const inputRef = useRef(null);
  const editGeneration = useRef(0);
  const deleteListener = useRef(null);
  useLayoutEffect(() => () => {
    editGeneration.current++;
    window.removeEventListener("deleteMessage", deleteListener.current);
  }, [channel.url, message.messageId]);
  const [tooltip_id] = useState(randomHex(20));
  const timestamp = timeAgoString(message.createdAt / 1000);
  const replies = message.threadInfo?.replyCount ? message.threadInfo : null;

  if (message.channelUrl !== channel.url) return null;

  if (message.messageType === "admin") return null;
  let isSelf =
    message?.sender?.userId === appController.states.user.social?.user_id;
  let image = (
    <img
      src={message?.sender?.plainProfileUrl}
      alt={message?.sender?.nickname}
      onError={breakCache}
    />
  );

  const handleReply = () => {
    if (isMobile())
      return appController.functions.setPopUp({
        type: `group/${message.channelUrl}`,
        ids: [`${message.messageId}`],
        popUpData: message,
        underSlug: `group/${message.channelUrl}`,
      });

    appController.functions.setSlug(
      "group/" + message.channelUrl + "/" + message.messageId,
    );
    if (typeof setThreadMessage !== "function") return false;
    setThreadMessage(message);
  };

  let replyBubble = (
    <span className="replyBubble" onClick={handleReply}>
      💬{label("action_reply")}
    </span>
  );

  let replyVal = "💬 " + label("action_reply") + " ►";
  if (replies) {
    replyVal = (
      <span data-tip={replies.mostRepliedUsers.map(user => user.nickname).join(", ")} data-for={tooltip_id}>
        {replies.mostRepliedUsers.map((user, index) => (
          <img key={user.userId || index} src={user.plainProfileUrl} alt={user.nickname || user.name || ""} onError={breakCache} />
        ))}
        {replies.replyCount === 1
          ? label("reply_count_singular")
          : label("reply_count_plural", [replies.replyCount])}{" "}
        ►
        <ReactTooltip id={tooltip_id} effect="solid" />
      </span>
    );
  }

  if ((message.data && message.data !== "{}") || inThread || replies) replyBubble = null;

  let likes = (
    <>
      <LikeButton type="chat" message={message} />
      {replyBubble}
    </>
  );

  let repliesLink =
    inThread || replyBubble ? null : (
      <div className="messageResponses" data-reply-count={replies?.replyCount} onClick={handleReply}>
        {replyVal}
      </div>
    );

  const handleCancelEdit = () => {
    editGeneration.current++;
    setIsEdit(false);
  };
  const handleEdit = () => setIsEdit(true);
  const handleDelete = () => {
    let event = new CustomEvent("showDeleteAlert");
    window.dispatchEvent(event);
    deleteListener.current = deleteMessage;
    window.addEventListener("deleteMessage", deleteMessage, false);
  };
  const deleteMessage = async (e) => {
    window.removeEventListener("deleteMessage", deleteMessage, false);
    if (!e.isDelete) return true; // remove listiner if message model is cancled
    try {
      await channel.deleteMessage(message);
      e.hideDeleteMessageAlert();
      let event = null;
      if (inThread) {
        event = !isParent
          ? new CustomEvent("deleteThreadChatMessage")
          : new CustomEvent("deleteChatMessage");
        event.message = message;
        window.dispatchEvent(event);
        return;
      }
      event = new CustomEvent("deleteChatMessage");
      event.message = message;
      window.dispatchEvent(event);
    } catch (error) {
      console.error({ error });
      return false;
    }
  };
  const handleUpdateMessage = async formatted => {
    const textbox = inputRef.current;
    const text = formatted ?? textbox?.value;
    if (text == null || textbox?.disabled) return;
    const generation = ++editGeneration.current;
    const params = { message: text, customType: formatted == null ? "comment" : "formatted_comment" };
    const mentionUsers = getUsersFromTextInput(appController, text);
    if (mentionUsers.length) {
      params.mentionType = "users";
      params.mentionedUserIds = mentionUsers;
    }
    if (textbox) textbox.disabled = true;
    try {
      const updated = await channel.updateUserMessage(message.messageId, params);
      if (generation !== editGeneration.current) return;
      const event = new CustomEvent(inThread && !isParent ? "updateMessageToThread" : "updateMessage");
      event.message = updated;
      window.dispatchEvent(event);
      setIsEdit(false);
    } catch (error) {
      if (generation !== editGeneration.current) return;
      if (textbox) textbox.disabled = false;
      console.error({ error });
    }
  };
  let messageActions = null;
  let counter = 0;
  if (isEdit) {
    messageActions = (
      <span className="edit" onClick={handleCancelEdit}>
        {" "}
        • Cancel
      </span>
    );
  } else {
    if (inThread) {
      counter = isParent
        ? messagesCount
        : message.threadInfo === null
        ? 0
        : message.threadInfo.replyCount;
    } else {
      counter = replies?.replyCount === undefined ? 0 : replies.replyCount;
    }
    let deleteActions =
      counter <= 0 ? (
        <span className="delete" onClick={handleDelete}>
          {" "}
          • {label("action_delete")}
        </span>
      ) : (
        <></>
      );
    messageActions = (
      <>
        {" "}
        {message.data !== "" ? (
          deleteActions
        ) : (
          <>
            {" "}
            <span className="edit" onClick={handleEdit}>
              {" "}
              • {label("action_edit")}
            </span>
            {deleteActions}
          </>
        )}
      </>
    );
  }

  const isBot = !!message?.sender?.metaData?.isBot;

  const botBadge = isBot ? <span className="botBadge">{label("bot")}</span> : null;
  let messageData = {};
  try { messageData = JSON.parse(message?.data || "{}"); } catch (_) { /* optional metadata */ }
  const audienceBadge = messageData.participantRole === "audience" ? (
    <span className="audienceBadge">{label("audience")}</span>
  ) : null;

  return (
    <div
      className={
        "messageContainer" +
        (isSelf ? " self" : "") +
        (isSameSender && !message.data && !inStudyGroupChat ? " same" : "")
      }
    >
      {image}
      <div className={"messageContent"}>
        <span className="senderName">
          {message?.sender?.nickname} {botBadge} {audienceBadge}
        </span>
        <span className="timeStamp">
          {" "}
          •{" "}
          <a
            href={"group/" + channel.url + "/" + message.messageId}
            onClick={(e) => {
              e.preventDefault();
              handleReply();
            }}
          >
            {timestamp}
          </a>
        </span>
        {messageActions}
        <div className={`messageBody ${isEdit ? "edit" : ""}`}>
          <MessageTypes
            key={isEdit ? "editing" : JSON.stringify([message.message, !!message.mentionedUsers?.length])}
            onUpdate={handleUpdateMessage}
            isEdit={isEdit}
            inThread={inThread}
            message={message}
            chatLinkedContent={chatLinkedContent}
            likes={likes}
            highlights={highlights}
            setHighlights={setHighlights}
            setPanel={setPanel}
            inputRef={inputRef}
          />
        </div>
        {repliesLink}
      </div>
      {/* {repliesLink} */}
      {/* </div> */}
    </div>
  );
}

function MessageTypes({
  message,
  onUpdate,
  chatLinkedContent,
  likes,
  highlights,
  setHighlights,
  isEdit,
  setPanel,
  inputRef,
  inThread,
}) {
  if (!testJSON(message.data) || message.parentMessageId)
    return (
      <Message
        onUpdate={onUpdate}
        isEdit={isEdit}
        message={message}
        likes={likes}
        setHighlights={setHighlights}
        setPanel={setPanel}
        inputRef={inputRef}
        inThread={inThread}
      />
    );
  let data = JSON.parse(message.data);
  let key = null;
  if (data.links !== undefined) [key] = Object.keys(data.links);
  switch (key) {
    case "img":
      return (
        <ImageComment
          message={message}
          likes={likes}
          chatLinkedContent={chatLinkedContent}
          setPanel={setPanel}
        />
      );
    case "com":
      return (
        <CommentaryComment
          message={message}
          likes={likes}
          chatLinkedContent={chatLinkedContent}
          highlights={highlights}
          setPanel={setPanel}
        />
      );
    case "fax":
      return (
        <FaxComment
          message={message}
          likes={likes}
          chatLinkedContent={chatLinkedContent}
          setPanel={setPanel}
        />
      );
    case "text":
      return (
        <TextComment
          onUpdate={onUpdate}
          inputRef={inputRef}
          isEdit={isEdit}
          message={message}
          likes={likes}
          chatLinkedContent={chatLinkedContent}
          highlights={highlights}
          setPanel={setPanel}
        />
      );
    case "section":
      return (
        <SectionComment
          onUpdate={onUpdate}
          inputRef={inputRef}
          isEdit={isEdit}
          message={message}
          likes={likes}
          chatLinkedContent={chatLinkedContent}
          highlights={highlights}
          setPanel={setPanel}
        />
      );
    default:
      return (
        <Message
          onUpdate={onUpdate}
          isEdit={isEdit}
          message={message}
          likes={likes}
          setPanel={setPanel}
          inputRef={inputRef}
          inThread={inThread}
        />
      );
  }
}

function TextComment({
  onUpdate,
  inputRef,
  isEdit,
  message,
  chatLinkedContent,
  likes,
  highlights,
  setPanel,
}) {
  let data = JSON.parse(message.data);

  let activeHighlights =
    highlights && highlights.length > 0 ? highlights : data.highlights;

  let textData =
    chatLinkedContent && chatLinkedContent.textInFeed
      ? chatLinkedContent.textInFeed[message.customType + "/" + data.links.text]
      : false;

  let messageText = formatText(message, setPanel);
  messageText = !/[•]/.test(messageText?.props?.children?.[0]) ? (
    messageText
  ) : (
    <span className={"desc"}>⭐ {data.description}</span>
  );

  const updateMessage = () => onUpdate();

  return !isEdit ? (
    <div>
      {messageText} {likes}
      <TextInFeed
        textData={textData}
        hasStar={true}
        highlights={activeHighlights}
      />
    </div>
  ) : (
    <div className={"StudyGroupChatInput editText"}>
      <div className="topRow">
        <input
          type="text"
          ref={inputRef}
          defaultValue={message.message}
          placeholder="Update your comment"
          autoFocus={!isMobile()}
          onKeyUp={(e) => {
            if (e.key === "Enter" && !e.shiftKey) updateMessage();
          }}
        />
        <button className="btn btn-primary" onClick={updateMessage}>
          ✉️ Update
        </button>
      </div>
    </div>
  );
}

function CommentaryComment({
  message,
  chatLinkedContent,
  likes,
  highlights,
  setPanel,
}) {
  let data = JSON.parse(message.data);

  let activeHighlights =
    highlights && highlights.length > 0 ? highlights : data.highlights;

  let comData =
    chatLinkedContent && chatLinkedContent.commentaryInFeed
      ? chatLinkedContent.commentaryInFeed[data.links.com]
      : false;

  let messageText = formatText(message, setPanel);

  if (message.message === "•" && data.description)
    message.message = <span className={"desc"}>⭐ {data.description}</span>;

  return (
    <div>
      {messageText} {likes}
      <CommentaryInFeed
        comData={comData}
        hasStar={true}
        highlights={activeHighlights}
      />
    </div>
  );
}

function SectionComment({
  onUpdate,
  inputRef,
  message,
  chatLinkedContent,
  likes,
  highlights,
  isEdit,
  setPanel,
}) {

  let data = JSON.parse(message.data);
  let activeHighlights =
    highlights && highlights.length > 0 ? highlights : data.highlights;
  let sectionData =
    chatLinkedContent && chatLinkedContent.sectionInFeed
      ? chatLinkedContent.sectionInFeed[
          message.customType + "/" + data.links.section
        ]
      : false;

  const updateMessage = () => onUpdate();

  let messageText = formatText(message, setPanel);

  if (message.message === "•" && data.description)
    message.message = <span className={"desc"}>⭐ {data.description}</span>;

  return !isEdit ? (
    <div>
      {messageText} {likes}
      <SectionInFeed
        sectionData={sectionData}
        hasStar={true}
        highlights={activeHighlights}
      />
    </div>
  ) : (
    <div className={"StudyGroupChatInput editText"}>
      <div className="topRow">
        <input
          type="text"
          ref={inputRef}
          defaultValue={message.message}
          placeholder="Update your comment"
          autoFocus={!isMobile()}
          onKeyUp={(e) => {
            if (e.key === "Enter" && !e.shiftKey) updateMessage();
          }}
        />
        <button className="btn btn-primary" onClick={updateMessage}>
          ✉️ Update
        </button>
      </div>
    </div>
  );
}

function ImageComment({
  message,
  chatLinkedContent,
  likes,
  setPanel,
}) {
  let data = JSON.parse(message.data);
  let imageData =
    chatLinkedContent && chatLinkedContent.imageInFeed
      ? chatLinkedContent.imageInFeed[data.links.img]
      : false;

  let messageText = formatText(message, setPanel);
  messageText = !/[•]/.test(messageText?.props?.children?.[0]) ? (
    messageText
  ) : (
    <span className={"desc"}>⭐ {data.description}</span>
  );
  return (
    <div>
      {messageText} {likes}
      <ImageInFeed
        imageData={imageData}
        hasStar={true}
      />
    </div>
  );
}

function FaxComment({
  message,
  chatLinkedContent,
  likes,
  setPanel,
}) {
  let data = JSON.parse(message.data);
  if (!data.links.fax || !data.links.fax.match) return null;

  let textNum = data.links.fax.match(/^\d+/)[0];
  let version = data.links.fax.match(/[^.]+$/)[0];

  let textData =
    chatLinkedContent && chatLinkedContent.textInFeed
      ? chatLinkedContent.textInFeed[message.customType + "/" + textNum]
      : false;

  let messageText = formatText(message, setPanel);

  messageText = !/[•]/.test(messageText?.props?.children?.[0]) ? (
    messageText
  ) : (
    <span className={"desc"}>⭐ {data.description}</span>
  );

  return (
    <div>
      {messageText} {likes}
      <FaxInFeed
        textData={textData}
        version={version}
        hasStar={true}
      />
    </div>
  );
}

function Message({
  onUpdate,
  message,
  inThread,
  likes,
  setHighlights,
  isEdit,
  setPanel,
  inputRef,
}) {
  const [editorData, setEditorData] = useState("");
  const [showTagList, setShowTagList] = useState(false);
  const [editorBounds, setEditorBounds] = useState(null);
  useEffect(() => {
    if (isEdit && message.customType === "formatted_comment") setEditorData(message.message);
  }, [isEdit]);

  const handleMouseEnter = () => {
    if (data && data.highlights && data.highlights.length > 0) {
      setHighlights && setHighlights(data.highlights);
      document.querySelector(".thread .highlightInFeed")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
    }
  };

  const handleMouseLeave = () => {
    setHighlights && setHighlights([]);
  };

  const updateMessage = () => onUpdate(message.customType === "formatted_comment" ? editorData : undefined);

  let data = testJSON(message.data) ? JSON.parse(message.data) : {};
  let highlightTags = null;
  if (data && data.highlights) {
    if (data.highlights.length > 0)
      highlightTags = (
        <div className="commentHighlightTags">
          {data.highlights.map((h, i) => (
            <span key={h + i} className="commentHighlightTag">
              “{h}”
            </span>
          ))}
        </div>
      );
  }

  message.message = message.message.replace(/^[•\s]+$/, "");
  let messageText = formatText(message, setPanel);

  if (message.customType === "formatted_comment") {
    if (typeof messageText !== "object") {
      messageText = ParseMessage(messageText);
    }
  }
  return !isEdit ? (
    <div
      className="Message"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {highlightTags}
      {ParseMessage(messageText)} {likes}
    </div>
  ) : message.customType === "formatted_comment" ? (
    <div
      className={`StudyGroupChatInput editText${inThread ? " editThread" : ""}`}
    >
      <ReactQuill
        value={editorData}
        onKeyPress={(e) => {
          if (e.key === "@") {
            setShowTagList(true);
          }
        }}
        onChangeSelection={(range, source, editor) => {
          if (range?.index) {
            setEditorBounds(editor.getBounds(range.index, range.length));
          }
        }}
        onChange={(content) => {
          setEditorData(content);
        }}
        theme="snow"
        modules={modules}
        formats={formats}
        className="chatSurface"
      />
      {showTagList && (
        <TagList
          setShowTagList={setShowTagList}
          editorBounds={editorBounds}
          isEditor={true}
          editorData={editorData}
          setEditorData={setEditorData}
          inThread={inThread}
        />
      )}
      <button className="btn btn-primary" onClick={updateMessage}>
        ✉️ Update
      </button>
    </div>
  ) : (
    <div className={"StudyGroupChatInput editText"}>
      <div className="topRow">
        <input
          type="text"
          className="updateInput"
          defaultValue={message.message}
          placeholder="Update your comment"
          autoFocus={!isMobile()}
          ref={inputRef}
          onKeyPress={(e) => {
            if (e.key === "@") {
              setShowTagList(true);
            }
          }}
          onClick={(e) => {
            showTagList && setShowTagList(false);
          }}
          onKeyUp={(e) => {
            if (!showTagList && e.key === "Enter" && !e.shiftKey)
              updateMessage();
          }}
        />
        {showTagList && (
          <TagList
            setShowTagList={setShowTagList}
            inputRef={inputRef}
          />
        )}
        <button className="btn btn-primary" onClick={updateMessage}>
          ✉️ Update
        </button>
      </div>
    </div>
  );
}
