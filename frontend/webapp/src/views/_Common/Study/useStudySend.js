import { useLayoutEffect, useRef, useState } from "react";
import { useAppController } from "src/contexts/AppControllerContext";
import { uuid4 } from "src/models/MessengerController";
import { getUsersFromTextInput, MAX_MESSAGE_LENGTH } from "src/models/Utils";

export function useStudySend(channel, parentMessageId, pageSlug) {
  const appController = useAppController();
  const { user } = appController.states;
  const inputScope = JSON.stringify([user.social?.user_id, user.user, channel?.url, pageSlug]);
  const scope = JSON.stringify([inputScope, parentMessageId]);
  const attempts = useRef(new Map());
  const active = useRef(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(null);

  useLayoutEffect(() => {
    setPending(false);
    setFailure(null);
    return () => {
      active.current = null;
      attempts.current.clear();
    };
  }, [scope]);

  const send = async (params, action = "comment") => {
    if (active.current || !params.message?.trim()) return null;
    const body = { ...params, message: params.message.slice(0, MAX_MESSAGE_LENGTH) };
    const content = JSON.stringify(body);
    const previous = attempts.current.get(action);
    let payload = previous?.content === content ? previous.payload : null;
    if (!payload) {
      payload = { ...body, clientMessageId: params.clientMessageId ?? uuid4() };
      if (action === "comment" && !payload.mentionedUserIds) {
        payload.mentionedUserIds = getUsersFromTextInput(appController, body.message);
      }
    }
    const attempt = { content, payload };
    active.current = attempt;
    setPending(true);
    setFailure(null);
    try {
      const message = await channel.sendUserMessage(payload);
      if (active.current !== attempt) return null;
      attempts.current.delete(action);
      setFailure(attempts.current.values().next().value?.failure);
      active.current = null;
      setPending(false);
      return message;
    } catch (error) {
      if (active.current === attempt) {
        attempt.failure = {
          message: error.message || "Message failed",
          highlight: action === "highlight" ? body : null,
        };
        attempts.current.set(action, attempt);
        setFailure(attempt.failure);
        active.current = null;
        setPending(false);
      }
      return null;
    }
  };

  return { send, pending, error: failure?.message, failedHighlight: failure?.highlight, scope, inputScope };
}

export function SendError({ error, retry }) {
  return error && <div role="alert">{error} <button type="button" onClick={retry}>Retry</button></div>;
}
