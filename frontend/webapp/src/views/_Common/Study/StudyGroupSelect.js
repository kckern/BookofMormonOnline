import { randomHex } from "src/models/randomHex";
import { isMessengerNavigationEnabled } from '../../../models/featureFlags';
import React, { Suspense, useEffect, useState } from "react";
import { Form, Input, FormGroup, Label, Card, CardBody, Button, Dropdown, DropdownToggle, DropdownMenu, DropdownItem } from "reactstrap";
import ToggleSwitch from "../ToggleSwitch";
import {
  breakCache,
  channelAtAGlance,
  isMobile,
  label,
  playSound,
  truncate,
} from "src/models/Utils";

import "./StudyGroupSelect.css";
import BoMOnlineAPI, { assetUrl } from "src/models/BoMOnlineAPI";
import PictureWithOverlay from "../../User/PictureWithOverlay";
import group from "./svg/group.svg";
import dnd from "./svg/dnd.svg";
import { toast } from "react-toastify";
import usericon from "src/views/_Common/Study/svg/member.svg";
import groupicon from "src/views/User/svg/group.svg";
import invite from "src/views/User/svg/invite.svg";
import exit from "src/views/User/svg/exit.svg";

import ffwd from "src/views/_Common/Study/svg/ffwd.svg";
import openIcon from "src/views/_Common/Study/svg/open.svg";
import soloIcon from "src/views/_Common/Study/svg/solo.svg";
import privateIcon from "src/views/_Common/Study/svg/private.svg";
import publicIcon from "src/views/_Common/Study/svg/public.svg";
import moment from "moment";
// Lazy: the leave-group confirm renders nothing until shown, and this module
// sits in the header (entry chunk). CommonJS default interop guarded for both
// dev pre-bundling and the Rollup build (ClickUp 14ymvzx7y60).
const SweetAlert = lazyOptional(() => import("react-bootstrap-sweetalert"), (m) => m.default?.default ?? m.default);
import useModalA11y from "../AppModal/useModalA11y";
import lazyOptional from "src/utils/lazyOptional";
import { history } from "src/models/routeHistory";
import { useAppController } from "src/contexts/AppControllerContext";
import { useMessenger } from "src/contexts/MessengerContext";


moment.locale(label("moment_locale"), {
  relativeTime: {
    future: label("moment_future"),
    past: label("moment_past"),
    s: label("moment_s"),
    ss: label("moment_ss"),
    m: label("moment_m"),
    mm: label("moment_mm"),
    h: label("moment_h"),
    hh: label("moment_hh"),
    d: label("moment_d"),
    dd: label("moment_dd"),
    M: label("moment_M"),
    MM: label("moment_MM"),
    y: label("moment_y"),
    yy: label("moment_yy"),
  },
});

const typeIcons = {
  public: publicIcon,
  private: privateIcon,
  solo: soloIcon,
  open: openIcon,
};

// Fire a click-equivalent handler on Enter/Space so div/span "buttons" are
// operable by keyboard. preventDefault on Space stops the page from scrolling.
const activateOnKey = (handler) => (e) => {
  if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
    e.preventDefault();
    handler(e);
  }
};

// label() returns the raw key when a translation is missing, which is useless
// as an accessible name. Fall back to a readable English default in that case.
const a11yLabel = (key, fallback) => {
  const v = label(key);
  return !v || v === key || v.trim() === "" ? fallback : v;
};

function visibleStudyGroups({ groupList, pendingGroupUrls }) {
  return groupList.filter(group => group?.url && !pendingGroupUrls?.includes(group.url));
}

export function StudyGroupSelect() {
  const appController = useAppController();
  const messenger = useMessenger();
  const setGroups = () => {
    // COMMENT BY ME
    // messenger.getStudyGroups().then((list) => {
    //   appController.functions.setStudyGroups(list);
    // });
  };

  useEffect(() => {
    if (!appController.states.studyGroup.activeGroup) {
      // One pending refresh at a time, none after unmount (each dep change used to add another).
      const t = setTimeout(setGroups, 2000);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [
    appController.states.studyGroup.studyModeOn,
    appController.states.studyGroup.activeGroup,
    appController.states.studyGroup.groupList,
  ]);

  // Close the drawer when the group list opens. This MUST run as an effect, not
  // in the render body: openDrawer() dispatches into Main's reducer, and calling
  // it during StudyGroupSelect's render triggers React's "Cannot update a
  // component (`Main`) while rendering `StudyGroupSelect`" warning.
  useEffect(() => {
    if (
      appController.states.studyGroup.isGroupListOpen &&
      appController.states.studyGroup.isDrawerOpen
    )
      appController.functions.openDrawer(false);
  }, [
    appController.states.studyGroup.isGroupListOpen,
    appController.states.studyGroup.isDrawerOpen,
  ]);

  //LOADING SENDBIRD
  if (!messenger)
    return (
      <div
        onClick={setGroups}
        className={"StudyGroupSelect"}
        style={{ backgroundColor: "#666" }}
      >
        <img
          src={appController.states.studyGroup.studyModeOn ? group : dnd}
          className="generic"
          alt=""
        />
      </div>
    );

  //LOADING USER GROUPS
  if (!appController.states.studyGroup.activeGroup) {
    // COMMENT BY ME
    // messenger
    //   .getStudyGroups()
    //   .then((list) => appController.functions.setStudyGroups(list));
    return (
      <>
        <div
          onClick={setGroups}
          className={"StudyGroupSelect"}
          style={{ backgroundColor: "#666" }}
        >
          <img
            src={appController.states.studyGroup.studyModeOn ? group : dnd}
            className="generic"
            alt=""
          />
        </div>
      </>
    );
  }
  //USER HAS NO GROUPS
  if (appController.states.studyGroup.activeGroup === -1) {
    return (
      <>
        {appController.states.studyGroup.isGroupListOpen ? (
          <StudyGroupList />
        ) : null}
        <div
          className={"StudyGroupSelect"}
          role="button"
          tabIndex={0}
          aria-label={label("study_groups")}
          aria-haspopup="true"
          aria-expanded={appController.states.studyGroup.isGroupListOpen}
          onClick={() => {
            appController.functions.openGroupList(
              !appController.states.studyGroup.isGroupListOpen,
            );
          }}
          onKeyDown={activateOnKey(() =>
            appController.functions.openGroupList(
              !appController.states.studyGroup.isGroupListOpen,
            ),
          )}
        >
          <img
            src={appController.states.studyGroup.studyModeOn ? group : dnd}
            className="generic"
            alt=""
          />
        </div>
      </>
    );
  }
  const study = appController.states.studyGroup;
  const active = study.pendingGroupUrls?.includes(study.activeGroup.url) ? null : study.activeGroup;
  const imgurl = study.studyModeOn ? active?.coverUrl ?? group : dnd;
  const count = visibleStudyGroups(study).reduce((sum, item) => sum + (item.unreadMessageCount || 0), 0);

  let counter =
    count > 0 && appController.states.studyGroup.studyModeOn ? (
      <div className="totalUnreadCount">{count}</div>
    ) : null;

  return (
    <>
      {appController.states.studyGroup.isGroupListOpen ? (
        <StudyGroupList />
      ) : null}
      <div
        className={"StudyGroupSelect"}
        role="button"
        tabIndex={0}
        aria-label={
          active?.name
            ? label("xs_study_groups", [active.name])
            : label("study_groups")
        }
        aria-haspopup="true"
        aria-expanded={appController.states.studyGroup.isGroupListOpen}
        onClick={() => {
          appController.functions.openGroupList(
            !appController.states.studyGroup.isGroupListOpen,
          );
        }}
        onKeyDown={activateOnKey(() =>
          appController.functions.openGroupList(
            !appController.states.studyGroup.isGroupListOpen,
          ),
        )}
        style={{ backgroundImage: `url('${imgurl}')` }}
      >
        {counter}
      </div>
    </>
  );
}

export function StudyGroupList() {
  const USE_MESSENGER = isMessengerNavigationEnabled();
  const appController = useAppController();
  const messenger = useMessenger();
  const [contentTag, setContentTag] = useState("list");
  const containerRef = React.useRef(null);

  const closeList = () => appController.functions.openGroupList(false);

  // When the dropdown opens, move keyboard focus into it so keyboard-only users
  // land inside the panel; Esc returns control by closing it (focus falls back
  // to the toggle, which is now focusable). Mouse behaviour is unchanged.
  useEffect(() => {
    containerRef.current?.focus();
  }, []);

  const [studyModeOn] = useState(() => {
    let sound = new Audio(`${assetUrl}/interface/audio/studymode-on`);
    sound.preload = "auto";
    return sound;
  });
  const [studyModeoff] = useState(() => {
    let sound = new Audio(`${assetUrl}/interface/audio/studymode-off`);
    sound.preload = "auto";
    return sound;
  });

  const setStudyMode = (e) => {
    // Don't allow study mode when messenger is disabled
    if (!USE_MESSENGER) return;
    
    let sound = !appController.states.studyGroup.studyModeOn
      ? studyModeOn
      : studyModeoff;
    if (appController.states.preferences.sound) playSound(sound); //.play();
    appController.functions.setStudyMode(
      !appController.states.studyGroup.studyModeOn,
    );
  };

  // If messenger is disabled, don't show study group UI
  if (!USE_MESSENGER) {
    return (
      <div className="studygrouplist">
        <div className="topButtons">
          <Label className="studymode" style={{ opacity: 0.5 }}>
            {label("study_mode")}: {label("coming_soon") || "Coming Soon"}
          </Label>
        </div>
      </div>
    );
  }

  let contents = (
    <>
      <div className="topButtons">
        <Label className="studymode">
          {label("study_mode")}:{" "}
          <ToggleSwitch
            onChange={setStudyMode}
            onText="On"
            offText="Off"
            value={appController.states.studyGroup.studyModeOn}
            onColor="default"
            offColor="default"
          />
        </Label>

        <Button
          className="btn btn-primary newgroupbutton"
          onClick={(e) => {
            e.preventDefault();
            setContentTag("new");
          }}
        >
          ➕ {label("new_group")}
        </Button>
      </div>
      <StudyGroupListItems />
    </>
  );

  if (contentTag === "new")
    contents = <NewStudyGroup />;
  let nickname = messenger.sb.currentUser?.nickname || null;

  return (
    <div
      tabIndex={-1}
      ref={containerRef}
      id="dropdown"
      role="dialog"
      aria-label={
        nickname
          ? label("xs_study_groups", [nickname])
          : label("study_groups")
      }
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          closeList();
        }
      }}
      className={
        "groupList noselect" +
        (appController.states.studyGroup.studyModeOn ? "" : " disabled")
      }
    >
      <span className="arrow" aria-hidden="true">
        ▲
      </span>
      <button
        type="button"
        className="close"
        aria-label={a11yLabel("close", "Close")}
        onClick={closeList}
      >
        ×
      </button>
      <h5>
        {nickname
          ? label("xs_study_groups", [nickname])
          : label("study_groups")}
      </h5>
      <div className="newGroupWrapper">{contents}</div>
    </div>
  );
}

function StudyGroupListItems() {
  const study = useAppController().states.studyGroup;
  if (study.groupList.length === 0) {
    return <div className="noGroups">{label("create_or_join_groups")}</div>;
  }
  return (
    <ul>
      {visibleStudyGroups(study).map(group => (
        <StudyGroupListItem key={group.url} group={group} />
      ))}
    </ul>
  );
}

function StudyGroupListItem({ group }) {
  const appController = useAppController();
  const messenger = useMessenger();
  const [presence, setPresence] = useState({});
  useEffect(() => {
    setPresence({});
    const onPresence = ({ detail }) => {
      if (detail.channelUrl !== group.url) return;
      setPresence(current => ({ ...current, [detail.userId]: detail.isOnline }));
    };
    window.addEventListener("memberPresenceChanged", onPresence);
    return () => window.removeEventListener("memberPresenceChanged", onPresence);
  }, [group]);
  const [switchSound] = useState(() => {
    let sound = new Audio(`${assetUrl}/interface/audio/switch`);
    sound.preload = "auto";
    return sound;
  });
  let [groupNums, setGroupNums] = useState({
    unread: 0,
    members: 0,
    onsite: 0,
    ingroup: 0,
  });
  // Guard the destructive leave action behind a confirmation (one mis-click in
  // the ⋮ menu used to drop you out of the group with no undo).
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  useModalA11y(showLeaveConfirm, { onClose: () => setShowLeaveConfirm(false), label: label("leave_group") });

  const leave = async (s) => {
		setShowLeaveConfirm(false);
		try {
			await group.leave();
			appController.functions.setActiveStudyGroup(null);
			messenger.getStudyGroups()
			.then((list) =>{
        const [group] = list || [];
        if(group) appController.functions.setActiveStudyGroup(group);
        appController.functions.setStudyGroups(list)
      });
		} catch (error) {
			console.error('Error',error);
			return false;
		}
  };

  useEffect(() => {
    let mounted = true;
    channelAtAGlance(group).then((groupNums) => {
      if (mounted) setGroupNums(groupNums);
    });
    return () => {
      mounted = false;
    };
  }, []);

  //Keep Numbers Updated
  useEffect(() => {
    let mounted = true;
    channelAtAGlance(group).then((groupNums) => {
      if (mounted) setGroupNums(groupNums);
    });
    return () => {
      mounted = false;
    };
  }, [
    JSON.stringify(group.members),
    group.unreadMessageCount,
    group.joinedMemberCount,
  ]);

  //ACTIVE GROUP PRESENCE
  let activeClass = "";
  let activeBadge = "";
  let groupOnClick = appController.functions.setActiveStudyGroup;
  if (
    appController.states.studyGroup.activeGroup.url === group.url &&
    appController.states.studyGroup.studyModeOn
  ) {
    activeClass = " active";
    activeBadge = <div className="presentHere"></div>;
    groupOnClick = () => {
      appController.functions.openGroupList(false);
      appController.functions.openDrawer(true);
      if (isMobile()) appController.functions.setMobileChat(true);
    };
  }

  //COUNTERS
  let groupListItemBadge =
    groupNums.unread === 0 ? null : (
      <div className="groupListItemBadge">{groupNums.unread}</div>
    );

  let joinedMemberCount =
    group.joinedMemberCount === 1
      ? label("member_singular", group.joinedMemberCount)
      : label("member_plural", group.joinedMemberCount);

  const [dropDown, setDropDown] = useState(false);

  const handleGoToLastMsg = () => {
    appController.functions.setActiveStudyGroup(group);
    appController.functions.openGroupList(false);
    if (group.lastMessage.customType !== "comment") {
      let slug =
        group.lastMessage.customType +
        "/" +
        (JSON.parse(group.lastMessage.data || '{}')?.links?.text ?? '');
      history.push(`/${slug}`);
    } else {
      const urlSlug = `/group/${group.url}/${group.lastMessage?.messageId}`;
      history.push(urlSlug);
    }
    appController.functions.openDrawer(true);
    messenger.scheduleParentMessage(group.lastMessage);
  };

  let countItems = {
    onsite: (
      <span>
        {groupNums.onsite - 1} {label("online")}
      </span>
    ),
    ingroup: (
      <span>
        {groupNums.ingroup} {label("studying_now")}
      </span>
    ),
  };

  if (!groupNums.onsite) delete countItems.onsite;
  if (groupNums.onsite === 1) delete countItems.onsite;
  if (!groupNums.ingroup) delete countItems.ingroup;

  if (groupNums.ingroup) delete countItems.onsite;

  let lastMessage = group.lastMessage?._sender ? (
    <>
      <img
        onError={breakCache}
        src={group.lastMessage._sender.plainProfileUrl}
        alt=""
      />
      <span className="speaker">
        {truncate(group.lastMessage._sender.nickname, 5, 5, 20)}
      </span>
      :{" "}
      <span className="fromNow">
        {moment.unix(group.lastMessage.createdAt / 1000).fromNow()}
      </span>
      <span className="message">
        {group.lastMessage.message
          .replace(/<[^>]*>/gi, "")
          .replace(/^•$/, label("highlight_msg"))}
      </span>
    </>
  ) : null;

  const showInviteLink = () => {
    var event = new CustomEvent("showInviteLink");
    event.studyGroup = group;
    window.dispatchEvent(event);
  };

  //exclude self and bots
  let members = group.members.filter((m) => {
    const isSelf = m.userId === appController.states.user.social?.user_id;
    const isBot = !!m.metaData?.isBot;
    if (isSelf || isBot) return false;
    return true;
  });
  let url = group.url;

  const sortByLastStudied = (a, b) => {
    let a_data = { latest: 0 };
    try {
      a_data = JSON.parse(a?.metaData?.bookmark);
    } catch (e) {}
    let b_data = { latest: 0 };
    try {
      b_data = JSON.parse(b?.metaData?.bookmark);
    } catch (e) {}

    return -a_data.latest + b_data.latest;
  };
  let circles = members?.sort(sortByLastStudied).map((m) => {
    if (m.userId === appController.states.user.user) return null;
    let color = "grey";
    if (presence[m.userId] ?? (m.connectionStatus === "online")) {
      if (m.metaData?.activeGroup !== "") color = "yellow";
      if (m.metaData?.activeGroup === url) color = "green";
    }
    return {
      color: color,
      userId: m.userId,
      components: (
        <div key={m.userId} className={color}>
          <img
            onError={breakCache}
            src={m.profileUrl}
            alt={m.nickname || ""}
          />
          <div className="dot"></div>
        </div>
      ),
    };
  });

  let greenCount = circles.filter((a) => a?.color === "green").length;
  //if (circles.length === 0) return null;

  return (
    <li
      key={group.url}
      className={"groupListItem" + activeClass}
      onClick={() => {
        groupOnClick(group);
        if (appController.states.preferences.sound) playSound(switchSound); //.play();
      }}
    >
      <div className="groupListItemImgContainer">
        {activeBadge}
        <img
          className="groupListItemImg"
          alt={group.name}
          src={`${group.coverUrl}`}
        />
        {groupListItemBadge}
      </div>
      <div className="groupListItemContent">
        <div className="groupName">
          <img
            className="grouptype"
            src={typeIcons[group.customType.toLowerCase()]}
            alt={label("group_type_" + group.customType.toLowerCase()) || ""}
          />{" "}
          {group.name}
        </div>
        <div className="lastMessage">{lastMessage}</div>
        <GroupMemberCircles circles={circles} greenCount={greenCount} />
      </div>

      <Dropdown
        className="groupItem"
        direction="right"
        isOpen={dropDown}
        toggle={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDropDown(!dropDown);
        }}
      >
        <DropdownToggle
          tag="button"
          type="button"
          className="threedots"
          aria-label={a11yLabel("group_options", "Group options")}
        >
          ⋮
        </DropdownToggle>
        <DropdownMenu>
          <DropdownItem
            onClick={() => {
              if (appController.states.preferences.sound)
                playSound(switchSound); //.play();
              appController.functions.setActiveStudyGroup(group);
              appController.functions.openGroupList(false);
              appController.functions.openDrawer(true);
            }}
          >
            <img src={groupicon} alt="" />
            <div>{label("open_study_hall")}</div>
          </DropdownItem>
          {lastMessage && (
            <DropdownItem onClick={() => handleGoToLastMsg()}>
              <img src={ffwd} alt="" />
              <div>{label("go_to_last_msg")}</div>
            </DropdownItem>
          )}
          {["private", "public"].includes(group.customType) && (
            <DropdownItem onClick={showInviteLink}>
              <img src={invite} alt="" />
              <div>{label("get_invite_link")}</div>
            </DropdownItem>
          )}
          <DropdownItem
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setShowLeaveConfirm(true);
            }}
          >
            <img src={exit} alt="" />
            <div>{label("leave_group")}</div>
          </DropdownItem>
        </DropdownMenu>
      </Dropdown>
      <Suspense fallback={null}>
      <SweetAlert
        title={label("leave_group")}
        customClass={"custom-alert"}
        show={showLeaveConfirm}
        onConfirm={leave}
        onCancel={() => setShowLeaveConfirm(false)}
        confirmBtnBsStyle="danger"
        cancelBtnBsStyle="default"
        confirmBtnText={label("leave_group")}
        cancelBtnText={label("cancel")}
        showCancel
        btnSize=""
      >
        {() => (
          <div className="custom-alert-container">
            <div>{label("are_you_sure")}</div>
            <div>
              <strong>{group.name}</strong>
            </div>
          </div>
        )}
      </SweetAlert>
      </Suspense>
    </li>
  );
}

export function GroupMemberCircles({ circles, greenCount }) {
  if (circles.length === 1) return null;
  return (
    <div className="groupMembersContainer">
      <div className="memberCount">
        <img src={usericon} alt="" />
        {greenCount ? greenCount + "/" : null}
        {circles.length + 1}
      </div>
      <div className="groupMembers">
        {circles.slice(0, 10).map((c) => c?.components)}
      </div>
    </div>
  );
}

export function generateGroupHash(group) {
  if (!group) return null;
  return BoMOnlineAPI({ setShortLink: group.url }, { type: "mutation" }).then(async result => {
    const hash = result?.setShortLink?.[group.url]?.hash;
    if (!hash) throw new Error("Invitation link unavailable");
    return group.createMetaData({ hash });
  });
}

const groupCoverUrl = (group_name) => {
    const encodedName = encodeURI(group_name);
    const colors = ["323b4d", "fbc658", "dddddd", "666666"];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const newURL = `https://api.dicebear.com/7.x/initials/svg?seed=${encodedName}&rotate=340&fontFamily=Trebuchet%20MS&fontWeight=800&backgroundColor=${color}`;
    return newURL;
}

export function NewStudyGroup() {
  const appController = useAppController();
  const messenger = useMessenger();
  const [name, setName] = useState("");
  const [buttonLabel, setButtonLabel] = useState(
    label("create_new_study_group"),
  );
  const [groupImage, setGroupImage] = useState({
    img: groupCoverUrl(name),
    file: null,
  });
  const urlToObject = async () => {
    const response = await fetch(groupImage.file);
    // here image is url/location of image
    const blob = await response.blob();
    const file = new File([blob], "image.jpg", { type: blob.type });
    setGroupImage({ img: groupImage.img, file: file });
  };
  useEffect(() => {
    if (typeof groupImage.file === "string") {
      urlToObject();
    } else {
      return;
    }
  }, [groupImage.file]);
  const updateData = () => {
    let name = document.querySelector(".CreateGroupInput input[name=groupName]")
      .value;
    setName(name);
    setGroupImage({
      img: groupCoverUrl(name),
      file: groupImage.file,
    });
  };

  const submit = () => {
    let name = document.querySelector(".CreateGroupInput input[name=groupName]")
      .value;
    let description = document.querySelector(".CreateGroupInput textarea")
      .value;
    let type =
      document.querySelector("input[type=radio]:checked").value || "private";
    let url = randomHex(16);
    let inputData = { name, description, type, url, groupImage };
    if (inputData.name === "") {
      toast.error(label("no_name"));

      return false;
    }
    setButtonLabel(label("creating_group"));
    messenger.createNewGroup(inputData, appController.states.user.social?.user_id)
    .then(async ({groupChannel:group}) => {
      await generateGroupHash(group).catch(() => null);
      const joined = await messenger.selectJoinedGroup(group.url);
      setButtonLabel(label("status_done"));
      if (!joined) return toast.warn(label("join_failed"));
      if (isMobile()) appController.functions.setMobileChat(true);
    }).catch(() => {
      setButtonLabel(label("create_new_study_group"));
      toast.warn(label("join_failed"));
    });
  };

  useEffect(() => {
    document.querySelector("[value=open]")?.click();
  }, []);

  return (
    <>
      <Card className="CreateGroupInput">
        <CardBody>
          <Form
            onSubmit={(e) => {
              e.preventDefault();
              return false;
            }}
          >
            <FormGroup>
              <h5 id="new-group-name-heading">{label("new_study_group_name")}</h5>
              <Input
                id="new-group-name"
                aria-labelledby="new-group-name-heading"
                name="groupName"
                type="text"
                onChange={updateData}
              />
            </FormGroup>
            <FormGroup>
              <h5 id="new-group-description-heading">
                {label("new_study_group_description")}{" "}
                <span className="optional">({label("optional")})</span>
              </h5>
              <Input
                id="new-group-description"
                aria-labelledby="new-group-description-heading"
                className="groupdesc"
                placeholder={label("who_group_for")}
                name="discreption"
                type="textarea"
              />
            </FormGroup>
            <FormGroup>
              <h5>
                {label("new_study_group_icon")}{" "}
                <span className="optional">({label("optional")})</span>
              </h5>
              <PictureWithOverlay
                kind="group"
                src={groupImage.img}
                onCommit={async ({ file, dataUrl }) => {
                  setGroupImage({ img: dataUrl, file });
                }}
              />
            </FormGroup>
            <FormGroup>
              <h5 id="new-group-type-heading">{label("new_study_group_type")}</h5>
              <div
                className="groupPrivacy"
                role="radiogroup"
                aria-labelledby="new-group-type-heading"
              >
                <FormGroup className="mb-0">
                  <Label>
                    <Input type="radio" name="group-radio" value="solo" />
                    <img src={soloIcon} alt="" />
                    <span className="iconLabel">
                      {label("group_type_solo")}
                    </span>
                    <span>{label("group_type_solo_desc")}</span>
                  </Label>
                  <Label>
                    <Input type="radio" name="group-radio" value="private" />
                    <img src={privateIcon} alt="" />
                    <span className="iconLabel">
                      {label("group_type_private")}
                    </span>
                    <span>{label("group_type_private_desc")}</span>
                  </Label>
                  <Label>
                    <Input
                      type="radio"
                      name="group-radio"
                      value="public"
                      className="publicgroup"
                    />
                    <img src={publicIcon} alt="" />
                    <span className="iconLabel">
                      {label("group_type_public")}
                    </span>
                    <span>{label("group_type_public_desc")}</span>
                  </Label>
                  <Label>
                    <Input type="radio" name="group-radio" value="open" />
                    <img src={openIcon} alt="" />
                    <span className="iconLabel">
                      {label("group_type_open")}
                    </span>
                    <span>{label("group_type_open_desc")}</span>
                  </Label>
                </FormGroup>
              </div>
            </FormGroup>
          </Form>
        </CardBody>
      </Card>
      <Button className="create" onClick={submit}>
        {buttonLabel}
      </Button>
    </>
  );
}
