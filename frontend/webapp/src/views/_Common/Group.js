

import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";
import { isMobile } from "src/models/Utils";
import Home from "../Home/Community";
import MobileStudy from "./Study/Mobile/MobileStudy";
import { useAppController } from "src/contexts/AppControllerContext";
import { useMessenger } from "src/contexts/MessengerContext";


export default function Group() {
  const appController = useAppController();
  const messenger = useMessenger();
  const { channelId, messageId } = useLegacyParams();
  const location = useLocation();
  const study = appController.states.studyGroup;
  const target = study.groupList.find(group => group.url === channelId && group.myMemberState === "joined");
  const active = target && study.activeGroup?.url === channelId;
  const pending = study.pendingGroupUrls?.includes(channelId);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    if (!target) return;
    appController.functions.setActiveStudyGroup(target);
    if (isMobile()) appController.functions.setMobileChat(true);
    else appController.functions.openDrawer(true);
  }, [target?.url, location.key]);

  useEffect(() => {
    setFailed(false);
    if (!active || pending || !messageId || messageId === "leaderboard") return;
    let current = true;
    async function select() {
      try {
        let message = await messenger.sb.message.getMessage({ messageId });
        if (message?.channelUrl !== channelId || !current) return;
        if (message.parentMessageId) {
          message = await messenger.sb.message.getMessage({ messageId: message.parentMessageId });
        }
        if (!current || message?.channelUrl !== channelId || message.parentMessageId) return;
        if (isMobile()) {
          appController.functions.setPopUp({
            type: `group/${channelId}`, ids: [messageId], popUpData: message,
            underSlug: `group/${channelId}`,
          });
        } else appController.functions.setParentMessage(message);
      } catch {
        if (current) setFailed(true);
      }
    }
    select();
    return () => { current = false; };
  }, [channelId, messageId, active, pending, attempt]);

  useEffect(() => () => {
    appController.functions.setParentMessage(false);
  }, [channelId, messageId]);

  return <>
    {failed && <button onClick={() => retry(n => n + 1)}>Retry loading thread</button>}
    {isMobile() ? <MobileStudy /> : <Home />}
  </>;
}
