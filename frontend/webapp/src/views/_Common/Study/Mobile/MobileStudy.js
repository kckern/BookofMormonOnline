import { useEffect, useState } from "react";
import { RequestManagement } from "../StudyGroupAdmin";
import labelOr from "src/views/Home/tiles/_ds/labelOr";
import { StudyGroupList } from "../StudyGroupSelect";
import { StudyGroupChatPanel } from "../StudyHall";
import "./MobileStudy.css";
import back from "./back.svg";

import groupicon from "src/views/User/svg/group.svg";
import { history } from "src/models/routeHistory";
import { useLegacyParams } from "src/models/routeParams";
import { useAppController } from "src/contexts/AppControllerContext";
export default function MobileStudy() {
    const appController = useAppController();
    const params = useLegacyParams();
    const study = appController.states.studyGroup;

    useEffect(() => {
        const group = study.activeGroup;
        if (!group?.url || !study.isMobileChat) return;
        if (!params.channelId) history.push(`/group/${group.url}`);
        if (params.messageId === "leaderboard" && params.channelId === group.url) {
            appController.functions.setPopUp({
                type: `group/${group.url}`,
                underSlug: `group/${group.url}`,
                ids: ["leaderboard"],
                popUpData: group,
            });
        }
    }, [study.isMobileChat, study.activeGroup?.url, params.channelId, params.messageId]);

    const [requestGroup, setRequestGroup] = useState(null);
    const group = appController.states.studyGroup.activeGroup;
    const canManage = group?.myRole === "operator" && group.customType === "public";
    const showRequests = canManage && requestGroup === group.url;
    const setPanel = () => { }
    const contents = appController.states.studyGroup.isMobileChat ?
        <><MobileChatHeader
              canManage={canManage}
              expanded={showRequests}
              toggle={() => setRequestGroup(showRequests ? null : group.url)}
              close={() => setRequestGroup(null)}
            />
            {showRequests ? (
              <section id="mobile-requests" className="mobileRequests" aria-live="polite">
                <RequestManagement key={group.url} empty={labelOr("no_requests", "No pending requests")} />
              </section>
            ) : <StudyGroupChatPanel
                channel={appController.states.studyGroup.activeGroup}
                setPanel={setPanel}
            />}</> : <StudyGroupList />

    if (!appController?.states?.studyGroup?.activeGroup) return null;
    return <div className="content mobilestudy"
        style={appController.states.studyGroup.pendingGroupUrls?.includes(group.url) ? { display: "none" } : undefined}>
        {contents}
    </div>
}


function MobileChatHeader({ canManage, expanded, toggle, close }) {
    const appController = useAppController();
    const group = appController.states.studyGroup.activeGroup;
    const count = group?.memberCount || 0;

    const openLeaderBoard = () => {
        appController.functions.setPopUp({
            type: `group/${group.url}`,
            underSlug: `group/${group.url}`,
            ids: ["leaderboard"],
            popUpData: group,
        });
    }


    return <div className="MobileChatHeader">
        <div className="MobileChatHeaderBack"
            onClick={() => {

                close();
                appController.functions.setMobileChat(false)
            }
            }
        ><img src={back} /></div>
        <div className="MobileChatHeaderTitle">
            <img src={appController.states.studyGroup.activeGroup.coverUrl} />
            <div>{appController.states.studyGroup.activeGroup.name}</div>
        </div>
        {canManage && (
          <button type="button" className="requestToggle" aria-expanded={expanded}
            aria-controls={expanded ? "mobile-requests" : undefined} onClick={toggle}>
            {expanded ? labelOr("discussion", "Discussion") : labelOr("membership_requests", "Requests")}
          </button>
        )}
        <div className="MobileChatHeaderMembers" onClick={openLeaderBoard} >
            <img src={groupicon} />
            {count}
        </div>
    </div>
}
