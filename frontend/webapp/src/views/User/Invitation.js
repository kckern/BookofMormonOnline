import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Card, CardHeader, CardBody, Button, Alert } from "reactstrap";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import "./Invitation.css";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";
import { label, testJSON } from "src/models/Utils";
import SignIn from "./SignIn"
import { SignUp } from "./SignUp.js"
import solo from "src/views/_Common/Study/svg/solo.svg"
import city from "src/views/_Common/Study/svg/public.svg"
import globe from "src/views/_Common/Study/svg/open.svg"
import lock from "src/views/_Common/Study/svg/private.svg"

import group_icon from "./svg/group.svg"
import members from "./svg/members.svg"
import chat from "./svg/chat.svg"
import UserAvatar from "src/components/UserAvatar";
import warning from "./svg/warning.svg"
import newuser from "./svg/newuser.svg"
import signin from "./svg/signin.svg"
import noaccess from "./svg/noaccess.svg"
import moment from "moment";
import Loader from "../_Common/Loader";
import SocialSignIn from "./SocialSignIn";
import { useAppController } from "src/contexts/AppControllerContext";
import { useMessenger } from "src/contexts/MessengerContext";

export default function Invitation() {
  const appController = useAppController();
  const messenger = useMessenger();

  const { hash } = useLegacyParams();
  const { key } = useLocation();
  const navigate = useNavigate();
  const userToken = appController.states.user.token;
  const user = appController.states.user.user;
  const [group, setGroup] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [contentState, setContentState] = useState("main");
  const [accepting, setAccepting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [requested, setRequested] = useState(false);
  const [failed, setFailed] = useState(false);
  const acceptance = useRef(null);

  useLayoutEffect(() => {
    setAccepting(false);
    setRequested(false);
    setFailed(false);
    return () => {
      acceptance.current?.abort();
      acceptance.current = null;
    };
  }, [key, hash, messenger, user, userToken]);

  useEffect(() => {
    let cancelled = false;
    setGroup(null);
    setNotFound(false);
    BoMOnlineAPI({ loadGroupsFromHash: hash }, { useCache: false }).then((groups) => {
      if (cancelled) return;
      const preview = groups?.loadGroupsFromHash?.[hash];
      if (preview?.channel_url) setGroup(preview);
      else setNotFound(true);
    }).catch(() => {
      if (!cancelled) setNotFound(true);
    });
    return () => { cancelled = true; };
  }, [hash]);

  useEffect(() => {
    if (messenger?.userId && userToken && (contentState === "signIn" || contentState === "signUp")) {
      setContentState("main");
      handleAccept();
    }
  }, [messenger?.userId, userToken]);

  const handleAccept = async () => {
    if (!user) return setContentState("guestAccept");
    if (!messenger?.userId || acceptance.current) return;
    acceptance.current = new AbortController();
    const { signal } = acceptance.current;
    setAccepting(true);
    setFailed(false);
    try {
      let url;
      if (group.custom_type === "private") {
        const result = await messenger.acceptInvitation(group);
        if (result?.messengerAcceptInvitation) url = group.channel_url;
      } else if (group.custom_type === "public") {
        const existing = appController.states.studyGroup?.groupList?.some(
          item => item.url === group.channel_url && item.myMemberState === "joined",
        );
        if (existing) url = group.channel_url;
        else {
          const result = await BoMOnlineAPI({ requestToJoinGroup: { url: group.channel_url, userToken } }, { useCache: false });
          if (signal.aborted) return;
          if (!result?.requestToJoinGroup?.isSuccess) setFailed(true);
          else setRequested(true);
          return;
        }
      } else if (group.custom_type === "open") {
        const result = await BoMOnlineAPI({ joinGroup: { hash, userToken } }, { useCache: false });
        if (result?.joinGroup?.isSuccess) url = result.joinGroup.channel;
      }
      if (signal.aborted) return;
      const joined = url && /^[\w-]+$/.test(url) && await messenger.selectJoinedGroup(url, signal);
      if (signal.aborted) return;
      if (joined) {
        navigate(`/group/${url}`, { replace: true });
        return;
      }
      setFailed(true);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) {
        acceptance.current = null;
        setAccepting(false);
      }
    }
  };

  if (notFound) return <div id="page" className="invitation">
    <div className="noInvite">
      <img src={noaccess}/>
    <Alert color={"warning"} >{label("invitation_not_found")}</Alert>
    </div>
    
    </div>

  if (!group) return <Loader />;

  if(loading) return <Loader/>

  let icons = {
    open: globe,
    public: city,
    private: lock,
    solo: solo,
  }

  let lowerContent = {
    main: <><CardBody className="profileCard">
      <div className="accept_decline">
        <Button disabled={accepting || requested} onClick={handleAccept} className="btn btn-success">
          {requested ? label("applied") : group.custom_type === "public"
            ? label(accepting ? "applying" : "apply_for_membership")
            : label(accepting ? "accept_inviting" : "accept_invite")}
        </Button>
        <Link to={"/home"}><Button className="btn btn-danger">{label("decline_invite")}</Button></Link>
      </div>

      {requested && <Alert color="success">{label("application_recieved")}</Alert>}
      {failed && <Alert color="warning">{label("join_failed")}</Alert>}
      <div>{label("study_groups_are")}</div>
    </CardBody>
      <CardHeader>
        <h5 className="title md-4" style={{ textAlign: "center" }}>
          <img src={group_icon} className={"header_icon"} />
          {label("group_preview")}
        </h5>
      </CardHeader>
      <CardBody className="profileCard members_messages noselect">
        <Card>
          <CardHeader>
            <h5 className="title md-3">
              <img src={members} className={"header_icon"} />{label("group_members", [group.members?.length])}</h5></CardHeader>
          <CardBody className="memberListCard">
            <ul className="memberList">
              {group.members?.map(member => {
                let summary = testJSON(member.metadata.summary) || {};
                let completed = isNaN(0 + parseInt(summary.completed)) ? 0 : summary.completed;
                return <li className={"memberItem " + (member.is_online ? "online" : "")} key={member.user_id}>
                  <UserAvatar userId={member.user_id} profileUrl={member.profile_url} size={40} />
                  <div className={"completedLabel"}>{completed}%</div>
                  <div className={"nicknameLabel"}>{member.nickname}</div>
                </li>
              })}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader><h5 className="title md-3">
            <img src={chat} className={"header_icon"} />{label("recent_convo")}</h5></CardHeader>
          <CardBody className="messageList">
            <ul >
              {group.messages?.map(message => {
                return <li className={"messageItem"}>
                  <UserAvatar userId={message.user?.user_id} profileUrl={message.user?.profile_url} size={40} />
                  <div>
                    <div className="nickname">{message.user?.nickname} <span>{moment(message.created_at).format(label("full_datetime"))}</span></div>
                    <div>{message.message.replace(/(<([^>]+)>)/ig, '').replace(/^•$/,label("highlight_msg"))}</div>
                  </div>
                </li>
              })}
            </ul>
          </CardBody>
        </Card>
      </CardBody></>,
    guestAccept: <CardBody className="guestAccept">

      <h5 className="title md-4 text-center"><Alert color="warning" fade={true}><img src={warning} />{label("account_required")}<img src={warning} /></Alert></h5>

      <div className="SignUpIn">
        <Card>
          <CardHeader><h5 className="title md-4 text-center">{label("need_an_account")}</h5></CardHeader>
          <CardBody className="selectUpIn">
            <img src={newuser} />
            <Button onClick={() => setContentState("signUp")}>{label("sign_up")}</Button></CardBody>
        </Card>
        <Card>
          <CardHeader><h5 className="title md-4 text-center">{label("have_an_account")}</h5></CardHeader>
          <CardBody className="selectUpIn">
            <img src={signin} />
            <Button onClick={() => setContentState("signIn")}>{label("sign_in")}</Button>
          </CardBody>
        </Card>
      </div>

    </CardBody>,
    signUp: <div className="signUpWrapper">
      <a onClick={() => setContentState("guestAccept")}>⬅</a>
      <SocialSignIn cancel={() => { }} setLoading={setLoading} />
      <SignUp cancel={null} />
    </div>,
    signIn: <div className="signInWrapper">
      <a onClick={() => setContentState("guestAccept")}>⬅</a>
      <SignIn setLoading={setLoading} />
    </div>,
  }
  return <div id="page" className="invitation">
    <Card className="card-invite" md={6}>

      <CardHeader className="inviteHeader">
        <div className={"coverBox"}>
          <img src={group.cover_url} className="cover" />
          <div className={"groupType"}><span><img src={icons[group.custom_type]} /> {label(group.custom_type+"_group")}</span></div>
        </div>
        <div className={"contentBox"}>
          <h3 className="title lg-2 you_are ">{label("you_are_invited")}</h3>
          <h3 className="title lg-4 ">{group.name?.trim()}</h3>

          <div>{testJSON(group.data) && (group.data)?.description || null}</div>

        </div>
      </CardHeader>
      {lowerContent[contentState]}
    </Card>

  </div>

};
